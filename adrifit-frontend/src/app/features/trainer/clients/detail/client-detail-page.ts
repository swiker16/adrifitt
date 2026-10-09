import { Component, input } from '@angular/core';
import { ClientDetail } from './client-detail';

/**
 * Route /trainer/clients/:id. Draws a new file for each client: "Enviar y siguiente" goes to another
 * client on the same route (Angular reuses the page), and the file must start clean (state, drafts of
 * the open dialogs, scroll).
 */
@Component({
  selector: 'app-client-detail-page',
  imports: [ClientDetail],
  template: `
    @for (key of [id()]; track key) {
      <app-client-detail [clientId]="key" [tab]="tab()" [asignar]="asignar()" />
    }
  `,
  styles: `:host { display: block; }`,
})
export class ClientDetailPage {
  // Bound from the route via withComponentInputBinding().
  readonly id = input.required<string>();
  readonly tab = input<string | undefined>();
  readonly asignar = input<string | undefined>();
}
