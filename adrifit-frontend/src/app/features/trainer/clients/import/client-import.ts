import { AfterViewInit, Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import {
  ClientImportService, ImportInvite, ImportInvites, ImportIssue, ImportPreview, ImportResult, InviteStatus,
} from '../../../../core/services/client-import.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { apiErrorMessage, saveBlob } from '../../../../shared/utils/download';

type Tab = 'clientes' | 'rutinas' | 'dietas';

const STATUS: Record<InviteStatus, { label: string; tone: string }> = {
  PENDING: { label: 'Sin invitar', tone: 'warning' },
  SENT: { label: 'Invitación enviada', tone: 'info' },
  EXPIRED: { label: 'Enlace caducado', tone: 'danger' },
  ACTIVE: { label: 'Cuenta activada', tone: 'success' },
};

/**
 * Clientes › Importar. 1) The trainer downloads the Excel template and fills it in; 2) uploads it and
 * reviews the preview (clients, routines, diets, supplements and questionnaires, plus every problem
 * row by row; nothing is saved yet); 3) imports it: the clients get their account without any email;
 * 4) when everything looks right in the app, «Enviar» emails each one the link to activate the account.
 */
@Component({
  selector: 'app-client-import',
  imports: [MatIconModule, RouterLink, DatePipe],
  templateUrl: './client-import.html',
  styleUrl: './client-import.scss',
})
export class ClientImport implements OnInit, AfterViewInit {
  private readonly service = inject(ClientImportService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  private readonly invitesSection = viewChild<ElementRef<HTMLElement>>('invitesSection');

  readonly downloading = signal(false);
  readonly file = signal<File | null>(null);
  readonly dragging = signal(false);
  readonly checking = signal(false);
  readonly preview = signal<ImportPreview | null>(null);
  readonly tab = signal<Tab>('clientes');
  /** Rows of the clients table opened to see everything. */
  readonly open = signal<Set<number>>(new Set());
  readonly importing = signal(false);
  readonly result = signal<ImportResult | null>(null);
  readonly showWarnings = signal(false);

  readonly invites = signal<ImportInvites | null>(null);
  readonly invitesError = signal(false);
  readonly confirmOpen = signal(false);
  /** Who the confirm dialog sends to: everyone pending, or one client again. */
  readonly sendTarget = signal<ImportInvite | null>(null);
  readonly message = signal('');
  readonly sending = signal(false);

  readonly totals = computed(() => this.preview()?.totals ?? null);
  readonly errorsBySheet = computed(() => groupBySheet(this.preview()?.errors ?? []));
  readonly pendingInvites = computed(() => this.invites()?.clients.filter((c) => c.status === 'PENDING') ?? []);
  readonly importLabel = computed(() => {
    const t = this.totals();
    if (!t) return 'Importar';
    if (t.clients) return t.clients === 1 ? 'Importar 1 cliente' : `Importar ${t.clients} clientes`;
    return 'Importar';
  });

  ngOnInit(): void {
    this.loadInvites();
  }

  ngAfterViewInit(): void {
    if (this.route.snapshot.fragment === 'invitaciones') {
      setTimeout(() => this.invitesSection()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
    }
  }

  status(s: InviteStatus) {
    return STATUS[s];
  }

  downloadTemplate(): void {
    this.downloading.set(true);
    this.service.template().subscribe({
      next: (blob) => {
        this.downloading.set(false);
        saveBlob(blob, 'plantilla-importacion-adrifitt.xlsx');
      },
      error: (err) => {
        this.downloading.set(false);
        this.notify.error(err, 'No se pudo descargar la plantilla.');
      },
    });
  }

  pick(): void {
    this.fileInput()?.nativeElement.click();
  }

  onFile(input: HTMLInputElement): void {
    const f = input.files?.[0];
    input.value = '';
    if (f) this.check(f);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragging.set(false);
    const f = ev.dataTransfer?.files?.[0];
    if (f) this.check(f);
  }

  onDragOver(ev: DragEvent): void {
    ev.preventDefault();
    this.dragging.set(true);
  }

  /** Uploads the file for the preview (nothing is saved). */
  check(f: File): void {
    if (!/\.xlsx?$/i.test(f.name)) {
      this.notify.error('Sube la plantilla en formato Excel (.xlsx).');
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      this.notify.error('El archivo no puede superar los 5 MB.');
      return;
    }
    this.file.set(f);
    this.preview.set(null);
    this.result.set(null);
    this.open.set(new Set());
    this.showWarnings.set(false);
    this.checking.set(true);
    this.service.preview(f).subscribe({
      next: (p) => {
        this.checking.set(false);
        this.preview.set(p);
        this.tab.set(p.clients.length ? 'clientes' : p.routines.length ? 'rutinas' : 'dietas');
      },
      error: (err) => {
        this.checking.set(false);
        this.file.set(null);
        this.notify.error(err, 'No se pudo leer el archivo.');
      },
    });
  }

  reset(): void {
    this.file.set(null);
    this.preview.set(null);
    this.result.set(null);
  }

  toggle(row: number): void {
    const s = new Set(this.open());
    if (s.has(row)) s.delete(row);
    else s.add(row);
    this.open.set(s);
  }

  doImport(): void {
    const f = this.file();
    if (!f || !this.preview()?.canImport || this.importing()) return;
    this.importing.set(true);
    this.service.import(f).subscribe({
      next: (r) => {
        this.importing.set(false);
        this.result.set(r);
        this.preview.set(null);
        this.file.set(null);
        this.loadInvites();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      error: (err) => {
        this.importing.set(false);
        this.notify.error(err, 'No se pudo importar.');
      },
    });
  }

  loadInvites(): void {
    this.invitesError.set(false);
    this.service.invites().subscribe({
      next: (r) => this.invites.set(r),
      error: () => this.invitesError.set(true),
    });
  }

  askSend(target: ImportInvite | null): void {
    this.sendTarget.set(target);
    this.confirmOpen.set(true);
  }

  closeConfirm(): void {
    if (!this.sending()) this.confirmOpen.set(false);
  }

  send(): void {
    if (this.sending()) return;
    const target = this.sendTarget();
    this.sending.set(true);
    this.service.send(target ? [target.clientId] : [], this.message().trim() || null).subscribe({
      next: (r) => {
        this.sending.set(false);
        this.confirmOpen.set(false);
        if (r.failed.length) {
          this.notify.error(`Enviados ${r.sent}. No se pudo enviar a: ${r.failed.join('; ')}`);
        } else {
          this.notify.success(r.sent === 1 ? 'Invitación enviada' : `${r.sent} invitaciones enviadas`);
        }
        this.loadInvites();
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(apiErrorMessage(err, 'No se pudieron enviar las invitaciones.'));
      },
    });
  }

  where(i: ImportIssue): string {
    const parts: string[] = [];
    if (i.row) parts.push(`fila ${i.row}`);
    if (i.column) parts.push(i.column);
    return parts.join(' · ');
  }

  sexLabel(s: string | null): string | null {
    return s === 'MUJER' ? 'Mujer' : s === 'HOMBRE' ? 'Hombre' : s === 'OTRO' ? 'Otro' : null;
  }

  initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
  }
}

function groupBySheet(issues: ImportIssue[]): { sheet: string; issues: ImportIssue[] }[] {
  const map = new Map<string, ImportIssue[]>();
  for (const i of issues) {
    const k = i.sheet ?? 'Archivo';
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(i);
  }
  return [...map.entries()].map(([sheet, list]) => ({ sheet, issues: list }));
}
