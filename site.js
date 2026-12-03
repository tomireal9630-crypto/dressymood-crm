// ===================== САЙТ-КАТАЛОГ (розділ «Сайт» у CRM) =====================
// Товари для сайту, категорії, підбірки, статті, відгуки; публікація на хостинг по FTP.
// Підключення в server.js (одним рядком, перед app.listen):
//   require('./site')(app, { pool, checkAuth, rateLimit, safeEqual, normalizeUaPhone, npCall, getCityWarehouses, searchWarehouses });
//
// Публічні адреси (для сайту): /api/site/order, /api/site/np/*, /v/review/:token
// Адмінка: /site (лише після входу в CRM)
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const express = require('express');

module.exports = function registerSite(app, deps) {
  const { pool, checkAuth, rateLimit, safeEqual, normalizeUaPhone, getCityWarehouses, searchWarehouses, npCall } = deps;

  // ---------- Таблиці ----------
  // Створюємо лише нові таблиці site_*; існуючі таблиці CRM не змінюються.
  // Через кілька секунд після старту (спершу свої міграції робить server.js); якщо база недоступна — повтор при наступному запиті.
  async function migrate() {
    await pool.query(`CREATE TABLE IF NOT EXISTS site_categories (
      id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, sort INT DEFAULT 0, data JSONB NOT NULL DEFAULT '{}'::jsonb)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS site_products (
      id SERIAL PRIMARY KEY, product_id INT,
      slug TEXT UNIQUE NOT NULL, category_id TEXT, published BOOLEAN DEFAULT false, sort INT DEFAULT 0,
      data JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS site_collections (
      id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, data JSONB NOT NULL DEFAULT '{}'::jsonb)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS site_articles (
      slug TEXT PRIMARY KEY, published BOOLEAN DEFAULT false, pub_date DATE DEFAULT CURRENT_DATE,
      data JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS site_reviews (
      id SERIAL PRIMARY KEY, site_product_id INT REFERENCES site_products(id) ON DELETE CASCADE, order_id INT,
      name TEXT NOT NULL DEFAULT '', rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5), text TEXT NOT NULL DEFAULT '',
      size TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS site_redirects (
      from_path TEXT PRIMARY KEY, to_path TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS site_review_links (
      token TEXT PRIMARY KEY, order_id INT NOT NULL, created_at TIMESTAMPTZ DEFAULT now(), used_at TIMESTAMPTZ)`);
    // Відгуки з форми на сайті: телефон (не публікується) — щоб знайти покупку
    await pool.query(`ALTER TABLE site_reviews ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '', ADD COLUMN IF NOT EXISTS source TEXT DEFAULT 'link'`);
    // Стартові категорії, якщо порожньо
    const c = await pool.query('SELECT COUNT(*)::int AS n FROM site_categories');
    if (!c.rows[0].n) {
      const defs = [
        ['sukni', 'sukni', 1, { name: { uk: 'Сукні', ru: 'Платья' }, h1: { uk: 'Жіночі сукні великих розмірів', ru: 'Женские платья больших размеров' }, size_pages: true }],
        ['kostyumy', 'kostyumy', 2, { name: { uk: 'Костюми', ru: 'Костюмы' }, h1: { uk: 'Жіночі костюми великих розмірів', ru: 'Женские костюмы больших размеров' }, size_pages: true }],
        ['shtany', 'shtany', 3, { name: { uk: 'Штани', ru: 'Брюки' }, h1: { uk: 'Жіночі штани великих розмірів', ru: 'Женские брюки больших размеров' }, size_pages: true }],
        ['cholovikam', 'cholovikam', 4, { name: { uk: 'Чоловікам', ru: 'Мужчинам' }, h1: { uk: 'Чоловічий одяг великих розмірів', ru: 'Мужская одежда больших размеров' }, size_pages: false }],
      ];
      for (const [id, slug, sort, data] of defs) {
        await pool.query('INSERT INTO site_categories (id, slug, sort, data) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [id, slug, sort, data]);
      }
    }
    await seedContent();
  }
  // Стартові тексти (site-content.js) — один раз: лише в порожні поля категорій, нові підбірки,
  // статті чернетками. Те, що менеджер уже заповнив або видалив, не чіпаємо і не повертаємо.
  async function seedContent() {
    const done = await pool.query(`SELECT 1 FROM app_settings WHERE key = 'site_content_seed'`);
    if (done.rows.length) return;
    const C = require('./site-content');
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // jsonb: права частина перемагає — наявні ключі категорії лишаються як є
      for (const [id, d] of Object.entries(C.categories)) await db.query('UPDATE site_categories SET data = $1::jsonb || data WHERE id = $2', [d, id]);
      for (const x of C.collections) await db.query('INSERT INTO site_collections (id, slug, data) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [x.id, x.slug, x.data]);
      for (const a of C.articles) await db.query('INSERT INTO site_articles (slug, published, data) VALUES ($1, false, $2) ON CONFLICT DO NOTHING', [a.slug, a.data]);
      await db.query(`INSERT INTO app_settings (key, value) VALUES ('site_content_seed', $1) ON CONFLICT (key) DO NOTHING`, [{ v: 1, at: new Date().toISOString() }]);
      await db.query('COMMIT');
    } catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  }
  let tablesP = null;
  const ready = () => (tablesP ||= migrate().catch((e) => { tablesP = null; console.error('[site] migrations:', e.message); throw e; }));
  setTimeout(() => ready().catch(() => {}), 5000).unref();

  // ---------- Налаштування ----------
  const SETTINGS_DEFAULTS = {
    domain: '', brand: '', phone: '', viber: '', telegram: '', instagram: '', email: '',
    returnDays: 14, apiKey: '', autoPublish: true, about: { uk: '', ru: '' },
    ftp: { host: '', user: '', pass: '', dir: '/', secure: false },
    tgToken: '', tgChat: '',
  };
  async function getSettings() {
    const r = await pool.query(`SELECT value FROM app_settings WHERE key = 'site'`);
    const s = { ...SETTINGS_DEFAULTS, ...(r.rows[0]?.value || {}) };
    s.ftp = { ...SETTINGS_DEFAULTS.ftp, ...(s.ftp || {}) };
    if (!s.apiKey) { // ключ для order.php → CRM, генеруємо один раз
      s.apiKey = crypto.randomBytes(24).toString('hex');
      await saveSettings(s);
    }
    return s;
  }
  async function saveSettings(s) {
    await pool.query(`INSERT INTO app_settings (key, value) VALUES ('site', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [s]);
  }
  const siteOrigin = (s) => (s.domain ? `https://${String(s.domain).replace(/^https?:\/\//, '').replace(/\/+$/, '')}` : '');

  // ---------- Допоміжне ----------
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  // Текст з адмінки → HTML: порожній рядок = новий абзац; [[/шлях/|текст]] лишається для генератора
  //   «## Заголовок» — підзаголовок; абзац з рядків «- …» — список
  const textToHtml = (t) => String(t || '').replace(/\r/g, '').trim().split(/\n\s*\n/).filter(Boolean).map((p) => {
    if (/^##\s+/.test(p)) return `<h2>${esc(p.replace(/^##\s+/, ''))}</h2>`;
    const lines = p.split('\n');
    if (lines.every((l) => /^\s*[-•]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${esc(l.replace(/^\s*[-•]\s+/, ''))}</li>`).join('')}</ul>`;
    return `<p>${esc(p).replace(/\n/g, '<br>')}</p>`;
  }).join('');
  const sizeNums = (label) => {
    const n = String(label).split(/[-–\/]/).map(Number).filter((x) => x >= 40 && x <= 80);
    if (n.length !== 2) return n;
    const out = []; for (let x = n[0]; x <= n[1]; x += 2) out.push(x); return out;
  };
  const cleanArticle = (a) => String(a || '').replace(/^№\s*/, '').trim();

  // Опис сторінки для Google, якщо менеджер не заповнив свій
  const autoDesc = (h1, intro) => ({
    uk: `${h1?.uk || ''}${intro?.uk ? '. ' + intro.uk : ''}. Розміри 48–62, оплата при отриманні, доставка Новою поштою.`.replace(/\.\./g, '.').slice(0, 160),
    ru: `${h1?.ru || h1?.uk || ''}${intro?.ru ? '. ' + intro.ru : ''}. Размеры 48–62, оплата при получении, доставка Новой почтой.`.replace(/\.\./g, '.').slice(0, 160),
  });

  // ---------- Каталог у форматі генератора ----------
  async function loadCatalog({ all = false } = {}) {
    await ready();
    const [cats, prods, cols, arts, revs] = await Promise.all([
      pool.query('SELECT * FROM site_categories ORDER BY sort, id'),
      pool.query(`SELECT sp.*, p.article AS crm_article, p.name AS crm_name, p.price AS crm_price
                  FROM site_products sp LEFT JOIN products p ON p.id = sp.product_id
                  ${all ? '' : 'WHERE sp.published'} ORDER BY sp.sort, sp.id DESC`),
      pool.query('SELECT * FROM site_collections ORDER BY id'),
      pool.query(`SELECT * FROM site_articles ${all ? '' : 'WHERE published'} ORDER BY pub_date DESC`),
      pool.query(`SELECT * FROM site_reviews WHERE status = 'approved' ORDER BY created_at DESC`),
    ]);
    // Часті питання категорії/підбірки: [{ q: {uk, ru}, a: {uk, ru} }]
    const faqOf = (v) => (Array.isArray(v) ? v : []).map((x) => ({
      q: { uk: String(x?.q?.uk || '').trim(), ru: String(x?.q?.ru || '').trim() },
      a: { uk: String(x?.a?.uk || '').trim(), ru: String(x?.a?.ru || '').trim() } })).filter((x) => x.q.uk && x.a.uk);

    const categories = cats.rows.map((r) => ({ id: r.id, slug: r.slug, sort: r.sort, ...r.data,
      name: r.data.name || { uk: r.id, ru: r.id }, h1: r.data.h1 || r.data.name || { uk: r.id, ru: r.id },
      seo_title: r.data.seo_title?.uk ? r.data.seo_title : (r.data.h1 || r.data.name),
      seo_desc: r.data.seo_desc?.uk ? r.data.seo_desc : autoDesc(r.data.h1 || r.data.name, r.data.intro),
      intro: r.data.intro?.uk ? r.data.intro : undefined,
      text: r.data.text_raw?.uk ? { uk: textToHtml(r.data.text_raw.uk), ru: textToHtml(r.data.text_raw.ru || r.data.text_raw.uk) } : undefined,
      faq: faqOf(r.data.faq) }));

    const products = prods.rows.map((r) => {
      const d = r.data || {};
      const sizes = (d.sizes || []).map(String).filter(Boolean);
      const colors = (d.colors || []).map((c) => ({ key: c.key, name: c.name, hex: c.hex || '#999999', photos: (c.photos || []).filter((ph) => ph && ph.w480) }));
      const stock = {};
      for (const c of colors) {
        stock[c.key] = {};
        // Наявність лише вручну: за замовчуванням усе є, крім позначених «немає»
        for (const s of sizes) stock[c.key][s] = (d.unavailable || []).includes(`${c.key}:${s}`) ? 0 : 5;
      }
      const rv = revs.rows.filter((x) => x.site_product_id === r.id)
        .map((x) => ({ name: x.name, rating: x.rating, text: x.text, size: x.size || '', verified: !!x.order_id, date: new Date(x.created_at).toISOString().slice(0, 10) }));
      return {
        id: r.id, slug: r.slug, category: r.category_id, published: r.published,
        article: cleanArticle(d.article || r.crm_article || r.id), crm_article: r.crm_article || '',
        gender: d.gender || 'female', google_category: Number(d.google_category) || 1604, badge: d.badge || '',
        name: d.name || { uk: r.crm_name || '', ru: r.crm_name || '' },
        price: Number(d.price) || Number(r.crm_price) || 0,
        old_price: Number(d.old_price) || 0,
        description: { uk: textToHtml(d.description_raw?.uk), ru: textToHtml(d.description_raw?.ru || d.description_raw?.uk) },
        specs: (d.specs || []).filter((s) => s.k?.uk && s.v?.uk),
        size_table: d.size_table?.rows?.length ? d.size_table : undefined,
        sizes, colors, stock, tags: d.tags || [],
        seo_title: d.seo_title?.uk ? d.seo_title : undefined, seo_desc: d.seo_desc?.uk ? d.seo_desc : undefined,
        video: d.video?.src ? d.video : undefined,
        model: d.model && (d.model.height || d.model.size) ? d.model : undefined,
        reviews: rv, rating: rv.length ? { avg: rv.reduce((a, x) => a + x.rating, 0) / rv.length, count: rv.length } : undefined,
      };
    });

    const collections = cols.rows.map((r) => ({ id: r.id, slug: r.slug, ...r.data,
      name: r.data.name || { uk: r.id, ru: r.id }, h1: r.data.h1 || r.data.name || { uk: r.id, ru: r.id },
      seo_title: r.data.seo_title?.uk ? r.data.seo_title : (r.data.h1 || r.data.name || { uk: r.id, ru: r.id }),
      seo_desc: r.data.seo_desc?.uk ? r.data.seo_desc : autoDesc(r.data.h1 || r.data.name, r.data.intro),
      intro: r.data.intro?.uk ? r.data.intro : undefined, filter: r.data.filter || {},
      text: r.data.text_raw?.uk ? { uk: textToHtml(r.data.text_raw.uk), ru: textToHtml(r.data.text_raw.ru || r.data.text_raw.uk) } : undefined,
      faq: faqOf(r.data.faq) }));
    const articles = arts.rows.map((r) => ({ slug: r.slug, published: r.published, date: new Date(r.pub_date).toISOString().slice(0, 10),
      updated: new Date(r.updated_at).toISOString().slice(0, 10), ...r.data,
      body: { uk: textToHtml(r.data.body_raw?.uk), ru: textToHtml(r.data.body_raw?.ru || r.data.body_raw?.uk) } }));
    return { categories, products, collections, articles };
  }

  // ---------- CORS для публічних адрес сайту ----------
  let originsCache = { ts: 0, list: [] };
  async function allowedOrigins() {
    if (Date.now() - originsCache.ts < 60e3) return originsCache.list;
    const s = await getSettings();
    const o = siteOrigin(s);
    originsCache = { ts: Date.now(), list: o ? [o, o.replace('https://', 'https://www.')] : [] };
    return originsCache.list;
  }
  async function cors(req, res, next) {
    const origin = req.get('origin');
    if (origin) {
      const list = await allowedOrigins().catch(() => []);
      if (list.includes(origin) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) {
        res.set('Access-Control-Allow-Origin', origin);
        res.set('Vary', 'Origin');
      }
    }
    if (req.method === 'OPTIONS') { res.set('Access-Control-Allow-Methods', 'GET, POST'); res.set('Access-Control-Allow-Headers', 'Content-Type'); return res.sendStatus(204); }
    next();
  }
  const npLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, message: 'Too many requests' });
  const orderLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, message: 'Too many requests' });

  // ---------- Нова пошта для оформлення на сайті (ключ НП лишається на сервері) ----------
  app.get('/api/site/np/cities', cors, npLimiter, async (req, res) => {
    try {
      const q = String(req.query.q || '').trim().slice(0, 50);
      if (q.length < 2) return res.json([]);
      const data = await npCall('Address', 'getCities', { FindByString: q, Limit: '15' });
      res.set('Cache-Control', 'public, max-age=3600');
      res.json(data.map((c) => ({ ref: c.Ref, name: c.Description, area: c.AreaDescription || '' })));
    } catch (err) { res.status(502).json({ error: 'np' }); }
  });
  app.get('/api/site/np/warehouses', cors, npLimiter, async (req, res) => {
    try {
      const cityRef = String(req.query.cityRef || '').trim();
      if (!/^[\w-]{36}$/.test(cityRef)) return res.json([]);
      const list = await getCityWarehouses(cityRef);
      res.json(searchWarehouses(list, String(req.query.q || '').slice(0, 50), 30).map((w) => ({ ref: w.ref, name: w.name })));
    } catch (err) { res.status(502).json({ error: 'np' }); }
  });

  // ---------- Замовлення з сайту (через order.php на хостингу) ----------
  app.post('/api/site/order', orderLimiter, async (req, res) => {
    const s = await getSettings().catch(() => null);
    if (!s) return res.status(503).json({ error: 'db' });
    if (!safeEqual(String(req.body.key || ''), s.apiKey)) return res.status(401).json({ error: 'Invalid key' });
    const cut = (v, n) => String(v ?? '').trim().slice(0, n);
    const name = cut(req.body.name, 255);
    const phone = normalizeUaPhone(req.body.phone);
    const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 30)
      .map((it) => ({ article: cut(it.article, 255), name: cut(it.name, 255), color: cut(it.color, 50), size: cut(it.size, 50),
        price: Math.max(0, Number(it.price) || 0), qty: Math.min(20, Math.max(1, parseInt(it.qty) || 1)) }))
      .filter((it) => it.article || it.name);
    if (!name || !/^\+380\d{9}$/.test(phone) || !items.length) return res.status(400).json({ error: 'name/phone/items' });
    const refOk = (v) => (/^[\w-]{36}$/.test(String(v || '')) ? String(v) : '');
    const cityRef = refOk(req.body.city_ref), whRef = refOk(req.body.warehouse_ref);
    const city = cut(req.body.city, 255), branch = cut(req.body.warehouse, 500);
    const notes = [req.body.quick ? 'Швидке замовлення (уточнити розмір і доставку)' : '', cut(req.body.comment, 500),
      req.body.lang === 'ru' ? 'Мова: RU' : ''].filter(Boolean).join('\n');
    const source = cut(`Сайт ${req.body.page || ''}`, 2000);

    let client;
    try { client = await pool.connect(); } catch (err) { return res.status(503).json({ error: 'db' }); }
    try {
      await client.query('BEGIN READ WRITE');
      const cust = await client.query('SELECT id FROM customers WHERE phone = $1', [phone]);
      const customerId = cust.rows.length ? cust.rows[0].id
        : (await client.query('INSERT INTO customers (full_name, phone) VALUES ($1, $2) RETURNING id', [name, phone])).rows[0].id;
      const ord = await client.query(
        `INSERT INTO orders (customer_id, full_name, status, source, comment, city, branch, city_ref, warehouse_ref, fbp, fbc, client_ip, client_ua)
         VALUES ($1,$2,'Новый',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [customerId, name, source, notes, city, branch, cityRef, whRef,
          /^fb\.\d\.\d+\.\d+$/.test(req.body.fbp || '') ? cut(req.body.fbp, 255) : '',
          /^fb\.\d\.\d+\.[\w-]+$/.test(req.body.fbc || '') ? cut(req.body.fbc, 512) : '',
          cut(req.body.ip, 64), cut(req.body.ua, 500)]);
      const orderId = ord.rows[0].id;
      for (const it of items) {
        // Артикул на сайті без «№»; постачальник — з товару CRM
        const pr = await client.query(
          `SELECT p.article, s.name AS supplier FROM products p LEFT JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.article = $1 OR p.article = $2 LIMIT 1`, [it.article, '№' + it.article]);
        const art = pr.rows[0]?.article || it.article;
        await client.query(
          `INSERT INTO order_items (order_id, article, name, supplier_name, size, color, price, quantity)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [orderId, art, it.name, pr.rows[0]?.supplier || '', it.size, it.color, it.price, it.qty]);
      }
      // Статус «Новый»: заявку з сайту менеджер спершу підтверджує дзвінком
      await client.query('COMMIT');
      res.json({ success: true, id: orderId });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[site order]', err.message);
      res.status(500).json({ error: err.message });
    } finally { client.release(); }
  });

  // ---------- Відгук з форми на сторінці товару → модерація ----------
  // Якщо вказаний телефон має замовлення «Продажа» з цим товаром — відгук прив'язується до замовлення
  // і показується як «Підтверджена покупка». Публікується лише після перевірки менеджером.
  const reviewLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, message: 'Too many requests' });
  app.options('/api/site/review-public', cors);
  app.post('/api/site/review-public', cors, reviewLimiter, async (req, res) => {
    try {
      await ready();
      const b = req.body || {};
      if (b.website) return res.json({ success: true }); // бот заповнив приховане поле
      const rating = parseInt(b.rating);
      const name = String(b.name || '').trim().slice(0, 60);
      const text = String(b.text || '').trim().slice(0, 1500);
      const spId = parseInt(b.product);
      if (!(rating >= 1 && rating <= 5) || !name || text.length < 3 || !spId) return res.status(400).json({ error: 'rating/name/text' });
      const sp = await pool.query('SELECT id, product_id, data FROM site_products WHERE id = $1 AND published', [spId]);
      if (!sp.rows.length) return res.status(404).json({ error: 'product' });
      const size = (sp.rows[0].data.sizes || []).includes(String(b.size)) ? String(b.size) : '';
      const phoneN = normalizeUaPhone(b.phone || '');
      const phone = /^\+380\d{9}$/.test(phoneN) ? phoneN : '';
      let orderId = null;
      if (phone && sp.rows[0].product_id) {
        const o = await pool.query(`SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id
          JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.article = oi.article
          WHERE c.phone = $1 AND p.id = $2 AND o.status = 'Продажа' ORDER BY o.id DESC LIMIT 1`, [phone, sp.rows[0].product_id]);
        orderId = o.rows[0]?.id || null;
      }
      await pool.query(`INSERT INTO site_reviews (site_product_id, order_id, name, rating, text, size, phone, source) VALUES ($1,$2,$3,$4,$5,$6,$7,'site')`,
        [spId, orderId, name, rating, text, size, phone]);
      res.json({ success: true });
    } catch (err) { console.error('[site review]', err.message); res.status(500).json({ error: 'db' }); }
  });

  // ---------- Відгуки: посилання для покупця → форма → модерація ----------
  app.get('/v/review/:token', async (req, res) => {
    try {
      const t = await pool.query(`SELECT l.*, o.full_name FROM site_review_links l JOIN orders o ON o.id = l.order_id WHERE l.token = $1`, [req.params.token]);
      if (!t.rows.length) return res.status(404).send('Посилання недійсне');
      const s = await getSettings();
      const items = (await pool.query(
        `SELECT DISTINCT sp.id, sp.data->'name'->>'uk' AS name, oi.size FROM order_items oi
         JOIN products p ON p.article = oi.article JOIN site_products sp ON sp.product_id = p.id
         WHERE oi.order_id = $1`, [t.rows[0].order_id])).rows;
      const done = !!t.rows[0].used_at;
      res.set('Cache-Control', 'no-store');
      res.send(`<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Відгук — ${esc(s.brand)}</title>
<style>body{font:17px/1.55 system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px 18px;color:#2b2d2f}h1{font-size:26px;font-weight:500}label{display:block;margin:16px 0 6px;color:#676b6f;font-size:15px}input,textarea,select{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #c9cdcc}.st{display:flex;gap:6px;flex-direction:row-reverse;justify-content:flex-end}.st input{display:none}.st label{font-size:38px;margin:0;color:#ddd;cursor:pointer}.st input:checked~label,.st label:hover,.st label:hover~label{color:#c08a1e}button{margin-top:20px;width:100%;padding:15px;background:#1b1c1d;color:#fff;border:0;font:inherit;cursor:pointer}.ok{padding:20px;background:#eef0ef}</style></head><body>
<h1>${esc(s.brand || 'Магазин')}: ваш відгук</h1>
${done ? '<p class="ok">Дякуємо! Ви вже залишили відгук за цим замовленням.</p>' : !items.length ? '<p class="ok">Товарів з цього замовлення немає на сайті.</p>' : `
<p>Як вам покупка? Відгук з’явиться на сайті після перевірки. Він допоможе іншим покупцям обрати розмір.</p>
<form method="post" action="/api/site/review/${esc(req.params.token)}">
${items.length > 1 ? `<label>Товар</label><select name="sp">${items.map((i) => `<option value="${i.id}">${esc(i.name)} ${esc(i.size)}</option>`).join('')}</select>` : `<input type="hidden" name="sp" value="${items[0].id}"><p><strong>${esc(items[0].name)}</strong> ${esc(items[0].size)}</p>`}
<label>Оцінка</label><div class="st">${[5, 4, 3, 2, 1].map((n) => `<input type="radio" name="rating" id="r${n}" value="${n}" required><label for="r${n}">★</label>`).join('')}</div>
<label for="nm">Ваше ім’я</label><input id="nm" name="name" maxlength="60" required value="${esc(String(t.rows[0].full_name || '').split(' ')[0])}">
<label for="tx">Відгук</label><textarea id="tx" name="text" rows="5" maxlength="1500" required placeholder="Чи підійшов розмір, яка тканина, як сидить"></textarea>
<button type="submit">Надіслати відгук</button></form>`}</body></html>`);
    } catch (err) { res.status(500).send('Помилка'); }
  });
  app.post('/api/site/review/:token', express.urlencoded({ extended: false }), async (req, res) => {
    try {
      const t = await pool.query('SELECT * FROM site_review_links WHERE token = $1 AND used_at IS NULL', [req.params.token]);
      if (!t.rows.length) return res.redirect(`/v/review/${encodeURIComponent(req.params.token)}`);
      const rating = parseInt(req.body.rating);
      const text = String(req.body.text || '').trim().slice(0, 1500);
      const name = String(req.body.name || '').trim().slice(0, 60);
      const spId = parseInt(req.body.sp);
      if (!(rating >= 1 && rating <= 5) || !text || !name || !spId) return res.redirect(`/v/review/${encodeURIComponent(req.params.token)}`);
      // розмір із замовлення
      const sz = await pool.query(`SELECT oi.size FROM order_items oi JOIN products p ON p.article = oi.article JOIN site_products sp ON sp.product_id = p.id
                                   WHERE oi.order_id = $1 AND sp.id = $2 LIMIT 1`, [t.rows[0].order_id, spId]);
      if (!sz.rows.length) return res.redirect(`/v/review/${encodeURIComponent(req.params.token)}`);
      await pool.query(`INSERT INTO site_reviews (site_product_id, order_id, name, rating, text, size) VALUES ($1,$2,$3,$4,$5,$6)`,
        [spId, t.rows[0].order_id, name, rating, text, sz.rows[0].size || '']);
      await pool.query('UPDATE site_review_links SET used_at = now() WHERE token = $1', [req.params.token]);
      res.redirect(`/v/review/${encodeURIComponent(req.params.token)}`);
    } catch (err) { res.status(500).send('Помилка'); }
  });

  // ===================== АДМІНКА =====================
  const ADMIN_DIR = path.join(__dirname, 'site-admin');
  app.get('/site', checkAuth, (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(ADMIN_DIR, 'index.html')); });

  const ok = (fn) => async (req, res) => {
    try { await ready(); res.json(await fn(req, res)); } catch (err) { console.error('[site admin]', err.message); res.status(err.status || 500).json({ error: err.message }); }
  };
  const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
  const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  app.get('/api/site/admin/state', checkAuth, ok(async () => {
    const s = await getSettings();
    const cat = await loadCatalog({ all: true });
    const pending = await pool.query(`SELECT r.*, sp.data->'name'->>'uk' AS product FROM site_reviews r LEFT JOIN site_products sp ON sp.id = r.site_product_id ORDER BY r.created_at DESC LIMIT 200`);
    const raw = await pool.query('SELECT id, product_id, slug, category_id, published, sort, data FROM site_products ORDER BY sort, id DESC');
    const rawCats = await pool.query('SELECT * FROM site_categories ORDER BY sort, id');
    const rawCols = await pool.query('SELECT * FROM site_collections ORDER BY id');
    const rawArts = await pool.query('SELECT slug, published, pub_date, data FROM site_articles ORDER BY pub_date DESC');
    const deploy = (await pool.query(`SELECT value FROM app_settings WHERE key = 'site_deploy'`)).rows[0]?.value || {};
    return {
      settings: { ...s, ftp: { ...s.ftp, pass: s.ftp.pass ? '••••••' : '' } },
      products: raw.rows, categories: rawCats.rows, collections: rawCols.rows, articles: rawArts.rows,
      reviews: pending.rows, deploy: { at: deploy.at, stats: deploy.stats, error: deploy.error },
      readiness: cat.products.map((p) => ({ id: p.id, ok: !!(p.colors.length && p.sizes.length && p.colors.every((c) => c.photos.length)) })),
    };
  }));

  app.put('/api/site/admin/settings', checkAuth, ok(async (req) => {
    const cur = await getSettings();
    const b = req.body || {};
    const next = { ...cur };
    for (const k of ['domain', 'brand', 'phone', 'viber', 'telegram', 'instagram', 'email', 'tgToken', 'tgChat']) if (b[k] !== undefined) next[k] = String(b[k]).trim();
    if (b.returnDays !== undefined) next.returnDays = Math.max(14, parseInt(b.returnDays) || 14);
    if (b.autoPublish !== undefined) next.autoPublish = !!b.autoPublish;
    if (b.about) next.about = { uk: String(b.about.uk || '').slice(0, 6000), ru: String(b.about.ru || '').slice(0, 6000) };
    if (b.ftp) {
      next.ftp = { ...cur.ftp, host: String(b.ftp.host ?? cur.ftp.host).trim(), user: String(b.ftp.user ?? cur.ftp.user).trim(),
        dir: String(b.ftp.dir ?? cur.ftp.dir).trim() || '/', secure: !!b.ftp.secure };
      if (b.ftp.pass && b.ftp.pass !== '••••••') next.ftp.pass = String(b.ftp.pass);
    }
    next.domain = next.domain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
    await saveSettings(next);
    originsCache.ts = 0;
    return { success: true };
  }));

  // Пошук товару CRM, щоб додати його на сайт (з кольорами й розмірами зі складу)
  app.get('/api/site/admin/crm-products', checkAuth, ok(async (req) => {
    const q = `%${String(req.query.q || '').trim()}%`;
    const r = await pool.query(`SELECT p.id, p.article, p.name, p.price,
        (SELECT json_agg(json_build_object('color', s.color, 'size', s.size, 'qty', s.quantity)) FROM stock s WHERE s.product_id = p.id) AS stock,
        (SELECT sp.id FROM site_products sp WHERE sp.product_id = p.id LIMIT 1) AS site_id
      FROM products p WHERE p.article ILIKE $1 OR p.name ILIKE $1 ORDER BY p.id DESC LIMIT 30`, [q]);
    return r.rows;
  }));

  function cleanProductData(b) {
    const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);
    const lang2 = (o, n = 300) => ({ uk: str(o?.uk, n), ru: str(o?.ru, n) });
    const colors = (Array.isArray(b.colors) ? b.colors : []).slice(0, 20).map((c) => {
      const key = str(c.key, 40);
      if (!SLUG.test(key)) throw bad(`Колір «${c.name?.uk || key}»: ключ лише латиницею через дефіс`);
      return { key, name: lang2(c.name, 60), hex: /^#[0-9a-f]{6}$/i.test(c.hex) ? c.hex : '#999999',
        photos: (Array.isArray(c.photos) ? c.photos : []).filter((ph) => ph && /^\/img\/p\//.test(ph.w480 || '')).slice(0, 12) };
    });
    if (new Set(colors.map((c) => c.key)).size !== colors.length) throw bad('Кольори повторюються');
    return {
      article: str(b.article, 50), gender: b.gender === 'male' ? 'male' : 'female',
      google_category: parseInt(b.google_category) || 1604, badge: ['new', 'hit', ''].includes(b.badge) ? b.badge : '',
      price: Math.max(0, Number(b.price) || 0), old_price: Math.max(0, Number(b.old_price) || 0),
      name: lang2(b.name, 150), description_raw: lang2(b.description_raw, 6000),
      specs: (Array.isArray(b.specs) ? b.specs : []).slice(0, 20).map((s) => ({ k: lang2(s.k, 60), v: lang2(s.v, 200) })).filter((s) => s.k.uk),
      sizes: (Array.isArray(b.sizes) ? b.sizes : []).map((x) => str(x, 20)).filter(Boolean).slice(0, 15),
      size_table: { rows: (Array.isArray(b.size_table?.rows) ? b.size_table.rows : []).slice(0, 15)
        .map((r) => ({ label: lang2(r.label, 60), values: (Array.isArray(r.values) ? r.values : []).map((v) => str(v, 20)) })).filter((r) => r.label.uk),
        note: lang2(b.size_table?.note, 300) },
      colors, tags: (Array.isArray(b.tags) ? b.tags : []).map((t) => str(t, 30)).filter((t) => SLUG.test(t)).slice(0, 20),
      unavailable: (Array.isArray(b.unavailable) ? b.unavailable : []).map((x) => str(x, 80)).slice(0, 300),
      seo_title: lang2(b.seo_title, 120), seo_desc: lang2(b.seo_desc, 200),
      video: b.video && /^\/img\/v\/[a-z0-9-]+\/[a-f0-9]+\.(mp4|webm)$/.test(b.video.src || '')
        ? { src: b.video.src, date: /^\d{4}-\d{2}-\d{2}$/.test(b.video.date || '') ? b.video.date : new Date().toISOString().slice(0, 10) } : null,
      model: (() => { // параметри моделі на фото
        const h = parseInt(b.model?.height) || 0, sz = str(b.model?.size, 20);
        return { height: h >= 140 && h <= 200 ? h : 0, size: (Array.isArray(b.sizes) ? b.sizes.map(String) : []).includes(sz) ? sz : '', note: lang2(b.model?.note, 120) };
      })(),
    };
  }

  app.post('/api/site/admin/products', checkAuth, ok(async (req) => {
    const b = req.body || {};
    if (!SLUG.test(b.slug || '')) throw bad('Адреса сторінки (slug): лише латиниця, цифри й дефіс');
    const data = cleanProductData(b.data || {});
    const r = await pool.query(`INSERT INTO site_products (product_id, slug, category_id, published, sort, data) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [parseInt(b.product_id) || null, b.slug, String(b.category_id || ''), !!b.published, parseInt(b.sort) || 0, data])
      .catch((e) => { throw /unique/i.test(e.message) ? bad('Така адреса сторінки вже є') : e; });
    return { id: r.rows[0].id };
  }));
  app.put('/api/site/admin/products/:id(\\d+)', checkAuth, ok(async (req) => {
    const b = req.body || {};
    if (!SLUG.test(b.slug || '')) throw bad('Адреса сторінки (slug): лише латиниця, цифри й дефіс');
    const data = cleanProductData(b.data || {});
    if (b.published) {
      const miss = [];
      if (!data.name.uk) miss.push('назва');
      if (!data.price) miss.push('ціна');
      if (!data.sizes.length) miss.push('розміри');
      if (!data.colors.length) miss.push('кольори');
      if (data.colors.some((c) => !c.photos.length)) miss.push('фото для кожного кольору');
      if (!b.category_id) miss.push('категорія');
      if (miss.length) throw bad('Щоб опублікувати, заповніть: ' + miss.join(', '));
    }
    const before = (await pool.query('SELECT slug, published FROM site_products WHERE id = $1', [req.params.id])).rows[0];
    await pool.query(`UPDATE site_products SET product_id=$1, slug=$2, category_id=$3, published=$4, sort=$5, data=$6, updated_at=now() WHERE id=$7`,
      [parseInt(b.product_id) || null, b.slug, String(b.category_id || ''), !!b.published, parseInt(b.sort) || 0, data, req.params.id])
      .catch((e) => { throw /unique/i.test(e.message) ? bad('Така адреса сторінки вже є') : e; });
    // Змінили адресу опублікованого товару — стара веде на нову (UA і RU)
    if (before && before.published && before.slug !== b.slug) await addRedirects(before.slug, b.slug);
    return { success: true };
  }));
  app.delete('/api/site/admin/products/:id(\\d+)', checkAuth, ok(async (req) => {
    // Видалений товар веде в його категорію
    const r = (await pool.query(`SELECT sp.slug, sp.published, c.slug AS cat FROM site_products sp
      LEFT JOIN site_categories c ON c.id = sp.category_id WHERE sp.id = $1`, [req.params.id])).rows[0];
    if (r && r.published) await addRedirects(r.slug, r.cat || 'katalog');
    await pool.query('DELETE FROM site_products WHERE id = $1', [req.params.id]);
    return { success: true };
  }));
  async function addRedirects(fromSlug, toSlug) {
    for (const pre of ['', '/ru']) {
      await pool.query(`INSERT INTO site_redirects (from_path, to_path) VALUES ($1, $2)
        ON CONFLICT (from_path) DO UPDATE SET to_path = $2, created_at = now()`, [`${pre}/${fromSlug}/`, `${pre}/${toSlug}/`]);
    }
    await pool.query('DELETE FROM site_redirects WHERE from_path = ANY($1)', [[`/${toSlug}/`, `/ru/${toSlug}/`]]);
  }

  // Категорії / підбірки / статті — однаковий простий CRUD
  app.put('/api/site/admin/categories/:id', checkAuth, ok(async (req) => {
    const b = req.body || {};
    if (!SLUG.test(req.params.id) || !SLUG.test(b.slug || '')) throw bad('id і адреса — латиницею через дефіс');
    await pool.query(`INSERT INTO site_categories (id, slug, sort, data) VALUES ($1,$2,$3,$4)
                      ON CONFLICT (id) DO UPDATE SET slug=$2, sort=$3, data=$4`, [req.params.id, b.slug, parseInt(b.sort) || 0, b.data || {}])
      .catch((e) => { throw /unique/i.test(e.message) ? bad('Така адреса вже є') : e; });
    return { success: true };
  }));
  app.delete('/api/site/admin/categories/:id', checkAuth, ok(async (req) => {
    const used = await pool.query('SELECT COUNT(*)::int AS n FROM site_products WHERE category_id = $1', [req.params.id]);
    if (used.rows[0].n) throw bad(`У категорії ${used.rows[0].n} товарів — спершу перенесіть їх`);
    await pool.query('DELETE FROM site_categories WHERE id = $1', [req.params.id]);
    return { success: true };
  }));
  app.put('/api/site/admin/collections/:id', checkAuth, ok(async (req) => {
    const b = req.body || {};
    if (!SLUG.test(req.params.id) || !SLUG.test(b.slug || '')) throw bad('id і адреса — латиницею через дефіс');
    await pool.query(`INSERT INTO site_collections (id, slug, data) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET slug=$2, data=$3`,
      [req.params.id, b.slug, b.data || {}]).catch((e) => { throw /unique/i.test(e.message) ? bad('Така адреса вже є') : e; });
    return { success: true };
  }));
  app.delete('/api/site/admin/collections/:id', checkAuth, ok(async (req) => {
    await pool.query('DELETE FROM site_collections WHERE id = $1', [req.params.id]);
    return { success: true };
  }));
  app.put('/api/site/admin/articles/:slug', checkAuth, ok(async (req) => {
    const b = req.body || {};
    if (!SLUG.test(req.params.slug)) throw bad('Адреса статті — латиницею через дефіс');
    await pool.query(`INSERT INTO site_articles (slug, published, pub_date, data, updated_at) VALUES ($1,$2,$3,$4,now())
                      ON CONFLICT (slug) DO UPDATE SET published=$2, pub_date=$3, data=$4, updated_at=now()`,
      [req.params.slug, !!b.published, b.pub_date || new Date().toISOString().slice(0, 10), b.data || {}]);
    return { success: true };
  }));
  app.delete('/api/site/admin/articles/:slug', checkAuth, ok(async (req) => {
    await pool.query('DELETE FROM site_articles WHERE slug = $1', [req.params.slug]);
    return { success: true };
  }));

  // Відгуки: модерація і посилання для покупця
  app.post('/api/site/admin/reviews/:id(\\d+)', checkAuth, ok(async (req) => {
    const st = req.body.status;
    if (st === 'delete') await pool.query('DELETE FROM site_reviews WHERE id = $1', [req.params.id]);
    else if (['approved', 'rejected', 'pending'].includes(st)) await pool.query('UPDATE site_reviews SET status = $1 WHERE id = $2', [st, req.params.id]);
    else throw bad('status');
    return { success: true };
  }));
  // Замовлення зі статусом «Продажа» за 60 днів, що містять товари сайту, — кому можна надіслати посилання
  app.get('/api/site/admin/review-candidates', checkAuth, ok(async () => {
    const r = await pool.query(`
      SELECT o.id, o.full_name, c.phone, o.created_at,
        string_agg(DISTINCT oi.article, ', ') AS articles,
        (SELECT token FROM site_review_links l WHERE l.order_id = o.id LIMIT 1) AS token,
        (SELECT used_at FROM site_review_links l WHERE l.order_id = o.id LIMIT 1) AS used_at
      FROM orders o JOIN customers c ON c.id = o.customer_id JOIN order_items oi ON oi.order_id = o.id
      JOIN products p ON p.article = oi.article JOIN site_products sp ON sp.product_id = p.id
      WHERE o.status = 'Продажа' AND o.created_at > now() - interval '60 days'
      GROUP BY o.id, o.full_name, c.phone, o.created_at ORDER BY o.id DESC LIMIT 100`);
    return r.rows;
  }));
  app.post('/api/site/admin/review-link/:orderId(\\d+)', checkAuth, ok(async (req) => {
    const ex = await pool.query('SELECT token FROM site_review_links WHERE order_id = $1', [req.params.orderId]);
    const token = ex.rows[0]?.token || crypto.randomBytes(12).toString('base64url');
    if (!ex.rows.length) await pool.query('INSERT INTO site_review_links (token, order_id) VALUES ($1, $2)', [token, req.params.orderId]);
    return { url: `${req.protocol}://${req.get('host')}/v/review/${token}` };
  }));

  // ---------- Фото: стискаємо тут і одразу кладемо на хостинг ----------
  function ftpClient() {
    const { Client } = require('basic-ftp');
    return new Client(30000);
  }
  async function ftpConnect(s) {
    if (!s.ftp.host || !s.ftp.user || !s.ftp.pass) throw bad('Заповніть FTP у налаштуваннях сайту');
    const c = ftpClient();
    await c.access({ host: s.ftp.host, user: s.ftp.user, password: s.ftp.pass, secure: !!s.ftp.secure });
    return c;
  }
  const remote = (s, rel) => path.posix.join(s.ftp.dir || '/', rel);

  // Відео товару: mp4/webm як є (без перекодування), до 80 МБ — одразу на хостинг
  app.post('/api/site/admin/video', checkAuth, express.raw({ type: () => true, limit: '80mb' }), ok(async (req) => {
    const slug = String(req.query.slug || '');
    if (!SLUG.test(slug)) throw bad('Спершу збережіть товар з адресою сторінки');
    const buf = req.body;
    if (!buf || buf.length < 1000) throw bad('Порожній файл');
    const isMp4 = buf.slice(4, 8).toString('latin1') === 'ftyp';
    const isWebm = buf.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    if (!isMp4 && !isWebm) throw bad('Потрібне відео MP4 або WebM (MOV з iPhone спершу збережіть як MP4)');
    const id = crypto.createHash('md5').update(buf).digest('hex').slice(0, 10);
    const rel = `img/v/${slug}/${id}.${isMp4 ? 'mp4' : 'webm'}`;
    const s = await getSettings();
    const c = await ftpConnect(s);
    try {
      const { Readable } = require('stream');
      await c.ensureDir(remote(s, `img/v/${slug}`));
      await c.uploadFrom(Readable.from(buf), remote(s, rel));
    } finally { c.close(); }
    return { src: `/${rel}`, date: new Date().toISOString().slice(0, 10), mb: Math.round(buf.length / 1048576 * 10) / 10 };
  }));

  app.post('/api/site/admin/photo', checkAuth, express.raw({ type: () => true, limit: '25mb' }), ok(async (req) => {
    const slug = String(req.query.slug || ''), color = String(req.query.color || '');
    if (!SLUG.test(slug) || !SLUG.test(color)) throw bad('Спершу збережіть товар з адресою сторінки і ключем кольору');
    if (!req.body || !req.body.length) throw bad('Порожній файл');
    const sharp = require('sharp');
    const img = sharp(req.body, { failOn: 'error' }).rotate();
    const meta = await img.metadata();
    if (!meta.width || meta.width < 500) throw bad('Фото замале — потрібно щонайменше 500 px завширшки');
    const id = crypto.createHash('md5').update(req.body).digest('hex').slice(0, 10);
    const base = `img/p/${slug}/${color}-${id}`;
    const files = [
      [`${base}-480.webp`, await sharp(req.body).rotate().resize({ width: 480 }).webp({ quality: 78 }).toBuffer()],
      [`${base}-960.webp`, await sharp(req.body).rotate().resize({ width: 960, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer()],
      [`${base}-1200.jpg`, await sharp(req.body).rotate().resize({ width: 1200, withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true }).toBuffer()],
    ];
    const s = await getSettings();
    const c = await ftpConnect(s);
    try {
      const { Readable } = require('stream');
      await c.ensureDir(remote(s, `img/p/${slug}`));
      for (const [rel, buf] of files) await c.uploadFrom(Readable.from(buf), remote(s, rel));
    } finally { c.close(); }
    return { w480: `/${files[0][0]}`, w960: `/${files[1][0]}`, jpg: `/${files[2][0]}` };
  }));

  // Мініатюри для адмінки — з хостингу через FTP (працює й до підключення домену)
  const thumbCache = new Map();
  app.get('/api/site/admin/img', checkAuth, async (req, res) => {
    const p = String(req.query.p || '');
    if (!/^\/img\/p\/[a-z0-9-]+\/[a-z0-9-]+-480\.webp$/.test(p)) return res.sendStatus(400);
    try {
      let buf = thumbCache.get(p);
      if (!buf) {
        const s = await getSettings();
        const c = await ftpConnect(s);
        try {
          const { Writable } = require('stream');
          const chunks = [];
          await c.downloadTo(new Writable({ write(ch, enc, cb) { chunks.push(ch); cb(); } }), remote(s, p.slice(1)));
          buf = Buffer.concat(chunks);
        } finally { c.close(); }
        if (thumbCache.size > 500) thumbCache.clear();
        thumbCache.set(p, buf);
      }
      res.set('Content-Type', 'image/webp').set('Cache-Control', 'private, max-age=86400').send(buf);
    } catch (e) { res.sendStatus(404); }
  });

  // ---------- Публікація: збираємо сайт і заливаємо змінені файли ----------
  let publishing = null;
  async function publish({ reason = 'manual' } = {}) {
    if (publishing) return publishing;
    publishing = (async () => {
      const t0 = Date.now();
      const s = await getSettings();
      const need = [['domain', 'домен'], ['brand', 'назва магазину'], ['phone', 'телефон']].filter(([k]) => !s[k]).map((x) => x[1]);
      if (need.length) throw bad('Заповніть у налаштуваннях сайту: ' + need.join(', '));
      const { buildSite } = require('./site-builder/src/build');
      const cat = await loadCatalog();
      const outDir = path.join(os.tmpdir(), 'site-build');
      const host = `https://${s.domain}`;
      const cfg = {
        siteUrl: host,
        ...(s.brand ? { brand: s.brand } : {}),
        ...(s.phone ? { phone: s.phone, phoneHref: '+' + s.phone.replace(/\D/g, '') } : {}),
        viber: s.viber ? (/^viber:/.test(s.viber) ? s.viber : `viber://chat?number=%2B${s.viber.replace(/\D/g, '')}`) : '',
        telegram: s.telegram ? (/^https?:/.test(s.telegram) ? s.telegram : `https://t.me/${s.telegram.replace(/^@/, '')}`) : '',
        instagram: s.instagram ? (/^https?:/.test(s.instagram) ? s.instagram : `https://instagram.com/${s.instagram.replace(/^@/, '')}`) : '',
        email: s.email || '',
        // Свій текст «Про магазин» (інакше на сайті — стандартний)
        ...(s.about?.uk ? { aboutHtml: { uk: textToHtml(s.about.uk), ru: textToHtml(s.about.ru || s.about.uk) } } : {}),
        returnDays: s.returnDays || 14,
        crmUrl: process.env.PUBLIC_URL || 'https://crm.viollini.store',
      };
      const stats = await buildSite({ catalog: { categories: cat.categories, products: cat.products, collections: cat.collections },
        articles: cat.articles, cfg, outDir, localImages: false });
      // Захист: порожній каталог не заливаємо — інакше випадково знімемо з сайту всі товари
      if (!stats.products) throw bad('Немає жодного готового товару (опублікований, з фото, розмірами й категорією) — сайт не оновлено');
      // config.php для order.php — ключ CRM і резервний Telegram (не публічний: PHP його виконує, а не віддає)
      fs.writeFileSync(path.join(outDir, 'config.php'), `<?php\n$CRM_URL = ${JSON.stringify(cfg.crmUrl + '/api/site/order')};\n$CRM_KEY = ${JSON.stringify(s.apiKey)};\n$TG_TOKEN = ${JSON.stringify(s.tgToken || '')};\n$TG_CHAT = ${JSON.stringify(s.tgChat || '')};\n`);

      // Переадресації 301: сторінка була на сайті, а тепер зникла (товар знято, адресу змінено,
      // підбірка спорожніла) — ведемо на найближчу живу сторінку, щоб не втратити позиції в Google
      const listFiles = (dir, rel = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const r = rel ? `${rel}/${e.name}` : e.name;
        return e.isDirectory() ? (r === 'img' ? [] : listFiles(path.join(dir, e.name), r)) : [r];
      });
      const pagesIn = (list) => new Set(list.filter((f) => /(^|\/)index\.html$/.test(f)).map((f) => '/' + f.replace(/index\.html$/, '')));
      const prevDeploy = (await pool.query(`SELECT value FROM app_settings WHERE key = 'site_deploy'`)).rows[0]?.value || {};
      const live = pagesIn(listFiles(outDir));
      const wasLive = pagesIn(Object.keys(prevDeploy.files || {}));
      await pool.query('DELETE FROM site_redirects WHERE from_path = ANY($1)', [[...live]]); // сторінка повернулась
      const known = new Map((await pool.query('SELECT from_path, to_path FROM site_redirects')).rows.map((r) => [r.from_path, r.to_path]));
      const allProds = (await pool.query('SELECT sp.slug, c.slug AS cat FROM site_products sp LEFT JOIN site_categories c ON c.id = sp.category_id')).rows;
      const allCols = (await pool.query('SELECT col.slug, c.slug AS cat FROM site_collections col LEFT JOIN site_categories c ON c.id = col.data->>\'parent\'')).rows;
      for (const p of wasLive) {
        if (live.has(p) || known.has(p) || /^\/(ru\/)?(oformlennya|poshuk)\/$/.test(p)) continue;
        const ru = p.startsWith('/ru/') ? '/ru' : '';
        const slug = p.slice(ru.length + 1, -1);
        let to;
        if (slug.includes('/')) to = `${ru}/${slug.split('/')[0]}/`; // стаття → список статей
        else {
          const prod = allProds.find((x) => x.slug === slug), col = allCols.find((x) => x.slug === slug);
          const size = slug.match(/^(.+)-\d{2}-rozmiru$/);
          to = prod?.cat ? `${ru}/${prod.cat}/` : col?.cat ? `${ru}/${col.cat}/` : size ? `${ru}/${size[1]}/` : `${ru}/katalog/`;
        }
        known.set(p, to);
        await pool.query('INSERT INTO site_redirects (from_path, to_path) VALUES ($1, $2) ON CONFLICT (from_path) DO NOTHING', [p, to]);
      }
      // Ланцюжки A→B→C згортаємо в A→C; якщо ціль теж зникла — у каталог
      const resolveTo = (to) => {
        for (let i = 0; i < 5 && !live.has(to) && known.has(to); i++) to = known.get(to);
        return live.has(to) ? to : (to.startsWith('/ru/') ? '/ru/katalog/' : '/katalog/');
      };
      const { applyRedirects } = require('./site-builder/src/build');
      stats.redirects = applyRedirects(outDir, [...known].filter(([from]) => !live.has(from)).map(([from, to]) => ({ from, to: resolveTo(to) })));

      // Список файлів і хеші; на хостинг лише змінені
      const files = {};
      (function walk(dir, rel) {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) { if (r !== 'img') walk(path.join(dir, e.name), r); }
          else files[r] = crypto.createHash('md5').update(fs.readFileSync(path.join(dir, e.name))).digest('hex');
        }
      })(outDir, '');
      const prev = (await pool.query(`SELECT value FROM app_settings WHERE key = 'site_deploy'`)).rows[0]?.value || {};
      const old = prev.files || {};
      const changed = Object.keys(files).filter((f) => old[f] !== files[f]);
      const removed = Object.keys(old).filter((f) => !files[f]);
      const c = await ftpConnect(s);
      const { Readable } = require('stream');
      try {
        const dirs = [...new Set(changed.map((f) => path.posix.dirname(f)))].sort();
        for (const d of dirs) { await c.ensureDir(remote(s, d)); }
        for (const f of changed) await c.uploadFrom(Readable.from(fs.readFileSync(path.join(outDir, f))), remote(s, f));
        for (const f of removed) await c.remove(remote(s, f)).catch(() => {});
      } finally { c.close(); }
      const result = { ...stats, uploaded: changed.length, removed: removed.length, seconds: Math.round((Date.now() - t0) / 1000), reason };
      await pool.query(`INSERT INTO app_settings (key, value) VALUES ('site_deploy', $1) ON CONFLICT (key) DO UPDATE SET value = $1`,
        [{ files, at: new Date().toISOString(), stats: result, catalogHash: catalogHash(cat) }]);
      return result;
    })();
    try { return await publishing; }
    catch (e) {
      await pool.query(`UPDATE app_settings SET value = value || $1::jsonb WHERE key = 'site_deploy'`, [JSON.stringify({ error: e.message, errorAt: new Date().toISOString() })]).catch(() => {});
      throw e;
    } finally { publishing = null; }
  }
  const catalogHash = (cat) => crypto.createHash('md5').update(JSON.stringify(cat)).digest('hex');

  app.post('/api/site/admin/publish', checkAuth, ok(async () => publish({ reason: 'manual' })));
  app.post('/api/site/admin/ftp-test', checkAuth, ok(async () => {
    const s = await getSettings();
    const c = await ftpConnect(s);
    try { const list = await c.list(s.ftp.dir || '/'); return { success: true, files: list.length }; } finally { c.close(); }
  }));

  // Автооновлення: раз на годину, якщо змінились товари/залишки/відгуки
  setInterval(async () => {
    try {
      const s = await getSettings();
      if (!s.autoPublish || !s.domain || !s.ftp.host) return;
      const cat = await loadCatalog();
      const prev = (await pool.query(`SELECT value FROM app_settings WHERE key = 'site_deploy'`)).rows[0]?.value || {};
      if (prev.catalogHash && prev.catalogHash === catalogHash(cat)) return;
      const r = await publish({ reason: 'auto' });
      console.log('[site] автопублікація:', r.uploaded, 'файлів');
    } catch (e) { console.error('[site] автопублікація:', e.message); }
  }, 60 * 60 * 1000).unref();

  return { loadCatalog, publish };
};
