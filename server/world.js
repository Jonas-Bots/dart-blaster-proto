'use strict';
// One authoritative Arena match. The simulation is the game script from index.html,
// run headlessly, with a small patch so more than one human can be driven by input.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function makeCtx(){
  const ctx = new Proxy(function(){ return ctx; }, {
    get(_t, prop){
      if(prop === 'filter') return '';
      if(prop === 'canvas') return null;
      return ctx;
    },
    set(){ return true; },
    apply(){ return ctx; },
  });
  function el(){
    return {
      style: {},
      classList: { toggle(){}, add(){}, remove(){}, contains(){ return false; } },
      dataset: {},
      innerHTML: '',
      textContent: '',
      value: '',
      className: '',
      width: 1280,
      height: 720,
      append(){},
      appendChild(c){ return c; },
      addEventListener(){},
      removeEventListener(){},
      setAttribute(){},
      getAttribute(){ return null; },
      focus(){},
      click(){},
      getContext(){ return ctx; },
    };
  }
  const sandbox = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    queueMicrotask,
    performance: { now: () => Date.now() },
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    requestAnimationFrame(){},
    cancelAnimationFrame(){},
    localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} },
    confirm(){ return false; },
    DOMMatrix: class DOMMatrix { rotateSelf(){ return this; } },
    Image: class Image {
      set src(v){ this._src = v; }
      get src(){ return this._src; }
      get width(){ return 0; }
      get height(){ return 0; }
      get naturalWidth(){ return 0; }
      get naturalHeight(){ return 0; }
    },
    document: {
      getElementById(){ return el(); },
      createElement(){ return el(); },
      querySelector(){ return el(); },
      querySelectorAll(){ return []; },
      addEventListener(){},
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  return sandbox;
}

function gameSource(){
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = html.match(/<script>\n([\s\S]*?)\n<\/script>/);
  if(!m) throw new Error('Could not find the game script in index.html');
  let src = m[1];
  const tail = "startGame('arena'); state='menu'; document.getElementById('menu').style.display='flex';\nrequestAnimationFrame(frame);";
  if(!src.includes(tail)) throw new Error('Game script tail changed; headless boot needs an update');
  src = src.replace(tail, '/* headless: autostart removed */');
  const loop = '  updatePlayer(dt);\n  for(const e of ents) if(!e.isPlayer) updateBot(e,dt);';
  if(!src.includes(loop)) throw new Error('Bot update loop changed; headless patch needs an update');
  src = src.replace(loop, '  if(!globalThis.__NETPLAY) updatePlayer(dt);\n  for(const e of ents){ if(e.human) updateHuman(e,dt); else updateBot(e,dt); }');
  const tag = "if(mode==='arena' && by && isFoe(by,s)) game.tags[by.team]++;";
  if(!src.includes(tag)) throw new Error('Arena tag line changed; headless patch needs an update');
  src = src.replace(tag, "if(mode==='arena' && by && isFoe(by,s)){ game.tags[by.team]++; if(by.human) by.tags=(by.tags||0)+1; }");
  const popup = "if(by===player && s!==player){ game.score++; popups.push({x:s.x,y:s.y-40,t:1.2,txt:'TAGGED!',c:'#ffd32a'}); }";
  if(!src.includes(popup)) throw new Error('Tag popup line changed; headless patch needs an update');
  src = src.replace(popup, "if(by && by.human && s!==by){ if(by===player) game.score++; popups.push({x:s.x,y:s.y-40,t:1.2,txt:'TAGGED!',c:'#ffd32a'}); }");
  const foundLine = "else if(player.team===2 && player.out) endGame(false,'You were found.');";
  if(!src.includes(foundLine)) throw new Error('Hide & Seek elimination line changed; headless patch needs an update');
  // One hider being found ends a solo game. Online, the match keeps going until every hider is found.
  src = src.replace(foundLine, "else if(!globalThis.__NETPLAY && player.team===2 && player.out) endGame(false,'You were found.');");
  return src + '\n' + EXTRA;
}

const EXTRA = `
globalThis.__NETPLAY = true;
function updateHuman(s, dt){
  const inp = s.input || (s.input = {});
  if(s.dead){
    if(mode === 'fort' && inp.cls && CLASSES[inp.cls]){
      s._fortCls = inp.cls;
      const guns = CLASSES[inp.cls].guns;
      s._fortGun = guns.includes(inp.gun) ? inp.gun : guns[0];
    }
    if(tacMode()) return;
    if(!s.out){ s.respawnT -= dt; if(s.respawnT <= 0) respawn(s); }
    return;
  }
  if(inp.spec){
    const mates = ents.filter(e => e !== s && !e.dead && e.team === s.team);
    if(mates.length){
      const i = mates.findIndex(e => e.nid === s._spec);
      s._spec = mates[(i + 1) % mates.length].nid;
    }
    inp.spec = false;
  }
  if(s._faceLock > 0) s._faceLock -= dt;
  else if(typeof inp.aim === 'number' && isFinite(inp.aim)) s.face = inp.aim;
  s.aiming = !!inp.aimHold && !s.frozen;
  s.walking = !!inp.walk;
  let mx = (inp.r ? 1 : 0) - (inp.l ? 1 : 0);
  let my = (inp.d ? 1 : 0) - (inp.u ? 1 : 0);
  const ml = Math.hypot(mx, my);
  if(ml){ mx /= ml; my /= ml; }
  if(inp.dash){ tryDash(s, {x:mx, y:my}); inp.dash = false; }
  const tx = (typeof inp.tx === 'number' && isFinite(inp.tx)) ? inp.tx : s.x + Math.cos(s.face) * 280;
  const ty = (typeof inp.ty === 'number' && isFinite(inp.ty)) ? inp.ty : s.y + Math.sin(s.face) * 280;
  if(inp.q){ useAbility(s, 'q', {x:tx, y:ty}); inp.q = false; }
  if(inp.e){ useAbility(s, 'e', {x:tx, y:ty}); inp.e = false; }
  moveEnt(s, mx, my, dt);
  if(inp.fire) shoot(s);
}
const __respawn = respawn;
respawn = function(s){
  const keep = (mode === 'fort' && s.human) ? { cls: s._fortCls || s.cls, gun: s._fortGun || s.gun } : null;
  __respawn(s);
  if(keep && CLASSES[keep.cls]){
    const gun = CLASSES[keep.cls].guns.includes(keep.gun) ? keep.gun : CLASSES[keep.cls].guns[0];
    applyClass(s, keep.cls, gun);
    s.healT = 0;
  }
};
function __byNet(id){ return ents.find(e => e.netId === id) || null; }
function __revive(e){
  e.dead = false; e.out = false; e.hp = e.maxHp; e.ammo = e.mag; e.vx = e.vy = 0; e.invuln = 0; e.dashT = 0;
}
function __eyeSees(b, t){
  if(!t || t.dead) return false;
  const d2 = dist2(b.x, b.y, t.x, t.y);
  const len = b.coneLen || CFG.coneLenHip;
  if(d2 < (len * 1.25) ** 2 && isLit(t.x, t.y) && (d2 <= CFG.smokeSee ** 2 || !inSmokeAt(t.x, t.y)) && wallLOS(b.x, b.y, t.x, t.y)) return true;
  if(d2 > len * len) return d2 < 55 * 55 && wallLOS(b.x, b.y, t.x, t.y);
  if(Math.abs(angDiff(b.face, Math.atan2(t.y - b.y, t.x - b.x))) > CFG.coneAngle / 2) return false;
  return lineOfSight(b.x, b.y, t.x, t.y);
}
function __deviceSees(viewer, t){
  for(const sc of scanners){
    if(sc.team !== viewer.team) continue;
    if(dist2(t.x, t.y, sc.x, sc.y) < (CFG.coneLenHip / 2) ** 2 && lineOfSight(sc.x, sc.y, t.x, t.y, true)) return true;
  }
  for(const b of boosters){
    if(b.team !== viewer.team || b.hp <= 0) continue;
    if(dist2(t.x, t.y, b.x, b.y) < CFG.boosterView ** 2 && lineOfSight(b.x, b.y, t.x, t.y, true)) return true;
  }
  return false;
}
function __teamSees(viewer, t){
  if(t === viewer) return true;
  if(!isFoe(viewer, t)) return true;
  if(viewer.dead) return false;
  for(const a of ents){
    if(a.dead || isFoe(a, viewer)) continue;
    if(__eyeSees(a, t)) return true;
  }
  return __deviceSees(viewer, t);
}
function __specEnt(viewer){
  if(!viewer || !viewer.dead) return viewer;
  const mates = ents.filter(e => e !== viewer && !e.dead && e.team === viewer.team);
  if(!mates.length) return null;
  return mates.find(e => e.nid === viewer._spec) || mates[0];
}
function __hnsBlind(viewer){
  return mode === 'hns' && game && game.hidePhase > 0 && viewer && viewer.team === 1;
}
function __fortSees(x, y){
  if(mode !== 'fort' || !game || !game.fort) return false;
  const F = game.fort;
  if(dist2(F.x, F.y, x, y) > 390 * 390) return false;
  return lineOfSight(F.x, F.y, x, y);
}
function __pointSeen(viewer, x, y){
  if(mode === 'fort' && __fortSees(x, y)) return true;
  if(mode === 'hns'){
    if(!viewer || viewer.dead || __hnsBlind(viewer)) return false;
    if(dist2(viewer.x, viewer.y, x, y) < 70 * 70) return true;
    return __eyeSees(viewer, {x:x, y:y, dead:false});
  }
  const eye = (tacMode() && viewer.dead) ? (__specEnt(viewer) || viewer) : viewer;
  if(dist2(eye.x, eye.y, x, y) < 70 * 70) return true;
  if(tacMode() && viewer.dead){
    const v = __specEnt(viewer);
    if(!v) return false;
    return __eyeSees(v, {x:x, y:y, dead:false}) || __deviceSees(v, {x:x, y:y, dead:false});
  }
  return __teamSees(viewer, {x, y, dead:false});
}
function __enemySeen(viewer, other){
  if(mode === 'fort'){
    if(!other || other.dead || !viewer) return false;
    if(!isFoe(viewer, other)) return true;
    if(!viewer.dead && __teamSees(viewer, other)) return true;
    if(viewer.dead){
      for(const a of ents){
        if(a.dead || isFoe(a, viewer)) continue;
        if(__eyeSees(a, other)) return true;
      }
      if(__deviceSees(viewer, other)) return true;
    }
    return __fortSees(other.x, other.y);
  }
  if(mode === 'hns'){
    if(!other || other.dead) return false;
    if(!isFoe(viewer, other)) return true;
    if(!viewer || viewer.dead || __hnsBlind(viewer)) return false;
    return __eyeSees(viewer, other);
  }
  if(tacMode() && viewer.dead){
    const v = __specEnt(viewer);
    if(!v) return false;
    return __eyeSees(v, other) || __deviceSees(v, other);
  }
  return __teamSees(viewer, other);
}
function __r4(n){ return Math.round(n * 10000) / 10000; }
function __r1(n){ return Math.round(n * 10) / 10; }
const __dartIds = new WeakMap();
let __dartSeq = 1, __smokeSeq = 1;
function __pack(e, full){
  const o = {
    id: e.nid, x: __r1(e.x), y: __r1(e.y), face: __r4(e.face), team: e.team, name: e.name || '',
    cls: e.cls, hp: e.hp, maxHp: e.maxHp, dead: !!e.dead, human: !!e.human,
    coneLen: e.coneLen || CFG.coneLenHip, aiming: !!e.aiming, recoil: e.recoil || 0,
    hitFlash: Math.max(0, e.hitFlash || 0), invuln: Math.max(0, e.invuln || 0),
    shieldT: e.shieldT || 0, shieldBreak: e.shieldBreak || 0, flashT: e.flashT || 0, boostT: e.boostT || 0,
    stars: e.human ? 0 : ((e.sk && e.sk.stars) || 0),
    jugg: !!e.jugg,
    enemyType: e.enemyType || null,
    radius: e.radius || 0,
  };
  if(full){
    o.gun = e.gun; o.ammo = e.ammo; o.mag = e.mag; o.q = e.q;
    o.qCd = e.qCd || 0; o.eCd = e.eCd || 0; o.dashCd = e.dashCd || 0;
    o.infT = e.infT || 0; o.qdShots = e.qdShots || 0; o.boosted = !!e.boosted;
    o.respawnT = e.dead ? Math.max(0, e.respawnT || 0) : 0;
    o.scanPulses = e.scanPulses || 0; o.burstLeft = e.burstLeft || 0;
    o.tags = e.tags || 0; o.lives = e.lives === Infinity ? null : e.lives;
    o.flag = !!e.flagC; o.out = !!e.out; o.vanish = !!e.vanish;
    o.jpts = e.jpts || 0;
  }
  if(e.locked && game && game.siteLocked) o.locked = game.siteLocked;
  return o;
}
function __assignHumans(specs){
  let n = 1;
  for(const e of ents){ e.nid = n++; e.human = false; e.netId = null; if(!e.input) e.input = null; }
  const flip = mode === 'extract' && game && game.swapped;
  (specs || []).forEach((spec, i) => {
    let team = spec.team === 1 || spec.team === 2 ? spec.team : (i === 0 ? 1 : 2);
    if(mode === 'fort') team = 1;
    if(flip) team = team === 1 ? 2 : 1;
    const e = ents.find(x => x.team === team && !x.human);
    if(!e) return;
    e.human = true;
    e.netId = spec.id;
    e.name = String(spec.name || 'Player').slice(0, 16);
    e.tags = 0;
    e.input = {};
    if(mode === 'hns'){
      e.qCd = 0; e.eCd = 0; e.dashCd = 0;
    } else {
      const cls = CLASSES[spec.cls] ? spec.cls : 'assault';
      const gun = CLASSES[cls].guns.includes(spec.gun) ? spec.gun : CLASSES[cls].guns[0];
      applyClass(e, cls, gun);
      if(mode === 'extract' || mode === 'ctf') e.lives = 1;
      if(mode === 'jugg' && e.jugg){
        e.jugg = true; e.team = 2;
        e.maxHp = CFG.juggHp; e.hp = CFG.juggHp;
        e.mag = (GUNS[e.gun] ? GUNS[e.gun].mag : 10) * 2; e.ammo = e.mag;
        e.regen = CFG.juggRegen; e.regenT = 0;
      }
      e.qCd = 0; e.eCd = 0; e.dashCd = 0;
      if(mode === 'fort'){ e._fortCls = e.cls; e._fortGun = e.gun; }
    }
  });
  if(mode === 'fort'){
    const defs = ents.filter(e => e.team === 1);
    if(!defs.some(e => e.cls === 'support')){
      const bot = defs.find(e => !e.human);
      if(bot) applyClass(bot, 'support');
    }
  }
  if(mode === 'jugg'){
    const J = ents.find(e => e.jugg);
    if(J){ game.juggName = J.name; game.msg = J.name + ' is the Juggernaut!'; game.msgT = 2.5; }
  }
  for(const e of ents) if(!e.human) e.isPlayer = false;
  const lead = ents.find(e => e.human && e.team === (youAttack && youAttack() ? 1 : (mode === 'extract' ? 2 : 1))) || ents.find(e => e.human);
  if(lead){ lead.isPlayer = true; player = lead; }
  else if(player && !player.human) player.isPlayer = false;
}
let __humanSpecs = [];
const __setupTacRound = setupTacRound;
setupTacRound = function(half){
  __setupTacRound(half);
  if(__humanSpecs.length) __assignHumans(__humanSpecs);
};
const __endRound = endRound;
endRound = function(winnerTeam, why){
  __endRound(winnerTeam, why);
  game.sideWins = game.sideWins || {1:0, 2:0};
  if(winnerTeam === 1 || winnerTeam === 2) game.sideWins[winnerTeam]++;
  game.matchOver = game.sideWins[1] >= TAC.winRounds || game.sideWins[2] >= TAC.winRounds;
  game.lastWhy = why || '';
  game.lastWinner = winnerTeam;
};
playerSiteChoice = function(){
  let focus = artifact && artifact.carrier && artifact.carrier.human && artifact.carrier.team === 1 && !artifact.carrier.dead ? artifact.carrier : null;
  if(!focus) focus = ents.find(e => e.human && e.team === 1 && !e.dead);
  if(!focus || !zone.B) return null;
  if(!zone.C) return 'B';
  const dB = Math.hypot(focus.x - zone.B.x, focus.y - zone.B.y);
  const dC = Math.hypot(focus.x - zone.C.x, focus.y - zone.C.y);
  if(artifact && artifact.carrier === focus) return dB <= dC ? 'B' : 'C';
  if(Math.abs(dB - dC) < 220) return null;
  return dB < dC ? 'B' : 'C';
};
function __xmsg(viewer){
  const sw = game.sideWins || {1:0, 2:0};
  if(game.roundPhase === 'inter'){
    const w = game.lastWinner;
    const tag = w === 0 ? 'ROUND DRAW' : w === viewer.team ? 'ROUND WON' : 'ROUND LOST';
    return tag + '   ' + sw[viewer.team] + ' - ' + sw[3 - viewer.team] + (game.lastWhy ? '   ·   ' + game.lastWhy : '');
  }
  if(game.siteLocked) return 'SITE ' + game.siteLocked + ' LOCKED. Attackers inside cannot leave. Hold 10 seconds.';
  if(artifact && artifact.carrier){
    if(artifact.carrier === viewer) return 'You have the artifact. Carry it into B or C.';
    if(artifact.carrier.team === viewer.team) return artifact.carrier.name + ' has the artifact.';
    return 'The enemy has the artifact.';
  }
  if(artifact && artifact.home) return 'The artifact is at A. Attackers take it to B or C.';
  return 'The artifact is on the ground.';
}
function __cmsg(viewer){
  const sw = game.sideWins || {1:0, 2:0};
  if(game.roundPhase === 'inter'){
    const w = game.lastWinner;
    const tag = w === 0 ? 'ROUND DRAW' : w === viewer.team ? 'ROUND WON' : 'ROUND LOST';
    return tag + '   ' + sw[viewer.team] + ' - ' + sw[3 - viewer.team] + (game.lastWhy ? '   ·   ' + game.lastWhy : '');
  }
  if(game.hold && game.hold.running){
    if(game.hold.team === viewer.team) return 'Your team has the enemy flag in your camp. Hold it for 10 seconds.';
    return 'The enemy has a flag in their camp. Stop them before the 10 seconds run out.';
  }
  const en = game.flags && game.flags[3 - viewer.team];
  if(en && en.carrier === viewer) return 'You have the enemy flag. Bring it into your camp and hold it there.';
  return 'Steal the enemy flag, bring it to your camp, and hold it for 10 seconds.';
}
function __packFlag(F, viewer){
  const carrier = F.carrier && !F.carrier.dead ? F.carrier : null;
  const seen = carrier ? (carrier === viewer || __enemySeen(viewer, carrier)) : __pointSeen(viewer, F.x, F.y);
  return {
    team: F.team,
    atHome: !!F.atHome && !carrier,
    hidden: !seen,
    x: seen ? __r1(F.x) : null,
    y: seen ? __r1(F.y) : null,
    carrier: seen && carrier ? carrier.nid : null,
    carrierTeam: carrier ? carrier.team : 0,
  };
}
function __cells(){
  return openCells.filter(c => !mapReach || mapReach[c[1] * GW + c[0]]);
}
function __pair(minD, maxD, needLOS){
  const cells = __cells();
  for(let n = 0; n < 5000; n++){
    const a = cells[(Math.random() * cells.length) | 0];
    const b = cells[(Math.random() * cells.length) | 0];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if(d < minD || d > maxD) continue;
    const ax = (a[0] + .5) * T, ay = (a[1] + .5) * T, bx = (b[0] + .5) * T, by = (b[1] + .5) * T;
    const wall = wallLOS(ax, ay, bx, by);
    const los = lineOfSight(ax, ay, bx, by);
    if(needLOS === 'wall' && wall) continue;
    if(needLOS === true && !los) continue;
    if(needLOS === false && los) continue;
    return {ax, ay, bx, by};
  }
  return null;
}
function __putPair(p){
  const hs = ents.filter(e => e.human);
  if(hs.length < 2 || !p) return false;
  __revive(hs[0]); __revive(hs[1]);
  hs[0].x = p.ax; hs[0].y = p.ay; hs[0].face = Math.atan2(p.by - p.ay, p.bx - p.ax);
  hs[1].x = p.bx; hs[1].y = p.by; hs[1].face = Math.atan2(p.ay - p.by, p.ax - p.bx);
  if(mode === 'hns'){
    hs[0]._faceLock = 2; hs[1]._faceLock = 2;
    if(hs[0].input) hs[0].input.aim = hs[0].face;
    if(hs[1].input) hs[1].input.aim = hs[1].face;
  }
  for(const e of ents) if(!e.human){ e.frozen = true; e.vx = e.vy = 0; }
  return true;
}
globalThis.__api = {
  begin(opts){
    const map = (opts && MAPS[opts.map]) ? opts.map : 'woods';
    const modeName = opts && (opts.mode === 'extract' || opts.mode === 'ctf' || opts.mode === 'hns' || opts.mode === 'jugg' || opts.mode === 'fort') ? opts.mode : 'arena';
    selMap = map;
    if(curMap !== map) loadMap(map);
    const specs = (opts && opts.humans) || [];
    __humanSpecs = specs;
    startGame(modeName, modeName === 'extract' ? 'atk' : undefined);
    game.sideWins = {1:0, 2:0};
    if(!ents.some(e => e.human)) __assignHumans(specs);
    game._spawn = ents.map(e => ({id:e.nid, x:e.x, y:e.y}));
    return {map: curMap, mode: mode, humans: ents.filter(e => e.human).map(e => ({id:e.netId, nid:e.nid, team:e.team, name:e.name}))};
  },
  step(dt){
    if(!game || game.over) return;
    update(dt);
  },
  input(id, m){
    const e = __byNet(id);
    if(!e) return;
    const prev = e.input || {};
    e.input = {
      u: !!m.u, d: !!m.d, l: !!m.l, r: !!m.r,
      aim: typeof m.aim === 'number' && isFinite(m.aim) ? m.aim : e.face,
      aimHold: !!m.aimHold, fire: !!m.fire,
      dash: !!m.dash || !!prev.dash,
      q: !!m.q || !!prev.q,
      e: !!m.e || !!prev.e,
      spec: !!m.spec || !!prev.spec,
      walk: !!m.walk,
      tx: m.tx, ty: m.ty,
      cls: typeof m.cls === 'string' ? m.cls : '',
      gun: typeof m.gun === 'string' ? m.gun : '',
    };
  },
  release(id){
    const e = __byNet(id);
    if(!e) return;
    e.human = false; e.netId = null; e.input = null; e.isPlayer = false; e.frozen = false;
  },
  snapshot(id){
    const viewer = __byNet(id);
    if(!viewer || !game) return null;
    const mine = viewer.team, them = mine === 1 ? 2 : 1;
    const tags = game._lockedTags || game.tags || {1:0, 2:0};
    let result = null;
    if(game.over && mode === 'hns'){
      const left = ents.filter(e => e.team === 2 && !e.out).length;
      const seeker = ents.find(e => e.team === 1);
      const why = left === 0 ? 'found' : (seeker && seeker.out ? 'lives' : 'time');
      const win = why === 'found' ? mine === 1 : mine === 2;
      const sub = why === 'found'
        ? (mine === 1 ? 'You found every hider!' : 'The Seeker found everyone.')
        : why === 'lives'
          ? (mine === 2 ? 'The Seeker ran out of lives!' : 'You ran out of lives.')
          : ("Time's up, " + left + ' hiders survived!');
      result = { win, draw: false, title: win ? 'VICTORY' : 'DEFEAT', sub };
    } else if(game.over && mode === 'jugg'){
      let best = 0;
      for(const e of ents) best = Math.max(best, e.jpts || 0);
      const top = ents.filter(e => (e.jpts || 0) === best);
      const mine = viewer.jpts || 0;
      const win = mine === best && top.length === 1;
      const draw = mine === best && top.length > 1;
      const names = top.filter(e => e !== viewer).map(e => e.name).join(', ');
      const sub = win
        ? ('You won with ' + best + ' points!')
        : draw
          ? ('Tied for first on ' + best + ' points with ' + names + '.')
          : ((top[0] ? top[0].name : 'Someone') + ' won with ' + best + ' points. You scored ' + mine + '.');
      result = { win: win, draw: draw, title: draw ? 'DRAW' : (win ? 'VICTORY' : 'DEFEAT'), sub: sub };
    } else if(game.over && mode === 'fort'){
      const F = game.fort || { wave: 1 };
      const tSec = Math.max(0, Math.floor(game.time || 0));
      const survived = Math.floor(tSec / 60) + ':' + String(tSec % 60).padStart(2, '0');
      result = {
        win: false, draw: false, title: 'FORT FALLEN',
        sub: 'Fort fell on Wave ' + (F.wave || 1) + ' — Survived ' + survived + ' (' + (viewer.tags || 0) + ' tags)',
      };
    } else if(game.over && (mode === 'extract' || mode === 'ctf')){
      const sw = game.sideWins || {1:0, 2:0};
      const win = sw[mine] > sw[them];
      const draw = sw[mine] === sw[them];
      result = {
        win, draw,
        title: draw ? 'DRAW' : (win ? 'VICTORY' : 'DEFEAT'),
        sub: (win ? 'Your team' : 'The enemy') + ' won the match ' + sw[mine] + '-' + sw[them] + '. First to ' + TAC.winRounds + ' rounds.',
      };
    } else if(game.over){
      if(!game._lockedTags) game._lockedTags = {1: game.tags[1], 2: game.tags[2]};
      const a = game._lockedTags[mine], b = game._lockedTags[them];
      const win = a > b, draw = a === b;
      result = {
        win, draw,
        title: draw ? 'DRAW' : (win ? 'VICTORY' : 'DEFEAT'),
        sub: draw ? ('Draw, ' + a + ' to ' + b + '.') : (win ? ('Your team won ' + a + ' to ' + b + '.') : ('The other team won ' + b + ' to ' + a + '.')),
      };
    }
    const you = __pack(viewer, true);
    const list = [];
    for(const e of ents){
      if(e === viewer || e.dead) continue;
      if(!__enemySeen(viewer, e)) continue;
      list.push(__pack(e, false));
    }
    const dartsOut = [];
    for(const d of darts){
      const own = d.owner === viewer;
      if(!own && !__pointSeen(viewer, d.x, d.y)) continue;
      let did = __dartIds.get(d);
      if(!did){ did = __dartSeq++; __dartIds.set(d, did); }
      dartsOut.push({id:did, x:__r1(d.x), y:__r1(d.y), z:__r1(d.z||0), a:__r4(d.a||0), fly:d.state==='fly'});
    }
    const smokesOut = [];
    for(const s of smokes){
      if(!s.gas){
        let seen = __pointSeen(viewer, s.x, s.y) || dist2(viewer.x, viewer.y, s.x, s.y) < (s.r || 0) ** 2;
        if(!seen && mode !== 'hns'){
          for(const a of ents){
            if(a.dead || isFoe(a, viewer)) continue;
            if(dist2(a.x, a.y, s.x, s.y) < (s.r || 0) ** 2 || __eyeSees(a, s)){ seen = true; break; }
          }
        }
        if(!seen) continue;
      }
      if(!s._sid) s._sid = __smokeSeq++;
      smokesOut.push({id:s._sid, x:__r1(s.x), y:__r1(s.y), r:__r1(s.r||0), t:s.t||0, alpha:s.alpha==null?1:s.alpha, gas:!!s.gas});
    }
    const pickOut = [];
    for(const p of pickups) if(__pointSeen(viewer, p.x, p.y)) pickOut.push({x:__r1(p.x), y:__r1(p.y), a:p.a||0});
    const grenOut = [];
    for(const g of grenades){
      if(g.owner !== viewer && !__pointSeen(viewer, g.x, g.y)) continue;
      grenOut.push({x:__r1(g.x), y:__r1(g.y), h:__r1(g.h||0)});
    }
    function devs(arr, teamOnly){
      const o = [];
      for(const sc of arr){
        if(sc.team === viewer.team || __pointSeen(viewer, sc.x, sc.y)){
          if(teamOnly && sc.team !== viewer.team && !__pointSeen(viewer, sc.x, sc.y)) continue;
          o.push({x:__r1(sc.x), y:__r1(sc.y), team:sc.team, hp:sc.hp, t:sc.t||0, hitT:sc.hitT||0});
        }
      }
      return o;
    }
    const soundsOut = [];
    for(const s of sounds){
      if(s.src && !isFoe(s.src, viewer)) continue;
      const d = Math.hypot(s.x - viewer.x, s.y - viewer.y);
      if(d > s.range || d < 1) continue;
      soundsOut.push({ang:__r4(Math.atan2(s.y - viewer.y, s.x - viewer.x)), dist:__r1(d), type:s.type, t:s.t||0, range:s.range});
    }
    const pops = [];
    for(const p of popups){
      if(mode === 'hns'){ if(!__pointSeen(viewer, p.x, p.y)) continue; }
      else if(!__pointSeen(viewer, p.x, p.y) && dist2(viewer.x, viewer.y, p.x, p.y) > 90 * 90) continue;
      pops.push({x:__r1(p.x), y:__r1(p.y), t:p.t, txt:p.txt, c:p.c});
    }
    let extract = null;
    if(mode === 'extract' && artifact){
      const carrier = artifact.carrier;
      const carrierSeen = !!(carrier && __enemySeen(viewer, carrier));
      const spec = viewer.dead ? __specEnt(viewer) : null;
      extract = {
        round: game.round || 1,
        phase: game.roundPhase || 'play',
        phaseT: game.phaseT || 0,
        swapped: !!game.swapped,
        matchOver: !!game.matchOver,
        wins: game.sideWins || {1:0, 2:0},
        siteLocked: game.siteLocked || null,
        atkSite: game.atkSite || null,
        hold: game.hold ? { t: game.hold.t || 0, running: !!game.hold.running, site: game.siteLocked || null } : null,
        msg: __xmsg(viewer),
        msgT: game.roundPhase === 'inter' ? (game.phaseT || 2) : 2,
        spec: spec ? spec.nid : null,
        artifact: {
          x: carrierSeen || !carrier ? __r1(artifact.x) : null,
          y: carrierSeen || !carrier ? __r1(artifact.y) : null,
          home: !!artifact.home,
          hidden: !!(carrier && !carrierSeen),
          carrier: carrierSeen ? carrier.nid : null,
          carrierTeam: carrier ? carrier.team : 0,
        },
      };
    }
    return {
      map: curMap, mode: mode, time: game.time, limit: game.limit, tagGoal: game.tagGoal,
      tags: {1: tags[1] || 0, 2: tags[2] || 0}, over: !!game.over, result,
      you, ents: list, darts: dartsOut, smokes: smokesOut, pickups: pickOut, grenades: grenOut,
      scanners: devs(scanners), boosters: devs(boosters), cares: devs(cares),
      sounds: soundsOut, popups: pops, extract: extract,
      ctf: (mode === 'ctf' && game.flags) ? {
        round: game.round || 1,
        phase: game.roundPhase || 'play',
        phaseT: game.phaseT || 0,
        swapped: !!game.swapped,
        matchOver: !!game.matchOver,
        wins: game.sideWins || {1:0, 2:0},
        hold: game.hold ? { t: game.hold.t || 0, running: !!game.hold.running, team: game.hold.team, flag: game.hold.flag } : null,
        msg: __cmsg(viewer),
        spec: viewer.dead && __specEnt(viewer) ? __specEnt(viewer).nid : null,
        caps: [1, 2].map(t => { const c = game.capZ && game.capZ[t]; return c ? { x: __r1(c.x), y: __r1(c.y), r: c.r || 90 } : null; }),
        flags: [1, 2].map(t => __packFlag(game.flags[t], viewer)),
      } : null,
      hns: mode === 'hns' ? {
        hidePhase: Math.max(0, game.hidePhase || 0),
        hidersLeft: ents.filter(e => e.team === 2 && !e.out).length,
        seekerLives: Math.max(0, (ents.find(e => e.team === 1) || {lives:0}).lives || 0),
        msg: game.msgT > 0 ? (game.msg || '') : '',
      } : null,
      jugg: mode === 'jugg' ? {
        goal: game.goal || 15,
        name: (ents.find(e => e.jugg) || {name:''}).name || '',
        msg: (game.msgT > 0) ? (viewer.jugg ? 'You are the JUGGERNAUT!' : (((ents.find(e => e.jugg) || {name:'Someone'}).name || 'Someone') + ' is the Juggernaut!')) : '',
        board: ents.map(e => ({ name: e.name || '', jpts: e.jpts || 0, jugg: !!e.jugg, you: e === viewer })),
      } : null,
      fort: (mode === 'fort' && game.fort) ? {
        x: __r1(game.fort.x), y: __r1(game.fort.y),
        hp: game.fort.hp, maxHp: game.fort.maxHp, hitFlash: Math.max(0, game.fort.hitFlash || 0),
        wave: game.fort.wave || 1,
        enemies: ents.filter(e => e.team === 2 && !e.dead).length,
        msg: game.msgT > 0 ? (game.msg || '') : '',
        roster: ents.filter(e => e.team === 1).map(e => ({
          name: e.name || '', cls: e.cls || '', hp: e.dead ? 0 : e.hp, maxHp: e.maxHp,
          dead: !!e.dead, respawnT: e.dead ? Math.max(0, e.respawnT || 0) : 0, you: e === viewer,
        })),
      } : null,
    };
  },
  summary(){
    const spawn = new Map((game._spawn || []).map(s => [s.id, s]));
    return ents.map(e => {
      const s = spawn.get(e.nid);
      return {id:e.nid, netId:e.netId || null, human:!!e.human, team:e.team, name:e.name, dead:!!e.dead, hp:e.hp,
        x:e.x, y:e.y, moved: s ? Math.hypot(e.x - s.x, e.y - s.y) > 20 : false, tags:e.tags||0, cls:e.cls, q:e.q};
    });
  },
  consts(){
    return {smokeSee:CFG.smokeSee, rifle:GUNS.rifle.delay, burst:GUNS.burst.delay, smg:GUNS.smg.delay,
      classes:Object.keys(CLASSES), qd:QS.quickdraw && QS.quickdraw.cd};
  },
  place(id, x, y, face){
    const e = __byNet(id); if(!e) return;
    __revive(e); e.x = x; e.y = y; if(typeof face === 'number') e.face = face;
  },
  freezeBots(){ for(const e of ents) if(!e.human){ e.frozen = true; e.vx = e.vy = 0; } },
  meet(){ return __putPair(__pair(6, 12, true)); },
  meetClose(){ return __putPair(__pair(1.2, 1.7, true)); },
  separate(){ return __putPair(__pair(4, 14, 'wall')); },
  parkBots(){
    for(const e of ents) if(!e.human){ e.dead = true; e.out = true; e.frozen = true; e.vx = e.vy = 0; }
    scanners.length = 0; boosters.length = 0;
  },
  smokeBetween(a, b){
    const B = __byNet(b); if(!B) return;
    // Cloud on the target. Past 2 tiles this blocks cones and the lit-target shortcut.
    smokes.push({x:B.x, y:B.y, r:CFG.smokeR, t:1, alpha:1, gas:false, puffs:[]});
  },
  clearSmoke(){ for(let i = smokes.length - 1; i >= 0; i--) if(!smokes[i].gas) smokes.splice(i, 1); },
  sees(viewerId, otherId){
    const snap = globalThis.__api.snapshot(viewerId);
    const other = __byNet(otherId);
    if(!snap || !other) return false;
    return snap.ents.some(e => e.id === other.nid);
  },
  dist(a, b){ const A = __byNet(a), B = __byNet(b); return A && B ? Math.hypot(A.x-B.x, A.y-B.y) : 0; },
  aimAt(from, to){ const A = __byNet(from), B = __byNet(to); return A && B ? Math.atan2(B.y-A.y, B.x-A.x) : 0; },
  hp(id){ const e = __byNet(id); return e ? e.hp : null; },
  tags(id){ const e = __byNet(id); return e ? (e.tags||0) : 0; },
  dartInfo(){ return darts.map(d => ({dmg:d.dmg||1, free:!!d.free, state:d.state})); },
  over(){ return !!(game && game.over); },
  humans(){
    return ents.filter(e => e.human).map(e => ({ id: e.netId, name: e.name, team: e.team, x: e.x, y: e.y, hp: e.hp, dead: !!e.dead }));
  },
  extract(){
    if(mode !== 'extract' || !game) return null;
    return {
      site: game.siteLocked || null,
      hold: game.hold ? { t: game.hold.t || 0, running: !!game.hold.running } : null,
      carrier: artifact && artifact.carrier ? artifact.carrier.netId : null,
      round: game.round || 1,
      wins: game.sideWins || {1:0, 2:0},
      counts: {1: ents.filter(e => e.team === 1).length, 2: ents.filter(e => e.team === 2).length},
    };
  },
  fort(){
    if(mode !== 'fort' || !game || !game.fort) return null;
    const F = game.fort;
    return {
      hp: F.hp, maxHp: F.maxHp, wave: F.wave || 0, waveTotal: F.waveTotal || 0, defenders: F.defenders,
      x: F.x, y: F.y, over: !!game.over,
      counts: {1: ents.filter(e => e.team === 1).length, 2: ents.filter(e => e.team === 2 && !e.dead).length},
      humans: ents.filter(e => e.human).map(e => ({ id: e.netId, team: e.team, cls: e.cls, gun: e.gun, name: e.name })),
    };
  },
  hurtFort(n){
    damageFortPoint(n || 1, null);
    return game && game.fort ? game.fort.hp : null;
  },
  ko(id){
    const e = __byNet(id);
    if(!e || e.dead) return false;
    e.hp = 1; e.invuln = 0;
    const by = ents.find(x => isFoe(x, e) && !x.dead) || { team: e.team === 1 ? 2 : 1, dead: false, hp: 3, maxHp: 3, cls: 'assault', x: e.x, y: e.y };
    hit(e, by, 1);
    return !!e.dead;
  },
  fortSmoke(){
    if(mode !== 'fort' || !game || !game.fort) return null;
    const F = game.fort;
    const h = ents.find(e => e.human);
    const foe = ents.find(e => e.team === 2 && !e.dead);
    if(!h || !foe) return null;
    __revive(h);
    h.x = F.x; h.y = F.y; h.face = 0; h.vx = h.vy = 0;
    const bot = ents.find(e => e.team === 1 && !e.human);
    if(bot){ __revive(bot); bot.x = F.x; bot.y = F.y - 20; bot.face = 0; bot.frozen = true; bot.vx = bot.vy = 0; }
    for(const e of ents) if(e.team === 2 && e !== foe){ e.dead = true; e.out = true; e._fortCounted = true; }
    for(let i = smokes.length - 1; i >= 0; i--) if(!smokes[i].gas) smokes.splice(i, 1);
    __revive(foe);
    foe.frozen = true; foe.vx = foe.vy = 0;
    foe.x = F.x + 160; foe.y = F.y;
    smokes.push({ x: foe.x, y: foe.y, r: CFG.smokeR, t: 1, alpha: 1, gas: false, puffs: [] });
    const far = __enemySeen(h, foe);
    foe.x = F.x + 70; foe.y = F.y;
    smokes[smokes.length - 1].x = foe.x;
    smokes[smokes.length - 1].y = foe.y;
    const near = __enemySeen(h, foe);
    return { far: far, near: near };
  },
  plantFort(){
    if(mode !== 'fort' || !game || !game.fort) return false;
    const F = game.fort;
    const hs = ents.filter(e => e.human);
    if(!hs.length) return false;
    for(const h of hs){ __revive(h); h.vx = h.vy = 0; h.frozen = false; }
    hs[0].x = F.x - 36; hs[0].y = F.y; hs[0].face = -Math.PI / 2;
    if(hs[1]){ hs[1].x = F.x + 36; hs[1].y = F.y; hs[1].face = -Math.PI / 2; }
    for(const h of hs){ h._faceLock = 1e9; if(h.input) h.input.aim = h.face; }
    const bot = ents.find(e => e.team === 1 && !e.human);
    const watch = hs.slice();
    if(bot){
      __revive(bot);
      bot.x = F.x; bot.y = F.y - 70; bot.face = -Math.PI / 2; bot.frozen = true; bot.vx = bot.vy = 0;
      watch.push(bot);
    }
    const foes = ents.filter(e => e.team === 2 && !e.dead);
    if(!foes.length) return false;
    for(const e of foes){ e.frozen = true; e.vx = e.vy = 0; }
    const cells = __cells();
    let best = null, bd = 1e9;
    for(const c of cells){
      const x = (c[0] + .5) * T, y = (c[1] + .5) * T;
      const d = Math.hypot(x - F.x, y - F.y);
      if(d < 70 || d > 900 || d >= bd) continue;
      if(lineOfSight(F.x, F.y, x, y)) continue;
      let seen = false;
      for(const v of watch){
        if(__eyeSees(v, { x: x, y: y, dead: false })){ seen = true; break; }
      }
      if(seen) continue;
      best = { x: x, y: y }; bd = d;
    }
    if(!best) return false;
    const probe = foes[0];
    __revive(probe);
    probe.x = best.x; probe.y = best.y; probe.frozen = true; probe._probe = true; probe.name = 'Raider';
    for(const e of foes) if(e !== probe){ e.dead = true; e.out = true; e._fortCounted = true; }
    game._probe = probe.nid;
    return true;
  },
  revealFort(){
    if(mode !== 'fort' || !game || !game.fort) return false;
    const F = game.fort;
    const probe = ents.find(e => e._probe);
    const h = ents.find(e => e.human && !e.dead) || ents.find(e => e.human);
    if(!probe || !h) return false;
    __revive(probe);
    probe.frozen = true; probe.out = false; probe._fortCounted = false;
    const face = h.face || -Math.PI / 2;
    const spots = [];
    for(const dist of [120, 160, 200, 80]) spots.push({ x: h.x + Math.cos(face) * dist, y: h.y + Math.sin(face) * dist });
    spots.push({ x: F.x, y: F.y - 110 }, { x: F.x, y: F.y + 110 });
    for(const s of spots){
      if(pointInWall(s.x, s.y)) continue;
      probe.x = s.x; probe.y = s.y;
      if(__enemySeen(h, probe)) return true;
    }
    return __enemySeen(h, probe);
  },
  jugg(){
    if(mode !== 'jugg' || !game) return null;
    const J = ents.find(e => e.jugg && !e.dead) || ents.find(e => e.jugg);
    return {
      goal: game.goal || 15,
      limit: game.limit,
      time: game.time,
      over: !!game.over,
      name: J ? J.name : '',
      id: J && J.netId ? J.netId : null,
      hp: J ? J.hp : 0,
      maxHp: J ? J.maxHp : 0,
      mag: J ? J.mag : 0,
      ammo: J ? J.ammo : 0,
      regen: J ? (J.regen || 0) : 0,
      fireDelay: J ? J.fireDelay : 0,
      counts: {1: ents.filter(e => e.team === 1).length, 2: ents.filter(e => e.team === 2).length},
      living: ents.filter(e => e.jugg && !e.dead).length,
      points: ents.filter(e => e.human).map(e => ({ id: e.netId, name: e.name, jpts: e.jpts || 0, jugg: !!e.jugg, team: e.team, hp: e.hp, maxHp: e.maxHp, mag: e.mag })),
    };
  },
  hns(){
    if(mode !== 'hns' || !game) return null;
    const seeker = ents.find(e => e.team === 1);
    return {
      hidePhase: game.hidePhase || 0,
      hidersLeft: ents.filter(e => e.team === 2 && !e.out).length,
      seekerLives: seeker ? seeker.lives : 0,
      seekerFrozen: !!(seeker && seeker.frozen),
      counts: {1: ents.filter(e => e.team === 1).length, 2: ents.filter(e => e.team === 2).length},
    };
  },
  loadout(id){
    const e = __byNet(id);
    if(!e) return null;
    return {
      team: e.team, mag: e.mag, ammo: e.ammo, lives: e.lives, hp: e.hp, maxHp: e.maxHp,
      fireDelay: e.fireDelay, coneMul: e.coneMul, regen: e.regen || 0, vanish: !!e.vanish, frozen: !!e.frozen,
      jugg: !!e.jugg, jpts: e.jpts || 0,
    };
  },
  ctf(){
    if(mode !== 'ctf' || !game || !game.flags) return null;
    return {
      hold: game.hold ? { t: game.hold.t || 0, running: !!game.hold.running, team: game.hold.team, flag: game.hold.flag } : null,
      counts: {1: ents.filter(e => e.team === 1).length, 2: ents.filter(e => e.team === 2).length},
      carrier: game.flags[2] && game.flags[2].carrier ? game.flags[2].carrier.netId : null,
    };
  },
  plantCtf(){
    if(mode !== 'ctf' || !game.flags || !game.capZ || !game.capZ[1]) return false;
    const atk = ents.find(e => e.human && e.team === 1 && !e.dead);
    const def = ents.find(e => e.human && e.team === 2 && !e.dead);
    if(!atk || !def) return false;
    for(const e of ents) if(!e.human){ e.dead = true; e.out = true; e.frozen = true; e.vx = e.vy = 0; }
    const cap = game.capZ[1];
    const F = game.flags[2];
    atk.x = cap.x; atk.y = cap.y; atk.vx = atk.vy = 0; atk.dead = false; atk.hp = atk.maxHp;
    F.carrier = atk; F.atHome = false; F.x = atk.x; F.y = atk.y; F.dropT = 0;
    atk.flagC = F;
    const cells = __cells();
    let spot = null;
    for(let n = 0; n < 5000 && !spot; n++){
      const c = cells[(Math.random() * cells.length) | 0];
      const x = (c[0] + .5) * T, y = (c[1] + .5) * T;
      if(Math.hypot(x - atk.x, y - atk.y) < 10 * T) continue;
      if(wallLOS(atk.x, atk.y, x, y)) continue;
      let seen = false;
      for(const e of ents){
        if(e.dead || e.team !== 1) continue;
        if(__eyeSees(e, {x:x, y:y, dead:false})){ seen = true; break; }
      }
      if(!seen) spot = {x:x, y:y};
    }
    if(!spot) return false;
    def.x = spot.x; def.y = spot.y; def.vx = def.vy = 0; def.face = 0;
    return true;
  },
  plantExtract(){
    if(mode !== 'extract' || !zone || !zone.B) return false;
    const atk = ents.find(e => e.human && e.team === 1 && !e.dead);
    const def = ents.find(e => e.human && e.team === 2 && !e.dead);
    if(!atk) return false;
    for(const e of ents) if(!e.human){ e.dead = true; e.out = true; e.frozen = true; e.vx = e.vy = 0; }
    atk.x = zone.B.x; atk.y = zone.B.y; atk.vx = atk.vy = 0; atk.dead = false; atk.hp = atk.maxHp;
    artifact.carrier = atk; artifact.home = false; artifact.x = atk.x; artifact.y = atk.y;
    if(def){
      const cells = __cells();
      let spot = null;
      for(let n = 0; n < 5000 && !spot; n++){
        const c = cells[(Math.random() * cells.length) | 0];
        const x = (c[0] + .5) * T, y = (c[1] + .5) * T;
        if(Math.hypot(x - atk.x, y - atk.y) < 10 * T) continue;
        if(wallLOS(atk.x, atk.y, x, y)) continue;
        let seen = false;
        for(const e of ents){
          if(e.dead || e.team !== 1) continue;
          if(__eyeSees(e, {x:x, y:y, dead:false})){ seen = true; break; }
        }
        if(!seen) spot = {x:x, y:y};
      }
      if(!spot) return false;
      def.x = spot.x; def.y = spot.y; def.vx = def.vy = 0; def.face = 0;
    }
    return true;
  },
};
`;

let compiled = null;
function compile(){
  if(!compiled) compiled = new vm.Script(gameSource(), { filename: 'dart-sim.js' });
  return compiled;
}

function createWorld(){
  const sandbox = makeCtx();
  vm.createContext(sandbox);
  compile().runInContext(sandbox);
  if(!sandbox.__api) throw new Error('Sim failed to export __api');
  return sandbox.__api;
}

module.exports = { createWorld, ROOT };
