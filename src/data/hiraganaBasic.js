// Koordinat memakai sistem viewBox standar KanjiVG (0 sampai 109)
export const HIRAGANA_BASIC = [
  {
    char: 'あ',
    romaji: 'a',
    strokes: [
      {
        d: 'M 24.5,33.5 C 38,33.5 55,31 68.5,27.5',
        labelPos: { x: 16, y: 33 },
        hint: 'Tarik mendatar dari kiri ke kanan di bagian atas',
      },
      {
        d: 'M 47.5,14.5 C 46.5,28 43.5,56 44.5,79',
        labelPos: { x: 56, y: 15 },
        hint: 'Tarik vertikal dari atas ke bawah melewati garis pertama',
      },
      {
        d: 'M 64,45 C 57,62 42,81 29,81 C 20,81 20,66 34,54 C 48,43 72,44 82,57 C 90,68 83,86 58,92',
        labelPos: { x: 73, y: 42 },
        hint: 'Turun ke kiri bawah, putar naik, lalu melengkung besar ke kanan bawah',
      },
    ],
  },
  {
    char: 'い',
    romaji: 'i',
    strokes: [
      {
        d: 'M 23,28 C 21,46 23,69 32,79 C 37,84 42,76 47,66',
        labelPos: { x: 15, y: 26 },
        hint: 'Tarik turun di sisi kiri lalu sedikit mengait ke kanan atas',
      },
      {
        d: 'M 72,31 C 80,41 85,54 84,68',
        labelPos: { x: 81, y: 27 },
        hint: 'Tarik garis lengkung pendek di sisi kanan dari atas ke bawah',
      },
    ],
  },
  {
    char: 'う',
    romaji: 'u',
    strokes: [
      {
        d: 'M 42,16 C 49,19 56,21 64,22',
        labelPos: { x: 34, y: 15 },
        hint: 'Buat garis pendek miring ke kanan di bagian paling atas',
      },
      {
        d: 'M 31,46 C 42,41 59,34 69,41 C 78,48 73,74 44,91',
        labelPos: { x: 22, y: 46 },
        hint: 'Naik melengkung ke kanan lalu turun menyapu ke kiri bawah',
      },
    ],
  },
  {
    char: 'え',
    romaji: 'e',
    strokes: [
      {
        d: 'M 40,17 C 47,19 54,21 62,23',
        labelPos: { x: 32, y: 16 },
        hint: 'Buat goresan pendek di bagian atas dari kiri ke kanan',
      },
      {
        d: 'M 28,44 C 41,42 54,39 65,37 C 54,50 38,67 24,81 C 36,70 46,61 52,62 C 58,63 55,78 62,82 C 69,86 78,83 85,81',
        labelPos: { x: 19, y: 44 },
        hint: 'Ke kanan, serong ke kiri bawah, naik sedikit ke tengah, lalu turun ke kanan',
      },
    ],
  },
  {
    char: 'お',
    romaji: 'o',
    strokes: [
      {
        d: 'M 23,35 C 34,34 46,32 57,29',
        labelPos: { x: 15, y: 35 },
        hint: 'Tarik garis mendatar pendek dari kiri ke kanan',
      },
      {
        d: 'M 41,15 C 40,34 40,62 41,77 C 41,85 26,84 24,74 C 22,63 39,51 58,49 C 76,47 86,59 81,73 C 77,83 66,87 56,88',
        labelPos: { x: 49, y: 15 },
        hint: 'Turun lurus, putar kecil di kiri bawah, lalu melengkung lebar ke kanan bawah',
      },
      {
        d: 'M 73,25 C 79,28 83,31 87,36',
        labelPos: { x: 81, y: 20 },
        hint: 'Akhiri dengan goresan pendek di pojok kanan atas',
      },
    ],
  },
];
