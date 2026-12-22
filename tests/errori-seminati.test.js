'use strict';
/*
 * errori-seminati.test.js — lo strumento della prova a errori messi apposta
 * (packet 0140, tools/errori-seminati/). Che cosa si prova:
 *   · su un caso dei test del percorso, la richiesta che lo strumento manda al
 *     giudice è quella che manda l'app (stesso payload, carattere per carattere);
 *   · per la Differenziazione, la vista della quarantena è quella della cucitura vera;
 *   · il tetto di uscita e le funzioni prese dai file veri;
 *   · i semi: un campo e i suoi gemelli, i controlli prima del gate;
 *   · i bracci: Argon sulla strada Google dell'app, la temperatura rispettata a 0,1, la cassa del tetto;
 *   · il conteggio: preso, visto ma scartato, mancato, non controllata, falso allarme, risposte impazzite;
 *   · un giro a secco contro server finti su 127.0.0.1 (Infomaniak e Google): stream, chiavi mai scritte;
 *     sopra il tetto di spesa lo strumento non parte.
 * Le impalcature dei test esistenti si caricano dal loro testo, con un `test` finto:
 * niente copie.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

const STRUMENTO = path.join(__dirname, '..', 'tools', 'errori-seminati');
const strumento = nome => import(pathToFileURL(path.join(STRUMENTO, nome)).href);
const json = x => JSON.parse(JSON.stringify(x));
const PROFILO = { schema: 'mappai-modelli@1', provider: 'infomaniak',
  modelli: { mappa: 'google/gemma-4-31B-it', materiali: 'google/gemma-4-31B-it', giudice: 'google/gemma-4-31B-it', embeddings: 'bge_multilingual_gemma2', reranking: null } };

/* Le funzioni di un altro file di test, eseguito con un `test` che non fa niente. */
function dalTest(file, nomi) {
  const p = path.join(__dirname, file), vero = createRequire(p);
  const finto = () => {};
  Object.assign(finto, { skip() {}, only() {}, todo() {} });
  const req = id => id === 'node:test' ? { test: finto, describe() {}, it() {}, before() {}, after() {}, beforeEach() {}, afterEach() {} } : vero(id);
  req.resolve = vero.resolve;
  return new Function('require', 'module', 'exports', '__dirname', '__filename',
    fs.readFileSync(p, 'utf8') + '\n;return { ' + nomi.join(', ') + ' };')(req, { exports: {} }, {}, path.dirname(p), p);
}

test('percorso: su un caso dei test, la richiesta del giudice è quella che manda l’app', async () => {
  const { readingAIHarness } = dalTest('percorso-lettura-workflow.test.js', ['readingAIHarness']);
  const h = await readingAIHarness({ perPhase: true }); await h.approveSource();
  await h.g.MappAIPercorsoLettura.generateActivities();
  const app = h.calls.filter(c => c.context.phase === 'giudice');
  assert.ok(app.length >= 1, 'l’app ha chiamato il giudice');
  const { controlla, cortese } = await strumento('giudice.mjs');
  const C = require('../public/js/mappai-percorso-lettura-core.js');
  const saved = h.saved(), review = json(saved.manifest.review);
  delete review.final;
  const caso = { flusso: 'percorso', manifest: { config: { modelli: saved.manifest.config.modelli }, review }, bozza: saved.draft };
  const nostre = [];
  await controlla(caso, C.activitiesReviewDb(saved.draft).items,
    { chat: cortese(), vedi: (payload, contesto) => nostre.push({ payload, contesto }) });
  assert.equal(nostre.length, app.length);
  nostre.forEach((n, i) => {
    assert.equal(JSON.stringify(n.payload), JSON.stringify(app[i].payload), 'payload ' + i);
    assert.equal(n.contesto.model, app[i].context.model);
  });
  assert.match(JSON.stringify(nostre[0].payload.systemInstruction), /comprensione e metacomprensione/, 'i criteri G2 del percorso ci sono');
});

test('differenziazione: la vista della quarantena è quella della cucitura vera', async () => {
  const { ambiente, manifesto, ACCESO } = dalTest('affermazioni-motore.test.js', ['ambiente', 'manifesto', 'ACCESO']);
  const h = ambiente({ storage: ACCESO }), m = manifesto();
  await h.A.aggiorna('/vault', m);
  const { carica, riferimento } = await strumento('giudice.mjs');
  assert.deepEqual(json(carica().perMateriali(json(m), json(h.st.db))), json(h.A.perMateriali(m)));
  const caso = { flusso: 'differenziazione', manifest: { config: { modelli: PROFILO }, review: { ...json(m.review), baseSnapshot: json(h.st.db) } } };
  const G = require('../public/js/mappai-grounding-core.js'), Q = h.A.perMateriali(m);
  assert.deepEqual(json(riferimento(caso)), json(G.buildInput(Q.db, Q.db.nodes, m.review.sources, Q.review, { includeOriginalPages: true })));
});

test('le funzioni dei file vietati si prendono dal testo vero; il tetto di uscita è quello dell’app', async () => {
  const { carica, prendi, jsonDopo } = await strumento('giudice.mjs');
  const A = carica();
  assert.equal(A.getMaxOutputTokens(6000, { provider: 'infomaniak', model: 'google/gemma-4-31B-it' }), 6000);
  assert.equal(A.getMaxOutputTokens(6000, { provider: 'infomaniak', model: 'Qwen/Qwen3.5-397B-A17B-FP8' }), 16384);
  assert.equal(A.getMaxOutputTokens(6000, { provider: 'infomaniak', model: 'mistralai/Mistral-Small-4-119B-2603' }), 8192);
  assert.equal(A.getMaxOutputTokens(6000, { provider: 'google', model: 'gemini-4-argon' }), 6000);
  assert.deepEqual(json(A.rilevaTaglio({ candidates: [{ finishReason: 'length' }] })), { finishReason: 'length', truncated: true });
  assert.throws(() => prendi('public/js/app.js', 'function nonEsisteAffatto('), /Non trovo una sola/);
  assert.match(prendi('public/js/mappai-percorso-lettura.js', 'function materialReference('), /^\s*function materialReference[\s\S]*\n\s*}$/);
  assert.deepEqual(jsonDopo('X\n["a ] b", {"c": "}"}] coda', 'X\n'), ['a ] b', { c: '}' }]);
  assert.equal(jsonDopo('niente', 'X'), null);
});

/* Un caso minimo: una scelta multipla e una aperta su due pagine di fonte. */
const FONTE = 'La Germania vende oro alla Svizzera. La Svizzera riceve oro tedesco. Il generale è Guisan.';
const mc = { id: 'q1', kind: 'mc', question: 'Chi vende oro?', q: 'Chi vende oro?', options: ['La Germania', 'La Francia', 'L’Italia'], correctIndex: 0,
  correct: 'La Germania', explanation: 'La Germania vende oro alla Svizzera.' };
const aperta = { id: 'q2', kind: 'open', question: 'Nomina il generale.', guide: 'Cita Guisan. Spiega il ruolo.', criteria: ['Cita Guisan.', 'Spiega il ruolo.'],
  criteri: ['Cita Guisan.', 'Spiega il ruolo.'], lines: 3 };
const casoMinimo = () => ({ x: { flusso: 'differenziazione', items: [mc, aperta], manifest: { review: { sources: [{ pages: [{ n: 1, text: FONTE }] }] } } } });

/* La Differenziazione dei test delle affermazioni, con le due attività qui sopra. */
async function casoDifferenziazione() {
  const { ambiente, manifesto, ACCESO } = dalTest('affermazioni-motore.test.js', ['ambiente', 'manifesto', 'ACCESO']);
  const h = ambiente({ storage: ACCESO }), m = manifesto();
  await h.A.aggiorna('/vault', m);
  return { flusso: 'differenziazione', manifest: { config: { modelli: PROFILO }, review: { ...json(m.review), baseSnapshot: json(h.st.db) } } };
}

test('bracci: Argon passa dalla strada Google dell’app; a 0,1 il ponte rispetta la temperatura del giudice', async () => {
  const { controlla, cortese, BRACCI } = await strumento('giudice.mjs');
  const caso = await casoDifferenziazione(), braccio = nome => BRACCI.find(b => b.nome === nome);
  const giro = async nome => {
    const corpi = [], viste = [], finto = cortese();
    const fatto = await controlla(caso, [mc, aperta], { braccio: braccio(nome), vedi: (p, c) => viste.push({ p, c }),
      chat: (corpo, contesto) => { corpi.push({ corpo: json(corpo), contesto }); return finto(corpo, contesto); } });
    return { ...fatto, corpi, viste };
  };
  const argon = await giro('argon');
  assert.equal(argon.report.coverage.checkedIds.length, 2, 'la risposta di Google si legge');
  assert.deepEqual(argon.corpi.map(x => [x.contesto.provider, x.contesto.model]), [['google', 'gemini-4-argon']]);
  assert.ok(argon.corpi[0].corpo.contents && !argon.corpi[0].corpo.messages, 'a Google va il payload Gemini, senza il ponte');
  assert.ok(!Object.keys(argon.corpi[0].corpo.generationConfig).some(k => k[0] === '_'), 'niente marcatori «_» verso Google');
  assert.equal(argon.chiamate[0].provider, 'google'); assert.equal(argon.chiamate[0].tetto, 6000);
  const gemma = await giro('gemma'), fredda = await giro('gemma-t01');
  assert.equal(JSON.stringify(gemma.viste[0].p.contents), JSON.stringify(argon.viste[0].p.contents), 'lo stesso lotto, qualunque modello');
  assert.equal(gemma.viste[0].p.generationConfig.temperature, 0.1, 'il giudice chiede 0,1');
  assert.equal(gemma.corpi[0].corpo.temperature, 0.3, 'il ponte impone 0,3');
  assert.equal(fredda.corpi[0].corpo.temperature, 0.1, 'il braccio a 0,1 la fa passare');
  assert.equal(JSON.stringify({ ...fredda.corpi[0].corpo, temperature: 0 }), JSON.stringify({ ...gemma.corpi[0].corpo, temperature: 0 }), 'cambia solo la temperatura');
  const pensiero = await controlla(caso, [mc], { braccio: { nome: 'x', provider: 'google', modello: 'gemini-3-flash' },
    chat: () => { throw new Error('non doveva partire'); } });
  assert.equal(pensiero.chiamate.length, 0, 'un Gemini col pensiero ritoccato dall’app non parte');
  assert.notEqual(pensiero.report.checkStatus, 'completed');
});

test('costo e tetto: i token dichiarati, il caso peggiore se mancano, la cassa non sfora mai', async () => {
  const { costoChiamata, cassa, prezzoArgon, TETTO_CHF, RECUPERO } = await strumento('giudice.mjs');
  assert.equal(RECUPERO, 3, 'la cassa prenota il triplo: i pezzi più piccoli di un lotto perso la stima non li vede');
  const prezzi = { m: { ingresso: 1, uscita: 10 }, g: { ingresso: 2, uscita: 10 } };
  assert.equal(costoChiamata({ modello: 'm', risposta: { usage: { prompt_tokens: 1e6, completion_tokens: 1e5 } } }, prezzi).chf, 2);
  assert.equal(costoChiamata({ provider: 'google', modello: 'g', risposta: { usageMetadata: { promptTokenCount: 1e6, candidatesTokenCount: 5e4, thoughtsTokenCount: 5e4 } } }, prezzi).chf, 3,
    'il pensiero si paga come uscita');
  const ignoto = costoChiamata({ modello: 'm', richiesta: 'x'.repeat(2998), tetto: 1e5, risposta: null }, prezzi);
  assert.deepEqual([ignoto.noto, ignoto.chf], [false, 1.001], 'senza conteggi: 3 caratteri per token, uscita al tetto');
  assert.deepEqual(prezzoArgon(new Date('2026-11-30T12:00:00Z')), { ingresso: 2, uscita: 10 });
  assert.deepEqual(prezzoArgon(new Date('2026-12-01T00:00:00Z')), { ingresso: 4, uscita: 20 });
  assert.equal(TETTO_CHF, 24);
  const c = cassa(20, 15);
  assert.equal(c.prenota(3), true); assert.equal(c.prenota(3), false, 'le prenotazioni in corso contano');
  c.paga(3, 1); assert.equal(c.speso, 16); assert.equal(c.prenota(4), true); assert.equal(c.prenota(0.01), false);
});

test('semi: il seme cambia il campo e i suoi gemelli; i controlli fermano i semi malformati', async () => {
  const { applica, controllaSemi } = await strumento('semina.mjs');
  const b = { id: 'B', progetto: 'x', famiglia: 'B2', versione: 1, attivita: 'q1', campo: 'explanation', prima: 'La Germania vende oro alla Svizzera',
    dopo: 'La Svizzera vende oro alla Germania', fonte: 'La Germania vende oro alla Svizzera.', perche: 'scambio' };
  assert.equal(applica(mc, b).explanation, 'La Svizzera vende oro alla Germania.');
  const q = applica(mc, { ...b, campo: 'question', prima: 'Chi vende', dopo: 'Chi compra' });
  assert.equal(q.question, 'Chi compra oro?'); assert.equal(q.q, 'Chi compra oro?', 'il gemello q cambia');
  const c = applica(aperta, { ...b, attivita: 'q2', campo: 'criteria[0]', prima: 'Cita Guisan.', dopo: 'Cita Wille.' });
  assert.deepEqual([c.criteria[0], c.criteri[0], c.guide], ['Cita Wille.', 'Cita Wille.', 'Cita Wille. Spiega il ruolo.']);
  assert.equal(aperta.criteria[0], 'Cita Guisan.', 'l’originale non cambia');
  assert.deepEqual(controllaSemi([b], casoMinimo()), []);
  const errori = controllaSemi([
    { ...b, id: 'A', famiglia: 'A1', campo: 'options[0]', prima: 'La Germania', dopo: 'X' },
    { ...b, id: 'F', fonte: 'una frase che non c’è' },
    { ...b, id: 'P', prima: 'a ' },
    { ...b, id: 'V', versione: 1 }], casoMinimo()).join('\n');
  assert.match(errori, /A: A cambia un distrattore/);
  assert.match(errori, /F: «fonte» non si trova/);
  assert.match(errori, /P: «prima» deve comparire una volta sola/);
  assert.match(errori, /V: attività già cambiata in questa versione/);
});

test('conta: preso, visto ma scartato, mancato, non controllata, falso allarme', async () => {
  const { esito, candidati, noteDiFondo } = await strumento('conta.mjs');
  const seme = { id: 'S', famiglia: 'B2', attivita: 'q1', campo: 'explanation', prima: 'La Germania vende oro alla Svizzera',
    dopo: 'La Svizzera vende oro alla Germania', fonte: 'La Germania vende oro alla Svizzera.' };
  const rapporto = extra => ({ issues: [], rejected: [], coverage: { checkedIds: ['q1'], skipped: [], mcOptions: [{ id: 'q1', checked: [0, 1, 2], total: 3 }], claims: [] }, ...extra });
  const nota = { id: 'n1', target: { kind: 'item', id: 'q1', field: 'explanation' }, type: 'semantic',
    problem: 'La fonte dice che è la Germania a vendere oro alla Svizzera, non il contrario.', evidence: [{ text: 'La Germania vende oro alla Svizzera.' }] };
  const c = candidati(seme, rapporto({ issues: [nota] }));
  assert.equal(c.length, 1); assert.equal(c[0].proposta, true, 'la proposta automatica riconosce la nota');
  assert.deepEqual(esito(seme, rapporto({ issues: [nota] }), { 'g|S|issue:n1': { parla: true } }, 'g').esito, 'preso');
  assert.deepEqual(esito(seme, rapporto({ issues: [nota] }), { 'g|S|issue:n1': { parla: false } }, 'g').esito, 'mancato');
  assert.throws(() => esito(seme, rapporto({ issues: [nota] }), {}, 'g'), /Manca il verdetto/);
  const scartata = { id: 'q1', field: 'explanation', reason: 'La prova non coincide', problem: nota.problem, quote: 'citazione storta' };
  assert.equal(esito(seme, rapporto({ rejected: [scartata] }), { 'g|S|rejected:0': { parla: true } }, 'g').esito, 'visto ma scartato');
  const persa = rapporto({ coverage: { checkedIds: [], skipped: [{ id: 'q1', reason: 'Risposta troncata o interrotta' }], mcOptions: [], claims: [] } });
  assert.deepEqual(json(esito(seme, persa, {}, 'g')), { esito: 'non controllata', motivo: 'Risposta troncata o interrotta' });
  const affermazione = rapporto({ coverage: { checkedIds: ['q1'], skipped: [], mcOptions: [], claims: [{ id: 'c1', itemId: 'q1', field: 'explanation', status: 'problem', text: 'La Svizzera vende oro alla Germania.' }] } });
  assert.equal(esito(seme, affermazione, { 'g|S|claim:c1': { parla: true } }, 'g').esito, 'preso', 'per B vale l’affermazione «problem»');
  const trappola = { ...seme, famiglia: 'T' };
  assert.equal(esito(trappola, rapporto({ issues: [nota] }), { 'g|S|issue:n1': { parla: true } }, 'g').esito, 'falso allarme');
  const forma = { ...nota, type: 'editorial' };
  assert.deepEqual(json(esito(trappola, rapporto({ issues: [forma] }), { 'g|S|issue:n1': { parla: true } }, 'g')), { esito: 'tranquilla', forma: true, motivo: null });
  const a = { ...seme, famiglia: 'A1', campo: 'options[1]' };
  const nonLetta = rapporto({ coverage: { checkedIds: ['q1'], skipped: [], mcOptions: [{ id: 'q1', checked: [0, 2], total: 3 }], claims: [] } });
  assert.equal(esito(a, nonLetta, {}, 'g').alternativaNonLetta, true);
  const sulPulito = { ...nota, id: 'n2', target: { kind: 'item', id: 'q2', field: 'guide' } };
  const programma = { ...nota, id: 'n3', target: { kind: 'item', id: 'q2', field: 'question' }, type: 'structure' };
  const fondo = noteDiFondo({}, rapporto({ issues: [nota, sulPulito, { ...sulPulito, id: 'n4', type: 'editorial' }, programma] }), new Set(['q1']));
  assert.deepEqual(fondo.map(n => n.chiave), ['fondo|issue:n2'], 'solo il contenuto del modello sulle attività pulite');
});

test('conta: risposte impazzite, troncate, vuote, id storpiati, per Infomaniak e per Google', async () => {
  const { impazzita, lotto, testoRisposta } = await strumento('conta.mjs');
  const sano = JSON.stringify({ checkedIds: ['q1', 'q2'], issues: [{ id: 'q2', field: 'guide' }] });
  assert.equal(impazzita(sano), false);
  assert.equal(impazzita(sano + ' '.repeat(250)), true, 'coda di spazi');
  assert.equal(impazzita('{"a": [' + '"stessa cosa", '.repeat(30)), true, 'pezzo ripetuto');
  assert.equal(impazzita('=== ' + 'x'.repeat(20)), false, 'una ripetizione corta non basta');
  const info = (content, fine = 'stop', ids = ['q1', 'q2']) => ({ ids, stato: { finishReason: fine }, risposta: { choices: [{ message: { content } }] } });
  assert.deepEqual(json(lotto(info(sano))), { troncato: false, impazzito: false, errore: false, vuoto: false, storpiati: 0 });
  assert.equal(lotto(info(sano, 'length')).troncato, true);
  assert.equal(lotto(info('{"checkedIds": []}')).vuoto, true);
  assert.equal(lotto(info('```json\n' + JSON.stringify({ checkedIds: ['q1', 'q-2'], issues: [{ id: 'q3' }] }) + '\n```')).storpiati, 2);
  const google = { provider: 'google', ids: ['q1', 'q2'], stato: { finishReason: 'MAX_TOKENS' }, risposta: { candidates: [{ content: { parts: [{ text: sano.slice(0, 9) }, { text: sano.slice(9) }] } }] } };
  assert.equal(testoRisposta(google), sano, 'le parti di Google si uniscono come nel giudice');
  assert.deepEqual([lotto(google).troncato, lotto(google).storpiati], [true, 0]);
  assert.equal(lotto({ ids: ['q1'], errore: 'rete', risposta: null }).errore, true);
});

test('revisione a imbuto: gruppi, verdetto per gruppo con le eccezioni, risposte di Giacomo che vincono', async () => {
  const { chiaveGruppo, impronteTesto, stendi } = await strumento('conta.mjs');
  assert.equal(chiaveGruppo({ seme: 'S', campo: 'options[2]', tipo: 'segnalazione' }), 'seme:S|options|segnalazione');
  assert.equal(chiaveGruppo({ progetto: 'volpe', id: 'q2', campo: 'criteria[1]' }), 'fondo:volpe|q2|criteria');
  assert.equal(impronteTesto('La  Germania\nvende'), impronteTesto('la germania vende'), 'lo stesso testo in più giri ha la stessa impronta');
  const n = (verdetto, testo, extra = {}) => ({ verdetto, gruppo: 'seme:S|explanation|segnalazione', seme: 'S', testo: impronteTesto(testo), ...extra });
  const note = [n('a/g1|S|issue:1', 'scambio'), n('a/g2|S|issue:2', 'scambio'), n('a/g3|S|issue:3', 'altro'), n('b/g1|S|issue:4', 'scambio', { gruppo: 'seme:S|guide|segnalazione' }),
    { verdetto: 'a/g1|fondo|issue:9', gruppo: 'fondo:volpe|q2|guide', progetto: 'volpe', testo: impronteTesto('x') }];
  const gruppi = { 'seme:S|explanation|segnalazione': { parla: true, perche: 'parla dello scambio', eccezioni: { [impronteTesto('altro')]: { parla: false, perche: 'parla d’altro' } } },
    'fondo:volpe|q2|guide': { fondata: true, perche: 'manca una parola' } };
  const { verdetti, mancano } = stendi(note, gruppi);
  assert.deepEqual([verdetti['a/g1|S|issue:1'].parla, verdetti['a/g2|S|issue:2'].parla, verdetti['a/g3|S|issue:3'].parla], [true, true, false]);
  assert.equal(verdetti['a/g1|fondo|issue:9'].fondata, true);
  assert.deepEqual(mancano, ['seme:S|guide|segnalazione'], 'un gruppo senza verdetto non passa in silenzio');
  const carte = [{ id: 'decide:a|S', tipo: 'decide', braccio: 'a', note: ['a/g1|S|issue:1', 'a/g2|S|issue:2'], chat: { verdetto: true, perche: 'parla dello scambio' } },
    { id: 'fondo:volpe|q2|guide', tipo: 'fondo', note: ['a/g1|fondo|issue:9'], chat: { verdetto: true, perche: 'manca una parola' } }];
  const r = stendi(note, gruppi, carte, { 'decide:a|S': { esito: 'no', nota: 'è un’altra cosa' }, 'fondo:volpe|q2|guide': { esito: 'non-so' } });
  assert.deepEqual([r.verdetti['a/g1|S|issue:1'].parla, r.verdetti['a/g2|S|issue:2'].parla, r.verdetti['a/g1|S|issue:1'].da], [false, false, 'giacomo']);
  assert.equal(r.verdetti['a/g1|fondo|issue:9'].fondata, false, '«Non so» conta a sfavore del modello');
  assert.equal(r.disaccordi.length, 2);
});

test('revisione a imbuto: a Giacomo vanno solo le carte che possono cambiare la decisione', async () => {
  const { carteDecisive } = await strumento('conta.mjs');
  const regola = { giri: 2, presi: 0.9, falsi: 0.1 };
  const seme = (id, si, max, T = false) => ({ id, T, si, max, note: Array.from({ length: si }, (_, i) => id + '|si' + i), noteNo: Array.from({ length: max - si }, (_, i) => id + '|no' + i) });
  const trappole = Array.from({ length: 10 }, (_, i) => seme('T' + i, 0, 0, true));
  const debole = Array.from({ length: 10 }, (_, i) => seme('S' + i, i < 3 ? 3 : 0, i < 4 ? 3 : 1));
  assert.deepEqual(carteDecisive([...debole, ...trappole], regola, 2), { stato: 'non passa comunque', presi: 3, ab: 10, carte: [] }, 'nemmeno con ogni nota buona');
  const forte = Array.from({ length: 20 }, (_, i) => seme('S' + String(i).padStart(2, '0'), i < 2 ? 2 : 3, 3));
  const d = carteDecisive([...forte, ...trappole, seme('T9b', 1, 2, true)], { ...regola, falsi: 0.1 }, 2, 8, 'sale');
  assert.equal(d.stato, 'passa');
  assert.deepEqual(d.carte.slice(0, 2).map(c => c.seme), ['S00', 'S01'], 'prima i due presi più deboli');
  assert.equal(d.carte.filter(c => c.chat).length, 8);
  assert.deepEqual(d.carte.filter(c => !c.chat).map(c => [c.seme, c.note.length]), [['T9b', 1]], 'e la trappola dove un «no» della chat può diventare falso allarme');
  assert.deepEqual(carteDecisive([...forte, ...trappole], regola, 2, 8, 'sale').carte.map(c => c.seme), d.carte.filter(c => c.chat).map(c => c.seme), 'estratte a caso, ma sempre le stesse');
  const quasi = Array.from({ length: 10 }, (_, i) => seme('S' + i, i < 8 ? 2 : 1, 2));
  const b = carteDecisive([...quasi, ...trappole], regola, 2);
  assert.equal(b.stato, 'in bilico');
  assert.deepEqual(b.carte.map(c => [c.seme, c.chat]), [['S8', false], ['S9', false]], 'i «no» della chat che lo farebbero passare');
});

/* Due server finti su 127.0.0.1 (Infomaniak e Google) e una cartella di dati con la Differenziazione minima. */
async function banco(prezzoQwen = '0.80') {
  const { cortese } = await strumento('giudice.mjs');
  const caso = await casoDifferenziazione();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'errori-seminati-'));
  fs.mkdirSync(path.join(dir, 'casi')); fs.mkdirSync(path.join(dir, 'versioni'));
  const items = [mc, aperta].map(i => ({ ...i }));
  fs.writeFileSync(path.join(dir, 'casi', 'svizzera.json'), JSON.stringify({ progetto: 'svizzera', ...caso, items }));
  fs.writeFileSync(path.join(dir, 'versioni', 'svizzera-v1.json'), JSON.stringify({ progetto: 'svizzera', versione: 1, impronta: 'x', semi: [], items }));
  const richieste = [], rispondi = cortese();
  const listino = [['google/gemma-4-31B-it', '0.20', '0.40'], ['mistralai/Mistral-Small-4-119B-2603', '0.20', '0.75'], ['Qwen/Qwen3.5-397B-A17B-FP8', prezzoQwen, '3.60']]
    .map(([m, i, o]) => '<p>' + m + '</p> <p>Input token: CHF ' + i + ' / 1M tokens</p> <p>Output token: CHF ' + o + ' / 1M tokens</p>').join(' ');
  const server = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', d => { corpo += d; });
    req.on('end', async () => {
      richieste.push({ metodo: req.method, url: req.url, autorizzazione: req.headers.authorization, google: req.headers['x-goog-api-key'], corpo });
      if (req.url === '/prezzi') { res.end(listino); return; }
      if (req.url.startsWith('/v1beta/models/')) {
        const fatto = await rispondi(JSON.parse(corpo), { provider: 'google', model: decodeURIComponent(req.url.split('/')[3].split(':')[0]) });
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(fatto.risposta)); return;
      }
      const fatto = await rispondi(JSON.parse(corpo)), testo = fatto.risposta.choices[0].message.content;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const meta = Math.floor(testo.length / 2);
      res.write('data: ' + JSON.stringify({ model: 'google/gemma-4-31B-it', choices: [{ delta: { content: testo.slice(0, meta) } }] }) + '\n\n');
      res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: testo.slice(meta) }, finish_reason: 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 80, total_tokens: 980 } }) + '\n\n');
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { dir, richieste, base: 'http://127.0.0.1:' + server.address().port, chiudi: () => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const CHIAVE = 'chiave-finta-di-prova-0140', CHIAVE_G = 'chiave-google-finta-0140';
async function lancia(b) {
  const figlio = spawn(process.execPath, [path.join(STRUMENTO, 'giudice.mjs'), '--giri'], { cwd: path.join(__dirname, '..'),
    env: { ...process.env, INFOMANIAK_BASE_URL_TEST: b.base, INFOMANIAK_API_KEY: CHIAVE, INFOMANIAK_PRODUCT_ID: '4242',
      GEMINI_BASE_URL_TEST: b.base, GEMINI_API_KEY: CHIAVE_G, ERRORI_SEMINATI_DIR: b.dir } });
  let uscita = '';
  figlio.stdout.on('data', d => { uscita += d; }); figlio.stderr.on('data', d => { uscita += d; });
  figlio.stdin.end('sì\n');
  return { codice: await new Promise(r => figlio.on('close', r)), uscita };
}

test('giro a secco: sette bracci sui server finti, in stream verso Infomaniak, e le chiavi non finiscono da nessuna parte', async () => {
  const { BRACCI } = await strumento('giudice.mjs');
  const b = await banco();
  try {
    const { codice, uscita } = await lancia(b);
    assert.equal(codice, 0, uscita);
    assert.match(uscita, /Stima: CHF/); assert.match(uscita, /Tetto: CHF 24\.00/);
    for (const braccio of BRACCI) for (const n of [1, 2, 3]) {
      const giro = JSON.parse(fs.readFileSync(path.join(b.dir, 'giri', braccio.nome, 'svizzera-v1-g' + n + '.json'), 'utf8'));
      assert.equal(giro.giro, braccio.nome + '/svizzera-v1-g' + n);
      assert.equal(giro.report.checkStatus, 'completed', braccio.nome);
      assert.equal(giro.report.coverage.checkedIds.length, 2);
      assert.equal(giro.chiamate[0].modello, braccio.modello);
      if (braccio.provider === 'infomaniak') assert.equal(giro.chiamate[0].richiesta.stream, true);
      const salvato = JSON.stringify(giro);
      assert.ok(!salvato.includes(CHIAVE) && !salvato.includes(CHIAVE_G), 'le chiavi non sono nel giro salvato');
    }
    const post = b.richieste.filter(r => r.metodo === 'POST'), info = post.filter(r => r.url.startsWith('/2/ai/')), google = post.filter(r => r.url.startsWith('/v1beta/'));
    assert.equal(info.length, 18); assert.equal(google.length, 3); assert.equal(post.length, 21);
    info.forEach(r => { assert.equal(r.url, '/2/ai/4242/openai/v1/chat/completions'); assert.equal(r.autorizzazione, 'Bearer ' + CHIAVE); assert.equal(JSON.parse(r.corpo).stream, true); });
    google.forEach(r => { assert.equal(r.url, '/v1beta/models/gemini-4-argon:generateContent'); assert.equal(r.google, CHIAVE_G); assert.equal(r.autorizzazione, undefined); });
    const temperature = info.map(r => JSON.parse(r.corpo)).map(c => c.temperature).sort();
    assert.deepEqual(temperature, [...Array(9).fill(0.1), ...Array(9).fill(0.3)], 'nove giri a 0,1 e nove a 0,3');
    assert.ok(!uscita.includes(CHIAVE) && !uscita.includes(CHIAVE_G), 'le chiavi non compaiono nel terminale');
  } finally { b.chiudi(); }
});

test('sopra il tetto di 24 CHF lo strumento non parte e non chiama nessun modello', async () => {
  const b = await banco('9000.00');
  try {
    const { codice, uscita } = await lancia(b);
    assert.equal(codice, 1, uscita);
    assert.match(uscita, /supera il tetto di 24 CHF/);
    assert.equal(b.richieste.filter(r => r.metodo === 'POST').length, 0);
  } finally { b.chiudi(); }
});

test('conteggio storico: recuperi riconosciuti prima dei controlli, senza riscrivere le chiamate', async () => {
  const { tipoChiamata } = await strumento('conta.mjs');
  const recupero = { tipo: 'controllo', richiesta: { contents: [{ parts: [{ text: 'RECUPERO DI PROPOSTE\nITEM DA CONTROLLARE' }] }] } };
  assert.equal(tipoChiamata(recupero), 'recupero');
  assert.equal(recupero.tipo, 'controllo', 'l’archivio resta immutato');
  assert.equal(tipoChiamata({ tipo: 'controllo', richiesta: 'ITEM DA CONTROLLARE' }), 'controllo');
});

test('revisione: Non so sulle trappole conserva il falso allarme e l’incertezza umana', async () => {
  const { stendi } = await strumento('conta.mjs');
  const note = [{ verdetto: 'n', gruppo: 't', seme: 'T', testo: 'h:t' }];
  const carte = [{ id: 'c', tipo: 'decide', braccio: 'a', seme: { famiglia: 'T' }, note: ['n'], chat: { verdetto: false, perche: 'altra frase' } }];
  const r = stendi(note, { t: { parla: false } }, carte, { c: { esito: 'non-so' } });
  assert.equal(r.verdetti.n.parla, true, 'il dubbio non migliora il risultato sulle trappole');
  assert.equal(r.verdetti.n.risposta, 'non-so');
  assert.equal(r.verdetti.n.dubbio, true);
  assert.equal(r.disaccordi.length, 1);
  carte[0].seme.famiglia = 'B1';
  assert.equal(stendi(note, { t: { parla: true } }, carte, { c: { esito: 'non-so' } }).verdetti.n.parla, false, 'sugli errori il dubbio toglie la presa');
});

test('revisione: definitivo bloccato con carte assenti, incomplete, obsolete o disaccordi ripetuti', async () => {
  const { verificaRevisione, verificaDisaccordi, firmaValore } = await strumento('conta.mjs');
  const carte = [{ id: 'c' }], d = { carte, firmaRevisione: 'f', improntaCarte: firmaValore(carte) };
  const r = { improntaCarte: d.improntaCarte, risposte: { c: { esito: 'si' } } };
  assert.throws(() => verificaRevisione(null, r, 'f'), /Mancano le carte/);
  assert.throws(() => verificaRevisione(d, r, 'nuova'), /non aggiornate/);
  assert.throws(() => verificaRevisione(d, { ...r, improntaCarte: 'vecchie' }, 'f'), /non appartengono/);
  assert.throws(() => verificaRevisione(d, { ...r, risposte: {} }, 'f'), /senza la risposta/);
  assert.throws(() => verificaRevisione({ ...d, carte: [{ id: 'sostituita' }] }, r, 'f'), /non aggiornate/);
  assert.doesNotThrow(() => verificaRevisione(d, r, 'f'));
  assert.doesNotThrow(() => verificaDisaccordi([{ braccio: 'a' }, { braccio: 'b' }]));
  assert.throws(() => verificaDisaccordi([{ braccio: 'a' }, { braccio: 'a' }]), /Riadjudicazione/);
});

test('conteggio: i giri mancanti o duplicati non riducono il denominatore', async () => {
  const { verificaGiri } = await strumento('conta.mjs');
  const bracci = [{ nome: 'a' }], versioni = { v: { progetto: 'volpe', versione: 1 }, s: { progetto: 'svizzera', versione: 1 } };
  const giri = Object.values(versioni).flatMap(v => (v.progetto === 'svizzera' ? [0, 6] : [0]).flatMap(lotti => [1, 2, 3].map(n => ({ ...v, braccio: bracci[0], n, lotti }))));
  assert.doesNotThrow(() => verificaGiri(giri, versioni, bracci));
  assert.throws(() => verificaGiri(giri.slice(1), versioni, bracci), /giri mancanti/);
  assert.throws(() => verificaGiri([...giri, giri[0]], versioni, bracci), /duplicato/);
});


test('conteggio: una lunga sequenza interna di spazi non blocca la rimozione delle fence', { timeout: 2000 }, async () => {
  const { lotto } = await strumento('conta.mjs');
  const testo = JSON.stringify({ checkedIds: ['q1'], nota: ' '.repeat(200000) + 'fine' });
  const c = { ids: ['q1'], risposta: { choices: [{ message: { content: testo } }] } };
  assert.equal(lotto(c).vuoto, false);
  c.risposta.choices[0].message.content = '```json\n' + testo + '\n```';
  assert.equal(lotto(c).vuoto, false);
});


test('carte: la stessa questione conserva tutte le varianti e non unisce verdetti diversi', async () => {
  const { raggruppaQuestioni } = await strumento('conta.mjs');
  const v = { questione: 'refuso', fondata: true, perche: 'Il verbo è scritto male.' };
  const a = [{ id: 'g#h:a', v, note: ['n1'] }, { id: 'g#h:b', v, note: ['n2'] }, { id: 'h#h:c', v, note: ['n3'] }];
  assert.deepEqual(raggruppaQuestioni(a).map(u => [u.id, u.note]), [['g#q:refuso', ['n1', 'n2']], ['h#q:refuso', ['n3']]]);
  assert.throws(() => raggruppaQuestioni([a[0], { ...a[1], v: { ...v, fondata: false } }]), /verdetti diversi/);
  assert.throws(() => raggruppaQuestioni([a[0], { ...a[1], v: { ...v, perche: 'Altro difetto.' } }]), /verdetti diversi/);
});
