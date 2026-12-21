'use strict';
// Headless checks: two humans, bots, vision hiding, smoke's 2-tile rule, a real tag, quick draw damage.
const assert = require('assert');
const { createWorld } = require('./world');

function world(){
  const w = createWorld();
  const info = w.begin({
    map: 'woods',
    humans: [
      { id: 'h1', name: 'Ada', cls: 'sniper', gun: 'sniper' },
      { id: 'h2', name: 'Bea', cls: 'assault', gun: 'rifle' },
    ],
  });
  assert.strictEqual(info.humans.length, 2);
  assert.strictEqual(info.humans[0].team, 1);
  assert.strictEqual(info.humans[1].team, 2);
  return w;
}
function steps(w, n, dt){
  for(let i = 0; i < n; i++) w.step(dt || 1 / 60);
}
function holdAim(w, fire){
  w.input('h1', { aim: w.aimAt('h1', 'h2'), aimHold: true, fire: !!fire });
  w.input('h2', { aim: w.aimAt('h2', 'h1'), aimHold: true, fire: false });
}

const c = createWorld().consts();
assert.strictEqual(c.smokeSee, 80, 'smoke visibility stays 2 tiles (80px)');
assert.strictEqual(c.rifle, 0.17);
assert.strictEqual(c.burst, 0.437);
assert.ok(!c.classes.includes('tinker'), 'Tinker stays removed');
assert.deepStrictEqual(Array.from(c.classes).sort(), ['assault', 'heavy', 'sniper', 'support']);

const w = world();
steps(w, 180);
const sum = w.summary();
assert.strictEqual(sum.length, 10, '5v5');
assert.strictEqual(sum.filter(e => e.human).length, 2);
assert.ok(sum.some(e => !e.human && e.moved), 'arena bots move (teamwork goals run)');

w.parkBots();
assert.ok(w.separate(), 'found an occluded pair');
holdAim(w, false);
steps(w, 3);
assert.ok(w.dist('h1', 'h2') > 80);
assert.strictEqual(w.sees('h1', 'h2'), false, 'a wall hides the other human from the snapshot');
assert.strictEqual(w.sees('h2', 'h1'), false);

assert.ok(w.meet(), 'found a line of sight');
holdAim(w, false);
steps(w, 3);
assert.ok(w.dist('h1', 'h2') > 80, 'meet distance is past 2 tiles so smoke can matter');
assert.strictEqual(w.sees('h1', 'h2'), true, 'line of sight puts the other human in the snapshot');

w.smokeBetween('h1', 'h2');
steps(w, 2);
assert.strictEqual(w.sees('h1', 'h2'), false, 'smoke hides a human past 2 tiles');
w.clearSmoke();

assert.ok(w.meetClose(), 'found a pair inside 2 tiles');
holdAim(w, false);
w.smokeBetween('h1', 'h2');
steps(w, 2);
assert.ok(w.dist('h1', 'h2') <= 80, 'close pair is within 2 tiles');
assert.strictEqual(w.sees('h1', 'h2'), true, 'smoke does not hide anyone within 2 tiles');
w.clearSmoke();

assert.ok(w.meet(), 'reposition to shoot');
const hp0 = w.hp('h2');
for(let i = 0; i < 360; i++){
  holdAim(w, true);
  w.step(1 / 60);
  if(w.tags('h1') > 0) break;
}
assert.ok(w.tags('h1') >= 1, 'Ada tagged Bea (hp ' + hp0 + ' -> ' + w.hp('h2') + ', tags ' + w.tags('h1') + ')');
const snap = w.snapshot('h1');
assert.ok(snap.tags[1] >= 1, 'team score counted the tag');
const seen = w.snapshot('h2');
assert.strictEqual(seen.you.name, 'Bea');
assert.strictEqual(seen.you.team, 2);

// Quick Draw stays 1 damage. Fresh match, sniper Q, no mouse fire.
const q = world();
q.freezeBots();
q.meet();
q.input('h1', { aim: 0, q: true, fire: false });
steps(q, 40);
const darts = q.dartInfo();
assert.ok(darts.length >= 5, 'quick draw fired 5 darts, got ' + darts.length);
assert.ok(darts.every(d => d.dmg === 1), 'quick draw darts are 1 damage: ' + JSON.stringify(darts));

console.log('selftest ok', JSON.stringify({
  botsMoved: sum.filter(e => !e.human && e.moved).length,
  tagHp: [hp0, w.hp('h2')],
  tags: w.tags('h1'),
  quickDraw: darts.length,
}));
