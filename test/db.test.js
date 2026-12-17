import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, createProduct, createOffer, recordPrice, listProducts, productHistory } from '../src/db.js';

const daysAgo = (d) => new Date(Date.now() - d * 86400000).toISOString().replace('T', ' ').slice(0, 19);

test('laveste pris pr. butik, laveste set og 30-dages ændring', () => {
  const db = openDb(':memory:');
  const pid = createProduct(db, { name: 'Jakke', brand: 'Norse Projects' });
  const zal = createOffer(db, pid, { shop: 'zalando', url: 'https://zalando.dk/a' });
  const boo = createOffer(db, pid, { shop: 'boozt', url: 'https://boozt.com/a' });

  recordPrice(db, zal, { price: 1500, currency: 'DKK', inStock: true }, daysAgo(40));
  recordPrice(db, boo, { price: 1400, currency: 'DKK', inStock: true }, daysAgo(40));
  recordPrice(db, boo, { price: 999, currency: 'DKK', inStock: true }, daysAgo(10));
  recordPrice(db, boo, { price: 1300, currency: 'DKK', inStock: true }, daysAgo(2));
  recordPrice(db, zal, { price: 1200, currency: 'DKK', inStock: true }, daysAgo(1));

  const [p] = listProducts(db);
  assert.equal(p.best.shop, 'zalando');
  assert.equal(p.best.price, 1200);
  assert.equal(p.lowestEver.price, 999);
  assert.equal(p.lowestEver.shop, 'boozt');
  assert.equal(p.change30, -200); // 1400 for 40 dage siden -> 1200 nu
  assert.equal(productHistory(db, pid).length, 5);
});

test('udsolgte tilbud tæller ikke som laveste nu', () => {
  const db = openDb(':memory:');
  const pid = createProduct(db, { name: 'Bukser' });
  const a = createOffer(db, pid, { shop: 'asos', url: 'https://asos.com/b' });
  const b = createOffer(db, pid, { shop: 'miinto', url: 'https://miinto.dk/b' });
  recordPrice(db, a, { price: 300, currency: 'DKK', inStock: false });
  recordPrice(db, b, { price: 450, currency: 'DKK', inStock: true });
  assert.equal(listProducts(db)[0].best.shop, 'miinto');
});

test('samme pris samme dag gemmes ikke to gange', () => {
  const db = openDb(':memory:');
  const pid = createProduct(db, { name: 'Hue' });
  const o = createOffer(db, pid, { shop: 'trendhim', url: 'https://trendhim.dk/h' });
  recordPrice(db, o, { price: 200 }, daysAgo(0.5));
  recordPrice(db, o, { price: 200 }, daysAgo(0.2));
  recordPrice(db, o, { price: 180 }, daysAgo(0.1));
  assert.deepEqual(productHistory(db, pid).map((h) => h.price), [200, 180]);
});
