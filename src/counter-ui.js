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
