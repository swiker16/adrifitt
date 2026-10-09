package com.adrifit.backend.payment.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.PaymentFailedException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.payment.domain.Payment;
import com.adrifit.backend.payment.domain.PaymentMethod;
import com.adrifit.backend.payment.domain.PaymentReminder;
import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.payment.dto.PaymentDtos.BizumPaymentRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.CardPaymentRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.CreatePaymentRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.PaymentMethodsResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.PaymentResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.PaymentSummaryResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.ReminderResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.RemindResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.SkippedReminder;
import com.adrifit.backend.payment.gateway.PaymentGateway;
import com.adrifit.backend.payment.gateway.PaymentGateway.CardDetails;
import com.adrifit.backend.payment.gateway.PaymentGateway.GatewayResult;
import com.adrifit.backend.payment.gateway.TestPaymentGateway;
import com.adrifit.backend.payment.repository.PaymentReminderRepository;
import com.adrifit.backend.payment.repository.PaymentRepository;
import com.adrifit.backend.payment.repository.PaymentRepository.SubscriptionPlan;
import com.adrifit.backend.subscription.event.SubscriptionChargeEvent;
import com.adrifit.backend.subscription.event.SubscriptionClosedEvent;
import com.adrifit.backend.subscription.event.SubscriptionPriceChangedEvent;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class PaymentService {

    private static final Logger log = LoggerFactory.getLogger(PaymentService.class);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final DateTimeFormatter SHORT_DATE = DateTimeFormatter.ofPattern("dd/MM");

    private final PaymentRepository paymentRepository;
    private final PaymentReminderRepository reminderRepository;
    private final UserRepository userRepository;
    private final PaymentGateway gateway;
    private final ClientService clientService;
    private final ClientRepository clientRepository;
    private final EmailService emailService;
    private final EmailTemplates emailTemplates;
    private final String currency;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final Clock clock;

    public PaymentService(PaymentRepository paymentRepository,
                          PaymentReminderRepository reminderRepository,
                          UserRepository userRepository,
                          PaymentGateway gateway,
                          ClientService clientService,
                          ClientRepository clientRepository,
                          EmailService emailService,
                          EmailTemplates emailTemplates,
                          @Value("${adrifit.payments.currency:EUR}") String currency,
                          org.springframework.context.ApplicationEventPublisher events,
                          com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                          Clock clock) {
        this.clock = clock;
        this.spaceGuard = spaceGuard;
        this.events = events;
        this.paymentRepository = paymentRepository;
        this.reminderRepository = reminderRepository;
        this.userRepository = userRepository;
        this.gateway = gateway;
        this.clientService = clientService;
        this.clientRepository = clientRepository;
        this.emailService = emailService;
        this.emailTemplates = emailTemplates;
        this.currency = currency;
    }

    // ── Subscription events ─────────────────────────────────────────────────

    @EventListener
    @Transactional
    public void onSubscriptionCharge(SubscriptionChargeEvent event) {
        if (event.amount() == null || event.amount().signum() <= 0) {
            return;
        }
        // One charge per subscription period (also a unique index, V22): a repeated run never charges twice.
        if (paymentRepository.existsBySubscriptionIdAndPeriodStart(event.subscriptionId(), event.periodStart())) {
            log.warn("Subscription {} already has a charge for the period starting {}: not charged again",
                    event.subscriptionId(), event.periodStart());
            return;
        }
        String concept = "Plan " + event.planName() + " · " + event.periodStart().format(DATE)
                + " - " + event.periodEnd().format(DATE);
        Payment payment = paymentRepository.save(Payment.builder()
                .clientId(event.clientId())
                .subscriptionId(event.subscriptionId())
                .concept(concept)
                .amount(event.amount())
                .currency(currency)
                .status(PaymentStatus.PENDING)
                .dueDate(event.periodStart())
                .periodStart(event.periodStart())
                .periodEnd(event.periodEnd())
                .build());
        notifyDue(payment);
    }

    @EventListener
    @Transactional
    public void onSubscriptionClosed(SubscriptionClosedEvent event) {
        for (Payment payment : paymentRepository.findBySubscriptionIdAndStatus(event.subscriptionId(), PaymentStatus.PENDING)) {
            payment.setStatus(PaymentStatus.CANCELLED);
            paymentRepository.save(payment);
        }
    }

    @EventListener
    @Transactional
    public void onSubscriptionPriceChanged(SubscriptionPriceChangedEvent event) {
        if (event.newAmount() == null || event.newAmount().signum() <= 0) {
            return;
        }
        for (Payment payment : paymentRepository.findBySubscriptionIdAndStatus(event.subscriptionId(), PaymentStatus.PENDING)) {
            payment.setAmount(event.newAmount());
            paymentRepository.save(payment);
        }
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        paymentRepository.deleteAll(paymentRepository.findByClientId(event.clientId()));
    }

    // ── Trainer ─────────────────────────────────────────────────────────────

    public List<PaymentResponse> findAll(PaymentStatus status, Long clientId) {
        List<Payment> payments;
        if (clientId != null) {
            payments = paymentRepository.findByClientIdOrderByDueDateDescIdDesc(clientId);
            if (status != null) {
                payments = payments.stream().filter(p -> p.getStatus() == status).toList();
            }
        } else if (status != null) {
            payments = paymentRepository.findByStatusOrderByDueDateAscIdAsc(status);
        } else {
            payments = paymentRepository.findAllByOrderByDueDateDescIdDesc();
        }
        return toResponses(payments);
    }

    @Transactional
    public PaymentResponse create(CreatePaymentRequest request) {
        Client client = clientService.getEntityById(request.clientId());
        Payment payment = paymentRepository.save(Payment.builder()
                .clientId(client.getId())
                .concept(request.concept().trim())
                .amount(request.amount())
                .currency(currency)
                .status(PaymentStatus.PENDING)
                .dueDate(request.dueDate() != null ? request.dueDate() : LocalDate.now(clock))
                .build());
        notifyDue(payment);
        return toResponse(payment, client);
    }

    /** Cash is handed to the trainer, so only the trainer can register it. */
    /** The trainer confirms that the client's bank transfer has arrived. */
    @Transactional
    public PaymentResponse markTransferPaid(Long id, String notes) {
        Payment payment = getOrThrow(id);
        requireStatus(payment, PaymentStatus.PENDING, "Solo se pueden cobrar pagos pendientes");
        payment.setMethod(PaymentMethod.TRANSFER);
        payment.setTrainerNotes(notes);
        markPaid(payment, null);
        return toResponse(payment);
    }

    @Transactional
    public PaymentResponse markCashPaid(Long id, String notes) {
        Payment payment = getOrThrow(id);
        requireStatus(payment, PaymentStatus.PENDING, "Solo se pueden cobrar pagos pendientes");
        payment.setMethod(PaymentMethod.CASH);
        payment.setTrainerNotes(notes);
        markPaid(payment, null);
        return toResponse(payment);
    }

    @Transactional
    public PaymentResponse cancel(Long id) {
        Payment payment = getOrThrow(id);
        requireStatus(payment, PaymentStatus.PENDING, "Solo se pueden anular pagos pendientes");
        payment.setStatus(PaymentStatus.CANCELLED);
        return toResponse(paymentRepository.save(payment));
    }

    @Transactional
    public PaymentResponse refund(Long id) {
        Payment payment = getOrThrow(id);
        requireStatus(payment, PaymentStatus.PAID, "Solo se pueden devolver pagos cobrados");
        // Cash and transfers are returned by the trainer outside the app: only card / Bizum go through the
        // gateway, and only while there is one that charges them (without it they are returned by hand too).
        if (payment.getMethod() != null && gateway.supports(payment.getMethod())) {
            GatewayResult result = gateway.refund(payment.getProviderReference(), payment.getAmount(), payment.getCurrency());
            if (!result.success()) {
                throw new PaymentFailedException("No se pudo realizar la devolución: " + result.failureReason());
            }
        }
        payment.setStatus(PaymentStatus.REFUNDED);
        payment.setRefundedAt(Instant.now(clock));
        return toResponse(paymentRepository.save(payment));
    }

    public PaymentSummaryResponse summary() {
        LocalDate today = LocalDate.now(clock);
        List<Payment> pending = paymentRepository.findByStatus(PaymentStatus.PENDING);
        List<Payment> overdue = pending.stream().filter(p -> p.getDueDate().isBefore(today)).toList();
        Instant monthStart = today.withDayOfMonth(1).atStartOfDay(clock.getZone()).toInstant();
        // Up to the start of next month, not "now": a payment made a moment ago can be stored with a
        // timestamp rounded a microsecond past this call's now() and would be left out.
        Instant nextMonthStart = today.withDayOfMonth(1).plusMonths(1).atStartOfDay(clock.getZone()).toInstant();
        List<Payment> paidThisMonth = paymentRepository.findByStatusAndPaidAtBetween(PaymentStatus.PAID, monthStart, nextMonthStart);
        List<Payment> transferNotified = pending.stream().filter(p -> p.getTransferNotifiedAt() != null).toList();
        long oldestOverdueDays = overdue.stream().map(Payment::getDueDate).min(LocalDate::compareTo)
                .map(due -> ChronoUnit.DAYS.between(due, today)).orElse(0L);
        return new PaymentSummaryResponse(
                pending.size(), sum(pending),
                overdue.size(), sum(overdue),
                paidThisMonth.size(), sum(paidThisMonth),
                gateway.mode(),
                transferNotified.size(), sum(transferNotified),
                oldestOverdueDays);
    }

    /** How clients can pay from the app: bank transfer always; card and Bizum only with a gateway that charges them. */
    public PaymentMethodsResponse methods() {
        List<PaymentMethod> methods = new ArrayList<>();
        for (PaymentMethod method : List.of(PaymentMethod.CARD, PaymentMethod.BIZUM)) {
            if (gateway.supports(method)) {
                methods.add(method);
            }
        }
        methods.add(PaymentMethod.TRANSFER);
        return new PaymentMethodsResponse(gateway.mode(), methods);
    }

    // ── Client ──────────────────────────────────────────────────────────────

    public List<PaymentResponse> findMine() {
        Client client = clientService.getCurrentClient();
        return toResponses(paymentRepository.findByClientIdOrderByDueDateDescIdDesc(client.getId()), Map.of(client.getId(), client));
    }

    public List<PaymentResponse> findForClient(Long clientId) {
        Client client = clientService.assertCanAccess(clientId);
        return toResponses(paymentRepository.findByClientIdOrderByDueDateDescIdDesc(clientId), Map.of(client.getId(), client));
    }

    /** The client says it has made the bank transfer: the trainer is notified to confirm it. */
    @Transactional
    public PaymentResponse notifyMyTransfer(Long id) {
        Payment payment = getMinePending(id);
        if (payment.getTransferNotifiedAt() == null) {
            payment.setTransferNotifiedAt(Instant.now(clock));
            paymentRepository.save(payment);
            events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.TransferNotified(
                    payment.getClientId(), payment.getId(), payment.getAmount(), payment.getConcept()));
        }
        return toResponse(payment);
    }

    @Transactional(noRollbackFor = PaymentFailedException.class)
    public PaymentResponse payMineWithCard(Long id, CardPaymentRequest request) {
        requireOnline(PaymentMethod.CARD, "El pago con tarjeta no está disponible. Puedes pagar por transferencia bancaria.");
        Payment payment = getMinePending(id);
        GatewayResult result = gateway.chargeCard(
                new CardDetails(request.cardNumber(), request.expMonth(), request.expYear(), request.cvc(), request.holderName()),
                payment.getAmount(), payment.getCurrency(), payment.getConcept());
        payment.setCardBrand(result.cardBrand());
        payment.setCardLast4(result.cardLast4());
        return settle(payment, PaymentMethod.CARD, result);
    }

    @Transactional(noRollbackFor = PaymentFailedException.class)
    public PaymentResponse payMineWithBizum(Long id, BizumPaymentRequest request) {
        requireOnline(PaymentMethod.BIZUM, "El pago con Bizum no está disponible. Puedes pagar por transferencia bancaria.");
        Payment payment = getMinePending(id);
        GatewayResult result = gateway.chargeBizum(request.phone(), payment.getAmount(), payment.getCurrency(), payment.getConcept());
        String phone = TestPaymentGateway.normalizePhone(request.phone());
        payment.setBizumPhone(phone.length() >= 3 ? "*** *** " + phone.substring(phone.length() - 3) : null);
        return settle(payment, PaymentMethod.BIZUM, result);
    }

    // ── internals ───────────────────────────────────────────────────────────

    /** Card and Bizum need a real gateway: without one (PAYMENTS_MODE=transfer) they are refused. */
    private void requireOnline(PaymentMethod method, String message) {
        if (!gateway.supports(method)) {
            throw new BusinessException(message);
        }
    }

    private PaymentResponse settle(Payment payment, PaymentMethod method, GatewayResult result) {
        payment.setLastAttemptAt(Instant.now(clock));
        if (!result.success()) {
            payment.setFailedAttempts(payment.getFailedAttempts() + 1);
            payment.setLastFailureReason(result.failureReason());
            paymentRepository.save(payment);
            throw new PaymentFailedException(result.failureReason());
        }
        payment.setMethod(method);
        payment.setLastFailureReason(null);
        markPaid(payment, result.reference());
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.PaymentReceived(
                payment.getClientId(), payment.getAmount(), methodLabel(method)));
        return toResponse(payment);
    }

    private void markPaid(Payment payment, String reference) {
        payment.setStatus(PaymentStatus.PAID);
        payment.setPaidAt(Instant.now(clock));
        payment.setProviderReference(reference);
        paymentRepository.save(payment);
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ClientNotice(
                payment.getClientId(), "✅ Pago recibido",
                EmailTemplates.money(payment.getAmount()) + " · " + payment.getConcept() + ". ¡Gracias!",
                "/client/subscription", "payment"));
    }

    /**
     * Daily payment reminders (push): 2 days before the due date, on the day, and 1, 3, 7 and 14 days
     * after it while unpaid. Not sent once the client said it has made the transfer, nor to a charge that
     * already got a reminder that day (a second run of the job, or the trainer reminded it first).
     * Each one is kept in payment_reminders (history of the charge).
     *
     * @return reminders sent
     */
    @Transactional
    public int remindOverdue(LocalDate today) {
        Set<Long> remindedToday = new HashSet<>(reminderRepository.findPaymentIdsRemindedOn(today));
        Instant now = Instant.now(clock);
        List<PaymentReminder> sent = new ArrayList<>();
        for (Payment p : paymentRepository.findByStatus(PaymentStatus.PENDING)) {
            if (p.getTransferNotifiedAt() != null || remindedToday.contains(p.getId())) {
                continue;
            }
            long days = ChronoUnit.DAYS.between(p.getDueDate(), today);
            String title;
            if (days == -2 || days == 0) {
                title = (days == 0 ? "Hoy" : "En 2 días") + " vence tu pago";
                events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ClientNotice(p.getClientId(),
                        "💳 " + title,
                        EmailTemplates.money(p.getAmount()) + " · " + p.getConcept() + ". Puedes pagar por transferencia desde la app.",
                        "/client/subscription", "payment"));
            } else if (days == 1 || days == 3 || days == 7 || days == 14) {
                title = "Tienes un pago vencido";
                events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.PaymentOverdue(
                        p.getClientId(), p.getAmount(), days));
            } else {
                continue;
            }
            sent.add(PaymentReminder.builder().paymentId(p.getId()).sentAt(now).remindDay(today).automatic(true)
                    .channel(PaymentReminder.Channel.PUSH).title(title).build());
        }
        reminderRepository.saveAll(sent);
        return sent.size();
    }

    // ── Reminders sent by the trainer ───────────────────────────────────────

    /**
     * "Recordar": push notification and, when the client has an e-mail, the PAYMENT_DUE e-mail, right now.
     * One per charge and day (date in Spain), only for pending charges whose transfer wasn't announced.
     */
    @Transactional
    public PaymentResponse remind(Long id) {
        Payment payment = getOrThrow(id);
        LocalDate today = LocalDate.now(clock);
        String refused = reasonNotToRemind(payment, !reminderRepository.findManuallyRemindedOn(List.of(id), today).isEmpty());
        if (refused != null) {
            throw new BusinessException(refused);
        }
        Client client = clientRepository.findById(payment.getClientId()).orElse(null);
        User user = client != null && client.getUserId() != null ? userRepository.findById(client.getUserId()).orElse(null) : null;
        sendReminder(payment, client, user, today);
        return toResponse(payment, client);
    }

    /** "Recordar a los N": the charges that can't be reminded now are left out, each with the reason. */
    @Transactional
    public RemindResponse remindMany(List<Long> ids) {
        Set<Long> wanted = new LinkedHashSet<>(ids);
        // A query (not by id): the trainer's space filter leaves out the charges of the other space.
        Map<Long, Payment> payments = paymentRepository.findByIdIn(wanted).stream()
                .collect(Collectors.toMap(Payment::getId, Function.identity()));
        LocalDate today = LocalDate.now(clock);
        Set<Long> remindedToday = payments.isEmpty() ? Set.of()
                : new HashSet<>(reminderRepository.findManuallyRemindedOn(payments.keySet(), today));
        Set<Long> clientIds = payments.values().stream().map(Payment::getClientId).collect(Collectors.toSet());
        Map<Long, Client> clients = clientIds.isEmpty() ? Map.of() : clientRepository.findAllById(clientIds).stream()
                .collect(Collectors.toMap(Client::getId, Function.identity()));
        Set<Long> userIds = clients.values().stream().map(Client::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, User> users = userIds.isEmpty() ? Map.of() : userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));

        List<Payment> reminded = new ArrayList<>();
        List<SkippedReminder> skipped = new ArrayList<>();
        for (Long id : wanted) {
            Payment payment = payments.get(id);
            String refused = payment == null ? "No se ha encontrado el cobro (puede que se haya eliminado)"
                    : reasonNotToRemind(payment, remindedToday.contains(id));
            if (refused != null) {
                skipped.add(new SkippedReminder(id, refused));
                continue;
            }
            Client client = clients.get(payment.getClientId());
            sendReminder(payment, client, client != null ? users.get(client.getUserId()) : null, today);
            reminded.add(payment);
        }
        return new RemindResponse(toResponses(reminded, clients), skipped);
    }

    /** History of the reminders of a charge, newest first. */
    public List<ReminderResponse> reminders(Long id) {
        Payment payment = getOrThrow(id);
        return reminderRepository.findByPaymentIdOrderBySentAtDescIdDesc(payment.getId()).stream()
                .map(r -> new ReminderResponse(r.getId(), r.getSentAt(), r.isAutomatic(), r.getChannel(), r.getTitle()))
                .toList();
    }

    private static String reasonNotToRemind(Payment payment, boolean remindedToday) {
        if (payment.getStatus() != PaymentStatus.PENDING) {
            return "Solo se pueden recordar cobros pendientes";
        }
        if (payment.getTransferNotifiedAt() != null) {
            return "El cliente ya ha avisado de la transferencia: confírmala cuando llegue a tu cuenta";
        }
        if (remindedToday) {
            return "Ya se lo has recordado hoy. Podrás volver a hacerlo mañana";
        }
        return null;
    }

    private void sendReminder(Payment payment, Client client, User user, LocalDate today) {
        long days = ChronoUnit.DAYS.between(today, payment.getDueDate());
        String due = payment.getDueDate().format(SHORT_DATE);
        String title;
        String detail;
        if (days < 0) {
            title = "Tienes un pago vencido";
            detail = "Venció el " + due + ".";
        } else if (days == 0) {
            title = "Hoy vence tu pago";
            detail = "Vence hoy.";
        } else if (days == 1) {
            title = "Mañana vence tu pago";
            detail = "Vence mañana.";
        } else {
            title = "Recordatorio de pago";
            detail = "Vence el " + due + ".";
        }
        boolean email = client != null && user != null && user.getEmail() != null && !user.getEmail().isBlank();
        // Saved first: a second "Recordar" at the same moment hits the unique index and sends nothing.
        reminderRepository.saveAndFlush(PaymentReminder.builder()
                .paymentId(payment.getId()).sentAt(Instant.now(clock)).remindDay(today).automatic(false)
                .channel(email ? PaymentReminder.Channel.PUSH_EMAIL : PaymentReminder.Channel.PUSH).title(title).build());
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ClientNotice(payment.getClientId(),
                (days < 0 ? "⏰ " : "💳 ") + title,
                EmailTemplates.money(payment.getAmount()) + " · " + payment.getConcept() + ". " + detail
                        + " Puedes pagarlo desde la app.",
                "/client/subscription", "payment"));
        if (email) {
            emailService.queue(client.getId(), user.getEmail(), client.getFirstName() + " " + client.getLastName(),
                    EmailType.PAYMENT_DUE, days < 0 ? "Tienes un pago vencido" : "Recordatorio de pago",
                    emailTemplates.paymentReminder(client.getFirstName(), payment.getConcept(), payment.getAmount(),
                            payment.getDueDate(), days < 0));
        }
    }

    private void notifyDue(Payment payment) {
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.PaymentDue(
                payment.getClientId(), payment.getAmount(), payment.getConcept(), payment.getDueDate()));
    }

    private Payment getMinePending(Long id) {
        Long clientId = clientService.getCurrentClientId();
        Payment payment = getOrThrow(id);
        if (!payment.getClientId().equals(clientId)) {
            // Do not reveal other clients' payments.
            throw new ResourceNotFoundException("No se ha encontrado el pago (puede que se haya eliminado)");
        }
        requireStatus(payment, PaymentStatus.PENDING, "Este pago ya no está pendiente");
        return payment;
    }

    private void requireStatus(Payment payment, PaymentStatus expected, String message) {
        if (payment.getStatus() != expected) {
            throw new BusinessException(message);
        }
    }

    /** Every action on a payment by id (cash, transfer, cancel, refund, the client's own payments). */
    private Payment getOrThrow(Long id) {
        String notFound = "No se ha encontrado el pago (puede que se haya eliminado)";
        Payment payment = paymentRepository.findById(id).orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireClientSpace(payment.getClientId(), notFound);
        return payment;
    }

    private static BigDecimal sum(Collection<Payment> payments) {
        return payments.stream().map(Payment::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static String methodLabel(PaymentMethod method) {
        if (method == null) return "—";
        return switch (method) {
            case CARD -> "Tarjeta";
            case BIZUM -> "Bizum";
            case CASH -> "Efectivo";
            case TRANSFER -> "Transferencia";
        };
    }

    private List<PaymentResponse> toResponses(List<Payment> payments) {
        Set<Long> clientIds = payments.stream().map(Payment::getClientId).collect(Collectors.toSet());
        Map<Long, Client> clients = clientIds.isEmpty() ? Map.of() : clientRepository.findAllById(clientIds).stream()
                .collect(Collectors.toMap(Client::getId, Function.identity()));
        return toResponses(payments, clients);
    }

    /**
     * Responses with the plan of each renewal charge and the latest reminder of each pending one: two
     * queries for the whole list (none when there is nothing to look up), whatever its size.
     */
    private List<PaymentResponse> toResponses(List<Payment> payments, Map<Long, Client> clients) {
        if (payments.isEmpty()) {
            return List.of();
        }
        Set<Long> subscriptionIds = payments.stream().map(Payment::getSubscriptionId).filter(Objects::nonNull)
                .collect(Collectors.toSet());
        Map<Long, SubscriptionPlan> plans = subscriptionIds.isEmpty() ? Map.of()
                : paymentRepository.findPlansOfSubscriptions(subscriptionIds).stream()
                        .collect(Collectors.toMap(SubscriptionPlan::getSubscriptionId, Function.identity(), (a, b) -> a));
        Set<Long> pendingIds = payments.stream().filter(p -> p.getStatus() == PaymentStatus.PENDING).map(Payment::getId)
                .collect(Collectors.toSet());
        Map<Long, PaymentReminder> latest = new HashMap<>();
        Set<Long> remindedToday = new HashSet<>();
        if (!pendingIds.isEmpty()) {
            LocalDate today = LocalDate.now(clock);
            for (PaymentReminder r : reminderRepository.findLatestOf(pendingIds)) {
                // Ties (an automatic and a manual one at the same instant): the manual one is shown.
                latest.merge(r.getPaymentId(), r, (a, b) -> a.isAutomatic() ? b : a);
            }
            remindedToday.addAll(reminderRepository.findManuallyRemindedOn(pendingIds, today));
        }
        return payments.stream()
                .map(p -> toResponse(p, clients.get(p.getClientId()),
                        p.getSubscriptionId() != null ? plans.get(p.getSubscriptionId()) : null,
                        latest.get(p.getId()), remindedToday.contains(p.getId())))
                .toList();
    }

    private PaymentResponse toResponse(Payment p) {
        return toResponse(p, clientRepository.findById(p.getClientId()).orElse(null));
    }

    private PaymentResponse toResponse(Payment p, Client client) {
        return toResponses(List.of(p), client != null ? Map.of(client.getId(), client) : Map.of()).get(0);
    }

    private PaymentResponse toResponse(Payment p, Client client, SubscriptionPlan plan, PaymentReminder lastReminder,
                                       boolean remindedToday) {
        boolean overdue = p.getStatus() == PaymentStatus.PENDING && p.getDueDate().isBefore(LocalDate.now(clock));
        return new PaymentResponse(
                p.getId(), p.getClientId(),
                client != null ? client.getFirstName() + " " + client.getLastName() : null,
                p.getSubscriptionId(), p.getConcept(), p.getAmount(), p.getCurrency(), p.getStatus(), p.getMethod(),
                p.getDueDate(), p.getPeriodStart(), p.getPeriodEnd(), p.getPaidAt(), p.getRefundedAt(),
                p.getProviderReference(), p.getCardBrand(), p.getCardLast4(), p.getBizumPhone(),
                p.getFailedAttempts(), p.getLastFailureReason(), p.getTrainerNotes(), overdue, p.getCreatedAt(),
                p.getTransferNotifiedAt(), p.getLastAttemptAt(),
                plan != null ? plan.getPlanName() : null, plan != null ? plan.getBillingPeriod() : null,
                lastReminder != null ? lastReminder.getSentAt() : null,
                lastReminder != null ? lastReminder.isAutomatic() : null,
                remindedToday);
    }
}
