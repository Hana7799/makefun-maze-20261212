// LANTERNBOUND — an original maze game. One rule: THE MAZE MOVES WHEN YOU TAKE A KEY.
// Carry the last lantern through 24 campaign mazes in 6 biomes, or endless / daily /
// time-trial / seed-lab / editor runs. 5 procedural generators, fog of war with a
// lantern radius, a minimap that fills as you explore, coloured keys and doors,
// switches and gates, spikes, crumbling floors, teleporters, one-way passages,
// moving wall blocks, 6 power-ups, 4 pathfinding hunter kinds, treasure vaults,
// combo scoring, grades and stars, achievements, procedural WebAudio sound.
// No libraries, no network, no assets: everything is drawn and sounded in code.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

// ---------- deterministic seeded RNG ----------
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const key2 = (x, y) => x + ',' + y;
function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

// ---------- directions / walls ----------
const DIRS = [
  { dx: 0, dy: -1, bit: 1, opp: 4, name: 'N', arrow: '↑' },
  { dx: 1, dy: 0, bit: 2, opp: 8, name: 'E', arrow: '→' },
  { dx: 0, dy: 1, bit: 4, opp: 1, name: 'S', arrow: '↓' },
  { dx: -1, dy: 0, bit: 8, opp: 2, name: 'W', arrow: '←' },
];

// ---------- biomes ----------
const BIOMES = [
  { name: 'Ember Crypt', floor: '#2a1a20', floor2: '#33202a', wall: '#7a3b2e', wallTop: '#c96f4a', accent: '#ffb347', fog: '#120a10', deco: 'ember' },
  { name: 'Jade Hollow', floor: '#12261e', floor2: '#173025', wall: '#1f5c46', wallTop: '#3fae7c', accent: '#9fe8b0', fog: '#07140f', deco: 'leaf' },
  { name: 'Frost Vault', floor: '#16222e', floor2: '#1c2c3c', wall: '#2e5a7a', wallTop: '#7cc4e8', accent: '#c8f2ff', fog: '#08121c', deco: 'snow' },
  { name: 'Violet Deep', floor: '#1e1830', floor2: '#271f3e', wall: '#4a3480', wallTop: '#9a6ee8', accent: '#e0b0ff', fog: '#0d0a18', deco: 'crystal' },
  { name: 'Sand Reliquary', floor: '#2e2414', floor2: '#3a2d1a', wall: '#8a6a34', wallTop: '#e0b96a', accent: '#ffe9a8', fog: '#171006', deco: 'rune' },
  { name: 'Coral Grotto', floor: '#241626', floor2: '#2e1c30', wall: '#7a3458', wallTop: '#e86a9a', accent: '#ffc4d8', fog: '#120812', deco: 'shell' },
];
const GENERATORS = ['Backtracker', 'Prim', 'Kruskal', 'Wilson', 'Braid'];
const KEY_COLORS = [
  { name: 'amber', c: '#ffb347' }, { name: 'jade', c: '#3fe08c' },
  { name: 'azure', c: '#4ab8ff' }, { name: 'rose', c: '#ff5a8a' },
];
const POWERUPS = {
  dash: { label: 'DASH', c: '#ffe14a', desc: 'dash charges +2 (Shift)' },
  xray: { label: 'X-RAY', c: '#8ae8ff', desc: 'see through fog 8s' },
  crumbs: { label: 'CRUMBS', c: '#e8c88a', desc: 'breadcrumb trail 20s' },
  freeze: { label: 'FREEZE', c: '#b0f2ff', desc: 'hunters frozen 6s' },
  magnet: { label: 'MAGNET', c: '#ff8ae8', desc: 'gems fly to you 10s' },
  oil: { label: 'OIL', c: '#ffb347', desc: 'lantern radius +2' },
  heart: { label: 'HEART', c: '#ff5a6a', desc: '+1 heart' },
};
const ENEMY_KINDS = {
  chaser: { name: 'Chaser', c: '#ff5a4a', desc: 'BFS path straight to you' },
  patroller: { name: 'Patroller', c: '#ffb347', desc: 'walks a waypoint loop, lunges when close' },
  ambusher: { name: 'Ambusher', c: '#c86aff', desc: 'paths to the cell ahead of you' },
  hunter: { name: 'Scent Hunter', c: '#4affc8', desc: 'follows your breadcrumb scent trail' },
};
const ACHIEVEMENTS = [
  ['first-dawn', 'First Dawn', 'Reach a dawn gate'],
  ['key-shifter', 'Key Shifter', 'Take 10 keys — feel the walls move'],
  ['gem-hound', 'Gem Hound', 'Collect 100 gems'],
  ['vault-raider', 'Vault Raider', 'Open 5 treasure vaults'],
  ['untouchable', 'Untouchable', 'Finish a maze with no damage'],
  ['sprinter', 'Sprinter', 'Beat par time on 5 mazes'],
  ['cartographer', 'Cartographer', 'Explore 95% of a maze'],
  ['daily-keeper', 'Daily Keeper', 'Finish a daily-seed maze'],
  ['endless-5', 'Deep Delver', 'Clear 5 endless floors in one run'],
  ['all-biomes', 'Six Lanterns', 'Finish a maze in every biome'],
  ['star-collector', 'Star Collector', 'Earn 30 campaign stars'],
  ['editor-smith', 'Maze Smith', 'Playtest your own editor maze'],
];

// ---------- maze generators (walls bitmask per cell) ----------
function emptyWalls(w, h) { return new Uint8Array(w * h).fill(15); }
function carve(walls, w, x, y, d) {
  walls[y * w + x] &= ~d.bit;
  walls[(y + d.dy) * w + (x + d.dx)] &= ~d.opp;
}
function genBacktracker(w, h, rng) {
  const walls = emptyWalls(w, h), seen = new Uint8Array(w * h), stack = [[0, 0]];
  seen[0] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const opts = DIRS.filter(d => {
      const nx = x + d.dx, ny = y + d.dy;
      return nx >= 0 && ny >= 0 && nx < w && ny < h && !seen[ny * w + nx];
    });
    if (!opts.length) { stack.pop(); continue; }
    const d = opts[(rng() * opts.length) | 0];
    carve(walls, w, x, y, d);
    seen[(y + d.dy) * w + x + d.dx] = 1;
    stack.push([x + d.dx, y + d.dy]);
  }
  return walls;
}
function genPrim(w, h, rng) {
  const walls = emptyWalls(w, h), inMaze = new Uint8Array(w * h), frontier = [];
  inMaze[0] = 1;
  const addFrontier = (x, y) => {
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && !inMaze[ny * w + nx]) frontier.push([nx, ny, x, y]);
    }
  };
  addFrontier(0, 0);
  while (frontier.length) {
    const i = (rng() * frontier.length) | 0;
    const [x, y, fx, fy] = frontier.splice(i, 1)[0];
    if (inMaze[y * w + x]) continue;
    const d = DIRS.find(dd => fx === x + dd.dx && fy === y + dd.dy);
    carve(walls, w, x, y, d);
    inMaze[y * w + x] = 1;
    addFrontier(x, y);
  }
  return walls;
}
function genKruskal(w, h, rng) {
  const walls = emptyWalls(w, h);
  const parent = Array.from({ length: w * h }, (_, i) => i);
  const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const edges = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x + 1 < w) edges.push([x, y, DIRS[1]]);
    if (y + 1 < h) edges.push([x, y, DIRS[2]]);
  }
  for (let i = edges.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [edges[i], edges[j]] = [edges[j], edges[i]]; }
  for (const [x, y, d] of edges) {
    const a = find(y * w + x), b = find((y + d.dy) * w + x + d.dx);
    if (a !== b) { parent[a] = b; carve(walls, w, x, y, d); }
  }
  return walls;
}
function genWilson(w, h, rng) {
  const walls = emptyWalls(w, h), inMaze = new Uint8Array(w * h);
  inMaze[(rng() * w * h) | 0] = 1;
  let remaining = w * h - 1;
  while (remaining > 0) {
    let sx = 0, sy = 0;
    do { sx = (rng() * w) | 0; sy = (rng() * h) | 0; } while (inMaze[sy * w + sx]);
    const path = [[sx, sy]], posInPath = new Map([[key2(sx, sy), 0]]);
    let x = sx, y = sy;
    while (!inMaze[y * w + x]) {
      const opts = DIRS.filter(d => x + d.dx >= 0 && y + d.dy >= 0 && x + d.dx < w && y + d.dy < h);
      const d = opts[(rng() * opts.length) | 0];
      x += d.dx; y += d.dy;
      const k = key2(x, y);
      if (posInPath.has(k) && !inMaze[y * w + x]) {
        const cut = posInPath.get(k);
        for (let i = cut + 1; i < path.length; i++) posInPath.delete(key2(path[i][0], path[i][1]));
        path.length = cut + 1;
      } else if (!inMaze[y * w + x]) {
        posInPath.set(k, path.length);
        path.push([x, y]);
      }
    }
    for (let i = 0; i < path.length; i++) {
      const [px, py] = path[i];
      const [nx, ny] = i + 1 < path.length ? path[i + 1] : [x, y];
      const d = DIRS.find(dd => px + dd.dx === nx && py + dd.dy === ny);
      if (d) carve(walls, w, px, py, d);
      if (!inMaze[py * w + px]) { inMaze[py * w + px] = 1; remaining--; }
    }
  }
  return walls;
}
function braidWalls(walls, w, h, rng, amount) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const open = DIRS.filter(d => !(walls[y * w + x] & d.bit)).length;
    if (open === 1 && rng() < amount) {
      const opts = DIRS.filter(d => {
        const nx = x + d.dx, ny = y + d.dy;
        return nx >= 0 && ny >= 0 && nx < w && ny < h && (walls[y * w + x] & d.bit);
      });
      if (opts.length) carve(walls, w, x, y, opts[(rng() * opts.length) | 0]);
    }
  }
  return walls;
}
function generateMaze(w, h, genIndex, rng) {
  let walls;
  if (genIndex === 0) walls = genBacktracker(w, h, rng);
  else if (genIndex === 1) walls = genPrim(w, h, rng);
  else if (genIndex === 2) walls = genKruskal(w, h, rng);
  else if (genIndex === 3) walls = genWilson(w, h, rng);
  else walls = braidWalls(genBacktracker(w, h, rng), w, h, rng, 0.85);
  if (genIndex !== 4) braidWalls(walls, w, h, rng, 0.12); // a few loops everywhere
  return walls;
}

// BFS distances / path over passable cells. blocked(x,y) extra test.
function bfs(w, h, walls, sx, sy, blocked) {
  const dist = new Int32Array(w * h).fill(-1), prev = new Int32Array(w * h).fill(-1);
  const q = [sy * w + sx]; dist[sy * w + sx] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const cur = q[qi], x = cur % w, y = (cur / w) | 0;
    for (const d of DIRS) {
      if (walls[cur] & d.bit) continue;
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (dist[ni] !== -1) continue;
      if (blocked && blocked(nx, ny, x, y, d)) continue;
      dist[ni] = dist[cur] + 1; prev[ni] = cur; q.push(ni);
    }
  }
  return { dist, prev };
}
function pathFrom(prev, w, tx, ty) {
  const path = []; let cur = ty * w + tx;
  if (prev[cur] === -1 && cur !== 0) return path;
  while (cur !== -1) { path.push([cur % w, (cur / w) | 0]); cur = prev[cur]; }
  return path.reverse();
}

// ---------- persistent progress ----------
const SAVE_KEY = 'lanternbound-save-v1';
let save = { stars: {}, unlocked: 1, achievements: {}, stats: { keys: 0, gems: 0, vaults: 0, pars: 0, biomes: {} },
  settings: { sound: true, music: true, fog: true, shake: true, minimap: 1 }, bestEndless: 0 };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s) save = Object.assign(save, s); } catch (e) { /* fresh */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ } }
function unlock(id) {
  if (save.achievements[id]) return;
  save.achievements[id] = Date.now(); persist();
  const a = ACHIEVEMENTS.find(x => x[0] === id);
  if (a) toast('🏆 ' + a[1] + ' — ' + a[2]);
}

// ---------- audio (procedural WebAudio) ----------
let audioCtx = null, musicTimer = null;
function ensureAudio() {
  if (audioCtx || SHOT) return;
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
  if (audioCtx && save.settings.music) startMusic();
}
function tone(freq, dur, type, vol, slideTo) {
  if (!audioCtx || !save.settings.sound) return;
  const t = audioCtx.currentTime, o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  step: () => tone(180 + Math.random() * 60, 0.05, 'triangle', 0.03),
  gem: combo => tone(700 + combo * 60, 0.12, 'sine', 0.1, 1200 + combo * 80),
  key: () => { tone(520, 0.15, 'triangle', 0.14); setTimeout(() => tone(780, 0.2, 'triangle', 0.14), 90); },
  shift: () => tone(90, 0.5, 'sawtooth', 0.1, 45),
  hurt: () => tone(220, 0.25, 'square', 0.12, 90),
  power: () => tone(440, 0.2, 'sine', 0.12, 880),
  door: () => tone(140, 0.3, 'triangle', 0.12, 70),
  teleport: () => tone(300, 0.3, 'sine', 0.12, 1400),
  vault: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.25, 'triangle', 0.12), i * 90)),
  win: () => [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.35, 'triangle', 0.13), i * 110)),
  lose: () => tone(330, 0.7, 'triangle', 0.12, 110),
  click: () => tone(600, 0.06, 'sine', 0.06),
};
function startMusic() {
  if (musicTimer || !audioCtx) return;
  const scale = [220, 261.6, 329.6, 392, 440, 523.3];
  let step = 0;
  musicTimer = setInterval(() => {
    if (!save.settings.music || !save.settings.sound) return;
    if (step % 4 === 0) tone(110, 1.6, 'sine', 0.05);
    if (Math.random() < 0.65) tone(scale[(Math.random() * scale.length) | 0], 0.7, 'triangle', 0.035);
    step++;
  }, 620);
}

// ---------- game state ----------
const G = {
  screen: 'menu', // menu | levels | lab | help | achievements | editor | play | pause | victory | gameover
  buttons: [], toasts: [], particles: [], floaters: [],
  mode: 'campaign', level: 1, floor: 1, difficulty: 1, // 0 gentle 1 standard 2 brutal
  lab: { gen: 0, biome: 0, size: 1, seed: 'lantern-1' },
  editor: null, time: 0, shakeT: 0, annotations: [],
  run: null,
};
const DIFFS = [
  { name: 'Gentle', hearts: 5, enemySpeed: 0.55, lantern: 4.2, scoreMul: 1 },
  { name: 'Standard', hearts: 3, enemySpeed: 0.75, lantern: 3.4, scoreMul: 1.5 },
  { name: 'Brutal', hearts: 2, enemySpeed: 0.95, lantern: 2.7, scoreMul: 2.5 },
];
function toast(msg) { G.toasts.push({ msg, t: 3.6 }); if (G.toasts.length > 4) G.toasts.shift(); }
function floater(x, y, text, color) { G.floaters.push({ x, y, text, color: color || '#fff', t: 1.4 }); }
function burst(x, y, color, n) {
  for (let i = 0; i < (n || 14); i++) {
    const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 2.2;
    G.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.6, t: 0.7 + Math.random() * 0.5, color, r: 2 + Math.random() * 3 });
  }
}

// Campaign: 24 levels = 6 biomes x 4, generators rotate, size + systems ramp.
function campaignConfig(level) {
  const biome = ((level - 1) / 4) | 0, tier = (level - 1) % 4;
  return {
    biome, gen: (level - 1) % 5,
    w: 13 + tier * 3 + biome, h: 10 + tier * 2 + ((biome / 2) | 0),
    keys: 1 + ((level > 6) ? 1 : 0) + ((level > 16) ? 1 : 0),
    enemies: Math.min(2 + ((level / 3) | 0), 7),
    traps: 2 + level, seed: 'campaign-' + level,
    title: 'Level ' + level + ' · ' + BIOMES[biome].name,
  };
}

function buildLevel(cfg) {
  const rng = makeRng(hashSeed(cfg.seed));
  const w = cfg.w, h = cfg.h;
  const walls = cfg.customWalls ? cfg.customWalls.slice() : generateMaze(w, h, cfg.gen, rng);
  const start = { x: 0, y: h - 1 };
  const fromStart = bfs(w, h, walls, start.x, start.y, null);
  // exit = farthest reachable cell from start
  let exit = { x: w - 1, y: 0 }, best = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = fromStart.dist[y * w + x];
    if (d > best) { best = d; exit = { x, y }; }
  }
  const solution = pathFrom(fromStart.prev, w, exit.x, exit.y);
  const onSolution = new Set(solution.map(p => key2(p[0], p[1])));
  const used = new Set([key2(start.x, start.y), key2(exit.x, exit.y)]);
  const freeCell = (minDist, preferDeadEnd) => {
    const cands = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (used.has(key2(x, y))) continue;
      const d = fromStart.dist[y * w + x];
      if (d < (minDist || 3)) continue;
      const open = DIRS.filter(dd => !(walls[y * w + x] & dd.bit)).length;
      cands.push({ x, y, d, dead: open === 1 });
    }
    if (!cands.length) return null;
    let pool = preferDeadEnd ? cands.filter(c => c.dead) : cands;
    if (!pool.length) pool = cands;
    const pick = pool[(rng() * pool.length) | 0];
    used.add(key2(pick.x, pick.y));
    return pick;
  };

  // Coloured doors sit ON the solution path; each key hides in the region
  // reachable before its door, so the maze is always solvable in order.
  const doors = [], keys = [];
  const doorCells = new Set();
  for (let i = 0; i < cfg.keys; i++) {
    const frac = (i + 1) / (cfg.keys + 1);
    const idx = clamp(Math.floor(solution.length * frac), 2, solution.length - 3);
    const [dx, dy] = solution[idx];
    if (doorCells.has(key2(dx, dy))) continue;
    doorCells.add(key2(dx, dy)); used.add(key2(dx, dy));
    doors.push({ x: dx, y: dy, color: i % KEY_COLORS.length, open: false });
  }
  doors.forEach((door, i) => {
    const earlier = new Set(doors.slice(0, i + 1).map(d => key2(d.x, d.y)));
    const reach = bfs(w, h, walls, start.x, start.y, (x, y) => earlier.has(key2(x, y)));
    const cands = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (used.has(key2(x, y)) || reach.dist[y * w + x] < 3) continue;
      const open = DIRS.filter(dd => !(walls[y * w + x] & dd.bit)).length;
      cands.push({ x, y, dead: open === 1, sol: onSolution.has(key2(x, y)) });
    }
    cands.sort((a, b) => (b.dead - a.dead) || (a.sol - b.sol));
    const pool = cands.slice(0, Math.max(3, cands.length >> 2));
    const pick = pool.length ? pool[(rng() * pool.length) | 0] : { x: start.x + 1, y: start.y };
    used.add(key2(pick.x, pick.y));
    keys.push({ x: pick.x, y: pick.y, color: door.color, taken: false });
  });

  // Treasure vault: a far dead end with a chest, sealed by a switch-gate pair.
  let vault = null, gate = null, switchCell = null;
  const vaultCell = freeCell(Math.floor(best * 0.55), true);
  if (vaultCell) {
    vault = { x: vaultCell.x, y: vaultCell.y, opened: false };
    const nb = DIRS.filter(d => !(walls[vault.y * w + vault.x] & d.bit))
      .map(d => ({ x: vault.x + d.dx, y: vault.y + d.dy }))
      .filter(c => !used.has(key2(c.x, c.y)) && !onSolution.has(key2(c.x, c.y)));
    if (nb.length) {
      gate = { x: nb[0].x, y: nb[0].y, open: false };
      used.add(key2(gate.x, gate.y));
      switchCell = freeCell(4, false);
      if (switchCell) switchCell = { x: switchCell.x, y: switchCell.y, on: false };
      else { gate = null; }
    }
  }

  const gems = [];
  const gemCount = Math.round(w * h / 9);
  for (let i = 0; i < gemCount; i++) {
    const c = freeCell(2, rng() < 0.5);
    if (c) gems.push({ x: c.x, y: c.y, taken: false, big: rng() < 0.12 });
  }
  const spikes = [], crumbles = [], oneways = [], teleporters = [], powerups = [], blockers = [];
  const trapBudget = cfg.traps;
  for (let i = 0; i < Math.floor(trapBudget / 3); i++) { const c = freeCell(4, false); if (c) spikes.push({ x: c.x, y: c.y }); }
  for (let i = 0; i < Math.floor(trapBudget / 4); i++) { const c = freeCell(4, false); if (c) crumbles.push({ x: c.x, y: c.y, state: 0, t: 0 }); }
  for (let i = 0; i < 2; i++) {
    const a = freeCell(5, false), b = freeCell(5, false);
    if (a && b) teleporters.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, hue: i });
  }
  // One-way passages on loop edges (never the only route): braid loops exist.
  for (let i = 0; i < 3; i++) {
    const c = freeCell(4, false);
    if (!c) break;
    const open = DIRS.filter(d => !(walls[c.y * w + c.x] & d.bit));
    if (open.length >= 2) oneways.push({ x: c.x, y: c.y, dir: open[(rng() * open.length) | 0] });
  }
  const puKinds = Object.keys(POWERUPS);
  for (let i = 0; i < 4; i++) {
    const c = freeCell(3, rng() < 0.6);
    if (c) powerups.push({ x: c.x, y: c.y, kind: puKinds[(rng() * puKinds.length) | 0], taken: false });
  }
  // Moving wall blocks patrol a straight corridor segment.
  for (let i = 0; i < 2; i++) {
    const c = freeCell(6, false);
    if (!c) break;
    const horiz = !(walls[c.y * w + c.x] & 2) && !(walls[c.y * w + c.x] & 8);
    const vert = !(walls[c.y * w + c.x] & 1) && !(walls[c.y * w + c.x] & 4);
    if (horiz || vert) blockers.push({ x: c.x, y: c.y, axis: horiz ? 'x' : 'y', t: rng() * 6.28, home: { x: c.x, y: c.y } });
  }

  const enemyKinds = Object.keys(ENEMY_KINDS);
  const enemies = [];
  for (let i = 0; i < cfg.enemies; i++) {
    const c = freeCell(Math.floor(best * 0.4), false);
    if (!c) break;
    const kind = enemyKinds[i % enemyKinds.length];
    enemies.push({
      kind, x: c.x, y: c.y, px: c.x, py: c.y, tx: c.x, ty: c.y, fromX: c.x, fromY: c.y, moveT: 1,
      path: [], repath: rng() * 0.5, waypoints: [], wpIndex: 0, stun: 0, face: 1,
    });
    if (kind === 'patroller') {
      for (let k = 0; k < 4; k++) {
        const wp = freeCell(3, false);
        if (wp) enemies[enemies.length - 1].waypoints.push([wp.x, wp.y]);
      }
    }
  }

  return {
    cfg, w, h, walls, start, exit, solution, optimal: solution.length - 1,
    doors, keys, gems, spikes, crumbles, oneways, teleporters, powerups, blockers,
    enemies, vault, gate, switchCell,
    explored: new Uint8Array(w * h), crumbsTrail: [],
    par: Math.round(solution.length * 1.15 + cfg.keys * 14),
  };
}

// ---------- run lifecycle ----------
function startRun(mode, cfg) {
  const diff = DIFFS[G.difficulty];
  const lvl = buildLevel(cfg);
  G.mode = mode;
  G.run = {
    lvl, cfg, t: 0, steps: 0, deaths: 0, score: 0, combo: 0, comboT: 0,
    hearts: diff.hearts, maxHearts: diff.hearts, invuln: 0, dashCharges: 2, dashT: 0,
    keysHeld: new Set(), keysTaken: 0, gemsGot: 0, hintsUsed: 0, damageTaken: 0,
    xrayT: 0, crumbsT: 0, freezeT: 0, magnetT: 0, lanternBonus: 0,
    hintPath: null, hintT: 0, message: '', messageT: 0, shiftCount: 0,
    player: { x: lvl.start.x, y: lvl.start.y, px: lvl.start.x, py: lvl.start.y, tx: lvl.start.x, ty: lvl.start.y, fromX: lvl.start.x, fromY: lvl.start.y, moveT: 1, dir: DIRS[1], face: 1, lastSafe: { ...lvl.start } },
    cam: { x: lvl.start.x, y: lvl.start.y },
    timeLimit: mode === 'timetrial' ? lvl.par : 0,
    finished: null,
  };
  markExplored();
  G.screen = 'play';
  G.annotations = [];
  say(cfg.title + '. Find the dawn gate. Every key you take moves the walls.');
}
function say(text) {
  if (G.run) { G.run.message = text; G.run.messageT = 4.5; }
  statusEl.textContent = text;
}
function markExplored() {
  const r = G.run; if (!r) return;
  const p = r.player, rad = Math.ceil(lanternRadius()) + 1;
  for (let y = Math.max(0, p.y - rad); y <= Math.min(r.lvl.h - 1, p.y + rad); y++)
    for (let x = Math.max(0, p.x - rad); x <= Math.min(r.lvl.w - 1, p.x + rad); x++)
      if (Math.hypot(x - p.x, y - p.y) <= rad) r.lvl.explored[y * r.lvl.w + x] = 1;
}
function lanternRadius() {
  const r = G.run;
  let rad = DIFFS[G.difficulty].lantern + (r ? r.lanternBonus : 0);
  if (r && r.xrayT > 0) rad += 6;
  return rad;
}
function exploredPct() {
  const r = G.run; let n = 0;
  for (const v of r.lvl.explored) n += v;
  return Math.round(100 * n / r.lvl.explored.length);
}

// Can an actor move from (x,y) in direction d? Doors/gates/crumbles/one-ways/blockers.
function canMove(x, y, d, isPlayer) {
  const r = G.run, lvl = r.lvl;
  if (lvl.walls[y * lvl.w + x] & d.bit) return false;
  const nx = x + d.dx, ny = y + d.dy;
  if (nx < 0 || ny < 0 || nx >= lvl.w || ny >= lvl.h) return false;
  for (const door of lvl.doors) {
    if (!door.open && door.x === nx && door.y === ny) {
      if (isPlayer && r.keysHeld.has(door.color)) return true;
      return false;
    }
  }
  if (lvl.gate && !lvl.gate.open && lvl.gate.x === nx && lvl.gate.y === ny) return false;
  for (const c of lvl.crumbles) if (c.state === 2 && c.x === nx && c.y === ny) return false;
  for (const b of lvl.blockers) {
    const bx = b.axis === 'x' ? b.home.x + Math.round(Math.sin(b.t)) : b.home.x;
    const by = b.axis === 'y' ? b.home.y + Math.round(Math.sin(b.t)) : b.home.y;
    if (bx === nx && by === ny) return false;
  }
  // One-way passage: the marked cell may only be LEFT along its arrow,
  // and only ENTERED against the arrow is forbidden from the far side.
  for (const ow of lvl.oneways) {
    if (ow.x === x && ow.y === y && d !== ow.dir) {
      // still allow leaving if that is the only open exit (never soft-lock)
      const exits = DIRS.filter(dd => !(lvl.walls[y * lvl.w + x] & dd.bit));
      if (exits.length > 1) return false;
    }
  }
  return true;
}
function actorBlocked(x, y, fx, fy, d) {
  // adapter for bfs(): true = blocked
  const lvl = G.run.lvl;
  for (const door of lvl.doors) if (!door.open && door.x === x && door.y === y) return true;
  if (lvl.gate && !lvl.gate.open && lvl.gate.x === x && lvl.gate.y === y) return true;
  for (const c of lvl.crumbles) if (c.state === 2 && c.x === x && c.y === y) return true;
  return false;
}

// THE RULE: taking a key shifts the maze — a few non-critical walls swap.
// We only toggle wall pairs that keep start->exit and player->exit connected.
function shiftMaze() {
  const r = G.run, lvl = r.lvl, rng = Math.random;
  let shifted = 0, tries = 0;
  while (shifted < 3 && tries < 60) {
    tries++;
    const x = 1 + ((rng() * (lvl.w - 2)) | 0), y = 1 + ((rng() * (lvl.h - 2)) | 0);
    const d = DIRS[(rng() * 4) | 0];
    const nx = x + d.dx, ny = y + d.dy;
    if (nx < 0 || ny < 0 || nx >= lvl.w || ny >= lvl.h) continue;
    if ((x === r.player.x && y === r.player.y) || (nx === r.player.x && ny === r.player.y)) continue;
    if ((x === lvl.exit.x && y === lvl.exit.y) || (nx === lvl.exit.x && ny === lvl.exit.y)) continue;
    const hadWall = !!(lvl.walls[y * lvl.w + x] & d.bit);
    // toggle
    if (hadWall) carve(lvl.walls, lvl.w, x, y, d);
    else { lvl.walls[y * lvl.w + x] |= d.bit; lvl.walls[ny * lvl.w + nx] |= d.opp; }
    const reach = bfs(lvl.w, lvl.h, lvl.walls, r.player.x, r.player.y, (bx, by) => actorBlocked(bx, by));
    const okExit = reach.dist[lvl.exit.y * lvl.w + lvl.exit.x] >= 0;
    const okKeys = lvl.keys.every(k => k.taken || reach.dist[k.y * lvl.w + k.x] >= 0 || r.keysHeld.has(k.color));
    if (okExit && okKeys) {
      shifted++;
      burst((x + nx) / 2, (y + ny) / 2, BIOMES[lvl.cfg.biome].accent, 10);
      floater((x + nx) / 2, (y + ny) / 2 - 0.4, hadWall ? 'WALL OPENS' : 'WALL CLOSES', '#ffd88a');
    } else {
      if (hadWall) { lvl.walls[y * lvl.w + x] |= d.bit; lvl.walls[ny * lvl.w + nx] |= d.opp; }
      else carve(lvl.walls, lvl.w, x, y, d);
    }
  }
  r.shiftCount += shifted;
  G.shakeT = Math.max(G.shakeT, 0.45);
  sfx.shift();
  return shifted;
}

function addScore(base, x, y, label) {
  const r = G.run;
  r.combo = Math.min(12, r.combo + 1); r.comboT = 4;
  const pts = Math.round(base * (1 + r.combo * 0.15) * DIFFS[G.difficulty].scoreMul);
  r.score += pts;
  if (x !== undefined) floater(x, y - 0.45, '+' + pts + (label ? ' ' + label : ''), '#ffe9a8');
  return pts;
}
function damagePlayer(why) {
  const r = G.run;
  if (r.invuln > 0 || r.finished) return;
  r.hearts--; r.damageTaken++; r.combo = 0; r.invuln = 1.6;
  G.shakeT = Math.max(G.shakeT, 0.5);
  burst(r.player.px, r.player.py, '#ff5a4a', 18);
  sfx.hurt();
  say(why + ' — ' + r.hearts + ' heart' + (r.hearts === 1 ? '' : 's') + ' left.');
  if (r.hearts <= 0) {
    r.deaths++;
    if (G.mode === 'endless' || G.mode === 'timetrial') { finishRun(false); return; }
    // campaign/lab/daily: respawn at start, keep keys and gems, lose score chunk
    r.hearts = r.maxHearts;
    r.score = Math.max(0, r.score - 300);
    const p = r.player;
    p.x = p.tx = p.px = r.lvl.start.x; p.y = p.ty = p.py = r.lvl.start.y; p.moveT = 1;
    r.invuln = 2.5;
    say('The lantern gutters… you wake at the entrance. Keys and gems kept, -300 score.');
    markExplored();
  }
}

function onEnterCell(x, y) {
  const r = G.run, lvl = r.lvl, p = r.player;
  p.lastSafe = { x, y };
  for (const door of lvl.doors) {
    if (!door.open && door.x === x && door.y === y && r.keysHeld.has(door.color)) {
      door.open = true; sfx.door();
      burst(x, y, KEY_COLORS[door.color].c, 20);
      say(KEY_COLORS[door.color].name + ' door opens.');
      addScore(120, x, y, 'DOOR');
    }
  }
  for (const k of lvl.keys) {
    if (!k.taken && k.x === x && k.y === y) {
      k.taken = true; r.keysHeld.add(k.color); r.keysTaken++;
      save.stats.keys++; persist();
      if (save.stats.keys >= 10) unlock('key-shifter');
      sfx.key(); burst(x, y, KEY_COLORS[k.color].c, 26);
      addScore(200, x, y, KEY_COLORS[k.color].name.toUpperCase() + ' KEY');
      const shifted = shiftMaze();
      say('🔑 ' + KEY_COLORS[k.color].name + ' key taken — THE MAZE MOVES (' + shifted + ' walls shifted)!');
    }
  }
  for (const g of lvl.gems) {
    if (!g.taken && g.x === x && g.y === y) collectGem(g);
  }
  for (const pu of lvl.powerups) {
    if (!pu.taken && pu.x === x && pu.y === y) {
      pu.taken = true; sfx.power(); burst(x, y, POWERUPS[pu.kind].c, 22);
      applyPowerup(pu.kind);
      say('✦ ' + POWERUPS[pu.kind].label + ': ' + POWERUPS[pu.kind].desc);
      addScore(80, x, y, POWERUPS[pu.kind].label);
    }
  }
  for (const s of lvl.spikes) if (s.x === x && s.y === y) damagePlayer('Spikes bite');
  for (const c of lvl.crumbles) if (c.x === x && c.y === y && c.state === 0) { c.state = 1; c.t = 0.9; }
  if (lvl.switchCell && lvl.switchCell.x === x && lvl.switchCell.y === y && !lvl.switchCell.on) {
    lvl.switchCell.on = true;
    if (lvl.gate) lvl.gate.open = true;
    sfx.door(); say('⚙ Switch pressed — the vault gate grinds open.');
    addScore(150, x, y, 'SWITCH');
  }
  if (lvl.vault && !lvl.vault.opened && lvl.vault.x === x && lvl.vault.y === y) {
    lvl.vault.opened = true; save.stats.vaults++; persist();
    if (save.stats.vaults >= 5) unlock('vault-raider');
    sfx.vault(); burst(x, y, '#ffd84a', 40);
    addScore(600, x, y, 'TREASURE VAULT');
    r.hearts = Math.min(r.maxHearts + 1, r.hearts + 1);
    say('💰 Treasure vault! +600 and a heart restored.');
  }
  for (const tp of lvl.teleporters) {
    if ((tp.ax === x && tp.ay === y) || (tp.bx === x && tp.by === y)) {
      if (r.teleportCooldown > 0) break;
      const dest = (tp.ax === x && tp.ay === y) ? [tp.bx, tp.by] : [tp.ax, tp.ay];
      p.x = p.tx = p.px = dest[0]; p.y = p.ty = p.py = dest[1]; p.moveT = 1;
      r.teleportCooldown = 1.2; sfx.teleport();
      burst(dest[0], dest[1], '#8ae8ff', 24);
      say('🌀 Teleporter — the maze folds.');
      markExplored();
      break;
    }
  }
  if (x === lvl.exit.x && y === lvl.exit.y) finishRun(true);
}
function collectGem(g) {
  const r = G.run;
  g.taken = true; r.gemsGot++; save.stats.gems++; persist();
  if (save.stats.gems >= 100) unlock('gem-hound');
  sfx.gem(r.combo);
  burst(g.x, g.y, g.big ? '#ffd84a' : '#7ce8ff', g.big ? 18 : 8);
  addScore(g.big ? 150 : 40, g.x, g.y, g.big ? 'STAR GEM' : '');
}
function applyPowerup(kind) {
  const r = G.run;
  if (kind === 'dash') r.dashCharges += 2;
  else if (kind === 'xray') r.xrayT = 8;
  else if (kind === 'crumbs') r.crumbsT = 20;
  else if (kind === 'freeze') r.freezeT = 6;
  else if (kind === 'magnet') r.magnetT = 10;
  else if (kind === 'oil') r.lanternBonus = Math.min(2.5, r.lanternBonus + 0.8);
  else if (kind === 'heart') r.hearts = Math.min(r.maxHearts + 1, r.hearts + 1);
}

function finishRun(won) {
  const r = G.run;
  if (r.finished) return;
  const pct = exploredPct();
  let stars = 0, grade = '—';
  if (won) {
    sfx.win();
    const timeBonus = Math.max(0, Math.round((r.lvl.par * 1.6 - r.t) * 4));
    r.score += 500 + timeBonus + r.hearts * 100 + pct * 2;
    stars = 1 + (r.t <= r.lvl.par ? 1 : 0) + (r.damageTaken === 0 || r.gemsGot >= r.lvl.gems.length * 0.6 ? 1 : 0);
    const ratio = r.steps / Math.max(1, r.lvl.optimal);
    grade = (r.t <= r.lvl.par && ratio <= 1.5) ? 'S' : ratio <= 2.2 ? 'A' : ratio <= 3.2 ? 'B' : 'C';
    unlock('first-dawn');
    if (r.damageTaken === 0) unlock('untouchable');
    if (pct >= 95) unlock('cartographer');
    if (r.t <= r.lvl.par) { save.stats.pars++; if (save.stats.pars >= 5) unlock('sprinter'); }
    save.stats.biomes[r.cfg.biome] = true;
    if (Object.keys(save.stats.biomes).length >= 6) unlock('all-biomes');
    if (G.mode === 'daily') unlock('daily-keeper');
    if (G.mode === 'editor') unlock('editor-smith');
    if (G.mode === 'campaign') {
      const prev = save.stars[G.level] || 0;
      if (stars > prev) save.stars[G.level] = stars;
      save.unlocked = Math.max(save.unlocked, Math.min(24, G.level + 1));
      const total = Object.values(save.stars).reduce((a, b) => a + b, 0);
      if (total >= 30) unlock('star-collector');
    }
    if (G.mode === 'endless') {
      save.bestEndless = Math.max(save.bestEndless, G.floor);
      if (G.floor >= 5) unlock('endless-5');
    }
    persist();
    burst(r.lvl.exit.x, r.lvl.exit.y, '#ffd84a', 60);
  } else {
    sfx.lose();
  }
  r.finished = { won, stars, grade, pct };
  G.screen = won ? 'victory' : 'gameover';
  say(won ? 'Dawn gate reached in ' + fmtTime(r.t) + '!' : 'The lantern goes out.');
}

// ---------- input ----------
const keysDown = new Set();
let touchDir = null, swipeStart = null;
addEventListener('keydown', e => {
  ensureAudio();
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keysDown.add(k);
  if (k === 'p' || k === 'escape') {
    if (G.screen === 'play') G.screen = 'pause';
    else if (G.screen === 'pause') G.screen = 'play';
    else if (G.screen !== 'menu') G.screen = 'menu';
  }
  if (G.screen === 'play') {
    if (k === 'h') useHint();
    if (k === 'b') dropCrumb();
    if (k === 'm') { save.settings.sound = !save.settings.sound; persist(); toast('Sound ' + (save.settings.sound ? 'on' : 'off')); }
    if (k === ' ' || k === 'shift') tryDash();
  }
  if ((G.screen === 'victory' || G.screen === 'gameover') && (k === 'enter' || k === ' ')) nextAfterFinish();
  if (G.screen === 'menu' && k === 'enter') startCampaign(Math.min(save.unlocked, 24));
});
addEventListener('keyup', e => keysDown.delete(e.key.toLowerCase()));
function inputDir() {
  if (touchDir) return touchDir;
  if (keysDown.has('arrowup') || keysDown.has('w')) return DIRS[0];
  if (keysDown.has('arrowright') || keysDown.has('d')) return DIRS[1];
  if (keysDown.has('arrowdown') || keysDown.has('s')) return DIRS[2];
  if (keysDown.has('arrowleft') || keysDown.has('a')) return DIRS[3];
  return null;
}
function tryDash() {
  const r = G.run; if (!r || r.finished) return;
  const p = r.player;
  if (r.dashCharges <= 0) { toast('No dash charges — find a DASH power-up'); return; }
  if (p.moveT < 1) return;
  let moved = 0, x = p.x, y = p.y;
  while (moved < 3 && canMove(x, y, p.dir, true)) { x += p.dir.dx; y += p.dir.dy; moved++; }
  if (!moved) return;
  r.dashCharges--; r.dashT = 0.25; r.steps += moved;
  burst(p.px, p.py, '#ffe14a', 16);
  p.x = p.tx = x; p.y = p.ty = y;
  // animate dash as a fast slide
  p.dashFrom = { x: p.px, y: p.py }; p.moveT = 0; p.dashing = true;
  tone(500, 0.18, 'sine', 0.1, 1100);
}
function dropCrumb() {
  const r = G.run; if (!r) return;
  r.lvl.crumbsTrail.push({ x: r.player.x, y: r.player.y, t: 30 });
  toast('Breadcrumb dropped (hunters can smell it too…)');
}
function useHint() {
  const r = G.run; if (!r || r.finished) return;
  // A* (BFS on unit grid) to the next objective: unheld key, else exit.
  const lvl = r.lvl;
  let target = lvl.exit;
  const needed = lvl.keys.find(k => !k.taken && lvl.doors.some(d => !d.open && d.color === k.color));
  if (needed) target = needed;
  const { prev, dist } = bfs(lvl.w, lvl.h, lvl.walls, r.player.x, r.player.y,
    (x, y) => actorBlocked(x, y) && !(x === target.x && y === target.y));
  if (dist[target.y * lvl.w + target.x] < 0) { toast('No known path — a door blocks the way. Find its key.'); return; }
  r.hintPath = pathFrom(prev, lvl.w, target.x, target.y);
  r.hintT = 5; r.hintsUsed++;
  r.score = Math.max(0, r.score - 50);
  say('🧭 Hint path revealed (-50 score) → ' + (needed ? KEY_COLORS[needed.color].name + ' key' : 'dawn gate') + ', ' + (r.hintPath.length - 1) + ' steps.');
  tone(880, 0.2, 'sine', 0.08, 1320);
}

// ---------- per-frame update ----------
function update(dt) {
  G.time += dt;
  for (const t of G.toasts) t.t -= dt;
  G.toasts = G.toasts.filter(t => t.t > 0);
  for (const f of G.floaters) { f.t -= dt; f.y -= dt * 0.7; }
  G.floaters = G.floaters.filter(f => f.t > 0);
  for (const p of G.particles) { p.t -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += dt * 1.2; }
  G.particles = G.particles.filter(p => p.t > 0);
  if (G.shakeT > 0) G.shakeT -= dt;
  if (G.screen !== 'play' || !G.run || G.run.finished) return;
  const r = G.run, lvl = r.lvl, p = r.player;
  r.t += dt;
  if (r.messageT > 0) r.messageT -= dt;
  if (r.invuln > 0) r.invuln -= dt;
  if (r.teleportCooldown > 0) r.teleportCooldown -= dt;
  if (r.comboT > 0) { r.comboT -= dt; if (r.comboT <= 0) r.combo = 0; }
  for (const k of ['xrayT', 'crumbsT', 'freezeT', 'magnetT', 'hintT']) if (r[k] > 0) r[k] -= dt;
  if (r.crumbsT > 0 && Math.random() < dt * 2) lvl.crumbsTrail.push({ x: p.x, y: p.y, t: 20 });
  for (const c of lvl.crumbsTrail) c.t -= dt;
  lvl.crumbsTrail = lvl.crumbsTrail.filter(c => c.t > 0);
  for (const b of lvl.blockers) b.t += dt * 0.9;
  for (const c of lvl.crumbles) {
    if (c.state === 1) {
      c.t -= dt;
      if (c.t <= 0) {
        c.state = 2; c.t = 4;
        if (p.x === c.x && p.y === c.y) {
          damagePlayer('The floor crumbles away');
          p.x = p.tx = p.px = p.lastSafe.x; p.y = p.ty = p.py = p.lastSafe.y; p.moveT = 1;
        }
        burst(c.x, c.y, '#aa8855', 12);
      }
    } else if (c.state === 2) { c.t -= dt; if (c.t <= 0) c.state = 0; }
  }
  if (r.magnetT > 0) {
    for (const g of lvl.gems) {
      if (!g.taken && Math.hypot(g.x - p.px, g.y - p.py) <= 2.6) collectGem(g);
    }
  }
  if (G.mode === 'timetrial' && r.t >= r.timeLimit) { finishRun(false); return; }

  // player movement (smooth cell-to-cell, buffered direction)
  const speed = p.dashing ? 14 : 5.2;
  if (p.moveT < 1) {
    p.moveT = Math.min(1, p.moveT + dt * speed / Math.max(1, Math.hypot(p.tx - (p.dashFrom ? p.dashFrom.x : p.x), p.ty - (p.dashFrom ? p.dashFrom.y : p.y))));
    const fx = p.dashFrom ? p.dashFrom.x : p.fromX, fy = p.dashFrom ? p.dashFrom.y : p.fromY;
    p.px = lerp(fx, p.tx, p.moveT); p.py = lerp(fy, p.ty, p.moveT);
    if (p.moveT >= 1) {
      p.x = p.tx; p.y = p.ty; p.dashing = false; p.dashFrom = null;
      markExplored();
      onEnterCell(p.x, p.y);
      if (r.finished) return;
    }
  }
  if (p.moveT >= 1) {
    const d = inputDir();
    if (d) {
      p.dir = d; if (d.dx) p.face = d.dx;
      if (canMove(p.x, p.y, d, true)) {
        p.fromX = p.x; p.fromY = p.y;
        p.tx = p.x + d.dx; p.ty = p.y + d.dy; p.moveT = 0;
        r.steps++; sfx.step();
      } else {
        // bump feedback for locked doors
        const nx = p.x + d.dx, ny = p.y + d.dy;
        const door = lvl.doors.find(dd => !dd.open && dd.x === nx && dd.y === ny);
        if (door && r.bumpT !== ((G.time * 2) | 0)) {
          r.bumpT = (G.time * 2) | 0;
          say('🔒 Locked — needs the ' + KEY_COLORS[door.color].name + ' key.');
          tone(160, 0.12, 'square', 0.06);
        }
      }
    }
  }
  // camera follows smoothly
  r.cam.x = lerp(r.cam.x, p.px, Math.min(1, dt * 6));
  r.cam.y = lerp(r.cam.y, p.py, Math.min(1, dt * 6));

  updateEnemies(dt);

  // enemy contact
  for (const e of lvl.enemies) {
    if (Math.hypot(e.px - p.px, e.py - p.py) < 0.55 && r.invuln <= 0) {
      damagePlayer(ENEMY_KINDS[e.kind].name + ' catches you');
      e.stun = 1.2;
      // knock player back to last safe cell
      p.x = p.tx = p.px = p.lastSafe.x; p.y = p.ty = p.py = p.lastSafe.y; p.moveT = 1;
      break;
    }
  }
}

function enemyTarget(e) {
  const r = G.run, lvl = r.lvl, p = r.player;
  if (e.kind === 'chaser') return [p.x, p.y];
  if (e.kind === 'ambusher') {
    const tx = clamp(p.x + p.dir.dx * 3, 0, lvl.w - 1), ty = clamp(p.y + p.dir.dy * 3, 0, lvl.h - 1);
    return [tx, ty];
  }
  if (e.kind === 'hunter') {
    // scent: oldest breadcrumb it has not passed, else the player when close
    const trail = lvl.crumbsTrail;
    if (trail.length && Math.hypot(p.x - e.x, p.y - e.y) > 4) {
      const c = trail[Math.max(0, trail.length - 6)];
      return [c.x, c.y];
    }
    return [p.x, p.y];
  }
  // patroller: waypoint loop, lunge when player within 4
  if (Math.hypot(p.x - e.x, p.y - e.y) <= 4) return [p.x, p.y];
  if (!e.waypoints.length) return [e.x, e.y];
  const wp = e.waypoints[e.wpIndex % e.waypoints.length];
  if (e.x === wp[0] && e.y === wp[1]) e.wpIndex++;
  return e.waypoints[e.wpIndex % e.waypoints.length];
}
function updateEnemies(dt) {
  const r = G.run, lvl = r.lvl;
  if (r.freezeT > 0) return;
  const speed = DIFFS[G.difficulty].enemySpeed * (1 + G.level * 0.004);
  for (const e of lvl.enemies) {
    if (e.stun > 0) { e.stun -= dt; continue; }
    if (e.moveT < 1) {
      e.moveT = Math.min(1, e.moveT + dt * speed * 3.4);
      e.px = lerp(e.fromX, e.tx, e.moveT); e.py = lerp(e.fromY, e.ty, e.moveT);
      if (e.moveT >= 1) { e.x = e.tx; e.y = e.ty; }
      continue;
    }
    e.repath -= dt;
    if (!e.path.length || e.repath <= 0) {
      e.repath = 0.6;
      const [tx, ty] = enemyTarget(e);
      const { prev, dist } = bfs(lvl.w, lvl.h, lvl.walls, e.x, e.y, (x, y) => actorBlocked(x, y));
      e.path = dist[ty * lvl.w + tx] >= 0 ? pathFrom(prev, lvl.w, tx, ty).slice(1) : [];
    }
    if (e.path.length) {
      const [nx, ny] = e.path.shift();
      const d = DIRS.find(dd => e.x + dd.dx === nx && e.y + dd.dy === ny);
      if (d && canMove(e.x, e.y, d, false)) {
        e.fromX = e.x; e.fromY = e.y; e.tx = nx; e.ty = ny; e.moveT = 0;
        if (d.dx) e.face = d.dx;
      } else e.path = [];
    }
  }
}

// ---------- mode starters ----------
function startCampaign(level) {
  G.level = level; G.floor = 1;
  startRun('campaign', campaignConfig(level));
}
function startEndless() {
  G.floor = 1;
  const cfg = endlessConfig(1);
  startRun('endless', cfg);
}
function endlessConfig(floor) {
  return {
    biome: (floor - 1) % 6, gen: (floor - 1) % 5,
    w: Math.min(15 + floor * 2, 35), h: Math.min(11 + floor, 23),
    keys: 1 + Math.min(2, (floor / 3) | 0), enemies: Math.min(2 + floor, 8),
    traps: 4 + floor * 2, seed: 'endless-' + Date.now() + '-' + floor,
    title: 'Endless floor ' + floor + ' · ' + BIOMES[(floor - 1) % 6].name,
  };
}
function startDaily() {
  const d = new Date();
  const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const seedNum = hashSeed('daily-' + stamp);
  startRun('daily', {
    biome: seedNum % 6, gen: (seedNum >> 3) % 5, w: 21, h: 15, keys: 2, enemies: 4, traps: 10,
    seed: 'daily-' + stamp, title: 'Daily maze ' + stamp + ' · same for everyone today',
  });
}
function startTimeTrial() {
  const cfg = campaignConfig(Math.min(save.unlocked, 24));
  cfg.seed = 'trial-' + Date.now();
  cfg.title = 'Time trial · beat par or the lantern dies';
  startRun('timetrial', cfg);
}
function startLab() {
  const sizes = [[15, 11], [21, 15], [27, 19], [35, 23]];
  const [w, h] = sizes[G.lab.size];
  startRun('lab', {
    biome: G.lab.biome, gen: G.lab.gen, w, h, keys: 2, enemies: 4, traps: 10,
    seed: 'lab-' + G.lab.seed + '-' + G.lab.gen + '-' + G.lab.biome + '-' + G.lab.size,
    title: 'Seed lab · ' + GENERATORS[G.lab.gen] + ' · ' + BIOMES[G.lab.biome].name + ' · code ' + G.lab.seed,
  });
}
function nextAfterFinish() {
  const r = G.run;
  if (!r) { G.screen = 'menu'; return; }
  if (r.finished && r.finished.won) {
    if (G.mode === 'campaign' && G.level < 24) { startCampaign(G.level + 1); return; }
    if (G.mode === 'endless') { G.floor++; startRun('endless', endlessConfig(G.floor)); return; }
  } else if (G.mode === 'campaign') { startCampaign(G.level); return; }
  G.screen = 'menu';
}

// ---------- rendering ----------
let VW = 1280, VH = 800;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  VW = window.innerWidth; VH = window.innerHeight;
  canvas.width = VW * dpr; canvas.height = VH * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize); resize();
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, size, color, align, weight) {
  ctx.font = (weight || 700) + ' ' + size + 'px system-ui, "Segoe UI", sans-serif';
  ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function panel(x, y, w, h, fill) {
  ctx.fillStyle = fill || 'rgba(13,16,32,0.88)';
  rr(x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,216,138,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
}
function button(x, y, w, h, label, action, opts) {
  opts = opts || {};
  G.buttons.push({ x, y, w, h, action, disabled: opts.disabled });
  const hover = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  ctx.fillStyle = opts.disabled ? 'rgba(60,64,84,0.7)' : hover ? (opts.color || '#e8862e') : (opts.color ? shade(opts.color) : 'rgba(38,44,74,0.95)');
  rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(255,216,138,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 17, opts.disabled ? '#8a90a8' : '#fff7e8', 'center', 800);
}
function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) * 0.78, g = ((n >> 8) & 255) * 0.78, b = (n & 255) * 0.78;
  return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
}
const mouse = { x: -99, y: -99 };
canvas.addEventListener('pointermove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('pointerdown', e => {
  ensureAudio(); mouse.x = e.clientX; mouse.y = e.clientY;
  swipeStart = { x: e.clientX, y: e.clientY, t: performance.now() };
  for (const b of G.buttons) {
    if (!b.disabled && e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
      sfx.click(); b.action(); return;
    }
  }
  if (G.screen === 'editor') editorClick(e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', e => {
  if (swipeStart && G.screen === 'play') {
    const dx = e.clientX - swipeStart.x, dy = e.clientY - swipeStart.y;
    if (Math.hypot(dx, dy) > 28) {
      touchDir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? DIRS[1] : DIRS[3]) : (dy > 0 ? DIRS[2] : DIRS[0]);
      setTimeout(() => { touchDir = null; }, 450);
    }
  }
  swipeStart = null;
});

function drawBackground(biome) {
  const grad = ctx.createLinearGradient(0, 0, 0, VH);
  grad.addColorStop(0, biome ? biome.fog : '#0b0e1a');
  grad.addColorStop(1, '#05070f');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, VW, VH);
  // drifting lantern motes
  ctx.fillStyle = 'rgba(255,200,110,0.5)';
  for (let i = 0; i < 40; i++) {
    const x = (i * 173 + Math.sin(G.time * 0.4 + i) * 24 + VW) % VW;
    const y = (i * 97 + G.time * (6 + i % 5)) % VH;
    ctx.beginPath(); ctx.arc(x, y, 1.4 + (i % 3), 0, 6.29); ctx.fill();
  }
}

// Draw the maze viewport + sidebar HUD. Returns layout for annotations.
function drawPlay() {
  const r = G.run, lvl = r.lvl, biome = BIOMES[lvl.cfg.biome];
  drawBackground(biome);
  const sideW = VW > 980 ? 330 : 0;
  const viewW = VW - sideW, viewH = VH;
  const cell = clamp(Math.min(viewW / 15, viewH / 11.5), 30, 62);
  let camX = r.cam.x, camY = r.cam.y;
  // clamp camera to the maze so edges never show a void
  const halfW = viewW / (2 * cell) - 0.5, halfH = viewH / (2 * cell) - 0.5;
  camX = lvl.w - 1 - halfW > halfW ? clamp(camX, halfW, lvl.w - 1 - halfW) : (lvl.w - 1) / 2;
  camY = lvl.h - 1 - halfH > halfH ? clamp(camY, halfH, lvl.h - 1 - halfH) : (lvl.h - 1) / 2;
  if (G.shakeT > 0 && save.settings.shake) {
    camX += (Math.random() - 0.5) * G.shakeT * 0.7;
    camY += (Math.random() - 0.5) * G.shakeT * 0.7;
  }
  const ox = viewW / 2 - (camX + 0.5) * cell, oy = viewH / 2 - (camY + 0.5) * cell;
  const X = gx => ox + gx * cell, Y = gy => oy + gy * cell;
  const rad = lanternRadius();
  const fogOn = save.settings.fog && !SHOT.startsWith('vault');

  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, viewW, viewH); ctx.clip();
  const x0 = Math.max(0, Math.floor(-ox / cell) - 1), x1 = Math.min(lvl.w - 1, Math.ceil((viewW - ox) / cell) + 1);
  const y0 = Math.max(0, Math.floor(-oy / cell) - 1), y1 = Math.min(lvl.h - 1, Math.ceil((viewH - oy) / cell) + 1);
  // floors
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const distP = Math.hypot(x - r.player.px, y - r.player.py);
    const seen = lvl.explored[y * lvl.w + x];
    if (fogOn && distP > rad + 1.6 && !seen) continue;
    ctx.fillStyle = (x + y) % 2 ? biome.floor : biome.floor2;
    ctx.fillRect(X(x), Y(y), cell + 1, cell + 1);
    // biome decoration speckles (deterministic per cell)
    const hsh = hashSeed(x + ':' + y + ':' + lvl.cfg.seed) % 7;
    if (hsh === 0) {
      ctx.fillStyle = biome.accent + '55';
      ctx.beginPath(); ctx.arc(X(x) + cell * 0.72, Y(y) + cell * 0.3, cell * 0.07, 0, 6.29); ctx.fill();
    }
    if (fogOn && distP > rad) {
      ctx.fillStyle = 'rgba(4,6,14,' + clamp((distP - rad) / 1.8, 0, 0.82) + ')';
      ctx.fillRect(X(x), Y(y), cell + 1, cell + 1);
    }
  }
  const visible = (x, y) => !fogOn || Math.hypot(x - r.player.px, y - r.player.py) <= rad + 0.8 || lvl.explored[y * lvl.w + x];
  // crumble pits / cracks, spikes, one-ways, teleporters
  for (const c of lvl.crumbles) {
    if (!visible(c.x, c.y)) continue;
    if (c.state === 2) { ctx.fillStyle = '#050505'; ctx.fillRect(X(c.x) + 3, Y(c.y) + 3, cell - 6, cell - 6); }
    else {
      ctx.strokeStyle = c.state === 1 ? '#ff9a4a' : 'rgba(220,190,140,0.65)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(X(c.x) + cell * 0.15, Y(c.y) + cell * 0.5);
      ctx.lineTo(X(c.x) + cell * 0.45, Y(c.y) + cell * 0.35);
      ctx.lineTo(X(c.x) + cell * 0.6, Y(c.y) + cell * 0.65);
      ctx.lineTo(X(c.x) + cell * 0.85, Y(c.y) + cell * 0.45);
      ctx.stroke();
    }
  }
  for (const s of lvl.spikes) {
    if (!visible(s.x, s.y)) continue;
    ctx.fillStyle = '#cfd6e8';
    for (let i = 0; i < 4; i++) {
      const bx = X(s.x) + cell * (0.14 + i * 0.22);
      ctx.beginPath();
      ctx.moveTo(bx, Y(s.y) + cell * 0.85);
      ctx.lineTo(bx + cell * 0.09, Y(s.y) + cell * 0.3);
      ctx.lineTo(bx + cell * 0.18, Y(s.y) + cell * 0.85);
      ctx.fill();
    }
  }
  for (const ow of lvl.oneways) {
    if (!visible(ow.x, ow.y)) continue;
    ctx.fillStyle = 'rgba(140,220,255,0.85)';
    text(ow.dir.arrow, X(ow.x) + cell / 2, Y(ow.y) + cell / 2, cell * 0.55, 'rgba(140,220,255,0.9)', 'center', 900);
  }
  for (const tp of lvl.teleporters) {
    for (const [tx, ty] of [[tp.ax, tp.ay], [tp.bx, tp.by]]) {
      if (!visible(tx, ty)) continue;
      const pulse = 0.32 + Math.sin(G.time * 4 + tp.hue * 2) * 0.05;
      ctx.strokeStyle = tp.hue ? '#ff8ae8' : '#8ae8ff'; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(X(tx) + cell / 2, Y(ty) + cell / 2, cell * pulse, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.arc(X(tx) + cell / 2, Y(ty) + cell / 2, cell * pulse * 0.55, G.time * 2, G.time * 2 + 4.2); ctx.stroke();
    }
  }
  // breadcrumb trail
  ctx.fillStyle = '#e8c88a';
  for (const c of lvl.crumbsTrail) {
    ctx.beginPath(); ctx.arc(X(c.x) + cell / 2, Y(c.y) + cell / 2, 3.2, 0, 6.29); ctx.fill();
  }
  // hint path
  if (r.hintPath && r.hintT > 0) {
    ctx.strokeStyle = 'rgba(120,255,190,0.9)'; ctx.lineWidth = 4; ctx.setLineDash([8, 7]);
    ctx.beginPath();
    r.hintPath.forEach(([hx, hy], i) => {
      const px = X(hx) + cell / 2, py = Y(hy) + cell / 2;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke(); ctx.setLineDash([]);
  }
  // gems, keys, power-ups
  for (const g of lvl.gems) {
    if (g.taken || !visible(g.x, g.y)) continue;
    const bob = Math.sin(G.time * 3 + g.x * 1.7 + g.y) * cell * 0.05;
    drawGem(X(g.x) + cell / 2, Y(g.y) + cell / 2 + bob, cell * (g.big ? 0.3 : 0.2), g.big ? '#ffd84a' : '#7ce8ff');
  }
  for (const k of lvl.keys) {
    if (k.taken || !visible(k.x, k.y)) continue;
    const bob = Math.sin(G.time * 2.6 + k.x) * cell * 0.06;
    drawKey(X(k.x) + cell / 2, Y(k.y) + cell / 2 + bob, cell * 0.34, KEY_COLORS[k.color].c);
    glow(X(k.x) + cell / 2, Y(k.y) + cell / 2, cell * 0.75, KEY_COLORS[k.color].c);
  }
  for (const pu of lvl.powerups) {
    if (pu.taken || !visible(pu.x, pu.y)) continue;
    const cx = X(pu.x) + cell / 2, cy = Y(pu.y) + cell / 2;
    ctx.fillStyle = 'rgba(10,12,26,0.85)';
    rr(cx - cell * 0.34, cy - cell * 0.24, cell * 0.68, cell * 0.48, 8); ctx.fill();
    ctx.strokeStyle = POWERUPS[pu.kind].c; ctx.lineWidth = 2; ctx.stroke();
    text(POWERUPS[pu.kind].label, cx, cy + 1, Math.max(9, cell * 0.2), POWERUPS[pu.kind].c, 'center', 900);
  }
  // switch, gate, vault, doors, exit
  if (lvl.switchCell && visible(lvl.switchCell.x, lvl.switchCell.y)) {
    const cx = X(lvl.switchCell.x) + cell / 2, cy = Y(lvl.switchCell.y) + cell / 2;
    ctx.fillStyle = lvl.switchCell.on ? '#3fe08c' : '#ffb347';
    ctx.beginPath(); ctx.arc(cx, cy, cell * 0.26, 0, 6.29); ctx.fill();
    text('⚙', cx, cy + 1, cell * 0.4, '#1a1206', 'center', 900);
  }
  if (lvl.gate && visible(lvl.gate.x, lvl.gate.y)) drawGate(X(lvl.gate.x), Y(lvl.gate.y), cell, lvl.gate.open, '#c8a24a');
  if (lvl.vault && visible(lvl.vault.x, lvl.vault.y)) {
    drawChest(X(lvl.vault.x) + cell / 2, Y(lvl.vault.y) + cell / 2, cell * 0.42, lvl.vault.opened);
    if (!lvl.vault.opened) glow(X(lvl.vault.x) + cell / 2, Y(lvl.vault.y) + cell / 2, cell * 0.9, '#ffd84a');
  }
  for (const door of lvl.doors) {
    if (!visible(door.x, door.y)) continue;
    drawGate(X(door.x), Y(door.y), cell, door.open, KEY_COLORS[door.color].c);
    if (!door.open) drawKey(X(door.x) + cell / 2, Y(door.y) + cell * 0.3, cell * 0.2, KEY_COLORS[door.color].c);
  }
  // dawn gate (exit)
  {
    const ex = X(lvl.exit.x), ey = Y(lvl.exit.y);
    const pulse = 0.5 + Math.sin(G.time * 3) * 0.08;
    glow(ex + cell / 2, ey + cell / 2, cell * 1.5, '#ffd84a');
    ctx.fillStyle = '#fff3c8';
    rr(ex + cell * (0.5 - pulse / 2), ey + cell * 0.08, cell * pulse, cell * 0.84, cell * 0.22); ctx.fill();
    ctx.fillStyle = '#e8862e';
    text('☀', ex + cell / 2, ey + cell * 0.42, cell * 0.5, '#e8862e', 'center', 900);
    text('DAWN', ex + cell / 2, ey + cell * 0.78, Math.max(8, cell * 0.2), '#8a4a12', 'center', 900);
  }
  // moving wall blocks
  for (const b of lvl.blockers) {
    const bx = b.axis === 'x' ? b.home.x + Math.sin(b.t) : b.home.x;
    const by = b.axis === 'y' ? b.home.y + Math.sin(b.t) : b.home.y;
    if (!visible(Math.round(bx), Math.round(by))) continue;
    ctx.fillStyle = biome.wall;
    rr(X(bx) + 3, Y(by) + 3, cell - 6, cell - 6, 8); ctx.fill();
    ctx.fillStyle = biome.wallTop;
    rr(X(bx) + 3, Y(by) + 3, cell - 6, cell * 0.3, 8); ctx.fill();
    text('▦', X(bx) + cell / 2, Y(by) + cell * 0.62, cell * 0.4, '#fff2d8', 'center', 900);
  }
  // walls (thick, topped)
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const distP = Math.hypot(x - r.player.px, y - r.player.py);
    if (fogOn && distP > rad + 1.6 && !lvl.explored[y * lvl.w + x]) continue;
    const wbits = lvl.walls[y * lvl.w + x], t = Math.max(5, cell * 0.16);
    ctx.fillStyle = biome.wall;
    if (wbits & 1) ctx.fillRect(X(x) - t / 2, Y(y) - t / 2, cell + t, t);
    if (wbits & 4) ctx.fillRect(X(x) - t / 2, Y(y) + cell - t / 2, cell + t, t);
    if (wbits & 8) ctx.fillRect(X(x) - t / 2, Y(y) - t / 2, t, cell + t);
    if (wbits & 2) ctx.fillRect(X(x) + cell - t / 2, Y(y) - t / 2, t, cell + t);
    ctx.fillStyle = biome.wallTop;
    if (wbits & 1) ctx.fillRect(X(x) - t / 2, Y(y) - t / 2, cell + t, t * 0.45);
    if (wbits & 8) ctx.fillRect(X(x) - t / 2, Y(y) - t / 2, t * 0.45, cell + t);
  }
  // enemies
  for (const e of lvl.enemies) {
    if (!visible(Math.round(e.px), Math.round(e.py)) && Math.hypot(e.px - r.player.px, e.py - r.player.py) > rad + 1) continue;
    drawEnemy(X(e.px) + cell / 2, Y(e.py) + cell / 2, cell * 0.36, e);
    const dist = Math.hypot(e.px - r.player.px, e.py - r.player.py);
    if (dist < 5.5) {
      text(ENEMY_KINDS[e.kind].name.toUpperCase() + ' ' + dist.toFixed(1) + 'm', X(e.px) + cell / 2, Y(e.py) - cell * 0.28,
        12, ENEMY_KINDS[e.kind].c, 'center', 900);
    }
  }
  // player (lantern keeper)
  drawKeeper(X(r.player.px) + cell / 2, Y(r.player.py) + cell / 2, cell * 0.38, r);
  // lantern light pool
  if (fogOn) {
    const px = X(r.player.px) + cell / 2, py = Y(r.player.py) + cell / 2;
    const grad = ctx.createRadialGradient(px, py, cell * rad * 0.55, px, py, cell * (rad + 1.7));
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(2,3,10,0.78)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, viewW, viewH);
    glow(px, py, cell * 1.6, '#ffb347');
  }
  // particles + floaters (world space)
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.t, 0, 1); ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(X(p.x) + cell / 2, Y(p.y) + cell / 2, p.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(f.t, 0, 1);
    text(f.text, X(f.x) + cell / 2, Y(f.y) + cell / 2, 16, f.color, 'center', 900);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawHUD(viewW, sideW, cell);
  drawAnnotations(viewW);
  return { viewW, cell, X, Y };
}
function glow(x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color + '66'); g.addColorStop(1, color + '00');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill();
}
function drawGem(x, y, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.7, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * 0.7, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.35, y - s * 0.1); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
}
function drawKey(x, y, s, color) {
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(3, s * 0.28);
  ctx.beginPath(); ctx.arc(x - s * 0.45, y, s * 0.42, 0, 6.29); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x - s * 0.05, y); ctx.lineTo(x + s * 0.85, y); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + s * 0.55, y); ctx.lineTo(x + s * 0.55, y + s * 0.42); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + s * 0.85, y); ctx.lineTo(x + s * 0.85, y + s * 0.5); ctx.stroke();
}
function drawGate(x, y, cell, open, color) {
  if (open) {
    ctx.fillStyle = color + '33'; ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
    return;
  }
  ctx.fillStyle = '#241a12'; ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
  ctx.strokeStyle = color; ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const bx = x + cell * (0.18 + i * 0.22);
    ctx.beginPath(); ctx.moveTo(bx, y + 4); ctx.lineTo(bx, y + cell - 4); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(x + 4, y + cell * 0.3); ctx.lineTo(x + cell - 4, y + cell * 0.3); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(x + 4, y + cell * 0.72); ctx.lineTo(x + cell - 4, y + cell * 0.72); ctx.stroke();
}
function drawChest(x, y, s, opened) {
  ctx.fillStyle = opened ? '#6a4a26' : '#8a5a2a';
  rr(x - s, y - s * 0.55, s * 2, s * 1.15, 6); ctx.fill();
  ctx.fillStyle = '#ffd84a';
  ctx.fillRect(x - s, y - s * 0.12, s * 2, s * 0.18);
  ctx.beginPath(); ctx.arc(x, y, s * 0.24, 0, 6.29); ctx.fill();
  if (opened) { drawGem(x - s * 0.4, y - s * 0.8, s * 0.3, '#7ce8ff'); drawGem(x + s * 0.35, y - s * 0.9, s * 0.36, '#ffd84a'); }
}
function drawKeeper(x, y, s, r) {
  const blink = r.invuln > 0 && ((G.time * 10) | 0) % 2 === 0;
  if (blink) ctx.globalAlpha = 0.45;
  const bob = Math.sin(G.time * 7) * s * 0.06;
  // cloak
  ctx.fillStyle = '#e8862e';
  ctx.beginPath();
  ctx.moveTo(x, y - s * 1.05 + bob);
  ctx.quadraticCurveTo(x + s * 0.85, y - s * 0.2, x + s * 0.62, y + s * 0.95);
  ctx.quadraticCurveTo(x, y + s * 0.7, x - s * 0.62, y + s * 0.95);
  ctx.quadraticCurveTo(x - s * 0.85, y - s * 0.2, x, y - s * 1.05 + bob);
  ctx.fill();
  // face
  ctx.fillStyle = '#ffe3c2';
  ctx.beginPath(); ctx.arc(x, y - s * 0.42 + bob, s * 0.44, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#2a1a12';
  const fx = r.player.face * s * 0.12;
  ctx.beginPath(); ctx.arc(x - s * 0.16 + fx, y - s * 0.46 + bob, s * 0.07, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.16 + fx, y - s * 0.46 + bob, s * 0.07, 0, 6.29); ctx.fill();
  ctx.strokeStyle = '#2a1a12'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(x + fx, y - s * 0.3 + bob, s * 0.16, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  // hood rim
  ctx.strokeStyle = '#ffb347'; ctx.lineWidth = s * 0.16;
  ctx.beginPath(); ctx.arc(x, y - s * 0.42 + bob, s * 0.56, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
  // lantern in hand
  const lx = x + r.player.face * s * 0.95, ly = y + s * 0.15 + Math.sin(G.time * 5) * s * 0.08;
  glow(lx, ly, s * 2.4, '#ffb347');
  ctx.strokeStyle = '#5a3a1a'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x + r.player.face * s * 0.5, y); ctx.lineTo(lx, ly - s * 0.42); ctx.stroke();
  ctx.fillStyle = '#3a2a16'; rr(lx - s * 0.26, ly - s * 0.42, s * 0.52, s * 0.78, 5); ctx.fill();
  ctx.fillStyle = '#ffd88a'; rr(lx - s * 0.17, ly - s * 0.3, s * 0.34, s * 0.54, 4); ctx.fill();
  ctx.fillStyle = '#fff7d8';
  ctx.beginPath(); ctx.arc(lx, ly, s * 0.13 + Math.sin(G.time * 9) * s * 0.02, 0, 6.29); ctx.fill();
  ctx.globalAlpha = 1;
}
function drawEnemy(x, y, s, e) {
  const kind = ENEMY_KINDS[e.kind];
  const frozen = G.run.freezeT > 0;
  const bob = Math.sin(G.time * 6 + e.x * 2 + e.y) * s * 0.08;
  glow(x, y, s * 2.1, kind.c);
  ctx.fillStyle = frozen ? '#9ad8f2' : kind.c;
  ctx.beginPath();
  ctx.moveTo(x, y - s * 1.05 + bob);
  ctx.quadraticCurveTo(x + s * 0.9, y - s * 0.3 + bob, x + s * 0.7, y + s * 0.9);
  for (let i = 0; i < 4; i++) {
    const wx = x + s * (0.7 - i * 0.47);
    ctx.lineTo(wx - s * 0.23, y + s * (0.55 + ((i % 2) ? 0.3 : 0)));
  }
  ctx.quadraticCurveTo(x - s * 0.9, y - s * 0.3 + bob, x, y - s * 1.05 + bob);
  ctx.fill();
  // eyes
  const fx = e.face * s * 0.14;
  ctx.fillStyle = '#14101e';
  ctx.beginPath(); ctx.arc(x - s * 0.3 + fx, y - s * 0.35 + bob, s * 0.17, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.3 + fx, y - s * 0.35 + bob, s * 0.17, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x - s * 0.3 + fx, y - s * 0.38 + bob, s * 0.07, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.3 + fx, y - s * 0.38 + bob, s * 0.07, 0, 6.29); ctx.fill();
  // kind mark
  ctx.fillStyle = '#14101e';
  const mark = e.kind === 'chaser' ? '!' : e.kind === 'ambusher' ? '?' : e.kind === 'hunter' ? '≋' : '↻';
  text(mark, x, y + s * 0.28 + bob, s * 0.62, '#14101e', 'center', 900);
  if (e.stun > 0) text('✦ ✦', x, y - s * 1.35, 15, '#ffe9a8', 'center', 900);
  if (frozen) text('❄ FROZEN', x, y - s * 1.35, 13, '#b0f2ff', 'center', 900);
}

function drawHUD(viewW, sideW, cell) {
  const r = G.run, lvl = r.lvl, biome = BIOMES[lvl.cfg.biome];
  // top-left title strip over the maze
  panel(14, 12, Math.min(viewW - 28, 560), 64);
  text('🏮 LANTERNBOUND', 30, 34, 24, '#ffd88a', 'left', 900);
  text(r.cfg.title + ' · ' + GENERATORS[lvl.cfg.gen] + ' maze ' + lvl.w + '×' + lvl.h, 30, 60, 14, '#c8cee8', 'left', 700);
  // objective / message bar
  if (r.messageT > 0 && r.message) {
    panel(14, VH - 58, Math.min(viewW - 28, 640), 44, 'rgba(40,26,10,0.92)');
    text(r.message, 28, VH - 36, 15.5, '#ffe9c8', 'left', 800);
  }
  // touch D-pad (always drawn small; works with mouse too)
  if (G.screen === 'play') {
    const bx = viewW - 150, by = VH - 158, s = 44;
    const pad = [[1, 0, DIRS[0], '▲'], [2, 1, DIRS[1], '▶'], [1, 2, DIRS[2], '▼'], [0, 1, DIRS[3], '◀']];
    for (const [gx, gy, dir, label] of pad) {
      const x = bx + gx * s, y = by + gy * s;
      G.buttons.push({ x, y, w: s - 4, h: s - 4, action: () => { touchDir = dir; setTimeout(() => { if (touchDir === dir) touchDir = null; }, 420); } });
      ctx.fillStyle = 'rgba(20,24,46,0.75)'; rr(x, y, s - 4, s - 4, 10); ctx.fill();
      ctx.strokeStyle = 'rgba(255,216,138,0.4)'; ctx.stroke();
      text(label, x + (s - 4) / 2, y + (s - 4) / 2 + 1, 18, '#ffe9c8', 'center', 900);
    }
  }
  if (!sideW) return;
  const sx = viewW + 12, sw = sideW - 24;
  panel(sx, 12, sw, VH - 24);
  let y = 44;
  text('⏱ ' + fmtTime(r.t) + '   PAR ' + fmtTime(lvl.par), sx + 18, y, 24, r.t <= lvl.par ? '#9fe8b0' : '#ffb08a', 'left', 900);
  if (G.mode === 'timetrial') text('LEFT ' + fmtTime(Math.max(0, r.timeLimit - r.t)), sx + sw - 16, y, 18, '#ff8a7a', 'right', 900);
  y += 36;
  text('SCORE ' + r.score.toLocaleString() + (r.combo > 1 ? '   COMBO ×' + r.combo : ''), sx + 18, y, 19, '#ffd88a', 'left', 900);
  y += 34;
  let hearts = '';
  for (let i = 0; i < r.maxHearts + 1; i++) hearts += i < r.hearts ? '❤️' : '🖤';
  text(hearts, sx + 18, y, 19, '#fff', 'left', 700);
  text('⚡dash ' + r.dashCharges, sx + sw - 16, y, 16, '#ffe14a', 'right', 800);
  y += 32;
  const keysLine = lvl.keys.map(k => (k.taken ? '🔑' : '·')).join(' ') + '  keys ' + r.keysTaken + '/' + lvl.keys.length +
    '   💎 ' + r.gemsGot + '/' + lvl.gems.length;
  text(keysLine, sx + 18, y, 16, '#c8cee8', 'left', 800);
  y += 28;
  text('steps ' + r.steps + ' · optimal ' + lvl.optimal + ' · explored ' + exploredPct() + '%', sx + 18, y, 14.5, '#9aa2c4', 'left', 700);
  y += 24;
  text('walls shifted ' + r.shiftCount + ' · hints ' + r.hintsUsed + ' · deaths ' + r.deaths, sx + 18, y, 14.5, '#9aa2c4', 'left', 700);
  y += 16;
  // active effects
  const fx = [];
  if (r.xrayT > 0) fx.push('X-RAY ' + r.xrayT.toFixed(0) + 's');
  if (r.freezeT > 0) fx.push('FREEZE ' + r.freezeT.toFixed(0) + 's');
  if (r.magnetT > 0) fx.push('MAGNET ' + r.magnetT.toFixed(0) + 's');
  if (r.crumbsT > 0) fx.push('CRUMBS ' + r.crumbsT.toFixed(0) + 's');
  if (fx.length) { y += 20; text('✦ ' + fx.join(' · '), sx + 18, y, 15, '#8ae8ff', 'left', 900); }
  y += 26;
  text('MAP — fills as you explore', sx + 18, y, 13.5, biome.accent, 'left', 900);
  y += 12;
  const mapH = drawMinimap(sx + 18, y, sw - 36);
  y += mapH + 30;
  // objective box
  ctx.fillStyle = 'rgba(232,134,46,0.16)'; rr(sx + 14, y - 16, sw - 28, 62, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,180,90,0.55)'; ctx.stroke();
  text('ONE RULE: the maze moves', sx + 26, y + 2, 16.5, '#ffd88a', 'left', 900);
  text('every time you take a key.', sx + 26, y + 24, 15, '#ffe9c8', 'left', 700);
  y += 66;
  const legend = [
    ['☀ dawn gate = exit', '#ffd84a'], ['🔑 key → colour door', '#ffb347'],
    ['⚙ switch → vault gate', '#3fe08c'], ['💰 vault +600 & heart', '#ffd84a'],
    ['🌀 teleporter pair', '#8ae8ff'], ['▲ spikes · cracked floor', '#cfd6e8'],
    ['→ one-way passage', '#8ac8ff'], ['▦ moving wall block', biome.wallTop],
  ];
  legend.forEach(([line, c], i) => {
    text(line, sx + 14 + (i % 2) * ((sw - 20) / 2), y + ((i / 2) | 0) * 20, 11.5, c, 'left', 700);
  });
  y += 4 * 20 + 8;
  const near = lvl.enemies
    .map(e => ({ e, d: Math.hypot(e.px - r.player.px, e.py - r.player.py) }))
    .sort((a, b) => a.d - b.d)[0];
  if (near && y < VH - 168) {
    text(('⚠ ' + ENEMY_KINDS[near.e.kind].name + ' ' + near.d.toFixed(1) + 'm — ' + ENEMY_KINDS[near.e.kind].desc).slice(0, 40),
      sx + 18, y, 13, ENEMY_KINDS[near.e.kind].c, 'left', 800);
    y += 24;
  }
  if (G.screen === 'play') {
    button(sx + 14, VH - 138, (sw - 36) / 2, 36, '⏸ Pause', () => { G.screen = 'pause'; }, { size: 14 });
    button(sx + 22 + (sw - 36) / 2, VH - 138, (sw - 36) / 2, 36, '🧭 Hint (-50)', () => useHint(), { size: 14 });
  }
  text('Move WASD/←↑→↓ · Shift/Space dash', sx + 18, VH - 84, 13.5, '#9aa2c4', 'left', 700);
  text('H hint · B breadcrumb · P pause · M sound', sx + 18, VH - 62, 13.5, '#9aa2c4', 'left', 700);
  text('Swipe or D-pad on touch screens', sx + 18, VH - 40, 13.5, '#9aa2c4', 'left', 700);
}
function drawMinimap(x, y, w) {
  const r = G.run, lvl = r.lvl, biome = BIOMES[lvl.cfg.biome];
  const scale = save.settings.minimap === 2 ? 1.25 : save.settings.minimap === 0 ? 0.8 : 1;
  const cw = Math.min(w / lvl.w, 196 / lvl.h) * scale, ch = cw;
  const mapW = cw * lvl.w, mapH = ch * lvl.h;
  const mx = x + (w - mapW) / 2;
  ctx.fillStyle = 'rgba(5,7,16,0.9)'; rr(mx - 6, y - 6, mapW + 12, mapH + 12, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,216,138,0.3)'; ctx.stroke();
  for (let cy = 0; cy < lvl.h; cy++) for (let cx = 0; cx < lvl.w; cx++) {
    if (!lvl.explored[cy * lvl.w + cx]) continue;
    ctx.fillStyle = biome.floor2;
    ctx.fillRect(mx + cx * cw, y + cy * ch, cw, ch);
    ctx.fillStyle = biome.wallTop;
    const bits = lvl.walls[cy * lvl.w + cx], t = Math.max(1.2, cw * 0.22);
    if (bits & 1) ctx.fillRect(mx + cx * cw, y + cy * ch, cw, t);
    if (bits & 8) ctx.fillRect(mx + cx * cw, y + cy * ch, t, ch);
    if (bits & 2) ctx.fillRect(mx + (cx + 1) * cw - t, y + cy * ch, t, ch);
    if (bits & 4) ctx.fillRect(mx + cx * cw, y + (cy + 1) * ch - t, cw, t);
  }
  const dot = (cx, cy, color, rad) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(mx + (cx + 0.5) * cw, y + (cy + 0.5) * ch, rad || Math.max(2.4, cw * 0.3), 0, 6.29); ctx.fill();
  };
  if (lvl.explored[lvl.exit.y * lvl.w + lvl.exit.x]) dot(lvl.exit.x, lvl.exit.y, '#ffd84a', Math.max(3.4, cw * 0.42));
  for (const k of lvl.keys) if (!k.taken && lvl.explored[k.y * lvl.w + k.x]) dot(k.x, k.y, KEY_COLORS[k.color].c);
  for (const d of lvl.doors) if (!d.open && lvl.explored[d.y * lvl.w + d.x]) dot(d.x, d.y, KEY_COLORS[d.color].c, Math.max(2, cw * 0.24));
  if (lvl.vault && !lvl.vault.opened && lvl.explored[lvl.vault.y * lvl.w + lvl.vault.x]) dot(lvl.vault.x, lvl.vault.y, '#ffd84a');
  for (const e of lvl.enemies) {
    if (Math.hypot(e.px - r.player.px, e.py - r.player.py) <= lanternRadius() + 1) dot(e.px, e.py, ENEMY_KINDS[e.kind].c);
  }
  // player with pulsing ring
  dot(r.player.px, r.player.py, '#ffffff', Math.max(3, cw * 0.36));
  ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(mx + (r.player.px + 0.5) * cw, y + (r.player.py + 0.5) * ch,
    Math.max(5, cw * 0.55) + Math.sin(G.time * 4) * 1.6, 0, 6.29); ctx.stroke();
  return mapH + 12;
}
function drawAnnotations(viewW) {
  // Staged screenshot callouts (also used for the in-game tutorial banner).
  for (const a of G.annotations) {
    ctx.font = '900 15px system-ui, "Segoe UI", sans-serif';
    const w = ctx.measureText(a.text).width;
    panel(a.x, a.y, w + 30, 40, 'rgba(10,12,28,0.92)');
    text(a.text, a.x + 14, a.y + 21, 15, a.color || '#ffe9c8', 'left', 900);
    if (a.toX !== undefined) {
      ctx.strokeStyle = a.color || '#ffd88a'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(a.x + 20, a.y + 40); ctx.lineTo(a.toX, a.toY); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = a.color || '#ffd88a';
      ctx.beginPath(); ctx.arc(a.toX, a.toY, 5, 0, 6.29); ctx.fill();
    }
  }
}
function drawToasts() {
  let y = 92;
  for (const t of G.toasts) {
    ctx.globalAlpha = clamp(t.t, 0, 1);
    panel(14, y, Math.min(560, t.msg.length * 8.6 + 30), 38, 'rgba(24,20,44,0.94)');
    text(t.msg, 28, y + 20, 15, '#ffe9c8', 'left', 800);
    y += 46;
  }
  ctx.globalAlpha = 1;
}

// ---------- screens ----------
function drawMenu() {
  drawBackground(BIOMES[3]);
  // decorative mini maze behind the title
  const rng = makeRng(42), mw = 21, mh = 13;
  const walls = generateMaze(mw, mh, 0, rng);
  const cell = Math.min(VW / mw, VH / mh) * 1.15;
  const ox = (VW - mw * cell) / 2, oy = (VH - mh * cell) / 2;
  ctx.globalAlpha = 0.34;
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    ctx.fillStyle = (x + y) % 2 ? '#241a3e' : '#1c1430';
    ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
    ctx.fillStyle = '#7a5ae8';
    const bits = walls[y * mw + x], t = 5;
    if (bits & 1) ctx.fillRect(ox + x * cell, oy + y * cell, cell, t);
    if (bits & 8) ctx.fillRect(ox + x * cell, oy + y * cell, t, cell);
  }
  ctx.globalAlpha = 1;
  const cx = VW / 2;
  text('🏮', cx, 86, 54, '#ffd88a', 'center', 900);
  text('LANTERNBOUND', cx, 142, 62, '#ffd88a', 'center', 900);
  text('THE MAZE MOVES EVERY TIME YOU TAKE A KEY', cx, 188, 21, '#ffb08a', 'center', 900);
  text('24 campaign mazes · 6 biomes · 5 generators · 4 hunter kinds · keys, vaults, teleporters, one-ways', cx, 220, 16, '#c8cee8', 'center', 700);
  const bw = 340, bx = cx - bw / 2;
  let y = 252;
  const nextLevel = Math.min(save.unlocked, 24);
  button(bx, y, bw, 52, '▶  Campaign — level ' + nextLevel + ' / 24', () => startCampaign(nextLevel), { color: '#e8862e', size: 19 }); y += 64;
  button(bx, y, bw, 46, '🗺  Level select (' + Object.values(save.stars).reduce((a, b) => a + b, 0) + ' ★ earned)', () => { G.screen = 'levels'; }); y += 56;
  button(bx, y, bw / 2 - 5, 46, '♾ Endless', () => startEndless());
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 46, '📅 Daily seed', () => startDaily()); y += 56;
  button(bx, y, bw / 2 - 5, 46, '⏱ Time trial', () => startTimeTrial());
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 46, '🧪 Seed lab', () => { G.screen = 'lab'; }); y += 56;
  button(bx, y, bw / 2 - 5, 46, '✏ Maze editor', () => openEditor());
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 46, '🏆 Achievements', () => { G.screen = 'achievements'; }); y += 56;
  button(bx, y, bw / 2 - 5, 46, '❓ How to play', () => { G.screen = 'help'; });
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 46, '⚙ Difficulty: ' + DIFFS[G.difficulty].name,
    () => { G.difficulty = (G.difficulty + 1) % 3; toast('Difficulty: ' + DIFFS[G.difficulty].name + ' — ' + DIFFS[G.difficulty].hearts + ' hearts, score ×' + DIFFS[G.difficulty].scoreMul); });
  y += 68;
  text('Move WASD / arrows / swipe · dash Shift · hint H · breadcrumb B · pause P · sound M', cx, y, 15, '#9aa2c4', 'center', 700);
  text('Best endless floor: ' + save.bestEndless + ' · gems banked: ' + save.stats.gems + ' · keys taken: ' + save.stats.keys, cx, y + 28, 14, '#7a82a8', 'center', 700);
}
function drawLevels() {
  drawBackground(BIOMES[1]);
  text('🗺 CAMPAIGN — 24 mazes, 6 biomes', VW / 2, 62, 34, '#ffd88a', 'center', 900);
  text('Generators rotate: Backtracker · Prim · Kruskal · Wilson · Braid. Stars: finish / beat par / flawless or greedy.', VW / 2, 98, 15.5, '#c8cee8', 'center', 700);
  const cols = 6, bw = 168, bh = 92, gap = 14;
  const totalW = cols * bw + (cols - 1) * gap, x0 = (VW - totalW) / 2;
  for (let level = 1; level <= 24; level++) {
    const col = (level - 1) % cols, row = ((level - 1) / cols) | 0;
    const x = x0 + col * (bw + gap), y = 132 + row * (bh + gap);
    const cfg = campaignConfig(level), biome = BIOMES[cfg.biome];
    const locked = level > save.unlocked;
    G.buttons.push({ x, y, w: bw, h: bh, disabled: locked, action: () => startCampaign(level) });
    ctx.fillStyle = locked ? 'rgba(30,34,54,0.85)' : biome.floor2;
    rr(x, y, bw, bh, 14); ctx.fill();
    ctx.strokeStyle = locked ? 'rgba(120,128,160,0.4)' : biome.wallTop; ctx.lineWidth = 2; ctx.stroke();
    text((locked ? '🔒 ' : '') + 'Level ' + level, x + bw / 2, y + 24, 19, locked ? '#8a90a8' : '#fff7e8', 'center', 900);
    text(biome.name, x + bw / 2, y + 48, 13.5, biome.accent, 'center', 800);
    text(GENERATORS[cfg.gen] + ' · ' + cfg.w + '×' + cfg.h + ' · ' + cfg.enemies + ' hunters', x + bw / 2, y + 66, 12, '#9aa2c4', 'center', 700);
    const stars = save.stars[level] || 0;
    text('★★★'.slice(0, stars) + '☆☆☆'.slice(0, 3 - stars), x + bw / 2, y + 84 - 6, 15, '#ffd84a', 'center', 900);
  }
  button(VW / 2 - 110, VH - 72, 220, 46, '← Back', () => { G.screen = 'menu'; });
}
function drawLab() {
  drawBackground(BIOMES[G.lab.biome]);
  const cx = VW / 2;
  text('🧪 SEED LAB', cx, 80, 40, '#ffd88a', 'center', 900);
  text('Build any maze from a shareable code. Same code + settings = same maze, every time.', cx, 122, 16, '#c8cee8', 'center', 700);
  const bw = 460, bx = cx - bw / 2;
  let y = 168;
  const row = (label, value, action) => {
    text(label, bx, y + 24, 17, '#9aa2c4', 'left', 800);
    button(bx + 170, y, bw - 170, 48, value, action, { size: 17 });
    y += 62;
  };
  row('Generator', GENERATORS[G.lab.gen] + '  ▸', () => { G.lab.gen = (G.lab.gen + 1) % 5; });
  row('Biome', BIOMES[G.lab.biome].name + '  ▸', () => { G.lab.biome = (G.lab.biome + 1) % 6; });
  row('Size', ['Cozy 15×11', 'Classic 21×15', 'Grand 27×19', 'Colossal 35×23'][G.lab.size] + '  ▸',
    () => { G.lab.size = (G.lab.size + 1) % 4; });
  row('Seed code', G.lab.seed + '  🎲', () => {
    G.lab.seed = 'maze-' + Math.floor(Math.random() * 90000 + 10000);
  });
  button(bx, y + 6, bw, 54, '▶  Enter this maze', () => startLab(), { color: '#e8862e', size: 19 });
  y += 78;
  button(bx, y, bw / 2 - 5, 46, '📋 Copy share code', () => {
    const code = 'LANTERNBOUND ' + G.lab.seed + ' ' + GENERATORS[G.lab.gen] + ' ' + BIOMES[G.lab.biome].name + ' size' + G.lab.size;
    if (navigator.clipboard) navigator.clipboard.writeText(code);
    toast('Share code copied: ' + code);
  });
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 46, '← Back', () => { G.screen = 'menu'; });
  text('Tip: race a friend on the same code — compare time, steps vs optimal, and grade.', cx, y + 82, 15, '#9aa2c4', 'center', 700);
}
function drawHelp() {
  drawBackground(BIOMES[0]);
  const cx = VW / 2;
  text('❓ HOW TO PLAY', cx, 64, 38, '#ffd88a', 'center', 900);
  const lines = [
    ['🏮 You are the lantern keeper.', 'Reach the ☀ dawn gate before the hunters catch you. Your lantern lights a radius; the map fills as you explore.'],
    ['🔑 THE ONE RULE', 'Every key you take MOVES THE MAZE — walls open and close around you (never sealing you in). Keys open their colour door.'],
    ['👹 Four hunters', 'Chaser paths straight at you · Patroller walks a loop and lunges · Ambusher cuts to the cell ahead of you · Scent Hunter follows your breadcrumbs.'],
    ['⚠ Traps & tricks', 'Spikes bite, cracked floors crumble, 🌀 teleporters fold space, → one-ways force detours, ▦ wall blocks patrol corridors, ⚙ switches open the 💰 vault gate.'],
    ['✦ Power-ups', 'DASH charges · X-RAY fog vision · CRUMBS trail · FREEZE hunters · MAGNET gems · OIL bigger lantern · HEART.'],
    ['🎮 Controls', 'WASD / arrows / swipe / D-pad move · Shift or Space dash · H hint path (-50) · B breadcrumb · P pause · M sound.'],
    ['⭐ Scoring', 'Gems, doors, vaults and combo chains build score. Finish fast, explore fully, take no damage for 3 stars and an S grade.'],
  ];
  let y = 122;
  for (const [head, body] of lines) {
    panel(cx - 470, y - 24, 940, 62);
    text(head, cx - 446, y - 2, 18, '#ffd88a', 'left', 900);
    text(body, cx - 446, y + 22, 14.5, '#d8dcf2', 'left', 600);
    y += 76;
  }
  button(cx - 110, VH - 66, 220, 46, '← Back', () => { G.screen = 'menu'; });
}
function drawAchievements() {
  drawBackground(BIOMES[4]);
  const cx = VW / 2;
  text('🏆 ACHIEVEMENTS', cx, 64, 38, '#ffd88a', 'center', 900);
  const got = Object.keys(save.achievements).length;
  text(got + ' / ' + ACHIEVEMENTS.length + ' unlocked', cx, 102, 17, '#c8cee8', 'center', 800);
  let y = 148;
  ACHIEVEMENTS.forEach(([id, name, desc], i) => {
    const col = i % 2, row = (i / 2) | 0;
    const x = cx - 480 + col * 490, yy = y + row * 76;
    const has = !!save.achievements[id];
    panel(x, yy - 28, 470, 64, has ? 'rgba(64,44,14,0.92)' : 'rgba(16,20,40,0.9)');
    text((has ? '🏆 ' : '🔒 ') + name, x + 22, yy - 8, 18, has ? '#ffd88a' : '#8a90a8', 'left', 900);
    text(desc, x + 22, yy + 18, 14.5, has ? '#ffe9c8' : '#7a82a8', 'left', 600);
  });
  button(cx - 110, VH - 66, 220, 46, '← Back', () => { G.screen = 'menu'; });
}
// ---- editor ----
function openEditor() {
  const w = 15, h = 11;
  if (!G.editor) {
    G.editor = { w, h, blocks: new Uint8Array(w * h), tool: 'wall', start: { x: 0, y: h - 1 }, exit: { x: w - 1, y: 0 } };
  }
  G.screen = 'editor';
}
function editorLayout() {
  const e = G.editor;
  const cell = Math.min((VW - 360) / e.w, (VH - 190) / e.h);
  return { cell, ox: (VW - 320 - e.w * cell) / 2 + 10, oy: 130 };
}
function editorClick(mx, my) {
  const e = G.editor, { cell, ox, oy } = editorLayout();
  const gx = Math.floor((mx - ox) / cell), gy = Math.floor((my - oy) / cell);
  if (gx < 0 || gy < 0 || gx >= e.w || gy >= e.h) return;
  if (e.tool === 'wall') {
    if ((gx === e.start.x && gy === e.start.y) || (gx === e.exit.x && gy === e.exit.y)) return;
    e.blocks[gy * e.w + gx] ^= 1;
  } else if (e.tool === 'start') { e.start = { x: gx, y: gy }; e.blocks[gy * e.w + gx] = 0; }
  else if (e.tool === 'exit') { e.exit = { x: gx, y: gy }; e.blocks[gy * e.w + gx] = 0; }
  tone(500, 0.07, 'sine', 0.07);
}
function drawEditor() {
  drawBackground(BIOMES[2]);
  const e = G.editor, { cell, ox, oy } = editorLayout();
  text('✏ MAZE EDITOR', VW / 2 - 160, 58, 36, '#ffd88a', 'center', 900);
  text('Paint wall blocks, place start and dawn gate, then playtest. A path must exist.', VW / 2 - 160, 94, 15.5, '#c8cee8', 'center', 700);
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const blocked = e.blocks[y * e.w + x];
    ctx.fillStyle = blocked ? '#2e5a7a' : ((x + y) % 2 ? '#16222e' : '#1c2c3c');
    ctx.fillRect(ox + x * cell + 1, oy + y * cell + 1, cell - 2, cell - 2);
    if (blocked) text('▦', ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, cell * 0.5, '#c8f2ff', 'center', 900);
  }
  text('🏮', ox + (e.start.x + 0.5) * cell, oy + (e.start.y + 0.5) * cell, cell * 0.62, '#ffd88a', 'center', 900);
  text('☀', ox + (e.exit.x + 0.5) * cell, oy + (e.exit.y + 0.5) * cell, cell * 0.62, '#ffd84a', 'center', 900);
  const px = VW - 300;
  panel(px, 130, 272, 430);
  text('TOOLS', px + 136, 162, 18, '#ffd88a', 'center', 900);
  let y = 192;
  for (const [tool, label] of [['wall', '▦ Wall block'], ['start', '🏮 Start'], ['exit', '☀ Dawn gate']]) {
    button(px + 22, y, 228, 46, (e.tool === tool ? '● ' : '○ ') + label, () => { e.tool = tool; },
      { color: e.tool === tool ? '#e8862e' : undefined, size: 16 });
    y += 58;
  }
  button(px + 22, y, 228, 46, '🎲 Random maze', () => {
    const rng = makeRng((Math.random() * 1e9) | 0);
    e.blocks = new Uint8Array(e.w * e.h);
    for (let i = 0; i < e.w * e.h; i++) if (rng() < 0.26) e.blocks[i] = 1;
    e.blocks[e.start.y * e.w + e.start.x] = 0; e.blocks[e.exit.y * e.w + e.exit.x] = 0;
  }, { size: 16 }); y += 58;
  button(px + 22, y, 228, 46, '🧹 Clear', () => { e.blocks = new Uint8Array(e.w * e.h); }, { size: 16 }); y += 66;
  button(px + 22, y, 228, 54, '▶ Playtest', () => playtestEditor(), { color: '#2e9a5a', size: 18 }); y += 68;
  button(px + 22, y, 228, 46, '← Back', () => { G.screen = 'menu'; }, { size: 16 });
  text('Click cells to paint. Hunters, gems', px + 136, VH - 74, 13.5, '#9aa2c4', 'center', 700);
  text('and a key are added on playtest.', px + 136, VH - 52, 13.5, '#9aa2c4', 'center', 700);
}
function playtestEditor() {
  const e = G.editor;
  // convert blocks to wall bitmask: blocked neighbour = wall
  const walls = new Uint8Array(e.w * e.h);
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    let bits = 0;
    for (const d of DIRS) {
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= e.w || ny >= e.h || e.blocks[ny * e.w + nx]) bits |= d.bit;
    }
    walls[y * e.w + x] = bits;
  }
  const reach = bfs(e.w, e.h, walls, e.start.x, e.start.y, null);
  if (reach.dist[e.exit.y * e.w + e.exit.x] < 0) {
    toast('⚠ No path from start to dawn gate — open a route first.');
    return;
  }
  const cfg = {
    biome: 2, gen: 0, w: e.w, h: e.h, keys: 1, enemies: 2, traps: 4,
    seed: 'editor-' + Date.now(), title: 'Your editor maze · playtest', customWalls: walls,
  };
  startRun('editor', cfg);
  // honour editor start/exit placement
  const lvl = G.run.lvl;
  lvl.start = { ...e.start }; lvl.exit = { ...e.exit };
  const p = G.run.player;
  p.x = p.tx = p.px = e.start.x; p.y = p.ty = p.py = e.start.y; p.moveT = 1; p.lastSafe = { ...e.start };
  G.run.cam = { x: e.start.x, y: e.start.y };
  lvl.doors = []; lvl.keys = [];
  markExplored();
  say('Playtesting your maze — reach the dawn gate you placed.');
}
function drawPause() {
  drawPlay();
  ctx.fillStyle = 'rgba(4,6,14,0.72)'; ctx.fillRect(0, 0, VW, VH);
  const cx = VW / 2;
  panel(cx - 240, VH / 2 - 250, 480, 500);
  text('⏸ PAUSED', cx, VH / 2 - 196, 38, '#ffd88a', 'center', 900);
  const bw = 340, bx = cx - bw / 2;
  let y = VH / 2 - 150;
  button(bx, y, bw, 50, '▶ Resume', () => { G.screen = 'play'; }, { color: '#e8862e' }); y += 62;
  button(bx, y, bw, 46, '↻ Restart maze', () => { const c = G.run.cfg; startRun(G.mode, c); }); y += 58;
  const s = save.settings;
  button(bx, y, bw / 2 - 5, 44, '🔊 Sound ' + (s.sound ? 'on' : 'off'), () => { s.sound = !s.sound; persist(); }, { size: 15 });
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 44, '🎵 Music ' + (s.music ? 'on' : 'off'), () => { s.music = !s.music; persist(); if (s.music) startMusic(); }, { size: 15 }); y += 56;
  button(bx, y, bw / 2 - 5, 44, '🌫 Fog ' + (s.fog ? 'on' : 'off'), () => { s.fog = !s.fog; persist(); }, { size: 15 });
  button(bx + bw / 2 + 5, y, bw / 2 - 5, 44, '📳 Shake ' + (s.shake ? 'on' : 'off'), () => { s.shake = !s.shake; persist(); }, { size: 15 }); y += 56;
  button(bx, y, bw, 44, '🗺 Minimap size: ' + ['small', 'normal', 'large'][s.minimap],
    () => { s.minimap = (s.minimap + 1) % 3; persist(); }, { size: 15 }); y += 62;
  button(bx, y, bw, 50, '🏠 Main menu', () => { G.screen = 'menu'; });
}
function drawFinish() {
  drawPlay();
  const r = G.run, f = r.finished, won = f.won;
  ctx.fillStyle = 'rgba(4,6,14,0.66)'; ctx.fillRect(0, 0, VW, VH);
  const cx = VW / 2;
  panel(cx - 300, VH / 2 - 268, 600, 536, won ? 'rgba(44,32,10,0.96)' : 'rgba(20,16,34,0.96)');
  text(won ? '☀ DAWN REACHED!' : '🏮 THE LANTERN GOES OUT', cx, VH / 2 - 214, 36, won ? '#ffd84a' : '#c8a8ff', 'center', 900);
  if (won) {
    text('★★★'.slice(0, f.stars) + '☆☆☆'.slice(0, 3 - f.stars), cx, VH / 2 - 168, 44, '#ffd84a', 'center', 900);
    text('GRADE ' + f.grade, cx + 190, VH / 2 - 168, 30, '#9fe8b0', 'center', 900);
  }
  const rows = [
    ['⏱ Time', fmtTime(r.t) + '  (par ' + fmtTime(r.lvl.par) + (r.t <= r.lvl.par ? ' — beaten! ✓' : '') + ')'],
    ['👣 Steps', r.steps + '  vs optimal ' + r.lvl.optimal + '  (' + (r.steps / Math.max(1, r.lvl.optimal)).toFixed(2) + '×)'],
    ['💎 Gems', r.gemsGot + ' / ' + r.lvl.gems.length + '    🔑 Keys ' + r.keysTaken + ' / ' + r.lvl.keys.length],
    ['🗺 Explored', f.pct + '% of the maze    🧱 Walls shifted ' + r.shiftCount],
    ['❤️ Damage taken', r.damageTaken + '    💀 Deaths ' + r.deaths + '    🧭 Hints ' + r.hintsUsed],
    ['🏆 SCORE', r.score.toLocaleString()],
  ];
  let y = VH / 2 - 108;
  for (const [k, v] of rows) {
    text(k, cx - 256, y, 19, '#9aa2c4', 'left', 800);
    text(v, cx + 256, y, 19, '#fff7e8', 'right', 900);
    y += 40;
  }
  y += 16;
  const label = won
    ? (G.mode === 'campaign' && G.level < 24 ? '▶ Next level ' + (G.level + 1)
      : G.mode === 'endless' ? '▶ Descend to floor ' + (G.floor + 1) : '▶ Play again')
    : (G.mode === 'campaign' ? '↻ Try level ' + G.level + ' again' : '↻ Try again');
  button(cx - 260, y, 250, 54, label, () => {
    if (!won && G.mode !== 'campaign') {
      if (G.mode === 'endless') startEndless();
      else if (G.mode === 'daily') startDaily();
      else if (G.mode === 'timetrial') startTimeTrial();
      else if (G.mode === 'lab') startLab();
      else G.screen = 'menu';
    } else nextAfterFinish();
  }, { color: '#e8862e', size: 17 });
  button(cx + 10, y, 250, 54, '🏠 Main menu', () => { G.screen = 'menu'; }, { size: 17 });
  text('Press Enter to continue', cx, y + 84, 14, '#9aa2c4', 'center', 700);
}

// ---------- staged screenshot states (?shot=cover|hunt|vault|victory) ----------
// Real renders of the game, posed mid-action with in-game annotation callouts.
function stageShot(name) {
  if (name === 'cover') {
    G.level = 14; G.difficulty = 1;
    startRun('campaign', campaignConfig(14));
    const r = G.run, lvl = r.lvl;
    const mid = centralSolutionCell(lvl, 0.52);
    placePlayer(mid[0], mid[1]);
    r.score = 2840; r.combo = 7; r.comboT = 4; r.t = 96; r.steps = 87; r.gemsGot = 14;
    r.keysTaken = 1; r.shiftCount = 3; r.dashCharges = 3;
    if (lvl.keys[0]) { lvl.keys[0].taken = true; r.keysHeld.add(lvl.keys[0].color); }
    exploreMost(0.78);
    placeEnemiesNear(3);
    const midIdx = lvl.solution.findIndex(([x, y]) => x === mid[0] && y === mid[1]);
    r.hintPath = lvl.solution.slice(midIdx, midIdx + 9);
    r.hintT = 99;
    say('🔑 Jade key taken — THE MAZE MOVES (3 walls shifted)!');
    G.annotations = [
      { x: 26, y: 96, text: '🔑 KEY TAKEN → 3 WALLS JUST SHIFTED', color: '#ffd88a' },
      { x: 26, y: 146, text: '👹 CHASER CLOSE — BFS PATHFINDING', color: '#ff9a8a' },
      { x: 26, y: 196, text: '🧭 HINT PATH · MAP FILLS AS YOU GO →', color: '#9fe8b0' },
    ];
  } else if (name === 'hunt') {
    G.level = 19; G.difficulty = 1;
    startRun('campaign', campaignConfig(19));
    const r = G.run, lvl = r.lvl;
    const mid = centralSolutionCell(lvl, 0.4);
    placePlayer(mid[0], mid[1]);
    r.score = 4120; r.combo = 9; r.comboT = 4; r.t = 141; r.steps = 132; r.gemsGot = 21;
    r.freezeT = 5; r.xrayT = 7; r.crumbsT = 12; r.keysTaken = 2; r.shiftCount = 6;
    lvl.keys.slice(0, 2).forEach(k => { k.taken = true; r.keysHeld.add(k.color); });
    exploreMost(0.86);
    placeEnemiesNear(4);
    // breadcrumb trail behind the player along the solution
    const idx = lvl.solution.findIndex(([x, y]) => x === mid[0] && y === mid[1]);
    lvl.crumbsTrail = lvl.solution.slice(Math.max(0, idx - 12), idx).map(([x, y]) => ({ x, y, t: 20 }));
    say('❄ FREEZE + X-RAY active — four hunters, four brains. Run!');
    G.annotations = [
      { x: 26, y: 96, text: '❄ HUNTERS FROZEN 5s · X-RAY THROUGH FOG', color: '#b0f2ff' },
      { x: 26, y: 146, text: '≋ SCENT HUNTER FOLLOWS YOUR CRUMBS', color: '#4affc8' },
      { x: 26, y: 196, text: '? AMBUSHER CUTS TO THE CELL AHEAD', color: '#e0b0ff' },
    ];
  } else if (name === 'vault') {
    G.difficulty = 1;
    for (let lv = 5; lv <= 22; lv++) {
      G.level = lv;
      startRun('campaign', campaignConfig(lv));
      const v = G.run.lvl.vault;
      if (v && v.x > 4 && v.x < G.run.lvl.w - 5 && v.y > 3 && v.y < G.run.lvl.h - 4) break;
    }
    const r = G.run, lvl = r.lvl;
    if (lvl.vault) placePlayer(lvl.vault.x, lvl.vault.y);
    else { const mid = lvl.solution[Math.floor(lvl.solution.length * 0.7)]; placePlayer(mid[0], mid[1]); }
    if (lvl.vault) lvl.vault.opened = true;
    if (lvl.gate) lvl.gate.open = true;
    if (lvl.switchCell) lvl.switchCell.on = true;
    r.score = 5230; r.combo = 11; r.comboT = 4; r.t = Math.round(lvl.par * 0.8); r.steps = lvl.optimal + 42; r.gemsGot = 27;
    r.keysTaken = 2; r.shiftCount = 6; r.magnetT = 8;
    lvl.keys.slice(0, 2).forEach(k => { k.taken = true; r.keysHeld.add(k.color); });
    exploreMost(0.92);
    placeEnemiesNear(2);
    burst(r.player.x, r.player.y, '#ffd84a', 40);
    say('💰 Treasure vault! +600 and a heart restored. Magnet pulling gems in.');
    G.annotations = [
      { x: 26, y: 96, text: '💰 TREASURE VAULT +600 · SWITCH OPENED THE GATE', color: '#ffd84a' },
      { x: 26, y: 146, text: '🌀 TELEPORTERS · → ONE-WAYS · ▦ MOVING WALLS', color: '#8ae8ff' },
      { x: 26, y: 196, text: '☀ DAWN GATE MARKED ON YOUR MAP →', color: '#ffe9a8' },
    ];
  } else if (name === 'victory') {
    G.level = 12; G.difficulty = 1;
    startRun('campaign', campaignConfig(12));
    const r = G.run, lvl = r.lvl;
    placePlayer(lvl.exit.x, lvl.exit.y);
    r.t = Math.round(lvl.par * 0.82); r.steps = Math.round(lvl.optimal * 1.34);
    r.gemsGot = Math.round(lvl.gems.length * 0.74); r.keysTaken = lvl.keys.length;
    r.shiftCount = lvl.keys.length * 3; r.damageTaken = 0; r.hintsUsed = 1; r.score = 8940;
    lvl.keys.forEach(k => { k.taken = true; r.keysHeld.add(k.color); });
    exploreMost(0.94);
    r.finished = { won: true, stars: 3, grade: 'S', pct: 94 };
    G.screen = 'victory';
    burst(lvl.exit.x, lvl.exit.y, '#ffd84a', 50);
  } else if (name === 'menu') {
    G.screen = 'menu';
  }
}
function centralSolutionCell(lvl, frac) {
  let bestCell = lvl.solution[Math.floor(lvl.solution.length * frac)], bestScore = 1e9;
  lvl.solution.forEach(([x, y], i) => {
    const score = Math.abs(i / lvl.solution.length - frac) * 10
      + (Math.max(0, 6 - x) + Math.max(0, x - (lvl.w - 7))) * 4
      + (Math.max(0, 5 - y) + Math.max(0, y - (lvl.h - 6))) * 6;
    if (score < bestScore) { bestScore = score; bestCell = [x, y]; }
  });
  return bestCell;
}
function placePlayer(x, y) {
  const r = G.run, p = r.player;
  p.x = p.tx = p.px = x; p.y = p.ty = p.py = y; p.moveT = 1; p.lastSafe = { x, y }; p.face = 1;
  r.cam = { x, y };
  markExplored();
}
function exploreMost(frac) {
  const lvl = G.run.lvl, rng = makeRng(7);
  for (let i = 0; i < lvl.explored.length; i++) if (rng() < frac) lvl.explored[i] = 1;
  markExplored();
}
function placeEnemiesNear(count) {
  const r = G.run, lvl = r.lvl, p = r.player;
  const { dist } = bfs(lvl.w, lvl.h, lvl.walls, p.x, p.y, null);
  const cands = [];
  for (let y = 0; y < lvl.h; y++) for (let x = 0; x < lvl.w; x++) {
    const d = dist[y * lvl.w + x];
    if (d >= 2 && d <= 4) cands.push([x, y, d]);
  }
  cands.sort((a, b) => a[2] - b[2]);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= count) break;
    if (picked.every(q => Math.hypot(q[0] - c[0], q[1] - c[1]) >= 2.4)) picked.push(c);
  }
  lvl.enemies.slice(0, count).forEach((e, i) => {
    const c = picked[i] || cands[Math.min(cands.length - 1, i * 3)];
    if (!c) return;
    e.x = e.tx = e.px = c[0]; e.y = e.ty = e.py = c[1]; e.moveT = 1; e.stun = 0;
    e.face = c[0] < p.x ? 1 : -1;
  });
}

// ---------- main loop ----------
let lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  G.buttons = [];
  update(SHOT ? dt * 0.25 : dt); // staged shots drift gently, never resolve
  if (G.screen === 'menu') drawMenu();
  else if (G.screen === 'levels') drawLevels();
  else if (G.screen === 'lab') drawLab();
  else if (G.screen === 'help') drawHelp();
  else if (G.screen === 'achievements') drawAchievements();
  else if (G.screen === 'editor') drawEditor();
  else if (G.screen === 'pause') drawPause();
  else if (G.screen === 'victory' || G.screen === 'gameover') drawFinish();
  else drawPlay();
  drawToasts();
  requestAnimationFrame(frame);
}
if (SHOT) stageShot(SHOT);
requestAnimationFrame(frame);

// Headless playtest hook (also handy for curious players in devtools).
window.__lanternbound = {
  G, startCampaign, startEndless, startDaily, startLab, useHint, tryDash,
  state: () => ({
    screen: G.screen, mode: G.mode, level: G.level,
    player: G.run ? [G.run.player.x, G.run.player.y] : null,
    exit: G.run ? [G.run.lvl.exit.x, G.run.lvl.exit.y] : null,
    score: G.run ? G.run.score : 0, hearts: G.run ? G.run.hearts : 0,
    keys: G.run ? G.run.keysTaken : 0, explored: G.run ? exploredPct() : 0,
    finished: G.run ? G.run.finished : null,
  }),
  teleportToExit: () => { if (G.run) { placePlayer(G.run.lvl.exit.x, G.run.lvl.exit.y); onEnterCell(G.run.lvl.exit.x, G.run.lvl.exit.y); } },
  generators: GENERATORS, biomes: BIOMES.map(b => b.name),
};
