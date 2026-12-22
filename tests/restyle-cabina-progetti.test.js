'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const modal = require('../public/js/mappai-modal.js');
const chat = require('../public/js/mappai-icone-materiali-chat.js');

function teach(globals = {}) {
    const document = { readyState: 'loading', addEventListener() {} };
    const window = { ...globals, document };
    window.window = window;
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/mappai-landing-teach.js'), 'utf8'),
        window);
    return window.MappAITeach;
}

test('ELABORA aspetta i materiali anche quando il percorso del progetto è già attivo', async () => {
    const appState = {};
    let completa;
    const caricamento = new Promise(resolve => { completa = resolve; });
    const passi = [];
    const T = teach({ appState, setTimeout: fn => passi.push(fn), loadSavedProject() {
        appState.activeVaultPath = '/prova';
        return caricamento;
    } });
    let aperture = 0;
    const mappa = { p: { id: 'prova' }, v: { fullPath: '/prova' } };
    assert.equal(T.apriMappa(mappa, () => { aperture++; }), true);
    await new Promise(resolve => setImmediate(resolve));
    passi.shift()();
    assert.equal(aperture, 0);
    completa(true);
    await new Promise(resolve => setImmediate(resolve));
    passi.shift()();
    assert.equal(aperture, 1);
    assert.equal(passi.length, 0);
});

test('Se il caricamento non termina, ELABORA libera la selezione una sola volta', async () => {
    const passi = [];
    let errori = 0;
    const T = teach({ setTimeout: fn => passi.push(fn), directLoadVault: () => new Promise(() => {}) });
    assert.equal(T.apriMappa({ v: { fullPath: '/prova' } }, assert.fail, () => { errori++; }), true);
    await new Promise(resolve => setImmediate(resolve));
    for (let i = 0; i < 65 && passi.length; i++) passi.shift()();
    assert.equal(errori, 1);
    assert.equal(passi.length, 0);
});

test('La sintesi modificabile rimane in ELABORA, il PDF e la copia con voce sono in INSEGNA', () => {
    const { filtraSintesi } = teach();
    const originale = { tipo: 'Sintesi', titolo: 'Sintesi-Albero.html' };
    const pdf = { tipo: 'Sintesi', titolo: 'Sintesi-Albero.pdf', formato: 'PDF' };
    const voce = { tipo: 'Sintesi con voce', voce: true };
    const sorgente = { tipo: 'Sintesi', archivio: true };
    const altro = { tipo: 'Foglio nodi', formato: 'PDF' };
    const lista = [originale, pdf, voce, sorgente, altro];
    assert.deepEqual(filtraSintesi(lista, 'elabora'), [originale, sorgente, altro]);
    assert.deepEqual(filtraSintesi(lista, 'insegna'), [pdf, voce, altro]);
});

test('La destinazione dipende dalla singola riga, anche a parità di titolo e con dati locali obsoleti', () => {
    const { classeVoceProgetto } = teach({ MappAIClasses: { list: () => [{ name: '2B' }] } });
    const m = { nome: 'Acqua', cls: '2B', p: { profiloId: 'vecchio' } };
    const conIndice = tipo => classeVoceProgetto({ ...m, v: { progetto: { tipo } } });
    assert.equal(conIndice('classe'), 'mm-nav__v--classe');
    assert.equal(conIndice('allievo'), 'mm-nav__v--personale');
    assert.equal(conIndice('generico'), '');
    assert.equal(classeVoceProgetto(m), 'mm-nav__v--personale');
    assert.equal(classeVoceProgetto({ p: { studentDir: 'Ada' } }), 'mm-nav__v--personale');
    assert.equal(classeVoceProgetto({ cls: '2B' }), 'mm-nav__v--classe');
    assert.equal(classeVoceProgetto({ cls: 'Esterna', v: {} }), '');
    assert.equal(classeVoceProgetto({}), '');
});

test('CABINA e INSEGNA distinguono mappe, reti, letture e dossier', () => {
    const icona = teach().iconaProgetto;
    assert.equal(icona({ type: 'mindmap' }), 'map');
    assert.equal(icona({ type: 'kg' }), 'network');
    assert.equal(icona({ dossier: true }), 'image');
    assert.equal(icona({ v: { extractionMode: 'lettura' }, dossier: true }), 'book-open');
    assert.equal(icona({ p: { type: 'lettura' } }), 'book-open');
});

test('Progetti recenti conserva i simboli dei materiali, inclusi i due SVG dei quiz', async () => {
    const icona = teach().iconaProgetto;
    const v = { extractionMode: 'materiali-chat', fullPath: '/prova' };
    const api = { vaultMaterialsList: async () => ({ ok: true, files }) };
    const files = [];
    const leggi = async () => icona({ v, materialiChat: await chat.leggiProgetto(api, v) });
    assert.equal(await leggi(), 'folder');
    for (const [nome, simbolo] of [['Quiz-MC', 'chat-scelta-multipla'], ['Quiz-VF', 'chat-vero-falso'],
        ['Flashcard', 'gallery-vertical-end'], ['Sintesi', 'scroll-text'], ['Domande-aperte', 'file-question-mark']]) {
        files[0] = { name: nome + '-esempio.html' };
        const risultato = await leggi();
        assert.equal(risultato, simbolo);
        const markup = modal.icona(risultato);
        if (nome.startsWith('Quiz')) assert.match(markup, /^<svg .*<path /);
        else assert.ok(markup.includes('data-lucide="' + simbolo + '"'));
    }
    files.push({ name: 'Quiz-MC-esempio.html' });
    assert.equal(await leggi(), 'folder');
});
