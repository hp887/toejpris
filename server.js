import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { openDb, createProduct, createOffer, recordPrice, recordError, listProducts, productHistory } from './src/db.js';
import { fetchProduct, FetchError } from './src/fetcher.js';
import { shopFromUrl, SHOPS } from './src/shops.js';

const PORT = Number(process.env.PORT ?? 3000);
const DB_FILE = process.env.DB_FILE ?? './data/toejpris.db';
const REFRESH_HOURS = Number(process.env.REFRESH_HOURS ?? 12);
const DELAY_MS = Number(process.env.FETCH_DELAY_MS ?? 4000);
const APP_PASSWORD = process.env.APP_PASSWORD ?? '';
const PUBLIC_DIR = fileURLToPath(new URL('./public/', import.meta.url));

const db = openDb(DB_FILE);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e5) throw new Error('For stor forespørgsel');
  }
  return raw ? JSON.parse(raw) : {};
}

function validUrl(u) {
  try {
    const url = new URL(String(u).trim());
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

function authorized(req) {
  if (!APP_PASSWORD) return true;
  const h = req.headers.authorization ?? '';
  if (!h.startsWith('Basic ')) return false;
  const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
  const a = Buffer.from(pass);
  const b = Buffer.from(APP_PASSWORD);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function refreshOffer(offer) {
  try {
    const data = await fetchProduct(offer.url);
    recordPrice(db, offer.id, data);
    return { ok: true };
  } catch (err) {
    recordError(db, offer.id, err instanceof FetchError ? err.message : 'Ukendt fejl');
    return { ok: false, error: err.message };
  }
}

let refreshing = false;
async function refreshDue({ force = false, productId = null } = {}) {
  if (refreshing) return { started: false };
  refreshing = true;
  try {
    const rows = productId
      ? db.prepare('SELECT * FROM offers WHERE product_id = ?').all(productId)
      : force
        ? db.prepare('SELECT * FROM offers').all()
        : db
            .prepare("SELECT * FROM offers WHERE checked_at IS NULL OR checked_at < datetime('now', ?)")
            .all(`-${REFRESH_HOURS} hours`);
    // Én forespørgsel ad gangen med pause imellem, så vi ikke belaster butikkerne.
    for (const [i, offer] of rows.entries()) {
      if (i > 0) await sleep(DELAY_MS + Math.random() * DELAY_MS);
      await refreshOffer(offer);
    }
    return { started: true, count: rows.length };
  } finally {
    refreshing = false;
  }
}

async function api(req, res, path) {
  const method = req.method;
  let m;

  if (method === 'GET' && path === '/api/products') return send(res, 200, { products: listProducts(db), refreshing });
  if (method === 'GET' && path === '/api/shops') return send(res, 200, SHOPS.map(({ key, name }) => ({ key, name })));

  if (method === 'POST' && path === '/api/products') {
    const url = validUrl((await readJson(req)).url);
    if (!url) return send(res, 400, { error: 'Ugyldigt link' });
    if (db.prepare('SELECT 1 FROM offers WHERE url = ?').get(url)) return send(res, 409, { error: 'Linket følges allerede' });
    let data;
    try {
      data = await fetchProduct(url);
    } catch (err) {
      return send(res, 422, { error: err.message });
    }
    const productId = createProduct(db, data);
    const offerId = createOffer(db, productId, { shop: shopFromUrl(url), url });
    recordPrice(db, offerId, data);
    return send(res, 201, { id: productId });
  }

  if ((m = path.match(/^\/api\/products\/(\d+)\/offers$/)) && method === 'POST') {
    const productId = Number(m[1]);
    if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(productId)) return send(res, 404, { error: 'Ukendt produkt' });
    const url = validUrl((await readJson(req)).url);
    if (!url) return send(res, 400, { error: 'Ugyldigt link' });
    if (db.prepare('SELECT 1 FROM offers WHERE url = ?').get(url)) return send(res, 409, { error: 'Linket følges allerede' });
    let data;
    try {
      data = await fetchProduct(url);
    } catch (err) {
      return send(res, 422, { error: err.message });
    }
    const offerId = createOffer(db, productId, { shop: shopFromUrl(url), url });
    recordPrice(db, offerId, data);
    return send(res, 201, { id: offerId });
  }

  if ((m = path.match(/^\/api\/products\/(\d+)\/history$/)) && method === 'GET') {
    return send(res, 200, productHistory(db, Number(m[1])));
  }

  if ((m = path.match(/^\/api\/products\/(\d+)\/refresh$/)) && method === 'POST') {
    const r = await refreshDue({ productId: Number(m[1]) });
    return send(res, r.started ? 200 : 409, r.started ? r : { error: 'En opdatering kører allerede' });
  }

  if ((m = path.match(/^\/api\/products\/(\d+)$/)) && method === 'DELETE') {
    db.prepare('DELETE FROM products WHERE id = ?').run(Number(m[1]));
    return send(res, 200, { ok: true });
  }

  if ((m = path.match(/^\/api\/offers\/(\d+)$/)) && method === 'DELETE') {
    const offer = db.prepare('SELECT product_id FROM offers WHERE id = ?').get(Number(m[1]));
    db.prepare('DELETE FROM offers WHERE id = ?').run(Number(m[1]));
    // Slet produktet, hvis det ikke har flere butikker.
    if (offer && !db.prepare('SELECT 1 FROM offers WHERE product_id = ?').get(offer.product_id)) {
      db.prepare('DELETE FROM products WHERE id = ?').run(offer.product_id);
    }
    return send(res, 200, { ok: true });
  }

  if (method === 'POST' && path === '/api/refresh') {
    if (refreshing) return send(res, 409, { error: 'En opdatering kører allerede' });
    refreshDue({ force: true }); // kører i baggrunden
    return send(res, 202, { ok: true });
  }

  if (method === 'GET' && path === '/api/brands') return send(res, 200, db.prepare('SELECT * FROM brands ORDER BY name').all());
  if (method === 'POST' && path === '/api/brands') {
    const name = String((await readJson(req)).name ?? '').trim();
    if (!name) return send(res, 400, { error: 'Skriv et mærke' });
    db.prepare('INSERT OR IGNORE INTO brands (name) VALUES (?)').run(name);
    return send(res, 201, { ok: true });
  }
  if ((m = path.match(/^\/api\/brands\/(\d+)$/)) && method === 'DELETE') {
    db.prepare('DELETE FROM brands WHERE id = ?').run(Number(m[1]));
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'Ikke fundet' });
}

async function serveStatic(res, path) {
  const rel = normalize(path === '/' ? '/index.html' : path).replace(/^(\.\.[/\\])+/, '');
  const file = join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'Nej' });
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': rel.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300',
    });
    res.end(body);
  } catch {
    // Ukendte stier viser appen (single page app).
    const body = await readFile(join(PUBLIC_DIR, 'index.html'));
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(body);
  }
}

const server = createServer(async (req, res) => {
  if (!authorized(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Toejpris"' });
    return res.end('Login kræves');
  }
  const path = new URL(req.url, 'http://x').pathname;
  try {
    if (path.startsWith('/api/')) return await api(req, res, path);
    return await serveStatic(res, path);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Serverfejl' });
  }
});

server.listen(PORT, () => {
  console.log(`Tøjpris kører på http://localhost:${PORT}`);
});

// Tjek hver halve time, om nogen priser er ældre end REFRESH_HOURS.
setInterval(() => refreshDue().catch(console.error), 30 * 60 * 1000);
setTimeout(() => refreshDue().catch(console.error), 10 * 1000);
