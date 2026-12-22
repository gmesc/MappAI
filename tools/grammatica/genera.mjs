#!/usr/bin/env node
/* ═══════════════════════════════════════════════════════════════════════════
   IL BANCO DELLA PROPOSTA (packet 0151, grammatica lotto 2A, ADR 0033).

   Per le otto frasi approvate e per le due fuori campione chiede a un modello
   una proposta di analisi, la conserva com'è arrivata (scritta PRIMA di
   leggerla), la monta in un dossier `mappai-grammatica@1` senza riscriverla
   (core della proposta), la fa validare dal core del lotto 1 e conta le
   differenze dall'analisi approvata (confronto.mjs). Il banco fa solo
   ingresso e uscita: la logica sta nei core (GUIDA, invariante 4).

   Tre modi:
     --secco        nessuna rete, nessuna chiave letta: piano, richieste, stima del caso peggiore.
     --registrato   nessuna rete: risposte finte da tests/fixture/grammatica/semi-proposte.json,
                    tutto il resto del percorso. È il controllo del banco su sé stesso (K15).
     --chiama       solo Giacomo, dal suo terminale: le chiamate vere a Google, con la chiamata
                    importata da tools/errori-seminati/gemini-chat.mjs. --fino-al-giro N si ferma dopo il
                    giro N; --riprendi riprende nella stessa cartella senza rifare le chiamate già registrate.

   Decisioni di Giacomo (packet 0151, testata): modelli gemini-4-hydrogen e gemini-4-argon, 3 giri,
   tetto 5 CHF, ragionamento predefinito di Google, tetto di uscita 8192 token, nessuna riparazione.
   Le uscite vanno in una cartella NUOVA, persistente, fuori dai checkout.
   ═══════════════════════════════════════════════════════════════════════════ */
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import * as Prompt from './prompt-analisi.mjs';
import * as Confronto from './confronto.mjs';

const QUI = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(QUI, '..', '..');
const require = createRequire(import.meta.url);
const Core = require(join(REPO, 'public/js/mappai-grammatica-core.js'));
const Proposta = require(join(REPO, 'public/js/mappai-grammatica-proposta-core.js'));
const sha = b => createHash('sha256').update(b).digest('hex');
const leggiJson = f => JSON.parse(readFileSync(f, 'utf8'));
const copia = x => JSON.parse(JSON.stringify(x));

export const MODELLI_DECISI = Object.freeze(['gemini-4-hydrogen', 'gemini-4-argon']);   // Giacomo, 15/11/2026
export const GIRI_DECISI = 3;
export const TETTO_DECISO = 5;
export const TETTO_USCITA = 8192;
export const TEMPERATURA = 0.3;
export const RAGIONAMENTO = 'predefinito di Google: nessun thinkingConfig, come fa l’app per i Gemini 4';
const PRECEDENTI = { F08: 'F07' };                      // decisione 7: per F08 anche il testo di F07

/* Il metro del lotto 1 (packet 0151, K01): impronte e totali scritti nel packet. */
export const IMPRONTE_METRO = Object.freeze({
  'tests/fixtures/grammatica/otto-frasi.json': '83f0e41793710aa633526ab7a7ced2ba8ee4d1b1da005048c940cafd5fc74097',
  'public/js/mappai-grammatica-core.js': 'b660ff992367d7c27100aa5cd94a5f57575b07c455567e6b95f2ba0dd7a74f49',
  'public/js/mappai-grammatica-view.js': '0ec18ad3aa08b0934cb1f2678ea5b373710a99cfdd040dfdb4f3919e48661ae4'
});
const TOTALI_K01 = { frasi: 8, parole: 43, gruppi: 30, argomenti: 19 };
const MODULI = ['public/js/mappai-grammatica-core.js', 'public/js/mappai-grammatica-view.js', 'public/js/mappai-grammatica-proposta-core.js',
  'public/js/mappai-json-salvage.js', 'tools/grammatica/genera.mjs', 'tools/grammatica/confronto.mjs', 'tools/grammatica/prompt-analisi.mjs',
  'tools/errori-seminati/gemini-chat.mjs', 'tests/grammatica-proposta-core.test.js', 'tests/grammatica-generazione.test.js'];
const FIXTURE = { approvate: 'tests/fixtures/grammatica/otto-frasi.json', fuori: 'tests/fixtures/grammatica/fuori-campione.json',
  semi: 'tests/fixtures/grammatica/semi-proposte.json' };

/* I prezzi, in USD per milione di token, contati come CHF per stare larghi (come giudice.mjs). Fonte: la pagina
   dei prezzi di Google letta dal supervisore il 15/11/2026; il banco non la rilegge. I token del ragionamento si
   pagano come uscita. Il modello «registrato» del giro finto costa come Argon, per esercitare la cassa. */
export function prezzo(modello, oggi = new Date()) {
  const argon = oggi >= new Date('2026-12-01T00:00:00Z') ? { ingresso: 4, uscita: 20 } : { ingresso: 2, uscita: 10 };
  if (modello === 'gemini-4-argon' || modello === 'registrato') return argon;
  if (modello === 'gemini-4-hydrogen') return { ingresso: 1.5, uscita: 7.5 };
  throw new Error('Nessun prezzo per ' + modello + ': non è fra i modelli decisi.');
}
export const FONTE_PREZZI = 'aistudio.google.com/docs/pricing, letta dal supervisore il 15/11/2026 (non riletta dal banco); USD contati come CHF; Argon 2/10 fino al 30/11/2026, poi 4/20';

/* ── Le frasi e i dati di riferimento ─────────────────────────────────── */
export const approvate = () => leggiJson(join(REPO, FIXTURE.approvate));
export const fuoriCampione = () => leggiJson(join(REPO, FIXTURE.fuori));
export const semiDelleProposte = () => leggiJson(join(REPO, FIXTURE.semi));

export function frasiDelBanco() {
  const D = approvate(), FC = fuoriCampione();
  return [...D.frasi.map(f => ({ id: f.id, testo: f.testo, campione: true, precedente: PRECEDENTI[f.id] ? D.frasi.find(x => x.id === PRECEDENTI[f.id]).testo : null })),
    ...FC.frasi.map(f => ({ id: f.id, testo: f.testo, campione: false, precedente: null }))];
}

/* I verbi delle dieci frasi (forma scritta e lemma), dall'analisi approvata e da fuori-campione.json. */
export function verbiDelleFrasi() {
  const D = approvate(), FC = fuoriCampione(), v = new Set();
  for (const f of D.frasi) for (const g of f.grammaticale) if (g.categoria === 'verbo') {
    v.add(f.segmenti.find(s => s.id === g.segmentoId).testo.toLowerCase()); v.add(g.lemma.toLowerCase());
  }
  for (const f of FC.frasi) (f.verbi || []).forEach(w => v.add(w.toLowerCase()));
  return [...v];
}

/* ── Il piano ─────────────────────────────────────────────────────────── */
const slug = m => m.replace(/[^A-Za-z0-9.-]+/g, '-');
const datiFrase = f => ({ id: f.id, testo: f.testo, segmenti: Proposta.segmenta(f.id, f.testo), precedente: f.precedente });

export function piano({ modo, modelli, giri, tetto, semi }) {
  const frasi = frasiDelBanco(), perId = new Map(frasi.map(f => [f.id, f]));
  const voci = [];
  if (modo === 'registrato') {
    for (const s of [...semi.giuste, ...semi.errori, ...semi.rotte, ...semi.fuoriCampione])
      voci.push({ chiave: 'registrato__' + s.id, modello: 'registrato', frase: s.frase, giro: 1, ripetizione: 1, seme: s.id });
  } else {
    for (let g = 1; g <= giri; g++) for (const f of frasi) for (const m of modelli)
      voci.push({ chiave: slug(m) + '__' + f.id + '__g' + g, modello: m, frase: f.id, giro: g, ripetizione: g });
  }
  const corpi = {};
  for (const v of voci) {
    const testo = JSON.stringify(Prompt.corpo(datiFrase(perId.get(v.frase)), { temperatura: TEMPERATURA, tettoUscita: TETTO_USCITA }));
    corpi[v.chiave] = testo;
    Object.assign(v, { richiesta: 'richieste/' + v.chiave + '.json', impronta: sha(testo), caratteri: testo.length });
  }
  return { piano: { schema: 'mappai-grammatica-piano@1', modo, prompt: { versione: Prompt.VERSIONE, impronta: Prompt.impronta() },
    parametri: { temperature: TEMPERATURA, maxOutputTokens: TETTO_USCITA, ragionamento: RAGIONAMENTO }, modelli: modo === 'registrato' ? ['registrato'] : modelli,
    giri: modo === 'registrato' ? 1 : giri, tetto, frasi: frasi.map(f => ({ id: f.id, testo: f.testo, campione: f.campione, precedente: f.precedente })), chiamate: voci }, corpi };
}

/* Il caso peggiore di una chiamata: ingresso a 3 caratteri per token, uscita al tetto. */
export const casoPeggiore = (caratteri, p) => (Math.ceil(caratteri / 3) * p.ingresso + TETTO_USCITA * p.uscita) / 1e6;
export function stima(piano, oggi = new Date(), salta = new Set()) {
  const perModello = {};
  let chf = 0, chiamate = 0;
  for (const c of piano.chiamate) {
    if (salta.has(c.chiave)) continue;
    const x = casoPeggiore(c.caratteri, prezzo(c.modello, oggi));
    perModello[c.modello] = (perModello[c.modello] || 0) + x; chf += x; chiamate++;
  }
  return { chf, chiamate, perModello, ipotesi: 'ingresso = caratteri della richiesta / 3; uscita = ' + TETTO_USCITA + ' token (tetto, ragionamento compreso)',
    prezzi: Object.fromEntries(piano.modelli.map(m => [m, prezzo(m, oggi)])), fonte: FONTE_PREZZI, data: oggi.toISOString().slice(0, 10) };
}

/* ── La cassa del tetto (come giudice.mjs): si prenota il caso peggiore, si paga il costo vero ── */
export function cassa(tetto, speso = 0) {
  let prenotato = 0;
  return { prenota(x) { if (speso + prenotato + x > tetto) return false; prenotato += x; return true; },
    paga(x, vero) { prenotato -= x; speso += vero; }, get speso() { return speso; } };
}

/* ── La risposta di Google: testo, motivo di fine, token ──────────────── */
export function estrai(r) {
  const c = r && Array.isArray(r.candidates) ? r.candidates[0] : null;
  const parti = (c && c.content && Array.isArray(c.content.parts)) ? c.content.parts : [];
  const motivoFine = c ? c.finishReason || null : null;
  return { testo: parti.filter(p => !p.thought).map(p => typeof p.text === 'string' ? p.text : '').join(''), motivoFine, fineRegolare: motivoFine === 'STOP' };
}
export function uso(r) {
  const m = r && r.usageMetadata, n = x => Number.isFinite(x) && x >= 0;
  const dichiarati = !!m && n(m.promptTokenCount) && (n(m.candidatesTokenCount) || n(m.thoughtsTokenCount));
  const ingresso = m && n(m.promptTokenCount) ? m.promptTokenCount : null, uscita = m && n(m.candidatesTokenCount) ? m.candidatesTokenCount : (dichiarati ? 0 : null),
    // senza thoughtsTokenCount il ragionamento è «non dichiarato» (null), non zero: Argon nel giro del 15/11 non lo manda
    ragionamento = m && n(m.thoughtsTokenCount) ? m.thoughtsTokenCount : null;
  // consegna 4a (basso B2 dei gate, deciso dal supervisore): se il totale dichiarato è più grande di ingresso + uscita +
  // ragionamento, la differenza sono token che non si vedono, e si pagano come uscita
  const nascosti = dichiarati && n(m.totalTokenCount) ? Math.max(0, m.totalTokenCount - (ingresso + uscita + (ragionamento || 0))) : 0;
  return { dichiarati, ingresso, uscita, ragionamento, nascosti };
}
export const costoDichiarato = (u, pr) => (u.ingresso * pr.ingresso + (u.uscita + (u.ragionamento || 0) + (u.nascosti || 0)) * pr.uscita) / 1e6;

/* Le chiavi non si stampano mai: tolte da ogni testo che esce dal banco. */
export function pulisci(s) {
  let t = String(s);
  for (const k of ['GEMINI_API_KEY', 'INFOMANIAK_API_KEY']) {
    const v = String(process.env[k] || '').trim();
    if (v.length >= 8) t = t.split(v).join('«chiave nascosta»');
  }
  return t;
}

/* ── Le risposte finte del giro registrato ────────────────────────────── */
function percorso(p) { return p.split('.').flatMap(x => { const m = /^([^[\]]+)((?:\[\d+\])*)$/.exec(x); return [m[1], ...[...m[2].matchAll(/\[(\d+)\]/g)].map(y => Number(y[1]))]; }); }
function padre(o, p) { const k = percorso(p); let x = o; for (const s of k.slice(0, -1)) x = x[s]; return [x, k[k.length - 1]]; }
export function applica(r, modifiche = []) {
  for (const m of modifiche) {
    const [x, k] = padre(r, m.percorso);
    if (m.op === 'set') x[k] = copia(m.valore);
    else if (m.op === 'push') x[k].push(copia(m.valore));
    else if (m.op === 'unshift') x[k].unshift(copia(m.valore));
    else if (m.op === 'tronca') x[k] = x[k].slice(0, m.n);
    else if (m.op === 'scambia') { const [y, j] = padre(r, m.con); const t = x[k]; x[k] = y[j]; y[j] = t; }
    else throw new Error('Modifica sconosciuta nel seme: ' + m.op);
  }
  return r;
}
/* La risposta di un seme: o scritta per intero (fuori campione), o ricavata dall'analisi approvata più le modifiche. */
export function rispostaDaSeme(s, D = approvate()) {
  if (s.risposta) return copia(s.risposta);
  const f = D.frasi.find(x => x.id === s.frase), c = D.costruzioni.find(x => x.id === f.valenziale.costruzioneId);
  const { costruzioneId, ...valenziale } = copia(f.valenziale);
  const r = { perimetro: { esito: 'dentro', motivo: null, nota: '' }, grammaticale: copia(f.grammaticale), logica: copia(f.logica),
    costruzione: { lemma: c.lemma, significato: c.significato, posti: copia(c.posti) }, valenziale, dubbi: [] };
  return applica(r, s.modifiche);
}
export function chatRegistrata(semi, D = approvate()) {
  const indice = new Map([...semi.giuste, ...semi.errori, ...semi.rotte, ...semi.fuoriCampione].map(s => [s.id, s]));
  return async (corpo, contesto, voce) => {
    const s = indice.get(voce.seme);
    if (s.classe === 'assente') throw Object.assign(new Error(s.errore || 'nessuna risposta'), { http: 503 });
    let testo = typeof s.testo === 'string' ? s.testo : JSON.stringify(rispostaDaSeme(s, D));
    if (s.taglia) testo = testo.slice(0, -s.taglia);
    const t = s.token || semi.token, fine = s.fine || 'STOP';
    const risposta = { candidates: [{ content: { role: 'model', parts: [{ text: testo }] }, finishReason: fine }], modelVersion: 'registrato' };
    if (!s.senzaToken) risposta.usageMetadata = { promptTokenCount: t.ingresso, candidatesTokenCount: t.uscita, thoughtsTokenCount: t.ragionamento, totalTokenCount: t.ingresso + t.uscita + t.ragionamento };
    return { risposta, stato: { finishReason: fine }, ms: 0, http: 200, tentativi429: 0 };
  };
}

/* ── La cartella ──────────────────────────────────────────────────────── */
const entro = (figlio, p) => figlio === p || figlio.startsWith(p + sep);
const reale = p => { try { return realpathSync(p); } catch (_) { return p; } };
function destinazione(out, { riprendi = false, consentiTemporanea = false } = {}) {
  if (!out) throw new Error('Manca --out CARTELLA_NUOVA.');
  const ass = resolve(out);
  for (let d = ass; ; d = dirname(d)) {
    if (existsSync(join(d, '.git'))) throw new Error('La cartella ' + ass + ' è dentro un checkout (' + d + '): le uscite vanno fuori dai repository.');
    if (dirname(d) === d) break;
  }
  const genitore = reale(dirname(ass));
  const temporanee = [os.tmpdir(), '/tmp', '/private/tmp'].map(reale);
  if (!consentiTemporanea && temporanee.some(t => entro(genitore, t) || entro(reale(ass), t)))
    throw new Error('La cartella ' + ass + ' è in una cartella temporanea, che si svuota al riavvio: usa una cartella persistente, per esempio ~/Claude/MappAI-0151-prove/giro-…');
  if (riprendi) {
    if (!existsSync(join(ass, 'piano.json'))) throw new Error('Per riprendere serve una cartella con piano.json: ' + ass + ' non lo ha.');
    return ass;
  }
  if (existsSync(ass)) throw new Error('La cartella ' + ass + ' esiste già: il banco ne vuole una nuova a ogni giro (per riprendere un giro con le chiamate: --riprendi).');
  if (!existsSync(dirname(ass))) throw new Error('Manca la cartella che deve contenere ' + ass + '.');
  mkdirSync(ass);
  return ass;
}

/* ── I file del giro ──────────────────────────────────────────────────── */
export const righeChiamate = out => existsSync(join(out, 'chiamate.jsonl'))
  ? readFileSync(join(out, 'chiamate.jsonl'), 'utf8').split('\n').filter(Boolean).map(r => JSON.parse(r)) : [];
function elencaFile(out, base = out) {
  return readdirSync(out, { withFileTypes: true }).flatMap(e => e.isDirectory() ? elencaFile(join(out, e.name), base)
    : [relative(base, join(out, e.name)).split(sep).join('/')]).sort();
}
export function improntePresenti(out) {
  return Object.fromEntries(elencaFile(out).filter(f => f !== 'verifica.json').map(f => [f, sha(readFileSync(join(out, f)))]));
}

/* ═══ I CONTROLLI ════════════════════════════════════════════════════════
   Ognuno riceve dati (non il disco) e dice quanti elementi ha visto: così ogni controllo si può provare con un
   seme. `verifica` legge il disco e li chiama. «passato» vuole visti = attesi > 0 (vincolo 12). */
export const controlli = {
  /* K03: le istruzioni dentro ogni richiesta partita (corpo JSON), non il sorgente del prompt. */
  prompt(corpiTesto, frasi = frasiDelBanco()) {
    const D = approvate(), verbi = verbiDelleFrasi(), significati = D.costruzioni.map(c => c.significato.toLowerCase());
    const dettagli = [];
    let lette = 0, occorrenze = 0;
    for (const t of corpiTesto) {
      let testo;
      try { testo = JSON.parse(t).contents[0].parts[0].text; } catch (_) { continue; }
      lette++;
      const istr = Prompt.parti(testo).istruzioni, basso = istr.toLowerCase();
      for (const f of frasi) if (istr.includes(f.testo)) { occorrenze++; dettagli.push('frase ' + f.id); }
      for (const w of verbi) { const n = (basso.match(new RegExp('(?<![\\p{L}])' + w + '(?![\\p{L}])', 'gu')) || []).length; if (n) { occorrenze += n; dettagli.push('verbo «' + w + '» ×' + n); } }
      for (const s of significati) if (basso.includes(s)) { occorrenze++; dettagli.push('significato «' + s + '»'); }
    }
    return { lette, occorrenze, dettagli: [...new Set(dettagli)] };
  },
  /* K04: richieste sul disco contro il piano; righe di chiamata dentro il piano, una per chiave. */
  piano(p, richiesteSulDisco, righe) {
    const chiavi = new Map(p.chiamate.map(c => [c.chiave, c]));
    const giuste = p.chiamate.filter(c => richiesteSulDisco[c.richiesta] === c.impronta).length;
    const fuoriPiano = righe.filter(r => !chiavi.has(r.chiave)).length;
    const viste = new Set(), doppie = righe.filter(r => { const d = viste.has(r.chiave); viste.add(r.chiave); return d; }).length;
    const improntaDiversa = righe.filter(r => chiavi.has(r.chiave) && r.improntaRichiesta !== chiavi.get(r.chiave).impronta).length;
    return { attese: p.chiamate.length, giuste, fatte: viste.size, nonFatte: p.chiamate.filter(c => !viste.has(c.chiave)).length, fuoriPiano, doppie, improntaDiversa };
  },
  /* K05: ogni risposta registrata c'è sul disco con la sua impronta. */
  risposte(righe, fileSulDisco) {
    const r = righe.filter(x => x.esito === 'risposta');
    return { attese: r.length, uguali: r.filter(x => typeof fileSulDisco[x.risposta] === 'string' && sha(fileSulDisco[x.risposta]) === x.improntaRisposta).length };
  },
  /* K06: la classe ridata dal core alla risposta riletta dal disco, contro quella della busta. */
  lettura(coppie) {
    const classi = Object.fromEntries(Proposta.CLASSI.map(c => [c, 0]));
    let uguali = 0;
    for (const { grezza, riga, busta } of coppie) {
      const c = Proposta.leggi(rispostaPerCore(riga, grezza)).classe;
      classi[c]++;
      if (busta && busta.lettura.classe === c) uguali++;
    }
    return { esaminate: coppie.length, uguali, classi, somma: Object.values(classi).reduce((a, b) => a + b, 0) };
  },
  /* K07: i quattro pezzi della risposta grezza riletta contro il dossier della busta; ammesse solo le aggiunte del vincolo 5. */
  montaggio(coppie) {
    let confrontate = 0, uguali = 0;
    for (const { busta, grezza } of coppie) {
      if (!busta.dossier) continue;
      confrontate++;
      const e = estrai(JSON.parse(grezza)), l = Proposta.leggi({ presente: true, testo: e.testo, fineRegolare: e.fineRegolare, motivoFine: e.motivoFine });
      if (l.classe !== 'letta') continue;
      const pezzi = Proposta.pezzi(busta.dossier), attesi = Object.fromEntries(Proposta.PEZZI.map(k => [k, l.valore[k]]));
      if (JSON.stringify(pezzi) === JSON.stringify(attesi) && JSON.stringify(busta.dossier) === JSON.stringify(Proposta.monta(busta.frase, l.valore))) uguali++;
    }
    return { confrontate, uguali, diversi: confrontate - uguali };
  },
  /* K08: l'esito di `valida` ricalcolato sul dossier della busta, contro quello scritto. */
  struttura(buste) {
    const codici = {};
    let ricalcolati = 0, uguali = 0, valide = 0, nonValide = 0;
    for (const b of buste) {
      if (!b.dossier) continue;
      ricalcolati++;
      const v = Core.valida(b.dossier);
      if (v.ok) valide++; else nonValide++;
      v.errori.forEach(e => { codici[e.codice] = (codici[e.codice] || 0) + 1; });
      if (b.struttura && b.struttura.ok === v.ok && JSON.stringify(b.struttura.errori) === JSON.stringify(v.errori)) uguali++;
    }
    return { ricalcolati, uguali, diversi: ricalcolati - uguali, valide, nonValide, codici };
  },
  /* K12: decisioni sempre vuote; «approvat» solo come «approvata/e da Giacomo» nei testi del banco. */
  approvazione(buste, testi, testoModello = []) {
    const togli = t => testoModello.reduce((s, x) => x ? s.split(x).join('') : s, String(t));
    const conDecisioni = buste.filter(b => !Array.isArray(b.decisioni) || b.decisioni.length > 0).length;
    const parole = buste.reduce((n, b) => n + Confronto.approvazioniFuoriPosto(togli(JSON.stringify(b))), 0) +
      Object.values(testi).reduce((n, t) => n + Confronto.approvazioniFuoriPosto(togli(t)), 0);
    return { esaminate: buste.length, conDecisioni, parole };
  },
  /* K14: impronte della ricevuta contro il disco; nessun «passato» con visti diversi dagli attesi o a zero. */
  ricevuta(r, sulDisco) {
    const scritti = r.uscite || {}, nomi = Object.keys(sulDisco);
    const uguali = nomi.filter(f => scritti[f] === sulDisco[f]).length;
    const rifiuti = Object.entries(r.controlli || {}).filter(([, k]) => k.stato === 'passato' && !(k.visti === k.attesi && k.visti > 0)).length;
    return { file: nomi.length, uguali, mancanti: Object.keys(scritti).filter(f => !(f in sulDisco)).length, rifiuti };
  }
};

/* Ciò che il core deve sapere della risposta: c'è? com'è finita? (il core non sa da quale fornitore viene) */
function rispostaPerCore(riga, grezza) {
  if (riga.esito !== 'risposta' || typeof grezza !== 'string') return { presente: false, errore: riga.messaggio };
  const e = estrai(JSON.parse(grezza));
  return { presente: true, testo: e.testo, fineRegolare: e.fineRegolare, motivoFine: e.motivoFine };
}

const K = (sigla, nome, file, cosa) => ({ sigla, nome, file, cosaOsserva: cosa });
export function esito(k, visti, attesi, condizioni = true, seme = null) {
  k.visti = visti; k.attesi = attesi;
  if (seme) k.seme = seme;
  k.stato = attesi === 0 && visti === 0 ? 'nessun_caso' : (visti === attesi && visti > 0 && condizioni && (!seme || seme.visti >= 1)) ? 'passato' : 'fallito';
  return k;
}
const nonEseguito = (k, perche) => Object.assign(k, { stato: 'non_eseguito', visti: 0, attesi: 0, perche });

/* ── La verifica: legge il disco, rifà i conti, scrive verifica.json ───── */
export function verifica(out, ctx) {
  const D = approvate(), FC = fuoriCampione(), frasi = frasiDelBanco(), perId = new Map(frasi.map(f => [f.id, f]));
  const p = leggiJson(join(out, 'piano.json'));
  const righe = righeChiamate(out);
  const leggi = f => existsSync(join(out, f)) ? readFileSync(join(out, f), 'utf8') : null;
  const richieste = Object.fromEntries(p.chiamate.map(c => [c.richiesta, leggi(c.richiesta)]).filter(([, v]) => v !== null));
  const impRichieste = Object.fromEntries(Object.entries(richieste).map(([f, t]) => [f, sha(t)]));
  const grezze = Object.fromEntries(righe.filter(r => r.esito === 'risposta').map(r => [r.risposta, leggi(r.risposta)]).filter(([, v]) => v !== null));
  const buste = righe.map(r => ({ riga: r, busta: existsSync(join(out, 'buste', r.chiave + '.json')) ? leggiJson(join(out, 'buste', r.chiave + '.json')) : null }));
  const conBusta = buste.filter(x => x.busta);
  const rapportoMd = leggi('rapporto.md') || '';
  const confrontoFile = existsSync(join(out, 'confronto.json')) ? leggiJson(join(out, 'confronto.json')) : null;
  const c = {};
  const chiama = ctx.modo !== 'secco';

  // K01 · metro intatto
  {
    const k = K('K01', 'Metro intatto', Object.keys(IMPRONTE_METRO), 'byte di fixture, core e view del lotto 1; `valida` sulla fixture; totali contati');
    const imp = Object.fromEntries(Object.keys(IMPRONTE_METRO).map(f => [f, sha(readFileSync(join(REPO, f)))]));
    const t = Confronto.totali(D), v = Core.valida(D);
    const prove = [...Object.keys(IMPRONTE_METRO).map(f => imp[f] === IMPRONTE_METRO[f]), v.ok, ...Object.keys(TOTALI_K01).map(x => t[x] === TOTALI_K01[x])];
    c.K01 = esito(Object.assign(k, { impronte: imp, valida: v.ok, totali: t, totaliAttesiDalPacket: TOTALI_K01 }), prove.filter(Boolean).length, prove.length);
  }
  // K02 · parole
  {
    const k = K('K02', 'Parole', [FIXTURE.approvate, FIXTURE.fuori], 'segmenti prodotti dal core della proposta per le dieci frasi, contro la fixture');
    let ok = 0, parole = 0, segni = 0;
    const det = [];
    for (const f of D.frasi) { const s = Proposta.segmenta(f.id, f.testo); if (JSON.stringify(s) === JSON.stringify(f.segmenti)) ok++; else det.push(f.id);
      parole += s.filter(x => x.tipo === 'parola').length; segni += s.filter(x => x.tipo === 'punteggiatura').length; }
    for (const f of FC.frasi) { const s = Proposta.segmenta(f.id, f.testo); if (s.filter(x => x.tipo === 'parola').length === f.parole && s.filter(x => x.tipo === 'punteggiatura').length === f.punteggiatura) ok++; else det.push(f.id); }
    const t = Confronto.totali(D);
    c.K02 = esito(Object.assign(k, { paroleCampione: parole, puntiCampione: segni, paroleAttese: t.parole, puntiAttesi: t.frasi, diverse: det }),
      ok, D.frasi.length + FC.frasi.length, parole === t.parole && segni === t.frasi);
  }
  // K03 · prompt pulito
  {
    const k = K('K03', 'Prompt pulito', ['richieste/'], 'il testo delle istruzioni dentro ogni richiesta partita: dieci frasi, loro verbi, significati di riferimento');
    const r = controlli.prompt(Object.values(richieste), frasi);
    const primo = Object.values(richieste)[0];
    let seme = { visti: 0, attesi: '≥ 1' };
    if (primo) {
      const corpo = JSON.parse(primo); const testo = corpo.contents[0].parts[0].text;
      corpo.contents[0].parts[0].text = testo.replace('Rispondi', D.frasi[2].testo + ' Rispondi');
      seme = { visti: controlli.prompt([JSON.stringify(corpo)], frasi).occorrenze, attesi: '≥ 1', come: 'F03 incollata nelle istruzioni della prima richiesta' };
    }
    c.K03 = esito(Object.assign(k, { occorrenze: r.occorrenze, dove: r.dettagli }), r.lette, p.chiamate.length, r.occorrenze === 0, seme);
  }
  // K04 · piano rispettato
  {
    const k = K('K04', 'Piano rispettato', ['piano.json', 'richieste/', 'chiamate.jsonl'], 'richieste e righe di chiamata contro il piano, con le impronte');
    const r = controlli.piano(p, impRichieste, righe);
    const seme = { visti: controlli.piano(p, impRichieste, [...righe, { chiave: 'fuori-piano', esito: 'risposta' }]).fuoriPiano, attesi: '≥ 1', come: 'una riga di chiamata fuori piano' };
    const motivo = ctx.modo === 'secco' ? 'giro a secco: nessuna chiamata' : ctx.fermata ? 'fermo: ' + ctx.fermata.perche : ctx.finoAlGiro ? 'fermo dopo il giro ' + ctx.finoAlGiro + ' (--fino-al-giro)' : r.nonFatte ? 'non ancora fatte' : null;
    c.K04 = esito(Object.assign(k, r, { nonFattePerche: r.nonFatte ? motivo : null }), r.giuste, r.attese,
      r.fuoriPiano === 0 && r.doppie === 0 && r.improntaDiversa === 0 && r.fatte + r.nonFatte === r.attese && (!r.nonFatte || !!motivo), seme);
  }
  // K05 · risposta conservata
  {
    const k = K('K05', 'Risposta conservata', ['chiamate.jsonl', 'risposte/'], 'per ogni riga con risposta, il file e la sua impronta');
    if (!chiama) c.K05 = nonEseguito(k, 'giro a secco');
    else { const r = controlli.risposte(righe, grezze); const file = existsSync(join(out, 'risposte')) ? readdirSync(join(out, 'risposte')).filter(f => f.endsWith('.json')).length : 0;   // B8: solo i .json
      c.K05 = esito(Object.assign(k, { fileInRisposte: file }), r.uguali, r.attese, file === r.attese); }
  }
  // K06 · lettura
  {
    const k = K('K06', 'Lettura', ['risposte/', 'buste/'], 'la risposta grezza riletta dal disco e la classe che le dà il core, contro la busta');
    if (!chiama) c.K06 = nonEseguito(k, 'giro a secco');
    else { const r = controlli.lettura(buste.map(x => ({ riga: x.riga, grezza: grezze[x.riga.risposta], busta: x.busta })));
      c.K06 = esito(Object.assign(k, { classi: r.classi }), r.uguali, righe.length, r.somma === righe.length); }
  }
  // K07 · montaggio senza riscrittura
  {
    const k = K('K07', 'Montaggio senza riscrittura', ['risposte/', 'buste/'], 'i quattro pezzi del modello nella risposta grezza riletta, contro il dossier della busta');
    if (!chiama) c.K07 = nonEseguito(k, 'giro a secco');
    else {
      const coppie = conBusta.filter(x => x.busta.dossier).map(x => ({ busta: x.busta, grezza: grezze[x.riga.risposta] }));
      const r = controlli.montaggio(coppie);
      let seme = { visti: 0, attesi: '≥ 1', come: 'un montaggio che corregge un tratto' };
      // consegna 4a, M5: il seme non dà per scontata una parola. Corregge il lemma della prima voce che è un oggetto;
      // se non ce n'è (grammaticale vuota o con voci null), aggiunge una nota al dossier: è sempre una riscrittura
      if (coppie.length) { const b = copia(coppie[0].busta), f = b.dossier.frasi[0];
        const g = (Array.isArray(f.grammaticale) ? f.grammaticale : []).find(x => x && typeof x === 'object');
        if (g) g.lemma = String(g.lemma) + '·corretto'; else f.note = [...(Array.isArray(f.note) ? f.note : []), 'corretto dal montaggio'];
        seme.visti = controlli.montaggio([{ busta: b, grezza: coppie[0].grezza }]).diversi; }
      c.K07 = esito(k, r.uguali, coppie.length, r.diversi === 0, seme);
    }
  }
  // K08 · struttura
  {
    const k = K('K08', 'Struttura', ['buste/'], 'l’esito di `valida` ricalcolato sul dossier letto dalla busta, contro quello scritto');
    if (!chiama) c.K08 = nonEseguito(k, 'giro a secco');
    else { const r = controlli.struttura(conBusta.map(x => x.busta));
      c.K08 = esito(Object.assign(k, { valide: r.valide, nonValide: r.nonValide, codici: r.codici }), r.uguali, r.ricalcolati, r.valide + r.nonValide === r.ricalcolati); }
  }
  // K09 · confronto con l'approvato. Consegna 4a, M3: K09, K10 e K15 lavorano sulle buste rilette dal disco, non sui
  // dati che `chiudi` ha in memoria; K09 rifà il confronto da lì e lo paragona a confronto.json, voce per voce.
  const voci = buste.filter(x => x.busta).map(x => voceDaBusta(x.riga, x.busta, perId.get(x.riga.frase), D, FC));
  {
    const k = K('K09', 'Confronto con l’analisi di riferimento', ['buste/', FIXTURE.approvate, 'confronto.json'], 'rifà il confronto delle otto frasi dalle buste rilette dal disco e lo paragona a confronto.json, voce per voce');
    if (!chiama) c.K09 = nonEseguito(k, 'giro a secco');
    else {
      const campione = voci.filter(v => v.confrontabile);
      const ricalcolo = datiConfronto(voci, { perGiro: perGiroDi(voci, p) });
      const uguale = !!confrontoFile && JSON.stringify(confrontoFile) === JSON.stringify(ricalcolo);
      const nelFile = new Map(((confrontoFile && confrontoFile.voci) || []).map(z => [z.chiave, JSON.stringify(z)]));
      const diverse = ricalcolo.voci.filter(z => nelFile.get(z.chiave) !== JSON.stringify(z)).map(z => z.chiave);
      const conf = campione.filter(v => v.confronto);
      c.K09 = esito(Object.assign(k, { confrontate: conf.length, uguali: conf.filter(v => v.confronto.uguale).length, nonConfrontate: campione.length - conf.length,
        paroleUguali: conf.reduce((n, v) => n + v.confronto.grammaticale.uguali, 0), paroleViste: conf.reduce((n, v) => n + v.confronto.grammaticale.viste, 0),
        confrontoJsonUgualeAlRicalcolo: uguale, diverse }), campione.length, righe.filter(r => perId.get(r.frase).campione).length, uguale);
    }
  }
  // K10 · fuori campione: è un conto, non un giudizio sul modello (decisione del supervisore, seguito 3). Conta le buste
  // delle due frasi fuori campione rilette dal disco e scrive che cosa ha visto in ognuna; gli esiti stanno nel rapporto.
  {
    const k = K('K10', 'Fuori campione', ['buste/', FIXTURE.fuori], 'conta le buste delle due frasi fuori campione, rilette dal disco, e scrive in ognuna perimetro, dossier e dubbi; non giudica il modello');
    if (!chiama) c.K10 = nonEseguito(k, 'giro a secco');
    else { const fc = voci.filter(v => v.fuori);
      c.K10 = esito(Object.assign(k, { esiti: fc.map(v => ({ chiave: v.chiave, ...v.fuori })) }), fc.length, righe.filter(r => !perId.get(r.frase).campione).length); }
  }
  // K11 · dubbi visibili
  {
    const k = K('K11', 'Dubbi visibili', ['risposte/', 'buste/', 'rapporto.md'], 'quanti dubbi ci sono nella risposta grezza, nella busta e nel rapporto');
    if (!chiama) c.K11 = nonEseguito(k, 'giro a secco');
    else {
      const tabella = new Map();
      // basso B7: il titolo vero è l'ultimo a inizio riga; un motivo del modello che lo contiene non lo sposta
      const titolo = rapportoMd.lastIndexOf('\n## Dubbi per chiamata\n'), sezione = titolo >= 0 ? rapportoMd.slice(titolo) : '';
      for (const m of sezione.matchAll(/^\| ([^|]+?) \| (\d+) \|$/gm)) tabella.set(m[1], Number(m[2]));
      let lette = 0, uguali = 0;
      for (const x of conBusta) {
        if (x.busta.lettura.classe !== 'letta') continue;
        lette++;
        const l = Proposta.leggi(rispostaPerCore(x.riga, grezze[x.riga.risposta]));
        const nGrezza = l.classe === 'letta' ? l.valore.dubbi.length : -1;
        if (nGrezza === x.busta.dubbi.length && tabella.get(x.riga.chiave) === nGrezza) uguali++;
      }
      c.K11 = esito(Object.assign(k, { dubbiTotali: conBusta.reduce((n, x) => n + x.busta.dubbi.length, 0) }), uguali, lette);
    }
  }
  // K12 · nessuna approvazione
  {
    const k = K('K12', 'Nessuna approvazione', ['buste/', 'rapporto.md', 'verifica.json'], 'il campo delle decisioni di ogni busta e la radice «approva-t…» nelle uscite del banco, fuori da «… da Giacomo»');
    if (!chiama) c.K12 = nonEseguito(k, 'giro a secco');
    else {
      const testoModello = testiDelModello(conBusta.map(x => x.busta));
      const r = controlli.approvazione(conBusta.map(x => x.busta), { 'rapporto.md': rapportoMd, 'verifica.json': JSON.stringify(c) }, testoModello);
      const b0 = conBusta[0] ? copia(conBusta[0].busta) : null;
      const frase = 'Proposta ' + 'approva' + 'ta.';          // il seme non deve finire scritto nella ricevuta
      const seme = { visti: b0 ? controlli.approvazione([{ ...b0, decisioni: [{ dubbio: 0, scelta: 'seme' }] }], { seme: frase }).conDecisioni +
        controlli.approvazione([], { seme: frase }).parole : 0, attesi: '≥ 1', come: 'una busta con una decisione, e un testo che chiama «approva-t…» una proposta' };
      c.K12 = esito(Object.assign(k, { conDecisioni: r.conDecisioni, paroleFuoriPosto: r.parole }), r.esaminate - r.conDecisioni, righe.length, r.parole === 0 && r.conDecisioni === 0, seme);
    }
  }
  // K13 · cassa
  {
    const k = K('K13', 'Cassa', ['chiamate.jsonl', 'verifica.json'], 'la somma dei costi, le chiamate senza token dichiarati, il tetto');
    if (!chiama) c.K13 = nonEseguito(k, 'giro a secco');
    else {
      const conCosto = righe.filter(r => Number.isFinite(r.costoChf));
      const somma = conCosto.reduce((n, r) => n + r.costoChf, 0);
      c.K13 = esito(Object.assign(k, { sommaChf: somma, tetto: ctx.tetto, senzaToken: righe.filter(r => r.esito === 'risposta' && !r.tokenDichiarati).length,
        alCasoPeggiore: righe.filter(r => r.costoAlCasoPeggiore).reduce((n, r) => n + r.costoChf, 0), fermata: ctx.fermata || null }),
        conCosto.length, righe.length, somma <= ctx.tetto);
    }
  }
  // K15 · il banco vede gli errori (solo registrato)
  {
    const k = K('K15', 'Il banco vede gli errori', [FIXTURE.semi, 'cartella del giro registrato'], 'ogni seme visto dal controllo dichiarato nel seme');
    if (ctx.modo !== 'registrato') c.K15 = nonEseguito(k, 'solo nel giro registrato');
    else c.K15 = controlloSemi(k, ctx.semi, voci, rapportoMd);
  }
  // K14 · ricevuta (per ultima: guarda tutti gli altri)
  const ricevuta = {
    schema: 'mappai-grammatica-ricevuta@1', giro: out.split(sep).pop(), cartella: out, head: head(), modo: ctx.modo, data: new Date().toISOString(),
    ambiente: { node: process.version, piattaforma: process.platform },
    parametri: p.parametri, prompt: p.prompt, modelli: p.modelli, giri: p.giri, tetto: ctx.tetto, finoAlGiro: ctx.finoAlGiro || null,
    stima: ctx.stima, fermata: ctx.fermata || null, speso: righe.reduce((n, r) => n + (r.costoChf || 0), 0),
    moduli: Object.fromEntries(MODULI.map(f => [f, sha(readFileSync(join(REPO, f)))])),
    fixture: Object.fromEntries(Object.values(FIXTURE).map(f => [f, sha(readFileSync(join(REPO, f)))])),
    uscite: improntePresenti(out), controlli: c
  };
  {
    const k = K('K14', 'Ricevuta', ['verifica.json', 'tutta la cartella del giro'], 'le impronte della ricevuta contro i file sul disco; visti e attesi di ogni controllo');
    const r = controlli.ricevuta(ricevuta, improntePresenti(out));
    const finta = copia(ricevuta); finta.controlli.KS = { stato: 'passato', visti: 0, attesi: 0 };
    const seme = { visti: controlli.ricevuta(finta, ricevuta.uscite).rifiuti, attesi: '≥ 1', come: 'una ricevuta con «passato» e zero visti' };
    c.K14 = esito(Object.assign(k, { rifiuti: r.rifiuti, mancanti: r.mancanti }), r.uguali, r.file, r.rifiuti === 0 && r.mancanti === 0, seme);
  }
  ricevuta.controlli = Object.fromEntries(Object.keys(c).sort().map(x => [x, c[x]]));
  writeFileSync(join(out, 'verifica.json'), JSON.stringify(ricevuta, null, 2) + '\n');
  return ricevutaTorna(leggiJson(join(out, 'verifica.json')), improntePresenti(out));
}

/* La ricevuta riletta dal disco deve tornare con i file del giro: nessun «passato» a zero visti, nessuna impronta diversa. */
export function ricevutaTorna(riletta, sulDisco) {
  const dopo = controlli.ricevuta(riletta, sulDisco);
  if (dopo.rifiuti || dopo.uguali !== dopo.file || dopo.mancanti) throw new Error('La ricevuta riletta non torna con i file del giro: fermati.');
  return riletta;
}

function head() {
  const r = spawnSync('git', ['--no-optional-locks', 'rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8', timeout: 10000 });
  return r.status === 0 ? r.stdout.trim() : 'non leggibile';
}

/* I testi che vengono dal modello (note, dubbi, significati, lemmi): K12 non li conta, sono parole sue. */
function testiDelModello(buste) {
  const t = [];
  for (const b of buste) {
    if (b.perimetro && b.perimetro.nota) t.push(b.perimetro.nota);
    for (const d of b.dubbi || []) { t.push(d.motivo); (d.alternative || []).forEach(a => t.push(a)); }
    if (b.dossier) { const c = b.dossier.costruzioni[0]; t.push(c.significato, c.lemma); }
  }
  return t.filter(x => typeof x === 'string' && x).sort((a, b) => b.length - a.length);
}

/* K15: ogni seme deve essere visto dal controllo che il seme dichiara. */
function controlloSemi(k, semi, voci, rapportoMd) {
  const per = new Map(voci.map(v => [v.chiave, v]));
  const v = s => per.get('registrato__' + s.id);
  const giuste = { viste: 0, valide: 0, uguali: 0 };
  const errori = { visti: 0, validatore: 0, confronto: 0, giacomo: 0 }, mancati = [];
  for (const s of semi.giuste) { const x = v(s); if (!x) { mancati.push(s.id); continue; } giuste.viste++; if (x.stato.struttura === 'valida') giuste.valide++; if (x.confronto && x.confronto.uguale) giuste.uguali++;
    if (!(x.stato.struttura === 'valida' && x.confronto && x.confronto.uguale)) mancati.push(s.id); }   // la ricevuta dice quale giusta non torna
  for (const s of semi.errori) {
    const x = v(s); let visto = false;
    if (x && s.vistoDa === 'validatore') { const codici = new Set((x.busta.struttura ? x.busta.struttura.errori : []).map(e => e.codice));
      visto = x.stato.struttura === 'non_valida' && s.codici.every(cd => codici.has(cd)); }
    if (x && s.vistoDa === 'confronto') visto = x.stato.struttura === 'valida' && !!x.confronto && !x.confronto.uguale && JSON.stringify(x.confronto.livelliDiversi) === JSON.stringify(s.livelli);
    if (x && s.vistoDa === 'giacomo') { const sg = x.confronto && x.confronto.costruzione.significato;
      visto = x.stato.struttura === 'valida' && !!x.confronto && x.confronto.uguale && sg.proposto !== sg.approvato && rapportoMd.includes(sg.proposto) && rapportoMd.includes(sg.approvato); }
    if (visto) { errori.visti++; errori[s.vistoDa]++; } else mancati.push(s.id);
  }
  const rotte = { viste: 0, visteNellaClasse: 0 };
  for (const s of semi.rotte) { const x = v(s); if (!x) continue; rotte.viste++;
    const ok = x.busta.lettura.classe === s.classe && (!s.senzaToken || (x.riga.tokenDichiarati === false && x.riga.costoAlCasoPeggiore === true));
    if (ok) rotte.visteNellaClasse++; else mancati.push(s.id); }
  const fuoriCampione = { viste: 0, comeDichiarato: 0 };
  for (const s of semi.fuoriCampione) { const x = v(s); if (!x) continue; fuoriCampione.viste++;
    if (x.busta.lettura.classe === s.classe && x.fuori && x.fuori.rispettato === s.atteso) fuoriCampione.comeDichiarato++; else mancati.push(s.id); }
  const dichiarati = { validatore: semi.errori.filter(s => s.vistoDa === 'validatore').length, confronto: semi.errori.filter(s => s.vistoDa === 'confronto').length,
    giacomo: semi.errori.filter(s => s.vistoDa === 'giacomo').length };
  const attesi = semi.giuste.length + semi.errori.length + semi.rotte.length + semi.fuoriCampione.length;
  const visti = Math.min(giuste.valide, giuste.uguali) + errori.visti + rotte.visteNellaClasse + fuoriCampione.comeDichiarato;
  return esito(Object.assign(k, { giuste, errori, erroriDichiarati: dichiarati, rotte, fuoriCampione, mancati }), visti, attesi,
    errori.validatore === dichiarati.validatore && errori.confronto === dichiarati.confronto && errori.giacomo === dichiarati.giacomo);
}

/* ── Buste, confronto, rapporto (dal disco) ───────────────────────────── */
/* Una voce del giro da una busta: stato rivalidato, confronto (solo dossier validi delle otto frasi), esito fuori
   campione. La usano `chiudi`, sulla busta appena scritta, e `verifica`, sulla busta riletta dal disco (M3). */
function voceDaBusta(r, b, f, D, FC) {
  const stato = Proposta.stato(b);
  const voce = { chiave: r.chiave, modello: r.modello, giro: r.giro, frase: r.frase, riga: r, busta: b, stato, confrontabile: f.campione, confronto: null, fuori: null };
  if (f.campione && b.dossier && stato.struttura === 'valida') voce.confronto = Confronto.confronta(b.dossier, D, f.id);
  if (!f.campione) voce.fuori = Confronto.esitoFuoriCampione(b, FC.frasi.find(x => x.id === f.id), Proposta.segmenta(f.id, f.testo));
  return voce;
}
/* I numeri di ogni giro per la regola della decisione 8. */
function perGiroDi(voci, p) {
  const perGiro = {};
  for (const m of p.modelli) perGiro[m] = Array.from({ length: p.giri }, (_, i) => {
    const g = i + 1, v = voci.filter(x => x.modello === m && x.giro === g), pianificate = p.chiamate.filter(c => c.modello === m && c.giro === g).length;
    const camp = v.filter(x => x.confrontabile), fc = v.filter(x => x.fuori);
    return { completo: v.length === pianificate && pianificate > 0, frasi: camp.length, valide: camp.filter(x => x.stato.struttura === 'valida').length,
      uguali: camp.filter(x => x.confronto && x.confronto.uguale).length, fuoriCampione: fc.length, perCerta: fc.filter(x => x.fuori.perCerta).length };
  });
  return perGiro;
}
function datiConfronto(voci, ctx) {
  return { nota: 'Confronto con le analisi di riferimento approvate da Giacomo, solo per le otto frasi del campione. Il significato del verbo non si conta.',
    perModelloGiro: ctx.perGiro, voci: voci.filter(v => v.confrontabile).map(v => ({ chiave: v.chiave, modello: v.modello, giro: v.giro, frase: v.frase,
      confrontata: !!v.confronto, stato: v.stato, confronto: v.confronto })) };
}

/* Scrive buste, confronto e rapporto dalle righe e dalle risposte sul disco, poi la verifica. Esportata perché le buste
   dei giri veri si possano ricomporre su una copia della cartella e confrontare byte per byte (consegna 4a). */
export function chiudi(out, ctx) {
  const D = approvate(), FC = fuoriCampione(), frasi = new Map(frasiDelBanco().map(f => [f.id, f]));
  const p = leggiJson(join(out, 'piano.json')), righe = righeChiamate(out), improntaCore = sha(readFileSync(join(REPO, 'public/js/mappai-grammatica-core.js')));
  if (righe.length) mkdirSync(join(out, 'buste'), { recursive: true });
  const voci = [];
  for (const r of righe) {
    const f = frasi.get(r.frase);
    const grezza = r.esito === 'risposta' ? readFileSync(join(out, r.risposta), 'utf8') : null;
    const generazione = { fornitore: r.modello === 'registrato' ? 'registrato' : 'google', modello: r.modello, parametri: p.parametri, prompt: p.prompt, chiamata: r.chiave,
      giro: r.giro, ms: r.ms, http: r.http, tentativi429: r.tentativi429 || 0, motivoFine: r.motivoFine || null, token: r.token || null,
      tokenDichiarati: !!r.tokenDichiarati, improntaRisposta: r.improntaRisposta || null };
    const b = Proposta.componi({ frase: { id: f.id, testo: f.testo }, generazione, risposta: rispostaPerCore(r, grezza), improntaCore });
    writeFileSync(join(out, 'buste', r.chiave + '.json'), JSON.stringify(b, null, 2) + '\n');
    voci.push(voceDaBusta(r, b, f, D, FC));
  }
  const perGiro = perGiroDi(voci, p);
  const c2 = { ...ctx, voci, perGiro };
  if (righe.length) {
    writeFileSync(join(out, 'confronto.json'), JSON.stringify(datiConfronto(voci, c2), null, 2) + '\n');
    writeFileSync(join(out, 'rapporto.md'), Confronto.rapporto({ nome: out.split(sep).pop(), modo: ctx.modo, modelli: p.modelli, giri: p.giri, tetto: ctx.tetto,
      prompt: p.prompt, notaPrompt: p.prompt.versione === Prompt.VERSIONE ? Prompt.NOTA_VERSIONE : null,
      tettoUscita: TETTO_USCITA, previste: p.chiamate.length, voci, D, fermata: ctx.fermata, speso: righe.reduce((n, r) => n + (r.costoChf || 0), 0), perGiro }));
  }
  return verifica(out, c2);
}

/* ═══ IL GIRO ═════════════════════════════════════════════════════════ */
export async function giro(o = {}) {
  const modo = o.modo;
  if (!['secco', 'registrato', 'chiama'].includes(modo)) throw new Error('Modo sconosciuto: usa --secco, --registrato o --chiama.');
  const oggi = o.oggi || new Date();
  const modelli = o.modelli || [...MODELLI_DECISI];
  for (const m of modelli) if (!MODELLI_DECISI.includes(m)) throw new Error('Il modello ' + m + ' non è fra i modelli decisi da Giacomo (' + MODELLI_DECISI.join(', ') + ').');
  if (new Set(modelli).size !== modelli.length || !modelli.length) throw new Error('Elenco dei modelli vuoto o ripetuto.');
  const giri = o.giri === undefined ? GIRI_DECISI : o.giri;
  if (!Number.isInteger(giri) || giri < 1 || giri > GIRI_DECISI) throw new Error('giri: da 1 a ' + GIRI_DECISI + ' (decisione di Giacomo).');
  const tetto = o.tetto === undefined ? TETTO_DECISO : o.tetto;
  if (!(typeof tetto === 'number' && tetto > 0 && tetto <= TETTO_DECISO)) throw new Error('tetto: più di zero e al massimo ' + TETTO_DECISO + ' CHF (decisione di Giacomo).');
  const finoAlGiro = o.finoAlGiro;
  if (finoAlGiro !== undefined && (!Number.isInteger(finoAlGiro) || finoAlGiro < 1 || finoAlGiro > giri)) throw new Error('--fino-al-giro: da 1 a ' + giri + '.');
  if (modo !== 'chiama' && (o.riprendi || finoAlGiro)) throw new Error('--riprendi e --fino-al-giro valgono solo con --chiama.');
  const semi = modo === 'registrato' ? (o.semi || semiDelleProposte()) : null;
  const log = o.log || (() => {});
  const { piano: p, corpi } = piano({ modo, modelli, giri, tetto, semi });

  // la chiamata: finta nel registrato, data dal chiamante nelle prove, quella importata con --chiama
  let chat = o.chat || null;
  if (modo === 'registrato') chat = chatRegistrata(semi);
  if (modo === 'chiama' && !chat) {
    const Gem = await import('../errori-seminati/gemini-chat.mjs');
    Gem.controllaAmbiente();
    chat = (corpo, contesto) => Gem.chat(corpo, contesto);
  }

  // stima prima di creare la cartella: con --chiama non si parte se il caso peggiore passa il tetto
  let fatte = new Set(), speso = 0;
  if (o.riprendi) {
    const ass = resolve(o.out);
    if (existsSync(join(ass, 'piano.json'))) {
      const vecchio = leggiJson(join(ass, 'piano.json'));
      const firma = x => JSON.stringify({ prompt: x.prompt, parametri: x.parametri, modelli: x.modelli, giri: x.giri, chiamate: x.chiamate.map(c => [c.chiave, c.impronta]) });
      if (firma(vecchio) !== firma(p)) throw new Error('La cartella da riprendere ha un piano diverso (prompt, modelli, giri o richieste): non riprendo.');
      const r = righeChiamate(ass); fatte = new Set(r.map(x => x.chiave)); speso = r.reduce((n, x) => n + (x.costoChf || 0), 0);
      // consegna 4a, M1: una risposta in risposte/ senza la sua riga verrebbe richiesta e ripagata a ogni ripresa.
      // Ci si ferma qui, prima di stima e conferma, senza chiamare niente: che cosa farne lo decide Giacomo.
      const conRiga = new Set(r.filter(x => x.esito === 'risposta').map(x => x.chiave + '.json'));
      const orfane = existsSync(join(ass, 'risposte')) ? readdirSync(join(ass, 'risposte')).filter(f => f.endsWith('.json') && !conRiga.has(f)).sort() : [];
      if (orfane.length) throw new Error('Nella cartella da riprendere ci sono ' + orfane.length + ' risposte senza la loro riga in chiamate.jsonl: ' +
        orfane.join(', ') + '. Non riprendo e non chiamo niente: che cosa farne lo decide Giacomo.');
    }
  }
  const s = stima(p, oggi);
  // con --fino-al-giro N la stima che decide se partire conta solo le chiamate non fatte fino al giro N (rilievo M4 del
  // supervisore): così il secondo giro sta nel tetto rimasto, un giro alla volta. La cassa resta quella di sempre.
  const oltre = finoAlGiro ? p.chiamate.filter(c => c.giro > finoAlGiro).map(c => c.chiave) : [];
  const daFare = stima(p, oggi, new Set([...fatte, ...oltre]));
  if (modo === 'chiama' && !o.saltaControlloStima && speso + daFare.chf > tetto)
    throw new Error('La stima del caso peggiore (' + (speso + daFare.chf).toFixed(2) + ' CHF, già spesi ' + speso.toFixed(2) + ') supera il tetto di ' + tetto + ' CHF: fermati e dillo a Giacomo.');

  const out = destinazione(o.out, { riprendi: !!o.riprendi, consentiTemporanea: !!o.consentiTemporanea });
  if (!o.riprendi) {
    writeFileSync(join(out, 'piano.json'), JSON.stringify({ ...p, stima: s }, null, 2) + '\n', { flag: 'wx' });
    mkdirSync(join(out, 'richieste'));
    for (const c of p.chiamate) writeFileSync(join(out, c.richiesta), corpi[c.chiave], { flag: 'wx' });
  }
  const ctx = { modo, tetto, finoAlGiro, stima: s, semi, fermata: null };
  log(righeStima(s, tetto, modo, modo === 'chiama' && (finoAlGiro || o.riprendi) ? { chiamate: daFare.chiamate, chf: daFare.chf, speso } : null));
  if (modo === 'secco') return { out, verifica: chiudi(out, ctx) };

  if (modo === 'chiama') {
    const conferma = o.conferma || chiediConferma;
    if (!(await conferma(daFare, speso))) { log('Niente chiamate.'); return { out, verifica: chiudi(out, ctx) }; }
  }
  mkdirSync(join(out, 'risposte'), { recursive: true });
  const soldi = cassa(tetto, speso);
  const corsie = p.modelli.map(m => p.chiamate.filter(c => c.modello === m && (!finoAlGiro || c.giro <= finoAlGiro)));
  async function una(c) {
    const testo = readFileSync(join(out, c.richiesta), 'utf8');
    if (sha(testo) !== c.impronta) throw new Error('La richiesta ' + c.chiave + ' sul disco non è quella del piano: fermati.');
    const previsto = casoPeggiore(testo.length, prezzo(c.modello, oggi));
    if (!soldi.prenota(previsto)) {
      ctx.fermata = ctx.fermata || { dove: c.chiave, perche: 'il tetto di ' + tetto + ' CHF non basterebbe per il caso peggiore di questa chiamata (' + previsto.toFixed(4) +
        ' CHF; speso finora ' + soldi.speso.toFixed(4) + ' CHF)' };
      return false;
    }
    const base = { chiave: c.chiave, modello: c.modello, frase: c.frase, giro: c.giro, ripetizione: c.ripetizione, improntaRichiesta: c.impronta, data: new Date().toISOString() };
    const t0 = Date.now();
    let fatto;
    try { fatto = await chat(JSON.parse(testo), { model: c.modello, provider: 'google' }, c); }
    catch (e) {
      appendFileSync(join(out, 'chiamate.jsonl'), JSON.stringify({ ...base, esito: 'errore', messaggio: pulisci(e && e.message || e).slice(0, 500),
        http: e && e.http || null, ms: Date.now() - t0, tokenDichiarati: false, token: null, costoChf: 0 }) + '\n');
      soldi.paga(previsto, 0);
      log(c.chiave + ': errore del fornitore');
      return true;
    }
    // la risposta si scrive PRIMA di leggerla: quello che è stato pagato resta (GUIDA, trappola 41)
    const grezza = JSON.stringify(fatto.risposta);
    writeFileSync(join(out, 'risposte', c.chiave + '.json'), grezza, { flag: 'wx' });
    const u = uso(fatto.risposta), pr = prezzo(c.modello, oggi);
    const costo = u.dichiarati ? costoDichiarato(u, pr) : previsto;
    appendFileSync(join(out, 'chiamate.jsonl'), JSON.stringify({ ...base, esito: 'risposta', http: fatto.http, ms: fatto.ms, tentativi429: fatto.tentativi429 || 0,
      motivoFine: estrai(fatto.risposta).motivoFine, token: { ingresso: u.ingresso, uscita: u.uscita, ragionamento: u.ragionamento, ...(u.nascosti ? { nascosti: u.nascosti } : {}) }, tokenDichiarati: u.dichiarati,
      costoChf: costo, costoAlCasoPeggiore: !u.dichiarati, risposta: 'risposte/' + c.chiave + '.json', improntaRisposta: sha(grezza) }) + '\n');
    soldi.paga(previsto, costo);
    log(c.chiave + ': ' + (estrai(fatto.risposta).motivoFine || 'senza motivo di fine') + ', ' + (u.dichiarati ? (u.ragionamento === null ? 'ragionamento non dichiarato' : u.ragionamento + ' token di ragionamento') : 'token non dichiarati') + ', ' + costo.toFixed(4) + ' CHF');
    return true;
  }
  // consegna 4a, M2: un'eccezione dentro una chiamata ferma anche l'altra corsia prima della sua chiamata successiva;
  // si aspettano le chiamate in volo, si scrivono buste, rapporto e ricevuta con la fermata, poi si esce con errore
  let caduta = null;
  await Promise.all(corsie.map(async corsia => {
    for (const c of corsia) { if (ctx.fermata) return; if (fatte.has(c.chiave)) continue; let andata;
      try { andata = await una(c); }
      catch (e) { caduta = caduta || e; ctx.fermata = ctx.fermata || { dove: c.chiave, perche: 'errore nel banco: ' + pulisci(e && e.message || e) }; return; }
      if (!andata) return; }
  }));
  const v = chiudi(out, ctx);
  log('Speso ' + v.speso.toFixed(4) + ' CHF (dai token dichiarati; il conto vero lo vede solo Giacomo).' + (ctx.fermata ? ' Fermo: ' + ctx.fermata.perche + '.' : ''));
  if (caduta) throw new Error('Fermo: ' + ctx.fermata.perche + ' (prima di ' + ctx.fermata.dove + '). Buste, rapporto e ricevuta sono scritti: fermati e dillo a Giacomo.');
  return { out, verifica: v };
}

/* passo = { chiamate, chf, speso } quando --chiama va a passi (--fino-al-giro o --riprendi): decide il passo, non il totale. */
function righeStima(s, tetto, modo, passo) {
  const fr = x => x.toFixed(2) + ' CHF';
  const passoOk = passo && passo.speso + passo.chf <= tetto;
  const sopra = s.chf <= tetto ? '' : passoOk ? ' · tutte insieme superano il tetto: si va a passi'
    : modo === 'chiama' ? ' · SUPERA IL TETTO: fermati e dillo a Giacomo' : ' · tutte insieme superano il tetto: con --chiama si va a passi (--fino-al-giro)';
  return ['Stima del caso peggiore (' + s.ipotesi + '), ' + s.data + ':',
    ...Object.entries(s.perModello).map(([m, x]) => '  ' + m.padEnd(20) + fr(x) + '  (' + s.prezzi[m].ingresso + ' / ' + s.prezzi[m].uscita + ' per 1M token)'),
    '  totale ' + s.chiamate + ' chiamate: ' + fr(s.chf) + ' · tetto ' + fr(tetto) + sopra,
    ...(passo ? ['  questo passo: ' + passo.chiamate + ' chiamate, ' + fr(passo.chf) + (passo.speso ? ' (già spesi ' + fr(passo.speso) + ')' : '') + (passoOk ? ' · sta nel tetto' : ' · non sta nel tetto')] : []),
    '  prezzi: ' + s.fonte + (modo === 'registrato' ? ' · giro registrato: nessuna spesa vera' : '')].join('\n');
}

async function chiediConferma(daFare, speso) {
  console.log('Da fare: ' + daFare.chiamate + ' chiamate, caso peggiore ' + daFare.chf.toFixed(2) + ' CHF' + (speso ? ' (già spesi ' + speso.toFixed(2) + ' CHF)' : '') + '.');
  const rl = (await import('node:readline/promises')).createInterface({ input: process.stdin, output: process.stdout });
  const ok = (await rl.question('Scrivi sì e premi Invio per partire: ')).trim().toLowerCase();
  rl.close();
  return ['sì', 'si'].includes(ok);
}

/* ── Riga di comando ──────────────────────────────────────────────────── */
function opzioni(args) {
  const o = {}, modi = { '--secco': 'secco', '--registrato': 'registrato', '--chiama': 'chiama' };
  const valore = k => { const v = args.shift(); if (v === undefined || v.startsWith('--')) throw new Error('Manca il valore di ' + k + '.'); return v; };
  const visti = new Set();
  while (args.length) {
    const k = args.shift();
    if (visti.has(k)) throw new Error('Opzione ripetuta: ' + k); visti.add(k);
    if (modi[k]) { if (o.modo) throw new Error('Un modo solo: --secco, --registrato o --chiama.'); o.modo = modi[k]; }
    else if (k === '--out') o.out = valore(k);
    else if (k === '--modelli') o.modelli = valore(k).split(',').map(x => x.trim()).filter(Boolean);
    else if (k === '--giri') o.giri = Number(valore(k));
    else if (k === '--tetto-chf') o.tetto = Number(valore(k));
    else if (k === '--fino-al-giro') o.finoAlGiro = Number(valore(k));
    else if (k === '--riprendi') o.riprendi = true;
    else throw new Error('Opzione sconosciuta: ' + k);
  }
  if (!o.modo || !o.out) throw new Error('Uso: node tools/grammatica/genera.mjs --secco|--registrato|--chiama --out CARTELLA_NUOVA [--modelli a,b] [--giri 3] [--tetto-chf 5] [--fino-al-giro 1] [--riprendi]');
  return o;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = opzioni(process.argv.slice(2));
    // solo con il finto server locale delle prove (GEMINI_BASE_URL_TEST) l'uscita può stare in una cartella temporanea
    o.consentiTemporanea = !!process.env.GEMINI_BASE_URL_TEST;
    o.log = s => console.log(pulisci(s));
    const { out, verifica: v } = await giro(o);
    const righe = Object.values(v.controlli).map(k => '  ' + k.sigla + ' ' + k.stato.padEnd(12) + ' visti ' + k.visti + ' / attesi ' + k.attesi + ' · ' + k.nome);
    console.log(pulisci('\nControlli (' + v.modo + '):\n' + righe.join('\n') + '\nUscite in ' + out));
    if (Object.values(v.controlli).some(k => k.stato === 'fallito')) process.exitCode = 1;
  } catch (e) {
    console.error('✗ ' + pulisci(e && e.message || e));
    process.exitCode = 1;
  }
}
