// ================================================================
//  PEG SOLITAIRE — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: tre tavole (English 33 buchi, European 37, Triangle
//  15 con salti diagonali), regole (salta il vicino nel buco vuoto
//  oltre, la biglia saltata si toglie), gradi Genius/Excellent/
//  Very good/Good, vecchie chiavi peg-solitaire:board/played/
//  best-0/best-1/best-2/muted con stessi formati.
//  BUG VERO CORRETTO: nell'originale il '.' centrale delle tavole
//  a croce era escluso dai buchi (English: 32 buchi tutti pieni,
//  nessuna mossa possibile; European: 36 buchi invece di 37).
//  Ora English 33 buchi centro vuoto, European 37 buchi con vuoto
//  sopra il centro (il vecchio vuoto a (1,2) sulla tavola vera non
//  arriva a una biglia: meglio visto 2 in 60M di nodi; (2,3) si'
//  risolve a una, verificato con solver). English e Triangle
//  risolvibili a una biglia (English anche al centro), verificato
//  con solver DFS esaustivo con cache dei morti.
//  Nuovi: guscio pp-start/pp-panel + ui/ comune, tema chiaro/scuro,
//  chip DOM, Hint da solver (prossimo salto di una soluzione a una
//  biglia, percorso in cache), Continue con autosave esatto, Undo
//  anche a partita finita, tastiera completa con cursore, mosse
//  invalide spiegate, pausa vera e automatica, aria-live.
//  Niente piu' kit.js/art.js: disegno e suoni WebAudio qui dentro.
//  Rifacimento profondo: tavolo in feltro verde, tavola di noce e
//  biglie cobalto; zero barre, pannello tavola alto-sinistra,
//  biglie rimaste grandi alto-centro, fullscreen rosso alto-destra
//  anche in menu, niente pillole/chip. Tocca la tavola per giocare.
// ================================================================
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'),
      hudEl = $('hud-mode'), scoreEl = $('scoreboard'), actionsEl = $('actions'),
      keysHint = $('keys-hint'), msgEl = $('msg'), srEl = $('sr-status');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var BOARDS = [
    { label: 'English', mark: '●', desc: '33 holes · center empty',
      shape: ['..###..', '..###..', '#######', '###o###', '#######', '..###..', '..###..'] },
    { label: 'European', mark: '■', desc: '37 holes · extra corners',
      shape: ['..###..', '.#####.', '###o###', '#######', '#######', '.#####.', '..###..'] },
    { label: 'Triangle', mark: '▲', desc: '15 holes · diagonal jumps', tri: true }
  ];

  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('peg-solitaire:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('peg-solitaire:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('peg-solitaire:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── suoni da codice ──
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, delay, slideTo) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol || 0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  var sfx = {
    select: function () { tone(560, 0.05, 'sine', 0.05); },
    jump: function () { tone(420, 0.07, 'triangle', 0.09); tone(300, 0.09, 'sine', 0.07, 0.13); },
    bad: function () { tone(170, 0.08, 'square', 0.04); },
    undo: function () { tone(340, 0.07, 'sine', 0.06, 0, 240); },
    win: function () { [523, 659, 784, 1046].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.09, i * 0.11); }); },
    lose: function () { tone(300, 0.25, 'sine', 0.07, 0, 180); }
  };

  // ── stato ──
  var screen = 'start'; // start | play | pause | over
  var boardIdx = Math.min(2, Math.max(0, store.get('board', 0) | 0));
  var holes = [], pegs = [], adj = [], centerIdx = -1;
  var sel = -1, cursor = -1, anim = null, history = [], timeSec = 0;
  var hintMove = null, hintPath = null, hintKey = '';
  var particles = [];
  var geo = { W: 0, H: 0, u: 40, cx: 0, cy: 0, R: 100, bx: 0, by: 0 };
  var msgTimer = 0;

  function build(idx) {
    var B = BOARDS[idx];
    holes = []; pegs = [];
    if (B.tri) {
      for (var r = 0; r < 5; r++) for (var c = 0; c <= r; c++) holes.push({ r: r, c: c, x: c - r / 2, y: r * 0.866 });
      pegs = holes.map(function (_, i) { return i !== 0; });
      centerIdx = -1;
    } else {
      B.shape.forEach(function (row, y) {
        row.split('').forEach(function (ch, x) {
          if (ch !== '.') { holes.push({ r: y, c: x, x: x, y: y }); pegs.push(ch === '#'); }
        });
      });
      centerIdx = holes.findIndex(function (h) { return h.r === 3 && h.c === 3; });
    }
    var find = function (r, c) { return holes.findIndex(function (h) { return h.r === r && h.c === c; }); };
    var dirs = B.tri ? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1]]
                     : [[0, 1], [0, -1], [1, 0], [-1, 0]];
    adj = [];
    holes.forEach(function (h, i) {
      dirs.forEach(function (d) {
        var o = find(h.r + d[0], h.c + d[1]), t = find(h.r + 2 * d[0], h.c + 2 * d[1]);
        if (o >= 0 && t >= 0) adj.push([i, o, t]);
      });
    });
  }
  var movesFrom = function (i) {
    return adj.filter(function (m) { return m[0] === i && pegs[m[0]] && pegs[m[1]] && !pegs[m[2]]; });
  };
  var anyMove = function () {
    return adj.some(function (m) { return pegs[m[0]] && pegs[m[1]] && !pegs[m[2]]; });
  };
  var left = function () { return pegs.filter(Boolean).length; };
  var stateKey = function () { return boardIdx + ':' + pegs.map(function (p) { return p ? '1' : '0'; }).join(''); };

  function saveGame() {
    if (screen === 'play' || screen === 'pause') {
      if (history.length) store.set('save', { board: boardIdx, pegs: pegs, history: history, time: timeSec });
      else store.del('save');
    }
  }
  function bestOf(idx) { var b = store.get('best-' + idx, 99); return b === 99 ? null : b; }

  function showMsg(text, cls) {
    msgEl.textContent = text;
    msgEl.className = cls || '';
    srEl.textContent = text;
    window.clearTimeout(msgTimer);
    msgTimer = window.setTimeout(function () { msgEl.className = 'hidden'; }, 2600);
  }

  function updateHud() {
    $('hud-board').textContent = BOARDS[boardIdx].mark + ' ' + BOARDS[boardIdx].label + ' board';
    $('hud-board-sub').textContent = BOARDS[boardIdx].desc;
    $('sb-pegs').textContent = left();
    var b = bestOf(boardIdx);
    $('sb-best').textContent = b === null ? '–' : b;
    $('sb-jumps').textContent = history.length + (history.length === 1 ? ' jump' : ' jumps');
    $('btn-undo').disabled = !history.length;
    $('btn-undo').style.opacity = history.length ? '1' : '.45';
  }

  function setScreen(s) {
    screen = s;
    var inGame = s !== 'start';
    startEl.classList.toggle('hidden', inGame);
    hudEl.classList.toggle('hidden', !inGame);
    scoreEl.classList.toggle('hidden', !inGame);
    $('btn-pause').classList.toggle('hidden', !inGame);
    actionsEl.classList.toggle('hidden', !inGame);
    keysHint.classList.toggle('hidden', !inGame);
    overlayEl.classList.toggle('hidden', !(s === 'pause' || s === 'over'));
    if (s === 'start') refreshStart();
    updateHud();
  }

  function refreshStart() {
    BOARDS.forEach(function (B, i) {
      var b = bestOf(i);
      $('badge-' + i).textContent = b === null ? '' : 'Best: ' + b + ' left.';
    });
    var save = store.get('save', null);
    var btn = $('btn-continue');
    if (save && BOARDS[save.board] && save.history && save.history.length) {
      btn.textContent = 'Continue ' + BOARDS[save.board].label + ' · ' +
        save.pegs.filter(Boolean).length + ' pegs left';
      btn.classList.remove('hidden');
    } else btn.classList.add('hidden');
    var played = store.get('played', 0);
    $('record').textContent = played ? played + (played === 1 ? ' game' : ' games') + ' played · Undo and Hint are always free' : 'Undo and Hint are always free';
  }

  function newGame(idx, countPlayed) {
    boardIdx = idx;
    store.set('board', idx);
    build(idx);
    sel = -1; anim = null; history = []; timeSec = 0;
    hintMove = null; hintPath = null; particles = [];
    cursor = pegs.findIndex(function (p, i) { return p && movesFrom(i).length; });
    if (countPlayed) store.set('played', store.get('played', 0) + 1);
    store.del('save');
    setScreen('play');
    srEl.textContent = BOARDS[idx].label + ' board. ' + left() + ' pegs. Tap a marble that can jump.';
  }

  function continueGame() {
    var save = store.get('save', null);
    if (!save || !BOARDS[save.board]) return;
    boardIdx = save.board;
    build(boardIdx);
    if (!save.pegs || save.pegs.length !== holes.length) { store.del('save'); refreshStart(); return; }
    pegs = save.pegs.slice();
    history = (save.history || []).filter(function (h) { return h && h.length === holes.length; });
    timeSec = save.time || 0;
    sel = -1; anim = null; hintMove = null; hintPath = null; particles = [];
    cursor = pegs.findIndex(function (p, i) { return p && movesFrom(i).length; });
    setScreen('play');
    showMsg('Continued · ' + left() + ' pegs left', 'good');
  }

  // ── solver per Hint: DFS con cache dei morti, tentativi con
  //    ordine mosse mescolato a seme fisso (deterministico) ──
  function mulberry(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function solve() {
    var bits = holes.map(function (_, i) { return 1n << BigInt(i); });
    var init = 0n, count = 0;
    pegs.forEach(function (p, i) { if (p) { init |= bits[i]; count++; } });
    if (count <= 1) return [];
    for (var attempt = 0; attempt < 16; attempt++) {
      var order = adj.slice();
      if (attempt > 0) {
        var rnd = mulberry(attempt * 7919 + 65);
        for (var i = order.length - 1; i > 0; i--) {
          var j = (rnd() * (i + 1)) | 0, tmp = order[i]; order[i] = order[j]; order[j] = tmp;
        }
      }
      var masks = order.map(function (m) { return bits[m[0]] | bits[m[1]] | bits[m[2]]; });
      var dead = new Set(), nodes = 0, budget = attempt === 0 ? 300000 : 200000, sol = [];
      var dfs = function (s, c) {
        if (c === 1) return true;
        if (++nodes > budget) return false;
        if (dead.has(s)) return false;
        for (var k = 0; k < order.length; k++) {
          var m = order[k];
          if ((s & bits[m[0]]) && (s & bits[m[1]]) && !(s & bits[m[2]])) {
            if (dfs(s ^ masks[k], c - 1)) { sol.push(m); return true; }
            if (nodes > budget) return false;
          }
        }
        dead.add(s);
        return false;
      };
      if (dfs(init, count)) return sol.reverse();
    }
    return null;
  }

  function doHint() {
    if (screen !== 'play' || anim) return;
    if (hintPath && hintKey === stateKey() && hintPath.length) {
      hintMove = hintPath[0];
    } else {
      var path = solve();
      if (!path || !path.length) {
        hintMove = null; hintPath = null;
        sfx.bad();
        showMsg('No one-marble finish found from here — try Undo', 'bad');
        return;
      }
      hintPath = path; hintKey = stateKey(); hintMove = path[0];
    }
    sel = hintMove[0];
    cursor = hintMove[0];
    sfx.select();
    showMsg('★ Jump the ringed marble into the glowing hole · ' + hintPath.length + ' jumps to one marble', 'good');
    updateHud();
  }

  function burst(x, y, colors, n) {
    if (reduced) return;
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 180;
      particles.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60,
                       life: 0.7 + Math.random() * 0.5, t: 0, color: colors[i % colors.length] });
    }
  }

  function jump(m) {
    history.push(pegs.slice());
    pegs[m[0]] = false; pegs[m[1]] = false; pegs[m[2]] = true;
    if (hintPath && hintPath.length && hintPath[0][0] === m[0] && hintPath[0][2] === m[2]) {
      hintPath = hintPath.slice(1); hintKey = stateKey();
      hintMove = hintPath.length ? hintPath[0] : null;
    } else { hintPath = null; hintMove = null; }
    sel = movesFrom(m[2]).length ? m[2] : -1;
    cursor = m[2];
    anim = reduced ? null : { a: m[0], o: m[1], t: m[2], k: 0 };
    sfx.jump();
    var p = xy(m[1]);
    burst(p.x, p.y, ['#ffd166', '#ffffff', '#4f8fc8'], 10);
    srEl.textContent = left() + ' pegs left.';
    saveGame();
    updateHud();
    if (!anim) afterJump();
  }
  function afterJump() {
    if (screen === 'play' && !anyMove()) finish();
  }

  function undo() {
    if (!history.length || anim) return;
    pegs = history.pop();
    sel = -1; hintMove = null; hintPath = null;
    sfx.undo();
    if (screen === 'over') setScreen('play');
    saveGame();
    updateHud();
    srEl.textContent = 'Undone. ' + left() + ' pegs left.';
  }

  function finish() {
    var n = left();
    var center = n === 1 && centerIdx >= 0 && pegs[centerIdx];
    var rank = n === 1 ? (center ? 'Genius' : 'Excellent') : n === 2 ? 'Very good' : n <= 4 ? 'Good' : 'Keep trying';
    var key = 'best-' + boardIdx, b = store.get(key, 99), rec = n < b;
    if (rec) store.set(key, n);
    store.del('save');
    if (n === 1) { sfx.win(); burst(geo.bx, geo.by, ['#ffd166', '#ffffff', '#e8463c', '#4f8fc8'], 70); }
    else sfx.lose();
    $('ov-title').textContent = BOARDS[boardIdx].mark + ' ' + BOARDS[boardIdx].label + ' board';
    $('ov-name').textContent = rank;
    $('ov-text').textContent =
      (center ? 'One peg left, right in the center — the classic perfect finish!'
        : n === 1 ? 'Only one peg left. Perfect!'
        : 'No more jumps possible. ' + n + ' pegs left.') +
      '\n' + history.length + ' jumps · ' + Math.floor(timeSec / 60) + ':' + String(Math.floor(timeSec % 60)).padStart(2, '0') +
      ' · Best ' + Math.min(b, n) + ' left' + (rec && b !== 99 ? ' · New record!' : '');
    $('ov-primary').textContent = 'Play again';
    $('ov-secondary').textContent = 'Undo last jump';
    setScreen('over');
    $('ov-primary').focus();
  }

  function pauseGame() {
    if (screen !== 'play') return;
    $('ov-title').textContent = BOARDS[boardIdx].mark + ' ' + BOARDS[boardIdx].label + ' board';
    $('ov-name').textContent = 'Paused';
    $('ov-text').textContent = left() + ' pegs left · ' + history.length + ' jumps. Jump a marble over its neighbour into an empty hole; the marble you jump over is removed.';
    $('ov-primary').textContent = 'Resume';
    $('ov-secondary').textContent = 'Restart board';
    setScreen('pause');
    saveGame();
    $('ov-primary').focus();
  }

  // ── geometria e disegno ──
  function layout() {
    var W = geo.W, H = geo.H;
    var portrait = W <= 640;
    var top = portrait ? 150 : (H <= 520 ? 72 : 112);
    var bottom = portrait ? 96 : (H <= 520 ? 68 : 92);
    var minX = Math.min.apply(null, holes.map(function (h) { return h.x; }));
    var maxX = Math.max.apply(null, holes.map(function (h) { return h.x; }));
    var minY = Math.min.apply(null, holes.map(function (h) { return h.y; }));
    var maxY = Math.max.apply(null, holes.map(function (h) { return h.y; }));
    var mx = (maxX + minX) / 2, my = (maxY + minY) / 2;
    var rad = Math.max.apply(null, holes.map(function (h) {
      return Math.hypot(h.x - mx, h.y - my);
    })) + 0.95;
    var size = Math.min(W - 32, H - top - bottom, 780);
    var u = size / (rad * 2);
    geo.u = u; geo.R = rad * u;
    geo.cx = W / 2 - mx * u;
    geo.cy = top + (H - top - bottom) / 2 - my * u;
    geo.bx = W / 2;
    geo.by = top + (H - top - bottom) / 2;
  }
  function xy(i) { return { x: geo.cx + holes[i].x * geo.u, y: geo.cy + holes[i].y * geo.u }; }

  function marble(x, y, r, base) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(x + r * 0.15, y + r * 0.45, r * 0.9, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, '#dff1ff');
    g.addColorStop(0.35, base);
    g.addColorStop(1, '#1d4e79');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(223,241,255,.55)';
    ctx.lineWidth = Math.max(1, r * 0.14); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, r * 0.58, 3.4, 5.4); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.42, r * 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function draw(now) {
    var W = geo.W, H = geo.H;
    if (!W) return;
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    var bg = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H / 2, Math.max(W, H) * 0.78);
    if (light) { bg.addColorStop(0, '#f3e5c8'); bg.addColorStop(0.6, '#e8d5ae'); bg.addColorStop(1, '#cdb181'); }
    else { bg.addColorStop(0, '#256e49'); bg.addColorStop(0.55, '#1d5c3d'); bg.addColorStop(1, '#0e3320'); }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // felt / linen grain, deterministic so it never shimmers
    ctx.fillStyle = light ? 'rgba(120,90,40,.07)' : 'rgba(255,248,232,.05)';
    for (var gi = 0; gi < 260; gi++) {
      var gx = ((gi * 197) % 997) / 997 * W, gy = ((gi * 389) % 991) / 991 * H;
      ctx.fillRect(gx, gy, 2.4, 1.2);
    }
    // walnut table edge along the bottom
    ctx.fillStyle = light ? '#a97a45' : '#4a2f16';
    ctx.fillRect(0, H - 14, W, 14);
    ctx.fillStyle = 'rgba(255,225,180,.35)';
    ctx.fillRect(0, H - 14, W, 2);
    if (!holes.length) build(boardIdx);
    layout();
    var u = geo.u, R = geo.R, bx = geo.bx, by = geo.by;

    // tavola rotonda di legno
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.beginPath(); ctx.ellipse(bx, by + R * 0.06, R, R * 0.98, 0, 0, Math.PI * 2); ctx.fill();
    var wood = ctx.createRadialGradient(bx - R * 0.35, by - R * 0.4, R * 0.1, bx, by, R);
    wood.addColorStop(0, '#c98d52');
    wood.addColorStop(0.7, '#b07a45');
    wood.addColorStop(1, '#7a4b22');
    ctx.fillStyle = wood;
    ctx.beginPath(); ctx.arc(bx, by, R, 0, Math.PI * 2); ctx.fill();
    ctx.clip();
    for (var k = 1; k < 8; k++) {
      ctx.strokeStyle = 'rgba(60,30,10,' + (0.05 + (k % 2) * 0.04) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, R * k / 8, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,20,5,.65)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(bx, by, R - 1.5, 0, Math.PI * 2); ctx.stroke();
    // groove that collects the removed marbles + brass inlay
    ctx.strokeStyle = 'rgba(60,32,10,.5)';
    ctx.lineWidth = Math.max(6, u * 0.42);
    ctx.beginPath(); ctx.arc(bx, by, R - u * 0.34, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(217,164,65,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, by, R - u * 0.58, 0, Math.PI * 2); ctx.stroke();

    // canalina con le biglie tolte
    var removed = holes.length - 1 - left();
    for (var q = 0; q < removed; q++) {
      var a = -Math.PI / 2 + (q + 0.5) * (Math.PI * 2 / (holes.length + 2));
      marble(bx + Math.cos(a) * (R - u * 0.34), by + Math.sin(a) * (R - u * 0.34), u * 0.16, '#8fb8d8');
    }

    var targets = sel >= 0 ? movesFrom(sel).map(function (m) { return m[2]; }) : [];
    var pulse = reduced ? 0.75 : 0.55 + 0.3 * Math.sin(now / 280);

    holes.forEach(function (h, i) {
      var p = xy(i), r = u * 0.26;
      var g = ctx.createRadialGradient(p.x, p.y - r * 0.3, 0, p.x, p.y, r);
      g.addColorStop(0, '#2a1608'); g.addColorStop(1, '#6b4320');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,225,180,.35)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y + 0.5, r, 0.2, Math.PI - 0.2); ctx.stroke();
      if (i === centerIdx && !pegs[i]) {
        ctx.fillStyle = 'rgba(255,209,102,.85)';
        ctx.font = '700 ' + Math.max(10, u * 0.3) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('★', p.x, p.y + 1);
      }
      if (targets.indexOf(i) >= 0) {
        ctx.fillStyle = 'rgba(255,214,102,' + pulse + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.62, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.05, 0, Math.PI * 2); ctx.stroke();
      }
    });

    // freccia hint
    if (hintMove && screen === 'play') {
      var ha = xy(hintMove[0]), ht = xy(hintMove[2]);
      ctx.save();
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = Math.max(3, u * 0.09);
      ctx.setLineDash([u * 0.18, u * 0.13]);
      ctx.beginPath();
      ctx.moveTo(ha.x, ha.y - u * 0.45);
      ctx.quadraticCurveTo((ha.x + ht.x) / 2, Math.min(ha.y, ht.y) - u * 0.95, ht.x, ht.y - u * 0.45);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(ht.x, ht.y, u * 0.13, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    holes.forEach(function (h, i) {
      if (!pegs[i] || (anim && anim.t === i)) return;
      var p = xy(i), r = u * 0.36;
      var can = screen === 'play' && movesFrom(i).length > 0;
      if (i === sel) {
        ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(p.x, p.y - 4, r * 1.22, 0, Math.PI * 2); ctx.stroke();
      }
      if (hintMove && hintMove[0] === i && screen === 'play') {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.38, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      marble(p.x, p.y - (i === sel ? 4 : 0), r, can || screen === 'over' ? '#4f8fc8' : '#3f6f99');
    });

    if (anim) {
      var pa = xy(anim.a), pt = xy(anim.t), kk = Math.min(1, anim.k);
      var e = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
      marble(pa.x + (pt.x - pa.x) * e, pa.y + (pt.y - pa.y) * e - Math.sin(e * Math.PI) * u * 0.5,
             u * 0.36, '#4f8fc8');
    }

    if (cursor >= 0 && screen === 'play') {
      var pc = xy(cursor);
      ctx.save();
      ctx.strokeStyle = light ? 'rgba(60,35,10,.8)' : 'rgba(255,255,255,.85)';
      ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(pc.x, pc.y, u * 0.5, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    particles.forEach(function (pt2) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - pt2.t / pt2.life);
      ctx.fillStyle = pt2.color;
      ctx.beginPath(); ctx.arc(pt2.x, pt2.y, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
  }

  // ── input ──
  function activate(i) {
    if (screen !== 'play' || anim || i < 0) return;
    cursor = i;
    if (pegs[i]) {
      if (i === sel) {
        // la biglia dell'hint resta selezionata: toccarla non deve annullare il salto suggerito
        if (hintMove && hintMove[0] === i) return;
        sel = -1; updateHud(); return;
      }
      if (!movesFrom(i).length) {
        sfx.bad();
        showMsg('That marble cannot jump — it needs a neighbour and an empty hole beyond', 'bad');
        return;
      }
      sel = i;
      sfx.select();
      return;
    }
    if (sel >= 0) {
      var m = movesFrom(sel).find(function (x) { return x[2] === i; });
      if (m) { jump(m); return; }
      sfx.bad();
      showMsg('Jump into a glowing hole, two steps away in a straight line', 'bad');
      return;
    }
    sfx.bad();
    showMsg('Start on a marble that can jump', 'bad');
  }

  canvas.addEventListener('pointerdown', function (ev) {
    if (screen !== 'play') return;
    var rect = canvas.getBoundingClientRect();
    var x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    var hit = -1, bd = geo.u * 0.55;
    holes.forEach(function (h, i) {
      var p = xy(i), d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; hit = i; }
    });
    if (hit >= 0) activate(hit);
    else sel = -1;
  });

  function moveCursor(dx, dy) {
    if (cursor < 0) { cursor = 0; return; }
    var from = holes[cursor], best = -1, bestScore = 1e9;
    holes.forEach(function (h, i) {
      if (i === cursor) return;
      var vx = h.x - from.x, vy = h.y - from.y;
      var dot = vx * dx + vy * dy;
      if (dot <= 0.1) return;
      var score = Math.hypot(vx, vy) + Math.abs(vx * dy - vy * dx) * 2;
      if (score < bestScore) { bestScore = score; best = i; }
    });
    if (best >= 0) cursor = best;
  }

  document.addEventListener('keydown', function (ev) {
    var code = ev.code;
    if (code === 'KeyM') { toggleSound(); return; }
    if (code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
    if (screen === 'play') {
      if (code === 'Escape' || code === 'KeyP') { ev.preventDefault(); pauseGame(); }
      else if (code === 'KeyZ') undo();
      else if (code === 'KeyH') doHint();
      else if (code === 'ArrowLeft') { ev.preventDefault(); moveCursor(-1, 0); }
      else if (code === 'ArrowRight') { ev.preventDefault(); moveCursor(1, 0); }
      else if (code === 'ArrowUp') { ev.preventDefault(); moveCursor(0, -1); }
      else if (code === 'ArrowDown') { ev.preventDefault(); moveCursor(0, 1); }
      else if (code === 'Enter' || code === 'Space') {
        if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
        ev.preventDefault(); activate(cursor);
      }
    } else if (screen === 'pause' && (code === 'Escape' || code === 'KeyP')) {
      ev.preventDefault(); setScreen('play');
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && screen === 'play') pauseGame();
  });

  function toggleSound() {
    muted = !muted;
    store.set('muted', muted);
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', String(!muted));
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    if (!muted) sfx.select();
  }

  BOARDS.forEach(function (B, i) {
    $('btn-board-' + i).addEventListener('click', function () { newGame(i, true); this.blur(); });
  });
  $('btn-continue').addEventListener('click', function () { continueGame(); this.blur(); });
  $('btn-undo').addEventListener('click', function () { undo(); this.blur(); });
  $('btn-hint').addEventListener('click', function () { doHint(); this.blur(); });
  $('btn-restart').addEventListener('click', function () { newGame(boardIdx, false); this.blur(); });
  $('btn-pause').addEventListener('click', function () { pauseGame(); this.blur(); });
  $('btn-sound').addEventListener('click', function () { toggleSound(); this.blur(); });
  $('ov-primary').addEventListener('click', function () {
    this.blur();
    if (screen === 'pause') setScreen('play');
    else if (screen === 'over') newGame(boardIdx, true);
  });
  $('ov-secondary').addEventListener('click', function () {
    this.blur();
    if (screen === 'pause') newGame(boardIdx, false);
    else if (screen === 'over') undo();
  });
  $('ov-menu').addEventListener('click', function () { this.blur(); saveGame(); setScreen('start'); });

  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    this.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  // ── loop e resize ──
  var lastT = 0;
  function frame(now) {
    var dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0);
    lastT = now;
    if (screen === 'play') {
      timeSec += dt;
      if (anim) {
        anim.k += dt / 0.26;
        if (anim.k >= 1) { anim = null; afterJump(); }
      }
    }
    particles = particles.filter(function (p) {
      p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 320 * dt;
      return p.t < p.life;
    });
    draw(now);
    window.requestAnimationFrame(frame);
  }
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    geo.W = window.innerWidth; geo.H = window.innerHeight;
    canvas.width = Math.round(geo.W * dpr);
    canvas.height = Math.round(geo.H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('pewplay-theme', function () { /* il disegno segue il tema a ogni frame */ });

  // hook per prove e screenshot (ricetta)
  window.__peg = {
    state: function () {
      return { screen: screen, board: boardIdx, holes: holes.length, pegs: left(),
               jumps: history.length, sel: sel, cursor: cursor,
               moves: adj.filter(function (m) { return pegs[m[0]] && pegs[m[1]] && !pegs[m[2]]; }).length,
               hint: hintMove, best: bestOf(boardIdx) };
    },
    holeXY: function (i) { layout(); var p = xy(i); return { x: p.x, y: p.y }; },
    arrange: function (n) {
      // posizioni vere raggiunte giocando salti di una soluzione
      newGame(n === 2 ? 1 : n === 3 ? 2 : 0, false);
      var path = solve();
      var steps = [0, 8, 6, 4][n] || 0;
      for (var k = 0; k < steps && path && k < path.length; k++) {
        history.push(pegs.slice());
        var m = path[k];
        pegs[m[0]] = false; pegs[m[1]] = false; pegs[m[2]] = true;
      }
      anim = null;
      sel = pegs.findIndex(function (p, i) { return p && movesFrom(i).length; });
      cursor = sel;
      if (n === 3) doHint();
      updateHud();
      return window.__peg.state();
    }
  };

  build(boardIdx);
  if (muted) {
    $('btn-sound').setAttribute('aria-pressed', 'false');
    $('btn-sound').setAttribute('aria-label', 'Sound off');
  }
  resize();
  setScreen('start');
  window.requestAnimationFrame(frame);
})();
