const test = require('node:test');
const assert = require('node:assert/strict');
const {
  defaultHibernateMinutes,
  hibernateDueAt,
  isHibernateDue,
  msUntilHibernate,
  normalizeHibernateMinutes
} = require('../dist/main/hibernation.js');

const hidden = { isActive: false, hasView: true, lastUsedAt: 1_000_000 };

test('defaults to hibernating after 10 minutes', () => {
  assert.equal(defaultHibernateMinutes, 10);
  assert.equal(normalizeHibernateMinutes(undefined), 10);
  assert.equal(normalizeHibernateMinutes('10'), 10);
  assert.equal(normalizeHibernateMinutes(7), 10);
  assert.equal(normalizeHibernateMinutes(-5), 10);
});

test('accepts every offered timeout including never', () => {
  for (const minutes of [0, 1, 5, 10, 30, 60]) {
    assert.equal(normalizeHibernateMinutes(minutes), minutes);
  }
});

test('hidden loaded provider becomes due after the timeout', () => {
  assert.equal(hibernateDueAt(hidden, 10), 1_000_000 + 600_000);
  assert.equal(isHibernateDue(hidden, 10, 1_599_999), false);
  assert.equal(isHibernateDue(hidden, 10, 1_600_000), true);
  assert.equal(msUntilHibernate(hidden, 10, 1_300_000), 300_000);
  assert.equal(msUntilHibernate(hidden, 10, 9_999_999), 0);
});

test('active provider never hibernates', () => {
  const active = { ...hidden, isActive: true };
  assert.equal(hibernateDueAt(active, 1), null);
  assert.equal(isHibernateDue(active, 1, Number.MAX_SAFE_INTEGER), false);
  assert.equal(msUntilHibernate(active, 1, 0), null);
});

test('never setting and unloaded providers never hibernate', () => {
  assert.equal(hibernateDueAt(hidden, 0), null);
  assert.equal(hibernateDueAt({ ...hidden, hasView: false }, 10), null);
});
