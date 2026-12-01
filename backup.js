// Щоденний бекап бази: усі таблиці public → JSON → gzip → документом у Telegram.
// Вмикається змінними оточення:
//   TG_REPORT_BOT_TOKEN — той самий бот, що й для звітів
//   TG_BACKUP_CHAT_ID   — ОКРЕМИЙ приватний чат (у файлі персональні дані клієнтів, не слати в спільну групу)
// Вручну (локально, пише файл у ./backups/):   node backup.js
// Відновлення: див. restore.js

const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const TZ = 'Europe/Kyiv';
const RUN_HOUR = 4;                       // 04:xx за Києвом
const CHECK_EVERY_MS = 15 * 60 * 1000;
const STATE_KEY = 'backup_state';
const SKIP_TABLES = new Set(['session']); // сесії логіну — не потрібні

const kyivDate = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: TZ });
const kyivHour = (d = new Date()) => Number(d.toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }));

// Знімок усієї бази в одній транзакції (узгоджений стан). JSON формує сам Postgres —
// типи (дати, jsonb, numeric) зберігаються точно і так само відновлюються через json_populate_recordset.
async function dumpDatabase(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const t = await client.query(`SELECT table_name FROM information_schema.tables
                                  WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`);
    const counts = {};
    const parts = [];
    for (const { table_name: name } of t.rows) {
      if (SKIP_TABLES.has(name)) continue;
      const q = `SELECT COALESCE(json_agg(x), '[]'::json)::text AS j, COUNT(*)::int AS n FROM "${name.replace(/"/g, '""')}" x`;
      const r = await client.query(q);
      counts[name] = r.rows[0].n;
      parts.push(`${JSON.stringify(name)}:${r.rows[0].j}`);
    }
    await client.query('ROLLBACK');
    const json = `{"format":"crm-backup-v1","created_at":${JSON.stringify(new Date().toISOString())},"tables":{${parts.join(',')}}}`;
    return { gz: zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 }), rawBytes: Buffer.byteLength(json), counts };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const fmtMb = b => (b / 1024 / 1024).toFixed(2) + ' MB';

async function sendToTelegram(token, chatId, filename, gz, caption) {
  const fd = new FormData();
  fd.append('chat_id', chatId);
  fd.append('caption', caption);
  fd.append('document', new Blob([gz], { type: 'application/gzip' }), filename);
  const r = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({ ok: false, description: 'HTTP ' + r.status }));
  if (!j.ok) throw new Error(j.description || 'Telegram error');
}

module.exports = function initBackups({ pool }) {
  const token = (process.env.TG_REPORT_BOT_TOKEN || '').trim();
  const chatId = (process.env.TG_BACKUP_CHAT_ID || '').trim();
  if (!token || !chatId) { console.log('[backup] TG_REPORT_BOT_TOKEN або TG_BACKUP_CHAT_ID не задано — бекап вимкнено'); return; }

  let running = false;
  async function tick() {
    if (running) return;
    const today = kyivDate();
    if (kyivHour() !== RUN_HOUR) return;
    const s = await pool.query(`SELECT value FROM app_settings WHERE key = $1`, [STATE_KEY]);
    const state = s.rows.length ? s.rows[0].value : {};
    if (state.last === today) return;

    running = true;
    try {
      const { gz, rawBytes, counts } = await dumpDatabase(pool);
      const rows = Object.values(counts).reduce((a, b) => a + b, 0);
      const caption = `💾 Бекап CRM ${today}\nТаблиць: ${Object.keys(counts).length}, рядків: ${rows}\n`
        + `Замовлень: ${counts.orders ?? '—'}, клієнтів: ${counts.customers ?? '—'}\n`
        + `Розмір: ${fmtMb(gz.length)} (без стиснення ${fmtMb(rawBytes)})`;
      await sendToTelegram(token, chatId, `crm-backup-${today}.json.gz`, gz, caption);
      await pool.query(`INSERT INTO app_settings (key, value) VALUES ($1, $2)
                        ON CONFLICT (key) DO UPDATE SET value = $2`, [STATE_KEY, { last: today, rows, bytes: gz.length }]);
      console.log(`[backup] ok ${today}: ${rows} рядків, ${fmtMb(gz.length)}`);
    } catch (e) {
      console.error('[backup] помилка:', e.message);
      await sendToTelegram(token, chatId, 'error.txt', Buffer.from(e.stack || e.message), `⚠️ Бекап CRM не вдався: ${e.message}`.slice(0, 1000))
        .catch(() => {});
    } finally {
      running = false;
    }
  }

  setInterval(() => { tick().catch(e => console.error('[backup]', e.message)); }, CHECK_EVERY_MS);
  setTimeout(() => { tick().catch(e => console.error('[backup]', e.message)); }, 60 * 1000);
};

module.exports.dumpDatabase = dumpDatabase;

// Ручний запуск: node backup.js  → ./backups/crm-backup-YYYY-MM-DD_HHMM.json.gz
if (require.main === module) {
  require('dotenv').config({ quiet: true });
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  (async () => {
    const { gz, counts } = await dumpDatabase(pool);
    const dir = path.join(__dirname, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', '_').replace(':', '');
    const file = path.join(dir, `crm-backup-${stamp}.json.gz`);
    fs.writeFileSync(file, gz);
    console.log(counts);
    console.log('saved', file, fmtMb(gz.length));
    await pool.end();
  })().catch(e => { console.error(e); process.exit(1); });
}
