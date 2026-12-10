#!/usr/bin/env node
// Converts questions-source.md (Markdown export of the question doc) into
//   questions.json            full key (answers, accepted spellings, notes): host + server only
//   public/questions.public.json   same questions with every answer stripped: what players load
//
// v2: Round 2 is Cold Hard Facts, Round 4 is Reel Deal, and the closing section is two bonus questions
// (Bethlehem, PA and The Twelve Days of Christmas, 5 points, no betting). There are no tiebreakers.
//
// Usage: node scripts/build-questions.js
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

// ---- Round metadata (order here = order in the game) ----------------------
const ROUNDS = [
  { doc: /^Round 1:/,  id: 'santa-lore',       name: 'Santa Lore',               color: '#C41311', fg: '#F5EBD7', award: "Santa's Right-Hand Elf" },
  { doc: /^Round 2:/,  id: 'cold-hard-facts',  name: 'Cold Hard Facts',          color: '#A9C7D6', fg: '#390C1E', award: 'Snow-It-All' },
  { doc: /^Round 3:/,  id: 'around-the-world', name: 'Around the World',         color: '#849585', fg: '#390C1E', award: 'Jet-Setting Reindeer' },
  { doc: /^Round 4:/,  id: 'movies',           name: 'Reel Deal',                color: '#E5B1AE', fg: '#390C1E', award: 'Hallmark Hall of Famer' },
  { doc: /^Round 5:/,  id: 'name-that-tune',   name: 'Name That Tune',           color: '#4A6573', fg: '#F5EBD7', award: 'Carol Captain' },
  { doc: /^Round 6:/,  id: 'emoji',            name: 'Emoji Christmas Specials', color: '#F0D58C', fg: '#390C1E', award: 'Emoji Elf' },
  { doc: /^Bonus Question:/, extra: /^Bonus Question 2:/, id: 'bonus', name: 'Bonus Questions', color: '#2F4A3A', fg: '#F5EBD7', award: null },
];
const OVERALL = [
  { place: 1, name: 'Star on the Tree', points: 50 },
  { place: 2, name: 'Silver Bell',      points: 40 },
  { place: 3, name: 'Candy Cane',       points: 30 },
];
const CATEGORY_POINTS = 20;

// ---- Hand-maintained extras (alternate spellings etc.), keyed by item id ----
// Item ids: rXqY (main), rXqY.b (bonus), rXqY.1/.2 (parts), rXqY.title / .artist (tune)
const ACCEPT = {
  'r1q1': ['Autry'],
  'r1q2': ['8'],
  'r1q2.b': ['Donner Blitzen', 'Donder and Blitzen'],
  'r1q3.b': ['Demre'],
  'r2q1.b': ['Poinsett', 'Joel R. Poinsett', 'Joel Roberts Poinsett'],
  'r2q2.b': ['UV', 'UV light', 'Ultra violet'],
  'r2q3.b': ['Golden', 'Yellow', 'Gold', 'Yellow gold'],
  'r2q4.b': ['Higher ratio', 'Higher than that', 'Greater'],
  'r2q5.b': ['Australis', 'Southern lights', 'Aurora Austalis'],
  'r2q6.b': ['Jan', 'Early January'],
  'r3q1': ['Kentucky Fried Chicken'],
  'r3q3': ['7'],
  'r3q4': ['Posadas'],
  'r3q6': [],
  'r4q1': ['Jelly of the Month Club', 'Jelly of the Month', 'Jelly Club', 'Jelly of the Month Club membership'],
  'r4q1.b': ['Quaid'],
  'r4q2': ['Clarence Odbody'],
  'r4q4.b': ['Tchaikovski', 'Chaikovsky', 'Pyotr Tchaikovsky', 'Peter Tchaikovsky', 'Pyotr Ilyich Tchaikovsky'],
  'r4q5': ["Gimbel's", 'Gimbel'],
  'r4q5.b': ['Deschanel'],
  'r4q6': ['Caine'],
  'r5q5.title': ['Nutcracker', 'Nutcracker Suite'],
  'r6q2': ['Charlie Brown Christmas'],
  'r6q3': ['Grinch Stole Christmas', 'The Grinch'],
  'r6q5': ['Year Without Santa Claus'],
  'r7q1': ['Moravians', 'Moravian'],
  'r7q1.b': ['Nicolaus von Zinzendorf', 'Nikolaus von Zinzendorf', 'Zinzendorf', 'Count Zinzendorf'],
  'r7q2': ['three hundred sixty four', 'three hundred and sixty four', '364 gifts'],
};
const EXTRA_NOTES = { 'r1q4': 'A 1955 Sears ad misprinted the number.' };
const PART_LABELS = { 'r4q3': ['First burglar', 'Second burglar'] };
// Bonuses dropped from the doc's version of a question (the NORAD bonus has no written question).
const DROP_BONUS = new Set(['r1q4']);

// ---- helpers --------------------------------------------------------------
const strip = (s) => s.replace(/\s+/g, ' ').trim();
const noDot = (s) => s.replace(/[.\s]+$/, '');
const uniq = (a) => [...new Set(a.filter(Boolean))];
const PARENS = /\s*\(([^)]*)\)\s*/;

function splitNames(s) {
  return s
    .replace(/\s*\([^)]*\)/g, '')
    .split(/;|,|\band\b|\bfeat\.|\//i)
    .map(strip).map(noDot)
    .filter((n) => n && !/traditional/i.test(n));
}
function nameVariants(name) {
  const out = [name];
  if (/Orchestra|Ladies|Band|Choir/i.test(name)) return out;
  const toks = name.replace(/\b(Jr|Sr)\.?$/i, '').trim().split(' ');
  if (toks.length > 1) out.push(toks[toks.length - 1]);
  if (/\bJr\.?$/i.test(name)) out.push(name.replace(/\s*Jr\.?$/i, ''));
  return out;
}

// ---- parse ----------------------------------------------------------------
const md = fs.readFileSync(path.join(ROOT, 'questions-source.md'), 'utf8');
const sections = {};
md.split(/^## /m).slice(1).forEach((blk) => {
  const nl = blk.indexOf('\n');
  sections[blk.slice(0, nl).trim()] = blk.slice(nl + 1);
});

function parseStandard(line, qid) {
  const a = line.lastIndexOf('*Answer:');
  if (a < 0) throw new Error(`No answer in: ${line}`);
  let prompt = line.slice(0, a);
  let ans = line.slice(a + '*Answer:'.length).replace(/\*\s*$/, '').trim();

  const q = { id: qid, type: 'text', prompt: '', points: 1 };

  // multi-part (½ each)
  const mm = prompt.match(/\((½|1) points? each\)/);
  const multi = !!mm, perPart = mm && mm[1] === '1' ? 1 : 0.5;
  prompt = prompt.replace(/\s*\((½|1) points? each\)/, '');
  const tiered = /\(½ point for two, 1 for all three\)/.test(prompt);
  prompt = prompt.replace(/\s*\(½ point for two, 1 for all three\)/, '');

  // bonus prompt
  let bonusPrompt = null;
  const bi = prompt.indexOf('Bonus ½:');
  if (bi >= 0) {
    bonusPrompt = strip(prompt.slice(bi + 'Bonus ½:'.length)).replace(/\*/g, '');
    // The doc sometimes writes the bonus as a fragment ("the count who named..."): make it a sentence.
    if (/^[a-z]/.test(bonusPrompt)) bonusPrompt = 'Name ' + bonusPrompt;
    prompt = prompt.slice(0, bi);
  }

  // options
  const om = prompt.match(/^(.*?)\s+A\)\s([\s\S]*)$/);
  let options = null;
  if (om) {
    prompt = om[1];
    options = ('A) ' + om[2]).split(/\s+(?=[B-D]\)\s)/).map((o) => noDot(strip(o.replace(/^[A-D]\)\s*/, ''))));
  }
  q.prompt = strip(prompt);

  // answer + bonus answer
  let bonusAns = null;
  const ba = ans.search(/\s*Bonus:\s*/);
  if (ba >= 0) {
    bonusAns = noDot(ans.slice(ba).replace(/^\s*Bonus:\s*/, ''));
    ans = ans.slice(0, ba);
  }
  ans = strip(ans);

  if (options) {
    const lm = ans.match(/^([A-D])\)/);
    q.type = 'choice';
    q.options = options;
    q.answer = lm[1];
  } else if (multi) {
    const parts = noDot(ans).split(/\s+and\s+/).map(strip);
    q.points = parts.length * perPart;
    q.parts = parts.map((p, i) => ({
      label: (PART_LABELS[qid] || [])[i] || `Answer ${i + 1}`,
      answer: p, points: perPart,
    }));
    q.answer = parts.join(' and ');
  } else if (tiered) {
    const items = noDot(ans).split(/,\s*(?:and\s+)?|\s+and\s+/).map(strip).filter(Boolean);
    q.list = { items, tiers: { 2: 0.5, 3: 1 } };
    q.hint = 'List all three. ½ point for two, 1 point for all three.';
    q.answer = items.join(', ');
  } else {
    // partial credit clause e.g. "(Accept Norway, Denmark, or Finland for ½.)"
    const pm = ans.match(/\(Accept ([^)]*?) for ½\.?\)/);
    if (pm) {
      q.partial = { accept: pm[1].split(/,\s*(?:or\s+)?|\s+or\s+/).map(strip).filter(Boolean), points: 0.5 };
      ans = ans.replace(pm[0], '');
    }
    ans = noDot(ans);
    const pn = ans.match(PARENS);
    if (pn) { q.note = strip(pn[1]); ans = strip(ans.replace(PARENS, ' ')); }
    q.answer = ans;
  }

  const acc = ACCEPT[qid];
  if (acc && acc.length && !q.parts && !q.list) q.accept = acc;

  if (DROP_BONUS.has(qid)) { bonusAns = null; bonusPrompt = null; }
  if (bonusAns !== null || bonusPrompt !== null) {
    q.bonus = { prompt: bonusPrompt, answer: null, points: 0.5 };
    if (bonusAns !== null) {
      const bn = bonusAns.match(PARENS);
      if (bn) { q.bonus.note = strip(bn[1]); bonusAns = strip(bonusAns.replace(PARENS, ' ')); }
      q.bonus.answer = bonusAns;
    }
    const bacc = ACCEPT[qid + '.b'];
    if (bacc) q.bonus.accept = bacc;
  }
  if (EXTRA_NOTES[qid]) q.note = EXTRA_NOTES[qid];
  return q;
}

function parseTune(line, qid, clipNo) {
  const m = line.match(/^\*Clip (\d+)(?: Answer)?:\s*"(.+?),?"\s*,?\s*(.+?)\.\s*Composers?:\s*([\s\S]+?)\.?\*\s*$/);
  if (!m) throw new Error(`Cannot parse tune line: ${line}`);
  if (Number(m[1]) !== clipNo) throw new Error(`Clip order mismatch at ${clipNo}`);
  const title = strip(m[2]);
  const artist = strip(m[3]);
  const composers = strip(m[4]);
  const titleAccept = uniq([...title.split(/\s*\/\s*/).filter((t) => t !== title), ...(ACCEPT[qid + '.title'] || [])]);
  const artistAccept = uniq(splitNames(artist).flatMap(nameVariants).filter((n) => n !== artist).concat(ACCEPT[qid + '.artist'] || []));
  const composer = noDot(composers);
  const composerAccept = uniq(splitNames(composers).flatMap(nameVariants).filter((n) => n !== composer).concat(/traditional/i.test(composers) ? ['Traditional', 'Public domain'] : [], ACCEPT[qid + '.composer'] || []));
  return {
    id: qid, type: 'tune', prompt: 'Press play and name that tune',
    clip: `clips/clip-${clipNo}.mp3`,
    title, artist, composer,
    acceptTitle: titleAccept, acceptArtist: artistAccept, acceptComposer: composerAccept,
    answer: `${title} / ${artist} / ${composer}`,
    points: 2, // title 1, artist 1/2, composer 1/2
  };
}

function parseEmoji(line, qid) {
  const m = line.match(/^(\S.*?)\s+\*Answer:\s*([\s\S]*?)\*\s*$/);
  if (!m) throw new Error(`Cannot parse emoji line: ${line}`);
  let ans = noDot(strip(m[2]));
  const q = { id: qid, type: 'emoji', prompt: 'Name this Christmas special', emoji: m[1].trim(), points: 1 };
  const pn = ans.match(PARENS);
  if (pn) { q.note = strip(pn[1]); ans = strip(ans.replace(PARENS, ' ')); }
  q.answer = ans;
  if (ACCEPT[qid]) q.accept = ACCEPT[qid];
  return q;
}

// Bonus Question 2 (The Twelve Days of Christmas): one text answer worth 5 points, no betting.
function parseBonus2(text, qid) {
  const pm = text.match(/\*\*Bonus question\*\*:\s*(.+)/);
  const am = text.match(/^\*Answer:\s*([\s\S]*?)\*\s*$/m);
  if (!pm || !am) throw new Error('Cannot parse Bonus Question 2');
  const nm = strip(am[1]).match(/^(\S+?)\.\s+([\s\S]+)$/);
  const q = { id: qid, type: 'text', prompt: strip(pm[1]), points: 5, hint: 'Worth 5 points. No betting: just give your best answer.', answer: nm ? nm[1] : noDot(strip(am[1])) };
  if (nm) q.note = strip(nm[2]);
  if (ACCEPT[qid]) q.accept = ACCEPT[qid];
  return q;
}

const out = { rounds: [], overall: OVERALL, categoryPoints: CATEGORY_POINTS };
ROUNDS.forEach((meta, ri) => {
  const key = Object.keys(sections).find((k) => meta.doc.test(k));
  if (!key) throw new Error(`Section not found for ${meta.id}`);
  let lines = sections[key].split('\n').filter((l) => /^\d+\.\s/.test(l)).map((l) => l.replace(/^\d+\.\s+/, ''));
  let bonus2 = null;
  if (meta.id === 'bonus') {
    lines = sections[key].split('\n').filter((l) => l.includes('*Answer:'));
    const k2 = Object.keys(sections).find((k) => meta.extra.test(k));
    if (!k2) throw new Error('Section not found for Bonus Question 2');
    bonus2 = sections[k2];
  }
  const r = { id: meta.id, name: meta.name, color: meta.color, fg: meta.fg, number: meta.id === 'bonus' ? null : ri + 1 };
  if (meta.subtitle) r.subtitle = meta.subtitle;
  if (meta.award) r.award = { name: meta.award, points: CATEGORY_POINTS };
  r.questions = lines.map((line, qi) => {
    const qid = `r${ri + 1}q${qi + 1}`;
    if (meta.id === 'name-that-tune') return parseTune(line, qid, qi + 1);
    if (meta.id === 'emoji') return parseEmoji(line, qid);
    return parseStandard(line, qid);
  });
  if (bonus2) r.questions.push(parseBonus2(bonus2, `r${ri + 1}q${r.questions.length + 1}`));
  out.rounds.push(r);
});

// ---- write ----------------------------------------------------------------
const pub = {
  rounds: out.rounds.map((r) => ({
    id: r.id, name: r.name, color: r.color, fg: r.fg, number: r.number, subtitle: r.subtitle,
    questions: r.questions.map((q) => {
      const p = { id: q.id, type: q.type, prompt: q.prompt, points: q.points };
      if (q.options) p.options = q.options;
      if (q.parts) p.parts = q.parts.map((x) => ({ label: x.label, points: x.points }));
      if (q.hint) p.hint = q.hint;
      if (q.clip) p.clip = q.clip;
      if (q.emoji) p.emoji = q.emoji;
      if (q.bonus) p.bonus = { prompt: q.bonus.prompt, points: q.bonus.points };
      return p;
    }),
  })),
};
fs.writeFileSync(path.join(ROOT, 'questions.json'), JSON.stringify(out, null, 2) + '\n');
fs.mkdirSync(path.join(ROOT, 'public'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'public', 'questions.public.json'), JSON.stringify(pub) + '\n');

const total = out.rounds.reduce((n, r) => n + r.questions.length, 0);
console.log(`Wrote questions.json (${out.rounds.length} rounds, ${total} questions).`);
out.rounds.forEach((r) => console.log(`  ${r.name}: ${r.questions.length}`));

