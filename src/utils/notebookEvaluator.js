const WORK_SIZE = 160;
const NORM_PADDING = 16;
const TOLERANCE_PX = 9.5;

function computeBoundingBox(mask, size, margin = 0) {
  let minX = size;
  let minY = size;
  let maxX = -1;
  let maxY = -1;
  let count = 0;

  for (let y = margin; y < size - margin; y++) {
    const row = y * size;
    for (let x = margin; x < size - margin; x++) {
      if (mask[row + x]) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        count += 1;
      }
    }
  }

  if (count === 0) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    count,
  };
}

// Adaptive thresholding lokal (tahan bayangan tidak rata & kertas kekuningan)
function extractUserInkMask(imageEl, cropRect, sensitivity = 18) {
  const workCanvas = document.createElement('canvas');
  workCanvas.width = WORK_SIZE;
  workCanvas.height = WORK_SIZE;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WORK_SIZE, WORK_SIZE);
  ctx.drawImage(
    imageEl,
    cropRect.sx,
    cropRect.sy,
    cropRect.sw,
    cropRect.sh,
    0,
    0,
    WORK_SIZE,
    WORK_SIZE
  );

  const imgData = ctx.getImageData(0, 0, WORK_SIZE, WORK_SIZE).data;
  const gray = new Float32Array(WORK_SIZE * WORK_SIZE);
  const stride = WORK_SIZE + 1;
  const integral = new Float64Array(stride * stride);

  for (let y = 0; y < WORK_SIZE; y++) {
    let rowSum = 0;
    for (let x = 0; x < WORK_SIZE; x++) {
      const idx = (y * WORK_SIZE + x) * 4;
      const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      gray[y * WORK_SIZE + x] = lum;
      rowSum += lum;
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }

  const rawMask = new Uint8Array(WORK_SIZE * WORK_SIZE);
  const rad = 12;

  for (let y = 0; y < WORK_SIZE; y++) {
    const y0 = Math.max(0, y - rad);
    const y1 = Math.min(WORK_SIZE - 1, y + rad);
    for (let x = 0; x < WORK_SIZE; x++) {
      const x0 = Math.max(0, x - rad);
      const x1 = Math.min(WORK_SIZE - 1, x + rad);

      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[(y1 + 1) * stride + (x1 + 1)] -
        integral[y0 * stride + (x1 + 1)] -
        integral[(y1 + 1) * stride + x0] +
        integral[y0 * stride + x0];

      const localMean = sum / area;
      const val = gray[y * WORK_SIZE + x];
      if (val < localMean - sensitivity && val < 215) {
        rawMask[y * WORK_SIZE + x] = 1;
      }
    }
  }

  // Buang bintik noise 1 piksel dan tepi crop 4 piksel
  const cleanMask = new Uint8Array(WORK_SIZE * WORK_SIZE);
  for (let y = 4; y < WORK_SIZE - 4; y++) {
    for (let x = 4; x < WORK_SIZE - 4; x++) {
      const idx = y * WORK_SIZE + x;
      if (!rawMask[idx]) continue;

      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (rawMask[(y + dy) * WORK_SIZE + (x + dx)]) neighbors += 1;
        }
      }
      if (neighbors >= 2) cleanMask[idx] = 1;
    }
  }

  return cleanMask;
}

function renderReferenceMask(charData) {
  const canvas = document.createElement('canvas');
  canvas.width = WORK_SIZE;
  canvas.height = WORK_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  ctx.clearRect(0, 0, WORK_SIZE, WORK_SIZE);
  const scale = WORK_SIZE / 109;
  ctx.save();
  ctx.scale(scale, scale);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 5.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of charData.strokes) {
    ctx.stroke(new Path2D(stroke.d));
  }
  ctx.restore();

  const data = ctx.getImageData(0, 0, WORK_SIZE, WORK_SIZE).data;
  const mask = new Uint8Array(WORK_SIZE * WORK_SIZE);
  for (let i = 0; i < WORK_SIZE * WORK_SIZE; i++) {
    if (data[i * 4 + 3] > 80) mask[i] = 1;
  }
  return mask;
}

// Skala & tengahkan mask ke ruang 160x160 sambil menjaga rasio asli huruf
function normalizeMaskToBox(mask, bbox) {
  const inner = WORK_SIZE - NORM_PADDING * 2;
  const scale = Math.min(inner / Math.max(bbox.width, 1), inner / Math.max(bbox.height, 1));
  const scaledW = bbox.width * scale;
  const scaledH = bbox.height * scale;
  const offsetX = (WORK_SIZE - scaledW) / 2;
  const offsetY = (WORK_SIZE - scaledH) / 2;

  const out = new Uint8Array(WORK_SIZE * WORK_SIZE);
  for (let y = 0; y < WORK_SIZE; y++) {
    const sy = Math.floor((y - offsetY) / scale + bbox.minY);
    if (sy < bbox.minY || sy > bbox.maxY) continue;
    for (let x = 0; x < WORK_SIZE; x++) {
      const sx = Math.floor((x - offsetX) / scale + bbox.minX);
      if (sx < bbox.minX || sx > bbox.maxX) continue;
      if (mask[sy * WORK_SIZE + sx]) {
        out[y * WORK_SIZE + x] = 1;
      }
    }
  }
  return out;
}

// Distance Transform 2-pass (Chamfer approximation)
function computeDistanceTransform(mask) {
  const INF = 1e6;
  const dist = new Float32Array(WORK_SIZE * WORK_SIZE);
  for (let i = 0; i < dist.length; i++) {
    dist[i] = mask[i] ? 0 : INF;
  }

  // Pass maju
  for (let y = 0; y < WORK_SIZE; y++) {
    for (let x = 0; x < WORK_SIZE; x++) {
      const idx = y * WORK_SIZE + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) d = Math.min(d, dist[idx - WORK_SIZE] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[idx - WORK_SIZE - 1] + 1.414);
      if (x < WORK_SIZE - 1 && y > 0) d = Math.min(d, dist[idx - WORK_SIZE + 1] + 1.414);
      dist[idx] = d;
    }
  }

  // Pass mundur
  for (let y = WORK_SIZE - 1; y >= 0; y--) {
    for (let x = WORK_SIZE - 1; x >= 0; x--) {
      const idx = y * WORK_SIZE + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x < WORK_SIZE - 1) d = Math.min(d, dist[idx + 1] + 1);
      if (y < WORK_SIZE - 1) d = Math.min(d, dist[idx + WORK_SIZE] + 1);
      if (x < WORK_SIZE - 1 && y < WORK_SIZE - 1) {
        d = Math.min(d, dist[idx + WORK_SIZE + 1] + 1.414);
      }
      if (x > 0 && y < WORK_SIZE - 1) {
        d = Math.min(d, dist[idx + WORK_SIZE - 1] + 1.414);
      }
      dist[idx] = d;
    }
  }

  return dist;
}

function getCenterOfMass(mask) {
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let y = 0; y < WORK_SIZE; y++) {
    for (let x = 0; x < WORK_SIZE; x++) {
      if (mask[y * WORK_SIZE + x]) {
        sumX += x;
        sumY += y;
        count += 1;
      }
    }
  }
  if (count === 0) return { x: WORK_SIZE / 2, y: WORK_SIZE / 2 };
  return { x: sumX / count, y: sumY / count };
}

function renderOverlayDataUrl(userNorm, refNorm, distToRef, distToUser) {
  const outSize = 320;
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = WORK_SIZE;
  smallCanvas.height = WORK_SIZE;
  const sCtx = smallCanvas.getContext('2d');
  const img = sCtx.createImageData(WORK_SIZE, WORK_SIZE);
  const buf = img.data;

  for (let i = 0; i < WORK_SIZE * WORK_SIZE; i++) {
    const p = i * 4;
    // Dasar kertas washi
    let r = 250;
    let g = 245;
    let b = 232;

    const isRef = refNorm[i] === 1;
    const isUser = userNorm[i] === 1;

    if (isRef && !isUser) {
      if (distToUser[i] > TOLERANCE_PX) {
        // Jalur referensi yang belum terisi (biru lembut)
        r = 96;
        g = 165;
        b = 250;
      } else {
        // Jalur referensi dekat tinta pengguna (abu hangat tipis)
        r = 214;
        g = 206;
        b = 190;
      }
    }

    if (isUser) {
      if (distToRef[i] <= TOLERANCE_PX) {
        // Tinta tepat jalur (hijau bambu)
        r = 21;
        g = 128;
        b = 61;
      } else {
        // Tinta melebar/meleset (merah vermilion)
        r = 185;
        g = 28;
        b = 28;
      }
    }

    buf[p] = r;
    buf[p + 1] = g;
    buf[p + 2] = b;
    buf[p + 3] = 255;
  }

  sCtx.putImageData(img, 0, 0);

  // Perbesar ke 320x320 dengan grid genkouyoushi
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outSize;
  outCanvas.height = outSize;
  const oCtx = outCanvas.getContext('2d');
  oCtx.imageSmoothingEnabled = false;
  oCtx.drawImage(smallCanvas, 0, 0, outSize, outSize);

  oCtx.strokeStyle = 'rgba(185, 28, 28, 0.24)';
  oCtx.lineWidth = 1.5;
  oCtx.strokeRect(24, 24, outSize - 48, outSize - 48);

  oCtx.setLineDash([6, 6]);
  oCtx.beginPath();
  oCtx.moveTo(outSize / 2, 24);
  oCtx.lineTo(outSize / 2, outSize - 24);
  oCtx.moveTo(24, outSize / 2);
  oCtx.lineTo(outSize - 24, outSize / 2);
  oCtx.stroke();
  oCtx.setLineDash([]);

  return outCanvas.toDataURL('image/png');
}

export function evaluateNotebookCrop(imageEl, cropRect, charData, sensitivity = 18) {
  const userRawMask = extractUserInkMask(imageEl, cropRect, sensitivity);
  const userBbox = computeBoundingBox(userRawMask, WORK_SIZE, 4);

  if (!userBbox || userBbox.count < 35) {
    return {
      ok: false,
      error:
        'Tinta huruf belum terbaca jelas di dalam kotak crop. Geser kotak tepat di atas huruf atau turunkan slider "Kepekaan Tinta".',
    };
  }

  const inkCoverageRatio = userBbox.count / (WORK_SIZE * WORK_SIZE);
  if (inkCoverageRatio > 0.55) {
    return {
      ok: false,
      error:
        'Area gelap terlalu penuh (kemungkinan bayangan atau latar gelap). Naikkan slider "Kepekaan Tinta" atau pastikan foto kertas cukup terang.',
    };
  }

  const refRawMask = renderReferenceMask(charData);
  const refBbox = computeBoundingBox(refRawMask, WORK_SIZE, 0);
  if (!refBbox) {
    return { ok: false, error: 'Data referensi huruf tidak ditemukan.' };
  }

  const userNorm = normalizeMaskToBox(userRawMask, userBbox);
  const refNorm = normalizeMaskToBox(refRawMask, refBbox);

  const distToRef = computeDistanceTransform(refNorm);
  const distToUser = computeDistanceTransform(userNorm);

  let totalUser = 0;
  let goodUser = 0;
  let sumDistUserToRef = 0;

  let totalRef = 0;
  let coveredRef = 0;
  let sumDistRefToUser = 0;

  // Statistik 4 kuadran: 0=Kiri Atas, 1=Kanan Atas, 2=Kiri Bawah, 3=Kanan Bawah
  const qNames = ['kiri atas', 'kanan atas', 'kiri bawah', 'kanan bawah'];
  const qRefTotal = [0, 0, 0, 0];
  const qRefMissed = [0, 0, 0, 0];
  const qUserTotal = [0, 0, 0, 0];
  const qUserStray = [0, 0, 0, 0];

  const half = WORK_SIZE / 2;

  for (let y = 0; y < WORK_SIZE; y++) {
    for (let x = 0; x < WORK_SIZE; x++) {
      const i = y * WORK_SIZE + x;
      const qIdx = (y >= half ? 2 : 0) + (x >= half ? 1 : 0);

      if (userNorm[i]) {
        totalUser += 1;
        qUserTotal[qIdx] += 1;
        const d = distToRef[i];
        sumDistUserToRef += d;
        if (d <= TOLERANCE_PX) goodUser += 1;
        else qUserStray[qIdx] += 1;
      }

      if (refNorm[i]) {
        totalRef += 1;
        qRefTotal[qIdx] += 1;
        const d = distToUser[i];
        sumDistRefToUser += d;
        if (d <= TOLERANCE_PX) coveredRef += 1;
        else qRefMissed[qIdx] += 1;
      }
    }
  }

  const avgDistUser = sumDistUserToRef / Math.max(totalUser, 1);
  const avgDistRef = sumDistRefToUser / Math.max(totalRef, 1);

  const precisionRatio = goodUser / Math.max(totalUser, 1);
  const recallRatio = coveredRef / Math.max(totalRef, 1);
  const f1Hit =
    precisionRatio + recallRatio > 0
      ? (2 * precisionRatio * recallRatio) / (precisionRatio + recallRatio)
      : 0;

  const precScore = Math.max(0, 100 - Math.max(0, avgDistUser - 2.5) * 4.8);
  const recScore = Math.max(0, 100 - Math.max(0, avgDistRef - 2.5) * 4.8);
  const score = Math.round(
    Math.max(0, Math.min(100, precScore * 0.35 + recScore * 0.35 + f1Hit * 100 * 0.3))
  );

  // Diagnosis geometris & penyusunan komentar spesifik
  const comments = [];
  if (score >= 85) {
    comments.push(
      `Sangat rapi! Bentuk huruf ${charData.char} (${charData.romaji}) di buku catatanmu sudah sangat mendekati proporsi standar.`
    );
  } else if (score >= 70) {
    comments.push(
      `Sudah bagus dan terbaca jelas (${score}%), tinggal sedikit penyempurnaan keseimbangan goresan.`
    );
  } else if (score >= 50) {
    comments.push(
      `Kerangka huruf ${charData.char} sudah terlihat, tetapi beberapa tarikan masih meleset dari jalur acuan.`
    );
  } else {
    comments.push(
      `Bentuk tulisan masih cukup jauh dari acuan ${charData.char}. Pastikan kotak crop hanya membidik satu huruf dan garis buku tidak ikut terbaca.`
    );
  }

  // 1. Rasio lebar vs tinggi
  const userAspect = userBbox.width / Math.max(userBbox.height, 1);
  const refAspect = refBbox.width / Math.max(refBbox.height, 1);
  const aspectDelta = userAspect / Math.max(refAspect, 0.1);

  if (aspectDelta > 1.24) {
    comments.push(
      'Proporsi huruf terlihat terlalu melebar ke samping. Coba sedikit rapatkan jarak tarikan horizontalnya.'
    );
  } else if (aspectDelta < 0.78) {
    comments.push(
      'Proporsi huruf terlihat terlalu ramping atau memanjang ke bawah. Coba beri ruang sedikit lebih lebar ke samping.'
    );
  } else {
    comments.push('Perbandingan lebar dan tinggi huruf sudah seimbang.');
  }

  // 2. Titik berat tinta (Center of Mass)
  const uCom = getCenterOfMass(userNorm);
  const rCom = getCenterOfMass(refNorm);
  const dx = uCom.x - rCom.x;
  const dy = uCom.y - rCom.y;

  if (Math.abs(dx) > 8.5) {
    comments.push(
      dx > 0
        ? 'Titik keseimbangan huruf sedikit berat ke sisi kanan.'
        : 'Titik keseimbangan huruf sedikit berat ke sisi kiri.'
    );
  } else if (Math.abs(dy) > 8.5) {
    comments.push(
      dy > 0
        ? 'Posisi bobot tulisan cenderung turun ke bagian bawah kotak.'
        : 'Posisi bobot tulisan cenderung naik ke bagian atas kotak.'
    );
  }

  // 3. Analisis 4 Kuadran (bagian kosong vs melebar)
  let worstMissedIdx = -1;
  let worstMissedRate = 0.36;
  let worstStrayIdx = -1;
  let worstStrayRate = 0.42;

  for (let q = 0; q < 4; q++) {
    if (qRefTotal[q] >= 24) {
      const mRate = qRefMissed[q] / qRefTotal[q];
      if (mRate > worstMissedRate) {
        worstMissedRate = mRate;
        worstMissedIdx = q;
      }
    }
    if (qUserTotal[q] >= 24) {
      const sRate = qUserStray[q] / qUserTotal[q];
      if (sRate > worstStrayRate) {
        worstStrayRate = sRate;
        worstStrayIdx = q;
      }
    }
  }

  if (worstMissedIdx !== -1) {
    comments.push(
      `Bagian ${qNames[worstMissedIdx]} masih kurang terisi dibanding bentuk standar (perhatikan jalur biru).`
    );
  } else if (worstStrayIdx !== -1) {
    comments.push(
      `Goresan di bagian ${qNames[worstStrayIdx]} sedikit melebar keluar jalur ideal (perhatikan tanda merah).`
    );
  }

  const overlayUrl = renderOverlayDataUrl(userNorm, refNorm, distToRef, distToUser);

  return {
    ok: true,
    score,
    passed: score >= 70,
    precisionPct: Math.round(precisionRatio * 100),
    coveragePct: Math.round(recallRatio * 100),
    overlayUrl,
    comments,
  };
}
