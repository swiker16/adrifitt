import { Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { SecureImg } from '../../../../shared/components/secure-img';
import { LineChart } from '../../../../shared/components/line-chart';
import { ClientDetailStore } from './client-detail.store';
import { dayOf, num, orderedPhotos, shortDay, signed } from './client-file.utils';

interface Activity {
  key: string;
  icon: string;
  tone: string;
  title: string;
  sub: string;
  /** yyyy-MM-dd or an instant (sorting and the date shown). */
  at: string;
  pending?: boolean;
  /** A logged workout: the item opens it in "Entrenos". */
  logId?: number;
}

/** "Resumen" tab of the client's file: last check-in, routine, diet, weight and recent activity. */
@Component({
  selector: 'app-client-summary-tab',
  imports: [DatePipe, RouterLink, MatIconModule, SecureImg, LineChart],
  templateUrl: './summary-tab.html',
  styleUrl: './summary-tab.scss',
})
export class SummaryTab {
  readonly s = inject(ClientDetailStore);

  readonly last = computed(() => {
    const r = this.s.latestReport();
    if (!r) return null;
    const delta = this.s.wDeltas().get(r.id);
    return {
      report: r,
      number: this.s.reportNumber().get(r.id) ?? this.s.reports().length,
      weight: `${num(r.weight)} kg`,
      delta: delta != null && delta !== 0 ? `${signed(delta)} kg` : null,
      photos: orderedPhotos(r.photos ?? []),
      pending: !r.coachFeedback?.trim(),
    };
  });

  readonly weightSummary = computed(() => {
    const first = this.s.firstReport();
    const d = this.s.weightDelta();
    if (!first || d === null) return null;
    return `${signed(d)} kg desde el ${shortDay(first.createdAt, this.s.today)}`;
  });

  /** Check-ins, logged sessions and payments, newest first. */
  readonly activity = computed<Activity[]>(() => {
    const items: Activity[] = [];
    for (const r of this.s.reports().slice(0, 6)) {
      const n = r.photos?.length ?? 0;
      items.push({
        key: 'r' + r.id, icon: 'assignment', tone: 'brand', at: r.createdAt,
        title: `Seguimiento nº ${this.s.reportNumber().get(r.id) ?? ''}`.trim(),
        sub: [`${num(r.weight)} kg`, n ? `${n} ${n === 1 ? 'foto' : 'fotos'}` : '', r.coachFeedback ? 'con feedback' : ''].filter(Boolean).join(' · '),
        pending: !r.coachFeedback?.trim(),
      });
    }
    for (const l of this.s.workoutLogs().slice(0, 6)) {
      items.push({
        key: 'l' + l.id, icon: 'fitness_center', tone: 'success', at: l.performedOn,
        title: `Entreno: ${l.dayName || l.workoutName}`,
        sub: `${l.totalSets} series · ${num(l.totalVolumeKg, 0)} kg de volumen`,
        logId: l.id,
      });
    }
    for (const p of this.s.payments().filter((x) => x.status === 'PAID' && x.paidAt).slice(0, 4)) {
      items.push({
        key: 'p' + p.id, icon: 'payments', tone: 'info', at: p.paidAt!,
        title: 'Pago recibido', sub: `${num(p.amount, 2)} € · ${p.concept}`,
      });
    }
    return items.sort((a, b) => dayOf(b.at).localeCompare(dayOf(a.at)) || b.at.localeCompare(a.at)).slice(0, 6);
  });

  shortDay(iso: string): string {
    return shortDay(iso, this.s.today);
  }
}
