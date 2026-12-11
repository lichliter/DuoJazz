import { CHART_MODULES, MODULES } from './registry.js';
import { clearStorageFailure, writeStoredJson } from './storage.js';

export const SETTINGS_KEY = 'duojazz.accountSettings.v1';
export const SETTINGS_OWNER_KEY = 'duojazz.settingsOwner.v1';
export const PREFERENCE_NAMES = ['instrumentId', 'keyMode', 'startKeyId', 'allKeys', 'selectedKeyIds', 'tempo', 'swing', 'guideTones', 'metronome', 'auto', 'headphonesTipSeen', 'lessons', 'modules'];
const scalarNames = [...PREFERENCE_NAMES.filter(n => !['lessons', 'modules'].includes(n)), 'selectedModuleId', 'selectedChartId'];
const zeroId = '00000000-0000-0000-0000-000000000000';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lessonDefaults = { tempo: 96, melodyRegister: 0 };
export function changedPreferences(previous, next) {
  const changes = Object.fromEntries(PREFERENCE_NAMES
    .filter(name => name !== 'lessons' && !same(previous[name], next[name]))
    .map(name => [name, next[name]]));
  // A compact snapshot drops a lesson when its last override returns to default.
  // Send just the fields this player edited so other devices keep their edits.
  const lessonIds = new Set([...Object.keys(previous.lessons), ...Object.keys(next.lessons)]);
  for (const id of lessonIds) {
    for (const [field, fallback] of Object.entries(lessonDefaults)) {
      const value = next.lessons[id]?.[field] ?? fallback;
      if (value === (previous.lessons[id]?.[field] ?? fallback)) continue;
      changes.lessons ??= {};
      changes.lessons[id] ??= {};
      changes.lessons[id][field] = value;
    }
  }
  return changes;
}
const fieldDefault = name => name.startsWith('lesson:') ? lessonDefaults[name.slice(name.lastIndexOf(':') + 1)]
  : name.startsWith('module:') ? (name.endsWith(':tempo') ? null : 'learn') : undefined;
const newer = (a, b) => !b || a.edit_clock > b.edit_clock || (a.edit_clock === b.edit_clock && a.edit_id > b.edit_id);
const validName = name => scalarNames.includes(name) || /^(chart|lick):[a-z0-9-]+$/.test(name)
  || /^lesson:[a-z0-9:-]+:(tempo|melodyRegister)$/.test(name) || /^module:[a-z0-9-]+:(studyMode|tempo)$/.test(name);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keyIds = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
function validValue(name, value) {
  if (typeof name !== 'string' || name.length > 256 || !validName(name)) return false;
  if (/^(chart|lick):/.test(name) || ['allKeys', 'swing', 'guideTones', 'metronome', 'auto', 'headphonesTipSeen'].includes(name)) return typeof value === 'boolean';
  if (name.startsWith('module:') && name.endsWith(':tempo')) return value === null || (Number.isFinite(value) && value >= 60 && value <= 160);
  if (name === 'tempo' || name.endsWith(':tempo')) return Number.isFinite(value) && value >= 60 && value <= 160;
  if (name.endsWith(':melodyRegister')) return [-1, 0, 1].includes(value);
  if (name.endsWith(':studyMode')) return ['learn', 'practice'].includes(value);
  if (name === 'keyMode') return ['one', 'chromatic', 'fourths', 'random'].includes(value);
  if (name === 'startKeyId') return keyIds.includes(value);
  if (name === 'selectedKeyIds') return Array.isArray(value) && value.length <= 12 && value.every(id => keyIds.includes(id));
  return typeof value === 'string' && /^[a-z0-9-]+$/.test(value) && value.length <= 128;
}
const validRow = row => record(row) && validValue(row.name, row.value)
  && Number.isSafeInteger(row.edit_clock) && row.edit_clock >= 0
  && typeof row.edit_id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.edit_id);
function flatten(values) {
  if (!record(values)) return {};
  const result = Object.fromEntries(scalarNames.filter(n => Object.hasOwn(values, n)).map(n => [n, values[n]]));
  for (const id of Array.isArray(values.myCharts) ? values.myCharts : []) result[`chart:${id}`] = true;
  for (const id of Array.isArray(values.myLicks) ? values.myLicks : []) result[`lick:${id}`] = true;
  for (const [id, lesson] of Object.entries(values.lessons ?? {})) {
    if (!record(lesson)) continue;
    for (const field of Object.keys(lessonDefaults)) if (Object.hasOwn(lesson, field)) result[`lesson:${id}:${field}`] = lesson[field];
  }
  for (const [id, module] of Object.entries(values.modules ?? {})) {
    if (!record(module)) continue;
    for (const field of ['studyMode', 'tempo']) if (Object.hasOwn(module, field)) result[`module:${id}:${field}`] = module[field];
  }
  return Object.fromEntries(Object.entries(result).filter(([name, value]) => validValue(name, value)));
}
function initialSettings(values) {
  return Object.fromEntries(Object.entries(flatten(values)).filter(([name, value]) =>
    !(name.startsWith('lesson:') && ((name.endsWith(':tempo') && value === 96) || (name.endsWith(':melodyRegister') && value === 0)))
    && !(name.startsWith('module:') && ((name.endsWith(':studyMode') && value === 'learn') || (name.endsWith(':tempo') && value === null)))));
}
function expand(entries) {
  const result = { myCharts: [], myLicks: [], lessons: {}, modules: {} };
  for (const [name, { value }] of Object.entries(entries)) {
    if (name.startsWith('chart:')) { if (value === true) result.myCharts.push(name.slice(6)); }
    else if (name.startsWith('lick:')) { if (value === true) result.myLicks.push(name.slice(5)); }
    else if (name.startsWith('lesson:') || name.startsWith('module:')) {
      if (name.startsWith('module:') && name.endsWith(':tempo') && value === null) continue;
      const group = name.startsWith('lesson:') ? 'lessons' : 'modules';
      const end = name.lastIndexOf(':'), id = name.slice(7, end), field = name.slice(end + 1);
      if (!Object.hasOwn(result[group], id)) result[group][id] = {};
      result[group][id][field] = value;
    } else result[name] = structuredClone(value);
  }
  result.myCharts.sort();
  result.myLicks.sort();
  return result;
}
export function createCloudSettings({ storage, onChange = () => {}, now = Date.now, uuid = () => crypto.randomUUID() } = {}) {
  let userId = null, generation = 0, entries = {}, seed = {}, memory = new Map();
  const store = () => storage ?? globalThis.localStorage;
  const key = () => `${SETTINGS_KEY}:${userId}`;
  const prefix = () => `${key()}:edit:`;
  function merge(rows) {
    for (const row of rows) if (validRow(row) && (newer(row, entries[row.name]) || (row.edit_clock === entries[row.name]?.edit_clock && row.edit_id === entries[row.name]?.edit_id))) entries[row.name] = structuredClone(row);
  }
  function operations() {
    const ops = new Map(memory);
    try {
      const target = store();
      for (let i = 0; i < target.length; i++) {
        const name = target.key(i);
        if (name?.startsWith(prefix())) {
          try {
            const op = JSON.parse(target.getItem(name));
            if (validRow(op) && name === prefix() + op.edit_id) ops.set(op.edit_id, op);
          } catch { /* A damaged record must not hide the remaining edits. */ }
        }
      }
    } catch { /* Memory retains edits when the offline cache is unavailable. */ }
    return [...ops.values()];
  }
  function reload() {
    try {
      const cache = JSON.parse(store().getItem(key()) ?? 'null');
      if (cache?.format === 2) {
        merge(Object.values(cache.entries ?? {}));
        for (const op of Array.isArray(cache.unsaved) ? cache.unsaved : []) if (validRow(op)) memory.set(op.edit_id, op);
      }
    } catch {}
    merge(operations());
  }
  function persist() {
    if (!userId) return true;
    return writeStoredJson(key(), { format: 2, entries, seed, unsaved: [...memory.values()] }, storage);
  }
  function edit(name, value, clock = Math.max(now(), ...Object.values(entries).map(e => e.edit_clock + 1))) {
    const op = { name, value: structuredClone(value), edit_clock: clock, edit_id: uuid() };
    memory.set(op.edit_id, op);
    if (writeStoredJson(prefix() + op.edit_id, op, storage)) memory.delete(op.edit_id);
    merge([op]);
  }
  function activate(id, legacy = {}) {
    generation++; userId = id; entries = {}; seed = {}; memory = new Map();
    if (!id) return values();
    let oldPending = {};
    try {
      const cache = JSON.parse(store().getItem(key()) ?? 'null');
      if (cache?.format === 2) {
        merge(Object.values(cache.entries ?? {}));
        seed = Object.fromEntries(Object.entries(cache.seed ?? {}).filter(([name, value]) => validValue(name, value)));
      }
      else if (cache) { seed = initialSettings(cache.values ?? {}); oldPending = cache.pending ?? {}; }
      else {
        const owner = store().getItem(SETTINGS_OWNER_KEY);
        if (!owner || owner === id) { store().setItem(SETTINGS_OWNER_KEY, id); seed = initialSettings(legacy); }
      }
    } catch {}
    merge(Object.entries(seed).map(([name, value]) => ({ name, value, edit_clock: 0, edit_id: zeroId })));
    reload();
    if (Object.keys(oldPending).length) set(oldPending);
    persist();
    return values();
  }
  function values() { return expand(entries); }
  function set(changes) {
    if (!userId || !record(changes)) return;
    // Compute list differences against what this tab actually displayed.
    const previous = values();
    const flat = flatten(changes);
    for (const [field, prefix] of [['myCharts', 'chart'], ['myLicks', 'lick']]) {
      if (!Array.isArray(changes[field])) continue;
      for (const id of previous[field]) if (!changes[field].includes(id)) flat[`${prefix}:${id}`] = false;
      for (const id of changes[field]) if (previous[field].includes(id)) delete flat[`${prefix}:${id}`];
    }
    if (record(changes.modules)) {
      const loaded = new Set([...MODULES, ...CHART_MODULES].map(module => module.id));
      for (const [id, mod] of Object.entries(previous.modules ?? {})) {
        if (mod?.tempo === undefined || changes.modules[id]?.tempo !== undefined) continue;
        // Omitting a loaded module clears its tempo. An unloaded chart was not
        // part of this edit, so a tempo change elsewhere must not reset it.
        if (!Object.hasOwn(changes.modules, id) && !loaded.has(id)) continue;
        flat[`module:${id}:tempo`] = null;
      }
    }
    const changed = Object.entries(flat).filter(([name, value]) => !same(entries[name]?.value ?? fieldDefault(name), value));
    reload();
    for (const [name, value] of changed) edit(name, value);
    persist(); onChange();
  }
  function setChart(id, selected) {
    if (!userId || !validValue(`chart:${id}`, selected)) return;
    reload(); edit(`chart:${id}`, selected); persist(); onChange();
  }
  function setLick(id, selected) {
    if (!userId || !validValue(`lick:${id}`, selected)) return;
    reload(); edit(`lick:${id}`, selected); persist(); onChange();
  }
  function seedRotation(licks, charts) {
    if (!userId) return false;
    reload();
    const names = [...licks.map(id => `lick:${id}`), ...charts.map(id => `chart:${id}`)];
    const additions = names.filter(name => validName(name) && !Object.hasOwn(entries, name));
    if (!additions.length) return false;
    // An automatic enrollment can fill an empty row. Every explicit edit wins.
    for (const name of additions) edit(name, true, 0);
    persist();
    onChange();
    return true;
  }
  async function sync(client) {
    if (!userId) return true;
    const id = userId, version = generation, editPrefix = prefix();
    const active = () => version === generation;
    const read = async () => {
      const rows = [];
      for (let offset = 0; ; offset += 500) {
        const result = await client.from('user_preferences').select('name,value,edit_clock,edit_id').eq('user_id', id).order('name').range(offset, offset + 499);
        if (result.error) throw result.error;
        rows.push(...result.data);
        if (result.data.length < 500 || !active()) return rows;
      }
    };
    const remote = await read();
    if (!active()) return false;
    reload(); merge(remote);
    const pending = operations();
    const initial = Object.entries(seed).map(([name, value]) => ({ name, value, edit_clock: 0, edit_id: zeroId }));
    // Include only the newest edit for each field in a request. The database
    // also compares ordering markers atomically, so retries and delayed requests
    // cannot roll back a newer edit. Zero-clock imports never replace saved data.
    const batch = new Map();
    for (const row of [...initial, ...pending]) if (newer(row, batch.get(row.name))) batch.set(row.name, row);
    if (batch.size) {
      const result = await client.rpc('save_user_preferences', { changes: [...batch.values()] });
      if (result.error) throw result.error;
      if (!active()) return false;
    }
    // Without a write, the first read is already the latest server snapshot.
    const latest = batch.size ? await read() : remote;
    if (!active()) return false;
    reload(); merge(latest);
    for (const op of pending) {
      memory.delete(op.edit_id);
      try { store().removeItem(editPrefix + op.edit_id); } catch { /* Safe to retry the same id. */ }
      clearStorageFailure(editPrefix + op.edit_id);
    }
    seed = {};
    return persist();
  }
  return { activate, set, setChart, setLick, seedRotation, values, sync, reload, hasPending: () => operations().length > 0, get userId() { return userId; } };
}
