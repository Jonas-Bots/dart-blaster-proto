'use strict';
// Juggernaut keeps the single-player rules: 10 hunters, one juggernaut, and personal team vision.
const assert = require('assert');
const { createWorld } = require('./world');

function steps(w, n){
  for(let i = 0; i < n; i++) w.step(1 / 60);
}
function aim(w, fireJugg, fireHunter){
  w.input('ju', { aim: w.aimAt('ju', 'hu'), aimHold: true, fire: !!fireJugg });
  w.input('hu', { aim: w.aimAt('hu', 'ju'), aimHold: true, fire: !!fireHunter });
}
function pointOf(w, id){
  return w.jugg().points.find(p => p.id === id);
}

const w = createWorld();
const info = w.begin({
  map: 'woods',
  mode: 'jugg',
  humans: [
    { id: 'hu', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 },
    { id: 'ju', name: 'Bea', cls: 'assault', gun: 'rifle', team: 2 },
  ],
});
assert.strictEqual(info.mode, 'jugg');
assert.strictEqual(info.humans.find(h => h.id === 'hu').team, 1);
assert.strictEqual(info.humans.find(h => h.id === 'ju').team, 2);
const rules = w.jugg();
assert.strictEqual(rules.goal, 15);
assert.strictEqual(rules.limit, 240);
assert.strictEqual(rules.counts[1], 10, 'ten hunters');
assert.strictEqual(rules.counts[2], 1, 'one juggernaut');
assert.strictEqual(rules.living, 1);
assert.strictEqual(rules.id, 'ju');
assert.strictEqual(rules.name, 'Bea');
assert.strictEqual(rules.hp, 10);
assert.strictEqual(rules.maxHp, 10);
assert.strictEqual(rules.mag, 20, 'rifle magazine doubled');
assert.strictEqual(rules.regen, 3);
assert.strictEqual(rules.fireDelay, 0.17, 'rifle delay stays 0.17s; the juggernaut multiplier is separate');

const hunter = w.loadout('hu');
const jugg = w.loadout('ju');
assert.strictEqual(hunter.jugg, false);
assert.strictEqual(hunter.team, 1);
assert.strictEqual(hunter.hp, 3);
assert.strictEqual(hunter.maxHp, 3);
assert.strictEqual(hunter.mag, 10);
assert.strictEqual(hunter.regen, 0);
assert.strictEqual(hunter.fireDelay, 0.17);
assert.strictEqual(jugg.jugg, true);
assert.strictEqual(jugg.team, 2);
assert.strictEqual(jugg.jpts, 0);

w.parkBots();
assert.ok(w.separate(), 'found a wall between the players');
aim(w, false, false);
steps(w, 3);
assert.ok(w.dist('hu', 'ju') > 80);
assert.strictEqual(w.sees('hu', 'ju'), false, 'a wall hides the juggernaut from the hunter');
assert.strictEqual(w.sees('ju', 'hu'), false, 'a wall hides the hunter from the juggernaut');
const walled = w.snapshot('hu');
assert.ok(!walled.ents.some(e => e.name === 'Bea'), 'the juggernaut is not in the hunter snapshot');
assert.ok(!JSON.stringify(walled.ents).includes('"name":"Bea"'));
assert.strictEqual(walled.jugg.name, 'Bea');
assert.ok(walled.jugg.board.some(r => r.name === 'Bea' && r.jugg && r.x == null && r.y == null));
const juggWall = w.snapshot('ju');
assert.ok(!juggWall.ents.some(e => e.name === 'Ada'));
assert.strictEqual(juggWall.you.jugg, true);
assert.strictEqual(juggWall.you.maxHp, 10);
assert.strictEqual(juggWall.you.mag, 20);

let shown = false;
for(let n = 0; n < 40 && !shown; n++){
  w.clearSmoke();
  if(!w.meet()) continue;
  aim(w, false, false);
  steps(w, 3);
  const d = w.dist('hu', 'ju');
  if(d > 80 && d < 480 && w.sees('hu', 'ju') && w.sees('ju', 'hu')) shown = true;
}
assert.ok(shown, 'line of sight puts each player in the other snapshot');
const seen = w.snapshot('hu');
assert.ok(seen.ents.some(e => e.name === 'Bea' && e.jugg));

w.smokeBetween('hu', 'ju');
w.smokeBetween('ju', 'hu');
aim(w, false, false);
steps(w, 2);
assert.ok(w.dist('hu', 'ju') > 80);
assert.strictEqual(w.sees('hu', 'ju'), false, 'smoke hides the juggernaut past 2 tiles');
assert.strictEqual(w.sees('ju', 'hu'), false, 'smoke hides the hunter past 2 tiles');
w.clearSmoke();

assert.ok(w.meetClose(), 'found a pair inside 2 tiles');
aim(w, false, false);
w.smokeBetween('hu', 'ju');
w.smokeBetween('ju', 'hu');
steps(w, 2);
assert.ok(w.dist('hu', 'ju') <= 80);
assert.strictEqual(w.sees('hu', 'ju'), true, 'smoke does not hide the juggernaut within 2 tiles');
assert.strictEqual(w.sees('ju', 'hu'), true, 'smoke does not hide the hunter within 2 tiles');
w.clearSmoke();

steps(w, 80);
const before = w.dartInfo().length;
for(let i = 0; i < 7; i++){ aim(w, true, false); w.step(1 / 60); }
const spawned = w.dartInfo().length - before;
assert.strictEqual(spawned, 4, 'two juggernaut volleys in 7 frames, two darts each (double fire rate and double darts)');
assert.ok(w.dartInfo().some(d => d.free), 'the extra dart is the one that vanishes');
assert.ok(w.dartInfo().some(d => !d.free));
assert.strictEqual(w.loadout('ju').fireDelay, 0.17);
assert.ok(w.loadout('ju').ammo <= 18 && w.loadout('ju').ammo >= 16, 'two shots spent, regen has not refilled a magazine');

let tagged = false;
for(let i = 0; i < 240 && !tagged; i++){
  aim(w, true, false);
  w.step(1 / 60);
  if(pointOf(w, 'ju').jpts >= 1) tagged = true;
}
assert.ok(tagged, 'the juggernaut scores a point for tagging a hunter');
assert.strictEqual(pointOf(w, 'ju').jugg, true, 'tagging a hunter does not pass the juggernaut');
const scored = w.snapshot('ju');
assert.ok(scored.you.jpts >= 1);
assert.ok(scored.jugg.board.some(r => r.you && r.jpts >= 1));

const swap = createWorld();
swap.begin({
  map: 'woods',
  mode: 'jugg',
  humans: [
    { id: 'hu', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 },
    { id: 'ju', name: 'Bea', cls: 'sniper', gun: 'sniper', team: 2 },
  ],
});
assert.strictEqual(swap.jugg().mag, 10, 'sniper magazine 5 doubled, fire delay stays 1.6s');
assert.strictEqual(swap.jugg().fireDelay, 1.6);
assert.strictEqual(swap.loadout('ju').coneMul, 1.5);
swap.parkBots();
assert.ok(swap.meetClose(), 'stand on top of each other so the tag lands');
aim(swap, false, false);
steps(swap, 80);
let took = false;
for(let n = 0; n < 14 && !took; n++){
  swap.input('hu', { aim: swap.aimAt('hu', 'ju'), aimHold: true, fire: true });
  swap.input('ju', { aim: swap.aimAt('ju', 'hu'), aimHold: true, fire: false });
  swap.step(1 / 60);
  for(let i = 0; i < 14; i++){
    swap.input('hu', { aim: swap.aimAt('hu', 'ju'), aimHold: true, fire: false });
    swap.input('ju', { aim: swap.aimAt('ju', 'hu'), aimHold: true, fire: false });
    swap.step(1 / 60);
  }
  if(swap.jugg().id === 'hu') took = true;
}
assert.ok(took, 'tagging the juggernaut makes the hunter the juggernaut');
const now = swap.loadout('hu');
const was = swap.loadout('ju');
assert.strictEqual(now.jugg, true);
assert.strictEqual(now.team, 2);
assert.strictEqual(now.maxHp, 10);
assert.strictEqual(now.hp, 10);
assert.strictEqual(now.mag, 20);
assert.strictEqual(now.regen, 3);
assert.strictEqual(now.fireDelay, 0.17);
assert.strictEqual(now.jpts, 0, 'becoming the juggernaut does not award a point');
assert.strictEqual(was.jugg, false);
assert.strictEqual(was.team, 1);
assert.strictEqual(was.maxHp, 3);
assert.strictEqual(was.regen, 0);
assert.strictEqual(was.mag, 5, 'the sniper kit returns when the juggernaut is passed on');

const pals = createWorld();
pals.begin({
  map: 'woods',
  mode: 'jugg',
  humans: [
    { id: 'a', name: 'Ann', cls: 'assault', gun: 'rifle', team: 1 },
    { id: 'b', name: 'Bo', cls: 'assault', gun: 'rifle', team: 1 },
  ],
});
assert.strictEqual(pals.jugg().counts[1], 10);
assert.strictEqual(pals.jugg().counts[2], 1);
assert.strictEqual(pals.jugg().id, null, 'a bot starts as the juggernaut when nobody takes that side');
assert.ok(pals.separate(), 'hunters stand on opposite sides of a wall');
assert.strictEqual(pals.sees('a', 'b'), true, 'hunters still receive each other through a wall');
assert.strictEqual(pals.sees('b', 'a'), true);
const annView = pals.snapshot('a');
assert.ok(annView.ents.some(e => e.name === 'Bo'), 'a hunter teammate is sent through a wall');

console.log('jugg-test ok', JSON.stringify({
  hunters: rules.counts[1], juggs: rules.counts[2], mag: rules.mag, regen: rules.regen, delay: rules.fireDelay,
}));

const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const PORT = 8830;
function wait(ms){ return new Promise(r => setTimeout(r, ms)); }
function client(port){
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const q = [];
    ws.on('message', d => q.push(JSON.parse(d.toString())));
    ws.on('error', reject);
    ws.on('open', () => resolve({
      send(o){ ws.send(JSON.stringify(o)); },
      async take(pred, ms){
        const t = Date.now() + (ms || 8000);
        for(;;){
          const i = q.findIndex(pred);
          if(i >= 0) return q.splice(i, 1)[0];
          if(Date.now() > t) throw new Error('no message ' + JSON.stringify(q.slice(-3)));
          await wait(20);
        }
      },
      close(){ ws.close(); },
    }));
  });
}

(async () => {
  const server = spawn(process.execPath, ['index.js', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: __dirname, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', d => { log += d; });
  server.stderr.on('data', d => { log += d; });
  const t0 = Date.now();
  while(!log.includes('Dart Blaster') && Date.now() - t0 < 5000) await wait(30);
  try {
    const a = await client(PORT);
    const b = await client(PORT);
    const c = await client(PORT);
    a.send({ t: 'host', name: 'Ada', cls: 'assault', gun: 'rifle', map: 'woods' });
    const host = await a.take(m => m.t === 'lobby');
    a.send({ t: 'mode', mode: 'jugg' });
    const picked = await a.take(m => m.t === 'lobby' && m.mode === 'jugg');
    assert.strictEqual(picked.you.ready, false);
    assert.strictEqual(picked.you.team, 1);
    b.send({ t: 'join', code: host.code, name: 'Bea', cls: 'assault', gun: 'rifle' });
    const joined = await b.take(m => m.t === 'lobby' && m.mode === 'jugg' && m.players.length === 2);
    assert.strictEqual(joined.you.team, 2, 'the guest lands as the juggernaut');
    b.send({ t: 'team', team: 1 });
    const hunted = await b.take(m => m.t === 'lobby' && m.you.team === 1);
    assert.strictEqual(hunted.you.ready, false);
    b.send({ t: 'team', team: 2 });
    await b.take(m => m.t === 'lobby' && m.you.team === 2);
    a.send({ t: 'mode', mode: 'arena' });
    const arena = await a.take(m => m.t === 'lobby' && m.mode === 'arena');
    assert.ok(arena.players.every(p => p.ready === false));
    a.send({ t: 'mode', mode: 'extract' });
    await a.take(m => m.t === 'lobby' && m.mode === 'extract');
    a.send({ t: 'mode', mode: 'ctf' });
    await a.take(m => m.t === 'lobby' && m.mode === 'ctf');
    a.send({ t: 'mode', mode: 'hns' });
    await a.take(m => m.t === 'lobby' && m.mode === 'hns');
    a.send({ t: 'mode', mode: 'jugg' });
    await a.take(m => m.t === 'lobby' && m.mode === 'jugg');
    c.send({ t: 'join', code: host.code, name: 'Cam', cls: 'sniper', gun: 'sniper' });
    const third = await c.take(m => m.t === 'lobby' && m.players.length === 3 && m.you.name === 'Cam');
    assert.strictEqual(third.you.team, 1, 'the juggernaut side is full, so the next player hunts');
    c.send({ t: 'team', team: 2 });
    const full = await c.take(m => m.t === 'err');
    assert.match(full.error, /full/);
    a.send({ t: 'ready', ready: true });
    b.send({ t: 'ready', ready: true });
    c.send({ t: 'ready', ready: true });
    const ready = await a.take(m => m.t === 'lobby' && m.you.canStart);
    assert.strictEqual(ready.mode, 'jugg');
    b.send({ t: 'start' });
    const guest = await b.take(m => m.t === 'err');
    assert.match(guest.error, /host/);
    a.send({ t: 'start', map: 'woods' });
    const started = await a.take(m => m.t === 'start');
    assert.strictEqual(started.mode, 'jugg');
    const snapA = await a.take(m => m.t === 'snap' && m.mode === 'jugg');
    const snapB = await b.take(m => m.t === 'snap' && m.mode === 'jugg');
    assert.strictEqual(snapA.you.team, 1);
    assert.strictEqual(snapA.you.jugg, false);
    assert.strictEqual(snapA.you.maxHp, 3);
    assert.strictEqual(snapA.you.mag, 10);
    assert.strictEqual(snapB.you.team, 2);
    assert.strictEqual(snapB.you.jugg, true);
    assert.strictEqual(snapB.you.maxHp, 10);
    assert.strictEqual(snapB.you.hp, 10);
    assert.strictEqual(snapB.you.mag, 20);
    assert.strictEqual(snapB.you.jpts, 0);
    assert.strictEqual(snapA.jugg.goal, 15);
    assert.strictEqual(snapA.jugg.name, 'Bea');
    assert.strictEqual(snapA.limit, 240);
    assert.ok(snapA.jugg.board.filter(r => r.jugg).length === 1);
    console.log('jugg-lobby ok', host.code);
    a.close(); b.close(); c.close();
  } catch(e){
    console.error(log.slice(-800));
    throw e;
  } finally {
    server.kill('SIGTERM');
    await wait(150);
  }
})().catch(e => { console.error(e); process.exit(1); });
