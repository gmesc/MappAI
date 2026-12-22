// Politica locale esplicita; non modifica ciò che il provider ha dichiarato.
import { MODELLI } from './contratto-giudice.mjs';
export const VERSIONE_METADATI = 'metadati-giudice-stream@2';
export const PROFILO_RIGOROSO = 'refusal-null-osservato@1';
export const PROFILO_STREAMING = 'infomaniak-sse-refusal-non-osservato@1';
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (x, keys) => object(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const freeze = x => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };
export function verificaProfilo(profilo) {
    if (![PROFILO_RIGOROSO, PROFILO_STREAMING].includes(profilo)) throw new TypeError('profilo-streaming-sconosciuto');
    return profilo;
}
export function validaMetadati(meta, { modello, profilo = PROFILO_RIGOROSO } = {}) {
    verificaProfilo(profilo);
    const errori = [], add = codice => errori.push({ path: '/metadati', codice });
    if (!exact(meta, ['versione', 'provider', 'modello', 'trasporto', 'finishReason', 'truncated', 'refusal', 'toolCalls']))
        add('metadati-mancanti-o-estranei');
    else {
        if (meta.versione !== VERSIONE_METADATI) add('versione-metadati-ignota');
        if (meta.provider !== 'infomaniak' || !MODELLI.includes(modello) || meta.modello !== modello) add('identita-discordante');
        if (meta.trasporto !== 'sse') add('profilo-non-applicabile-al-trasporto');
        if (meta.truncated !== false) add(meta.truncated === true ? 'risposta-troncata' : 'troncamento-non-dichiarato');
        if (meta.finishReason !== 'stop') add('fine-non-regolare');
        if (!Array.isArray(meta.toolCalls) || meta.toolCalls.length) add('tool-call-o-stato-invalido');
        const r = meta.refusal;
        if (!exact(r, ['stato', 'osservazioni', 'anomalie']) || !Array.isArray(r.osservazioni) || !Array.isArray(r.anomalie) ||
            r.anomalie.some(a => typeof a !== 'string') || r.osservazioni.some(o =>
                !exact(o, ['evento', 'percorso', 'valore']) || !Number.isSafeInteger(o.evento) || o.evento < 1 || typeof o.percorso !== 'string'))
            add('refusal-osservazioni-invalide');
        else {
            const invalido = r.anomalie.length > 0 || r.osservazioni.some(o =>
                o.percorso !== '/choices/0/delta/refusal' || (o.valore !== null && typeof o.valore !== 'string'));
            const stato = invalido ? 'invalido' : r.osservazioni.some(o => typeof o.valore === 'string') ? 'rifiuto-osservato'
                : r.osservazioni.length ? 'null-osservato' : 'non-osservato';
            if (r.stato !== stato) add('refusal-stato-incoerente');
            if (stato === 'invalido' || stato === 'rifiuto-osservato') add('refusal-' + stato);
            if (stato === 'non-osservato' && profilo === PROFILO_RIGOROSO) add('refusal-non-osservato-profilo-rigoroso');
        }
    }
    return freeze({ versione: VERSIONE_METADATI, profilo, conforme: errori.length === 0, errori });
}
