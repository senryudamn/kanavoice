import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const HIRAGANA = [
  ['あ','a'],['い','i'],['う','u'],['え','e'],['お','o'],
  ['か','ka'],['き','ki'],['く','ku'],['け','ke'],['こ','ko'],
  ['さ','sa'],['し','shi'],['す','su'],['せ','se'],['そ','so'],
  ['た','ta'],['ち','chi'],['つ','tsu'],['て','te'],['と','to'],
  ['な','na'],['に','ni'],['ぬ','nu'],['ね','ne'],['の','no'],
  ['は','ha'],['ひ','hi'],['ふ','fu'],['へ','he'],['ほ','ho'],
  ['ま','ma'],['み','mi'],['む','mu'],['め','me'],['も','mo'],
  ['や','ya'],['ゆ','yu'],['よ','yo'],
  ['ら','ra'],['り','ri'],['る','ru'],['れ','re'],['ろ','ro'],
  ['わ','wa'],['を','wo'],['ん','n'],
];

const KATAKANA = [
  ['ア','a'],['イ','i'],['ウ','u'],['エ','e'],['オ','o'],
  ['カ','ka'],['キ','ki'],['ク','ku'],['ケ','ke'],['コ','ko'],
  ['サ','sa'],['シ','shi'],['ス','su'],['セ','se'],['ソ','so'],
  ['タ','ta'],['チ','chi'],['ツ','tsu'],['テ','te'],['ト','to'],
  ['ナ','na'],['ニ','ni'],['ヌ','nu'],['ネ','ne'],['ノ','no'],
  ['ハ','ha'],['ヒ','hi'],['フ','fu'],['ヘ','he'],['ホ','ho'],
  ['マ','ma'],['ミ','mi'],['ム','mu'],['メ','me'],['モ','mo'],
  ['ヤ','ya'],['ユ','yu'],['ヨ','yo'],
  ['ラ','ra'],['リ','ri'],['ル','ru'],['レ','re'],['ロ','ro'],
  ['ワ','wa'],['ヲ','wo'],['ン','n'],
];

const KANJI_N5 = [
  { char: '一', romaji: 'ichi', reading: 'いち', meaning: 'Satu', acceptedVariants: ['いち', '一', '1', '位置'] },
  { char: '二', romaji: 'ni', reading: 'に', meaning: 'Dua', acceptedVariants: ['に', '二', '2', '荷'] },
  { char: '三', romaji: 'san', reading: 'さん', meaning: 'Tiga', acceptedVariants: ['さん', '三', '3'] },
  { char: '四', romaji: 'yon', reading: 'よん', meaning: 'Empat', acceptedVariants: ['よん', 'し', '四', '4'] },
  { char: '五', romaji: 'go', reading: 'ご', meaning: 'Lima', acceptedVariants: ['ご', '五', '5', '後'] },
  { char: '人', romaji: 'hito', reading: 'ひと', meaning: 'Orang', acceptedVariants: ['ひと', '人', 'ヒト'] },
  { char: '口', romaji: 'kuchi', reading: 'くち', meaning: 'Mulut', acceptedVariants: ['くち', '口', 'クチ'] },
  { char: '目', romaji: 'me', reading: 'め', meaning: 'Mata', acceptedVariants: ['め', '目', 'メ', '芽'] },
  { char: '手', romaji: 'te', reading: 'て', meaning: 'Tangan', acceptedVariants: ['て', '手', 'テ'] },
  { char: '日', romaji: 'hi / nichi', reading: 'ひ', meaning: 'Matahari / Hari', acceptedVariants: ['ひ', 'にち', '日', '火', 'ヒ'] },
  { char: '月', romaji: 'tsuki', reading: 'つき', meaning: 'Bulan', acceptedVariants: ['つき', '月', 'ツキ', '次'] },
  { char: '火', romaji: 'hi', reading: 'ひ', meaning: 'Api', acceptedVariants: ['ひ', '火', '日', 'ヒ'] },
  { char: '水', romaji: 'mizu', reading: 'みず', meaning: 'Air', acceptedVariants: ['みず', '水', 'ミズ'] },
  { char: '木', romaji: 'ki', reading: 'き', meaning: 'Pohon / Kayu', acceptedVariants: ['き', '木', '気', 'キ'] },
  { char: '山', romaji: 'yama', reading: 'やま', meaning: 'Gunung', acceptedVariants: ['やま', '山', 'ヤマ'] },
  { char: '川', romaji: 'kawa', reading: 'かわ', meaning: 'Sungai', acceptedVariants: ['かわ', '川', '皮', 'カワ'] },
  { char: '田', romaji: 'ta', reading: 'た', meaning: 'Sawah', acceptedVariants: ['た', '田', 'タ', '多'] },
  { char: '力', romaji: 'chikara', reading: 'ちから', meaning: 'Tenaga / Kekuatan', acceptedVariants: ['ちから', '力', 'チカラ'] },
  { char: '大', romaji: 'ookii / dai', reading: 'おおきい', meaning: 'Besar', acceptedVariants: ['おおきい', '大きい', 'だい', '大'] },
  { char: '小', romaji: 'chiisai / shou', reading: 'ちいさい', meaning: 'Kecil', acceptedVariants: ['ちいさい', '小さい', 'しょう', '小'] },
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function charToHex(char) {
  return char.codePointAt(0).toString(16).padStart(5, '0');
}

async function fetchSvg(hex) {
  const urls = [
    `https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@master/kanji/${hex}.svg`,
    `https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${hex}.svg`,
  ];

  for (const url of urls) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url);
        if (res.ok) return await res.text();
      } catch {
        // Coba sumber berikutnya
      }
    }
  }
  throw new Error(`Gagal mengunduh SVG KanjiVG untuk kode ${hex}`);
}

function parseKanjiVgSvg(svgText) {
  const strokeItems = [];
  const pathTagRegex = /<path\b[^>]*>/g;
  let match;

  while ((match = pathTagRegex.exec(svgText)) !== null) {
    const tag = match[0];
    const idMatch = tag.match(/id="kvg:[0-9a-f]+-s(\d+)"/i);
    const dMatch = tag.match(/\bd="([^"]+)"/);
    if (idMatch && dMatch) {
      strokeItems.push({
        order: Number(idMatch[1]),
        d: dMatch[1].trim(),
      });
    }
  }

  strokeItems.sort((a, b) => a.order - b.order);

  // Ambil koordinat angka urutan resmi dari grup StrokeNumbers KanjiVG
  const numberPosMap = new Map();
  const textRegex =
    /<text\b[^>]*transform="matrix\([^"]*?\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\)"[^>]*>\s*(\d+)\s*<\/text>/g;

  while ((match = textRegex.exec(svgText)) !== null) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    const order = Number(match[3]);
    numberPosMap.set(order, {
      x: Number(clamp(x + 2, 7, 102).toFixed(1)),
      y: Number(clamp(y - 3, 7, 102).toFixed(1)),
    });
  }

  return strokeItems.map((item) => {
    let labelPos = numberPosMap.get(item.order);
    if (!labelPos) {
      const startMatch = item.d.match(/M\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/i);
      const sx = startMatch ? Number(startMatch[1]) : 54;
      const sy = startMatch ? Number(startMatch[2]) : 54;
      labelPos = {
        x: Number(clamp(sx, 7, 102).toFixed(1)),
        y: Number(clamp(sy, 7, 102).toFixed(1)),
      };
    }
    return {
      d: item.d,
      labelPos,
    };
  });
}

async function processBatch(items, mapper, batchSize = 8) {
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    const chunkRes = await Promise.all(chunk.map(mapper));
    results.push(...chunkRes);
  }
  return results;
}

async function main() {
  console.log('Mengunduh data KanjiVG (46 Hiragana, 46 Katakana, 20 Kanji N5)...');

  const hiragana = await processBatch(HIRAGANA, async ([char, romaji]) => {
    const svg = await fetchSvg(charToHex(char));
    return { char, romaji, category: 'hiragana', strokes: parseKanjiVgSvg(svg) };
  });
  console.log(`Selesai Hiragana: ${hiragana.length} huruf`);

  const katakana = await processBatch(KATAKANA, async ([char, romaji]) => {
    const svg = await fetchSvg(charToHex(char));
    return { char, romaji, category: 'katakana', strokes: parseKanjiVgSvg(svg) };
  });
  console.log(`Selesai Katakana: ${katakana.length} huruf`);

  const kanjiN5 = await processBatch(KANJI_N5, async (item) => {
    const svg = await fetchSvg(charToHex(item.char));
    return { ...item, category: 'kanji', strokes: parseKanjiVgSvg(svg) };
  });
  console.log(`Selesai Kanji N5: ${kanjiN5.length} huruf`);

  const outDir = path.resolve('src/data');
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, 'japaneseChars.json');

  await writeFile(
    outPath,
    JSON.stringify({ hiragana, katakana, kanjiN5 }),
    'utf8'
  );

  console.log(`Berhasil disimpan ke ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
