import { escapeHtml } from './faq.js';

// MVV official stop register: München / Unterföhring, not the namesake near Landshut.
export const stops = [
  { id: 'de:09184:2477', name: 'Apianstraße', fullName: 'Unterföhring, Apianstraße' },
  { id: 'de:09162:601', name: 'Fritz-Meyer-Weg', fullName: 'München, Fritz-Meyer-Weg' },
  { id: 'de:09162:720', name: 'Johanneskirchen Bahnhof', fullName: 'München, Johanneskirchen' },
];
const mvv = 'https://www.mvv-muenchen.de';
let selectedStop = stops[0].id;

/** Build the official MVV monitor configuration from the currently available lines. */
export function monitorConfiguration(id, data) {
  const stop = stops.find(stop => stop.id === id);
  if (!stop || data?.error !== '' || !Array.isArray(data.lines) || !data.lines.length
    || data.lines.length > 100 || !data.lines.every(line => ['number', 'symbol', 'direction', 'stateless', 'name']
      .every(key => typeof line[key] === 'string' && line[key].length <= 500))) throw new Error('Invalid MVV lines');
  return {
    language: { departure: 'Kalkış', trainStops: 'Duraklar', direction: 'Yön', footerNote: '© Copyright',
      footerText: 'Weitere Fahrplanauskünfte unter www.mvv-auskunft.de oder mit der MVV-App',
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
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>MVV sefer panosu</title><style>
    body{margin:0;color:#202122;background:white;font:14px Arial,sans-serif}
    #apian-mvv .mvv-monitor-container{min-width:0;width:100%}
    #apian-mvv .mvv-monitor-departures{height:auto;min-height:180px;padding:8px!important}
    #apian-mvv .mvv-monitor-header{height:48px;line-height:48px}
    #apian-mvv .mvv-monitor-header h3{font-size:16px;line-height:48px;color:#202122}
    #apian-mvv .mvv-monitor-header img{height:48px;padding:6px}
    #apian-mvv .mvv-monitor-subheader{height:auto;min-height:30px;line-height:1.5;padding:6px!important}
    #apian-mvv .mvv-monitor-subheader p{margin:0;white-space:normal}
    #apian-mvv table{font-size:12px;line-height:1.4}
    #apian-mvv th,#apian-mvv td{padding:6px 2px;white-space:normal;overflow-wrap:anywhere}
    #apian-mvv .departure-fake-icon p{white-space:nowrap;margin:0}
    #apian-mvv .mvv-monitor-footer-content{line-height:1.5;padding:8px!important}
    #apian-mvv .mvv-monitor-footer-content p{color:#202122}
    #apian-mvv .mvv-monitor-copyright-tooltip{min-width:0;max-width:100%}
    @media(prefers-reduced-motion:reduce){*{animation:none!important}}
    </style><body id="apian-mvv"><div class="mvv-departure-monitor" monitor-configuration="${encoded}"></div>
    <script>
    // MVV's missing-icon fallback shows asset IDs (920S8 / 20205); use its own line numbers.
    const config = JSON.parse(atob(document.querySelector('[monitor-configuration]').getAttribute('monitor-configuration')));
    const labels = new Map(config.stations[0].lines.map(line => [line.symbol.replace('.svg', ''), line.number]));
    new MutationObserver(() => {
      document.querySelectorAll('.departure-fake-icon p').forEach(element => {
        const label = labels.get(element.textContent.trim());
        if (label && label !== element.textContent) element.textContent = label;
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    <\/script>
    <script src="${mvv}/fileadmin/mediapool/mvv-monitor/mvv-monitor.min.js"><\/script></body></html>`;
}

export function departuresWidget() {
  const stop = stops.find(stop => stop.id === selectedStop);
  return `<details class="local-departures"><summary><span>Yakındaki seferler</span><strong data-stop-summary>${escapeHtml(stop.name)}</strong></summary>
    <div class="local-details"><label for="departure-stop">Durak</label><select id="departure-stop">${stops.map(item => `<option value="${item.id}"${item.id === stop.id ? ' selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select>
    <p data-departure-status aria-live="polite"></p><div data-departure-frame></div>
    <div class="local-footer"><a href="https://efa.mvv-muenchen.de/" target="_blank" rel="noopener noreferrer">MVV’de sefer ara ↗</a><button type="button" data-departure-refresh>Yenile</button></div>
    <p class="local-source">MVV sefer panosu · Canlı sütunu varsa gecikme bilgisi, diğer saatler tarifedir.</p></div></details>`;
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
      container.append(frame);
      status.textContent = 'Her iki yön · MVV sefer panosu';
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
    document.removeEventListener('visibilitychange', update);
    widget.removeEventListener('toggle', update);
    select.removeEventListener('change', update);
    button.removeEventListener('click', update);
  };
}
