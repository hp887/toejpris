// Tjek om prisen kan læses fra en produktside: npm run check -- <url>
import { fetchProduct } from '../src/fetcher.js';
const url = process.argv[2];
if (!url) {
  console.error('Brug: npm run check -- <produkt-url>');
  process.exit(1);
}
try {
  console.log(await fetchProduct(url));
} catch (err) {
  console.error('Fejl:', err.message);
  process.exit(1);
}
