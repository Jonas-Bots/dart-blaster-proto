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

  function $(id){ return document.getElementById(id); }
  function defaultServer(){
    if(location.protocol === 'file:' || /(^|\.)github\.io$/.test(location.hostname)) return 'ws://127.0.0.1:8787';
    return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  }
  function status(text){ const el = $('netStatus'); if(el) el.textContent = text || ''; }
  function kit(){
    return {
      name: ($('netName').value || '').trim(),
      cls: D.playerClass,
      gun: D.playerGun,
      map: D.selMap,
    };
  }
  NET.poke = function(k){ NET.edge[k] = true; };
  NET.leave = function(){
    NET.ownsSim = false;
    NET.code = '';
    shownOver = false;
    if(ws){ const s = ws; ws = null; try { s.close(); } catch(e){} }
  };

  function connect(sendHello){
    const url = $('netServer').value.trim();
    if(ws){ try { ws.close(); } catch(e){} ws = null; }
    NET.ownsSim = false;
    shownOver = false;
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
    };
    sock.onmessage = function(ev){
      let m; try { m = JSON.parse(ev.data); } catch(e){ return; }
      onMsg(m);
    };
  }

  function onMsg(m){
    if(m.t === 'err'){ status(m.error || 'Could not join.'); return; }
    if(m.t === 'lobby'){
      NET.code = m.code || '';
      const big = $('netBig'); if(big) big.textContent = NET.code;
      const who = (m.players || []).map(function(p){ return p.name + (p.team === 1 ? ' (left team)' : ' (right team)'); }).join('  ·  ');
      status('Lobby ' + NET.code + (who ? ' — ' + who : '') + (m.started ? '' : ' — waiting for the second player'));
      return;
    }
    if(m.t === 'start'){
      NET.code = m.code || NET.code;
      beginMatch(m.map);
      return;
    }
    if(m.t === 'snap') apply(m);
  }

  function beginMatch(map){
    NET.ownsSim = true;
    shownOver = false;
    D.mode = 'arena';
    if(map){ loadMap(map); drawFloor('arena'); }
    $('menu').style.display = 'none';
    $('over').style.display = 'none';
    D.state = 'play';
    if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const big = $('netBig'); if(big) big.textContent = '';
    status('');
  }

  function paint(e, you){
    const team = D.player ? D.player.team : e.team;
    e.color = you ? D.TEAMCOL.me : (e.team === team ? D.TEAMCOL.ally : D.TEAMCOL.foe);
    e.isPlayer = !!you;
    e.sk = (!you && !e.human && e.stars) ? { stars: e.stars } : null;
    e.lives = e.lives == null ? Infinity : e.lives;
    e.vanish = false; e.jugg = false; e.flagC = null; e.walking = false; e.enemyType = null;
    e.scanPulses = e.scanPulses || 0; e.burstLeft = e.burstLeft || 0;
    e.qdShots = e.qdShots || 0; e.infT = e.infT || 0; e.boosted = !!e.boosted;
    e.qCd = e.qCd || 0; e.eCd = e.eCd || 0; e.dashCd = e.dashCd || 0;
    e.recoil = e.recoil || 0;
  }

  function apply(m){
    if(!NET.ownsSim) beginMatch(m.map);
    const g = D.game;
    if(!g) return;
    g.time = m.time; g.limit = m.limit; g.tagGoal = m.tagGoal;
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
    const msg = {
      t: 'in',
      u: !!(keys.w || keys.arrowup), d: !!(keys.s || keys.arrowdown),
      l: !!(keys.a || keys.arrowleft), r: !!(keys.d || keys.arrowright),
      aim: Math.atan2(mw.y - p.y, mw.x - p.x),
      aimHold: !!mouse.r, fire: !!mouse.l && !p.dead,
      tx: mw.x, ty: mw.y,
      q: !!NET.edge.q, e: !!NET.edge.e, dash: !!NET.edge.dash,
    };
    NET.edge.q = NET.edge.e = NET.edge.dash = false;
    ws.send(JSON.stringify(msg));
  }

  NET.tick = function(dt){
    sendInput();
    ease(dt);
    if(D.player) D.followCam(dt);
    publish();
  };

  function publish(){
    const p = D.player, g = D.game;
    const ents = (D.ents || []).filter(function(e){ return e && e !== p && !e.dead; }).map(function(e){
      return { name: e.name, team: e.team, human: !!e.human, hp: e.hp, x: e.x, y: e.y };
    });
    window.__netdbg = {
      code: NET.code, owns: NET.ownsSim,
      you: p ? { name: p.name, team: p.team, hp: p.hp, x: p.x, y: p.y, tags: g ? g.score : 0 } : null,
      tags: g ? g.tags : null,
      ents: ents,
      camx: D.cam.x, camy: D.cam.y, zoom: D.cam.zoom, W: D.W, H: D.H,
      humans: lastHumans,
    };
  }

  $('netServer').value = defaultServer();
  $('netHost').onclick = function(){
    const k = kit();
    connect(function(sock){ sock.send(JSON.stringify({ t: 'host', name: k.name || 'Host', cls: k.cls, gun: k.gun, map: k.map })); });
  };
  $('netJoin').onclick = function(){
    const k = kit();
    connect(function(sock){ sock.send(JSON.stringify({ t: 'join', code: $('netCode').value, name: k.name || 'Guest', cls: k.cls, gun: k.gun })); });
  };
})();
