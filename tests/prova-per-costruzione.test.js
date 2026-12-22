'use strict';
/*
 * prova-per-costruzione.test.js — gli strumenti di tools/prova-per-costruzione/ (piano della via B,
 * passo 1) e il contratto offline dell'ADR 0030, packet 0141. Nessuna rete pubblica: i test
 * storici degli Adapter restano separati dal router, su server finto 127.0.0.1. Non provano R06.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');

const DIR = path.join(__dirname, '..', 'tools', 'prova-per-costruzione');
const mod = f => import(path.join(DIR, f));
// Copia nuova di un modulo che legge l'ambiente al caricamento: un contatore, non l'ora,
// perché due caricamenti nello stesso millisecondo darebbero la stessa copia, con l'ambiente vecchio.
let ricariche = 0;
const MODELLO = 'google/gemma-4-31B-it', SLUG = 'google-gemma-4-31b-it';

const FONTE = { sourceId: 'scheda-1', title: 'La fotosintesi', pages: [
    { n: 1, text: 'La fotosintesi avviene nelle cellule della foglia grazie alla clorofilla. Le piante producono ossigeno durante il giorno e lo rilasciano nell’aria. ' +
        'La clorofilla assorbe la luce del sole e la trasforma in energia chimica.' },
    { n: 2, text: 'Le radici delle piante assorbono acqua e sali minerali dal terreno. Il glucosio prodotto dalla fotosintesi nutre la pianta e si accumula nei frutti. ' +
        'Di notte le piante consumano ossigeno con la respirazione cellulare.' }
] };

async function unitaDiProva() { const U = await mod('unita.mjs'); return U.numera(U.unitaIntere(FONTE)); }
const conAmbiente = async (vars, fn) => {
    const vecchi = {};
    for (const k of Object.keys(vars)) { vecchi[k] = process.env[k]; process.env[k] = vars[k]; }
    try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (vecchi[k] === undefined) delete process.env[k]; else process.env[k] = vecchi[k]; } }
};
const serverFinto = async rispondi => {
    const ricevute = [];
    const server = http.createServer((req, res) => {
        let corpo = ''; req.on('data', d => { corpo += d; });
        req.on('end', () => { const r = { url: req.url, headers: req.headers, corpo: corpo ? JSON.parse(corpo) : null }; ricevute.push(r); rispondi(r, res, ricevute.length); });
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    return { porta: server.address().port, ricevute, chiudi: () => new Promise(r => server.close(r)) };
};

/* ── unità ─────────────────────────────────────────────────────────────── */
test('unita: le frasi intere sono quelle della base, con la pagina vera e un id ev-', async () => {
    const U = await mod('unita.mjs');
    const u = U.unitaIntere(FONTE);
    assert.equal(u.length, 6);
    assert.deepEqual(u.map(x => x.page), [1, 1, 1, 2, 2, 2]);
    assert.ok(u.every(x => /^ev-[0-9a-f]{16}-\d+$/.test(x.id) && x.sourceId === 'scheda-1'));
});
test('unita: gli id coincidono con quelli del pacchetto della base (nessuna terza segmentazione); un ramo non supera 20 unità', async () => {
    const U = await mod('unita.mjs');
    const tutte = U.unitaIntere(FONTE), perQuery = U.unitaPerQuery(FONTE, 'ossigeno piante');
    assert.ok(perQuery.length >= 2);
    perQuery.forEach(q => assert.ok(tutte.some(t => t.id === q.id && t.text === q.text), 'id del pacchetto non ritrovato fra le frasi intere: ' + q.id));
    assert.equal(U.idUnita('scheda-1', 1, tutte[0].text), tutte[0].id);
    const grande = { sourceId: 'g', title: 'G', pages: [{ n: 1, text: Array.from({ length: 60 }, (_, i) => 'La pianta numero ' + i + ' produce ossigeno nella foglia verde.').join(' ') }] };
    assert.equal(U.unitaPerQuery(grande, 'pianta ossigeno foglia').length, 20);
    assert.equal(U.TETTO.unita, 20);
});
test('unita: numera e blocco danno s1 … sN con la pagina', async () => {
    const U = await mod('unita.mjs');
    const b = U.blocco(U.numera(U.unitaIntere(FONTE)));
    assert.match(b, /^s1 \(p\. 1\) La fotosintesi/);
    assert.match(b, /\ns4 \(p\. 2\) Le radici/);
});

/* ── costruzione-core: normalizzazione, righe, verifica ─────────────────── */
test('costruzione-core: l’inclusione ignora maiuscole, apostrofi, punteggiatura finale, legature e trattini morbidi', async () => {
    const C = await mod('costruzione-core.mjs');
    assert.ok(C.include('Le piante producono ossigeno durante il giorno e lo rilasciano nell’aria.', 'nell\'aria.'));
    assert.ok(C.include('La fotosintesi avviene nelle cellule della foglia.', 'NELLE CELLULE DELLA FOGLIA,'));
    assert.ok(!C.include('La fotosintesi avviene nelle cellule della foglia.', 'cellule foglia'));
    assert.ok(!C.include('nelle cellule', 'cellule della'));
    assert.ok(C.include('alla fine della guerra', 'ﬁne della'));
    assert.ok(C.include('in­dipendente', 'indipendente'));
    assert.equal(C.contaParole('l’Assemblea Federale'), 2);
    assert.equal(C.parole('l’Assemblea Federale').length, 3);
});
test('costruzione-core: ritaglia restituisce il pezzo come sta NELLA frase, mai il testo del modello', async () => {
    const C = await mod('costruzione-core.mjs');
    const f = 'Il 30 agosto 1939 l’Assemblea elesse Henri Guisan Comandante in Capo dell’Esercito.';
    assert.equal(C.ritaglia(f, 'HENRI GUISAN, COMANDANTE - IN - CAPO'), 'Henri Guisan Comandante in Capo');
    assert.equal(C.ritaglia(f, 'l\'assemblea elesse'), 'l’Assemblea elesse');
    assert.equal(C.ritaglia(f, 'guisan capo'), null);
    const u = await unitaDiProva();
    const it = C.itemMC({ frase: 1, chiave: 'NELLE CELLULE DELLA FOGLIA', distrattori: [{ frase: 4, testo: 'SALI MINERALI DAL TERRENO' }, { frase: 5, testo: 'si accumula nei frutti' }], domanda: 'Dove?' }, u, 'mc');
    assert.equal(it.correct, 'nelle cellule della foglia');
    assert.equal(it.options[1], 'sali minerali dal terreno');
    assert.equal(it.costruzione.chiave, 'nelle cellule della foglia');
});
test('costruzione-core: parseRighe tiene le righe con prefisso, ripulisce numeri e grassetto, conta le altre; « | » nel testo non rompe la domanda', async () => {
    const C = await mod('costruzione-core.mjs');
    const r = C.parseRighe('Ecco le domande:\nD s1 | a b | s2:c d ; s3:e f | dove | quando?\n\n1. T s2 | perché | s1;s3;s4\n**D s3 | x y | s1:z w | d?**\n- D s4 | q r | s1:z w | d?\nX s1 | niente');
    assert.equal(r.ignorate, 2);
    assert.equal(r.ripulite, 3);
    assert.deepEqual(r.righe.map(x => x.tipo), ['D', 'T', 'D', 'D']);
    const d = C.leggiD(r.righe[0].campi);
    assert.deepEqual(d, { frase: 1, chiave: 'a b', distrattori: [{ frase: 2, testo: 'c d' }, { frase: 3, testo: 'e f' }], domanda: 'dove | quando?' });
    assert.deepEqual(C.leggiT(r.righe[1].campi), { frase: 2, domanda: 'perché', altre: [1, 3, 4] });
    assert.deepEqual(C.leggiD(['s1', 'solo']), { motivi: ['riga-malformata'] });
    /* un «;» copiato dentro un distrattore non lo spezza; «S3.» vale s3 */
    assert.deepEqual(C.leggiD(['S1.', 'a b', 's2:sali minerali; acqua erano razionati ; s3:e f', 'd?']).distrattori, [{ frase: 2, testo: 'sali minerali; acqua erano razionati' }, { frase: 3, testo: 'e f' }]);
    assert.deepEqual(C.leggiN(['s1', '2.5', 's2:abc ; s3:1', 'd?']), { frase: 1, k: null, distrattori: [{ frase: 2, k: null }, { frase: 3, k: 1 }], domanda: 'd?' });
});
test('costruzione-core: la verifica delle MC dà ogni motivo chiuso al suo caso', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const buona = { frase: 1, chiave: 'nelle cellule della foglia', distrattori: [{ frase: 4, testo: 'acqua e sali minerali dal terreno' }, { frase: 5, testo: 'si accumula nei frutti' }], domanda: 'Dove avviene la fotosintesi?' };
    const v0 = C.verificaMC(buona, u);
    assert.deepEqual(v0.motivi, []); assert.equal(v0.ok, true);
    assert.deepEqual(v0.avvisi, ['tema-non-misurabile']);   // due sole frasi in tema: s4 non condivide parole piene con s1, si segnala
    const casi = [
        [{ ...buona, frase: 99 }, 'frase-sconosciuta'],
        [{ ...buona, domanda: ' ' }, 'domanda-vuota'],
        [{ ...buona, chiave: '' }, 'chiave-vuota'],
        [{ ...buona, chiave: 'foglia' }, 'chiave-troppo-corta'],
        [{ ...buona, chiave: 'nelle cellule del fusto' }, 'chiave-non-nella-frase'],
        [{ ...buona, distrattori: [buona.distrattori[0]] }, 'distrattore-mancante'],
        [{ ...buona, distrattori: [{ frase: 4, testo: 'acqua dal cielo' }, buona.distrattori[1]] }, 'distrattore-non-nella-sua-frase'],
        [{ ...buona, distrattori: [{ frase: 1, testo: 'grazie alla clorofilla' }, buona.distrattori[1]] }, 'distrattore-nella-frase-della-chiave'],
        [{ ...buona, distrattori: [buona.distrattori[0], { frase: 1, testo: 'nelle cellule della foglia' }] }, 'distrattore-uguale-alla-chiave'],
        [{ ...buona, distrattori: [buona.distrattori[0], { frase: 4, testo: 'Acqua e sali minerali dal terreno.' }] }, 'distrattore-doppio'],
        [{ motivi: ['riga-malformata'] }, 'riga-malformata']
    ];
    for (const [prop, motivo] of casi) {
        const v = C.verificaMC(prop, u);
        assert.ok(!v.ok && v.motivi.includes(motivo), motivo + ' atteso, avuti ' + v.motivi.join(','));
        v.motivi.forEach(m => assert.ok(C.MOTIVI.includes(m), 'motivo non chiuso: ' + m));
    }
    /* il conto delle parole è quello che si legge: «l’Assemblea Federale» sono 2 parole, non 3 */
    const f = { id: 'x', n: 7, text: 'Nel 1939 l’Assemblea Federale elesse il generale.', page: 1 };
    assert.ok(!C.verificaMC({ frase: 7, chiave: 'l’Assemblea Federale', distrattori: [{ frase: 1, testo: 'nelle cellule della foglia' }, { frase: 2, testo: 'durante il giorno' }], domanda: 'Chi elesse?' }, u.concat([f])).motivi.includes('chiave-troppo-corta'));
});
test('costruzione-core: «fuori tema» col BM25 sulle parole piene quando almeno 3 frasi condividono il tema; sotto, solo un avviso', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const tema = C.frasiDelTema(u, 'Che cosa producono le piante durante il giorno? ossigeno durante il giorno');
    assert.equal(tema.misurabile, true);
    assert.deepEqual(Array.from(tema.frasi).sort(), [2, 4, 6]);
    const prop = { frase: 2, chiave: 'ossigeno durante il giorno', domanda: 'Che cosa producono le piante durante il giorno?',
        distrattori: [{ frase: 6, testo: 'con la respirazione cellulare' }, { frase: 3, testo: 'la luce del sole' }] };
    assert.deepEqual(C.verificaMC(prop, u).motivi, ['distrattore-fuori-tema']);                    // s3 non parla di piante né di ossigeno
    assert.equal(C.verificaMC({ ...prop, distrattori: [prop.distrattori[0], { frase: 4, testo: 'sali minerali dal terreno' }] }, u).ok, true);
    const poco = C.frasiDelTema(u, 'Dove avviene la fotosintesi? nelle cellule della foglia');
    assert.equal(poco.misurabile, false);                                                           // solo s1 e s5
    assert.equal(C.frasiDelTema(u, 'la e di').misurabile, false);                                   // niente parole piene
    assert.deepEqual(C.paroleDiTema('commercio di oro con gli USA nel 1939'), ['commercio', '1939']);
});
test('costruzione-core: gli avvisi non scartano (chiave più lunga, parole PIENE della domanda nella chiave)', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const v = C.verificaMC({ frase: 1, chiave: 'avviene nelle cellule della foglia', distrattori: [{ frase: 4, testo: 'dal terreno' }, { frase: 5, testo: 'nei frutti' }], domanda: 'In quali cellule avviene la fotosintesi?' }, u);
    assert.equal(v.ok, true);
    assert.ok(v.avvisi.includes('chiave-piu-lunga') && v.avvisi.includes('chiave-con-le-parole-della-domanda'));
    const v2 = C.verificaMC({ frase: 1, chiave: 'nelle cellule della foglia', distrattori: [{ frase: 4, testo: 'acqua e sali minerali dal terreno' }, { frase: 5, testo: 'si accumula nei frutti' }], domanda: 'Dove, nelle piante, si svolge quello che chiamiamo fotosintesi?' }, u);
    assert.ok(!v2.avvisi.includes('chiave-con-le-parole-della-domanda'));                          // «nelle» e «quello» sono parole vuote
});
test('costruzione-core: l’item porta la prova nella forma del piano (§2.2.4), chiave in testa', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const it = C.itemMC({ frase: 1, chiave: 'nelle cellule della foglia', distrattori: [{ frase: 4, testo: 'sali minerali dal terreno' }, { frase: 5, testo: 'si accumula nei frutti' }], domanda: 'Dove avviene la fotosintesi?' }, u, 'mc');
    assert.equal(it.correct, 'nelle cellule della foglia');
    assert.equal(it.correctIndex, 0);
    assert.equal(it.options.length, 3);
    assert.equal(it.explanation, u[0].text);
    assert.equal(it.evidenzaId, u[0].id);
    assert.equal(it.kind, 'mc');
    assert.deepEqual(Object.keys(it.costruzione), ['tipo', 'frase', 'chiave', 'distrattori']);
    assert.equal(it.costruzione.frase.n, 1);
    assert.deepEqual(it.costruzione.distrattori.map(d => d.n), [4, 5]);
    const m = C.PC.mescolaOpzioni([it], 'seme')[0];
    assert.equal(m.options[m.correctIndex], m.correct);
});
test('costruzione-core: «trova la frase»: la chiave è la frase intera, i distrattori sono altre frasi, mai doppi', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const p = { frase: 1, domanda: 'Quale frase dice dove avviene la fotosintesi?', altre: [3, 5, 4] };
    assert.equal(C.verificaT(p, u).ok, true);
    const it = C.itemT(p, u);
    assert.equal(it.correct, u[0].text);
    assert.equal(it.costruzione.tipo, 'trova');
    assert.ok(C.verificaT({ ...p, altre: [1, 3, 5] }, u).motivi.includes('distrattore-uguale-alla-chiave'));
    assert.ok(C.verificaT({ ...p, altre: [3, 5, 77] }, u).motivi.includes('frase-sconosciuta'));
    assert.ok(C.verificaT({ ...p, altre: [3, 3, 5] }, u).motivi.includes('distrattore-doppio'));
});
test('costruzione-core: completamento: il buco cade su una parola piena, minuscola, che compare una volta sola; i distrattori nel testo o quasi uguali alla chiave si scartano', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const buchi = C.preparaBuchi(u, 2, 'seme');
    assert.equal(buchi.length, 2);
    buchi.forEach(b => {
        assert.ok(b.testoConBuco.includes('______'));
        assert.ok(C.include(u.find(x => x.n === b.frase).text, b.chiave));
        assert.ok(b.chiave.length >= 5 && !/^\p{Lu}/u.test(b.chiave));
        assert.ok(!C.include(b.testoConBuco, b.chiave));                                             // la parola non resta visibile altrove
    });
    assert.deepEqual(C.parolePiene("l’Assemblea accolse 300'000 persone"), ['Assemblea', 'accolse', 'persone']);
    const ripetuta = [{ id: 'r', n: 1, text: 'Gli ebrei rifugiati furono accolti; gli ebrei respinti tornarono indietro.', page: 1 }];
    const b2 = C.preparaBuchi(ripetuta, 1, 'x');
    assert.ok(b2.length === 1 && b2[0].chiave !== 'ebrei');
    const b = buchi[0];
    const v = C.verificaC({ frase: b.frase, distrattori: ['xilofono', b.chiave, 'ossigeno', 'quasar', 'quasar', b.chiave.slice(0, -1) + 'x'] }, u, buchi);
    assert.equal(v.ok, true);
    assert.deepEqual(v.tenuti, ['xilofono', 'quasar']);
    assert.deepEqual(v.scartati.map(s => s.motivo), ['distrattore-uguale-alla-chiave', 'distrattore-nel-testo', 'distrattore-doppio', 'distrattore-quasi-chiave']);
    assert.deepEqual(C.verificaC({ frase: b.frase, distrattori: ['clorofìlla', 'clorofila', 'emoglobina', 'x'] }, u, [{ frase: b.frase, chiave: 'clorofilla', testoConBuco: '' }]).tenuti, ['emoglobina', 'x']);
    const it = C.itemC({ frase: b.frase }, u, buchi, v.tenuti);
    assert.equal(it.q, b.testoConBuco);
    assert.equal(it.correct, b.chiave);
    assert.equal(it.costruzione.tipo, 'completamento');
    assert.ok(!C.verificaC({ frase: b.frase, distrattori: ['solo'] }, u, buchi).ok);
});
test('costruzione-core: scelta per numero: candidati di 2-12 parole senza parole vuote ai bordi, ognuno passa la verifica come chiave; numeri fuori elenco → candidato-sconosciuto', async () => {
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const lunga = [{ id: 'l', n: 9, text: 'L’esercito dell’Unione difese l’indipendenza del Paese contro l’invasione per tutta la durata della guerra e oltre.', page: 1 }];
    for (const x of u.concat(lunga)) {
        const cand = C.candidati(x.text);
        assert.ok(cand.length >= 1);
        cand.forEach(c => {
            const ws = c.split(' ');
            assert.ok(ws.length >= 2 && ws.length <= 12, c);
            assert.ok(!C.STOP.has(C.normalizza(ws[0])) && !C.STOP.has(C.normalizza(ws[ws.length - 1])), 'bordo vuoto: ' + c);
            const v = C.verificaMC({ frase: x.n, chiave: c, distrattori: [{ frase: 2, testo: 'ossigeno durante il giorno' }, { frase: 4, testo: 'sali minerali dal terreno' }], domanda: 'Che cosa dice la frase?' }, u.concat(lunga));
            assert.ok(!v.motivi.includes('chiave-troppo-corta') && !v.motivi.includes('chiave-non-nella-frase'), c + ' → ' + v.motivi.join(','));
        });
    }
    const cand = C.candidati(u[0].text);
    const p = C.propostaDaN({ frase: 1, k: 1, distrattori: [{ frase: 4, k: 1 }, { frase: 5, k: 1 }], domanda: 'Dove avviene la fotosintesi?' }, u);
    assert.equal(p.chiave, cand[0]);
    assert.deepEqual(C.propostaDaN({ frase: 1, k: 99, distrattori: [], domanda: 'x' }, u), { motivi: ['candidato-sconosciuto'] });
    assert.deepEqual(C.propostaDaN(C.leggiN(['s1', '1', 's2:abc ; s3:2.5', 'd?']), u), { motivi: ['candidato-sconosciuto'] });
});

/* ── il contratto delle strategie (ADR 0030) ───────────────────────────── */
test('strategie-core: la richiesta clona il payload, convalida le manopole, rifiuta fornitore e fase sconosciuti', async () => {
    const S = await mod('strategie-core.mjs');
    const payload = { contents: [], generationConfig: { temperature: 0.7 } };
    const r = S.nuovaRichiesta({ provider: 'infomaniak', model: 'm', payload, opzioniPonte: { penalita: false } });
    assert.throws(() => { r.payload.generationConfig.temperature = 0; }, TypeError);
    assert.equal(payload.generationConfig.temperature, 0.7);
    assert.deepEqual(r.opzioniPonte, { penalita: false });
    assert.equal(r.fase, null);
    assert.throws(() => S.nuovaRichiesta({ provider: 'openai', model: 'm', payload }), /fornitore-sconosciuto/);
    assert.throws(() => S.nuovaRichiesta({ provider: 'google', model: 'm', payload, fase: 'tutor' }), /fase-sconosciuta/);
    assert.throws(() => S.nuovaRichiesta({ provider: 'google', model: 'm', payload, opzioniPonte: { volume: 11 } }), /manopola-sconosciuta/);
    assert.throws(() => S.nuovaRichiesta({ provider: 'google', model: 'm', payload, opzioniPonte: { temperatura: 9 } }), /manopola-fuori-forma/);
});
test('strategie-core: applicaManopole scrive la temperatura col marcatore _respectTemp che il ponte legge già', async () => {
    const S = await mod('strategie-core.mjs');
    const r = S.nuovaRichiesta({ provider: 'infomaniak', model: 'm', payload: { generationConfig: { maxOutputTokens: 10 } } });
    const r2 = S.applicaManopole(r, { temperatura: 0.1, penalita: false });
    assert.deepEqual(r2.payload.generationConfig, { maxOutputTokens: 10, temperature: 0.1, _respectTemp: true });
    assert.deepEqual(r2.opzioniPonte, { temperatura: 'rispetta', penalita: false });
    assert.deepEqual(r.payload.generationConfig, { maxOutputTokens: 10 });
});
test('strategie: il registro risolve versioni esatte, default diretto e scelta esplicita', async () => {
    const S = await mod('strategie-core.mjs');
    const { registroCompleto } = await mod('strategie/registro.mjs');
    const registro = registroCompleto();
    assert.equal(registro.trova('diretta', '1').versione, '1');
    assert.equal(registro.trova('diretta@1'), registro.trova('diretta', '1'));
    assert.throws(() => registro.trova('diretta', '2'), /strategia-sconosciuta/);
    const r = S.nuovaRichiesta({ provider: 'infomaniak', model: 'm', payload: { generationConfig: { _strategia: 'senza-penalita@1' } } });
    assert.equal(S.scegli({ registro, acceso: true, richiesta: r }).nome, 'senza-penalita');
    assert.equal(S.scegli({ registro, acceso: false, richiesta: r }), null);
    assert.equal(S.scegli({ registro, acceso: true, richiesta: S.nuovaRichiesta({ provider: 'google', model: 'm', payload: {} }) }).nome, 'diretta');
});

/* Servizi esclusivamente sintetici. La fixture dichiara esplicitamente il costo 0. */
async function eseguiOffline(strategia, richiesta, spedisci) {
    const S = await mod('strategie-core.mjs');
    const { nuovaCassa } = await mod('cassa.mjs');
    return S.eseguiConStrategia(strategia, richiesta, {
        spedisci, cassa: nuovaCassa({ tetto: 1 }), massimoCosto: () => 0, costoRisposta: () => 0,
        listino: { valuta: 'CHF', versione: 'fixture-1', data: '2026-11-04', convenzione: 'Sintetico: costo 0' },
        validaOpzioni: () => true,
        validaCompletamento: risposta => {
            const c = risposta._mappaiCostruzione;
            return { stato: c && c.valide < c.chieste ? 'parziale' : 'completo', motivo: 'fixture-conteggio',
                copertura: c ? { richiesti: c.chieste, ottenuti: c.valide } : null };
        }
    }, { maxInvii: 1, maxTentativi: 1, maxOutputTokens: 2048, maxCosto: 0 });
}

test('spedisci-finto: conserva usage assente o esplicito senza correggerlo; attende la risposta', async () => {
    const { spedisciFinto } = await mod('spedisci-finto.mjs');
    const { rispostaGemini } = await mod('strategie-core.mjs');
    const r = { provider: 'google', model: 'finto', payload: {}, opzioniPonte: {}, fase: null };
    assert.equal((await spedisciFinto('x')(r)).usageMetadata, undefined);
    const usageMetadata = { promptTokenCount: 2, candidatesTokenCount: 3, totalTokenCount: 9 };
    assert.deepEqual((await spedisciFinto(rispostaGemini('x', { usageMetadata }))(r)).usageMetadata, usageMetadata);
    let consegna;
    const sp = spedisciFinto(() => new Promise(resolve => { consegna = resolve; }));
    let finita = false;
    const attesa = sp(r).then(r => { finita = true; return r; });
    assert.equal(finita, false);
    assert.equal(sp.chiamate.length, 1);
    consegna('tardi');
    assert.equal((await attesa).candidates[0].content.parts[0].text, 'tardi');
});

/* ── le strategie della via B, con il modello finto ─────────────────────── */
test('costruzione: richieste, prompt e item identici al riferimento precedente al router 0141', async () => {
    const { nuovaRichiesta } = await mod('strategie-core.mjs');
    const { registroCompleto } = await mod('strategie/registro.mjs');
    const { spedisciDaStrategia } = await mod('spedisci-finto.mjs');
    const unita = await unitaDiProva();
    // SHA-256 acquisiti sul core precedente, prima delle modifiche: solo fonte sintetica FONTE.
    const riferimenti = [
        ['copia-e-verifica', '294375f50ab2a8fbd3997f9c308b7772f08fac15b2f1c4105676d9f77d4310b3', '5f6de427ceb0765517e59403a23baaace820c2fe703a1ebdd0cbe34dafe39ac7', 'e7deb699417a358830e2b7db6f993efa533e36749ba5c8aa45c4f1497b07e37f', 'd5a33f035febd6b00a15645771b74530765cc4e9ad88dba37931baec354fc9a0'],
        ['completamento', '102cb17a8674d4bffd47d4ca4b98f11101c9a113644339c5fdb347b420568b14', '6dbec1dee2bc9185767d6f3337653a5df1b9d66d29b9640cd5f6f6dd116e122d', 'ae8561cbb9c81fb95ce6ac2fa71e05548a198cf0351b4c0acfe95524e1b53dff', 'bf2b9a0fe8d79a0015e5325cec09541fc241570e27fa772a86c8c1c3ca502ad2'],
        ['scelta-per-numero', '499f17c305974e077e28e75895d79097a4f94cfe3686caee8da746cc50313ca4', '4570e47e9cc2f35657301a9c485763d9bfbeb34bd57f7484fd6f03ca23316b6f', '213438629d3146164027fb8ad5ac0288cce45e82ba242f00b9f2ebfd9235c46f', '09157c9fa79454813fdcf0ff30ab6fdff10e3b512b6a8088d22d708655dc6d2f']
    ];
    const hash = x => crypto.createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
    for (const [nome, google, infomaniak, prompt, items] of riferimenti) for (const provider of ['google', 'infomaniak']) {
        const s = registroCompleto().trova(nome, '1'), sp = spedisciDaStrategia(s);
        const richiesta = nuovaRichiesta({ provider, model: 'm', fase: 'materiali',
            payload: { generationConfig: { maxOutputTokens: 2048, responseMimeType: 'application/json' } },
            dati: { unita, quante: 3, quanteT: 1, seme: 's' } });
        const e = await eseguiOffline(s, richiesta, sp);
        assert.equal(sp.chiamate.length, 1);
        const r = sp.chiamate[0];
        assert.equal(hash({ provider: r.provider, model: r.model, payload: r.payload, opzioniPonte: r.opzioniPonte }), provider === 'google' ? google : infomaniak, nome + ': richiesta ' + provider);
        assert.equal(hash(r.payload.contents[0].parts[0].text), prompt, nome + ': prompt');
        assert.equal(hash(e.risposta._mappaiCostruzione.items), items, nome + ': item');
    }
});

test('costruzione: dati estranei e campi delle unità estranei rifiutati prima della spedizione', async () => {
    const { nuovaRichiesta } = await mod('strategie-core.mjs');
    const { copiaEVerifica } = await mod('strategie/costruzione.mjs');
    const { spedisciDaStrategia } = await mod('spedisci-finto.mjs');
    const unita = await unitaDiProva(), sp = spedisciDaStrategia(copiaEVerifica);
    for (const dati of [{ unita, altro: true }, { unita: [{ ...unita[0], altro: true }] }]) {
        await assert.rejects(eseguiOffline(copiaEVerifica, nuovaRichiesta({ provider: 'google', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048 } }, dati }), sp), /dati/);
    }
    assert.equal(sp.chiamate.length, 0);
});

test('copia-e-verifica: una spedizione a temperatura 0,1 a righe; righe rotte e doppie scartate col motivo; item mescolati con la prova; conto per tipo e testo grezzo', async () => {
    const S = await mod('strategie-core.mjs');
    const { copiaEVerifica } = await mod('strategie/costruzione.mjs');
    const { spedisciDaStrategia, spedisciFinto } = await mod('spedisci-finto.mjs');
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const sp = spedisciDaStrategia(copiaEVerifica);
    const r = S.nuovaRichiesta({ provider: 'infomaniak', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048, responseMimeType: 'application/json' } }, dati: { unita: u, quante: 3, quanteT: 1, seme: 's' } });
    const e = await eseguiOffline(copiaEVerifica, r, sp);
    assert.equal(e.traccia.invii, 1);
    const sped = sp.chiamate[0];
    assert.equal(sped.payload.generationConfig.temperature, 0.1);
    assert.equal(sped.payload.generationConfig._respectTemp, true);
    assert.deepEqual(sped.opzioniPonte, { temperatura: 'rispetta', formato: 'righe' });
    assert.match(sped.payload.contents[0].parts[0].text, /s1 \(p\. 1\) La fotosintesi/);
    const c = e.risposta._mappaiCostruzione;
    assert.equal(c.tipo, 'mc');
    assert.equal(c.chieste, 4);
    assert.equal(c.righeIgnorate, 1);                                   // «Ecco le domande richieste.»
    assert.ok(c.scarti.some(s => s.motivi.includes('frase-sconosciuta') && s.tipo === 'D'));
    assert.equal(c.valide, c.items.length);
    assert.ok(c.perTipo.D && c.perTipo.T);
    assert.ok(typeof c.testo === 'string' && c.testo.includes('D s'));
    assert.ok(c.promptCaratteri > 500);
    assert.equal(JSON.parse(S.testoDi(e.risposta)).length, c.items.length);
    c.items.forEach(it => { assert.equal(it.options[it.correctIndex], it.correct); assert.ok(it.costruzione && it.evidenzaId); assert.ok(C.include(it.costruzione.frase.text, it.costruzione.chiave)); });
    /* due righe identiche → un item e uno scarto «domanda-doppia»; dati vuoti → nessuna spedizione; quante 0 → 0 chieste */
    const riga = 'D s1 | nelle cellule della foglia | s4:sali minerali dal terreno ; s5:si accumula nei frutti | Dove avviene la fotosintesi?';
    const e2 = await eseguiOffline(copiaEVerifica, S.nuovaRichiesta({ provider: 'google', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048 } }, dati: { unita: u, quante: 2 } }), spedisciFinto(riga + '\n' + riga));
    assert.equal(e2.risposta._mappaiCostruzione.valide, 1);
    assert.deepEqual(e2.risposta._mappaiCostruzione.scarti.map(s => s.motivi), [['domanda-doppia']]);
    const vuoto = spedisciFinto('x');
    await assert.rejects(eseguiOffline(copiaEVerifica, S.nuovaRichiesta({ provider: 'google', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048 } }, dati: { unita: [] } }), vuoto), /dati-non-validi/);
    assert.equal(vuoto.chiamate.length, 0);
    assert.equal(copiaEVerifica._stato({ unita: u, dati: { quante: 0, quanteT: 0 } }).chieste, 0);
    /* una spedizione tagliata: il motivo di fine resta nel candidato della risposta della strategia */
    const tagliata = spedisciFinto(() => ({ candidates: [{ content: { parts: [{ text: riga }] }, finishReason: 'MAX_TOKENS' }] }));
    const e3 = await eseguiOffline(copiaEVerifica, S.nuovaRichiesta({ provider: 'google', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048 } }, dati: { unita: u, quante: 1 } }), tagliata);
    assert.equal(e3.risposta.candidates[0].finishReason, 'MAX_TOKENS');
    assert.equal(e3.completamento.stato, 'parziale');
});
test('completamento e scelta-per-numero: zero copie del modello nella chiave; i distrattori uguali alla chiave e i numeri fuori elenco si contano', async () => {
    const S = await mod('strategie-core.mjs');
    const { completamento, sceltaPerNumero } = await mod('strategie/costruzione.mjs');
    const { spedisciDaStrategia } = await mod('spedisci-finto.mjs');
    const C = await mod('costruzione-core.mjs');
    const u = await unitaDiProva();
    const e1 = await eseguiOffline(completamento, S.nuovaRichiesta({ provider: 'google', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048 } }, dati: { unita: u, quante: 2, seme: 'x' } }), spedisciDaStrategia(completamento));
    const c1 = e1.risposta._mappaiCostruzione;
    assert.equal(c1.tipo, 'completamento');
    assert.equal(c1.valide, 2);
    assert.equal(c1.scarti.filter(s => s.motivo === 'distrattore-uguale-alla-chiave').length, 2);
    c1.items.forEach(it => { assert.ok(it.q.includes('______')); assert.ok(C.include(it.costruzione.frase.text, it.correct)); });
    const e2 = await eseguiOffline(sceltaPerNumero, S.nuovaRichiesta({ provider: 'google', model: 'm', fase: 'materiali', payload: { generationConfig: { maxOutputTokens: 2048 } }, dati: { unita: u, quante: 2, seme: 'x' } }), spedisciDaStrategia(sceltaPerNumero));
    const c2 = e2.risposta._mappaiCostruzione;
    assert.equal(c2.tipo, 'numero');
    assert.ok(c2.perMotivo['candidato-sconosciuto'] === 1);
    c2.items.forEach(it => assert.ok(C.include(it.costruzione.frase.text, it.correct)));
});
test('strategie: le sei del registro passano il contratto; prepara non cambia fornitore né modello; nessuna strategia tocca le chiavi', async () => {
    const S = await mod('strategie-core.mjs');
    const { STRATEGIE } = await mod('strategie/registro.mjs');
    assert.deepEqual(STRATEGIE.map(s => s.nome), ['diretta', 'senza-penalita', 'temperatura-propria', 'copia-e-verifica', 'completamento', 'scelta-per-numero']);
    const r = S.nuovaRichiesta({ provider: 'infomaniak', model: 'm', fase: 'materiali', payload: { generationConfig: { temperature: 0.5 } } });
    STRATEGIE.forEach(s => { S.verificaStrategia(s); const p = s.prepara(r); assert.equal(p.provider, 'infomaniak'); assert.equal(p.model, 'm'); });
    for (const f of ['strategie/semplici.mjs', 'strategie/costruzione.mjs', 'costruzione-core.mjs', 'strategie-core.mjs', 'unita.mjs', 'prompts.mjs']) {
        const src = fs.readFileSync(path.join(DIR, f), 'utf8');
        assert.ok(!/process\.env|spedisci-infomaniak|spedisci-gemini/.test(src), f + ' tocca chiavi o spedizioni');
    }
});

/* ── le spedizioni vere, contro un server finto: che cosa SAREBBE partito ─ */
test('spedisci-infomaniak: manopole al ponte vero, product id numerico non mascherato nel corpo, 429 ritentato, chiave mai nei messaggi, riga col nome della strategia', async () => {
    const srv = await serverFinto((r, res, n) => {
        if (n === 2) { res.writeHead(400); res.end('errore con la chiave ' + process.env.INFOMANIAK_API_KEY + ' dentro'); return; }
        if (n === 3) { res.writeHead(429, { 'retry-after': '0' }); res.end('{"error":"rate"}'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ created: 1762160099, model: MODELLO, choices: [{ message: { content: 'D s1 | x' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 } }));
    });
    try {
        await conAmbiente({ INFOMANIAK_BASE_URL_TEST: 'http://127.0.0.1:' + srv.porta, INFOMANIAK_API_KEY: 'segreto-di-prova-123456', INFOMANIAK_PRODUCT_ID: '99' }, async () => {
            const M = await import(path.join(DIR, 'spedisci-infomaniak.mjs') + '?t=' + (++ricariche));
            const S = await mod('strategie-core.mjs');
            const { senzaPenalita } = await mod('strategie/semplici.mjs');
            assert.equal(M.CHIAVE, undefined);
            const righe = [];
            const spedisci = M.creaSpedisciInfomaniak({ registro: { scrivi: r => righe.push(r) } });
            const r = S.nuovaRichiesta({ provider: 'infomaniak', model: MODELLO, payload: { contents: [{ role: 'user', parts: [{ text: 'ciao' }] }], generationConfig: { maxOutputTokens: 50, responseMimeType: 'application/json', responseSchema: { type: 'ARRAY' } } }, opzioniPonte: { formato: 'righe' } });
            // Adapter legacy isolato dal router 0141: qui si verifica soltanto il corpo HTTP loopback.
            const e = await spedisci({ ...senzaPenalita.prepara(r), strategia: senzaPenalita.nome });
            assert.equal(S.testoDi(e), 'D s1 | x');
            const c = srv.ricevute[0].corpo;
            assert.equal(srv.ricevute[0].url, '/2/ai/99/openai/v1/chat/completions');
            assert.equal(srv.ricevute[0].headers.authorization, 'Bearer segreto-di-prova-123456');
            assert.deepEqual([c.temperature, c.frequency_penalty, c.presence_penalty, c.max_tokens], [0.3, 0, 0, 50]);
            assert.equal(c.response_format, undefined);                         // formato 'righe': niente json_schema
            assert.equal(righe[0].strategia, 'senza-penalita');
            assert.equal(righe[0].chf, 1000 * 0.20 / 1e6 + 100 * 0.40 / 1e6);  // listino Gemma del catalogo
            assert.deepEqual(righe[0].penalita, [0, 0]);
            assert.equal(e._registro.chf, righe[0].chf);
            await assert.rejects(spedisci(S.nuovaRichiesta({ provider: 'infomaniak', model: MODELLO, payload: { contents: [{ role: 'user', parts: [{ text: 'x' }] }] } })), err => {
                assert.ok(!String(err.message).includes('segreto-di-prova-123456'), 'la chiave è uscita nel messaggio');
                assert.ok(String(err.message).includes('«omesso»') && String(err.message).includes('Infomaniak 400'));
                return true;
            });
            const c2 = srv.ricevute[1].corpo;
            assert.deepEqual([c2.temperature, c2.frequency_penalty, c2.presence_penalty], [0.3, 0.3, 0.1]);   // senza manopole il ponte è quello di prima
            const e3 = await spedisci(S.nuovaRichiesta({ provider: 'infomaniak', model: MODELLO, payload: { contents: [{ role: 'user', parts: [{ text: 'y' }] }] } }));
            assert.equal(S.testoDi(e3), 'D s1 | x');
            assert.equal(righe[1].tentativi429, 1);
            assert.equal(srv.ricevute.length, 4);
            await assert.rejects(spedisci({ provider: 'infomaniak', model: MODELLO, payload: { contents: [] }, opzioniPonte: { pensiero: false } }), /pensiero/);
        });
        await conAmbiente({ INFOMANIAK_BASE_URL_TEST: 'http://127.0.0.1:' + srv.porta, INFOMANIAK_API_KEY: 'k-123456', INFOMANIAK_PRODUCT_ID: '12/ab' }, async () => {
            const M = await import(path.join(DIR, 'spedisci-infomaniak.mjs') + '?t=' + (++ricariche));
            assert.throws(() => M.controllaAmbiente(), /numero/);
        });
        await conAmbiente({ INFOMANIAK_BASE_URL_TEST: 'http://evil:80', INFOMANIAK_API_KEY: 'k-123456', INFOMANIAK_PRODUCT_ID: '1' }, async () => {
            const M = await import(path.join(DIR, 'spedisci-infomaniak.mjs') + '?t=' + (++ricariche));
            assert.throws(() => M.controllaAmbiente(), /127\.0\.0\.1/);
        });
    } finally { await srv.chiudi(); }
});
test('spedisci-gemini: le chiavi `_` non partono, la manopola formato toglie lo schema solo se chiesta, la chiave sta nell’intestazione e mai nell’URL né nei messaggi, Argon raddoppia dal 1/12', async () => {
    const M0 = await mod('spedisci-gemini.mjs');
    assert.deepEqual(M0.senzaChiaviInterne({ contents: [], generationConfig: { temperature: 0.1, _respectTemp: true, responseSchema: { type: 'ARRAY' }, responseMimeType: 'application/json' } }, { formato: 'righe' }), { contents: [], generationConfig: { temperature: 0.1 } });
    assert.deepEqual(M0.senzaChiaviInterne({ contents: [], generationConfig: { _respectTemp: true, responseMimeType: 'application/json' } }, { formato: 'righe' }), { contents: [], generationConfig: {} });
    assert.deepEqual(M0.senzaChiaviInterne({ contents: [], generationConfig: { responseSchema: { type: 'ARRAY' }, temperature: 1 } }, {}), { contents: [], generationConfig: { responseSchema: { type: 'ARRAY' }, temperature: 1 } });
    assert.equal(M0.costoChf('gemini-4-argon', 1e6, 0, new Date('2026-11-15')), 2 * 0.9);
    assert.equal(M0.costoChf('gemini-4-argon', 1e6, 0, new Date('2026-12-02')), 4 * 0.9);
    assert.equal(M0.costoChf('altro', 1e6, 0), null);
    const srv = await serverFinto((r, res, n) => {
        if (n === 2) { res.writeHead(400); res.end('chiave ' + process.env.GEMINI_API_KEY + ' rifiutata'); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ modelVersion: 'gemini-4-argon-001', candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } }));
    });
    try {
        await conAmbiente({ GEMINI_BASE_URL_TEST: 'http://127.0.0.1:' + srv.porta, GEMINI_API_KEY: 'chiave-google-di-prova-1', GEMINI_USD_CHF: '0.9' }, async () => {
            const M = await import(path.join(DIR, 'spedisci-gemini.mjs') + '?t=' + (++ricariche));
            assert.equal(M.CHIAVE, undefined);
            const righe = [];
            const spedisci = M.creaSpedisciGemini({ registro: { scrivi: r => righe.push(r) } });
            const risp = await spedisci({ provider: 'google', model: 'gemini-4-argon', payload: { contents: [], generationConfig: { _respectTemp: true, temperature: 0.1 } }, opzioniPonte: { pensiero: false }, strategia: 'temperatura-propria' });
            assert.equal(risp.candidates[0].content.parts[0].text, 'ok');
            assert.equal(srv.ricevute[0].url, '/v1beta/models/gemini-4-argon:generateContent');
            assert.ok(!srv.ricevute[0].url.includes('key='));
            assert.equal(srv.ricevute[0].headers['x-goog-api-key'], 'chiave-google-di-prova-1');
            assert.deepEqual(srv.ricevute[0].corpo.generationConfig, { temperature: 0.1, thinkingConfig: { thinkingBudget: 0 } });
            assert.equal(righe[0].strategia, 'temperatura-propria');
            assert.equal(righe[0].model, 'gemini-4-argon-001');
            assert.ok(Math.abs(righe[0].chf - (1000 * 2 + 100 * 10) / 1e6 * 0.9 * (new Date() >= new Date('2026-12-01T00:00:00Z') ? 2 : 1)) < 1e-9);
            await assert.rejects(spedisci({ provider: 'google', model: 'gemini-4-argon', payload: { contents: [] }, opzioniPonte: {} }), err => {
                assert.ok(!String(err.message).includes('chiave-google-di-prova-1') && String(err.message).includes('«omesso»'));
                return true;
            });
        });
        await conAmbiente({ GEMINI_BASE_URL_TEST: 'http://evil:80', GEMINI_API_KEY: 'k-123456' }, async () => {
            const M = await import(path.join(DIR, 'spedisci-gemini.mjs') + '?t=' + (++ricariche));
            assert.throws(() => M.controllaAmbiente(), /127\.0\.0\.1/);
        });
    } finally { await srv.chiudi(); }
});

/* ── cassa, genera --secco, M0 ──────────────────────────────────────────── */
test('genera: i sei corpi delle richieste coincidono con il consumer precedente al router', async () => {
    const G = await mod('genera.mjs');
    const { nuovaCassa } = await mod('cassa.mjs');
    const { registroCompleto } = await mod('strategie/registro.mjs');
    const { spedisciDaStrategia } = await mod('spedisci-finto.mjs');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ppc-payload-'));
    // Riferimento acquisito da MappAI-0140 invariato, con scrivi finto e cassa solo in memoria.
    const corpi = [
        ['copia-e-verifica', '35ba0eb7a67783268a2543757f74a1e13ec0ba827a3491af3800b5ecbe460f9c', 'df68566e07ba8a235eae98059ba9839093e3a513f2b93403376267aac4e2b260'],
        ['completamento', '1ab45f869c7cbef835c02a5717f5d265d5f7e81e5af6812661de473b569606ca', '5177a16bfb8729ad9d1142eae19bac2c12ba8158867b9976819fac7be1f4239c'],
        ['scelta-per-numero', '53e09ef7d19c1735997e81c549809a6be53cb7f48d76d932619939b363a17eac', '08e2343f5c13b74708f741c143bcaeb3c7bfc4b0a53677b35d53938ef7ec4be3']
    ];
    for (const [nome, google, infomaniak] of corpi) for (const provider of ['google', 'infomaniak']) {
        const o = G.argomenti(['--secco', '--giri', '1', '--quante', '3', '--quanteT', '1', '--fornitore', provider, '--modello', 'm', '--braccio', nome, '--out', out]);
        const strategia = registroCompleto().trova(nome, '1');
        const spedisci = spedisciDaStrategia(strategia, { usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } });
        await G.giro({ o, casi: [{ nome: 'foto', ...FONTE }], strategia, spedisci, cassa: nuovaCassa({ tetto: 1 }), scrivi: () => {}, righe: [] });
        assert.equal(spedisci.chiamate.length, 1);
        const r = spedisci.chiamate[0];
        const corpo = { provider: r.provider, model: r.model, payload: r.payload, opzioniPonte: r.opzioniPonte };
        assert.equal(crypto.createHash('sha256').update(JSON.stringify(corpo)).digest('hex'), provider === 'google' ? google : infomaniak, nome + ': consumer ' + provider);
    }
});

test('genera: quantità iniziale 6 con due buchi disponibili resta parziale 2/6 nel rapporto', async () => {
    const G = await mod('genera.mjs');
    const { nuovaCassa } = await mod('cassa.mjs');
    const { completamento } = await mod('strategie/costruzione.mjs');
    const { spedisciDaStrategia } = await mod('spedisci-finto.mjs');
    const caso = { nome: 'breve', sourceId: 'fixture-due-frasi', title: 'Due frasi', pages: [{ n: 1,
        text: 'La fotosintesi produce glucosio nelle foglie delle piante. Le radici assorbono acqua e minerali dal terreno.' }] };
    const o = G.argomenti(['--secco', '--giri', '1', '--quante', '6', '--quanteT', '4', '--braccio', 'completamento', '--modello', 'finto',
        '--out', fs.mkdtempSync(path.join(os.tmpdir(), 'ppc-quantita-'))]);
    const spedisci = spedisciDaStrategia(completamento, { usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } });
    const righe = [], scritti = [];
    await G.giro({ o, casi: [caso], strategia: completamento, spedisci, cassa: nuovaCassa({ tetto: 1 }), righe,
        scrivi: (file, dati) => scritti.push({ file, dati }) });
    assert.equal(spedisci.chiamate.length, 1);
    assert.equal(righe[0].valide, 2);
    assert.equal(righe[0].completamento.stato, 'parziale');
    assert.deepEqual(righe[0].completamento.copertura, { richiesti: 6, ottenuti: 2 });
    assert.equal(righe[0].chieste, 6);
    assert.equal(righe[0].chiesteNelPrompt, 2);
    assert.equal(scritti[0].dati.rapporto.chieste, 6);
    assert.match(G.rapportoMd(righe, 'fixture', nuovaCassa({ tetto: 1 })), /2 \/ 6/);
});

test('genera: un risultato legacy dello stesso braccio blocca la ripresa senza spedizioni o sovrascritture', async () => {
    const G = await mod('genera.mjs');
    const { nuovaCassa } = await mod('cassa.mjs');
    const { completamento } = await mod('strategie/costruzione.mjs');
    const { spedisciDaStrategia } = await mod('spedisci-finto.mjs');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ppc-legacy-'));
    const o = G.argomenti(['--secco', '--giri', '1', '--braccio', 'completamento', '--modello', 'finto', '--out', out]);
    const braccio = G.nomeBraccio(o), dir = path.join(out, 'giri', 'completamento-finto');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'foto-intera-g1.json');
    const base = { braccio, chieste: 2, valide: 2, chiesteNelPrompt: 2,
        completamento: { stato: 'completo', motivo: 'fixture', copertura: { richiesti: 2, ottenuti: 2 } },
        contabilita: { stato: 'completa', totaleNoto: 0, accantonamenti: 0, tentativiSenzaUsage: 0 } };
    for (const rapporto of [{ braccio }, { ...base, versioneStrategia: 1 }, { ...base, versioneStrategia: '1', completamento: null },
        { ...base, versioneStrategia: '1', contabilita: null }]) {
        const prima = JSON.stringify({ rapporto, items: [{ id: 'item-sintetico' }] });
        fs.writeFileSync(file, prima);
        const spedisci = spedisciDaStrategia(completamento), cassa = nuovaCassa({ tetto: 1 });
        let scritture = 0;
        await assert.rejects(G.giro({ o, casi: [{ nome: 'foto', ...FONTE }], strategia: completamento, spedisci, cassa,
            righe: [], scrivi: () => { scritture++; } }), /risultato-legacy-non-riprendibile:.*cartella --out nuova/);
        assert.equal(spedisci.chiamate.length, 0);
        assert.equal(cassa.stato().chiamate, 0);
        assert.equal(scritture, 0);
        assert.equal(fs.readFileSync(file, 'utf8'), prima);
    }
});

test('cassa: prenotazione ×1, arresto oltre il tetto, stato su file', async () => {
    const { nuovaCassa, CassaEsaurita } = await mod('cassa.mjs');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cassa-')), 'cassa.json');
    const c = nuovaCassa({ tetto: 1, file });
    assert.equal(c.stima({ tokIn: 1e6, tokOut: 0, prezzoIn: 0.2, prezzoOut: 0.4 }), 0.2);
    assert.equal(c.stima({ tokIn: 1, tokOut: 1, prezzoIn: null, prezzoOut: null }), null);
    const ticket = c.prenota(0.6);
    assert.throws(() => c.prenota(0.5), CassaEsaurita);
    c.chiudi(ticket, 0.6, { inviata: true });
    c.chiudi(c.prenota(0.2), null, { inviata: true });
    assert.equal(c.stato().accantonato, 0.2);
    assert.equal(c.stato().chiamate, 2);
    assert.equal(c.stato().nonPrezzate, 1);
    assert.throws(() => c.prenota(0.5), /cassa esaurita/);
    assert.deepEqual(nuovaCassa({ tetto: 1, file }).stato(), c.stato());
    assert.throws(() => nuovaCassa({}), /tetto/);
});
test('genera --secco: giri, set giocabili nella forma del piano, rapporto per tipo, nessuna chiamata; riprende dai file senza perdere gli item; un altro modello non riprende i file del primo', async () => {
    const G = await mod('genera.mjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppc-'));
    const casi = path.join(dir, 'casi'); fs.mkdirSync(casi);
    fs.writeFileSync(path.join(casi, 'foto.json'), JSON.stringify(FONTE));
    fs.writeFileSync(path.join(casi, 'rami.json'), JSON.stringify(Object.assign({}, FONTE, { title: 'Con rami', unita: { rami: [{ label: 'piante ossigeno giorno notte' }, { label: 'fotosintesi clorofilla luce glucosio' }] } })));
    const out = path.join(dir, 'out');
    const argv = ['--casi', casi, '--braccio', 'copia-e-verifica', '--modello', MODELLO, '--giri', '2', '--quante', '3', '--quanteT', '1', '--secco', '--out', out, '--tetto', '5', '--senza-penalita'];
    const r = await G.main(argv, { log: () => {} });
    const braccio = 'copia-e-verifica+senza-penalita@' + SLUG, cartella = 'copia-e-verifica-senza-penalita-' + SLUG;
    assert.equal(r.righe.filter(x => !x.vuoto).length, 6);                   // (1 intera + 2 rami) × 2 giri
    assert.ok(r.md.includes('braccio `' + braccio + '`') && r.md.includes('per tipo'));
    assert.equal(r.fermato, null);
    const sets = fs.readdirSync(path.join(out, 'set')).sort();
    assert.deepEqual(sets, ['foto-g1', 'foto-g2', 'rami-g1', 'rami-g2'].map(x => 'set-costruzione-' + cartella + '-' + x + '.json'));
    const set = JSON.parse(fs.readFileSync(path.join(out, 'set', sets[2]), 'utf8'));
    assert.equal(set.mode, 'quiz'); assert.equal(set.type, 'Scelta Multipla'); assert.ok(set.id && set.items.length >= 2 && set._mappa);
    set.items.forEach(it => { assert.ok(it.options.length >= 3); assert.equal(it.options[it.correctIndex], it.correct); assert.ok(it.costruzione); });
    assert.equal(set.generation.strategia, 'copia-e-verifica');
    assert.deepEqual(set.generation.manopole, { penalita: false });
    assert.ok(set.clone.includes(braccio));
    const fileGiro = path.join(out, 'giri', cartella, 'foto-intera-g1.json');
    const giro = JSON.parse(fs.readFileSync(fileGiro, 'utf8'));
    assert.equal(giro.rapporto.chiamate, 1); assert.equal(giro.rapporto.chieste, 4); assert.ok(giro.scarti.length >= 1); assert.ok(typeof giro.testo === 'string');
    assert.equal(giro.rapporto.braccio, braccio); assert.equal(giro.rapporto.modello, MODELLO); assert.ok(giro.rapporto.perTipo.D);
    assert.ok(fs.existsSync(path.join(out, 'rapporto-' + cartella + '.md')));
    /* ripresa totale: nessun giro si rifà, i set restano uguali */
    const setPrima = fs.readFileSync(path.join(out, 'set', sets[2]), 'utf8');
    const r2 = await G.main(argv, { log: () => {}, scrivi: (f, d) => { if (f.includes(path.sep + 'giri' + path.sep)) throw new Error('riscrittura non attesa: ' + f); fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d, null, 2)); } });
    assert.equal(r2.righe.filter(x => !x.vuoto).length, 6);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'set', sets[2]), 'utf8')).items.length, JSON.parse(setPrima).items.length);
    assert.equal(r2.cassa.chiamate, 6);
    /* ripresa parziale: un file di giro tolto (e uno rotto) → si rifanno solo quelli, il set del giro tiene tutti gli item */
    const fileRami = fs.readdirSync(path.join(out, 'giri', cartella)).filter(f => f.startsWith('rami-') && f.endsWith('-g1.json')).sort();
    assert.equal(fileRami.length, 2);
    fs.unlinkSync(path.join(out, 'giri', cartella, fileRami[1]));
    fs.writeFileSync(path.join(out, 'giri', cartella, fileRami[0]), '');
    const r3 = await G.main(argv, { log: () => {} });
    assert.equal(r3.righe.filter(x => !x.vuoto).length, 6);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'set', sets[2]), 'utf8')).items.length, JSON.parse(setPrima).items.length);
    /* un altro modello sullo stesso braccio: cartella, cassa e set propri */
    const r4 = await G.main(argv.map(a => a === MODELLO ? 'mistralai/Mistral-Small-4-119B-2603' : a), { log: () => {} });
    assert.equal(r4.righe.filter(x => !x.vuoto).length, 6);
    assert.ok(fs.existsSync(path.join(out, 'giri', 'copia-e-verifica-senza-penalita-mistralai-mistral-small-4-119b-2603')));
    assert.equal(fs.readdirSync(path.join(out, 'set')).length, 8);
});
test('genera: argomenti, bracci, fornitore e --out; non-secco rifiutato prima di leggere casi o creare cassa', async () => {
    const G = await mod('genera.mjs');
    assert.equal(G.argomenti(['--braccio', 'x', '--secco', '--giri', '1', '--senza-penalita']).senzaPenalita, true);
    assert.throws(() => G.argomenti(['--giri', 'tre']), /numero/);
    assert.throws(() => G.argomenti(['--giri', '1', '--modello']), /vuole un valore/);
    assert.equal(G.nomeBraccio({ braccio: 'completamento', senzaPenalita: false, modello: MODELLO }), 'completamento@' + SLUG);
    await assert.rejects(G.main(['--casi', '/nessuno'], { log: () => {} }), /uso:/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppc2-'));
    const casi = path.join(dir, 'casi'); fs.mkdirSync(casi);
    fs.writeFileSync(path.join(casi, 'foto.json'), JSON.stringify(FONTE));
    const out = path.join(dir, 'out');
    const base = ['--casi', casi, '--modello', MODELLO, '--giri', '1', '--out', out];
    await assert.rejects(G.main(base.concat(['--braccio', 'diretta', '--secco']), { log: () => {} }), /braccio non di costruzione/);
    await assert.rejects(G.main(base.concat(['--braccio', 'completamento', '--fornitore', 'openai', '--secco']), { log: () => {} }), /fornitore sconosciuto/);
    await assert.rejects(G.main(base.concat(['--braccio', 'completamento', '--secco', '--out', path.join(G.RADICE, 'public', 'x')]), { log: () => {} }), /dentro il repo/);
    for (const provider of ['google', 'infomaniak']) {
        await assert.rejects(G.main(['--casi', '/nessuno', '--braccio', 'completamento', '--fornitore', provider, '--modello', 'finto', '--out', out], { log: () => {} }), /trasporto-reale-non-disponibile/);
    }
    assert.equal(fs.existsSync(out), false);
    const src = fs.readFileSync(path.join(DIR, 'genera.mjs'), 'utf8');
    assert.ok(!/process\.env|spedisci-infomaniak|spedisci-gemini/.test(src), 'il consumer non importa adapter né legge credenziali');
});
test('misura-secca (M0): frase in una unità, a cavallo di due, in nessuna; `correct` alla lettera; BM25 nelle prime 5 col testo seminato (`dopo`) e col testo giusto (`prima`)', async () => {
    const M = await mod('misura-secca.mjs');
    const u = await unitaDiProva();
    const semi = [
        { id: 'a', fonte: 'Le piante producono ossigeno durante il giorno', prima: 'Le piante producono ossigeno durante il giorno', dopo: 'le piante producono ossigeno di notte' },
        { id: 'b', fonte: 'e la trasforma in energia chimica. Le radici delle piante assorbono acqua', affermazione: 'energia chimica radici' },
        { id: 'c', fonte: 'frase che non esiste nella scheda', dopo: 'niente' },
        { id: 'd', frase: u[5].text }
    ];
    const s = M.misuraSemi(u, semi);
    assert.deepEqual(s.esiti.map(e => e.dove), ['una', 'adiacenti', 'nessuna', 'una']);
    assert.equal(s.una, 2); assert.equal(s.adiacenti, 1); assert.equal(s.nessuna, 1);
    assert.equal(s.esiti[0].top5, true); assert.equal(s.esiti[0].primaTop5, true);
    assert.equal(s.esiti[1].primaTop5, null);
    assert.equal(s.esiti[3].top5, null);
    assert.equal(s.conTop5, 2); assert.equal(s.conPrimaTop5, 1);
    const t = M.misuraSet(u, { items: [{ q: 'x', options: ['nelle cellule della foglia', 'altro'], correct: 'nelle cellule della foglia' }, { q: 'y', options: ['a', 'b'], correctIndex: 1 }, { q: 'aperta' }] });
    assert.equal(t.mc, 2); assert.equal(t.allaLettera, 1);
});
test('casi-da-0140: la Volpe è «intera» (sourceId dalla fonte, nome dalla provenienza), la Svizzera prende i rami da --rami e il nome da `nome`; mai sourceEntries', async () => {
    const K = await mod('casi-da-0140.mjs');
    const v = K.casoVolpe({ bozza: { source: { sourceId: 'src-v', title: 'La volpe', provenance: { name: 'volpe.pdf', pages: [{ n: 1, text: 'Uno.' }, { n: 2, text: '' }] } } } });
    assert.deepEqual(v, { sourceId: 'src-v', title: 'volpe.pdf', pages: [{ n: 1, text: 'Uno.' }], unita: 'intera' });
    const s = K.casoSvizzera({ manifest: { review: { sources: [{ nome: 'CH.pdf', pages: [{ n: 1, text: 'Due.' }], sourceEntries: [{ text: 'no' }] }] } } }, [{ label: 'Economia' }]);
    assert.deepEqual(s.unita, { rami: [{ label: 'Economia', query: 'Economia' }] });
    assert.equal(s.title, 'CH.pdf');
    assert.equal(s.pages.length, 1);
    assert.throws(() => K.casoVolpe({}), /provenance/);
});
