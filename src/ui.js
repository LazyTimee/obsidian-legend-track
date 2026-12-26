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
