/*
 * spedisci-finto.mjs — la spedizione finta: nessuna rete, nessun costo.
 * -------------------------------------------------------------------
 * `spedisciFinto(rispondi)`: `rispondi(richiesta)` restituisce il TESTO della risposta (o un oggetto
 * già in forma Gemini). Registra una copia di ogni richiesta effettiva (`chiamate`), così un test
 * può asserire che cosa sarebbe partito. L'identità della strategia resta nella traccia del core.
 * `rispondi` può risolvere in ritardo. L'usage assente resta assente, senza stime implicite.
 * `spedisciDaStrategia(strategia, { usageMetadata })`: usage sintetico solo se esplicito.
 */
import { rispostaGemini } from './strategie-core.mjs';

export function spedisciFinto(rispondi) {
    const chiamate = [];
    const fn = async richiesta => {
        chiamate.push(JSON.parse(JSON.stringify(richiesta)));
        const r = typeof rispondi === 'function' ? await rispondi(richiesta) : rispondi;
        const testo = r && typeof r === 'object' && r.candidates ? null : String(r == null ? '' : r);
        return testo == null ? JSON.parse(JSON.stringify(r)) : rispostaGemini(testo);
    };
    fn.chiamate = chiamate;
    return fn;
}

/* Il modello finto perfetto della strategia: legge lo stesso stato che la strategia costruisce. */
export function spedisciDaStrategia(strategia, { usageMetadata } = {}) {
    return spedisciFinto(richiesta => {
        if (typeof strategia._finto !== 'function') return '';
        const d = richiesta.dati || {};
        const unita = (d.unita || []).map((u, i) => Object.assign({ n: i + 1 }, u));
        const testo = strategia._finto(strategia._stato({ unita, dati: d }));
        return usageMetadata === undefined ? testo : rispostaGemini(testo, { usageMetadata });
    });
}
