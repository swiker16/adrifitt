import { ConfirmService, questionVerb } from './confirm.service';

describe('questionVerb', () => {
  it('takes the verb of the question as the button text', () => {
    expect(questionVerb('¿Eliminar la tarea "Llamar"?')).toBe('Eliminar');
    expect(questionVerb('Tienes cambios sin guardar. ¿Descartarlos?')).toBe('Descartar');
    expect(questionVerb('Si Ana ya tiene una dieta activa, esta la sustituirá. ¿Continuar?')).toBe('Continuar');
    expect(questionVerb('Sin pregunta')).toBeNull();
  });
});

describe('ConfirmService', () => {
  it('marks destructive questions and never shows two «Cancelar» buttons', async () => {
    const svc = new ConfirmService();
    const answer = svc.ask('¿Cancelar la suscripción de este cliente?');
    const q = svc.current()!;
    expect(q.danger).toBeTrue();
    expect(q.confirmText).toBe('Cancelar');
    expect(q.cancelText).toBe('Volver');
    q.resolve(true);
    expect(await answer).toBeTrue();
    expect(svc.current()).toBeNull();
  });

  it('answers «no» to a question left open when another one is asked', async () => {
    const svc = new ConfirmService();
    const first = svc.ask('¿Eliminar «A»?');
    svc.ask('¿Eliminar «B»?');
    expect(await first).toBeFalse();
    expect(svc.current()!.message).toBe('¿Eliminar «B»?');
  });
});
