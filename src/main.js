'use strict';

const { Plugin, PluginSettingTab, Setting, MarkdownView, MarkdownRenderChild, Notice } = require('obsidian');
const model = require('./model');
const documentModel = require('./document');
const { drawTracker, LevelsModal } = require('./ui');
const { translate } = require('./i18n');

class LegendTrackSettingsTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }

  display() {
    this.containerEl.replaceChildren();
    const setting = new Setting(this.containerEl);
    const group = this.containerEl.ownerDocument.createElement('div');
    group.className = 'legend-track-language-switch';
    group.setAttribute('role', 'group');
    setting.controlEl.appendChild(group);
    const buttons = [];
    const refresh = () => {
      setting.setName(this.plugin.t('Язык интерфейса'))
        .setDesc(this.plugin.t('Язык надписей и уведомлений Legend Track.'));
      group.setAttribute('aria-label', this.plugin.t('Язык интерфейса'));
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
    this.stopped = false;
    this.trackerCommand = this.addCommand({ id: 'add-tracker', name: this.t('Добавить трекер'),
      editorCallback: editor => {
        const newline = editor.getValue().includes('\r\n') ? '\r\n' : '\n';
        const cursor = editor.getCursor();
        const content = documentModel.creation(model.createTracker(), newline);
        const prefix = cursor.ch === 0 ? '' : newline;
        editor.transaction({ changes: [{ from: cursor, to: cursor, text: prefix + content + newline }] }, 'legend-track');
      }
    });
    this.addSettingTab(new LegendTrackSettingsTab(this.app, this));
    this.registerMarkdownCodeBlockProcessor('legend-track', (source, el, context) => this.render(source, el, context));
    this.registerEvent(this.app.workspace.on('editor-change', () => this.refresh()));
    this.registerEvent(this.app.vault.on('modify', () => this.refresh()));
    this.register(() => {
      this.stopped = true;
      this.records.clear(); this.queues.clear();
      for (const modal of this.modals) modal.close();
      this.modals.clear(); this.errors.clear();
    });
  }

  t(text) { return translate(this.settings.language, text); }

  setLanguage(language) {
    if (language !== 'ru' && language !== 'en') return Promise.reject(new Error('Unsupported language'));
    const pending = this.settingsQueue.catch(() => {}).then(async () => {
      const settings = { ...this.settings, language };
      await this.saveData(settings);
      this.settings = settings;
      this.trackerCommand.name = this.manifest.name + ': ' + this.t('Добавить трекер');
      for (const record of this.records) this.draw(record);
      for (const modal of this.modals) modal.updateLanguage();
      for (const message of this.errors) message.textContent = this.t(model.INVALID_DATA);
    });
    this.settingsQueue = pending;
    return pending;
  }

  render(source, el, context) {
    let data;
    try { data = documentModel.parse(source).data; }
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
    const record = { root, el, context, path: context.sourcePath, source, data,
      range: null, document: null, view: null };
    const child = new MarkdownRenderChild(root);
    context.addChild(child);
    this.records.add(record);
    child.register(() => this.records.delete(record));
    for (const type of ['pointerdown', 'mousedown', 'click', 'dblclick']) {
      child.registerDomEvent(root, type, event => {
        event.stopPropagation();
        if (type === 'pointerdown' || type === 'mousedown') event.preventDefault();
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
    drawTracker(record.root, record.data,
      type => this.enqueue(record, data => model.action(data, type)).catch(error => new Notice(this.t(error.message))),
      () => this.openSettings(record), text => this.t(text));
  }

  viewFor(record) {
    return this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view).find(view =>
      view instanceof MarkdownView && view.file?.path === record.path && view.containerEl.contains(record.root));
  }

  bind(record, suppliedText) {
    const view = this.viewFor(record) || record.view;
    if (!view || view.file?.path !== record.path) throw new Error('Заметка трекера закрыта');
    const text = suppliedText === undefined ? view.getViewData() : suppliedText;
    const candidates = documentModel.blocks(text);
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
        const roots = Array.from(view.containerEl.querySelectorAll('[data-legend-track]'));
        const records = new Map(Array.from(this.records, item => [item.root, item]));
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
    record.data = documentModel.parse(block.source).data;
    return { view, text, block };
  }

  openSettings(record) {
    try {
      this.bind(record);
      const modal = new LevelsModal(this.app, record.data, (draft, baseline) =>
        this.enqueue(record, data => model.applySettings(data, draft, baseline)), text => this.t(text));
      const onClose = modal.onClose.bind(modal);
      modal.onClose = () => { onClose(); this.modals.delete(modal); };
      this.modals.add(modal);
      modal.open();
    } catch (error) { new Notice(this.t(error.message)); }
  }

  enqueue(record, transform) {
    try { this.bind(record); } catch (error) { return Promise.reject(error); }
    const previous = this.queues.get(record.path) || Promise.resolve();
    const pending = previous.catch(() => {}).then(() => this.commit(record, transform));
    this.queues.set(record.path, pending);
    pending.then(() => {
      if (this.queues.get(record.path) === pending) this.queues.delete(record.path);
    }, () => {
      if (this.queues.get(record.path) === pending) this.queues.delete(record.path);
    });
    return pending;
  }

  async commit(record, transform) {
    if (this.stopped) throw new Error('Legend Track отключён');
    const { view } = this.bind(record);
    const leaf = view.leaf;
    const original = leaf.getViewState();
    const reading = view.getMode() === 'preview';
    const ephemeral = view.getEphemeralState();
    try {
      if (reading) await leaf.setViewState({ ...original, state: { ...original.state, mode: 'source' } });
      if (this.stopped || leaf.view !== view || view.file?.path !== record.path) throw new Error('Заметка трекера изменилась');
      const editor = view.editor, text = editor.getValue();
      this.bind(record, text);
      // Rebase other widgets before combining an external edit with our transaction.
      for (const other of this.records) {
        if (other === record || other.path !== record.path || other.document === null) continue;
        try { this.bind(other, text); }
        catch { /* Invalid bindings wait for a fresh render. */ }
      }
      const change = documentModel.edit(text, record, transform);
      if (!change.changed) return;
      const from = editor.offsetToPos(change.from), to = editor.offsetToPos(change.to);
      editor.transaction({ changes: [{ from, to, text: change.text }] }, 'legend-track');
      const updated = editor.getValue();
      const shift = updated.length - text.length;
      // Rebase live bindings against this exact transaction before any rerender.
      for (const other of this.records) {
        if (other.path !== record.path || other.document !== text || other.range === null) continue;
        if (other.range >= change.to) other.range += shift;
        other.document = updated;
      }
      record.range = change.block.start; record.document = updated; record.data = change.data; record.source = change.text;
      await view.save();
      this.refresh();
    } finally {
      if (reading && leaf.view === view && view.file?.path === record.path && view.getMode() === 'source') {
        await leaf.setViewState(original);
        view.setEphemeralState(ephemeral);
      }
    }
  }

  refresh() {
    if (this.stopped) return;
    for (const record of this.records) {
      if (!record.root.isConnected) continue;
      try { this.bind(record); this.draw(record); }
      catch { /* The renderer replaces removed or manually damaged blocks. */ }
    }
  }
}

module.exports = LegendTrack;
