/* ═══════════════════════════════════════════════════════════════════════════
   La chiamata a Google (Argon) per la prova a errori messi apposta (packet
   0140, 01/11/26). Fa quello che fa `callGemini` in main.js: il payload del
   giudice (già senza i marcatori «_», come lo lascia fetchModelAPI) in POST a
   /v1beta/models/<modello>:generateContent, e la risposta così com'è. Tempo
   massimo 10 minuti, come l'axios di main.js.

   Unica differenza: main.js mette la chiave nell'indirizzo (`?key=`), qui va
   nell'intestazione `x-goog-api-key`, che Google tratta allo stesso modo. Così
   non può finire in un messaggio d'errore che riporta l'indirizzo.

   LA CHIAVE, con le regole dello strumento dei disaccordi dell'àncora: solo da
   GEMINI_API_KEY, mai stampata né scritta, mascherata in ogni testo che arriva
   dal server, redirect rifiutati. Nessun nuovo tentativo sugli errori del
   modello o del server: un lotto perso è una misura della copertura. Si
   riprova solo un 429.
   ═══════════════════════════════════════════════════════════════════════════ */
import { performance } from 'node:perf_hooks';

const UFFICIALE = 'https://generativelanguage.googleapis.com';
const BASE = process.env.GEMINI_BASE_URL_TEST || UFFICIALE;
const CHIAVE = String(process.env.GEMINI_API_KEY || '').trim();
const TEMPO_MS = 600000;                                   // main.js: «10 minutes timeout for complex maps»
const TENTATIVI_429 = 4;

export class ErroreGoogle extends Error {}
export const pulisci = s => (CHIAVE && CHIAVE.length >= 8) ? String(s).split(CHIAVE).join('«chiave nascosta»') : String(s);
const errore = m => new ErroreGoogle(pulisci(m));
const dormi = ms => new Promise(r => setTimeout(r, ms));

export function controllaAmbiente() {
    if (BASE !== UFFICIALE && !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) {
        throw errore('GEMINI_BASE_URL_TEST ammette solo http://127.0.0.1:<porta> (serve ai test). Toglila con: unset GEMINI_BASE_URL_TEST');
    }
    if (!CHIAVE) throw errore('Manca la chiave di Google: in questo terminale GEMINI_API_KEY è vuota. Impostala con il comando «read» del LEGGIMI, poi rilancia.');
}

/* Una risposta per richiesta: { risposta, stato, ms, http } oppure un errore.
   `risposta` è l'oggetto che main.js restituisce al renderer. */
export async function chat(corpo, contesto) {
    const indirizzo = BASE + '/v1beta/models/' + contesto.model + ':generateContent';
    for (let t = 1; ; t++) {
        const inizio = performance.now();
        let res, testo;
        try {
            res = await fetch(indirizzo, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TEMPO_MS), body: JSON.stringify(corpo),
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': CHIAVE } });
            if (res.status === 429 && t < TENTATIVI_429) {
                const dopo = Number(res.headers.get('retry-after'));
                await res.body?.cancel();
                await dormi(dopo > 0 ? dopo * 1000 : 61000);
                continue;
            }
            testo = await res.text();
        } catch (e) {
            throw errore('rete: ' + (e && e.message));
        }
        if (!res.ok) {
            const e = errore('Google Error (' + res.status + '): ' + pulisci(testo).slice(0, 400));
            e.http = res.status;
            throw e;
        }
        let risposta;
        try { risposta = JSON.parse(testo); } catch (_) { throw errore('Google: risposta non in JSON (' + testo.length + ' caratteri).'); }
        return { risposta, stato: { finishReason: risposta?.candidates?.[0]?.finishReason || null },
            ms: Math.round(performance.now() - inizio), http: res.status, tentativi429: t - 1 };
    }
}
