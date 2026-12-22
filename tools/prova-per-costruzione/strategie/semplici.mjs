/*
 * strategie/semplici.mjs — le strategie di serie del packet del router (ADR 0030 §c).
 * ---------------------------------------------------------------------------------
 * `diretta`: una spedizione con le manopole di oggi (è l'assenza di strategia, con un nome).
 * `senza-penalita`: Infomaniak, penalità a zero (bridge:93, :100-101), una spedizione.
 * `temperatura-propria`: rispetta la temperatura del payload (è il `_respectTemp` di oggi).
 * Tutte e tre: un solo invio, versione esatta e contratto dati chiuso; nessuna logica didattica.
 */
import { applicaManopole, congelaProfondo, FASI, MANOPOLE } from '../strategie-core.mjs';

const una = async ({ richiesta, spedisci }) => spedisci(richiesta);
const contratto = {
    versione: '1', maxInvii: 1, fasiAmmesse: [null, ...FASI], opzioniAmmesse: Object.keys(MANOPOLE),
    validaDati: d => d === null || (typeof d === 'object' && !Array.isArray(d) && Object.keys(d).length === 0)
};

export const diretta = congelaProfondo({ ...contratto, nome: 'diretta', fornitori: ['google', 'infomaniak'], prepara: r => r, esegui: una });
/* Solo sperimentale: non è il default né una promozione nell'app. */
export const senzaPenalita = congelaProfondo({ ...contratto, nome: 'senza-penalita', sperimentale: true, fornitori: ['infomaniak'], prepara: r => applicaManopole(r, { penalita: false }), esegui: una });
export const temperaturaPropria = congelaProfondo({ ...contratto, nome: 'temperatura-propria', fornitori: ['google', 'infomaniak'], prepara: r => applicaManopole(r, { temperatura: 'rispetta' }), esegui: una });
