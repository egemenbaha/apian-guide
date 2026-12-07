import test from 'node:test';
import assert from 'node:assert/strict';
import { currencies, parseAmount, validateRates, convertAmount, createRateLoader } from '../src/currency.js';

const rates = { EUR: 1, TRY: 50, USD: 1.1, CHF: 0.95, GBP: 0.85 };
const rows = Object.entries(rates).filter(([quote]) => quote !== 'EUR').map(([quote, rate]) => ({ date: '2026-12-07', base: 'EUR', quote, rate }));
const response = () => ({ ok: true, json: async () => structuredClone(rows) });

test('amount entry handles Turkish grouping and decimals without silently accepting malformed money', () => {
  for (const [text, amount] of [['1.250,50', 1250.5], ['1250.50', 1250.5], ['1.000', 1000], ['100,5', 100.5], ['0', 0], [' 25 ', 25], [',50', 0.5], ['1000000000000', 1e12]]) {
    assert.equal(parseAmount(text), amount);
  }
  for (const text of ['', ' ', '-1', '1e3', 'Infinity', '1,234', '1.23.45', '12abc', '1,000.50', '1000000000001', '<script>']) assert.equal(parseAmount(text), null);
});

test('all 25 currency combinations use reversible cross rates, including identity and zero', () => {
  assert.equal(convertAmount(100, 'EUR', 'TRY', rates), 5000);
  assert.equal(convertAmount(100, 'TRY', 'EUR', rates), 2);
  assert.ok(Math.abs(convertAmount(85, 'GBP', 'CHF', rates) - 95) < 1e-10);
  for (const [from] of currencies) for (const [to] of currencies) {
    const converted = convertAmount(123.45, from, to, rates);
    assert.ok(Math.abs(convertAmount(converted, to, from, rates) - 123.45) < 1e-10);
    assert.equal(convertAmount(0, from, to, rates), 0);
  }
  assert.equal(convertAmount(42, 'CHF', 'CHF', null), 42);
  assert.equal(convertAmount(42, 'EUR', 'JPY', rates), null);
  assert.equal(convertAmount(-42, 'EUR', 'TRY', rates), null);
  assert.equal(convertAmount(42, 'EUR', 'TRY', null), null);
  assert.equal(convertAmount(42, 'EUR', 'TRY', { EUR: Infinity, TRY: 50 }), null);
});

test('rate data must contain every supported quote, a common valid date and positive numeric rates', () => {
  assert.deepEqual(validateRates(rows), { date: '2026-12-07', rates });
  assert.throws(() => validateRates(rows.slice(1)));
  for (const change of [{ quote: 'EUR' }, { quote: 'USD' }, { quote: 'JPY' }, { base: 'USD' }, { date: '2026-12-06' }, { rate: 0 }, { rate: -1 }, { rate: Infinity }, { rate: '50' }]) {
    const invalid = structuredClone(rows);
    Object.assign(invalid[0], change);
    assert.throws(() => validateRates(invalid));
  }
  assert.throws(() => validateRates(rows.map(row => ({ ...row, date: '2026-02-30' }))));
  assert.throws(() => validateRates({ rates }));
});

test('one public request serves concurrent widgets, caches for five minutes and supports refresh', async () => {
  let calls = 0;
  let now = 1000;
  const load = createRateLoader(async (url, options) => {
    calls++;
    const address = new URL(url);
    assert.equal(address.pathname, '/v2/providers/ecb/rates');
    assert.deepEqual([...address.searchParams.keys()], ['base', 'quotes']);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.ok(options.signal instanceof AbortSignal);
    return response();
  }, () => now);
  const first = load();
  assert.equal(load(), first);
  await first;
  await load();
  assert.equal(calls, 1);
  now += 300001;
  await load();
  assert.equal(calls, 2);
  await load(true);
  assert.equal(calls, 3);
});

test('failed or malformed responses never become fallback rates and retry can recover', async () => {
  for (const failure of [async () => ({ ok: false }), async () => ({ ok: true, json: async () => [] }), async () => { throw new Error('offline'); }]) {
    let fail = false;
    const load = createRateLoader(() => fail ? failure() : Promise.resolve(response()));
    await load();
    fail = true;
    await assert.rejects(load(true));
    await assert.rejects(load());
    fail = false;
    assert.deepEqual(await load(), { date: '2026-12-07', rates });
  }
});
