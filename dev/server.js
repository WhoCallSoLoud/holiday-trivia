#!/usr/bin/env node
// Local dev server: serves /public and a /api endpoint that behaves like the Apps Script web app.
// Data lives in dev/data-v2.json (delete it to reset). Not for production.
//   PORT=8081 HOST_PASSCODE=santa DEADLINE=2026-12-20T23:59:00-05:00 GAME_DATE="Saturday, December 20" node dev/server.js
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const key = require(path.join(ROOT, 'questions.json'));
const createStore = require('./memory-store.js');
const Core = require(path.join(ROOT, 'lib/core.js'));

const store = createStore({
  file: process.env.DATA_FILE || path.join(__dirname, 'data-v2.json'),
  hostPasscode: process.env.HOST_PASSCODE || 'santa',
  deadline: process.env.DEADLINE || null,
  gameDate: process.env.GAME_DATE || '',
});
if (process.env.DEADLINE !== undefined) store.setConfig({ deadline: process.env.DEADLINE || null });
if (process.env.GAME_DATE !== undefined) store.setConfig({ gameDate: process.env.GAME_DATE });
if (process.env.HOST_PASSCODE !== undefined) store.setConfig({ hostPasscode: process.env.HOST_PASSCODE });
const core = Core.create(key, store);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg' };
const PUB = path.join(ROOT, 'public');

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      let out;
      try { out = core.handle(JSON.parse(body || '{}')); } catch (e) { out = { ok: false, error: 'bad_request' }; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(process.env.PORT || 8081, () => console.log(`Trivia dev server on http://localhost:${process.env.PORT || 8081}  (host passcode: ${store.getConfig().hostPasscode})`));
