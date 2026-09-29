import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { ClientService } from '../../../core/services/client.service';
import { apiErrorMessage } from '../../../shared/utils/download';
import { Client } from '../../../shared/models/client.model';
import { MeResponse } from '../../../shared/models/auth.model';

@Component({
  selector: 'app-client-profile',
  imports: [DatePipe, MatIconModule, RouterLink],
  templateUrl: './client-profile.html',
  styleUrl: './client-profile.scss',
})
export class ClientProfile {
  private readonly auth = inject(AuthService);
  private readonly clientService = inject(ClientService);

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly client = signal<Client | null>(null);
  readonly me = signal<MeResponse | null>(null);

  readonly fullName = computed(() => {
    const c = this.client();
    if (c) return `${c.firstName} ${c.lastName}`;
    const m = this.me();
    return m ? `${m.firstName ?? ''} ${m.lastName ?? ''}`.trim() || m.username : '';
  });
  readonly initials = computed(() =>
    this.fullName()
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase()
  );

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    let pending = 2;
    const done = () => {
      if (--pending === 0) this.loading.set(false);
    };
    this.clientService.findMe().subscribe({
      next: (c) => {
        this.client.set(c);
        done();
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'No se pudieron cargar tus datos.'));
        done();
      },
    });
    this.auth.me().subscribe({
      next: (m) => {
        this.me.set(m);
        done();
      },
      error: () => done(),
    });
  }
}
