// Kendte butikker. Rækkefølgen bestemmer farven i graferne, så en butik
// beholder altid samme farve.
export const SHOPS = [
  { key: 'zalando', name: 'Zalando', match: /(^|\.)zalando\./ },
  { key: 'asos', name: 'ASOS', match: /(^|\.)asos\./ },
  { key: 'trendhim', name: 'Trendhim', match: /(^|\.)trendhim\./ },
  { key: 'boozt', name: 'Boozt', match: /(^|\.)boozt\./ },
  { key: 'miinto', name: 'Miinto', match: /(^|\.)miinto\./ },
  { key: 'revolve', name: 'Revolve', match: /(^|\.)revolve\./ },
];

export function shopFromUrl(url) {
  const host = new URL(url).hostname.toLowerCase();
  const shop = SHOPS.find((s) => s.match.test(host));
  if (shop) return shop.key;
  // Ukendt butik: brug domænet uden www.
  return host.replace(/^www\./, '');
}

export function shopName(key) {
  return SHOPS.find((s) => s.key === key)?.name ?? key;
}
