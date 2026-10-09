export type BillingPeriod = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL';

export const BILLING_PERIODS: BillingPeriod[] = ['MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'];

export const BILLING_PERIOD_LABEL: Record<BillingPeriod, string> = {
  MONTHLY: 'Mensual',
  QUARTERLY: 'Trimestral',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
};

/** Short suffix for prices, e.g. "117 € /mes", "345 € /trimestre". */
export const BILLING_PERIOD_SUFFIX: Record<BillingPeriod, string> = {
  MONTHLY: '/mes',
  QUARTERLY: '/trimestre',
  SEMIANNUAL: '/semestre',
  ANNUAL: '/año',
};

export const BILLING_PERIOD_MONTHS: Record<BillingPeriod, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  ANNUAL: 12,
};

/** A billing option offered by a plan (only periods with a price are listed). */
export interface PlanPeriodPrice {
  period: BillingPeriod;
  months: number;
  price: number;
  monthlyEquivalent: number;
  /** Saving vs. paying monthly for the same months, in %. */
  savingPercent: number;
}

export interface Plan {
  id: number;
  name: string;
  description?: string;
  monthlyPrice: number;
  quarterlyPrice: number | null;
  semiannualPrice: number | null;
  annualPrice: number | null;
  prices: PlanPeriodPrice[];
  /** What the plan includes, one item per entry ("Título: descripción"). */
  features: string[];
  reviewFrequencyDays: number;
  messagingEnabled: boolean;
  analyticsEnabled: boolean;
  pdfExportEnabled: boolean;
  prioritySupport: boolean;
  active: boolean;
  /** Premium questionnaire and body measurements in every check-in. */
  bodyMeasurements: boolean;
  createdAt: string;
  /** Only for the trainer: clients and income of the plan in his space. */
  stats?: PlanStats;
}

/** A client with the plan (avatars on the plan card). */
export interface PlanSampleClient {
  id: number;
  name: string;
  initials: string;
}

export interface PlanStats {
  activeClients: number;
  pausedClients: number;
  /** What the active subscriptions really pay, per month. */
  mrr: number;
  /** Every subscription to the plan, past and current. */
  subscriptionsCount: number;
  /** No subscription points to it (in any space): it can be deleted for good. */
  deletable: boolean;
  /** Up to 3 clients with an active subscription, newest first. */
  sampleClients: PlanSampleClient[];
}

export interface PlanRequest {
  name: string;
  description?: string;
  monthlyPrice: number;
  quarterlyPrice?: number | null;
  semiannualPrice?: number | null;
  annualPrice?: number | null;
  /** One feature per line. */
  features?: string | null;
  reviewFrequencyDays: number;
  messagingEnabled: boolean;
  analyticsEnabled: boolean;
  pdfExportEnabled: boolean;
  prioritySupport: boolean;
  active?: boolean;
  bodyMeasurements: boolean;
}

/** Who a price change reaches at the next renewal, for one billing period (GET /api/plans/{id}/impact). */
export interface PlanImpact {
  period: BillingPeriod;
  /** Current subscriptions (active or paused) that pay this period, in the trainer's space. */
  activeSubscriptions: number;
  /** Of those, the ones with a special price: they keep paying it. */
  withCustomPrice: number;
  /** Of those without a special price, the ones that end at their renewal (they don't renew). */
  cancelling: number;
}

/** A client with a current subscription to the plan (GET /api/plans/{id}/subscribers, trainer only). */
export interface PlanSubscriber {
  clientId: number;
  firstName: string;
  lastName: string | null;
  status: 'ACTIVE' | 'PAUSED';
  billingPeriod: BillingPeriod;
  /** What the client pays every period (special price if any, else the plan's). */
  effectivePrice: number;
  /** That price per month. */
  monthlyEquivalent: number;
  /** Special price agreed with the client; null = the plan's price. */
  customPrice: number | null;
  /** Next renewal; the last day of access when cancelAtPeriodEnd. */
  renewalDate: string;
  /** The client cancelled: it ends at the renewal date without charging. */
  cancelAtPeriodEnd: boolean;
  startDate: string;
  /** The client has a pending charge past its due date. */
  hasOverduePayment: boolean;
}

export type PlanFunctionKey = 'messagingEnabled' | 'analyticsEnabled' | 'pdfExportEnabled' | 'prioritySupport' | 'bodyMeasurements';

/** What a plan unlocks in the app: switches of the plan editor and labels of the client's plan card. */
export const PLAN_FUNCTIONS: { key: PlanFunctionKey; icon: string; label: string; short: string; hint: string }[] = [
  { key: 'messagingEnabled', icon: 'chat', label: 'Chat con el coach', short: 'Chat', hint: 'Mensajería con el entrenador' },
  { key: 'analyticsEnabled', icon: 'insights', label: 'Analíticas de evolución', short: 'Analíticas', hint: 'Gráficas de evolución' },
  { key: 'pdfExportEnabled', icon: 'picture_as_pdf', label: 'Informes en PDF', short: 'PDF', hint: 'Descarga de informes' },
  { key: 'prioritySupport', icon: 'support_agent', label: 'Soporte prioritario', short: 'Soporte prioritario', hint: 'Respuesta preferente' },
  { key: 'bodyMeasurements', icon: 'straighten', label: 'Medidas corporales', short: 'Medidas', hint: 'Cuestionario Premium y medidas en cada seguimiento' },
];

/**
 * Periods a plan offers with their monthly equivalent and saving vs. paying monthly, the same way the
 * server fills `Plan.prices` (PlanMapper): for a plan that is not saved yet (editor preview).
 */
export function periodPrices(prices: Partial<Record<BillingPeriod, number | null>>): PlanPeriodPrice[] {
  const monthly = prices.MONTHLY ?? null;
  const list: PlanPeriodPrice[] = [];
  for (const period of BILLING_PERIODS) {
    const price = prices[period];
    if (price === null || price === undefined) continue;
    const months = BILLING_PERIOD_MONTHS[period];
    let savingPercent = 0;
    if (monthly && monthly > 0 && period !== 'MONTHLY') {
      const full = monthly * months;
      savingPercent = Math.max(0, Math.round(((full - price) * 100) / full));
    }
    list.push({ period, months, price, monthlyEquivalent: Math.round((price / months) * 100) / 100, savingPercent });
  }
  return list;
}

/** Icon of a plan from its name (there is no icon field); a premium badge by default, a box when inactive. */
export function planIcon(plan: Pick<Plan, 'name' | 'active'>): string {
  const n = (plan.name ?? '').toLowerCase();
  if (!plan.active) return 'inventory_2';
  if (/online|remot|distancia/.test(n)) return 'wifi';
  if (/presencial|gimnasio|personal/.test(n)) return 'sports_gymnastics';
  if (/b[aá]sic|esencial|start|inicio/.test(n)) return 'fitness_center';
  if (/nutri|dieta/.test(n)) return 'restaurant';
  return 'workspace_premium';
}

/** Splits "Título: descripción" into its parts (description may be empty). */
export function splitFeature(feature: string): { title: string; detail: string } {
  const i = feature.indexOf(':');
  if (i <= 0 || i > 70) return { title: feature, detail: '' };
  return { title: feature.slice(0, i).trim(), detail: feature.slice(i + 1).trim() };
}
