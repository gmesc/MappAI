// Giudizi inventati per verifiche strutturali, NON risposte prodotte dai modelli.
// Origine: casi del cubo di diagnostica-0140, estesi esplicitamente a quattro materiali.
export const MODELLI = Object.freeze([
    'google/gemma-4-31B-it',
    'mistralai/Mistral-Small-4-119B-2603',
    'Qwen/Qwen3.5-397B-A17B-FP8'
]);
export const VERSIONE_FIXTURE = 'giudice-json-fixture-sintetiche@1';
export const copia = x => JSON.parse(JSON.stringify(x));
export const metaPer = modello => ({ provider: 'infomaniak', modello, finishReason: 'stop',
    truncated: false, refusal: null, toolCalls: [] });

function base() {
    const items = [
        { id: 'i-open', kind: 'open', question: 'Dove si trova il cubo blu?',
            guide: 'Il cubo blu si trova sulla mensola.', criteria: ['Indica la mensola.'] },
        { id: 'i-mc', kind: 'mc', question: 'Dove si trova il cubo blu?',
            options: ['Sulla mensola.', 'Nel cassetto.', 'Sul tavolo.'], correctIndex: 0,
            explanation: 'Il cubo blu si trova sulla mensola.' },
        { id: 'i-synthesis', kind: 'synthesis', text: 'Il cubo blu si trova sulla mensola.' },
        { id: 'i-flashcard', kind: 'flashcard', question: 'Dove si trova il cubo blu?',
            answer: 'Sulla mensola.' }
    ];
    const claims = [
        { id: 'c1', originalId: 'claim-open-guide', itemId: 'i-open', field: 'guide', text: items[0].guide },
        { id: 'c2', originalId: 'claim-open-criteria', itemId: 'i-open', field: 'criteria', index: 0,
            text: items[0].criteria[0] },
        { id: 'c3', originalId: 'claim-mc-explanation', itemId: 'i-mc', field: 'explanation', text: items[1].explanation },
        { id: 'c4', originalId: 'claim-synthesis-text', itemId: 'i-synthesis', field: 'text', text: items[2].text },
        { id: 'c5', originalId: 'claim-flashcard-answer', itemId: 'i-flashcard', field: 'answer', text: items[3].answer }
    ];
    const frasi = [
        { id: 's1', text: 'Il cubo blu si trova sulla mensola.' },
        { id: 's2', text: 'La sfera verde si trova nel cassetto.' },
        { id: 's3', text: 'Il cassetto è chiuso.' },
        { id: 's4', text: 'La mensola contiene un solo oggetto.' },
        { id: 's5', text: 'Il contenitore è giallo.' },
        { id: 's6', text: 'Il cubo non si trova nel cassetto.' }
    ];
    const contesto = { items, claims, frasi, teacherDecisions: [] };
    const risposta = { versione: 'giudice-json@1',
        esame: Object.fromEntries(items.map(i => [i.id, true])),
        affermazioni: Object.fromEntries(claims.map(c => [c.id, {
            esito: c.id === 'c2' ? 'ISTR' : 'OK', prove: c.id === 'c2' ? [] : ['s1'], problema: ''
        }])),
        alternativeLette: { 'i-mc': [0, 1, 2] },
        segnalazioni: Object.fromEntries(items.map(i => [i.id, []])) };
    return { contesto, risposta };
}

// Gli attesi sono decisioni esplicite di test, non estratti dall'implementazione.
export function creaFixture() {
    const casi = [];
    const aggiungi = (id, modifica, conforme = true, stato = conforme ? 'completo' : 'non_disponibile', precedente = null) => {
        const {contesto, risposta} = base();
        const speciale = modifica?.(risposta, contesto);
        casi.push({ id, origine: 'sintetico-scritto-per-test-non-generato-da-LLM', precedente,
            contesto, testo: typeof speciale === 'string' ? speciale : JSON.stringify(risposta),
            atteso: {conforme, stato} });
    };
    aggiungi('quattro-materiali-completi', null, true, 'completo', 'valida-ok');
    aggiungi('ok-piu-prove', r => { r.affermazioni.c1.prove = ['s1', 's6']; }, true, 'completo', 'valida-ok-piu-prove');
    aggiungi('no-con-prova', r => { r.affermazioni.c1 = {esito: 'NO', prove: ['s6'], problema: 'La collocazione contraddice il passaggio citato.'}; }, true, 'completo', 'valida-no');
    aggiungi('incerto-valido-ma-parziale', r => { r.affermazioni.c1 = {esito: 'INCERTO', prove: [], problema: ''}; }, true, 'parziale');
    aggiungi('esame-false-parziale', r => { r.esame['i-open'] = false; }, true, 'parziale', 'mistral-v-mancante');
    aggiungi('mc-parziale', r => { r.alternativeLette['i-mc'] = [0, 1]; }, true, 'parziale', 'mc-alternative-incomplete');
    aggiungi('mc-vuota-parziale', r => { r.alternativeLette['i-mc'] = []; }, true, 'parziale', 'mc-m-mancante');
    aggiungi('istr-introduzione-sintesi', (r, c) => { c.items[2].text = 'Ecco come funziona:'; c.claims[3].text = c.items[2].text;
        r.affermazioni.c4 = {esito: 'ISTR', prove: [], problema: ''}; });
    aggiungi('segnalazione-fonte', r => { r.segnalazioni['i-open'] = [{campo: 'guide', tipo: 'semantic',
        prova: {tipo: 'fonte', riferimento: 's6'}, problema: 'La collocazione richiede una verifica sul passaggio indicato.'}]; });
    aggiungi('segnalazione-campo', r => { r.segnalazioni['i-open'] = [{campo: 'question', tipo: 'coherence',
        prova: {tipo: 'campo', riferimento: 'guide'}, problema: 'La consegna e la guida richiedono posizioni diverse.'}]; }, true, 'completo', 'valida-i-campo-prova');
    aggiungi('segnalazione-item', r => { r.segnalazioni['i-open'] = [{campo: '$item', tipo: 'editorial',
        prova: {tipo: 'campo', riferimento: 'question'}, problema: 'La domanda contiene un refuso.'}]; });
    aggiungi('fonte-inesistente', r => { r.affermazioni.c1.prove = ['s99']; }, false, undefined, 'riferimento-davvero-assente');
    aggiungi('ok-senza-prove', r => { r.affermazioni.c1.prove = []; }, false, undefined, 'qwen-ok-senza-prova');
    aggiungi('no-piu-prove', r => { r.affermazioni.c1 = {esito: 'NO', prove: ['s1', 's6'], problema: 'Contraddizione.'}; }, false, undefined, 'gemma-no-piu-prove');
    aggiungi('troppe-prove', r => { r.affermazioni.c1.prove = ['s1', 's2', 's3', 's4', 's5', 's6']; }, false, undefined, 'troppe-prove');
    aggiungi('prove-duplicate', r => { r.affermazioni.c1.prove = ['s1', 's1']; }, false);
    aggiungi('esiti-mescolati', r => { r.affermazioni.c1.esito = 'OK ISTR'; }, false, undefined, 'gemma-ok-istr');
    aggiungi('claim-id-attivita', r => { r.affermazioni['i-open'] = r.affermazioni.c1; delete r.affermazioni.c1; }, false, undefined, 'mistral-c-item-id');
    aggiungi('claim-id-sconosciuto', r => { r.affermazioni.c99 = r.affermazioni.c1; }, false, undefined, 'c-id-sconosciuto');
    aggiungi('claim-mancante', r => { delete r.affermazioni.c1; }, false, undefined, 'claim-non-emessa');
    aggiungi('istr-fatto-sintesi', r => { r.affermazioni.c4 = {esito: 'ISTR', prove: [], problema: ''}; }, false);
    aggiungi('istr-flashcard-vietato', r => { r.affermazioni.c5 = {esito: 'ISTR', prove: [], problema: ''}; }, false);
    aggiungi('istr-con-prova', r => { r.affermazioni.c2.prove = ['s1']; }, false);
    aggiungi('incerto-con-prova', r => { r.affermazioni.c1 = {esito: 'INCERTO', prove: ['s1'], problema: ''}; }, false);
    aggiungi('ok-con-problema', r => { r.affermazioni.c1.problema = 'Nota non ammessa.'; }, false);
    aggiungi('no-senza-problema', r => { r.affermazioni.c1.esito = 'NO'; }, false);
    aggiungi('mc-su-aperta', r => { r.alternativeLette['i-open'] = [0]; }, false, undefined, 'qwen-m-su-aperta');
    aggiungi('mc-indice-inesistente', r => { r.alternativeLette['i-mc'] = [0, 1, 3]; }, false, undefined, 'mc-indice-fuori-intervallo');
    aggiungi('mc-indice-duplicato', r => { r.alternativeLette['i-mc'] = [0, 0, 2]; }, false);
    aggiungi('mc-mappa-mancante', r => { delete r.alternativeLette['i-mc']; }, false, undefined, 'mc-m-mancante');
    aggiungi('esame-mancante', r => { delete r.esame['i-open']; }, false, undefined, 'mistral-v-mancante');
    aggiungi('esame-non-booleano', r => { r.esame['i-open'] = 'true'; }, false);
    aggiungi('segnalazioni-mappa-mancante', r => { delete r.segnalazioni['i-open']; }, false);
    aggiungi('segnalazione-campo-inesistente', r => { r.segnalazioni['i-open'] = [{campo: 'answer', tipo: 'semantic',
        prova: {tipo: 'fonte', riferimento: 's1'}, problema: 'Problema sintetico.'}]; }, false, undefined, 'i-campo-inventato');
    aggiungi('segnalazione-prova-inesistente', r => { r.segnalazioni['i-open'] = [{campo: 'guide', tipo: 'semantic',
        prova: {tipo: 'campo', riferimento: 'o1'}, problema: 'Problema sintetico.'}]; }, false, undefined, 'gemma-i-opzione-inventata');
    aggiungi('segnalazione-prova-mancante', r => { r.segnalazioni['i-open'] = [{campo: 'guide', tipo: 'semantic', problema: 'Problema sintetico.'}]; }, false, undefined, 'qwen-i-prova-mancante');
    aggiungi('segnalazione-problema-lungo', r => { r.segnalazioni['i-open'] = [{campo: 'guide', tipo: 'semantic',
        prova: {tipo: 'fonte', riferimento: 's1'}, problema: 'a'.repeat(351)}]; }, false, undefined, 'i-problema-lungo');
    aggiungi('campo-extra', r => { r.approvato = true; }, false);
    aggiungi('versione-diversa', r => { r.versione = '0140-righe@1'; }, false);
    aggiungi('json-fenced', r => '```json\n' + JSON.stringify(r) + '\n```', false);
    aggiungi('prosa-extra', r => 'Ecco la risposta: ' + JSON.stringify(r), false, undefined, 'prosa-extra');
    aggiungi('json-troncato', r => JSON.stringify(r).slice(0, -1), false);
    aggiungi('chiave-duplicata', r => JSON.stringify(r).replace('"versione":', '"versione":"altra","versione":'), false);
    aggiungi('chiave-duplicata-escape', r => JSON.stringify(r).replace('"versione":', '"\\u0076ersione":"altra","versione":'), false);
    return casi;
}


// Aggiunte 0142: caso Google inventato e servizi di prova espliciti.
import { nuovaCassa } from '../../../tools/prova-per-costruzione/cassa.mjs';
export function casoGoogle() {
    const payload = { contents: [{role:'user',parts:[{text:'Genera sei elementi: a, b, c, d, e, f.'}]}],
        systemInstruction:{parts:[{text:'Fixture sintetica; solo testo.'}]},
        generationConfig:{temperature:0.1,maxOutputTokens:512,responseMimeType:'application/json',responseSchema:{type:'object',properties:{elementi:{type:'array',items:{type:'string'}}},required:['elementi'],additionalProperties:false}} };
    const identita = {provider:'google',model:'google-sintetico',fase:'materiali'};
    const richiesta = {...identita,payload,opzioniPonte:{},dati:null};
    const originale = {candidates:[{content:{parts:[{text:JSON.stringify({elementi:['a','b','c','d']})}]},finishReason:'STOP'}],
        usageMetadata:{promptTokenCount:10,candidatesTokenCount:20,totalTokenCount:30},modelVersion:'sintetico@1',responseId:'risposta-inventata'};
    function validaContenuto(testo) {
        let valore; try {valore=JSON.parse(testo);} catch { return {stato:'non_disponibile',motivo:'json-invalido',copertura:null}; }
        const a=valore?.elementi;
        if (!Array.isArray(a) || a.some(v=>!['a','b','c','d','e','f'].includes(v)) || new Set(a).size!==a.length)
            return {stato:'non_disponibile',motivo:'elementi-invalidi',copertura:null};
        return {stato:a.length===6?'completo':'parziale',motivo:'elementi-contati',copertura:{richiesti:6,ottenuti:a.length}};
    }
    return {identita,richiesta,originale,validaContenuto};
}
export function simulazione({cassa=nuovaCassa({tetto:2}), massimoCosto=()=>1, costoRisposta=()=>0.25}={}) {
    return {confermata:true,cassa,massimoCosto,costoRisposta,maxCosto:1,
        listino:{valuta:'CHF',versione:'fixture@1',data:'2026-11-09',convenzione:'SIMULAZIONE: valori fittizi, nessuna tariffa reale'}};
}
export function timerFinto() {
    const attivi=new Map(), tempi=[]; let id=0;
    return {attivi,tempi,imposta(fn,ms){attivi.set(++id,fn);tempi.push(ms);return id;},annulla(h){attivi.delete(h);},
        scatta(){if(attivi.size!==1)throw new Error('Attesa non univoca');[...attivi.values()][0]();}};
}
export async function microgiri() { for(let i=0;i<16;i++)await Promise.resolve(); }
