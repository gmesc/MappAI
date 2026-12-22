'use strict';
const test = require("node:test");
const assert = require("node:assert/strict");
const { analizzaSSE, LIMITI_LETTORE } = require("../tools/prova-per-costruzione/adapters/lettore-sse.mjs");

globalThis.fetch = () => { throw new Error('rete-vietata'); };

const modello = 'google/gemma-4-31B-it';
const bytes = x => new TextEncoder().encode(x);
const uso = { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 };
const clone = x => structuredClone(x);
function chunks() {
    return [
        { id: 'stream-sintetico', object: 'chat.completion.chunk', model: modello,
            choices: [{ index: 0, delta: { role: 'assistant', content: '', refusal: null }, finish_reason: null }], usage: null },
        { id: 'stream-sintetico', model: modello,
            choices: [{ index: 0, delta: { content: '{"è":"😀"}', reasoning: 'Non fa parte del contenuto.' }, finish_reason: null }] },
        { id: 'stream-sintetico', model: modello, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
        { id: 'stream-sintetico', model: modello, choices: [], usage: clone(uso) }
    ];
}
const evento = c => 'data: ' + (typeof c === 'string' ? c : JSON.stringify(c)) + '\n\n';
const wire = cc => cc.map(evento).join('') + evento('[DONE]');
const analizza = cc => analizzaSSE(bytes(wire(cc)), { modello });
const errore = (out, code) => assert.ok(out.errori.includes(code), JSON.stringify(out.errori));

test('SSE completo conserva testo UTF8, metadati espliciti e uso terminale', () => {
    const out = analizza(chunks());
    assert.deepEqual(out.errori, []);
    assert.equal(out.done, true); assert.equal(out.eventi, 5);
    assert.equal(out.testoFinale, '{"è":"😀"}');
    assert.equal(out.involucro.choices[0].message.content, out.testoFinale);
    assert.equal(out.involucro.choices[0].message.refusal, null);
    assert.equal(Object.hasOwn(out.involucro.choices[0].message, 'tool_calls'), false);
    assert.equal(Object.hasOwn(out.involucro.choices[0].message, 'reasoning'), false);
    assert.equal(out.fine, 'stop'); assert.equal(out.modelloRicevuto, modello);
    assert.deepEqual(out.involucro.usage, uso);
});
for (const sep of ['\n', '\r\n', '\r']) test('Delimitatori SSE ' + JSON.stringify(sep), () => {
    const raw = wire(chunks()).replaceAll('\n', sep);
    assert.deepEqual(analizzaSSE(bytes(raw), { modello }).errori, []);
});
test('data multiline si uniscono una volta sola secondo SSE', () => {
    const first = chunks()[0];
    const lines = JSON.stringify(first, null, 2).split('\n').map(x => 'data: ' + x).join('\n');
    const out = analizzaSSE(bytes(lines + '\n\n' + wire(chunks().slice(1))), { modello });
    assert.deepEqual(out.errori, []);
});
test('BOM, commenti, id e retry SSE ammessi senza applicare retry', () => {
    const raw = '\ufeff: keepalive\nid: 7\nretry: 999\n\n' + wire(chunks()) + ': fine\n';
    const out = analizzaSSE(bytes(raw), { modello });
    assert.deepEqual(out.errori, []);
    assert.ok(out.convenzioni.includes('sse-bom-utf8-iniziale'));
    assert.ok(out.convenzioni.includes('sse-campi-di-trasporto-ignorati'));
});
test('event:message consentito', () => {
    const out = analizzaSSE(bytes('event: message\n' + wire(chunks())), { modello });
    assert.deepEqual(out.errori, []);
});
test('data senza spazio dopo i due punti conserva il valore', () => {
    const out = analizzaSSE(bytes(wire(chunks()).replaceAll('data: ', 'data:')), { modello });
    assert.deepEqual(out.errori, []);
});
test('metadata osservati una volta bastano, senza sostituzione dal richiesto', () => {
    const cc = chunks(); cc.slice(1).forEach(c => { delete c.model; delete c.id; });
    const out = analizza(cc); assert.deepEqual(out.errori, []);
    assert.equal(out.involucro.model, modello);
});
test('length non viene trasformato in stop da usage terminale', () => {
    const cc = chunks(); cc[2].choices[0].finish_reason = 'length';
    const out = analizza(cc); assert.deepEqual(out.errori, []);
    assert.equal(out.fine, 'length'); assert.equal(out.involucro.choices[0].finish_reason, 'length');
});
test('tool_calls assente rimane assente anche con finish tool_calls', () => {
    const cc = chunks(); cc[2].choices[0].finish_reason = 'tool_calls';
    const out = analizza(cc);
    assert.equal(out.fine, 'tool_calls');
    assert.equal(Object.hasOwn(out.involucro.choices[0].message, 'tool_calls'), false);
});
test('refusal null ripetuto accettato; reasoning e reasoning_content restano fuori dal JSON', () => {
    const cc = chunks(); Object.assign(cc[1].choices[0].delta, { refusal: null, reasoning_content: 'altro' });
    const out = analizza(cc); assert.deepEqual(out.errori, []);
    assert.deepEqual(out.involucro.choices[0].message, { role: 'assistant', content: '{"è":"😀"}', refusal: null });
});
test('tool_calls vuoto e function_call null espliciti conservati', () => {
    const cc = chunks(); Object.assign(cc[0].choices[0].delta, { tool_calls: [], function_call: null });
    const out = analizza(cc); assert.deepEqual(out.errori, []);
    assert.deepEqual(out.involucro.choices[0].message.tool_calls, []);
    assert.equal(out.involucro.choices[0].message.function_call, null);
});
test('usage assente resta assente senza impedire il contratto del contenuto', () => {
    const cc = chunks().slice(0, -1); const out = analizza(cc);
    assert.deepEqual(out.errori, []); assert.equal(Object.hasOwn(out.involucro, 'usage'), false);
});
test('usage malformato conservato per il validatore comune dei consumi', () => {
    const cc = chunks(); cc[3].usage = { total_tokens: 99 };
    const out = analizza(cc); assert.deepEqual(out.errori, []); assert.deepEqual(out.involucro.usage, { total_tokens: 99 });
});
test('usage osservati conservano null e duplicati anche quando non attribuibili', () => {
    const cc = chunks(); cc.push(clone(cc[3])); cc[4].usage.total_tokens = 99;
    const out = analizza(cc);
    assert.deepEqual(out.usageOsservati, [
        { evento: 1, valore: null }, { evento: 4, valore: uso },
        { evento: 5, valore: { ...uso, total_tokens: 99 } }
    ]);
    errore(out, 'sse-usage-duplicato');
    assert.equal(Object.hasOwn(out.involucro, 'usage'), false);
});
test('usage terminale insieme a finish esplicito consentito', () => {
    const cc = chunks(); cc[2].usage = cc.pop().usage;
    assert.deepEqual(analizza(cc).errori, []);
});
for (const [nome, mutate, code] of [
    ['modello assente', cc => cc.forEach(c => delete c.model), 'sse-modello-assente'],
    ['modello diverso', cc => cc[1].model = 'altro', 'sse-modello-diverso-o-invalido'],
    ['modello mutato', cc => cc[1].model = null, 'sse-modello-mutato'],
    ['ruolo assente', cc => delete cc[0].choices[0].delta.role, 'sse-ruolo-assente'],
    ['ruolo user', cc => cc[0].choices[0].delta.role = 'user', 'sse-ruolo-non-assistant'],
    ['ruolo mutato', cc => cc[1].choices[0].delta.role = 'user', 'sse-ruolo-mutato'],
    ['id mutato', cc => cc[1].id = 'secondo', 'sse-id-mutato'],
    ['indice non zero', cc => cc[1].choices[0].index = 1, 'sse-indice-non-zero'],
    ['indice assente', cc => delete cc[1].choices[0].index, 'sse-indice-non-zero'],
    ['due scelte', cc => cc[1].choices.push(clone(cc[1].choices[0])), 'sse-scelte-multiple'],
    ['choices assente', cc => delete cc[1].choices, 'sse-scelte-non-valide'],
    ['scelta non oggetto', cc => cc[1].choices[0] = null, 'sse-scelta-non-oggetto'],
    ['scelte vuote senza usage', cc => cc[1].choices = [], 'sse-scelte-vuote-non-terminali'],
    ['refusal stringa', cc => cc[0].choices[0].delta.refusal = 'rifiuto', 'sse-rifiuto'],
    ['refusal boolean', cc => cc[0].choices[0].delta.refusal = false, 'sse-rifiuto'],
    ['tool call', cc => cc[1].choices[0].delta.tool_calls = [{ index: 0, function: { arguments: '{' } }], 'sse-tool-calls-presenti'],
    ['tool calls null', cc => cc[1].choices[0].delta.tool_calls = null, 'sse-tool-calls-invalidi'],
    ['function call', cc => cc[1].choices[0].delta.function_call = { arguments: '{' }, 'sse-function-call-presente'],
    ['audio', cc => cc[1].choices[0].delta.audio = {}, 'sse-audio-non-ammesso'],
    ['fine assente', cc => cc[2].choices[0].finish_reason = null, 'sse-fine-assente'],
    ['fine invalida', cc => cc[2].choices[0].finish_reason = 0, 'sse-fine-invalida'],
    ['fine duplicata', cc => cc.splice(3, 0, clone(cc[2])), 'sse-fine-duplicata'],
    ['fine conflittuale', cc => { const c = clone(cc[2]); c.choices[0].finish_reason = 'length'; cc.splice(3, 0, c); }, 'sse-fine-conflittuale'],
    ['contenuto dopo fine', cc => cc.splice(3, 0, clone(cc[1])), 'sse-contenuto-dopo-fine'],
    ['content oggetto', cc => cc[1].choices[0].delta.content = {}, 'sse-contenuto-non-stringa'],
    ['delta assente', cc => delete cc[1].choices[0].delta, 'sse-delta-non-oggetto'],
    ['message non delta', cc => cc[1].choices[0].message = {}, 'sse-message-al-posto-di-delta'],
    ['usage duplicato', cc => cc.push(clone(cc[3])), 'sse-usage-duplicato'],
    ['usage prima di fine', cc => cc[0].usage = uso, 'sse-usage-prima-della-fine'],
    ['errore provider', cc => cc[1].error = { message: 'errore' }, 'sse-errore-provider'],
    ['tipo object sbagliato', cc => cc[1].object = 'chat.completion', 'sse-object-non-chunk']
]) test('rifiuto esplicito: ' + nome, () => {
    const cc = chunks(); mutate(cc); errore(analizza(cc), code);
});
test('content null iniziale consentito ma nessun contenuto non viene inventato', () => {
    const cc = chunks(); cc[0].choices[0].delta.content = null; cc[1].choices[0].delta.content = null;
    const out = analizza(cc); errore(out, 'sse-contenuto-assente');
    assert.equal(Object.hasOwn(out.involucro.choices[0].message, 'content'), false);
});
test('rifiuto non cancellato da null successivo', () => {
    const cc = chunks(); cc[0].choices[0].delta.refusal = 'rifiuto'; cc[1].choices[0].delta.refusal = null;
    assert.equal(analizza(cc).involucro.choices[0].message.refusal, 'rifiuto');
});
test('frammenti tool_calls si conservano senza ricostruirne argomenti', () => {
    const cc = chunks(); const a = [{ index: 0, function: { arguments: '{' } }], b = [{ index: 0, function: { arguments: '}' } }];
    cc[0].choices[0].delta.tool_calls = a; cc[1].choices[0].delta.tool_calls = b;
    assert.deepEqual(analizza(cc).involucro.choices[0].message.tool_calls, [...a, ...b]);
});
for (const mutate of [cc => cc[1].model = 'altro', cc => cc[1].id = 'altro',
    cc => cc[1].choices.push(clone(cc[1].choices[0])), cc => cc.push(clone(cc[3]))])
    test('usage non attribuibile omesso in presenza di metadati ambigui', () => {
        const cc = chunks(); mutate(cc); const out = analizza(cc);
        assert.equal(Object.hasOwn(out.involucro, 'usage'), false);
        assert.ok(out.convenzioni.includes('sse-usage-non-attribuibile'));
    });
test('DONE assente: uso terminale conservato e risposta incompleta', () => {
    const out = analizzaSSE(bytes(chunks().map(evento).join('')), { modello });
    errore(out, 'sse-done-assente'); assert.deepEqual(out.involucro.usage, uso);
});
for (const finale of ['data: [DONE]', 'data: [DONE]\n']) test('DONE non delimitato resta non confermato', () => {
    const out = analizzaSSE(bytes(chunks().map(evento).join('') + finale), { modello });
    assert.equal(out.done, false); errore(out, 'sse-evento-non-terminato');
    assert.deepEqual(out.involucro.usage, uso);
});
test('DONE prematuro rifiutato', () => {
    const out = analizzaSSE(bytes(evento('[DONE]') + wire(chunks())), { modello });
    errore(out, 'sse-done-senza-fine'); errore(out, 'sse-dati-dopo-done');
});
test('dati dopo DONE rifiutati senza concatenarli', () => {
    const out = analizzaSSE(bytes(wire(chunks()) + evento(chunks()[1])), { modello });
    errore(out, 'sse-dati-dopo-done'); assert.equal(out.testoFinale, '{"è":"😀"}');
});
test('usage dopo DONE osservato ma non applicato o attribuito', () => {
    const out = analizzaSSE(bytes(wire(chunks()) + evento(chunks()[3])), { modello });
    errore(out, 'sse-dati-dopo-done');
    assert.deepEqual(out.usageOsservati.at(-1), { evento: 6, valore: uso });
    assert.equal(Object.hasOwn(out.involucro, 'usage'), false);
});
test('DONE duplicato rifiutato', () => {
    errore(analizzaSSE(bytes(wire(chunks()) + evento('[DONE]')), { modello }), 'sse-dati-dopo-done');
});
test('JSON rotti non vengono scartati per salvare eventi successivi', () => {
    const out = analizzaSSE(bytes(evento('{') + wire(chunks())), { modello });
    errore(out, 'sse-evento-json-invalido'); assert.equal(Object.hasOwn(out.involucro, 'usage'), false);
});
test('nessun fallback JSON per riga quando manca il delimitatore evento', () => {
    const out = analizzaSSE(bytes('data: ' + JSON.stringify(chunks()[0]) + '\ndata: ' + JSON.stringify(chunks()[1]) + '\n\n' + wire(chunks().slice(2))), { modello });
    errore(out, 'sse-evento-json-invalido');
});
for (const raw of ['{"model":"a","model":"b","choices":[]}', '{"a":9007199254740993}', '{"a":1e999}', '[1,2]'])
    test('evento JSON ambiguo o non oggetto rifiutato: ' + raw, () => {
        errore(analizzaSSE(bytes(evento(raw) + wire(chunks())), { modello }), 'sse-evento-json-invalido');
    });
for (const [prefisso, code] of [['event: error\n', 'sse-evento-errore'], ['event: mistero\n', 'sse-evento-sconosciuto'],
    ['event: message\nevent: message\n', 'sse-tipo-evento-duplicato'], ['foo: x\n', 'sse-campo-sconosciuto']])
    test('campo SSE conservativamente rifiutato: ' + prefisso, () => {
        errore(analizzaSSE(bytes(prefisso + wire(chunks())), { modello }), code);
    });
test('event:error senza data è comunque un errore', () => {
    const out = analizzaSSE(bytes(wire(chunks()) + 'event: error\n\n'), { modello });
    errore(out, 'sse-evento-errore'); errore(out, 'sse-evento-senza-dati');
});
test('UTF8 invalido e suffisso multibyte troncato non diventano replacement character', () => {
    for (const raw of [new Uint8Array([0xff]), new Uint8Array([0xe2, 0x82])]) {
        const out = analizzaSSE(raw, { modello }); errore(out, 'sse-utf8-invalido');
        assert.equal(out.testoFinale, '');
    }
});
test('input non byte non viene convertito implicitamente', () => {
    errore(analizzaSSE('data: {}\n\n', { modello }), 'sse-byte-non-validi');
});
test('limite byte esplicito', () => {
    errore(analizzaSSE(new Uint8Array(LIMITI_LETTORE.bytes + 1), { modello }), 'sse-limite-byte');
});
test('limite numero eventi esplicito', () => {
    const out = analizzaSSE(bytes(evento('{}').repeat(LIMITI_LETTORE.eventi + 1)), { modello });
    errore(out, 'sse-limite-eventi'); assert.ok(out.errori.length <= LIMITI_LETTORE.errori);
});

test('refusal assente osservato senza errore e senza null inventato', () => {
    const cc = chunks(); delete cc[0].choices[0].delta.refusal;
    const out = analizza(cc);
    assert.deepEqual(out.errori, []);
    assert.deepEqual(out.refusal, { stato: 'non-osservato', osservazioni: [], anomalie: [] });
    assert.equal(Object.hasOwn(out.involucro.choices[0].message, 'refusal'), false);
    assert.deepEqual(out.involucro.usage, uso);
});
test('null osservato registra evento, percorso e valore reale', () => {
    const out = analizza(chunks());
    assert.deepEqual(out.refusal, { stato: 'null-osservato',
        osservazioni: [{ evento: 1, percorso: '/choices/0/delta/refusal', valore: null }], anomalie: [] });
});
for (const refusal of ['', 'Non posso', 'stato-assente']) test('stringa refusal preservata: ' + JSON.stringify(refusal), () => {
    const cc = chunks(); cc[0].choices[0].delta.refusal = refusal;
    const out = analizza(cc);
    assert.equal(out.refusal.stato, 'rifiuto-osservato');
    assert.deepEqual(out.refusal.osservazioni, [{ evento: 1, percorso: '/choices/0/delta/refusal', valore: refusal }]);
    errore(out, 'sse-rifiuto');
});
for (const refusal of [false, 0, [], {}]) test('tipo refusal invalido preservato: ' + JSON.stringify(refusal), () => {
    const cc = chunks(); cc[0].choices[0].delta.refusal = refusal;
    const out = analizza(cc);
    assert.equal(out.refusal.stato, 'invalido');
    assert.deepEqual(out.refusal.osservazioni[0].valore, refusal);
    errore(out, 'sse-refusal-tipo-invalido');
    // Il tipo del refusal non rende da solo ambiguo l'uso terminale.
    assert.deepEqual(out.involucro.usage, uso);
});
for (const [primo, secondo, stato] of [
    ['No', null, 'rifiuto-osservato'], [null, 'No', 'rifiuto-osservato'],
    [false, null, 'invalido'], [null, false, 'invalido'], ['No', false, 'invalido'],
    [null, null, 'null-osservato']
]) test('osservazioni monotone: ' + JSON.stringify([primo, secondo]), () => {
    const cc = chunks(); cc[0].choices[0].delta.refusal = primo; cc[1].choices[0].delta.refusal = secondo;
    const out = analizza(cc);
    assert.equal(out.refusal.stato, stato);
    assert.deepEqual(out.refusal.osservazioni.map(o => o.valore), [primo, secondo]);
    assert.deepEqual(out.refusal.osservazioni.map(o => o.evento), [1, 2]);
});
for (const [nome, modifica, percorso] of [
    ['radice', cc => cc[0].refusal = null, '/refusal'],
    ['choice', cc => cc[0].choices[0].refusal = 'No', '/choices/0/refusal'],
    ['altra choice', cc => cc[0].choices.push({ index: 1, delta: { refusal: null } }), '/choices/1/delta/refusal'],
    ['ragionamento strutturato', cc => cc[0].choices[0].delta.reasoning = { refusal: null }, '/choices/0/delta/reasoning/refusal'],
    ['pointer escapato', cc => cc[0]['x/y~z'] = { refusal: null }, '/x~1y~0z/refusal']
]) test('osserva e blocca refusal fuori posizione: ' + nome, () => {
    const cc = chunks(); modifica(cc); const out = analizza(cc);
    assert.equal(out.refusal.stato, 'invalido');
    assert.ok(out.refusal.osservazioni.some(o => o.percorso === percorso));
    errore(out, 'sse-refusal-posizione-non-prevista');
});
test('refusal dopo DONE osservato ma non applicato all’involucro', () => {
    const cc = chunks(); delete cc[0].choices[0].delta.refusal;
    const after = { choices: [{ index: 0, delta: { refusal: 'No' } }] };
    const out = analizzaSSE(bytes(wire(cc) + evento(after)), { modello });
    assert.equal(out.refusal.stato, 'invalido');
    assert.deepEqual(out.refusal.osservazioni, [{ evento: 6, percorso: '/choices/0/delta/refusal', valore: 'No' }]);
    errore(out, 'sse-refusal-dopo-done'); errore(out, 'sse-dati-dopo-done');
    assert.equal(Object.hasOwn(out.involucro.choices[0].message, 'refusal'), false);
});
test('refusal in content o reasoning testuali non è un metadato', () => {
    const cc = chunks(); delete cc[0].choices[0].delta.refusal;
    cc[1].choices[0].delta.content = '{"refusal":"testo citato"}';
    cc[1].choices[0].delta.reasoning = '{"refusal":"testo interno"}';
    const out = analizza(cc); assert.equal(out.refusal.stato, 'non-osservato');
    assert.deepEqual(out.refusal.osservazioni, []); assert.deepEqual(out.errori, []);
});
test('chiavi refusal duplicate non diventano una osservazione univoca', () => {
    const raw = wire(chunks()).replace('"refusal":null', '"refusal":null,"refusal":"No"');
    const out = analizzaSSE(bytes(raw), { modello });
    errore(out, 'sse-evento-json-invalido'); assert.equal(out.refusal.stato, 'invalido');
    assert.deepEqual(out.refusal.osservazioni, []);
});
test('dati non decodificabili non sono assenza certificata', () => {
    const out = analizzaSSE(new Uint8Array([0xff]), { modello });
    assert.equal(out.refusal.stato, 'invalido');
    assert.deepEqual(out.refusal.anomalie, ['sse-utf8-invalido']);
});
test('limite inventario refusal esplicito e bloccante', () => {
    const many = Array.from({ length: LIMITI_LETTORE.osservazioniRefusal + 1 }, () => ({ refusal: null }));
    const raw = wire([{ choices: [], molti: many }]);
    const out = analizzaSSE(bytes(raw), { modello });
    errore(out, 'sse-limite-osservazioni-refusal');
    assert.equal(out.refusal.stato, 'invalido');
    assert.equal(out.refusal.osservazioni.length, LIMITI_LETTORE.osservazioniRefusal);
});
