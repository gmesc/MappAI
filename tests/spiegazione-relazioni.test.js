const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Review = require('../public/js/mappai-review-core');
const Editor = require('../public/js/mappai-link-editor-core');
// Come nel collaudo di review-store, si eseguono i due gestori IPC del
// progetto. Percorsi temporanei isolati, mai l'archivio del profilo reale.
const vm = require('node:vm');
function gestori(radice) {
    const codice = fs.readFileSync(path.join(__dirname,'../main.js'),'utf8');
    const ipc = {};
    const ctx = vm.createContext({ fs, path, Buffer, console, process, crypto:require('node:crypto'),
        yaml:require('js-yaml'), ReviewStore:require('../public/js/mappai-review-store'),
        FilesCore:require('../public/js/mappai-files-core'), Confini:require('../public/js/mappai-confini-core'),
        ipcMain:{handle: (nome,fn) => {ipc[nome]=fn;}},
        _contaNodiInCartella:()=>0, app:{getPath:()=>radice},
        mappaiRootDir:()=>radice, documentsDir:()=>radice,
        shell:{trashItem:async ()=>{throw Error('Fuori dalla prova');}}
    });
    function carica(da,a,includi=true) {
        const i = codice.indexOf(da), j = codice.indexOf(a,i);
        if (i===-1 || j===-1) throw Error('Gestore assente '+da);
        vm.runInContext(codice.slice(i,j+(includi?a.length:0)),ctx);
    }
    carica('/* ── I CONFINI DEL DISCO','const ReviewStore = require(',false);
    for (const f of ['_vaultWalkMd','_vaultPruneEmptyDirs','_fmDellApp','_notaDellApp']) carica('function '+f+'(','\n}');
    for (const nome of ['save-vault','load-vault']) carica("ipcMain.handle('"+nome+"',",'\n});');
    return {
        async apri(dir) {
            const r = await ipc['load-vault']({},dir);
            if (!r.success) throw Error(r.error);
            return structuredClone(r.data);
        },
        async salva(dir,mappa) {
            const r = await ipc['save-vault']({},{folderPath:dir,mapData:structuredClone(mappa)});
            if (!r.success) throw Error(r.error);
        }
    };
}


const frase = 'Il vento trasporta i semi.\n<i>Un esempio</i> · è così? "Sì" & 2 < 3';
const esempio = () => ({
    nodes:[{id:'r0',label:'I semi in viaggio',level:0,group:0},
        {id:'a1',label:'Trasporto',level:1,group:1,parent:'r0'},
        {id:'p2',label:'Vento',level:2,group:1,parent:'a1',desc:'Aria in movimento'}],
    links:[{id:'l1',source:'r0',target:'a1',rel:'',relNone:true,isCross:false},
        {id:'l2',source:'a1',target:'p2',rel:'avviene con il',explanation:frase,isCross:false},
        {id:'l3',source:'p2',target:'r0',rel:'sposta',isCross:true,explanation:'La corrente li porta lontano.'}],
    extractionMode:'mindmap', rootNodeLabel:'I semi in viaggio', sourcesDict:{}
});
function prova(t) {
    const base=fs.mkdtempSync(path.join(os.tmpdir(),'mappai-spiegazione-'));
    t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
    const dir=path.join(base,'Cartella');
    fs.mkdirSync(dir);
    return {dir,...gestori(base)};
}
test('La spiegazione è un testo del legame anche per la revisione. I campi assenti o non testuali restano assenti',()=>{
    const db=esempio();
    const originale=Review.revision(db,[]);
    const snap=Review.semanticSnapshot(db).links.find(l=>l.id==='l2');
    assert.equal(snap.explanation,frase);
    db.links[1].explanation+='.';
    assert.notEqual(Review.revision(db,[]),originale);
    delete db.links[1].explanation;
    const prima=Review.revision(db,[]);
    for(const v of [null,{},[],false,32,'  ','']) {
        db.links[1].explanation=v;
        assert.equal(Review.revision(db,[]),prima);
    }
});

test('Leggere una mappa, cambiare la frase, salvarla e rileggerla conserva la spiegazione anche sugli archi trasversali',async t=>{
    const {dir,apri,salva}=prova(t);
    const originale=esempio();
    await salva(dir,originale);
    // Cartella ricevuta con frasi nuove anche quando lo scrittore è ancora quello storico.
    fs.writeFileSync(path.join(dir,'links.json'),JSON.stringify(originale.links));
    const db=await apri(dir);
    assert.deepEqual(db.links,originale.links);
    const prossimo=Editor.withLabel(db,Editor.reference(db.links[1]),'si deve al');
    await salva(dir,prossimo);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,'links.json'),'utf8')),prossimo.links);
    const riletto=await apri(dir);
    assert.equal(riletto.links[1].rel,'si deve al');
    assert.equal(riletto.links[1].explanation,frase);
    assert.deepEqual(riletto.links,prossimo.links);
    assert.equal(riletto.nodes.find(n=>n.id==='p2').desc,'Aria in movimento');
    assert.deepEqual(riletto.sourcesDict,{});
});

test('Le vecchie mappe non acquistano campi. Un testo arbitrario non diventa una giustificazione di un ponte',async t=>{
    const {dir,apri,salva}=prova(t);
    const db=esempio();
    delete db.links[1].explanation;
    db.links[2].explanation={testo:'oggetto'};
    db.links[1].justification='altro campo';
    await salva(dir,db);
    const stato=await apri(dir);
    assert.ok(stato.links.every(l=>!('explanation' in l)));
    assert.ok(stato.links.every(l=>!('justification' in l)));
    assert.equal(stato.links[0].rel,'');
    assert.equal(stato.links[0].relNone,true);
    assert.equal(stato.links[2].isCross,true);
});

test('Una correzione in revisione cambia solo le parole del collegamento',()=>{
    const db=esempio(), l=db.links[1];
    const r=Review.createReview({db,report:{checkStatus:'completed'}});
    const modificata=Editor.decision(r,db,Editor.reference(l),'dipende dal');
    const esito=Review.beginApproval(modificata,db);
    assert.equal(esito.ok,true);
    assert.equal(esito.db.links[1].rel,'dipende dal');
    assert.equal(esito.db.links[1].explanation,frase);
    assert.equal(esito.review.approvedSnapshot.links.find(l=>l.id==='l2').explanation,frase);
});

// Prova facoltativa con una copia sintetica prodotta da Studente. La
// sorgente resta intatta. Si lavora solo su un duplicato dei file previsti.
if (process.env.MAPPAI_CARTELLA_SINTETICA) test('Da Studente a Docente e ritorno su disco',async t=>{
    const {dir,apri,salva}=prova(t);
    const sorgente=process.env.MAPPAI_CARTELLA_SINTETICA;
    fs.mkdirSync(path.join(dir,'Nodi'));
    for (const rel of ['index.yaml','links.json',...fs.readdirSync(path.join(sorgente,'Nodi')).map(n=>'Nodi/'+n)]) {
        assert.match(rel,/^(?:index\.yaml|links\.json|Nodi\/(?:r0|[ap][1-9]\d*)\.md)$/);
        const f=path.join(sorgente,rel);
        assert.ok(fs.lstatSync(f).isFile());
        fs.copyFileSync(f,path.join(dir,rel));
    }
    const raw=JSON.parse(fs.readFileSync(path.join(dir,'links.json'),'utf8'));
    const data=await apri(dir);
    assert.ok(data.nodes.length>=4 && data.links.some(l=>l.explanation));
    assert.deepEqual(data.links,raw);
    assert.deepEqual(data.sourcesDict,{});
    assert.ok(data.nodes.every(n=>!n.images && !n.chunks.length));
    assert.ok(data.nodes.some(n=>!n.parent && n.level==null));
    assert.ok(data.nodes.some(n=>n.level===0 && n.label===data.rootNodeLabel));
    const prima=data.links.find(l=>l.explanation);
    const dopo=Editor.withLabel(data,Editor.reference(prima),'cambiato in Docente');
    await salva(dir,dopo);
    const mappa=await apri(dir);
    assert.deepEqual(mappa.links,dopo.links);
    for (const n of data.nodes) {
        const r=mappa.nodes.find(v=>v.id===n.id);
        assert.equal(r.label,n.label);
        assert.equal(r.level,n.level);
        assert.equal(r.parent,n.parent);
        if (n.desc) assert.equal(r.desc,n.desc);
    }
    assert.deepEqual(mappa.customColors,data.customColors);
    if(process.env.MAPPAI_RISULTATO_SINTETICO)
        fs.writeFileSync(process.env.MAPPAI_RISULTATO_SINTETICO,JSON.stringify(data),{flag:'wx'});
});
