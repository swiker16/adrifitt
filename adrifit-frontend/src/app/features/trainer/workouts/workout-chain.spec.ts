import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { WorkoutService } from '../../../core/services/workout.service';
import { ExerciseVideoService } from '../../../core/services/exercise-video.service';
import { ExerciseBlock, Workout, WorkoutRequest } from '../../../shared/models/workout.model';
import { drafts } from '../../../shared/utils/drafts';
import { WorkoutForm } from './workout-form';

/** The real example: 10, 3, 8, 3, 6 and 8 reps with 10, 15, 10, 15 and 30 s between them; one load changes. */
const CHAIN: ExerciseBlock = {
  type: 'CHAINED', sameWeight: false, restSeconds: 120,
  segments: [
    { reps: '10', restSeconds: 10, load: '60 kg' }, { reps: '3', restSeconds: 15 }, { reps: '8', restSeconds: 10, load: '50 kg' },
    { reps: '3', restSeconds: 15 }, { reps: '6', restSeconds: 30, rir: 1, tempoDown: 3, note: 'Controla la bajada' }, { reps: '8' },
  ],
};
/** Blocks saved before: they must come back exactly as they were. */
const WARM: ExerciseBlock = { type: 'WARMUP', sets: 1, reps: '12', rir: 3, restSeconds: 90 };
const RP: ExerciseBlock = { type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15, sameWeight: true, rirFinal: 0, restSeconds: 120 };

const WORKOUT: Workout = {
  id: 7, name: 'Pierna', createdAt: '2026-10-01T10:00:00Z',
  exercises: [{
    id: 70, exerciseName: 'Prensa', sets: 8, reps: 10, orderIndex: 0, dayNumber: 1, dayName: 'Pierna', muscleGroup: 'Cuádriceps',
    blocks: [WARM, CHAIN, RP],
  }],
};

describe('Routine editor · series encadenadas', () => {
  let fixture: ComponentFixture<WorkoutForm>;
  let form: WorkoutForm;
  let sent: WorkoutRequest | null;
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(async () => {
    drafts.clear('workout-7');
    sent = null;
    const service: Partial<WorkoutService> = {
      findAll: () => of([]),
      findById: () => of(structuredClone(WORKOUT)),
      update: (_id: number, payload: WorkoutRequest) => {
        sent = payload;
        return of({ ...WORKOUT, id: 7 });
      },
    };
    await TestBed.configureTestingModule({
      imports: [WorkoutForm],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: WorkoutService, useValue: service },
        { provide: ExerciseVideoService, useValue: { findAll: () => of([]) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(WorkoutForm);
    fixture.componentRef.setInput('id', '7');
    form = fixture.componentInstance;
    await fixture.whenStable();
    fixture.detectChanges();
    form.openExercise(form.dayExercises(0).at(0), null);
    fixture.detectChanges();
  });

  afterEach(() => drafts.clear('workout-7'));

  const chain = () => form.blocksOf(form.dayExercises(0).at(0)).at(1);
  const segments = () => form.segmentsOf(chain());
  const savedBlocks = () => {
    form.submit();
    expect(sent).withContext('the routine was saved').not.toBeNull();
    return sent!.exercises[0].blocks!;
  };

  it('loads the six stretches and saves them back unchanged, next to the other blocks', () => {
    expect(segments().length).toBe(6);
    const rows = el().querySelectorAll('.sg');
    expect(rows.length).toBe(6);
    // A rest under every stretch but the last, which is marked as such.
    expect(el().querySelectorAll('.sg-rest').length).toBe(5);
    expect(rows[5].querySelector('.sg-end')?.textContent).toContain('Último tramo');
    expect(rows[5].querySelector('.sg-rest')).toBeNull();
    // The stretch with RIR, tempo and note shows them unfolded; the others keep them folded.
    expect(rows[4].querySelector('.sg-adv')).not.toBeNull();
    expect(rows[0].querySelector('.sg-adv')).toBeNull();

    expect(savedBlocks()).toEqual([WARM, CHAIN, RP]);
  });

  it('adds, removes and reorders stretches; each keeps its own rest and load', () => {
    form.addSegment(chain());
    fixture.detectChanges();
    segments().at(6).patchValue({ reps: '12', load: '' });
    // The old last stretch now gets a rest before the new one.
    segments().at(5).patchValue({ restSeconds: 20 });
    form.removeSegment(chain(), 1);
    form.moveSegment(chain(), 0, 1);
    fixture.detectChanges();

    expect(savedBlocks()[1]).toEqual({
      ...CHAIN,
      segments: [
        { reps: '8', restSeconds: 10, load: '50 kg' },
        { reps: '10', restSeconds: 10, load: '60 kg' },
        { reps: '3', restSeconds: 15 },
        { reps: '6', restSeconds: 30, rir: 1, tempoDown: 3, note: 'Controla la bajada' },
        { reps: '8', restSeconds: 20 },
        { reps: '12' },
      ],
    });
  });

  it('never leaves fewer than two stretches and asks for the reps of each one', () => {
    for (let i = 0; i < 10; i++) form.removeSegment(chain(), 0);
    expect(segments().length).toBe(2);
    segments().at(1).patchValue({ reps: '' });
    form.submit();
    fixture.detectChanges();
    expect(sent).toBeNull();
    expect(chain().errors?.['block']?.['segments.1.reps']).toBe('Obligatorio');
    expect(el().querySelector('.sg.last .err')?.textContent).toContain('Obligatorio');
  });

  it('with the same load throughout, only the first stretch asks for it and keeps it', () => {
    chain().patchValue({ loadMode: 'same' });
    fixture.detectChanges();
    expect(el().querySelectorAll('.sg-load').length).toBe(1);
    expect(el().querySelectorAll('.sg-same').length).toBe(5);
    const saved = savedBlocks()[1];
    expect(saved.sameWeight).toBeTrue();
    expect(saved.segments!.map((s) => s.load ?? null)).toEqual(['60 kg', null, null, null, null, null]);
  });

  it('a new chain block starts with three stretches, the optional fields empty', () => {
    form.picker.set(form.dayExercises(0).at(0));
    form.pickType('CHAINED');
    fixture.detectChanges();
    expect(savedBlocks()[3]).toEqual({
      type: 'CHAINED', restSeconds: 120,
      segments: [{ reps: '10', restSeconds: 10 }, { reps: '3', restSeconds: 15 }, { reps: '8' }],
    });
  });
});
