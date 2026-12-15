// Browser test of the real pages against the dev server. Needs Playwright (npm i -D playwright).
'use strict';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trivia-'));
const data = path.join(dir, 'data.json'), PORT = 8191, URL = `http://localhost:${PORT}`;
const key = require('../questions.json');

function wav() { // 1 s of silence, standing in for the real clips
  const n = 8000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
function server(env) {
  const p = spawn('node', [path.join(__dirname, '../dev/server.js')], { env: Object.assign({}, process.env, { PORT, DATA_FILE: data, HOST_PASSCODE: 'pw', GAME_DATE: 'Saturday, December 20' }, env), stdio: 'ignore' });
  return new Promise((res) => setTimeout(() => res(p), 700));
}
const api = (b) => fetch(URL + '/api', { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
let n = 0; const ok = (m) => console.log('ok  ' + m, ++n && '');

(async () => {
  let srv = await server({ DEADLINE: '2099-01-01T00:00:00Z' });
  const browser = await chromium.launch();
  try {
    const mk = async () => { const c = await browser.newContext({ viewport: { width: 390, height: 844 } }); await c.route('**/clips/*.mp3', (r) => r.fulfill({ body: wav(), contentType: 'audio/wav' })); return c; };
    const ctx1 = await mk(), p = await ctx1.newPage();
    await p.goto(URL);
    assert.ok(!/announced|Six rounds/.test(await p.evaluate(() => document.body.innerText)), 'no announcement/format text'); ok('welcome has no announcement or format text');
    await p.fill('#name', 'Ann'); await p.click('text=Begin');
    await p.waitForSelector('.qhead');
    await p.fill('#f-r1q1', 'gene autry'); await p.click('.navrow .primary');
    await p.fill('#f-r1q2', 'Eight'); await p.fill('#f-r1q2\\.b', 'Blitzen and Donner'); await p.waitForFunction(() => /Saved/.test(document.getElementById('savestate').textContent));
    ok('answers autosave');
    for (let i = 0; i < 23; i++) await p.click('.navrow .primary'); // to the first clip
    await p.waitForSelector('.play');
    await p.click('.play'); await p.waitForSelector('.play[aria-label="Pause clip"]'); ok('tune player plays');
    await p.waitForSelector('.play[aria-label="Play clip"]'); await p.click('.play'); await p.waitForSelector('.play[aria-label="Pause clip"]'); ok('tune clip can be replayed');
    await p.fill('#f-r5q1\\.title', 'White Christmas'); await p.waitForFunction(() => /Saved/.test(document.getElementById('savestate').textContent));
    // same browser, reload: returning player gets answers back
    await p.reload(); await p.click('text=Continue'); await p.waitForSelector('.qhead');
    await p.click('.navrow .btn:first-child');
    assert.strictEqual(await p.inputValue('#f-r1q2').catch(() => ''), 'Eight'); ok('returning player (same device) gets answers back');
    // different device, same name
    const ctx2 = await mk(), q = await ctx2.newPage();
    await q.goto(URL); await q.fill('#name', ' ann '); await q.click('text=Begin');
    await q.waitForSelector('.err'); assert.match(await q.textContent('.err'), /different name/); ok('same name on another device is refused');
    await q.fill('#name', 'Ann B'); await q.click('text=Begin'); await q.waitForSelector('.qhead'); ok('a different name works');
    // phone has no sidebar, desktop has one
    assert.strictEqual(await q.isVisible('.side'), false);
    await q.setViewportSize({ width: 1280, height: 800 }); assert.strictEqual(await q.isVisible('.side'), true); ok('sidebar only on desktop width');
    await ctx2.close();

    // seed a few more players for the host
    for (const [nm, ans] of [['Bo', { r1q1: 'Gene Autry', r1q6: 'B', r6q1: 'Rudolph' }], ['Cy', { r1q1: 'Gene Autry', r1q6: 'A' }]]) {
      const t = nm.repeat(12); await api({ action: 'join', name: nm, token: t }); await api({ action: 'save', name: nm, token: t, answers: ans });
    }
    const host = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await host.goto(URL + '/host.html');
    await host.fill('input[type=password]', 'nope'); await host.press('input[type=password]', 'Enter');
    await host.waitForFunction(() => /not right/.test(document.body.innerText)); ok('host rejects wrong passcode');
    await host.fill('input[type=password]', 'pw'); await host.press('input[type=password]', 'Enter'); await host.waitForSelector('.hfoot');
    await host.keyboard.press('r'); await host.waitForSelector('.panel');
    assert.match(await host.textContent('.panel'), /Rudolph/); ok('free-text near-miss is in the review queue');
    await host.click('.revrow >> text=Half'); await host.waitForFunction(() => !/Rudolph/.test(document.querySelector('.panel').innerText));
    ok('host half-credit decision clears the item');
    await host.keyboard.press('Escape');
    await host.keyboard.press('l'); await host.waitForSelector('table.lb');
    assert.ok((await host.$$('table.lb tbody tr')).length >= 3); assert.match(await host.textContent('.panel'), /host only/i);
    ok('leaderboard panel lists every player');
    await host.keyboard.press('Escape');
    await host.keyboard.press('a'); await host.waitForSelector('.arow');
    const rowsBefore = (await host.$$('.arow')).length; assert.ok(rowsBefore >= 3);
    await host.click('.arow >> nth=0 >> text=😂'); await host.waitForSelector('.arow.fun');
    await host.click('.arow.fun button:text-is("½")'); await host.waitForFunction(() => /host credit ½/i.test(document.querySelector('.arow.fun').innerText));
    ok('host can give custom credit and mark a funny answer');
    await host.keyboard.press('Escape');
    for (let i = 0; i < 120 && !(await host.$('.fgrid')); i++) await host.keyboard.press('ArrowRight');
    assert.match(await host.textContent('.fgrid'), /“/); ok('funny answers slide appears in the deck');
    await host.keyboard.press('a'); await host.waitForSelector('.arow.fun');
    await host.click('.arow.fun button:text-is("Auto")'); await host.click('.arow.fun >> text=😂'); await host.waitForFunction(() => !document.querySelector('.arow.fun'));
    await host.keyboard.press('Escape');
    for (let i = 0; i < 120 && !(await host.$('.podium')); i++) await host.keyboard.press('ArrowRight'); // runs to the podium
    await host.waitForSelector('.podium');
    const text = () => host.textContent('.podium');
    assert.ok(!/Ann|Bo|Cy/.test((await host.$$eval('.pcol:not(.hidden) .nm', (e) => e.map((x) => x.textContent))).join(''))); // nothing revealed yet
    const revealed = () => host.$$eval('.pcol:not(.hidden) .nm', (e) => e.map((x) => x.textContent));
    for (const want of [1, 2, 3]) { await host.keyboard.press('ArrowRight'); assert.strictEqual((await revealed()).length, want); }
    ok('podium reveals exactly one place per click (3rd, 2nd, 1st)');
    assert.deepStrictEqual(await host.$$eval('.pcol .nm', (e) => e.map((x) => x.textContent)), ['Bo', 'Ann', 'Cy']); // 2nd, 1st, 3rd columns
    ok('podium shows the real ranking, not sample names');

    // lock: restart server with a past deadline
    srv.kill(); srv = await server({ DEADLINE: '2020-01-01T00:00:00Z' });
    assert.strictEqual((await api({ action: 'save', name: 'Ann', token: (await p.evaluate(() => localStorage.getItem('v2.trivia.token.ann'))), answers: { r1q1: 'x' } })).error, 'locked');
    await p.goto(URL); await p.click('text=Continue'); await p.waitForSelector('.banner');
    assert.strictEqual(await p.isDisabled('#f-r1q1').catch(() => true), true); ok('form locks after the deadline');
    console.log(`\n${n} e2e checks passed`);
  } finally { await browser.close(); srv.kill(); }
})().catch((e) => { console.error(e); process.exit(1); });
