import { extractProduct } from './extract.js';

const USER_AGENT =
  process.env.USER_AGENT ??
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export class FetchError extends Error {}

export async function fetchProduct(url, { timeoutMs = 20000 } = {}) {
  let res;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'da-DK,da;q=0.9,en;q=0.8',
      },
    });
  } catch (err) {
    throw new FetchError(`Kunne ikke hente siden (${err.name === 'TimeoutError' ? 'timeout' : err.message})`);
  }
  if (res.status === 403 || res.status === 429) {
    throw new FetchError(`Butikken afviste forespørgslen (HTTP ${res.status}). Den blokerer formentlig automatisk hentning.`);
  }
  if (!res.ok) throw new FetchError(`Siden svarede med HTTP ${res.status}`);
  const html = await res.text();
  const data = extractProduct(html);
  if (data.price == null) {
    throw new FetchError('Fandt ingen pris på siden. Butikken viser måske prisen med JavaScript, eller siden er ikke en produktside.');
  }
  return { ...data, finalUrl: res.url };
}
