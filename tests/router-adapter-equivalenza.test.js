'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {creaAdapterGoogle}=require('../tools/prova-per-costruzione/adapters/google.mjs');
const {creaAdapterInfomaniakStream}=require('../tools/prova-per-costruzione/adapters/infomaniak-stream.mjs');
const {creaContratto}=require('../tools/prova-per-costruzione/adapters/contratto-giudice.mjs');
const {eseguiOffline}=require('../tools/prova-per-costruzione/adapters/collegamento-offline.mjs');
const {creaFixture,MODELLI,casoGoogle,simulazione}=require('./fixtures/router-adapter-0142/casi.mjs');
const {payloadPer,involucroSintetico,creaStreamSintetico,corpoFinto}=require('./fixtures/router-adapter-0142/stream.mjs');
const attesi=require('./fixtures/router-adapter-0142/attesi.json');
for(const modello of MODELLI)test('equivalenza nativa e risposta completa, Adapter/core: '+modello,{timeout:2000},async()=>{
    const f=creaFixture()[0],contesto={modello,...f.contesto},payload=payloadPer(contesto);
    payload.systemInstruction={parts:[{text:'Sistema: uno.'},{text:' Due.'}]};
    payload.contents=[{role:'user',parts:[{text:'Richiesta: uno.'},{text:' Due.'}]},{role:'model',parts:[{text:'Risposta precedente.'}]},{role:'user',parts:[{text:'Verifica.'}]}];
    const native={...structuredClone(attesi.infomaniak),model:modello};
    assert.deepEqual(creaContratto(contesto).schema,native.response_format.json_schema.schema);
    const s=creaStreamSintetico(involucroSintetico(modello,f.testo),{misureByte:[1,7,19],multilinea:true});let n=0;
    const trasporto=async r=>{n++;assert.deepEqual(r,native);return {status:200,body:corpoFinto(s.pezzi)};};
    const richiesta={provider:'infomaniak',model:modello,fase:'giudice',payload,opzioniPonte:{},dati:null};
    const a=creaAdapterInfomaniakStream({contesto,trasporto}),r=await a.spedisci(richiesta);
    const out=await eseguiOffline({acceso:true,richiesta,identita:{provider:'infomaniak',model:modello,fase:'giudice'},contesto,trasporto,simulazione:simulazione()});
    assert.equal(n,2);assert.deepEqual(out.archivio,a.archivio());assert.deepEqual(out.esitoRouter.risposta,r);
    assert.deepEqual(out.esitoRouter.completamento,a.validaCompletamento(r));
    assert.deepEqual(out.archivio[0].stream.pezziRaw,s.pezzi.map(b=>Buffer.from(b).toString('base64')));
    assert.deepEqual(out.esitoRouter.completamento.copertura,{richiesti:4,ottenuti:4});
    assert.equal(out.esitoRouter.traccia.tentativi.filter(t=>t.inviata).length,1);
    assert.equal(out.cassaSimulata.speso,0.25);assert.equal(out.esitoRouter.traccia.tentativi[0].tentativo,out.archivio[0].tentativo);
});
test('Google Adapter/core, stessa richiesta attesa e tutta la risposta; marcatore tolto',{timeout:2000},async()=>{
    const d=casoGoogle(),raw=JSON.stringify(d.originale);let n=0;
    const trasporto=async r=>{n++;assert.deepEqual(r,attesi.google);return {status:200,body:raw};};
    const a=creaAdapterGoogle({modello:d.identita.model,fase:d.identita.fase,trasporto,validaContenuto:d.validaContenuto});
    const r=await a.spedisci(d.richiesta);d.richiesta.payload.generationConfig._strategia='diretta@1';
    const out=await eseguiOffline({acceso:true,richiesta:d.richiesta,identita:d.identita,trasporto,validaContenuto:d.validaContenuto,simulazione:simulazione()});
    assert.equal(n,2);assert.deepEqual(out.archivio,a.archivio());assert.deepEqual(out.esitoRouter.risposta,r);
    assert.deepEqual(out.esitoRouter.completamento,a.validaCompletamento(r));
    assert.equal(out.esitoRouter.traccia.configurazione.richiesta.payload.generationConfig._strategia,'diretta@1');
    assert.equal(Object.hasOwn(out.archivio[0].requestNative.body.generationConfig,'_strategia'),false);
});
test('Infomaniak quattro elementi su sei: denominatore conservato e ricevute docente inalterate',{timeout:2000},async()=>{
    const f=creaFixture()[0],contesto={modello:MODELLI[0],...f.contesto},valore=JSON.parse(f.testo);
    for(const n of [5,6]){
        contesto.items.push({id:'i-'+n,kind:'flashcard',question:'Dove?',answer:'Sulla mensola.'});
        contesto.claims.push({id:'c-'+n,itemId:'i-'+n,field:'answer',text:'Sulla mensola.'});
        valore.esame['i-'+n]=false;valore.affermazioni['c-'+n]={esito:'INCERTO',prove:[],problema:''};valore.segnalazioni['i-'+n]=[];
    }
    const ricevute=JSON.stringify(contesto.teacherDecisions),payload=payloadPer(contesto),s=creaStreamSintetico(involucroSintetico(contesto.modello,JSON.stringify(valore)));
    const identita={provider:'infomaniak',model:contesto.modello,fase:'giudice'};
    const out=await eseguiOffline({acceso:true,contesto,identita,richiesta:{...identita,payload,opzioniPonte:{},dati:null},
        trasporto:async()=>({status:200,body:corpoFinto(s.pezzi)}),simulazione:simulazione()});
    assert.equal(out.esitoRouter.completamento.stato,'parziale');assert.deepEqual(out.esitoRouter.completamento.copertura,{richiesti:6,ottenuti:4});
    assert.equal(JSON.stringify(out.provenienza.contesto.teacherDecisions),ricevute);assert.equal(out.validazioneApplicabile.qualita,'non-verificata');
});

// Regressioni richieste da ADMIN: casi sintetici, attesi indipendenti dal codice in prova.
{
const {casoGoogle,simulazione,timerFinto}=require('./fixtures/router-adapter-0142/casi.mjs');
function esempio(provider, indice=0) {
    if(provider==='google') {
        const d=casoGoogle();
        return {body:d.originale, config:{acceso:true, richiesta:d.richiesta, identita:d.identita,
            validaContenuto:d.validaContenuto, simulazione:simulazione(), timer:timerFinto()}};
    }
    const f=creaFixture()[indice], contesto={modello:MODELLI[0],...f.contesto};
    const identita={provider,model:contesto.modello,fase:'giudice'};
    return {body:involucroSintetico(contesto.modello,f.testo), config:{acceso:true,contesto,identita,
        richiesta:{...identita,payload:payloadPer(contesto),opzioniPonte:{},dati:null},
        simulazione:simulazione(),timer:timerFinto()}};
}
function prepara(d) {
    const google=d.config.identita.provider==='google';
    const raw=google?JSON.stringify(d.body):creaStreamSintetico(d.body).raw;
    return {raw, http:()=>({status:200,body:google?raw:corpoFinto([Buffer.from(raw)])})};
}
for(const provider of ['google','infomaniak']) {
    test('R1 candidati e ragionamento separati: '+provider,{timeout:2000},async()=>{
        const d=esempio(provider);
        if(provider==='google')d.body.usageMetadata={promptTokenCount:10,candidatesTokenCount:12,thoughtsTokenCount:8,totalTokenCount:30};
        else d.body.usage.completion_tokens_details={reasoning_tokens:8};
        const fonte=structuredClone(provider==='google'?d.body.usageMetadata:d.body.usage),p=prepara(d);
        let ricevuto;
        d.config.trasporto=async()=>p.http();
        d.config.simulazione=simulazione({costoRisposta:r=>{ricevuto=r.usageMetadata;return (ricevuto.candidatesTokenCount+ricevuto.thoughtsTokenCount)/100;}});
        const out=await eseguiOffline(d.config),r=out.esitoRouter.risposta;
        assert.deepEqual(ricevuto,{promptTokenCount:10,candidatesTokenCount:12,thoughtsTokenCount:8,totalTokenCount:30});
        assert.deepEqual(out.esitoRouter.contabilita.usageTotale,ricevuto);
        assert.equal(out.cassaSimulata.speso,0.2);
        assert.deepEqual((r._googleHTTP??r._giudiceJSON).usageOriginale,fonte);
        assert.equal(out.archivio[0].raw,p.raw);
        assert.ok(out.validazioneApplicabile);
    });
    test('P3 trasporto riceve soltanto richiesta e signal: '+provider,{timeout:2000},async t=>{
        const chiavi=['GOOGLE_API_KEY','GEMINI_API_KEY','INFOMANIAK_API_KEY'];
        const prima=chiavi.map(k=>process.env[k]);
        t.after(()=>chiavi.forEach((k,i)=>{if(prima[i]===undefined)delete process.env[k];else process.env[k]=prima[i];}));
        chiavi.forEach(k=>process.env[k]='segreto-sintetico-0142-'+k);
        const d=esempio(provider),p=prepara(d);let args;
        d.config.trasporto=async(...a)=>{args=a;return p.http();};
        const out=await eseguiOffline(d.config);
        assert.equal(args.length,2);assert.deepEqual(Reflect.ownKeys(args[1]),['signal']);
        for(const k of chiavi)assert.equal(JSON.stringify(args).includes('segreto-sintetico-0142-'+k),false);
        assert.ok(args[1].signal instanceof AbortSignal);assert.equal(args[1].signal.aborted,false);
        assert.ok(out.validazioneApplicabile);
    });
    for(const convenzione of ['', 'listino-reale', 'X SIMULAZIONE: esempio'])
        test('P4 rifiuta listino senza prefisso iniziale: '+provider+' '+convenzione,{timeout:2000},async()=>{
            const d=esempio(provider);let n=0;
            d.config.simulazione.listino={...d.config.simulazione.listino,convenzione};d.config.trasporto=()=>n++;
            await assert.rejects(eseguiOffline(d.config),TypeError);assert.equal(n,0);
        });
    test('P1 scadenza dopo accettazione conserva risposta ma chiude applicazione: '+provider,{timeout:2000},async()=>{
        const d=esempio(provider),p=prepara(d);let contiFatti=false,verificheDopoConti=0;
        d.config.trasporto=async()=>p.http();
        d.config.simulazione=simulazione({costoRisposta:()=>{contiFatti=true;return 0.25;}});
        // Prima verifica dopo contabilizzazione: risposta accettata. La successiva scade.
        d.config.valido=()=>!contiFatti || ++verificheDopoConti===1;
        const out=await eseguiOffline(d.config);
        assert.ok(verificheDopoConti>=2);assert.ok(out.esitoRouter.risposta);
        assert.equal(out.esitoRouter.traccia.tentativi[0].applicabile,true);
        assert.equal(out.esitoRouter.completamento.stato,'annullato');
        assert.equal(out.esitoRouter.completamento.motivo,'contesto-scaduto');
        assert.equal(out.validazioneApplicabile,null);assert.equal(out.cassaSimulata.speso,0.25);
        assert.equal(out.archivio[0].raw,p.raw);
    });
}
for(const valore of [null, undefined])for(const done of [true,false])
test('R2 fine SSE mancante non diventa stop: '+valore+' DONE='+done,{timeout:2000},async()=>{
    const d=esempio('infomaniak');d.body.choices[0].finish_reason=valore;
    const p=prepara(d),raw=done?p.raw:p.raw.replace('data: [DONE]\r\n\r\n','');
    d.config.trasporto=async()=>({status:200,body:corpoFinto([Buffer.from(raw)])});
    const out=await eseguiOffline(d.config),r=out.esitoRouter.risposta;
    assert.equal(out.esitoRouter.traccia.tentativi[0].finishReason,null);
    assert.equal(r.candidates[0].finishReason,null);
    assert.equal(r._giudiceJSON.metadati.finishReason,null);assert.equal(r._giudiceJSON.metadati.truncated,null);
    assert.ok(r._streamInfomaniak.errori.includes('sse-fine-assente'));
    assert.equal(r._streamInfomaniak.done,done);assert.equal(out.validazioneApplicabile,null);
    assert.equal(out.cassaSimulata.accantonato,1);assert.equal(out.archivio[0].raw,raw);
});
test('P5 length conserva la diagnosi di troncamento',{timeout:2000},async()=>{
    const d=esempio('infomaniak');d.body.choices[0].finish_reason='length';
    const p=prepara(d);d.config.trasporto=async()=>p.http();
    const out=await eseguiOffline(d.config),r=out.esitoRouter.risposta;
    assert.equal(r._giudiceJSON.metadati.truncated,true);
    assert.ok(r._giudiceJSON.errori.includes('risposta-troncata'));
    assert.equal(out.validazioneApplicabile,null);
});

for(const provider of ['google','infomaniak'])for(const [google,svizzero,categoria] of [
    ['STOP','stop','regolare'],['MAX_TOKENS','length','limite'],['SAFETY','content_filter','filtro'],
    ['MALFORMED_FUNCTION_CALL','tool_calls','strumento'],['NON_NOTO','non_noto','ignota'],['constructor','constructor','ignota'],['__proto__','__proto__','ignota'],[null,null,'ignota']
])test('R4 categoria diagnostica '+provider+' '+categoria+' '+google,{timeout:2000},async()=>{
    const d=esempio(provider),fine=provider==='google'?google:svizzero;
    if(provider==='google')d.body.candidates[0].finishReason=fine;else d.body.choices[0].finish_reason=fine;
    const p=prepara(d);d.config.trasporto=async()=>p.http();const out=await eseguiOffline(d.config),r=out.esitoRouter.risposta;
    assert.deepEqual((r._googleHTTP??r._giudiceJSON).diagnosticaFine,{categoria,motivoRicevuto:fine});
    if(categoria!=='regolare')assert.equal(out.validazioneApplicabile,null);
});

for(const refusal of ['', 'Rifiuto sintetico'])for(const integro of [true,false])
test('R3 rifiuto distinto da interruzione: '+JSON.stringify(refusal)+' integro='+integro,{timeout:2000},async()=>{
    const d=esempio('infomaniak');d.body.choices[0].message.refusal=refusal;
    const p=prepara(d);let prezzi=0;
    d.config.simulazione=simulazione({costoRisposta:()=>{prezzi++;return 0.25;}});
    d.config.trasporto=async()=>integro?p.http():{status:200,body:(async function*(){yield Buffer.from(p.raw);throw Error('interruzione sintetica');})()};
    const out=await eseguiOffline(d.config),r=out.esitoRouter.risposta;
    assert.equal(out.validazioneApplicabile,null);assert.equal(r._giudiceJSON.metadati.refusal.stato,'rifiuto-osservato');
    assert.ok(r._streamInfomaniak.errori.includes('sse-rifiuto')); // diagnosi ricevuta conservata
    assert.deepEqual(r._giudiceJSON.diagnosticaFine,{categoria:'rifiuto',motivoRicevuto:'stop'});
    assert.equal(out.esitoRouter.completamento.motivo,integro?'metadati-non-ammessi':'stream-non-integro');
    assert.equal(prezzi,integro?1:0);assert.equal(out.cassaSimulata.accantonato,integro?0:1);
    assert.equal(out.cassaSimulata.speso,integro?0.25:0);assert.equal(out.archivio[0].raw,p.raw);
});
}

for(const refusal of ['Rifiuto sintetico',null])test('R3 assenza di testo con refusal '+refusal,{timeout:2000},async()=>{
    const f=creaFixture()[0],contesto={modello:MODELLI[0],...f.contesto},identita={provider:'infomaniak',model:MODELLI[0],fase:'giudice'};
    const eventi=[{model:MODELLI[0],choices:[{index:0,delta:{role:'assistant',refusal,content:null},finish_reason:'stop'}]},
        {model:MODELLI[0],choices:[],usage:{prompt_tokens:10,completion_tokens:20,total_tokens:30}}];
    const raw=eventi.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')+'data: [DONE]\n\n';
    const out=await eseguiOffline({acceso:true,contesto,identita,richiesta:{...identita,payload:payloadPer(contesto),opzioniPonte:{},dati:null},
        simulazione:simulazione(),trasporto:async()=>({status:200,body:corpoFinto([Buffer.from(raw)])})});
    assert.equal(out.validazioneApplicabile,null);
    assert.equal(out.esitoRouter.completamento.motivo,refusal?'metadati-non-ammessi':'stream-non-integro');
    assert.equal(out.cassaSimulata.accantonato,refusal?0:1);
});
