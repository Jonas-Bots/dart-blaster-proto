'use strict';
// CTF uses the game's own rules: 5v5, one life, camp hold, and a hidden flag has no position.
const assert = require('assert');
const { createWorld } = require('./world');

const w = createWorld();
const info = w.begin({
  map: 'woods',
  mode: 'ctf',
  humans: [
    { id: 'atk', name: 'Ada', cls: 'assault', gun: 'rifle', team: 1 },
    { id: 'def', name: 'Bea', cls: 'assault', gun: 'rifle', team: 2 },
  ],
});
const humans = Array.from(info.humans);
assert.strictEqual(humans.find(h => h.id === 'atk').team, 1);
assert.strictEqual(humans.find(h => h.id === 'def').team, 2);
assert.strictEqual(w.ctf().counts[1], 5);
assert.strictEqual(w.ctf().counts[2], 5);

for(let i = 0; i < 90; i++) w.step(1 / 60);
assert.ok(w.summary().some(e => !e.human && e.moved), 'ctf bots move');

assert.ok(w.plantCtf(), 'flag is in the camp and the defender is hidden');
for(let i = 0; i < 20; i++) w.step(1 / 60);
const ctf = w.ctf();
assert.ok(ctf.hold && ctf.hold.running && ctf.hold.t > 0, 'camp hold is running');
assert.strictEqual(ctf.hold.team, 1);
assert.strictEqual(ctf.carrier, 'atk');
assert.strictEqual(w.sees('atk', 'def'), false, 'carrier does not receive the hidden defender');
assert.strictEqual(w.sees('def', 'atk'), false, 'defender does not receive the hidden carrier');
const hidden = w.snapshot('def');
const enemyFlag = hidden.ctf.flags.find(f => f.team === 2);
assert.ok(enemyFlag.hidden, 'the carried flag is hidden');
assert.strictEqual(enemyFlag.x, null);
assert.strictEqual(enemyFlag.y, null);
const mine = w.snapshot('atk');
const carried = mine.ctf.flags.find(f => f.team === 2);
assert.strictEqual(carried.hidden, false, 'the carrier can see the flag they hold');
assert.ok(mine.ctf.hold.running);

console.log('ctf-test ok', JSON.stringify({ hold: ctf.hold.t }));
