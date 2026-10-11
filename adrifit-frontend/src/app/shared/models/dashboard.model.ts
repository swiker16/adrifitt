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
  /** Its plan includes the chat (to remind it there). */
  messagingEnabled: boolean;
}

export interface ReportWithoutFeedback {
  reportId: number;
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  reportDate: string;
  weight: number;
  photoCount: number;
  /** Against the client's previous check-in; null for the first one. */
  weightChange: number | null;
  comments: string | null;
  /** 1 for the client's first check-in, 2 for the second… */
  checkInNumber: number;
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

// ── Panel "Hoy" (screen 05) ──

export interface OverduePayment {
  paymentId: number;
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  concept: string;
  amount: number;
  dueDate: string;
  daysOverdue: number;
  method: 'TRANSFER' | 'CARD' | 'BIZUM' | 'CASH' | null;
  /** The client said it made the transfer (waiting for the trainer's confirmation). */
  transferNotifiedAt: string | null;
  messagingEnabled: boolean;
}

export interface UnreadConversation {
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  unreadCount: number;
  /** The newest unread message (first 160 characters). */
  lastMessage: string | null;
  /** Since when the client has been waiting for an answer. */
  firstUnreadAt: string;
}

export interface VideoToReview {
  videoId: number;
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  exerciseName: string;
  note: string | null;
  uploadedAt: string;
}

export interface EndingWorkout {
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  workoutId: number;
  workoutName: string;
  durationWeeks: number;
  weeksCompleted: number;
  assignedOn: string;
  /** Last day of its planned weeks. */
  endsOn: string;
}

export interface LeadToReview {
  leadId: number;
  firstName: string;
  lastName: string;
  status: 'NEW' | 'QUESTIONNAIRE_COMPLETED';
  objective: string | null;
  planName: string | null;
  /** Request received or questionnaire answered. */
  receivedAt: string;
}

/** Client that may drop out: HIGH (red) or MEDIUM (amber). */
export interface AtRiskClient {
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  level: 'HIGH' | 'MEDIUM';
  /** Days since its last logged session (or since it got the routine); null without an active routine. */
  daysWithoutTraining: number | null;
  /** Null when it never logged a session. */
  lastTrainedOn: string | null;
  /** Check-in periods gone by without one. */
  missedCheckIns: number;
  /** Days trained in the last 2 weeks (windowDays); null when not measured. */
  trainedDays: number | null;
  windowDays: number | null;
  routineDaysPerWeek: number | null;
  overduePayment: boolean;
  /** Days trained in each of the last 4 weeks (7-day blocks ending today), oldest first. */
  weeklyTraining: number[];
  messagingEnabled: boolean;
}

/** This week: done (REVIEW_DONE, PAYMENT_DONE) up to today and due (REVIEW, PAYMENT) from today on. */
export interface AgendaItem {
  date: string;
  type: 'REVIEW' | 'PAYMENT' | 'REVIEW_DONE' | 'PAYMENT_DONE';
  clientId: number;
  clientFirstName: string;
  clientLastName: string;
  amount: number | null;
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
  // ── Panel "Hoy" ──
  /** Pending payments due this month: "% cobrado" = revenue / (revenue + this). */
  pendingThisMonthAmount: number;
  /** Active clients whose check-in was due this week so far, or who sent one this week. */
  checkInsDueThisWeek: number;
  /** Of those, the ones that sent it. */
  checkInsSentThisWeek: number;
  /** All the routines that end within a week (the list brings the first 20). */
  endingWorkoutsCount: number;
  overduePayments: OverduePayment[];
  unreadConversations: UnreadConversation[];
  videosToReview: VideoToReview[];
  endingWorkouts: EndingWorkout[];
  leadsToReview: LeadToReview[];
  atRiskClients: AtRiskClient[];
  weekAgenda: AgendaItem[];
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
  /** Today is a rest day (not trained yet): by the client's training week, or today's diet day is a rest one. */
  restToday?: boolean;
  /** Date (yyyy-MM-dd) of the next day to train, when the client set its training week; else null. */
  nextTrainingOn?: string | null;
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
