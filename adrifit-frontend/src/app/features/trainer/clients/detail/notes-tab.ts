import { Component, ElementRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ClientService } from '../../../../core/services/client.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { QuestionnaireView } from '../../../../shared/components/questionnaire-view';
import { ClientDetailStore } from './client-detail.store';
import { revealOnRequest } from './reveal';

/** "Notas" tab of the client's file: the trainer's private notes and the initial questionnaire. */
@Component({
  selector: 'app-client-notes-tab',
  imports: [FormsModule, MatIconModule, QuestionnaireView],
  templateUrl: './notes-tab.html',
  styleUrl: './notes-tab.scss',
})
export class NotesTab {
  readonly s = inject(ClientDetailStore);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);

  constructor() {
    // "Nota" of the header: straight to the field.
    revealOnRequest(inject(ElementRef), (id) => (id === 'notas' ? 'textarea' : undefined));
  }

  saveNotes(): void {
    const c = this.s.client();
    if (!c || this.s.savingNotes()) return;
    this.s.savingNotes.set(true);
    this.clientService
      .update(c.id, {
        firstName: c.firstName,
        lastName: c.lastName,
        phone: c.phone,
        birthDate: c.birthDate,
        objective: c.objective,
        notes: this.s.notes(),
      })
      .subscribe({
        next: (updated) => {
          this.s.client.set(updated);
          this.s.notes.set(updated.notes ?? '');
          this.s.savingNotes.set(false);
          this.s.notesSaved.set(true);
          this.notify.success('Notas guardadas.');
          setTimeout(() => this.s.notesSaved.set(false), 2500);
        },
        error: (err) => {
          this.s.savingNotes.set(false);
          this.notify.error(err, 'No se pudieron guardar las notas.');
        },
      });
  }
}
