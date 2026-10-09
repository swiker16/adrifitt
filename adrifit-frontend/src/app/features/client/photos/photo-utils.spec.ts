import { PhotoPose, ProgressPhoto } from '../../../shared/models/photo.model';
import { defaultPair, groupByDay, pairForPose, poseName, reportsWithPoses, visibleThumbs, weightChange } from './photo-utils';

const photo = (id: number, takenOn: string, pose: PhotoPose, reportId: number | null = null): ProgressPhoto => ({
  id, clientId: 1, reportId, takenOn, pose, notes: null, trainerComment: null,
  contentType: 'image/jpeg', fileSize: 1, uploadedAt: `${takenOn}T08:00:00Z`, contentUrl: `/api/photos/${id}/content`,
});

describe('Fotos de progreso · comparator and gallery', () => {
  it('compares the first and the last Frontal by default, then the next pose taken twice', () => {
    const list = [
      photo(5, '2026-10-08', 'FRONT', 2), photo(6, '2026-10-08', 'SIDE', 2),
      photo(3, '2026-06-12', 'FRONT'), photo(4, '2026-08-01', 'FRONT'), photo(1, '2026-05-01', 'SIDE'),
    ];
    const pair = defaultPair(list)!;
    expect([pair.before.id, pair.after.id]).toEqual([3, 5]);

    const noFront = [photo(1, '2026-05-01', 'SIDE'), photo(2, '2026-05-02', 'FRONT'), photo(3, '2026-09-01', 'SIDE')];
    expect([defaultPair(noFront)!.before.id, defaultPair(noFront)!.after.id]).toEqual([1, 3]);

    // No pose twice: the first and the last of all; fewer than two photos: nothing to compare.
    const mixed = [photo(9, '2026-09-01', 'BACK'), photo(8, '2026-03-01', 'FRONT')];
    expect([defaultPair(mixed)!.before.id, defaultPair(mixed)!.after.id]).toEqual([8, 9]);
    expect(defaultPair([photo(1, '2026-01-01', 'FRONT')])).toBeNull();
    expect(pairForPose(mixed, 'SIDE')).toBeNull();
  });

  it('names OTHER "Libre" only in check-ins sent with poses', () => {
    const list = [photo(1, '2026-10-01', 'FRONT', 7), photo(2, '2026-10-01', 'OTHER', 7), photo(3, '2026-06-01', 'OTHER', 4), photo(4, '2026-05-01', 'OTHER')];
    const withPoses = reportsWithPoses(list);
    expect([...withPoses]).toEqual([7]);
    expect(list.map((p) => poseName(p, withPoses))).toEqual(['Frontal', 'Libre', 'Otra', 'Otra']);
  });

  it('groups by day, newest first, in pose order', () => {
    const groups = groupByDay([
      photo(14, '2026-10-08', 'OTHER', 2), photo(13, '2026-10-08', 'BACK', 2), photo(11, '2026-10-08', 'FRONT', 2),
      photo(12, '2026-10-08', 'SIDE', 2), photo(3, '2026-06-12', 'FRONT'),
    ]);
    expect(groups.map((g) => g.date)).toEqual(['2026-10-08', '2026-06-12']);
    expect(groups[0].photos.map((p) => p.id)).toEqual([11, 12, 13, 14]);
  });

  it('gives the weight change only between two different check-ins', () => {
    const weights = new Map([[1, 78.3], [2, 74.1]]);
    const before = photo(1, '2026-06-12', 'FRONT', 1);
    const after = photo(2, '2026-10-08', 'FRONT', 2);
    expect(weightChange({ before, after }, weights)).toBe(-4.2);
    expect(weightChange({ before: after, after: before }, weights)).toBe(4.2);
    expect(weightChange({ before: photo(3, '2026-06-12', 'FRONT'), after }, weights)).toBeNull();
    expect(weightChange({ before: photo(4, '2026-10-08', 'SIDE', 2), after }, weights)).toBeNull();
    expect(weightChange({ before: photo(5, '2026-06-12', 'FRONT', 9), after }, weights)).toBeNull();
  });

  it('shows 3 thumbnails and "+N" when a day has more than 4', () => {
    expect(visibleThumbs([1, 2, 3, 4], false)).toEqual({ shown: [1, 2, 3, 4], more: 0 });
    expect(visibleThumbs([1, 2, 3, 4, 5], false)).toEqual({ shown: [1, 2, 3], more: 2 });
    expect(visibleThumbs([1, 2, 3, 4, 5], true)).toEqual({ shown: [1, 2, 3, 4, 5], more: 0 });
  });
});
