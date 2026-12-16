import { useEffect, useRef, useState } from 'react';
import { SPEAKING_PHRASES } from '../data/speakingPhrases';
import SupportBanner from './SupportBanner';
import {
  estimatePitchHz,
  evaluateSpeechAlternatives,
  speakReference,
} from '../utils/speechEvaluator';
import { countMasteredPhrases } from '../utils/progressStore';
import { downloadSpeakingCard } from '../utils/shareCardGenerator';

const SpeechRecognitionAPI =
  typeof window !== 'undefined'
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;

const CATEGORIES = ['Semua', 'Sapaan', 'Sehari-hari', 'Perjalanan'];

export default function SpeakingStudio({ progress, onPhraseCompleted }) {
  const [langKey, setLangKey] = useState('en');
  const [category, setCategory] = useState('Semua');
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const [statusMsg, setStatusMsg] = useState(
    'Siap berlatih. Klik "Mulai Bicara" lalu ucapkan kalimat target.'
  );
  const [liveTranscript, setLiveTranscript] = useState('');
  const [evaluation, setEvaluation] = useState(null);
  const [livePitch, setLivePitch] = useState(null);

  const canvasRef = useRef(null);
  const recognitionRef = useRef(null);
  const micStreamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const animFrameRef = useRef(null);
  const pitchHistoryRef = useRef([]);
  const latestAlternativesRef = useRef([]);
  const evaluatedRef = useRef(false);

  const allPhrases = SPEAKING_PHRASES[langKey];
  const phrases =
    category === 'Semua'
      ? allPhrases
      : allPhrases.filter((p) => p.category === category);
  const currentPhrase = phrases[phraseIdx] || phrases[0];
  const savedRecord = progress?.phrases?.[currentPhrase.id];
  const isSpeechSupported = Boolean(SpeechRecognitionAPI);

  const enMastered = progress ? countMasteredPhrases(progress, SPEAKING_PHRASES.en) : 0;
  const jaMastered = progress ? countMasteredPhrases(progress, SPEAKING_PHRASES.ja) : 0;

  const stopAudioVisualizer = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLivePitch(null);
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Abaikan jika sudah berhenti
      }
      recognitionRef.current = null;
    }
    stopAudioVisualizer();
    setIsListening(false);
  };

  useEffect(() => {
    return () => {
      stopListening();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || isListening) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#d8cebc';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();

    ctx.fillStyle = '#78716c';
    ctx.font = '13px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      'Gelombang suara & kurva intonasi akan tampil di sini saat mikrofon aktif',
      canvas.width / 2,
      canvas.height / 2 - 12
    );
  }, [isListening, langKey, category, phraseIdx]);

  const startAudioVisualizer = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      micStreamRef.current = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      const byteData = new Uint8Array(analyser.fftSize);
      const floatData = new Float32Array(analyser.fftSize);
      pitchHistoryRef.current = [];
      let lastPitchUpdate = 0;

      const draw = () => {
        const canvas = canvasRef.current;
        if (!canvas || !audioCtxRef.current) return;

        const ctx = canvas.getContext('2d');
        const { width, height } = canvas;
        const halfW = Math.floor(width / 2);

        analyser.getByteTimeDomainData(byteData);
        analyser.getFloatTimeDomainData(floatData);
        ctx.clearRect(0, 0, width, height);

        ctx.strokeStyle = '#d8cebc';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(halfW, 10);
        ctx.lineTo(halfW, height - 10);
        ctx.stroke();

        ctx.fillStyle = '#78716c';
        ctx.font = '11px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('GELOMBANG SUARA', 12, 18);
        ctx.fillText('JEJAK INTONASI (HZ)', halfW + 12, 18);

        ctx.strokeStyle = '#1c1917';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const sliceW = (halfW - 20) / byteData.length;
        for (let i = 0; i < byteData.length; i++) {
          const v = byteData[i] / 128.0;
          const y = (v * height) / 2;
          const x = 10 + i * sliceW;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        const hz = estimatePitchHz(floatData, audioCtx.sampleRate);
        pitchHistoryRef.current.push(hz);
        if (pitchHistoryRef.current.length > 90) pitchHistoryRef.current.shift();

        const now = performance.now();
        if (now - lastPitchUpdate > 160) {
          lastPitchUpdate = now;
          setLivePitch(hz);
        }

        ctx.strokeStyle = '#b91c1c';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        let drawingSegment = false;
        const stepX = (halfW - 24) / 90;

        pitchHistoryRef.current.forEach((val, idx) => {
          if (val === null) {
            drawingSegment = false;
            return;
          }
          const clamped = Math.max(80, Math.min(400, val));
          const norm = (clamped - 80) / (400 - 80);
          const x = halfW + 12 + idx * stepX;
          const y = height - 18 - norm * (height - 44);

          if (!drawingSegment) {
            ctx.moveTo(x, y);
            drawingSegment = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        ctx.stroke();

        animFrameRef.current = requestAnimationFrame(draw);
      };

      animFrameRef.current = requestAnimationFrame(draw);
    } catch {
      // Visualisasi opsional
    }
  };

  const finalizeSpeech = (alts) => {
    if (evaluatedRef.current) return;
    evaluatedRef.current = true;
    const res = evaluateSpeechAlternatives(alts, currentPhrase, langKey);
    setEvaluation(res);
    onPhraseCompleted?.(currentPhrase.id, res.score);
    setStatusMsg(
      res.passed
        ? `Bagus! Pelafalanmu cocok ${res.score}%.`
        : `Skor ${res.score}%. Coba dengarkan audio contoh lalu ulangi bagian merah.`
    );
  };

  const startListening = async () => {
    if (!isSpeechSupported) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    setEvaluation(null);
    setLiveTranscript('');
    latestAlternativesRef.current = [];
    evaluatedRef.current = false;
    setStatusMsg(`Mendengarkan (${currentPhrase.lang})... Silakan ucapkan kalimatnya.`);
    setIsListening(true);

    await startAudioVisualizer();

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = currentPhrase.lang;
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 3;

    recognition.onresult = (event) => {
      const lastIdx = event.results.length - 1;
      const resultItem = event.results[lastIdx];

      const alts = [];
      for (let i = 0; i < resultItem.length; i++) {
        alts.push(resultItem[i].transcript);
      }

      latestAlternativesRef.current = alts;
      setLiveTranscript(alts[0] || '');

      if (resultItem.isFinal) {
        finalizeSpeech(alts);
      }
    };

    recognition.onerror = (event) => {
      const errorMap = {
        'no-speech': 'Suara tidak terdeteksi. Coba dekatkan suara ke mikrofon laptop.',
        'not-allowed': 'Izin mikrofon ditolak browser. Aktifkan izin mikrofon di bilah alamat.',
        'audio-capture': 'Mikrofon tidak ditemukan atau sedang dipakai aplikasi lain.',
        network: 'Web Speech API membutuhkan koneksi internet aktif pada Chrome/Edge.',
      };
      setStatusMsg(errorMap[event.error] || `Kendala mikrofon: ${event.error}`);
    };

    recognition.onend = () => {
      if (!evaluatedRef.current && latestAlternativesRef.current.length > 0) {
        finalizeSpeech(latestAlternativesRef.current);
      }
      stopAudioVisualizer();
      recognitionRef.current = null;
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (err) {
      setStatusMsg(`Gagal memulai mikrofon: ${err.message}`);
      stopListening();
    }
  };

  const resetSelection = (nextLang, nextCat, nextIdx) => {
    stopListening();
    setLangKey(nextLang);
    setCategory(nextCat);
    setPhraseIdx(nextIdx);
    setLiveTranscript('');
    setEvaluation(null);
    setStatusMsg('Siap berlatih. Klik "Mulai Bicara" lalu ucapkan kalimat target.');
  };

  const handleDownloadCard = () => {
    if (!evaluation) return;
    downloadSpeakingCard({
      phrase: currentPhrase,
      langKey,
      score: evaluation.score,
      streak: progress?.streak || 0,
    });
  };

  return (
    <section className="speaking-shell">
      {!isSpeechSupported && (
        <div className="feedback-bar error">
          <span>
            Browser ini belum mendukung Web Speech API. Buka situs ini di{' '}
            <strong>Google Chrome</strong> atau <strong>Microsoft Edge</strong>.
          </span>
        </div>
      )}

      <div className="toolbar">
        <div className="group">
          <button
            className={langKey === 'en' ? 'btn active' : 'btn'}
            onClick={() => resetSelection('en', category, 0)}
          >
            Inggris ({enMastered}/{SPEAKING_PHRASES.en.length})
          </button>
          <button
            className={langKey === 'ja' ? 'btn active' : 'btn'}
            onClick={() => resetSelection('ja', category, 0)}
          >
            Jepang ({jaMastered}/{SPEAKING_PHRASES.ja.length})
          </button>
        </div>

        <div className="group">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              className={category === cat ? 'btn active' : 'btn'}
              onClick={() => resetSelection(langKey, cat, 0)}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="group">
          <button
            className="btn"
            onClick={() =>
              resetSelection(langKey, category, (phraseIdx - 1 + phrases.length) % phrases.length)
            }
          >
            Sebelumnya
          </button>
          <span className="badge">
            {phraseIdx + 1} / {phrases.length}
          </span>
          <button
            className="btn"
            onClick={() => resetSelection(langKey, category, (phraseIdx + 1) % phrases.length)}
          >
            Berikutnya
          </button>
        </div>
      </div>

      <div className="phrase-card">
        <div className="phrase-header">
          <div className="group">
            <span className="badge">
              {currentPhrase.category} | {langKey === 'en' ? 'en-US' : 'ja-JP'}
            </span>
            {savedRecord && (
              <span className={savedRecord.mastered ? 'mastery-pill ok' : 'mastery-pill'}>
                Rekor: {savedRecord.bestScore}% {savedRecord.mastered ? '(Dikuasai)' : ''}
              </span>
            )}
          </div>
          <div className="group">
            <button
              className="btn"
              onClick={() => speakReference(currentPhrase.text, currentPhrase.lang, 1.0)}
            >
              Dengar Normal (1.0x)
            </button>
            <button
              className="btn"
              onClick={() => speakReference(currentPhrase.text, currentPhrase.lang, 0.72)}
            >
              Dengar Pelan (0.7x)
            </button>
          </div>
        </div>

        <p className={langKey === 'ja' ? 'target-text jp-serif' : 'target-text'}>
          {currentPhrase.text}
        </p>
        {currentPhrase.romaji && <p className="romaji-text">{currentPhrase.romaji}</p>}
        <p className="meaning-text">Arti: {currentPhrase.meaning}</p>
        <p className="tip-text">Tips pelafalan: {currentPhrase.tip}</p>

        <div className="mic-controls">
          <button
            className={isListening ? 'btn danger mic-btn' : 'btn seal mic-btn'}
            disabled={!isSpeechSupported}
            onClick={isListening ? stopListening : startListening}
          >
            {isListening ? 'Berhenti Mendengarkan' : 'Mulai Bicara (Mikrofon)'}
          </button>

          {evaluation?.passed && (
            <>
              <button className="btn" onClick={handleDownloadCard}>
                Unduh Kartu Skor (PNG)
              </button>
              <button
                className="btn active"
                onClick={() => resetSelection(langKey, category, (phraseIdx + 1) % phrases.length)}
              >
                Lanjut Frasa Berikutnya
              </button>
            </>
          )}

          <span className="badge">
            Nada Terdeteksi: {livePitch ? `${livePitch} Hz` : '-'}
          </span>
        </div>
      </div>

      {evaluation?.passed && <SupportBanner variant="compact" />}

      <div className="visualizer-box">
        <canvas ref={canvasRef} width={880} height={140} className="wave-canvas" />
      </div>

      <div
        className={`feedback-bar ${
          evaluation ? (evaluation.passed ? 'success' : 'error') : ''
        }`}
      >
        <span>{statusMsg}</span>
        {evaluation && <strong>Skor: {evaluation.score}%</strong>}
      </div>

      <div className="result-panel">
        <div className="result-row">
          <span className="result-label">Terdengar oleh Mikrofon:</span>
          <span className="heard-text">{liveTranscript || '(belum ada suara terekam)'}</span>
        </div>

        {evaluation && (
          <div className="result-row">
            <span className="result-label">Sorotan Kecocokan:</span>
            <div className="token-list">
              {evaluation.tokens.map((tok, idx) => (
                <span
                  key={`${tok.label}-${idx}`}
                  className={tok.matched ? 'token-pill ok' : 'token-pill miss'}
                >
                  {tok.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
