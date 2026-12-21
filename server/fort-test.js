'use strict';
// Defend the Fort keeps the single-player rules: 3 defenders, toy-bot waves, fort vision, and the 2-tile smoke rule.
const assert = require('assert');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const { createWorld } = require('./world');

function steps(w, n){
  for(let i = 0; i < n; i++) w.step(1 / 60);
}
function humans(){
  return [
    { id: 'ada', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 },
    { id: 'bea', name: 'Bea', cls: 'sniper', gun: 'sniper', team: 2 },
  ];
}

const boot = createWorld();
const info = boot.begin({ map: 'woods', mode: 'fort', humans: humans() });
const c = boot.consts();
assert.strictEqual(c.smokeSee, 80, 'smoke visibility stays 2 tiles (80px)');
assert.strictEqual(c.rifle, 0.17);
assert.ok(!c.classes.includes('tinker'), 'Tinker stays removed');
assert.strictEqual(info.mode, 'fort');
assert.strictEqual(info.map, 'fort_playroom');
assert.strictEqual(info.humans.length, 2);
assert.ok(info.humans.every(h => h.team === 1), 'both players defend');
const rules = boot.fort();
assert.strictEqual(rules.hp, 20);
assert.strictEqual(rules.maxHp, 20);
assert.strictEqual(rules.wave, 1);
assert.strictEqual(rules.defenders, 3);
assert.strictEqual(rules.counts[1], 3, 'three defenders');
assert.strictEqual(rules.counts[2], 5, 'wave 1 is five toy bots');
assert.strictEqual(rules.humans.find(h => h.id === 'ada').gun, 'rifle');
assert.strictEqual(rules.humans.find(h => h.id === 'bea').gun, 'sniper');
const ally = boot.summary().find(e => !e.human && e.team === 1);
assert.ok(ally, 'a bot fills the empty defender slot');
steps(boot, 180);
assert.ok(boot.summary().some(e => !e.human && e.moved), 'fort bots move');

const smoke = createWorld();
smoke.begin({ map: 'mansion', mode: 'fort', humans: humans() });
const smoked = smoke.fortSmoke();
assert.strictEqual(smoked.far, false, 'smoke hides an enemy farther than 2 tiles');
assert.strictEqual(smoked.near, true, 'smoke does not hide an enemy within 2 tiles');

const vision = createWorld();
vision.begin({ map: 'woods', mode: 'fort', humans: humans() });
assert.ok(vision.plantFort(), 'placed an enemy outside vision');
steps(vision, 8);
const hidden = vision.snapshot('ada');
assert.strictEqual(hidden.mode, 'fort');
assert.strictEqual(hidden.map, 'fort_playroom');
assert.ok(hidden.fort && hidden.fort.hp === 20 && hidden.fort.wave === 1);
assert.ok(hidden.fort.enemies >= 1, 'the wave still has an enemy');
assert.ok(!hidden.ents.some(e => e.enemyType || e.name === 'Raider'), 'the hidden enemy is not in the snapshot');
assert.ok(!JSON.stringify(hidden.ents).includes('Raider'));
assert.ok(!JSON.stringify(hidden.fort).includes('Raider'));
assert.ok(hidden.ents.some(e => e.name === 'Bea' && e.x != null), 'a teammate is sent');
assert.ok(hidden.you && hidden.you.name === 'Ada' && hidden.you.team === 1);
const bea = vision.snapshot('bea');
assert.ok(bea.ents.some(e => e.name === 'Ada'));
assert.ok(!bea.ents.some(e => e.name === 'Raider' || e.enemyType));
assert.ok(vision.revealFort(), 'moved the enemy into view');
steps(vision, 4);
const shown = vision.snapshot('ada');
const foe = shown.ents.find(e => e.name === 'Raider');
assert.ok(foe && foe.enemyType && foe.x != null && foe.y != null, 'a seen enemy is sent with a position');

const kit = createWorld();
kit.begin({ map: 'woods', mode: 'fort', humans: [{ id: 'ada', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 }] });
assert.strictEqual(kit.loadout('ada').mag, 10);
assert.ok(kit.ko('ada'), 'the defender can be tagged out');
kit.input('ada', { cls: 'sniper', gun: 'sniper' });
steps(kit, 200);
const back = kit.summary().find(e => e.netId === 'ada');
assert.strictEqual(back.dead, false, 'respawned after the wait');
assert.strictEqual(back.cls, 'sniper', 'the kit picked while waiting is the one you respawn with');
assert.strictEqual(kit.loadout('ada').mag, 5);

const fall = createWorld();
fall.begin({ map: 'woods', mode: 'fort', humans: [{ id: 'ada', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 }] });
for(let i = 0; i < 20; i++) fall.hurtFort(1);
assert.ok(fall.over());
const end = fall.snapshot('ada');
assert.strictEqual(end.result.title, 'FORT FALLEN');
assert.ok(end.result.sub.includes('Wave'));
assert.strictEqual(end.fort.hp, 0);

const PORT = 8844;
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
    b.send({ t: 'join', code: host.code, name: 'Bea', cls: 'sniper', gun: 'sniper' });
    await b.take(m => m.t === 'lobby' && m.players.length === 2);
    a.send({ t: 'mode', mode: 'fort' });
    const blocked = await a.take(m => m.t === 'err');
    assert.match(blocked.error, /team/);
    b.send({ t: 'team', team: 1 });
    await b.take(m => m.t === 'lobby' && m.you.team === 1);
    a.send({ t: 'mode', mode: 'fort' });
    const picked = await a.take(m => m.t === 'lobby' && m.mode === 'fort');
    assert.strictEqual(picked.you.ready, false);
    b.send({ t: 'team', team: 2 });
    const waves = await b.take(m => m.t === 'err');
    assert.match(waves.error, /toy bots/);
    c.send({ t: 'join', code: host.code, name: 'Cam', cls: 'heavy', gun: 'minigun' });
    const third = await c.take(m => m.t === 'lobby' && m.players.length === 3 && m.mode === 'fort');
    assert.ok(third.players.every(p => p.team === 1));
    const d = await client(PORT);
    d.send({ t: 'join', code: host.code, name: 'Dee', cls: 'assault', gun: 'rifle' });
    const full = await d.take(m => m.t === 'err');
    assert.match(full.error, /full/);
    a.send({ t: 'mode', mode: 'arena' });
    const arena = await a.take(m => m.t === 'lobby' && m.mode === 'arena');
    assert.ok(arena.players.every(p => p.ready === false));
    a.send({ t: 'mode', mode: 'fort' });
    await a.take(m => m.t === 'lobby' && m.mode === 'fort');
    a.send({ t: 'ready', ready: true, cls: 'assault', gun: 'rifle' });
    b.send({ t: 'ready', ready: true });
    c.send({ t: 'ready', ready: true });
    const ready = await a.take(m => m.t === 'lobby' && m.you.canStart);
    assert.strictEqual(ready.mode, 'fort');
    b.send({ t: 'start' });
    const guest = await b.take(m => m.t === 'err');
    assert.match(guest.error, /host/);
    a.send({ t: 'start', map: 'docks' });
    const started = await a.take(m => m.t === 'start');
    assert.strictEqual(started.mode, 'fort');
    assert.strictEqual(started.map, 'fort_playroom');
    const snapA = await a.take(m => m.t === 'snap' && m.mode === 'fort');
    const snapB = await b.take(m => m.t === 'snap' && m.mode === 'fort');
    assert.strictEqual(snapA.you.team, 1);
    assert.strictEqual(snapB.you.team, 1);
    assert.strictEqual(snapA.fort.hp, 20);
    assert.strictEqual(snapA.fort.maxHp, 20);
    assert.strictEqual(snapA.fort.wave, 1);
    assert.ok(snapA.fort.roster.length === 3);
    assert.ok(snapA.you.name === 'Ada');
    console.log('fort-test ok', JSON.stringify({ wave: rules.counts[2], code: host.code }));
    a.close(); b.close(); c.close(); d.close();
  } catch(e){
    console.error(log.slice(-600));
    throw e;
  } finally {
    server.kill('SIGTERM');
  }
})().catch(e => { console.error(e); process.exit(1); });
