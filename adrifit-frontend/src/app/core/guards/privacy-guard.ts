import { inject } from '@angular/core';
import { CanActivateChildFn, Router } from '@angular/router';
import { map } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { PrivacyService } from '../services/privacy.service';

/**
 * GDPR: a client must accept the current privacy policy and give explicit consent for his health data before
 * using the app (also when the policy changes). Clients still on a temporary password change it first.
 */
export const privacyGuard: CanActivateChildFn = () => {
  const auth = inject(AuthService);
  const privacy = inject(PrivacyService);
  const router = inject(Router);
  const user = auth.user();
  if (auth.role() !== 'CLIENT' || !user || auth.mustChangePassword()) {
    return true;
  }
  return privacy.isAccepted(user.userId).pipe(map((ok) => ok || router.createUrlTree(['/aceptar-privacidad'])));
};
