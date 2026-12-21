'use strict';
// Lobby rules: team switch, ready, only the host starts, and the match uses those teams.
const assert = require('assert');
const { spawn } = require('child_process');
const { WebSocket } = require('ws');

const PORT = 8801;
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
          if(Date.now() > t) throw new Error('no message ' + JSON.stringify(q.slice(-4)));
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
  if(!log.includes('Dart Blaster')) throw new Error(log);
  try {
    const a = await client(PORT);
    const b = await client(PORT);
    a.send({ t: 'host', name: 'Ada', cls: 'assault', gun: 'rifle', map: 'woods' });
    const hostLobby = await a.take(m => m.t === 'lobby');
    assert.strictEqual(hostLobby.you.team, 1);
    assert.strictEqual(hostLobby.you.host, true);
    assert.strictEqual(hostLobby.you.canStart, false);
    b.send({ t: 'join', code: hostLobby.code, name: 'Bea', cls: 'assault', gun: 'rifle' });
    const joined = await b.take(m => m.t === 'lobby' && m.players.length === 2);
    assert.strictEqual(joined.you.team, 2);
    assert.strictEqual(joined.you.host, false);
    a.send({ t: 'start', map: 'woods' });
    const early = await a.take(m => m.t === 'err');
    assert.match(early.error, /ready/);
    b.send({ t: 'start' });
    const guest = await b.take(m => m.t === 'err');
    assert.match(guest.error, /host/);
    a.send({ t: 'team', team: 2 });
    b.send({ t: 'team', team: 1 });
    const swapped = await a.take(m => m.t === 'lobby' && m.you.team === 2 && m.players.some(p => p.name === 'Bea' && p.team === 1));
    assert.strictEqual(swapped.you.ready, false);
    a.send({ t: 'ready', ready: true });
    const oneReady = await a.take(m => m.t === 'lobby' && m.you.ready && !m.you.canStart);
    assert.strictEqual(oneReady.players.filter(p => p.ready).length, 1);
    b.send({ t: 'ready', ready: true });
    const ready = await a.take(m => m.t === 'lobby' && m.you.canStart);
    assert.ok(ready.players.every(p => p.ready));
    a.send({ t: 'ready', ready: false });
    const unreadied = await a.take(m => m.t === 'lobby' && m.you.ready === false);
    assert.strictEqual(unreadied.you.canStart, false);
    a.send({ t: 'ready', ready: true });
    await a.take(m => m.t === 'lobby' && m.you.canStart);
    a.send({ t: 'start', map: 'woods' });
    await a.take(m => m.t === 'start');
    const snapA = await a.take(m => m.t === 'snap');
    const snapB = await b.take(m => m.t === 'snap');
    assert.strictEqual(snapA.you.name, 'Ada');
    assert.strictEqual(snapA.you.team, 2, 'Ada plays on the right team she switched to');
    assert.strictEqual(snapB.you.name, 'Bea');
    assert.strictEqual(snapB.you.team, 1, 'Bea plays on the left team she switched to');
    console.log('lobby-test ok', hostLobby.code);
    a.close();
    b.close();
  } catch(e){
    console.error(log.slice(-1500));
    throw e;
  } finally {
    server.kill('SIGTERM');
    await wait(150);
  }
})().catch(e => { console.error(e); process.exit(1); });
