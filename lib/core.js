// API logic, independent of where data lives. A "store" supplies the storage
// (Google Sheet in production, a JSON file in the dev server).
//
// store interface (all synchronous):
//   getConfig() -> { deadline: ISO string|null, gameDate: string, hostPasscode: string }
//   getPlayers() -> [{ name, token, created, lastSaved }]
//   addPlayer({ name, token, created })        touchPlayer(name, iso)
//   getAnswers(playerOrNull) -> [{ player, id, answer, auto, reviewed: number|null }]
//   upsertAnswers(player, [{ id, answer, auto, clearReviewed }])
//   setReviewed(player, id, number|null)
//   getPicks() -> [{ player, id, credit: number|null, funny: bool }]   setPick(player, id, credit|null, funny)
//   setOverrides(jsonString)     (host's manual award winners; getConfig().overrides reads it back)
//   writeScores(header[], rows[][])
//   lock(fn) -> fn()   (exclusive section)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./scoring.js'));
  else root.TriviaCore = factory(root.TriviaScoring);
})(this, function (S) {
  'use strict';

  var MAX_ANSWER = 200;
  var MAX_NAME = 40;

  function cleanName(s) {
    return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  }
  function nameKey(s) { return cleanName(s).toLowerCase(); }
  function cleanAnswer(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER); }

  function create(key, store, now) {
    var flat = S.flattenKey(key);
    now = now || function () { return new Date(); };

    function isLocked(cfg) { return !!cfg.deadline && now().getTime() >= new Date(cfg.deadline).getTime(); }
    function findPlayer(name) {
      var k = nameKey(name), ps = store.getPlayers();
      for (var i = 0; i < ps.length; i++) if (nameKey(ps[i].name) === k) return ps[i];
      return null;
    }
    function answerMap(rows) {
      var m = {};
      rows.forEach(function (r) { m[r.id] = r; });
      return m;
    }
    function authPlayer(req) {
      var p = findPlayer(req.name);
      if (!p || !req.token || String(p.token) !== String(req.token)) return null;
      return p;
    }

    function config() {
      var c = store.getConfig();
      return { ok: true, deadline: c.deadline || null, gameDate: c.gameDate || '', locked: isLocked(c), serverTime: now().toISOString() };
    }

    function join(req) {
      var name = cleanName(req.name);
      if (!name) return { ok: false, error: 'name_required' };
      var token = String(req.token || '');
      if (token.length < 16 || token.length > 100) return { ok: false, error: 'bad_token' };
      var cfg = store.getConfig();
      return store.lock(function () {
        var p = findPlayer(name);
        if (p) {
          if (String(p.token) !== token) return { ok: false, error: 'name_taken' };
        } else {
          if (isLocked(cfg)) return { ok: false, error: 'locked' };
          p = { name: name, token: token, created: now().toISOString() };
          store.addPlayer(p);
        }
        var answers = {};
        store.getAnswers(p.name).forEach(function (r) { if (r.answer) answers[r.id] = r.answer; });
        return { ok: true, name: p.name, answers: answers, locked: isLocked(cfg), returning: !!p.lastSaved || Object.keys(answers).length > 0 };
      });
    }

    function save(req) {
      var cfg = store.getConfig();
      if (isLocked(cfg)) return { ok: false, error: 'locked' };
      var incoming = req.answers && typeof req.answers === 'object' ? req.answers : {};
      return store.lock(function () {
        var p = authPlayer(req);
        if (!p) return { ok: false, error: 'not_signed_in' };
        var existing = answerMap(store.getAnswers(p.name));
        var inputs = {}, touchedQ = {};
        Object.keys(existing).forEach(function (id) { inputs[id] = existing[id].answer; });
        Object.keys(incoming).forEach(function (id) {
          var it = flat.items[id];
          if (!it) return;
          inputs[id] = cleanAnswer(incoming[id]);
          touchedQ[it.qid] = true;
        });
        var rows = [];
        Object.keys(touchedQ).forEach(function (qid) {
          var scored = S.scoreQuestion(flat.byQ[qid], inputs);
          S.itemsOf(flat.byQ[qid]).forEach(function (it) {
            var cur = existing[it.id], ans = inputs[it.id] || '', auto = scored[it.id].auto;
            if (!cur && !ans) return;
            if (cur && cur.answer === ans && Number(cur.auto) === auto) return;
            rows.push({ id: it.id, answer: ans, auto: auto, clearReviewed: !cur || cur.answer !== ans });
          });
        });
        if (rows.length) store.upsertAnswers(p.name, rows);
        store.touchPlayer(p.name, now().toISOString());
        return { ok: true, savedAt: now().toISOString(), changed: rows.length };
      });
    }

    function hostAuth(req) {
      var c = store.getConfig();
      var pass = String(c.hostPasscode || '');
      if (!pass) return { ok: false, error: 'no_passcode_set' };
      if (String(req.passcode || '') !== pass) return { ok: false, error: 'bad_passcode' };
      return null;
    }

    function hostData(req) {
      var bad = hostAuth(req);
      if (bad) return bad;
      return store.lock(function () { return buildHostData(); });
    }

    function buildHostData() {
      var players = store.getPlayers();
      var rows = store.getAnswers(null);
      var byPlayer = {};
      rows.forEach(function (r) { (byPlayer[r.player] = byPlayer[r.player] || []).push(r); });
      var picks = {};
      store.getPicks().forEach(function (k) { picks[k.player + '\u0000' + k.id] = k; });
      var finals = {}, answers = [], queue = [];
      Object.keys(byPlayer).forEach(function (player) {
        var inputs = {};
        byPlayer[player].forEach(function (r) { inputs[r.id] = r.answer; });
        var statuses = {};
        var qids = {};
        byPlayer[player].forEach(function (r) { if (flat.items[r.id]) qids[flat.items[r.id].qid] = true; });
        Object.keys(qids).forEach(function (qid) {
          var sc = S.scoreQuestion(flat.byQ[qid], inputs);
          Object.keys(sc).forEach(function (id) { statuses[id] = sc[id].status; });
        });
        byPlayer[player].forEach(function (r) {
          if (!flat.items[r.id]) return;
          var fin = r.reviewed !== null && r.reviewed !== undefined ? Number(r.reviewed) : Number(r.auto) || 0;
          var pk = picks[player + '\u0000' + r.id], credited = !!(pk && pk.credit !== null && pk.credit !== undefined);
          if (credited) fin = Number(pk.credit);   // the host's own credit beats the sheet and the auto-scorer
          finals[player + '\u0000' + r.id] = fin;
          var st = statuses[r.id] || 'blank';
          var reviewed = r.reviewed !== null && r.reviewed !== undefined;
          var entry = { p: player, i: r.id, a: r.answer, s: fin, st: credited ? 'credited' : reviewed ? 'reviewed' : st };
          if (credited) entry.c = Number(pk.credit);
          if (pk && pk.funny) entry.f = 1;
          answers.push(entry);
          if (!reviewed && !credited && (st === 'review' || st === 'fuzzy')) {
            queue.push({ player: player, id: r.id, answer: r.answer, status: st });
          }
        });
      });
      var names = players.map(function (p) { return p.name; });
      var cfgO = store.getConfig(), ov = parseOverrides(cfgO.overrides);
      var res = S.computeScores(key, names, finals, ov);
      var header = ['Player'].concat(key.rounds.map(function (r) { return r.name; }), ['Trivia total', 'Category prize points', 'Overall prize points', 'Rank']);
      var ordered = res.rows.slice().sort(function (a, b) { return a.rank - b.rank || a.player.localeCompare(b.player); });
      store.writeScores(header, ordered.map(function (r) {
        return [r.player].concat(r.rounds, [r.total, r.categoryPrize, r.overallPrize, r.rank]);
      }));
      var cfg = store.getConfig();
      var items = flat.order.map(function (id) {
        var it = flat.items[id];
        return { id: it.id, qid: it.qid, kind: it.kind, mode: it.mode, label: it.label, points: it.points, shown: it.shown, round: it.round };
      });
      var titles = ov.titles && typeof ov.titles === 'object' ? ov.titles : {};
      var keyOut = JSON.parse(JSON.stringify(key));
      keyOut.rounds.forEach(function (r) { if (r.award && titles['round:' + r.id]) r.award.name = String(titles['round:' + r.id]); });
      keyOut.overall.forEach(function (o) { if (titles['overall:' + o.place]) o.name = String(titles['overall:' + o.place]); });
      res.overall.forEach(function (o) { if (titles['overall:' + o.place]) o.name = String(titles['overall:' + o.place]); });
      return {
        ok: true, key: keyOut, items: items, players: names, answers: answers, queue: queue,
        scores: res.rows, categories: res.categories, overall: res.overall, overrides: ov,
        deadline: cfg.deadline || null, gameDate: cfg.gameDate || '', locked: isLocked(cfg),
      };
    }

    function parseOverrides(raw) {
      if (!raw) return {};
      try { var o = typeof raw === 'string' ? JSON.parse(raw) : raw; return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
    }

    // Host overrides: { award: 'round:<id>' | 'overall:<place>', winners: [names] | null (null = back to automatic) }
    function override(req) {
      var bad = hostAuth(req);
      if (bad) return bad;
      var award = String(req.award || ''), okAward = false;
      key.rounds.forEach(function (r) { if (r.award && award === 'round:' + r.id) okAward = true; });
      key.overall.forEach(function (o) { if (award === 'overall:' + o.place) okAward = true; });
      if (!okAward) return { ok: false, error: 'unknown_award' };
      var list = null;
      if (req.winners !== null && req.winners !== undefined) {
        if (!Array.isArray(req.winners)) return { ok: false, error: 'bad_winners' };
        var names = store.getPlayers().map(function (p) { return p.name; });
        list = req.winners.map(String).filter(function (n, i, a) { return names.indexOf(n) >= 0 && a.indexOf(n) === i; });
      }
      return store.lock(function () {
        var ov = parseOverrides(store.getConfig().overrides);
        if (list === null) delete ov[award]; else ov[award] = list;
        store.setOverrides(JSON.stringify(ov));
        return buildHostData();
      });
    }

    // Host renames an award title: { award: 'round:<id>' | 'overall:<place>', title: 'text' | '' (blank = back to the default) }
    function setTitle(req) {
      var bad = hostAuth(req);
      if (bad) return bad;
      var award = String(req.award || ''), okAward = false;
      key.rounds.forEach(function (r) { if (r.award && award === 'round:' + r.id) okAward = true; });
      key.overall.forEach(function (o) { if (award === 'overall:' + o.place) okAward = true; });
      if (!okAward) return { ok: false, error: 'unknown_award' };
      var title = String(req.title == null ? '' : req.title).replace(/\s+/g, ' ').trim().slice(0, 60);
      return store.lock(function () {
        var ov = parseOverrides(store.getConfig().overrides);
        var t = ov.titles && typeof ov.titles === 'object' && !Array.isArray(ov.titles) ? ov.titles : {};
        if (title) t[award] = title; else delete t[award];
        if (Object.keys(t).length) ov.titles = t; else delete ov.titles;
        store.setOverrides(JSON.stringify(ov));
        return buildHostData();
      });
    }

    function decisionValue(it, d) {
      if (d === 'accept') return it.points;
      if (d === 'half') return it.points / 2;
      if (d === 'reject') return 0;
      if (d === 'clear') return null;
      return undefined;
    }
    // Many decisions at once (group accept/reject): req.decisions = [{ player, id, decision }]
    function reviewMany(req) {
      var bad = hostAuth(req);
      if (bad) return bad;
      var list = Array.isArray(req.decisions) ? req.decisions.slice(0, 500) : null;
      if (!list) return { ok: false, error: 'bad_decisions' };
      for (var i = 0; i < list.length; i++) {
        var it = list[i] && flat.items[list[i].id];
        if (!it) return { ok: false, error: 'unknown_item' };
        if (decisionValue(it, list[i].decision) === undefined) return { ok: false, error: 'bad_decision' };
      }
      return store.lock(function () {
        list.forEach(function (x) { store.setReviewed(String(x.player), x.id, decisionValue(flat.items[x.id], x.decision)); });
        return buildHostData();
      });
    }

    // Host picks: custom credit and funny marks, kept in their own tab; the answers themselves are never edited.
    // req = { player, id, credit?: number|null, funny?: boolean }
    function pick(req) {
      var bad = hostAuth(req);
      if (bad) return bad;
      var it = flat.items[req.id];
      if (!it) return { ok: false, error: 'unknown_item' };
      var player = String(req.player || '');
      return store.lock(function () {
        var has = store.getAnswers(player).some(function (r) { return r.id === req.id; });
        if (!has) return { ok: false, error: 'no_answer' };
        var cur = null;
        store.getPicks().forEach(function (k) { if (k.player === player && k.id === req.id) cur = k; });
        var credit = cur ? cur.credit : null, funny = cur ? !!cur.funny : false;
        if (req.credit !== undefined) {
          if (req.credit === null) credit = null;
          else {
            var n = Number(req.credit);
            if (!isFinite(n)) return { ok: false, error: 'bad_credit' };
            credit = Math.round(Math.max(0, Math.min(it.points, n)) * 100) / 100;
          }
        }
        if (req.funny !== undefined) funny = !!req.funny;
        store.setPick(player, req.id, credit, funny);
        return buildHostData();
      });
    }

    function review(req) {
      var bad = hostAuth(req);
      if (bad) return bad;
      var it = flat.items[req.id];
      if (!it) return { ok: false, error: 'unknown_item' };
      var v;
      if (req.decision === 'accept') v = it.points;
      else if (req.decision === 'half') v = it.points / 2;
      else if (req.decision === 'reject') v = 0;
      else if (req.decision === 'clear') v = null;
      else return { ok: false, error: 'bad_decision' };
      return store.lock(function () {
        store.setReviewed(String(req.player), req.id, v);
        return buildHostData();
      });
    }

    function handle(req) {
      try {
        switch (req && req.action) {
          case 'config': return config();
          case 'join': return join(req);
          case 'save': return save(req);
          case 'hostData': return hostData(req);
          case 'review': return review(req);
          case 'override': return override(req);
          case 'setTitle': return setTitle(req);
          case 'pick': return pick(req);
          case 'reviewMany': return reviewMany(req);
          default: return { ok: false, error: 'unknown_action' };
        }
      } catch (e) {
        return { ok: false, error: 'server_error', detail: String(e && e.message || e) };
      }
    }
    return { handle: handle, recalc: buildHostData };
  }

  return { create: create, cleanName: cleanName, nameKey: nameKey };
});
