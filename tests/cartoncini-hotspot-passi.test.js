'use strict';
// node_modules/.bin/electron tests/cartoncini-hotspot-passi.test.js
// Due finestre isolate, pagina mobile servita dalla memoria e webcam simulate.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const dir = path.join(__dirname,'../public/quiz-cartoncini');
const { connessioniHotspot, webcamIntegrata } = require(path.join(dir,'hotspot-desktop.js'));
const linkLocale = { ip:'169.254.151.168', nome:'en11', prefisso:16 };
const iphone = { ip:'172.20.10.4', nome:'en0', prefisso:28 };

if (!process.versions.electron) {
    const test = require('node:test');
    test('Guida · nasconde gli indirizzi autoassegnati e ordina le connessioni possibili', () => {
        assert.deepEqual(connessioniHotspot([linkLocale],'iphone'), []);
        const altre = [{nome:'utun3',ip:'10.0.1.5',prefisso:24},{nome:'Wi-Fi',ip:'192.168.2.1',prefisso:24}];
        const reti = [linkLocale,...altre,iphone];
        const scelta = connessioniHotspot(reti,'iphone');
        assert.deepEqual(scelta.map(x => x.rete),[iphone,altre[1],altre[0]]);
        assert.match(scelta[0].tipo,/Probabile/);
        assert.equal(connessioniHotspot(reti,'android')[0].tipo,'Wi-Fi');
    });
    test('Guida · preferisce la webcam integrata alla continuità e a quella virtuale', () => {
        const altre = [{label:'iPhone'},{label:'Camo Camera'},{label:'Virtual FaceTime'}];
        for (const label of ['Fotocamera di MacBook Air','FaceTime HD','Integrated Webcam','Built-in Camera']) {
            assert.equal(webcamIntegrata([...altre, {label}]).label, label);
        }
        assert.equal(webcamIntegrata(altre), undefined);
    });
} else {
    const { app } = require('electron');
    app.disableHardwareAcceleration();
    app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mappai-guida-test-')));
    setTimeout(() => app.exit(2), 75000);
    app.whenReady().then(prova).then(() => app.exit(0), e => {
        // Non riportare nei log gli inviti generati durante la prova.
        console.error(e.message.split('MC1.')[0], e.stack.split('\n').filter(l => l.includes('cartoncini-hotspot-passi.test.js:')).slice(-3));
        app.exit(1);
    });
}

async function attendi(condizione, fase) {
    for (let i = 0; i < 240; i++) {
        if (await condizione()) return;
        await new Promise(ok => setTimeout(ok,60));
    }
    throw Error('Attesa scaduta · ' + fase);
}

async function leggiQR(wc,id) {
    const jsQR = require(path.join(dir,'../js/vendor/jsqr/jsQR.js'));
    const png = await wc.executeJavaScript('document.getElementById("' + id + '").toDataURL()');
    const img = require('electron').nativeImage.createFromDataURL(png);
    const {width,height} = img.getSize();
    // Il canvas è monocromatico, quindi la disposizione dei canali è irrilevante.
    const valore = jsQR(new Uint8ClampedArray(img.toBitmap()),width,height)?.data;
    assert.ok(valore, 'QR leggibile · ' + id);
    return valore;
}

async function prova() {
    const { BrowserWindow } = require('electron');
    const win = new BrowserWindow({ show:false, width:1120, height:820, useContentSize:true,
        webPreferences:{preload:path.join(dir,'preload.cjs'), sandbox:true, contextIsolation:true, backgroundThrottling:false} });
    const wc = win.webContents;
    wc.session.setPermissionRequestHandler((_, __, done) => done(false));
    wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']}, (_,done) => done({cancel:true}));
    let reti = [], scelta, richieste = 0, destinazione;
    wc.setWindowOpenHandler(({url}) => { destinazione = url; return {action:'deny'}; });
    wc.ipc.handle('cartoncini-hotspot-reti', () => { richieste++; return reti; });
    wc.ipc.handle('cartoncini-dispositivi', (_,dati) => { scelta = dati; return true; });
    wc.ipc.on('cartoncini-salva', evento => { evento.returnValue = {ok:true}; });
    const run = fn => wc.executeJavaScript('(' + fn.toString() + ')()');
    const azione = (id, valore) => wc.executeJavaScript('window.azione('+JSON.stringify(id)+','+JSON.stringify(valore)+')');
    const vede = id => wc.executeJavaScript('document.getElementById("'+id+'").checkVisibility()');
    const messaggio = () => run(() => document.getElementById('stato-hotspot').textContent);
    const quiz = { classe:'Prova', materia:'Prova', progetto:'Prova', titolo:'Prova', allievi:['Test'],
        domande:[{testo:'Domanda di prova', modalita:'quiz', soluzione:'A',opzioni:['Prima','Seconda']}] };
    await win.loadFile(path.join(dir,'index.html'));
    wc.send('scanner-quiz',{quiz,stato:{schede:[1],giri:[[]],indice:0},alternative:[],banco:false,provaBrowser:false});
    await run(() => {
        window.azione = (id,v) => {
            const el = document.getElementById(id);
            if (!el.checkVisibility() || el.disabled || el.closest('[inert]')) throw Error('Fuori sequenza · ' + id);
            if (v === undefined) el.click();
            else { el.value = v; el.dispatchEvent(new Event('change')); }
        };
        navigator.mediaDevices.enumerateDevices = async () => [
            {kind:'videoinput',deviceId:'cell',label:'iPhone'},
            {kind:'videoinput',deviceId:'mac',label:'Fotocamera di MacBook Air (0000:0001)'}
        ];
        const avvia = window.setTimeout;
        window.setTimeout = (fn,ms,...args) => {
            if (ms > 550000 && ms <= 600000) window.scadenza = fn;
            if (ms === 15000) window.attesaCamera = fn;
            return avvia(fn,ms,...args);
        };
    });
    assert.ok(!await vede('apri-guida'), 'Nessun comando di abbinamento con la fotocamera di sistema');
    await azione('sorgente','hotspot');
    assert.ok(await vede('guida-telefono'));
    assert.ok(!await vede('leggi-hotspot') && !await vede('qr-hotspot'));
    await azione('guida-computer','mac');
    await azione('guida-telefono','iphone');
    await attendi(() => scelta?.telefono === 'iphone','preferenze');
    assert.deepEqual(scelta,{computer:'mac',telefono:'iphone'});
    assert.ok(await vede('guida-instant'));
    if (process.platform === 'darwin') {
        await azione('guida-wifi');
        await attendi(() => !!destinazione,'comando Wi-Fi');
        assert.equal(destinazione,require(path.join(dir,'guida-smartphone.js')).wifi);
    }
    await azione('guida-cambia');
    assert.ok(await vede('guida-manuale'));
    await azione('guida-telefono','android');
    assert.ok(!await vede('guida-cambia') && await vede('guida-manuale'));
    await azione('guida-telefono','iphone');
    await attendi(() => run(() => document.fonts.ready.then(() => true)),'font');
    for (const width of [320,390,560,1120]) {
        win.setContentSize(width, width === 560 ? 480 : 810);
        await run(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok(true)))));
        const diff = await run(() => ['guida-smartphone','guida-corpo'].map(id => {
            const el = document.getElementById(id);
            return el.scrollWidth - el.clientWidth;
        }));
        assert.deepEqual(diff,[0,0],'Larghezza ' + width);
        if (process.env.MAPPAI_PROVE_LIM) fs.writeFileSync(path.join(process.env.MAPPAI_PROVE_LIM,'Guida-'+width+'.png'),
            (await wc.capturePage()).resize({width}).toPNG());
    }
    await azione('prepara-hotspot');
    assert.equal(await leggiQR(wc,'qr-hotspot'),'https://insegnai.ch/cartoncini/');
    assert.equal(richieste,0);
    await azione('guida-pronto');
    const attesa = Promise.withResolvers();
    reti = attesa.promise;
    await azione('abbina-hotspot');
    await attendi(() => richieste === 1,'richiesta reti');
    await azione('guida-annulla');
    assert.equal(await run(() => document.getElementById('apri-guida').innerText), 'Collega telefono');
    await azione('apri-guida');
    attesa.resolve([iphone, {nome:'rete',ip:'10.0.0.2',prefisso:24}]);
    await run(() => new Promise(ok => requestAnimationFrame(() => ok(true))));
    assert.equal(await vede('rete-hotspot'),false,'Ignora gli esiti del tentativo annullato');
    reti = [];
    await azione('abbina-hotspot');
    await attendi(async () => (await messaggio()).includes('Nessuna connessione'),'nessuna rete');
    assert.equal(await vede('qr-hotspot'),false);
    reti = [iphone,linkLocale,{nome:'Ethernet',ip:'10.20.30.10',prefisso:24}];
    await azione('abbina-hotspot');
    await attendi(() => vede('rete-hotspot'),'due reti');
    assert.deepEqual(await run(() => Array.from(document.getElementById('rete-hotspot').options,o=>o.text)),
        ['1 · Probabile hotspot iPhone','2 · Cavo di rete']);
    await azione('guida-annulla');
    await azione('apri-guida');
    assert.equal(await vede('rete-hotspot'),false);
    console.log('OK · dispositivi, alternative, 4 larghezze, QR offline, reti e annullamento');

    const reale = connessioniHotspot(require(path.join(dir,'rete-locale.cjs')).retiHotspot(),'iphone')[0]?.rete;
    assert.ok(reale,'Per la prova WebRTC serve una rete locale attiva.');
    reti = [linkLocale,reale];
    const invito = async () => {
        await azione('abbina-hotspot');
        await attendi(() => vede('guida-ho-qr'),'invito · ' + await messaggio());
        assert.ok(!await vede('leggi-hotspot'));
        return new URL(await leggiQR(wc,'qr-hotspot'));
    };
    const primo = await invito();
    await run(() => window.scadenza());
    assert.match(await messaggio(),/scaduto/);
    const secondo = await invito();
    assert.ok(primo.hash !== secondo.hash && secondo.hash.startsWith('#MC1.'));
    await azione('guida-ho-qr');
    await attendi(() => run(() => document.getElementById('webcam-hotspot').value === 'mac'),'webcam integrata');
    assert.ok(!await vede('qr-hotspot'));
    await run(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Test','NotAllowedError'); }; });
    await azione('leggi-hotspot');
    await attendi(async () => (await messaggio()).includes('Consenti'),'permesso negato');
    await azione('torna-hotspot');
    assert.ok(await leggiQR(wc,'qr-hotspot') === secondo.href);
    await azione('guida-ho-qr');
    await run(() => {
        navigator.mediaDevices.getUserMedia = () => new Promise(ok => { window.consenti = ok; });
    });
    await azione('leggi-hotspot');
    await attendi(() => run(() => !!window.consenti),'richiesta webcam');
    await run(() => window.attesaCamera());
    assert.match(await messaggio(),/non si è avviata/);
    await azione('torna-hotspot');
    assert.ok(await run(async () => {
        const stream = document.createElement('canvas').captureStream();
        window.consenti(stream);
        await new Promise(ok => setTimeout(ok,20));
        return stream.getTracks()[0].readyState === 'ended';
    }));
    console.log('OK · invito reale, scadenza e rinnovo, webcam integrata, permesso negato e ritorno durante la richiesta');
    await azione('guida-ho-qr');
    const telefono = await apriTelefono(secondo);
    const conferma = await leggiQR(telefono,'conferma');
    await wc.executeJavaScript('window.codiceProva = ' + JSON.stringify(conferma) + ';true');
    await run(() => {
        navigator.mediaDevices.getUserMedia = async vincoli => {
            if (vincoli.video.deviceId.exact !== 'mac') throw Error('Webcam errata');
            const c = document.createElement('canvas');
            SegnaleHotspot.disegna(c,window.codiceProva);
            const stream = c.captureStream(6);
            window.webcamProva = stream.getVideoTracks()[0];
            return stream;
        };
    });
    await azione('leggi-hotspot');
    await attendi(() => vede('hotspot'),'video dal telefono');
    assert.ok(await run(() => !document.getElementById('guida-smartphone').open &&
        window.webcamProva.readyState === 'ended' && !document.getElementById('comando').disabled &&
        document.getElementById('video').videoWidth > 0));
    await attendi(() => telefono.executeJavaScript(`document.querySelector('#video').checkVisibility() &&
        !document.querySelector('#vota').disabled && document.querySelector('#conferma').hidden`),'comandi in diretta');
    await telefono.executeJavaScript('document.getElementById("vota").click()');
    await attendi(() => telefono.executeJavaScript(`document.querySelector('#stato').textContent === 'Inquadra i cartoncini.' &&
        document.querySelector('#vota').textContent === 'Chiudi giro'`),'giro aperto dal telefono');
    await telefono.executeJavaScript('document.getElementById("fine").click()');
    assert.ok(await telefono.executeJavaScript(`document.querySelector('#titolo').textContent === 'Fotocamera scollegata' &&
        !document.querySelector('#video').srcObject && !document.querySelector('#giro').textContent`));
    await attendi(() => vede('apri-guida'),'scollegamento dal telefono');
    assert.ok(await vede('apri-guida') && !await vede('hotspot'));
    assert.ok(await run(() => document.getElementById('comando').disabled));
    console.log('OK · conferma via QR, anteprima WebRTC, webcam rilasciata, primo giro disponibile e scollegamento');
}

async function apriTelefono(invito) {
    const { BrowserWindow } = require('electron');
    const win = new BrowserWindow({show:false, width:390, height:750, useContentSize:true, webPreferences:{
        partition:'telefono-prova', sandbox:true, contextIsolation:true, backgroundThrottling:false
    }});
    const wc = win.webContents;
    wc.session.setPermissionRequestHandler((_, __, done) => done(false));
    const file = { 'index.html':'hotspot/index.html', 'segnale.js':'hotspot/segnale.js',
        'Atkinson-Regular.ttf':'../fonts/Atkinson-Regular.ttf', 'Atkinson-Bold.ttf':'../fonts/Atkinson-Bold.ttf',
        'mobile.js':'hotspot/mobile.js', 'qrcode.js':'../js/vendor/qrcode-generator.js',
        'rtc.js':'rtc.js', 'hotspot.css':'hotspot/hotspot.css', 'ui.css':'../css/mappai-ui.css','telefono.css':'telefono.css' };
    wc.session.protocol.handle('https', req => {
        const nome = path.basename(new URL(req.url).pathname);
        if (!Object.hasOwn(file,nome)) return new Response('',{status:404});
        const tipo = nome.endsWith('.js') ? 'text/javascript' : nome.endsWith('.css') ? 'text/css' :
            nome.endsWith('.ttf') ? 'font/ttf' : 'text/html';
        return new Response(fs.readFileSync(path.join(dir,file[nome])),{headers:{'Content-Type':tipo}});
    });
    await wc.loadURL('https://telefono.invalid/cartoncini/index.html' + invito.hash);
    await attendi(() => wc.executeJavaScript('!document.getElementById("avvia").hidden'),'pagina mobile');
    assert.ok(await wc.executeJavaScript(`document.fonts.ready.then(() => {
        const stile = s => getComputedStyle(document.querySelector(s));
        return [...document.fonts].filter(f => f.family.includes('Atkinson Hyperlegible Next') && f.status === 'loaded').length === 2 &&
            stile('body').backgroundColor === 'rgb(255, 255, 255)' && stile('main').backgroundColor === 'rgb(241, 244, 248)' &&
            stile('.istruzioni').backgroundColor === 'rgb(255, 255, 255)' && parseFloat(stile('.istruzioni').borderRadius) > 0 &&
            document.querySelector('#avvia').offsetHeight >= 44 && document.querySelector('#passi-offline').hidden;
    })`),'Aspetto della pagina di attivazione');
    await wc.executeJavaScript(`(() => {
        navigator.mediaDevices.getUserMedia = async () => {
            const c = document.createElement('canvas');
            c.width = 640; c.height = 360;
            const ctx = c.getContext('2d');
            setInterval(() => ctx.fillRect(0,0,c.width,c.height), 80);
            return c.captureStream(10);
        };
        document.getElementById('avvia').click();
    })()`);
    await attendi(() => wc.executeJavaScript('!document.getElementById("conferma").hidden'),'QR del telefono');
    for (const [width,height] of [[320,568],[844,390],[390,750]]) {
        win.setContentSize(width,height);
        assert.ok(await wc.executeJavaScript(`new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => {
            const qr = document.querySelector('#conferma').getBoundingClientRect();
            ok(document.documentElement.scrollWidth <= innerWidth && qr.left >= 0 && qr.right <= innerWidth &&
                qr.width >= 200 && Math.abs(qr.width - qr.height) < 1 && qr.bottom <= innerHeight &&
                !document.querySelector('#video').checkVisibility());
        })))`),'QR intero e anteprima nascosta a ' + width + ' px');
    }
    return wc;
}
