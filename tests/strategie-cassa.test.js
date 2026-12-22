const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const modulo = import('../tools/prova-per-costruzione/cassa.mjs');
function fileTemporaneo(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'router-cassa-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return path.join(dir, 'cassa.json');
}

test('tetto: solo numeri finiti positivi; il limite non viene convertito implicitamente', async () => {
    const { nuovaCassa } = await modulo;
    for (const tetto of [undefined, null, 0, -1, Infinity, NaN, '1', true]) {
        assert.throws(() => nuovaCassa({ tetto }), /tetto/);
    }
    assert.equal(nuovaCassa({ tetto: 1 }).stato().resto, 1);
});

test('stima: convalida token e prezzi, distingue prezzo assente e zero esplicito', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const dati = { tokIn: 1e6, tokOut: 2e6, prezzoIn: 0.2, prezzoOut: 0.4 };
    assert.equal(c.stima(dati), 1);
    assert.equal(c.stima({ ...dati, prezzoOut: null }), null);
    assert.equal(c.stima({ ...dati, prezzoIn: 0, prezzoOut: 0 }), 0);
    for (const campo of ['tokIn', 'tokOut', 'prezzoIn', 'prezzoOut']) {
        for (const valore of [-1, Infinity, NaN, '1']) {
            assert.throws(() => c.stima({ ...dati, [campo]: valore }), /cassa/);
        }
    }
    assert.throws(() => c.stima({ ...dati, tokIn: 0.5 }), /token/);
    assert.throws(() => c.stima({ ...dati, tokIn: -1, prezzoOut: null }), /token/);
    assert.throws(() => c.stima({ ...dati, prezzoIn: Number.MAX_VALUE }), /finita/);
});

test('prenotazione: massimo noto finito, saldo immutato al rifiuto', async () => {
    const { nuovaCassa, CassaEsaurita } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const prima = c.stato();
    for (const massimo of [undefined, null, -1, Infinity, NaN, '0', true]) {
        assert.throws(() => c.prenota(massimo), /massimo/);
        assert.deepEqual(c.stato(), prima);
    }
    c.prenota(0.6);
    assert.throws(() => c.prenota(0.5), CassaEsaurita);
    assert.equal(c.stato().prenotato, 0.6);
    assert.equal(c.stato().resto, 0.4);
});

test('ticket opaco, legato alla cassa, chiuso una sola volta; snapshot indipendente', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const altra = nuovaCassa({ tetto: 1 });
    const ticket = c.prenota(0.5);
    assert.equal(Object.isFrozen(ticket), true);
    assert.deepEqual(Object.keys(ticket), []);
    assert.throws(() => altra.chiudi(ticket, 0.1, { inviata: true }), /ticket/);
    assert.throws(() => c.chiudi({}, 0.1, { inviata: true }), /ticket/);
    const esito = c.chiudi(ticket, 0.2, { inviata: true });
    assert.equal(esito.eccedenza, false);
    assert.equal(esito.speso, 0.2);
    assert.equal(esito.prenotato, 0);
    assert.equal(esito.chiamate, 1);
    assert.throws(() => c.chiudi(ticket, 0.2, { inviata: true }), /chiuso/);
    esito.speso = 999;
    const stato = c.stato(); stato.resto = 999;
    assert.equal(c.stato().speso, 0.2);
    assert.equal(c.stato().resto, 0.8);
});

test('due esecuzioni concorrenti contendono lo stesso ultimo saldo prima del trasporto', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    let trasporti = 0;
    let completa;
    const attesa = new Promise(resolve => { completa = resolve; });
    const esegui = async () => {
        const ticket = c.prenota(0.6);
        trasporti++;
        await attesa;
        c.chiudi(ticket, 0.4, { inviata: true });
    };
    const primo = esegui();
    const secondo = assert.rejects(esegui(), /cassa esaurita/);
    assert.equal(trasporti, 1);
    assert.equal(c.stato().prenotato, 0.6);
    completa();
    await Promise.all([primo, secondo]);
    assert.equal(c.stato().speso, 0.4);
    assert.equal(c.stato().chiamate, 1);
});

test('invio impedito: libera il massimo senza contare una chiamata', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const prima = c.stato();
    const ticket = c.prenota(1);
    c.chiudi(ticket, null, { inviata: false });
    assert.deepEqual(c.stato(), prima);
    c.chiudi(c.prenota(0), 0, { inviata: false });
    assert.deepEqual(c.stato(), prima);
});

test('costo ignoto: conserva massimo e contabilità incompleta, senza sommarlo al noto', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    c.chiudi(c.prenota(0.6), null, { inviata: true });
    c.chiudi(c.prenota(0.4), 0.2, { inviata: true });
    assert.equal(c.stato().speso, 0.2);
    assert.equal(c.stato().accantonato, 0.6);
    assert.equal(c.stato().prenotato, 0);
    assert.equal(c.stato().nonPrezzate, 1);
    assert.equal(c.stato().chiamate, 2);
    assert.ok(Math.abs(c.stato().resto - 0.2) < 1e-12);
    assert.throws(() => c.prenota(0.3), /cassa esaurita/);
});

test('chiusura invalida non consuma il ticket e non modifica lo stato', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const ticket = c.prenota(1);
    const prima = c.stato();
    for (const costo of [undefined, -1, Infinity, NaN, '0']) {
        assert.throws(() => c.chiudi(ticket, costo, { inviata: true }), /costo/);
        assert.deepEqual(c.stato(), prima);
    }
    for (const opzioni of [undefined, {}, { inviata: 1 }, { inviata: true, altro: true }]) {
        assert.throws(() => c.chiudi(ticket, 0, opzioni), /inviata/);
        assert.deepEqual(c.stato(), prima);
    }
    assert.throws(() => c.chiudi(ticket, 0.2, { inviata: false }), /non inviato/);
    assert.deepEqual(c.stato(), prima);
    c.chiudi(ticket, 0, { inviata: true });
    assert.equal(c.stato().chiamate, 1);
});

test('costo oltre massimo: registra il consumo e blocca anche se resta budget', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const pendente = c.prenota(0.2);
    const esito = c.chiudi(c.prenota(0.3), 0.4, { inviata: true });
    assert.equal(esito.eccedenza, true);
    assert.equal(esito.speso, 0.4);
    assert.equal(esito.bloccata, true);
    assert.throws(() => c.prenota(0), /cassa esaurita/);
    c.chiudi(pendente, 0.1, { inviata: true });
    assert.equal(c.stato().speso, 0.5);
    assert.equal(c.stato().chiamate, 2);
});

test('costo oltre tetto: resta registrato e resto non diventa negativo', async () => {
    const { nuovaCassa } = await modulo;
    const c = nuovaCassa({ tetto: 1 });
    const esito = c.chiudi(c.prenota(0.5), 2, { inviata: true });
    assert.equal(esito.speso, 2);
    assert.equal(esito.resto, 0);
    assert.equal(esito.eccedenza, true);
    assert.throws(() => c.prenota(0), /cassa esaurita/);
});

test('persistenza: prenotazione su disco prima del ritorno; costo noto una sola volta', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    const ticket = c.prenota(0.7);
    const prenotata = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(prenotata.versione, 1);
    assert.equal(prenotata.prenotazioni.length, 1);
    assert.equal(prenotata.prenotazioni[0].massimo, 0.7);
    c.chiudi(ticket, 0.4, { inviata: true });
    const riaperta = nuovaCassa({ tetto: 1, file });
    assert.deepEqual(riaperta.stato(), c.stato());
    assert.equal(riaperta.stato().speso, 0.4);
    assert.equal(riaperta.stato().accantonato, 0);
});

test('riavvio con prenotazioni aperte: incerto accantonato una volta e cassa bloccata', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    c.chiudi(c.prenota(0.1), 0.1, { inviata: true });
    c.prenota(0.2); c.prenota(0.3);
    const riaperta = nuovaCassa({ tetto: 1, file });
    assert.equal(riaperta.stato().prenotato, 0);
    assert.equal(riaperta.stato().accantonato, 0.5);
    assert.equal(riaperta.stato().speso, 0.1);
    assert.equal(riaperta.stato().nonPrezzate, 2);
    assert.equal(riaperta.stato().chiamate, 3);
    assert.equal(riaperta.stato().bloccata, true);
    assert.throws(() => riaperta.prenota(0.1), /cassa esaurita/);
    assert.deepEqual(nuovaCassa({ tetto: 1, file }).stato(), riaperta.stato());
});

test('costo ignoto chiuso e blocco per eccedenza sopravvivono alla riapertura', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    c.chiudi(c.prenota(0.2), null, { inviata: true });
    c.chiudi(c.prenota(0.2), 1.5, { inviata: true });
    const altra = nuovaCassa({ tetto: 1, file });
    assert.deepEqual(altra.stato(), c.stato());
    assert.equal(altra.stato().accantonato, 0.2);
    assert.equal(altra.stato().speso, 1.5);
    assert.throws(() => altra.prenota(0), /cassa esaurita/);
});

test('ledger corrotto/legacy rifiutato, senza ripartire silenziosamente da zero', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    c.chiudi(c.prenota(0), 0, { inviata: false });
    const valido = JSON.parse(fs.readFileSync(file, 'utf8'));
    const casi = [
        { tetto: 1, speso: 0, chiamate: 0, nonPrezzate: 0 },
        { ...valido, versione: 999 }, { ...valido, speso: -1 },
        { ...valido, speso: null }, { ...valido, speso: 0.1 }, { ...valido, chiamate: 0.5 },
        { ...valido, chiamate: 2 },
        { ...valido, nonPrezzate: 1 }, { ...valido, accantonato: -1 },
        { ...valido, bloccata: 'false' }, { ...valido, campoEstraneo: 1 },
        { ...valido, prenotazioni: [{ id: 1, massimo: 0.8 }, { id: 1, massimo: 0.8 }] },
        { ...valido, prenotazioni: [{ id: 0, massimo: null }] },
        { ...valido, accantonato: 2, chiamate: 1, nonPrezzate: 1 }
    ];
    for (const dati of casi) {
        const prima = JSON.stringify(dati);
        fs.writeFileSync(file, prima);
        assert.throws(() => nuovaCassa({ tetto: 1, file }), /cassa/);
        assert.equal(fs.readFileSync(file, 'utf8'), prima);
    }
    fs.writeFileSync(file, '{');
    assert.throws(() => nuovaCassa({ tetto: 1, file }), /cassa/);
});

test('tetto riaperto non scende sotto impegni noti o incerti', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    c.chiudi(c.prenota(0.4), 0.4, { inviata: true });
    c.chiudi(c.prenota(0.3), null, { inviata: true });
    assert.throws(() => nuovaCassa({ tetto: 0.6, file }), /tetto/);
    assert.equal(nuovaCassa({ tetto: 0.8, file }).stato().tetto, 0.8);
});

test('errore persistendo prenotazione: nessun saldo prenotato in memoria', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    fs.mkdirSync(file);
    const prima = c.stato();
    assert.throws(() => c.prenota(0.5), /cassa.*persistenza/);
    assert.deepEqual(c.stato(), prima);
});

test('errore persistendo chiusura: costo conservato, ticket chiuso e cassa bloccata', async t => {
    const { nuovaCassa } = await modulo;
    const file = fileTemporaneo(t);
    const c = nuovaCassa({ tetto: 1, file });
    const ticket = c.prenota(0.5);
    const prima = fs.readFileSync(file);
    fs.rmSync(file); fs.mkdirSync(file);
    assert.throws(() => c.chiudi(ticket, 0.2, { inviata: true }), /cassa.*persistenza/);
    assert.equal(c.stato().speso, 0.2);
    assert.equal(c.stato().bloccata, true);
    assert.throws(() => c.chiudi(ticket, 0.2, { inviata: true }), /chiuso/);
    assert.throws(() => c.prenota(0), /cassa esaurita/);
    fs.rmdirSync(file); fs.writeFileSync(file, prima);
    const riaperta = nuovaCassa({ tetto: 1, file });
    assert.equal(riaperta.stato().accantonato, 0.5);
    assert.equal(riaperta.stato().bloccata, true);
});
