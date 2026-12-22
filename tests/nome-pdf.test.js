const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const files = require('../public/js/mappai-files-core');
const {componi} = require('../public/js/mappai-nome-pdf');

test('download PDF: nome automatico, aggiunta personale ed estensione unica', () => {
    assert.equal(componi('Flashcard-Il ciclo.pdf'), 'Flashcard-Il ciclo.pdf');
    assert.equal(componi('Flashcard-Il ciclo.PDF', '2ª B / marzo.pdf'), 'Flashcard-Il ciclo - 2ª B marzo.pdf');
    assert.equal(componi('', '...'), 'MappAI.pdf');
    assert.equal(componi('CON'), '_CON.pdf');
    const lungo = componi('è'.repeat(200), '☀'.repeat(150));
    assert.ok(Buffer.byteLength(lungo) <= 255);
    assert.ok(lungo.endsWith('☀.pdf'));
    assert.ok(!lungo.includes('�'));
});

test('il nome diventa disponibile solo alla conferma del docente', async () => {
    let risposta;
    const win = {MappAIFilesCore: files, MappAIModal: {
        open(schema) {
            assert.equal(schema.sezioni[0].campi[0].tipo, 'testo');
            assert.equal(schema.azioni.find(a => a.ruolo === 'primario').icona, 'save');
            return Promise.resolve(risposta);
        }
    }};
    vm.runInNewContext(readFileSync(require.resolve('../public/js/mappai-nome-pdf'), 'utf8'), {window: win, TextEncoder});
    for (const stato of [null, {azione: 'annulla'}, {azione: '__chiudi'}]) {
        risposta = stato;
        assert.equal(await win.MappAINomePdf.scegli('Scheda.pdf'), null);
    }
    risposta = {azione: 'salva', valori: {nomePersonale: 'laboratorio'}};
    assert.equal(await win.MappAINomePdf.scegli('Scheda.pdf'), 'Scheda - laboratorio.pdf');
});

test('annullare il foglio dei nodi evita sia il download sia la generazione delle parole chiave', async () => {
    let nomeRichiesto;
    const win = {
        getSystemKey: () => 'chiave-di-prova',
        MappAINomePdf: {scegliParte: async nome => { nomeRichiesto = nome; return null; }},
        showLoadingOverlay() { assert.fail('È partita la generazione delle parole chiave'); },
        MappAIStudyDocs: {save() { assert.fail('È stata archiviata una copia'); }}
    };
    vm.runInNewContext(readFileSync(require.resolve('../public/js/mappai-print-dossier'), 'utf8'), {
        window: win, console: {log() {}},
        appState: {rootNodeLabel: 'Progetto', db: {nodes: [{id: 'acqua'}]}}
    });
    const risultato = await win.printAllNodeLabels({depth: 'all', fmt: '2x2', layout: 'keywords', bg: 'none', tuned: true, causal: false});
    assert.equal(risultato.annullato, true);
    assert.equal(nomeRichiesto, 'Label-Progetto-[VERDE].pdf');
});

test('Salva archivia una versione con il nome scelto, Scarica scrive una sola copia nei Download', async () => {
    let disponibile = true;
    const archivio = [], copie = [], avvisi = [];
    const contenuto = ['%PDF', 'carte'].join('-');
    const bytes = new Blob([contenuto], {type: 'application/pdf'});
    const dati = 'data:application/pdf;base64,' + Buffer.from(contenuto, 'utf8').toString('base64');
    const doc = {output: formato => formato === 'blob' ? bytes : dati};
    const win = {
        MappAIFilesCore: files,
        MappAIStudyDocs: {save(record) { if (disponibile) { archivio.push(record); return 'doc1'; } return null; }},
        electronAPI: {async scaricaPdf({nome, bytes}) { copie.push([nome, Buffer.from(bytes).toString()]); return {ok: true}; }},
        showToast(messaggio, tipo) { avvisi.push([messaggio, tipo]); }
    };
    vm.runInNewContext(readFileSync(require.resolve('../public/js/mappai-nome-pdf'), 'utf8'), {window: win, TextEncoder});
    const record = {kind: 'map', mapName: 'Il ciclo'};
    await win.MappAINomePdf.consegnaDocumento('salva', 'Mappa - gruppo B.pdf', doc, record);
    assert.equal(archivio[0].title, 'Mappa - gruppo B');
    assert.equal(archivio[0].pdf, doc.output('datauristring'));
    assert.equal(copie.length, 0);
    await win.MappAINomePdf.consegnaDocumento('scarica', 'Mappa.pdf', doc, record);
    assert.equal(archivio.length, 1);
    assert.deepEqual(copie, [['Mappa.pdf', contenuto]]);
    disponibile = false;
    await win.MappAINomePdf.consegnaDocumento('salva', 'Mappa - gruppo C.pdf', doc, record);
    assert.deepEqual(copie[1], ['Mappa - gruppo C.pdf', contenuto]);
    assert.match(avvisi.at(-1)[0], /copia.*scaricata/);
});
