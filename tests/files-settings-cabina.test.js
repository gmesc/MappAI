'use strict';
/* 0144 A1: i due renderer veri e il profilo vero, davanti al solo DOM delle finestre
   e al motore modali ridotti. MutationObserver consegna le mutazioni in microtask,
   come nel browser; l'anteprima differita riproduce il vuoto fra le due finestre. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cheerio = require('cheerio');
const FilesCore = require('../public/js/mappai-files-core.js');
const RiordinoCore = require('../public/js/mappai-riordino-core.js');
const TC = require('../public/js/mappai-teach-core.js');
const VC = require('../public/js/mappai-vista-core.js');
const JS = f => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8');
const giro = () => new Promise(r => setImmediate(r));
function differita() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
async function calma() { for (let i = 0; i < 4; i++) await giro(); }

function app(o = {}) {
  const finestre = new Set(), osservatori = new Set(), local = new Map(), spie = { letture: [], schemi: [], aperture: 0 };
  const anteprima = differita(), setup = differita();
  let schema, chiudi, aperta = false, mutazione = false, root = '/prima/MappAI - file', organizzata = false, registro = null;
  function cambiaDom() {
    if (mutazione) return;
    mutazione = true;
    queueMicrotask(() => { mutazione = false; for (const obs of [...osservatori]) obs.cb([]); });
  }
  class Observer {
    constructor(cb) { this.cb = cb; }
    observe() { osservatori.add(this); }
    disconnect() { osservatori.delete(this); }
  }
  function finestra() {
    const campi = new Map(), eventi = new Map();
    let $;
    const el = {
      style: {}, className: '',
      addEventListener: (n, fn) => eventi.set(n, fn),
      remove() { if (finestre.delete(el)) cambiaDom(); },
      querySelector(sel) {
        if (!$ || !$(sel).length) return null;
        if (!campi.has(sel)) campi.set(sel, { checked: $(sel).attr('checked') !== undefined, disabled: false, textContent: '', onclick: null });
        return campi.get(sel);
      },
      velo() { eventi.get('click')({ target: el }); }
    };
    Object.defineProperty(el, 'innerHTML', { set: html => { $ = cheerio.load(html); } });
    Object.defineProperty(el, 'isConnected', { get: () => finestre.has(el) });
    return el;
  }
  const document = {
    readyState: 'complete', documentElement: { dataset: {} },
    createElement: finestra, addEventListener() {}, removeEventListener() {}, getElementById: () => null,
    querySelector: sel => sel === '.mappai-files-overlay' ? [...finestre][0] || null : null,
    body: { appendChild: el => { finestre.add(el); cambiaDom(); } }
  };
  const box = { querySelector: () => null };
  const window = {
    t: (_k, f) => f, showToast() {}, addEventListener() {},
    MappAIFilesCore: FilesCore, MappAIRiordinoCore: RiordinoCore, MappAITeachCore: TC, MappAIVistaCore: VC,
    MappAIErrori: { cassetto: () => ({ pct: 0, livello: 'ok' }) },
    MappAIModal: { aperti: 1, prossimoZ: () => 12101, alza() {},
      open(s) { schema = s; aperta = true; spie.aperture++; return new Promise(r => { chiudi = r; }); } },
    MappAIVelo: { monta(ov, chiudiVelo) { ov.escVelo = chiudiVelo; } },
    electronAPI: {
      filesRootGet: async () => { spie.letture.push(root); return { organized: organizzata, rootDir: root, documentsDir: '/documenti' }; },
      strutturaStato: async () => ({ ok: true, rootDir: root, registro, struttura: 2, interruttore: true }),
      filesRootChoose: async () => o.annullaScelta ? { canceled: true } : { filesRoot: '/dopo' },
      filesMigratePreview: () => anteprima.promise,
      filesSetup: async () => {
        const r = await setup.promise;
        if (r.success) {
          root = '/dopo/MappAI - file'; organizzata = true;
          registro = o.riordino ? { id: 'reale', giri: [{ inizio: '2026-11-09', fine: '2026-11-09', fatti: [{ da: ['Mappe', '4R', 'p'], a: ['Classi', '4R', 'p'], tipo: 'progetto' }], falliti: [], conflitti: [] }] } : null;
        }
        return r;
      }
    }
  };
  const ctx = vm.createContext({
    window, document, MutationObserver: Observer, queueMicrotask, Date,
    localStorage: { getItem: k => local.get(k) || null, setItem: (k, v) => local.set(k, String(v)), removeItem: k => local.delete(k) },
    StorageManager: { validVaultFolders: [] }, setTimeout() {},
    console: { log() {}, warn() {}, error() {} }
  });
  for (const f of ['mappai-teacher-profile.js', 'mappai-files-settings.js', 'mappai-cabina.js']) vm.runInContext(JS(f), ctx, { filename: f });
  const rid = s => { if (aperta) spie.schemi.push(s); return box; };
  const c = {
    spie, finestre, osservatori, anteprima, setup,
    schema: () => spie.schemi.at(-1) || schema,
    azione: (azione, valori = {}) => schema.suAzione({ azione, valori }, box, rid),
    async apri() { window.MappAICabina.apri('profilo'); schema.suApertura(box, rid); await calma(); },
    async scegli() {
      c.azione('cart-cambia', { nome: 'Ada Bozza', anno: '2026/2027' });
      await calma();
      const ov = [...finestre].at(-1);
      (ov.querySelector('.fx-choose') || ov.querySelector('.fx-change')).onclick();
      await calma();
    },
    async conferma() { anteprima.resolve({ success: true, total: 0, byType: [] }); await calma(); return [...finestre].at(-1); },
    async chiudi() { aperta = false; chiudi(); await calma(); }
  };
  return c;
}
const cartelle = c => c.schema().sezioni.find(s => s.id === 'pr-cartelle');
const ritorno = c => cartelle(c).azioni.some(a => a.id === 'cart-indietro');
function bozza(c) {
  assert.equal(c.schema().sezioni.find(s => s.id === 'chi').campi.find(f => f.id === 'nome').valore, 'Ada Bozza');
  assert.equal(c.schema().sporco(), true);
}

for (const riordino of [false, true]) {
  test('0144 A1: anteprima differita, setup e refresh nello stesso Profilo; riordino reale:' + riordino, async () => {
    const c = app({ riordino }); await c.apri(); await c.scegli();
    assert.equal(c.osservatori.size, 1, 'la lettura finale resta in attesa della conferma');
    assert.equal(c.spie.letture.length, 2, 'nessuna rilettura della Cabina durante l’anteprima');
    const ov = await c.conferma(); ov.querySelector('.fx-confirm').onclick();
    c.setup.resolve({ success: true, moved: 0 }); await calma();
    assert.equal(JSON.stringify(cartelle(c)).includes('/dopo/MappAI - file'), true, 'la Cabina rilegge il percorso finale');
    assert.equal(cartelle(c).dati.some(d => d.etichetta === 'Riorganizzazione'), riordino);
    assert.equal(ritorno(c), riordino);
    bozza(c);
    assert.equal(c.finestre.size, 0); assert.equal(c.osservatori.size, 0);
    assert.equal(c.spie.aperture, 1, 'il Profilo non viene riaperto per aggiornarlo');
  });
}

for (const come of ['annulla', 'chiudi', 'velo', 'esc']) {
  test('0144 A1: conferma chiusa con ' + come + ', nessuna migrazione e bozza conservata', async () => {
    const c = app(); await c.apri(); await c.scegli();
    const ov = await c.conferma();
    if (come === 'annulla') ov.querySelector('.fx-cancel').onclick();
    if (come === 'chiudi') ov.querySelector('.fx-close').onclick();
    if (come === 'velo') ov.velo();
    if (come === 'esc') c.azione('__esc');
    await calma();
    assert.equal(JSON.stringify(cartelle(c)).includes('/dopo/'), false);
    assert.equal(c.finestre.size, 0); assert.equal(c.osservatori.size, 0); bozza(c);
  });
}

test('0144 A1: scelta nativa annullata e poi chiusura della finestra iniziale', async () => {
  const c = app({ annullaScelta: true }); await c.apri(); await c.scegli();
  assert.equal(c.finestre.size, 1);
  [...c.finestre][0].querySelector('.fx-close').onclick(); await calma();
  assert.equal(c.osservatori.size, 0); bozza(c);
});

test('0144 A1: chiusura durante l’anteprima non riapre la conferma quando arriva la risposta', async () => {
  const c = app(); await c.apri(); await c.scegli();
  [...c.finestre][0].querySelector('.fx-close').onclick(); await calma();
  c.anteprima.resolve({ success: true, total: 0, byType: [] }); await calma();
  assert.equal(c.finestre.size, 0); assert.equal(c.osservatori.size, 0); bozza(c);
});

test('0144 A1: setup fallito lascia la conferma aperta e lo stato precedente', async () => {
  const c = app(); await c.apri(); await c.scegli();
  const ov = await c.conferma(); ov.querySelector('.fx-confirm').onclick();
  c.setup.resolve({ success: false, error: 'EACCES' }); await calma();
  assert.equal(c.finestre.size, 1); assert.equal(ov.querySelector('.fx-confirm').disabled, false);
  assert.equal(JSON.stringify(cartelle(c)).includes('/dopo/'), false);
  ov.querySelector('.fx-cancel').onclick(); await calma(); bozza(c);
});

test('0144 A1: Cabina chiusa mentre il setup è in corso, nessuna riapertura', async () => {
  const c = app(); await c.apri(); await c.scegli();
  const ov = await c.conferma(); ov.querySelector('.fx-confirm').onclick();
  await c.chiudi(); const prima = c.spie.schemi.length;
  c.setup.resolve({ success: true, moved: 0 }); await calma();
  assert.equal(c.spie.schemi.length, prima); assert.equal(c.spie.aperture, 1);
  assert.equal(c.finestre.size, 0); assert.equal(c.osservatori.size, 0);
});

for (const come of ['chiudi', 'velo', 'esc', 'esc-velo', 'annulla']) {
  test('0144 C3: chiusura con ' + come + ' bloccata durante il setup, poi refresh finale e bozza conservata', async () => {
    const c = app({ riordino: true }); await c.apri(); await c.scegli();
    const ov = await c.conferma(); ov.querySelector('.fx-confirm').onclick();
    if (come === 'chiudi') ov.querySelector('.fx-close').onclick();
    if (come === 'velo') ov.velo();
    if (come === 'esc') c.azione('__esc');
    if (come === 'esc-velo') ov.escVelo();
    if (come === 'annulla') ov.querySelector('.fx-cancel').onclick();
    await calma();
    assert.equal(c.finestre.size, 1, 'la conferma resta aperta mentre il main lavora');
    assert.equal(c.osservatori.size, 1, 'la Cabina continua ad attendere');
    assert.equal(c.spie.letture.length, 2, 'nessuna rilettura prematura');
    c.setup.resolve({ success: true, moved: 0 }); await calma();
    assert.equal(JSON.stringify(cartelle(c)).includes('/dopo/MappAI - file'), true);
    assert.equal(ritorno(c), true); bozza(c);
    assert.equal(c.finestre.size, 0); assert.equal(c.osservatori.size, 0);
  });
}

test('0144 A1: riaprire le impostazioni non accumula osservatori', async () => {
  const c = app(); await c.apri();
  for (let i = 0; i < 2; i++) {
    await c.scegli();
    const ov = await c.conferma(); ov.querySelector('.fx-confirm').onclick();
    c.setup.resolve({ success: true, moved: 0 }); await calma();
    assert.equal(c.osservatori.size, 0); assert.equal(c.finestre.size, 0); bozza(c);
  }
  assert.equal(c.spie.aperture, 1);
});
