'use strict';
/*
 * progetto-resta-scelto-0136.test.js — packet 0136: il progetto resta scelto passando fra
 * ELABORA e INSEGNA, e tornando dalla mappa con HOME.
 *
 * INSEGNA vera (mappai-landing-teach.js in una vm) coi core veri, un `getAllVaults` finto e
 * un `MappAIModal` finto che tiene lo schema della console: `suApertura`, `suAzione` e la
 * chiusura si guidano come nell'app. La riga scelta si legge dallo schema ridisegnato (la
 * voce di navigazione con `attiva`). Il DOM è cheerio, come in identita-landing-teach.
 *
 *  · HOME: si sceglie una mappa MAI aperta (riga `v:…`), «Mappa» la carica e il caricamento
 *    crea la voce di progetto; dopo il `location.reload()` la stessa riga si chiama `p:…`.
 *    La console riaperta dal segnalibro deve tenere quella mappa.
 *  · ELABORA → INSEGNA: `setMode('teach')` chiamato dalla briciola di ELABORA, con la mappa
 *    caricata, apre INSEGNA su quella mappa.
 *  · INSEGNA → ELABORA: la briciola di INSEGNA, con una mappa scelta, la carica PRIMA di
 *    portare la landing su ELABORA.
 *
 * ⚠️ Un'asserzione fallita su un elemento del DOM finto fa girare Node all'infinito:
 * qui si asserisce SOLO su booleani, stringhe e numeri.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cheerio = require('cheerio');

const JS = f => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8');

function dom() {
  const $ = cheerio.load('<html><head></head><body><div id="teach-content"></div></body></html>');
  const cache = new WeakMap();
  function wrap(n) {
    if (!n) return null;
    if (cache.has(n)) return cache.get(n);
    const e = {
      node: n, style: {},
      classList: {
        add: (...c) => { $(n).addClass(c.join(' ')); },
        remove: (...c) => { c.forEach(x => $(n).removeClass(x)); },
        toggle: (c, force) => {
          const on = force === undefined ? !$(n).hasClass(c) : !!force;
          if (on) $(n).addClass(c); else $(n).removeClass(c);
          return on;
        },
        contains: c => $(n).hasClass(c)
      },
      get innerHTML() { return $(n).html(); }, set innerHTML(v) { $(n).html(String(v)); },
      set textContent(v) { $(n).text(String(v)); },
      getAttribute: k => { const v = $(n).attr(k); return v === undefined ? null : v; },
      querySelector: s => wrap($(n).find(s)[0]),
      appendChild: c => { $(n).append(c.node); return c; },
      addEventListener() {}, remove: () => { $(n).remove(); }
    };
    cache.set(n, e);
    return e;
  }
  const document = {
    readyState: 'complete', documentElement: { dataset: {} },
    getElementById: id => wrap($('[id]').toArray().find(el => el.attribs.id === id)),
    createElement: tag => wrap($('<' + tag + '></' + tag + '>')[0]),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {}
  };
  return { $, document };
}

const ID = 'proj_1793192846821';
const DIR = '/M/4R/Scienze/Energia elettrica';
const cartella = () => ({ folderName: 'Energia elettrica', fullPath: DIR, rootNodeLabel: 'Energia elettrica', classDir: '4R',
  discDir: 'Scienze', extractionMode: 'mindmap', projectId: ID, lastUpdated: '2026-10-28T10:00:00.000Z' });
/* la voce che il caricamento della cartella crea in `tutor_ai_projects` (misurata il 28/10) */
const voceCreata = () => ({ id: ID, name: 'Energia elettrica', vault: 'Energia elettrica', cls: '4R', classDir: '4R',
  disc: 'Scienze', discDir: 'Scienze', type: 'mindmap', date: 2 });

/* `cassetto` = localStorage, `sessione` = sessionStorage: sopravvivono al «reload» se si
   passano alla vm successiva, come nell'app. */
function app(o) {
  const d = dom();
  const storage = o.cassetto || new Map(), sessione = o.sessione || new Map();
  const chiamate = { directLoadVault: [], loadSavedProject: [] };
  const schemi = [];
  let chiudi = null, ctxBriciola = null;
  const g = {
    console: { log() {}, warn() {}, error() {} },
    document: d.document, setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
    sessionStorage: { getItem: k => (sessione.has(k) ? sessione.get(k) : null), setItem: (k, v) => sessione.set(k, String(v)), removeItem: k => sessione.delete(k) },
    t: (k, f) => f, safeCreateIcons() {}, showLoadingOverlay() {}, showToast() {},
    MappAIStudyDocs: { list: () => [], get: () => null },
    appState: { activeVaultPath: o.caricata || null },
    StorageManager: { currentProjectId: null },
    /* il caricamento vero: la mappa diventa quella caricata e la voce di progetto nasce */
    directLoadVault: p => {
      chiamate.directLoadVault.push(p);
      g.appState.activeVaultPath = p;
      const voci = JSON.parse(storage.get('tutor_ai_projects') || '[]');
      if (!voci.some(v => v.id === ID)) { voci.unshift(voceCreata()); storage.set('tutor_ai_projects', JSON.stringify(voci)); }
    },
    loadSavedProject: id => { chiamate.loadSavedProject.push(id); g.StorageManager.currentProjectId = id; g.appState.activeVaultPath = DIR; },
    MappAIClasses: {
      getActive: () => null, list: () => [{ id: 'c4r', name: '4R' }], get: () => ({ id: 'c4r', name: '4R' }),
      activeDiscipline: () => '', disciplineChoices: () => ['Scienze'], activeStudentName: () => '',
      setActive() {}, setActiveStudent() {}, setActiveDiscipline() {}
    },
    MappAIConsoleBento: {
      specContesto: cb => { ctxBriciola = cb; return [{}, {}, {}]; },
      montaPercorso() {}
    },
    MappAIModal: {
      open: s => { schemi.push(s); return new Promise(r => { chiudi = r; }); }
    },
    electronAPI: {
      getAllVaults: () => Promise.resolve([cartella()]),
      filesRootGet: () => Promise.resolve({ mapsBaseDir: '/M' }),
      vaultMaterialsList: () => Promise.resolve({ ok: true, files: [] }),
      studySessionsList: () => Promise.resolve({ success: true, rows: [] })
    }
  };
  g.window = g;
  const ctx = vm.createContext(g);
  vm.runInContext(JS('mappai-html-sicuro.js'), ctx);
  vm.runInContext(JS('mappai-files-core.js'), ctx);
  vm.runInContext(JS('mappai-teach-core.js'), ctx);
  vm.runInContext(JS('mappai-landing-teach.js'), ctx);

  let ultimo = null;
  /* il box della console: la × chiude come nel motore (`chiudi(null)`) */
  const box = {
    querySelector: s => (s === '[data-azione="__chiudi"]' ? { click: () => { if (chiudi) chiudi(null); } } : null),
    querySelectorAll: () => []
  };
  const ridisegna = s => { ultimo = s; return box; };
  return {
    g, storage, sessione, chiamate, schemi,
    briciola: () => ctxBriciola,
    /* il motore monta la console: `suApertura`, poi la scansione del disco */
    apri: async () => { const s = schemi[schemi.length - 1]; ultimo = s; s.suApertura(box, ridisegna); await scorri(); },
    clicRiga: async id => { schemi[schemi.length - 1].suAzione({ azione: '__nav', voce: id }, box, ridisegna); await scorri(); },
    chiudiCon: async r => { chiudi(r); await scorri(); },
    rigaAttiva: () => attiva(ultimo), ultimo: () => ultimo
  };
}
const scorri = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
/* la voce di navigazione accesa nello schema (una riga di mappa: `p:…` o `v:…`) */
function attiva(s) {
  let trovata = '';
  (function giro(x) {
    if (!x || typeof x !== 'object' || trovata) return;
    if (x.attiva === true && typeof x.id === 'string' && /^[pv]:/.test(x.id)) { trovata = x.id; return; }
    Object.keys(x).forEach(k => giro(x[k]));
  })(s);
  return trovata;
}

test('0136 HOME: da una mappa MAI aperta, il ritorno riapre INSEGNA sulla stessa mappa', async () => {
  const cassetto = new Map([['tutor_ai_projects', '[]']]), sessione = new Map([['mappai_contesto_azzerato', '1']]);
  const prima = app({ cassetto, sessione });
  prima.g.MappAITeach.setMode('teach');
  await prima.apri();
  await prima.clicRiga('v:' + DIR);
  assert.equal(prima.rigaAttiva(), 'v:' + DIR, 'la mappa senza voce è la riga v:…');
  await prima.chiudiCon({ azione: 'apri' });                  // «Mappa»
  assert.equal(prima.chiamate.directLoadVault.join('|'), DIR, 'la mappa si carica dalla cartella');
  assert.equal(sessione.has('mappai_teach_console_back'), true, 'il segnalibro è scritto');

  // HOME = location.reload(): una vm nuova con lo stesso storage
  const dopo = app({ cassetto, sessione });
  assert.equal(dopo.schemi.length, 1, 'al ritorno si riapre la console INSEGNA');
  await dopo.apri();
  assert.equal(dopo.rigaAttiva(), 'p:' + ID, 'sulla stessa mappa, che ora ha la sua voce');
});

test('0136 ELABORA → INSEGNA: la briciola porta con sé la mappa caricata', async () => {
  const cassetto = new Map([['tutor_ai_projects', '[]']]);
  const h = app({ cassetto, sessione: new Map([['mappai_contesto_azzerato', '1']]), caricata: DIR });
  h.g.MappAITeach.setMode('elabora');                          // si è in ELABORA (l'avvio azzera la modalità)
  h.g.MappAITeach.setMode('teach');                            // la strada di `onCosa` di ELABORA
  await h.apri();
  assert.equal(h.rigaAttiva(), 'v:' + DIR, 'INSEGNA apre il progetto che ELABORA aveva');
});

test('0136 INSEGNA → ELABORA: la briciola carica la mappa scelta prima di cambiare sezione', async () => {
  const cassetto = new Map([['tutor_ai_projects', '[]']]);
  const h = app({ cassetto, sessione: new Map([['mappai_contesto_azzerato', '1']]) });
  h.g.MappAITeach.setMode('teach');
  await h.apri();
  await h.clicRiga('v:' + DIR);
  h.briciola().onCosa('elabora');
  await scorri();
  assert.equal(h.chiamate.directLoadVault.join('|'), DIR, 'la mappa scelta in INSEGNA è caricata');
  assert.equal(h.g.appState.activeVaultPath, DIR);
  assert.equal(cassetto.get('mappai_landing_mode'), 'elabora', 'e la landing è su ELABORA');
});

test('0136 INSEGNA → ELABORA senza una mappa scelta: come prima, si cambia sezione e basta', async () => {
  const cassetto = new Map([['tutor_ai_projects', '[]']]);
  const h = app({ cassetto, sessione: new Map([['mappai_contesto_azzerato', '1']]) });
  h.g.MappAITeach.setMode('teach');
  await h.apri();
  h.briciola().onCosa('elabora');
  await scorri();
  assert.equal(h.chiamate.directLoadVault.length, 0, 'niente da caricare');
  assert.equal(cassetto.get('mappai_landing_mode'), 'elabora');
});
