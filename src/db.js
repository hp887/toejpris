import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT,
      image TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      shop TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      price REAL,
      currency TEXT,
      in_stock INTEGER,
      checked_at TEXT,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS prices (
      id INTEGER PRIMARY KEY,
      offer_id INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
      price REAL NOT NULL,
      currency TEXT,
      checked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS prices_offer ON prices(offer_id, checked_at);
    CREATE TABLE IF NOT EXISTS brands (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE
    );
  `);
  return db;
}

export function createProduct(db, { name, brand, image }) {
  const r = db.prepare('INSERT INTO products (name, brand, image) VALUES (?, ?, ?)').run(name, brand ?? null, image ?? null);
  return Number(r.lastInsertRowid);
}

export function createOffer(db, productId, { shop, url }) {
  const r = db.prepare('INSERT INTO offers (product_id, shop, url) VALUES (?, ?, ?)').run(productId, shop, url);
  return Number(r.lastInsertRowid);
}

export function recordPrice(db, offerId, { price, currency, inStock }, at = null) {
  const now = at ?? new Date().toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('UPDATE offers SET price = ?, currency = ?, in_stock = ?, checked_at = ?, error = NULL WHERE id = ?').run(
    price, currency ?? null, inStock == null ? null : inStock ? 1 : 0, now, offerId,
  );
  // Gem kun et nyt prispunkt, når prisen ændrer sig eller sidste punkt er over et døgn gammelt.
  // Så holder historikken sig lille, men grafen har stadig punkter hver dag.
  const last = db.prepare('SELECT price, checked_at FROM prices WHERE offer_id = ? ORDER BY checked_at DESC, id DESC LIMIT 1').get(offerId);
  const dayOld = last && Date.parse(last.checked_at + 'Z') < Date.parse(now + 'Z') - 23 * 3600 * 1000;
  if (!last || last.price !== price || dayOld) {
    db.prepare('INSERT INTO prices (offer_id, price, currency, checked_at) VALUES (?, ?, ?, ?)').run(offerId, price, currency ?? null, now);
  }
}

export function recordError(db, offerId, message) {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('UPDATE offers SET error = ?, checked_at = ? WHERE id = ?').run(message, now, offerId);
}

function trend(points, days) {
  // Ændring i laveste pris (på tværs af butikker) i forhold til for `days` dage siden.
  if (!points.length) return null;
  const cutoff = Date.now() - days * 86400000;
  const before = points.filter((p) => Date.parse(p.checked_at + 'Z') <= cutoff);
  const ref = before.length ? before : [points[0]];
  // Laveste pris pr. butik på referencetidspunktet.
  const latestPerOffer = new Map();
  for (const p of ref) latestPerOffer.set(p.offer_id, p.price);
  const then = Math.min(...latestPerOffer.values());
  return then;
}

export function listProducts(db) {
  const products = db.prepare('SELECT * FROM products ORDER BY created_at DESC, id DESC').all();
  const offersStmt = db.prepare('SELECT * FROM offers WHERE product_id = ? ORDER BY price IS NULL, price');
  const pointsStmt = db.prepare(
    'SELECT p.offer_id, p.price, p.checked_at FROM prices p JOIN offers o ON o.id = p.offer_id WHERE o.product_id = ? ORDER BY p.checked_at, p.id',
  );
  return products.map((p) => {
    const offers = offersStmt.all(p.id).map((o) => ({ ...o, in_stock: o.in_stock == null ? null : !!o.in_stock }));
    const points = pointsStmt.all(p.id);
    const priced = offers.filter((o) => o.price != null && o.in_stock !== false);
    const best = priced[0] ?? offers.find((o) => o.price != null) ?? null;
    let lowestEver = null;
    for (const pt of points) {
      if (!lowestEver || pt.price < lowestEver.price) {
        lowestEver = { price: pt.price, at: pt.checked_at, shop: offers.find((o) => o.id === pt.offer_id)?.shop };
      }
    }
    const then30 = trend(points, 30);
    return {
      ...p,
      offers,
      best: best ? { price: best.price, currency: best.currency, shop: best.shop, url: best.url, offer_id: best.id } : null,
      lowestEver,
      change30: best && then30 != null ? Math.round((best.price - then30) * 100) / 100 : null,
      spark: points.map((pt) => ({ t: pt.checked_at, p: pt.price, o: pt.offer_id })),
    };
  });
}

export function productHistory(db, productId) {
  return db
    .prepare(
      'SELECT p.offer_id, o.shop, p.price, p.currency, p.checked_at FROM prices p JOIN offers o ON o.id = p.offer_id WHERE o.product_id = ? ORDER BY p.checked_at, p.id',
    )
    .all(productId);
}
