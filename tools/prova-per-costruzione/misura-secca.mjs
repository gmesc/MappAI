#!/usr/bin/env node
/*
 * misura-secca.mjs — M0, gratis, nessuna chiamata (piano §2.4).
 * ------------------------------------------------------------
 *   node tools/prova-per-costruzione/misura-secca.mjs --caso casi/volpe.json [--semi semi.json] [--set set-v1.json] [--out m0.json]
 *
 * (a) dei semi, quanti hanno la frase `fonte` dentro UNA frase della base, quanti a cavallo di due
 *     adiacenti (coppia = una unità citabile), quanti in nessuna;
 * (b) delle scelte multiple di oggi (un set-*.json), quante `correct` compaiono alla lettera nel testo;
 * (c) per ciascun seme, la frase `fonte` sta fra le prime 5 di `cercaBM25` per l'affermazione seminata?
 * I semi dello 0140 (`errori-seminati@1`) hanno `fonte` (la frase vera), `prima` (il testo giusto) e `dopo` (il testo
 * seminato): (c) si misura con `dopo` (e, a parte, con `prima`). Altri nomi tollerati: `frase` | `testoFonte`; `affermazione` | `testo` | `claim`.
 */
import fs from 'node:fs';
import { unitaIntere, numera, A } from './unita.mjs';
import { include, normalizza } from './costruzione-core.mjs';

const arg = (argv, k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const campo = (o, nomi) => { for (const n of nomi) if (o && typeof o[n] === 'string' && o[n].trim()) return o[n]; return ''; };

export function dovEFrase(unita, testo) {
    const t = normalizza(testo);
    if (!t) return { dove: 'nessuna', n: null };
    for (const u of unita) if (include(u.text, testo) || normalizza(u.text) === t) return { dove: 'una', n: u.n };
    for (let i = 0; i + 1 < unita.length; i++) {
        const coppia = unita[i].text + ' ' + unita[i + 1].text;
        if ((' ' + normalizza(coppia) + ' ').includes(' ' + t + ' ')) return { dove: 'adiacenti', n: unita[i].n };
    }
    /* la frase del seme contiene l'unità (il seme cita più di una frase): vale «una» se un'unità intera ci sta */
    for (const u of unita) if ((' ' + t + ' ').includes(' ' + normalizza(u.text) + ' ') && normalizza(u.text).length >= 20) return { dove: 'una', n: u.n };
    return { dove: 'nessuna', n: null };
}

export function misuraSemi(unita, semi) {
    const top = (testo, n) => {
        if (!testo || n == null) return null;
        return A.cercaBM25(unita.map(u => ({ text: u.text, page: u.n })), testo, { max: 5 }).some(h => h.page === n);
    };
    const esiti = (semi || []).map(s => {
        const fonte = campo(s, ['fonte', 'frase', 'testoFonte']);
        const dopo = campo(s, ['dopo', 'affermazione', 'testo', 'claim', 'seminato']), prima = campo(s, ['prima']);
        const d = dovEFrase(unita, fonte);
        return { id: s.id || s.codice || null, dove: d.dove, n: d.n, top5: top(dopo, d.n), primaTop5: top(prima, d.n) };
    });
    const conta = k => esiti.filter(e => e.dove === k).length;
    return { esiti, una: conta('una'), adiacenti: conta('adiacenti'), nessuna: conta('nessuna'),
        top5: esiti.filter(e => e.top5 === true).length, conTop5: esiti.filter(e => e.top5 != null).length,
        primaTop5: esiti.filter(e => e.primaTop5 === true).length, conPrimaTop5: esiti.filter(e => e.primaTop5 != null).length };
}

export function misuraSet(unita, set) {
    const items = Array.isArray(set) ? set : (set && set.items) || [];
    const mc = items.filter(it => Array.isArray(it.options) && it.options.length >= 2);
    const esiti = mc.map(it => {
        const correct = typeof it.correct === 'string' ? it.correct : (it.options[it.correctIndex] || '');
        return { q: it.q || it.question || '', correct, allaLettera: unita.some(u => include(u.text, correct)) };
    });
    return { esiti, mc: mc.length, allaLettera: esiti.filter(e => e.allaLettera).length };
}

if (process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
    const argv = process.argv.slice(2);
    const caso = JSON.parse(fs.readFileSync(arg(argv, '--caso'), 'utf8'));
    const unita = numera(unitaIntere(caso));
    const out = { caso: caso.title || null, frasi: unita.length };
    if (arg(argv, '--semi')) { const semi = JSON.parse(fs.readFileSync(arg(argv, '--semi'), 'utf8')); out.semi = misuraSemi(unita, Array.isArray(semi) ? semi : semi.semi || []); }
    if (arg(argv, '--set')) out.set = misuraSet(unita, JSON.parse(fs.readFileSync(arg(argv, '--set'), 'utf8')));
    if (arg(argv, '--out')) fs.writeFileSync(arg(argv, '--out'), JSON.stringify(out, null, 2));
    const s = out.semi, t = out.set;
    console.log('frasi della base: ' + unita.length);
    if (s) console.log('(a) semi: in una frase ' + s.una + ' · a cavallo di due adiacenti ' + s.adiacenti + ' · in nessuna ' + s.nessuna + ' su ' + s.esiti.length + '\n(c) fonte fra le prime 5 del BM25 per il testo seminato (`dopo`): ' + s.top5 + ' su ' + s.conTop5 + ' · per il testo giusto (`prima`): ' + s.primaTop5 + ' su ' + s.conPrimaTop5);
    if (t) console.log('(b) scelte multiple di oggi: `correct` alla lettera nel testo ' + t.allaLettera + ' su ' + t.mc);
}
