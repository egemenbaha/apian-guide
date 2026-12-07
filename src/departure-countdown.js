/** Calculate against a dated MVV departure in Berlin, independently of the visitor's timezone.
 * Self-contained because this same function is embedded in the sandboxed monitor. */
export function departureCountdown(departure, now = Date.now()) {
  if (!departure || !Number.isFinite(now) || departure.cancelled === true || departure.canceled === true
    || typeof departure.departureDate !== 'string' || !/^\d{8}$/.test(departure.departureDate)
    || (departure.departureLive != null && typeof departure.departureLive !== 'string')) return null;
  const date = departure.departureDate;
  const year = Number(date.slice(0, 4)), month = Number(date.slice(4, 6)), day = Number(date.slice(6, 8));
  const midnight = Date.UTC(year, month - 1, day);
  if (year < 2000 || new Date(midnight).toISOString().slice(0, 10).replaceAll('-', '') !== date) return null;
  const clockMinutes = clock => typeof clock === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clock)
    ? Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3)) : null;
  const planned = clockMinutes(departure.departurePlanned);
  const liveClock = typeof departure.departureLive === 'string' ? departure.departureLive.trim() : '';
  const live = clockMinutes(liveClock);
  if (planned === null || (liveClock && live === null)) return null;
  let minute = live ?? planned;
  // The service date belongs to the planned time; a delay can cross midnight.
  if (live !== null && live - planned < -720) minute += 1440;
  if (live !== null && live - planned > 720) minute -= 1440;
  const wallTime = midnight + minute * 60_000;
  const wallDate = new Date(wallTime);
  const expected = [wallDate.getUTCFullYear(), wallDate.getUTCMonth() + 1, wallDate.getUTCDate(), wallDate.getUTCHours(), wallDate.getUTCMinutes()];
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const partsAt = timestamp => {
    const parts = formatter.formatToParts(new Date(timestamp));
    return ['year', 'month', 'day', 'hour', 'minute'].map(type => Number(parts.find(part => part.type === type).value));
  };
  // Modern Berlin uses CET/CEST. Match the zone database, and omit ambiguous DST clocks.
  const candidates = [1, 2].map(hours => wallTime - hours * 3_600_000)
    .filter(timestamp => partsAt(timestamp).every((part, index) => part === expected[index]));
  if (candidates.length !== 1) return null;
  const timestamp = candidates[0];
  const remaining = timestamp - now;
  const minutes = Math.ceil(remaining / 60_000);
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)} sa${minutes % 60 ? ` ${minutes % 60} dk` : ''}` : `${minutes} dk`;
  const label = remaining <= -60_000 ? 'Saat geçti' : minutes <= 0 ? 'Şimdi' : duration;
  return { label, minutes, timestamp, source: live !== null ? 'live' : 'planned' };
}

/** Enhance the official monitor without a second network request or rewriting its timetable.
 * Self-contained: installed inside the isolated iframe before MVV handles DOMContentLoaded. */
export function installDepartureCountdown(calculate) {
  const originalFetch = window.fetch;
  let departures = [], receivedAt = 0, requestVersion = 0;
  const maximumAge = 3 * 60_000;
  const berlinClock = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function cellText(cell) {
    return Array.from(cell.childNodes).filter(node => !node.classList?.contains('departure-countdown'))
      .map(node => node.textContent).join('').trim();
  }
  function update() {
    const now = Date.now();
    const header = document.querySelector('.mvv-monitor-header');
    if (header) {
      const clock = header.querySelector('.departure-clock') ?? document.createElement('span');
      clock.className = 'departure-clock';
      const label = `Münih · ${berlinClock.format(new Date(now))}`;
      if (clock.textContent !== label) clock.textContent = label;
      if (clock.parentElement !== header) header.append(clock);
    }
    document.querySelectorAll('.mvv-monitor-departures tbody tr').forEach(row => {
      if (row.cells.length !== 5) return;
      const old = row.querySelector('.departure-countdown');
      const image = row.cells[0].querySelector('img');
      const line = image ? image.getAttribute('src').split('/').pop().replace('.svg', '') : cellText(row.cells[0]);
      const direction = row.cells[1].querySelector('b')?.textContent.trim().replace(/(?:\.{3}|…)$/, '');
      const planned = cellText(row.cells[3]), live = cellText(row.cells[4]);
      const matches = departures.filter(item => item && typeof item.direction === 'string' && direction
        && item.direction.startsWith(direction) && (item.line?.number === line
          || (typeof item.line?.symbol === 'string' && item.line.symbol.replace('.svg', '') === line))
        && String(item.track ?? '') === cellText(row.cells[2]) && item.departurePlanned === planned
        && String(item.departureLive ?? '').trim() === live);
      const value = now - receivedAt <= maximumAge && matches.length === 1 ? calculate(matches[0], now) : null;
      if (!value) { old?.remove(); return; }
      const target = row.cells[value.source === 'live' ? 4 : 3];
      const badge = old ?? document.createElement('span');
      badge.className = 'departure-countdown';
      if (badge.textContent !== value.label) badge.textContent = value.label;
      const title = value.source === 'live' ? 'Güncel tahmine göre kalan süre' : 'Tarifeye göre kalan süre';
      if (badge.title !== title) badge.title = title;
      if (badge.parentElement !== target) target.append(badge);
    });
  }
  window.fetch = async (...args) => {
    let url;
    try { url = new URL(typeof args[0] === 'string' || args[0] instanceof URL ? args[0] : args[0]?.url, document.baseURI); }
    catch { return originalFetch.apply(window, args); }
    if (url.origin !== 'https://www.mvv-muenchen.de' || url.searchParams.get('action') !== 'get_departures') {
      return originalFetch.apply(window, args);
    }
    const version = ++requestVersion;
    let response;
    try {
      response = await originalFetch.apply(window, args);
      const data = await response.clone().json();
      if (version === requestVersion) {
        departures = response.ok && data.error === '' && Array.isArray(data.departures) ? data.departures : [];
        receivedAt = Date.now();
        update();
      }
    } catch (error) {
      if (version === requestVersion) { departures = []; update(); }
      if (!response) throw error;
    }
    return response;
  };
  new MutationObserver(update).observe(document.body, { childList: true, subtree: true, characterData: true });
  setInterval(update, 15_000);
}
