// Un solo raccordo offline. Nessun trasporto, prezzo o cassa di produzione impliciti.
import { createHash } from 'node:crypto';
import { eseguiConStrategia, scegli, nuovoRegistro, congelaProfondo } from '../strategie-core.mjs';
import { diretta } from '../strategie/semplici.mjs';
import { creaAdapterGoogle } from './google.mjs';
import { creaAdapterInfomaniakStream, streamIntegro } from './infomaniak-stream.mjs';
import { safeCopy } from './richiesta-uso-infomaniak.mjs';
export const VERSIONE = 'collegamento-adapter-offline@2';
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const esatto = (x, obbligatori, opzionali = []) => x && typeof x === 'object' && !Array.isArray(x) &&
    obbligatori.every(k => Object.hasOwn(x, k)) && Object.keys(x).every(k => [...obbligatori, ...opzionali].includes(k));

/** Ogni invocazione crea un Adapter privato; soltanto la cassa può essere condivisa. */
export async function eseguiOffline(input) {
    if (!esatto(input, ['acceso', 'richiesta', 'identita', 'trasporto', 'simulazione'],
        ['contesto', 'profilo', 'validaContenuto', 'signal', 'valido', 'timer'])) throw new TypeError('Configurazione offline non valida');
    if (typeof input.acceso !== 'boolean') throw new TypeError('Specificare acceso come booleano');
    const registro = nuovoRegistro(); registro.iscrivi(diretta);
    // Il ramo spento non costruisce Adapter e non ha un ripiego storico.
    const strategia = scegli({ registro, acceso: input.acceso, richiesta: input.richiesta });
    if (!strategia) return congelaProfondo({ versione: VERSIONE, simulazione: true, stato: 'spento', esitoRouter: null, archivio: [], validazioneApplicabile: null });
    const richiesta = congelaProfondo(safeCopy(input.richiesta)), identita = congelaProfondo(safeCopy(input.identita));
    if (!esatto(identita, ['provider', 'model', 'fase']) || ['provider', 'model', 'fase'].some(k => identita[k] !== richiesta[k]))
        throw new TypeError('Identità del giro diversa dalla richiesta');
    if (input.signal !== undefined && !(input.signal instanceof AbortSignal)) throw new TypeError('AbortSignal non valido');
    if (input.valido !== undefined && typeof input.valido !== 'function') throw new TypeError('Guardia del giro non valida');
    const s = input.simulazione;
    if (!esatto(s, ['confermata', 'cassa', 'massimoCosto', 'costoRisposta', 'listino', 'maxCosto']) || s.confermata !== true ||
        typeof s.massimoCosto !== 'function' || typeof s.costoRisposta !== 'function' || typeof s.cassa?.stato !== 'function')
        throw new TypeError('Servizi di simulazione espliciti obbligatori');
    const { cassa, massimoCosto, costoRisposta, maxCosto } = s;
    const listino = congelaProfondo(safeCopy(s.listino));
    if (listino.valuta !== 'CHF' || !listino.convenzione?.startsWith('SIMULAZIONE:')) throw new TypeError('Listino simulato CHF obbligatorio');
    const maxOutputTokens = richiesta.payload?.generationConfig?.maxOutputTokens;
    if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 1048576)
        throw new TypeError('Limite di output offline non valido');
    const { trasporto, signal, valido, timer } = input;
    let adapter, provenienza;
    if (identita.provider === 'infomaniak') {
        if (Object.hasOwn(input, 'validaContenuto')) throw new TypeError('Il contratto Infomaniak non è sostituibile');
        adapter = creaAdapterInfomaniakStream({ contesto: input.contesto, trasporto, signal, timer, profilo: input.profilo });
        const contesto = congelaProfondo(safeCopy(input.contesto));
        if (contesto.modello !== identita.model || identita.fase !== 'giudice') throw new TypeError('Contesto Infomaniak diverso dal giro');
        provenienza = { contratto: adapter.contratto.versione, versioneValidatore: adapter.contratto.versioneValidatore,
            profilo: adapter.profilo, contesto, contestoSha256: hash(contesto), schemaSha256: hash(adapter.contratto.schema) };
    } else if (identita.provider === 'google') {
        if (Object.hasOwn(input, 'contesto') || Object.hasOwn(input, 'profilo')) throw new TypeError('Google non usa il contratto svizzero');
        adapter = creaAdapterGoogle({ modello: identita.model, fase: identita.fase, trasporto,
            validaContenuto: input.validaContenuto, signal, timer });
        provenienza = { contratto: 'validatore-del-compito-iniettato', profilo: 'google-http-testuale@1' };
    } else throw new TypeError('Provider offline non ammesso');
    // Anche se un errore lascia token osservati, non li attribuire a un costo finale.
    const prezzoPrudente = (risposta, r) => {
        const stream = risposta._streamInfomaniak, http = risposta._googleHTTP;
        if (stream && (!streamIntegro(stream) ||
            risposta._giudiceJSON.status !== 200 || risposta._giudiceJSON.diagnosticaUso.length)) return null;
        if (http && (!http.rawCompleto || http.status !== 200 || http.diagnosticaUso.length)) return null;
        return costoRisposta(risposta, r);
    };
    const esitoRouter = await eseguiConStrategia(strategia, richiesta, {
        spedisci: adapter.spedisci, validaCompletamento: adapter.validaCompletamento,
        massimoCosto, costoRisposta: prezzoPrudente, cassa, signal, valido, listino
    }, { maxInvii: 1, maxTentativi: 1, maxOutputTokens, maxCosto });
    const r = esitoRouter.risposta;
    const v = identita.provider === 'infomaniak' ? r?._giudiceJSON?.validazione : r?._googleHTTP?.validazione;
    const applicabile = ['completo', 'parziale'].includes(esitoRouter.completamento.stato) &&
        (identita.provider === 'google' || v?.conforme === true);
    return congelaProfondo({ versione: VERSIONE, simulazione: true, provenienza: { ...provenienza, identita, richiestaSha256: hash(richiesta) },
        esitoRouter, archivio: adapter.archivio(), validazioneApplicabile: applicabile ? v : null, cassaSimulata: cassa.stato() });
}
