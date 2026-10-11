import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { authInterceptor } from './auth-interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getToken: () => 'tkn', logout: () => undefined } },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('sends uploads past the service worker, keeping the token', () => {
    const fd = new FormData();
    fd.append('file', new Blob(['x']), 'v.mov');
    http.post('/api/videos/me', fd).subscribe();
    const req = backend.expectOne((r) => r.url === '/api/videos/me');
    expect(req.request.params.get('ngsw-bypass')).toBe('true');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tkn');
    expect(req.request.body).toBe(fd);
    req.flush({});
  });

  it('leaves other requests to the service worker', () => {
    http.post('/api/videos/me/seen', {}).subscribe();
    const req = backend.expectOne('/api/videos/me/seen');
    expect(req.request.params.has('ngsw-bypass')).toBeFalse();
    req.flush({});
  });
});
