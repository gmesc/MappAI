/*
 * spedisci-infomaniak.mjs — la spedizione VERA verso Infomaniak, per gli strumenti (ADR 0030 §h).
 * ----------------------------------------------------------------------------------------------
 * Fa ciò che `spedisci` della porta farà nell'app: traduce col PONTE VERO (`public/js/infomaniak_bridge.js`,
 * caricato in una vm come fanno i banchi di tools/smoke), applica le manopole della richiesta
 * (`penalita`, `immagini`, `formato`; `pensiero` non esiste sul ponte: errore, non silenzio), spedisce,
 * ritraduce in forma Gemini e scrive la riga del registro locale col nome della strategia e il costo
 * dal catalogo. Pausa di 1,1 s fra le chiamate verso il server vero (60 al minuto) e 4 tentativi sul
 * 429 / 5xx con attesa crescente (come il ponte dello 0140). SENZA stream: una risposta molto lunga
 * può cadere nel Gateway Timeout che `main.js:491` aggira con lo stream — limite dichiarato nel LEGGIMI.
 *
 * LA CHIAVE si legge SOLO da INFOMANIAK_API_KEY (e il Product ID, numerico, da INFOMANIAK_PRODUCT_ID), nel
 * terminale del giro: non si stampa, non si scrive, non si esporta da questo modulo, è mascherata in ogni
 * testo del server. INFOMANIAK_BASE_URL_TEST (solo http://127.0.0.1:<porta>) serve ai test con un server finto.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const QUI = path.dirname(fileURLToPath(import.meta.url));
const JS = path.join(QUI, '..', '..', 'public', 'js');
const Catalogo = require(path.join(JS, 'mappai-catalogo-core.js'));

const UFFICIALE = 'https://api.infomaniak.com';
const BASE = process.env.INFOMANIAK_BASE_URL_TEST || UFFICIALE;
const CHIAVE = String(process.env.INFOMANIAK_API_KEY || '').trim();
const PRODUCT_ID = String(process.env.INFOMANIAK_PRODUCT_ID || '').trim();
const TIMEOUT_MS = 180000;
const PAUSA_MS = BASE === UFFICIALE ? 1100 : 0;
const TENTATIVI = 4;
export const haChiave = () => !!CHIAVE;

export const pulisci = s => (CHIAVE && CHIAVE.length >= 6) ? String(s == null ? '' : s).split(CHIAVE).join('«omesso»') : String(s == null ? '' : s);
export class ErroreSpedizione extends Error {}
const errore = m => new ErroreSpedizione(pulisci(m));
const dormi = ms => new Promise(r => setTimeout(r, ms));

export function controllaAmbiente() {
    if (BASE !== UFFICIALE && !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw errore('INFOMANIAK_BASE_URL_TEST ammette solo http://127.0.0.1:<porta>. Toglila con: unset INFOMANIAK_BASE_URL_TEST');
    if (!CHIAVE) throw errore('Manca il token: INFOMANIAK_API_KEY è vuota in questo terminale (vedi LEGGIMI).');
    if (!/^\d+$/.test(PRODUCT_ID)) throw errore('INFOMANIAK_PRODUCT_ID deve essere un numero (è il Product ID del servizio AI).');
}

/* Il ponte vero, in una vm: è uno script sul `window`, non un UMD. */
export function ponteVero() {
    const w = { console, showToast: null };
    w.window = w;
    vm.createContext(w);
    vm.runInContext(fs.readFileSync(path.join(JS, 'infomaniak_bridge.js'), 'utf8'), w, { filename: 'infomaniak_bridge.js' });
    return w.InfomaniakBridge;
}

/* Costo in CHF dal catalogo (CHF per milione di token; null se il modello non ha prezzo). */
export function costoChf(model, inTok, outTok) {
    const p = Catalogo.kb(model);
    if (!p.priceKnown || p.inputCost == null) return null;
    return (Number(inTok) || 0) * p.inputCost / 1e6 + (Number(outTok) || 0) * p.outputCost / 1e6;
}

/* Le manopole → le opzioni del ponte e la pulizia del payload. */
export function preparaPerPonte(richiesta) {
    const opz = richiesta.opzioniPonte || {};
    if (opz.pensiero !== undefined) throw errore('manopola «pensiero» non applicabile su Infomaniak: il ponte decide per modello (infomaniak_bridge.js:112-114)');
    const payload = JSON.parse(JSON.stringify(richiesta.payload));
    const gc = payload.generationConfig || {};
    if (opz.formato === 'righe' || opz.formato === 'testo') { delete gc.responseMimeType; delete gc.responseSchema; }
    if (opz.formato === 'json') gc.responseMimeType = 'application/json';
    payload.generationConfig = gc;
    const opzioni = {};
    if (opz.penalita === false) opzioni.penalita = false;
    if (opz.immagini === true) opzioni.immagini = true;
    return { payload, opzioni };
}

let ultimaChiamata = 0;

export function creaSpedisciInfomaniak({ registro, ponte, fetchFn } = {}) {
    const B = ponte || ponteVero();
    const doFetch = fetchFn || fetch;
    return async function spedisci(richiesta) {
        controllaAmbiente();
        if (richiesta.provider !== 'infomaniak') throw errore('spedizione Infomaniak con fornitore ' + richiesta.provider);
        const { payload, opzioni } = preparaPerPonte(richiesta);
        const corpo = B.translatePayload(payload, richiesta.model, opzioni);
        const t0 = Date.now();
        let res, testo, tentativi429 = 0;
        for (let t = 1; t <= TENTATIVI; t++) {
            const attesa = ultimaChiamata + PAUSA_MS - Date.now();
            if (attesa > 0) await dormi(attesa);
            ultimaChiamata = Date.now();
            try {
                res = await doFetch(BASE + '/2/ai/' + PRODUCT_ID + '/openai/v1/chat/completions', {
                    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
                    headers: { Authorization: 'Bearer ' + CHIAVE, 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify(corpo)
                });
                testo = pulisci(await res.text());
            } catch (e) { throw errore('rete: ' + (e && e.name === 'TimeoutError' ? 'nessuna risposta in ' + TIMEOUT_MS / 1000 + ' s' : (e && e.message))); }
            if (res.ok) break;
            if ((res.status === 429 || res.status >= 500) && t < TENTATIVI) {
                tentativi429 += res.status === 429 ? 1 : 0;
                const dopo = Number(res.headers && typeof res.headers.get === 'function' && res.headers.get('retry-after')) || 0;
                await dormi(Math.max(dopo * 1000, 2000 * t));
                continue;
            }
            throw errore('Infomaniak ' + res.status + ': ' + testo.slice(0, 300));
        }
        let grezza;
        try { grezza = JSON.parse(testo); } catch (_) { throw errore('risposta non JSON: ' + testo.slice(0, 200)); }
        const risp = B.translateResponse(grezza);
        if (risp.error) throw errore(risp.error);
        const inTok = grezza.usage && grezza.usage.prompt_tokens, outTok = grezza.usage && grezza.usage.completion_tokens;
        const riga = { ts: new Date().toISOString(), provider: 'infomaniak', model: (grezza.model || richiesta.model), requestedModel: richiesta.model,
            strategia: richiesta.strategia || null, inTok: inTok ?? null, outTok: outTok ?? null, stop: risp.candidates[0].finishReason || null,
            tetto: payload.generationConfig.maxOutputTokens || null, chf: costoChf(richiesta.model, inTok, outTok), ms: Date.now() - t0, tentativi429,
            manopole: richiesta.opzioniPonte || {}, temperatura: corpo.temperature, penalita: [corpo.frequency_penalty, corpo.presence_penalty] };
        if (registro && typeof registro.scrivi === 'function') registro.scrivi(riga);
        risp._registro = riga;
        return risp;
    };
}

/* Un registro locale a righe JSON (una per spedizione), come il Registro consumi dell'app. */
export function registroSuFile(file) {
    return {
        file,
        scrivi(riga) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, JSON.stringify(riga) + '\n'); },
        leggi() { if (!fs.existsSync(file)) return []; return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); }
    };
}
