#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   IL GIUDICE G2 DELL'APP, fatto girare in Node (packet 0140, 01/11/26).

   Si misura il giudice com'è: `mappai-material-review.js` e il ponte
   `infomaniak_bridge.js` si caricano dai file veri, in un `vm` con un finto
   window, come fanno i test. Le poche funzioni che vivono dentro file vietati
   o dentro una chiusura (il contesto del percorso, il tetto di uscita, la vista
   della quarantena) si PRENDONO dal testo del file vero a ogni avvio: nessuna
   copia che possa invecchiare. Se il prelievo non riesce, ci si ferma.

   La catena è quella dell'app:
     modulo del giudice → giro (fase «giudice» del profilo salvato nel progetto)
     → [percorso: criteri G2 aggiunti, tetto dei 60.000 caratteri] → fetchModelAPI
     (copia profonda; Infomaniak: ponte, `stream: true`, risposta tradotta dal
     ponte; Google: tolti i marcatori «_», la risposta com'è).

   I BRACCI (Giacomo, 01/11: «Sì, tutte»): quattro modelli nella fase «giudice»
   del profilo, tre su Infomaniak e Argon su Google; poi gli stessi tre di
   Infomaniak con la temperatura del giudice rispettata (0,1 invece dello 0,3
   del ponte). I modelli girano in parallelo, ognuno un giro alla volta.

   Uso (dalla radice del repo, con le due chiavi nel terminale, VPN spenta):
     node tools/errori-seminati/giudice.mjs --giri
   Prima stampa la stima in franchi dal listino letto dal vivo e aspetta «sì».
   Il tetto è 24 CHF (Giacomo, 01/11: 20; 02/11: «Sì, a 24 CHF», perché la
   temperatura finisca): parte se la stima con ogni risposta al tetto di uscita
   ci sta; durante, un giro parte solo se il triplo del suo caso peggiore ci sta
   ancora, e altrimenti lo strumento si ferma («tieni 20, si ferma»).
   Riprende da dove si era fermato: un giro già salvato non si rifà.
   ═══════════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { lookup } from 'node:dns/promises';
import vm from 'node:vm';

const QUI = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(QUI, '..', '..');
export const DATI = process.env.ERRORI_SEMINATI_DIR || join(REPO, 'local-ai-data', 'errori-seminati');
const require = createRequire(import.meta.url);
const js = nome => join(REPO, 'public/js', nome);
const leggi = file => readFileSync(join(REPO, file), 'utf8');
const copia = x => JSON.parse(JSON.stringify(x));

/* Una funzione dal testo del file vero: dalla riga che comincia con `inizio`
   (unica nel file) alla prima riga, con la stessa rientranza, che la chiude.
   Funziona sul codice scritto come quello del repo; altrimenti lancia. */
export function prendi(file, inizio) {
    const righe = leggi(file).split('\n');
    const dove = righe.map((r, i) => r.trimStart().startsWith(inizio) ? i : -1).filter(i => i >= 0);
    if (dove.length !== 1) throw new Error('Non trovo una sola «' + inizio + '» in ' + file + ' (' + dove.length + '): fermati.');
    const rientro = righe[dove[0]].match(/^\s*/)[0];
    const fine = righe.findIndex((r, i) => i > dove[0] && (r === rientro + '}' || r === rientro + '};'));
    if (fine < 0) throw new Error('Non trovo la fine di «' + inizio + '» in ' + file + ': fermati.');
    return righe.slice(dove[0], fine + 1).join('\n');
}

/* Il dizionario italiano dell'app: `t` restituisce la sua voce, se c'è, come window.t. */
function dizionario() {
    const c = vm.createContext({});
    vm.runInContext(leggi('public/traduzioni/it_translations.js'), c);
    const it = vm.runInContext('it_translations', c);
    return (k, f) => (it[k] !== undefined && it[k] !== null && it[k] !== '') ? it[k] : (f !== undefined ? f : k);
}

let _app = null;
export function carica() {
    if (_app) return _app;
    const t = dizionario();
    const Grounding = require(js('mappai-grounding-core.js'));
    const Judge = require(js('mappai-judge-core.js'));
    const salvage = require(js('mappai-json-salvage.js')).salvage;
    const Modelli = require(js('mappai-modelli-core.js'));
    const Pure = require(js('mappai-percorso-lettura.js'));
    const AffCore = require(js('mappai-affermazioni-core.js'));

    // app.js: il tetto di uscita e la lettura del troncamento (contesto esplicito: niente DOM)
    const a = vm.createContext({ document: { getElementById: () => null }, localStorage: { getItem: () => null }, appState: {} });
    a.window = a;
    vm.runInContext(prendi('public/js/app.js', 'window.getMaxOutputTokens = function') + '\n' +
        prendi('public/js/app.js', 'function _detectTruncation(') + '\nwindow._detectTruncation = _detectTruncation;', a);

    // il ponte e il modulo del giudice, dai file veri
    const g = vm.createContext({ console: { log() {}, warn() {}, error: console.error }, MappAIGroundingCore: Grounding,
        MappAIJudgeCore: Judge, salvageTruncatedJSON: salvage, getMaxOutputTokens: a.getMaxOutputTokens,
        // nell'app esiste sempre e il modulo lo pretende; con il giro la chiamata passa da `giro.chat`
        fetchModelAPI: async () => { throw new Error('fetchModelAPI diretta: non previsto, la chiamata passa dal giro.'); } });
    g.window = g;
    vm.runInContext(leggi('public/js/infomaniak_bridge.js'), g);
    vm.runInContext(leggi('public/js/mappai-material-review.js'), g);

    // il percorso: contesto del giudice, criteri G2, tetto della richiesta
    const p = vm.createContext({ window: { InfomaniakBridge: g.InfomaniakBridge }, t, Pure, clone: copia,
        INPUT_CHARS: Number(/const INPUT_CHARS = (\d+)/.exec(leggi('public/js/mappai-percorso-lettura.js'))[1]) });
    vm.runInContext([['ensure', 'function ensure('], ['materialReference', 'function materialReference('],
        ['fitsRequest', 'function fitsRequest('], ['preparedPayload', 'function preparedPayload(']]
        .map(([, inizio]) => prendi('public/js/mappai-percorso-lettura.js', inizio)).join('\n') +
        '\nthis.__ = { materialReference, fitsRequest, preparedPayload };', p);

    // la Differenziazione sotto quarantena: la vista dei materiali (mappai-affermazioni.js)
    const q = vm.createContext({ window: { t }, t, clone: copia, core: () => AffCore, quarantenaAccesa: () => true, state: null });
    vm.runInContext(prendi('public/js/mappai-affermazioni.js', 'function perMateriali(') + '\nthis.perMateriali = perMateriali;', q);

    _app = { MR: g.MappAIMaterialReview, Bridge: g.InfomaniakBridge, Grounding, Modelli, Pure, AffCore,
        getMaxOutputTokens: a.getMaxOutputTokens, rilevaTaglio: a._detectTruncation, percorso: p.__,
        perMateriali: (manifest, db) => { q.state = () => ({ db }); return q.perMateriali(manifest); } };
    return _app;
}

/* Il contesto del giudice come lo costruisce l'app.
   caso.flusso 'percorso' → materialReference(bozza); 'differenziazione' →
   buildInput della vista dei materiali con le pagine intere. */
export function riferimento(caso) {
    const A = carica();
    if (caso.flusso === 'percorso') return A.percorso.materialReference({ manifest: caso.manifest }, caso.bozza);
    const review = caso.manifest.review;
    const Q = A.perMateriali(caso.manifest, review.baseSnapshot);
    if (!Q) throw new Error('La vista della quarantena non si applica a questo progetto: fermati (il packet la presuppone).');
    return A.Grounding.buildInput(Q.db, Q.db.nodes, review.sources, Q.review, { includeOriginalPages: true });
}

/* Il primo valore JSON dopo un marcatore del prompt (le stringhe contano: una
   parentesi dentro un testo non chiude niente). Null se il marcatore manca. */
export function jsonDopo(testo, marca) {
    const i = testo.indexOf(marca);
    if (i < 0) return null;
    const inizio = i + marca.length;
    let prof = 0, dentro = false, salta = false;
    for (let k = inizio; k < testo.length; k++) {
        const c = testo[k];
        if (dentro) { if (salta) salta = false; else if (c === '\\') salta = true; else if (c === '"') dentro = false; continue; }
        if (c === '"') dentro = true;
        else if (c === '[' || c === '{') prof++;
        else if ((c === ']' || c === '}') && --prof === 0) return JSON.parse(testo.slice(inizio, k + 1));
    }
    return null;
}
// Un lotto di controllo porta gli item; una chiamata di recupero delle proposte no (null).
const itemDelLotto = payload => jsonDopo(payload.contents[0].parts[0].text, 'ITEM DA CONTROLLARE (dati)\n');

/* I bracci della prova: quattro modelli, poi la temperatura sui tre di Infomaniak.
   Il Qwen è il 397B: il 122B dello studio non è più nel catalogo dell'1/11. */
export const BRACCI = [
    { nome: 'gemma', provider: 'infomaniak', modello: 'google/gemma-4-31B-it', fase: 1 },
    { nome: 'mistral', provider: 'infomaniak', modello: 'mistralai/Mistral-Small-4-119B-2603', fase: 1 },
    { nome: 'qwen', provider: 'infomaniak', modello: 'Qwen/Qwen3.5-397B-A17B-FP8', fase: 1 },
    { nome: 'argon', provider: 'google', modello: 'gemini-4-argon', fase: 1 },
    { nome: 'gemma-t01', provider: 'infomaniak', modello: 'google/gemma-4-31B-it', temperatura: true, fase: 2 },
    { nome: 'mistral-t01', provider: 'infomaniak', modello: 'mistralai/Mistral-Small-4-119B-2603', temperatura: true, fase: 2 },
    { nome: 'qwen-t01', provider: 'infomaniak', modello: 'Qwen/Qwen3.5-397B-A17B-FP8', temperatura: true, fase: 2 }
];

/* Il profilo salvato nel progetto; con un braccio, il suo modello nella fase «giudice», con il suo fornitore. */
export function profiloDel(caso, braccio) {
    const p = carica().Modelli.profilo(caso.manifest.config.modelli);
    return braccio ? { ...p, provider: braccio.provider, modelli: { ...p.modelli, giudice: braccio.modello } } : p;
}

/* Un controllo intero, come «Controlla» nell'app. `chat(corpo, contesto)` manda
   il corpo (OpenAI per Infomaniak, Gemini per Google) e restituisce
   { risposta, stato, ms, http } (infomaniak-chat.mjs, gemini-chat.mjs, o un
   finto). `lotti: 6` fa rifiutare i lotti più grandi con `fitsRequest`.
   `braccio` cambia il modello del giudice (vedi BRACCI). `vedi(payload,
   contesto)` riceve il payload come lo riceve fetchModelAPI (per i test). */
export async function controlla(caso, items, { chat, lotti = null, vedi = null, braccio = null } = {}) {
    const A = carica(), material = riferimento(caso);
    const profilo = profiloDel(caso, braccio);
    const fase = phase => A.Modelli.fase(profilo, phase);
    const percorso = caso.flusso === 'percorso';
    const chiamate = [];
    async function fetchModelAPI(payload, context) {           // app.js, ramo esplicito
        payload = structuredClone(payload);
        if (vedi) vedi(structuredClone(payload), context);
        // il braccio a 0,1: il ponte rispetta la temperatura del payload solo con `_respectTemp` (infomaniak_bridge.js:88)
        if (braccio && braccio.temperatura) payload.generationConfig = { ...payload.generationConfig, _respectTemp: true };
        const google = context.provider === 'google', lotto = itemDelLotto(payload);
        let corpo;
        if (google) {
            // app.js:921-946 ritocca il pensiero per gemini-2.5 e gemini-3*: per quei modelli lo strumento non è pronto
            if (/gemini-2\.5|gemini-3/i.test(context.model)) throw new Error('Modello Google con il pensiero ritoccato dall’app: non previsto, fermati.');
            const gc = {};                                     // app.js:1001-1010: via i marcatori «_» prima di Google
            for (const k of Object.keys(payload.generationConfig || {})) if (k[0] !== '_') gc[k] = payload.generationConfig[k];
            corpo = { ...payload, generationConfig: gc };
        } else corpo = A.Bridge.translatePayload(payload, context.model);
        const voce = { fase: context.phase, tipo: lotto ? 'controllo' : 'recupero', ids: lotto ? lotto.map(i => i.id) : null,
            provider: context.provider, modello: context.model, tetto: payload.generationConfig.maxOutputTokens,
            richiesta: google ? corpo : { ...corpo, stream: true } };
        chiamate.push(voce);
        let fatto;
        try { fatto = await chat(corpo, context); }
        catch (e) { voce.errore = String(e && e.message); throw new Error('Errore Electron IPC API: ' + voce.errore); }
        Object.assign(voce, { risposta: fatto.risposta, stato: fatto.stato, ms: fatto.ms, http: fatto.http });
        let response;
        if (google) response = structuredClone(fatto.risposta);
        else {
            const raw = fatto.risposta, usage = {};
            response = A.Bridge.translateResponse(raw);
            for (const [r, n] of [['prompt_tokens', 'promptTokenCount'], ['completion_tokens', 'candidatesTokenCount'], ['total_tokens', 'totalTokenCount']]) {
                const c = raw && raw.usage && raw.usage[r];
                if (typeof c === 'number' && Number.isFinite(c) && c >= 0) usage[n] = c;
            }
            if (Object.keys(usage).length) response.usageMetadata = usage; else delete response.usageMetadata;
        }
        if (response && response.usageMetadata) {             // app.js:1016-1022, per tutti e due i fornitori
            const usage = { ...response.usageMetadata };
            for (const n of ['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount', 'thoughtsTokenCount'])
                if (typeof usage[n] !== 'number' || !Number.isFinite(usage[n]) || usage[n] < 0) delete usage[n];
            if (Object.keys(usage).length) response.usageMetadata = usage; else delete response.usageMetadata;
        }
        const { finishReason, truncated } = A.rilevaTaglio(response);
        response._mappaiTruncated = truncated;
        response._mappaiFinishReason = finishReason;
        return response;
    }
    const giro = {
        fase,
        async chat(phase, payload) {
            if (percorso) {
                payload = A.percorso.preparedPayload(phase, payload);
                if (!A.percorso.fitsRequest(payload, fase(phase)))
                    throw new Error('La richiesta supera il limite operativo di 60.000 caratteri.');
            }
            return fetchModelAPI(payload, fase(phase));
        }
    };
    const entra = payload => (!percorso || A.percorso.fitsRequest(A.percorso.preparedPayload('giudice', payload), fase('giudice'))) &&
        (!lotti || (itemDelLotto(payload) || []).length <= lotti);
    const opts = { review: caso.manifest.review, material, giro, aiContext: fase('giudice') };
    if (percorso || lotti) opts.fitsRequest = entra;
    const report = await A.MR.check(copia(items), opts);
    return { report, chiamate };
}

/* ── I GIRI DEL LOTTO 1 ─────────────────────────────────────────────────── */
const GIRI = 3;
export const TETTO_CHF = 24;                                   // Giacomo, 01/11: «20 CHF»; 02/11, a metà prova: «Sì, a 24 CHF»
// Un lotto perso l'app lo rifà a pezzi sempre più piccoli (6, 3, 2, 1): chiamate che la stima non vede. Nella prima fase
// (2/11) un giro è costato fino a 2,95 volte il suo caso peggiore; la cassa ne prenota il triplo.
export const RECUPERO = 3;
export const nomeGiro = (progetto, versione, n, lotti) => progetto + '-v' + versione + '-g' + n + (lotti ? '-l' + lotti : '');
const fileGiro = (braccio, nome) => join(DATI, 'giri', braccio.nome, nome + '.json');
const perso = rep => (rep.batches || []).some(b => b.status !== 'completed') || rep.checkStatus !== 'completed';

export function versioni() {
    const dir = join(DATI, 'versioni');
    if (!existsSync(dir)) throw new Error('Mancano le versioni: prima `node tools/errori-seminati/semina.mjs`.');
    return readdirSync(dir).filter(f => /^(volpe|svizzera)-v\d\.json$/.test(f)).sort()
        .map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}
export const caso = progetto => JSON.parse(readFileSync(join(DATI, 'casi', progetto + '.json'), 'utf8'));

/* Argon non sta nel listino di Infomaniak. Il prezzo è quello scritto nell'app
   (mappai-ui-modals.js:998, ADR 0024), in USD per milione di token: 2 in
   ingresso e 10 in uscita, 4 e 20 dal 1/12/2026. Il dollaro si conta come un
   franco, per stare larghi; i token di pensiero si pagano come uscita. */
export const prezzoArgon = (oggi = new Date()) =>
    oggi >= new Date('2026-12-01T00:00:00Z') ? { ingresso: 4, uscita: 20 } : { ingresso: 2, uscita: 10 };
async function leggiPrezzi(Info) {
    const info = [...new Set(BRACCI.filter(b => b.provider === 'infomaniak').map(b => b.modello))];
    const l = await Info.listino(info), google = {};
    BRACCI.filter(b => b.provider === 'google').forEach(b => { google[b.modello] = prezzoArgon(); });
    return { fonte: l.fonte, letto: l.letto, prezzi: { ...l.prezzi, ...google }, google: 'mappai-ui-modals.js:998, USD contati come CHF' };
}

/* Quanto è costata una chiamata, dai token che il fornitore dichiara; se non li
   dichiara, il caso peggiore: ingresso a 3 caratteri per token, uscita al tetto. */
export function costoChiamata(c, prezzi) {
    const p = prezzi[c.modello], r = c.risposta || {}, m = r.usageMetadata;
    const u = c.provider === 'google'
        ? m && { ingresso: m.promptTokenCount, uscita: (m.candidatesTokenCount || 0) + (m.thoughtsTokenCount || 0) }
        : r.usage && { ingresso: r.usage.prompt_tokens, uscita: r.usage.completion_tokens };
    const noto = !!u && Number.isFinite(u.ingresso) && Number.isFinite(u.uscita);
    const ingresso = noto ? u.ingresso : JSON.stringify(c.richiesta).length / 3, uscita = noto ? u.uscita : c.tetto;
    return { chf: (ingresso * p.ingresso + uscita * p.uscita) / 1e6, ingresso, uscita, noto };
}

/* La cassa del tetto: prima di un giro si prenota il suo caso peggiore, alla
   fine si paga il costo vero. Un giro parte solo se ci sta ancora. */
export function cassa(tetto, speso = 0) {
    let prenotato = 0;
    return {
        prenota(previsto) { if (speso + prenotato + previsto > tetto) return false; prenotato += previsto; return true; },
        paga(previsto, vero) { prenotato -= previsto; speso += vero; },
        get speso() { return speso; }
    };
}

/* La stima: le richieste vere (contate a secco, con un finto che dice «tutto a
   posto»), ~3 caratteri per token in ingresso, e il caso peggiore in uscita:
   ogni risposta al tetto, e ogni giro con lotti più grandi di 6 rifatto da 6.
   Non conta le chiamate di recupero delle proposte, che nascono solo dalle
   segnalazioni: le copre la distanza fra il caso peggiore e quello tipico. */
export async function stima(prezzi, bracci = BRACCI) {
    const righe = [];
    for (const b of bracci) for (const v of versioni()) {
        const c = caso(v.progetto), finto = cortese();
        const una = await controlla(c, v.items, { chat: finto, braccio: b });
        const sei = una.chiamate.some(x => x.ids && x.ids.length > 6) ? await controlla(c, v.items, { chat: finto, braccio: b, lotti: 6 }) : { chiamate: [] };
        const conta = ch => ({ n: ch.length, chf: ch.reduce((s, x) => s + costoChiamata({ ...x, risposta: null }, prezzi).chf, 0) });
        righe.push({ braccio: b.nome, progetto: v.progetto, versione: v.versione, dodici: conta(una.chiamate), sei: conta(sei.chiamate) });
    }
    const somma = f => righe.reduce((s, r) => s + f(r), 0);
    return { righe, chiamate: somma(r => GIRI * r.dodici.n), chiamateSei: somma(r => GIRI * r.sei.n),
        base: somma(r => GIRI * r.dodici.chf), peggiore: somma(r => GIRI * (r.dodici.chf + r.sei.chf)) };
}

/* Un finto che approva tutto: per contare le richieste senza rete. Risponde
   nel formato del fornitore del contesto (Infomaniak se manca). */
export function cortese() {
    return async (corpo, contesto) => {
        const google = !!contesto && contesto.provider === 'google';
        const testo = google ? [...((corpo.systemInstruction && corpo.systemInstruction.parts) || []), ...corpo.contents.flatMap(c => c.parts)]
            .map(p => p.text || '').join('\n') : corpo.messages.map(m => m.content).join('\n');
        const lotto = jsonDopo(testo, 'ITEM DA CONTROLLARE (dati)\n');
        const claims = jsonDopo(testo, 'AFFERMAZIONI DA VERIFICARE (dati)\n');
        const fonti = jsonDopo(testo, 'PASSAGGI ORIGINALI (dati)\n');
        const content = JSON.stringify({ checkedIds: lotto.map(i => i.id), issues: [],
            mcOptions: lotto.filter(i => i.kind === 'mc').map(i => ({ id: i.id, indices: i.options.map((_, n) => n) })),
            checkedClaims: claims.map(c => ({ id: c.id, status: 'supported', sourceIds: [fonti[0].id] })) });
        if (google) return { risposta: { candidates: [{ content: { role: 'model', parts: [{ text: content }] }, finishReason: 'STOP' }],
            usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 }, modelVersion: contesto.model },
            stato: { finishReason: 'STOP' }, ms: 0, http: 200 };
        return { risposta: { model: corpo.model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }, stato: { finishReason: 'stop', righeScartate: 0 }, ms: 0, http: 200 };
    };
}

/* I giri già salvati, braccio per braccio (per riprendere e per la cassa). */
export function giriSalvati() {
    const dir = join(DATI, 'giri');
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))
        .flatMap(d => readdirSync(join(dir, d.name)).filter(f => f.endsWith('.json')).sort()
            .map(f => JSON.parse(readFileSync(join(dir, d.name, f), 'utf8'))));
}

async function giri() {
    const Info = await import('./infomaniak-chat.mjs'), Gem = await import('./gemini-chat.mjs');
    Info.controllaAmbiente();
    if (BRACCI.some(b => b.provider === 'google')) Gem.controllaAmbiente();
    // Prima del «sì», non dentro i giri: con la VPN accesa api.infomaniak.com diventa un 198.18.x.x, e un token che vede più
    // prodotti non sa quale usare. Dentro i giri ogni chiamata fallirebbe e i giri, salvati vuoti, non si rifarebbero.
    if (!process.env.INFOMANIAK_BASE_URL_TEST && (await lookup('api.infomaniak.com')).address.startsWith('198.18.')) {
        console.error('✗ La VPN è accesa: api.infomaniak.com risponde da un 198.18.x.x. Spegnila e rilancia.');
        process.exit(1);
    }
    await Info.productId();
    const listino = await leggiPrezzi(Info);
    const s = await stima(listino.prezzi);
    const fr = x => 'CHF ' + x.toFixed(2);
    console.log('\nPrezzi (CHF per 1M token, ingresso / uscita; Infomaniak dal listino letto dal vivo il ' + listino.letto.slice(0, 10) + ', Argon da ' + listino.google + '):');
    Object.entries(listino.prezzi).forEach(([m, p]) => console.log('  ' + m + ' ' + p.ingresso + ' / ' + p.uscita));
    console.log('Bracci:');
    for (const b of BRACCI) {
        const r = s.righe.filter(x => x.braccio === b.nome);
        console.log('  ' + b.nome.padEnd(12) + r.reduce((t, x) => t + GIRI * x.dodici.n, 0) + ' chiamate, ' + fr(r.reduce((t, x) => t + GIRI * x.dodici.chf, 0)) +
            ' al tetto, ' + fr(r.reduce((t, x) => t + GIRI * (x.dodici.chf + x.sei.chf), 0)) + ' con i rifacimenti da 6');
    }
    console.log('Lotto 1: ' + s.chiamate + ' chiamate in ' + GIRI + ' giri per braccio. Stima: ' + fr(s.base) + ' con ogni risposta al tetto; ' +
        fr(s.peggiore) + ' se ogni giro si rifà da 6 (altre ' + s.chiamateSei + ' chiamate al massimo). Tetto: ' + fr(TETTO_CHF) + '.');
    // Giacomo, 01/11: «tieni il tetto a 20 CHF»; 02/11: «Sì, a 24 CHF». I rifacimenti da 6 non entrano nella partenza: li ferma la cassa.
    if (s.base > TETTO_CHF) { console.error('✗ La stima supera il tetto di ' + TETTO_CHF + ' CHF: fermati e dillo a Giacomo.'); process.exit(1); }
    if (s.peggiore > TETTO_CHF) console.log('Con tutti i rifacimenti da 6 si passerebbe il tetto: se serve, lo strumento si ferma prima.');
    const salvati = giriSalvati();
    const speso = salvati.reduce((t, g) => t + g.chiamate.reduce((u, c) => u + costoChiamata(c, g.listino.prezzi).chf, 0), 0);
    if (salvati.length) console.log('Già fatti: ' + salvati.length + ' giri, ' + fr(speso) + '.');
    const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
    const ok = (await rl.question('Scrivi sì e premi Invio per partire: ')).trim().toLowerCase();
    rl.close();
    if (!['sì', 'si'].includes(ok)) { console.log('Niente chiamate.'); return; }

    const chat = (corpo, contesto) => contesto.provider === 'google' ? Gem.chat(corpo, contesto) : Info.chat(corpo);
    const tutte = versioni(), soldi = cassa(TETTO_CHF, speso);
    let fermo = false;
    const previsto = (b, v, lotti) => { const r = s.righe.find(x => x.braccio === b.nome && x.progetto === v.progetto && x.versione === v.versione);
        return RECUPERO * (lotti ? r.sei.chf : r.dodici.chf); };
    async function corsia(b) {                                  // un braccio: un giro alla volta
        mkdirSync(join(DATI, 'giri', b.nome), { recursive: true });
        for (let n = 1; n <= GIRI; n++) for (const v of tutte) for (const lotti of [null, 6]) {
            const nome = nomeGiro(v.progetto, v.versione, n, lotti), file = fileGiro(b, nome);
            // da 6 solo se il giro aveva lotti più grandi e uno si è perso (troncato, fuori schema, errore)
            if (lotti) {
                const primo = JSON.parse(readFileSync(fileGiro(b, nomeGiro(v.progetto, v.versione, n)), 'utf8'));
                if (!perso(primo.report) || !primo.chiamate.some(c => c.ids && c.ids.length > lotti)) break;
            }
            if (existsSync(file)) continue;
            if (fermo) return;
            const p = previsto(b, v, lotti);
            if (!soldi.prenota(p)) {
                fermo = true;
                console.log(b.nome + ': mi fermo prima di ' + nome + ', il tetto di ' + fr(TETTO_CHF) + ' non basterebbe (speso ' + fr(soldi.speso) + ').');
                return;
            }
            const inizio = Date.now();
            let vero = p;
            try {
                const { report, chiamate } = await controlla(caso(v.progetto), v.items, { chat, lotti, braccio: b });
                vero = chiamate.reduce((t, c) => t + costoChiamata(c, listino.prezzi).chf, 0);
                writeFileSync(file, JSON.stringify({ giro: b.nome + '/' + nome, braccio: b, progetto: v.progetto, versione: v.versione, n, lotti,
                    iniziato: new Date(inizio).toISOString(), durataMs: Date.now() - inizio, listino, report, chiamate }, null, 1));
                console.log(b.nome.padEnd(12) + nome + ': ' + report.coverage.checkedIds.length + '/' + v.items.length + ' controllate, ' + chiamate.length +
                    ' chiamate, ' + Math.round((Date.now() - inizio) / 1000) + ' s, ' + fr(vero));
            } finally { soldi.paga(p, vero); }
        }
    }
    for (const fase of [1, 2]) {
        const bracci = BRACCI.filter(b => b.fase === fase);
        console.log('\n' + (fase === 1 ? 'I quattro modelli' : 'La temperatura a 0,1') + ', in parallelo: ' + bracci.map(b => b.nome).join(', '));
        const esiti = await Promise.allSettled(bracci.map(corsia));
        const caduti = esiti.map((e, i) => e.status === 'rejected' ? bracci[i].nome + ': ' + (e.reason && e.reason.message || e.reason) : null).filter(Boolean);
        if (caduti.length) throw new Error('Bracci fermati da un errore: ' + caduti.join(' · '));
        if (fermo) break;
    }
    console.log('\n' + (fermo ? 'Fermo al tetto' : 'Fatto') + '. Speso ' + fr(soldi.speso) + '. I giri sono in ' + join(DATI, 'giri'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (!process.argv.includes('--giri')) { console.error('Uso: node tools/errori-seminati/giudice.mjs --giri'); process.exit(2); }
    giri().catch(async e => {
        const [I, G] = await Promise.all([import('./infomaniak-chat.mjs'), import('./gemini-chat.mjs')]);
        console.error('\n✗ ' + G.pulisci(I.pulisci(e && e.message || e))); process.exit(1);
    });
}
