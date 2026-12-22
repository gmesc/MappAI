'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const accesso = require('../public/js/mappai-accesso-allievi.js');

test('Regia · il nome breve unisce grado e sezione senza alterare nomi liberi e parole', () => {
    for (const [salvato, atteso] of [
        ['1ª A', '1A'], [' 2ᵃ\u00a0b ', '2B'], ['3 A', '3A'], ['4ª', '4'], ['1a', '1A'],
        ['2B', '2B'], ['3ª AB', '3AB'], ['Laboratorio libero', 'Laboratorio libero'],
        ['2ª A1', '2A1'], ['2ª É', '2É'], ['1a A', '1A'], ['2ª Blu', '2ª Blu'], ['3ª Rosa', '3ª Rosa'],
        ['2ª media', '2ª media'], ['Scienze 1ª A', 'Scienze 1ª A'], ['Nord 2 A', 'Nord 2 A']
    ]) {
        assert.equal(accesso.nomeClasse(salvato), atteso);
        assert.equal(accesso.nomeClasse(atteso), atteso);
    }
});

test('Regia · il registro distingue le omonime anche quando cambia solo la grafia', () => {
    const classi = [{ id:'a', name:'1ª A', sede:'Nord', year:'2026/27' },
        { id:'b', name:'1A', sede:'Sud', year:'2026-2027' }, { id:'c', name:'2ª B', sede:'Sud' }];
    const prima = JSON.stringify(classi);
    assert.deepEqual(classi.map(c => accesso.etichettaClasse(c, classi)),
        ['1A · Nord · 2026-2027', '1A · Sud · 2026-2027', '2B']);
    assert.equal(JSON.stringify(classi), prima);
});

test('Regia · due classi con nome breve, sede e anno uguali restano distinguibili', () => {
    const lista = [{ id:'a', name:'1ª A', sede:'Nord', year:'2026/27' },
        { id:'b', name:'1A', sede:'Nord', year:'2026-2027' }];
    assert.notEqual(accesso.etichettaClasse(lista[0], lista), accesso.etichettaClasse(lista[1], lista));
    assert.equal(accesso.etichettaClasse({ ...lista[0] }, lista), accesso.etichettaClasse(lista[0], lista));
});

test('Consumi AI distingue i nomi storici e non attribuisce a una sede i totali di più classi', async () => {
    let pagina;
    const classi = [{id:'a', name:'2B', sede:'Nord'}, {id:'b', name:'2B', sede:'Sud'}];
    const window = {
        MappAIAccesso:accesso, MappAIClasses:{ list:()=>classi },
        MappAIModal:{ open(s) { pagina=s; return new Promise(()=>{}); } },
        MappAIUsageDash:{ misure:()=>[], riepilogo:()=>[] },
        MappAIUsageCore:{ vaultProjects:()=>[{key:'test',classe:'2ª B',label:'Acqua',nelVault:true,records:[]}] }
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/mappai-cabina.js'),'utf8'), {window});
    window.MappAICabina.apri('consumi');
    pagina.suApertura(null, s=>{ pagina=s; });
    await new Promise(setImmediate);
    const opzioni = pagina.sezioni.flatMap(s=>s.campi||[]).find(c=>c.id==='ud-ctx').opzioni;
    assert.deepEqual(Array.from(opzioni.slice(1), o=>[o.valore,o.etichetta]),
        [['cls:2B','2B · 2 classi'],['cls:2ª B','2B · Senza profilo']]);
});

test('Archivio · i pulsanti omonimi e il dettaglio identificano la stessa annualità', async () => {
    const archivedClasses = [
        { id:'prima', name:'2ª B', sede:'Nord', year:'2025/26' },
        { id:'seconda', name:'2B', sede:'Nord', year:'2025-2026' },
        { id:'terza', name:'2B', sede:'Nord', year:'2024/25' }
    ];
    const pagine = [];
    let richiesta;
    const window = {
        MappAIAccesso:accesso, MappAIFilesCore:require('../public/js/mappai-files-core.js'),
        MappAIClasses:{ list:()=>[], data:{ archivedClasses } },
        electronAPI:{
            fineAnno:async r=>{
                richiesta = r;
                return {ok:true, anno:{...archivedClasses.find(c=>c.id===r.classId)}, progetti:[]};
            },
            studySessionsList:async()=>({success:true,rows:[]})
        },
        MappAIModal:{async open(s){
            pagine.push(s);
            if (pagine.length === 2) return {azione:s.sezioni[0].azioni[1].id};
        }}
    };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/mappai-cabina.js'),'utf8'), {window});
    window.MappAICabina.apri('classi');
    pagine[0].suAzione({azione:'anno-archivio'});
    await new Promise(setImmediate);
    assert.deepEqual(Array.from(pagine[1].sezioni[0].azioni, a=>a.etichetta), ['2B · Nord (1)','2B · Nord (2)']);
    assert.equal(pagine[1].sezioni[1].azioni[0].etichetta,'2B · Nord');
    assert.equal(richiesta.classId,'seconda');
    assert.equal(pagine[2].titolo,'2025-2026 · 2B · Nord (2)');
});

test('Regia · LIVE compatta soltanto il nome della classe e conserva il titolo del progetto', () => {
    const html = accesso.html({ progetto:'L’acqua in 1ª A', classe:'1ª A', modo:'singolo', emoji:[] });
    assert.match(html, /class="ma-classe">1A</);
    assert.match(html, /class="ma-progetto">L’acqua in 1ª A</);
});
