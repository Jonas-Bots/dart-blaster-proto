'use strict';
// Two browsers play Hide & Seek. The seeker does not receive a hidden player, and does once vision allows.
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const PORT = 8824;
const OUT = process.env.SHOT_DIR || '/tmp/hns-m5';
fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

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
  const born = Date.now();
  while(!log.includes('Dart Blaster') && Date.now() - born < 8000) await wait(30);
  if(!log.includes('Dart Blaster')) throw new Error(log);
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
    headless: 'new',
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,800'],
  });
  const errors = [];
  try {
    async function open(){
      const page = await browser.newPage();
      page.on('pageerror', e => errors.push(e.message));
      await page.setViewport({ width: 1280, height: 800 });
      await page.evaluateOnNewDocument(() => {
        window.__raf = window.requestAnimationFrame.bind(window);
        window.__rafPaused = true;
        window.requestAnimationFrame = function(){ return 0; };
        const Orig = window.WebSocket;
        function Socket(url, proto){
          const ws = proto == null ? new Orig(url) : new Orig(url, proto);
          window.__sock = ws;
          ws.addEventListener('message', ev => {
            try {
              const m = JSON.parse(ev.data);
              if(m && m.t === 'snap') window.__snap = m;
            } catch(err){}
          });
          return ws;
        }
        Socket.prototype = Orig.prototype;
        Socket.OPEN = Orig.OPEN;
        Socket.CONNECTING = Orig.CONNECTING;
        Socket.CLOSING = Orig.CLOSING;
        Socket.CLOSED = Orig.CLOSED;
        window.WebSocket = Socket;
      });
      await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForFunction(() => window.DART && document.getElementById('netHns'), { polling: 100 });
      return page;
    }
    const a = await open();
    const b = await open();
    await a.evaluate(() => { document.getElementById('netName').value = 'Ada'; document.getElementById('netHost').click(); });
    await a.waitForFunction(() => (document.getElementById('netBig').textContent || '').length === 4, { polling: 100 });
    await a.evaluate(() => document.getElementById('netHns').click());
    await a.waitForFunction(() => (document.getElementById('netModeHelp').textContent || '').indexOf('Hide & Seek') === 0, { polling: 100 });
    const code = await a.evaluate(() => document.getElementById('netBig').textContent.trim());
    await b.evaluate(c => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = c;
      document.getElementById('netJoin').click();
    }, code);
    await b.waitForFunction(() => window.__netdbg && window.__netdbg.lobby && window.__netdbg.lobby.players.length === 2, { polling: 100, timeout: 20000 });
    await b.waitForFunction(() => (document.getElementById('netModeHelp').textContent || '').indexOf('Hide & Seek') === 0, { polling: 100 });
    const sides = await b.evaluate(() => ({
      left: document.querySelector('.netcol h3.left').textContent,
      right: document.querySelector('.netcol h3.right').textContent,
      team: window.__netdbg.lobby.you.team,
    }));
    assert.strictEqual(sides.left, 'LEFT · SEEKER');
    assert.strictEqual(sides.right, 'RIGHT · HIDERS');
    assert.strictEqual(sides.team, 2);
    await a.evaluate(() => document.getElementById('netReady').click());
    await b.evaluate(() => document.getElementById('netReady').click());
    await a.waitForFunction(() => window.__netdbg.lobby.you.canStart === true, { polling: 100 });
    const scroll = page => page.evaluate(() => { document.getElementById('menu').scrollTop = document.getElementById('online').offsetTop - 8; });
    await scroll(a); await scroll(b);
    await shot(a, '01-lobby-seeker');
    await shot(b, '02-lobby-hider');
    await a.evaluate(() => document.getElementById('netStart').click());
    await a.waitForFunction(() => {
      const d = window.__netdbg;
      const snap = window.__snap;
      return d && d.mode === 'hns' && d.hidePhase > 0 && d.you && d.you.team === 1
        && !(d.ents || []).some(e => e.name === 'Bea' || (e.human && e.team === 2))
        && snap && snap.mode === 'hns' && !(snap.ents || []).some(e => e.name === 'Bea');
    }, { timeout: 20000, polling: 100 });
    await b.waitForFunction(() => {
      const d = window.__netdbg;
      return d && d.mode === 'hns' && d.hidePhase > 0 && d.you && d.you.team === 2 && d.you.name === 'Bea';
    }, { timeout: 20000, polling: 100 });
    const hiddenSnap = await a.evaluate(() => window.__snap);
    assert.ok(hiddenSnap.hns.hidePhase > 0);
    assert.ok(!(hiddenSnap.ents || []).some(e => e.team === 2), 'seeker snapshot lists no hider during the hide');
    const beaListed = (hiddenSnap.humans || []).find(h => h.name === 'Bea');
    if(beaListed){
      assert.strictEqual(beaListed.x, undefined);
      assert.strictEqual(beaListed.y, undefined);
    }
    async function resume(page){
      await page.evaluate(() => {
        if(!window.__rafPaused) return;
        window.__rafPaused = false;
        window.requestAnimationFrame = window.__raf;
        if(typeof frame === 'function') frame(performance.now());
      });
    }
    await resume(a); await resume(b);
    await wait(600);
    await shot(a, '03-seeker-blind');
    await shot(b, '04-hider-hiding');

    await a.waitForFunction(() => window.__netdbg && window.__netdbg.mode === 'hns' && window.__netdbg.hidePhase === 0, { timeout: 25000, polling: 200 });
    async function send(page, t){
      await page.evaluate(kind => window.__sock.send(JSON.stringify({ t: kind })), t);
    }
    let walled = false;
    for(let n = 0; n < 20 && !walled; n++){
      await send(a, 'separate');
      await wait(350);
      const ada = await a.evaluate(() => !(window.__netdbg.ents || []).some(e => e.name === 'Bea'));
      const bea = await b.evaluate(() => !(window.__netdbg.ents || []).some(e => e.name === 'Ada'));
      walled = ada && bea;
    }
    assert.ok(walled, 'a wall keeps each player out of the other snapshot');
    await wait(400);
    await shot(a, '05-seeker-wall');
    await shot(b, '06-hider-wall');

    async function lookAt(page, name){
      await page.evaluate(name => {
        const other = (window.__netdbg.ents || []).find(e => e.name === name);
        if(!other) return;
        const D = window.DART;
        const z = D.cam.zoom || 1;
        D.mouse.x = (other.x - D.cam.x) * z + D.W / 2;
        D.mouse.y = (other.y - D.cam.y) * z + D.H / 2;
        D.mouse.r = true;
      }, name);
    }
    let shown = false;
    for(let n = 0; n < 25 && !shown; n++){
      await send(a, 'meet');
      await wait(250);
      await lookAt(a, 'Bea');
      await lookAt(b, 'Ada');
      await wait(400);
      const ada = await a.evaluate(() => (window.__netdbg.ents || []).some(e => e.name === 'Bea' && e.x != null));
      const bea = await b.evaluate(() => (window.__netdbg.ents || []).some(e => e.name === 'Ada' && e.x != null));
      shown = ada && bea;
    }
    assert.ok(shown, 'line of sight puts each player in the other snapshot');
    await lookAt(a, 'Bea');
    await lookAt(b, 'Ada');
    await wait(500);
    await shot(a, '07-seeker-sees');
    await shot(b, '08-hider-sees');
    const seen = await a.evaluate(() => {
      const e = (window.__netdbg.ents || []).find(x => x.name === 'Bea');
      return { name: e && e.name, x: e && e.x, y: e && e.y, phase: window.__netdbg.hidePhase };
    });
    assert.strictEqual(seen.name, 'Bea');
    assert.ok(seen.x != null && seen.y != null);
    assert.strictEqual(seen.phase, 0);
    if(errors.length) throw new Error(errors.join('\n'));
    console.log('hns browser ok', code);
  } catch(e){
    console.error(log.slice(-800));
    throw e;
  } finally {
    await browser.close().catch(() => {});
    server.kill('SIGTERM');
    await wait(200);
  }
}

main().catch(e => { console.error(e); process.exit(1); });