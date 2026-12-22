/* ═══════════════════════════════════════════════════════════════════════════
   La chiamata al modello di Infomaniak per la prova a errori messi apposta
   (packet 0140, 01/11/26). Fa quello che fa `callInfomaniakChat` in main.js:
   la richiesta tradotta dal ponte, con `stream: true`, letta con il lettore
   dell'app (`mappai-sse-core.js`) e con la sua guardia del silenzio.

   LA CHIAVE segue le regole dello strumento dei disaccordi dell'àncora, da cui
   si importano: solo da INFOMANIAK_API_KEY, mai stampata né scritta, mascherata
   alla fonte in ogni testo che arriva dal server, redirect rifiutati.
   INFOMANIAK_PRODUCT_ID è facoltativo (lo si chiede a GET /1/ai).
   Nessun nuovo tentativo sugli errori del modello o del server: un lotto perso
   è una misura della copertura. Si riprova solo un 429 (il ritmo è nostro).
   ═══════════════════════════════════════════════════════════════════════════ */
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { controllaAmbiente, productId, pulisci, dormi, ErroreInfomaniak } from '../disaccordi-ancora/infomaniak.mjs';

const SseCore = createRequire(import.meta.url)('../../public/js/mappai-sse-core.js');
const UFFICIALE = 'https://api.infomaniak.com';
const BASE = process.env.INFOMANIAK_BASE_URL_TEST || UFFICIALE;
const LISTINO = BASE === UFFICIALE ? 'https://www.infomaniak.com/en/hosting/ai-services/prices' : BASE + '/prezzi';
const PAUSA_MS = BASE === UFFICIALE ? 1100 : 0;          // 60 richieste al minuto
const TENTATIVI_429 = 4;

export { controllaAmbiente, productId, pulisci, ErroreInfomaniak };
const errore = m => new ErroreInfomaniak(pulisci(m));

let _ultima = 0;
/* Una risposta per richiesta: { risposta, stato, ms, http } oppure un errore.
   `risposta` è l'oggetto che main.js restituisce al renderer. */
export async function chat(corpo) {
    const pid = await productId();
    const richiesta = { ...corpo, stream: true };          // main.js: «Forza stream per bypassare il Gateway Timeout»
    for (let t = 1; ; t++) {
        const attesa = _ultima + PAUSA_MS - Date.now();
        if (attesa > 0) await dormi(attesa);
        _ultima = Date.now();
        const annulla = new AbortController();
        let scaduta = null;
        const guardia = SseCore.creaGuardia(Object.assign(SseCore.tempiGuardia(process.env.MAPPAI_INFOMANIAK_GUARDIA_MS), {
            alloScadere: info => { scaduta = info; try { annulla.abort(); } catch (_) { } }
        }));
        const inizio = performance.now();
        guardia.avvia();
        let res;
        try {
            res = await fetch(BASE + '/2/ai/' + pid + '/openai/v1/chat/completions', {
                method: 'POST', redirect: 'error', signal: annulla.signal, body: JSON.stringify(richiesta),
                headers: { Authorization: 'Bearer ' + process.env.INFOMANIAK_API_KEY.trim(), 'Content-Type': 'application/json' }
            });
        } catch (e) {
            guardia.ferma();
            throw errore(scaduta ? SseCore.messaggioGuardia(scaduta.secondi) : 'rete: ' + (e && e.message));
        }
        if (res.status === 429 && t < TENTATIVI_429) {
            guardia.ferma();
            const dopo = Number(res.headers.get('retry-after'));
            await dormi(dopo > 0 ? dopo * 1000 : 61000);
            continue;
        }
        if (!res.ok) {
            guardia.ferma();
            const testo = pulisci(await res.text().catch(() => ''));
            const e = errore('Infomaniak Error (' + res.status + '): ' + testo.slice(0, 400));
            e.http = res.status;
            throw e;
        }
        const lettore = SseCore.creaLettoreSSE();
        try {
            for await (const pezzo of res.body) { guardia.tocca(); lettore.aggiungi(pezzo); }
        } catch (e) {
            guardia.ferma();
            throw errore(scaduta ? SseCore.messaggioGuardia(scaduta.secondi) : 'stream: ' + (e && e.message));
        }
        guardia.ferma();
        lettore.chiudi();
        const stato = lettore.stato();
        return { risposta: lettore.risposta(richiesta.model), stato: { finishReason: stato.finishReason, righeScartate: stato.righeScartate },
            ms: Math.round(performance.now() - inizio), http: res.status, tentativi429: t - 1 };
    }
}

/* Il listino pubblico, letto dal vivo (nessuna chiave): CHF per milione di token,
   IVA esclusa. La pagina è costruita dal server, i prezzi stanno nel testo. */
export async function listino(modelli) {
    const res = await fetch(LISTINO, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw errore('Listino non leggibile (HTTP ' + res.status + ').');
    const testo = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const prezzi = {};
    for (const m of modelli) {
        const i = testo.indexOf(m + ' Input token:');
        const r = i < 0 ? null : /^Input token: CHF ([\d.]+) \/ 1M tokens Output token: CHF ([\d.]+) \/ 1M tokens/
            .exec(testo.slice(i + m.length + 1, i + m.length + 200));
        if (!r) throw errore('Nel listino non trovo il prezzo di ' + m + ': fermati e controlla la pagina ' + LISTINO);
        prezzi[m] = { ingresso: Number(r[1]), uscita: Number(r[2]) };
    }
    return { fonte: LISTINO, letto: new Date().toISOString(), prezzi };
}
