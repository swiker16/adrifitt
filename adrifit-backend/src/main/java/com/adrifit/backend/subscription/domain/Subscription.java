package com.adrifit.backend.subscription.domain;

import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.plan.domain.Plan;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import org.hibernate.annotations.Filter;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import lombok.AllArgsConstructor;
import org.hibernate.annotations.ColumnDefault;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "client_id IN (SELECT sc.id FROM clients sc WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "subscriptions")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Subscription {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "plan_id", nullable = false)
    private Plan plan;

    @Column(name = "start_date", nullable = false)
    private LocalDate startDate;

    @Column(name = "end_date")
    private LocalDate endDate;

    @Column(name = "renewal_date", nullable = false)
    private LocalDate renewalDate;

    /**
     * Day the billing periods are counted from (see BillingCalendar): the start date, or the day the
     * trainer reactivated it after its renewal date had passed. Renewals stay on its day of the month.
     */
    @Column(name = "billing_anchor_date", nullable = false)
    private LocalDate billingAnchorDate;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private SubscriptionStatus status;

    @Enumerated(EnumType.STRING)
    @Column(name = "billing_period", nullable = false, length = 20)
    @ColumnDefault("'MONTHLY'")
    @Builder.Default
    private BillingPeriod billingPeriod = BillingPeriod.MONTHLY;

    /**
     * Special conditions: price agreed with this client for each billing period, overriding the
     * plan price (e.g. Premium features for 85 €/month). Null = plan price.
     */
    @Column(name = "custom_price", precision = 10, scale = 2)
    private java.math.BigDecimal customPrice;

    @Column(name = "custom_price_note", length = 200)
    private String customPriceNote;

    /** "Current" subscription of the client (only one per client). PAUSED ones are still current. */
    @Column(nullable = false)
    @Builder.Default
    private boolean active = true;

    /** The client asked to cancel: stays ACTIVE until renewalDate, then it is closed without charging. */
    @Column(name = "cancel_at_period_end", nullable = false)
    @ColumnDefault("false")
    private boolean cancelAtPeriodEnd;

    @Column(name = "cancelled_at")
    private Instant cancelledAt;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @LastModifiedDate
    @Column(name = "updated_at")
    private Instant updatedAt;

    @PrePersist
    void defaultBillingAnchor() {
        if (billingAnchorDate == null) {
            billingAnchorDate = startDate;
        }
    }

    /** Amount charged every billing period (special price if any, else the plan price). */
    public java.math.BigDecimal effectivePrice() {
        if (customPrice != null) {
            return customPrice;
        }
        java.math.BigDecimal price = plan.priceFor(billingPeriod);
        return price != null ? price : plan.getMonthlyPrice().multiply(java.math.BigDecimal.valueOf(billingPeriod.months()));
    }

    /** Effective price normalised to one month (for MRR). */
    public java.math.BigDecimal monthlyEquivalent() {
        return effectivePrice().divide(java.math.BigDecimal.valueOf(billingPeriod.months()), 2, java.math.RoundingMode.HALF_UP);
    }
}
