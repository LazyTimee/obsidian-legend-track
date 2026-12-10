# Legend Track

English | [Русский](README.ru.md)

Keep track of character levels and campaign sessions in your Obsidian notes. Customize levels and session milestones, level up manually, and keep progress with the note.

The interface is available in Russian and English. Russian is selected by default.

## Features

- Separate counters for sessions at the current level and across the campaign.
- Custom level names, session milestones, and row order.
- Manual level advancement when a milestone is reached.
- Standard milestone calculation or your own values.
- Multiple independent trackers in one note.
- Interactive widgets in Live Preview and Reading view on desktop and mobile.
- Support for [Easy Columns](https://github.com/LazyTimee/obsidian-easy-columns).
- Undo and redo through Obsidian's editor history.

## Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/LazyTimee/obsidian-legend-track/releases/latest).
2. Create `.obsidian/plugins/legend-track/` in your vault and place these three files in it.
3. Open **Settings → Community plugins**, allow community plugins, and enable **Legend Track**. Restart Obsidian if the plugin does not appear in the list.

To update, replace these three files with those from the new release and reload the plugin. Keep your existing `data.json`.

## Quick start

1. Open a note in editing mode.
2. Place the cursor where you want the tracker.
3. Run **Legend Track: Add tracker** from the command palette. With the default Russian interface, the command is **Legend Track: Добавить трекер**.
4. Click **⚙**, configure your levels, and click **Save**.

A new tracker starts with ten levels named “1” through “10”. The first level is selected, both counters are zero, and **Standard** mode is enabled.

### Working with the tracker

- Use **− / +** beside the level to select the previous or next row without resetting sessions.
- Use **− / +** beside sessions to adjust both the current and total counters by one.
- **↑** appears when the milestone is reached. Click it to advance a level and reset only the current-level sessions. Level advancement is never automatic.
- Open **⚙** to rename levels, change milestones, and add or delete rows. Reorder rows by dragging the handle with a mouse or touch; use the up and down arrow keys when the handle is focused.
- **Standard** recalculates milestones using the level order and number of rows. Editing a milestone manually turns it off; enabling it again replaces manual values.
- **Total sessions** below the table lets you edit the campaign total. It cannot be lower than the current-level sessions.
- The circular arrow to the right of the total counter's plus button resets both counters and selects the first level, keeping the table and **Standard** mode.

Changes in the level settings window apply when you click **Save**. **Cancel** or closing the window discards them.

## Settings

Open **Settings → Legend Track** and choose **Русский** or **English** using the buttons under **Interface language** (initially **Язык интерфейса**). The selection applies immediately and is saved for this vault. Your custom level names remain as you entered them.

## Data storage

Each tracker's levels, current sessions, and total sessions are stored as JSON inside a `legend-track` fenced block in the note. Copying the note copies its progress. Legend Track is required to display the widget in another vault.

Source mode and disabling the plugin leave the original markup accessible. The language preference is stored separately in the plugin's `data.json`.

## Build from source

Node.js 24 or later is required. No additional packages need to be installed.

```sh
npm run build
```

Alternatively, run `node scripts/build.cjs`. The installation files are in the project root: `main.js`, `manifest.json`, and `styles.css`.


Release builds use GitHub Actions to generate provenance attestations for all three installation files. To verify a downloaded file, run `gh attestation verify main.js --repo LazyTimee/obsidian-legend-track` (replace the filename to verify the other files).

## License

Copyright (c) 2026 Merfy.

Licensed under the GNU General Public License version 3 only (GPL-3.0-only). See [LICENSE](LICENSE).
