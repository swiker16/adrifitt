import { Component, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ClientService } from '../../../../core/services/client.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { SecureImg } from '../../../../shared/components/secure-img';
import { ClientDetailStore } from './client-detail.store';
import { SummaryTab } from './summary-tab';
import { PlanTab } from './plan-tab';
import { ProgressTab } from './progress-tab';
import { PaymentsTab } from './payments-tab';
import { NotesTab } from './notes-tab';

/**
 * Client's file (trainer): header with the client's data and actions, the tab bar and one component per
 * tab (summary, plan, progress, payments, notes). The state lives in {@link ClientDetailStore}.
 */
@Component({
  selector: 'app-client-detail',
  imports: [RouterLink, DatePipe, FormsModule, MatIconModule, SecureImg, SummaryTab, PlanTab, ProgressTab, PaymentsTab, NotesTab],
  providers: [ClientDetailStore],
  templateUrl: './client-detail.html',
  styleUrl: './client-detail.scss',
})
export class ClientDetail {
  readonly s = inject(ClientDetailStore);
  private readonly clientService = inject(ClientService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);

  // Bound from the :id route param via withComponentInputBinding().
  readonly id = input.required<string>();
  /** ?tab= and ?asignar=rutina (links from "Hoy"), see ClientDetailStore.openTabFromLink. */
  readonly tab = input<string | undefined>();
  readonly asignar = input<string | undefined>();

  // Edit profile
  readonly editOpen = signal(false);
  /** "Eliminar cliente" confirmation (the trainer types the client's name). */
  readonly deleteOpen = signal(false);
  readonly deleting = signal(false);
  deleteConfirm = '';
  readonly savingEdit = signal(false);
  editForm: { firstName: string; lastName: string; phone: string; birthDate: string; objective: string; sex: 'MUJER' | 'HOMBRE' | 'OTRO' | '' } =
    { firstName: '', lastName: '', phone: '', birthDate: '', objective: '', sex: '' };

  // Reset password
  readonly resettingPassword = signal(false);
  readonly tempPassword = signal<string | null>(null);
  readonly uploadingPhoto = signal(false);

  constructor() {
    queueMicrotask(() => {
      this.s.openTabFromLink(this.tab(), this.asignar());
      this.s.load(Number(this.id()));
    });
  }

  // ── Edit profile ──────────────────────────────────────────────────────

  openEdit(): void {
    const c = this.s.client();
    if (!c) return;
    this.editForm = {
      firstName: c.firstName,
      lastName: c.lastName,
      phone: c.phone ?? '',
      birthDate: c.birthDate ?? '',
      objective: c.objective ?? '',
      sex: c.sex ?? '',
    };
    this.editOpen.set(true);
  }

  saveEdit(): void {
    const c = this.s.client();
    if (!c) return;
    const f = this.editForm;
    if (!f.firstName.trim() || !f.lastName.trim()) {
      this.notify.error('Nombre y apellidos son obligatorios.');
      return;
    }
    this.savingEdit.set(true);
    this.clientService
      .update(c.id, {
        firstName: f.firstName.trim(),
        lastName: f.lastName.trim(),
        phone: f.phone.trim() || undefined,
        birthDate: f.birthDate || undefined,
        objective: f.objective.trim() || undefined,
        notes: c.notes,
        sex: f.sex || null,
      })
      .subscribe({
        next: (updated) => {
          this.s.client.set(updated);
          this.savingEdit.set(false);
          this.editOpen.set(false);
          this.notify.success('Datos del cliente actualizados.');
        },
        error: (err) => {
          this.savingEdit.set(false);
          this.notify.error(err, 'No se pudieron guardar los cambios.');
        },
      });
  }

  // ── Delete client ─────────────────────────────────────────────────────

  openDelete(): void {
    this.editOpen.set(false);
    this.deleteConfirm = '';
    this.deleteOpen.set(true);
  }

  /** The trainer has typed the client's full name (case and accents don't matter). */
  deleteConfirmed(): boolean {
    const c = this.s.client();
    const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    return !!c && norm(this.deleteConfirm) === norm(`${c.firstName} ${c.lastName}`);
  }

  deleteClient(): void {
    const c = this.s.client();
    if (!c || !this.deleteConfirmed() || this.deleting()) return;
    this.deleting.set(true);
    this.clientService.delete(c.id).subscribe({
      next: () => {
        this.deleting.set(false);
        this.deleteOpen.set(false);
        this.notify.success(`${c.firstName} ${c.lastName} se ha eliminado.`);
        this.router.navigateByUrl('/trainer/clients');
      },
      error: (err) => {
        this.deleting.set(false);
        this.notify.error(err, 'No se pudo eliminar el cliente.');
      },
    });
  }

  // ── Reset password ────────────────────────────────────────────────────

  resetPassword(): void {
    const c = this.s.client();
    if (!c) return;
    const ok = confirm(
      `¿Restablecer la contraseña de ${c.firstName} ${c.lastName}? Se generará una contraseña temporal que tendrá que cambiar al entrar.`,
    );
    if (!ok) return;
    this.resettingPassword.set(true);
    this.clientService.resetPassword(c.id).subscribe({
      next: (r) => {
        this.resettingPassword.set(false);
        this.tempPassword.set(r.temporaryPassword);
      },
      error: (err) => {
        this.resettingPassword.set(false);
        this.notify.error(err, 'No se pudo restablecer la contraseña.');
      },
    });
  }

  copyTempPassword(): void {
    const pwd = this.tempPassword();
    if (!pwd || !navigator.clipboard) return;
    navigator.clipboard.writeText(pwd).then(
      () => this.notify.success('Contraseña copiada al portapapeles.'),
      () => this.notify.error('No se pudo copiar. Cópiala manualmente.'),
    );
  }

  // ── Profile photo ─────────────────────────────────────────────────────

  onPhotoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.uploadingPhoto.set(true);
    this.clientService.uploadPhoto(this.s.clientId(), file).subscribe({
      next: (updated) => {
        this.s.client.set(updated);
        this.uploadingPhoto.set(false);
      },
      error: (err) => {
        this.uploadingPhoto.set(false);
        input.value = '';
        this.notify.error(err, 'No se pudo subir la foto.');
      },
      // Cleared only now: on iPhone clearing the picker earlier can drop the file before it is sent.
      complete: () => (input.value = ''),
    });
  }
}
