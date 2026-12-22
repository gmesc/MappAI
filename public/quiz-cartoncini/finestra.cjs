'use strict';
const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const linkGuida = new Set(Object.values(require('./guida-smartphone.js')));
const { configurazione, apriAbbinamento } = require('./abbinamento.cjs');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const pagina = path.join(__dirname, 'index.html');
const url = pathToFileURL(pagina).href;
const consoleUrl = pathToFileURL(path.join(__dirname, '../index.html')).href;
const nomeFinestraClasse = 'mappai-cartoncini-lim';
let progressivo = 0;
const finestre = new Map();
const consoleConProiezione = new WeakSet();
let colori = {};

// Le finestre hanno sessioni temporanee distinte. Condividi solo le due scelte della guida.
function dispositiviGuida(dati) {
    if (!['mac','windows','altro'].includes(dati?.computer) ||
        !['iphone','android'].includes(dati?.telefono)) return null;
    return { computer: dati.computer, telefono: dati.telefono };
}

function consoleDocente() {
    return BrowserWindow.getAllWindows().find(f => f.webContents.getURL() === consoleUrl)?.webContents;
}

function portaDavanti(finestra) {
    if (finestra.isMinimized()) finestra.restore();
    finestra.show();
    finestra.focus();
}

function mostraFinestraClasse(docente) {
    // Il focus del renderer non ripristina una finestra nativa minimizzata.
    if (!consoleConProiezione.has(docente)) {
        docente.on('did-create-window', (figlia, { frameName, url }) => {
            if (frameName === nomeFinestraClasse && url === 'about:blank') portaDavanti(figlia);
        });
        consoleConProiezione.add(docente);
    }
    const giaAperta = BrowserWindow.getAllWindows().find(({ webContents }) =>
        webContents.opener === docente.mainFrame && webContents.mainFrame?.name === nomeFinestraClasse &&
        webContents.getURL() === 'about:blank');
    if (giaAperta) portaDavanti(giaAperta);
}

function aggiornaPalette(proposta) {
    colori = Object.fromEntries([...'ABCD'].filter(l => typeof proposta?.[l] === 'string' && /^#[0-9a-f]{6}$/i.test(proposta[l]))
        .map(l => [l, proposta[l].toLowerCase()]));
    for (const f of finestre.values()) {
        if (!f.isDestroyed() && f.webContents.getURL() === url) f.webContents.send('cartoncini-palette', colori);
    }
}

ipcMain.on('cartoncini-palette-console', (e, proposta) => {
    if (e.sender === consoleDocente() && e.senderFrame === e.sender.mainFrame) aggiornaPalette(proposta);
});

async function apriScanner(registro, raccolta, { font, banco = false, provaBrowser = false } = {}) {
    const giaAperta = finestre.get(raccolta.id);
    if (giaAperta) { portaDavanti(giaAperta); return; }
    const s = session.fromPartition('scanner-cartoncini-' + (++progressivo));
    const finestra = new BrowserWindow({ width: 1120, height: 820, minWidth: 560, minHeight: 480,
        title: 'MappAI · Quiz con cartoncini', show: false,
        webPreferences: { session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
            preload: path.join(__dirname, 'preload.cjs') } });
    const propria = wc => !finestra.isDestroyed() && wc === finestra.webContents && wc.getURL() === url;
    const wc = finestra.webContents;
    finestre.set(raccolta.id, finestra);
    let inAttesa = null;
    const fileRete = path.join(app.getPath('userData'), 'quiz-cartoncini-lan.json');
    const fileGuida = path.join(app.getPath('userData'), 'cartoncini-dispositivi.json');
    function leggiGuida() {
        try { return dispositiviGuida(JSON.parse(fs.readFileSync(fileGuida, 'utf8'))); }
        catch { return null; }
    }
    let rete, erroreRete;
    try { rete = configurazione(process.env, fileRete); }
    catch (e) { erroreRete = e.message; }
    let abbinamento, tentativo = 0;
    function chiudiTelefono() {
        tentativo++;
        abbinamento?.chiudi(); abbinamento = null;
    }
    function invia() {
        wc.send('scanner-quiz', { ...raccolta, stato: inAttesa || raccolta.stato, daSalvare: !!inAttesa,
            font, banco, provaBrowser, continuity: process.platform === 'darwin', telefonoWeb: !!rete, fileRete, erroreRete,
            dispositiviGuida: leggiGuida(), alternative: banco ? registro.elenco() : [] });
    }
    function mittente(e) { return propria(e.sender) && e.senderFrame === wc.mainFrame; }
    let vista = { grafico: 'barre', fine: 0, alternative: false, domanda: null,
        partecipazione: false, conteggi: false, percentuali: false, risultatiFinali: false };
    wc.ipc.handle('cartoncini-palette-scanner', (e, proposta) => {
        if (!mittente(e) || !consoleDocente()) return false;
        aggiornaPalette(proposta);
        consoleDocente()?.send('cartoncini-palette-salvata', colori);
        return true;
    });
    wc.ipc.handle('cartoncini-apri-classe', e => {
        const destinatario = consoleDocente();
        if (!mittente(e) || !destinatario) return false;
        mostraFinestraClasse(destinatario);
        destinatario.send('cartoncini-proietta-classe', raccolta.id, vista);
        return true;
    });
    wc.ipc.on('cartoncini-regia-scanner', (e, proposta) => {
        if (!mittente(e) || !proposta) return;
        const { grafico, fine, alternative, domanda, partecipazione, conteggi, percentuali } = proposta;
        if (!['barre', 'lettere', 'conteggi', 'punti'].includes(grafico) || !Number.isSafeInteger(fine) ||
            fine < 0 || fine > Date.now() + 300000) return;
        // Il registro in console può essere indietro di una lettura quando
        // lo scanner raggiunge la domanda che la classe vede già.
        const indice = Number.isInteger(domanda) && raccolta.quiz.domande[domanda] ? domanda : raccolta.stato.indice;
        const finaleDisponibile = !banco && !inAttesa && fine === 0 && indice === raccolta.quiz.domande.length - 1 &&
            indice === raccolta.stato.indice && Boolean(raccolta.stato.giri?.[indice]?.length);
        vista = { grafico, fine, domanda: indice, alternative: alternative === true,
            partecipazione: partecipazione === true, conteggi: conteggi === true, percentuali: percentuali === true,
            risultatiFinali: proposta.risultatiFinali === true && finaleDisponibile };
        consoleDocente()?.send('cartoncini-regia', raccolta.id, vista);
    });
    wc.ipc.handle('cartoncini-hotspot-reti', e =>
        mittente(e) ? require('./rete-locale.cjs').retiHotspot() : []);
    wc.ipc.handle('cartoncini-dispositivi', (e, proposta) => {
        const scelta = dispositiviGuida(proposta);
        if (!mittente(e) || !scelta) return false;
        try {
            fs.writeFileSync(fileGuida, JSON.stringify(scelta), { mode: 0o600 });
            return true;
        } catch { return false; }
    });
    wc.ipc.handle('cartoncini-telefono-apri', async e => {
        if (!mittente(e)) throw Error('Finestra non disponibile.');
        chiudiTelefono();
        const versione = tentativo;
        let nuovo;
        try {
            nuovo = await apriAbbinamento(rete, offerta => {
                if (propria(wc)) wc.send('cartoncini-telefono-offerta', offerta);
            });
        } catch (e) {
            const messaggi = {
                EADDRINUSE: 'Porta dello scanner occupata. Chiudi l’altro abbinamento oppure cambia la porta nella configurazione.',
                EADDRNOTAVAIL: 'Ricollega il portatile al Wi-Fi dell’aula e verifica il suo indirizzo IP.',
                EACCES: 'Verifica i permessi sui file del certificato e sulla porta dello scanner.',
                ENOENT: 'Controlla i percorsi del certificato e della chiave nella configurazione.'
            };
            return {errore: e.code ? (messaggi[e.code] || 'Verifica il certificato HTTPS e la chiave corrispondente.') : e.message};
        }
        if (tentativo !== versione) { nuovo.chiudi(); throw Error('Abbinamento annullato.'); }
        abbinamento = nuovo;
        return {id:nuovo.id, url:nuovo.url};
    });
    wc.ipc.on('cartoncini-telefono-risposta', (e, id, sdp) => {
        if (mittente(e) && abbinamento?.id === id && (sdp === null || typeof sdp === 'string' && sdp.length < 65536)) abbinamento.rispondi(sdp);
    });
    wc.ipc.on('cartoncini-telefono-fine', e => { if (mittente(e)) chiudiTelefono(); });
    wc.on('did-start-navigation', e => { if (e.isMainFrame && !e.isSameDocument) chiudiTelefono(); });
    // Conferma la lettura solo dopo il commit locale. La chiusura della finestra
    // non ha una coda di voti ancora da spedire al processo principale.
    wc.ipc.on('cartoncini-salva', (e, stato) => {
        if (!mittente(e)) { e.returnValue = { ok: false }; return; }
        try {
            inAttesa = stato;
            registro.salva(raccolta, stato);
            inAttesa = null;
            e.returnValue = { ok: true };
        } catch (err) { e.returnValue = { ok: false, errore: err.message }; }
    });
    function cambia(r) {
        vista = { ...vista, fine: 0, domanda: null, risultatiFinali: false };
        consoleDocente()?.send('cartoncini-regia', raccolta.id, vista);
        finestre.delete(raccolta.id); raccolta = r; finestre.set(r.id, finestra); invia();
    }
    wc.ipc.handle('cartoncini-nuova', e => {
        if (!mittente(e) || inAttesa) throw Error('Salva prima le modifiche in attesa.');
        cambia(registro.crea(raccolta.quiz, raccolta.stato.schede));
    });
    if (banco) {
        wc.ipc.handle('cartoncini-importa', (e, dati) => {
            if (!mittente(e) || inAttesa) throw Error('Raccolta non disponibile.');
            cambia(registro.crea({ ...raccolta.quiz, domande: dati.domande, titolo: dati.titolo }));
        });
        wc.ipc.handle('cartoncini-riapri', (e, id) => {
            if (!mittente(e) || inAttesa) throw Error('Raccolta non disponibile.');
            cambia(registro.leggi(id));
        });
    }
    s.setPermissionCheckHandler((wc, permesso, _origine, d) =>
        propria(wc) && permesso === 'media' && d.isMainFrame !== false && d.mediaType === 'video');
    s.setPermissionRequestHandler((wc, permesso, rispondi, d) => {
        rispondi(propria(wc) && permesso === 'media' && d.isMainFrame !== false && d.requestingUrl === url &&
            d.mediaTypes?.length === 1 && d.mediaTypes[0] === 'video');
    });
    wc.setWindowOpenHandler(({ url: destinazione }) => {
        if (propria(wc) && linkGuida.has(destinazione)) {
            shell.openExternal(destinazione).catch(() => {
                if (!finestra.isDestroyed()) dialog.showMessageBox(finestra, {
                    type: 'info', message: 'Impossibile aprire il browser.', detail: destinazione
                });
            });
        }
        return { action: 'deny' };
    });
    finestra.webContents.on('will-navigate', e => e.preventDefault());
    // Ogni carico del documento ha il suo listener, anche dopo Cmd+R.
    finestra.webContents.on('did-finish-load', () => {
        invia();
        wc.send('cartoncini-palette', colori);
        consoleDocente()?.send('cartoncini-palette-rileggi');
    });
    finestra.on('close', e => {
        if (!inAttesa) return;
        try { registro.salva(raccolta, inAttesa); inAttesa = null; }
        catch (err) {
            const scelta = dialog.showMessageBoxSync(finestra, { type: 'warning',
                message: 'Le ultime modifiche non sono salvate.', detail: err.message,
                buttons: ['Rimani nel quiz', 'Chiudi senza queste modifiche'], defaultId: 0, cancelId: 0 });
            if (scelta === 0) e.preventDefault();
        }
    });
    finestra.on('closed', () => {
        chiudiTelefono();
        finestre.delete(raccolta.id);
        consoleDocente()?.send('cartoncini-regia', raccolta.id, { ...vista, fine: 0, domanda: null, risultatiFinali: false });
        s.setPermissionCheckHandler(null);
        s.setPermissionRequestHandler(null);
    });
    try {
        await finestra.loadFile(pagina);
        finestra.show();
        finestra.focus();
    } catch (e) { if (!finestra.isDestroyed()) finestra.destroy(); throw e; }
}
module.exports = { apriScanner };
