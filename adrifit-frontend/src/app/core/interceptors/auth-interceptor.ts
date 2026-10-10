import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.getToken();

  // Uploads skip the PWA service worker: on iPhone, a request with a file (a video just recorded,
  // a photo) that passes through it reaches the server without the file ("Falta un dato
  // obligatorio: Archivo"). The query param is the worker's own opt-out and needs no CORS preflight.
  const upload = req.body instanceof FormData;
  const authReq = token || upload
    ? req.clone({
        setHeaders: token ? { Authorization: `Bearer ${token}` } : {},
        setParams: upload ? { 'ngsw-bypass': 'true' } : {},
      })
    : req;

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && token) {
        auth.logout(true);
      }
      return throwError(() => error);
    })
  );
};
