const $ = (s, el = document) => el.querySelector(s);
const SHOP_ORDER = ['zalando', 'asos', 'trendhim', 'boozt', 'miinto', 'revolve'];
const SHOP_NAMES = { zalando: 'Zalando', asos: 'ASOS', trendhim: 'Trendhim', boozt: 'Boozt', miinto: 'Miinto', revolve: 'Revolve' };

let state = { products: [], brands: [], brandFilter: null, refreshing: false };

// Farven følger butikken, aldrig rækkefølgen i listen. Ukendte butikker deler plads 7.
function shopColor(shop) {
  const i = SHOP_ORDER.indexOf(shop);
  return `var(--s${i >= 0 ? i + 1 : 7})`;
}
const shopName = (s) => SHOP_NAMES[s] ?? s;

function money(v, currency) {
  if (v == null) return '–';
  try {
    return new Intl.NumberFormat('da-DK', { style: 'currency', currency: currency || 'DKK', maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  } catch {
    return `${v.toLocaleString('da-DK')} ${currency ?? ''}`.trim();
  }
}
const parseT = (s) => Date.parse(s.replace(' ', 'T') + 'Z');
const dateFmt = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short' });
const dateTimeFmt = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Fejl ${res.status}`);
  return data;
}

async function load() {
  const [p, b] = await Promise.all([api('/api/products'), api('/api/brands')]);
  state.products = p.products;
  state.refreshing = p.refreshing;
  state.brands = b;
  render();
}

/* ---------- Visninger ---------- */

function render() {
  renderFilter();
  renderProducts();
  renderBrands();
  $('#refresh').disabled = state.refreshing;
}

function renderFilter() {
  const favs = state.brands.map((b) => b.name);
  const el = $('#brand-filter');
  if (!favs.length) return (el.innerHTML = '');
  el.innerHTML = [null, ...favs]
    .map((b) => `<button data-brand="${esc(b ?? '')}" aria-pressed="${state.brandFilter === b}">${esc(b ?? 'Alle')}</button>`)
    .join('');
}

function matchesBrand(p, brand) {
  return (p.brand ?? '').toLowerCase() === brand.toLowerCase();
}

function changeHtml(p) {
  if (p.change30 == null || p.change30 === 0) return '';
  const down = p.change30 < 0;
  return `<span class="change ${down ? 'down' : 'up'}">${down ? '▼' : '▲'} ${money(Math.abs(p.change30), p.best?.currency)} på 30 dage</span>`;
}

// Laveste pris på tværs af butikker over tid (trinkurve), brugt til sparkline.
function lowestSeries(spark) {
  const latest = new Map();
  const out = [];
  for (const pt of spark) {
    latest.set(pt.o, pt.p);
    out.push({ t: parseT(pt.t), p: Math.min(...latest.values()) });
  }
  if (out.length) out.push({ t: Date.now(), p: out[out.length - 1].p });
  return out;
}

function sparkline(p) {
  const s = lowestSeries(p.spark);
  if (s.length < 3) return '';
  const w = 200, h = 28;
  const t0 = s[0].t, t1 = s[s.length - 1].t;
  const lo = Math.min(...s.map((x) => x.p)), hi = Math.max(...s.map((x) => x.p));
  const x = (t) => ((t - t0) / (t1 - t0 || 1)) * (w - 4) + 2;
  const y = (v) => (hi === lo ? h / 2 : h - 3 - ((v - lo) / (hi - lo)) * (h - 6));
  let d = `M${x(s[0].t)},${y(s[0].p)}`;
  for (let i = 1; i < s.length; i++) d += `H${x(s[i].t)}V${y(s[i].p)}`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}

function renderProducts() {
  const list = state.brandFilter ? state.products.filter((p) => matchesBrand(p, state.brandFilter)) : state.products;
  $('#empty').hidden = state.products.length > 0;
  $('#product-list').innerHTML = list
    .map((p) => {
      const errors = p.offers.filter((o) => o.error).length;
      return `<li class="card" data-id="${p.id}" tabindex="0">
        ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="thumb"></div>'}
        <div>
          <div class="brand">${esc(p.brand ?? '')}</div>
          <div class="name">${esc(p.name)}</div>
          <div class="row">
            <span class="price">${money(p.best?.price, p.best?.currency)}</span>
            <span class="meta">hos ${esc(shopName(p.best?.shop ?? ''))}${p.offers.length > 1 ? ` · ${p.offers.length} butikker` : ''}</span>
          </div>
          <div class="row meta">
            ${p.lowestEver ? `<span>Laveste set: ${money(p.lowestEver.price, p.best?.currency)} (${dateFmt.format(parseT(p.lowestEver.at))})</span>` : ''}
            ${changeHtml(p)}
          </div>
          ${errors ? `<div class="warn">${errors} butik${errors > 1 ? 'ker' : ''} kunne ikke opdateres</div>` : ''}
          ${sparkline(p)}
        </div>
      </li>`;
    })
    .join('');
}

function renderBrands() {
  $('#brand-list').innerHTML = state.brands
    .map((b) => {
      const items = state.products
        .filter((p) => matchesBrand(p, b.name) && p.best)
        .sort((a, c) => a.best.price - c.best.price);
      return `<li>
        <div class="head"><strong>${esc(b.name)}</strong><button class="danger" data-del-brand="${b.id}" aria-label="Fjern ${esc(b.name)}">Fjern</button></div>
        ${items.length
          ? `<ol>${items.map((p) => `<li><a href="#" data-open="${p.id}">${esc(p.name)}</a>: ${money(p.best.price, p.best.currency)} hos ${esc(shopName(p.best.shop))}</li>`).join('')}</ol>`
          : '<div class="meta">Ingen fulgte produkter fra dette mærke endnu.</div>'}
      </li>`;
    })
    .join('');
}

/* ---------- Detaljevisning med graf ---------- */

async function openDetail(id) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  const history = await api(`/api/products/${id}/history`);
  const cur = p.best?.currency;
  const isFavBrand = p.brand && state.brands.some((b) => matchesBrand(p, b.name));
  $('#detail-body').innerHTML = `
    <div class="detail-head">
      ${p.image ? `<img class="thumb" src="${esc(p.image)}" alt="" referrerpolicy="no-referrer">` : '<div class="thumb"></div>'}
      <div>
        <div class="meta">${esc(p.brand ?? '')}</div>
        <h2>${esc(p.name)}</h2>
        ${p.brand && !isFavBrand ? `<button class="ghost" data-fav-brand="${esc(p.brand)}">☆ Følg mærket</button>` : ''}
      </div>
    </div>
    <div class="stats">
      <div class="stat"><div class="label">Laveste nu</div><div class="value">${money(p.best?.price, cur)}</div><div class="sub">${esc(shopName(p.best?.shop ?? ''))}</div></div>
      <div class="stat"><div class="label">Laveste set</div><div class="value">${money(p.lowestEver?.price, cur)}</div><div class="sub">${p.lowestEver ? dateFmt.format(parseT(p.lowestEver.at)) : ''}</div></div>
      <div class="stat"><div class="label">30 dage</div><div class="value">${p.change30 == null ? '–' : (p.change30 > 0 ? '+' : '') + money(p.change30, cur)}</div><div class="sub">ændring</div></div>
    </div>
    <div class="chart-wrap" id="chart"></div>
    <ul class="offers">
      ${p.offers
        .map((o) => `<li>
          <i style="background:${shopColor(o.shop)}"></i>
          <span class="shop"><a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(shopName(o.shop))}</a>
            <span class="meta">${o.checked_at ? 'tjekket ' + dateTimeFmt.format(parseT(o.checked_at)) : ''}${o.in_stock === false ? ' · udsolgt' : ''}</span>
            ${o.error ? `<span class="err">${esc(o.error)}</span>` : ''}</span>
          <span class="price">${money(o.price, o.currency)}</span>
          <button class="danger" data-del-offer="${o.id}" aria-label="Fjern ${esc(shopName(o.shop))}">✕</button>
        </li>`)
        .join('')}
    </ul>
    <form class="add" id="offer-form" data-id="${p.id}">
      <input type="url" inputmode="url" placeholder="Samme vare i en anden butik (link)" required>
      <button type="submit">Tilføj</button>
    </form>
    <p class="status" id="offer-status" role="status"></p>
    <div class="actions">
      <button class="ghost" data-refresh-product="${p.id}">↻ Opdatér nu</button>
      <button class="danger" data-del-product="${p.id}">Slet produkt</button>
    </div>`;
  const dlg = $('#detail');
  if (!dlg.open) dlg.showModal();
  drawChart($('#chart'), history, p.offers, cur);
}

function niceTicks(lo, hi, n = 3) {
  const span = hi - lo || hi || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const start = Math.floor(lo / step) * step;
  const ticks = [];
  for (let v = start; v <= hi + step * 0.001; v += step) ticks.push(Math.round(v * 100) / 100);
  if (ticks[ticks.length - 1] < hi) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

function drawChart(el, history, offers, currency) {
  if (!history.length) {
    el.innerHTML = '<p class="meta">Ingen prishistorik endnu.</p>';
    return;
  }
  const series = offers
    .map((o) => ({
      offer: o,
      pts: history.filter((h) => h.offer_id === o.id).map((h) => ({ t: parseT(h.checked_at), p: h.price })),
    }))
    .filter((s) => s.pts.length);
  const now = Date.now();
  const t0 = Math.min(...series.map((s) => s.pts[0].t));
  const t1 = Math.max(now, t0 + 86400000);
  const all = series.flatMap((s) => s.pts.map((x) => x.p));
  const ticks = niceTicks(Math.min(...all) * 0.97, Math.max(...all) * 1.02);
  const lo = ticks[0], hi = ticks[ticks.length - 1];

  const W = el.clientWidth || 600, H = 200;
  const m = { l: 52, r: 10, t: 10, b: 22 };
  const x = (t) => m.l + ((t - t0) / (t1 - t0)) * (W - m.l - m.r);
  const y = (v) => m.t + (1 - (v - lo) / (hi - lo || 1)) * (H - m.t - m.b);

  const grid = ticks
    .map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)" stroke-width="1"/>
      <text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${money(v, currency)}</text>`)
    .join('');
  const xLabels = [t0, (t0 + t1) / 2, t1]
    .map((t, i) => `<text x="${x(t)}" y="${H - 4}" text-anchor="${['start', 'middle', 'end'][i]}">${dateFmt.format(t)}</text>`)
    .join('');
  const lines = series
    .map((s) => {
      let d = `M${x(s.pts[0].t)},${y(s.pts[0].p)}`;
      for (let i = 1; i < s.pts.length; i++) d += `H${x(s.pts[i].t)}V${y(s.pts[i].p)}`;
      d += `H${x(now)}`;
      return `<path d="${d}" fill="none" stroke="${shopColor(s.offer.shop)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    })
    .join('');

  const legend = series.length >= 2
    ? `<div class="legend">${series.map((s) => `<span><i style="background:${shopColor(s.offer.shop)}"></i>${esc(shopName(s.offer.shop))}</span>`).join('')}</div>`
    : '';

  el.innerHTML = `${legend}<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Prishistorik pr. butik">
      ${grid}${xLabels}${lines}
      <g id="hover" visibility="hidden"><line id="hover-line" y1="${m.t}" y2="${H - m.b}" stroke="var(--text-secondary)" stroke-width="1"/><g id="hover-dots"></g></g>
      <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" id="hit"/>
    </svg>`;

  const svg = el.querySelector('svg');
  const tip = $('#tooltip');
  const priceAt = (pts, t) => {
    let v = null;
    for (const p of pts) if (p.t <= t) v = p.p;
    return v;
  };
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const t = t0 + ((Math.min(Math.max(px, m.l), W - m.r) - m.l) / (W - m.l - m.r)) * (t1 - t0);
    const rows = series
      .map((s) => ({ s, v: priceAt(s.pts, t) }))
      .filter((r) => r.v != null)
      .sort((a, b) => a.v - b.v);
    if (!rows.length) return leave();
    $('#hover', svg).setAttribute('visibility', 'visible');
    const hx = x(t);
    $('#hover-line', svg).setAttribute('x1', hx);
    $('#hover-line', svg).setAttribute('x2', hx);
    $('#hover-dots', svg).innerHTML = rows
      .map((r) => `<circle cx="${hx}" cy="${y(r.v)}" r="4" fill="${shopColor(r.s.offer.shop)}" stroke="var(--surface-1)" stroke-width="2"/>`)
      .join('');
    tip.innerHTML = `<div><strong>${dateFmt.format(t)}</strong></div>` +
      rows.map((r) => `<div><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${shopColor(r.s.offer.shop)};margin-right:4px"></i>${esc(shopName(r.s.offer.shop))}: ${money(r.v, currency)}</div>`).join('');
    tip.hidden = false;
    const tx = Math.min(ev.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
    tip.style.left = `${tx}px`;
    tip.style.top = `${Math.max(8, ev.clientY - tip.offsetHeight - 12)}px`;
  };
  const leave = () => {
    $('#hover', svg).setAttribute('visibility', 'hidden');
    tip.hidden = true;
  };
  const hit = $('#hit', svg);
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', leave);
}

/* ---------- Hændelser ---------- */

function setStatus(el, text, error = false) {
  el.textContent = text;
  el.classList.toggle('error', error);
}

$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#add-url');
  const btn = e.submitter ?? $('button', e.target);
  btn.disabled = true;
  setStatus($('#add-status'), 'Henter pris…');
  try {
    await api('/api/products', { method: 'POST', body: { url: input.value } });
    input.value = '';
    setStatus($('#add-status'), 'Produktet følges nu.');
    await load();
  } catch (err) {
    setStatus($('#add-status'), err.message, true);
  } finally {
    btn.disabled = false;
  }
});

$('#brand-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/brands', { method: 'POST', body: { name: $('#brand-name').value } });
  $('#brand-name').value = '';
  await load();
});

document.addEventListener('click', async (e) => {
  const t = e.target.closest('button, a, .card');
  if (!t) return;

  if (t.matches('.tabs button')) {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b === t));
    $('#view-products').hidden = t.dataset.view !== 'products';
    $('#view-brands').hidden = t.dataset.view !== 'brands';
  } else if (t.matches('#brand-filter button')) {
    state.brandFilter = t.dataset.brand || null;
    render();
  } else if (t.matches('.card')) {
    openDetail(Number(t.dataset.id));
  } else if (t.dataset.open) {
    e.preventDefault();
    openDetail(Number(t.dataset.open));
  } else if (t.matches('.close')) {
    $('#detail').close();
  } else if (t.dataset.delBrand) {
    await api(`/api/brands/${t.dataset.delBrand}`, { method: 'DELETE' });
    await load();
  } else if (t.dataset.favBrand) {
    await api('/api/brands', { method: 'POST', body: { name: t.dataset.favBrand } });
    t.remove();
    await load();
  } else if (t.dataset.delOffer) {
    if (!confirm('Fjern denne butik fra produktet?')) return;
    const pid = Number($('#offer-form').dataset.id);
    await api(`/api/offers/${t.dataset.delOffer}`, { method: 'DELETE' });
    await load();
    if (state.products.some((p) => p.id === pid)) openDetail(pid);
    else $('#detail').close();
  } else if (t.dataset.delProduct) {
    if (!confirm('Slet produktet og dets prishistorik?')) return;
    await api(`/api/products/${t.dataset.delProduct}`, { method: 'DELETE' });
    $('#detail').close();
    await load();
  } else if (t.dataset.refreshProduct) {
    t.disabled = true;
    setStatus($('#offer-status'), 'Opdaterer…');
    try {
      await api(`/api/products/${t.dataset.refreshProduct}/refresh`, { method: 'POST' });
      await load();
      openDetail(Number(t.dataset.refreshProduct));
    } catch (err) {
      setStatus($('#offer-status'), err.message, true);
      t.disabled = false;
    }
  } else if (t.id === 'refresh') {
    try {
      await api('/api/refresh', { method: 'POST' });
      state.refreshing = true;
      render();
      pollRefresh();
    } catch (err) {
      alert(err.message);
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('.card')) openDetail(Number(e.target.dataset.id));
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'offer-form') return;
  e.preventDefault();
  const pid = Number(e.target.dataset.id);
  const input = $('input', e.target);
  setStatus($('#offer-status'), 'Henter pris…');
  try {
    await api(`/api/products/${pid}/offers`, { method: 'POST', body: { url: input.value } });
    await load();
    openDetail(pid);
  } catch (err) {
    setStatus($('#offer-status'), err.message, true);
  }
});

async function pollRefresh() {
  while (state.refreshing) {
    await new Promise((r) => setTimeout(r, 4000));
    await load();
  }
}

$('#detail').addEventListener('close', () => ($('#tooltip').hidden = true));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
load().then(() => state.refreshing && pollRefresh());
