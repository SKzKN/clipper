// Titles, descriptions and addresses of the public pages. Used two ways:
// - in the browser, main.js keeps the page's title and share tags in step with the route;
// - tools/build_pages.mjs writes a small HTML file per page (youtube/index.html, …) plus sitemap.xml, so search
//   engines and link previews see each page at its own address with its own title. Run it after editing this file.
export const SITE = 'https://zhorts.pro';
export const PAGES = {
  '/': { path: '/', title: 'Zhorts — Vibe edit your next video', description: 'Describe a Short or drop in your clips. Zhorts cuts it, captions it and adds the music. Then you change anything by asking.' },
  '/youtube': { path: '/youtube/', title: 'Zhorts — Turn your YouTube videos into Shorts', description: 'Paste a YouTube link, add your copy of the video, and chat your way to a vertical Short with a hook, captions and music.' },
  '/editors': { path: '/editors/', title: 'Zhorts for video editors — Don’t just edit. Vibe edit.', description: 'Describe the cut and get a real timeline. Fine-tune it in Zhorts Studio, or send it to DaVinci Resolve or Premiere Pro.' },
  '/pricing': { path: '/pricing/', title: 'Pricing — Zhorts', description: 'Start free with 100 AI credits a month. Every plan includes chat editing, Studio, 1080p export and timeline export.' },
  '/privacy': { path: '/privacy/', title: 'Privacy Policy — Zhorts', description: 'What Zhorts collects, why, and who else handles it.' },
  '/terms': { path: '/terms/', title: 'Terms of Service — Zhorts', description: 'The terms for using Zhorts.' },
};
export const OG_IMAGE = SITE + '/assets/og.jpg';

// The route for a page's own address (/youtube/ → /youtube), or null.
export function routeOfPath(pathname) {
  const p = '/' + pathname.replace(/^\/+|\/+$/g, '').replace(/\/index\.html$/, '');
  return p !== '/' && PAGES[p] ? p : null;
}

const setMeta = (attr, key, value) => {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
  el.setAttribute('content', value);
};
// Title, description, canonical address and share tags for a public route; other routes keep the title they set.
export function applyMeta(route) {
  const pg = PAGES[route];
  if (!pg) return;
  document.title = pg.title;
  setMeta('name', 'description', pg.description);
  setMeta('property', 'og:title', pg.title);
  setMeta('property', 'og:description', pg.description);
  setMeta('property', 'og:url', SITE + pg.path);
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
  link.href = SITE + pg.path;
}
