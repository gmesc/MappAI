#!/usr/bin/env node
/*
 * genera.mjs — M1: la via B fuori dall'app (piano §2.4), con le strategie dell'ADR 0030.
 * --------------------------------------------------------------------------------------
 *   node tools/prova-per-costruzione/genera.mjs --casi <cartella> --braccio copia-e-verifica
 *        --fornitore infomaniak --modello google/gemma-4-31B-it [--giri 3] [--quante 5] [--quanteT 2]
 *        [--senza-penalita] --secco [--out local-ai-data/prova-per-costruzione] [--tetto 5]
 *
 * Un caso è un file `<nome>.json` in --casi: { sourceId, title, pages: [{ n, text }], unita: 'intera' | { rami: [{ label, query }] } }
 * (la Volpe è «intera», la Svizzera ha i rami: vedi casi-da-0140.mjs). Per ogni caso × unità di
 * lavoro × giro UNA spedizione; esce `giri/<braccio@modello>/<caso>-<unita>-g<k>.json` (rapporto,
 * scarti, item, testo grezzo, chiamata) e un `set-<id>.json` per caso e giro nella forma del piano
 * §2.2.4, da giocare nel player. Il braccio porta il modello: due modelli non si riprendono a vicenda.
 * Il packet 0141 abilita solo --secco: trasporto finto, costo 0 e usage sintetico esplicito.
 * I trasporti reali richiedono il successivo packet Adapter. La CLI li rifiuta prima di leggere
 * casi, credenziali o file di cassa; non sono importati da questo modulo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nuovaRichiesta, eseguiConStrategia, applicaManopole, FORNITORI } from './strategie-core.mjs';
import { registroCompleto } from './strategie/registro.mjs';
import { unitaIntere, unitaPerQuery, numera } from './unita.mjs';
import { spedisciDaStrategia } from './spedisci-finto.mjs';
import { nuovaCassa, CassaEsaurita } from './cassa.mjs';

export const RADICE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CARTELLE_DEL_REPO = ['public', 'tools', 'docs', 'tests'];
const TOK_OUT_STIMA = 2048;            // il tetto in uscita delle richieste (maxOutputTokens)
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, '-');

export function argomenti(argv) {
    const o = { giri: 3, quante: 5, quanteT: 2, tetto: 5, out: path.join(RADICE, 'local-ai-data', 'prova-per-costruzione'), fornitore: 'infomaniak' };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (['--secco', '--senza-penalita', '--senza-prezzo'].includes(a)) { o[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = true; continue; }
        if (a.startsWith('--')) { const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) throw new Error(a + ' vuole un valore'); o[a.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v; i++; }
    }
    ['giri', 'quante', 'quanteT', 'tetto'].forEach(k => { o[k] = Number(o[k]); if (!Number.isFinite(o[k]) || o[k] < 0) throw new Error('--' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + ' deve essere un numero'); });
    ['giri', 'quante', 'quanteT'].forEach(k => { if (!Number.isSafeInteger(o[k])) throw new Error('--' + k + ' deve essere un numero intero'); });
    return o;
}

export function leggiCasi(dir) {
    return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
        const c = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (!Array.isArray(c.pages) || !c.pages.length) throw new Error('caso senza pagine: ' + f);
        return Object.assign({ nome: f.replace(/\.json$/, '') }, c);
    });
}

/* Le unità di lavoro di un caso: l'intera fonte, o un pacchetto per ramo. */
export function unitaDiLavoro(caso) {
    if (!caso.unita || caso.unita === 'intera') return [{ nome: 'intera', unita: numera(unitaIntere(caso)) }];
    return (caso.unita.rami || []).map((r, i) => ({ nome: 'ramo' + (i + 1) + '-' + String(r.label || '').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 30), unita: numera(unitaPerQuery(caso, r.query || r.label)) }));
}

export function nomeBraccio(o) { return o.braccio + (o.senzaPenalita ? '+senza-penalita' : '') + '@' + slug(o.modello); }
const DI_COSTRUZIONE = s => typeof s._stato === 'function' && typeof s._prompt === 'function' && typeof s._finto === 'function';

/* Un set nella forma di oggi più la prova (piano §2.2.4), giocabile da player, stampa, editor e reader.
   `generation.strategia` è il NOME del registro (ADR 0030 §g); il braccio con le manopole sta in `clone`. */
export function setDaItems({ id, title, items, strategia, braccio, manopole, giro, mappa }) {
    return { id, title, mode: 'quiz', type: 'Scelta Multipla', items, angle: 'costruzione', quantity: items.length, date: new Date().toISOString(),
        clone: braccio + ' · giro ' + giro, generation: { requested: null, produced: items.length, strategia, manopole: manopole || {} }, _mappa: mappa || title };
}

const scriviAtomico = (file, dati) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', typeof dati === 'string' ? dati : JSON.stringify(dati, null, 2));
    fs.renameSync(file + '.tmp', file);
};
const leggiRipreso = (file, braccio) => {
    if (!fs.existsSync(file)) return null;
    let f;
    try { f = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
    if (!f || !f.rapporto || f.rapporto.braccio !== braccio) return null;
    const r = f.rapporto, c = r.completamento, b = r.contabilita;
    const intero = n => Number.isSafeInteger(n) && n >= 0;
    const importo = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
    if (r.versioneStrategia !== '1' || !c || !['completo', 'parziale'].includes(c.stato) || typeof c.motivo !== 'string' ||
        !c.copertura || !intero(c.copertura.richiesti) || !intero(c.copertura.ottenuti) || !intero(r.chiesteNelPrompt) ||
        r.chieste !== c.copertura.richiesti || r.valide !== c.copertura.ottenuti ||
        !b || !['completa', 'incompleta'].includes(b.stato) || !importo(b.totaleNoto) || !importo(b.accantonamenti) || !intero(b.tentativiSenzaUsage)) {
        throw new Error('risultato-legacy-non-riprendibile: usare una cartella --out nuova; il risultato esistente resta invariato');
    }
    return f;
};

export async function giro({ o, casi, strategia, spedisci, cassa, scrivi, righe }) {
    if (!o.secco) throw new Error('trasporto-reale-non-disponibile: packet 0141 solo --secco; Adapter da migrare');
    const braccio = nomeBraccio(o), cartella = slug(braccio);
    righe = righe || [];
    for (const caso of casi) {
        const lavori = unitaDiLavoro(caso);
        for (let g = 1; g <= o.giri; g++) {
            const itemsDelGiro = [];
            for (const lavoro of lavori) {
                const file = path.join(o.out, 'giri', cartella, caso.nome + '-' + lavoro.nome + '-g' + g + '.json');
                const ripreso = leggiRipreso(file, braccio);
                if (ripreso) {
                    righe.push(ripreso.rapporto);
                    itemsDelGiro.push(...(ripreso.items || []).map(it => Object.assign({}, it, { ramo: lavoro.nome })));
                    continue;
                }
                if (!lavoro.unita.length) { righe.push({ caso: caso.nome, unita: lavoro.nome, giro: g, braccio, vuoto: true }); continue; }
                let richiesta = nuovaRichiesta({ provider: o.fornitore, model: o.modello, fase: 'materiali', payload: { generationConfig: { maxOutputTokens: TOK_OUT_STIMA } },
                    dati: { unita: lavoro.unita, quante: o.quante, quanteT: o.quanteT, seme: braccio + '|' + caso.nome + '|' + lavoro.nome + '|' + g } });
                if (o.senzaPenalita) richiesta = applicaManopole(richiesta, { penalita: false });
                const t0 = Date.now();
                const esito = await eseguiConStrategia(strategia, richiesta, {
                    spedisci, cassa, massimoCosto: () => 0, costoRisposta: () => 0,
                    listino: { valuta: 'CHF', versione: 'simulato-offline-1', data: '2026-11-04', convenzione: 'Trasporto finto: nessun consumo fatturabile.' },
                    validaOpzioni: r => !('penalita' in r.opzioniPonte) || r.provider === 'infomaniak',
                    validaCompletamento: (risposta, originale) => {
                        const c = risposta._mappaiCostruzione;
                        const richiesti = originale.dati.quante + (strategia.nome === 'copia-e-verifica' ? originale.dati.quanteT : 0);
                        return { stato: c.valide >= richiesti ? 'completo' : 'parziale', motivo: 'conteggio-costruzione',
                            copertura: { richiesti, ottenuti: c.valide } };
                    }
                }, { maxInvii: 1, maxTentativi: 1, maxOutputTokens: TOK_OUT_STIMA, maxCosto: 0 });
                if (!esito.risposta || !['completo', 'parziale'].includes(esito.completamento.stato)) throw new Error(esito.completamento.motivo);
                const c = esito.risposta._mappaiCostruzione;
                const chf = esito.contabilita.totaleNoto;
                const rapporto = { caso: caso.nome, unita: lavoro.nome, frasi: lavoro.unita.length, giro: g, braccio, strategia: strategia.nome, versioneStrategia: strategia.versione, modello: o.modello, chiamate: esito.traccia.invii,
                    chieste: esito.completamento.copertura.richiesti, chiesteNelPrompt: c.chieste, valide: c.valide, righe: c.righe, righeIgnorate: c.righeIgnorate, righeRipulite: c.righeRipulite, perTipo: c.perTipo, perMotivo: c.perMotivo, avvisi: c.avvisi,
                    domandePerFrase: c.domandePerFrase, stop: esito.risposta.candidates[0].finishReason, troncata: ['MAX_TOKENS', 'length'].includes(esito.risposta.candidates[0].finishReason),
                    usage: esito.risposta.usageMetadata || null, completamento: esito.completamento, contabilita: esito.contabilita, chf, promptCaratteri: c.promptCaratteri, ms: Date.now() - t0 };
                scrivi(file, { rapporto, scarti: c.scarti, items: c.items, testo: c.testo, traccia: esito.traccia });
                itemsDelGiro.push(...c.items.map(it => Object.assign({}, it, { ramo: lavoro.nome })));
                righe.push(rapporto);
            }
            if (itemsDelGiro.length) {
                const id = 'costruzione-' + cartella + '-' + caso.nome + '-g' + g;
                scrivi(path.join(o.out, 'set', 'set-' + id + '.json'), setDaItems({ id, title: caso.title || caso.nome, items: itemsDelGiro, strategia: strategia.nome, braccio,
                    manopole: o.senzaPenalita ? { penalita: false } : {}, giro: g, mappa: caso.title }));
            }
        }
    }
    return righe;
}

export function rapportoMd(righe, braccio, cassa, fermato) {
    const vere = righe.filter(r => !r.vuoto);
    const tot = { chieste: 0, valide: 0, chiamate: 0, ms: 0, chf: 0, chfIgnoto: 0, perMotivo: {}, avvisi: {}, perTipo: {}, max: 0 };
    vere.forEach(r => {
        tot.chieste += r.chieste; tot.valide += r.valide; tot.chiamate += r.chiamate; tot.ms += r.ms;
        if (r.chf == null) tot.chfIgnoto++; else tot.chf += r.chf;
        Object.entries(r.perMotivo || {}).forEach(([k, v]) => { tot.perMotivo[k] = (tot.perMotivo[k] || 0) + v; });
        Object.entries(r.avvisi || {}).forEach(([k, v]) => { tot.avvisi[k] = (tot.avvisi[k] || 0) + v; });
        Object.entries(r.perTipo || {}).forEach(([k, v]) => { const t = tot.perTipo[k] = tot.perTipo[k] || { valide: 0, righe: 0 }; t.valide += v.valide; t.righe += v.righe; });
        tot.max = Math.max(tot.max, (r.domandePerFrase && r.domandePerFrase.max) || 0);
    });
    const lista = m => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + ' ' + v).join(' · ') || '—';
    const tipi = m => Object.entries(m || {}).map(([k, v]) => k + ' ' + v.valide + '/' + v.righe).join(' · ') || '—';
    return ['# Rapporto M1 — braccio `' + braccio + '`', '',
        '| caso | unità | frasi | giro | valide / chieste | per tipo (valide/righe) | righe | ignorate | scarti per motivo | avvisi | stop | s | CHF |',
        '|---|---|---|---|---|---|---|---|---|---|---|---|---|',
        ...vere.map(r => '| ' + [r.caso, r.unita, r.frasi, r.giro, r.valide + ' / ' + r.chieste, tipi(r.perTipo), r.righe, r.righeIgnorate, lista(r.perMotivo), lista(r.avvisi), (r.stop || '?') + (r.troncata ? ' ✂' : ''), (r.ms / 1000).toFixed(1), r.chf == null ? '?' : r.chf.toFixed(4)].join(' | ') + ' |'),
        '', '**Totale**: valide ' + tot.valide + ' su ' + tot.chieste + ' chieste · per tipo: ' + tipi(tot.perTipo) + ' · chiamate ' + tot.chiamate + ' · ' + (tot.ms / 1000).toFixed(0) + ' s · ' +
        tot.chf.toFixed(3) + ' CHF' + (tot.chfIgnoto ? ' (+ ' + tot.chfIgnoto + ' chiamate senza prezzo)' : '') + ' (cassa: ' + JSON.stringify(cassa.stato()) + ')',
        '', 'Scarti per motivo: ' + lista(tot.perMotivo), '', 'Avvisi: ' + lista(tot.avvisi), '', 'Domande per frase, massimo: ' + tot.max,
        ...(fermato ? ['', '**FERMATO**: ' + fermato] : []), ''].join('\n');
}

export async function main(argv, deps = {}) {
    const o = argomenti(argv);
    if (!o.casi || !o.braccio || !o.modello) throw new Error('uso: --casi <dir> --braccio <nome> --modello <id> [--fornitore infomaniak|google] [--giri 3] [--secco]');
    if (!o.secco) throw new Error('trasporto-reale-non-disponibile: packet 0141 solo --secco; Adapter da migrare');
    if (!FORNITORI.includes(o.fornitore)) throw new Error('fornitore sconosciuto: ' + o.fornitore + ' (ammessi: ' + FORNITORI.join(', ') + ')');
    const outAss = path.resolve(o.out);
    if (CARTELLE_DEL_REPO.some(d => outAss === path.join(RADICE, d) || outAss.startsWith(path.join(RADICE, d) + path.sep))) throw new Error('--out dentro il repo: ' + o.out);
    o.out = outAss;
    const registro = registroCompleto();
    const strategia = registro.trova(o.braccio, '1');
    if (!DI_COSTRUZIONE(strategia)) throw new Error('braccio non di costruzione: ' + o.braccio + ' (ammessi: copia-e-verifica, completamento, scelta-per-numero)');
    const casi = leggiCasi(o.casi);
    const braccio = nomeBraccio(o);
    const cassa = nuovaCassa({ tetto: o.tetto, file: path.join(o.out, 'cassa-' + slug(braccio) + '.json') });
    const spedisci = spedisciDaStrategia(strategia, { usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 } });
    const scrivi = deps.scrivi || scriviAtomico;
    const righe = [];
    let fermato = null;
    try { await giro({ o, casi, strategia, spedisci, cassa, scrivi, righe }); }
    catch (e) { if (e instanceof CassaEsaurita) { fermato = e.message; (deps.log || console.error)('FERMATO: ' + e.message); } else throw e; }
    const md = rapportoMd(righe, braccio, cassa, fermato);
    scrivi(path.join(o.out, 'rapporto-' + slug(braccio) + '.md'), md);
    (deps.log || console.log)(md);
    return { righe, md, cassa: cassa.stato(), fermato };
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
    main(process.argv.slice(2)).catch(e => { console.error(String(e && e.message || e)); process.exit(1); });
}
