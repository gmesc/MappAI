'use strict';
const test = require("node:test");
const assert = require("node:assert/strict");
const { validaMetadati, verificaProfilo, VERSIONE_METADATI, PROFILO_RIGOROSO, PROFILO_STREAMING } = require("../tools/prova-per-costruzione/adapters/metadati-infomaniak.mjs");
const { MODELLI } = require("../tools/prova-per-costruzione/adapters/contratto-giudice.mjs");
const modello = MODELLI[0];
const base = () => ({ versione: VERSIONE_METADATI, provider: 'infomaniak', modello, trasporto: 'sse',
    finishReason: 'stop', truncated: false, refusal: { stato: 'non-osservato', osservazioni: [], anomalie: [] }, toolCalls: [] });
const valuta = (m, profilo = PROFILO_STREAMING, model = modello) => validaMetadati(m, { modello: model, profilo });
test('assenza è ammessa solo dal profilo approvato esplicitamente', () => {
    assert.equal(validaMetadati(base(), { modello }).conforme, false);
    assert.equal(valuta(base(), PROFILO_RIGOROSO).conforme, false);
    assert.equal(valuta(base()).conforme, true);
});
for (const model of MODELLI) test('checkpoint esatto ammesso: ' + model, () => {
    assert.equal(valuta({ ...base(), modello: model }, PROFILO_STREAMING, model).conforme, true);
});
test('null realmente osservato ammesso anche nel profilo rigoroso', () => {
    const m = base(); m.refusal = { stato: 'null-osservato', osservazioni: [{ evento: 1, percorso: '/choices/0/delta/refusal', valore: null }], anomalie: [] };
    assert.equal(valuta(m, PROFILO_RIGOROSO).conforme, true);
});
for (const [name, change] of [
    ['versione', m => m.versione = 'metadati@ignoti'], ['provider', m => m.provider = 'google'],
    ['modello ricevuto', m => m.modello = MODELLI[1]], ['modalità HTTP', m => m.trasporto = 'http'],
    ['troncamento ignoto', m => m.truncated = null], ['troncato', m => m.truncated = true],
    ['fine assente', m => m.finishReason = null], ['filtro', m => m.finishReason = 'content_filter'],
    ['tool call', m => m.toolCalls = [{}]], ['tool ignoti', m => m.toolCalls = null],
    ['campo estraneo', m => m.extra = true], ['campo necessario assente', m => delete m.refusal],
    ['null fittizio', m => m.refusal = null], ['sentinella fittizia', m => m.refusal = 'stato-assente'],
    ['stato maschera rifiuto', m => m.refusal.osservazioni.push({ evento: 1, percorso: '/choices/0/delta/refusal', valore: 'no' })],
    ['null senza osservazione', m => m.refusal.stato = 'null-osservato'],
    ['osservazione senza evento', m => m.refusal.osservazioni.push({ percorso: '/choices/0/delta/refusal', valore: null })],
    ['percorso non canonico', m => m.refusal.osservazioni.push({ evento: 1, percorso: '/refusal', valore: null })],
    ['anomalia', m => m.refusal.anomalie.push('sse-invalido')]
]) test('metadati chiusi: ' + name, () => {
    const m = base(); change(m); assert.equal(valuta(m).conforme, false);
});
test('modello richiesto fuori elenco non abilita il profilo', () => {
    assert.equal(valuta({ ...base(), modello: 'altro' }, PROFILO_STREAMING, 'altro').conforme, false);
});
test('profilo ignoto o booleano non sceglie automaticamente una politica', () => {
    for (const p of ['automatico', true, null, {}]) assert.throws(() => verificaProfilo(p), /profilo-streaming-sconosciuto/);
});
