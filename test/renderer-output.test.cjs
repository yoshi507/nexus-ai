const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('renderer output is a browser script without CommonJS runtime references', () => {
  const renderer = fs.readFileSync(path.join(__dirname, '../dist/renderer/renderer.js'), 'utf8');
  assert.doesNotMatch(renderer, /\bexports\b|\brequire\s*\(/);
});

test('sidebar provider list scrolls instead of pushing Add website off-screen', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/renderer/index.html'), 'utf8');
  assert.match(html, /\.sidebar \{[^}]*min-height: 0/);
  assert.match(html, /\.providers \{[^}]*min-height: 0[^}]*overflow-y: auto/);
  assert.match(html, /\.provider-item \{\s*display: flex; flex: 0 0 auto;/);
  assert.match(html, /\.sidebar-bottom \{ flex: 0 0 auto;/);
  const renderer = fs.readFileSync(path.join(__dirname, '../dist/renderer/renderer.js'), 'utf8');
  assert.match(renderer, /scrollIntoView\(\{ block: 'nearest' \}\)/);
});
