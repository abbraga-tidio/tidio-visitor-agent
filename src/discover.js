import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CACHE_HOURS = 24;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Products for a profile: the explicit list, or what we can read from the site (cached for a day).
export async function getCatalog(profile) {
  if (Array.isArray(profile.catalog)) return profile.catalog;
  const cache = path.resolve(`state/catalog-${profile.name}.json`);
  if (fs.existsSync(cache) && Date.now() - fs.statSync(cache).mtimeMs < CACHE_HOURS * 3600e3) {
    return JSON.parse(fs.readFileSync(cache, 'utf8'));
  }
  const items = await discover(profile.site.url, profile.browse?.product_link);
  if (items.length) {
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, JSON.stringify(items, null, 2));
  }
  return items;
}

export async function discover(siteUrl, productLink = '/products/') {
  const base = siteUrl.replace(/\/$/, '');
  return (await fromShopify(base)) ?? (await fromHtml(base, productLink));
}

// Shopify exposes every published product at /products.json.
async function fromShopify(base) {
  try {
    let res = await fetch(`${base}/products.json?limit=50`, { headers: { 'user-agent': UA } });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 3000)); res = await fetch(`${base}/products.json?limit=50`, { headers: { 'user-agent': UA } }); }
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null;
    const { products } = await res.json();
    if (!products?.length) return null;
    return products.map((p) => {
      const prices = p.variants.map((v) => Number(v.price));
      const min = Math.min(...prices);
      const available = p.variants.some((v) => v.available !== false);
      return {
        name: p.title,
        price: `${prices.some((x) => x !== min) ? 'from ' : ''}${min}`,
        note: [available ? '' : 'SOLD OUT', p.variants.length > 1 ? 'has variants' : ''].filter(Boolean).join(', '),
        url: `/products/${p.handle}`,
      };
    });
  } catch { return null; }
}

// Any other site: product-looking links on the homepage, named by their link text.
async function fromHtml(base, productLink) {
  try {
    const res = await fetch(base, { headers: { 'user-agent': UA } });
    const html = await res.text();
    const seen = new Map();
    for (const m of html.matchAll(/<a\b[^>]*href="([^"#?]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1].startsWith(base) ? m[1].slice(base.length) : m[1];
      if (!href.startsWith('/') || !href.includes(productLink)) continue;
      const name = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (name && name.length < 80 && !seen.has(href)) seen.set(href, { name, price: '', note: '', url: href });
    }
    return [...seen.values()].slice(0, 30);
  } catch { return []; }
}

// CLI: node src/discover.js --url=https://store.example.com
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.argv.find((a) => a.startsWith('--url='))?.slice(6);
  if (!url) { console.log('Usage: node src/discover.js --url=https://your-store.com'); process.exit(1); }
  const items = await discover(url);
  console.table(items);
  if (!items.length) console.log('No products found. List them under `catalog:` in your profile instead.');
}
