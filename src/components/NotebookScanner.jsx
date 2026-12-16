import { useEffect, useRef, useState } from 'react';
import CHAR_BANK from '../data/japaneseChars.json';
import SupportBanner from './SupportBanner';
import { evaluateNotebookCrop } from '../utils/notebookEvaluator';
import { countMasteredChars } from '../utils/progressStore';

const CATEGORIES = [
  { key: 'hiragana', label: 'Hiragana' },
  { key: 'katakana', label: 'Katakana' },
  { key: 'kanjiN5', label: 'Kanji N5' },
];

export default function NotebookScanner({ progress, onCharEvaluated }) {
  const [categoryKey, setCategoryKey] = useState('hiragana');
  const [charIndex, setCharIndex] = useState(0);
  const [showPicker, setShowPicker] = useState(false);

  const [sourceUrl, setSourceUrl] = useState(null);
  const [loadedImage, setLoadedImage] = useState(null);
  const [crop, setCrop] = useState({ cx: 0.5, cy: 0.5, sizeFrac: 0.48 });
  const [sensitivity, setSensitivity] = useState(18);

  const [isCamOpen, setIsCamOpen] = useState(false);
  const [camError, setCamError] = useState('');

  const [result, setResult] = useState(null);
  const [savedToast, setSavedToast] = useState('');

  const fileInputRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const videoRef = useRef(null);
  const camStreamRef = useRef(null);
  const draggingRef = useRef(false);

  const list = CHAR_BANK[categoryKey];
  const currentChar = list[charIndex] || list[0];
  const savedRecord = progress?.chars?.[currentChar.char];

  const stopWebcam = () => {
    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    }
    setIsCamOpen(false);
  };

  useEffect(() => {
    return () => {
      stopWebcam();
      if (sourceUrl && sourceUrl.startsWith('blob:')) {
        URL.revokeObjectURL(sourceUrl);
      }
    };
  }, [sourceUrl]);

  // Muat gambar saat sourceUrl berubah
  useEffect(() => {
    if (!sourceUrl) {
      setLoadedImage(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      setLoadedImage(img);
      setCrop({ cx: 0.5, cy: 0.5, sizeFrac: 0.48 });
      setSavedToast('');
    };
    img.src = sourceUrl;
  }, [sourceUrl]);

  // Hitung kotak crop dalam piksel gambar asli
  const getCropRectPx = (img, cropState) => {
    const minSide = Math.min(img.naturalWidth, img.naturalHeight);
    const side = Math.max(40, minSide * cropState.sizeFrac);
    const half = side / 2;
    const cxPx = Math.max(half, Math.min(img.naturalWidth - half, cropState.cx * img.naturalWidth));
    const cyPx = Math.max(half, Math.min(img.naturalHeight - half, cropState.cy * img.naturalHeight));

    return {
      sx: Math.round(cxPx - half),
      sy: Math.round(cyPx - half),
      sw: Math.round(side),
      sh: Math.round(side),
    };
  };

  // Gambar pratinjau foto + kotak crop geser + evaluasi otomatis
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !loadedImage) return;

    const maxW = 540;
    const scale = Math.min(1, maxW / loadedImage.naturalWidth);
    const dispW = Math.round(loadedImage.naturalWidth * scale);
    const dispH = Math.round(loadedImage.naturalHeight * scale);

    canvas.width = dispW;
    canvas.height = dispH;
    const ctx = canvas.getContext('2d');

    ctx.drawImage(loadedImage, 0, 0, dispW, dispH);

    const rect = getCropRectPx(loadedImage, crop);
    const rx = rect.sx * scale;
    const ry = rect.sy * scale;
    const rw = rect.sw * scale;
    const rh = rect.sh * scale;

    // Redupkan area di luar kotak fokus huruf
    ctx.save();
    ctx.fillStyle = 'rgba(24, 24, 27, 0.48)';
    ctx.beginPath();
    ctx.rect(0, 0, dispW, dispH);
    ctx.rect(rx, ry, rw, rh);
    ctx.fill('evenodd');

    // Garis kotak crop vermilion
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(rx, ry, rw, rh);

    // Garis bantu silang tengah
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(rx + rw / 2, ry);
    ctx.lineTo(rx + rw / 2, ry + rh);
    ctx.moveTo(rx, ry + rh / 2);
    ctx.lineTo(rx + rw, ry + rh / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Evaluasi otomatis terhadap huruf target
    const evalRes = evaluateNotebookCrop(loadedImage, rect, currentChar, sensitivity);
    setResult(evalRes);
    setSavedToast('');
  }, [loadedImage, crop, currentChar, sensitivity]);

  const updateCropFromPointer = (clientX, clientY) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const bounds = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
    const ny = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    setCrop((prev) => ({ ...prev, cx: nx, cy: ny }));
  };

  const handlePointerDown = (e) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateCropFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return;
    updateCropFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopWebcam();
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    e.target.value = '';
  };

  const openWebcam = async () => {
    setCamError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      camStreamRef.current = stream;
      setIsCamOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      setCamError(`Tidak dapat membuka webcam: ${err.message}`);
    }
  };

  const captureFromWebcam = () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = video.videoWidth || 1280;
    snapCanvas.height = video.videoHeight || 720;
    const ctx = snapCanvas.getContext('2d');
    // Tidak di-mirror agar tulisan kertas asli tidak terbalik
    ctx.drawImage(video, 0, 0, snapCanvas.width, snapCanvas.height);
    const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.92);
    stopWebcam();
    setSourceUrl(dataUrl);
  };

  const handleSaveScore = () => {
    if (!result?.ok) return;
    onCharEvaluated?.(currentChar.char, result.score);
    setSavedToast(`Skor ${result.score}% untuk ${currentChar.char} tersimpan ke progres lokal!`);
  };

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
                onClick={() => {
                  setCategoryKey(cat.key);
                  setCharIndex(0);
                }}
              >
                {cat.label} ({mastered}/{catList.length})
              </button>
            );
          })}
        </div>

        <div className="group">
          <button
            className="btn"
            onClick={() => setCharIndex((p) => (p - 1 + list.length) % list.length)}
          >
            Sebelumnya
          </button>
          <button
            className={showPicker ? 'btn active' : 'btn'}
            onClick={() => setShowPicker((v) => !v)}
          >
            Huruf Target: {currentChar.char} ({currentChar.romaji})
          </button>
          <button
            className="btn"
            onClick={() => setCharIndex((p) => (p + 1) % list.length)}
          >
            Berikutnya
          </button>
          {savedRecord && (
            <span className={savedRecord.mastered ? 'mastery-pill ok' : 'mastery-pill'}>
              Rekor: {savedRecord.bestScore}%
            </span>
          )}
        </div>

        <div className="group">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <button className="btn seal" onClick={() => fileInputRef.current?.click()}>
            Unggah Foto Buku
          </button>
          <button
            className={isCamOpen ? 'btn danger' : 'btn'}
            onClick={isCamOpen ? stopWebcam : openWebcam}
          >
            {isCamOpen ? 'Tutup Webcam' : 'Jepret via Webcam'}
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
                onClick={() => {
                  setCharIndex(idx);
                  setShowPicker(false);
                }}
              >
                <span className="picker-char">{item.char}</span>
                <span className="picker-sub">{rec ? `${rec.bestScore}%` : item.romaji}</span>
              </button>
            );
          })}
        </div>
      )}

      {camError && <div className="feedback-bar error">{camError}</div>}

      {isCamOpen && (
        <div className="phrase-card notebook-cam-box">
          <div className="panel-head">
            <strong>Arahkan halaman buku catatan ke webcam (tidak dicerminkan)</strong>
            <button className="btn seal" onClick={captureFromWebcam}>
              Jepret Foto Sekarang
            </button>
          </div>
          <video ref={videoRef} className="notebook-video" playsInline muted />
        </div>
      )}

      <div className="notebook-grid">
        <div className="paper-card">
          <div className="panel-head">
            <strong>1. Bidik 1 Huruf di Foto Buku</strong>
            <span className="badge">Geser kotak merah di atas foto</span>
          </div>

          {loadedImage ? (
            <>
              <div className="crop-stage">
                <canvas
                  ref={previewCanvasRef}
                  className="crop-canvas"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
              </div>

              <div className="slider-grid">
                <label className="slider-row">
                  <span>Ukuran Kotak Bidik ({Math.round(crop.sizeFrac * 100)}%)</span>
                  <input
                    type="range"
                    min="0.16"
                    max="0.95"
                    step="0.02"
                    value={crop.sizeFrac}
                    onChange={(e) =>
                      setCrop((prev) => ({ ...prev, sizeFrac: Number(e.target.value) }))
                    }
                  />
                </label>

                <label className="slider-row">
                  <span>Kepekaan Tinta ({sensitivity}) - kecilkan untuk pensil tipis</span>
                  <input
                    type="range"
                    min="8"
                    max="34"
                    step="1"
                    value={sensitivity}
                    onChange={(e) => setSensitivity(Number(e.target.value))}
                  />
                </label>
              </div>
            </>
          ) : (
            <div className="empty-dropzone">
              <div className="empty-char jp-serif">{currentChar.char}</div>
              <p>
                Tulis huruf <strong>{currentChar.char}</strong> ({currentChar.romaji}) berulang di
                buku tulismu, lalu klik <strong>Unggah Foto Buku</strong> atau{' '}
                <strong>Jepret via Webcam</strong> untuk menilai proporsi dan kerapiannya secara
                lokal.
              </p>
              <div className="group" style={{ justifyContent: 'center' }}>
                <button className="btn seal" onClick={() => fileInputRef.current?.click()}>
                  Pilih Foto Buku Catatan
                </button>
                <button className="btn" onClick={openWebcam}>
                  Buka Webcam Laptop
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="paper-card">
          <div className="panel-head">
            <strong>2. Hasil Koreksi & Komentar</strong>
            {result?.ok && (
              <span className={result.passed ? 'mastery-pill ok' : 'mastery-pill'}>
                Skor: {result.score}%
              </span>
            )}
          </div>

          {!loadedImage && (
            <div className="notebook-guide-box">
              <p className="tip-text">
                <strong>Tips foto terbaik:</strong> Gunakan pencahayaan ruangan yang terang, foto
                tegak lurus dari atas kertas, lalu geser kotak merah agar membidik tepat satu huruf.
              </p>
              <div className="legend-list">
                <span className="legend-item">
                  <i className="dot green" /> Hijau: goresan pas jalur standar
                </span>
                <span className="legend-item">
                  <i className="dot red" /> Merah: goresan melebar/meleset
                </span>
                <span className="legend-item">
                  <i className="dot blue" /> Biru: bagian standar yang belum terisi
                </span>
              </div>
            </div>
          )}

          {loadedImage && result && !result.ok && (
            <div className="feedback-bar error">{result.error}</div>
          )}

          {loadedImage && result?.ok && (
            <div className="eval-result-body">
              <div className="overlay-wrap">
                <img
                  src={result.overlayUrl}
                  alt={`Overlay koreksi huruf ${currentChar.char}`}
                  className="overlay-img"
                />
                <div className="eval-metrics">
                  <div className="score-box highlight">
                    <span className="result-label">Skor Total</span>
                    <strong>{result.score}%</strong>
                  </div>
                  <div className="score-box">
                    <span className="result-label">Ketepatan Jalur</span>
                    <strong>{result.precisionPct}%</strong>
                  </div>
                  <div className="score-box">
                    <span className="result-label">Kelengkapan Bentuk</span>
                    <strong>{result.coveragePct}%</strong>
                  </div>
                </div>
              </div>

              <div className="legend-list">
                <span className="legend-item">
                  <i className="dot green" /> Pas jalur
                </span>
                <span className="legend-item">
                  <i className="dot red" /> Melebar/meleset
                </span>
                <span className="legend-item">
                  <i className="dot blue" /> Belum terisi
                </span>
              </div>

              <div className="comment-box">
                <span className="result-label">Komentar Evaluasi</span>
                <ul className="comment-list">
                  {result.comments.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>

              <div className="group">
                <button className="btn active" onClick={handleSaveScore}>
                  Simpan Skor ke Progres ({currentChar.char})
                </button>
                <button
                  className="btn"
                  onClick={() => setCharIndex((p) => (p + 1) % list.length)}
                >
                  Lanjut Huruf Berikutnya
                </button>
              </div>

              {savedToast && <div className="feedback-bar success">{savedToast}</div>}
            </div>
          )}
        </div>
      </div>

      {result?.ok && result.passed && <SupportBanner variant="compact" />}
    </main>
  );
}
