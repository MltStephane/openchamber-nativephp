import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { DICTIONARIES, clockTime, elapsed, resolveLocale, setLocale, t } from '../shared/i18n.ts';

const placeholders = (entry: string) => [...entry.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

afterEach(() => { setLocale('en'); });

test('French has the same keys and placeholders as English', () => {
  assert.deepEqual(Object.keys(DICTIONARIES.fr).sort(), Object.keys(DICTIONARIES.en).sort());
  for (const key of Object.keys(DICTIONARIES.en) as (keyof typeof DICTIONARIES.en)[]) {
    assert.deepEqual([key, placeholders(DICTIONARIES.fr[key])], [key, placeholders(DICTIONARIES.en[key])]);
  }
});

test('no em dash in any text', () => { assert.ok(!JSON.stringify(DICTIONARIES).includes('—')); });

test('regional tags use their language, unknown ones English', () => {
  assert.deepEqual(['fr', 'fr-CA', 'pt-BR', undefined].map(resolveLocale), ['fr', 'fr', 'en', 'en']);
});

test('placeholders, clock and elapsed time', () => {
  setLocale('fr');
  assert.equal(t('state.ready', { time: clockTime(new Date(2026, 0, 1, 17, 49).getTime()) }), 'À jour, 17:49');
  assert.deepEqual([-5, 9_000, 125_000].map(elapsed), ['0:00', '0:09', '2:05']);
});
