// Збірка сайту: каталог → готові HTML-сторінки.
//   Локально:  node src/build.js [--catalog=file.json]   → dist/
//   З CRM:     require('./build').buildSite({ catalog, articles, cfg, outDir })
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const baseCfg = require('./config');
const { LANGS, T } = require('./i18n');
const R = require('./render');
const SEO = require('./seo');
const { processImages } = require('./images');
const infoPagesFor = require('./info-pages');
const { buildLandingPages } = require('./collections');

const ROOT = path.join(__dirname, '..');
const STATIC = path.join(ROOT, 'static');

const RESERVED = new Set(['ru', 'img', 'assets', 'katalog', 'poshuk', 'oformlennya', 'feed', 'sitemap.xml', 'robots.txt', 'order.php', 'statti', 'config.php']);

function validate(catalog, infoPages, landings, articles) {
  const seen = new Map();
  const claim = (slug, what) => {
    if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`Некоректний slug "${slug}" (${what}) — лише a-z, 0-9, дефіс`);
    if (RESERVED.has(slug)) throw new Error(`slug "${slug}" (${what}) зарезервований`);
    if (seen.has(slug)) throw new Error(`slug "${slug}" повторюється: ${seen.get(slug)} і ${what}`);
    seen.set(slug, what);
  };
  catalog.categories.forEach((c) => claim(c.slug, `категорія ${c.id}`));
  infoPages.forEach((p) => claim(p.slug, `сторінка ${p.slug}`));
  for (const p of catalog.products) {
    claim(p.slug, `товар ${p.article}`);
    if (!catalog.categories.some((c) => c.id === p.category)) throw new Error(`Товар ${p.article}: немає категорії ${p.category}`);
  }
  landings.forEach((lp) => claim(lp.meta.slug, `підбірка ${lp.meta.id}`));
  const as = new Set();
  for (const a of articles) {
    if (!/^[a-z0-9-]+$/.test(a.slug) || as.has(a.slug)) throw new Error(`Стаття: поганий або повторний slug ${a.slug}`);
    as.add(a.slug);
  }
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}

// Повертає { pages, landings, articles, products, skipped, images }
async function buildSite({ catalog, articles = [], cfg: cfgOverride = {}, outDir, localImages = true }) {
  const cfg = { ...baseCfg, ...cfgOverride };
  catalog.collections = catalog.collections || [];
  catalog.categories.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  // Товари без кольорів/розмірів/фото на сайт не потрапляють — щоб один недозаповнений товар не зламав збірку
  const ready = (p) => p.colors?.length && p.sizes?.length && p.colors.every((c) => c.photos?.length);
  const skipped = catalog.products.filter((p) => !ready(p)).map((p) => p.article);
  catalog.products = catalog.products.filter(ready);
  // Товар без категорії — теж пропускаємо; категорії без товарів не показуємо (порожня сторінка шкодить SEO)
  const noCat = catalog.products.filter((p) => !catalog.categories.some((c) => c.id === p.category));
  skipped.push(...noCat.map((p) => p.article));
  catalog.products = catalog.products.filter((p) => !noCat.includes(p));
  catalog.categories = catalog.categories.filter((c) => catalog.products.some((p) => p.category === c.id));
  const infoPages = infoPagesFor(cfg, catalog);
  const landings = buildLandingPages(catalog, cfg);
  validate(catalog, infoPages, landings, articles);

  const write = (rel, content) => {
    const out = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, content);
  };

  // Чистимо, крім img/ (фото не перетискаємо щоразу)
  fs.mkdirSync(outDir, { recursive: true });
  for (const e of fs.readdirSync(outDir)) if (e !== 'img') fs.rmSync(path.join(outDir, e), { recursive: true, force: true });

  let images = { made: 0, skipped: 0 };
  if (localImages) {
    // фото товарів, яких більше немає в каталозі, видаляємо
    const imgDir = path.join(outDir, 'img/p');
    if (fs.existsSync(imgDir)) {
      const live = new Set(catalog.products.map((p) => p.slug));
      for (const d of fs.readdirSync(imgDir)) if (!live.has(d)) fs.rmSync(path.join(imgDir, d), { recursive: true, force: true });
    }
    images = await processImages(catalog, outDir);
  }
  copyDir(STATIC, outDir);

  const assetsVer = crypto.createHash('md5')
    .update(fs.readFileSync(path.join(STATIC, 'assets/site.css')))
    .update(fs.readFileSync(path.join(STATIC, 'assets/site.js')))
    .digest('hex').slice(0, 8);
  // Адреси, які реально будуть на сайті — щоб посилання в текстах не вели на 404
  const live = new Set(['/', '/katalog/', '/oformlennya/', '/poshuk/', ...catalog.categories.map((c) => `/${c.slug}/`),
    ...landings.map((lp) => `/${lp.meta.slug}/`), ...catalog.products.map((p) => `/${p.slug}/`), ...infoPages.map((ip) => `/${ip.slug}/`),
    ...(articles.length ? ['/statti/'] : []), ...articles.map((a) => `/statti/${a.slug}/`)]);
  const ctx = { cfg, catalog, infoPages, assetsVer, landings, articles, live };
  const catById = (id) => catalog.categories.find((c) => c.id === id);
  const linkOf = (lang, lp) => ({ name: lp.meta.name[lang], path: `/${lp.meta.slug}/` });
  const pre = (lang) => (lang === 'ru' ? 'ru/' : '');
  let pages = 0;
  const page = (rel, html) => { write(rel, html); pages++; };

  for (const lang of LANGS) {
    page(`${pre(lang)}index.html`, R.home(lang, ctx));
    const allMeta = { name: { uk: T.uk.all, ru: T.ru.all }, h1: { uk: T.uk.all, ru: T.ru.all },
      seo_title: { uk: 'Каталог жіночого одягу великих розмірів 48–62', ru: 'Каталог женской одежды больших размеров 48–62' },
      seo_desc: { uk: 'Увесь каталог жіночого одягу великих розмірів: сукні, костюми, штани. Оплата при отриманні, обмін 14 днів.', ru: 'Весь каталог женской одежды больших размеров: платья, костюмы, брюки. Оплата при получении, обмен 14 дней.' } };
    page(`${pre(lang)}katalog/index.html`, R.listing(lang, ctx, { meta: allMeta, products: catalog.products, path: '/katalog/', activeCat: 'all',
      links: landings.filter((lp) => !lp.meta.sizePage).map((lp) => linkOf(lang, lp)) }));
    for (const c of catalog.categories) {
      const items = catalog.products.filter((p) => p.category === c.id);
      // підбірки цієї категорії + загальні підбірки, де є її товари + сторінки розмірів
      const links = landings.filter((lp) => lp.meta.parent === c.id || (!lp.meta.parent && lp.products.some((p) => p.category === c.id)))
        .sort((a, b) => (a.meta.sizePage || 0) - (b.meta.sizePage || 0)).map((lp) => linkOf(lang, lp));
      page(`${pre(lang)}${c.slug}/index.html`, R.listing(lang, ctx, { meta: c, products: items, path: `/${c.slug}/`, activeCat: c.id, links }));
    }
    for (const lp of landings) {
      const parent = lp.meta.parent ? catById(lp.meta.parent) : null;
      const links = landings.filter((x) => x !== lp && (lp.meta.sizePage ? x.meta.parent === lp.meta.parent : !x.meta.sizePage)).map((x) => linkOf(lang, x));
      page(`${pre(lang)}${lp.meta.slug}/index.html`, R.listing(lang, ctx, { meta: lp.meta, products: lp.products, path: `/${lp.meta.slug}/`,
        parent, activeCat: lp.meta.parent, links, presetSize: lp.meta.sizePage }));
    }
    if (articles.length) {
      page(`${pre(lang)}statti/index.html`, R.articlesIndex(lang, ctx));
      for (const a of articles) page(`${pre(lang)}statti/${a.slug}/index.html`, R.article(lang, ctx, a));
    }
    for (const p of catalog.products) page(`${pre(lang)}${p.slug}/index.html`, R.product(lang, ctx, p));
    for (const ip of infoPages) page(`${pre(lang)}${ip.slug}/index.html`, R.info(lang, ctx, ip));
    page(`${pre(lang)}oformlennya/index.html`, R.checkout(lang, ctx));
    page(`${pre(lang)}poshuk/index.html`, R.search(lang, ctx));
    page(`${pre(lang)}404.html`, R.notFound(lang, ctx));
    write(`feed/google-${lang}.xml`, SEO.merchantFeed(cfg, catalog, lang));
  }
  write('sitemap.xml', SEO.sitemap(cfg, catalog, infoPages, [
    ...landings.map((lp) => ({ path: `/${lp.meta.slug}/` })),
    ...(articles.length ? [{ path: '/statti/' }] : []),
    ...articles.map((a) => ({ path: `/statti/${a.slug}/`, lastmod: a.updated || a.date })),
  ]));
  write('robots.txt', SEO.robots(cfg));
  write('search.json', JSON.stringify(SEO.searchIndex(catalog)));
  return { pages, landings: landings.length, articles: articles.length, products: catalog.products.length, skipped, images };
}

// Переадресації 301 для сторінок, яких більше немає: [{ from: '/stara-adresa/', to: '/nova/' }].
// Шляхи — лише латиниця/цифри/дефіс (те саме, що slug), тож у правила Apache їх можна вставляти як є.
function applyRedirects(outDir, list) {
  const ok = (p) => /^\/(ru\/)?([a-z0-9-]+\/)*$/.test(p);
  const rules = list.filter((r) => ok(r.from) && ok(r.to) && r.from !== r.to && r.from !== '/' && r.from !== '/ru/')
    .map((r) => `RewriteRule ^${r.from.slice(1).replace(/\/$/, '')}/?$ ${r.to} [R=301,L]`);
  const file = path.join(outDir, '.htaccess');
  const src = fs.readFileSync(file, 'utf8');
  if (!src.includes('# REDIRECTS')) throw new Error('.htaccess: немає мітки # REDIRECTS');
  fs.writeFileSync(file, src.replace('# REDIRECTS', rules.length ? rules.join('\n') : '# (немає)'));
  return rules.length;
}

module.exports = { buildSite, applyRedirects };

// ---------- запуск з командного рядка ----------
if (require.main === module) {
  (async () => {
    const t0 = Date.now();
    const arg = process.argv.find((a) => a.startsWith('--catalog='));
    let catalog, articles;
    if (arg) {
      const j = JSON.parse(fs.readFileSync(arg.split('=')[1], 'utf8'));
      catalog = j; articles = j.articles || [];
    } else {
      catalog = require('../data/demo-catalog');
      articles = fs.existsSync(path.join(ROOT, 'data/articles.js')) ? require('../data/articles') : [];
    }
    const r = await buildSite({ catalog, articles, outDir: path.join(ROOT, 'dist') });
    if (r.skipped.length) console.log('Пропущено (немає фото/кольорів/розмірів):', r.skipped.join(', '));
    console.log(`Готово: ${r.pages} сторінок (підбірок і розмірів: ${r.landings}, статей: ${r.articles}), ${r.products} товарів, фото: ${r.images.made} нових / ${r.images.skipped} без змін, ${((Date.now() - t0) / 1000).toFixed(1)} с`);
  })().catch((e) => { console.error('ПОМИЛКА:', e.message); process.exit(1); });
}
