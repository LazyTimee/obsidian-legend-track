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
