'use strict';
{
// Prove indipendenti: caso e flussi scritti a mano, nessun builder degli altri test.
const test = require("node:test");
const assert = require("node:assert/strict");
const { creaAdapterInfomaniakStream, LIMITI_STREAM } = require("../tools/prova-per-costruzione/adapters/infomaniak-stream.mjs");
const { creaContratto } = require("../tools/prova-per-costruzione/adapters/contratto-giudice.mjs");
const { eseguiConStrategia } = require("../tools/prova-per-costruzione/strategie-core.mjs");
const { diretta } = require("../tools/prova-per-costruzione/strategie/semplici.mjs");
const { nuovaCassa } = require("../tools/prova-per-costruzione/cassa.mjs");

globalThis.fetch = () => { throw new Error('rete-vietata'); };
const PROFILO = 'infomaniak-sse-refusal-non-osservato@1';
const modello = 'google/gemma-4-31B-it';
const absent = Symbol('assente');
const clone = value => structuredClone(value);
const bytes = text => Buffer.from(text, 'utf8');
const event = object => 'data: ' + JSON.stringify(object) + '\n\n';
function caso() {
    const contesto = { modello,
        items: [
            { id: 'i-open', kind: 'open', question: 'Dove è il cubo?', guide: 'Sulla mensola.', criteria: ['Indica il luogo.'] },
            { id: 'i-mc', kind: 'mc', question: 'Colore della sfera?', options: ['Verde', 'Rosso', 'Blu'], correctIndex: 0, explanation: 'La sfera è rossa.' },
            { id: 'i-synthesis', kind: 'synthesis', text: 'Il cubo pesa cento grammi.' },
            { id: 'i-flashcard', kind: 'flashcard', question: 'Cosa è nel cassetto?', answer: 'La sfera verde.' }
        ],
        claims: [
            { id: 'c1', itemId: 'i-open', field: 'guide', text: 'Il cubo è sulla mensola.' },
            { id: 'c2', itemId: 'i-open', field: 'criteria', text: 'Indica il luogo.', index: 0 },
            { id: 'c3', itemId: 'i-mc', field: 'explanation', text: 'La sfera è rossa.' },
            { id: 'c4', itemId: 'i-synthesis', field: 'text', text: 'Il cubo pesa cento grammi.' },
            { id: 'c5', itemId: 'i-flashcard', field: 'answer', text: 'La sfera verde.' }
        ],
        frasi: [{ id: 's1', text: 'Il cubo è sulla mensola.' }, { id: 's2', text: 'La sfera verde, non rossa, è nel cassetto.' }],
        teacherDecisions: [] };
    const valore = { versione: 'giudice-json@1', esame: { 'i-open': true, 'i-mc': true, 'i-synthesis': true, 'i-flashcard': true },
        affermazioni: {
            c1: { esito: 'OK', prove: ['s1'], problema: '' }, c2: { esito: 'ISTR', prove: [], problema: '' },
            c3: { esito: 'NO', prove: ['s2'], problema: 'La fonte dice verde, non rosso.' },
            c4: { esito: 'INCERTO', prove: [], problema: '' }, c5: { esito: 'OK', prove: ['s2'], problema: '' }
        }, alternativeLette: { 'i-mc': [0, 1, 2] }, segnalazioni: { 'i-open': [],
            'i-mc': [{ campo: 'explanation', tipo: 'coherence', prova: { tipo: 'campo', riferimento: 'options' },
                problema: 'Spiegazione rossa ma opzione selezionata verde.' }], 'i-synthesis': [], 'i-flashcard': [] } };
    const payload = { contents: [{ role: 'user', parts: [{ text: 'Caso indipendente inventato, nessun invio.' }] }],
        generationConfig: { temperature: 0.1, maxOutputTokens: 4096, responseMimeType: 'application/json',
            responseSchema: creaContratto(contesto).schema } };
    return { contesto, valore, payload };
}
function richiesta(d) {
    return { provider: 'infomaniak', model: d.contesto.modello, fase: 'giudice', payload: d.payload, opzioniPonte: {}, dati: null };
}
function flusso(d, { refusal = absent, successivi = [], finish = 'stop', uso = true } = {}) {
    const delta = { role: 'assistant', content: JSON.stringify(d.valore) };
    if (refusal !== absent) delta.refusal = refusal;
    const cc = [{ id: 'antagonista', model: d.contesto.modello,
        choices: [{ index: 0, delta, finish_reason: null, logprobs: null, token_ids: null, stop_reason: null }] },
        ...successivi.map(ref => ({ id: 'antagonista', model: d.contesto.modello,
            choices: [{ index: 0, delta: { refusal: ref }, finish_reason: null }] })),
        { id: 'antagonista', model: d.contesto.modello, choices: [{ index: 0, delta: {}, finish_reason: finish }] }];
    if (uso) cc.push({ id: 'antagonista', model: d.contesto.modello, choices: [],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 } });
    return { cc, raw: cc.map(event).join('') + 'data: [DONE]\n\n' };
}
async function esegui({ dati = caso(), raw, status = 200, profilo = PROFILO, body, signal, timer, extra = {} } = {}) {
    raw ??= flusso(dati).raw;
    let invii = 0;
    const options = { contesto: dati.contesto, trasporto: async native => {
        invii++; assert.equal(native.stream, true); assert.equal(native.model, dati.contesto.modello);
        assert.deepEqual(native.response_format.json_schema.schema, creaContratto(dati.contesto).schema);
        return { status, body: body ?? (async function* () { yield bytes(raw); })() };
    }, ...extra };
    if (profilo !== undefined) options.profilo = profilo;
    if (signal) options.signal = signal;
    if (timer) options.timer = timer;
    const adapter = creaAdapterInfomaniakStream(options);
    const risposta = await adapter.spedisci(richiesta(dati));
    return { adapter, risposta, completamento: adapter.validaCompletamento(risposta), invii, raw };
}
const bloccato = r => {
    assert.equal(r.completamento.stato, 'non_disponibile');
    assert.notEqual(r.risposta._giudiceJSON.validazione?.conforme, true);
    assert.equal(r.invii, 1);
};

test('profilo approvato: assenza preservata, copertura 3/4, contenuto non certificato', async () => {
    const r = await esegui();
    assert.equal(r.completamento.stato, 'parziale');
    assert.deepEqual(r.completamento.copertura, { richiesti: 4, ottenuti: 3 });
    assert.equal(r.risposta._giudiceJSON.metadati.refusal.stato, 'non-osservato');
    assert.deepEqual(r.risposta._giudiceJSON.metadati.refusal.osservazioni, []);
    assert.equal(Object.hasOwn(JSON.parse(r.risposta._giudiceJSON.rawRicostruito).choices[0].message, 'refusal'), false);
    assert.equal(r.risposta._giudiceJSON.validazione.qualita, 'non-verificata');
    assert.equal(r.risposta._giudiceJSON.raw, r.raw);
});
test('default rigoroso non viene disattivato dal contenuto valido', async () => {
    const d = caso(), raw = flusso(d).raw;
    const adapter = creaAdapterInfomaniakStream({ contesto: d.contesto,
        trasporto: async () => ({ status: 200, body: (async function* () { yield bytes(raw); })() }) });
    const risposta = await adapter.spedisci(richiesta(d));
    assert.equal(adapter.validaCompletamento(risposta).stato, 'non_disponibile');
    assert.equal(risposta._giudiceJSON.validazione, null);
    assert.equal(risposta._giudiceJSON.diagnosticaContenuto.conforme, true);
});
test('default rigoroso accetta un null realmente presente nella fixture', async () => {
    const d = caso(), r = await esegui({ dati: d, raw: flusso(d, { refusal: null }).raw, profilo: 'refusal-null-osservato@1' });
    assert.equal(r.completamento.stato, 'parziale');
    assert.equal(r.risposta._giudiceJSON.metadati.refusal.stato, 'null-osservato');
});
for (const [nome, refusal, successivi] of [
    ['testo', 'No', []], ['vuoto', '', []], ['sentinella reale', 'stato-assente', []],
    ['false', false, []], ['numero', 0, []], ['oggetto', {}, []], ['array', [], []],
    ['rifiuto poi null', 'No', [null]], ['null poi rifiuto', null, ['No']],
    ['invalido poi null', false, [null]], ['frammenti rifiuto', 'Non ', ['posso', null]]
]) test('rifiuto o valore invalido non cancellabile: ' + nome, async () => {
    const d = caso(); bloccato(await esegui({ dati: d, raw: flusso(d, { refusal, successivi }).raw }));
});
test('refusal non canonico viene osservato e blocca', async () => {
    const d = caso(), cc = flusso(d).cc; cc[0].refusal = 'No';
    const r = await esegui({ dati: d, raw: cc.map(event).join('') + 'data: [DONE]\n\n' });
    bloccato(r); assert.ok(r.risposta._giudiceJSON.metadati.refusal.osservazioni.some(x => x.percorso === '/refusal'));
});
for (const finish of ['length', 'content_filter', 'tool_calls', null]) test('finish non stop non promosso: ' + finish, async () => {
    const d = caso(); bloccato(await esegui({ dati: d, raw: flusso(d, { finish }).raw }));
});
for (const [nome, mutate] of [
    ['model diverso', cc => cc[0].model = 'altro'],
    ['id mutato', cc => cc[1].id = 'secondo'],
    ['tool call', cc => cc[0].choices[0].delta.tool_calls = [{ id: 'x' }]],
    ['errore provider', cc => cc[0].error = { message: 'errore sintetico' }],
    ['indice diverso', cc => cc[0].choices[0].index = 1]
]) test('metadati incompatibili: ' + nome, async () => {
    const d = caso(), cc = flusso(d).cc; mutate(cc);
    bloccato(await esegui({ dati: d, raw: cc.map(event).join('') + 'data: [DONE]\n\n' }));
});
for (const status of [400, 429, 500]) test('HTTP ' + status + ' nessun retry', async () => bloccato(await esegui({ status })));
test('DONE mancante non viene inferito da stop', async () => {
    const d = caso(); bloccato(await esegui({ dati: d, raw: flusso(d).raw.replace('data: [DONE]\n\n', '') }));
});
test('errore di lettura dopo DONE conserva raw ma impedisce applicazione', async () => {
    const d = caso(), raw = flusso(d).raw;
    const r = await esegui({ dati: d, body: (async function* () { yield bytes(raw); throw new Error('errore finto'); })() });
    bloccato(r); assert.equal(r.risposta._giudiceJSON.raw, raw); assert.equal(r.risposta._streamInfomaniak.rawCompleto, false);
});
test('refusal dopo DONE non sparisce dalla provenienza e blocca', async () => {
    const d = caso(), extra = { model: modello, choices: [{ index: 0, delta: { refusal: 'No' }, finish_reason: null }] };
    const r = await esegui({ dati: d, raw: flusso(d).raw + event(extra) });
    bloccato(r); assert.ok(r.risposta._giudiceJSON.metadati.refusal.osservazioni.some(x => x.valore === 'No'));
});
for (const [nome, mutate] of [
    ['NO vuoto', v => v.affermazioni.c3.problema = ''],
    ['NO solo spazi', v => v.affermazioni.c3.problema = '   '],
    ['NO oltre350', v => v.affermazioni.c3.problema = '😀'.repeat(351)],
    ['prove duplicate', v => v.affermazioni.c1.prove = ['s1', 's1']],
    ['alternative duplicate', v => v.alternativeLette['i-mc'] = [0, 0, 2]],
    ['riferimento sconosciuto', v => v.affermazioni.c1.prove = ['fonte-inventata']],
    ['claim mancante', v => delete v.affermazioni.c4]
]) test('controlli completi sul contenuto non solo JSON Schema: ' + nome, async () => {
    const d = caso(); mutate(d.valore); const r = await esegui({ dati: d });
    bloccato(r); assert.equal(r.risposta._giudiceJSON.diagnosticaContenuto.conforme, false);
});
test('usage mancante resta ignoto senza distruggere la validazione del contenuto', async () => {
    const d = caso(), r = await esegui({ dati: d, raw: flusso(d, { uso: false }).raw });
    assert.equal(r.completamento.stato, 'parziale'); assert.equal(Object.hasOwn(r.risposta, 'usageMetadata'), false);
});
test('usage incoerente non viene riparato', async () => {
    const d = caso(), raw = flusso(d).raw.replace('"total_tokens":30', '"total_tokens":31');
    const r = await esegui({ dati: d, raw });
    assert.equal(r.completamento.stato, 'parziale'); assert.equal(Object.hasOwn(r.risposta, 'usageMetadata'), false);
});
test('mutazione della risposta in ogni campo sensibile impedisce completamento', async () => {
    const r = await esegui();
    for (const mutate of [x => x._giudiceJSON.metadati.refusal.stato = 'null-osservato',
        x => x._giudiceJSON.raw += ' ', x => x._giudiceJSON.validazione.copertura.complete.push('i-synthesis'),
        x => x.usageMetadata.totalTokenCount++, x => x._streamInfomaniak.rawBase64 += 'AA==']) {
        const cloneResponse = clone(r.risposta); mutate(cloneResponse);
        assert.equal(r.adapter.validaCompletamento(cloneResponse).stato, 'non_disponibile');
    }
    assert.equal(r.adapter.validaCompletamento(clone(r.risposta)).stato, 'parziale');
});
test('profilo sconosciuto respinto prima del trasporto', () => {
    let invii = 0; assert.throws(() => creaAdapterInfomaniakStream({ contesto: caso().contesto,
        profilo: 'infomaniak-sse-refusal-non-osservato@999', trasporto: async () => { invii++; } }));
    assert.equal(invii, 0);
});
test('provider estraneo nella richiesta respinto prima del trasporto', async () => {
    const d = caso(); let invii = 0;
    const a = creaAdapterInfomaniakStream({ contesto: d.contesto, profilo: PROFILO, trasporto: async () => { invii++; } });
    await assert.rejects(a.spedisci({ ...richiesta(d), provider: 'google' })); assert.equal(invii, 0);
});
test('annullamento prima del trasporto non avvia la fixture', async () => {
    const d = caso(), c = new AbortController(); c.abort(); let invii = 0;
    const a = creaAdapterInfomaniakStream({ contesto: d.contesto, profilo: PROFILO, signal: c.signal,
        trasporto: async () => { invii++; } });
    await assert.rejects(a.spedisci(richiesta(d))); assert.equal(invii, 0); assert.equal(a.archivio().length, 0);
});
test('annullamento dopo EOF impedisce una successiva applicazione della risposta archiviata', async () => {
    const controller = new AbortController(), r = await esegui({ signal: controller.signal });
    assert.equal(r.completamento.stato, 'parziale'); controller.abort();
    assert.equal(r.adapter.validaCompletamento(r.risposta).stato, 'non_disponibile');
    assert.equal(r.adapter.archivio()[0].risposta._giudiceJSON.raw, r.raw);
});
test('risposta di un’altra istanza con stesso tentativo non sostituisce quella privata', async () => {
    const d = caso(), prima = await esegui({ dati: d });
    d.valore.affermazioni.c3.problema = 'Altro testo, sempre valido per il solo contratto.';
    const seconda = await esegui({ dati: d });
    assert.equal(prima.adapter.validaCompletamento(seconda.risposta).stato, 'non_disponibile');
    assert.equal(prima.adapter.validaCompletamento(prima.risposta).stato, 'parziale');
});
test('abort di un body non cooperativo termina senza promuovere il prefisso', async () => {
    const d = caso(), c = new AbortController(); let next = 0;
    const body = { [Symbol.asyncIterator]() { return this; }, next() {
        if (++next === 1) return Promise.resolve({ done: false, value: bytes(flusso(d).raw) });
        queueMicrotask(() => c.abort()); return new Promise(() => {});
    }, return() { return new Promise(() => {}); } };
    const r = await esegui({ dati: d, signal: c.signal, body });
    bloccato(r); assert.equal(r.risposta._streamInfomaniak.chiusura, 'annullato');
});
test('limite raw conserva prefisso e non diventa EOF', async () => {
    const body = (async function* () { yield new Uint8Array(LIMITI_STREAM.bytes + 1).fill(32); })();
    const r = await esegui({ body }); bloccato(r);
    assert.equal(r.risposta._streamInfomaniak.bytesConservati, LIMITI_STREAM.bytes);
    assert.equal(r.risposta._streamInfomaniak.chiusura, 'limite');
});
test('contesto scaduto: il core conserva la risposta ma non la applica', async () => {
    const d = caso(), raw = flusso(d).raw; let attivo = true;
    const adapter = creaAdapterInfomaniakStream({ contesto: d.contesto, profilo: PROFILO,
        trasporto: async () => ({ status: 200, body: (async function* () { yield bytes(raw); attivo = false; })() }) });
    const cassa = nuovaCassa({ tetto: 1 });
    const r = await eseguiConStrategia(diretta, richiesta(d), { spedisci: adapter.spedisci,
        massimoCosto: () => 1, costoRisposta: () => 0, validaCompletamento: adapter.validaCompletamento,
        cassa, valido: () => attivo,
        listino: { valuta: 'CHF', versione: 'finto@1', data: '2026-11-05', convenzione: 'Costo fittizio del test offline' }
    }, { maxInvii: 1, maxTentativi: 1, maxOutputTokens: 4096, maxCosto: 1 });
    assert.equal(r.completamento.stato, 'annullato');
    assert.equal(adapter.archivio()[0].risposta._giudiceJSON.diagnosticaContenuto.conforme, true);
});

}

{
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {caricaGiro,eseguiReplay}=require('../tools/prova-per-costruzione/adapters/replay-offline.mjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
function giroFinto(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'router0142-replay-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files={
  'manifest.json':JSON.stringify({richieste:[{id:'prova'}]},null,2),
  'rapporto.json':'{"finto":true}',
  'tentativo-prova-esito.json':JSON.stringify({raw:{file:'raw.bin',indice:'chunks.ndjson',sha256:sha('abc'),bytes:3,pezzi:2,integro:true,limite:false}}),
  'tentativo-prova-http.json':'{"status":200}',
  'raw.bin':'abc',
  'chunks.ndjson':JSON.stringify({pezzo:1,offset:0,bytes:1,prefisso:false})+'\n'+JSON.stringify({pezzo:2,offset:1,bytes:2,prefisso:false})+'\n'
 };
 const sigilla=()=>{for(const [n,v]of Object.entries(files))fs.writeFileSync(path.join(dir,n),v);
  const giro={stato:'concluso',rapporto:{finto:true},manifestSha256:sha(JSON.stringify(JSON.parse(files['manifest.json']))),sigillo:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,sha(v)]))};
  const g=JSON.stringify(giro);fs.writeFileSync(path.join(dir,'giro.json'),g);return sha(g);};
 return {dir,files,sigilla,hash:sigilla()};
}
test('replay legge sigilli, byte e confini dei chunk senza rete',t=>{
 const g=giroFinto(t),r=caricaGiro(g.dir,g.hash);assert.equal(r.fixture.length,1);
 assert.deepEqual(r.fixture[0].chunks.map(b=>b.toString()),['a','bc']);
});
for(const tipo of ['raw alterato','chunk non contiguo','prefisso','file aggiunto','giro non concluso'])test('replay rifiuta '+tipo,t=>{
 const g=giroFinto(t);let hash=g.hash;
 if(tipo==='raw alterato')fs.writeFileSync(path.join(g.dir,'raw.bin'),'abd');
 if(tipo==='chunk non contiguo'||tipo==='prefisso'){
   const rows=g.files['chunks.ndjson'].trim().split('\n').map(JSON.parse);
   if(tipo==='prefisso')rows[0].prefisso=true;else rows[1].offset=2;
   g.files['chunks.ndjson']=rows.map(JSON.stringify).join('\n');hash=g.sigilla();
 }
 if(tipo==='file aggiunto')fs.writeFileSync(path.join(g.dir,'extra.txt'),'x');
 if(tipo==='giro non concluso'){const f=path.join(g.dir,'giro.json'),v=JSON.parse(fs.readFileSync(f));v.stato='in-corso';const raw=JSON.stringify(v);fs.writeFileSync(f,raw);hash=sha(raw);}
 assert.throws(()=>caricaGiro(g.dir,hash));
});
test('replay senza dati fallisce e non produce un rapporto verde',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'router0142-assente-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 await assert.rejects(eseguiReplay({indice:path.join(dir,'inesistente.json'),uscita:path.join(dir,'output')}));
 assert.equal(fs.existsSync(path.join(dir,'output')),false);
});
test('replay non sovrascrive una directory esistente',async t=>{
 const g=giroFinto(t),indice=path.join(g.dir,'indice.json');fs.writeFileSync(indice,JSON.stringify({versione:1,attese:1,giri:[{}]}));
 const output=path.join(g.dir,'esistente');fs.mkdirSync(output);
 await assert.rejects(eseguiReplay({indice,uscita:output}),/Uscita già esistente/);
 assert.deepEqual(fs.readdirSync(output),[]);
});
test('import autonomo senza ambiente segreto, rete o riferimenti a cartelle personali',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'router0142-import-'));t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const root=path.resolve(__dirname,'..'),base='tools/prova-per-costruzione';
 const moduli=fs.readdirSync(path.join(root,base,'adapters')).filter(n=>n.endsWith('.mjs'));
 const files=[...moduli.map(n=>base+'/adapters/'+n),base+'/strategie-core.mjs',base+'/cassa.mjs',base+'/strategie/semplici.mjs'];
 for(const f of files){const text=fs.readFileSync(path.join(root,f),'utf8');
   assert.ok(!text.includes('/Users/')&&!text.includes('.chatgpt-projects')&&!text.includes('process.env'),f);
   const out=path.join(tmp,f);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,text);
 }
 const script=String.raw`const fail=()=>{throw Error('rete-vietata');};globalThis.fetch=fail;
 for(const m of ['node:http','node:https']){const x=require(m);x.request=fail;x.get=fail;}
 require('node:net').Socket.prototype.connect=fail;require('node:tls').connect=fail;
 for(const n of JSON.parse(process.argv[1]))require('./tools/prova-per-costruzione/adapters/'+n);
 console.log('import-offline-ok');`;
 const r=spawnSync(process.execPath,['-e',script,JSON.stringify(moduli)],{cwd:tmp,encoding:'utf8',timeout:15000,
   env:{PATH:process.env.PATH,TMPDIR:os.tmpdir()}});
 assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),'import-offline-ok');
});
}
