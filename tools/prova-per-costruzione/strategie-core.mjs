/* Router offline 0141: nessun I/O. Strategie fidate; servizi forniti dal chiamante.
 * Un invio corrisponde a UN tentativo del trasporto finto, senza ritenti nascosti.
 * Gli Adapter reali e l'integrazione nell'app appartengono al packet successivo. */
export const NOME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSIONE = /^[0-9]+(?:\.[0-9]+){0,2}$/;
export const FORNITORI = Object.freeze(['google', 'infomaniak']);
export const FASI = Object.freeze(['mappa', 'materiali', 'giudice']);
export const MANOPOLE = Object.freeze({
    temperatura: v => v === 'rispetta' || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 2),
    penalita: v => typeof v === 'boolean', immagini: v => typeof v === 'boolean', pensiero: v => typeof v === 'boolean',
    formato: v => ['json', 'righe', 'testo'].includes(v)
});
export class ErroreStrategia extends Error {
    constructor(codice) { super(codice); this.code = codice; }
}
const ERRORI_INTERNI = new WeakMap();
const errore = codice => { const e = new ErroreStrategia(codice); ERRORI_INTERNI.set(e, codice); throw e; };
const oggetto = x => !!x && typeof x === 'object' && !Array.isArray(x) && [null, Object.prototype].includes(Object.getPrototypeOf(x));
const numero = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const intero = x => Number.isSafeInteger(x) && x > 0;
const campi = (x, ammessi, codice) => {
    if (!oggetto(x) || Object.keys(x).some(k => !ammessi.includes(k))) errore(codice);
};
/* JSON stretto: non trasformare silenziosamente undefined, NaN, Date, accessori o cicli. */
function clona(x, antenati = new Set()) {
    if (x === null || typeof x === 'string' || typeof x === 'boolean') return x;
    if (typeof x === 'number' && Number.isFinite(x)) return x;
    if ((!oggetto(x) && !Array.isArray(x)) || antenati.has(x)) errore('dati-non-serializzabili');
    const prossimi = new Set(antenati); prossimi.add(x);
    if (Object.getOwnPropertySymbols(x).length) errore('dati-non-serializzabili');
    const out = Array.isArray(x) ? [] : {};
    for (const k of Object.keys(x)) {
        if (['__proto__', 'prototype', 'constructor'].includes(k) || !Object.hasOwn(Object.getOwnPropertyDescriptor(x, k), 'value')) errore('dati-non-serializzabili');
        out[k] = clona(x[k], prossimi);
    }
    if (Array.isArray(x) && (Object.keys(x).length !== x.length || Object.keys(x).some((k, i) => k !== String(i)))) errore('dati-non-serializzabili');
    return out;
}
export function congelaProfondo(x) {
    if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.values(x).forEach(congelaProfondo); Object.freeze(x); }
    else if (x && typeof x === 'object') Object.values(x).forEach(congelaProfondo);
    return x;
}
const stesso = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const ak = Object.keys(a).sort(), bk = Object.keys(b).sort();
    return ak.length === bk.length && ak.every((k, i) => k === bk[i] && stesso(a[k], b[k]));
};
export function verificaOpzioniPonte(opz) {
    if (opz == null) return {};
    campi(opz, Object.keys(MANOPOLE), 'manopola-sconosciuta');
    for (const k of Object.keys(opz)) if (!MANOPOLE[k](opz[k])) errore('manopola-fuori-forma');
    return clona(opz);
}
function verificaPayload(p, perInvio = false) {
    campi(p, ['contents', 'systemInstruction', 'generationConfig', 'safetySettings', 'tools', 'toolConfig', 'cachedContent'], 'payload-non-valido');
    if (p.generationConfig !== undefined && !oggetto(p.generationConfig)) errore('configurazione-non-valida');
    if (p.contents !== undefined && !Array.isArray(p.contents)) errore('contents-non-validi');
    /* Credenziali e header sono servizi dell'Adapter, mai dati della strategia/traccia. */
    const controlla = x => {
        if (!x || typeof x !== 'object') return;
        for (const k of Object.keys(x)) {
            if (/^(authorization|headers?|api[_-]?key|access[_-]?token|credentials?|password|secret)$/i.test(k)) errore('credenziali-nella-richiesta');
            controlla(x[k]);
        }
    };
    controlla(p);
    if (perInvio) {
        const partiValide = parti => Array.isArray(parti) && parti.length > 0 && parti.every(parte => {
            if (!oggetto(parte) || Object.keys(parte).length !== 1) return false;
            if (Object.hasOwn(parte, 'text')) return typeof parte.text === 'string';
            if (Object.hasOwn(parte, 'inlineData')) return oggetto(parte.inlineData) && typeof parte.inlineData.mimeType === 'string' && typeof parte.inlineData.data === 'string';
            if (Object.hasOwn(parte, 'fileData')) return oggetto(parte.fileData) && typeof parte.fileData.fileUri === 'string';
            return ['functionCall', 'functionResponse'].some(k => oggetto(parte[k]) && typeof parte[k].name === 'string');
        });
        if (!Array.isArray(p.contents) || !p.contents.length || p.contents.some(c => !oggetto(c) ||
            (c.role !== undefined && !['user', 'model'].includes(c.role)) || !partiValide(c.parts))) errore('contents-non-validi');
        if (p.systemInstruction !== undefined && (!oggetto(p.systemInstruction) || !partiValide(p.systemInstruction.parts))) errore('system-instruction-non-valida');
    }
}
export function nuovaRichiesta(input = {}) {
    campi(input, ['provider', 'model', 'fase', 'payload', 'opzioniPonte', 'dati'], 'richiesta-non-valida');
    const { provider, model, payload, opzioniPonte, fase, dati } = input;
    if (!FORNITORI.includes(provider)) errore('fornitore-sconosciuto');
    if (typeof model !== 'string' || !model.trim()) errore('modello-mancante');
    if (fase != null && !FASI.includes(fase)) errore('fase-sconosciuta');
    const p = clona(payload); verificaPayload(p);
    return congelaProfondo({ provider, model, fase: fase == null ? null : fase, payload: p,
        opzioniPonte: verificaOpzioniPonte(opzioniPonte), dati: dati === undefined ? null : clona(dati) });
}
export function applicaManopole(richiesta, manopole) {
    const m = verificaOpzioniPonte(manopole), out = clona(richiesta);
    out.opzioniPonte = { ...out.opzioniPonte, ...m };
    if (typeof m.temperatura === 'number') {
        out.payload.generationConfig = { ...out.payload.generationConfig, temperature: m.temperatura, _respectTemp: true };
        out.opzioniPonte.temperatura = 'rispetta';
    } else if (m.temperatura === 'rispetta') out.payload.generationConfig = { ...out.payload.generationConfig, _respectTemp: true };
    return out;
}
export function verificaStrategia(s) {
    if (!oggetto(s) || !Object.isFrozen(s)) errore('strategia-non-congelata');
    if (typeof s.nome !== 'string' || !NOME.test(s.nome)) errore('nome-fuori-forma');
    if (typeof s.versione !== 'string' || !VERSIONE.test(s.versione)) errore('versione-non-valida');
    const lista = (v, consentiti, minimo) => Array.isArray(v) && Object.isFrozen(v) && v.length >= minimo && new Set(v).size === v.length && v.every(x => consentiti.includes(x));
    if (!lista(s.fornitori, FORNITORI, 1)) errore('fornitori-non-validi');
    if (!lista(s.fasiAmmesse, [...FASI, null], 1)) errore('fasi-non-valide');
    if (!lista(s.opzioniAmmesse, Object.keys(MANOPOLE), 0)) errore('opzioni-non-valide');
    if (!intero(s.maxInvii)) errore('max-invii-non-valido');
    if (['prepara', 'esegui', 'validaDati'].some(k => typeof s[k] !== 'function')) errore('strategia-incompleta');
    return s;
}
function compatibile(s, r) {
    if (!s.fornitori.includes(r.provider)) errore('fornitore-non-ammesso');
    if (!s.fasiAmmesse.includes(r.fase)) errore('fase-non-ammessa');
    let datiValidi = false;
    try { datiValidi = s.validaDati(r.dati) === true; } catch { /* Mai esporre dettagli del validatore. */ }
    if (!datiValidi) errore('dati-non-validi');
    if (Object.keys(r.opzioniPonte).some(k => !s.opzioniAmmesse.includes(k))) errore('opzione-non-ammessa');
}
function identita(nome, versione) {
    if (versione === undefined && typeof nome === 'string' && nome.includes('@')) {
        const parti = nome.split('@');
        if (parti.length !== 2) errore('identita-non-valida');
        [nome, versione] = parti;
    }
    if (typeof nome !== 'string' || !NOME.test(nome) || typeof versione !== 'string' || !VERSIONE.test(versione)) errore('identita-non-valida');
    return nome + '@' + versione;
}
export function nuovoRegistro() {
    const mappa = new Map();
    return Object.freeze({
        iscrivi(s) { verificaStrategia(s); const k = identita(s.nome, s.versione); if (mappa.has(k)) errore('identita-doppia'); mappa.set(k, s); return s; },
        trova(nome, versione) { const s = mappa.get(identita(nome, versione)); if (!s) errore('strategia-sconosciuta'); return s; },
        ha(nome, versione) { return mappa.has(identita(nome, versione)); },
        nomi() { return Array.from(mappa.keys()); }
    });
}
export const leggiMarcatore = p => p?.generationConfig?._strategia ?? null;
export function scegli({ registro, acceso, richiesta, regole = {}, versioni = {}, avvisa, necessaria = false } = {}) {
    const marcatore = leggiMarcatore(richiesta?.payload);
    if (!acceso) {
        if (marcatore !== null && typeof avvisa === 'function') avvisa('strategie spente: marcatore ignorato');
        if (necessaria) errore('strategie-spente');
        return null;
    }
    const r = nuovaRichiesta(richiesta), reg = clona(regole), pins = clona(versioni);
    const scelta = marcatore ?? (r.fase && reg[r.fase]) ?? 'diretta@1';
    if (typeof scelta !== 'string') errore('identita-non-valida');
    const s = scelta.includes('@') ? registro.trova(scelta) : registro.trova(scelta, pins[scelta]);
    compatibile(s, r); return s;
}
export function senzaMarcatore(payload) {
    const p = clona(payload);
    if (p.generationConfig) delete p.generationConfig._strategia;
    return p;
}
export function rispostaGemini(testo, extra, finishReason) {
    return Object.assign({ candidates: [{ content: { parts: [{ text: String(testo ?? '') }] }, finishReason: finishReason || 'STOP' }] }, extra || {});
}
export const testoDi = r => (r?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
const CAMPI_USO = ['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount', 'thoughtsTokenCount'];
function usoDi(r) {
    const u = r?.usageMetadata;
    if (!oggetto(u) || !CAMPI_USO.some(k => Object.hasOwn(u, k)) || CAMPI_USO.some(k => Object.hasOwn(u, k) && !numero(u[k]))) return null;
    return Object.fromEntries(CAMPI_USO.filter(k => Object.hasOwn(u, k)).map(k => [k, u[k]]));
}
function completa(v) {
    campi(v, ['stato', 'motivo', 'copertura'], 'completamento-non-valido');
    if (!['completo', 'parziale', 'non_disponibile'].includes(v.stato) || typeof v.motivo !== 'string') errore('completamento-non-valido');
    const c = v.copertura ?? null;
    if (c !== null) {
        campi(c, ['richiesti', 'ottenuti'], 'copertura-non-valida');
        if (!Number.isSafeInteger(c.richiesti) || c.richiesti < 0 || !Number.isSafeInteger(c.ottenuti) || c.ottenuti < 0) errore('copertura-non-valida');
        if (v.stato === 'completo' && c.ottenuti < c.richiesti) return { stato: 'parziale', motivo: 'quantita-insufficiente', copertura: clona(c) };
    }
    return { stato: v.stato, motivo: v.motivo, copertura: clona(c) };
}

export async function eseguiConStrategia(strategia, richiesta, servizi, limiti) {
    const s = verificaStrategia(strategia), originale = nuovaRichiesta(richiesta);
    compatibile(s, originale);
    const l = congelaProfondo(clona(limiti));
    campi(l, ['maxInvii', 'maxTentativi', 'maxOutputTokens', 'maxCosto'], 'limiti-non-validi');
    if (!intero(l.maxInvii) || !intero(l.maxTentativi) || !intero(l.maxOutputTokens) || !numero(l.maxCosto)) errore('limiti-non-validi');
    if (!servizi || ['spedisci', 'massimoCosto', 'costoRisposta', 'validaCompletamento'].some(k => typeof servizi[k] !== 'function') ||
        !servizi.cassa || ['prenota', 'chiudi'].some(k => typeof servizi.cassa[k] !== 'function')) errore('servizi-incompleti');
    /* Cattura i riferimenti: il chiamante non cambia trasporto o listino a metà giro. */
    const { spedisci: trasporto, massimoCosto, costoRisposta, validaCompletamento, validaOpzioni, valido, signal, cassa } = servizi;
    const prenota = cassa.prenota.bind(cassa), chiudi = cassa.chiudi.bind(cassa);
    const listino = congelaProfondo(clona(servizi.listino));
    campi(listino, ['valuta', 'versione', 'data', 'convenzione'], 'listino-non-valido');
    if (listino.valuta !== 'CHF' || ['versione', 'data', 'convenzione'].some(k => typeof listino[k] !== 'string' || !listino[k])) errore('listino-non-valido');
    if (valido !== undefined && typeof valido !== 'function') errore('guardia-non-valida');
    const verificaGiro = () => {
        if (signal?.aborted) errore('annullato');
        if (valido && valido() !== true) errore('contesto-scaduto');
    };
    let preparata;
    try { preparata = nuovaRichiesta(s.prepara(clona(originale))); }
    catch (e) { errore(ERRORI_INTERNI.get(e) || 'prepara-non-valida'); }
    if (preparata.provider !== originale.provider || preparata.model !== originale.model) errore('prepara-ha-cambiato-fornitore-o-modello');
    const fuoriConfig = r => { const x = clona(r); delete x.payload.generationConfig; delete x.opzioniPonte; return x; };
    if (!stesso(fuoriConfig(preparata), fuoriConfig(originale))) errore('prepara-ha-toccato-altro');
    compatibile(s, preparata);
    const traccia = { strategia: s.nome, versione: s.versione,
        configurazione: { richiesta: originale, preparata, limiti: l, listino }, invii: 0, tentativi: [] };
    let totaleNoto = 0, riservato = 0, accantonamenti = 0, senzaUsage = 0, ultima = null, fallimento = null, chiuso = false;
    const usageTotale = {}, pendenti = [];
    const codice = e => ERRORI_INTERNI.get(e) || 'esecuzione-fallita';
    const registraFallimento = e => { if (!fallimento) fallimento = codice(e); };
    async function invia(r) {
        let ticket, t, contabilizzato = false, nonSpedito = true;
        try {
            if (chiuso) errore('esecuzione-chiusa');
            if (fallimento) errore(fallimento);
            verificaGiro();
            const passo = nuovaRichiesta(r);
            verificaPayload(passo.payload, true);
            if (['provider', 'model', 'fase'].some(k => passo[k] !== originale[k])) errore('identita-invio-cambiata');
            if (!stesso(passo.dati, originale.dati)) errore('dati-invio-cambiati');
            compatibile(s, passo);
            if (Object.keys(passo.opzioniPonte).length && (typeof validaOpzioni !== 'function' || validaOpzioni(passo) !== true)) errore('opzione-non-applicabile');
            const tetto = passo.payload.generationConfig?.maxOutputTokens;
            if (!intero(tetto) || tetto > l.maxOutputTokens) errore('limite-uscita');
            if (traccia.invii >= Math.min(s.maxInvii, l.maxInvii)) errore('limite-invii');
            if (traccia.tentativi.length >= l.maxTentativi) errore('limite-tentativi');
            const effettiva = congelaProfondo({ ...clona(passo), payload: senzaMarcatore(passo.payload) });
            const massimo = massimoCosto(effettiva);
            if (!numero(massimo)) errore('massimo-costo-non-valido');
            verificaGiro();
            if (totaleNoto + riservato + accantonamenti + massimo > l.maxCosto) errore('limite-costo');
            /* Nessun await fra prenotazione, contatori e ingresso nel trasporto. */
            try { ticket = prenota(massimo); } catch { errore('cassa-non-disponibile'); }
            riservato += massimo;
            t = { invio: ++traccia.invii, tentativo: traccia.tentativi.length + 1, richiesta: effettiva,
                massimo, stato: 'prenotato', inviata: false, usage: null, costo: null, finishReason: null, troncata: false, applicabile: false };
            traccia.tentativi.push(t);
            verificaGiro();
            nonSpedito = false; t.inviata = true; t.stato = 'spedito';
            let risposta;
            try { risposta = await trasporto(congelaProfondo(clona(effettiva))); }
            catch (e) { nonSpedito = e?.inviata === false; throw e; }
            const uso = usoDi(risposta);
            t.usage = uso;
            t.finishReason = typeof risposta?.candidates?.[0]?.finishReason === 'string' ? risposta.candidates[0].finishReason : null;
            t.troncata = ['MAX_TOKENS', 'length'].includes(t.finishReason);
            if (uso) for (const k of Object.keys(uso)) usageTotale[k] = (usageTotale[k] || 0) + uso[k];
            let costo = null;
            if (uso !== null) {
                costo = costoRisposta(risposta, effettiva);
                if (costo !== null && !numero(costo)) errore('costo-non-valido');
            }
            t.costo = costo;
            contabilizzato = true; riservato -= massimo;
            if (uso === null) senzaUsage++;
            if (costo === null) accantonamenti += massimo; else totaleNoto += costo;
            const saldo = chiudi(ticket, costo, { inviata: true });
            t.stato = costo === null ? 'incerto' : 'concluso';
            if (saldo.eccedenza || costo > massimo) errore('costo-oltre-massimo');
            verificaGiro();
            const copia = clona(risposta);
            if (!oggetto(copia)) errore('risposta-non-valida');
            t.applicabile = true; ultima = congelaProfondo(copia);
            return clona(copia);
        } catch (e) {
            if (ticket && !contabilizzato) {
                contabilizzato = true; riservato -= t.massimo;
                const inviata = !nonSpedito;
                t.inviata = inviata; t.stato = inviata ? 'incerto' : 'non-spedito';
                if (inviata) { accantonamenti += t.massimo; if (t.usage === null) senzaUsage++; }
                try { chiudi(ticket, null, { inviata }); } catch { /* La cassa conserva/blocca il saldo; errore sanitizzato sotto. */ }
            }
            if (t) t.errore = codice(e);
            registraFallimento(e); errore(fallimento);
        }
    }
    const spedisci = r => {
        const p = invia(r); pendenti.push(p); p.catch(() => {}); return p;
    };
    let proposta = null, completamento;
    try {
        verificaGiro();
        proposta = await s.esegui({ richiesta: preparata, spedisci, contesto: Object.freeze({ fase: originale.fase }) });
    } catch (e) { registraFallimento(e); }
    chiuso = true;
    await Promise.allSettled(pendenti);
    try { verificaGiro(); } catch (e) { fallimento = codice(e); }
    if (!fallimento) {
        try {
            if (!oggetto(proposta) || !traccia.tentativi.some(t => t.applicabile)) errore('esito-senza-risposta');
            proposta = clona(proposta);
            completamento = completa(validaCompletamento(congelaProfondo(clona(proposta)), originale));
            if (completamento.stato === 'completo' && ['MAX_TOKENS', 'length'].includes(proposta.candidates?.[0]?.finishReason)) {
                completamento = { ...completamento, stato: 'parziale', motivo: 'uscita-troncata' };
            }
            verificaGiro();
        } catch (e) { registraFallimento(e); }
    }
    if (fallimento) {
        completamento = { stato: ['annullato', 'contesto-scaduto'].includes(fallimento) ? 'annullato' : 'errore', motivo: fallimento, copertura: null };
        proposta = ultima;
    }
    return congelaProfondo({ risposta: proposta, completamento,
        contabilita: { stato: traccia.tentativi.some(t => t.inviata && t.costo === null) ? 'incompleta' : 'completa',
            totaleNoto, stimaSeparata: null, accantonamenti, tentativiSenzaUsage: senzaUsage, usageTotale, listino }, traccia });
}
