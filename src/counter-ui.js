'use strict';

const { Modal } = require('obsidian');
const { LevelsModal, element, iconButton, translateLabels } = require('./ui');
const { INVALID_VALUE } = require('./counters');
const { SOURCE_NAME } = require('./model');

function field(parent, counterName, key, act, t, inline = false) {
  const label = key === 'name' ? 'Название счётчика' : 'Значение счётчика';
  const group = inline ? element(parent, 'div', `legend-track-counter-field legend-track-counter-${key}`) : parent;
  const display = inline ? element(group, 'button', 'legend-track-button legend-track-counter-display') : null;
  const inputLabel = element(group, 'label', 'legend-track-counter-input-label');
  const caption = element(inputLabel, 'span', 'legend-track-sr-only');
  const input = element(inputLabel, 'input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.hidden = inline;
  let value = '', baseline = '', editing = false, pending = false, retained = false;

  function showValue() {
    if (!inline) return;
    display.textContent = value;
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
    const result = await act({ type: key, counterName, input: input.value, baseline });
    pending = false;
    if (!editing) {
      retained = !!result?.error && result.error !== INVALID_VALUE;
      if (retained) return;
      const current = result?.counters?.find(counter => (counter[SOURCE_NAME] ?? counter.name) === counterName);
      if (current) value = current[key];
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
    input.addEventListener('input', () => { display.textContent = input.value; });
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
      value = counter[key];
      caption.textContent = `${t(label)}: ${counter.name}`;
      if (!editing && !pending && !retained && input.value !== value) input.value = value;
      if (display && !display.hidden && display.textContent !== value) display.textContent = value;
    },
    finish
  };
}

function steps(parent, counterName, act, makeValue) {
  iconButton(parent, 'minus', 'Уменьшить значение', () => act({ type: 'step', counterName, delta: -1 }));
  const value = makeValue();
  iconButton(parent, 'plus', 'Увеличить значение', () => act({ type: 'step', counterName, delta: 1 }));
  return value;
}

function syncRows(parent, rows, counters, makeRow) {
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
    if (current !== row.el) parent.insertBefore(row.el, current || null);
    row.name.update(counter);
    row.value.update(counter);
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
    const value = steps(controls, counterName, act, () => field(controls, counterName, 'value', act, t, true));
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
    this.contentEl.classList.add('legend-track-modal-content');
    const scroll = element(this.contentEl, 'div', 'legend-track-settings-scroll');
    const table = element(scroll, 'table', 'legend-track-levels legend-track-counter-settings');
    this.body = element(table, 'tbody');
    const footer = element(element(table, 'tfoot'), 'tr', 'legend-track-add-row');
    element(footer, 'td');
    const addCell = element(footer, 'td');
    addCell.setAttribute('colspan', '2');
    element(footer, 'td');
    iconButton(addCell, 'plus', 'Добавить счётчик', () => this.act({ type: 'add' }), 'legend-track-add');
    this.update(this.data);
    LevelsModal.prototype.watchMobileKeyboard.call(this, scroll);
  }

  update(data) {
    this.data = data;
    if (!this.body) return;
    syncRows(this.body, this.rows, data.counters, counterName => this.makeRow(counterName));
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
    const controls = element(element(el, 'td'), 'div', 'legend-track-threshold-controls');
    const value = steps(controls, counterName, this.act, () => field(controls, counterName, 'value', this.act, this.t));
    iconButton(element(el, 'td'), 'trash', 'Удалить счётчик', () => this.act({ type: 'remove', counterName }), 'legend-track-delete');
    return { el, name, value };
  }

  startDrag(event, row, handle) {
    if (event.button !== 0) return;
    event.preventDefault();
    this.cleanupDrag?.();
    const doc = row.ownerDocument, pointerId = event.pointerId;
    let target;
    row.classList.add('legend-track-dragging');
    handle.setPointerCapture?.(pointerId);
    const move = next => {
      if (next.pointerId !== pointerId) return;
      next.preventDefault();
      target?.classList.remove('legend-track-counter-drop');
      const candidate = doc.elementFromPoint(next.clientX, next.clientY)?.closest('.legend-track-counter-setting');
      target = candidate && candidate !== row && candidate.parentElement === this.body ? candidate : null;
      target?.classList.add('legend-track-counter-drop');
    };
    const finish = next => {
      if (next.pointerId !== pointerId) return;
      this.cleanupDrag();
      if (next.type === 'pointerup' && target) {
        this.act({ type: 'move', counterName: row.dataset.counterName, target: target.dataset.counterName });
      }
    };
    doc.addEventListener('pointermove', move, { passive: false });
    doc.addEventListener('pointerup', finish);
    doc.addEventListener('pointercancel', finish);
    this.cleanupDrag = () => {
      doc.removeEventListener('pointermove', move);
      doc.removeEventListener('pointerup', finish);
      doc.removeEventListener('pointercancel', finish);
      row.classList.remove('legend-track-dragging');
      target?.classList.remove('legend-track-counter-drop');
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      this.cleanupDrag = null;
    };
  }

  onClose() {
    this.cleanupDrag?.();
    this.stopWatchingKeyboard?.();
    for (const row of this.rows.values()) {
      row.name.finish();
      row.value.finish();
    }
    this.body = null;
    this.rows.clear();
    this.contentEl.replaceChildren();
  }
}

module.exports = { counterWidget, CountersModal };
