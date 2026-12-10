import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';
import { resolveMediaUrl } from '../services/fileUploadService';

interface VoiceNotePlayerProps {
  audioUrl: string;
  durationLabel?: string;
  isMine: boolean;
}

const SPEED_OPTIONS = [1, 1.5, 2] as const;
const VOICE_PLAY_EVENT = 'pingreach:voice-note-play';

function parseDurationLabel(label?: string): number {
  if (!label) return 0;
  const parts = label.split(':').map((n) => parseInt(n, 10));
  if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

function formatSeconds(secs: number): string {
  const safe = Math.max(0, Math.floor(secs));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function buildWaveformBars(seedSource: string, count = 30): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedSource.length; i++) {
    hash ^= seedSource.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash = Math.imul(hash ^ (i + 17), 16777619);
    const normalized = ((hash >>> 0) % 100) / 100;
    // Quiet lead-in and tail, fuller mid-section like WhatsApp voice waveforms
    const edgeFactor = i < 4 || i > count - 5 ? 0.3 : 1;
    const heightPct = Math.round((22 + normalized * 78) * edgeFactor);
    bars.push(Math.max(16, Math.min(100, heightPct)));
  }
  return bars;
}

export function VoiceNotePlayer({ audioUrl, durationLabel, isMine }: VoiceNotePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const instanceIdRef = useRef<string>(`${Date.now()}-${Math.random()}`);

  const isExpiredLegacyUrl = audioUrl.includes('tmpfiles.org');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(isExpiredLegacyUrl);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(() => parseDurationLabel(durationLabel));
  const [resolvedSrc, setResolvedSrc] = useState<string>(() =>
    isExpiredLegacyUrl || audioUrl.startsWith('firestore-media://') ? '' : audioUrl
  );

  const bars = useMemo(() => buildWaveformBars(audioUrl, 30), [audioUrl]);
  const playbackRate = SPEED_OPTIONS[speedIndex];

  useEffect(() => {
    let cancelled = false;
    if (isExpiredLegacyUrl) {
      setResolvedSrc('');
      setHasError(true);
      return;
    }
    if (!audioUrl.startsWith('firestore-media://')) {
      setResolvedSrc(audioUrl);
      return;
    }

    setResolvedSrc('');
    setHasError(false);
    resolveMediaUrl(audioUrl)
      .then((res) => {
        if (!cancelled) {
          setResolvedSrc(res.url);
        }
      })
      .catch((err) => {
        console.warn('Could not load voice note:', err);
        if (!cancelled) {
          setHasError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [audioUrl, isExpiredLegacyUrl]);

  useEffect(() => {
    const onOtherVoicePlay = (e: Event) => {
      const custom = e as CustomEvent<string>;
      if (custom.detail !== instanceIdRef.current && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener(VOICE_PLAY_EVENT, onOtherVoicePlay);
    return () => {
      window.removeEventListener(VOICE_PLAY_EVENT, onOtherVoicePlay);
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const togglePlay = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isExpiredLegacyUrl) {
      setHasError(true);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
      return;
    }

    setHasError(false);
    setIsLoading(true);
    window.dispatchEvent(new CustomEvent(VOICE_PLAY_EVENT, { detail: instanceIdRef.current }));

    try {
      let playableSrc = resolvedSrc;
      if (!playableSrc) {
        const res = await resolveMediaUrl(audioUrl);
        playableSrc = res.url;
        setResolvedSrc(playableSrc);
      }
      if (audio.getAttribute('src') !== playableSrc && audio.src !== playableSrc) {
        audio.src = playableSrc;
      }
      if (
        audio.ended ||
        (Number.isFinite(audio.duration) && audio.duration > 0 && audio.currentTime >= audio.duration - 0.05)
      ) {
        audio.currentTime = 0;
        setCurrentTime(0);
      }
      audio.muted = false;
      audio.volume = 1;
      audio.playbackRate = playbackRate;
      await audio.play();
    } catch (err) {
      console.warn('Voice note playback failed:', err);
      setHasError(true);
      setIsPlaying(false);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCycleSpeed = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSpeedIndex((prev) => (prev + 1) % SPEED_OPTIONS.length);
  };

  const seekAtClientX = (clientX: number) => {
    const el = waveformRef.current;
    const audio = audioRef.current;
    if (!el || !audio) return;
    const effectiveDuration =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : duration;
    if (effectiveDuration <= 0) return;

    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetTime = ratio * effectiveDuration;
    if (audio.readyState >= 1) {
      audio.currentTime = targetTime;
    }
    setCurrentTime(targetTime);
  };

  const effectiveDuration = duration > 0 ? duration : parseDurationLabel(durationLabel);
  const progressRatio =
    effectiveDuration > 0 ? Math.max(0, Math.min(1, currentTime / effectiveDuration)) : 0;

  const displayTime =
    isPlaying || currentTime > 0
      ? formatSeconds(currentTime)
      : durationLabel || formatSeconds(effectiveDuration);

  return (
    <div className="min-w-[235px] sm:min-w-[270px] max-w-full py-0.5 select-none">
      <audio
        ref={audioRef}
        src={resolvedSrc || undefined}
        preload="auto"
        playsInline
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
          }
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
          }
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onPlay={() => {
          setIsPlaying(true);
          setIsLoading(false);
          setHasError(false);
        }}
        onPause={() => {
          setIsPlaying(false);
        }}
        onEnded={(e) => {
          e.currentTarget.currentTime = 0;
          setIsPlaying(false);
          setCurrentTime(0);
        }}
        onError={(e) => {
          if (!e.currentTarget.getAttribute('src')) return;
          setIsPlaying(false);
          setIsLoading(false);
          setHasError(true);
        }}
      />

      <div className="flex items-center gap-2.5">
        {/* Speed Pill (1x / 1.5x / 2x) */}
        <button
          type="button"
          onClick={handleCycleSpeed}
          title="Change playback speed"
          aria-label={`Playback speed ${playbackRate}x`}
          className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 transition-colors cursor-pointer ${
            isMine
              ? 'bg-[#0B4F3F]/15 hover:bg-[#0B4F3F]/25 text-[#0B4F3F]'
              : 'bg-neutral-200/80 hover:bg-neutral-300/80 text-[#111B21]'
          }`}
        >
          {playbackRate}×
        </button>

        {/* Play / Pause Button */}
        <button
          type="button"
          onClick={togglePlay}
          title={isPlaying ? 'Pause voice note' : 'Play voice note'}
          aria-label={isPlaying ? 'Pause voice note' : 'Play voice note'}
          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            isMine
              ? 'bg-[#008069] hover:bg-[#006D59] text-white'
              : 'bg-[#008069] hover:bg-[#006D59] text-white'
          }`}
        >
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        {/* Interactive Waveform & Scrubber */}
        <div className="flex-1 min-w-0">
          <div
            ref={waveformRef}
            onClick={(e) => {
              e.stopPropagation();
              seekAtClientX(e.clientX);
            }}
            role="slider"
            aria-label="Voice note progress"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveDuration)}
            aria-valuenow={Math.round(currentTime)}
            tabIndex={0}
            className="relative h-7 flex items-center gap-[2px] cursor-pointer"
          >
            {bars.map((heightPct, idx) => {
              const barPos = (idx + 0.5) / bars.length;
              const isPlayed = barPos <= progressRatio;
              return (
                <span
                  key={idx}
                  className={`flex-1 rounded-full transition-colors ${
                    isPlayed
                      ? isMine
                        ? 'bg-[#0B4F3F]'
                        : 'bg-[#008069]'
                      : isMine
                        ? 'bg-[#0B4F3F]/25'
                        : 'bg-neutral-300'
                  }`}
                  style={{ height: `${heightPct}%`, minWidth: '2px' }}
                />
              );
            })}

            {/* Scrubber Thumb Dot */}
            <span
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#38BDF8] border border-white shadow-xs pointer-events-none transition-[left] duration-75"
              style={{ left: `${progressRatio * 100}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[10px] text-neutral-600 tabular-nums mt-0.5">
            <span>{hasError ? 'Audio unavailable' : displayTime}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
