'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../public/js/mappai-chat-materiali-core');
const requests = require('../public/js/mappai-chat-materiali-richieste');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/mappai-study-session.js'), 'utf8'), { window });
const plan = (text, type = 'open', old) => core.plan(text, old, type, window.QUIZ_ANGLES);
const wire = (type, items) => JSON.stringify({ type, title: 'Acqua', items });

test('richieste rapide: un preset per sintesi, aperte e cartoncini, argomento sostituibile in entrambe le lingue', () => {
    for (const lang of ['it', 'en']) {
        const records = requests.quick(lang);
        assert.deepEqual(records.map(r => r.type), ['summary', 'open', 'mc']);
        assert.ok(records.every(r => requests.fill(r, 'evaporazione').includes('evaporazione')));
        assert.equal(records.find(r => r.type === 'mc').qr, true);
        const open = records.find(r => r.type === 'open');
        assert.deepEqual(plan(open.template).angles, { causa: 2, confronto: 2, applicazione: 2 });
    }
});

test('gestione preset: comandi univoci, edizioni concorrenti e cancellazione di tutte le voci', () => {
    const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
    const open = () => requests.library(storage, 'preset', 'it');
    const first = open(), stale = open();
    const clone = { ...first.records[0], name: 'Il mio riassunto' };
    assert.throws(() => first.commit([...first.records, clone]), /comando/);
    first.commit([...first.records, { ...clone, command: 'ripasso' }]);
    assert.throws(() => stale.commit([]), /Riapri/);
    assert.equal(open().records.at(-1).command, 'ripasso');
    open().commit([]);
    assert.deepEqual(open().records, []);
    assert.equal(requests.library(storage, 'preset', 'en').records.length, 3);
});

test('riuso del modello personale in un altro progetto: archivio di sole consegne, senza ereditare fonti o argomento', () => {
    const fields = new Map(), storage = { getItem: k => fields.get(k), setItem: (k, v) => fields.set(k, v) };
    const draft = requests.fill(requests.quick('it')[1], 'evaporazione');
    const record = requests.prepare({ name: 'Tre angoli', draft, subject: 'evaporazione', type: 'open', plan: plan(draft),
        sources: [{ text: 'PRIVATO' }], classId: 'vecchia classe' });
    assert.ok(record.template.includes('{argomento}'));
    requests.save(storage, record);
    const [saved] = requests.list(storage);
    assert.equal(saved.count, 6);
    assert.deepEqual(saved.angles, { causa: 2, confronto: 2, applicazione: 2 });
    assert.match(requests.fill(saved, 'condensazione'), /condensazione/);
    assert.doesNotMatch(JSON.stringify(saved), /PRIVATO|vecchia classe|evaporazione|condensazione/);
    assert.throws(() => requests.prepare({ name: 'X', draft, subject: 'assente', type: 'open' }), /esatte/);
    const qr = requests.quick('it')[2];
    const qrSaved = requests.prepare({ name: 'Cartoncini', draft: qr.template, type: qr.type, plan: { qr: true } });
    requests.save(storage, qrSaved);
    assert.ok(requests.list(storage)[1].qr);
});

test('la richiesta personale sostituisce parole intere anche dopo un apostrofo e conserva le parole circostanti', () => {
    const draft = 'Per la scuola secondaria, prepara una sintesi sulla qualità dell’aria.';
    const record = requests.prepare({ name: 'Scienze', draft, subject: 'aria', type: 'summary' });
    assert.equal(requests.fill(record, 'acqua'), 'Per la scuola secondaria, prepara una sintesi sulla qualità dell’acqua.');
    assert.equal(requests.topicTemplate('Domande per la secondaria', 'aria'), null);
    assert.equal(requests.topicTemplate('Parla di C++ (e di C++17)', 'C++'), 'Parla di {argomento} (e di C++17)');
});

test('quantità totali, per angolo, taglio unico, misto e conflitto esplicito', () => {
    const text = 'Sei aperte, due di causa, due di confronto e due di applicazione';
    assert.equal(plan(text).count, 6);
    assert.equal(plan(text).mismatch, false);
    assert.equal(plan('Sei domande per ogni angolo: causa, confronto e applicazione').count, 18);
    assert.equal(plan('Sei per angolo: causa, confronto e applicazione').count, 18);
    assert.equal(plan(text.replace('Sei', 'Sette')).mismatch, true);
    assert.equal(plan('Due domande di causa e una di confronto').count, 3);
    assert.equal(plan('Due domande di causa e una di confronto').mismatch, false);
    assert.deepEqual(plan('Scegli gli angoli di causa e confronto').angles, { causa: null, confronto: null });
    assert.deepEqual(plan('Tre domande sulla causa legale').angles, {});
    assert.deepEqual(plan('Tre domande di causa').angles, { causa: 3 });
    assert.deepEqual(plan('Prepara sei domande con angolo misto').angles, {});
    assert.deepEqual(plan('Degli stessi argomenti, fanne due di confronto', 'open', 9).angles, { confronto: 2 });
    assert.equal(plan('Ogni domanda ha 4 alternative', 'mc').count, null);
});

test('conversione conserva gli angoli effettivamente prodotti e segnala il gruppo incompleto', () => {
    const spec = plan('Tre domande: una di causa e due di confronto');
    const item = angle => ({ question: 'Spiega.', guide: 'Usa il testo.', angle });
    const doc = core.parse(wire('open', [item('causa'), item('confronto'), item('causa')]), 'open', spec.count, 'it', spec);
    assert.equal(doc.partial, true);
    assert.deepEqual(doc.items.map(x => x.angle), ['causa', 'confronto']);
    assert.deepEqual(doc.missingAngles, ['confronto']);
});

test('le richieste personali mantengono istruzioni didattiche per fronte/retro o consegna aperta a singola azione', () => {
    for (const type of ['flashcards', 'open']) {
        const record = requests.prepare({ name: 'Ripasso', draft: 'Per la classe, esercizi su {argomento}', type });
        const instruction = requests.fill(record, 'vapore');
        const data = core.payload({ context: {type: record.type, language: 'it'}, instruction,
            constraints: plan(instruction, type), explain: false });
        const rules = data.systemInstruction.parts[0].text;
        if (type === 'flashcards') assert.match(rules, /front una domanda riformulata.*back la risposta concisa/);
        else assert.match(rules, /una sola azione per domanda: spiegare, confrontare, giustificare o ricostruire/);
    }
});

test('MC ordinarie A–B, A–C o A–D, QR sempre A–D, una sola etichetta, indice valido', () => {
    const opts = ['A. molto', 'B) poco', 'C: niente', '(D) tutto'];
    const run = (options, correctIndex, qr) => core.parse(wire('mc', [{ question: 'Quanto?', options, correctIndex }]), 'mc', 1, 'it', { qr });
    for (const length of [2, 3, 4]) {
        const result = run(opts.slice(0, length), length - 1, false);
        assert.deepEqual(result.items[0].options, ['molto', 'poco', 'niente', 'tutto'].slice(0, length));
        assert.equal(result.items[0].correct, result.items[0].options.at(-1));
    }
    assert.equal(run(opts, 3, true).items[0].correct, 'tutto');
    assert.equal(run(['**A.** gas', '**B.** vetro', '**C.** olio', '**D.** acqua'], 3, true).items[0].correct, 'acqua');
    assert.equal(run(['Acqua', 'Olio', 'Gas', 'Sabbia'], 2, true).items[0].correct, 'Gas');
    for (const bad of [opts.slice(0, 3), [...opts, 'E. altro'], [opts[0], opts[2], opts[1], opts[3]], ['A. x', 'B. X', 'C. z', 'D. t']]) {
        assert.throws(() => run(bad, 0, true), /quattro alternative/);
    }
    assert.throws(() => run(opts, 4, true), /chiave/);
});

test('sintesi da JSON e Markdown di un kit, testo semplice e conteggi riferiti al corpo', () => {
    const spec = plan('Sintesi di 120–150 parole in tre paragrafi', 'summary', 12);
    assert.equal(spec.count, null);
    assert.deepEqual(spec.words, [120, 150]);
    assert.equal(spec.paragraphs, 3);
    const md = '# Kit acqua\n## Sintesi\n### Gocce\nIl vetro si bagna.\n\nSi osservano gocce.\n## Domande aperte\nQuale liquido?';
    const parsed = core.markdownSummary(md, spec);
    assert.equal(parsed.title, 'Sintesi');
    assert.deepEqual(parsed.blocks.map(b => b.tag), ['h3', 'p', 'p']);
    assert.equal(parsed.words, 7); assert.equal(parsed.paragraphs, 2);
    assert.equal(parsed.paragraphTarget, 3);
    const doc = core.parse(JSON.stringify({ type: 'summary', title: 'Acqua', blocks: [
        { tag: 'raw', text: '<h1>falso</h1>' }, { tag: 'p', text: '<script>test</script>' }] }), 'summary', null, 'it', spec);
    assert.equal(doc.partial, true);
    assert.deepEqual(doc.blocks, [{ tag: 'p', text: '<script>test</script>' }]);
    assert.throws(() => core.markdownSummary('## Senza corpo'), /paragrafo/);
    assert.throws(() => core.markdownSummary('  '), /vuota/);
});
