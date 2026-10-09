import { PaymentMethod } from './payment.model';

export interface MonthAmount {
  /** yyyy-MM */
  month: string;
  amount: number;
  payments: number;
}

export interface MethodAmount {
  method: PaymentMethod;
  amount: number;
  payments: number;
}

export interface PlanBreakdown {
  planId: number;
  planName: string;
  monthlyPrice: number;
  activeClients: number;
  mrr: number;
}

export interface MonthCount {
  month: string;
  count: number;
}

export interface BusinessOverview {
  totalClients: number;
  activeSubscriptions: number;
  pausedSubscriptions: number;
  cancellationsLast30Days: number;
  monthlyRecurringRevenue: number;
  revenueThisMonth: number;
  revenueLastMonth: number;
  revenueLast12Months: number;
  refundedLast12Months: number;
  pendingAmount: number;
  overdueAmount: number;
  averageRevenuePerActiveClient: number;
  churnRatePercent: number;
  revenueByMonth: MonthAmount[];
  revenueByMethod: MethodAmount[];
  plans: PlanBreakdown[];
  newClientsByMonth: MonthCount[];
  /** Cancellations per month (a plan change is not one), same 12 months as newClientsByMonth. */
  cancellationsByMonth: MonthCount[];
  newClientsLast30Days: number;
  /** Active subscriptions with a special price. */
  customPriceClients: number;
  /** Clients with something pending / overdue. */
  pendingClients: number;
  overdueClients: number;
  /** Who it is, only when exactly one client is overdue. */
  overdueClientName: string | null;
}
