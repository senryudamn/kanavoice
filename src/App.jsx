import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import CHAR_BANK from './data/japaneseChars.json';
import { SPEAKING_PHRASES } from './data/speakingPhrases';
import SupportBanner from './components/SupportBanner';
import SplashLoader from './components/SplashLoader';
import {
  clearAllProgress,
  countMasteredChars,
  countMasteredPhrases,
  exportProgressJson,
  importProgressJson,
  loadProgress,
  recordChallengePractice,
  recordCharPractice,
  recordPhrasePractice,
} from './utils/progressStore';

const loadAirWritingDojo = () => import('./components/AirWritingDojo');
const AirWritingDojo = lazy(loadAirWritingDojo);
const NotebookScanner = lazy(() => import('./components/NotebookScanner'));
const SpeakingStudio = lazy(() => import('./components/SpeakingStudio'));
const SpeakAndWriteChallenge = lazy(() => import('./components/SpeakAndWriteChallenge'));

const HANDEDNESS_KEY = 'kanavoice_handedness';

const ALL_CHARS = [
  ...CHAR_BANK.hiragana,
  ...CHAR_BANK.katakana,
  ...CHAR_BANK.kanjiN5,
];
const ALL_PHRASES = [...SPEAKING_PHRASES.en, ...SPEAKING_PHRASES.ja];

export default function App() {
  const [activeTab, setActiveTab] = useState('writing');
  const [showSplash, setShowSplash] = useState(true);
  const [progress, setProgress] = useState(() => loadProgress());
  const [backupNotice, setBackupNotice] = useState(null);
  const [handedness, setHandedness] = useState(() => {
    try {
      return localStorage.getItem(HANDEDNESS_KEY) === 'left' ? 'left' : 'right';
    } catch {
      return 'right';
    }
  });

  const restoreInputRef = useRef(null);

  // Preload tab awal selama animasi pembuka berjalan agar tidak muncul teks memuat
  useEffect(() => {
    loadAirWritingDojo();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HANDEDNESS_KEY, handedness);
    } catch {
      // Abaikan jika storage diblokir
    }
  }, [handedness]);

  const showNotice = (type, text) => {
    setBackupNotice({ type, text });
    setTimeout(() => setBackupNotice(null), 4000);
  };

  const handleCharCompleted = (char, score) => {
    setProgress((prev) => recordCharPractice(prev, char, score));
  };

  const handlePhraseCompleted = (phraseId, score) => {
    setProgress((prev) => recordPhrasePractice(prev, phraseId, score));
  };

  const handleChallengeCompleted = (char, speakScore, writeScore, combinedScore) => {
    setProgress((prev) =>
      recordChallengePractice(prev, char, speakScore, writeScore, combinedScore)
    );
  };

  const handleExportBackup = () => {
    exportProgressJson(progress);
    showNotice('success', 'File cadangan progres (.json) berhasil diunduh.');
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restored = importProgressJson(text);
      setProgress(restored);
      showNotice('success', 'Progres dan streak berhasil dipulihkan dari file cadangan!');
    } catch (err) {
      showNotice('error', `Gagal memulihkan cadangan: ${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleResetProgress = () => {
    const confirmed = window.confirm(
      'Reset seluruh progres belajar dan streak yang tersimpan di browser ini?'
    );
    if (confirmed) {
      setProgress(clearAllProgress());
      showNotice('info', 'Progres lokal telah direset.');
    }
  };

  const masteredChars = countMasteredChars(progress, ALL_CHARS);
  const masteredPhrases = countMasteredPhrases(progress, ALL_PHRASES);

  return (
    <div className="root-wrapper">
      {showSplash && <SplashLoader onDone={() => setShowSplash(false)} />}

      <nav className="top-nav">
        <div className="brand-block">
          <span className="hanko-seal" aria-hidden="true">
            声筆
          </span>
          <div className="brand-copy">
            <strong className="brand-name">KanaVoice</strong>
            <span className="brand-sub">Dojo Tulis Udara & Studio Bicara</span>
          </div>
        </div>

        <div className="nav-tabs">
          <button
            className={activeTab === 'writing' ? 'tab-btn active' : 'tab-btn'}
            onClick={() => setActiveTab('writing')}
          >
            Dojo Tulis Udara
          </button>
          <button
            className={activeTab === 'notebook' ? 'tab-btn active' : 'tab-btn'}
            onClick={() => setActiveTab('notebook')}
          >
            Koreksi Buku
          </button>
          <button
            className={activeTab === 'speaking' ? 'tab-btn active' : 'tab-btn'}
            onClick={() => setActiveTab('speaking')}
          >
            Studio Bicara
          </button>
          <button
            className={activeTab === 'challenge' ? 'tab-btn active' : 'tab-btn'}
            onClick={() => setActiveTab('challenge')}
          >
            Ucap & Tulis
          </button>
        </div>

        <div className="stats-strip">
          <div className="stat-chip">
            <span className="stat-label">Streak</span>
            <strong>{progress.streak} hari</strong>
          </div>
          <div className="stat-chip">
            <span className="stat-label">Hari Ini</span>
            <strong>{progress.todayCount} sesi</strong>
          </div>
          <div className="stat-chip">
            <span className="stat-label">Huruf</span>
            <strong>
              {masteredChars}/{ALL_CHARS.length}
            </strong>
          </div>
          <div className="stat-chip">
            <span className="stat-label">Bicara</span>
            <strong>
              {masteredPhrases}/{ALL_PHRASES.length}
            </strong>
          </div>

          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleRestoreFile}
            style={{ display: 'none' }}
          />
          <button
            className="btn ghost-reset"
            title="Unduh cadangan progres ke file JSON"
            onClick={handleExportBackup}
          >
            Backup
          </button>
          <button
            className="btn ghost-reset"
            title="Pulihkan progres dari file JSON"
            onClick={() => restoreInputRef.current?.click()}
          >
            Pulihkan
          </button>
          <button
            className="btn ghost-reset"
            title="Reset progres lokal"
            onClick={handleResetProgress}
          >
            Reset
          </button>
        </div>
      </nav>

      {backupNotice && (
        <div className="notice-wrap">
          <div className={`feedback-bar ${backupNotice.type}`}>{backupNotice.text}</div>
        </div>
      )}

      <div className="main-content">
        <Suspense fallback={<div className="loading-panel">Memuat ruang latihan...</div>}>
          {activeTab === 'writing' && (
            <AirWritingDojo
              handedness={handedness}
              onHandednessChange={setHandedness}
              progress={progress}
              onCharCompleted={handleCharCompleted}
            />
          )}
          {activeTab === 'notebook' && (
            <NotebookScanner
              progress={progress}
              onCharEvaluated={handleCharCompleted}
            />
          )}
          {activeTab === 'speaking' && (
            <SpeakingStudio
              progress={progress}
              onPhraseCompleted={handlePhraseCompleted}
            />
          )}
          {activeTab === 'challenge' && (
            <SpeakAndWriteChallenge
              handedness={handedness}
              onHandednessChange={setHandedness}
              progress={progress}
              onChallengeCompleted={handleChallengeCompleted}
            />
          )}
        </Suspense>
      </div>

      <SupportBanner variant="footer" />
    </div>
  );
}
