import { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { OneEuroFilter } from '../utils/oneEuroFilter';
import {
  advanceCheckpointHits,
  evaluateStroke,
  getGuideBox,
  getStrokeCheckpoints,
  sampleSvgPath,
} from '../utils/strokeEvaluator';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const PAPER_SIZE = 720;

const PINCH_START_RATIO = 0.28;
const PINCH_END_RATIO = 0.44;
// Saat cubitan mulai dibuka melewati rasio ini, hentikan penambahan tinta agar tidak ada ekor/sentakan
const PINCH_FREEZE_INK_RATIO = 0.35;

const RELEASE_DEBOUNCE_MS = 160;
const POST_STROKE_COOLDOWN_MS = 380;
const MAX_DROPPED_FRAMES = 6;

function distance2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isOneFingerWriting(lm) {
  const wrist = lm[0];
  const indexExtended = distance2D(wrist, lm[8]) > distance2D(wrist, lm[6]) * 1.15;
  const middleExtended = distance2D(wrist, lm[12]) > distance2D(wrist, lm[10]) * 1.15;
  return indexExtended && !middleExtended;
}

function getTrackingZone(videoW, videoH, handedness) {
  const sidePx = Math.min(videoH * 0.78, videoW * 0.56);
  const normW = sidePx / videoW;
  const normH = sidePx / videoH;
  const yMin = Math.max(0.05, Math.min((1 - normH) / 2 + 0.03, 1 - normH - 0.04));
  const marginX = 0.04;
  const xMin = handedness === 'left' ? marginX : 1 - marginX - normW;

  return {
    xMin,
    yMin,
    width: normW,
    height: normH,
  };
}

// Render kurva kuas kuadratik berkesinambungan agar halus tanpa sudut patah
function renderStrokePoints(ctx, points, color = '#1c1917', taper = true) {
  if (points.length < 2) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;

  const total = points.length;
  for (let i = 1; i < total; i++) {
    const prev = points[i - 1];
    const curr = points[i];

    const startPt =
      i === 1
        ? points[0]
        : {
            x: (points[i - 2].x + prev.x) / 2,
            y: (points[i - 2].y + prev.y) / 2,
          };
    const endPt =
      i === total - 1
        ? curr
        : {
            x: (prev.x + curr.x) / 2,
            y: (prev.y + curr.y) / 2,
          };

    let taperFactor = 1;
    if (taper && total > 6) {
      if (i < 3) taperFactor = 0.72 + (i / 3) * 0.28;
      else if (i > total - 6) taperFactor = Math.max(0.35, (total - i) / 6);
    }

    ctx.beginPath();
    ctx.lineWidth = curr.width * taperFactor;
    ctx.moveTo(startPt.x, startPt.y);
    ctx.quadraticCurveTo(prev.x, prev.y, endPt.x, endPt.y);
    ctx.stroke();
  }
  ctx.restore();
}

export default function AirWritingCanvas({
  charData,
  drawMode = 'point',
  handedness = 'right',
  practiceMode = 'guided',
  showGuide = true,
  showNumbers = true,
  resetSignal = 0,
  undoSignal = 0,
  onStatusChange,
  onProgressChange,
  onFeedback,
  onCharComplete,
}) {
  const videoRef = useRef(null);
  const camMonitorRef = useRef(null);
  const camOverlayRef = useRef(null);
  const paperCanvasRef = useRef(null);

  const bgCacheRef = useRef(null);
  const inkLayerCacheRef = useRef(null);
  const cachedPathsRef = useRef([]);

  const strokesRef = useRef([]);
  const activeStrokeRef = useRef(null);
  const rejectedStrokeRef = useRef(null);
  const strokeScoresRef = useRef([]);
  const completedCountRef = useRef(0);
  const liveCheckpointHitsRef = useRef(0);

  const isPinchingRef = useRef(false);
  const isSpaceHeldRef = useRef(false);
  const releaseStartMsRef = useRef(null);
  const cooldownUntilMsRef = useRef(0);
  const missingFramesRef = useRef(0);

  // One-Euro Filter ditala lebih stabil untuk meredam getaran jari saat mencubit
  const filterXRef = useRef(new OneEuroFilter(0.75, 0.85, 1.0));
  const filterYRef = useRef(new OneEuroFilter(0.75, 0.85, 1.0));

  const [debugInfo, setDebugInfo] = useState({
    fps: 0,
    pinchRatio: 0,
    drawing: false,
    zoneState: 'idle',
    cpHits: 0,
    cpTotal: 0,
  });

  const charRef = useRef(charData);
  const drawModeRef = useRef(drawMode);
  const handednessRef = useRef(handedness);
  const practiceModeRef = useRef(practiceMode);
  const showGuideRef = useRef(showGuide);
  const showNumbersRef = useRef(showNumbers);
  const callbacksRef = useRef({
    onStatusChange,
    onProgressChange,
    onFeedback,
    onCharComplete,
  });

  useEffect(() => {
    charRef.current = charData;
    drawModeRef.current = drawMode;
    handednessRef.current = handedness;
    practiceModeRef.current = practiceMode;
    showGuideRef.current = showGuide;
    showNumbersRef.current = showNumbers;
    callbacksRef.current = {
      onStatusChange,
      onProgressChange,
      onFeedback,
      onCharComplete,
    };
  });

  const rebuildInkLayer = () => {
    const layer = inkLayerCacheRef.current;
    if (!layer) return;
    const ctx = layer.getContext('2d');
    ctx.clearRect(0, 0, PAPER_SIZE, PAPER_SIZE);
    for (const stroke of strokesRef.current) {
      renderStrokePoints(ctx, stroke, '#1c1917', true);
    }
  };

  useEffect(() => {
    cachedPathsRef.current = charData.strokes.map((s) => new Path2D(s.d));
  }, [charData]);

  useEffect(() => {
    activeStrokeRef.current = null;
    isPinchingRef.current = false;
    releaseStartMsRef.current = null;
    liveCheckpointHitsRef.current = 0;
    filterXRef.current.reset();
    filterYRef.current.reset();
  }, [handedness, drawMode]);

  const resetStrokes = (target) => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    rejectedStrokeRef.current = null;
    strokeScoresRef.current = [];
    completedCountRef.current = 0;
    liveCheckpointHitsRef.current = 0;
    releaseStartMsRef.current = null;
    cooldownUntilMsRef.current = 0;
    filterXRef.current.reset();
    filterYRef.current.reset();
    rebuildInkLayer();

    callbacksRef.current.onProgressChange?.(0, target.strokes.length);
    callbacksRef.current.onFeedback?.({
      type: 'info',
      text:
        practiceModeRef.current === 'free'
          ? 'Mode bebas aktif: tulis di kertas menggunakan zona tangan di samping.'
          : 'Arahkan tangan ke kotak zona di samping, lalu ikuti lingkaran merah berurutan dari angka 1.',
    });
  };

  useEffect(() => {
    charRef.current = charData;
    practiceModeRef.current = practiceMode;
    resetStrokes(charData);
  }, [charData, practiceMode, resetSignal]);

  useEffect(() => {
    if (undoSignal === 0) return;
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    strokeScoresRef.current.pop();
    const nextCount = strokesRef.current.length;
    completedCountRef.current = nextCount;
    liveCheckpointHitsRef.current = 0;
    rebuildInkLayer();
    callbacksRef.current.onProgressChange?.(nextCount, charRef.current.strokes.length);
    callbacksRef.current.onFeedback?.({
      type: 'info',
      text: `Goresan dibatalkan. Lanjut dari angka ${nextCount + 1}.`,
    });
  }, [undoSignal]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        isSpaceHeldRef.current = true;
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        isSpaceHeldRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    let isCancelled = false;
    let handLandmarker = null;
    let stream = null;
    let animationFrameId = null;

    let lastVideoTime = -1;
    let lastTimestamp = 0;
    let frameCounter = 0;
    let fpsTimer = performance.now();

    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = PAPER_SIZE;
    bgCanvas.height = PAPER_SIZE;
    const bgCtx = bgCanvas.getContext('2d');
    const staticBox = getGuideBox(PAPER_SIZE, PAPER_SIZE);

    bgCtx.fillStyle = '#faf5e8';
    bgCtx.fillRect(0, 0, PAPER_SIZE, PAPER_SIZE);

    bgCtx.strokeStyle = 'rgba(185, 28, 28, 0.18)';
    bgCtx.lineWidth = 1.5;
    bgCtx.strokeRect(18, 18, PAPER_SIZE - 36, PAPER_SIZE - 36);

    bgCtx.strokeStyle = 'rgba(185, 28, 28, 0.34)';
    bgCtx.lineWidth = 2;
    bgCtx.strokeRect(staticBox.x, staticBox.y, staticBox.size, staticBox.size);

    bgCtx.setLineDash([8, 8]);
    bgCtx.strokeStyle = 'rgba(185, 28, 28, 0.18)';
    bgCtx.lineWidth = 1.5;
    bgCtx.beginPath();
    bgCtx.moveTo(staticBox.x + staticBox.size / 2, staticBox.y);
    bgCtx.lineTo(staticBox.x + staticBox.size / 2, staticBox.y + staticBox.size);
    bgCtx.moveTo(staticBox.x, staticBox.y + staticBox.size / 2);
    bgCtx.lineTo(staticBox.x + staticBox.size, staticBox.y + staticBox.size / 2);
    bgCtx.stroke();
    bgCtx.setLineDash([]);
    bgCacheRef.current = bgCanvas;

    const inkCanvas = document.createElement('canvas');
    inkCanvas.width = PAPER_SIZE;
    inkCanvas.height = PAPER_SIZE;
    inkLayerCacheRef.current = inkCanvas;

    function drawPaperSheet(ctx, box, now) {
      ctx.drawImage(bgCacheRef.current, 0, 0);

      const activeChar = charRef.current;
      const doneCount = completedCountRef.current;
      const isGuided = practiceModeRef.current === 'guided';
      const scale = box.size / 109;

      if (showGuideRef.current) {
        ctx.save();
        ctx.translate(box.x, box.y);
        ctx.scale(scale, scale);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const paths = cachedPathsRef.current;
        activeChar.strokes.forEach((stroke, idx) => {
          const path = paths[idx] || new Path2D(stroke.d);
          if (isGuided && idx < doneCount) {
            ctx.strokeStyle = 'rgba(22, 163, 74, 0.22)';
            ctx.lineWidth = 5.5;
          } else if (isGuided && idx === doneCount) {
            ctx.strokeStyle = 'rgba(220, 38, 38, 0.24)';
            ctx.lineWidth = 6.5;
          } else {
            ctx.strokeStyle = 'rgba(24, 24, 27, 0.13)';
            ctx.lineWidth = 5.2;
          }
          ctx.stroke(path);
        });

        // Gambar deretan lingkaran checkpoint di sepanjang jalur goresan aktif
        if (isGuided && doneCount < activeChar.strokes.length) {
          const activePathD = activeChar.strokes[doneCount].d;
          const sampled = sampleSvgPath(activePathD, 40);
          const checkpoints = getStrokeCheckpoints(activePathD);
          const hits = liveCheckpointHitsRef.current;

          if (sampled.length >= 4) {
            const p0 = sampled[0];
            const p3 = sampled[3];
            const angle = Math.atan2(p3.y - p0.y, p3.x - p0.x);

            ctx.save();
            ctx.translate(p3.x, p3.y);
            ctx.rotate(angle);
            ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
            ctx.beginPath();
            ctx.moveTo(2.4, 0);
            ctx.lineTo(-2.2, -2.1);
            ctx.lineTo(-2.2, 2.1);
            ctx.closePath();
            ctx.fill();
            ctx.restore();

            // Titik animasi pemandu bergerak sepanjang jalur saat pengguna belum mulai menarik
            if (!activeStrokeRef.current) {
              const progress = ((now % 1800) / 1800) * (sampled.length - 1);
              const ptIdx = Math.min(sampled.length - 1, Math.floor(progress));
              const guidePt = sampled[ptIdx];

              ctx.beginPath();
              ctx.arc(guidePt.x, guidePt.y, 2.2, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(220, 38, 38, 0.72)';
              ctx.fill();
            }
          }

          // Render tiap lingkaran checkpoint (hijau = lewat, merah besar = target aktif, merah tipis = sisa)
          checkpoints.forEach((cp, idx) => {
            const isLast = idx === checkpoints.length - 1;
            if (idx < hits) {
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, isLast ? 3.2 : 2.5, 0, Math.PI * 2);
              ctx.fillStyle = '#16a34a';
              ctx.fill();
              ctx.lineWidth = 0.8;
              ctx.strokeStyle = '#faf5e8';
              ctx.stroke();
            } else if (idx === hits) {
              const pulse = 0.5 + 0.5 * Math.sin(now / 220);
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, (isLast ? 3.8 : 3.2) + pulse * 0.6, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(250, 245, 232, 0.9)';
              ctx.fill();
              ctx.lineWidth = 1.3;
              ctx.strokeStyle = '#dc2626';
              ctx.stroke();
            } else {
              ctx.beginPath();
              ctx.arc(cp.x, cp.y, isLast ? 3.5 : 2.3, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(250, 245, 232, 0.65)';
              ctx.fill();
              ctx.lineWidth = isLast ? 1.1 : 0.85;
              ctx.strokeStyle = isLast
                ? 'rgba(220, 38, 38, 0.85)'
                : 'rgba(220, 38, 38, 0.48)';
              ctx.stroke();
            }
          });
        }
        ctx.restore();
      }

      if (showNumbersRef.current) {
        ctx.save();
        const badgeRadius = Math.max(13, box.size * 0.028);
        ctx.font = `700 ${Math.round(badgeRadius * 1.1)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        activeChar.strokes.forEach((stroke, idx) => {
          const sx = box.x + stroke.labelPos.x * scale;
          const sy = box.y + stroke.labelPos.y * scale;

          let bgColor = 'rgba(24, 24, 27, 0.62)';
          if (isGuided && idx < doneCount) bgColor = '#16a34a';
          else if (isGuided && idx === doneCount) bgColor = '#dc2626';

          ctx.beginPath();
          ctx.arc(sx, sy, badgeRadius + 2, 0, Math.PI * 2);
          ctx.fillStyle = '#faf5e8';
          ctx.fill();

          ctx.beginPath();
          ctx.arc(sx, sy, badgeRadius, 0, Math.PI * 2);
          ctx.fillStyle = bgColor;
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.fillText(String(idx + 1), sx, sy + 0.5);
        });
        ctx.restore();
      }
    }

    function drawCameraOverlay(camCtx, camW, camH, zone, fingerRaw, zoneState) {
      camCtx.clearRect(0, 0, camW, camH);

      const zx = zone.xMin * camW;
      const zy = zone.yMin * camH;
      const zw = zone.width * camW;
      const zh = zone.height * camH;

      camCtx.save();
      camCtx.fillStyle = 'rgba(15, 23, 42, 0.44)';
      camCtx.beginPath();
      camCtx.rect(0, 0, camW, camH);
      camCtx.rect(zx, zy, zw, zh);
      camCtx.fill('evenodd');

      let borderColor = 'rgba(255, 255, 255, 0.85)';
      if (zoneState === 'writing') borderColor = '#ef4444';
      else if (zoneState === 'ready') borderColor = '#22c55e';
      else if (zoneState === 'outside') borderColor = '#f59e0b';

      camCtx.strokeStyle = borderColor;
      camCtx.lineWidth = 3;
      camCtx.strokeRect(zx, zy, zw, zh);

      camCtx.setLineDash([5, 5]);
      camCtx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      camCtx.lineWidth = 1.2;
      camCtx.beginPath();
      camCtx.moveTo(zx + zw / 2, zy);
      camCtx.lineTo(zx + zw / 2, zy + zh);
      camCtx.moveTo(zx, zy + zh / 2);
      camCtx.lineTo(zx + zw, zy + zh / 2);
      camCtx.stroke();
      camCtx.setLineDash([]);

      const labelText =
        handednessRef.current === 'left' ? 'ZONA TANGAN KIDAL' : 'ZONA TANGAN KANAN';
      camCtx.font = '700 13px system-ui, sans-serif';
      const textW = camCtx.measureText(labelText).width;
      const pillH = 22;
      const pillY = Math.max(6, zy - pillH - 6);

      camCtx.fillStyle = 'rgba(24, 24, 27, 0.82)';
      camCtx.fillRect(zx, pillY, textW + 14, pillH);
      camCtx.fillStyle = '#ffffff';
      camCtx.textBaseline = 'middle';
      camCtx.fillText(labelText, zx + 7, pillY + pillH / 2);

      if (fingerRaw) {
        const fx = fingerRaw.x * camW;
        const fy = fingerRaw.y * camH;
        camCtx.beginPath();
        camCtx.arc(fx, fy, 8, 0, Math.PI * 2);
        camCtx.fillStyle =
          zoneState === 'writing'
            ? '#ef4444'
            : zoneState === 'ready'
              ? '#22c55e'
              : '#f59e0b';
        camCtx.fill();
        camCtx.lineWidth = 2.5;
        camCtx.strokeStyle = '#ffffff';
        camCtx.stroke();
      }
      camCtx.restore();
    }

    function finishActiveStroke(now) {
      const drawn = activeStrokeRef.current;
      activeStrokeRef.current = null;
      releaseStartMsRef.current = null;
      liveCheckpointHitsRef.current = 0;
      filterXRef.current.reset();
      filterYRef.current.reset();

      if (!drawn || drawn.length < 2) return;

      if (practiceModeRef.current === 'free') {
        strokesRef.current.push(drawn);
        rebuildInkLayer();
        return;
      }

      const activeChar = charRef.current;
      const targetIdx = completedCountRef.current;
      if (targetIdx >= activeChar.strokes.length) return;

      const box = getGuideBox(PAPER_SIZE, PAPER_SIZE);
      const evaluation = evaluateStroke(drawn, activeChar, targetIdx, box);
      if (evaluation.ignored) return;

      if (evaluation.passed) {
        strokesRef.current.push(drawn);
        strokeScoresRef.current.push(evaluation.score);
        rebuildInkLayer();
        cooldownUntilMsRef.current = now + POST_STROKE_COOLDOWN_MS;

        const nextCount = targetIdx + 1;
        completedCountRef.current = nextCount;
        callbacksRef.current.onProgressChange?.(nextCount, activeChar.strokes.length);

        if (nextCount >= activeChar.strokes.length) {
          const avg = Math.round(
            strokeScoresRef.current.reduce((sum, v) => sum + v, 0) /
              strokeScoresRef.current.length
          );
          callbacksRef.current.onFeedback?.({
            type: 'success',
            text: `Selesai! Huruf ${activeChar.char} (${activeChar.romaji}) meraih skor ${avg}%.`,
          });
          callbacksRef.current.onCharComplete?.({
            char: activeChar.char,
            romaji: activeChar.romaji,
            score: avg,
            strokes: strokesRef.current.map((s) => s.map((pt) => ({ ...pt }))),
          });
        } else {
          callbacksRef.current.onFeedback?.({
            type: 'success',
            text: `${evaluation.message} Lanjut ke angka ${nextCount + 1}.`,
          });
        }
      } else {
        rejectedStrokeRef.current = {
          points: drawn,
          until: now + 650,
        };
        cooldownUntilMsRef.current = now + 260;
        callbacksRef.current.onFeedback?.({
          type: 'error',
          text: evaluation.message,
        });
      }
    }

    async function init() {
      try {
        callbacksRef.current.onStatusChange?.('Memuat model MediaPipe...');
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        if (isCancelled) return;

        handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });

        if (isCancelled) {
          handLandmarker.close();
          return;
        }

        callbacksRef.current.onStatusChange?.('Meminta izin kamera...');
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user',
          },
          audio: false,
        });

        if (isCancelled) {
          stream.getTracks().forEach((t) => t.stop());
          handLandmarker.close();
          return;
        }

        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();

        const vidW = video.videoWidth || 640;
        const vidH = video.videoHeight || 480;

        const camCanvas = camOverlayRef.current;
        camCanvas.width = vidW;
        camCanvas.height = vidH;
        if (camMonitorRef.current) {
          camMonitorRef.current.style.aspectRatio = `${vidW} / ${vidH}`;
        }

        const paperCanvas = paperCanvasRef.current;
        paperCanvas.width = PAPER_SIZE;
        paperCanvas.height = PAPER_SIZE;

        callbacksRef.current.onStatusChange?.('Kamera aktif');

        const loop = () => {
          if (isCancelled) return;
          const now = performance.now();
          const paperCtx = paperCanvas.getContext('2d');
          const camCtx = camCanvas.getContext('2d');

          if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            const safeTimestamp = now > lastTimestamp ? now : lastTimestamp + 1;
            lastTimestamp = safeTimestamp;

            const result = handLandmarker.detectForVideo(video, safeTimestamp);
            const zone = getTrackingZone(vidW, vidH, handednessRef.current);
            const box = getGuideBox(PAPER_SIZE, PAPER_SIZE);

            drawPaperSheet(paperCtx, box, safeTimestamp);
            paperCtx.drawImage(inkLayerCacheRef.current, 0, 0);

            if (rejectedStrokeRef.current) {
              if (now < rejectedStrokeRef.current.until) {
                const alpha = (rejectedStrokeRef.current.until - now) / 650;
                renderStrokePoints(
                  paperCtx,
                  rejectedStrokeRef.current.points,
                  `rgba(220, 38, 38, ${alpha.toFixed(2)})`,
                  false
                );
              } else {
                rejectedStrokeRef.current = null;
              }
            }

            let currentRatio = 0;
            let isDrawingNow = false;
            let zoneState = 'idle';
            let fingerRaw = null;

            const activeChar = charRef.current;
            const targetIdx = completedCountRef.current;
            const activeCheckpoints =
              practiceModeRef.current === 'guided' && targetIdx < activeChar.strokes.length
                ? getStrokeCheckpoints(activeChar.strokes[targetIdx].d)
                : [];

            if (result.landmarks && result.landmarks.length > 0) {
              missingFramesRef.current = 0;
              const lm = result.landmarks[0];
              const wrist = lm[0];
              const thumbTip = lm[4];
              const indexTip = lm[8];
              const middleMcp = lm[9];

              const palmScale = Math.max(distance2D(wrist, middleMcp), 0.05);
              currentRatio = distance2D(thumbTip, indexTip) / palmScale;

              if (!isPinchingRef.current && currentRatio < PINCH_START_RATIO) {
                isPinchingRef.current = true;
              } else if (isPinchingRef.current && currentRatio > PINCH_END_RATIO) {
                isPinchingRef.current = false;
              }

              let rawTriggerDown = false;
              let canAppendInk = false;
              if (drawModeRef.current === 'point') {
                rawTriggerDown = isOneFingerWriting(lm);
                canAppendInk = rawTriggerDown;
              } else if (drawModeRef.current === 'pinch') {
                rawTriggerDown = isPinchingRef.current;
                // Saat cubitan mulai dibuka (>0.35), tahan penambahan titik tinta agar tidak membentuk ekor
                canAppendInk = rawTriggerDown && currentRatio <= PINCH_FREEZE_INK_RATIO;
              } else {
                rawTriggerDown = isSpaceHeldRef.current;
                canAppendInk = rawTriggerDown;
              }

              // Di mode cubit, gunakan titik tengah jempol+telunjuk saat merapat agar tidak bergetar
              let trackX = indexTip.x;
              let trackY = indexTip.y;
              if (drawModeRef.current === 'pinch') {
                const blend = Math.max(
                  0,
                  Math.min(0.5, ((PINCH_END_RATIO - currentRatio) / 0.2) * 0.5)
                );
                trackX = indexTip.x * (1 - blend) + thumbTip.x * blend;
                trackY = indexTip.y * (1 - blend) + thumbTip.y * blend;
              }

              const rawX = 1 - trackX;
              const rawY = trackY;
              fingerRaw = { x: rawX, y: rawY };

              const relX = (rawX - zone.xMin) / zone.width;
              const relY = (rawY - zone.yMin) / zone.height;
              const insideZone =
                relX >= -0.08 && relX <= 1.08 && relY >= -0.08 && relY <= 1.08;

              const clampedX = Math.max(0, Math.min(1, relX));
              const clampedY = Math.max(0, Math.min(1, relY));

              const inCooldown = now < cooldownUntilMsRef.current;

              if (activeStrokeRef.current) {
                if (rawTriggerDown) {
                  releaseStartMsRef.current = null;
                  isDrawingNow = true;
                } else {
                  if (releaseStartMsRef.current === null) {
                    releaseStartMsRef.current = now;
                  }
                  const elapsedRelease = now - releaseStartMsRef.current;
                  if (elapsedRelease < RELEASE_DEBOUNCE_MS) {
                    isDrawingNow = true;
                  } else {
                    finishActiveStroke(now);
                    isDrawingNow = false;
                  }
                }
              } else if (rawTriggerDown && insideZone && !inCooldown) {
                isDrawingNow = true;
                releaseStartMsRef.current = null;
              }

              if (isDrawingNow) zoneState = 'writing';
              else if (insideZone) zoneState = 'ready';
              else zoneState = 'outside';

              const smoothX = filterXRef.current.filter(clampedX, safeTimestamp) * PAPER_SIZE;
              const smoothY = filterYRef.current.filter(clampedY, safeTimestamp) * PAPER_SIZE;

              if (isDrawingNow && (canAppendInk || activeStrokeRef.current)) {
                if (!activeStrokeRef.current && canAppendInk) {
                  const firstPt = { x: smoothX, y: smoothY, width: 17 };
                  activeStrokeRef.current = [firstPt];
                  if (activeCheckpoints.length > 0) {
                    liveCheckpointHitsRef.current = advanceCheckpointHits(
                      null,
                      firstPt,
                      activeCheckpoints,
                      0,
                      box
                    );
                  }
                } else if (activeStrokeRef.current && canAppendInk) {
                  const lastPt =
                    activeStrokeRef.current[activeStrokeRef.current.length - 1];
                  const dist = Math.hypot(smoothX - lastPt.x, smoothY - lastPt.y);

                  // Deadzone 4.5px + peredam tambahan 25% untuk menghilangkan getaran jari
                  if (dist > 4.5) {
                    const nextX = lastPt.x * 0.25 + smoothX * 0.75;
                    const nextY = lastPt.y * 0.25 + smoothY * 0.75;
                    const dynamicWidth = Math.max(7, Math.min(21, 21 - dist * 0.2));
                    const smoothedWidth = lastPt.width * 0.72 + dynamicWidth * 0.28;
                    const newPt = { x: nextX, y: nextY, width: smoothedWidth };
                    activeStrokeRef.current.push(newPt);

                    if (activeCheckpoints.length > 0) {
                      liveCheckpointHitsRef.current = advanceCheckpointHits(
                        lastPt,
                        newPt,
                        activeCheckpoints,
                        liveCheckpointHitsRef.current,
                        box
                      );
                    }
                  }
                }

                if (activeStrokeRef.current) {
                  renderStrokePoints(paperCtx, activeStrokeRef.current, '#1c1917', false);
                }
              }

              if (insideZone || activeStrokeRef.current) {
                paperCtx.beginPath();
                paperCtx.arc(smoothX, smoothY, isDrawingNow ? 9 : 13, 0, Math.PI * 2);
                paperCtx.fillStyle = isDrawingNow
                  ? 'rgba(220, 38, 38, 0.88)'
                  : 'rgba(24, 24, 27, 0.16)';
                paperCtx.fill();
                paperCtx.lineWidth = 2.5;
                paperCtx.strokeStyle = isDrawingNow ? '#ffffff' : '#1c1917';
                paperCtx.stroke();
              }
            } else {
              missingFramesRef.current += 1;
              if (missingFramesRef.current > MAX_DROPPED_FRAMES && activeStrokeRef.current) {
                isPinchingRef.current = false;
                finishActiveStroke(now);
              }
            }

            drawCameraOverlay(camCtx, vidW, vidH, zone, fingerRaw, zoneState);

            frameCounter += 1;
            if (now - fpsTimer >= 250) {
              const fps = Math.round((frameCounter * 1000) / (now - fpsTimer));
              frameCounter = 0;
              fpsTimer = now;
              setDebugInfo({
                fps,
                pinchRatio: Number(currentRatio.toFixed(2)),
                drawing: isDrawingNow,
                zoneState,
                cpHits: liveCheckpointHitsRef.current,
                cpTotal: activeCheckpoints.length,
              });
            }
          }

          animationFrameId = requestAnimationFrame(loop);
        };

        animationFrameId = requestAnimationFrame(loop);
      } catch (err) {
        callbacksRef.current.onStatusChange?.(`Gagal kamera: ${err.message}`);
      }
    }

    init();

    return () => {
      isCancelled = true;
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (handLandmarker) handLandmarker.close();
    };
  }, []);

  const readyHint =
    drawMode === 'point'
      ? 'Tangan masuk zona! Acungkan 1 jari telunjuk untuk menulis, buka 2 jari untuk mengangkat pena.'
      : drawMode === 'pinch'
        ? 'Tangan masuk zona! Cubit (jempol + telunjuk) lalu ikuti lingkaran merah secara berurutan.'
        : 'Tangan masuk zona! Tahan tombol Spasi untuk mulai menulis.';

  const zoneGuideText = {
    idle:
      handedness === 'left'
        ? 'Angkat tangan kiri santai di sisi kiri tubuh hingga masuk kotak zona.'
        : 'Angkat tangan kanan santai di sisi kanan tubuh hingga masuk kotak zona.',
    outside:
      handedness === 'left'
        ? 'Tangan di luar kotak. Geser ke kiri masuk ke area terang.'
        : 'Tangan di luar kotak. Geser ke kanan masuk ke area terang.',
    ready: readyHint,
    writing:
      debugInfo.cpTotal > 0
        ? `Sedang menulis... Titik jalur terlewati: ${debugInfo.cpHits}/${debugInfo.cpTotal}`
        : 'Sedang menulis di kertas kaligrafi...',
  }[debugInfo.zoneState];

  return (
    <div className={`writing-desk ${handedness === 'left' ? 'left-handed' : 'right-handed'}`}>
      <div className="camera-card">
        <div className="panel-head">
          <strong>Sensor Kamera Samping</strong>
          <span className="badge">
            {handedness === 'left' ? 'Mode Kidal (Kiri)' : 'Tangan Kanan'}
          </span>
        </div>

        <div ref={camMonitorRef} className="camera-monitor">
          <video ref={videoRef} className="camera-video" playsInline muted />
          <canvas ref={camOverlayRef} className="camera-overlay" />
        </div>

        <p className={`zone-status ${debugInfo.zoneState}`}>{zoneGuideText}</p>

        <div className="camera-hud">
          <span>FPS: {debugInfo.fps}</span>
          <span>
            {drawMode === 'point'
              ? 'Mode: 1 Jari (2 Jari = Angkat)'
              : drawMode === 'pinch'
                ? `Rasio Cubit: ${debugInfo.pinchRatio}`
                : 'Mode: Tahan Spasi'}
          </span>
          <span>{debugInfo.drawing ? 'MENULIS' : 'MELAYANG'}</span>
        </div>
      </div>

      <div className="paper-card">
        <div className="panel-head">
          <strong>Kertas Tulis Kaligrafi</strong>
          <span className="badge">
            {charData.char} ({charData.romaji})
          </span>
        </div>

        <div className="paper-frame">
          <canvas ref={paperCanvasRef} className="paper-canvas" />
        </div>
      </div>
    </div>
  );
}
