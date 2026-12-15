// Writes one HTML file per public page (youtube/index.html, editors/index.html, …), the home page's tags,
// sitemap.xml and robots.txt, from js/seo.js. Each page file is index.html with its own title, description,
// canonical address and share tags; the app then opens that page. Run from the repo root: node tools/build_pages.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { SITE, PAGES, OG_IMAGE } from '../js/seo.js';

const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const block = (pg, base) => `<!-- seo: written by tools/build_pages.mjs from js/seo.js -->
  ${base ? '<base href="/" />\n  ' : ''}<title>${esc(pg.title)}</title>
  <meta name="description" content="${esc(pg.description)}" />
  <link rel="canonical" href="${SITE}${pg.path}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Zhorts" />
  <meta property="og:title" content="${esc(pg.title)}" />
  <meta property="og:description" content="${esc(pg.description)}" />
  <meta property="og:url" content="${SITE}${pg.path}" />
  <meta property="og:image" content="${OG_IMAGE}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(pg.title)}" />
  <meta name="twitter:description" content="${esc(pg.description)}" />
  <meta name="twitter:image" content="${OG_IMAGE}" />
  <!-- /seo -->`;

const tpl = readFileSync('index.html', 'utf8');
const RE = /<!-- seo:[\s\S]*?<!-- \/seo -->/;
if (!RE.test(tpl)) throw new Error('index.html has no <!-- seo --> block');
for (const [route, pg] of Object.entries(PAGES)) {
  if (route === '/') { writeFileSync('index.html', tpl.replace(RE, block(pg, false))); continue; }
  const dir = pg.path.replace(/^\/|\/$/g, '');
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/index.html`, tpl.replace(RE, block(pg, true)));
}
const today = new Date().toISOString().slice(0, 10);
writeFileSync('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.values(PAGES).map(pg => `  <url><loc>${SITE}${pg.path}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`);
writeFileSync('robots.txt', `User-agent: *
Disallow: /runs.html
Disallow: /styles.html
Sitemap: ${SITE}/sitemap.xml
`);
console.log('wrote', Object.keys(PAGES).length - 1, 'page files, index.html tags, sitemap.xml, robots.txt');
