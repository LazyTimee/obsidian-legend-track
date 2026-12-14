'use strict';

const { INVALID_DATA, SOURCE_NAME } = require('./model');
const LANGUAGE = 'legend-track-counters';
const STALE = 'Счётчик изменился. Проверьте введённое значение';
const INVALID_VALUE = 'Введите целое число';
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
    names.add(counter.name);
  }
  return data;
}

function add(data, defaultName) {
  const counter = { name: nameFor(defaultName, data.counters), value: '0' };
  return { ...data, counters: [...data.counters, counter] };
}

function create(defaultName) { return add({ counters: [] }, defaultName); }

function stepValue(counter, delta) {
  return delta ? { ...counter, value: String(BigInt(counter.value) + delta) } : counter;
}

function stepValues(data, deltas, requireAll = true) {
  if (requireAll && [...deltas.keys()].some(name => !data.counters.some(counter => counter.name === name))) {
    throw new Error(STALE);
  }
  const rows = data.counters.map(counter => stepValue(counter, deltas.get(counter.name)));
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
      counters[index] = stepValue(counter, BigInt(action.delta));
      break;
    case 'name':
    case 'value': {
      const key = action.type, input = action.input.trim();
      if (counter[key] !== action.baseline) throw new Error(STALE);
      if (key === 'value' && !/^[+-]?\d+$/.test(input)) throw new Error(INVALID_VALUE);
      const value = key === 'name' ? nameFor(input || defaultName, counters, counter.name) : String(BigInt(input));
      counters[index] = { ...counter, [key]: value };
      if (key === 'name' && value !== counter.name) counters[index][SOURCE_NAME] = counter.name;
      break;
    }
    default:
      throw new Error(INVALID_DATA);
  }
  return { ...data, counters };
}

module.exports = { LANGUAGE, INVALID_VALUE, validate, create, apply, stepValue, stepValues };
