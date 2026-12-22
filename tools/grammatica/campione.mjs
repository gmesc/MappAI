#!/usr/bin/env node
// Banco 0150. Nessuna rete, installazione, configurazione o risorsa del progetto aperto.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const core = require(path.join(root, 'public/js/mappai-grammatica-core.js'));
const view = require(path.join(root, 'public/js/mappai-grammatica-view.js'));
const stampa = require('./stampa.cjs');
const hash = b => createHash('sha256').update(b).digest('hex');
const stato = (stato, dettaglio = '') => ({ stato, dettaglio });
const fail = (codice, messaggio) => Object.assign(new Error(messaggio), { codice });
const entro = (figlio, padre) => figlio === padre || figlio.startsWith(padre + path.sep);
const fileModuli = ['public/js/mappai-grammatica-core.js', 'public/js/mappai-grammatica-view.js', 'tools/grammatica/campione.mjs', 'tools/grammatica/stampa.cjs', 'tests/grammatica-core.test.js', 'tests/grammatica-view.test.js'];
const fileAsset = ['public/js/lucide.min.js', ...['Regular','Italic','Bold','BoldItalic'].map(n => 'public/fonts/Atkinson-' + n + '.ttf')];
const git = args => {
  const r = spawnSync('git', args, { cwd:root, encoding:'utf8', timeout:10000 });
  if (r.status !== 0) throw fail('base_non_verificabile', 'Impossibile leggere la base Git.');
  return r.stdout.trim();
};
const impronte = async files => Object.fromEntries(await Promise.all(files.map(async f => [f, hash(await fs.readFile(path.join(root,f)))])));
const ambienteFiglio = extra => {
  const env={};
  // Solo ambiente di esecuzione: non copiare credenziali, NODE_OPTIONS o contesto node:test.
  for(const k of ['PATH','HOME','USER','LOGNAME','TMPDIR','TMP','TEMP','LANG','LC_ALL','TZ','NODE_PATH','SystemRoot']) if(process.env[k]!==undefined) env[k]=process.env[k];
  return {...env,...extra};
};
function opzioni(args) {
  const o = {};
  while (args.length) {
    const k = args.shift();
    if (!['--input','--out','--verifica','--pdf'].includes(k) || k in o) throw fail('argomento_non_valido', 'Opzione ignota o ripetuta: ' + k);
    if (k === '--input' || k === '--out') {
      const v = args.shift(); if (!v || v.startsWith('--')) throw fail('argomento_non_valido', 'Manca il valore di ' + k); o[k] = v;
    } else o[k] = true;
  }
  if (!o['--input'] || !o['--out']) throw fail('argomento_non_valido', 'Uso: node tools/grammatica/campione.mjs --input dossier.json --out CARTELLA_NUOVA [--verifica] [--pdf]');
  return o;
}
async function destinazione(nominale) {
  const assoluto = path.resolve(nominale), padre = await fs.realpath(path.dirname(assoluto));
  const reale = path.join(padre,path.basename(assoluto));
  const checkout = await fs.realpath(root), main = path.dirname(await fs.realpath(path.resolve(root,git(['rev-parse','--git-common-dir']))));
  // Uscite solo nella directory temporanea di sistema: non serve leggere la configurazione dei vault.
  const temp = await fs.realpath(os.tmpdir()), tmp = await fs.realpath('/tmp');
  if ((!entro(reale,temp) && !entro(reale,tmp)) || entro(reale,checkout) || entro(reale,main) || reale===temp || reale===tmp) throw fail('destinazione_non_ammessa','Usare una nuova sottocartella temporanea, esterna a checkout, vault e profili.');
  // mkdir non ricorsivo: mai riutilizzare una cartella né seguire un link finale preesistente.
  await fs.mkdir(reale);
  return reale;
}
async function documento(d) {
  const [coreJs,viewJs,lucideJs] = await Promise.all(fileModuli.slice(0,2).concat(fileAsset[0]).map(f=>fs.readFile(path.join(root,f),'utf8')));
  const fonts = await Promise.all(['Regular','Italic','Bold','BoldItalic'].map(async (n,i) => '@font-face{font-family:Atkinson;font-style:'+(i%2?'italic':'normal')+';font-weight:'+(i>1?'700':'400')+';src:url(data:font/ttf;base64,'+(await fs.readFile(path.join(root,'public/fonts/Atkinson-'+n+'.ttf'))).toString('base64')+') format("truetype");font-display:block}'));
  const lucide = require(path.join(root,fileAsset[0]));
  const icone = lucide.icons || lucide;
  const script = s => s.replace(/<\/script/gi,'<\\/script');
  return '<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data:; connect-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>Otto frasi · tre analisi</title><style>'+fonts.join('\n')+'\n'+view.css+'</style></head><body><main class="g-app"><label>Tema <select id="tema"><option value="chiaro">Chiaro</option><option value="scuro">Scuro</option></select></label><div id="banco"></div></main><main class="g-print">'+view.stampa(d,icone)+'</main><script type="application/json" id="dossier">'+view.jsonSicuro(d)+'</script><script>'+script(lucideJs)+'</script><script>'+script(coreJs)+'</script><script>'+script(viewJs)+'</script><script>\n'+
    'const dati=JSON.parse(document.getElementById("dossier").textContent);\n'+
    'const banco=MappAIGrammaticaView.monta(document.getElementById("banco"),dati,{icone:lucide.icons||lucide});\n'+
    'document.getElementById("tema").addEventListener("change",e=>{document.body.dataset.theme=e.target.value;});\n'+
    // Le linee della parte di stampa si disegnano già con i font pronti e di nuovo a ogni ⌘P:
    // valgono anche dove il browser non lancia beforeprint.
    'const preparaStampa=()=>MappAIGrammaticaView.preparaStampa(document);\n'+
    'window.addEventListener("beforeprint",preparaStampa);\n'+
    'document.fonts.ready.then(()=>{MappAIGrammaticaView.layout(document.getElementById("banco"));preparaStampa();});\n'+
    '</script></body></html>';
}
let out = null, ricevuta = null;
async function salvaRicevuta() {
  ricevuta.output = {};
  for (const f of await fs.readdir(out)) {
    if (f === 'verifica.json' || !(await fs.stat(path.join(out,f))).isFile()) continue;
    ricevuta.output[f] = hash(await fs.readFile(path.join(out,f)));
  }
  await fs.writeFile(path.join(out,'verifica.json'), JSON.stringify(ricevuta,null,2)+'\n');
}
try {
  const o = opzioni(process.argv.slice(2));
  const input = await fs.readFile(path.resolve(o['--input']));
  out = await destinazione(o['--out']);
  ricevuta = {
    giro:randomUUID(), base:git(['rev-parse','HEAD']), ambiente:{node:process.version,piattaforma:process.platform},
    input:{sha256:hash(input)}, moduli:await impronte(fileModuli), asset:await impronte(fileAsset),
    esiti:Object.fromEntries(['struttura','attesi','resa','stampa','riapertura','lettura_pdf','gate_giacomo'].map(k=>[k,stato('non_eseguito')])), output:{}
  };
  let d; try { d=JSON.parse(input.toString('utf8')); } catch(e) { throw fail('json_non_valido','Il JSON non è leggibile; nessuna riparazione automatica.'); }
  const r=core.valida(d);
  if (!r.ok) { ricevuta.esiti.struttura=stato('fallito'); ricevuta.errori=r.errori; throw fail('contratto_non_valido','Il dossier non rispetta il contratto.'); }
  ricevuta.esiti.struttura=stato('passato');
  ricevuta.dossier={schema:d.schema,id:d.id,revisione:d.revisione,frasi:d.frasi.map(f=>({id:f.id,revisione:f.revisione}))};
  ricevuta.conteggi={frasi:d.frasi.length,parole:d.frasi.flatMap(f=>f.grammaticale).length,argomenti:d.frasi.flatMap(f=>f.valenziale.argomenti).length,nodi:d.frasi.flatMap(f=>core.viste(d,f.id).viste.valenziale.nodi).length,aree:d.frasi.length*3};
  const json=JSON.stringify(d,null,2)+'\n';
  await fs.writeFile(path.join(out,'dossier.json'),json,{flag:'wx'});
  const riletto=JSON.parse(await fs.readFile(path.join(out,'dossier.json'),'utf8'));
  if (JSON.stringify(riletto)!==JSON.stringify(d)) throw fail('riapertura_fallita','Il dossier riletto è differente.');
  ricevuta.esiti.riapertura=stato('passato','Scrittura e rilettura completa nel giro; il secondo giro indipendente resta da confrontare.');
  await fs.writeFile(path.join(out,'campione.html'),await documento(riletto),{flag:'wx'});
  if (o['--verifica']) {
    const envTest=ambienteFiglio({MAPPAI_GRAMMATICA_INPUT:path.join(out,'dossier.json')});
    // node:test eredita questa sentinella: un figlio può saltare tutti i file e uscire 0.
    delete envTest.NODE_TEST_CONTEXT;
    const r=spawnSync(process.execPath,['--test','--test-reporter=tap','tests/grammatica-core.test.js','tests/grammatica-view.test.js'],{cwd:root,env:envTest,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
    await fs.writeFile(path.join(out,'test-node.log'),(r.stdout||'')+(r.stderr||'')+(r.error?'\n'+r.error.message:''));
    const verificaTest=stampa.valutaTest(r);
    ricevuta.esiti.attesi={...stato(verificaTest.ok?'passato':'fallito','Test sul JSON appena scritto; uscita '+r.status),conteggi:verificaTest.conteggi,salti:verificaTest.salti,attesi:verificaTest.attesi};
    if (!verificaTest.ok) throw fail('attesi_falliti','Gli attesi indipendenti non sono superati o i conteggi/salti non corrispondono a quelli dichiarati.');
  }
  if (o['--verifica'] || o['--pdf']) {
    // Electron è riservato a Giacomo. Le regressioni Node passano un sostituto esplicito.
    ricevuta.esiti.resa=stato('fallito','Banco richiesto, non ancora convalidato.');
    if(o['--pdf'])ricevuta.esiti.stampa=stato('fallito','Stampa richiesta, non ancora convalidata.');
    const main=path.dirname(await fs.realpath(path.resolve(root,git(['rev-parse','--git-common-dir']))));
    const electron=process.env.MAPPAI_GRAMMATICA_ELECTRON_BIN || require(require.resolve('electron',{paths:[root,main]}));
    const binario=await fs.realpath(electron);
    ricevuta.ambiente.electron={richiesto:electron,eseguibile:binario,override:!!process.env.MAPPAI_GRAMMATICA_ELECTRON_BIN,variabile:'MAPPAI_GRAMMATICA_ELECTRON_BIN',runtime:null};
    const env=ambienteFiglio();
    const r=await stampa.eseguiBanco(electron,[path.join(root,'tools/grammatica/stampa.cjs'),'--out',out,...(o['--verifica']?['--verifica']:[]),...(o['--pdf']?['--pdf']:[])],{cwd:root,env,giroInput:hash(Buffer.from(json))});
    ricevuta.ambiente.electron.avvio={confermato:r.avvioConfermato,errore:r.errore,durataMs:r.durataMs,limiteAvvioMs:r.avvioMs,limiteGiroMs:r.tempoMs,uscita:r.status,segnale:r.segnale};
    await fs.writeFile(path.join(out,'electron.log'),r.stdout+r.stderr+(r.errore?'\n'+r.errore:''));
    if(r.errore){ricevuta.esiti.resa=stato('fallito',r.errore);throw fail(r.errore,r.avvioConfermato?'Il banco si è interrotto dopo il segnale di avvio.':'Segnale di avvio del giro non ricevuto entro '+r.avvioMs+' ms o figlio terminato prima del segnale.');}
    let resa; try { resa=JSON.parse(await fs.readFile(path.join(out,'resa.json'),'utf8')); } catch(e) { resa=null; }
    ricevuta.ambiente.electron.runtime=resa?.runtime||null;
    const erroriResa=stampa.verificaResa(d,resa,{verifica:!!o['--verifica'],pdf:!!o['--pdf']});
    if(resa?.runtime?.eseguibile){try{if(await fs.realpath(resa.runtime.eseguibile)!==binario)erroriResa.push('Eseguibile osservato diverso da quello lanciato.');}catch(e){erroriResa.push('Eseguibile osservato non verificabile.');}}
    if (r.status!==0 || resa?.giroInput!==hash(Buffer.from(json)) || erroriResa.length) {
      ricevuta.esiti.resa=stato('fallito',erroriResa.join('; '));throw fail('banco_fallito','Banco non convalidato: leggere electron.log, resa.json e verifica.json.');
    }
    stampa.verificaImmagini(out,resa.prove);
    if (o['--pdf']) {
      ricevuta.pdf=stampa.verificaPDF(out,d);
    }
    ricevuta.esiti.resa=stato('passato',o['--verifica']?'Matrice completa delle misure DOM, conteggi, legende, colori, linee e PNG.':'Sole misure DOM di stampa; matrice interattiva non richiesta.');
    ricevuta.esiti.stampa=o['--pdf']?stato('passato','PDF analizzato con pdfinfo/pdftotext; tutte le pagine restano da ispezionare.'):stato('non_eseguito','PDF non richiesto: nessuna analisi del PDF eseguita.');
  }
  ricevuta.concluso=true; await salvaRicevuta();
  console.log('Artefatti del giro scritti in '+out+'. Verifiche manuali: non eseguite.');
} catch(e) {
  if(ricevuta && out) { ricevuta.concluso=false; ricevuta.errore={codice:e.codice||e.code||'errore_banco',messaggio:e.message}; try { await salvaRicevuta(); } catch(scrittura) { console.error('Ricevuta non scrivibile: '+scrittura.message); } }
  console.error((e.codice||e.code||'errore_banco')+': '+e.message); process.exitCode=1;
}
