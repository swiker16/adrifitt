import { HttpEventType, HttpResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { TechniqueVideo } from '../../shared/models/video.model';
import { NotifyService } from './notify.service';
import { VideoUploadQueueService } from './video-upload-queue.service';
import { VideoService } from './video.service';

describe('VideoUploadQueueService', () => {
  let requests: Subject<any>[];
  let svc: VideoUploadQueueService;
  const notify = jasmine.createSpyObj<NotifyService>('NotifyService', ['success', 'error']);

  beforeEach(() => {
    requests = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: NotifyService, useValue: notify },
        {
          provide: VideoService,
          useValue: { uploadMine: () => { const s = new Subject<any>(); requests.push(s); return s; } },
        },
      ],
    });
    svc = TestBed.inject(VideoUploadQueueService);
  });

  afterEach(() => document.querySelectorAll('[data-video-pickers]').forEach((e) => e.remove()));

  // Small file: uploaded as is, without re-encoding.
  const upload = () => ({ file: new File(['abc'], 'v.mp4', { type: 'video/mp4' }), exerciseName: 'Sentadilla', note: null, durationSeconds: 5 });

  it('keeps uploading with no page open and hands the video over when done', async () => {
    const picker = document.createElement('input');
    const done: TechniqueVideo[] = [];
    svc.completed.subscribe((v) => done.push(v));
    svc.enqueue(upload(), picker);
    // The picker stays in the document (outside any page) until the upload ends.
    expect(picker.isConnected).toBeTrue();
    await new Promise((r) => setTimeout(r));
    expect(requests.length).toBe(1);
    requests[0].next({ type: HttpEventType.UploadProgress, loaded: 3, total: 3 });
    expect(svc.percent()).toBe(100);
    const video = { id: 7, exerciseName: 'Sentadilla' } as TechniqueVideo;
    requests[0].next(new HttpResponse({ body: video }));
    expect(done).toEqual([video]);
    expect(svc.uploads().length).toBe(0);
    expect(picker.isConnected).toBeFalse();
    expect(notify.success).toHaveBeenCalled();
  });

  it('starts again on its own an upload cut by the connection when the app is back', async () => {
    svc.enqueue(upload(), null);
    await new Promise((r) => setTimeout(r));
    spyOnProperty(document, 'visibilityState').and.returnValue('hidden');
    requests[0].error({ status: 0 });
    expect(svc.uploads()[0].error).toContain('Se cortó la conexión');
    expect(svc.uploads()[0].autoRetry).toBeTrue();
    expect(requests.length).toBe(1);
    (Object.getOwnPropertyDescriptor(document, 'visibilityState')!.get as jasmine.Spy).and.returnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r));
    expect(requests.length).toBe(2);
    expect(svc.uploads()[0].error).toBeNull();
  });

  it('does not retry by itself an upload the server refused', async () => {
    svc.enqueue(upload(), null);
    await new Promise((r) => setTimeout(r));
    requests[0].error({ status: 413 });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r));
    expect(requests.length).toBe(1);
    expect(svc.uploads()[0].error).toContain('200 MB');
  });
});
