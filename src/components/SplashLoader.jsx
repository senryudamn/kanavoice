import { useEffect, useState } from 'react';
import { SITE_CONFIG } from '../config/siteConfig';

export default function SplashLoader({ onDone }) {
  const [phase, setPhase] = useState('entering'); // 'entering' | 'exiting' | 'hidden'

  useEffect(() => {
    let active = true;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const minDuration = prefersReduced ? 300 : 1050;
    const maxFailsafe = 2200;

    const minTimer = new Promise((resolve) => setTimeout(resolve, minDuration));
    const fontsReady = document.fonts?.ready
      ? Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, maxFailsafe)),
        ])
      : Promise.resolve();

    let exitTimerId = null;

    Promise.all([minTimer, fontsReady]).then(() => {
      if (!active) return;
      setPhase('exiting');
      exitTimerId = setTimeout(() => {
        if (!active) return;
        setPhase('hidden');
        onDone?.();
      }, prefersReduced ? 120 : 440);
    });

    return () => {
      active = false;
      if (exitTimerId) clearTimeout(exitTimerId);
    };
  }, [onDone]);

  if (phase === 'hidden') return null;

  return (
    <div
      className={`splash-overlay ${phase === 'exiting' ? 'is-exiting' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Memuat KanaVoice"
    >
      <div className="splash-inner">
        <div className="splash-emblem" aria-hidden="true">
          <svg
            className="enso-svg"
            viewBox="0 0 120 120"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle
              className="enso-track"
              cx="60"
              cy="60"
              r="46"
              pathLength="100"
            />
            <circle
              className="enso-stroke"
              cx="60"
              cy="60"
              r="46"
              pathLength="100"
            />
          </svg>

          <span className="splash-hanko">声筆</span>
        </div>

        <div className="splash-title-group">
          <h1 className="splash-brand jp-serif">{SITE_CONFIG.appName}</h1>
          <p className="splash-tagline">{SITE_CONFIG.tagline}</p>
        </div>

        <div className="splash-ink-bar" aria-hidden="true">
          <span className="splash-ink-fill" />
        </div>

        <span className="splash-hint">Menyiapkan kertas & kuas lokal...</span>
      </div>
    </div>
  );
}
