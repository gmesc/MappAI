// Adapter testuale HTTP completo. Il trasporto è obbligatorio e non ha default.
import { isDeepStrictEqual } from 'node:util';
import { congelaProfondo as congela } from '../strategie-core.mjs';
import { safeCopy } from './richiesta-uso-infomaniak.mjs';
import { validaRisposta } from './schema-json.mjs';

export const VERSIONE_GOOGLE = 'google-http-offline@2';
export const LIMITI_GOOGLE = Object.freeze({ bytes: 1048576, attesaMs: 180000, maxOutputTokens: 1048576 });
const FINE_GOOGLE = Object.freeze({STOP: 'regolare', MAX_TOKENS: 'limite', SAFETY: 'filtro',
    RECITATION: 'filtro', BLOCKLIST: 'filtro', PROHIBITED_CONTENT: 'filtro', SPII: 'filtro', IMAGE_SAFETY: 'filtro',
    MALFORMED_FUNCTION_CALL: 'strumento', UNEXPECTED_TOOL_CALL: 'strumento', TOO_MANY_TOOL_CALLS: 'strumento'});
const timerReale = { imposta: (f, ms) => setTimeout(f, ms), annulla: h => clearTimeout(h) };
const copia = x => JSON.parse(JSON.stringify(x));
const oggetto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const esatto = (x, necessari, opzionali = []) => oggetto(x) && necessari.every(k => Object.hasOwn(x, k)) &&
    Object.keys(x).every(k => [...necessari, ...opzionali].includes(k));
const errore = code => { throw Object.assign(new Error(code), { code, inviata: false }); };

function richiestaNativa(input, modello, fase) {
    const r = safeCopy(input);
    if (!esatto(r, ['provider', 'model', 'fase', 'payload', 'opzioniPonte', 'dati']) || r.provider !== 'google' ||
        r.model !== modello || r.fase !== fase || r.dati !== null || !esatto(r.opzioniPonte, [])) errore('google-richiesta-non-ammessa');
    const p = r.payload;
    if (!esatto(p, ['contents', 'generationConfig'], ['systemInstruction'])) errore('google-payload-non-ammesso');
    const gc = p.generationConfig;
    if (!esatto(gc, ['temperature', 'maxOutputTokens'], ['responseMimeType', 'responseSchema']) ||
        typeof gc.temperature !== 'number' || gc.temperature < 0 || gc.temperature > 2 ||
        !Number.isSafeInteger(gc.maxOutputTokens) || gc.maxOutputTokens < 1 || gc.maxOutputTokens > LIMITI_GOOGLE.maxOutputTokens ||
        (Object.hasOwn(gc, 'responseMimeType') && !['application/json', 'text/plain'].includes(gc.responseMimeType)) ||
        (Object.hasOwn(gc, 'responseSchema') && (gc.responseMimeType !== 'application/json' || !oggetto(gc.responseSchema))))
        errore('google-configurazione-non-ammessa');
    const parti = a => Array.isArray(a) && a.length > 0 && a.every(p => esatto(p, ['text']) && typeof p.text === 'string');
    if (!Array.isArray(p.contents) || !p.contents.length || p.contents.some(c =>
        !esatto(c, ['role', 'parts']) || !['user', 'model'].includes(c.role) || !parti(c.parts))) errore('google-solo-testo');
    if (Object.hasOwn(p, 'systemInstruction') && (!esatto(p.systemInstruction, ['parts']) || !parti(p.systemInstruction.parts)))
        errore('google-system-non-ammesso');
    if (Buffer.byteLength(JSON.stringify(p)) > LIMITI_GOOGLE.bytes) errore('google-richiesta-troppo-grande');
    // model serve al trasporto; soltanto body è il corpo nativo generateContent.
    return congela({ model: modello, body: p });
}

function usoDi(body) {
    const usagePresente = Object.hasOwn(body, 'usageMetadata');
    const usageOriginale = usagePresente ? body.usageMetadata : null;
    const u = usageOriginale, intero = n => Number.isSafeInteger(n) && n >= 0;
    const obbligatori = ['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount'];
    const opzionali = ['thoughtsTokenCount', 'cachedContentTokenCount'];
    // Convenzione comune Google: candidates e thoughts sono contatori separati; uscita serve a riconciliare il totale.
    // L'assenza del dettaglio resta assenza: non si inventa thoughtsTokenCount = 0.
    const uscita = oggetto(u) ? u.candidatesTokenCount + (u.thoughtsTokenCount ?? 0) : null;
    const valido = oggetto(u) && intero(uscita) && obbligatori.every(k => intero(u[k])) &&
        opzionali.every(k => !Object.hasOwn(u, k) || intero(u[k])) &&
        u.totalTokenCount === u.promptTokenCount + uscita &&
        (!Object.hasOwn(u, 'thoughtsTokenCount') || u.thoughtsTokenCount <= u.totalTokenCount - u.promptTokenCount) &&
        (!Object.hasOwn(u, 'cachedContentTokenCount') || u.cachedContentTokenCount <= u.promptTokenCount);
    return { usagePresente, usageOriginale, diagnosticaUso: valido ? [] : [usagePresente ? 'usage-incoerente' : 'usage-assente'],
        ...(valido ? { usageMetadata: copia(u) } : {}) };
}
function chiudi(r) { try { if (typeof r?.chiudi === 'function') Promise.resolve(r.chiudi()).catch(() => {}); } catch { /* pulizia */ } }
function attendi(azione, signal, timer) {
    return new Promise(resolve => {
        let finita = false, handle;
        const fine = r => {
            if (finita) return;
            finita = true; if (handle !== undefined) timer.annulla(handle);
            signal.removeEventListener('abort', abort); resolve(r);
        };
        const abort = () => fine({ stato: 'annullato' });
        if (signal.aborted) { abort(); return; }
        signal.addEventListener('abort', abort, { once: true });
        handle = timer.imposta(() => fine({ stato: 'timeout' }), LIMITI_GOOGLE.attesaMs);
        let p;
        try { p = azione(); } catch { fine({ stato: 'errore' }); return; }
        Promise.resolve(p).then(valore => {
            if (finita) chiudi(valore); else fine({ stato: 'ok', valore });
        }, () => fine({ stato: 'errore' }));
    });
}

export function creaAdapterGoogle(input = {}) {
    if (!esatto(input, ['modello', 'fase', 'trasporto', 'validaContenuto'], ['signal', 'timer'])) errore('google-configurazione-invalida');
    const { modello, fase, trasporto, validaContenuto, signal, timer = timerReale } = input;
    if (typeof modello !== 'string' || !modello.trim() || ![null, 'mappa', 'materiali', 'giudice'].includes(fase) ||
        typeof trasporto !== 'function' || typeof validaContenuto !== 'function' ||
        (signal !== undefined && !(signal instanceof AbortSignal)) ||
        !timer || typeof timer.imposta !== 'function' || typeof timer.annulla !== 'function') errore('google-configurazione-invalida');
    const records = [];
    async function spedisci(inputRichiesta) {
        if (signal?.aborted) errore('google-annullato-prima-invio');
        const requestNative = richiestaNativa(inputRichiesta, modello, fase);
        const record = { tentativo: records.length + 1, requestNative, status: null, raw: null, rawBase64: '',
            bytesOsservati: 0, rawCompleto: false, chiusura: null, risposta: null };
        records.push(record);
        const controller = new AbortController(), propaga = () => controller.abort();
        signal?.addEventListener('abort', propaga, { once: true });
        if (signal?.aborted) controller.abort();
        let ricevuta;
        try { ricevuta = await attendi(() => trasporto(requestNative, { signal: controller.signal }), controller.signal, timer); }
        finally { signal?.removeEventListener('abort', propaga); }
        const errori = [];
        record.chiusura = ricevuta.stato;
        if (ricevuta.stato !== 'ok') { controller.abort(); errori.push('google-trasporto-' + ricevuta.stato); }
        else {
            const http = ricevuta.valore;
            record.status = Number.isInteger(http?.status) ? http.status : null;
            const bytes = typeof http?.body === 'string' ? Buffer.from(http.body) :
                http?.body instanceof Uint8Array ? Buffer.from(http.body) : null;
            if (bytes === null) errori.push('google-body-non-testuale');
            else {
                record.bytesOsservati = bytes.length;
                const conservati = bytes.subarray(0, LIMITI_GOOGLE.bytes);
                record.rawBase64 = conservati.toString('base64');
                record.rawCompleto = bytes.length <= LIMITI_GOOGLE.bytes;
                if (!record.rawCompleto) errori.push('google-limite-byte');
                try { record.raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(conservati); }
                catch { errori.push('google-utf8-invalido'); }
            }
            chiudi(http);
        }
        if (record.status !== 200) errori.push('google-http-non-200');
        // Il parser comune conserva i duplicati come errori; non ripara il JSON.
        const json = validaRisposta(record.raw, { type: 'object' });
        const originale = json.conforme ? congela(json.valore) : null;
        if (!json.conforme) errori.push(...json.errori.map(e => 'google-' + e.codice));
        const candidati = originale?.candidates;
        let testoFinale = null, finishReason = null;
        if (!Array.isArray(candidati) || candidati.length !== 1) errori.push('google-candidati-ambigui');
        else {
            const c = candidati[0];
            finishReason = typeof c?.finishReason === 'string' ? c.finishReason : null;
            if (finishReason !== 'STOP') errori.push('google-fine-non-stop');
            const parts = c?.content?.parts;
            if (!Array.isArray(parts) || !parts.length || parts.some(p => !esatto(p, ['text'], ['thought', 'thoughtSignature']) ||
                typeof p.text !== 'string' || (Object.hasOwn(p, 'thought') && typeof p.thought !== 'boolean'))) errori.push('google-parti-non-ammesse');
            else { const finali = parts.filter(p => p.thought !== true); testoFinale = finali.length ? finali.map(p => p.text).join('') : null; }
            if (testoFinale === null) errori.push('google-testo-finale-assente');
            if (Object.hasOwn(c ?? {}, 'index') && c.index !== 0) errori.push('google-indice-candidato-ambiguo');
            if (Object.hasOwn(c ?? {}, 'safetyRatings')) {
                if (!Array.isArray(c.safetyRatings)) errori.push('google-safety-non-valido');
                else if (c.safetyRatings.some(x => x?.blocked === true)) errori.push('google-candidato-bloccato');
            }
        }
        if (originale?.error != null) errori.push('google-errore-provider');
        if (originale?.promptFeedback?.blockReason) errori.push('google-prompt-bloccato');
        const uso = usoDi(originale ?? {});
        let validazione = null;
        if (!errori.length) {
            try { validazione = congela(safeCopy(validaContenuto(testoFinale, originale))); }
            catch { errori.push('google-validatore-fallito'); }
        }
        record.risposta = congela({ candidates: [{ content: { parts: [{ text: testoFinale ?? '' }] }, finishReason }],
            ...(uso.usageMetadata ? { usageMetadata: uso.usageMetadata } : {}),
            _googleHTTP: { versioneAdapter: VERSIONE_GOOGLE, tentativo: record.tentativo, requestNative,
                status: record.status, raw: record.raw, rawBase64: record.rawBase64, rawCompleto: record.rawCompleto,
                originale, testoFinale, diagnosticaFine: {categoria: Object.hasOwn(FINE_GOOGLE, finishReason) ? FINE_GOOGLE[finishReason] : 'ignota', motivoRicevuto: finishReason},
                usagePresente: uso.usagePresente, usageOriginale: uso.usageOriginale,
                diagnosticaUso: uso.diagnosticaUso, errori, validazione } });
        return record.risposta;
    }
    function validaCompletamento(risposta) {
        const r = records[risposta?._googleHTTP?.tentativo - 1];
        const no = motivo => ({ stato: 'non_disponibile', motivo, copertura: null });
        if (!r?.risposta || !isDeepStrictEqual(r.risposta, risposta)) return no('google-risposta-non-archiviata');
        if (signal?.aborted) return no('google-contesto-annullato');
        if (r.risposta._googleHTTP.errori.length || !r.risposta._googleHTTP.validazione) return no('google-risposta-non-valida');
        return r.risposta._googleHTTP.validazione;
    }
    return Object.freeze({ spedisci, validaCompletamento, archivio: () => congela(copia(records)) });
}
