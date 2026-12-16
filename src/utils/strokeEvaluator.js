const SVG_NS = 'http://www.w3.org/2000/svg';
const pathSampleCache = new Map();
const checkpointCache = new Map();

export function getGuideBox(canvasWidth, canvasHeight) {
  const size = Math.min(canvasWidth, canvasHeight) * 0.84;
  return {
    x: (canvasWidth - size) / 2,
    y: (canvasHeight - size) / 2,
    size,
  };
}

export function canvasPointToKanji(pt, box) {
  return {
    x: ((pt.x - box.x) / box.size) * 109,
    y: ((pt.y - box.y) / box.size) * 109,
  };
}

export function sampleSvgPath(pathD, numPoints = 32) {
  const cacheKey = `${pathD}_${numPoints}`;
  if (pathSampleCache.has(cacheKey)) {
    return pathSampleCache.get(cacheKey);
  }

  const pathEl = document.createElementNS(SVG_NS, 'path');
  pathEl.setAttribute('d', pathD);
  const totalLen = pathEl.getTotalLength();

  const points = [];
  for (let i = 0; i < numPoints; i++) {
    const dist = (i / (numPoints - 1)) * totalLen;
    const pt = pathEl.getPointAtLength(dist);
    points.push({ x: pt.x, y: pt.y });
  }

  pathSampleCache.set(cacheKey, points);
  return points;
}

// Buat deretan lingkaran checkpoint merata sepanjang jalur KanjiVG (min 3, maks 12)
export function getStrokeCheckpoints(pathD) {
  if (checkpointCache.has(pathD)) {
    return checkpointCache.get(pathD);
  }

  const pathEl = document.createElementNS(SVG_NS, 'path');
  pathEl.setAttribute('d', pathD);
  const totalLen = pathEl.getTotalLength();

  const count = Math.max(3, Math.min(12, Math.round(totalLen / 15) + 1));
  const checkpoints = [];
  for (let i = 0; i < count; i++) {
    const dist = (i / (count - 1)) * totalLen;
    const pt = pathEl.getPointAtLength(dist);
    checkpoints.push({ x: pt.x, y: pt.y });
  }

  checkpointCache.set(pathD, checkpoints);
  return checkpoints;
}

export function distPointToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);

  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

// Perbarui jumlah checkpoint yang sudah dilewati secara berurutan (anti potong jalur)
export function advanceCheckpointHits(
  prevCanvasPt,
  currCanvasPt,
  checkpoints,
  currentHits,
  box
) {
  let hits = currentHits;
  const currKvg = canvasPointToKanji(currCanvasPt, box);
  const prevKvg = prevCanvasPt ? canvasPointToKanji(prevCanvasPt, box) : null;

  while (hits < checkpoints.length) {
    const target = checkpoints[hits];
    const hitRadius = hits === 0 ? 14 : 11.5;
    const d = prevKvg
      ? distPointToSegment(target, prevKvg, currKvg)
      : Math.hypot(target.x - currKvg.x, target.y - currKvg.y);

    if (d <= hitRadius) {
      hits += 1;
    } else {
      break;
    }
  }

  return hits;
}

function computeSequentialCheckpointHits(kanjiPoints, checkpoints) {
  let hits = 0;
  for (let i = 0; i < kanjiPoints.length && hits < checkpoints.length; i++) {
    const curr = kanjiPoints[i];
    const prev = i > 0 ? kanjiPoints[i - 1] : null;
    while (hits < checkpoints.length) {
      const target = checkpoints[hits];
      const hitRadius = hits === 0 ? 14 : 11.5;
      const d = prev
        ? distPointToSegment(target, prev, curr)
        : Math.hypot(target.x - curr.x, target.y - curr.y);
      if (d <= hitRadius) {
        hits += 1;
      } else {
        break;
      }
    }
  }
  return hits;
}

function pathLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return len;
}

function resamplePoints(points, numPoints = 32) {
  if (points.length === 0) return [];
  if (points.length === 1) return Array(numPoints).fill({ ...points[0] });

  const totalLen = pathLength(points);
  if (totalLen < 0.001) return Array(numPoints).fill({ ...points[0] });

  const step = totalLen / (numPoints - 1);
  const resampled = [{ x: points[0].x, y: points[0].y }];
  let accumulated = 0;
  let prev = points[0];

  for (let i = 1; i < points.length; i++) {
    let curr = points[i];
    let segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);

    while (accumulated + segLen >= step && resampled.length < numPoints) {
      const t = (step - accumulated) / segLen;
      const nx = prev.x + t * (curr.x - prev.x);
      const ny = prev.y + t * (curr.y - prev.y);
      const newPt = { x: nx, y: ny };
      resampled.push(newPt);
      prev = newPt;
      segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
      accumulated = 0;
    }

    accumulated += segLen;
    prev = curr;
  }

  while (resampled.length < numPoints) {
    const last = points[points.length - 1];
    resampled.push({ x: last.x, y: last.y });
  }

  return resampled;
}

function getCentroid(points) {
  const sum = points.reduce(
    (acc, pt) => ({ x: acc.x + pt.x, y: acc.y + pt.y }),
    { x: 0, y: 0 }
  );
  return { x: sum.x / points.length, y: sum.y / points.length };
}

function comparePair(userSampled, targetSampled) {
  const n = userSampled.length;
  let forwardSum = 0;
  let reverseSum = 0;

  for (let i = 0; i < n; i++) {
    forwardSum += Math.hypot(
      userSampled[i].x - targetSampled[i].x,
      userSampled[i].y - targetSampled[i].y
    );
    reverseSum += Math.hypot(
      userSampled[i].x - targetSampled[n - 1 - i].x,
      userSampled[i].y - targetSampled[n - 1 - i].y
    );
  }

  const uCenter = getCentroid(userSampled);
  const tCenter = getCentroid(targetSampled);
  let centeredSum = 0;
  for (let i = 0; i < n; i++) {
    centeredSum += Math.hypot(
      userSampled[i].x - uCenter.x - (targetSampled[i].x - tCenter.x),
      userSampled[i].y - uCenter.y - (targetSampled[i].y - tCenter.y)
    );
  }

  const uLen = pathLength(userSampled);
  const tLen = pathLength(targetSampled);
  const lengthRatio = Math.min(uLen, tLen) / Math.max(uLen, tLen, 1);
  const lengthCoverage = uLen / Math.max(tLen, 1);

  const startDist = Math.hypot(
    userSampled[0].x - targetSampled[0].x,
    userSampled[0].y - targetSampled[0].y
  );
  const endDist = Math.hypot(
    userSampled[n - 1].x - targetSampled[n - 1].x,
    userSampled[n - 1].y - targetSampled[n - 1].y
  );

  return {
    forwardErr: forwardSum / n,
    reverseErr: reverseSum / n,
    centeredErr: centeredSum / n,
    uLen,
    tLen,
    lengthRatio,
    lengthCoverage,
    startDist,
    endDist,
  };
}

export function evaluateStroke(userCanvasPoints, charData, targetIndex, box) {
  const userKanjiPts = userCanvasPoints.map((pt) => canvasPointToKanji(pt, box));

  // Abaikan sentuhan sangat kecil yang tidak disengaja
  if (pathLength(userKanjiPts) < 8) {
    return { ignored: true };
  }

  const targetPathD = charData.strokes[targetIndex].d;
  const userSampled = resamplePoints(userKanjiPts, 32);
  const targetSampled = sampleSvgPath(targetPathD, 32);
  const targetMetrics = comparePair(userSampled, targetSampled);

  // 1. Cek apakah arah goresan terbalik
  if (
    targetMetrics.reverseErr < targetMetrics.forwardErr * 0.76 &&
    targetMetrics.reverseErr < 24
  ) {
    return {
      ignored: false,
      passed: false,
      reason: 'reversed',
      score: Math.max(15, Math.round(45 - targetMetrics.reverseErr)),
      message: `Arah goresan ${targetIndex + 1} terbalik! Mulai dari titik angka ${targetIndex + 1}.`,
    };
  }

  // 2. Cek apakah pengguna menulis urutan goresan lain lebih dulu
  for (let j = 0; j < charData.strokes.length; j++) {
    if (j === targetIndex) continue;
    const otherSampled = sampleSvgPath(charData.strokes[j].d, 32);
    const otherMetrics = comparePair(userSampled, otherSampled);

    if (
      otherMetrics.forwardErr < targetMetrics.forwardErr * 0.65 &&
      otherMetrics.forwardErr < 20 &&
      otherMetrics.lengthCoverage >= 0.65
    ) {
      return {
        ignored: false,
        passed: false,
        reason: 'wrong_order',
        score: 35,
        message: `Urutan tertukar! Itu goresan ke-${j + 1}, mulai dari angka ${targetIndex + 1} dulu.`,
      };
    }
  }

  // 3. Wajib melewati seluruh lingkaran checkpoint secara berurutan (anti potong jalur)
  const checkpoints = getStrokeCheckpoints(targetPathD);
  const hits = computeSequentialCheckpointHits(userKanjiPts, checkpoints);

  if (hits === 0) {
    return {
      ignored: false,
      passed: false,
      reason: 'bad_start',
      score: 20,
      message: `Mulai goresan ${targetIndex + 1} tepat dari lingkaran pertama di dekat angka ${targetIndex + 1}.`,
    };
  }

  if (hits < checkpoints.length) {
    const ratio = hits / checkpoints.length;
    return {
      ignored: false,
      passed: false,
      reason: 'missed_checkpoints',
      score: Math.max(15, Math.min(56, Math.round(ratio * 60))),
      message: `Goresan ${targetIndex + 1} baru melewati ${hits}/${checkpoints.length} titik jalur! Ikuti semua lingkaran merah secara berurutan sampai ujung.`,
    };
  }

  // 4. Tolak jika terlalu melebar atau mencoret-coret jauh keluar jalur
  if (targetMetrics.lengthCoverage > 1.65) {
    return {
      ignored: false,
      passed: false,
      reason: 'too_long',
      score: 45,
      message: `Goresan ${targetIndex + 1} terlalu panjang atau keluar dari jalur huruf.`,
    };
  }

  // 5. Hitung skor presisi bentuk dan keseimbangan akhir
  const endpointErr = (targetMetrics.startDist + targetMetrics.endDist) / 2;
  const combinedErr =
    targetMetrics.forwardErr * 0.55 +
    targetMetrics.centeredErr * 0.25 +
    endpointErr * 0.2;
  const lengthPenalty =
    targetMetrics.lengthRatio < 0.85 ? (0.85 - targetMetrics.lengthRatio) * 60 : 0;

  const rawScore = 100 - Math.max(0, combinedErr - 5.0) * 2.35 - lengthPenalty;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const passed = score >= 62;

  return {
    ignored: false,
    passed,
    reason: passed ? 'ok' : 'shape',
    score,
    message: passed
      ? `Goresan ${targetIndex + 1} tepat! (${score}%)`
      : `Goresan ${targetIndex + 1} kurang pas (${score}%), ikuti jalur lingkaran merah dengan lebih rapi.`,
  };
}
