/*
 * Cassa del router offline (0141). Un'istanza condivisa arbitra le prenotazioni
 * sincronicamente, prima dell'await del trasporto. Nessun lock multiprocesso:
 * due istanze non devono scrivere lo stesso file contemporaneamente.
 *
 * Il costo noto sostituisce il massimo prenotato; il costo ignoto lo conserva
 * come accantonamento, senza chiamarlo spesa misurata. Una prenotazione trovata
 * aperta su disco dopo un'interruzione diventa incerta e blocca nuove chiamate:
 * la riconciliazione esplicita non fa parte di questo primo nucleo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export class CassaEsaurita extends Error {
    constructor(messaggio) { super(messaggio); this.name = 'CassaEsaurita'; this.code = 'cassa-esaurita'; }
}

function numero(valore, nome, positivo = false) {
    if (typeof valore !== 'number' || !Number.isFinite(valore) || (positivo ? valore <= 0 : valore < 0)) {
        throw new Error('cassa: ' + nome + ' deve essere un numero finito ' + (positivo ? 'positivo' : 'non negativo'));
    }
    return valore;
}

function contatore(valore, nome) {
    if (!Number.isSafeInteger(valore) || valore < 0) throw new Error('cassa: ' + nome + ' non valido');
}

const CHIAVI_LEDGER = ['versione', 'tetto', 'speso', 'chiamate', 'nonPrezzate', 'accantonato', 'bloccata', 'prossimoId', 'prenotazioni'];
function proprietaEsatte(oggetto, chiavi) {
    return oggetto !== null && typeof oggetto === 'object' && !Array.isArray(oggetto) &&
        Object.keys(oggetto).length === chiavi.length && chiavi.every(k => Object.hasOwn(oggetto, k));
}
function prenotato(stato) { return stato.prenotazioni.reduce((somma, p) => somma + p.massimo, 0); }
function impegno(stato) { return stato.speso + stato.accantonato + prenotato(stato); }

function validaLedger(stato) {
    if (!proprietaEsatte(stato, CHIAVI_LEDGER) || stato.versione !== 1) {
        throw new Error('cassa: ledger non valido o legacy; richiesta riconciliazione esplicita');
    }
    numero(stato.tetto, 'tetto nel ledger', true);
    numero(stato.speso, 'speso nel ledger');
    numero(stato.accantonato, 'accantonato nel ledger');
    contatore(stato.chiamate, 'chiamate nel ledger');
    contatore(stato.nonPrezzate, 'nonPrezzate nel ledger');
    contatore(stato.prossimoId, 'prossimoId nel ledger');
    if (stato.nonPrezzate > stato.chiamate || (stato.accantonato > 0 && stato.nonPrezzate === 0) ||
        (stato.speso > 0 && stato.chiamate === stato.nonPrezzate) ||
        typeof stato.bloccata !== 'boolean' || !Array.isArray(stato.prenotazioni)) {
        throw new Error('cassa: contabilità del ledger incoerente');
    }
    const ids = new Set();
    for (const p of stato.prenotazioni) {
        if (!proprietaEsatte(p, ['id', 'massimo'])) throw new Error('cassa: prenotazione nel ledger non valida');
        contatore(p.id, 'id nel ledger');
        numero(p.massimo, 'massimo nel ledger');
        if (p.id >= stato.prossimoId || ids.has(p.id)) throw new Error('cassa: id nel ledger duplicato o non valido');
        ids.add(p.id);
    }
    if (!Number.isSafeInteger(stato.chiamate + stato.prenotazioni.length) ||
        stato.chiamate + stato.prenotazioni.length > stato.prossimoId || !Number.isFinite(impegno(stato)) ||
        (!stato.bloccata && impegno(stato) > stato.tetto)) {
        throw new Error('cassa: impegno nel ledger incoerente con il tetto');
    }
}

/* Il rename impedisce un ledger JSON scritto a metà; fsync precede la consegna
 * del ticket. L'I/O vive qui, mai nel core o nei servizi dati alle strategie. */
function salva(file, stato) {
    if (!file) return;
    const temporaneo = file + '.' + randomUUID() + '.tmp';
    let fd;
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fd = fs.openSync(temporaneo, 'wx', 0o600);
        fs.writeFileSync(fd, JSON.stringify(stato, null, 2));
        fs.fsyncSync(fd);
        fs.closeSync(fd); fd = undefined;
        fs.renameSync(temporaneo, file);
        fd = fs.openSync(path.dirname(file), 'r');
        fs.fsyncSync(fd);
    } catch {
        throw new Error('cassa: errore di persistenza; nessun nuovo invio consentito da questa operazione');
    } finally {
        if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* conserva l'errore originario */ } }
        try { fs.unlinkSync(temporaneo); } catch { /* già rinominato o non creato */ }
    }
}

export function nuovaCassa({ tetto, file } = {}) {
    const limite = numero(tetto, 'tetto', true);
    if (file !== undefined && (typeof file !== 'string' || !file.trim())) throw new Error('cassa: file non valido');
    let stato = { versione: 1, tetto: limite, speso: 0, chiamate: 0, nonPrezzate: 0,
        accantonato: 0, bloccata: false, prossimoId: 0, prenotazioni: [] };
    if (file && fs.existsSync(file)) {
        try { stato = JSON.parse(fs.readFileSync(file, 'utf8')); }
        catch { throw new Error('cassa: ledger illeggibile; richiesta riconciliazione esplicita'); }
        validaLedger(stato);
        if (limite < stato.tetto && limite < impegno(stato)) {
            throw new Error('cassa: tetto inferiore agli impegni già registrati');
        }
        const recuperate = stato.prenotazioni.length;
        stato = { ...stato, tetto: limite,
            accantonato: stato.accantonato + prenotato(stato),
            chiamate: stato.chiamate + recuperate,
            nonPrezzate: stato.nonPrezzate + recuperate,
            bloccata: stato.bloccata || recuperate > 0,
            prenotazioni: [] };
        salva(file, stato);
    }
    const tickets = new WeakMap();
    const fotografia = () => ({ tetto: limite, speso: stato.speso, prenotato: prenotato(stato),
        accantonato: stato.accantonato, resto: Math.max(0, limite - impegno(stato)),
        chiamate: stato.chiamate, nonPrezzate: stato.nonPrezzate, bloccata: stato.bloccata });

    return Object.freeze({
        stato: fotografia,
        stima({ tokIn, tokOut, prezzoIn, prezzoOut } = {}) {
            contatore(tokIn, 'token in entrata');
            contatore(tokOut, 'token in uscita');
            if (prezzoIn != null) numero(prezzoIn, 'prezzo in entrata');
            if (prezzoOut != null) numero(prezzoOut, 'prezzo in uscita');
            if (prezzoIn == null || prezzoOut == null) return null;
            const stima = (tokIn * prezzoIn + tokOut * prezzoOut) / 1e6;
            if (!Number.isFinite(stima)) throw new Error('cassa: stima non finita');
            return stima;
        },
        prenota(massimo) {
            numero(massimo, 'massimo');
            if (stato.bloccata || impegno(stato) + massimo > limite) {
                throw new CassaEsaurita('cassa esaurita: blocco o impegni oltre il tetto di ' + limite + ' CHF');
            }
            if (!Number.isSafeInteger(stato.prossimoId + 1) ||
                !Number.isSafeInteger(stato.chiamate + stato.prenotazioni.length + 1)) {
                throw new Error('cassa: contatori esauriti');
            }
            const prenotazione = { id: stato.prossimoId, massimo };
            const prossimo = { ...stato, prossimoId: stato.prossimoId + 1,
                prenotazioni: [...stato.prenotazioni, prenotazione] };
            salva(file, prossimo);
            stato = prossimo;
            const ticket = Object.freeze({});
            tickets.set(ticket, { ...prenotazione, chiuso: false });
            return ticket;
        },
        chiudi(ticket, costo, opzioni) {
            const prenotazione = tickets.get(ticket);
            if (!prenotazione) throw new Error('cassa: ticket estraneo o non valido');
            if (prenotazione.chiuso) throw new Error('cassa: ticket già chiuso');
            if (costo !== null) numero(costo, 'costo');
            if (!proprietaEsatte(opzioni, ['inviata']) || typeof opzioni.inviata !== 'boolean') {
                throw new Error('cassa: specificare soltanto inviata come booleano');
            }
            const { inviata } = opzioni;
            if (!inviata && costo !== null && costo !== 0) throw new Error('cassa: costo positivo per invio non inviato');
            const eccedenza = inviata && costo !== null && costo > prenotazione.massimo;
            const prossimo = { ...stato,
                prenotazioni: stato.prenotazioni.filter(p => p.id !== prenotazione.id),
                speso: stato.speso + (inviata && costo !== null ? costo : 0),
                accantonato: stato.accantonato + (inviata && costo === null ? prenotazione.massimo : 0),
                chiamate: stato.chiamate + (inviata ? 1 : 0),
                nonPrezzate: stato.nonPrezzate + (inviata && costo === null ? 1 : 0),
                bloccata: stato.bloccata || eccedenza };
            /* Dopo il trasporto il costo non va perso neppure se il disco non
             * risponde. Il file precedente conserva il massimo e, al riavvio,
             * la prenotazione aperta blocca la cassa fino a riconciliazione. */
            stato = prossimo;
            prenotazione.chiuso = true;
            try { salva(file, stato); }
            catch (errore) { stato = { ...stato, bloccata: true }; throw errore; }
            return { ...fotografia(), eccedenza };
        }
    });
}
