'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const base = path.join(__dirname, '../public/js');
const lib = name => require(path.join(base, name));
const clone = x => JSON.parse(JSON.stringify(x));
const ref = { projectId: 'progetto', documentId: 'lezione', vaultPath: '/prova' };
const model = 'google/gemma-4-31B-it';
const source = { title: 'Laboratorio', text: 'La massa misurata era 12 grammi.', page: 2 };
const mc = { q: 'Quale massa fu misurata?', options: ['10 grammi', '12 grammi', '15 grammi', '20 grammi'], correct: '12 grammi', explanation: source.text };
const tf = { q: 'La massa misurata era 15 grammi.', options: ['Vero', 'Falso'], correct: 'Vero', explanation: '' };
const flash = { front: 'Quale massa fu misurata?', back: 'La massa misurata era 18 grammi.' };
const open = { question: 'Descrivi il risultato.', guide: 'La massa misurata era 12 grammi.' };
const summary = { tag: 'p', text: 'La massa misurata era 12 grammi.' };
function doc(type, items, sources) {
    return { ...ref, title: 'Misure', type, items: items.map((r, i) => ({ chatItemId: 'r' + i, ...r })), sources };
}
function deferred() {
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    return { promise, resolve };
}
function runtime(document, answer) {
    const calls = [], env = vm.createContext({ console, MappAIDocEdit: lib('mappai-docedit-core.js'),
        MappAIGroundingCore: lib('mappai-grounding-core.js'), MappAIJudgeCore: lib('mappai-judge-core.js'),
        salvageTruncatedJSON: lib('mappai-json-salvage.js').salvage,
        appState: { aiProvider: 'infomaniak', infomaniakProductId: 'product' }, getProviderKey: () => 'test' });
    env.window = env;
    for (const name of ['infomaniak_bridge.js', 'mappai-material-review.js', 'mappai-chat-materiali-revisione.js'])
        vm.runInContext(fs.readFileSync(path.join(base, name), 'utf8'), env);
    const review = env.MappAIChatMaterialiRevisione;
    let state = review.sync(null, document), queue = Promise.resolve();
    env.MappAIChatMaterialiVault = {
        updateReview: (_ref, fn) => {
            const out = queue.then(() => { state = fn(state); return state; });
            queue = out.catch(() => {}); return out;
        }, readReview: () => queue.then(() => state)
    };
    env.fetchModelAPI = async (payload, _key, ctx) => {
        const prompt = payload.contents[0].parts[0].text;
        const batch = JSON.parse(prompt.split('ITEM DA CONTROLLARE (dati)\n')[1]);
        const sources = JSON.parse(prompt.split('PASSAGGI ORIGINALI (dati)\n')[1].split('\n\nDECISIONI')[0]);
        const decisions = JSON.parse(prompt.split('DECISIONI GIÀ APPROVATE (dati)\n')[1].split('\n\nAFFERMAZIONI')[0]);
        const data = { checkedIds: batch.map(i => i.id),
            checkedClaims: env.MappAIMaterialReview.claimUnits(batch).map(u => ({ id: u.id, status: 'supported', sourceIds: [sources[0].id] })),
            mcOptions: batch.filter(i => i.kind === 'mc').map(i => ({ id: i.id, indices: i.options.map((_, n) => n) })), issues: [] };
        const receipt = { ...ctx, requestedModel: ctx.model, actualModel: ctx.model };
        const call = { batch, sources, decisions, ctx, receipt, data };
        calls.push(call);
        await answer?.(call);
        return { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(data) }] } }],
            usageMetadata: { promptTokenCount: 90, candidatesTokenCount: 25, totalTokenCount: 115 }, _mappaiAI: receipt };
    };
    return { env, review, calls, state: () => state,
        edit: d => env.MappAIChatMaterialiVault.updateReview(ref, s => review.sync(s, d)) };
}
for (const [type, item] of Object.entries({ mc, tf, flashcards: flash, open, summary })) {
    test(type + ' · con e senza fonte, stesso G2 e copertura persistibile', async () => {
        const fromTopic = runtime(doc(type, [item], []));
        await fromTopic.review.start(ref);
        assert.equal(fromTopic.state().origin, 'none');
        assert.equal(fromTopic.state().items[0].structure.ok, true);
        assert.equal(fromTopic.state().items[0].status, 'unchecked');
        assert.equal(fromTopic.calls.length, 0);
        const withSource = runtime(doc(type, [item], [source]));
        const state = await withSource.review.start(ref);
        assert.equal(withSource.calls.length, 1);
        assert.equal(state.origin, 'sources');
        assert.equal(state.items[0].status, 'checked');
        assert.equal(state.items[0].issues.length, 0);
        assert.equal(state.runs[0].calls[0].actualModel, model);
        assert.equal(state.runs[0].calls[0].usage.totalTokenCount, 115);
        assert.equal(withSource.calls[0].ctx.phase, 'giudice');
        assert.equal(withSource.calls[0].sources[0].text, source.text);
        assert.equal(withSource.calls[0].sources[0].page, 2);
        assert.equal(state.items[0].coverage.checked, true);
        if (type === 'tf' || type === 'mc') {
            assert.deepEqual(withSource.calls[0].batch[0].options, item.options);
            assert.equal(withSource.calls[0].batch[0].correctIndex, item.options.indexOf(item.correct));
        }
        await withSource.review.start(ref);
        assert.equal(withSource.calls.length, 1);
    });
}
test('controlli locali, identità mancante o duplicata e documenti precedenti', async () => {
    const r = runtime(doc('mc', [mc]));
    assert.equal(r.state().origin, 'unknown');
    await r.review.start(ref);
    assert.equal(r.calls.length, 0);
    const invalid = { ...mc, options: [...mc.options, '25 grammi'], correctIndex: 9 };
    const bad = runtime(doc('mc', [invalid], [source]));
    await bad.review.start(ref);
    assert.equal(bad.calls.length, 0);
    assert.deepEqual(clone(bad.state().items[0].structure.issues.map(i => i.target.field).sort()), ['correctIndex', 'options']);
    const noTitle = { ...doc('summary', [summary]), title: '' };
    assert.equal(r.review.sync(null, noTitle).items[0].structure.ok, false);
    const three = doc('mc', [{ ...mc, options: mc.options.slice(0, 3) }]);
    assert.equal(r.review.sync(null, three).items[0].structure.ok, true);
    assert.equal(r.review.sync(null, { ...three, qr: true }).items[0].structure.ok, false);
    assert.throws(() => r.review.sync(null, doc('summary', [summary, { ...summary, chatItemId: 'r0' }])));
    assert.throws(() => r.review.sync(null, { ...doc('summary', [summary]), items: [summary] }));
    assert.throws(() => r.review.sync(null, doc('summary', [summary], [{ title: 'Vuoto', text: ' ' }])));
});
test('una fonte aggiunta e doppio clic giudicano solo la riga selezionata, preservando il vicino', async () => {
    const entered = deferred(), finish = deferred();
    const r = runtime(doc('open', [open, open], []), async () => { entered.resolve(); await finish.promise; });
    await r.review.decide(ref, 'r0', { choice: 'reviewed', version: 1 });
    const neighbor = clone(r.state().items[0]);
    const task = r.review.attach(ref, 'r1', [source], { version: 1 });
    await entered.promise;
    await r.review.retry(ref, 'r1');
    assert.equal(r.calls.length, 1);
    finish.resolve(); await task;
    assert.equal(r.state().origin, 'none');
    assert.equal(r.state().items[1].status, 'checked');
    assert.equal(r.calls[0].batch.length, 1);
    assert.equal(r.calls[0].batch[0].id, 'r1');
    assert.deepEqual(clone(r.state().items[0]), neighbor);
    await r.review.attach(ref, 'r1', [source]);
    assert.equal(r.calls.length, 1);
});
test('revisioni delle fonti e omonimi sono distinti, inclusi due file identici', async () => {
    const others = [source, { ...source, text: 'Una seconda prova.' }, source, { ...source, id: 'pagina' }];
    const r = runtime(doc('summary', [summary, summary], others));
    await r.review.start(ref);
    assert.equal(r.calls[0].sources.length, 4);
    assert.equal(new Set(r.calls[0].sources.map(s => s.id)).size, 4);
    const old = r.state().sources[3];
    await r.review.attach(ref, 'r0', [{ ...source, id: 'pagina', text: 'Una nuova misurazione.' }]);
    assert.equal(r.state().sources.find(s => s.id === old.id).text, source.text);
    assert.equal(r.state().sources.at(-1).revision, 2);
    assert.equal(r.state().items[1].status, 'unchecked');
    assert.equal(r.state().items[1].coverage, null);
    assert.equal(r.state().items[0].status, 'checked');
    assert.deepEqual(r.calls[1].batch.map(i => i.id), ['r0']);
});
test('ripristinare il testo A dopo B crea r3 e invalida tutte le righe collegate una volta sola', async () => {
    const a = { ...source, sourceKey: 'esperimento' }, b = { ...a, text: 'Nuova misurazione: 14 grammi.' };
    const r = runtime(doc('summary', [summary, summary], [a]));
    await r.review.start(ref);
    await r.review.attach(ref, 'r0', [b]);
    await r.review.retry(ref, 'r1');
    assert.equal(r.state().items[1].status, 'checked');
    const beforeRestore = r.calls.length;
    await r.review.attach(ref, 'r0', [a]);
    const state = r.state(), restored = state.sources.at(-1);
    assert.deepEqual(clone(state.sources.map(s => [s.revision, s.text])), [[1, a.text], [2, b.text], [3, a.text]]);
    assert.equal(new Set(state.sources.map(s => s.id)).size, 3);
    assert.deepEqual(clone(state.items.map(row => row.sourceIds)), [[restored.id], [restored.id]]);
    assert.equal(state.items[0].status, 'checked');
    assert.equal(state.items[1].status, 'unchecked');
    assert.equal(state.items[1].coverage, null);
    assert.equal(r.calls.length, beforeRestore + 1);
    assert.deepEqual(r.calls.at(-1).batch.map(i => i.id), ['r0']);
    assert.deepEqual(r.calls.at(-1).sources.map(s => [s.id, s.text]), [[restored.id, a.text]]);
    await r.review.attach(ref, 'r0', [a]);
    assert.deepEqual(clone(r.state()), clone(state));
    assert.equal(r.calls.length, beforeRestore + 1);
});
test('Setup, modello effettivo e indisponibilità sono spiegati senza certificare il risultato', async () => {
    for (const scenario of ['google', 'giudice spento', 'chiave', 'ricevuta', 'altro modello', 'errore', 'accesso', 'troppo grande']) {
        const src = scenario === 'troppo grande' ? { ...source, text: 'testo '.repeat(14000) } : source;
        const r = runtime(doc('summary', [summary], [src]), ({ receipt }) => {
            if (scenario === 'ricevuta') delete receipt.actualModel;
            if (scenario === 'altro modello') receipt.actualModel = 'un-altro-modello';
            if (scenario === 'errore') throw new Error('token-molto-privato');
            if (scenario === 'accesso') throw new Error('Infomaniak Error (403): token-molto-privato');
        });
        if (scenario === 'google') r.env.appState.aiProvider = 'google';
        if (scenario === 'giudice spento') r.env.MappAIModelli = { acceso: () => true,
            profiloSetup: () => ({ provider: 'infomaniak', modelli: { giudice: null } }) };
        if (scenario === 'chiave') r.env.getProviderKey = () => '';
        const state = await r.review.start(ref);
        assert.equal(state.items[0].status, 'incomplete', scenario);
        assert.ok(state.items[0].reason.length > 5);
        assert.equal(state.items[0].issues.length, 0);
        assert.equal(JSON.stringify(state).includes('token-molto-privato'), false);
        if (scenario === 'accesso') assert.match(state.items[0].reason, /accesso.*HTTP 403/);
        assert.equal(r.calls.length, ['ricevuta', 'altro modello', 'errore', 'accesso'].includes(scenario) ? 1 : 0);
    }
});
test('un esito tardivo non si applica a una modifica o a un altro progetto; il riavvio consente di riprovare', async () => {
    const entered = deferred(), finish = deferred();
    const r = runtime(doc('summary', [summary, summary], [source]), async () => { entered.resolve(); await finish.promise; });
    const job = r.review.start(ref);
    await entered.promise;
    const updated = doc('summary', [summary, { ...summary, text: 'Testo aggiornato.' }]);
    updated.items.reverse();
    await r.edit(updated);
    finish.resolve(); await job;
    assert.deepEqual(clone(r.state().items.map(i => [i.id, i.status])), [['r1', 'unchecked'], ['r0', 'checked']]);
    const changed = deferred(), done = deferred();
    let current = true;
    const b = runtime(doc('summary', [summary], [source]), async () => { changed.resolve(); await done.promise; });
    const stale = b.review.start(ref, { assertCurrent: () => current });
    await changed.promise; current = false; done.resolve();
    await assert.rejects(stale);
    assert.equal(b.state().items[0].coverage, null);
    assert.equal(b.review.isRunning(ref, b.state().items[0].pendingRun), false);
    await b.review.retry(ref, 'r0', { assertCurrent: () => true });
    assert.equal(b.calls.length, 2);
    assert.equal(b.state().items[0].status, 'checked');
});
function quantityIssue({ sources, data }, quote = source.text) {
    const claim = data.checkedClaims[0];
    claim.status = 'problem';
    data.issues.push({ id: 'r0', field: 'answer', problem: 'La massa riportata è superiore a quella misurata.',
        evidenceKind: 'source', sourceId: sources[0].id, quote, replacement: source.text, claimIds: [claim.id] });
}
test('quantità invertita: prova letterale, accetta o mantieni, contenuto salvato e rettifica nel ricontrollo', async () => {
    const d = doc('flashcards', [{ ...flash, id: 'id-storico' }, flash], [source]);
    let initial = true;
    const r = runtime(d, call => { if (initial) quantityIssue(call); });
    await r.review.start(ref);
    const row = r.state().items[0], issue = row.issues[0], neighbor = clone(r.state().items[1]);
    assert.equal(row.status, 'checked');
    assert.equal(issue.evidence[0].verifiedAgainst, 'archived-source-text');
    assert.equal(issue.evidence[0].sourceId, row.sourceIds[0]);
    assert.equal(issue.evidence[0].text, source.text);
    assert.equal(issue.evidence[0].page, 2);
    assert.equal(issue.hasProposal, true);
    await assert.rejects(r.review.decide(ref, 'r0', { choice: 'keep', version: 0, issueId: issue.id }));
    await r.review.decide(ref, 'r0', { choice: 'keep', version: 1, issueId: issue.id });
    const held = r.state().items[0].decisions[0];
    assert.equal(held.before, held.after);
    initial = false;
    await r.review.retry(ref, 'r0', { version: 1 });
    assert.equal(r.calls.at(-1).decisions[0].choice, 'keep');
    const s = runtime(d, call => quantityIssue(call));
    await s.review.start(ref);
    const result = s.review.applyToDocument(s.state(), 'r0', s.state().items[0].issues[0].id, 1, d);
    assert.equal(result.document.items[0].back, source.text);
    assert.equal(result.document.items[0].chatItemId, 'r0');
    assert.equal(result.document.items[0].id, 'id-storico');
    assert.equal(Object.hasOwn(result.document.items[0], 'kind'), false);
    assert.equal(result.document.items[1].back, flash.back);
    const next = s.review.sync(result.state, { ...ref, ...result.document, sources: undefined });
    assert.equal(next.items[0].decisions.length, 1);
    assert.equal(next.items[0].decisions[0].choice, 'accept');
    assert.equal(next.items[0].decisions[0].version, 1);
    assert.equal(next.items[0].version, 2);
    assert.equal(next.items[0].status, 'unchecked');
    assert.deepEqual(clone(r.state().items[1]), neighbor);
    await r.env.MappAIChatMaterialiVault.updateReview(ref, () => next);
    await r.review.retry(ref, 'r0');
    assert.deepEqual(r.calls.at(-1).decisions[0].amendedText, [source.text]);
    const manual = s.review.sync(s.state(), { ...ref, ...result.document, sources: undefined });
    assert.equal(manual.items[0].decisions[0].choice, 'manual');
    const removed = s.review.sync(manual, { ...d, sources: undefined, items: d.items.slice(1) });
    assert.equal(removed.archivedDecisions[0].target.id, 'r0');
    assert.throws(() => s.review.applyToDocument(next, 'r0', issue.id, 1, d));
});
test('prova mancante e copertura insufficiente restano incomplete; una citazione autentica resta una prova testuale', async () => {
    for (const scenario of ['inventata', 'incompleta', 'pertinenza']) {
        const original = { ...source, text: source.text + ' Il quaderno era blu.' };
        const r = runtime(doc('flashcards', [flash], [original]), call => {
            if (scenario === 'incompleta') call.data.checkedClaims = [];
            else quantityIssue(call, scenario === 'inventata' ? 'Una frase estranea.' : 'Il quaderno era blu.');
        });
        await r.review.start(ref);
        const row = r.state().items[0];
        if (scenario === 'pertinenza') {
            assert.equal(row.issues[0].evidence[0].quotationMatched, true);
            assert.equal(row.issues[0].evidence[0].text, 'Il quaderno era blu.');
            assert.equal(row.issues[0].evidence[0].semanticsVerified, undefined);
        } else {
            assert.equal(row.status, 'incomplete');
            assert.ok(row.reason);
            assert.equal(row.issues.length, 0);
        }
    }
});
test('V/F con chiave errata e MC con due soluzioni: il Banco distingue la fonte dalle alternative', async () => {
    const r = runtime(doc('tf', [tf], [source]), ({ sources, data }) => {
        data.issues.push({ id: 'r0', field: 'correctIndex', problem: 'La fonte indica 12 grammi.',
            quote: source.text, evidenceKind: 'source', sourceId: sources[0].id, replacementIndex: 1 });
    });
    await r.review.start(ref);
    const issue = r.state().items[0].issues[0];
    assert.equal(issue.after, 1);
    const corrected = r.review.applyToDocument(r.state(), 'r0', issue.id, 1, doc('tf', [tf], [source]));
    assert.equal(corrected.document.items[0].correct, 'Falso');
    const ambiguous = { ...mc, options: ['12 grammi', 'Dodici grammi', 'Tre grammi', 'Otto grammi'] };
    const q = runtime(doc('mc', [ambiguous], [source]), ({ data }) => {
        data.issues.push({ id: 'r0', field: 'options', problem: 'Due risposte indicano la stessa massa.',
            evidenceKind: 'item', quote: 'Dodici grammi', replacementList: mc.options });
    });
    await q.review.start(ref);
    const i = q.state().items[0].issues[0];
    assert.equal(i.evidence[0].verifiedAgainst, 'item');
    assert.equal(i.evidence[0].sourceId, undefined);
    assert.equal(q.state().items[0].coverage.mcOptions.checked.length, 4);
});
test('i sottotitoli contestualizzano il corpo, restano intatti dopo una proposta e invalidano solo la propria sezione', async () => {
    const d = doc('summary', [
        { tag: 'h3', text: 'Osservazioni' }, { tag: 'h4', text: 'La misura' },
        { tag: 'p', text: 'La massa misurata era 18 grammi.' },
        { tag: 'h3', text: 'Discussione' }, summary, { tag: 'h3', text: 'Domande successive' }
    ], [source]);
    const r = runtime(d, ({ batch, data, sources }) => {
        assert.deepEqual(batch.map(i => i.id), ['r2', 'r4']);
        assert.equal(batch[0].sectionHeading, 'Osservazioni\nLa misura');
        assert.equal(batch[0].text, d.items[2].text);
        assert.equal(batch[1].sectionHeading, 'Discussione');
        assert.equal(data.checkedClaims.length, 2);
        const claim = data.checkedClaims[0]; claim.status = 'problem';
        data.issues.push({ id: 'r2', field: 'text', quote: source.text, sourceId: sources[0].id,
            problem: 'La misura non coincide con quella registrata.', evidenceKind: 'source',
            replacement: source.text, claimIds: [claim.id] });
    });
    await r.review.start(ref);
    const [first, second, orphan] = r.state().items;
    assert.deepEqual(clone(first.blockIds), ['r0', 'r1', 'r2']);
    assert.deepEqual(clone(second.blockIds), ['r3', 'r4']);
    assert.deepEqual(clone(orphan.blockIds), ['r5']);
    assert.equal(orphan.structure.ok, false);
    assert.match(orphan.structure.issues[0].problem, /sottotitolo/);
    assert.equal(orphan.status, 'unchecked');
    assert.equal(r.calls.length, 1);
    const updated = r.review.applyToDocument(r.state(), 'r2', first.issues[0].id, 1, d);
    assert.deepEqual(clone(updated.document.items.map(i => [i.tag, i.chatItemId])), d.items.map(i => [i.tag, i.chatItemId]));
    assert.deepEqual(clone(updated.document.items.slice(0, 2)), d.items.slice(0, 2));
    assert.equal(updated.document.items[2].text, source.text);
    const renamed = clone(d); renamed.items[0].text = 'Metodo'; delete renamed.sources;
    assert.throws(() => r.review.applyToDocument(r.state(), 'r2', first.issues[0].id, 1, renamed));
    const synced = await r.edit(renamed);
    assert.equal(synced.items[0].version, 2); assert.equal(synced.items[0].status, 'unchecked');
    assert.deepEqual(clone(synced.items[1]), clone(second));
    await r.review.retry(ref, orphan.id);
    assert.equal(r.calls.length, 1);
});
