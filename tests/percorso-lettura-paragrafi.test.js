'use strict';
// 0137, lotto B1: i paragrafi di un PDF ricostruiti dalle righe (posizione e corpo) che pdf.js dà già.
// Righe finte, niente PDF veri: il repo è pubblico. Le soglie le ha fissate il banco su 14 PDF veri (vedi il packet).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/js/mappai-percorso-lettura-core.js');

// Una pagina larga 500 punti (da 50 a 550), corpo 10, passo 14: y scende riga dopo riga.
const riga = (text, { x0 = 50, x1 = 550, y, h = 10 } = {}) => ({ text, x0, x1, y, h });
function pagina(n, testi, { passo = 14, inizio = 800 } = {}) {
  let y = inizio;
  return { n, righe: testi.map(t => {
    const r = typeof t === 'string' ? riga(t, { y }) : riga(t.text, { ...t, y: t.y ?? y });
    y = r.y - (t.dopo ?? passo); return r;
  }) };
}
const tipi = blocchi => blocchi.map(b => b.type);
const inizi = blocchi => blocchi.map(b => b.text.split(' ').slice(0, 2).join(' '));

test('B1: i pezzi con la stessa linea di base fanno una riga; il testo lo compone la funzione data', () => {
  const pezzo = (str, x, y, w, extra) => ({ str, transform: [10, 0, 0, 10, x, y], width: w, height: 10, hasEOL: false, ...extra });
  const items = [pezzo('Un pesca', 50, 800, 40), pezzo('tore trovò', 90, 800, 50, { hasEOL: true }), pezzo('', 0, 0, 0, { hasEOL: true }),
    pezzo('il modo.', 50, 786, 40), { type: 'beginMarkedContent' }];
  const righe = C.righeDaPezzi(items, pezzi => pezzi.map(p => p.str).join('|'));
  assert.equal(righe.length, 2);
  assert.deepEqual(righe.map(r => r.text), ['Un pesca|tore trovò|', 'il modo.']);
  assert.deepEqual([righe[0].x0, righe[0].x1, righe[0].y, righe[0].h], [50, 140, 800, 10]);
});

test('B1: il titolo in maiuscolo sta da solo; la riga corta che chiude la frase chiude il paragrafo', () => {
  const b = C.paragrafiDaRighe([pagina(1, [
    { text: "IL PESCATORE, LA VOLPE E L'ORSO", x1: 260 },
    'Un pescatore trovò il modo di prendere una buona cesta di pesce. Fece',
    { text: 'una buca nel ghiaccio.', x1: 200 },
    'Ma la volpe, che aveva osservato tutto, ne pensò una delle sue e rubò',
    { text: 'un bel mucchietto di pesci.', x1: 230 }])]);
  assert.deepEqual(tipi(b), ['heading', 'paragraph', 'paragraph']);
  assert.deepEqual(inizi(b), ['IL PESCATORE,', 'Un pescatore', 'Ma la']);
  assert.equal(b[1].text, 'Un pescatore trovò il modo di prendere una buona cesta di pesce. Fece una buca nel ghiaccio.');
});

test('B1: una riga piena che finisce col punto NON chiude il paragrafo (limite dichiarato: lo si divide a mano)', () => {
  const b = C.paragrafiDaRighe([pagina(1, [
    'Con la coda? ripeté l’orso tentennando la testa come era sua abitudine.',
    'L’orso stentava a credere ciò che la volpe diceva, ma si arrese quando',
    { text: 'la volpe gli insegnò il modo.', x1: 260 }])]);
  assert.equal(b.length, 1);
});

test('B1: una battuta col trattino dopo una frase chiusa è un blocco Dialogo; un trattino a capo dentro la frase no', () => {
  const b = C.paragrafiDaRighe([pagina(1, [
    { text: 'La sua pelliccia era tutta bianca.', x1: 300 },
    '– Buon appetito, comare! – disse l’orso con l’acquolina in bocca, e poi',
    '– così, senza fretta – continuò a guardare i pesci rubati dalla volpe',
    { text: 'che non voleva dividere la preda.', x1: 300 },
    { text: '– Pescati? E con che?', x1: 200 }])]);
  assert.deepEqual(tipi(b), ['paragraph', 'dialogue', 'dialogue']);
  assert.match(b[1].text, /continuò a guardare/);
});

test('B1: uno spazio verticale più grande o un rientro della prima riga aprono un paragrafo', () => {
  const salto = C.paragrafiDaRighe([pagina(1, [
    'Prima riga del primo paragrafo, che arriva fino al margine destro e',
    { text: 'continua qui senza chiudere la frase, sempre fino al margine destro', dopo: 30 },
    'Secondo paragrafo dopo uno spazio bianco più grande del passo normale',
    'e ancora una riga.'])]);
  assert.deepEqual(inizi(salto), ['Prima riga', 'Secondo paragrafo']);
  const rientro = C.paragrafiDaRighe([pagina(1, [
    { text: 'Primo paragrafo con il rientro della prima riga come nei libri', x0: 70 },
    'e una seconda riga piena che arriva al margine destro della pagina',
    { text: 'Secondo paragrafo, anche lui col rientro della prima riga e', x0: 70 },
    'una seconda riga piena che arriva al margine destro della pagina'])]);
  assert.deepEqual(inizi(rientro), ['Primo paragrafo', 'Secondo paragrafo,']);
});

test('B1: una voce di elenco è un blocco a sé, di tipo Voce di elenco', () => {
  const b = C.paragrafiDaRighe([pagina(1, [
    { text: 'Le tecniche di separazione sono:', x1: 320 },
    { text: '• la filtrazione;', x1: 200 }, { text: '• la decantazione;', x1: 200 }, { text: '1. l’evaporazione.', x1: 200 }])]);
  assert.deepEqual(tipi(b), ['paragraph', 'list-item', 'list-item', 'list-item']);
});

test('B1: un paragrafo passa di pagina se l’ultima riga è piena e non chiude la frase; se chiude, sulla pagina dopo ne comincia un altro', () => {
  const continua = C.paragrafiDaRighe([
    pagina(1, ['Il pescatore fece una buca nel ghiaccio e vi introdusse la sottile', 'fune di pelle di foca dai molti ami e i pesci che sotto lo strato del']),
    pagina(2, [{ text: 'ghiaccio non vedevano esche abboccarono.', x1: 330 }, 'Ma la volpe aveva visto tutto e da una settimana era rimasta a denti'])]);
  assert.equal(continua.length, 2);
  assert.match(continua[0].text, /strato del ghiaccio non vedevano/);
  const chiude = C.paragrafiDaRighe([
    pagina(1, ['Il pescatore fece una buca nel ghiaccio e vi introdusse la sottile', 'fune di pelle di foca dai molti ami: la cesta in breve fu piena.']),
    pagina(2, ['Ma la volpe aveva visto tutto e da una settimana era rimasta a denti', { text: 'asciutti.', x1: 120 }])]);
  assert.deepEqual(inizi(chiude), ['Il pescatore', 'Ma la']);
});

test('B1: senza posizioni utili (al più una riga per pagina, o nessuna) la regola si fa da parte', () => {
  assert.equal(C.paragrafiDaRighe([]), null);
  assert.equal(C.paragrafiDaRighe([pagina(1, []), pagina(2, [])]), null);
  assert.equal(C.paragrafiDaRighe([pagina(1, ['Tutta la pagina in una riga sola.']), pagina(2, ['Anche questa.'])]), null);
});

const ids = () => { let n = 0; return () => 'b' + (++n); };
const pdf = (extra) => ({ kind: 'pdf', text: 'TITOLO Primo paragrafo. Secondo paragrafo.', name: 'testo.pdf', title: 'Prova',
  language: 'it', projectId: 'proj-1', percorsoId: 'percorso-1', sourceId: 'fonte-1', pages: [{ n: 1, text: 'TITOLO Primo paragrafo. Secondo paragrafo.' }], ...extra });

test('B1: importSource usa i blocchi di un PDF quando hanno le stesse parole del testo estratto', () => {
  const blocks = [{ type: 'heading', text: 'TITOLO' }, { type: 'paragraph', text: 'Primo paragrafo.' }, { type: 'paragraph', text: 'Secondo paragrafo.' }];
  const d = C.importSource(pdf({ blocks }), ids());
  assert.deepEqual(d.source.paragraphs.map(p => [p.id, p.type, p.text]), [['b1', 'heading', 'TITOLO'], ['b2', 'paragraph', 'Primo paragrafo.'], ['b3', 'paragraph', 'Secondo paragrafo.']]);
  assert.equal(d.source.provenance.originalText, pdf().text, 'La provenienza resta il testo estratto di oggi.');
  assert.deepEqual(d.sequence.map(s => s.paragraphId), ['b1', 'b2', 'b3']);
});

test('B1: blocchi con parole diverse, o un testo incollato, danno la divisione di oggi', () => {
  const diversi = C.importSource(pdf({ blocks: [{ type: 'paragraph', text: 'TITOLO Primo paragrafo.' }] }), ids());
  assert.equal(diversi.source.paragraphs.length, 1, 'Manca una parola: si torna al blocco unico di oggi.');
  const incollato = C.importSource(pdf({ kind: 'text', pages: [], text: 'Uno.\n\nDue.', blocks: [{ type: 'heading', text: 'Uno.' }, { type: 'paragraph', text: 'Due.' }] }), ids());
  assert.deepEqual(incollato.source.paragraphs.map(p => [p.type, p.text]), [['paragraph', 'Uno.'], ['paragraph', 'Due.']], 'Il testo incollato si divide sulle righe vuote, come oggi.');
  assert.throws(() => C.importSource(pdf({ blocks: [{ type: 'tabella', text: 'TITOLO Primo paragrafo. Secondo paragrafo.' }] }), ids()), /invalid_reading_path|import\.blocks/);
});

// Dalla revisione indipendente del 1/11: tre casi che la prima regola sbagliava.
test('B1 (revisione): un numero di pagina o un titolo corto in fondo alla pagina non si incollano al paragrafo della pagina dopo', () => {
  const numero = C.paragrafiDaRighe([
    pagina(1, ['Ma la volpe aveva visto tutto e da una settimana era rimasta a denti', { text: 'asciutti: rubò un bel mucchietto di pesci.', x1: 360, dopo: 60 },
      { text: '1', x0: 295, x1: 305 }]),
    pagina(2, ['Il giorno dopo la volpe incontrò l’orso sulla pista della slitta e', 'gli raccontò tutto.'])]);
  assert.deepEqual(inizi(numero), ['Ma la', '1', 'Il giorno']);
  const titolo = C.paragrafiDaRighe([
    pagina(1, ['Il pescatore fece una buca nel ghiaccio e la cesta in breve fu piena.', { text: 'LA VOLPE', x1: 120, y: 700 }]),
    pagina(2, ['Ma la volpe, che aveva osservato tutto, ne pensò una delle sue e rubò', 'un bel mucchietto di pesci.'])]);
  assert.deepEqual(tipi(titolo), ['paragraph', 'heading', 'paragraph']);
});

test('B1 (revisione): un titolo corto in maiuscolo dopo una riga piena sta da solo', () => {
  const b = C.paragrafiDaRighe([pagina(1, [
    'Un pescatore trovò ugualmente il modo di prendere una buona cesta e la mise',
    'sulla slitta per tornare a casa, tutto contento della pesca di quel giorno.',
    { text: 'LA VOLPE', x1: 120 },
    'Ma la volpe, che aveva osservato tutto e da una settimana non mangiava, ne',
    'pensò una delle sue e rubò un bel mucchietto di pesci senza farsi vedere'])]);
  assert.deepEqual(tipi(b), ['paragraph', 'heading', 'paragraph']);
  assert.equal(b[1].text, 'LA VOLPE');
});

test('B1 (revisione): «a. C.» e «d. C.» a inizio riga non sono voci di elenco e non spezzano la frase', () => {
  const b = C.paragrafiDaRighe([pagina(1, [
    'Giulio Cesare attraversò il Rubicone con le sue legioni nell’anno 49',
    'a. C. dando inizio alla guerra civile; fu poi ucciso alle Idi di marzo del 44',
    { text: 'a. C. dai congiurati.', x1: 230 },
    { text: 'a) prima voce;', x1: 200 }, { text: 'b) seconda voce.', x1: 200 }])]);
  assert.deepEqual(tipi(b), ['paragraph', 'list-item', 'list-item']);
  assert.match(b[0].text, /49 a\. C\. dando inizio.*44 a\. C\. dai congiurati\.$/);
});

// Gate di Giacomo del 1/11: il tipo RIFERIMENTO (`reference`) per autore, raccolta, editore, fonte.
test('B (gate): una riga breve di fonte («(adattato da: …)», «Fonte: …», «tratto da …») è un RIFERIMENTO; «Da quel giorno…» resta un paragrafo', () => {
  assert.ok(C.BLOCK_TYPES.includes('reference'));
  const b = C.paragrafiDaRighe([pagina(1, [
    'Da quel giorno l’orso polare conservò la sua bella e calda pelliccia bianca,',
    { text: 'ma rimase senza coda.', x1: 230 },
    { text: '(adattato da: G. Valle e A. Manzi, I popoli raccontano, La Scuola Ed.)', x1: 520 },
    { text: 'Fonte: https://m3.ti.ch/DFE/DR/USTAT/allegati/turismo.pdf', x1: 420 },
    { text: 'Testo liberamente tratto da G. Rodari, Favole al telefono.', x1: 420 }])]);
  assert.deepEqual(tipi(b), ['paragraph', 'reference', 'reference', 'reference']);
  const lungo = C.paragrafiDaRighe([pagina(1, [{ text: 'Fonte: ' + 'parole '.repeat(40) + 'fine.', x1: 520 }, { text: 'Altro.', x1: 120 }])]);
  assert.equal(lungo[0].type, 'paragraph', 'Un blocco lungo non è un riferimento, anche se comincia con «Fonte:».');
  const d = C.importSource({ kind: 'pdf', text: 'Testo. (adattato da: Autore.)', pages: [{ n: 1, text: 'Testo. (adattato da: Autore.)' }],
    blocks: [{ type: 'paragraph', text: 'Testo.' }, { type: 'reference', text: '(adattato da: Autore.)' }], name: 'a.pdf', title: 'a', language: 'it',
    projectId: 'p', percorsoId: 'q', sourceId: 'f' }, ids());
  assert.deepEqual(d.source.paragraphs.map(p => p.type), ['paragraph', 'reference']);
});
