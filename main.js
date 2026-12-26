'use strict';
const nativeRequire = require;
const modules = {
"./model": function(module, exports, require) {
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

},
"./counters": function(module, exports, require) {
'use strict';

const { INVALID_DATA, SOURCE_NAME } = require('./model');
const LANGUAGE = 'legend-track-counters';
const STALE = 'Счётчик изменился. Проверьте введённое значение';
const INVALID_VALUE = 'Введите целое число';
const INVALID_MAX = 'Введите целое число от 0';
const ABOVE_MAX = 'Значение превышает максимум';
const integer = /^(?:0|-?[1-9]\d*)$/;

function nameFor(name, counters, except) {
  const taken = new Set(counters.filter(counter => counter.name !== except).map(counter => counter.name));
  if (!taken.has(name)) return name;
  let suffix = 2;
  while (taken.has(`${name} ${suffix}`)) suffix++;
  return `${name} ${suffix}`;
}

function validate(data) {
  if (!data || !Array.isArray(data.counters) || !data.counters.length) throw new Error(INVALID_DATA);
  const names = new Set();
  for (const counter of data.counters) {
    if (!counter || typeof counter.name !== 'string' || !counter.name || counter.name !== counter.name.trim() ||
        names.has(counter.name) || typeof counter.value !== 'string' || !integer.test(counter.value)) {
      throw new Error(INVALID_DATA);
    }
    if (counter.max !== undefined && (typeof counter.max !== 'string' || !/^\d+$/.test(counter.max))) {
      throw new Error(INVALID_DATA);
    }
    names.add(counter.name);
  }
  return data;
}

function add(data, defaultName) {
  const counter = { name: nameFor(defaultName, data.counters), value: '0' };
  return { ...data, counters: [...data.counters, counter] };
}

function create(defaultName) { return add({ counters: [] }, defaultName); }

function maximum(counter) {
  const max = BigInt(counter.max ?? 0);
  return max > 0n ? max : null;
}

function atLimit(counter) {
  const max = maximum(counter);
  return max !== null && BigInt(counter.value) >= max;
}

function stepValue(counter, delta, fromSettings = false) {
  if (!delta) return counter;
  const next = BigInt(counter.value) + delta;
  if (!fromSettings && delta > 0n) {
    const max = maximum(counter);
    if (max !== null && next > max) {
      return BigInt(counter.value) >= max ? counter : { ...counter, value: String(max) };
    }
  }
  return { ...counter, value: String(next) };
}

function stepValues(data, { deltas, fromSettings }, requireAll = true) {
  if (requireAll && [...deltas.keys()].some(name => !data.counters.some(counter => counter.name === name))) {
    throw new Error(STALE);
  }
  const rows = data.counters.map(counter => stepValue(counter, deltas.get(counter.name), fromSettings));
  return { ...data, counters: rows };
}

function apply(data, action, defaultName) {
  if (action.type === 'add') return add(data, defaultName);
  const counters = data.counters.slice();
  const index = counters.findIndex(counter => counter.name === action.counterName);
  if (index < 0) throw new Error(STALE);
  const counter = counters[index];

  switch (action.type) {
    case 'remove':
      counters.splice(index, 1);
      if (!counters.length) return null;
      break;
    case 'move': {
      const target = counters.findIndex(item => item.name === action.target);
      if (target < 0) throw new Error(STALE);
      counters.splice(index, 1);
      counters.splice(target, 0, counter);
      break;
    }
    case 'step':
      counters[index] = stepValue(counter, BigInt(action.delta), action.fromSettings);
      break;
    case 'maxStep': {
      const next = BigInt(counter.max ?? 0) + BigInt(action.delta);
      if (next >= 0n) counters[index] = { ...counter, max: String(next) };
      break;
    }
    case 'max': {
      const input = action.input.trim();
      if ((counter.max ?? '0') !== action.baseline) throw new Error(STALE);
      if (input && !/^\d+$/.test(input)) throw new Error(INVALID_MAX);
      const updated = { ...counter };
      if (input) updated.max = String(BigInt(input));
      else delete updated.max;
      counters[index] = updated;
      break;
    }
    case 'name':
    case 'value': {
      const key = action.type, input = action.input.trim();
      if (counter[key] !== action.baseline) throw new Error(STALE);
      if (key === 'value' && !/^[+-]?\d+$/.test(input)) throw new Error(INVALID_VALUE);
      const value = key === 'name' ? nameFor(input || defaultName, counters, counter.name) : String(BigInt(input));
      const max = maximum(counter);
      if (key === 'value' && !action.fromSettings && max !== null && BigInt(value) > max && BigInt(value) > BigInt(counter.value)) {
        throw new Error(ABOVE_MAX);
      }
      counters[index] = { ...counter, [key]: value };
      if (key === 'name' && value !== counter.name) counters[index][SOURCE_NAME] = counter.name;
      break;
    }
    default:
      throw new Error(INVALID_DATA);
  }
  return { ...data, counters };
}

module.exports = { LANGUAGE, INVALID_VALUE, INVALID_MAX, ABOVE_MAX, maximum, atLimit, validate, create, apply, stepValue, stepValues };

},
"./document": function(module, exports, require) {
'use strict';

const { validate, INVALID_DATA, SOURCE_NAME } = require('./model');
const counters = require('./counters');
const LEVELS = 'legend-track';

// The syntax tree retains ranges so an update preserves unrelated JSON text.
function jsonTree(source) {
  JSON.parse(source);
  let position = 0;
  const space = () => { while (/\s/.test(source[position] || '') && position < source.length) position++; };
  function string() {
    const start = position++;
    while (position < source.length) {
      const ch = source[position++];
      if (ch === '\\') position++;
      else if (ch === '"') return JSON.parse(source.slice(start, position));
    }
    throw new Error(INVALID_DATA);
  }
  function value(depth = 0) {
    if (depth > 100) throw new Error(INVALID_DATA);
    space();
    const node = { start: position }, ch = source[position];
    if (ch === '{') {
      position++; node.fields = new Map(); space();
      while (source[position] !== '}') {
        const keyStart = position;
        const key = string(); space(); position++;
        if (node.fields.has(key)) throw new Error(INVALID_DATA);
        const field = value(depth + 1);
        field.keyStart = keyStart;
        node.fields.set(key, field); space();
        if (source[position] !== ',') break;
        position++; space();
      }
      position++;
    } else if (ch === '[') {
      position++; node.items = []; space();
      while (source[position] !== ']') {
        node.items.push(value(depth + 1)); space();
        if (source[position] !== ',') break;
        position++;
      }
      position++;
    } else if (ch === '"') string();
    else { while (position < source.length && !/[\s,}\]]/.test(source[position])) position++; }
    node.end = position;
    return node;
  }
  return value();
}

function parse(source, language = LEVELS) {
  const check = language === counters.LANGUAGE ? counters.validate : validate;
  try { const tree = jsonTree(source); return { data: check(JSON.parse(source)), tree }; }
  catch { throw new Error(INVALID_DATA); }
}

function replacements(source, edits) {
  let next = source;
  for (const edit of edits.slice().sort((a, b) => b.start - a.start)) {
    next = next.slice(0, edit.start) + edit.text + next.slice(edit.end);
  }
  return next;
}

function fieldEdits(source, tree, oldData, nextData, keys) {
  const edits = [];
  for (const key of keys) {
    if (JSON.stringify(oldData[key]) === JSON.stringify(nextData[key])) continue;
    const node = tree.fields.get(key);
    if (!node) throw new Error(INVALID_DATA);
    edits.push({ start: node.start, end: node.end, text: JSON.stringify(nextData[key]) });
  }
  return edits;
}

function updateBody(source, next) {
  const { data, tree } = parse(source);
  validate(next);
  const edits = fieldEdits(source, tree, data, next, ['currentLevel', 'sessions', 'totalSessions']);
  if (next.standardValues !== data.standardValues) {
    const node = tree.fields.get('standardValues');
    if (node) edits.push({ start: node.start, end: node.end, text: JSON.stringify(next.standardValues) });
    else {
      const fields = Array.from(tree.fields.values()), last = fields[fields.length - 1];
      const newline = source.includes('\r\n') ? '\r\n' : '\n';
      edits.push({ start: last.end, end: last.end,
        text: ',' + newline + '  "standardValues": ' + JSON.stringify(next.standardValues) });
    }
  }
  if (JSON.stringify(data.levels) !== JSON.stringify(next.levels)) {
    const node = tree.fields.get('levels');
    const rawByName = new Map(data.levels.map((level, index) => {
      const item = node.items[index];
      return [level.name, { level, raw: source.slice(item.start, item.end) }];
    }));
    const items = next.levels.map(level => {
      const old = rawByName.get(level[SOURCE_NAME] === undefined ? level.name : level[SOURCE_NAME]);
      if (!old) return JSON.stringify(level);
      return replacements(old.raw, fieldEdits(old.raw, jsonTree(old.raw), old.level, level, ['name', 'sessions']));
    });
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const text = items.length ? '[' + newline + '    ' + items.join(',' + newline + '    ') + newline + '  ]' : '[]';
    edits.push({ start: node.start, end: node.end, text });
  }
  return replacements(source, edits);
}

function removeFields(edits, tree, keys) {
  const fields = Array.from(tree.fields.entries());
  for (let index = 0; index < fields.length; index++) {
    if (!keys.includes(fields[index][0])) continue;
    const first = fields[index][1];
    const previous = fields[index - 1]?.[1];
    while (keys.includes(fields[index + 1]?.[0])) index++;
    const next = fields[index + 1]?.[1];
    edits.push({
      start: next || !previous ? first.keyStart : previous.end,
      end: next ? next.keyStart : fields[index][1].end,
      text: ''
    });
  }
}

function counterEdits(source, tree, old, next) {
  const edits = fieldEdits(source, tree, old, next, ['name', 'value']);
  if (next.max === undefined) removeFields(edits, tree, ['id', 'max']);
  else if (old.max === undefined) {
    const value = tree.fields.get('value');
    edits.push({ start: value.end, end: value.end, text: ', "max": ' + JSON.stringify(next.max) });
  } else edits.push(...fieldEdits(source, tree, old, next, ['max']));
  if (next.max !== undefined) removeFields(edits, tree, ['id']);
  return edits;
}

function updateCounters(source, next) {
  const { data, tree } = parse(source, counters.LANGUAGE);
  counters.validate(next);
  const edits = [];
  removeFields(edits, tree, ['nextId']);
  const array = tree.fields.get('counters');
  if (data.counters.length === next.counters.length &&
      data.counters.every((item, index) => item.name === (next.counters[index][SOURCE_NAME] ?? next.counters[index].name))) {
    data.counters.forEach((item, index) => {
      edits.push(...counterEdits(source, array.items[index], item, next.counters[index]));
    });
  } else {
    const old = new Map(data.counters.map((item, index) => [item.name, { item, node: array.items[index] }]));
    const items = next.counters.map(item => {
      const previous = old.get(item[SOURCE_NAME] ?? item.name);
      if (!previous) return JSON.stringify(item);
      const { node } = previous;
      const raw = source.slice(node.start, node.end);
      return replacements(raw, counterEdits(raw, jsonTree(raw), previous.item, item));
    });
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    edits.push({ start: array.start, end: array.end,
      text: '[' + newline + '    ' + items.join(',' + newline + '    ') + newline + '  ]' });
  }
  return replacements(source, edits);
}

function linesOf(text) {
  const lines = [];
  let offset = 0;
  for (const raw of text.split('\n')) {
    lines.push({ text: raw.replace(/\r$/, ''), start: offset, end: offset + raw.length });
    offset += raw.length + 1;
  }
  return lines;
}

function blocks(text) {
  const lines = linesOf(text), result = [];
  function scan(from, to, ancestors) {
    let column = -1;
    for (let i = from; i < to; i++) {
      if (/^-{3,}column(?:\[[^\]]*\])?-{3,}$/.test(lines[i].text)) column++;
      const open = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(lines[i].text);
      if (!open) continue;
      let end = i + 1;
      const closing = new RegExp('^ {0,3}' + (open[1][0] === '`' ? '`' : '~') + '{' + open[1].length + ',}\\s*$');
      while (end < to && !closing.test(lines[end].text)) end++;
      if (end === to) break;
      const language = open[2].trim();
      if (language === LEVELS || language === counters.LANGUAGE) {
        const bodyStart = lines[i].end + 1;
        const bodyEnd = lines[end].start;
        const source = text.slice(bodyStart, bodyEnd);
        result.push({ start: lines[i].start, end: lines[end].end, startLine: i, endLine: end,
          bodyStart, bodyEnd, source, language, ancestors: ancestors.slice(), column });
      } else if (language === 'easy-columns') {
        scan(i + 1, end, ancestors.concat({ startLine: i, endLine: end, start: lines[i].start }));
      }
      i = end;
    }
  }
  scan(0, lines.length, []);
  return result;
}

function normalized(source) { return source.replace(/\r\n/g, '\n').trim(); }

function mappedRange(before, after, block) {
  if (before === after) return block.start;
  if (blocks(before).length !== blocks(after).length) {
    throw new Error('Положение трекера изменилось. Обновите отображение заметки');
  }
  let start = 0, suffix = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  while (suffix < before.length - start && suffix < after.length - start &&
         before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  const end = before.length - suffix;
  if (end <= block.start) return block.start + after.length - before.length;
  if (start >= block.end) return block.start;
  if (start >= block.bodyStart && end <= block.bodyEnd) return block.start;
  throw new Error('Положение трекера изменилось. Обновите отображение заметки');
}

function locate(text, binding) {
  const candidates = blocks(text).filter(block => !binding.language || block.language === binding.language);
  if (binding.range !== null && binding.range !== undefined) {
    const exact = candidates.filter(block => block.start === binding.range);
    if (exact.length === 1) return exact[0];
    throw new Error('Не удалось однозначно найти трекер. Обновите отображение заметки');
  }
  if (binding.line !== null && binding.line !== undefined) {
    const onLine = candidates.filter(block => binding.line >= block.startLine && binding.line <= block.endLine);
    if (onLine.length === 1) return onLine[0];
  }
  throw new Error('Не удалось однозначно найти трекер. Обновите отображение заметки');
}

function edit(text, binding, transform) {
  const block = locate(text, binding), { data } = parse(block.source, block.language);
  const next = transform(data);
  if (next === null && block.language === counters.LANGUAGE) {
    const to = text[block.end] === '\n' ? block.end + 1 : block.end;
    return { block, data: null, text: '', from: block.start, to, changed: true };
  }
  const source = block.language === counters.LANGUAGE ? updateCounters(block.source, next) : updateBody(block.source, next);
  return { block, data: next, text: source, from: block.bodyStart, to: block.bodyEnd,
    changed: source !== block.source };
}

function creation(data, newline = '\n', language = LEVELS) {
  return '```' + language + newline + JSON.stringify(data, null, 2).replace(/\n/g, newline) + newline + '```';
}

module.exports = { jsonTree, parse, updateBody, linesOf, blocks, normalized, mappedRange, locate, edit, creation };

},
"./i18n": function(module, exports, require) {
'use strict';

const english = {
  'Язык': 'Language',
  'Язык интерфейса': 'Interface language',
  'Язык надписей и уведомлений Legend Track.': 'Language of Legend Track labels and notifications.',
  'Добавить трекер уровней': 'Add level tracker',
  'Добавить счётчик': 'Add counter',
  'Счётчик': 'Counter',
  'Название счётчика': 'Counter name',
  'Значение счётчика': 'Counter value',
  'Максимум': 'Maximum',
  'Значение': 'Value',
  'Уменьшить максимум': 'Decrease maximum',
  'Увеличить максимум': 'Increase maximum',
  'Введите целое число от 0': 'Enter a non-negative integer',
  'Значение превышает максимум': 'The value exceeds the maximum',
  'Настройки счётчиков': 'Counter settings',
  'Уменьшить значение': 'Decrease value',
  'Увеличить значение': 'Increase value',
  'Переместить счётчик': 'Move counter',
  'Удалить счётчик': 'Delete counter',
  'Введите целое число': 'Enter an integer',
  'Счётчик изменился. Проверьте введённое значение': 'The counter has changed. Check your input',
  'Уровень': 'Level',
  'Сессии': 'Sessions',
  'Уменьшить: Уровень': 'Decrease: Level',
  'Увеличить: Уровень': 'Increase: Level',
  'Уменьшить: Сессии': 'Decrease: Sessions',
  'Увеличить: Сессии': 'Increase: Sessions',
  'Повысить уровень': 'Level up',
  'Всего ': 'Total ',
  'сессий: ': 'sessions: ',
  'Настройки уровней': 'Level settings',
  'Всего сессий': 'Total sessions',
  'Сбросить счётчики': 'Reset counters',
  'Уменьшить всего сессий': 'Decrease total sessions',
  'Увеличить всего сессий': 'Increase total sessions',
  'Добавить уровень': 'Add level',
  'Стандартно': 'Standard',
  'Стандартные значения': 'Standard values',
  'Сохранить': 'Save',
  'Сохранить настройки': 'Save settings',
  'Отмена': 'Cancel',
  'Переместить уровень': 'Move level',
  'Уменьшить порог сессий': 'Decrease session milestone',
  'Увеличить порог сессий': 'Increase session milestone',
  'Удалить уровень': 'Delete level',
  'Сессии должны быть целым числом от 0': 'Sessions must be a non-negative integer',
  'Всего сессий должно быть целым числом от 0': 'Total sessions must be a non-negative integer',
  'Всего сессий не может быть меньше текущих сессий': 'Total sessions cannot be less than current sessions',
  'Название уровня не должно быть пустым': 'Level name cannot be empty',
  'Следующий уровень не настроен': 'The next level is not configured',
  'Данные Legend Track повреждены': 'Legend Track data is invalid',
  'Достигнут предел точного счётчика сессий': 'The session counter has reached its safe integer limit',
  'Неизвестное действие Legend Track': 'Unknown Legend Track action',
  'Уровни изменились в заметке. Откройте настройки заново': 'Levels have changed in the note. Reopen settings',
  'Счётчики изменились в заметке. Откройте настройки заново': 'Counters have changed in the note. Reopen settings',
  'Положение трекера изменилось. Обновите отображение заметки': 'The tracker position has changed. Refresh the note view',
  'Не удалось однозначно найти трекер. Обновите отображение заметки': 'The tracker could not be located unambiguously. Refresh the note view',
  'Заметка трекера закрыта': 'The tracker note is closed',
  'Трекер изменён или удалён. Обновите отображение заметки': 'The tracker has been changed or deleted. Refresh the note view',
  'Legend Track отключён': 'Legend Track is disabled',
  'Заметка трекера изменилась': 'The tracker note has changed',
  'Не удалось сохранить язык': 'Could not save the language'
};

function translate(language, text) {
  return language === 'en' && Object.prototype.hasOwnProperty.call(english, text) ? english[text] : text;
}

module.exports = { translate };

},
"./ui": function(module, exports, require) {
'use strict';

const { Modal, Notice } = require('obsidian');
const model = require('./model');
const labelKey = Symbol('label');

function labelElement(parent, tag, className, key) {
  const el = element(parent, tag, className, key);
  el[labelKey] = key;
  return el;
}

function translateLabels(root, t) {
  if (root[labelKey] !== undefined) root.textContent = t(root[labelKey]);
  for (const child of root.children) translateLabels(child, t);
}

function element(parent, tag, className = '', text) {
  const el = parent.ownerDocument.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  parent.appendChild(el);
  return el;
}

function button(parent, text, label, callback, className = '') {
  const el = element(parent, 'button', 'legend-track-button ' + className, text);
  el.type = 'button';
  if (text) el[labelKey] = text;
  else labelElement(el, 'span', 'legend-track-sr-only', label);
  el.addEventListener('click', event => { event.stopPropagation(); callback(event); });
  return el;
}

function iconButton(parent, icon, label, callback, className = '') {
  const el = button(parent, '', label, callback, 'legend-track-icon ' + className);
  const svg = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const paths = {
    minus: 'M5 12h14',
    plus: 'M5 12h14M12 5v14',
    reset: 'M3 11a9 9 0 1 1 2.64 6.36M3 4v7h7',
    up: 'M12 21V3M4 11l8-8 8 8',
    grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
    trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
    gear: 'M9.79 4.31L10.26 2.15L13.74 2.15L14.21 4.31L15.88 5L17.74 3.81L20.19 6.26L19 8.12L19.69 9.79L21.85 10.26L21.85 13.74L19.69 14.21L19 15.88L20.19 17.74L17.74 20.19L15.88 19L14.21 19.69L13.74 21.85L10.26 21.85L9.79 19.69L8.12 19L6.26 20.19L3.81 17.74L5 15.88L4.31 14.21L2.15 13.74L2.15 10.26L4.31 9.79L5 8.12L3.81 6.26L6.26 3.81L8.12 5Z'
  };
  const path = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', paths[icon]);
  svg.appendChild(path);
  if (icon === 'gear') {
    const circle = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', '12'); circle.setAttribute('cy', '12'); circle.setAttribute('r', '3.5');
    svg.appendChild(circle);
  }
  el.appendChild(svg);
  return el;
}

function drawTracker(root, data, act, settings, t = text => text) {
  root.replaceChildren();
  root.classList.add('legend-track-widget');
  const display = model.state(data);
  const grid = element(root, 'div', 'legend-track-grid');
  function row(label, value, minus, plus, minusVisible, plusVisible, threshold) {
    const section = element(grid, 'div', 'legend-track-row');
    labelElement(section, 'span', 'legend-track-label', label);
    const controls = element(section, 'div', 'legend-track-controls');
    const decrease = iconButton(controls, 'minus', 'Уменьшить: ' + label, () => act(minus));
    decrease.hidden = !minusVisible;
    const valueEl = element(controls, 'span', 'legend-track-value', value);
    if (threshold !== undefined) element(valueEl, 'span', 'legend-track-target', ' / ' + threshold);
    const increase = iconButton(controls, 'plus', 'Увеличить: ' + label, () => act(plus));
    increase.hidden = !plusVisible;
    return controls;
  }
  row('Уровень', display.name, 'level-minus', 'level-plus', display.previous, display.next);
  const level = data.levels.find(item => item.name === data.currentLevel);
  const sessionControls = row('Сессии', data.sessions, 'session-minus', 'session-plus', display.decrease,
    data.totalSessions < Number.MAX_SAFE_INTEGER, level?.sessions);
  sessionControls.classList.add('legend-track-session-controls');
  const promote = iconButton(sessionControls, 'up', 'Повысить уровень', () => act('promote'), 'legend-track-promote');
  promote.hidden = !display.promote;
  if (display.unavailable) {
    promote.classList.add('legend-track-unavailable');
    promote.setAttribute('aria-disabled', 'true');
  }
  const footer = element(root, 'div', 'legend-track-footer');
  const total = element(footer, 'span', 'legend-track-total');
  labelElement(total, 'span', 'legend-track-total-prefix', 'Всего ');
  const totalTail = element(total, 'span', 'legend-track-total-tail');
  labelElement(totalTail, 'span', '', 'сессий: ');
  element(totalTail, 'span', 'legend-track-total-value', data.totalSessions);
  iconButton(footer, 'gear', 'Настройки уровней', settings);
  translateLabels(root, t);
}

function startRowDrag(modal, event, row, handle, selector, onMove, onFinish) {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  modal.cleanupDrag?.();
  const doc = row.ownerDocument, pointerId = event.pointerId;
  const original = Array.from(modal.body.children);
  const from = original.indexOf(row);
  let position = from;
  row.classList.add('legend-track-dragging');
  handle.setPointerCapture?.(pointerId);
  const move = next => {
    if (next.pointerId !== pointerId) return;
    next.preventDefault();
    const target = doc.elementFromPoint(next.clientX, next.clientY)?.closest(selector);
    if (!target || target === row || target.parentElement !== modal.body) return;
    const to = Array.from(modal.body.children).indexOf(target);
    onMove?.(position, to);
    modal.body.insertBefore(row, to > position ? target.nextSibling : target);
    position = to;
  };
  const finish = next => {
    if (next.pointerId !== pointerId) return;
    modal.cleanupDrag();
    onFinish(next.type === 'pointercancel', original, from, position);
  };
  doc.addEventListener('pointermove', move, { passive: false });
  doc.addEventListener('pointerup', finish);
  doc.addEventListener('pointercancel', finish);
  modal.cleanupDrag = () => {
    doc.removeEventListener('pointermove', move);
    doc.removeEventListener('pointerup', finish);
    doc.removeEventListener('pointercancel', finish);
    row.classList.remove('legend-track-dragging');
    if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
    modal.cleanupDrag = null;
  };
}

class LevelsModal extends Modal {
  constructor(app, data, save, t = text => text) {
    super(app);
    this.t = t;
    this.draft = { levels: data.levels.map(level => ({ ...level, [model.SOURCE_NAME]: level.name })), currentLevel: data.currentLevel,
      standardValues: data.standardValues ?? true };
    this.selectedLevel = this.draft.levels.find(level => level.name === data.currentLevel) || null;
    this.pendingNames = new Set();
    this.baseline = model.settingsBaseline(data);
    this.counterBaseline = { sessions: data.sessions, totalSessions: data.totalSessions };
    this.totalValue = data.totalSessions;
    this.saveLevels = save;
    this.cleanupDrag = null;
    this.saving = false;
  }

  onOpen() {
    this.containerEl.classList.add('legend-track-modal-container');
    this.modalEl.classList.add('legend-track-modal');
    this.contentEl.classList.add('legend-track-modal-content');
    this.contentEl.replaceChildren();
    const scroll = element(this.contentEl, 'div', 'legend-track-settings-scroll');
    const table = element(scroll, 'table', 'legend-track-levels');
    const head = element(table, 'thead');
    const header = element(head, 'tr');
    element(header, 'th');
    labelElement(header, 'th', '', 'Уровень');
    labelElement(element(header, 'th'), 'span', 'legend-track-sessions-heading', 'Сессии');
    element(header, 'th');
    this.body = element(table, 'tbody');
    this.renderRows();
    const foot = element(table, 'tfoot');
    const addRow = element(foot, 'tr', 'legend-track-add-row');
    element(addRow, 'td');
    const addCell = element(addRow, 'td');
    addCell.setAttribute('colspan', '2');
    element(addRow, 'td');
    const totalRow = element(foot, 'tr', 'legend-track-total-settings');
    element(totalRow, 'td');
    labelElement(totalRow, 'td', '', 'Всего сессий');
    const totalControls = element(element(totalRow, 'td'), 'div', 'legend-track-threshold-controls legend-track-total-controls');
    this.resetButton = iconButton(element(totalRow, 'td'), 'reset', 'Сбросить счётчики',
      () => this.resetCounters(), 'legend-track-reset');
    const adjustTotal = delta => {
      if (this.saving) return;
      if (!model.count(this.totalValue)) {
        new Notice(this.t('Всего сессий должно быть целым числом от 0')); return;
      }
      const next = this.totalValue + delta;
      if (!model.count(next) || next < this.currentSessions()) return;
      this.changeTotal(next);
      this.totalInput.value = String(next);
    };
    iconButton(totalControls, 'minus', 'Уменьшить всего сессий', () => adjustTotal(-1));
    this.totalInput = element(totalControls, 'input', 'legend-track-total-input');
    this.totalInput.type = 'number'; this.totalInput.step = '1';
    this.totalInput.min = String(this.currentSessions());
    this.totalInput.max = String(Number.MAX_SAFE_INTEGER);
    this.totalInput.inputMode = 'numeric'; this.totalInput.value = String(this.totalValue);
    this.totalInput.addEventListener('input', () => {
      const next = this.totalInput.value.trim() === '' ? NaN : Number(this.totalInput.value);
      if (!Object.is(next, this.totalValue)) this.changeTotal(next);
    });
    iconButton(totalControls, 'plus', 'Увеличить всего сессий', () => adjustTotal(1));
    this.add = iconButton(addCell, 'plus', 'Добавить уровень', () => {
      const level = model.newLevel(this.draft.levels);
      this.draft.levels.push(level);
      if (this.selectedLevel === null) this.selectedLevel = level;
      this.draft.currentLevel = this.selectedLevel.name;
      this.updateStandardValues();
      this.renderRows();
    }, 'legend-track-add');
    const actions = element(this.contentEl, 'div', 'legend-track-actions');
    this.standardButton = button(actions, 'Стандартно', 'Стандартные значения', () => {
      if (this.saving) return;
      this.setStandardValues(!this.draft.standardValues);
    }, 'legend-track-standard-toggle');
    this.standardButton.setAttribute('aria-pressed', String(this.draft.standardValues));
    const left = element(actions, 'div', 'legend-track-save-slot');
    this.saveButton = button(left, 'Сохранить', 'Сохранить настройки', () => this.commit(), 'mod-cta');
    const right = element(actions, 'div', 'legend-track-cancel-slot');
    this.cancelButton = button(right, 'Отмена', 'Отмена', () => this.close());
    this.updateLanguage();
    this.watchMobileKeyboard(scroll);
  }

  watchMobileKeyboard(scroll) {
    const doc = scroll.ownerDocument;
    const win = doc.defaultView;
    if (!doc.body?.classList.contains('is-mobile') || !win) return;

    const viewport = win.visualViewport;
    const content = this.contentEl;
    let restingWidth = win.innerWidth;
    let restingHeight = win.innerHeight;
    let keyboardOpen = false;
    const update = () => {
      const height = win.innerHeight;
      const reportedHeight = parseFloat(win.getComputedStyle(content).getPropertyValue('--keyboard-height')) || 0;
      const editing = scroll.contains(doc.activeElement);
      if (restingWidth !== win.innerWidth || (!editing && !keyboardOpen && !reportedHeight)) {
        restingWidth = win.innerWidth;
        restingHeight = height;
      }
      // Some mobile WebViews resize the layout viewport, others only resize the visual viewport.
      const layoutLoss = Math.max(0, restingHeight - height);
      const visualLoss = Math.max(0, height - (viewport?.height ?? height));
      keyboardOpen = reportedHeight > 0 || ((editing || keyboardOpen) && layoutLoss + visualLoss > 64);
      const overlap = keyboardOpen ? Math.max(visualLoss, reportedHeight - layoutLoss) : 0;
      content.classList.toggle('legend-track-keyboard-open', keyboardOpen);
      content.style.setProperty('--legend-track-keyboard-overlap', `${overlap}px`);
    };
    const observer = new win.MutationObserver(update);
    for (const root of [doc.documentElement, doc.body]) observer.observe(root, { attributeFilter: ['style'] });
    win.addEventListener('resize', update);
    viewport?.addEventListener('resize', update);
    this.stopWatchingKeyboard = () => {
      observer.disconnect();
      win.removeEventListener('resize', update);
      viewport?.removeEventListener('resize', update);
      content.classList.remove('legend-track-keyboard-open');
      content.style.removeProperty('--legend-track-keyboard-overlap');
    };
    update();
  }

  updateLanguage() { translateLabels(this.contentEl, this.t); }

  resetCounters() {
    if (this.saving) return;
    this.cleanupDrag?.();
    this.draft.counters = { baseline: this.counterBaseline, sessions: 0, totalSessions: 0 };
    this.totalValue = 0;
    this.totalInput.value = '0'; this.totalInput.min = '0';
    this.totalInput.setAttribute('aria-invalid', 'false');
    this.selectedLevel = this.draft.levels[0] || null;
    this.draft.currentLevel = this.selectedLevel?.name ?? null;
  }

  currentSessions() {
    return this.draft.counters?.sessions ?? this.counterBaseline.sessions;
  }

  changeTotal(value) {
    this.totalValue = value;
    this.draft.counters = { baseline: this.counterBaseline,
      sessions: this.currentSessions(), totalSessions: value };
    this.totalInput.setAttribute('aria-invalid', String(!model.count(value) || value < this.currentSessions()));
  }

  setStandardValues(enabled) {
    this.draft.standardValues = enabled;
    this.standardButton.setAttribute('aria-pressed', String(enabled));
    if (enabled) this.updateStandardValues();
  }

  updateStandardValues() {
    if (!this.draft.standardValues) return;
    model.applyStandardValues(this.draft.levels);
    for (const row of this.body.children) {
      const level = this.rowLevels.get(row);
      if (!level) continue;
      const input = row.querySelector('.legend-track-level-sessions');
      input.value = String(level.sessions);
      input.setAttribute('aria-invalid', 'false');
    }
  }

  finishName(level, input) {
    if (!level.name.trim()) {
      input.setAttribute('aria-invalid', 'true'); return;
    }
    level.name = model.uniqueName(level.name, this.draft.levels, level);
    input.value = level.name;
    input.setAttribute('aria-invalid', 'false');
    this.pendingNames.delete(level);
    this.draft.currentLevel = this.selectedLevel?.name ?? null;
  }

  renderRows() {
    this.cleanupDrag?.();
    this.body.replaceChildren();
    this.rowLevels = new WeakMap();
    for (const level of this.draft.levels) {
      const row = element(this.body, 'tr', 'legend-track-level-row');
      this.rowLevels.set(row, level);
      const handle = iconButton(element(row, 'td'), 'grip', 'Переместить уровень', () => {}, 'legend-track-drag');
      handle.addEventListener('pointerdown', event => this.startDrag(event, row, handle));
      handle.addEventListener('keydown', event => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const from = this.draft.levels.indexOf(level), to = from + (event.key === 'ArrowUp' ? -1 : 1);
        if (to < 0 || to >= this.draft.levels.length) return;
        this.draft.levels.splice(to, 0, this.draft.levels.splice(from, 1)[0]);
        const destination = this.body.children[to];
        this.body.insertBefore(row, to > from ? destination.nextSibling : destination);
        this.updateStandardValues();
        handle.focus();
      });
      const name = element(element(row, 'td'), 'input', 'legend-track-level-name');
      name.type = 'text'; name.value = level.name;
      name.addEventListener('input', () => {
        level.name = name.value;
        this.pendingNames.add(level);
        name.setAttribute('aria-invalid', String(!level.name.trim()));
        this.draft.currentLevel = this.selectedLevel?.name ?? null;
      });
      name.addEventListener('blur', () => this.finishName(level, name));
      const sessionControls = element(element(row, 'td'), 'div', 'legend-track-threshold-controls');
      const adjustSessions = delta => {
        if (this.saving) return;
        if (!model.count(level.sessions)) {
          new Notice(this.t('Сессии должны быть целым числом от 0')); return;
        }
        const next = level.sessions + delta;
        if (!model.count(next)) return;
        this.setStandardValues(false);
        level.sessions = next;
        sessions.value = String(next);
        sessions.setAttribute('aria-invalid', 'false');
      };
      iconButton(sessionControls, 'minus', 'Уменьшить порог сессий', () => adjustSessions(-1));
      const sessions = element(sessionControls, 'input', 'legend-track-level-sessions');
      sessions.type = 'number'; sessions.min = '0'; sessions.step = '1';
      sessions.max = String(Number.MAX_SAFE_INTEGER); sessions.value = String(level.sessions);
      sessions.inputMode = 'numeric';
      sessions.addEventListener('input', () => {
        const next = sessions.value.trim() === '' ? NaN : Number(sessions.value);
        if (!Object.is(next, level.sessions)) this.setStandardValues(false);
        level.sessions = next;
        sessions.setAttribute('aria-invalid', String(!model.count(level.sessions)));
      });
      iconButton(sessionControls, 'plus', 'Увеличить порог сессий', () => adjustSessions(1));
      iconButton(element(row, 'td'), 'trash', 'Удалить уровень', () => {
        const index = this.draft.levels.indexOf(level), wasSelected = this.selectedLevel === level;
        model.removeLevel(this.draft, level);
        this.pendingNames.delete(level);
        if (wasSelected) this.selectedLevel = this.draft.levels[index - 1] || this.draft.levels[index] || null;
        this.draft.currentLevel = this.selectedLevel?.name ?? null;
        this.updateStandardValues();
        this.renderRows();
      }, 'legend-track-delete');
    }
    this.updateLanguage();
  }

  startDrag(event, row, handle) {
    if (this.saving) return;
    const original = this.draft.levels.slice();
    startRowDrag(this, event, row, handle, '.legend-track-level-row',
      (from, to) => this.draft.levels.splice(to, 0, this.draft.levels.splice(from, 1)[0]),
      (cancelled, rows, from, to) => {
        if (cancelled) { this.draft.levels = original; this.renderRows(); }
        else if (from !== to) this.updateStandardValues();
      });
  }

  async commit() {
    if (this.saving) return;
    if (!model.count(this.totalValue)) {
      new Notice(this.t('Всего сессий должно быть целым числом от 0')); return;
    }
    if (this.totalValue < this.currentSessions()) {
      new Notice(this.t('Всего сессий не может быть меньше текущих сессий')); return;
    }
    for (const level of Array.from(this.pendingNames)) {
      const row = Array.from(this.body.children).find(item => this.rowLevels.get(item) === level);
      if (row) this.finishName(level, row.querySelector('.legend-track-level-name'));
    }
    if (this.draft.levels.some(level => !level.name.trim())) {
      new Notice(this.t('Название уровня не должно быть пустым')); return;
    }
    if (this.draft.levels.some(level => !model.count(level.sessions))) {
      new Notice(this.t('Сессии должны быть целым числом от 0')); return;
    }
    this.cleanupDrag?.();
    this.saving = true;
    for (const control of this.contentEl.querySelectorAll('button, input')) control.disabled = true;
    try { await this.saveLevels(this.draft, this.baseline); this.close(); }
    catch (error) {
      new Notice(this.t(error.message));
      for (const control of this.contentEl.querySelectorAll('button, input')) control.disabled = false;
    } finally { this.saving = false; }
  }

  onClose() {
    this.cleanupDrag?.();
    this.stopWatchingKeyboard?.();
    this.stopWatchingKeyboard = null;
    this.contentEl.replaceChildren();
  }
}

module.exports = { drawTracker, LevelsModal, element, iconButton, translateLabels, startRowDrag };

},
"./counter-ui": function(module, exports, require) {
'use strict';

const { Modal, Platform } = require('obsidian');
const { LevelsModal, element, iconButton, translateLabels, startRowDrag } = require('./ui');
const { INVALID_VALUE, INVALID_MAX, ABOVE_MAX, maximum, atLimit } = require('./counters');
const { SOURCE_NAME } = require('./model');

function field(parent, counterName, key, act, t, inline = false) {
  const label = { name: 'Название счётчика', value: 'Значение счётчика', max: 'Максимум' }[key];
  const group = inline ? element(parent, 'div', `legend-track-counter-field legend-track-counter-${key}`) : parent;
  const display = inline ? element(group, 'button', 'legend-track-button legend-track-counter-display') : null;
  const number = display && key === 'value' ? element(display, 'span') : display;
  const target = display && key === 'value' ? element(display, 'span', 'legend-track-target') : null;
  const inputLabel = element(group, 'label', 'legend-track-counter-input-label');
  const caption = element(inputLabel, 'span', 'legend-track-sr-only');
  const input = element(inputLabel, 'input');
  input.type = 'text';
  if (key === 'max') input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.hidden = inline;
  let value = '', baseline = '', editing = false, pending = false, retained = false;

  function showValue() {
    if (!inline) return;
    number.textContent = value;
    display.hidden = false;
    input.hidden = true;
  }

  async function finish(restoreFocus = false) {
    if (!editing) return;
    editing = false;
    const changed = input.value !== baseline;
    if (!changed) {
      input.value = value;
      showValue();
      if (restoreFocus) display?.focus();
      return;
    }
    pending = true;
    const result = await act({ type: key, counterName, input: input.value, baseline, fromSettings: !inline });
    pending = false;
    if (!editing) {
      retained = !!result?.error && ![INVALID_VALUE, INVALID_MAX, ABOVE_MAX].includes(result.error);
      if (retained) return;
      const current = result?.counters?.find(counter => (counter[SOURCE_NAME] ?? counter.name) === counterName);
      if (current) value = current[key] ?? '0';
      input.value = value;
      showValue();
      if (restoreFocus && display?.isConnected) display.focus();
    }
  }

  if (display) {
    display.type = 'button';
    display.addEventListener('click', event => {
      event.stopPropagation();
      if (pending) return;
      input.hidden = false;
      display.hidden = true;
      input.focus();
      input.select();
    });
    input.addEventListener('input', () => { number.textContent = input.value; });
  }
  input.addEventListener('focus', () => { baseline = value; editing = true; });
  input.addEventListener('blur', () => finish());
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (display) finish(true);
    else input.blur();
  });

  return {
    update(counter) {
      value = counter[key] ?? '0';
      if (target) {
        const max = maximum(counter);
        target.textContent = max === null ? '' : ' / ' + max;
      }
      caption.textContent = `${t(label)}: ${counter.name}`;
      if (!editing && !pending && !retained && input.value !== value) input.value = value;
      if (display && !display.hidden && number.textContent !== value) number.textContent = value;
    },
    finish
  };
}

function steps(parent, counterName, act, t, key, inline = false) {
  const isMax = key === 'max';
  const step = delta => act({ type: isMax ? 'maxStep' : 'step', counterName, delta, fromSettings: !inline });
  iconButton(parent, 'minus', isMax ? 'Уменьшить максимум' : 'Уменьшить значение', () => step(-1));
  const value = field(parent, counterName, key, act, t, inline);
  const plus = iconButton(parent, 'plus', isMax ? 'Увеличить максимум' : 'Увеличить значение', () => step(1));
  return {
    update(counter) {
      value.update(counter);
      if (inline) plus.hidden = atLimit(counter);
    },
    finish: value.finish
  };
}

function syncRows(parent, rows, counters, makeRow, keepOrder = false) {
  const names = new Set(counters.map(counter => counter.name));
  for (const [counterName, row] of rows) {
    if (names.has(counterName)) continue;
    row.dispose?.();
    parent.removeChild(row.el);
    rows.delete(counterName);
  }
  counters.forEach((counter, index) => {
    let row = rows.get(counter.name);
    if (!row) {
      row = makeRow(counter.name);
      rows.set(counter.name, row);
    }
    const current = parent.children[index];
    if (!keepOrder && current !== row.el) parent.insertBefore(row.el, current || null);
    row.name.update(counter);
    row.value.update(counter);
    row.max?.update(counter);
  });
}

function counterWidget(root, act, settings, t) {
  root.classList.add('legend-track-widget', 'legend-track-counters-widget');
  const grid = element(root, 'div', 'legend-track-counters-grid');
  const footer = element(root, 'div', 'legend-track-counters-footer');
  iconButton(footer, 'gear', 'Настройки счётчиков', settings);
  const rows = new Map();
  const markRows = () => {
    const cards = Array.from(grid.children);
    const tops = cards.map(card => card.offsetTop);
    cards.forEach((card, index) => {
      card.classList.toggle('legend-track-counter-separated', index > 0 && tops[index] === tops[index - 1]);
    });
  };
  const ResizeObserver = root.ownerDocument.defaultView?.ResizeObserver;
  const observer = ResizeObserver ? new ResizeObserver(markRows) : null;
  observer?.observe(grid);
  function makeRow(counterName) {
    const el = element(grid, 'div', 'legend-track-counter');
    const name = field(el, counterName, 'name', act, t, true);
    const controls = element(el, 'div', 'legend-track-controls');
    const value = steps(controls, counterName, act, t, 'value', true);
    observer?.observe(el);
    return { el, name, value, dispose: () => observer?.unobserve(el) };
  }
  return {
    update(data) {
      syncRows(grid, rows, data.counters, makeRow);
      translateLabels(root, t);
      markRows();
    },
    updateValue(counter) { rows.get(counter.name)?.value.update(counter); },
    dispose() { observer?.disconnect(); }
  };
}

class CountersModal extends Modal {
  constructor(app, data, act, t) {
    super(app);
    this.data = data;
    this.act = act;
    this.t = t;
    this.rows = new Map();
  }

  onOpen() {
    this.containerEl.classList.add('legend-track-modal-container');
    this.modalEl.classList.add('legend-track-modal', 'legend-track-counter-modal');
    if (Platform.isPhone) this.modalEl.classList.add('legend-track-counter-phone');
    this.contentEl.classList.add('legend-track-modal-content');
    const scroll = element(this.contentEl, 'div', 'legend-track-settings-scroll');
    const table = element(scroll, 'table', 'legend-track-levels legend-track-counter-settings');
    const headings = element(element(table, 'thead'), 'tr');
    element(headings, 'th');
    element(headings, 'th');
    this.valueHeading = element(headings, 'th');
    this.maxHeading = element(headings, 'th');
    element(headings, 'th');
    this.body = element(table, 'tbody');
    const footer = element(element(table, 'tfoot'), 'tr', 'legend-track-add-row');
    element(footer, 'td');
    const addCell = element(footer, 'td');
    addCell.setAttribute('colspan', '3');
    element(footer, 'td');
    iconButton(addCell, 'plus', 'Добавить счётчик', () => this.act({ type: 'add' }), 'legend-track-add');
    this.update(this.data);
    LevelsModal.prototype.watchMobileKeyboard.call(this, scroll);
  }

  update(data) {
    if (this.cleanupDrag && (data.counters.length !== this.data.counters.length ||
        data.counters.some((counter, index) => counter.name !== this.data.counters[index].name))) {
      this.cleanupDrag();
    }
    this.data = data;
    if (!this.body) return;
    this.valueHeading.textContent = this.t('Значение');
    this.maxHeading.textContent = this.t('Максимум');
    for (const row of this.rows.values()) {
      row.valueHeading.textContent = this.valueHeading.textContent;
      row.maxHeading.textContent = this.maxHeading.textContent;
    }
    syncRows(this.body, this.rows, data.counters, counterName => this.makeRow(counterName), !!this.cleanupDrag);
    translateLabels(this.contentEl, this.t);
  }

  updateLanguage() { this.update(this.data); }

  updateValue(counter) { this.rows.get(counter.name)?.value.update(counter); }

  makeRow(counterName) {
    const el = element(this.body, 'tr', 'legend-track-counter-setting');
    el.dataset.counterName = counterName;
    const handle = iconButton(element(el, 'td'), 'grip', 'Переместить счётчик', () => {}, 'legend-track-drag');
    handle.addEventListener('pointerdown', event => this.startDrag(event, el, handle));
    handle.addEventListener('keydown', event => {
      const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!direction) return;
      event.preventDefault();
      const index = this.data.counters.findIndex(counter => counter.name === counterName);
      const target = this.data.counters[index + direction];
      if (target) this.act({ type: 'move', counterName, target: target.name });
    });
    const name = field(element(el, 'td'), counterName, 'name', this.act, this.t);
    const valueCell = element(el, 'td');
    const valueHeading = element(valueCell, 'div', 'legend-track-value-heading', this.t('Значение'));
    const controls = element(valueCell, 'div', 'legend-track-threshold-controls');
    const value = steps(controls, counterName, this.act, this.t, 'value');
    const maxCell = element(el, 'td');
    const maxHeading = element(maxCell, 'div', 'legend-track-max-heading', this.t('Максимум'));
    const maxControls = element(maxCell, 'div', 'legend-track-threshold-controls');
    const max = steps(maxControls, counterName, this.act, this.t, 'max');
    iconButton(element(el, 'td'), 'trash', 'Удалить счётчик', () => this.act({ type: 'remove', counterName }), 'legend-track-delete');
    return { el, name, value, max, valueHeading, maxHeading };
  }

  startDrag(event, row, handle) {
    startRowDrag(this, event, row, handle, '.legend-track-counter-setting', null,
      async (cancelled, original, from, to) => {
        if (from === to) return;
        if (cancelled) return this.update(this.data);
        const result = await this.act({ type: 'move', counterName: row.dataset.counterName,
          target: original[to].dataset.counterName });
        if (result?.error) this.update(this.data);
      });
  }

  onClose() {
    this.cleanupDrag?.();
    this.stopWatchingKeyboard?.();
    for (const row of this.rows.values()) {
      row.name.finish();
      row.value.finish();
      row.max.finish();
    }
    this.body = null;
    this.rows.clear();
    this.contentEl.replaceChildren();
  }
}

module.exports = { counterWidget, CountersModal };

},
"./main": function(module, exports, require) {
'use strict';

const { Plugin, PluginSettingTab, Setting, MarkdownView, MarkdownRenderChild, Notice } = require('obsidian');
const model = require('./model');
const counters = require('./counters');
const documentModel = require('./document');
const { drawTracker, LevelsModal } = require('./ui');
const { counterWidget, CountersModal } = require('./counter-ui');
const { translate } = require('./i18n');
const COUNTER_SETTLE_MS = 100;

class LegendTrackSettingsTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }

  display() {
    this.containerEl.replaceChildren();
    const setting = new Setting(this.containerEl);
    const group = this.containerEl.ownerDocument.createElement('div');
    group.className = 'legend-track-language-switch';
    group.setAttribute('role', 'group');
    setting.nameEl.id = 'legend-track-language-label';
    group.setAttribute('aria-labelledby', setting.nameEl.id);
    setting.controlEl.appendChild(group);
    const buttons = [];
    const refresh = () => {
      setting.setName(this.plugin.t('Язык интерфейса'))
        .setDesc(this.plugin.t('Язык надписей и уведомлений Legend Track.'));
      for (const [language, button] of buttons) {
        button.setAttribute('aria-pressed', String(this.plugin.settings.language === language));
      }
    };
    for (const [language, label] of [['ru', 'Русский'], ['en', 'English']]) {
      const button = group.ownerDocument.createElement('button');
      button.type = 'button'; button.textContent = label; button.lang = language;
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        buttons.forEach(([, item]) => { item.disabled = true; });
        try { await this.plugin.setLanguage(language); }
        catch { new Notice(this.plugin.t('Не удалось сохранить язык')); }
        finally {
          buttons.forEach(([, item]) => { item.disabled = false; });
          refresh();
        }
      });
      buttons.push([language, button]);
      group.appendChild(button);
    }
    refresh();
  }
}

class LegendTrack extends Plugin {
  async onload() {
    const saved = await this.loadData();
    this.settings = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
    this.settings.language = this.settings.language === 'en' ? 'en' : 'ru';
    this.settingsQueue = Promise.resolve();
    this.records = new Set();
    this.modals = new Set();
    this.errors = new Set();
    this.queues = new Map();
    this.counterBursts = new Map();
    this.stopping = false;
    this.stopped = false;
    this.trackerCommand = this.addInsertCommand('add-tracker', 'Добавить трекер уровней', 'legend-track', model.createTracker);
    this.counterCommand = this.addInsertCommand('add-counter', 'Добавить счётчик', counters.LANGUAGE,
      () => counters.create(this.t('Счётчик')));
    this.addSettingTab(new LegendTrackSettingsTab(this.app, this));
    this.registerMarkdownCodeBlockProcessor('legend-track', (source, el, context) => this.render(source, el, context));
    this.registerMarkdownCodeBlockProcessor(counters.LANGUAGE, (source, el, context) =>
      this.render(source, el, context, counters.LANGUAGE));
    this.registerEvent(this.app.workspace.on('editor-change', () => this.refresh()));
    this.registerEvent(this.app.vault.on('modify', () => this.refresh()));
    this.register(() => {
      this.stopping = true;
      for (const record of this.counterBursts.keys()) this.flushCounterSteps(record);
      const writes = [...this.queues.values()];
      if (writes.length) Promise.allSettled(writes).then(() => { this.stopped = true; });
      else this.stopped = true;
      for (const record of this.records) record.counterWidget?.dispose();
      this.records.clear();
      for (const modal of this.modals) modal.close();
      this.modals.clear(); this.errors.clear();
    });
  }

  t(text) { return translate(this.settings.language, text); }

  addInsertCommand(id, name, language, create) {
    return this.addCommand({ id, name: this.t(name), editorCallback: editor => {
      const newline = editor.getValue().includes('\r\n') ? '\r\n' : '\n';
      const cursor = editor.getCursor();
      const content = documentModel.creation(create(), newline, language);
      const prefix = cursor.ch === 0 ? '' : newline;
      editor.transaction({ changes: [{ from: cursor, to: cursor, text: prefix + content + newline }] }, 'legend-track');
    } });
  }

  setLanguage(language) {
    if (language !== 'ru' && language !== 'en') return Promise.reject(new Error('Unsupported language'));
    const pending = this.settingsQueue.catch(() => {}).then(async () => {
      const settings = { ...this.settings, language };
      await this.saveData(settings);
      this.settings = settings;
      this.trackerCommand.name = this.manifest.name + ': ' + this.t('Добавить трекер уровней');
      this.counterCommand.name = this.manifest.name + ': ' + this.t('Добавить счётчик');
      for (const record of this.records) this.draw(record);
      for (const modal of this.modals) modal.updateLanguage();
      for (const message of this.errors) message.textContent = this.t(model.INVALID_DATA);
    });
    this.settingsQueue = pending;
    return pending;
  }

  render(source, el, context, language = 'legend-track') {
    let data;
    try { data = documentModel.parse(source, language).data; }
    catch {
      const pre = el.ownerDocument.createElement('pre');
      pre.textContent = source; el.appendChild(pre);
      const message = el.ownerDocument.createElement('div');
      message.textContent = this.t(model.INVALID_DATA); message.className = 'legend-track-error';
      el.appendChild(message);
      this.errors.add(message);
      const child = new MarkdownRenderChild(message);
      context.addChild(child);
      child.register(() => this.errors.delete(message));
      return;
    }
    const root = el.ownerDocument.createElement('div');
    root.dataset.legendTrack = '';
    el.appendChild(root);
    const record = { root, el, context, path: context.sourcePath, source, data, language,
      range: null, document: null, view: null };
    const child = new MarkdownRenderChild(root);
    context.addChild(child);
    this.records.add(record);
    child.register(() => {
      if (!this.stopping) this.flushCounterSteps(record);
      this.records.delete(record);
      record.counterWidget?.dispose();
    });
    for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) {
      child.registerDomEvent(root, type, event => {
        event.stopPropagation();
        if ((type === 'pointerdown' || type === 'mousedown') &&
            !(language === counters.LANGUAGE && event.target?.tagName === 'INPUT')) event.preventDefault();
      });
    }
    this.draw(record);
    const timer = setTimeout(() => {
      if (!this.records.has(record)) return;
      try { this.bind(record); } catch { /* Re-resolve when this rendered block is used. */ }
    }, 0);
    child.register(() => clearTimeout(timer));
  }

  draw(record) {
    if (record.language === counters.LANGUAGE) {
      if (!record.counterWidget) {
        record.counterWidget = counterWidget(record.root, action => this.changeCounter(record, action),
          () => this.openSettings(record), text => this.t(text));
      }
      record.counterWidget.update(this.displayedCounters(record));
      return;
    }
    drawTracker(record.root, record.data,
      type => this.enqueue(record, data => model.action(data, type)).catch(error => new Notice(this.t(error.message))),
      () => this.openSettings(record), text => this.t(text));
  }

  viewFor(record) {
    return this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view).find(view =>
      view instanceof MarkdownView && view.file?.path === record.path && view.containerEl.contains(record.root));
  }

  bind(record, suppliedText) {
    if (record.deleted) throw new Error('Трекер изменён или удалён. Обновите отображение заметки');
    const view = this.viewFor(record) || record.view;
    if (!view || view.file?.path !== record.path) throw new Error('Заметка трекера закрыта');
    const text = suppliedText === undefined ? view.getViewData() : suppliedText;
    const candidates = documentModel.blocks(text).filter(block => block.language === record.language);
    let block;
    if (record.document !== null && record.range !== null) {
      const previous = documentModel.locate(record.document, record);
      const range = documentModel.mappedRange(record.document, text, previous);
      block = candidates.find(candidate => candidate.start === range);
      if (!block) throw new Error('Трекер изменён или удалён. Обновите отображение заметки');
    } else {
      const source = documentModel.normalized(record.source);
      const info = record.context.getSectionInfo(record.el);
      if (info && documentModel.normalized(info.text) === documentModel.normalized(text)) {
        const matching = candidates.filter(candidate => info.lineStart >= candidate.startLine && info.lineStart <= candidate.endLine);
        if (matching.length === 1) block = matching[0];
      }
      if (!block) {
        const records = new Map(Array.from(this.records, item => [item.root, item]));
        const roots = Array.from(view.containerEl.querySelectorAll('[data-legend-track]')).filter(root =>
          records.get(root)?.language === record.language);
        const index = roots.indexOf(record.root);
        if (index >= 0 && roots.length === candidates.length &&
            roots.every((root, index) => {
              const item = records.get(root);
              return item && documentModel.normalized(item.source) === documentModel.normalized(candidates[index].source);
            })) block = candidates[index];
        if (index >= 0 && roots.length < candidates.length) {
          const matching = candidates.filter(candidate => documentModel.normalized(candidate.source) === source);
          const otherMatch = roots.some(root => {
            const item = records.get(root);
            return item && item !== record && documentModel.normalized(item.source) === source;
          });
          if (matching.length === 1 && !otherMatch) block = matching[0];
        }
      }
      if (block && source !== documentModel.normalized(block.source)) block = null;
    }
    if (!block) throw new Error('Не удалось однозначно найти трекер. Обновите отображение заметки');
    record.view = view; record.range = block.start; record.document = text; record.source = block.source;
    record.data = documentModel.parse(block.source, block.language).data;
    return { view, text, block };
  }

  openSettings(record) {
    try {
      this.bind(record);
      const modal = record.language === counters.LANGUAGE
        ? new CountersModal(this.app, this.displayedCounters(record), action => this.changeCounter(record, action), text => this.t(text))
        : new LevelsModal(this.app, record.data, (draft, baseline) =>
        this.enqueue(record, data => model.applySettings(data, draft, baseline)), text => this.t(text));
      if (record.language === counters.LANGUAGE) modal.record = record;
      const onClose = modal.onClose.bind(modal);
      modal.onClose = () => { onClose(); this.modals.delete(modal); };
      this.modals.add(modal);
      modal.open();
    } catch (error) { new Notice(this.t(error.message)); }
  }

  async changeCounter(record, action) {
    if (this.stopping) return;
    try {
      const nameWrite = record.counterNameWrites?.get(action.counterName);
      const targetWrite = record.counterNameWrites?.get(action.target);
      if (nameWrite || targetWrite) {
        const [counterName, target] = await Promise.all([nameWrite ?? action.counterName, targetWrite ?? action.target]);
        if (counterName === null || target === null || this.stopping) return;
        action = { ...action, counterName, target };
      }
      if (action.type === 'step') return this.stepCounter(record, action);
      for (const pending of this.counterBursts.keys()) {
        if (pending.path === record.path) this.flushCounterSteps(pending);
      }
      const write = this.enqueue(record, data => counters.apply(data, action, this.t('Счётчик')));
      if (action.type !== 'name' && action.type !== 'remove') return await write;
      const nameAfterWrite = write.then(data => action.type === 'remove' ? null :
        data.counters.find(item => item[model.SOURCE_NAME] === action.counterName)?.name ?? action.counterName,
      () => action.counterName);
      record.counterNameWrites ??= new Map();
      record.counterNameWrites.set(action.counterName, nameAfterWrite);
      try { return await write; }
      finally {
        if (record.counterNameWrites.get(action.counterName) === nameAfterWrite) record.counterNameWrites.delete(action.counterName);
      }
    } catch (error) {
      new Notice(this.t(error.message));
      return { error: error.message };
    }
  }

  displayedCounters(record) {
    let data = record.data;
    for (const burst of record.counterPreviews || []) data = counters.stepValues(data, burst, false);
    return data;
  }

  stepCounter(record, action) {
    const { counterName, delta, fromSettings = false } = action;
    let burst = this.counterBursts.get(record);
    if (burst && burst.fromSettings !== fromSettings) {
      this.flushCounterSteps(record);
      burst = null;
    }
    if (!burst) {
      this.bind(record);
      burst = { deltas: new Map(), timer: null, fromSettings };
      record.counterPreviews ??= new Set();
      record.counterPreviews.add(burst);
      this.counterBursts.set(record, burst);
    }
    const persisted = record.data.counters.find(item => item.name === counterName);
    if (!persisted) return;
    let previous = persisted;
    for (const preview of record.counterPreviews) {
      if (preview !== burst) previous = counters.stepValue(previous, preview.deltas.get(counterName), preview.fromSettings);
    }
    const current = counters.stepValue(previous, burst.deltas.get(counterName), fromSettings);
    const counter = counters.stepValue(current, BigInt(delta), fromSettings);
    const net = BigInt(counter.value) - BigInt(previous.value);
    if (net) burst.deltas.set(counterName, net);
    else burst.deltas.delete(counterName);
    clearTimeout(burst.timer);
    burst.timer = setTimeout(() => this.flushCounterSteps(record), COUNTER_SETTLE_MS);
    record.counterWidget.updateValue(counter);
    for (const modal of this.modals) {
      if (modal.record === record) modal.updateValue(counter);
    }
  }

  flushCounterSteps(record) {
    const burst = this.counterBursts.get(record);
    if (!burst) return;
    clearTimeout(burst.timer);
    this.counterBursts.delete(record);
    const clearPreview = () => record.counterPreviews.delete(burst);
    if (!burst.deltas.size) {
      clearPreview();
      return;
    }
    return this.enqueue(record, data => counters.stepValues(data, burst), clearPreview).catch(error => {
      clearPreview();
      new Notice(this.t(error.message));
      if (record.root.isConnected && !record.deleted && !this.stopping) this.draw(record);
      this.refresh();
    });
  }

  enqueue(record, transform, onWritten) {
    try { this.bind(record); } catch (error) { return Promise.reject(error); }
    const previous = this.queues.get(record.path) || Promise.resolve();
    const pending = previous.catch(() => {}).then(() => this.commit(record, transform, onWritten));
    this.queues.set(record.path, pending);
    pending.then(() => {
      if (this.queues.get(record.path) === pending) this.queues.delete(record.path);
    }, () => {
      if (this.queues.get(record.path) === pending) this.queues.delete(record.path);
    });
    return pending;
  }

  async commit(record, transform, onWritten) {
    if (this.stopped || (this.stopping && !onWritten)) throw new Error('Legend Track отключён');
    const { view } = this.bind(record);
    const leaf = view.leaf;
    const original = leaf.getViewState();
    const reading = view.getMode() === 'preview';
    const ephemeral = view.getEphemeralState();
    try {
      if (reading) await leaf.setViewState({ ...original, state: { ...original.state, mode: 'source' } });
      if (this.stopped || (this.stopping && !onWritten) || leaf.view !== view || view.file?.path !== record.path) {
        throw new Error('Заметка трекера изменилась');
      }
      const editor = view.editor, text = editor.getValue();
      this.bind(record, text);
      // Rebase other widgets before combining an external edit with our transaction.
      for (const other of this.records) {
        if (other === record || other.path !== record.path || other.document === null) continue;
        try { this.bind(other, text); }
        catch { /* Invalid bindings wait for a fresh render. */ }
      }
      const change = documentModel.edit(text, record, transform);
      if (!change.changed) {
        onWritten?.();
        return change.data;
      }
      const from = editor.offsetToPos(change.from), to = editor.offsetToPos(change.to);
      this.writingCounterBurst = !!onWritten;
      try { editor.transaction({ changes: [{ from, to, text: change.text }] }, 'legend-track'); }
      finally { this.writingCounterBurst = false; }
      const updated = editor.getValue();
      const shift = updated.length - text.length;
      // Rebase live bindings against this exact transaction before any rerender.
      for (const other of this.records) {
        if (other.path !== record.path || other.document !== text || other.range === null) continue;
        if (change.data === null && other.range === change.block.start) other.deleted = true;
        if (other.range >= change.to) other.range += shift;
        other.document = updated;
      }
      if (change.data === null) record.deleted = true;
      record.range = change.block.start; record.document = updated; record.data = change.data; record.source = change.text;
      onWritten?.();
      await view.save();
      this.refresh();
      if (record.deleted) {
        for (const modal of this.modals) {
          if (modal.record?.deleted) modal.close();
        }
      }
      return change.data;
    } finally {
      if (reading && leaf.view === view && view.file?.path === record.path && view.getMode() === 'source') {
        await leaf.setViewState(original);
        view.setEphemeralState(ephemeral);
      }
    }
  }

  refresh() {
    if (this.stopping || this.writingCounterBurst) return;
    for (const record of this.records) {
      if (!record.root.isConnected) continue;
      try { this.bind(record); this.draw(record); }
      catch { /* The renderer replaces removed or manually damaged blocks. */ }
    }
    for (const modal of this.modals) {
      if (!modal.record || modal.record.deleted) continue;
      try { this.bind(modal.record); modal.update(this.displayedCounters(modal.record)); }
      catch { /* Keep open settings until the block can be resolved again. */ }
    }
  }
}

module.exports = LegendTrack;

}
};
const cache = Object.create(null);
function load(name) {
  if (name === 'obsidian') return nativeRequire(name);
  if (!modules[name]) throw new Error('Unknown module: ' + name);
  if (!cache[name]) { const entry = { exports: {} }; cache[name] = entry; modules[name](entry, entry.exports, load); }
  return cache[name].exports;
}
module.exports = load("./main");
