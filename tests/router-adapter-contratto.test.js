'use strict';
{
const test = require("node:test");
const assert = require("node:assert/strict");
const { creaContratto, VERSIONE, VERSIONE_VALIDATORE, MODELLI } = require("../tools/prova-per-costruzione/adapters/contratto-giudice.mjs");
const { creaFixture, metaPer } = require("./fixtures/router-adapter-0142/casi.mjs");

globalThis.fetch = () => { throw new Error('rete-vietata'); };
const fixture = creaFixture();
const contesto = () => ({ modello: MODELLI[0], ...structuredClone(fixture[0].contesto) });
const risposta = () => JSON.parse(fixture[0].testo);
const valuta = value => creaContratto(contesto()).validaContenuto(typeof value === 'string' ? value : JSON.stringify(value));

assert.equal(fixture.length, 44);
for (const modello of MODELLI) for (const f of fixture) {
    test(`regressione completa contro atteso storico ${modello}: ${f.id}`, () => {
        const context = { modello, ...structuredClone(f.contesto) };
        const nuovo = creaContratto(context);
        const actual = nuovo.validaContenuto(f.testo);
        const {versioneValidatore, ambito, ...contenuto} = actual;
        assert.deepEqual(contenuto, {...require('./fixtures/router-adapter-0142/attesi.json').contenutoStorico[f.id],modello});
        assert.equal(actual.conforme, f.atteso.conforme);
        assert.equal(actual.completamento.stato, f.atteso.stato);
        assert.equal(actual.ambito, 'solo-contenuto');
        assert.equal(actual.versioneValidatore, VERSIONE_VALIDATORE);
        assert.equal(actual.qualita, 'non-verificata');
    });
}

test('Interface separa il validatore locale dallo schema wire invariato', () => {
    const c = creaContratto(contesto());
    assert.equal(VERSIONE, 'giudice-json@1');
    assert.equal(VERSIONE_VALIDATORE, 'giudice-json-contenuto@2');
    assert.deepEqual(Object.keys(c).sort(), ['versione', 'versioneValidatore', 'schema', 'responseFormat', 'validaContenuto'].sort());
    assert.equal(Object.hasOwn(c, 'valida'), false);
    assert.equal(c.validaContenuto.length, 1);
    assert.equal(c.responseFormat.json_schema.name, 'mappai_giudice_v1');
    assert.equal(c.responseFormat.json_schema.strict, true);
});

for (const problema of ['', ' \n\t', 'x'.repeat(351), '😀'.repeat(351)])
    test('NO rifiuta problema vuoto o oltre350codepoint ' + JSON.stringify(problema.slice(0, 8)), () => {
        const r = risposta(); r.affermazioni.c1 = { esito: 'NO', prove: ['s1'], problema };
        const out = valuta(r);
        assert.equal(out.schemaConforme, true);
        assert.equal(out.conforme, false);
        assert.ok(out.errori.some(e => e.codice === 'problema-vuoto-o-lungo'));
        assert.equal(out.valore, null); assert.deepEqual(out.copertura.complete, []);
    });
test('NO accetta350codepoint anche oltre350unitàUTF16 e non normalizza', () => {
    const r = risposta(); r.affermazioni.c1 = { esito: 'NO', prove: ['s1'], problema: '😀'.repeat(350) };
    const raw = JSON.stringify(r, null, 2), out = valuta(raw);
    assert.equal(out.conforme, true); assert.equal(out.testoOriginale, raw);
    assert.equal(out.problemiDichiarati[0].problema, r.affermazioni.c1.problema);
});
for (const [nome, mutate, codice] of [
    ['prove', r => r.affermazioni.c1.prove = ['s1', 's1'], 'riferimenti-duplicati'],
    ['alternative', r => r.alternativeLette['i-mc'] = [0, 0, 2], 'indici-duplicati'],
    ['segnalazioni', r => {
        const issue = { campo: 'question', tipo: 'coherence', prova: { tipo: 'campo', riferimento: 'guide' }, problema: 'Contrasto.' };
        r.segnalazioni['i-open'] = [issue, structuredClone(issue)];
    }, 'segnalazione-duplicata']
]) test('controllo locale contro duplicati: ' + nome, () => {
    const r = risposta(); mutate(r); const out = valuta(r);
    assert.equal(out.schemaConforme, true); assert.equal(out.conforme, false);
    assert.ok(out.errori.some(e => e.codice === codice));
});
test('segnalazione di soli spazi è schema conforme ma localmente invalida', () => {
    const r = risposta(); r.segnalazioni['i-open'] = [{ campo: 'question', tipo: 'coherence',
        prova: { tipo: 'campo', riferimento: 'guide' }, problema: ' \n' }];
    const out = valuta(r); assert.equal(out.schemaConforme, true); assert.equal(out.conforme, false);
    assert.equal(out.errori[0].codice, 'problema-vuoto-o-lungo');
});
test('INCERTO conserva copertura3/4 senza autorizzazione o qualità dedotte', () => {
    const r = risposta(); r.affermazioni.c4 = { esito: 'INCERTO', prove: [], problema: '' };
    const out = valuta(r); assert.equal(out.conforme, true); assert.equal(out.completamento.stato, 'parziale');
    assert.equal(out.copertura.attese.length, 4); assert.deepEqual(out.copertura.complete, ['i-open', 'i-mc', 'i-flashcard']);
    assert.equal(out.copertura.affermazioni.find(c => c.id === 'c4').controllata, false);
    assert.equal(out.qualita, 'non-verificata');
    assert.equal(Object.hasOwn(out, 'applicabile'), false); assert.equal(Object.hasOwn(out, 'approvato'), false);
});
test('testo semanticamente errato resta strutturalmente conforme e qualità non verificata', () => {
    const r = risposta(); r.affermazioni.c1.prove = ['s2'];
    const out = valuta(r); assert.equal(out.conforme, true); assert.equal(out.qualita, 'non-verificata');
    assert.deepEqual(out.valore.affermazioni.c1.prove, ['s2']);
});
test('contesto è snapshot e schema/output valido sono congelati', () => {
    const context = contesto(), c = creaContratto(context), schemaPrima = structuredClone(c.schema);
    const prima = c.validaContenuto(fixture[0].testo);
    context.items.pop(); context.claims[0].id = 'mutato'; context.frasi[0].id = 'fonte-mutata';
    assert.deepEqual(c.schema, schemaPrima);
    assert.deepEqual(c.validaContenuto(fixture[0].testo), prima);
    assert.throws(() => c.schema.required.push('mutato'), TypeError);
    assert.throws(() => prima.copertura.complete.push('mutato'), TypeError);
});
test('input non testuale è respinto senza mutare o congelare il chiamante', () => {
    const nonTesto = { semplice: 'dato' }, out = creaContratto(contesto()).validaContenuto(nonTesto);
    assert.equal(out.conforme, false); assert.equal(out.jsonValido, false);
    assert.equal(out.testoOriginale, nonTesto); assert.equal(Object.isFrozen(nonTesto), false);
});
test('nessuna dipendenza da metadati, nessun default refusal nel risultato', () => {
    const r = creaContratto(contesto()).validaContenuto(fixture[0].testo);
    assert.equal(Object.hasOwn(r, 'metadati'), false); assert.equal(Object.hasOwn(r, 'refusal'), false);
    assert.equal(r.conforme, true);
});
for (const [nome, mutate] of [
    ['modello ignoto', c => c.modello = 'sconosciuto'],
    ['claim duplicata', c => c.claims.push(structuredClone(c.claims[0]))],
    ['fonte duplicata', c => c.frasi.push(structuredClone(c.frasi[0]))],
    ['decisioni docente', c => c.teacherDecisions = [{ id: 'x' }]],
    ['namespace sovrapposti', c => c.frasi[0].id = 'i-open'],
    ['campo claim inesistente', c => c.claims[0].field = 'answer'],
    ['accessor', c => Object.defineProperty(c, 'modello', { enumerable: true, get() { throw new Error('getter-non-deve-essere-letto'); } })]
]) test('preparazione contesto invariata: ' + nome, () => {
    const c = contesto(); mutate(c); assert.throws(() => creaContratto(c), TypeError);
});

}
{
const test = require("node:test");
const assert = require("node:assert/strict");
const { validaRisposta, LIMITI } = require("../tools/prova-per-costruzione/adapters/schema-json.mjs");

const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const refs = (minItems, maxItems) => ({ type: 'array', items: { type: 'string', enum: ['s1', 's2'] }, minItems, maxItems });
const verdict = { ...object({ esito: { type: 'string', enum: ['OK', 'NO', 'ISTR', 'INCERTO'] }, prove: refs(0, 5) }),
    anyOf: [object({ esito: { enum: ['OK'] }, prove: refs(1, 5) }),
        object({ esito: { enum: ['NO'] }, prove: refs(1, 1) }),
        object({ esito: { enum: ['ISTR', 'INCERTO'] }, prove: refs(0, 0) })] };
const codes = r => r.errori.map(e => e.codice);

test('schema comune: tutti i rami esito, senza esito positivo imposto', () => {
    for (const v of [{ esito: 'OK', prove: ['s1'] }, { esito: 'OK', prove: ['s1', 's2'] },
        { esito: 'NO', prove: ['s2'] }, { esito: 'ISTR', prove: [] }, { esito: 'INCERTO', prove: [] }]) {
        const r = validaRisposta(JSON.stringify(v), verdict);
        assert.equal(r.conforme, true); assert.deepEqual(r.valore, v); assert.deepEqual(r.errori, []);
    }
});

for (const [name, value, expected] of [
    ['OK senza prove', { esito: 'OK', prove: [] }, 'anyOf'],
    ['NO con troppe prove', { esito: 'NO', prove: ['s1', 's2'] }, 'anyOf'],
    ['ISTR con prove', { esito: 'ISTR', prove: ['s1'] }, 'anyOf'],
    ['ID fonte ignoto', { esito: 'OK', prove: ['s9'] }, 'enum'],
    ['campo richiesto assente', { esito: 'OK' }, 'required'],
    ['campo estraneo', { esito: 'OK', prove: ['s1'], altro: true }, 'additionalProperties'],
    ['tipo errato', { esito: 'OK', prove: 's1' }, 'type'],
    ['null', null, 'type'],
    ['array', [], 'type'],
    ['lista eccessiva', { esito: 'OK', prove: ['s1', 's1', 's1', 's1', 's1', 's1'] }, 'maxItems']
]) test(name, () => {
    const r = validaRisposta(JSON.stringify(value), verdict);
    assert.equal(r.jsonValido, true); assert.equal(r.conforme, false); assert.ok(codes(r).includes(expected));
});

for (const [name, raw] of [
    ['fence', '```json\n{}\n```'], ['prosa', 'Ecco {}'], ['BOM', '\uFEFF{}'],
    ['trailing', '{} altro'], ['due oggetti', '{}{}'], ['NaN', '{"x":NaN}'], ['vuoto', ''],
    ['virgola finale', '{"a":1,}']
]) test('nessun recupero: ' + name, () => {
    const r = validaRisposta(raw, {});
    assert.equal(r.jsonValido, false); assert.equal(r.conforme, false); assert.equal(codes(r)[0], 'json-sintassi');
});

test('chiavi duplicate, incluse escape equivalenti, sono ambigue', () => {
    for (const raw of ['{"a":1,"a":2}', '{"a":1,"\\u0061":1}', '[{"x/y~":1,"x/y~":1}]']) {
        const r = validaRisposta(raw, {});
        assert.equal(r.jsonValido, true); assert.equal(r.conforme, false);
        assert.equal(codes(r)[0], 'json-chiave-duplicata'); assert.equal(Object.hasOwn(r, 'valore'), false);
    }
    assert.equal(validaRisposta('[{"a":1},{"a":2}]', {}).conforme, true);
    assert.equal(validaRisposta('[{"x/y~":1,"x/y~":1}]', {}).errori[0].path, '/0/x~1y~0');
});

test('overflow numerico respinto anche in uno schema senza type', () => {
    for (const raw of ['1e999', '{"x":-1e999}', '[1e999]']) {
        assert.deepEqual(codes(validaRisposta(raw, {})), ['json-numero-non-finito']);
    }
    assert.equal(validaRisposta('0.25', { type: 'number' }).conforme, true);
});

test('interi non safe, perdita di precisione e underflow non cambiano i valori', () => {
    for (const raw of ['9007199254740993', '-9007199254740993', '9.007199254740993e15', '1e100']) {
        assert.equal(codes(validaRisposta(raw, { type: 'integer' }))[0], 'json-intero-non-sicuro');
    }
    // Lo schema con il valore già arrotondato è esso stesso fuori contratto.
    assert.throws(() => validaRisposta('9007199254740993', { type: 'integer', enum: [9007199254740992] }), TypeError);
    for (const raw of ['1e-999', '1.0000000000000000000001', '0.100000000000000000001']) {
        assert.equal(codes(validaRisposta(raw, {}))[0], 'json-numero-non-rappresentabile');
    }
    for (const [raw, valore] of [['1.00', 1], ['1e0', 1], ['10e-1', 1], ['0.1', 0.1],
        ['-0', 0], ['0e99999999999999999999', 0], ['9007199254740991', Number.MAX_SAFE_INTEGER]]) {
        assert.equal(validaRisposta(raw, { enum: [valore] }).conforme, true, raw);
    }
});

test('interi, booleani, numeri e null non vengono convertiti', () => {
    assert.equal(validaRisposta('true', { type: 'integer' }).conforme, false);
    assert.equal(validaRisposta('"1"', { type: 'integer' }).conforme, false);
    assert.equal(validaRisposta('1.5', { type: 'integer' }).conforme, false);
    assert.equal(validaRisposta('1', { type: 'boolean' }).conforme, false);
    assert.equal(validaRisposta('1.0', { type: 'integer' }).conforme, true);
    assert.equal(validaRisposta('null', { type: 'null' }).conforme, true);
});

test('enum usa uguaglianza JSON per oggetti, array e primitive', () => {
    assert.equal(validaRisposta('{"b":2,"a":1}', { enum: [{ a: 1, b: 2 }] }).conforme, true);
    assert.equal(validaRisposta('[2,1]', { enum: [[1, 2]] }).conforme, false);
    assert.equal(validaRisposta('false', { enum: [0] }).conforme, false);
    assert.equal(validaRisposta('null', { enum: [null] }).conforme, true);
});

test('anyOf valuta anche gli altri vincoli dello stesso schema', () => {
    assert.equal(validaRisposta('2', { type: 'string', anyOf: [{ type: 'number' }] }).conforme, false);
    assert.equal(validaRisposta('2', { anyOf: [{ enum: [1] }, { enum: [2] }] }).conforme, true);
    assert.deepEqual(codes(validaRisposta('3', { anyOf: [{ enum: [1] }, { enum: [2] }] })), ['anyOf']);
});

test('keyword applicabili solo al rispettivo tipo secondo JSON Schema', () => {
    assert.equal(validaRisposta('1', { required: ['a'], additionalProperties: false }).conforme, true);
    assert.equal(validaRisposta('{}', { minItems: 1, maxItems: 2 }).conforme, true);
    assert.equal(validaRisposta('"x"', { properties: { x: { type: 'number' } } }).conforme, true);
});

test('chiavi speciali non mutano prototipi e non ereditano lo schema', () => {
    for (const key of ['__proto__', 'constructor', 'toString']) {
        const schema = object({});
        assert.equal(validaRisposta(JSON.stringify({ [key]: { polluted: true } }), schema).conforme, false);
        const ammesso = JSON.parse('{"type":"object","properties":{"' + key + '":{"type":"string"}},"additionalProperties":false}');
        assert.equal(validaRisposta(JSON.stringify({ [key]: 'dato' }), ammesso).conforme, true);
    }
    assert.equal({}.polluted, undefined);
});

test('schema non implementato o malformato fallisce esplicitamente', () => {
    const schemas = [true, null, [], { minLength: 1 }, { type: ['string', 'null'] },
        { properties: [] }, { required: ['a', 'a'] }, { required: [1] },
        { additionalProperties: {} }, { items: false }, { minItems: -1 }, { maxItems: 1.1 },
        { minItems: 2, maxItems: 1 }, { anyOf: [] }, { enum: [] }, { enum: [NaN] },
        { enum: [undefined] }, { enum: [1, 1] }, { enum: [{ a: 1, b: 2 }, { b: 2, a: 1 }] },
        { enum: [new Date()] }, { type: undefined }];
    for (const s of schemas) assert.throws(() => validaRisposta('{}', s), TypeError);
    const cyclic = {}; cyclic.items = cyclic;
    assert.throws(() => validaRisposta('{}', cyclic), TypeError);
    const accessor = Object.defineProperty({}, 'type', { enumerable: true, get() { throw new Error('non chiamare'); } });
    assert.throws(() => validaRisposta('{}', accessor), TypeError);
    const hidden = Object.defineProperty({}, 'type', { get() { throw new Error('non chiamare'); } });
    assert.throws(() => validaRisposta('{}', hidden), TypeError);
    assert.throws(() => validaRisposta('{}', Object.defineProperty({}, 'type', { value: 'object' })), TypeError);
});

test('limiti testo, profondità e schema falliscono senza recupero', () => {
    assert.equal(codes(validaRisposta(' '.repeat(LIMITI.bytesTesto + 1), {}))[0], 'json-limite-byte');
    assert.equal(codes(validaRisposta(JSON.stringify('è'.repeat(LIMITI.bytesTesto / 2)), {}))[0], 'json-limite-byte');
    const raw = '['.repeat(66) + '0' + ']'.repeat(66);
    assert.equal(codes(validaRisposta(raw, {}))[0], 'json-limite-struttura');
    let schema = {};
    for (let i = 0; i < 66; i++) schema = { items: schema };
    assert.throws(() => validaRisposta('[]', schema), TypeError);
    assert.throws(() => validaRisposta('0', { enum: ['x'.repeat(LIMITI.bytesSchema)] }), TypeError);
});

test('limite numero nodi del dato anche senza items nello schema', () => {
    const raw = '[' + Array(LIMITI.nodiValore + 1).fill('0').join(',') + ']';
    assert.equal(codes(validaRisposta(raw, {}))[0], 'json-limite-struttura');
});

test('budget di visita impedisce espansioni di validazione eccessive', () => {
    const raw = JSON.stringify(Array(50000).fill(0));
    const schema = { anyOf: Array.from({ length: 30 }, () => ({ type: 'array', items: { enum: [1] } })) };
    assert.equal(codes(validaRisposta(raw, schema))[0], 'schema-limite-validazione');
});

test('limite diagnostiche non promuove risposte invalide', () => {
    const r = validaRisposta(JSON.stringify(Array(1000).fill('x')), { type: 'array', items: { type: 'number' } });
    assert.equal(r.conforme, false); assert.equal(r.errori.length, LIMITI.errori);
});

test('purezza, determinismo e immutabilità dello schema', () => {
    const schema = structuredClone(verdict);
    const before = JSON.stringify(schema);
    const raw = '{"esito":"OK","prove":["s1"]}';
    const a = validaRisposta(raw, schema), b = validaRisposta(raw, schema);
    assert.deepEqual(a, b); assert.equal(JSON.stringify(schema), before);
    a.valore.prove.push('s2'); assert.deepEqual(b.valore.prove, ['s1']);
    assert.equal(validaRisposta(null, schema).conforme, false);
});

}
