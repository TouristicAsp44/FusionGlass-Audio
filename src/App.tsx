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

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(i === 0 ? 0 : 2)} ${sizes[i]}`;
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
  const [engineStatus, setEngineStatus] = useState<'standby' | 'loading' | 'ready' | 'error'>('standby');
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<AudioItem[]>(items);
  itemsRef.current = items;
  const pendingSeekRef = useRef<{ time: number; autoPlay: boolean } | null>(null);
  const cancelRequestedRef = useRef<boolean>(false);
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
    const validFiles = incoming.filter(isSupportedMediaFile);
    const rejectedCount = incoming.length - validFiles.length;

    if (rejectedCount > 0) {
      showToast(
        'warning',
        rejectedCount === 1
          ? 'Se omitió 1 archivo no compatible (usa audio o video MP4/MOV/MKV/WEBM).'
          : `Se omitieron ${rejectedCount} archivos no compatibles (usa audio o video MP4/MOV/MKV/WEBM).`
      );
    }

    if (validFiles.length === 0) return;

    const newItems: AudioItem[] = validFiles.map((file) => ({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      isVideo: isVideoFile(file),
      originalUrl: URL.createObjectURL(file),
      status: 'idle',
      progress: 0,
    }));

    setItems((prev) => [...prev, ...newItems]);

    newItems.forEach((newItem) => {
      void probeMediaFile(newItem.file, newItem.originalUrl).then((meta) => {
        if (!meta) return;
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
      el.currentTime = 0;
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

      const isSameSource =
        playback?.itemId === item.id && playback.mode === mode;

      if (isSameSource) {
        if (Number.isFinite(startTime)) {
          el.currentTime = Math.min(startTime, el.duration || startTime);
        }
        if (autoPlay) {
          el.play().catch(() => {});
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
    [playback?.itemId, playback?.mode]
  );

  const togglePlay = (item: AudioItem) => {
    const el = audioRef.current;
    if (!el) return;

    if (playback?.itemId === item.id) {
      if (playback.isPlaying) {
        el.pause();
        setPlayback((prev) => (prev ? { ...prev, isPlaying: false } : prev));
      } else {
        el.play().catch(() => {});
        setPlayback((prev) => (prev ? { ...prev, isPlaying: true } : prev));
      }
      return;
    }

    const defaultMode: 'orig' | 'opt' = item.status === 'done' && item.outputUrl ? 'opt' : 'orig';
    playSource(item, defaultMode, 0, true);
  };

  const switchModeSynced = (item: AudioItem, mode: 'orig' | 'opt') => {
    const targetUrl = mode === 'opt' ? item.outputUrl : item.originalUrl;
    if (!targetUrl) return;

    if (playback?.itemId === item.id) {
      if (playback.mode === mode) {
        togglePlay(item);
        return;
      }
      const el = audioRef.current;
      const syncTime = el ? el.currentTime : playback.currentTime;
      const keepPlaying = playback.isPlaying;
      playSource(item, mode, syncTime, keepPlaying);
      return;
    }

    playSource(item, mode, 0, true);
  };

  const seekItem = (item: AudioItem, timeSeconds: number) => {
    const clamped = Math.max(0, timeSeconds);
    const el = audioRef.current;
    if (playback?.itemId === item.id && el) {
      el.currentTime = el.duration ? Math.min(clamped, el.duration) : clamped;
      setPlayback((prev) => (prev ? { ...prev, currentTime: el.currentTime } : prev));
      return;
    }

    const defaultMode: 'orig' | 'opt' = item.status === 'done' && item.outputUrl ? 'opt' : 'orig';
    playSource(item, defaultMode, clamped, true);
  };

  const runConversion = async (targets: AudioItem[]) => {
    if (targets.length === 0 || isConvertingBatch) return;

    const runOptions = {
      format: targetFormat,
      preset,
      stripMetadata,
      normalizeLoudness,
    };

    cancelRequestedRef.current = false;
    setIsConvertingBatch(true);

    if (engineStatus !== 'ready') {
      const ready = await loadEngine();
      if (!ready) {
        setIsConvertingBatch(false);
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

      const previousItem = itemsRef.current.find((i) => i.id === item.id) ?? item;

      setItems((prev) =>
        prev.map((i) =>
          i.id === item.id ? { ...i, status: 'processing', progress: 2, errorMsg: undefined } : i
        )
      );

      try {
        const { blob, outputName } = await audioEngine.convert(
          item.file,
          runOptions,
          (progress) => {
            setItems((prev) =>
              prev.map((i) => (i.id === item.id ? { ...i, progress } : i))
            );
          }
        );

        const outputUrl = URL.createObjectURL(blob);

        setPlayback((current) => {
          if (current?.itemId === item.id && current.mode === 'opt') {
            audioRef.current?.pause();
            pendingSeekRef.current = null;
            return null;
          }
          return current;
        });

        setItems((prev) =>
          prev.map((i) => {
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
          })
        );

        if (!previousItem.meta || previousItem.meta.peaks.length === 0) {
          void probeMediaFile(blob, outputUrl).then((meta) => {
            if (!meta) return;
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

    setIsConvertingBatch(false);

    if (wasCancelled) {
      cancelRequestedRef.current = false;
      showToast('info', 'Conversión cancelada. Recargando el motor WASM...');
      void loadEngine();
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
    const doneItems = items.filter((i) => i.status === 'done' && i.outputBlob && i.outputName);
    if (doneItems.length === 0) return;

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
              el.play().catch(() => {});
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
          setPlayback((prev) =>
            prev
              ? {
                  ...prev,
                  currentTime: el.currentTime,
                  duration:
                    Number.isFinite(el.duration) && el.duration > 0 ? el.duration : prev.duration,
                }
              : prev
          );
        }}
        onEnded={() => {
          setPlayback((prev) => (prev ? { ...prev, isPlaying: false, currentTime: 0 } : prev));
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

      {/* Fondo Fusión Dinámico (Orbes Líquidos) */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#06060e]">
        <div className="orb-1 absolute -left-24 -top-24 h-[480px] w-[480px] rounded-full bg-[#ff007a]/35 blur-[120px]" />
        <div className="orb-2 absolute -right-24 top-1/4 h-[520px] w-[520px] rounded-full bg-[#00f0ff]/30 blur-[130px]" />
        <div className="orb-3 absolute bottom-[-140px] left-1/3 h-[500px] w-[500px] rounded-full bg-[#7000ff]/35 blur-[130px]" />
        <div className="orb-1 absolute right-1/4 top-2/3 h-[340px] w-[340px] rounded-full bg-[#ff5e3a]/25 blur-[110px]" />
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
                      className={`group relative flex flex-col items-center justify-center rounded-2xl px-2 py-3 text-center transition-all duration-200 ${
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
                      className={`flex flex-col items-start rounded-2xl p-2.5 text-left transition-all ${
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
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`liquid-glass group relative cursor-pointer overflow-hidden rounded-3xl p-8 text-center transition-all duration-300 sm:p-11 ${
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
                    onClick={downloadZip}
                    className="flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-4 py-2 text-xs font-bold text-cyan-100 transition hover:bg-cyan-500/35"
                  >
                    <Archive className="h-4 w-4" />
                    Descargar ZIP ({stats.doneCount})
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
                const origExt = item.file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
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
                    className="liquid-glass-subtle flex flex-col gap-3 rounded-2xl p-3.5 transition hover:border-white/25"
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
                          onClick={() => togglePlay(item)}
                          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-gradient-to-br from-fuchsia-500/25 to-cyan-500/25 text-white transition hover:scale-105"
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
                                  className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-400 transition-all duration-200"
                                  style={{ width: `${item.progress}%` }}
                                />
                              </div>
                              <span className="shrink-0 text-xs font-bold tabular-nums text-cyan-300">
                                {item.progress}%
                              </span>
                            </div>
                          ) : (
                            <WaveformPlayer
                              peaks={item.meta?.peaks}
                              isActive={isActiveItem}
                              isPlaying={isPlayingItem}
                              activeMode={isActiveItem ? playback!.mode : 'opt'}
                              currentTime={isActiveItem ? playback!.currentTime : 0}
                              duration={itemDuration}
                              hasOptimized={isDone && Boolean(item.outputUrl)}
                              onTogglePlay={() => togglePlay(item)}
                              onSwitchMode={(mode) => switchModeSynced(item, mode)}
                              onSeek={(sec) => seekItem(item, sec)}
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
