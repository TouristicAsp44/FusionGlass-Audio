import React, { useId } from 'react';
import { formatDuration, formatTimecode } from '../audioMetadata';

interface WaveformPlayerProps {
  itemId: string;
  peaks?: number[];
  isActive: boolean;
  isPlaying: boolean;
  activeMode: 'orig' | 'opt';
  currentTime: number;
  duration: number;
  hasOptimized: boolean;
  onTogglePlay: (itemId: string) => void;
  onSwitchMode: (itemId: string, mode: 'orig' | 'opt') => void;
  onSeek: (itemId: string, timeSeconds: number) => void;
}

const WaveformPlayerInner: React.FC<WaveformPlayerProps> = ({
  itemId,
  peaks,
  isActive,
  isPlaying,
  activeMode,
  currentTime,
  duration,
  hasOptimized,
  onTogglePlay,
  onSwitchMode,
  onSeek,
}) => {
  const gradientId = useId();
  const safeDuration = duration > 0 ? duration : 0;
  const shownTime = isActive ? Math.min(currentTime, safeDuration || currentTime) : 0;
  const progress = safeDuration > 0 ? Math.min(1, Math.max(0, shownTime / safeDuration)) : 0;
  const hasPeaks = Boolean(peaks && peaks.length > 0);

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if (safeDuration <= 0) {
      onTogglePlay(itemId);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(itemId, ratio * safeDuration);
  };

  return (
    <div className="mt-2.5 flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <div
          role="slider"
          tabIndex={0}
          aria-label="Posición de reproducción"
          aria-valuemin={0}
          aria-valuemax={Math.round(safeDuration)}
          aria-valuenow={Math.round(shownTime)}
          onClick={handleScrub}
          onKeyDown={(e) => {
            if (safeDuration <= 0) return;
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              onSeek(itemId, Math.min(safeDuration, shownTime + 5));
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              onSeek(itemId, Math.max(0, shownTime - 5));
            } else if (e.key === ' ') {
              e.preventDefault();
              onTogglePlay(itemId);
            }
          }}
          className="group relative flex h-8 flex-1 cursor-pointer items-center overflow-hidden rounded-lg bg-white/[0.03] px-1.5 transition-colors hover:bg-white/[0.06]"
        >
          {hasPeaks ? (
            <svg
              viewBox="0 0 256 32"
              preserveAspectRatio="none"
              className="h-6 w-full"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#ff007a" />
                  <stop offset="50%" stopColor="#a855f7" />
                  <stop offset="100%" stopColor="#00f0ff" />
                </linearGradient>
              </defs>
              {peaks!.map((amp, idx) => {
                const barCount = peaks!.length;
                const barWidth = 256 / barCount;
                const h = Math.max(3, amp * 28);
                const y = (32 - h) / 2;
                const barRatio = (idx + 0.5) / barCount;
                const isPlayed = isActive && barRatio <= progress;
                return (
                  <rect
                    key={idx}
                    x={idx * barWidth + 0.7}
                    y={y}
                    width={Math.max(1.5, barWidth - 1.4)}
                    height={h}
                    rx={1.2}
                    fill={isPlayed ? `url(#${gradientId})` : 'rgba(255,255,255,0.22)'}
                    className={isPlaying && isPlayed ? 'opacity-100' : 'opacity-90'}
                  />
                );
              })}
            </svg>
          ) : (
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-400 transition-[width] duration-100"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}
        </div>

        <span className="shrink-0 text-[11px] font-medium tabular-nums text-white/60">
          {formatTimecode(shownTime)} / {formatDuration(safeDuration)}
        </span>
      </div>

      {hasOptimized && (
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-white/[0.04] p-0.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={() => onSwitchMode(itemId, 'orig')}
              className={`rounded-md px-2.5 py-1 transition-[background-color,color,box-shadow] ${
                isActive && activeMode === 'orig'
                  ? 'bg-fuchsia-500/40 text-white shadow-[0_0_12px_rgba(255,0,122,0.35)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode(itemId, 'opt')}
              className={`rounded-md px-2.5 py-1 transition-[background-color,color,box-shadow] ${
                isActive && activeMode === 'opt'
                  ? 'bg-cyan-500/35 text-cyan-100 shadow-[0_0_12px_rgba(0,240,255,0.3)]'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              Optimizado
            </button>
          </div>
          <span className="text-[10px] text-white/40">
            Cambio A/B sincronizado en el mismo segundo
          </span>
        </div>
      )}
    </div>
  );
};

export const WaveformPlayer = React.memo(WaveformPlayerInner);
