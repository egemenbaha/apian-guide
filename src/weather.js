import { escapeHtml } from './faq.js';

const endpoint = 'https://api.open-meteo.com/v1/dwd-icon?latitude=48.17617&longitude=11.64020&current=temperature_2m,apparent_temperature,weather_code&hourly=precipitation_probability&forecast_hours=5&timeformat=unixtime&timezone=Europe%2FBerlin';
const cacheDuration = 10 * 60_000;
const conditions = new Map([
  [0, 'Açık'], [1, 'Az bulutlu'], [2, 'Parçalı bulutlu'], [3, 'Bulutlu'],
  ...[45, 48].map(code => [code, 'Sisli']),
  ...[51, 53, 55].map(code => [code, 'Çisenti']),
  ...[56, 57, 66, 67].map(code => [code, 'Donan yağış']),
  ...[61, 63, 65, 80, 81, 82].map(code => [code, 'Yağmurlu']),
  ...[71, 73, 75, 77, 85, 86].map(code => [code, 'Karlı']),
  ...[95, 96, 99].map(code => [code, 'Gök gürültülü']),
]);
const temperature = value => `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 }).format(value)}°`;
const timeLabel = value => new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin',
}).format(new Date(value * 1000));

/** Validate current model data; missing rain probabilities remain unknown, never zero. */
export function validateWeather(data, now = Date.now()) {
  const current = data?.current;
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  if (!current || data.current_units?.temperature_2m !== '°C'
    || data.current_units?.apparent_temperature !== '°C' || data.current_units?.time !== 'unixtime'
    || !finite(current.time) || now - current.time * 1000 > 2 * 60 * 60_000
    || current.time * 1000 - now > 15 * 60_000
    || ![current.temperature_2m, current.apparent_temperature].every(value => finite(value) && value >= -100 && value <= 70)
    || !conditions.has(current.weather_code)) throw new Error('Invalid weather');
  const times = data.hourly?.time;
  const probabilities = data.hourly?.precipitation_probability;
  const rain = data.hourly_units?.time === 'unixtime' && data.hourly_units?.precipitation_probability === '%'
    && Array.isArray(times) && Array.isArray(probabilities) && times.length === probabilities.length
    ? times.flatMap((time, index) => {
      const probability = probabilities[index];
      return finite(time) && time * 1000 > now && time * 1000 <= now + 3 * 60 * 60_000
        && finite(probability) && probability >= 0 && probability <= 100 ? [{ time, probability }] : [];
    }).sort((a, b) => a.time - b.time).slice(0, 3) : [];
  return { time: current.time, temperature: current.temperature_2m, feelsLike: current.apparent_temperature,
    condition: conditions.get(current.weather_code), rain };
}

/** Cache public fixed-location weather, deduplicating requests without retaining failed data. */
export function createWeatherLoader(fetcher = (...args) => fetch(...args), now = Date.now) {
  let cached, loadedAt = 0, pending;
  return function load(refresh = false) {
    if (pending) return pending;
    if (!refresh && cached && now() - loadedAt < cacheDuration) return Promise.resolve(cached);
    pending = (async () => {
      const response = await fetcher(endpoint, { signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
      if (!response.ok) throw new Error('Weather request failed');
      cached = validateWeather(await response.json(), now());
      loadedAt = now();
      return cached;
    })().catch(error => { cached = null; throw error; }).finally(() => { pending = null; });
    return pending;
  };
}
const loadWeather = createWeatherLoader();

export function weatherWidget() {
  return `<details class="local-weather"><summary><span>Apian’da hava</span><strong data-weather-summary>Yükleniyor…</strong></summary>
    <div class="local-details"><div data-weather-content aria-live="polite"></div>
    <div class="local-footer"><span>Model tahmini · <a href="https://open-meteo.com/">Open-Meteo</a> / <a href="https://www.dwd.de/">DWD</a></span><button type="button" data-weather-refresh>Yenile</button></div></div></details>`;
}

/** Mount on the homepage; dispose timers and listeners when leaving it. */
export function mountWeather(root) {
  const widget = root.querySelector('.local-weather');
  if (!widget) return () => {};
  const summary = widget.querySelector('[data-weather-summary]');
  const output = widget.querySelector('[data-weather-content]');
  const button = widget.querySelector('[data-weather-refresh]');
  let active = true;
  async function update(refresh = false) {
    if (!active || document.hidden) return;
    button.disabled = true;
    try {
      const weather = await loadWeather(refresh);
      if (!active) return;
      summary.textContent = `${temperature(weather.temperature)} · ${weather.condition}`;
      output.innerHTML = `<p>Hissedilen <strong>${temperature(weather.feelsLike)}</strong> · ${timeLabel(weather.time)} tahmini</p>
        ${weather.rain.length ? `<p>Saatlik yağış ihtimali</p><ul class="weather-hours">${weather.rain.map(hour => `<li><span>${timeLabel(hour.time)}</span><strong>%${Math.round(hour.probability)}</strong></li>`).join('')}</ul>` : '<p>Yağış tahminini yenileyerek tekrar deneyebilirsin.</p>'}`;
    } catch {
      if (!active) return;
      summary.textContent = 'Tekrar dene';
      output.innerHTML = `<p>${escapeHtml('Hava durumu yüklenemedi. Yenile düğmesiyle tekrar deneyebilirsin.')}</p>`;
    } finally { if (active) button.disabled = false; }
  }
  const retry = () => update(true);
  const resume = () => update();
  button.addEventListener('click', retry);
  document.addEventListener('visibilitychange', resume);
  const timer = setInterval(resume, cacheDuration);
  update();
  return () => {
    active = false;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', resume);
    button.removeEventListener('click', retry);
  };
}
