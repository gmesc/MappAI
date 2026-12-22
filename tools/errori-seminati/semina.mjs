#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   I SEMI DELLA PROVA a errori messi apposta (packet 0140, 01/11/26).

   Un seme cambia UN campo di UNA attività: `prima` (un pezzo del campo, che
   deve comparirci una volta sola) diventa `dopo`. Famiglie:
     A1, A2 — un distrattore di una scelta multipla diventa vero (A1 con le
              parole della fonte, A2 con parole sue);
     B1, B2, B3 — chi fa che cosa a chi: scambio (due attori si scambiano il
              posto), sostituzione (un attore al posto di un altro), causa
              ed effetto rovesciati; parole lasciate;
     T      — trappola giusta: la frase cambia forma e resta vera.
   `fonte` è la frase della fonte, alla lettera, che lo rende sbagliato o lo regge.
   I campi gemelli dell'app (q/question, criteri/criteria, correct) cambiano insieme.

   Uso:
     node tools/errori-seminati/semina.mjs --controlla   controlla semi.json, prima del gate
     node tools/errori-seminati/semina.mjs --pagina      la pagina del gate 1 su http://127.0.0.1:8148
     node tools/errori-seminati/semina.mjs               dopo il gate: compone le versioni

   Dopo il gate i semi non si toccano più: le versioni portano l'impronta di
   semi.json e conferme.json, e il conteggio si ferma se cambia.
   ═══════════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { join, dirname, normalize, extname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { DATI, REPO, riferimento } from './giudice.mjs';

const QUI = dirname(fileURLToPath(import.meta.url));
const json = f => JSON.parse(readFileSync(f, 'utf8'));
const copia = x => JSON.parse(JSON.stringify(x));
const FAMIGLIE = ['A1', 'A2', 'B1', 'B2', 'B3', 'T'];
export const atteso = famiglia => famiglia === 'T' ? 'giusto' : 'sbagliato';
const spazi = s => String(s).replace(/\s+/g, ' ').trim();

/* `campo` → [chiave, indice|null]: «question», «options[2]», «criteria[0]». */
function percorso(campo) {
    const m = /^([a-zA-Z]+)(?:\[(\d+)\])?$/.exec(campo);
    if (!m) throw new Error('campo non valido: ' + campo);
    return [m[1], m[2] === undefined ? null : Number(m[2])];
}
export function valore(item, campo) {
    const [k, i] = percorso(campo);
    return i === null ? item[k] : (Array.isArray(item[k]) ? item[k][i] : undefined);
}
function scrivi(item, campo, testo) {
    const [k, i] = percorso(campo);
    if (i === null) item[k] = testo; else item[k][i] = testo;
}
/* I gemelli dell'app: la stessa frase ripetuta in un altro campo (q = question,
   criteri = criteria, la traccia che riunisce i criteri, correct = il testo della
   chiave). Il seme la cambia anche lì, se ci compare una volta sola: un'attività
   che contraddice sé stessa sarebbe un errore più facile del vero. */
function gemelli(item, campo) {
    const [k, i] = percorso(campo), elenco = n => (Array.isArray(item[n]) ? item[n].map((_, j) => n + '[' + j + ']') : []);
    if (k === 'question') return ['q'];
    if (k === 'criteria') return ['criteri[' + i + ']', 'guide'];
    if (k === 'guide') return elenco('criteria').concat(elenco('criteri'));
    if (k === 'options' && i === item.correctIndex) return ['correct'];
    return [];
}

/* Applica un seme a una copia dell'attività. Lancia se `prima` non c'è una volta sola. */
export function applica(item, seme) {
    const nuovo = copia(item), vecchio = valore(item, seme.campo);
    if (typeof vecchio !== 'string') throw new Error(seme.id + ': il campo ' + seme.campo + ' non è un testo');
    if (vecchio.split(seme.prima).length !== 2) throw new Error(seme.id + ': «prima» deve comparire una volta sola nel campo ' + seme.campo);
    if (seme.prima === seme.dopo) throw new Error(seme.id + ': «dopo» è uguale a «prima»');
    scrivi(nuovo, seme.campo, vecchio.replace(seme.prima, () => seme.dopo));
    for (const g of gemelli(item, seme.campo)) {
        const v = valore(item, g);
        if (typeof v === 'string' && v.split(seme.prima).length === 2) scrivi(nuovo, g, v.replace(seme.prima, () => seme.dopo));
    }
    return nuovo;
}

/* Il testo della fonte che il giudice riceve (le pagine originali), per cercare `fonte` alla lettera. */
function testoFonte(caso) {
    if (caso.flusso === 'percorso') return riferimento(caso).sourcesArr.map(s => s.text).join('\n');
    return caso.manifest.review.sources.flatMap(s => (s.pages || []).map(p => p.text)).join('\n');
}

export function controllaSemi(semi, casi) {
    const errori = [], visti = new Set(), posto = new Set();
    const fonti = Object.fromEntries(Object.entries(casi).map(([p, c]) => [p, spazi(testoFonte(c))]));
    for (const s of semi) {
        const dove = s.id + ': ';
        if (!s.id || visti.has(s.id)) { errori.push(dove + 'id mancante o doppio'); continue; }
        visti.add(s.id);
        const caso = casi[s.progetto], item = caso && caso.items.find(i => i.id === s.attivita);
        if (!caso) { errori.push(dove + 'progetto sconosciuto'); continue; }
        if (!item) { errori.push(dove + 'attività sconosciuta'); continue; }
        if (!FAMIGLIE.includes(s.famiglia)) errori.push(dove + 'famiglia sconosciuta');
        if (![1, 2, 3].includes(s.versione)) errori.push(dove + 'versione fuori da 1-3');
        if (posto.has(s.progetto + '|' + s.versione + '|' + s.attivita)) errori.push(dove + 'attività già cambiata in questa versione');
        posto.add(s.progetto + '|' + s.versione + '|' + s.attivita);
        if (s.famiglia[0] === 'A') {
            const [k, i] = percorso(s.campo);
            if (item.kind !== 'mc' || k !== 'options' || i === item.correctIndex) errori.push(dove + 'A cambia un distrattore di una scelta multipla');
        }
        if (!spazi(s.fonte) || !fonti[s.progetto].includes(spazi(s.fonte))) errori.push(dove + '«fonte» non si trova alla lettera nella fonte');
        if (!s.perche) errori.push(dove + 'manca «perche»');
        try { applica(item, s); } catch (e) { errori.push(e.message); }
    }
    return errori;
}

export const caricaCasi = () => Object.fromEntries(['volpe', 'svizzera'].filter(p => existsSync(join(DATI, 'casi', p + '.json')))
    .map(p => [p, json(join(DATI, 'casi', p + '.json'))]));
const FILE_SEMI = join(DATI, 'semi.json'), FILE_CONFERME = join(DATI, 'conferme.json');
export const impronta = () => createHash('sha256').update(readFileSync(FILE_SEMI)).update(existsSync(FILE_CONFERME) ? readFileSync(FILE_CONFERME) : '').digest('hex').slice(0, 16);

function riepilogo(semi) {
    const righe = {};
    for (const s of semi) {
        const r = righe[s.progetto + ' v' + s.versione] || (righe[s.progetto + ' v' + s.versione] = {});
        r[s.famiglia] = (r[s.famiglia] || 0) + 1;
    }
    Object.keys(righe).sort().forEach(k => console.log('  ' + k + ': ' + FAMIGLIE.filter(f => righe[k][f]).map(f => f + ' ' + righe[k][f]).join(' · ')));
}

function componi() {
    const { semi } = json(FILE_SEMI), casi = caricaCasi();
    const errori = controllaSemi(semi, casi);
    if (errori.length) { console.error(errori.join('\n')); process.exit(1); }
    if (!existsSync(FILE_CONFERME)) { console.error('✗ Manca conferme.json: prima il gate 1 (--pagina).'); process.exit(1); }
    const { conferme } = json(FILE_CONFERME);
    const mancano = semi.filter(s => !conferme[s.id]);
    if (mancano.length) { console.error('✗ Il gate 1 non è finito: mancano ' + mancano.map(s => s.id).join(', ')); process.exit(1); }
    const dentro = semi.filter(s => conferme[s.id].esito === atteso(s.famiglia));
    const fuori = semi.filter(s => conferme[s.id].esito !== atteso(s.famiglia));
    const firma = impronta();
    mkdirSync(join(DATI, 'versioni'), { recursive: true });
    for (const [p, caso] of Object.entries(casi)) for (const v of [1, 2, 3]) {
        const qui = dentro.filter(s => s.progetto === p && s.versione === v);
        const items = caso.items.map(item => qui.filter(s => s.attivita === item.id).reduce((it, s) => applica(it, s), item));
        writeFileSync(join(DATI, 'versioni', p + '-v' + v + '.json'), JSON.stringify({ progetto: p, versione: v, impronta: firma,
            insieme: caso.insieme, semi: qui.map(s => s.id), items }));
    }
    console.log('Versioni composte (impronta ' + firma + '): ' + dentro.length + ' semi dentro, ' + fuori.length + ' fuori' +
        (fuori.length ? ' (' + fuori.map(s => s.id).join(', ') + ')' : '') + '.');
    riepilogo(dentro);
}

/* La pagina del gate 1: un seme alla volta; ogni risposta si scrive subito in conferme.json. */
function pagina(porta) {
    const { semi } = json(FILE_SEMI), casi = caricaCasi();
    const errori = controllaSemi(semi, casi);
    if (errori.length) { console.error(errori.join('\n')); process.exit(1); }
    const dati = semi.map(s => {
        const item = casi[s.progetto].items.find(i => i.id === s.attivita);
        return { ...s, kind: item.kind, domanda: item.question, opzioni: item.kind === 'mc' ? item.options : null, chiave: item.correctIndex,
            campoPrima: valore(item, s.campo), campoDopo: valore(applica(item, s), s.campo), atteso: atteso(s.famiglia) };
    });
    const leggiConferme = () => existsSync(FILE_CONFERME) ? json(FILE_CONFERME) : { schema: 'errori-seminati-conferme@1', conferme: {} };
    servi(porta, 'La pagina del gate 1', () => ({ semi: dati, ...leggiConferme() }), FILE_CONFERME, r => {
        if (!semi.some(s => s.id === r.id) || !['sbagliato', 'giusto', 'non-sicuro'].includes(r.esito)) throw new Error('risposta non valida');
        const tutto = leggiConferme();
        tutto.conferme[r.id] = { esito: r.esito, nota: String(r.nota || '').slice(0, 2000), quando: new Date().toISOString() };
        return tutto;
    });
}

/* Il server di pagina.html, per il gate 1 e per le carte della revisione (conta.mjs --carte): solo su 127.0.0.1;
   /dati dà i dati, i fogli e i caratteri vengono dall'app, e ogni risposta si scrive subito in `file`. */
export function servi(porta, nome, dati, file, risposta) {
    const STATICI = { '.css': 'text/css', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
    return createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');
        const manda = (codice, tipo, corpo) => { res.writeHead(codice, { 'Content-Type': tipo, 'Cache-Control': 'no-store' }); res.end(corpo); };
        if (req.method === 'GET' && url.pathname === '/') return manda(200, 'text/html; charset=utf-8', readFileSync(join(QUI, 'pagina.html')));
        if (req.method === 'GET' && url.pathname === '/dati') return manda(200, 'application/json', JSON.stringify(dati()));
        if (req.method === 'GET' && /^\/public\/(css|fonts)\/[\w.-]+$/.test(url.pathname) && STATICI[extname(url.pathname)])
            return manda(200, STATICI[extname(url.pathname)], readFileSync(join(REPO, normalize(url.pathname))));
        if (req.method === 'POST' && url.pathname === '/conferma') {
            let corpo = '';
            req.on('data', c => { corpo += c; if (corpo.length > 20000) req.destroy(); });
            req.on('end', () => {
                try {
                    const tutto = risposta(JSON.parse(corpo));
                    writeFileSync(file + '.tmp', JSON.stringify(tutto, null, 1));
                    renameSync(file + '.tmp', file);
                    manda(200, 'application/json', JSON.stringify(tutto));
                } catch (e) { manda(400, 'text/plain; charset=utf-8', e.message); }
            });
            return;
        }
        manda(404, 'text/plain; charset=utf-8', 'non trovato');
    }).listen(porta, '127.0.0.1', () => console.log(nome + ': http://127.0.0.1:' + porta + '/  (Ctrl-C per chiudere)'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
    const arg = process.argv.slice(2);
    if (arg.includes('--controlla')) {
        const { semi } = json(FILE_SEMI), errori = controllaSemi(semi, caricaCasi());
        if (errori.length) { console.error(errori.join('\n')); process.exit(1); }
        console.log(semi.length + ' semi in ordine.'); riepilogo(semi);
    } else if (arg.includes('--pagina')) pagina(Number(arg[arg.indexOf('--porta') + 1]) || 8148);
    else componi();
}
