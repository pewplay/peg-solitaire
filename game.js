// ================================================================
//  PEG SOLITAIRE — PewPlay
//  @bg #2a1a10
//  @accent #f0b429
//  @files art.js
//  Il solitario della tavola a croce: salta una biglia sopra l'altra
//  e toglila. Lascia una sola biglia, possibilmente al centro.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, easeInOut } = PP;
  const A = PP.art;

  const GAME_ID = 'peg-solitaire';
  const BOARDS = [
    { label: 'English', desc: 'The classic 33-hole cross', shape: ['..###..', '..###..', '#######', '###.###', '#######', '..###..', '..###..'] },
    { label: 'European', desc: '37 holes, with extra corners', shape: ['..###..', '.#####.', '#######', '###.###', '#######', '.#####.', '..###..'], start: [1, 2] },
    { label: 'Triangle', desc: '15 holes, a quick warm-up', tri: true },
  ];

  let boardIdx = 0;
  let holes, pegs, sel, anim, history, over, time, adj;
  let geo = {};

  function build() {
    const B = BOARDS[boardIdx];
    holes = []; pegs = [];
    if (B.tri) {
      for (let r = 0; r < 5; r++) for (let c = 0; c <= r; c++) holes.push({ r, c, x: c - r / 2, y: r * 0.866 });
      pegs = holes.map((_, i) => i !== 0);
    } else {
      B.shape.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') { holes.push({ r: y, c: x, x, y }); pegs.push(ch === '#'); } }));
      // nella versione europea il buco iniziale è spostato, altrimenti non ha soluzione
      if (B.start) { pegs = pegs.map(() => true); pegs[holes.findIndex(h => h.r === B.start[0] && h.c === B.start[1])] = false; }
    }
    // salti possibili: [da, sopra, a]
    adj = [];
    const find = (r, c) => holes.findIndex(h => h.r === r && h.c === c);
    const dirs = B.tri ? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1]] : [[0, 1], [0, -1], [1, 0], [-1, 0]];
    holes.forEach((h, i) => { for (const [dr, dc] of dirs) { const o = find(h.r + dr, h.c + dc), t = find(h.r + 2 * dr, h.c + 2 * dc); if (o >= 0 && t >= 0) adj.push([i, o, t]); } });
  }
  function start() {
    build(); sel = -1; anim = null; history = []; over = false; time = 0;
    store.set('played', store.get('played', 0) + 1);
  }
  const movesFrom = i => adj.filter(([a, o, t]) => a === i && pegs[a] && pegs[o] && !pegs[t]);
  const anyMove = () => adj.some(([a, o, t]) => pegs[a] && pegs[o] && !pegs[t]);
  const left = () => pegs.filter(Boolean).length;

  function jump(a, o, t) {
    history.push(pegs.slice());
    pegs[a] = false; pegs[o] = false; pegs[t] = true;
    anim = { a, o, t, k: 0 };
    sel = movesFrom(t).length ? t : -1;
    sfx.tone(420, 0.05, 'triangle', 0.08); setTimeout(() => sfx.tone(300, 0.06, 'sine', 0.06), 150);
    const p = xy(o); PP.burst(p.x, p.y, ['#f0b429', '#fff'], 8, 140, 3, 0.4, 200);
  }
  function finish() {
    over = true;
    const n = left();
    const centerIdx = BOARDS[boardIdx].tri ? -1 : holes.findIndex(h => h.r === 3 && h.c === 3);
    const center = n === 1 && centerIdx >= 0 && pegs[centerIdx];
    const rank = n === 1 ? (center ? 'Genius' : 'Excellent') : n === 2 ? 'Very good' : n <= 4 ? 'Good' : 'Keep trying';
    const key = `best-${boardIdx}`, b = store.get(key, 99), rec = n < b;
    if (rec) store.set(key, n);
    if (n === 1) { sfx.win(); PP.burst(PP.W / 2, PP.H / 2, ['#f0b429', '#fff', '#e8463c'], 70, 440, 5, 1.5, 300); } else sfx.lose();
    PP.game.overDelay = 1000;
    PP.result({ title: rank, text: center ? 'One peg left, right in the center!' : n === 1 ? 'Only one peg left!' : 'No more jumps possible.', score: n, label: n === 1 ? 'peg left' : 'pegs left', record: rec && b !== 99, stats: [{ label: 'Best', value: Math.min(b, n) }] });
  }

  // ── GEOMETRIA ───────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, top = 58, tri = BOARDS[boardIdx].tri;
    const minX = Math.min(...holes.map(h => h.x)), maxX = Math.max(...holes.map(h => h.x)), maxY = Math.max(...holes.map(h => h.y));
    const mx = (maxX + minX) / 2, my = maxY / 2;
    const rad = Math.max(...holes.map(h => Math.hypot(h.x - mx, h.y - my))) + 0.95;   // raggio in unità di buca
    const size = Math.min(W - 24, H - top - 70, 700);
    const u = size / (rad * 2);
    geo = { W, H, size, u, rad, cx: W / 2 - mx * u, cy: top + (H - top - 70) / 2 - my * u, tri };
  }
  const xy = i => ({ x: geo.cx + holes[i].x * geo.u, y: geo.cy + holes[i].y * geo.u });

  function draw(ctx, W, H) {
    if (!holes) build();
    layout();
    A.fillTex(ctx, 'leather', { color: '#3a2416', seed: 17 }, 0, 0, W, H);
    A.vignette(ctx, W, H, 0.6);
    const { u } = geo;
    // tavola rotonda di legno tornito
    const bx = geo.cx + ((Math.min(...holes.map(h => h.x)) + Math.max(...holes.map(h => h.x))) / 2) * u, by = geo.cy + (Math.max(...holes.map(h => h.y)) / 2) * u;
    const R = geo.rad * u;
    A.drop(ctx, 34, 16, 0.6, () => { ctx.fillStyle = '#8a5a33'; ctx.beginPath(); ctx.arc(bx, by, R, 0, Math.PI * 2); ctx.fill(); });
    ctx.save(); ctx.beginPath(); ctx.arc(bx, by, R, 0, Math.PI * 2); ctx.clip();
    A.fillTex(ctx, 'wood', { color: '#b07a45', dark: '#7a4b22', rings: 16, seed: 23, warp: 0.6 }, bx - R, by - R, 2 * R, 2 * R);
    // anelli del tornio
    for (let k = 1; k < 8; k++) { ctx.strokeStyle = `rgba(60,30,10,${0.05 + (k % 2) * 0.04})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(bx, by, R * k / 8, 0, Math.PI * 2); ctx.stroke(); }
    const sh = ctx.createRadialGradient(bx - R * 0.3, by - R * 0.4, 0, bx, by, R); sh.addColorStop(0, 'rgba(255,230,190,.25)'); sh.addColorStop(1, 'rgba(0,0,0,.3)');
    ctx.fillStyle = sh; ctx.fillRect(bx - R, by - R, 2 * R, 2 * R);
    ctx.restore();
    ctx.strokeStyle = 'rgba(40,20,5,.6)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(bx, by, R - 1.5, 0, Math.PI * 2); ctx.stroke();
    // canalina con le biglie tolte
    const removed = holes.length - 1 - left() + (BOARDS[boardIdx].tri || BOARDS[boardIdx].start ? 0 : 0);
    for (let k = 0; k < removed; k++) { const a = -Math.PI / 2 + (k + 0.5) * (Math.PI * 2 / (holes.length + 2)); A.ball(ctx, bx + Math.cos(a) * (R - u * 0.32), by + Math.sin(a) * (R - u * 0.32), u * 0.2, '#8fb8d8'); }
    const targets = sel >= 0 ? movesFrom(sel).map(m => m[2]) : [];
    holes.forEach((h, i) => {
      const p = xy(i), r = u * 0.26;
      const g = ctx.createRadialGradient(p.x, p.y - r * 0.3, 0, p.x, p.y, r); g.addColorStop(0, '#2a1608'); g.addColorStop(1, '#6b4320');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,225,180,.3)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(p.x, p.y + 0.5, r, 0.2, Math.PI - 0.2); ctx.stroke();
      if (targets.includes(i)) { ctx.fillStyle = `rgba(255,214,102,${0.5 + 0.3 * Math.sin(PP.time * 6)})`; ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.6, 0, Math.PI * 2); ctx.fill(); }
    });
    // biglie di vetro
    holes.forEach((h, i) => {
      if (!pegs[i] || (anim && anim.t === i && anim.k < 1)) return;
      const p = xy(i), r = u * 0.36, can = !over && movesFrom(i).length > 0;
      if (i === sel) A.glow(ctx, p.x, p.y, r * 2, '#ffd166', 0.6);
      A.shadow(ctx, p.x + r * 0.15, p.y + r * 0.4, r * 0.9, r * 0.5, 0.45);
      A.ball(ctx, p.x, p.y - (i === sel ? 4 : 0), r, can || over ? '#4f8fc8' : '#3f6f99', { light: 0.6 });
    });
    if (anim && anim.k < 1) {
      const a = xy(anim.a), t = xy(anim.t), k = easeInOut(clamp(anim.k, 0, 1));
      A.ball(ctx, lerp(a.x, t.x, k), lerp(a.y, t.y, k) - Math.sin(k * Math.PI) * u * 0.5, u * 0.36, '#4f8fc8', { light: 0.6 });
    }
    PP.drawFx();
    PP.text(`${left()} pegs left`, 14, 24, 17, '#fff', 'left', 850);
    const b = store.get(`best-${boardIdx}`, 99);
    PP.text(`${BOARDS[boardIdx].label} board · best ${b === 99 ? '–' : b}`, 14, 44, 11.5, 'rgba(255,255,255,.7)', 'left', 650);
    btns.undo = A.button(ctx, W / 2 - 108, H - 56, 100, 42, 'Undo', { disabled: !(history && history.length) || over });
    btns.restart = A.button(ctx, W / 2 + 8, H - 56, 100, 42, 'Restart', { disabled: !(history && history.length) });
    A.grain(ctx, W, H, 0.04);
  }
  const btns = {};

  function pointerDown(p) {
    if (!pegs) return;
    if (A.hit(p, btns.undo)) { const h = history.pop(); if (h) { pegs = h; sel = -1; anim = null; } return; }
    if (A.hit(p, btns.restart)) { const b = boardIdx; build(); boardIdx = b; sel = -1; history = []; anim = null; over = false; return; }
    if (over) return;
    let hit = -1, bd = geo.u * 0.5;
    holes.forEach((h, i) => { const q = xy(i), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; hit = i; } });
    if (hit < 0) { sel = -1; return; }
    if (pegs[hit]) {
      const m = movesFrom(hit);
      if (!m.length) { sfx.tone(170, 0.05, 'square', 0.04); sel = -1; return; }
      // una sola mossa possibile: salta subito
      sel = hit; sfx.tone(560, 0.03, 'sine', 0.05);
      return;
    }
    if (sel >= 0) { const m = movesFrom(sel).find(x => x[2] === hit); if (m) return jump(...m); }
    sfx.tone(170, 0.05, 'square', 0.04);
  }
  function keyDown(code) { if (code === 'KeyZ') { const h = history.pop(); if (h) { pegs = h; sel = -1; } } }
  function update(dt) {
    if (!pegs) return;
    time += dt;
    if (anim) { anim.k += dt * 4; if (anim.k >= 1) { anim = null; if (!anyMove() && !over) finish(); } }
  }

  function demo(n) {
    boardIdx = n === 2 ? 1 : 0;
    start();
    const steps = [0, 8, 14, 3][n];
    for (let k = 0; k < steps; k++) { const m = adj.find(([a, o, t]) => pegs[a] && pegs[o] && !pegs[t]); if (m) { jump(...m); anim = null; } }
    PP.clearFx(); sel = n === 3 ? holes.findIndex((h, i) => pegs[i] && movesFrom(i).length) : -1;
  }

  function icon(c, S) {
    A.fillTex(c, 'wood', { color: '#b07a45', dark: '#7a4b22', rings: 12, seed: 23 }, 0, 0, S, S);
    const u = S / 7.6, o = S / 2 - 3 * u;
    BOARDS[0].shape.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const px = o + x * u, py = o + y * u;
      c.fillStyle = '#4a2c12'; c.beginPath(); c.arc(px, py, u * 0.26, 0, 7); c.fill();
      if ((x + y) % 3 !== 0 && !(x === 3 && y === 3)) A.ball(c, px, py, u * 0.36, '#4f8fc8', { light: 0.6 });
    }));
  }

  PP.run({
    id: GAME_ID,
    title: 'Peg Solitaire',
    intro: 'Jump a marble over its neighbour into an empty hole to remove the one you jumped.\nFinish with a single marble — in the center if you can.',
    stats: () => { const b = store.get(`best-${boardIdx}`, 99); return [{ label: 'Best', value: b === 99 ? '–' : `${b} left`, hi: true }, { label: 'Games', value: store.get('played', 0) }]; },
    choices: () => [{ label: 'Board', style: 'cards', value: boardIdx, options: BOARDS, onChange: i => { boardIdx = i; store.set('board', i); holes = null; PP.showMain(); } }],
    pauseText: () => `${left()} pegs left`,
    init() { boardIdx = store.get('board', 0); },
    start, update, draw, pointerDown, keyDown, demo, icon,
  });
})();
