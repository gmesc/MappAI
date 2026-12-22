// Adapter offline @3: rifiuto distinto da integrità; contenuto e profili precedenti invariati.
// Trasporto esplicito; nessun endpoint, credenziale, normalizzazione del raw o retry.
import { Buffer } from 'node:buffer';
import { isDeepStrictEqual } from 'node:util';
import { creaContratto } from './contratto-giudice.mjs';
import { richiestaNativa, leggiUso, safeCopy } from './richiesta-uso-infomaniak.mjs';
import { analizzaSSE } from './lettore-sse.mjs';
import { validaMetadati, verificaProfilo, VERSIONE_METADATI, PROFILO_RIGOROSO } from './metadati-infomaniak.mjs';
export const VERSIONE_ADAPTER = 'infomaniak-giudice-json-stream-offline@3';
export const LIMITI_STREAM = Object.freeze({ bytes: 4 * 1024 * 1024, pezzi: 100000 });
export const TEMPI_STREAM = Object.freeze({ primoDato: 180000, fraDati: 90000 });
const FINE_INFOMANIAK = Object.freeze({stop: 'regolare', length: 'limite', content_filter: 'filtro',
    tool_calls: 'strumento', function_call: 'strumento'});
const timerReale = { imposta: (f, ms) => setTimeout(f, ms), annulla: h => clearTimeout(h) };
const copia = x => JSON.parse(JSON.stringify(x));
const congela = x => {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) {
        Object.values(x).forEach(congela); Object.freeze(x);
    }
    return x;
};
const errore = code => { const e = new Error(code); e.code = code; e.inviata = false; throw e; };

// Ogni attesa ha una guardia; una promessa che ignora abort non blocca il banco.
// Le risoluzioni tardive vengono ignorate, salvo la chiusura della risorsa.
function attendi(azione, signal, timer, ms, tardiva = () => {}) {
    return new Promise(resolve => {
        let finita = false, handle;
        const chiudi = valore => {
            if (finita) return;
            finita = true;
            if (handle !== undefined) timer.annulla(handle);
            signal.removeEventListener('abort', abort);
            resolve(valore);
        };
        const abort = () => chiudi({ stato: 'annullato' });
        if (signal.aborted) { abort(); return; }
        signal.addEventListener('abort', abort, { once: true });
        handle = timer.imposta(() => chiudi({ stato: 'timeout' }), ms);
        let promessa;
        try { promessa = azione(); }
        catch { chiudi({ stato: 'errore' }); return; }
        Promise.resolve(promessa).then(valore => {
            if (finita) { try { tardiva(valore); } catch { /* solo pulizia */ } }
            else chiudi({ stato: 'ok', valore });
        }, () => chiudi({ stato: 'errore' }));
    });
}

function chiudiIteratore(iterator) {
    try {
        // Non attendere: anche return() può restare sospeso o fallire.
        if (typeof iterator?.return === 'function') Promise.resolve(iterator.return()).catch(() => {});
    } catch { /* la pulizia non modifica l'esito già conservato */ }
}
function chiudiRisposta(response) {
    try { chiudiIteratore(response?.body?.[Symbol.asyncIterator]?.()); } catch { /* solo pulizia */ }
}

// Il rifiuto è una risposta del modello, non una perdita di byte. La diagnosi resta archiviata.
export function streamIntegro(stream) {
    return stream?.rawCompleto === true && stream.done === true && stream.chiusura === 'eof' &&
        Array.isArray(stream.errori) && stream.errori.every(codice => codice === 'sse-rifiuto' ||
            (codice === 'sse-contenuto-assente' && stream.refusal?.stato === 'rifiuto-osservato'));
}

/** Il trasporto è codice fidato; ogni istanza mantiene un archivio privato. */
export function creaAdapterInfomaniakStream(input = {}) {
    const ammessi = ['contesto', 'trasporto', 'profilo', 'signal', 'timer'];
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !ammessi.includes(k)))
        errore('stream-configurazione-non-valida');
    const { contesto, trasporto, profilo = PROFILO_RIGOROSO, signal, timer = timerReale } = input;
    verificaProfilo(profilo);
    if (typeof trasporto !== 'function') errore('stream-trasporto-obbligatorio');
    if (signal !== undefined && !(signal instanceof AbortSignal)) errore('stream-signal-non-valido');
    if (!timer || typeof timer.imposta !== 'function' || typeof timer.annulla !== 'function') errore('stream-timer-non-valido');
    const contratto = creaContratto(contesto), snapshot = congela(safeCopy(contesto));
    const modello = snapshot.modello, attese = snapshot.items.length;
    const records = [], letture = new Map();
    function decodifica(record) {
        const lettura = letture.get(record.tentativo), body = lettura.involucro;
        const message = body.choices?.[0]?.message ?? {};
        const finale = typeof message.content === 'string' ? message.content : null;
        const finish = lettura.fine;
        const convenzioni = [...record.stream.convenzioni];
        let toolCalls = null;
        if (!Object.hasOwn(message, 'tool_calls')) {
            toolCalls = []; convenzioni.push('tool_calls-assente-come-array-vuoto');
        } else if (Array.isArray(message.tool_calls) && message.tool_calls.length === 0) toolCalls = [];
        const metadati = { versione: VERSIONE_METADATI, provider: 'infomaniak', modello: lettura.modelloRicevuto,
            trasporto: 'sse', finishReason: finish, truncated: finish === 'stop' ? false : finish === 'length' ? true : null,
            refusal: lettura.refusal, toolCalls };
        const criteriMetadati = validaMetadati(metadati, { modello, profilo });
        const diagnosticaContenuto = contratto.validaContenuto(finale);
        const errori = [...new Set([...record.stream.errori, ...criteriMetadati.errori.map(e => e.codice)])];
        const validazione = errori.length ? null : congela({ ...diagnosticaContenuto,
            ambito: 'contenuto-e-metadati', profilo, versioneMetadati: VERSIONE_METADATI });
        const uso = leggiUso(body);
        if (record.stream.convenzioni.includes('sse-usage-non-attribuibile')) uso.diagnosticaUso.push('usage-stream-non-attribuibile');
        const risposta = { candidates: [{ content: { parts: [{ text: finale ?? '' }] },
            finishReason: finish === 'stop' ? 'STOP' : finish === 'length' ? 'MAX_TOKENS' : finish }],
            _giudiceJSON: { versioneAdapter: VERSIONE_ADAPTER, versioneValidatore: contratto.versioneValidatore,
                profilo, tentativo: record.tentativo, requestNative: record.requestNative, status: record.status,
                raw: record.raw, rawRicostruito: record.rawRicostruito, testoFinale: finale, metadati,
                diagnosticaFine: {categoria: lettura.refusal.stato === 'rifiuto-osservato' ? 'rifiuto' : Object.hasOwn(FINE_INFOMANIAK, finish) ? FINE_INFOMANIAK[finish] : 'ignota', motivoRicevuto: finish},
                usageOriginale: uso.usageOriginale, usagePresente: uso.usagePresente, diagnosticaUso: uso.diagnosticaUso,
                convenzioni, errori, criteriMetadati, diagnosticaContenuto, validazione },
            _streamInfomaniak: record.stream };
        if (uso.usageMetadata) risposta.usageMetadata = uso.usageMetadata;
        return congela(risposta);
    }
    async function spedisci(richiesta) {
        if (signal?.aborted) errore('stream-annullato-prima-invio');
        const native = richiestaNativa(richiesta, modello, contratto);
        const requestNative = congela({ ...copia(native), stream: true, stream_options: { include_usage: true } });
        const record = { tentativo: records.length + 1, profilo, requestNative, status: null, raw: null,
            rawRicostruito: null, erroreTrasporto: null, stream: null, risposta: null };
        records.push(record);
        const controller = new AbortController();
        const propaga = () => controller.abort();
        signal?.addEventListener('abort', propaga, { once: true });
        if (signal?.aborted) controller.abort();
        const chunks = [], pezziRaw = [];
        let bytesConservati = 0, bytesOsservati = 0, pezziOsservati = 0, chiusura = 'eof', iterator;
        const erroriTrasporto = [];
        const ferma = (stato, codice) => { chiusura = stato; erroriTrasporto.push(codice); };
        try {
            const apertura = await attendi(() => trasporto(requestNative, { signal: controller.signal }),
                controller.signal, timer, TEMPI_STREAM.primoDato, chiudiRisposta);
            if (apertura.stato !== 'ok') ferma(apertura.stato, 'stream-apertura-' + apertura.stato);
            else {
                const response = apertura.valore;
                record.status = Number.isInteger(response?.status) ? response.status : null;
                try { iterator = response?.body?.[Symbol.asyncIterator]?.(); } catch { /* controllato sotto */ }
                if (!iterator || typeof iterator.next !== 'function') ferma('errore', 'stream-body-non-iterabile');
                else {
                    while (true) {
                        const lettura = await attendi(() => iterator.next(), controller.signal, timer,
                            pezziOsservati ? TEMPI_STREAM.fraDati : TEMPI_STREAM.primoDato);
                        if (lettura.stato !== 'ok') { ferma(lettura.stato, 'stream-lettura-' + lettura.stato); break; }
                        const passo = lettura.valore;
                        if (!passo || typeof passo.done !== 'boolean') { ferma('errore', 'stream-passo-invalido'); break; }
                        if (passo.done) break;
                        if (!(passo.value instanceof Uint8Array)) { ferma('errore', 'stream-chunk-non-byte'); break; }
                        const chunk = passo.value;
                        pezziOsservati++;
                        bytesOsservati += chunk.byteLength;
                        const spazio = Math.max(0, LIMITI_STREAM.bytes - bytesConservati);
                        // Snapshot immediato: un trasporto può riusare il proprio buffer.
                        const conservato = Buffer.from(chunk.subarray(0, spazio));
                        if (pezziOsservati <= LIMITI_STREAM.pezzi) {
                            chunks.push(conservato); pezziRaw.push(conservato.toString('base64'));
                            bytesConservati += conservato.length;
                        }
                        if (bytesOsservati > LIMITI_STREAM.bytes || pezziOsservati > LIMITI_STREAM.pezzi) {
                            ferma('limite', 'stream-limite-raccolta'); break;
                        }
                    }
                }
            }
        } catch {
            ferma('errore', 'stream-trasporto-invalido');
        } finally {
            signal?.removeEventListener('abort', propaga);
            if (chiusura !== 'eof') { controller.abort(); chiudiIteratore(iterator); }
        }
        const rawBytes = Buffer.concat(chunks, bytesConservati);
        let rawTesto = null;
        try { rawTesto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(rawBytes); } catch { /* raw byte conservato */ }
        const lettura = analizzaSSE(rawBytes, { modello: native.model });
        const errori = [...erroriTrasporto, ...lettura.errori];
        if (record.status !== 200) errori.unshift('stream-http-non-200');
        record.raw = rawTesto;
        record.rawRicostruito = JSON.stringify(lettura.involucro);
        record.erroreTrasporto = erroriTrasporto.length ? erroriTrasporto[0] : null;
        record.stream = congela({ versione: VERSIONE_ADAPTER, rawBase64: rawBytes.toString('base64'), pezziRaw,
            rawTesto, bytesConservati, bytesOsservati, pezziOsservati, rawCompleto: chiusura === 'eof',
            chiusura, done: lettura.done, eventi: lettura.eventi, errori, convenzioni: lettura.convenzioni,
            usageOsservati: lettura.usageOsservati, refusal: lettura.refusal,
            origine: 'byte-del-trasporto-iniettato', ricostruito: true });
        letture.set(record.tentativo, congela(lettura));
        record.risposta = decodifica(record);
        return record.risposta;
    }
    function validaCompletamento(risposta) {
        const nonDisponibile = motivo => ({ stato: 'non_disponibile', motivo, copertura: { richiesti: attese, ottenuti: 0 } });
        const id = risposta?._giudiceJSON?.tentativo;
        const record = Number.isSafeInteger(id) && id > 0 ? records[id - 1] : null;
        if (!record?.risposta) return nonDisponibile('stream-risposta-non-archiviata');
        if (signal?.aborted) return nonDisponibile('stream-contesto-annullato');
        if (!isDeepStrictEqual(risposta, record.risposta) || !isDeepStrictEqual(risposta, decodifica(record)))
            return nonDisponibile('stream-risposta-manomessa');
        const v = record.risposta._giudiceJSON.validazione;
        if (!v) return nonDisponibile(streamIntegro(record.stream) ? 'metadati-non-ammessi' : 'stream-non-integro');
        return { stato: v.completamento.stato, motivo: v.completamento.motivo,
            copertura: { richiesti: v.copertura.attese.length, ottenuti: v.copertura.complete.length } };
    }
    return Object.freeze({ contratto, profilo, spedisci, validaCompletamento, archivio: () => congela(copia(records)) });
}
