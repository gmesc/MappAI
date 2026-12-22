'use strict';
/*
 * attivita-del-progetto-0139.test.js — packet 0139, lotto 2: le attività live partono da un progetto.
 *
 *  · INSEGNA (mappai-landing-teach.js vero in una vm, banco dello 0136): «Al volo» compare solo con una
 *    mappa scelta e ha una voce sola, «Attività LIVE»; via «Stampabili» e «Mappa LIVE». La vista ha il
 *    bottone «Nuova attività» (carica la mappa, poi l'hub senza «Invia file») e la tabella «Attività già
 *    svolte» del progetto: per `projectId`, e per nome della mappa e classe le sessioni nate senza.
 *  · L'hub di MappAI Live: `senzaFile` toglie la card «Invia file».
 *  · La catena del `projectId`: chi avvia lo manda, main.js lo valida, i tre server lo scrivono nel
 *    session.json e non lo mandano ai telefoni, `sessionRecordFrom` lo porta nel registro.
 *
 * ⚠️ Un'asserzione fallita su un elemento del DOM finto fa girare Node all'infinito:
 * qui si asserisce SOLO su booleani, stringhe e numeri.
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const cheerio = require('cheerio');

const ROOT = path.join(__dirname, '..');
const JS = f => fs.readFileSync(path.join(ROOT, 'public', 'js', f), 'utf8');
const leggi = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── Il banco della console (lo stesso dello 0136) ──────────────────────────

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
const ALTRO = 'proj_1700000000000';
const DIR = '/M/4R/Scienze/Energia elettrica';
const cartella = () => ({ folderName: 'Energia elettrica', fullPath: DIR, rootNodeLabel: 'Energia elettrica', classDir: '4R',
  discDir: 'Scienze', extractionMode: 'mindmap', projectId: ID, lastUpdated: '2026-10-28T10:00:00.000Z' });

/* il registro come lo dà `study-sessions-list` (FilesCore.sessionRecordFrom + `dir`) */
const SESSIONI = [
  { activityType: 'quiz', activity: 'Quiz', map: 'Energia elettrica', className: '4R', projectId: ID, date: '2026-10-29T09:00:00.000Z',
    participants: 3, total: 5, dir: '/S/quiz', reports: [
      { which: 'questions', label: 'Report domande', file: '/S/quiz/report-domande.html' },
      { which: 'students', label: 'Report allievi', file: '/S/quiz/report-allievi.html' }] },
  { activityType: 'lavagna', activity: 'Lavagna', map: 'Energia elettrica', className: '4R', projectId: ID, date: '2026-10-29T10:00:00.000Z',
    participants: 2, total: 2, dir: '/S/lavagna', reports: [] },
  /* nata prima dello 0139: niente projectId, stessa mappa e stessa classe */
  { activityType: 'tutor', activity: 'Tutor', map: 'Energia elettrica', className: '4R', date: '2026-10-20T10:00:00.000Z',
    participants: 4, total: 0, dir: '/S/tutor', reports: [{ which: 'tutor', label: 'Report tutor', file: '/S/tutor/report-tutor.html' }] },
  /* stessa mappa, un'altra classe, senza projectId: non è di questo progetto */
  { activityType: 'quiz', activity: 'Quiz', map: 'Energia elettrica', className: '1A', date: '2026-10-21T10:00:00.000Z',
    participants: 1, total: 1, dir: '/S/altra-classe', reports: [] },
  /* un altro progetto con lo stesso nome */
  { activityType: 'quiz', activity: 'Quiz', map: 'Energia elettrica', className: '4R', projectId: ALTRO, date: '2026-10-22T10:00:00.000Z',
    participants: 1, total: 1, dir: '/S/altro-progetto', reports: [] }
];

function app() {
  const d = dom();
  const storage = new Map([['tutor_ai_projects', '[]']]), sessione = new Map([['mappai_contesto_azzerato', '1']]);
  const chiamate = { directLoadVault: [], openLiveHub: [], studyReportOpen: [], studySessionOpenFolder: [] };
  const schemi = [];
  let chiudi = null, ctxBriciola = null;
  const g = {
    console: { log() {}, warn() {}, error() {} },
    document: d.document, setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
    sessionStorage: { getItem: k => (sessione.has(k) ? sessione.get(k) : null), setItem: (k, v) => sessione.set(k, String(v)), removeItem: k => sessione.delete(k) },
    t: (k, f) => f, safeCreateIcons() {}, showLoadingOverlay() {}, showToast() {},
    MappAIStudyDocs: { list: () => [], get: () => null },
    appState: { activeVaultPath: null },
    StorageManager: { currentProjectId: null },
    directLoadVault: p => { chiamate.directLoadVault.push(p); g.appState.activeVaultPath = p; },
    openLiveHub: o => { chiamate.openLiveHub.push(o); },
    MappAIClasses: {
      getActive: () => null, list: () => [{ id: 'c4r', name: '4R' }], get: () => ({ id: 'c4r', name: '4R' }),
      activeDiscipline: () => '', disciplineChoices: () => ['Scienze'], activeStudentName: () => '',
      setActive() {}, setActiveStudent() {}, setActiveDiscipline() {}
    },
    MappAIConsoleBento: { specContesto: cb => { ctxBriciola = cb; return [{}, {}, {}]; }, montaPercorso() {} },
    MappAIModal: { open: s => { schemi.push(s); return new Promise(r => { chiudi = r; }); } },
    electronAPI: {
      getAllVaults: () => Promise.resolve([cartella()]),
      filesRootGet: () => Promise.resolve({ mapsBaseDir: '/M' }),
      vaultMaterialsList: () => Promise.resolve({ ok: true, files: [] }),
      studySessionsList: () => Promise.resolve({ success: true, rows: SESSIONI.map(x => JSON.parse(JSON.stringify(x))) }),
      studyReportOpen: f => { chiamate.studyReportOpen.push(f); return Promise.resolve({ success: true }); },
      studySessionOpenFolder: o => { chiamate.studySessionOpenFolder.push(o && o.dir); return Promise.resolve({ success: true }); }
    }
  };
  g.window = g;
  const ctx = vm.createContext(g);
  vm.runInContext(JS('mappai-html-sicuro.js'), ctx);
  vm.runInContext(JS('mappai-files-core.js'), ctx);
  vm.runInContext(JS('mappai-fine-anno-core.js'), ctx);
  vm.runInContext(JS('mappai-teach-core.js'), ctx);
  vm.runInContext(JS('mappai-landing-teach.js'), ctx);

  let ultimo = null;
  const box = {
    querySelector: s => (s === '[data-azione="__chiudi"]' ? { click: () => { if (chiudi) chiudi(null); } } : null),
    querySelectorAll: () => []
  };
  const ridisegna = s => { ultimo = s; return box; };
  const scorri = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  return {
    g, chiamate,
    apri: async () => { g.MappAITeach.setMode('teach'); const s = schemi[schemi.length - 1]; ultimo = s; s.suApertura(box, ridisegna); await scorri(); },
    nav: async id => { schemi[schemi.length - 1].suAzione({ azione: '__nav', voce: id }, box, ridisegna); await scorri(); },
    azione: async id => { schemi[schemi.length - 1].suAzione({ azione: id, valori: {} }, box, ridisegna); await scorri(); },
    chiudiCon: async r => { chiudi(r); await scorri(); },
    briciola: async (k, x) => { ctxBriciola[k](x); await scorri(); },
    ultimo: () => ultimo
  };
}
/* le voci della colonna: i gruppi per titolo, le voci per id */
const gruppi = s => (s.nav || []).filter(x => x.gruppo).map(x => x.gruppo);
const voci = s => (s.nav || []).filter(x => x.id).map(x => x.id);
/* ogni `id` di azione nello schema (sezioni, tabelle, celle) */
function idAzioni(s) {
  const out = [];
  (function giro(x) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x.azioni)) x.azioni.forEach(a => { if (a && typeof a.id === 'string') out.push(a.id); });
    Object.keys(x).forEach(k => giro(x[k]));
  })(s);
  return out;
}
const tabella = (s, id) => (s.tabelle || []).filter(t => t.id === id)[0] || null;

// ── INSEGNA ────────────────────────────────────────────────────────────────

test('INSEGNA senza una mappa scelta: niente «Al volo», niente «Attività LIVE», «Stampabili» né «Mappa LIVE»', async () => {
  const h = app();
  await h.apri();
  const s = h.ultimo();
  assert.equal(voci(s).includes('v:' + DIR), true, 'la mappa è nella colonna');
  assert.equal(gruppi(s).includes('Al volo'), false, '«Al volo» non c\'è');
  ['live', 'stampabili', 'lavagna'].forEach(v => assert.equal(voci(s).includes(v), false, 'non c\'è la voce ' + v));
});

test('INSEGNA con una mappa scelta: «Al volo» ha una voce sola, «Attività LIVE»', async () => {
  const h = app();
  await h.apri();
  await h.nav('v:' + DIR);
  const s = h.ultimo();
  assert.equal(gruppi(s).includes('Al volo'), true);
  const i = (s.nav || []).findIndex(x => x.gruppo === 'Al volo');
  const dopo = (s.nav || []).slice(i + 1).filter(x => x.id).map(x => x.id);
  assert.equal(dopo.join('|'), 'live', 'una voce sola sotto «Al volo»');
  /* passando alla vista la mappa resta ricordata: «Al volo» non sparisce */
  await h.nav('live');
  assert.equal(gruppi(h.ultimo()).includes('Al volo'), true, '«Al volo» resta con la vista aperta');
});

/* gate del 29/10 (Giacomo): «se schiaccio la materia il progetto che ho selezionato rimane selezionato» —
   la briciola azzerava la mappa scelta ma non quella di «Al volo» */
for (const [k, x] of [['onMateria', 'Scienze'], ['onClasse', { id: 'c4r', name: '4R' }], ['onGenerico', undefined]]) {
  test('la briciola (' + k + ') deseleziona il progetto e con lui «Al volo»', async () => {
    const h = app();
    await h.apri();
    await h.nav('v:' + DIR);
    await h.nav('live');
    await h.briciola(k, x);
    const s = h.ultimo();
    assert.equal(gruppi(s).includes('Al volo'), false, '«Al volo» sparisce');
    assert.equal(voci(s).includes('live'), false);
    assert.equal(idAzioni(s).includes('live-nuova'), false, 'la vista non resta aperta');
  });
}

test('«Attività LIVE»: un bottone «Nuova attività», niente «Chiedi e Rispondi» né «Mappa LIVE», il nome della mappa nel sottotitolo', async () => {
  const h = app();
  await h.apri();
  await h.nav('v:' + DIR);
  await h.nav('live');
  const s = h.ultimo();
  const ids = idAzioni(s);
  assert.equal(ids.includes('live-nuova'), true, 'il bottone «Nuova attività»');
  ['live-tutor', 'live-mappa', 'lav-start', 'lav-cred'].forEach(x => assert.equal(ids.includes(x), false, 'via ' + x));
  assert.equal(String(s.sottotitolo).includes('Energia elettrica'), true, 'il sottotitolo nomina la mappa: ' + s.sottotitolo);
  assert.equal(JSON.stringify(s).includes('partono dalla mappa'), false, 'via la frase lt_live_intro');
});

test('«Attività già svolte»: solo le sessioni del progetto, Mappa LIVE compresa, con classe e partecipanti', async () => {
  const h = app();
  await h.apri();
  await h.nav('v:' + DIR);
  await h.nav('live');
  const t = tabella(h.ultimo(), 'live-rep');
  assert.equal(!!t, true, 'la tabella c\'è');
  assert.equal(t.colonne.length, 5, 'Attività · Classe · Data · Partecipanti · azioni');
  assert.equal(t.righe.length, 3, 'quiz e Mappa LIVE col projectId, più il tutor di prima per nome e classe');
  const celle = t.righe.map(r => r.celle);
  assert.equal(celle.map(c => c[1]).join('|'), '4R|4R|4R', 'la colonna Classe legge className');
  assert.equal(celle.map(c => c[3]).join('|'), '3/5|2/2|4', 'Partecipanti = participants/total');
  assert.equal(JSON.stringify(t).includes('/S/altra-classe') || JSON.stringify(t).includes('/S/altro-progetto'), false);
});

test('passaggio di anno: con la classe omonima archiviata restano solo le sessioni con ID della copia', async () => {
  const h = app();
  h.g.MappAIClasses.data = { classes: [{ id: 'nuova', name: '4R', reusedProjectIds: [ID] }],
    archivedClasses: [{ id: 'prima', name: '4R', year: '2025/26', projectIds: [ALTRO] }] };
  await h.apri();
  await h.nav('v:' + DIR);
  await h.nav('live');
  const tab = tabella(h.ultimo(), 'live-rep');
  assert.equal(tab.righe.length, 2);
  assert.deepEqual(Array.from(tab.righe, r => r.celle[3]), ['3/5', '2/2']);
});

test('«Attività già svolte»: un bottone per report e la cartella, che aprono il file e la cartella giusti', async () => {
  const h = app();
  await h.apri();
  await h.nav('v:' + DIR);
  await h.nav('live');
  const t = tabella(h.ultimo(), 'live-rep');
  const azRiga0 = idAzioni(t.righe[0]);
  assert.equal(azRiga0.join('|'), 'rep:0:0|rep:0:1|repdir:0', 'due report e la cartella');
  await h.azione('rep:0:1');
  assert.equal(h.chiamate.studyReportOpen.join('|'), '/S/quiz/report-allievi.html');
  await h.azione('repdir:1');
  assert.equal(h.chiamate.studySessionOpenFolder.join('|'), '/S/lavagna', 'la riga 1 è la Mappa LIVE');
});

test('nessuna sessione del progetto: la riga «Nessuna attività svolta finora.»', async () => {
  const h = app();
  h.g.electronAPI.studySessionsList = () => Promise.resolve({ success: true, rows: [SESSIONI[3], SESSIONI[4]] });
  await h.apri();
  await h.nav('v:' + DIR);
  await h.nav('live');
  const s = h.ultimo();
  assert.equal(tabella(s, 'live-rep'), null);
  assert.equal(JSON.stringify(s).includes('Nessuna attività svolta finora.'), true);
});

test('«Nuova attività» carica la mappa scelta e apre l\'hub senza «Invia file»', async () => {
  const h = app();
  await h.apri();
  await h.nav('v:' + DIR);
  await h.nav('live');
  await h.chiudiCon({ azione: 'live-nuova' });
  assert.equal(h.chiamate.directLoadVault.join('|'), DIR, 'la mappa si carica');
  assert.equal(h.chiamate.openLiveHub.length, 1, 'l\'hub si apre');
  assert.equal(!!(h.chiamate.openLiveHub[0] && h.chiamate.openLiveHub[0].senzaFile), true, 'senza «Invia file»');
});

test('la riga dei comandi storica non ha più «Studio attivo» né «Lavagna»', () => {
  const s = leggi('public/js/mappai-landing-teach.js');
  ["azioni.push({ id: 'live', etichetta", "azioni.push({ id: 'collab', etichetta", "r.azione === 'live' || r.azione === 'collab'",
    'function _vistaLavagna', 'function _vistaStampabili', "id: 'stampabili'", "id: 'lavagna'"].forEach(k => {
    assert.equal(s.includes(k), false, 'resta ' + k);
  });
});

test('Mappa LIVE: via `MappAICollabTeacher.avvia` e `.sessioni`, che servivano solo alla vista tolta', () => {
  const s = leggi('public/js/mappai-collab-teacher.js');
  assert.equal(s.includes('CT.avvia = function'), false);
  assert.equal(s.includes('CT.sessioni = function'), false);
});

/* gate del 29/10: «Cosa › Elabora» cliccato stando già in ELABORA chiudeva la console e lasciava la pagina
   vecchia «Scegli una mappa da elaborare». Come INSEGNA per sé: già qui, niente. */
test('ELABORA: «Cosa › Elabora» stando in ELABORA non chiude la console', () => {
  const s = leggi('public/js/mappai-elabora-console.js');
  const i = s.indexOf('onCosa: function (m) {');
  assert.equal(i >= 0, true);
  const corpo = s.slice(i, s.indexOf('onGenerico:', i));
  const guardia = corpo.indexOf("if (m === 'elabora') return;");
  assert.equal(guardia >= 0, true, 'la guardia c\'è');
  assert.equal(guardia < corpo.indexOf('_conSalvataggio('), true, 'prima di salvare e chiudere');
});

/* gate del 29/10 (Giacomo): «al lancio dell'attività mostra sempre questo pannello e non mostrare mai il QR dentro la sidebar» */
test('Mappa LIVE avviata: si apre la finestra mobile, nessun QR nella colonna', () => {
  const s = leggi('public/js/mappai-collab-teacher.js');
  const i = s.indexOf('function showDashboard()');
  const corpo = s.slice(i, s.indexOf('\n    }\n', i));
  assert.equal(corpo.includes('openFloatingPanel()'), true, 'all\'avvio la finestra mobile');
  assert.equal(corpo.includes('mountSidebarPanel'), false, 'non più la colonna');
  assert.equal(s.includes('function mountSidebarPanel'), false, 'nessun montaggio nella colonna');
  const lim = s.slice(s.indexOf('CT.renderLimSidebarTab'), s.indexOf('// ── Host: pannello fluttuante'));
  assert.equal(lim.includes('renderCollabPanel('), false, '«Attività live» non monta il QR');
  assert.equal(lim.includes("if (CT.info) inCorso('board');"), true, 'la card «Mappa» segna la sessione in corso');
  const fp = s.slice(s.indexOf('function openFloatingPanel()'), s.indexOf('function toggleFloatingCollapse()'));
  assert.equal(fp.includes("t('cl_dock'"), false, 'la × non promette di riagganciare alla colonna');
  assert.equal(fp.includes("t('mm_chiudi', 'Chiudi')"), true);
});

/* gate del 29/10 (Giacomo): «se premo 'ferma server' o se premo 'x' chiedi una conferma» */
test('Mappa LIVE: «Ferma sessione» e la × della finestra chiedono conferma', () => {
  const s = leggi('public/js/mappai-collab-teacher.js');
  const w = s.slice(s.indexOf('function wirePanel(host)'), s.indexOf('function renderCollabPanel('));
  assert.equal(w.includes('stop.onclick = stopSession;'), false, 'non si ferma più al primo clic');
  assert.equal(w.includes('stop.onclick = confermaStop;'), true);
  const fp = s.slice(s.indexOf('function openFloatingPanel()'), s.indexOf('function toggleFloatingCollapse()'));
  assert.equal(fp.includes(".onclick = confermaChiudiFinestra;"), true, 'la × chiede prima di chiudere');
  const c = s.slice(s.indexOf('function confermaStop()'), s.indexOf('function wirePanel(host)'));
  ["t('cl_stop_t', 'Fermare la sessione?')", "t('cl_stop_d', 'I gruppi non potranno più contribuire. I contributi restano nella cartella della sessione.')",
    "t('cl_stop', 'Ferma sessione')", "t('lv_end_t', 'Chiudere il pannello?')",
    "t('cl_x_d', 'La sessione resta attiva: la riapri da «Attività live» › «Mappa».')", "t('lv_end', 'Chiudi pannello')"].forEach(k => {
    assert.equal(c.includes(k), true, 'manca ' + k);
  });
  assert.equal((c.match(/MM\.conferma\(/g) || []).length, 2, 'le due conferme del motore (MappAIModal)');
  const en = leggi('public/traduzioni/en_translations.js');
  ['cl_stop_t', 'cl_stop_d', 'cl_x_d'].forEach(k => assert.equal(new RegExp('\\n\\s*' + k + ': "').test(en), true, 'EN: ' + k));
});

// ── L'hub ──────────────────────────────────────────────────────────────────

test('hub di MappAI Live: `senzaFile` toglie la card «Invia file», le altre restano', () => {
  const s = leggi('public/js/mappai-live-teacher.js');
  assert.equal(/window\.openLiveHub = async function \(opts\)/.test(s), true, 'openLiveHub riceve le opzioni');
  const i = s.indexOf('function openHubMenu(opts)');
  assert.equal(i >= 0, true, 'openHubMenu riceve le opzioni');
  const corpo = s.slice(i, s.indexOf('\n  }\n', i));
  assert.equal(/senzaFile \? '' : card\('qr-code'[^\n]*'materials'\)/.test(corpo), true, 'la card «Invia file» dipende da senzaFile');
  ["'quiz')", "'board')", "'tutor')"].forEach(k => assert.equal(corpo.includes(k), true, 'resta ' + k));
  assert.equal(/openHubMenu\(opts\)/.test(s.slice(s.indexOf('window.openLiveHub'), i)), true, 'l\'entrata passa le opzioni');
});

// ── La catena del projectId ────────────────────────────────────────────────

const FC = require(path.join(ROOT, 'public', 'js', 'mappai-files-core.js'));

test('sessionRecordFrom porta il projectId nel registro; senza, stringa vuota', () => {
  const r = FC.sessionRecordFrom({ folder: 'x', activityType: 'quiz', session: { session: { name: 'Energia', className: '4R', projectId: ID } } });
  assert.equal(r.projectId, ID);
  const r2 = FC.sessionRecordFrom({ folder: 'x', activityType: 'quiz', session: { session: { name: 'Energia' } } });
  assert.equal(r2.projectId, '');
  const r3 = FC.sessionRecordFrom({ folder: 'x', activityType: 'quiz', session: { session: { name: 'Energia', projectId: '../evil' } } });
  assert.equal(r3.projectId, '', 'un valore che non è un id di progetto vale come assente');
});

/* il corpo di un gestore di main.js, fino al gestore dopo */
function gestore(src, nome) {
  const i = src.indexOf("ipcMain.handle('" + nome + "'");
  return src.slice(i, src.indexOf('ipcMain.handle(', i + 10));
}
test('main.js: i tre avvii validano il projectId e lo mettono nella sessione', () => {
  const src = leggi('main.js');
  ['collab-start-session', 'live-start-session', 'tutor-start-session'].forEach(n => {
    const c = gestore(src, n);
    assert.equal(/projectId: *FilesCore\.idProgettoValido\([^)]*projectId\) \? [^:]*projectId *: *''/.test(c), true, n + ': projectId validato');
  });
});

test('chi avvia manda il progetto aperto: launch (quiz, Timeline, Domande), Mappa LIVE, Chiedi e Rispondi', () => {
  const live = leggi('public/js/mappai-live-teacher.js');
  const iL = live.indexOf('function launch(');
  assert.equal(/payload\.projectId = /.test(live.slice(iL, live.indexOf('liveStartSession(payload)', iL))), true, 'launch');
  const col = leggi('public/js/mappai-collab-teacher.js');
  const iC = col.indexOf('async function doStart(payload)');
  assert.equal(/payload\.projectId = /.test(col.slice(iC, col.indexOf('collabStartSession(payload)', iC))), true, 'doStart');
  const tut = leggi('public/js/mappai-tutor-teacher.js');
  const iT = tut.indexOf('tutorStartSession({');
  assert.equal(/projectId: /.test(tut.slice(iT, tut.indexOf('});', iT))), true, 'Chiedi e Rispondi');
  [live, col, tut].forEach(s => assert.equal(s.includes("typeof StorageManager !== 'undefined'"), true, 'StorageManager per nome lessicale'));
});

const { createLiveServer } = require(path.join(ROOT, 'live-server.js'));
const { createCollabServer } = require(path.join(ROOT, 'collab-server.js'));
const { createTutorServer } = require(path.join(ROOT, 'tutor-server.js'));
const _tmp = [];
const tmpDir = p => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); _tmp.push(d); return d; };
after(() => { _tmp.forEach(d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} }); });
const ROSTER = [{ emojiKey: 'volpe', emoji: '🦊', num: '00', name: '' }];
const DOMANDE = [{ type: 'mc', question: 'Che cos\'è la clorofilla?', options: ['Un pigmento', 'Un sale'], answer: 0 }];

const SERVER = {
  quiz: (dir, pid) => createLiveServer({ repoRoot: ROOT, dir, roster: ROSTER, questions: DOMANDE,
    session: { name: 'Energia elettrica', activity: 'Quiz', className: '4R', projectId: pid } }),
  'Mappa LIVE': (dir, pid) => createCollabServer({ repoRoot: ROOT, dir,
    session: { name: 'Energia elettrica', rootLabel: 'Energia', className: '4R', projectId: pid } }),
  'Chiedi e Rispondi': (dir, pid) => createTutorServer({ repoRoot: ROOT, dir, roster: ROSTER,
    session: { name: 'Energia elettrica', className: '4R', topic: { kind: 'map', id: '', label: '' }, mode: 'socratic', cap: 3,
      provider: 'google', model: 'gemini-test', maxTokens: 400, projectId: pid },
    secrets: { apiKey: 'K', systemInstruction: 'S' }, callModel: async () => ({ text: '' }) })
};
for (const nome of Object.keys(SERVER)) {
  test(nome + ': il projectId sta nel session.json e non arriva ai telefoni', async () => {
    const dir = tmpDir('pid-0139-');
    const srv = SERVER[nome](dir, ID);
    const port = await srv.listen(0, '127.0.0.1');
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
      assert.equal((j.session || j).projectId, ID, 'scritto sul disco');
      const tok = srv.state().session.token;
      for (const p of ['/api/session?s=' + tok, '/?s=' + tok]) {
        const testo = await fetch('http://127.0.0.1:' + port + p).then(r => r.text());
        assert.equal(testo.includes(ID), false, p + ' non porta il projectId');
      }
    } finally { await srv.stop(); }
    /* la ripresa tiene quello scritto sul disco, anche se l'avvio ne porta un altro */
    const ripreso = SERVER[nome](dir, ALTRO);
    await ripreso.listen(0, '127.0.0.1');
    await ripreso.stop();
    const j2 = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
    assert.equal((j2.session || j2).projectId, ID, 'ripresa: resta quello del disco');
  });
}

test('i server nominano il projectId solo nella sessione (e nel salvataggio del tutor)', () => {
  const righe = f => leggi(f).split('\n').filter(r => r.includes('projectId')).length;
  assert.equal(righe('live-server.js'), 1);
  assert.equal(righe('collab-server.js'), 1);
  assert.equal(righe('tutor-server.js'), 2);
});
