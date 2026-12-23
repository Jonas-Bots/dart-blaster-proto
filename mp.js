'use strict';
// Online Arena. The server is authoritative; this file only sends input and draws snapshots.
(function(){
  const D = window.DART;
  if(!D) return;
  const NET = window.NET = { ownsSim: false, code: '', edge: { q: false, e: false, dash: false } };
  let ws = null;
  let shownOver = false;
  const entPool = new Map();
  const dartPool = new Map();
  const smokePuffs = new Map();
  let lastHumans = null;
  const stats = { rtts: [], snaps: [], frames: [], stutter: [] };
  const drawPrev = new Map();
  let pingAcc = 0;
  let pingSeq = 0;
  let sim = null;
  NET.linkName = 'off';
  NET.linkCustom = { delay: 40, jitter: 15, loss: 1 };
  NET.lastN = 0;
  NET.wantSim = false;

  function $(id){ return document.getElementById(id); }
  function linkApi(){ return window.DART_LINK || null; }
  function activeProfile(){
    const L = linkApi();
    if(!L || NET.linkName === 'off') return null;
    if(NET.linkName === 'custom'){
      return L.normalize({
        delay: NET.linkCustom.delay, jitter: NET.linkCustom.jitter,
        loss: (Number(NET.linkCustom.loss) || 0) / 100, label: 'Custom',
      });
    }
    return L.normalize(L.PRESETS[NET.linkName] || null);
  }
  function sendRaw(sock, obj){
    if(!sock || sock.readyState !== 1) return;
    const data = JSON.stringify(obj);
    const go = function(){ try { if(sock.readyState === 1) sock.send(data); } catch(e){} };
    const L = linkApi();
    if(!L){ go(); return; }
    L.deliver(activeProfile(), go);
  }
  function takeMessage(raw, fn){
    const go = function(){
      let m; try { m = JSON.parse(raw); } catch(e){ return; }
      fn(m);
    };
    const L = linkApi();
    if(!L){ go(); return; }
    L.deliver(activeProfile(), go);
  }
  function pruneStats(now){
    const cut = now - 4000;
    stats.rtts = stats.rtts.filter(function(s){ return s.t >= cut; });
    stats.snaps = stats.snaps.filter(function(t){ return t >= cut; });
    stats.frames = stats.frames.filter(function(t){ return t >= cut; });
    stats.stutter = stats.stutter.filter(function(s){ return s.t >= cut; });
  }
  function defaultServer(){
    if(location.protocol === 'file:' || /(^|\.)github\.io$/.test(location.hostname)) return 'ws://127.0.0.1:8787';
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  }
  function status(text){
    NET._status = text || '';
    const el = $('netStatus');
    if(!el) return;
    const extra = NET.failNote || '';
    el.textContent = extra ? ((NET._status ? NET._status + ' ' : '') + extra) : NET._status;
  }
  NET.refreshStatus = function(){
    if(NET.lobby) renderLobby(NET.lobby);
    else status(NET._status || '');
  };
  function useP2P(){ return !!(window.DART_P2P && DART_P2P.available()); }
  function kit(){
    return {
      name: ($('netName').value || '').trim(),
      cls: D.playerClass,
      gun: D.playerGun,
      map: D.selMap,
    };
  }
  NET.poke = function(k){ NET.edge[k] = true; };
  function stopSim(){
    if(!sim) return;
    if(sim.timer) clearInterval(sim.timer);
    if(sim.teamTimer) clearInterval(sim.teamTimer);
    const s = sim.sock;
    sim = null;
    try { if(s) s.close(); } catch(e){}
    const btn = $('netSim');
    if(btn){ btn.disabled = false; btn.textContent = 'Add simulated player'; }
  }
  let sockEpoch = 0;
  NET.leave = function(){
    sockEpoch++;
    NET.ownsSim = false;
    NET.code = '';
    NET.wantSim = false;
    shownOver = false;
    stopSim();
    showDoor();
    if(ws){ const s = ws; ws = null; try { s.close(); } catch(e){} }
  };
  function bindGameSock(sock){
    const token = sockEpoch;
    sock.onmessage = function(ev){
      if(token !== sockEpoch || ws !== sock) return;
      takeMessage(ev.data, function(m){
        if(token !== sockEpoch || ws !== sock) return;
        onMsg(m);
      });
    };
  }

  function connect(sendHello){
    stopSim();
    if(ws){ try { ws.close(); } catch(e){} ws = null; }
    NET.ownsSim = false;
    shownOver = false;
    if(useP2P()){
      const role = NET._role || 'guest';
      const k = kit();
      const sock = DART_P2P.open(role, {
        name: k.name || (role === 'host' ? 'Host' : 'Guest'),
        code: role === 'host' ? '' : ($('netCode').value || ''),
      });
      ws = sock;
      status(role === 'host' ? 'Opening the lobby…' : 'Connecting to the host…');
      sock.onopen = function(){ try { initAudio(); } catch(e){} sendHello(sock); };
      sock.onerror = function(){};
      sock.onclose = function(){
        if(ws !== sock) return;
        ws = null;
        if(NET.ownsSim){ NET.ownsSim = false; if(!NET.failNote) status('Disconnected.'); }
        else if(NET.lobby){ showDoor(); if(!NET.failNote) status('Disconnected.'); }
      };
      bindGameSock(sock);
      return;
    }
    const url = $('netServer').value.trim();
    let sock;
    try { sock = new WebSocket(url); }
    catch(e){ status('That server address is not valid.'); return; }
    ws = sock;
    status('Connecting to ' + url + '…');
    sock.onopen = function(){ try { initAudio(); } catch(e){} sendHello(sock); };
    sock.onerror = function(){ status('Could not reach the server. Start it, then use its address.'); };
    sock.onclose = function(){
      if(ws !== sock) return;
      ws = null;
      if(NET.ownsSim){ NET.ownsSim = false; status('Disconnected from the server.'); }
      else if(NET.lobby){ showDoor(); status('Disconnected from the server.'); }
    };
    bindGameSock(sock);
  }

  function showDoor(){
    const room = $('netRoom'); if(room) room.style.display = 'none';
    const door = $('netDoor'); if(door) door.style.display = 'flex';
    const big = $('netBig'); if(big) big.textContent = '';
    NET.lobby = null;
  }
  function fillTeam(id, team, players){
    const box = $(id);
    if(!box) return;
    box.textContent = '';
    const list = (players || []).filter(function(p){ return p.team === team; });
    if(!list.length){
      const d = document.createElement('div');
      d.textContent = 'Bots fill this side';
      d.style.opacity = '0.65';
      box.appendChild(d);
      return;
    }
    list.forEach(function(p){
      const d = document.createElement('div');
      d.textContent = p.name + (p.you ? ' (you)' : '') + (p.host ? ' · host' : '') + (p.ready ? ' · ready' : ' · not ready');
      box.appendChild(d);
    });
  }
  function renderLobby(m){
    NET.code = m.code || '';
    NET.lobby = m;
    const big = $('netBig'); if(big) big.textContent = NET.code;
    const door = $('netDoor'); if(door) door.style.display = 'none';
    const room = $('netRoom'); if(room) room.style.display = 'block';
    fillTeam('netTeam1', 1, m.players);
    fillTeam('netTeam2', 2, m.players);
    const you = m.you || {};
    const left = $('netLeft'), right = $('netRight'), ready = $('netReady'), start = $('netStart');
    if(left) left.classList.toggle('on', you.team === 1);
    if(right) right.classList.toggle('on', you.team === 2);
    if(ready) ready.textContent = you.ready ? 'Not ready' : 'Ready';
    if(start){ start.style.display = you.host ? '' : 'none'; start.disabled = !you.canStart;
      start.textContent = m.mode === 'extract' ? 'Start Extraction' : m.mode === 'ctf' ? 'Start CTF' : m.mode === 'hns' ? 'Start Hide & Seek' : m.mode === 'jugg' ? 'Start Juggernaut' : m.mode === 'fort' ? 'Start Defend the Fort' : 'Start Arena'; }
    const arenaB = $('netArena'), extractB = $('netExtract'), ctfB = $('netCtf'), hnsB = $('netHns'), juggB = $('netJugg'), fortB = $('netFort'), help = $('netModeHelp');
    const notArena = m.mode === 'extract' || m.mode === 'ctf' || m.mode === 'hns' || m.mode === 'jugg' || m.mode === 'fort';
    if(arenaB){ arenaB.classList.toggle('on', !notArena); arenaB.style.display = you.host ? '' : 'none'; }
    if(extractB){ extractB.classList.toggle('on', m.mode === 'extract'); extractB.style.display = you.host ? '' : 'none'; }
    if(ctfB){ ctfB.classList.toggle('on', m.mode === 'ctf'); ctfB.style.display = you.host ? '' : 'none'; }
    if(hnsB){ hnsB.classList.toggle('on', m.mode === 'hns'); hnsB.style.display = you.host ? '' : 'none'; }
    if(juggB){ juggB.classList.toggle('on', m.mode === 'jugg'); juggB.style.display = you.host ? '' : 'none'; }
    if(fortB){ fortB.classList.toggle('on', m.mode === 'fort'); fortB.style.display = you.host ? '' : 'none'; }
    const leftH = document.querySelector('.netcol h3.left');
    const rightH = document.querySelector('.netcol h3.right');
    if(leftH) leftH.textContent = m.mode === 'extract' ? 'LEFT · ATTACK' : m.mode === 'hns' ? 'LEFT · SEEKER' : m.mode === 'jugg' ? 'LEFT · HUNTERS' : m.mode === 'fort' ? 'LEFT · DEFEND' : 'LEFT TEAM';
    if(rightH) rightH.textContent = m.mode === 'extract' ? 'RIGHT · DEFEND' : m.mode === 'hns' ? 'RIGHT · HIDERS' : m.mode === 'jugg' ? 'RIGHT · JUGGERNAUT' : m.mode === 'fort' ? 'RIGHT · WAVES' : 'RIGHT TEAM';
    if(help) help.textContent = m.mode === 'fort'
      ? 'Defend the Fort. Left defends (up to 3). The right side is the attacking waves, which are toy bots. Heal inside the point. The fort falls at 20 damage. Bots fill empty defender slots.'
      : m.mode === 'jugg'
      ? 'Juggernaut. Left hunts (up to 10). Right starts as the Juggernaut (1 player): 10 HP, double darts, double fire rate, a point per tag. Tag the Juggernaut to become it. First to 15, or the most points after 4:00. Bots fill the rest.'
      : m.mode === 'hns'
      ? 'Hide & Seek. Left is the Seeker (1 player, 10 lives, long sight). Right is the Hiders (up to 10, 1 life, 1 dart). 15 seconds to hide. Bots fill the rest.'
      : m.mode === 'ctf'
      ? 'Capture the Flag. 5v5, one life. Steal the enemy flag, bring it to your camp, and hold it there for 10 seconds. Camps swap after round 3.'
      : m.mode === 'extract'
      ? 'Extraction. Left team attacks (up to 3). Right team defends (up to 3, plus a bot). One life. After round 3 the sides swap.'
      : 'Arena 5v5. Left and right, up to 5 a side. Bots fill the rest.';
    const players = m.players || [];
    const nReady = players.filter(function(p){ return p.ready; }).length;
    if(m.notice) status(m.notice);
    else if(you.host && you.canStart) status('Everyone is ready. Start the match.');
    else if(you.host) status('Ready ' + nReady + ' of ' + players.length + '. You can start once everyone is ready.');
    else if(players.length && nReady === players.length) status('Everyone is ready. Waiting for the host to start.');
    else status('Pick a side, then ready up. Ready ' + nReady + ' of ' + players.length + '.');
    window.__netdbg = window.__netdbg || {};
    window.__netdbg.code = NET.code;
    window.__netdbg.lobby = { code: m.code, you: you, players: players, mode: m.mode, notice: m.notice || '' };
    const simBtn = $('netSim');
    if(simBtn){
      simBtn.style.display = you.host ? '' : 'none';
      simBtn.disabled = !!sim;
      simBtn.textContent = sim ? 'Simulated player in' : 'Add simulated player';
    }
    if(NET.wantSim && you.host && !sim){ NET.wantSim = false; addSim(); }
  }
  function sendLobby(msg){
    window.__sent = { t: msg.t, state: ws ? ws.readyState : -1 };
    if(!ws || ws.readyState !== 1) return;
    const k = kit();
    msg.cls = k.cls;
    msg.gun = k.gun;
    sendRaw(ws, msg);
  }
  function onMsg(m){
    if(m.t === 'pong'){
      const rtt = performance.now() - Number(m.t0);
      if(rtt >= 0 && rtt < 10000) stats.rtts.push({ t: performance.now(), rtt: rtt });
      return;
    }
    if(m.t === 'err'){ status(m.error || 'Could not join.'); return; }
    if(m.t === 'lobby'){ renderLobby(m); return; }
    if(m.t === 'start'){
      NET.code = m.code || NET.code;
      beginMatch(m.map, m.mode);
      return;
    }
    if(m.t === 'snap'){
      stats.snaps.push(performance.now());
      if(typeof m.n === 'number'){
        if(NET.lastN && m.n <= NET.lastN) return;
        NET.lastN = m.n;
      }
      apply(m);
    }
  }

  function beginMatch(map, mode){
    NET.ownsSim = true;
    shownOver = false;
    const playMode = mode === 'extract' || mode === 'ctf' || mode === 'hns' || mode === 'jugg' || mode === 'fort' ? mode : 'arena';
    D.mode = playMode;
    NET.lastN = 0;
    if((playMode === 'extract' || playMode === 'ctf') && D.game){
      if(D.game.round == null) D.game.round = 1;
      if(D.game.youWins == null) D.game.youWins = 0;
      if(D.game.themWins == null) D.game.themWins = 0;
      if(!D.game.roundPhase) D.game.roundPhase = 'play';
      if(playMode === 'ctf' && !D.game.flags){
        D.game.flags = {
          1: { team: 1, atHome: true, carrier: null, hidden: true, x: null, y: null },
          2: { team: 2, atHome: true, carrier: null, hidden: true, x: null, y: null },
        };
      }
    }
    if(playMode === 'jugg' && D.game){
      D.game.goal = 15;
      D.game.limit = 240;
      D.game.juggName = '';
      D.game.juggBoard = [];
    }
    if(playMode === 'hns' && D.game){
      D.game.hidePhase = 15;
      D.game.hnsLeft = 10;
      D.game.hnsLives = 10;
      D.game.limit = 240;
    }
    $('menu').style.display = 'none';
    $('over').style.display = 'none';
    D.state = 'play';
    window.__netdbg = Object.assign(window.__netdbg || {}, { owns: true, mode: playMode });
    if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const big = $('netBig'); if(big) big.textContent = '';
    status('');
    if(map) setTimeout(function(){ loadMap(map); drawFloor(playMode); }, 0);
  }

  function paint(e, you){
    const team = D.player ? D.player.team : e.team;
    e.color = you ? D.TEAMCOL.me : (e.team === team ? D.TEAMCOL.ally : D.TEAMCOL.foe);
    e.isPlayer = !!you;
    e.sk = (!you && !e.human && e.stars) ? { stars: e.stars } : null;
    e.lives = e.lives == null ? Infinity : e.lives;
    e.vanish = false; e.jugg = D.mode === 'jugg' && !!e.jugg; e.jpts = e.jpts || 0; e.flagC = null; e.walking = !!e.walking;
    e.enemyType = e.enemyType || null;
    if(D.mode === 'hns'){
      e.color = you ? D.TEAMCOL.me : (e.team === 1 ? D.TEAMCOL.seeker : D.TEAMCOL.hider);
      e.vanish = e.team === 1;
      e.out = !!e.out;
    }
    if(typeof e.locked === 'string' && typeof zone !== 'undefined' && zone[e.locked]) e.locked = zone[e.locked];
    e.scanPulses = e.scanPulses || 0; e.burstLeft = e.burstLeft || 0;
    e.qdShots = e.qdShots || 0; e.infT = e.infT || 0; e.boosted = !!e.boosted;
    e.qCd = e.qCd || 0; e.eCd = e.eCd || 0; e.dashCd = e.dashCd || 0;
    e.recoil = e.recoil || 0;
  }

  function apply(m){
    if(!NET.ownsSim) beginMatch(m.map, m.mode);
    if(m.mode) D.mode = m.mode;
    const g = D.game;
    if(!g) return;
    g.time = m.time; g.limit = m.limit; g.tagGoal = m.tagGoal || g.tagGoal;
    g.tags = m.tags || { 1: 0, 2: 0 }; g.over = !!m.over; g.score = (m.you && m.you.tags) || 0;

    let you = entPool.get('you');
    if(!you){ you = { _you: true, x: m.you.x, y: m.you.y, face: m.you.face }; entPool.set('you', you); }
    Object.assign(you, m.you, { _you: true });
    you.x = m.you.x; you.y = m.you.y; you.face = m.you.face;
    D.player = you;
    paint(you, true);

    const keep = new Set(['you']);
    const others = [];
    for(const s of m.ents || []){
      keep.add(s.id);
      let e = entPool.get(s.id);
      if(!e){ e = { x: s.x, y: s.y, face: s.face }; entPool.set(s.id, e); }
      const x = e.x, y = e.y, face = e.face;
      Object.assign(e, s);
      e._tx = s.x; e._ty = s.y; e._tface = s.face;
      e.x = x; e.y = y; e.face = face;
      paint(e, false);
      others.push(e);
    }
    for(const id of Array.from(entPool.keys())) if(!keep.has(id)) entPool.delete(id);
    D.ents = [you].concat(others);

    const dkeep = new Set();
    const dlist = [];
    for(const s of m.darts || []){
      dkeep.add(s.id);
      let d = dartPool.get(s.id);
      if(!d){ d = { x: s.x, y: s.y }; dartPool.set(s.id, d); }
      d._tx = s.x; d._ty = s.y; d.z = s.z; d.a = s.a; d.state = s.fly ? 'fly' : 'fall';
      dlist.push(d);
    }
    for(const id of Array.from(dartPool.keys())) if(!dkeep.has(id)) dartPool.delete(id);
    D.darts = dlist;

    D.smokes = (m.smokes || []).map(function(s){
      let puffs = smokePuffs.get(s.id);
      if(!puffs){
        puffs = [];
        for(let i = 0; i < 18; i++) puffs.push({ a: Math.random() * 6.28, d: Math.random() * 0.85, s: 0.35 + Math.random() * 0.35, w: Math.random() * 0.5 - 0.25, ph: Math.random() * 6.28 });
        smokePuffs.set(s.id, puffs);
      }
      return { x: s.x, y: s.y, r: s.r, t: s.t, alpha: s.alpha, gas: !!s.gas, puffs: puffs };
    });
    D.pickups = m.pickups || [];
    D.grenades = (m.grenades || []).map(function(gr){ return { x: gr.x, y: gr.y, h: gr.h || 0 }; });
    D.scanners = m.scanners || [];
    D.boosters = m.boosters || [];
    D.cares = m.cares || [];
    D.sounds = (m.sounds || []).map(function(s){
      return { x: you.x + Math.cos(s.ang) * s.dist, y: you.y + Math.sin(s.ang) * s.dist, type: s.type, t: s.t, range: s.range, src: null };
    });
    D.popups = m.popups || [];
    if(m.extract){
      const x = m.extract;
      g.round = x.round; g.swapped = !!x.swapped; g.roundPhase = x.phase; g.phaseT = x.phaseT || 0;
      g.startAtk = true; g.playerTeam = you.team; g.matchOver = !!x.matchOver;
      g.siteLocked = x.siteLocked; g.atkSite = x.atkSite;
      g.hold = x.hold ? { t: x.hold.t, running: !!x.hold.running, team: you.team === 1 ? 1 : 2, site: x.siteLocked } : null;
      const wins = x.wins || { 1: 0, 2: 0 };
      g.youWins = wins[you.team] || 0; g.themWins = wins[3 - you.team] || 0;
      g.msg = x.msg || ''; g.msgT = x.msg ? 2 : 0;
      const art = x.artifact || {};
      let carrier = null;
      if(art.carrier != null) carrier = art.carrier === you.id ? you : entPool.get(art.carrier);
      else if(art.hidden) carrier = { team: art.carrierTeam, hidden: true };
      D.artifact = { x: art.x, y: art.y, home: !!art.home, carrier: carrier, hidden: !!art.hidden };
      if(you.dead && x.spec != null){
        g.spec = x.spec === you.id ? you : entPool.get(x.spec) || null;
      } else g.spec = null;
    }
    if(m.ctf){
      const x = m.ctf;
      g.round = x.round; g.swapped = !!x.swapped; g.roundPhase = x.phase; g.phaseT = x.phaseT || 0;
      g.playerTeam = you.team; g.matchOver = !!x.matchOver;
      const wins = x.wins || { 1: 0, 2: 0 };
      g.youWins = wins[you.team] || 0; g.themWins = wins[3 - you.team] || 0;
      g.hold = x.hold ? { t: x.hold.t, running: !!x.hold.running, team: x.hold.team, flag: x.hold.flag } : null;
      g.msg = x.msg || ''; g.msgT = x.msg ? 2 : 0;
      g.capZ = {};
      (x.caps || []).forEach(function(c, i){ if(c) g.capZ[i + 1] = { x: c.x, y: c.y, r: c.r }; });
      g.flags = {};
      (x.flags || []).forEach(function(F){
        let carrier = null;
        if(!F.hidden && F.carrier != null) carrier = F.carrier === you.id ? you : entPool.get(F.carrier);
        else if(F.hidden && F.carrierTeam) carrier = { team: F.carrierTeam, hidden: true, dead: false };
        g.flags[F.team] = { team: F.team, atHome: !!F.atHome, hidden: !!F.hidden, x: F.x, y: F.y, carrier: carrier, home: { x: F.x, y: F.y } };
      });
      you.flagC = m.you && m.you.flag ? (you.flagC || {}) : null;
    }
    if(m.hns){
      const x = m.hns;
      g.hidePhase = x.hidePhase || 0;
      g.hnsLeft = x.hidersLeft || 0;
      g.hnsLives = x.seekerLives || 0;
      g.msg = x.msg || '';
      g.msgT = x.msg ? 2 : 0;
    }
    if(m.jugg){
      const x = m.jugg;
      g.goal = x.goal || 15;
      g.juggName = x.name || '';
      g.juggBoard = x.board || [];
      g.msg = x.msg || '';
      g.msgT = x.msg ? 2 : 0;
    }
    if(m.fort){
      const x = m.fort;
      g.fort = {
        x: x.x, y: x.y, hp: x.hp, maxHp: x.maxHp, hitFlash: x.hitFlash || 0,
        wave: x.wave || 1, enemies: x.enemies, roster: x.roster || null,
      };
      g.msg = x.msg || '';
      g.msgT = x.msg ? 2 : 0;
      syncNetFort(!!(m.you && m.you.dead), m.you ? m.you.respawnT : 0, !!m.over);
    } else syncNetFort(false, 0, true);
    lastHumans = m.humans || lastHumans;
    D.followCam(1 / 60);
    if(m.over && m.result && !shownOver){
      shownOver = true;
      D.state = 'over';
      const title = $('overTitle');
      title.textContent = m.result.title;
      title.style.color = m.result.draw ? '#ffd166' : (m.result.win ? '#7bed9f' : '#ff6b6b');
      $('overSub').textContent = m.result.sub;
      $('over').style.display = 'flex';
    }
    publish();
  }

  function ease(dt){
    const k = Math.min(1, dt * 14);
    entPool.forEach(function(e){
      if(e._you || e._tx == null) return;
      e.x += (e._tx - e.x) * k;
      e.y += (e._ty - e.y) * k;
      e.face += angDiff(e.face, e._tface) * k;
    });
    dartPool.forEach(function(d){
      if(d._tx == null) return;
      d.x += (d._tx - d.x) * k;
      d.y += (d._ty - d.y) * k;
    });
  }

  function sendInput(){
    if(!ws || ws.readyState !== 1 || !D.player || D.player.dead) {
      NET.edge.q = NET.edge.e = NET.edge.dash = false;
      if(!ws || ws.readyState !== 1 || !D.player) return;
    }
    const p = D.player, mouse = D.mouse, keys = D.keys;
    const mw = D.screenToWorld(mouse.x, mouse.y);
    const ax = (D.touchAxes && D.touchAxes()) || {u:false,d:false,l:false,r:false,walk:false};
    const msg = {
      t: 'in',
      u: !!(keys.w || keys.arrowup || ax.u), d: !!(keys.s || keys.arrowdown || ax.d),
      l: !!(keys.a || keys.arrowleft || ax.l), r: !!(keys.d || keys.arrowright || ax.r),
      aim: Math.atan2(mw.y - p.y, mw.x - p.x),
      aimHold: !!mouse.r, fire: !!mouse.l && !p.dead,
      tx: mw.x, ty: mw.y,
      q: !!NET.edge.q, e: !!NET.edge.e, dash: !!NET.edge.dash, spec: !!NET.edge.spec,
      walk: !!(keys.c || keys.control || ax.walk),
      cls: (D.mode === 'fort' && p.dead) ? D.playerClass : '',
      gun: (D.mode === 'fort' && p.dead) ? D.playerGun : '',
    };
    NET.edge.q = NET.edge.e = NET.edge.dash = NET.edge.spec = false;
    sendRaw(ws, msg);
  }

  function sampleSmooth(dt){
    const now = performance.now();
    const L = linkApi();
    const live = new Set();
    for(const e of D.ents || []){
      if(!e || e._you || !e.human) continue;
      live.add(e);
      let prev = drawPrev.get(e);
      if(!prev){ prev = {}; drawPrev.set(e, prev); }
      if(!L) continue;
      const err = L.smoothSample(prev, e.x, e.y, dt);
      if(err != null) stats.stutter.push({ t: now, px: err });
    }
    for(const e of Array.from(drawPrev.keys())) if(!live.has(e)) drawPrev.delete(e);
  }
  NET.readout = function(){
    if(NET.linkName === 'off') return '';
    const L = linkApi();
    if(!L) return '';
    const now = performance.now();
    pruneStats(now);
    return L.readoutLine(L.summarize(stats, now));
  };
  NET.tick = function(dt){
    sendInput();
    ease(dt);
    const now = performance.now();
    stats.frames.push(now);
    sampleSmooth(dt);
    pingAcc += dt;
    if(pingAcc >= 0.4){
      pingAcc = 0;
      pingSeq += 1;
      sendRaw(ws, { t: 'ping', id: pingSeq, t0: now });
    }
    if(D.player) D.followCam(dt);
    publish();
  };

  function publish(){
    const p = D.player, g = D.game;
    const ents = (D.ents || []).filter(function(e){ return e && e !== p && !e.dead; }).map(function(e){
      return { name: e.name, team: e.team, human: !!e.human, hp: e.hp, x: e.x, y: e.y, jugg: !!e.jugg };
    });
    window.__netdbg = {
      code: NET.code, owns: NET.ownsSim,
      mode: D.mode,
      site: g && g.siteLocked, hold: g && g.hold,
      flags: g && g.flags ? [1, 2].map(function(t){ const F = g.flags[t]; return F ? { team: t, hidden: !!F.hidden, atHome: !!F.atHome } : null; }) : null,
      hidePhase: g ? g.hidePhase : 0,
      hnsLeft: g ? g.hnsLeft : null,
      you: p ? { name: p.name, team: p.team, hp: p.hp, x: p.x, y: p.y, tags: g ? g.score : 0, jugg: !!p.jugg, jpts: p.jpts || 0 } : null,
      juggName: g ? (g.juggName || '') : '',
      fort: g && g.fort ? { hp: g.fort.hp, max: g.fort.maxHp, wave: g.fort.wave, enemies: g.fort.enemies, x: g.fort.x, y: g.fort.y } : null,
      tags: g ? g.tags : null,
      ents: ents,
      camx: D.cam.x, camy: D.cam.y, zoom: D.cam.zoom, W: D.W, H: D.H,
      humans: lastHumans,
      link: typeof NET.readout === 'function' ? NET.readout() : '',
    };
  }
  function simKeep(){
    if(!sim || !sim.lobby || !sim.sock || sim.sock.readyState !== 1) return;
    const you = sim.lobby.you || {};
    if(sim.stay){
      if(!you.ready) sendRaw(sim.sock, { t: 'ready', ready: true, cls: 'assault', gun: 'rifle' });
      return;
    }
    const host = (sim.lobby.players || []).find(function(p){ return p.host; });
    const hostTeam = host ? host.team : 1;
    if(you.team !== hostTeam) sendRaw(sim.sock, { t: 'team', team: hostTeam, cls: 'assault', gun: 'rifle' });
    else if(!you.ready) sendRaw(sim.sock, { t: 'ready', ready: true, cls: 'assault', gun: 'rifle' });
  }
  function onSim(m){
    if(!sim) return;
    if(m.t === 'err'){
      if(sim.lobby && /full|toy bots|defend the fort|attacking waves/i.test(m.error || '')){ sim.stay = true; return; }
      status(m.error || 'The simulated player could not join.');
      return;
    }
    if(m.t === 'lobby'){ sim.lobby = m; simKeep(); return; }
    if(m.t === 'snap'){
      if(typeof m.n === 'number' && sim.lastN && m.n <= sim.lastN) return;
      if(typeof m.n === 'number') sim.lastN = m.n;
      sim.snap = m;
      if(!sim.timer) sim.timer = setInterval(simThink, 1000 / 30);
    }
  }
  function simThink(){
    if(!sim || !sim.snap || !sim.snap.you || !sim.sock || sim.sock.readyState !== 1) return;
    const me = sim.snap.you;
    if(me.dead) return;
    const ents = sim.snap.ents || [];
    let foe = null;
    for(let i = 0; i < ents.length; i++){
      const e = ents[i];
      if(e && e.team !== me.team && !e.dead){ foe = e; break; }
    }
    const t = Date.now() / 1000;
    let ux = Math.cos(t * 0.85), uy = Math.sin(t * 0.65);
    let aim = Math.atan2(uy, ux);
    let fire = (Math.floor(t * 2) % 5) === 0;
    if(foe){
      aim = Math.atan2(foe.y - me.y, foe.x - me.x);
      const dist = Math.hypot(foe.x - me.x, foe.y - me.y);
      const want = dist > 200 ? aim : aim + 1.35;
      ux = Math.cos(want);
      uy = Math.sin(want);
      fire = dist < 520;
    }
    sendRaw(sim.sock, {
      t: 'in',
      u: uy < -0.28, d: uy > 0.28, l: ux < -0.28, r: ux > 0.28,
      aim: aim, aimHold: !!foe, fire: fire,
      tx: me.x + Math.cos(aim) * 260, ty: me.y + Math.sin(aim) * 260,
    });
  }
  function addSim(){
    if(sim || !NET.code) return;
    let sock;
    if(useP2P()){
      sock = DART_P2P.open('sim', { code: NET.code, name: 'Sim' });
    } else {
      const url = ($('netServer').value || '').trim();
      try { sock = new WebSocket(url); }
      catch(e){ status('That server address is not valid.'); return; }
    }
    sim = { sock: sock, snap: null, lobby: null, timer: null, teamTimer: null, lastN: 0, stay: false };
    const btn = $('netSim');
    if(btn){ btn.disabled = true; btn.textContent = 'Simulated player in'; }
    sock.onopen = function(){
      sendRaw(sock, { t: 'join', code: NET.code, name: 'Sim', cls: 'assault', gun: 'rifle' });
    };
    sock.onmessage = function(ev){ takeMessage(ev.data, onSim); };
    sock.onerror = function(){ status('The simulated player could not reach the server.'); };
    sock.onclose = function(){ if(sim && sim.sock === sock) stopSim(); };
    sim.teamTimer = setInterval(function(){
      if(!sim || !sim.sock || sim.sock.readyState !== 1) return;
      if(!sim.lobby){
        sendRaw(sim.sock, { t: 'join', code: NET.code, name: 'Sim', cls: 'assault', gun: 'rifle' });
        sendRaw(sim.sock, { t: 'team', team: 1, cls: 'assault', gun: 'rifle' });
        sendRaw(sim.sock, { t: 'ready', ready: true, cls: 'assault', gun: 'rifle' });
        return;
      }
      simKeep();
    }, 450);
  }
  function syncLinkButtons(){
    document.querySelectorAll('[data-link]').forEach(function(b){
      b.classList.toggle('on', b.dataset.link === NET.linkName);
    });
    const custom = NET.linkName === 'custom';
    ['netDelay', 'netJitter', 'netLoss'].forEach(function(id){
      const el = $(id);
      if(el) el.disabled = !custom;
    });
  }
  function bindLink(){
    document.querySelectorAll('[data-link]').forEach(function(b){
      b.onclick = function(){ NET.linkName = b.dataset.link || 'off'; syncLinkButtons(); };
    });
    function num(id, key, fallback){
      const el = $(id);
      if(!el) return;
      const read = function(){
        const v = Number(el.value);
        NET.linkCustom[key] = isFinite(v) ? v : fallback;
      };
      el.oninput = read;
      el.onchange = read;
    }
    num('netDelay', 'delay', 40);
    num('netJitter', 'jitter', 15);
    num('netLoss', 'loss', 1);
    syncLinkButtons();
  }

  $('netServer').value = defaultServer();
  function hostHello(sock){
    const k = kit();
    const msg = { t: 'host', name: k.name || 'Host', cls: k.cls, gun: k.gun, map: k.map };
    if(sock && sock.lobbyCode) msg.code = sock.lobbyCode;
    sendRaw(sock, msg);
  }
  $('netHost').onclick = function(){
    NET.wantSim = false;
    NET._role = 'host';
    connect(hostHello);
  };
  const hostSim = $('netHostSim');
  if(hostSim) hostSim.onclick = function(){
    NET.wantSim = true;
    NET._role = 'host';
    connect(hostHello);
  };
  $('netJoin').onclick = function(){
    NET.wantSim = false;
    NET._role = 'guest';
    const k = kit();
    connect(function(sock){ sendRaw(sock, { t: 'join', code: $('netCode').value, name: k.name || 'Guest', cls: k.cls, gun: k.gun }); });
  };
  if(useP2P()){
    const serverBox = $('netServer');
    if(serverBox) serverBox.style.display = 'none';
    const help = document.querySelector('#online .oh');
    if(help) help.textContent = 'Peer-to-peer. Host a lobby and share the code. The other person opens this same page, enters the code, and joins. You connect directly. If someone cannot connect, the lobby says so. The host runs the match. Bots fill the empty slots.';
  }
  const simBtn = $('netSim');
  if(simBtn) simBtn.onclick = function(){ addSim(); };
  bindLink();
  $('netLeft').onclick = function(){ sendLobby({ t: 'team', team: 1 }); };
  $('netRight').onclick = function(){ sendLobby({ t: 'team', team: 2 }); };
  $('netReady').onclick = function(){
    const ready = !(NET.lobby && NET.lobby.you && NET.lobby.you.ready);
    sendLobby({ t: 'ready', ready: ready });
  };
  $('netStart').onclick = function(){ sendLobby({ t: 'start', map: kit().map }); };
  $('netArena').onclick = function(){ sendLobby({ t: 'mode', mode: 'arena' }); };
  $('netExtract').onclick = function(){ sendLobby({ t: 'mode', mode: 'extract' }); };
  $('netCtf').onclick = function(){ sendLobby({ t: 'mode', mode: 'ctf' }); };
  const hnsBtn = $('netHns');
  if(hnsBtn) hnsBtn.onclick = function(){ sendLobby({ t: 'mode', mode: 'hns' }); };
  const juggBtn = $('netJugg');
  if(juggBtn) juggBtn.onclick = function(){ sendLobby({ t: 'mode', mode: 'jugg' }); };
  const fortBtn = $('netFort');
  if(fortBtn) fortBtn.onclick = function(){ sendLobby({ t: 'mode', mode: 'fort' }); };
  function syncNetFort(dead, respawnT, over){
    const el = $('fortRespawn');
    if(!el) return;
    const show = D.mode === 'fort' && dead && !over;
    if(show){
      if(el.style.display !== 'flex'){
        el.style.display = 'flex';
        if(typeof renderFortRespawnGuns === 'function') renderFortRespawnGuns();
        document.querySelectorAll('.frkb').forEach(function(b){ b.classList.toggle('on', b.dataset.frcls === D.playerClass); });
      }
      const cd = $('frCd');
      if(cd) cd.textContent = 'Respawning in ' + Math.max(0, respawnT || 0).toFixed(1) + 's';
    } else if(el.style.display !== 'none') el.style.display = 'none';
  }
})();
