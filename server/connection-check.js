'use strict';
// Two real WebSocket clients, every mode, every connection preset.
// Starts its own server. DART_TEST stays off.
const { spawn } = require('child_process');
const { WebSocket } = require('ws');
const link = require('../link.js');

const MODES = (process.env.CHECK_MODE ? process.env.CHECK_MODE.split(',') : ['arena', 'extract', 'ctf', 'hns', 'jugg', 'fort']);
const PRESETS = (process.env.CHECK_PRESET ? process.env.CHECK_PRESET.split(',') : ['perfect', 'home', 'far', 'poor']);
const MODE_NAME = {
  arena: 'Arena', extract: 'Extraction', ctf: 'CTF',
  hns: 'Hide & Seek', jugg: 'Juggernaut', fort: 'Defend the Fort',
};
const MEASURE_MS = 2800;

function wait(ms){ return new Promise(r => setTimeout(r, ms)); }
function pad(s, n){
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}
function mean(xs){
  if(!xs.length) return null;
  let a = 0;
  for(const x of xs) a += x;
  return a / xs.length;
}
function jitterOf(rtts){
  if(rtts.length < 2) return null;
  let d = 0;
  for(let i = 1; i < rtts.length; i++) d += Math.abs(rtts[i].rtt - rtts[i - 1].rtt);
  return d / (rtts.length - 1);
}
function launch(port){
  return new Promise((resolve, reject) => {
    const env = Object.assign({}, process.env);
    delete env.DART_TEST;
    const child = spawn(process.execPath, ['index.js', '--host', '127.0.0.1', '--port', String(port)], {
      cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const logs = { out: '', err: '' };
    let settled = false;
    child.stdout.on('data', d => {
      logs.out += d;
      if(!settled && logs.out.includes('Dart Blaster Arena server')){
        settled = true;
        resolve({ child, logs, port });
      }
    });
    child.stderr.on('data', d => { logs.err += d; });
    child.on('exit', code => {
      if(!settled){ settled = true; reject(new Error('server exited ' + code + '\n' + logs.out + logs.err)); }
    });
    setTimeout(() => {
      if(!settled){ settled = true; child.kill('SIGTERM'); reject(new Error('server did not start\n' + logs.out + logs.err)); }
    }, 8000);
  });
}
async function startServer(){
  let last;
  for(let port = 8811; port < 8820; port++){
    try { return await launch(port); }
    catch(e){ last = e; if(!/EADDRINUSE|exited|did not start/.test(String(e))) throw e; }
  }
  throw last;
}

function emptyStats(){ return { rtts: [], snaps: [], frames: [], stutter: [] }; }
function openClient(port, profileOf){
  return new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    const c = {
      ws, profileOf, q: [], lobby: null, snap: null, notices: [],
      stats: emptyStats(), modeSeen: '', measuring: false,
      moved: 0, path: 0, origin: null, last: null, fired: false, ammo0: null,
      drawn: null, smooth: {}, pingAcc: 0, pingId: 0, timer: null,
    };
    c.send = function(obj){
      const data = JSON.stringify(obj);
      link.deliver(profileOf(), () => { if(ws.readyState === 1) ws.send(data); });
    };
    ws.on('error', reject);
    ws.on('open', () => resolve(c));
    ws.on('message', raw => {
      link.deliver(profileOf(), () => {
        let m;
        try { m = JSON.parse(raw.toString()); } catch(e){ return; }
        c.q.push(m);
        if(m.t === 'lobby' || m.t === 'start'){
          c.lobby = m;
          if(m.notice) c.notices.push(m.notice);
        }
        if(m.t === 'pong' && c.measuring){
          const rtt = Date.now() - Number(m.t0);
          if(rtt >= 0 && rtt < 10000) c.stats.rtts.push({ t: Date.now(), rtt: rtt });
        }
        if(m.t === 'snap'){
          if(c.measuring) c.stats.snaps.push(Date.now());
          if(typeof m.n === 'number' && c.snap && typeof c.snap.n === 'number' && m.n <= c.snap.n) return;
          c.snap = m;
          if(m.mode) c.modeSeen = m.mode;
          if(!c.measuring) return;
          const you = m.you;
          if(you && typeof you.ammo === 'number'){
            if(c.ammo0 == null) c.ammo0 = you.ammo;
            else if(you.ammo < c.ammo0) c.fired = true;
          }
          if((m.darts || []).some(d => d.fly)) c.fired = true;
          const other = (m.ents || []).find(e => e.human);
          if(!other) return;
          if(!c.origin || c.origin.id !== other.id){
            c.origin = { id: other.id, x: other.x, y: other.y };
            c.last = { x: other.x, y: other.y };
            return;
          }
          c.path += Math.hypot(other.x - c.last.x, other.y - c.last.y);
          c.last = { x: other.x, y: other.y };
          c.moved = c.path;
        }
      });
    });
  });
}
function inputFor(me){
  const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const [ux, uy] = dirs[Math.floor(Date.now() / 700) % 4];
  const aim = Math.atan2(uy, ux);
  return {
    t: 'in',
    u: uy < 0, d: uy > 0, l: ux < 0, r: ux > 0,
    aim: aim, aimHold: false, fire: true, walk: false,
    tx: me.x + ux * 240, ty: me.y + uy * 240,
  };
}
function startLoop(c){
  c.measuring = true;
  c.moved = 0; c.path = 0; c.origin = null; c.last = null;
  c.fired = false; c.ammo0 = null;
  c.stats = emptyStats();
  c.drawn = null; c.smooth = {}; c.pingAcc = 0;
  let last = Date.now();
  c.timer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    c.stats.frames.push(now);
    const snap = c.snap;
    if(snap && snap.you && !snap.you.dead) c.send(inputFor(snap.you));
    const other = snap && (snap.ents || []).find(e => e.human);
    if(other && isFinite(other.x) && isFinite(other.y)){
      if(!c.drawn || c.drawn.id !== other.id){
        c.drawn = { id: other.id, x: other.x, y: other.y, tx: other.x, ty: other.y };
        c.smooth = {};
      }
      c.drawn.tx = other.x; c.drawn.ty = other.y;
      const k = Math.min(1, dt * 14);
      const nx = c.drawn.x + (c.drawn.tx - c.drawn.x) * k;
      const ny = c.drawn.y + (c.drawn.ty - c.drawn.y) * k;
      const err = link.smoothSample(c.smooth, nx, ny, dt);
      c.drawn.x = nx; c.drawn.y = ny;
      if(err != null) c.stats.stutter.push({ t: now, px: err });
    }
    c.pingAcc += dt;
    if(c.pingAcc >= 0.25){
      c.pingAcc = 0;
      c.send({ t: 'ping', t0: now, id: ++c.pingId });
    }
  }, 1000 / 60);
}
function stopLoop(c){ if(c.timer){ clearInterval(c.timer); c.timer = null; } }
function closeClient(c){
  stopLoop(c);
  return new Promise(resolve => {
    if(!c.ws || c.ws.readyState === 3){ resolve(); return; }
    const done = () => resolve();
    c.ws.once('close', done);
    try { c.ws.close(); } catch(e){ resolve(); return; }
    setTimeout(() => { try { c.ws.terminate(); } catch(e){} resolve(); }, 800);
  });
}
async function until(pred, resend, ms, label){
  const t0 = Date.now();
  let last = 0;
  while(Date.now() - t0 < ms){
    if(pred()) return;
    if(resend && Date.now() - last > 280){ resend(); last = Date.now(); }
    await wait(25);
  }
  throw new Error('timeout: ' + label);
}
function playersOf(c){ return (c.lobby && c.lobby.players) || []; }
function hostMsg(name){ return { t: 'host', name: name, cls: 'assault', gun: 'rifle', map: 'woods' }; }
function joinMsg(code, name){ return { t: 'join', code: code, name: name, cls: 'assault', gun: 'rifle' }; }

async function trial(port, presetId, mode){
  const profile = link.normalize(link.PRESETS[presetId]);
  const profileOf = () => profile;
  const a = await openClient(port, profileOf);
  const b = await openClient(port, profileOf);
  const reasons = [];
  try {
    a.send(hostMsg('Ada'));
    await until(() => a.lobby && a.lobby.you && a.lobby.you.host, () => a.send(hostMsg('Ada')), 12000, 'host');
    const code = a.lobby.code;
    b.send(joinMsg(code, 'Bea'));
    await until(() => playersOf(b).length === 2, () => b.send(joinMsg(code, 'Bea')), 12000, 'join');
    const setMode = () => { a.send({ t: 'mode', mode: mode }); };
    setMode();
    await until(() => a.lobby && a.lobby.mode === mode, setMode, 8000, 'mode');
    if(mode === 'fort'){
      await until(() => a.lobby && a.lobby.mode === 'fort' && playersOf(a).length === 2 && playersOf(a).every(p => p.team === 1), setMode, 8000, 'fort sides');
    } else {
      const team = mode === 'hns' ? 2 : 1;
      const setTeam = () => { a.send({ t: 'team', team: team }); b.send({ t: 'team', team: team }); };
      setTeam();
      await until(() => playersOf(a).length === 2 && playersOf(a).every(p => p.team === team), setTeam, 8000, 'teams');
    }
    const ready = () => { a.send({ t: 'ready', ready: true }); b.send({ t: 'ready', ready: true }); };
    ready();
    await until(() => a.lobby && a.lobby.you && a.lobby.you.canStart, ready, 8000, 'ready');
    const start = () => a.send({ t: 'start', map: 'woods' });
    start();
    await until(() => a.modeSeen === mode && b.modeSeen === mode, start, 8000, 'start');
    startLoop(a);
    startLoop(b);
    await wait(MEASURE_MS);
    stopLoop(a);
    stopLoop(b);
    await wait(profile.delay + profile.jitter + 80);
  } catch(e){
    reasons.push(e.message || String(e));
  }
  const sec = MEASURE_MS / 1000;
  const nums = summarizePair(a, b, sec);
  if(a.modeSeen !== mode) reasons.push('host mode ' + (a.modeSeen || 'none'));
  if(b.modeSeen !== mode) reasons.push('guest mode ' + (b.modeSeen || 'none'));
  if(a.moved < 25) reasons.push('host saw ' + a.moved.toFixed(0) + 'px of movement');
  if(b.moved < 25) reasons.push('guest saw ' + b.moved.toFixed(0) + 'px of movement');
  if(!a.fired && !b.fired) reasons.push('no shots');
  if(nums.upd < 8) reasons.push('updates ' + nums.upd.toFixed(1) + '/s');
  if(nums.fps < 20) reasons.push('fps ' + nums.fps.toFixed(0));
  if(a.stats.rtts.length < 2 || b.stats.rtts.length < 2) reasons.push('ping samples missing');
  if(a.stats.stutter.length < 8 || b.stats.stutter.length < 8) reasons.push('no smoothness samples');
  if(!pingBand(presetId, nums.ping)) reasons.push('ping ' + (nums.ping == null ? 'none' : Math.round(nums.ping) + 'ms') + ' outside ' + presetId);
  await Promise.all([closeClient(a), closeClient(b)]);
  await wait(120);
  return { presetId, mode, pass: reasons.length === 0, reasons, nums };
}
function summarizePair(a, b, sec){
  const rtts = a.stats.rtts.concat(b.stats.rtts);
  const st = a.stats.stutter.concat(b.stats.stutter);
  const ping = mean(rtts.map(s => s.rtt));
  const jit = mean([jitterOf(a.stats.rtts), jitterOf(b.stats.rtts)].filter(v => v != null));
  const upd = ((a.stats.snaps.length + b.stats.snaps.length) / 2) / sec;
  const fps = ((a.stats.frames.length + b.stats.frames.length) / 2) / sec;
  const px = link.stutterPx(st);
  if(process.env.CHECK_DEBUG && st.length){
    const xs = st.map(s => s.px).sort((a, b) => a - b);
    const at = q => xs[Math.min(xs.length - 1, Math.floor(xs.length * q))];
    console.log('  stutter n=' + xs.length + ' p50=' + at(0.5).toFixed(2) + ' p90=' + at(0.9).toFixed(2) + ' p99=' + at(0.99).toFixed(2) + ' max=' + xs[xs.length - 1].toFixed(2));
  }
  return { ping, jitter: jit, upd, fps, px, label: link.smoothnessLabel(px) };
}
function pingBand(preset, ping){
  if(ping == null) return false;
  if(preset === 'perfect') return ping < 80;
  if(preset === 'home') return ping >= 20 && ping < 280;
  if(preset === 'far') return ping >= 90 && ping < 600;
  if(preset === 'poor') return ping >= 200 && ping < 1400;
  return true;
}
function fmt(row){
  const n = row.nums || {};
  const ping = n.ping == null ? '…' : Math.round(n.ping) + 'ms';
  const jit = n.jitter == null ? '…' : Math.round(n.jitter) + 'ms';
  const px = n.px == null ? '' : ' (' + n.px.toFixed(1) + 'px)';
  const why = row.pass ? '' : '  ' + row.reasons.join('; ');
  return pad(link.PRESETS[row.presetId].label, 26) + pad(MODE_NAME[row.mode], 18) + pad(row.pass ? 'PASS' : 'FAIL', 8)
    + pad(ping, 8) + pad(jit, 8) + pad(n.upd == null ? '…' : n.upd.toFixed(1), 8)
    + pad(n.fps == null ? '…' : n.fps.toFixed(0), 6) + (n.label || '') + px + why;
}

async function fortLobby(port){
  const profileOf = () => null;
  const lines = [];
  const a = await openClient(port, profileOf);
  const b = await openClient(port, profileOf);
  try {
    a.send(hostMsg('Ada'));
    await until(() => a.lobby && a.lobby.you && a.lobby.you.host, () => a.send(hostMsg('Ada')), 5000, 'fort host');
    b.send(joinMsg(a.lobby.code, 'Bea'));
    await until(() => b.lobby && b.lobby.you && playersOf(b).length === 2 && b.lobby.you.team === 2, () => b.send(joinMsg(a.lobby.code, 'Bea')), 5000, 'fort join');
    a.send({ t: 'mode', mode: 'fort' });
    await until(() => a.lobby && a.lobby.mode === 'fort' && playersOf(a).every(p => p.team === 1), () => a.send({ t: 'mode', mode: 'fort' }), 5000, 'fort move');
    const note = a.notices.concat(b.notices).join(' | ');
    const ok = /defending side/.test(note) && playersOf(a).every(p => p.team === 1);
    lines.push((ok ? 'PASS' : 'FAIL') + '  Defend the Fort with a player on the right: ' + (note || 'no message') + (ok ? '' : ' teams ' + playersOf(a).map(p => p.team).join(',')));
  } catch(e){
    lines.push('FAIL  Defend the Fort with a player on the right: ' + e.message);
  }
  await Promise.all([closeClient(a), closeClient(b)]);
  await wait(150);

  const cs = [];
  try {
    for(let i = 0; i < 4; i++) cs.push(await openClient(port, profileOf));
    cs[0].send(hostMsg('Ada'));
    await until(() => cs[0].lobby && cs[0].lobby.you && cs[0].lobby.you.host, () => cs[0].send(hostMsg('Ada')), 5000, 'crowd host');
    const code = cs[0].lobby.code;
    for(let i = 1; i < 4; i++){
      cs[i].send(joinMsg(code, 'P' + i));
      await until(() => playersOf(cs[0]).length === i + 1, () => cs[i].send(joinMsg(code, 'P' + i)), 5000, 'crowd join');
    }
    cs[0].q.length = 0;
    cs[0].send({ t: 'mode', mode: 'fort' });
    await until(() => cs[0].q.some(m => m.t === 'err'), () => cs[0].send({ t: 'mode', mode: 'fort' }), 5000, 'crowd mode');
    const err = cs[0].q.find(m => m.t === 'err');
    const stayed = cs[0].lobby && cs[0].lobby.mode !== 'fort';
    const ok = err && /3 defenders/.test(err.error) && stayed;
    lines.push((ok ? 'PASS' : 'FAIL') + '  Defend the Fort with 4 players: ' + (err && err.error ? err.error : 'no message'));
  } catch(e){
    lines.push('FAIL  Defend the Fort with 4 players: ' + e.message);
  }
  await Promise.all(cs.map(closeClient));
  await wait(150);
  return lines;
}

async function main(){
  const server = await startServer();
  const { child, logs, port } = server;
  let errAt = 0;
  const rows = [];
  console.log('Connection check');
  console.log('DART_TEST off');
  console.log('server http://127.0.0.1:' + port + '/');
  let lobbyLines = [];
  try {
    lobbyLines = await fortLobby(port);
    for(const line of lobbyLines) console.log(line);
    console.log(pad('preset', 26) + pad('mode', 18) + pad('result', 8) + pad('ping', 8) + pad('jitter', 8) + pad('upd/s', 8) + pad('fps', 6) + 'smoothness');
    for(const presetId of PRESETS){
      for(const mode of MODES){
        errAt = logs.err.length;
        const row = await trial(port, presetId, mode);
        const chunk = logs.err.slice(errAt);
        if(/Cannot read|TypeError|ReferenceError| is not a function/.test(chunk)){
          row.pass = false;
          row.reasons.push('server error');
        }
        rows.push(row);
        console.log(fmt(row));
      }
    }
  } finally {
    child.kill('SIGTERM');
    await wait(200);
  }
  const failed = rows.filter(r => !r.pass).length + lobbyLines.filter(l => l.startsWith('FAIL')).length;
  const passed = rows.filter(r => r.pass).length + lobbyLines.filter(l => l.startsWith('PASS')).length;
  console.log(passed + ' passed, ' + failed + ' failed');
  if(failed) process.exitCode = 1;
}

main().catch(e => { console.error(e); process.exit(1); });
