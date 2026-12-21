'use strict';
// Two browsers: Extraction lobby, then a locked site. The player behind a wall is not on the other screen.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const PORT = 8808;
const OUT = process.env.SHOT_DIR || '/tmp/extraction-m3';
fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function shot(page, name, canvas){
  const file = path.join(OUT, name + '.png');
  if(canvas) await page.screenshot({ path: file });
  else {
    const client = await page.createCDPSession();
    const { data } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: false });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    await client.detach().catch(() => {});
  }
  console.log('shot', file);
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
      });
      await page.goto('http://127.0.0.1:' + PORT + '/', { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForFunction(() => window.DART && document.getElementById('netHost'), { polling: 100 });
      return page;
    }
    const a = await open();
    const b = await open();
    await a.evaluate(() => { document.getElementById('netName').value = 'Ada'; document.getElementById('netHost').click(); });
    await a.waitForFunction(() => (document.getElementById('netBig').textContent || '').length === 4, { polling: 100 });
    const code = await a.evaluate(() => document.getElementById('netBig').textContent.trim());
    await a.evaluate(() => document.getElementById('netExtract').click());
    await wait(500);
    console.log('mode', await a.evaluate(() => ({
      help: document.getElementById('netModeHelp').textContent,
      sent: window.__sent,
      mode: window.__netdbg && window.__netdbg.lobby,
    })));
    await a.waitForFunction(() => {
      const help = document.getElementById('netModeHelp').textContent || '';
      return help.indexOf('Extraction') === 0;
    }, { polling: 100, timeout: 10000 });
    await b.evaluate(c => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = c;
      document.getElementById('netJoin').click();
    }, code);
    await wait(800);
    console.log('bea', await b.evaluate(() => ({
      status: document.getElementById('netStatus').textContent,
      lobby: window.__netdbg && window.__netdbg.lobby,
      err: window.__sent,
    })));
    await b.waitForFunction(() => window.__netdbg.lobby && window.__netdbg.lobby.players.length === 2, { polling: 100, timeout: 10000 });
    await a.evaluate(() => { const m = document.getElementById('menu'); m.scrollTop = document.getElementById('online').offsetTop - 8; });
    await shot(a, '01-extraction-lobby');
    await a.evaluate(() => document.getElementById('netReady').click());
    await b.evaluate(() => document.getElementById('netReady').click());
    await a.waitForFunction(() => window.__netdbg.lobby.you.canStart === true, { polling: 100 });
    await a.evaluate(() => { const m = document.getElementById('menu'); m.scrollTop = document.getElementById('online').offsetTop - 8; });
    await b.evaluate(() => { const m = document.getElementById('menu'); m.scrollTop = document.getElementById('online').offsetTop - 8; });
    await shot(a, '02-ready-host-attack');
    await shot(b, '03-ready-guest-defend');
    await a.evaluate(() => document.getElementById('netStart').click());
    await a.waitForFunction(() => {
      const d = window.__netdbg;
      return d && d.owns && d.mode === 'extract' && d.site === 'B' && d.hold && d.hold.running && d.you && d.you.team === 1 && !(d.ents || []).some(e => e.human);
    }, { timeout: 60000, polling: 250 });
    await b.waitForFunction(() => {
      const d = window.__netdbg;
      return d && d.owns && d.you && d.you.team === 2 && d.site === 'B' && !(d.ents || []).some(e => e.human);
    }, { timeout: 60000, polling: 250 });
    await a.evaluate(() => { window.__rafPaused = false; window.requestAnimationFrame = window.__raf; if(typeof frame === 'function') frame(performance.now()); });
    await b.evaluate(() => { window.__rafPaused = false; window.requestAnimationFrame = window.__raf; if(typeof frame === 'function') frame(performance.now()); });
    await wait(600);
    await shot(a, '04-ada-site-locked', true);
    await shot(b, '05-bea-cannot-see-ada', true);
    const da = await a.evaluate(() => window.__netdbg);
    const db = await b.evaluate(() => window.__netdbg);
    console.log('ada', JSON.stringify({ team: da.you.team, site: da.site, hold: da.hold, humans: da.ents.filter(e => e.human).length }));
    console.log('bea', JSON.stringify({ team: db.you.team, site: db.site, humans: db.ents.filter(e => e.human).length }));
    if(errors.length) throw new Error(errors.join('\n'));
    console.log('extract browser ok', code);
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
