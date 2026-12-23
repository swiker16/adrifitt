import { QuickNavService } from '../../core/services/quick-nav.service';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { ClientBadgesService } from '../../core/services/client-badges.service';
import { DeviceSetupPrompt } from '../../shared/components/device-setup-prompt';
import { BugReportDialog } from '../../shared/components/bug-report-dialog';
import { BugReportService } from '../../core/services/bug-report.service';
import { ThemeToggle } from '../../shared/components/theme-toggle';
import { InstallButton } from '../../shared/components/install-button';
import { InstallService } from '../../core/services/install.service';
import { MessageStreamService } from '../../core/services/message-stream.service';
import { VideoUploadQueueService } from '../../core/services/video-upload-queue.service';
import { TechniqueVideosService } from '../../core/services/technique-videos.service';
import { TechniqueViewer } from '../../shared/components/technique-viewer';
import { QueuedVideoUpload, VideoUploadDialog } from '../../shared/components/video-upload-dialog';

@Component({
  selector: 'app-client-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, MatIconModule, DeviceSetupPrompt, BugReportDialog, ThemeToggle, InstallButton, TechniqueViewer, VideoUploadDialog],
  templateUrl: './client-layout.html',
  styleUrl: './client-layout.scss',
})
export class ClientLayout {
  private readonly auth = inject(AuthService);
  /** Chat in real time (new messages, read receipts, "escribiendo…", who is connected) while the area is open. */
  readonly chatStream = inject(MessageStreamService).start(inject(DestroyRef));
  readonly install = inject(InstallService);
  readonly bugReports = inject(BugReportService);
  readonly quickNav = inject(QuickNavService);
  private readonly badges = inject(ClientBadgesService);
  /** Technique videos uploading in the background: a small indicator on the other screens. */
  readonly videoUploads = inject(VideoUploadQueueService);
  /** «Ver técnica» of an exercise (opened from the workout, its rest card or Mi rutina) and its «Grábate». */
  readonly technique = inject(TechniqueVideosService);
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url)),
    { initialValue: this.router.url },
  );
  readonly showUploadPill = computed(() => this.videoUploads.uploads().length > 0 && !this.url().startsWith('/client/videos'));
  readonly uploadsFailed = computed(() => this.videoUploads.uploads().length - this.videoUploads.active().length);

  readonly username = computed(() => this.auth.user()?.username ?? 'Cliente');
  /** Name initials once the summary arrives; until then, the first letters of the username. */
  readonly initials = computed(() => {
    const b = this.badges.badges();
    const fromName = [b?.firstName, b?.lastName].map((s) => s?.trim()?.[0] ?? '').join('');
    return (fromName || (this.auth.user()?.username ?? 'C').slice(0, 2)).toUpperCase();
  });
  readonly menuOpen = signal(false);

  readonly unreadMessages = this.badges.unreadMessages;
  readonly pendingPayments = this.badges.pendingPayments;
  readonly newVideos = this.badges.newVideos;
  /** Something waiting in Perfil (the secondary menu on phones): payments or new technique videos. */
  readonly profileNews = computed(() => this.pendingPayments() > 0 || this.newVideos() > 0);

  /** «Grábate» from the technique viewer: the video goes up in the background, the screen behind stays as it was. */
  onTechniqueVideoQueued({ upload, picker }: QueuedVideoUpload): void {
    this.videoUploads.enqueue(upload, picker);
    this.technique.recording.set(null);
  }

  constructor() {
    // Badges: refreshed every minute and after each navigation (see ClientBadgesService).
    this.badges.watch(inject(DestroyRef));
  }

  toggleMenu(): void { this.menuOpen.update(v => !v); }
  closeMenu(): void  { this.menuOpen.set(false); }

  logout(): void {
    this.auth.logout();
  }
}
