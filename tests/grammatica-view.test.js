const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const stampa = require('../tools/grammatica/stampa.cjs');
const root = path.resolve(__dirname,'..');
const core = require('../public/js/mappai-grammatica-core.js');
const view = require('../public/js/mappai-grammatica-view.js');
const lucide = require('../public/js/lucide.min.js');
const input = process.env.MAPPAI_GRAMMATICA_INPUT || path.join(__dirname,'fixtures/grammatica/otto-frasi.json');
const dossier = JSON.parse(fs.readFileSync(input,'utf8'));
const copia = x=>JSON.parse(JSON.stringify(x));
const count = (s,re)=>(s.match(re)||[]).length;
const sha = p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const icone = lucide.icons || lucide;
// PDF minimo valido, costruito in Node: prova il parser e il padre, non la stampa del campione.
function creaPDF(numero,d=dossier) {
  const oggetti=['<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],kids=[];
  for(let i=0;i<numero;i++){
    const f=d.frasi[i%d.frasi.length];
    const id=oggetti.length+1;kids.push(id+' 0 R');
    const testo='BT /F1 12 Tf 20 700 Td ('+f.testo.replace(/[()\\]/g,'\\$&')+') Tj ET';
    oggetti.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+Buffer.byteLength(testo)+' >>\nstream\n'+testo+'\nendstream');
  }
  oggetti[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+kids.length+' >>';
  let pdf='%PDF-1.4\n';const offsets=[0];
  oggetti.forEach((o,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
  const xref=Buffer.byteLength(pdf);pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return pdf;
}

test('G03/G06 · proiezione semantica: 24 aree, 31 nodi; non una prova geometrica',()=>{
  const html=view.stampa(dossier,icone);
  assert.equal(count(html,/data-area="nucleo"/g),8);
  assert.equal(count(html,/data-area="circostanti"/g),8);
  assert.equal(count(html,/data-area="espansioni"/g),8);
  assert.equal(count(html,/data-band="nucleo"/g),27);
  assert.equal(count(html,/data-band="circostanti"/g),1);
  assert.equal(count(html,/data-band="espansioni"/g),3);
  assert.equal(count(html,/class="g-empty">nessuno/g),7);
  assert.equal(count(html,/class="g-empty">nessuna/g),5);
  assert.equal(count(html,/data-vista="grammaticale"/g),8);
  assert.equal(count(html,/data-vista="logica"/g),8);
  assert.equal(count(html,/data-vista="valenziale"/g),8);
  assert.equal(count(html,/class="g-compare"/g),4);
  assert.equal(count(html,/data-word-id=/g),43);
});
test('G03/G07 · registro unico e corsivo semantico; non prova del font disegnato',()=>{
  const regole={verbo:['blu','zap'],nome:['arancio','tag'],articolo:['verde','bookmark'],aggettivo:['rosa','palette'],preposizione:['viola','link'],avverbio:['turchese','clock'],pronome:['grigio','user-round'],soggetto:['arancio','circle-user-round'],oggetto_diretto:['verde','box'],oggetto_indiretto:['viola','arrow-right'],argomento_locativo:['grigio','map-pin'],circostante:['rosa','palette'],espansione:['turchese','maximize-2']};
  for(const [k,[colore,icona]] of Object.entries(regole)){
    assert.equal(view.registro[k].colore,colore);assert.equal(view.registro[k].icona,icona);
    const name=icona.replace(/(^|-)(\w)/g,(_,a,b)=>b.toUpperCase());assert.ok(icone[name]);
  }
  for(const f of dossier.frasi){
    const s=view.scheda(dossier,f.id,'valenziale',icone),v=core.viste(dossier,f.id).viste;
    assert.equal(count(s,/<em class="g-role">/g),v.valenziale.nodi.length);
    for(const n of v.valenziale.nodi)assert.ok(s.includes('data-node="'+n.id+'"'));
    assert.ok(s.indexOf('data-area="espansioni"')<s.indexOf('data-area="circostanti"'));
    assert.ok(s.indexOf('data-area="circostanti"')<s.indexOf('data-area="nucleo"'));
  }
  assert.match(view.scheda(dossier,'F02','valenziale',icone),/<em class="g-role">1 · soggetto sottinteso<\/em>/);
  assert.match(view.scheda(dossier,'F08','grammaticale',icone),/data-word-id="F08-p02"><div class="g-gram-word g-grigio"/);
  assert.match(view.scheda(dossier,'F08','valenziale',icone),/g-card g-verde" data-node="F08-a2"/);
  assert.notEqual(view.legenda('grammaticale',icone),view.legenda('valenziale',icone));
});
test('G10 · istanze A/B, cambio vista, chiusura e riapertura',()=>{
  const a=view.creaIstanza(),b=view.creaIstanza();assert.ok(a.carica(dossier,{fraseId:'F04',vista:'logica'}));
  assert.ok(a.seleziona('F04','grammaticale'));assert.equal(a.stato().fraseId,'F04');
  const altro=copia(dossier);altro.id='B';altro.revisione=2;
  assert.ok(b.carica(altro));assert.equal(b.stato().fraseId,'F01');assert.equal(b.stato().vista,'valenziale');
  assert.equal(a.stato().dossier.id,dossier.id);
  assert.equal(b.carica(altro,{fraseId:'inesistente'}),false);assert.equal(b.stato().dossier,null);
  a.chiudi();assert.equal(a.stato().dossier,null);assert.equal(a.carica(dossier),false);
  const c=view.creaIstanza();c.carica(dossier);assert.equal(c.stato().fraseId,'F01');
});
test('G10 · stessi ID/revisioni non riciclano un esito valido',()=>{
  const a=view.creaIstanza();a.carica(dossier,{fraseId:'F06'});
  const b=copia(dossier);b.frasi[5].valenziale.costruzioneId=b.frasi[4].valenziale.costruzioneId;
  assert.equal(a.carica(b),false);assert.equal(a.stato().dossier,null);assert.ok(a.stato().errori.length);
});
test('G10 · risultato tardivo di A non sostituisce B o un’istanza chiusa',async()=>{
  let risolvi;const a=view.creaIstanza();const attesa=a.caricaAsync(new Promise(r=>risolvi=r));
  const b=copia(dossier);b.id='B';a.carica(b,{fraseId:'F08'});risolvi(dossier);assert.equal(await attesa,false);
  assert.equal(a.stato().dossier.id,'B');assert.equal(a.stato().fraseId,'F08');
  let ultimo;const pendente=a.caricaAsync(new Promise(r=>ultimo=r));a.chiudi();ultimo(b);
  assert.equal(await pendente,false);assert.equal(a.stato().dossier,null);
  const c=view.creaIstanza();assert.equal(await c.caricaAsync(Promise.reject(new Error('B fallito'))),false);assert.ok(c.stato().errori.length);
  const e=view.creaIstanza();e.carica(dossier,{vista:'logica'});await e.caricaAsync(Promise.reject(new Error('B fallito')));
  assert.equal(e.stato().vista,'valenziale');assert.equal(e.stato().fraseId,null);assert.equal(e.stato().dossier,null);
});
test('G11/G12 · contenuto trattato come dato e moduli senza effetti al caricamento',()=>{
  const d=copia(dossier),payload='</script><script>globalThis.violato=true</script><img src="https://example.test" onerror="alert(1)">';
  d.frasi[0].note=[payload];d.frasi[0].contesto=payload;
  assert.ok(core.valida(d).ok);
  const html=view.stampa(d,icone);assert.ok(html.includes('&lt;/script&gt;'));assert.ok(!html.includes(payload));
  const json=view.jsonSicuro(d);assert.ok(!json.includes('<'));assert.deepEqual(JSON.parse(json),d);
  const sandbox={};vm.createContext(sandbox);
  for(const file of ['mappai-grammatica-core.js','mappai-grammatica-view.js'])vm.runInContext(fs.readFileSync(path.join(root,'public/js',file),'utf8'),sandbox);
  assert.deepEqual(Object.keys(sandbox).sort(),['MappAIGrammaticaCore','MappAIGrammaticaView']);
  assert.match(view.scheda(dossier,'assente','valenziale',icone),/role="alert"/);
  assert.match(view.scheda(dossier,'F01','ignota',icone),/vista_non_supportata/);
});

// Prove CLI esclusivamente Node. La stampa fallita usa /usr/bin/false, NON Electron.
test('G09/G13 · JSON/HTML, ricevute del giro, secondo processo, destinazioni e fallimenti',()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'mappai-0150-test-'));
  const run=(file,out,flags=[],env={})=>spawnSync(process.execPath,[path.join(root,'tools/grammatica/campione.mjs'),'--input',file,'--out',out,...flags],{cwd:scratch,env:{...process.env,...env},encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
  try {
    const a=path.join(scratch,'A'),b=path.join(scratch,'B');let r=run(input,a);assert.equal(r.status,0,r.stderr);
    const receipt=JSON.parse(fs.readFileSync(path.join(a,'verifica.json')));
    assert.equal(receipt.esiti.struttura.stato,'passato');assert.equal(receipt.esiti.resa.stato,'non_eseguito');assert.equal(receipt.esiti.gate_giacomo.stato,'non_eseguito');
    assert.equal(receipt.input.sha256,sha(input));assert.equal(receipt.output['campione.html'],sha(path.join(a,'campione.html')));assert.ok(!receipt.output['verifica.json']);
    assert.equal(receipt.base.length,40);assert.equal(Object.keys(receipt.asset).length,5);
    const html=fs.readFileSync(path.join(a,'campione.html'),'utf8');
    assert.equal(count(html,/@font-face/g),4);assert.ok(html.includes('connect-src \'none\''));
    assert.ok(!/<script[^>]+src=/.test(html));
    const embedded=JSON.parse(html.match(/<script type="application\/json" id="dossier">(.*?)<\/script>/s)[1]);assert.deepEqual(embedded,dossier);
    assert.equal(run(path.join(a,'dossier.json'),b).status,0);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(b,'dossier.json'))),dossier);
    const rb=JSON.parse(fs.readFileSync(path.join(b,'verifica.json')));assert.notEqual(receipt.giro,rb.giro);
    const hashA=sha(path.join(a,'verifica.json'));assert.notEqual(run(input,a).status,0);assert.equal(sha(path.join(a,'verifica.json')),hashA);
    const broken=path.join(scratch,'rotto.json');fs.writeFileSync(broken,'{"frasi":');r=run(broken,path.join(scratch,'rotto'));assert.notEqual(r.status,0);assert.match(r.stderr,/json_non_valido/);
    const err=JSON.parse(fs.readFileSync(path.join(scratch,'rotto/verifica.json')));assert.equal(err.concluso,false);
    const changed=copia(dossier);changed.frasi[0].valenziale.argomenti[0].posto=99;const bad=path.join(scratch,'cattivo.json');fs.writeFileSync(bad,JSON.stringify(changed));assert.notEqual(run(bad,path.join(scratch,'invalido')).status,0);
    const denied=path.join(scratch,'negato');fs.mkdirSync(denied);fs.chmodSync(denied,0o500);
    try{assert.notEqual(run(input,path.join(denied,'uscita')).status,0);}finally{fs.chmodSync(denied,0o700);}
    const link=path.join(scratch,'link');fs.symlinkSync(root,link);assert.notEqual(run(input,path.join(link,'uscita-vietata')).status,0);assert.equal(fs.existsSync(path.join(root,'uscita-vietata')),false);
    const print=path.join(scratch,'stampa-fallita');r=run(input,print,['--pdf'],{MAPPAI_GRAMMATICA_ELECTRON_BIN:'/usr/bin/false'});assert.notEqual(r.status,0);
    const rp=JSON.parse(fs.readFileSync(path.join(print,'verifica.json')));assert.equal(rp.concluso,false);assert.equal(rp.esiti.resa.stato,'fallito');assert.equal(rp.esiti.stampa.stato,'fallito');assert.equal(fs.existsSync(path.join(print,'campione.pdf')),false);
    assert.equal(rp.ambiente.electron.eseguibile,fs.realpathSync('/usr/bin/false'));assert.equal(rp.ambiente.electron.override,true);assert.equal(rp.ambiente.electron.runtime,null);
    assert.equal(sha(path.join(a,'verifica.json')),hashA);
  } finally {fs.rmSync(scratch,{recursive:true,force:true});}
});
test('G04/G13 · verifica riferita al JSON del giro, prima di qualsiasi stampa',{
  skip: process.env.MAPPAI_GRAMMATICA_INPUT ? 'Prova del lanciatore eseguita dalla suite esterna: non si richiama ricorsivamente.' : false
},()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'mappai-0150-attesi-'));
  try{
    const d=copia(dossier);d.costruzioni.find(c=>c.id===d.frasi[5].valenziale.costruzioneId).significato='senso alterato';
    assert.ok(core.valida(d).ok);const file=path.join(scratch,'B.json');fs.writeFileSync(file,JSON.stringify(d));
    const r=spawnSync(process.execPath,[path.join(root,'tools/grammatica/campione.mjs'),'--input',file,'--out',path.join(scratch,'B'),'--verifica'],{cwd:root,env:{...process.env,MAPPAI_GRAMMATICA_ELECTRON_BIN:'/usr/bin/false'},encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
    assert.notEqual(r.status,0);assert.match(r.stderr,/attesi_falliti/);
    const receipt=JSON.parse(fs.readFileSync(path.join(scratch,'B/verifica.json')));
    assert.equal(receipt.esiti.struttura.stato,'passato');assert.equal(receipt.esiti.attesi.stato,'fallito');assert.equal(receipt.esiti.resa.stato,'non_eseguito');
    // Il rifiuto deve venire dagli attesi: tutti i test dichiarati sono partiti e almeno uno è caduto.
    const a=receipt.esiti.attesi;assert.ok(a.attesi.tests>0);assert.equal(a.conteggi.tests,a.attesi.tests,'test partiti nella suite interna');assert.ok(a.conteggi.fail>0,'almeno un fallimento');
    assert.equal(fs.existsSync(path.join(scratch,'B/electron.log')),false);
  }finally{fs.rmSync(scratch,{recursive:true,force:true});}
});

// Ricevute sintetiche ricavate dal markup: esercitano il verificatore, MA NON provano
// geometria, colori calcolati o font in Chromium. Nessun Electron nei test Node.
function schedeSintetiche(f,tema,stampata=false,larghezza=1024) {
  const {load}=require('cheerio');
  const rgb=hex=>'rgb('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
  const sfondo=e=>{
    const c=e.attr('class').match(/\bg-(blu|arancio|verde|rosa|viola|turchese|grigio)\b/)[1];
    const hex=tema==='chiaro'?view.css.match(new RegExp('\\.g-'+c+'\\{background:var\\(--'+c+',(#[a-f0-9]+)'))[1]:view.css.match(new RegExp('--'+c+':(#[a-f0-9]+)'))[1];
    return rgb(hex);
  };
  return ['valenziale','grammaticale','logica'].map(vista=>{
    const $=load(view.scheda(dossier,f.id,vista,icone,stampata)),s=$('.g-sheet'),box=s.find('details.g-legend-box');
    const legendaIniziale={numero:box.length,aperta:box.attr('open')!==undefined,titolo:box.children('summary').text(),visibile:true,voci:box.find('.g-key').toArray().map(n=>({chiave:$(n).attr('data-key'),visibile:box.attr('open')!==undefined}))};
    box.attr('open','');
    const icon=e=>{const i=e.find('svg.g-icon').first();return {nome:i.attr('data-icon'),visibile:true,forma:i.children().toArray().map(n=>[n.tagName,{...n.attribs}])};};
    const nodi=s.find('[data-node]').toArray().map(n=>{const e=$(n);return {id:e.attr('data-node'),ruolo:e.attr('data-role'),area:e.attr('data-band'),sottinteso:e.attr('data-implicit')==='true',testo:e.find('.g-word').first().text(),etichetta:e.find('.g-role').first().text(),tondo:'normal',corsivo:'italic',colore:sfondo(e),bordo:e.attr('data-implicit')==='true'?'dashed':'solid',visibile:true,icona:icon(e)};});
    const spazio=stampata?32:larghezza<=440?16:40;
    // Colori del foglio e delle linee scritti qui come attesi indipendenti, non letti dal CSS.
    const carta=tema==='chiaro'?'rgb(255, 255, 255)':'rgb(34, 41, 51)',tinta=tema==='chiaro'?'rgb(101, 109, 119)':'rgb(195, 203, 215)';
    const linee=vista==='valenziale'?JSON.parse(s.find('.g-diagram').attr('data-links')).map(l=>({...l,tratto:l.tipo==='circostante'?'5px, 4px':'none',colore:tinta,visibile:true,estremiCorretti:true,...(l.tipo==='circostante'?{corridoio:{areaEsterna:'circostanti',areaInterna:'nucleo',contornoEsterno:100,contornoInterno:100+spazio,xVerticale:100+spazio/2,xFineVerticale:100+spazio/2,yInizioVerticale:600,yFineVerticale:300,distanzaEsterna:spazio/2,distanzaInterna:spazio/2}}:{})})):[];
    return {frase:s.attr('data-frase'),vista:s.attr('data-vista'),testo:s.children('.g-word').text(),visibile:true,carta,
      statoLegenda:{numero:box.length,aperta:box.attr('open')!==undefined,titolo:box.children('summary').text(),visibile:true},...(stampata?{}:{legendaIniziale}),
      rientri:s.find('[data-area]').toArray().map(n=>{const area=$(n).attr('data-area'),[verticale,laterale,nucleo]=stampata?[12,32,54]:larghezza<=440?[10,16,32]:[16,40,64];return {area,sopra:verticale,sotto:verticale,destra:laterale,sinistra:area==='nucleo'?nucleo:laterale,bordo:stampata?1:1.5};}),
      legenda:s.find('.g-legend .g-key').toArray().map(n=>{const e=$(n);return {chiave:e.attr('data-key'),testo:e.text(),colore:sfondo(e),visibile:true,icona:icon(e)};}),
      nodi,numeroNodi:nodi.length,diagrammi:s.find('.g-diagram').length,aree:s.find('[data-area]').toArray().map(n=>$(n).attr('data-area')),linee,numeroLinee:linee.length,
      parole:s.find('[data-word-id]').toArray().map(n=>{const e=$(n),w=e.find('.g-gram-word');return {id:e.attr('data-word-id'),testo:w.find('strong').text(),categoria:w.find('[data-key]').attr('data-key'),colore:sfondo(w),visibile:true,icona:icon(w),dimensioneParola:stampata?15:24,pesoParola:700,chipSotto:true,colonneTratti:stampata?4:2,
        tratti:e.find('.g-trait').toArray().map(t=>{const n=$(t),testa=n.hasClass('g-trait-head');return {chiave:n.attr('data-trait'),etichetta:n.find('.g-trait-label').text(),valore:n.find('.g-trait-value').text(),stileEtichetta:testa?'normal':'italic',stileValore:'normal',pesoEtichetta:testa?700:400,pesoValore:400,dimensioneValore:stampata?12:16,visibile:true};})};})};
  });
}
// La stampa parte sempre dal tema scuro scelto a schermo e deve uscire con i colori chiari.
function misuraSintetica(frasi,tema,larghezza) {
  const stampata=larghezza===688,schede=frasi.flatMap(f=>schedeSintetiche(f,stampata?'chiaro':tema,stampata,larghezza)),val=schede.filter(s=>s.vista==='valenziale');
  const {load}=require('cheerio'),$=load(stampata?view.stampa({...dossier,frasi},icone):'');
  const pagine=$('.g-page').toArray().map(n=>{const s=$(n).find('.g-sheet');return {frase:s.attr('data-frase')||null,vista:s.attr('data-vista')||null,altezza:300};});
  const linee=val.reduce((n,s)=>n+s.linee.length,0);
  const pagina=stampata||tema==='chiaro'?{sfondo:stampata?'rgb(255, 255, 255)':'rgb(244, 245, 247)',testo:'rgb(32, 36, 43)'}:{sfondo:'rgb(22, 28, 36)',testo:'rgb(242, 244, 248)'};
  return {tipo:stampata?'stampa':'schermo',schede,pagine,errori:[],fontPronti:true,larghezzaReale:larghezza,temaReale:stampata?'scuro':tema,diagrammi:val.length,nodi:val.reduce((n,s)=>n+s.nodi.length,0),aree:val.reduce((n,s)=>n+s.aree.length,0),linee,pagina,
    ...(stampata?{inizio:{tema:'scuro',larghezza:320,lineeStampa:linee}}:{})};
}
function resaSintetica() {
  return {stato:'passato',rete:[],runtime:{eseguibile:process.execPath,electron:'41.10.7',chromium:'sintetico',node:process.versions.node},prove:dossier.frasi.flatMap((f,i)=>['chiaro','scuro'].flatMap(tema=>[320,736,1024].map(larghezza=>({frase:f.id,tema,larghezza,...misuraSintetica([f],tema,larghezza),cattura:{scala:1,larghezzaViewport:larghezza,altezzaViewport:1800,altezzaPagina:1800,altezzaRichiesta:1800},immagine:{nome:stampa.nomeImmagine(i,tema,larghezza),sha256:'a'.repeat(64),larghezza,altezza:1800}}))))};
}
// Geometria simulata per esercitare layout e osservatore reali, senza Chromium.
function diagrammaSimulato(f,spazio,bordo=1.5) {
  const {load}=require('cheerio'),$=load('<main id="banco">'+view.scheda(dossier,f.id,'valenziale',icone)+'</main>'),cache=new Map();
  const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  const esterno=50,nucleo=esterno+bordo+spazio;
  const style=el=>({visibility:'visible',display:'block',opacity:'1',borderLeftWidth:bordo+'px',stroke:'rgb(101, 109, 119)',strokeWidth:'1.6px',strokeDasharray:el.dataset.link==='circostante'?'5px, 4px':'none'});
  function wrap(n){
    if(!n)return null;if(cache.has(n))return cache.get(n);
    const el={
      get textContent(){return $(n).text();},get tagName(){return n.tagName;},
      get dataset(){return Object.fromEntries(Object.entries(n.attribs||{}).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v]));},
      get attributes(){return Object.entries(n.attribs||{}).map(([name,value])=>({name,value}));},
      get children(){return $(n).children().toArray().map(wrap);},
      get ownerDocument(){return {defaultView:{getComputedStyle:style}};},
      get open(){return $(n).attr('open')!==undefined;},
      get innerHTML(){return $(n).html();},set innerHTML(html){$(n).html(html);},
      getAttribute:k=>$(n).attr(k),setAttribute:(k,v)=>$(n).attr(k,v),
      querySelectorAll(sel){return (sel.startsWith(':scope > ')?$(n).children(sel.slice(9)):$(n).find(sel)).toArray().map(wrap);},
      querySelector(sel){return this.querySelectorAll(sel)[0]||null;},closest(sel){return wrap($(n).closest(sel)[0]);},contains(e){return this===e||$(n).find('*').toArray().some(c=>wrap(c)===e);},
      getBoundingClientRect(){
        if($(n).is('.g-diagram'))return rect(20,100,600,800);
        if(this.dataset.area==='circostanti')return rect(esterno,130,540,700);
        if(this.dataset.area==='nucleo')return rect(nucleo,170,400,400);
        if(this.dataset.area==='espansioni')return rect(20,100,600,800);
        if(this.dataset.node){const i=$('[data-node]').toArray().indexOf(n);return rect(nucleo+64,210+i*90,200,60);}
        return rect(0,0,600,900);
      },
      getScreenCTM:()=>({a:1,b:0,c:0,d:1,e:20,f:100}),
      getTotalLength(){const p=this.punti();return p.slice(1).reduce((s,q,i)=>s+Math.hypot(q.x-p[i].x,q.y-p[i].y),0);},
      getPointAtLength(t){const p=this.punti();for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],len=Math.hypot(b.x-a.x,b.y-a.y);if(t<=len)return {x:a.x+(b.x-a.x)*t/len,y:a.y+(b.y-a.y)*t/len};t-=len;}return p.at(-1);},
      punti(){const [ax,ay,x,by,bx]=$(n).attr('d').match(/[-+]?[\d.]+(?:e[-+]?\d+)?/gi).map(Number);return [{x:ax,y:ay},{x,y:ay},{x,y:by},{x:bx,y:by}];}
    };cache.set(n,el);return el;
  }
  const host=wrap($('#banco')[0]);
  const context={document:{querySelector:()=>host,body:{dataset:{theme:'chiaro'}},documentElement:{scrollWidth:1024},fonts:{status:'loaded',check:()=>true},createRange:()=>({selectNodeContents(){},getClientRects:()=>[]})},window:{innerWidth:1024},getComputedStyle:style,
    DOMPoint:class{constructor(x,y){this.x=x;this.y=y;}matrixTransform(m){return {x:this.x*m.a+this.y*m.c+m.e,y:this.x*m.b+this.y*m.d+m.f};}}};
  vm.createContext(context);
  return {host,esterno:esterno+bordo,nucleo,osserva:()=>JSON.parse(JSON.stringify(vm.runInContext('('+stampa.controllaDOM.toString()+')(false,'+stampa.visibileDOM.toString()+')',context)))};
}
test('ADMIN 4 · layout: tratteggio al centro del corridoio DOM, estremi e linee piene invariati',()=>{
  let linee=0;
  for(const spazio of [16,40,32,53])for(const f of dossier.frasi){
    const dom=diagrammaSimulato(f,spazio);view.layout(dom.host);
    for(const p of dom.host.querySelectorAll('.g-lines path')){
      const [a,inizio,fine,b]=p.punti(),d=dom.host.querySelector('.g-diagram').getBoundingClientRect();
      const nodi=dom.host.querySelectorAll('[data-node]'),ra=nodi.find(n=>n.dataset.node===p.dataset.da).getBoundingClientRect(),rb=nodi.find(n=>n.dataset.node===p.dataset.a).getBoundingClientRect();
      assert.deepEqual(a,{x:ra.left-d.left,y:ra.top+ra.height/2-d.top});assert.deepEqual(b,{x:rb.left-d.left,y:rb.top+rb.height/2-d.top});
      assert.equal(inizio.x,fine.x);
      if(p.dataset.link==='circostante'){linee++;assert.equal(inizio.x+d.left-dom.esterno,spazio/2,'Distanza dal contorno esterno');assert.equal(dom.nucleo-inizio.x-d.left,spazio/2,'Distanza dal nucleo');}
      else assert.equal(inizio.x,Math.min(a.x,b.x)-10,'Linea piena invariata');
    }
  }
  assert.equal(linee,4);
});
test('ADMIN 4 · osservatore serializzato: distanze lette dal percorso SVG e dai contorni',()=>{
  for(const spazio of [16,40,32,53]){
    const dom=diagrammaSimulato(dossier.frasi[0],spazio);view.layout(dom.host);
    const path=dom.host.querySelector('[data-link="circostante"]');
    for(const scarto of [spazio/2,4,0]){
      const [a,,,b]=path.punti(),x=dom.nucleo-20-scarto;path.setAttribute('d',`M ${a.x} ${a.y} H ${x} V ${b.y} H ${b.x}`);
      const scheda=dom.osserva().schede[0],linee=scheda.linee,osservate=linee.filter(l=>l.tratto==='5px, 4px');assert.equal(osservate.length,1);
      assert.deepEqual(scheda.rientri.map(r=>[r.area,r.bordo]),[['espansioni',1.5],['circostanti',1.5],['nucleo',1.5]],'contorni letti dal DOM');
      assert.deepEqual(osservate[0].corridoio,{areaEsterna:'circostanti',areaInterna:'nucleo',contornoEsterno:dom.esterno,contornoInterno:dom.nucleo,xVerticale:x+20,xFineVerticale:x+20,yInizioVerticale:a.y+100,yFineVerticale:b.y+100,distanzaEsterna:spazio-scarto,distanzaInterna:scarto});
    }
  }
});
test('ADMIN 4 · ricevute: centro entro 1 px, vecchi 4 px, contorni e linee mancanti rifiutati',()=>{
  const f=dossier.frasi[0];
  for(const tema of ['chiaro','scuro'])for(const larghezza of [320,736,1024,688]){
    const frasi=larghezza===688?dossier.frasi:[f],m=misuraSintetica(frasi,tema,larghezza),spazio=larghezza===688?32:larghezza<=440?16:40;
    assert.deepEqual(stampa.verificaMisura(dossier,m,frasi,tema,larghezza),[]);
    const prova=(scarto)=>{const bad=copia(m),c=bad.schede[0].linee.find(l=>l.tipo==='circostante').corridoio;c.xVerticale=c.xFineVerticale=c.contornoInterno-scarto;c.distanzaInterna=scarto;c.distanzaEsterna=spazio-scarto;return bad;};
    assert.deepEqual(stampa.verificaMisura(dossier,prova(spazio/2+0.5),frasi,tema,larghezza),[]);
    for(const scarto of [4,0,spazio,-2,spazio/2+0.51])assert.ok(stampa.verificaMisura(dossier,prova(scarto),frasi,tema,larghezza).some(e=>/Corridoio tratteggiato/.test(e)),String(scarto));
    for(const rompi of [s=>delete s.linee.at(-1).corridoio,s=>{s.linee.pop();s.numeroLinee--;},s=>{s.linee.push(copia(s.linee.at(-1)));s.numeroLinee++;},s=>s.linee.at(-1).corridoio.distanzaInterna=0,s=>s.linee.at(-1).corridoio.xVerticale=null,s=>s.linee.at(-1).corridoio.areaInterna='espansioni']){
      const bad=copia(m);rompi(bad.schede[0]);assert.ok(stampa.verificaMisura(dossier,bad,frasi,tema,larghezza).length);
    }
  }
  // L'atteso segue il dossier, anche quando cambia l'identità del circostante.
  const d=copia(dossier);d.frasi[0].valenziale.circostanti[0].id='circostante-altro';
  assert.ok(stampa.verificaMisura(d,misuraSintetica([f],'chiaro',1024),[d.frasi[0]],'chiaro',1024).some(e=>/Legame assente/.test(e)));
});
test('ADMIN · ogni misura e ogni elemento confrontati col dossier, anche se errori è vuoto',()=>{
  const r=resaSintetica();assert.deepEqual(stampa.verificaResa(dossier,r,{verifica:true,pdf:false}),[]);
  const mutazioni=[
    ['zero prove',r=>r.prove=[]],['prova ripetuta',r=>r.prove[1]=copia(r.prove[0])],
    ['zero diagrammi',r=>r.prove[0].diagrammi=0],['zero nodi',r=>r.prove[0].nodi=0],['zero aree',r=>r.prove[0].aree=0],
    ['font non booleano',r=>r.prove[0].fontPronti='true'],['viewport reale',r=>r.prove[0].larghezzaReale=1024],['tema reale',r=>r.prove[0].temaReale='scuro'],
    ['frase realmente disegnata',r=>r.prove[0].schede[0].testo='Un’altra frase.'],['ID disegnato',r=>r.prove[0].schede[0].frase='F02'],
    ['zero schede',r=>r.prove[0].schede=[]],['zero nodi osservati',r=>r.prove[0].schede[0].nodi=[]],['ruolo',r=>r.prove[0].schede[0].nodi[1].etichetta='2 · soggetto'],
    ['corsivo',r=>r.prove[0].schede[0].nodi[0].corsivo='normal'],['parola non tonda',r=>r.prove[0].schede[0].nodi[0].tondo='italic'],
    ['nodo invisibile',r=>r.prove[0].schede[0].nodi[0].visibile=false],['colore reale',r=>r.prove[0].schede[0].nodi[0].colore='rgb(0, 0, 0)'],
    ['icona mancante',r=>r.prove[0].schede[0].nodi[0].icona=null],['SVG vuoto',r=>r.prove[0].schede[0].nodi[0].icona.forma=[]],
    ['fascia errata',r=>r.prove[0].schede[0].nodi[0].area='espansioni'],['aree assenti',r=>r.prove[0].schede[0].aree=[]],
    ['linee assenti',r=>r.prove[0].schede[0].linee=[]],['linea invertita',r=>{const l=r.prove[0].schede[0].linee[0];[l.da,l.a]=[l.a,l.da];}],
    ['tratteggio mancante',r=>r.prove[0].schede[0].linee.at(-1).tratto='none'],['linea piena errata',r=>r.prove[0].schede[0].linee[0].tratto='5px, 4px'],
    ['estremo spostato',r=>r.prove[0].schede[0].linee[0].estremiCorretti=false],['linea invisibile',r=>r.prove[0].schede[0].linee[0].visibile=false],
    ['legenda vuota',r=>r.prove[0].schede[1].legenda=[]],['legenda letta ma sbagliata',r=>r.prove[0].schede[1].legenda[0].testo='Verbo'],
    ['F08 colore pronome',r=>r.prove.find(p=>p.frase==='F08').schede[1].parole[1].colore='rgb(220, 239, 224)'],
    ['F08 colore oggetto',r=>r.prove.find(p=>p.frase==='F08').schede[2].nodi.find(n=>n.ruolo==='complemento_oggetto').colore='rgb(231, 232, 236)'],
    ['PNG assente',r=>delete r.prove[0].immagine],['PNG nome traversale',r=>r.prove[0].immagine.nome='../fuori.png'],
    ['PNG dimensioni',r=>r.prove[0].immagine.larghezza=1],['runtime assente',r=>delete r.runtime],['richiesta rete',r=>r.rete=['https:']],
    ['errore geometrico',r=>r.prove[0].errori=['sovrapposizione']]
  ];
  for(const [nome,rompi] of mutazioni){const bad=copia(r);rompi(bad);assert.ok(stampa.verificaResa(dossier,bad,{verifica:true,pdf:false}).length,nome);}
  const print={...r,prove:[{tipo:'stampa',...misuraSintetica(dossier.frasi,'chiaro',688)}]};
  assert.deepEqual(stampa.verificaResa(dossier,print,{verifica:false,pdf:true}),[]);
  print.prove[0].schede.pop();assert.ok(stampa.verificaResa(dossier,print,{verifica:false,pdf:true}).length);
});
test('ADMIN · PNG realmente su disco, nessun percorso derivato dall’ID; PDF falso rifiutato',()=>{
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'0150-file-prove-'));
  try{
    const nome=stampa.nomeImmagine(0,'chiaro',320);assert.equal(nome,'frase-01-chiaro-320.png');assert.throws(()=>stampa.nomeImmagine('../F01','chiaro',320));
    const p={immagine:{nome,larghezza:1,altezza:1,sha256:''}};
    assert.throws(()=>stampa.verificaImmagini(out,[p]),/ENOENT/);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK1sAAAAASUVORK5CYII=','base64');
    fs.writeFileSync(path.join(out,nome),png);p.immagine.sha256=sha(path.join(out,nome));stampa.verificaImmagini(out,[p]);
    p.immagine.altezza=2;assert.throws(()=>stampa.verificaImmagini(out,[p]));p.immagine.altezza=1;
    fs.unlinkSync(path.join(out,nome));fs.symlinkSync(input,path.join(out,nome));assert.throws(()=>stampa.verificaImmagini(out,[p]),/non regolare/);
    assert.throws(()=>stampa.verificaPDF(out,dossier),/ENOENT/);
    fs.writeFileSync(path.join(out,'campione.pdf'),'%PDF-'+'.'.repeat(95));assert.throws(()=>stampa.verificaPDF(out,dossier),/non valido/);
    fs.writeFileSync(path.join(out,'campione.pdf'),'%PDF-'+'.'.repeat(1000));assert.throws(()=>stampa.verificaPDF(out,dossier),/non leggibile/);
    for(const numero of [24,34,36,39]){fs.writeFileSync(path.join(out,'campione.pdf'),creaPDF(numero));assert.throws(()=>stampa.verificaPDF(out,dossier),/pagine\/frasi mancanti/);}
    fs.writeFileSync(path.join(out,'campione.pdf'),creaPDF(35));
    assert.equal(stampa.verificaPDF(out,dossier).pagine,35);assert.equal(stampa.verificaPDF(out,dossier).pagineAttese,35);
    const sette={...dossier,frasi:dossier.frasi.slice(0,7)};
    fs.writeFileSync(path.join(out,'campione.pdf'),creaPDF(31));assert.equal(stampa.verificaPDF(out,sette).pagineAttese,31);
    fs.writeFileSync(path.join(out,'campione.pdf'),creaPDF(35));
    const altro=copia(dossier);altro.frasi[0].testo='Frase assente nel PDF.';assert.throws(()=>stampa.verificaPDF(out,altro),/frasi mancanti/);
  }finally{fs.rmSync(out,{recursive:true,force:true});}
});
// Electron simulato in Node: esegue avvia() vero e registra, in ordine, finestra, script e comandi.
// La pagina non esiste: le risposte agli osservatori sono ricevute sintetiche, non misure di Chromium.
async function avviaFinto(flags) {
  const out=fs.mkdtempSync(path.join(os.tmpdir(),'0150-loadfile-')),caricamenti=[],profili=[],eventi=[];
  const misura=misuraSintetica(dossier.frasi,'scuro',688),stato={};
  fs.writeFileSync(path.join(out,'dossier.json'),JSON.stringify(dossier));fs.writeFileSync(path.join(out,'campione.html'),'x'.repeat(1600000));
  const finto={app:{setPath:(_k,p)=>profili.push(p),commandLine:{appendSwitch(){}},whenReady:async()=>{},exit:c=>stato.uscita=c},session:{defaultSession:{webRequest:{onBeforeRequest:f=>stato.controlloRete=f},setPermissionRequestHandler(){}}},BrowserWindow:class{
    webContents={setWindowOpenHandler(){},on(){},executeJavaScript:async s=>{eventi.push(['js',s]);return s.startsWith('(function controllaDOM')?copia(misura):s.startsWith('(function osservaInizio')?copia(misura.inizio):undefined;},
      debugger:{attach(){eventi.push(['debugger'])},sendCommand:async(c,p)=>{eventi.push(['cdp',c,p]);},detach(){}},printToPDF:async()=>{eventi.push(['pdf']);return Buffer.from('%PDF-simulato');}};
    loadURL(){throw new Error('Non usare data URL');}async loadFile(p){caricamenti.push(p);}setContentSize(w,h){eventi.push(['finestra',w,h]);}isDestroyed(){return false;}destroy(){}
  }};
  const mod={exports:{}},req=n=>n==='electron'?finto:require(n.startsWith('../../')?path.resolve(root,'tools/grammatica',n):n);
  const processo={argv:['node','stampa.cjs','--out',out,...flags],execPath:process.execPath,versions:{...process.versions,electron:'41.10.7',chrome:'simulato'},exit(){throw new Error('uscita inattesa');}};
  const esegui=new Function('require','module','process','__dirname','console',fs.readFileSync(path.join(root,'tools/grammatica/stampa.cjs'),'utf8')+'\nreturn avvia();');
  try{await esegui(req,mod,processo,path.join(root,'tools/grammatica'),{log(){},error(){}});}
  catch(e){fs.rmSync(out,{recursive:true,force:true});for(const p of new Set(profili))fs.rmSync(p,{recursive:true,force:true});throw e;}
  return {out,caricamenti,eventi,misura,...stato,resa:JSON.parse(fs.readFileSync(path.join(out,'resa.json'))),pulisci(){fs.rmSync(out,{recursive:true,force:true});for(const p of new Set(profili))fs.rmSync(p,{recursive:true,force:true});}};
}
test('ADMIN · caricamento loadFile e rete limitata al file del giro (Electron simulato in Node)',async()=>{
  const g=await avviaFinto(['--pdf']);
  try{
    assert.deepEqual(g.caricamenti,[fs.realpathSync(path.join(g.out,'campione.html'))]);assert.equal(g.uscita,0,g.resa.errore);
    const pagina=require('node:url').pathToFileURL(g.caricamenti[0]).href;
    for(const [url,cancel] of [[pagina,false],[pagina+'?altro',true],['file:///etc/passwd',true],['https://example.test',true],['data:text/html,<p>altro</p>',true]])g.controlloRete({url},r=>assert.equal(r.cancel,cancel));
    assert.equal(g.resa.runtime.electron,'41.10.7');assert.equal(g.resa.runtime.eseguibile,process.execPath);
  }finally{g.pulisci();}
});

for(const fase of ['pdf','viewport'])test('ADMIN · processo padre: '+fase+' mancante/falso rifiutato (solo Node)',{
  skip:fase==='viewport'&&process.env.MAPPAI_GRAMMATICA_INPUT?'Matrice del lanciatore provata dalla suite esterna, senza ricorsione.':false
},()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'0150-ricevute-'));
  const fake=path.join(scratch,'sostituto-node.cjs'),report=path.join(scratch,'report.json');
  const script=`#!/usr/bin/env node
// Sostituto Node: NON è Electron, non misura DOM e non certifica resa.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const out=process.argv[process.argv.indexOf('--out')+1];
const r=JSON.parse(fs.readFileSync(${JSON.stringify(report)}));
r.giroInput=crypto.createHash('sha256').update(fs.readFileSync(path.join(out,'dossier.json'))).digest('hex');
r.runtime.eseguibile=__filename;
console.log('MAPPAI_GRAMMATICA_AVVIO '+r.giroInput);
if(r.pdfFalso){fs.writeFileSync(path.join(out,'campione.pdf'),'%PDF-'+'.'.repeat(95));delete r.pdfFalso;}
fs.writeFileSync(path.join(out,'resa.json'),JSON.stringify(r));
`;
  fs.writeFileSync(fake,script,{mode:0o700});
  const esegui=(nome,resa,flags)=>{
    fs.writeFileSync(report,JSON.stringify(resa));const out=path.join(scratch,nome);
    const env={...process.env,MAPPAI_GRAMMATICA_ELECTRON_BIN:fake};delete env.NODE_TEST_CONTEXT;
    const r=spawnSync(process.execPath,[path.join(root,'tools/grammatica/campione.mjs'),'--input',input,'--out',out,...flags],{cwd:scratch,env,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
    assert.notEqual(r.status,0,nome);const receipt=JSON.parse(fs.readFileSync(path.join(out,'verifica.json')));
    assert.equal(receipt.concluso,false);assert.equal(receipt.esiti.resa.stato,'fallito');
    assert.equal(receipt.ambiente.electron.eseguibile,fs.realpathSync(fake));assert.equal(receipt.ambiente.electron.override,true);assert.equal(receipt.ambiente.electron.runtime.electron,'41.10.7');
    return receipt;
  };
  try{
    const r=resaSintetica();
    const stampaAssente={...r,prove:[{tipo:'stampa',...misuraSintetica(dossier.frasi,'chiaro',688)}]};
    if(fase==='pdf')for(const falso of [false,true]){
      const receipt=esegui(falso?'pdf-falso':'pdf-assente',{...stampaAssente,pdfFalso:falso},['--pdf']);
      assert.equal(receipt.esiti.stampa.stato,'fallito');assert.match(receipt.errore.messaggio,falso?/PDF assente o non valido/:/ENOENT/);
    }
    // Le due prove del lanciatore con --verifica si fanno solo nella suite esterna.
    if(fase==='viewport'){
      esegui('png-assenti',r,['--verifica']);
      const vuoto=copia(r);for(const p of vuoto.prove){p.diagrammi=0;p.nodi=0;p.aree=0;p.schede=[];delete p.immagine;}
      const receipt=esegui('misure-vuote',vuoto,['--verifica']);
      assert.match(receipt.esiti.resa.dettaglio,/Totali diagrammi\/aree\/nodi errati/);
    }
  }finally{fs.rmSync(scratch,{recursive:true,force:true});}
});

test('ADMIN 2 · caricamento reale CommonJS e import dinamico: avvio solo nel main Electron simulato',()=>{
  const file=path.join(root,'tools/grammatica/stampa.cjs');
  for(const modo of ['require','import'])for(const electron of [false,true]){
    const source=`const Module=require('node:module');
      const originale=Module._load;Module._load=function(n,...args){if(n==='electron')throw new Error('AVVIO_ELECTRON_SIMULATO');return originale.call(this,n,...args);};
      ${electron?"Object.defineProperty(process.versions,'electron',{value:'41.10.7'});process.type='browser';":''}
      (async()=>{${modo==='import'?`await import(${JSON.stringify(require('node:url').pathToFileURL(file).href)})`:`require(${JSON.stringify(file)})`};console.log('MODULO_LETTO');})().catch(e=>{console.error(e);process.exitCode=2;});`;
    const r=spawnSync(process.execPath,['-e',source],{encoding:'utf8',timeout:10000});
    if(electron){assert.equal(r.status,1,r.stderr);assert.match(r.stderr,/AVVIO_ELECTRON_SIMULATO/);}
    else {assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/MODULO_LETTO/);assert.equal(r.stderr,'');}
  }
});

test('ADMIN 2 · PNG a scala 1 e 2, altezza intera richiesta e viewport osservato',()=>{
  const originale=resaSintetica();
  for(const scala of [1,1.25,2]){
    const r=copia(originale);
    for(const p of r.prove){p.cattura={scala,larghezzaViewport:p.larghezza,altezzaViewport:1800,altezzaPagina:1800,altezzaRichiesta:1800};p.immagine.larghezza=Math.round(p.larghezza*scala);p.immagine.altezza=Math.round(1800*scala);}
    assert.deepEqual(stampa.verificaResa(dossier,r,{verifica:true,pdf:false}),[],String(scala));
    for(const rompi of [p=>delete p.cattura,p=>p.cattura.scala=0,p=>p.cattura.scala='2',p=>p.cattura.altezzaViewport=900,p=>p.cattura.altezzaPagina=1801,p=>p.cattura.altezzaRichiesta=0,p=>p.cattura.larghezzaViewport++,p=>p.immagine.altezza--,p=>p.immagine.larghezza--]){
      const bad=copia(r);rompi(bad.prove[0]);assert.ok(stampa.verificaResa(dossier,bad,{verifica:true,pdf:false}).length);
    }
  }
});

test('ADMIN 2 · TAP interno: quantità e nomi dei due salti dichiarati, mai zero o quasi tutto saltato',()=>{
  const salti=['G04/G13 · verifica riferita al JSON del giro, prima di qualsiasi stampa','ADMIN · processo padre: viewport mancante/falso rifiutato (solo Node)'];
  // Il numero dichiarato viene da stampa.cjs; qui si prova come valutaTest lo usa, non quanto vale.
  const N=stampa.valutaTest({status:0,stdout:''}).attesi.tests;assert.ok(N>100);
  const tap=(n=N,skip=salti)=>Array.from({length:n},(_,i)=>`ok ${i+1} - ${i<skip.length?skip[i]+' # SKIP motivo':'prova '+i}`).join('\n')+`\n# tests ${n}\n# pass ${n-skip.length}\n# fail 0\n# cancelled 0\n# skipped ${skip.length}\n# todo 0\n`;
  const esito=stdout=>stampa.valutaTest({status:0,stdout});
  assert.equal(esito(tap()).ok,true);assert.equal(esito(tap()).conteggi.pass,N-2);
  for(const t of [tap(0,[]),tap(1,[]),tap(N,Array.from({length:N-1},(_,i)=>'salto '+i)),tap(N,['ignoto',salti[1]]),tap(N,[]),tap(N-1),tap(N+1),tap(132),tap().replace('# pass '+(N-2),'# pass 1'),tap()+'# tests '+N+'\n',tap().replace('ok 10 -','not ok 10 -')])assert.equal(esito(t).ok,false);
  assert.equal(stampa.valutaTest({status:1,stdout:tap()}).ok,false);
  assert.equal(stampa.valutaTest({status:0,stdout:tap(),error:new Error('timeout')}).ok,false);
});

test('ADMIN 2 · figlio Node: segnale del giro, avvio silenzioso e timeout dopo avvio',async()=>{
  const giroInput='b'.repeat(64),inizio=Date.now();
  const esegui=(source,opzioni={})=>stampa.eseguiBanco(process.execPath,['-e',source],{cwd:root,env:process.env,giroInput,avvioMs:400,tempoMs:1200,...opzioni});
  const buono=await esegui(`console.log('MAPPAI_GRAMMATICA_AVVIO '+${JSON.stringify(giroInput)});`);
  assert.equal(buono.status,0);assert.equal(buono.avvioConfermato,true);assert.equal(buono.errore,null);
  for(const source of ["setInterval(()=>{},1000)","console.log('MAPPAI_GRAMMATICA_AVVIO giro-errato');setInterval(()=>{},1000)","console.log('uscita senza segnale')"]){
    const r=await esegui(source);assert.equal(r.avvioConfermato,false);assert.equal(r.errore,'electron_non_avviato');
  }
  const lento=await esegui(`console.log('MAPPAI_GRAMMATICA_AVVIO '+${JSON.stringify(giroInput)});setInterval(()=>{},1000)`);
  assert.equal(lento.avvioConfermato,true);assert.equal(lento.errore,'banco_timeout');assert.ok(Date.now()-inizio<10000);
});

test('ADMIN 3 · tratti per parola, infinito e forma base condizionale nel markup reale',()=>{
  const {load}=require('cheerio');let parole=0,verbi=0;
  for(const f of dossier.frasi){
    const $=load(view.scheda(dossier,f.id,'grammaticale',icone));
    for(const g of f.grammaticale){
      const r=$('[data-word-id="'+g.segmentoId+'"]'),tratti=r.find('.g-trait');parole++;
      assert.equal(r.find('.g-trait-list').length,1);assert.equal(r.find('.g-gram-word > strong').length,1);assert.equal(r.find('.g-gram-word > [data-key]').length,1);
      assert.equal(tratti.length,Object.keys(g.tratti).length+(g.nonValutati.length?1:0)+(g.categoria==='verbo'?1:0));
      assert.equal(r.find('[data-trait="lemma"]').length,g.categoria==='verbo'?1:0);
      if(g.categoria==='verbo'){verbi++;assert.equal(tratti.first().attr('data-trait'),'lemma');assert.equal(tratti.first().find('.g-trait-label').text(),'Verbo:');assert.equal(tratti.first().find('.g-trait-value').text(),g.lemma);}
      for(const k of Object.keys(g.tratti))assert.equal(r.find('[data-trait="'+k+'"] .g-trait-value').length,1);
    }
  }
  assert.equal(parole,43);assert.equal(verbi,8);
  const d=copia(dossier),f=d.frasi[0];f.testo=f.testo.replace('il quaderno','i quaderni');let fine=0;
  for(const s of f.segmenti){if(s.id==='F01-p06')s.testo='i';if(s.id==='F01-p07')s.testo='quaderni';s.inizio=f.testo.indexOf(s.testo,fine);s.fine=s.inizio+s.testo.length;fine=s.fine;}
  for(const g of f.grammaticale)if(['F01-p06','F01-p07'].includes(g.segmentoId))g.tratti.numero='plurale';
  f.grammaticale[0].lemma='OGGI';assert.equal(core.valida(d).ok,true);
  const $=load(view.scheda(d,'F01','grammaticale',icone));
  assert.equal($('[data-word-id="F01-p01"] [data-trait="lemma"]').length,0);
  assert.equal($('[data-word-id="F01-p07"] [data-trait="lemma"] .g-trait-label').text(),'Forma base:');
  assert.equal($('[data-word-id="F01-p07"] [data-trait="lemma"] .g-trait-value').text(),'quaderno');
});

test('ADMIN 3 · legende chiuse nelle 24 schede, aperte nelle 24 schede di stampa',()=>{
  const {load}=require('cheerio');let n=0;
  for(const f of dossier.frasi)for(const vista of ['grammaticale','logica','valenziale']){
    const $=load(view.scheda(dossier,f.id,vista,icone)),box=$('details.g-legend-box');
    assert.equal(box.length,1);assert.equal(box.attr('open'),undefined);assert.equal(box.children('summary').text(),'Legenda · analisi '+vista);assert.equal(box.find('.g-key').length,7);n++;
  }
  assert.equal(n,24);const $=load(view.stampa(dossier,icone));
  assert.equal($('details.g-legend-box[open]').length,24);assert.equal($('.g-page').length,35);
  assert.equal($('.g-legend-box .g-key').length,168);assert.equal($('em.g-role').length,31+dossier.frasi.flatMap(f=>f.logica.unita).length);
  for(const css of ['font-size:1.5em','font-size:1.25em','padding:16px 40px','padding-left:64px','padding:10px 16px','padding-left:32px','padding:12px 32px','padding-left:54px','grid-template-columns:max-content minmax(0,1fr) max-content minmax(0,1fr)'])assert.ok(view.css.includes(css),css);
});

test('ADMIN 3 · legenda chiusa non visibile anche con rettangoli positivi',()=>{
  const stile=()=>({visibility:'visible',display:'inline-flex',opacity:'1'});
  const visibile=new Function('getComputedStyle','return ('+stampa.visibileDOM.toString()+')')(stile);
  const summary={contains:e=>e===summary},details={open:false,querySelector:()=>summary};
  const voce={getBoundingClientRect:()=>({width:100,height:30}),closest:()=>details};
  assert.equal(visibile(voce),false);details.open=true;assert.equal(visibile(voce),true);
  details.open=false;voce.checkVisibility=()=>true;assert.equal(visibile(voce),false);
  assert.equal(visibile(null),false);
  // DOM simulato in Node: esegue l'osservatore serializzato usato dal banco, non Chromium.
  // Rettangoli e stili sono finti; testo, attributi e struttura vengono dal builder vero.
  const {load}=require('cheerio'),$=load('<main id="banco">'+view.scheda(dossier,'F01','grammaticale',icone)+'</main>'),cache=new Map();
  const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  function wrap(n){
    if(!n)return null;if(cache.has(n))return cache.get(n);
    const el={
      get textContent(){return $(n).text();},get tagName(){return n.tagName;},
      get dataset(){return Object.fromEntries(Object.entries(n.attribs||{}).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),v]));},
      get attributes(){return Object.entries(n.attribs||{}).map(([name,value])=>({name,value}));},
      get children(){return $(n).children().toArray().map(wrap);},
      get open(){return $(n).attr('open')!==undefined;},set open(v){if(v)$(n).attr('open','');else $(n).removeAttr('open');},
      querySelectorAll(sel){return (sel.startsWith(':scope > ')?$(n).children(sel.slice(9)):$(n).find(sel)).toArray().map(wrap);},
      querySelector(sel){return this.querySelectorAll(sel)[0]||null;},closest(sel){return wrap($(n).closest(sel)[0]);},contains(e){return this===e||$(n).find('*').toArray().some(c=>wrap(c)===e);},
      getBoundingClientRect(){return n.tagName==='dt'?rect(0,100,100,24):n.tagName==='dd'?rect(120,100,200,24):n.tagName==='strong'?rect(0,0,100,24):$(n).is('.g-gram-word > .g-key')?rect(0,30,200,24):rect(0,0,600,1000);},
      _node:n
    };cache.set(n,el);return el;
  }
  const context={document:{querySelector:sel=>wrap($(sel)[0]),body:{dataset:{theme:'chiaro'}},documentElement:{scrollWidth:320},fonts:{status:'loaded',check:()=>true},createRange:()=>({selectNodeContents(e){this.e=e;},getClientRects(){return [this.e.getBoundingClientRect()];}})},window:{innerWidth:320},getComputedStyle:e=>({visibility:'visible',display:'block',opacity:'1',fontStyle:e.tagName==='dt'&&!$(e._node).parent().hasClass('g-trait-head')?'italic':'normal',fontWeight:e.tagName==='strong'||(e.tagName==='dt'&&$(e._node).parent().hasClass('g-trait-head'))?'700':'400',fontSize:e.tagName==='strong'?'24px':'16px',backgroundColor:'rgb(1, 2, 3)',gridTemplateColumns:'120px 240px'})};
  vm.createContext(context);
  const osserva=()=>JSON.parse(JSON.stringify(vm.runInContext('('+stampa.controllaDOM.toString()+')(false,'+stampa.visibileDOM.toString()+')',context)));
  let m=osserva();assert.equal(m.schede.length,1);assert.equal(m.schede[0].statoLegenda.aperta,false);assert.equal(m.schede[0].legenda.length,7);assert.ok(m.schede[0].legenda.every(v=>v.visibile===false));
  assert.equal(m.schede[0].parole.length,9);
  const attesi=stampa.attesiFrase(dossier,dossier.frasi[0]).grammaticale;
  for(const p of m.schede[0].parole){const g=attesi.find(g=>g.id===p.id);assert.deepEqual(p.tratti.map(t=>[t.chiave,t.etichetta,t.valore]),g.tratti.map(t=>[t.chiave,t.etichetta,t.valore]));assert.equal(p.colonneTratti,2);assert.equal(p.dimensioneParola,24);assert.equal(p.chipSotto,true);}
  wrap($('details.g-legend-box')[0]).open=true;m=osserva();assert.equal(m.schede[0].statoLegenda.aperta,true);assert.ok(m.schede[0].legenda.every(v=>v.visibile===true));
});

test('ADMIN 3 · ricevute: tratti, legende iniziali, stampa e rientri confrontati con gli attesi',()=>{
  const r=resaSintetica();assert.deepEqual(stampa.verificaResa(dossier,r,{verifica:true,pdf:false}),[]);
  const guasti=[
    ['legenda già aperta',s=>s.legendaIniziale.aperta=true],['inizio assente',s=>delete s.legendaIniziale],
    ['nessuna legenda iniziale',s=>s.legendaIniziale.numero=0],['voci iniziali assenti',s=>s.legendaIniziale.voci=[]],
    ['voce chiusa ma visibile',s=>s.legendaIniziale.voci[0].visibile=true],['apertura non riuscita',s=>s.statoLegenda.aperta=false],
    ['tratti vuoti',s=>s.parole[0].tratti=[]],['etichetta errata',s=>s.parole[0].tratti[0].etichetta='Modo:'],
    ['valore errato',s=>s.parole[0].tratti[0].valore='luogo'],['etichetta tonda',s=>s.parole[0].tratti[0].stileEtichetta='normal'],
    ['valore corsivo',s=>s.parole[0].tratti[0].stileValore='italic'],['verbo assente',s=>s.parole[4].tratti.shift()],
    ['infinito errato',s=>s.parole[4].tratti[0].valore='salutare'],['Verbo non grassetto',s=>s.parole[4].tratti[0].pesoEtichetta=400],
    ['Verbo non in testa',s=>s.parole[4].tratti.reverse()],['infinito piccolo',s=>s.parole[4].tratti[0].dimensioneValore=12],
    ['forma base superflua',s=>s.parole[0].tratti.unshift({...s.parole[4].tratti[0],etichetta:'Forma base:',valore:'oggi'})],
    ['parola piccola',s=>s.parole[0].dimensioneParola=16],['chip in linea',s=>s.parole[0].chipSotto=false],
    ['tratto invisibile',s=>s.parole[0].tratti[0].visibile=false]
  ];
  for(const [nome,rompi] of guasti){const bad=copia(r);rompi(bad.prove[0].schede[1]);assert.ok(stampa.verificaResa(dossier,bad,{verifica:true,pdf:false}).length,nome);}
  const bad=copia(r);bad.prove[0].schede[0].rientri[0].sinistra=12;assert.ok(stampa.verificaResa(dossier,bad,{verifica:true,pdf:false}).length);
  const print={...r,prove:[{tipo:'stampa',...misuraSintetica(dossier.frasi,'chiaro',688)}]};
  assert.deepEqual(stampa.verificaResa(dossier,print,{verifica:false,pdf:true}),[]);
  for(const rompi of [p=>p.pagine=[],p=>p.pagine.pop(),p=>p.pagine.push(copia(p.pagine[0])),p=>p.pagine[1].altezza=1100,p=>p.pagine[1].frase='F08',p=>p.schede[0].statoLegenda.aperta=false,p=>p.schede[0].statoLegenda.numero=0]){
    const b=copia(print);rompi(b.prove[0]);assert.ok(stampa.verificaResa(dossier,b,{verifica:false,pdf:true}).length);
  }
});

// ---------------------------------------------------------------------------------------------
// Quinto giro (M1 dei gate di chiusura): stampa di campione.html da un browser.
// Cascata CSS minima, solo per queste prove: dice quale dichiarazione del foglio vince su un
// elemento (media schermo o stampa, larghezza della finestra, specificità, ordine). Non è un
// motore di layout e non sostituisce Chromium: le misure vere restano al banco e al ⌘P di Giacomo.
function regoleCSS(testo) {
  const out=[];let ordine=0;
  const blocco=(s,media)=>{
    let j=0;
    while(j<s.length){
      const a=s.indexOf('{',j);if(a<0)break;
      const testa=s.slice(j,a).trim();
      if(testa.startsWith('@')){
        let prof=1,k=a+1;while(prof){if(s[k]==='{')prof++;else if(s[k]==='}')prof--;k++;}
        if(testa.startsWith('@media'))blocco(s.slice(a+1,k-1),testa.slice(6).trim());
        j=k;continue;
      }
      const b=s.indexOf('}',a);
      const dich=Object.fromEntries(s.slice(a+1,b).split(';').filter(x=>x.trim()).map(d=>{const p=d.indexOf(':');return [d.slice(0,p).trim(),d.slice(p+1).trim()];}));
      for(const sel of testa.split(','))out.push({sel:sel.trim(),media,dich,ordine:ordine++});
      j=b+1;
    }
  };
  blocco(testo,null);return out;
}
function specificita(sel) {
  const s=sel.replace(/::[\w-]+/g,' x ');
  const classi=/\.[\w-]+|\[[^\]]+\]|:[\w-]+(\([^)]*\))?/g;
  return [(s.match(/#[\w-]+/g)||[]).length,(s.match(classi)||[]).length,(s.replace(classi,' ').replace(/#[\w-]+/g,' ').match(/(^|[\s>+~])[a-z][\w-]*/gi)||[]).length];
}
function cascata(css) {
  const regole=regoleCSS(css),trovate=new Map();
  const attivo=(media,c)=>media===null||(media==='print'?c.stampa:/max-width:\s*\d+px/.test(media)?!c.stampa&&c.larghezza<=Number(media.match(/(\d+)px/)[1]):false);
  const confronta=(a,b)=>{const x=specificita(a.sel),y=specificita(b.sel);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];return a.ordine-b.ordine;};
  const tutte=($,el)=>{if(!trovate.has(el))trovate.set(el,regole.filter(r=>{try{return $(el).is(r.sel);}catch{return false;}}));return trovate.get(el);};
  const vince=($,el,prop,c)=>tutte($,el).filter(r=>r.dich[prop]!==undefined&&attivo(r.media,c)).sort(confronta).at(-1)||null;
  // Valore usato: le proprietà ereditate salgono agli antenati; var(--x,riserva) segue la variabile, «initial» dà la riserva.
  function valore($,el,prop,c,ereditata=false) {
    let v=null;
    for(let p=el;p&&p.type==='tag';p=ereditata?p.parent:null){const r=vince($,p,prop,c);if(r){v=r.dich[prop];break;}}
    if(v===null)return null;
    return v.replace(/var\((--[\w-]+),([^)]+)\)/g,(_,nome,riserva)=>{const x=valore($,el,nome,c,true);return x===null||x==='initial'?riserva.trim():x;});
  }
  return {regole,vince,valore,pulisci:()=>trovate.clear()};
}
const rgb=v=>{if(v==='white')return 'rgb(255, 255, 255)';let h=String(v).slice(1);if(h.length===3)h=[...h].map(c=>c+c).join('');return 'rgb('+[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).join(', ')+')';};
const legamiAttesi=d=>d.frasi.flatMap(f=>stampa.attesiFrase(d,f).legami.map(l=>l.da+'>'+l.a+':'+l.tipo)).sort();

// Pagina vera prodotta dal padre, eseguita in un DOM simulato. I rettangoli sono quelli che un browser
// dà a un sottoalbero display:none (tutti zero) quando la cascata del CSS della pagina lo nasconde a
// schermo; altrimenti sono positivi ma arbitrari. Si contano le linee, non la loro geometria.
function paginaSimulata(html) {
  const {load}=require('cheerio');
  const css=html.match(/<style>([\s\S]*?)<\/style>/)[1],scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  const $=load(html.replace(/<script>[\s\S]*?<\/script>/g,'')),c=cascata(css),cache=new Map(),ascolti={};
  const nascosto=n=>{for(let p=n;p&&p.type==='tag';p=p.parent)if(c.valore($,p,'display',{stampa:false,larghezza:1024})==='none')return true;return false;};
  const tutti=()=>$('*').toArray();
  function wrap(n) {
    if(!n)return null;if(cache.has(n))return cache.get(n);
    const el={
      get dataset(){return Object.fromEntries(Object.entries(n.attribs||{}).filter(([k])=>k.startsWith('data-')).map(([k,v])=>[k.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase()),v]));},
      get textContent(){return $(n).text();},get innerHTML(){return $(n).html();},set innerHTML(h){$(n).html(h);c.pulisci();},
      get ownerDocument(){return documento;},
      setAttribute:(k,v)=>{$(n).attr(k,String(v));c.pulisci();},removeAttribute:k=>{$(n).removeAttr(k);c.pulisci();},getAttribute:k=>$(n).attr(k),
      querySelectorAll:sel=>$(n).find(sel).toArray().map(wrap),querySelector(sel){return this.querySelectorAll(sel)[0]||null;},
      addEventListener(){},removeEventListener(){},replaceChildren(){$(n).empty();},
      getBoundingClientRect(){
        if(nascosto(n))return {left:0,top:0,width:0,height:0,right:0,bottom:0};
        const i=tutti().indexOf(n),left=10+(i%7)*3,top=10+i*2;return {left,top,width:400,height:40,right:left+400,bottom:top+40};
      }
    };cache.set(n,el);return el;
  }
  const documento={getElementById:id=>wrap($('#'+id)[0]),querySelector:sel=>wrap($(sel)[0]),querySelectorAll:sel=>$(sel).toArray().map(wrap),
    fonts:{ready:Promise.resolve()},defaultView:{getComputedStyle:()=>({borderLeftWidth:'1.5px'})}};
  const ctx={document:documento,window:{addEventListener:(t,f)=>(ascolti[t]||=[]).push(f)},console};
  ctx.globalThis=ctx;vm.createContext(ctx);for(const s of scripts)vm.runInContext(s,ctx);
  return {$,ascolti,pronta:()=>new Promise(r=>setImmediate(r)),linee:()=>$('.g-print .g-lines path').toArray().map(p=>p.attribs['data-da']+'>'+p.attribs['data-a']+':'+p.attribs['data-link']).sort()};
}
test('M1 · linee della parte di stampa: già al caricamento e di nuovo a ogni beforeprint, con i media di schermo',async()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'0150-pagina-stampa-'));
  try{
    const r=spawnSync(process.execPath,[path.join(root,'tools/grammatica/campione.mjs'),'--input',input,'--out',path.join(scratch,'giro')],{cwd:scratch,encoding:'utf8',timeout:30000});
    assert.equal(r.status,0,r.stderr);
    const p=paginaSimulata(fs.readFileSync(path.join(scratch,'giro/campione.html'),'utf8')),attesi=legamiAttesi(dossier);
    assert.ok(attesi.length>0);
    // Controllo del DOM simulato: a schermo la parte di stampa è nascosta e dà rettangoli nulli.
    assert.equal(p.$('.g-print').length,1);
    await p.pronta();
    assert.deepEqual(p.linee(),attesi,'linee della parte di stampa dopo il caricamento');
    assert.equal(p.$('.g-print[data-misura]').length,0,'la parte di stampa torna nascosta');
    p.$('.g-print .g-lines').empty();assert.deepEqual(p.linee(),[]);
    assert.equal(p.ascolti.beforeprint?.length,1);
    for(const f of p.ascolti.beforeprint)f();
    assert.deepEqual(p.linee(),attesi,'linee dopo beforeprint, lanciato con i media di schermo');
    assert.equal(p.linee().filter(l=>l.endsWith(':circostante')).length,dossier.frasi.reduce((n,f)=>n+f.valenziale.circostanti.length,0));
    assert.equal(p.$('.g-print[data-misura]').length,0,'la parte di stampa torna nascosta');
  }finally{fs.rmSync(scratch,{recursive:true,force:true});}
});
test('M1 · misura della parte di stampa: a ogni larghezza della finestra la geometria è quella della stampa e la larghezza è quella del foglio',()=>{
  const {load}=require('cheerio'),c=cascata(view.css);
  const $=load('<!doctype html><html><head></head><body data-theme="scuro"><main class="g-app"><div id="banco"></div></main><main class="g-print">'+view.stampa(dossier,icone)+'</main></body></html>');
  const parte=$('.g-print')[0];
  const elementi=[parte,...$('.g-print .g-sheet').toArray().filter(s=>$(s).find('.g-diagram').length),...$('.g-print .g-diagram, .g-print .g-diagram *').toArray()];
  const proprieta=[['display',false],['padding',false],['padding-left',false],['gap',false],['min-height',false],['border',false],['border-radius',false],['border-width',false],['margin',false],['margin-bottom',false],['font-size',true],['line-height',true],['font-weight',true],['font-style',true]];
  const leggi=ctx=>elementi.flatMap(e=>proprieta.map(([p,er])=>c.valore($,e,p,ctx,er)));
  const vera=leggi({stampa:true,larghezza:688});
  assert.equal(vera[0],'block');
  let confronti=0;
  for(const larghezza of [320,736,1024]){
    assert.equal(c.valore($,parte,'display',{stampa:false,larghezza}),'none','a schermo la parte di stampa resta nascosta');
    $(parte).attr('data-misura','');c.pulisci();
    const misura=leggi({stampa:false,larghezza});
    assert.equal(c.valore($,parte,'width',{stampa:false,larghezza}),(210-2*Number(view.css.match(/@page\{size:A4;margin:(\d+)mm\}/)[1]))+'mm','larghezza del foglio A4 meno i margini di @page');
    assert.equal(c.valore($,parte,'visibility',{stampa:false,larghezza}),'hidden');
    $(parte).removeAttr('data-misura');c.pulisci();
    for(const [i,v] of vera.entries()){assert.equal(misura[i],v,larghezza+' px · '+proprieta[i%proprieta.length][0]+' · elemento '+Math.floor(i/proprieta.length));confronti++;}
  }
  assert.ok(confronti>3000,String(confronti));
});
test('M1 · stampa sempre chiara: con «Scuro» a schermo, in stampa fondo, testo, schede, riquadri e linee del tema chiaro',()=>{
  const {load}=require('cheerio'),c=cascata(view.css);
  const pagina=tema=>load('<!doctype html><html><head></head><body data-theme="'+tema+'"><main class="g-app"><div id="banco">'+view.scheda(dossier,'F01','valenziale',icone)+'</div></main><main class="g-print">'+view.stampa(dossier,icone)+'</main></body></html>');
  const chiaro={blu:'#dce7fb',arancio:'#ffead4',verde:'#dcefe0',rosa:'#f8deec',viola:'#eee0fa',turchese:'#d8eff0',grigio:'#e7e8ec'};
  for(const tema of ['scuro','chiaro']){
    const $=pagina(tema),st={stampa:true,larghezza:688};
    $('.g-print .g-lines').first().append('<path data-link="argomento"></path>');
    assert.equal(rgb(c.valore($,$('body')[0],'background',st)),'rgb(255, 255, 255)','fondo pagina · '+tema);
    assert.equal(rgb(c.valore($,$('body')[0],'color',st,true)),'rgb(32, 36, 43)','testo · '+tema);
    for(const s of $('.g-print .g-sheet, .g-print .g-traits').toArray())assert.equal(rgb(c.valore($,s,'background',st)),'rgb(255, 255, 255)','scheda · '+tema);
    for(const s of $('.g-print .g-meta').toArray())assert.equal(rgb(c.valore($,s,'color',st)),'rgb(82, 89, 100)','testo attenuato · '+tema);
    let riquadri=0;
    for(const [nome,hex] of Object.entries(chiaro))for(const e of $('.g-print .g-'+nome).toArray()){riquadri++;assert.equal(rgb(c.valore($,e,'background',st)),rgb(hex),nome+' · '+tema);}
    assert.ok(riquadri>100,String(riquadri));
    assert.equal(rgb(c.valore($,$('.g-print .g-lines path')[0],'stroke',st)),'rgb(101, 109, 119)','linee · '+tema);
  }
  // A schermo il tema scuro resta com'era.
  const $=pagina('scuro'),sc={stampa:false,larghezza:1024};
  assert.equal(rgb(c.valore($,$('body')[0],'background',sc)),'rgb(22, 28, 36)');
  assert.equal(rgb(c.valore($,$('.g-app .g-sheet')[0],'background',sc)),'rgb(34, 41, 51)');
  assert.equal(rgb(c.valore($,$('.g-app .g-blu')[0],'background',sc)),'rgb(38, 63, 102)');
});
test('M1 · banco: la stampa parte dal tema scuro scelto nella pagina, passa da beforeprint e non aggiusta la pagina',async()=>{
  const g=await avviaFinto(['--pdf']);
  try{
    const testi=g.eventi.filter(e=>e[0]==='js').map(e=>e[1]),trova=f=>g.eventi.findIndex(f);
    assert.deepEqual(testi.filter(s=>/MappAIGrammaticaView\.(layout|preparaStampa)/.test(s)),[],'il banco non disegna le linee');
    assert.deepEqual(testi.filter(s=>/theme\s*=\s*["']chiaro/.test(s)),[],'il banco non mette il tema chiaro');
    assert.equal(g.uscita,0,g.resa.errore);
    const passi={
      stretta:trova(e=>e[0]==='finestra'&&e[1]===320),
      tema:trova(e=>e[0]==='js'&&/getElementById\("tema"\)/.test(e[1])&&/"scuro"/.test(e[1])&&/"change"/.test(e[1])),
      inizio:trova(e=>e[0]==='js'&&e[1].startsWith('(function osservaInizio')),
      evento:trova(e=>e[0]==='js'&&/dispatchEvent\(new Event\("beforeprint"\)\)/.test(e[1])),
      media:trova(e=>e[0]==='cdp'&&e[1]==='Emulation.setEmulatedMedia'&&e[2]?.media==='print'),
      foglio:trova(e=>e[0]==='finestra'&&e[1]===688),
      misura:trova(e=>e[0]==='js'&&e[1].startsWith('(function controllaDOM')&&/\)\(true,/.test(e[1])),
      pdf:trova(e=>e[0]==='pdf')
    };
    for(const [nome,i] of Object.entries(passi))assert.ok(i>=0,nome);
    const ordine=Object.values(passi);assert.deepEqual(ordine,[...ordine].sort((a,b)=>a-b),'ordine della strada di stampa');
    assert.deepEqual(g.resa.prove[0].inizio,g.misura.inizio);
  }finally{g.pulisci();}
});
test('M1 · ricevute di stampa: si parte dallo scuro e si osservano colori chiari, linee e fondo; la forma dei giri 07/08 è rifiutata',()=>{
  const m=misuraSintetica(dossier.frasi,'scuro',688),verifica=r=>stampa.verificaMisura(dossier,r,dossier.frasi,'scuro',688);
  assert.deepEqual(verifica(m),[]);assert.equal(m.linee,legamiAttesi(dossier).length);
  const scure=dossier.frasi.flatMap(f=>schedeSintetiche(f,'scuro',true,688));
  const guasti=[
    ['parte di stampa senza linee',b=>{for(const s of b.schede){s.linee=[];s.numeroLinee=0;}b.linee=0;b.inizio.lineeStampa=0;}],
    ['totale delle linee a zero',b=>b.linee=0],['linee assenti prima della stampa',b=>b.inizio.lineeStampa=0],
    ['stampa con i colori scuri',b=>b.schede=copia(scure)],['fondo pagina scuro',b=>b.pagina.sfondo='rgb(22, 28, 36)'],
    ['testo chiaro del tema scuro',b=>b.pagina.testo='rgb(242, 244, 248)'],['scheda scura',b=>b.schede[0].carta='rgb(34, 41, 51)'],
    ['linea scura',b=>b.schede[0].linee[0].colore='rgb(195, 203, 215)'],['tema chiaro messo dal banco',b=>{b.temaReale='chiaro';b.inizio.tema='chiaro';}],
    ['inizio non osservato',b=>delete b.inizio],['finestra iniziale non stretta',b=>b.inizio.larghezza=688],['pagina non osservata',b=>delete b.pagina]
  ];
  for(const [nome,rompi] of guasti){const b=copia(m);rompi(b);assert.ok(verifica(b).length,nome);}
  const vecchia=copia(m);delete vecchia.inizio;delete vecchia.pagina;delete vecchia.linee;vecchia.temaReale='chiaro';
  for(const s of vecchia.schede){delete s.carta;for(const l of s.linee)delete l.colore;}
  assert.ok(verifica(vecchia).length,'forma delle ricevute 07/08');
});
test('G10/G11 · monta e distruggi: testo ostile escapato nella vista interattiva; nessun ascolto né disegno dopo distruggi',async()=>{
  const d=copia(dossier),p='</script><script>globalThis.violato=1</script><img src=x onerror=alert(1)>',escapato=view.escape(p);
  d.frasi[0].titolo='T'+p;d.frasi[0].note=[p];d.frasi[0].contesto=p;d.confronti[0].spiegazione=p;d.riferimenti[0].titolo='R'+p;
  assert.ok(core.valida(d).ok);
  let html='',letture=0,risolviFont;const ascolti=[],osservatori=[];
  class RO{constructor(cb){this.cb=cb;this.collegato=false;osservatori.push(this);}observe(){this.collegato=true;}disconnect(){this.collegato=false;}}
  const host={set innerHTML(h){html=h;},get innerHTML(){return html;},querySelectorAll(){letture++;return [];},
    addEventListener:(t,f)=>ascolti.push([t,f]),removeEventListener:(t,f)=>{const i=ascolti.findIndex(a=>a[0]===t&&a[1]===f);if(i>=0)ascolti.splice(i,1);},replaceChildren(){html='';},
    ownerDocument:{defaultView:{ResizeObserver:RO},fonts:{ready:new Promise(r=>risolviFont=r)}}};
  const b=view.monta(host,d,{icone});
  assert.ok(!html.includes(p));assert.ok(!/<script|<img/i.test(html),'nessun elemento attivo nel markup');
  for(const atteso of ['>F01 · T'+escapato+'</option>','<li>'+escapato+'</li>','>'+escapato+'</p>','R'+escapato])assert.ok(html.includes(atteso),atteso);
  assert.equal(ascolti.length,1);assert.equal(osservatori.length,1);assert.ok(osservatori[0].collegato);
  ascolti[0][1]({target:{dataset:{control:'vista'},value:'logica'}});
  assert.equal(b.stato().vista,'logica');assert.equal(b.stato().fraseId,'F01');assert.ok(!/<script|<img/i.test(html));
  b.distruggi();
  assert.deepEqual(ascolti,[],'nessun ascolto dopo distruggi');assert.equal(osservatori[0].collegato,false);
  assert.equal(html,'');assert.equal(b.stato().dossier,null);
  const prima=letture;osservatori[0].cb();risolviFont();await new Promise(r=>setImmediate(r));
  assert.equal(letture,prima,'nessun disegno dopo distruggi');
});
test('G13 · padre: solo una sottocartella nuova del temporaneo; fuori dal temporaneo o il temporaneo stesso sono rifiutati prima di scrivere',()=>{
  const fuori=path.join(path.parse(os.tmpdir()).root,'mappai-0150-fuori-dal-temporaneo-'+process.pid);
  for(const out of [fuori,os.tmpdir()]){
    const esisteva=fs.existsSync(out);
    const r=spawnSync(process.execPath,[path.join(root,'tools/grammatica/campione.mjs'),'--input',input,'--out',out],{cwd:root,encoding:'utf8',timeout:30000});
    try{assert.notEqual(r.status,0);assert.match(r.stderr,/destinazione_non_ammessa/,out);assert.equal(fs.existsSync(out),esisteva);}
    finally{if(!esisteva&&fs.existsSync(out))fs.rmSync(out,{recursive:true,force:true});}
  }
});
test('G13 · padre: la resa vale solo per il dossier di questo giro (giroInput), con controllo positivo (solo Node)',()=>{
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'0150-giro-input-'));
  const fake=path.join(scratch,'sostituto-node.cjs'),report=path.join(scratch,'report.json'),pdf=path.join(scratch,'valido.pdf');
  fs.writeFileSync(pdf,creaPDF(1+dossier.frasi.length*4+2));
  fs.writeFileSync(fake,`#!/usr/bin/env node
// Sostituto Node: NON è Electron, non misura DOM e non certifica resa.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const out=process.argv[process.argv.indexOf('--out')+1],r=JSON.parse(fs.readFileSync(${JSON.stringify(report)}));
const giro=crypto.createHash('sha256').update(fs.readFileSync(path.join(out,'dossier.json'))).digest('hex');
console.log('MAPPAI_GRAMMATICA_AVVIO '+giro);
r.giroInput=r.giroFalso?'c'.repeat(64):giro;delete r.giroFalso;r.runtime.eseguibile=__filename;
fs.copyFileSync(${JSON.stringify(pdf)},path.join(out,'campione.pdf'));fs.writeFileSync(path.join(out,'resa.json'),JSON.stringify(r));
`,{mode:0o700});
  const resa={stato:'passato',rete:[],runtime:{eseguibile:process.execPath,electron:'41.10.7',chromium:'sintetico',node:process.versions.node},prove:[{tipo:'stampa',...misuraSintetica(dossier.frasi,'scuro',688)}]};
  const esegui=(nome,giroFalso)=>{
    fs.writeFileSync(report,JSON.stringify({...resa,giroFalso}));const out=path.join(scratch,nome);
    const env={...process.env,MAPPAI_GRAMMATICA_ELECTRON_BIN:fake};delete env.NODE_TEST_CONTEXT;
    const r=spawnSync(process.execPath,[path.join(root,'tools/grammatica/campione.mjs'),'--input',input,'--out',out,'--pdf'],{cwd:scratch,env,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
    return {r,receipt:JSON.parse(fs.readFileSync(path.join(out,'verifica.json')))};
  };
  try{
    const buono=esegui('stesso-giro',false);
    assert.equal(buono.r.status,0,buono.r.stderr);assert.equal(buono.receipt.concluso,true);assert.equal(buono.receipt.esiti.resa.stato,'passato');assert.equal(buono.receipt.esiti.stampa.stato,'passato');
    const altro=esegui('altro-giro',true);
    assert.notEqual(altro.r.status,0);assert.match(altro.r.stderr,/banco_fallito/);
    assert.equal(altro.receipt.concluso,false);assert.equal(altro.receipt.esiti.resa.stato,'fallito');
  }finally{fs.rmSync(scratch,{recursive:true,force:true});}
});

// Sesto giro: nel PDF (scala 1) Chromium arrotonda per difetto i contorni a px interi; la misura di
// stampa avviene alla scala dello schermo (2 su Retina), dove 1,5 px resta 1,5. Un contorno vale
// uguale su ogni schermo solo se è un numero intero di px.
function larghezzaContorno(c,$,el,ctx) {
  const lati=['border','border-left','border-width','border-left-width'];
  const r=lati.map(p=>c.vince($,el,p,ctx)).filter(Boolean).sort((a,b)=>{const x=specificita(a.sel),y=specificita(b.sel);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];return a.ordine-b.ordine;}).at(-1);
  if(!r)return null;
  const v=Object.entries(r.dich).find(([k])=>lati.includes(k))[1].match(/(\d+(?:\.\d+)?)px/);
  return v?Number(v[1]):null;
}
test('M1 · contorni degli insiemi: px interi in stampa e nella misura di stampa, 1,5 px a schermo come prima',()=>{
  const {load}=require('cheerio'),c=cascata(view.css);
  const $=load('<!doctype html><html><head></head><body data-theme="scuro"><main class="g-app"><div id="banco">'+view.scheda(dossier,'F01','valenziale',icone)+'</div></main><main class="g-print">'+view.stampa(dossier,icone)+'</main></body></html>');
  const aree=$('.g-print [data-area]').toArray(),schermo=$('.g-app [data-area]').toArray();
  assert.equal(aree.length,dossier.frasi.length*3);assert.equal(schermo.length,3);
  for(const e of aree){const w=larghezzaContorno(c,$,e,{stampa:true,larghezza:688});assert.ok(Number.isInteger(w)&&w>0,'stampa: '+w);}
  $('.g-print').attr('data-misura','');c.pulisci();
  for(const larghezza of [320,736,1024])for(const e of aree){const w=larghezzaContorno(c,$,e,{stampa:false,larghezza});assert.ok(Number.isInteger(w)&&w>0,'misura a '+larghezza+' px: '+w);}
  for(const larghezza of [320,736,1024])for(const e of schermo)assert.equal(larghezzaContorno(c,$,e,{stampa:false,larghezza}),1.5,'schermo invariato');
});
test('M1 · ricevute di stampa: i contorni che entrano nel calcolo delle linee sono osservati e devono essere px interi',()=>{
  const m=misuraSintetica(dossier.frasi,'scuro',688),verifica=r=>stampa.verificaMisura(dossier,r,dossier.frasi,'scuro',688);
  assert.deepEqual(verifica(m),[]);
  const valenziali=m.schede.filter(s=>s.vista==='valenziale');
  assert.equal(valenziali.flatMap(s=>s.rientri).filter(r=>r.bordo===1).length,dossier.frasi.length*3);
  for(const area of ['espansioni','circostanti','nucleo'])for(const [nome,valore] of [['1,5 px (giro09)',1.5],['zero',0],['assente',undefined],['testo','1px'],['0,5 px',0.5]]){
    const b=copia(m),r=b.schede.find(s=>s.vista==='valenziale').rientri.find(r=>r.area===area);
    if(valore===undefined)delete r.bordo;else r.bordo=valore;
    assert.ok(verifica(b).some(e=>/Contorno/.test(e)),area+' · '+nome);
  }
  // A schermo il contorno resta 1,5 px: lì misura e disegno avvengono alla stessa scala.
  assert.deepEqual(stampa.verificaMisura(dossier,misuraSintetica([dossier.frasi[0]],'chiaro',1024),[dossier.frasi[0]],'chiaro',1024),[]);
});
