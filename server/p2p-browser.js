'use strict';
// Two Chrome pages share one peer-to-peer lobby and match. DART_TEST stays off.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');

const BASE = process.env.DART_URL || 'http://127.0.0.1:8080/';
const OUT = process.env.SHOT_DIR || '/tmp/grokme-p2p';
fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(frame, fn, ms, label, arg){
  const born = Date.now();
  let last;
  while(Date.now() - born < ms){
    last = await frame.evaluate(fn, arg);
    if(last) return last;
    await wait(150);
  }
  const status = await frame.evaluate(() => ({
    status: document.getElementById('netStatus') && document.getElementById('netStatus').textContent,
    big: document.getElementById('netBig') && document.getElementById('netBig').textContent,
    fail: window.NET && NET.failNote,
    dbg: window.__netdbg && { mode: __netdbg.mode, owns: __netdbg.owns, players: __netdbg.lobby && __netdbg.lobby.players },
  })).catch(e => String(e));
  throw new Error(label + ' ' + JSON.stringify(last) + ' ' + JSON.stringify(status));
}

async function shot(page, name){
  const file = path.join(OUT, name + '.png');
  const client = await page.createCDPSession();
  const { data } = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: false });
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
  await client.detach().catch(() => {});
  console.log('shot', file);
}

async function game(page){
  await page.waitForSelector('iframe');
  const born = Date.now();
  while(Date.now() - born < 15000){
    const frame = page.frames().find(f => /\/dart\/index\.html/.test(f.url()));
    if(frame){
      try {
        await frame.waitForFunction(() => window.DART && document.getElementById('netHost') && document.getElementById('netHost').onclick, { timeout: 8000 });
        return frame;
      } catch(e){}
    }
    await wait(100);
  }
  throw new Error('game frame missing ' + page.frames().map(f => f.url()).join(' | '));
}

async function main(){
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME || '/usr/local/bin/google-chrome',
    headless: 'new',
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,800', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    const sp = await browser.newPage();
    sp.on('pageerror', e => errors.push('sp ' + e.message));
    sp.on('console', msg => { if(msg.type() === 'error') errors.push('sp console ' + msg.text()); });
    await sp.setViewport({ width: 1280, height: 800 });
    await sp.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const spf = await game(sp);
    await spf.evaluate(() => document.querySelector('button[data-mode="arena"]').click());
    await spf.waitForFunction(() => document.getElementById('menu').style.display === 'none');
    await wait(300);
    await shot(sp, '01-single-player');
    await sp.close();

    async function open(name){
      const page = await browser.newPage();
      page.on('pageerror', e => errors.push(name + ' ' + e.message));
      page.on('console', msg => { if(msg.type() === 'error') errors.push(name + ' console ' + msg.text()); });
      await page.setViewport({ width: 1280, height: 800 });
      await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const frame = await game(page);
      return { page, frame };
    }

    const a = await open('ada');
    const b = await open('bea');
    console.log('p2p', await a.frame.evaluate(() => ({
      p2p: !!(window.DART_P2P && DART_P2P.available()),
      serverHidden: document.getElementById('netServer').style.display,
    })));
    await a.frame.evaluate(() => {
      document.getElementById('netName').value = 'Ada';
      document.getElementById('netHost').click();
    });
    const code = await until(a.frame, () => {
      const t = (document.getElementById('netBig').textContent || '').trim();
      return t.length === 4 ? t : '';
    }, 20000, 'no lobby code');
    console.log('code', code, await a.frame.evaluate(() => document.getElementById('netStatus').textContent));
    await a.frame.evaluate(() => { document.getElementById('menu').scrollTop = document.getElementById('online').offsetTop - 20; });
    await shot(a.page, '02-host-lobby');

    await b.frame.evaluate((code) => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = code;
      document.getElementById('netJoin').click();
    }, code);
    await until(a.frame, () => window.__netdbg && __netdbg.lobby && __netdbg.lobby.players.length === 2, 20000, 'ada lobby');
    await until(b.frame, () => window.__netdbg && __netdbg.lobby && __netdbg.lobby.players.length === 2, 20000, 'bea lobby');
    console.log('lobby', await a.frame.evaluate(() => __netdbg.lobby), await b.frame.evaluate(() => document.getElementById('netStatus').textContent));
    await b.frame.evaluate(() => { document.getElementById('menu').scrollTop = document.getElementById('online').offsetTop - 20; });
    await shot(b.page, '03-guest-lobby');

    async function ready(frame){
      await frame.evaluate(() => {
        const you = window.NET && NET.lobby && NET.lobby.you;
        if(!you || !you.ready) document.getElementById('netReady').click();
      });
    }
    await ready(a.frame);
    await ready(b.frame);
    await until(a.frame, () => { const s = document.getElementById('netStart'); return !!(s && !s.disabled); }, 8000, 'start disabled');

    async function play(mode, label){
      await a.frame.evaluate((mode) => {
        const now = window.NET && NET.lobby && NET.lobby.mode;
        if(now === mode) return;
        const id = { arena: 'netArena', extract: 'netExtract', ctf: 'netCtf' }[mode];
        document.getElementById(id).click();
      }, mode);
      await until(a.frame, (mode) => window.NET && NET.lobby && NET.lobby.mode === mode, 5000, 'mode', mode);
      await until(b.frame, (mode) => window.NET && NET.lobby && NET.lobby.mode === mode, 5000, 'guest mode', mode);
      const readyBorn = Date.now();
      while(Date.now() - readyBorn < 6000){
        await ready(a.frame);
        await ready(b.frame);
        const ok = await a.frame.evaluate(() => {
          const L = window.NET && NET.lobby;
          return !!(L && L.players && L.players.length && L.players.every(p => p.ready));
        });
        if(ok) break;
        await wait(200);
      }
      await until(a.frame, () => { const s = document.getElementById('netStart'); return !!(s && !s.disabled); }, 8000, 'start disabled');
      await a.frame.evaluate(() => document.getElementById('netStart').click());
      await until(a.frame, (mode) => !!(window.NET && NET.ownsSim && window.__netdbg && __netdbg.mode === mode), 20000, 'ada ' + mode, mode);
      await until(b.frame, (mode) => !!(window.NET && NET.ownsSim && window.__netdbg && __netdbg.mode === mode), 20000, 'bea ' + mode, mode);
      await wait(700);
      const info = await a.frame.evaluate(() => ({
        mode: __netdbg.mode, you: __netdbg.you, owns: __netdbg.owns,
        ents: (__netdbg.ents || []).map(e => e.name),
      }));
      const guest = await b.frame.evaluate(() => ({
        mode: __netdbg.mode, you: __netdbg.you && __netdbg.you.name, owns: NET.ownsSim,
      }));
      console.log(label, JSON.stringify(info), JSON.stringify(guest));
      await shot(a.page, label + '-ada');
      await shot(b.page, label + '-bea');
      if(!info.you || guest.you !== 'Bea' || info.mode !== mode) throw new Error(label + ' did not share a match');
    }

    await play('arena', '04-arena');
    await a.frame.evaluate(() => window.DART.showMenu());
    await b.frame.evaluate(() => window.DART.showMenu());
    await wait(300);

    // Fresh lobby for extraction, then CTF, with the connection preset on.
    await a.frame.evaluate(() => {
      document.getElementById('netName').value = 'Ada';
      document.querySelector('[data-link="home"]').click();
      document.getElementById('netHostSim').click();
    });
    const code2 = await until(a.frame, () => {
      const t = (document.getElementById('netBig').textContent || '').trim();
      return t.length === 4 ? t : '';
    }, 20000, 'no second code');
    await b.frame.evaluate((code) => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = code;
      document.querySelector('[data-link="home"]').click();
      document.getElementById('netJoin').click();
    }, code2);
    await until(a.frame, () => window.__netdbg && __netdbg.lobby && __netdbg.lobby.players.length >= 2, 20000, 'extract lobby');
    await play('extract', '05-extract');
    await a.frame.evaluate(() => window.DART.showMenu());
    await b.frame.evaluate(() => window.DART.showMenu());
    await wait(300);
    await a.frame.evaluate(() => {
      document.getElementById('netName').value = 'Ada';
      document.getElementById('netHost').click();
    });
    const code3 = await until(a.frame, () => {
      const t = (document.getElementById('netBig').textContent || '').trim();
      return t.length === 4 ? t : '';
    }, 20000, 'no third code');
    await b.frame.evaluate((code) => {
      document.getElementById('netName').value = 'Bea';
      document.getElementById('netCode').value = code;
      document.getElementById('netJoin').click();
    }, code3);
    await until(a.frame, () => !!(window.__netdbg && __netdbg.lobby && __netdbg.lobby.players.length === 2), 20000, 'ctf lobby');
    await play('ctf', '06-ctf');
    const readout = await a.frame.evaluate(() => window.__netdbg && __netdbg.link);
    console.log('readout', readout);
    if(!readout || !/Ping/.test(readout) || !/upd\/s/.test(readout)) throw new Error('missing connection readout: ' + readout);

    await a.frame.evaluate(() => window.DART.showMenu());
    await b.page.bringToFront();
    await b.frame.evaluate(() => window.DART.showMenu());
    await wait(400);
    await b.frame.evaluate(() => {
      document.getElementById('netCode').value = 'ZZZZ';
      document.getElementById('netJoin').click();
    });
    await until(b.frame, () => /No lobby with that code/.test(document.getElementById('netStatus').textContent || ''), 20000, 'bad code');
    await shot(b.page, '07-no-lobby');
    console.log('bad code', await b.frame.evaluate(() => document.getElementById('netStatus').textContent));
    if(errors.length){
      console.log('errors', errors.slice(0, 20));
      throw new Error('page errors: ' + errors.slice(0, 5).join(' | '));
    }
    console.log('ok');
  } finally {
    await browser.close();
  }
}

main().catch(err => { console.error(err); process.exit(1); });
