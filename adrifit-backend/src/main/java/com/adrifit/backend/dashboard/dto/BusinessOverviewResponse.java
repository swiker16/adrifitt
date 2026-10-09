package com.adrifit.backend.dashboard.dto;

import java.math.BigDecimal;
import java.util.List;

/** "Información general del negocio" for the trainer. Amounts in EUR. */
public record BusinessOverviewResponse(
        long totalClients,
        long activeSubscriptions,
        long pausedSubscriptions,
        /* Cancelled subscriptions that ended in the last 30 days (a plan change is not a cancellation). */
        long cancellationsLast30Days,
        /* Monthly recurring revenue: sum of the monthly price of ACTIVE subscriptions. */
        BigDecimal monthlyRecurringRevenue,
        BigDecimal revenueThisMonth,
        BigDecimal revenueLastMonth,
        BigDecimal revenueLast12Months,
        BigDecimal refundedLast12Months,
        BigDecimal pendingAmount,
        BigDecimal overdueAmount,
        BigDecimal averageRevenuePerActiveClient,
        /* Cancellations in the last 30 days / active subscriptions at the start of that window (%). */
        BigDecimal churnRatePercent,
        List<MonthAmount> revenueByMonth,
        List<MethodAmount> revenueByMethod,
        List<PlanBreakdown> plans,
        List<MonthCount> newClientsByMonth,
        /* Cancellations per month (end date), the same 12 months as newClientsByMonth. */
        List<MonthCount> cancellationsByMonth,
        long newClientsLast30Days,
        /* Active subscriptions with a special price (the MRR counts what they really pay). */
        long customPriceClients,
        /* Clients with something pending / overdue, and who it is when only one client is overdue. */
        long pendingClients,
        long overdueClients,
        String overdueClientName
) {

    public record MonthAmount(String month, BigDecimal amount, long payments) {}

    public record MethodAmount(String method, BigDecimal amount, long payments) {}

    public record PlanBreakdown(Long planId, String planName, BigDecimal monthlyPrice, long activeClients, BigDecimal mrr) {}

    public record MonthCount(String month, long count) {}
}
