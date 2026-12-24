import { TechniqueVideo } from '../models/video.model';
import { comparePair, exerciseKey, startIndex, techniqueClips } from './technique-clips';

function video(id: number, over: Partial<TechniqueVideo> = {}): TechniqueVideo {
  return {
    id, clientId: 1, clientName: null, source: 'CLIENT', exerciseName: 'Sentadilla', note: null, contentType: 'video/mp4',
    fileSize: 1, durationSeconds: 20, feedback: null, reviewedAt: null, unseen: false, createdAt: `2026-12-0${id}T10:00:00Z`,
    ...over,
  };
}

describe('technique clips', () => {
  it('matches exercise names ignoring case, accents and spaces', () => {
    expect(exerciseKey('  Press   Banca ')).toBe('press banca');
    expect(exerciseKey('Elevación de TALONES')).toBe(exerciseKey('elevacion de talones'));
  });

  it('orders demonstration, trainer videos and own videos (newest first) of that exercise only', () => {
    const clips = techniqueClips('sentadilla', { id: 9, durationSeconds: 30 }, [
      video(1), video(2, { source: 'TRAINER' }), video(3), video(4, { exerciseName: 'Remo' }),
    ]);
    expect(clips.map((c) => c.key)).toEqual(['demo:9', 'tv:2', 'tv:3', 'tv:1']);
    expect(clips.map((c) => c.kind)).toEqual(['DEMO', 'TRAINER', 'MINE', 'MINE']);
    expect(clips[2].pending).toBeTrue();
  });

  it('keeps the correction and starts on what is new', () => {
    const clips = techniqueClips('Sentadilla', null, [
      video(1, { reviewedAt: '2026-12-02T10:00:00Z', feedback: ' Baja más la cadera ', unseen: true }),
      video(2, { source: 'TRAINER' }),
    ]);
    expect(clips[1].feedback).toBe('Baja más la cadera');
    expect(clips[1].pending).toBeFalse();
    expect(startIndex(clips)).toBe(1);
    expect(startIndex(techniqueClips('Sentadilla', null, [video(1)]))).toBe(0);
  });

  it('pairs the trainer reference with a video of the client to compare', () => {
    const clips = techniqueClips('Sentadilla', { id: 9, durationSeconds: null }, [video(1), video(2)]);
    expect(comparePair(clips, clips[0])?.mine.key).toBe('tv:2');
    expect(comparePair(clips, clips[2])).toEqual({ ref: clips[0], mine: clips[2] });
    expect(comparePair(techniqueClips('Sentadilla', null, [video(1)]), null)).toBeNull();
  });
});
