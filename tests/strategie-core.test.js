const test = require('node:test');
const assert = require('node:assert/strict');
const C = import('../tools/prova-per-costruzione/strategie-core.mjs');
const K = import('../tools/prova-per-costruzione/cassa.mjs');
const limite = { maxInvii: 2, maxTentativi: 2, maxOutputTokens: 1000, maxCosto: 1 };
const listino = { valuta: 'CHF', versione: 'fixture-1', data: '2026-11-04', convenzione: 'costo sintetico per tentativo' };
async function ambiente(extra = {}) {
    const c = await C, k = await K;
    const invii = [];
    const risposta = (finish = 'STOP', n = 600) => c.rispostaGemini('fixture', { usageMetadata: { candidatesTokenCount: n } }, finish);
    const s = modifiche => c.congelaProfondo({ nome: 'fixture', versione: '1', fornitori: ['google', 'infomaniak'], fasiAmmesse: ['materiali', null],
        opzioniAmmesse: [], maxInvii: 2, validaDati: d => d === null || (Object.keys(d).length === 1 && Number.isInteger(d.quantita)),
        prepara: r => r, esegui: async ({ richiesta, spedisci }) => spedisci(richiesta), ...modifiche });
    const r = modifiche => c.nuovaRichiesta({ provider: 'google', model: 'fixture', fase: 'materiali',
        payload: { contents: [{ role: 'user', parts: [{ text: 'testo inventato' }] }], generationConfig: { maxOutputTokens: 1000 } }, ...modifiche });
    const cassa = k.nuovaCassa({ tetto: 1 });
    const servizi = { cassa, listino, massimoCosto: () => 0.3, costoRisposta: () => 0.1,
        spedisci: async richiesta => { invii.push(richiesta); return risposta(); },
        validaCompletamento: () => ({ stato: 'completo', motivo: 'fixture-strutturale', copertura: null }), ...extra };
    return { ...c, s, r, servizi, cassa, invii, risposta, run: (strategia = s(), richiesta = r(), sv = servizi, l = limite) => c.eseguiConStrategia(strategia, richiesta, sv, l) };
}

test('R01 prepara in-place: provider/modello respinti, originale intatto, zero invii', async () => {
    for (const campo of ['provider', 'model']) {
        const a = await ambiente(), r = a.r(), prima = JSON.stringify(r);
        await assert.rejects(a.run(a.s({ prepara: x => { x[campo] = campo === 'provider' ? 'infomaniak' : 'altro'; return x; } }), r), { code: 'prepara-ha-cambiato-fornitore-o-modello' });
        assert.equal(JSON.stringify(r), prima); assert.equal(a.invii.length, 0);
    }
});
test('R01 prepara: qualunque proprietà fuori generationConfig/opzioni, anche annidata, è sorvegliata', async () => {
    const mutazioni = [r => { r.payload.contents[0].parts[0].text = 'altro'; }, r => { r.payload.safetySettings = []; },
        r => { r.fase = null; }, r => { r.dati.quantita = 2; }];
    for (const modifica of mutazioni) {
        const a = await ambiente();
        await assert.rejects(a.run(a.s({ prepara: r => { modifica(r); return r; } }), a.r({ dati: { quantita: 6 } })), { code: 'prepara-ha-toccato-altro' });
        assert.equal(a.invii.length, 0);
    }
});
test('R01/R08 seconda richiesta: identità/dati sorvegliati anche dopo una risposta valida', async () => {
    for (const delta of [{ provider: 'infomaniak' }, { model: 'altro' }, { fase: null }, { dati: { quantita: 2 } }]) {
        const a = await ambiente();
        const esito = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); return spedisci({ ...richiesta, ...delta }); } }));
        assert.equal(esito.completamento.stato, 'errore'); assert.equal(a.invii.length, 1);
        assert.equal(a.testoDi(esito.risposta), 'fixture'); assert.equal(esito.contabilita.totaleNoto, 0.1);
    }
});
test('R01 opzioni riconosciute, ammesse dalla strategia e applicabili al modello', async () => {
    const a = await ambiente();
    await assert.rejects(a.run(a.s(), a.r({ opzioniPonte: { penalita: false } })), { code: 'opzione-non-ammessa' });
    assert.throws(() => a.r({ opzioniPonte: { sconosciuta: true } }), { code: 'manopola-sconosciuta' });
    const s = a.s({ opzioniAmmesse: ['pensiero'] }), r = a.r({ opzioniPonte: { pensiero: false } });
    const e = await a.run(s, r, { ...a.servizi, validaOpzioni: () => false });
    assert.equal(e.completamento.motivo, 'opzione-non-applicabile'); assert.equal(a.invii.length, 0);
});
test('R02 dati chiusi, serializzabili, separati dal chiamante e congelati in profondità', async () => {
    const a = await ambiente();
    for (const dati of [{ ignoto: true }, { quantita: '6' }]) await assert.rejects(a.run(a.s(), a.r({ dati })), { code: 'dati-non-validi' });
    for (const dati of [{ x: undefined }, { x: NaN }, { x: () => 1 }, new Date(), { x: BigInt(1) }]) assert.throws(() => a.r({ dati }), { code: 'dati-non-serializzabili' });
    const ciclo = {}; ciclo.x = ciclo; assert.throws(() => a.r({ dati: ciclo }));
    const dati = { quantita: 6 }, r = a.r({ dati }); dati.quantita = 1;
    assert.equal(r.dati.quantita, 6); assert.equal(Object.isFrozen(r.dati), true);
    assert.equal(Object.isFrozen(r.payload.contents[0].parts[0]), true);
});
test('R02 dati necessari assenti vengono rifiutati prima del trasporto', async () => {
    const a = await ambiente(); await assert.rejects(a.run(a.s({ validaDati: d => d !== null })), { code: 'dati-non-validi' });
    assert.equal(a.invii.length, 0);
});
test('R02 selezione prima della pulizia: marcatore non parte', async () => {
    const a = await ambiente(), registro = a.nuovoRegistro(), s = a.s(); registro.iscrivi(s);
    const r = a.r({ payload: { contents: [{ parts: [{ text: 'fixture' }] }], generationConfig: { maxOutputTokens: 1000, _strategia: 'fixture@1' } } });
    assert.equal(a.scegli({ registro, acceso: true, richiesta: r }), s);
    await a.run(s, r); assert.equal('_strategia' in a.invii[0].payload.generationConfig, false);
    assert.equal(r.payload.generationConfig._strategia, 'fixture@1');
});
test('R03 registro: identità esatta, duplicate/versioni ignote, liste profonde', async () => {
    const a = await ambiente(), reg = a.nuovoRegistro(), s = a.s(); reg.iscrivi(s); reg.iscrivi(a.s({ versione: '2' }));
    assert.equal(reg.trova('fixture', '1'), s); assert.throws(() => reg.trova('fixture'), { code: 'identita-non-valida' });
    assert.throws(() => reg.trova('fixture', '3'), { code: 'strategia-sconosciuta' });
    assert.throws(() => reg.iscrivi(s), { code: 'identita-doppia' });
    assert.throws(() => a.verificaStrategia(Object.freeze({ ...s, fornitori: ['google'] })), { code: 'fornitori-non-validi' });
});
test('R03 scelta esplicita > fase > diretta@1; nome senza versione richiede pin', async () => {
    const a = await ambiente(), registro = a.nuovoRegistro(), diretta = a.s({ nome: 'diretta' }), s = a.s(); registro.iscrivi(s); registro.iscrivi(diretta);
    assert.equal(a.scegli({ registro, acceso: true, richiesta: a.r() }), diretta);
    assert.equal(a.scegli({ registro, acceso: true, richiesta: a.r(), regole: { materiali: 'fixture@1' } }), s);
    const r = a.r({ payload: { generationConfig: { _strategia: 'diretta' } } });
    assert.equal(a.scegli({ registro, acceso: true, richiesta: r, versioni: { diretta: '1' }, regole: { materiali: 'fixture@1' } }), diretta);
    assert.throws(() => a.scegli({ registro, acceso: true, richiesta: r }), { code: 'identita-non-valida' });
});
test('R06 offline flag spento ignora marcatore con avviso, richiesta necessaria si ferma', async () => {
    const a = await ambiente(), avvisi = [], r = a.r({ payload: { generationConfig: { _strategia: 'ignota' } } }), prima = JSON.stringify(r);
    assert.equal(a.scegli({ acceso: false, richiesta: r, avvisa: x => avvisi.push(x) }), null);
    assert.equal(avvisi.length, 1); assert.equal(JSON.stringify(r), prima);
    assert.throws(() => a.scegli({ acceso: false, richiesta: r, necessaria: true }), { code: 'strategie-spente' });
});
test('R03 errore del trasporto sanitizzato; credenziali fuori dal payload', async () => {
    const a = await ambiente(), segreto = 'chiave-finta-non-deve-apparire';
    const esito = await a.run(a.s(), a.r(), { ...a.servizi, spedisci: async () => { throw new Error(segreto); } });
    assert.equal(JSON.stringify(esito).includes(segreto), false); assert.equal(esito.contabilita.accantonamenti, 0.3);
    assert.throws(() => a.r({ payload: { generationConfig: { apiKey: segreto } } }), { code: 'credenziali-nella-richiesta' });
});
test('R03 tracce deterministiche ricostruiscono richiesta e parametri senza timestamp casuali', async () => {
    const a = await ambiente(), b = await ambiente();
    assert.deepEqual((await a.run()).traccia, (await b.run()).traccia);
});
test('R04 due invii da 600 con limite 1000 non alterano usage della risposta finale', async () => {
    const a = await ambiente();
    const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); return spedisci(richiesta); } }));
    assert.equal(e.risposta.usageMetadata.candidatesTokenCount, 600); assert.equal(e.contabilita.usageTotale.candidatesTokenCount, 1200);
    assert.equal(e.traccia.tentativi.length, 2); assert.equal(e.completamento.stato, 'completo');
    assert.equal('_mappaiTruncated' in e.risposta, false); assert.equal(e.contabilita.totaleNoto, 0.2); assert.equal(e.contabilita.stimaSeparata, null);
});
test('R04 recupero valido dopo MAX_TOKENS: taglio storico soltanto in traccia', async () => {
    let n = 0; const a = await ambiente();
    const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); return spedisci(richiesta); } }), a.r(),
        { ...a.servizi, spedisci: async () => a.risposta(++n === 1 ? 'MAX_TOKENS' : 'STOP') });
    assert.equal(e.completamento.stato, 'completo'); assert.deepEqual(e.traccia.tentativi.map(x => x.troncata), [true, false]);
    assert.equal(e.risposta.candidates[0].finishReason, 'STOP');
});
test('R04 STOP e copertura 4/6 non promuovono la quantità; richiesta iniziale intatta', async () => {
    const a = await ambiente();
    const e = await a.run(a.s(), a.r({ dati: { quantita: 6 } }), { ...a.servizi,
        validaCompletamento: (r, originale) => ({ stato: 'completo', motivo: 'STOP', copertura: { richiesti: originale.dati.quantita, ottenuti: 4 } }) });
    assert.equal(e.completamento.stato, 'parziale'); assert.deepEqual(e.completamento.copertura, { richiesti: 6, ottenuti: 4 });
});
test('R04 validatore obbligatorio; requisito non misurato può restare non disponibile', async () => {
    const a = await ambiente(); await assert.rejects(a.run(a.s(), a.r(), { ...a.servizi, validaCompletamento: undefined }), { code: 'servizi-incompleti' });
    const e = await a.run(a.s(), a.r(), { ...a.servizi, validaCompletamento: () => ({ stato: 'non_disponibile', motivo: 'non-valutato', copertura: null }) });
    assert.equal(e.completamento.stato, 'non_disponibile');
});
test('R04 usage assente: riserva conservata, mai costo zero convenzionale', async () => {
    const a = await ambiente();
    const e = await a.run(a.s(), a.r(), { ...a.servizi, spedisci: async () => a.rispostaGemini('senza uso'), costoRisposta: () => 0 });
    assert.equal(e.contabilita.stato, 'incompleta'); assert.equal(e.contabilita.tentativiSenzaUsage, 1);
    assert.equal(e.contabilita.accantonamenti, 0.3); assert.equal(a.cassa.stato().accantonato, 0.3);
    assert.equal('usageMetadata' in e.risposta, false);
});
test('R05 limiti finiti obbligatori, nessun default infinito', async () => {
    const a = await ambiente();
    for (const l of [undefined, {}, { ...limite, maxInvii: Infinity }, { ...limite, maxCosto: NaN }, { ...limite, maxTentativi: 0 }]) {
        await assert.rejects(a.eseguiConStrategia(a.s(), a.r(), a.servizi, l));
    }
    assert.equal(a.invii.length, 0);
});
test('R05 limiti invii, tentativi, uscita e costo bloccano il trasporto', async () => {
    for (const [delta, motivo, numero] of [[{ maxInvii: 1 }, 'limite-invii', 1], [{ maxTentativi: 1 }, 'limite-tentativi', 1],
        [{ maxOutputTokens: 999 }, 'limite-uscita', 0], [{ maxCosto: 0.2 }, 'limite-costo', 0]]) {
        const a = await ambiente();
        const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); return spedisci(richiesta); } }), a.r(), a.servizi, { ...limite, ...delta });
        assert.equal(e.completamento.motivo, motivo); assert.equal(a.invii.length, numero);
    }
});
test('R05 la strategia non può superare il proprio massimo né nascondere una guardia fallita', async () => {
    const a = await ambiente();
    const e = await a.run(a.s({ maxInvii: 1, async esegui({ richiesta, spedisci }) { const r = await spedisci(richiesta); try { await spedisci(richiesta); } catch {} return r; } }));
    assert.equal(e.completamento.motivo, 'limite-invii'); assert.equal(a.invii.length, 1);
});
test('R05 massimo ignoto o non numerico rifiutato prima di prenotare/spedire', async () => {
    for (const massimo of [null, undefined, -1, Infinity, '0.1']) {
        const a = await ambiente(); const e = await a.run(a.s(), a.r(), { ...a.servizi, massimoCosto: () => massimo });
        assert.equal(e.completamento.motivo, 'massimo-costo-non-valido'); assert.equal(a.invii.length, 0);
    }
});
test('R05 cassa condivisa: due esecuzioni simultanee contendono ultima riserva', async () => {
    const a = await ambiente(), k = await K, cassa = k.nuovaCassa({ tetto: 0.3 }); let consegna, partito;
    const avvio = new Promise(r => { partito = r; });
    const servizi = { ...a.servizi, cassa, spedisci: async r => { a.invii.push(r); partito(); return new Promise(resolve => { consegna = resolve; }); } };
    const primo = a.run(a.s(), a.r(), servizi); await avvio;
    const secondo = await a.run(a.s(), a.r(), servizi);
    assert.equal(secondo.completamento.motivo, 'cassa-non-disponibile'); assert.equal(a.invii.length, 1);
    consegna(a.risposta()); await primo; assert.equal(cassa.stato().prenotato, 0);
});
test('R05 riserva incerta impedisce un secondo tentativo non coperto', async () => {
    const a = await ambiente();
    const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); return spedisci(richiesta); } }), a.r(),
        { ...a.servizi, spedisci: async r => { a.invii.push(r); return a.rispostaGemini('ignoto'); } }, { ...limite, maxCosto: 0.5 });
    assert.equal(e.completamento.motivo, 'limite-costo'); assert.equal(a.invii.length, 1); assert.equal(e.contabilita.accantonamenti, 0.3);
});
test('R05 annullamento tra invii conserva lavoro e costo senza spedire il secondo', async () => {
    const a = await ambiente(), controller = new AbortController();
    const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); controller.abort(); return spedisci(richiesta); } }), a.r(), { ...a.servizi, signal: controller.signal });
    assert.equal(e.completamento.stato, 'annullato'); assert.equal(a.invii.length, 1); assert.equal(a.testoDi(e.risposta), 'fixture'); assert.equal(e.contabilita.totaleNoto, 0.1);
});
test('R05 risposta tardiva: consumo contabilizzato, nessun materiale applicabile', async () => {
    for (const tipo of ['annullato', 'scaduto']) {
        const a = await ambiente(), controller = new AbortController(); let corrente = true;
        const e = await a.run(a.s(), a.r(), { ...a.servizi, signal: controller.signal, valido: () => corrente,
            spedisci: async () => { if (tipo === 'annullato') controller.abort(); else corrente = false; return a.risposta(); } });
        assert.equal(e.completamento.stato, 'annullato'); assert.equal(e.risposta, null); assert.equal(e.traccia.tentativi[0].applicabile, false);
        assert.equal(e.contabilita.totaleNoto, 0.1); assert.equal(a.cassa.stato().speso, 0.1);
    }
});
test('R05 fallimento verificato prima della spedizione libera riserva senza chiamata pagata', async () => {
    const a = await ambiente();
    const e = await a.run(a.s(), a.r(), { ...a.servizi, spedisci: async () => { const err = new Error('fixture'); err.inviata = false; throw err; } });
    assert.equal(e.traccia.tentativi[0].inviata, false); assert.equal(e.contabilita.accantonamenti, 0); assert.equal(a.cassa.stato().chiamate, 0);
});
test('R05 costo oltre massimo registrato e cassa bloccata', async () => {
    const a = await ambiente(); const e = await a.run(a.s(), a.r(), { ...a.servizi, costoRisposta: () => 0.4 });
    assert.equal(e.completamento.motivo, 'costo-oltre-massimo'); assert.equal(e.contabilita.totaleNoto, 0.4); assert.equal(a.cassa.stato().bloccata, true);
});
test('R05 copia effettiva indipendente dalle mutazioni asincrone della strategia', async () => {
    const a = await ambiente();
    const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { const copia = JSON.parse(JSON.stringify(richiesta)); const p = spedisci(copia); copia.payload.contents[0].parts[0].text = 'mutato'; return p; } }));
    assert.equal(a.invii[0].payload.contents[0].parts[0].text, 'testo inventato'); assert.equal(e.traccia.tentativi[0].richiesta.payload.contents[0].parts[0].text, 'testo inventato');
});
test('R05 limiti originali non aumentabili durante attesa', async () => {
    const a = await ambiente(), l = { ...limite, maxInvii: 1 };
    const e = await a.run(a.s({ async esegui({ richiesta, spedisci }) { await spedisci(richiesta); l.maxInvii = 10; return spedisci(richiesta); } }), a.r(), a.servizi, l);
    assert.equal(e.completamento.motivo, 'limite-invii'); assert.equal(a.invii.length, 1);
});
test('R07 ricevute esterne byte-identiche per successo, parziale, errore, annullamento', async () => {
    const ricevute = { revisione: { docente: 'fixture', esito: 'da-rivedere' }, approvato: false }, prima = JSON.stringify(ricevute);
    for (const stato of ['completo', 'parziale', 'errore', 'annullato']) {
        const a = await ambiente(), controller = new AbortController();
        if (stato === 'annullato') controller.abort();
        await a.run(a.s(), a.r(), { ...a.servizi, ricevute, signal: controller.signal,
            spedisci: async () => { if (stato === 'errore') throw new Error('fixture'); return a.risposta(); },
            validaCompletamento: () => ({ stato, motivo: 'fixture', copertura: null }) });
        assert.equal(JSON.stringify(ricevute), prima);
    }
});
test('R08 fase valida ma non dichiarata e null non ammesso: zero invii', async () => {
    const a = await ambiente(), s = a.s({ fasiAmmesse: ['materiali'] });
    for (const fase of ['giudice', null]) await assert.rejects(a.run(s, a.r({ fase })), { code: 'fase-non-ammessa' });
    assert.equal(a.invii.length, 0);
});

test('review R03: identità con separatori extra non risolve una versione diversa', async () => {
    const a = await ambiente(), reg = a.nuovoRegistro(); reg.iscrivi(a.s());
    assert.throws(() => reg.trova('fixture@1@ignota'), { code: 'identita-non-valida' });
});
test('review R03: validator e codici di errore esterni non fanno trapelare dettagli', async () => {
    const a = await ambiente(), segreto = 'CHIAVE_FINTA_NON_ESPOSTA';
    await assert.rejects(a.run(a.s({ validaDati: () => { throw new Error(segreto); } })), { message: 'dati-non-validi' });
    await assert.rejects(a.run(a.s({ prepara: () => { throw new a.ErroreStrategia(segreto); } })), { message: 'prepara-non-valida' });
    const e = await a.run(a.s(), a.r(), { ...a.servizi, spedisci: async () => { throw new a.ErroreStrategia(segreto); } });
    assert.equal(JSON.stringify(e).includes(segreto), false); assert.equal(e.completamento.motivo, 'esecuzione-fallita');
});
test('review R05: errore dopo risposta non può dichiararsi non spedito e liberare costo incerto', async () => {
    const a = await ambiente();
    const e = await a.run(a.s(), a.r(), { ...a.servizi, costoRisposta: () => { const x = new Error('fixture'); x.inviata = false; throw x; } });
    assert.equal(a.invii.length, 1); assert.equal(e.traccia.tentativi[0].inviata, true);
    assert.equal(e.contabilita.accantonamenti, 0.3); assert.equal(a.cassa.stato().accantonato, 0.3);
});
test('review R05: annullamento nel callback costo o prenotazione impedisce il trasporto', async () => {
    for (const fase of ['costo', 'prenotazione']) {
        const a = await ambiente(), controller = new AbortController();
        const cassa = { prenota: n => { const t = a.cassa.prenota(n); if (fase === 'prenotazione') controller.abort(); return t; }, chiudi: a.cassa.chiudi };
        const e = await a.run(a.s(), a.r(), { ...a.servizi, cassa, signal: controller.signal, massimoCosto: () => { if (fase === 'costo') controller.abort(); return 0.3; } });
        assert.equal(e.completamento.stato, 'annullato'); assert.equal(a.invii.length, 0); assert.equal(a.cassa.stato().prenotato, 0);
        assert.equal(a.cassa.stato().chiamate, 0);
    }
});
test('review R01: payload del passo senza contenuti o con parti malformate non parte', async () => {
    for (const contents of [undefined, [], [null], [{ parts: 'testo' }], [{ parts: [{}] }]]) {
        const a = await ambiente(), payload = { generationConfig: { maxOutputTokens: 1000 } };
        if (contents !== undefined) payload.contents = contents;
        const e = await a.run(a.s(), a.r({ payload }));
        assert.equal(e.completamento.motivo, 'contents-non-validi'); assert.equal(a.invii.length, 0);
    }
});
test('review R04: taglio della risposta finale resta parziale anche con conteggio raggiunto', async () => {
    const a = await ambiente();
    const e = await a.run(a.s(), a.r(), { ...a.servizi, spedisci: async () => a.risposta('MAX_TOKENS') });
    assert.equal(e.completamento.stato, 'parziale'); assert.equal(e.completamento.motivo, 'uscita-troncata');
});

test('review R03/R04: errore del listino conserva usage ricevuto e motivo di fine', async () => {
    const a = await ambiente();
    const e = await a.run(a.s(), a.r(), { ...a.servizi, costoRisposta: () => { throw new Error('listino offline indisponibile'); } });
    assert.equal(e.contabilita.stato, 'incompleta'); assert.equal(e.contabilita.accantonamenti, 0.3);
    assert.equal(e.contabilita.tentativiSenzaUsage, 0); assert.equal(e.contabilita.usageTotale.candidatesTokenCount, 600);
    assert.equal(e.traccia.tentativi[0].usage.candidatesTokenCount, 600); assert.equal(e.traccia.tentativi[0].finishReason, 'STOP');
});
