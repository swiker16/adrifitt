import { backOffBeforeTopSet } from './workout-form';

describe('backOffBeforeTopSet', () => {
  it('a Back Off needs a Top Set before it in the exercise', () => {
    expect(backOffBeforeTopSet(['WARMUP', 'TOP_SET', 'BACK_OFF', 'BACK_OFF'])).toBeFalse();
    expect(backOffBeforeTopSet(['NORMAL'])).toBeFalse();
    expect(backOffBeforeTopSet(['BACK_OFF'])).toBeTrue();
    expect(backOffBeforeTopSet(['BACK_OFF', 'TOP_SET'])).toBeTrue();
    expect(backOffBeforeTopSet(['WARMUP', 'BACK_OFF', 'TOP_SET', 'BACK_OFF'])).toBeTrue();
  });
});
