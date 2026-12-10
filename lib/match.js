// Lenient answer matching. Shared by the dev server and the Google Apps Script build.
// Ignored: case, punctuation, accents, the word "the", a leading "a"/"an".
// Small typos are tolerated (see tolerance()); those matches are reported as "fuzzy"
// so the host can still review them.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TriviaMatch = factory();
})(this, function () {
  'use strict';

  function normalize(s) {
    s = String(s == null ? '' : s);
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    s = s.toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '');
    s = s.replace(/[^a-z0-9]+/g, ' ').trim();
    var toks = s ? s.split(' ') : [];
    toks = toks.filter(function (t) { return t !== 'the'; });
    if (toks.length > 1 && (toks[0] === 'a' || toks[0] === 'an')) toks.shift();
    return toks.join(' ');
  }

  // Edit distance where swapping two adjacent letters counts as one edit ("Turkye").
  function lev(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (j = 0; j <= b.length; j++) { d[0][j] = j; }
    for (i = 1; i <= a.length; i++) {
      for (j = 1; j <= b.length; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) {
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
      }
    }
    return d[a.length][b.length];
  }

  // Allowed edit distance for a target of this (normalised) length.
  function tolerance(target) {
    if (/^[0-9 ]+$/.test(target)) return 0;     // never fuzz numbers
    var n = target.length;
    return n <= 3 ? 0 : n <= 7 ? 1 : 2;
  }

  // 'exact' | 'fuzzy' | 'none'
  function matchOne(input, target) {
    var a = normalize(input), b = normalize(target);
    if (!a || !b) return 'none';
    if (a === b) return 'exact';
    return lev(a, b) <= tolerance(b) ? 'fuzzy' : 'none';
  }

  // Best result over a list of acceptable strings.
  function match(input, targets) {
    var best = 'none';
    for (var i = 0; i < targets.length; i++) {
      var r = matchOne(input, targets[i]);
      if (r === 'exact') return 'exact';
      if (r === 'fuzzy') best = 'fuzzy';
    }
    return best;
  }

  function splitList(s) {
    return String(s == null ? '' : s).split(/,|&|\+|\band\b/i).map(normalize).filter(Boolean);
  }

  // For answers that are an unordered list ("Donner and Blitzen"): same number of
  // items, each matching a distinct target. Worst individual result wins.
  function matchSet(input, answer) {
    var got = splitList(input), want = splitList(answer);
    if (!got.length || got.length !== want.length) return 'none';
    var used = {}, worst = 'exact';
    for (var i = 0; i < got.length; i++) {
      var hit = -1, hitRes = 'none';
      for (var j = 0; j < want.length; j++) {
        if (used[j]) continue;
        var r = matchOne(got[i], want[j]);
        if (r === 'exact') { hit = j; hitRes = r; break; }
        if (r === 'fuzzy' && hit < 0) { hit = j; hitRes = r; }
      }
      if (hit < 0) return 'none';
      used[hit] = true;
      if (hitRes === 'fuzzy') worst = 'fuzzy';
    }
    return worst;
  }

  return { normalize: normalize, lev: lev, matchOne: matchOne, match: match, matchSet: matchSet, splitList: splitList };
});
