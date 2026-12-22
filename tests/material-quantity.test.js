'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { quantityRuntime: setup, quantityQuestions: questions, copy } = require('./fixtures/material-resume-p3/casi.cjs');
async function generate(h, entry, type = 'mc', options = {}) {
    if (entry === 'single') {
        const result = await h.w.MappAIPipeline.generaSet({tipo: type, quantita: 2, ...options});
        return {result, generation: copy(result.generation)};
    }
    const manifest = await h.batch({types:[type], ...options});
    return {manifest, generation: manifest.review.drafts.B[type+'-auto']?.generation || manifest.steps.B.quantities?.[type+'-auto']};
}
for (const entry of ['single','pipeline']) {
    for (const provider of ['google','infomaniak']) for (const type of ['mc','open','flashcards']) {
        test(`0146 ${entry}/${provider}/${type}: ramo vuoto, 6 richiesti e 4 prodotti`, async () => {
            const h=setup({provider}), {generation:g}=await generate(h,entry,type);
            assert.partialDeepStrictEqual(g,{requested:6,produced:4,missing:2,excess:0});
            assert.deepEqual(g.breakdown.branches.map(b=>[b.id,b.requested,b.produced,b.missing]),[['a',2,2,0],['b',2,0,2],['c',2,2,0]]);
            assert.deepEqual(g.breakdown.branches[1].reasons,['ramo-vuoto']);
            assert.equal(h.log.transports.length,2);
            if (entry==='single') {
                const items=type==='open'?h.log.open.at(-1).items:h.state.db.studySets[0].items;
                const expected=[...questions.a.slice(0,2),...questions.c.slice(0,2)];
                assert.deepEqual(copy(items).map(x=>x.q || x.question || x.front).sort(),
                    expected.map(q=>type==='open'?'Spiega: '+q:q).sort(), 'solo i quattro materiali prodotti');
                const printed=type==='open'?h.log.open:type==='mc'?h.log.quiz:h.log.flash;
                assert.equal(printed.at(-1).items.length,4,'nessun item fittizio nel foglio');
            }
            if (entry==='pipeline') assert.equal(h.log.g2Items[0].length,4, 'G2 riceve solo i quattro materiali presenti');
            assert.ok(h.log.toasts.some(t=>/richieste 6, prodotte 4, mancanti 2/.test(t.message)));
        });
    }
    test(`0146 ${entry}: scelta intenzionale di una sola area`, async () => {
        const h=setup(), {generation:g}=await generate(h,entry,'mc',{area:'a'});
        assert.partialDeepStrictEqual(g,{requested:2,produced:2,missing:0,excess:0});
        assert.deepEqual(g.breakdown.branches.map(b=>b.id),['a']);
        assert.equal(h.log.transports.length,1);
    });
    test(`0146 ${entry}: eccedenze non compensano altro ramo, etichette AI non decidono l'origine`, async () => {
        const h=setup({amounts:{a:3,c:1}});
        h.state.db.nodes=h.state.db.nodes.filter(n=>n.id!=='b');
        const call=h.w.generateDynamicQuiz;
        h.w.generateDynamicQuiz=async args=>(await call(args)).map(x=>({...x,ramo:'Area inventata'}));
        const {generation:g}=await generate(h,entry);
        assert.partialDeepStrictEqual(g,{requested:4,produced:4,missing:1,excess:1});
        assert.deepEqual(g.breakdown.branches.map(b=>[b.id,b.produced,b.missing,b.excess]),[['a',3,0,1],['c',1,1,0]]);
        assert.ok(h.log.toasts.some(t=>/In più su altre aree: 1/.test(t.message)));
    });
    test(`0146 ${entry}: duplicati scartati, cause ignote e quantità richieste intatte`, async () => {
        const item={q:questions.a[0],options:['Uno','Due','Tre'],correct:'Uno'};
        const h=setup({responses:{'mc:a':[item,item],'mc:c':[]}});
        const {generation:g}=await generate(h,entry);
        assert.partialDeepStrictEqual(g,{requested:6,produced:1,missing:5});
        assert.deepEqual(g.breakdown.branches[0].reasons,['duplicato']);
        assert.deepEqual(g.breakdown.branches[2].reasons,['sconosciuto']);
    });
    test(`0146 ${entry}: scarto strutturale osservato nelle aperte`, async () => {
        const h=setup({responses:{'open:a':[{}, {domanda:'Come funziona la fotosintesi?',traccia:'Descrive il processo.',livello:'base'}]}});
        const {generation:g}=await generate(h,entry,'open');
        assert.partialDeepStrictEqual(g,{requested:6,produced:3,missing:3});
        assert.deepEqual(g.breakdown.branches[0].reasons,['scarto-strutturale']);
        assert.equal(h.log.transports.length,2);
    });
    test(`0146 ${entry}: risposta assente distinta da un ramo vuoto`, async () => {
        const h=setup({responses:{'open:a':[]}});
        const {generation:g}=await generate(h,entry,'open');
        assert.deepEqual(g.breakdown.branches[0].reasons,['risposta-assente']);
        assert.deepEqual(g.breakdown.branches[1].reasons,['ramo-vuoto']);
        assert.equal(h.log.transports.length,2);
    });
    test(`0146 ${entry}: tutto vuoto, nessun invio e conteggio conservato senza item fittizi`, async () => {
        const h=setup({empty:['a','b','c']}), data=await generate(h,entry);
        assert.partialDeepStrictEqual(data.generation,{requested:6,produced:0,missing:6});
        assert.equal(h.log.transports.length,0);
        assert.equal(h.log.calls.judge,entry==='single'?0:1);
        if(entry==='pipeline') assert.deepEqual(h.log.g2Items,[[]]);
        assert.equal(h.state.db.studySets.length,0);
        if (entry==='single') assert.equal(data.result.ok,false);
        else {
            assert.equal(data.manifest.steps.B.status,'done');
            assert.equal(data.manifest.review.drafts.B['mc-auto'],undefined);
            assert.deepEqual(h.disk().steps.B.quantities['mc-auto'],data.generation);
        }
    });
}
test('0146: quantità, angoli e categorie per tipo restano distinti', async () => {
    const h=setup(), m=await h.batch({types:['mc','open','flashcards'],perBranch:2,
        perTipo:{mc:1,open:2,flashcards:3},multi:['mc','open'],angoli:['causa','confronto'],
        angoliPerTipo:{mc:['causa','confronto'],open:['confronto']},
        catPerTipo:{mc:['a','c'],open:['a'],flashcards:['c']}},true);
    const drafts=m.review.drafts.B;
    assert.deepEqual(Object.keys(drafts).sort(),['flashcards-auto','mc-causa','mc-confronto','open-confronto']);
    for (const key of ['mc-causa','mc-confronto']) {
        assert.equal(drafts[key].generation.requested,2);
        assert.deepEqual(drafts[key].generation.breakdown.branches.map(b=>b.id),['a','c']);
    }
    assert.equal(drafts['open-confronto'].generation.requested,2);
    assert.equal(drafts['flashcards-auto'].generation.requested,3);
    assert.equal(h.log.transports.length,6);
});
for (const historical of [false,true,'absent']) {
    test(`0146: ripresa riusa bozza e quantità salvata; storico=${historical}`, async () => {
        const h=setup({responses:{'open:a':[],'open:c':[]}});
        let m=await h.batch({types:['mc','open']});
        assert.equal(m.steps.B.status,'failed');
        if (historical==='absent') delete m.review.drafts.B['mc-auto'].generation;
        else if (historical) m.review.drafts.B['mc-auto'].generation={requested:4,produced:4};
        const original=copy(m.review.drafts.B['mc-auto'].generation || null), calls=h.log.calls.mc;
        m.review.drafts.B['mc-auto'].items.pop(); // una successiva esclusione non riscrive la generazione
        m=await h.run(m);
        const g=m.review.drafts.B['mc-auto'].generation;
        assert.equal(h.log.calls.mc,calls);
        assert.equal(m.review.drafts.B['mc-auto'].items.length,3);
        if (!historical) assert.deepEqual(g,original);
        else {
            assert.equal(g.breakdown.status,'unknown');
            assert.equal(g.breakdown.branches,null);
            assert.equal(g.missing,null);
            assert.equal(g.requested,historical==='absent'?null:4);
            assert.equal(g.produced,historical==='absent'?null:4);
            assert.ok(h.log.toasts.some(t=>/quantità iniziali per area non sono state registrate/.test(t.message)));
        }
    });
}
test('0146: la sintesi resta fuori dai conteggi delle domande', async () => {
    const h=setup(); let m=await h.fresh({quiz:{types:['mc'],perBranch:2},synthesis:{audio:false}});
    m=await h.approveMap(m); m=await h.run(m);
    assert.equal(m.review.drafts.D.generation,undefined);
    const g=copy(m.review.drafts.B['mc-auto'].generation);
    const approved=await h.approveMaterials(m,false);
    assert.deepEqual(approved.review.drafts.B['mc-auto'].generation,g);
    assert.equal(h.log.calls.mc,2);
});
test('0146: rami con la stessa etichetta restano distinti per identità', async () => {
    const h=setup(); h.state.db.nodes=h.state.db.nodes.filter(n=>n.id!=='b');
    h.state.db.nodes.filter(n=>n.level===1).forEach(n=>n.label='Stesso titolo');
    let call=0;
    h.w.generateDynamicQuiz=async()=>[...questions[call++?'c':'a']].slice(0,2).map(q=>({q,options:['Uno','Due'],correct:'Uno'}));
    const {generation:g}=await generate(h,'single');
    assert.deepEqual(g.breakdown.branches.map(b=>[b.id,b.produced]),[['a',2],['c',2]]);
});

test('0146 pipeline: selezione intenzionale di due categorie, richieste 4', async () => {
    const h=setup(), m=await h.batch({catPerTipo:{mc:['a','c']}},true);
    assert.partialDeepStrictEqual(m.review.drafts.B['mc-auto'].generation,{requested:4,produced:4,missing:0});
    assert.equal(h.log.transports.length,2);
});
for (const entry of ['single','pipeline']) {
    test(`0146 ${entry}: oggetto invece di elenco, scarto strutturale osservato`, async () => {
        const h=setup({responses:{'open:a':{testo:'Non è un elenco di domande.'}}});
        const data=await generate(h,entry,'open');
        assert.deepEqual(data.generation.breakdown.branches[0].reasons,['scarto-strutturale']);
    });
    test(`0146 ${entry}: testo vuoto non recuperabile, errore esistente senza ritenti`, async () => {
        const h=setup({responses:{'open:a':''}});
        if(entry==='single') {
            const result=await h.w.MappAIPipeline.generaSet({tipo:'open',quantita:2});
            assert.equal(result.ok,false);
            assert.ok(result.errore);
        } else assert.equal((await h.batch({types:['open']})).steps.B.status,'failed');
        assert.equal(h.log.transports.length,1);
        assert.equal(h.log.calls.judge,0);
    });
}

for (const reviewed of [false,true]) {
    test(`0146 R1: formato assegnato a un ramo vuoto non ferma gli altri; revisione=${reviewed}`, async () => {
        const h=setup({g2Pulito:false});
        const quiz=reviewed
            ? {types:['mc','flashcards'],catPerTipo:{mc:['a','c'],flashcards:['b']}}
            : {types:['mc','open','flashcards'],catPerTipo:{mc:['a'],open:['b'],flashcards:['c']}};
        const m=reviewed ? await h.batch(quiz,true) : await h.legacyBatch(quiz);
        assert.equal(m.steps.B.status,'done');
        assert.deepEqual(h.log.transports.map(t=>t.type),reviewed?['mc','mc']:['mc','flashcards']);
        assert.equal(h.log.calls.judge,reviewed?1:0);
        const calls=copy(h.log.calls);
        await h.run(m);
        assert.deepEqual(h.log.calls,calls,'la ripresa non ripete i generatori');
    });
}

for (const entry of ['single','pipeline']) {
    test(`0146 ${entry}: una copia fra formati resta di causa duplicato`, async () => {
        const h=setup({responses:{'open:a':[
            {domanda:questions.a[0],traccia:'Traccia',livello:'base'},
            {domanda:'Descrivi le reazioni chimiche nelle foglie.',traccia:'Traccia',livello:'base'}]}});
        let g;
        if(entry==='single') {
            await generate(h,entry,'mc');
            g=(await generate(h,entry,'open')).generation;
        } else g=(await h.batch({types:['mc','open']})).review.drafts.B['open-auto'].generation;
        assert.deepEqual(g.breakdown.branches[0].reasons,['duplicato']);
        assert.equal(g.breakdown.branches[0].produced,1);
        assert.equal(g.requested,6);
    });
    test(`0146 ${entry}: elenco flashcard vuoto, risposta assente`, async () => {
        const h=setup({responses:{'flashcards:a':[]}});
        const {generation:g}=await generate(h,entry,'flashcards');
        assert.partialDeepStrictEqual(g,{requested:6,produced:2,missing:4});
        assert.deepEqual(g.breakdown.branches[0].reasons,['risposta-assente']);
    });
}
test('0146: avviso storico una sola volta e registro senza residui alla ripresa', async () => {
    const responses={'open:a':[],'open:c':[]}, h=setup({responses});
    let m=await h.batch({types:['mc','open']});
    m.review.drafts.B['mc-auto'].generation={requested:4,produced:4};
    m.steps.B.quantities.obsoleto={requested:999};
    delete responses['open:a']; delete responses['open:c'];
    h.log.toasts.length=0;
    m=await h.run(m);
    assert.equal(m.review.final.stage,'done');
    assert.equal(h.log.toasts.filter(t=>/quantità iniziali per area/.test(t.message)).length,1);
    assert.deepEqual(Object.keys(m.steps.B.quantities).sort(),['mc-auto','open-auto']);
    assert.equal(m.steps.B.quantities['mc-auto'].breakdown.status,'unknown');
    assert.equal(m.steps.B.quantities['open-auto'].produced,4);
});

for (const automatic of [false,true]) {
    test(`0146 v3: consegna con formato vuoto, approvazione automatica=${automatic}`, async () => {
        const h=setup({g2Pulito:automatic});
        let m=await h.batch({types:['mc','flashcards'],catPerTipo:{mc:['a','c'],flashcards:['b']}},true);
        if(!automatic) { m=await h.approveMaterials(m,false); m=await h.run(m); }
        assert.equal(m.review.final.stage,'done',h.log.errors.join('\n'));
        assert.equal(h.log.calls.mc,2); assert.equal(h.log.calls.flash,0); assert.equal(h.log.calls.judge,1);
        assert.equal(h.state.db.studySets.length,1);
        assert.equal(h.state.db.studySets[0].items.length,4);
        const calls=copy(h.log.calls), writes=h.log.writes.length;
        await h.run(m);
        assert.deepEqual(h.log.calls,calls);
        assert.equal(h.log.writes.filter(w=>w.relPath.startsWith('Materiale Studio/')).length,1);
        assert.ok(h.log.writes.length>=writes);
    });
}

for (const automatic of [false,true]) {
    test(`0146 v3: tutti i formati vuoti, approvazione automatica=${automatic}`, async () => {
        const h=setup({empty:['a','b','c'],g2Pulito:automatic});
        let m=await h.batch({types:['mc','open','flashcards']});
        if(!automatic) { m=await h.approveMaterials(m,false); m=await h.run(m); }
        assert.equal(m.review.final.stage,'done',h.log.errors.join('\n'));
        assert.equal(h.log.transports.length,0); assert.deepEqual(h.log.g2Items,[[]]);
        assert.equal(h.log.writes.filter(w=>w.relPath.startsWith('Materiale Studio/')).length,0);
        assert.deepEqual(Object.keys(m.review.drafts.B),[]); assert.equal(h.state.db.studySets.length,0);
        for(const g of Object.values(m.steps.B.quantities)) assert.partialDeepStrictEqual(g,{requested:6,produced:0,missing:6});
        const calls=copy(h.log.calls); await h.run(m); assert.deepEqual(h.log.calls,calls);
    });
}
const invalidEmptyProofs = {
    'registro assente': m=>{delete m.steps.B.quantities;},
    'voce assente': m=>{delete m.steps.B.quantities['flashcards-auto'];},
    'storico sconosciuto': (m,g)=>{g.breakdown.status='unknown';},
    'versione ignota': (m,g)=>{g.breakdown.version=2;},
    'tipo diverso': (m,g)=>{g.breakdown.type='open';},
    'angolo diverso': (m,g)=>{g.breakdown.angle='causa';},
    'area diversa': (m,g)=>{g.breakdown.branches[0].id='a';},
    'area mancante': (m,g)=>{g.breakdown.branches=[];},
    'area ripetuta': (m,g)=>{g.breakdown.branches.push(copy(g.breakdown.branches[0]));},
    'totale incoerente': (m,g)=>{g.requested=1;},
    'conteggio negativo': (m,g)=>{g.produced=-1;},
    'conteggio frazionario': (m,g)=>{g.produced=0.5;},
    'conteggio testuale': (m,g)=>{g.produced='0';},
    'mancanti incoerenti': (m,g)=>{g.breakdown.branches[0].missing=0;},
    'quantità diversa': (m,g)=>{g.requested=g.missing=g.breakdown.branches[0].requested=g.breakdown.branches[0].missing=3;},
    'motivo non vuoto': (m,g)=>{g.breakdown.branches[0].reasons=['risposta-assente'];},
    'motivo assente': (m,g)=>{delete g.breakdown.branches[0].reasons;},
    'motivo contraddittorio': (m,g)=>{g.breakdown.branches[0].reasons.push('duplicato');},
    'item presente': m=>{m.review.final.items.push({id:'lost',kind:'flashcard',question:'Domanda?',answer:'Risposta.',draftKey:'flashcards-auto'});},
    'item senza origine': m=>{m.review.final.items.push({id:'lost',kind:'flashcard',question:'Domanda?',answer:'Risposta.'});},
};
for(const [name,alter] of Object.entries(invalidEmptyProofs)) {
    test('0146 v3: conserva errore bozza mancante, '+name, async () => {
        const h=setup({g2Pulito:false});
        let m=await h.batch({types:['mc','flashcards'],catPerTipo:{mc:['a','c'],flashcards:['b']}},true);
        m=await h.approveMaterials(m,false);
        alter(m,m.steps.B.quantities['flashcards-auto']);
        const calls=copy(h.log.calls); m=await h.run(m);
        assert.equal(m.review.final.stage,'finalizing');
        assert.ok(h.log.errors.some(x=>x.includes('Bozza mancante: flashcards-auto')),h.log.errors.join('\n'));
        assert.deepEqual(h.log.calls,calls); assert.equal(h.log.flash.length,0);
        assert.equal(m.review.drafts.B['flashcards-auto'],undefined);
    });
}
test('0146 v3: una bozza realmente persa non viene saltata', async () => {
    const h=setup({g2Pulito:false}); let m=await h.batch({types:['mc']});
    m=await h.approveMaterials(m,false); delete m.review.drafts.B['mc-auto'];
    const calls=copy(h.log.calls); m=await h.run(m);
    assert.equal(m.review.final.stage,'finalizing');
    assert.ok(h.log.errors.some(x=>x.includes('Bozza mancante: mc-auto')));
    assert.deepEqual(h.log.calls,calls); assert.equal(h.state.db.studySets.length,0);
});

test('0146 v3: elenco dei materiali assente fermato dalla validazione esistente', async () => {
    const h=setup({g2Pulito:false}); let m=await h.batch({types:['mc']});
    m=await h.approveMaterials(m,false); delete m.review.final.items;
    const calls=copy(h.log.calls); m=await h.run(m);
    assert.equal(m.review.final.stage,'approved'); assert.equal(h.log.errors.length,1);
    assert.deepEqual(h.log.calls,calls); assert.equal(h.state.db.studySets.length,0);
});
