// Фото товарів → WebP 480/960 для сайту + JPEG 1200 для Google Merchant і соцмереж.
// Повторна збірка не перетискає фото, якщо файл уже є і новіший за оригінал.
const fs = require('fs');
const path = require('path');
// sharp потрібен лише для локальних фото (у CRM фото вже готові на хостингу)
let sharp; const getSharp = () => (sharp = sharp || require('sharp'));

const WIDTHS = [480, 960];
const FEED_W = 1200;

function photoBase(p, color, i) {
  return `/img/p/${p.slug}/${color.key}-${i + 1}`;
}

function photoUrls(p, color, i) {
  const ph = color.photos[i];
  if (ph && typeof ph === 'object') return ph; // уже готові адреси з CRM: { w480, w960, jpg }
  const b = photoBase(p, color, i);
  return {
    w480: `${b}-480.webp`,
    w960: `${b}-960.webp`,
    jpg: `${b}-${FEED_W}.jpg`,
  };
}

async function fresh(out, srcStat) {
  try { return fs.statSync(out).mtimeMs >= srcStat.mtimeMs; } catch { return false; }
}

async function processImages(catalog, outDir) {
  let made = 0, skipped = 0;
  const jobs = [];
  for (const p of catalog.products) {
    for (const c of p.colors) {
      c.photos.forEach((src, i) => { if (typeof src === 'string') jobs.push({ p, c, src, i }); });
    }
  }
  // по 4 одночасно — sharp і так використовує всі ядра
  for (let k = 0; k < jobs.length; k += 4) {
    await Promise.all(jobs.slice(k, k + 4).map(async ({ p, c, src, i }) => {
      if (!fs.existsSync(src)) { console.warn('  нема фото:', src); return; }
      const st = fs.statSync(src);
      const u = photoUrls(p, c, i);
      const outs = [
        [u.w480, (s) => s.resize({ width: 480 }).webp({ quality: 78 })],
        [u.w960, (s) => s.resize({ width: 960 }).webp({ quality: 80 })],
        [u.jpg, (s) => s.resize({ width: FEED_W, withoutEnlargement: true }).jpeg({ quality: 84, mozjpeg: true })],
      ];
      for (const [rel, fn] of outs) {
        const out = path.join(outDir, rel);
        if (await fresh(out, st)) { skipped++; continue; }
        fs.mkdirSync(path.dirname(out), { recursive: true });
        await fn(getSharp()(src).rotate()).toFile(out);
        made++;
      }
    }));
  }
  return { made, skipped };
}

module.exports = { processImages, photoUrls, WIDTHS };
