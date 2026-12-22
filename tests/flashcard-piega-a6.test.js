'use strict';
/**
 * Packet 0133 — le flashcard «A6 piegata» (Giacomo, 27/10/2026: «è sempre un formato pieghevole ma ha le dimensioni della card
 * della modalità fronte retro […] pressapoco un formato A5 che si piega per avere delle cards in A6»).
 * Su un A4 a una faccia due coppie: la domanda a sinistra, la risposta a destra, ogni metà grande come la carta del «2 facce».
 * Si taglia attorno alla coppia, si piega sulla linea in mezzo con la stampa fuori.
 * Le prove: la geometria (pura), il foglio col jsPDF finto (stesso banco dello 0128), le due forme di oggi invariate
 * (impronta presa su `4cad5273` prima del codice), il nome del file (D2), l'editor (D3) e la riga del mazzo in ELABORA (D4).
 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const JS = (f) => fs.readFileSync(path.join(ROOT, 'public/js', f), 'utf8');
const PT2MM = 25.4 / 72;

/* ── il jsPDF finto dello 0128, ridotto: registra ciò che si disegna, misura come Courier (0,6 em) ── */
function r3(v) { return typeof v === 'number' ? Math.round(v * 1000) / 1000 : v; }
const r3a = (a) => Array.from(a || []).map((x) => (Array.isArray(x) ? x.map(r3) : r3(x)));
function jsPDFFinto() {
    class Doc {
        constructor(opz) {
            this.ops = [['new', opz && opz.orientation, opz && opz.format]];
            this.st = { font: '', stile: '', fs: 16, testo: [], tratto: [], fondo: [], spessore: 0, dash: [], cs: 0, ctm: null, gs: '' };
            this.pila = []; this.pages = 1;
            const self = this;
            this.internal = { scaleFactor: 72 / 25.4, pageSize: { getWidth() { return 210; }, getHeight() { return 297; } } };
            this.Matrix = function (a, b, c, d, e, f) { this.m = [a, b, c, d, e, f].map(r3); };
            this.GState = function (g) { this.o = g; };
            return new Proxy(this, {
                get(t, k) {
                    if (k in t || typeof k === 'symbol') return t[k];
                    return (...a) => { t.ops.push([k].concat(r3a(a))); return self; };
                }
            });
        }
        segno() { const s = this.st; return [s.tratto, s.spessore, s.dash, s.fondo, s.gs]; }
        setFont(n, st) { this.st.font = n; this.st.stile = st || 'normal'; return this; }
        setFontSize(pt) { this.st.fs = pt; return this; }
        getFontSize() { return this.st.fs; }
        setCharSpace(v) { this.st.cs = r3(v); return this; }
        setTextColor() { this.st.testo = r3a(arguments); return this; }
        setDrawColor() { this.st.tratto = r3a(arguments); return this; }
        setFillColor() { this.st.fondo = r3a(arguments); return this; }
        setLineWidth(w) { this.st.spessore = r3(w); return this; }
        setLineDashPattern(d, f) { this.st.dash = [r3a(d), r3(f)]; return this; }
        line() { this.ops.push(['line'].concat(r3a(arguments), [this.segno()])); return this; }
        rect() { this.ops.push(['rect'].concat(r3a(arguments), [this.segno()])); return this; }
        roundedRect() { this.ops.push(['roundedRect'].concat(r3a(arguments), [this.segno()])); return this; }
        text(t, x, y, opz) {
            const s = this.st;
            this.ops.push(['text', Array.isArray(t) ? t.join('\n') : t, r3(x), r3(y), opz ? JSON.stringify(opz) : '', [s.font, s.stile, s.fs, s.testo, s.cs, s.ctm, s.gs]]);
            return this;
        }
        addPage() { this.pages++; this.ops.push(['addPage'].concat(r3a(arguments))); return this; }
        getNumberOfPages() { return this.pages; }
        getTextWidth(t) { return String(t).length * 0.6 * this.st.fs * PT2MM; }
        saveGraphicsState() { this.pila.push(this.st.ctm); return this; }
        restoreGraphicsState() { this.st.ctm = this.pila.length ? this.pila.pop() : null; return this; }
        setCurrentTransformationMatrix(m) { this.st.ctm = m.m || null; return this; }
        setGState(g) { this.st.gs = JSON.stringify(g.o); return this; }
        addFileToVFS() { return this; }
        addFont() { return this; }
        output() { return 'data:application/pdf;base64,' + Buffer.from(JSON.stringify(this.ops)).toString('base64'); }
        save(n) { this.ops.push(['save-file', n]); return this; }
    }
    return Doc;
}
function contesto(store) {
    const mem = new Map(Object.entries(store || {}));
    const ctx = {
        console: { log() { }, warn() { }, error() { } },
        localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
        showToast() { }, showAlert() { },
        t: (k, f) => f,
        cleanLabel: (s) => String(s || '').replace(/[*_#]/g, '').trim(),
        document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        jspdf: { jsPDF: jsPDFFinto() },
        appState: { db: { nodes: [], links: [] }, rootNodeLabel: '' },
        setTimeout, clearTimeout
    };
    ctx.window = ctx; ctx.self = ctx;
    vm.createContext(ctx);
    ['mappai-files-core.js', 'mappai-pipeline-core.js', 'mappai-print-layout.js', 'mappai-docedit-core.js', 'mappai-nodesheet-core.js', 'mappai-quiz-print.js', 'mappai-print-dossier.js']
        .forEach((f) => vm.runInContext(JS(f), ctx, { filename: f }));
    return ctx;
}
async function foglio(ctx, items, extra) {
    const r = await ctx.printFlashcardSheet(Object.assign({ items, title: 'La carta', mapName: 'La carta', toDisk: {} }, extra || {}));
    assert.ok(r && r.ok && r.base64, 'il foglio esce: ' + JSON.stringify(r && { ok: r.ok, error: r.error }));
    return { r, ops: JSON.parse(Buffer.from(String(r.base64).replace(/^data:[^,]*,/, ''), 'base64').toString('utf8')) };
}
const impronta = (ops) => crypto.createHash('sha256').update(JSON.stringify(ops)).digest('hex').slice(0, 16);
function pagine(ops) {
    const out = [[]];
    ops.forEach((o) => { if (o[0] === 'addPage') out.push([]); else out[out.length - 1].push(o); });
    return out;
}
const dentro = (b, x, y) => x >= b.x - 0.01 && x <= b.x + b.w + 0.01 && y >= b.y - 0.01 && y <= b.y + b.h + 0.01;

const CORTE = [
    { question: 'Che cos\'è la fotosintesi?', answer: 'Il modo in cui le piante fanno gli zuccheri con la luce.' },
    { question: 'Dove avviene?', answer: 'Nei cloroplasti delle foglie.' },
    { question: 'Che cosa assorbe la clorofilla?', answer: 'La luce rossa e la luce blu.' },
    { question: 'Che gas esce dalle foglie?', answer: 'L\'ossigeno.' },
    { question: 'Che cosa entra dagli stomi?', answer: 'L\'anidride carbonica.', explanation: 'Gli stomi si aprono e si chiudono.' }
];
const LUNGHE = [
    {
        question: 'Perché la Svizzera, pur essendo circondata da Stati in guerra fra il 1939 e il 1945, riuscì a mantenere formalmente la propria neutralità armata?',
        answer: 'La neutralità fu mantenuta grazie a una combinazione di deterrenza militare e di concessioni economiche. Il generale Guisan concentrò l\'esercito nel Réduit alpino, rendendo un\'eventuale invasione lunga e costosa per chiunque.',
        explanation: 'Il prezzo furono le forniture industriali e i transiti ferroviari concessi all\'Asse attraverso il Gottardo e il Sempione.'
    },
    { question: 'Che cosa fu il Réduit alpino?', answer: 'La fortificazione delle Alpi in cui Guisan concentrò l\'esercito nel luglio del 1940, dopo la caduta della Francia.', explanation: 'Fu annunciato al Rütli il 25 luglio 1940.' },
    { question: 'Chi guidò l\'esercito svizzero?', answer: 'Il generale Henri Guisan.' }
];
const MOSTRO = { question: 'Una domanda volutamente lunghissima. '.repeat(14).trim(), answer: 'Una risposta altrettanto lunga, che non può stare a nessun corpo leggibile. '.repeat(4).trim() };

/* ── la geometria ─────────────────────────────────────────────────────────── */
test('geometria: due coppie per A4, la domanda a sinistra e la risposta a destra grandi come la carta del «2 facce»', () => {
    const PL = contesto().MappAIPrintLayout;
    assert.strictEqual(PL.FORMA_A6, 'piega-a6', 'il nome della forma, uno solo');
    const G = PL.flashGeom();
    const C = PL.coppieA6(G);
    assert.strictEqual(C.length, 2, 'due coppie per foglio');
    C.forEach((c, r) => {
        assert.strictEqual(c.q.w, G.cardW); assert.strictEqual(c.a.w, G.cardW);
        assert.strictEqual(c.q.h, G.cardH); assert.strictEqual(c.a.h, G.cardH);
        assert.strictEqual(c.q.y, c.a.y, 'domanda e risposta sulla stessa riga');
        assert.ok(c.q.x + c.q.w <= c.a.x, 'la domanda a sinistra');
        /* la piega fra le due caselle, verticale (il lato lungo della carta), e un poco fuori dalla coppia per prenderla a occhio */
        assert.strictEqual(c.piega.x1, c.piega.x2, 'piega verticale');
        assert.ok(c.piega.x1 >= c.q.x + c.q.w && c.piega.x1 <= c.a.x, 'la piega sta fra le caselle');
        assert.ok(Math.abs((c.piega.x1 - c.q.x) - (c.a.x + c.a.w - c.piega.x1)) < 0.01, 'le due metà uguali');
        assert.ok(c.piega.y1 < c.q.y && c.piega.y2 > c.q.y + c.q.h, 'la piega esce un poco sopra e sotto');
        /* il taglio attorno alla coppia */
        assert.deepStrictEqual([c.taglio.x, c.taglio.y, c.taglio.h], [c.q.x, c.q.y, c.q.h]);
        assert.ok(Math.abs(c.taglio.x + c.taglio.w - (c.a.x + c.a.w)) < 0.01, 'il taglio arriva in fondo alla risposta');
        assert.strictEqual(c.row, r);
    });
    assert.ok(C[0].taglio.y + C[0].taglio.h <= C[1].taglio.y, 'le coppie non si sovrappongono');
    const ap = C[0].taglio.w;
    assert.ok(ap > 185 && ap < 195 && G.cardH > 128 && G.cardH < 138, 'aperta circa un A5 (' + ap + ' × ' + G.cardH + ' mm)');
});

/* ── il foglio ────────────────────────────────────────────────────────────── */
test('foglio: ⌈n / 2⌉ pagine A4 in piedi, la domanda nella casella di sinistra e la risposta in quella di destra', async () => {
    const ctx = contesto();
    const PL = ctx.MappAIPrintLayout, G = PL.flashGeom(), C = PL.coppieA6(G);
    const { ops } = await foglio(ctx, CORTE, { forma: 'piega-a6' });
    assert.deepStrictEqual(ops[0].slice(1), ['portrait', 'a4']);
    const pp = pagine(ops);
    assert.strictEqual(pp.length, 3, '5 carte → 3 pagine (e non 2, come il pieghevole a 4 per foglio)');
    const testi = (pg) => pg.filter((o) => o[0] === 'text');
    CORTE.forEach((it, i) => {
        const pg = pp[Math.floor(i / 2)], c = C[i % 2];
        const parola = (s) => s.split(' ').filter((w) => w.length > 3)[0];
        const q = testi(pg).find((o) => String(o[1]).indexOf(parola(it.question)) >= 0 && o[5][1] === 'bold');
        const a = testi(pg).find((o) => String(o[1]).indexOf(parola(it.answer)) >= 0 && o[5][1] !== 'bold');
        assert.ok(q && dentro(c.q, q[2], q[3]), 'carta ' + (i + 1) + ': la domanda a sinistra');
        assert.ok(a && dentro(c.a, a[2], a[3]), 'carta ' + (i + 1) + ': la risposta a destra');
        /* la risposta col margine `safe` del retro rifinito */
        assert.ok(a[2] >= c.a.x + G.card.padX + G.safe - 0.01, 'la risposta rientra di padX + safe');
    });
    /* la testata anche sulla metà della risposta: la carta piegata si riconosce dai due lati */
    const radice = testi(pp[0]).filter((o) => String(o[1]) === 'LA CARTA');
    assert.strictEqual(radice.length, 4, 'la testata su domanda e risposta delle due coppie');
    /* il fondo verde della risposta, uno per carta */
    const verde = pp[0].filter((o) => o[0] === 'rect' && o[5] === 'F');
    assert.strictEqual(verde.length, 2, 'un fondo per risposta');
    verde.forEach((o, r) => assert.ok(o[1] <= C[r].a.x && Math.abs(o[1] + o[3] - (C[r].a.x + C[r].a.w)) < 0.01, 'il fondo copre la metà destra fino alla piega'));
});

test('foglio: un contorno di taglio per coppia (nessun taglio sulla piega), la piega tratteggiata, la nota in testa', async () => {
    const ctx = contesto();
    const PL = ctx.MappAIPrintLayout, G = PL.flashGeom(), C = PL.coppieA6(G);
    const { ops } = await foglio(ctx, CORTE.slice(0, 3), { forma: 'piega-a6' });
    const pp = pagine(ops);
    const bordi = pp[0].filter((o) => o[0] === 'roundedRect');
    assert.strictEqual(bordi.length, 2, 'due contorni, uno per coppia: la domanda non ha un bordo suo');
    bordi.forEach((o, r) => assert.deepStrictEqual(o.slice(1, 5), [C[r].taglio.x, C[r].taglio.y, C[r].taglio.w, C[r].taglio.h]));
    assert.strictEqual(pagine(ops)[1].filter((o) => o[0] === 'roundedRect').length, 1, 'l\'ultima pagina: solo la coppia che c\'è');
    const pieghe = pp[0].filter((o) => o[0] === 'line' && o[1] === o[3]);
    assert.strictEqual(pieghe.length, 2, 'una piega per coppia');
    pieghe.forEach((o, r) => {
        assert.deepStrictEqual(o.slice(1, 5), [C[r].piega.x1, C[r].piega.y1, C[r].piega.x2, C[r].piega.y2]);
        assert.ok(o[5][2][0].length > 0, 'tratteggiata');
    });
    const nota = pp[0].filter((o) => o[0] === 'text' && o[3] < G.marginY).map((o) => o[1]).join(' ');
    assert.ok(/100\s?%/.test(nota) && /pieg/i.test(nota) && /fuori|estern/i.test(nota), 'in testa: scala 100% e piega con la stampa fuori — «' + nota + '»');
    assert.ok(pagine(ops)[1].some((o) => o[0] === 'text' && o[3] < G.marginY), 'la nota su ogni pagina');
    /* nessuna linea di taglio a griglia, nessun crocino, nessuna pagina del retro */
    assert.strictEqual(pp.length, 2);
});

test('foglio: gli stessi corpi del «2 facce» (le stesse soglie); la carta troppo lunga esce più piccola, con l\'avviso', async () => {
    const ctx = contesto();
    const corpi = (ops) => ops.filter((o) => o[0] === 'text' && o[5][1] === 'bold' && o[1] !== String(o[1]).toUpperCase()).map((o) => o[5][2]);
    const a6 = await foglio(ctx, LUNGHE, { forma: 'piega-a6' });
    const fr = await foglio(ctx, LUNGHE, { backside: true });
    assert.deepStrictEqual([...new Set(corpi(a6.ops))], [...new Set(corpi(fr.ops))], 'il corpo della domanda è quello del fronte e retro');
    const ENORME = { question: MOSTRO.question + ' ' + MOSTRO.question, answer: MOSTRO.answer + ' ' + MOSTRO.answer + ' ' + MOSTRO.answer };
    const m = await foglio(ctx, LUNGHE.concat([ENORME]), { forma: 'piega-a6' });
    const mf = await foglio(ctx, LUNGHE.concat([ENORME]), { backside: true });
    assert.deepStrictEqual(m.r.avvisi.sotto, mf.r.avvisi.sotto, 'le stesse carte sotto il minimo del fronte e retro');
    assert.ok(m.r.avvisi && m.r.avvisi.sotto.indexOf(3) >= 0, 'la carta lunga è sotto il corpo uniforme');
    assert.ok(/accorcia/i.test(m.r.avvisi.consiglio), 'il consiglio è accorciare (la domanda ha già tutta la metà)');
});

test('foglio: la forma vince sul fronte e retro (l\'editor manda anche `backside`), e l\'interruttore del retro di prima non la tocca', async () => {
    const ctx = contesto();
    const base = impronta((await foglio(ctx, CORTE, { forma: 'piega-a6' })).ops);
    assert.strictEqual(impronta((await foglio(ctx, CORTE, { forma: 'piega-a6', backside: true, lato: 'corto' })).ops), base);
    assert.strictEqual(impronta((await foglio(contesto({ mappai_fronte_retro_rifinito: '0' }), CORTE, { forma: 'piega-a6' })).ops), base);
});

test('foglio: senza nome scelto il file dice la forma (D2); col nome scelto vale quello', async () => {
    const ctx = contesto();
    const r1 = await ctx.printFlashcardSheet({ items: CORTE, title: 'La carta', forma: 'piega-a6', toDisk: {} });
    assert.strictEqual(r1.fileName, 'Flashcard-La carta-2x2v-A6 piegata.pdf');
    const r2 = await ctx.printFlashcardSheet({ items: CORTE, title: 'La carta', forma: 'piega-a6', fileName: 'Flashcard-La carta-A6 piegata - TM Sans.pdf', toDisk: {} });
    assert.strictEqual(r2.fileName, 'Flashcard-La carta-A6 piegata - TM Sans.pdf');
    const r3 = await ctx.printFlashcardSheet({ items: CORTE, title: 'La carta', toDisk: {} });
    assert.strictEqual(r3.fileName, 'Flashcard-La carta-2x2v.pdf', 'le altre forme come oggi');
});

/* Il pieghevole conserva l'impronta di 4cad5273 (29/10).
   Il fronte-retro rifinito include il rientro della testatina anteriore del 6/12. */
const IMPRONTE = {
    'una corte': 'f31d4ebc54cd3245',
    'una lunghe': 'bde053bda4c21ece',
    'una mostro': '2957f1f3e8688616',
    'due corte': '64bbe28b7eeafe85',
    'due lunghe': '4ce175b2f3172c48',
    'due corto': '251139ef7102b0da',
    'due mostro': 'd06ba8bc1cc46ee8',
    'una griglia': '5b7f1a1c7197794f'
};
async function oggi() {
    const ctx = contesto();
    const i = async (items, extra) => impronta((await foglio(ctx, items, extra)).ops);
    return {
        'una corte': await i(CORTE),
        'una lunghe': await i(LUNGHE),
        'una mostro': await i(LUNGHE.concat([MOSTRO])),
        'due corte': await i(CORTE, { backside: true }),
        'due lunghe': await i(LUNGHE, { backside: true }),
        'due corto': await i(CORTE, { backside: true, lato: 'corto' }),
        'due mostro': await i(LUNGHE.concat([MOSTRO]), { backside: true }),
        'una griglia': await i(CORTE, { bg: 'grid' })
    };
}
test('impronte del pieghevole e del fronte-retro con testatine allineate', async () => {
    const ora = await oggi();
    if (process.env.MAPPAI_IMPRONTE_0133) console.log(JSON.stringify(ora, null, 4));
    assert.deepStrictEqual(ora, IMPRONTE);
});

/* ── il nome del file (D2) ────────────────────────────────────────────────── */
test('nome: «Flashcard-<mappa>-A6 piegata - <carattere>.pdf»; i nomi di oggi uguali, anche dalla strada di prima', () => {
    const PC = contesto().MappAIPipelineCore;
    assert.strictEqual(PC.DETTAGLIO_A6, 'A6 piegata');
    assert.strictEqual(PC.buildFileName('flashcards', null, false, { mappa: 'La carta', dettaglio: PC.DETTAGLIO_A6, font: 'TM Sans' }), 'Flashcard-La carta-A6 piegata - TM Sans.pdf');
    assert.strictEqual(PC.buildFileName('flashcards', null, false, { mappa: 'La carta', dettaglio: PC.DETTAGLIO_A6, nome: 'ripasso', font: 'TM Sans' }), 'Flashcard-La carta-A6 piegata-ripasso - TM Sans.pdf');
    assert.strictEqual(PC.buildFileName('flashcards', null, false, { mappa: 'La carta', font: 'TM Sans' }), 'Flashcard-La carta - TM Sans.pdf');
    assert.strictEqual(PC.buildFileName('flashcards', null, false, { mappa: 'La carta', nome: 'ripasso', font: '' }), 'Flashcard-La carta-ripasso.pdf');
    /* la strada di prima (un `label` senza `opts.mappa`): il label resta il nome della mappa, non diventa un dettaglio */
    assert.strictEqual(PC.buildFileName('flashcards', 'La carta', false, { font: '' }), 'Flashcard-La carta.pdf');
    /* i quiz non prendono un dettaglio */
    assert.strictEqual(PC.buildFileName('quiz_mc', null, false, { mappa: 'La carta', dettaglio: 'X', font: '' }), 'Quiz-MC-La carta.pdf');
});

/* ── l'editor (D3) ────────────────────────────────────────────────────────── */
function editorVero(set, store) {
    const el = () => ({ style: {}, setAttribute() { }, appendChild() { }, addEventListener() { }, classList: { add() { }, remove() { } }, querySelector: () => null, querySelectorAll: () => [] });
    const mem = new Map(Object.entries(store || {}));
    const ctx = {
        console: { log() { }, warn() { }, error() { } },
        localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
        t: (k, f) => f, showToast() { },
        document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => el(), addEventListener() { }, dispatchEvent() { },
            head: { appendChild() { } }, body: el(), documentElement: el() },
        navigator: { language: 'it' }, setTimeout, clearTimeout, getComputedStyle: () => ({}), CustomEvent: function () { },
        appState: { db: { nodes: [{ id: 'r', level: 0, label: 'La carta' }], links: [], studySets: [JSON.parse(JSON.stringify(set))] }, rootNodeLabel: 'La carta', activeVaultPath: '/v' }
    };
    ctx.window = ctx; ctx.self = ctx; vm.createContext(ctx);
    ['mappai-files-core.js', 'mappai-pipeline-core.js', 'mappai-font-core.js', 'mappai-clona-core.js', 'mappai-print-layout.js', 'mappai-nodesheet-core.js', 'mappai-doc-head.js',
        'mappai-docedit-core.js', 'mappai-doc-editor.js'].forEach((f) => vm.runInContext(JS(f), ctx, { filename: f }));
    ctx.MappAIPipelineCore.setFontEtichetta('Space Mono');
    const scritti = [], opzioni = [];
    ctx.MappAIModal = { open(sc) { const v = sc.sezioni[0].campi[0].valore; return Promise.resolve({ azione: 'si', valori: { nome: v } }); } };
    ctx.electronAPI = { vaultMaterialsList: async () => ({ ok: true, files: [] }), saveVaultFile: async (o) => { scritti.push(o.relPath); return { ok: true }; } };
    ctx.printFlashcardSheet = async (o) => { opzioni.push(JSON.parse(JSON.stringify(o))); return { ok: true, base64: 'data:x' }; };
    return { ctx, scritti, opzioni, mem };
}
const MAZZO = { id: 's1', title: 'La carta — Flashcard', mode: 'flashcard', items: [{ front: 'A?', back: 'a' }, { front: 'B?', back: 'b' }] };

test('editor: «A6 piegata» manda al foglio la forma, e il PDF porta «A6 piegata» nel nome', async () => {
    const e = editorVero(MAZZO, { mappai_flash_facce: 'a6' });
    e.ctx.MappAIDocEditor.openSet('s1');
    await e.ctx.MappAIDocEditor.creaPdf();
    assert.deepStrictEqual(e.scritti, ['Materiale Studio/Flashcard-La carta-A6 piegata - Space Mono.pdf']);
    assert.strictEqual(e.opzioni[0].forma, 'piega-a6');
    /* `backside` resta quello del «2 facce» (le soglie sono le sue): la forma vince nel foglio, provato qui sotto */
    assert.strictEqual(e.opzioni[0].fileName, 'Flashcard-La carta-A6 piegata - Space Mono.pdf');
    /* le altre due forme: il nome e le opzioni di oggi */
    for (const [v, back] of [['1', false], ['2', true]]) {
        const o = editorVero(MAZZO, { mappai_flash_facce: v });
        o.ctx.MappAIDocEditor.openSet('s1');
        await o.ctx.MappAIDocEditor.creaPdf();
        assert.deepStrictEqual(o.scritti, ['Materiale Studio/Flashcard-La carta - Space Mono.pdf'], v + ' faccia/e: il nome di oggi');
        assert.strictEqual(o.opzioni[0].backside, back);
        assert.ok(!o.opzioni[0].forma, 'nessuna forma: il foglio di oggi');
    }
});

test('editor: la forma si salva nel mazzo («Ogni mazzo i suoi»), e un mazzo «A6 piegata» la riporta', async () => {
    const e = editorVero(MAZZO, { mappai_flash_facce: '1' });
    e.ctx.MappAIDocEditor.openSet('s1');
    e.ctx.MappAIDocEditor.setFacce('a6');
    assert.strictEqual(e.mem.get('mappai_flash_facce'), 'a6', 'ricordata sul computer del docente');
    await e.ctx.MappAIDocEditor.creaPdf();
    assert.strictEqual(e.opzioni[0].forma, 'piega-a6');
    const salvato = e.ctx.appState.db.studySets[0];
    assert.strictEqual(salvato.tipografia && salvato.tipografia.facce, 'a6', 'nel mazzo');
    const m = editorVero(Object.assign({}, MAZZO, { tipografia: { facce: 'a6' } }), { mappai_flash_facce: '2' });
    m.ctx.MappAIDocEditor.openSet('s1');
    await m.ctx.MappAIDocEditor.creaPdf();
    assert.strictEqual(m.opzioni[0].forma, 'piega-a6', 'il mazzo vince sull\'ultima scelta');
    assert.strictEqual(m.mem.get('mappai_flash_facce'), 'a6');
    /* di nuovo «2 facce» */
    m.ctx.MappAIDocEditor.setFacce(2);
    await m.ctx.MappAIDocEditor.creaPdf();
    assert.strictEqual(m.opzioni[1].backside, true);
    assert.ok(!m.opzioni[1].forma);
});

test('editor: la terza voce di «Facce», l\'anteprima con la piega, le soglie del «2 facce», la finestra senza retro né lato né prova', () => {
    const src = JS('mappai-doc-editor.js');
    assert.match(src, /_menuScelta\('de-fc-facce'[\s\S]*?\['1',[\s\S]*?\['2',[\s\S]*?\['a6',/);
    assert.ok(src.includes("t('de_facce_3', 'A6 piegata')") && src.includes("t('de_facce_3d', 'domanda e risposta affiancate')"), 'nome e sottotitolo della D3');
    /* le soglie e i corpi: `_flashBack` vale anche per «A6 piegata» (la domanda ha tutta la metà) */
    assert.ok(/_flashBack = \(n === 2 \|\| n === 'a6'\)/.test(src), 'le soglie del «2 facce»');
    /* l'anteprima: fronte e retro affiancati, la coppia unita e la piega */
    const p = src.slice(src.indexOf('    function _flashPreview('), src.indexOf('\n    function setFacce('));
    assert.ok(src.includes("isFlash ? ' flash' + (_flashA6 ? ' a6' : '')"), 'il foglio «A6 piegata» si riconosce');
    assert.ok(/\.de-sheet\.a6 \.de-fc-coppia \{[^}]*gap:0/.test(src), 'senza spazio fra le metà');
    assert.ok(p.includes("q: bordo + 'border-right:' + piega") && p.includes("a: bordo + 'border-left-color:transparent;") && p.includes("PL.A6_PIEGA.color"), 'il taglio fuori, la piega in mezzo');
    assert.ok(p.includes("G.colors.back, 'a')") && p.includes("domanda(it, i, pc) + '</div>', '', 'q')"), 'le due metà della coppia');
    /* la finestra «Foglio flashcard»: in «A6 piegata» niente pagina retro, lato, foglio di prova */
    const f = src.slice(src.indexOf('    function openFlashModal('), src.indexOf('// ── LA VOCE NATURALE NELL\'HTML'));
    assert.ok(/if \(_flashA6\) \{/.test(f), 'un ramo per la forma');
    const ramo = f.slice(f.indexOf('if (_flashA6) {'), f.indexOf('\n        }\n', f.indexOf('if (_flashA6) {')));
    assert.ok(!/de-back|de-lato|de-prova/.test(ramo), 'senza le scelte del fronte e retro');
    assert.ok(ramo.includes('printFlashcardSheet(_flashOpzioni(nome))'), 'e stampa la forma');
    /* la chiave inglese, solo lì */
    const en = fs.readFileSync(path.join(ROOT, 'public/traduzioni/en_translations.js'), 'utf8');
    ['de_facce_3', 'de_facce_3d', 'de_flash_a6_sub', 'fc_a6_nota'].forEach((k) => assert.ok(new RegExp('\\b' + k + ':').test(en), 'en: ' + k));
});

/* ── la riga del mazzo in ELABORA (D4) ────────────────────────────────────── */
function consoleVera(sets, disco) {
    const g = {
        console: { log() { }, info() { }, warn() { }, error() { } },
        localStorage: { getItem: () => null, setItem() { }, removeItem() { } },
        sessionStorage: { getItem: () => null, setItem() { }, removeItem() { } },
        setTimeout, clearTimeout,
        appState: { sources: [], rootNodeLabel: 'La carta', activeVaultPath: '/prova/vault', db: { nodes: [{ id: 'r', label: 'La carta', level: 0 }], links: [], studySets: sets } }
    };
    g.electronAPI = { vaultMaterialsList: async () => ({ ok: true, files: disco }) };
    g.window = g;
    const ctx = vm.createContext(g);
    ['mappai-files-core.js', 'mappai-pipeline-core.js', 'mappai-docedit-core.js', 'mappai-clona-core.js', 'mappai-elabora-console.js'].forEach((f) => vm.runInContext(JS(f), ctx));
    return g;
}
async function rigaDel(sets, disco, id) {
    const g = consoleVera(sets, disco);
    g.MappAIElaboraConsole.materiali();
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    return JSON.parse(JSON.stringify(g.MappAIElaboraConsole.materiali())).find((m) => m.id === 'set:' + id) || {};
}
const FC = { id: 'fc', title: 'La carta — Flashcard', mode: 'flashcard', date: '2026-10-29', items: [{ front: 'A?', back: 'a' }] };
const COPIA = { id: 'fc2', title: 'Flashcard - ripasso', mode: 'flashcard', clone: 'ripasso', date: '2026-10-29', items: [{ front: 'B?', back: 'b' }] };
const file = (n, t) => ({ name: n, relPath: 'Materiale Studio/' + n, mtime: t });

test('ELABORA (D4): la riga del mazzo aggancia il file «A6 piegata» quando è il più recente, e quello di oggi quando lo è lui', async () => {
    const a6 = file('Flashcard-La carta-A6 piegata.pdf', 20), uno = file('Flashcard-La carta.pdf', 10);
    assert.strictEqual((await rigaDel([FC], [uno, a6], 'fc')).relPath, a6.relPath, 'l\'ultimo scritto è l\'A6');
    assert.strictEqual((await rigaDel([FC], [file('Flashcard-La carta-A6 piegata.pdf', 5), uno], 'fc')).relPath, uno.relPath, 'l\'ultimo scritto è il pieghevole di oggi');
    assert.strictEqual((await rigaDel([FC], [a6], 'fc')).relPath, a6.relPath, 'c\'è solo l\'A6');
    assert.strictEqual((await rigaDel([FC], [uno], 'fc')).relPath, uno.relPath, 'senza A6: come oggi');
    /* la copia del mazzo: il suo «A6 piegata», non quello dell'originale */
    const a6c = file('Flashcard-La carta-A6 piegata-ripasso.pdf', 30);
    assert.strictEqual((await rigaDel([FC, COPIA], [a6, a6c], 'fc2')).relPath, a6c.relPath, 'la copia prende il suo');
    assert.strictEqual((await rigaDel([FC, COPIA], [a6, a6c], 'fc')).relPath, a6.relPath, 'l\'originale il suo');
});

test('index.html: il segno 0133 nel ?v= dei file cambiati', () => {
    const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
    ['traduzioni/en_translations.js', 'js/mappai-print-layout.js', 'js/mappai-pipeline-core.js', 'js/mappai-doc-editor.js', 'js/mappai-elabora-console.js', 'js/mappai-print-dossier.js']
        .forEach((f) => assert.ok(new RegExp('src="' + f.replace(/[.]/g, '\\.') + '\\?v=[^"]*-0133-1"').test(html), f));
});
