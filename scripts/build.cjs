'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const names = ['model', 'counters', 'document', 'i18n', 'ui', 'counter-ui', 'main'];
const modules = names.map(name => {
  const source = fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8');
  new vm.Script(source, { filename: name + '.js' });
  return JSON.stringify('./' + name) + ': function(module, exports, require) {\n' + source + '\n}';
});
const bundle = "'use strict';\nconst nativeRequire = require;\n" +
  'const modules = {\n' + modules.join(',\n') + '\n};\n' +
  'const cache = Object.create(null);\n' +
  'function load(name) {\n' +
  "  if (name === 'obsidian') return nativeRequire(name);\n" +
  "  if (!modules[name]) throw new Error('Unknown module: ' + name);\n" +
  '  if (!cache[name]) { const entry = { exports: {} }; cache[name] = entry; modules[name](entry, entry.exports, load); }\n' +
  '  return cache[name].exports;\n}\nmodule.exports = load("./main");\n';
new vm.Script(bundle, { filename: 'main.js' });
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
if (manifest.version !== pkg.version || pkg.version !== lock.version || lock.packages[''].version !== pkg.version) {
  throw new Error('Version mismatch');
}
fs.writeFileSync(path.join(root, 'main.js'), bundle);
process.stdout.write('Legend Track ' + manifest.version + ' built\n');
