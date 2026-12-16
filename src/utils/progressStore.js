const STORAGE_KEY = 'kanavoice_progress_v1';

function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateKey(d);
}

function createEmptyProgress() {
  return {
    streak: 0,
    lastActiveDate: null,
    todayDate: getLocalDateKey(),
    todayCount: 0,
    chars: {},
    phrases: {},
    challenges: {},
  };
}

function sanitizeProgress(parsed) {
  const today = getLocalDateKey();
  const yesterday = getYesterdayKey();
  const lastActive = typeof parsed?.lastActiveDate === 'string' ? parsed.lastActiveDate : null;

  const validStreak =
    lastActive === today || lastActive === yesterday ? Number(parsed?.streak) || 0 : 0;

  return {
    streak: Math.max(0, validStreak),
    lastActiveDate: lastActive,
    todayDate: today,
    todayCount: parsed?.todayDate === today ? Math.max(0, Number(parsed?.todayCount) || 0) : 0,
    chars: parsed?.chars && typeof parsed.chars === 'object' ? parsed.chars : {},
    phrases: parsed?.phrases && typeof parsed.phrases === 'object' ? parsed.phrases : {},
    challenges:
      parsed?.challenges && typeof parsed.challenges === 'object' ? parsed.challenges : {},
  };
}

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyProgress();
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return createEmptyProgress();
  }
}

function saveProgress(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Abaikan jika localStorage penuh atau diblokir browser
  }
  return data;
}

function touchActivity(progress) {
  const today = getLocalDateKey();
  const yesterday = getYesterdayKey();

  let nextStreak = progress.streak || 0;
  if (progress.lastActiveDate === today) {
    nextStreak = Math.max(1, nextStreak);
  } else if (progress.lastActiveDate === yesterday) {
    nextStreak = nextStreak + 1;
  } else {
    nextStreak = 1;
  }

  const nextTodayCount =
    progress.todayDate === today ? (progress.todayCount || 0) + 1 : 1;

  return {
    ...progress,
    streak: nextStreak,
    lastActiveDate: today,
    todayDate: today,
    todayCount: nextTodayCount,
  };
}

export function recordCharPractice(current, char, score) {
  const prev = current.chars[char] || { bestScore: 0, attempts: 0, mastered: false };
  const bestScore = Math.max(prev.bestScore, score);
  const next = touchActivity({
    ...current,
    chars: {
      ...current.chars,
      [char]: {
        bestScore,
        attempts: prev.attempts + 1,
        mastered: bestScore >= 75,
        lastPracticed: getLocalDateKey(),
      },
    },
  });
  return saveProgress(next);
}

export function recordPhrasePractice(current, phraseId, score) {
  const prev = current.phrases[phraseId] || { bestScore: 0, attempts: 0, mastered: false };
  const bestScore = Math.max(prev.bestScore, score);
  const next = touchActivity({
    ...current,
    phrases: {
      ...current.phrases,
      [phraseId]: {
        bestScore,
        attempts: prev.attempts + 1,
        mastered: bestScore >= 78,
        lastPracticed: getLocalDateKey(),
      },
    },
  });
  return saveProgress(next);
}

export function recordChallengePractice(
  current,
  char,
  speakScore,
  writeScore,
  combinedScore
) {
  const prev = current.challenges[char] || {
    bestScore: 0,
    attempts: 0,
    mastered: false,
  };
  const bestScore = Math.max(prev.bestScore, combinedScore);

  const prevChar = current.chars[char] || { bestScore: 0, attempts: 0, mastered: false };
  const bestCharScore = Math.max(prevChar.bestScore, writeScore);

  const next = touchActivity({
    ...current,
    chars: {
      ...current.chars,
      [char]: {
        bestScore: bestCharScore,
        attempts: prevChar.attempts + 1,
        mastered: bestCharScore >= 75,
        lastPracticed: getLocalDateKey(),
      },
    },
    challenges: {
      ...current.challenges,
      [char]: {
        bestScore,
        lastSpeakScore: speakScore,
        lastWriteScore: writeScore,
        attempts: prev.attempts + 1,
        mastered: bestScore >= 75,
        lastPracticed: getLocalDateKey(),
      },
    },
  });
  return saveProgress(next);
}

export function clearAllProgress() {
  const empty = createEmptyProgress();
  return saveProgress(empty);
}

export function exportProgressJson(progress) {
  const payload = {
    app: 'KanaVoice',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: progress,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `kanavoice-progres-${getLocalDateKey()}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importProgressJson(rawText) {
  const parsed = JSON.parse(rawText);
  const candidate = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;

  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Format file cadangan tidak valid.');
  }

  const hasValidKeys =
    'chars' in candidate || 'phrases' in candidate || 'challenges' in candidate;
  if (!hasValidKeys) {
    throw new Error('File JSON ini bukan cadangan progres KanaVoice.');
  }

  const restored = sanitizeProgress(candidate);
  return saveProgress(restored);
}

export function countMasteredChars(progress, list) {
  return list.reduce((acc, item) => acc + (progress.chars[item.char]?.mastered ? 1 : 0), 0);
}

export function countMasteredPhrases(progress, list) {
  return list.reduce((acc, item) => acc + (progress.phrases[item.id]?.mastered ? 1 : 0), 0);
}
