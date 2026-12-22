const FPS = 24;
const FRAMES = FPS * 6;
const LONG_EDGE = 1440;

type DrawFrame = (width: number, height: number, phase: number) => HTMLCanvasElement;

/**
 * Encode on the local WebCodecs timeline. Slow GPU frames take longer to
 * export, but the camera path always runs for six seconds. Omit the repeated
 * endpoint so that the clip loops without holding the first frame twice.
 */
export async function spatialFilm(
  render: DrawFrame,
  aspect: number,
  signal: AbortSignal,
  progress: (fraction: number) => void,
): Promise<{ blob: Blob; extension: string }> {
  signal.throwIfAborted();
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error('画幅比例无效。');
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('当前浏览器无法逐帧编码视频，请使用支持 WebCodecs 的浏览器。');
  }

  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  const width = aspect >= 1 ? LONG_EDGE : even(LONG_EDGE * aspect);
  const height = aspect >= 1 ? even(LONG_EDGE / aspect) : LONG_EDGE;
  const {
    BufferTarget, Mp4OutputFormat, WebMOutputFormat, Output, VideoSample,
    VideoSampleSource, canEncodeVideo, QUALITY_HIGH,
  } = await import('mediabunny');
  const settings = { quality: QUALITY_HIGH, latencyMode: 'quality' as const };
  let lastError: unknown;
  for (const codec of ['avc', 'vp9', 'vp8'] as const) {
    signal.throwIfAborted();
    const supported = await canEncodeVideo(codec, { width, height, frameRate: FPS, ...settings })
      .catch(() => false);
    signal.throwIfAborted();
    if (!supported) continue;

    const mp4 = codec === 'avc';
    const target = new BufferTarget();
    const format = mp4 ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat();
    const output = new Output({ target, format });
    let drawing = false;
    try {
      const source = new VideoSampleSource({ codec, ...settings, keyFrameInterval: 1 });
      output.addVideoTrack(source, { frameRate: FPS });
      await output.start();
      let lastYield = performance.now();
      progress(0);
      for (let i = 0; i < FRAMES; i++) {
        signal.throwIfAborted();
        drawing = true;
        const frame = render(width, height, i / FRAMES);
        signal.throwIfAborted();
        if (frame.width !== width || frame.height !== height) throw new Error('渲染画布与视频尺寸不匹配。');
        // Snapshot synchronously before WebGL can discard its drawing buffer.
        const sample = new VideoSample(frame, { timestamp: i / FPS, duration: 1 / FPS });
        drawing = false;
        try {
          await source.add(sample);
        } finally {
          sample.close();
        }
        signal.throwIfAborted();
        if (performance.now() - lastYield > 60) {
          progress((i + 1) / (FRAMES + 1));
          await new Promise(resolve => setTimeout(resolve, 0));
          lastYield = performance.now();
        }
      }
      signal.throwIfAborted();
      source.close();
      await output.finalize();
      signal.throwIfAborted();
      if (!target.buffer?.byteLength) throw new Error('编码器返回了空文件。');
      progress(1);
      return {
        blob: new Blob([target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' }),
        extension: mp4 ? 'mp4' : 'webm',
      };
    } catch (error) {
      if (output.state !== 'finalized') await output.cancel().catch(() => undefined);
      signal.throwIfAborted();
      if (drawing) throw error; // Retrying another codec cannot fix a scene error.
      lastError = error;
    }
  }
  throw new Error('此设备无法编码当前画幅的 MP4 或 WebM 视频。', { cause: lastError });
}
