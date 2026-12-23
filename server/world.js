'use strict';
// One authoritative Arena match. The simulation is the game script from index.html,
// run headlessly, with a small patch so more than one human can be driven by input.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');

function makeCtx(){
  const ctx = new Proxy(function(){ return ctx; }, {
    get(_t, prop){
      if(prop === 'filter') return '';
      if(prop === 'canvas') return null;
      return ctx;
    },
    set(){ return true; },
    apply(){ return ctx; },
  });
  function el(){
    return {
      style: {},
      classList: { toggle(){}, add(){}, remove(){}, contains(){ return false; } },
      dataset: {},
      innerHTML: '',
      textContent: '',
      value: '',
      className: '',
      width: 1280,
      height: 720,
      append(){},
      appendChild(c){ return c; },
      addEventListener(){},
      removeEventListener(){},
      setAttribute(){},
      getAttribute(){ return null; },
      focus(){},
      click(){},
      getContext(){ return ctx; },
    };
  }
  const sandbox = {
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    queueMicrotask,
    performance: { now: () => Date.now() },
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    requestAnimationFrame(){},
    cancelAnimationFrame(){},
    localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} },
    confirm(){ return false; },
    DOMMatrix: class DOMMatrix { rotateSelf(){ return this; } },
    Image: class Image {
      set src(v){ this._src = v; }
      get src(){ return this._src; }
      get width(){ return 0; }
      get height(){ return 0; }
      get naturalWidth(){ return 0; }
      get naturalHeight(){ return 0; }
    },
    document: {
      getElementById(){ return el(); },
      createElement(){ return el(); },
      querySelector(){ return el(); },
      querySelectorAll(){ return []; },
      addEventListener(){},
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  return sandbox;
}

const { patchGame } = require('../sim-source.cjs');

function gameSource(){
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  return patchGame(html);
}

let compiled = null;
function compile(){
  if(!compiled) compiled = new vm.Script(gameSource(), { filename: 'dart-sim.js' });
  return compiled;
}

function createWorld(){
  const sandbox = makeCtx();
  vm.createContext(sandbox);
  compile().runInContext(sandbox);
  if(!sandbox.__api) throw new Error('Sim failed to export __api');
  return sandbox.__api;
}

module.exports = { createWorld, ROOT };
