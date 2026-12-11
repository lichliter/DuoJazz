import { storageWarning } from "./storage.js";
import test from "node:test";
import assert from "node:assert/strict";
import { progressRows, mergeProgress, claimGuestProgress, GUEST_OWNER_KEY } from "./cloud-progress.js";
import { emptyMastery, compactMastery, normalizeMastery, recordQuizPass, recordLearnPass, setMasteryAccount, saveMastery, loadMastery, pruneMasteryJournal } from "./medals.js";
import { googleOptions, authReturnUrl, accountInitials } from "./account.js";

test("guest migration is repeatable for its owner and never shared with another account", () => {
  const guest = recordQuizPass(emptyMastery(), "master-lick", "C");
  const values = new Map([["duojazz-mastery-v1", JSON.stringify(guest)]]);
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  const first = claimGuestProgress("user-a", storage);
  assert.equal(first.length, 1);
  assert.equal(values.get(GUEST_OWNER_KEY), "user-a");
  assert.deepEqual(claimGuestProgress("user-a", storage), first);
  assert.deepEqual(claimGuestProgress("user-b", storage), []);
  assert.equal(values.get("duojazz-mastery-v1"), JSON.stringify(guest));
});

test("failed migration ownership write preserves guest progress without importing it", () => {
  const guest = JSON.stringify(recordQuizPass(emptyMastery(), "master-lick", "C"));
  const storage = { getItem: key => key === "duojazz-mastery-v1" ? guest : null, setItem() { throw new Error("full"); } };
  assert.deepEqual(claimGuestProgress("user-a", storage), []);
});

test("confirmation redirects keep the app path and strip auth state and tokens", () => {
  assert.equal(authReturnUrl("https://example.com/DuoJazz/?auth=signup&code=secret#token"), "https://example.com/DuoJazz/");
});

test("initials use email name segments without exposing the email in the header", () => {
  assert.equal(accountInitials("brian.lichliter"), "BL");
  assert.equal(accountInitials("Alex Rivera"), "AR");
});

test("device progress merges without losing passes or inflating medals", () => {
  const first = recordQuizPass(emptyMastery(), "master-lick", "C");
  const second = recordQuizPass(emptyMastery(), "master-lick", "G");
  const rows = progressRows(second, "user-a");
  const merged = mergeProgress(first, rows);
  assert.equal(merged.modules.cmar.masteredKeys.length, 2);
  assert.deepEqual(mergeProgress(merged, rows), merged);
  assert.equal(merged.modules.cmar.medal, "bronze");
});

test("Learn credit does not become Master credit", () => {
  const source = recordLearnPass(emptyMastery(), "learn-lick", "C");
  const merged = mergeProgress(emptyMastery(), progressRows(source, "user-a"));
  assert.equal(merged.modules.cmar.masteredKeys.length, 0);
  assert.equal(merged.lessons["learn-lick"].learnedKeys.length, 1);
});

test("guest and account caches remain separate", () => {
  const original = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  try {
    setMasteryAccount(null);
    saveMastery(recordQuizPass(emptyMastery(), "master-lick", "C"));
    setMasteryAccount("user-a");
    assert.equal(loadMastery().masteredKeys.length, 0);
    saveMastery(recordQuizPass(emptyMastery(), "master-lick", "G"));
    setMasteryAccount("user-b");
    assert.equal(loadMastery().masteredKeys.length, 0);
    setMasteryAccount(null);
    assert.equal(loadMastery().masteredKeys.length, 1);
  } finally { globalThis.localStorage = original; setMasteryAccount(null); }
});

test("Google requests identity scopes only, without offline access", () => {
  assert.deepEqual(googleOptions("https://example.com/DuoJazz/"), {
    provider: "google", options: { scopes: "openid email profile", redirectTo: "https://example.com/DuoJazz/" },
  });
});

test('offline passes survive a stale tab and even a stale snapshot overwrite', () => {
  const original = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  };
  try {
    setMasteryAccount('journal-test');
    const a = recordQuizPass(emptyMastery(), 'master-lick', 'C');
    const b = recordQuizPass(emptyMastery(), 'master-lick', 'G');
    saveMastery(a); saveMastery(b);
    // Simulate the last snapshot write from an overlapping stale tab.
    localStorage.setItem('duojazz-mastery-v1:journal-test', JSON.stringify(b));
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['C', 'G']);
  } finally { globalThis.localStorage = original; setMasteryAccount(null); }
});

test('opposite progress order converges to byte-identical snapshots', () => {
  let a = recordQuizPass(emptyMastery(), 'master-lick', 'C');
  let b = recordQuizPass(emptyMastery(), 'master-lick', 'G');
  for (let i = 0; i < 4; i++) {
    a = mergeProgress(a, progressRows(b, 'a'));
    b = mergeProgress(b, progressRows(a, 'a'));
    assert.equal(JSON.stringify(a), JSON.stringify(b));
  }
});

test('damaged progress fields are isolated and invalid keys never earn credit', () => {
  const progress = emptyMastery();
  progress.lessons['learn-lick'].passedKeys = 'damaged';
  progress.lessons['master-lick'].passedKeys = ['C', null, 'invalid', {}, 'G'];
  progress.masteredKeys = {};
  const result = mergeProgress(progress, [null, {}, { lesson_id: 'master-lick', kind: 'passedKeys', key_id: 'invalid' }]);
  assert.deepEqual(result.lessons['master-lick'].passedKeys, ['C', 'G']);
  assert.deepEqual(result.lessons['learn-lick'].passedKeys, []);
  assert.equal(result.modules.cmar.masteredKeys.length, 2);
});

test('a damaged journal record does not hide later passes and saving repairs its copy', () => {
  const original = globalThis.localStorage, values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  };
  try {
    setMasteryAccount('damaged-test');
    const prefix = 'duojazz-mastery-v1:damaged-test:earned:';
    const row = ['master-lick', 'passedKeys', 'C'], key = prefix + encodeURIComponent(JSON.stringify(row));
    values.set(key, '{');
    values.set(prefix + 'valid', JSON.stringify(['master-lick', 'passedKeys', 'G']));
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['G']);
    saveMastery(recordQuizPass(loadMastery(), 'master-lick', 'C'));
    assert.deepEqual(JSON.parse(values.get(key)), row);
    values.delete('duojazz-mastery-v1:damaged-test');
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['C', 'G']);
  } finally { globalThis.localStorage = original; setMasteryAccount(null); }
});

test('compact mastery stays sparse on disk, preserves schema, and prunes synced journal entries', () => {
  const original = globalThis.localStorage, values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  try {
    setMasteryAccount('compact-test');
    const learned = recordLearnPass(emptyMastery(), 'learn-lick', 'G');
    saveMastery(learned);
    const snapshot = values.get('duojazz-mastery-v1:compact-test');
    assert.ok(snapshot.length < 2048, `compact snapshot should be tiny, got ${snapshot.length} bytes`);
    const reloaded = normalizeMastery(JSON.parse(snapshot));
    assert.deepEqual(reloaded.lessons['learn-lick'].learnedKeys, ['G']);
    assert.deepEqual(reloaded.lessons['master-lick'].passedKeys, []);
    const earnedKeysBefore = [...values.keys()].filter(k => k.includes(':earned:'));
    assert.equal(earnedKeysBefore.length, 1);
    pruneMasteryJournal(progressRows(reloaded, 'compact-test'));
    const earnedKeysAfter = [...values.keys()].filter(k => k.includes(':earned:'));
    assert.equal(earnedKeysAfter.length, 0);
    assert.deepEqual(loadMastery().lessons['learn-lick'].learnedKeys, ['G']);
  } finally { globalThis.localStorage = original; setMasteryAccount(null); }
});

test('pruned earned keys stay gone across unchanged saves, and a new pass stays on its account', () => {
  const original = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const earned = account => [...values.keys()].filter(key => key.startsWith(`duojazz-mastery-v1:${account}:earned:`));
  try {
    setMasteryAccount('prune-user');
    saveMastery(recordQuizPass(emptyMastery(), 'master-lick', 'C'));
    assert.equal(earned('prune-user').length, 1);
    pruneMasteryJournal(progressRows(loadMastery(), 'prune-user'));
    assert.equal(earned('prune-user').length, 0);
    saveMastery(loadMastery());
    saveMastery(loadMastery());
    assert.equal(earned('prune-user').length, 0);
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['C']);
    saveMastery(recordQuizPass(loadMastery(), 'master-lick', 'G'));
    assert.equal(earned('prune-user').length, 1);
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['C', 'G']);
    setMasteryAccount('other-user');
    assert.equal(loadMastery().masteredKeys.length, 0);
    saveMastery(recordQuizPass(emptyMastery(), 'master-lick', 'D'));
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['D']);
    assert.equal(earned('other-user').length, 1);
    setMasteryAccount('prune-user');
    assert.deepEqual(loadMastery().lessons['master-lick'].passedKeys, ['C', 'G']);
    assert.equal(earned('prune-user').length, 1);
    saveMastery(loadMastery());
    assert.equal(earned('prune-user').length, 1);
  } finally {
    globalThis.localStorage = original;
    setMasteryAccount(null);
  }
});

test('guest progress migration includes earned-key journal entries even when snapshot is absent', () => {
  const values = new Map();
  const row = ['master-lick', 'passedKeys', 'F'];
  values.set('duojazz-mastery-v1:earned:' + encodeURIComponent(JSON.stringify(row)), JSON.stringify(row));
  const storage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
  };
  const claimed = claimGuestProgress('user-j', storage);
  assert.deepEqual(claimed, [{ user_id: 'user-j', lesson_id: 'master-lick', key_id: 'F', kind: 'passedKeys' }]);
});

test('Sextuplet Run upgrades minor-key snapshots, journals and remote rows exactly once', () => {
  const learn = 'south-of-the-river-opening-learn';
  const master = 'south-of-the-river-opening-master';
  const account = 'duojazz-mastery-v1:sextuplet';
  const snapshot = { schema: 2, lessons: { [learn]: { passedKeys: ['G'] } } };
  const journal = [master, 'learnedKeys', 'C'];
  const values = new Map([
    [account, JSON.stringify(snapshot)],
    [account + ':earned:' + encodeURIComponent(JSON.stringify(journal)), JSON.stringify(journal)],
  ]);
  const storage = {
    get length() { return values.size; }, key: i => [...values.keys()][i],
    getItem: key => values.get(key), setItem: (key, value) => values.set(key, value),
  };
  const original = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    setMasteryAccount('sextuplet');
    const remote = [
      { lesson_id: master, kind: 'passedKeys', key_id: 'G' },
      { lesson_id: master, kind: 'passedKeys', key_id: 'invalid' },
    ];
    const current = recordQuizPass(mergeProgress(loadMastery(), remote), master, 'G');
    saveMastery(current);
    const restored = loadMastery();
    assert.deepEqual(restored.lessons[learn].passedKeys, ['Bb']);
    assert.deepEqual(restored.lessons[master], { passedKeys: ['Bb', 'G'], learnedKeys: ['Eb'] });
    assert.deepEqual(restored.modules['south-of-the-river-opening'].masteredKeys.sort(), ['Bb', 'G']);
    const uploaded = progressRows(restored, 'sextuplet');
    assert.ok(uploaded.every(row => row.lesson_id.endsWith(':major')));
    const fresh = mergeProgress(emptyMastery(), [...uploaded, ...remote, ...uploaded]);
    assert.deepEqual(fresh.lessons[master], restored.lessons[master]);
    assert.deepEqual(fresh.lessons[learn], restored.lessons[learn]);
  } finally {
    globalThis.localStorage = original;
    setMasteryAccount(null);
  }
});

test("failed earned-key writes retry after the snapshot succeeds", () => {
  const original = globalThis.localStorage;
  const values = new Map();
  let failJournal = true;
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (failJournal && key.includes(":earned:")) throw new Error("quota");
      values.set(key, value);
    },
  };
  try {
    setMasteryAccount(null);
    const progress = recordQuizPass(emptyMastery(), "master-lick", "C");
    assert.equal(saveMastery(progress), false);
    assert.ok(storageWarning());
    assert.ok(values.has("duojazz-mastery-v1"));
    failJournal = false;
    assert.equal(saveMastery(progress), true);
    assert.ok([...values.keys()].some(key => key.includes(":earned:")));
    assert.equal(storageWarning(), "");
  } finally {
    globalThis.localStorage = original;
  }
});
