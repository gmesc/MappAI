'use strict';
/* 0135, lotto 1 (Giacomo, 28/10/2026): «Spegni il materiale 'catena dei perché' e nascondilo dalle opzioni di
   generazioni dei materiali di CREA e del menu '+ Crea nuovo>Più materiali insieme'. Di conseguenza mi aspetto che
   in G1 o G2 non appaiano più validazioni da fare su elementi funzionali alla catena dei perché.»
   Interruttore `mappai_catena_perche`, spento salvo '1' (con '1' la strada di prima, invariante 1).
   Girano i file VERI in una `vm` su un DOM finto (cheerio), come in tests/materiali-attesa.test.js.
   ⚠️ Con cheerio si asserisce solo su booleani, testi e numeri (memoria «Test col DOM finto»). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const cheerio = require('cheerio');
const C = require('../public/js/mappai-materiali-attesa-core.js');
const MD = require('../public/js/mappai-material-drafts.js');

const js = f => fs.readFileSync(require.resolve('../public/js/' + f), 'utf8');
const storage = (valori = {}) => ({ getItem: k => (k in valori ? valori[k] : null), setItem(k, v) { valori[k] = String(v); }, removeItem(k) { delete valori[k]; } });
const json = x => JSON.parse(JSON.stringify(x));      /* oggetti di un altro contesto vm */
const ACCESA = { mappai_catena_perche: '1' };

function domFinto(markup = '<html><head></head><body></body></html>') {
    const $ = cheerio.load(markup), cache = new WeakMap();
    const document = { addEventListener() {}, removeEventListener() {},
        createElement: tag => wrap($('<' + tag + '></' + tag + '>')[0]),
        querySelector: q => wrap($(q)[0]), querySelectorAll: q => $(q).toArray().map(wrap),
        getElementById: id => wrap($('[id]').toArray().find(n => n.attribs.id === id)) };
    function wrap(node) {
        if (!node) return null;
        if (cache.has(node)) return cache.get(node);
        const style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '', getPropertyPriority: () => '' };
        const e = { node, style, dataset: {}, ownerDocument: document,
            classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            get id() { return $(node).attr('id') || ''; }, set id(v) { $(node).attr('id', v); },
            get className() { return $(node).attr('class') || ''; }, set className(v) { $(node).attr('class', v); },
            get innerHTML() { return $(node).html(); }, set innerHTML(v) { $(node).html(v); },
            get textContent() { return $(node).text(); }, set textContent(v) { $(node).text(v); },
            get value() { return $(node).val() || ''; }, set value(v) { $(node).val(String(v)); },
            get checked() { return $(node).attr('checked') !== undefined; }, set checked(v) { if (v) $(node).attr('checked', 'checked'); else $(node).removeAttr('checked'); },
            get disabled() { return $(node).attr('disabled') !== undefined; }, set disabled(v) { if (v) $(node).attr('disabled', 'disabled'); else $(node).removeAttr('disabled'); },
            get children() { return $(node).children().toArray().map(wrap); },
            querySelector: q => wrap($(node).find(q)[0]), querySelectorAll: q => $(node).find(q).toArray().map(wrap),
            closest: q => wrap($(node).closest(q)[0]),
            getAttribute: n => { const v = $(node).attr(n); return v === undefined ? null : v; },
            setAttribute: (n, v) => $(node).attr(n, String(v)), removeAttribute: n => $(node).removeAttr(n),
            contains: o => !!o && (o.node === node || $(node).find(o.node).length > 0),
            appendChild(child) { $(node).append(child.node); return child; },
            insertBefore(child, other) { if (other) $(other.node).before(child.node); else $(node).append(child.node); return child; },
            remove: () => $(node).remove(),
            addEventListener() {}, removeEventListener() {},
            click() { if (e.onclick) return e.onclick(); }
        };
        cache.set(node, e); return e;
    }
    document.head = wrap($('head')[0]); document.body = wrap($('body')[0]); document.documentElement = wrap($('html')[0]);
    return { $, document };
}

// ── il core ──────────────────────────────────────────────────────────────────────

test('core: la catena è accesa solo con «1»; senza chiave, con altri valori, senza storage o con un errore, spenta', () => {
    assert.equal(C.CHIAVE_CATENA, 'mappai_catena_perche');
    assert.equal(C.catenaAccesa(storage()), false, 'senza chiave: spenta (il default)');
    assert.equal(C.catenaAccesa(storage({ mappai_catena_perche: '0' })), false);
    assert.equal(C.catenaAccesa(storage({ mappai_catena_perche: 'true' })), false);
    assert.equal(C.catenaAccesa(storage(ACCESA)), true);
    assert.equal(C.catenaAccesa(null), false);
    assert.equal(C.catenaAccesa({ getItem() { throw new Error('bloccato'); } }), false);
});

// ── «Genera materiali» (CREA e «+ Crea nuovo › Più materiali insieme») ────────────

function pipeline(valori = {}) {
    const dom = domFinto();
    const win = { t: (_k, f) => f, showToast() {}, showLoadingOverlay() {}, MappAIMaterialiAttesaCore: C,
        MappAIPipelineCore: require('../public/js/mappai-pipeline-core'),
        MappAIClasses: { list: () => [], getActive: () => null, get: () => null, classSpecial: () => false },
        MappAIReview: { enabled: () => true, openCurrent() {} }, MappAIAffermazioni: { quarantenaAccesa: () => false },
        localStorage: storage(valori) };
    const st = { rootNodeLabel: 'Mappa', activeVaultPath: '/vault', db: { nodes: [], links: [], studySets: [] }, sources: [],
        _pipelineManifest: { config: {}, steps: {}, review: { initial: { status: 'approved' }, approvedRevision: 1 } } };   /* un progetto con la G1 approvata: la strada di «Più materiali insieme» */
    const sandbox = { window: win, appState: st, document: dom.document, console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, localStorage: win.localStorage, StorageManager: { currentProjectId: 'progetto-1' } };
    /* le due funzioni private provate qui, esposte solo dentro questa `vm` (come in tests/small-batches.test.js) */
    vm.runInNewContext(js('mappai-material-pipeline.js')
        .replace('function _readConfig() {', 'Pipeline.readConfig = _readConfig; function _readConfig() {')
        .replace('function _senzaCatena(data) {', 'Pipeline.senzaCatena = _senzaCatena; function _senzaCatena(data) {'), sandbox);
    return { P: win.MappAIPipeline, dom };
}

test('modale «Genera materiali»: senza l\'interruttore la spunta «Includi «Catena dei perché»» non c\'è; con «1» sì', () => {
    const spenta = pipeline();
    spenta.P.openModal({ fromApproved: true });
    assert.equal(!!spenta.dom.document.getElementById('mp-modal'), true, 'il modale si apre');
    assert.equal(!!spenta.dom.document.getElementById('mp-ns-causal'), false);
    assert.doesNotMatch(spenta.dom.document.getElementById('mp-modal').textContent, /Catena dei perché/);
    const accesa = pipeline(ACCESA);
    accesa.P.openModal({ fromApproved: true });
    assert.equal(!!accesa.dom.document.getElementById('mp-ns-causal'), true);
});

test('_readConfig: senza l\'interruttore `causal` è falso anche con la spunta accesa (preset o scelte ricordate di prima); con «1» la segue', () => {
    for (const [valori, atteso] of [[{}, false], [ACCESA, true]]) {
        const h = pipeline(valori);
        h.P.openModal({ fromApproved: true });
        const d = h.dom.document;
        /* la spunta accesa come la lascerebbe un preset con la catena: nel modale spento non c'è, quindi la si mette a mano */
        if (!d.getElementById('mp-ns-causal')) d.querySelector('#mp-modal .space-y-3').appendChild(Object.assign(d.createElement('input'), { id: 'mp-ns-causal' }));
        d.getElementById('mp-ns-causal').checked = true;
        assert.equal(h.P.readConfig().causal, atteso, JSON.stringify(valori));
    }
});

test('il preset «Default» con la catena non la riaccende e non si riscrive', () => {
    const PC = require('../public/js/mappai-pipeline-core');
    const preset = PC.presetNormalize({ id: 'pr_default', name: 'Default', options: { quiz: { types: ['mc'], perBranch: 2 }, causal: true } });
    const valori = { mappai_material_presets: JSON.stringify([preset]), mappai_preset_attivo: 'pr_default' };
    const h = pipeline(valori);
    h.P.openModal({ fromApproved: true });
    assert.equal(!!h.dom.document.getElementById('mp-ns-causal'), false);
    assert.equal(h.P.readConfig().causal, false);
    const salvato = JSON.parse(valori.mappai_material_presets).find(p => p.id === 'pr_default');
    assert.equal(salvato.options.causal, true, 'il preset salvato resta com\'era');
});

// ── CREA: il riquadro «Fonte & Sintesi» ──────────────────────────────────────────

function crea(valori = {}) {
    const dom = domFinto('<html><head></head><body><div id="generation-details-card"></div></body></html>');
    const w = { console: { log() {}, warn() {}, error() {}, info() {} }, document: dom.document,
        setTimeout: () => 0, clearTimeout() {}, getComputedStyle: () => ({ position: 'relative' }),
        CustomEvent: class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } },
        localStorage: storage(Object.assign({ mappai_bento_default_v1: '1' }, valori)),
        t: (_k, f) => f, safeCreateIcons() {}, showToast() {}, showLoadingOverlay() {},
        MappAIMaterialiAttesaCore: C,
        MappAIClasses: { list: () => [], getActive: () => null, get: () => null, allievi: () => [], listStudents: () => [] },
        MappAIPipeline: { _startFromModal() {}, _hasOutputNow: () => false, _interno: false },
        appState: { sources: [], db: { nodes: [], links: [] } } };
    w.window = w;
    dom.document.readyState = 'complete';
    dom.document.dispatchEvent = () => true;
    dom.document.createComment = () => dom.document.createElement('span');
    vm.createContext(w);
    w.MappAIBento = require('../public/js/mappai-bento-composizione.js');
    vm.runInContext(js('mappai-costruisci-manifesto.js'), w);
    w.MappAICostruisci.montaBento();
    return dom;
}

test('CREA: senza l\'interruttore «Catena perché» non si disegna; «Manda la fonte all\'allievo» resta; con «1» c\'è', () => {
    const spenta = crea();
    assert.equal(!!spenta.document.getElementById('mn-bento'), true, 'il bento si monta');
    assert.equal(!!spenta.document.getElementById('mp-src-pdf'), true);
    assert.equal(!!spenta.document.getElementById('mp-ns-causal'), false);
    const accesa = crea(ACCESA);
    assert.equal(!!accesa.document.getElementById('mp-src-pdf'), true);
    assert.equal(!!accesa.document.getElementById('mp-ns-causal'), true);
});

// ── G2: le righe «Relazione» della Sintesi ───────────────────────────────────────

function sintesiConTriple() {
    const tripla = { type: 'causal', cause: 'La guerra', conn: 'provocò', connShow: 'provocò', effect: 'la carestia', family: 'causa' };
    return { whole: true, intro: 'Panoramica.', sections: [
        { branchLabel: 'Economia', rawText: 'Testo.', sourcesArr: [], causalTriples: [tripla, Object.assign({}, tripla, { effect: 'il razionamento' })] },
        { branchLabel: 'Politica', rawText: 'Testo.', sourcesArr: [], causalTriples: [tripla] }] };
}
const righeCausali = data => MD.flatten({ D: { data } }).filter(x => x.kind === 'causal').length;

test('step D: una sintesi nuova perde le triple della catena — niente righe «Relazione» in G2, niente riquadro; con «1» restano', () => {
    assert.equal(righeCausali(sintesiConTriple()), 3, 'oggi: tre righe «Relazione» nella G2');
    const spenta = pipeline().P.senzaCatena(sintesiConTriple());
    assert.equal(righeCausali(json(spenta)), 0);
    assert.deepEqual(json(spenta.sections.map(s => s.causalTriples)), [[], []]);
    assert.equal(json(spenta.sections)[0].rawText, 'Testo.', 'il resto della sintesi non cambia');
    const intera = pipeline().P.senzaCatena({ whole: false, rawText: 'Testo.', sourcesArr: [], causalTriples: sintesiConTriple().sections[0].causalTriples });
    assert.deepEqual(json(intera.causalTriples), []);
    const accesa = pipeline(ACCESA).P.senzaCatena(sintesiConTriple());
    assert.equal(righeCausali(json(accesa)), 3);
});

test('step D: si vuotano solo le triple di una sintesi NUOVA; quella già nelle bozze (una G2 in attesa) resta com\'è', () => {
    const src = js('mappai-material-pipeline.js');
    assert.ok(src.includes('const data = cachedD ? cachedD.data : _senzaCatena(await window.MappAISynthesis.runWholeMap('),
        'lo step D passa da _senzaCatena solo quando non c\'è la bozza');
});

// ── ELABORA: la Catena dei perché ricavata dalla mappa ───────────────────────────

function elabora(valori = {}) {
    const dom = domFinto();
    const state = { extractionMode: 'mindmap', activeVaultPath: '/vault', rootNodeLabel: 'Mappa', _pipelineManifest: null,
        db: { nodes: [{ id: 'a', label: 'A', level: 0 }], links: [], studySets: [], causalDoc: { righe: 3 } } };
    let schema, box;
    function draw() { dom.document.body.innerHTML = '<div class="mm-box"><div class="mm-console__area"></div></div>'; return box = dom.document.querySelector('.mm-box'); }
    const tabelleFinte = rows => [...new Set(rows.map(m => m.tipo))].map(tipo => ({ id: 'g:' + tipo, titolo: tipo,
        colonne: [{ etichetta: 'Nome', larghezza: '' }, { etichetta: '', larghezza: '58px' }],
        righe: rows.filter(m => m.tipo === tipo).map(m => ({ id: 'm:' + m.id, celle: [m.titolo, { azioni: [] }] })) }));
    const g = { console: { log() {}, warn() {} }, document: dom.document, appState: state, TextDecoder, Uint8Array, setTimeout, clearTimeout,
        localStorage: storage(valori), sessionStorage: storage(), showToast() {},
        MappAIMaterialiAttesaCore: C, MappAICausalCore: { countRows: () => 3 },
        MappAIPipeline: { openModal() {}, completaValidazione() {} },
        MappAIDocEditor: { reset() {}, render() {}, assicuraStili() {}, hasUnsaved: () => false, haDocumento: () => false, openNodeSheet() {}, openCausal() {} },
        MappAIElabora: { unmountSource() {} }, MappAIVaults: { quando() { return () => {}; } },
        MappAITeach: { mappeDelContesto: async () => [{ id: 'v:/vault', nome: 'Mappa', v: { fullPath: '/vault', extractionMode: 'mindmap' } }],
            mappaCorrente: rows => rows.find(r => r.v.fullPath === state.activeVaultPath), tabelleMateriali: rows => tabelleFinte(rows) },
        MappAIModal: { open(s) { schema = s; draw(s); s.suApertura(box, draw); return new Promise(() => {}); } },
        electronAPI: { vaultMaterialsList: async () => ({ files: [] }), async readVaultFile() { return { ok: false }; } },
        MappAIPercorsoLettura: { elaboraMaterials: () => [] }
    };
    g.window = g;
    vm.runInNewContext(js('mappai-elabora-console.js'), g);
    const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)); };
    return { async open() { g.MappAIElaboraConsole.open({}); await settle(); },
        tabelle() { return json(g.MappAIElaboraConsole.schema().tabelle || []); } };
}

test('ELABORA: senza l\'interruttore la riga «Catena dei perché» ricavata dalla mappa non c\'è; con «1» sì', async () => {
    const titoli = h => h.tabelle().flatMap(tb => tb.righe.map(r => r.celle[0]));
    const accesa = elabora(ACCESA);
    await accesa.open();
    assert.ok(titoli(accesa).includes('Catena dei perché'), 'con «1» la riga c\'è (la mappa ha nessi causali)');
    const spenta = elabora();
    await spenta.open();
    assert.equal(titoli(spenta).includes('Catena dei perché'), false);
    assert.ok(titoli(spenta).includes('Foglio dei nodi'), 'il foglio dei nodi, l\'altra sorgente dalla mappa, resta');
});

// ── il menu della mappa › «Stampati» ─────────────────────────────────────────────

function menu(valori = {}) {
    const dom = domFinto();
    const w = { console: { log() {}, warn() {} }, document: dom.document, localStorage: storage(valori), innerWidth: 1200, innerHeight: 800, addEventListener() {},
        setTimeout, clearTimeout, MappAIMaterialiAttesaCore: C,
        MappAICausal: { openDoc() {} }, openBranchSynthesisModal() {}, openNodeLabelsPrintModal() {}, exportPDF() {},
        openDossierPrintModal() {}, openTimelineGeneratorModal() {}, openSavedDocsModal() {} };
    w.window = w;
    vm.runInNewContext(js('mappai-menu-hubs.js'), w);
    w.openStudyMaterialsModal();
    return dom.document.body.innerHTML;
}

test('menu della mappa: senza l\'interruttore la card «Catena dei perché» non c\'è fra gli stampati; con «1» sì', () => {
    const spenta = menu();
    assert.match(spenta, /data-act="timeline"/, 'gli altri stampati restano');
    assert.doesNotMatch(spenta, /data-act="causal"/);
    assert.match(menu(ACCESA), /data-act="causal"/);
});

// ── G1: la nota del Banco sulla catena rivista ───────────────────────────────────

function banco(valori = {}) {
    const Core = require('../public/js/mappai-review-core');
    const CC = require('../public/js/mappai-causal-core.js');
    const SOURCES = [{ nome: 'Libro.pdf', pages: [{ n: 4, text: 'La fonte dice: dopo. Un contesto più ampio.' }] }];
    const db = { nodes: [{ id: 'a', label: 'Economia di guerra', level: 0, desc: 'La guerra provocò la fame. Il razionamento del cibo valeva per tutti.' },
        { id: 'b', label: 'Svizzera', level: 1, desc: 'Altro testo.' }], links: [{ source: 'a', target: 'b', rel: 'include' }], sourcesDict: {} };
    db.causalDoc = CC.docFromChains(CC.buildChains({ nodes: db.nodes, links: db.links }), {});
    const report = { contratto: 'mappai-giudice@2', stato: 'completo', copertura: { nodiEsaminati: ['a', 'b'], nodiSaltati: [] },
        issues: [{ id: 'fame', target: { kind: 'node', id: 'a', field: 'desc' }, problem: 'La fonte parla di carestia.' }] };
    const rv = Core.setDecision(Core.createReview({ db, sources: SOURCES, report }), 'fame', 'manual',
        { text: 'La guerra provocò la carestia. Il razionamento del cibo valeva per tutti.' });
    const dom = domFinto();
    const w = { console: { log() {}, warn() {}, error() {} }, document: dom.document, localStorage: storage(valori),
        appState: { db }, MappAIMaterialiAttesaCore: C, MappAIReviewCore: Core,
        MappAIAffermazioniCore: require('../public/js/mappai-affermazioni-core.js'),
        MappAIAffermazioni: { acceso: () => true, quarantenaAccesa: () => true, facoltativa: () => true, nonCalcolabile: () => '' } };
    w.window = w;
    vm.runInNewContext(js('mappai-affermazioni-ui.js'), w);
    return w.MappAIAffermazioniUI.per({ manifest: { review: rv }, db: () => db }).blocco();
}

test('Banco della G1 sotto quarantena: senza l\'interruttore niente nota sulla catena rivista; con «1» la nota di prima', () => {
    const accesa = banco(ACCESA);
    assert.ok(!!accesa, 'il blocco delle affermazioni si disegna');
    assert.match(accesa.querySelector('[data-aff-causal]') ? accesa.querySelector('[data-aff-causal]').textContent : '',
        /^Con «Genera materiali» la catena dei perché che hai rivisto non verrà usata/);
    const spenta = banco();
    assert.ok(!!spenta);
    assert.equal(!!spenta.querySelector('[data-aff-causal]'), false);
});

// ── i segni del lotto nel caricamento ────────────────────────────────────────────

test('index.html: i file toccati dal lotto 1 portano il segno 0135 nel loro ?v=', () => {
    const html = fs.readFileSync(require.resolve('../public/index.html'), 'utf8');
    for (const f of ['mappai-materiali-attesa-core.js', 'mappai-material-pipeline.js', 'mappai-costruisci-manifesto.js',
        'mappai-elabora-console.js', 'mappai-menu-hubs.js', 'mappai-affermazioni-ui.js']) {
        const m = html.match(new RegExp('js/' + f.replace(/\./g, '\\.') + '\\?v=([^"]+)"'));
        assert.ok(m, f + ' caricato');
        assert.match(m[1], /0135/, f);
    }
});
