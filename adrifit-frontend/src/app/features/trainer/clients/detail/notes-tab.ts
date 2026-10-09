import { Component, ElementRef, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { ClientService } from '../../../../core/services/client.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { LeadService } from '../../../../core/services/lead.service';
import {
  QUESTIONNAIRE_TEMPLATE_LABEL, QuestionnaireTemplateAdmin, QuestionnaireTemplateId, questionnaireLabel,
} from '../../../../shared/models/lead.model';
import { QuestionnaireView } from '../../../../shared/components/questionnaire-view';
import { ClientDetailStore } from './client-detail.store';
import { revealOnRequest } from './reveal';

/** "Notas" tab of the client's file: the trainer's private notes and the initial questionnaire. */
@Component({
  selector: 'app-client-notes-tab',
  imports: [DatePipe, RouterLink, FormsModule, MatIconModule, QuestionnaireView],
  templateUrl: './notes-tab.html',
  styleUrl: './notes-tab.scss',
})
export class NotesTab {
  readonly s = inject(ClientDetailStore);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);
  private readonly leadService = inject(LeadService);

  readonly questionnaires = signal<QuestionnaireTemplateAdmin[]>([]);
  readonly templateOptions = computed<[QuestionnaireTemplateId, string][]>(() => {
    const list = this.questionnaires();
    return list.length
      ? list.map((a) => [a.template.id, questionnaireLabel(a.template.id, list)] as [QuestionnaireTemplateId, string])
      : (Object.entries(QUESTIONNAIRE_TEMPLATE_LABEL) as [QuestionnaireTemplateId, string][]);
  });
  /** "Enviar / Reenviar" open, with the questionnaire chosen. */
  readonly picking = signal(false);
  readonly sending = signal(false);
  template: QuestionnaireTemplateId = 'BASICO';

  templateName(id: string | null | undefined): string {
    return questionnaireLabel(id, this.questionnaires());
  }

  constructor() {
    this.leadService.questionnaires().subscribe({ next: (q) => this.questionnaires.set(q), error: () => {} });
    // "Nota" of the header: straight to the field.
    revealOnRequest(inject(ElementRef), (id) => (id === 'notas' ? 'textarea' : undefined));
  }

  openSend(): void {
    this.template = this.s.questionnaireStatus()?.template ?? 'BASICO';
    this.picking.set(true);
  }

  sendQuestionnaire(): void {
    const c = this.s.client();
    if (!c || this.sending()) return;
    this.sending.set(true);
    this.leadService.sendClientQuestionnaire(c.id, this.template).subscribe({
      next: (st) => {
        this.s.questionnaireStatus.set(st);
        this.s.loadQuestionnaire(c.id);
        this.sending.set(false);
        this.picking.set(false);
        this.notify.success(`Cuestionario enviado a ${c.firstName}.`);
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(err, 'No se pudo enviar el cuestionario.');
      },
    });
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
