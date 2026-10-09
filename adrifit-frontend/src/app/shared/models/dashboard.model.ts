import { Client } from './client.model';
import { WeeklyReport } from './report.model';
import { Subscription } from './subscription.model';
import { WorkoutDay } from './workout-log.model';

export interface PlanDistribution {
  planId: number;
  planName: string;
  clients: number;
}

export interface PendingReview {
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  planName: string;
  renewalDate: string;
  nextReviewDate: string;
  daysSinceLastReview: number;
}

export interface ReportWithoutFeedback {
  reportId: number;
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  reportDate: string;
  weight: number;
}

export interface ClientWithoutWorkout {
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  planName: string;
  lastWorkoutName?: string;
}

export interface UpcomingRenewal {
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  planName: string;
  amount: number;
  renewalDate: string;
  daysUntilRenewal: number;
}

export interface ActivityItem {
  type: string;
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  description: string;
  occurredAt: string;
}

export interface TrainerDashboard {
  totalClients: number;
  activeClients: number;
  totalReports: number;
  reviewsPending: number;
  reviewsThisWeek: number;
  reportsThisWeek: number;
  reportsPendingFeedback: number;
  newClientsThisMonth: number;
  clientsWithoutWorkout: number;
  upcomingRenewalsCount: number;
  clientsPerPlan: PlanDistribution[];
  pendingReviews: PendingReview[];
  reportsWithoutFeedback: ReportWithoutFeedback[];
  clientsWithoutWorkouts: ClientWithoutWorkout[];
  upcomingRenewals: UpcomingRenewal[];
  recentActivity: ActivityItem[];
  pendingAnalyses: number;
  unreadMessages: number;
  pendingPaymentsCount: number;
  pendingPaymentsAmount: number;
  overduePaymentsCount: number;
  tasksDue: number;
  pendingVideos: number;
  pendingLeads: number;
  /** Client reviews waiting for approval (hidden from the landing until then). */
  pendingTestimonials: number;
  revenueThisMonth: number;
  monthlyRecurringRevenue: number;
}

export interface ClientDashboard {
  profile: Client;
  totalReports: number;
  latestReport: WeeklyReport | null;
  subscription: Subscription | null;
  pendingPayments: number;
  pendingAmount: number;
  overduePayments: boolean;
  nextReviewDate: string | null;
  unreadMessages: number;
  messagingEnabled: boolean;
  pdfExportEnabled: boolean;
  workoutLogsThisWeek: number;
  totalWorkoutLogs: number;
  totalPhotos: number;
  activeWorkoutName: string | null;
  activeDietName: string | null;
  hasTestimonial: boolean;
  startWeight: number | null;
  currentWeight: number | null;
  newVideos: number;
  /** Monday to Sunday of this week (yyyy-MM-dd) and whether a session was logged that day. */
  weekDays: WeekDay[];
  /** Sessions a week of the active routine (its days per week, or its number of days); null without one. */
  weeklyTarget: number | null;
  /** Days of the active routine not logged this week, the due one first. */
  remainingDays: WorkoutDay[];
  /** Today's day of the active diet (days follow one another from its start date); null without a diet. */
  dietToday: DietToday | null;
}

export interface WeekDay {
  date: string;
  trained: boolean;
}

export interface DietToday {
  dayNumber: number;
  dayName: string;
  dayCount: number;
  mealCount: number;
  /** Totals of the day's foods; null when none of them has the value. */
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}
