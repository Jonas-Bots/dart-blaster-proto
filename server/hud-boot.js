'use strict';
// Real pages, DART_TEST off: Extraction and CTF must keep drawing, and Defend the Fort
// must move a right-side player onto the defending side instead of doing nothing.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const PORT = 8813;
const OUT = process.env.SHOT_DIR || '/tmp/dart-connection';
fs.mkdirSync(OUT, { recursive: true });

function wait(ms){ return new Promise(r => setTimeout(r, ms)); }
const POLL = { timeout: 20000, polling: 50 };
function launchServer(){
  const env = Object.assign({}, process.env);
  delete env.DART_TEST;
  const child = spawn(process.execPath, ['index.js', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const ready = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start\n' + log)), 8000);
    child.stdout.on('data', () => {
      if(log.includes('Dart Blaster Arena server')){ clearTimeout(t); resolve(); }
    });
    child.on('exit', code => { clearTimeout(t); reject(new Error('server exited ' + code + '\n' + log)); });
  });
  return { child, ready, log: () => log };
}
async function shot(page, name){
  const file = path.join(OUT, name + '.png');
  const client = await page.createCDPSession();
  const { data } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: false });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  await client.detach().catch(() => {});
  console.log('shot', file);
  return file;
}
async function openPage(browser, name){
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(name + ' ' + e.message));
  page._errors = errors;
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => {
    window.__raf = window.requestAnimationFrame.bind(window);
    window.__rafPaused = true;
    window.__frames = 0;
    window.requestAnimationFrame = function(){ return 0; };
  });
  await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(() => window.NET && typeof NET.readout === 'function' && document.getElementById('netHost'), POLL);
  return page;
}
async function resume(page){
  return page.evaluate(() => {
    const paused = !!window.__rafPaused;
    const orig = (typeof window.__raf === 'function') ? window.__raf : window.requestAnimationFrame.bind(window);
    window.__rafPaused = false;
    window.__frames = 0;
    window.requestAnimationFrame = function(fn){
      window.__frames++;
      return orig.call(window, fn);
    };
    let err = '';
    try { if(typeof frame === 'function') frame(performance.now()); }
    catch(e){ err = e.message; }
    return { paused, frames: window.__frames, err };
  });
}
async function hostRoom(page, name){
  await page.evaluate(n => {
    document.getElementById('netName').value = n;
    document.getElementById('netHost').click();
  }, name);
  try {
    await page.waitForFunction(() => window.NET && NET.code && document.getElementById('netRoom').style.display === 'block', POLL);
  } catch(e){
    const info = await page.evaluate(() => ({
      status: document.getElementById('netStatus').textContent,
      code: window.NET && NET.code,
      room: document.getElementById('netRoom').style.display,
      click: typeof document.getElementById('netHost').onclick,
      server: document.getElementById('netServer').value,
      sent: window.__sent || null,
    }));
    throw new Error('host failed ' + JSON.stringify(info));
  }
  return page.evaluate(() => NET.code);
}
async function joinRoom(page, code, name){
  await page.evaluate((c, n) => {
    document.getElementById('netName').value = n;
    document.getElementById('netCode').value = c;
    document.getElementById('netJoin').click();
  }, code, name);
  await page.waitForFunction(() => window.NET && NET.lobby && NET.lobby.players && NET.lobby.players.length === 2, POLL);
}
async function readyAndStart(host, guest){
  await host.evaluate(() => document.getElementById('netReady').click());
  await guest.evaluate(() => document.getElementById('netReady').click());
  await host.waitForFunction(() => {
    const b = document.getElementById('netStart');
    return b && !b.disabled;
  }, POLL);
  await host.evaluate(() => document.getElementById('netStart').click());
  await host.waitForFunction(() => window.__netdbg && __netdbg.owns && __netdbg.you, POLL);
  await guest.waitForFunction(() => window.__netdbg && __netdbg.owns && __netdbg.you, POLL);
}
async function framesGrew(page){
  await page.bringToFront();
  const a = await page.evaluate(() => window.__frames);
  await wait(800);
  const b = await page.evaluate(() => window.__frames);
  return { grew: b - a, a, b };
}
async function playMode(browser, mode){
  const host = await openPage(browser, mode + '-host');
  const guest = await openPage(browser, mode + '-guest');
  const code = await hostRoom(host, 'Ada');
  await joinRoom(guest, code, 'Bea');
  await host.evaluate(m => document.getElementById(m).click(), mode === 'extract' ? 'netExtract' : mode === 'ctf' ? 'netCtf' : 'netFort');
  if(mode === 'fort'){
    await host.waitForFunction(() => /defending side/.test(document.getElementById('netStatus').textContent || ''), POLL);
    await guest.waitForFunction(() => {
      const lobby = window.__netdbg && window.__netdbg.lobby;
      return lobby && lobby.mode === 'fort' && lobby.players.length === 2 && lobby.players.every(p => p.team === 1);
    }, POLL);
  } else {
    await host.waitForFunction(m => window.__netdbg && __netdbg.lobby && __netdbg.lobby.mode === m, POLL, mode);
  }
  await readyAndStart(host, guest);
  const bootH = await resume(host);
  const bootG = await resume(guest);
  console.log(mode, 'resume', JSON.stringify(bootH), JSON.stringify(bootG));
  await wait(400);
  const grewH = await framesGrew(host);
  const grewG = await framesGrew(guest);
  const info = await host.evaluate(() => ({
    mode: window.__netdbg && __netdbg.mode,
    fort: window.__netdbg && __netdbg.fort,
    link: window.NET && NET.readout ? NET.readout() : '',
  }));
  let layout = null;
  if(mode === 'extract' || mode === 'ctf'){
    layout = await host.evaluate(() => {
      const prev = NET.linkName;
      NET.linkName = 'off';
      game.hold = { t: 3.2, running: true, team: player.team, site: 'B' };
      game.roundPhase = 'play';
      game.msgT = 0;
      render();
      const hidden = !(NET.hudReadout && NET.hudReadout.show);
      const hiddenBanner = NET.hudReadout ? NET.hudReadout.bannerBottom : 0;
      NET.linkName = 'home';
      render();
      const on = NET.hudReadout ? {
        show: !!NET.hudReadout.show, y: NET.hudReadout.y, h: NET.hudReadout.h, bottom: NET.hudReadout.bottom,
        bannerBottom: NET.hudReadout.bannerBottom,
      } : null;
      NET.linkName = prev;
      game.hold = null;
      render();
      return { hidden, hiddenBanner, on };
    });
    console.log(mode, 'readout layout', JSON.stringify(layout));
  }
  const errors = host._errors.concat(guest._errors);
  await host.close();
  await guest.close();
  return { grewH, grewG, info, errors, layout };
}

async function main(){
  const server = launchServer();
  await server.ready;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
    headless: 'new',
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,800',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
  });
  const problems = [];
  try {
    const probe = await openPage(browser, 'probe');
    const crashed = await probe.evaluate(() => {
      const out = [];
      try { mode = 'extract'; state = 'play'; artifact = null; render(); }
      catch(e){ out.push('extract ' + e.message); }
      try { mode = 'ctf'; game.flags = undefined; render(); }
      catch(e){ out.push('ctf ' + e.message); }
      return out;
    });
    console.log('first-frame probe', crashed.length ? crashed : 'ok');
    if(crashed.length) problems.push(crashed.join('; '));
    if(probe._errors.length) problems.push('probe ' + probe._errors.join('; '));
    await probe.close();

    if(process.env.HUD_SKIP_INTRO === '1'){
      /* modes only */
    } else {
    const solo = await openPage(browser, 'solo');
    await solo.evaluate(() => document.querySelector('button[data-mode="arena"]').click());
    await resume(solo);
    await solo.waitForFunction(() => document.getElementById('menu').style.display === 'none', POLL);
    const soloGrew = (await framesGrew(solo)).grew;
    if(soloGrew < 5) problems.push('single player frames ' + soloGrew);
    if(solo._errors.length) problems.push('single player ' + solo._errors.join('; '));
    console.log('single player frames', soloGrew, 'errors', solo._errors.length);
    await solo.close();

    const lobby = await openPage(browser, 'lobby');
    await lobby.evaluate(() => {
      document.getElementById('netName').value = 'Ada';
      document.getElementById('netHostSim').click();
    });
    await lobby.waitForFunction(() => {
      const lobby = window.__netdbg && window.__netdbg.lobby;
      return lobby && lobby.players && lobby.players.some(p => p.name === 'Sim');
    }, POLL);
    await lobby.evaluate(() => document.querySelector('[data-link="home"]').click());
    await lobby.evaluate(() => document.getElementById('online').scrollIntoView({ block: 'center' }));
    await wait(200);
    await shot(lobby, 'lobby-connection');
    const lobbyInfo = await lobby.evaluate(() => ({
      link: document.querySelector('[data-link="home"]').classList.contains('on'),
      off: document.querySelector('[data-link="off"]').classList.contains('on'),
      sim: (window.__netdbg.lobby.players || []).map(p => p.name + ':' + p.team).join(', '),
      status: document.getElementById('netStatus').textContent,
    }));
    console.log('lobby', JSON.stringify(lobbyInfo));
    if(!lobbyInfo.link || lobbyInfo.off) problems.push('connection preset did not select Typical home');
    if(!/Sim/.test(lobbyInfo.sim)) problems.push('simulated player missing');
    await lobby.evaluate(() => document.querySelector('[data-link="perfect"]').click());
    await lobby.evaluate(() => document.getElementById('netReady').click());
    await lobby.waitForFunction(() => {
      const b = document.getElementById('netStart');
      return b && !b.disabled;
    }, POLL);
    await lobby.evaluate(() => document.getElementById('netStart').click());
    await resume(lobby);
    await lobby.waitForFunction(() => window.NET && NET.readout && /Ping \d+ ms/.test(NET.readout()), { timeout: 8000, polling: 50 });
    await wait(400);
    const readout = await lobby.evaluate(() => NET.readout());
    console.log('readout', readout);
    if(!/other player/.test(readout)) problems.push('readout missing: ' + readout);
    const box = await lobby.evaluate(() => {
      render();
      const on = NET.hudReadout ? { show: !!NET.hudReadout.show, y: NET.hudReadout.y } : null;
      const prev = NET.linkName;
      NET.linkName = 'off';
      render();
      const offShown = !!(NET.hudReadout && NET.hudReadout.show);
      NET.linkName = prev;
      render();
      return { on, offShown, link: NET.linkName };
    });
    console.log('readout box', JSON.stringify(box));
    if(!box.on || !box.on.show) problems.push('readout hidden while a preset is selected');
    if(box.offShown) problems.push('readout shown while connection is off');
    await shot(lobby, 'match-readout');
    const lobbyErrors = lobby._errors.slice();
    const grew = (await framesGrew(lobby)).grew;
    if(grew < 5) problems.push('sim match frames ' + grew);
    if(lobbyErrors.length) problems.push('sim match ' + lobbyErrors.join('; '));
    await lobby.close();
    }

    const modes = process.env.HUD_MODE ? process.env.HUD_MODE.split(',') : ['extract', 'ctf', 'fort'];
    for(const mode of modes){
      const r = await playMode(browser, mode);
      console.log(mode, 'frames', JSON.stringify(r.grewH), JSON.stringify(r.grewG), 'info', JSON.stringify(r.info), 'errors', r.errors);
      if(r.grewH.grew < 5 || r.grewG.grew < 5) problems.push(mode + ' render loop stalled ' + r.grewH.grew + '/' + r.grewG.grew);
      if(r.info.mode !== mode) problems.push(mode + ' mode is ' + r.info.mode);
      if(r.errors.length) problems.push(mode + ' ' + r.errors.join('; '));
      if(mode === 'fort' && !(r.info.fort && r.info.fort.hp)) problems.push('fort snapshot missing');
      if(r.layout){
        if(!r.layout.hidden) problems.push(mode + ' readout shown with connection off');
        const on = r.layout.on;
        if(!on || !on.show) problems.push(mode + ' readout hidden while a preset is selected');
        else if(!(on.bannerBottom > 0) || on.y < on.bannerBottom + 8) problems.push(mode + ' readout covers the objective banner ' + JSON.stringify(on));
      }
    }
  } finally {
    await browser.close().catch(() => {});
    server.child.kill('SIGTERM');
    await wait(200);
  }
  if(problems.length){
    console.error('HUD BOOT FAIL');
    for(const p of problems) console.error(' -', p);
    console.error(server.log().slice(-800));
    process.exit(1);
  }
  console.log('hud-boot ok');
}

main().catch(e => { console.error(e); process.exit(1); });
