import { Component, inject } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { SecureImg } from '../../../../shared/components/secure-img';
import { ClientDetailStore } from './client-detail.store';

/** "Resumen" tab of the client's file. */
@Component({
  selector: 'app-client-summary-tab',
  imports: [DatePipe, DecimalPipe, MatIconModule, SecureImg],
  templateUrl: './summary-tab.html',
  styleUrl: './summary-tab.scss',
})
export class SummaryTab {
  readonly s = inject(ClientDetailStore);
}
