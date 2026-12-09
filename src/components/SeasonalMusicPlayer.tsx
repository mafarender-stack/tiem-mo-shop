import { useEffect, useRef } from 'react';
import type { SeasonId } from '../types';

interface SeasonalMusicPlayerProps {
  season: SeasonId;
}

const TRACKS: Record<SeasonId, string> = {
  christmas: '/audio/christmas.mp3',
  new_year: '/audio/new_year.mp3',
  spring: '/audio/spring.mp3',
  summer: '/audio/summer.mp3',
  autumn: '/audio/autumn.mp3',
};

const TARGET_VOLUME = 0.62;

export function SeasonalMusicPlayer({ season }: SeasonalMusicPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const src = TRACKS[season] || TRACKS.christmas;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    audio.volume = TARGET_VOLUME;
    audio.muted = false;

    const gestureEvents = ['pointerdown', 'click', 'touchstart', 'keydown', 'wheel', 'scroll'] as const;

    const detachListeners = () => {
      for (const evt of gestureEvents) {
        window.removeEventListener(evt, attemptPlay);
      }
    };

    const attemptPlay = () => {
      if (!audio) return;
      audio.volume = TARGET_VOLUME;
      audio.muted = false;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            detachListeners();
          })
          .catch(() => {
            // Browser blocked autoplay before user gesture; keep listeners attached.
          });
      }
    };

    attemptPlay();
    for (const evt of gestureEvents) {
      window.addEventListener(evt, attemptPlay, { passive: true });
    }

    return () => {
      detachListeners();
    };
  }, [src]);

  return (
    <audio
      ref={audioRef}
      src={src}
      loop
      autoPlay
      preload="auto"
      aria-hidden="true"
      style={{ display: 'none' }}
    />
  );
}
