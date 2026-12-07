import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWeather, createWeatherLoader } from '../src/weather.js';
import { monitorConfiguration, stops } from '../src/departures.js';
import { shoppingReminder, renderHolidayCalendar } from '../src/holidays.js';

const now = Date.parse('2026-12-07T10:30:00Z');
const weather = () => ({
  current_units: { time: 'unixtime', temperature_2m: '°C', apparent_temperature: '°C' },
  current: { time: now / 1000, temperature_2m: -3.2, apparent_temperature: -6, weather_code: 45 },
  hourly_units: { time: 'unixtime', precipitation_probability: '%' },
  hourly: { time: [-0.5, 0.5, 1.5, 2.5, 3.5].map(offset => now / 1000 + offset * 3600), precipitation_probability: [90, 0, 40, 80, 90] },
});

test('weather keeps distinct future hourly probabilities and zero degrees / rain', () => {
  assert.deepEqual(validateWeather(weather(), now).rain.map(hour => hour.probability), [0, 40, 80]);
  const data = weather();
  data.current.temperature_2m = 0;
  data.hourly.precipitation_probability[2] = null;
  assert.equal(validateWeather(data, now).temperature, 0);
  assert.deepEqual(validateWeather(data, now).rain.map(hour => hour.probability), [0, 80]);
});
test('weather rejects stale, future, null, wrong-unit and invalid conditions', () => {
  for (const change of [
    data => { data.current.time -= 7201; }, data => { data.current.time += 901; },
    data => { data.current.temperature_2m = null; }, data => { data.current.weather_code = 100; },
    data => { data.current_units.temperature_2m = '°F'; }, data => { data.current.time = null; },
  ]) { const data = weather(); change(data); assert.throws(() => validateWeather(data, now)); }
});
test('weather cache deduplicates, expires, clears failures and supports retry', async () => {
  let time = now, requests = 0, fail = false;
  const loader = createWeatherLoader(async () => {
    requests++;
    if (fail) throw new Error('offline');
    return { ok: true, json: async () => weather() };
  }, () => time);
  await Promise.all([loader(), loader()]);
  await loader();
  assert.equal(requests, 1);
  time += 600_001;
  await loader();
  assert.equal(requests, 2);
  fail = true;
  await assert.rejects(loader(true));
  fail = false;
  await loader();
  assert.equal(requests, 4);
});
test('only the three intended stops can configure the official MVV monitor', () => {
  const data = { error: '', lines: [{ number: 'S8', symbol: '920S8.svg', direction: 'Flughafen', stateless: 'current-timetable-id', name: 'S-Bahn' }] };
  for (const stop of stops) {
    const config = monitorConfiguration(stop.id, data);
    assert.equal(config.stations[0].station.id, stop.id);
    assert.equal(config.stations[0].lines[0].stateless, 'current-timetable-id');
    assert.equal(config.showNotification, true);
  }
  assert.equal(stops[2].id, 'de:09162:720');
  assert.throws(() => monitorConfiguration('de:09274:3729', data));
  assert.throws(() => monitorConfiguration(stops[0].id, { error: '', lines: [] }));
  assert.throws(() => monitorConfiguration(stops[0].id, { error: 'unavailable', lines: data.lines }));
});
test('shopping reminders distinguish Sunday, Bavarian holidays, Turkish holidays and coverage', () => {
  assert.match(shoppingReminder('2026-12-05'), /Yarın normal marketler kapalı/);
  assert.match(shoppingReminder('2026-12-06'), /Bugün normal marketler kapalı/);
  assert.equal(shoppingReminder('2026-12-07'), null);
  assert.equal(shoppingReminder('2026-04-23'), null);
  assert.match(shoppingReminder('2027-01-05'), /Yarın normal marketler kapalı/);
  assert.equal(shoppingReminder('2028-01-01'), null);
  assert.match(shoppingReminder('2026-04-04'), /2 gün üst üste/);
  assert.match(shoppingReminder('2026-12-31'), /Yarın normal marketler kapalı/);
  assert.equal(shoppingReminder('2027-12-31'), null);
});
test('Christmas and calendar browsing use the actual day for shopping reminders', () => {
  assert.match(shoppingReminder('2026-12-23'), /Yarın Noel arifesi.*14.00/);
  assert.match(shoppingReminder('2026-12-24'), /Bugün Noel arifesi.*14.00/);
  for (const day of ['25', '26', '27']) assert.match(shoppingReminder(`2026-12-${day}`), /Bugün normal marketler kapalı/);
  assert.equal(shoppingReminder('2026-12-28'), null);
  assert.match(renderHolidayCalendar('2026-12-06', '2027-06'), /Bugün normal marketler kapalı/);
  assert.doesNotMatch(renderHolidayCalendar('2026-12-07', '2026-12'), /class="shopping-reminder"/);
});
