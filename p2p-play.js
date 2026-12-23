'use strict';
// Peer-to-peer online play. The host browser runs the match and sends each
// player a snapshot of only what that player can see. Everyone else sends input.
// The handshake goes through /api/rtc. Darts and positions go over WebRTC.
(function(){
  function N(){ return window.NET || (window.NET = {}); }
  const MESH_CAP = 8;

  function $(id){ return document.getElementById(id); }
  function roomCtor(){
    if(window.P2PRoom) return window.P2PRoom;
    try { if(window.parent && window.parent !== window && window.parent.P2PRoom) return window.parent.P2PRoom; }
    catch(e){}
    return null;
  }
  function makeCode(){
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let c = '';
    for(let i = 0; i < 4; i++) c += A[(Math.random() * A.length) | 0];
    return c;
  }
  function note(text){
    N().failNote = text || '';
    if(typeof N().refreshStatus === 'function') N().refreshStatus();
  }
  function peerLine(peers){
    const bad = (peers || []).filter(function(p){
      return p && (p.connectionState === 'failed' || p.connectionState === 'disconnected');
    });
    if(!bad.length) return '';
    const names = bad.map(function(p){ return p.name || 'a player'; });
    return 'Could not connect to ' + names.join(', ') + '. A strict network can block a direct connection.';
  }

  function bodyHtml(html){
    const m = String(html).match(/<body[^>]*>([\s\S]*)<\/body>/i);
    return (m ? m[1] : '').replace(/<script[\s\S]*?<\/script>/gi, '');
  }
  function bootWorld(html){
    const patch = window.DART_SIM && window.DART_SIM.patchGame;
    if(!patch) return Promise.reject(new Error('The match script did not load.'));
    let script;
    try { script = patch(html); }
    catch(e){ return Promise.reject(e); }
    script = script.replace(/<\/script/gi, '<\\/script');
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('tabindex', '-1');
    iframe.style.cssText = 'position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:0;border:0;pointer-events:none';
    const doc = '<!doctype html><html><head><meta charset="utf-8"></head><body>'
      + bodyHtml(html)
      + '<script>window.Image=class{set src(v){this._src=v}get src(){return this._src||""}get width(){return 0}get height(){return 0}get naturalWidth(){return 0}get naturalHeight(){return 0}};window.addEventListener("error",function(e){window.__bootError=String(e.message||e);});<\/script>'
      + '<script>' + script + '<\/script></body></html>';
    return new Promise(function(resolve, reject){
      const timer = setTimeout(function(){ reject(new Error('The match took too long to start.')); }, 15000);
      iframe.onload = function(){
        clearTimeout(timer);
        const api = iframe.contentWindow && iframe.contentWindow.__api;
        if(!api) reject(new Error((iframe.contentWindow && iframe.contentWindow.__bootError) || 'The match did not start.'));
        else resolve({ api: api, frame: iframe });
      };
      iframe.srcdoc = doc;
      document.body.appendChild(iframe);
    });
  }

  function createEngine(){
    const lobbies = new Map();
    let seq = 1;
    let booting = null;
    function html(){
      if(booting) return booting;
      booting = fetch(new URL('index.html', location.href).toString(), { cache: 'no-store' }).then(function(r){
        if(!r.ok) throw new Error('Could not load the match.');
        return r.text();
      });
      return booting;
    }
    function send(sock, obj){
      if(!sock || sock.readyState !== 1 || !sock.deliver) return;
      sock.deliver(JSON.stringify(obj));
    }
    function allReady(L){ return L.humans.length > 0 && L.humans.every(function(h){ return h.ready; }); }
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
        players: L.humans.filter(function(h){ return h.sock.readyState === 1; }).map(function(h){
          return { id: h.id, name: h.name, team: h.team, ready: !!h.ready, host: !!h.host, you: h === you };
        }),
      };
    }
    function broadcastLobby(L){
      for(const h of L.humans) send(h.sock, lobbyView(L, h));
    }
    function startMatch(L){
      if(L.started) return;
      L.started = true;
      html().then(function(text){ return bootWorld(text); }).then(function(world){
        L.frame = world.frame;
        L.world = world.api;
        const info = L.world.begin({
          map: L.map,
          mode: L.mode || 'arena',
          humans: L.humans.map(function(h){ return { id: h.id, name: h.name, cls: h.cls, gun: h.gun, team: h.team }; }),
        });
        if(info && info.map) L.map = info.map;
        for(const h of L.humans) send(h.sock, Object.assign(lobbyView(L, h), { t: 'start' }));
      }).catch(function(err){
        L.started = false;
        L.notice = (err && err.message) || 'The match did not start.';
        broadcastLobby(L);
        L.notice = '';
      });
    }
    function dropHuman(L, h){
      if(L.world) L.world.release(h.id);
      L.humans = L.humans.filter(function(x){ return x !== h; });
      h.sock._lobby = null;
      if(!L.humans.length){
        lobbies.delete(L.code);
        if(L.frame && L.frame.parentNode) L.frame.parentNode.removeChild(L.frame);
        L.world = null;
        return;
      }
      if(!L.started){
        if(!L.humans.some(function(x){ return x.host; })){
          L.notice = 'The host disconnected.';
          broadcastLobby(L);
          L.notice = '';
        } else broadcastLobby(L);
      }
    }
    function addHuman(sock, spec){
      const team = spec.team === 2 ? 2 : 1;
      const h = {
        sock: sock, id: 'p' + (seq++),
        name: String(spec.name || 'Player').replace(/[^\w .'-]/g, '').slice(0, 16) || 'Player',
        cls: spec.cls || 'assault', gun: spec.gun || 'rifle', team: team, host: !!spec.host, ready: false,
      };
      sock._human = h;
      return h;
    }
    function applyKit(h, m){
      if(m && typeof m.cls === 'string' && m.cls) h.cls = m.cls;
      if(m && typeof m.gun === 'string' && m.gun) h.gun = m.gun;
    }
    function teamCount(L, team, except){
      return L.humans.filter(function(h){ return h !== except && h.team === team; }).length;
    }
    function onMessage(sock, raw){
      let m;
      try { m = JSON.parse(raw); } catch(e){ return; }
      if(!m || typeof m.t !== 'string') return;
      if(m.t === 'ping'){ send(sock, { t: 'pong', id: m.id, t0: m.t0 }); return; }
      if(m.t === 'host' && sock._lobby){ send(sock, lobbyView(sock._lobby, sock._human)); return; }
      if(m.t === 'join' && sock._lobby){ send(sock, lobbyView(sock._lobby, sock._human)); return; }
      if(m.t === 'host' && !sock._lobby){
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || makeCode();
        const L = { code: code, map: typeof m.map === 'string' ? m.map : 'woods', mode: gameMode(m.mode), humans: [], started: false, world: null };
        const h = addHuman(sock, Object.assign({}, m, { team: 1, host: true }));
        L.humans.push(h);
        sock._lobby = L;
        lobbies.set(code, L);
        send(sock, lobbyView(L, h));
        return;
      }
      if(m.t === 'join' && !sock._lobby){
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        const L = lobbies.get(code);
        if(!L){ send(sock, { t: 'err', error: 'No lobby with that code.' }); return; }
        if(L.started){ send(sock, { t: 'err', error: 'That match has already started.' }); return; }
        const maxPlayers = Math.min(MESH_CAP, L.mode === 'extract' ? 6 : (L.mode === 'hns' || L.mode === 'jugg') ? 11 : L.mode === 'fort' ? 3 : 10);
        if(L.humans.length >= maxPlayers){
          send(sock, { t: 'err', error: L.humans.length >= MESH_CAP ? 'A direct connection holds 8 players.' : 'That lobby is already full.' });
          return;
        }
        const n1 = teamCount(L, 1), n2 = teamCount(L, 2);
        const c1 = teamCap(L, 1), c2 = teamCap(L, 2);
        let team = 2;
        if(n2 >= c2 || (n1 < n2 && n1 < c1)) team = 1;
        if(n1 >= c1 && n2 >= c2){ send(sock, { t: 'err', error: 'That lobby is already full.' }); return; }
        const h = addHuman(sock, Object.assign({}, m, { team: team }));
        L.humans.push(h);
        sock._lobby = L;
        broadcastLobby(L);
        return;
      }
      const L = sock._lobby;
      if(!L || !sock._human) return;
      if(m.t === 'team' && !L.started){
        const team = m.team === 2 ? 2 : m.team === 1 ? 1 : 0;
        if(!team) return;
        if(teamCount(L, team, sock._human) >= teamCap(L, team)){
          send(sock, { t: 'err', error: L.mode === 'fort' && team === 2 ? 'Players defend the fort. The waves are toy bots.' : 'That team is full.' });
          return;
        }
        applyKit(sock._human, m);
        if(sock._human.team !== team){ sock._human.team = team; sock._human.ready = false; }
        broadcastLobby(L);
        return;
      }
      if(m.t === 'ready' && !L.started){
        applyKit(sock._human, m);
        sock._human.ready = !!m.ready;
        broadcastLobby(L);
        return;
      }
      if(m.t === 'mode' && !L.started){
        if(!sock._human.host){ send(sock, { t: 'err', error: 'Only the host picks the mode.' }); return; }
        const mode = gameMode(m.mode);
        if(L.mode !== mode){
          if(mode === 'fort'){
            if(L.humans.length > 3){
              send(sock, { t: 'err', error: 'Defend the Fort holds 3 defenders. The right side is the attacking waves, so this lobby has too many players to switch.' });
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
            send(sock, { t: 'err', error: 'Too many players on a team for that mode.' });
            return;
          }
          L.mode = mode;
          for(const h of L.humans) h.ready = false;
        }
        broadcastLobby(L);
        return;
      }
      if(m.t === 'start' && !L.started){
        if(!sock._human.host){ send(sock, { t: 'err', error: 'Only the host can start the match.' }); return; }
        if(!allReady(L)){ send(sock, { t: 'err', error: 'Everyone in the lobby has to be ready.' }); return; }
        applyKit(sock._human, m);
        if(typeof m.map === 'string') L.map = m.map;
        startMatch(L);
        return;
      }
      if(m.t === 'in' && L.world) L.world.input(sock._human.id, m);
    }

    let snapAcc = 0;
    setInterval(function(){
      const dt = 1 / 60;
      snapAcc += dt;
      const snapNow = snapAcc >= 1 / 30;
      if(snapNow) snapAcc = 0;
      for(const L of lobbies.values()){
        if(!L.world) continue;
        try { L.world.step(dt); } catch(e){ continue; }
        if(!snapNow) continue;
        L._snapN = (L._snapN || 0) + 1;
        for(const h of L.humans){
          try {
            const snap = L.world.snapshot(h.id);
            if(snap) send(h.sock, Object.assign({ t: 'snap', n: L._snapN }, snap));
          } catch(e){}
        }
      }
    }, 1000 / 60);

    return {
      onMessage: onMessage,
      drop: function(sock){ if(sock && sock._lobby && sock._human) dropHuman(sock._lobby, sock._human); },
    };
  }

  let engine = null;
  function engineOf(){
    if(!engine) engine = createEngine();
    return engine;
  }

  function localSock(){
    const sock = { readyState: 0, bufferedAmount: 0, onmessage: null, onopen: null, onclose: null, onerror: null, lobbyCode: '' };
    sock.send = function(data){
      queueMicrotask(function(){ engineOf().onMessage(sock, data); });
    };
    sock.deliver = function(data){
      queueMicrotask(function(){ if(sock.onmessage) sock.onmessage({ data: data }); });
    };
    sock.close = function(){
      sock.readyState = 3;
      engineOf().drop(sock);
      if(sock.onclose) sock.onclose();
    };
    return sock;
  }

  function watchPeers(sock, hostId){
    const started = Date.now();
    let opened = false;
    let latest = [];
    const clock = (window.parent && window.parent.setInterval) ? window.parent : window;
    const timer = clock.setInterval(function(){
      if(opened){ clock.clearInterval(timer); return; }
      look(latest);
    }, 400);
    function look(peers){
      latest = peers || [];
      N().peers = latest;
      const line = peerLine(latest);
      if(line) note(line);
      else if(N().failNote && /Could not connect/.test(N().failNote) && opened) note('');
      if(opened){ clock.clearInterval(timer); return; }
      const host = latest.find(function(p){ return p.id === hostId; });
      if(host && host.connectionState === 'connected'){
        opened = true;
        clock.clearInterval(timer);
        sock.readyState = 1;
        if(sock.onopen) sock.onopen();
        return;
      }
      if(host && host.connectionState !== 'connected' && host.connectionState !== 'failed' && Date.now() - started > 12000){
        note('Still trying to reach ' + (host.name || 'the host') + '. A strict network can block a direct connection.');
      }
      if(host && host.connectionState === 'failed'){
        opened = true;
        clock.clearInterval(timer);
        note('Could not connect to ' + (host.name || 'the host') + '. A strict network can block a direct connection.');
        sock.readyState = 3;
        if(sock.onclose) sock.onclose();
        return;
      }
      if(!host && Date.now() - started > 6000){
        opened = true;
        clock.clearInterval(timer);
        note('No lobby with that code.');
        sock.readyState = 3;
        if(sock.onclose) sock.onclose();
      }
    }
    return look;
  }

  function remoteDeliver(room, peerId, data){
    let msg;
    try { msg = JSON.parse(data); } catch(e){ return; }
    if(msg.t === 'snap' || msg.t === 'pong' || msg.t === 'in' || msg.t === 'ping'){
      if(typeof room.sendState === 'function') room.sendState(msg, peerId);
      else room.send(msg, peerId);
    } else room.send(msg, peerId);
  }

  function openRemote(kind, opts){
    const Ctor = roomCtor();
    const sock = {
      readyState: 0, bufferedAmount: 0, onmessage: null, onopen: null, onclose: null, onerror: null,
      lobbyCode: '', _room: null,
    };
    if(!Ctor){
      queueMicrotask(function(){
        note('This page has no peer-to-peer connection.');
        if(sock.onerror) sock.onerror();
        if(sock.onclose) sock.onclose();
      });
      return sock;
    }
    const code = String((opts && opts.code) || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    sock.lobbyCode = code;
    if(code.length !== 4){
      queueMicrotask(function(){
        note('Enter the four-letter lobby code.');
        if(sock.onclose) sock.onclose();
      });
      return sock;
    }
    const selfId = (kind === 'sim' ? 's' : 'g') + Math.random().toString(36).slice(2, 10);
    const name = kind === 'sim' ? 'Sim' : String((opts && opts.name) || 'Guest').slice(0, 64);
    const room = new Ctor({
      room: code,
      selfId: selfId,
      name: name,
      onPeersChanged: watchPeers(sock, 'host'),
      onMessage: function(from, data){
        if(from !== 'host' || !data) return;
        if(sock.onmessage) sock.onmessage({ data: JSON.stringify(data) });
      },
    });
    sock._room = room;
    sock.send = function(data){ remoteDeliver(room, 'host', data); };
    sock.deliver = function(data){
      if(sock.onmessage) sock.onmessage({ data: data });
    };
    sock.close = function(){
      sock.readyState = 3;
      try { room.close(); } catch(e){}
      if(sock.onclose) sock.onclose();
    };
    note('');
    N()._status = kind === 'sim' ? 'Connecting the simulated player…' : 'Connecting to the host…';
    if(typeof N().refreshStatus === 'function') N().refreshStatus();
    void room.join();
    return sock;
  }

  const hostPeers = new Map();
  let hostRoom = null;

  function ensureHostPeer(peerId, peerName){
    if(peerId === 'host' || hostPeers.has(peerId)) return hostPeers.get(peerId);
    const sock = {
      readyState: 1, bufferedAmount: 0, onmessage: null, peerId: peerId,
    };
    sock.deliver = function(data){ if(hostRoom) remoteDeliver(hostRoom, peerId, data); };
    sock.send = function(data){ engineOf().onMessage(sock, data); };
    hostPeers.set(peerId, sock);
    return sock;
  }

  function openHost(opts){
    const Ctor = roomCtor();
    const sock = localSock();
    if(!Ctor){
      queueMicrotask(function(){
        note('This page has no peer-to-peer connection.');
        if(sock.onerror) sock.onerror();
      });
      return sock;
    }
    const code = makeCode();
    sock.lobbyCode = code;
    const name = String((opts && opts.name) || 'Host').slice(0, 64);
    hostPeers.clear();
    let opened = false;
    const wait = setTimeout(function(){
      if(opened) return;
      note('The connection relay is not answering. The lobby cannot open.');
      if(sock.onerror) sock.onerror();
    }, 8000);
    function markOpen(){
      if(opened) return;
      opened = true;
      clearTimeout(wait);
      sock.readyState = 1;
      if(sock.onopen) sock.onopen();
    }
    const room = new Ctor({
      room: code,
      selfId: 'host',
      name: name,
      onConnected: function(){ markOpen(); },
      onPeersChanged: function(peers){
        N().peers = peers || [];
        const line = peerLine(peers);
        note(line);
        const alive = new Set((peers || []).map(function(p){ return p.id; }));
        for(const [id, remote] of hostPeers){
          if(!alive.has(id)){
            remote.readyState = 3;
            engineOf().drop(remote);
            hostPeers.delete(id);
          }
        }
      },
      onMessage: function(from, data){
        if(!data || from === 'host') return;
        const remote = ensureHostPeer(from);
        if(remote) engineOf().onMessage(remote, JSON.stringify(data));
      },
    });
    hostRoom = room;
    sock._room = room;
    sock.close = function(){
      sock.readyState = 3;
      clearTimeout(wait);
      engineOf().drop(sock);
      try { room.close(); } catch(e){}
      hostRoom = null;
      if(sock.onclose) sock.onclose();
    };
    note('');
    N()._status = 'Opening the lobby…';
    if(typeof N().refreshStatus === 'function') N().refreshStatus();
    void room.join();
    return sock;
  }

  window.DART_P2P = {
    available: function(){ return !!roomCtor(); },
    open: function(kind, opts){
      if(kind === 'host') return openHost(opts || {});
      return openRemote(kind, opts || {});
    },
  };
})();
