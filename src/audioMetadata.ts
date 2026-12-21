export interface AudioMeta {
  duration: number;
  sampleRate?: number;
  channels?: number;
  peaks: number[];
}

const MAX_DECODE_BYTES = 60 * 1024 * 1024;
const WAVEFORM_BARS = 64;

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|avi|m4v|wmv|flv)$/i;
const SUPPORTED_MEDIA_EXT_RE =
  /\.(mp3|wav|ogg|opus|flac|m4a|aac|wma|webm|aiff|amr|oga|mp4|mov|mkv|avi|m4v)$/i;

export const isVideoFile = (file: File): boolean =>
  file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);

export const isSupportedMediaFile = (file: File): boolean =>
  file.type.startsWith('audio/') ||
  file.type.startsWith('video/') ||
  SUPPORTED_MEDIA_EXT_RE.test(file.name);

export const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

let sharedAudioCtx: AudioContext | null = null;
let decodeQueue: Promise<void> = Promise.resolve();

const getAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
};

const computePeaks = (buffer: AudioBuffer, bars = WAVEFORM_BARS): number[] => {
  const data = buffer.getChannelData(0);
  if (data.length === 0) return [];
  const blockSize = Math.max(1, Math.floor(data.length / bars));
  const raw: number[] = [];

  for (let i = 0; i < bars; i++) {
    const start = i * blockSize;
    const end = Math.min(data.length, start + blockSize);
    let maxAmp = 0;
    const step = Math.max(1, Math.floor((end - start) / 256));
    for (let j = start; j < end; j += step) {
      const v = Math.abs(data[j]);
      if (v > maxAmp) maxAmp = v;
    }
    raw.push(maxAmp);
  }

  const peakMax = Math.max(...raw, 0.001);
  return raw.map((v) => Math.max(0.08, Math.min(1, v / peakMax)));
};

const readDurationFromElement = (objectUrl: string, asVideo: boolean): Promise<number> =>
  new Promise((resolve) => {
    const el = document.createElement(asVideo ? 'video' : 'audio');
    el.preload = 'metadata';
    let settled = false;

    const finish = (dur: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeEventListener('loadedmetadata', onLoaded);
      el.removeEventListener('error', onError);
      el.src = '';
      el.load();
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };

    const onLoaded = () => finish(el.duration);
    const onError = () => finish(0);
    const timer = window.setTimeout(() => finish(0), 4000);

    el.addEventListener('loadedmetadata', onLoaded);
    el.addEventListener('error', onError);
    el.src = objectUrl;
  });

export const probeMediaFile = (source: File | Blob, objectUrl: string): Promise<AudioMeta | null> => {
  const run = async (): Promise<AudioMeta | null> => {
    const asVideo = source instanceof File ? isVideoFile(source) : false;

    if (source.size <= MAX_DECODE_BYTES) {
      const ctx = getAudioContext();
      if (ctx) {
        try {
          const arrayBuffer = await source.arrayBuffer();
          const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
          return {
            duration: audioBuffer.duration,
            sampleRate: audioBuffer.sampleRate,
            channels: audioBuffer.numberOfChannels,
            peaks: computePeaks(audioBuffer, WAVEFORM_BARS),
          };
        } catch {
          // Fall back to HTML media element metadata
        }
      }
    }

    const duration = await readDurationFromElement(objectUrl, asVideo);
    if (duration <= 0) return null;
    return { duration, peaks: [] };
  };

  const task = decodeQueue.then(run, run);
  decodeQueue = task.then(
    () => undefined,
    () => undefined
  );
  return task;
};
