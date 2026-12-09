import { useEffect, useRef, useState } from 'react';
import { Music, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { SeasonId } from '../types';

interface SeasonalMusicPlayerProps {
  season: SeasonId;
}

const TRACKS: Record<SeasonId, { title: string; label: string; shortLabel: string; src: string }> = {
  christmas: {
    title: 'Jingle Bells Calm',
    label: 'Nhạc Giáng Sinh',
    shortLabel: 'Nhạc Noel',
    src: '/audio/christmas.mp3',
  },
  new_year: {
    title: 'Celebration',
    label: 'Nhạc Năm Mới',
    shortLabel: 'Nhạc Tết',
    src: '/audio/new_year.mp3',
  },
  spring: {
    title: 'Ishikari Lore',
    label: 'Nhạc Mùa Xuân',
    shortLabel: 'Nhạc Xuân',
    src: '/audio/spring.mp3',
  },
  summer: {
    title: 'Carefree',
    label: 'Nhạc Mùa Hè',
    shortLabel: 'Nhạc Hè',
    src: '/audio/summer.mp3',
  },
  autumn: {
    title: 'Autumn Day',
    label: 'Nhạc Mùa Thu',
    shortLabel: 'Nhạc Thu',
    src: '/audio/autumn.mp3',
  },
};

export function SeasonalMusicPlayer({ season }: SeasonalMusicPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const userPausedRef = useRef(false);
  const autoTriedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const track = TRACKS[season];

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = 0.28;
    audio.muted = muted;
  }, [muted]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.load();
    if (playing) {
      audio.play().catch(() => setPlaying(false));
    }
  }, [track.src]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function handleFirstInteraction(ev: Event) {
      if (autoTriedRef.current || userPausedRef.current) return;
      const target = ev.target as HTMLElement | null;
      if (target && target.closest('.music-pill')) {
        autoTriedRef.current = true;
        return;
      }
      autoTriedRef.current = true;
      const audio = audioRef.current;
      if (!audio || !audio.paused) return;
      audio.volume = 0.28;
      audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => {
          // Will wait for direct Play click
        });
    }

    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, []);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      userPausedRef.current = true;
      audio.pause();
      setPlaying(false);
    } else {
      userPausedRef.current = false;
      autoTriedRef.current = true;
      audio.volume = 0.28;
      audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  }

  return (
    <div
      className={`music-pill ${playing ? 'is-playing' : ''}`}
      title={`${track.title} — Kevin MacLeod (incompetech.com, CC BY 4.0)`}
    >
      <audio ref={audioRef} src={track.src} loop preload="metadata" />

      <button
        type="button"
        className="music-play-btn"
        onClick={togglePlay}
        aria-label={playing ? `Tạm dừng ${track.label}` : `Phát ${track.label}`}
      >
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>

      <div className="music-meta">
        <div className="music-label">
          <Music size={11} />
          <span>{track.label}</span>
        </div>
        <div className="music-title">
          {playing ? `Đang phát · ${track.title}` : 'Bấm để phát nhạc'}
        </div>
      </div>

      {playing && (
        <div className="eq-bars" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}

      <button
        type="button"
        className="music-mute-btn"
        onClick={() => setMuted((m) => !m)}
        aria-label={muted ? 'Bật tiếng nhạc' : 'Tắt tiếng nhạc'}
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
      </button>
    </div>
  );
}
