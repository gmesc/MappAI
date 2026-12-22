'use strict';
/* «Output» di CREA (0087, lotto 10-crea, 12/10/2026): la logica pura della scelta.
   Giacomo: «le tre opzioni governano quali box mostrare nel BENTO».
   0120 (21/10/2026, D2 = B): «Metacomprensione» sta dietro l'interruttore
   `mappai_output_metacomprensione`, spento di serie; sceglierla apre la finestra
   che dice l'intenzione e che le funzioni sono in costruzione. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/js/mappai-crea-output.js');

test('Output usa sky-300 anche nei bento salvati col vecchio fondo bianco', () => {
    const bento = require('../public/js/mappai-bento-composizione.js');
    const output = moduli => moduli.find(m => m.id === 'output-scelta');
    assert.equal(bento.stileDi(output(bento.MODULI)).bg, '#7dd3fc');
    for (const bg of ['#ffffff', '#fff', '#efbeb1']) {
        const moduli = structuredClone(bento.MODULI);
        Object.assign(output(moduli).stile, { bg, testo: '#112233', bordoCol: '#445566' });
        const salvati = structuredClone(moduli);
        const migrati = bento.withOutput(moduli);
        const atteso = bg === '#efbeb1' ? bg : '#7dd3fc';
        assert.deepEqual(output(migrati).stile, { ...output(salvati).stile, bg: atteso });
        assert.deepEqual(moduli, salvati, 'la lettura non scrive nei moduli ricevuti');
        assert.deepEqual(migrati.map(m => m.id), moduli.map(m => m.id));
        assert.deepEqual(bento.withOutput(migrati), migrati);
    }
});

test('il selettore conserva il default e offre anche i materiali da chat', () => {
    assert.deepEqual(C.VOCI.map(v => v.id), ['differenziazione', 'iconografica', 'metacomprensione', 'materiali-chat', 'manuale']);
    assert.deepEqual(C.VOCI.map(v => v.et), ['Differenziazione', 'Analisi iconografica', 'Metacomprensione', 'Materiali da chat', 'Manuale']);
    assert.equal(C.DEFAULT, 'differenziazione');
    assert.equal(C.CHIAVE, 'mappai_crea_output');
});

test('normalizza: una scelta sconosciuta, vuota o nulla torna al default; maiuscole e spazi non contano', () => {
    assert.equal(C.normalizza('Iconografica '), 'iconografica');
    assert.equal(C.normalizza('METACOMPRENSIONE'), 'metacomprensione');
    for (const v of ['', null, undefined, 'diversificazione', 42]) assert.equal(C.normalizza(v), 'differenziazione', String(v));
});

test('Differenziazione: il bento di sempre, nessun effetto', () => {
    const e = C.effetti('differenziazione', { fotoMontata: false });
    assert.deepEqual(e, { scelta: 'differenziazione', formati: false, attesa: false, lettura: false, accendeLettura: false, avviso: false, respinta: false });
});

test('Analisi iconografica: i formati e i posti d\'attesa; i posti spariscono quando il guscio ha montato la foto', () => {
    assert.deepEqual(C.effetti('iconografica', {}), { scelta: 'iconografica', formati: true, attesa: true, lettura: false, accendeLettura: false, avviso: false, respinta: false });
    const dopo = C.effetti('iconografica', { fotoMontata: true });
    assert.equal(dopo.formati, true, 'i formati restano');
    assert.equal(dopo.attesa, false, 'i posti d\'attesa no: ci sono i pezzi veri');
});

/* ── 0120 (21/10): «Metacomprensione» dietro l'interruttore, con la finestra (D2 = B) ──
   Dal 12/10 sera la scelta ERA l'interruttore della Lettura, senza condizioni. Dal
   21/10 (Giacomo: «D2 B») la voce si vede sempre, ma con `mappai_output_metacomprensione`
   spento di serie si chiama «Metacomprensione (in costruzione)»: sceglierla apre la
   finestra e la tendina torna alla scelta di prima. Acceso (`'1'`): la finestra, e
   poi la Lettura si accende e si mostra come dal 12/10. */
test('0120: l\'interruttore `mappai_output_metacomprensione` è spento salvo \'1\'', () => {
    assert.equal(C.CHIAVE_META, 'mappai_output_metacomprensione');
    assert.equal(C.metaAttiva('1'), true);
    for (const v of [null, undefined, '', '0', 'true', 'on', 'yes']) assert.equal(C.metaAttiva(v), false, String(v));
});

test('0120: le voci — con l\'interruttore spento la terza dice «(in costruzione)»; accesa è «Metacomprensione»', () => {
    const spente = C.voci({ metaAttiva: false });
    assert.deepEqual(spente.map(v => v.id), ['differenziazione', 'iconografica', 'metacomprensione', 'materiali-chat', 'manuale'], 'la voce si vede sempre');
    assert.equal(spente[2].et, 'Metacomprensione (in costruzione)');
    assert.equal(spente[2].en, 'Metacomprehension (under construction)');
    assert.equal(spente[2].chiave, 'crea_output_metacomprensione_wip', 'la chiave inglese della coda');
    assert.equal(spente[2].wip, true);
    assert.deepEqual(C.voci({ metaAttiva: true }), C.VOCI);
    assert.deepEqual(C.voci(), spente, 'senza contesto l\'interruttore è spento');
    assert.equal(C.VOCI[2].et, 'Metacomprensione', 'VOCI non viene toccata');
});

test('0120, D2 = B: «Metacomprensione» con l\'interruttore spento apre la finestra e viene respinta — la scelta resta quella di prima', () => {
    const e = C.effetti('metacomprensione', { metaAttiva: false, prima: 'iconografica' });
    assert.deepEqual(e, { scelta: 'iconografica', formati: true, attesa: true, lettura: false, accendeLettura: false, avviso: true, respinta: true });
    assert.equal(C.effetti('metacomprensione', {}).scelta, 'differenziazione', 'senza una scelta di prima si torna al default');
    assert.equal(C.effetti('metacomprensione', { prima: 'metacomprensione' }).scelta, 'differenziazione', 'la scelta di prima non può essere lei stessa');
    assert.equal(C.effetti('iconografica', { prima: 'metacomprensione' }).avviso, false, 'le altre voci non aprono nessuna finestra');
});

test('0120, D2 = B: con l\'interruttore acceso la finestra si apre e poi la Lettura si accende e si mostra, come dal 12/10', () => {
    assert.deepEqual(C.effetti('metacomprensione', { metaAttiva: true }), { scelta: 'metacomprensione', formati: false, attesa: false, lettura: true, accendeLettura: true, avviso: true, respinta: false });
});

/* ── il runtime, da localStorage VUOTO (la beta.6: la chiave della lettura non c'è) ──
   `preset` = chiavi già in localStorage prima del caricamento (l'interruttore, una scelta ricordata). */
const fs = require('node:fs'), vm = require('node:vm');
function app(preset) {
    const store = Object.assign({}, preset || {}); const calls = { mount: [], modali: [], outputs: [] };
    const el = (extra) => Object.assign({ hidden: false, dataset: {}, attrs: {}, listeners: {}, options: [], value: '',
        setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
        appendChild(o) { this.options.push(o); return o; }, addEventListener(n, f) { (this.listeners[n] ||= []).push(f); },
        style: { setProperty(k, v) { this.attrs = this.attrs || {}; this.attrs[k] = v; }, attrs: {} } }, extra || {});
    const select = el(), host = el({ hidden: true }), html = el();
    const document = { readyState: 'complete', documentElement: html,
        getElementById: id => ({ 'mn-output-campo': select, 'lettura-crea-host': host })[id] || null,
        createElement: () => ({}), addEventListener() {}, dispatchEvent(ev) { calls.outputs.push(ev.d.detail.scelta); } };
    const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    /* la Lettura vera legge la chiave come enabled() (mappai-percorso-lettura.js:406) */
    const MappAIPercorsoLettura = { mountCreatePlanner(h) {
        if (localStorage.getItem('mappai_percorso_lettura') !== '1' || !h || h.dataset.letturaMounted) return null;
        h.dataset.letturaMounted = '1'; h.hidden = false; calls.mount.push(1); return {};
    } };
    /* il motore dei modali, finto: registra lo schema e «Ho capito» subito */
    const MappAIModal = { open(schema) { calls.modali.push(schema); return Promise.resolve({ azione: 'ok' }); } };
    const ctx = { window: null, document, localStorage, console: { log() {}, warn() {} }, CustomEvent: function (n, d) { this.n = n; this.d = d; },
        MappAIPercorsoLettura, MappAIModal, MappAIVisioneCore: { ESTENSIONI: ['.jpg', '.png'] }, self: null, setTimeout };
    ctx.window = ctx; ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/mappai-crea-output.js'), 'utf8'), ctx);
    /* il gesto del docente sulla tendina */
    const scegli = async (v) => { select.value = v; (select.listeners.change || []).forEach(f => f()); await new Promise(r => setTimeout(r, 0)); };
    return { ctx, store, calls, select, host, html, scegli };
}

test('runtime da vuoto: la scelta ricordata è Differenziazione, la Lettura resta spenta e nascosta', () => {
    const a = app();
    assert.equal(a.select.value, 'differenziazione');
    assert.equal(a.store.mappai_percorso_lettura, undefined, 'nessuna chiave scritta a vuoto');
    assert.equal(a.html.attrs['data-crea-output'], 'differenziazione');
    assert.deepEqual(a.calls.mount, []);
    assert.deepEqual(a.calls.modali, [], 'nessuna finestra senza un gesto');
});

test('runtime, interruttore acceso: «Metacomprensione» da vuoto scrive la chiave della lettura, monta il configuratore e lo mostra', () => {
    const a = app({ mappai_output_metacomprensione: '1' });
    const e = a.ctx.MappAICreaOutput.imposta('metacomprensione');
    assert.equal(a.store.mappai_percorso_lettura, '1', 'la scelta è l\'interruttore della Lettura');
    assert.equal(e.lettura, true);
    assert.deepEqual(a.calls.mount, [1], 'mountCreatePlanner ha accettato: la chiave c\'era PRIMA del montaggio');
    assert.equal(a.host.hidden, false);
    assert.equal(a.html.attrs['data-crea-output'], 'metacomprensione');
    assert.equal(a.store.mappai_crea_output, 'metacomprensione');
    /* tornando a Differenziazione l'host si nasconde, la chiave resta: i materiali fatti restano modificabili */
    a.ctx.MappAICreaOutput.imposta('differenziazione');
    assert.equal(a.host.hidden, true);
    assert.equal(a.store.mappai_percorso_lettura, '1');
    /* di nuovo Metacomprensione: già montato, si rimostra senza rimontare */
    a.ctx.MappAICreaOutput.imposta('metacomprensione');
    assert.equal(a.host.hidden, false); assert.deepEqual(a.calls.mount, [1]);
    assert.deepEqual(a.calls.modali, [], '`imposta` non è un gesto: nessuna finestra');
});

test('runtime: con «Analisi iconografica» la variabile dei formati legge le estensioni della visione', () => {
    const a = app();
    a.ctx.MappAICreaOutput.imposta('iconografica');
    assert.equal(a.html.style.attrs['--crea-formati'], JSON.stringify('Formati: .jpg · .png'));
    assert.equal(a.html.attrs['data-crea-output'], 'iconografica');
});

test('0120, runtime, interruttore spento (di serie): la terza voce dice «(in costruzione)»; sceglierla apre la finestra, la tendina torna indietro, la Lettura resta spenta', async () => {
    const a = app();
    assert.equal(a.select.options[2].value, 'metacomprensione');
    assert.equal(a.select.options[2].textContent, 'Metacomprensione (in costruzione)');
    a.ctx.MappAICreaOutput.imposta('iconografica');
    await a.scegli('metacomprensione');
    assert.equal(a.calls.modali.length, 1, 'una finestra');
    const m = a.calls.modali[0];
    assert.equal(m.titolo, 'Metacomprensione');
    assert.equal(m.sezioni.length, 2, 'l\'intenzione e «in costruzione»');
    assert.ok(/metacomprensione/i.test(m.sezioni[0].testo), 'la prima sezione dice che cosa vuole essere');
    assert.ok(/in costruzione/i.test(m.sezioni[1].titolo), 'la seconda dice che è in costruzione');
    assert.equal(m.azioni.length, 1, 'un\'azione sola');
    assert.equal(m.azioni[0].ruolo, 'primario');
    assert.equal(m.azioni[0].etichetta, 'Ho capito');
    assert.equal(a.select.value, 'iconografica', 'la tendina torna alla scelta di prima');
    assert.equal(a.store.mappai_crea_output, 'iconografica', 'la scelta respinta non si ricorda');
    assert.equal(a.store.mappai_percorso_lettura, undefined, 'la Lettura non si accende');
    assert.deepEqual(a.calls.mount, []);
    assert.equal(a.host.hidden, true);
    assert.equal(a.html.attrs['data-crea-output'], 'iconografica');
});

test('0120, runtime, interruttore acceso: la voce è «Metacomprensione»; sceglierla apre la finestra e poi la Lettura si monta come prima', async () => {
    const a = app({ mappai_output_metacomprensione: '1' });
    assert.equal(a.select.options[2].textContent, 'Metacomprensione');
    await a.scegli('metacomprensione');
    assert.equal(a.calls.modali.length, 1, 'la finestra si apre anche a interruttore acceso');
    assert.equal(a.store.mappai_percorso_lettura, '1');
    assert.deepEqual(a.calls.mount, [1]);
    assert.equal(a.host.hidden, false);
    assert.equal(a.select.value, 'metacomprensione');
    assert.equal(a.store.mappai_crea_output, 'metacomprensione');
    assert.equal(a.html.attrs['data-crea-output'], 'metacomprensione');
    /* un'altra voce: nessuna finestra */
    await a.scegli('differenziazione');
    assert.equal(a.calls.modali.length, 1);
    assert.equal(a.host.hidden, true);
});

test('0120, runtime: una scelta «Metacomprensione» ricordata da prima, con l\'interruttore spento, si legge come Differenziazione e non apre niente all\'avvio', () => {
    const a = app({ mappai_crea_output: 'metacomprensione', mappai_percorso_lettura: '1' });
    assert.equal(a.select.value, 'differenziazione');
    assert.equal(a.ctx.MappAICreaOutput.scelta(), 'differenziazione');
    assert.equal(a.html.attrs['data-crea-output'], 'differenziazione');
    assert.equal(a.host.hidden, true); assert.deepEqual(a.calls.mount, []);
    assert.deepEqual(a.calls.modali, []);
    assert.equal(a.store.mappai_percorso_lettura, '1', 'la chiave della Lettura non si rispegne: i materiali fatti restano modificabili');
    /* rilettura dello 0120: la pipeline dei materiali legge `mappai_crea_output` da sé (`_fogliSempre`, mappai-material-pipeline.js)
       e non sa dell\'interruttore: la scelta ricordata va RIALLINEATA su disco all\'avvio, o la tendina dice Differenziazione e la
       pipeline crede Metacomprensione (niente fogli dei nodi) */
    assert.equal(a.store.mappai_crea_output, 'differenziazione', 'la scelta ricordata è riscritta al default');
});

test('0120: le sette chiavi inglesi della finestra e della coda «(in costruzione)» esistono in en_translations.js', () => {
    const en = fs.readFileSync(require.resolve('../public/traduzioni/en_translations.js'), 'utf8');
    for (const k of ['crea_output_metacomprensione_wip', 'crea_output_meta_titolo', 'crea_output_meta_intento_titolo', 'crea_output_meta_intento', 'crea_output_meta_wip_titolo', 'crea_output_meta_wip', 'crea_output_meta_ok']) {
        assert.ok(new RegExp('^\\s*' + k + ':', 'm').test(en), 'manca ' + k);
    }
    const spente = C.voci({ metaAttiva: false });
    assert.ok(/^\s*crea_output_metacomprensione_wip:/m.test(en) && spente[2].chiave === 'crea_output_metacomprensione_wip', 'la chiave composta a runtime è quella del dizionario');
});

test('0120, runtime: senza il motore dei modali la scelta respinta torna indietro lo stesso, senza errori', async () => {
    const a = app();
    a.ctx.MappAIModal = undefined;
    await a.scegli('metacomprensione');
    assert.equal(a.select.value, 'differenziazione');
    assert.equal(a.store.mappai_percorso_lettura, undefined);
    assert.deepEqual(a.calls.mount, []);
});

test('testoFormati: le estensioni della visione se ci sono, altrimenti quelle note; l\'etichetta si traduce', () => {
    assert.equal(C.testoFormati(['.jpg', '.png']), 'Formati: .jpg · .png');
    assert.equal(C.testoFormati(null), 'Formati: .jpg · .jpeg · .png · .heic · .heif');
    assert.equal(C.testoFormati([], 'Formats'), 'Formats: .jpg · .jpeg · .png · .heic · .heif');
});

test('Materiali da chat si sceglie e si lascia da CREA; il suo interruttore agisce solo sulla chat', async () => {
    const a = app();
    await a.scegli('materiali-chat');
    assert.equal(a.html.attrs['data-crea-output'], 'materiali-chat');
    assert.equal(a.store.mappai_percorso_lettura, undefined);
    assert.equal(a.calls.mount.length, 0);
    a.ctx.MappAICreaOutput.imposta('differenziazione');
    assert.equal(a.select.value, 'differenziazione');
    assert.deepEqual(a.calls.outputs.slice(-2), ['materiali-chat', 'differenziazione']);
    const spenta = app({ mappai_output_materiali_chat: '0', mappai_crea_output: 'materiali-chat' });
    assert.equal(spenta.select.options.some(o => o.value === 'materiali-chat'), false);
    assert.equal(spenta.store.mappai_crea_output, 'differenziazione');
    spenta.ctx.MappAICreaOutput.imposta('materiali-chat');
    assert.equal(spenta.ctx.MappAICreaOutput.scelta(), 'differenziazione');
});

function sorgente(id, selettore, input) {
    return { id, querySelector: s => s === selettore ? input : null };
}
function ambienteFonti() {
    const campi = { 'mp-chi': { value: 'c:seconda' }, 'mp-disc': { value: 'Scienze' },
        'mn-chat-formato': { value: 'tf' }, 'mn-files': { classList: { add() {} } } };
    const righe = [];
    const documento = { readyState: 'loading', addEventListener() {}, getElementById: id => campi[id],
        querySelectorAll: s => s === '.source-entry' ? righe : s === '.source-entry input[type="file"][multiple]'
            ? righe.map(r => r.querySelector('input[type="file"]')).filter(i => i?.multiple) : [] };
    const w = { document: documento, window: null, console, getMapLanguage: () => 'it',
        MappAICreaOutput: { scelta: () => 'materiali-chat' }, MappAIClasses: { get: id => ({ id, name: '2ª media' }) },
        appState: { sources: [{ id: 'altro', content: 'Testo del progetto precedente' }] } };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/mappai-costruisci-manifesto.js'), 'utf8'), w);
    const inventario = () => {
        w.MappAICostruisci.disegnaTabella();
        const $ = require('cheerio').load(campi['mn-files'].innerHTML);
        return $('.mn-file').map((_i, el) => ({ nome: $(el).find('.mn-file__n').text(),
            id: $(el).find('.mn-togli').attr('data-src') })).get();
    };
    return { campi, w, righe, inventario, prepara: files => w.MappAICostruisci.preparaContestoChatMateriali(files) };
}
test('chat e Banco riconoscono il file aggiornato e distinguono due fonti omonime senza archiviare il percorso', async () => {
    const { w, prepara } = ambienteFonti();
    w.crypto = require('node:crypto').webcrypto; w.TextEncoder = TextEncoder;
    w.electronAPI = { getPathForFile: file => file.path };
    w.extractTextFromPDF = async file => file.text;
    const source = { name: 'Scheda.pdf', path: '/classe-a/Scheda.pdf', text: 'Volume iniziale.' };
    const original = (await prepara([source])).sources[0];
    const changed = await w.MappAICostruisci.leggiFonteChat({ ...source, text: 'Volume corretto.' });
    const other = await w.MappAICostruisci.leggiFonteChat({ ...source, path: '/classe-b/Scheda.pdf' });
    assert.equal(original.sourceKey, changed.sourceKey);
    assert.notEqual(original.sourceKey, other.sourceKey);
    assert.equal(changed.text, 'Volume corretto.');
    assert.match(original.sourceKey, /^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(original), /classe-a/);
});

test('la chat prende il target da CREA e legge esclusivamente i PDF e DOCX allegati nel compositore', async () => {
    const { campi, w, righe, prepara } = ambienteFonti();
    const ctx = await prepara();
    assert.equal(ctx.classId, 'seconda');
    assert.equal(ctx.className, '2ª media');
    assert.equal(ctx.discipline, 'Scienze');
    assert.equal(ctx.type, 'tf');
    assert.equal(ctx.sources.length, 0);
    righe.push(sorgente('testo', 'textarea', { value: '  Testo della lezione  ' }));
    let letture = 0;
    const file = { name: 'Capitolo.pdf' };
    w.extractTextFromPDF = async f => { assert.equal(f, file); letture++; return 'Capitolo selezionato'; };
    w.appState.sources.push({ id: 'file', file, content: 'Vecchia lettura' });
    righe.push(sorgente('file', 'input[type="file"]', { files: [file] }));
    const docx = { name: 'Lezione.DOCX' };
    w.electronAPI = { getPathForFile: f => { assert.equal(f, docx); return '/lezione'; },
        parseDocx: async path => { assert.equal(path, '/lezione'); return '  Dal DOCX  '; } };
    assert.equal((await prepara([])).sources.length, 0, 'le fonti generiche di CREA non entrano nella chat');
    assert.equal(letture, 0);
    const conFonti = await prepara([file, docx]);
    assert.deepEqual(Array.from(conFonti.sources, f => [f.title, f.text]), [
        ['Capitolo.pdf', 'Capitolo selezionato'], ['Lezione.DOCX', 'Dal DOCX']
    ]);
    assert.deepEqual(Array.from((await prepara([file])).sources, f => f.title), ['Capitolo.pdf']);
    assert.equal(letture, 1, 'la lettura del File selezionato viene riusata');
    await assert.rejects(() => prepara([{ name: 'audio.mp3' }]), /PDF.*DOCX/);
    await assert.rejects(() => prepara([{ name: 'note.txt', text: () => 'Note' }]), /PDF.*DOCX/);
    w.extractTextFromPDF = async () => ' ';
    const vuoto = { name: 'Illeggibile.pdf' };
    await assert.rejects(() => prepara([vuoto]), /Illeggibile.pdf/);
    w.extractTextFromPDF = async () => 'Letto al secondo tentativo';
    assert.equal((await prepara([vuoto])).sources[0].text, 'Letto al secondo tentativo');
    campi['mp-chi'].value = 's:1';
    await assert.rejects(prepara, /classe e materia/);
});

for (const togli of ['a', 'b']) {
    test('selezione multipla nelle altre modalità: rimuovere ' + togli + ' aggiorna il loro inventario', async () => {
        const { w, righe, prepara, inventario } = ambienteFonti();
        const lettera = id => ({ name: id + '.txt', text: async () => id });
        const a = lettera('a'), b = lettera('b');
        w.appState.sources.push({ id: 'riga-a', file: a });
        righe.push(sorgente('riga-a', 'input[type="file"]', { multiple: true, files: [a, b] }));
        assert.equal((await prepara([])).sources.length, 0, 'una scelta pendente in CREA non blocca la chat');
        w.appState.sources.push({ id: 'riga-b', file: b });
        righe.push(sorgente('riga-b', 'input[type="file"]', { multiple: true, files: [] }));
        const files = inventario();
        assert.deepEqual(files, [{ nome: 'a.txt', id: 'riga-a' }, { nome: 'b.txt', id: 'riga-b' }]);
        const id = files.find(f => f.nome === togli + '.txt').id;
        w.appState.sources = w.appState.sources.filter(f => f.id !== id);
        righe.splice(righe.findIndex(r => r.id === id), 1);
        const atteso = togli === 'a' ? 'b' : 'a';
        assert.deepEqual(inventario().map(f => f.nome), [atteso + '.txt']);
        w.appState.sources = []; // il progetto di materiali viene aperto in ELABORA
        assert.deepEqual(inventario().map(f => f.nome), [atteso + '.txt']);
    });
}

test('un URL di CREA resta in inventario e non viene scaricato dalla chat', async () => {
    const { w, righe, prepara, inventario } = ambienteFonti();
    const chiamate = [], url = 'https://esempio.test/lezione';
    w.electronAPI = { fetchUrl: async link => { chiamate.push(link); return { success: true, text: 'Lezione' }; } };
    righe.push(sorgente('web', 'input[type="url"]', { value: url }));
    w.appState.sources.push({ id: 'web', type: 'url' });
    inventario();
    w.appState.sources = [];
    assert.equal(inventario().length, 1);
    assert.equal((await prepara()).sources.length, 0);
    assert.deepEqual(chiamate, []);
});

test('la chat avvicina classe e materia a Output e ripristina il bento personalizzato con gli stessi controlli', () => {
    const { w, campi } = ambienteFonti();
    const $ = require('cheerio').load('<main><div class="mn-card"><select id="mn-output-campo"></select></div>' +
        '<aside></aside><section><b></b><div class="mn-card"><select id="mp-chi"></select></div>' +
        '<i></i><div class="mn-card"><select id="mp-disc"></select></div></section></main>');
    const cache = new WeakMap();
    function wrap(node) {
        if (!node) return null;
        if (cache.has(node)) return cache.get(node);
        const el = { node, closest: s => wrap($(node).closest(s)[0]),
            before: other => $(node).before(other.node), after: other => $(node).after(other.node),
            replaceWith: other => $(node).replaceWith(other.node),
            get nextElementSibling() { return wrap($(node).next()[0]); } };
        cache.set(node, el);
        return el;
    }
    w.document.createComment = () => wrap($('<!-- posto -->')[0]);
    campi['mn-bento'] = { querySelector: s => wrap($('main').find(s)[0]) };
    const prima = $('main').html(), classe = $('#mp-chi')[0], materia = $('#mp-disc')[0];
    const controlliInTesta = () => $('main > .mn-card select').map((_i, el) => $(el).attr('id')).get();
    w.MappAICostruisci.aggiornaGate();
    assert.deepEqual(controlliInTesta(), ['mn-output-campo', 'mp-chi', 'mp-disc']);
    w.MappAICostruisci.aggiornaGate();
    assert.equal($('#mp-chi')[0], classe);
    w.MappAICreaOutput.scelta = () => 'differenziazione';
    w.MappAICostruisci.aggiornaGate();
    assert.equal($('main').html(), prima);
    assert.equal($('#mp-disc')[0], materia);
});

test('il click su Genera segue la modalità attiva; formato e ridisegno conservano il turno', () => {
    const azioni = [], eventi = {}, gesti = {};
    let output = 'materiali-chat';
    const classe = { id: 'seconda', name: '2ª media' };
    const bento = { addEventListener: (tipo, fn) => { gesti[tipo] = fn; }, querySelectorAll: () => [],
        querySelector: () => null, classList: { toggle() {} } };
    const genera = { id: 'mn-genera', closest() { return this; }, classList: { toggle() {} },
        querySelector: () => null, setAttribute() {} };
    const campi = {
        'generation-details-card': { appendChild: b => { campi[b.id] = b; } }, 'mn-genera': genera,
        'mp-chi': { value: 'c:seconda' }, 'mp-disc': { value: 'Scienze' },
        'mn-chat-formato': { id: 'mn-chat-formato', value: 'mc', closest: () => true }, 'mn-chat-materiali-host': {}
    };
    const document = { readyState: 'loading', getElementById: id => campi[id], createElement: () => bento,
        querySelector: () => null, querySelectorAll: () => [], addEventListener: (tipo, fn) => { eventi[tipo] = fn; } };
    const w = { document, console, setTimeout() {}, MappAIBento: require('../public/js/mappai-bento-composizione.js'),
        MappAICreaOutput: { scelta: () => output },
        MappAIClasses: { get: () => classe, list: () => [classe], disciplineChoices: () => ['Scienze'] },
        MappAIChatMateriali: { mount: host => { assert.equal(host, campi['mn-chat-materiali-host']); azioni.push('monta'); },
            contextChanged: () => azioni.push('reset'), generate: () => azioni.push('chat'),
            refresh: () => azioni.push('formato') },
        MappAIPipeline: { _startFromModal: () => azioni.push('pipeline'), _hasOutputNow: () => true },
        MappAIPercorsoLettura: { creationStatus: () => { azioni.push('stato lettura'); return null; } },
        setMultiPassMode: () => azioni.push('multi-pass') };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(fs.readFileSync(require.resolve('../public/js/mappai-costruisci-manifesto.js'), 'utf8'), w);
    w.MappAICostruisci.montaBento();
    assert.match(bento.innerHTML, /id="mn-chat-materiali-host"/);
    const $ = require('cheerio').load(bento.innerHTML);
    assert.equal($('.mn-materiali-chat > h2').text(), 'Materiale da generare');
    assert.equal($('label[for="mn-chat-formato"] .sr-only').text(), 'Formato');
    assert.ok($('[data-sposta="#btn-src-doc"]').hasClass('mn-fonte-generica'));
    assert.ok(!$('[data-sposta="#mn-output-campo"]').hasClass('mn-fonte-generica'));
    assert.deepEqual($('#mn-chat-formato option').map((_i, el) => $(el).attr('value')).get(), ['mc', 'tf', 'flashcards', 'open', 'summary']);
    gesti.click({ target: genera });
    campi['mn-chat-formato'].value = 'open';
    gesti.change({ target: campi['mn-chat-formato'] });
    w.MappAICostruisci.aggiornaGate();
    assert.deepEqual(azioni, ['monta', 'chat', 'formato']);
    campi['mp-disc'].value = 'Storia';
    w.MappAICostruisci.aggiornaGate();
    assert.deepEqual(azioni, ['monta', 'chat', 'formato', 'reset']);
    output = 'differenziazione';
    eventi['mappai-crea-output-changed']();
    gesti.click({ target: genera });
    assert.equal(azioni.filter(a => a === 'reset').length, 1, 'cambiare output conserva la conversazione del contesto');
    assert.equal(azioni.filter(a => a === 'chat').length, 1);
    assert.equal(azioni.at(-1), 'pipeline');
});
