// Player answer form.
(function () {
  'use strict';
  var h = UI.h, $app = document.getElementById('app');

  var S = {
    data: null,            // public questions
    steps: [],             // flat list of { r, ri, q, n, of }
    cfg: { deadline: null, gameDate: '', locked: false },
    skew: 0,               // server time minus client time
    name: '', token: '',
    answers: {},
    dirty: {},
    view: 'welcome',       // welcome | q | done
    idx: 0,
    save: 'idle',          // idle | saving | saved | offline
    err: '',
    busy: false,
  };
  var audio = null, saveTimer = null, flushing = false;

  // ---------- storage ----------
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function newToken() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  // ---------- helpers ----------
  function itemIds(q) {
    var ids = [];
    if (q.type === 'tune') ids.push(q.id + '.title', q.id + '.artist', q.id + '.composer');
    else if (q.parts) q.parts.forEach(function (p, i) { ids.push(q.id + '.' + (i + 1)); });
    else ids.push(q.id);
    return ids;
  }
  function answered(q) { return itemIds(q).some(function (id) { return (S.answers[id] || '').trim(); }); }
  function roundStats(ri) {
    var qs = S.data.rounds[ri].questions;
    return { done: qs.filter(answered).length, total: qs.length };
  }
  function locked() {
    if (!S.cfg.deadline) return false;
    return Date.now() + S.skew >= new Date(S.cfg.deadline).getTime();
  }
  function fmtDeadline() {
    if (!S.cfg.deadline) return 'the deadline';
    return new Date(S.cfg.deadline).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  }
  function fmtDate() { return S.cfg.gameDate || 'the night of the party'; }
  function announceWhen() { return S.cfg.gameDate ? 'on ' + S.cfg.gameDate : 'after the deadline'; }
  function firstUnanswered() {
    for (var i = 0; i < S.steps.length; i++) if (!answered(S.steps[i].q)) return i;
    return 0;
  }
  function stepWord(st) { return st.q.type === 'tune' ? 'Clip' : 'Question'; }

  // ---------- saving ----------
  function setAnswer(id, v, now) {
    S.answers[id] = v; S.dirty[id] = v;
    ls('v2.trivia.cache.' + S.name, JSON.stringify(S.answers));
    S.save = 'saving'; paintSave();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, now ? 120 : 700);
  }
  var rejoined = false;
  function flush() {
    clearTimeout(saveTimer);
    var keys = Object.keys(S.dirty);
    if (!keys.length || flushing || !S.name) return;
    flushing = true;
    var sent = {}; keys.forEach(function (k) { sent[k] = S.dirty[k]; });
    UI.api({ action: 'save', name: S.name, token: S.token, answers: sent }).then(function (r) {
      flushing = false;
      if (r.ok) {
        keys.forEach(function (k) { if (S.dirty[k] === sent[k]) delete S.dirty[k]; });
        S.save = Object.keys(S.dirty).length ? 'saving' : 'saved';
        if (Object.keys(S.dirty).length) flush();
      } else if (r.error === 'locked') { S.cfg.locked = true; S.save = 'idle'; render(); return; }
      else if (r.error === 'not_signed_in' && !rejoined) { // sheet was cleared: sign this device back in, then retry
        rejoined = true;
        UI.api({ action: 'join', name: S.name, token: S.token }).then(function (j) { if (j.ok) { rejoined = false; flush(); } else { S.save = 'offline'; paintSave(); } });
        return;
      } else { S.save = 'offline'; saveTimer = setTimeout(flush, 5000); }
      paintSave();
    }).catch(function () { flushing = false; S.save = 'offline'; paintSave(); saveTimer = setTimeout(flush, 5000); });
  }
  function paintSave() {
    var el = document.getElementById('savestate');
    if (el) el.textContent = { idle: '', saving: 'Saving…', saved: 'Saved ✓', offline: 'Offline. Will retry.' }[S.save];
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden' && Object.keys(S.dirty).length && navigator.sendBeacon && S.name) {
      navigator.sendBeacon(window.TRIVIA_CONFIG.apiUrl, new Blob([JSON.stringify({ action: 'save', name: S.name, token: S.token, answers: S.dirty })], { type: 'text/plain;charset=utf-8' }));
    }
  });

  // ---------- views ----------
  function roundRow(r, ri, opts) {
    opts = opts || {};
    var st = S.data ? roundStats(ri) : null;
    var tag = opts.click ? 'button' : 'div';
    return h(tag, {
      class: 'rrow' + (opts.cur ? ' cur' : '') + (opts.dim ? ' dim' : ''), type: opts.click ? 'button' : null,
      style: { '--rc': r.color, '--fg': r.fg }, onclick: opts.click,
      'aria-current': opts.cur ? 'step' : null,
    }, h('span', { class: 'n' }, r.number == null ? '+' : r.number), h('span', { class: 't' }, r.name),
      opts.count ? h('span', { class: 'c' }, st.done + ' of ' + st.total) : null);
  }

  function sidebar(ri) {
    return h('aside', { class: 'side', 'aria-label': 'Rounds' },
      h('div', { class: 'eyebrow' }, 'Virtual Holiday Game Night'),
      h('div', { class: 'big' }, 'Holiday', h('br'), 'Trivia'),
      h('div', { class: 'who' }, 'Playing as ', h('b', null, S.name)),
      h('div', { class: 'rounds' }, S.data.rounds.map(function (r, i) {
        var st = roundStats(i);
        return roundRow(r, i, { click: function () { goRound(i); }, cur: i === ri, dim: i !== ri && st.done === 0, count: true });
      })),
      h('button', { class: 'btn printlink', type: 'button', onclick: printAnswers }, 'Save my answers (PDF)'),
      h('div', { class: 'foot' }, locked() ? 'Answers are locked.' : 'Answers save as you go. Come back any time before ' + fmtDeadline() + '.'));
  }

  function shell(color, solo, ri, kids) {
    return h('div', { class: 'page' + (solo ? ' solo' : '') },
      h('div', { class: 'frame', style: { '--rc': color } },
        h('div', { class: 'inner' }, solo ? null : sidebar(ri), h('main', { class: 'main' }, kids))));
  }

  function welcome() {
    var isLocked = locked();
    var nameIn = h('input', { class: 'txt', id: 'name', type: 'text', maxlength: '40', autocomplete: 'nickname', placeholder: 'Your name', value: S.name || '' });
    nameIn.value = S.name || '';
    var returning = !!(S.name && S.token);
    var go = h('button', { class: 'btn primary big', type: 'button', style: { marginTop: 'auto' }, onclick: begin }, S.busy ? 'One moment…' : (returning ? 'Continue' : 'Begin'));
    nameIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') begin(); });
    function begin() {
      var name = nameIn.value.replace(/\s+/g, ' ').trim();
      if (!name) { S.err = 'Please enter a name.'; return render(); }
      S.busy = true; S.err = ''; render();
      var token = (name === S.name && S.token) || ls('v2.trivia.token.' + name.toLowerCase()) || newToken();
      UI.api({ action: 'join', name: name, token: token }).then(function (r) {
        S.busy = false;
        if (!r.ok) {
          S.name = name;
          S.err = r.error === 'name_taken' ? 'That name is already in use on another device. Please choose a different name (a last initial works well).'
            : r.error === 'locked' ? 'The form is closed, and that name has no saved answers.'
            : r.error === 'name_required' ? 'Please enter a name.' : 'Something went wrong. Please try again.';
          if (r.error === 'name_taken') S.token = '';
          return render();
        }
        S.name = r.name; S.token = token; S.answers = r.answers || {};
        try { var c = JSON.parse(ls('v2.trivia.cache.' + S.name) || '{}'); Object.keys(c).forEach(function (k) { if (!(k in S.answers) && c[k]) { S.answers[k] = c[k]; S.dirty[k] = c[k]; } }); } catch (e) {}
        S.cfg.locked = r.locked;
        ls('v2.trivia.token.' + S.name.toLowerCase(), token); ls('v2.trivia.name', S.name);
        S.idx = firstUnanswered(); S.view = 'q'; S.err = '';
        if (Object.keys(S.dirty).length) flush();
        render();
      }).catch(function () { S.busy = false; S.err = 'Could not reach the game. Check your connection and try again.'; render(); });
    }
    return shell('#390C1E', true, 0, [
      h('div', { class: 'eyebrow' }, 'Virtual Holiday Game Night'),
      h('h1', { class: 'title' }, 'Holiday', h('br'), 'Trivia'),
      h('p', { class: 'lead' }, isLocked
        ? 'The answer form has closed. Answers and winners will be announced ' + announceWhen() + '.'
        : 'Answer at your own pace, any time before ' + fmtDeadline() + '. Answers and winners will be announced ' + announceWhen() + '.'),
      h('p', { class: 'fmt' }, 'Six rounds and two bonus questions. Each question is worth 1 point, and the ½-point bonuses are marked. Bonus Question 2 is worth 5 points, with no betting.'),
      h('p', { class: 'honor' }, h('b', null, 'Play fair: '), 'no Googling, no asking Alexa or a chatbot, and no phoning a friend. Anyone caught getting outside help gets coal in their stocking, and Krampus will be paying a visit. 🎄'),
      h('label', { class: 'lab' }, 'Your name', nameIn),
      S.err ? h('p', { class: 'err', role: 'alert' }, S.err) : null,
      h('div', { class: 'rounds' }, S.data.rounds.map(function (r, i) { return roundRow(r, i); })),
      go,
      h('div', { class: 'note' }, 'Answers save as you go. Come back any time to finish.'),
    ]);
  }

  function waveBars(playing, frac) {
    var hs = [14,26,40,22,48,34,18,44,30,52,24,38,16,46,28,50,20,36,42,14,32,26,18,12,30,44,22,38,16,50,28,40,20,34,46,18,26,42,14,24];
    return hs.map(function (v, i) { return h('span', { style: { height: v + 'px' }, class: (frac > 0 && i / hs.length < frac) ? 'on' : '' }); });
  }

  function tunePlayer(q) {
    stopAudio();
    audio = new Audio(q.clip); audio.preload = 'auto';
    var btn = h('button', { class: 'play', type: 'button', 'aria-label': 'Play clip' });
    var wf = h('div', { class: 'wf', 'aria-hidden': 'true' }, waveBars(false, 0));
    var el = h('span', null, '0:00'), dur = h('span', null, '0:10');
    var msg = h('p', { class: 'hint' }, 'Ten-second clips. Replay as often as you like.');
    var PLAY = '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/>';
    var PAUSE = '<rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/>';
    function icon(p) { // static SVG constants only, no user data
      btn.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + (p ? PAUSE : PLAY) + '</svg>';
      btn.setAttribute('aria-label', p ? 'Pause clip' : 'Play clip');
    }
    function t(s) { s = Math.floor(s || 0); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    function paint() {
      var d = audio.duration && isFinite(audio.duration) ? audio.duration : 10;
      el.textContent = t(audio.currentTime); dur.textContent = t(d);
      var spans = wf.children, frac = audio.currentTime / d;
      for (var i = 0; i < spans.length; i++) spans[i].className = (frac > 0 && i / spans.length < frac) ? 'on' : '';
    }
    icon(false);
    btn.addEventListener('click', function () {
      if (!audio.paused) { audio.pause(); return; }
      if (audio.ended || audio.currentTime >= (audio.duration || 10) - 0.05) audio.currentTime = 0;
      audio.play().catch(function () { msg.textContent = 'Could not play this clip. Tap play to try again.'; });
    });
    audio.addEventListener('play', function () { icon(true); });
    audio.addEventListener('pause', function () { icon(false); });
    audio.addEventListener('ended', function () { icon(false); paint(); });
    audio.addEventListener('timeupdate', paint);
    audio.addEventListener('loadedmetadata', paint);
    audio.addEventListener('error', function () { msg.textContent = 'This clip could not be loaded. Please reload the page.'; });
    return [h('div', { class: 'player' }, h('div', { class: 'row' }, btn, wf), h('div', { class: 'times' }, el, h('span', null, '/'), dur)), msg];
  }
  function stopAudio() { if (audio) { try { audio.pause(); } catch (e) {} audio = null; } }

  function textInput(id, opts) {
    opts = opts || {};
    var inp = h('input', { class: 'txt', type: 'text', id: 'f-' + id, maxlength: '200', autocomplete: 'off', autocapitalize: opts.cap || 'sentences', spellcheck: 'false', placeholder: opts.ph || null, disabled: locked() });
    inp.value = S.answers[id] || '';
    inp.addEventListener('input', function () { setAnswer(id, inp.value); });
    inp.addEventListener('blur', flush);
    return inp;
  }

  function questionView() {
    var st = S.steps[S.idx], r = st.r, q = st.q, isLast = S.idx === S.steps.length - 1;
    var kids = [];
    if (locked()) kids.push(h('p', { class: 'banner', role: 'status' }, 'The deadline has passed, so your answers are locked in. Thanks for playing!'));
    kids.push(h('div', { class: 'qhead' },
      h('span', { class: 'pill', style: { '--rc': r.color, '--fg': r.fg } }, h('span', { class: 'n' }, r.number == null ? '+' : r.number), r.name),
      h('span', { class: 'qcount' }, stepWord(st) + ' ' + st.n + ' of ' + st.of)));
    kids.push(h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(st.of), 'aria-valuenow': String(st.n) }, h('div', { style: { width: Math.round(st.n / st.of * 100) + '%' } })));

    if (q.type === 'tune') {
      kids.push(h('h2', { class: 'tunehead' }, q.prompt));
      kids.push(tunePlayer(q));
      kids.push(h('div', { class: 'tunefields' },
        h('label', { class: 'lab' }, h('span', null, 'Song title ', h('small', null, '(1 point)')), textInput(q.id + '.title', { cap: 'words' })),
        h('label', { class: 'lab' }, h('span', null, 'Artist ', h('small', null, '(½ point)')), textInput(q.id + '.artist', { cap: 'words' })),
        h('label', { class: 'lab' }, h('span', null, 'Composer ', h('small', null, '(½ point)')), textInput(q.id + '.composer', { cap: 'words' }))));
    } else {
      stopAudio();
      if (q.type === 'emoji') {
        kids.push(h('h2', { class: 'q' }, q.prompt, '. Full credit for the title, half credit for a close answer.'));
        kids.push(h('div', { class: 'emoji', role: 'img', 'aria-label': 'Emoji puzzle' }, q.emoji));
        kids.push(h('label', { class: 'lab' }, 'Title', textInput(q.id, { cap: 'words' })));
      } else {
        kids.push(h('h2', { class: 'q' }, UI.rich(q.prompt)));
        if (q.type === 'choice') {
          var group = h('div', { class: 'opts', role: 'radiogroup', 'aria-label': 'Answer choices' });
          q.options.forEach(function (text, i) {
            var L = 'ABCD'[i], on = S.answers[q.id] === L;
            group.appendChild(h('button', { class: 'opt', type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', disabled: locked(),
              onclick: function () { setAnswer(q.id, S.answers[q.id] === L ? '' : L, true); render(); } },
              h('span', { class: 'l' }, L), text));
          });
          kids.push(group);
        } else if (q.parts) {
          kids.push(h('div', { class: 'parts' }, q.parts.map(function (p, i) {
            return h('label', { class: 'lab' }, h('span', null, p.label, ' ', h('small', null, '(' + UI.half(p.points) + ' point' + (p.points > 1 ? 's' : '') + ')')), textInput(q.id + '.' + (i + 1), { cap: 'words' }));
          })));
        } else {
          if (q.hint) kids.push(h('p', { class: 'hint' }, q.hint));
          kids.push(h('label', { class: 'lab' }, 'Your answer', textInput(q.id, { cap: q.hint ? 'words' : 'sentences' })));
        }
      }
      if (q.bonus) {
        kids.push(h('div', { class: 'bonus' }, h('label', { class: 'lab' },
          h('span', null, h('span', { class: 'pts' }, 'Bonus ½ point'), ' · ', q.bonus.prompt),
          textInput(q.id + '.b', { ph: 'Optional' }))));
      }
    }
    kids.push(h('div', { class: 'savestate', id: 'savestate', 'aria-live': 'polite' }));
    kids.push(h('button', { class: 'linkbtn mobonly', type: 'button', onclick: printAnswers }, 'Save my answers as a PDF'));
    kids.push(h('div', { class: 'navrow' },
      h('button', { class: 'btn', type: 'button', onclick: back }, 'Back'),
      h('button', { class: 'btn primary', type: 'button', onclick: next }, isLast ? 'Finish' : q.type === 'tune' && S.steps[S.idx + 1] && S.steps[S.idx + 1].q.type === 'tune' ? 'Next clip' : 'Next question')));
    return shell(r.color, false, st.ri, kids);
  }

  // ---------- save my answers (browser print > Save as PDF) ----------
  function printAnswers() {
    flush();
    var old = document.getElementById('printsheet'); if (old) old.remove();
    function plain(t) { return String(t || '').replace(/\*/g, ''); }
    function line(label, val) { return h('div', { class: 'pl' }, h('span', { class: 'pk' }, label), h('span', { class: val ? 'pv' : 'pv none' }, val || 'no answer')); }
    var sheet = h('div', { id: 'printsheet' },
      h('h1', null, 'Holiday Trivia: my answers'),
      h('p', { class: 'psub' }, S.name + ' · ' + fmtDate() + ' · Your answers only. Scores and the answer key are announced with the winners.'));
    S.data.rounds.forEach(function (r) {
      var sec = h('section', { class: 'psec' }, h('h2', null, (r.number == null ? '' : r.number + '. ') + r.name));
      r.questions.forEach(function (q, i) {
        var box = h('div', { class: 'pq' });
        if (q.type === 'tune') {
          box.appendChild(h('div', { class: 'pp' }, 'Clip ' + (i + 1)));
          box.appendChild(line('Song title', S.answers[q.id + '.title']));
          box.appendChild(line('Artist', S.answers[q.id + '.artist']));
          box.appendChild(line('Composer', S.answers[q.id + '.composer']));
        } else {
          box.appendChild(h('div', { class: 'pp' }, (i + 1) + '. ' + (q.type === 'emoji' ? plain(q.prompt) + ' ' + q.emoji : plain(q.prompt))));
          if (q.type === 'choice') { var L = S.answers[q.id], idx = 'ABCD'.indexOf(L); box.appendChild(line('Answer', L && idx >= 0 ? L + ': ' + q.options[idx] : '')); }
          else if (q.parts) q.parts.forEach(function (pt, k) { box.appendChild(line(pt.label, S.answers[q.id + '.' + (k + 1)])); });
          else box.appendChild(line('Answer', S.answers[q.id]));
          if (q.bonus) box.appendChild(line('Bonus: ' + plain(q.bonus.prompt), S.answers[q.id + '.b']));
        }
        sec.appendChild(box);
      });
      sheet.appendChild(sec);
    });
    document.body.appendChild(sheet);
    document.body.classList.add('printing');
    var done = function () { document.body.classList.remove('printing'); sheet.remove(); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(function () { window.print(); }, 50);
  }

  function doneView() {
    stopAudio();
    var kids = [
      h('div', { class: 'eyebrow' }, 'Virtual Holiday Game Night'),
      h('h1', { class: 'title' }, 'That’s all', h('br'), 'of it'),
      h('p', { class: 'lead' }, locked()
        ? 'The form is closed. Thanks for playing! Answers and winners will be announced ' + announceWhen() + '.'
        : 'Your answers are saved. You can change any of them until ' + fmtDeadline() + '. Answers and winners will be announced ' + announceWhen() + '.'),
      h('div', { class: 'rounds' }, S.data.rounds.map(function (r, i) {
        return roundRow(r, i, { click: function () { goRound(i); }, count: true });
      })),
      h('div', { class: 'savestate', id: 'savestate', 'aria-live': 'polite' }),
      h('div', { class: 'navrow' }, h('button', { class: 'btn', type: 'button', onclick: back }, 'Back'), h('button', { class: 'btn primary', type: 'button', onclick: printAnswers }, 'Save my answers (PDF)')),
      h('p', { class: 'hint', style: { textAlign: 'center' } }, 'Choose “Save as PDF” as the printer. This has only your answers, no scores.'),
    ];
    return shell('#390C1E', true, 0, kids);
  }

  // ---------- navigation ----------
  function goRound(ri) {
    flush();
    var idx = S.steps.findIndex(function (s) { return s.ri === ri && !answered(s.q); });
    S.idx = idx >= 0 ? idx : S.steps.findIndex(function (s) { return s.ri === ri; });
    S.view = 'q'; render(); window.scrollTo(0, 0);
  }
  function next() { flush(); if (S.idx >= S.steps.length - 1) S.view = 'done'; else S.idx++; render(); window.scrollTo(0, 0); }
  function back() {
    flush();
    if (S.view === 'done') { S.view = 'q'; S.idx = S.steps.length - 1; }
    else if (S.idx === 0) { S.view = 'welcome'; stopAudio(); }
    else S.idx--;
    render(); window.scrollTo(0, 0);
  }

  function render() {
    var focus = document.activeElement && document.activeElement.id, pos = null;
    if (focus && document.activeElement.selectionStart != null) pos = document.activeElement.selectionStart;
    $app.textContent = '';
    $app.appendChild(S.view === 'welcome' ? welcome() : S.view === 'done' ? doneView() : questionView());
    paintSave();
    if (S.view === 'welcome' && !S.name) { /* leave focus alone */ }
    var f = focus && document.getElementById(focus);
    if (f && f.focus) { f.focus(); if (pos != null && f.setSelectionRange) try { f.setSelectionRange(pos, pos); } catch (e) {} }
    var qs = S.steps[S.idx]; document.documentElement.style.setProperty('--rc', S.view === 'q' && qs ? qs.r.color : '#390C1E');
  }

  // ---------- boot ----------
  Promise.all([fetch('questions.public.json?v=3').then(function (r) { return r.json(); }), UI.api({ action: 'config' })]).then(function (res) {
    S.data = res[0];
    S.data.rounds.forEach(function (r, ri) { r.questions.forEach(function (q, i) { S.steps.push({ r: r, ri: ri, q: q, n: i + 1, of: r.questions.length }); }); });
    if (res[1].ok) { S.cfg = res[1]; S.skew = new Date(res[1].serverTime).getTime() - Date.now(); }
    S.name = ls('v2.trivia.name') || '';
    S.token = S.name ? (ls('v2.trivia.token.' + S.name.toLowerCase()) || '') : '';
    render();
    var was = locked();
    setInterval(function () { if (locked() !== was) { was = locked(); render(); } }, 15000);
  }).catch(function () {
    $app.textContent = '';
    $app.appendChild(h('div', { class: 'page' }, h('div', { class: 'frame' }, h('div', { class: 'inner' }, h('main', { class: 'main' }, h('p', { class: 'err' }, 'The game could not load. Please check your connection and reload.'))))));
  });
})();
