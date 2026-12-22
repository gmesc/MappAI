// Recuperato dalla consegna HTTP; 0142 allinea i contatori dell’uso alla convenzione Google.
// Solo funzioni pure, nessuna rete o credenziale.
export const LIMITI_ADAPTER = Object.freeze({ bytesRawHTTP: 4 * 1024 * 1024,
    bytesRichiesta: 4 * 1024 * 1024, maxOutputTokens: 1048576 });
const has = (x, k) => Object.hasOwn(x, k);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const plain = x => object(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x));
const bytes = x => new TextEncoder().encode(x).byteLength;
const freeze = x => {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.values(x).forEach(freeze); Object.freeze(x); }
    return x;
};
const copy = x => JSON.parse(JSON.stringify(x));
const equal = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const ak = Object.keys(a), bk = Object.keys(b);
    return ak.length === bk.length && ak.every(k => has(b, k) && equal(a[k], b[k]));
};
const error = (code, inviata = false) => {
    const e = new Error(code); e.code = code; e.inviata = inviata; throw e;
};
function exact(x, required, optional = []) {
    return plain(x) && required.every(k => has(x, k)) && Object.keys(x).every(k => [...required, ...optional].includes(k));
}
export function safeCopy(input) {
    let count = 0;
    const ancestors = new Set();
    function visit(x, depth) {
        if (++count > 100000 || depth > 64) error('adapter-dati-troppo-grandi');
        if (x === null || typeof x === 'string' || typeof x === 'boolean') return x;
        if (typeof x === 'number' && Number.isFinite(x)) return x;
        if ((!Array.isArray(x) && !plain(x)) || ancestors.has(x)) error('adapter-dati-non-json');
        ancestors.add(x);
        const out = Array.isArray(x) ? [] : {};
        const keys = Reflect.ownKeys(x);
        for (const key of keys) {
            if (Array.isArray(x) && key === 'length') continue;
            const d = Object.getOwnPropertyDescriptor(x, key);
            if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key) ||
                !d.enumerable || !has(d, 'value')) error('adapter-dati-non-json');
            out[key] = visit(d.value, depth + 1);
        }
        if (Array.isArray(x) && (Object.keys(x).length !== x.length || Object.keys(x).some((k, i) => k !== String(i))))
            error('adapter-dati-non-json');
        ancestors.delete(x);
        return out;
    }
    return visit(input, 0);
}
const tokenCount = n => Number.isSafeInteger(n) && n >= 0;

export function leggiUso(body) {
    const presente = has(body, 'usage'), originale = presente ? body.usage : null;
    const d = presente && plain(originale) ? originale.completion_tokens_details : null;
    const reasoning = plain(d) && has(d, 'reasoning_tokens') ? d.reasoning_tokens : null;
    if (!plain(originale) || !['prompt_tokens', 'completion_tokens', 'total_tokens'].every(k => tokenCount(originale[k])) ||
        originale.total_tokens !== originale.prompt_tokens + originale.completion_tokens ||
        (reasoning !== null && (!tokenCount(reasoning) || reasoning > originale.completion_tokens)) ||
        (plain(d) && has(d, 'reasoning_tokens') && d.reasoning_tokens === null)) {
        return { usagePresente: presente, usageOriginale: originale, diagnosticaUso: [presente ? 'usage-incoerente' : 'usage-assente'] };
    }
    const usageMetadata = { promptTokenCount: originale.prompt_tokens, candidatesTokenCount: originale.completion_tokens - (reasoning ?? 0),
        totalTokenCount: originale.total_tokens };
    if (reasoning !== null) usageMetadata.thoughtsTokenCount = reasoning;
    return { usagePresente: presente, usageOriginale: originale, diagnosticaUso: [], usageMetadata };
}

export function richiestaNativa(input, modello, contratto) {
    const r = safeCopy(input);
    if (!exact(r, ['provider', 'model', 'fase', 'payload', 'opzioniPonte', 'dati']) || r.provider !== 'infomaniak' ||
        r.model !== modello || r.fase !== 'giudice' || r.dati !== null || !exact(r.opzioniPonte, [])) error('adapter-richiesta-non-ammessa');
    if (!exact(r.payload, ['contents', 'generationConfig'], ['systemInstruction'])) error('adapter-payload-non-ammesso');
    const gc = r.payload.generationConfig;
    if (!exact(gc, ['temperature', 'maxOutputTokens', 'responseMimeType', 'responseSchema']) ||
        typeof gc.temperature !== 'number' || !Number.isFinite(gc.temperature) || gc.temperature < 0 || gc.temperature > 2 ||
        !Number.isSafeInteger(gc.maxOutputTokens) || gc.maxOutputTokens < 1 || gc.maxOutputTokens > LIMITI_ADAPTER.maxOutputTokens ||
        gc.responseMimeType !== 'application/json' || !equal(gc.responseSchema, contratto.schema)) error('adapter-configurazione-non-ammessa');
    const testo = parts => {
        if (!Array.isArray(parts) || !parts.length || parts.some(p => !exact(p, ['text']) || typeof p.text !== 'string'))
            error('adapter-solo-testo');
        return parts.map(p => p.text).join('');
    };
    const messages = [];
    if (has(r.payload, 'systemInstruction')) {
        if (!exact(r.payload.systemInstruction, ['parts'])) error('adapter-system-non-ammesso');
        messages.push({ role: 'system', content: testo(r.payload.systemInstruction.parts) });
    }
    if (!Array.isArray(r.payload.contents) || !r.payload.contents.length) error('adapter-contents-non-validi');
    for (const c of r.payload.contents) {
        if (!exact(c, ['role', 'parts']) || !['user', 'model'].includes(c.role)) error('adapter-contents-non-validi');
        messages.push({ role: c.role === 'model' ? 'assistant' : 'user', content: testo(c.parts) });
    }
    const native = { model: modello, messages, temperature: gc.temperature, max_completion_tokens: gc.maxOutputTokens,
        stream: false, n: 1, reasoning_effort: 'none', response_format: copy(contratto.responseFormat) };
    if (bytes(JSON.stringify(native)) > LIMITI_ADAPTER.bytesRichiesta) error('adapter-richiesta-troppo-grande');
    return freeze(native);
}

