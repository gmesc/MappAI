'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const cheerio = require('cheerio');

const simboli = {
    flashcards: 'gallery-vertical-end', mc: 'chat-scelta-multipla', tf: 'chat-vero-falso',
    open: 'file-question-mark', summary: 'scroll-text'
};
const tipi = { flashcards: 'Flashcard', mc: 'Scelta Multipla', tf: 'Vero o Falso' };
const rel = nome => 'Materiale Studio/' + nome;
const set = (id, formato, titolo) => ({
    id, type: tipi[formato], mode: formato === 'flashcards' ? 'flashcard' : 'quiz',
    title: titolo, items: [{ q: 'Una domanda', a: 'Una risposta' }]
});
const setFile = s => ({ name: 'set-' + s.id + '.json', contents: JSON.stringify(s) });
function vault(nome, files, extractionMode = 'materiali-chat') {
    return { fullPath: '/fixture/' + nome, folderName: nome, rootNodeLabel: nome, extractionMode, files };
}
function archivio(vaults) {
    const letture = [], elenchi = [];
    const cartella = p => vaults.find(v => v.fullPath === p);
    return {
        letture, elenchi,
        async getAllVaults() { return vaults.map(({ files, ...info }) => info); },
        async vaultMaterialsList({ vaultPath }) {
            elenchi.push(vaultPath);
            return { ok: true, files: cartella(vaultPath).files.map(f => ({
                name: f.name, relPath: rel(f.name), size: Buffer.byteLength(f.contents || ''), mtime: f.mtime || 1
            })) };
        },
        async readVaultFile({ vaultPath, relPath }) {
            letture.push([vaultPath, relPath]);
            const f = cartella(vaultPath).files.find(f => rel(f.name) === relPath);
            return f && f.contents !== undefined
                ? { ok: true, base64: Buffer.from(f.contents).toString('base64') }
                : { ok: false, error: 'file inesistente' };
        }
    };
}

const script = file => fs.readFileSync(require.resolve('../public/js/' + file), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function schermi(vaults, appState) {
    const api = archivio(vaults);
    const box = () => ({
        dataset: {}, classList: { contains: () => false }, setAttribute() {}, addEventListener() {},
        querySelector: () => null, querySelectorAll: () => []
    });
    const pagina = { readyState: 'loading', documentElement: box(), body: box(), addEventListener() {},
        getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: box };
    const storage = { getItem: () => null, setItem() {}, removeItem() {} };
    const g = { document: pagina, electronAPI: api, localStorage: storage, sessionStorage: storage, console,
        appState, TextDecoder, Uint8Array, atob, setTimeout, clearTimeout, requestAnimationFrame: f => f(),
        MappAIDocEditor: {}, MappAIStudyDocs: { list: () => [] } };
    g.window = g;
    const ctx = vm.createContext(g);
    for (const f of ['mappai-files-core.js', 'mappai-docedit-core.js', 'mappai-teach-core.js', 'mappai-modal-core.js', 'mappai-modal.js',
        'mappai-icone-materiali-chat.js', 'mappai-landing-teach.js', 'mappai-elabora-console.js']) {
        vm.runInContext(script(f), ctx, { filename: f });
    }
    const modal = g.MappAIModal;
    let apertura;
    g.MappAIModal = { open(schema) {
        apertura = schema;
        schema.suApertura(box(), box);
        return new Promise(() => {});
    } };
    return { g, api, modal, scegli(id) { apertura.suAzione({ azione: '__nav', voce: id }, box(), box); } };
}

test('i materiali già salvati determinano il simbolo, anche con più documenti dello stesso tipo', async () => {
    const icone = require('../public/js/mappai-icone-materiali-chat.js');
    for (const [tipo, nome] of Object.entries(simboli)) assert.equal(icone.icona(tipo), nome);
    const a = set('a', 'flashcards', 'Apparato digerente'), b = set('b', 'flashcards', 'Regno animale');
    const estraneo = { ...set('altro', 'mc', 'Quiz di un collega'), _mappa: 'Un altro progetto' };
    const v = vault('Due mazzi', [setFile(a), setFile(b), setFile(estraneo), { name: 'Sintesi-voce-prova.mp3' }]);
    const api = archivio([v]);
    const progetto = await icone.leggiProgetto(api, v);
    assert.equal(progetto.icona, simboli.flashcards);
    assert.equal(progetto.documenti[rel('set-b.json')].titolo, b.title);
    assert.equal(progetto.documenti[rel('set-altro.json')], undefined);

    v.files.push({ name: 'Scheda-chat-set_c.html' });
    assert.equal((await icone.leggiProgetto(api, v)).icona, 'folder');
    assert.equal(api.letture.length, 3, 'i set invariati si riconoscono senza rileggerne il contenuto');
    v.files = [{ ...setFile(set('b', 'tf', 'Quiz corretto')), mtime: 2 }];
    assert.equal((await icone.leggiProgetto(api, v)).icona, simboli.tf);
    v.files = [{ name: 'Sintesi-Regno animale.html' }];
    assert.equal((await icone.leggiProgetto(api, v)).icona, simboli.summary);
    v.files = [{ name: 'Scheda-chat-set_c.html' }];
    assert.equal((await icone.leggiProgetto(api, v)).icona, simboli.open);
});

test('set illeggibile e progetto vuoto usano la cartella, anche accanto a un set identificato', async () => {
    const icone = require('../public/js/mappai-icone-materiali-chat.js');
    const rotto = { name: 'set-illeggibile.json', contents: '{' };
    const v = vault('Da completare', []);
    const api = archivio([v]);
    for (const files of [[], [rotto], [rotto, setFile(set('ok', 'mc', 'Quiz'))]]) {
        v.files = files;
        assert.equal((await icone.leggiProgetto(api, v)).icona, 'folder');
    }
});

test('ELABORA e INSEGNA danno allo stesso progetto la stessa icona e mantengono le righe cliccabili', async () => {
    const flash = set('f', 'flashcards', 'Carte'), quiz = set('q', 'mc', 'Quadrupedi');
    const vf = set('v', 'tf', 'Vero o falso?');
    const singolo = vault('Un mazzo', [setFile(flash)]), misto = vault('Lezione mista', [
        setFile(quiz), setFile(vf), { name: 'Scheda-chat-set_aperta.html' }, { name: 'Sintesi-voce-Quadrupedi.html' }
    ]), mappa = vault('Mappa normale', [setFile(flash)], 'mindmap');
    const progetti = [singolo, misto, mappa, vault('Quiz', [setFile(quiz)]), vault('Vero falso', [setFile(vf)]),
        vault('Aperte', [{ name: 'Scheda-chat-set_a.html' }]), vault('Riassunto', [{ name: 'Sintesi-Animali.pdf' }])];
    const h = schermi(progetti, {
        extractionMode: 'materiali-chat', activeVaultPath: misto.fullPath, rootNodeLabel: misto.rootNodeLabel,
        db: { nodes: [], links: [], studySets: [quiz, vf], chatOpenSheets: [{ id: 'set_aperta', title: 'Spiega' }] }
    });
    const t = h.g.MappAITeach, e = h.g.MappAIElaboraConsole;
    t.openConsole();
    await tick();
    const attesi = [simboli.flashcards, 'folder', 'map', simboli.mc, simboli.tf, simboli.open, simboli.summary];
    const nav = (schema, prefisso) => progetti.map(v =>
        schema.nav.find(r => r.id === prefisso + v.fullPath)?.icona);
    assert.deepEqual(nav(t._consSchema(), 'v:'), attesi);
    h.scegli('v:' + misto.fullPath);
    await tick();
    const celleInsegna = (t._consSchema().tabelle || []).flatMap(tab => tab.righe.map(r => r.celle[0]));
    assert.ok(celleInsegna.some(c => c.icona === simboli.open), 'foglio aperto nella tabella di INSEGNA');
    assert.ok(celleInsegna.some(c => c.icona === simboli.summary), 'sintesi da consegnare nella tabella di INSEGNA');
    e.open({});
    await tick();
    const schema = e.schema();
    assert.deepEqual(nav(schema, 'prog:v:'), attesi);
    const celle = Object.fromEntries(schema.tabelle.flatMap(tab => tab.righe.map(r => [r.id, r.celle[0]])));
    assert.equal(celle['m:set:q'].testo, quiz.title);
    assert.equal(celle['m:set:q'].icona, simboli.mc);
    assert.equal(celle['m:set:v'].icona, simboli.tf);
    assert.equal(celle['m:oq:set_aperta'].icona, simboli.open);
    assert.ok(!h.api.elenchi.includes(mappa.fullPath), 'nessun accesso ai materiali per classificare una mappa ordinaria');
});

test('la cella con icona conserva titolo, ordinamento e simboli dei quiz nel markup', () => {
    const { g, modal } = schermi([], {});
    const domande = { testo: 'A < B', icona: simboli.mc, ordine: 2 };
    const tabella = { colonne: ['Nome'], righe: [{ id: 'quiz-a', celle: [domande] }] };
    const normale = g.MappAIModalCore.normalizzaTabella(tabella);
    const seconda = g.MappAIModalCore.normalizzaTabella(normale);
    assert.equal(seconda.righe[0][0].ordine, 2);
    assert.equal(seconda.righe[0][0].icona, simboli.mc);
    const $ = cheerio.load(modal.render({ titolo: 'Prova', taglia: 'xl', layout: 'console', nav: [
        { id: 'vf', etichetta: 'Vero o falso', icona: simboli.tf }
    ], tabelle: [tabella] }).innerHTML);
    assert.equal($('td').first().text().trim(), 'A < B');
    assert.equal($('td').first().attr('data-ordine'), '2');
    assert.equal($('td').first().parent().attr('data-azione'), 'quiz-a');
    assert.equal($('td svg circle').length, 3);
    assert.equal($('[data-nav="vf"] svg').length, 1);
});
