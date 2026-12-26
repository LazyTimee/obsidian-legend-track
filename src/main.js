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
