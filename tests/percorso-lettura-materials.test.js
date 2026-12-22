'use strict';
// 0137, lotto A1: i nomi e le righe che ELABORA mostra per un percorso di lettura (core puro, niente DOM).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../public/js/mappai-percorso-lettura-materials');

const PREFISSI = ['PROVA 0070 - Volpe - due attività', "La Volpe e l'Orso"];

test('nome breve: toglie il titolo del progetto davanti, una volta sola, e lascia il resto com\'è', () => {
  assert.equal(M.nomeBreve('PROVA 0070 - Volpe - due attività — Domande aperte 2', PREFISSI), 'Domande aperte 2');
  assert.equal(M.nomeBreve("La Volpe e l'Orso — Domande aperte 3", PREFISSI), 'Domande aperte 3');
  assert.equal(M.nomeBreve('PROVA 0070 - Volpe - due attività — Domande aperte — Guida docente', PREFISSI), 'Domande aperte — Guida docente');
  assert.equal(M.nomeBreve('Inferenze — Esercizi di recupero', PREFISSI), 'Inferenze — Esercizi di recupero');
  assert.equal(M.nomeBreve('PROVA 0070 - Volpe - due attività', PREFISSI), 'PROVA 0070 - Volpe - due attività');
  assert.equal(M.nomeBreve('volpe.pdf — Scelta multipla', ['volpe.pdf']), 'Scelta multipla');
  assert.equal(M.nomeBreve('', PREFISSI), '');
});

test('guida gemella: stessa formula, stesse attività in qualunque ordine, mai una copia', () => {
  const rows = [
    { key: 'source', audience: 'source', format: 'source', activityIds: [] },
    { key: 'student-a1', audience: 'student', format: 'open', activityIds: ['a1', 'a2'] },
    { key: 'teacher-a1', audience: 'teacher', format: 'open', activityIds: ['a2', 'a1'] },
    { key: 'student-m1', audience: 'student', format: 'mc', activityIds: ['m1'] },
    { key: 'teacher-m1', audience: 'teacher', format: 'mc', activityIds: ['m1'] },
    { key: 'copia-1', audience: 'teacher', format: 'open', activityIds: ['a1', 'a2'], copy: true }
  ];
  assert.equal(M.guidaGemella(rows, rows[1]).key, 'teacher-a1');
  assert.equal(M.guidaGemella(rows, rows[3]).key, 'teacher-m1');
  assert.equal(M.guidaGemella(rows, rows[2]), null);
  assert.equal(M.guidaGemella(rows, rows[0]), null);
  assert.equal(M.guidaGemella(rows, { key: 'copia-2', audience: 'student', format: 'open', activityIds: ['a1', 'a2'], copy: true }), null);
});

test('verifiche consegnate: dalla più recente, numerate per verifica, data GG/MM/AAAA, PDF mancante e lavoro interrotto riconosciuti', () => {
  const exports = [
    { verificaId: 'v-a', versioneId: 'x1', title: 'PROVA 0070 - Volpe - due attività', status: 'done', paths: { pdf: 'Materiale Studio/a1.pdf', guidePdf: 'Materiale Studio/g1.pdf' } },
    { verificaId: 'v-a', versioneId: 'x2', title: 'PROVA 0070 - Volpe - due attività', status: 'done', paths: { pdf: 'Materiale Studio/a2.pdf', guidePdf: 'Materiale Studio/g2.pdf' } },
    { verificaId: 'v-b', versioneId: 'x3', title: 'PROVA 0070 - Volpe - due attività — Scelta multipla', status: 'done', paths: { pdf: 'Materiale Studio/b1.pdf' } },
    { verificaId: 'v-c', versioneId: 'x4', title: 'Verifica fissa', status: 'pending', paths: { pdf: 'Materiale Studio/c1.pdf' } }
  ];
  const info = {
    x1: { createdAt: '2026-10-08T10:22:12.663Z', attivita: 2, pdf: false },
    x2: { createdAt: '2026-10-08T19:50:33.560Z', attivita: 2, pdf: true },
    x3: { createdAt: '2026-10-28T11:17:40.790Z', attivita: 1, pdf: true },
    x4: { createdAt: '2026-10-29T09:00:00.000Z', attivita: 3, pdf: false }
  };
  const righe = M.consegnate(exports, info, PREFISSI);
  assert.deepEqual(righe.map(r => r.versioneId), ['x4', 'x3', 'x2', 'x1']);
  assert.deepEqual(righe.map(r => r.nome), ['Verifica fissa — versione 1', 'Scelta multipla — versione 1', 'Verifica — versione 2', 'Verifica — versione 1']);
  assert.deepEqual(righe.map(r => r.data), ['29/10/2026', '28/10/2026', '08/10/2026', '08/10/2026']);
  assert.deepEqual(righe.map(r => r.attivita), [3, 1, 2, 2]);
  assert.deepEqual(righe.map(r => r.stato), ['da-completare', 'ok', 'ok', 'manca-pdf']);
  assert.deepEqual(righe.map(r => r.guida), [false, false, true, true]);
});

test('verifiche consegnate: senza informazioni dal disco la riga c\'è lo stesso, senza data e senza contare', () => {
  const [riga] = M.consegnate([{ verificaId: 'v', versioneId: 'x', title: 'Verifica fissa', status: 'done', paths: { pdf: 'Materiale Studio/x.pdf' } }], {}, []);
  assert.equal(riga.nome, 'Verifica fissa — versione 1'); assert.equal(riga.data, ''); assert.equal(riga.attivita, null);
  assert.equal(riga.stato, 'ok');
  assert.deepEqual(M.consegnate(undefined, {}, []), []);
});

test('0137 A2: pannello «Crea e apri PDF» — conti, numeri visti dal docente e motivo del bottone spento', () => {
  const ordine = ['a', 'b', 'c', 'd'], stati = { a: { current: true }, b: { current: false }, c: { current: true }, d: { current: false } };
  const pronto = M.pannelloPdf(ordine, ['c', 'a'], stati, true);
  assert.deepEqual(JSON.parse(JSON.stringify(pronto)), { scelte: 2, rilette: 2, totale: 4, scelti: ['a', 'c'], motivo: '', pronto: true, gate: true });
  const una = M.pannelloPdf(ordine, ['a', 'b'], stati, true);
  assert.equal(una.pronto, false); assert.equal(una.rilette, 1); assert.equal(una.motivo, 'La n. 2 è da rileggere.');
  assert.equal(M.pannelloPdf(ordine, ordine, stati, true).motivo, 'Le n. 2, 4 sono da rileggere.');
  assert.equal(M.pannelloPdf(['a', 'b', 'c', 'd', 'e'], ['a', 'b', 'c', 'd', 'e'], {}, true).motivo, '5 domande da rileggere.', 'Oltre tre numeri si contano.');
  assert.equal(M.pannelloPdf(ordine, [], stati, true).motivo, 'Scegli almeno una domanda.');
  assert.match(M.pannelloPdf(ordine, ['a'], stati, false).motivo, /Completa il controllo G2/);
  assert.equal(M.pannelloPdf(ordine, ['z'], stati, true).scelte, 0, 'Una scelta fuori dalla scheda non conta.');
});

test('0137 A2 (decisione 7): i − e + delle regolazioni partono dal gradino più vicino, restano nei limiti, 0 torna al valore di serie', () => {
  const serie = { size: 13, line: 1.7, gap: 15 / 26, spacing: 0 }, v = { ...serie };
  assert.equal(M.passoStampa(v, 'gap', 1, serie).gap, 0.6, 'Da 0,5769 em si sale a 0,6, non a 0,6269.');
  assert.equal(M.passoStampa(v, 'gap', -1, serie).gap, 0.55);
  assert.equal(M.passoStampa({ ...v, gap: 0.6 }, 'gap', 1, serie).gap, 0.65, 'Un valore già sul gradino sale di un passo intero.');
  assert.equal(M.passoStampa({ ...v, gap: 0.6 }, 'gap', -1, serie).gap, 0.55);
  assert.equal(M.passoStampa(v, 'size', 1, serie).size, 14); assert.equal(M.passoStampa(v, 'line', -1, serie).line, 1.65);
  assert.equal(M.passoStampa({ ...v, size: 40 }, 'size', 1, serie).size, 40); assert.equal(M.passoStampa(v, 'spacing', -1, serie).spacing, 0);
  assert.equal(M.passoStampa({ ...v, spacing: 0.2 }, 'spacing', 1, serie).spacing, 0.2);
  assert.equal(M.passoStampa({ ...v, gap: 1.2 }, 'gap', 0, serie).gap, 15 / 26, 'Il clic sul numero torna al valore di serie.');
  const prima = { ...v, mode: 'questions-only', includeGuide: false };
  assert.deepEqual(M.passoStampa(prima, 'line', 1, serie), { ...prima, line: 1.75 }, 'Le altre impostazioni non cambiano.');
  assert.throws(() => M.passoStampa(v, 'marginTop', 1, serie), /campo di stampa sconosciuto/);
});
