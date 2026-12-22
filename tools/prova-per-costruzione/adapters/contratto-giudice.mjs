// Validatore canonico del solo contenuto per il nuovo percorso offline.
// Derivato dal contratto congelato giudice-json@1: schema e controlli invariati.
// Non osserva metadati, non attesta applicabilità o qualità, non effettua invii.
// ISTR esprime solo eleggibilità strutturale, non un giudizio semantico.
import { validaRisposta } from './schema-json.mjs';

export const VERSIONE = 'giudice-json@1';
export const VERSIONE_VALIDATORE = 'giudice-json-contenuto@2';
export const MODELLI = Object.freeze([
    'google/gemma-4-31B-it',
    'mistralai/Mistral-Small-4-119B-2603',
    'Qwen/Qwen3.5-397B-A17B-FP8'
]);
const CAMPI = Object.freeze({
    open: ['question', 'guide', 'criteria'],
    mc: ['question', 'options', 'correctIndex', 'explanation'],
    synthesis: ['text'],
    flashcard: ['question', 'answer']
});
const TIPI = ['semantic', 'coherence', 'editorial', 'accessibility'];
const oggetto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const congela = x => {
    if (x && typeof x === 'object') { Object.values(x).forEach(congela); Object.freeze(x); }
    return x;
};
const copia = x => JSON.parse(JSON.stringify(x));
const pointer = x => String(x).replaceAll('~', '~0').replaceAll('/', '~1');
const enumString = valori => ({ type: 'string', enum: valori });
const chiuso = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const mappa = entries => chiuso(Object.fromEntries(entries));
const lista = (items, minItems, maxItems) => ({ type: 'array', items, minItems, maxItems });
const fail = message => { throw new TypeError(message); };
const idValido = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id) &&
    !['__proto__', 'constructor', 'prototype'].includes(id);

function datiSerializzabili(value, depth = 0, seen = new Set()) {
    if (depth > 32) fail('Contesto troppo profondo');
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
    if (typeof value === 'number' && Number.isFinite(value)) return;
    if (!oggetto(value) && !Array.isArray(value)) fail('Contesto non serializzabile');
    if (seen.has(value)) fail('Contesto ciclico');
    if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail('Contesto non semplice');
    seen.add(value);
    if (Reflect.ownKeys(value).some(k => typeof k === 'symbol')) fail('Simboli non ammessi nel contesto');
    for (const [k, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
        if (k === 'length' && Array.isArray(value)) continue;
        if (!Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) fail('Accessor o proprietà nascosta nel contesto');
        if (['__proto__', 'constructor', 'prototype'].includes(k)) fail('Chiave riservata nel contesto');
        datiSerializzabili(descriptor.value, depth + 1, seen);
    }
    if (Array.isArray(value) && (Object.keys(value).length !== value.length ||
        Object.keys(value).some((key, index) => key !== String(index)))) fail('Array sparso o con proprietà aggiuntive');
    seen.delete(value);
}

function preparaContesto(input) {
    if (!oggetto(input)) fail('Contesto obbligatorio');
    datiSerializzabili(input);
    const keys = ['modello', 'items', 'claims', 'frasi', 'teacherDecisions'];
    if (Object.keys(input).length !== keys.length || keys.some(k => !Object.hasOwn(input, k))) fail('Campi del contesto non previsti o mancanti');
    if (!MODELLI.includes(input.modello)) fail('Modello non previsto');
    if (!Array.isArray(input.teacherDecisions) || input.teacherDecisions.length) fail('Decisioni docente fuori dal contratto @1');
    for (const [key, min, max] of [['items', 1, 100], ['claims', 0, 1000], ['frasi', 1, 10000]]) {
        if (!Array.isArray(input[key]) || input[key].length < min || input[key].length > max) fail('Dimensione non ammessa: ' + key);
        const ids = input[key].map(x => oggetto(x) ? x.id : null);
        if (ids.some(id => !idValido(id)) || new Set(ids).size !== ids.length) fail('ID mancanti, riservati o duplicati: ' + key);
    }
    const allIds = [...input.items, ...input.claims, ...input.frasi].map(x => x.id);
    if (new Set(allIds).size !== allIds.length) fail('Namespace attività, claim e fonti sovrapposti');
    const context = copia(input), itemMap = new Map(context.items.map(i => [i.id, i]));
    for (const item of context.items) {
        if (!Object.hasOwn(CAMPI, item.kind)) fail('Materiale non previsto');
        if (!CAMPI[item.kind].some(k => Object.hasOwn(item, k))) fail('Attività senza campi di contenuto');
        if (item.kind === 'mc' && (!Array.isArray(item.options) || item.options.length < 2 ||
            item.options.length > 100 || item.options.some(x => typeof x !== 'string' || !x.trim()))) fail('Alternative MC non valide');
    }
    for (const claim of context.claims) {
        const item = itemMap.get(claim.itemId);
        if (!item || !CAMPI[item.kind].includes(claim.field) || !Object.hasOwn(item, claim.field)) fail('Claim con attività o campo inesistente');
        if (typeof claim.text !== 'string' || !claim.text.trim()) fail('Testo claim mancante');
    }
    if (context.frasi.some(s => typeof s.text !== 'string' || !s.text.trim())) fail('Fonte senza testo');
    return congela(context);
}

function istruzioneAmmessa(claim, item) {
    return ['guide', 'criteria'].includes(claim.field) || (claim.field === 'text' && item.kind === 'synthesis' &&
        /^(?:ecco come funziona(?:no)?|vediamo come|here is how|here are the steps)\b[^.!?;\n]*:\s*$/iu.test(claim.text));
}

function schemaPer(context) {
    const fonti = context.frasi.map(s => s.id), items = new Map(context.items.map(i => [i.id, i]));
    const prove = (min, max) => lista(enumString(fonti), min, max);
    // L'enum delle fonti è sullo schema esterno, in congiunzione con anyOf.
    // Non replicarlo in ogni ramo: un lotto reale contiene decine di claim/fonti.
    const ramo = (esito, min, max, problema = enumString([''])) => chiuso({ esito: enumString([esito]),
        prove: lista({ type: 'string' }, min, max), problema });
    const affermazioni = context.claims.map(c => {
        const esiti = ['OK', 'NO', 'INCERTO'];
        const rami = [ramo('OK', 1, 5), ramo('NO', 1, 1, { type: 'string' }), ramo('INCERTO', 0, 0)];
        if (istruzioneAmmessa(c, items.get(c.itemId))) { esiti.push('ISTR'); rami.push(ramo('ISTR', 0, 0)); }
        return [c.id, { ...chiuso({ esito: enumString(esiti), prove: prove(0, 5), problema: { type: 'string' } }), anyOf: rami }];
    });
    const segnalazioni = context.items.map(item => {
        const campi = CAMPI[item.kind].filter(k => Object.hasOwn(item, k));
        const prova = { ...chiuso({ tipo: enumString(['fonte', 'campo']), riferimento: { type: 'string' } }), anyOf: [
            chiuso({ tipo: enumString(['fonte']), riferimento: enumString(fonti) }),
            chiuso({ tipo: enumString(['campo']), riferimento: enumString(campi) })
        ] };
        return [item.id, lista(chiuso({ campo: enumString(['$item', ...campi]), tipo: enumString(TIPI), prova,
            problema: { type: 'string' } }), 0, 200)];
    });
    return chiuso({
        versione: enumString([VERSIONE]),
        esame: mappa(context.items.map(i => [i.id, { type: 'boolean' }])),
        affermazioni: mappa(affermazioni),
        alternativeLette: mappa(context.items.filter(i => i.kind === 'mc').map(i => [i.id,
            lista({ type: 'integer', enum: i.options.map((_, n) => n) }, 0, i.options.length)])),
        segnalazioni: mappa(segnalazioni)
    });
}

function controlliLocali(value) {
    const errori = [];
    const aggiungi = (path, codice) => errori.push({ path, codice });
    const problema = (value, path) => {
        // Lunghezza in code point, non bytes. Nessun trim applicato al dato restituito.
        if (!value.trim() || [...value].length > 350) aggiungi(path, 'problema-vuoto-o-lungo');
    };
    for (const [id, c] of Object.entries(value.affermazioni)) {
        const path = '/affermazioni/' + pointer(id);
        if (new Set(c.prove).size !== c.prove.length) aggiungi(path + '/prove', 'riferimenti-duplicati');
        if (c.esito === 'NO') problema(c.problema, path + '/problema');
    }
    for (const [id, indici] of Object.entries(value.alternativeLette))
        if (new Set(indici).size !== indici.length) aggiungi('/alternativeLette/' + pointer(id), 'indici-duplicati');
    for (const [id, issues] of Object.entries(value.segnalazioni)) {
        const seen = new Set();
        for (const [index, issue] of issues.entries()) {
            const path = '/segnalazioni/' + pointer(id) + '/' + index;
            problema(issue.problema, path + '/problema');
            const key = JSON.stringify([issue.campo, issue.tipo, issue.prova.tipo, issue.prova.riferimento, issue.problema]);
            if (seen.has(key)) aggiungi(path, 'segnalazione-duplicata');
            seen.add(key);
        }
    }
    return errori;
}

function coperturaDi(value, context) {
    const affermazioni = context.claims.map(c => ({ id: c.id, itemId: c.itemId,
        esito: value.affermazioni[c.id].esito, controllata: value.affermazioni[c.id].esito !== 'INCERTO' }));
    const alternative = context.items.filter(i => i.kind === 'mc').map(i => ({ itemId: i.id,
        lette: value.alternativeLette[i.id].slice(), totale: i.options.length }));
    const esaminate = context.items.filter(i => value.esame[i.id]).map(i => i.id);
    const complete = context.items.filter(i => value.esame[i.id] &&
        affermazioni.filter(c => c.itemId === i.id).every(c => c.controllata) &&
        (i.kind !== 'mc' || value.alternativeLette[i.id].length === i.options.length)).map(i => i.id);
    return { attese: context.items.map(i => i.id), esaminate, complete, affermazioni, alternative };
}

/**
 * Il contesto è fornito dal chiamante, senza derivare ID dalla risposta.
 * Il risultato certifica solo formato e copertura dichiarata. I testi delle fonti
 * non vengono confrontati semanticamente con i giudizi. Nessun invio automatico.
 */
export function creaContratto(input) {
    const context = preparaContesto(input), schema = congela(schemaPer(context));
    // Controlla subito il sottoinsieme e i limiti del motore, prima dell'uso.
    validaRisposta('{}', schema);
    const responseFormat = congela({ type: 'json_schema', json_schema: { name: 'mappai_giudice_v1', strict: true, schema } });
    function validaContenuto(testo) {
        const base = { versione: VERSIONE, versioneValidatore: VERSIONE_VALIDATORE, ambito: 'solo-contenuto',
            modello: context.modello, testoOriginale: testo,
            jsonValido: null, schemaConforme: null, conforme: false, valore: null,
            qualita: 'non-verificata', problemiDichiarati: [],
            copertura: { attese: context.items.map(i => i.id), esaminate: [], complete: [], affermazioni: [], alternative: [] },
            completamento: { stato: 'non_disponibile', motivo: 'risposta-rifiutata' } };
        const parsed = validaRisposta(testo, schema);
        base.jsonValido = parsed.jsonValido; base.schemaConforme = parsed.conforme;
        if (!parsed.conforme) return { ...base, errori: parsed.errori };
        const errori = controlliLocali(parsed.valore);
        if (errori.length) return { ...base, errori };
        const valore = parsed.valore, copertura = coperturaDi(valore, context);
        const problemiDichiarati = [
            ...context.claims.filter(c => valore.affermazioni[c.id].esito === 'NO').map(c => ({ origine: 'affermazione',
                claimId: c.id, itemId: c.itemId, campo: c.field, tipo: 'semantic',
                prova: { tipo: 'fonte', riferimento: valore.affermazioni[c.id].prove[0] }, problema: valore.affermazioni[c.id].problema })),
            ...Object.entries(valore.segnalazioni).flatMap(([itemId, issues]) => issues.map(i => ({ origine: 'segnalazione', itemId, ...i })))
        ];
        const completo = copertura.complete.length === copertura.attese.length;
        return congela({ ...base, conforme: true, valore, copertura, problemiDichiarati, errori: [],
            completamento: { stato: completo ? 'completo' : 'parziale',
                motivo: completo ? 'copertura-dichiarata-completa' : 'esame-claim-o-alternative-incompleti' } });
    }
    return Object.freeze({ versione: VERSIONE, versioneValidatore: VERSIONE_VALIDATORE, schema, responseFormat, validaContenuto });
}
