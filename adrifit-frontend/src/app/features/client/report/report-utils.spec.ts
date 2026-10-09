import { WeeklyReport } from '../../../shared/models/report.model';
import { PhotoPose, ProgressPhoto } from '../../../shared/models/photo.model';
import { PhotoSlot, fillTargets, previousPhotos, restoreSlots, sendOrder, slotPose } from './report-utils';

const photo = (id: number, pose: PhotoPose): ProgressPhoto => ({
  id, clientId: 1, reportId: 1, takenOn: '2026-10-01', pose, notes: null, trainerComment: null,
  contentType: 'image/jpeg', fileSize: 1, uploadedAt: '2026-10-01T08:00:00Z', contentUrl: `/api/photos/${id}/content`,
});
const report = (id: number, createdAt: string, poses: PhotoPose[]): WeeklyReport => ({
  id, clientId: 1, weight: 70, status: 'PENDING', createdAt, photos: poses.map((p, i) => photo(id * 10 + i, p)),
});

describe('Seguimiento · photos of each pose', () => {
  it('sends the five poses in order and then the extras', () => {
    const picked: { slot: PhotoSlot; n: number }[] = [
      { slot: 'EXTRA', n: 1 }, { slot: 'BACK', n: 2 }, { slot: 'FREE', n: 3 }, { slot: 'FRONT', n: 4 }, { slot: 'EXTRA', n: 5 },
      { slot: 'SIDE_LEFT', n: 6 }, { slot: 'SIDE_RIGHT', n: 7 },
    ];
    expect(sendOrder(picked).map((p) => p.n)).toEqual([4, 7, 6, 2, 3, 1, 5]);
    expect(sendOrder(picked).map((p) => slotPose(p.slot))).toEqual(['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'OTHER', 'OTHER', 'OTHER']);
  });

  it('keeps the poses of a draft, or gives them by order to older drafts', () => {
    expect(restoreSlots(3, ['SIDE_LEFT', 'EXTRA', 'FRONT'], 2)).toEqual(['SIDE_LEFT', 'EXTRA', 'FRONT']);
    // No poses saved (older draft), wrong length, a pose twice, a pose that no longer exists or too many extras: by order.
    expect(restoreSlots(6, undefined, 2)).toEqual(['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'FREE', 'EXTRA']);
    expect(restoreSlots(2, ['FRONT'], 2)).toEqual(['FRONT', 'SIDE_RIGHT']);
    expect(restoreSlots(2, ['FRONT', 'FRONT'], 2)).toEqual(['FRONT', 'SIDE_RIGHT']);
    expect(restoreSlots(2, ['FRONT', 'SIDE'], 2)).toEqual(['FRONT', 'SIDE_RIGHT']);
    expect(restoreSlots(3, ['EXTRA', 'EXTRA', 'EXTRA'], 2)).toEqual(['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT']);
    expect(restoreSlots(1, ['TOP'], 2)).toEqual(['FRONT']);
  });

  it('puts gallery photos in the chosen pose, the other empty ones and then extras', () => {
    expect(fillTargets(new Set(), 0, 'BACK', 2)).toEqual(['BACK', 'FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'FREE', 'EXTRA', 'EXTRA']);
    expect(fillTargets(new Set<PhotoSlot>(['FRONT', 'BACK']), 1, 'FRONT', 2)).toEqual(['SIDE_RIGHT', 'SIDE_LEFT', 'FREE', 'EXTRA']);
    expect(fillTargets(new Set<PhotoSlot>(['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'FREE']), 2, null, 2)).toEqual([]);
  });

  it('finds the last photo of each pose; Libre only from check-ins sent with poses', () => {
    const history = [
      report(3, '2026-10-08T08:00:00Z', ['OTHER', 'OTHER', 'OTHER', 'OTHER']), // older app: no poses
      report(2, '2026-10-01T08:00:00Z', ['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'OTHER', 'OTHER']),
      report(1, '2026-09-24T08:00:00Z', ['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'OTHER']),
    ];
    const prev = previousPhotos(history);
    expect(prev.FRONT?.photo.id).toBe(20);
    expect(prev.SIDE_RIGHT?.photo.id).toBe(21);
    expect(prev.SIDE_LEFT?.photo.id).toBe(22);
    expect(prev.BACK?.photo.id).toBe(23);
    expect(prev.FREE?.photo.id).toBe(24);
    expect(prev.FREE?.at).toBe('2026-10-01T08:00:00Z');
    expect(previousPhotos([report(1, '2026-09-24T08:00:00Z', ['OTHER', 'OTHER', 'OTHER', 'OTHER'])])).toEqual({});
    expect(previousPhotos([])).toEqual({});
  });

  it('uses the single profile of older check-ins as the right profile', () => {
    const prev = previousPhotos([report(1, '2026-09-24T08:00:00Z', ['FRONT', 'SIDE', 'BACK', 'OTHER'])]);
    expect(prev.SIDE_RIGHT?.photo.id).toBe(11);
    expect(prev.SIDE_LEFT).toBeUndefined();
    expect(prev.FREE?.photo.id).toBe(13);
  });
});
