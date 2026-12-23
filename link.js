'use strict';
// Shared connection presets. The page and the one-command check both use this.
(function(root){
  const PRESETS = {
    perfect: { id: 'perfect', label: 'Perfect', delay: 0, jitter: 0, loss: 0 },
    home: { id: 'home', label: 'Typical home connection', delay: 25, jitter: 10, loss: 0.005 },
    far: { id: 'far', label: 'Far away', delay: 100, jitter: 30, loss: 0.01 },
    poor: { id: 'poor', label: 'Poor', delay: 200, jitter: 80, loss: 0.06 },
  };
  function clamp(n, a, b){ return Math.max(a, Math.min(b, n)); }
  function normalize(p){
    if(!p) return null;
    const delay = clamp(Number(p.delay) || 0, 0, 2000);
    const jitter = clamp(Number(p.jitter) || 0, 0, 1000);
    let loss = Number(p.loss);
    if(!isFinite(loss) || loss < 0) loss = 0;
    if(loss > 1) loss = loss / 100;
    loss = clamp(loss, 0, 0.5);
    return { delay: delay, jitter: jitter, loss: loss, label: p.label || 'Custom' };
  }
  function latency(p){
    if(!p) return 0;
    const j = p.jitter || 0;
    const extra = j ? (Math.random() * 2 - 1) * j : 0;
    return Math.max(0, (p.delay || 0) + extra);
  }
  // One-way delay, jitter, and loss. A null profile sends immediately.
  function deliver(profile, fn){
    const p = profile || null;
    if(p && p.loss > 0 && Math.random() < p.loss) return false;
    const wait = latency(p);
    if(wait <= 0) fn();
    else setTimeout(fn, wait);
    return true;
  }
  // How far this frame's drawn position missed a constant-velocity guess.
  function smoothSample(state, x, y, dt){
    if(!state || !isFinite(x) || !isFinite(y)) return null;
    if(!state.ready){
      state.x = x; state.y = y; state.vx = 0; state.vy = 0; state.ready = true;
      return null;
    }
    const dtSafe = Math.max(0.001, dt || 0);
    const predX = state.x + (state.vx || 0) * dt;
    const predY = state.y + (state.vy || 0) * dt;
    const err = Math.hypot(x - predX, y - predY);
    state.vx = (x - state.x) / dtSafe;
    state.vy = (y - state.y) / dtSafe;
    state.x = x; state.y = y;
    return err;
  }
  function stutterPx(samples){
    const xs = [];
    for(let i = 0; i < (samples || []).length; i++){
      const px = samples[i] && samples[i].px;
      if(isFinite(px)) xs.push(px);
    }
    if(!xs.length) return null;
    xs.sort(function(a, b){ return a - b; });
    // A quiet frame between hitches would hide the snap if this were an average.
    const i = Math.max(0, Math.ceil(xs.length * 0.98) - 1);
    return xs[Math.min(xs.length - 1, i)];
  }
  function smoothnessLabel(px){
    if(px == null || !isFinite(px)) return 'not in sight';
    if(px < 4) return 'smooth';
    if(px < 12) return 'a little jumpy';
    if(px < 28) return 'stuttering';
    return 'snapping';
  }
  function summarize(stats, now){
    const s = stats || {};
    const rtts = (s.rtts || []).filter(function(row){ return now - row.t < 3000; });
    let ping = null, jitter = null;
    if(rtts.length){
      let acc = 0;
      for(let i = 0; i < rtts.length; i++) acc += rtts[i].rtt;
      ping = acc / rtts.length;
      if(rtts.length >= 2){
        let d = 0;
        for(let i = 1; i < rtts.length; i++) d += Math.abs(rtts[i].rtt - rtts[i - 1].rtt);
        jitter = d / (rtts.length - 1);
      } else jitter = 0;
    }
    const upd = (s.snaps || []).filter(function(t){ return now - t < 1000; }).length;
    const fps = (s.frames || []).filter(function(t){ return now - t < 1000; }).length;
    const st = (s.stutter || []).filter(function(row){ return now - row.t < 1000; });
    const px = stutterPx(st);
    return { ping: ping, jitter: jitter, upd: upd, fps: fps, px: px, label: smoothnessLabel(px) };
  }
  function readoutLine(sum){
    const ping = sum.ping == null ? '…' : Math.round(sum.ping) + ' ms';
    const jit = sum.jitter == null ? '…' : Math.round(sum.jitter) + ' ms';
    const px = sum.px == null ? '' : ' (' + sum.px.toFixed(1) + ' px)';
    return 'Ping ' + ping + '   jitter ' + jit + '   ' + sum.upd + ' upd/s   ' + sum.fps + ' fps   other player ' + sum.label + px;
  }
  const api = {
    PRESETS: PRESETS, normalize: normalize, latency: latency, deliver: deliver,
    smoothSample: smoothSample, stutterPx: stutterPx, smoothnessLabel: smoothnessLabel, summarize: summarize, readoutLine: readoutLine,
  };
  root.DART_LINK = api;
  if(typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
