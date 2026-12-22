'use strict';
{
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { eseguiOffline } = require('../tools/prova-per-costruzione/adapters/collegamento-offline.mjs');
const { nuovaCassa } = require('../tools/prova-per-costruzione/cassa.mjs');
const eseguiGiudiceStreamOffline = ({contesto, payload, ...extra}) => eseguiOffline({
    acceso: true, contesto, richiesta: { provider: 'infomaniak', model: contesto.modello, fase: 'giudice', payload, opzioniPonte: {}, dati: null },
    identita: {provider: 'infomaniak', model: contesto.modello, fase: 'giudice'},
    simulazione: { confermata: true, cassa: nuovaCassa({tetto:1}), massimoCosto: () => 1, costoRisposta: () => 0, maxCosto: 1,
        listino: {valuta:'CHF',versione:'test@1',data:'2026-11-09',convenzione:'SIMULAZIONE: massimo 1, costo 0 fittizi'} }, ...extra });
const { creaAdapterInfomaniakStream, LIMITI_STREAM, TEMPI_STREAM } = require("../tools/prova-per-costruzione/adapters/infomaniak-stream.mjs");
const { creaFixture } = require("./fixtures/router-adapter-0142/casi.mjs");
const { MODELLI, creaContratto } = require("../tools/prova-per-costruzione/adapters/contratto-giudice.mjs");
const { payloadPer, involucroSintetico, creaStreamSintetico, corpoFinto } = require("./fixtures/router-adapter-0142/stream.mjs");

globalThis.fetch = () => { throw new Error('Rete vietata'); };
const bytes = s => new TextEncoder().encode(s);
function dati(indice = 0) {
    const f = creaFixture()[indice], contesto = { modello: MODELLI[0], ...f.contesto };
    const payload = payloadPer(contesto), body = involucroSintetico(contesto.modello, f.testo);
    return { contesto, payload, body };
}
function richiesta(d) { return { provider: 'infomaniak', model: d.contesto.modello, fase: 'giudice',
    payload: d.payload, opzioniPonte: {}, dati: null }; }
async function esegui(d = dati(), extra = {}, cambia = s => s) {
    const s = creaStreamSintetico(d.body), raw = cambia(s.raw);
    let invii = 0;
    const out = await eseguiGiudiceStreamOffline({ contesto: d.contesto, payload: d.payload,
        trasporto: async () => { invii++; return { status: 200, body: corpoFinto([bytes(raw)]) }; }, ...extra });
    return { out, invii, raw };
}
test('schema nativo e cassa simulata; contenuto completo non certifica qualità', {timeout:2000}, async () => {
    const d = dati(), { out, invii, raw } = await esegui(d);
    assert.equal(invii, 1);
    assert.equal(out.esitoRouter.completamento.stato, 'completo');
    assert.equal(out.validazioneApplicabile.qualita, 'non-verificata');
    assert.deepEqual(out.archivio[0].requestNative.response_format, creaContratto(d.contesto).responseFormat);
    assert.equal(out.archivio[0].requestNative.stream, true);
    assert.deepEqual(out.archivio[0].requestNative.stream_options, { include_usage: true });
    assert.equal(out.archivio[0].raw, raw);
    assert.equal(out.cassaSimulata.chiamate, 1);
    assert.equal(out.cassaSimulata.speso, 0);
    assert.match(out.esitoRouter.contabilita.listino.convenzione, /SIMULAZIONE/);
});
test('NO preservato; copertura completa non vuol dire materiale corretto', {timeout:2000}, async () => {
    const { out } = await esegui(dati(2));
    assert.equal(out.esitoRouter.completamento.stato, 'completo');
    assert.equal(out.validazioneApplicabile.problemiDichiarati[0].claimId, 'c1');
});
test('INCERTO: finish STOP e DONE non promuovono 3/4 a completo', {timeout:2000}, async () => {
    const { out } = await esegui(dati(3));
    assert.equal(out.esitoRouter.risposta.candidates[0].finishReason, 'STOP');
    assert.equal(out.esitoRouter.completamento.stato, 'parziale');
    assert.deepEqual(out.esitoRouter.completamento.copertura, { richiesti: 4, ottenuti: 3 });
});
test('usage terminale non sovrascrive length con STOP', {timeout:2000}, async () => {
    const d = dati(); d.body.choices[0].finish_reason = 'length';
    const { out } = await esegui(d);
    assert.equal(out.esitoRouter.risposta.candidates[0].finishReason, 'MAX_TOKENS');
    assert.equal(out.esitoRouter.traccia.tentativi[0].troncata, true);
    assert.equal(out.validazioneApplicabile, null);
    assert.equal(out.esitoRouter.contabilita.usageTotale.totalTokenCount, 30);
});
for (const [nome, mutate] of [
    ['mancante', b => delete b.usage],
    ['incoerente', b => b.usage.total_tokens = 90]
]) test('usage ' + nome + ': riserva incerta separata dalla completezza', {timeout:2000}, async () => {
    const d = dati(); mutate(d.body);
    const { out } = await esegui(d);
    assert.equal(out.esitoRouter.completamento.stato, 'completo');
    assert.ok(out.validazioneApplicabile);
    assert.equal(out.cassaSimulata.accantonato, 1);
    assert.equal(out.esitoRouter.contabilita.stato, 'incompleta');
    assert.equal(Object.hasOwn(out.esitoRouter.risposta, 'usageMetadata'), false);
});
test('zero token espliciti restano zero', {timeout:2000}, async () => {
    const d = dati(); d.body.usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
    const { out } = await esegui(d);
    assert.equal(out.esitoRouter.contabilita.stato, 'completa');
    assert.equal(out.esitoRouter.contabilita.usageTotale.totalTokenCount, 0);
});
for (const [nome, cambia] of [
    ['DONE mancante', raw => raw.replace('data: [DONE]\r\n\r\n', '')],
    ['evento finale non delimitato', raw => raw.slice(0, -2)],
    ['JSON evento malformato', raw => 'data: {errore}\n\n' + raw],
    ['dati dopo DONE', raw => raw + 'data: {"choices":[]}\n\n']
]) test('integrità SSE: ' + nome, {timeout:2000}, async () => {
    const { out, raw, invii } = await esegui(dati(), {}, cambia);
    assert.equal(invii, 1);
    assert.equal(out.validazioneApplicabile, null);
    assert.equal(out.esitoRouter.completamento.stato, 'non_disponibile');
    assert.equal(out.archivio[0].raw, raw);
    assert.equal(out.archivio[0].stream.rawCompleto, true); // EOF fisico, non validità logica
});
test('errore iterator dopo DONE conserva byte e token osservati, non è completo', {timeout:2000}, async () => {
    const d = dati(), raw = creaStreamSintetico(d.body).raw;
    const { out } = await esegui(d, { trasporto: async () => ({ status: 200, body: (async function* () {
        yield bytes(raw); throw new Error('Authorization: non-pubblicare');
    })() }) });
    assert.equal(out.validazioneApplicabile, null);
    assert.equal(out.archivio[0].stream.chiusura, 'errore');
    assert.equal(out.archivio[0].stream.done, true);
    assert.equal(out.archivio[0].stream.rawCompleto, false);
    assert.equal(out.archivio[0].raw, raw);
    assert.equal(out.esitoRouter.contabilita.usageTotale.totalTokenCount, 30);
    assert.ok(!JSON.stringify(out).includes('non-pubblicare'));
});
test('429 nessun retry, corpo errore conservato anche se non SSE', {timeout:2000}, async () => {
    let invii = 0; const raw = '{"error":"rate-limit-sintetico"}';
    const { out } = await esegui(dati(), { trasporto: async () => {
        invii++; return { status: 429, body: corpoFinto([bytes(raw)]) };
    } });
    assert.equal(invii, 1);
    assert.equal(out.archivio[0].raw, raw);
    assert.equal(out.cassaSimulata.accantonato, 1);
    assert.equal(out.validazioneApplicabile, null);
});
test('annullato prima dell’invio: zero trasporti', {timeout:2000}, async () => {
    const c = new AbortController(); c.abort();
    const { out, invii } = await esegui(dati(), { signal: c.signal });
    assert.equal(invii, 0);
    assert.equal(out.esitoRouter.completamento.stato, 'annullato');
    assert.equal(out.cassaSimulata.chiamate, 0);
    assert.deepEqual(out.archivio, []);
});
test('contesto scaduto alla fine del flusso: raw intero in archivio ma non applicabile', {timeout:2000}, async () => {
    const d = dati(), raw = creaStreamSintetico(d.body).raw; let attivo = true;
    const { out } = await esegui(d, { valido: () => attivo, trasporto: async () => ({ status: 200,
        body: (async function* () { yield bytes(raw); attivo = false; })() }) });
    assert.equal(out.esitoRouter.completamento.stato, 'annullato');
    assert.equal(out.validazioneApplicabile, null);
    assert.equal(out.archivio[0].raw, raw);
    assert.equal(out.archivio[0].risposta._giudiceJSON.validazione.conforme, true);
    assert.equal(out.esitoRouter.contabilita.usageTotale.totalTokenCount, 30);
});
test('contesto e schema sono snapshot ricostruibili', {timeout:2000}, async () => {
    const d = dati(), prima = structuredClone(d.contesto), raw = creaStreamSintetico(d.body).raw;
    const { out } = await esegui(d, { trasporto: async () => {
        d.contesto.frasi[0].text = 'Mutazione'; d.contesto.items.pop();
        return { status: 200, body: corpoFinto([bytes(raw)]) };
    } });
    const hash = o => createHash('sha256').update(JSON.stringify(o)).digest('hex');
    assert.deepEqual(out.provenienza.contesto, prima);
    assert.equal(out.provenienza.contestoSha256, hash(prima));
    assert.equal(out.provenienza.schemaSha256, hash(creaContratto(prima).schema));
    assert.equal(out.esitoRouter.completamento.stato, 'completo');
    assert.throws(() => out.archivio[0].stream.pezziRaw.push('x'), TypeError);
});
for (const [nome, modifica] of [
    ['schema diverso', d => d.payload.generationConfig.responseSchema = { type: 'object' }],
    ['tools', d => d.payload.tools = []],
    ['stream nascosto in config', d => d.payload.generationConfig.stream = true],
    ['parte multimodale', d => d.payload.contents[0].parts = [{ inlineData: { data: 'finto' } }]]
]) test('preflight senza invio: ' + nome, {timeout:2000}, async () => {
    const d = dati(); modifica(d); const { out, invii } = await esegui(d);
    assert.equal(invii, 0);
    assert.equal(out.validazioneApplicabile, null);
    assert.deepEqual(out.archivio, []);
    assert.equal(out.cassaSimulata.chiamate, 0);
});
test('byte limit: prefisso esplicito, byte osservati e chiusura iterator', {timeout:2000}, async () => {
    const d = dati(); let ritorni = 0;
    const chunk = new Uint8Array(LIMITI_STREAM.bytes + 1).fill(32);
    const body = { [Symbol.asyncIterator]() { return this; },
        next: async () => ({ done: false, value: chunk }), return: async () => { ritorni++; return { done: true }; } };
    const { out } = await esegui(d, { trasporto: async () => ({ status: 200, body }) });
    const s = out.archivio[0].stream;
    assert.equal(s.bytesConservati, LIMITI_STREAM.bytes);
    assert.equal(s.bytesOsservati, LIMITI_STREAM.bytes + 1);
    assert.equal(s.rawCompleto, false);
    assert.equal(s.chiusura, 'limite');
    assert.equal(Buffer.from(s.rawBase64, 'base64').byteLength, LIMITI_STREAM.bytes);
    assert.equal(ritorni, 1);
    assert.equal(out.validazioneApplicabile, null);
});
test('UTF8 invalido conserva esattamente i byte, nessuna sostituzione silenziosa', {timeout:2000}, async () => {
    const { out } = await esegui(dati(), { trasporto: async () => ({ status: 200,
        body: corpoFinto([new Uint8Array([0xc3, 0x28])]) }) });
    assert.equal(out.archivio[0].raw, null);
    assert.deepEqual([...Buffer.from(out.archivio[0].stream.rawBase64, 'base64')], [0xc3, 0x28]);
    assert.equal(out.validazioneApplicabile, null);
});
test('buffer riusato dal trasporto non riscrive i byte già archiviati', {timeout:2000}, async () => {
    const d = dati(), s = creaStreamSintetico(d.body), mutable = bytes(s.raw);
    const { out } = await esegui(d, { trasporto: async () => ({ status: 200, body: (async function* () {
        yield mutable; mutable.fill(0);
    })() }) });
    assert.equal(out.archivio[0].raw, s.raw);
    assert.equal(out.esitoRouter.completamento.stato, 'completo');
});
function fintoTimer() {
    const attivi = new Map(), tempi = []; let id = 0;
    return { tempi, attivi, imposta(fn, ms) { attivi.set(++id, fn); tempi.push(ms); return id; },
        annulla(h) { attivi.delete(h); }, scatta() { assert.equal(attivi.size, 1); [...attivi.values()][0](); } };
}
async function microgiri() { for (let i = 0; i < 12; i++) await Promise.resolve(); }
test('timeout attesa HTTP non cooperativa: un invio e nessun timer residuo', {timeout:2000}, async () => {
    const d = dati(), timer = fintoTimer(); let invii = 0, signal;
    const a = creaAdapterInfomaniakStream({ contesto: d.contesto, timer, trasporto: (_r, opts) => {
        invii++; signal = opts.signal; return new Promise(() => {});
    } });
    const p = a.spedisci(richiesta(d)); timer.scatta(); const r = await p;
    assert.equal(invii, 1);
    assert.equal(r._streamInfomaniak.chiusura, 'timeout');
    assert.equal(a.validaCompletamento(r).stato, 'non_disponibile');
    assert.equal(signal.aborted, true);
    assert.equal(timer.attivi.size, 0);
    assert.deepEqual(timer.tempi, [TEMPI_STREAM.primoDato]);
});
test('timeout fra chunk conserva prefisso e chiude senza attendere return', {timeout:2000}, async () => {
    const d = dati(), timer = fintoTimer(); let n = 0, ritorni = 0;
    const prefix = 'data: {"model":';
    const body = { [Symbol.asyncIterator]() { return this; }, next() {
        return ++n === 1 ? Promise.resolve({ done: false, value: bytes(prefix) }) : new Promise(() => {});
    }, return() { ritorni++; return new Promise(() => {}); } };
    const a = creaAdapterInfomaniakStream({ contesto: d.contesto, timer, trasporto: async () => ({ status: 200, body }) });
    const p = a.spedisci(richiesta(d)); await microgiri(); timer.scatta(); const r = await p;
    assert.equal(r._streamInfomaniak.chiusura, 'timeout');
    assert.equal(r._giudiceJSON.raw, prefix);
    assert.equal(ritorni, 1);
    assert.equal(timer.tempi.at(-1), TEMPI_STREAM.fraDati);
    assert.equal(timer.attivi.size, 0);
});

test('un flusso di chunk vuoti è limitato anche se non accumula byte', {timeout:2000}, async () => {
    const d = dati(); let n = 0, ritorni = 0;
    const body = { [Symbol.asyncIterator]() { return this; },
        next: async () => { n++; return { done: false, value: new Uint8Array() }; },
        return: async () => { ritorni++; return { done: true }; } };
    const { out } = await esegui(d, { trasporto: async () => ({ status: 200, body }) });
    const s = out.archivio[0].stream;
    assert.equal(n, LIMITI_STREAM.pezzi + 1);
    assert.equal(s.pezziRaw.length, LIMITI_STREAM.pezzi);
    assert.equal(s.pezziOsservati, n);
    assert.equal(s.bytesOsservati, 0);
    assert.equal(s.rawCompleto, false);
    assert.equal(s.chiusura, 'limite');
    assert.equal(ritorni, 1);
    assert.equal(out.validazioneApplicabile, null);
});
test('errore apertura non può dichiararsi non inviato e liberare la riserva', {timeout:2000}, async () => {
    let n = 0;
    const { out } = await esegui(dati(), { trasporto: async () => {
        n++; const e = new Error('Authorization: segreto-finto'); e.inviata = false; throw e;
    } });
    assert.equal(n, 1);
    assert.equal(out.cassaSimulata.accantonato, 1);
    assert.equal(out.validazioneApplicabile, null);
    assert.equal(out.archivio[0].erroreTrasporto, 'stream-apertura-errore');
    assert.ok(!JSON.stringify(out).includes('segreto-finto'));
});

}

{
const test=require('node:test'),assert=require('node:assert/strict');
const {eseguiOffline}=require('../tools/prova-per-costruzione/adapters/collegamento-offline.mjs');
const {nuovaCassa}=require('../tools/prova-per-costruzione/cassa.mjs');
const {casoGoogle,simulazione,timerFinto,microgiri}=require('./fixtures/router-adapter-0142/casi.mjs');
const input=()=>{const d=casoGoogle();return {acceso:true,richiesta:d.richiesta,identita:d.identita,validaContenuto:d.validaContenuto,
    trasporto:async()=>({status:200,body:JSON.stringify(d.originale)}),simulazione:simulazione()};};
test('spento non apre Adapter né ripiego storico',{timeout:2000},async()=>{const i=input();i.acceso=false;i.trasporto=()=>{throw Error('vietato');};
    const o=await eseguiOffline(i);assert.equal(o.stato,'spento');assert.deepEqual(o.archivio,[]);assert.equal(o.esitoRouter,null);});
for(const nome of ['ignota@1','diretta@2','diretta'])test('selezione chiusa '+nome,{timeout:2000},async()=>{
    const i=input();i.richiesta.payload.generationConfig._strategia=nome;let n=0;i.trasporto=()=>{n++;};
    await assert.rejects(eseguiOffline(i));assert.equal(n,0);
});
for(const key of ['provider','model','fase'])test('identità congelata: rifiuta '+key,{timeout:2000},async()=>{
    const i=input();i.identita[key]='diverso';let n=0;i.trasporto=()=>n++;
    await assert.rejects(eseguiOffline(i),/Identità/);assert.equal(n,0);
});
for(const [nome,change]of [['opzioni',i=>i.richiesta.opzioniPonte={pensiero:false}],
 ['payload',i=>i.richiesta.payload.tools=[]],['schema',i=>i.richiesta.payload.generationConfig.responseSchema=[]]])
 test('preflight via core '+nome+': tentativo logico non è invio',{timeout:2000},async()=>{
    const i=input();change(i);const prima=structuredClone(i.richiesta);let n=0;i.trasporto=()=>n++;
    const o=await eseguiOffline(i);assert.equal(n,0);assert.equal(o.cassaSimulata.chiamate,0);
    assert.ok(o.esitoRouter.traccia.tentativi.every(t=>!t.inviata));assert.deepEqual(o.archivio,[]);assert.deepEqual(i.richiesta,prima);
 });
test('ultima riserva contesa: un solo trasporto parte e il costo ignoto resta accantonato',{timeout:2000},async()=>{
    const cassa=nuovaCassa({tetto:1}),a=input(),b=input();let n=0,risolvi;
    a.simulazione=simulazione({cassa,costoRisposta:()=>null});b.simulazione=simulazione({cassa});
    a.trasporto=()=>{n++;return new Promise(r=>risolvi=r);};b.trasporto=()=>{n++;throw Error('non deve partire');};
    const primo=eseguiOffline(a),secondo=await eseguiOffline(b);assert.equal(n,1);
    assert.equal(secondo.esitoRouter.completamento.motivo,'cassa-non-disponibile');
    risolvi({status:200,body:JSON.stringify(casoGoogle().originale)});const out=await primo;
    assert.equal(out.cassaSimulata.accantonato,1);assert.equal(out.cassaSimulata.resto,0);assert.equal(out.cassaSimulata.chiamate,1);
});
for(const massimo of [null,NaN,Infinity,-1])test('massimo non dimostrabile '+massimo+' non invia',{timeout:2000},async()=>{
    const i=input();i.simulazione=simulazione({massimoCosto:()=>massimo});let n=0;i.trasporto=()=>n++;
    const o=await eseguiOffline(i);assert.equal(n,0);assert.equal(o.cassaSimulata.chiamate,0);assert.equal(o.esitoRouter.completamento.motivo,'massimo-costo-non-valido');
});
test('calcolatore che fallisce: uso conservato e riserva intera',{timeout:2000},async()=>{
    const i=input();i.simulazione=simulazione({costoRisposta:()=>{throw Error('segreto-finto');}});const o=await eseguiOffline(i);
    assert.deepEqual(o.esitoRouter.contabilita.usageTotale,{promptTokenCount:10,candidatesTokenCount:20,totalTokenCount:30});
    assert.equal(o.cassaSimulata.accantonato,1);assert.equal(o.validazioneApplicabile,null);assert.ok(!JSON.stringify(o).includes('segreto-finto'));
});
for(const fase of ['prima','durante'])test('Google abort '+fase+': stesso segnale al core e Adapter, nessuna applicazione',{timeout:2000},async()=>{
    const i=input(),c=new AbortController();i.signal=c.signal;i.timer=timerFinto();let n=0,signal;
    i.trasporto=(_r,o)=>{n++;signal=o.signal;return new Promise(()=>{});};
    if(fase==='prima')c.abort();const p=eseguiOffline(i);if(fase==='durante')c.abort();const o=await p;
    assert.equal(n,fase==='prima'?0:1);assert.equal(o.esitoRouter.completamento.stato,'annullato');assert.equal(o.validazioneApplicabile,null);
    assert.equal(o.cassaSimulata.accantonato,n);if(signal)assert.equal(signal.aborted,true);
});
test('risposta dopo scadenza conserva uso e costo; archivio non autorizza applicazione',{timeout:2000},async()=>{
    const i=input();let attivo=true;i.valido=()=>attivo;
    i.trasporto=async()=>{attivo=false;return {status:200,body:JSON.stringify(casoGoogle().originale)};};
    const o=await eseguiOffline(i);assert.equal(o.esitoRouter.completamento.stato,'annullato');assert.equal(o.validazioneApplicabile,null);
    assert.equal(o.archivio[0].risposta._googleHTTP.validazione.stato,'parziale');assert.equal(o.cassaSimulata.speso,0.25);
    assert.equal(o.esitoRouter.contabilita.usageTotale.totalTokenCount,30);
});
test('Google timeout non cooperativo: riserva incerta e pulizia tardiva, nessun secondo invio',{timeout:2000},async()=>{
    const i=input(),timer=timerFinto();let risolvi,n=0,chiuse=0;i.timer=timer;i.trasporto=()=>{n++;return new Promise(r=>risolvi=r);};
    const p=eseguiOffline(i);timer.scatta();const o=await p;assert.equal(n,1);assert.equal(o.cassaSimulata.accantonato,1);
    const prima=JSON.stringify(o);risolvi({status:200,body:JSON.stringify(casoGoogle().originale),chiudi(){chiuse++;}});await microgiri();
    assert.equal(chiuse,1);assert.equal(timer.attivi.size,0);assert.equal(JSON.stringify(o),prima);
});
for(const status of [429,500])test('HTTP '+status+' con uso spurio non libera riserva',{timeout:2000},async()=>{
    const i=input();let n=0;i.trasporto=async()=>{n++;return {status,body:JSON.stringify(casoGoogle().originale)};};
    const o=await eseguiOffline(i);assert.equal(n,1);assert.equal(o.cassaSimulata.accantonato,1);assert.equal(o.validazioneApplicabile,null);
});
test('errore dentro trasporto non può dichiararsi non inviato',{timeout:2000},async()=>{
    const i=input();let n=0;i.trasporto=()=>{n++;throw Object.assign(Error('dettaglio privato'),{inviata:false});};
    const o=await eseguiOffline(i);assert.equal(n,1);assert.equal(o.esitoRouter.traccia.tentativi[0].inviata,true);
    assert.equal(o.cassaSimulata.accantonato,1);assert.equal(o.archivio.length,1);assert.ok(!JSON.stringify(o).includes('dettaglio privato'));
});
}

{
const test=require('node:test'),assert=require('node:assert/strict');
const {eseguiOffline}=require('../tools/prova-per-costruzione/adapters/collegamento-offline.mjs');
const {creaFixture,MODELLI,simulazione,timerFinto,microgiri}=require('./fixtures/router-adapter-0142/casi.mjs');
const {payloadPer,involucroSintetico,creaStreamSintetico,corpoFinto}=require('./fixtures/router-adapter-0142/stream.mjs');
function input(){const f=creaFixture()[0],contesto={modello:MODELLI[0],...f.contesto},identita={provider:'infomaniak',model:MODELLI[0],fase:'giudice'};
 const raw=creaStreamSintetico(involucroSintetico(MODELLI[0],f.testo)).bytes;
 return {raw,config:{acceso:true,contesto,identita,richiesta:{...identita,payload:payloadPer(contesto),opzioniPonte:{},dati:null},
  simulazione:simulazione(),trasporto:async()=>({status:200,body:corpoFinto([raw])})}};
}
test('stream con uso finale ma errore dopo DONE: calcolatore non consultato, riserva mantenuta',{timeout:2000},async()=>{
 const {raw,config}=input();let prezzi=0;config.simulazione=simulazione({costoRisposta:()=>{prezzi++;return 0.25;}});
 config.trasporto=async()=>({status:200,body:(async function*(){yield raw;throw Error('interrotto');})()});
 const o=await eseguiOffline(config);assert.equal(prezzi,0);assert.equal(o.cassaSimulata.accantonato,1);
 assert.equal(o.esitoRouter.contabilita.usageTotale.totalTokenCount,30);assert.equal(o.validazioneApplicabile,null);
});
for(const fase of ['apertura','lettura'])test('stream abort durante '+fase+': chiusura finita e un invio',{timeout:2000},async()=>{
 const {config}=input(),c=new AbortController();config.signal=c.signal;config.timer=timerFinto();let risolvi,chiuse=0,signal,n=0;
 const body={ [Symbol.asyncIterator](){return this;},next:()=>new Promise(()=>{}),return(){chiuse++;return new Promise(()=>{});} };
 config.trasporto=(_r,opts)=>{n++;signal=opts.signal;return fase==='apertura'?new Promise(r=>risolvi=r):Promise.resolve({status:200,body});};
 const p=eseguiOffline(config);await microgiri();c.abort();const o=await p;
 assert.equal(n,1);assert.equal(signal.aborted,true);assert.equal(o.esitoRouter.completamento.stato,'annullato');
 assert.equal(o.cassaSimulata.accantonato,1);assert.equal(o.validazioneApplicabile,null);
 if(risolvi){risolvi({status:200,body});await microgiri();}assert.equal(chiuse,1);
});
test('istanze concorrenti mantengono contesti, richieste e archivi distinti',{timeout:2000},async()=>{
 const a=input(),b=input();b.config.richiesta.payload.contents[0].parts[0].text='seconda richiesta distinta';
 const [x,y]=await Promise.all([eseguiOffline(a.config),eseguiOffline(b.config)]);
 assert.notDeepEqual(x.archivio[0].requestNative,y.archivio[0].requestNative);
 assert.notEqual(x.provenienza.richiestaSha256,y.provenienza.richiestaSha256);
 assert.equal(x.archivio[0].tentativo,1);assert.equal(y.archivio[0].tentativo,1);assert.equal(x.cassaSimulata.chiamate,1);
});
test('ricevute docente non ammesse: rifiuto senza mutarle o spedirle',{timeout:2000},async()=>{
 const {config}=input();config.contesto.teacherDecisions=[{id:'ricevuta-finta',voto:'Sì'}];const prima=JSON.stringify(config.contesto.teacherDecisions);
 let n=0;config.trasporto=()=>n++;await assert.rejects(eseguiOffline(config));
 assert.equal(n,0);assert.equal(JSON.stringify(config.contesto.teacherDecisions),prima);
});
}
