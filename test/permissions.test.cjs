const test = require('node:test');
const assert = require('node:assert/strict');
const {
  allowedProviderPermissions,
  isHttpsUrl,
  isProviderPermissionAllowed,
  macMediaAccessTypes
} = require('../dist/main/permissions.js');

test('voice-call permissions are allowed for HTTPS provider pages', () => {
  for (const permission of ['media', 'speaker-selection', 'notifications', 'fullscreen']) {
    assert.equal(isProviderPermissionAllowed(permission, 'https://muse.ai'), true, permission);
    assert.equal(
      isProviderPermissionAllowed(permission, 'https://chatgpt.com/c/abc'),
      true,
      permission
    );
  }
});

test('copy, paste and embedded sign-in storage access are allowed', () => {
  assert.equal(isProviderPermissionAllowed('clipboard-read', 'https://muse.ai'), true);
  assert.equal(
    isProviderPermissionAllowed('clipboard-sanitized-write', 'https://claude.ai'),
    true
  );
  assert.equal(isProviderPermissionAllowed('storage-access', 'https://gemini.google.com'), true);
  assert.equal(
    isProviderPermissionAllowed('top-level-storage-access', 'https://gemini.google.com'),
    true
  );
});

test('dangerous or unneeded permissions are denied', () => {
  for (const permission of [
    'geolocation',
    'display-capture',
    'midi',
    'midiSysex',
    'pointerLock',
    'keyboardLock',
    'openExternal',
    'idle-detection',
    'window-management',
    'fileSystem',
    'mediaKeySystem',
    'unknown'
  ]) {
    assert.equal(isProviderPermissionAllowed(permission, 'https://muse.ai'), false, permission);
  }
});

test('non-HTTPS requesters get nothing, even for media', () => {
  for (const url of [
    'http://muse.ai',
    'file:///home/user/index.html',
    'data:text/html,hi',
    'about:blank',
    'https://user:pass@muse.ai',
    '',
    undefined,
    null,
    42
  ]) {
    assert.equal(isProviderPermissionAllowed('media', url), false, String(url));
  }
});

test('unknown permission values are denied', () => {
  assert.equal(isProviderPermissionAllowed(undefined, 'https://muse.ai'), false);
  assert.equal(isProviderPermissionAllowed('', 'https://muse.ai'), false);
  assert.equal(allowedProviderPermissions.has('media'), true);
  assert.equal(allowedProviderPermissions.has('geolocation'), false);
});

test('isHttpsUrl accepts origins and full URLs only over HTTPS', () => {
  assert.equal(isHttpsUrl('https://muse.ai'), true);
  assert.equal(isHttpsUrl('https://muse.ai/'), true);
  assert.equal(isHttpsUrl('http://muse.ai'), false);
  assert.equal(isHttpsUrl('not a url'), false);
});

test('macOS media access types follow the requested media types', () => {
  assert.deepEqual(macMediaAccessTypes(['audio']), ['microphone']);
  assert.deepEqual(macMediaAccessTypes(['video']), ['camera']);
  assert.deepEqual(macMediaAccessTypes(['audio', 'video']), ['microphone', 'camera']);
  assert.deepEqual(macMediaAccessTypes([]), ['microphone', 'camera']);
  assert.deepEqual(macMediaAccessTypes(undefined), ['microphone', 'camera']);
});
