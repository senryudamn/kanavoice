import { useEffect, useState } from 'react';
import CHAR_BANK from '../data/japaneseChars.json';
import AirWritingCanvas from './AirWritingCanvas';
import SupportBanner from './SupportBanner';
import { speakReference } from '../utils/speechEvaluator';
import { countMasteredChars } from '../utils/progressStore';
import { downloadWritingCard } from '../utils/shareCardGenerator';

const CATEGORIES = [
  { key: 'hiragana', label: 'Hiragana' },
  { key: 'katakana', label: 'Katakana' },
  { key: 'kanjiN5', label: 'Kanji N5' },
];

export default function AirWritingDojo({
  handedness = 'right',
  onHandednessChange,
  progress,
  onCharCompleted,
}) {
  const [categoryKey, setCategoryKey] = useState('hiragana');
  const [charIndex, setCharIndex] = useState(0);
  const [showPicker, setShowPicker] = useState(false);

  const [status, setStatus] = useState('Menyiapkan kamera...');
  const [drawMode, setDrawMode] = useState('point');
  const [practiceMode, setPracticeMode] = useState('guided');
  const [showGuide, setShowGuide] = useState(true);
  const [showNumbers, setShowNumbers] = useState(true);

  const [resetSignal, setResetSignal] = useState(0);
  const [undoSignal, setUndoSignal] = useState(0);
  const [strokeProgress, setStrokeProgress] = useState({ done: 0, total: 3 });
  const [feedback, setFeedback] = useState({
    type: 'info',
    text: 'Arahkan tangan ke kotak zona di samping, lalu mulai dari angka 1.',
  });
  const [charResult, setCharResult] = useState(null);

  const list = CHAR_BANK[categoryKey];
  const currentChar = list[charIndex] || list[0];
  const savedRecord = progress?.chars?.[currentChar.char];

  const handleCategoryChange = (nextKey) => {
    setCategoryKey(nextKey);
    setCharIndex(0);
    setCharResult(null);
  };

  const handleSelectChar = (idx) => {
    setCharIndex(idx);
    setCharResult(null);
    setShowPicker(false);
  };

  const handlePrev = () => {
    setCharIndex((prev) => (prev - 1 + list.length) % list.length);
    setCharResult(null);
  };

  const handleNext = () => {
    setCharIndex((prev) => (prev + 1) % list.length);
    setCharResult(null);
  };

  const handleClear = () => {
    setCharResult(null);
    setResetSignal((n) => n + 1);
  };

  const handleUndo = () => {
    setCharResult(null);
    setUndoSignal((n) => n + 1);
  };

  const handleCharComplete = (result) => {
    setCharResult(result);
    onCharCompleted?.(result.char, result.score);
  };

  const handleDownloadCard = () => {
    if (!charResult) return;
    const catLabel =
      categoryKey === 'hiragana'
        ? 'HIRAGANA'
        : categoryKey === 'katakana'
          ? 'KATAKANA'
          : 'KANJI N5';

    downloadWritingCard({
      char: currentChar.char,
      romaji: currentChar.romaji,
      meaning: currentChar.meaning || '',
      modeLabel: `DOJO TULIS UDARA | ${catLabel}`,
      score: charResult.score,
      strokes: charResult.strokes || [],
      streak: progress?.streak || 0,
    });
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key.toLowerCase() === 'c') handleClear();
      else if (e.key.toLowerCase() === 'z') handleUndo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <main className="app-shell">
      <header className="toolbar">
        <div className="group">
          {CATEGORIES.map((cat) => {
            const catList = CHAR_BANK[cat.key];
            const mastered = progress ? countMasteredChars(progress, catList) : 0;
            return (
              <button
                key={cat.key}
                className={categoryKey === cat.key ? 'btn active' : 'btn'}
                onClick={() => handleCategoryChange(cat.key)}
              >
                {cat.label} ({mastered}/{catList.length})
              </button>
            );
          })}
          <span className="badge">{status}</span>
        </div>

        <div className="group">
          <button
            className={handedness === 'right' ? 'btn active' : 'btn'}
            onClick={() => onHandednessChange?.('right')}
          >
            Tangan Kanan
          </button>
          <button
            className={handedness === 'left' ? 'btn active' : 'btn'}
            onClick={() => onHandednessChange?.('left')}
          >
            Mode Kidal
          </button>
          <button
            className={drawMode === 'point' ? 'btn active' : 'btn'}
            onClick={() => setDrawMode('point')}
          >
            1 Jari
          </button>
          <button
            className={drawMode === 'pinch' ? 'btn active' : 'btn'}
            onClick={() => setDrawMode('pinch')}
          >
            Cubit
          </button>
          <button
            className={drawMode === 'space' ? 'btn active' : 'btn'}
            onClick={() => setDrawMode('space')}
          >
            Spasi
          </button>
          <button
            className={practiceMode === 'guided' ? 'btn active' : 'btn'}
            onClick={() => {
              setPracticeMode('guided');
              setCharResult(null);
            }}
          >
            Terpandu
          </button>
          <button
            className={practiceMode === 'free' ? 'btn active' : 'btn'}
            onClick={() => {
              setPracticeMode('free');
              setCharResult(null);
            }}
          >
            Bebas
          </button>
        </div>

        <div className="group">
          <button className="btn" onClick={handlePrev}>
            Sebelumnya
          </button>
          <button
            className={showPicker ? 'btn active' : 'btn'}
            onClick={() => setShowPicker((v) => !v)}
          >
            Pilih Huruf: {currentChar.char} ({charIndex + 1}/{list.length})
          </button>
          <button className="btn" onClick={handleNext}>
            Berikutnya
          </button>
          <button
            className="btn"
            onClick={() =>
              speakReference(currentChar.reading || currentChar.char, 'ja-JP', 0.9)
            }
          >
            Dengar Bunyi
          </button>
          <button className="btn" onClick={() => setShowGuide((v) => !v)}>
            {showGuide ? 'Panduan: ON' : 'Panduan: OFF'}
          </button>
          <button className="btn" onClick={() => setShowNumbers((v) => !v)}>
            {showNumbers ? 'Angka: ON' : 'Angka: OFF'}
          </button>
          <button className="btn" onClick={handleUndo}>
            Undo (Z)
          </button>
          <button className="btn danger" onClick={handleClear}>
            Ulang (C)
          </button>
        </div>
      </header>

      {showPicker && (
        <div className="char-picker-grid">
          {list.map((item, idx) => {
            const rec = progress?.chars?.[item.char];
            return (
              <button
                key={item.char}
                className={`picker-cell ${idx === charIndex ? 'active' : ''} ${
                  rec?.mastered ? 'mastered' : ''
                }`}
                onClick={() => handleSelectChar(idx)}
              >
                <span className="picker-char">{item.char}</span>
                <span className="picker-sub">
                  {rec ? `${rec.bestScore}%` : item.romaji}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className={`feedback-bar ${feedback.type}`}>
        <div className="group">
          <span>
            <strong className="jp-inline">
              {currentChar.char} ({currentChar.romaji})
              {currentChar.meaning ? ` - ${currentChar.meaning}` : ''}
            </strong>{' '}
            | Progres: {strokeProgress.done}/{strokeProgress.total} goresan | {feedback.text}
          </span>
          {savedRecord && (
            <span className={savedRecord.mastered ? 'mastery-pill ok' : 'mastery-pill'}>
              Rekor: {savedRecord.bestScore}% {savedRecord.mastered ? '(Dikuasai)' : ''}
            </span>
          )}
        </div>

        {charResult && (
          <div className="group">
            <button className="btn seal" onClick={handleDownloadCard}>
              Unduh Kartu Kaligrafi (PNG)
            </button>
            <button className="btn" onClick={handleClear}>
              Ulangi {charResult.char}
            </button>
            <button className="btn active" onClick={handleNext}>
              Huruf Berikutnya
            </button>
          </div>
        )}
      </div>

      {charResult && <SupportBanner variant="compact" />}

      <section className="stage-wrapper">
        <AirWritingCanvas
          charData={currentChar}
          drawMode={drawMode}
          handedness={handedness}
          practiceMode={practiceMode}
          showGuide={showGuide}
          showNumbers={showNumbers}
          resetSignal={resetSignal}
          undoSignal={undoSignal}
          onStatusChange={setStatus}
          onProgressChange={(done, total) => setStrokeProgress({ done, total })}
          onFeedback={setFeedback}
          onCharComplete={handleCharComplete}
        />
      </section>
    </main>
  );
}

