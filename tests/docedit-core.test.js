const { test } = require('node:test');
const assert = require('node:assert');
const D = require('../public/js/mappai-docedit-core.js');

// Set reale (archivio MappAI): forma q/correct/options/explanation.
const QUIZ_SET = {
    id: 'set_1784825797204_pp4nn',
    title: 'Funzioni Urbane — Scelta Multipla',
    mode: 'quiz',
    type: 'Scelta Multipla',
    angle: 'ripasso',
    items: [
        {
            q: 'Qual è una delle attività principali della funzione industriale urbana?',
            correct: 'Produce ricchezza e crea posti di lavoro.',
            explanation: 'Il testo dice che produce ricchezza.',
            options: ['Fa costruire solo case in centro.', 'Produce ricchezza e crea posti di lavoro.', 'Si occupa solo di vendere prodotti già pronti.']
        },
        { q: 'Dove si trovano spesso le industrie?', correct: 2, explanation: '', options: ['In centro.', 'In periferia.'] }
    ]
};

const FLASH_SET = {
    id: 'set_flash_1', title: 'Funzioni Urbane — Flashcard', mode: 'flashcard', type: 'Flashcard',
    items: [{ front: 'Funzione turistica?', back: 'Attività di viaggi e svago.' }]
};

// ── normalizzazione ─────────────────────────────────────────────────────────
test('docFromSet: forma q/correct → forma unica con correctIndex', () => {
    const doc = D.docFromSet(QUIZ_SET);
    assert.strictEqual(doc.kind, 'quiz');
    assert.strictEqual(doc.quizType, 'mc');
    assert.strictEqual(doc.items.length, 2);
    assert.strictEqual(doc.items[0].correctIndex, 1);
    assert.strictEqual(doc.items[0].answer, 'Produce ricchezza e crea posti di lavoro.');
    assert.strictEqual(doc.items[0].question, 'Qual è una delle attività principali della funzione industriale urbana?');
});

// Quiz per NODO/RAMO (mappai-flashcards-sr.js): opzioni come campi a1/a2/a3 e
// `correct` numerico 1-based. Il player in-app legge fc.a1/a2/a3 → il round-trip
// deve restituire ESATTAMENTE quella forma, o il quiz si rompe nell'app.
const NODE_SET = {
    id: 'set_node_1', title: 'Nodo: Funzione industriale', mode: 'quiz', type: 'Multiple Choice',
    nodeQuiz: true, material: 'testo del nodo',
    items: [
        { q: 'Che cosa produce?', a1: 'Ricchezza', a2: 'Solo case', a3: 'Nulla', correct: 1 },
        { q: 'Dove sta?', a1: 'In centro', a2: 'In periferia', a3: 'Ovunque', correct: 2 }
    ]
};

test('docFromSet: la forma a1/a2/a3 diventa opzioni vere, non una risposta numerica', () => {
    const doc = D.docFromSet(NODE_SET);
    assert.strictEqual(doc.shape, 'aN');
    assert.deepStrictEqual(doc.items[0].options, ['Ricchezza', 'Solo case', 'Nulla']);
    assert.strictEqual(doc.items[0].correctIndex, 0);
    assert.strictEqual(doc.items[0].answer, 'Ricchezza');
    assert.strictEqual(doc.items[1].correctIndex, 1);
    assert.strictEqual(doc.items[1].answer, 'In periferia');
});

test('applyToSet: i quiz per nodo tornano in a1/a2/a3 con correct 1-based', () => {
    const doc = D.docFromSet(NODE_SET);
    doc.items = D.setField(doc.items, 0, 'option:2', 'Disoccupazione');
    doc.items = D.setField(doc.items, 1, 'correctIndex', 2);
    const out = D.applyToSet(NODE_SET, doc);
    assert.strictEqual(out.items[0].a1, 'Ricchezza');
    assert.strictEqual(out.items[0].a3, 'Disoccupazione');
    assert.strictEqual(out.items[0].correct, 1, 'indice 1-based, non testo');
    assert.strictEqual(out.items[1].correct, 3);
    assert.ok(!('options' in out.items[0]), 'niente array options in un set a1/a2/a3');
    assert.strictEqual(out.nodeQuiz, true, 'i flag del set sopravvivono');
    assert.strictEqual(out.material, 'testo del nodo');
});

test('shapeOfItems: distingue i due formati, default options', () => {
    assert.strictEqual(D.shapeOfItems(NODE_SET.items), 'aN');
    assert.strictEqual(D.shapeOfItems(QUIZ_SET.items), 'options');
    assert.strictEqual(D.shapeOfItems([]), 'options');
});

test('normItem: legge anche `stem` (quiz del dungeon)', () => {
    const n = D.normItem({ stem: 'Che cosa?', a1: 'x', a2: 'y', correct: 2 });
    assert.strictEqual(n.question, 'Che cosa?');
    assert.deepStrictEqual(n.options, ['x', 'y']);
    assert.strictEqual(n.correctIndex, 1);
});

test('correctIndexOf: accetta anche indice 1-based come stringa/numero', () => {
    assert.strictEqual(D.correctIndexOf(['a', 'b', 'c'], 'B'), 1);
    assert.strictEqual(D.correctIndexOf(['a', 'b', 'c'], 3), 2);
    assert.strictEqual(D.correctIndexOf(['a', 'b'], 'zzz'), -1);
});

test('docFromSet: flashcard front/back riconosciute', () => {
    const doc = D.docFromSet(FLASH_SET);
    assert.strictEqual(doc.kind, 'flashcards');
    assert.strictEqual(doc.items[0].question, 'Funzione turistica?');
    assert.strictEqual(doc.items[0].answer, 'Attività di viaggi e svago.');
});

test('isTrueFalse: Vero/Falso riconosciuto, MC no', () => {
    assert.ok(D.isTrueFalse([{ q: 'x', options: ['Vero', 'Falso'], correct: 'Vero' }]));
    assert.ok(D.isTrueFalse([{ q: 'x', options: ['False', 'True'], correct: 'True' }]));
    assert.ok(!D.isTrueFalse(QUIZ_SET.items));
});

test('applyToSet: round-trip senza perdere i campi non gestiti e con lo stesso id', () => {
    const doc = D.docFromSet(QUIZ_SET);
    doc.items = D.setField(doc.items, 0, 'question', 'Domanda riscritta dal docente?');
    const out = D.applyToSet(QUIZ_SET, doc);
    assert.strictEqual(out.id, QUIZ_SET.id, 'stesso id → aggiorna, non duplica');
    assert.strictEqual(out.angle, 'ripasso', 'campo non gestito preservato');
    assert.strictEqual(out.items[0].q, 'Domanda riscritta dal docente?');
    assert.strictEqual(out.items[0].correct, 'Produce ricchezza e crea posti di lavoro.');
    // la forma di storage resta quella storica: niente correctIndex nel set
    assert.ok(!('correctIndex' in out.items[0]));
});

test('applyToSet: flashcard tornano a front/back', () => {
    const doc = D.docFromSet(FLASH_SET);
    const out = D.applyToSet(FLASH_SET, doc);
    assert.strictEqual(out.items[0].front, 'Funzione turistica?');
    assert.strictEqual(out.items[0].back, 'Attività di viaggi e svago.');
});

// ── campi di servizio: la prova e il ramo sopravvivono all'editor (21/9/26) ──
// Copia di un item vero del set «Officina Project E · Scelta Multipla»: sul
// disco gli item portano ramo, q, correct, explanation, evidenzaId, options,
// correctIndex, _mescolato, id, kind, question, draftKey, step. Fino al 21/9
// `normItem` ne ricostruiva cinque e buttava via tutto il resto: aprire il
// documento e salvarlo cancellava la PROVA (invariante 22) e il ramo.
const ITEM_PIPELINE = {
    ramo: 'Topologie Circuitali',
    q: 'Quale collegamento scegli per spegnere una luce lasciando accese le altre?',
    correct: 'Un circuito in parallelo.',
    explanation: 'In parallelo ogni utilizzatore si comanda da solo.',
    evidenzaId: 'ev-aa1fdbc9b96af5b7-211',
    options: ['Un circuito in serie.', 'Un circuito in parallelo.', 'Un corto circuito.'],
    correctIndex: 1,
    id: 'quiz-mc-ripasso-3',
    kind: 'quiz',
    draftKey: 'mc-ripasso',
    step: 'B'
};

test('normItem: i campi di servizio sopravvivono, la forma unica non cambia', () => {
    const n = D.normItem(ITEM_PIPELINE);
    // i cinque campi di sempre, con gli stessi valori
    assert.strictEqual(n.question, ITEM_PIPELINE.q);
    assert.deepStrictEqual(n.options, ITEM_PIPELINE.options);
    assert.strictEqual(n.correctIndex, 1);
    assert.strictEqual(n.answer, 'Un circuito in parallelo.');
    assert.strictEqual(n.explanation, ITEM_PIPELINE.explanation);
    // e in più la prova e il ramo
    assert.strictEqual(n.evidenzaId, 'ev-aa1fdbc9b96af5b7-211', 'la prova è un dato del prodotto');
    assert.strictEqual(n.ramo, 'Topologie Circuitali', 'le attività di studio raggruppano per ramo');
});

test('normItem: la whitelist è stretta — le forme storiche NON entrano', () => {
    const n = D.normItem(ITEM_PIPELINE);
    // q/front/a1 sono le forme che normItem esiste per unificare: se rientrassero,
    // la stessa domanda avrebbe due verità nello stesso oggetto
    assert.strictEqual(n.q, undefined);
    assert.strictEqual(n.correct, undefined);
    assert.strictEqual(D.normItem({ front: 'F', back: 'B' }).front, undefined);
    assert.strictEqual(D.normItem({ q: 'x', a1: 'a', a2: 'b', correct: 1 }).a1, undefined);
    // e nemmeno i campi che il set non dichiara come di servizio
    assert.strictEqual(D.normItem({ q: 'x', _mescolato: true })._mescolato, undefined);
});

test('denormItem: la prova torna in tutti e tre i rami di storage', () => {
    const opz = D.denormItem(ITEM_PIPELINE, 'quiz', 'options');
    assert.strictEqual(opz.q, ITEM_PIPELINE.q);
    assert.strictEqual(opz.correct, 'Un circuito in parallelo.');
    assert.strictEqual(opz.evidenzaId, 'ev-aa1fdbc9b96af5b7-211');
    assert.strictEqual(opz.ramo, 'Topologie Circuitali');

    const aN = D.denormItem(ITEM_PIPELINE, 'quiz', 'aN');
    assert.strictEqual(aN.a2, 'Un circuito in parallelo.');
    assert.strictEqual(aN.correct, 2, 'indice 1-based, come sempre');
    assert.strictEqual(aN.evidenzaId, 'ev-aa1fdbc9b96af5b7-211');
    assert.strictEqual(aN.ramo, 'Topologie Circuitali');

    const fc = D.denormItem({ front: 'Che cos\'è il parallelo?', back: 'Un collegamento.', evidenzaId: 'ev-1', ramo: 'Circuiti' }, 'flashcards');
    assert.strictEqual(fc.front, 'Che cos\'è il parallelo?');
    assert.strictEqual(fc.back, 'Un collegamento.');
    assert.strictEqual(fc.evidenzaId, 'ev-1');
    assert.strictEqual(fc.ramo, 'Circuiti');
});

test('normItem → denormItem: sui sei campi di servizio il giro non perde nulla', () => {
    const out = D.denormItem(D.normItem(ITEM_PIPELINE), 'quiz', 'options');
    ['evidenzaId', 'ramo', 'id', 'kind', 'draftKey', 'step'].forEach(k => {
        assert.strictEqual(out[k], ITEM_PIPELINE[k], 'perso nel giro: ' + k);
    });
});

test('il giro VERO dell\'editor (apri → correggi → salva) non cancella la prova', () => {
    const set = { id: 'set_1789986793959_dykha', title: 'Elettricità — Scelta Multipla', mode: 'quiz',
        type: 'Scelta Multipla', angle: 'ripasso', _pipeline: true, items: [ITEM_PIPELINE] };
    const doc = D.docFromSet(set);
    doc.items = D.setField(doc.items, 0, 'question', 'Domanda riscritta dal docente?');
    const out = D.applyToSet(set, doc);
    assert.strictEqual(out.items[0].q, 'Domanda riscritta dal docente?', 'la correzione c\'è');
    assert.strictEqual(out.items[0].evidenzaId, 'ev-aa1fdbc9b96af5b7-211', 'e la prova pure');
    assert.strictEqual(out.items[0].ramo, 'Topologie Circuitali');
    assert.strictEqual(out.items[0].draftKey, 'mc-ripasso');
    assert.strictEqual(out.items[0].step, 'B');
    assert.strictEqual(out._pipeline, true, 'i campi del set restano preservati come prima');
});

test('un item senza campi di servizio esce ESATTAMENTE come prima, chiave per chiave', () => {
    const nudo = { q: 'Dove si trovano spesso le industrie?', options: ['In centro.', 'In periferia.'], correct: 2, explanation: '' };
    const n = D.normItem(nudo);
    assert.deepStrictEqual(n, { question: 'Dove si trovano spesso le industrie?', options: ['In centro.', 'In periferia.'], correctIndex: 1, answer: 'In periferia.', explanation: '' });
    assert.deepStrictEqual(Object.keys(n), ['question', 'options', 'correctIndex', 'answer', 'explanation'], 'stessi cinque campi, stesso ordine');
    assert.deepStrictEqual(D.denormItem(nudo, 'quiz', 'options'), { q: 'Dove si trovano spesso le industrie?', options: ['In centro.', 'In periferia.'], explanation: '', correct: 'In periferia.' });
    assert.deepStrictEqual(D.denormItem(nudo, 'flashcards'), { front: 'Dove si trovano spesso le industrie?', back: 'In periferia.', explanation: '' });
});

test('un campo assente non compare come undefined (questi oggetti finiscono in JSON)', () => {
    const solo = D.normItem({ q: 'x', options: ['a', 'b'], correct: 1, ramo: 'Circuiti' });
    assert.ok('ramo' in solo);
    assert.ok(!('evidenzaId' in solo), 'niente chiave a undefined: sul disco non è un dato, è rumore');
    assert.ok(!('draftKey' in solo));
    const out = D.denormItem(solo, 'quiz', 'options');
    assert.ok(!('step' in out));
    assert.ok(!Object.values(out).includes(undefined));
    // la prova: JSON.stringify non deve inventare né perdere chiavi
    assert.deepStrictEqual(Object.keys(JSON.parse(JSON.stringify(out))), Object.keys(out));
});

test('evidenza (la prova nella forma di ieri) sopravvive se c\'era', () => {
    // frase copiata: i set generati prima del 21/9 portano questa, non l'id
    const vecchio = { q: 'Chi fu eletto generale?', options: ['Guisan', 'Dufour'], correct: 'Guisan', evidenza: 'Il 30 agosto 1939 Henri Guisan fu eletto generale.' };
    assert.strictEqual(D.normItem(vecchio).evidenza, vecchio.evidenza);
    assert.strictEqual(D.denormItem(vecchio, 'quiz', 'options').evidenza, vecchio.evidenza);
    // e la forma strutturata (pagina, passaggi) si copia com'è, non stringificata
    const strutt = { q: 'x', options: ['a', 'b'], correct: 1, evidenza: [{ sourceId: 'src-uno', page: 5, text: 'Fonte esatta.' }] };
    const n = D.normItem(strutt);
    assert.deepStrictEqual(n.evidenza, strutt.evidenza);
    assert.notStrictEqual(n.evidenza, strutt.evidenza, 'copia propria: il documento editabile non condivide memoria col set');
    n.evidenza[0].page = 99;
    assert.strictEqual(strutt.evidenza[0].page, 5, 'il set d\'origine resta intatto');
});

// ── operazioni di lista ─────────────────────────────────────────────────────
test('insert/remove/move sono immutabili', () => {
    const doc = D.docFromSet(QUIZ_SET);
    const before = doc.items.length;
    const added = D.insertAt(doc.items, 1, D.blankItemFor(doc));
    assert.strictEqual(doc.items.length, before, 'originale intatto');
    assert.strictEqual(added.length, before + 1);
    assert.strictEqual(D.removeAt(added, 1).length, before);
    const moved = D.moveItem(doc.items, 0, 1);
    assert.strictEqual(moved[1].question, doc.items[0].question);
});

test('blankItemFor: V/F genera Vero/Falso, MC eredita il numero di opzioni', () => {
    const tf = D.blankItemFor({ kind: 'quiz', quizType: 'tf', items: [] });
    assert.deepStrictEqual(tf.options, ['Vero', 'Falso']);
    const mc = D.blankItemFor(D.docFromSet(QUIZ_SET));
    assert.strictEqual(mc.options.length, 2, 'eredita dall\'ultimo item');
});

test('setField: cambiare il testo dell\'opzione corretta aggiorna answer', () => {
    const doc = D.docFromSet(QUIZ_SET);
    const items = D.setField(doc.items, 0, 'option:1', 'Crea lavoro e ricchezza.');
    assert.strictEqual(items[0].answer, 'Crea lavoro e ricchezza.');
    const items2 = D.setField(items, 0, 'correctIndex', 2);
    assert.strictEqual(items2[0].answer, 'Si occupa solo di vendere prodotti già pronti.');
});

test('removeOption: riallinea correctIndex e non scende sotto 2 opzioni', () => {
    const doc = D.docFromSet(QUIZ_SET);
    const items = D.removeOption(doc.items, 0, 0);        // tolgo la prima, la corretta era 1
    assert.strictEqual(items[0].options.length, 2);
    assert.strictEqual(items[0].correctIndex, 0);
    const items2 = D.removeOption(items, 0, 0);
    assert.strictEqual(items2[0].options.length, 2, 'minimo 2 opzioni');
});

test('validateDoc: segnala domanda vuota, opzione vuota, nessuna corretta', () => {
    const doc = { kind: 'quiz', items: [{ question: '', options: ['a', ''], correct: 'zzz' }] };
    const codes = D.validateDoc(doc).map(p => p.code);
    assert.ok(codes.includes('no-question'));
    assert.ok(codes.includes('blank-option'));
    assert.ok(codes.includes('no-correct'));
});

// ── stile inline ────────────────────────────────────────────────────────────
test('sanitizeInline: tiene b/i/u/sup/br e il colore, butta il resto', () => {
    const out = D.sanitizeInline('<b>Ciao</b> <i>mondo</i> <u>qui</u><br><sup>[1]</sup>');
    assert.strictEqual(out, '<b>Ciao</b> <i>mondo</i> <u>qui</u><br><sup>[1]</sup>');
    assert.strictEqual(D.sanitizeInline('<strong>a</strong><em>b</em>'), '<b>a</b><i>b</i>');
});

test('sanitizeInline: un solo a capo per Invio, niente <br> fantasma in coda', () => {
    // Chromium, premendo Invio a fine blocco, inserisce due <br> (uno è l'artefatto
    // che tiene visibile la riga): nel foglio diventerebbero righe vuote.
    assert.strictEqual(D.sanitizeInline('Prima riga.<br><br>Seconda riga.'), 'Prima riga.<br>Seconda riga.');
    assert.strictEqual(D.sanitizeInline('Testo.<br>'), 'Testo.');
    assert.strictEqual(D.sanitizeInline('Testo.<br><br>'), 'Testo.');
    assert.strictEqual(D.sanitizeInline('A<br>B'), 'A<br>B', 'un a capo vero resta');
});

test('sanitizeInline: span solo con colore valido, normalizzato in hex', () => {
    assert.strictEqual(D.sanitizeInline('<span style="color:#F00">x</span>'), '<span style="color:#ff0000">x</span>');
    assert.strictEqual(D.sanitizeInline('<span style="color: rgb(79, 70, 229)">x</span>'), '<span style="color:#4f46e5">x</span>');
    assert.strictEqual(D.sanitizeInline('<span class="pippo">x</span>'), 'x', 'span senza colore → via il tag, resta il testo');
    assert.strictEqual(D.sanitizeInline('<span style="font-size:40px">x</span>'), 'x', 'la dimensione non è modificabile');
});

test('sanitizeInline: <font color> di execCommand diventa span colorato', () => {
    assert.strictEqual(D.sanitizeInline('<font color="#dc2626">rosso</font>'), '<span style="color:#dc2626">rosso</span>');
    assert.strictEqual(D.sanitizeInline('<font face="Arial">x</font>'), 'x', 'font senza colore → solo testo');
});

test('sanitizeInline: neutralizza script, style e attributi pericolosi', () => {
    const out = D.sanitizeInline('<script>alert(1)</script><b onclick="evil()">ok</b><img src=x onerror=1>');
    assert.ok(!/script/i.test(out.replace('alert(1)', '')), 'nessun tag script');
    assert.ok(!/onclick|onerror/i.test(out), 'nessun handler');
    assert.ok(/<b>ok<\/b>/.test(out));
});

test('sanitizeInline: uno span scartato non chiude quello colorato che lo contiene', () => {
    const out = D.sanitizeInline('<span style="color:#dc2626">rosso <span class="x">dentro</span> ancora rosso</span> fuori');
    assert.strictEqual(out, '<span style="color:#dc2626">rosso dentro ancora rosso</span> fuori');
    // stesso caso con <font> senza colore (execCommand a volte lo produce)
    assert.strictEqual(
        D.sanitizeInline('<span style="color:#059669">a<font face="X">b</font>c</span>'),
        '<span style="color:#059669">abc</span>');
});

test('sanitizeInline: chiude i tag rimasti aperti e scarta le chiusure orfane', () => {
    assert.strictEqual(D.sanitizeInline('<b>testo'), '<b>testo</b>');
    assert.strictEqual(D.sanitizeInline('testo</b>'), 'testo');
});

test('sanitizeInline: non ri-escapa le entità già presenti', () => {
    assert.strictEqual(D.sanitizeInline('Roma &amp; Milano'), 'Roma &amp; Milano');
    assert.strictEqual(D.sanitizeInline('5 < 7'), '5 &lt; 7');
});

test('plainText: toglie i tag e normalizza gli spazi', () => {
    assert.strictEqual(D.plainText('<b>La</b> citt&agrave;<br> <i>alta</i>'), 'La citt&agrave; alta');
    assert.strictEqual(D.plainText('<p>uno   due</p>'), 'uno due');
    assert.strictEqual(D.plainText('Roma &amp; Milano'), 'Roma & Milano', 'le entità base sono decodificate');
});

test('normColor: hex corto, hex lungo, rgb; scarta il resto', () => {
    assert.strictEqual(D.normColor('#abc'), '#aabbcc');
    assert.strictEqual(D.normColor('#4F46E5'), '#4f46e5');
    assert.strictEqual(D.normColor('rgb(0,0,0)'), '#000000');
    assert.strictEqual(D.normColor('red'), null);
    assert.strictEqual(D.normColor('javascript:alert(1)'), null);
});

// ── blocchi sintesi ─────────────────────────────────────────────────────────
const SYNTH_BODY = '<h3>Le funzioni urbane</h3><p>La città <b>concentra</b> attività<sup>[1]</sup>.</p>' +
    '<ul><li>industria</li><li>turismo</li></ul><h4>Nota</h4><p></p>';

test('blocksFromHtml: estrae h3/p/li/h4, salta i blocchi vuoti', () => {
    const b = D.blocksFromHtml(SYNTH_BODY);
    assert.deepStrictEqual(b.map(x => x.tag), ['h3', 'p', 'li', 'li', 'h4']);
    assert.ok(/<sup>\[1\]<\/sup>/.test(b[1].html), 'la citazione sopravvive');
    assert.ok(/<b>concentra<\/b>/.test(b[1].html));
});

test('blocksToHtml: ricompone e raggruppa i <li> consecutivi in un solo <ul>', () => {
    const html = D.blocksToHtml(D.blocksFromHtml(SYNTH_BODY));
    assert.ok(/<ul><li>industria<\/li><li>turismo<\/li><\/ul>/.test(html));
    assert.strictEqual((html.match(/<ul>/g) || []).length, 1);
    assert.ok(/<h3>Le funzioni urbane<\/h3>/.test(html));
    // round-trip stabile: i tag di blocco restano quelli che il TTS si aspetta
    assert.deepStrictEqual(D.blocksFromHtml(html).map(x => x.tag), ['h3', 'p', 'li', 'li', 'h4']);
});

test('blocksToHtml: lo stile inline aggiunto dal docente sopravvive, il resto no', () => {
    const blocks = [{ tag: 'p', html: '<span style="color:#dc2626">rosso</span> <div>x</div>' }];
    const html = D.blocksToHtml(blocks);
    assert.ok(/<span style="color:#dc2626">rosso<\/span>/.test(html));
    assert.ok(!/<div>/.test(html));
});

// Sintesi «tutta la mappa»: le citazioni stanno DENTRO il corpo, sezione per
// sezione. Devono sopravvivere all'editing, al loro posto.
const WHOLE_BODY = '<h3>Panoramica</h3><p>Introduzione [1].</p>' +
    '<h3>Industria</h3><p>Testo del ramo [2].</p>' +
    '<div class="bs-citations"><div class="bs-citations-title">Fonti</div>' +
    '<div class="bs-cite-row"><span class="bs-cite-num">1</span><span class="bs-cite-text">Scheda pag. 12</span></div></div>' +
    '<h3>Turismo</h3><p>Altro ramo.</p>';

test('blocksFromHtml: i div generati diventano blocchi raw, in ordine di documento', () => {
    const b = D.blocksFromHtml(WHOLE_BODY);
    assert.deepStrictEqual(b.map(x => x.tag), ['h3', 'p', 'h3', 'p', 'raw', 'h3', 'p']);
    assert.ok(/bs-citations/.test(b[4].html));
});

test('blocksToHtml: il blocco raw torna verbatim e resta in mezzo alle sezioni', () => {
    const blocks = D.blocksFromHtml(WHOLE_BODY);
    blocks[3] = { tag: 'p', html: 'Testo <b>riscritto</b> dal docente [2].' };
    const html = D.blocksToHtml(blocks);
    assert.ok(/bs-cite-text">Scheda pag\. 12/.test(html), 'citazione preservata');
    assert.ok(html.indexOf('bs-citations') > html.indexOf('riscritto'), 'resta dopo la sezione a cui appartiene');
    assert.ok(html.indexOf('bs-citations') < html.indexOf('Turismo'), 'e prima della sezione seguente');
    assert.ok(/<b>riscritto<\/b>/.test(html));
});

test('blocksToHtml: il raw non viene sanitizzato ed esce marcato data-ap-skip', () => {
    const html = D.blocksToHtml([{ tag: 'raw', html: '<div class="x"><span class="y">1</span></div>' }]);
    // contenuto verbatim, dentro l'involucro che i lettori TTS saltano
    assert.strictEqual(html, '<div data-ap-skip><div class="x"><span class="y">1</span></div></div>');
    // idempotente: un secondo giro non annida un altro involucro
    assert.strictEqual(D.blocksToHtml(D.blocksFromHtml(html)), html);
});

test('blocksFromHtml: div annidati chiusi correttamente', () => {
    const b = D.blocksFromHtml('<div class="out"><div class="in">a</div>b</div><p>dopo</p>');
    assert.deepStrictEqual(b.map(x => x.tag), ['raw', 'p']);
    assert.strictEqual(b[0].html, '<div class="out"><div class="in">a</div>b</div>');
    assert.strictEqual(D.plainText(b[1].html), 'dopo');
});

test('audioStale: i blocchi raw non contano (non vengono letti ad alta voce)', () => {
    const a = D.blocksFromHtml(WHOLE_BODY);
    const b = a.filter(x => x.tag !== 'raw');
    assert.ok(!D.audioStale(a, b), 'togliere una citazione non invalida l\'audio');
});

test('audioStale: cambio di testo o di numero blocchi invalida l\'audio', () => {
    const a = D.blocksFromHtml(SYNTH_BODY);
    assert.ok(!D.audioStale(a, D.blocksFromHtml(SYNTH_BODY)), 'identico → audio valido');
    const b = a.slice(); b[0] = { tag: 'h3', html: 'Titolo nuovo' };
    assert.ok(D.audioStale(a, b));
    assert.ok(D.audioStale(a, a.slice(0, 3)));
    // solo grassetto in più = stesso testo letto → audio ancora buono
    const c = a.slice(); c[0] = { tag: 'h3', html: '<b>Le funzioni urbane</b>' };
    assert.ok(!D.audioStale(a, c));
});

// ── blocchi leggibili (definizione unica per TTS, audio e avvisi) ───────────
test('readableBlocks: fuori i raw, fuori i blocchi vuoti, dentro il testo vero', () => {
    const b = [
        { tag: 'h3', html: 'Titolo' },
        { tag: 'raw', html: '<div class="bs-citations"><p>fonte 1</p></div>' },
        { tag: 'p', html: '   ' },                 // vuoto: niente da leggere
        { tag: 'p', html: 'Un <b>paragrafo</b> vero.' },
        { tag: 'li', html: 'una voce' },
        { tag: 'div', html: 'tag non previsto' }   // fuori dallo schema dei blocchi
    ];
    assert.deepStrictEqual(D.readableBlocks(b).map(x => x.tag), ['h3', 'p', 'li']);
    assert.deepStrictEqual(D.readableTexts(b), ['Titolo', 'Un paragrafo vero.', 'una voce']);
});

test('readableTexts: coincide con i blocchi che il generatore audio leggerebbe', () => {
    // la citazione generata è materiale muto: non entra nel parlato
    const b = D.blocksFromHtml(WHOLE_BODY);
    assert.ok(b.some(x => x.tag === 'raw'), 'la fixture contiene un blocco generato');
    assert.ok(D.readableTexts(b).every(t => t && t.trim()), 'nessun testo vuoto fra quelli letti');
    assert.strictEqual(D.readableBlocks(b).length, b.filter(x => x.tag !== 'raw' && D.plainText(x.html).trim()).length);
});

test('speechSignature: uguale se cambia solo la formattazione, diversa se cambia il parlato', () => {
    const a = D.blocksFromHtml(SYNTH_BODY);
    const soloGrassetto = a.slice(); soloGrassetto[0] = { tag: 'h3', html: '<b>Le funzioni urbane</b>' };
    assert.strictEqual(D.speechSignature(a), D.speechSignature(soloGrassetto));
    const altroTag = a.slice(); altroTag[0] = { tag: 'h4', html: 'Le funzioni urbane' };
    assert.notStrictEqual(D.speechSignature(a), D.speechSignature(altroTag), 'il livello di titolo cambia la lettura');
    // un paragrafo svuotato esce dal parlato → firma diversa
    const svuotato = a.slice(); svuotato[1] = { tag: 'p', html: '' };
    assert.notStrictEqual(D.speechSignature(a), D.speechSignature(svuotato));
});

// ── cronologia ──────────────────────────────────────────────────────────────
test('createHistory: undo restituisce lo stato precedente, cap rispettato', () => {
    const h = D.createHistory(3);
    h.push({ n: 1 }, 'uno'); h.push({ n: 2 }, 'due'); h.push({ n: 3 }, 'tre'); h.push({ n: 4 }, 'quattro');
    assert.strictEqual(h.size(), 3, 'cap 3');
    assert.strictEqual(h.peekLabel(), 'quattro');
    assert.deepStrictEqual(h.undo().state, { n: 4 });
    assert.ok(h.canUndo());
    h.undo(); h.undo();
    assert.ok(!h.canUndo());
    assert.strictEqual(h.undo(), null);
});

test('createHistory: il rifai (12/10, 0087 lotto 10-editor) — annulla con lo stato corrente, rifai lo riporta, una modifica nuova lo svuota', () => {
    const h = D.createHistory(3);
    h.push({ n: 1 }, 'uno');                         // prima della modifica che porta a 2
    assert.ok(!h.canRedo());
    const prev = h.undo({ n: 2 });                   // annulla: lo stato di adesso (2) va nel rifai
    assert.deepStrictEqual(prev.state, { n: 1 });
    assert.ok(h.canRedo()); assert.ok(!h.canUndo());
    const next = h.redo({ n: 1 });                   // rifai: torna 2, e 1 rientra fra gli annullabili
    assert.deepStrictEqual(next.state, { n: 2 }); assert.strictEqual(next.label, 'uno');
    assert.ok(h.canUndo()); assert.ok(!h.canRedo());
    assert.strictEqual(h.redo({ n: 2 }), null, 'niente da rifare');
    h.undo({ n: 2 });
    assert.ok(h.canRedo());
    h.push({ n: 1 }, 'altra');                       // una modifica nuova svuota il rifai
    assert.ok(!h.canRedo());
    assert.strictEqual(h.undo().state.n, 1, 'undo() senza argomento come prima');
    assert.ok(!h.canRedo(), 'senza lo stato corrente non c\'è nulla da rifare');
    h.clear(); assert.ok(!h.canUndo() && !h.canRedo());
});

test('createHistory: lo snapshot è una copia (mutare dopo non lo cambia)', () => {
    const h = D.createHistory();
    const st = { items: [{ q: 'a' }] };
    h.push(st, 'x');
    st.items[0].q = 'modificato';
    assert.strictEqual(h.undo().state.items[0].q, 'a');
});

// ── colori e formati ────────────────────────────────────────────────────────
test('pushColorSlot: dedup, ultimo in testa, cap 5', () => {
    let s = D.DEFAULT_SLOTS.slice();
    s = D.pushColorSlot(s, '#dc2626');
    assert.strictEqual(s[0], '#dc2626');
    assert.strictEqual(s.length, 5);
    assert.strictEqual(s.filter(c => c === '#dc2626').length, 1, 'nessun doppione');
    assert.deepStrictEqual(D.pushColorSlot(s, 'nonvalido'), s.slice(0, 5));
});

test('flashPages: conteggio pagine per formato, doppio col retro', () => {
    assert.strictEqual(D.flashPages(5, '2x2', false), 2);
    assert.strictEqual(D.flashPages(5, '2x2', true), 4);
    assert.strictEqual(D.flashPages(12, '4x3', false), 1);
    assert.strictEqual(D.flashPages(13, '4x3', false), 2);
    assert.strictEqual(D.flashPages(3, '2x1', false), 2);
    assert.strictEqual(D.flashPages(0, '2x2', false), 0);
});

test('backsideOrder: ogni riga specchiata (stampa fronte/retro sul lato lungo)', () => {
    assert.deepStrictEqual(D.backsideOrder(4, '2x2'), [1, 0, 3, 2]);
    assert.deepStrictEqual(D.backsideOrder(3, '2x2'), [1, 0, null, 2]);
    assert.deepStrictEqual(D.backsideOrder(2, '2x1'), [1, 0]);
    assert.deepStrictEqual(D.backsideOrder(12, '4x3').slice(0, 4), [3, 2, 1, 0]);
});

test('flashFmt: formato sconosciuto → 2x2', () => {
    assert.strictEqual(D.flashFmt('9x9'), '2x2');
    assert.strictEqual(D.flashFmt('4x3'), '4x3');
});

test('setBlockTag: cambia il tipo tenendo il testo, immutabile', () => {
    const blocks = [{ tag: 'p', html: 'Il <b>Ridotto</b> nazionale' }, { tag: 'h3', html: 'Sezione' }];
    const out = D.setBlockTag(blocks, 0, 'blockquote');
    assert.strictEqual(out[0].tag, 'blockquote');
    assert.strictEqual(out[0].html, 'Il <b>Ridotto</b> nazionale');
    assert.strictEqual(blocks[0].tag, 'p');            // l'originale non si tocca
    assert.strictEqual(out[1], blocks[1]);             // gli altri blocchi restano gli stessi
});

test('setBlockTag: il materiale generato non si converte, i tipi ignoti nemmeno', () => {
    const blocks = [{ tag: 'raw', html: '<div>citazioni</div>' }, { tag: 'p', html: 'testo' }];
    assert.strictEqual(D.setBlockTag(blocks, 0, 'p')[0].tag, 'raw');
    assert.strictEqual(D.setBlockTag(blocks, 1, 'script')[1].tag, 'p');
    assert.strictEqual(D.setBlockTag(blocks, 9, 'h3').length, 2);   // indice fuori range: nessun crash
});

test('setBlockTag: da nota a elenco e ritorno, il round-trip HTML regge', () => {
    let b = D.blocksFromHtml('<p>uno</p><blockquote>due</blockquote>');
    b = D.setBlockTag(b, 1, 'li');
    assert.strictEqual(D.blocksToHtml(b), '<p>uno</p><ul><li>due</li></ul>');
    b = D.setBlockTag(b, 1, 'blockquote');
    assert.strictEqual(D.blocksToHtml(b), '<p>uno</p><blockquote>due</blockquote>');
});

test('stepZoom: sale e scende sulla scala, senza uscirne', () => {
    assert.deepStrictEqual(D.ZOOM_STEPS.map(v => v * 100).map(Math.round),
        [50,55,60,65,70,75,80,85,90,95,100,105,110,115,120]);
    assert.strictEqual(D.stepZoom(1, 1), 1.05);
    assert.strictEqual(D.stepZoom(1, -1), 0.95);
    assert.strictEqual(D.stepZoom(0.5, -1), 0.5);
    assert.strictEqual(D.stepZoom(1.2, 1), 1.2);
});

test('nearestZoom: valori sporchi o vecchi → il gradino più vicino', () => {
    assert.strictEqual(D.nearestZoom('1.2'), 1.2);
    assert.strictEqual(D.nearestZoom(3), 1.2);
    assert.strictEqual(D.nearestZoom(0.1), 0.5);
    assert.strictEqual(D.nearestZoom('boh'), 1);
    assert.strictEqual(D.nearestZoom(null), 1);
});

test('zoom: ripristina con doppio clic, tastiera e attivazioni assistive', () => {
    assert.equal(D.zoomActivation({type:'click', detail:1}, 0), false);
    assert.equal(D.zoomActivation({type:'click', detail:2}, 0), false);
    assert.equal(D.zoomActivation({type:'dblclick', detail:2}, 0), true);
    assert.equal(D.zoomActivation({type:'click', detail:0}, 0), true);
    assert.equal(D.zoomActivation({type:'click', detail:2}, 1), true);
    assert.equal(D.zoomActivation({type:'dblclick', detail:2}, 1), false);
});

/* ═══ DOMANDE APERTE (11/8/26) ════════════════════════════════════════════════
   Un modello a sé, e non un quiz senza opzioni: la ragione per cui esiste è che
   `normItem`/`setField` normalizzano verso la forma del quiz e scarterebbero
   traccia, righe e aree IN SILENZIO — un salvataggio, e il documento tornerebbe
   un quiz vuoto. Questi test sono il recinto attorno a quei tre campi. */
test('normOpenItem: accetta la forma dell\'AI e quella del foglio', () => {
  // forma italiana del modello
  const a = D.normOpenItem({ domanda: 'Spiega X', traccia: 'Deve citare Y', righe: 5, areas: ['Clima'] });
  assert.strictEqual(a.question, 'Spiega X');
  assert.strictEqual(a.guide, 'Deve citare Y');
  assert.strictEqual(a.lines, 5);
  assert.deepStrictEqual(a.areas, ['Clima']);
  // forma del foglio già salvato
  const b = D.normOpenItem({ question: 'Q', guide: 'G', lines: 8, areas: ['A', 'B'] });
  assert.deepStrictEqual(b.areas, ['A', 'B']);
  // i fogli scritti prima delle due aree portano `l1`: non si perde
  assert.deepStrictEqual(D.normOpenItem({ question: 'Q', l1: 'Clima' }).areas, ['Clima']);
});

test('normOpenItem: righe nei limiti, aree senza doppioni e al massimo due', () => {
  assert.strictEqual(D.normOpenItem({ lines: 1 }).lines, 3);     // sotto il minimo
  assert.strictEqual(D.normOpenItem({ lines: 99 }).lines, 12);   // sopra il massimo
  assert.strictEqual(D.normOpenItem({}).lines, null);            // non dichiarato: decide il foglio
  // «Clima + Clima» non è una domanda che collega due aree
  assert.deepStrictEqual(D.normOpenItem({ areas: ['Clima', 'clima'] }).areas, ['Clima']);
  assert.deepStrictEqual(D.normOpenItem({ areas: ['A', 'B', 'C'] }).areas, ['A', 'B']);
});

test('setOpenField: i tre campi si scrivono, e le aree sono un interruttore', () => {
  let items = [D.blankOpenItem()];
  items = D.setOpenField(items, 0, 'question', 'Confronta A e B');
  items = D.setOpenField(items, 0, 'guide', 'Deve dire che…');
  items = D.setOpenField(items, 0, 'lines', '6');
  assert.strictEqual(items[0].question, 'Confronta A e B');
  assert.strictEqual(items[0].guide, 'Deve dire che…');
  assert.strictEqual(items[0].lines, 6);
  // area: si accende, si spegne, e la seconda si aggiunge
  items = D.setOpenField(items, 0, 'area:Clima');
  assert.deepStrictEqual(items[0].areas, ['Clima']);
  items = D.setOpenField(items, 0, 'area:Suolo');
  assert.deepStrictEqual(items[0].areas, ['Clima', 'Suolo']);
  // la terza NON entra e NON sostituisce a sorpresa: si toglie prima
  items = D.setOpenField(items, 0, 'area:Acqua');
  assert.deepStrictEqual(items[0].areas, ['Clima', 'Suolo']);
  items = D.setOpenField(items, 0, 'area:Clima');
  assert.deepStrictEqual(items[0].areas, ['Suolo']);
  // indice fuori range: nessun danno
  assert.strictEqual(D.setOpenField(items, 9, 'question', 'x').length, 1);
});

/* Il difetto che questo previene: usare `setField` (quella del quiz) su un item
   aperto. Non lancia, non avvisa — restituisce un item senza i tre campi. */
test('setField del quiz NON conserva i campi delle domande aperte', () => {
  const dopo = D.setField([{ question: 'Q', guide: 'G', lines: 5, areas: ['A'] }], 0, 'question', 'Q2');
  assert.strictEqual(dopo[0].guide, undefined, 'se un giorno li conservasse, questo test va tolto');
  assert.strictEqual(dopo[0].lines, undefined);
});

test('validateOpenDoc: dice che cosa manca, domanda per domanda', () => {
  const p = D.validateOpenDoc({ items: [{ question: 'Q', guide: '', areas: [] }] });
  assert.ok(p.some(x => /traccia/i.test(x.msg)));
  assert.ok(p.some(x => /macro-area/i.test(x.msg)));
  assert.strictEqual(D.validateOpenDoc({ items: [] })[0].i, -1);
  assert.deepStrictEqual(
    D.validateOpenDoc({ items: [{ question: 'Q', guide: 'G', areas: ['A'] }] }), []);
});

/* Il LIVELLO di una domanda aperta, cambiato a mano nell'editor (13/8/26).
   Lo dichiara l'AI quando genera, ma è chi CORREGGE ad avere l'ultima parola:
   a una domanda d'avvio si aggiunge un collegamento e quella smette di
   esserlo — il foglio delle tracce continuerebbe a dire di sì. */
test('setOpenField: il livello si cambia, e resta ai due valori', () => {
  let items = [D.blankOpenItem()];
  assert.strictEqual(items[0].livello, 'ponte', 'una domanda scritta a mano nasce di ponte');
  items = D.setOpenField(items, 0, 'livello', 'base');
  assert.strictEqual(items[0].livello, 'base');
  items = D.setOpenField(items, 0, 'livello', 'PONTE');
  assert.strictEqual(items[0].livello, 'ponte');
  /* qualunque altra cosa vale ponte: il caso prudente, che non promette
     all'allievo un avvio che non c'è */
  items = D.setOpenField(items, 0, 'livello', 'facile');
  assert.strictEqual(items[0].livello, 'ponte');
});
test('setOpenField: cambiare il livello non tocca il resto della domanda', () => {
  let items = [{ question: 'Perché?', guide: 'traccia', lines: 8, areas: ['Clima'], livello: 'base' }];
  items = D.setOpenField(items, 0, 'livello', 'ponte');
  assert.strictEqual(items[0].question, 'Perché?');
  assert.strictEqual(items[0].guide, 'traccia');
  assert.strictEqual(items[0].lines, 8);
  assert.deepStrictEqual(items[0].areas, ['Clima']);
});
test('normOpenItem: il livello sopravvive al giro archivio → editor → archivio', () => {
  /* è il difetto che questa riga chiude: senza, si perdeva al primo
     salvataggio e il foglio ristampato non lo diceva più */
  const a = D.normOpenItems([{ domanda: 'q', traccia: 't', righe: 5, livello: 'base' }]);
  assert.strictEqual(a[0].livello, 'base');
  const b = D.normOpenItems(a);
  assert.strictEqual(b[0].livello, 'base', 'idempotente');
  assert.strictEqual(D.normOpenItems([{ domanda: 'q' }])[0].livello, 'ponte', 'assente = ponte');
});

// ── i richiami seguono il blocco delle Note (18/8/26) ───────────────────────
const DEC = require('../public/js/mappai-docedit-core.js');

test('togliRichiamiCitazione: via i [n], non gli esponenti', () => {
    // Spegnendo le Note i richiami restano puntati a niente: vanno tolti.
    assert.strictEqual(
        DEC.togliRichiamiCitazione('Il moto <sup>[1]</sup> di cariche <sup>[12]</sup>.'),
        'Il moto  di cariche .');
    // ⚠️ Un <sup> senza parentesi è un ESPONENTE, e in una sintesi di scienze
    // c'è eccome: non si tocca.
    const esp = 'L\'area è 5 m<sup>2</sup> e il volume x<sup>3</sup>.';
    assert.strictEqual(DEC.togliRichiamiCitazione(esp), esp);
});

test('togliRichiamiCitazione: regge attributi, spazi e testo senza richiami', () => {
    assert.strictEqual(DEC.togliRichiamiCitazione('a <sup class="x"> [3] </sup>b'), 'a b');
    assert.strictEqual(DEC.togliRichiamiCitazione('nessun richiamo'), 'nessun richiamo');
    assert.strictEqual(DEC.togliRichiamiCitazione(''), '');
    assert.strictEqual(DEC.togliRichiamiCitazione(null), '');
});

/* ══ 0050 (packet 0123, lotto 2): le domande aperte non perdono id, prove e criteri ══
   Due domande vere del foglio «Svizzera e la 2a GM – definizione» (22/10/2026): la
   seconda ha `ramo` ≠ prima area? No: qui si costruisce apposta con un ramo diverso
   dalla prima area, 2 prove, 3 criteri e un angolo, per vedere ogni campo. */
const PCORE = require('../public/js/mappai-pipeline-core.js');
const APERTA_A = {
    l1: 'Diplomazia della Neutralità', ramo: 'Diplomazia della Neutralità',
    question: 'Spiega che cos\'è l\'azione umanitaria della Svizzera verso i profughi.',
    q: 'Spiega che cos\'è l\'azione umanitaria della Svizzera verso i profughi.',
    guide: 'Definisce l\'opportunità di aiutare i profughi di guerra. Indica come causa del limite la situazione alimentare precaria. Cita la volontà di evitare conflitti.',
    criteri: ['Definisce l\'opportunità di aiutare i profughi di guerra.', 'Indica come causa del limite la situazione alimentare precaria.', 'Cita la volontà di evitare conflitti.'],
    criteria: ['Definisce l\'opportunità di aiutare i profughi di guerra.', 'Indica come causa del limite la situazione alimentare precaria.', 'Cita la volontà di evitare conflitti.'],
    lines: 5, areas: ['Diplomazia della Neutralità'], livello: 'ponte', angle: 'definizione',
    prove: ['ev-ee679b818c4fca0b-222', 'ev-36c7096861f90aa2-368'],
    id: 'set_1791041467741_r0y9k-0', kind: 'open', draftKey: 'open-definizione', step: 'B'
};
const APERTA_B = {
    l1: 'Economia di Guerra', ramo: 'Economia di Guerra',
    question: 'Che cos\'è il commercio reciproco tra Svizzera e paesi dell\'Asse?',
    guide: 'Definisce il commercio come uno scambio di beni. Spiega che la Svizzera esportava materiali verso Germania e Italia.',
    criteri: ['Definisce il commercio come uno scambio di beni.', 'Spiega che la Svizzera esportava materiali verso Germania e Italia.', 'Collega lo scambio alla guerra.'],
    criteria: ['(corretto in G2) Lo scambio è di beni e risorse.', 'Esportazioni verso l\'Asse.', 'Collega lo scambio alla guerra.'],
    lines: 5, areas: ['Difesa Militare', 'Economia di Guerra'], livello: 'ponte', angle: 'causa',
    prove: ['ev-25ebb8fc65c4cf6a-235', 'ev-4063b283dfa4f165-203'],
    id: 'set_1791041467741_r0y9k-2', kind: 'open', draftKey: 'open-definizione', step: 'B'
};
const CAMPI_0050 = ['id', 'kind', 'draftKey', 'step', 'prove', 'ramo', 'criteri', 'criteria', 'angle'];

test('0050: normOpenItem conserva id, kind, draftKey, step, prove, ramo, criteri, criteria e angle; q e l1 restano fuori; copie proprie', () => {
    [APERTA_A, APERTA_B].forEach(src => {
        const n = D.normOpenItem(src);
        CAMPI_0050.forEach(k => assert.deepStrictEqual(n[k], src[k], k));
        assert.ok(!('q' in n) && !('l1' in n), 'q e l1 sono forme storiche');
        assert.notStrictEqual(n.prove, src.prove, 'prove è una copia propria');
        assert.notStrictEqual(n.criteri, src.criteri, 'criteri è una copia propria');
        assert.notStrictEqual(n.criteria, src.criteria);
        assert.strictEqual(n.question, src.question); assert.strictEqual(n.guide, src.guide);
        assert.strictEqual(n.lines, 5); assert.deepStrictEqual(n.areas, src.areas); assert.strictEqual(n.livello, 'ponte');
        Object.keys(n).forEach(k => assert.notStrictEqual(n[k], undefined, k + ' a undefined'));
    });
});

test('0050: un item nudo esce identico a oggi — gli stessi cinque campi, nello stesso ordine, nessun undefined', () => {
    const n = D.normOpenItem({ question: 'Che cos\'è?', guide: 'Definisce. Spiega.', lines: 4, areas: ['Clima'] });
    assert.deepStrictEqual(Object.keys(n), ['question', 'guide', 'lines', 'areas', 'livello']);
    assert.deepStrictEqual(n, { question: 'Che cos\'è?', guide: 'Definisce. Spiega.', lines: 4, areas: ['Clima'], livello: 'ponte' });
    const vuoto = D.normOpenItem({});
    assert.deepStrictEqual(Object.keys(vuoto), ['question', 'guide', 'lines', 'areas', 'livello']);
});

test('0050: normOpenItems è idempotente, anche coi campi in più', () => {
    const una = D.normOpenItems([APERTA_A, APERTA_B, { question: 'x' }]);
    assert.deepStrictEqual(D.normOpenItems(una), una);
});

test('0050: la traccia porta i criteri — (i) cambiata con criteriDa; (ii) senza; (iii) riscritta identica; (iv) item senza criteri; (v) gli altri campi', () => {
    const opts = { criteriDa: PCORE.criteriDaItem };
    // (i) traccia cambiata, con la funzione → criteri e criteria si rifanno dalla traccia nuova
    let out = D.setOpenField([APERTA_A, APERTA_B], 1, 'guide', APERTA_B.guide + ' Cita Guisan.', opts);
    const attesi = PCORE.criteriDaItem({ guide: APERTA_B.guide + ' Cita Guisan.' });
    assert.strictEqual(attesi[attesi.length - 1], 'Cita Guisan.');
    assert.deepStrictEqual(out[1].criteri, attesi); assert.deepStrictEqual(out[1].criteria, attesi);
    assert.deepStrictEqual(out[0].criteria, APERTA_A.criteria, 'l\'altra domanda non si tocca');
    assert.deepStrictEqual(out[1].prove, APERTA_B.prove, 'le prove restano');
    // (ii) traccia cambiata, senza la funzione → i due campi si tolgono (il foglio li ricava da solo)
    out = D.setOpenField([APERTA_B], 0, 'guide', 'Traccia nuova.');
    assert.ok(!('criteri' in out[0]) && !('criteria' in out[0]), 'senza criteriDa i criteri vecchi non restano');
    out = D.setOpenField([APERTA_B], 0, 'guide', 'Traccia nuova.', { criteriDa: () => [] });
    assert.ok(!('criteri' in out[0]) && !('criteria' in out[0]), 'un elenco vuoto toglie');
    // (iii) riscritta identica → intatti, anche i criteria corretti in G2 e diversi dalla traccia divisa
    out = D.setOpenField([APERTA_B], 0, 'guide', APERTA_B.guide, opts);
    assert.deepStrictEqual(out[0].criteria, APERTA_B.criteria); assert.deepStrictEqual(out[0].criteri, APERTA_B.criteri);
    // (iv) un item senza criteri non ne acquista
    out = D.setOpenField([{ question: 'x', guide: 'a. b.' }], 0, 'guide', 'c. d.', opts);
    assert.ok(!('criteri' in out[0]) && !('criteria' in out[0]));
    // (v) question, lines, area:X e livello non toccano i criteri
    let arr = [APERTA_B];
    arr = D.setOpenField(arr, 0, 'question', 'Altra domanda?', opts);
    arr = D.setOpenField(arr, 0, 'lines', 8, opts);
    arr = D.setOpenField(arr, 0, 'area:Difesa Militare', null, opts);
    arr = D.setOpenField(arr, 0, 'livello', 'base', opts);
    assert.deepStrictEqual(arr[0].criteria, APERTA_B.criteria); assert.deepStrictEqual(arr[0].criteri, APERTA_B.criteri);
    assert.deepStrictEqual(arr[0].prove, APERTA_B.prove); assert.strictEqual(arr[0].id, APERTA_B.id);
});

test('0050: una domanda aggiunta nell\'editor nasce con «<id del foglio>-a<k>», mai la forma numerica, mai un doppione; senza id del foglio niente id', () => {
    const doc = { id: 'set_1791041467741_r0y9k', kind: 'openq', items: D.normOpenItems([APERTA_A, APERTA_B]) };
    const n1 = D.blankItemFor(doc);
    assert.strictEqual(n1.id, 'set_1791041467741_r0y9k-a1');
    assert.deepStrictEqual(Object.keys(n1).filter(k => k !== 'id'), ['question', 'guide', 'lines', 'areas', 'livello']);
    doc.items = D.insertAt(doc.items, doc.items.length, n1);
    assert.strictEqual(D.blankItemFor(doc).id, 'set_1791041467741_r0y9k-a2');
    doc.items = D.insertAt(doc.items, doc.items.length, D.blankItemFor(doc));
    doc.items = D.removeAt(doc.items, 2);                       // via «-a1»
    doc.items = D.insertAt(doc.items, doc.items.length, D.blankItemFor(doc));
    const ids = doc.items.map(x => x.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'nessun doppione: ' + ids.join(' '));
    ids.filter(x => /-a\d+$/.test(x)).forEach(x => assert.ok(!/-\d+$/.test(x.replace(/-a\d+$/, '-x')), x));
    assert.ok(!('id' in D.blankItemFor({ kind: 'openq', items: [] })), 'senza id del foglio');
    assert.deepStrictEqual(D.blankItemFor({ kind: 'quiz', items: [] }), D.blankItem('quiz'), 'quiz invariato');
    assert.deepStrictEqual(D.blankItemFor({ kind: 'flashcards', items: [] }), D.blankItem('flashcards'), 'flashcard invariato');
    assert.ok(!('id' in D.blankOpenItem()), 'blankOpenItem resta senza id (lo usa la pipeline)');
});

test('chat: un esercizio mantiene identità e angolo a disco, dopo correzione e riordino; la copia ha una storia propria', () => {
    const originals = D.withChatItemIds([
        { question: 'Prima?', options: ['Sì', 'No'], correctIndex: 0, angle: 'causa' },
        { question: 'Seconda?', options: ['No', 'Sì'], correctIndex: 1 }
    ]);
    const [a, b] = originals;
    const moved = D.moveItem(D.setField(originals, 0, 'question', 'Prima corretta?'), 0, 1);
    const restored = D.normItems(moved.map(item => D.denormItem(item, 'quiz', 'options')));
    assert.deepEqual(restored.map(x => x.chatItemId), [b.chatItemId, a.chatItemId]);
    assert.equal(restored[1].angle, 'causa');
    // Anche se la copia si inserisce PRIMA del suo originale.
    const withCopy = D.insertAt(restored, 0, { ...restored[1] });
    assert.notEqual(withCopy[0].chatItemId, a.chatItemId);
    assert.deepEqual(withCopy.slice(1), restored);
    const [left, right] = D.withChatItemIds([a, { ...a }]);
    assert.equal(new Set([left.chatItemId, right.chatItemId, a.chatItemId]).size, 3);
    assert.equal(D.normOpenItem(a).chatItemId, a.chatItemId);
    assert.equal(D.denormItem(a, 'flashcards', 'options').chatItemId, a.chatItemId);
});

test('chat: la sintesi ritrova gli ID dei blocchi dopo inserimento, cambio di tag, riordino e riapertura HTML', () => {
    const blocks = D.withChatItemIds([{ tag: 'p', html: 'Gocce' }, { tag: 'li', html: 'Vapore' }]);
    let edited = D.setBlockTag(blocks, 0, 'h3');
    edited = D.insertBlock(edited, 1, 'li');
    edited[1].html = 'Nuovo';
    edited = D.moveBlock(edited, 2, 0);
    assert.equal(edited[0].chatItemId, blocks[1].chatItemId);
    assert.equal(edited[1].chatItemId, blocks[0].chatItemId);
    assert.equal(new Set(edited.map(b => b.chatItemId)).size, 3);
    assert.deepEqual(D.blocksFromHtml(D.blocksToHtml(edited)), edited);
    const injected = [{ tag: 'p', html: 'testo', chatItemId: 'a" onclick="x' }];
    assert.equal(D.blocksToHtml(injected), '<p>testo</p>');
    assert.deepEqual(D.blocksFromHtml('<p data-chat-item-id="../x">testo</p>'), [{ tag: 'p', html: 'testo' }]);
    assert.equal(D.plainText(D.escHtml('Scrivi &lt; oppure <x>.')), 'Scrivi &lt; oppure <x>.');
});
