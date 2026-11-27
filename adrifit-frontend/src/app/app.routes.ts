import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth-guard';
import { roleGuard } from './core/guards/role-guard';
import { passwordChangeGuard } from './core/guards/password-change-guard';
import { privacyGuard } from './core/guards/privacy-guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/landing/landing').then((m) => m.Landing),
  },
  {
    // Public download page: the link to share with clients.
    path: 'app',
    title: 'Descarga AdriFitt',
    loadComponent: () => import('./features/install/install-page').then((m) => m.InstallPage),
  },
  { path: 'descargar', pathMatch: 'full', redirectTo: 'app' },
  // New client intake (public): request → questionnaire → account activation.
  {
    path: 'empezar',
    title: 'Empieza con AdriFitt',
    loadComponent: () => import('./features/public/apply-page').then((m) => m.ApplyPage),
  },
  {
    path: 'cuestionario/:token',
    title: 'Cuestionario · AdriFitt',
    loadComponent: () => import('./features/public/questionnaire-page').then((m) => m.QuestionnairePage),
  },
  {
    path: 'recuperar-contrasena',
    title: 'Recuperar contraseña · AdriFitt',
    loadComponent: () => import('./features/public/forgot-password-page').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'restablecer/:token',
    title: 'Nueva contraseña · AdriFitt',
    loadComponent: () => import('./features/public/reset-password-page').then((m) => m.ResetPasswordPage),
  },
  {
    path: 'activar/:token',
    title: 'Activa tu cuenta · AdriFitt',
    loadComponent: () => import('./features/public/activate-page').then((m) => m.ActivatePage),
  },
  {
    // Where the food catalog comes from (Open Food Facts) and its ODbL download.
    path: 'datos-alimentos',
    title: 'Datos de alimentos · AdriFitt',
    loadComponent: () => import('./features/public/food-data-page').then((m) => m.FoodDataPage),
  },
  // Legal pages (GDPR art. 13, LSSI art. 10, cookies): public, one component.
  {
    path: 'privacidad',
    title: 'Política de privacidad · AdriFitt',
    data: { kind: 'privacy' },
    loadComponent: () => import('./features/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    path: 'aviso-legal',
    title: 'Aviso legal · AdriFitt',
    data: { kind: 'notice' },
    loadComponent: () => import('./features/legal/legal-page').then((m) => m.LegalPage),
  },
  {
    path: 'cookies',
    title: 'Política de cookies · AdriFitt',
    data: { kind: 'cookies' },
    loadComponent: () => import('./features/legal/legal-page').then((m) => m.LegalPage),
  },
  { path: 'politica-de-privacidad', pathMatch: 'full', redirectTo: 'privacidad' },
  {
    // Clients accept the privacy policy and the health-data consent before using the app (privacyGuard).
    path: 'aceptar-privacidad',
    title: 'Tu privacidad · AdriFitt',
    canActivate: [authGuard, roleGuard(['CLIENT'])],
    loadComponent: () => import('./features/legal/privacy-accept-page').then((m) => m.PrivacyAcceptPage),
  },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login/login').then((m) => m.Login),
  },
  {
    path: 'trainer',
    canActivate: [authGuard, roleGuard(['TRAINER'])],
    canActivateChild: [passwordChangeGuard],
    loadComponent: () =>
      import('./layouts/trainer-layout/trainer-layout').then((m) => m.TrainerLayout),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'hoy' },
      // "Hoy" (mockup 05) is the trainer's home; the old address (links, notifications) goes there.
      {
        path: 'hoy',
        loadComponent: () =>
          import('./features/trainer/dashboard/trainer-dashboard').then((m) => m.TrainerDashboard),
      },
      { path: 'dashboard', pathMatch: 'full', redirectTo: 'hoy' },
      {
        path: 'business',
        loadComponent: () =>
          import('./features/trainer/business/trainer-business').then((m) => m.TrainerBusiness),
      },
      {
        path: 'clients',
        loadComponent: () =>
          import('./features/trainer/clients/clients-list').then((m) => m.ClientsList),
      },
      {
        path: 'clients/importar',
        loadComponent: () =>
          import('./features/trainer/clients/import/client-import').then((m) => m.ClientImport),
      },
      {
        path: 'clients/:id',
        loadComponent: () =>
          import('./features/trainer/clients/detail/client-detail-page').then((m) => m.ClientDetailPage),
      },
      {
        path: 'messages',
        loadComponent: () =>
          import('./features/trainer/messages/trainer-messages').then((m) => m.TrainerMessages),
      },
      {
        path: 'reports',
        loadComponent: () =>
          import('./features/trainer/reports/trainer-reports').then((m) => m.TrainerReports),
      },
      {
        path: 'tasks',
        loadComponent: () =>
          import('./features/trainer/tasks/trainer-tasks').then((m) => m.TrainerTasks),
      },
      {
        path: 'payments',
        loadComponent: () =>
          import('./features/trainer/payments/trainer-payments').then((m) => m.TrainerPayments),
      },
      {
        path: 'emails',
        loadComponent: () =>
          import('./features/trainer/emails/trainer-emails').then((m) => m.TrainerEmails),
      },
      {
        path: 'analyses',
        loadComponent: () =>
          import('./features/trainer/analyses/trainer-analyses').then((m) => m.TrainerAnalyses),
      },
      {
        path: 'leads',
        loadComponent: () =>
          import('./features/trainer/leads/trainer-leads').then((m) => m.TrainerLeads),
      },
      // Library (mockup 07): one child route per segment (Rutinas · Dietas · Recetas · Vídeos · Cuestionarios).
      {
        path: 'biblioteca',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'rutinas' },
          {
            path: 'rutinas',
            loadComponent: () =>
              import('./features/trainer/workouts/workout-list').then((m) => m.WorkoutList),
          },
          {
            path: 'dietas',
            loadComponent: () =>
              import('./features/trainer/diets/diet-list').then((m) => m.DietList),
          },
          {
            path: 'recetas',
            loadComponent: () =>
              import('./features/trainer/recipes/recipe-list').then((m) => m.RecipeList),
          },
          {
            path: 'videos',
            loadComponent: () =>
              import('./features/trainer/videos/trainer-videos').then((m) => m.TrainerVideos),
          },
          {
            path: 'cuestionarios',
            loadComponent: () =>
              import('./features/trainer/questionnaires/trainer-questionnaires').then((m) => m.TrainerQuestionnaires),
          },
          {
            path: 'alimentos',
            loadComponent: () =>
              import('./features/trainer/foods/trainer-foods').then((m) => m.TrainerFoods),
          },
        ],
      },
      // Old addresses of the lists (links, notifications, bookmarks); relative, so ?clientId= is kept.
      { path: 'workouts', pathMatch: 'full', redirectTo: 'biblioteca/rutinas' },
      { path: 'diets', pathMatch: 'full', redirectTo: 'biblioteca/dietas' },
      { path: 'videos', pathMatch: 'full', redirectTo: 'biblioteca/videos' },
      { path: 'questionnaires', pathMatch: 'full', redirectTo: 'biblioteca/cuestionarios' },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/trainer/settings/trainer-settings').then((m) => m.TrainerSettings),
      },
      {
        path: 'testimonials',
        loadComponent: () =>
          import('./features/trainer/testimonials/trainer-testimonials').then((m) => m.TrainerTestimonials),
      },
      {
        path: 'plans',
        loadComponent: () => import('./features/trainer/plans/plan-list').then((m) => m.PlanList),
      },
      {
        path: 'plans/new',
        loadComponent: () => import('./features/trainer/plans/plan-form').then((m) => m.PlanForm),
      },
      {
        path: 'plans/:id/edit',
        loadComponent: () => import('./features/trainer/plans/plan-form').then((m) => m.PlanForm),
      },
      {
        path: 'plans/:id',
        loadComponent: () =>
          import('./features/trainer/plans/plan-details').then((m) => m.PlanDetails),
      },
      { path: 'recipes', pathMatch: 'full', redirectTo: 'biblioteca/recetas' },
      {
        path: 'recipes/new',
        loadComponent: () =>
          import('./features/trainer/recipes/recipe-form').then((m) => m.RecipeForm),
      },
      {
        path: 'recipes/:id/edit',
        loadComponent: () =>
          import('./features/trainer/recipes/recipe-form').then((m) => m.RecipeForm),
      },
      {
        path: 'diets/new',
        loadComponent: () =>
          import('./features/trainer/diets/diet-form').then((m) => m.DietForm),
      },
      {
        path: 'diets/:id/edit',
        loadComponent: () =>
          import('./features/trainer/diets/diet-form').then((m) => m.DietForm),
      },
      {
        path: 'diets/:id',
        loadComponent: () =>
          import('./features/trainer/diets/diet-details').then((m) => m.DietDetails),
      },
      {
        path: 'workouts/new',
        loadComponent: () =>
          import('./features/trainer/workouts/workout-form').then((m) => m.WorkoutForm),
      },
      {
        path: 'workouts/:id/edit',
        loadComponent: () =>
          import('./features/trainer/workouts/workout-form').then((m) => m.WorkoutForm),
      },
      {
        path: 'workouts/:id',
        loadComponent: () =>
          import('./features/trainer/workouts/workout-details').then((m) => m.WorkoutDetails),
      },
    ],
  },
  {
    path: 'client',
    canActivate: [authGuard, roleGuard(['CLIENT'])],
    canActivateChild: [passwordChangeGuard, privacyGuard],
    loadComponent: () =>
      import('./layouts/client-layout/client-layout').then((m) => m.ClientLayout),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/client/dashboard/client-dashboard').then((m) => m.ClientDashboard),
      },
      {
        path: 'workout',
        loadComponent: () =>
          import('./features/client/workout/client-workout').then((m) => m.ClientWorkoutView),
      },
      {
        path: 'workout-log',
        loadComponent: () =>
          import('./features/client/workout-log/client-workout-log').then((m) => m.ClientWorkoutLog),
      },
      {
        path: 'diet',
        loadComponent: () =>
          import('./features/client/diet/client-diet').then((m) => m.ClientDietView),
      },
      {
        path: 'report',
        loadComponent: () =>
          import('./features/client/report/client-report').then((m) => m.ClientReport),
      },
      {
        path: 'progress',
        loadComponent: () =>
          import('./features/client/progress/client-progress').then((m) => m.ClientProgress),
      },
      {
        path: 'photos',
        loadComponent: () =>
          import('./features/client/photos/client-photos').then((m) => m.ClientPhotos),
      },
      {
        path: 'videos',
        loadComponent: () =>
          import('./features/client/videos/client-videos').then((m) => m.ClientVideos),
        // Leaving cancels the uploads still running: the page asks first.
        canDeactivate: [(page: { canLeave?: () => Promise<boolean> }) => page.canLeave?.() ?? true],
      },
      {
        path: 'analyses',
        loadComponent: () =>
          import('./features/client/analyses/client-analyses').then((m) => m.ClientAnalyses),
      },
      {
        path: 'supplements',
        loadComponent: () =>
          import('./features/client/supplements/client-supplements').then((m) => m.ClientSupplements),
      },
      {
        path: 'reminders',
        loadComponent: () =>
          import('./features/client/reminders/client-reminders').then((m) => m.ClientReminders),
      },
      {
        path: 'messages',
        loadComponent: () =>
          import('./features/client/messages/client-messages').then((m) => m.ClientMessages),
      },
      {
        path: 'subscription',
        loadComponent: () =>
          import('./features/client/subscription/client-subscription').then((m) => m.ClientSubscription),
      },
      {
        path: 'testimonial',
        loadComponent: () =>
          import('./features/client/testimonial/client-testimonial').then((m) => m.ClientTestimonial),
      },
      {
        path: 'profile',
        loadComponent: () =>
          import('./features/client/profile/client-profile').then((m) => m.ClientProfile),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/client/settings/client-settings').then((m) => m.ClientSettings),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
