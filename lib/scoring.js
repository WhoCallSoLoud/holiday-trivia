// Scoring rules. Shared by the dev server and the Google Apps Script build.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./match.js'));
  else root.TriviaScoring = factory(root.TriviaMatch);
})(this, function (M) {
  'use strict';

  // Every scorable unit of a question. Item ids are also the ids of the Answers sheet rows.
  //   rXqY            main answer            rXqY.b          bonus
  //   rXqY.1 / .2     parts (unordered)      rXqY.title / .artist   Name That Tune
  function itemsOf(q) {
    var items = [], base;
    if (q.type === 'tune') {
      items.push({ id: q.id + '.title', qid: q.id, kind: 'title', mode: 'text', label: 'Song title', points: q.points / 2, answers: [q.title].concat(q.acceptTitle || []), shown: q.title });
      items.push({ id: q.id + '.artist', qid: q.id, kind: 'artist', mode: 'text', label: 'Artist', points: q.points / 4, answers: [q.artist].concat(q.acceptArtist || []), shown: q.artist });
      items.push({ id: q.id + '.composer', qid: q.id, kind: 'composer', mode: 'text', label: 'Composer', points: q.points / 4, answers: [q.composer].concat(q.acceptComposer || []), shown: q.composer });
    } else if (q.parts) {
      q.parts.forEach(function (p, i) {
        items.push({ id: q.id + '.' + (i + 1), qid: q.id, kind: 'part', mode: 'text', label: p.label, points: q.points / q.parts.length, answers: [p.answer], shown: p.answer, group: true });
      });
    } else if (q.type === 'choice') {
      items.push({ id: q.id, qid: q.id, kind: 'main', mode: 'choice', label: 'Answer', points: q.points, correct: q.answer, shown: q.answer });
    } else {
      base = { id: q.id, qid: q.id, kind: q.type === 'emoji' ? 'emoji' : 'main', mode: 'text', label: q.type === 'emoji' ? 'Title' : 'Answer', points: q.points, answers: [q.answer].concat(q.accept || []), shown: q.answer };
      if (q.partial) base.partial = q.partial;
      if (q.list) base.list = q.list;
      if (q.type !== 'emoji' && /\band\b|,/.test(q.answer)) base.set = true;
      items.push(base);
    }
    if (q.bonus) {
      items.push({ id: q.id + '.b', qid: q.id, kind: 'bonus', mode: 'text', label: 'Bonus', points: q.bonus.points,
        answers: [q.bonus.answer].concat(q.bonus.accept || []), shown: q.bonus.answer,
        set: /\band\b|,/.test(q.bonus.answer) });
    }
    return items;
  }

  // "Name the three gifts": count how many of the listed items appear; tiers map count -> points.
  function scoreList(item, input) {
    var targets = item.list.items, used = {}, count = 0, fuzzy = false;
    String(input).split(/,|;|&|\+|\band\b/i).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (g) {
      var hit = -1, res = 'none', j;
      for (j = 0; j < targets.length; j++) {
        if (used[j]) continue;
        var r = M.matchOne(g, targets[j]);
        if (r === 'exact') { hit = j; res = r; break; }
        if (r === 'fuzzy' && hit < 0) { hit = j; res = r; }
      }
      if (hit >= 0) { used[hit] = true; count++; if (res === 'fuzzy') fuzzy = true; }
    });
    if (count < targets.length) { // no separators ("gold frankincense myrrh"): look word by word
      var words = M.normalize(input).split(' '), c2 = 0, f2 = false;
      targets.forEach(function (t) {
        var best = 'none';
        words.forEach(function (w) { var r = M.matchOne(w, t); if (r === 'exact') best = 'exact'; else if (r === 'fuzzy' && best === 'none') best = 'fuzzy'; });
        if (best !== 'none') { c2++; if (best === 'fuzzy') f2 = true; }
      });
      if (c2 > count) { count = c2; fuzzy = f2; }
    }
    var pts = 0;
    Object.keys(item.list.tiers).forEach(function (n) { if (count >= Number(n) && item.list.tiers[n] > pts) pts = item.list.tiers[n]; });
    if (count >= targets.length) return { auto: pts, status: fuzzy ? 'fuzzy' : 'correct' };
    if (pts > 0) return { auto: pts, status: fuzzy ? 'fuzzy' : 'partial' };
    return { auto: 0, status: 'review' };
  }

  function scoreText(item, input) {
    if (item.list) return scoreList(item, input);
    var r = item.set ? M.matchSet(input, item.answers[0]) : 'none';
    if (r === 'none') r = M.match(input, item.answers);
    if (r === 'exact') return { auto: item.points, status: 'correct' };
    if (r === 'fuzzy') return { auto: item.points, status: 'fuzzy' };
    if (item.partial && M.match(input, item.partial.accept) !== 'none') return { auto: item.partial.points, status: 'partial' };
    return { auto: 0, status: 'review' };
  }

  // inputs: { itemId: string }. Returns { itemId: { auto, status } } for every item of q.
  function scoreQuestion(q, inputs) {
    var items = itemsOf(q), out = {};
    var grouped = items.filter(function (i) { return i.group; });
    items.forEach(function (it) {
      var v = inputs[it.id] == null ? '' : String(inputs[it.id]).trim();
      if (!v) { out[it.id] = { auto: 0, status: 'blank' }; return; }
      if (it.mode === 'choice') {
        var ok = v.toUpperCase() === it.correct;
        out[it.id] = { auto: ok ? it.points : 0, status: ok ? 'correct' : 'wrong' };
      } else if (!it.group) {
        out[it.id] = scoreText(it, v);
      }
    });
    if (grouped.length) {
      // Unordered parts: each input may match any not-yet-used part. Exact matches claim first.
      var used = {}, res = {};
      ['exact', 'fuzzy'].forEach(function (want) {
        grouped.forEach(function (slot) {
          if (res[slot.id]) return;
          var v = String(inputs[slot.id] == null ? '' : inputs[slot.id]).trim();
          if (!v) return;
          for (var k = 0; k < grouped.length; k++) {
            var target = grouped[k];
            if (used[target.id]) continue;
            if (M.matchOne(v, target.answers[0]) === want) {
              used[target.id] = true;
              res[slot.id] = { auto: slot.points, status: want === 'exact' ? 'correct' : 'fuzzy' };
              return;
            }
          }
        });
      });
      grouped.forEach(function (slot) {
        var v = String(inputs[slot.id] == null ? '' : inputs[slot.id]).trim();
        out[slot.id] = !v ? { auto: 0, status: 'blank' } : (res[slot.id] || { auto: 0, status: 'review' });
      });
    }
    return out;
  }

  function flattenKey(key) {
    var items = {}, byQ = {}, order = [];
    key.rounds.forEach(function (r, ri) {
      r.questions.forEach(function (q) {
        byQ[q.id] = q;
        itemsOf(q).forEach(function (it) { it.round = ri; items[it.id] = it; order.push(it.id); });
      });
    });
    return { items: items, byQ: byQ, order: order };
  }

  // finals: { "player\u0000itemId": number }
  function computeScores(key, players, finals, overrides) {
    var flat = flattenKey(key);
    var rows = players.map(function (name) {
      var rounds = key.rounds.map(function () { return 0; });
      flat.order.forEach(function (id) {
        var v = finals[name + '\u0000' + id];
        if (v) rounds[flat.items[id].round] += v;
      });
      var total = rounds.reduce(function (a, b) { return a + b; }, 0);
      return { player: name, rounds: rounds, total: total, categoryPrize: 0, overallPrize: 0, rank: 0 };
    });

    // Standard competition ranking (1, 1, 3). Ties share the place and the full prize.
    var sorted = rows.slice().sort(function (a, b) { return b.total - a.total; });
    sorted.forEach(function (p, i) { p.rank = (i > 0 && sorted[i - 1].total === p.total) ? sorted[i - 1].rank : i + 1; });
    var byName = {};
    rows.forEach(function (p) { byName[p.player] = p; });
    overrides = overrides || {};
    function forced(k) { // the host's manual winners for an award, or null for automatic
      var l = overrides[k];
      if (!Array.isArray(l)) return null;
      return l.filter(function (n) { return byName[n]; }).map(function (n) { return byName[n]; });
    }

    // Overall places first. The host can replace the winners of any place.
    var overall = key.overall.map(function (o) {
      var f = forced('overall:' + o.place);
      var winners = f || rows.filter(function (p) { return p.rank === o.place && p.total > 0; });
      winners.forEach(function (p) { p.overallPrize += o.points; });
      return { place: o.place, name: o.name, points: o.points, manual: !!f, winners: winners.map(function (p) { return { player: p.player, total: p.total }; }) };
    });

    // One award per player: an overall place beats a round award, and a player takes at most
    // one round award (earliest round first). A round award passes to the best remaining scorer.
    // Ties for the top round score (> 0) share the full prize.
    var won = {};
    rows.forEach(function (p) { if (p.overallPrize > 0) won[p.player] = true; });
    var categories = key.rounds.map(function (r, ri) {
      if (!r.award) return null;
      var f = forced('round:' + r.id), winners, top = 0;
      if (f) {
        winners = f;
        winners.forEach(function (p) { if (p.rounds[ri] > top) top = p.rounds[ri]; });
      } else {
        var pool = rows.filter(function (p) { return !won[p.player]; });
        pool.forEach(function (p) { if (p.rounds[ri] > top) top = p.rounds[ri]; });
        winners = top > 0 ? pool.filter(function (p) { return p.rounds[ri] === top; }) : [];
      }
      winners.forEach(function (p) { p.categoryPrize += r.award.points; won[p.player] = true; });
      return { roundId: r.id, round: ri, award: r.award.name, points: r.award.points, score: top, manual: !!f, winners: winners.map(function (p) { return p.player; }) };
    });

    return { rows: rows, categories: categories.filter(Boolean), overall: overall };
  }

  return { itemsOf: itemsOf, scoreQuestion: scoreQuestion, flattenKey: flattenKey, computeScores: computeScores };
});
