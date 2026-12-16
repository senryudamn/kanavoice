import { SITE_CONFIG } from '../config/siteConfig';

export default function SupportBanner({ variant = 'compact' }) {
  if (variant === 'footer') {
    return (
      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-copy">
            <strong>{SITE_CONFIG.appName}</strong>
            <span>{SITE_CONFIG.privacyNote}</span>
          </div>

          <a
            href={SITE_CONFIG.trakteerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn trakteer-link"
          >
            Traktir {SITE_CONFIG.trakteerUnit} di Trakteer
          </a>
        </div>
      </footer>
    );
  }

  return (
    <div className="support-card">
      <div className="support-copy">
        <span className="support-kicker">100% Gratis Tanpa Fitur VIP</span>
        <p>{SITE_CONFIG.supportCopy}</p>
      </div>
      <a
        href={SITE_CONFIG.trakteerUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="btn seal trakteer-link"
      >
        Dukung di Trakteer
      </a>
    </div>
  );
}
