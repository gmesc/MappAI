/*
 * strategie/costruzione.mjs — la fabbrica delle strategie «la prova viaggia con la domanda».
 * ------------------------------------------------------------------------------------------
 * Una strategia di generazione, nella forma dell'ADR 0030 (§a-§b): il chiamante mette le frasi in
 * `richiesta.dati`, la strategia costruisce da sé il prompt, spedisce UNA volta, legge le righe,
 * verifica per inclusione, costruisce gli item e mescola le opzioni. La risposta ha la forma
 * Gemini (testo = JSON degli item tenuti) e porta `_mappaiCostruzione` col conto, il testo grezzo
 * e il motivo di fine vero nel candidato.
 *
 * `richiesta.dati`: { unita: [{ id, text, page, sourceId }], quante, quanteT, seme }. Senza unità
 * la strategia si ferma PRIMA di spedire (`dati-mancanti`): nessuna chiamata pagata a vuoto.
 * Ogni strategia espone anche `_finto(stato)`: un «modello finto perfetto» che risponde copiando
 * davvero, con qualche riga rotta: serve a `genera.mjs --secco` e ai test, mai a un giro vero.
 */
import { applicaManopole, rispostaGemini, testoDi, ErroreStrategia, congelaProfondo } from '../strategie-core.mjs';
import { numera, blocco } from '../unita.mjs';
import { promptMC, promptCompletamento, promptNumero, bloccoConCandidati } from '../prompts.mjs';
import * as C from '../costruzione-core.mjs';

const finish = r => (r && r.candidates && r.candidates[0] && r.candidates[0].finishReason) || null;
const numero = (v, altrimenti) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : altrimenti; };

/* Contratto chiuso dei dati già prodotti da unita.mjs: non cambia segmentazione o prompt. */
const CAMPI_UNITA = ['id', 'text', 'page', 'sourceId', 'title', 'n', 'genere', 'punteggio'];
function validaDati(d) {
    if (!d || !Array.isArray(d.unita) || !d.unita.length) throw new ErroreStrategia('dati-mancanti', 'richiesta.dati.unita vuoto');
    if (Object.keys(d).some(k => !['unita', 'quante', 'quanteT', 'seme'].includes(k))) return false;
    if (['quante', 'quanteT'].some(k => k in d && (!Number.isSafeInteger(d[k]) || d[k] < 0))) return false;
    if ('seme' in d && typeof d.seme !== 'string') return false;
    return d.unita.every(u => u && typeof u === 'object' && !Array.isArray(u) &&
        Object.keys(u).every(k => CAMPI_UNITA.includes(k)) && typeof u.id === 'string' && typeof u.text === 'string' &&
        (!('page' in u) || (Number.isInteger(u.page) && u.page >= 0)) &&
        (!('n' in u) || (Number.isInteger(u.n) && u.n > 0)) &&
        ['sourceId', 'title', 'genere'].every(k => !(k in u) || typeof u[k] === 'string') &&
        (!('punteggio' in u) || Number.isFinite(u.punteggio)));
}

export function strategiaCostruzione({ nome, tipo, fornitori, stato, prompt, righe, finto }) {
    return congelaProfondo({
        nome, versione: '1', sperimentale: true, fornitori: fornitori || ['google', 'infomaniak'],
        fasiAmmesse: ['materiali'], opzioniAmmesse: ['temperatura', 'formato', 'penalita'], maxInvii: 1, validaDati,
        prepara: r => applicaManopole(r, { temperatura: 0.1, formato: 'righe' }),
        async esegui({ richiesta, spedisci }) {
            const d = richiesta.dati || {};
            const unita = (d.unita || []).length && d.unita.every(u => u.n) ? d.unita : numera(d.unita);
            if (!unita.length) throw new ErroreStrategia('dati-mancanti', nome + ': richiesta.dati.unita vuoto');
            const st = stato({ unita, dati: d });
            const testoPrompt = prompt(st);
            const payload = Object.assign({}, richiesta.payload, { contents: [{ role: 'user', parts: [{ text: testoPrompt }] }] });
            const risp = await spedisci(Object.assign({}, richiesta, { payload }));
            const testo = testoDi(risp);
            const letto = C.parseRighe(testo);
            const esiti = [], items = [], avvisi = {}, scartati = [], viste = new Set();
            letto.righe.forEach(r => {
                const e = righe(r, st);
                if (!e) { letto.ignorate++; return; }
                if (e.ok && e.item) {
                    const k1 = e.frase + '|' + C.normalizza(e.item.correct), k2 = 'q|' + C.normalizza(e.item.q);
                    if (viste.has(k1) || viste.has(k2)) { e.ok = false; e.motivi = ['domanda-doppia']; e.item = null; }
                    else { viste.add(k1); viste.add(k2); }
                }
                esiti.push({ tipo: r.tipo, ok: e.ok, frase: e.frase, motivi: e.motivi, avvisi: e.avvisi });
                if (e.ok) { items.push(e.item); e.avvisi.forEach(a => { avvisi[a] = (avvisi[a] || 0) + 1; }); }
                else scartati.push({ tipo: r.tipo, riga: r.grezza, motivi: e.motivi });
                (e.scartati || []).forEach(s => scartati.push(Object.assign({ tipo: r.tipo }, s)));
            });
            const mescolati = C.PC.mescolaOpzioni(items, String(d.seme || nome));
            const conto = C.riassunto(esiti);
            return rispostaGemini(JSON.stringify(mescolati), {
                    ...(risp.usageMetadata === undefined ? {} : { usageMetadata: risp.usageMetadata }),
                    _mappaiCostruzione: { tipo, chieste: st.chieste, valide: conto.valide, righe: esiti.length, righeIgnorate: letto.ignorate, righeRipulite: letto.ripulite,
                        perTipo: conto.perTipo, scarti: scartati, perMotivo: conto.perMotivo, avvisi, domandePerFrase: conto.domandePerFrase,
                        items: mescolati, testo, promptCaratteri: testoPrompt.length }
                }, finish(risp));
        },
        _finto: finto, _stato: stato, _prompt: prompt
    });
}

/* un pezzo copiato da una frase: dalla terza parola in poi, 4 parole, senza punteggiatura in coda */
const pezzo = (testo, da, quante) => testo.split(/\s+/).slice(da, da + quante).join(' ').replace(/[^\p{L}\p{N}]+$/gu, '');

/* ── D (+ T): scelta multipla per costruzione ─────────────────────────────────────────────── */
export const copiaEVerifica = strategiaCostruzione({
    nome: 'copia-e-verifica', tipo: 'mc',
    stato: ({ unita, dati }) => {
        const quante = numero(dati.quante, 5), quanteT = numero(dati.quanteT, 0);
        return { unita, quante, quanteT, chieste: quante + quanteT };
    },
    prompt: st => promptMC({ frasi: blocco(st.unita), quante: st.quante, quanteT: st.quanteT }),
    righe: (r, st) => {
        if (r.tipo === 'D') { const p = C.leggiD(r.campi); const v = C.verificaMC(p, st.unita); return Object.assign(v, { frase: p.frase, item: v.ok ? C.itemMC(p, st.unita, 'mc') : null }); }
        if (r.tipo === 'T') { const p = C.leggiT(r.campi); const v = C.verificaT(p, st.unita); return Object.assign(v, { frase: p.frase, item: v.ok ? C.itemT(p, st.unita) : null }); }
        return null;
    },
    finto: st => {
        const u = st.unita, out = [];
        for (let i = 0; i < st.quante && u.length >= 3; i++) {
            const f = u[i % u.length], a = u[(i + 1) % u.length], b = u[(i + 2) % u.length];
            out.push('D s' + f.n + ' | ' + pezzo(f.text, 2, 4) + ' | s' + a.n + ':' + pezzo(a.text, 2, 4) + ' ; s' + b.n + ':' + pezzo(b.text, 2, 4) + ' | Che cosa dice la frase numero ' + f.n + '?');
        }
        for (let i = 0; i < st.quanteT && u.length >= 4; i++) {
            const f = u[i % u.length];
            out.push('T s' + f.n + ' | Quale frase lo dimostra? | ' + [1, 2, 3].map(k => 's' + u[(i + k) % u.length].n).join(';'));
        }
        out.push('D s' + (u.length + 50) + ' | parole che non esistono qui | s1:altro pezzo | domanda su una frase che non c\'è');   // da scartare
        out.push('Ecco le domande richieste.');                                                                                          // senza prefisso: ignorata
        return out.join('\n');
    }
});

/* ── C: completamento ─────────────────────────────────────────────────────────────────────── */
export const completamento = strategiaCostruzione({
    nome: 'completamento', tipo: 'completamento',
    stato: ({ unita, dati }) => { const buchi = C.preparaBuchi(unita, numero(dati.quante, 3), String(dati.seme || '')); return { unita, buchi, chieste: buchi.length }; },
    prompt: st => promptCompletamento({ frasi: blocco(st.unita), buchi: st.buchi }),
    righe: (r, st) => {
        if (r.tipo !== 'C') return null;
        const p = C.leggiC(r.campi); const v = C.verificaC(p, st.unita, st.buchi);
        return Object.assign(v, { frase: p.frase, item: v.ok ? C.itemC(p, st.unita, st.buchi, v.tenuti) : null });
    },
    finto: st => st.buchi.map(b => 'C s' + b.frase + ' | ' + ['xilofono', 'quasar', b.chiave, 'ornitorinco'].join(';')).join('\n')   // uno uguale alla chiave: scartato
});

/* ── N: scelta per numero ─────────────────────────────────────────────────────────────────── */
export const sceltaPerNumero = strategiaCostruzione({
    nome: 'scelta-per-numero', tipo: 'numero',
    stato: ({ unita, dati }) => { const quante = numero(dati.quante, 5); return { unita, quante, chieste: quante }; },
    prompt: st => promptNumero({ frasiConCandidati: bloccoConCandidati(st.unita, C.candidati), quante: st.quante }),
    righe: (r, st) => {
        if (r.tipo !== 'N') return null;
        const p = C.propostaDaN(C.leggiN(r.campi), st.unita); const v = C.verificaMC(p, st.unita);
        return Object.assign(v, { frase: p.frase, item: v.ok ? C.itemMC(p, st.unita, 'numero') : null });
    },
    finto: st => {
        const u = st.unita.filter(x => C.candidati(x.text).length), out = [];
        for (let i = 0; i < st.quante && u.length >= 3; i++) {
            const f = u[i % u.length], a = u[(i + 1) % u.length], b = u[(i + 2) % u.length];
            out.push('N s' + f.n + ' | 1 | s' + a.n + ':1 ; s' + b.n + ':1 | Che cosa dice la frase numero ' + f.n + '?');
        }
        out.push('N s1 | 99 | s2:1 ; s3:1 | pezzo che non esiste');   // candidato-sconosciuto
        return out.join('\n');
    }
});
