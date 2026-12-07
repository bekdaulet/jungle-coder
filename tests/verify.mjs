// Jungle Coder verification: loads the real index.html, runs its own engine
// (parser + interpreter + door placement) against every level.
// Usage: node tests/verify.mjs [path/to/index.html]
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = process.argv[2] || path.join(here, '..', 'app', 'assets', 'index.html');
const html = fs.readFileSync(htmlPath, 'utf8');

// ---------- minimal DOM stub ----------
function makeClassList() {
  const set = new Set();
  return {
    add: (...c) => c.forEach(x => set.add(x)),
    remove: (...c) => c.forEach(x => set.delete(x)),
    toggle: (c, on) => { const v = on === undefined ? !set.has(c) : !!on; if (v) set.add(c); else set.delete(c); return v; },
    contains: (c) => set.has(c),
    toString: () => [...set].join(' ')
  };
}
class El {
  constructor(tag, id) {
    this.tagName = (tag || 'div').toUpperCase(); this.id = id || '';
    this.children = []; this.style = {}; this.dataset = {}; this.attrs = {};
    this.classList = makeClassList(); this._className = '';
    this.textContent = ''; this.innerHTML = ''; this.value = ''; this.placeholder = '';
    this.selectionStart = 0; this.selectionEnd = 0; this.scrollTop = 0; this.scrollHeight = 0;
    this.readOnly = false; this.listeners = {};
  }
  set className(v) { this._className = v; this.classList = makeClassList(); String(v).split(/\s+/).filter(Boolean).forEach(c => this.classList.add(c)); }
  get className() { return this._className; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, ev = {}) { (this.listeners[type] || []).forEach(fn => fn(Object.assign({ preventDefault() {} }, ev))); }
  querySelector() { return new El('div'); }
  querySelectorAll() { return []; }
  setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; }
  focus() {} blur() {}
}
function makeContext() {
  const els = {};
  const storage = new Map();
  const document = {
    documentElement: new El('html'),
    getElementById: (id) => (els[id] ||= new El('div', id)),
    createElement: (tag) => new El(tag),
    querySelectorAll: () => [],
    querySelector: () => new El('div')
  };
  const ctx = {
    document,
    navigator: { language: 'en-US', languages: ['en-US'] },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    console,
    // Animation delays are collapsed so UI runs finish fast in tests.
    setTimeout: (fn, ms) => setTimeout(fn, 0),
    clearTimeout,
    Promise, Math, JSON, Set, Map, Date, Error, String, Number, Object, Array, RegExp
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  return { ctx, els, storage };
}

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
if (scripts.length !== 1) { console.error('expected exactly one inline <script>, found', scripts.length); process.exit(2); }
const { ctx } = makeContext();
vm.runInContext(scripts[0], ctx, { filename: 'index.html<script>' });
const E = (id) => ctx.document.getElementById(id);
const G = (expr) => vm.runInContext(expr, ctx);
const LEVELS = G('LEVELS'), WORLDS = G('WORLDS'), DIRS = G('DIRS');
const runHeadless = G('runHeadless'), doorInfo = G('doorInfo'), parseProgram = G('parseProgram');
const missingConcepts = G('missingConcepts'), countLines = G('countLines'), levelConcepts = G('levelConcepts');
const JCError = G('JCError');

// ---------- helpers (independent of the game) ----------
const passable = (l, r, c) => r >= 0 && r < 8 && c >= 0 && c < 8 && l.grid[r][c] === '.';
function shortestPath(l, from, to) { // independent BFS: step(n) / turns / jump each 1 command
  const mv = { right: l.id >= 3, left: l.id >= 4, jump: l.id >= 31 };
  const key = s => `${s.r},${s.c},${s.d}`;
  const seen = new Map([[key(from), []]]);
  let q = [from];
  while (q.length) {
    const nq = [];
    for (const s of q) {
      const p = seen.get(key(s));
      if (s.r === to.r && s.c === to.c) return p;
      const [dr, dc] = DIRS[s.d];
      const nx = [];
      for (let n = 1; n < 8 && passable(l, s.r + dr * n, s.c + dc * n); n++) nx.push([{ r: s.r + dr * n, c: s.c + dc * n, d: s.d }, `step(${n})`]);
      if (mv.right) nx.push([{ r: s.r, c: s.c, d: (s.d + 1) % 4 }, 'turnRight()']);
      if (mv.left) nx.push([{ r: s.r, c: s.c, d: (s.d + 3) % 4 }, 'turnLeft()']);
      if (mv.jump && passable(l, s.r + 2 * dr, s.c + 2 * dc)) nx.push([{ r: s.r + 2 * dr, c: s.c + 2 * dc, d: s.d }, 'jump()']);
      for (const [n, cmd] of nx) if (!seen.has(key(n))) { seen.set(key(n), [...p, cmd]); nq.push(n); }
    }
    q = nq;
  }
  return null;
}
// Shortest program without loops/ifs/defs (straight-line), to show the concept is really needed.
function minStraightLine(l, cap = 40) {
  const B = l.bananas, full = (1 << B.length) - 1, canJump = l.id >= 31;
  const bi = (r, c) => B.findIndex(b => b[0] === r && b[1] === c);
  const s0 = [l.start[0], l.start[1], l.start[2], 0];
  const seen = new Set([s0.join()]); let q = [s0], depth = 0;
  while (q.length && depth < cap) {
    depth++; const nq = [];
    for (const [r, c, d, m] of q) {
      const cand = [[r, c, (d + 1) % 4, m], [r, c, (d + 3) % 4, m]];
      let rr = r, cc = c, mm = m;
      for (let n = 1; n < 8; n++) { rr += DIRS[d][0]; cc += DIRS[d][1]; if (!passable(l, rr, cc)) break; const i = bi(rr, cc); if (i >= 0) mm |= 1 << i; cand.push([rr, cc, d, mm]); }
      if (canJump) { const jr = r + 2 * DIRS[d][0], jc = c + 2 * DIRS[d][1]; if (passable(l, jr, jc)) { let m2 = m; const i = bi(jr, jc); if (i >= 0) m2 |= 1 << i; cand.push([jr, jc, d, m2]); } }
      for (const s of cand) { if (s[3] === full) return depth; const k = s.join(); if (!seen.has(k)) { seen.add(k); nq.push(s); } }
    }
    q = nq;
  }
  return Infinity;
}

const failures = [];
const fail = (msg) => failures.push(msg);
const NEW_LEVELS = [47, 48, 49, 50, 57, 58, 59, 60, 69, 70, 94, 95, 100];

// ---------- per-level checks ----------
const rows = [];
let totalCands = 0, maxActions = 0;
if (LEVELS.length !== 100) fail(`expected 100 levels, got ${LEVELS.length}`);
LEVELS.forEach((l, i) => { if (l.id !== i + 1) fail(`level index ${i} has id ${l.id}`); });
for (const l of LEVELS) {
  const row = { id: l.id, w: l.world, par: l.par, lines: '-', concept: levelConcepts(l).join('+') || '-', a: 'FAIL', b: 'FAIL', c: 'FAIL', doors: 0, extra: '', straight: '' };
  rows.push(row);
  for (const lang of ['en', 'kk', 'ru']) if (!l.title?.[lang] || !l.hint?.[lang]) fail(`#${l.id}: missing ${lang} title/hint`);
  if (!passable(l, l.start[0], l.start[1])) fail(`#${l.id}: start not on grass`);
  if (typeof l.solution !== 'string' || !l.solution.trim()) { fail(`#${l.id}: no solution`); continue; }
  // (a) solution collects every banana
  const r = runHeadless(l, l.solution, null);
  row.lines = r.lines;
  maxActions = Math.max(maxActions, r.actions);
  if (!r.ok) fail(`#${l.id} (a): solution error ${r.error && r.error.key} line ${r.error && r.error.line}`);
  else if (r.bananasLeft !== 0) fail(`#${l.id} (a): solution leaves ${r.bananasLeft} bananas`);
  else if (r.lines > l.par) fail(`#${l.id} (a): solution has ${r.lines} lines > par ${l.par}`);
  else row.a = 'ok';
  const endOnBanana = r.end && l.bananas.some(b => b[0] === r.end.r && b[1] === r.end.c);
  if (!endOnBanana) fail(`#${l.id} (b): reference solution does not end on a banana tile`);
  // (b) every door candidate
  const info = doorInfo(l);
  row.doors = info.candidates.length; totalCands += info.candidates.length;
  const costs = new Set();
  let bOk = info.candidates.length > 0 && info.solutionOk;
  if (!info.candidates.length) fail(`#${l.id} (b): no door candidates`);
  for (const d of info.candidates) {
    costs.add(d.cost);
    const isBan = l.bananas.some(b => b[0] === d.r && b[1] === d.c);
    if (!passable(l, d.r, d.c) || isBan || (d.r === l.start[0] && d.c === l.start[1])) { bOk = false; fail(`#${l.id} (b): bad door tile ${d.r},${d.c}`); continue; }
    if (!shortestPath(l, { r: l.start[0], c: l.start[1], d: l.start[2] }, d)) { bOk = false; fail(`#${l.id} (b): door ${d.r},${d.c} unreachable from start`); continue; }
    const p = shortestPath(l, r.end, d);
    if (!p) { bOk = false; fail(`#${l.id} (b): door ${d.r},${d.c} unreachable from solution end`); continue; }
    if (p.length !== d.cost) { bOk = false; fail(`#${l.id} (b): door ${d.r},${d.c} cost ${d.cost} but shortest path ${p.length}`); }
    if (!info.fallback && (d.cost < 1 || d.cost > 2)) { bOk = false; fail(`#${l.id} (b): door cost ${d.cost} outside 1..2`); }
    const code = l.solution.replace(/\s+$/, '') + '\n' + p.join('\n');
    const rr = runHeadless(l, code, d);
    if (!rr.ok || !rr.finished) { bOk = false; fail(`#${l.id} (b): solution+path to door ${d.r},${d.c} does not finish (${rr.error ? rr.error.key : 'not at door'})`); continue; }
    if (rr.lines > l.par + d.cost) { bOk = false; fail(`#${l.id} (b): door ${d.r},${d.c}: ${rr.lines} lines > effective par ${l.par + d.cost}`); }
    // Door also must not finish a run while bananas remain
    const early = runHeadless(l, p.join('\n'), d);
    if (early.finished && l.bananas.length) { bOk = false; fail(`#${l.id} (b): finished without bananas`); }
  }
  row.b = bOk ? 'ok' : 'FAIL';
  row.extra = [...costs].sort().join('/') + (info.fallback ? ' (fallback)' : '');
  // (c) concept used by the reference solution
  if (r.prog) {
    const miss = missingConcepts(r.prog, l);
    if (miss.length) fail(`#${l.id} (c): reference solution misses concept ${miss.join(',')}`);
    else row.c = 'ok';
  }
  const sl = minStraightLine(l);
  row.straight = sl === Infinity ? '>40' : String(sl);
  if (NEW_LEVELS.includes(l.id) && levelConcepts(l).some(c => c !== 'jump') && sl <= l.par) fail(`#${l.id}: new level solvable loop-free in ${sl} <= par ${l.par} lines`);
}

// (d) uniqueness
const sigs = new Map();
for (const l of LEVELS) {
  const k = JSON.stringify([l.grid, l.start, [...l.bananas].map(b => b.join(',')).sort()]);
  if (sigs.has(k)) fail(`(d): level ${l.id} duplicates level ${sigs.get(k)}`); else sigs.set(k, l.id);
}
const titleSet = new Map();
for (const l of LEVELS) { if (titleSet.has(l.title.en)) fail(`title "${l.title.en}" used by ${titleSet.get(l.title.en)} and ${l.id}`); titleSet.set(l.title.en, l.id); }

// (e) runaway programs stop fast with the budget message
const hangs = [
  'repeat(1000000000) { }',
  'repeat(1000000000) {\n  repeat(1000000000) {\n  }\n}',
  'while (true) { }',
  'while (!atGoal()) {\n  turnRight()\n}',
  'repeat(1000000000) {\n  turnRight()\n}',
  'def f() {\n  f()\n}\nf()',
  'while (true) {\n  if (obstacleAhead()) {\n    turnRight()\n  } else {\n    step(1)\n  }\n}'
];
const hangRows = [];
for (const code of hangs) {
  for (const id of [1, 46, 81]) {
    const t0 = Date.now();
    const r = runHeadless(LEVELS[id - 1], code, null);
    const ms = Date.now() - t0;
    const key = r.error ? r.error.key : (r.ok ? 'ended' : '?');
    const ok = (key === 'budget' || key === 'deep' || key === 'obstacle') && ms < 1000;
    if (!ok) fail(`(e): ${JSON.stringify(code)} on #${id} -> ${key} in ${ms} ms`);
    if (id === 1) hangRows.push({ code: code.replace(/\n\s*/g, ' '), result: key, ms });
  }
}
// UI path: the real runProgram with a huge empty loop must end with the budget text and not freeze.
async function uiRun(levelId, code) {
  G(`loadLevel(${levelId - 1}, false, false)`);
  E('codeInput').value = code;
  const t0 = Date.now();
  await G('runProgram()');
  return { ms: Date.now() - t0, status: E('statusMsg').textContent };
}
{
  const r = await uiRun(1, 'repeat(1000000000) { }');
  const budgetText = G('UI.en.errBudget');
  if (!r.status.includes(budgetText) || r.ms > 3000) fail(`(e) UI: empty huge loop -> "${r.status}" in ${r.ms} ms`);
  hangRows.push({ code: 'UI runProgram: repeat(1000000000) { }', result: r.status, ms: r.ms });
}

// (f) syntax errors with line numbers
const syntax = [
  ['repeat(3) {\n  step(1)\n', 'unclosedBrace', 1],
  ['step(1)\n}\nstep(2)', 'extraBrace', 2],
  ['step(1)\nrepeat(2) {\n  step(1\n}', 'unclosedParen', 3],
  ['step(1)\nturnRight()\nfly()', 'unknownCmd', 3],
  ['step(1)\nwhile (bananaNear()) {\n  step(1)\n}', 'unknownCond', 2],
  ['step(1)\nturnRight\n', 'needParens', 2],
  ['repeat() {\n step(1)\n}', 'needNumber', 1],
  ['step(1)\n\nelse {\n step(1)\n}', 'elseNoIf', 3],
];
const synRows = [];
for (const [code, key, line] of syntax) {
  let got = null;
  try { parseProgram(code); } catch (e) { got = e; }
  const ok = got && got.key === key && got.line === line;
  if (!ok) fail(`(f): ${JSON.stringify(code)} expected ${key}@${line}, got ${got ? got.key + '@' + got.line : 'no error'}`);
  synRows.push({ code: code.replace(/\n/g, '⏎'), expected: `${key}@${line}`, got: got ? `${got.key}@${got.line}` : 'none' });
}
// UI shows a localized message that names the line
{
  const r = await uiRun(1, 'step(1)\n}\nstep(2)');
  if (!/Line 2/.test(r.status)) fail(`(f) UI: extra } message lacks line number: "${r.status}"`);
}

// ---------- extra UI smoke tests ----------
// Full win through the real UI on a few levels, with the door picked by the game.
for (const id of [1, 11, 46, 61, 81, 100]) {
  const l = LEVELS[id - 1];
  G(`loadLevel(${id - 1}, false, false)`);
  const door = G('currentDoor');
  const info = doorInfo(l);
  const p = shortestPath(l, info.end, door);
  E('winModal').classList.remove('open');
  E('codeInput').value = l.solution + '\n' + p.join('\n');
  await G('runProgram()');
  const stars = G(`progress.stars[${id}]`);
  if (!E('winModal').classList.contains('open') || stars !== 3) fail(`UI win #${id}: modal=${E('winModal').classList.contains('open')} stars=${stars} status="${E('statusMsg').textContent}"`);
  const label = E('parLabel').textContent;
  if (!label.includes(String(l.par + door.cost))) fail(`UI #${id}: par label "${label}" lacks effective par ${l.par + door.cost}`);
  // Reset keeps the door
  G(`loadLevel(${id - 1}, true, false, true)`);
  const d2 = G('currentDoor');
  if (d2.r !== door.r || d2.c !== door.c) fail(`UI #${id}: Reset moved the door`);
}
await new Promise(r => setTimeout(r, 30));
if (!E('endModal').classList.contains('open')) fail('UI: ending screen did not open after level 100');
// Program ends with bananas collected but not on the door -> "walk to the door"
{
  G('loadLevel(0, false, false)');
  E('codeInput').value = LEVELS[0].solution;
  await G('runProgram()');
  if (E('statusMsg').textContent !== G('UI.en.goToDoor')) fail(`UI: expected walk-to-door message, got "${E('statusMsg').textContent}"`);
}
// Concept cap: a loop-free win in world 2 gives at most 2 stars
{
  const l = LEVELS[10];
  const prog = parseProgram('step(3)\nturnRight()\nstep(3)\nturnRight()\nstep(3)');
  const miss = missingConcepts(prog, l);
  const stars = G('computeStars')(5, l.par + 1, miss);
  if (!(miss.includes('repeat') && stars === 2)) fail(`concept cap: missing=${miss} stars=${stars}`);
}
// Russian plurals
{
  const ru = G('UI.ru');
  const want = { 1: 'Рекорд: 1 строка', 2: 'Рекорд: 2 строки', 4: 'Рекорд: 4 строки', 5: 'Рекорд: 5 строк', 11: 'Рекорд: 11 строк', 21: 'Рекорд: 21 строка', 22: 'Рекорд: 22 строки' };
  for (const [n, s] of Object.entries(want)) if (ru.par(Number(n)) !== s) fail(`ru plural ${n}: "${ru.par(Number(n))}"`);
}
// Editor: chips insert at the cursor with indentation
{
  const ins = G('insertSnippet');
  let r = ins('repeat(3) {\n  \n}', 14, 14, 'step(1)');
  if (r.value !== 'repeat(3) {\n  step(1)\n}') fail(`insertSnippet into block: ${JSON.stringify(r.value)}`);
  r = ins('step(1)\nstep(2)', 3, 3, 'turnRight()');
  if (r.value !== 'step(1)\nturnRight()\nstep(2)') fail(`insertSnippet after line: ${JSON.stringify(r.value)}`);
  r = ins('', 0, 0, 'repeat(3) {\n  ‸\n}');
  if (r.value !== 'repeat(3) {\n  \n}' || r.caret !== 14) fail(`block template caret: ${JSON.stringify(r)}`);
  const el = G('insertElse')('if (waterAhead()) {\n  jump()\n}', 30);
  if (el.value !== 'if (waterAhead()) {\n  jump()\n} else {\n  \n}') fail(`insertElse: ${JSON.stringify(el.value)}`);
  const bs = G('smartBackspace')('step(1)\nturnRight()', 19, 19);
  if (bs.value !== 'step(1)\n') fail(`smartBackspace: ${JSON.stringify(bs.value)}`);
}
// Corrupted storage must not crash startup
{
  const c2 = makeContext();
  c2.storage.set('jc100_settings', '{not json');
  c2.storage.set('jc100_progress', 'null');
  c2.ctx.navigator = { language: 'ru-RU', languages: ['ru-RU'] };
  try {
    vm.runInContext(scripts[0], c2.ctx);
    if (vm.runInContext('settings.lang', c2.ctx) !== 'ru') fail('navigator.language ru not used as default');
    if (c2.ctx.document.documentElement.lang !== 'ru') fail('<html lang> not updated');
  } catch (e) { fail('startup with corrupted storage crashed: ' + e.message); }
  const c3 = makeContext();
  c3.ctx.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  try { vm.runInContext(scripts[0], c3.ctx); } catch (e) { fail('startup with throwing storage crashed: ' + e.message); }
}

// ---------- report ----------
const pad = (s, n) => String(s).padEnd(n);
console.log(`Jungle Coder verify — ${htmlPath}\n`);
console.log(pad('id', 4) + pad('w', 3) + pad('par', 4) + pad('sol', 4) + pad('concept', 16) + pad('(a)', 5) + pad('(b)', 5) + pad('(c)', 5) + pad('doors', 6) + pad('door+', 14) + 'loop-free');
for (const r of rows) console.log(pad(r.id, 4) + pad(r.w, 3) + pad(r.par, 4) + pad(r.lines, 4) + pad(r.concept, 16) + pad(r.a, 5) + pad(r.b, 5) + pad(r.c, 5) + pad(r.doors, 6) + pad(r.extra, 14) + r.straight + (NEW_LEVELS.includes(r.id) ? '  *new' : ''));
console.log(`\nDoor candidates checked: ${totalCands}; max actions used by a reference solution: ${maxActions}`);
console.log('\n(e) runaway programs (level 1):');
for (const h of hangRows) console.log(`  ${pad(h.code, 62)} -> ${h.result} (${h.ms} ms)`);
console.log('\n(f) syntax errors:');
for (const s of synRows) console.log(`  ${pad(s.code, 44)} expected ${pad(s.expected, 18)} got ${s.got}`);
console.log(`\n(d) distinct level layouts: ${sigs.size} / ${LEVELS.length}`);
if (failures.length) {
  console.log(`\nFAILED: ${failures.length} problem(s)`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log('\nALL CHECKS PASSED');
