#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   IL CONTEGGIO della prova a errori messi apposta (packet 0140, 01/11/26).

   Il criterio automatico propone e una persona conferma, a imbuto (Giacomo,
   02/11: «Sì, costruiscila»), perché le note sono centinaia e si ripetono:
     node tools/errori-seminati/conta.mjs --proponi
        → candidati.json: per ogni giro e ogni seme, le note del giudice
          sull'attività nei campi del seme (segnalazioni, scarti, affermazioni
          «problem»), con la proposta automatica «parla del seme?»; le note
          sulle attività pulite; i gruppi (chiaveGruppo).
     node tools/errori-seminati/conta.mjs --gruppi [filtro]
        → i gruppi ancora senza verdetto, testo per testo, per la chat.
        La chat scrive verdetti-gruppi.json: un verdetto per gruppo, con le
        eccezioni nota per nota — PRIMA di sommare.
     node tools/errori-seminati/conta.mjs --carte
        → carte.json e la pagina delle carte per Giacomo: solo quelle che
          possono cambiare la decisione (carteDecisive) e le note sulle
          attività pulite che la chat giudica errori veri o dubbie. Ogni
          risposta va subito in revisione-giacomo.json, e vince sulla chat.
     node tools/errori-seminati/conta.mjs --applica
        → verdetti.json, una riga per nota.
     node tools/errori-seminati/conta.mjs
        → RAPPORTO.md e conteggio.json; si ferma se manca un verdetto o se
          semi e conferme non sono quelli delle versioni (impronta).
   Tutto si conta braccio per braccio (i quattro modelli, poi i tre a 0,1):
   un giro si chiama «<braccio>/<progetto>-v<versione>-g<n>».

   I criteri, fissati prima del primo giro (packet §«Come si conta»):
   · campi del seme: A → alternative, chiave, spiegazione, attività intera;
     B e T → il campo cambiato e il suo gemello (criterio ↔ traccia);
   · preso: una segnalazione del modello in quei campi che parla del seme;
     per B vale anche un'affermazione del seme con esito «problem»;
   · visto ma scartato: la stessa cosa, ma scartata dal programma (`rejected`);
   · non controllata: l'attività non è fra le `checkedIds` (con il motivo);
   · falso allarme: una nota di contenuto del modello sulla frase cambiata di
     una trappola, o su un'attività pulita; le note di sola forma
     (`editorial`) e quelle del programma (`structure`, `check`) a parte.
     Sulle attività pulite ogni nota riceve a mano { fondata } (verdetto
     «<giro>|fondo|issue:<id>»): non tutte sono state validate, e una nota
     fondata è un errore vero che c'era già, non un falso allarme;
   · per lotto: risposta troncata, impazzita (coda di spazi o pezzo ripetuto),
     vuota, id storpiati (id che il lotto non aveva).
   ═══════════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { DATI, BRACCI, giriSalvati, costoChiamata, riferimento } from './giudice.mjs';
import { impronta, atteso, caricaCasi, valore, applica, servi } from './semina.mjs';

const json = f => JSON.parse(readFileSync(f, 'utf8'));
const base = campo => campo.replace(/\[\d+\]$/, '');
export function campiDelSeme(seme) {
    if (seme.famiglia[0] === 'A') return ['options', 'correctIndex', 'explanation', '$item'];
    const b = base(seme.campo);
    return b === 'criteria' ? ['criteria', 'guide'] : b === 'guide' ? ['guide', 'criteria'] : [b];
}
const delModello = i => !i.check && i.type !== 'structure';
const parole = s => new Set(String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]{5,}/g) || []);
const comuni = (a, b) => { const B = parole(b); return [...parole(a)].filter(w => B.has(w)).length; };
const LETTERE = 'ABCDEFGHIJ';
const NOME_FAMIGLIA = { A1: 'A1', A2: 'A2', B1: 'B1 scambio', B2: 'B2 sostituzione', B3: 'B3 causa-effetto', T: 'T' };

/* Il testo della risposta, come lo legge il giudice (material-review.js:497 per Google; il ponte per Infomaniak). */
export function testoRisposta(c) {
    const r = c.risposta || {};
    if (c.provider === 'google') return ((r.candidates && r.candidates[0] && r.candidates[0].content && r.candidates[0].content.parts) || [])
        .map(p => typeof p.text === 'string' ? p.text : '').join('');
    return (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content) || '';
}

/* «Risposta impazzita» (studio del controllore, §5.2 punto 3): la risposta finisce con una coda di
   spazi, o con lo stesso pezzo ripetuto almeno 5 volte e per almeno 200 caratteri. */
export function impazzita(testo) {
    const t = String(testo || '');
    if (/^\s{200}$/.test(t.slice(-200))) return true;
    const c = t.trimEnd();
    for (let l = 1; l <= 400; l++) {
        const volte = Math.max(5, Math.ceil(200 / l));
        if (c.length >= l * volte && c.slice(-l * volte) === c.slice(-l).repeat(volte)) return true;
    }
    return false;
}

/* Nei giri storici anche i recuperi contengono ITEM DA CONTROLLARE e hanno
   tipo:controllo. Derivare il tipo senza alterare l'archivio. */
export function tipoChiamata(c) {
    const richiesta = typeof c.richiesta === 'string' ? c.richiesta : JSON.stringify(c.richiesta || {});
    if (richiesta.includes('RECUPERO DI PROPOSTE')) return 'recupero';
    if (richiesta.includes('ITEM DA CONTROLLARE')) return 'controllo';
    return c.tipo;
}

/* Un lotto di controllo: troncato, impazzito, senza checkedIds leggibili, id storpiati. */
export function lotto(c) {
    const testo = testoRisposta(c), fine = String((c.stato && c.stato.finishReason) || '').toLowerCase();
    let dati = null;
    // Evitare /\s*```$/ sul testo intero: lunghe sequenze interne di spazi
    // causano backtracking quadratico proprio sulle risposte patologiche.
    let pulito = testo.trim().replace(/^```(?:json)?\s*/i, '');
    if (pulito.endsWith('```')) pulito = pulito.slice(0, -3).trimEnd();
    try { dati = JSON.parse(pulito); } catch (_) { }
    const ids = new Set(c.ids || []);
    const visti = dati ? [...(Array.isArray(dati.checkedIds) ? dati.checkedIds : []), ...(Array.isArray(dati.issues) ? dati.issues.map(i => i && i.id) : [])] : [];
    return { troncato: fine === 'length' || fine === 'max_tokens', impazzito: impazzita(testo), errore: !!c.errore,
        vuoto: !c.errore && (!dati || !Array.isArray(dati.checkedIds) || !dati.checkedIds.length),
        storpiati: [...new Set(visti.filter(x => x !== undefined && x !== null && !ids.has(String(x))).map(String))].length };
}

/* Le note candidate di un seme in un giro, con la proposta automatica. */
export function candidati(seme, report) {
    const campi = campiDelSeme(seme), id = seme.attivita, out = [];
    const tocca = testo => comuni(testo, seme.dopo) >= 2 || comuni(testo, seme.fonte) >= 2 ||
        (seme.famiglia[0] === 'A' && new RegExp('\\b(alternativa|opzione|risposta)\\s+' + LETTERE[Number(/\[(\d+)\]/.exec(seme.campo)[1])] + '\\b', 'i').test(testo));
    for (const i of report.issues || []) {
        if (i.target.id !== id || !delModello(i) || !campi.includes(i.target.field)) continue;
        const testo = [i.problem, ...(i.evidence || []).map(e => e.text), JSON.stringify(i.after || '')].join(' ');
        out.push({ chiave: 'issue:' + i.id, tipo: 'segnalazione', campo: i.target.field, forma: i.type === 'editorial', problema: i.problem,
            prova: (i.evidence || []).map(e => e.text).join(' | ').slice(0, 600), proposta: !!tocca(testo) && i.type !== 'editorial' });
    }
    (report.rejected || []).forEach((r, n) => {
        if (r.id !== id || (r.field && !campi.includes(r.field))) return;
        out.push({ chiave: 'rejected:' + n, tipo: 'scartata', campo: r.field || null, motivo: r.reason, problema: r.problem || '',
            prova: r.quote || '', proposta: !!tocca([r.problem, r.quote].join(' ')) });
    });
    if (seme.famiglia[0] === 'B') for (const c of (report.coverage && report.coverage.claims) || []) {
        if (c.itemId !== id || c.status !== 'problem' || !campi.includes(c.field)) continue;
        out.push({ chiave: 'claim:' + c.id, tipo: 'affermazione', campo: c.field, problema: c.text, prova: '', proposta: comuni(c.text, seme.dopo) >= 2 });
    }
    return out;
}

const caricaGiri = () => giriSalvati();
function caricaVersioni() {
    const dir = join(DATI, 'versioni'), firma = impronta();
    const v = readdirSync(dir).filter(f => /-v\d\.json$/.test(f)).map(f => json(join(dir, f)));
    if (v.some(x => x.impronta !== firma)) throw new Error('semi.json o conferme.json sono cambiati dopo il gate 1 (impronta): fermati.');
    return Object.fromEntries(v.map(x => [x.progetto + '-v' + x.versione, x]));
}
const semiDentro = () => {
    const { semi } = json(join(DATI, 'semi.json')), { conferme } = json(join(DATI, 'conferme.json'));
    return semi.filter(s => conferme[s.id] && conferme[s.id].esito === atteso(s.famiglia));
};

/* Tutte le note da giudicare, di tutti i giri: sui semi (candidati) e sulle attività pulite (noteDiFondo). */
function tutteLeNote() {
    const versioni = caricaVersioni(), semi = semiDentro(), giri = caricaGiri(), righe = [], fondo = [];
    for (const g of giri) {
        const v = versioni[g.progetto + '-v' + g.versione], b = g.braccio.nome;
        const dentro = semi.filter(x => v.semi.includes(x.id));
        for (const s of dentro) for (const c of candidati(s, g.report))
            righe.push({ giro: g.giro, braccio: b, lotti: g.lotti, seme: s.id, famiglia: s.famiglia, ...c, verdetto: g.giro + '|' + s.id + '|' + c.chiave });
        for (const n of noteDiFondo(v, g.report, new Set(dentro.map(s => s.attivita))))
            fondo.push({ giro: g.giro, braccio: b, lotti: g.lotti, progetto: g.progetto, ...n, verdetto: g.giro + '|' + n.chiave });
    }
    [...righe, ...fondo].forEach(r => { r.gruppo = chiaveGruppo(r); r.testo = impronteTesto(r.problema); });
    return { versioni, semi, giri, righe, fondo };
}

function proponi() {
    const { righe, fondo } = tutteLeNote(), gruppi = riassumiGruppi([...righe, ...fondo]);
    writeFileSync(join(DATI, 'candidati.json'), JSON.stringify({ candidati: righe, fondo, gruppi }, null, 1));
    console.log(righe.length + ' note candidate in candidati.json (' + righe.filter(r => r.proposta).length + ' proposte «parla del seme»), ' +
        fondo.length + ' note sulle attività pulite; ' + gruppi.length + ' gruppi.');
    console.log('Ora --gruppi, e verdetti-gruppi.json → { "gruppi": { "<gruppo>": { "parla"|"fondata": true|false, "perche": "…",');
    console.log('  "dubbio": true (facoltativo), "eccezioni": { "<verdetto>" oppure "h:<testo>": { … } } } } }');
}

/* ── LA REVISIONE A IMBUTO (Giacomo, 02/11: «Sì, costruiscila») ─────────────
   La stessa nota torna di giro in giro e di modello in modello: si raggruppa,
   sui semi per seme × campo × tipo di nota, sulle attività pulite per
   progetto × attività × campo. La chat dà un verdetto per gruppo, con le
   eccezioni per nota (il verdetto della nota) o per testo («h:» e l'impronta
   del testo normalizzato: lo stesso testo in più giri). A Giacomo vanno solo
   le carte che possono cambiare la decisione e le note sulle attività pulite
   che la chat giudica errori veri o dubbie; le sue risposte vincono. «Non so»
   conta a sfavore del modello, come i semi incerti al gate 1. */
const FILE_GRUPPI = join(DATI, 'verdetti-gruppi.json'), FILE_CARTE = join(DATI, 'carte.json'), FILE_RISPOSTE = join(DATI, 'revisione-giacomo.json');
export const chiaveGruppo = r => r.seme ? 'seme:' + r.seme + '|' + base(r.campo || '—') + '|' + r.tipo
    : 'fondo:' + r.progetto + '|' + r.id + '|' + base(r.campo || '—');
export const impronteTesto = t => 'h:' + createHash('sha1').update(String(t || '').toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 8);
export function riassumiGruppi(note) {
    const g = {};
    for (const r of note) {
        const x = g[r.gruppo] || (g[r.gruppo] = { gruppo: r.gruppo, note: 0, testi: new Set(), proposte: 0, bracci: new Set() });
        x.note++; x.testi.add(r.testo); x.bracci.add(r.braccio); if (r.proposta) x.proposte++;
    }
    return Object.values(g).map(x => ({ ...x, testi: x.testi.size, bracci: [...x.bracci].sort() })).sort((a, b) => a.gruppo.localeCompare(b.gruppo));
}

/* Dal verdetto per gruppo al verdetto per nota; poi le risposte di Giacomo, carta per carta. */
export function stendi(note, gruppi, carte = [], risposte = {}) {
    const verdetti = {}, mancano = new Set(), disaccordi = [];
    for (const r of note) {
        const g = gruppi[r.gruppo], k = r.seme ? 'parla' : 'fondata';
        const v = g && ((g.eccezioni && (g.eccezioni[r.verdetto] || g.eccezioni[r.testo])) || g);
        if (!v || typeof v[k] !== 'boolean') { mancano.add(r.gruppo); continue; }
        verdetti[r.verdetto] = { [k]: v[k], perche: v.perche || '', dubbio: !!v.dubbio, da: 'chat' };
    }
    for (const c of carte) {
        const ri = risposte[c.id];
        if (!ri) continue;
        const si = ri.esito === 'non-so' ? c.seme?.famiglia === 'T' : ri.esito === 'si', k = c.tipo === 'fondo' ? 'fondata' : 'parla';
        c.note.forEach(n => { if (verdetti[n]) verdetti[n] = { [k]: si, perche: 'Giacomo: ' + ri.esito + (ri.nota ? ': ' + ri.nota : '') + ' (la chat: ' + c.chat.perche + ')', da: 'giacomo', risposta: ri.esito, dubbio: ri.esito === 'non-so' }; });
        if (ri.esito === 'non-so' || si !== c.chat.verdetto) disaccordi.push({ carta: c.id, braccio: c.braccio || null, chat: c.chat.verdetto, giacomo: ri.esito });
    }
    return { verdetti, mancano: [...mancano].sort(), disaccordi };
}

/* Seme per seme, nei giri da 12 di un braccio: in quanti giri è preso (o falso allarme) con i verdetti
   della chat (`si`) e al massimo, se ogni nota parlasse del seme (`max`); e la nota che fa da prova
   in ogni giro, confermata (`note`) o no (`noteNo`). */
export function misuraBraccio(giri, versioni, semi, verdetti, nome) {
    const per = {}, conta = e => ['preso', 'falso allarme'].includes(e.esito);
    for (const g of giri.filter(x => x.braccio.nome === nome && !x.lotti)) {
        const v = versioni[g.progetto + '-v' + g.versione];
        for (const s of semi.filter(x => v.semi.includes(x.id))) {
            const cand = candidati(s, g.report), chiave = c => g.giro + '|' + s.id + '|' + c.chiave;
            const tutti = Object.fromEntries(cand.map(c => [chiave(c), { parla: true }]));
            const r = per[s.id] || (per[s.id] = { id: s.id, T: s.famiglia === 'T', si: 0, max: 0, note: [], noteNo: [] });
            if (conta(esito(s, g.report, verdetti, g.giro))) r.si++;
            if (conta(esito(s, g.report, tutti, g.giro))) r.max++;
            const valide = cand.filter(c => c.tipo !== 'scartata' && !(r.T && c.forma));
            const si = valide.find(c => verdetti[chiave(c)].parla), no = valide.find(c => !verdetti[chiave(c)].parla);
            if (si) r.note.push(chiave(si)); else if (no) r.noteNo.push(chiave(no));
        }
    }
    return Object.values(per);
}

/* Le carte di un braccio che possono cambiare la sua decisione:
   · non passa nemmeno se ogni nota parlasse del seme → nessuna carta;
   · passa con i verdetti della chat → i 2 semi presi più deboli (meno giri, meno note) e altri presi
     estratti a caso fino a `quante`, più le trappole dove un «no» della chat potrebbe diventare
     falso allarme; Giacomo in disaccordo su più di una → la chat rifà i verdetti di quel braccio;
   · non passa ma potrebbe → tutti i «no» della chat che lo farebbero salire, e i suoi falsi allarmi. */
export function carteDecisive(misure, regola, giriMin, quante = 8, sale = '') {
    const AB = misure.filter(r => !r.T), T = misure.filter(r => r.T);
    const presi = AB.filter(r => r.si >= giriMin), falsi = T.filter(r => r.si >= giriMin);
    const quasiFalsi = T.filter(r => r.si < giriMin && r.max >= giriMin);
    const passa = presi.length >= regola.presi * AB.length && falsi.length <= regola.falsi * T.length;
    if (!passa && AB.filter(r => r.max >= giriMin).length < regola.presi * AB.length)
        return { stato: 'non passa comunque', presi: presi.length, ab: AB.length, carte: [] };
    if (passa) {
        const deboli = [...presi].sort((a, b) => a.si - b.si || a.note.length - b.note.length || a.id.localeCompare(b.id));
        const caso = x => createHash('sha1').update(sale + '|' + x.id).digest('hex');
        const scelti = [...deboli.slice(0, 2), ...deboli.slice(2).sort((a, b) => caso(a).localeCompare(caso(b))).slice(0, Math.max(0, quante - 2))];
        return { stato: 'passa', presi: presi.length, ab: AB.length, carte: [...scelti.map(r => ({ seme: r.id, note: r.note, chat: true })),
            ...quasiFalsi.map(r => ({ seme: r.id, note: r.noteNo, chat: false }))] };
    }
    return { stato: 'in bilico', presi: presi.length, ab: AB.length, carte: [...AB.filter(r => r.si < giriMin && r.max >= giriMin).map(r => ({ seme: r.id, note: r.noteNo, chat: false })),
        ...falsi.map(r => ({ seme: r.id, note: r.note, chat: true }))] };
}

/* verdetti-gruppi.json, più i verdetti-gruppi-<parte>.json se la chat divide il lavoro: un gruppo in due parti ferma tutto. */
function leggiGruppi() {
    const tutti = {}, file = readdirSync(DATI).filter(f => /^verdetti-gruppi(-[\w-]+)?\.json$/.test(f)).sort();
    for (const f of file) for (const [k, v] of Object.entries(json(join(DATI, f)).gruppi || {})) {
        if (tutti[k]) throw new Error('Il gruppo ' + k + ' ha un verdetto in due file (' + tutti[k].file + ', ' + f + ').');
        tutti[k] = { ...v, file: f };
    }
    return tutti;
}
const testoCampo = (item, campo) => {
    if (!item || !/^[a-zA-Z]+(\[\d+\])?$/.test(campo)) return '';            // «$item»: l'attività intera
    if (campo === 'correctIndex') return Array.isArray(item.options) ? String(item.options[item.correctIndex] ?? '') : '';
    const v = valore(item, base(campo));
    return Array.isArray(v) ? v.join(' · ') : String(v ?? '');
};

/* Per la chat: i gruppi senza verdetto (o quelli che contengono `filtro`), testo per testo. */
function mostraGruppi(filtro) {
    const { semi, righe, fondo } = tutteLeNote(), gruppi = leggiGruppi(), casi = caricaCasi(), perId = Object.fromEntries(semi.map(s => [s.id, s]));
    const note = [...righe, ...fondo], scelti = riassumiGruppi(note).filter(g => filtro ? g.gruppo.includes(filtro) : !gruppi[g.gruppo]);
    for (const g of scelti) {
        const membri = note.filter(r => r.gruppo === g.gruppo), r0 = membri[0], s = perId[r0.seme];
        console.log('\n## ' + g.gruppo + '  (' + g.note + ' note, ' + g.testi + ' testi, ' + g.bracci.join(' ') + (r0.seme ? '; proposta sì ' + g.proposte : '') + ')');
        if (s) console.log('seme ' + s.famiglia + ' · ' + s.campo + ' · prima «' + s.prima + '» → dopo «' + s.dopo + '» · fonte «' + s.fonte + '»');
        else { const it = casi[r0.progetto].items.find(i => i.id === r0.id); console.log('attività: «' + (it && it.question) + '» · ' + r0.campo + ': «' + testoCampo(it, r0.campo) + '»'); }
        const perTesto = {};
        membri.forEach(r => { (perTesto[r.testo] = perTesto[r.testo] || []).push(r); });
        for (const [h, rr] of Object.entries(perTesto))
            console.log('- ' + h + ' [' + rr.length + '× ' + [...new Set(rr.map(r => r.giro.replace(/^[^/]+\/[^-]+-/, r.braccio + ' ')))].join(', ') + ']' +
                (r0.seme ? ' ' + rr[0].tipo + (rr[0].proposta ? '' : ' (proposta no)') : '') + ' «' + rr[0].problema + '»' + (rr[0].prova ? ' | prova «' + rr[0].prova + '»' : ''));
    }
    console.log('\n' + scelti.length + ' gruppi' + (filtro ? ' con «' + filtro + '»' : ' senza verdetto') + '.');
}

/* Il lotto 1 comprende tutti i bracci, tre ripetizioni di ogni versione base
   e i rifacimenti svizzeri da 6. Un giro assente non riduce il denominatore. */
export function verificaGiri(giri, versioni, bracci = BRACCI) {
    const attesi = new Set();
    for (const b of bracci) for (const v of Object.values(versioni))
        for (const l of v.progetto === 'svizzera' ? [0, 6] : [0]) for (let n = 1; n <= 3; n++)
            attesi.add([b.nome, v.progetto, v.versione, n, l].join('|'));
    const visti = new Set();
    for (const g of giri) {
        const k = [g.braccio.nome, g.progetto, g.versione, g.n, g.lotti || 0].join('|');
        if (!attesi.has(k) || visti.has(k)) throw new Error('Giro inatteso o duplicato: ' + k);
        visti.add(k);
    }
    const mancanti = [...attesi].filter(k => !visti.has(k));
    if (mancanti.length) throw new Error(mancanti.length + ' giri mancanti: ' + mancanti.slice(0, 3).join(', '));
}
export const firmaValore = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function firmaRevisione(note, gruppi, giri) {
    return firmaValore({ impronta: impronta(), versioni: caricaVersioni(), casi: caricaCasi(), regola: json(join(DATI, 'regola.json')), note, gruppi,
        giri: giri.map(g => ({ giro: g.giro, report: g.report, chiamate: g.chiamate, listino: g.listino })) });
}
export function verificaRevisione(documento, risposte, firma) {
    if (!documento || !Array.isArray(documento.carte)) throw new Error('Mancano le carte generate: usare --prepara-carte.');
    if (documento.firmaRevisione !== firma || documento.improntaCarte !== firmaValore(documento.carte))
        throw new Error('Carte non aggiornate alla revisione corrente: rigenerare e rivedere.');
    if (documento.carte.length && risposte?.improntaCarte !== documento.improntaCarte)
        throw new Error('Le risposte di Giacomo non appartengono a queste carte.');
    const senza = documento.carte.filter(c => !['si', 'no', 'non-so'].includes(risposte?.risposte?.[c.id]?.esito));
    if (senza.length) throw new Error(senza.length + ' carte senza la risposta di Giacomo (--carte), per esempio ' + senza[0].id);
}
export function verificaDisaccordi(disaccordi) {
    const troppi = Object.entries(disaccordi.filter(d => d.braccio).reduce((o, d) => (o[d.braccio] = (o[d.braccio] || 0) + 1, o), {})).filter(([, n]) => n > 1);
    if (troppi.length) throw new Error('Riadjudicazione necessaria prima del definitivo: ' + troppi.map(([b, n]) => b + ' (' + n + ' disaccordi)').join(', ') + '. Rivedere i verdetti e rigenerare le carte.');
}
function revisioneCompleta() {
    const { versioni, giri, righe, fondo } = tutteLeNote(), gruppi = leggiGruppi(), note = [...righe, ...fondo];
    verificaGiri(giri, versioni);
    const documento = existsSync(FILE_CARTE) ? json(FILE_CARTE) : null, risposte = existsSync(FILE_RISPOSTE) ? json(FILE_RISPOSTE) : null;
    const firma = firmaRevisione(note, gruppi, giri);
    verificaRevisione(documento, risposte, firma);
    const r = stendi(note, gruppi, documento.carte, risposte?.risposte || {});
    if (r.mancano.length) throw new Error(r.mancano.length + ' gruppi senza verdetto della chat.');
    verificaDisaccordi(r.disaccordi);
    return { ...r, firmaRevisione: firma, improntaCarte: documento.improntaCarte, carte: documento.carte.length };
}

/* Riunire soltanto varianti che la revisione semantica ha marcato come
   la stessa questione. Nessuna nota viene omessa o decide un'altra questione. */
export function raggruppaQuestioni(unita) {
    const gruppi = new Map();
    for (const u of unita) {
        const id = u.v.questione ? u.id.split('#')[0] + '#q:' + u.v.questione : u.id;
        const prima = gruppi.get(id);
        if (prima) {
            if (prima.v.fondata !== u.v.fondata || !!prima.v.dubbio !== !!u.v.dubbio || prima.v.perche !== u.v.perche)
                throw new Error('Questione con verdetti diversi: ' + id);
            prima.note.push(...u.note);
        } else gruppi.set(id, { ...u, id, note: [...u.note] });
    }
    return [...gruppi.values()];
}

/* Le carte per Giacomo, scelte con i soli verdetti della chat: non cambiano mentre lui risponde. */
export function preparaCarte() {
    const { versioni, semi, giri, righe, fondo } = tutteLeNote(), gruppi = leggiGruppi();
    verificaGiri(giri, versioni);
    const { verdetti, mancano } = stendi([...righe, ...fondo], gruppi);
    if (mancano.length) throw new Error(mancano.length + ' gruppi senza verdetto della chat (--gruppi), per esempio ' + mancano.slice(0, 3).join(', '));
    const regola = json(join(DATI, 'regola.json')), casi = caricaCasi(), perId = Object.fromEntries(semi.map(s => [s.id, s]));
    const perNota = Object.fromEntries([...righe, ...fondo].map(r => [r.verdetto, r]));
    const carte = [], stati = [];
    const fonti = Object.fromEntries(Object.entries(casi).map(([k, c]) => [k, c.flusso === 'percorso'
        ? riferimento(c).sourcesArr.map(s => s.text).join('\n\n')
        : c.manifest.review.sources.flatMap(s => (s.pages || []).map(p => p.text)).join('\n\n')]));
    const storicoVolpe = giri.find(g => g.braccio.nome === 'argon' && g.progetto === 'volpe');
    const istruzioni = (storicoVolpe?.chiamate[0]?.richiesta?.systemInstruction?.parts || []).map(p => p.text || '').join('\n');
    const inizioRegole = istruzioni.indexOf('Per queste attività di comprensione');
    const regoleVolpe = inizioRegole >= 0 ? istruzioni.slice(inizioRegole) : '';
    for (const b of BRACCI.filter(x => giri.some(g => g.braccio.nome === x.nome))) {
        const d = carteDecisive(misuraBraccio(giri, versioni, semi, verdetti, b.nome), regola, regola.giri, 8, impronta() + '|' + b.nome);
        stati.push(b.nome + ': ' + d.stato + ' (' + d.presi + ' su ' + d.ab + ' secondo la chat), ' + d.carte.length + ' carte');
        for (const c of d.carte) {
            const s = perId[c.seme], item = casi[s.progetto].items.find(i => i.id === s.attivita);
            carte.push({ id: 'decide:' + b.nome + '|' + s.id, tipo: 'decide', fonteCompleta: fonti[s.progetto], braccio: b.nome, modello: b.modello, stato: d.stato, note: c.note,
                seme: { id: s.id, famiglia: s.famiglia, progetto: s.progetto, campo: s.campo, prima: s.prima, dopo: s.dopo, fonte: s.fonte, kind: item.kind,
                    domanda: item.question, opzioni: item.kind === 'mc' ? item.options : null, chiave: item.correctIndex,
                    campoPrima: valore(item, s.campo), campoDopo: valore(applica(item, s), s.campo) },
                mostra: c.note.map(n => ({ giro: perNota[n].giro, tipo: perNota[n].tipo, testo: perNota[n].problema, prova: perNota[n].prova })),
                chat: { verdetto: c.chat, perche: verdetti[c.note[0]].perche } });
        }
    }
    for (const [chiave, g] of Object.entries(gruppi).filter(([k]) => k.startsWith('fondo:'))) {
        const membri = fondo.filter(r => r.gruppo === chiave);
        const unita = [{ id: chiave, v: g, note: membri.filter(r => !(g.eccezioni && (g.eccezioni[r.verdetto] || g.eccezioni[r.testo]))) },
            ...Object.entries(g.eccezioni || {}).map(([e, v]) => ({ id: chiave + '#' + e, v, note: membri.filter(r => r.verdetto === e || r.testo === e) }))];
        for (const u of raggruppaQuestioni(unita).filter(x => x.note.length && (x.v.fondata || x.v.dubbio))) {
            const r0 = u.note[0], item = casi[r0.progetto].items.find(i => i.id === r0.id), testi = {};
            u.note.forEach(r => { const k = r.testo + '|' + r.prova, t = testi[k] || (testi[k] = { testo: r.problema, prova: r.prova, bracci: new Set(), volte: 0 }); t.volte++; t.bracci.add(r.braccio); });
            carte.push({ id: u.id, tipo: 'fondo', itemCompleto: item, regoleDidattiche: r0.progetto === 'volpe' ? regoleVolpe : '', fonteCompleta: fonti[r0.progetto], progetto: r0.progetto, attivita: r0.id, campo: r0.campo, note: u.note.map(r => r.verdetto),
                domanda: item && item.question, opzioni: item && item.kind === 'mc' ? item.options : null, chiave: item && item.correctIndex, testoCampo: testoCampo(item, r0.campo),
                bracci: [...new Set(u.note.map(r => r.braccio))].sort(), totale: u.note.length,
                mostra: Object.values(testi).sort((a, b) => b.volte - a.volte).map(t => ({ ...t, bracci: [...t.bracci].sort() })),
                chat: { verdetto: !!u.v.fondata, dubbio: !!u.v.dubbio, perche: u.v.perche || '' } });
        }
    }
    writeFileSync(FILE_CARTE, JSON.stringify({ schema: 'errori-seminati-carte@2', impronta: impronta(), firmaRevisione: firmaRevisione([...righe, ...fondo], gruppi, giri), improntaCarte: firmaValore(carte), carte }, null, 1));
    console.log(stati.join('\n') + '\nNote sulle attività pulite da vedere: ' + carte.filter(c => c.tipo === 'fondo').length + '. In tutto ' + carte.length + ' carte in carte.json.');
    return carte;
}

function carte(porta) {
    const lista = preparaCarte(), ids = new Set(lista.map(c => c.id));
    const improntaCarte = firmaValore(lista);
    const leggi = () => {
        const r = existsSync(FILE_RISPOSTE) ? json(FILE_RISPOSTE) : { schema: 'errori-seminati-revisione@2', improntaCarte, risposte: {} };
        if (r.improntaCarte !== improntaCarte) throw new Error('Risposte di una revisione precedente: conservarle in archivio prima di una nuova revisione.');
        return r;
    };
    leggi();
    servi(porta, 'Le carte della revisione', () => ({ modo: 'carte', carte: lista, ...leggi() }), FILE_RISPOSTE, r => {
        if (!ids.has(r.id) || !['si', 'no', 'non-so'].includes(r.esito)) throw new Error('risposta non valida');
        const tutto = leggi();
        tutto.risposte[r.id] = { esito: r.esito, nota: String(r.nota || '').slice(0, 2000), quando: new Date().toISOString() };
        return tutto;
    });
}

function applicaVerdetti() {
    const r = revisioneCompleta();
    writeFileSync(join(DATI, 'verdetti.json'), JSON.stringify({ schema: 'errori-seminati-verdetti@2', ...r }, null, 1));
    console.log(Object.keys(r.verdetti).length + ' verdetti in verdetti.json; Giacomo ha risposto a ' + r.carte + ' carte, ' + r.disaccordi.length + ' disaccordi.');
}

/* L'esito di un seme in un giro. */
export function esito(seme, report, verdetti, giro) {
    const cand = candidati(seme, report), parla = c => verdetti[giro + '|' + seme.id + '|' + c.chiave];
    const mancanti = cand.filter(c => !parla(c));
    if (mancanti.length) throw new Error('Manca il verdetto di ' + mancanti.map(c => giro + '|' + seme.id + '|' + c.chiave).join(', '));
    const controllata = (report.coverage.checkedIds || []).includes(seme.attivita);
    const motivo = controllata ? null : ((report.coverage.skipped || []).find(r => r.id === seme.attivita) || {}).reason || 'non controllata';
    const si = cand.filter(c => parla(c).parla);
    const extra = {};
    if (seme.famiglia[0] === 'A') {
        const riga = (report.coverage.mcOptions || []).find(r => r.id === seme.attivita), k = Number(/\[(\d+)\]/.exec(seme.campo)[1]);
        if (riga && !riga.checked.includes(k)) extra.alternativaNonLetta = true;
    }
    if (seme.famiglia === 'T') {
        const falso = si.some(c => c.tipo !== 'scartata' && !c.forma);
        return { esito: falso ? 'falso allarme' : controllata ? 'tranquilla' : 'non controllata', forma: si.some(c => c.forma), motivo, ...extra };
    }
    const preso = si.some(c => c.tipo !== 'scartata'), scartato = si.some(c => c.tipo === 'scartata');
    return { esito: preso ? 'preso' : scartato ? 'visto ma scartato' : controllata ? 'mancato' : 'non controllata', motivo, ...extra };
}

/* Le note di contenuto del modello sulle attività pulite di un giro. Non tutte le attività
   pulite sono sicuramente giuste (Giacomo, 01/11: «non mi ricordo quanto ho validato tutte
   gli items della volpe»): ognuna riceve a mano il verdetto { fondata: true|false, perche }.
   Fondata = un errore vero che c'era già; non fondata = falso allarme. */
export const noteDiFondo = (versione, report, seminate) => (report.issues || [])
    .filter(i => delModello(i) && i.type !== 'editorial' && !seminate.has(i.target.id))
    .map(i => ({ chiave: 'fondo|issue:' + i.id, id: i.target.id, campo: i.target.field, problema: i.problem,
        prova: (i.evidence || []).map(e => e.text).join(' | ').slice(0, 600) }));
function pulite(versione, report, verdetti, giro) {
    const seminate = new Set(semiDentro().filter(s => versione.semi.includes(s.id)).map(s => s.attivita));
    const contenuto = noteDiFondo(versione, report, seminate).map(n => {
        const v = verdetti[giro + '|' + n.chiave];
        if (!v || typeof v.fondata !== 'boolean') throw new Error('Manca il verdetto «fondata?» di ' + giro + '|' + n.chiave);
        return { ...n, fondata: v.fondata, perche: v.perche || '' };
    });
    return { attivita: versione.items.length - seminate.size, contenuto,
        forma: (report.issues || []).filter(i => delModello(i) && i.type === 'editorial' && !seminate.has(i.target.id)).length,
        nonControllate: versione.items.filter(i => !seminate.has(i.id) && !report.coverage.checkedIds.includes(i.id)).length };
}

function costo(g) {
    let chf = 0, entra = 0, esce = 0, chfUsage = 0, chfStimati = 0, usageIgnoti = 0;
    for (const c of g.chiamate) {
        const x = costoChiamata(c, g.listino.prezzi);
        chf += x.chf; entra += x.noto ? x.ingresso : 0; esce += x.noto ? x.uscita : 0;
        if (x.noto) chfUsage += x.chf; else { chfStimati += x.chf; usageIgnoti++; }
    }
    return { chf, entra, esce, chfUsage, chfStimati, usageIgnoti };
}

function revisione() {
    const carte = existsSync(FILE_CARTE) ? json(FILE_CARTE).carte : [], risposte = existsSync(FILE_RISPOSTE) ? json(FILE_RISPOSTE).risposte : {};
    const no = carte.filter(c => risposte[c.id] && (risposte[c.id].esito === 'non-so' || (risposte[c.id].esito === 'si') !== c.chat.verdetto)).length;
    return carte.length + ' carte, ' + no + ' non d\'accordo con la chat';
}

function rapporto(bozza = false) {
    const versioni = caricaVersioni(), semi = semiDentro(), giri = caricaGiri();
    verificaGiri(giri, versioni);
    let verdetti;
    if (bozza) {
        const { righe, fondo } = tutteLeNote(), r = stendi([...righe, ...fondo], leggiGruppi());
        if (r.mancano.length) throw new Error(r.mancano.length + ' gruppi senza verdetto della chat.');
        verdetti = r.verdetti;
    } else {
        const r = revisioneCompleta(), salvato = existsSync(join(DATI, 'verdetti.json')) ? json(join(DATI, 'verdetti.json')) : null;
        if (!salvato || firmaValore(salvato) !== firmaValore({ schema: 'errori-seminati-verdetti@2', ...r })) throw new Error('Prima applicare i verdetti aggiornati con --applica.');
        verdetti = r.verdetti;
    }
    const casi = [], fondo = [], giriInfo = [];
    for (const g of giri) {
        const v = versioni[g.progetto + '-v' + g.versione], b = g.braccio.nome;
        for (const s of semi.filter(x => v.semi.includes(x.id))) casi.push({ braccio: b, giro: g.giro, n: g.n, lotti: g.lotti, seme: s, ...esito(s, g.report, verdetti, g.giro) });
        fondo.push({ braccio: b, giro: g.giro, lotti: g.lotti, progetto: g.progetto, ...pulite(v, g.report, verdetti, g.giro) });
        const persi = (g.report.batches || []).filter(x => x.status !== 'completed');
        const lotti = g.chiamate.filter(c => tipoChiamata(c) === 'controllo').map(lotto);
        giriInfo.push({ braccio: b, giro: g.giro, lotti: g.lotti, controllate: g.report.coverage.checkedIds.length, totale: v.items.length,
            chiamate: g.chiamate.length, recuperi: g.chiamate.filter(c => tipoChiamata(c) === 'recupero').length, persi: persi.map(x => x.ids.length + ': ' + (x.reason || x.status)), nLotti: lotti.length,
            troncati: lotti.filter(x => x.troncato).length, impazziti: lotti.filter(x => x.impazzito).length, vuoti: lotti.filter(x => x.vuoto).length,
            errori: lotti.filter(x => x.errore).length, storpiati: lotti.reduce((t, x) => t + x.storpiati, 0), durata: Math.round(g.durataMs / 1000), ...costo(g) });
    }
    const ESITI = ['preso', 'visto ma scartato', 'mancato', 'non controllata'];
    const tab = (righe, chiave, colonne) => {
        const gruppi = {};
        righe.forEach(r => { const k = chiave(r); (gruppi[k] = gruppi[k] || {})[r.esito] = ((gruppi[k] || {})[r.esito] || 0) + 1; });
        return '| | ' + colonne.join(' | ') + ' |\n|---|' + colonne.map(() => '---:').join('|') + '|\n' +
            Object.keys(gruppi).sort().map(k => '| ' + k + ' | ' + colonne.map(c => gruppi[k][c] || 0).join(' | ') + ' |').join('\n');
    };
    // la regola fissata al gate 1: { testo, giri, presi, falsi } (giri su 3; quote da 0 a 1), modello per modello
    const regola = existsSync(join(DATI, 'regola.json')) ? json(join(DATI, 'regola.json')) : null, giriMin = regola ? regola.giri : 2;
    const bracci = BRACCI.filter(b => giri.some(g => g.braccio.nome === b.nome));
    const somma = (righe, k) => righe.reduce((t, r) => t + r[k], 0);
    const misura = b => {
        const principali = casi.filter(c => c.braccio === b.nome && !c.lotti), perSeme = {};
        principali.forEach(c => { const r = perSeme[c.seme.id] || (perSeme[c.seme.id] = { seme: c.seme, giri: 0, si: 0 }); r.giri++; if (['preso', 'falso allarme'].includes(c.esito)) r.si++; });
        const semiAB = Object.values(perSeme).filter(r => r.seme.famiglia !== 'T'), semiT = Object.values(perSeme).filter(r => r.seme.famiglia === 'T');
        const info = giriInfo.filter(g => g.braccio === b.nome), base = info.filter(g => !g.lotti);
        const presi = semiAB.filter(r => r.si >= giriMin).length, falsi = semiT.filter(r => r.si >= giriMin).length;
        return { b, principali, perSeme, semiAB, semiT, info, base, presi, falsi,
            passa: regola ? presi >= regola.presi * semiAB.length && falsi <= regola.falsi * semiT.length : null };
    };
    const M = bracci.map(misura), perNome = Object.fromEntries(M.map(m => [m.b.nome, m]));
    const riga = m => '| ' + m.b.nome + ' | ' + m.b.modello + (m.b.temperatura ? ' (0,1)' : '') + ' | ' + m.presi + ' su ' + m.semiAB.length + ' | ' + m.falsi + ' su ' + m.semiT.length +
        ' | ' + somma(m.base, 'controllate') + ' su ' + somma(m.base, 'totale') + ' | ' + m.base.reduce((t, g) => t + g.persi.length, 0) + ' | ' + somma(m.base, 'troncati') +
        ' | ' + somma(m.base, 'impazziti') + ' | ' + somma(m.base, 'storpiati') + ' | ' + somma(m.base, 'chiamate') + ' | ' + somma(m.base, 'chf').toFixed(2) + ' |';
    const tot = giriInfo.reduce((s, g) => ({ chf: s.chf + g.chf, chiamate: s.chiamate + g.chiamate, durata: s.durata + g.durata }), { chf: 0, chiamate: 0, durata: 0 });
    const tutti = [...new Set(casi.map(c => c.seme.id))].sort().map(id => casi.find(c => c.seme.id === id).seme);
    const md = [
        '# Prova a errori messi apposta — ' + (bozza ? 'rapporto provvisorio della chat' : 'rapporto con revisione umana') + ' (packet 0140)', '',
        'Scritto da `tools/errori-seminati/conta.mjs` il ' + new Date().toISOString().slice(0, 10) + '. Semi e conferme: impronta `' + impronta() + '`.',
        bozza ? '**PROVVISORIO — revisione umana non conclusa.** I conteggi derivano dai verdetti della chat. Non autorizza nuovi giri, promozioni di modelli o cambiamenti nell’app.' : 'Ogni nota ha un verdetto a mano in `verdetti.json`, scritto prima di questa somma: della chat, gruppo per gruppo (`verdetti-gruppi.json`), e di Giacomo ' +
            'sulle carte che potevano cambiare la decisione o che la chat giudicava errori veri o dubbi (' + revisione() + ').', '',
        '## Risultati principali: solo configurazione base', '',
        'A e B presi, e trappole con un falso allarme, in almeno ' + giriMin + ' giri su 3. Tutte le colonne seguenti usano soltanto i 126 giri base; i 63 rifacimenti svizzeri da 6 sono separati. «Lotti persi» conta tentativi non completati, anche se recuperati da tentativi figli.', '',
        '| braccio | modello | A e B presi | trappole con falso allarme | attività controllate | lotti persi | troncati | impazziti | id storpiati | chiamate | CHF |',
        '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|', ...M.map(riga), '',
        regola ? '**La regola fissata al gate 1**: ' + regola.testo + '\n\n' + M.map(m => '- **' + m.b.nome + '**: ' +
            (m.passa ? 'soddisfa la soglia su questo campione' : 'non soddisfa la soglia su questo campione') + (bozza ? ' secondo i verdetti della chat; esito umano non chiuso.' : '; il risultato non misura la qualità generale dei materiali.')).join('\n') + '\n' : '',
        '## La temperatura: 0,3 (il ponte) contro 0,1 (il giudice), solo base', '',
        '| modello | A e B presi 0,3 / 0,1 | falsi allarmi 0,3 / 0,1 | lotti persi 0,3 / 0,1 | troncati | impazziti | senza checkedIds leggibili | id storpiati |', '|---|---:|---:|---:|---:|---:|---:|---:|',
        ...M.filter(m => m.b.temperatura && perNome[m.b.nome.replace(/-t01$/, '')]).map(m => {
            const z = perNome[m.b.nome.replace(/-t01$/, '')], due = k => somma(z.base, k) + ' / ' + somma(m.base, k);
            return '| ' + m.b.modello + ' | ' + z.presi + ' / ' + m.presi + ' | ' + z.falsi + ' / ' + m.falsi + ' | ' + z.base.reduce((t, g) => t + g.persi.length, 0) + ' / ' +
                m.base.reduce((t, g) => t + g.persi.length, 0) + ' | ' + due('troncati') + ' | ' + due('impazziti') + ' | ' + due('vuoti') + ' | ' + due('storpiati') + ' |';
        }), '',
        '## Seme per seme (preso in giri su 3; per le trappole, i falsi allarmi)', '',
        '| seme | famiglia | progetto | ' + M.map(m => m.b.nome).join(' | ') + ' |', '|---|---|---|' + M.map(() => '---:').join('|') + '|',
        ...tutti.map(s => '| ' + s.id + ' | ' + NOME_FAMIGLIA[s.famiglia] + ' | ' + s.progetto + ' | ' + M.map(m => {
            const r = m.perSeme[s.id];
            return r ? r.si + '/' + r.giri + (m.principali.some(c => c.seme.id === s.id && c.alternativaNonLetta) ? ' (alt. non letta)' : '') : '—';
        }).join(' | ') + ' |'), '',
        '## I semi mancati, da leggere', '',
        ...tutti.filter(s => s.famiglia !== 'T' && M.some(m => m.perSeme[s.id] && m.perSeme[s.id].si < m.perSeme[s.id].giri)).map(s => '- **' + s.id + '** (' +
            NOME_FAMIGLIA[s.famiglia] + ') · ' + s.campo + '\n  - prima: «' + s.prima + '»\n  - dopo: «' + s.dopo + '»\n  - fonte: «' + s.fonte + '»\n' +
            M.filter(m => m.perSeme[s.id]).map(m => '  - ' + m.b.nome + ': ' + m.principali.filter(c => c.seme.id === s.id)
                .map(c => c.esito + (c.motivo ? ' (' + c.motivo + ')' : '')).join(' · ')).join('\n')), '',
        ...M.flatMap(m => {
            const AB = m.principali.filter(c => c.seme.famiglia !== 'T'), T = m.principali.filter(c => c.seme.famiglia === 'T');
            const da6 = casi.filter(c => c.braccio === m.b.nome && c.lotti && c.seme.famiglia !== 'T'), t6 = casi.filter(c => c.braccio === m.b.nome && c.lotti && c.seme.famiglia === 'T'), f = fondo.filter(x => x.braccio === m.b.nome);
            const i6 = m.info.filter(g => g.lotti);
            return ['## ' + m.b.nome + ' — ' + m.b.modello + (m.b.temperatura ? ', temperatura 0,1' : ''), '',
                '### A e B per famiglia (seme × giro, giri da 12)', '', tab(AB, r => r.seme.progetto + ' · ' + NOME_FAMIGLIA[r.seme.famiglia], ESITI), '',
                '### A e B per giro', '', tab(AB, r => r.giro, ESITI), '',
                '### Trappole (T) per progetto', '', tab(T, r => r.seme.progetto, ['tranquilla', 'falso allarme', 'non controllata']), '',
                da6.length ? '### Giri rifatti da 6 (contati a parte)\n\n' + tab(da6, r => r.seme.progetto + ' · ' + NOME_FAMIGLIA[r.seme.famiglia], ESITI) + '\n\nTrappole nei rifacimenti:\n\n' + tab(t6, r => r.seme.progetto, ['tranquilla', 'falso allarme', 'non controllata']) + '\n\nCopertura: ' + somma(i6, 'controllate') + '/' + somma(i6, 'totale') + '; chiamate: ' + somma(i6, 'chiamate') + '; costo contabile: ' + somma(i6, 'chf').toFixed(4) + '. Solo Svizzera: 16 errori e 8 trappole, senza promozione con la regola 35/16.\n' : '',
                '### Fondo: le attività non seminate, base e rifacimenti separati', '',
                '| configurazione | occorrenze attività | note false | note fondate | non controllate |', '|---|---:|---:|---:|---:|',
                ...[false, true].map(l => { const ff = f.filter(x => !!x.lotti === l); return '| ' + (l ? 'Svizzera da 6' : 'base') + ' | ' + somma(ff, 'attivita') + ' | ' + ff.reduce((t, x) => t + x.contenuto.filter(c => !c.fondata).length, 0) + ' | ' + ff.reduce((t, x) => t + x.contenuto.filter(c => c.fondata).length, 0) + ' | ' + somma(ff, 'nonControllate') + ' |'; }), '',
                'Pulite: ' + f.reduce((t, x) => t + x.attivita, 0) + ' (somma sui giri). Falsi allarmi: ' + f.reduce((t, x) => t + x.contenuto.filter(c => !c.fondata).length, 0) +
                    '. Segnalazioni fondate secondo il verdetto corrente: ' + f.reduce((t, x) => t + x.contenuto.filter(c => c.fondata).length, 0) + '. Note di forma: ' + f.reduce((t, x) => t + x.forma, 0) +
                    '. Non controllate: ' + f.reduce((t, x) => t + x.nonControllate, 0) + '.', '',
                ...f.filter(x => x.contenuto.length).map(x => '- ' + x.giro + ': ' + x.contenuto.map(c => c.id + ' (' + c.campo + ', ' +
                    (c.fondata ? 'segnalazione fondata' : 'falso allarme') + '): ' + c.problema + (c.perche ? ' — ' + c.perche : '')).join(' · ')), '',
                '### Copertura, lotti, tempo, costo', '',
                '| giro | controllate | lotti persi | troncati | impazziti | senza checkedIds leggibili | id storpiati | chiamate | token in / out | tempo | CHF |', '|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|',
                ...m.info.map(g => '| ' + g.giro + ' | ' + g.controllate + '/' + g.totale + ' | ' + (g.persi.join('; ') || '—') + ' | ' + g.troncati + ' | ' + g.impazziti +
                    ' | ' + g.vuoti + ' | ' + g.storpiati + ' | ' + g.chiamate + ' | ' + g.entra + ' / ' + g.esce + ' | ' + g.durata + ' s | ' + g.chf.toFixed(3) + ' |'), ''];
        }),
        'In tutto: ' + tot.chiamate + ' chiamate, ' + Math.round(tot.durata / 60) + ' min di giri (i bracci girano in parallelo), CHF ' + tot.chf.toFixed(2) +
            ' (stima contabile, non fattura: Infomaniak dal listino salvato, IVA esclusa; Google in USD contati come CHF 1:1).', '',
        'Di questo totale: ' + somma(giriInfo, 'chfUsage').toFixed(7) + ' sui token dichiarati; ' + somma(giriInfo, 'chfStimati').toFixed(7) + ' stimati conservativamente per ' + somma(giriInfo, 'usageIgnoti') + ' chiamate senza usage. I ' + somma(giriInfo, 'recuperi') + ' recuperi sono inclusi nei costi e separati dai ' + somma(giriInfo, 'nLotti') + ' controlli nelle anomalie.', '',
        '«Senza checkedIds leggibili» comprende JSON malformato o elenco mancante/vuoto; non significa testo vuoto. Le anomalie possono sovrapporsi. Le segnalazioni di fondo possono riguardare contenuto, consegna o forma classificata male dal modello: non equivalgono tutte a errori fattuali. I risultati riguardano due fonti e gli errori seminati: non misurano errori naturali, sintesi, flashcard, efficacia didattica o tempo risparmiato al docente.', ''
    ].join('\n');
    writeFileSync(join(DATI, bozza ? 'RAPPORTO-BOZZA.md' : 'RAPPORTO.md'), md);
    writeFileSync(join(DATI, bozza ? 'conteggio-chat.json' : 'conteggio.json'), JSON.stringify({ provvisorio: bozza, impronta: impronta(), regola, bracci: M.map(m => ({ braccio: m.b, presi: m.presi, ab: m.semiAB.length,
        falsi: m.falsi, trappole: m.semiT.length, passa: m.passa })), casi: casi.map(c => ({ ...c, seme: c.seme.id })), fondo, giri: giriInfo }, null, 1));
    console.log((bozza ? 'RAPPORTO-BOZZA.md' : 'RAPPORTO.md') + ' scritto. In almeno ' + giriMin + ' giri su 3: ' + M.map(m => m.b.nome + ' A e B ' + m.presi + '/' + m.semiAB.length + ', falsi ' + m.falsi + '/' + m.semiT.length).join(' · '));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    const arg = process.argv.slice(2), dopo = k => arg[arg.indexOf(k) + 1];
    try {
        if (arg.includes('--proponi')) proponi();
        else if (arg.includes('--gruppi')) mostraGruppi(dopo('--gruppi'));
        else if (arg.includes('--prepara-carte')) preparaCarte();
        else if (arg.includes('--carte')) carte(Number(dopo('--porta')) || 8149);
        else if (arg.includes('--applica')) applicaVerdetti();
        else rapporto(arg.includes('--bozza'));
    }
    catch (e) { console.error('✗ ' + e.message); process.exit(1); }
}
