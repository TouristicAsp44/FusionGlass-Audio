import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import JSZip from 'jszip';
import {
  UploadCloud,
  Music2,
  Sparkles,
  Download,
  Trash2,
  Play,
  Pause,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Archive,
  Sliders,
  Zap,
  ShieldCheck,
  RefreshCw,
  Film,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import {
  audioEngine,
  ConversionCancelledError,
  OUTPUT_FORMATS,
  PRESET_DETAILS,
  type OutputFormat,
  type OptimizationPreset,
} from './audioEngine';
import {
  formatDuration,
  isSupportedMediaFile,
  isVideoFile,
  probeMediaFile,
  type AudioMeta,
} from './audioMetadata';
import { WaveformPlayer } from './components/WaveformPlayer';

interface AudioItem {
  id: string;
  file: File;
  isVideo: boolean;
  originalUrl: string;
  meta?: AudioMeta;
  status: 'idle' | 'processing' | 'done' | 'error';
  progress: number;
  outputBlob?: Blob;
  outputUrl?: string;
  outputName?: string;
  outputFormat?: OutputFormat;
  outputPreset?: OptimizationPreset;
  outputStripMetadata?: boolean;
  outputNormalizeLoudness?: boolean;
  errorMsg?: string;
}

interface PlaybackState {
  itemId: string;
  mode: 'orig' | 'opt';
  isPlaying: boolean;
  currentTime: number;
  duration: number;
}

interface ToastState {
  id: number;
  kind: 'info' | 'warning' | 'error';
  message: string;
}

const MAX_FILE_BYTES = 500 * 1024 * 1024;
const MAX_QUEUE_ITEMS = 50;

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 2)} ${sizes[i]}`;
};

const getDisplayExtension = (fileName: string): string => {
  const leaf = fileName.split(/[/\\]/).pop() ?? '';
  const dot = leaf.lastIndexOf('.');
  if (dot <= 0 || dot === leaf.length - 1) return 'AUDIO';
  const ext = leaf
    .slice(dot + 1)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return ext || 'AUDIO';
};

const safePlay = (el: HTMLAudioElement): void => {
  const p = el.play();
  if (!p) return;
  p.catch((err: unknown) => {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    // Ignore autoplay policy or transient play errors
  });
};

const getUniqueZipName = (rawName: string, usedNames: Set<string>): string => {
  const lowerRaw = rawName.toLowerCase();
  if (!usedNames.has(lowerRaw)) {
    usedNames.add(lowerRaw);
    return rawName;
  }

  const lastDot = rawName.lastIndexOf('.');
  const base = lastDot > 0 ? rawName.slice(0, lastDot) : rawName;
  const ext = lastDot > 0 ? rawName.slice(lastDot) : '';

  let counter = 2;
  let candidate = `${base} (${counter})${ext}`;
  while (usedNames.has(candidate.toLowerCase())) {
    counter += 1;
    candidate = `${base} (${counter})${ext}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
};

const formatTrackSpecs = (meta?: AudioMeta): string | null => {
  if (!meta) return null;
  const parts: string[] = [];
  if (meta.duration > 0) parts.push(formatDuration(meta.duration));
  if (meta.sampleRate) parts.push(`${(meta.sampleRate / 1000).toFixed(meta.sampleRate % 1000 === 0 ? 0 : 1)} kHz`);
  if (meta.channels) parts.push(meta.channels === 1 ? 'Mono' : meta.channels === 2 ? 'Estéreo' : `${meta.channels} ch`);
  return parts.length > 0 ? parts.join(' · ') : null;
};

export default function App() {
  const [items, setItems] = useState<AudioItem[]>([]);
  const [targetFormat, setTargetFormat] = useState<OutputFormat>('ogg');
  const [preset, setPreset] = useState<OptimizationPreset>('balanced');
  const [stripMetadata, setStripMetadata] = useState<boolean>(true);
  const [normalizeLoudness, setNormalizeLoudness] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isConvertingBatch, setIsConvertingBatch] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [engineStatus, setEngineStatus] = useState<'standby' | 'loading' | 'ready' | 'error'>('standby');
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<AudioItem[]>(items);
  itemsRef.current = items;
  const playbackRef = useRef<PlaybackState | null>(playback);
  playbackRef.current = playback;
  const pendingSeekRef = useRef<{ time: number; autoPlay: boolean } | null>(null);
  const cancelRequestedRef = useRef<boolean>(false);
  const isConvertingRef = useRef<boolean>(false);
  const isZippingRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((kind: ToastState['kind'], message: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), kind, message });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const loadEngine = useCallback(async (): Promise<boolean> => {
    setEngineStatus('loading');
    try {
      await audioEngine.load();
      setEngineStatus('ready');
      return true;
    } catch {
      setEngineStatus('error');
      return false;
    }
  }, []);

  useEffect(() => {
    void loadEngine();
  }, [loadEngine]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      itemsRef.current.forEach((it) => {
        URL.revokeObjectURL(it.originalUrl);
        if (it.outputUrl) URL.revokeObjectURL(it.outputUrl);
      });
    };
  }, []);

  const needsConversion = useCallback(
    (item: AudioItem): boolean =>
      item.status !== 'done' ||
      item.outputFormat !== targetFormat ||
      item.outputPreset !== preset ||
      item.outputStripMetadata !== stripMetadata ||
      item.outputNormalizeLoudness !== normalizeLoudness,
    [targetFormat, preset, stripMetadata, normalizeLoudness]
  );

  const addFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const currentCount = itemsRef.current.length;
    const remainingSlots = Math.max(0, MAX_QUEUE_ITEMS - currentCount);

    let emptyCount = 0;
    let oversizedCount = 0;
    let unsupportedCount = 0;
    const validFiles: File[] = [];

    for (const file of incoming) {
      if (!isSupportedMediaFile(file)) {
        unsupportedCount += 1;
        continue;
      }
      if (file.size === 0) {
        emptyCount += 1;
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        oversizedCount += 1;
        continue;
      }
      validFiles.push(file);
    }

    const acceptedFiles = validFiles.slice(0, remainingSlots);
    const overflowCount = validFiles.length - acceptedFiles.length;

    const notices: string[] = [];
    if (unsupportedCount > 0) {
      notices.push(
        unsupportedCount === 1
          ? '1 archivo no compatible'
          : `${unsupportedCount} archivos no compatibles`
      );
    }
    if (emptyCount > 0) {
      notices.push(emptyCount === 1 ? '1 archivo vacío (0 B)' : `${emptyCount} archivos vacíos (0 B)`);
    }
    if (oversizedCount > 0) {
      notices.push(
        oversizedCount === 1
          ? '1 archivo supera 500 MB'
          : `${oversizedCount} archivos superan 500 MB`
      );
    }
    if (overflowCount > 0) {
      notices.push(
        remainingSlots === 0
          ? `límite de cola alcanzado (${MAX_QUEUE_ITEMS})`
          : `${overflowCount} omitidos por límite de cola (${MAX_QUEUE_ITEMS})`
      );
    }

    if (notices.length > 0) {
      showToast('warning', `Se omitieron archivos: ${notices.join(', ')}.`);
    }

    if (acceptedFiles.length === 0) return;

    const newItems: AudioItem[] = acceptedFiles.map((file) => ({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      isVideo: isVideoFile(file),
      originalUrl: URL.createObjectURL(file),
      status: 'idle',
      progress: 0,
    }));

    setItems((prev) => [...prev, ...newItems]);

    newItems.forEach((newItem) => {
      const stillPresent = () => itemsRef.current.some((it) => it.id === newItem.id);
      void probeMediaFile(newItem.file, newItem.originalUrl, stillPresent).then((meta) => {
        if (!meta || !stillPresent()) return;
        setItems((prev) =>
          prev.map((it) => (it.id === newItem.id ? { ...it, meta } : it))
        );
      });
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const stopPlayback = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    pendingSeekRef.current = null;
    setPlayback(null);
  }, []);

  const removeItem = (id: string) => {
    if (playback?.itemId === id) {
      stopPlayback();
    }
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        URL.revokeObjectURL(target.originalUrl);
        if (target.outputUrl) URL.revokeObjectURL(target.outputUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const clearAll = () => {
    stopPlayback();
    items.forEach((it) => {
      URL.revokeObjectURL(it.originalUrl);
      if (it.outputUrl) URL.revokeObjectURL(it.outputUrl);
    });
    setItems([]);
  };

  const playSource = useCallback(
    (item: AudioItem, mode: 'orig' | 'opt', startTime = 0, autoPlay = true) => {
      const el = audioRef.current;
      const url = mode === 'opt' ? item.outputUrl : item.originalUrl;
      if (!el || !url) return;

      const current = playbackRef.current;
      const isSameSource =
        current?.itemId === item.id && current.mode === mode;

      if (isSameSource) {
        if (Number.isFinite(startTime)) {
          el.currentTime = Math.min(startTime, el.duration || startTime);
        }
        if (autoPlay) {
          safePlay(el);
        } else {
          el.pause();
        }
        setPlayback((prev) =>
          prev ? { ...prev, isPlaying: autoPlay, currentTime: el.currentTime } : prev
        );
        return;
      }

      pendingSeekRef.current = { time: Math.max(0, startTime), autoPlay };
      el.src = url;
      setPlayback({
        itemId: item.id,
        mode,
        isPlaying: autoPlay,
        currentTime: Math.max(0, startTime),
        duration: item.meta?.duration || 0,
      });
    },
    []
  );

  const togglePlayById = useCallback(
    (itemId: string) => {
      const el = audioRef.current;
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!el || !item) return;

      const current = playbackRef.current;
      if (current?.itemId === item.id) {
        if (current.isPlaying) {
          el.pause();
          setPlayback((prev) => (prev ? { ...prev, isPlaying: false } : prev));
        } else {
          safePlay(el);
          setPlayback((prev) => (prev ? { ...prev, isPlaying: true } : prev));
        }
        return;
      }

      const defaultMode: 'orig' | 'opt' = item.status === 'done' && item.outputUrl ? 'opt' : 'orig';
      playSource(item, defaultMode, 0, true);
    },
    [playSource]
  );

  const switchModeById = useCallback(
    (itemId: string, mode: 'orig' | 'opt') => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return;
      const targetUrl = mode === 'opt' ? item.outputUrl : item.originalUrl;
      if (!targetUrl) return;

      const current = playbackRef.current;
      if (current?.itemId === item.id) {
        if (current.mode === mode) {
          togglePlayById(item.id);
          return;
        }
        const el = audioRef.current;
        const syncTime = el ? el.currentTime : current.currentTime;
        const keepPlaying = current.isPlaying;
        playSource(item, mode, syncTime, keepPlaying);
        return;
      }

      playSource(item, mode, 0, true);
    },
    [playSource, togglePlayById]
  );

  const seekById = useCallback(
    (itemId: string, timeSeconds: number) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return;
      const clamped = Math.max(0, timeSeconds);
      const el = audioRef.current;
      const current = playbackRef.current;
      if (current?.itemId === item.id && el) {
        el.currentTime = el.duration ? Math.min(clamped, el.duration) : clamped;
        setPlayback((prev) => (prev ? { ...prev, currentTime: el.currentTime } : prev));
        return;
      }

      const defaultMode: 'orig' | 'opt' = item.status === 'done' && item.outputUrl ? 'opt' : 'orig';
      playSource(item, defaultMode, clamped, true);
    },
    [playSource]
  );

  const runConversion = async (targets: AudioItem[]) => {
    if (targets.length === 0 || isConvertingRef.current) return;

    const runOptions = {
      format: targetFormat,
      preset,
      stripMetadata,
      normalizeLoudness,
    };

    isConvertingRef.current = true;
    cancelRequestedRef.current = false;
    setIsConvertingBatch(true);

    try {
      if (engineStatus !== 'ready') {
        const ready = await loadEngine();
        if (!ready) {
          showToast('error', 'No se pudo cargar el motor FFmpeg WASM. Reintenta en unos segundos.');
          return;
        }
      }

      let wasCancelled = false;

      for (const item of targets) {
        if (cancelRequestedRef.current) {
          wasCancelled = true;
          break;
        }

        const previousItem = itemsRef.current.find((i) => i.id === item.id);
        if (!previousItem) {
          continue;
        }

        setItems((prev) =>
          prev.map((i) =>
            i.id === item.id ? { ...i, status: 'processing', progress: 2, errorMsg: undefined } : i
          )
        );

        try {
          const { blob, outputName } = await audioEngine.convert(
            previousItem.file,
            runOptions,
            (progress) => {
              setItems((prev) =>
                prev.map((i) => (i.id === item.id ? { ...i, progress } : i))
              );
            }
          );

          const stillExists = itemsRef.current.some((i) => i.id === item.id);
          if (!stillExists) {
            continue;
          }

          const outputUrl = URL.createObjectURL(blob);

          setPlayback((current) => {
            if (current?.itemId === item.id && current.mode === 'opt') {
              const el = audioRef.current;
              if (el) {
                el.pause();
                el.removeAttribute('src');
                el.load();
              }
              pendingSeekRef.current = null;
              return null;
            }
            return current;
          });

          setItems((prev) => {
            if (!prev.some((i) => i.id === item.id)) {
              URL.revokeObjectURL(outputUrl);
              return prev;
            }
            return prev.map((i) => {
              if (i.id !== item.id) return i;
              if (i.outputUrl) URL.revokeObjectURL(i.outputUrl);
              return {
                ...i,
                status: 'done',
                progress: 100,
                outputBlob: blob,
                outputUrl,
                outputName,
                outputFormat: runOptions.format,
                outputPreset: runOptions.preset,
                outputStripMetadata: runOptions.stripMetadata,
                outputNormalizeLoudness: runOptions.normalizeLoudness,
              };
            });
          });

          if (!previousItem.meta || previousItem.meta.peaks.length === 0) {
            const stillPresent = () => itemsRef.current.some((it) => it.id === item.id);
            void probeMediaFile(blob, outputUrl, stillPresent).then((meta) => {
              if (!meta || !stillPresent()) return;
              setItems((prev) =>
                prev.map((it) => (it.id === item.id ? { ...it, meta } : it))
              );
            });
          }
        } catch (err) {
          if (err instanceof ConversionCancelledError || cancelRequestedRef.current) {
            wasCancelled = true;
            setItems((prev) =>
              prev.map((i) =>
                i.id === item.id
                  ? {
                      ...i,
                      status: previousItem.outputBlob ? 'done' : 'idle',
                      progress: previousItem.outputBlob ? 100 : 0,
                      errorMsg: undefined,
                    }
                  : i
              )
            );
            break;
          }

          const message = err instanceof Error ? err.message : 'Error inesperado al convertir';
          setItems((prev) =>
            prev.map((i) =>
              i.id === item.id ? { ...i, status: 'error', progress: 0, errorMsg: message } : i
            )
          );
        }
      }

      if (wasCancelled) {
        cancelRequestedRef.current = false;
        showToast('info', 'Conversión cancelada. Recargando el motor WASM...');
        void loadEngine();
      }
    } finally {
      isConvertingRef.current = false;
      setIsConvertingBatch(false);
    }
  };

  const convertAll = () => {
    const pending = items.filter((i) => needsConversion(i));
    void runConversion(pending);
  };

  const convertSingle = (item: AudioItem) => {
    void runConversion([item]);
  };

  const cancelConversion = () => {
    cancelRequestedRef.current = true;
    audioEngine.cancel();
  };

  const downloadSingle = (item: AudioItem) => {
    if (!item.outputUrl || !item.outputName) return;
    const a = document.createElement('a');
    a.href = item.outputUrl;
    a.download = item.outputName;
    a.click();
  };

  const downloadZip = async () => {
    if (isZippingRef.current) return;
    const doneItems = items.filter((i) => i.status === 'done' && i.outputBlob && i.outputName);
    if (doneItems.length === 0) return;

    isZippingRef.current = true;
    setIsZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Set<string>();
      doneItems.forEach((i) => {
        const uniqueName = getUniqueZipName(i.outputName!, usedNames);
        zip.file(uniqueName, i.outputBlob!);
      });
      const content = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fusionglass_audio_${targetFormat}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      showToast('error', 'No se pudo generar el archivo ZIP.');
    } finally {
      isZippingRef.current = false;
      setIsZipping(false);
    }
  };

  const stats = useMemo(() => {
    const done = items.filter((i) => i.status === 'done' && i.outputBlob);
    const totalOrig = done.reduce((acc, i) => acc + i.file.size, 0);
    const totalOpt = done.reduce((acc, i) => acc + (i.outputBlob?.size || 0), 0);
    const savedBytes = totalOrig - totalOpt;
    const savedPct = totalOrig > 0 ? Math.round((savedBytes / totalOrig) * 100) : 0;
    return { doneCount: done.length, totalOrig, totalOpt, savedBytes, savedPct };
  }, [items]);

  const hasPendingToConvert = items.some((i) => needsConversion(i));

  return (
    <div className="relative min-h-screen w-full overflow-hidden text-white">
      <audio
        ref={audioRef}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const pending = pendingSeekRef.current;
          const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
          if (pending) {
            el.currentTime = dur > 0 ? Math.min(pending.time, dur) : pending.time;
            if (pending.autoPlay) {
              safePlay(el);
            } else {
              el.pause();
            }
            pendingSeekRef.current = null;
          }
          setPlayback((prev) =>
            prev
              ? {
                  ...prev,
                  currentTime: el.currentTime,
                  duration: dur || prev.duration,
                }
              : prev
          );
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const nextTime = el.currentTime;
          const nextDur =
            Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
          setPlayback((prev) => {
            if (!prev) return prev;
            if (
              Math.abs(nextTime - prev.currentTime) < 0.08 &&
              (nextDur === 0 || nextDur === prev.duration)
            ) {
              return prev;
            }
            return {
              ...prev,
              currentTime: nextTime,
              duration: nextDur || prev.duration,
            };
          });
        }}
        onEnded={() => {
          setPlayback((prev) => (prev ? { ...prev, isPlaying: false, currentTime: 0 } : prev));
        }}
        onError={(e) => {
          if (!e.currentTarget.getAttribute('src')) return;
          pendingSeekRef.current = null;
          setPlayback((prev) => (prev ? { ...prev, isPlaying: false } : null));
          showToast('warning', 'No se pudo reproducir este archivo en el navegador; conviértelo primero.');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-xl ${
            toast.kind === 'error'
              ? 'border-rose-400/50 bg-rose-950/85 text-rose-100'
              : toast.kind === 'warning'
                ? 'border-amber-400/50 bg-amber-950/85 text-amber-100'
                : 'border-cyan-400/50 bg-slate-900/90 text-cyan-100'
          }`}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1 leading-relaxed">{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Cerrar aviso"
            className="text-white/60 transition hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Fondo Fusión Dinámico (Orbes con radial-gradient puro, pausa automática al convertir) */}
      <div
        className={`pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#06060e] ${
          isConvertingBatch ? 'orbs-paused' : ''
        }`}
      >
        <div className="orb-1 orb-bg-magenta absolute -left-48 -top-48 h-[760px] w-[760px] rounded-full" />
        <div className="orb-2 orb-bg-cyan absolute -right-48 top-[10%] h-[820px] w-[820px] rounded-full" />
        <div className="orb-3 orb-bg-violet absolute bottom-[-280px] left-[22%] h-[820px] w-[820px] rounded-full" />
        <div className="orb-1 orb-bg-coral absolute right-[15%] top-[52%] h-[580px] w-[580px] rounded-full" />
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.8) 1px, transparent 1px)',
            backgroundSize: '28px 28px',
          }}
        />
      </div>

      <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 lg:py-10">
        {/* Header */}
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3.5">
            <div className="liquid-glass flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500/30 via-violet-500/20 to-cyan-400/30">
              <Sparkles className="h-6 w-6 text-cyan-300" />
            </div>
            <div>
              <h1 className="bg-gradient-to-r from-white via-fuchsia-200 to-cyan-200 bg-clip-text text-2xl font-extrabold tracking-tight text-transparent sm:text-3xl">
                FusionGlass Audio
              </h1>
              <p className="text-xs text-white/65 sm:text-sm">
                Conversor multiformato, extracción desde video y compresión psicoacústica
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <div className="liquid-glass-subtle flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-white/80">100% Local</span>
            </div>
            {engineStatus === 'error' ? (
              <button
                type="button"
                onClick={() => void loadEngine()}
                className="liquid-glass-subtle flex cursor-pointer items-center gap-2 rounded-full border-rose-400/40 px-3.5 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 hover:text-white"
              >
                <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                <span>Reintentar Motor</span>
              </button>
            ) : (
              <div className="liquid-glass-subtle flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium">
                {engineStatus === 'loading' && (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                    <span className="text-cyan-200">Cargando WASM...</span>
                  </>
                )}
                {engineStatus === 'ready' && (
                  <>
                    <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
                    <span className="text-emerald-200">Motor Listo</span>
                  </>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Panel de Control */}
        <section className="liquid-glass rounded-3xl p-5 sm:p-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Selector de Formato */}
            <div className="lg:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/70">
                  <Music2 className="h-4 w-4 text-fuchsia-400" />
                  Formato de Salida
                </label>
                <span className="text-xs text-cyan-300/90">
                  {OUTPUT_FORMATS.find((f) => f.id === targetFormat)?.description}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {OUTPUT_FORMATS.map((fmt) => {
                  const active = targetFormat === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={isConvertingBatch}
                      onClick={() => setTargetFormat(fmt.id)}
                      className={`group relative flex flex-col items-center justify-center rounded-2xl px-2 py-3 text-center transition-[transform,background-color,border-color,box-shadow] duration-200 ${
                        active
                          ? 'bg-gradient-to-br from-fuchsia-500/40 via-violet-500/35 to-cyan-500/40 border border-white/40 shadow-[0_0_24px_rgba(255,0,122,0.35),inset_0_1px_1px_rgba(255,255,255,0.5)] scale-[1.03]'
                          : 'bg-white/[0.04] border border-white/10 hover:bg-white/[0.09] hover:border-white/25'
                      }`}
                    >
                      <span className="text-sm font-bold tracking-wide">{fmt.label}</span>
                      <span
                        className={`mt-0.5 text-[10px] font-medium ${
                          active ? 'text-cyan-200' : 'text-white/50'
                        }`}
                      >
                        {fmt.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selector de Optimización */}
            <div className="lg:col-span-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/70">
                  <Sliders className="h-4 w-4 text-cyan-400" />
                  Nivel de Optimización
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-white/70 hover:text-white">
                    <input
                      type="checkbox"
                      checked={stripMetadata}
                      disabled={isConvertingBatch}
                      onChange={(e) => setStripMetadata(e.target.checked)}
                      className="h-3.5 w-3.5 accent-fuchsia-500"
                    />
                    Limpiar metadatos
                  </label>
                  <label
                    title="Iguala el volumen percibido con EBU R128: -14 LUFS (música/web) o -16 LUFS (voz/Ultra Ligero)"
                    className="flex cursor-pointer items-center gap-1.5 text-xs text-white/70 hover:text-white"
                  >
                    <input
                      type="checkbox"
                      checked={normalizeLoudness}
                      disabled={isConvertingBatch}
                      onChange={(e) => setNormalizeLoudness(e.target.checked)}
                      className="h-3.5 w-3.5 accent-cyan-400"
                    />
                    <Volume2 className="h-3.5 w-3.5 text-cyan-300" />
                    <span>LUFS</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(PRESET_DETAILS) as OptimizationPreset[]).map((key) => {
                  const info = PRESET_DETAILS[key];
                  const active = preset === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isConvertingBatch}
                      onClick={() => setPreset(key)}
                      className={`flex flex-col items-start rounded-2xl p-2.5 text-left transition-[transform,background-color,border-color,box-shadow] ${
                        active
                          ? 'bg-gradient-to-br from-cyan-500/30 to-violet-600/35 border border-cyan-300/50 shadow-[0_0_20px_rgba(0,240,255,0.25),inset_0_1px_1px_rgba(255,255,255,0.4)]'
                          : 'bg-white/[0.04] border border-white/10 hover:bg-white/[0.08]'
                      }`}
                    >
                      <span className="text-xs font-bold text-white">{info.label}</span>
                      <span className="mt-1 text-[10px] font-semibold text-emerald-300">
                        {info.savings}
                      </span>
                      <span className="text-[10px] text-white/55">{info.quality}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Zona Drag & Drop */}
        <section
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`liquid-glass group relative cursor-pointer overflow-hidden rounded-3xl p-8 text-center transition-[transform,background-color,border-color,box-shadow] duration-300 sm:p-11 ${
            isDragging
              ? 'scale-[1.015] border-cyan-300/80 bg-gradient-to-br from-fuchsia-500/20 via-violet-500/20 to-cyan-400/20 shadow-[0_0_60px_rgba(0,240,255,0.35)]'
              : 'hover:border-white/30 hover:bg-white/[0.08]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,video/*,.ogg,.opus,.flac,.wav,.mp3,.m4a,.aac,.wma,.webm,.mp4,.mov,.mkv,.avi,.m4v"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = '';
            }}
          />

          <div className="pointer-events-none mx-auto flex max-w-lg flex-col items-center">
            <div
              className={`mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/25 bg-gradient-to-br from-fuchsia-500/30 via-violet-500/25 to-cyan-400/30 shadow-lg transition-transform duration-300 ${
                isDragging ? 'scale-110 rotate-3' : 'group-hover:scale-105'
              }`}
            >
              <UploadCloud className="h-8 w-8 text-white" />
            </div>
            <h2 className="text-lg font-bold text-white sm:text-xl">
              {isDragging
                ? 'Suelta tus audios o videos para extraer y optimizar'
                : 'Arrastra y suelta archivos de audio o video aquí'}
            </h2>
            <p className="mt-1.5 text-xs text-white/65 sm:text-sm">
              MP3, WAV, OGG, FLAC, M4A, AAC, OPUS · Extrae audio directo de MP4, MOV, MKV, AVI y WEBM
            </p>
          </div>
        </section>

        {/* Cola de Archivos */}
        {items.length > 0 && (
          <section className="liquid-glass flex flex-col gap-4 rounded-3xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-sm font-bold uppercase tracking-wider text-white/85">
                  Cola de Procesamiento ({items.length})
                </h3>
                {stats.doneCount > 0 && stats.savedBytes > 0 && (
                  <span className="rounded-full border border-emerald-400/40 bg-emerald-400/15 px-3 py-0.5 text-xs font-bold text-emerald-300">
                    Ahorro total: -{stats.savedPct}% ({formatBytes(stats.savedBytes)})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isConvertingBatch}
                  onClick={clearAll}
                  className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/75 transition hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-40"
                >
                  Limpiar lista
                </button>

                {stats.doneCount >= 2 && (
                  <button
                    type="button"
                    disabled={isZipping}
                    onClick={downloadZip}
                    className="flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 py-2 text-xs font-bold text-cyan-100 transition hover:bg-cyan-500/35 disabled:opacity-50"
                  >
                    {isZipping ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )}
                    {isZipping ? 'Generando ZIP...' : `Descargar ZIP (${stats.doneCount})`}
                  </button>
                )}

                {isConvertingBatch ? (
                  <button
                    type="button"
                    onClick={cancelConversion}
                    className="flex items-center gap-2 rounded-xl border border-rose-400/50 bg-rose-500/25 px-5 py-2.5 text-xs font-extrabold tracking-wide text-rose-100 transition hover:bg-rose-500/40 sm:text-sm"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Cancelar
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!hasPendingToConvert}
                    onClick={convertAll}
                    className="liquid-btn flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold tracking-wide text-white disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
                  >
                    <Zap className="h-4 w-4" />
                    Convertir a {targetFormat.toUpperCase()}
                  </button>
                )}
              </div>
            </div>

            <div className="flex max-h-[540px] flex-col gap-3 overflow-y-auto pr-1">
              {items.map((item) => {
                const origExt = getDisplayExtension(item.file.name);
                const optSize = item.outputBlob?.size ?? 0;
                const diffPct =
                  item.status === 'done' && item.file.size > 0
                    ? Math.round(((item.file.size - optSize) / item.file.size) * 100)
                    : 0;
                const isDone = item.status === 'done';
                const isConfigStale = isDone && needsConversion(item);
                const isActiveItem = playback?.itemId === item.id;
                const isPlayingItem = Boolean(isActiveItem && playback?.isPlaying);
                const trackSpecs = formatTrackSpecs(item.meta);
                const itemDuration =
                  (isActiveItem && playback?.duration) || item.meta?.duration || 0;

                return (
                  <div
                    key={item.id}
                    className="liquid-glass-row flex flex-col gap-3 rounded-2xl p-3.5 transition-[border-color,background-color] hover:border-white/25"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <button
                          type="button"
                          title={
                            isPlayingItem
                              ? 'Pausar reproducción'
                              : isDone
                                ? 'Escuchar optimizado'
                                : 'Escuchar original'
                          }
                          onClick={() => togglePlayById(item.id)}
                          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-gradient-to-br from-fuchsia-500/25 to-cyan-500/25 text-white transition-transform hover:scale-105"
                        >
                          {isPlayingItem ? (
                            <Pause className="h-4 w-4" />
                          ) : (
                            <Play className="h-4 w-4 translate-x-0.5" />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-white">
                              {item.file.name}
                            </p>
                            {item.isVideo && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-violet-500/30 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">
                                <Film className="h-2.5 w-2.5" />
                                VIDEO
                              </span>
                            )}
                            <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/75">
                              {origExt}
                            </span>
                            {isDone && item.outputFormat && (
                              <span className="shrink-0 rounded-md bg-fuchsia-500/30 px-1.5 py-0.5 text-[10px] font-bold text-fuchsia-200">
                                → {item.outputFormat.toUpperCase()}
                              </span>
                            )}
                            {isDone && item.outputNormalizeLoudness && (
                              <span className="shrink-0 rounded-md bg-cyan-500/25 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                                LUFS
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-white/60">
                            <span>{formatBytes(item.file.size)}</span>
                            {trackSpecs && (
                              <>
                                <span className="text-white/25">·</span>
                                <span className="text-white/70">{trackSpecs}</span>
                              </>
                            )}
                            {isDone && item.outputBlob && (
                              <>
                                <span>→</span>
                                <span className="font-semibold text-white">
                                  {formatBytes(optSize)}
                                </span>
                                {diffPct > 0 ? (
                                  <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                                    -{diffPct}% peso
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                                    +{Math.abs(diffPct)}% (sin pérdida / mayor bitrate)
                                  </span>
                                )}
                              </>
                            )}
                            {item.status === 'error' && (
                              <span className="text-rose-300">{item.errorMsg}</span>
                            )}
                          </div>

                          {item.status === 'processing' ? (
                            <div className="mt-2.5 flex items-center gap-2.5">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-400 transition-[width] duration-200"
                                  style={{ width: `${item.progress}%` }}
                                />
                              </div>
                              <span className="shrink-0 text-xs font-bold tabular-nums text-cyan-300">
                                {item.progress}%
                              </span>
                            </div>
                          ) : (
                            <WaveformPlayer
                              itemId={item.id}
                              peaks={item.meta?.peaks}
                              isActive={isActiveItem}
                              isPlaying={isPlayingItem}
                              activeMode={isActiveItem ? playback!.mode : 'opt'}
                              currentTime={isActiveItem ? playback!.currentTime : 0}
                              duration={itemDuration}
                              hasOptimized={isDone && Boolean(item.outputUrl)}
                              onTogglePlay={togglePlayById}
                              onSwitchMode={switchModeById}
                              onSeek={seekById}
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center justify-end gap-2">
                        {!isConvertingBatch && needsConversion(item) && (
                          <button
                            type="button"
                            onClick={() => convertSingle(item)}
                            title={
                              item.status === 'error'
                                ? 'Reintentar conversión'
                                : isConfigStale
                                  ? 'Reconvertir con la nueva configuración'
                                  : 'Convertir solo este archivo'
                            }
                            className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                              item.status === 'error'
                                ? 'border-rose-400/40 bg-rose-500/20 text-rose-200 hover:bg-rose-500/35'
                                : isConfigStale
                                  ? 'border-amber-400/40 bg-amber-500/20 text-amber-200 hover:bg-amber-500/35'
                                  : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/30'
                            }`}
                          >
                            {isConfigStale ? (
                              <RefreshCw className="h-3.5 w-3.5" />
                            ) : (
                              <Zap className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {item.status === 'error'
                                ? 'Reintentar'
                                : isConfigStale
                                  ? 'Actualizar'
                                  : 'Convertir'}
                            </span>
                          </button>
                        )}

                        {isDone && (
                          <>
                            <button
                              type="button"
                              onClick={() => downloadSingle(item)}
                              className="flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/35"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Guardar
                            </button>
                            <CheckCircle2 className="hidden h-4 w-4 text-emerald-400 sm:block" />
                          </>
                        )}

                        <button
                          type="button"
                          disabled={item.status === 'processing'}
                          onClick={() => removeItem(item.id)}
                          className="rounded-lg p-2 text-white/45 transition hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-30"
                          title="Eliminar de la cola"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
