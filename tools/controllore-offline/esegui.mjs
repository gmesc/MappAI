// Un caso, un raccordo canonico, nessuna rete. Le dipendenze fidate servono soltanto alle prove.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { setImmediate as cediControllo } from 'node:timers/promises';
import { eseguiOffline } from '../prova-per-costruzione/adapters/collegamento-offline.mjs';
import { nuovaCassa } from '../prova-per-costruzione/cassa.mjs';
import { congelaProfondo } from '../prova-per-costruzione/strategie-core.mjs';
import { safeCopy, richiestaNativa } from '../prova-per-costruzione/adapters/richiesta-uso-infomaniak.mjs';
import { creaContratto } from '../prova-per-costruzione/adapters/contratto-giudice.mjs';
import { verificaProfilo } from '../prova-per-costruzione/adapters/metadati-infomaniak.mjs';
import { LIMITI_STREAM } from '../prova-per-costruzione/adapters/infomaniak-stream.mjs';
import { apriArchivio, leggiStato } from './archivio.mjs';

export const VERSIONE = 'controllore-offline@1';
export const MAX_CASO_BYTES = 16 * 1024 * 1024;
const hash = x => createHash('sha256').update(x).digest('hex');
const impronta = /^[a-f0-9]{64}$/;
const idValido = x => typeof x === 'string' && /^[a-z0-9][a-z0-9-]{0,119}$/.test(x);
const numero = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const esatto = (x, keys) => x && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const richiedi = (ok, code) => { if (!ok) { const e = new Error(code); e.code = code; throw e; } };

export function validaCaso(input) {
    const c = safeCopy(input);
    richiedi(Buffer.byteLength(JSON.stringify(c)) <= MAX_CASO_BYTES, 'caso-troppo-grande');
    richiedi(esatto(c, ['versione', 'id', 'origine', 'richiesta', 'identita', 'contesto', 'profilo', 'risposta', 'simulazione']) &&
        c.versione === 'caso-controllore-offline@1' && idValido(c.id) &&
        ['sintetica', 'raw-storico'].includes(c.origine), 'caso-non-valido');
    richiedi(esatto(c.identita, ['provider', 'model', 'fase']) && c.identita.provider === 'infomaniak' &&
        c.identita.fase === 'giudice' && Object.keys(c.identita).every(k => c.identita[k] === c.richiesta?.[k]) &&
        c.contesto?.modello === c.identita.model, 'caso-identita-non-valida');
    verificaProfilo(c.profilo);
    richiestaNativa(c.richiesta, c.identita.model, creaContratto(c.contesto));
    const r = c.risposta, s = c.simulazione;
    richiedi(esatto(r, ['status', 'chunks', 'provenienza']) && Number.isInteger(r.status) &&
        r.status >= 100 && r.status <= 599 && Array.isArray(r.chunks) &&
        r.chunks.length <= LIMITI_STREAM.pezzi, 'caso-risposta-non-valida');
    let bytes = 0;
    for (const b of r.chunks) {
        richiedi(typeof b === 'string' && Buffer.from(b, 'base64').toString('base64') === b, 'caso-base64-non-valido');
        bytes += Buffer.byteLength(b, 'base64');
        richiedi(bytes <= LIMITI_STREAM.bytes, 'caso-raw-troppo-grande');
    }
    const p = r.provenienza;
    if (c.origine === 'sintetica') richiedi(p === null, 'caso-provenienza-non-valida');
    else {
        richiedi(esatto(p, ['giro', 'tentativo', 'giroSha256', 'rawSha256', 'costoStoricoCHF']) &&
            idValido(p.giro) && idValido(p.tentativo) && impronta.test(p.giroSha256) && impronta.test(p.rawSha256) &&
            (p.costoStoricoCHF === null || numero(p.costoStoricoCHF)), 'caso-provenienza-non-valida');
        richiedi(hash(Buffer.concat(r.chunks.map(b => Buffer.from(b, 'base64')))) === p.rawSha256, 'caso-raw-diverso');
    }
    richiedi(esatto(s, ['tettoCHF', 'massimoCHF', 'prezzoInputCHFPerMilione', 'prezzoOutputCHFPerMilione', 'listino']) &&
        ['tettoCHF', 'massimoCHF', 'prezzoInputCHFPerMilione', 'prezzoOutputCHFPerMilione'].every(k => numero(s[k])) &&
        s.tettoCHF > 0 && s.massimoCHF <= s.tettoCHF, 'caso-simulazione-non-valida');
    richiedi(esatto(s.listino, ['valuta', 'versione', 'data', 'convenzione']) && s.listino.valuta === 'CHF' &&
        typeof s.listino.versione === 'string' && s.listino.versione.length > 0 &&
        typeof s.listino.data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.listino.data) &&
        Number.isFinite(Date.parse(s.listino.data)) && new Date(s.listino.data).toISOString().slice(0, 10) === s.listino.data &&
        typeof s.listino.convenzione === 'string' && s.listino.convenzione.startsWith('SIMULAZIONE:'),
    'caso-listino-non-valido');
    return congelaProfondo(c);
}
export function serviziSimulati(c, cassa) {
    const s = c.simulazione;
    return { confermata: true, cassa, listino: s.listino, maxCosto: s.massimoCHF,
        massimoCosto: () => s.massimoCHF,
        costoRisposta: r => {
            const u = r.usageMetadata;
            if (!u) return null;
            return cassa.stima({ tokIn: u.promptTokenCount, tokOut: u.candidatesTokenCount + (u.thoughtsTokenCount ?? 0),
                prezzoIn: s.prezzoInputCHFPerMilione, prezzoOut: s.prezzoOutputCHFPerMilione });
        } };
}
export function leggiCaso(file, io = fs) {
    const fd = io.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
        const st = io.fstatSync(fd);
        richiedi(st.isFile() && st.size <= MAX_CASO_BYTES, 'caso-troppo-grande');
        const bytes = io.readFileSync(fd);
        richiedi(bytes.length <= MAX_CASO_BYTES, 'caso-troppo-grande');
        return validaCaso(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    } finally { io.closeSync(fd); }
}
function abbandona(body) {
    try { Promise.resolve(body?.[Symbol.asyncIterator]?.().return?.()).catch(() => {}); } catch { /* nessuna scrittura */ }
}
export async function eseguiCaso(input, { out, fsImpl = fs, signal, valido = () => true, timer, trasportoFinto } = {}) {
    const caso = validaCaso(input), casoSha256 = hash(JSON.stringify(caso));
    richiedi(typeof out === 'string' && path.isAbsolute(out), 'uscita-non-valida');
    richiedi((signal === undefined || signal instanceof AbortSignal) && typeof valido === 'function' &&
        (trasportoFinto === undefined || typeof trasportoFinto === 'function'), 'servizi-non-validi');
    const archivio = apriArchivio({ dir: out, manifestSha256: casoSha256, modalita: 'simulazione', fsImpl });
    let aperto = true, raw, risultato0142 = null, guasto = null;
    const contatori = { ingressiTrasporto: 0, inviiFinti: 0 };
    const ancoraValido = () => !signal?.aborted && valido() === true;
    const controllo = () => richiedi(aperto && ancoraValido(), 'giro-non-piu-attivo');
    const finto = trasportoFinto ?? (async () => ({ status: caso.risposta.status, body: (async function* () {
        for (const b of caso.risposta.chunks) { await cediControllo(); yield Buffer.from(b, 'base64'); }
    })() }));
    const trasporto = async (native, opzioni) => {
        contatori.ingressiTrasporto++;
        controllo();
        archivio.crea('richiesta-nativa.json', native);
        archivio.crea('iniziato.json', { versione: VERSIONE, casoSha256, simulazione: true });
        raw = archivio.iniziaRaw('risposta');
        contatori.inviiFinti++;
        const risposta = await finto(native, opzioni);
        if (!aperto || !ancoraValido() || opzioni.signal.aborted) {
            abbandona(risposta?.body); controllo();
            throw new Error('trasporto-scaduto');
        }
        archivio.crea('http.json', { status: risposta.status });
        const iteratore = risposta.body[Symbol.asyncIterator]();
        return { status: risposta.status, body: { [Symbol.asyncIterator]() { return {
            async next() {
                controllo();
                const passo = await iteratore.next();
                controllo();
                richiedi(!opzioni.signal.aborted, 'trasporto-scaduto');
                if (!passo || typeof passo.done !== 'boolean' || passo.done || !(passo.value instanceof Uint8Array)) return passo;
                const copia = Buffer.from(passo.value);
                try { raw.aggiungi(copia); } catch (e) { guasto = e; throw e; }
                return { done: false, value: copia };
            },
            return() { abbandona({ [Symbol.asyncIterator]: () => iteratore }); return Promise.resolve({ done: true }); }
        }; } } };
    };
    try {
        archivio.crea('caso.json', caso);
        archivio.verifica();
        const cassa = nuovaCassa({ tetto: caso.simulazione.tettoCHF, file: path.join(out, 'cassa.json') });
        const operazioneCassa = fn => {
            try { archivio.verifica(); return fn(); }
            catch (e) { guasto = Object.assign(new Error('cassa-non-salvata'), { code: 'cassa-non-salvata' }); throw e; }
        };
        const protetta = { ...cassa,
            prenota(massimo) { return operazioneCassa(() => cassa.prenota(massimo)); },
            chiudi(ticket, costo, opzioni) { return operazioneCassa(() => cassa.chiudi(ticket, costo, opzioni)); } };
        risultato0142 = await eseguiOffline({ acceso: true, richiesta: caso.richiesta, identita: caso.identita,
            contesto: caso.contesto, profilo: caso.profilo, trasporto, signal, valido, timer,
            simulazione: serviziSimulati(caso, protetta) });
        aperto = false;
        const riassuntoRaw = raw?.chiudi() ?? null;
        if (guasto) throw guasto;
        const stream = risultato0142.archivio[0]?.stream;
        if (stream) richiedi(riassuntoRaw && riassuntoRaw.sha256 === hash(Buffer.from(stream.rawBase64, 'base64')) &&
            riassuntoRaw.pezzi === stream.pezziRaw.length, ancoraValido() ? 'raw-archiviato-diverso' : 'giro-non-piu-attivo');
        archivio.crea('adapter.json', risultato0142.archivio);
        if (stream) archivio.verificaRaw(stream.pezziRaw);
        const esito = { versione: VERSIONE, statoArchivio: 'concluso', casoSha256, simulazione: true,
            nuoveChiamate: 0, spesaNuovaCHF: 0, contatori, raw: riassuntoRaw, risultato0142,
            esitoApplicabile: ancoraValido() ? risultato0142.validazioneApplicabile : null };
        archivio.crea('esito.json', { ...esito, statoArchivio: 'incompleto', esitoApplicabile: null,
            applicazioneCandidata: esito.esitoApplicabile !== null });
        if (stream) archivio.verificaRaw(stream.pezziRaw);
        // La validità può cambiare durante una dipendenza fidata: non consegnare un sigillo applicabile.
        richiedi(!esito.esitoApplicabile || ancoraValido(), 'giro-non-piu-attivo');
        archivio.sigilla();
        archivio.chiudi(() => !esito.esitoApplicabile || ancoraValido());
        return congelaProfondo(esito);
    } catch (e) {
        aperto = false;
        try { raw?.chiudi(); } catch { /* il lock e i byte già salvati restano */ }
        const codice = typeof e.code === 'string' && /^[a-z][a-z0-9-]{0,99}$/.test(e.code)
            ? e.code : 'esecuzione-o-salvataggio-interrotti';
        archivio.diagnostica(codice);
        return congelaProfondo({ versione: VERSIONE, statoArchivio: 'incompleto', casoSha256,
            simulazione: true, nuoveChiamate: 0, spesaNuovaCHF: 0, contatori, risultato0142,
            esitoApplicabile: null, errore: codice });
    }
}
export async function cli(argv, { io = fs, stampa = console.log, errore = console.error, signal } = {}) {
    const secco = argv.length === 5 && argv[0] === '--secco' && argv[1] === '--caso' && argv[3] === '--out';
    const stato = argv.length === 3 && argv[0] === '--stato' && argv[1] === '--out';
    if (!secco && !stato) {
        errore('Uso: --secco --caso <caso.json> --out <cartella-nuova>, oppure --stato --out <cartella>.');
        return 1;
    }
    try {
        const r = stato ? leggiStato({ dir: path.resolve(argv[2]), fsImpl: io })
            : await eseguiCaso(leggiCaso(argv[2], io), { out: path.resolve(argv[4]), fsImpl: io, signal });
        stampa('Simulazione: nessuna chiamata ai modelli.');
        stampa('Archivio ' + r.statoArchivio + '.');
        if (r.bloccoPresente) stampa('Blocco presente: prova in corso oppure interrotta. Non riprendere e non cancellare il blocco.');
        const risultato = (r.esito ?? r).risultato0142;
        if (risultato) {
            stampa('Risposta: ' + (risultato.esitoRouter.completamento.stato === 'completo' ? 'completa' : 'incompleta o non applicabile') + '.');
            if (risultato.cassaSimulata.nonPrezzate) stampa('Costo simulato non determinabile; riserva conservata.');
        }
        return r.statoArchivio === 'concluso' ? 0 : 1;
    } catch (e) {
        errore(e.code === 'archivio-assente' ? 'Archivio assente: controlla il percorso indicato.'
            : 'Prova non eseguita: controlla il caso e usa una cartella di uscita nuova con un percorso locale valido.');
        return 1;
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const controller = new AbortController();
    const ferma = () => controller.abort();
    process.once('SIGINT', ferma);
    process.once('SIGTERM', ferma);
    // Il signal della CLI viene passato come dipendenza, senza leggere chiavi dall'ambiente.
    cli(process.argv.slice(2), { signal: controller.signal }).then(code => { process.exitCode = code; })
        .finally(() => { process.off('SIGINT', ferma); process.off('SIGTERM', ferma); });
}
