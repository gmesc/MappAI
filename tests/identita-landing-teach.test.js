'use strict';
/*
 * identita-landing-teach.test.js — packet 0061, «creare non è aprire» (ADR 0013).
 *
 * INSEGNA vera (mappai-landing-teach.js in una vm) con i core veri (mappai-teach-core.js,
 * mappai-files-core.js) e un `getAllVaults` finto. Il DOM è cheerio: `dom()` è COPIATO da
 * tests/html-sicuro-landing-teach.test.js, che resta intatto. I gestori in linea si
 * ESEGUONO nel contesto della vm, come al clic, risalendo dal bottone alla riga come fa il
 * browser. `window.loadSavedProject` e `window.directLoadVault` registrano la chiamata.
 *
 *  · la riga di «Progetti esistenti» e il suo «Riprendi» (`projOpen`): una cartella che
 *    dichiara il suo id apre la SUA voce, o la cartella stessa; mai un'omonima (D4);
 *  · «Riordina cartelle» (`backfillVaults`): la cartella nuova porta l'id della voce, e una
 *    voce il cui id è già dichiarato da una cartella non se ne fa una seconda (D7).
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
  const cache = new WeakMap(), scritti = [];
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
      get innerHTML() { return $(n).html(); }, set innerHTML(v) { scritti.push(String(v)); $(n).html(String(v)); },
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
    readyState: 'complete',
    getElementById: id => wrap($('[id]').toArray().find(el => el.attribs.id === id)),
    createElement: tag => wrap($('<' + tag + '></' + tag + '>')[0]),
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}
  };
  return { $, document, scritti };
}

// Gli id del caso sono nella forma che l'app conia (`proj_` + 13 cifre).
const ID = n => 'proj_17890' + String(n).padStart(8, '0');
const nodi = titolo => ({ nodes: [{ id: 'root', label: titolo, desc: 'Testo.', level: 0, group: 0 },
  { id: 'a', label: 'Ramo', desc: 'Dettaglio.', level: 1, group: 1 }], links: [{ source: 'root', target: 'a', rel: 'include' }] });
const fotografia = titolo => JSON.stringify({ rootNodeLabel: titolo, extractionMode: 'mindmap', db: nodi(titolo) });
const voce = (id, vault, over) => Object.assign({ id: id, name: vault || 'Mappa', vault: vault, classDir: '4R', discDir: 'Storia',
  type: 'mindmap', date: 1 }, over);
function cartella(fullPath, over) {
  const segs = fullPath.split('/').filter(Boolean);
  return Object.assign({ folderName: segs[segs.length - 1], fullPath: fullPath, rootNodeLabel: segs[segs.length - 1],
    classDir: segs[1], discDir: segs[2], extractionMode: 'mindmap', lastUpdated: '2026-09-28T10:00:00.000Z' }, over);
}

function insegna(caso) {
  const d = dom(), storage = new Map(Object.entries(caso.cassetto || {})), sessione = new Map();
  const chiamate = { loadSavedProject: [], directLoadVault: [], saveVault: [], toast: [] };
  const g = {
    console: { log() {}, warn() {}, error: (...a) => console.error(...a) },
    document: d.document, setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
    sessionStorage: { getItem: k => (sessione.has(k) ? sessione.get(k) : null), setItem: (k, v) => sessione.set(k, String(v)), removeItem: k => sessione.delete(k) },
    t: (k, f) => f, safeCreateIcons() {}, showLoadingOverlay() {},
    showToast: m => { chiamate.toast.push(String(m)); },
    MappAIStudyDocs: { list: () => [], get: () => null },
    loadSavedProject: id => { chiamate.loadSavedProject.push(id); },
    directLoadVault: p => { chiamate.directLoadVault.push(p); },
    electronAPI: {
      getAllVaults: () => Promise.resolve(JSON.parse(JSON.stringify(caso.cartelle || []))),
      filesRootGet: () => Promise.resolve({ mapsBaseDir: '/M' }),
      saveVault: a => { chiamate.saveVault.push({ folderPath: a.folderPath, projectId: a.mapData ? a.mapData.projectId : undefined }); return Promise.resolve({ success: true }); },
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
  /* Il clic come nel browser: dal bottone si risale fino al documento, e ogni gestore in
     linea incontrato gira nel contesto della pagina, finché uno non ferma la propagazione. */
  const clic = (el) => {
    let fermo = false;
    const ev = { stopPropagation() { fermo = true; }, preventDefault() {} };
    for (let n = el; n && !fermo; n = n.parent) {
      const codice = n.attribs && n.attribs.onclick;
      if (codice) vm.runInContext('(function (event) {' + codice + '\n})', ctx).call(n, ev);
    }
  };
  return { ...d, g, chiamate, clic, storage };
}
const flush = () => new Promise(r => setImmediate(r));

// ADR 0040. Un nuovo allievo ha ripreso il nome precedente del primo.
function profiliAnnuali() {
  const a = { profiloId: '6635f346-1241-4e49-949f-111111111111', nickname: 'Alba' };
  const b = { profiloId: '6635f346-1241-4e49-949f-222222222222', nickname: 'Luna' };
  let attivo = a;
  const personale = (n, titolo, profiloId, destinatario = 'Luna') => cartella('/R/Progetti/2026-2027/' + titolo, {
    projectId: ID(n), classDir: null, discDir: null, studentDir: destinatario,
    progetto: { versione: 1, anno: '2026-2027', tipo: 'allievo', titolo, destinatario,
      classe: '', classDir: '', sede: '', materia: '', ...(profiloId && { profiloId }) }
  });
  const cartelle = [
    personale(1, 'Primo', a.profiloId), personale(2, 'Secondo', b.profiloId),
    personale(3, 'Orfano', '6635f346-1241-4e49-949f-333333333333'),
    personale(4, 'Ambiguo'), personale(5, 'Adottato', undefined, 'Univoco'),
    cartella('/M/4R/Storia/Condiviso', { projectId: ID(6) })
  ];
  const h = insegna({ cartelle });
  h.g.MappAIClasses = {
    getActive: () => null, list: () => [], activeDiscipline: () => '',
    setActive() {}, setActiveDiscipline() {}, setActiveStudent(p) { attivo = p; },
    activeStudentName: () => attivo?.nickname || '', activeStudentId: () => attivo?.profiloId || '',
    profiloProgetto: p => Object.hasOwn(p, 'profiloId') ? [a, b].find(x => x.profiloId === p.profiloId) || null
      : p.destinatario === 'Univoco' ? a : null
  };
  return { ...h, a, b, cartelle };
}

test('0040: ELABORA e INSEGNA rispettano il profilo anche dopo rinomina, riuso del nome e cambio di contesto', async () => {
  const { g, a, b } = profiliAnnuali();
  const titoli = async () => Array.from(await g.MappAITeach.mappeDelContesto(), m => m.nome);
  assert.deepEqual(await titoli(), ['Primo', 'Adottato', 'Condiviso']);
  assert.equal(await g.MappAITeach.mappeTotali(), 3);
  let schema, filtri;
  g.MappAIModal = { open(s) { schema = s; return new Promise(() => {}); } };
  g.MappAIConsoleBento = { specContesto(cb) { filtri = cb; return []; }, montaPercorso() {} };
  g.MappAITeach.setMode('teach', 'path:/R/Progetti/2026-2027/Secondo');
  const box = { querySelector: () => null, querySelectorAll: () => [] };
  schema.suApertura(box, s => { schema = s; return box; });
  await flush();
  const visibili = () => Array.from(schema.nav.filter(v => v.id?.startsWith('v:')), v => v.etichetta);
  assert.deepEqual(visibili(), ['Primo', 'Adottato', 'Condiviso']);
  assert.equal(schema.nav.some(v => v.attiva), false, 'il segnalibro di un altro allievo non si riapre');
  filtri.onAllievo(b);
  assert.deepEqual(visibili(), ['Secondo', 'Condiviso']);
  assert.deepEqual(await titoli(), visibili());
  assert.equal(await g.MappAITeach.mappeTotali(), 2);
  filtri.onGenerico();
  assert.deepEqual(visibili(), ['Condiviso']);
  filtri.onAllievo(a);
  assert.deepEqual(visibili(), ['Primo', 'Adottato', 'Condiviso']);
});

test('0040: il solo indice locale conserva l’identità, il contesto mostra il nome attuale', async () => {
  const { g, storage, a, b, cartelle } = profiliAnnuali();
  const righe = g.MappAITeachCore.indiceAnnuale(cartelle.slice(0, 5), [], g.MappAIFilesCore);
  assert.equal(righe[0].profiloId, a.profiloId);
  assert.equal(Object.hasOwn(righe[4], 'profiloId'), false);
  const aggiornate = g.MappAITeachCore.indiceAnnuale(cartelle.slice(0, 5), righe,
    g.MappAIFilesCore, g.MappAIClasses.profiloProgetto);
  assert.equal(aggiornate[0].studentDir, a.nickname);
  assert.equal(aggiornate[1].studentDir, b.nickname);
  assert.equal(aggiornate[2].profiloId, cartelle[2].progetto.profiloId);
  assert.equal(Object.hasOwn(aggiornate[3], 'profiloId'), false);
  assert.equal(aggiornate[4].profiloId, a.profiloId);
  assert.equal(aggiornate[4].studentDir, a.nickname);
  storage.set('tutor_ai_projects', JSON.stringify(righe));
  const contesto = g.MappAITeach.contestoDelleMappe(cartelle);
  assert.equal(contesto.byKey[ID(1)].allievo, a.nickname);
  assert.equal(contesto.byKey[ID(1)].profiloId, a.profiloId);
  assert.equal(contesto.byKey[ID(2)].allievo, b.nickname);
  g.electronAPI = null;
  assert.deepEqual(Array.from(await g.MappAITeach.mappeDelContesto(), m => m.nome), ['Primo', 'Adottato']);
  g.MappAIClasses.setActiveStudent(b);
  assert.deepEqual(Array.from(await g.MappAITeach.mappeDelContesto(), m => m.nome), ['Secondo']);
});

test('0040: scegliendo il secondo omonimo la console marca solo lui e CREA propone le materie della sua classe', () => {
  const { g, a, b, $ } = profiliAnnuali();
  Object.assign(a, { nickname: 'Luna', classId: '1A', grade: '1' });
  Object.assign(b, { classId: '2B', grade: '2' });
  const profili = [a, b], eventi = {};
  g.appState = { allProfiles: profili };
  Object.assign(g.MappAIClasses, {
    students: () => profili, profiloPerId: id => profili.find(p => p.profiloId === id),
    get: id => ({ id }), disciplineChoices: c => c.id === '2B' ? ['Storia'] : ['Scienze']
  });
  $('body').append('<select id="mp-chi"></select><select id="mp-disc"></select>');
  const chi = g.document.getElementById('mp-chi');
  Object.defineProperty(chi, 'value', { get: () => $('#mp-chi option[selected]').val() });
  g.document.documentElement = { classList: { contains: c => c === 'manifesto' } };
  g.document.addEventListener = (nome, fn) => { eventi[nome] = fn; };
  vm.runInContext(JS('mappai-console-bento.js'), g);
  vm.runInContext(JS('mappai-costruisci-manifesto.js'), g);
  const menu = () => g.MappAIConsoleBento.specContesto({ onAllievo: g.MappAIClasses.setActiveStudent },
    { sempre: true })[0].menu.colonne[2].voci;
  menu().find(v => v.et === 'Luna — 2').onPick();
  assert.deepEqual(Array.from(menu().filter(v => v.on), v => v.et), ['Luna — 2']);
  for (const ordine of [profili, profili.slice().reverse()]) {
    g.MappAIClasses.students = () => ordine;
    eventi['mappai-profili-cambiati']();
    assert.equal(chi.value, 's:' + b.profiloId);
    assert.equal($('#mp-disc option[selected]').text(), 'Storia');
  }
});

/* «Riprendi» sulla riga della mappa `titolo` in «Progetti esistenti», come al clic.
   Ogni caso ha una cartella sola: in tutta la sezione c'è un solo «Riprendi». */
async function riprendi(h, titolo) {
  h.g.MappAITeach.refresh();
  for (let i = 0; i < 8; i++) await flush();
  const $ = h.$;
  const bottoni = $('#teach-projects-body button[onclick]').toArray().filter(b => /projOpen\(/.test(b.attribs.onclick || ''));
  assert.equal(bottoni.length, 1, 'un «Riprendi», per l\'unica cartella del caso');
  assert.ok($(bottoni[0]).closest('tr').text().includes(titolo), 'sulla riga della cartella «' + titolo + '»');
  h.clic(bottoni[0]);
}

test('0061: L1. «Riordina cartelle» porta l\'id della voce', async () => {
  const P = ID(1);
  const h = insegna({ cassetto: { tutor_ai_projects: JSON.stringify([voce(P, null, { name: 'Orfana', classDir: null, discDir: null })]),
    [P]: fotografia('Orfana') }, cartelle: [] });
  await h.g.MappAITeach.backfillVaults();
  assert.equal(h.chiamate.saveVault.length, 1, 'una cartella per la voce orfana');
  assert.equal(h.chiamate.saveVault[0].projectId, P, 'e porta il suo id');
});

test('0061: L2. «Riordina cartelle» non fa una seconda cartella per una voce il cui id ha già una cartella', async () => {
  const X = ID(2);
  const orfana = voce(X, null, { name: 'F', classDir: null, discDir: null });
  const h = insegna({ cassetto: { tutor_ai_projects: JSON.stringify([orfana]), [X]: fotografia('F') },
    cartelle: [cartella('/M/4R/Storia/F', { projectId: X })] });
  await h.g.MappAITeach.backfillVaults();
  assert.equal(h.chiamate.saveVault.length, 0, 'nessuna scrittura per X');
  const dopo = JSON.parse(h.storage.get('tutor_ai_projects')).find(p => p.id === X);
  assert.equal(JSON.stringify(dopo), JSON.stringify(orfana), 'la voce X resta com\'era');
  assert.ok(h.chiamate.toast.includes('0 cartelle create.'), 'il conteggio non la conta: ' + h.chiamate.toast.join(' | '));
});

test('0061: L3. la riga di INSEGNA apre la voce della cartella, non l\'omonima più recente', async () => {
  const M = ID(3), N = ID(4);
  const h = insegna({ cassetto: { tutor_ai_projects: JSON.stringify([voce(M, 'X', { date: 99 }), voce(N, 'X', { date: 1 })]) },
    cartelle: [cartella('/M/4R/Storia/X', { projectId: N })] });
  await riprendi(h, 'X');
  assert.deepEqual(h.chiamate.loadSavedProject, [N]);
  assert.deepEqual(h.chiamate.directLoadVault, []);
});

test('0061: L3b. una cartella con id senza voce apre la cartella', async () => {
  const E = ID(5), N = ID(6);
  const h = insegna({ cassetto: { tutor_ai_projects: JSON.stringify([voce(E, 'X')]) },
    cartelle: [cartella('/M/4R/Storia/X', { projectId: N })] });
  await riprendi(h, 'X');
  assert.deepEqual(h.chiamate.directLoadVault, ['/M/4R/Storia/X']);
  assert.deepEqual(h.chiamate.loadSavedProject, [], 'nessuna voce omonima al posto della cartella');
});

test('0061: L3c. una cartella con id spostata in un\'altra materia apre la cartella', async () => {
  const N = ID(7);
  // la voce N dichiara ancora 4R/Storia; la cartella ora sta in 4R/Geografia
  const h = insegna({ cassetto: { tutor_ai_projects: JSON.stringify([voce(N, 'X')]) },
    cartelle: [cartella('/M/4R/Geografia/X', { projectId: N })] });
  await riprendi(h, 'X');
  assert.deepEqual(h.chiamate.directLoadVault, ['/M/4R/Geografia/X']);
  assert.deepEqual(h.chiamate.loadSavedProject, [], 'la fotografia punta al percorso vecchio: non si passa di lì');
});
