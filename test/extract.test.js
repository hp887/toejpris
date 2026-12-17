import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractProduct, parsePrice } from '../src/extract.js';

test('parsePrice håndterer danske og engelske formater', () => {
  assert.equal(parsePrice('1.299,95 kr.'), 1299.95);
  assert.equal(parsePrice('1,299.95'), 1299.95);
  assert.equal(parsePrice('499,00'), 499);
  assert.equal(parsePrice('1.299'), 1299);
  assert.equal(parsePrice('1299.00'), 1299);
  assert.equal(parsePrice(349), 349);
  assert.equal(parsePrice('DKK 79.5'), 79.5);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('0'), null);
});

test('JSON-LD Product med flere tilbud vælger laveste på lager', () => {
  const html = `<html><head><script type="application/ld+json">
  {"@context":"https://schema.org","@type":"Product","name":"Uldfrakke","brand":{"@type":"Brand","name":"Samsøe Samsøe"},
   "image":["https://img.example/a.jpg"],
   "offers":[
     {"@type":"Offer","price":"1499.00","priceCurrency":"DKK","availability":"https://schema.org/InStock"},
     {"@type":"Offer","price":"999.00","priceCurrency":"DKK","availability":"https://schema.org/OutOfStock"},
     {"@type":"Offer","price":"1299.00","priceCurrency":"DKK","availability":"https://schema.org/InStock"}
   ]}</script></head></html>`;
  const r = extractProduct(html);
  assert.equal(r.name, 'Uldfrakke');
  assert.equal(r.brand, 'Samsøe Samsøe');
  assert.equal(r.image, 'https://img.example/a.jpg');
  assert.equal(r.price, 1299);
  assert.equal(r.currency, 'DKK');
  assert.equal(r.inStock, true);
  assert.equal(r.source, 'json-ld');
});

test('JSON-LD i @graph og ProductGroup med varianter', () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},
    {"@type":"ProductGroup","name":"Sneakers","brand":"Nike","hasVariant":[
      {"@type":"Product","offers":{"@type":"Offer","price":899,"priceCurrency":"DKK"}},
      {"@type":"Product","offers":{"@type":"Offer","price":799,"priceCurrency":"DKK"}}]}]}</script>`;
  const r = extractProduct(html);
  assert.equal(r.price, 799);
  assert.equal(r.brand, 'Nike');
});

test('AggregateOffer bruger lowPrice', () => {
  const html = `<script type="application/ld+json">{"@type":"Product","name":"Taske","offers":{"@type":"AggregateOffer","lowPrice":"450","highPrice":"600","priceCurrency":"EUR"}}</script>`;
  const r = extractProduct(html);
  assert.equal(r.price, 450);
  assert.equal(r.currency, 'EUR');
});

test('meta-tags som reserve', () => {
  const html = `<meta property="og:title" content="Strik &amp; ting"><meta property="product:price:amount" content="349,95">
    <meta property="product:price:currency" content="dkk"><meta property="og:image" content="https://img/x.jpg">`;
  const r = extractProduct(html);
  assert.equal(r.name, 'Strik & ting');
  assert.equal(r.price, 349.95);
  assert.equal(r.currency, 'DKK');
  assert.equal(r.source, 'meta');
});

test('itemprop som sidste reserve og ugyldig JSON-LD ignoreres', () => {
  const html = `<script type="application/ld+json">{ugyldig</script><title>Bælte</title><span itemprop="price" content="199.00">199 kr</span>`;
  const r = extractProduct(html);
  assert.equal(r.price, 199);
  assert.equal(r.name, 'Bælte');
});

test('ingen pris giver null', () => {
  assert.equal(extractProduct('<html><title>Forside</title></html>').price, null);
});

test('ASOS: tom offers i JSON-LD, pris i indlejret JSON (escapet)', () => {
  const html = `<script type="application/ld+json">{"@type":"Product","name":"ASOS DESIGN - Oversized T-shirt","brand":{"@type":"Brand","name":"ASOS DESIGN"},"offers":{}}</script>
    <script>window.x = '[{\\"productId\\":1,\\"productPrice\\":{\\"current\\":{\\"value\\":109,\\"text\\":\\"109,00 kr.\\"},\\"currency\\":\\"DKK\\"}}]';</script>`;
  const r = extractProduct(html);
  assert.equal(r.name, 'ASOS DESIGN - Oversized T-shirt');
  assert.equal(r.brand, 'ASOS DESIGN');
  assert.equal(r.price, 109);
  assert.equal(r.currency, 'DKK');
  assert.equal(r.source, 'embedded-json');
});
