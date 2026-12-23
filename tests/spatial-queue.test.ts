import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaults } from '../src/core3d';
import { SpatialQueue } from '../src/app/spatial/queue';
import type { PhotoRecord } from '../src/domain';
import type { AssetStore, DepthField } from '../src/storage';

function photo(assetId: string): PhotoRecord {
  return {
    id: 'photo-' + assetId, assetId, name: assetId + '.png', mime: 'image/png',
    width: 2, height: 1, time: { precision: 'unknown', source: 'unknown' },
    createdAt: '2026-12-21T00:00:00Z',
  };
}
const a = photo('a'), b = photo('b'), c = photo('c');
const field: DepthField = { width: 2, height: 1, depth: Float32Array.of(0, 1) };
const lifted = { cloud: { count: 2 } };
const flush = () => vi.advanceTimersByTimeAsync(0);

function fixture() {
  vi.useFakeTimers();
  const fields = new Map<string, DepthField>();
  const cache = {
    get: vi.fn(async (key: string) => fields.get(key)),
    put: vi.fn(async (key: string, value: DepthField) => { fields.set(key, value); }),
    remove: async (key: string) => { fields.delete(key); },
    clear: async () => fields.clear(),
  };
  const assets = {
    getAsset: vi.fn(async (id: string) => new Blob([id])),
    putAsset: vi.fn(), getManifest: vi.fn(), listAssets: vi.fn(), deleteAsset: vi.fn(),
  } satisfies AssetStore;
  const decode = vi.fn(async () => ({ close: vi.fn() }));
  vi.stubGlobal('createImageBitmap', decode);

  type Job = { canonical?: unknown; id?: number; modelFile?: Blob; field?: DepthField; scene?: string };
  const posts: { job: Job; worker: MockWorker; reply: (result: object) => void }[] = [];
  class MockWorker {
    onmessage: ((event: { data: object }) => void) | null = null;
    terminate = vi.fn();
    postMessage(job: Job) {
      posts.push({ job, worker: this, reply: result => this.onmessage?.({ data: { id: job.id, ...result } }) });
    }
  }
  vi.stubGlobal('Worker', MockWorker);
  const queue = new SpatialQueue(assets, cache);
  const status = (key: string) => queue.snapshot().get(key)?.stage;
  const respond = async (result: object) => { posts.at(-1)!.reply(result); await flush(); };
  return { queue, assets, fields, cache, decode, posts, status, respond };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SpatialQueue', () => {
  it('deduplicates by asset, runs serially, prioritizes pending photos and retires the idle session', async () => {
    const { queue, posts, assets, status, respond } = fixture();
    queue.sync([a, b, c, { ...b, id: 'another-record' }]);
    queue.prioritize('c');
    await flush();
    expect(queue.snapshot().size).toBe(3);
    expect(posts).toHaveLength(1);
    const first = posts[0];
    first.reply({ stage: 'inference' });
    expect(status('a')).toBe('inference');
    await respond(field);
    expect(status('a')).toBe('building');
    expect(posts[1].job.scene).toBe('space');
    await respond(lifted);
    expect(status('a')).toBe('ready');
    expect(queue.snapshot().get('a')?.reused).toBe(false);
    expect(posts[2].worker).toBe(first.worker);
    first.reply({ error: 'stale response' });
    expect(status('c')).toBe('download');
    for (const result of [field, lifted, field, lifted]) await respond(result);
    queue.sync([a, b, c]);
    await flush();
    expect(assets.getAsset.mock.calls.flat()).toEqual(['a', 'c', 'b']);
    expect(posts).toHaveLength(6);
    expect(first.worker.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(45000);
    expect(first.worker.terminate).toHaveBeenCalledOnce();
  });

  it('pauses active inference, releases the bitmap, and resumes the interrupted photo first', async () => {
    const { queue, posts, decode, assets, status, respond } = fixture();
    queue.sync([a, b]);
    await flush();
    queue.pause(true);
    await flush();
    expect(queue.isPaused()).toBe(true);
    expect(status('a')).toBe('queued');
    expect(posts[0].worker.terminate).toHaveBeenCalledOnce();
    expect((await decode.mock.results[0].value).close).toHaveBeenCalledOnce();
    posts[0].reply(field);
    await flush();
    expect(posts).toHaveLength(1);
    queue.pause(false);
    await flush();
    expect(assets.getAsset.mock.calls.flat()).toEqual(['a', 'a']);
    await respond(field);
    await respond(lifted);
    expect(status('a')).toBe('ready');
    expect(status('b')).toBe('download');
    queue.sync([]);
    await flush();
  });

  it('cancels removed photos during lifting and ignores late replies without requeueing them', async () => {
    const { queue, posts, assets, status, respond } = fixture();
    queue.sync([a, b, c]);
    await flush();
    await respond(field);
    const abandoned = posts[1];
    queue.sync([c]);
    await flush();
    expect(abandoned.worker.terminate).toHaveBeenCalledOnce();
    abandoned.reply(lifted);
    await flush();
    expect([...queue.snapshot().keys()]).toEqual(['c']);
    expect(assets.getAsset.mock.calls.flat()).toEqual(['a', 'c']);
    await respond(field);
    await respond(lifted);
    expect(status('c')).toBe('ready');
  });

  it('reuses cached depth for both geometries and the last cloud for an unchanged view', async () => {
    const { queue, fields, posts, cache, respond } = fixture();
    fields.set('a', field);
    queue.sync([a]);
    await flush();
    expect(posts[0].job).toMatchObject({ field, scene: 'space' });
    await respond(lifted);
    expect(queue.snapshot().get('a')?.reused).toBe(true);
    const signal = new AbortController().signal;
    expect(await queue.scene(a, 'space', signal)).toBe(lifted.cloud);
    const island = queue.scene(a, 'island', signal);
    await flush();
    expect(posts).toHaveLength(2);
    expect(posts[1].job).toMatchObject({ field, scene: 'island' });
    await respond({ cloud: { count: 5 } });
    await expect(island).resolves.toEqual({ count: 5 });
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('reuses only canonical geometry matching the framing and omits large surface textures',async()=>{
    const {queue,posts,fields,respond}=fixture();
    fields.set('a',field);
    queue.sync([a]);
    await flush();
    const canonical={count:2,core:{quality:'normal'},surface:{width:2,height:1}};
    await respond({cloud:canonical});
    const signal=new AbortController().signal;
    const first=queue.scene(a,'globe',signal);
    await flush();
    expect(posts.at(-1)!.job.canonical).toEqual({...canonical,surface:undefined});
    expect(canonical.surface.width).toBe(2);
    await respond(lifted);await first;
    const tuned={...defaults,crop:.4,focusY:.7,focalMM:42};
    const changed=queue.scene(a,'island',signal,tuned);
    await flush();
    expect(posts.at(-1)!.job.canonical).toBeUndefined();
    const cached={count:3,core:{quality:'normal'}};
    await respond({...lifted,cache:cached});await changed;
    const reused=queue.scene(a,'fan',signal,{...tuned,intensity:1});
    await flush();
    expect(posts.at(-1)!.job.canonical).toEqual(cached);
    await respond(lifted);await reused;
    for(const options of [{...tuned,focalMM:43},{...tuned,focusX:-.3},{...tuned,crop:.2}]){
      const miss=queue.scene(a,'theatre',signal,options);
      await flush();
      expect(posts.at(-1)!.job.canonical).toBeUndefined();
      await respond(lifted);await miss;
    }
  });

  it('keeps depth in memory when quota is exhausted and exposes the nonpersistent status', async () => {
    const { queue, cache, posts, respond } = fixture();
    cache.put.mockRejectedValueOnce(new Error('quota'));
    queue.sync([a]);
    await flush();
    await respond(field);
    await respond(lifted);
    expect(queue.snapshot().get('a')).toMatchObject({ stage: 'ready', cached: false });
    const island = queue.scene(a, 'island', new AbortController().signal);
    await flush();
    expect(posts[2].job.field).toEqual(field);
    await respond(lifted);
    await island;
    expect(cache.get).toHaveBeenCalledOnce();
  });

  it('suppresses repeated unavailable-model downloads while allowing cached shots, then retries only failures', async () => {
    const { queue, fields, posts, status, respond } = fixture();
    fields.set('c', field);
    queue.sync([a, b, c]);
    await flush();
    await respond({ error: 'offline', unavailable: true });
    expect([status('a'), status('b'), status('c')]).toEqual(['failed', 'failed', 'building']);
    expect(posts).toHaveLength(2);
    await respond(lifted);
    queue.retry();
    await flush();
    expect(posts[2].worker).not.toBe(posts[0].worker);
    for (const result of [field, lifted, field, lifted]) await respond(result);
    expect([...queue.snapshot().values()].map(entry => entry.stage)).toEqual(['ready', 'ready', 'ready']);
    expect(posts).toHaveLength(6);
  });

  it('rejects incomplete fields, then accepts a manual model and resumes the failed photo', async () => {
    const { queue, posts, cache, status, respond } = fixture();
    queue.sync([a]);
    await flush();
    await expect(queue.install(new Blob())).rejects.toThrow('暂停');
    await respond({ ...field, width: 3 });
    expect(status('a')).toBe('failed');
    expect(cache.put).not.toHaveBeenCalled();
    const file = new Blob(['weights']);
    const installed = queue.install(file);
    expect(posts[1].job.modelFile).toBe(file);
    await respond({ installed: true, cached: true });
    await expect(installed).resolves.toBe(true);
    expect(status('a')).toBe('download');
    await respond(field);
    await respond(lifted);
    expect(status('a')).toBe('ready');
  });
});

it('forces a new estimate on a user-selected backend and distinguishes a cache hit',async()=>{
 const {queue,fields,posts,cache,respond}=fixture();
 fields.set('a',field);queue.sync([a]);await flush();await respond(lifted);
 expect(queue.snapshot().get('a')?.reused).toBe(true);
 queue.rebuild('a','fine','cpu');await flush();
 expect(posts.at(-1)?.job).toMatchObject({quality:'fine',compute:'cpu'});
 await respond(field);await respond(lifted);
 expect(cache.get).toHaveBeenCalledTimes(1);
 expect(cache.put).toHaveBeenCalledTimes(1);
 expect(queue.snapshot().get('a')?.reused).toBe(false);
});
