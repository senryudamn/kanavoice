const EN_CONTRACTIONS = {
  "i'm": 'i am',
  "you're": 'you are',
  "we're": 'we are',
  "they're": 'they are',
  "it's": 'it is',
  "that's": 'that is',
  "what's": 'what is',
  "where's": 'where is',
  "don't": 'do not',
  "doesn't": 'does not',
  "can't": 'cannot',
  "won't": 'will not',
};

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function normalizeEnglish(text) {
  let clean = text
    .toLowerCase()
    .replace(/[.,!?;:"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  Object.entries(EN_CONTRACTIONS).forEach(([shortForm, fullForm]) => {
    clean = clean.replace(new RegExp(`\\b${shortForm}\\b`, 'g'), fullForm);
  });

  return clean;
}

function normalizeJapanese(text) {
  return text
    .replace(/[\s、。！？,.!?・ー「」『』()]/g, '')
    .trim();
}

function evaluateEnglishSingle(spoken, targetText) {
  const displayWords = targetText.split(/\s+/);
  const targetTokens = normalizeEnglish(targetText).split(' ').filter(Boolean);
  const spokenTokens = normalizeEnglish(spoken).split(' ').filter(Boolean);

  if (spokenTokens.length === 0) {
    return {
      score: 0,
      passed: false,
      tokens: displayWords.map((w) => ({ label: w, matched: false })),
      matchedTranscript: spoken,
    };
  }

  let searchStart = 0;
  let matchedCount = 0;

  const tokens = displayWords.map((rawWord) => {
    const cleanWord = normalizeEnglish(rawWord);
    const parts = cleanWord.split(' ').filter(Boolean);
    let foundAll = true;

    for (const part of parts) {
      let foundIdx = -1;
      for (let i = searchStart; i < spokenTokens.length; i++) {
        const dist = levenshtein(part, spokenTokens[i]);
        const allowedDist = part.length >= 5 ? 1 : 0;
        if (dist <= allowedDist) {
          foundIdx = i;
          break;
        }
      }

      if (foundIdx !== -1) {
        searchStart = foundIdx + 1;
      } else {
        // Cek ulang di seluruh kalimat jika urutan sedikit bergeser
        const anywhere = spokenTokens.some((tok) => {
          const dist = levenshtein(part, tok);
          return dist <= (part.length >= 5 ? 1 : 0);
        });
        if (!anywhere) foundAll = false;
      }
    }

    if (foundAll) matchedCount += 1;
    return { label: rawWord, matched: foundAll };
  });

  const wordRatio = matchedCount / Math.max(displayWords.length, 1);
  const charDist = levenshtein(targetTokens.join(' '), spokenTokens.join(' '));
  const maxChars = Math.max(targetTokens.join(' ').length, spokenTokens.join(' ').length, 1);
  const charRatio = Math.max(0, 1 - charDist / maxChars);

  const score = Math.round((wordRatio * 0.72 + charRatio * 0.28) * 100);
  return {
    score,
    passed: score >= 78,
    tokens,
    matchedTranscript: spoken,
  };
}

function evaluateJapaneseSingle(spoken, phrase) {
  const cleanSpoken = normalizeJapanese(spoken);
  const variants = phrase.acceptedVariants || [phrase.text];

  if (!cleanSpoken) {
    return {
      score: 0,
      passed: false,
      tokens: [...phrase.text].map((ch) => ({ label: ch, matched: false })),
      matchedTranscript: spoken,
    };
  }

  let bestScore = -1;
  let bestVariant = normalizeJapanese(phrase.text);

  for (const variant of variants) {
    const cleanTarget = normalizeJapanese(variant);
    const dist = levenshtein(cleanSpoken, cleanTarget);
    const maxLen = Math.max(cleanSpoken.length, cleanTarget.length, 1);
    const similarity = Math.max(0, Math.round((1 - dist / maxLen) * 100));

    if (similarity > bestScore) {
      bestScore = similarity;
      bestVariant = cleanTarget;
    }
  }

  // Sorot karakter yang terdeteksi pada varian terbaik
  const spokenChars = [...cleanSpoken];
  let cursor = 0;
  const tokens = [...bestVariant].map((ch) => {
    let found = false;
    for (let i = cursor; i < spokenChars.length; i++) {
      if (spokenChars[i] === ch) {
        cursor = i + 1;
        found = true;
        break;
      }
    }
    return { label: ch, matched: found };
  });

  return {
    score: bestScore,
    passed: bestScore >= 75,
    tokens,
    matchedTranscript: spoken,
  };
}

export function evaluateSpeechAlternatives(alternatives, phrase, langKey) {
  const list = alternatives.length > 0 ? alternatives : [''];
  let bestResult = null;

  for (const alt of list) {
    const res =
      langKey === 'en'
        ? evaluateEnglishSingle(alt, phrase.text)
        : evaluateJapaneseSingle(alt, phrase);

    if (!bestResult || res.score > bestResult.score) {
      bestResult = res;
    }
  }

  return bestResult;
}

export function speakReference(text, langCode, rate = 1.0) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = langCode;
  utterance.rate = rate;

  const voices = window.speechSynthesis.getVoices();
  const preferredVoice =
    voices.find((v) => v.lang.toLowerCase() === langCode.toLowerCase()) ||
    voices.find((v) => v.lang.toLowerCase().startsWith(langCode.slice(0, 2).toLowerCase()));

  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }

  window.speechSynthesis.speak(utterance);
  return true;
}

// Estimasi frekuensi dasar (Hz) ringan menggunakan autokorelasi untuk visualisasi intonasi
export function estimatePitchHz(timeDomainFloat, sampleRate) {
  let rms = 0;
  for (let i = 0; i < timeDomainFloat.length; i++) {
    rms += timeDomainFloat[i] * timeDomainFloat[i];
  }
  rms = Math.sqrt(rms / timeDomainFloat.length);
  if (rms < 0.015) return null;

  const minLag = Math.floor(sampleRate / 450); // ~450 Hz
  const maxLag = Math.min(Math.floor(sampleRate / 75), timeDomainFloat.length - 1); // ~75 Hz

  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    for (let i = 0; i < timeDomainFloat.length - lag; i++) {
      corr += timeDomainFloat[i] * timeDomainFloat[i + lag];
    }
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag === -1 || bestCorr < 0.01) return null;
  return Math.round(sampleRate / bestLag);
}
