const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../public/js/mappai-files-core.js');
const N = require('../public/js/mappai-nome-cartella-core.js');
const A = require('../public/js/mappai-fine-anno-core.js');
const T = require('../public/js/mappai-teach-core.js');
const classe = { id: 'nord', name: '2B', sede: 'Nord', year: '2025/26' };
const dati = { classe, materia: 'Scienze', titolo: 'Acqua' };
const progetto = F.datiProgetto(dati);
const percorso = (p, elenco = []) => F.percorsoProgetto(p, elenco, N.nomeLibero).join('/');

test('recenti da disco per ID, senza cache legacy, percorsi assoluti o ID ambigui', () => {
  const a = { progetto, projectId: 'proj_1790000000001', folderName: 'Acqua', fullPath: '/R/Progetti/2025-2026/Acqua' };
  const b = { ...a, projectId: 'proj_1790000000002', progetto: { ...progetto, anno: '2026-2027' } };
  const vecchie = [{ id: 'proj_1790000000003', vault: 'Storico' }, { id: a.projectId, vault: 'Prima', grade: '2' }];
  const righe = T.indiceAnnuale([a,b], vecchie, F);
  assert.deepEqual(righe.map(r => r.cartella), ['Progetti/2025-2026/Acqua','Progetti/2026-2027/Acqua']);
  assert.equal(righe[0].clsId, 'nord');
  assert.equal(righe[0].grade, '2');
  assert.deepEqual(T.indiceAnnuale([a,a,b], [], F).map(r => r.id), [b.projectId]);
  assert.deepEqual(T.indiceAnnuale([], vecchie, F), []);
});

test('una forma su disco anche al cambio di secolo, anno della classe prioritario', () => {
  for (const anno of ['2099/00', '2099/2100', '2099-2100']) {
    assert.equal(F.annoProgetto(anno), '2099-2100');
    assert.equal(A.annoScolastico(anno), '2099-2100');
  }
  for (const anno of ['2025', '2025/27', '2025-26', '2025/1926', '9999/00', '../2025-2026'])
    assert.throws(() => F.annoProgetto(anno), /anno-non-valido/);
  assert.equal(percorso(F.datiProgetto({ ...dati, anno: '2030/31' })), '2025-2026/Scienze · 2B · Nord · Acqua');
  assert.equal(percorso(F.datiProgetto({ ...dati, classe: { ...classe, sede: '' } })), '2025-2026/Scienze · 2B · Acqua');
});

test('il nome breve resta integro, i suffissi si contano solo nello stesso anno', () => {
  const p = F.datiProgetto({ ...dati, titolo: 'Caffè · tè / latte' });
  const nome = 'Scienze · 2B · Nord · Caffè · tè latte';
  const omonimo = { folderName: nome.toUpperCase().normalize('NFD'), progetto: p };
  assert.equal(percorso(p, [omonimo]), '2025-2026/' + nome + ' · 02');
  assert.equal(p.titolo, 'Caffè · tè / latte');
  assert.equal(percorso({ ...p, anno: '2026-2027' }, [omonimo]), '2026-2027/' + nome);
  const lungo = F.datiProgetto({ ...dati, materia: 'à'.repeat(400), titolo: '🌊'.repeat(250) });
  assert.ok(Buffer.byteLength(F.nomeProgetto(lungo)) <= 230);
  assert.ok(F.nomeProgetto(lungo).endsWith('🌊'));
  assert.equal(lungo.titolo, '🌊'.repeat(250));
});

test('generico e individuale senza cartelle con il nome del destinatario', () => {
  const base = { titolo: 'Racconto', anno: '2026/27' };
  assert.equal(percorso(F.datiProgetto(base)), '2026-2027/Senza materia · Senza classe · Racconto');
  const p = F.datiProgetto({ ...base, classe, allievo: 'Profilo fittizio' });
  assert.equal(percorso(p), '2026-2027/Senza materia · Individuale · Racconto');
  assert.equal(p.destinatario, 'Profilo fittizio');
  assert.equal(p.classDir, '');
  assert.throws(() => F.verificaProgetto({ ...p, tipo: 'classe' }, p.anno));
  assert.throws(() => F.verificaProgetto(p, '2025-2026'));
  assert.throws(() => F.verificaProgetto({ ...p, versione: 2 }, p.anno));
  assert.throws(() => F.datiProgetto({ ...dati, classe: { ...classe, id: '' } }));
});

test('identità del profilo distinta dal nome, dal progetto e dalla classe', () => {
  const profiloId = '6575d58a-2f2b-4e77-91de-341c9ab328d4';
  const dati = { anno: '2026-2027', titolo: 'Luce', allievo: 'Ada' };
  const prima = F.datiProgetto(dati);
  const dopo = F.datiProgetto({ ...dati, allievo: 'Adele', profiloId });
  assert.equal(F.nomeProgetto(prima), F.nomeProgetto(dopo));
  assert.equal(F.verificaProgetto(dopo, dopo.anno).profiloId, profiloId);
  assert.equal(Object.hasOwn(F.verificaProgetto(prima, prima.anno), 'profiloId'), false);
  for (const invalido of [null, '', 'Ada', 'proj_1790000000001', 42, [profiloId]]) {
    assert.throws(() => F.verificaProgetto({ ...dopo, profiloId: invalido }, dopo.anno), /profilo-id/);
  }
  assert.throws(() => F.datiProgetto({ ...dati, allievo: '', profiloId }), /profilo-id/);
  assert.throws(() => F.verificaProgetto({ ...progetto, profiloId }, progetto.anno), /profilo-id/);
});

test('archivio per ID e anno anche dopo rinomina esterna e a parità di etichette', () => {
  const altra = { ...classe, id: 'altra' };
  const v = { progetto, folderName: 'Nuovo nome', projectId: 'proj_1790000000001' };
  const lista = [v, { ...v, progetto: F.datiProgetto({ ...dati, classe: altra }), projectId: 'proj_1790000000002' }];
  const piano = A.pianoArchivio([classe, altra], classe.id, classe.year, lista);
  assert.deepEqual(piano.projectIds, [v.projectId]);
  assert.throws(() => A.pianoArchivio([classe], classe.id, '2026/27', lista), /anno-classe/);
  assert.throws(() => A.pianoArchivio([classe], classe.id, classe.year, [v, v]), /identita/);
  const futura = { id: 'futura', previousId: classe.id, name: '3B', sede: 'Nord', year: '2026/27' };
  assert.equal(percorso(F.datiProgetto({ ...dati, classe: futura })), '2026-2027/Scienze · 3B · Nord · Acqua');
});

// Handler reali, cartelle temporanee e nessun avvio della finestra Electron.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = require.resolve('../main.js');
const carica = require('node:module').createRequire(main);
const codice = new vm.Script(fs.readFileSync(main,'utf8'), { filename:main });
async function ambiente(t, cp = fs.promises.cp) {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'mappai-anno-'));
  t.after(() => fs.rmSync(home,{recursive:true,force:true}));
  const src = path.join(home,'Esterno'), handlers = {}, aperti = [];
  fs.mkdirSync(src);
  const scrivi = (file, testo) => fs.writeFileSync(path.join(src,file), testo);
  scrivi('index.yaml','extractionMode: mindmap\nrootNodeLabel: Acqua\n');
  scrivi('fonte.pdf','PDF fittizio');
  const electron = {
    app:{isPackaged:true,getPath:()=>home,on(){},whenReady:()=>({then(){}})},
    ipcMain:{handle:(nome,fn)=>{ handlers[nome]=fn; },on(){}},
    dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[src]})},
    shell:{openPath:async(dir)=>{aperti.push(dir);return '';}}
  };
  const disco = {...fs,promises:{...fs.promises,cp}};
  const ctx = {require:m=>m==='electron'?electron:m==='fs'?disco:carica(m),
    __dirname:path.dirname(main), __filename:main, Buffer, URL, setTimeout, clearTimeout,
    process:{on(){},pid:process.pid,platform:process.platform,env:{}},console:{warn(){},error(){},log(){}}};
  codice.runInNewContext(ctx);
  const ipc = (nome,dati)=>handlers[nome]({},dati);
  const base = ctx.preparaProgetti();
  const p = F.datiProgetto({anno:'2025/26',titolo:'Acqua'});
  const info = ()=>ipc('import-vault-info',{src});
  const piano = async()=>({src,progetto:p,projectId:'proj_1790000000001',nome:F.nomeProgetto(p),impronta:(await info()).impronta});
  const importa = o=>ipc('import-vault-copy',o);
  return {src,scrivi,ctx,ipc,base,p,info,piano,importa,aperti};
}

test('solo la selezione manuale ammette il vault, verifica anche allegati, collegamenti e indice', async t=>{
  const {src,scrivi,ipc,base,info,piano,importa} = await ambiente(t);
  assert.equal((await info()).ok,false);
  await ipc('pick-folder');
  const o = await piano();
  assert.ok(o.impronta);
  scrivi('fonte.pdf','Modifica dopo la conferma');
  assert.match((await importa(o)).error,/cambiata/);
  fs.symlinkSync(base,path.join(src,'esterno'),'dir');
  assert.match((await info()).error,/collegamento/);
  fs.unlinkSync(path.join(src,'esterno'));
  scrivi('index.yaml','[illeggibile');
  assert.equal((await info()).ok,false);
  assert.deepEqual(fs.readdirSync(base),[]);
});

test('spazio esaurito a metà copia, originale integro e nessun progetto parziale',async t=>{
  let copie = 0;
  const {ipc,base,src,piano,importa} = await ambiente(t,async(...args)=>{
    if (++copie === 2) throw new Error('ENOSPC');
    return fs.promises.cp(...args);
  });
  await ipc('pick-folder');
  assert.match((await importa(await piano())).error,/ENOSPC/);
  assert.deepEqual(fs.readdirSync(base),[]);
  assert.equal(fs.readFileSync(path.join(src,'fonte.pdf'),'utf8'),'PDF fittizio');
});

test('import simultanei, ripresa G2, rinomina interrotta e isolamento degli ID duplicati',async t=>{
  const {ipc,base,src,scrivi,piano,importa,ctx,p} = await ambiente(t);
  const originale = JSON.stringify({vaultPath:src,projectId:'proj_1790000000055',fase:'G2'});
  scrivi('pipeline.json',originale);
  await ipc('pick-folder');
  const o = await piano();
  const [r,bis] = await Promise.all([importa(o),importa(o)]);
  assert.equal(r.ok,true,r.error);
  assert.equal(bis.ok,false);
  const leggi = dir=>fs.readFileSync(path.join(dir,'pipeline.json'),'utf8');
  assert.equal(leggi(src),originale);
  assert.equal(JSON.parse(leggi(r.folderPath)).vaultPath,r.folderPath);
  const nuovo = {...p,titolo:'Acqua dolce'};
  const dir = path.join(base,percorso(nuovo));
  fs.writeFileSync(path.join(base,'.spostamento.json'),JSON.stringify({
    da:percorso(p),a:percorso(nuovo),id:o.projectId,progetto:nuovo
  }));
  fs.renameSync(r.folderPath,dir);
  ctx.completaSpostamento(base);
  ctx.completaSpostamento(base);
  assert.equal(JSON.parse(leggi(dir)).vaultPath,dir);
  assert.equal((await ipc('get-all-vaults'))[0].progetto.titolo,nuovo.titolo);
  fs.cpSync(dir,r.folderPath,{recursive:true});
  assert.equal((await ipc('get-all-vaults')).length,0);
  assert.throws(()=>ctx.inventarioAnnuale(true),/duplicato/);
});

test('un allegato mancante o esterno ferma la pubblicazione, un omonimo resta intatto',async t=>{
  const {ipc,src,base,p,scrivi,piano,importa} = await ambiente(t);
  await ipc('pick-folder');
  fs.mkdirSync(path.join(src,'Fonti'));
  const indica = rel=>scrivi('Fonti/fonti.json',JSON.stringify({fonti:[{vaultRel:rel}]}));
  for (const ref of ['Fonti/test.pdf','Fonti/../fonte.pdf']) {
    indica(ref);
    assert.match((await importa(await piano())).error,/Allegato/);
  }
  indica('Fonti/test.pdf');
  scrivi('Fonti/test.pdf','PDF fittizio');
  const o = await piano();
  const piena = path.join(base,percorso(p));
  fs.mkdirSync(piena,{recursive:true});
  assert.match((await importa(o)).error,/Destinazione/);
  const libero = await ipc('destinazione-progetto',{progetto:p});
  assert.notEqual(libero.folderPath,piena);
  const r = await importa({...o,nome:libero.folderName});
  assert.equal(r.ok,true,r.error);
  assert.equal(fs.readFileSync(path.join(r.folderPath,'Fonti/test.pdf'),'utf8'),'PDF fittizio');
  assert.deepEqual(fs.readdirSync(piena),[]);
});

test('adozione degli indici senza ID su più anni, atomica per progetto e ripetibile', async t => {
  const { ipc, base, ctx } = await ambiente(t);
  const yaml = require('js-yaml');
  const profiloId = '6575d58a-2f2b-4e77-91de-341c9ab328d4';
  const altro = '75f0ad61-123b-4cba-b7cc-2cbb1f77dee7';
  const crea = (n, extra={}, opzioni={}) => {
    const p = F.datiProgetto({ titolo:'Luce '+n, anno:n===1?'2025-2026':'2026-2027', allievo:'Ada', ...opzioni });
    const dir = path.join(base,percorso(p));
    const file = path.join(dir,'index.yaml');
    fs.mkdirSync(dir, { recursive:true });
    const dati = { rootNodeLabel:p.titolo, projectId:'proj_179000000001'+n, progetto:{ ...p, extra:42 },
      userProfile:{ nickname:'Ada', grade:'2' }, customColors:{ mare:'blu' }, ...extra };
    const contenuto = yaml.dump(dati);
    fs.writeFileSync(file, contenuto);
    fs.utimesSync(file, 1770000000, 1770000000);
    fs.writeFileSync(path.join(dir,'materiale.txt'),'originale');
    return { file, dir, dati, contenuto, proposta:{ nome:'Ada', profiloId, projectId:dati.projectId } };
  };
  const a = crea(1), b = crea(2), gia = crea(3, {}, { profiloId:altro });
  const classeEsistente = crea(4, {}, { classe, allievo:'' });
  const diverso = crea(5, { userProfile:{ nickname:'Leo' } });
  const archivio = crea(6), doppio = crea(7);
  const doppio2 = crea(8, { projectId:doppio.dati.projectId });
  const diversoNome = crea(9, {}, { allievo:'Leo' });
  const registro = ctx.classiFile();
  fs.mkdirSync(path.dirname(registro),{ recursive:true });
  fs.writeFileSync(registro, JSON.stringify({ archivedClasses:[{ projectIds:[archivio.dati.projectId] }] }));
  const esclusi = [gia,classeEsistente,diverso,archivio,doppio,diversoNome];
  const associa = proposte => ipc('associa-progetti-allievi', proposte);
  assert.throws(() => associa([a.proposta, { ...b.proposta, profiloId:altro }]), /ambigua/);
  assert.throws(() => associa([{ ...a.proposta, profiloId:'Ada' }]), /non valida/);
  assert.throws(() => associa([a.proposta,a.proposta]), /non valida/);
  assert.equal(fs.readFileSync(a.file,'utf8'), a.contenuto);
  const proposte = [a,b,...esclusi].map(x=>x.proposta);
  const esito = await associa(proposte);
  assert.equal(esito.aggiornati,2);
  assert.equal(esito.errori,0);
  for (const v of [a,b]) {
    const doc = yaml.load(fs.readFileSync(v.file,'utf8'));
    assert.deepEqual(doc,{ ...v.dati, progetto:{ ...v.dati.progetto, profiloId },
      userProfile:{ ...v.dati.userProfile, profiloId } });
    assert.equal(fs.statSync(v.file).mtimeMs,1770000000000);
    assert.equal(fs.readFileSync(path.join(v.dir,'materiale.txt'),'utf8'),'originale');
  }
  assert.equal((await associa(proposte)).aggiornati,0);
  for (const v of [...esclusi,doppio2]) assert.equal(fs.readFileSync(v.file,'utf8'),v.contenuto);
  assert.equal((await ipc('load-vault',diverso.dir)).data.progetto.profiloIncerto,true);
  assert.equal((await ipc('get-all-vaults')).find(v=>v.fullPath===diverso.dir).progetto.profiloIncerto,true);
});

test('un risalvataggio non trasferisce il progetto al nuovo omonimo attivo', async t => {
  const { ipc } = await ambiente(t);
  const id = '6575d58a-2f2b-4e77-91de-341c9ab328d4';
  const p = F.datiProgetto({ titolo:'Luce', anno:'2026-2027', allievo:'Ada', profiloId:id });
  const { folderPath } = await ipc('destinazione-progetto', { progetto:p });
  const mapData = { projectId:'proj_1790000000008', rootNodeLabel:'Luce', extractionMode:'mindmap',
    nodes:[], links:[], studySets:[], userProfile:{ nickname:'Ada', profiloId:id } };
  const primo = await ipc('save-vault',{ folderPath, mapData:{ ...mapData, progetto:p } });
  assert.equal(primo.success, true, primo.error);
  mapData.userProfile = { nickname:'Ada', profiloId:'75f0ad61-123b-4cba-b7cc-2cbb1f77dee7' };
  const altro = await ipc('save-vault', { folderPath, mapData });
  assert.equal(altro.success, true, altro.error);
  const [v] = await ipc('get-all-vaults');
  assert.equal(v.progetto.profiloId, id);
  assert.equal(v.fullPath, folderPath);
  const { data } = await ipc('load-vault', folderPath);
  assert.equal(data.progetto.profiloId, id);
  assert.equal(data.projectId, mapData.projectId);
  assert.equal(data.userProfile.profiloId, id);
});

test('Finder e ZIP scelgono per ID tra omonimi. Solo materiale pubblico e nessun individuale',async t=>{
  const {ipc,base,ctx,aperti} = await ambiente(t);
  const filesDir = fs.mkdtempSync(path.join(path.dirname(base),'zip-'));
  ctx.filesDir = filesDir;
  vm.runInContext('liveMatInfo={filesDir}',ctx);
  const crea = async (anno,id,allievo)=>{
    const p = F.datiProgetto({anno,titolo:'Omonimo',allievo});
    const folderPath = path.join(base,percorso(p));
    const projectId = 'proj_179000000000'+id;
    const res = await ipc('save-vault',{folderPath,mapData:{projectId,progetto:p,
      rootNodeLabel:'Acqua',extractionMode:'mindmap',nodes:[],links:[],studySets:[]}});
    assert.equal(res.success,true,res.error);
    fs.mkdirSync(path.join(folderPath,'Consegne'));
    fs.writeFileSync(path.join(folderPath,'Consegne','privato.txt'),'privato');
    return {projectId,vaultName:path.basename(folderPath),folderPath};
  };
  const a = await crea('2025/26',1), b = await crea('2026/27',2), priv = await crea('2026/27',3,'Ada');
  assert.equal(a.vaultName,b.vaultName);
  assert.equal((await ipc('open-vault-folder',{vaultName:a.vaultName})).success,false);
  assert.equal((await ipc('open-vault-folder',b)).success,true);
  assert.deepEqual(aperti,[b.folderPath]);
  assert.equal((await ipc('zip-vault-to-materials',priv)).success,false);
  const res = await ipc('zip-vault-to-materials',a);
  assert.equal(res.success,true,res.error);
  const zip = await require('jszip').loadAsync(fs.readFileSync(path.join(filesDir,res.file)));
  assert.equal(Object.keys(zip.files).some(n=>n.includes('Consegne')),false);
  const index = await zip.file(a.vaultName+'/index.yaml').async('string');
  assert.equal(require('js-yaml').load(index).projectId,a.projectId);
});

test('importazione esplicita dei formati con e senza nodi, copie leggibili e originali invariati',async t=>{
  const {ipc,src,scrivi,piano,importa,p} = await ambiente(t);
  const old = 'proj_1790000000900';
  for (const [i,mode] of ['kg','mindmap','lettura','materiali-chat','mindmap'].entries()) {
    const testo = JSON.stringify({projectId:old,rootNodeLabel:'Acqua',extractionMode:mode,dossier:i===4});
    scrivi('index.yaml',require('js-yaml').dump(JSON.parse(testo)));
    fs.mkdirSync(path.join(src,'Consegne'),{recursive:true});
    scrivi('Consegne/lettura.json',JSON.stringify({projectId:old,stato:'consegnata'}));
    await ipc('pick-folder');
    const o = await piano(), projectId = i ? 'proj_179000000090'+i : old;
    const {folderName} = await ipc('destinazione-progetto',{progetto:p});
    if (i) assert.match((await importa({...o,nome:folderName,projectId:old})).error,/Identità/);
    const r = await importa({...o,nome:folderName,projectId});
    assert.equal(r.ok,true,r.error);
    const {data} = await ipc('load-vault',r.folderPath);
    assert.equal(data.projectId,projectId);
    assert.equal(data.extractionMode,mode);
    const leggi = d=>JSON.parse(fs.readFileSync(path.join(d,'Consegne/lettura.json'),'utf8'));
    assert.equal(leggi(src).projectId,old);
    assert.deepEqual(leggi(r.folderPath),{projectId,stato:'consegnata'});
  }
});
