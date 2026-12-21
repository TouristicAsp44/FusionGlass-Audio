export interface AudioMeta {
  duration: number;
  sampleRate?: number;
  channels?: number;
  peaks: number[];
}

const MAX_DECODE_BYTES = 60 * 1024 * 1024;
const WAVEFORM_BARS = 64;
const MIN_VALID_SAMPLE_RATE = 8000;
const MAX_VALID_SAMPLE_RATE = 384000;

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|avi|m4v|wmv|flv)$/i;
const SUPPORTED_MEDIA_EXT_RE =
  /\.(mp3|wav|ogg|opus|flac|m4a|aac|wma|webm|aiff|aif|amr|oga|mp4|mov|mkv|avi|m4v|flv)$/i;

export const isVideoFile = (file: File): boolean =>
  file.type.startsWith('video/') || VIDEO_EXT_RE.test(file.name);

export const isSupportedMediaFile = (file: File): boolean =>
  file.type.startsWith('audio/') ||
  file.type.startsWith('video/') ||
  SUPPORTED_MEDIA_EXT_RE.test(file.name);

const formatClock = (seconds: number): string => {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

export const formatTimecode = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  return formatClock(seconds);
};

export const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  return formatClock(seconds);
};

const isValidSampleRate = (sr: number): boolean =>
  Number.isFinite(sr) && sr >= MIN_VALID_SAMPLE_RATE && sr <= MAX_VALID_SAMPLE_RATE;

const matchAscii = (view: DataView, offset: number, text: string): boolean => {
  if (offset < 0 || offset + text.length > view.byteLength) return false;
  for (let i = 0; i < text.length; i++) {
    if (view.getUint8(offset + i) !== text.charCodeAt(i)) return false;
  }
  return true;
};

const MPEG_SR_TABLE: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000],  // MPEG-2.5
};

export const readNativeSampleRate = (buffer: ArrayBuffer): number | undefined => {
  if (buffer.byteLength < 12) return undefined;
  const view = new DataView(buffer);
  const len = view.byteLength;

  // WAV (RIFF....WAVE)
  if (matchAscii(view, 0, 'RIFF') && matchAscii(view, 8, 'WAVE')) {
    let offset = 12;
    for (let i = 0; i < 64 && offset + 8 <= len; i++) {
      const isFmt = matchAscii(view, offset, 'fmt ');
      const chunkSize = view.getUint32(offset + 4, true);
      if (isFmt) {
        if (chunkSize >= 16 && offset + 16 <= len) {
          const sr = view.getUint32(offset + 12, true);
          return isValidSampleRate(sr) ? sr : undefined;
        }
        return undefined;
      }
      const nextOffset = offset + 8 + chunkSize + (chunkSize & 1);
      if (nextOffset <= offset || nextOffset > len) return undefined;
      offset = nextOffset;
    }
    return undefined;
  }

  // FLAC (fLaC + STREAMINFO)
  if (matchAscii(view, 0, 'fLaC') && len >= 26) {
    const blockType = view.getUint8(4) & 0x7f;
    if (blockType === 0) {
      const sr =
        (view.getUint8(18) << 12) |
        (view.getUint8(19) << 4) |
        (view.getUint8(20) >> 4);
      return isValidSampleRate(sr) ? sr : undefined;
    }
    return undefined;
  }

  // OGG (Vorbis / Opus)
  if (matchAscii(view, 0, 'OggS') && len >= 28) {
    const segCount = view.getUint8(26);
    const bodyOffset = 27 + segCount;
    if (bodyOffset + 16 <= len) {
      if (view.getUint8(bodyOffset) === 0x01 && matchAscii(view, bodyOffset + 1, 'vorbis')) {
        const sr = view.getUint32(bodyOffset + 12, true);
        return isValidSampleRate(sr) ? sr : undefined;
      }
      if (matchAscii(view, bodyOffset, 'OpusHead')) {
        return 48000;
      }
    }
    return undefined;
  }

  // MP3 (saltar ID3v2 si existe y buscar cabecera MPEG válida)
  let start = 0;
  if (matchAscii(view, 0, 'ID3') && len >= 10) {
    const s0 = view.getUint8(6) & 0x7f;
    const s1 = view.getUint8(7) & 0x7f;
    const s2 = view.getUint8(8) & 0x7f;
    const s3 = view.getUint8(9) & 0x7f;
    const tagSize = (s0 << 21) | (s1 << 14) | (s2 << 7) | s3;
    const afterTag = 10 + tagSize;
    if (afterTag < len) start = afterTag;
  }

  const limit = Math.min(len - 4, start + 4096);
  for (let i = start; i <= limit; i++) {
    const b0 = view.getUint8(i);
    if (b0 !== 0xff) continue;
    const b1 = view.getUint8(i + 1);
    if ((b1 & 0xe0) !== 0xe0) continue;
    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    if (versionBits === 1 || layerBits === 0) continue;
    const b2 = view.getUint8(i + 2);
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const srIdx = (b2 >> 2) & 0x03;
    if (bitrateIdx === 0 || bitrateIdx === 0x0f || srIdx === 3) continue;
    const sr = MPEG_SR_TABLE[versionBits]?.[srIdx];
    if (sr && isValidSampleRate(sr)) return sr;
  }

  return undefined;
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
      el.removeAttribute('src');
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

export const probeMediaFile = (
  source: File | Blob,
  objectUrl: string,
  shouldContinue?: () => boolean
): Promise<AudioMeta | null> => {
  const run = async (): Promise<AudioMeta | null> => {
    if (shouldContinue && !shouldContinue()) return null;
    const asVideo = source instanceof File ? isVideoFile(source) : false;

    if (source.size <= MAX_DECODE_BYTES) {
      const ctx = getAudioContext();
      if (ctx) {
        try {
          const arrayBuffer = await source.arrayBuffer();
          if (shouldContinue && !shouldContinue()) return null;
          // Leer la frecuencia nativa ANTES de decodeAudioData (que desasocia el ArrayBuffer)
          const nativeSampleRate = readNativeSampleRate(arrayBuffer);
          const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
          if (shouldContinue && !shouldContinue()) return null;
          return {
            duration: audioBuffer.duration,
            sampleRate: nativeSampleRate,
            channels: audioBuffer.numberOfChannels,
            peaks: computePeaks(audioBuffer, WAVEFORM_BARS),
          };
        } catch {
          // Fall back to HTML media element metadata
        }
      }
    }

    if (shouldContinue && !shouldContinue()) return null;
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
