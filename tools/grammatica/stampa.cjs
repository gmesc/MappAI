// Ingresso dedicato: lanciato solo da Giacomo. Le funzioni esportate sono verificabili in Node.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {isDeepStrictEqual} = require('node:util');
const {createHash} = require('node:crypto');
const {spawnSync,spawn} = require('node:child_process');
const hash = b => createHash('sha256').update(b).digest('hex');
const tipi = ['valenziale','grammaticale','logica'];
// Quantità della suite mirata: aggiornare insieme alle regressioni quando cambia.
const testAttesi=142;
const saltiAttesi=['G04/G13 · verifica riferita al JSON del giro, prima di qualsiasi stampa','ADMIN · processo padre: viewport mancante/falso rifiutato (solo Node)'];
function valutaTest(r) {
  const tap=r.stdout||'',conteggi={},righe=[...tap.matchAll(/^(ok|not ok) \d+ - (.*)$/gm)];
  for(const k of ['tests','pass','fail','cancelled','skipped','todo']){
    const valori=[...tap.matchAll(new RegExp('^# '+k+' (\\d+)$','gm'))];
    conteggi[k]=valori.length===1?Number(valori[0][1]):null;
  }
  const salti=righe.filter(r=>/ # SKIP(?: |$)/.test(r[2])).map(r=>r[2].split(' # SKIP')[0]);
  const ok=r.status===0&&!r.error&&conteggi.tests===testAttesi&&conteggi.pass===testAttesi-saltiAttesi.length&&conteggi.fail===0&&conteggi.cancelled===0&&conteggi.todo===0&&conteggi.skipped===saltiAttesi.length&&righe.length===testAttesi&&righe.every(r=>r[1]==='ok'&&!/ # TODO(?: |$)/.test(r[2]))&&isDeepStrictEqual(salti.sort(),[...saltiAttesi].sort());
  return {ok,conteggi,salti,attesi:{tests:testAttesi,pass:testAttesi-saltiAttesi.length,salti:[...saltiAttesi]}};
}
function eseguiBanco(binario,args,{cwd,env,giroInput,avvioMs=5000,tempoMs=300000}) {
  return new Promise(resolve=>{
    const inizio=Date.now(),figlio=spawn(binario,args,{cwd,env,stdio:['ignore','pipe','pipe']});
    let stdout='',stderr='',pendente='',byte=0,avvioConfermato=false,errore=null,forza;
    const ferma=motivo=>{if(errore)return;errore=motivo;figlio.kill('SIGTERM');forza=setTimeout(()=>figlio.kill('SIGKILL'),1000);};
    const avvio=setTimeout(()=>ferma('electron_non_avviato'),avvioMs);
    const limite=setTimeout(()=>ferma('banco_timeout'),tempoMs);
    const raccogli=(dato,canale)=>{
      byte+=Buffer.byteLength(dato);if(byte>8*1024*1024){ferma('log_troppo_grande');return;}
      if(canale==='stderr'){stderr+=dato;return;}stdout+=dato;pendente+=dato;
      const righe=pendente.split(/\r?\n/);pendente=righe.pop();
      if(righe.includes('MAPPAI_GRAMMATICA_AVVIO '+giroInput)){avvioConfermato=true;clearTimeout(avvio);}
    };
    figlio.stdout.setEncoding('utf8');figlio.stderr.setEncoding('utf8');
    figlio.stdout.on('data',s=>raccogli(s,'stdout'));figlio.stderr.on('data',s=>raccogli(s,'stderr'));
    figlio.on('error',e=>{errore=e.code||'avvio_fallito';stderr+='\n'+e.message;});
    figlio.on('close',(status,segnale)=>{
      clearTimeout(avvio);clearTimeout(limite);clearTimeout(forza);
      if(!avvioConfermato&&!errore)errore='electron_non_avviato';
      resolve({status,segnale,stdout,stderr,avvioConfermato,errore,durataMs:Date.now()-inizio,avvioMs,tempoMs});
    });
  });
}
// Attesi del banco indipendenti da CSS, registro e proiezioni del renderer.
const registro = {
  nome:['Nome','arancio','tag'],verbo:['verbo','blu','zap'],articolo:['Articolo','verde','bookmark'],
  aggettivo:['Aggettivo','rosa','palette'],preposizione:['Preposizione','viola','link'],
  avverbio:['Avverbio','turchese','clock'],pronome:['Pronome','grigio','user-round'],
  soggetto:['soggetto','arancio','circle-user-round'],predicato_verbale:['predicato verbale','blu','zap'],
  complemento_oggetto:['complemento oggetto','verde','box'],complemento_termine:['complemento di termine','viola','arrow-right'],
  complemento_stato_in_luogo:['complemento di stato in luogo','grigio','map-pin'],
  complemento_tempo_determinato:['complemento di tempo determinato','turchese','clock'],
  oggetto_diretto:['oggetto diretto','verde','box'],oggetto_indiretto:['oggetto indiretto','viola','arrow-right'],
  argomento_locativo:['argomento locativo','grigio','map-pin'],attributo:['attributo','rosa','palette'],
  circostante:['circostante','rosa','palette'],espansione:['espansione','turchese','maximize-2']
};
const palette = {
  chiaro:{blu:'#dce7fb',arancio:'#ffead4',verde:'#dcefe0',rosa:'#f8deec',viola:'#eee0fa',turchese:'#d8eff0',grigio:'#e7e8ec'},
  scuro:{blu:'#263f66',arancio:'#553b26',verde:'#294b37',rosa:'#543044',viola:'#45325a',turchese:'#254b50',grigio:'#404652'}
};
const chiaviLegenda = {
  grammaticale:['nome','verbo','articolo','aggettivo','preposizione','avverbio','pronome'],
  logica:['soggetto','predicato_verbale','complemento_oggetto','complemento_termine','attributo','complemento_tempo_determinato','complemento_stato_in_luogo'],
  valenziale:['verbo','soggetto','oggetto_diretto','oggetto_indiretto','argomento_locativo','circostante','espansione']
};
function colore(chiave,tema) {
  const hex=palette[tema][registro[chiave][1]];
  return 'rgb('+[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
}
// Stampa: il banco sceglie «Scuro» nella pagina e una finestra stretta; la stampa deve uscire chiara.
const stampaDa={tema:'scuro',larghezza:320};
const fogliStampati={sfondo:'rgb(255, 255, 255)',testo:'rgb(32, 36, 43)',carta:'rgb(255, 255, 255)',linea:'rgb(101, 109, 119)'};
function nomeImmagine(indice,tema,larghezza) {
  if(!Number.isInteger(indice)||indice<0||!['chiaro','scuro'].includes(tema)||![320,736,1024].includes(larghezza))throw new Error('Parametri immagine non validi.');
  // Nessun ID o testo del dossier entra nel percorso.
  return 'frase-'+String(indice+1).padStart(2,'0')+'-'+tema+'-'+larghezza+'.png';
}
function ammessaRichiesta(url,pagina) { return url===pathToFileURL(pagina).href; }
function trattiAttesi(g,testo) {
  const nomi={tipoNome:'Tipo di nome',numero:'Numero',genere:'Genere',referente:'Riferito a',astratto:'Astratto',coniugazione:'Coniugazione',modo:'Modo',tempo:'Tempo',persona:'Persona',forma:'Forma',transitivita:'Transitività',tipoArticolo:'Tipo di articolo',tipoAggettivo:'Tipo di aggettivo',grado:'Grado',tipoPreposizione:'Tipo di preposizione',tipoAvverbio:'Tipo di avverbio',invariabile:'Invariabile',tipoPronome:'Tipo di pronome',atono:'Atono'};
  const tratti=Object.entries(g.tratti).map(([k,v])=>({chiave:k,etichetta:nomi[k]+':',valore:typeof v==='boolean'?(v?'sì':'no'):String(v)+(['persona','coniugazione'].includes(k)?'ª':''),testa:false}));
  if(g.categoria==='verbo'||g.lemma.toLowerCase()!==testo.toLowerCase())tratti.unshift({chiave:'lemma',etichetta:g.categoria==='verbo'?'Verbo:':'Forma base:',valore:g.lemma,testa:true});
  if(g.nonValutati.length)tratti.push({chiave:'nonValutati',etichetta:'Non valutato:',valore:g.nonValutati.join(', '),testa:false});
  return tratti;
}
function attesiFrase(d,f) {
  const v=f.valenziale,c=d.costruzioni.find(c=>c.id===v.costruzioneId);
  const testo=ids=>ids.map(id=>f.segmenti.find(s=>s.id===id).testo).join(' ');
  const realizza=r=>r.tipo==='sottintesa'?'['+r.testoRicostruito+']':testo(r.segmenti);
  const nodo=(id,ruolo,testo,area,posto,sottinteso=false)=>({id,ruolo,testo,area,
    etichetta:(posto?posto+' · ':'')+registro[ruolo][0]+(sottinteso?' sottinteso':''),sottinteso});
  const nodi=[nodo(v.verbo.id,'verbo',testo(v.verbo.segmenti),'nucleo'),
    ...v.argomenti.map(a=>nodo(a.id,c.posti.find(p=>p.numero===a.posto).ruolo,realizza(a.realizzazione),'nucleo',a.posto,a.realizzazione.tipo==='sottintesa')),
    ...v.circostanti.map(n=>nodo(n.id,'circostante',testo(n.segmenti),'circostanti')),
    ...v.espansioni.map(n=>nodo(n.id,'espansione',testo(n.segmenti),'espansioni'))];
  const legami=v.argomenti.map(a=>({da:v.verbo.id,a:a.id,tipo:'argomento'}));
  for(const n of v.circostanti){
    const target=[v.verbo,...v.argomenti.map(a=>({id:a.id,segmenti:a.realizzazione.segmenti||[]}))].find(a=>a.segmenti.includes(n.bersaglioId));
    legami.push({da:n.id,a:target.id,tipo:'circostante'});
  }
  const logica=f.logica.unita.map(u=>nodo(u.id,u.ruolo,realizza(u.realizzazione),'logica',null,u.realizzazione.tipo==='sottintesa'));
  return {nodi,legami,logica,grammaticale:f.grammaticale.map(g=>({id:g.segmentoId,categoria:g.categoria,testo:testo([g.segmentoId]),tratti:trattiAttesi(g,testo([g.segmentoId]))}))};
}
function verificaMisura(d,m,frasi,tema,larghezza) {
  const errori=[], check=(ok,msg)=>{if(!ok)errori.push(msg);};
  const stampa=m?.tipo==='stampa';
  // In stampa il tema della pagina resta quello scelto a schermo (scuro); i colori attesi sono i chiari.
  const temaColori=stampa?'chiaro':tema,legamiTotali=frasi.reduce((n,f)=>n+attesiFrase(d,f).legami.length,0);
  check(m?.fontPronti===true,'Font non pronti');
  check(Array.isArray(m?.errori)&&m.errori.length===0,'Errori geometrici o misure mancanti');
  check(m?.larghezzaReale===larghezza,'Larghezza reale diversa dalla richiesta');
  check(m?.temaReale===(stampa?stampaDa.tema:tema),'Tema reale diverso dalla richiesta');
  if(stampa){
    check(m?.inizio?.tema===stampaDa.tema&&m.inizio.larghezza===stampaDa.larghezza,'Stampa non partita dal tema scuro in una finestra stretta');
    check(m?.inizio?.lineeStampa===legamiTotali,'Parte di stampa senza le linee prima di ⌘P: '+m?.inizio?.lineeStampa+' su '+legamiTotali);
    check(m?.pagina?.sfondo===fogliStampati.sfondo&&m.pagina.testo===fogliStampati.testo,'Fondo o testo della pagina stampata non chiari');
  }
  const schede=Array.isArray(m?.schede)?m.schede:[];
  check(schede.length===frasi.length*tipi.length,'Numero schede diverso dal dossier');
  const icone=require('../../public/js/lucide.min.js');
  function verificaIcona(o,chiave) {
    const nome=registro[chiave][2],key=nome.replace(/(^|-)(\w)/g,(_,a,b)=>b.toUpperCase());
    const forma=(icone.icons||icone)[key].map(([tag,attrs])=>[tag,Object.fromEntries(Object.entries(attrs).map(([k,v])=>[k,String(v)]))]);
    check(o?.nome===nome&&o.visibile===true&&isDeepStrictEqual(o.forma,forma),'Icona errata: '+chiave);
  }
  function verificaNodo(o,n) {
    check(o?.id===n.id&&o.ruolo===n.ruolo&&o.testo===n.testo&&o.area===n.area&&o.etichetta===n.etichetta,'Nodo/testo/ruolo errato: '+n.id);
    check(o?.visibile===true&&o.tondo==='normal'&&o.corsivo==='italic','Nodo invisibile o corsivo errato: '+n.id);
    check(o?.colore===colore(n.ruolo,temaColori),'Colore effettivo errato: '+n.id);
    check(o?.sottinteso===n.sottinteso&&(!n.sottinteso||o.bordo==='dashed'),'Sottinteso errato: '+n.id);
    verificaIcona(o?.icona,n.ruolo);
  }
  for(const f of frasi)for(const vista of tipi){
    const found=schede.filter(s=>s.frase===f.id&&s.vista===vista);check(found.length===1,'Scheda assente o ripetuta: '+f.id+'/'+vista);
    if(found.length!==1)continue;
    const s=found[0],a=attesiFrase(d,f),legenda=Array.isArray(s.legenda)?s.legenda:[];
    check(s.testo===f.testo&&s.visibile===true,'Frase disegnata errata: '+f.id+'/'+vista);
    if(stampa)check(s.carta===fogliStampati.carta,'Scheda stampata non chiara: '+f.id+'/'+vista);
    const stato=s.statoLegenda;
    check(stato?.numero===1&&stato.aperta===true&&stato.titolo==='Legenda · analisi '+vista&&stato.visibile===true,'Legenda non aperta o contenitore errato: '+f.id+'/'+vista);
    if(!stampa){
      const iniziale=s.legendaIniziale,voci=Array.isArray(iniziale?.voci)?iniziale.voci:[];
      check(iniziale?.numero===1&&iniziale.aperta===false&&iniziale.titolo==='Legenda · analisi '+vista&&iniziale.visibile===true,'Legenda iniziale non chiusa: '+f.id+'/'+vista);
      check(voci.length===chiaviLegenda[vista].length&&chiaviLegenda[vista].every(k=>voci.filter(v=>v.chiave===k&&v.visibile===false).length===1),'Voci della legenda iniziale mancanti o visibili');
    }
    check(legenda.length===chiaviLegenda[vista].length,'Numero voci legenda errato');
    for(const key of chiaviLegenda[vista]){
      const ls=legenda.filter(l=>l.chiave===key);check(ls.length===1,'Voce legenda assente o ripetuta: '+key);
      const l=ls[0];check(l?.testo===registro[key][0]&&l.colore===colore(key,temaColori)&&l.visibile===true,'Legenda/testo/colore errati: '+key);verificaIcona(l?.icona,key);
    }
    const nodi=Array.isArray(s.nodi)?s.nodi:[],parole=Array.isArray(s.parole)?s.parole:[],linee=Array.isArray(s.linee)?s.linee:[];
    const attesi=vista==='valenziale'?a.nodi:vista==='logica'?a.logica:[];
    check(nodi.length===attesi.length&&s.numeroNodi===attesi.length,'Conteggio nodi errato: '+f.id+'/'+vista);
    for(const n of attesi){const ns=nodi.filter(o=>o.id===n.id);check(ns.length===1,'Nodo assente o ripetuto: '+n.id);verificaNodo(ns[0],n);}
    check(parole.length===(vista==='grammaticale'?a.grammaticale.length:0),'Conteggio parole errato');
    if(vista==='grammaticale')for(const g of a.grammaticale){
      const ps=parole.filter(p=>p.id===g.id),p=ps[0];check(ps.length===1&&p.testo===g.testo&&p.categoria===g.categoria&&p.colore===colore(g.categoria,temaColori)&&p.visibile===true,'Parola/categoria/colore errati: '+g.id);verificaIcona(p?.icona,g.categoria);
      check(p?.dimensioneParola===(stampa?15:24)&&p.pesoParola>=700&&p.chipSotto===true,'Parola/chip non su due righe o tipografia errata: '+g.id);
      check(p?.colonneTratti===(stampa?4:2),'Numero colonne tratti errato: '+g.id);
      const tratti=Array.isArray(p?.tratti)?p.tratti:[];
      check(tratti.length===g.tratti.length,'Numero tratti errato: '+g.id);
      for(const [i,t] of g.tratti.entries()){
        const ts=tratti.filter(o=>o.chiave===t.chiave),o=ts[0];
        check(ts.length===1&&o.etichetta===t.etichetta&&o.valore===t.valore&&o.visibile===true,'Tratto/etichetta/valore errato: '+g.id+'/'+t.chiave);
        check(o?.stileEtichetta===(t.testa?'normal':'italic')&&o.stileValore==='normal'&&o.dimensioneValore===(stampa?12:16)&&o.pesoValore===400&&(t.testa?o.pesoEtichetta>=700:o.pesoEtichetta===400),'Stile calcolato del tratto errato: '+g.id+'/'+t.chiave);
        if(t.testa)check(i===0&&tratti[0]?.chiave==='lemma','Verbo/Forma base non in prima riga: '+g.id);
      }
    }
    check(s.diagrammi===(vista==='valenziale'?1:0),'Conteggio diagrammi errato');
    check(isDeepStrictEqual(s.aree,vista==='valenziale'?['espansioni','circostanti','nucleo']:[]),'Tre aree nominate mancanti');
    const rientri=Array.isArray(s.rientri)?s.rientri:[],[verticale,laterale,nucleo]=stampa?[12,32,54]:larghezza<=440?[10,16,32]:[16,40,64];
    check(rientri.length===(vista==='valenziale'?3:0),'Rientri delle aree mancanti');
    if(vista==='valenziale')for(const area of ['espansioni','circostanti','nucleo']){
      const rs=rientri.filter(r=>r.area===area),r=rs[0];check(rs.length===1&&r.sopra===verticale&&r.sotto===verticale&&r.destra===laterale&&r.sinistra===(area==='nucleo'?nucleo:laterale),'Rientro errato: '+area);
      // Il contorno sinistro entra nella posizione delle linee: in stampa deve valere uguale a ogni scala
      // (px interi), perché la pagina misura alla scala dello schermo e il PDF si disegna a scala 1.
      if(stampa)check(Number.isInteger(r?.bordo)&&r.bordo>0,'Contorno di stampa non in px interi: '+f.id+'/'+area+' '+r?.bordo);
    }
    check(linee.length===(vista==='valenziale'?a.legami.length:0)&&s.numeroLinee===linee.length,'Conteggio linee errato');
    const tratteggiate=linee.filter(l=>l.tratto&&l.tratto!=='none');
    check(tratteggiate.length===(vista==='valenziale'?a.legami.filter(l=>l.tipo==='circostante').length:0),'Conteggio linee tratteggiate diverso dal dossier: '+f.id+'/'+vista);
    if(vista==='valenziale')for(const l of a.legami){
      const ls=linee.filter(o=>o.da===l.da&&o.a===l.a&&o.tipo===l.tipo),o=ls[0];
      check(ls.length===1&&o.visibile===true&&o.estremiCorretti===true,'Legame assente/errato: '+l.da+' → '+l.a);
      check(o?.tratto===(l.tipo==='circostante'?'5px, 4px':'none'),'Tratto pieno/tratteggiato errato');
      if(stampa)check(o?.colore===fogliStampati.linea,'Linea stampata non chiara: '+l.da+' → '+l.a);
      if(l.tipo==='circostante'){
        const c=o?.corridoio;
        check(c?.areaEsterna==='circostanti'&&c.areaInterna==='nucleo'&&
          ['contornoEsterno','contornoInterno','xVerticale','xFineVerticale','yInizioVerticale','yFineVerticale','distanzaEsterna','distanzaInterna'].every(k=>Number.isFinite(c[k]))&&
          c.contornoInterno>c.contornoEsterno&&c.xVerticale>c.contornoEsterno&&c.xVerticale<c.contornoInterno&&
          Math.abs(c.xFineVerticale-c.xVerticale)<0.01&&Math.abs(c.yFineVerticale-c.yInizioVerticale)>0.5&&
          c.distanzaEsterna>0&&c.distanzaInterna>0&&
          Math.abs(c.distanzaEsterna-(c.xVerticale-c.contornoEsterno))<0.01&&Math.abs(c.distanzaInterna-(c.contornoInterno-c.xVerticale))<0.01&&
          Math.abs(c.distanzaEsterna-c.distanzaInterna)<=1,'Corridoio tratteggiato assente o non centrato: '+f.id+'/'+l.da+' → '+l.a);
      }
    }
  }
  const valenziali=schede.filter(s=>s.vista==='valenziale');
  check(m?.diagrammi===frasi.length&&m.aree===frasi.length*3&&m.nodi===frasi.reduce((n,f)=>n+attesiFrase(d,f).nodi.length,0),'Totali diagrammi/aree/nodi errati');
  check(m?.linee===legamiTotali,'Totale delle linee diverso dai legami del dossier: '+m?.linee+' su '+legamiTotali);
  check(valenziali.length===frasi.length,'Valenziali mancanti');
  if(stampa){
    const pagine=Array.isArray(m.pagine)?m.pagine:[],attese=[{frase:null,vista:null},...frasi.flatMap(f=>[...['grammaticale','logica','valenziale'].map(vista=>({frase:f.id,vista})),{frase:null,vista:null}]),{frase:null,vista:null},{frase:null,vista:null}];
    check(pagine.length===attese.length,'Numero sezioni di stampa errato');
    for(const [i,a] of attese.entries()){
      const p=pagine[i];check(p?.frase===a.frase&&p.vista===a.vista&&Number.isFinite(p.altezza)&&p.altezza>0&&p.altezza<=(297-28)*96/25.4,'Sezione di stampa assente, fuori ordine o più alta di un foglio: '+(i+1));
    }
  }
  return errori;
}
function verificaResa(d,resa,opzioni) {
  const errori=[],prove=Array.isArray(resa?.prove)?resa.prove:[];
  if(resa?.stato!=='passato'||!Array.isArray(resa.rete)||resa.rete.length)errori.push('Stato o rete non validi');
  if(!resa?.runtime||!path.isAbsolute(resa.runtime.eseguibile||'')||!/^\d+\.\d+\.\d+/.test(resa.runtime.electron||'')||!resa.runtime.chromium||!resa.runtime.node)errori.push('Provenienza Electron incompleta');
  const viste=prove.filter(p=>p.tipo!=='stampa'),stampe=prove.filter(p=>p.tipo==='stampa');
  const attese=opzioni.verifica?d.frasi.length*6:0;
  if(viste.length!==attese||stampe.length!==(opzioni.pdf?1:0))errori.push('Matrice delle prove incompleta');
  if(opzioni.verifica)for(const [i,f] of d.frasi.entries())for(const tema of ['chiaro','scuro'])for(const larghezza of [320,736,1024]){
    const ps=viste.filter(p=>p.frase===f.id&&p.tema===tema&&p.larghezza===larghezza);
    if(ps.length!==1){errori.push('Misura assente o ripetuta');continue;}
    const p=ps[0];errori.push(...verificaMisura(d,p,[f],tema,larghezza));
    const c=p.cattura;
    if(!c||!Number.isFinite(c.scala)||c.scala<=0||c.larghezzaViewport!==larghezza||!Number.isInteger(c.altezzaRichiesta)||c.altezzaRichiesta<=0||c.altezzaViewport!==c.altezzaRichiesta||!Number.isInteger(c.altezzaPagina)||c.altezzaPagina<=0||c.altezzaPagina>c.altezzaViewport||p.immagine?.nome!==nomeImmagine(i,tema,larghezza)||p.immagine.larghezza!==Math.round(larghezza*c.scala)||p.immagine.altezza!==Math.round(c.altezzaRichiesta*c.scala)||!/^[a-f0-9]{64}$/.test(p.immagine.sha256||''))errori.push('Ricevuta PNG incompleta o scala/altezza non coerenti');
  }
  if(opzioni.pdf&&stampe.length===1)errori.push(...verificaMisura(d,stampe[0],d.frasi,stampaDa.tema,688));
  return errori;
}
function verificaImmagini(out,prove) {
  for(const p of prove.filter(p=>p.tipo!=='stampa')){
    const n=p.immagine?.nome;
    if(typeof n!=='string'||path.basename(n)!==n)throw new Error('Nome PNG non ammesso.');
    const file=path.join(out,n),stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink())throw new Error('PNG non regolare.');
    const b=fs.readFileSync(file);
    if(b.length<45||b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||b.subarray(12,16).toString()!=='IHDR'||b.subarray(-8,-4).toString()!=='IEND'||hash(b)!==p.immagine.sha256||b.readUInt32BE(16)!==p.immagine.larghezza||b.readUInt32BE(20)!==p.immagine.altezza)throw new Error('PNG mancante, incompleto o diverso dalle misure.');
  }
}
function verificaPDF(out,d) {
  const file=path.join(out,'campione.pdf'),stat=fs.lstatSync(file),b=fs.readFileSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||b.length<=100||b.subarray(0,5).toString()!=='%PDF-')throw new Error('PDF assente o non valido.');
  // Parser locali già disponibili: non basta un header inventato, né un processo senza pagine.
  const info=spawnSync('pdfinfo',[file],{encoding:'utf8',timeout:30000,env:{...process.env,LC_ALL:'C'}});
  const testo=spawnSync('pdftotext',['-layout',file,'-'],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024});
  const pagine=Number((info.stdout||'').match(/^Pages:\s+(\d+)/m)?.[1]||0),normalizza=s=>s.replace(/\s+/g,' ').trim();
  // Copertina + (tre analisi e note) per frase + confronti + bibliografia.
  const pagineAttese=1+d.frasi.length*(tipi.length+1)+2;
  if(info.status!==0||testo.status!==0||pagine!==pagineAttese||d.frasi.some(f=>!normalizza(testo.stdout||'').includes(normalizza(f.testo))))throw new Error('PDF non leggibile o pagine/frasi mancanti o in eccesso (pdfinfo/pdftotext richiesti).');
  return {pagine,pagineAttese,frasi:d.frasi.length,byte:b.length,sha256:hash(b)};
}

// Eseguita nel renderer isolato: restituisce osservazioni, non gli attesi.
function visibileDOM(e) {
  if(!e)return false;
  // Chromium conserva rettangoli positivi nei details chiusi: non bastano le dimensioni.
  const chiuso=e.closest('details:not([open])');
  if(chiuso&&!chiuso.open&&!chiuso.querySelector(':scope > summary')?.contains(e))return false;
  const r=e.getBoundingClientRect(),s=getComputedStyle(e);
  return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&s.opacity!=='0';
}
function controllaDOM(stampa,visibile=visibileDOM) {
  const host=document.querySelector(stampa?'.g-print':'#banco'),errori=[];
  const rect=e=>e.getBoundingClientRect();
  const dentro=(a,b)=>a.left>=b.left-0.6&&a.right<=b.right+0.6&&a.top>=b.top-0.6&&a.bottom<=b.bottom+0.6;
  const interseca=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>0.6&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0.6;
  const frammenti=e=>{const range=document.createRange();range.selectNodeContents(e);return [...range.getClientRects()].filter(r=>r.width&&r.height);};
  const icon=e=>{const i=e?.querySelector('svg.g-icon');return i?{nome:i.dataset.icon,visibile:visibile(i)&&getComputedStyle(i).stroke!=='none',forma:[...i.children].map(n=>[n.tagName,Object.fromEntries([...n.attributes].map(a=>[a.name,a.value]))])}:null;};
  const schede=[...host.querySelectorAll('.g-sheet')].map(s=>{
    const diagrams=[...s.querySelectorAll('.g-diagram')];
    for(const d of diagrams){
      const aree=Object.fromEntries([...d.querySelectorAll('[data-area]')].map(a=>[a.dataset.area,a]));
      if(Object.keys(aree).length!==3){errori.push('Tre aree mancanti');continue;}
      if(!dentro(rect(aree.nucleo),rect(aree.circostanti))||!dentro(rect(aree.circostanti),rect(aree.espansioni)))errori.push('Aree non annidate');
      for(const [nome,area] of Object.entries(aree))if(area.querySelector(':scope > .g-area-title')?.textContent!==nome.toUpperCase())errori.push('Nome area errato');
      const nodi=[...d.querySelectorAll('[data-node]')];
      for(const n of nodi){
        const a=aree[n.dataset.band];if(!a||!dentro(rect(n),rect(a)))errori.push(n.dataset.node+': nodo fuori fascia');
        const interna=n.dataset.band==='espansioni'?aree.circostanti:n.dataset.band==='circostanti'?aree.nucleo:null;
        if(interna&&interseca(rect(n),rect(interna)))errori.push(n.dataset.node+': nodo nella fascia errata');
        const word=n.querySelector('.g-word'),role=n.querySelector('.g-role');
        for(const e of [word,role])for(const r of frammenti(e))if(!dentro(r,rect(n)))errori.push(n.dataset.node+': testo fuori nodo');
        if(interseca(rect(word),rect(role)))errori.push(n.dataset.node+': parola e ruolo sovrapposti');
      }
      for(let i=0;i<nodi.length;i++)for(let j=i+1;j<nodi.length;j++)if(interseca(rect(nodi[i]),rect(nodi[j])))errori.push('Nodi fratelli sovrapposti');
      for(const e of d.querySelectorAll('.g-area-title,.g-empty')){if(!dentro(rect(e),rect(e.closest('[data-area]'))))errori.push('Etichetta fuori area');for(const n of nodi)if(interseca(rect(e),rect(n)))errori.push('Etichetta sopra nodo');}
      const testi=[...d.querySelectorAll('.g-word,.g-role,.g-area-title,.g-empty')].flatMap(frammenti);
      for(const linea of d.querySelectorAll('.g-lines path')){
        const matrix=linea.getScreenCTM(),len=linea.getTotalLength();
        for(let t=0;t<=len;t+=2){const p=linea.getPointAtLength(t),q=new DOMPoint(p.x,p.y).matrixTransform(matrix);if(testi.some(r=>q.x>r.left+0.5&&q.x<r.right-0.5&&q.y>r.top+0.5&&q.y<r.bottom-0.5)){errori.push('Linea attraversa testo');break;}}
      }
    }
    const nodi=[...s.querySelectorAll('[data-node]')].map(n=>({id:n.dataset.node,ruolo:n.dataset.role,area:n.dataset.band,sottinteso:n.dataset.implicit==='true',testo:n.querySelector('.g-word').textContent,etichetta:n.querySelector('.g-role').textContent,tondo:getComputedStyle(n.querySelector('.g-word')).fontStyle,corsivo:getComputedStyle(n.querySelector('.g-role')).fontStyle,colore:getComputedStyle(n).backgroundColor,bordo:getComputedStyle(n).borderTopStyle,visibile:visibile(n),icona:icon(n)}));
    const linee=[...s.querySelectorAll('.g-lines path')].map(l=>{
      const d=l.closest('.g-diagram'),nodes=[...d.querySelectorAll('[data-node]')],len=l.getTotalLength(),matrix=l.getScreenCTM();
      const vicino=(id,t)=>{const n=nodes.find(n=>n.dataset.node===id);if(!n)return false;const p=l.getPointAtLength(t),q=new DOMPoint(p.x,p.y).matrixTransform(matrix),r=rect(n);return Math.abs(q.x-r.left)<1&&Math.abs(q.y-(r.top+r.height/2))<1;};
      const tratto=getComputedStyle(l).strokeDasharray;
      let corridoio=null;
      if(tratto!=='none'){
        // Legge il percorso SVG effettivo, non la coordinata proposta da layout().
        const p=l.getAttribute('d')?.match(/^M ([\d.e+-]+) ([\d.e+-]+) H ([\d.e+-]+) V ([\d.e+-]+) H ([\d.e+-]+)$/i);
        const esterna=d.querySelector('[data-area=circostanti]'),interna=d.querySelector('[data-area=nucleo]');
        if(p&&esterna&&interna){
          const a=new DOMPoint(Number(p[3]),Number(p[2])).matrixTransform(matrix),b=new DOMPoint(Number(p[3]),Number(p[4])).matrixTransform(matrix);
          const contornoEsterno=rect(esterna).left+parseFloat(getComputedStyle(esterna).borderLeftWidth),contornoInterno=rect(interna).left;
          corridoio={areaEsterna:esterna.dataset.area,areaInterna:interna.dataset.area,contornoEsterno,contornoInterno,xVerticale:a.x,xFineVerticale:b.x,yInizioVerticale:a.y,yFineVerticale:b.y,distanzaEsterna:a.x-contornoEsterno,distanzaInterna:contornoInterno-a.x};
        }
      }
      return {da:l.dataset.da,a:l.dataset.a,tipo:l.dataset.link,tratto,colore:getComputedStyle(l).stroke,visibile:len>0&&visibile(l)&&getComputedStyle(l).stroke!=='none'&&parseFloat(getComputedStyle(l).strokeWidth)>0,estremiCorretti:vicino(l.dataset.da,0)&&vicino(l.dataset.a,len),...(tratto!=='none'?{corridoio}:{})};
    });
    const legende=[...s.querySelectorAll('details.g-legend-box')],summary=legende[0]?.querySelector(':scope > summary');
    return {frase:s.dataset.frase,vista:s.dataset.vista,testo:s.querySelector(':scope > .g-word')?.textContent,visibile:visibile(s),carta:getComputedStyle(s).backgroundColor,
      statoLegenda:{numero:legende.length,aperta:legende[0]?.open,titolo:summary?.textContent,visibile:visibile(summary)},
      legenda:[...s.querySelectorAll('.g-legend .g-key')].map(e=>({chiave:e.dataset.key,testo:e.textContent,colore:getComputedStyle(e).backgroundColor,visibile:visibile(e),icona:icon(e)})),
      nodi,numeroNodi:nodi.length,diagrammi:diagrams.length,aree:[...s.querySelectorAll('[data-area]')].map(a=>a.dataset.area),linee,numeroLinee:linee.length,
      rientri:[...s.querySelectorAll('[data-area]')].map(e=>{const c=getComputedStyle(e);return {area:e.dataset.area,sopra:parseFloat(c.paddingTop),sotto:parseFloat(c.paddingBottom),sinistra:parseFloat(c.paddingLeft),destra:parseFloat(c.paddingRight),bordo:parseFloat(c.borderLeftWidth)};}),
      parole:[...s.querySelectorAll('[data-word-id]')].map(e=>{
        const w=e.querySelector('.g-gram-word'),word=w.querySelector('strong'),chip=w.querySelector('[data-key]'),lista=e.querySelector('.g-trait-list');
        const tratti=[...e.querySelectorAll('.g-trait')].map(t=>{
          const label=t.querySelector('.g-trait-label'),value=t.querySelector('.g-trait-value'),l=label&&getComputedStyle(label),v=value&&getComputedStyle(value);
          if(label&&value){if(interseca(rect(label),rect(value)))errori.push('Etichetta e valore sovrapposti: '+e.dataset.wordId);for(const el of [label,value])for(const r of frammenti(el))if(!dentro(r,rect(e)))errori.push('Tratto fuori riga: '+e.dataset.wordId);}
          return {chiave:t.dataset.trait,etichetta:label?.textContent,valore:value?.textContent,stileEtichetta:l?.fontStyle,stileValore:v?.fontStyle,pesoEtichetta:parseFloat(l?.fontWeight),pesoValore:parseFloat(v?.fontWeight),dimensioneValore:parseFloat(v?.fontSize),visibile:visibile(label)&&visibile(value)};
        });
        return {id:e.dataset.wordId,testo:word.textContent,categoria:chip?.dataset.key,colore:getComputedStyle(w).backgroundColor,visibile:visibile(w),icona:icon(w),tratti,colonneTratti:lista?getComputedStyle(lista).gridTemplateColumns.split(' ').length:0,dimensioneParola:parseFloat(getComputedStyle(word).fontSize),pesoParola:parseFloat(getComputedStyle(word).fontWeight),chipSotto:!!chip&&rect(chip).top>=rect(word).bottom};
      })};
  });
  if(document.documentElement.scrollWidth>window.innerWidth+1)errori.push('Contenuto oltre la larghezza');
  const fontPronti=document.fonts.status==='loaded'&&document.fonts.check('16px Atkinson')&&document.fonts.check('italic 15px Atkinson');
  const pagine=stampa?[...host.querySelectorAll('.g-page')].map(p=>{const s=p.querySelector('.g-sheet');return {frase:s?.dataset.frase||null,vista:s?.dataset.vista||null,altezza:rect(p).height};}):[];
  const corpo=getComputedStyle(document.body);
  return {tipo:stampa?'stampa':'schermo',errori,schede,pagine,fontPronti,larghezzaReale:window.innerWidth,temaReale:document.body.dataset.theme,diagrammi:host.querySelectorAll('.g-diagram').length,nodi:host.querySelectorAll('.g-diagram [data-node]').length,aree:host.querySelectorAll('.g-diagram [data-area]').length,
    linee:host.querySelectorAll('.g-diagram .g-lines path').length,pagina:{sfondo:corpo.backgroundColor,testo:corpo.color}};
}
// Eseguita nel renderer prima di ⌘P: che cosa ha scelto la pagina e quante linee ha già la parte di stampa.
function osservaInizio() {
  return {tema:document.body.dataset.theme,larghezza:window.innerWidth,lineeStampa:document.querySelectorAll('.g-print .g-diagram .g-lines path').length};
}

async function avvia() {
  // Richiedere questo modulo da Node non carica Electron né apre finestre.
  const {app,BrowserWindow,session}=require('electron');
  const argv=process.argv.slice(2),idx=argv.indexOf('--out');
  if(idx<0||!argv[idx+1])throw new Error('Destinazione del giro assente.');
  const out=fs.realpathSync(argv[idx+1]),entro=(f,p)=>f===p||f.startsWith(p+path.sep);
  if(![fs.realpathSync(os.tmpdir()),fs.realpathSync('/tmp')].some(t=>entro(out,t)&&out!==t)||entro(out,path.resolve(__dirname,'../..')))throw new Error('Il banco richiede una cartella temporanea esterna al checkout.');
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),'mappai-0150-electron-'));
  app.setPath('userData',profile);app.setPath('sessionData',profile);app.commandLine.appendSwitch('disable-background-networking');
  const input=fs.readFileSync(path.join(out,'dossier.json')),d=JSON.parse(input),opzioni={verifica:argv.includes('--verifica'),pdf:argv.includes('--pdf')};
  const risultato={giroInput:hash(input),runtime:{eseguibile:process.execPath,electron:process.versions.electron,chromium:process.versions.chrome,node:process.versions.node},prove:[],rete:[],stato:'non_eseguito'};
  console.log('MAPPAI_GRAMMATICA_AVVIO '+risultato.giroInput);
  let win;
  try {
    await app.whenReady();
    const pagina=path.join(out,'campione.html');
    // Gli asset data: incorporati non sono richieste di rete. Nessun altro file/URL ammesso.
    session.defaultSession.webRequest.onBeforeRequest((details,callback)=>{const ok=ammessaRichiesta(details.url,pagina);if(!ok)risultato.rete.push(details.url.split(':')[0]+': richiesta bloccata');callback({cancel:!ok});});
    session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    win=new BrowserWindow({show:false,width:1024,height:1000,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true}});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());
    const js=source=>win.webContents.executeJavaScript(source,true);
    // attendi: solo font e due fotogrammi. assesta: in più ridisegna le linee a schermo (matrice --verifica).
    const attendi=()=>js('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))');
    const assesta=async()=>{await attendi();await js('MappAIGrammaticaView.layout(document)');};
    const misura=(stampa=false)=>js('('+controllaDOM.toString()+')('+stampa+','+visibileDOM.toString()+')');
    const apriLegenda=async()=>{
      const prima=await misura();
      await js('document.querySelectorAll("#banco details.g-legend-box").forEach(e=>{e.open=true;})');await assesta();
      return prima;
    };
    const conInizio=(m,prima)=>{
      m.errori.push(...prima.errori);
      if(prima.fontPronti!==true||prima.larghezzaReale!==m.larghezzaReale||prima.temaReale!==m.temaReale)m.errori.push('Font/viewport/tema errati prima di aprire la legenda');
      for(const s of m.schede){const p=prima.schede.filter(p=>p.frase===s.frase&&p.vista===s.vista);s.legendaIniziale=p.length===1?{...p[0].statoLegenda,voci:p[0].legenda.map(v=>({chiave:v.chiave,visibile:v.visibile}))}:null;}
      return m;
    };
    await win.loadFile(pagina);await attendi();
    if(opzioni.verifica)for(const tema of ['chiaro','scuro'])for(const larghezza of [320,736,1024])for(const [i,f] of d.frasi.entries()){
      win.setContentSize(larghezza,1000);
      await js('document.body.dataset.theme='+JSON.stringify(tema)+';banco.seleziona('+JSON.stringify(f.id)+',"valenziale")');await assesta();
      const prima=await apriLegenda();
      const altezza=await js('Math.ceil(document.documentElement.scrollHeight)');
      if(altezza>12000)throw new Error('Pagina troppo alta per una cattura completa.');
      win.setContentSize(larghezza,altezza);await assesta();
      const m=conInizio(await misura(),prima);
      m.cattura={...await js('({scala:window.devicePixelRatio,larghezzaViewport:window.innerWidth,altezzaViewport:window.innerHeight,altezzaPagina:Math.ceil(document.documentElement.scrollHeight)})'),altezzaRichiesta:altezza};
      const img=await win.webContents.capturePage(),png=img.toPNG(),nome=nomeImmagine(i,tema,larghezza);
      fs.writeFileSync(path.join(out,nome),png,{flag:'wx'});
      m.immagine={nome,sha256:hash(png),larghezza:png.readUInt32BE(16),altezza:png.readUInt32BE(20)};
      for(const vista of ['grammaticale','logica']){
        await js('banco.seleziona('+JSON.stringify(f.id)+','+JSON.stringify(vista)+')');await assesta();
        const inizio=await apriLegenda(),extra=conInizio(await misura(),inizio);m.schede.push(...extra.schede);m.errori.push(...extra.errori);
        if(extra.fontPronti!==true||extra.larghezzaReale!==larghezza||extra.temaReale!==tema)m.errori.push('Font/viewport/tema errato nella vista '+vista);
      }
      risultato.prove.push({frase:f.id,tema,larghezza,...m});
    }
    if(opzioni.pdf){
      // Strada di un browser: tema «Scuro» scelto dal menu della pagina in una finestra stretta, ⌘P
      // (beforeprint), poi media di stampa. Il banco non cambia tema né disegna linee: osserva.
      win.setContentSize(stampaDa.larghezza,1000);
      await js('(()=>{const t=document.getElementById("tema");t.value='+JSON.stringify(stampaDa.tema)+';t.dispatchEvent(new Event("change",{bubbles:true}));})()');await attendi();
      const inizio=await js('('+osservaInizio.toString()+')()');
      await js('window.dispatchEvent(new Event("beforeprint"))');
      win.webContents.debugger.attach('1.3');
      await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{media:'print'});
      win.setContentSize(688,1100);await attendi();
      risultato.prove.push({...await misura(true),inizio});
      fs.writeFileSync(path.join(out,'campione.pdf'),await win.webContents.printToPDF({printBackground:true,preferCSSPageSize:true}),{flag:'wx'});
      win.webContents.debugger.detach();
    }
    risultato.stato='passato';const errori=verificaResa(d,risultato,opzioni);
    if(errori.length)throw new Error(errori.join('; '));
    verificaImmagini(out,risultato.prove);
  } catch(e) {risultato.stato='fallito';risultato.errore=e.message;process.exitCode=1;}
  finally {
    try{fs.writeFileSync(path.join(out,'resa.json'),JSON.stringify(risultato,null,2)+'\n');}catch(e){console.error(e);process.exitCode=1;}
    if(win&&!win.isDestroyed())win.destroy();
    console.log('Profilo temporaneo del solo giro: '+profile);app.exit(process.exitCode||0);
  }
}
module.exports={attesiFrase,verificaMisura,verificaResa,verificaImmagini,verificaPDF,nomeImmagine,ammessaRichiesta,controllaDOM,visibileDOM,osservaInizio,valutaTest,eseguiBanco};
// Electron 41 default_app usa import(): require.main non identifica più questo ingresso.
// Un require/import da Node resta privo di effetti, anche se eseguito direttamente.
if(process.versions.electron&&process.type==='browser')avvia().catch(e=>{console.error(e);process.exit(1);});
