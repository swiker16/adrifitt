package com.adrifit.backend.payment.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.settings.AppSetting;
import com.adrifit.backend.common.settings.AppSettingRepository;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigInteger;
import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The trainer's bank account where clients pay by transfer. Edited by the trainer in Ajustes; until
 * then an example account is shown (and marked as such).
 */
@Service
@Transactional(readOnly = true)
public class BankDetailsService {

    private final com.adrifit.backend.common.space.SpaceContext space;

    static final String HOLDER = "payments.bank.holder";
    static final String IBAN = "payments.bank.iban";
    static final String BANK = "payments.bank.name";

    /** Example values (a standard example IBAN, not a real account). */
    static final String EXAMPLE_HOLDER = "Titular de ejemplo";
    static final String EXAMPLE_IBAN = "ES9121000418450200051332";
    static final String EXAMPLE_BANK = "Banco de ejemplo";

    public record BankDetails(String holder, String iban, String bankName, boolean example) {
    }

    public record BankDetailsRequest(
            @NotBlank(message = "Indica el titular de la cuenta") @Size(max = 120) String holder,
            @NotBlank(message = "Indica el IBAN") @Size(max = 42) String iban,
            @Size(max = 80) String bankName) {
    }

    private final AppSettingRepository settings;
    private final Clock clock;

    public BankDetailsService(AppSettingRepository settings,
            com.adrifit.backend.common.space.SpaceContext space, Clock clock) {
        this.clock = clock;
        this.space = space;
        this.settings = settings;
    }

    public BankDetails get() {
        String iban = value(IBAN);
        if (iban == null) {
            return new BankDetails(EXAMPLE_HOLDER, format(EXAMPLE_IBAN), EXAMPLE_BANK, true);
        }
        return new BankDetails(value(HOLDER), format(iban), value(BANK), false);
    }

    @Transactional
    public BankDetails update(BankDetailsRequest request) {
        space.requireRealTrainer();
        String iban = normalize(request.iban());
        if (!validIban(iban)) {
            throw new BusinessException("El IBAN no es válido. Revisa que esté completo (ES + 22 cifras en España).");
        }
        save(HOLDER, request.holder().trim());
        save(IBAN, iban);
        save(BANK, request.bankName() == null ? "" : request.bankName().trim());
        return get();
    }

    private String value(String key) {
        return settings.findById(key).map(AppSetting::getValue).filter(v -> !v.isBlank()).orElse(null);
    }

    private void save(String key, String value) {
        AppSetting s = settings.findById(key).orElseGet(AppSetting::new);
        s.setKey(key);
        s.setValue(value);
        s.setUpdatedAt(Instant.now(clock));
        settings.save(s);
    }

    static String normalize(String iban) {
        return iban == null ? "" : iban.replaceAll("[\\s-]", "").toUpperCase(Locale.ROOT);
    }

    /** ES91 2100 0418 4502 0005 1332 (groups of four). */
    static String format(String iban) {
        return normalize(iban).replaceAll("(.{4})(?!$)", "$1 ");
    }

    /** ISO 13616 check digits (mod 97). */
    static boolean validIban(String iban) {
        if (!iban.matches("[A-Z]{2}\\d{2}[A-Z0-9]{10,30}") || (iban.startsWith("ES") && iban.length() != 24)) {
            return false;
        }
        String rearranged = iban.substring(4) + iban.substring(0, 4);
        StringBuilder digits = new StringBuilder();
        for (char c : rearranged.toCharArray()) {
            digits.append(Character.isLetter(c) ? String.valueOf(c - 'A' + 10) : String.valueOf(c));
        }
        return new BigInteger(digits.toString()).mod(BigInteger.valueOf(97)).intValue() == 1;
    }
}
