'use strict';
// Extraction uses the game's own rules: 3v4, one life, site lock, 10s hold, and vision hiding.
const assert = require('assert');
const { createWorld } = require('./world');

const w = createWorld();
const info = w.begin({
  map: 'woods',
  mode: 'extract',
  humans: [
    { id: 'atk', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 },
    { id: 'def', name: 'Bea', cls: 'assault', gun: 'rifle', team: 2 },
  ],
});
const humans = Array.from(info.humans);
assert.strictEqual(humans.length, 2);
assert.strictEqual(humans.find(h => h.id === 'atk').team, 1);
assert.strictEqual(humans.find(h => h.id === 'def').team, 2);
const counts = w.extract().counts;
assert.strictEqual(counts[1], 3, 'three attackers');
assert.strictEqual(counts[2], 4, 'four defenders');

for(let i = 0; i < 90; i++) w.step(1 / 60);
const moved = w.summary().filter(e => !e.human && e.moved).length;
assert.ok(moved >= 1, 'extraction bots move');

assert.ok(w.plantExtract(), 'placed the carrier on a site and hid the defender');
for(let i = 0; i < 20; i++) w.step(1 / 60);
const ex = w.extract();
assert.strictEqual(ex.site, 'B', 'site B locked');
assert.ok(ex.hold && ex.hold.running && ex.hold.t > 0, 'hold timer is running');
assert.strictEqual(ex.carrier, 'atk');
assert.strictEqual(w.sees('atk', 'def'), false, 'attacker does not receive the hidden defender');
assert.strictEqual(w.sees('def', 'atk'), false, 'defender does not receive the hidden attacker');
const snap = w.snapshot('atk');
assert.strictEqual(snap.mode, 'extract');
assert.strictEqual(snap.extract.siteLocked, 'B');
assert.ok(snap.extract.hold.running);
assert.ok(!snap.extract.artifact.hidden, 'the carrier sees their own artifact');

console.log('extract-test ok', JSON.stringify({ moved: moved, hold: ex.hold.t, site: ex.site }));
