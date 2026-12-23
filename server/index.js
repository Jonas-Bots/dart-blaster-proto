'use strict';
// Private Arena server. One process, one port: the page and the WebSocket.
// Friends on the same network open http://<this-machine>:<port>/ and join a lobby code.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { createWorld, ROOT } = require('./world');

const argv = process.argv.slice(2);
function arg(name, fallback){
  const i = argv.indexOf(name);
  if(i >= 0 && argv[i + 1]) return argv[i + 1];
  return fallback;
}
// Render sets PORT and reaches the process on 0.0.0.0. HOST and PORT still override locally.
const HOST = arg('--host', process.env.HOST || '0.0.0.0');
const PORT = Number(arg('--port', process.env.PORT || 8787));
const TEST = process.env.DART_TEST === '1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
};

const lobbies = new Map();
let seq = 1;

function makeCode(){
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for(let i = 0; i < 4; i++) c += A[(Math.random() * A.length) | 0];
  return lobbies.has(c) ? makeCode() : c;
}
function send(ws, obj){
  if(ws.readyState === 1 && ws.bufferedAmount < 1e6) ws.send(JSON.stringify(obj));
}
function allReady(L){ return L.humans.length > 0 && L.humans.every(h => h.ready); }
function teamCap(L, team){
  if(L.mode === 'extract') return 3;
  if(L.mode === 'hns') return team === 1 ? 1 : 10;
  if(L.mode === 'jugg') return team === 2 ? 1 : 10;
  if(L.mode === 'fort') return team === 1 ? 3 : 0;
  return 5;
}
function gameMode(v){ return v === 'extract' || v === 'ctf' || v === 'hns' || v === 'jugg' || v === 'fort' ? v : 'arena'; }
function lobbyView(L, you){
  const ready = allReady(L);
  return {
    t: 'lobby', code: L.code, map: L.map, mode: L.mode || 'arena', started: L.started,
    notice: L.notice || '',
    you: {
      id: you.id, name: you.name, team: you.team, ready: !!you.ready, host: !!you.host,
      canStart: !!you.host && ready && !L.started,
    },
    players: L.humans.filter(h => h.ws.readyState === 1).map(h => ({
      id: h.id, name: h.name, team: h.team, ready: !!h.ready, host: !!h.host, you: h === you,
    })),
  };
}
function broadcastLobby(L){
  for(const h of L.humans) send(h.ws, lobbyView(L, h));
}
function startMatch(L){
  if(L.started) return;
  L.started = true;
  console.log('starting', L.code);
  L.world = createWorld();
  const info = L.world.begin({
    map: L.map,
    mode: L.mode || 'arena',
    humans: L.humans.map(h => ({ id: h.id, name: h.name, cls: h.cls, gun: h.gun, team: h.team })),
  });
  if(info && info.map) L.map = info.map;
  L.info = info;
  if(TEST){
    setTimeout(() => {
      try {
        if(!L.world) return;
        if(L.mode === 'ctf' && L.world.plantCtf) L.world.plantCtf();
        else if(L.mode === 'extract' && L.world.plantExtract) L.world.plantExtract();
        else if(L.mode !== 'hns' && L.mode !== 'jugg' && L.mode !== 'fort') L.world.meet();
      } catch(e){ console.error(e); }
    }, 400);
  }
  for(const h of L.humans) send(h.ws, Object.assign(lobbyView(L, h), { t: 'start' }));
}
function dropHuman(L, h){
  if(L.world) L.world.release(h.id);
  L.humans = L.humans.filter(x => x !== h);
  h.ws._lobby = null;
  if(!L.humans.length){
    lobbies.delete(L.code);
    L.world = null;
    return;
  }
  if(!L.started){
    if(!L.humans.some(x => x.host)) L.humans[0].host = true;
    broadcastLobby(L);
  }
}
function addHuman(ws, spec){
  const team = spec.team === 2 ? 2 : 1;
  const h = {
    ws, id: 'p' + (seq++),
    name: String(spec.name || 'Player').replace(/[^\w .'-]/g, '').slice(0, 16) || 'Player',
    cls: spec.cls || 'assault', gun: spec.gun || 'rifle', team, host: !!spec.host, ready: false,
  };
  ws._human = h;
  return h;
}
function applyKit(h, m){
  if(m && typeof m.cls === 'string') h.cls = m.cls;
  if(m && typeof m.gun === 'string') h.gun = m.gun;
}
function teamCount(L, team, except){
  return L.humans.filter(h => h !== except && h.team === team).length;
}
function onMessage(ws, raw){
  let m;
  try { m = JSON.parse(raw); } catch(e){ return; }
  if(!m || typeof m.t !== 'string') return;
  if(m.t === 'ping'){
    send(ws, { t: 'pong', id: m.id, t0: m.t0 });
    return;
  }
  if(m.t === 'host' && ws._lobby){ send(ws, lobbyView(ws._lobby, ws._human)); return; }
  if(m.t === 'join' && ws._lobby){ send(ws, lobbyView(ws._lobby, ws._human)); return; }
  if(m.t === 'host' && !ws._lobby){
    const code = makeCode();
    const L = { code, map: typeof m.map === 'string' ? m.map : 'woods', mode: gameMode(m.mode), humans: [], started: false, world: null };
    const h = addHuman(ws, Object.assign({}, m, { team: 1, host: true }));
    L.humans.push(h);
    ws._lobby = L;
    lobbies.set(code, L);
    send(ws, lobbyView(L, h));
    return;
  }
  if(m.t === 'join' && !ws._lobby){
    const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    console.log('join', code);
    const L = lobbies.get(code);
    if(!L){ send(ws, { t: 'err', error: 'No lobby with that code.' }); return; }
    if(L.started){ send(ws, { t: 'err', error: 'That match has already started.' }); return; }
    const maxPlayers = L.mode === 'extract' ? 6 : (L.mode === 'hns' || L.mode === 'jugg') ? 11 : L.mode === 'fort' ? 3 : 10;
    if(L.humans.length >= maxPlayers){ send(ws, { t: 'err', error: 'That lobby is already full.' }); return; }
    const n1 = teamCount(L, 1), n2 = teamCount(L, 2);
    const c1 = teamCap(L, 1), c2 = teamCap(L, 2);
    let team = 2;
    if(n2 >= c2 || (n1 < n2 && n1 < c1)) team = 1;
    if(n1 >= c1 && n2 >= c2){ send(ws, { t: 'err', error: 'That lobby is already full.' }); return; }
    const h = addHuman(ws, Object.assign({}, m, { team: team }));
    L.humans.push(h);
    ws._lobby = L;
    broadcastLobby(L);
    return;
  }
  const L = ws._lobby;
  if(!L || !ws._human) return;
  if(m.t === 'team' && !L.started){
    const team = m.team === 2 ? 2 : m.team === 1 ? 1 : 0;
    if(!team) return;
    if(teamCount(L, team, ws._human) >= teamCap(L, team)){
      send(ws, { t: 'err', error: L.mode === 'fort' && team === 2 ? 'Players defend the fort. The waves are toy bots.' : 'That team is full.' });
      return;
    }
    applyKit(ws._human, m);
    if(ws._human.team !== team){ ws._human.team = team; ws._human.ready = false; }
    broadcastLobby(L);
    return;
  }
  if(m.t === 'ready' && !L.started){
    applyKit(ws._human, m);
    ws._human.ready = !!m.ready;
    broadcastLobby(L);
    return;
  }
  if(m.t === 'mode' && !L.started){
    if(!ws._human.host){ send(ws, { t: 'err', error: 'Only the host picks the mode.' }); return; }
    const mode = gameMode(m.mode);
    if(L.mode !== mode){
      if(mode === 'fort'){
        if(L.humans.length > 3){
          send(ws, { t: 'err', error: 'Defend the Fort holds 3 defenders. The right side is the attacking waves, so this lobby has too many players to switch.' });
          return;
        }
        let moved = false;
        for(const h of L.humans){
          if(h.team !== 1){ h.team = 1; h.ready = false; moved = true; }
        }
        L.mode = 'fort';
        for(const h of L.humans) h.ready = false;
        L.notice = moved ? 'Moved everyone onto the defending side. The right side is the attacking waves.' : '';
        broadcastLobby(L);
        L.notice = '';
        return;
      }
      const next = Object.assign({}, L, { mode: mode });
      if(teamCount(L, 1) > teamCap(next, 1) || teamCount(L, 2) > teamCap(next, 2)){
        send(ws, { t: 'err', error: 'Too many players on a team for that mode.' });
        return;
      }
      L.mode = mode;
      for(const h of L.humans) h.ready = false;
    }
    broadcastLobby(L);
    return;
  }
  if(m.t === 'start' && !L.started){
    if(!ws._human.host){ send(ws, { t: 'err', error: 'Only the host can start the match.' }); return; }
    if(!allReady(L)){ send(ws, { t: 'err', error: 'Everyone in the lobby has to be ready.' }); return; }
    applyKit(ws._human, m);
    if(typeof m.map === 'string') L.map = m.map;
    startMatch(L);
    return;
  }
  if(m.t === 'in' && L.world) L.world.input(ws._human.id, m);
  if((m.t === 'meet' || m.t === 'separate' || m.t === 'park' || m.t === 'plant' || m.t === 'reveal') && TEST && L.world){
    try {
      if(m.t === 'park' && L.world.parkBots) L.world.parkBots();
      else if(m.t === 'separate' && L.world.separate) L.world.separate();
      else if(m.t === 'plant' && L.world.plantFort) L.world.plantFort();
      else if(m.t === 'reveal' && L.world.revealFort) L.world.revealFort();
      else if(m.t === 'meet') L.world.meet();
    } catch(e){ console.error(e); }
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let p = decodeURIComponent(url.pathname);
  if(p === '/') p = '/index.html';
  if(p.includes('\0') || p.includes('..') || p === '/server' || p.startsWith('/server/')){
    res.writeHead(404); res.end('not found'); return;
  }
  const file = path.normalize(path.join(ROOT, p));
  if(file !== ROOT && !file.startsWith(ROOT + path.sep)){ res.writeHead(403); res.end('no'); return; }
  fs.readFile(file, (err, data) => {
    if(err){ res.writeHead(404); res.end('not found'); return; }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
wss.on('connection', ws => {
  ws.on('message', raw => { try { onMessage(ws, raw.toString()); } catch(e){ console.error('msg', e); } });
  ws.on('close', () => { if(ws._lobby && ws._human) dropHuman(ws._lobby, ws._human); });
  ws.on('error', () => {});
});

let snapAcc = 0;
setInterval(() => {
  const dt = 1 / 60;
  snapAcc += dt;
  const snapNow = snapAcc >= 1 / 30;
  if(snapNow) snapAcc = 0;
  for(const L of lobbies.values()){
    if(!L.world) continue;
    try { L.world.step(dt); } catch(e){ console.error('sim', L.code, e); continue; }
    if(!snapNow) continue;
    L._snapN = (L._snapN || 0) + 1;
    for(const h of L.humans){
      try {
        const snap = L.world.snapshot(h.id);
        if(snap && TEST){
          const hs = L.world.humans();
          snap.humans = (L.mode === 'hns' || L.mode === 'jugg')
            ? hs.map(p => ({ id: p.id, name: p.name, team: p.team, hp: p.hp, dead: p.dead }))
            : hs;
        }
        if(snap) send(h.ws, Object.assign({ t: 'snap', n: L._snapN }, snap));
      } catch(e){ console.error('snap', e); }
    }
  }
}, 1000 / 60);

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
  console.log('Dart Blaster Arena server');
  console.log('  page   http://' + shown + ':' + PORT + '/');
  console.log('  socket ws://' + shown + ':' + PORT);
  console.log('  bind   ' + HOST + ':' + PORT);
  if(process.env.RENDER_EXTERNAL_URL){
    console.log('  public ' + process.env.RENDER_EXTERNAL_URL);
    console.log('Everyone opens that link. The page connects to this same server.');
  } else {
    console.log('Friends on this network use this machine\'s LAN address and port ' + PORT + '.');
  }
});
