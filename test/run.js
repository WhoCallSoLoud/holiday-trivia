'use strict';
const assert = require('assert');
const path = require('path');
const M = require('../lib/match.js');
const S = require('../lib/scoring.js');
const Core = require('../lib/core.js');
const key = require('../questions.json');
const createStore = require('../dev/memory-store.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const q = (id) => { for (const r of key.rounds) for (const x of r.questions) if (x.id === id) return x; };

t('normalize ignores case/punct/accents/the', () => {
  assert.strictEqual(M.normalize('  The  Nutcracker-Suite! '), 'nutcracker suite');
  assert.strictEqual(M.normalize('Café Noël'), 'cafe noel');
  assert.strictEqual(M.normalize("Gimbel's"), 'gimbels');
  assert.strictEqual(M.normalize('A Charlie Brown Christmas'), 'charlie brown christmas');
});
t('typo tolerance scales with length, never for numbers', () => {
  assert.strictEqual(M.matchOne('Turkye', 'Turkey'), 'fuzzy');
  assert.strictEqual(M.matchOne('Spai', 'Spain'), 'fuzzy');
  assert.strictEqual(M.matchOne('Rose McIvor', 'Rose McIver'), 'fuzzy');
  assert.strictEqual(M.matchOne('12', '13'), 'none');
  assert.strictEqual(M.matchOne('Mary', 'Marv'), 'fuzzy'); // flagged for host review
  assert.strictEqual(M.matchOne('Kay', 'Kai'), 'none');
});

const sc = (id, inputs) => S.scoreQuestion(q(id), inputs);
t('choice scoring + bonus', () => {
  let r = sc('r2q1', { r2q1: 'a', 'r2q1.b': 'joel poinsett' });
  assert.strictEqual(r.r2q1.auto, 1); assert.strictEqual(r['r2q1.b'].auto, 0.5);
  r = sc('r2q1', { r2q1: 'B' });
  assert.strictEqual(r.r2q1.auto, 0); assert.strictEqual(r.r2q1.status, 'wrong'); assert.strictEqual(r['r2q1.b'].status, 'blank');
});
t('text answer alternates and numbers', () => {
  assert.strictEqual(sc('r1q2', { r1q2: '8' }).r1q2.auto, 1);
  assert.strictEqual(sc('r1q2', { r1q2: 'eight' }).r1q2.auto, 1);
  assert.strictEqual(sc('r3q3', { r3q3: '7' }).r3q3.auto, 1);
  assert.strictEqual(sc('r3q3', { r3q3: 'six' }).r3q3.status, 'review');
});
t('unordered list bonus (Donner and Blitzen)', () => {
  const b = (v) => sc('r1q2', { 'r1q2.b': v })['r1q2.b'];
  assert.strictEqual(b('Blitzen and Donner').auto, 0.5);
  assert.strictEqual(b('donner, blitzen').auto, 0.5);
  assert.strictEqual(b('Donder & Blitzen').status, 'fuzzy');
  assert.strictEqual(b('Donner').auto, 0);
});
t('multi-part (Home Alone) is ½ each and order-free', () => {
  let r = sc('r4q3', { 'r4q3.1': 'Marv', 'r4q3.2': 'Harry' });
  assert.strictEqual(r['r4q3.1'].auto + r['r4q3.2'].auto, 1);
  r = sc('r4q3', { 'r4q3.1': 'Harry', 'r4q3.2': 'Harry' });
  assert.strictEqual(r['r4q3.1'].auto + r['r4q3.2'].auto, 0.5);
});
t('Name That Tune: 1 title, ½ artist, ½ composer', () => {
  let r = sc('r5q1', { 'r5q1.title': 'white christmas', 'r5q1.artist': 'otis redding', 'r5q1.composer': 'Irving Berlin' });
  assert.deepStrictEqual([r['r5q1.title'].auto, r['r5q1.artist'].auto, r['r5q1.composer'].auto], [1, 0.5, 0.5]);
  r = sc('r5q1', { 'r5q1.title': 'White Christmas', 'r5q1.artist': 'Irving Berlin', 'r5q1.composer': 'Otis Redding' }); // swapped
  assert.deepStrictEqual([r['r5q1.title'].auto, r['r5q1.artist'].auto, r['r5q1.composer'].auto], [1, 0, 0]);
  r = sc('r5q3', { 'r5q3.title': 'Little Drummer Boy', 'r5q3.artist': 'Bowie', 'r5q3.composer': 'Harry Simeone' });
  assert.strictEqual(r['r5q3.title'].auto + r['r5q3.artist'].auto + r['r5q3.composer'].auto, 2);
  r = sc('r5q7', { 'r5q7.composer': 'traditional' });
  assert.strictEqual(r['r5q7.composer'].auto, 0.5);
  r = sc('r5q1', { 'r5q1.title': 'Jingle Bells', 'r5q1.artist': '' });
  assert.strictEqual(r['r5q1.title'].status, 'review'); assert.strictEqual(r['r5q1.artist'].status, 'blank');
});
t('emoji: exact full credit, close goes to review', () => {
  assert.strictEqual(sc('r6q4', { r6q4: 'frosty the snowman!' }).r6q4.auto, 1);
  assert.strictEqual(sc('r6q2', { r6q2: 'Charlie Brown Christmas' }).r6q2.auto, 1);
  assert.strictEqual(sc('r6q1', { r6q1: 'Rudolph' }).r6q1.status, 'review');
});
t('Sweden: other Scandinavian countries earn ½', () => {
  assert.strictEqual(sc('r3q6', { r3q6: 'Norway' }).r3q6.auto, 0.5);
  assert.strictEqual(sc('r3q6', { r3q6: 'sweden' }).r3q6.auto, 1);
});
t('Cold Hard Facts: six multiple-choice questions A D B C B C, each with a ½ fun-fact bonus', () => {
  const r2 = key.rounds[1];
  assert.deepStrictEqual([r2.name, r2.id, r2.number, r2.questions.length], ['Cold Hard Facts', 'cold-hard-facts', 2, 6]);
  assert.deepStrictEqual(r2.questions.map((x) => x.answer), ['A', 'D', 'B', 'C', 'B', 'C']);
  r2.questions.forEach((x) => { assert.strictEqual(x.type, 'choice'); assert.strictEqual(x.options.length, 4); assert.strictEqual(x.bonus.points, 0.5); });
  assert.deepStrictEqual(r2.questions[0].options, ['Mexico', 'Brazil', 'Norway', 'Italy']);   // the doc's exact choice order
  assert.deepStrictEqual(r2.questions[5].options, ['5.5°', '15.5°', '23.5°', '45.5°']);
  const b = (id, v) => sc(id, { [id + '.b']: v })[id + '.b'];
  assert.strictEqual(b('r2q2', 'ultraviolet').auto, 0.5); assert.strictEqual(b('r2q2', 'UV light').auto, 0.5);
  assert.strictEqual(b('r2q3', 'Golden yellow').auto, 0.5); assert.strictEqual(b('r2q3', 'yellow').auto, 0.5);
  assert.strictEqual(b('r2q4', 'higher').auto, 0.5); assert.strictEqual(b('r2q4', 'lower').auto, 0);
  assert.strictEqual(b('r2q5', 'Aurora australis').auto, 0.5); assert.strictEqual(b('r2q5', 'southern lights').auto, 0.5);
  assert.strictEqual(b('r2q6', 'January').auto, 0.5); assert.strictEqual(b('r2q6', 'july').auto, 0);
  assert.strictEqual(sc('r2q3', { r2q3: 'b' }).r2q3.auto, 1); assert.strictEqual(sc('r2q3', { r2q3: 'D' }).r2q3.auto, 0);
});
t('Round 4 is Reel Deal; Christmas Prince question (Aldovia) and McIver bonus', () => {
  assert.strictEqual(key.rounds[3].name, 'Reel Deal');
  const r = sc('r4q4', { r4q4: 'c', 'r4q4.b': 'rose mciver' });
  assert.strictEqual(r.r4q4.auto + r['r4q4.b'].auto, 1.5);
});
t('Clip 6 is Last Christmas by Wham! (George Michael)', () => {
  const q = key.rounds[4].questions[5];
  assert.strictEqual(q.title, 'Last Christmas');
  const r = sc('r5q6', { 'r5q6.title': 'last christmas', 'r5q6.artist': 'Wham!', 'r5q6.composer': 'George Michael' });
  assert.strictEqual(r['r5q6.title'].auto + r['r5q6.artist'].auto + r['r5q6.composer'].auto, 2);
  assert.strictEqual(sc('r5q6', { 'r5q6.artist': 'George Michael' })['r5q6.artist'].auto, 0.5);
});
t('Bonus Question 1 (Bethlehem) and Bonus Question 2 (Twelve Days, 5 points, no wager)', () => {
  const bonus = key.rounds[6];
  assert.strictEqual(bonus.name, 'Bonus Questions'); assert.strictEqual(bonus.questions.length, 2);
  assert.strictEqual(sc('r7q1', { r7q1: 'The Moravian Church', 'r7q1.b': 'Zinzendorf' }).r7q1.auto, 1);
  const d = (v) => sc('r7q2', { r7q2: v }).r7q2;
  assert.strictEqual(q('r7q2').points, 5); assert.strictEqual(d('364').auto, 5);
  assert.strictEqual(d('three hundred sixty-four').auto, 5);
  assert.strictEqual(d('363').auto, 0); assert.strictEqual(d('363').status, 'review');
  const all = JSON.stringify(key).toLowerCase();
  ['wager', 'tiebreak', 'tie-break', 'closest guess'].forEach((w) => assert.ok(!all.includes(w), 'leftover: ' + w));
});
t('max points per round', () => {
  const tot = key.rounds.map((r) => r.questions.reduce((a, x) => a + S.itemsOf(x).reduce((b, i) => b + i.points, 0), 0));
  assert.deepStrictEqual(tot, [7, 9, 6, 7.5, 16, 6, 6.5]);
});

// ---- ceremony maths --------------------------------------------------------
const fin = (o) => { const f = {}; Object.keys(o).forEach((p) => Object.keys(o[p]).forEach((id) => { f[p + '\u0000' + id] = o[p][id]; })); return f; };
t('round awards: ties share +20, bonus has no award, an empty round has no winner', () => {
  const r = S.computeScores(key, ['A', 'B', 'C'], fin({ A: { r1q1: 1, r1q5: 1, r7q1: 1 }, B: { r1q1: 1, r1q5: 1 }, C: { r3q1: 1 } }));
  assert.strictEqual(r.categories.length, 6);
  // everyone here is on the podium (or below with 0), so podium places take priority over round awards
  assert.deepStrictEqual(r.categories.find((c) => c.roundId === 'movies').winners, []);
});
t('one award per player: podium beats a round award, which passes down; one round award each', () => {
  const P = ['A', 'B', 'C', 'D', 'E'];
  // A, B, C are the top three overall; D and E have lower totals.
  const r = S.computeScores(key, P, fin({
    A: { r1q1: 1, r1q5: 1, r1q6: 1, r3q1: 1 }, B: { r1q1: 1, r1q5: 1, r1q6: 1 }, C: { r1q1: 1, r1q5: 1 },
    D: { r1q1: 1 }, E: { r3q1: 1 },
  }));
  const w = (id) => r.categories.find((c) => c.roundId === id).winners;
  assert.deepStrictEqual(r.overall.map((o) => o.winners.map((x) => x.player)), [['A'], ['B'], ['C']]);
  assert.deepStrictEqual(w('santa-lore'), ['D']);        // A, B, C are on the podium; D is next best
  assert.deepStrictEqual(w('around-the-world'), ['E']);  // A (podium) skipped
  // nobody holds two awards
  r.rows.forEach((x) => assert.ok((x.categoryPrize > 0) + (x.overallPrize > 0) <= 1 && x.categoryPrize <= 20));
  assert.strictEqual(r.rows.find((x) => x.player === 'D').categoryPrize, 20);
});
t('overall prizes: ties share the place; ranking ignores prize points', () => {
  let r = S.computeScores(key, ['A', 'B', 'C', 'D'], fin({ A: { r1q1: 1, r1q5: 1 }, B: { r1q1: 1, r1q5: 1 }, C: { r1q1: 1 }, D: {} }));
  assert.deepStrictEqual(r.rows.map((x) => [x.player, x.rank]).sort(), [['A', 1], ['B', 1], ['C', 3], ['D', 4]]);
  assert.deepStrictEqual(r.overall.map((o) => o.winners.map((w) => w.player)), [['A', 'B'], [], ['C']]);
  assert.strictEqual(r.rows.find((x) => x.player === 'A').overallPrize, 50);
  assert.strictEqual(r.rows.find((x) => x.player === 'C').overallPrize, 30);
  assert.strictEqual(r.rows.find((x) => x.player === 'D').overallPrize, 0);
});

t('host overrides replace winners, award the prize, and ignore unknown names', () => {
  const P = ['A', 'B', 'C', 'D'];
  const f = fin({ A: { r1q1: 1, r1q5: 1 }, B: { r1q1: 1 }, C: {}, D: {} });
  const r = S.computeScores(key, P, f, { 'overall:1': ['C', 'Nobody'], 'round:santa-lore': ['D', 'B'] });
  assert.deepStrictEqual(r.overall[0].winners.map((x) => x.player), ['C']);
  assert.strictEqual(r.overall[0].manual, true);
  assert.deepStrictEqual(r.categories.find((c) => c.roundId === 'santa-lore').winners, ['D', 'B']);
  assert.strictEqual(r.rows.find((x) => x.player === 'C').overallPrize, 50);
  assert.strictEqual(r.rows.find((x) => x.player === 'A').overallPrize, 0);
  assert.strictEqual(r.rows.find((x) => x.player === 'D').categoryPrize, 20);
  assert.strictEqual(r.rows.find((x) => x.player === 'A').rank, 1); // ranking is untouched
  assert.deepStrictEqual(S.computeScores(key, P, f, { 'round:santa-lore': [] }).categories[0].winners, []);
});

// ---- API flow ---------------------------------------------------------------
t('API: join, save, reload, name clash, review, lock', () => {
  let nowMs = Date.parse('2026-12-10T12:00:00Z');
  const store = createStore({ hostPasscode: 'pw', deadline: '2026-12-15T00:00:00Z' });
  const api = Core.create(key, store, () => new Date(nowMs));
  const T1 = 'a'.repeat(24), T2 = 'b'.repeat(24);
  assert.strictEqual(api.handle({ action: 'config' }).locked, false);
  assert.strictEqual(api.handle({ action: 'join', name: 'Ann', token: T1 }).ok, true);
  assert.strictEqual(api.handle({ action: 'join', name: ' ann ', token: T2 }).error, 'name_taken');
  assert.strictEqual(api.handle({ action: 'join', name: 'Ann', token: T1 }).ok, true);
  assert.strictEqual(api.handle({ action: 'save', name: 'Ann', token: T2, answers: { r1q1: 'x' } }).error, 'not_signed_in');
  assert.strictEqual(api.handle({ action: 'save', name: 'Ann', token: T1, answers: { r1q1: 'gene autry', r1q5: 'Portugal', 'r5q1.title': 'White Christmas', nope: 'x' } }).ok, true);
  api.handle({ action: 'join', name: 'Bob', token: T2 });
  api.handle({ action: 'save', name: 'Bob', token: T2, answers: { r1q1: 'Gene Autrey', r1q4: 'C' } });
  const back = api.handle({ action: 'join', name: 'Ann', token: T1 });
  assert.deepStrictEqual(back.answers, { r1q1: 'gene autry', r1q5: 'Portugal', 'r5q1.title': 'White Christmas' });
  assert.strictEqual(api.handle({ action: 'hostData', passcode: 'nope' }).error, 'bad_passcode');
  let h = api.handle({ action: 'hostData', passcode: 'pw' });
  assert.strictEqual(h.ok, true);
  assert.deepStrictEqual(h.queue.map((x) => x.player + ':' + x.id + ':' + x.status).sort(), ['Ann:r1q5:review', 'Bob:r1q1:fuzzy']);
  assert.strictEqual(h.scores.find((s) => s.player === 'Ann').total, 2);
  // host rejects Bob's typo answer, accepts Ann's Portugal
  api.handle({ action: 'review', passcode: 'pw', player: 'Bob', id: 'r1q1', decision: 'reject' });
  h = api.handle({ action: 'review', passcode: 'pw', player: 'Ann', id: 'r1q5', decision: 'accept' });
  assert.strictEqual(api.handle({ action: 'override', passcode: 'bad', award: 'overall:1', winners: ['Bob'] }).error, 'bad_passcode');
  assert.strictEqual(api.handle({ action: 'override', passcode: 'pw', award: 'overall:9', winners: ['Bob'] }).error, 'unknown_award');
  assert.strictEqual(api.handle({ action: 'reviewMany', passcode: 'pw', decisions: [{ player: 'Bob', id: 'nope', decision: 'accept' }] }).error, 'unknown_item');
  assert.strictEqual(api.handle({ action: 'reviewMany', passcode: 'bad', decisions: [] }).error, 'bad_passcode');
  const rm = api.handle({ action: 'reviewMany', passcode: 'pw', decisions: [{ player: 'Bob', id: 'r1q1', decision: 'accept' }, { player: 'Ann', id: 'r1q5', decision: 'reject' }] });
  assert.strictEqual(rm.ok, true); assert.strictEqual(rm.queue.length, 0);
  assert.strictEqual(api.handle({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r4q3.1', credit: 1 }).error, 'no_answer');
  assert.strictEqual(api.handle({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q5', credit: 'x' }).error, 'bad_credit');
  const before = api.handle({ action: 'hostData', passcode: 'pw' }).scores.find((x) => x.player === 'Ann').total;
  const pk = api.handle({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q5', credit: 0.5, funny: true });
  const pa = pk.answers.find((x) => x.p === 'Ann' && x.i === 'r1q5');
  assert.deepStrictEqual([pa.s, pa.c, pa.f, pa.st], [0.5, 0.5, 1, 'credited']);
  assert.strictEqual(api.handle({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q5', credit: 9 }).answers.find((x) => x.p === 'Ann' && x.i === 'r1q5').s, 1); // capped at the item's points
  assert.strictEqual(api.handle({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q5', funny: false }).answers.find((x) => x.p === 'Ann' && x.i === 'r1q5').f, undefined); // credit kept
  const pc = api.handle({ action: 'pick', passcode: 'pw', player: 'Ann', id: 'r1q5', credit: null });
  assert.strictEqual(pc.answers.find((x) => x.p === 'Ann' && x.i === 'r1q5').c, undefined);
  assert.deepStrictEqual(store.getPicks(), []);
  const ov = api.handle({ action: 'override', passcode: 'pw', award: 'overall:1', winners: ['Bob', 'Zed'] });
  assert.deepStrictEqual(ov.overall[0].winners.map((x) => x.player), ['Bob']);
  assert.deepStrictEqual(ov.overrides, { 'overall:1': ['Bob'] });
  assert.deepStrictEqual(api.handle({ action: 'override', passcode: 'pw', award: 'overall:1', winners: null }).overrides, {});
  // host renames award titles (round and overall); blank goes back to the default; winners overrides are unaffected
  assert.strictEqual(api.handle({ action: 'setTitle', passcode: 'bad', award: 'round:cold-hard-facts', title: 'X' }).error, 'bad_passcode');
  assert.strictEqual(api.handle({ action: 'setTitle', passcode: 'pw', award: 'round:nope', title: 'X' }).error, 'unknown_award');
  const rt = api.handle({ action: 'setTitle', passcode: 'pw', award: 'round:cold-hard-facts', title: '  Frosty   Genius ' });
  assert.strictEqual(rt.key.rounds[1].award.name, 'Frosty Genius');
  const ot = api.handle({ action: 'setTitle', passcode: 'pw', award: 'overall:1', title: 'Grand Champion' });
  assert.strictEqual(ot.overall[0].name, 'Grand Champion'); assert.strictEqual(ot.key.overall[0].name, 'Grand Champion');
  assert.strictEqual(ot.key.rounds[1].award.name, 'Frosty Genius');
  assert.notStrictEqual(key.rounds[1].award.name, 'Frosty Genius'); // the answer key itself is not mutated
  api.handle({ action: 'override', passcode: 'pw', award: 'overall:1', winners: ['Bob'] });
  assert.strictEqual(api.handle({ action: 'hostData', passcode: 'pw' }).overall[0].name, 'Grand Champion');
  api.handle({ action: 'override', passcode: 'pw', award: 'overall:1', winners: null });
  api.handle({ action: 'setTitle', passcode: 'pw', award: 'overall:1', title: '' });
  const rs = api.handle({ action: 'setTitle', passcode: 'pw', award: 'round:cold-hard-facts', title: '' });
  assert.strictEqual(rs.key.rounds[1].award.name, 'Snow-It-All'); assert.deepStrictEqual(rs.overrides, {});
  assert.strictEqual(h.queue.length, 0);
  assert.strictEqual(h.scores.find((s) => s.player === 'Ann').total, 3);
  assert.strictEqual(h.scores.find((s) => s.player === 'Bob').total, 1); // r1q4 C correct, r1q1 rejected
  // editing the answer clears the old decision
  api.handle({ action: 'save', name: 'Ann', token: T1, answers: { r1q5: 'Italy' } });
  assert.strictEqual(api.handle({ action: 'hostData', passcode: 'pw' }).queue.length, 1);
  // sheet edit: host overrides reviewed directly
  store.setReviewed('Ann', 'r1q5', 1);
  assert.strictEqual(api.handle({ action: 'hostData', passcode: 'pw' }).queue.length, 0);
  assert.ok(store.db.scores.rows.length === 2);
  // deadline passes
  nowMs = Date.parse('2026-12-15T00:00:01Z');
  assert.strictEqual(api.handle({ action: 'config' }).locked, true);
  assert.strictEqual(api.handle({ action: 'save', name: 'Ann', token: T1, answers: { r1q1: 'z' } }).error, 'locked');
  assert.strictEqual(api.handle({ action: 'join', name: 'Cat', token: 'c'.repeat(24) }).error, 'locked');
  assert.strictEqual(api.handle({ action: 'join', name: 'Ann', token: T1 }).locked, true); // can still view
});
t('public questions file contains no answers', () => {
  const txt = require('fs').readFileSync(path.join(__dirname, '../public/questions.public.json'), 'utf8');
  ['Gene Autry', 'Joel Poinsett', 'McIver', 'Shoup', 'Otis Redding', 'Gimbels', 'Zinzendorf', '364', '"answer"', '"accept"', '"note"'].forEach((s) => {
    assert.ok(!txt.includes(s), 'leaked: ' + s);
  });
});
console.log(`\n${n} tests passed`);
