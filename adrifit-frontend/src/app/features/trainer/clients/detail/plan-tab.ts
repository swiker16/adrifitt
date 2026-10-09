import { Component, inject } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { WorkoutService } from '../../../../core/services/workout.service';
import { DietService } from '../../../../core/services/diet.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { LineChart } from '../../../../shared/components/line-chart';
import { saveBlob } from '../../../../shared/utils/download';
import { ClientDetailStore } from './client-detail.store';

/** "Plan" tab of the client's file: routine, diet and the logged workouts. */
@Component({
  selector: 'app-client-plan-tab',
  imports: [DatePipe, DecimalPipe, RouterLink, FormsModule, MatIconModule, LineChart],
  templateUrl: './plan-tab.html',
  styleUrl: './plan-tab.scss',
})
export class PlanTab {
  readonly s = inject(ClientDetailStore);
  private readonly workoutService = inject(WorkoutService);
  private readonly dietService = inject(DietService);
  private readonly notify = inject(NotifyService);

  assignWorkout(): void {
    const workoutId = this.s.selectedWorkoutId();
    if (!workoutId) return;
    this.s.savingWorkout.set(true);
    this.s.workoutMessage.set(null);
    this.workoutService.assignToClient(this.s.clientId(), { workoutId }).subscribe({
      next: (cw) => {
        this.s.clientWorkout.set(cw);
        this.s.savingWorkout.set(false);
        this.s.workoutMessage.set('Rutina asignada correctamente.');
        this.s.showAssignWorkout.set(false);
        this.s.loadClientWorkout();
      },
      error: (err) => {
        this.s.savingWorkout.set(false);
        this.notify.error(err, 'No se pudo asignar la rutina.');
      },
    });
  }

  assignDiet(): void {
    const dietId = this.s.selectedDietId();
    if (!dietId) return;
    this.s.savingDiet.set(true);
    this.s.dietMessage.set(null);
    this.dietService.assignToClient(this.s.clientId(), { dietId }).subscribe({
      next: (cd) => {
        this.s.clientDiet.set(cd);
        this.s.savingDiet.set(false);
        this.s.dietMessage.set('Dieta asignada correctamente.');
        this.s.showAssignDiet.set(false);
        this.s.loadClientDiet();
      },
      error: (err) => {
        this.s.savingDiet.set(false);
        this.s.dietMessage.set('No se pudo asignar la dieta.');
        this.notify.error(err, 'No se pudo asignar la dieta.');
      },
    });
  }

  exportDietPdf(): void {
    this.dietService.downloadClientPdf(this.s.clientId()).subscribe({
      next: (blob) => saveBlob(blob, 'dieta-cliente.pdf'),
      error: (err) => this.notify.error(err, 'No se pudo descargar el PDF de la dieta.'),
    });
  }

  toggleLog(id: number): void {
    this.s.expandedLogId.set(this.s.expandedLogId() === id ? null : id);
  }
}
