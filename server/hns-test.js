'use strict';
// Hide & Seek keeps the single-player rules: 1 seeker, 10 hiders, a blind hide, and personal vision.
const assert = require('assert');
const { createWorld } = require('./world');

function steps(w, n){
  for(let i = 0; i < n; i++) w.step(1 / 60);
}
function aim(w){
  w.input('sk', { aim: w.aimAt('sk', 'hd'), aimHold: false, fire: false });
  w.input('hd', { aim: w.aimAt('hd', 'sk'), aimHold: false, fire: false });
}

const w = createWorld();
const info = w.begin({
  map: 'woods',
  mode: 'hns',
  humans: [
    { id: 'sk', name: 'Ada', cls: 'sniper', gun: 'sniper', team: 1 },
    { id: 'hd', name: 'Bea', cls: 'assault', gun: 'rifle', team: 2 },
  ],
});
assert.strictEqual(info.mode, 'hns');
assert.strictEqual(info.humans.find(h => h.id === 'sk').team, 1);
assert.strictEqual(info.humans.find(h => h.id === 'hd').team, 2);
const rules = w.hns();
assert.strictEqual(rules.counts[1], 1, 'one seeker');
assert.strictEqual(rules.counts[2], 10, 'ten hiders');
assert.ok(rules.hidePhase > 14, '15 seconds to hide');
assert.strictEqual(rules.seekerFrozen, true, 'the seeker is frozen while hiders hide');
assert.strictEqual(rules.seekerLives, 10);

const seeker = w.loadout('sk');
const hider = w.loadout('hd');
assert.strictEqual(seeker.lives, 10);
assert.strictEqual(seeker.mag, 10);
assert.strictEqual(seeker.ammo, 10);
assert.strictEqual(seeker.hp, 1);
assert.strictEqual(seeker.regen, 1);
assert.strictEqual(seeker.vanish, true);
assert.strictEqual(seeker.coneMul, 1.4);
assert.strictEqual(seeker.fireDelay, 0.2, 'seeker fire rate stays the default 0.2s');
assert.strictEqual(hider.lives, 1);
assert.strictEqual(hider.mag, 1);
assert.strictEqual(hider.ammo, 1);
assert.strictEqual(hider.hp, 1);
assert.strictEqual(hider.maxHp, 1);
assert.strictEqual(hider.regen, 0);
assert.strictEqual(hider.coneMul, 1);
assert.strictEqual(hider.fireDelay, 1, 'hider fire rate stays 1s');
assert.notStrictEqual(hider.fireDelay, 0.17, 'the lobby rifle kit does not replace the hider');

const spot = w.summary().find(e => e.netId === 'sk');
steps(w, 5 * 60);
const held = w.summary().find(e => e.netId === 'sk');
assert.strictEqual(w.hns().seekerFrozen, true);
assert.ok(Math.hypot(held.x - spot.x, held.y - spot.y) < 160, 'seeker stays put during the hide');
assert.ok(w.summary().some(e => e.team === 2 && !e.human && e.moved), 'hider bots move during the hide');
assert.ok(w.hns().hidePhase > 0);
const blind = w.snapshot('sk');
const bea = w.summary().find(e => e.netId === 'hd');
assert.ok(!blind.ents.some(e => e.id === bea.id), 'a hidden hider is not in the seeker snapshot');
assert.ok(!JSON.stringify(blind.ents).includes('"name":"Bea"'), 'the hider is not named in the seeker list');
const leaked = blind.ents.some(e => Math.abs(e.x - bea.x) < 0.2 && Math.abs(e.y - bea.y) < 0.2);
assert.strictEqual(leaked, false, 'the hider position is not sent while the seeker is blind');
assert.ok(blind.hns && blind.hns.hidePhase > 0);
assert.ok(blind.hns.seekerLives <= 10 && blind.hns.seekerLives >= 1);
assert.strictEqual(blind.hns.hidersLeft, 10, 'hiders are not eliminated during the blind hide');
assert.strictEqual(blind.you.lives, blind.hns.seekerLives);
assert.strictEqual(blind.you.mag, 10);

steps(w, 12 * 60);
assert.ok(w.hns().hidePhase <= 0, 'the hide ends');
assert.strictEqual(w.hns().seekerFrozen, false);
steps(w, 2 * 60);

assert.ok(w.separate(), 'found a wall between the players');
aim(w);
steps(w, 3);
assert.ok(w.dist('sk', 'hd') > 80);
assert.strictEqual(w.sees('sk', 'hd'), false, 'a wall hides the hider from the seeker');
assert.strictEqual(w.sees('hd', 'sk'), false, 'a wall hides the seeker from the hider');
const walled = w.snapshot('sk');
assert.ok(!walled.ents.some(e => e.name === 'Bea'));

let shown = false;
for(let n = 0; n < 40 && !shown; n++){
  w.clearSmoke();
  if(!w.meet()) continue;
  aim(w);
  steps(w, 3);
  const d = w.dist('sk', 'hd');
  if(d > 80 && d < 400 && w.sees('sk', 'hd') && w.sees('hd', 'sk')) shown = true;
}
assert.ok(shown, 'line of sight puts each player in the other snapshot');

w.smokeBetween('sk', 'hd');
w.smokeBetween('hd', 'sk');
aim(w);
steps(w, 2);
assert.ok(w.dist('sk', 'hd') > 80);
assert.strictEqual(w.sees('sk', 'hd'), false, 'smoke hides a hider past 2 tiles');
assert.strictEqual(w.sees('hd', 'sk'), false, 'smoke hides the seeker past 2 tiles');
w.clearSmoke();

assert.ok(w.meetClose(), 'found a pair inside 2 tiles');
aim(w);
w.smokeBetween('sk', 'hd');
w.smokeBetween('hd', 'sk');
steps(w, 2);
assert.ok(w.dist('sk', 'hd') <= 80);
assert.strictEqual(w.sees('sk', 'hd'), true, 'smoke does not hide a hider within 2 tiles');
assert.strictEqual(w.sees('hd', 'sk'), true, 'smoke does not hide the seeker within 2 tiles');

const pals = createWorld();
pals.begin({
  map: 'woods',
  mode: 'hns',
  humans: [
    { id: 'a', name: 'Ann', cls: 'assault', gun: 'rifle', team: 2 },
    { id: 'b', name: 'Bo', cls: 'assault', gun: 'rifle', team: 2 },
  ],
});
assert.strictEqual(pals.hns().counts[1], 1);
assert.strictEqual(pals.hns().counts[2], 10);
assert.ok(pals.separate(), 'hiders stand on opposite sides of a wall');
assert.strictEqual(pals.sees('a', 'b'), true, 'hiders still receive each other through a wall');
assert.strictEqual(pals.sees('b', 'a'), true);
const annView = pals.snapshot('a');
assert.ok(annView.ents.some(e => e.name === 'Bo'), 'a hider teammate is sent through a wall');
const bo = pals.summary().find(e => e.netId === 'b');
assert.ok(annView.ents.some(e => e.id === bo.id && e.x != null && e.y != null));

console.log('hns-test ok', JSON.stringify({
  hideLeft: rules.hidePhase,
  seeker: { lives: seeker.lives, cone: seeker.coneMul, delay: seeker.fireDelay },
  hider: { mag: hider.mag, delay: hider.fireDelay },
}));

const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const PORT = 8822;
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
    a.send({ t: 'host', name: 'Ada', cls: 'sniper', gun: 'sniper', map: 'woods' });
    const host = await a.take(m => m.t === 'lobby');
    a.send({ t: 'mode', mode: 'hns' });
    const picked = await a.take(m => m.t === 'lobby' && m.mode === 'hns');
    assert.strictEqual(picked.you.ready, false);
    b.send({ t: 'join', code: host.code, name: 'Bea', cls: 'assault', gun: 'rifle' });
    const joined = await b.take(m => m.t === 'lobby' && m.mode === 'hns' && m.players.length === 2);
    assert.strictEqual(joined.you.team, 2, 'the guest lands on the hider team');
    c.send({ t: 'join', code: host.code, name: 'Cam', cls: 'assault', gun: 'rifle' });
    await c.take(m => m.t === 'lobby' && m.players.length === 3);
    c.send({ t: 'team', team: 1 });
    const full = await c.take(m => m.t === 'err');
    assert.match(full.error, /full/);
    a.send({ t: 'mode', mode: 'arena' });
    const arena = await a.take(m => m.t === 'lobby' && m.mode === 'arena');
    assert.ok(arena.players.every(p => p.ready === false));
    a.send({ t: 'mode', mode: 'hns' });
    await a.take(m => m.t === 'lobby' && m.mode === 'hns');
    a.send({ t: 'ready', ready: true, cls: 'sniper', gun: 'sniper' });
    b.send({ t: 'ready', ready: true });
    await c.take(m => m.t === 'lobby');
    c.send({ t: 'ready', ready: true });
    const ready = await a.take(m => m.t === 'lobby' && m.you.canStart);
    assert.strictEqual(ready.mode, 'hns');
    b.send({ t: 'start' });
    const guest = await b.take(m => m.t === 'err');
    assert.match(guest.error, /host/);
    a.send({ t: 'start', map: 'woods' });
    const started = await a.take(m => m.t === 'start');
    assert.strictEqual(started.mode, 'hns');
    const snapA = await a.take(m => m.t === 'snap' && m.mode === 'hns');
    const snapB = await b.take(m => m.t === 'snap' && m.mode === 'hns');
    assert.strictEqual(snapA.you.team, 1);
    assert.strictEqual(snapA.you.lives, 10);
    assert.strictEqual(snapA.you.mag, 10);
    assert.strictEqual(snapB.you.team, 2);
    assert.strictEqual(snapB.you.mag, 1);
    assert.strictEqual(snapB.you.lives, 1);
    assert.ok(snapA.hns.hidePhase > 0);
    assert.ok(!snapA.ents.some(e => e.name === 'Bea'), 'lobby start does not reveal the hider during the hide');
    console.log('hns-lobby ok', host.code);
    a.close(); b.close(); c.close();
  } catch(e){
    console.error(log.slice(-800));
    throw e;
  } finally {
    server.kill('SIGTERM');
    await wait(150);
  }
})().catch(e => { console.error(e); process.exit(1); });
