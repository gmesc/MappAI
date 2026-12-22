'use strict';

// Dalla radice: node_modules/.bin/electron tests/restyle-cartoncini.test.js
// La telecamera è un canvas locale. L'IPC di salvataggio scrive solo in memoria.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '../public/quiz-cartoncini');

if (!process.versions.electron) {
    require('node:test')('Cartoncini · la gestione usa i token del prodotto e conserva le etichette delle azioni', () => {
        const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
        assert.match(html, /css\/mappai-modal-tokens\.css/);
        assert.doesNotMatch(html, /output\/visualizzazioni/);
        for (const id of ['camera', 'comando']) {
            const tag = html.match(new RegExp('<button [^>]*id="' + id + '"[^>]*>([\\s\\S]*?)</button>'));
            assert.match(tag[1], /<span>[^<]+<\/span>/);
        }
    });
} else {
    const { app, BrowserWindow, ipcMain } = require('electron');
    app.disableHardwareAcceleration();
    app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'regia-cartoncini-')));
    setTimeout(() => app.exit(2), 60000);
    app.whenReady().then(async () => {
        const win = new BrowserWindow({
            show: false, useContentSize: true,
            webPreferences: { preload: path.join(dir, 'preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false }
        });
        const wc = win.webContents;
        wc.session.setPermissionRequestHandler((_, __, done) => done(false));
        wc.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }));
        let saved;
        const regia = [];
        let aperture = 0;
        ipcMain.handle('cartoncini-apri-classe', () => { aperture++; return true; });
        ipcMain.on('cartoncini-regia-scanner', (_, vista) => regia.push(vista));
        ipcMain.handle('cartoncini-hotspot-reti', () => []);
        ipcMain.handle('cartoncini-dispositivi', () => true);
        ipcMain.on('cartoncini-salva', (event, stato) => { saved = stato; event.returnValue = { ok: true }; });
        const run = fn => wc.executeJavaScript('(' + fn.toString() + ')()');
        await win.loadFile(path.join(dir, 'index.html'));
        const schede = [12, 13, 14, 15, 16, 17];
        const item = { testo: 'Cosa succede all’acqua?', modalita: 'quiz', soluzione: 'A', opzioni: ['Evapora', 'Gela', 'Condensa', 'Altro'] };
        const quiz = { classe: '2B', materia: 'Scienze', titolo: 'Gli stati', progetto: 'Acqua',
            allievi: ['Ada', 'Carlo', 'Leo', 'Anna', 'Iris', 'Eva'],
            domande: [item, { ...item, testo: 'Quali sono le trasformazioni che si possono osservare durante il ciclo dell’acqua?' }] };
        const giri = [12, 13, 14, 15].map(n => [[n, 'A']]);
        wc.send('scanner-quiz', { quiz, stato: { indice: 0, schede, giri: [giri, []] }, alternative: [], banco: false, provaBrowser: false });
        const larghezze = [1440, 1137, 1120, 974, 931, 930, 833, 832, 794, 741, 740, 700, 680, 560, 501, 500, 390, 320];
        for (const width of larghezze) {
            win.setContentSize(width, 810);
            const view = await run(async () => {
                const el = id => document.getElementById(id);
                await document.fonts.ready;
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const menu = el('domande');
                const titolo = el('titolo-camera').getBoundingClientRect();
                const comando = el('camera').getBoundingClientRect();
                const video = el('video').getBoundingClientRect();
                const intestazione = el('titolo-proiezione').getBoundingClientRect();
                const grafico = el('qc-grafico').closest('label').getBoundingClientRect();
                const etichettaTimer = el('qc-timer').closest('label').getBoundingClientRect();
                const timer = el('qc-timer').getBoundingClientRect();
                const finestra = el('qc-classe');
                const rect = finestra.getBoundingClientRect();
                return {
                    width: innerWidth, guidaNascosta: !el('apri-guida').checkVisibility(),
                    selected: menu.querySelector('selectedcontent')?.textContent, color: getComputedStyle(menu).backgroundColor,
                    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    panel: getComputedStyle(el('titolo-camera').closest('section')).backgroundColor,
                    proiezione: el('qc-proiezione').offsetHeight,
                    finestra: finestra.textContent.trim(),
                    iconaFinestra: finestra.querySelector('svg')?.checkVisibility(),
                    titoloLibero: intestazione.bottom < Math.min(grafico.top, etichettaTimer.top),
                    sotto: rect.top > Math.max(grafico.bottom, timer.bottom),
                    allineato: Math.abs(rect.left - timer.left) < 1 && Math.abs(rect.right - timer.right) < 1,
                    stessaAltezza: Math.abs(rect.height - timer.height) < 1,
                    icona: el('camera').querySelector('svg').checkVisibility(),
                    accanto: comando.left > titolo.right && Math.abs(comando.top + comando.height/2 - titolo.top - titolo.height/2) < 1,
                    ordine: video.top > comando.bottom && video.bottom < el('scelta-sorgente').getBoundingClientRect().top,
                    pannelli: ['qc-proiezione','scelta-sorgente','sorgente-sistema'].map(id => el(id).scrollWidth - el(id).clientWidth),
                    giro: el('giro').textContent
                };
            });
            assert.equal(view.width, width);
            assert.ok(view.accanto && view.ordine, 'Titolo, comando e anteprima a ' + width);
            assert.ok(view.icona, 'Icona della fotocamera a ' + width);
            assert.deepEqual(view.pannelli,[0,0,0], 'Pannelli senza eccedenze a ' + width);
            assert.equal(view.finestra, 'Finestra risposte');
            assert.ok(view.titoloLibero, 'Grafico e Timer sotto il titolo a ' + width);
            assert.ok(view.iconaFinestra && view.sotto && view.allineato, 'Pulsante con icona sotto i campi, largo quanto Timer a ' + width);
            assert.ok(view.stessaAltezza, 'Finestra risposte su una riga a ' + width);
            if (width >= 974) assert.ok(view.proiezione <= 155, 'Presentazione compatta a ' + width);
            assert.ok(view.guidaNascosta, 'Fotocamera di sistema senza guida hotspot a ' + width);
            assert.equal(view.overflow, 0);
            assert.equal(view.giro, 'In pausa dopo il giro 4');
            assert.equal(view.selected, item.testo);
            assert.equal(view.color, 'rgb(178, 255, 223)');
            assert.equal(view.panel, 'rgb(241, 244, 248)');
            if (width === 1120) await acquisisci(win, 'Presentazione');
            if ([931, 741, 390].includes(width)) await acquisisci(win, 'Presentazione-' + width);
        }
        assert.equal(saved, undefined);
        const attive = await run(() => Array.from(
            document.querySelectorAll('#qc-proiezione input:checked'), input => input.id));
        assert.deepEqual(attive, ['qc-partecipazione', 'qc-automatica', 'qc-apri-giro'],
            'Spunte di Presentazione attive all’apertura dello scanner');
        const iniziale = { grafico:'barre', fine:0, domanda:0, alternative:false, conteggi:false, partecipazione:true,
            percentuali:false, risultatiFinali:false };
        assert.deepEqual(regia[0], iniziale,
            'Le scelte iniziali raggiungono anche la console dei risultati');
        assert.equal(await run(() => document.getElementById('titolo-proiezione').textContent), 'Presentazione');
        assert.equal(await run(() => document.getElementById('qc-svela-risultati')?.hidden), true,
            'Il comando finale è nascosto durante una domanda precedente');
        assert.doesNotMatch(await run(() => document.body.innerText), /dashboard/i);
        assert.deepEqual(await run(() => ['qc-alternative','qc-partecipazione','qc-conteggi','qc-percentuali','qc-automatica','qc-apri-giro','qc-timer'].map(id => {
            if (!document.getElementById(id)) throw Error('Comando di Presentazione mancante · ' + id);
            const label = document.getElementById(id).closest('label');
            return [...label.childNodes].find(n => n.nodeType === Node.TEXT_NODE).textContent.trim();
        })), ['Mostra risposte','Partecipazione','Conteggi','Percentuali','Successiva a fine giro','Apri giro automaticamente','Timer']);
        assert.equal(await run(() => document.getElementById('qc-apri-giro').disabled), false);
        await run(() => {
            for (const id of ['qc-partecipazione', 'qc-percentuali', 'qc-conteggi', 'qc-alternative']) {
                document.getElementById(id).click();
            }
            const grafico = document.getElementById('qc-grafico');
            grafico.value = 'punti';
            grafico.dispatchEvent(new Event('change'));
            document.getElementById('qc-classe').click();
        });
        assert.equal(aperture, 1);
        win.setContentSize(1120, 810);
        await wc.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
        await acquisisci(win, 'Presentazione-punti');
        assert.deepEqual(regia.slice(-5).map(v => [v.partecipazione, v.percentuali, v.conteggi, v.alternative, v.grafico]),
            [[false,false,false,false,'barre'], [false,true,false,false,'barre'], [false,true,true,false,'barre'],
                [false,true,true,true,'barre'], [false,true,true,true,'punti']]);
        await run(() => {
            for (const id of ['qc-partecipazione', 'qc-percentuali', 'qc-conteggi', 'qc-alternative']) document.getElementById(id).click();
            const grafico = document.getElementById('qc-grafico');
            grafico.value = 'barre';
            grafico.dispatchEvent(new Event('change'));
        });
        assert.deepEqual(regia.at(-1), iniziale);
        const result = await run(async () => {
            const el = id => document.getElementById(id);
            function change(id, value) {
                el(id).value = value;
                el(id).dispatchEvent(new Event('change'));
            }
            function verificaImpostazioni(aperte, fase) {
                for (const id of ['scelta-sorgente','sorgente-sistema']) {
                    if (el(id).open !== aperte) throw Error(id + ' · ' + fase);
                }
                if (!el('camera').checkVisibility() || !el('video').checkVisibility()) throw Error('Anteprima · ' + fase);
                const pulsante = el('camera');
                const acceso = !!el('video').srcObject;
                const azione = acceso ? 'OFF' : 'ON';
                const sfondo = acceso ? 'rgb(220, 38, 38)' : 'rgb(110, 231, 183)';
                if (pulsante.textContent.trim() !== azione || getComputedStyle(pulsante).backgroundColor !== sfondo ||
                    !pulsante.getAttribute('aria-label').includes(acceso ? 'Spegni' : 'Accendi')) throw Error('Comando fotocamera · ' + fase);
            }
            verificaImpostazioni(true, 'inizio');
            el('etichetta-sorgente').click();
            if (el('sorgente').checkVisibility() || !el('camere').checkVisibility()) throw Error('Controlli indipendenti');
            el('etichetta-sorgente').click();
            change('sorgente', 'hotspot');
            if (el('camera').checkVisibility() || !el('guida-smartphone').open || el('leggi-hotspot').checkVisibility()) throw Error('Passo iniziale');
            change('guida-telefono','iphone');
            el('prepara-hotspot').click();
            const qr = el('qr-hotspot');
            if (!qr.checkVisibility() || el('abbina-hotspot').checkVisibility()) throw Error('Preparazione separata');
            el('torna-hotspot').click();
            const closed = !qr.checkVisibility();
            el('guida-annulla').click();
            if (!el('apri-guida').checkVisibility()) throw Error('Riapertura guida hotspot');
            el('apri-guida').click();
            const restored = el('abbina-hotspot').checkVisibility() && el('guida-telefono').value === 'iphone';
            change('sorgente', 'camera');
            if (el('guida-smartphone').open || el('apri-guida').checkVisibility()) throw Error('Guida rimasta aperta');
            verificaImpostazioni(true, 'ritorno dalla webcam QR');
            if (!el('sorgente-sistema').contains(el('camere'))) throw Error('Ripristino fotocamera');
            navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Prova','NotAllowedError'); };
            el('camera').click();
            await Promise.resolve();
            verificaImpostazioni(true, 'accesso negato');
            if (!el('stato-camera').classList.contains('errore')) throw Error('Permesso fotocamera');
            change('domande', '1');
            const menu = el('domande');
            const selected = menu.querySelector('selectedcontent').textContent;
            const excess = menu.scrollWidth - menu.clientWidth;
            const canvas = document.createElement('canvas');
            navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(5);
            el('camera').click();
            canvas.getContext('2d').fillRect(0, 0, 20, 20);
            for (let i = 0; i < 100 && el('comando').disabled; ++i) await new Promise(resolve => setTimeout(resolve, 30));
            verificaImpostazioni(false, 'video attivo');
            el('etichetta-sorgente').click();
            el('etichetta-camera').click();
            verificaImpostazioni(true, 'configurazione prima del giro');
            el('comando').click();
            verificaImpostazioni(false, 'apertura del giro');
            el('etichetta-camera').click();
            if (!el('camere').checkVisibility() || el('sorgente').checkVisibility()) throw Error('Riapertura durante il giro');
            const opened = el('domande').disabled && el('comando').textContent.includes('Chiudi giro 1');
            el('comando').click();
            el('camera').click();
            verificaImpostazioni(true, 'spegnimento');
            return { closed, restored, selected, excess, opened, paused: el('giro').textContent };
        });
        assert.deepEqual(result, { closed: true, restored: true, selected: quiz.domande[1].testo,
            excess: 0, opened: true, paused: 'In pausa dopo il giro 1' });
        assert.deepEqual(saved.giri[0], giri);
        assert.equal(saved.indice, 1);
        console.log('OK · ' + larghezze.length + ' larghezze, proiezioni, controlli richiudibili, QR, cambio domanda, video sintetico e giri precedenti');

        const domande = [1,2,3,4].map(n => ({...item, testo:'Domanda ' + n, opzioni:item.opzioni.slice(0,n), soluzione:'ABCD'[n-1]}));
        const assegnate = [1,2,3,4,5,6];
        const mista = {id:'sequenza', versione:0, quiz:{...quiz,domande}, stato:{indice:0,schede:assegnate,giri:domande.map(()=>[])}, alternative:[], banco:false};
        const registro = { ...mista };
        const lim = await apriProiezione(registro);
        // Riproduci sulla LIM i messaggi effettivi dello scanner, nello stesso
        // ordine del salvataggio, senza selezionare la domanda dal test.
        const titoli = [];
        let aggiornamenti = Promise.resolve();
        function inoltra(_, vista) {
            const stato = saved;
            aggiornamenti = aggiornamenti.then(async () => {
                registro.stato = stato;
                registro.versione++;
                await lim.regia(vista);
                titoli.push([stato.indice, await lim.leggi('document.querySelector("h1").textContent')]);
            });
        }
        ipcMain.on('cartoncini-regia-scanner', inoltra);
        const codici = require('./fixtures/cartoncini/mazzo-30.json').slice(0, assegnate.length);
        async function scansione(apriGiro, secondi = 30) {
            saved = mista.stato;
            regia.length = titoli.length = 0;
            wc.send('scanner-quiz',mista);
            const opzioni = JSON.stringify({codici, apriGiro, secondi});
            const esito = await wc.executeJavaScript('(' + provaScansione.toString() + ')(' + opzioni + ')');
            await aggiornamenti;
            return esito;
        }
        const risposte = () => saved.giri.map(giri => giri.map(giro => {
            const voti = new Map(giro);
            return assegnate.map(n => voti.get(n)).join('');
        }));
        assert.deepEqual(await scansione(false), ['A','AB','ABC','ABCD']);
        assert.deepEqual(risposte(), [['AAAAAA'], ['BABBBB'], ['CCCCCC'], ['DDDDDD']]);
        const avvii = regia.filter(v => v.fine > 0);
        assert.equal(avvii.length, 4);
        const primo = regia.indexOf(avvii[0]);
        assert.deepEqual(titoli.slice(primo, primo+3), [[0,'Domanda 1'], [1,'Domanda 2'], [1,'Domanda 2']],
            'Registro e finestra della classe all’apertura, alla chiusura e alla riapertura');
        assert.deepEqual(avvii.map(v => v.domanda), [0,1,2,3], 'Aprire il giro non riporta la classe alla domanda precedente');
        assert.deepEqual(avvii.map(v => regia[regia.indexOf(v)+1]), [1,2,2,3].map(domanda =>
            ({...iniziale, domanda})));
        console.log('OK · sei cartoncini, passaggio automatico, giro 2 con 1 A e 5 B, rotazioni assenti ignorate e timer');
        await run(() => {
            for (const id of ['qc-conteggi','qc-percentuali']) document.getElementById(id).click();
            const grafico = document.getElementById('qc-grafico');
            grafico.value = 'punti';
            grafico.dispatchEvent(new Event('change'));
        });
        await aggiornamenti;
        for (const secondi of [30, 0]) {
            await scansione(true, secondi);
            assert.deepEqual(risposte(), [['AAAAAA'], ['BABBBB'], [''], ['DDDDDD']]);
            assert.deepEqual(titoli, [0,0,1,2,3,3].map(i => [i,'Domanda ' + (i+1)]));
            assert.deepEqual(regia.map(v => v.fine > 0), [0,1,1,1,1,0].map(n => n * secondi > 0));
            if (secondi) assert.ok(regia[2].fine > regia[1].fine, 'Timer riavviato sulla seconda domanda');
            await lim.attendi(async () => (await lim.testo()).includes('6 su 6'), 'Partecipazione a fine sequenza');
            assert.equal(await lim.leggi('document.querySelector(".qc-conteggi .qc-percentuale").checkVisibility()'),
                true, 'La percentuale resta visibile al cambio automatico di domanda');
            assert.deepEqual(await lim.leggi(`Array.from(document.querySelectorAll('.qc-conteggi li'),
                r => [r.querySelectorAll('.qc-punti i').length, r.querySelector('.qc-percentuale').textContent])`),
                [[0,'0%'], [0,'0%'], [0,'0%'], [6,'100%']]);
            assert.equal(await run(() => document.getElementById('qc-svela-risultati').hidden), false,
                'Svela risultati compare dopo la chiusura automatica dell’ultimo giro');
            assert.equal(await lim.leggi('document.getElementById("qc-finale").hidden'), true);
        }
        await run(() => document.getElementById('qc-svela-risultati').click());
        await aggiornamenti;
        assert.equal(await lim.leggi('document.getElementById("qc-finale").checkVisibility()'), true);
        assert.deepEqual(await lim.leggi(`Array.from(document.querySelectorAll('.qc-domanda-finale'),
            d => [...d.querySelectorAll('.qc-voti')].map(v => Number(v.textContent)))`), [[6], [1,5], [0,0,0], [0,0,0,6]]);
        await lim.assesta();
        await acquisisci(lim.classe, 'Risultati-finali');
        ipcMain.off('cartoncini-regia-scanner', inoltra);
        lim.consoleClasse.destroy();
        console.log('OK · quattro giri con e senza timer, ultima scheda ferma, perdita breve, rotazione, rientro indipendente e stop finale');
        const domandeLim = [item,
            { ...domande[1], testo:'Come si formano le nuvole?', opzioni:['Per condensazione', 'Per fusione'], soluzione:'A' },
            { ...domande[0], testo:'Quale passaggio da liquido a vapore conosci?' },
            { testo:'Quali forme di precipitazione hai visto?', modalita:'sondaggio', opzioni:['Pioggia', 'Grandine', 'Neve'] }
        ];
        const raccoltaLim = { id:'lim', versione:1, quiz:{...quiz, domande:domandeLim},
            stato:{ indice:0, schede, giri:[giri, [[[12,'B']]], [], [[[12,'A'], [13,'C']], [[12,'C']]]] } };
        await provaAperturaClasse(raccoltaLim);
        await provaProiezione(raccoltaLim);
        await provaPdfPunteggi();
    }).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
}

async function attendi(verifica, motivo) {
    for (let i = 0; i < 80; i++) {
        if (await verifica()) return;
        await new Promise(resolve => setTimeout(resolve, 40));
    }
    assert.fail(motivo);
}

async function provaAperturaClasse(raccolta) {
    const { BrowserWindow } = require('electron');
    raccolta = structuredClone(raccolta);
    const consoleClasse = new BrowserWindow({ show:false, webPreferences:{
        preload:path.join(dir, '../js/preload.js'), sandbox:true, contextIsolation:true, backgroundThrottling:false
    } });
    const wc = consoleClasse.webContents;
    const proiezioni = [];
    wc.ipc.handle('cartoncini-raccolta', (_, id) => id === raccolta.id ? raccolta : null);
    wc.setWindowOpenHandler(({ frameName }) => ({ action:frameName === 'mappai-cartoncini-lim' ? 'allow' : 'deny' }));
    wc.on('did-create-window', win => proiezioni.push(win));
    let scanner, erroreSalvataggio = false;
    const registro = { salva(r, stato) {
        if (erroreSalvataggio) throw Error('Salvataggio simulato non riuscito');
        r.stato = stato;
        r.versione++;
    } };
    try {
        await consoleClasse.loadFile(path.join(dir, '../index.html'));
        const altreFinestre = new Set(BrowserWindow.getAllWindows());
        await require(path.join(dir, 'finestra.cjs')).apriScanner(registro, raccolta);
        scanner = BrowserWindow.getAllWindows().find(win => !altreFinestre.has(win));
        assert.ok(scanner, 'Scanner aperto dalla finestra docente');
        assert.equal(await scanner.webContents.executeJavaScript('document.getElementById("giro").classList.contains("aperto")'),
            false, 'Il docente avvia il primo giro');
        const clic = () => scanner.webContents.executeJavaScript('document.getElementById("qc-classe").click()');
        await clic();
        await attendi(() => proiezioni[0]?.isVisible(), 'Finestra risposte apre una proiezione visibile');
        const [classe] = proiezioni;
        assert.equal(await classe.webContents.executeJavaScript('document.querySelector("h1").textContent'),
            raccolta.quiz.domande[0].testo);
        const visibilita = await classe.webContents.executeJavaScript(`[
            document.getElementById('qc-partecipazione').checkVisibility(),
            document.querySelector('.qc-conteggi').checkVisibility(),
            document.querySelector('.qc-alternative').checkVisibility()
        ]`);
        assert.deepEqual(visibilita, [true, false, false], 'La proiezione parte mostrando la partecipazione');
        classe.minimize();
        await attendi(() => classe.isMinimized(), 'Proiezione minimizzata');
        scanner.focus();
        await clic();
        await attendi(() => !classe.isMinimized() && classe.isVisible(), 'Il clic ripristina la proiezione minimizzata');
        assert.equal(proiezioni.length, 1, 'Un’altra pressione riutilizza la stessa finestra');
        classe.close();
        await attendi(() => classe.isDestroyed(), 'Proiezione chiusa');
        await clic();
        await attendi(() => proiezioni[1]?.isVisible(), 'Finestra risposte riapre la proiezione dopo la chiusura');
        assert.equal(await proiezioni[1].webContents.executeJavaScript('document.querySelector("h1").textContent'),
            raccolta.quiz.domande[0].testo);
        const leggiScanner = js => scanner.webContents.executeJavaScript(js);
        const svela = 'document.getElementById("qc-svela-risultati")';
        await leggiScanner(`{
            const menu = document.getElementById('domande');
            menu.selectedIndex = menu.options.length - 1;
            menu.dispatchEvent(new Event('change'));
        }`);
        assert.equal(await leggiScanner(svela + '.checkVisibility()'), true);
        const chiusa = require('node:events').once(proiezioni[1], 'closed');
        proiezioni[1].close();
        await chiusa;
        await leggiScanner(svela + '.click()');
        await attendi(() => proiezioni[2]?.isVisible(), 'Svela risultati apre la proiezione se era chiusa');
        const leggiClasse = js => proiezioni[2].webContents.executeJavaScript(js);
        const visibile = () => leggiClasse('document.getElementById("qc-finale").checkVisibility()');
        assert.equal(await visibile(), true);
        assert.match(await leggiClasse('document.body.innerText'), /Risultati finali/);
        assert.doesNotMatch(await leggiClasse('document.body.innerText'), /Grandine|Ada|Carlo|Risposta corretta/);
        await leggiScanner('document.getElementById("qc-alternative").click()');
        await attendi(async () => (await leggiClasse('document.body.innerText')).includes('Grandine'), 'La spunta vale anche per il riepilogo');
        await leggiScanner(svela + '.click()');
        await attendi(async () => !(await visibile()), 'Torna alla domanda dal riepilogo');
        await leggiScanner(svela + '.click()');
        await attendi(visibile, 'Riepilogo riaperto');
        await leggiScanner(`{
            const canvas = document.createElement('canvas');
            const contesto = canvas.getContext('2d');
            setInterval(() => {
                contesto.fillStyle = contesto.fillStyle === '#ffffff' ? '#eeeeee' : '#ffffff';
                contesto.fillRect(0, 0, canvas.width, canvas.height);
            }, 60);
            navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(15);
            document.getElementById('camera').click();
        }`);
        await attendi(() => leggiScanner('!document.getElementById("comando").disabled'), 'Fotocamera sintetica inizializzata');
        await leggiScanner('document.getElementById("comando").click()');
        assert.equal(await leggiScanner(svela + '.hidden'), true);
        await attendi(async () => !(await visibile()), 'Il giro di recupero ripristina la domanda');
        erroreSalvataggio = true;
        await leggiScanner('document.getElementById("comando").click()');
        assert.equal(await leggiScanner(svela + '.hidden'), true, 'Il comando attende il salvataggio');
        erroreSalvataggio = false;
        await leggiScanner('document.getElementById("riprova-salva").click()');
        assert.equal(await leggiScanner(svela + '.checkVisibility()'), true, 'Chiusura manuale salvata');
        assert.equal(await visibile(), false, 'La chiusura manuale attende il clic del docente');
    } finally {
        for (const win of proiezioni) if (!win.isDestroyed()) win.destroy();
        scanner?.destroy();
        consoleClasse.destroy();
    }
    console.log('OK · clic dallo scanner, apertura, ripristino e riapertura della proiezione');
}

async function apriProiezione(raccolta) {
    // La LIM nasce dalla console, che risolve caratteri e fogli di stile da public/.
    const { app, BrowserWindow } = require('electron');
    const consoleClasse = new BrowserWindow({ show:false, webPreferences:{
        preload:path.join(dir, '../js/preload.js'), sandbox:true, contextIsolation:true, backgroundThrottling:false
    } });
    const wc = consoleClasse.webContents;
    wc.ipc.handle('cartoncini-raccolta', (_, id) => id === raccolta.id ? raccolta : null);
    const pagina = path.join(app.getPath('userData'), 'console.html');
    const base = require('node:url').pathToFileURL(path.dirname(dir) + path.sep).href;
    fs.writeFileSync(pagina, `<!doctype html><html lang="it" data-theme="light"><meta charset="utf-8"><base href="${base}">
        <script src="js/mappai-font-core.js"></script><script src="js/mappai-font.js"></script>
        <script src="quiz-cartoncini/sondaggio.js"></script><script src="quiz-cartoncini/palette.js"></script>
        <script src="quiz-cartoncini/statistiche.js"></script>`);
    await wc.loadFile(pagina);
    const viste = new Map();
    wc.setWindowOpenHandler(() => ({ action:'allow', overrideBrowserWindowOptions:{
        show:false, useContentSize:true, webPreferences:{ backgroundThrottling:false }
    } }));
    wc.on('did-create-window', (win, {frameName}) => viste.set(frameName, win));
    const vista = {grafico:'barre', alternative:false, conteggi:false, partecipazione:false, percentuali:false, domanda:null, fine:0};
    wc.send('cartoncini-proietta-classe', raccolta.id, vista);
    await attendi(() => viste.has('mappai-cartoncini-lim'), 'Apertura tramite il preload della console');
    const classe = viste.get('mappai-cartoncini-lim');
    const leggi = js => classe.webContents.executeJavaScript(js);
    const regia = async opzioni => {
        wc.send('cartoncini-regia', raccolta.id, Object.assign(vista, opzioni));
        await wc.executeJavaScript('true'); // Il renderer ha elaborato il messaggio precedente.
    };
    const testo = () => leggi('document.body.innerText');
    const assesta = (pagina = classe.webContents) =>
        pagina.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    await leggi('document.fonts.ready.then(() => true)');
    await assesta();
    return {consoleClasse, viste, classe, leggi, regia, testo, assesta, attendi};
}

async function provaProiezione(raccolta) {
    const {consoleClasse, viste, classe, leggi, regia, testo, assesta, attendi} = await apriProiezione(raccolta);
    const wc = consoleClasse.webContents;
    const daiRisultati = () => wc.executeJavaScript('MappAIStatisticheCartoncini.proietta(' + JSON.stringify(raccolta) + ')');
    const risultatiVisibili = () => leggi('document.querySelector(".qc-conteggi ol").checkVisibility()');
    assert.match(await testo(), /Cosa succede/);
    assert.doesNotMatch(await testo(), /Evapora|Conteggi|Percentuali|Partecipazione|risultati|Tutte le domande/);
    await regia({ partecipazione:true });
    assert.match(await testo(), /4 su 6/);
    assert.doesNotMatch(await testo(), /Conteggi|Percentuali|Evapora|Ada|Carlo|soluzione/i);
    assert.equal(await risultatiVisibili(), false);
    const progresso = () => leggi('Array.from(document.querySelectorAll("progress"), p => [p.value,p.max,p.checkVisibility()])');
    assert.deepEqual(await progresso(), [[4,6,true]]);
    await assesta();
    await acquisisci(classe, 'Partecipazione');
    await regia({ partecipazione:false });
    await regia({ percentuali:true });
    assert.match(await testo(), /Percentuali/);
    assert.doesNotMatch(await testo(), /Conteggi|Evapora|4 su 6/);
    const percentuali = () => leggi(`Array.from(document.querySelectorAll('.qc-conteggi .qc-percentuale'), v => v.textContent)`);
    assert.equal(await risultatiVisibili(), true, 'Percentuali visibili appena attivate');
    assert.deepEqual(await percentuali(), ['100%','0%','0%','0%']);
    assert.doesNotMatch(await leggi('document.querySelector(".qc-conteggi").innerText'), /\b4\b/, 'Il conteggio rimane nascosto');
    await regia({ percentuali:false });
    assert.equal(await risultatiVisibili(), false);
    await regia({ alternative:true });
    assert.equal(await leggi('getComputedStyle(document.querySelector("ol")).display'), 'grid', 'Fogli della LIM');
    assert.match(await testo(), /Evapora/);
    assert.doesNotMatch(await testo(), /Conteggi|Partecipazione|risultati|4 su 6/);
    await regia({ conteggi:true });
    await assesta();
    assert.match(await testo(), /Conteggi/);
    assert.equal(await risultatiVisibili(), true, 'Conteggi visibili appena attivati');
    const top = await leggi('document.querySelector("h1").getBoundingClientRect().top');
    await acquisisci(classe, 'Classe');
    const totali = () => leggi(`Array.from(document.querySelectorAll('.qc-conteggi .qc-voti'), v => v.innerText)`);
    assert.deepEqual(await totali(), ['4','0','0','0']);
    assert.doesNotMatch(await testo(), /%/);
    await assesta();
    assert.equal(await leggi('document.querySelector("h1").getBoundingClientRect().top'), top);
    const misure = await leggi(`[...document.querySelectorAll('.qc-conteggi li')].map(r => r.offsetTop)`);
    assert.equal(new Set(misure).size, 1, 'I quattro totali occupano una sola riga');
    assert.ok(await leggi(`document.querySelector('.qc-conteggi').getBoundingClientRect().bottom <= innerHeight`),
        'Domanda breve, quattro scelte e conteggi in una schermata');
    await regia({ partecipazione:true });
    assert.match(await testo(), /4 su 6/);
    assert.doesNotMatch(await testo(), /%/);
    await regia({ partecipazione:false, percentuali:true });
    assert.doesNotMatch(await testo(), /4 su 6/);
    assert.deepEqual(await totali(), ['4','0','0','0']);
    assert.deepEqual(await percentuali(), ['100%','0%','0%','0%']);
    await regia({ partecipazione:true, grafico:'punti' });
    const punti = () => leggi(`Array.from(document.querySelectorAll('.qc-conteggi li'), r =>
        Array.from(r.querySelectorAll('.qc-punti > *')).filter(p => p.checkVisibility()).length)`);
    assert.deepEqual(await punti(), [4,0,0,0]);
    raccolta.stato.giri[0].push([[16,'C']]);
    raccolta.versione++;
    await attendi(async () => (await totali())[2] === '1', 'Aggiornamento dei totali durante la raccolta');
    assert.deepEqual(await progresso(), [[5,6,true]]);
    assert.deepEqual(await percentuali(), ['80%','0%','20%','0%']);
    assert.deepEqual(await punti(), [4,0,1,0], 'Un punto per voto in diretta');
    await assesta();
    await acquisisci(classe, 'Punti');
    await regia({ conteggi:false });
    assert.deepEqual(await percentuali(), ['80%','0%','20%','0%']);
    assert.deepEqual(await totali(), ['','','','']);
    await regia({ conteggi:true, percentuali:false, partecipazione:false });
    assert.deepEqual(await punti(), [4,0,1,0]);
    assert.doesNotMatch(await testo(), /%|Partecipazione|5 su 6/);
    await regia({ partecipazione:true, percentuali:true });
    raccolta.stato.schede = [12,13,null,null,null,17];
    raccolta.versione++;
    await attendi(async () => (await testo()).includes('2 su 3'), 'Solo i votanti assegnati contribuiscono alla barra');
    assert.deepEqual(await progresso(), [[2,3,true]]);
    raccolta.stato.schede.fill(null);
    raccolta.versione++;
    await attendi(async () => (await testo()).includes('Partecipanti · 5'), 'Senza assegnazioni conta i votanti distinti');
    assert.equal(await leggi('document.querySelector("progress").checkVisibility()'), false);
    raccolta.stato.schede = [12,13,14,15,16,17];
    raccolta.versione++;
    await attendi(async () => (await testo()).includes('5 su 6'), 'Ripristino delle assegnazioni');
    assert.equal(await risultatiVisibili(), true);
    for (const [width, grafico] of [[1440,'barre'], [841,'punti'], [800,'lettere'], [621,'conteggi'], [560,'barre'], [390,'lettere'], [320,'punti'], [320,'barre']]) {
        classe.setContentSize(width, 780);
        await regia({ grafico });
        await assesta();
        const misure = await leggi(`({
            larghezza:innerWidth, eccesso:document.documentElement.scrollWidth - document.documentElement.clientWidth,
            compatto:[...document.querySelectorAll('.qc-conteggi li')].every(r => r.scrollWidth <= r.clientWidth),
            visibile:document.querySelector('.qc-conteggi ol').checkVisibility(),
            barre:document.querySelector('.qc-conteggi .qc-binario').checkVisibility()
        })`);
        assert.deepEqual(misure, {larghezza:width, eccesso:0, compatto:true, visibile:true, barre:grafico === 'barre'});
        assert.deepEqual(await punti(), grafico === 'punti' ? [4,0,1,0] : [0,0,0,0]);
        if (width === 320) await acquisisci(classe, grafico === 'punti' ? 'Punti-stretta' : 'Stretta');
    }
    classe.setContentSize(1180, 780);
    await assesta();
    await acquisisci(classe, 'Conteggi');
    const margine = () => leggi('document.querySelector("header").getBoundingClientRect().left');
    const sinistra = await margine();
    await regia({ alternative:false });
    assert.deepEqual(await totali(), ['4','0','1','0']);
    assert.doesNotMatch(await testo(), /Evapora|Gela|Ada|Carlo|soluzione/i);
    await assesta();
    await acquisisci(classe, 'Senza-risposte');
    assert.equal(await margine(), sinistra, 'La testata rimane allineata nascondendo le alternative');
    await regia({ conteggi:false, percentuali:false });
    assert.doesNotMatch(await testo(), /Conteggi|Evapora/);
    assert.equal(await risultatiVisibili(), false);
    await regia({ conteggi:true, percentuali:true });
    assert.equal(await risultatiVisibili(), true, 'Si possono riattivare entrambe le spunte a finestra aperta');
    assert.equal(await leggi('document.querySelector("details, summary") === null'), true);
    console.log('OK · finestra della classe, risposte e conteggi indipendenti');

    await regia({ alternative:true, domanda:1 });
    assert.match(await testo(), /Per condensazione/);
    assert.doesNotMatch(await testo(), /Evapora/);
    assert.equal(await risultatiVisibili(), true, 'Le spunte valgono anche per la nuova domanda');
    assert.deepEqual(await totali(), ['0','1']);
    assert.deepEqual(await percentuali(), ['0%','100%']);
    await regia({ grafico:'punti' });
    assert.deepEqual(await punti(), [0,1]);
    await leggi('document.getElementById("qc-tema").focus()');
    assert.equal(await leggi('document.activeElement.id'), 'qc-tema');
    classe.webContents.sendInputEvent({type:'keyDown', keyCode:'Enter'});
    classe.webContents.sendInputEvent({type:'char', keyCode:'\r'});
    classe.webContents.sendInputEvent({type:'keyUp', keyCode:'Enter'});
    await attendi(() => leggi('document.documentElement.dataset.theme === "dark"'), 'Tema attivabile con Invio');
    await assesta();
    await acquisisci(classe, 'Scuro');
    await daiRisultati();
    assert.deepEqual([...viste.keys()], ['mappai-cartoncini-lim']);
    assert.equal(viste.get('mappai-cartoncini-lim'), classe, 'Entrambi i comandi ritrovano la stessa finestra');
    assert.match(await testo(), /1 su 6/);
    assert.doesNotMatch(await testo(), /Grandine|Tutte le domande|dashboard/i);
    await regia({ domanda:2, fine:Date.now() + 30000 });
    assert.match(await testo(), /0:[23]\d/);
    assert.equal(await risultatiVisibili(), true);
    assert.deepEqual(await totali(), ['0']);
    assert.deepEqual(await punti(), [0]);
    assert.deepEqual(await percentuali(), ['—'], 'Nessun votante, percentuale non calcolabile');
    assert.doesNotMatch(await testo(), /NaN|Infinity/);
    raccolta.stato.indice = 3;
    raccolta.versione++;
    await regia({ domanda:null, fine:0 });
    await attendi(async () => (await testo()).includes('Grandine'), 'Cambio domanda dal registro');
    assert.equal(await risultatiVisibili(), true);
    assert.deepEqual(await totali(), ['1','0','2'], 'Due partecipanti e tre scelte');
    assert.deepEqual(await percentuali(), ['50%','0%','100%'], 'Il denominatore è il numero di votanti distinti');
    assert.match(await testo(), /2 su 6/);
    assert.deepEqual(await punti(), [1,0,2]);
    await assesta();
    await acquisisci(classe, 'Sondaggio');
    // Il mazzo completo può esprimere trenta preferenze sulla stessa lettera.
    raccolta.stato.schede = Array.from({length:30}, (_, i) => i + 1);
    raccolta.quiz.allievi = raccolta.stato.schede.map(n => 'Allievo ' + n);
    raccolta.stato.giri[0] = [raccolta.stato.schede.map(n => [n,'A'])];
    raccolta.versione++;
    await regia({ domanda:0 });
    await attendi(async () => (await testo()).includes('30 su 30'), 'Partecipazione completa');
    assert.deepEqual(await punti(), [30,0,0,0]);
    for (const width of [1440,1180,1024,961,320]) {
        classe.setContentSize(width, 780);
        await assesta();
        assert.ok(await leggi(`[...document.querySelectorAll('.qc-conteggi li')].every(r => r.scrollWidth <= r.clientWidth)`),
            'Mazzo completo e percentuali a ' + width);
        assert.equal(await leggi(`new Set(Array.from(document.querySelectorAll('.qc-punti i'), p => p.offsetTop)).size`),
            3, 'Trenta punti in tre righe da dieci a ' + width);
        if (width === 1180) await acquisisci(classe, 'Mazzo');
    }
    const chiusa = require('node:events').once(classe, 'closed');
    classe.close();
    await chiusa;
    // Electron notifica "closed" al processo principale prima di aggiornare
    // il riferimento alla finestra figlia nella console.
    await assesta(wc);
    await regia({ domanda:3, alternative:false, conteggi:true });
    await daiRisultati();
    await attendi(() => viste.get('mappai-cartoncini-lim') !== classe, 'Riapertura della finestra della classe');
    const riaperta = viste.get('mappai-cartoncini-lim').webContents;
    const dallaConsole = await riaperta.executeJavaScript('document.body.innerText');
    assert.match(dallaConsole, /Conteggi/);
    assert.doesNotMatch(dallaConsole, /Pioggia|Grandine|Neve/);
    assert.equal(await riaperta.executeJavaScript('document.querySelector(".qc-conteggi ol").checkVisibility()'), true);
    assert.equal(await riaperta.executeJavaScript('document.documentElement.dataset.theme'), 'dark');
    console.log('OK · tastiera, finestra unica, timer, tema, otto combinazioni, trenta punti e sondaggi');
}

async function acquisisci(win, nome) {
    const cartella = process.env.MAPPAI_PROVE_LIM;
    if (cartella) fs.writeFileSync(path.join(cartella, nome + '.png'),
        (await win.webContents.capturePage()).resize({width:win.getContentSize()[0]}).toPNG());
}

async function provaPdfPunteggi() {
    const { BrowserWindow } = require('electron');
    const { prepara } = require(path.join(dir, 'report-punteggi.js'));
    const schede = Array.from({ length: 30 }, (_, i) => i + 1);
    const raccolta = { data:Date.parse('2026-12-20T19:25:47Z'), quiz:{
        titolo:'Prova impaginazione', classe:'1A', materia:'Scienze', allievi:schede.map(n => 'Allievo ' + n),
        domande:[{ testo:'Domanda', modalita:'quiz', opzioni:['A', 'B'], soluzione:'A' },
            { testo:'Sondaggio', modalita:'sondaggio', opzioni:['A', 'B'] }]
    }, stato:{ schede, giri:[[
        schede.slice(0, 15).map(n => [n, 'A']), schede.slice(15, 29).map(n => [n, 'B'])
    ], [[[30,'B']]]] } };
    const { html } = prepara(raccolta);
    const win = new BrowserWindow({ show:false, webPreferences:{ sandbox:true, contextIsolation:true } });
    try {
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
        const dati = await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('tbody tr'),
            r => Array.from(r.cells, c => c.textContent))`);
        assert.equal(dati.length, 30);
        assert.deepEqual(dati[14], ['Allievo 15', '15', '1 / 1', '0', '100%']);
        assert.deepEqual(dati[28], ['Allievo 29', '29', '0 / 1', '0', '0%']);
        assert.deepEqual(dati[29], ['Allievo 30', '30', '0 / 1', '1', '0%']);
        const pdf = await win.webContents.printToPDF({ pageSize:'A4', printBackground:true, generateTaggedPDF:true });
        assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
        if (process.env.MAPPAI_PROVE_LIM) fs.writeFileSync(
            path.join(process.env.MAPPAI_PROVE_LIM, 'Punteggi-30-allievi.pdf'), pdf);
    } finally {
        win.destroy();
    }
    console.log('OK · PDF con 30 allievi, giri di recupero, sondaggi e risposte mancanti');
}


// Il rilevatore legge un flusso di fotogrammi ricostruito con le celle del mazzo stampato.
async function provaScansione({codici, apriGiro, secondi}) {
    const el = id => document.getElementById(id);
    const attesa = ms => new Promise(resolve => setTimeout(resolve,ms));
    const fino = async (pronto, motivo) => {
        for (let i=0; i<100; i++) {
            if (pronto()) return;
            await attesa(40);
        }
        throw Error(motivo + ' · ' + el('giro').textContent + ' · ' + el('lette').textContent);
    };
    await fino(() => el('domande').options.length === 4 && el('domande').selectedIndex === 0, 'caricamento');
    async function fotogrammi(n) {
        // Osserva i fotogrammi consegnati al video anche su macchine lente.
        const video = el('video');
        for (let i=0; i<n; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve));
    }
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 420;
    const ctx = canvas.getContext('2d');
    let rotazione = 0, visibili = apriGiro ? codici.length - 1 : codici.length, primoVisibile = 0;
    function disegna() {
        ctx.fillStyle = 'white';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle = 'black';
        for (let k=primoVisibile; k<visibili; k++) {
            ctx.save();
            ctx.translate(110 + 210*(k%3), 105 + 210*Math.floor(k/3));
            if (!(rotazione === 1 && k === 1)) ctx.rotate(-rotazione*Math.PI/2);
            for (let y=0; y<6; y++) for (let x=0; x<6; x++) {
                if (x && y && x<5 && y<5 && codici[k][(y-1)*4+x-1]==='0') continue;
                ctx.fillRect((x-3)*22,(y-3)*22,22,22);
            }
            ctx.restore();
        }
    }
    const lettere = id => Array.from(el(id).querySelectorAll('.qc-lettera'), b => b.textContent).join('');
    const viste = [];
    navigator.mediaDevices.getUserMedia = async () => canvas.captureStream(15);
    const timer = setInterval(disegna,60);
    el('camera').click();
    try {
        await fino(() => !el('comando').disabled, 'avvio');
        el('qc-timer').value = String(secondi);
        const auto = el('qc-apri-giro');
        if (apriGiro) {
            el('qc-automatica').click();
            if (!auto.disabled || auto.checked) throw Error('Apertura disponibile senza avanzamento');
            el('qc-automatica').click();
            auto.click();
            if (!auto.checked || el('domande').disabled) throw Error('Il primo giro parte al segnale del docente');
            el('comando').click();
            await fino(() => el('lette').textContent === '5 schede lette', 'manca la 06');
            visibili = codici.length;
            await fino(() => el('giro').textContent === 'Giro 2 aperto', 'apertura automatica');
            await fotogrammi(12);
            if (el('titolo-domanda').textContent !== 'Domanda 2' || !el('risposte').hidden ||
                !el('qc-timer').disabled || !el('comando').textContent.includes('Chiudi giro 2')) {
                throw Error('Le schede ancora alzate hanno votato di nuovo o il giro 2 è in pausa');
            }
            visibili = 5;
            await attesa(440); // Una perdita del rilevamento più lunga del vecchio limite di 300 ms.
            visibili = codici.length;
            await fotogrammi(10);
            if (!el('risposte').hidden) throw Error('Una breve perdita della 06 ha duplicato il voto A');
            rotazione = 1; // La 02 resta su A, le altre ruotano mentre sono ancora in vista.
            await fotogrammi(12);
            if (!el('risposte').hidden) throw Error('La sola rotazione di una scheda ancora alzata ha votato nel nuovo giro');
            primoVisibile = 5; // Solo l’ultima resta davanti alla fotocamera.
            await fotogrammi(18);
            primoVisibile = 0;
            await fino(() => el('lette').textContent === '5 schede lette', 'le prime cinque schede rialzate');
            await fotogrammi(10);
            if (el('giro').textContent !== 'Giro 2 aperto') throw Error('La 06 ancora in vista ha chiuso anche il secondo giro');
            visibili = 5;
            await fotogrammi(18);
            visibili = codici.length;
            await fino(() => el('giro').textContent === 'Giro 3 aperto', 'stessa lettera dopo una nuova alzata');
            el('comando').click(); // Chiusura manuale del terzo giro, senza risposte.
            await fino(() => el('giro').textContent === 'Giro 4 aperto', 'apertura dopo chiusura manuale');
            await fotogrammi(10);
            if (!el('risposte').hidden) throw Error('Risposte trascinate oltre un giro senza letture');
            visibili = 0;
            await fotogrammi(18);
            rotazione = 3;
            visibili = codici.length;
            await fino(() => el('giro').textContent.includes('Giro 4 completato'), 'fine della sequenza');
            if (!el('comando').disabled || el('domande').disabled || !el('video').srcObject) throw Error('Fine del quiz');
            return;
        }
        if (auto.checked) auto.click();
        for (let i=0; i<4; i++) {
            if (el('qc-automatica').checked !== (i !== 2)) el('qc-automatica').click();
            // Le prime due chiusure devono cambiare la domanda senza usare il menu.
            if (i === 3) {
                el('domande').selectedIndex = i;
                el('domande').dispatchEvent(new Event('change'));
            }
            const attese = 'ABCD'.slice(0,i+1);
            if (i && lettere('qc-precedente') !== viste[i-1]) throw Error('Giro precedente ' + i);
            viste.push(lettere('opzioni'));
            rotazione = 3;
            await fotogrammi(4);
            if (i === 1 && !el('comando').textContent.includes('Apri giro 2')) {
                throw Error('Dopo la prima domanda il comando è ' + el('comando').textContent.trim());
            }
            el('comando').click();
            if (i === 1 && el('giro').textContent !== 'Giro 2 aperto') throw Error('Secondo giro non aperto');
            if (i<3) {
                await fotogrammi(11);
                if (!el('risposte').hidden || !el('domande').disabled) throw Error('Letta D su ' + attese);
            }
            rotazione = i;
            if (i === 1) {
                visibili = 5;
                await fino(() => el('lette').textContent === '5 schede lette', 'letture parziali del secondo giro');
                const totali = Array.from(el('opzioni').querySelectorAll('output'), n => n.value);
                if (el('giro').textContent !== 'Giro 2 aperto' || totali.join(',') !== '1,4') {
                    throw Error('Giro 2 dopo cinque cartoncini · ' + totali);
                }
                visibili = codici.length;
            }
            await fino(() => !el('domande').disabled, 'chiusura dopo la lettura di ' + attese);
            if (el('qc-timer').disabled || el('qc-precedente').hidden || !el('video').srcObject) {
                throw Error('Giro rimasto aperto su ' + attese);
            }
            if (i < 2) {
                if (el('domande').selectedIndex !== i + 1 || el('titolo-domanda').textContent !== 'Domanda ' + (i + 2)) {
                    throw Error('La console è rimasta su ' + el('titolo-domanda').textContent + ' dopo la chiusura');
                }
                if (!el('risposte').hidden || el('lette').textContent !== '0 schede lette') throw Error('Voti ereditati');
            } else if (el('domande').selectedIndex !== i || !el('giro').textContent.includes('completato')) {
                throw Error('Cambio inatteso con spunta spenta o all’ultima domanda');
            } else if (!el('comando').disabled) {
                throw Error('È ancora possibile aprire un giro senza schede da leggere');
            }
        }
        return viste;
    } finally {
        clearInterval(timer);
        el('camera').click();
    }
}
