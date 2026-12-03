// sitemap.xml, robots.txt, фіди Google Merchant, індекс пошуку
const { T } = require('./i18n');
const { photoUrls } = require('./images');
const { availableSizes, stripTags, u } = require('./render');
const { TAG_MATERIAL } = require('./collections');

const x = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

function sitemap(cfg, catalog, infoPages, extra = []) {
  const today = new Date().toISOString().slice(0, 10);
  const entries = [];
  const add = (path, images = [], lastmod) => entries.push({ path, images, lastmod });
  add('/');
  add('/katalog/');
  catalog.categories.forEach((c) => add(`/${c.slug}/`));
  catalog.products.forEach((p) => add(`/${p.slug}/`, p.colors.slice(0, 3).map((c) => photoUrls(p, c, 0).jpg)));
  infoPages.forEach((ip) => add(`/${ip.slug}/`));
  extra.forEach((e) => add(e.path, [], e.lastmod));

  const urls = [];
  for (const e of entries) {
    for (const lang of ['uk', 'ru']) {
      urls.push(`<url><loc>${cfg.siteUrl + u(lang, e.path)}</loc><lastmod>${e.lastmod || today}</lastmod>
<xhtml:link rel="alternate" hreflang="uk" href="${cfg.siteUrl + u('uk', e.path)}"/>
<xhtml:link rel="alternate" hreflang="ru" href="${cfg.siteUrl + u('ru', e.path)}"/>
<xhtml:link rel="alternate" hreflang="x-default" href="${cfg.siteUrl + u('uk', e.path)}"/>${lang === 'uk' ? e.images.map((i) => `<image:image><image:loc>${cfg.siteUrl + i}</image:loc></image:image>`).join('') : ''}</url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>`;
}

function robots(cfg) {
  return `User-agent: *
Disallow: /oformlennya/
Disallow: /ru/oformlennya/
Disallow: /poshuk/
Disallow: /ru/poshuk/
Disallow: /order.php

Sitemap: ${cfg.siteUrl}/sitemap.xml
`;
}

// Фід Google Merchant (RSS 2.0). Один товар = колір × розмір, згруповані item_group_id.
function merchantFeed(cfg, catalog, lang) {
  const t = T[lang];
  const items = [];
  for (const p of catalog.products) {
    const cat = catalog.categories.find((c) => c.id === p.category);
    const desc = stripTags(p.description[lang]).slice(0, 4900);
    const sale = p.old_price && p.old_price > p.price;
    const material = (p.tags || []).map((tg) => TAG_MATERIAL[tg]?.[lang]).filter(Boolean).join('/');
    const plus = /розмір|размер/i.test(p.name[lang]) ? '' : (lang === 'uk' ? ' великих розмірів' : ' больших размеров');
    // Характеристики → «ключові особливості» і таблиця характеристик у Google Shopping
    const sp = (p.specs || []).filter((s) => s.k?.[lang] && s.v?.[lang]).slice(0, 10);
    const specs = [
      ...sp.map((s) => `<g:product_highlight>${x(`${s.k[lang]}: ${s.v[lang]}`.slice(0, 150))}</g:product_highlight>`),
      ...sp.map((s) => `<g:product_detail><g:section_name>${lang === 'uk' ? 'Загальне' : 'Общее'}</g:section_name><g:attribute_name>${x(s.k[lang].slice(0, 140))}</g:attribute_name><g:attribute_value>${x(s.v[lang].slice(0, 1000))}</g:attribute_value></g:product_detail>`),
    ].join('\n');
    for (const c of p.colors) {
      const imgs = c.photos.map((_, i) => cfg.siteUrl + photoUrls(p, c, i).jpg);
      for (const s of p.sizes) {
        const qty = p.stock?.[c.key]?.[s] ?? 0;
        items.push(`<item>
<g:id>${x(`${p.article}-${c.key}-${s}`)}</g:id>
<g:item_group_id>${x(p.article)}</g:item_group_id>
<title>${x(`${p.name[lang]}${plus}, ${c.name[lang]}, ${lang === 'uk' ? 'розмір' : 'размер'} ${s}`.slice(0, 150))}</title>
<description>${x(desc)}</description>
<link>${x(`${cfg.siteUrl + u(lang, `/${p.slug}/`)}?color=${c.key}&size=${encodeURIComponent(s)}`)}</link>
<g:image_link>${x(imgs[0])}</g:image_link>
${imgs.slice(1, 10).map((i) => `<g:additional_image_link>${x(i)}</g:additional_image_link>`).join('\n')}
<g:availability>${qty > 0 ? 'in_stock' : 'out_of_stock'}</g:availability>
<g:price>${(sale ? p.old_price : p.price).toFixed(2)} ${cfg.currency}</g:price>
${sale ? `<g:sale_price>${p.price.toFixed(2)} ${cfg.currency}</g:sale_price>` : ''}
<g:condition>new</g:condition>
<g:brand>${x(cfg.brand)}</g:brand>
<g:identifier_exists>no</g:identifier_exists>
<g:google_product_category>${p.google_category || 1604}</g:google_product_category>
<g:product_type>${x(cat ? cat.name[lang] : '')}</g:product_type>
<g:gender>${p.gender === 'male' ? 'male' : 'female'}</g:gender>
<g:age_group>adult</g:age_group>
<g:color>${x(c.name[lang])}</g:color>
<g:size>${x(s)}</g:size>
${material ? `<g:material>${x(material)}</g:material>` : ''}
${specs}
${p.gender === 'female' ? '<g:size_type>plus</g:size_type>' : ''}
<g:custom_label_0>${x(p.category)}</g:custom_label_0>
<g:custom_label_1>${p.price < 1000 ? 'do-1000' : p.price < 1400 ? '1000-1400' : 'vid-1400'}</g:custom_label_1>
</item>`);
      }
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${x(cfg.brand)}</title>
<link>${cfg.siteUrl + u(lang, '/')}</link>
<description>${x(t.footerAbout)}</description>
${items.join('\n')}
</channel>
</rss>`;
}

// Невеликий індекс для пошуку на сторінці /poshuk/ (до ~100 товарів — вистачить і так)
function searchIndex(catalog) {
  return catalog.products.map((p) => ({
    a: p.article, s: p.slug, p: p.price, o: p.old_price || 0,
    n: p.name, i: photoUrls(p, p.colors[0], 0).w480,
    k: [p.colors.map((c) => c.name.uk + ' ' + c.name.ru).join(' '), (catalog.categories.find((c) => c.id === p.category)?.name.uk || ''), (catalog.categories.find((c) => c.id === p.category)?.name.ru || '')].join(' '),
    in: availableSizes(p).length > 0 ? 1 : 0,
  }));
}

module.exports = { sitemap, robots, merchantFeed, searchIndex };
