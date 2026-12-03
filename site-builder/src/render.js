// Шаблони сторінок. Кожна функція повертає готовий HTML-рядок.
const { T } = require('./i18n');
const { photoUrls } = require('./images');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmt = (n) => Math.round(n).toLocaleString('uk-UA').replace(/\s/g, '\u202F');
const u = (lang, p) => (lang === 'ru' ? '/ru' : '') + p;
// обрізати по межі слова
const clip = (s, n) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1)).replace(/[,.:;—–-]+$/, '') + '…');
const stripTags = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// '48-50' → [48, 50]; '110-118' в таблиці не чіпаємо, лише розміри одягу
const sizeNums = (label) => {
  const n = String(label).split(/[-–\/]/).map(Number).filter((x) => x >= 40 && x <= 80);
  if (n.length !== 2) return n;
  const out = []; // '48-52' → 48, 50, 52
  for (let x = n[0]; x <= n[1]; x += 2) out.push(x);
  return out;
};

function availableSizes(p) {
  return p.sizes.filter((s) => p.colors.some((c) => (p.stock?.[c.key]?.[s] ?? 0) > 0));
}
const inStock = (p) => availableSizes(p).length > 0;
// Google показує ~60–65 символів заголовка: беремо найповніший варіант, що вміщується (ключові слова завжди спереду)
const fitTitle = (variants) => variants.find((v) => v.length <= 65) || variants[variants.length - 1];
const sizeRange = (sizes) => {
  const n = sizes.flatMap(sizeNums);
  if (!n.length) return '';
  const lo = Math.min(...n), hi = Math.max(...n);
  return lo === hi ? String(lo) : `${lo}–${hi}`;
};

const ICON = {
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  truck: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/></svg>',
  swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h14l-3-3M20 15H6l3 3"/></svg>',
  cash: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="1"/><circle cx="12" cy="12" r="2.5"/></svg>',
  ruler: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 15 12-12 6 6L9 21z"/><path d="m7 11 2 2M10 8l2 2M13 5l2 2"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  zoom: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
};

function picture(urls, alt, { sizes = '(max-width: 720px) 50vw, 25vw', eager = false, cls = '' } = {}) {
  return `<img class="${cls}" src="${urls.w480}" srcset="${urls.w480} 480w, ${urls.w960} 960w" sizes="${sizes}" alt="${esc(alt)}" width="960" height="1200"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async">`;
}

// ★★★★☆ — заповнені зірки за рейтингом
function stars(v) {
  const n = Math.round(v);
  return `<span class="stars" aria-label="${v.toFixed ? v.toFixed(1) : v} / 5">${'★'.repeat(n)}<span>${'★'.repeat(5 - n)}</span></span>`;
}

function price(lang, p, cls = '') {
  const t = T[lang];
  const old = p.old_price && p.old_price > p.price ? `<s class="price-old">${fmt(p.old_price)} ${t.currency}</s>` : '';
  return `<span class="price ${cls}${old ? ' is-sale' : ''}">${fmt(p.price)}&nbsp;${t.currency}</span>${old}`;
}

function badgeOf(p) {
  if (p.old_price && p.old_price > p.price) return 'sale';
  return p.badge || '';
}

// ---------- Картка товару в сітці ----------
function card(lang, ctx, p, i = 0) {
  const t = T[lang];
  const c0 = p.colors[0];
  const a = photoUrls(p, c0, 0);
  const b = c0.photos[1] ? photoUrls(p, c0, 1) : null;
  const avail = availableSizes(p);
  const nums = [...new Set(avail.flatMap(sizeNums))];
  const badge = badgeOf(p);
  const href = u(lang, `/${p.slug}/`);
  const swatches = p.colors.slice(0, 6).map((c) => `<li style="--sw:${c.hex}" title="${esc(c.name[lang])}"></li>`).join('')
    + (p.colors.length > 6 ? `<li class="more">+${p.colors.length - 6}</li>` : '');
  return `<article class="card${avail.length ? '' : ' is-out'}" data-sizes="${nums.join(' ')}" data-colors="${p.colors.map((c) => c.key).join(' ')}" data-price="${p.price}" data-order="${i}" data-new="${p.badge === 'new' ? 1 : 0}">
  <a class="card-media" href="${href}" tabindex="-1" aria-hidden="true">
    ${picture(a, p.name[lang], { eager: ctx.eager && i < 4 })}
    ${b ? picture(b, '', { cls: 'alt' }) : ''}
    ${badge ? `<span class="badge badge-${badge}">${t.badge[badge]}</span>` : ''}
  </a>
  <div class="card-body">
    <h3 class="card-title"><a href="${href}">${esc(p.name[lang])}</a></h3>
    <p class="card-price">${price(lang, p)}</p>
    <div class="card-meta"><ul class="swatches" aria-label="${t.filterColor}">${swatches}</ul><span class="card-sizes">${avail.length ? sizeRange(avail) : t.outOfStock}</span></div>
  </div>
</article>`;
}

// Посилання на підбірки/розміри — внутрішня перелінковка для пошуковика й покупця
function chips(lang, title, links) {
  if (!links.length) return '';
  return `<nav class="chips" aria-label="${esc(title)}"><h2>${esc(title)}</h2><ul>${links.map((l) => `<li><a href="${u(lang, l.path)}">${esc(l.name)}</a></li>`).join('')}</ul></nav>`;
}
const landingLink = (lang, lp) => ({ name: lp.meta.name[lang], path: `/${lp.meta.slug}/` });

function grid(lang, ctx, products) {
  return `<div class="grid">${products.map((p, i) => card(lang, ctx, p, i)).join('')}</div>`;
}

function breadcrumbs(lang, items) {
  // items: [{name, path}] — останній без посилання
  const t = T[lang];
  const all = [{ name: t.home, path: '/' }, ...items];
  return `<nav class="crumbs" aria-label="breadcrumbs"><ol>${all.map((it, i) => i < all.length - 1
    ? `<li><a href="${u(lang, it.path)}">${esc(it.name)}</a></li>`
    : `<li aria-current="page">${esc(it.name)}</li>`).join('')}</ol></nav>`;
}

function breadcrumbsLd(lang, cfg, items) {
  const t = T[lang];
  const all = [{ name: t.home, path: '/' }, ...items];
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: all.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: cfg.siteUrl + u(lang, it.path) })),
  };
}

// ---------- Каркас сторінки ----------
function layout(lang, ctx, page) {
  const { cfg, catalog, assetsVer } = ctx;
  const t = T[lang];
  const other = lang === 'uk' ? 'ru' : 'uk';
  const path = page.path; // мовно-нейтральний шлях, напр. '/sukni/'
  const canonical = cfg.siteUrl + u(lang, path);
  const alt = page.noAlternates ? '' : `
<link rel="alternate" hreflang="uk" href="${cfg.siteUrl + u('uk', path)}">
<link rel="alternate" hreflang="ru" href="${cfg.siteUrl + u('ru', path)}">
<link rel="alternate" hreflang="x-default" href="${cfg.siteUrl + u('uk', path)}">`;
  const ld = (page.jsonld || []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, '\\u003c')}</script>`).join('\n');
  const cats = catalog.categories;
  const navLinks = cats.map((c) => `<a href="${u(lang, `/${c.slug}/`)}"${page.activeCat === c.id ? ' aria-current="page"' : ''}>${esc(c.name[lang])}</a>`).join('');
  const gtag = cfg.gtagId ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${cfg.gtagId}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${cfg.gtagId}');</script>` : '';
  const pixel = cfg.metaPixelId ? `<script>!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${cfg.metaPixelId}');fbq('track','PageView');</script>` : '';
  const shopCfg = {
    lang, endpoint: cfg.orderEndpoint, np: cfg.crmUrl ? cfg.crmUrl + '/api/site/np' : '', review: cfg.crmUrl ? cfg.crmUrl + '/api/site/review-public' : '', cur: t.currency, home: u(lang, '/'), checkout: u(lang, '/oformlennya/'),
    s: { added: t.added, chooseSize: t.chooseSize, cartEmpty: t.cartEmpty, remove: t.remove, total: t.total,
      sending: t.sending, orderError: t.orderError, required: t.required, phoneInvalid: t.phoneInvalid,
      thanksTitle: t.thanksTitle, thanksText: t.thanksText, searchEmpty: t.searchEmpty, soldOutSize: t.soldOutSize,
      inStock: t.inStock, outOfStock: t.outOfStock, lastItems: t.lastItems, nothingFound: t.nothingFound,
      color: t.color, size: t.size, all: t.all, askCopied: t.askCopied, rvThanks: t.rvThanks, rvError: t.rvError, rvChooseRating: t.rvChooseRating, products: [t.products(1), t.products(2), t.products(5)] },
  };

  // Картинка для прев’ю посилання (Viber, Telegram, Facebook): своя сторінки або перше фото каталогу
  const p0 = ctx.catalog.products[0];
  const ogImg = page.ogImage || (p0 ? photoUrls(p0, p0.colors[0], 0).jpg : '');
  return `<!DOCTYPE html>
<html lang="${t.htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.desc)}">
${page.noindex ? '<meta name="robots" content="noindex, follow">' : `<link rel="canonical" href="${canonical}">${alt}`}
<meta property="og:type" content="${page.ogType || 'website'}">
<meta property="og:site_name" content="${esc(cfg.brand)}">
<meta property="og:title" content="${esc(page.ogTitle || page.title)}">
<meta property="og:description" content="${esc(page.desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:locale" content="${t.ogLocale}">
${ogImg ? `<meta property="og:image" content="${cfg.siteUrl + ogImg}">` : ''}
<meta name="twitter:card" content="${ogImg ? 'summary_large_image' : 'summary'}">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/tenor-cyr.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/onest-cyr.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/site.css?v=${assetsVer}">
${page.head || ''}
${ld}
${gtag}${pixel}
</head>
<body class="${page.bodyClass || ''}">
<a class="skip" href="#main">${lang === 'uk' ? 'До вмісту' : 'К содержимому'}</a>
<div class="topbar"><div class="wrap"><p>${esc(t.topbar)}</p><a class="topbar-phone" href="tel:${cfg.phoneHref}">${esc(cfg.phone)}</a></div></div>
<header class="hdr">
  <div class="wrap hdr-in">
    <button class="icon-btn hdr-burger" type="button" data-open="menu" aria-label="${t.menu}">${ICON.menu}</button>
    <a class="logo" href="${u(lang, '/')}">${esc(cfg.brand)}</a>
    <nav class="hdr-nav" aria-label="${t.catalog}">${navLinks}<a href="${u(lang, '/katalog/')}"${page.activeCat === 'all' ? ' aria-current="page"' : ''}>${t.all}</a></nav>
    <div class="hdr-tools">
      <div class="lang"><a href="${u('uk', path)}" hreflang="uk"${lang === 'uk' ? ' aria-current="true"' : ''}>UA</a><a href="${u('ru', path)}" hreflang="ru"${lang === 'ru' ? ' aria-current="true"' : ''}>RU</a></div>
      <a class="icon-btn" href="${u(lang, '/poshuk/')}" aria-label="${t.search}">${ICON.search}</a>
      <button class="icon-btn cart-btn" type="button" data-open="cart" aria-label="${t.cart}">${ICON.bag}<span class="cart-count" data-cart-count hidden>0</span></button>
    </div>
  </div>
</header>
<main id="main">
${page.body}
</main>
<footer class="ftr">
  <div class="wrap ftr-in">
    <div class="ftr-brand"><a class="logo" href="${u(lang, '/')}">${esc(cfg.brand)}</a><p>${esc(t.footerAbout)}</p></div>
    <nav class="ftr-col" aria-label="${t.catalog}"><h2>${t.catalog}</h2>${cats.map((c) => `<a href="${u(lang, `/${c.slug}/`)}">${esc(c.name[lang])}</a>`).join('')}<a href="${u(lang, '/katalog/')}">${t.all}</a>${(ctx.landings || []).filter((lp) => !lp.meta.sizePage).map((lp) => `<a href="${u(lang, `/${lp.meta.slug}/`)}">${esc(lp.meta.name[lang])}</a>`).join('')}</nav>
    <nav class="ftr-col" aria-label="${t.infoPages}"><h2>${t.infoPages}</h2><a href="${u(lang, '/statti/')}">${t.articles}</a>${ctx.infoPages.map((ip) => `<a href="${u(lang, `/${ip.slug}/`)}">${esc((ip.nav || ip.title)[lang])}</a>`).join('')}</nav>
    <div class="ftr-col"><h2>${t.contacts}</h2><a href="tel:${cfg.phoneHref}">${esc(cfg.phone)}</a>${[[cfg.viber, 'Viber'], [cfg.telegram, 'Telegram'], [cfg.instagram, 'Instagram']].filter((x) => x[0]).map((x) => `<a href="${esc(x[0])}">${x[1]}</a>`).join('')}<span class="muted">${esc(cfg.workHours[lang])}</span></div>
  </div>
  <div class="wrap ftr-bottom"><span>© ${new Date().getFullYear()} ${esc(cfg.brand)}</span><a href="${u(other, path)}" hreflang="${other}">${other === 'ru' ? 'Русская версия' : 'Українська версія'}</a></div>
</footer>

<dialog class="sheet sheet-right" id="cart" aria-labelledby="cart-h">
  <div class="sheet-head"><h2 id="cart-h">${t.cart}</h2><button class="icon-btn" type="button" data-close aria-label="${t.close}">${ICON.close}</button></div>
  <div class="sheet-body" data-cart-list></div>
  <div class="sheet-foot" data-cart-foot hidden>
    <p class="cart-total"><span>${t.total}</span><strong data-cart-total></strong></p>
    <a class="btn btn-primary btn-block" href="${u(lang, '/oformlennya/')}">${t.checkout}</a>
    <button class="btn btn-link btn-block" type="button" data-close>${t.continueShopping}</button>
  </div>
</dialog>
<dialog class="sheet sheet-left" id="menu" aria-label="${t.menu}">
  <div class="sheet-head"><a class="logo" href="${u(lang, '/')}">${esc(cfg.brand)}</a><button class="icon-btn" type="button" data-close aria-label="${t.close}">${ICON.close}</button></div>
  <nav class="sheet-body menu-list">${navLinks}<a href="${u(lang, '/katalog/')}">${t.all}</a></nav>
  <div class="sheet-foot menu-foot">${ctx.infoPages.map((ip) => `<a href="${u(lang, `/${ip.slug}/`)}">${esc((ip.nav || ip.title)[lang])}</a>`).join('')}<a href="tel:${cfg.phoneHref}">${esc(cfg.phone)}</a></div>
</dialog>
<div class="toast" role="status" aria-live="polite" data-toast hidden></div>
<script>window.SHOP=${JSON.stringify(shopCfg).replace(/</g, '\\u003c')}</script>
<script src="/assets/site.js?v=${assetsVer}" defer></script>
</body>
</html>`;
}

// ---------- Головна ----------
function home(lang, ctx) {
  const { cfg, catalog } = ctx;
  const t = T[lang];
  const P = catalog.products.filter(inStock);
  const heroP = P.find((p) => p.id === 7656) || P[0];
  const heroPic = heroP && photoUrls(heroP, heroP.colors[0], 0);
  const catLink = (id, text) => { const c = catalog.categories.find((x) => x.id === id); return c ? `<a href="${u(lang, `/${c.slug}/`)}">${esc(text || c.name[lang].toLowerCase())}</a>` : ''; };

  const catTiles = catalog.categories.map((c) => {
    const items = P.filter((p) => p.category === c.id);
    const cover = items[0];
    if (!cover) return '';
    return `<a class="cat-tile" href="${u(lang, `/${c.slug}/`)}">
      <span class="cat-media">${picture(photoUrls(cover, cover.colors[0], 0), '', { sizes: '(max-width: 720px) 50vw, 25vw' })}</span>
      <span class="cat-name">${esc(c.name[lang])}</span>
      <span class="cat-count">${t.products(items.length)}</span></a>`;
  }).join('');

  const newest = P.filter((p) => p.badge === 'new').concat(P.filter((p) => p.badge !== 'new')).slice(0, 8);
  const trust = t.perks.map(([h, d], i) => `<li>${[ICON.cash, ICON.swap, ICON.chat][i]}<div><strong>${h}</strong><span>${d}</span></div></li>`).join('');
  const faq = t.faq(cfg).map(([q, ans], i) => `<details${i === 0 ? ' open' : ''}><summary>${q}</summary><div class="prose"><p>${ans}</p></div></details>`).join('');

  const body = `
<section class="hero">
  <div class="wrap hero-in">
    <div class="hero-copy">
      <h1>${t.heroTitle}</h1>
      <p class="hero-lead">${t.heroText}</p>
      <div class="hero-cta">
        <a class="btn btn-primary" href="${u(lang, '/katalog/')}">${t.heroAll}</a>
      </div>
      <ul class="hero-trust">${trust}</ul>
    </div>
    ${heroPic ? `<figure class="hero-media">${picture(heroPic, heroP.name[lang], { sizes: '(max-width: 900px) 100vw, 45vw', eager: true })}<figcaption><a href="${u(lang, `/${heroP.slug}/`)}">${esc(heroP.name[lang])}</a></figcaption></figure>` : ''}
  </div>
</section>
<section class="section section-tight">
  <div class="wrap"><h2 class="sec-h">${t.categories}</h2><div class="cats">${catTiles}</div></div>
</section>
<section class="section">
  <div class="wrap"><div class="sec-head"><h2 class="sec-h">${t.newArrivals}</h2><a class="link" href="${u(lang, '/katalog/')}">${t.all}</a></div>${grid(lang, ctx, newest)}</div>
</section>
<section class="section section-tight">
  <div class="wrap">${chips(lang, t.collectionsTitle, (ctx.landings || []).filter((lp) => !lp.meta.sizePage).map((lp) => landingLink(lang, lp)))}</div>
</section>
${ctx.articles && ctx.articles.length ? `<section class="section">
  <div class="wrap"><div class="sec-head"><h2 class="sec-h">${t.usefulArticles}</h2><a class="link" href="${u(lang, '/statti/')}">${t.allArticles}</a></div>${articleCards(lang, ctx, [...ctx.articles].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3))}</div>
</section>` : ''}
<section class="section home-info">
  <div class="wrap home-info-in">
    <div class="seo-text">${lang === 'uk'
      ? `<h2>Одяг великих розмірів з доставкою по Україні</h2><p>${esc(cfg.brand)} — інтернет-магазин жіночого одягу розмірів 48–62. У каталозі теплі та святкові ${catLink('sukni')}, ошатні й домашні ${catLink('kostyumy')}, ${catLink('shtany')} і джогери з високою посадкою, ${catLink('cholovikam') ? `а також ${catLink('cholovikam', 'одяг для чоловіків')}` : ''}. До кожної моделі публікуємо заміри готового виробу, щоб розмір було простіше обрати.</p><p>Замовлення відправляємо Новою поштою по всій Україні, оплата при отриманні після огляду. Обмін і повернення протягом ${cfg.returnDays} днів.</p>`
      : `<h2>Одежда больших размеров с доставкой по Украине</h2><p>${esc(cfg.brand)} — интернет-магазин женской одежды размеров 48–62. В каталоге теплые и праздничные ${catLink('sukni')}, нарядные и домашние ${catLink('kostyumy')}, ${catLink('shtany')} и джоггеры с высокой посадкой, ${catLink('cholovikam') ? `а также ${catLink('cholovikam', 'одежда для мужчин')}` : ''}. К каждой модели публикуем замеры готового изделия, чтобы размер было проще выбрать.</p><p>Заказы отправляем Новой почтой по всей Украине, оплата при получении после осмотра. Обмен и возврат в течение ${cfg.returnDays} дней.</p>`}</div>
    <div class="faq pp-details"><h2 class="sec-h">${t.faqTitle}</h2>${faq}</div>
  </div>
</section>`;

  const org = {
    '@context': 'https://schema.org', '@type': 'OnlineStore', name: cfg.brand, url: cfg.siteUrl + '/',
    logo: cfg.siteUrl + '/favicon.svg', telephone: cfg.phoneHref, email: cfg.email,
    sameAs: [cfg.instagram].filter(Boolean),
    hasMerchantReturnPolicy: returnPolicyLd(cfg),
  };
  const site = { '@context': 'https://schema.org', '@type': 'WebSite', name: cfg.brand, url: cfg.siteUrl + u(lang, '/'), inLanguage: t.htmlLang };

  return layout(lang, { ...ctx }, {
    path: '/', bodyClass: 'page-home',
    title: lang === 'uk' ? `Жіночий одяг великих розмірів 48–62 — купити в Україні | ${cfg.brand}` : `Женская одежда больших размеров 48–62 — купить в Украине | ${cfg.brand}`,
    desc: lang === 'uk' ? 'Сукні, костюми та штани розмірів 48–62. Оплата при отриманні на Новій пошті, обмін і повернення 14 днів.' : 'Платья, костюмы и брюки размеров 48–62. Оплата при получении на Новой почте, обмен и возврат 14 дней.',
    ogImage: heroPic?.jpg,
    jsonld: [org, site], body,
  });
}

// ---------- Категорія / підбірка / сторінка розміру / весь каталог ----------
// meta: { name, h1, seo_title, seo_desc, intro, text } (uk/ru); parent — категорія для хлібних крихт
function listing(lang, ctx, { meta, products, path, parent, activeCat, links = [], presetSize }) {
  const faqItems = (meta.faq || []).map((x) => [x.q?.[lang] || x.q?.uk, x.a?.[lang] || x.a?.uk]).filter(([q, a]) => q && a);
  const { cfg } = ctx;
  const t = T[lang];
  const ordered = [...products].sort((a, b) => (inStock(b) - inStock(a)));
  const nums = [...new Set(ordered.flatMap((p) => availableSizes(p).flatMap(sizeNums)))].sort((a, b) => a - b);
  const colorMap = new Map();
  ordered.forEach((p) => p.colors.forEach((c) => { if (!colorMap.has(c.key)) colorMap.set(c.key, c); }));
  const crumbs = [...(parent ? [{ name: parent.name[lang], path: `/${parent.slug}/` }] : []), { name: meta.name[lang], path }];

  const body = `
<div class="wrap">
  ${breadcrumbs(lang, crumbs)}
  <div class="list-head"><h1>${esc(meta.h1[lang])}</h1><p class="muted" data-count>${t.products(ordered.length)}</p></div>
  ${meta.intro ? `<p class="list-intro">${esc(meta.intro[lang])}</p>` : ''}
  ${chips(lang, t.collectionsTitle, links)}
  <form class="filters" data-filters onsubmit="return false">
    <fieldset class="f-sizes"${presetSize ? ' hidden' : ''}><legend>${t.filterSize}</legend>
      ${nums.map((n) => `<label class="chip"><input type="checkbox" name="size" value="${n}"><span>${n}</span></label>`).join('')}
    </fieldset>
    <fieldset class="f-colors"><legend>${t.filterColor}</legend>
      ${[...colorMap.values()].map((c) => `<label class="sw-chip" title="${esc(c.name[lang])}"><input type="checkbox" name="color" value="${c.key}"><span style="--sw:${c.hex}"></span><em>${esc(c.name[lang])}</em></label>`).join('')}
    </fieldset>
    <label class="f-sort"><span>${t.sort}</span>
      <select name="sort"><option value="">${t.sortDefault}</option><option value="new">${t.sortNew}</option><option value="cheap">${t.sortCheap}</option><option value="expensive">${t.sortExpensive}</option></select>
    </label>
    <button class="btn btn-link f-reset" type="reset" hidden>${t.reset}</button>
  </form>
  ${grid(lang, { ...ctx, eager: true }, ordered)}
  <p class="empty" data-empty hidden>${t.nothingFound}</p>
  ${meta.text ? `<div class="seo-text cat-text">${linkify(lang, meta.text[lang], ctx.live)}</div>` : ''}
  ${faqItems.length ? `<div class="faq pp-details cat-faq"><h2 class="sec-h">${t.faqTitle}</h2>${faqItems.map(([q, a]) => `<details><summary>${esc(q)}</summary><div class="prose"><p>${esc(a).replace(/\n/g, '<br>')}</p></div></details>`).join('')}</div>` : ''}
</div>`;

  const itemList = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    itemListElement: ordered.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: cfg.siteUrl + u(lang, `/${p.slug}/`) })),
  };
  return layout(lang, ctx, {
    path, activeCat, bodyClass: 'page-list',
    title: fitTitle([`${meta.seo_title[lang]} | ${cfg.brand}`, meta.seo_title[lang]]),
    desc: meta.seo_desc[lang],
    ogImage: ordered[0] && photoUrls(ordered[0], ordered[0].colors[0], 0).jpg,
    jsonld: [breadcrumbsLd(lang, cfg, crumbs), itemList, ...(faqItems.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqItems.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : [])], body,
  });
}

// ---------- Статті ----------
// [[/шлях/|текст]] → посилання з мовним префіксом
// Посилання [[/шлях/|текст]]. Якщо такої сторінки на сайті немає (чернетка, порожня підбірка) — лишається просто текст
const linkify = (lang, html, live) => html.replace(/\[\[(\/[^|\]]*)\|([^\]]+)\]\]/g, (_, p, txt) => (live && !live.has(p.split(/[?#]/)[0]) ? txt : `<a href="${u(lang, p)}">${txt}</a>`));
const fmtDate = (lang, d) => new Date(d + 'T12:00:00Z').toLocaleDateString(lang === 'uk' ? 'uk-UA' : 'ru-UA', { day: 'numeric', month: 'long', year: 'numeric' });
function articleCover(ctx, a) {
  const p = ctx.catalog.products.find((x) => x.id === (a.cover?.product ?? a.products?.[0]));
  return p ? photoUrls(p, p.colors[a.cover?.color] || p.colors[0], 0) : null;
}
function articleCards(lang, ctx, list) {
  return `<div class="articles">${list.map((a) => { const c = articleCover(ctx, a); return `<a class="article-card" href="${u(lang, `/statti/${a.slug}/`)}">${c ? `<span class="article-media">${picture(c, '', { sizes: '(max-width: 720px) 100vw, 33vw' })}</span>` : ''}<span class="article-date">${fmtDate(lang, a.date)}</span><span class="article-title">${esc(a.title[lang])}</span></a>`; }).join('')}</div>`;
}
function articlesIndex(lang, ctx) {
  const t = T[lang];
  const list = [...ctx.articles].sort((a, b) => b.date.localeCompare(a.date));
  const crumbs = [{ name: t.articles, path: '/statti/' }];
  const body = `<div class="wrap">${breadcrumbs(lang, crumbs)}<h1 class="page-h">${t.articlesH1}</h1>${articleCards(lang, ctx, list)}</div>`;
  return layout(lang, ctx, { path: '/statti/', title: `${t.articlesH1} | ${ctx.cfg.brand}`, desc: t.articlesDesc, jsonld: [breadcrumbsLd(lang, ctx.cfg, crumbs)], body });
}
function article(lang, ctx, a) {
  const { cfg, catalog } = ctx;
  const t = T[lang];
  const path = `/statti/${a.slug}/`;
  const crumbs = [{ name: t.articles, path: '/statti/' }, { name: a.title[lang], path }];
  const cover = articleCover(ctx, a);
  const prods = (a.products || []).map((id) => catalog.products.find((p) => p.id === id)).filter((p) => p && inStock(p));
  const more = ctx.articles.filter((x) => x.slug !== a.slug).slice(0, 3);
  const body = `
<div class="wrap">
  ${breadcrumbs(lang, crumbs)}
  <article class="post">
    <h1 class="page-h">${esc(a.title[lang])}</h1>
    <p class="muted post-date"><time datetime="${a.date}">${fmtDate(lang, a.date)}</time></p>
    ${cover ? `<figure class="post-cover">${picture(cover, a.title[lang], { sizes: '(max-width: 900px) 100vw, 720px', eager: true })}</figure>` : ''}
    <div class="prose">${linkify(lang, a.body[lang], ctx.live)}</div>
  </article>
  ${prods.length ? `<section class="section related"><h2 class="sec-h">${t.articleProducts}</h2>${grid(lang, ctx, prods)}</section>` : ''}
  ${more.length ? `<section class="section related"><h2 class="sec-h">${t.moreArticles}</h2>${articleCards(lang, ctx, more)}</section>` : ''}
</div>`;
  const ld = {
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: a.title[lang], description: a.desc[lang],
    datePublished: a.date, dateModified: a.updated || a.date, inLanguage: t.htmlLang,
    mainEntityOfPage: cfg.siteUrl + u(lang, path), image: cover ? cfg.siteUrl + cover.jpg : undefined,
    author: { '@type': 'Organization', name: cfg.brand, url: cfg.siteUrl + '/' },
    publisher: { '@type': 'Organization', name: cfg.brand, logo: { '@type': 'ImageObject', url: cfg.siteUrl + '/favicon.svg' } },
  };
  return layout(lang, ctx, { path, ogType: 'article', title: fitTitle([`${a.title[lang]} | ${cfg.brand}`, a.title[lang]]), desc: a.desc[lang], ogImage: cover && cover.jpg, jsonld: [breadcrumbsLd(lang, cfg, crumbs), ld], body });
}

function returnPolicyLd(cfg) {
  return {
    '@type': 'MerchantReturnPolicy', applicableCountry: 'UA',
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: cfg.returnDays, returnMethod: 'https://schema.org/ReturnByMail',
    returnFees: 'https://schema.org/ReturnShippingFees',
  };
}
function shippingLd(cfg) {
  return {
    '@type': 'OfferShippingDetails',
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'UA' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: cfg.shipping.handlingDays, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: cfg.shipping.minDays, maxValue: cfg.shipping.maxDays, unitCode: 'DAY' },
    },
  };
}

// ---------- Сторінка товару ----------
function product(lang, ctx, p) {
  const { cfg, catalog } = ctx;
  const t = T[lang];
  const cat = catalog.categories.find((c) => c.id === p.category);
  const path = `/${p.slug}/`;
  const url = cfg.siteUrl + u(lang, path);
  const c0 = p.colors[0];
  const name = p.name[lang];
  const avail = availableSizes(p);
  const badge = badgeOf(p);
  const crumbs = [...(cat ? [{ name: cat.name[lang], path: `/${cat.slug}/` }] : []), { name, path }];

  const pdata = {
    id: p.id, article: p.article, slug: p.slug, name: p.name, price: p.price,
    url: u(lang, path),
    colors: p.colors.map((c) => ({ key: c.key, name: c.name[lang], names: c.name, hex: c.hex, photos: c.photos.map((_, i) => photoUrls(p, c, i)) })),
    sizes: p.sizes, stock: p.stock, video: p.video ? p.video.src : '',
  };

  const slides = c0.photos.map((_, i) => `<li class="g-slide">${picture(photoUrls(p, c0, i), `${name} — ${c0.name[lang]}, ${lang === 'uk' ? 'фото' : 'фото'} ${i + 1}`, { sizes: '(max-width: 900px) 100vw, 55vw', eager: i === 0 })}</li>`).join('');
  // Відео товару — останнім слайдом галереї (для кожного кольору)
  const vSlide = p.video ? `<li class="g-slide g-video"><video src="${esc(p.video.src)}" controls playsinline preload="none" poster="${photoUrls(p, c0, 0).w960}" aria-label="${esc(name)} — ${t.video}"></video></li>` : '';
  const vThumb = p.video ? `<li><button type="button" data-goto="${c0.photos.length}" aria-label="${t.video}" class="g-vthumb"><img src="${photoUrls(p, c0, 0).w480}" alt="" width="96" height="120" loading="lazy"><span>${ICON.play}</span></button></li>` : '';
  const thumbs = c0.photos.map((_, i) => `<li><button type="button" data-goto="${i}"${i === 0 ? ' aria-current="true"' : ''} aria-label="${i + 1}"><img src="${photoUrls(p, c0, i).w480}" alt="" width="96" height="120" loading="lazy"></button></li>`).join('');

  const colorBtns = p.colors.map((c, i) => `<label class="color-opt" title="${esc(c.name[lang])}"><input type="radio" name="color" value="${c.key}"${i === 0 ? ' checked' : ''}><span style="--sw:${c.hex}"></span><span class="sr">${esc(c.name[lang])}</span></label>`).join('');
  const sizeBtns = p.sizes.map((s) => `<label class="size-opt"><input type="radio" name="size" value="${s}"><span>${s}</span></label>`).join('');

  const st = p.size_table;
  const sizeTable = st ? `<div class="table-scroll"><table class="size-table"><thead><tr><th scope="col">${t.size}</th>${p.sizes.map((s) => `<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${st.rows.map((r) => `<tr><th scope="row">${esc(r.label[lang])}</th>${r.values.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="muted small">${t.measureNote}${st.note ? ' ' + esc(st.note[lang]) : ''}</p>` : '';

  const specs = (p.specs || []).map((s) => `<div><dt>${esc(s.k[lang])}</dt><dd>${esc(s.v[lang])}</dd></div>`).join('');
  const related = catalog.products.filter((x) => x.id !== p.id && inStock(x))
    .sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 4);

  const nPh = c0.photos.length + (p.video ? 1 : 0);
  const reviews = p.reviews || [];
  const rCount = reviews.length;
  const rAvg = rCount ? reviews.reduce((a, r) => a + r.rating, 0) / rCount : 0;
  const dist = [5, 4, 3, 2, 1].map((n) => [n, reviews.filter((r) => r.rating === n).length]);
  const fmtD = (d) => esc(String(d).split('-').reverse().join('.'));
  const canReview = !!cfg.crmUrl;
  const reviewsBlock = `
  <section class="section pp-reviews" id="reviews" aria-labelledby="reviews-h">
    <h2 class="sec-h" id="reviews-h">${t.reviews}${rCount ? ` <span class="muted">${rCount}</span>` : ''}</h2>
    <div class="rv-layout">
      <div class="rv-summary">
        ${rCount ? `<p class="rv-avg">${rAvg.toFixed(1)}</p>${stars(rAvg)}<p class="muted small">${t.basedOn(rCount)}</p>
        <ul class="rv-dist">${dist.map(([n, k]) => `<li><span>${n}★</span><span class="rv-bar"><i style="width:${Math.round((k / rCount) * 100)}%"></i></span><span class="muted">${k}</span></li>`).join('')}</ul>`
        : `<p class="rv-empty-h">${t.noReviews}</p><p class="muted">${t.noReviewsText}</p>`}
        ${canReview ? `<button class="btn btn-ghost btn-block" type="button" data-open="review">${t.writeReview}</button>` : ''}
      </div>
      ${rCount ? `<ul class="reviews" data-reviews>${reviews.map((rv, i) => `<li${i >= 5 ? ' hidden' : ''}>
        <div class="rv-head"><strong>${esc(rv.name)}</strong>${rv.verified ? `<span class="rv-verified">${ICON.check}${t.verified}</span>` : ''}<time datetime="${esc(rv.date)}">${fmtD(rv.date)}</time></div>
        <p class="rv-meta">${stars(rv.rating)}${rv.size ? `<span class="muted">${t.size}: ${esc(rv.size)}</span>` : ''}</p>
        <p>${esc(rv.text)}</p></li>`).join('')}</ul>` : ''}
    </div>
    ${rCount > 5 ? `<button class="btn btn-ghost rv-more" type="button" data-more-reviews>${t.showMore}</button>` : ''}
  </section>`;

  const body = `
<div class="wrap">
  ${breadcrumbs(lang, crumbs)}
  <div class="pp" data-product>
    <div class="pp-gallery">
      <ul class="g-thumbs" data-thumbs>${thumbs}${vThumb}</ul>
      <div class="g-main">
        <ul class="g-track" data-track>${slides}${vSlide}</ul>
        <button class="g-zoom icon-btn" type="button" data-zoom aria-label="${t.zoom}">${ICON.zoom}</button>
        ${nPh > 1 ? `<button class="g-nav g-prev icon-btn" type="button" data-step="-1" aria-label="${t.prev}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><button class="g-nav g-next icon-btn" type="button" data-step="1" aria-label="${t.next}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>` : ''}
        <p class="g-count" data-count${nPh > 1 ? '' : ' hidden'}>1 / ${nPh}</p>
      </div>
      <ol class="g-dots" data-dots aria-hidden="true">${Array.from({ length: nPh }, (_, i) => `<li${i === 0 ? ' class="on"' : ''}></li>`).join('')}</ol>
    </div>
    <div class="pp-info">
      ${badge ? `<span class="badge badge-${badge}">${t.badge[badge]}</span>` : ''}
      <h1 class="pp-title">${esc(name)}</h1>
      <p class="pp-sku muted"><span>${t.article}: ${esc(p.article)}</span>${rCount ? `<a class="pp-rating" href="#reviews">${stars(rAvg)}<span>${rAvg.toFixed(1)} · ${t.reviewsCount(rCount)}</span></a>` : canReview ? `<a class="pp-rating" href="#reviews"><span>${t.writeReview}</span></a>` : ''}</p>
      <p class="pp-price">${price(lang, p, 'price-lg')}</p>
      <form class="pp-form" data-buy>
        <fieldset class="opt-group"><legend>${t.color}: <strong data-color-name>${esc(c0.name[lang])}</strong></legend><div class="color-opts">${colorBtns}</div></fieldset>
        <fieldset class="opt-group"><legend>${t.size}<button type="button" class="btn-link size-table-link" data-open="sizes">${ICON.ruler}${t.sizeTable}</button></legend><div class="size-opts">${sizeBtns}</div>
          <p class="opt-hint" data-size-hint role="alert"></p>
          ${p.model && (p.model.size || p.model.height) ? `<p class="pp-model">${t.modelLine(p.model)}${p.model.note?.[lang] ? ' ' + esc(p.model.note[lang]) : ''}</p>` : ''}</fieldset>
        <p class="stock-line" data-stock>${avail.length ? t.inStock : t.outOfStock}</p>
        <div class="pp-actions">
          <button class="btn btn-primary btn-block" type="submit"${avail.length ? '' : ' disabled'}>${t.addToCart}</button>
          <button class="btn btn-ghost btn-block" type="button" data-open="quick"${avail.length ? '' : ' disabled'}>${t.quickOrder}</button>
        </div>
      </form>
      <ul class="pp-trust">
        <li>${ICON.cash}<span>${t.perks[0][0]}</span></li>
        <li>${ICON.swap}<span>${t.perks[1][0]}</span></li>
        <li>${ICON.truck}<span>${lang === 'uk' ? `Відправка за ${cfg.shipping.handlingDays} робочий день` : `Отправка за ${cfg.shipping.handlingDays} рабочий день`}</span></li>
      </ul>
      <div class="pp-ask">
        <p>${ICON.chat}<span>${t.askTitle}</span></p>
        <div class="pp-ask-btns">${cfg.viber ? `<a class="btn btn-ghost" href="${esc(cfg.viber)}" data-ask>Viber</a>` : ''}${cfg.telegram ? `<a class="btn btn-ghost" href="${esc(cfg.telegram)}" data-ask target="_blank" rel="noopener">Telegram</a>` : ''}</div>
      </div>
      ${chips(lang, t.inCollections, [
        ...(cat ? [{ name: cat.name[lang], path: `/${cat.slug}/` }] : []),
        ...(ctx.landings || []).filter((lp) => !lp.meta.sizePage && lp.products.includes(p)).map((lp) => landingLink(lang, lp)),
      ])}
    </div>
  </div>

  <div class="pp-more">
    <section class="pp-about">
      <h2 class="pp-h">${t.description}</h2>
      <div class="prose">${p.description[lang]}</div>
      ${specs ? `<h3 class="pp-h3">${t.specs}</h3><dl class="specs">${specs}<div><dt>${t.article}</dt><dd>${esc(p.article)}</dd></div></dl>` : ''}
    </section>
    <section class="pp-sizes">
      ${sizeTable ? `<h2 class="pp-h">${t.sizeSection}</h2>${sizeTable}` : ''}
      <a class="size-guide-link" href="${u(lang, '/tablytsya-rozmiriv/')}">${t.sizeGuideLink}</a>
      <details class="pp-delivery"><summary>${t.delivery}</summary><div class="prose">${t.deliveryText(cfg)}</div></details>
    </section>
  </div>
  ${reviewsBlock}
  ${related.length ? `<section class="section related"><h2 class="sec-h">${t.related}</h2>${grid(lang, ctx, related)}</section>` : ''}
  <section class="section related" data-recent hidden><h2 class="sec-h">${t.recent}</h2><div class="grid" data-recent-grid></div></section>
</div>
${canReview ? `<dialog class="modal" id="review" aria-labelledby="review-h"><div class="modal-head"><h2 id="review-h">${t.writeReview}</h2><button class="icon-btn" type="button" data-close aria-label="${t.close}">${ICON.close}</button></div>
  <p class="quick-item">${esc(name)}</p>
  <form class="form" data-review novalidate>
    <fieldset class="rv-stars-in"><legend>${t.rvYourRating}</legend><div>${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="rating" id="rv${n}" value="${n}"><label for="rv${n}" title="${n}">★</label>`).join('')}</div><p class="opt-hint" data-rating-hint role="alert"></p></fieldset>
    <label class="field"><span>${t.name}</span><input name="name" autocomplete="given-name" required maxlength="60"></label>
    <label class="field"><span>${t.rvSize}</span><select name="size"><option value="">${t.rvSizeAny}</option>${p.sizes.map((s) => `<option>${esc(s)}</option>`).join('')}</select></label>
    <label class="field"><span>${t.rvText}</span><textarea name="text" rows="4" required maxlength="1500" placeholder="${t.rvTextPh}"></textarea></label>
    <label class="field"><span>${t.rvPhone}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="0XX XXX XX XX"><small class="muted">${t.rvPhoneHint}</small></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn btn-primary btn-block" type="submit">${t.rvSend}</button>
  </form>
</dialog>` : ''}
<div class="buybar" data-buybar><div class="buybar-in"><span>${price(lang, p)}</span><button class="btn btn-primary" type="button" data-buybar-btn${avail.length ? '' : ' disabled'}>${t.addToCart}</button></div></div>

<dialog class="zoom" id="zoom" aria-label="${t.zoom}"><button class="icon-btn zoom-close" type="button" data-close aria-label="${t.close}">${ICON.close}</button><ul class="zoom-track" data-zoom-track></ul><button class="icon-btn zoom-nav zoom-prev" type="button" data-zoom-step="-1" aria-label="←"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><button class="icon-btn zoom-nav zoom-next" type="button" data-zoom-step="1" aria-label="→"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button><p class="zoom-count" data-zoom-count></p></dialog>
<dialog class="modal" id="sizes" aria-labelledby="sizes-h"><div class="modal-head"><h2 id="sizes-h">${t.sizeTable}</h2><button class="icon-btn" type="button" data-close aria-label="${t.close}">${ICON.close}</button></div>${sizeTable}<p><a class="size-guide-link" href="${u(lang, '/tablytsya-rozmiriv/')}">${t.sizeGuideLink}</a></p><p class="pp-help">${ICON.chat}<span>${t.sizeHelp} <a href="${cfg.viber}">Viber</a> · <a href="${cfg.telegram}">Telegram</a></span></p></dialog>
<dialog class="modal" id="quick" aria-labelledby="quick-h"><div class="modal-head"><h2 id="quick-h">${t.quickOrder}</h2><button class="icon-btn" type="button" data-close aria-label="${t.close}">${ICON.close}</button></div>
  <p class="muted">${t.quickOrderText}</p>
  <p class="quick-item" data-quick-item></p>
  <form class="form" data-quick novalidate>
    <label class="field"><span>${t.name}</span><input name="name" autocomplete="name" required maxlength="100"></label>
    <label class="field"><span>${t.phone}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0XX XXX XX XX" required maxlength="20"></label>
    <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button class="btn btn-primary btn-block" type="submit">${t.send}</button>
    <p class="muted small">${t.agree}</p>
  </form>
</dialog>
<script type="application/json" id="pdata">${JSON.stringify(pdata).replace(/</g, '\\u003c')}</script>`;

  // ProductGroup з варіантами колір × розмір — Google показує їх у видачі та Shopping
  const brand = { '@type': 'Brand', name: cfg.brand };
  const variants = [];
  for (const c of p.colors) for (const s of p.sizes) {
    const qty = p.stock?.[c.key]?.[s] ?? 0;
    variants.push({
      '@type': 'Product', sku: `${p.article}-${c.key}-${s}`, name: `${name}, ${c.name[lang]}, ${s}`,
      image: c.photos.map((_, i) => cfg.siteUrl + photoUrls(p, c, i).jpg), color: c.name[lang],
      // Група розмірів «plus» — Google показує товар у пошуку «великі розміри»
      size: { '@type': 'SizeSpecification', name: s, ...(p.gender === 'female' ? { sizeGroup: 'https://schema.org/WearableSizeGroupPlus' } : {}) },
      offers: {
        '@type': 'Offer', url: `${url}?color=${c.key}&size=${encodeURIComponent(s)}`,
        price: p.price.toFixed(2), priceCurrency: cfg.currency, itemCondition: 'https://schema.org/NewCondition',
        availability: qty > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        shippingDetails: shippingLd(cfg), hasMerchantReturnPolicy: returnPolicyLd(cfg),
      },
    });
  }
  const ld = {
    '@context': 'https://schema.org', '@type': 'ProductGroup', name, url, brand,
    description: stripTags(p.description[lang]), productGroupID: p.article,
    variesBy: ['https://schema.org/color', 'https://schema.org/size'],
    audience: { '@type': 'PeopleAudience', suggestedGender: p.gender === 'male' ? 'male' : 'female', suggestedMinAge: 13 },
    image: cfg.siteUrl + photoUrls(p, c0, 0).jpg, hasVariant: variants,
    ...(p.video ? { subjectOf: { '@type': 'VideoObject', name: `${name} — ${t.video}`, description: clip(stripTags(p.description[lang]) || name, 300), thumbnailUrl: cfg.siteUrl + photoUrls(p, c0, 0).jpg, contentUrl: cfg.siteUrl + p.video.src, uploadDate: p.video.date || new Date().toISOString().slice(0, 10) } } : {}),
    ...(p.rating && p.rating.count ? {
      aggregateRating: { '@type': 'AggregateRating', ratingValue: p.rating.avg.toFixed(1), reviewCount: p.rating.count, bestRating: 5, worstRating: 1 },
      review: (p.reviews || []).slice(0, 10).map((rv) => ({ '@type': 'Review', author: { '@type': 'Person', name: rv.name }, datePublished: rv.date, reviewBody: rv.text, reviewRating: { '@type': 'Rating', ratingValue: rv.rating, bestRating: 5 } })),
    } : {}),
  };

  const descTxt = stripTags(p.description[lang]);
  return layout(lang, ctx, {
    path, activeCat: p.category, bodyClass: 'page-product', ogType: 'product',
    title: (p.seo_title?.[lang]) || (() => {
      const base = `${name}${/розмір|размер/i.test(name) ? '' : ' ' + t.plusSizes} ${sizeRange(p.sizes)}`;
      return fitTitle([`${base} — ${fmt(p.price)} ${t.currency} | ${cfg.brand}`, `${base} — ${fmt(p.price)} ${t.currency}`, base]);
    })(),
    ogTitle: name,
    desc: (p.seo_desc?.[lang]) || clip(`${name}. ${lang === 'uk' ? 'Розміри' : 'Размеры'} ${sizeRange(p.sizes)}. ${descTxt}`, 158),
    ogImage: photoUrls(p, c0, 0).jpg,
    head: `<meta property="product:price:amount" content="${p.price}"><meta property="product:price:currency" content="${cfg.currency}">`,
    jsonld: [breadcrumbsLd(lang, cfg, crumbs), ld], body,
  });
}

// ---------- Оформлення ----------
function checkout(lang, ctx) {
  const t = T[lang];
  const body = `
<div class="wrap narrow-wide">
  <h1 class="page-h">${t.checkoutTitle}</h1>
  <div class="co" data-checkout>
    <form class="form co-form" data-co-form novalidate>
      <fieldset><legend>${t.contacts}</legend>
        <label class="field"><span>${t.name}</span><input name="name" autocomplete="name" required maxlength="100"></label>
        <label class="field"><span>${t.phone}</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="0XX XXX XX XX" required maxlength="20"></label>
      </fieldset>
      <fieldset><legend>${t.deliveryTo}</legend>
        <div class="field ac" data-ac="city"><label for="co-city">${t.city}</label><input id="co-city" name="city" autocomplete="off" required maxlength="100" placeholder="${t.cityPh}" role="combobox" aria-expanded="false" aria-controls="ac-city" aria-autocomplete="list"><input type="hidden" name="city_ref"><ul class="ac-list" id="ac-city" role="listbox" hidden></ul></div>
        <div class="field ac" data-ac="warehouse"><label for="co-wh">${t.warehouse}</label><input id="co-wh" name="warehouse" autocomplete="off" required maxlength="200" placeholder="${t.warehousePh}" role="combobox" aria-expanded="false" aria-controls="ac-wh" aria-autocomplete="list"><input type="hidden" name="warehouse_ref"><ul class="ac-list" id="ac-wh" role="listbox" hidden></ul></div>
      </fieldset>
      <fieldset><legend>${t.payment}</legend>
        <label class="radio"><input type="radio" name="payment" value="cod" checked><span>${t.paymentCod}</span></label>
      </fieldset>
      <label class="field"><span>${t.comment}</span><textarea name="comment" rows="3" maxlength="500" placeholder="${t.commentPh}"></textarea></label>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <button class="btn btn-primary btn-block" type="submit">${t.placeOrder}</button>
      <p class="muted small">${t.agree}</p>
    </form>
    <aside class="co-summary"><h2>${t.yourOrder}</h2><div data-co-list></div><p class="cart-total"><span>${t.total}</span><strong data-co-total></strong></p></aside>
  </div>
  <div class="thanks" data-thanks hidden><h2>${t.thanksTitle}</h2><p>${t.thanksText}</p><a class="btn btn-ghost" href="${u(lang, '/')}">${t.continueShopping}</a></div>
</div>`;
  return layout(lang, ctx, { path: '/oformlennya/', noindex: true, bodyClass: 'page-checkout', title: `${t.checkoutTitle} | ${ctx.cfg.brand}`, desc: t.checkoutTitle, body });
}

// ---------- Пошук ----------
function search(lang, ctx) {
  const t = T[lang];
  const body = `
<div class="wrap">
  <h1 class="page-h">${t.searchTitle}</h1>
  <form class="search-form" role="search" data-search action="${u(lang, '/poshuk/')}"><input type="search" name="q" placeholder="${t.searchPh}" aria-label="${t.search}" autofocus><button class="btn btn-primary" type="submit">${t.search}</button></form>
  <div data-search-results></div>
</div>`;
  return layout(lang, ctx, { path: '/poshuk/', noindex: true, title: `${t.search} | ${ctx.cfg.brand}`, desc: t.searchTitle, body });
}

// ---------- Інформаційна ----------
function info(lang, ctx, ip) {
  const crumbs = [{ name: (ip.nav || ip.title)[lang], path: `/${ip.slug}/` }];
  const { cfg } = ctx;
  const body = `<div class="wrap narrow">${breadcrumbs(lang, crumbs)}<h1 class="page-h">${esc((ip.h1 || ip.title)[lang])}</h1><div class="prose">${linkify(lang, ip.body[lang], ctx.live)}</div></div>`;
  const ld = ip.ld ? [{ '@context': 'https://schema.org', '@type': ip.ld, name: ip.title[lang], url: cfg.siteUrl + u(lang, `/${ip.slug}/`), inLanguage: T[lang].htmlLang,
    mainEntity: { '@type': 'OnlineStore', name: cfg.brand, url: cfg.siteUrl + '/', telephone: cfg.phoneHref } }] : [];
  return layout(lang, ctx, { path: `/${ip.slug}/`, title: `${ip.title[lang]} | ${cfg.brand}`, desc: ip.desc[lang], jsonld: [breadcrumbsLd(lang, cfg, crumbs), ...ld], body });
}

function notFound(lang, ctx) {
  const t = T[lang];
  const body = `<div class="wrap narrow nf"><h1 class="page-h">${t.notFoundTitle}</h1><p>${t.notFoundText}</p><a class="btn btn-primary" href="${u(lang, '/katalog/')}">${t.all}</a></div>`;
  return layout(lang, ctx, { path: '/', noindex: true, noAlternates: true, title: `${t.notFoundTitle} | ${ctx.cfg.brand}`, desc: t.notFoundTitle, body });
}

module.exports = { home, listing, product, checkout, search, info, notFound, article, articlesIndex, linkify, availableSizes, inStock, sizeNums, stripTags, esc, u };
