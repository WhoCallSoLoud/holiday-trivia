// In-memory / JSON-file stand-in for the Google Sheet, used by the dev server and tests.
'use strict';
const fs = require('fs');

module.exports = function createStore(opts) {
  opts = opts || {};
  let db = { config: { deadline: opts.deadline || null, gameDate: opts.gameDate || '', hostPasscode: opts.hostPasscode || 'santa' }, players: [], answers: [], picks: [], scores: { header: [], rows: [] } };
  if (opts.file && fs.existsSync(opts.file)) {
    const saved = JSON.parse(fs.readFileSync(opts.file, 'utf8'));
    db = Object.assign(db, saved, { config: Object.assign(db.config, saved.config || {}) });
  }
  const persist = () => { if (opts.file) fs.writeFileSync(opts.file, JSON.stringify(db, null, 2)); };
  return {
    db,
    getConfig: () => db.config,
    setConfig: (c) => { Object.assign(db.config, c); persist(); },
    getPlayers: () => db.players.map((p) => Object.assign({}, p)),
    addPlayer: (p) => { db.players.push({ name: p.name, token: p.token, created: p.created, lastSaved: '' }); persist(); },
    touchPlayer: (name, iso) => { const p = db.players.find((x) => x.name === name); if (p) p.lastSaved = iso; persist(); },
    getAnswers: (player) => db.answers.filter((r) => player == null || r.player === player).map((r) => Object.assign({}, r)),
    upsertAnswers: (player, rows) => {
      rows.forEach((r) => {
        const cur = db.answers.find((x) => x.player === player && x.id === r.id);
        if (cur) { cur.answer = r.answer; cur.auto = r.auto; if (r.clearReviewed) cur.reviewed = null; }
        else db.answers.push({ player, id: r.id, answer: r.answer, auto: r.auto, reviewed: null });
      });
      persist();
    },
    getPicks: () => db.picks.map((x) => Object.assign({}, x)),
    setPick: (player, id, credit, funny) => {
      db.picks = db.picks.filter((x) => !(x.player === player && x.id === id));
      if (credit !== null || funny) db.picks.push({ player, id, credit, funny: !!funny });
      persist();
    },
    setOverrides: (j) => { db.config.overrides = j; persist(); },
    setReviewed: (player, id, v) => { const cur = db.answers.find((x) => x.player === player && x.id === id); if (cur) cur.reviewed = v; persist(); },
    writeScores: (header, rows) => { db.scores = { header, rows }; persist(); },
    lock: (fn) => fn(),
  };
};
