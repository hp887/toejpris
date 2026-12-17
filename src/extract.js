// Finder pris, navn, mærke og billede i HTML'en fra en produktside.
// Rækkefølge: JSON-LD (schema.org Product) -> meta-tags -> itemprop.

export function parsePrice(value) {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  let s = String(value).replace(/[^\d.,]/g, '').replace(/^[.,]+|[.,]+$/g, '');
  if (!s) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    // Det sidste skilletegn er decimaltegnet.
    const dec = lastDot > lastComma ? '.' : ',';
    const thou = dec === '.' ? ',' : '.';
    s = s.split(thou).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length <= 2 ? parts.join('.') : parts.join('');
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) s = parts.join('');
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function decodeEntities(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function jsonLdBlocks(html) {
  const out = [];
  const re = /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      out.push(JSON.parse(m[1].trim()));
    } catch {
      // Nogle sider har ugyldig JSON-LD; spring over.
    }
  }
  return out;
}

function isType(node, ...types) {
  const t = node?.['@type'];
  const list = Array.isArray(t) ? t : [t];
  return list.some((x) => typeof x === 'string' && types.includes(x.replace(/^.*[/#]/, '')));
}

function findProducts(node, acc = []) {
  if (Array.isArray(node)) {
    node.forEach((n) => findProducts(n, acc));
  } else if (node && typeof node === 'object') {
    if (isType(node, 'Product', 'ProductGroup', 'IndividualProduct')) acc.push(node);
    for (const [k, v] of Object.entries(node)) {
      if (k === 'offers') continue;
      if (v && typeof v === 'object') findProducts(v, acc);
    }
  }
  return acc;
}

function collectOffers(product) {
  const offers = [];
  const walk = (o) => {
    if (!o) return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (typeof o !== 'object') return;
    if (o.offers) walk(o.offers);
    const price =
      parsePrice(o.price) ??
      parsePrice(o.lowPrice) ??
      parsePrice(o.priceSpecification?.price) ??
      (Array.isArray(o.priceSpecification) ? parsePrice(o.priceSpecification[0]?.price) : null);
    if (price != null) {
      offers.push({
        price,
        currency: o.priceCurrency ?? o.priceSpecification?.priceCurrency ?? null,
        inStock: o.availability ? !/OutOfStock|SoldOut|Discontinued/i.test(String(o.availability)) : null,
      });
    }
  };
  walk(product.offers);
  // ProductGroup: varianter (fx størrelser) har hver deres tilbud.
  for (const v of [product.hasVariant].flat().filter(Boolean)) walk(v.offers);
  return offers;
}

function firstImage(img) {
  if (!img) return null;
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) return firstImage(img[0]);
  return img.url ?? img.contentUrl ?? null;
}

function brandName(b) {
  if (!b) return null;
  if (typeof b === 'string') return b;
  if (Array.isArray(b)) return brandName(b[0]);
  return b.name ?? null;
}

function meta(html, ...names) {
  for (const name of names) {
    const esc = name.replace(/[.:]/g, '\\$&');
    const re1 = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${esc}["'][^>]*content=["']([^"']*)["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${esc}["']`, 'i');
    const m = html.match(re1) ?? html.match(re2);
    if (m && m[1].trim()) return decodeEntities(m[1].trim());
  }
  return null;
}

export function extractProduct(html) {
  const result = { name: null, brand: null, image: null, price: null, currency: null, inStock: null, source: null };

  for (const block of jsonLdBlocks(html)) {
    for (const p of findProducts(block)) {
      const offers = collectOffers(p);
      result.name ??= p.name ? decodeEntities(String(p.name)) : null;
      result.brand ??= brandName(p.brand);
      result.image ??= firstImage(p.image);
      if (offers.length && result.price == null) {
        // Laveste pris blandt varianter på lager; ellers laveste overhovedet.
        const inStock = offers.filter((o) => o.inStock !== false);
        const pool = inStock.length ? inStock : offers;
        const best = pool.reduce((a, b) => (b.price < a.price ? b : a));
        result.price = best.price;
        result.currency = best.currency;
        result.inStock = inStock.length > 0;
        result.source = 'json-ld';
      }
    }
  }

  if (result.price == null) {
    const p = meta(html, 'product:price:amount', 'og:price:amount', 'price');
    if (parsePrice(p) != null) {
      result.price = parsePrice(p);
      result.currency = meta(html, 'product:price:currency', 'og:price:currency', 'priceCurrency');
      result.source = 'meta';
    }
  }

  if (result.price == null) {
    const m = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i) ??
      html.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i);
    if (m && parsePrice(m[1]) != null) {
      result.price = parsePrice(m[1]);
      result.source = 'itemprop';
    }
  }

  if (result.price == null) {
    // ASOS har tom "offers" i JSON-LD, men lægger prisen i et indlejret JSON-objekt:
    // "productPrice":{"current":{"value":109,...},...,"currency":"DKK"} (evt. med escapede citationstegn).
    const m = html.match(/\\?"(?:productPrice|price)\\?"\s*:\s*\{\s*\\?"current\\?"\s*:\s*\{\s*\\?"value\\?"\s*:\s*([\d.]+)/);
    if (m && parsePrice(Number(m[1])) != null) {
      result.price = parsePrice(Number(m[1]));
      const cur = html.slice(m.index, m.index + 800).match(/\\?"currency\\?"\s*:\s*\\?"([A-Z]{3})\\?"/);
      result.currency = cur ? cur[1] : null;
      result.source = 'embedded-json';
    }
  }

  result.name ??= meta(html, 'og:title', 'twitter:title');
  if (!result.name) {
    const t = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    result.name = t ? decodeEntities(t[1].trim()) : null;
  }
  result.brand ??= meta(html, 'product:brand', 'og:brand', 'brand');
  result.image ??= meta(html, 'og:image', 'twitter:image');
  result.currency ??= meta(html, 'product:price:currency', 'og:price:currency');
  if (result.currency) result.currency = String(result.currency).toUpperCase();
  return result;
}
