'use strict';

const MISSING_LEVEL = 'Следующий уровень не настроен';
const INVALID_DATA = 'Данные Legend Track повреждены';

const SOURCE_NAME = Symbol('sourceName');

function emptyTracker() {
  return { levels: [], currentLevel: null, sessions: 0, totalSessions: 0, standardValues: true };
}

function createTracker() {
  const data = emptyTracker();
  data.levels = Array.from({ length: 10 }, (_, index) => ({ name: String(index + 1), sessions: 1 }));
  applyStandardValues(data.levels);
  data.currentLevel = data.levels[0].name;
  return data;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function validate(data) {
  if (!data ||
      !Array.isArray(data.levels) || !count(data.sessions) || !count(data.totalSessions) ||
      data.totalSessions < data.sessions ||
      (data.standardValues !== undefined && typeof data.standardValues !== 'boolean')) throw new Error(INVALID_DATA);
  const names = new Set();
  for (const level of data.levels) {
    if (!level || typeof level.name !== 'string' || !level.name.trim() || names.has(level.name) ||
        !count(level.sessions)) throw new Error(INVALID_DATA);
    names.add(level.name);
  }
  if (data.levels.length ? !names.has(data.currentLevel) : data.currentLevel !== null) {
    throw new Error(INVALID_DATA);
  }
  return data;
}

function selected(data) {
  return data.levels.findIndex(level => level.name === data.currentLevel);
}

function state(data) {
  const index = selected(data), level = data.levels[index];
  return {
    name: level ? level.name : '0',
    sessions: level ? `${data.sessions} / ${level.sessions}` : String(data.sessions),
    previous: index > 0,
    next: index >= 0 && index < data.levels.length - 1,
    decrease: data.sessions > 0,
    promote: !level || data.sessions >= level.sessions,
    unavailable: !level || index === data.levels.length - 1
  };
}

function action(data, type) {
  validate(data);
  const next = { ...data }, index = selected(data);
  if (type === 'session-plus') {
    if (!count(data.totalSessions + 1)) throw new Error('Достигнут предел точного счётчика сессий');
    next.sessions++; next.totalSessions++;
  } else if (type === 'session-minus') {
    if (data.sessions === 0) return data;
    next.sessions--; next.totalSessions--;
  } else if (type === 'level-plus' || type === 'level-minus') {
    const target = index + (type === 'level-plus' ? 1 : -1);
    if (index < 0 || !data.levels[target]) return data;
    next.currentLevel = data.levels[target].name;
  } else if (type === 'promote') {
    if (index < 0 || !data.levels[index + 1]) throw new Error(MISSING_LEVEL);
    if (data.sessions < data.levels[index].sessions) return data;
    next.currentLevel = data.levels[index + 1].name;
    next.sessions = 0;
  } else throw new Error('Неизвестное действие Legend Track');
  return validate(next);
}

function incrementDigits(value) {
  const digits = value.split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    if (digits[i] !== '9') { digits[i] = String(Number(digits[i]) + 1); return digits.join(''); }
    digits[i] = '0';
  }
  return '1' + digits.join('');
}

function newLevel(levels) {
  let max = null;
  for (const level of levels) {
    if (!/^[0-9]+$/.test(level.name)) continue;
    const value = level.name.replace(/^0+(?=\d)/, '');
    if (max === null || value.length > max.length || (value.length === max.length && value > max)) max = value;
  }
  return { [SOURCE_NAME]: null, name: max === null ? '1' : incrementDigits(max), sessions: 1 };
}

function uniqueName(name, levels, excluded) {
  const used = new Set(levels.filter(level => level !== excluded).map(level => level.name));
  if (!used.has(name)) return name;
  let suffix = 2;
  while (used.has(`${name} (${suffix})`)) suffix++;
  return `${name} (${suffix})`;
}

function removeLevel(draft, removedLevel) {
  const index = draft.levels.indexOf(removedLevel);
  if (index < 0) return;
  if (draft.currentLevel === removedLevel.name) {
    draft.currentLevel = (draft.levels[index - 1] || draft.levels[index + 1])?.name ?? null;
  }
  draft.levels.splice(index, 1);
}

function applyStandardValues(levels) {
  levels.forEach((level, index) => { level.sessions = 2 + Math.floor(5 * index / levels.length); });
}

function settingsBaseline(data) {
  return JSON.stringify({ levels: data.levels, standardValues: data.standardValues ?? true });
}

function applySettings(data, draft, baseline) {
  if (settingsBaseline(data) !== baseline) {
    throw new Error('Уровни изменились в заметке. Откройте настройки заново');
  }
  let counters = {};
  if (draft.counters) {
    if (data.sessions !== draft.counters.baseline?.sessions ||
        data.totalSessions !== draft.counters.baseline?.totalSessions) {
      throw new Error('Счётчики изменились в заметке. Откройте настройки заново');
    }
    counters = { sessions: draft.counters.sessions, totalSessions: draft.counters.totalSessions };
  }
  return validate({ ...data, ...counters, levels: draft.levels.map(level => ({ ...level })),
    currentLevel: draft.currentLevel, standardValues: draft.standardValues ?? true });
}

module.exports = { SOURCE_NAME, uniqueName, emptyTracker, createTracker, validate, selected, state, action, newLevel, removeLevel,
  applyStandardValues, settingsBaseline, applySettings, count, MISSING_LEVEL, INVALID_DATA };
