'use strict';
/* ADR 0039. Il setup e i riavvii ignorano i vault precedenti, anche se
   nelle impostazioni rimane una vecchia richiesta di migrazione. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const crypto = require('node:crypto');
const yaml = require('js-yaml');

const FilesCore = require('../public/js/mappai-files-core.js');
const NomeCartellaCore = require('../public/js/mappai-nome-cartella-core.js');
const RiordinoCore = require('../public/js/mappai-riordino-core.js');
const ReviewStore = require('../public/js/mappai-review-store.js');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const CABINA = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'mappai-cabina.js'), 'utf8');

function ritaglia(src, da, a) {
  const i = src.indexOf(da); assert.ok(i >= 0, da);
  const j = src.indexOf(a, i); assert.ok(j > i, a);
  return src.slice(i, j);
}
const pezzo = (da, a) => ritaglia(SRC, da, a);

/* main.js in una vm: impostazioni in memoria, documenti nella casa. */
function mainIn(casa, impostazioni) {
  const handlers = {};
  let avvio;
  const ctx = vm.createContext({
    fs, path, yaml, FilesCore, NomeCartellaCore, RiordinoCore, ReviewStore, Buffer, Date, JSON, Set, Object, Array, String, crypto, process,
    console: { log() {}, warn() {}, error() {} },
    ipcMain: { handle: (n, fn) => { handlers[n] = fn; } },
    shell: { openPath: async () => '' },
    app: { getVersion: () => 'test', getPath: () => casa, on() {}, whenReady: () => ({ then: fn => { avvio = fn; } }) },
    impostaPermessi() {}, bootPrimaryWindow() {},
    __dirname: path.join(__dirname, '..'),
    dentroRadici: dir => path.resolve(dir) === path.join(casa, FilesCore.ROOT_FOLDER),
    _imp: impostazioni
  });
  vm.runInContext(`
    function readSettings() { return Object.assign({}, _imp); }
    function writeSettings(p) { Object.assign(_imp, p || {}); return readSettings(); }
    function documentsDir() { return ${JSON.stringify(casa)}; }
    function filesOrganized() { const s = readSettings(); return s.filesOrganized === true && !!s.filesRoot; }
    function mappaiRootDir() { return path.join(readSettings().filesRoot || documentsDir(), FilesCore.ROOT_FOLDER); }
    function subDir(kind) { return path.join(mappaiRootDir(), FilesCore.SUB[kind]); }
  ` + pezzo('function cartellaReale(', '\n// Cartella di UNA sessione di studio')
    + pezzo('function copyRecursiveSync(', '// In dev mode')
    + pezzo('function completaSpostamento(', 'function spostaAnnuale(')
    + pezzo('function errorsBaseDir()', '/* ── ⌘Q salva prima')
    + pezzo('function classiFile()', 'function slugLive(')
    + pezzo('function scriviAtomico(', "\n/* Un file dell'utente")
    + pezzo("ipcMain.handle('live-classes-load',", '// class-doc-save (2/8):')
    + pezzo("ipcMain.handle('class-doc-save',", '// class-doc-open:')
    + pezzo("ipcMain.handle('get-all-vaults'", "ipcMain.handle('pick-folder'")
    + pezzo("ipcMain.handle('files-migrate-preview'", '// Apre la cartella madre')
    + pezzo('function studyRootsForListing()', '// Apre un file di report nel browser')
    + pezzo('app.whenReady().then(() => {', "app.on('window-all-closed',")
    + '\nthis.api = { mapsBaseDir, activityBaseDir, usageBaseDir: typeof usageBaseDir === "function" ? usageBaseDir : null, strutturaV2, apriSessione, chiudiSessione, errorAppend, errorsBaseDir };', ctx);
  return Object.assign({ handlers, avvia: () => avvio() }, ctx.api);
}

/* 0143: dal vero stato IPC alla vera sezione della Cabina, senza ridisegnare il DOM. */
function sezioneCartelle(stato) {
  const ctx = vm.createContext({
    window: { MappAIFilesCore: FilesCore, MappAIRiordinoCore: RiordinoCore },
    localStorage: { getItem: () => null },
    t: (_chiave, fallback) => fallback,
    _st: { cart: { stato: 'pronto', organizzata: true, root: stato.rootDir, riordino: stato } }
  });
  vm.runInContext(ritaglia(CABINA, 'function _sottocartelle()', 'function _azionePota()')
    + ritaglia(CABINA, 'function _snelloAcceso()', '/* 0076:')
    + ritaglia(CABINA, 'function _anteprimaCassetto()', '/* ── SVILUPPO')
    + '\nthis.sezione = _sezCartelle();', ctx);
  return ctx.sezione;
}

function casaNuova(t, imp = {}) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-0143-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  return { casa, R: path.join(casa, FilesCore.ROOT_FOLDER), imp };
}

function senzaFalsoRiordino(stato) {
  const sez = sezioneCartelle(stato);
  assert.deepEqual({
    rigaRiordino: sez.dati.some(x => x.etichetta === 'Riorganizzazione'),
    comandoRitorno: sez.azioni.some(x => x.id === 'cart-indietro')
  }, { rigaRiordino: false, comandoRitorno: false });
  assert.equal(stato.registro, null);
}

const PID = 'proj_1790000000001';
function scrivi(file, testo) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, testo); }
function vault(dir, titolo, extra) { scrivi(path.join(dir, 'index.yaml'), (extra || '') + 'extractionMode: mindmap\nrootNodeLabel: ' + titolo + '\n'); scrivi(path.join(dir, 'Nodi', 'n1.md'), '# ' + titolo + '\n'); }

/* Il «MappAI - file» di Giacomo, ridotto. */
function casaDiGiacomo(t) {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-0104-'));
  t.after(() => fs.rmSync(casa, { recursive: true, force: true }));
  const R = path.join(casa, 'MappAI - file');
  const el = path.join(R, 'Mappe', '4R', 'Scienze', 'Elettricità');
  vault(el, 'Elettricità', 'projectId: ' + PID + '\n');
  scrivi(path.join(el, 'pipeline.json'), JSON.stringify({ vaultPath: el, review: null, modelliGiro: { chiamate: [{ vaultPath: el }] }, _storageVersion: 3 }, null, 2));
  vault(path.join(R, 'Mappe', '4R', 'Il Nazismo'), 'Il Nazismo', 'materia: Storia\n');
  vault(path.join(R, 'Mappe', 'Generico', 'Il Sale'), 'Il Sale', 'materia: "Scienze"\n');
  vault(path.join(R, 'Mappe', 'Svizzera'), 'Svizzera');
  fs.mkdirSync(path.join(R, 'Mappe', '1A', 'Italiano'), { recursive: true });   // vuota
  scrivi(path.join(R, 'Mappe', 'mm_1a_guerra_mondiale.json'), '{"rootNodeLabel":"1a guerra"}');
  scrivi(path.join(R, 'Mappe', 'Chat', 'chat.md'), 'chat');
  scrivi(path.join(R, 'Mappe', 'altro.txt'), 'sconosciuto');
  scrivi(path.join(R, 'Classi', 'classi.json'), '[{"name":"4R"}]');
  scrivi(path.join(R, 'Classi', '4R', 'credenziali-4R.pdf'), '%PDF-4R');
  scrivi(path.join(R, 'Classi', '1A', 'credenziali-1A.pdf'), '%PDF-1A');
  vault(path.join(R, 'Allievi', 'Marco', 'Mappe', 'Frazioni'), 'Frazioni', 'projectId: proj_1790000000002\nmateria: Matematica\n');
  scrivi(path.join(R, 'Allievi', 'Marco', 'credenziali-Marco.pdf'), '%PDF-Marco');
  fs.mkdirSync(path.join(R, 'Allievi', 'Anna', 'Mappe'), { recursive: true });   // allieva senza progetti
  scrivi(path.join(R, 'Attività di studio', 'materiali-mappa-15-10-2026', 'vault.json'), JSON.stringify({ nome: 'Elettricità', dir: el, classe: '4R' }, null, 2));
  scrivi(path.join(R, 'Attività di studio', '4R', '2026-08-18 · Quiz · Elettricità · 00', 'session.json'), '{}');
  scrivi(path.join(R, 'Diagnostica', 'errori.jsonl'), '{}\n');
  scrivi(path.join(R, 'Registro consumi AI', 'consumi-ai.jsonl'), '{}\n');
  scrivi(path.join(R, 'Archivio', 'Mappe fino al 28-09-2026', 'LEGGIMI.md'), 'archivio');
  scrivi(path.join(R, 'Analisi', 'Rapporti', 'r.md'), 'rapporto');
  scrivi(path.join(R, 'ESEMPI', 'e.txt'), 'esempio');
  scrivi(path.join(R, 'APERTUS prova.log'), 'log');
  fs.mkdirSync(path.join(R, 'Giardini'));
  return { casa, R, el, imp: { filesOrganized: true, filesRoot: casa } };
}
const c = (R, ...seg) => path.join(R, ...seg);
const J = x => JSON.parse(JSON.stringify(x));   // gli oggetti nati nella vm hanno un altro prototipo
const c_ = (R, ...seg) => fs.existsSync(c(R, ...seg));

for (const crash of [false, true]) for (const eventi of [false, true]) {
  test('0144 A4: primo avvio e setup senza orfani; crash:' + crash + ', eventi preesistenti:' + eventi, async t => {
    const h = casaNuova(t), m = mainIn(h.casa, h.imp);
    const vecchiaDiag = c(h.casa, 'MappAI - Diagnostica');
    if (eventi) scrivi(c(vecchiaDiag, 'mio.log'), 'diagnostica da conservare');
    m.avvia();
    assert.equal(c_(h.casa, 'MappAI - Vault'), false, 'un vault vuoto non nasce prima dell’uso');
    assert.equal(c_(vecchiaDiag, 'sessione-aperta.json'), true, 'la sessione è attiva prima del setup');
    const r = await m.handlers['files-setup']({}, { filesRoot: h.casa, migrate: false });
    assert.equal(r.success, true, r.error);
    assert.equal(c_(vecchiaDiag, 'sessione-aperta.json'), false, 'nessun segnaposto orfano al cambio della base');
    assert.equal(fs.existsSync(vecchiaDiag), eventi, 'restano solo i dati diagnostici veri');
    if (eventi) assert.equal(fs.readFileSync(c(vecchiaDiag, 'mio.log'), 'utf8'), 'diagnostica da conservare');
    const nuovaDiag = c(h.R, FilesCore.SUB.system, FilesCore.DIAGNOSTICA);
    assert.equal(c_(nuovaDiag, 'sessione-aperta.json'), true);
    if (!crash) m.chiudiSessione();
    const boot = mainIn(h.casa, h.imp);
    boot.avvia();
    const log = c(nuovaDiag, 'errori.jsonl');
    const righe = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];
    assert.equal(righe.filter(x => x.dove === 'chiusura-improvvisa').length, crash ? 1 : 0);
    senzaFalsoRiordino(await boot.handlers['struttura-stato']());
    boot.chiudiSessione();
    assert.equal(c_(nuovaDiag, 'sessione-aperta.json'), false);
  });
}

test('0144 A4: setup rifiutato conserva la sessione iniziale fino alla chiusura pulita', async t => {
  const h = casaNuova(t), m = mainIn(h.casa, h.imp);
  m.avvia();
  const r = await m.handlers['files-setup']({}, { filesRoot: c(h.casa, 'inesistente'), migrate: false });
  assert.equal(r.success, false);
  assert.equal(c_(h.casa, 'MappAI - Diagnostica', 'sessione-aperta.json'), true);
  m.chiudiSessione();
  assert.equal(c_(h.casa, 'MappAI - Diagnostica', 'sessione-aperta.json'), false);
});

test('0144 A4: una scrittura del nuovo segnaposto fallita conserva quello attivo e si riprova senza falso crash', async t => {
  const h = casaNuova(t), m = mainIn(h.casa, h.imp);
  m.avvia();
  const vecchio = c(h.casa, 'MappAI - Diagnostica', 'sessione-aperta.json');
  const nuovo = c(h.R, 'Sistema', 'Diagnostica', 'sessione-aperta.json');
  const write = fs.writeFileSync;
  let fallita = false;
  fs.writeFileSync = function (file, ...args) {
    if (String(file) === nuovo && !fallita) { fallita = true; throw Object.assign(new Error('negato'), { code: 'EACCES' }); }
    return write.call(this, file, ...args);
  };
  try {
    const r = await m.handlers['files-setup']({}, { filesRoot: h.casa, migrate: false });
    assert.equal(r.success, true, r.error);
  } finally { fs.writeFileSync = write; }
  assert.equal(fallita, true);
  assert.equal(fs.existsSync(vecchio), true, 'il fallimento non cancella il solo segnaposto valido');
  m.apriSessione();
  assert.equal(fs.existsSync(nuovo), true); assert.equal(fs.existsSync(vecchio), false);
  assert.equal(c_(h.R, 'Sistema', 'Diagnostica', 'errori.jsonl'), false);
  m.chiudiSessione();
});

test('0144 A4: stesso PID ma avvio diverso nel nuovo percorso resta una chiusura improvvisa reale', async t => {
  const h = casaNuova(t), m = mainIn(h.casa, h.imp);
  m.avvia();
  scrivi(c(h.R, 'Sistema', 'Diagnostica', 'sessione-aperta.json'), JSON.stringify({ pid: process.pid, avvio: '2020-01-01T00:00:00Z' }));
  const r = await m.handlers['files-setup']({}, { filesRoot: h.casa, migrate: false });
  assert.equal(r.success, true, r.error);
  const righe = fs.readFileSync(c(h.R, 'Sistema', 'Diagnostica', 'errori.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(righe.filter(x => x.dove === 'chiusura-improvvisa').length, 1);
  m.chiudiSessione();
});

test('0144 C5-R1: Cambia posizione due volte sulla stessa base, poi un crash resta rilevabile una volta', async t => {
  const h = casaNuova(t), m = mainIn(h.casa, h.imp); m.avvia();
  for (let i = 0; i < 3; i++) {
    const r = await m.handlers['files-setup']({}, { filesRoot: h.casa, migrate: false });
    assert.equal(r.success, true, r.error);
    assert.equal(c_(h.R, 'Sistema', 'Diagnostica', 'sessione-aperta.json'), true);
  }
  const boot = mainIn(h.casa, h.imp); boot.avvia(); // niente chiudiSessione: crash
  const righe = fs.readFileSync(c(boot.errorsBaseDir(), 'errori.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(righe.filter(x => x.dove === 'chiusura-improvvisa').length, 1);
  boot.chiudiSessione();
});

for (const interruttore of ['0', '1']) {
  test('0144 C5-R9: la Diagnostica della radice non si elimina alla chiusura, interruttore ' + interruttore, t => {
    const h = casaNuova(t, { mappai_struttura_v2: interruttore });
    Object.assign(h.imp, { filesRoot: h.casa, filesOrganized: true, struttura: Number(interruttore) + 1 });
    fs.mkdirSync(h.R);
    const m = mainIn(h.casa, h.imp); m.avvia();
    const base = m.errorsBaseDir();
    m.chiudiSessione();
    assert.equal(c_(base, 'sessione-aperta.json'), false);
    assert.equal(fs.existsSync(base), true);
    assert.deepEqual(fs.readdirSync(base), []);
  });
}

for (const struttura of [undefined, 1, 2]) {
  test('Radice configurata assente, nessuna ricreazione implicita, struttura ' + struttura, async t => {
    const h = casaNuova(t);
    Object.assign(h.imp, { filesRoot:h.casa, filesOrganized:true, struttura });
    for (let i=0; i<2; i++) {
      const m = mainIn(h.casa,h.imp);
      m.avvia();
      await assert.rejects(m.handlers['get-all-vaults'](), /non disponibile/);
      assert.equal(fs.existsSync(h.R),false);
    }
  });
}

function impronte(root) {
  const out = {};
  for (const folder of ['Classi','Mappe','Allievi','Archivio','Attività di studio']) {
    const d = path.join(root,folder);
    for (const file of fs.readdirSync(d,{recursive:true})) {
      const p = path.join(d,file);
      out[path.relative(root,p)] = fs.statSync(p).isDirectory() ? 'dir' :
        crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    }
  }
  return out;
}

for (const struttura of [undefined,1,2]) for (const flag of ['0','1']) {
  for (const migrate of [false,true]) for (const configurata of [false,true]) {
    test('ADR 0039 setup e riavvio ' + JSON.stringify({struttura,flag,migrate,configurata}), async t => {
      const h = casaDiGiacomo(t);
      const imp = { ...h.imp, filesOrganized:configurata, struttura, mappai_struttura_v2:flag };
      const originale = impronte(h.R);
      const esterno = c(h.casa,'MappAI - Vault','Altro');
      vault(esterno,'Altro');
      const primo = mainIn(h.casa,imp);
      primo.avvia();
      const api = primo.handlers;
      assert.deepEqual(J(await api['get-all-vaults']()),[]);
      assert.equal((await api['files-migrate-preview']()).total,0);
      const setup = await api['files-setup']({}, { filesRoot:h.casa, migrate });
      assert.equal(setup.success,true,setup.error);
      assert.equal(setup.moved,0);
      assert.equal(primo.mapsBaseDir(),c(h.R,'Progetti'));
      const p = FilesCore.datiProgetto({titolo:'Elettricità',anno:'2025/26'});
      const dir = c(h.R, 'Progetti',p.anno,'Titolo in Finder');
      vault(dir,'Radice','projectId: '+PID+'\n'+yaml.dump({progetto:p}));
      primo.chiudiSessione();
      for (let i=0;i<2;i++) {
        const m = mainIn(h.casa,imp); m.avvia();
        const stato = await m.handlers['struttura-stato']();
        assert.equal(stato.struttura,3);
        senzaFalsoRiordino(stato);
        const progetti = await m.handlers['get-all-vaults']();
        assert.deepEqual(J(progetti.map(v=>[v.projectId,v.progetto.titolo,v.fullPath])),[[PID,'Elettricità',dir]]);
        for (const azione of ['struttura-torna-indietro','struttura-riprova'])
          assert.equal((await m.handlers[azione]()).ok,false);
        assert.deepEqual(impronte(h.R),originale);
        assert.equal(fs.readFileSync(c(esterno,'index.yaml'),'utf8'),'extractionMode: mindmap\nrootNodeLabel: Altro\n');
        m.chiudiSessione();
      }
    });
  }
}
test('credenziali con la struttura nuova: Classi/Credenziali; la cartella dell\'allievo senza «Mappe»', async t => {
  const h = casaDiGiacomo(t), R = h.R;
  const m = mainIn(h.casa, { ...h.imp, struttura:2 });
  m.avvia();
  const b64 = Buffer.from('%PDF').toString('base64');
  const cl = await m.handlers['class-doc-save']({}, { scope: 'class', name: '2B', fileName: 'credenziali-2B.pdf', base64: b64 });
  assert.equal(cl.path, c(R, 'Classi', 'Credenziali', 'credenziali-2B.pdf'));
  const st = await m.handlers['class-doc-save']({}, { scope: 'student', name: 'Luca', fileName: 'credenziali-Luca', base64: b64 });
  assert.equal(st.path, c(R, 'Classi', 'Credenziali', 'credenziali-Luca.pdf'));
  const fo = await m.handlers['student-folder-ensure']({}, { name: 'Luca' });
  assert.equal(fo.dir, c(R, 'Allievi', 'Luca'));
  assert.deepEqual(fs.readdirSync(fo.dir), []);
  // con la struttura di prima, come oggi
  const h2 = casaDiGiacomo(t), m2 = mainIn(h2.casa, Object.assign(h2.imp, { mappai_struttura_v2: '0' }));
  const vecchio = await m2.handlers['class-doc-save']({}, { scope: 'class', name: '2B', fileName: 'credenziali-2B.pdf', base64: b64 });
  assert.equal(vecchio.path, c(h2.R, 'Classi', '2B', 'credenziali-2B.pdf'));
});
