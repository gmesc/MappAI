'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Sondaggio, leggi } = require('../public/quiz-cartoncini/sondaggio.js');
const { riepilogo } = require('../public/quiz-cartoncini/sondaggio.js');
const { Registro } = require('../public/quiz-cartoncini/registro.cjs');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { configurazione, apriAbbinamento } = require('../public/quiz-cartoncini/abbinamento.cjs');
const segnale = require('../public/quiz-cartoncini/hotspot/segnale.js');
const { preparaLettoreConferma } = require('../public/quiz-cartoncini/hotspot-desktop.js');

test('la webcam legge la conferma nativa anche con altri QR nel fotogramma', async () => {
    const fotogramma = {data:new Uint8ClampedArray(4), width:1, height:1};
    class Rilevatore {
        static async getSupportedFormats() { return ['qr_code']; }
        constructor(options) { assert.deepEqual(options.formats,['qr_code']); }
        async detect(dati) {
            assert.equal(dati,fotogramma);
            return [{rawValue:'un altro QR'}, {rawValue:'MC1.esempio'}];
        }
    }
    const leggi = await preparaLettoreConferma(() => assert.fail('Secondo lettore inatteso'), Rilevatore);
    assert.equal(await leggi(fotogramma),'MC1.esempio');
});

test('la webcam usa jsQR quando la lettura nativa manca, fallisce o non trova la conferma', async () => {
    const fotogramma = {data:new Uint8ClampedArray(4),width:1,height:1};
    const locale = (pixel,w,h,opzioni) => {
        assert.equal(pixel,fotogramma.data);
        assert.deepEqual([w,h,opzioni.inversionAttempts],[1,1,'dontInvert']);
        return {data:'MC1.prova'};
    };
    class NessunaConferma {
        static async getSupportedFormats() { return ['qr_code']; }
        async detect() { return [{rawValue:'non pertinente'}]; }
    }
    for (const supporto of [null, class { static async getSupportedFormats() { return []; } },
        class { static async getSupportedFormats() { throw Error(); } }, NessunaConferma,
        class extends NessunaConferma { async detect() { throw Error(); } }]) {
        const leggi = await preparaLettoreConferma(locale,supporto);
        assert.equal(await leggi(fotogramma),'MC1.prova');
    }
});

test('lo scanner accetta dispositivi, reti, palette e regia solo dal proprio frame principale', async t => {
    const cartella = path.join(__dirname, '../public/quiz-cartoncini');
    const handler = new Map();
    const eventi = new Map();
    const messaggi = [];
    const consoleUrl = require('node:url').pathToFileURL(path.join(cartella, '../index.html')).href;
    const docente = { mainFrame: {}, getURL: () => consoleUrl, on() {}, send: (...args) => messaggi.push(args) };
    const reti = [{ ip: '172.20.10.2', prefisso: 28, nome: 'Wi-Fi' }];
    const wc = {
        mainFrame: {}, ipc: { handle: (id, fn) => handler.set(id, fn), on: (id, fn) => eventi.set(id, fn) },
        on(nome,fn) { eventi.set(nome,fn); }, setWindowOpenHandler() {}
    };
    const sessione = { setPermissionCheckHandler() {}, setPermissionRequestHandler() {} };
    class FinestraScanner {
        static getAllWindows() { return [{ webContents: docente }]; }
        constructor() { this.webContents = wc; }
        async loadFile(file) { wc.getURL = () => require('node:url').pathToFileURL(file).href; }
        isDestroyed() { return false; }
        on() {}
        show() {}
        focus() {}
    }
    const profilo = fs.mkdtempSync(path.join(os.tmpdir(), 'dispositivi-quiz-'));
    t.after(() => fs.rmSync(profilo, { recursive:true, force:true }));
    const electron = { app: { getPath: () => profilo }, BrowserWindow: FinestraScanner, ipcMain: { on() {} },
        session: { fromPartition: () => sessione } };
    wc.send = (...args) => messaggi.push(args);
    const module = { exports: {} };
    require('node:vm').runInNewContext(fs.readFileSync(path.join(cartella, 'finestra.cjs'), 'utf8'), {
        module, __dirname: cartella, process: { env: {} },
        require: id => ({
            electron,
            './guida-smartphone.js': {},
            './abbinamento.cjs': { configurazione: () => null },
            './rete-locale.cjs': { retiHotspot: () => reti }
        })[id] || require(id)
    });
    const raccolta = { id: 'classe', quiz: { domande: [{}, {}] }, stato: { indice: 0, giri: [[], []] } };
    await module.exports.apriScanner({}, raccolta);
    const leggiReti = handler.get('cartoncini-hotspot-reti');
    assert.equal(leggiReti({ sender: wc, senderFrame: wc.mainFrame }), reti);
    assert.equal(leggiReti({ sender: wc, senderFrame: {} }).length, 0);
    assert.equal(leggiReti({ sender: {}, senderFrame: wc.mainFrame }).length, 0);
    const mittente = { sender: wc, senderFrame: wc.mainFrame };
    const salva = handler.get('cartoncini-dispositivi');
    const scelta = { computer:'mac', telefono:'iphone' };
    assert.equal(salva({ ...mittente, senderFrame:{} }, scelta), false);
    assert.equal(salva(mittente, { ...scelta, telefono:'arbitrario' }), false);
    assert.deepEqual(fs.readdirSync(profilo), []);
    assert.equal(salva(mittente, { ...scelta, rete:'test', quiz:'test', webcam:'test' }), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profilo,'cartoncini-dispositivi.json'))), scelta);
    eventi.get('did-finish-load')();
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.find(([tipo]) => tipo === 'scanner-quiz')[1].dispositiviGuida)), scelta);
    const palette = handler.get('cartoncini-palette-scanner');
    assert.equal(palette({ ...mittente, senderFrame: {} }, { A: '#336699' }), false);
    assert.equal(palette(mittente, { A: '#336699', B: 'red', altro: '#000000' }), true);
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.at(-1))), ['cartoncini-palette-salvata', { A: '#336699' }]);
    const proietta = handler.get('cartoncini-apri-classe');
    assert.equal(handler.has('cartoncini-apri-dashboard'), false);
    assert.equal(proietta({ ...mittente, senderFrame: {} }), false);
    assert.equal(proietta(mittente), true);
    const iniziale = { grafico: 'barre', fine: 0, alternative: false, domanda: null,
        conteggi: false, percentuali: false, partecipazione: false, risultatiFinali: false };
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.at(-1))), ['cartoncini-proietta-classe', 'classe', iniziale]);
    const regia = eventi.get('cartoncini-regia-scanner'), prima = messaggi.length;
    regia({ ...mittente, senderFrame: {} }, iniziale);
    regia(mittente, { ...iniziale, grafico: 'sconosciuto' });
    regia(mittente, { ...iniziale, fine: -1 });
    regia(mittente, null);
    assert.equal(messaggi.length, prima);
    regia(mittente, { grafico: 'lettere', fine: 0, alternative: true, domanda: 1,
        conteggi: 'true', partecipazione: 1, percentuali: 'true', allievi: ['Ada'] });
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.at(-1))), ['cartoncini-regia', 'classe',
        { ...iniziale, grafico: 'lettere', alternative: true, domanda: 1 }]);
    // Lo scanner passa alla domanda già anticipata. La LIM deve continuare
    // a mostrare la seconda anche prima della prossima lettura del registro.
    raccolta.stato.indice = 1;
    const punti = { ...iniziale, grafico: 'punti', conteggi: true, percentuali: true, partecipazione: true };
    regia(mittente, punti);
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.at(-1))), ['cartoncini-regia', 'classe', { ...punti, domanda: 1 }]);
    proietta(mittente);
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.at(-1))), ['cartoncini-proietta-classe', 'classe', { ...punti, domanda: 1 }]);
    regia(mittente, { ...punti, domanda: 1, risultatiFinali: true });
    assert.equal(messaggi.at(-1)[2].risultatiFinali, false, 'Il giro dell’ultima domanda deve essere salvato');
    raccolta.stato.giri[1].push([[1, 'A']]);
    regia(mittente, { ...punti, domanda: 0, risultatiFinali: true });
    assert.equal(messaggi.at(-1)[2].risultatiFinali, false, 'La domanda richiesta deve essere l’ultima');
    regia(mittente, { ...punti, domanda: 1, risultatiFinali: true });
    assert.equal(messaggi.at(-1)[2].risultatiFinali, true);
    assert.deepEqual(Object.keys(messaggi.at(-1)[2]).sort(), Object.keys(iniziale).sort());
    regia(mittente, { grafico: 'barre', fine: 0 });
    assert.deepEqual(JSON.parse(JSON.stringify(messaggi.at(-1)[2])), { ...iniziale, domanda: 1 });
});

test('il QR mostra il comando fotocamera nella scheda di preparazione anche mentre il service worker si avvia', {timeout:2000}, async () => {
    const eventi = new EventTarget(), pagina = new URL('https://aula.test/cartoncini/');
    const elementi = new Map();
    const elemento = id => {
        if (!elementi.has(id)) elementi.set(id,{hidden:true,textContent:''});
        return elementi.get(id);
    };
    const invito = {tipo:'invito',id:crypto.randomUUID(),fine:Date.now()+300000,sdp:'offerta di prova'};
    const frammento = await segnale.scrivi(invito);
    let pronta, richieste = 0;
    const comandoVisibile = Promise.withResolvers();
    let nascosto = true;
    Object.defineProperty(elemento('avvia'),'hidden',{
        get:() => nascosto, set:v => { nascosto=v; if (!v) comandoVisibile.resolve(); }
    });
    const registrazione = {scope:pagina.href};
    const window = Object.assign(eventi,{CompressionStream,DecompressionStream});
    const codice = fs.readFileSync(path.join(__dirname,'../public/quiz-cartoncini/hotspot/mobile.js'),'utf8');
    require('node:vm').runInNewContext(codice, {window,location:pagina,document:{getElementById:elemento},
        history:{replaceState:() => {pagina.hash='';}},SegnaleHotspot:segnale, setTimeout, clearTimeout,
        navigator:{serviceWorker:{register:async()=>registrazione,ready:new Promise(ok=>{pronta=ok;})},
            mediaDevices:{getUserMedia:async()=>{richieste++;throw Object.assign(Error(),{name:'NotAllowedError'});}}}});
    pagina.hash = frammento;
    eventi.dispatchEvent(new Event('hashchange'));
    await comandoVisibile.promise;
    pronta(registrazione);
    await require('node:timers/promises').setImmediate();
    assert.equal(elemento('titolo').textContent,'Fotocamera del docente');
    assert.equal(elemento('passi-offline').hidden,true);
    assert.equal(elemento('avvia').hidden,false);
    assert.equal(richieste,0);
    await elemento('avvia').onclick();
    assert.equal(richieste,1);
    assert.equal(elemento('avvia').hidden,false);
    assert.equal(elemento('titolo').textContent,'Fotocamera non attiva');
    assert.match(elemento('stato').textContent,/fotocamera/i);
    eventi.dispatchEvent(new Event('hashchange'));
    await require('node:timers/promises').setImmediate();
    assert.equal(elemento('titolo').textContent,'Pronto per l’uso offline');
    assert.equal(elemento('passi-offline').hidden,false);
    assert.equal(elemento('avvia').hidden,true);
    assert.equal(richieste,1);
});

test('il permesso apre subito l’anteprima e Scollega la ferma anche durante la preparazione del QR', async () => {
    const pagina = new URL('https://aula.test/cartoncini/#invito');
    const elementi = new Map();
    function elemento(id) {
        // Una scheda aperta prima dell'aggiornamento può non avere la nuova lista.
        if (id === 'passi-offline') return null;
        if (!elementi.has(id)) elementi.set(id,{hidden:true});
        return elementi.get(id);
    }
    let riproduzioni = 0, interruzioni = 0;
    elemento('video').play = async () => { riproduzioni++; };
    const track = {stop:() => { interruzioni++; }};
    const stream = {getTracks:() => [track],getVideoTracks:() => [track]};
    const attesa = Promise.withResolvers();
    const invito = {fine:Date.now()+60000};
    class Peer {
        async setRemoteDescription() { await attesa.promise; }
        close() {}
        addTrack() {}
        async createAnswer() { return {}; }
    }
    const window = Object.assign(new EventTarget(), {CompressionStream, DecompressionStream});
    const codice = fs.readFileSync(path.join(__dirname,'../public/quiz-cartoncini/hotspot/mobile.js'),'utf8');
    let qrMostrati = 0;
    require('node:vm').runInNewContext(codice, {window,location:pagina,document:{getElementById:elemento},
        history:{replaceState() {}}, navigator:{serviceWorker:{},mediaDevices:{getUserMedia:async()=>stream}},
        SegnaleHotspot:{leggi:async()=>invito,sdpLocale:s=>s,scrivi:async()=>'QR',disegna:()=>{qrMostrati++;}},
        RTCPeerConnection:Peer, descrizioneLocale:async()=>'', setTimeout,clearTimeout});
    await require('node:timers/promises').setImmediate();
    const apertura = elemento('avvia').onclick();
    try {
        await require('node:timers/promises').setImmediate();
        assert.equal(elemento('video').srcObject,stream);
        assert.equal(elemento('video').hidden,false);
        assert.equal(riproduzioni,1);
        assert.equal(elemento('conferma').hidden,true);
        assert.equal(elemento('fine').hidden,false);
    } finally {
        elemento('fine').onclick();
        attesa.resolve();
        await apertura;
    }
    assert.equal(elemento('video').srcObject,null);
    assert.equal(interruzioni,1);
    assert.equal(qrMostrati,0);
});

test('hotspot: i due QR distinguono i ruoli, scadono e conservano soltanto i candidati locali', async () => {
    const rete = {ip:'172.20.10.2',prefisso:28};
    const righe = ['v=0','m=video 9 UDP/TLS/RTP/SAVPF 96','c=IN IP4 203.0.113.10',
        'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'a=candidate:1 1 UDP 200 scheda.local 30000 typ host',
        'a=candidate:2 1 UDP 200 172.20.10.1 30001 typ host','a=candidate:3 1 UDP 200 192.168.1.2 30002 typ host',
        'a=candidate:4 1 UDP 200 203.0.113.1 30003 typ relay'];
    const sdp = righe.join('\r\n') + '\r\n';
    const offerta = segnale.sdpLocale(sdp, rete, true), risposta = segnale.sdpLocale(sdp,rete,false);
    assert.match(offerta,/172\.20\.10\.2 30000/); assert.doesNotMatch(offerta,/\.local |172\.20\.10\.1 |192\.168|203\.0\.113/);
    assert.match(risposta,/scheda\.local 30000/); assert.match(risposta,/172\.20\.10\.1 30001/);
    assert.doesNotMatch(risposta,/192\.168|203\.0\.113/);
    const m = {id:crypto.randomUUID(), fine:Date.now()+300000, tipo:'invito',rete,sdp:offerta};
    const qr = await segnale.scrivi(m);
    assert.deepEqual(await segnale.leggi(qr, 'invito'),m);
    await assert.rejects(segnale.leggi(qr,'conferma'),/passaggio/);
    await assert.rejects(segnale.leggi(await segnale.scrivi({...m,fine:Date.now()-10000}),'invito'),/scaduto/);
    assert.throws(()=>segnale.sdpLocale(sdp,{...rete,ip:'203.0.113.1'},true),/Wi-Fi/);
});
const { interfacciaLocale, descrizioneSulCollegamento } = require('../public/quiz-cartoncini/rete-locale.cjs');
test('hotspot: il telefono può rispondere al Mac anche se il browser nasconde il suo indirizzo', async () => {
    const rete = {ip:'172.20.10.2', prefisso:28};
    const media = ['v=0', 'm=video 9 UDP/TLS/RTP/SAVPF 96', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel'];
    for (const candidati of [[], ['a=candidate:1 1 udp 123 10.0.0.8 50000 typ host',
        'a=candidate:2 1 udp 124 2001:db8::1 50001 typ host', 'a=candidate:3 1 udp 125 203.0.113.1 50002 typ relay']]) {
        const sdp = [...media,...candidati,''].join('\r\n');
        const risposta = segnale.sdpLocale(sdp, rete, false);
        const codice = await segnale.scrivi({tipo:'conferma', id:crypto.randomUUID(), fine:Date.now()+60000, sdp:risposta});
        const dalQR = await segnale.leggi(codice, 'conferma');
        assert.equal(segnale.sdpLocale(dalQR.sdp, rete, false), [...media,''].join('\r\n'));
        assert.throws(() => segnale.sdpLocale(sdp, rete, true), /Wi-Fi/);
    }
});
const candidato = (ip, tipo = 'host') => 'a=candidate:1 1 udp 200 ' + ip + ' 50123 typ ' + tipo;
const sdpProva = 'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n' + candidato('127.0.0.1') + '\r\n';

test('il profilo dello scanner legge la configurazione locale e distingue un file assente da un errore', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-lan-'));
    t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
    const file = path.join(dir, 'quiz-cartoncini-lan.json');
    assert.equal(configurazione({}, file), null);
    const dati = {host:'scanner-aula.insegnai.ch', bind:'192.168.10.25', port:8443, cert:'cert.pem', key:'key.pem'};
    fs.writeFileSync(file, JSON.stringify(dati));
    assert.deepEqual(configurazione({}, file), {...dati, cert:path.join(dir, dati.cert), key:path.join(dir, dati.key)});
    fs.writeFileSync(file, '{}');
    assert.throws(() => configurazione({}, file), /host, cert e key/);
});

test('lo scanner ascolta su una sola interfaccia privata e riceve solo dalla sua sottorete', () => {
    const wifi = {address:'192.168.10.25', family:'IPv4', internal:false, cidr:'192.168.10.25/24'};
    const interfacce = {wifi:[wifi], pubblica:[{...wifi, address:'203.0.113.10', cidr:'203.0.113.10/24'}]};
    const rete = interfacciaLocale({host:'aula.test'}, interfacce);
    assert.equal(rete.indirizzo, wifi.address);
    assert.equal(rete.accetta('192.168.10.11'), true);
    for (const ip of ['192.168.11.12','203.0.113.10']) assert.equal(rete.accetta(ip), false);
    for (const bind of ['0.0.0.0','192.168.10.99','203.0.113.10']) assert.throws(() => interfacciaLocale({bind}, interfacce), /IP privato/);
    assert.throws(() => interfacciaLocale({host:'aula.test'}, {...interfacce, vpn:[{...wifi,address:'10.8.0.2',cidr:'10.8.0.2/24'}]}), /IP privato/);
});

test('il video e i comandi usano i candidati ICE sullo stesso IP del collegamento HTTPS', () => {
    const ip = '192.168.10.11';
    const righe = [candidato(ip), candidato('scheda.local'), candidato('10.8.0.2'), candidato('203.0.113.10','relay')];
    assert.equal(descrizioneSulCollegamento(righe.join('\r\n'), ip), (candidato(ip) + '\r\n').repeat(2));
    assert.equal(descrizioneSulCollegamento(candidato('203.0.113.10'), ip), null);
});

test('il QR del browser abilita un solo abbinamento e serve solo la pagina del telefono', async t => {
    assert.equal(configurazione({}), null);
    assert.equal(configurazione({MAPPAI_QR_HOST:'192.168.1.10'}), null);
    const config = configurazione({MAPPAI_QR_LOOPBACK:'1'});
    let offerte = 0;
    const sessione = await apriAbbinamento(config, invito => {
        offerte++;
        assert.equal(invito.id, sessione.id);
        sessione.rispondi(sdpProva);
    });
    t.after(() => sessione.chiudi());
    const link = new URL(sessione.url);
    const offerta = (token, origin = link.origin, body = sdpProva) => fetch(link.origin + '/abbina', {
        method:'POST', headers:{Origin:origin, Authorization:'Bearer ' + token, 'Content-Type':'application/sdp'},
        body
    });
    assert.equal((await fetch(link.origin + '/registro.cjs')).status,404);
    assert.equal((await offerta('errato')).status,403);
    assert.equal((await offerta(link.hash.slice(1),'https://altro.invalid')).status,403);
    assert.equal((await offerta(link.hash.slice(1), link.origin, sdpProva.replace('127.0.0.1', '203.0.113.10'))).status,422);
    const prima = await offerta(link.hash.slice(1));
    assert.equal(prima.status,200);
    assert.equal(await prima.text(),sdpProva);
    assert.equal((await offerta(link.hash.slice(1))).status,410);
    assert.equal(offerte,1);
});
const { AR } = require('../public/js/vendor/js-aruco2/aruco.js');
require('../public/js/vendor/js-aruco2/dictionaries/apriltag_16h5.js');
// Celle campionate dai 30 fronti del PDF MappAI, indipendenti dal dizionario del lettore.
const mazzo = require('./fixtures/cartoncini/mazzo-30.json');
const detector = new AR.Detector({ dictionaryName: 'APRILTAG_16h5', maxHammingDistance: 1 });

test('raccolte su disco: due domande, rilettura dopo chiusura, sessioni distinte e nessun voto duplicato', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-cartoncini-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const registro = new Registro(dir);
    const quiz = { classeId: '4a', classe: '4A', materia: 'Scienze', progetto: 'Bosco', titolo: 'Sondaggio',
        allievi: ['Ada', 'Leo', 'Eva'], domande: ['Ambienti?', 'Strumenti?'].map(testo => ({ testo, opzioni: [...'ABCD'] })) };
    const prima = registro.crea(quiz);
    registro.salva(prima, { indice: 1, schede: [12,17,null], giri: [
        [[[12,'A'],[17,'B']], [[12,'C']], [[12,'A']]], [[[12,'D'],[22,'B']]] ] });
    const riletto = new Registro(dir).leggi(prima.id);
    assert.equal(riletto.stato.indice, 1);
    assert.deepEqual(riepilogo(riletto, 0).totali, { A: 1, B: 1, C: 1, D: 0 });
    assert.deepEqual(riepilogo(riletto, 1).righe, [
        { nome:'Ada', scheda:12, risposte:'D' }, { nome:'Leo', scheda:17, risposte:'' },
        { nome:'Eva', scheda:null, risposte:'' }, { nome:null, scheda:22, risposte:'B' }]);
    const nuova = registro.crea(quiz, prima.stato.schede);
    assert.notEqual(prima.id, nuova.id);
    assert.deepEqual(riepilogo(nuova, 0).totali, { A:0, B:0, C:0, D:0 });
    assert.equal(registro.elenco().length, 2);
    assert.deepEqual(registro.leggi(prima.id), riletto);
});
test('un aggiornamento concorrente, un doppio abbinamento o una scheda non valida preservano il salvataggio riuscito', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-cartoncini-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force:true }));
    const registro = new Registro(dir);
    const r = registro.crea({ classeId:'1', classe:'1A', materia:'Storia', progetto:'Antichità', titolo:'Sondaggio',
        allievi:['A','B'], domande:[{testo:'Quali?',opzioni:[...'ABCD']}] });
    const vecchio = registro.leggi(r.id);
    registro.salva(r, { ...r.stato, schede:[1,2] });
    assert.throws(() => registro.salva(vecchio, vecchio.stato), /altra finestra/);
    assert.throws(() => registro.salva(r, { ...r.stato, schede:[1,1] }));
    assert.throws(() => registro.salva(r, { ...r.stato, giri:[[[[31,'B']]]] }));
    assert.deepEqual(registro.leggi(r.id).stato, r.stato);
});

test('ELABORA seleziona solo domande con tutte le opzioni compilate anche nel formato storico', () => {
    const { domandeDelSet } = require('../public/quiz-cartoncini/sondaggio.js');
    const editor = require('../public/js/mappai-docedit-core.js');
    const items = [{ q: 'Quali?', options: ['Uno','Due','Tre','Quattro'] }, { q: 'Tre?', options: ['A','B','C'] },
        { q: 'Vuota?', options: ['A','B','C',' '] }, { q: 'Storica?', a1: 'Uno', a2: 'Due', a3: 'Tre', a4: 'Quattro' }];
    assert.deepEqual(domandeDelSet({ items }, editor).map(q => q.testo), ['Quali?', 'Tre?', 'Storica?']);
    assert.deepEqual(domandeDelSet({ type: 'Flashcard', items }, editor), []);
});

test('da una a quattro scelte in ELABORA, negli archivi storici e nel catalogo di INSEGNA', async () => {
    const editor = require('../public/js/mappai-docedit-core.js');
    const cartoncini = require('../public/quiz-cartoncini/sondaggio.js');
    const items = [
        {q:'Una?', options:['Neve'], correctIndex:0},
        {q:'Due?', a1:'Neve', a2:'Pioggia', a3:'', a4:'', correct:2},
        {q:'Tre?', options:['Neve','Pioggia','Grandine'], correct:'Grandine'},
        {q:'Quattro?', options:['Neve','Pioggia','Grandine','Ghiaccio'], correct:'D'},
        {q:'Opinione?', a1:'Neve', a2:'Pioggia', correct:'', modalitaCartoncini:'sondaggio'}
    ];
    const set = { id:'breve', title:'Meteo', cartonciniAttivi:true, items };
    const doc = editor.docFromSet(set);
    assert.deepEqual(editor.validateDoc(doc), []);
    assert.ok(editor.validateDoc({...doc, cartonciniAttivi:false}).some(x=>x.code==='few-options'));
    const attese = [[1,'A'],[2,'B'],[3,'C'],[4,'D'],[2,undefined]];
    const opzioni = ds => ds.map(d => [d.opzioni.length, d.soluzione]);
    assert.deepEqual(opzioni(cartoncini.domandeDelSet(set, editor)), attese);
    const riletto = editor.applyToSet(set,doc);
    assert.deepEqual(opzioni(cartoncini.domandeDelSet(riletto, editor)), attese);
    const storico = {items:[items[4]]};
    const salvato = editor.applyToSet(storico,editor.docFromSet(storico));
    assert.equal(salvato.items[0].correct, '');
    assert.ok(editor.isPoll(editor.docFromSet(salvato).items));
    const { quiz } = await require('../public/quiz-cartoncini/catalogo.js').leggi(
        [{nome:'Progetto',v:{fullPath:'Progetto'}}], {
            api:{vaultMaterialsList:async()=>({ok:true,files:[]})},
            setLocali:()=>[riletto], editor, cartoncini, files: require('../public/js/mappai-files-core.js')
        });
    assert.deepEqual(opzioni(quiz[0].domande),attese);
    assert.deepEqual(cartoncini.domandeDelSet({...set,cartonciniAttivi:false},editor),[]);
});

test('il filtro scarta vuoti, buchi, eccessi e soluzioni impossibili senza rinumerare le lettere', () => {
    const {domandeDelSet} = require('../public/quiz-cartoncini/sondaggio.js');
    const editor = require('../public/js/mappai-docedit-core.js');
    const items = [
        {options:[]}, {options:['']}, {options:['Uno',' ','Tre']}, {options:['Uno',,'Tre']},
        {options:[...'ABCDE']}, {a1:'Uno',a2:'',a3:'Tre'}, {a1:'Uno',a3:'Tre'},
        {options:['Uno'],correct:'B'}, {options:['Uno'],correctIndex:1},
        {options:['Uno','Due'],modalitaCartoncini:'quiz'}, {a1:'Uno',a2:'Due',correct:3}
    ].map(it => ({q:'Test?', ...it}));
    assert.deepEqual(domandeDelSet({items},editor),[]);
});

test('la lettera assente non prenota una scheda e non consuma la sua risposta al quiz', () => {
    for (let n=1; n<=4; n++) {
        const opzioni = [...'ABCD'].slice(0,n);
        const domanda = { testo:'Test?', opzioni, modalita:'quiz', soluzione:opzioni.at(-1) };
        const voto = new Sondaggio([], domanda);
        voto.apri();
        for (const lettera of 'ABCD'.slice(n)) stabile(voto, inquadra([[12,lettera]]), 0);
        assert.equal(voto.giri[0].size, 0);
        stabile(voto, inquadra([[12,domanda.soluzione]]), 1000);
        voto.chiudi();
        const ripreso = new Sondaggio(voto.salvaGiri(), domanda);
        ripreso.apri();
        stabile(ripreso, inquadra([[12,'A'],[17,'A']]), 2000);
        assert.deepEqual(ripreso.salvaGiri(), [[[12,domanda.soluzione]],[[17,'A']]]);
        assert.deepEqual(Object.keys(ripreso.risultati().totali),opzioni);
    }
});

test('la chiusura richiede tutti i numeri assegnati, anche in un giro di recupero del quiz', () => {
    const domanda = { modalita:'quiz', opzioni:['Uno','Due'], soluzione:'A' };
    const voto = new Sondaggio([], domanda);
    const schede = [12, null, 17];
    voto.apri();
    stabile(voto, inquadra([[12,'B'],[22,'A']]), 0);
    assert.equal(voto.assegnateLette([]), false);
    assert.equal(voto.assegnateLette([null,null]), false);
    assert.equal(voto.assegnateLette(schede), false);
    assert.equal(voto.assegnateLette([12,null]), true);
    voto.chiudi();
    const ripreso = new Sondaggio(voto.salvaGiri(), domanda);
    ripreso.apri();
    stabile(ripreso, inquadra([[17,'C']]), 500);
    assert.equal(ripreso.assegnateLette(schede), false);
    const valida = inquadra([[17,'A']]);
    ripreso.osserva(valida, 1000);
    ripreso.osserva(valida, 1100);
    assert.equal(ripreso.assegnateLette(schede), false);
    ripreso.osserva(valida, 1200);
    assert.equal(ripreso.assegnateLette(schede), true);
    assert.deepEqual(ripreso.salvaGiri()[1], [[17,'A']]);
});

test('la chiusura del sondaggio conta solo le letture confermate nel giro attuale', () => {
    const voto = new Sondaggio([], {modalita:'sondaggio',opzioni:['Uno','Due']});
    const schede = [12,17];
    voto.apri();
    stabile(voto, inquadra([[12,'A'],[17,'B']]), 0);
    assert.equal(voto.assegnateLette(schede), true);
    voto.chiudi();
    voto.apri();
    assert.equal(voto.assegnateLette(schede), false);
    stabile(voto, inquadra([[12,'B'],[22,'A']]), 500);
    assert.equal(voto.assegnateLette(schede), false);
    stabile(voto, inquadra([[17,'A']]), 1000);
    assert.equal(voto.assegnateLette(schede), true);
});

test('registro e riepilogo limitano voti e totali alle opzioni della singola domanda', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-scelte-'));
    t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
    const registro = new Registro(dir);
    const singola = {testo:'Una?', opzioni:['Uno'], modalita:'quiz', soluzione:'A'};
    const sondaggio = {testo:'Due?', opzioni:['Uno','Due'], modalita:'sondaggio'};
    const quiz = {classeId:'1', classe:'1A', materia:'Storia', progetto:'Date', titolo:'Quiz',
        allievi:['Ada','Leo'], domande:[singola,sondaggio]};
    for (const opzioni of [[], [' '], ['Uno',,'Tre'], [...'ABCDE']]) {
        assert.throws(()=>registro.crea({...quiz,domande:[{...singola,opzioni}]}));
    }
    for (const soluzione of ['','AB','B','D',null]) {
        assert.throws(()=>registro.crea({...quiz,domande:[{...singola,soluzione}]}));
    }
    const r = registro.crea(quiz,[1,2]);
    registro.salva(r,{...r.stato,giri:[[[[1,'A']]],[[[1,'A']],[[1,'B'],[2,'B']]]]});
    for (const [indice,lettera] of [[0,'B'],[1,'C'],[0,''],[1,'AB']]) {
        const stato = structuredClone(r.stato);
        stato.giri[indice][0][0][1] = lettera;
        assert.throws(()=>registro.salva(r,stato), /Letture/);
    }
    const salvato = new Registro(dir).leggi(r.id);
    assert.deepEqual(salvato.stato,r.stato);
    assert.deepEqual(riepilogo(salvato,0).totali,{A:1});
    assert.deepEqual(riepilogo(salvato,0).righe.map(r=>r.punti),[1,null]);
    assert.deepEqual(riepilogo(salvato,1).totali,{A:1,B:2});
    assert.deepEqual(riepilogo(salvato,1).righe.map(r=>r.risposte),['A · B','B']);
});

function inquadra(schede) {
    const width = 220, height = 96;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    schede.forEach(([numero, orientamento], i) => {
        const bit = mazzo[numero - 1];
        for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) {
            if (x && y && x < 5 && y < 5 && bit[(y - 1) * 4 + x - 1] === '0') continue;
            let col = x, row = y;
            for (let giro = 0; giro < 'ABCD'.indexOf(orientamento); giro++) [col, row] = [row, 5 - col];
            for (let h = 0; h < 9; h++) for (let k = 0; k < 9; k++) {
                const p = ((16 + row * 9 + h) * width + 16 + i * 106 + col * 9 + k) * 4;
                data.fill(0, p, p + 3);
            }
        }
    });
    return detector.detect({ width, height, data });
}

test('catalogo di INSEGNA: titoli omonimi in due progetti, deduplica locale/disco e file illeggibile', async () => {
    const { leggi } = require('../public/quiz-cartoncini/catalogo.js');
    const item = { question: 'Città?', options: ['Lugano', 'Berna', 'Zurigo', 'Basilea'] };
    const set = { id: '1', title: 'Ripasso', items: [item] };
    const progetti = ['Alpi', 'Fiumi'].map(nome => ({ nome, v: { fullPath: nome, rootNodeLabel: nome } }));
    const dati = [set, { ...set, id: 'esterno', _mappa: 'Altro' }, { ...set, id: 'carte', mode: 'flashcards' },
        { ...set, id: 'disattivo', title: 'Ripasso senza cartoncini', cartonciniAttivi: false }];
    const api = {
        vaultMaterialsList: async () => ({ ok: true, files: [0, 1, 2, 3, 4].map(i => ({ name: i + '.json', relPath: String(i) })) }),
        readVaultFile: async ({ relPath }) => ({ ok: true, base64: Buffer.from(JSON.stringify(dati[relPath]) || '?').toString('base64') })
    };
    const { quiz, errori } = await leggi(progetti, { api, files: require('../public/js/mappai-files-core.js'),
        editor: require('../public/js/mappai-docedit-core.js'), cartoncini: require('../public/quiz-cartoncini/sondaggio.js'),
        setLocali: p => p.nome === 'Alpi' ? [set] : [] });
    assert.deepEqual(quiz.map(q => [q.progetto, q.titolo, q.domande[0].testo]), [
        ['Alpi', 'Ripasso', 'Città?'], ['Fiumi', 'Ripasso', 'Città?']]);
    assert.equal(errori, 2);
});
function stabile(voto, markers, t) {
    for (let i = 0; i < 4; i++) voto.osserva(markers, t + 100 * i);
}

test('ELABORA conserva la modalità per domanda e importa la soluzione solo nei quiz', () => {
    const editor = require('../public/js/mappai-docedit-core.js');
    const { domandeDelSet } = require('../public/quiz-cartoncini/sondaggio.js');
    const options = ['Lente', 'Microscopio', 'Bilancia', 'Termometro'];
    const set = { items: [
        { question: 'Prima?', options, correctIndex: 0 },
        { question: 'Seconda?', options, correct: 'Termometro' },
        { question: 'Preferenza?', options },
        { question: 'Soluzione errata?', options, correct: '2 litri', modalitaCartoncini: 'quiz' }
    ] };
    const doc = editor.docFromSet(set);
    doc.items = editor.setField(doc.items, 0, 'modalitaCartoncini', 'sondaggio');
    doc.items = editor.setField(doc.items, 2, 'modalitaCartoncini', 'sondaggio');
    const salvato = editor.applyToSet(set, doc);
    assert.deepEqual(domandeDelSet(salvato, editor).map(d => [d.modalita, d.soluzione]), [
        ['sondaggio', undefined], ['quiz', 'D'], ['sondaggio', undefined]]);
    assert.equal(editor.validateDoc(doc).filter(e => e.code === 'no-correct').length, 1);
    assert.equal(domandeDelSet(set, editor)[0].soluzione, 'A');
    assert.equal(domandeDelSet({ items:[{ q:'Quale?', options, correct:'C' }] }, editor)[0].soluzione, 'C');
    const storico = { items: [{ q: 'Strumento?', a1: 'Lente', a2: 'Microscopio', a3: 'Bilancia', a4: 'Termometro', correct: 2 }] };
    assert.equal(domandeDelSet(storico, editor)[0].soluzione, 'B');
    const storicoDoc = editor.docFromSet(storico);
    storicoDoc.items = editor.setField(storicoDoc.items, 0, 'modalitaCartoncini', 'sondaggio');
    assert.equal(domandeDelSet(editor.applyToSet(storico, storicoDoc), editor)[0].modalita, 'sondaggio');
    const senzaChiave = { items:[{ ...storico.items[0], correct:'' }] };
    assert.equal(domandeDelSet(editor.applyToSet(senzaChiave, editor.docFromSet(senzaChiave)), editor)[0].modalita, 'sondaggio');
});

test('l’attivazione del materiale conserva quiz, sondaggi e soluzioni dopo salvataggio e riapertura', () => {
    const editor = require('../public/js/mappai-docedit-core.js');
    const { domandeDelSet } = require('../public/quiz-cartoncini/sondaggio.js');
    const options = ['Uno', 'Due', 'Tre', 'Quattro'];
    const originale = { items: [
        { question:'Quanti?', options, correctIndex:1 },
        { question:'Che cosa preferisci?', options, correctIndex:2, modalitaCartoncini:'sondaggio' }
    ] };
    const domande = domandeDelSet(originale, editor);
    assert.deepEqual(domande.map(d => [d.modalita, d.soluzione]), [['quiz','B'],['sondaggio',undefined]]);
    const doc = editor.docFromSet(originale);
    const spento = editor.applyToSet(originale, {...doc,cartonciniAttivi:false});
    assert.deepEqual(domandeDelSet(spento, editor), []);
    const riaperto = editor.docFromSet(JSON.parse(JSON.stringify(spento)));
    assert.equal(riaperto.cartonciniAttivi,false);
    assert.deepEqual(riaperto.items.map(q=>q.correctIndex),[1,2]);
    assert.equal(riaperto.items[1].modalitaCartoncini,'sondaggio');
    const acceso = editor.applyToSet(spento, {...riaperto,cartonciniAttivi:true});
    assert.deepEqual(domandeDelSet(acceso, editor), domande);
});

test('attività mista dopo la riapertura: punti 1, 0 e risposta assente, poi più scelte senza punti', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mappai-punti-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const registro = new Registro(dir);
    const singola = { testo: 'Quale?', opzioni: [...'ABCD'], modalita: 'quiz', soluzione: 'A' };
    const sondaggio = { testo: 'Quali?', opzioni: [...'ABCD'], modalita: 'sondaggio' };
    const quiz = { classeId:'4a', classe:'4A', materia:'Scienze', progetto:'Laboratorio', titolo:'Attività mista',
        allievi:['Ada','Leo','Eva'], domande:[singola, sondaggio] };
    assert.throws(() => registro.crea({ ...quiz, domande:[{ ...singola, soluzione:null }] }));
    const r = registro.crea(quiz, [12,17,22]);
    const primo = new Sondaggio([], singola);
    primo.apri(); stabile(primo, inquadra([[12,'A']]), 0); primo.chiudi();
    registro.salva(r, { ...r.stato, indice:1, giri:[primo.salvaGiri(), []] });
    const ripresa = new Registro(dir).leggi(r.id);
    const recupero = new Sondaggio(ripresa.stato.giri[0], ripresa.quiz.domande[0]);
    recupero.apri(); stabile(recupero, inquadra([[12,'C'],[17,'B']]), 500); recupero.chiudi();
    const poll = new Sondaggio([], sondaggio);
    poll.apri(); stabile(poll, inquadra([[12,'A'],[17,'B']]), 1000); poll.chiudi();
    poll.apri(); stabile(poll, inquadra([[12,'C']]), 2000); poll.chiudi();
    registro.salva(ripresa, { ...ripresa.stato, giri:[recupero.salvaGiri(), poll.salvaGiri()] });
    assert.throws(() => registro.salva(ripresa, { ...ripresa.stato, giri:[poll.salvaGiri(), []] }), /una sola risposta/);
    singola.soluzione = 'D';
    const finale = new Registro(dir).leggi(r.id);
    const punti = riepilogo(finale, 0);
    assert.deepEqual(punti.righe.map(r => [r.nome, r.risposte, r.punti]), [['Ada','A',1], ['Leo','B',0], ['Eva','',null]]);
    assert.deepEqual(punti.totali, { A:1, B:1, C:0, D:0 });
    const conteggi = riepilogo(finale, 1);
    assert.deepEqual(conteggi.totali, { A:1, B:1, C:1, D:0 });
    assert.equal(conteggi.righe.some(r => 'punti' in r), false);
});

test('tutti i 30 cartoncini stampati danno numero e lettera corretti nei quattro versi', () => {
    for (let n = 1; n <= 30; n++) for (const lettera of 'ABCD') {
        assert.deepEqual(inquadra([[n, lettera]]).map(leggi), [{ scheda: n, lettera }]);
    }
});

test('Risultati cartoncini conserva i dettagli del docente e apre solo la finestra della classe', async () => {
    const vm = require('node:vm');
    const fonte = fs.readFileSync(path.join(__dirname, '../public/quiz-cartoncini/dashboard.js'), 'utf8');
    const quiz = { classe:'4A', materia:'Scienze', titolo:'Strumenti', allievi:['Ada','Leo','Eva'], domande:[
        { testo:'Quale?', opzioni:['Neve','Pioggia'], modalita:'quiz', soluzione:'A' },
        { testo:'Quali?', opzioni:[...'ABCD'] }] };
    const stato = { schede:[12,17,22], giri:[[[[12,'A'],[17,'B']]], [[[12,'A']],[[12,'C']]]] };
    const classe = { id:'4a', name:'4A' };
    const data = Date.parse('2026-12-20T19:25:47Z');
    let pannello, vista, dettaglio, chiudi;
    let pdfHtml, pdfScaricati = 0, errorePdf = false, notifica;
    const render = schema => { vista = schema; };
    let aggiornaDiretta, proiettata, ferma = 0;
    const window = { MappAIStatisticheCartoncini: {
            segui(_r, aggiorna) { aggiornaDiretta = aggiorna; return () => ferma++; },
            proietta(r) { proiettata = r; }
        }, MappAIClasses:{ list:()=>[classe], get:()=>classe, disciplineChoices:()=>['Scienze'] },
        electronAPI:{ raccolteCartoncini:async()=>[{ id:'1', data, classeId:'4a', classe:'4A', materia:'Scienze' }],
            risultatiCartoncini:async()=>({ quiz, stato, data }),
            htmlToPdf:async ({ html }) => {
                pdfHtml = html;
                assert.ok(vista.azioni.find(a => a.id === 'esporta-pdf').spento);
                return errorePdf ? { ok:false, error:'Esportazione interrotta' } : { ok:true, base64:'JVBERi0=' };
            } },
        MappAIReportPunteggiCartoncini:require('../public/quiz-cartoncini/report-punteggi.js'),
        MappAINomePdf:{ async scarica(nome, base64) {
            assert.match(nome, /^Strumenti - Punti - \d{4}-\d{2}-\d{2}/);
            assert.equal(base64, 'JVBERi0=');
            pdfScaricati++;
            return { ok:true, nome:nome + '.pdf' };
        } },
        showToast(testo, tipo) { notifica = { testo, tipo }; },
        MappAIModal:{ open(schema) {
            if (!schema.suApertura) { dettaglio = schema.tabella; return; }
            pannello = schema;
            return new Promise(resolve => { chiudi = resolve; });
        } } };
    vm.runInNewContext(fonte, { window, Cartoncini:require('../public/quiz-cartoncini/sondaggio.js'), document:{ documentElement:{lang:'it'} } });
    async function apri() {
        const fine = window.MappAIRisultatiCartoncini.apri(classe, 'Scienze');
        await pannello.suApertura(null, render);
        return { fine };
    }
    function celle() { return Array.from(vista.tabelle[1].righe, r => Array.from(r.celle)); }
    const prima = await apri();
    assert.ok(vista.azioni.some(a => a.id === 'esporta-pdf'), 'Export dei punteggi in Risultati cartoncini');
    assert.deepEqual(Array.from(vista.azioni, a => a.etichetta).filter(t => /[Cc]lasse|dashboard|proietta/i.test(t)),
        ['Apri finestra della classe']);
    assert.deepEqual(Array.from(vista.tabelle[0].colonne), ['A · Neve', 'B · Pioggia']);
    assert.deepEqual(Array.from(vista.tabelle[0].righe[0]), ['1', '1']);
    assert.equal(vista.tabelle[1].colonne.at(-1), 'Punti');
    assert.deepEqual(celle().map(r => r.at(-1)), ['1','0','—']);
    await pannello.suAzione({azione:'allievo:1'}, null, render);
    assert.equal(dettaglio.righe[0].at(-1),'0');
    assert.equal(dettaglio.righe[1].at(-1),'');
    aggiornaDiretta({ quiz, stato: { ...stato, indice: 1 }, data });
    assert.equal(vista.tabelle[1].colonne.includes('Punti'), false);
    await pannello.suAzione({azione:'esporta-pdf'}, null, render);
    assert.equal(pdfScaricati, 1, 'L’export valuta la raccolta anche se è selezionata una domanda di sondaggio');
    assert.match(pdfHtml, /<h1>Strumenti<\/h1>/);
    assert.match(pdfHtml, /<th scope="row">Ada<\/th><td>12<\/td>\s+<td class="punteggio">1 \/ 1<\/td><td>0<\/td>/);
    assert.match(pdfHtml, /<th scope="row">Eva<\/th><td>22<\/td>\s+<td class="punteggio">0 \/ 1<\/td><td>1<\/td>/);
    assert.equal(notifica.tipo, 'success');
    errorePdf = true;
    await pannello.suAzione({azione:'esporta-pdf'}, null, render);
    assert.equal(pdfScaricati, 1);
    assert.equal(notifica.tipo, 'warning');
    assert.equal(vista.azioni.find(a => a.id === 'esporta-pdf').spento, false);
    pannello.suAzione({azione:'proietta'}, null, render);
    assert.equal(proiettata.stato.indice, 1);
    pannello.suAzione({azione:'__campo', campo:'domanda', valori:{domanda:'1'}}, null, render);
    aggiornaDiretta({ quiz, stato: { ...stato, indice: 0 } });
    assert.equal(vista.tabelle[1].colonne.includes('Punti'), false);
    assert.deepEqual(Array.from(vista.tabelle[0].righe[0]),['1','0','1','0']);
    pannello.suAzione({azione:'__campo', campo:'combinazione', valori:{combinazione:'A · C'}}, null, render);
    assert.deepEqual(celle().map(r => r[2]), ['A · C']);
    chiudi(); await prima.fine;
    assert.equal(ferma, 1);
    quiz.domande.shift(); stato.giri.shift();
    const storica = await apri();
    assert.ok(!vista.azioni.some(a => a.id === 'esporta-pdf'));
    await pannello.suAzione({azione:'allievo:0'}, null, render);
    assert.equal(dettaglio.colonne.includes('Punti'),false);
    assert.equal(dettaglio.righe[0].length,2);
    chiudi(); await storica.fine;
});
test('il report dei punteggi distingue mancate risposte, giri di recupero e sondaggi', () => {
    const report = require('../public/quiz-cartoncini/report-punteggi.js');
    const raccolta = { data:Date.parse('2026-12-20T19:25:47Z'),
        quiz:{ titolo:'Acqua & nuvole <1>', classe:'1A', materia:'Scienze', allievi:['Anna <1>', 'Sami', 'Lia'],
            domande:[{ modalita:'quiz', opzioni:['A','B'], soluzione:'A' },
                { modalita:'quiz', opzioni:['A','B'], soluzione:'B' },
                { modalita:'sondaggio', opzioni:['A','B'] }] },
        stato:{ schede:[1,2,null], giri:[[[[1,'A']], [[2,'B'],[9,'A']]], [[[2,'B']]], [[[1,'B'],[2,'A']]]] } };
    assert.deepEqual(report.calcola(raccolta), { valutate:2, righe:[
        { nome:'Anna <1>', scheda:1, punteggio:1, mancanti:1 },
        { nome:'Sami', scheda:2, punteggio:1, mancanti:0 },
        { nome:'Lia', scheda:null, punteggio:0, mancanti:2 }
    ] });
    const pdf = report.prepara(raccolta);
    assert.match(pdf.html, /<h1>Acqua &amp; nuvole &lt;1&gt;<\/h1>/);
    assert.match(pdf.html, /<th scope="row">Anna &lt;1&gt;<\/th>/);
    assert.doesNotMatch(pdf.html, /Scheda non assegnata|<td>09<\/td>/);
    const seconda = report.prepara({ ...raccolta, data:raccolta.data + 60_000 });
    assert.notEqual(seconda.nome, pdf.nome, 'Raccolte omonime si distinguono per data e ora');
    assert.doesNotMatch(pdf.html, /<script\b/i);
});
test('diretta locale: recupera dopo errore, ignora versioni identiche e letture concluse dopo la chiusura', async () => {
    const vm = require('node:vm');
    let prossimo, leggi;
    const clock = { setTimeout(fn) { prossimo = fn; return 1; }, clearTimeout() { prossimo = null; } };
    const window = { electronAPI: { risultatiCartoncini(id) { assert.equal(id, 'scelta'); return leggi(); } } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/quiz-cartoncini/statistiche.js'), 'utf8'), { window });
    const visti = [], errori = [];
    const ferma = window.MappAIStatisticheCartoncini.segui({id:'scelta',versione:4},
        r => visti.push(r.versione), e => errori.push(e), clock);
    leggi = async () => { throw Error('registro occupato'); };
    await prossimo();
    for (const versione of [4,5,5]) { leggi = async () => ({versione}); await prossimo(); }
    let risolvi;
    leggi = () => new Promise(resolve => { risolvi = resolve; });
    const pendente = prossimo();
    ferma(); risolvi({versione:6}); await pendente;
    assert.deepEqual(visti,[5]);
    assert.deepEqual(errori,[true,false,false,false]);
    assert.equal(prossimo, null);
});
test('12 A e 17 B, poi soltanto 12 C: pausa, giro vuoto e ripasso non alterano i totali', () => {
    const voto = new Sondaggio(), primo = inquadra([[12, 'A'], [17, 'B']]), secondo = inquadra([[12, 'C']]);
    voto.apri(); stabile(voto, primo, 0);
    assert.equal(voto.giri[0].size, 2);
    stabile(voto, secondo, 500);
    voto.chiudi(); stabile(voto, secondo, 1000);
    assert.deepEqual(voto.risultati().totali, { A: 1, B: 1, C: 0, D: 0 });
    voto.apri(); stabile(voto, secondo, 1500); stabile(voto, secondo, 2000); voto.chiudi();
    assert.equal(voto.giri[1].size, 1);
    voto.apri(); stabile(voto, secondo, 2500); voto.chiudi();
    voto.apri(); voto.chiudi();
    const { scelte, totali } = voto.risultati();
    assert.deepEqual([...scelte.get(12)], ['A','C']);
    assert.deepEqual([...scelte.get(17)], ['B']);
    assert.deepEqual(totali, { A: 1, B: 1, C: 1, D: 0 });
});
test('letture isolate, diagonali, duplicate o interrotte attendono una posa stabile', () => {
    const voto = new Sondaggio(), [m] = inquadra([[12, 'A']]);
    voto.apri();
    const diagonale = { ...m, corners: [{x:50,y:0},{x:100,y:50},{x:50,y:100},{x:0,y:50}] };
    stabile(voto, [diagonale], 0);
    stabile(voto, [m, m], 500);
    voto.osserva([m], 1000); voto.osserva([m], 1100); voto.osserva([], 1200); voto.osserva([m], 1300);
    voto.osserva([m], 2200); voto.osserva([m], 2300);
    assert.equal(voto.giri[0].size, 0);
    voto.osserva([m], 2400);
    assert.equal(voto.giri[0].get(12), 'A');
});
