// Відновлення бекапу, зробленого backup.js.
//
//   node restore.js <файл.json.gz> --db "<DATABASE_URL нової/порожньої бази>"
//
// Порядок:
//   1. Створити нову порожню базу (новий проект Supabase).
//   2. Один раз запустити CRM з DATABASE_URL нової бази — сервер сам створить таблиці. Зупинити.
//   3. node restore.js crm-backup-....json.gz --db "postgres://..."
// Скрипт відмовиться писати в базу, де вже є замовлення (захист від затирання прода).
// Усе в одній транзакції: або відновиться повністю, або нічого.

const fs = require('fs');
const zlib = require('zlib');
const { Client } = require('pg');

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const dbIdx = args.indexOf('--db');
const db = dbIdx >= 0 ? args[dbIdx + 1] : null;
if (!file || !db) { console.error('usage: node restore.js <backup.json.gz> --db "<DATABASE_URL>"'); process.exit(1); }

const qi = n => '"' + n.replace(/"/g, '""') + '"';

(async () => {
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8'));
  if (data.format !== 'crm-backup-v1') throw new Error('невідомий формат файлу');
  console.log('бекап від', data.created_at);

  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(db);
  const c = new Client({ connectionString: db, ssl: local ? false : { rejectUnauthorized: false } });
  await c.connect();
  try {
    await c.query('BEGIN READ WRITE');

    const existing = new Set((await c.query(`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)).rows.map(r => r.table_name));
    const tables = Object.keys(data.tables).filter(t => {
      if (!existing.has(t)) { console.warn(`! таблиці ${t} немає в базі — пропускаю (${data.tables[t].length} рядків)`); return false; }
      return true;
    });

    if (existing.has('orders')) {
      const n = (await c.query('SELECT COUNT(*)::int n FROM orders')).rows[0].n;
      if (n > 0) throw new Error(`у цільовій базі вже ${n} замовлень — відмова. Відновлюй у порожню базу.`);
    }

    // Порядок вставки за зовнішніми ключами: спершу батьківські таблиці
    const fk = (await c.query(`
      SELECT tc.relname child, tp.relname parent FROM pg_constraint k
      JOIN pg_class tc ON tc.oid = k.conrelid JOIN pg_class tp ON tp.oid = k.confrelid
      JOIN pg_namespace ns ON ns.oid = tc.relnamespace
      WHERE k.contype = 'f' AND ns.nspname = 'public' AND tc.relname <> tp.relname`)).rows;
    const order = [];
    const left = new Set(tables);
    while (left.size) {
      const ready = [...left].filter(t => !fk.some(f => f.child === t && left.has(f.parent)));
      const batch = ready.length ? ready : [...left]; // цикл FK — вставляємо як є
      for (const t of batch) { order.push(t); left.delete(t); }
    }

    for (const t of order) {
      const rows = data.tables[t];
      if (t === 'app_settings') await c.query('DELETE FROM app_settings'); // сервер міг записати дефолти при старті
      else await c.query(`DELETE FROM ${qi(t)}`);
      if (!rows.length) { console.log(`  ${t}: 0`); continue; }
      await c.query(`INSERT INTO ${qi(t)} SELECT * FROM json_populate_recordset(NULL::${qi(t)}, $1::json)`, [JSON.stringify(rows)]);
      console.log(`  ${t}: ${rows.length}`);
    }

    // Лічильники id (serial/identity) — на max(id), щоб нові записи не конфліктували
    const seqs = (await c.query(`
      SELECT c.table_name, c.column_name, pg_get_serial_sequence(quote_ident(c.table_name), c.column_name) seq
      FROM information_schema.columns c WHERE c.table_schema = 'public'
        AND pg_get_serial_sequence(quote_ident(c.table_name), c.column_name) IS NOT NULL`)).rows;
    for (const s of seqs) {
      await c.query(`SELECT setval($1, COALESCE((SELECT MAX(${qi(s.column_name)}) FROM ${qi(s.table_name)}), 0) + 1, false)`, [s.seq]);
    }

    await c.query('COMMIT');
    console.log('✅ відновлено');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
})().catch(e => { console.error('❌', e.message); process.exit(1); });
