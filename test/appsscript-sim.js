// Runs the generated apps-script/Code.gs against a tiny in-memory SpreadsheetApp,
// to check the real sheet plumbing (row lookups, formulas, locking, doPost JSON).
'use strict';
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert');
require('child_process').execFileSync('node', [path.join(__dirname, '../scripts/build-apps-script.js')], { stdio: 'ignore' });

function mockSheet() {
  const sh = { cells: {}, frozen: 0, notes: {}, fmt: [] };
  const key = (r, c) => r + ',' + c;
  sh.getLastRow = () => Object.keys(sh.cells).reduce((m, k) => Math.max(m, +k.split(',')[0]), 0);
  sh.clearContents = () => { sh.cells = {}; };
  sh.setFrozenRows = (n) => { sh.frozen = n; };
  sh.getRange = (r, c, nr, nc) => {
    if (typeof r === 'string') return { setNumberFormat: (f) => sh.fmt.push([r, f]), setNote: () => {}, setValue: () => {} };
    nr = nr || 1; nc = nc || 1;
    const each = (fn) => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) fn(r + i, c + j, i, j); };
    return {
      getValues: () => { const o = []; for (let i = 0; i < nr; i++) { o.push([]); for (let j = 0; j < nc; j++) { const v = sh.cells[key(r + i, c + j)]; o[i].push(v === undefined ? '' : v); } } return o; },
      setValues: (v) => each((rr, cc, i, j) => { sh.cells[key(rr, cc)] = v[i][j]; }),
      setFormulas: (v) => each((rr, cc, i, j) => { sh.cells[key(rr, cc)] = v[i][j]; }),
      setValue: (v) => { sh.cells[key(r, c)] = v; },
      clearContent: () => each((rr, cc) => { delete sh.cells[key(rr, cc)]; }),
      setNumberFormat: () => {}, setNote: () => {},
    };
  };
  return sh;
}
const book = { sheets: {} };
const sandbox = {
  console, Date, JSON, Math, Object, Array, String, Number, isNaN, Error, parseFloat, RegExp,
  SpreadsheetApp: { getActiveSpreadsheet: () => ({
    getSheetByName: (n) => book.sheets[n] || null,
    insertSheet: (n) => (book.sheets[n] = mockSheet()),
    getSpreadsheetTimeZone: () => 'America/New_York',
  }) },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ t, setMimeType() { return this; }, getContent() { return this.t; } }) },
  Utilities: { formatDate: (d) => d.toISOString() },
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), sandbox);
sandbox.setup();
const post = (o) => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(o) } }).getContent());
const cfg = book.sheets['v2 Config'];
cfg.cells['4,2'] = 'pw'; cfg.cells['2,2'] = new Date('2099-01-01T00:00:00Z'); cfg.cells['3,2'] = 'Saturday, December 20';

assert.deepStrictEqual(Object.keys(book.sheets).sort(), ['v2 Answers', 'v2 Config', 'v2 Host picks', 'v2 Players', 'v2 Scores']);
let r = post({ action: 'config' });
assert.strictEqual(r.ok, true); assert.strictEqual(r.deadline, '2099-01-01T00:00:00.000Z'); assert.strictEqual(r.gameDate, 'Saturday, December 20');
assert.strictEqual(post({ action: 'join', name: 'Ann', token: 'a'.repeat(24) }).ok, true);
assert.strictEqual(post({ action: 'join', name: 'ann', token: 'b'.repeat(24) }).error, 'name_taken');
post({ action: 'join', name: '=SUM(1,2)', token: 'c'.repeat(24) });
assert.strictEqual(post({ action: 'save', name: 'Ann', token: 'a'.repeat(24), answers: { r1q1: 'gene autry', r2q1: 'A', 'r2q1.b': 'Joel Poinsett', r1q5: 'Portugal' } }).ok, true);
post({ action: 'save', name: 'Ann', token: 'a'.repeat(24), answers: { r1q1: 'Gene Autry' } });
const A = book.sheets['v2 Answers'];
assert.strictEqual(A.getLastRow(), 5);                       // header + 4 rows, r1q1 updated in place
assert.strictEqual(A.cells['2,6'], '=IF(E2<>"",E2,D2)');       // Final = reviewed else auto
assert.strictEqual(A.cells['2,4'], 1);
assert.strictEqual(post({ action: 'join', name: 'Ann', token: 'a'.repeat(24) }).answers.r2q1, 'A');
let h = post({ action: 'hostData', passcode: 'pw' });
assert.strictEqual(h.ok, true);
assert.deepStrictEqual(h.queue.map((q) => q.id), ['r1q5']);
assert.strictEqual(h.scores.find((s) => s.player === 'Ann').total, 2.5);
const ovr = post({ action: 'override', passcode: 'pw', award: 'overall:1', winners: ['Ann'] });
assert.strictEqual(ovr.ok, true); assert.deepStrictEqual(ovr.overrides, { 'overall:1': ['Ann'] });
assert.strictEqual(cfg.cells['5,1'], 'Winner overrides'); assert.strictEqual(cfg.cells['5,2'], '{"overall:1":["Ann"]}');
assert.deepStrictEqual(post({ action: 'override', passcode: 'pw', award: 'overall:1', winners: null }).overrides, {});
const pk = post({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q1', credit: 0.5, funny: true });
assert.strictEqual(pk.ok, true);
const HP = book.sheets['v2 Host picks'];
assert.deepStrictEqual([HP.cells['2,1'], HP.cells['2,2'], HP.cells['2,3'], HP.cells['2,4']], ['Ann', 'r1q1', 0.5, 'TRUE']);
assert.strictEqual(A.cells['2,5'] === undefined || A.cells['2,5'] === '', true);   // the Answers tab itself is untouched
assert.strictEqual(pk.answers.find((x) => x.i === 'r1q1').s, 0.5);
post({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q1', credit: null, funny: false });
assert.strictEqual(HP.cells['2,1'], undefined);
assert.strictEqual(post({ action: 'hostData', passcode: 'pw' }).answers.find((x) => x.i === 'r1q1' && x.p === 'Ann').s, 1);
const S = book.sheets['v2 Scores'];
assert.strictEqual(S.cells['1,1'], 'Player'); assert.strictEqual(S.cells['2,9'], 2.5);
// host overrides in the sheet itself (Reviewed column) and via the review action
A.cells['5,5'] = 1;                                           // r1q5 reviewed = 1
h = post({ action: 'hostData', passcode: 'pw' });
assert.strictEqual(h.queue.length, 0);
assert.strictEqual(h.scores.find((s) => s.player === 'Ann').total, 3.5);
h = post({ action: 'review', passcode: 'pw', player: 'Ann', id: 'r1q5', decision: 'reject' });
assert.strictEqual(h.scores.find((s) => s.player === 'Ann').total, 2.5);
assert.strictEqual(A.cells['5,5'], 0);
assert.strictEqual(post({ action: 'hostData', passcode: 'x' }).error, 'bad_passcode');
assert.strictEqual(JSON.parse(sandbox.doGet().getContent()).ok, true);
{ // wipe: data rows go, headers and Config settings stay, joining again works
  const before = { p: book.sheets['v2 Players'].getLastRow(), a: A.getLastRow() };
  assert.ok(before.p > 1 && before.a > 1);
  const c = sandbox.wipeData_();
  assert.strictEqual(c['v2 Players'], before.p - 1); assert.strictEqual(c['v2 Answers'], before.a - 1);
  assert.strictEqual(book.sheets['v2 Players'].getLastRow(), 1); assert.strictEqual(A.getLastRow(), 1);
  assert.strictEqual(book.sheets['v2 Players'].cells['1,1'], 'Name'); assert.strictEqual(cfg.cells['4,2'], 'pw');
  assert.strictEqual(post({ action: 'hostData', passcode: 'pw' }).players.length, 0);
  assert.strictEqual(post({ action: 'join', name: 'Ann', token: 'a'.repeat(24) }).ok, true);
  assert.strictEqual(A.getLastRow(), 1);
}
console.log('apps script simulation: ok');
