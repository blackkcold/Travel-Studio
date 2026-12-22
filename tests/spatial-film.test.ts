import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spatialFilm } from '../src/app/spatial/film';

const state = vi.hoisted(() => ({
  timestamps: [] as number[],
  codecs: [] as string[],
  close: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock('mediabunny', () => ({
  QUALITY_HIGH: {},
  canEncodeVideo: async (codec: string) => { state.codecs.push(codec); return codec === 'vp9'; },
  VideoSample: class {
    constructor(_: unknown, { timestamp }: { timestamp: number }) { state.timestamps.push(timestamp); }
    close = state.close;
  },
  VideoSampleSource: class { async add() {} close() {} },
  Mp4OutputFormat: class {},
  WebMOutputFormat: class {},
  BufferTarget: class { buffer = new ArrayBuffer(3); },
  Output: class {
    addVideoTrack() {}
    async start() {}
    async finalize() {}
    cancel = state.cancel;
  },
}));

describe('spatial film clock and resource lifetime', () => {
  beforeEach(() => {
    vi.stubGlobal('VideoEncoder', class {});
    vi.stubGlobal('VideoFrame', class {});
    state.codecs.length = state.timestamps.length = 0;
    state.cancel.mockResolvedValue(undefined);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
  const draw = (width: number, height: number) => ({ width, height }) as HTMLCanvasElement;

  it('falls back to WebM with an even portrait frame and a seamless six-second cycle', async () => {
    const frames = vi.fn(draw), progress = vi.fn();
    const result = await spatialFilm(frames, 9 / 16, new AbortController().signal, progress);
    expect(result.extension).toBe('webm');
    expect(result.blob.type).toBe('video/webm');
    expect(state.codecs).toEqual(['avc', 'vp9']);
    expect(frames).toHaveBeenNthCalledWith(1, 810, 1440, 0);
    expect(frames).toHaveBeenLastCalledWith(810, 1440, 143 / 144);
    expect(state.timestamps).toEqual(Array.from({ length: 144 }, (_, i) => i / 24));
    expect(state.close).toHaveBeenCalledTimes(144);
    expect(progress).toHaveBeenLastCalledWith(1);
  });

  it('does not restart another codec after cancellation or scene failure', async () => {
    const controller = new AbortController();
    const render = (w: number, h: number) => { controller.abort(); return draw(w, h); };
    await expect(spatialFilm(render, 1, controller.signal, vi.fn())).rejects.toMatchObject({ name: 'AbortError' });
    expect(state.cancel).toHaveBeenCalledOnce();
    const fail = vi.fn(() => { throw new Error('context lost'); });
    await expect(spatialFilm(fail, 1, new AbortController().signal, vi.fn())).rejects.toThrow('context lost');
    expect(fail).toHaveBeenCalledOnce();
    expect(state.cancel).toHaveBeenCalledTimes(2);
    expect(state.codecs).toEqual(['avc', 'vp9', 'avc', 'vp9']);
  });
});
