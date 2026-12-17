(() => {
  'use strict';

  // ---------- Constants ----------
  const W = 360, H = 640;
  const LANES = [60, 180, 300];
  const PLAYER_Y = H - 96;

  const SKINS = [
    { id: 'cyan', name: 'Cyan Vector', color: '#00f0ff', cost: 0 },
    { id: 'pink', name: 'Hot Pink', color: '#ff2bd6', cost: 150 },
    { id: 'gold', name: 'Solar Gold', color: '#ffd23f', cost: 400 },
    { id: 'ghost', name: 'Void Ghost', color: '#9dff6a', cost: 0, needs: 'untouchable' }
  ];

  const POWERS = {
    shield: { name: 'Shield', color: '#00f0ff', label: 'S', dur: 6 },
    slow: { name: 'Slow motion', color: '#b57bff', label: 'T', dur: 5 },
    x2: { name: 'Double score', color: '#ffd23f', label: '2x', dur: 8 }
  };
  const POWER_KEYS = Object.keys(POWERS);

  const MISSIONS = [
    { id: 'survive30', text: 'Survive 30 seconds in one run', goal: 30, reward: 50, prog: () => save.best.t },
    { id: 'coins20', text: 'Collect 20 coins in one run', goal: 20, reward: 50, prog: () => save.best.coins },
    { id: 'score1000', text: 'Score 1000 in one run', goal: 1000, reward: 80, prog: () => save.best.score },
    { id: 'powers5', text: 'Pick up 5 power-ups in total', goal: 5, reward: 60, prog: () => save.totalPowers },
    { id: 'lifetime500', text: 'Collect 500 coins in total', goal: 500, reward: 100, prog: () => save.totalCoins }
  ];

  const ACHIEVEMENTS = [
    { id: 'first', text: 'Finish your first run', test: s => s.runs >= 1 },
    { id: 'rookie', text: 'Score 500 in a run', test: s => s.best.score >= 500 },
    { id: 'shield', text: 'Absorb a hit with a shield', test: s => s.shieldSaves >= 1 },
    { id: 'untouchable', text: 'Survive 90 seconds', test: s => s.best.t >= 90 },
    { id: 'collector', text: 'Collect 500 coins in total', test: s => s.totalCoins >= 500 }
  ];

  // ---------- Save data ----------
  const KEY = 'neonSurvival.v1';
  const fresh = () => ({
    high: 0, best: { t: 0, coins: 0, score: 0 }, bank: 0, totalCoins: 0, totalPowers: 0,
    shieldSaves: 0, runs: 0, sound: true, skin: 'cyan', owned: ['cyan'], ach: {}, missions: {}
  });
  let save = fresh();
  try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* storage unavailable */ }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ }
  }

  // ---------- Elements ----------
  const $ = id => document.getElementById(id);
  const cv = $('game'), ctx = cv.getContext('2d'), stage = $('stage');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // ---------- State ----------
  let state = 'menu'; // menu | playing | paused | over
  let run, player, obstacles, items, particles;
  let spawnT, powT, powReady, trailT, shake = 0, bgT = 0;
  let audioCtx = null;
  let last = performance.now();

  function resetRun() {
    run = { t: 0, score: 0, coins: 0, powers: 0, shieldSaves: 0 };
    player = { lane: 1, x: LANES[1], y: PLAYER_Y, shield: 0, slow: 0, x2: 0 };
    obstacles = []; items = []; particles = [];
    spawnT = 0.8; powT = 8; powReady = false; trailT = 0;
  }

  const skinColor = () => (SKINS.find(s => s.id === save.skin) || SKINS[0]).color;

  // ---------- Audio (synthesized, no assets) ----------
  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }
  function tone(f1, f2, dur, type, vol) {
    if (!save.sound) return;
    const a = ensureAudio();
    if (!a) return;
    const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  const SFX = {
    coin: () => tone(880, 1320, 0.12, 'sine', 0.12),
    power: () => tone(330, 990, 0.3, 'triangle', 0.15),
    hit: () => tone(220, 40, 0.5, 'sawtooth', 0.18),
    start: () => tone(440, 880, 0.2, 'square', 0.07),
    unlock: () => tone(660, 1760, 0.4, 'triangle', 0.12)
  };

  // ---------- Effects ----------
  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 180;
      particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.6, max: 0.6, c: color });
    }
    if (particles.length > 400) particles.splice(0, particles.length - 400);
  }
  function updateParticles(dt) {
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
  }

  // ---------- Spawning ----------
  function spawnRow(diff) {
    const y = -30, blocked = [];
    const r = Math.random();
    if (r < 0.22 && diff > 0.1) {
      // Wall with one gap
      const gap = (Math.random() * 3) | 0;
      for (let i = 0; i < 3; i++) {
        if (i === gap) continue;
        obstacles.push({ type: 'wall', x: LANES[i], y, w: 112, h: 26 });
        blocked.push(i);
      }
    } else if (r < 0.42 && diff > 0.2) {
      // Drone that sways inside its lane
      const l = (Math.random() * 3) | 0;
      obstacles.push({ type: 'drone', cx: LANES[l], x: LANES[l], y, w: 40, h: 40, ph: Math.random() * 6 });
      blocked.push(l);
    } else {
      // One or two blocks, never all three lanes
      const count = diff > 0.35 && Math.random() < 0.35 ? 2 : 1;
      const picks = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, count);
      for (const l of picks) {
        obstacles.push({ type: 'block', x: LANES[l], y, w: 96, h: 30 });
        blocked.push(l);
      }
    }
    const free = [0, 1, 2].filter(l => !blocked.includes(l));
    if (powReady) {
      powReady = false;
      const l = free[(Math.random() * free.length) | 0];
      const k = POWER_KEYS[(Math.random() * POWER_KEYS.length) | 0];
      items.push({ kind: 'power', ptype: k, x: LANES[l], y: y - 90, got: false });
    } else if (Math.random() < 0.75) {
      const l = free[(Math.random() * free.length) | 0];
      items.push({ kind: 'coin', x: LANES[l], y: y - 90, got: false });
    }
  }

  // ---------- Update ----------
  function update(dt) {
    run.t += dt;
    const diff = Math.min(1, run.t / 150);
    const mult = player.x2 > 0 ? 2 : 1;
    const v = (230 + diff * 300) * (player.slow > 0 ? 0.5 : 1);

    run.score += dt * 10 * mult;
    for (const k of POWER_KEYS) if (player[k] > 0) player[k] = Math.max(0, player[k] - dt);

    player.x += (LANES[player.lane] - player.x) * Math.min(1, dt * 14);

    trailT -= dt;
    if (trailT <= 0) {
      trailT = 0.03;
      particles.push({ x: player.x, y: PLAYER_Y + 14, vx: 0, vy: 50, life: 0.35, max: 0.35, c: skinColor() });
    }

    spawnT -= dt;
    if (spawnT <= 0) {
      spawnRow(diff);
      spawnT = Math.max(0.5, 1.2 - diff * 0.6) * (0.85 + Math.random() * 0.3);
    }
    powT -= dt;
    if (powT <= 0) { powReady = true; powT = 9 + Math.random() * 6; }

    for (const o of obstacles) {
      o.y += v * dt;
      if (o.type === 'drone') o.x = o.cx + Math.sin(run.t * 3 + o.ph) * 22;
    }
    for (const it of items) it.y += v * dt;
    obstacles = obstacles.filter(o => o.y < H + 80);
    items = items.filter(it => it.y < H + 40 && !it.got);

    // Obstacle collisions
    const px = player.x, py = PLAYER_Y;
    let absorbed = false;
    for (const o of obstacles) {
      if (o.hit) continue;
      if (Math.abs(px - o.x) < o.w / 2 + 10 && Math.abs(py - o.y) < o.h / 2 + 10) {
        if (player.shield > 0 || absorbed) {
          // One shield absorbs one impact; any other obstacle touching the same frame is also removed
          if (!absorbed) {
            absorbed = true;
            player.shield = 0;
            run.shieldSaves++;
            save.shieldSaves++;
            burst(px, py, POWERS.shield.color, 30);
            shake = 0.25;
            SFX.power();
          }
          o.hit = true;
        } else {
          gameOver();
          return;
        }
      }
    }
    obstacles = obstacles.filter(o => !o.hit);

    // Pickups
    for (const it of items) {
      if (it.got) continue;
      const dx = it.x - px, dy = it.y - py;
      if (dx * dx + dy * dy < 24 * 24) {
        it.got = true;
        if (it.kind === 'coin') {
          run.coins++;
          run.score += 5 * mult;
          save.bank++;
          save.totalCoins++;
          burst(it.x, it.y, POWERS.x2.color, 10);
          SFX.coin();
        } else {
          run.powers++;
          save.totalPowers++;
          player[it.ptype] = POWERS[it.ptype].dur;
          burst(it.x, it.y, POWERS[it.ptype].color, 18);
          SFX.power();
        }
      }
    }
    items = items.filter(it => !it.got);

    hud();
  }

  const hudCache = {};
  function setHud(id, val) {
    if (hudCache[id] !== val) { hudCache[id] = val; $(id).textContent = val; }
  }
  function hud() {
    setHud('hScore', Math.floor(run.score));
    setHud('hBest', save.high);
    setHud('hCoins', run.coins);
  }

  // ---------- Game flow ----------
  function startGame() {
    ensureAudio();
    resetRun();
    state = 'playing';
    SFX.start();
    hud();
    showScreen(null);
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    persist(); // keep coins collected so far
    showScreen('pause');
  }

  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    showScreen(null);
  }

  function toMenu() {
    state = 'menu';
    resetRun();
    updateMenu();
    showScreen('menu');
  }

  function gameOver() {
    state = 'over';
    burst(player.x, PLAYER_Y, skinColor(), 40);
    shake = 0.6;
    SFX.hit();

    save.runs++;
    const score = Math.floor(run.score);
    const prevHigh = save.high;
    save.best.t = Math.max(save.best.t, run.t);
    save.best.coins = Math.max(save.best.coins, run.coins);
    save.best.score = Math.max(save.best.score, score);
    save.high = Math.max(save.high, score);
    checkMissions();
    checkAchievements();
    persist();

    $('oStats').textContent = `Score ${score}  ·  Coins ${run.coins}  ·  Time ${run.t.toFixed(1)}s`;
    $('oNote').textContent = score > prevHigh && score > 0 ? 'New high score!' : `Best ${save.high}`;
    setTimeout(() => { if (state === 'over') showScreen('over'); }, 650);
  }

  // ---------- Missions, achievements, toasts ----------
  function checkMissions() {
    for (const m of MISSIONS) {
      if (!save.missions[m.id] && m.prog() >= m.goal) {
        save.missions[m.id] = true;
        save.bank += m.reward;
        toast(`Mission complete: +${m.reward} coins`);
        SFX.unlock();
      }
    }
  }

  function checkAchievements() {
    for (const a of ACHIEVEMENTS) {
      if (!save.ach[a.id] && a.test(save)) {
        save.ach[a.id] = true;
        toast(`Achievement: ${a.text}`);
        SFX.unlock();
      }
    }
  }

  const toastQ = [];
  let toastBusy = false;
  function toast(msg) {
    toastQ.push(msg);
    if (!toastBusy) nextToast();
  }
  function nextToast() {
    const el = $('toast');
    if (!toastQ.length) {
      toastBusy = false;
      el.classList.remove('show');
      return;
    }
    toastBusy = true;
    el.textContent = toastQ.shift();
    el.classList.add('show');
    setTimeout(nextToast, 2000);
  }

  // ---------- Screens and panels ----------
  function showScreen(id) {
    for (const s of ['menu', 'pause', 'over', 'panel']) $(s).classList.toggle('show', s === id);
    stage.classList.toggle('playing', state === 'playing' || state === 'paused');
  }

  function openPanel(kind) {
    let title = '', html = '';
    if (kind === 'skins') {
      title = 'Skins';
      html = SKINS.map(s => {
        const owned = save.owned.includes(s.id);
        const locked = !!s.needs && !save.ach[s.needs];
        let label;
        if (locked) label = 'Locked';
        else if (save.skin === s.id) label = 'Equipped';
        else if (owned) label = 'Equip';
        else label = `Buy · ${s.cost}`;
        const disabled = locked || (!owned && save.bank < s.cost);
        return `<button class="row" data-skin="${s.id}" ${disabled ? 'disabled' : ''}>
          <i style="background:${s.color};box-shadow:0 0 12px ${s.color}"></i>
          <span>${s.name}</span><em>${label}</em></button>`;
      }).join('') + `<p class="note">Bank: ${save.bank} coins</p>`;
    } else if (kind === 'missions') {
      title = 'Missions';
      html = MISSIONS.map(m => {
        const p = Math.min(m.prog(), m.goal);
        const done = !!save.missions[m.id];
        const pct = Math.round((p / m.goal) * 100);
        const status = done ? `Complete · +${m.reward}` : `${Math.floor(p)} / ${m.goal}`;
        return `<div class="row col"><span>${m.text}</span>
          <div class="bar"><b style="width:${pct}%"></b></div><em>${status}</em></div>`;
      }).join('');
    } else {
      title = 'Achievements';
      html = ACHIEVEMENTS.map(a =>
        `<div class="row"><span>${a.text}</span><em>${save.ach[a.id] ? 'Unlocked' : 'Locked'}</em></div>`
      ).join('');
    }
    $('pTitle').textContent = title;
    $('pBody').innerHTML = html;
    showScreen('panel');
  }

  $('pBody').addEventListener('click', e => {
    const b = e.target.closest('[data-skin]');
    if (!b || b.disabled) return;
    const s = SKINS.find(x => x.id === b.dataset.skin);
    if (!s) return;
    if (!save.owned.includes(s.id)) {
      if (save.bank < s.cost) return;
      save.bank -= s.cost;
      save.owned.push(s.id);
    }
    save.skin = s.id;
    persist();
    openPanel('skins');
    updateMenu();
  });

  // ---------- Settings ----------
  function toggleSound() {
    save.sound = !save.sound;
    persist();
    syncSound();
  }
  function syncSound() {
    const label = save.sound ? 'Sound on' : 'Sound off';
    document.querySelectorAll('[data-sound]').forEach(b => { b.textContent = label; });
  }
  function updateMenu() {
    $('mBest').textContent = `Best ${save.high}`;
    $('mBank').textContent = `${save.bank} coins`;
    syncSound();
  }

  // ---------- Buttons ----------
  $('bPlay').onclick = startGame;
  $('bSkins').onclick = () => openPanel('skins');
  $('bMissions').onclick = () => openPanel('missions');
  $('bAch').onclick = () => openPanel('achievements');
  $('pBack').onclick = () => showScreen('menu');
  $('btnPause').onclick = () => (state === 'playing' ? pause() : resume());
  $('pResume').onclick = resume;
  $('pRestart').onclick = startGame;
  $('pMenu').onclick = toMenu;
  $('oRestart').onclick = startGame;
  $('oMenu').onclick = toMenu;
  document.querySelectorAll('[data-sound]').forEach(b => b.addEventListener('click', toggleSound));

  // ---------- Keyboard ----------
  function move(d) {
    if (state !== 'playing') return;
    player.lane = Math.max(0, Math.min(2, player.lane + d));
  }

  addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (state === 'playing' && ['arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) return;
    if (k === 'p' || k === 'escape') {
      if (state === 'playing') pause();
      else if (state === 'paused') resume();
    } else if (k === 'r' && state !== 'menu') {
      startGame();
    } else if (k === 'm') {
      toggleSound();
    } else if (k === 'arrowleft' || k === 'a') {
      move(-1);
    } else if (k === 'arrowright' || k === 'd') {
      move(1);
    } else if ((k === 'enter' || k === ' ') && state === 'menu' && $('menu').classList.contains('show') && document.activeElement === document.body) {
      startGame();
    }
  });

  // ---------- Touch and mouse ----------
  let downX = null;
  cv.addEventListener('pointerdown', e => {
    downX = e.clientX;
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* not supported: ignore */ }
  });
  cv.addEventListener('pointerup', e => {
    if (downX === null) return;
    const dx = e.clientX - downX;
    downX = null;
    if (Math.abs(dx) > 24) {
      move(dx > 0 ? 1 : -1);
    } else {
      const r = cv.getBoundingClientRect();
      move(e.clientX < r.left + r.width / 2 ? -1 : 1);
    }
  });
  cv.addEventListener('pointercancel', () => { downX = null; });

  // Auto-pause when the tab is hidden (required behaviour for web game hosts)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); persist(); }
  });
  addEventListener('pagehide', persist);

  // ---------- Drawing ----------
  function drawPlayer() {
    const c = skinColor();
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.shadowBlur = 20;
    ctx.shadowColor = c;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(0, -18); ctx.lineTo(14, 12); ctx.lineTo(0, 5); ctx.lineTo(-14, 12);
    ctx.closePath();
    ctx.fill();
    if (player.shield > 0) {
      ctx.strokeStyle = POWERS.shield.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 26, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawObstacle(o) {
    ctx.save();
    ctx.shadowBlur = 16;
    if (o.type === 'drone') {
      ctx.strokeStyle = '#ff9f1c';
      ctx.shadowColor = '#ff9f1c';
      ctx.lineWidth = 2.5;
      ctx.fillStyle = 'rgba(30, 10, 0, 0.9)';
      ctx.beginPath(); ctx.arc(o.x, o.y, o.w / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath(); ctx.arc(o.x, o.y, o.w / 5, 0, Math.PI * 2); ctx.fill();
    } else {
      const c = o.type === 'wall' ? '#ff3b5c' : '#ff2bd6';
      ctx.strokeStyle = c;
      ctx.shadowColor = c;
      ctx.lineWidth = 2;
      ctx.fillStyle = 'rgba(20, 0, 30, 0.85)';
      ctx.beginPath(); ctx.rect(o.x - o.w / 2, o.y - o.h / 2, o.w, o.h); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(o.x - o.w / 2 + 6, o.y); ctx.lineTo(o.x + o.w / 2 - 6, o.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawItem(it) {
    ctx.save();
    ctx.translate(it.x, it.y);
    if (it.kind === 'coin') {
      const sx = Math.abs(Math.cos(bgT * 5 + it.y * 0.02)) * 0.7 + 0.3;
      ctx.scale(sx, 1);
      ctx.shadowBlur = 14;
      ctx.shadowColor = '#ffd23f';
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    } else {
      const p = POWERS[it.ptype];
      ctx.shadowBlur = 18;
      ctx.shadowColor = p.color;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.fillStyle = 'rgba(5, 2, 15, 0.85)';
      ctx.beginPath();
      ctx.moveTo(0, -16); ctx.lineTo(16, 0); ctx.lineTo(0, 16); ctx.lineTo(-16, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.color;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.label, 0, 1);
    }
    ctx.restore();
  }

  function drawStatus() {
    if (state !== 'playing' && state !== 'paused') return;
    let i = 0;
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    for (const k of POWER_KEYS) {
      if (player[k] > 0) {
        ctx.fillStyle = POWERS[k].color;
        ctx.fillText(`${POWERS[k].name} ${player[k].toFixed(1)}s`, 12, 84 + i * 16);
        i++;
      }
    }
  }

  function draw() {
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake * 16, (Math.random() - 0.5) * shake * 16);
    }
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a0420');
    g.addColorStop(0.6, '#1a0333');
    g.addColorStop(1, '#2a0738');
    ctx.fillStyle = g;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    // Scrolling grid
    ctx.strokeStyle = 'rgba(0, 240, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const off = (bgT * 140) % 40;
    for (let y = off; y < H; y += 40) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.moveTo(120, 0); ctx.lineTo(120, H);
    ctx.moveTo(240, 0); ctx.lineTo(240, H);
    ctx.stroke();

    for (const it of items) drawItem(it);
    for (const o of obstacles) drawObstacle(o);
    if (state !== 'over') drawPlayer();

    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;

    drawStatus();
    ctx.restore();
  }

  // ---------- Loop ----------
  function frame(now) {
    const dt = Math.min(0.034, (now - last) / 1000);
    last = now;
    bgT += dt * (state === 'playing' ? 1 : state === 'paused' ? 0 : 0.35);
    if (state === 'playing') update(dt);
    if (state !== 'paused') updateParticles(dt);
    shake = Math.max(0, shake - dt * 2.5);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- Boot ----------
  resetRun();
  updateMenu();
  showScreen('menu');
  requestAnimationFrame(frame);
})();
