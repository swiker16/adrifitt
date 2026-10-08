import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/**
 * Accounts with a temporary password (clients created by the trainer, the trainer account created on
 * the first start) can only reach their settings page until they change it.
 */
export const passwordChangeGuard: CanActivateChildFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const settings = auth.role() === 'TRAINER' ? '/trainer/settings' : '/client/settings';
  if (!auth.mustChangePassword() || state.url.startsWith(settings)) {
    return true;
  }
  return router.createUrlTree([settings]);
};
