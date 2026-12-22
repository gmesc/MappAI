'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {creaAdapterGoogle,LIMITI_GOOGLE}=require('../tools/prova-per-costruzione/adapters/google.mjs');
const {casoGoogle,timerFinto,microgiri}=require('./fixtures/router-adapter-0142/casi.mjs');
const attesi=require('./fixtures/router-adapter-0142/attesi.json');
function crea(d=casoGoogle(),extra={}) {
    return creaAdapterGoogle({modello:d.identita.model,fase:d.identita.fase,validaContenuto:d.validaContenuto,
        trasporto:async()=>({status:200,body:JSON.stringify(d.originale)}),...extra});
}
test('Google richiesta nativa indipendente, raw e metadati; STOP con quattro su sei resta parziale',{timeout:2000},async()=>{
    const d=casoGoogle(), raw=JSON.stringify(d.originale,null,2); let invii=0;
    const a=crea(d,{trasporto:async native=>{invii++;assert.deepEqual(native,attesi.google);return {status:200,body:raw};}});
    const r=await a.spedisci(d.richiesta);
    assert.equal(invii,1);assert.equal(r._googleHTTP.raw,raw);
    assert.deepEqual(r._googleHTTP.originale,d.originale);
    assert.deepEqual(a.validaCompletamento(r),{stato:'parziale',motivo:'elementi-contati',copertura:{richiesti:6,ottenuti:4}});
    assert.equal(a.archivio()[0].tentativo,1);assert.deepEqual(r.usageMetadata,d.originale.usageMetadata);
});
for(const [nome,modifica] of [
 ['provider',r=>r.provider='infomaniak'],['modello',r=>r.model='altro'],['fase',r=>r.fase='giudice'],
 ['dati',r=>r.dati={}],['opzioni',r=>r.opzioniPonte={pensiero:false}],['tools',r=>r.payload.tools=[]],
 ['campo config',r=>r.payload.generationConfig._privato=true],['schema non oggetto',r=>r.payload.generationConfig.responseSchema=[]],
 ['schema senza JSON',r=>delete r.payload.generationConfig.responseMimeType],['temperature',r=>r.payload.generationConfig.temperature=3],
 ['output nullo',r=>r.payload.generationConfig.maxOutputTokens=0],['media',r=>r.payload.contents[0].parts=[{inlineData:{data:'finto'}}]],
 ['system estraneo',r=>r.payload.systemInstruction.role='system'],['role',r=>r.payload.contents[0].role='assistant']
])test('Google guardia prima del trasporto: '+nome,{timeout:2000},async()=>{
    const d=casoGoogle();modifica(d.richiesta);const prima=structuredClone(d.richiesta);let invii=0;
    const a=crea(d,{trasporto:()=>{invii++;throw Error('Non deve partire');}});
    await assert.rejects(a.spedisci(d.richiesta),e=>e.inviata===false);
    assert.equal(invii,0);assert.deepEqual(a.archivio(),[]);assert.deepEqual(d.richiesta,prima);
});
for(const [nome,mutate] of [
 ['limite',b=>b.candidates[0].finishReason='MAX_TOKENS'],['fine ignota',b=>b.candidates[0].finishReason='NUOVA_FINE'],
 ['fine assente',b=>delete b.candidates[0].finishReason],['nessun candidato',b=>b.candidates=[]],
 ['due candidati',b=>b.candidates.push(structuredClone(b.candidates[0]))],
 ['blocco prompt',b=>b.promptFeedback={blockReason:'SAFETY'}],['blocco candidato',b=>b.candidates[0].safetyRatings=[{blocked:true}]],
 ['function call',b=>b.candidates[0].content.parts=[{functionCall:{name:'no'}}]],
 ['solo pensiero',b=>b.candidates[0].content.parts[0].thought=true]
])test('Google conserva risposta non applicabile: '+nome,{timeout:2000},async()=>{
    const d=casoGoogle();mutate(d.originale);const a=crea(d),r=await a.spedisci(d.richiesta);
    assert.equal(r._googleHTTP.raw,JSON.stringify(d.originale));assert.deepEqual(r._googleHTTP.originale,d.originale);
    assert.equal(a.validaCompletamento(r).stato,'non_disponibile');
});
test('Google parti thought conservate nella sorgente e separate dal testo finale',{timeout:2000},async()=>{
    const d=casoGoogle();d.originale.candidates[0].content.parts.unshift({text:'Nota interna sintetica',thought:true});
    const a=crea(d),r=await a.spedisci(d.richiesta);
    assert.equal(r._googleHTTP.originale.candidates[0].content.parts[0].thought,true);
    assert.equal(r._googleHTTP.testoFinale,JSON.stringify({elementi:['a','b','c','d']}));
    assert.equal(a.validaCompletamento(r).stato,'parziale');
});
for(const [nome,raw] of [['JSON rotto','{"candidates":'],['duplicati','{"a":1,"a":2}'],['UTF8 invalido',Buffer.from([0xc3,0x28])]])
 test('Google raw non riparato: '+nome,{timeout:2000},async()=>{
    const d=casoGoogle(), a=crea(d,{trasporto:async()=>({status:200,body:raw})}),r=await a.spedisci(d.richiesta);
    assert.deepEqual(Buffer.from(r._googleHTTP.rawBase64,'base64'),Buffer.from(raw));
    assert.equal(a.validaCompletamento(r).stato,'non_disponibile');assert.equal(r._googleHTTP.originale,null);
 });
for(const status of [429,500])test('Google HTTP '+status+': un invio, raw errore e nessun ritento',{timeout:2000},async()=>{
    const d=casoGoogle();let n=0;const a=crea(d,{trasporto:async()=>{n++;return {status,body:'{"error":"finto"}'};}});
    const r=await a.spedisci(d.richiesta);assert.equal(n,1);assert.equal(a.archivio().length,1);
    assert.equal(r._googleHTTP.status,status);assert.equal(r._googleHTTP.raw,'{"error":"finto"}');
    assert.equal(a.validaCompletamento(r).stato,'non_disponibile');
});
for(const [nome,change] of [['assente',b=>delete b.usageMetadata],['null',b=>b.usageMetadata=null],
 ['parziale',b=>delete b.usageMetadata.totalTokenCount],['incoerente',b=>b.usageMetadata.totalTokenCount=1],
 ['negativo',b=>b.usageMetadata.promptTokenCount=-1]])test('Google uso '+nome+' non diventa zero',{timeout:2000},async()=>{
    const d=casoGoogle();change(d.originale);const a=crea(d),r=await a.spedisci(d.richiesta);
    assert.equal(Object.hasOwn(r,'usageMetadata'),false);assert.equal(r._googleHTTP.usagePresente,Object.hasOwn(d.originale,'usageMetadata'));
    assert.deepEqual(r._googleHTTP.usageOriginale,d.originale.usageMetadata??null);
    assert.equal(a.validaCompletamento(r).stato,'parziale');
});
test('Google risposta alterata rifiutata, archivio e richiesta indipendenti dal chiamante',{timeout:2000},async()=>{
    const d=casoGoogle(),a=crea(d),r=await a.spedisci(d.richiesta), prima=a.archivio();
    d.richiesta.payload.contents[0].parts[0].text='mutato';d.originale.usageMetadata.totalTokenCount=99;
    const falso=structuredClone(r);falso._googleHTTP.validazione.stato='completo';
    assert.equal(a.validaCompletamento(falso).stato,'non_disponibile');assert.deepEqual(a.archivio(),prima);
    assert.throws(()=>r._googleHTTP.originale.candidates.pop(),TypeError);
});
test('Google timeout finito, un timer, chiusura tardiva senza applicare o inventare uso',{timeout:2000},async()=>{
    const d=casoGoogle(),timer=timerFinto();let risolvi,chiusure=0,n=0,signal;
    const a=crea(d,{timer,trasporto:(_r,o)=>{n++;signal=o.signal;return new Promise(r=>risolvi=r);}});
    const p=a.spedisci(d.richiesta);timer.scatta();const r=await p,prima=a.archivio();
    assert.equal(n,1);assert.equal(signal.aborted,true);assert.equal(timer.attivi.size,0);
    assert.deepEqual(timer.tempi,[LIMITI_GOOGLE.attesaMs]);assert.equal(a.validaCompletamento(r).stato,'non_disponibile');
    risolvi({status:200,body:JSON.stringify(d.originale),chiudi(){chiusure++;}});await microgiri();
    assert.equal(chiusure,1);assert.deepEqual(a.archivio(),prima);assert.equal(Object.hasOwn(r,'usageMetadata'),false);
});
test('Google prefisso limitato dichiarato e byte osservati contati',{timeout:2000},async()=>{
    const d=casoGoogle(), raw=' '.repeat(LIMITI_GOOGLE.bytes+1),a=crea(d,{trasporto:async()=>({status:200,body:raw})});
    const r=await a.spedisci(d.richiesta),rec=a.archivio()[0];
    assert.equal(rec.rawCompleto,false);assert.equal(rec.bytesOsservati,LIMITI_GOOGLE.bytes+1);
    assert.equal(Buffer.from(rec.rawBase64,'base64').length,LIMITI_GOOGLE.bytes);
    assert.equal(a.validaCompletamento(r).stato,'non_disponibile');
});

for(const [nome,change] of [['safety forma errata',b=>b.candidates[0].safetyRatings={some:42}],
 ['indice candidato ambiguo',b=>b.candidates[0].index=2],['errore con corpo 200',b=>b.error={message:'errore sintetico'}]])
 test('Google metadati anomali non fanno perdere raw: '+nome,{timeout:2000},async()=>{
    const d=casoGoogle();change(d.originale);const a=crea(d),r=await a.spedisci(d.richiesta);
    assert.equal(r._googleHTTP.raw,JSON.stringify(d.originale));assert.equal(a.validaCompletamento(r).stato,'non_disponibile');
 });

test('P5 Google annullato dopo la risposta: nessuna applicazione diretta',{timeout:2000},async()=>{
    const d=casoGoogle(),c=new AbortController(),a=crea(d,{signal:c.signal});
    const r=await a.spedisci(d.richiesta);assert.equal(a.validaCompletamento(r).stato,'parziale');
    c.abort();assert.equal(a.validaCompletamento(r).motivo,'google-contesto-annullato');
    assert.equal(a.archivio()[0].raw,JSON.stringify(d.originale));
});
test('P5 Google limite documentato: 180 secondi',{timeout:2000},async()=>{
    const timer=timerFinto(),d=casoGoogle(),a=crea(d,{timer,trasporto:()=>new Promise(()=>{})});
    const p=a.spedisci(d.richiesta);assert.deepEqual(timer.tempi,[180000]);timer.scatta();await p;
});
test('R1 Google somma incoerente di testo e ragionamento: uso incerto',{timeout:2000},async()=>{
    const d=casoGoogle();d.originale.usageMetadata={promptTokenCount:10,candidatesTokenCount:20,thoughtsTokenCount:8,totalTokenCount:30};
    const a=crea(d),r=await a.spedisci(d.richiesta);
    assert.equal(Object.hasOwn(r,'usageMetadata'),false);
    assert.deepEqual(r._googleHTTP.usageOriginale,d.originale.usageMetadata);
    assert.deepEqual(r._googleHTTP.diagnosticaUso,['usage-incoerente']);
});

for(const thoughts of [undefined,8])test('R1 Google totale con quota non spiegata: '+thoughts,{timeout:2000},async()=>{
    const d=casoGoogle();d.originale.usageMetadata={promptTokenCount:10,candidatesTokenCount:12,totalTokenCount:31};
    if(thoughts!==undefined)d.originale.usageMetadata.thoughtsTokenCount=thoughts;
    const a=crea(d),r=await a.spedisci(d.richiesta);
    assert.equal(Object.hasOwn(r,'usageMetadata'),false);
    assert.deepEqual(r._googleHTTP.usageOriginale,d.originale.usageMetadata);
    assert.deepEqual(r._googleHTTP.diagnosticaUso,['usage-incoerente']);
});
