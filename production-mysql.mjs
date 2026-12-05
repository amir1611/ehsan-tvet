import http from 'node:http';
import mysql from 'mysql2/promise';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createApplication} from './server.mjs';

let pool;
let schemaReady = false;

function database() {
  if (!pool) {
    pool = mysql.createPool({
      uri: process.env.DATABASE_URL,
      connectionLimit: 2,
      waitForConnections: true,
      // Most cPanel MySQL instances are local and don't use TLS. Set
      // DATABASE_SSL=true if your host requires it.
      ssl: process.env.DATABASE_SSL === 'true' ? {rejectUnauthorized: true} : undefined,
    });
  }
  return pool;
}

function parsePayload(raw) {
  if (raw == null) return {};
  // MySQL's JSON driver usually returns a parsed object; MariaDB (and some
  // older mysql2 configs) can return the raw JSON text instead.
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

// Buffer the response until its state and audit records have committed together.
function bufferedResponse() {
  const headers = new Map();
  return {
    statusCode: 200, body: undefined,
    setHeader(name, value) { headers.set(name, value); },
    writeHead(status, values = {}) {
      this.statusCode = status;
      for (const [name, value] of Object.entries(values)) headers.set(name, value);
    },
    end(body) { this.body = body; },
    flush(res) {
      for (const [name, value] of headers) res.setHeader(name, value);
      res.statusCode = this.statusCode;
      res.end(this.body);
    },
  };
}

export default async function production(req, res) {
  let conn;
  try {
    conn = await database().getConnection();
    if (!schemaReady) {
      await conn.query(`CREATE TABLE IF NOT EXISTS ehsan_state (
        id TINYINT PRIMARY KEY,
        payload JSON NOT NULL
      ) ENGINE=InnoDB`);
      await conn.query(`CREATE TABLE IF NOT EXISTS ehsan_images (
        name VARCHAR(64) PRIMARY KEY,
        type VARCHAR(32) NOT NULL,
        body LONGBLOB NOT NULL
      ) ENGINE=InnoDB`);
      await conn.query(`INSERT IGNORE INTO ehsan_state (id, payload) VALUES (1, JSON_OBJECT())`);
    }
    await conn.query('SET SESSION innodb_lock_wait_timeout = 15');
    await conn.beginTransaction();
    // The row lock below serializes concurrent requests against this single
    // CMS record, the same role Postgres's advisory lock + FOR UPDATE played.
    const [stateRows] = await conn.query('SELECT payload FROM ehsan_state WHERE id = 1 FOR UPDATE');
    const documents = parsePayload(stateRows[0]?.payload);
    const baseline = JSON.parse(await readFile(new URL('./public/content.json', import.meta.url), 'utf8'));
    const now = Date.now();
    const buckets = documents['limits.json'] || {};
    for (const [key, value] of Object.entries(buckets)) if (value.expires <= now) delete buckets[key];
    const storage = {
      clientIP(req) {
        return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      },
      async read(name, fallback) {
        return documents[name] ?? (name === 'content.json' ? baseline : structuredClone(fallback));
      },
      async save(name, value) { documents[name] = value; },
      limit(key, max) {
        const digest = createHash('sha256').update(key).digest('hex');
        if (!buckets[digest]) {
          if (Object.keys(buckets).length >= 10000) return false;
          buckets[digest] = {count: 0, expires: now + 900000};
        }
        if (buckets[digest].count >= max) return false;
        buckets[digest].count++;
        return true;
      },
      async saveImage(name, body, ext) {
        await conn.query('INSERT INTO ehsan_images (name, type, body) VALUES (?, ?, ?)',
          [name, ext === 'jpg' ? 'image/jpeg' : 'image/' + ext, body]);
      },
      async readImage(name) {
        const [rows] = await conn.query('SELECT type, body FROM ehsan_images WHERE name = ?', [name]);
        return rows[0];
      },
    };
    const response = bufferedResponse();
    const handle = await createApplication(storage);
    await handle(req, response);
    documents['sessions.json'] = [...storage.sessions].filter(([, session]) => session.exp > now);
    documents['limits.json'] = buckets;
    await conn.query('UPDATE ehsan_state SET payload = ? WHERE id = 1', [JSON.stringify(documents)]);
    await conn.commit();
    schemaReady = true;
    response.flush(res);
  } catch (error) {
    if (conn) await conn.rollback().catch(() => {});
    console.error('Admin backend request failed.', error.code || error.name || error);
    res.writeHead(503, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'});
    res.end(JSON.stringify({error: 'The admin service is temporarily unavailable. Please try again later.'}));
  } finally {
    conn?.release();
  }
}

// Self-host entry point: run one persistent Node process behind your
// reverse proxy / cPanel Node.js App, instead of Vercel's per-request function.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = http.createServer(production);
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  const port = Number(process.env.PORT || 4180);
  server.listen(port, () => console.log('Ehsan TVET (MySQL): listening on port ' + port));
}
