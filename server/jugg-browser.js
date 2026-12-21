'use strict';
// Two browsers play Juggernaut. A player outside vision is not drawn, and line of sight shows both.
const assert = require('assert');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const PORT = 8832;
const OUT = process.env.SHOT_DIR || '/tmp/jugg-m6';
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
      await page.waitForFunction(() => window.DART && document.getElementById('netJugg'), { polling: 100 });
      return page;
    }
    const a = await open();
    const b = await open();
    await a.evaluate(() => { document.getElementById('netName').value = 'Ada'; document.getElementById('netHost').click(); });
    await a.waitForFunction(() => (document.getElementById('netBig').textContent || '').length === 4, { polling: 100 });
    await a.evaluate(() => document.getElementById('netJugg').click());
    await a.waitForFunction(() => (document.getElementById('netModeHelp').textContent || '').indexOf('Juggernaut') === 0, { polling: 100 });
    const code = await a.evaluate(() => document.getElementById('netBig').textContent.trim());
    await b.evaluate(c => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = c;
      document.getElementById('netJoin').click();
    }, code);
    await b.waitForFunction(() => window.__netdbg && window.__netdbg.lobby && window.__netdbg.lobby.players.length === 2, { polling: 100, timeout: 20000 });
    await b.waitForFunction(() => (document.getElementById('netModeHelp').textContent || '').indexOf('Juggernaut') === 0, { polling: 100 });
    await b.evaluate(() => document.getElementById('netLeft').click());
    await b.waitForFunction(() => window.__netdbg.lobby.you.team === 1, { polling: 100 });
    await b.evaluate(() => document.getElementById('netRight').click());
    await b.waitForFunction(() => window.__netdbg.lobby.you.team === 2, { polling: 100 });
    const sides = await b.evaluate(() => ({
      left: document.querySelector('.netcol h3.left').textContent,
      right: document.querySelector('.netcol h3.right').textContent,
      team: window.__netdbg.lobby.you.team,
      start: document.getElementById('netStart').textContent,
      modes: ['netArena', 'netExtract', 'netCtf', 'netHns', 'netJugg'].map(id => document.getElementById(id).textContent),
    }));
    assert.strictEqual(sides.left, 'LEFT · HUNTERS');
    assert.strictEqual(sides.right, 'RIGHT · JUGGERNAUT');
    assert.strictEqual(sides.team, 2);
    const hostModes = await a.evaluate(() => ['netArena', 'netExtract', 'netCtf', 'netHns', 'netJugg'].filter(id => {
      const el = document.getElementById(id);
      return el && el.style.display !== 'none';
    }));
    assert.deepStrictEqual(hostModes, ['netArena', 'netExtract', 'netCtf', 'netHns', 'netJugg']);
    await a.evaluate(() => document.getElementById('netReady').click());
    await b.evaluate(() => document.getElementById('netReady').click());
    await a.waitForFunction(() => window.__netdbg.lobby.you.canStart === true, { polling: 100 });
    const startLabel = await a.evaluate(() => document.getElementById('netStart').textContent);
    assert.strictEqual(startLabel, 'Start Juggernaut');
    const scroll = page => page.evaluate(() => { document.getElementById('menu').scrollTop = document.getElementById('online').offsetTop - 8; });
    await scroll(a); await scroll(b);
    await shot(a, '01-lobby-hunter');
    await shot(b, '02-lobby-jugg');
    await a.evaluate(() => document.getElementById('netStart').click());
    await a.waitForFunction(() => {
      const d = window.__netdbg;
      return d && d.mode === 'jugg' && d.you && d.you.team === 1 && d.you.name === 'Ada' && d.you.jugg === false;
    }, { timeout: 20000, polling: 100 });
    await b.waitForFunction(() => {
      const d = window.__netdbg;
      return d && d.mode === 'jugg' && d.you && d.you.team === 2 && d.you.name === 'Bea' && d.you.jugg === true;
    }, { timeout: 20000, polling: 100 });
    async function resume(page){
      await page.evaluate(() => {
        if(!window.__rafPaused) return;
        window.__rafPaused = false;
        window.requestAnimationFrame = window.__raf;
        if(typeof frame === 'function') frame(performance.now());
      });
    }
    await resume(a); await resume(b);
    async function send(page, t){
      await page.evaluate(kind => window.__sock.send(JSON.stringify({ t: kind })), t);
    }
    await send(a, 'park');
    await wait(200);
    let walled = false;
    for(let n = 0; n < 20 && !walled; n++){
      await send(a, 'separate');
      await wait(350);
      const ada = await a.evaluate(() => {
        const snap = window.__snap;
        const listed = (window.__netdbg.ents || []).some(e => e.name === 'Bea');
        const leaked = snap && (snap.ents || []).some(e => e.name === 'Bea');
        return !listed && !leaked;
      });
      const bea = await b.evaluate(() => {
        const snap = window.__snap;
        const listed = (window.__netdbg.ents || []).some(e => e.name === 'Ada');
        const leaked = snap && (snap.ents || []).some(e => e.name === 'Ada');
        return !listed && !leaked;
      });
      walled = ada && bea;
    }
    assert.ok(walled, 'a wall keeps each player out of the other snapshot');
    const hidden = await a.evaluate(() => {
      const snap = window.__snap;
      const bea = (snap.humans || []).find(h => h.name === 'Bea');
      return {
        ents: (snap.ents || []).map(e => e.name),
        beaX: bea ? bea.x : null,
        beaY: bea ? bea.y : null,
        name: snap.jugg && snap.jugg.name,
        goal: snap.jugg && snap.jugg.goal,
      };
    });
    assert.ok(!hidden.ents.includes('Bea'));
    assert.ok(hidden.beaX == null && hidden.beaY == null, 'the hidden juggernaut has no coordinates');
    assert.strictEqual(hidden.name, 'Bea');
    assert.strictEqual(hidden.goal, 15);
    await wait(400);
    await shot(a, '03-hunter-wall');
    await shot(b, '04-jugg-wall');

    async function lookAt(page, name){
      await page.evaluate(nm => {
        const other = (window.__netdbg.ents || []).find(e => e.name === nm);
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
    await shot(a, '05-hunter-sees');
    await shot(b, '06-jugg-sees');
    const seen = await a.evaluate(() => {
      const snap = window.__snap || {};
      const e = (snap.ents || []).find(x => x.name === 'Bea');
      return { name: e && e.name, x: e && e.x, y: e && e.y, jugg: !!(e && e.jugg), youJugg: !!(snap.you && snap.you.jugg) };
    });
    assert.strictEqual(seen.name, 'Bea');
    assert.strictEqual(seen.jugg, true);
    assert.ok(seen.x != null && seen.y != null);
    assert.strictEqual(seen.youJugg, false);
    const bea = await b.evaluate(() => (window.__snap && window.__snap.you) || {});
    assert.strictEqual(bea.jugg, true);
    assert.strictEqual(bea.name, 'Bea');
    if(errors.length) throw new Error(errors.join('\n'));
    console.log('jugg browser ok', code);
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
