import { SITE_CONFIG } from '../config/siteConfig';

const CARD_SIZE = 1080;
const SOURCE_PAPER_SIZE = 720;

function formatTodayLabel() {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());
}

function triggerDownload(canvas, filename) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function drawWashiBase(ctx, streak = 0) {
  // Latar kertas washi hangat
  ctx.fillStyle = '#f3ede1';
  ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE);

  // Tekstur titik halus
  ctx.fillStyle = 'rgba(120, 100, 70, 0.05)';
  for (let y = 24; y < CARD_SIZE; y += 28) {
    for (let x = 24; x < CARD_SIZE; x += 28) {
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // Bingkai ganda editorial
  ctx.strokeStyle = '#cbbca3';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, CARD_SIZE - 72, CARD_SIZE - 72);

  ctx.strokeStyle = 'rgba(185, 28, 28, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, CARD_SIZE - 96, CARD_SIZE - 96);

  // Header kiri: stempel hanko + nama situs
  ctx.save();
  ctx.fillStyle = 'rgba(185, 28, 28, 0.07)';
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 3;
  ctx.fillRect(84, 80, 56, 56);
  ctx.strokeRect(84, 80, 56, 56);

  ctx.fillStyle = '#b91c1c';
  ctx.font = '800 22px "Shippori Mincho", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('声筆', 112, 109);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#1c1917';
  ctx.font = '800 32px "Shippori Mincho", serif';
  ctx.fillText(SITE_CONFIG.appName, 156, 99);

  ctx.fillStyle = '#57534e';
  ctx.font = '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(SITE_CONFIG.tagline, 156, 128);
  ctx.restore();

  // Header kanan: tanggal + streak
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = '#57534e';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(formatTodayLabel(), CARD_SIZE - 84, 98);

  if (streak > 0) {
    ctx.fillStyle = '#b91c1c';
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillText(`STREAK ${streak} HARI`, CARD_SIZE - 84, 128);
  }
  ctx.restore();

  // Footer bawah
  ctx.save();
  ctx.fillStyle = '#78716c';
  ctx.font = '500 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(SITE_CONFIG.shareFooter, CARD_SIZE / 2, CARD_SIZE - 72);
  ctx.restore();
}

function drawScoreStamp(ctx, cx, cy, score, label = 'SKOR') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.14);

  ctx.beginPath();
  ctx.arc(0, 0, 58, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(250, 245, 232, 0.94)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#b91c1c';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 50, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(185, 28, 28, 0.55)';
  ctx.stroke();

  ctx.fillStyle = '#b91c1c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 14px "JetBrains Mono", monospace';
  ctx.fillText(label, 0, -20);

  ctx.font = '800 32px "JetBrains Mono", monospace';
  ctx.fillText(`${score}%`, 0, 12);
  ctx.restore();
}

function drawUserStrokes(ctx, strokes, offsetX, offsetY, targetSize) {
  const ratio = targetSize / SOURCE_PAPER_SIZE;

  for (const points of strokes) {
    if (!points || points.length < 2) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1c1917';

    const total = points.length;
    for (let i = 1; i < total; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const px = offsetX + prev.x * ratio;
      const py = offsetY + prev.y * ratio;
      const cx = offsetX + curr.x * ratio;
      const cy = offsetY + curr.y * ratio;
      const midX = (px + cx) / 2;
      const midY = (py + cy) / 2;

      let taperFactor = 1;
      if (total > 6) {
        if (i < 3) taperFactor = 0.72 + (i / 3) * 0.28;
        else if (i > total - 6) taperFactor = Math.max(0.35, (total - i) / 6);
      }

      ctx.beginPath();
      ctx.lineWidth = (curr.width || 16) * ratio * taperFactor;
      ctx.moveTo(px, py);
      ctx.quadraticCurveTo(px, py, midX, midY);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function wrapTextLines(ctx, text, maxWidth) {
  const words = text.split(' ');
  const lines = [];
  let line = '';

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function downloadWritingCard({
  char,
  romaji,
  meaning = '',
  modeLabel = 'DOJO TULIS UDARA',
  score = 100,
  speakScore = null,
  combinedScore = null,
  strokes = [],
  streak = 0,
}) {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = CARD_SIZE;
  canvas.height = CARD_SIZE;
  const ctx = canvas.getContext('2d');

  drawWashiBase(ctx, streak);

  // Label mode di atas kertas
  ctx.fillStyle = '#57534e';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(modeLabel, CARD_SIZE / 2, 188);

  // Lembar kertas kaligrafi persegi di tengah
  const paperSize = 510;
  const paperX = (CARD_SIZE - paperSize) / 2;
  const paperY = 212;

  ctx.save();
  ctx.fillStyle = '#faf5e8';
  ctx.shadowColor = 'rgba(28, 25, 23, 0.08)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillRect(paperX, paperY, paperSize, paperSize);
  ctx.restore();

  ctx.strokeStyle = '#cbbca3';
  ctx.lineWidth = 2;
  ctx.strokeRect(paperX, paperY, paperSize, paperSize);

  // Kotak genkouyoushi di dalam kertas
  const gridSize = paperSize * 0.84;
  const gridX = paperX + (paperSize - gridSize) / 2;
  const gridY = paperY + (paperSize - gridSize) / 2;

  ctx.save();
  ctx.strokeStyle = 'rgba(185, 28, 28, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(gridX, gridY, gridSize, gridSize);

  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = 'rgba(185, 28, 28, 0.16)';
  ctx.beginPath();
  ctx.moveTo(gridX + gridSize / 2, gridY);
  ctx.lineTo(gridX + gridSize / 2, gridY + gridSize);
  ctx.moveTo(gridX, gridY + gridSize / 2);
  ctx.lineTo(gridX + gridSize, gridY + gridSize / 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // Render goresan asli tulisan tangan pengguna (atau fallback font jika kosong)
  if (strokes && strokes.length > 0) {
    drawUserStrokes(ctx, strokes, paperX, paperY, paperSize);
  } else {
    ctx.fillStyle = '#1c1917';
    ctx.font = '700 320px "Shippori Mincho", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(char, CARD_SIZE / 2, paperY + paperSize / 2 + 12);
  }

  // Stempel merah nilai di sudut kanan bawah kertas
  const finalScore = combinedScore !== null ? combinedScore : score;
  drawScoreStamp(ctx, paperX + paperSize - 42, paperY + paperSize - 42, finalScore, 'LULUS');

  // Detail huruf di bawah kertas
  ctx.textAlign = 'center';
  ctx.fillStyle = '#1c1917';
  ctx.font = '800 44px "Shippori Mincho", serif';
  const titleLine = meaning ? `${char}  (${romaji})  |  ${meaning}` : `${char}  (${romaji})`;
  ctx.fillText(titleLine, CARD_SIZE / 2, 792);

  // Rincian skor
  ctx.fillStyle = '#57534e';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  if (combinedScore !== null) {
    const speakPart = speakScore !== null ? `Bicara ${speakScore}%` : 'Bicara dilewati';
    ctx.fillText(`${speakPart}  |  Tulis Udara ${score}%  |  Gabungan ${combinedScore}%`, CARD_SIZE / 2, 845);
  } else {
    ctx.fillText(`Ditulis di udara lewat kamera laptop  |  Akurasi ${score}%`, CARD_SIZE / 2, 845);
  }

  const safeName = romaji.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  triggerDownload(canvas, `kanavoice-tulis-${safeName}.png`);
}

export async function downloadSpeakingCard({
  phrase,
  langKey = 'en',
  score = 100,
  streak = 0,
}) {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = CARD_SIZE;
  canvas.height = CARD_SIZE;
  const ctx = canvas.getContext('2d');

  drawWashiBase(ctx, streak);

  const langLabel = langKey === 'ja' ? 'STUDIO BICARA | BAHASA JEPANG' : 'STUDIO BICARA | BAHASA INGGRIS';
  ctx.fillStyle = '#57534e';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${langLabel} | ${phrase.category.toUpperCase()}`, CARD_SIZE / 2, 210);

  // Kartu kutipan tengah
  const boxX = 96;
  const boxY = 248;
  const boxW = CARD_SIZE - 192;
  const boxH = 510;

  ctx.save();
  ctx.fillStyle = '#faf5e8';
  ctx.shadowColor = 'rgba(28, 25, 23, 0.08)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.restore();

  ctx.strokeStyle = '#cbbca3';
  ctx.lineWidth = 2;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  // Garis aksen kiri vermilion
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(boxX, boxY, 8, boxH);

  // Teks target dengan wrap otomatis
  ctx.fillStyle = '#1c1917';
  ctx.textAlign = 'center';
  ctx.font =
    langKey === 'ja'
      ? '700 48px "Shippori Mincho", serif'
      : '700 44px "Plus Jakarta Sans", sans-serif';

  const lines =
    langKey === 'ja'
      ? [phrase.text]
      : wrapTextLines(ctx, phrase.text, boxW - 110);

  const startY = boxY + 170 - (lines.length - 1) * 28;
  lines.forEach((line, idx) => {
    ctx.fillText(line, CARD_SIZE / 2, startY + idx * 60);
  });

  if (phrase.romaji) {
    ctx.fillStyle = '#57534e';
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(phrase.romaji, CARD_SIZE / 2, startY + lines.length * 60 + 26);
  }

  ctx.fillStyle = '#44403c';
  ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`"${phrase.meaning}"`, CARD_SIZE / 2, boxY + boxH - 96);

  drawScoreStamp(ctx, boxX + boxW - 56, boxY + boxH - 56, score, 'SUARA');

  ctx.fillStyle = '#57534e';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`Latihan Shadowing Mikrofon  |  Kecocokan ${score}%`, CARD_SIZE / 2, 835);

  triggerDownload(canvas, `kanavoice-bicara-${phrase.id}.png`);
}
