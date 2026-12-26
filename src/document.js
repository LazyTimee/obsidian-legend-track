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
