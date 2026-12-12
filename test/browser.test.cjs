const test = require('node:test');
const assert = require('node:assert/strict');
const {
  clampZoom,
  externalUrlToOpen,
  isNavigableUrl,
  normalizeAddressInput,
  safeDownloadName,
  shortcutAction,
  stepZoom
} = require('../dist/main/browser.js');

test('address bar accepts full URLs and bare domains', () => {
  assert.equal(normalizeAddressInput('https://muse.ai/chat'), 'https://muse.ai/chat');
  assert.equal(normalizeAddressInput('http://example.com'), 'http://example.com/');
  assert.equal(normalizeAddressInput('muse.ai'), 'https://muse.ai/');
  assert.equal(normalizeAddressInput('chatgpt.com/c/abc?x=1'), 'https://chatgpt.com/c/abc?x=1');
  assert.equal(normalizeAddressInput('localhost:3000'), 'http://localhost:3000/');
});

test('address bar searches for non-URL text', () => {
  assert.equal(
    normalizeAddressInput('best ai voice chat'),
    'https://duckduckgo.com/?q=best%20ai%20voice%20chat'
  );
  assert.equal(normalizeAddressInput('   '), null);
  assert.equal(normalizeAddressInput(undefined), null);
});

test('navigation policy allows http(s) only, no credentials', () => {
  assert.equal(isNavigableUrl('https://muse.ai'), true);
  assert.equal(isNavigableUrl('http://example.com'), true);
  assert.equal(isNavigableUrl('file:///etc/passwd'), false);
  assert.equal(isNavigableUrl('javascript:alert(1)'), false);
  assert.equal(isNavigableUrl('data:text/html,hi'), false);
  assert.equal(isNavigableUrl('https://user:pass@muse.ai'), false);
});

test('only safe external protocols are handed to the OS', () => {
  assert.equal(externalUrlToOpen('mailto:a@example.com'), 'mailto:a@example.com');
  assert.equal(externalUrlToOpen('tel:+441234567890'), 'tel:+441234567890');
  assert.equal(externalUrlToOpen('file:///etc/passwd'), null);
  assert.equal(externalUrlToOpen('javascript:alert(1)'), null);
  assert.equal(externalUrlToOpen('ms-calculator://'), null);
  assert.equal(externalUrlToOpen('https://muse.ai'), null);
});

test('zoom steps through browser levels and clamps', () => {
  assert.equal(stepZoom(1, 1), 1.1);
  assert.equal(stepZoom(1, -1), 0.9);
  assert.equal(stepZoom(3, 1), 3);
  assert.equal(stepZoom(0.5, -1), 0.5);
  assert.equal(clampZoom('big'), 1);
  assert.equal(clampZoom(99), 3);
});

test('browser shortcuts map to actions', () => {
  assert.equal(shortcutAction({ key: 'r', control: true }), 'reload');
  assert.equal(shortcutAction({ key: 'R', meta: true, shift: true }), 'hard-reload');
  assert.equal(shortcutAction({ key: 'f', control: true }), 'find');
  assert.equal(shortcutAction({ key: 'p', meta: true }), 'print');
  assert.equal(shortcutAction({ key: 'l', control: true }), 'address');
  assert.equal(shortcutAction({ key: '=', control: true }), 'zoom-in');
  assert.equal(shortcutAction({ key: '-', control: true }), 'zoom-out');
  assert.equal(shortcutAction({ key: '0', control: true }), 'zoom-reset');
  assert.equal(shortcutAction({ key: 'F5' }), 'reload');
  assert.equal(shortcutAction({ key: 'F11' }), 'fullscreen');
  assert.equal(shortcutAction({ key: 'ArrowLeft', alt: true }), 'back');
  assert.equal(shortcutAction({ key: 'Tab', control: true }), 'next-provider');
  assert.deepEqual(shortcutAction({ key: '2', control: true }), { providerIndex: 1 });
});

test('ordinary typing is left to the page', () => {
  assert.equal(shortcutAction({ key: 'f' }), null);
  assert.equal(shortcutAction({ key: 'a', control: true }), null);
  assert.equal(shortcutAction({ key: 'r', control: true, type: 'keyUp' }), null);
});

test('download filenames cannot escape the save folder', () => {
  assert.equal(safeDownloadName('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(safeDownloadName('report.pdf'), 'report.pdf');
  assert.equal(safeDownloadName(''), 'download');
  assert.equal(safeDownloadName('..'), 'download');
});
