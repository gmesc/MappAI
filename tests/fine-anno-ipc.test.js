'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const crypto = require('node:crypto');
const main = path.resolve(__dirname, '../main.js');
const richiedi = require('node:module').createRequire(main);
const src = fs.readFileSync(main, 'utf8');
const handler = new Map();
let registroAttuale;
const contesto = vm.createContext({
  fs, path, crypto, process, Buffer, require: richiedi, yaml: richiedi('js-yaml'),
  FilesCore: richiedi('./public/js/mappai-files-core.js'),
  ipcMain: { handle: (nome, fn) => handler.set(nome, fn) }, classiFile: () => registroAttuale
});
vm.runInContext(src.slice(src.indexOf('function scriviAtomico('), src.indexOf('/* Un file dell\'utente che')), contesto);
vm.runInContext(src.slice(src.indexOf("ipcMain.handle('live-classes-save'"), src.indexOf('// class-doc-save')), contesto);

function preparaRiuso(t) {
  const f = prepara(t);
  const crea = (rel, dati) => {
    const p = path.join(f.nord,rel);
    fs.mkdirSync(path.dirname(p),{ recursive:true });
    fs.writeFileSync(p,dati);
  };
  crea('Nodi/Acqua.md','---\nid: n0\nlabel: Acqua\nstudyStatus: learned\nreviewMeta: PRIVATO\n---\nIl ciclo dell’acqua.');
  crea('links.json','[]');
  crea('Fonti/fonti.json',JSON.stringify({schema:'mappai-fonti@1',fonti:[{id:'f1',nome:'Dispensa',tipo:'text',testoRel:'Fonti/fonte.txt'}]}));
  crea('Fonti/fonte.txt','Una fonte didattica.');
  crea('Materiale Studio/Sintesi.html','<h1>Evaporazione</h1><a href="../Allegati/ciclo.md">Schema</a>');
  crea('Allegati/ciclo.md','Consulta [glossario](note/glossario.txt)');
  crea('Allegati/note/glossario.txt','Evaporazione e condensazione.');
  crea('Allegati/orfano.txt','PRIVATO');
  crea('Materiale Studio/set-z.json',JSON.stringify({id:'z',type:'Flashcard',items:[{front:'Che cos’è?',back:'Acqua',lastReviewed:'PRIVATO'}]}));
  crea('Consegne/Ada/Risposte.txt','PRIVATO');
  crea('Studio Attivo/mastery.json','PRIVATO');
  const radici = [{dir:path.join(path.dirname(f.file),'Classi')}];
  f.opera('archivia', f.opera('anteprima').firma);
  const base = {classId:'n',progetti:['proj_1790000000001']};
  const op = (d, firma) => contesto.fineAnnoRiuso({...base,...d,azione:firma?'riusa':'anteprima-riuso',firma},f.file,radici,[]);
  return {...f,crea,radici,op};
}

test('riusa nelle nuove classi e nella stessa classe: materiali già pronti, copie indipendenti, storico integro',async t=>{
  const f = preparaRiuso(t);
  const prima = fs.readFileSync(f.file,'utf8');
  const d = {nome:'2B',sede:'Nord',year:'2026/27',continua:true};
  const p = await f.op(d);
  assert.deepEqual(Array.from(p.esclusi),[]);
  assert.equal(fs.readFileSync(f.file,'utf8'),prima);
  const a = await f.op(d,p.firma);
  const classe = a.registro.classes.find(c=>c.previousId === 'n');
  assert.notEqual(classe.id,'n');
  assert.equal(classe.students.length,0);
  assert.match(classe.codiceAnno,/^\d{4}$/);
  assert.equal((await f.op(d,p.firma)).ids[0],a.ids[0]);
  const r = {destId:'s'};
  const p2 = await f.op(r);
  const b = await f.op(r,p2.firma);
  assert.notEqual(a.ids[0],b.ids[0]);
  const copia = path.join(f.radici[0].dir,p.pronti[0].rel);
  const seconda = path.join(f.radici[0].dir,p2.pronti[0].rel);
  for(const dest of [copia,seconda]){
    assert.match(fs.readFileSync(path.join(dest,'Allegati/note/glossario.txt'),'utf8'),/condensazione/);
    assert.doesNotMatch(fs.readFileSync(path.join(dest,'Nodi/Acqua.md'),'utf8'),/PRIVATO|studyStatus|reviewMeta/);
    for(const rel of ['Consegne','Studio Attivo','Allegati/orfano.txt']) assert.ok(!fs.existsSync(path.join(dest,rel)));
    assert.equal(fs.readdirSync(path.join(dest,'Materiale Studio')).filter(n=>n.endsWith('.json')).length,1);
  }
  fs.writeFileSync(path.join(copia,'Nodi/Acqua.md'),'Modifica del nuovo anno');
  assert.match(fs.readFileSync(path.join(f.nord,'Nodi/Acqua.md'),'utf8'),/PRIVATO/);
  assert.match(fs.readFileSync(path.join(seconda,'Nodi/Acqua.md'),'utf8'),/ciclo/);
  const nuova = {nome:'1A',sede:'Sud',year:'2026/27'};
  const p3 = await f.op(nuova);
  const c = await f.op(nuova,p3.firma);
  assert.equal(c.registro.classes.find(v=>v.name==='1A').previousId,undefined);
});

test('una dipendenza cambiata o un documento compilato impediscono la pubblicazione',async t=>{
  const f=preparaRiuso(t), d={destId:'s'};
  const p=await f.op(d);
  f.crea('Allegati/note/glossario.txt','Testo cambiato');
  await assert.rejects(f.op(d,p.firma),/riepilogo/);
  f.crea('Materiale Studio/Sintesi.html','<p>Allievo: Nome fittizio</p>');
  assert.equal((await f.op(d)).pronti.length,0);
  f.crea('Materiale Studio/Sintesi.html','<img src="../Allegati/manca.png">');
  assert.equal((await f.op(d)).esclusi.length,1);
  assert.ok(!fs.existsSync(path.join(f.radici[0].dir,p.pronti[0].rel)));
  f.crea('Materiale Studio/Sintesi.html','<p>Acqua</p>');
  f.crea('pipeline.json',JSON.stringify({steps:{B:{status:'done'}},review:{drafts:{B:{quiz:{published:false}}}}}));
  assert.match((await f.op(d)).esclusi[0].motivo,/attesa di pubblicazione/);
  f.crea('pipeline.json',JSON.stringify({steps:{B:{status:'done'}}}));
  f.crea('Materiale Studio/Sintesi.html','<a href="set-z.json">Quiz</a>');
  assert.match((await f.op(d)).esclusi[0].motivo,/collegamento diretto al set/);
});

test('ripresa dopo pubblicazione della cartella e prima del commit del registro',async t=>{
  const f=preparaRiuso(t), d={destId:'s'};
  const p=await f.op(d);
  const originale=contesto.scriviAtomico;
  contesto.scriviAtomico=(file,dati)=>{
    if (file===f.file && JSON.parse(dati).riusi) throw new Error('interruzione fittizia');
    originale(file,dati);
  };
  try { await assert.rejects(f.op(d,p.firma),/interruzione/); }
  finally {contesto.scriviAtomico=originale;}
  assert.ok(JSON.parse(fs.readFileSync(f.file)).riusoInCorso);
  const r=await f.op(d,p.firma);
  assert.deepEqual(Array.from(r.ids),[p.pronti[0].id]);
  assert.equal(r.registro.riusoInCorso,undefined);
});

function prepara(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fine-anno-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const dir = path.join(base, 'Classi');
  const file = registroAttuale = path.join(base, 'classi.json');
  fs.writeFileSync(file, JSON.stringify({ classes: [
    { id: 'n', name: '2B', sede: 'Nord', students: ['ALLIEVO-FITTIZIO'] },
    { id: 's', name: '2B', sede: 'Sud' }
  ] }));
  const indice = (sede, id) => {
    const cartella = path.join(dir, sede + '-2B', 'Scienze', 'Acqua');
    fs.mkdirSync(cartella, { recursive: true });
    fs.writeFileSync(path.join(cartella, 'index.yaml'), 'projectId: ' + id);
    return cartella;
  };
  const nord = indice('Nord', 'proj_1790000000001');
  indice('Sud', 'proj_1790000000002');
  const opera = (azione, firma, attive = []) => contesto.fineAnnoArchivio(
    { azione, classId: 'n', year: '2025/26', firma }, file, [{ dir }], attive);
  return { file, nord, opera };
}

test('due progetti vengono pubblicati insieme anche dopo un arresto fra le due cartelle',async t=>{
  const f=preparaRiuso(t), secondo='proj_1790000000033';
  const altro=path.join(path.dirname(f.nord),'Energia');
  fs.cpSync(f.nord,altro,{recursive:true});
  fs.writeFileSync(path.join(altro,'index.yaml'),'projectId: '+secondo);
  const reg=JSON.parse(fs.readFileSync(f.file));
  reg.archivedClasses[0].projectIds.push(secondo);
  fs.writeFileSync(f.file,JSON.stringify(reg));
  const d={destId:'s',progetti:reg.archivedClasses[0].projectIds};
  const p=await f.op(d);
  assert.equal(p.pronti.length,2);
  contesto.fs=Object.create(fs);
  contesto.fs.renameSync=(da,a)=>{
    if(a===path.join(f.radici[0].dir,p.pronti[1].rel)) throw new Error('arresto');
    return fs.renameSync(da,a);
  };
  try { await assert.rejects(f.op(d,p.firma),/arresto/); }
  finally { contesto.fs=fs; }
  const pendente=JSON.parse(fs.readFileSync(f.file));
  assert.equal(pendente.riusoInCorso.cartelle.length,2);
  assert.equal(pendente.classes.find(c=>c.id==='s').reusedProjectIds,undefined);
  const risposta=await f.op(d,p.firma);
  assert.equal(risposta.ids.length,2);
  for (const cartella of p.pronti) assert.ok(fs.existsSync(path.join(f.radici[0].dir,cartella.rel,'index.yaml')));
});

test('il lotto ammette il PDF didattico e la sorgente del quiz, segnala il progetto incerto',async t=>{
  const f = preparaRiuso(t);
  const { jsPDF } = require('../public/js/jspdf.umd.min.js');
  const pdf = new jsPDF();
  pdf.text('Il ciclo dell’acqua', 12, 20);
  f.crea('Materiale Studio/Scheda.pdf',Buffer.from(pdf.output('arraybuffer')));
  f.crea('Materiale Studio/Sorgenti/Quiz.html','<!-- sorgente --><h1>Domande</h1><script type="application/json" id="qp-set">'+
    JSON.stringify({id:'z',title:'Acqua',items:[{question:'Formula?',options:['H2O','O2'],correctIndex:0,lastReviewed:'PRIVATO'}]})+'</script>');
  f.crea('vista.json',JSON.stringify({schema:'mappai-vista@1',studioProfile:{nome:'PRIVATO'},timelineEvents:[{anno:1800,evento:'Scoperta'}]}));
  const registro = JSON.parse(fs.readFileSync(f.file));
  const assente = 'proj_1790000000099';
  registro.archivedClasses[0].projectIds.push(assente);
  fs.writeFileSync(f.file,JSON.stringify(registro));
  const d={destId:'s',progetti:['proj_1790000000001',assente]};
  const p=await f.op(d);
  assert.equal(p.pronti.length,1,JSON.stringify(p.esclusi));
  assert.equal(p.esclusi.length,1);
  await f.op(d,p.firma);
  const dest=path.join(f.radici[0].dir,p.pronti[0].rel);
  assert.equal(fs.readFileSync(path.join(dest,'Materiale Studio/Scheda.pdf')).compare(Buffer.from(pdf.output('arraybuffer'))),0);
  assert.doesNotMatch(fs.readFileSync(path.join(dest,'Materiale Studio/Sorgenti/Quiz.html'),'utf8'),/PRIVATO/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dest,'vista.json'))).timelineEvents,[{anno:1800,evento:'Scoperta'}]);
});

test('archiviare scioglie le associazioni e la nuova classe può riutilizzare la coppia', async t => {
  const { file, opera } = prepara(t);
  const prima = JSON.parse(fs.readFileSync(file));
  prima.classes[0].students = [{ emojiKey: 'volpe', num: '07', name: 'Nome fittizio' }];
  fs.writeFileSync(file, JSON.stringify(prima));
  opera('archivia', opera('anteprima').firma);
  const r = JSON.parse(fs.readFileSync(file));
  assert.doesNotMatch(JSON.stringify(r), /Nome fittizio/);
  const nuova = { id: 'n2', name: '2B', accessoAnno: 1, students: [{ emojiKey: 'volpe', num: '07' }] };
  r.classes.push(nuova);
  const salva = handler.get('live-classes-save');
  assert.equal((await salva(null, r)).success, true);
  const codice = JSON.parse(fs.readFileSync(file)).classes.find(c => c.id === 'n2').codiceAnno;
  assert.match(codice, /^\d{4}$/);
  assert.equal((await salva(null, r)).success, true);
  assert.equal(JSON.parse(fs.readFileSync(file)).classes.find(c => c.id === 'n2').codiceAnno, codice);
  nuova.students.push({ emojiKey: 'volpe', num: '07' });
  assert.equal((await salva(null, r)).success, false);
});

test('archivio su disco distingue le sedi, preserva i materiali e accetta una conferma ritentata', async t => {
  const { file, nord, opera } = prepara(t);
  const iniziale = fs.readFileSync(file, 'utf8');
  const consegna = path.join(nord, 'Consegne', 'esempio.txt');
  fs.mkdirSync(path.dirname(consegna));
  fs.writeFileSync(consegna, 'risposta fittizia');
  const { firma, progetti } = opera('anteprima');
  assert.deepEqual(Array.from(progetti, p => p.fullPath), [nord]);
  assert.equal(fs.readFileSync(file, 'utf8'), iniziale);
  opera('archivia', firma);
  const finale = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(finale, /ALLIEVO-FITTIZIO/);
  assert.deepEqual(JSON.parse(finale).classes.map(c => c.id), ['s']);
  assert.equal(opera('consulta').progetti[0].fullPath, nord);
  assert.equal(fs.readFileSync(consegna, 'utf8'), 'risposta fittizia');
  assert.equal(opera('archivia', firma).registro.fineAnnoRevision, 1);
  assert.equal((await handler.get('live-classes-save')(null, JSON.parse(iniziale))).conflittoFineAnno, true);
  assert.equal(fs.readFileSync(file, 'utf8'), finale);
  assert.deepEqual(Array.from(handler.get('fine-anno-id-archiviati')()), ['proj_1790000000001']);
});

test('un cambio del registro, un indice illeggibile o una sessione aperta fermano la scrittura', t => {
  const { file, nord, opera } = prepara(t);
  const { firma } = opera('anteprima');
  assert.throws(() => opera('archivia', firma, ['2B']), /sessione/);
  const r = JSON.parse(fs.readFileSync(file));
  r.classes[1].name = '3B';
  fs.writeFileSync(file, JSON.stringify(r));
  assert.throws(() => opera('archivia', firma), /piano/);
  fs.writeFileSync(path.join(nord, 'index.yaml'), '[');
  assert.throws(() => opera('archivia', firma));
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(r));
});

test('una cartella collegata ferma la scansione prima della conferma', t => {
  const { file, nord, opera } = prepara(t);
  const prima = fs.readFileSync(file, 'utf8');
  fs.symlinkSync(nord, path.join(path.dirname(nord), 'Altro'));
  assert.throws(() => opera('anteprima'), /Collegamento/);
  assert.equal(fs.readFileSync(file, 'utf8'), prima);
});
