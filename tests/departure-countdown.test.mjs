import test from 'node:test';
import assert from 'node:assert/strict';
import { departureCountdown } from '../src/departure-countdown.js';

const departure = (overrides = {}) => ({ departureDate: '20261207', departurePlanned: '14:00', departureLive: '', ...overrides });
test('countdown prefers live time, otherwise uses timetable, with explicit minute rounding', () => {
  const now = Date.parse('2026-12-07T12:55:30Z');
  assert.deepEqual(departureCountdown(departure(), now), { label: '5 dk', minutes: 5, timestamp: Date.parse('2026-12-07T13:00:00Z'), source: 'planned' });
  const live = departureCountdown(departure({ departureLive: '14:08' }), now);
  assert.equal(live.label, '13 dk');
  assert.equal(live.source, 'live');
  assert.equal(departureCountdown(departure(), Date.parse('2026-12-07T12:59:50Z')).label, '1 dk');
  assert.equal(departureCountdown(departure(), Date.parse('2026-12-07T13:00:30Z')).label, 'Şimdi');
  assert.equal(departureCountdown(departure(), Date.parse('2026-12-07T13:01:00Z')).label, 'Saat geçti');
  assert.equal(departureCountdown(departure(), Date.parse('2026-12-07T13:02:00Z')).label, 'Saat geçti');
});
test('midnight delays, early departures, and next-day services retain their actual date', () => {
  const delayed = departure({ departurePlanned: '23:58', departureLive: '00:08' });
  assert.equal(departureCountdown(delayed, Date.parse('2026-12-07T22:55:00Z')).label, '13 dk');
  assert.equal(departureCountdown(delayed, Date.parse('2026-12-07T23:03:00Z')).label, '5 dk');
  assert.equal(departureCountdown(departure({ departureDate: '20261208', departurePlanned: '00:05' }), Date.parse('2026-12-07T22:55:00Z')).label, '10 dk');
  assert.equal(departureCountdown(departure({ departureDate: '20261208', departurePlanned: '00:05', departureLive: '23:58' }), Date.parse('2026-12-07T22:55:00Z')).label, '3 dk');
  assert.equal(departureCountdown(departure({ departurePlanned: '23:58' }), Date.parse('2026-12-07T23:03:00Z')).label, 'Saat geçti');
});
test('Berlin daylight saving is applied without the visitor timezone or guessing repeated clocks', () => {
  const now = Date.parse('2026-07-07T11:55:00Z');
  for (const zone of ['UTC', 'Europe/Istanbul', 'America/New_York']) {
    const previous = process.env.TZ;
    try { process.env.TZ = zone; assert.equal(departureCountdown(departure({ departureDate: '20260707' }), now).label, '5 dk'); }
    finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
  }
  assert.equal(departureCountdown(departure({ departureDate: '20260329', departurePlanned: '03:05' }), Date.parse('2026-03-29T00:55:00Z')).label, '10 dk');
  assert.equal(departureCountdown(departure({ departureDate: '20260329', departurePlanned: '02:30' }), now), null);
  assert.equal(departureCountdown(departure({ departureDate: '20261025', departurePlanned: '02:30' }), now), null);
});
test('invalid or cancelled departures never get a fabricated countdown', () => {
  for (const overrides of [
    { departureDate: '20260230' }, { departureDate: '' }, { departureDate: 20261207 }, { departurePlanned: '25:01' },
    { departureLive: 1400 },
    { departureLive: 'Ausfall' }, { departureLive: '--:--' }, { cancelled: true }, { canceled: true },
  ]) assert.equal(departureCountdown(departure(overrides)), null);
});
