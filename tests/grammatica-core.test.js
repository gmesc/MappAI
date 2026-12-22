const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../public/js/mappai-grammatica-core.js');
const dossier = JSON.parse(fs.readFileSync(process.env.MAPPAI_GRAMMATICA_INPUT || path.join(__dirname, 'fixtures/grammatica/otto-frasi.json'), 'utf8'));
const copia = x => JSON.parse(JSON.stringify(x));

// Attesi trascritti dall'ADR e dal campione; non importati dalla fixture né dal core.
const attesi = [
  ['F01','Oggi la giovane maestra consegna il quaderno a Luca.','consegnare','affidare / recapitare',
    [['soggetto','la giovane maestra'],['predicato_verbale','consegna'],['complemento_oggetto','il quaderno'],['complemento_termine','a Luca'],['complemento_tempo_determinato','Oggi']],
    [['soggetto','la maestra'],['oggetto_diretto','il quaderno'],['oggetto_indiretto','a Luca']],['giovane'],['Oggi']],
  ['F02','Oggi consegno il quaderno a Luca.','consegnare','affidare / recapitare',
    [['soggetto','[io]'],['predicato_verbale','consegno'],['complemento_oggetto','il quaderno'],['complemento_termine','a Luca'],['complemento_tempo_determinato','Oggi']],
    [['soggetto','[io]'],['oggetto_diretto','il quaderno'],['oggetto_indiretto','a Luca']],[],['Oggi']],
  ['F03','Luca abita a Lugano.','abitare','risiedere',
    [['soggetto','Luca'],['predicato_verbale','abita'],['complemento_stato_in_luogo','a Lugano']],
    [['soggetto','Luca'],['argomento_locativo','a Lugano']],[],[]],
  ['F04','Luca legge un libro a Lugano.','leggere','leggere un testo',
    [['soggetto','Luca'],['predicato_verbale','legge'],['complemento_oggetto','un libro'],['complemento_stato_in_luogo','a Lugano']],
    [['soggetto','Luca'],['oggetto_diretto','un libro']],[],['a Lugano']],
  ['F05','La maestra presenta Luca a Sara.','presentare','far conoscere qualcuno a qualcuno',
    [['soggetto','La maestra'],['predicato_verbale','presenta'],['complemento_oggetto','Luca'],['complemento_termine','a Sara']],
    [['soggetto','La maestra'],['oggetto_diretto','Luca'],['oggetto_indiretto','a Sara']],[],[]],
  ['F06','Il progetto presenta un vantaggio.','presentare','avere / comportare una caratteristica',
    [['soggetto','Il progetto'],['predicato_verbale','presenta'],['complemento_oggetto','un vantaggio']],
    [['soggetto','Il progetto'],['oggetto_diretto','un vantaggio']],[],[]],
  ['F07','Luca saluta la maestra.','salutare','rivolgere un saluto a qualcuno',
    [['soggetto','Luca'],['predicato_verbale','saluta'],['complemento_oggetto','la maestra']],
    [['soggetto','Luca'],['oggetto_diretto','la maestra']],[],[]],
  ['F08','Luca la saluta.','salutare','rivolgere un saluto a qualcuno',
    [['soggetto','Luca'],['predicato_verbale','saluta'],['complemento_oggetto','la']],
    [['soggetto','Luca'],['oggetto_diretto','la']],[],[]]
];
const formaVerbo = { consegna:['consegnare',1,3,'transitivo'], consegno:['consegnare',1,1,'transitivo'], abita:['abitare',1,3,'intransitivo'], legge:['leggere',2,3,'transitivo'], presenta:['presentare',1,3,'transitivo'], saluta:['salutare',1,3,'transitivo'] };
function morfologia(parola, frase) {
  const w = parola.toLowerCase(), t = {};
  if (formaVerbo[w]) { const [lemma,coniugazione,persona,transitivita] = formaVerbo[w]; return ['verbo',lemma,{coniugazione,modo:'indicativo',tempo:'presente',persona,numero:'singolare',forma:'attiva',transitivita},[]]; }
  if (frase === 'F08' && w === 'la') return ['pronome','la',{tipoPronome:'personale',persona:3,genere:'femminile',numero:'singolare',atono:true},[]];
  if (['la','il','un'].includes(w)) return ['articolo',w,{tipoArticolo:w==='un'?'indeterminativo':'determinativo',genere:w==='la'?'femminile':'maschile',numero:'singolare'},[]];
  if (w==='oggi') return ['avverbio','oggi',{tipoAvverbio:'tempo',invariabile:true},[]];
  if (w==='a') return ['preposizione','a',{tipoPreposizione:'semplice',invariabile:true},[]];
  if (w==='giovane') return ['aggettivo','giovane',{tipoAggettivo:'qualificativo',grado:'positivo',genere:'femminile',numero:'singolare'},[]];
  const nomi = {
    maestra: ['comune','femminile','persona'], Luca:['proprio','maschile','persona'], Sara:['proprio','femminile','persona'],
    quaderno:['comune','maschile','cosa'], libro:['comune','maschile','cosa'], progetto:['comune','maschile'], vantaggio:['comune','maschile'], Lugano:['proprio',null,'luogo']
  };
  assert.ok(nomi[parola], 'Parola assente dagli attesi: '+parola);
  const [tipoNome,genere,referente] = nomi[parola]; Object.assign(t,{tipoNome,numero:'singolare'});
  if (genere) t.genere=genere; if (referente) t.referente=referente; if(parola==='vantaggio') t.astratto=true;
  return ['nome',parola,t,genere?[]:['genere']];
}
const superficie = n => n.sottinteso ? '['+n.testo+']' : n.testo;
test('G01 · contratto e conteggi del campione: 8 frasi, 43 parole, 19 argomenti, 31 nodi', () => {
  assert.deepEqual(core.valida(dossier),{ok:true,errori:[]});
  assert.equal(dossier.frasi.length,8); assert.equal(dossier.costruzioni.length,6);
  assert.equal(dossier.frasi.flatMap(f=>f.segmenti).filter(s=>s.tipo==='parola').length,43);
  assert.equal(dossier.frasi.flatMap(f=>f.segmenti).filter(s=>s.tipo==='punteggiatura').length,8);
  assert.equal(dossier.frasi.flatMap(f=>f.valenziale.argomenti).length,19);
  assert.equal(dossier.frasi.flatMap(f=>core.viste(dossier,f.id).viste.valenziale.nodi).length,31);
  assert.deepEqual(dossier.confronti.map(c=>c.frasi),[['F01','F02'],['F03','F04'],['F05','F06'],['F07','F08']]);
  assert.equal(dossier.riferimenti.length,9);
  for(const r of dossier.riferimenti) assert.ok(r.titolo.length>10 && r.localizzatore.length>3 && r.url.startsWith('https://'));
});
function verificaFrase(dossier, atteso) {
  const [id,testo,lemma,significato,logica,args,circ,exp] = atteso;
  const f=dossier.frasi.find(f=>f.id===id); assert.ok(f); assert.equal(f.testo,testo);
  const v=core.viste(dossier,id); assert.ok(v.ok,JSON.stringify(v.errori));
  const vv=v.viste; const words=testo.slice(0,-1).split(' ');
  assert.deepEqual(vv.grammaticale.map(g=>g.testo),words);
  words.forEach((w,i)=>{
    const [categoria,lem,tratti,nonValutati]=morfologia(w,id),g=vv.grammaticale[i];
    assert.deepEqual({categoria:g.categoria,lemma:g.lemma,tratti:g.tratti,nonValutati:g.nonValutati},{categoria,lemma:lem,tratti,nonValutati});
  });
  const ord=x=>x.map(a=>a.join('|')).sort();
  assert.deepEqual(ord(vv.logica.map(n=>[n.ruolo,superficie(n)])),ord(logica));
  assert.equal(vv.valenziale.costruzione.lemma,lemma); assert.equal(vv.valenziale.costruzione.significato,significato);
  assert.deepEqual(vv.valenziale.nodi.filter(n=>n.posto).map(n=>[n.ruolo,superficie(n)]),args);
  assert.deepEqual(vv.valenziale.nodi.filter(n=>n.posto).map(n=>[n.posto,n.ruolo,superficie(n)]),args.map((a,i)=>[i+1,...a]));
  assert.deepEqual(vv.valenziale.costruzione.posti,args.map((a,i)=>({numero:i+1,ruolo:a[0]})));
  const legami=args.map((_,i)=>({da:id+'-v',a:id+'-a'+(i+1),tipo:'argomento'}));
  if(id==='F01')legami.push({da:'F01-circ1',a:'F01-a1',tipo:'circostante'});
  assert.deepEqual(vv.valenziale.legami,legami);
  assert.deepEqual(vv.logica.flatMap(u=>u.attributi),id==='F01'?[{id:'F01-attr1',segmenti:['F01-p03'],unitaId:'F01-l2',testaId:'F01-p04',testo:'giovane',testa:'maestra'}]:[]);
  assert.equal(vv.frase.revisione,f.revisione);
  assert.deepEqual(vv.frase.riferimentiRegola,f.riferimentiRegola);
  assert.notStrictEqual(vv.grammaticale[0].tratti,f.grammaticale[0].tratti);
  assert.deepEqual(vv.valenziale.nodi.filter(n=>n.area==='circostanti').map(n=>n.testo),circ);
  assert.deepEqual(vv.valenziale.nodi.filter(n=>n.area==='espansioni').map(n=>n.testo),exp);
  assert.equal(vv.valenziale.nodi.filter(n=>n.ruolo==='verbo').length,1);
  assert.equal(vv.valenziale.legami.filter(l=>l.tipo==='argomento').length,args.length);
  assert.deepEqual(f.origine,{tipo:'esempio_costruito',riferimentoCampione:id});
  assert.ok(f.titolo && f.contesto && f.note.length>=3 && f.riferimentiRegola.length>=2);
  let offset=0;f.segmenti.forEach(s=>{assert.equal(testo.slice(s.inizio,s.fine),s.testo);assert.match(testo.slice(offset,s.inizio),/^\s*$/);offset=s.fine;});assert.equal(offset,testo.length);
}
for(const atteso of attesi) test('G01/G03 · attesi indipendenti '+atteso[0],()=>verificaFrase(dossier,atteso));
test('G03 · giovane separato e [io] non scritto; pronome espresso',()=>{
  const a=core.viste(dossier,'F01').viste, b=core.viste(dossier,'F02').viste, h=core.viste(dossier,'F08').viste;
  assert.deepEqual(a.valenziale.nodi.find(n=>n.ruolo==='soggetto').segmenti,['F01-p02','F01-p04']);
  assert.equal(a.logica.find(n=>n.ruolo==='soggetto').attributi[0].testaId,'F01-p04');
  assert.equal(a.valenziale.nodi.find(n=>n.ruolo==='circostante').bersaglioId,'F01-p04');
  assert.deepEqual(b.valenziale.nodi.find(n=>n.ruolo==='soggetto').indizi,['F02-p02']);
  assert.equal(b.grammaticale.some(g=>g.testo==='io'),false);
  assert.equal(h.valenziale.nodi.find(n=>n.ruolo==='oggetto_diretto').sottinteso,false);
  assert.equal(h.valenziale.nodi.length,3);
});
const mutanti = [
  ['schema','schema_non_supportato',d=>d.schema='@2'],['profilo','profilo_non_supportato',d=>d.profilo='altro'],
  ['campo','campo_non_ammesso',d=>d.frasi[0].coordinate=[]],['tipo','tipo_non_valido',d=>d.frasi[0].note={}],
  ['id','id_duplicato',d=>d.frasi[1].segmenti[0].id=d.frasi[0].segmenti[0].id],
  ['riferimento altra frase','riferimento_inesistente',d=>d.frasi[0].valenziale.espansioni[0].segmenti=['F02-p01']],
  ['superficie','testo_non_coerente',d=>d.frasi[0].segmenti[0].fine=3],
  ['testo prima','copertura_non_valida',d=>{d.frasi[0].testo='X'+d.frasi[0].testo;d.frasi[0].segmenti.forEach(s=>{s.inizio++;s.fine++;});}],
  ['testo dopo','copertura_non_valida',d=>d.frasi[0].testo+='X'],
  ['parola persa','copertura_non_valida',d=>d.frasi[0].grammaticale.pop()],
  ['parola doppia','copertura_non_valida',d=>d.frasi[0].grammaticale.push(copia(d.frasi[0].grammaticale[0]))],
  ['indizio non verbo','coerenza_analisi_non_valida',d=>{const f=d.frasi[1];f.logica.unita[0].realizzazione.indizi=['F02-p01'];f.valenziale.argomenti[0].realizzazione.indizi=['F02-p01'];}],
  ['quarto argomento','costruzione_non_coerente',d=>{const f=d.frasi[0];f.valenziale.argomenti.push({id:'extra',posto:4,realizzazione:{tipo:'espressa',segmenti:['F01-p01']}});f.valenziale.espansioni=[];}],
  ['senso trivalente F06','costruzione_non_coerente',d=>d.frasi[5].valenziale.costruzioneId=d.frasi[4].valenziale.costruzioneId],
  ['referente duplicato F08','copertura_non_valida',d=>d.frasi[7].valenziale.espansioni.push({id:'referente',segmenti:['F08-p02']} )],
  ['circostante senza testa','riferimento_inesistente',d=>d.frasi[0].valenziale.circostanti[0].bersaglioId='F02-p06'],
  ['attributo autoreferente','coerenza_analisi_non_valida',d=>d.frasi[0].logica.attributi[0].testaId='F01-p03'],
  ['attributo duplicato','coerenza_analisi_non_valida',d=>d.frasi[0].logica.attributi.push({...d.frasi[0].logica.attributi[0],id:'dup-attr'})],
  ['segmenti invertiti','copertura_non_valida',d=>d.frasi[0].valenziale.argomenti[0].realizzazione.segmenti.reverse()],
  ['tratto non pertinente','tratto_non_ammesso',d=>d.frasi[0].grammaticale[0].tratti.genere='maschile'],
  ['tratto perso','tratto_mancante',d=>delete d.frasi[0].grammaticale[4].tratti.tempo],
  ['nonValutati abusivo','tratto_non_ammesso',d=>d.frasi[0].grammaticale[4].nonValutati=['tempo']],
  ['lista vuota','tipo_non_valido',d=>d.frasi[0].valenziale.argomenti[0].realizzazione.segmenti=[]],
  ['posto ripetuto','costruzione_non_coerente',d=>d.costruzioni[0].posti[2].ruolo='oggetto_diretto'],
  ['costruzione mancante','riferimento_inesistente',d=>d.frasi[0].valenziale.costruzioneId='costruzione-assente'],
  ['predicato non unico','coerenza_analisi_non_valida',d=>d.frasi[7].logica.unita[2].ruolo='soggetto'],
  ['sottinteso non soggetto','coerenza_analisi_non_valida',d=>d.frasi[0].valenziale.argomenti[1].realizzazione={tipo:'sottintesa',testoRicostruito:'qualcosa',indizi:['F01-p05']}]
];
for (const [nome,codice,muta] of mutanti) test('G02/G04/G05 · rifiuta '+nome,()=>{
  const d=copia(dossier);muta(d);const r=core.valida(d);
  assert.equal(r.ok,false);assert.ok(r.errori.some(e=>e.codice===codice),JSON.stringify(r.errori));
  r.errori.forEach(e=>{assert.equal(typeof e.percorso,'string');assert.equal(typeof e.messaggio,'string');assert.ok('fraseId' in e);});
  assert.equal(core.viste(d,'F01').viste,null);
});
test('G04 · la validazione strutturale non certifica il significato',()=>{
  const d=copia(dossier);d.costruzioni.find(c=>c.id===d.frasi[5].valenziale.costruzioneId).significato='far conoscere una persona';
  assert.equal(core.valida(d).ok,true);assert.throws(()=>verificaFrase(d,attesi[5]),assert.AssertionError);
});
test('G05/G09 · immutabilità anche annidata e round-trip completo',()=>{
  const d=copia(dossier),prima=JSON.stringify(d);
  const freeze=x=>{if(x && typeof x==='object'){Object.values(x).forEach(freeze);Object.freeze(x);}};freeze(d);
  assert.ok(core.valida(d).ok);const v=core.viste(d,'F01');v.viste.frase.note.push('altra nota');
  assert.equal(JSON.stringify(d),prima);assert.deepEqual(copia(d),dossier);
  assert.equal(core.viste(d,'assente').errori[0].codice,'frase_inesistente');
  for(const value of [null,0,[],{},'testo',{...d,frasi:[null]}]) assert.doesNotThrow(()=>assert.equal(core.valida(value).ok,false));
});
test('G05 · il validatore non cabla le otto frasi né i totali',()=>{
  const d=copia(dossier);d.frasi=[d.frasi[7]];d.confronti=[];assert.equal(core.valida(d).ok,true);
});
test('G02 · intervalli UTF-16, non indici di punti Unicode',()=>{
  const d=copia(dossier),f=d.frasi[7];
  f.testo='𐐀uca la saluta.';f.segmenti[0].testo='𐐀uca';f.segmenti[0].fine++;
  f.segmenti.slice(1).forEach(s=>{s.inizio++;s.fine++;});
  assert.ok(core.valida(d).ok);
  f.segmenti[0].fine--;assert.equal(core.valida(d).ok,false);
});

test('ADMIN M4 · stesso contenuto con chiavi riordinate',()=>{
  const ordina=x=>Array.isArray(x)?x.map(ordina):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,ordina(x[k])])):x;
  const d=ordina(dossier);assert.deepEqual(core.valida(d),{ok:true,errori:[]});
  for(const a of attesi)verificaFrase(d,a);
});
test('ADMIN M5 · punteggiatura separata, parole non spezzate, [io] non parola',()=>{
  const casi=[
    d=>{const f=d.frasi[7];f.segmenti[2].testo='saluta.';f.segmenti[2].fine=15;f.segmenti.pop();},
    d=>{const f=d.frasi[2];f.segmenti.splice(0,1,{id:'F03-p01',tipo:'parola',inizio:0,fine:2,testo:'Lu'},{id:'F03-p01b',tipo:'parola',inizio:2,fine:4,testo:'ca'});f.grammaticale.splice(1,0,{segmentoId:'F03-p01b',lemma:'ca',categoria:'avverbio',tratti:{tipoAvverbio:'tempo',invariabile:true},nonValutati:[]});f.logica.unita[0].realizzazione.segmenti=['F03-p01','F03-p01b'];f.valenziale.argomenti[0].realizzazione.segmenti=['F03-p01','F03-p01b'];},
    d=>{const f=d.frasi[1];f.testo='[io] '+f.testo;f.segmenti.forEach(s=>{s.inizio+=5;s.fine+=5;});f.segmenti.unshift({id:'io-scritto',tipo:'parola',inizio:0,fine:4,testo:'[io]'});f.grammaticale.unshift({segmentoId:'io-scritto',lemma:'io',categoria:'pronome',tratti:{tipoPronome:'personale',persona:1,genere:'maschile',numero:'singolare',atono:true},nonValutati:[]});f.logica.unita[0].realizzazione={tipo:'espressa',segmenti:['io-scritto']};f.valenziale.argomenti[0].realizzazione=copia(f.logica.unita[0].realizzazione);}
  ];
  for(const cambia of casi){const d=copia(dossier);cambia(d);const r=core.valida(d);assert.equal(r.ok,false);assert.ok(r.errori.some(e=>e.codice==='testo_non_coerente'));}
});
test('ADMIN M6 · scambio dei posti F05 rilevato dagli attesi, non inferito dal validatore',()=>{
  const d=copia(dossier),c=d.costruzioni.find(c=>c.id==='presentare-persona');
  c.posti[1].ruolo='oggetto_indiretto';c.posti[2].ruolo='oggetto_diretto';d.frasi[4].valenziale.argomenti[1].posto=3;d.frasi[4].valenziale.argomenti[2].posto=2;
  assert.ok(core.valida(d).ok);assert.throws(()=>verificaFrase(d,attesi[4]),assert.AssertionError);
});
test('ADR §2 · bibliografia e rinvii possono essere liste vuote',()=>{
  const d=copia(dossier);d.riferimenti=[];d.costruzioni.forEach(c=>c.riferimentiRegola=[]);d.frasi.forEach(f=>f.riferimentiRegola=[]);
  assert.deepEqual(core.valida(d),{ok:true,errori:[]});
  d.frasi[0].riferimentiRegola=['S1'];assert.equal(core.valida(d).errori[0].codice,'riferimento_inesistente');
});

// Testimoni delle regole: ogni modifica rompe il contratto in un punto preciso.
const testimoniRegole = [
  ['dossier non oggetto','tipo_non_valido','$',()=>null],
  ['campo obbligatorio assente','tipo_non_valido','$.id',d=>{delete d.id;}],
  ['lista non array','tipo_non_valido','$.frasi',d=>{d.frasi={};}],
  ['lista frasi vuota','tipo_non_valido','$.frasi',d=>{d.frasi=[];}],
  ['testo vuoto','tipo_non_valido','$.frasi[0].titolo',d=>{d.frasi[0].titolo=' ';}],
  ['revisione dossier non intera','tipo_non_valido','$.revisione',d=>{d.revisione=1.2;}],
  ['revisione frase zero','tipo_non_valido','$.frasi[0].revisione',d=>{d.frasi[0].revisione=0;}],
  ['lingua ignota','tipo_non_valido','$.lingua',d=>{d.lingua='de';}],
  ['origine ignota','tipo_non_valido','$.frasi[0].origine.tipo',d=>{d.frasi[0].origine.tipo='citazione';}],
  ['origine campione ignota','tipo_non_valido','$.frasi[0].origine.riferimentoCampione',d=>{d.frasi[0].origine.riferimentoCampione='F99';}],
  ['versione col medesimo prefisso','schema_non_supportato','$.schema',d=>{d.schema='mappai-grammatica@2';}],
  ['lista ID ripetuti','id_duplicato','$.frasi[0].riferimentiRegola',d=>{d.frasi[0].riferimentiRegola=['S1','S1'];}],
  ['realizzazione ignota','tipo_non_valido','$.frasi[0].logica.unita[0].realizzazione.tipo',d=>{d.frasi[0].logica.unita[0].realizzazione.tipo='altra';}],
  ['URL HTTP','tipo_non_valido','$.riferimenti[0].url',d=>{d.riferimenti[0].url='http://example.org';}],
  ['quattro posti','costruzione_non_coerente','$.costruzioni[0].posti',d=>{d.costruzioni[0].posti.push({numero:4,ruolo:'argomento_locativo'});}],
  ['posti non consecutivi','costruzione_non_coerente','$.costruzioni[1].posti',d=>{d.costruzioni[1].posti[1].numero=5;d.frasi[2].valenziale.argomenti[1].posto=5;}],
  ['soggetto al secondo posto','costruzione_non_coerente','$.costruzioni[1].posti',d=>{d.costruzioni[1].posti[0].ruolo='argomento_locativo';d.costruzioni[1].posti[1].ruolo='soggetto';d.frasi[2].valenziale.argomenti[0].posto=2;d.frasi[2].valenziale.argomenti[1].posto=1;}],
  ['genere non valutato del verbo','tratto_non_ammesso','$.frasi[2].grammaticale[1].nonValutati',d=>{d.frasi[2].grammaticale[1].nonValutati=['genere'];}],
  ['tratti non oggetto','tipo_non_valido','$.frasi[0].grammaticale[0].tratti',d=>{d.frasi[0].grammaticale[0].tratti=[];}],
  ['valore del tratto ignoto','tratto_non_ammesso','$.frasi[0].grammaticale[4].tratti.tempo',d=>{d.frasi[0].grammaticale[4].tratti.tempo='futuro';}],
  ['tratto presente e non valutato','tratto_non_ammesso','$.frasi[0].grammaticale[3].tratti.genere',d=>{d.frasi[0].grammaticale[3].nonValutati=['genere'];}],
  ['invariabile obbligatorio','tratto_mancante','$.frasi[2].grammaticale[2].tratti.invariabile',d=>{delete d.frasi[2].grammaticale[2].tratti.invariabile;}],
  ['atono obbligatorio','tratto_mancante','$.frasi[7].grammaticale[1].tratti.atono',d=>{delete d.frasi[7].grammaticale[1].tratti.atono;}],
  ['confronto singolo','tipo_non_valido','$.confronti[0].frasi',d=>{d.confronti[0].frasi=['F01'];}],
  ['frase del confronto assente','riferimento_inesistente','$.confronti[0].frasi',d=>{d.confronti[0].frasi=['F01','F99'];}],
  ['fonte costruzione assente','riferimento_inesistente','$.costruzioni[0].riferimentiRegola',d=>{d.costruzioni[0].riferimentiRegola=['S99'];}],
  ['fonte frase assente','riferimento_inesistente','$.frasi[0].riferimentiRegola',d=>{d.frasi[0].riferimentiRegola=['S99'];}],
  ['sovrapposizione con coperture concordi','testo_non_coerente','$.frasi[2].segmenti[1]',d=>{const f=d.frasi[2];f.segmenti.splice(1,0,{...f.segmenti[0],id:'F03-dup'});f.grammaticale.splice(1,0,{...copia(f.grammaticale[0]),segmentoId:'F03-dup'});f.logica.unita[0].realizzazione.segmenti=['F03-p01','F03-dup'];f.valenziale.argomenti[0].realizzazione.segmenti=['F03-p01','F03-dup'];}],
  ['superficie diversa stessa lunghezza','testo_non_coerente','$.frasi[2].segmenti[0]',d=>{d.frasi[2].segmenti[0].testo='Muca';}],
  ['gap interno','copertura_non_valida','$.frasi[2].segmenti[2]',d=>{const f=d.frasi[2];f.testo='Luca abita X a Lugano.';f.segmenti.slice(2).forEach(s=>{s.inizio+=2;s.fine+=2;});}],
  ['tipo segmento errato','testo_non_coerente','$.frasi[0].segmenti[0]',d=>{d.frasi[0].segmenti[0].tipo='punteggiatura';}],
  ['unità attributo assente','riferimento_inesistente','$.frasi[0].logica.attributi[0].unitaId',d=>{d.frasi[0].logica.attributi[0].unitaId='assente';}],
  ['testa attributo articolo','coerenza_analisi_non_valida','$.frasi[0].logica.attributi[0]',d=>{d.frasi[0].logica.attributi[0].testaId='F01-p02';d.frasi[0].valenziale.circostanti[0].bersaglioId='F01-p02';}],
  ['attributo fuori unità','coerenza_analisi_non_valida','$.frasi[0].logica.attributi[0]',d=>{d.frasi[0].logica.attributi[0].segmenti=['F01-p01'];}],
  ['verbo plurisegmento','costruzione_non_coerente','$.frasi[2].valenziale.verbo',d=>{d.frasi[2].valenziale.verbo.segmenti=['F03-p01','F03-p02'];}],
  ['lemma del verbo discordante','costruzione_non_coerente','$.frasi[2].valenziale.verbo',d=>{d.frasi[2].grammaticale[1].lemma='risiedere';}],
  ['categoria del verbo discordante','costruzione_non_coerente','$.frasi[2].valenziale.verbo',d=>{const g=d.frasi[2].grammaticale[1];g.categoria='nome';g.tratti={tipoNome:'comune',numero:'singolare',genere:'maschile'};}],
  ['predicato scambiato con soggetto','coerenza_analisi_non_valida','$.frasi[2].logica',d=>{const u=d.frasi[2].logica.unita;u[0].realizzazione.segmenti=['F03-p02'];u[1].realizzazione.segmenti=['F03-p01'];}],
  ['indizi diversi fra livelli','coerenza_analisi_non_valida','$.frasi[1].valenziale.argomenti',d=>{d.frasi[1].valenziale.argomenti[0].realizzazione.indizi=['F02-p01'];}],
  ['testo sottinteso discordante','coerenza_analisi_non_valida','$.frasi[1].valenziale.argomenti',d=>{d.frasi[1].valenziale.argomenti[0].realizzazione.testoRicostruito='tu';}],
  ['attributo omesso','coerenza_analisi_non_valida','$.frasi[0].valenziale.circostanti',d=>{d.frasi[0].logica.attributi=[];}],
  ['espansione senza gruppo logico','coerenza_analisi_non_valida','$.frasi[3].valenziale.espansioni',d=>{d.frasi[3].logica.unita[3].ruolo='complemento_termine';}],
  ['accessore non JSON','tipo_non_valido','$',d=>{Object.defineProperty(d,'schema',{get(){throw Error('dato non JSON');}});}]
];
const chiusi=[[],['frasi',0],['frasi',0,'origine'],['frasi',0,'segmenti',0],['frasi',0,'grammaticale',0],['frasi',0,'logica'],['frasi',0,'logica','unita',0],['frasi',0,'logica','attributi',0],['frasi',0,'valenziale'],['frasi',0,'valenziale','verbo'],['frasi',0,'valenziale','argomenti',0],['frasi',0,'valenziale','argomenti',0,'realizzazione'],['frasi',0,'valenziale','circostanti',0],['frasi',0,'valenziale','espansioni',0],['riferimenti',0],['costruzioni',0],['costruzioni',0,'posti',0],['confronti',0]];
for(const cammino of chiusi)testimoniRegole.push(['campo chiuso '+cammino.join('.'),'campo_non_ammesso',null,d=>{cammino.reduce((a,k)=>a[k],d).campoEstraneo=true;}]);
function applica(cambia){const d=copia(dossier);const risultato=cambia(d);return risultato===undefined?d:risultato;}
function controllaRifiuto(api,codice,percorso,d){
  const r=api.valida(d);assert.equal(r.ok,false);
  assert.ok(r.errori.some(e=>e.codice===codice&&(!percorso||e.percorso===percorso)),JSON.stringify(r.errori));
  if(percorso&&percorso.startsWith('$.frasi[')){
    const index=Number(percorso.match(/\[(\d+)\]/)[1]);
    assert.ok(r.errori.some(e=>e.codice===codice&&e.percorso===percorso&&e.fraseId===d.frasi[index].id));
  }
}
for(const [nome,codice,percorso,cambia] of testimoniRegole)test('Regola · '+nome,()=>controllaRifiuto(core,codice,percorso,applica(cambia)));

test('ADMIN H2 · ogni punto di emissione errore del validatore viene realmente raggiunto',t=>{
  const source=fs.readFileSync(path.join(__dirname,'../public/js/mappai-grammatica-core.js'),'utf8');
  const punti=[];const osservati=new Set();
  const strumentato=source.replace(/\berrore\(/g,(match,offset)=>{const id=punti.length;punti.push({id,riga:source.slice(0,offset).split('\n').length});return '(__punti.add('+id+'), errore)(';});
  assert.ok(punti.length>0);const m={exports:{}};vm.runInNewContext(strumentato,{module:m,__punti:osservati});
  for(const [nome,codice,percorso,cambia] of testimoniRegole)controllaRifiuto(m.exports,codice,percorso,applica(cambia));
  for(const [nome,codice,muta] of mutanti){const d=copia(dossier);muta(d);controllaRifiuto(m.exports,codice,null,d);}
  assert.deepEqual(punti.filter(p=>!osservati.has(p.id)),[],'Punti senza testimone: '+JSON.stringify(punti.filter(p=>!osservati.has(p.id))));
  t.diagnostic('Punti errore raggiunti: '+osservati.size+'/'+punti.length+'; testimoni mirati: '+testimoniRegole.length+'; casi originari: '+mutanti.length);
});
test('Proiezioni · revisioni non iniziali e nessun alias dei tratti',()=>{
  const d=copia(dossier);d.revisione=12;d.frasi[0].revisione=7;verificaFrase(d,attesi[0]);
  const v=core.viste(d,'F01').viste;v.grammaticale[3].tratti.genere='maschile';assert.equal(d.frasi[0].grammaticale[3].tratti.genere,'femminile');
});
