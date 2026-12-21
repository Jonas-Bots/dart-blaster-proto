'use strict';
// Two real Chrome pages join one lobby and tag each other. DART_TEST places them in sight.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const PORT = 8799;
const ROOT = path.join(__dirname, '..');
const OUT = process.env.SHOT_DIR || '/tmp/dart-m1';
fs.mkdirSync(OUT, { recursive: true });

function wait(ms){ return new Promise(r => setTimeout(r, ms)); }
async function hold(page){
  await page.evaluateOnNewDocument(() => {
    window.__raf = window.requestAnimationFrame.bind(window);
    window.__rafPaused = true;
    window.requestAnimationFrame = function(){ return 0; };
  });
}
async function resume(page){
  await page.evaluate(() => {
    if(!window.__rafPaused) return;
    window.__rafPaused = false;
    window.requestAnimationFrame = window.__raf;
    if(typeof frame === 'function') frame(performance.now());
  });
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

async function main(){
  const server = spawn(process.execPath, ['index.js', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: __dirname,
    env: Object.assign({}, process.env, { DART_TEST: '1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', d => { log += d; });
  server.stderr.on('data', d => { log += d; });
  const ready = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start\n' + log)), 8000);
    server.stdout.on('data', () => { if(log.includes('Dart Blaster Arena server')){ clearTimeout(t); resolve(); } });
    server.on('exit', code => { clearTimeout(t); reject(new Error('server exited ' + code + '\n' + log)); });
  });
  void ready;
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
    headless: 'new',
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,800'],
  });
  const errors = [];
  try {
    const sp = await browser.newPage();
    sp.on('pageerror', e => errors.push('sp ' + e.message));
    await sp.setViewport({ width: 1280, height: 800 });
    await hold(sp);
    await sp.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await sp.waitForFunction(() => window.DART && document.getElementById('netHost'));
    if(process.env.SKIP_SP === '1'){ console.log('skip sp'); await sp.close(); }
    else {
    console.log('sp ready');
    await sp.evaluate(() => document.querySelector('button[data-mode="arena"]').click());
    await resume(sp);
    await sp.waitForFunction(() => document.getElementById('menu').style.display === 'none');
    await wait(400);
    await shot(sp, '01-single-player');
    await sp.close();
    }

    const a = await browser.newPage();
    const b = await browser.newPage();
    for(const p of [a, b]){
      p.on('pageerror', e => errors.push(e.message));
      await p.setViewport({ width: 1280, height: 800 });
      await hold(p);
      await p.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
      await p.waitForFunction(() => window.DART && document.getElementById('netHost'));
    }
    console.log('both menus held');
    await a.evaluate(() => { document.getElementById('netName').value = 'Ada'; document.getElementById('netHost').click(); });
    await wait(800);
    console.log('after host', await a.evaluate(() => ({
      status: document.getElementById('netStatus').textContent,
      big: document.getElementById('netBig').textContent,
      server: document.getElementById('netServer').value,
      net: !!window.NET,
    })), 'pageerrors', errors);
    console.log('serverlog', log.slice(-1500));
    await a.waitForFunction(() => (document.getElementById('netBig').textContent || '').length === 4);
    const code = await a.evaluate(() => document.getElementById('netBig').textContent.trim());
    console.log('lobby', code);
    await a.evaluate(() => { const menu = document.getElementById('menu'); const box = document.getElementById('online'); menu.scrollTop = box.offsetTop - 40; });
    await shot(a, '02-host-lobby');
    await b.evaluate((code) => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = code;
      document.getElementById('netJoin').click();
    }, code);
    await wait(1000);
    console.log('after join', await b.evaluate(() => ({
      status: document.getElementById('netStatus').textContent,
      code: document.getElementById('netCode').value,
      room: document.getElementById('netRoom').style.display,
    })), 'log', log.slice(-400), 'errs', errors);
    await a.waitForFunction(() => window.__netdbg && window.__netdbg.lobby && window.__netdbg.lobby.players.length === 2);
    await b.waitForFunction(() => window.__netdbg && window.__netdbg.lobby && window.__netdbg.lobby.players.length === 2);
    async function scrollLobby(page){
      await page.evaluate(() => {
        const menu = document.getElementById('menu');
        const box = document.getElementById('online');
        menu.scrollTop = Math.max(0, box.offsetTop - 8);
      });
    }
    await scrollLobby(a);
    await shot(a, '02-joined-default-teams');
    await a.evaluate(() => document.getElementById('netRight').click());
    await b.evaluate(() => document.getElementById('netLeft').click());
    await a.waitForFunction(() => {
      const l = window.__netdbg.lobby;
      const bea = l.players.find(p => p.name === 'Bea');
      return l.you.team === 2 && bea && bea.team === 1 && !l.you.ready;
    });
    await a.evaluate(() => document.getElementById('netReady').click());
    await b.evaluate(() => document.getElementById('netReady').click());
    await a.waitForFunction(() => window.__netdbg.lobby.you.canStart === true);
    await b.waitForFunction(() => {
      const l = window.__netdbg.lobby;
      return l.players.every(p => p.ready) && l.you.team === 1 && !l.you.host && l.you.canStart === false;
    });
    const guestStart = await b.evaluate(() => getComputedStyle(document.getElementById('netStart')).display);
    if(guestStart !== 'none') throw new Error('guest can see Start');
    await scrollLobby(a);
    await scrollLobby(b);
    await shot(a, '03-ready-ada-right-host');
    await shot(b, '04-ready-bea-left-guest');
    const startBtn = await a.evaluate(() => {
      const b = document.getElementById('netStart');
      const info = { disabled: b.disabled, text: b.textContent };
      b.click();
      return info;
    });
    console.log('start click', startBtn, 'sent', await a.evaluate(() => window.__sent), 'log', log.slice(-250));
    try {
    await a.waitForFunction(() => window.__netdbg && window.__netdbg.owns && window.__netdbg.you && window.__netdbg.you.team === 2, { timeout: 180000, polling: 250 });
    } catch(e){
      console.log('stuck', await a.evaluate(() => ({
        menu: document.getElementById('menu').style.display,
        owns: window.NET && window.NET.ownsSim,
        sent: window.__sent,
        you: window.__netdbg && window.__netdbg.you,
        lobby: window.__netdbg && window.__netdbg.lobby && window.__netdbg.lobby.you,
        status: document.getElementById('netStatus').textContent,
      })));
      console.log(log.slice(-600));
      throw e;
    }
    await b.waitForFunction(() => window.__netdbg && window.__netdbg.owns && window.__netdbg.you && window.__netdbg.you.team === 1, { timeout: 180000, polling: 250 });
    await b.waitForFunction(() => window.__netdbg && window.__netdbg.owns && window.__netdbg.you);
    await a.waitForFunction(() => {
      const d = window.__netdbg;
      return d && d.you && d.humans && d.humans.length === 2 && Math.hypot(d.camx - d.you.x, d.camy - d.you.y) < 50;
    }, { timeout: 8000 });

    async function aim(page){
      const pt = await page.evaluate(() => {
        const d = window.__netdbg;
        const other = (d.humans || []).find(h => h.name !== d.you.name && !h.dead) || (d.humans || []).find(h => h.name !== d.you.name);
        if(!other) return null;
        return {
          x: (other.x - d.camx) * d.zoom + d.W / 2,
          y: (other.y - d.camy) * d.zoom + d.H / 2,
          name: other.name,
        };
      });
      if(!pt) return null;
      const x = Math.max(1, Math.min(1270, pt.x));
      const y = Math.max(1, Math.min(790, pt.y));
      await page.evaluate((x, y) => {
        const c = document.getElementById('c');
        c.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
      }, x, y);
      return { x, y, name: pt.name };
    }
    async function buttons(page, down){
      await page.evaluate((down) => {
        const c = document.getElementById('c');
        const type = down ? 'mousedown' : 'mouseup';
        c.dispatchEvent(new MouseEvent(type, { clientX: 400, clientY: 400, bubbles: true, button: 2, buttons: down ? 2 : 0 }));
        c.dispatchEvent(new MouseEvent(type, { clientX: 400, clientY: 400, bubbles: true, button: 0, buttons: down ? 1 : 0 }));
        if(!down) window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
      }, down);
    }
    for(let i = 0; i < 15; i++){ await aim(a); await aim(b); await wait(100); }
    await resume(a); await resume(b);
    console.log('resumed');
    await a.waitForFunction(() => window.__netdbg.ents.some(e => e.human), { timeout: 8000 });
    await b.waitForFunction(() => window.__netdbg.ents.some(e => e.human), { timeout: 8000 });
    await shot(a, '03-ada-sees-bea');
    await shot(b, '04-bea-sees-ada');

    await buttons(a, true);
    await buttons(b, true);
    let tagged = false;
    for(let i = 0; i < 40; i++){
      await wait(200);
      await aim(a); await aim(b);
      const scores = await a.evaluate(() => window.__netdbg.you.tags) ;
      const scoresB = await b.evaluate(() => window.__netdbg.you.tags);
      if((scores || 0) + (scoresB || 0) >= 1){ tagged = true; break; }
    }
    await shot(a, '05-after-tag-ada');
    await shot(b, '06-after-tag-bea');
    const endA = await a.evaluate(() => window.__netdbg);
    const endB = await b.evaluate(() => window.__netdbg);
    console.log('ada', JSON.stringify(endA.you), 'bea', JSON.stringify(endB.you), 'tagged', tagged);
    if(errors.length) console.log('pageerrors', errors);
    if(!tagged){
      console.log(log.slice(-2000));
      throw new Error('neither player scored a tag');
    }
    if(errors.length) throw new Error(errors.join('\n'));
    console.log('browser test ok', code);
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGTERM');
    await wait(200);
  }
}

main().catch(err => { console.error(err); process.exit(1); });
