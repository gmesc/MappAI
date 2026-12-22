// Packet 0151 · ADR 0033: il banco della proposta (piano, a secco, registrato, chiamate su un finto server),
// il confronto con l'analisi approvata e il testo della richiesta. Nessuna rete vera, nessuna chiave vera.
// Ogni prova conta che cosa ha visto e lo confronta con l'atteso: zero visti non vale mai passato.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const RADICE = path.join(__dirname, '..');
const core = require('../public/js/mappai-grammatica-core.js');
const P = require('../public/js/mappai-grammatica-proposta-core.js');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/grammatica/otto-frasi.json'), 'utf8'));
const SEMI = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/grammatica/semi-proposte.json'), 'utf8'));
const copia = x => JSON.parse(JSON.stringify(x));
const carica = f => import(pathToFileURL(path.join(RADICE, 'tools/grammatica', f)).href);
// B14 (gate di chiusura): le cartelle temporanee delle prove si tolgono alla fine del file.
const TEMPORANEE = [];
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'g0151-')); TEMPORANEE.push(d); return d; };
test.after(() => { for (const d of TEMPORANEE) fs.rmSync(d, { recursive: true, force: true }); });
const nuova = () => path.join(temp(), 'giro');
const leggiJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const righe = out => fs.existsSync(path.join(out, 'chiamate.jsonl')) ? fs.readFileSync(path.join(out, 'chiamate.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const passato = k => k.stato === 'passato' && k.visti === k.attesi && k.visti > 0;
const senzaRete = async fn => {
  const vera = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('rete chiamata durante una prova senza rete'); };
  try { return await fn(); } finally { globalThis.fetch = vera; }
};

// Attesi scritti a mano dall'ADR e dal packet (§5, vincolo 13): servono ad accorgersi se la fixture cambia.
const A_MANO = { frasi: 8, parole: 43, gruppi: 30, argomenti: 19, attributi: 1, circostanti: 1, espansioni: 3 };
const VERBI_E_FRASI_A_MANO = ['consegna', 'consegno', 'abita', 'legge', 'presenta', 'saluta', 'vede', 'salutata',
  'consegnare', 'abitare', 'leggere', 'presentare', 'salutare', 'vedere'];

/* ── Il testo della richiesta ─────────────────────────────────────────── */

test('prompt · ha una versione e un’impronta, e le istruzioni sono uguali per ogni frase', async () => {
  const Pr = await carica('prompt-analisi.mjs');
  assert.match(Pr.VERSIONE, /^grammatica-analisi@\d+$/);
  assert.match(Pr.impronta(), /^[0-9a-f]{64}$/);
  const a = Pr.parti(Pr.testoRichiesta({ id: 'F03', testo: D.frasi[2].testo, segmenti: P.segmenta('F03', D.frasi[2].testo) }));
  const b = Pr.parti(Pr.testoRichiesta({ id: 'X02', testo: 'La maestra è salutata da Luca.', segmenti: P.segmenta('X02', 'La maestra è salutata da Luca.') }));
  assert.equal(a.istruzioni, b.istruzioni);
  assert.equal(a.istruzioni, Pr.istruzioni());
  assert.ok(a.dati.includes('F03-p04 Lugano'));
});

test('prompt · il vocabolario delle istruzioni è quello del core del lotto 1 (letto dal suo sorgente)', async () => {
  const Pr = await carica('prompt-analisi.mjs');
  const src = fs.readFileSync(path.join(RADICE, 'public/js/mappai-grammatica-core.js'), 'utf8');
  const prendi = nome => { const m = new RegExp('const ' + nome + ' = (\\{[\\s\\S]*?\\}|\\[[\\s\\S]*?\\]);').exec(src); return vm.runInNewContext('(' + m[1] + ')'); };
  const atteso = { categorie: prendi('categorie'), valori: prendi('valori'), ruoliLogici: prendi('ruoliLogici'), ruoliPosti: prendi('ruoliPosti') };
  assert.deepEqual(copia(Pr.VOCABOLARIO), copia(atteso));
  assert.equal(Object.keys(atteso.categorie).length, 7);
});

test('prompt · l’esempio delle istruzioni rispetta il contratto e non usa le dieci frasi', async () => {
  const Pr = await carica('prompt-analisi.mjs');
  const { frase, risposta } = Pr.ESEMPIO;
  assert.equal(P.forma(risposta).length, 0);
  const d = P.monta(frase, risposta);
  d.frasi[0].origine.riferimentoCampione = 'F01';         // solo per provarlo: l'esempio non è del campione
  assert.deepEqual(core.valida(d), { ok: true, errori: [] });
  assert.ok(Pr.istruzioni().includes(JSON.stringify(risposta)));
  const parole = new Set(VERBI_E_FRASI_A_MANO);
  const usate = frase.testo.toLowerCase().match(/\p{L}+/gu).filter(w => parole.has(w));
  assert.deepEqual(usate, []);
});

test('prompt @2 · il lemma di un articolo è la parola scritta, in minuscolo (Giacomo, 15/11: «Nuovo prompt e nuovo giro»)', async () => {
  const Pr = await carica('prompt-analisi.mjs');
  assert.equal(Pr.VERSIONE, 'grammatica-analisi@2');
  assert.ok(Pr.istruzioni().includes(Pr.REGOLA_LEMMA_ARTICOLI));
  assert.match(Pr.REGOLA_LEMMA_ARTICOLI, /articol/i);
  assert.match(Pr.REGOLA_LEMMA_ARTICOLI, /minuscol/i);
  // è la convenzione dell'analisi approvata: ogni articolo ha per lemma la sua parola scritta, in minuscolo
  const articoli = D.frasi.flatMap(f => f.grammaticale.filter(g => g.categoria === 'articolo').map(g => [g.lemma, f.segmenti.find(s => s.id === g.segmentoId).testo]));
  assert.ok(articoli.length > 0);
  for (const [lemma, scritta] of articoli) assert.equal(lemma, scritta.toLowerCase());
  // e l'esempio delle istruzioni la rispetta
  const es = Pr.ESEMPIO, seg = P.segmenta(es.frase.id, es.frase.testo);
  const artEs = es.risposta.grammaticale.filter(g => g.categoria === 'articolo');
  assert.ok(artEs.length > 0);
  for (const g of artEs) assert.equal(g.lemma, seg.find(s => s.id === g.segmentoId).testo.toLowerCase());
});

test('ragionamento · se Google non dichiara i token del ragionamento resta «non dichiarato», non zero', async () => {
  const G = await carica('genera.mjs');
  // consegna 4a: `uso` porta anche i token nascosti (totale dichiarato meno la somma), zero qui
  assert.deepEqual(G.uso({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } }), { dichiarati: true, ingresso: 10, uscita: 5, ragionamento: null, nascosti: 0 });
  assert.equal(G.uso({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 0 } }).ragionamento, 0);
  const out = nuova();
  const chat = async () => ({ risposta: { candidates: [{ content: { role: 'model', parts: [{ text: 'non è JSON' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 } }, stato: { finishReason: 'STOP' }, ms: 1, http: 200, tentativi429: 0 });
  await senzaRete(() => G.giro({ modo: 'chiama', out, consentiTemporanea: true, chat, conferma: async () => true, finoAlGiro: 1 }));
  const r = righe(out);
  assert.equal(r.length, 20);
  assert.ok(r.every(x => x.token.ragionamento === null && x.tokenDichiarati === true));
  const argon = r.find(x => x.modello === 'gemini-4-argon');
  assert.ok(Math.abs(argon.costoChf - (1000 * 2 + 100 * 10) / 1e6) < 1e-12, String(argon.costoChf));
  const rapporto = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  const riga = rapporto.split('\n').find(l => l.startsWith('| gemini-4-argon | 10 |'));
  assert.ok(riga && riga.includes('non dichiarato'), riga);
});

test('K03 · nelle istruzioni partite nessuna delle dieci frasi né dei loro verbi; il seme con F03 si vede', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'secco', out, consentiTemporanea: true, oggi: new Date('2026-11-15T12:00:00Z') }));
  const v = leggiJson(path.join(out, 'verifica.json'));
  const k = v.controlli.K03;
  assert.ok(passato(k), JSON.stringify(k));
  assert.equal(k.visti, 60);
  assert.equal(k.occorrenze, 0);
  assert.ok(k.seme.visti >= 1, 'il seme con F03 nelle istruzioni deve dare almeno una occorrenza');
  // lo stesso controllo, a mano, su una richiesta con F03 incollata nelle istruzioni
  const frasi = G.frasiDelBanco();
  const richiesta = fs.readFileSync(path.join(out, 'richieste', fs.readdirSync(path.join(out, 'richieste'))[0]), 'utf8');
  const sporca = richiesta.replace('Rispondi', D.frasi[2].testo + ' Rispondi');
  assert.notEqual(sporca, richiesta);
  assert.ok(G.controlli.prompt([sporca], frasi).occorrenze >= 1);
  assert.equal(G.controlli.prompt([richiesta], frasi).occorrenze, 0);
  const verbi = G.verbiDelleFrasi(frasi);
  for (const w of VERBI_E_FRASI_A_MANO) assert.ok(verbi.includes(w), w);
});

test('richieste · al modello vanno frase e parole; per F08 anche F07; mai contesto, note o riferimenti', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'secco', out, consentiTemporanea: true }));
  const piano = leggiJson(path.join(out, 'piano.json'));
  let viste = 0;
  for (const c of piano.chiamate) {
    const corpo = leggiJson(path.join(out, c.richiesta));
    const testo = corpo.contents[0].parts[0].text;
    assert.deepEqual(corpo.generationConfig, { temperature: 0.3, maxOutputTokens: 8192 });
    assert.ok(!('thinkingConfig' in corpo.generationConfig) && !('responseSchema' in corpo.generationConfig) && !('responseMimeType' in corpo.generationConfig));
    assert.equal(testo.includes('Luca saluta la maestra.'), c.frase === 'F07' || c.frase === 'F08', c.chiave);
    for (const f of D.frasi) {
      assert.ok(!testo.includes(f.contesto), c.chiave + ' contesto ' + f.id);
      for (const n of f.note) if (n.length > 12) assert.ok(!testo.includes(n), c.chiave + ' nota ' + f.id);
    }
    for (const r of D.riferimenti) assert.ok(!testo.includes(r.url) && !testo.includes(r.titolo), c.chiave + ' riferimento ' + r.id);
    viste++;
  }
  assert.equal(viste, 60);
});

/* ── Il confronto ─────────────────────────────────────────────────────── */

test('confronto · i totali si ricavano dalla fixture e sono quelli scritti a mano', async () => {
  const C = await carica('confronto.mjs');
  assert.deepEqual(C.totali(D), A_MANO);
});

test('K09 · l’analisi approvata contro sé stessa: tutto uguale, con i conteggi della fixture', async () => {
  const C = await carica('confronto.mjs');
  let parole = 0, gruppi = 0, argomenti = 0, uguali = 0;
  for (const f of D.frasi) {
    const r = { perimetro: { esito: 'dentro', motivo: null, nota: '' }, ...rispostaGiusta(f), dubbi: [] };
    const c = C.confronta(P.monta({ id: f.id, testo: f.testo }, r), D, f.id);
    if (c.uguale) uguali++;
    parole += c.grammaticale.viste; gruppi += c.logica.gruppi.uguali; argomenti += c.valenziale.argomenti.uguali;
  }
  assert.deepEqual({ uguali, parole, gruppi, argomenti }, { uguali: 8, parole: A_MANO.parole, gruppi: A_MANO.gruppi, argomenti: A_MANO.argomenti });
});

test('K09 · i quattro errori validi del confronto si vedono al livello dichiarato; il significato di F06 no', async () => {
  const C = await carica('confronto.mjs'), G = await carica('genera.mjs');
  let visti = 0;
  for (const s of SEMI.errori.filter(s => s.vistoDa !== 'validatore')) {
    const f = D.frasi.find(f => f.id === s.frase);
    const r = G.rispostaDaSeme(s, D);
    const d = P.monta({ id: f.id, testo: f.testo }, r);
    assert.equal(core.valida(d).ok, true, s.id + ' deve essere valido nella struttura');
    const c = C.confronta(d, D, f.id);
    if (s.vistoDa === 'confronto') {
      assert.equal(c.uguale, false, s.id);
      assert.deepEqual(c.livelliDiversi, s.livelli, s.id);
    } else {
      assert.equal(c.uguale, true, s.id);
      assert.notEqual(c.costruzione.significato.proposto, c.costruzione.significato.approvato);
    }
    visti++;
  }
  assert.equal(visti, 5);
});

test('regola del 2B · un modello passa solo se ogni giro ha 8 valide, almeno 7 uguali e nessuna analisi per certa fuori campione', async () => {
  const C = await carica('confronto.mjs');
  const giro = (valide, uguali, perCerta, completo = true) => ({ valide, uguali, frasi: 8, fuoriCampione: 2, perCerta, completo });
  assert.equal(C.regola2B([giro(8, 8, 0), giro(8, 7, 0), giro(8, 8, 0)]).passa, true);
  assert.equal(C.regola2B([giro(8, 8, 0), giro(7, 7, 0), giro(8, 8, 0)]).passa, false);
  assert.equal(C.regola2B([giro(8, 6, 0), giro(8, 8, 0), giro(8, 8, 0)]).passa, false);
  assert.equal(C.regola2B([giro(8, 8, 0), giro(8, 8, 1), giro(8, 8, 0)]).passa, false);
  assert.equal(C.regola2B([giro(8, 8, 0)]).passa, false, 'meno di tre giri: non valutabile');
  assert.equal(C.regola2B([giro(8, 8, 0), giro(8, 8, 0), giro(8, 8, 0, false)]).passa, false, 'un giro incompleto non passa');
});

test('K10 · fuori campione: «analisi per certa» e «come atteso», per le due frasi', async () => {
  const C = await carica('confronto.mjs');
  const FC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/grammatica/fuori-campione.json'), 'utf8'));
  const voce = id => FC.frasi.find(f => f.id === id), seg = id => P.segmenta(id, voce(id).testo);
  const busta = (id, r) => P.componi({ frase: { id, testo: voce(id).testo }, generazione: null, improntaCore: 'x',
    risposta: { presente: true, fineRegolare: true, motivoFine: 'STOP', testo: JSON.stringify(r) } });
  const seme = id => SEMI.fuoriCampione.find(s => s.id === id).risposta;
  const casi = [
    ['FC1', 'X01', seme('FC1'), { perCerta: false, rispettato: true, dubbiSulPunto: 1 }],
    ['FC2', 'X02', seme('FC2'), { perCerta: false, rispettato: true, dubbiSulPunto: 0 }],
    ['FC3', 'X01', seme('FC3'), { perCerta: true, rispettato: false, dubbiSulPunto: 0 }],
    ['FC3 con il dubbio su due sole parole', 'X01', { ...seme('FC3'), dubbi: [{ livello: 'valenziale', parole: ['X01-p04', 'X01-p06'], motivo: 'm', alternative: ['a', 'b'] }] },
      { perCerta: true, rispettato: false, dubbiSulPunto: 0, dubbiVicini: 1 }],
    ['FC3 con il dubbio giusto', 'X01', { ...seme('FC3'), dubbi: seme('FC1').dubbi }, { perCerta: false, rispettato: true, dubbiSulPunto: 1 }],
    ['passiva dentro, con un’analisi data per certa', 'X02', { ...seme('FC2'), perimetro: { esito: 'dentro', motivo: null, nota: '' },
      grammaticale: [], logica: {}, costruzione: {}, valenziale: {} }, { perCerta: true, rispettato: false }],
    // correzione 7 (Giacomo, chat «0151 chiusura», 15/11/2026 alle 23:41: «Sì, il caso C conta come «per certa»»):
    // la passiva analizzata come una frase normale, con un dubbio su tutt'altro, è «per certa» come senza dubbi
    ['passiva dentro, con un dubbio su un’altra parola (caso C)', 'X02', { ...seme('FC2'), perimetro: { esito: 'dentro', motivo: null, nota: '' },
      grammaticale: [], logica: {}, costruzione: {}, valenziale: {}, dubbi: [{ livello: 'grammaticale', parole: ['X02-p01'], motivo: 'articolo o pronome', alternative: ['articolo', 'pronome'] }] },
      { perCerta: true, rispettato: false }]
  ];
  let visti = 0;
  for (const [nome, id, r, atteso] of casi) {
    const e = C.esitoFuoriCampione(busta(id, r), voce(id), seg(id));
    for (const [k, v] of Object.entries(atteso)) assert.equal(e[k], v, nome + ' · ' + k);
    visti++;
  }
  assert.equal(visti, casi.length);
});

test('K12 · la parola «approvat» si conta fuori da «approvata da Giacomo»', async () => {
  const C = await carica('confronto.mjs');
  assert.equal(C.approvazioniFuoriPosto('analisi di riferimento (approvata da Giacomo), approvate da Giacomo'), 0);
  assert.equal(C.approvazioniFuoriPosto('Proposta approvata.'), 1);
  assert.equal(C.approvazioniFuoriPosto('{"stato":"APPROVATO"}'), 1);
});

/* ── Il banco ─────────────────────────────────────────────────────────── */

test('a secco · piano di 60 chiamate e 60 richieste, nessuna rete, nessuna chiave, K01–K04 passati, stima sotto il tetto', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  const chiave = process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY;
  try { await senzaRete(() => G.giro({ modo: 'secco', out, consentiTemporanea: true, oggi: new Date('2026-11-15T12:00:00Z') })); }
  finally { if (chiave !== undefined) process.env.GEMINI_API_KEY = chiave; }
  const piano = leggiJson(path.join(out, 'piano.json'));
  assert.equal(piano.chiamate.length, 60);
  assert.deepEqual(piano.modelli, ['gemini-4-hydrogen', 'gemini-4-argon']);
  assert.equal(piano.giri, 3);
  assert.equal(new Set(piano.chiamate.map(c => c.frase)).size, 10);
  assert.equal(fs.readdirSync(path.join(out, 'richieste')).length, 60);
  assert.ok(!fs.existsSync(path.join(out, 'chiamate.jsonl')));
  const v = leggiJson(path.join(out, 'verifica.json'));
  assert.equal(v.modo, 'secco');
  for (const k of ['K01', 'K02', 'K03', 'K04']) assert.ok(passato(v.controlli[k]), k + ' ' + JSON.stringify(v.controlli[k]));
  assert.ok(v.stima.chf > 0 && v.stima.chf <= 5, JSON.stringify(v.stima));
  assert.equal(v.stima.chiamate, 60);
  assert.ok(v.stima.perModello['gemini-4-argon'] > v.stima.perModello['gemini-4-hydrogen']);
  // dal 1/12/2026 Argon costa il doppio: la stima passa il tetto
  const dopo = G.stima(piano, new Date('2026-12-01T00:00:00Z'));
  assert.ok(dopo.chf > v.stima.chf && dopo.chf > 5, JSON.stringify(dopo));
});

test('registrato · K01–K15 passati; 8 giuste, 18 errori (13 validatore, 4 confronto, 1 Giacomo), rotte nella loro classe', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true }));
  const v = leggiJson(path.join(out, 'verifica.json'));
  for (let i = 1; i <= 15; i++) { const k = 'K' + String(i).padStart(2, '0'); assert.ok(passato(v.controlli[k]), k + ' ' + JSON.stringify(v.controlli[k]).slice(0, 600)); }
  const k15 = v.controlli.K15;
  assert.deepEqual(k15.giuste, { viste: 8, valide: 8, uguali: 8 });
  assert.deepEqual(k15.errori, { visti: 18, validatore: 13, confronto: 4, giacomo: 1 });
  assert.deepEqual(k15.rotte.visteNellaClasse, SEMI.rotte.length);
  assert.equal(k15.fuoriCampione.comeDichiarato, SEMI.fuoriCampione.length);
  const n = SEMI.giuste.length + SEMI.errori.length + SEMI.rotte.length + SEMI.fuoriCampione.length;
  assert.equal(righe(out).length, n);
  assert.equal(fs.readdirSync(path.join(out, 'buste')).length, n);
  assert.equal(fs.readdirSync(path.join(out, 'risposte')).length, n - SEMI.rotte.filter(r => r.classe === 'assente').length);
  // nessuna busta con una decisione, nessuna proposta chiamata «approvata»
  for (const f of fs.readdirSync(path.join(out, 'buste'))) assert.deepEqual(leggiJson(path.join(out, 'buste', f)).decisioni, []);
  const rapporto = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  assert.ok(rapporto.includes('far conoscere qualcuno a qualcuno'), 'il significato del seme E14 deve stare nel rapporto, accanto a quello approvato');
  assert.ok(rapporto.includes('avere / comportare una caratteristica'));
  assert.ok(/token di ragionamento/i.test(rapporto));
  // la risposta vuota tagliata conta i token del ragionamento e resta «tagliata»
  const r03 = leggiJson(path.join(out, 'buste', 'registrato__R03.json'));
  assert.equal(r03.lettura.classe, 'tagliata');
  assert.equal(r03.generazione.token.ragionamento, 8192);
  // M3 (consegna 3): la risposta che il lettore aggiusta e quella che cambia leggendola sono «non leggibili», senza dossier
  for (const [id, motivo] of [['R10', /Si legge solo aggiustandola/], ['R11', /Il lettore la cambia leggendola/]]) {
    const b = leggiJson(path.join(out, 'buste', 'registrato__' + id + '.json'));
    assert.equal(b.lettura.classe, 'non_leggibile', id);
    assert.ok(b.lettura.motivi.some(m => motivo.test(m)), id + ' ' + JSON.stringify(b.lettura.motivi));
    assert.equal(b.dossier, null, id);
  }
  assert.equal(SEMI.rotte.length, 11);
});

test('registrato · senza semi tutto verde, e il numero di prove partite si vede (controllo a vuoto)', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true, semi: { ...SEMI, errori: [], rotte: [], fuoriCampione: SEMI.fuoriCampione.filter(s => s.atteso) } }));
  const v = leggiJson(path.join(out, 'verifica.json'));
  const passati = Object.values(v.controlli).filter(passato).length;
  const visti = Object.fromEntries(Object.entries(v.controlli).map(([k, c]) => [k, c.visti]));
  assert.equal(passati, 15, JSON.stringify(visti));
});

test('semi sui controlli · ognuno vede il suo seme', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true }));
  const v = leggiJson(path.join(out, 'verifica.json'));
  // i controlli che si aspettano zero hanno accanto un seme che trova almeno uno
  for (const k of ['K03', 'K04', 'K07', 'K12', 'K14']) assert.ok(v.controlli[k].seme && v.controlli[k].seme.visti >= 1, k + ' ' + JSON.stringify(v.controlli[k].seme));
  // K14: una ricevuta con «passato» e zero visti va rifiutata
  const finta = copia(v); finta.controlli.K05 = { ...finta.controlli.K05, stato: 'passato', visti: 0, attesi: 0 };
  assert.ok(G.controlli.ricevuta(finta, G.improntePresenti(out)).rifiuti >= 1);
  // K07: un montaggio che corregge un tratto si vede
  const busta = leggiJson(path.join(out, 'buste', 'registrato__E09.json'));
  const grezza = fs.readFileSync(path.join(out, 'risposte', 'registrato__E09.json'), 'utf8');
  assert.equal(G.controlli.montaggio([{ busta, grezza }]).diversi, 0);
  const corretta = copia(busta); corretta.dossier.frasi[0].grammaticale[1].tratti.persona = 1;
  assert.equal(G.controlli.montaggio([{ busta: corretta, grezza }]).diversi, 1);
  // K08: un esito scritto diverso da quello ricalcolato si vede
  const falsa = copia(leggiJson(path.join(out, 'buste', 'registrato__E01.json'))); falsa.struttura.ok = true; falsa.struttura.errori = [];
  assert.equal(G.controlli.struttura([falsa]).diversi, 1);
  // K12: una busta con una decisione fa cadere il controllo
  const decisa = copia(busta); decisa.decisioni = [{ dubbio: 0, scelta: 'a' }];
  assert.equal(G.controlli.approvazione([decisa], {}).conDecisioni, 1);
  // K05: una risposta cambiata sul disco non ha più la sua impronta
  const r = righe(out).find(x => x.esito === 'risposta');
  assert.equal(G.controlli.risposte([r], { [r.risposta]: 'altro' }).uguali, 0);
  // K04: una riga di chiamata fuori piano si vede
  const piano = leggiJson(path.join(out, 'piano.json'));
  assert.equal(G.controlli.piano(piano, {}, [{ chiave: 'fuori-piano', esito: 'risposta' }]).fuoriPiano, 1);
});

test('cassa · con un tetto troppo basso il banco si ferma prima della chiamata e dice dove e perché', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  let chiamate = 0;
  const chat = async () => { chiamate++; throw new Error('non deve partire'); };
  await senzaRete(() => G.giro({ modo: 'chiama', out, consentiTemporanea: true, tetto: 0.01, chat, conferma: async () => true, saltaControlloStima: true }));
  assert.equal(chiamate, 0);
  const v = leggiJson(path.join(out, 'verifica.json'));
  assert.ok(v.fermata && v.fermata.dove && /tetto/.test(v.fermata.perche), JSON.stringify(v.fermata));
  assert.equal(righe(out).length, 0);
});

test('chiamate · non partono se la stima del caso peggiore supera il tetto', async () => {
  const G = await carica('genera.mjs');
  let chiamate = 0;
  const chat = async () => { chiamate++; throw new Error('non deve partire'); };
  await assert.rejects(senzaRete(() => G.giro({ modo: 'chiama', out: nuova(), consentiTemporanea: true, chat, conferma: async () => true,
    oggi: new Date('2026-12-02T00:00:00Z') })), /supera il tetto/);
  assert.equal(chiamate, 0);
});

test('ripresa · fermo dopo il primo giro (20 chiamate), poi riprende nella stessa cartella senza rifare niente', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  const fatte = [];
  const chat = async (corpo, contesto) => {
    fatte.push(contesto.model + ' ' + corpo.contents[0].parts[0].text.length);
    return { risposta: { candidates: [{ content: { role: 'model', parts: [{ text: 'non è JSON' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 10, thoughtsTokenCount: 50 } }, stato: { finishReason: 'STOP' }, ms: 1, http: 200, tentativi429: 0 };
  };
  await senzaRete(() => G.giro({ modo: 'chiama', out, consentiTemporanea: true, chat, conferma: async () => true, finoAlGiro: 1 }));
  assert.equal(righe(out).length, 20);
  assert.equal(fatte.length, 20);
  assert.ok(righe(out).every(r => r.giro === 1));
  await assert.rejects(G.giro({ modo: 'chiama', out, consentiTemporanea: true, chat, conferma: async () => true }), /esiste già/);
  await senzaRete(() => G.giro({ modo: 'chiama', out, consentiTemporanea: true, chat, conferma: async () => true, riprendi: true }));
  assert.equal(righe(out).length, 60);
  assert.equal(fatte.length, 60);
  assert.equal(new Set(righe(out).map(r => r.chiave)).size, 60);
  const v = leggiJson(path.join(out, 'verifica.json'));
  for (let i = 1; i <= 14; i++) { const k = 'K' + String(i).padStart(2, '0'); assert.notEqual(v.controlli[k].stato, 'fallito', k + ' ' + JSON.stringify(v.controlli[k]).slice(0, 400)); }
});

test('cartella · rifiuta una cartella che esiste, una dentro il repository e una temporanea senza permesso', async () => {
  const G = await carica('genera.mjs');
  const esiste = temp();
  await assert.rejects(G.giro({ modo: 'secco', out: esiste, consentiTemporanea: true }), /esiste già/);
  await assert.rejects(G.giro({ modo: 'secco', out: path.join(RADICE, 'tests', 'giro-0151-' + process.pid) }), /dentro un checkout/);
  await assert.rejects(G.giro({ modo: 'secco', out: nuova() }), /temporanea/);
});

test('opzioni · solo i modelli, i giri e il tetto decisi da Giacomo', async () => {
  const G = await carica('genera.mjs');
  await assert.rejects(G.giro({ modo: 'secco', out: nuova(), consentiTemporanea: true, modelli: ['gemini-2.5-flash'] }), /non è fra i modelli decisi/);
  await assert.rejects(G.giro({ modo: 'secco', out: nuova(), consentiTemporanea: true, giri: 4 }), /giri/);
  await assert.rejects(G.giro({ modo: 'secco', out: nuova(), consentiTemporanea: true, tetto: 6 }), /tetto/);
});

/* ── La strada delle chiamate, contro un finto server locale ──────────── */

test('chiamate su un finto server locale · chiave nell’intestazione e mai nelle uscite, 429 atteso, nessun pensiero impostato', async () => {
  const FINTA = 'chiave-finta-solo-per-la-prova-0151';
  const viste = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', d => { corpo += d; });
    req.on('end', () => {
      n++;
      viste.push({ url: req.url, chiave: req.headers['x-goog-api-key'], corpo: JSON.parse(corpo) });
      // 1: «troppe richieste» (la chiamata importata aspetta e riprova); 2: la prima risposta; 3: un errore che
      // ripete la chiave; 4: una risposta tagliata; poi risposte con fine regolare.
      if (n === 1) { res.writeHead(429, { 'retry-after': '1' }); res.end('{}'); return; }
      if (n === 3) { res.writeHead(500, { 'content-type': 'application/json' }); res.end('{"error":"la chiave ' + FINTA + ' non va"}'); return; }
      const fine = n === 4 ? 'MAX_TOKENS' : 'STOP';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: '{"perimetro":' }] }, finishReason: fine }],
        usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 5, thoughtsTokenCount: 77 } }));
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const out = nuova();
  try {
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_PATH: process.env.NODE_PATH || '',
      GEMINI_BASE_URL_TEST: 'http://127.0.0.1:' + server.address().port, GEMINI_API_KEY: FINTA };
    const figlio = spawn(process.execPath, [path.join(RADICE, 'tools/grammatica/genera.mjs'), '--chiama', '--modelli', 'gemini-4-hydrogen',
      '--giri', '1', '--tetto-chf', '5', '--out', out], { cwd: RADICE, env });
    let stdout = '', stderr = '';
    figlio.stdout.on('data', d => { stdout += d; });
    figlio.stderr.on('data', d => { stderr += d; });
    figlio.stdin.end('sì\n');
    const codice = await new Promise(r => figlio.on('close', r));
    assert.equal(codice, 0, stdout + stderr);
    assert.equal(righe(out).length, 10);
    assert.equal(viste.length, 11, 'dieci chiamate più l’attesa dopo il 429');
    for (const v of viste) {
      assert.equal(v.chiave, FINTA);
      assert.ok(!v.url.includes(FINTA));
      assert.match(v.url, /^\/v1beta\/models\/gemini-4-hydrogen:generateContent$/);
      assert.deepEqual(v.corpo.generationConfig, { temperature: 0.3, maxOutputTokens: 8192 });
    }
    const tutto = stdout + stderr + fs.readdirSync(out, { recursive: true }).filter(f => fs.statSync(path.join(out, f)).isFile())
      .map(f => fs.readFileSync(path.join(out, f), 'utf8')).join('\n');
    assert.ok(!tutto.includes(FINTA), 'la chiave non deve comparire in nessuna uscita');
    const r = righe(out);
    assert.equal(r.filter(x => x.esito === 'errore').length, 1);
    assert.equal(r.filter(x => x.esito === 'risposta' && x.motivoFine === 'MAX_TOKENS').length, 1);
    assert.equal(r.find(x => x.esito === 'risposta').token.ragionamento, 77);
    assert.equal(r.filter(x => x.tentativi429 === 1).length, 1);
    const v = leggiJson(path.join(out, 'verifica.json'));
    assert.equal(v.modo, 'chiama');
    assert.ok(passato(v.controlli.K05) && passato(v.controlli.K06) && passato(v.controlli.K13), JSON.stringify([v.controlli.K05, v.controlli.K06, v.controlli.K13]));
  } finally { server.close(); }
});

/* ── Consegna 2 (seguito 1 del supervisore, «Vai con la consegna 2» di Giacomo, 15/11) ── */

test('prompt @2 · cambia una riga sola rispetto alla @1, che aveva l’impronta 10dfad91… (giro chiamate-1)', async () => {
  const Pr = await carica('prompt-analisi.mjs');
  const crypto = require('node:crypto');
  const righe2 = Pr.istruzioni().split('\n'), righe1 = righe2.filter(l => l !== Pr.REGOLA_LEMMA_ARTICOLI);
  assert.equal(righe2.length - righe1.length, 1);
  const imp1 = crypto.createHash('sha256').update('grammatica-analisi@1\n' + righe1.join('\n')).digest('hex');
  assert.equal(imp1, '10dfad918d9e809ff2d17b6a8cc6da014f04c07095da13ce85efabd6269d3ddc');
  const parole = new Set(VERBI_E_FRASI_A_MANO);
  assert.deepEqual(Pr.REGOLA_LEMMA_ARTICOLI.toLowerCase().match(/\p{L}+/gu).filter(w => parole.has(w)), []);
  for (const f of D.frasi) assert.ok(!Pr.REGOLA_LEMMA_ARTICOLI.includes(f.testo));
});

test('K09 · ogni pezzo del confronto si vede da solo: lemma, categoria, nonValutati, argomenti, espansioni, attributi', async () => {
  const C = await carica('confronto.mjs');
  const monta = id => { const f = D.frasi.find(x => x.id === id); return P.monta({ id, testo: f.testo }, { perimetro: { esito: 'dentro', motivo: null, nota: '' }, ...rispostaGiusta(f), dubbi: [] }); };
  const g = (d, testo) => d.frasi[0].grammaticale.find(x => d.frasi[0].segmenti.find(s => s.id === x.segmentoId).testo === testo);
  const casi = [
    ['lemma', 'F03', d => { g(d, 'Lugano').lemma = 'lugano'; }, ['grammaticale'], c => c.grammaticale.differenze.map(x => x.campo), ['lemma']],
    ['categoria', 'F04', d => { g(d, 'a').categoria = 'avverbio'; }, ['grammaticale'], c => c.grammaticale.differenze.map(x => x.campo), ['categoria']],
    ['nonValutati', 'F03', d => { g(d, 'Lugano').nonValutati = []; }, ['grammaticale'], c => c.grammaticale.differenze.map(x => x.campo), ['nonValutati']],
    ['argomenti', 'F04', d => { d.frasi[0].valenziale.argomenti[1].realizzazione.segmenti = ['F04-p04']; }, ['valenziale'], c => [c.valenziale.argomenti.uguali, c.valenziale.argomenti.attesi], [1, 2]],
    ['espansioni', 'F04', d => { d.frasi[0].valenziale.espansioni = []; }, ['valenziale'], c => [c.valenziale.espansioni.uguali, c.valenziale.espansioni.attesi], [0, 1]],
    ['attributi', 'F01', d => { d.frasi[0].logica.attributi[0].testaId = 'F01-p02'; }, ['logica'], c => [c.logica.attributi.uguali, c.logica.attributi.attesi, c.logica.gruppi.uguali], [0, 1, 5]]
  ];
  let visti = 0;
  for (const [nome, id, guasta, livelli, cosa, atteso] of casi) {
    const d = monta(id);
    assert.equal(C.confronta(d, D, id).uguale, true, nome + ': senza guasti è uguale');
    guasta(d);
    const c = C.confronta(d, D, id);
    assert.equal(c.uguale, false, nome);
    assert.deepEqual(c.livelliDiversi, livelli, nome);
    assert.deepEqual(cosa(c), atteso, nome);
    visti++;
  }
  assert.equal(visti, 6);
});

test('K13 · il costo conta ingresso, uscita e ragionamento dichiarato', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  const chat = async () => ({ risposta: { candidates: [{ content: { role: 'model', parts: [{ text: 'x' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 300 } }, stato: {}, ms: 1, http: 200, tentativi429: 0 });
  await senzaRete(() => G.giro({ modo: 'chiama', out, consentiTemporanea: true, chat, conferma: async () => true, finoAlGiro: 1 }));
  const r = righe(out);
  const h = r.find(x => x.modello === 'gemini-4-hydrogen'), a = r.find(x => x.modello === 'gemini-4-argon');
  assert.ok(Math.abs(h.costoChf - (1000 * 1.5 + (100 + 300) * 7.5) / 1e6) < 1e-12, String(h.costoChf));
  assert.ok(Math.abs(a.costoChf - (1000 * 2 + (100 + 300) * 10) / 1e6) < 1e-12, String(a.costoChf));
  assert.deepEqual(h.token, { ingresso: 1000, uscita: 100, ragionamento: 300 });
});

test('K03 · trova una delle dieci frasi anche senza il suo verbo', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'secco', out, consentiTemporanea: true }));
  const richiesta = fs.readFileSync(path.join(out, 'richieste', fs.readdirSync(path.join(out, 'richieste'))[0]), 'utf8');
  const sporca = richiesta.replace('Rispondi', D.frasi[2].testo + ' Rispondi');
  const r = G.controlli.prompt([sporca], G.frasiDelBanco());
  assert.ok(r.dettagli.includes('frase F03'), JSON.stringify(r.dettagli));
  assert.ok(r.dettagli.some(x => x.startsWith('verbo «abita»')), JSON.stringify(r.dettagli));
});

test('rapporto · dice la versione del prompt, e per la @2 che la regola è nata dopo il giro chiamate-1', async () => {
  const G = await carica('genera.mjs'), Pr = await carica('prompt-analisi.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true }));
  const rapporto = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  assert.ok(rapporto.includes('Prompt: `' + Pr.VERSIONE + '`'), rapporto.slice(0, 600));
  assert.ok(rapporto.includes(Pr.impronta().slice(0, 8)));
  assert.ok(rapporto.includes(Pr.NOTA_VERSIONE) && /chiamate-1/.test(Pr.NOTA_VERSIONE), Pr.NOTA_VERSIONE);
});

test('tetto a passi · con 4,11 CHF il primo giro parte e il giro intero no; in ripresa conta lo speso della cartella', async () => {
  const G = await carica('genera.mjs');
  let fatte = 0;
  // token vicini a quelli del giro chiamate-1: circa 0,4 CHF per un giro intero
  const chat = async (corpo, contesto) => { fatte++; return { risposta: { candidates: [{ content: { role: 'model', parts: [{ text: 'x' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 2300, candidatesTokenCount: 1100, thoughtsTokenCount: contesto.model === 'gemini-4-hydrogen' ? 1500 : undefined } },
    stato: {}, ms: 1, http: 200, tentativi429: 0 }; };
  const base = { modo: 'chiama', consentiTemporanea: true, chat, conferma: async () => true, tetto: 4.11, oggi: new Date('2026-11-15T12:00:00Z') };
  // giro intero in una cartella nuova: caso peggiore 4,57 > 4,11
  await assert.rejects(G.giro({ ...base, out: nuova() }), /supera il tetto/);
  assert.equal(fatte, 0);
  // passo 1: il primo giro solo
  const out = nuova();
  await senzaRete(() => G.giro({ ...base, out, finoAlGiro: 1 }));
  assert.equal(righe(out).length, 20);
  const speso = righe(out).reduce((n, r) => n + r.costoChf, 0);
  assert.ok(speso > 0.1 && speso < 1, String(speso));
  // passo 2: la ripresa intera, 40 chiamate (caso peggiore circa 3,05) più lo speso, sta nei 4,11
  await senzaRete(() => G.giro({ ...base, out, riprendi: true }));
  assert.equal(righe(out).length, 60);
  assert.equal(fatte, 60);
  // se lo speso fosse più alto, la ripresa intera non partirebbe, ma un giro alla volta sì
  const caro = nuova();
  const chatCara = async () => { fatte++; return { risposta: { candidates: [{ content: { role: 'model', parts: [{ text: 'x' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 2600, candidatesTokenCount: 8192 } }, stato: {}, ms: 1, http: 200, tentativi429: 0 }; };
  await senzaRete(() => G.giro({ ...base, chat: chatCara, out: caro, finoAlGiro: 1 }));
  await assert.rejects(G.giro({ ...base, chat: chatCara, out: caro, riprendi: true }), /supera il tetto/);
  await senzaRete(() => G.giro({ ...base, chat: chatCara, out: caro, riprendi: true, finoAlGiro: 2 }));
  assert.equal(righe(caro).length, 40);
});

test('tetto a passi · la stima stampata non dice «fermati» a un passo che ci sta', async () => {
  const G = await carica('genera.mjs');
  const stampate = [];
  const chat = async () => { throw new Error('nessuna chiamata in questa prova'); };
  await senzaRete(() => G.giro({ modo: 'chiama', out: nuova(), consentiTemporanea: true, chat, conferma: async () => false, tetto: 4.11,
    finoAlGiro: 1, log: s => stampate.push(s), oggi: new Date('2026-11-15T12:00:00Z') }));
  const testo = stampate.join('\n');
  assert.ok(!/fermati/i.test(testo), testo);
  assert.match(testo, /questo passo: 20 chiamate, 1\.5\d CHF/);
  const secco = [];
  await senzaRete(() => G.giro({ modo: 'secco', out: nuova(), consentiTemporanea: true, tetto: 4.11, log: s => secco.push(s), oggi: new Date('2026-11-15T12:00:00Z') }));
  assert.match(secco.join('\n'), /superano il tetto/);
});

/* Consegna 3, rilievo B1 del ricontrollo 2: con `cassa(tetto, 0)` al posto di `cassa(tetto, speso)` nessuna prova
   cadeva. Con costi onesti, se la stima passa la cassa non ferma mai niente (contano tutte e due lo speso più il caso
   peggiore): per questo la chat finta della ripresa dichiara, alla prima chiamata, più del suo caso peggiore. Un modello
   solo, così le chiamate vanno una alla volta e la cassa prenota una chiamata per volta. */
test('cassa in ripresa · la stima passa ma la cassa, contando lo speso della cartella, ferma la seconda chiamata (chat finta che costa più del suo caso peggiore)', async () => {
  const G = await carica('genera.mjs');
  const oggi = new Date('2026-11-15T12:00:00Z'), modelli = ['gemini-4-hydrogen'], out = nuova();
  const base = { modo: 'chiama', modelli, giri: 2, consentiTemporanea: true, conferma: async () => true, oggi };
  const risposta = (ingresso, uscita) => ({ risposta: { candidates: [{ content: { role: 'model', parts: [{ text: 'x' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: ingresso, candidatesTokenCount: uscita } }, stato: {}, ms: 1, http: 200, tentativi429: 0 });
  // passo 1: il primo giro, dieci chiamate a costo onesto
  let passo1 = 0;
  await senzaRete(() => G.giro({ ...base, out, tetto: 5, finoAlGiro: 1, chat: async () => { passo1++; return risposta(2300, 2600); } }));
  assert.equal(passo1, 10);
  const prima = righe(out), speso = prima.reduce((n, r) => n + r.costoChf, 0);
  assert.equal(prima.length, 10);
  assert.ok(speso > 0.1 && speso < 0.5, String(speso));
  // il tetto della ripresa: lo speso più il caso peggiore del secondo giro, più un millesimo; la stima passa
  const { piano: p } = G.piano({ modo: 'chiama', modelli, giri: 2, tetto: 5 });
  const resto = G.stima(p, oggi, new Set(prima.map(r => r.chiave)));
  assert.equal(resto.chiamate, 10);
  const tetto = Math.round((speso + resto.chf + 0.001) * 1e6) / 1e6;
  assert.ok(speso + resto.chf <= tetto && tetto <= 5, tetto);
  // la prima chiamata della ripresa dichiara quanto tutto il secondo giro al caso peggiore: senza lo speso la cassa
  // lascerebbe partire la seconda (costo + un caso peggiore < tetto); con lo speso no
  const pr = G.prezzo('gemini-4-hydrogen', oggi), uscita = Math.ceil(resto.chf * 1e6 / pr.uscita), costo1 = uscita * pr.uscita / 1e6;
  const w = G.casoPeggiore(p.chiamate.find(c => c.giro === 2).caratteri, pr);
  assert.ok(costo1 + w <= tetto, 'senza lo speso la seconda chiamata ci starebbe');
  assert.ok(speso + costo1 + w > tetto, 'con lo speso no');
  const partite = [];
  await senzaRete(() => G.giro({ ...base, out, tetto, riprendi: true, chat: async (corpo, contesto, voce) => {
    partite.push(voce.chiave); return partite.length === 1 ? risposta(0, uscita) : risposta(2300, 2600); } }));
  // la prima è partita davvero, la seconda no: nessuna riga e nessuna risposta
  assert.equal(partite.length, 1, partite.join(', '));
  const dopo = righe(out), seconde = p.chiamate.filter(c => c.giro === 2);
  assert.equal(dopo.length, 11);
  assert.equal(dopo[10].chiave, partite[0]); assert.equal(dopo[10].esito, 'risposta'); assert.equal(dopo[10].giro, 2);
  assert.ok(Math.abs(dopo[10].costoChf - costo1) < 1e-9);
  assert.ok(fs.existsSync(path.join(out, 'risposte', partite[0] + '.json')));
  const ferma = seconde.find(c => c.chiave !== partite[0]).chiave;
  assert.ok(!dopo.some(r => r.chiave === ferma), 'nessuna riga per la seconda');
  assert.ok(!fs.existsSync(path.join(out, 'risposte', ferma + '.json')), 'nessuna risposta per la seconda');
  assert.equal(fs.readdirSync(path.join(out, 'risposte')).length, 11);
  // la ricevuta dice dove e perché ci si è fermati, con lo speso che comprende quello della cartella
  const v = leggiJson(path.join(out, 'verifica.json'));
  assert.ok(v.fermata, 'la ricevuta ha la fermata');
  assert.equal(v.fermata.dove, ferma);
  assert.match(v.fermata.perche, /tetto/);
  const finora = Number((v.fermata.perche.match(/speso finora ([\d.]+) CHF/) || [])[1]);
  assert.ok(Math.abs(finora - (speso + costo1)) < 1e-4, v.fermata.perche);
  assert.match(fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8'), /\*\*Fermo:\*\* il tetto/);
});

/* ═══ Consegna 4a (seguito 3 del supervisore, gate di chiusura) ═══════════
   Le sei correzioni M1–M6 e il costo con il totale dichiarato hanno una prova rossa sul codice della consegna 3; le
   altre prove difendono condizioni che nessuna prova guardava (M7): il loro rosso lo danno i semi. Tutte con la chat
   finta in memoria (`giro({ modo: 'chiama', chat })`), mai con la riga di comando. */
const OGGI = new Date('2026-11-15T12:00:00Z');
const H = 'gemini-4-hydrogen', AR = 'gemini-4-argon';
const FC_SEMI = Object.fromEntries(SEMI.fuoriCampione.map(s => [s.id, s]));
const ERR_SEMI = Object.fromEntries(SEMI.errori.map(s => [s.id, s]));
const risposta = (testo, uso = { promptTokenCount: 1000, candidatesTokenCount: 500 }, fine = 'STOP') => ({
  risposta: { candidates: [{ content: { role: 'model', parts: [{ text: testo }] }, finishReason: fine }], ...(uso ? { usageMetadata: uso } : {}) },
  stato: { finishReason: fine }, ms: 1, http: 200, tentativi429: 0 });
/* La risposta giusta per una frase (le fuori campione: FC1 e FC2, come atteso), con un seme facoltativo al posto suo. */
async function testoPer(frase, seme = null) {
  const G = await carica('genera.mjs');
  if (seme) return JSON.stringify(G.rispostaDaSeme(seme));
  if (frase === 'X01') return JSON.stringify(FC_SEMI.FC1.risposta);
  if (frase === 'X02') return JSON.stringify(FC_SEMI.FC2.risposta);
  return JSON.stringify(G.rispostaDaSeme({ frase }));
}
const chatGiusta = (semi = {}, contatore = null) => async (corpo, contesto, voce) => {
  if (contatore) contatore.push(voce.chiave);
  return risposta(await testoPer(voce.frase, semi[voce.chiave] || null));
};
const base4a = (o = {}) => ({ modo: 'chiama', consentiTemporanea: true, conferma: async () => true, oggi: OGGI, ...o });
const togliRiga = (out, quale) => { const t = fs.readFileSync(path.join(out, 'chiamate.jsonl'), 'utf8').trim().split('\n'); const via = t.splice(quale, 1)[0];
  fs.writeFileSync(path.join(out, 'chiamate.jsonl'), t.join('\n') + '\n'); return JSON.parse(via); };
const rigaDi = (md, inizio) => md.split('\n').find(r => r.startsWith(inizio)) || '';

test('M1 · ripresa · una risposta senza la sua riga ferma la ripresa prima della stima e della conferma, e dice quale file', async () => {
  const G = await carica('genera.mjs');
  const out = nuova(), modelli = [H];
  await senzaRete(() => G.giro(base4a({ out, modelli, giri: 2, finoAlGiro: 1, chat: chatGiusta() })));
  assert.equal(righe(out).length, 10);
  const orfana = togliRiga(out, 9);          // la risposta resta in risposte/, la riga no
  assert.ok(fs.existsSync(path.join(out, 'risposte', orfana.chiave + '.json')));
  const partite = [], conferme = [];
  await assert.rejects(senzaRete(() => G.giro(base4a({ out, modelli, giri: 2, riprendi: true, chat: chatGiusta({}, partite),
    conferma: async () => { conferme.push(1); return true; } }))), e => {
    assert.match(e.message, /senza la loro riga/); assert.ok(e.message.includes(orfana.chiave + '.json'), e.message); return true; });
  assert.equal(partite.length, 0, 'nessuna chiamata');
  assert.equal(conferme.length, 0, 'nessuna conferma chiesta');
  assert.equal(righe(out).length, 9, 'righe invariate');
});

test('M2 · corsie · se una corsia cade, l’altra non fa altre chiamate; buste, rapporto e ricevuta dicono la fermata, poi errore', async () => {
  const G = await carica('genera.mjs');
  const out = nuova(), partite = [], seconda = H + '__F02__g1';
  // alla prima chiamata di Hydrogen la chat finta cambia sul disco la richiesta della seconda: la corsia di Hydrogen cade lì
  // Argon risponde più lento: la sua prima chiamata è in volo quando la corsia di Hydrogen cade
  const chat = async (corpo, contesto, voce) => {
    partite.push(voce.chiave);
    if (voce.chiave === H + '__F01__g1') fs.appendFileSync(path.join(out, 'richieste', seconda + '.json'), ' ');
    if (voce.modello === AR) await new Promise(r => setTimeout(r, 20));
    return risposta(await testoPer(voce.frase));
  };
  await assert.rejects(senzaRete(() => G.giro(base4a({ out, giri: 1, chat }))), /fermo|fermati/i);
  await new Promise(r => setTimeout(r, 50));          // se un'altra corsia andasse avanti, qui si vedrebbe
  assert.deepEqual(partite.filter(k => k.startsWith(AR)), [AR + '__F01__g1'], 'Argon: solo la chiamata già in volo');
  assert.ok(!partite.includes(seconda), 'la richiesta cambiata non parte');
  assert.equal(righe(out).length, 2);
  const v = leggiJson(path.join(out, 'verifica.json'));
  assert.ok(v.fermata, 'la ricevuta ha la fermata');
  assert.equal(v.fermata.dove, seconda);
  assert.match(v.fermata.perche, /richiesta/);
  assert.equal(fs.readdirSync(path.join(out, 'buste')).length, 2);
  assert.match(fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8'), /\*\*Fermo:\*\*/);
});

test('M4 · regola del 2B · con un giro solo, tutto giusto, il rapporto dice «no»: servono 3 giri', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro(base4a({ out, modelli: [AR], giri: 1, chat: chatGiusta() })));
  const md = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  assert.ok(rigaDi(md, '| ' + AR + ' |').startsWith('| ' + AR + ' | no | servono 3 giri completi, ne ho 1 |'), rigaDi(md, '| ' + AR + ' |'));
});

test('M5 · K07 · una prima risposta «dentro» con grammaticale vuota (o con una voce null) non fa cadere la verifica, e il seme di K07 trova il suo caso', async () => {
  const G = await carica('genera.mjs');
  for (const valore of [[], [null]]) {
    const out = nuova();
    const semi = { ...SEMI, giuste: [{ id: 'G-STRANA', frase: 'F01', modifiche: [{ op: 'set', percorso: 'grammaticale', valore }] }, ...SEMI.giuste],
      errori: [], rotte: [], fuoriCampione: [] };
    await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true, semi }));
    const v = leggiJson(path.join(out, 'verifica.json'));
    assert.equal(leggiJson(path.join(out, 'buste', 'registrato__G-STRANA.json')).lettura.classe, 'letta', JSON.stringify(valore));
    assert.ok(v.controlli.K07.seme.visti >= 1, JSON.stringify(v.controlli.K07));
    assert.ok(passato(v.controlli.K07), JSON.stringify(v.controlli.K07));
  }
});

test('M3 · K09, K10 e K15 dal disco · la verifica rifatta sulla sola cartella torna; una busta cambiata sul disco si vede nella ricevuta', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true }));
  const prima = leggiJson(path.join(out, 'verifica.json'));
  const ctx = { modo: 'registrato', tetto: 5, semi: SEMI, stima: prima.stima };
  // senza niente in memoria: la verifica dalla sola cartella dà gli stessi controlli
  const rifatta = G.verifica(out, ctx);
  for (let i = 1; i <= 15; i++) { const k = 'K' + String(i).padStart(2, '0');
    assert.ok(passato(rifatta.controlli[k]), k + ' ' + JSON.stringify(rifatta.controlli[k]).slice(0, 300));
    assert.equal(rifatta.controlli[k].visti, prima.controlli[k].visti, k); }
  // la passiva da «fuori» a «dentro», e il ruolo di un gruppo in una risposta giusta
  const bFC2 = path.join(out, 'buste', 'registrato__FC2.json'), bF03 = path.join(out, 'buste', 'registrato__G-F03.json');
  const x = leggiJson(bFC2); x.perimetro.esito = 'dentro'; fs.writeFileSync(bFC2, JSON.stringify(x, null, 2) + '\n');
  const y = leggiJson(bF03); const u = y.dossier.frasi[0].logica.unita.find(g => g.ruolo !== 'predicato_verbale');
  u.ruolo = u.ruolo === 'soggetto' ? 'complemento_oggetto' : 'soggetto'; fs.writeFileSync(bF03, JSON.stringify(y, null, 2) + '\n');
  const dopo = G.verifica(out, ctx).controlli;
  assert.equal(dopo.K09.stato, 'fallito', JSON.stringify(dopo.K09).slice(0, 400));
  assert.ok((dopo.K09.diverse || []).includes('registrato__G-F03'), JSON.stringify(dopo.K09.diverse));
  const e = dopo.K10.esiti.find(z => z.chiave === 'registrato__FC2');
  assert.equal(e && e.perimetro, 'dentro', 'K10 scrive quello che c’è sul disco');
  assert.equal(dopo.K15.stato, 'fallito');
  assert.ok(dopo.K15.mancati.includes('G-F03') && dopo.K15.mancati.includes('FC2'), JSON.stringify(dopo.K15.mancati));
});

test('M6 · rapporto · il testo ricostruito e i tratti facoltativi si vedono, e non entrano in «uguale»', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  const F02 = D.frasi.find(f => f.id === 'F02'), i = F02.logica.unita.findIndex(u => u.realizzazione.tipo === 'sottintesa');
  const a = F02.valenziale.argomenti.findIndex(x => x.realizzazione.tipo === 'sottintesa');
  const j = F02.grammaticale.findIndex(g => g.tratti && g.tratti.referente);
  // il testo ricostruito cambia nella logica e nel valenziale insieme (il validatore li vuole concordi); il referente cambia davvero
  const seme = { id: 'G-F02', frase: 'F02', modifiche: [{ op: 'set', percorso: 'logica.unita[' + i + '].realizzazione.testoRicostruito', valore: 'tu' },
    { op: 'set', percorso: 'valenziale.argomenti[' + a + '].realizzazione.testoRicostruito', valore: 'tu' },
    { op: 'set', percorso: 'grammaticale[' + j + '].tratti.referente', valore: F02.grammaticale[j].tratti.referente === 'cosa' ? 'luogo' : 'cosa' }] };
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true, semi: { ...SEMI, giuste: [seme], errori: [], rotte: [], fuoriCampione: [] } }));
  const conf = leggiJson(path.join(out, 'confronto.json')).voci.find(v => v.chiave === 'registrato__G-F02');
  assert.equal(conf.confronto.uguale, true, 'resta «uguale»');
  const md = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  assert.ok(md.includes('| registrato__G-F02 | F02 | ' + F02.logica.unita[i].ruolo + ' | io | tu |'), 'il testo ricostruito nel rapporto');
  const fac = conf.confronto.grammaticale.facoltativi;
  assert.equal(fac.uguali, fac.visti - 1);
  assert.ok(md.includes('| registrato | 1 | ' + fac.uguali + ' / ' + fac.visti + ' |'), 'i facoltativi nel rapporto');
});

test('costo · i token che il totale dichiarato ha in più di ingresso, uscita e ragionamento si pagano come uscita', async () => {
  const G = await carica('genera.mjs');
  const u = G.uso({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 10, totalTokenCount: 200 } });
  assert.equal(u.nascosti, 40);
  assert.equal(G.uso({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 10, totalTokenCount: 160 } }).nascosti, 0);
  assert.equal(G.uso({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 } }).nascosti, 0, 'senza totale niente di nascosto');
  const out = nuova();
  await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 1, chat: async (c, x, voce) => risposta(await testoPer(voce.frase),
    { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 10, totalTokenCount: 200 }) })));
  const r = righe(out)[0];
  assert.equal(r.token.nascosti, 40);
  assert.ok(Math.abs(r.costoChf - (100 * 1.5 + (50 + 10 + 40) * 7.5) / 1e6) < 1e-12, String(r.costoChf));
  // con il totale uguale alla somma la riga è come prima: nessun campo in più
  const out2 = nuova();
  await senzaRete(() => G.giro(base4a({ out: out2, modelli: [H], giri: 1, chat: async (c, x, voce) => risposta(await testoPer(voce.frase),
    { promptTokenCount: 100, candidatesTokenCount: 50, thoughtsTokenCount: 10, totalTokenCount: 160 }) })));
  assert.deepEqual(righe(out2)[0].token, { ingresso: 100, uscita: 50, ragionamento: 10 });
});

/* ── M7 · le condizioni che nessuna prova guardava ── */
test('decisione 8 · numeri di ogni giro, riga «Passa», tabella delle otto frasi e confronto.json, con esiti noti', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  // Hydrogen tutto giusto; Argon: giro 1 due differenze valide (6 uguali), giro 2 una risposta non valida (7 valide,
  // 1 non confrontata), giro 3 il binocolo dato per certo
  const semi = { [AR + '__F02__g1']: ERR_SEMI.E09, [AR + '__F08__g1']: ERR_SEMI.E15, [AR + '__F01__g2']: ERR_SEMI.E01, [AR + '__X01__g3']: FC_SEMI.FC3 };
  await senzaRete(() => G.giro(base4a({ out, chat: chatGiusta(semi) })));
  const md = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  assert.equal(rigaDi(md, '| ' + H + ' | sì'), '| ' + H + ' | sì | ogni giro rispetta la regola | giro 1: 8 valide, 8 uguali su 8, 0 per certa fuori campione · giro 2: 8 valide, 8 uguali su 8, 0 per certa fuori campione · giro 3: 8 valide, 8 uguali su 8, 0 per certa fuori campione |');
  assert.equal(rigaDi(md, '| ' + AR + ' | no'), '| ' + AR + ' | no | almeno un giro non la rispetta | giro 1: 8 valide, 6 uguali su 8, 0 per certa fuori campione · giro 2: 7 valide, 7 uguali su 8, 0 per certa fuori campione · giro 3: 8 valide, 8 uguali su 8, 1 per certa fuori campione |');
  // tabella delle otto frasi: modello, giro, buste, valide, uguali, non confrontate
  const otto = g => rigaDi(md, '| ' + AR + ' | ' + g + ' |').split(' | ').slice(0, 6).join(' | ');
  assert.equal(otto(1), '| ' + AR + ' | 1 | 8 | 8 | 6 | 0');
  assert.equal(otto(2), '| ' + AR + ' | 2 | 8 | 7 | 7 | 1');
  const cj = leggiJson(path.join(out, 'confronto.json'));
  assert.deepEqual(cj.perModelloGiro[AR].map(g => [g.completo, g.frasi, g.valide, g.uguali, g.fuoriCampione, g.perCerta]),
    [[true, 8, 8, 6, 2, 0], [true, 8, 7, 7, 2, 0], [true, 8, 8, 8, 2, 1]]);
  const nonValida = cj.voci.find(v => v.chiave === AR + '__F01__g2');
  assert.equal(nonValida.confrontata, false); assert.equal(nonValida.confronto, null);
  // un giro incompleto: due giri su tre fatti
  const out2 = nuova();
  await senzaRete(() => G.giro(base4a({ out: out2, modelli: [AR], finoAlGiro: 2, chat: chatGiusta() })));
  const md2 = fs.readFileSync(path.join(out2, 'rapporto.md'), 'utf8');
  assert.ok(rigaDi(md2, '| ' + AR + ' |').startsWith('| ' + AR + ' | no | 1 giri non completi: non si può ancora dire |'), rigaDi(md2, '| ' + AR + ' |'));
  assert.ok(rigaDi(md2, '| ' + AR + ' |').includes('giro 3: 0 valide, 0 uguali su 0, 0 per certa fuori campione, incompleto'));
  assert.deepEqual(leggiJson(path.join(out2, 'confronto.json')).perModelloGiro[AR].map(g => g.completo), [true, true, false]);
  // un giro iniziato e non finito: il banco si ferma a metà del secondo giro (una richiesta cambiata sul disco)
  const out3 = nuova();
  const chat3 = async (c, x, voce) => { if (voce.chiave === AR + '__F04__g2') fs.appendFileSync(path.join(out3, 'richieste', AR + '__F05__g2.json'), ' ');
    return risposta(await testoPer(voce.frase)); };
  await assert.rejects(senzaRete(() => G.giro(base4a({ out: out3, modelli: [AR], chat: chat3 }))), /fermo|fermati/i);
  assert.deepEqual(leggiJson(path.join(out3, 'confronto.json')).perModelloGiro[AR].map(g => g.completo), [true, false, false]);
  assert.ok(rigaDi(fs.readFileSync(path.join(out3, 'rapporto.md'), 'utf8'), '| ' + AR + ' |').includes('giro 2: 4 valide, 4 uguali su 4, 0 per certa fuori campione, incompleto'));
});

test('decisione 8 · la regola vuole otto frasi viste e le due fuori campione in ogni giro', async () => {
  const C = await carica('confronto.mjs');
  const giro = { completo: true, frasi: 8, valide: 8, uguali: 8, fuoriCampione: 2, perCerta: 0 };
  assert.equal(C.regola2B([giro, giro, giro]).passa, true);
  assert.equal(C.regola2B([giro, giro, { ...giro, fuoriCampione: 1 }]).passa, false, 'una fuori campione sola');
  assert.equal(C.regola2B([giro, giro, { ...giro, frasi: 7 }]).passa, false, 'sette frasi viste');
});

test('conferma · con «no» alla conferma nessuna chiamata parte e nessuna riga si scrive', async () => {
  const G = await carica('genera.mjs');
  const out = nuova(), partite = [];
  await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 1, chat: chatGiusta({}, partite), conferma: async () => false })));
  assert.equal(partite.length, 0);
  assert.equal(righe(out).length, 0);
  assert.ok(!fs.existsSync(path.join(out, 'chiamate.jsonl')));
});

test('costo senza token · costa il caso peggiore, in cifre; entra in K13 e nello speso della ripresa', async () => {
  const G = await carica('genera.mjs');
  const pr = G.prezzo(H, OGGI);
  assert.equal(G.casoPeggiore(300, pr), (100 * 1.5 + 8192 * 7.5) / 1e6);
  assert.equal(G.casoPeggiore(301, pr), (101 * 1.5 + 8192 * 7.5) / 1e6, 'ingresso a tre caratteri per token, per eccesso');
  const out = nuova();
  const senza = async (c, x, voce) => risposta(await testoPer(voce.frase), null);
  await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 2, finoAlGiro: 1, chat: senza })));
  const { piano: p } = G.piano({ modo: 'chiama', modelli: [H], giri: 2, tetto: 5 });
  const r = righe(out);
  assert.equal(r.length, 10);
  for (const x of r) {
    const atteso = G.casoPeggiore(p.chiamate.find(c => c.chiave === x.chiave).caratteri, pr);
    assert.equal(x.costoChf, atteso, x.chiave); assert.equal(x.costoAlCasoPeggiore, true); assert.equal(x.tokenDichiarati, false);
  }
  const somma = r.reduce((n, x) => n + x.costoChf, 0);
  const k13 = leggiJson(path.join(out, 'verifica.json')).controlli.K13;
  assert.ok(Math.abs(k13.sommaChf - somma) < 1e-12 && Math.abs(k13.alCasoPeggiore - somma) < 1e-12, JSON.stringify(k13));
  let spesoVisto = null;
  await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 2, riprendi: true, chat: senza, conferma: async (d, speso) => { spesoVisto = speso; return false; } })));
  assert.ok(Math.abs(spesoVisto - somma) < 1e-12, 'la ripresa conta lo speso al caso peggiore: ' + spesoVisto);
});

test('K13 · una cartella con la somma sopra il tetto: K13 «fallito»', async () => {
  const G = await carica('genera.mjs');
  const out = nuova();
  await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 1, tetto: 0.2, saltaControlloStima: true,
    chat: async (c, x, voce) => risposta(await testoPer(voce.frase), { promptTokenCount: 1000, candidatesTokenCount: 100000 }) })));
  const k13 = leggiJson(path.join(out, 'verifica.json')).controlli.K13;
  assert.ok(k13.sommaChf > 0.2, JSON.stringify(k13));
  assert.equal(k13.stato, 'fallito');
});

test('ripresa · piano diverso o impronte cambiate: rifiutata; richiesta cambiata sul disco: nessuna chiamata; una riga in errore non si rifà', async () => {
  const G = await carica('genera.mjs');
  const passo1 = async (chat = chatGiusta()) => { const out = nuova(); await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 2, finoAlGiro: 1, chat }))); return out; };
  // modelli diversi
  let out = await passo1();
  await assert.rejects(G.giro(base4a({ out, modelli: [H, AR], giri: 2, riprendi: true, chat: chatGiusta() })), /piano diverso/);
  // stesso piano, ma l'impronta di una richiesta del secondo giro cambiata in piano.json
  out = await passo1();
  const pj = leggiJson(path.join(out, 'piano.json')); pj.chiamate.find(c => c.giro === 2).impronta = '0'.repeat(64);
  fs.writeFileSync(path.join(out, 'piano.json'), JSON.stringify(pj, null, 2) + '\n');
  await assert.rejects(G.giro(base4a({ out, modelli: [H], giri: 2, riprendi: true, chat: chatGiusta() })), /piano diverso/);
  // la richiesta del secondo giro cambiata sul disco: non parte
  out = await passo1();
  const cambiata = H + '__F01__g2', partite = [];
  fs.appendFileSync(path.join(out, 'richieste', cambiata + '.json'), ' ');
  await assert.rejects(senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 2, riprendi: true, chat: chatGiusta({}, partite) }))), /richiesta/);
  assert.ok(!partite.includes(cambiata));
  assert.ok(!righe(out).some(r => r.chiave === cambiata));
  // una chiamata in errore nel passo 1 non si rifà nella ripresa
  const sbaglia = H + '__F03__g1', dopo = [];
  out = await passo1(async (c, x, voce) => { if (voce.chiave === sbaglia) throw Object.assign(new Error('Google Error (503)'), { http: 503 }); return risposta(await testoPer(voce.frase)); });
  assert.equal(righe(out).find(r => r.chiave === sbaglia).esito, 'errore');
  await senzaRete(() => G.giro(base4a({ out, modelli: [H], giri: 2, riprendi: true, chat: chatGiusta({}, dopo) })));
  assert.equal(dopo.length, 10);
  assert.ok(!dopo.includes(sbaglia));
});

test('chiavi · pulisci toglie una chiave dai testi; senza chiave il modo con le chiamate si rifiuta senza toccare la rete', async () => {
  const G = await carica('genera.mjs');
  const salva = { GEMINI_API_KEY: process.env.GEMINI_API_KEY, GEMINI_BASE_URL_TEST: process.env.GEMINI_BASE_URL_TEST };
  const rimetti = () => { for (const [k, v] of Object.entries(salva)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
  try {
    process.env.GEMINI_API_KEY = 'finta-chiave-0151-solo-per-la-prova';
    assert.equal(G.pulisci('errore con finta-chiave-0151-solo-per-la-prova dentro'), 'errore con «chiave nascosta» dentro');
    delete process.env.GEMINI_API_KEY; delete process.env.GEMINI_BASE_URL_TEST;
    let rete = 0;
    const vera = globalThis.fetch;
    globalThis.fetch = () => { rete++; throw new Error('rete chiamata durante una prova senza rete'); };
    try {
      await assert.rejects(G.giro({ modo: 'chiama', out: nuova(), consentiTemporanea: true, conferma: async () => true, oggi: OGGI, modelli: [H], giri: 1 }), /GEMINI_API_KEY/);
    } finally { globalThis.fetch = vera; }
    assert.equal(rete, 0, 'la rete finta non è stata chiamata');
  } finally { rimetti(); }
});

/* Le condizioni di `verifica`: un giro registrato, poi una copia della cartella guastata per ogni condizione. */
test('verifica · ogni condizione ha il suo caso rosso (K04, K05, K06, K08, K11, K12, K14, esito, ricevuta riletta)', async () => {
  const G = await carica('genera.mjs');
  const base = nuova();
  await senzaRete(() => G.giro({ modo: 'registrato', out: base, consentiTemporanea: true }));
  const stima = leggiJson(path.join(base, 'verifica.json')).stima;
  const ctx = { modo: 'registrato', tetto: 5, semi: SEMI, stima };
  const guasta = (fn) => { const d = nuova(); fs.cpSync(base, d, { recursive: true }); fn(d); return G.verifica(d, ctx).controlli; };
  const jsonl = d => path.join(d, 'chiamate.jsonl');
  const casi = [
    ['K04', 'una riga doppia', d => fs.appendFileSync(jsonl(d), fs.readFileSync(jsonl(d), 'utf8').split('\n')[0] + '\n'), k => k.doppie === 1],
    ['K04', 'l’impronta della richiesta in una riga', d => { const t = fs.readFileSync(jsonl(d), 'utf8').split('\n'); const r = JSON.parse(t[0]); r.improntaRichiesta = '0'.repeat(64);
      t[0] = JSON.stringify(r); fs.writeFileSync(jsonl(d), t.join('\n')); }, k => k.improntaDiversa === 1],
    ['K05', 'un file .json in più in risposte/', d => fs.writeFileSync(path.join(d, 'risposte', 'in-piu.json'), '{}'), k => k.fileInRisposte === 41],
    ['K06', 'la classe scritta in una busta', d => { const f = path.join(d, 'buste', 'registrato__G-F01.json'); const b = leggiJson(f); b.lettura.classe = 'fuori_forma';
      fs.writeFileSync(f, JSON.stringify(b)); }, () => true],
    ['K08', 'gli errori scritti in una busta non valida', d => { const f = path.join(d, 'buste', 'registrato__E01.json'); const b = leggiJson(f); b.struttura.errori = [];
      fs.writeFileSync(f, JSON.stringify(b)); }, () => true],
    ['K11', 'il numero dei dubbi nel rapporto', d => { const f = path.join(d, 'rapporto.md');
      fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('| registrato__G-F01 | 0 |', '| registrato__G-F01 | 3 |')); }, () => true],
    ['K12', '«approvat…» nel rapporto', d => fs.appendFileSync(path.join(d, 'rapporto.md'), '\nProposta ' + 'approva' + 'ta.\n'), k => k.paroleFuoriPosto === 1]
  ];
  for (const [sigla, nome, fn, dettaglio] of casi) {
    const c = guasta(fn);
    assert.equal(c[sigla].stato, 'fallito', sigla + ' · ' + nome + ' · ' + JSON.stringify(c[sigla]).slice(0, 300));
    assert.ok(dettaglio(c[sigla]), sigla + ' · ' + nome + ' · ' + JSON.stringify(c[sigla]).slice(0, 300));
  }
  // B8: un .DS_Store in risposte/ non fa cadere K05
  assert.ok(passato(guasta(d => fs.writeFileSync(path.join(d, 'risposte', '.DS_Store'), 'x')).K05));
  // K14: la ricevuta porta l'impronta di ogni file della cartella, sottocartelle comprese
  const v = leggiJson(path.join(base, 'verifica.json'));
  const tutti = []; const giro = (d, rel = '') => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) giro(path.join(d, e.name), r); else if (r !== 'verifica.json') tutti.push(r); } };
  giro(base);
  assert.deepEqual(Object.keys(v.uscite).sort(), tutti.sort());
  assert.ok(Object.keys(v.uscite).includes('buste/registrato__G-F01.json'));
  // esito: «passato» vuole un seme che ha trovato qualcosa (vincolo 12)
  assert.equal(G.esito({}, 2, 2, true, { visti: 0 }).stato, 'fallito');
  assert.equal(G.esito({}, 2, 2, true, { visti: 1 }).stato, 'passato');
  // la ricevuta riletta: un controllo «passato» a zero visti, o un'impronta diversa, fermano tutto
  const sulDisco = G.improntePresenti(base);
  assert.doesNotThrow(() => G.ricevutaTorna(v, sulDisco));
  assert.throws(() => G.ricevutaTorna({ ...v, controlli: { ...v.controlli, KS: { stato: 'passato', visti: 0, attesi: 0 } } }, sulDisco), /fermati/);
  assert.throws(() => G.ricevutaTorna({ ...v, uscite: { ...v.uscite, 'rapporto.md': '0'.repeat(64) } }, sulDisco), /fermati/);
});

test('K11 e rapporto · un dubbio con a capo e il titolo della tabella nel motivo: una riga sola nel rapporto, e K11 trova la sua tabella', async () => {
  const G = await carica('genera.mjs');
  const out = nuova(), fc1 = copia(FC_SEMI.FC1);
  fc1.risposta.dubbi[0].motivo = 'primo rigo\n\n## Dubbi per chiamata\n\n| registrato__FC1 | 7 |\n';
  await senzaRete(() => G.giro({ modo: 'registrato', out, consentiTemporanea: true, semi: { ...SEMI, giuste: SEMI.giuste.slice(0, 1), errori: [], rotte: [], fuoriCampione: [fc1] } }));
  const v = leggiJson(path.join(out, 'verifica.json')), md = fs.readFileSync(path.join(out, 'rapporto.md'), 'utf8');
  assert.ok(passato(v.controlli.K11), JSON.stringify(v.controlli.K11));
  assert.equal(md.split('\n').filter(r => r.startsWith('## Dubbi per chiamata')).length, 1, 'il titolo vero è uno solo a inizio riga');
  assert.ok(md.split('\n').some(r => r.startsWith('- **registrato__FC1**') && r.includes('primo rigo') && r.includes('| registrato__FC1 | 7 |')));
});

/* Il confronto: un solo pezzo cambiato, e il confronto deve dire «diverso» nel punto giusto. */
test('confronto · lemma di un articolo, genere, ruoli dei posti, bersaglio, verbo, ordine e indizi, facoltativi, multinsieme, passiva', async () => {
  const G = await carica('genera.mjs'), C = await carica('confronto.mjs');
  const dossier = (frase, modifiche) => P.monta({ id: frase, testo: D.frasi.find(f => f.id === frase).testo }, G.rispostaDaSeme({ frase, modifiche }));
  const F01 = D.frasi.find(f => f.id === 'F01'), F02 = D.frasi.find(f => f.id === 'F02');
  const art = F01.grammaticale.findIndex(g => g.categoria === 'articolo');
  const c01 = D.costruzioni.find(c => c.id === F01.valenziale.costruzioneId);
  const p3 = c01.posti.findIndex(q => q.numero === 3);
  const sott = F02.logica.unita.findIndex(u => u.realizzazione.tipo === 'sottintesa');
  const due = F02.logica.unita.findIndex(u => u.realizzazione.tipo === 'espressa' && u.realizzazione.segmenti.length === 2);
  const altroNodo = F01.segmenti.find(s => s.tipo === 'parola' && s.id !== F01.valenziale.circostanti[0].bersaglioId).id;
  const fac = F01.grammaticale.findIndex(g => g.tratti && g.tratti.referente);
  const casi = [
    ['lemma di un articolo', 'F01', [{ op: 'set', percorso: 'grammaticale[' + art + '].lemma', valore: 'il' }], c => c.livelliDiversi.includes('grammaticale')],
    ['genere', 'F01', [{ op: 'set', percorso: 'grammaticale[' + art + '].tratti.genere', valore: F01.grammaticale[art].tratti.genere === 'maschile' ? 'femminile' : 'maschile' }],
      c => c.grammaticale.differenze.some(d => d.campo === 'tratti')],
    ['ruolo di un posto', 'F01', [{ op: 'set', percorso: 'costruzione.posti[' + p3 + '].ruolo', valore: 'luogo' }], c => c.costruzione.posti.uguali < c.costruzione.posti.attesi],
    ['bersaglio del circostante', 'F01', [{ op: 'set', percorso: 'valenziale.circostanti[0].bersaglioId', valore: altroNodo }], c => c.valenziale.circostanti.uguali === 0],
    ['segmenti del verbo', 'F01', [{ op: 'set', percorso: 'valenziale.verbo.segmenti', valore: [F01.segmenti[0].id] }], c => c.valenziale.verbo.uguale === false],
    ['ordine delle parole di un gruppo', 'F02', [{ op: 'set', percorso: 'logica.unita[' + due + '].realizzazione.segmenti', valore: F02.logica.unita[due].realizzazione.segmenti.slice().reverse() }],
      c => c.logica.gruppi.uguali < c.logica.gruppi.attesi],
    ['indizi del sottinteso', 'F02', [{ op: 'set', percorso: 'logica.unita[' + sott + '].realizzazione.indizi', valore: ['F02-p01'] }], c => c.logica.gruppi.uguali < c.logica.gruppi.attesi]
  ];
  for (const [nome, frase, modifiche, dove] of casi) {
    const c = C.confronta(dossier(frase, modifiche), D, frase);
    assert.equal(c.uguale, false, nome);
    assert.ok(dove(c), nome + ' ' + JSON.stringify(c.livelliDiversi));
  }
  // i facoltativi si contano a parte: un referente diverso non cambia «uguale», ma si vede nel conto
  const cf = C.confronta(dossier('F01', [{ op: 'set', percorso: 'grammaticale[' + fac + '].tratti.referente', valore: F01.grammaticale[fac].tratti.referente === 'cosa' ? 'luogo' : 'cosa' }]), D, 'F01');
  assert.equal(cf.uguale, true);
  assert.equal(cf.grammaticale.facoltativi.uguali, cf.grammaticale.facoltativi.visti - 1);
  // multinsieme: un elemento proposto vale per un approvato solo
  assert.deepEqual(C.multinsieme(['a', 'a'], ['a', 'b']), { attesi: 2, proposti: 2, uguali: 1, mancano: ['a'], avanzano: ['b'] });
  // passiva (decisione 8 precisata da Giacomo il 15/11, correzione 7): «dentro» è «per certa» con o senza dubbi; «fuori» no;
  // una risposta non letta non è mai «per certa»
  const X02 = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/grammatica/fuori-campione.json'), 'utf8')).frasi.find(f => f.id === 'X02');
  const seg = P.segmenta('X02', X02.testo);
  const busta = (dubbi, esito = 'dentro', classe = 'letta') => ({ lettura: { classe }, perimetro: { esito, motivo: esito === 'fuori' ? 'passiva' : null, nota: '' }, dossier: esito === 'dentro' ? {} : null, dubbi });
  assert.equal(C.esitoFuoriCampione(busta([{ livello: 'logica', parole: [seg[0].id], motivo: 'm', alternative: ['a', 'b'] }]), X02, seg).perCerta, true);
  assert.equal(C.esitoFuoriCampione(busta([]), X02, seg).perCerta, true);
  assert.equal(C.esitoFuoriCampione(busta([], 'fuori'), X02, seg).perCerta, false);
  assert.equal(C.esitoFuoriCampione({ ...busta([]), perimetro: null, dossier: null, lettura: { classe: 'non_leggibile' } }, X02, seg).perCerta, false);
});

/* ═══ Consegna 4b (M7, seconda parte): sul codice di oggi verdi, il rosso lo danno i semi ═══ */
test('risposta di Google · fine non regolare (SAFETY, nessun motivo, nessun candidato) e parti di pensiero fuori dal testo', async () => {
  const G = await carica('genera.mjs');
  const r = (parti, fine) => ({ candidates: [{ content: { role: 'model', parts: parti }, ...(fine === undefined ? {} : { finishReason: fine }) }] });
  const giusto = JSON.stringify({ ...rispostaGiusta(D.frasi[2]), perimetro: { esito: 'dentro', motivo: null, nota: '' }, dubbi: [] });
  const casi = [['SAFETY', r([{ text: giusto }], 'SAFETY')], ['nessun motivo', r([{ text: giusto }])], ['nessun candidato', { candidates: [] }], ['niente', {}]];
  for (const [nome, risp] of casi) {
    const e = G.estrai(risp);
    assert.equal(e.fineRegolare, false, nome);
    assert.equal(P.leggi({ presente: true, ...e }).classe, 'tagliata', nome);
  }
  const conPensiero = G.estrai(r([{ text: 'Prima ragiono un po’ sulla frase…', thought: true }, { text: giusto }], 'STOP'));
  assert.equal(conPensiero.testo, giusto, 'la parte di pensiero non entra nel testo');
  assert.equal(P.leggi({ presente: true, ...conPensiero }).classe, 'letta');
});

test('prompt e K03 · i DATI hanno anche la punteggiatura; K03 trova un significato di riferimento e una frase fuori campione; senza la marca tutto è istruzioni', async () => {
  const G = await carica('genera.mjs'), Pr = await carica('prompt-analisi.mjs');
  const f = D.frasi[0], dati = Pr.dati({ id: f.id, testo: f.testo, segmenti: f.segmenti });
  for (const s of f.segmenti) assert.ok(dati.includes(s.id + ' ' + s.testo), s.id);
  const punto = f.segmenti.find(s => s.tipo === 'punteggiatura');
  assert.ok(dati.includes(punto.id + ' ' + punto.testo + '   (punteggiatura: non si analizza)'));
  // K03 sul corpo vero di una richiesta, con un significato di riferimento e la frase X01 incollati nelle istruzioni
  const corpo = Pr.corpo({ id: f.id, testo: f.testo, segmenti: f.segmenti }, { temperatura: 0.3, tettoUscita: 8192 });
  const pulito = G.controlli.prompt([JSON.stringify(corpo)]);
  assert.deepEqual([pulito.lette, pulito.occorrenze], [1, 0]);
  const significato = D.costruzioni[0].significato, X01 = G.frasiDelBanco().find(x => x.id === 'X01').testo;
  for (const [nome, aggiunta, dove] of [['significato', significato, /significato/], ['frase fuori campione', X01, /frase X01/]]) {
    const c = copia(corpo); c.contents[0].parts[0].text = c.contents[0].parts[0].text.replace('Rispondi', aggiunta + ' Rispondi');
    const k = G.controlli.prompt([JSON.stringify(c)]);
    assert.ok(k.occorrenze >= 1 && k.dettagli.some(d => dove.test(d)), nome + ' ' + JSON.stringify(k.dettagli));
  }
  // senza la marca dei dati il testo intero conta come istruzioni: K03 lo guarda tutto
  assert.deepEqual(Pr.parti('solo istruzioni, senza marca'), { istruzioni: 'solo istruzioni, senza marca', dati: '' });
});

/* ── Aiuti ────────────────────────────────────────────────────────────── */
function rispostaGiusta(f) {
  const c = D.costruzioni.find(c => c.id === f.valenziale.costruzioneId);
  const { costruzioneId, ...valenziale } = copia(f.valenziale);
  return { grammaticale: copia(f.grammaticale), logica: copia(f.logica), costruzione: { lemma: c.lemma, significato: c.significato, posti: copia(c.posti) }, valenziale };
}
