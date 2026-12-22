/*
 * spedisci-gemini.mjs — la spedizione VERA verso Google (Gemini), per gli strumenti.
 * -------------------------------------------------------------------------------
 * Come `generateGemini` del main: `generateContent`, payload in forma Gemini con le chiavi `_`
 * tolte (l'API le rifiuta, app.js:1001-1010). La chiave va nell'intestazione `x-goog-api-key`,
 * mai nell'URL. Solo da GEMINI_API_KEY nel terminale del giro (non esportata da qui); mascherata in
 * ogni testo. Prezzo: listino Google dello 0140 (2 / 10 USD per milione fino al 30/11/2026, poi 4 / 20),
 * in CHF col cambio di `GEMINI_USD_CHF` (0,9 se manca). GEMINI_BASE_URL_TEST (127.0.0.1) per i test.
 */
const UFFICIALE = 'https://generativelanguage.googleapis.com';
const BASE = process.env.GEMINI_BASE_URL_TEST || UFFICIALE;
const CHIAVE = String(process.env.GEMINI_API_KEY || '').trim();
const USD_CHF = Number(process.env.GEMINI_USD_CHF) || 0.9;
const TIMEOUT_MS = 180000;
export const PREZZI_USD = Object.freeze({ 'gemini-4-argon': [2, 10] });   // USD per milione, fino al 30/11/2026
export const haChiave = () => !!CHIAVE;

export const pulisci = s => (CHIAVE && CHIAVE.length >= 6) ? String(s == null ? '' : s).split(CHIAVE).join('«omesso»') : String(s == null ? '' : s);
export class ErroreSpedizione extends Error {}
const errore = m => new ErroreSpedizione(pulisci(m));

export function controllaAmbiente() {
    if (BASE !== UFFICIALE && !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw errore('GEMINI_BASE_URL_TEST ammette solo http://127.0.0.1:<porta>.');
    if (!CHIAVE) throw errore('Manca la chiave: GEMINI_API_KEY è vuota in questo terminale (vedi LEGGIMI).');
}
export function costoChf(model, inTok, outTok, quando) {
    const p = PREZZI_USD[String(model || '').toLowerCase()];
    if (!p) return null;
    const doppio = (quando || new Date()) >= new Date('2026-12-01T00:00:00Z') ? 2 : 1;
    return ((Number(inTok) || 0) * p[0] + (Number(outTok) || 0) * p[1]) * doppio / 1e6 * USD_CHF;
}
/* Le chiavi `_` non partono. La manopola `formato`: assente = come oggi (lo schema resta); 'righe' o
   'testo' tolgono schema e mime; 'json' lascia tutto. */
export function senzaChiaviInterne(payload, opz) {
    const p = JSON.parse(JSON.stringify(payload));
    const gc = p.generationConfig || {};
    for (const k of Object.keys(gc)) if (k[0] === '_') delete gc[k];
    const formato = opz && opz.formato;
    if (formato && formato !== 'json') { delete gc.responseSchema; delete gc.responseMimeType; }
    p.generationConfig = gc;
    return p;
}

export function creaSpedisciGemini({ registro, fetchFn } = {}) {
    const doFetch = fetchFn || fetch;
    return async function spedisci(richiesta) {
        controllaAmbiente();
        if (richiesta.provider !== 'google') throw errore('spedizione Google con fornitore ' + richiesta.provider);
        const opz = richiesta.opzioniPonte || {};
        const payload = senzaChiaviInterne(richiesta.payload, opz);
        if (opz.pensiero === false) payload.generationConfig.thinkingConfig = { thinkingBudget: 0 };
        const t0 = Date.now();
        let res, testo;
        try {
            res = await doFetch(BASE + '/v1beta/models/' + encodeURIComponent(richiesta.model) + ':generateContent', {
                method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
                headers: { 'x-goog-api-key': CHIAVE, 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
            });
            testo = pulisci(await res.text());
        } catch (e) { throw errore('rete: ' + (e && e.name === 'TimeoutError' ? 'nessuna risposta in ' + TIMEOUT_MS / 1000 + ' s' : (e && e.message))); }
        if (!res.ok) throw errore('Google ' + res.status + ': ' + testo.slice(0, 300));
        let risp;
        try { risp = JSON.parse(testo); } catch (_) { throw errore('risposta non JSON: ' + testo.slice(0, 200)); }
        const u = risp.usageMetadata || {};
        const riga = { ts: new Date().toISOString(), provider: 'google', model: risp.modelVersion || richiesta.model, requestedModel: richiesta.model,
            strategia: richiesta.strategia || null, inTok: u.promptTokenCount ?? null, outTok: u.candidatesTokenCount ?? null,
            thoughts: u.thoughtsTokenCount || 0, stop: (risp.candidates && risp.candidates[0] && risp.candidates[0].finishReason) || null,
            tetto: payload.generationConfig.maxOutputTokens || null, chf: costoChf(richiesta.model, u.promptTokenCount, u.candidatesTokenCount), ms: Date.now() - t0, manopole: opz };
        if (registro && typeof registro.scrivi === 'function') registro.scrivi(riga);
        risp._registro = riga;
        return risp;
    };
}
