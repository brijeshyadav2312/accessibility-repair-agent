import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFORMANCE_LEVELS,
  conformanceLabel,
  isConformanceLevel,
  tagsForLevel,
} from '../dist/wcag-levels.js';

test('conformance levels map to increasing axe tag sets', () => {
  const a = new Set(tagsForLevel('A'));
  const aa = new Set(tagsForLevel('AA'));
  const aaa = new Set(tagsForLevel('AAA'));

  assert.ok(a.has('wcag2a'));
  assert.ok(a.has('wcag21a'));
  assert.equal(a.has('wcag2aa'), false);

  for (const tag of a) assert.ok(aa.has(tag), `AA should include ${tag}`);
  for (const tag of aa) assert.ok(aaa.has(tag), `AAA should include ${tag}`);

  assert.ok(aa.has('wcag2aa'));
  assert.ok(aa.has('wcag21aa'));
  assert.ok(aa.has('wcag22aa'));
  assert.ok(aaa.has('wcag2aaa'));
});

test('tagsForLevel returns an isolated copy', () => {
  const first = tagsForLevel('AA');
  first.push('not-a-real-tag');
  assert.equal(tagsForLevel('AA').includes('not-a-real-tag'), false);
});

test('isConformanceLevel accepts only the supported levels', () => {
  for (const level of CONFORMANCE_LEVELS) assert.equal(isConformanceLevel(level), true);
  for (const value of ['a', 'AA+', 'wcag2aa', '', null, undefined, 1, {}]) {
    assert.equal(isConformanceLevel(value), false);
  }
});

test('conformanceLabel names the standard and the level', () => {
  assert.equal(conformanceLabel('AA'), 'WCAG 2.2 AA');
  assert.equal(conformanceLabel('AAA'), 'WCAG 2.2 AAA');
});
