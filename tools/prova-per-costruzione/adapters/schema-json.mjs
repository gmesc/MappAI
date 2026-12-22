// Motore puro, comune ai tre modelli. Nessuna rete, filesystem o normalizzazione.
// Derivato dal sottoinsieme provato in ../supporto-formati-20261104/protocollo.mjs;
// l'esperimento congelato non viene importato né modificato. Non è un'implementazione
// completa di JSON Schema: keyword non implementate sono errori di configurazione.
export const LIMITI = Object.freeze({ bytesTesto: 1048576, profondita: 64,
    nodiSchema: 20000, bytesSchema: 2097152, nodiValore: 100000,
    passiValidazione: 1000000, errori: 256 });

const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'enum',
    'items', 'minItems', 'maxItems', 'anyOf']);
const TIPI = new Set(['object', 'array', 'string', 'boolean', 'number', 'integer', 'null']);
const has = (o, k) => Object.hasOwn(o, k);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const plain = x => object(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x));
const pointer = s => String(s).replaceAll('~', '~0').replaceAll('/', '~1');
const bytes = s => new TextEncoder().encode(s).byteLength;
const stessa = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const ak = Object.keys(a), bk = Object.keys(b);
    return ak.length === bk.length && ak.every(k => has(b, k) && stessa(a[k], b[k]));
};

// Schema e valori enum devono essere veri dati JSON, senza cicli, accessor o
// conversioni implicite (Date, undefined, NaN...). Limiti applicati prima del walk.
function controllaDatiSchema(root) {
    const antenati = new Set();
    let nodi = 0;
    function visita(x, livello) {
        if (++nodi > LIMITI.nodiSchema || livello > LIMITI.profondita) throw new TypeError('Limite struttura schema');
        if (x === null || typeof x === 'string' || typeof x === 'boolean') return;
        // Il contratto usa indici piccoli: interi oltre la precisione di Number
        // non sono dati ammessi, nemmeno dentro enum dello schema.
        if (typeof x === 'number' && Number.isFinite(x) && (!Number.isInteger(x) || Number.isSafeInteger(x))) return;
        if (!Array.isArray(x) && !plain(x)) throw new TypeError('Schema contiene dati non JSON');
        if (antenati.has(x)) throw new TypeError('Schema ciclico');
        antenati.add(x);
        for (const k of Reflect.ownKeys(x)) {
            if (typeof k !== 'string') throw new TypeError('Schema contiene chiavi non JSON');
            if (Array.isArray(x) && k === 'length') continue;
            const descriptor = Object.getOwnPropertyDescriptor(x, k);
            if (!descriptor.enumerable || !has(descriptor, 'value')) throw new TypeError('Proprietà non JSON nello schema');
        }
        const keys = Object.keys(x);
        if (Array.isArray(x) && (keys.length !== x.length || keys.some((k, i) => k !== String(i))))
            throw new TypeError('Schema contiene array non JSON');
        for (const k of keys) {
            const descriptor = Object.getOwnPropertyDescriptor(x, k);
            if (!has(descriptor, 'value')) throw new TypeError('Accessor nello schema');
            visita(descriptor.value, livello + 1);
        }
        antenati.delete(x);
    }
    visita(root, 0);
    if (bytes(JSON.stringify(root)) > LIMITI.bytesSchema) throw new TypeError('Limite byte schema');
}

function verificaSchema(schema) {
    controllaDatiSchema(schema);
    function visita(s) {
        if (!plain(s)) throw new TypeError('Schema deve essere un oggetto');
        for (const key of Object.keys(s)) if (!KEYWORDS.has(key)) throw new TypeError('Keyword non implementata: ' + key);
        if (has(s, 'type') && !TIPI.has(s.type)) throw new TypeError('Tipo schema non implementato');
        if (has(s, 'properties')) {
            if (!plain(s.properties)) throw new TypeError('properties non valido');
            Object.values(s.properties).forEach(visita);
        }
        if (has(s, 'required') && (!Array.isArray(s.required) || s.required.some(x => typeof x !== 'string') ||
            new Set(s.required).size !== s.required.length)) throw new TypeError('required non valido');
        if (has(s, 'additionalProperties') && typeof s.additionalProperties !== 'boolean')
            throw new TypeError('additionalProperties non implementato');
        if (has(s, 'enum')) {
            if (!Array.isArray(s.enum) || !s.enum.length) throw new TypeError('enum non valido');
            // Limite esplicito per mantenere finito anche il controllo di unicità.
            if (s.enum.length > 2000) throw new TypeError('Limite enum');
            for (let i = 0; i < s.enum.length; i++)
                if (s.enum.slice(0, i).some(v => stessa(v, s.enum[i]))) throw new TypeError('enum duplicato');
        }
        for (const key of ['minItems', 'maxItems']) if (has(s, key) &&
            (!Number.isSafeInteger(s[key]) || s[key] < 0)) throw new TypeError(key + ' non valido');
        if (s.minItems > s.maxItems) throw new TypeError('Limiti array incoerenti');
        if (has(s, 'items')) visita(s.items);
        if (has(s, 'anyOf')) {
            if (!Array.isArray(s.anyOf) || !s.anyOf.length) throw new TypeError('anyOf non valido');
            s.anyOf.forEach(visita);
        }
    }
    visita(schema);
}

class Limite extends Error {}
function aggiungi(errori, path, codice) {
    if (errori.length < LIMITI.errori) errori.push({ path, codice });
}

// Confronto decimale lessicale, senza arrotondamenti: 1.0 e 1e0 equivalgono a 1,
// mentre 1.00000000000000000001 non deve diventare silenziosamente l'intero 1.
// Lo stesso controllo intercetta underflow (1e-999 -> 0).
function decimaleCanonico(token) {
    const [, segno, intera, frazione = '', esponente = '0'] = token.match(/^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
    let cifre = (intera + frazione).replace(/^0+/, '');
    if (!cifre) return '0';
    const senzaZeri = cifre.replace(/0+$/, '');
    const potenza = Number(esponente) - frazione.length + cifre.length - senzaZeri.length;
    // Un esponente di questa taglia non è rappresentabile con precisione utile
    // in Number né compensabile da un testo entro il limite di un MiB.
    if (!Number.isSafeInteger(potenza) || Math.abs(potenza) > LIMITI.bytesTesto * 2) return null;
    return segno + senzaZeri + 'e' + potenza;
}

// JSON.parse verifica la grammatica; la scansione successiva impedisce di perdere
// chiavi duplicate (anche con escape), di accettare overflow e strutture smisurate.
function verificaRaw(testo) {
    const tokens = testo.match(/"(?:\\[\s\S]|[^"\\])*"|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:]/g) || [];
    let indice = 0, nodi = 0;
    const errori = [];
    function visita(path, livello) {
        if (++nodi > LIMITI.nodiValore || livello > LIMITI.profondita) throw new Limite('json-limite-struttura');
        const token = tokens[indice++];
        if (token === '{') {
            const nomi = new Set();
            if (tokens[indice] === '}') { indice++; return; }
            while (indice < tokens.length) {
                const nome = JSON.parse(tokens[indice++]);
                const next = path + '/' + pointer(nome);
                if (nomi.has(nome)) aggiungi(errori, next, 'json-chiave-duplicata');
                nomi.add(nome); indice++;
                visita(next, livello + 1);
                if (tokens[indice++] === '}') return;
            }
        } else if (token === '[') {
            if (tokens[indice] === ']') { indice++; return; }
            let n = 0;
            while (indice < tokens.length) {
                visita(path + '/' + n++, livello + 1);
                if (tokens[indice++] === ']') return;
            }
        } else if (token[0] !== '"' && !['true', 'false', 'null'].includes(token)) {
            const numero = Number(token);
            if (!Number.isFinite(numero)) aggiungi(errori, path, 'json-numero-non-finito');
            else if (Number.isInteger(numero) && !Number.isSafeInteger(numero)) aggiungi(errori, path, 'json-intero-non-sicuro');
            else if (decimaleCanonico(token) !== decimaleCanonico(JSON.stringify(numero)))
                aggiungi(errori, path, 'json-numero-non-rappresentabile');
        }
    }
    visita('', 0);
    return errori;
}

function valida(valore, schema, path, budget, errori) {
    if (++budget.passi > LIMITI.passiValidazione) throw new Limite('schema-limite-validazione');
    let valido = true;
    const errore = codice => { valido = false; aggiungi(errori, path, codice); };
    const giusto = !has(schema, 'type') || ({ object: object(valore), array: Array.isArray(valore),
        string: typeof valore === 'string', boolean: typeof valore === 'boolean', null: valore === null,
        number: typeof valore === 'number' && Number.isFinite(valore), integer: Number.isInteger(valore) })[schema.type];
    if (!giusto) errore('type');
    if (schema.enum && !schema.enum.some(v => stessa(v, valore))) errore('enum');
    if (schema.anyOf) {
        let trovato = false;
        for (const ramo of schema.anyOf) {
            if (valida(valore, ramo, path, budget, [])) { trovato = true; break; }
        }
        if (!trovato) errore('anyOf');
    }
    if (object(valore)) {
        for (const key of schema.required || []) if (!has(valore, key)) {
            valido = false; aggiungi(errori, path + '/' + pointer(key), 'required');
        }
        for (const [key, value] of Object.entries(valore)) {
            if (schema.properties && has(schema.properties, key)) {
                if (!valida(value, schema.properties[key], path + '/' + pointer(key), budget, errori)) valido = false;
            } else if (schema.additionalProperties === false) {
                valido = false; aggiungi(errori, path + '/' + pointer(key), 'additionalProperties');
            }
        }
    }
    if (Array.isArray(valore)) {
        if (has(schema, 'minItems') && valore.length < schema.minItems) errore('minItems');
        if (has(schema, 'maxItems') && valore.length > schema.maxItems) errore('maxItems');
        if (schema.items) valore.forEach((v, i) => {
            if (!valida(v, schema.items, path + '/' + i, budget, errori)) valido = false;
        });
    }
    return valido;
}

export function validaRisposta(testo, schemaAtteso) {
    verificaSchema(schemaAtteso);
    const rifiuta = (codice, jsonValido = false) => ({ jsonValido, conforme: false, errori: [{ path: '', codice }] });
    if (typeof testo !== 'string') return rifiuta('testo-non-stringa');
    if (testo.length > LIMITI.bytesTesto || bytes(testo) > LIMITI.bytesTesto) return rifiuta('json-limite-byte');
    let valore;
    try { valore = JSON.parse(testo); }
    catch { return rifiuta('json-sintassi'); }
    try {
        const erroriRaw = verificaRaw(testo);
        if (erroriRaw.length) return { jsonValido: true, conforme: false, errori: erroriRaw };
        const errori = [];
        const conforme = valida(valore, schemaAtteso, '', { passi: 0 }, errori);
        return { jsonValido: true, conforme, errori, valore };
    } catch (error) {
        if (error instanceof Limite) return rifiuta(error.message, true);
        throw error;
    }
}
