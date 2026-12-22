/* Il registro con le strategie di questo strumento: le tre di serie dell'ADR 0030 e le tre della via B. */
import { nuovoRegistro } from '../strategie-core.mjs';
import { diretta, senzaPenalita, temperaturaPropria } from './semplici.mjs';
import { copiaEVerifica, completamento, sceltaPerNumero } from './costruzione.mjs';

export const STRATEGIE = Object.freeze([diretta, senzaPenalita, temperaturaPropria, copiaEVerifica, completamento, sceltaPerNumero]);

export function registroCompleto() {
    /* Il core iscrive nome@versione e richiede una versione esatta anche nella ricerca. */
    const r = nuovoRegistro();
    STRATEGIE.forEach(s => r.iscrivi(s));
    return r;
}
