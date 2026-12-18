(() => {
  'use strict';

  // ---------- Constants ----------
  const W = 360, H = 640;
  const LANES = [60, 180, 300];
  const PLAYER_Y = H - 96;
  const MAX_PARTICLES = 300;

  const SKINS = [
    { id: 'cyan', name: 'Cyan Vector', color: '#00f0ff', cost: 0 },
    { id: 'pink', name: 'Hot Pink', color: '#ff2bd6', cost: 150 },
    { id: 'gold', name: 'Solar Gold', color: '#ffd23f', cost: 400 },
    { id: 'ghost', name: 'Void Ghost', color: '#9dff6a', cost: 0, needs: 'untouchable' }
  ];

  const POWERS = {
    shield: { name: 'Shield', color: '#00f0ff', label: 'S', dur: 6 },
    slow: { name: 'Slow motion', color: '#b57bff', label: 'T', dur: 5 },
    x2: { name: 'Double score', color: '#ffd23f', label: '2x', dur: 8 },
    magnet: { name: 'Magnet', color: '#ff7ad9', label: 'M', dur: 7 },
    dcoin: { name: 'Double coins', color: '#7dff9a', label: '2c', dur: 8 }
  };
  const POWER_KEYS = Object.keys(POWERS);

  // Missions read live stats (see V() below)
  const MISSIONS = [
    { id: 'survive30', text: 'Survive 30 seconds in one run', goal: 30, reward: 50, prog: () => V().best.t },
    { id: 'coins20', text: 'Collect 20 coins in one run', goal: 20, reward: 50, prog: () => V().best.coins },
    { id: 'score1000', text: 'Score 1000 in one run', goal: 1000, reward: 80, prog: () => V().best.score },
    { id: 'powers5', text: 'Pick up 5 power-ups in total', goal: 5, reward: 60, prog: () => V().totalPowers },
    { id: 'lifetime500', text: 'Collect 500 coins in total', goal: 500, reward: 100, prog: () => V().totalCoins }
  ];

  const ACHIEVEMENTS = [
    { id: 'first', text: 'Finish your first run', test: s => s.runs >= 1 },
    { id: 'rookie', text: 'Score 500 in a run', test: s => s.best.score >= 500 },
    { id: 'shield', text: 'Absorb a hit with a shield', test: s => s.shieldSaves >= 1 },
    { id: 'untouchable', text: 'Survive 90 seconds', test: s => s.best.t >= 90 },
    { id: 'collector', text: 'Collect 500 coins in total', test: s => s.totalCoins >= 500 },
    { id: 'level5', text: 'Reach difficulty level 5', test: s => s.best.level >= 5 },
    { id: 'pilot5', text: 'Reach player level 5', test: s => s.pLevel >= 5 },
    { id: 'allpowers', text: 'Pick up all five power-up types', test: s => s.powerTypes.length >= 5 }
  ];

  // Daily pool: three are picked per calendar day (deterministic from the date)
  const DAILY_POOL = [
    { id: 'd_runs3', text: 'Play 3 runs', kind: 'runs', goal: 3, xp: 40, bank: 30 },
    { id: 'd_coins60', text: 'Collect 60 coins', kind: 'coins', goal: 60, xp: 50, bank: 40 },
    { id: 'd_score1500', text: 'Score 1500 in one run', kind: 'bestScore', goal: 1500, xp: 60, bank: 50 },
    { id: 'd_time120', text: 'Survive 2 minutes in total', kind: 'time', goal: 120, xp: 50, bank: 40 },
    { id: 'd_powers4', text: 'Pick up 4 power-ups', kind: 'powers', goal: 4, xp: 45, bank: 35 },
    { id: 'd_level3', text: 'Reach difficulty level 3', kind: 'level', goal: 3, xp: 40, bank: 30 }
  ];

  // ---------- Save data ----------
  // Same key as v1 so existing progress is kept. New fields are added with defaults.
  const KEY = 'neonSurvival.v1';
  function fresh() {
    return {
      v: 2, high: 0, best: { t: 0, coins: 0, score: 0, level: 1 }, bank: 0, totalCoins: 0,
      totalPowers: 0, shieldSaves: 0, runs: 0, sound: true, skin: 'cyan', owned: ['cyan'],
      ach: {}, missions: {}, xp: 0, powerTypes: [], daily: null
    };
  }
  let saveBroken = false; // unreadable stored data is never overwritten
  function load() {
    const base = fresh();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          Object.assign(base, s);
          base.best = Object.assign(fresh().best, s.best || {});
          if (!Array.isArray(base.owned)) base.owned = ['cyan'];
          if (!Array.isArray(base.powerTypes)) base.powerTypes = [];
          base.v = 2;
        }
      }
    } catch (e) { saveBroken = true; }
    return base;
  }
  let save = load();
  function persist() {
    if (saveBroken) return;
    try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* storage unavailable */ }
  }

  // ---------- Elements and canvas ----------
  const $ = id => document.getElementById(id);
  const cv = $('game'), ctx = cv.getContext('2d'), stage = $('stage');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background gradient is rendered once, then blitted every frame
  const bgCv = document.createElement('canvas');
  bgCv.width = W * dpr; bgCv.height = H * dpr;
  (function buildBackground() {
    const b = bgCv.getContext('2d');
    b.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = b.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a0420'); g.addColorStop(0.6, '#1a0333'); g.addColorStop(1, '#2a0738');
    b.fillStyle = g; b.fillRect(0, 0, W, H);
    const vg = b.createRadialGradient(W / 2, H * 0.45, H * 0.2, W / 2, H * 0.5, H * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    b.fillStyle = vg; b.fillRect(0, 0, W, H);
  })();

  // Soft glow sprites, cached per colour and radius (replaces per-object shadowBlur)
  const glowCache = {};
  function glow(color, r) {
    const key = color + r;
    if (glowCache[key]) return glowCache[key];
    const c = document.createElement('canvas');
    const s = Math.ceil(r * 2 * dpr);
    c.width = c.height = s;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, color); gr.addColorStop(0.35, color + '66'); gr.addColorStop(1, color + '00');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    glowCache[key] = c;
    return c;
  }

  // ---------- Runtime state ----------
  let state = 'menu'; // menu | playing | paused | over
  let run, player, obstacles, items, rings;
  let spawnT, powT, powReady, trailT, checkT, shake = 0, bgT = 0;
  let audioCtx = null;
  let last = performance.now();

  // Particle pool: fixed array reused in a ring, no per-frame allocation
  const P = Array.from({ length: MAX_PARTICLES }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, c: '#fff', s: 3 }));
  let pIdx = 0;

  function resetRun() {
    run = { t: 0, score: 0, coins: 0, powers: 0, level: 1 };
    player = { lane: 1, x: LANES[1], y: PLAYER_Y, bob: 0, tilt: 0, shield: 0, slow: 0, x2: 0, magnet: 0, dcoin: 0 };
    obstacles = []; items = []; rings = [];
    for (const p of P) p.on = false;
    spawnT = 0.8; powT = 8; powReady = false; trailT = 0; checkT = 0.5;
  }

  const skinColor = () => (SKINS.find(s => s.id === save.skin) || SKINS[0]).color;
  const lvlOf = t => Math.min(10, 1 + Math.floor(t / 20));

  // ---------- XP and player level ----------
  const xpNeeded = lvl => 100 + (lvl - 1) * 50;
  function playerInfo() {
    let lvl = 1, rem = save.xp;
    while (rem >= xpNeeded(lvl)) { rem -= xpNeeded(lvl); lvl++; }
    return { lvl, into: rem, need: xpNeeded(lvl) };
  }
  function addXp(n) {
    const before = playerInfo().lvl;
    save.xp += n;
    const after = playerInfo().lvl;
    if (after > before) {
      const bonus = 25 * (after - before);
      save.bank += bonus;
      notify('Level up', `Player level ${after} · +${bonus} coins`);
      SFX.unlock();
    }
  }

  // ---------- Daily missions ----------
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function ensureDaily() {
    const key = todayKey();
    if (save.daily && save.daily.date === key) return;
    let seed = hashStr(key);
    const pool = DAILY_POOL.slice(), picks = [];
    while (picks.length < 3 && pool.length) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      picks.push(pool.splice(seed % pool.length, 1)[0]);
    }
    save.daily = {
      date: key, list: picks.map(m => ({ id: m.id, claimed: false, seen: false })),
      runs: 0, coins: 0, bestScore: 0, time: 0, powers: 0, level: 1
    };
    persist();
  }
  function dailyProg(kind) {
    const d = save.daily;
    return { runs: d.runs, coins: d.coins, bestScore: d.bestScore, time: d.time, powers: d.powers, level: d.level }[kind];
  }
  function claimDaily(id) {
    ensureDaily();
    const item = save.daily.list.find(x => x.id === id);
    const def = DAILY_POOL.find(m => m.id === id);
    if (!item || !def || item.claimed || dailyProg(def.kind) < def.goal) return;
    item.claimed = true;
    save.bank += def.bank;
    addXp(def.xp);
    notify('Daily reward', `${def.text} · +${def.bank} coins, +${def.xp} XP`);
    persist();
    openPanel('missions');
    updateMenu();
  }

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
  function emit(x, y, vx, vy, life, c, s) {
    const p = P[pIdx];
    pIdx = (pIdx + 1) % MAX_PARTICLES;
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = life; p.max = life; p.c = c; p.s = s;
  }
  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 180;
      emit(x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.6, color, 3);
    }
  }
  function addRing(x, y, color, R) {
    rings.push({ x, y, r: 6, R, life: 0.5, max: 0.5, c: color });
  }
  function updateFx(dt) {
    for (const p of P) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (const r of rings) {
      r.life -= dt;
      r.r = Math.min(r.R, r.r + dt * r.R * 3);
    }
    rings = rings.filter(r => r.life > 0);
  }

  // ---------- Spawning ----------
  const addBlock = (l, y) => obstacles.push({ type: 'block', x: LANES[l], y, w: 96, h: 30 });
  const shuffleLanes = () => [0, 1, 2].sort(() => Math.random() - 0.5);

  function placePickup(free, y) {
    const l = free[(Math.random() * free.length) | 0];
    if (powReady) {
      powReady = false;
      items.push({ kind: 'power', ptype: POWER_KEYS[(Math.random() * POWER_KEYS.length) | 0], x: LANES[l], y, got: false });
    } else if (Math.random() < 0.75) {
      items.push({ kind: 'coin', x: LANES[l], y, got: false });
    }
  }

  function spawnRow(lvl) {
    const y = -30;
    const kinds = ['block', 'block'];
    if (lvl >= 2) kinds.push('wall');
    if (lvl >= 3) kinds.push('drone');
    if (lvl >= 4) kinds.push('pincer', 'sweeper');
    if (lvl >= 5) kinds.push('stagger');
    const kind = kinds[(Math.random() * kinds.length) | 0];
    const blocked = [];

    if (kind === 'stagger') {
      // Two blocks in different lanes, staggered vertically: a zig-zag path
      const a = (Math.random() * 3) | 0, b = (a + 1 + ((Math.random() * 2) | 0)) % 3;
      addBlock(a, y); addBlock(b, y - 90);
      return;
    }
    if (kind === 'block') {
      const count = lvl >= 4 && Math.random() < 0.3 ? 2 : 1;
      for (const l of shuffleLanes().slice(0, count)) { addBlock(l, y); blocked.push(l); }
    } else if (kind === 'wall') {
      const gap = (Math.random() * 3) | 0;
      for (let i = 0; i < 3; i++) {
        if (i === gap) continue;
        obstacles.push({ type: 'wall', x: LANES[i], y, w: 112, h: 26 });
        blocked.push(i);
      }
    } else if (kind === 'drone') {
      const l = (Math.random() * 3) | 0;
      obstacles.push({ type: 'drone', cx: LANES[l], x: LANES[l], y, w: 40, h: 40, ph: Math.random() * 6 });
      blocked.push(l);
    } else if (kind === 'pincer') {
      // Outer lanes closed: player must use the centre lane
      addBlock(0, y); addBlock(2, y); blocked.push(0, 2);
    } else {
      // Sweeper: a bar that slides across all lanes
      obstacles.push({ type: 'sweeper', cx: 180, x: 180, y, w: 70, h: 24, ph: Math.random() * 6 });
    }
    const free = kind === 'sweeper' ? [0, 1, 2] : [0, 1, 2].filter(l => !blocked.includes(l));
    placePickup(free, y - 90);
  }

  // ---------- Update ----------
  function update(dt) {
    run.t += dt;
    const lvl = lvlOf(run.t);
    if (lvl > run.level) {
      run.level = lvl;
      notify(`Difficulty level ${lvl}`, 'Obstacles get faster and more varied');
      addRing(player.x, PLAYER_Y, '#ffd23f', 60);
    }
    const mult = player.x2 > 0 ? 2 : 1;
    const v = (230 + (lvl - 1) * 28) * (player.slow > 0 ? 0.5 : 1);

    run.score += dt * 10 * mult;
    for (const k of POWER_KEYS) if (player[k] > 0) player[k] = Math.max(0, player[k] - dt);

    // Ship animation: bob, lean into lane changes
    player.bob += dt * 8;
    const tx = LANES[player.lane];
    player.x += (tx - player.x) * Math.min(1, dt * 14);
    player.tilt = Math.max(-0.35, Math.min(0.35, (tx - player.x) * 0.004));

    trailT -= dt;
    if (trailT <= 0) { trailT = 0.04; emit(player.x, PLAYER_Y + 14, 0, 50, 0.35, skinColor(), 3); }

    spawnT -= dt;
    if (spawnT <= 0) {
      spawnRow(lvl);
      spawnT = Math.max(0.5, 1.2 - (lvl - 1) * 0.07) * (0.85 + Math.random() * 0.3);
    }
    powT -= dt;
    if (powT <= 0) { powReady = true; powT = 9 + Math.random() * 6; }

    const px = player.x, py = PLAYER_Y;
    for (const o of obstacles) {
      o.y += v * dt;
      if (o.type === 'drone') o.x = o.cx + Math.sin(run.t * 3 + o.ph) * 22;
      else if (o.type === 'sweeper') o.x = o.cx + Math.sin(run.t * 2.2 + o.ph) * 110;
    }
    const magnetOn = player.magnet > 0;
    for (const it of items) {
      it.y += v * dt;
      if (magnetOn && it.kind === 'coin') {
        const dx = px - it.x, dy = py - it.y, d = Math.hypot(dx, dy);
        if (d > 0 && d < 140) {
          const s = Math.min(d, 520 * dt);
          it.x += dx / d * s; it.y += dy / d * s;
        }
      }
    }
    obstacles = obstacles.filter(o => o.y < H + 80);
    items = items.filter(it => it.y < H + 40 && !it.got);

    // Collisions: one shield absorbs one impact, even if several obstacles touch in the same frame
    let absorbed = false;
    for (const o of obstacles) {
      if (o.hit) continue;
      if (Math.abs(px - o.x) < o.w / 2 + 10 && Math.abs(py - o.y) < o.h / 2 + 10) {
        if (player.shield > 0 || absorbed) {
          if (!absorbed) {
            absorbed = true;
            player.shield = 0;
            run.shieldSaves = (run.shieldSaves || 0) + 1;
            save.shieldSaves++;
            burst(px, py, POWERS.shield.color, 30);
            addRing(px, py, POWERS.shield.color, 50);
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
    const mult2 = player.x2 > 0 ? 2 : 1;
    for (const it of items) {
      if (it.got) continue;
      const dx = it.x - px, dy = it.y - py;
      if (dx * dx + dy * dy < 24 * 24) {
        it.got = true;
        if (it.kind === 'coin') {
          const val = player.dcoin > 0 ? 2 : 1;
          run.coins += val;
          run.score += 5 * mult2 * val;
          save.bank += val;
          save.totalCoins += val;
          burst(it.x, it.y, '#ffd23f', 10);
          SFX.coin();
        } else {
          run.powers++;
          save.totalPowers++;
          player[it.ptype] = POWERS[it.ptype].dur;
          if (!save.powerTypes.includes(it.ptype)) save.powerTypes.push(it.ptype);
          burst(it.x, it.y, POWERS[it.ptype].color, 18);
          SFX.power();
        }
      }
    }
    items = items.filter(it => !it.got);

    checkT -= dt;
    if (checkT <= 0) { checkT = 0.5; checkProgress(); }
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
    setHud('hLvl', run.level);
  }

  // ---------- Game flow ----------
  function startGame() {
    ensureAudio();
    ensureDaily();
    resetRun();
    state = 'playing';
    SFX.start();
    hud();
    showScreen(null);
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    persist();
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
    addRing(player.x, PLAYER_Y, skinColor(), 90);
    burst(player.x, PLAYER_Y, skinColor(), 40);
    shake = 0.6;
    SFX.hit();
    if (navigator.vibrate) { try { navigator.vibrate([40, 30, 80]); } catch (e) { /* unsupported */ } }

    ensureDaily();
    save.runs++;
    const score = Math.floor(run.score);
    const prevHigh = save.high;
    save.best.t = Math.max(save.best.t, run.t);
    save.best.coins = Math.max(save.best.coins, run.coins);
    save.best.score = Math.max(save.best.score, score);
    save.best.level = Math.max(save.best.level, run.level);
    save.high = Math.max(save.high, score);

    const d = save.daily;
    d.runs++;
    d.coins += run.coins;
    d.bestScore = Math.max(d.bestScore, score);
    d.time += run.t;
    d.powers += run.powers;
    d.level = Math.max(d.level, run.level);

    const xp = Math.floor(score / 10) + run.coins + 10;
    addXp(xp);
    checkProgress();
    for (const item of d.list) {
      const def = DAILY_POOL.find(m => m.id === item.id);
      if (def && !item.seen && dailyProg(def.kind) >= def.goal) {
        item.seen = true;
        notify('Daily goal reached', `${def.text} · claim it in Missions`);
      }
    }
    persist();

    $('oStats').textContent = `Score ${score}  ·  Coins ${run.coins}  ·  Time ${run.t.toFixed(1)}s`;
    $('oNote').textContent = `+${xp} XP  ·  ${score > prevHigh && score > 0 ? 'New high score!' : 'Best ' + save.high}`;
    setTimeout(() => { if (state === 'over') showScreen('over'); }, 650);
  }

  // ---------- Stats, missions, achievements, notifications ----------
  function liveBest() {
    return {
      t: Math.max(save.best.t, run.t),
      coins: Math.max(save.best.coins, run.coins),
      score: Math.max(save.best.score, Math.floor(run.score)),
      level: Math.max(save.best.level, run.level)
    };
  }
  function V() {
    return {
      runs: save.runs, best: liveBest(), totalCoins: save.totalCoins, totalPowers: save.totalPowers,
      shieldSaves: save.shieldSaves, powerTypes: save.powerTypes, pLevel: playerInfo().lvl
    };
  }

  function checkProgress() {
    for (const m of MISSIONS) {
      if (!save.missions[m.id] && m.prog() >= m.goal) {
        save.missions[m.id] = true;
        save.bank += m.reward;
        notify('Mission complete', `${m.text} · +${m.reward} coins`);
        SFX.unlock();
      }
    }
    const v = V();
    for (const a of ACHIEVEMENTS) {
      if (!save.ach[a.id] && a.test(v)) {
        save.ach[a.id] = true;
        notify('Achievement unlocked', a.text);
        SFX.unlock();
      }
    }
  }

  // Notification queue: one card at a time, title plus detail line
  const noteQ = [];
  let noteBusy = false;
  function notify(title, sub) {
    noteQ.push({ title, sub: sub || '' });
    if (!noteBusy) nextNote();
  }
  function nextNote() {
    const el = $('toast');
    const n = noteQ.shift();
    if (!n) { noteBusy = false; el.classList.remove('show'); return; }
    noteBusy = true;
    el.textContent = '';
    const b = document.createElement('b');
    b.textContent = n.title;
    const s = document.createElement('span');
    s.textContent = n.sub;
    el.append(b, s);
    el.classList.add('show');
    setTimeout(nextNote, 2600);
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
      ensureDaily();
      const daily = save.daily.list.map(item => {
        const def = DAILY_POOL.find(m => m.id === item.id);
        const p = Math.min(dailyProg(def.kind), def.goal);
        const pct = Math.round((p / def.goal) * 100);
        let action;
        if (item.claimed) action = '<em>Claimed</em>';
        else if (p >= def.goal) action = `<button class="btn claim" data-claim="${def.id}">Claim +${def.bank} · ${def.xp} XP</button>`;
        else action = `<em>${Math.floor(p)} / ${def.goal}</em>`;
        return `<div class="row col"><span>${def.text}</span>
          <div class="bar"><b style="width:${pct}%"></b></div>${action}</div>`;
      }).join('');
      const main = MISSIONS.map(m => {
        const p = Math.min(m.prog(), m.goal);
        const done = !!save.missions[m.id];
        const pct = Math.round((p / m.goal) * 100);
        const status = done ? `Complete · +${m.reward}` : `${Math.floor(p)} / ${m.goal}`;
        return `<div class="row col"><span>${m.text}</span>
          <div class="bar"><b style="width:${pct}%"></b></div><em>${status}</em></div>`;
      }).join('');
      html = `<p class="note">Daily · resets at midnight</p>${daily}<p class="note">Lifetime</p>${main}`;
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
    const claim = e.target.closest('[data-claim]');
    if (claim) { claimDaily(claim.dataset.claim); return; }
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
    const pi = playerInfo();
    $('mBest').textContent = `Best ${save.high}`;
    $('mXp').textContent = `Lv ${pi.lvl} · ${pi.into}/${pi.need} XP`;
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
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ }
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
  // Long press on the play field must not open the browser menu or select text
  cv.addEventListener('contextmenu', e => e.preventDefault());

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); persist(); }
  });
  addEventListener('pagehide', persist);

  // ---------- Drawing ----------
  function drawPlayer() {
    const c = skinColor();
    const bob = Math.sin(player.bob) * 2;
    const flick = 0.75 + 0.25 * Math.sin(player.bob * 3.7);
    ctx.save();
    ctx.translate(player.x, player.y + bob);
    ctx.rotate(player.tilt);
    ctx.globalAlpha = 0.55;
    ctx.drawImage(glow(c, 34), -34, -34, 68, 68);
    ctx.globalAlpha = 1;
    // Thruster flame flickers
    ctx.fillStyle = `rgba(255,180,80,${(0.6 * flick).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(-6, 10); ctx.lineTo(0, 18 + 6 * flick); ctx.lineTo(6, 10);
    ctx.fill();
    // Hull
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(0, -18); ctx.lineTo(14, 12); ctx.lineTo(0, 5); ctx.lineTo(-14, 12);
    ctx.closePath();
    ctx.fill();
    if (player.shield > 0) {
      ctx.strokeStyle = POWERS.shield.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 26 + Math.sin(player.bob * 2) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (player.magnet > 0) {
      ctx.strokeStyle = POWERS.magnet.color;
      ctx.globalAlpha = 0.25;
      ctx.setLineDash([4, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 140, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawObstacle(o) {
    if (o.type === 'drone') {
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = '#ff9f1c'; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.arc(o.x, o.y, o.w / 2, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#ff9f1c'; ctx.lineWidth = 2.5;
      ctx.fillStyle = 'rgba(30, 10, 0, 0.9)';
      ctx.beginPath(); ctx.arc(o.x, o.y, o.w / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath(); ctx.arc(o.x, o.y, o.w / 5, 0, Math.PI * 2); ctx.fill();
      return;
    }
    const c = o.type === 'wall' ? '#ff3b5c' : o.type === 'sweeper' ? '#f5f7ff' : '#ff2bd6';
    const x = o.x - o.w / 2, y = o.y - o.h / 2;
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = c; ctx.lineWidth = 6;
    ctx.strokeRect(x, y, o.w, o.h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c; ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(20, 0, 30, 0.85)';
    ctx.fillRect(x, y, o.w, o.h);
    ctx.strokeRect(x, y, o.w, o.h);
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(x + 6, o.y); ctx.lineTo(x + o.w - 6, o.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawItem(it) {
    ctx.save();
    ctx.translate(it.x, it.y);
    if (it.kind === 'coin') {
      const sx = Math.abs(Math.cos(bgT * 5 + it.y * 0.02)) * 0.7 + 0.3;
      ctx.globalAlpha = 0.6;
      ctx.drawImage(glow('#ffd23f', 16), -16, -16, 32, 32);
      ctx.globalAlpha = 1;
      ctx.scale(sx, 1);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    } else {
      const p = POWERS[it.ptype];
      ctx.globalAlpha = 0.7;
      ctx.drawImage(glow(p.color, 22), -22, -22, 44, 44);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = p.color; ctx.lineWidth = 2;
      ctx.fillStyle = 'rgba(5, 2, 15, 0.85)';
      ctx.beginPath();
      ctx.moveTo(0, -16); ctx.lineTo(16, 0); ctx.lineTo(0, 16); ctx.lineTo(-16, 0);
      ctx.closePath(); ctx.fill(); ctx.stroke();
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
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 16, (Math.random() - 0.5) * shake * 16);
    ctx.drawImage(bgCv, 0, 0, W, H);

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

    for (const p of P) {
      if (!p.on) continue;
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
    }
    for (const r of rings) {
      ctx.globalAlpha = Math.max(0, r.life / r.max);
      ctx.strokeStyle = r.c; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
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
    if (state !== 'paused') updateFx(dt);
    shake = Math.max(0, shake - dt * 2.5);
    draw();
    requestAnimationFrame(frame);
  }

  // ---------- Boot ----------
  ensureDaily();
  resetRun();
  updateMenu();
  showScreen('menu');
  requestAnimationFrame(frame);
})();
