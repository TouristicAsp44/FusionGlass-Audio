import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';

export type OutputFormat = 'ogg' | 'opus' | 'mp3' | 'm4a' | 'flac' | 'wav';
export type OptimizationPreset = 'balanced' | 'high' | 'ultra';

export interface FormatInfo {
  id: OutputFormat;
  label: string;
  badge: string;
  mime: string;
  description: string;
}

export const OUTPUT_FORMATS: FormatInfo[] = [
  {
    id: 'ogg',
    label: 'OGG',
    badge: 'Vorbis',
    mime: 'audio/ogg',
    description: 'Excelente compresión abierta para web y juegos',
  },
  {
    id: 'opus',
    label: 'OPUS',
    badge: 'Máx. Eficiencia',
    mime: 'audio/ogg; codecs=opus',
    description: 'Mayor calidad por kilobyte del mercado',
  },
  {
    id: 'mp3',
    label: 'MP3',
    badge: 'Universal',
    mime: 'audio/mpeg',
    description: 'Compatibilidad total en todos los dispositivos',
  },
  {
    id: 'm4a',
    label: 'M4A',
    badge: 'AAC',
    mime: 'audio/mp4',
    description: 'Ideal para Apple, móviles y streaming',
  },
  {
    id: 'flac',
    label: 'FLAC',
    badge: 'Sin Pérdida',
    mime: 'audio/flac',
    description: 'Calidad de estudio comprimida sin pérdida',
  },
  {
    id: 'wav',
    label: 'WAV',
    badge: 'PCM Raw',
    mime: 'audio/wav',
    description: 'Audio puro sin compresión para edición',
  },
];

export const PRESET_DETAILS: Record<
  OptimizationPreset,
  { label: string; savings: string; quality: string; hint: string }
> = {
  balanced: {
    label: 'Fusión Óptima',
    savings: 'Hasta -50% peso',
    quality: '~90-95% calidad',
    hint: 'VBR psicoacústico equilibrado (Recomendado)',
  },
  high: {
    label: 'Alta Fidelidad',
    savings: '~25% menos peso',
    quality: '~98% calidad',
    hint: 'Transparencia casi indetectable al oído',
  },
  ultra: {
    label: 'Ultra Ligero / Voz',
    savings: 'Hasta -75% peso',
    quality: 'Óptimo voz/web',
    hint: 'Mono optimizado para podcasts y mensajería',
  },
};

const CORE_CDN_BASES = [
  'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm',
  'https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm',
];

const CORE_SHA256 = {
  js: '67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3',
  wasm: '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7',
} as const;

const ALLOWED_INPUT_EXTS = new Set([
  'mp3', 'wav', 'ogg', 'opus', 'flac', 'm4a', 'aac', 'wma', 'webm',
  'aiff', 'aif', 'amr', 'oga', 'mp4', 'mov', 'mkv', 'avi', 'm4v', 'flv',
]);

const RESERVED_WIN_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_OUTPUT_BASE_LEN = 120;

export const sanitizeOutputBaseName = (fileName: string): string => {
  const leaf = fileName.split(/[/\\]/).pop() ?? '';
  const withoutExt = leaf.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .replace(/\.\.+/g, '_')
    .slice(0, MAX_OUTPUT_BASE_LEN);

  if (!cleaned) return 'audio';
  return RESERVED_WIN_NAMES.test(cleaned) ? `_${cleaned}` : cleaned;
};

const getSafeInputExt = (fileName: string): string => {
  const leaf = fileName.split(/[/\\]/).pop() ?? '';
  const dot = leaf.lastIndexOf('.');
  if (dot <= 0 || dot === leaf.length - 1) return 'bin';
  const ext = leaf.slice(dot + 1).toLowerCase();
  return ALLOWED_INPUT_EXTS.has(ext) ? ext : 'bin';
};

const toHex = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
};

const fetchVerifiedBlobURL = async (
  url: string,
  mimeType: string,
  expectedSha256: string,
  signal: AbortSignal
): Promise<string> => {
  const res = await fetch(url, {
    mode: 'cors',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  if (!res.ok) {
    throw new Error(`Error al descargar recurso FFmpeg (${res.status}).`);
  }

  const buffer = await res.arrayBuffer();
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
    const actualSha256 = toHex(digest);
    if (actualSha256 !== expectedSha256) {
      throw new Error('Verificación de integridad SHA-256 fallida para FFmpeg core.');
    }
  }

  return URL.createObjectURL(new Blob([buffer], { type: mimeType }));
};

export class ConversionCancelledError extends Error {
  constructor(message = 'Conversión cancelada por el usuario.') {
    super(message);
    this.name = 'ConversionCancelledError';
  }
}

export interface ConvertOptions {
  format: OutputFormat;
  preset: OptimizationPreset;
  stripMetadata: boolean;
  normalizeLoudness: boolean;
}

class AudioEngine {
  private ffmpeg: FFmpeg | null = null;
  private loadingPromise: Promise<void> | null = null;
  private loadAbortController: AbortController | null = null;
  private loadGeneration = 0;
  private coreBlobUrls: string[] = [];
  private cancelRequested = false;
  private isConverting = false;

  private revokeCoreBlobUrls(): void {
    this.coreBlobUrls.forEach((url) => URL.revokeObjectURL(url));
    this.coreBlobUrls = [];
  }

  async load(onStatus?: (msg: string) => void): Promise<void> {
    if (this.ffmpeg?.loaded) return;
    if (this.loadingPromise) return this.loadingPromise;

    const generation = ++this.loadGeneration;
    const controller = new AbortController();
    this.loadAbortController = controller;

    const promise = (async () => {
      onStatus?.('Inicializando motor FFmpeg WASM...');
      let lastError: unknown = null;

      for (const baseURL of CORE_CDN_BASES) {
        if (generation !== this.loadGeneration) {
          throw new ConversionCancelledError();
        }

        const ffmpeg = new FFmpeg();
        const createdUrls: string[] = [];
        try {
          const coreURL = await fetchVerifiedBlobURL(
            `${baseURL}/ffmpeg-core.js`,
            'text/javascript',
            CORE_SHA256.js,
            controller.signal
          );
          createdUrls.push(coreURL);

          const wasmURL = await fetchVerifiedBlobURL(
            `${baseURL}/ffmpeg-core.wasm`,
            'application/wasm',
            CORE_SHA256.wasm,
            controller.signal
          );
          createdUrls.push(wasmURL);

          if (generation !== this.loadGeneration) {
            createdUrls.forEach((u) => URL.revokeObjectURL(u));
            throw new ConversionCancelledError();
          }

          await ffmpeg.load({ coreURL, wasmURL });

          if (generation !== this.loadGeneration) {
            createdUrls.forEach((u) => URL.revokeObjectURL(u));
            try {
              ffmpeg.terminate();
            } catch {
              // Ignore terminate errors
            }
            throw new ConversionCancelledError();
          }

          this.revokeCoreBlobUrls();
          this.coreBlobUrls = createdUrls;
          this.ffmpeg = ffmpeg;
          onStatus?.('Motor listo');
          return;
        } catch (err) {
          createdUrls.forEach((u) => URL.revokeObjectURL(u));
          try {
            ffmpeg.terminate();
          } catch {
            // Ignore terminate errors
          }
          if (err instanceof ConversionCancelledError || generation !== this.loadGeneration) {
            throw new ConversionCancelledError();
          }
          lastError = err;
        }
      }

      throw lastError ?? new Error('No se pudo cargar el motor FFmpeg WASM.');
    })();

    this.loadingPromise = promise;

    try {
      await promise;
    } catch (err) {
      if (this.loadingPromise === promise) {
        this.loadingPromise = null;
      }
      throw err;
    } finally {
      if (this.loadAbortController === controller) {
        this.loadAbortController = null;
      }
    }
  }

  cancel(): void {
    this.cancelRequested = true;
    this.loadGeneration += 1;
    if (this.loadAbortController) {
      this.loadAbortController.abort();
      this.loadAbortController = null;
    }
    this.loadingPromise = null;
    this.revokeCoreBlobUrls();
    if (this.ffmpeg) {
      const instance = this.ffmpeg;
      this.ffmpeg = null;
      try {
        instance.terminate();
      } catch {
        // Ignore terminate errors
      }
    }
  }

  private getFFmpegArgs(options: ConvertOptions): string[] {
    const { format, preset, stripMetadata, normalizeLoudness } = options;
    // -vn descarta streams de video/carátulas incrustadas que inflan peso y causan fallos en OGG/OPUS
    const common: string[] = ['-vn'];
    if (stripMetadata) {
      common.push('-map_metadata', '-1');
    }
    if (normalizeLoudness) {
      const targetLufs = preset === 'ultra' ? '-16' : '-14';
      common.push('-af', `loudnorm=I=${targetLufs}:TP=-1.5:LRA=11`);
    }

    switch (format) {
      case 'ogg':
        if (preset === 'high') return [...common, '-c:a', 'libvorbis', '-q:a', '6', '-ar', '48000'];
        if (preset === 'ultra') return [...common, '-c:a', 'libvorbis', '-q:a', '2', '-ac', '1', '-ar', '44100'];
        return [...common, '-c:a', 'libvorbis', '-q:a', '4', '-ar', '44100'];

      case 'opus':
        if (preset === 'high') return [...common, '-c:a', 'libopus', '-b:a', '160k', '-vbr', 'on', '-compression_level', '10'];
        if (preset === 'ultra') return [...common, '-c:a', 'libopus', '-b:a', '48k', '-vbr', 'on', '-ac', '1', '-compression_level', '10'];
        return [...common, '-c:a', 'libopus', '-b:a', '96k', '-vbr', 'on', '-compression_level', '10', '-ar', '48000'];

      case 'mp3':
        if (preset === 'high') return [...common, '-c:a', 'libmp3lame', '-q:a', '1', '-ar', '48000'];
        if (preset === 'ultra') return [...common, '-c:a', 'libmp3lame', '-q:a', '6', '-ac', '1', '-ar', '44100'];
        return [...common, '-c:a', 'libmp3lame', '-q:a', '4', '-ar', '44100'];

      case 'm4a':
        if (preset === 'high') return [...common, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'];
        if (preset === 'ultra') return [...common, '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-ar', '44100'];
        return [...common, '-c:a', 'aac', '-b:a', '128k', '-ar', '44100'];

      case 'flac':
        if (preset === 'ultra') return [...common, '-c:a', 'flac', '-compression_level', '12', '-ac', '1', '-ar', '44100'];
        if (preset === 'high') return [...common, '-c:a', 'flac', '-compression_level', '5'];
        return [...common, '-c:a', 'flac', '-compression_level', '8', '-ar', '44100'];

      case 'wav':
        if (preset === 'ultra') return [...common, '-c:a', 'pcm_s16le', '-ac', '1', '-ar', '22050'];
        if (preset === 'high') return [...common, '-c:a', 'pcm_s24le'];
        return [...common, '-c:a', 'pcm_s16le', '-ar', '44100'];
    }
  }

  async convert(
    file: File,
    options: ConvertOptions,
    onProgress: (percent: number) => void
  ): Promise<{ blob: Blob; outputName: string }> {
    if (this.isConverting) {
      throw new Error('Ya hay una conversión en curso.');
    }

    this.isConverting = true;
    try {
      await this.load();
      const activeFfmpeg = this.ffmpeg;
      if (!activeFfmpeg) throw new Error('El motor FFmpeg no está disponible.');

      this.cancelRequested = false;
      const { format } = options;

      const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const safeExt = getSafeInputExt(file.name);
      const inputPath = `in_${uid}.${safeExt}`;
      const outputPath = `out_${uid}.${format}`;

      let lastPct = -1;
      let lastReportTime = 0;

      const handleProgress = ({ progress }: { progress: number }) => {
        if (!Number.isFinite(progress)) return;
        const pct = Math.min(99, Math.max(1, Math.round(progress * 100)));
        if (pct === lastPct) return;
        const now = performance.now();
        if (pct !== 99 && now - lastReportTime < 80) return;
        lastPct = pct;
        lastReportTime = now;
        onProgress(pct);
      };

      activeFfmpeg.on('progress', handleProgress);

      try {
        await activeFfmpeg.writeFile(inputPath, await fetchFile(file));
        const codecArgs = this.getFFmpegArgs(options);
        const exitCode = await activeFfmpeg.exec(['-i', inputPath, ...codecArgs, outputPath]);

        if (this.cancelRequested || this.ffmpeg !== activeFfmpeg) {
          throw new ConversionCancelledError();
        }

        if (exitCode !== 0) {
          throw new Error(`Error al codificar el archivo (código ${exitCode}).`);
        }

        const data = await activeFfmpeg.readFile(outputPath);
        const formatMeta = OUTPUT_FORMATS.find((f) => f.id === format)!;
        const bytes = new Uint8Array(data as Uint8Array);
        if (bytes.byteLength === 0) {
          throw new Error('El archivo no contiene una pista de audio válida.');
        }
        const blob = new Blob([bytes], { type: formatMeta.mime });

        const baseName = sanitizeOutputBaseName(file.name);
        onProgress(100);

        return {
          blob,
          outputName: `${baseName}_opt.${format}`,
        };
      } catch (err) {
        if (this.cancelRequested || this.ffmpeg !== activeFfmpeg) {
          throw new ConversionCancelledError();
        }
        throw err;
      } finally {
        if (this.ffmpeg === activeFfmpeg) {
          activeFfmpeg.off('progress', handleProgress);
          await activeFfmpeg.deleteFile(inputPath).catch(() => {});
          await activeFfmpeg.deleteFile(outputPath).catch(() => {});
        }
      }
    } finally {
      this.isConverting = false;
    }
  }
}

export const audioEngine = new AudioEngine();
