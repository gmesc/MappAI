// Lettore puro per il banco offline. I byte originali restano nel raccoglitore.
// Il JSON ricostruito non è un raw HTTP e non sostituisce la provenienza SSE.
import { validaRisposta } from './schema-json.mjs';

export const VERSIONE_LETTORE = 'infomaniak-sse-offline@2';
export const LIMITI_LETTORE = Object.freeze({ bytes: 4 * 1024 * 1024, eventi: 10000, errori: 256, osservazioniRefusal: 10000 });
const has = (x, key) => Object.hasOwn(x, key);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);

/** Richiede byte UTF-8, eventi delimitati e [DONE]; nessun recupero permissivo. */
export function analizzaSSE(rawBytes, { modello } = {}) {
    const errori = [], convenzioni = [], usageOsservati = [];
    const add = codice => {
        if (errori.length < LIMITI_LETTORE.errori && !errori.includes(codice)) errori.push(codice);
    };
    const note = codice => { if (!convenzioni.includes(codice)) convenzioni.push(codice); };
    const involucro = { choices: [] };
    const message = {}, choice = { message };
    let testoFinale = '', fine = null, modelloRicevuto = null, done = false, eventi = 0;
    let contentVisto = false, sceltaVista = false, usageVisto = false;
    let roleVisto = false, idVisto = false;
    const refusalOsservazioni = [], refusalAnomalie = [];
    let refusalInvalido = false, refusalRifiuto = false;
    const anomaliaRefusal = codice => {
        refusalInvalido = true;
        if (!refusalAnomalie.includes(codice)) refusalAnomalie.push(codice);
        add(codice);
    };
    const risultato = () => ({ involucro, errori, convenzioni, done, eventi, testoFinale, fine, modelloRicevuto, usageOsservati,
        refusal: { stato: refusalInvalido ? 'invalido' : refusalRifiuto ? 'rifiuto-osservato'
            : refusalOsservazioni.length ? 'null-osservato' : 'non-osservato',
        osservazioni: refusalOsservazioni, anomalie: refusalAnomalie } });
    if (!(rawBytes instanceof Uint8Array)) { anomaliaRefusal('sse-byte-non-validi'); return risultato(); }
    if (rawBytes.byteLength > LIMITI_LETTORE.bytes) { anomaliaRefusal('sse-limite-byte'); return risultato(); }
    if (typeof modello !== 'string' || !modello) { add('sse-modello-atteso-non-valido'); return risultato(); }
    let testo;
    try { testo = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes); }
    catch { anomaliaRefusal('sse-utf8-invalido'); return risultato(); }
    if (rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf) note('sse-bom-utf8-iniziale');

    // Inventario dei campi realmente ricevuti, anche in posizioni illecite o
    // dopo DONE. Non si rilegge content come JSON: rimane testo del modello.
    // La politica che ammette o meno un campo assente appartiene all'Adapter.
    function osservaRefusal(value, pointer = '') {
        if (!value || typeof value !== 'object') return;
        for (const [key, dato] of Object.entries(value)) {
            const percorso = pointer + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
            if (key === 'refusal') {
                if (refusalOsservazioni.length >= LIMITI_LETTORE.osservazioniRefusal)
                    anomaliaRefusal('sse-limite-osservazioni-refusal');
                else refusalOsservazioni.push({ evento: eventi, percorso, valore: dato });
                if (percorso !== '/choices/0/delta/refusal') anomaliaRefusal('sse-refusal-posizione-non-prevista');
                if (done) anomaliaRefusal('sse-refusal-dopo-done');
                if (typeof dato === 'string') { refusalRifiuto = true; add('sse-rifiuto'); }
                else if (dato !== null) {
                    add('sse-rifiuto');
                    anomaliaRefusal('sse-refusal-tipo-invalido');
                }
            }
            osservaRefusal(dato, percorso);
        }
    }

    function applica(chunk) {
        if (has(chunk, 'error') && chunk.error !== null) add('sse-errore-provider');
        if (has(chunk, 'object') && chunk.object !== 'chat.completion.chunk') add('sse-object-non-chunk');
        if (has(chunk, 'model')) {
            if (typeof chunk.model !== 'string' || !chunk.model || chunk.model !== modello) add('sse-modello-diverso-o-invalido');
            if (modelloRicevuto !== null && chunk.model !== modelloRicevuto) add('sse-modello-mutato');
            if (modelloRicevuto === null && typeof chunk.model === 'string') {
                modelloRicevuto = chunk.model; involucro.model = chunk.model;
            }
        }
        if (has(chunk, 'id')) {
            if (typeof chunk.id !== 'string' || !chunk.id) add('sse-id-invalido');
            if (idVisto && chunk.id !== involucro.id) add('sse-id-mutato');
            if (!idVisto) { involucro.id = chunk.id; idVisto = true; }
        }
        if (!Array.isArray(chunk.choices)) add('sse-scelte-non-valide');
        else if (chunk.choices.length > 1) add('sse-scelte-multiple');
        else if (chunk.choices.length === 0) {
            if (fine === null || !has(chunk, 'usage') || chunk.usage === null) add('sse-scelte-vuote-non-terminali');
        } else {
            const c = chunk.choices[0];
            if (!object(c)) add('sse-scelta-non-oggetto');
            else {
                sceltaVista = true;
                if (!involucro.choices.length) involucro.choices.push(choice);
                if (c.index !== 0) add('sse-indice-non-zero');
                else choice.index = 0;
                const d = c.delta;
                if (!object(d)) add('sse-delta-non-oggetto');
                else {
                    if (has(d, 'role')) {
                        if (d.role !== 'assistant') add('sse-ruolo-non-assistant');
                        if (roleVisto && d.role !== message.role) add('sse-ruolo-mutato');
                        if (!roleVisto) { message.role = d.role; roleVisto = true; }
                    }
                    if (has(d, 'content') && d.content !== null) {
                        if (typeof d.content !== 'string') add('sse-contenuto-non-stringa');
                        else {
                            if (fine !== null) add('sse-contenuto-dopo-fine');
                            contentVisto = true; testoFinale += d.content; message.content = testoFinale;
                        }
                    }
                    if (has(d, 'refusal')) {
                        if (d.refusal !== null) {
                            // Una successiva null non deve cancellare un rifiuto.
                            if (!has(message, 'refusal') || message.refusal === null) message.refusal = d.refusal;
                        } else if (!has(message, 'refusal')) message.refusal = null;
                    }
                    if (has(d, 'tool_calls')) {
                        if (!Array.isArray(d.tool_calls)) {
                            add('sse-tool-calls-invalidi');
                            if (!has(message, 'tool_calls')) message.tool_calls = d.tool_calls;
                        } else {
                            if (d.tool_calls.length) add('sse-tool-calls-presenti');
                            if (!has(message, 'tool_calls')) message.tool_calls = [];
                            if (Array.isArray(message.tool_calls)) message.tool_calls.push(...d.tool_calls);
                        }
                    }
                    if (has(d, 'function_call')) {
                        if (d.function_call !== null) add('sse-function-call-presente');
                        if (!has(message, 'function_call') || message.function_call === null) message.function_call = d.function_call;
                    }
                    // Ragionamento e altri campi non confluiscono mai nel content.
                    // Il raw conserva ogni frammento. Dati multimodali non sono ammessi.
                    if (has(d, 'audio') && d.audio !== null) add('sse-audio-non-ammesso');
                }
                if (has(c, 'message')) add('sse-message-al-posto-di-delta');
                if (has(c, 'finish_reason') && c.finish_reason !== null) {
                    if (typeof c.finish_reason !== 'string' || !c.finish_reason) add('sse-fine-invalida');
                    else {
                        if (fine !== null) add(fine === c.finish_reason ? 'sse-fine-duplicata' : 'sse-fine-conflittuale');
                        if (fine === null) { fine = c.finish_reason; choice.finish_reason = fine; }
                    }
                }
            }
        }
        if (has(chunk, 'usage') && chunk.usage !== null) {
            if (fine === null) add('sse-usage-prima-della-fine');
            if (usageVisto) add('sse-usage-duplicato');
            // Non sommare o sostituire contatori. I duplicati restano nel raw.
            if (!usageVisto) { involucro.usage = chunk.usage; usageVisto = true; }
        }
    }

    let data = [], nomeEvento = null, eventoAperto = false, arrestato = false;
    function chiudiEvento() {
        if (!eventoAperto) return;
        if (++eventi > LIMITI_LETTORE.eventi) { anomaliaRefusal('sse-limite-eventi'); arrestato = true; return; }
        if (nomeEvento !== null && nomeEvento !== '' && nomeEvento !== 'message')
            add(nomeEvento === 'error' ? 'sse-evento-errore' : 'sse-evento-sconosciuto');
        if (data.length) {
            const valore = data.join('\n');
            if (done) add('sse-dati-dopo-done');
            if (valore === '[DONE]') {
                if (!done) {
                    done = true;
                    if (fine === null) add('sse-done-senza-fine');
                }
            } else {
                const parsed = validaRisposta(valore, { type: 'object' });
                if (!parsed.conforme) anomaliaRefusal('sse-evento-json-invalido');
                else {
                    osservaRefusal(parsed.valore);
                    if (has(parsed.valore, 'usage')) usageOsservati.push({ evento: eventi, valore: parsed.valore.usage });
                    if (!done) applica(parsed.valore);
                }
            }
        } else if (nomeEvento !== null) add('sse-evento-senza-dati');
        data = []; nomeEvento = null; eventoAperto = false;
    }
    const righe = testo.split(/\r\n|\r|\n/);
    // L'ultimo elemento è la coda non terminata, anche quando vuota: non è una
    // riga vuota ricevuta. Solo la penultima chiude un evento con \n\n.
    for (let i = 0; i < righe.length - 1 && !arrestato; i++) {
        const riga = righe[i];
        if (riga === '') { chiudiEvento(); continue; }
        if (riga.startsWith(':')) continue;
        const pos = riga.indexOf(':');
        const campo = pos < 0 ? riga : riga.slice(0, pos);
        let valore = pos < 0 ? '' : riga.slice(pos + 1);
        if (valore.startsWith(' ')) valore = valore.slice(1);
        if (campo === 'data') { data.push(valore); eventoAperto = true; }
        else if (campo === 'event') {
            if (nomeEvento !== null) add('sse-tipo-evento-duplicato');
            nomeEvento = valore; eventoAperto = true;
        } else if (campo === 'id' || campo === 'retry') note('sse-campi-di-trasporto-ignorati');
        else add('sse-campo-sconosciuto');
    }
    if (!arrestato && (eventoAperto || righe.at(-1) !== '')) anomaliaRefusal('sse-evento-non-terminato');
    if (!done) add('sse-done-assente');
    if (modelloRicevuto === null) add('sse-modello-assente');
    if (!sceltaVista) add('sse-scelta-assente');
    if (!roleVisto) add('sse-ruolo-assente');
    if (!contentVisto) add('sse-contenuto-assente');
    if (fine === null) add('sse-fine-assente');
    // Un uso terminale osservato può sopravvivere a una chiusura interrotta,
    // ma non a eventi ambigui, metadati mutati o contatori duplicati.
    const usoCompatibile = new Set(['sse-done-assente', 'sse-evento-non-terminato',
        'sse-rifiuto', 'sse-refusal-tipo-invalido', 'sse-tool-calls-invalidi',
        'sse-tool-calls-presenti', 'sse-function-call-presente', 'sse-audio-non-ammesso',
        'sse-contenuto-assente']);
    if (has(involucro, 'usage') && errori.some(codice => !usoCompatibile.has(codice))) {
        delete involucro.usage; note('sse-usage-non-attribuibile');
    }
    return risultato();
}
