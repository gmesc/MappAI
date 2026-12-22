/* Prove dello 0079, lotto A — la scheda di un dossier si costruisce come la
   Sintesi. `buildAnalisiFonteHtml` (mappai-quiz-print.js) chiama il costruttore
   della sintesi (mappai-branch-synthesis.js) col testo di
   `MappAIVisioneCore.markdownDaScheda`, e ci cuce la sorgente `qp-scheda`
   (invariante 18): andata e ritorno con `schedaFromAnalisiHtml`, sia del
   documento nuovo sia del foglio di prima, che resta come ripiego.
   I due moduli girano nella STESSA sandbox, come nell'app (stesso `window`). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { load } = require('cheerio');

const VC = require('../public/js/mappai-visione-core.js');
const JS = f => fs.readFileSync(path.join(__dirname, '..', 'public', 'js', f), 'utf8');

/* `ls`: il localStorage finto (l'interruttore); `sintesi`: false = il costruttore
   della sintesi non è caricato, una funzione = un costruttore finto al suo posto. */
function sandbox({ ls = {}, sintesi = true } = {}) {
    const win = { MappAIVisioneCore: VC, MappAIDocBar: require('../public/js/mappai-doc-bar'), t: (_, f) => f };
    const box = {
        window: win, console: { log() {}, warn() {}, error() {} },
        appState: { db: { nodes: [], studySets: [] }, rootNodeLabel: 'Mappa di prova' },
        showToast() {}, cleanLabel: s => s,
        localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem() {} }
    };
    vm.createContext(box);
    vm.runInContext(JS('mappai-quiz-print.js'), box);
    if (sintesi === true) vm.runInContext(JS('mappai-branch-synthesis.js'), box);
    else if (typeof sintesi === 'function') win.MappAISynthesis = { buildHtml: sintesi };
    return win;
}

const SCHEDA = {
    titolo: 'Sottoscrivete al prestito', mime: 'image/jpeg', fotoB64: 'QUJDRA==',
    identita: { genere: 'Manifesto', data: '1917' },
    osservazione: { descrizione: 'Un soldato indica chi guarda.' },
    interpretazione: { finalita: 'Raccogliere denaro [1] per la *guerra*.' },
    critica: {}
};
/* La scheda riletta nasce nella sandbox (altri prototipi): si confronta dal JSON. */
const rilegge = (W, html) => JSON.parse(JSON.stringify(W.schedaFromAnalisiHtml(html)));
const OPTS = { mapName: 'Grande guerra', includeBar: false, classe: '3A', materia: 'Storia' };

// ── il documento nuovo ────────────────────────────────────────────────────────
test('acceso: la scheda esce dal costruttore della sintesi, col nome «Analisi della fonte»', () => {
    const W = sandbox();
    const html = W.buildAnalisiFonteHtml(SCHEDA, OPTS);
    const $ = load(html);
    assert.equal($('#ap-topbar').length, 1, 'la barra di lettura della sintesi');
    assert.equal($('.bs-body').length, 1);
    assert.equal($('title').text(), 'Analisi della fonte — Sottoscrivete al prestito');
    assert.equal($('#ap-doc-brand').text().trim(), 'MappAI · Analisi della fonte');
    assert.ok(!html.includes('Sintesi di ramo'), 'nessun «Sintesi di ramo»');
    assert.equal($('.bs-body h3').length, 3, 'tre blocchi pieni, il quarto vuoto non si stampa');
    assert.ok($('.bs-body h3').eq(2).text().includes('(interpretazione)'));
    assert.ok(html.includes('<strong>Finalità:</strong>'), 'un paragrafo «Etichetta: valore» per campo');
    assert.ok(html.includes('(1)') && html.includes('∗guerra∗'), '[n] e * neutralizzati');
    assert.equal($('.bs-fonte img').attr('src'), 'data:image/jpeg;base64,QUJDRA==', 'la foto in testa');
    assert.ok(/@media print\{\.ap-sec\{display:none !important\}\}/.test(html), 'i ▶ non vanno nel PDF');
    assert.ok(!/\.bs-fonte\{display:none\}/.test(html), 'senza fotoAccanto la foto si vede');
});

test('acceso: andata e ritorno della sorgente — la stessa scheda', () => {
    const W = sandbox();
    assert.deepEqual(rilegge(W, W.buildAnalisiFonteHtml(SCHEDA, OPTS)), SCHEDA);
});

test('acceso: valori con $\', $&, $$ e </script> tornano identici, e il documento esce senza KaTeX', () => {
    const W = sandbox();
    const sch = Object.assign({}, SCHEDA, {
        identita: { genere: 'Manifesto', titolo: 'Costa 5$ — prima $\' poi $& e $$ </script><b>' }
    });
    const html = W.buildAnalisiFonteHtml(sch, OPTS);
    assert.ok(html.includes('#ap-topbar') || load(html)('#ap-topbar').length === 1, 'strada nuova, non il ripiego');
    assert.deepEqual(rilegge(W, html), sch);
    assert.equal((html.match(/<\/body>/g) || []).length, 1, 'il </script> del valore non apre un body nuovo');
});

test('fotoAccanto: la foto si nasconde solo a schermo', () => {
    const W = sandbox();
    const html = W.buildAnalisiFonteHtml(SCHEDA, Object.assign({ fotoAccanto: true }, OPTS));
    assert.ok(/@media screen\{\.bs-fonte\{display:none\}\}/.test(html));
    assert.equal(load(html)('.bs-fonte img').length, 1, 'la foto resta nel documento: la stampa la porta');
});

test('sorgente e stile vanno prima dell\'ULTIMO </body> e dell\'ULTIMO </head>, anche se il documento ne ha due', () => {
    const W = sandbox({ sintesi: () => '<html><head><p>x</head> nel titolo</p></head><body><p>x</body> nel testo</p></body></html>' });
    const html = W.buildAnalisiFonteHtml(SCHEDA, OPTS);
    assert.ok(html.lastIndexOf('id="qp-scheda"') > html.indexOf('</body>'), 'dopo il primo </body>');
    assert.ok(html.indexOf('id="qp-scheda"') < html.lastIndexOf('</body>'), 'prima dell\'ultimo');
    assert.ok(html.indexOf('id="qp-scheda-stile"') > html.indexOf('</head>'), 'lo stile dopo il primo </head>');
    assert.ok(html.indexOf('id="qp-scheda-stile"') < html.lastIndexOf('</head>'), 'e prima dell\'ultimo');
    assert.deepEqual(rilegge(W, html), SCHEDA);
});

test('il nome del documento passa dal dizionario (in inglese «Source analysis»)', () => {
    const W = sandbox();
    W.t = (k, f) => (k === 'qp_tipo_analisi' ? 'Source analysis' : f);
    const $ = load(W.buildAnalisiFonteHtml(SCHEDA, OPTS));
    assert.equal($('title').text(), 'Source analysis — Sottoscrivete al prestito');
    assert.equal($('#ap-doc-brand').text().trim(), 'MappAI · Source analysis');
});

// ── il ripiego: il foglio di prima ───────────────────────────────────────────
function eFoglio(html) {
    return html.includes('#7c3aed') && !load(html)('#ap-topbar').length && !html.includes('class="bs-body"');
}
test('spento (mappai_scheda_sintesi = \'0\'): il foglio di prima, e la sorgente torna uguale', () => {
    const W = sandbox({ ls: { mappai_scheda_sintesi: '0' } });
    const html = W.buildAnalisiFonteHtml(SCHEDA, OPTS);
    assert.ok(eFoglio(html), 'foglio viola');
    assert.deepEqual(rilegge(W, html), SCHEDA);
});

test('senza il costruttore della sintesi, o se lancia: il foglio di prima', () => {
    const senza = sandbox({ sintesi: false });
    assert.ok(eFoglio(senza.buildAnalisiFonteHtml(SCHEDA, OPTS)));
    const lancia = sandbox({ sintesi: () => { throw new Error('KaTeX assente'); } });
    const html = lancia.buildAnalisiFonteHtml(SCHEDA, OPTS);
    assert.ok(eFoglio(html), 'un errore nella resa non perde il documento');
    assert.deepEqual(rilegge(lancia, html), SCHEDA);
});

test('un documento VECCHIO (il foglio di prima) si rilegge uguale con l\'interruttore acceso', () => {
    const vecchio = sandbox({ ls: { mappai_scheda_sintesi: '0' } }).buildAnalisiFonteHtml(SCHEDA, OPTS);
    assert.deepEqual(rilegge(sandbox(), vecchio), SCHEDA);
});

// ── il costruttore della sintesi: tipo, foto.src, «Aa» ────────────────────────
const SINTESI = { branchLabel: 'Il clima', mapName: 'Geografia', rawText: '## Uno\n\nTesto.', sourcesArr: [] };

test('la stampante della sintesi apre la stampa del documento corrente', () => {
    const W = sandbox();
    let richiesta;
    W.MappAIStudyExport = { openPrintable: (html, opts) => { richiesta = { html, opts }; } };
    W.MappAIBranchSynthesis.setData(SINTESI);
    W.printBranchSynthesis();
    assert.equal(richiesta.opts.autoPrint, true);
    assert.equal(load(richiesta.html)('.bs-body p').text(), 'Testo.');
});

test('la Sintesi di ramo e di mappa mantengono il titolo didattico e hanno una barra senza dicitura', () => {
    const W = sandbox();
    const $ = load(W.MappAISynthesis.buildHtml(SINTESI));
    assert.equal($('title').text(), 'Sintesi — Il clima');
    assert.equal($('.mm-dh__t').text(), 'Il clima');
    assert.equal($('#ap-doc-brand').length, 0);
    const intera = load(W.MappAISynthesis.buildHtml(Object.assign({ whole: true }, SINTESI)));
    assert.equal(intera('.mm-dh__t').text(), 'Il clima');
    assert.equal(intera('#ap-doc-brand').length, 0);
    assert.equal(intera('.bs-footer').length, 0);
    assert.ok(!intera('body').text().includes('MappAI by insegnai.ch'));
    const vuoto = load(W.MappAISynthesis.buildHtml(Object.assign({ tipo: '   ' }, SINTESI)));
    assert.equal(vuoto('title').text(), 'Sintesi — Il clima', 'un tipo vuoto non conta');
});

test('foto.src: entra per indirizzo, javascript: no (anche mascherato), b64 vince', () => {
    const W = sandbox();
    const img = foto => load(W.MappAISynthesis.buildHtml(Object.assign({ foto }, SINTESI)))('.bs-fonte img').attr('src') || null;
    assert.equal(img({ src: '../Allegati/foto "1".jpg' }), '../Allegati/foto "1".jpg');
    assert.equal(img({ src: 'javascript:alert(1)' }), null);
    assert.equal(img({ src: ' JavaScript:alert(1)' }), null);
    assert.equal(img({ src: 'java\nscript:alert(1)' }), null);
    assert.equal(img({ src: '\tjava\u0000script:alert(1)' }), null);
    assert.equal(img({ src: '   ' }), null);
    assert.equal(img({ b64: 'QUJD', src: 'blob:x' }), 'data:image/jpeg;base64,QUJD');
});

test('«Aa»: a schermo solo «Aa», la taglia nell\'aria-label e nel suggerimento, aggiornati al clic', () => {
    const W = sandbox();
    const html = W.MappAISynthesis.buildHtml(SINTESI);
    const b = load(html)('#ap-dys-btn');
    assert.equal(b.text(), 'Aa');
    assert.equal(b.attr('aria-pressed'), 'false');
    assert.equal(b.attr('aria-label'), 'Grandezza del testo: ×1');
    assert.ok(b.attr('title').startsWith('Grandezza del testo: ×1 — '));
    assert.ok(html.includes('["Grandezza del testo: ×1","Grandezza del testo: ×1,5","Grandezza del testo: ×2"]'), 'il ciclo ×1 · ×1,5 · ×2');
    assert.ok(/dysBtn\.setAttribute\('aria-label',DYS\[dysStep\]\); dysBtn\.title=DYS\[dysStep\]/.test(html), 'il clic aggiorna aria-label e title');
    assert.ok(!/dysBtn\.(textContent|innerText|innerHTML)\s*=/.test(html), 'il testo del bottone non cambia mai');
    assert.ok(!/Aa x1/.test(html), 'nessun «Aa x1»');
});

test('Evidenzia, Riga e Stampa hanno un’icona e un nome accessibile', () => {
    const W = sandbox();
    const html = W.MappAISynthesis.buildHtml(SINTESI);
    const $ = load(html);
    const hl = $('#ap-hl-btn'), riga = $('#ap-riga-btn'), pdf = $('.ap-print-btn');
    assert.equal(hl.text().trim(), '', 'Evidenzia: nessuna parola a schermo');
    assert.equal(riga.text().trim(), '', 'Riga: nessuna parola a schermo');
    assert.ok(hl.find('svg path').length === 2 && hl.html().includes('m9 11-6 6v3h9l3-3'), 'l\'icona highlighter');
    assert.ok(riga.find('svg path').length === 5 && riga.html().includes('M7 12h10'), 'l\'icona scan-line');
    assert.equal(hl.attr('aria-label'), 'Evidenzia: sì');
    assert.equal(riga.attr('aria-label'), 'Riga: no');
    assert.ok(hl.attr('title').startsWith('Evidenzia: sì — '));
    assert.equal(pdf.text().trim(), '');
    assert.equal(pdf.find('svg').length, 1);
    assert.equal(pdf.attr('aria-label'), 'Stampa');
    assert.equal(pdf.attr('title'), 'Stampa');
    assert.ok(!/Stampa \/ PDF/.test($('#ap-topbar').text()), 'nessun «Stampa / PDF» nella barra (i commenti del foglio di stile non contano)');
    assert.ok(/hlBtn\.setAttribute\('aria-label',HLB\[hlOn\?1:0\]\)/.test(html), 'Evidenzia: il clic aggiorna l\'aria-label');
    assert.ok(/btn\.setAttribute\('aria-label',ETI\[passo\]\)/.test(html), 'Riga: il clic aggiorna l\'aria-label');
    assert.ok(!/(hlBtn|btn)\.(textContent|innerText|innerHTML)\s*=\s*(HLB|ETI)/.test(html), 'il clic non sostituisce l\'icona con una parola');
    assert.ok(/#ap-topbar \.ap-cmd \.on \{ background:#eef2ff/.test(html), 'i comandi accesi della Sintesi usano il fondo attivo dell’editor');
});

test('il lettore della Sintesi conserva le icone e condivide l’altezza dei comandi della barra', () => {
    const W = sandbox();
    const html = W.MappAISynthesis.buildHtml(SINTESI);
    // nello script il carattere viaggiava come escape: '\u23F8' (⏸), '\u21BA10' (↺10), '5\u21BB' (5↻)
    for (const vecchio of ['\\u23F8', '\\u21BA10', '5\\u21BB', '\\u25B6\'']) assert.ok(!html.includes(vecchio), 'nessun ' + vecchio + ' nel lettore');
    const ico = JSON.parse(/var ICO=(\{.*?\});/.exec(html)[1]);
    assert.ok(ico.play.includes('<svg') && ico.pause.includes('<rect') && ico.back.includes('<span>10</span>') && ico.fwd.includes('<span>5</span>'));
    assert.ok(/bPlay\.innerHTML=p\?ICO\.pause:ICO\.play/.test(html), 'play e pausa: la stessa forma, solo l\'icona cambia');
    assert.ok(html.includes('--ap-ctl-h:40px'));
    assert.ok(/\.ap-chip \{[^}]*height:var\(--ap-ctl-h\)/.test(html));
    assert.ok(/\.ap-cmd button \{[^}]*height:var\(--ap-ctl-h\)/.test(html));
    assert.ok(/#ap-bar \{[^}]*column-gap:21px;[^}]*padding-right:15px; margin:0 0 0 2px/.test(html));
    assert.ok(/\.ap-cmd button, \.ap-seg \{ border:0; padding-inline:0;/.test(html));
    assert.ok(/#ap-topbar #ap-hl-btn\.on:not\(:active\) \{ background:var\(--ap-ctl-fondo\); color:#4f46e5/.test(html));
    assert.ok(html.includes("bPlay.setAttribute('aria-pressed',String(!!p))"));
});

test('«Aa» in inglese: punto decimale (aa_sep) e «Text size»', () => {
    const W = sandbox();
    W.t = (k, f) => ({ aa_sep: '.', tts_scale: 'Text size' }[k] || f);
    const b = load(W.MappAISynthesis.buildHtml(SINTESI))('#ap-dys-btn');
    assert.equal(b.attr('aria-label'), 'Text size: ×1');
    assert.ok(W.MappAISynthesis.buildHtml(SINTESI).includes('"Text size: ×1.5"'));
});

test('Salva PDF usa il foglio della sintesi e conserva il file HTML per le correzioni successive', async () => {
    const sorgente = 'Materiale Studio/Sintesi-Acqua.html';
    const copia = 'Materiale Studio/Sintesi-Acqua-ripasso.pdf';
    const archiviati = new Map([[sorgente, '<body><div class="bs-body"><p>Evaporazione</p></div></body>']]);
    const risposte = [], scritture = [], conversioni = [], scaricati = [];
    const pdf = new (require('../public/js/jspdf.umd.min.js').jsPDF)();
    pdf.text('Evaporazione', 10, 10);
    const bytes = Buffer.from(pdf.output('arraybuffer')).toString('base64');
    let conversioneDisponibile = true;
    const win = {
        appState: { activeVaultPath: '/esempio', rootNodeLabel: 'Acqua', db: { nodes: [], studySets: [] } },
        t: (_, fallback) => fallback, cleanLabel: s => s, console: { log() {}, warn() {}, error() {} },
        document: { getElementById: () => null, addEventListener() {} },
        atob, TextDecoder, localStorage: { getItem: () => null },
        MappAIDocBar: require('../public/js/mappai-doc-bar'),
        MappAINomePdf: { scarica: async (nome, dati) => scaricati.push({ nome, dati }) },
        MappAIModal: { async open() { assert.ok(risposte.length, 'finestra prevista'); return risposte.shift(); } },
        electronAPI: {
            readVaultFile: async ({ relPath }) => ({ ok: true, base64: Buffer.from(archiviati.get(relPath)).toString('base64') }),
            vaultMaterialsList: async () => ({ ok: true, files: [...archiviati.keys()].map(rel => ({ name: path.basename(rel) })) }),
            htmlToPdf: async ({ html }) => { conversioni.push(html); return { ok: conversioneDisponibile, base64: bytes }; },
            saveVaultFile: async ({ relPath, base64, text }) => {
                archiviati.set(relPath, base64 || text); scritture.push(relPath); return { ok: true };
            }
        }
    };
    win.window = win;
    vm.createContext(win);
    for (const f of ['mappai-pipeline-core.js', 'mappai-docedit-core.js', 'mappai-branch-synthesis.js', 'mappai-doc-editor.js']) {
        vm.runInContext(JS(f), win, { filename: f });
    }
    const editor = win.MappAIDocEditor;
    assert.equal(await editor.openSynthesisFromVault({ vaultPath: '/esempio', relPath: sorgente }), true);
    editor.setBlockTag(0, 'h3');
    risposte.push({ azione: 'no' });
    await editor.creaPdf();
    assert.deepEqual(scritture, []);
    assert.equal(conversioni.length, 0);
    await editor.scaricaPdf();
    assert.deepEqual(scaricati, [{ nome: 'Sintesi-Acqua.pdf', dati: bytes }]);
    assert.equal(load(conversioni.at(-1))('.bs-body h3').text(), 'Evaporazione');
    assert.equal(editor.hasUnsaved(), true);
    assert.deepEqual(scritture, []);

    const conNome = { azione: 'si', valori: { nome: 'ripasso' } };
    risposte.push(conNome);
    await editor.creaPdf();
    assert.deepEqual(scritture, [sorgente, copia]);
    assert.equal(load(conversioni.at(-1))('.bs-body h3').text(), 'Evaporazione');
    assert.equal(load(archiviati.get(sorgente))('.bs-body h3').text(), 'Evaporazione');
    assert.equal(Buffer.from(archiviati.get(copia), 'base64').subarray(0, 5).toString(), '%PDF-');

    editor.setBlockTag(0, 'h4');
    risposte.push(conNome, { azione: 'no' });
    await editor.creaPdf();
    assert.equal(scritture.length, 2, 'annullare la collisione lascia entrambi i file intatti');
    risposte.push(conNome, { azione: 'sovra' });
    await editor.creaPdf();
    assert.deepEqual(scritture.slice(2), [sorgente, copia]);
    assert.equal(load(archiviati.get(sorgente))('.bs-body h4').text(), 'Evaporazione');
    assert.equal(load(conversioni.at(-1))('.bs-body h4').text(), 'Evaporazione');

    conversioneDisponibile = false;
    risposte.push(conNome);
    await editor.creaPdf();
    assert.equal(scritture.length, 4, 'la conversione fallita preserva il PDF precedente');
});

test('l’avviso su un quiz incompleto mantiene l’azione PDF che il docente ha scelto', async () => {
    const avvisi = [];
    const win = {
        appState: { db: { studySets: [{ id: 'vuoto', title: 'Quiz', mode: 'quiz', items: [{ question: 'In quale stagione?' }] }] } },
        t: (_, fallback) => fallback,
        document: { getElementById: () => null, addEventListener() {} },
        MappAIModal: { async conferma(avviso) { avvisi.push(avviso); return false; } }
    };
    win.window = win;
    vm.createContext(win);
    for (const f of ['mappai-docedit-core.js', 'mappai-doc-editor.js']) vm.runInContext(JS(f), win, { filename: f });
    const editor = win.MappAIDocEditor;
    editor.openSet('vuoto');
    await editor.creaPdf();
    await editor.scaricaPdf();
    assert.deepEqual(avvisi.map(a => a.conferma), ['Salva', 'Scarica']);
    assert.match(avvisi[0].testo, /Salvare comunque il PDF\?$/);
    assert.match(avvisi[1].testo, /Scaricare comunque il PDF\?$/);
});
