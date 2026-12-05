import { normalizeMastery, canonicalMastery, readMasteryFromStorage, readProgressKey, storedProgressLessonId, MASTERY_KEY } from "./medals.js";

export const GUEST_OWNER_KEY = "duojazz.guestProgressOwner.v1";

// Called under a browser lock. Keep the source intact and claim it before
// importing, so retries are safe and another account never inherits it.
export function claimGuestProgress(userId, storage = undefined) {
  try {
    storage ??= globalThis.localStorage;
    const owner = storage.getItem(GUEST_OWNER_KEY);
    if (owner && owner !== userId) return [];
    const rows = progressRows(readMasteryFromStorage(MASTERY_KEY, storage), userId);
    if (rows.length && !owner) storage.setItem(GUEST_OWNER_KEY, userId);
    return rows;
  } catch {
    return []; // Preserve the source when it cannot be safely claimed.
  }
}

export function progressRows(mastery, userId) {
  return Object.entries(normalizeMastery(mastery).lessons).flatMap(([lesson_id, lesson]) =>
    ["passedKeys", "learnedKeys"].flatMap(kind => lesson[kind].map(key_id =>
      ({ user_id: userId, lesson_id: storedProgressLessonId(lesson_id), key_id, kind }))));
}

const DYNAMIC_LESSON_ID = /^(?:tones-chart-|practice-|apply-)/;

export function mergeProgress(mastery, rows) {
  const next = normalizeMastery(mastery);
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== "object") continue;
    const { kind } = row;
    if (kind !== "passedKeys" && kind !== "learnedKeys") continue;
    const [lesson_id, key_id] = readProgressKey(row.lesson_id, row.key_id);
    if (typeof lesson_id !== "string" || !lesson_id) continue;
    if (!next.lessons[lesson_id]) {
      if (!DYNAMIC_LESSON_ID.test(lesson_id)) continue;
      next.lessons[lesson_id] = { passedKeys: [], learnedKeys: [] };
    }
    const keys = next.lessons[lesson_id][kind];
    if (Array.isArray(keys) && !keys.includes(key_id)) keys.push(key_id);
  }
  return canonicalMastery(next);
}
