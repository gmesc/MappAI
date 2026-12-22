'use strict';
/*
 * piccoli-guasti-0138.test.js — i piccoli guasti visibili chiusi prima della build (packet 0138, 29/10/2026)
 * 1. «Incolla testo» in ELABORA passava un oggetto come descrizione di showPrompt → «[object Object]».
 * 2. Testi rimasti alla beta.7/8 (Cabina, «Organizza», INSEGNA › Attività LIVE, il pannello LIVE, il Foglio
 *    dei nodi) e «Apri nel Finder» anche su Windows: le frasi nuove sono quelle approvate da Giacomo.
 * 3. Nove chiavi che nessuno legge più escono dai dizionari.
 * 4. Una consegna che non è HTML, JSONL, PDF, MP3 o una foto diventava `octet-stream` e apriva «Salva».
 * 5. Il report del Tutor scriveva «Modalità: socratic».
 * I pezzi dei moduli del renderer si prendono dal sorgente, come in consegne-anteprima.test.js.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const leggi = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
function pezzo(src, da, a) {
    const i = src.indexOf(da), j = src.indexOf(a, i);
    assert.ok(i >= 0 && j > i, 'non trovo ' + da + ' … ' + a);
    return src.slice(i, j);
}
const IT = leggi('public/traduzioni/it_translations.js');
const EN = leggi('public/traduzioni/en_translations.js');
/* il valore di una chiave del dizionario (una riga `chiave: "testo",`), o null */
function voce(diz, k) {
    const m = diz.match(new RegExp('^\\s*' + k + ':\\s*"((?:[^"\\\\]|\\\\.)*)"', 'm'));
    return m ? m[1] : null;
}

test('«Incolla testo»: showPrompt riceve al più tre argomenti, mai un oggetto come descrizione', () => {
    const src = leggi('public/js/mappai-elabora.js');
    const fn = new Function('window', 't', '_persistSource', 'showToast',
        pezzo(src, 'function addTextPrompt', '// decisione 3') + '; return addTextPrompt;');
    const chiamate = [];
    const win = { showPrompt: (...a) => chiamate.push(a) };
    fn(win, (k, f) => f, () => { }, () => { })();
    assert.equal(chiamate.length, 1);
    const desc = chiamate[0][3];
    assert.ok(desc === undefined || desc === null || typeof desc === 'string', 'la descrizione è testo o niente, non ' + typeof desc);
});

const TESTI = [
    { k: 'fx_structure', file: 'public/js/mappai-files-settings.js', vecchio: 'Struttura: Mappe',
        it: 'Dentro: Allievi · Classi · Sistema.', en: 'Inside: Allievi · Classi · Sistema.' },
    { k: 'fx_obsidian_warn', file: 'public/js/mappai-files-settings.js', vecchio: 'MappAI - file/Mappe',
        it: 'Se apri il Vault in Obsidian, dopo lo spostamento riaprilo da «MappAI - file › Classi».',
        en: 'If you open the Vault in Obsidian, after moving it reopen it from «MappAI - file › Classi».' },
    { k: 'lv_dash_closed', file: 'public/js/mappai-live-teacher.js', vecchio: '«Studio attivo live» nella sidebar',
        it: 'La sessione resta ATTIVA. Per riprenderla: «Attività live» › «Esercizi», nella colonna a sinistra della mappa.',
        en: 'The session is still ACTIVE. To resume it: «Live activities» › «Exercises», in the map\'s left column.' },
    { k: 'de_ns_l_card_d', file: 'public/js/mappai-doc-editor.js', vecchio: 'il testo della scheda, giustificato',
        it: 'il testo della scheda, allineato a sinistra', en: 'the card text, left-aligned' }
];
for (const T of TESTI) {
    test('testo ' + T.k + ': la frase approvata in italiano (nel modulo) e in inglese (nel dizionario)', () => {
        const src = leggi(T.file);
        assert.ok(src.includes(T.it), T.file + ': manca «' + T.it + '»');
        assert.ok(!src.includes(T.vecchio), T.file + ': c\'è ancora «' + T.vecchio + '»');
        assert.equal(voce(EN, T.k), T.en.replace(/"/g, '\\"'));
        assert.equal(voce(IT, T.k), null, 'il testo italiano sta nel fallback del modulo, non nel dizionario');
    });
}
/* 0139 (Giacomo, 29/10): «Attività LIVE» è della mappa scelta e ha il bottone «Nuova attività», che apre
   l'hub: la riga che rimandava alla mappa è falsa ed esce dal modulo. La voce inglese resta orfana (INTAKE). */
test('testo lt_live_intro: tolto dal modulo con la vista dello 0139', () => {
    const src = leggi('public/js/mappai-landing-teach.js');
    assert.ok(!src.includes('lt_live_intro'), 'la chiave non si usa più');
    assert.ok(!src.includes('premi «Studio attivo»'), 'né il testo di prima dello 0138');
});
test('le parole inglesi del percorso sono quelle della colonna della mappa', () => {
    assert.equal(voce(EN, 'sb_tit_live'), 'Live activities');
    assert.equal(voce(EN, 'lim_card_live'), 'Exercises');
});

test('«Apri nel Finder»: le icone cartella usano tApriCartella (Windows: «Apri in Esplora risorse»), lt_open_finder sparisce', () => {
    for (const f of ['public/js/mappai-landing-teach.js', 'public/js/mappai-elabora-console.js']) {
        assert.ok(!leggi(f).includes('lt_open_finder'), f + ': usa ancora lt_open_finder');
    }
    assert.equal(voce(EN, 'lt_open_finder'), null);
    assert.equal(voce(IT, 'lt_open_finder'), null);
});

test('le chiavi che nessuno legge escono dai due dizionari', () => {
    const ORFANE = ['ui_elabora_hub', 'tp_ora_sez', 'tp_ora', 'tp_ora_aiuto', 'tp_ora_quale', 'tp_nessuna', 'tp_ente', 'tp_ente_aiuto', 'lv_da_pipeline'];
    for (const k of ORFANE) {
        assert.equal(voce(IT, k), null, 'it: ' + k);
        assert.equal(voce(EN, k), null, 'en: ' + k);
    }
});

test('la consegna: il tipo si decide dal nome; le foto si mostrano, il resto non diventa octet-stream', () => {
    const src = leggi('public/js/mappai-landing-teach.js');
    const tipo = new Function(pezzo(src, 'function _consTipo', 'function _consApriMateriale') + '; return _consTipo;')();
    assert.equal(tipo('Consegne/3C-7/x.html').kind, 'html');
    assert.equal(tipo('a/b.HTM').kind, 'html');
    assert.equal(tipo('a/b.jsonl').kind, 'jsonl');
    assert.deepEqual(tipo('a/b.pdf'), { kind: 'dato', mime: 'application/pdf' });
    assert.deepEqual(tipo('a/b.mp3'), { kind: 'dato', mime: 'audio/mpeg' });
    assert.deepEqual(tipo('Consegne/3C-7/foto.JPG'), { kind: 'dato', mime: 'image/jpeg' });
    assert.deepEqual(tipo('x.jpeg'), { kind: 'dato', mime: 'image/jpeg' });
    assert.deepEqual(tipo('x.png'), { kind: 'dato', mime: 'image/png' });
    assert.deepEqual(tipo('x.gif'), { kind: 'dato', mime: 'image/gif' });
    assert.deepEqual(tipo('x.webp'), { kind: 'dato', mime: 'image/webp' });
    for (const f of ['x.docx', 'x.heic', 'x.zip', 'x.command', 'x', '']) assert.equal(tipo(f).kind, 'altro', f);
    assert.ok(!src.includes("'application/octet-stream'"), 'nessun file diventa più application/octet-stream (il commento può nominarlo)');
    const apri = pezzo(src, 'function _consApriMateriale', 'function _consDipingiTela');
    assert.ok(apri.indexOf("'altro'") >= 0 && apri.indexOf("'altro'") < apri.indexOf('readVaultFile({'),
        'il tipo «altro» si riconosce PRIMA di leggere il file');
    assert.ok(apri.includes('lt_cons_non_mostro') && apri.includes('_apriCartella()'), 'il messaggio rimanda al bottone della barra');
    assert.ok(/function _apriCartella\(\) \{\s*return window\.tApriCartella \? window\.tApriCartella\(\)/.test(src), 'l\'etichetta viene da tApriCartella');
    assert.ok(voce(EN, 'lt_cons_non_mostro'), 'la chiave nuova ha il testo inglese');
});

test('il report del Tutor dice la modalità in italiano e «al massimo N scambi»', () => {
    const TR = require(path.join(ROOT, 'public/js/mappai-tutor-reports.js'));
    const rep = (s) => TR.buildTutorReportHtml({ session: Object.assign({ name: 'Impero', className: '2A', topic: 'Le cause' }, s), students: [] });
    const h = rep({ mode: 'socratic', cap: 10 });
    assert.ok(h.includes('Modalità: Socratico · al massimo 10 scambi'), 'il badge');
    assert.ok(!h.includes('socratic ·') && !h.includes('cap 10'), 'niente id inglese, niente «cap»');
    const ATTESE = { explain: 'Spiega tu', ask: 'Interroga tu', devil: 'Dubbio', connect: 'Collega', recall: 'Ripasso' };
    for (const [id, et] of Object.entries(ATTESE)) assert.ok(rep({ mode: id, cap: 5 }).includes('Modalità: ' + et + ' · al massimo 5 scambi'), id);
    assert.ok(rep({ mode: 'nuova', cap: 3 }).includes('Modalità: nuova · al massimo 3 scambi'), 'una modalità sconosciuta passa così com\'è');
    const senzaCap = rep({ mode: 'socratic' });
    assert.ok(senzaCap.includes('Modalità: Socratico') && !senzaCap.includes('al massimo'), 'senza cap niente «al massimo»');
});
