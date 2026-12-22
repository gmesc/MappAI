// Packet 0151 · ADR 0033: il core della proposta (parole, lettura, montaggio, busta, stato).
// Ogni prova conta che cosa ha visto e lo confronta con l'atteso: zero visti non vale mai passato.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../public/js/mappai-grammatica-proposta-core.js');
const core = require('../public/js/mappai-grammatica-core.js');
const RADICE = path.join(__dirname, '..');
const D = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/grammatica/otto-frasi.json'), 'utf8'));
const FC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/grammatica/fuori-campione.json'), 'utf8'));
const copia = x => JSON.parse(JSON.stringify(x));
const congela = x => { if (x && typeof x === 'object') { Object.values(x).forEach(congela); Object.freeze(x); } return x; };

// Attesi scritti a mano (come nel lotto 1): servono ad accorgersi se la fixture cambia.
const A_MANO = { frasi: 8, parole: 43, segni: 8 };

// La risposta che darebbe un modello che ripete l'analisi approvata: i quattro pezzi nella forma del dossier.
function rispostaGiusta(f) {
  const c = D.costruzioni.find(c => c.id === f.valenziale.costruzioneId);
  const { costruzioneId, ...valenziale } = copia(f.valenziale);
  return { perimetro: { esito: 'dentro', motivo: null, nota: '' }, grammaticale: copia(f.grammaticale), logica: copia(f.logica),
    costruzione: { lemma: c.lemma, significato: c.significato, posti: copia(c.posti) }, valenziale, dubbi: [] };
}
const frase = f => ({ id: f.id, testo: f.testo });
const generazione = { fornitore: 'prova', modello: 'prova' };
const busta = (f, r, extra = {}) => P.componi({ frase: frase(f), generazione, risposta: { presente: true, fineRegolare: true, motivoFine: 'STOP',
  testo: typeof r === 'string' ? r : JSON.stringify(r), ...extra }, improntaCore: 'x' });

test('K02 · la divisione in parole ridà i segmenti approvati delle otto frasi', () => {
  let uguali = 0, parole = 0, segni = 0;
  for (const f of D.frasi) {
    const s = P.segmenta(f.id, f.testo);
    if (JSON.stringify(s) === JSON.stringify(f.segmenti)) uguali++;
    parole += s.filter(x => x.tipo === 'parola').length; segni += s.filter(x => x.tipo === 'punteggiatura').length;
  }
  assert.equal(D.frasi.length, A_MANO.frasi);
  assert.deepEqual({ uguali, parole, segni }, { uguali: A_MANO.frasi, parole: A_MANO.parole, segni: A_MANO.segni });
});

test('K02 · le due frasi fuori campione: parole e punti come in fuori-campione.json', () => {
  assert.equal(FC.frasi.length, 2);
  let viste = 0;
  for (const f of FC.frasi) {
    const s = P.segmenta(f.id, f.testo);
    assert.equal(s.filter(x => x.tipo === 'parola').length, f.parole, f.id);
    assert.equal(s.filter(x => x.tipo === 'punteggiatura').length, f.punteggiatura, f.id);
    assert.equal(s.map(x => x.testo).join(' '), f.testo.replace('.', ' .'), f.id);
    viste++;
  }
  assert.equal(viste, 2);
});

test('montaggio · le otto risposte giuste diventano otto dossier validi, senza riscrittura', () => {
  let validi = 0, intatti = 0;
  for (const f of D.frasi) {
    const r = congela(rispostaGiusta(f));
    const b = busta(f, r);
    assert.equal(b.lettura.classe, 'letta', f.id);
    if (b.struttura && b.struttura.ok) validi++;
    else assert.fail(f.id + ' ' + JSON.stringify(b.struttura));
    const pezzi = P.pezzi(b.dossier);
    if (JSON.stringify(pezzi) === JSON.stringify({ grammaticale: r.grammaticale, logica: r.logica, costruzione: r.costruzione, valenziale: r.valenziale })) intatti++;
  }
  assert.deepEqual({ validi, intatti }, { validi: 8, intatti: 8 });
});

test('montaggio · aggiunge solo ID, revisione, titolo, testo, contesto vuoto, origine, segmenti, liste vuote e la costruzione', () => {
  const f = D.frasi[0], d = P.monta(frase(f), rispostaGiusta(f));
  assert.deepEqual(Object.keys(d), ['schema', 'id', 'revisione', 'lingua', 'profilo', 'riferimenti', 'costruzioni', 'frasi', 'confronti']);
  assert.deepEqual([d.schema, d.profilo, d.lingua, d.revisione], ['mappai-grammatica@1', 'campione-otto-frasi@1', 'it', 1]);
  assert.deepEqual([d.riferimenti, d.confronti], [[], []]);
  const x = d.frasi[0];
  assert.deepEqual([x.id, x.revisione, x.testo, x.contesto, x.note, x.riferimentiRegola], ['F01', 1, f.testo, '', [], []]);
  assert.deepEqual(x.origine, { tipo: 'esempio_costruito', riferimentoCampione: 'F01' });
  assert.deepEqual(x.segmenti, f.segmenti);
  assert.equal(d.costruzioni.length, 1);
  assert.equal(x.valenziale.costruzioneId, d.costruzioni[0].id);
  assert.deepEqual(d.costruzioni[0].riferimentiRegola, []);
  assert.ok(!/approvat/i.test(x.titolo));
});

test('montaggio · un tratto sbagliato resta sbagliato e lo dice il validatore', () => {
  const f = D.frasi[1], r = rispostaGiusta(f);
  r.grammaticale[1].tratti.persona = 3;           // F02 «consegno» alla terza persona: valido nella struttura
  r.grammaticale[0].tratti.invariabile = false;  // valore non ammesso: lo rifiuta il core
  const b = busta(f, r);
  assert.equal(b.dossier.frasi[0].grammaticale[1].tratti.persona, 3);
  assert.equal(b.dossier.frasi[0].grammaticale[0].tratti.invariabile, false);
  assert.equal(b.struttura.ok, false);
  assert.ok(b.struttura.errori.some(e => e.codice === 'tratto_non_ammesso'));
});

test('montaggio · una frase fuori campione si monta lo stesso e il core la rifiuta (origine fuori dalle otto sigle)', () => {
  const f0 = D.frasi[2], r = rispostaGiusta(f0);
  const r2 = JSON.parse(JSON.stringify(r).replace(/F03-/g, 'X01-'));
  const d = P.monta({ id: 'X01', testo: f0.testo }, r2);
  assert.equal(d.frasi[0].origine.riferimentoCampione, 'X01');
  const v = core.valida(d);
  assert.equal(v.ok, false);
  assert.ok(v.errori.some(e => e.percorso.endsWith('origine.riferimentoCampione')));
});

test('K06 · lettura: ogni risposta finisce nella sua classe', () => {
  const f = D.frasi[2], buono = JSON.stringify(rispostaGiusta(f));
  const casi = [
    ['assente', { presente: false, testo: null, fineRegolare: false, motivoFine: null }],
    ['tagliata', { testo: buono, fineRegolare: false, motivoFine: 'MAX_TOKENS' }],
    ['tagliata', { testo: '', fineRegolare: false, motivoFine: 'MAX_TOKENS' }],
    ['non_leggibile', { testo: '' }],
    ['non_leggibile', { testo: 'Mi dispiace, non posso analizzare questa frase.' }],
    ['non_leggibile', { testo: buono.slice(0, -1) }],
    ['fuori_forma', { testo: JSON.stringify({ ...rispostaGiusta(f), commento: 'in più' }) }],
    ['fuori_forma', { testo: JSON.stringify((({ dubbi, ...r }) => r)(rispostaGiusta(f))) }],
    ['fuori_forma', { testo: JSON.stringify({ ...rispostaGiusta(f), perimetro: { esito: 'fuori', motivo: 'passiva', nota: '' } }) }],
    ['fuori_forma', { testo: JSON.stringify({ ...rispostaGiusta(f), costruzione: { ...rispostaGiusta(f).costruzione, id: 'c1' } }) }],
    ['fuori_forma', { testo: JSON.stringify({ ...rispostaGiusta(f), dubbi: [{ livello: 'logica', parole: ['F03-p03'], motivo: 'm', alternative: ['una sola'] }] }) }],
    // Consegna 3 (M3, Giacomo 15/11: «Sì, nella consegna 3»): fino alla consegna 2 qui c'era questa risposta come
    // «letta». Il recinto e il testo attorno li toglieva il lettore: era una riparazione, ora è «non leggibile».
    ['non_leggibile', { testo: 'Ecco l’analisi:\n```json\n' + buono + '\n```' }],
    ['letta', { testo: buono }],
    ['letta', { testo: '\n  ' + buono + '\n' }]
  ];
  const visti = {};
  for (const [classe, risposta] of casi) {
    const b = P.componi({ frase: frase(f), generazione, risposta: { presente: true, fineRegolare: true, motivoFine: 'STOP', ...risposta }, improntaCore: 'x' });
    assert.equal(b.lettura.classe, classe, JSON.stringify(risposta).slice(0, 120));
    assert.ok(P.CLASSI.includes(b.lettura.classe));
    if (classe !== 'letta') { assert.equal(b.dossier, null); assert.ok(b.lettura.motivi.length > 0, classe); }
    visti[classe] = (visti[classe] || 0) + 1;
  }
  assert.deepEqual(visti, { assente: 1, tagliata: 2, non_leggibile: 4, fuori_forma: 5, letta: 2 });
  assert.deepEqual(P.CLASSI, ['letta', 'non_leggibile', 'tagliata', 'fuori_forma', 'assente']);
});

test('K06 · una risposta che si legge solo completandola è «non leggibile» e lo dice', () => {
  const f = D.frasi[2], b = busta(f, JSON.stringify(rispostaGiusta(f)).slice(0, -2));
  assert.equal(b.lettura.classe, 'non_leggibile');
  assert.ok(b.lettura.motivi.some(m => /complet/.test(m)));
});

/* M3, consegna 3. Giacomo, chat «ADMIN fable», 15/11/2026 alle 22:32, alla domanda «Permetti la lettura rigida come
   solo controllo, che può rifiutare ma mai dare il valore?»: «Sì, solo come controllo». I casi A–G sono quelli della
   tabella del supervisore (seguito 2, «Aggiornamento delle 22:29»). */
const AGGIUSTATA = /Si legge solo aggiustandola/, CAMBIATA = /Il lettore la cambia leggendola/, COMPLETATA = /complet/;
function casiM3(f) {
  const buono = JSON.stringify(rispostaGiusta(f));
  const conNota = JSON.stringify({ ...rispostaGiusta(f), perimetro: { esito: 'dentro', motivo: null, nota: 'una virgola ,} dentro il testo' } });
  return [
    ['A · com’è arrivata', buono, 'letta', null],
    ['B · dentro un recinto markdown', '```json\n' + buono + '\n```', 'non_leggibile', AGGIUSTATA],
    ['C · con del testo prima e dopo', 'Ecco l’analisi:\n' + buono + '\nSpero sia utile.', 'non_leggibile', AGGIUSTATA],
    ['D · con una virgola finale in una lista', buono.replace('],"logica"', ',],"logica"'), 'non_leggibile', AGGIUSTATA],
    ['E · con chiavi senza virgolette', buono.replace('{"perimetro":', '{perimetro:'), 'non_leggibile', AGGIUSTATA],
    ['F · JSON giusto, con «,}» dentro una stringa', conNota, 'non_leggibile', CAMBIATA],
    ['G · senza l’ultima graffa', buono.slice(0, -1), 'non_leggibile', COMPLETATA]
  ];
}

test('M3 · i sette testi della tabella sono quelli che dicono di essere', () => {
  const casi = casiM3(D.frasi[2]);
  assert.equal(casi.length, 7);
  assert.equal(new Set(casi.map(c => c[1])).size, 7);
  assert.doesNotThrow(() => JSON.parse(casi[0][1]), 'A è JSON giusto');
  assert.doesNotThrow(() => JSON.parse(casi[5][1]), 'F è JSON giusto');
  for (const i of [1, 2, 3, 4, 6]) assert.throws(() => JSON.parse(casi[i][1]), casi[i][0]);
  assert.deepEqual(P.CLASSI, ['letta', 'non_leggibile', 'tagliata', 'fuori_forma', 'assente'], 'nessuna classe nuova');
});

// Una prova per caso, perché il rosso di ognuno si veda da solo.
for (const [nome, , classe, motivo] of casiM3(D.frasi[2])) {
  test('M3 · caso ' + nome + ' → ' + classe, () => {
    const f = D.frasi[2], testo = casiM3(f).find(c => c[0] === nome)[1], b = busta(f, testo);
    assert.equal(b.lettura.classe, classe, nome);
    if (motivo) {
      assert.ok(b.lettura.motivi.some(m => motivo.test(m)), nome + ': ' + JSON.stringify(b.lettura.motivi));
      assert.equal(b.dossier, null, nome); assert.equal(b.perimetro, null, nome); assert.deepEqual(b.dubbi, [], nome);
    } else assert.ok(b.dossier && core.valida(b.dossier).ok, nome);
  });
}

test('M3 · il valore montato è quello del lettore; una risposta rifiutata dal controllo non arriva al montaggio', () => {
  const S = require('../public/js/mappai-json-salvage.js'), vero = S.salvage, dati = [];
  S.salvage = t => { const v = vero(t); dati.push({ testo: t, valore: v }); return v; };
  try {
    // Ogni risposta «letta» delle otto frasi: il lettore è chiamato una volta sola, sul testo arrivato, e il dossier
    // porta i suoi pezzi, il suo perimetro e i suoi dubbi.
    let lette = 0;
    for (const f of D.frasi) {
      dati.length = 0;
      const testo = JSON.stringify(rispostaGiusta(f)), b = busta(f, testo);
      assert.equal(b.lettura.classe, 'letta', f.id);
      assert.equal(dati.length, 1, f.id + ': il valore viene da una lettura sola di MappAIJsonSalvage');
      assert.equal(dati[0].testo, testo);
      const v = dati[0].valore;
      assert.deepEqual(P.pezzi(b.dossier), { grammaticale: v.grammaticale, logica: v.logica, costruzione: v.costruzione, valenziale: v.valenziale }, f.id);
      assert.deepEqual(b.perimetro, v.perimetro); assert.deepEqual(b.dubbi, v.dubbi);
      lette++;
    }
    assert.equal(lette, 8);
    // Le risposte che il controllo rifiuta: il lettore le ha lette (c'è un valore), ma niente arriva al montaggio.
    let rifiutate = 0;
    for (const [nome, testo, , motivo] of casiM3(D.frasi[2]).filter(c => c[3] === AGGIUSTATA || c[3] === CAMBIATA)) {
      dati.length = 0;
      const b = busta(D.frasi[2], testo);
      assert.ok(dati.length === 1 && dati[0].valore && typeof dati[0].valore === 'object', nome + ': il lettore dà un valore');
      assert.equal(b.lettura.classe, 'non_leggibile', nome);
      assert.ok(b.lettura.motivi.some(m => motivo.test(m)), nome);
      assert.equal(b.dossier, null, nome); assert.equal(b.struttura, null, nome); assert.equal(b.perimetro, null, nome);
      assert.equal(P.stato(b).nome, 'tentativo_fallito', nome);
      rifiutate++;
    }
    assert.equal(rifiutate, 5);
  } finally { S.salvage = vero; }
  // Nel sorgente: la lettura stretta compare una volta sola, nel controllo, che non restituisce il valore letto.
  const src = fs.readFileSync(path.join(RADICE, 'public/js/mappai-grammatica-proposta-core.js'), 'utf8');
  const usi = src.split('\n').filter(r => /JSON\.parse\(/.test(r));
  assert.equal(usi.length, 2, usi.join('\n'));
  assert.ok(usi.some(r => /const copia = /.test(r)), 'la copia dei dati già letti');
  const controllo = src.slice(src.indexOf('function controlloStretto('), src.indexOf('\n  }\n', src.indexOf('function controlloStretto(')));
  assert.ok(/JSON\.parse\(testo\)/.test(controllo), 'la lettura stretta è nel controllo');
  const resi = [...controllo.matchAll(/return ([^;]+);/g)].map(m => m[1].trim());
  assert.ok(resi.length > 0 && resi.every(r => /^'(?:regge|aggiustata|cambiata)'$/.test(r) || /^[^?]+\? 'regge' : 'cambiata'$/.test(r)), resi.join(' | '));
  assert.ok(/lettura\('letta', j\.valore, \[\]\)/.test(src), 'il valore di una risposta letta è quello del lettore');
});

test('perimetro · «fuori» non monta niente e conserva motivo e dubbi', () => {
  const f = FC.frasi[1];
  const r = { perimetro: { esito: 'fuori', motivo: 'passiva', nota: 'forma passiva' }, grammaticale: null, logica: null, costruzione: null, valenziale: null,
    dubbi: [{ livello: 'perimetro', parole: ['X02-p03', 'X02-p04'], motivo: 'passiva', alternative: ['fuori', 'dentro'] }] };
  const b = busta({ id: f.id, testo: f.testo }, r);
  assert.equal(b.lettura.classe, 'letta');
  assert.equal(b.dossier, null);
  assert.equal(b.struttura, null);
  assert.deepEqual(b.perimetro, r.perimetro);
  assert.deepEqual(b.dubbi, r.dubbi);
  assert.equal(P.stato(b).nome, 'fuori_perimetro');
});

test('busta · forma e decisioni sempre vuote', () => {
  const f = D.frasi[3], b = busta(f, rispostaGiusta(f));
  assert.deepEqual(Object.keys(b), ['schema', 'frase', 'generazione', 'lettura', 'perimetro', 'dossier', 'struttura', 'dubbi', 'decisioni']);
  assert.equal(b.schema, 'mappai-grammatica-busta@1');
  assert.deepEqual(b.decisioni, []);
  assert.deepEqual(b.frase, { id: 'F04', testo: f.testo });
  assert.equal(b.struttura.improntaCore, 'x');
  assert.ok(!/approvat/i.test(JSON.stringify(b)));
});

test('stato · si ricava rivalidando il dossier, non dalla ricevuta della busta', () => {
  const f = D.frasi[4], r = rispostaGiusta(f);
  const buona = busta(f, r);
  assert.deepEqual(P.stato(buona), { lettura: 'letta', struttura: 'valida', dubbiAperti: 0, nome: 'da_rivedere' });
  const conDubbi = busta(f, { ...r, dubbi: [{ livello: 'valenziale', parole: ['F05-p05', 'F05-p06'], motivo: 'm', alternative: ['a', 'b'] }] });
  assert.deepEqual(P.stato(conDubbi), { lettura: 'letta', struttura: 'valida', dubbiAperti: 1, nome: 'con_dubbi' });
  const rotta = copia(buona); rotta.dossier.frasi[0].valenziale.espansioni = [{ id: 'z', segmenti: ['F05-p01'] }];
  assert.equal(rotta.struttura.ok, true);                       // la ricevuta dice ancora «valido»…
  assert.equal(P.stato(rotta).struttura, 'non_valida');          // …ma lo stato si ricava di nuovo
  assert.equal(P.stato(rotta).nome, 'tentativo_fallito');
  const tagliata = busta(f, r, { fineRegolare: false, motivoFine: 'MAX_TOKENS' });
  assert.deepEqual(P.stato(tagliata), { lettura: 'tagliata', struttura: 'nessun_dossier', dubbiAperti: 0, nome: 'tentativo_fallito' });
});

test('core puro · niente rete, disco o DOM; non caricato dall’app', () => {
  const src = fs.readFileSync(path.join(RADICE, 'public/js/mappai-grammatica-proposta-core.js'), 'utf8');
  for (const vietato of [/require\(['"](?:node:)?(?:fs|http|https|net|child_process)['"]\)/, /\bfetch\(/, /\bdocument\./, /XMLHttpRequest/, /localStorage/])
    assert.ok(!vietato.test(src), String(vietato));
  const index = fs.readFileSync(path.join(RADICE, 'public/index.html'), 'utf8');
  assert.ok(!index.includes('mappai-grammatica-proposta-core'));
  assert.ok(!/approvat/i.test(src));
});

test('core · non cambia la risposta che riceve', () => {
  const f = D.frasi[6], r = congela(rispostaGiusta(f));
  assert.doesNotThrow(() => P.monta(frase(f), r));
  assert.doesNotThrow(() => busta(f, r));
});

/* ═══ Consegna 4b (seguito 3 del supervisore, gate di chiusura, M7 seconda parte) ═══════════════════════
   Prove sulle condizioni della forma, del montaggio, della lettura e delle parole che nessuna prova guardava.
   Sul codice di oggi sono verdi: il loro rosso lo danno i semi della semina 4b. */
test('forma · ogni condizione ha il suo caso: campi in più, motivo, livello, parole, «fuori» con un pezzo, campi del banco', () => {
  const f = D.frasi[2], g = rispostaGiusta(f), dubbio = { livello: 'logica', parole: ['F03-p01'], motivo: 'm', alternative: ['a', 'b'] };
  const fuori = { ...g, perimetro: { esito: 'fuori', motivo: 'passiva', nota: '' }, grammaticale: null, logica: null, costruzione: null, valenziale: null };
  const casi = [
    ['perimetro con un campo in più', { ...g, perimetro: { ...g.perimetro, extra: 1 } }, /perimetro: servono esattamente/],
    ['dubbio con un campo in più', { ...g, dubbi: [{ ...dubbio, extra: 1 }] }, /dubbi\[0\]: servono esattamente/],
    ['«dentro» con un motivo', { ...g, perimetro: { esito: 'dentro', motivo: 'passiva', nota: '' } }, /perimetro\.motivo: null quando la frase è dentro/],
    ['«fuori» con un motivo fuori elenco', { ...fuori, perimetro: { esito: 'fuori', motivo: 'boh', nota: '' } }, /perimetro\.motivo: uno di/],
    ['livello del dubbio fuori elenco', { ...g, dubbi: [{ ...dubbio, livello: 'costruzione' }] }, /dubbi\[0\]\.livello: uno di/],
    ['dubbio con le parole vuote', { ...g, dubbi: [{ ...dubbio, parole: [] }] }, /dubbi\[0\]\.parole: almeno un ID/],
    ['«fuori» con il valenziale non nullo', { ...fuori, valenziale: g.valenziale }, /valenziale deve essere null/],
    ['valenziale.costruzioneId dato dal modello', { ...g, valenziale: { ...g.valenziale, costruzioneId: 'c1' } }, /valenziale\.costruzioneId: lo aggiunge il banco/],
    ['costruzione.riferimentiRegola dato dal modello', { ...g, costruzione: { ...g.costruzione, riferimentiRegola: [] } }, /costruzione\.riferimentiRegola: lo aggiunge il banco/]
  ];
  assert.equal(busta(f, fuori).lettura.classe, 'letta', 'la base «fuori» è giusta');
  let visti = 0;
  for (const [nome, r, motivo] of casi) {
    const b = busta(f, r);
    assert.equal(b.lettura.classe, 'fuori_forma', nome);
    assert.ok(b.lettura.motivi.some(m => motivo.test(m)), nome + ': ' + JSON.stringify(b.lettura.motivi));
    assert.equal(b.dossier, null, nome);
    visti++;
  }
  assert.equal(visti, casi.length);
});

test('montaggio · le voci restano nell’ordine del modello e le espansioni mancanti non si completano', () => {
  const f = D.frasi[0], g = rispostaGiusta(f);
  const rovescia = { ...g, grammaticale: g.grammaticale.slice().reverse() };
  assert.deepEqual(P.monta(frase(f), rovescia).frasi[0].grammaticale.map(x => x.segmentoId), rovescia.grammaticale.map(x => x.segmentoId));
  const { espansioni, ...senza } = g.valenziale;
  const d = P.monta(frase(f), { ...g, valenziale: senza });
  assert.ok(espansioni.length > 0, 'F01 ha espansioni nella fixture');
  assert.ok(!Object.prototype.hasOwnProperty.call(d.frasi[0].valenziale, 'espansioni'), 'nessuna lista vuota aggiunta dal montaggio');
});

test('lettura · dopo una lettura completata console.warn e console.error tornano quelli di prima', () => {
  const warn = console.warn, error = console.error, f = D.frasi[2];
  const b = busta(f, JSON.stringify(rispostaGiusta(f)).slice(0, -2));
  assert.equal(b.lettura.classe, 'non_leggibile');
  assert.equal(console.warn, warn); assert.equal(console.error, error);
});

test('parole · un segno combinante resta dentro la parola', () => {
  const s = P.segmenta('T1', 'Il café è caldo.');
  assert.deepEqual(s.map(x => x.testo), ['Il', 'café', 'è', 'caldo', '.']);
  assert.deepEqual(s.map(x => x.tipo), ['parola', 'parola', 'parola', 'parola', 'punteggiatura']);
});
