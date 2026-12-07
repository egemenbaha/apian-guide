import { escapeHtml } from './faq.js';
import { departureCountdown, installDepartureCountdown } from './departure-countdown.js';

// MVV official stop register: München / Unterföhring, not the namesake near Landshut.
export const stops = [
  { id: 'de:09184:2477', name: 'Apianstraße', fullName: 'Unterföhring, Apianstraße' },
  { id: 'de:09162:601', name: 'Fritz-Meyer-Weg', fullName: 'München, Fritz-Meyer-Weg' },
  { id: 'de:09162:720', name: 'Johanneskirchen Bahnhof', fullName: 'München, Johanneskirchen' },
];
const mvv = 'https://www.mvv-muenchen.de';
const themeProperties = ['--bg', '--ink', '--muted', '--link', '--border', '--subtle', '--panel'];
let selectedStop = stops[0].id;

function monitorTheme() {
  const styles = getComputedStyle(document.documentElement);
  return { colors: Object.fromEntries(themeProperties.map(name => [name, styles.getPropertyValue(name).trim()])),
    scheme: document.documentElement.dataset.color === 'dark' ? 'dark' : 'light' };
}

/** Build the official MVV monitor configuration from the currently available lines. */
export function monitorConfiguration(id, data) {
  const stop = stops.find(stop => stop.id === id);
  if (!stop || data?.error !== '' || !Array.isArray(data.lines) || !data.lines.length
    || data.lines.length > 100 || !data.lines.every(line => ['number', 'symbol', 'direction', 'stateless', 'name']
      .every(key => typeof line[key] === 'string' && line[key].length <= 500))) throw new Error('Invalid MVV lines');
  return {
    language: { departure: 'Kalkış', trainStops: 'Duraklar', direction: 'Yön', footerNote: '© Copyright',
      footerText: 'MVV · DEFAS Bayern',
      headerText: 'Seferler, ', language: 'de', line: 'Hat', live: 'Canlı', stop: 'Durak', track: 'Peron' },
    isFullscreen: false, maxResults: 5, fetchIntervalInMinutes: 2, showNotification: true,
    stations: [{ station: { id: stop.id, name: stop.fullName, anyType: 'stop' },
      lines: data.lines, leadTimeMinutes: 0 }],
  };
}

function monitorDocument(configuration) {
  // The builder uses base64 JSON. ASCII escapes preserve Turkish/German names through atob.
  const encoded = btoa(JSON.stringify(configuration).replace(/[^\x00-\x7F]/g,
    char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`));
  const theme = monitorTheme();
  const appearance = Object.entries(theme.colors).map(([name, value]) => `${name}:${value}`).join(';');
  return `<!doctype html><html lang="tr" data-color="${theme.scheme}" style="${escapeHtml(appearance)};color-scheme:${theme.scheme}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MVV sefer panosu</title><link rel="stylesheet" href="${new URL('./departures.css', import.meta.url).href}">
    <body id="apian-mvv"><div class="mvv-departure-monitor" monitor-configuration="${encoded}"></div>
    <script>
    (${installDepartureCountdown.toString()})(${departureCountdown.toString()});
    // MVV's missing-icon fallback shows asset IDs (920S8 / 20205); use its own line numbers.
    const config = JSON.parse(atob(document.querySelector('[monitor-configuration]').getAttribute('monitor-configuration')));
    const labels = new Map(config.stations[0].lines.map(line => [line.symbol.replace('.svg', ''), line.number]));
    new MutationObserver(() => {
      document.querySelectorAll('.departure-fake-icon p').forEach(element => {
        const label = labels.get(element.textContent.trim());
        if (label && label !== element.textContent) element.textContent = label;
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener('message', event => {
      if (event.source !== parent || event.data?.type !== 'apian-monitor-theme') return;
      for (const name of ${JSON.stringify(themeProperties)}) {
        const value = event.data.theme?.colors?.[name];
        if (typeof value === 'string' && CSS.supports('color', value)) document.documentElement.style.setProperty(name, value);
      }
      document.documentElement.style.colorScheme = event.data.theme?.scheme === 'dark' ? 'dark' : 'light';
      document.documentElement.dataset.color = document.documentElement.style.colorScheme;
    });
    // Measure content, not the iframe viewport, so it can shrink as well as grow.
    new ResizeObserver(() => parent.postMessage({ type: 'apian-monitor-size', height: Math.ceil(document.body.getBoundingClientRect().height) }, '*')).observe(document.body);
    <\/script>
    <script src="${mvv}/fileadmin/mediapool/mvv-monitor/mvv-monitor.min.js"><\/script></body></html>`;
}

export function departuresWidget() {
  const stop = stops.find(stop => stop.id === selectedStop);
  return `<details class="local-departures"><summary><span>Yakındaki seferler</span><strong data-stop-summary>${escapeHtml(stop.name)}</strong></summary>
    <div class="local-details"><div class="departure-controls"><label class="sr-only" for="departure-stop">Durak</label><select id="departure-stop">${stops.map(item => `<option value="${item.id}"${item.id === stop.id ? ' selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select><button type="button" data-departure-refresh aria-label="Seferleri yenile" title="Seferleri yenile">↻</button></div>
    <p data-departure-status aria-live="polite" hidden></p><div data-departure-frame></div>
    <p class="departure-source"><a href="https://efa.mvv-muenchen.de/" target="_blank" rel="noopener noreferrer">MVV ↗</a><span>Canlı: güncel tahmin · Kalkış: tarife</span></p></div></details>`;
}

/** Load the official monitor only while expanded and visible; isolate its scripts in a sandbox. */
export function mountDepartures(root) {
  const widget = root.querySelector('.local-departures');
  if (!widget) return () => {};
  const select = widget.querySelector('select');
  const container = widget.querySelector('[data-departure-frame]');
  const status = widget.querySelector('[data-departure-status]');
  const button = widget.querySelector('[data-departure-refresh]');
  let controller, active = true;
  function resizeMonitor(event) {
    const frame = container.querySelector('iframe');
    if (!active || !frame || event.source !== frame.contentWindow || event.data?.type !== 'apian-monitor-size') return;
    const height = event.data.height;
    if (typeof height === 'number' && Number.isFinite(height) && height > 0) {
      frame.style.height = `${Math.max(120, Math.min(600, Math.ceil(height)))}px`;
    }
  }
  function syncTheme() {
    container.querySelector('iframe')?.contentWindow.postMessage({ type: 'apian-monitor-theme', theme: monitorTheme() }, '*');
  }
  const themeObserver = new MutationObserver(syncTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color'] });
  window.addEventListener('message', resizeMonitor);
  function stop() {
    controller?.abort();
    container.replaceChildren();
    button.disabled = false;
  }
  async function update() {
    stop();
    if (!active || !widget.open || document.hidden) return;
    selectedStop = select.value;
    widget.querySelector('[data-stop-summary]').textContent = stops.find(stop => stop.id === selectedStop).name;
    controller = new AbortController();
    const request = controller;
    button.disabled = true;
    status.hidden = false;
    status.textContent = 'MVV panosu yükleniyor…';
    try {
      const response = await fetch(`${mvv}/?eID=departuresFinder&action=available_lines&stop_id=${encodeURIComponent(selectedStop)}`, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]), credentials: 'omit', referrerPolicy: 'no-referrer',
      });
      if (!response.ok) throw new Error('MVV request failed');
      const configuration = monitorConfiguration(selectedStop, await response.json());
      if (!active || request.signal.aborted) return;
      const frame = document.createElement('iframe');
      frame.title = `${stops.find(stop => stop.id === selectedStop).name} — MVV seferleri`;
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.referrerPolicy = 'no-referrer';
      frame.srcdoc = monitorDocument(configuration);
      frame.addEventListener('load', syncTheme, { once: true });
      container.append(frame);
      status.textContent = '';
      status.hidden = true;
    } catch {
      if (active && !request.signal.aborted) status.textContent = 'Pano yüklenemedi. Yenileyebilir veya MVV’de sefer arayabilirsin.';
    } finally { if (active && controller === request) button.disabled = false; }
  }
  widget.addEventListener('toggle', update);
  select.addEventListener('change', update);
  button.addEventListener('click', update);
  document.addEventListener('visibilitychange', update);
  return () => {
    active = false;
    stop();
    themeObserver.disconnect();
    window.removeEventListener('message', resizeMonitor);
    document.removeEventListener('visibilitychange', update);
    widget.removeEventListener('toggle', update);
    select.removeEventListener('change', update);
    button.removeEventListener('click', update);
  };
}
