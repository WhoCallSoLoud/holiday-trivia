// ===== Google Sheet storage + web app endpoints (hand-written part of Code.gs) =====
// Tabs: Players | Answers | Scores | Config. The sheet is the source of truth.

var TAB = { players: 'v2 Players', answers: 'v2 Answers', scores: 'v2 Scores', config: 'v2 Config', picks: 'v2 Host picks' };
var PLAYER_HEADER = ['Name', 'Token', 'Created', 'Last saved'];
var PICK_HEADER = ['Player', 'Item id', 'Credit (host)', 'Funny'];
var ANSWER_HEADER = ['Player', 'Question id', 'Answer', 'Auto score', 'Reviewed score (host override)', 'Final score'];

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function sheet_(name) {
  var ss = ss_(), sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name);
  if (name === TAB.players) { sh.getRange(1, 1, 1, 4).setValues([PLAYER_HEADER]); sh.getRange('A:D').setNumberFormat('@'); }
  if (name === TAB.answers) { sh.getRange(1, 1, 1, 6).setValues([ANSWER_HEADER]); sh.getRange('A:C').setNumberFormat('@'); }
  if (name === TAB.picks) { sh.getRange(1, 1, 1, 4).setValues([PICK_HEADER]); sh.getRange('A:B').setNumberFormat('@'); sh.getRange('A1').setNote('Managed by the host screen. Credit here replaces the automatic or reviewed score for that answer; the Answers tab is never edited. Delete a row to undo it.'); }
  if (name === TAB.config) {
    sh.getRange(1, 1, 4, 2).setValues([['Setting', 'Value'], ['Deadline', ''], ['Game date', ''], ['Host passcode', '']]);
    sh.getRange('B2').setNote('Date and time answers lock, e.g. 12/20/2026 18:00. Leave blank to keep the form open.');
    sh.getRange('B3').setNote('Shown to players as typed, e.g. Saturday, December 20.');
  }
  sh.setFrozenRows(1);
  return sh;
}

// Run once from the editor (or from the Trivia menu) to create the four tabs.
function setup() {
  Object.keys(TAB).forEach(function (k) { sheet_(TAB[k]); });
  var scores = sheet_(TAB.scores);
  if (scores.getLastRow() === 0) scores.getRange(1, 1).setValue('Scores appear here when the host screen loads or you choose Trivia > Recalculate scores.');
  return 'Sheets ready.';
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Trivia v2')
    .addItem('Set up sheets', 'setup')
    .addItem('Recalculate scores', 'recalculate')
    .addSeparator()
    .addItem('Clear all players and answers…', 'clearAllData')
    .addToUi();
}
// Wipes every player, answer, score and manual winner override so the game starts fresh.
// Config (deadline, game date, host passcode) is kept. Asks first. Cannot be undone.
function wipeData_() {
  var counts = {};
  [[TAB.players, 4], [TAB.answers, 6], [TAB.picks, 4]].forEach(function (t) {
    var sh = sheet_(t[0]), n = sh.getLastRow() - 1;
    counts[t[0]] = Math.max(n, 0);
    if (n > 0) sh.getRange(2, 1, n, t[1]).clearContent();
  });
  sheet_(TAB.scores).clearContents();
  sheet_(TAB.scores).getRange(1, 1).setValue('Scores appear here when the host screen loads or you choose Trivia > Recalculate scores.');
  STORE.setOverrides('{}');
  return counts;
}
function clearAllData() {
  var ui = SpreadsheetApp.getUi();
  var ok = ui.alert('Clear ALL players and answers?', 'This deletes every player, every answer, the scores and any manual winner changes. The deadline, game date and host passcode are kept. This cannot be undone.', ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  var c = wipeData_();
  SpreadsheetApp.getActive().toast('Cleared ' + c[TAB.players] + ' players and ' + c[TAB.answers] + ' answers.');
}
function recalculate() { var d = api_().recalc(); SpreadsheetApp.getActive().toast('Scores updated for ' + d.players.length + ' players.'); }

var STORE = {
  getConfig: function () {
    var sh = sheet_(TAB.config), n = Math.max(sh.getLastRow(), 5), vals = sh.getRange(1, 1, n, 2).getValues(), m = {};
    vals.forEach(function (r) { m[String(r[0]).toLowerCase().replace(/[^a-z]/g, '')] = r[1]; });
    var dl = m.deadline, deadline = null;
    if (dl instanceof Date) deadline = dl.toISOString();
    else if (dl) { var d = new Date(dl); if (!isNaN(d.getTime())) deadline = d.toISOString(); }
    var gd = m.gamedate;
    if (gd instanceof Date) gd = Utilities.formatDate(gd, ss_().getSpreadsheetTimeZone(), 'EEEE, MMMM d');
    return { deadline: deadline, gameDate: gd ? String(gd) : '', hostPasscode: m.hostpasscode == null ? '' : String(m.hostpasscode), overrides: m.winneroverrides ? String(m.winneroverrides) : '' };
  },
  getPlayers: function () {
    var sh = sheet_(TAB.players), n = sh.getLastRow() - 1;
    if (n < 1) return [];
    return sh.getRange(2, 1, n, 4).getValues().filter(function (r) { return r[0] !== ''; })
      .map(function (r) { return { name: String(r[0]), token: String(r[1]), created: String(r[2]), lastSaved: String(r[3]) }; });
  },
  addPlayer: function (p) {
    var sh = sheet_(TAB.players);
    sh.getRange(sh.getLastRow() + 1, 1, 1, 4).setValues([[p.name, p.token, p.created, '']]);
  },
  touchPlayer: function (name, iso) {
    var sh = sheet_(TAB.players), n = sh.getLastRow() - 1;
    if (n < 1) return;
    var names = sh.getRange(2, 1, n, 1).getValues();
    for (var i = 0; i < n; i++) if (String(names[i][0]) === name) { sh.getRange(i + 2, 4).setValue(iso); return; }
  },
  getAnswers: function (player) {
    var sh = sheet_(TAB.answers), n = sh.getLastRow() - 1;
    if (n < 1) return [];
    var out = [];
    sh.getRange(2, 1, n, 5).getValues().forEach(function (r) {
      if (r[0] === '' || (player != null && String(r[0]) !== player)) return;
      var rev = r[4] === '' || r[4] === null ? null : Number(r[4]);
      out.push({ player: String(r[0]), id: String(r[1]), answer: String(r[2]), auto: Number(r[3]) || 0, reviewed: rev !== null && isNaN(rev) ? null : rev });
    });
    return out;
  },
  upsertAnswers: function (player, rows) {
    var sh = sheet_(TAB.answers), n = sh.getLastRow() - 1, index = {};
    if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(function (r, i) { index[r[0] + '\u0000' + r[1]] = i + 2; });
    var fresh = [];
    rows.forEach(function (r) {
      var at = index[player + '\u0000' + r.id];
      if (at) {
        sh.getRange(at, 3, 1, 2).setValues([[r.answer, r.auto]]);
        if (r.clearReviewed) sh.getRange(at, 5).clearContent();
      } else fresh.push(r);
    });
    if (fresh.length) {
      var start = sh.getLastRow() + 1;
      sh.getRange(start, 1, fresh.length, 5).setValues(fresh.map(function (r) { return [player, r.id, r.answer, r.auto, '']; }));
      sh.getRange(start, 6, fresh.length, 1).setFormulas(fresh.map(function (r, i) { var x = start + i; return ['=IF(E' + x + '<>"",E' + x + ',D' + x + ')']; }));
    }
  },
  getPicks: function () {
    var sh = sheet_(TAB.picks), n = sh.getLastRow() - 1;
    if (n < 1) return [];
    var out = [];
    sh.getRange(2, 1, n, 4).getValues().forEach(function (r) {
      if (r[0] === '' || r[1] === '') return;
      var c = r[2] === '' || r[2] === null ? null : Number(r[2]);
      out.push({ player: String(r[0]), id: String(r[1]), credit: c !== null && isNaN(c) ? null : c, funny: r[3] === true || String(r[3]).toLowerCase() === 'true' || String(r[3]).toLowerCase() === 'yes' });
    });
    return out;
  },
  setPick: function (player, id, credit, funny) {
    var sh = sheet_(TAB.picks), n = Math.max(sh.getLastRow() - 1, 0), row = 0, blank = 0;
    if (n > 0) {
      var vals = sh.getRange(2, 1, n, 2).getValues();
      for (var i = 0; i < n; i++) {
        if (String(vals[i][0]) === player && String(vals[i][1]) === id) { row = i + 2; break; }
        if (!blank && vals[i][0] === '' && vals[i][1] === '') blank = i + 2;
      }
    }
    var empty = credit === null && !funny;
    if (!row) { if (empty) return; row = blank || sh.getLastRow() + 1; }
    if (empty) { sh.getRange(row, 1, 1, 4).clearContent(); return; }
    sh.getRange(row, 1, 1, 4).setValues([[player, id, credit === null ? '' : credit, funny ? 'TRUE' : '']]);
  },
  setOverrides: function (json) {
    var sh = sheet_(TAB.config), n = Math.max(sh.getLastRow(), 4), vals = sh.getRange(1, 1, n, 1).getValues(), row = 0;
    for (var i = 0; i < n; i++) if (String(vals[i][0]).toLowerCase().replace(/[^a-z]/g, '') === 'winneroverrides') row = i + 1;
    if (!row) { row = n + 1; sh.getRange(row, 1).setValue('Winner overrides'); sh.getRange(row, 1).setNote('Managed by the host screen (Winners panel). Clear this cell to go back to automatic winners.'); }
    var c = sh.getRange(row, 2); c.setNumberFormat('@'); c.setValue(json === '{}' ? '' : json);
  },
  setReviewed: function (player, id, v) {
    var sh = sheet_(TAB.answers), n = sh.getLastRow() - 1;
    if (n < 1) return;
    var vals = sh.getRange(2, 1, n, 2).getValues();
    for (var i = 0; i < n; i++) {
      if (String(vals[i][0]) === player && String(vals[i][1]) === id) {
        if (v === null) sh.getRange(i + 2, 5).clearContent(); else sh.getRange(i + 2, 5).setValue(v);
        return;
      }
    }
  },
  writeScores: function (header, rows) {
    var sh = sheet_(TAB.scores);
    sh.clearContents();
    sh.getRange(1, 1, 1, header.length).setValues([header]);
    if (rows.length) sh.getRange(2, 1, rows.length, header.length).setValues(rows);
    sh.setFrozenRows(1);
  },
  lock: function (fn) {
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try { return fn(); } finally { lock.releaseLock(); }
  },
};

var API_ = null;
function api_() { if (!API_) API_ = TriviaCore.create(TRIVIA_KEY, STORE); return API_; }

function doPost(e) {
  var out;
  try { out = api_().handle(JSON.parse(e.postData.contents)); }
  catch (err) { out = { ok: false, error: 'bad_request' }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, hint: 'Holiday Trivia API. POST only.' })).setMimeType(ContentService.MimeType.JSON);
}
