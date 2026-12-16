import { useEffect, useRef, useState } from 'react';
import CHAR_BANK from '../data/japaneseChars.json';
import AirWritingCanvas from './AirWritingCanvas';
import SupportBanner from './SupportBanner';
import {
  evaluateSpeechAlternatives,
  speakReference,
} from '../utils/speechEvaluator';
import { downloadWritingCard } from '../utils/shareCardGenerator';

const SpeechRecognitionAPI =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

const ITEMS = CHAR_BANK.kanjiN5;

export default function SpeakAndWriteChallenge({
  handedness = 'right',
  onHandednessChange,
  progress,
  onChallengeCompleted,
}) {
  const [itemIdx, setItemIdx] = useState(0);
  const [phase, setPhase] = useState('speak');
  const [showReadingHint, setShowReadingHint] = useState(true);

  const [isListening, setIsListening] = useState(false);
  const [spokenText, setSpokenText] = useState('');
  const [speakScore, setSpeakScore] = useState(null);
  const [speakMsg, setSpeakMsg] = useState(
    'Ucapkan kata bahasa Jepang dari arti di atas lewat mikrofon.'
  );

  const [camStatus, setCamStatus] = useState('Menyiapkan kamera...');
  const [drawMode, setDrawMode] = useState('point');
  const [writeProgress, setWriteProgress] = useState({ done: 0, total: 1 });
  const [writeFeedback, setWriteFeedback] = useState({
    type: 'info',
    text: 'Arahkan tangan ke kotak zona di samping, lalu tulis Kanji di kertas.',
  });
  const [writeScore, setWriteScore] = useState(null);
  const [drawnStrokes, setDrawnStrokes] = useState([]);
  const [resetSignal, setResetSignal] = useState(0);

  const recognitionRef = useRef(null);
  const transitionTimerRef = useRef(null);

  const currentItem = ITEMS[itemIdx];
  const savedChallenge = progress?.challenges?.[currentItem.char];
  const isSpeechSupported = Boolean(SpeechRecognitionAPI);

  const cleanupSpeech = () => {
    if (transitionTimerRef.current) {
      clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Abaikan
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  };

  useEffect(() => {
    return () => cleanupSpeech();
  }, []);

  const startItem = (nextIdx) => {
    cleanupSpeech();
    setItemIdx(nextIdx);
    setPhase('speak');
    setSpokenText('');
    setSpeakScore(null);
    setWriteScore(null);
    setDrawnStrokes([]);
    setSpeakMsg('Ucapkan kata bahasa Jepang dari arti di atas lewat mikrofon.');
  };

  const startSpeaking = () => {
    if (!isSpeechSupported) return;
    cleanupSpeech();

    setSpokenText('');
    setSpeakScore(null);
    setIsListening(true);
    setSpeakMsg('Mendengarkan (ja-JP)... Silakan ucapkan sekarang.');

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = 'ja-JP';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 5;

    let latestAlts = [];
    let handled = false;

    const finalize = (alts) => {
      if (handled) return;
      handled = true;
      const res = evaluateSpeechAlternatives(
        alts,
        {
          text: currentItem.reading,
          acceptedVariants: currentItem.acceptedVariants,
        },
        'ja'
      );

      setSpeakScore(res.score);
      if (res.score >= 70) {
        setSpeakMsg(
          `Tepat! (${res.score}%) Membuka kertas tulis untuk Kanji ${currentItem.char}...`
        );
        transitionTimerRef.current = setTimeout(() => {
          setPhase('write');
        }, 850);
      } else {
        setSpeakMsg(`Belum tepat (${res.score}%). Coba dengar contoh lalu ulangi.`);
      }
    };

    recognition.onresult = (event) => {
      const last = event.results[event.results.length - 1];
      const alts = [];
      for (let i = 0; i < last.length; i++) {
        alts.push(last[i].transcript);
      }
      latestAlts = alts;
      setSpokenText(alts[0] || '');
      if (last.isFinal) finalize(alts);
    };

    recognition.onerror = (e) => {
      setSpeakMsg(
        `Kendala mikrofon (${e.error}). Kamu bisa coba lagi atau langsung ke tahap tulis.`
      );
      setIsListening(false);
    };

    recognition.onend = () => {
      if (!handled && latestAlts.length > 0) {
        finalize(latestAlts);
      }
      recognitionRef.current = null;
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (err) {
      setSpeakMsg(`Gagal memulai mikrofon: ${err.message}`);
      setIsListening(false);
    }
  };

  const handleWriteComplete = (result) => {
    const combined =
      speakScore !== null ? Math.round((speakScore + result.score) / 2) : result.score;
    setWriteScore(result.score);
    setDrawnStrokes(result.strokes || []);
    setPhase('done');
    onChallengeCompleted?.(currentItem.char, speakScore, result.score, combined);
  };

  const combinedScore =
    speakScore !== null && writeScore !== null
      ? Math.round((speakScore + writeScore) / 2)
      : writeScore ?? 0;

  const handleDownloadCard = () => {
    downloadWritingCard({
      char: currentItem.char,
      romaji: currentItem.romaji,
      meaning: currentItem.meaning,
      modeLabel: 'TANTANGAN UCAP & TULIS | KANJI N5',
      score: writeScore ?? 100,
      speakScore,
      combinedScore,
      strokes: drawnStrokes,
      streak: progress?.streak || 0,
    });
  };

  return (
    <section className="speaking-shell challenge-wide">
      <div className="toolbar">
        <div className="group">
          <strong>Tantangan Ucap & Tulis (Kanji N5)</strong>
          <span className="badge">
            Kata {itemIdx + 1} / {ITEMS.length}
          </span>
          {savedChallenge && (
            <span className={savedChallenge.mastered ? 'mastery-pill ok' : 'mastery-pill'}>
              Rekor: {savedChallenge.bestScore}%
            </span>
          )}
        </div>

        <div className="group">
          <span className={phase === 'speak' ? 'step-pill active' : 'step-pill'}>
            1. Ucapkan (Mik)
          </span>
          <span className={phase === 'write' ? 'step-pill active' : 'step-pill'}>
            2. Tulis di Kertas (Kamera)
          </span>
          <span className={phase === 'done' ? 'step-pill active' : 'step-pill'}>
            3. Hasil
          </span>
        </div>

        <div className="group">
          <button
            className="btn"
            onClick={() => startItem((itemIdx - 1 + ITEMS.length) % ITEMS.length)}
          >
            Sebelumnya
          </button>
          <button
            className="btn"
            onClick={() => startItem((itemIdx + 1) % ITEMS.length)}
          >
            Berikutnya
          </button>
        </div>
      </div>

      {phase === 'speak' && (
        <div className="phrase-card challenge-center">
          <span className="badge">Tahap 1: Ucapkan dalam Bahasa Jepang</span>
          <h2 className="challenge-meaning">{currentItem.meaning}</h2>

          {showReadingHint ? (
            <p className="romaji-text">
              {currentItem.reading} ({currentItem.romaji})
            </p>
          ) : (
            <p className="romaji-text">Petunjuk baca disembunyikan</p>
          )}

          <div className="group" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => setShowReadingHint((v) => !v)}>
              {showReadingHint ? 'Sembunyikan Bacaan' : 'Tampilkan Bacaan'}
            </button>
            <button
              className="btn"
              onClick={() => speakReference(currentItem.reading, 'ja-JP', 0.85)}
            >
              Dengar Contoh
            </button>
          </div>

          <div className="mic-controls" style={{ justifyContent: 'center' }}>
            <button
              className={isListening ? 'btn danger mic-btn' : 'btn seal mic-btn'}
              disabled={!isSpeechSupported}
              onClick={isListening ? cleanupSpeech : startSpeaking}
            >
              {isListening ? 'Berhenti' : 'Ucapkan Sekarang'}
            </button>
            <button
              className="btn"
              onClick={() => {
                cleanupSpeech();
                setSpeakScore(null);
                setPhase('write');
              }}
            >
              Lewati ke Tulis Kertas
            </button>
          </div>

          <div
            className={`feedback-bar ${speakScore >= 70 ? 'success' : ''}`}
            style={{ width: '100%' }}
          >
            <span>{speakMsg}</span>
            <span>
              Terdengar: <strong>{spokenText || '-'}</strong>
            </span>
          </div>
        </div>
      )}

      {phase === 'write' && (
        <div className="challenge-write-wrap">
          <div className="toolbar">
            <div className="group">
              <strong>
                Tahap 2: Tulis Kanji "{currentItem.meaning}" ({currentItem.char} -{' '}
                {currentItem.romaji})
              </strong>
              <span className="badge">{camStatus}</span>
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
                className="btn danger"
                onClick={() => setResetSignal((n) => n + 1)}
              >
                Ulang Goresan
              </button>
            </div>
          </div>

          <div className={`feedback-bar ${writeFeedback.type}`}>
            <span>
              Progres: {writeProgress.done}/{writeProgress.total} goresan |{' '}
              {writeFeedback.text}
            </span>
          </div>

          <div className="stage-wrapper">
            <AirWritingCanvas
              charData={currentItem}
              drawMode={drawMode}
              handedness={handedness}
              practiceMode="guided"
              showGuide={true}
              showNumbers={true}
              resetSignal={resetSignal}
              onStatusChange={setCamStatus}
              onProgressChange={(done, total) => setWriteProgress({ done, total })}
              onFeedback={setWriteFeedback}
              onCharComplete={handleWriteComplete}
            />
          </div>
        </div>
      )}

      {phase === 'done' && (
        <>
          <div className="phrase-card challenge-center">
            <span className="badge">Tantangan Selesai</span>
            <div className="done-kanji jp-serif">{currentItem.char}</div>
            <p className="target-text">
              {currentItem.meaning} ({currentItem.reading} / {currentItem.romaji})
            </p>

            <div className="score-summary">
              <div className="score-box">
                <span className="result-label">Skor Bicara</span>
                <strong>{speakScore !== null ? `${speakScore}%` : 'Dilewati'}</strong>
              </div>
              <div className="score-box">
                <span className="result-label">Skor Tulis Kertas</span>
                <strong>{writeScore}%</strong>
              </div>
              <div className="score-box highlight">
                <span className="result-label">Skor Gabungan</span>
                <strong>{combinedScore}%</strong>
              </div>
            </div>

            <div className="group" style={{ justifyContent: 'center', marginTop: 8 }}>
              <button className="btn seal" onClick={handleDownloadCard}>
                Unduh Kartu Hasil (PNG)
              </button>
              <button className="btn" onClick={() => startItem(itemIdx)}>
                Ulangi Kata Ini
              </button>
              <button
                className="btn active"
                onClick={() => startItem((itemIdx + 1) % ITEMS.length)}
              >
                Lanjut Kata Berikutnya
              </button>
            </div>
          </div>

          <SupportBanner variant="compact" />
        </>
      )}
    </section>
  );
}

