export const currencies = [
  ['EUR', 'Euro'], ['TRY', 'Türk lirası (TL)'], ['USD', 'ABD doları'],
  ['CHF', 'İsviçre frangı'], ['GBP', 'İngiliz sterlini'],
];
const codes = currencies.map(([code]) => code);
const endpoint = 'https://api.frankfurter.dev/v2/providers/ecb/rates?base=EUR&quotes=TRY,USD,CHF,GBP';
const cacheDuration = 5 * 60 * 1000;

/** Parse a nonnegative amount, accepting Turkish grouping and comma/dot decimals. */
export function parseAmount(value) {
  let text = String(value).trim();
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text)) text = text.replaceAll('.', '');
  if (!/^(?:\d+(?:[.,]\d{0,2})?|[.,]\d{1,2})$/.test(text)) return null;
  const amount = Number(text.replace(',', '.'));
  return Number.isFinite(amount) && amount >= 0 && amount <= 1e12 ? amount : null;
}

/** Reject incomplete, inconsistent or invalid ECB responses before calculating. */
export function validateRates(rows) {
  if (!Array.isArray(rows) || rows.length !== codes.length - 1) throw new Error('Incomplete rates');
  const date = rows[0]?.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid rate date');
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) throw new Error('Invalid rate date');
  const rates = { EUR: 1 };
  for (const row of rows) {
    if (row.base !== 'EUR' || row.date !== date || !codes.includes(row.quote) || Object.hasOwn(rates, row.quote)
      || typeof row.rate !== 'number' || !Number.isFinite(row.rate) || row.rate <= 0) throw new Error('Invalid rate');
    rates[row.quote] = row.rate;
  }
  if (codes.some(code => !Object.hasOwn(rates, code))) throw new Error('Missing currency');
  return { date, rates };
}

/** Convert through the shared EUR base so all currency pairs use the same date. */
export function convertAmount(amount, from, to, rates) {
  if (!Number.isFinite(amount) || amount < 0 || !codes.includes(from) || !codes.includes(to)) return null;
  if (from === to) return amount;
  if (!Number.isFinite(rates?.[from]) || !Number.isFinite(rates?.[to]) || rates[from] <= 0 || rates[to] <= 0) return null;
  const result = amount / rates[from] * rates[to];
  return Number.isFinite(result) ? result : null;
}

/** Cache only validated public rates in memory; deduplicate simultaneous requests. */
export function createRateLoader(fetcher = (...args) => fetch(...args), now = Date.now) {
  let cached = null;
  let loadedAt = 0;
  let pending = null;
  return function loadRates(refresh = false) {
    if (pending) return pending;
    if (!refresh && cached && now() - loadedAt < cacheDuration) return Promise.resolve(cached);
    pending = (async () => {
      const response = await fetcher(endpoint, {
        signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
      });
      if (!response.ok) throw new Error('Rate request failed');
      const data = validateRates(await response.json());
      cached = data;
      loadedAt = now();
      return data;
    })().catch(error => {
      cached = null;
      throw error;
    }).finally(() => { pending = null; });
    return pending;
  };
}
const loadRates = createRateLoader();
const money = (value, currency) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency }).format(value);
const rateNumber = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });
const rateDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Render a compact homepage widget or the expanded guide version. */
export function currencyWidget({ compact = false } = {}) {
  const options = selected => currencies.map(([code, name]) => `<option value="${code}" aria-label="${code} · ${name}"${code === selected ? ' selected' : ''}>${compact ? (code === 'TRY' ? 'TL' : code) : `${code} · ${name}`}</option>`).join('');
  return `<section class="currency-widget${compact ? ' currency-widget--compact' : ''}" aria-labelledby="currency-title">
    <div class="currency-heading"><h2 id="currency-title">Döviz çevirici</h2><a href="#doviz/soru-166">Kur hakkında</a></div>
    <form class="currency-form" novalidate>
      <label class="currency-amount" for="currency-amount">Tutar<input id="currency-amount" name="amount" type="text" inputmode="decimal" value="100" maxlength="24" autocomplete="off" aria-describedby="currency-input-hint currency-input-error"></label>
      <div class="currency-pair">
        <label for="currency-from">${compact ? 'Kaynak' : 'Çevrilecek para'}<select id="currency-from" name="from">${options('EUR')}</select></label>
        <button type="button" class="currency-swap" aria-label="Para birimlerini değiştir" title="Para birimlerini değiştir">⇄</button>
        <label for="currency-to">${compact ? 'Hedef' : 'Hedef para'}<select id="currency-to" name="to">${options('TRY')}</select></label>
      </div>
      <p class="currency-hint${compact ? ' sr-only' : ''}" id="currency-input-hint">Örnek tutar: 1.250,50 veya 1250.50</p>
      <p class="currency-error" id="currency-input-error" hidden>Geçerli, sıfır veya daha büyük bir tutar gir (en fazla 1 trilyon).</p>
      <div class="currency-result"><output id="currency-result" for="currency-amount currency-from currency-to" aria-live="polite" aria-atomic="true">Kur yükleniyor…</output><p data-currency-rate></p><p data-currency-date></p></div>
      <div class="currency-footer"><p>Referans kur; banka kuru ve komisyonlar farklı olabilir. <a href="https://frankfurter.dev/de/" rel="noopener noreferrer">Frankfurter</a> · <a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html" rel="noopener noreferrer">ECB</a></p><button type="button" class="currency-refresh" disabled>Kuru yenile</button></div>
    </form>
  </section>`;
}

/** Attach local calculations and explicit retry to the currently rendered widget. */
export function mountCurrency(root) {
  const form = root.querySelector('.currency-form');
  if (!form) return;
  const amountInput = form.elements.amount;
  const from = form.elements.from;
  const to = form.elements.to;
  const output = form.querySelector('output');
  const error = form.querySelector('.currency-error');
  const rate = form.querySelector('[data-currency-rate]');
  const date = form.querySelector('[data-currency-date]');
  const refresh = form.querySelector('.currency-refresh');
  let data = null;
  let loading = true;

  function update() {
    const amount = parseAmount(amountInput.value);
    error.hidden = amount !== null;
    amountInput.setAttribute('aria-invalid', String(amount === null));
    const converted = amount === null ? null : convertAmount(amount, from.value, to.value, data?.rates);
    output.textContent = amount === null ? '—' : converted !== null
      ? `${money(amount, from.value)} ${from.value === to.value ? '=' : '≈'} ${money(converted, to.value)}`
      : loading ? 'Kur yükleniyor…' : 'Kur alınamadı. Yeniden deneyebilirsin.';
    const unit = convertAmount(1, from.value, to.value, data?.rates);
    rate.textContent = unit === null ? '' : `1 ${from.value} = ${rateNumber.format(unit)} ${to.value}`;
    date.textContent = from.value === to.value ? 'Aynı para birimi; kur dönüşümü gerekmiyor.'
      : data ? `Kur tarihi: ${rateDate.format(new Date(`${data.date}T00:00:00Z`))}` : '';
  }
  async function refreshRates(force = false) {
    loading = true;
    data = null;
    refresh.disabled = true;
    refresh.textContent = 'Kur yükleniyor…';
    update();
    try { data = await loadRates(force); }
    catch { data = null; }
    finally {
      loading = false;
      refresh.disabled = false;
      refresh.textContent = data ? 'Kuru yenile' : 'Yeniden dene';
      update();
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); update(); });
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  form.querySelector('.currency-swap').addEventListener('click', () => {
    [from.value, to.value] = [to.value, from.value];
    update();
  });
  refresh.addEventListener('click', () => { void refreshRates(true); });
  void refreshRates();
}
