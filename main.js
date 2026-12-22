/*
 * MappAI — processo principale Electron
 * Copyright (C) 2026 Giacomo Meschini <giacomo@insegnai.ch>
 *
 * Questo programma è software libero: puoi ridistribuirlo e/o modificarlo
 * secondo i termini della GNU General Public License come pubblicata dalla
 * Free Software Foundation, nella versione 3 della Licenza o (a tua scelta)
 * in una versione successiva.
 *
 * Questo programma è distribuito nella speranza che sia utile, ma SENZA
 * ALCUNA GARANZIA; senza neppure la garanzia implicita di COMMERCIABILITÀ o
 * IDONEITÀ A UNO SCOPO PARTICOLARE. Vedi la GNU General Public License per
 * maggiori dettagli.
 *
 * Dovresti aver ricevuto una copia della GNU General Public License insieme a
 * questo programma. In caso contrario, vedi <https://www.gnu.org/licenses/>.
 *
 * I componenti di terze parti inclusi (font, librerie) restano sotto le loro
 * licenze: vedi THIRD-PARTY-NOTICES.md.
 */
const { app, BrowserWindow, ipcMain, dialog, shell, session } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const axios = require('axios');
const cheerio = require('cheerio');
const mammoth = require('mammoth');
const os = require('os');
const crypto = require('crypto');
const yaml = require('js-yaml');
// Logica pura organizzazione file (010): nomi cartelle, gerarchia per-classe,
// piano migrazione, parsing sessioni. UMD → in Node ritorna module.exports.
const FilesCore = require('./public/js/mappai-files-core.js');
// 0094 (ADR 0021): il nome del progetto è la sua cartella — nome libero, riparazione dei percorsi.
const NomeCartellaCore = require('./public/js/mappai-nome-cartella-core.js');
// 0124 (ADR 0025): «Riassegna…» e «Copia…» — i pezzi del percorso di destinazione, index.yaml con classe e materia.
const RiassegnaCopiaCore = require('./public/js/mappai-riassegna-copia-core.js');
// Leggere un'immagine con un modello di visione locale (20/8): formati, misure,
// prompt e diagnosi dei guasti stanno nel core, qui c'è solo l'I/O.
const VisioneCore = require('./public/js/mappai-visione-core.js');
// Lo stream SSE di Infomaniak (25/9): righe spezzate fra due pezzi, lettere UTF-8
// tagliate e finish_reason perso stanno nel core; qui restano rete e log.
const SseCore = require('./public/js/mappai-sse-core.js');
// Dove può andare una finestra e che cosa può chiedere (22/10, packet 0123 lotto 1; 0028):
// le regole stanno nel core, qui `guardiaFinestre`, `impostaPermessi` e il filtro di `open-external`.
const Confini = require('./public/js/mappai-confini-core.js');
const { pathToFileURL } = require('url');

let mainWindow;
let launcherWindow;
let studioWindow;

function consoleCartoncini(event) {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame ||
        event.sender.getURL() !== pathToFileURL(path.join(__dirname, 'public/index.html')).href) {
        throw Error('Apri lo scanner da INSEGNA.');
    }
    const { Registro } = require('./public/quiz-cartoncini/registro.cjs');
    return new Registro(path.join(liveBaseDir(), 'Cartoncini'));
}
ipcMain.handle('apri-scanner-cartoncini', async (event, quiz) => {
    const registro = consoleCartoncini(event);
    await require('./public/quiz-cartoncini/finestra.cjs').apriScanner(registro, registro.crea(quiz), { font: quiz.font });
    return true;
});
ipcMain.handle('cartoncini-elenco', event => consoleCartoncini(event).elenco());
ipcMain.handle('cartoncini-raccolta', (event, id) => consoleCartoncini(event).leggi(id));
ipcMain.handle('cartoncini-riprendi', async (event, id, font) => {
    const registro = consoleCartoncini(event);
    await require('./public/quiz-cartoncini/finestra.cjs').apriScanner(registro, registro.leggi(id), { font });
});

// Launcher all'avvio: scegli MappAI o Memory Dungeon Studio.
// Presente ANCHE nella build pacchettizzata (richiesta 7/7/26: i docenti devono
// poter entrare nello Studio dall'app installata).
function createLauncherWindow() {
    launcherWindow = new BrowserWindow({
        width: 640,
        height: 420,
        resizable: false,
        title: "MappAI — Avvio",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'public/js/preload.js')
        }
    });
    launcherWindow.loadFile('public/launcher.html');
    launcherWindow.on('closed', () => { launcherWindow = null; });
}

// Memory Dungeon Studio: landing (tools/voxel-proto/studio.html) → editor voxel.
// Preload AGGANCIATO: la landing legge i vault via IPC (getAllVaults/loadVault/
// loadDungeonFloors) e l'editor salva i piani nel vault (saveDungeonFloor).
// three r164 VENDORED (public/js/vendor/three-r164.module.min.js) → offline ok.
function createStudioWindow() {
    studioWindow = new BrowserWindow({
        width: 1440,
        height: 900,
        title: "Memory Dungeon Studio",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'public/js/preload.js')
        }
    });
    studioWindow.loadFile('tools/voxel-proto/studio.html');
    studioWindow.on('closed', () => { studioWindow = null; });
}

ipcMain.handle('launcher-choice', (event, choice) => {
    if (choice === 'studio') createStudioWindow();
    else createWindow();
    if (launcherWindow) launcherWindow.close();
    return true;
});

// Uscita segreta: 5 click nell'angolo in alto a sinistra (landing MappAI o Studio)
// → torna alla schermata di scelta iniziale chiudendo la finestra corrente.
ipcMain.handle('launcher-return', (event) => {
    createLauncherWindow();
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && win !== launcherWindow) win.close();
    return true;
});

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        title: "MappAI",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'public/js/preload.js')
        }
    });

    mainWindow.loadFile('public/index.html');

    // Trace opzionale: con MAPPAI_TRACE=1 inoltra la console del RENDERER allo stdout,
    // così `npm start 2>&1 | tee run.log` cattura l'intera pipeline da terminale.
    // Off di default (zero impatto). Reversibile.
    if (process.env.MAPPAI_TRACE) {
        // Electron ≥32: 'console-message' passa un solo oggetto evento
        // ({ level: stringa, message, lineNumber, sourceId }) — la firma
        // posizionale (level numerico, message, line, sourceId) è deprecata.
        mainWindow.webContents.on('console-message', (e) => {
            const lvl = String(e.level || 'log').toUpperCase();
            const src = (e.sourceId || '').split('/').pop();
            console.log(`[renderer:${lvl}] ${e.message}${src ? '  (' + src + ':' + e.lineNumber + ')' : ''}`);
        });
    }

    // window.open() dal renderer (Stampa Dossier, i PDF in blob:, i resoconti LIVE) lo
    // decide `guardiaFinestre`, agganciata a ogni finestra da `web-contents-created`:
    // fino al 22/10 qui si rispondeva `allow` a qualunque indirizzo (packet 0028).
}

function copyRecursiveSync(src, dest) {
    const exists = fs.existsSync(src);
    const stats = exists && fs.statSync(src);
    const isDirectory = exists && stats.isDirectory();
    if (isDirectory) {
        if (!fs.existsSync(dest)) {
            fs.mkdirSync(dest, { recursive: true });
        }
        fs.readdirSync(src).forEach((childItemName) => {
            copyRecursiveSync(path.join(src, childItemName),
                              path.join(dest, childItemName));
        });
    } else {
        fs.copyFileSync(src, dest);
    }
}

// In dev mode (npm start), separa userData in una sottocartella "dev/"
// per non contaminare il localStorage dell'app installata sullo stesso Mac.
// In produzione (.app installata) usa il path standard.
if (!app.isPackaged) {
    app.setPath('userData', path.join(app.getPath('userData'), 'dev'));
}

// Kill-switch launcher (005-landing-insegna): di default l'avvio va DIRETTO alla
// landing MappAI (il launcher di scelta MappAI/Studio era illogico per il docente).
// Lo Studio garden resta raggiungibile dal bottone "Knowledge Garden" nel menu.
// Per ripristinare il launcher storico: <userData>/mappai-settings.json con
// { "legacyLauncher": true }. Lettura SYNC + try/catch: assente/illeggibile = {}.
function legacyLauncherEnabled() {
    try {
        const p = path.join(app.getPath('userData'), 'mappai-settings.json');
        if (!fs.existsSync(p)) return false;
        const s = JSON.parse(fs.readFileSync(p, 'utf8'));
        return s && s.legacyLauncher === true;
    } catch (e) {
        return false;
    }
}

// URL del relay per la "variante WEB" delle attività QR (studenti via internet).
// Precedenza: env MAPPAI_RELAY_URL → <userData>/mappai-settings.json {"relayUrl":...}
// → default produzione. Stesso pattern SYNC+try/catch di legacyLauncherEnabled.
function relayUrlSetting() {
    if (process.env.MAPPAI_RELAY_URL) return process.env.MAPPAI_RELAY_URL;
    try {
        const p = path.join(app.getPath('userData'), 'mappai-settings.json');
        if (fs.existsSync(p)) {
            const s = JSON.parse(fs.readFileSync(p, 'utf8'));
            if (s && typeof s.relayUrl === 'string' && s.relayUrl) return s.relayUrl;
        }
    } catch (e) { /* default */ }
    return 'wss://live.insegnai.ch';
}

// ══════════════════════════════════════════════════════════════════════════
// ORGANIZZAZIONE FILE (010) — cartella madre unica "MappAI - file"
// ---------------------------------------------------------------------------
// OPT-IN: finché `filesOrganized` !== true in mappai-settings.json TUTTI i path
// restano quelli storici (~/Documents/MappAI - *) → zero regressioni. Dopo il
// setup (posizione scelta + migrazione) tutto vive dentro <posizione>/MappAI - file/.
// I vault utente scelti a mano (pickFolder → activeVaultPath assoluto) NON sono
// toccati: qui governiamo solo le cartelle app-managed + il vault di default.
// ══════════════════════════════════════════════════════════════════════════
function settingsPath() { return path.join(app.getPath('userData'), 'mappai-settings.json'); }
function readSettings() {
    try {
        const p = settingsPath();
        if (!fs.existsSync(p)) return {};
        return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
    } catch (e) { return {}; }
}
function writeSettings(patch) {
    try {
        const next = Object.assign({}, readSettings(), patch || {});
        fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
        fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2));
        return next;
    } catch (e) { console.error('[files] writeSettings', e); return readSettings(); }
}

function documentsDir() { return app.getPath('documents'); }
// Feature attiva solo dopo il setup (posizione scelta + flag esplicito).
function filesOrganized() {
    const s = readSettings();
    return s.filesOrganized === true && typeof s.filesRoot === 'string' && !!s.filesRoot;
}
// Cartella madre "MappAI - file" (sotto la posizione scelta, o Documents di default).
function mappaiRootDir() {
    const s = readSettings();
    return path.join((filesOrganized() ? s.filesRoot : documentsDir()), FilesCore.ROOT_FOLDER);
}
function subDir(kind) { return path.join(mappaiRootDir(), FilesCore.SUB[kind]); }

// ADR 0039. Solo il setup esplicito può ricreare una radice configurata.
function cartellaReale(dir, crea = false) {
    let st = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!st && crea) {
        fs.mkdirSync(dir, { mode: 0o700 });
        st = fs.lstatSync(dir);
    }
    if (!st?.isDirectory()) throw new Error('Cartella non disponibile o collegata: ' + dir);
    return dir;
}

function preparaProgetti() {
    const root = cartellaReale(mappaiRootDir(), !filesOrganized());
    return cartellaReale(path.join(root, FilesCore.SUB.projects), true);
}

function configuraProgetti(filesRoot) {
    if (copieInCorso.size) throw new Error('Copia in corso. Riprova dopo il salvataggio.');
    const root = cartellaReale(path.join(cartellaReale(filesRoot), FilesCore.ROOT_FOLDER), true);
    const base = cartellaReale(path.join(root, FilesCore.SUB.projects), true);
    completaSpostamento(base);
    const settings = writeSettings({ filesRoot, filesOrganized:true, struttura:2 });
    if (settings.filesRoot !== filesRoot || !filesOrganized()) throw new Error('Posizione non salvata.');
    if (_sessioneAperta) apriSessione();
    return { success:true, rootDir:root, projectsBaseDir:base, moved:0, skipped:0, vaultMap:{} };
}

function leggiIndiceProgetto(dir) {
    const file = path.join(dir, 'index.yaml');
    if (!fs.lstatSync(file).isFile()) throw new Error('Indice non valido');
    const doc = yaml.load(fs.readFileSync(file, 'utf8'));
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) ||
        !(typeof doc.rootNodeLabel === 'string' || typeof doc.extractionMode === 'string'))
        throw new Error('Indice MappAI illeggibile.');
    return doc;
}

function inventarioAnnuale(rigoroso = false) {
    const base = preparaProgetti(), unici = new Map(), doppi = new Set(), errori = [];
    for (const anno of fs.readdirSync(base)) {
        if (!/^\d{4}-\d{4}$/.test(anno)) continue;
        const annoDir = cartellaReale(path.join(base, anno));
        for (const voce of fs.readdirSync(annoDir, { withFileTypes:true })) {
            if (voce.name.startsWith('.') || voce.isFile()) continue;
            const fullPath = path.join(annoDir, voce.name);
            try {
                cartellaReale(fullPath);
                if (!fs.lstatSync(path.join(fullPath,'index.yaml'),{throwIfNoEntry:false})) continue;
                const doc = leggiIndiceProgetto(fullPath);
                if (!doc.progetto) continue; // Copia manuale del vecchio formato, importabile esplicitamente.
                const progetto = FilesCore.progettoDaIndice(doc, anno);
                const id = doc.projectId;
                if (!FilesCore.idProgettoValido(id)) throw new Error('ID non valido');
                if (unici.has(id)) { doppi.add(id); throw new Error('ID duplicato ' + id); }
                const costi = doc.generationUsage?.costRecords;
                const runIds = [...new Set((Array.isArray(costi) ? costi : []).map(r => r?.runId).filter(Boolean))];
                unici.set(id, {
                    projectId:id, progetto, fullPath, folderName:voce.name, classDir:progetto.classDir || null,
                    discDir:FilesCore.disciplineFolder(progetto.materia) || null,
                    studentDir:progetto.tipo === 'allievo' ? progetto.destinatario : null,
                    classeDichiarata:progetto.classe, materiaDichiarata:progetto.materia, runIds,
                    extractionMode:doc.extractionMode || 'mindmap', dossier:!!doc.dossier,
                    rootNodeLabel:doc.rootNodeLabel || progetto.titolo, lastUpdated:doc.lastUpdated || '',
                    mtime:fs.statSync(path.join(fullPath, 'index.yaml')).mtimeMs
                });
            } catch (e) { errori.push(anno + '/' + voce.name + ' — ' + e.message); }
        }
    }
    for (const id of doppi) unici.delete(id);
    if (errori.length) {
        if (rigoroso) throw new Error(errori.join('\n'));
        console.warn('[Progetti] Esclusi dall’inventario', errori);
    }
    return [...unici.values()];
}

function progettoGestito(dir, id) {
    if (!dir || !path.isAbsolute(dir)) return null;
    const parti = path.relative(mapsBaseDir(), dir).split(path.sep);
    if (parti.length !== 2 || parti.some(s => s.startsWith('.'))) return null;
    return inventarioAnnuale().find(v => (!id || v.projectId === id) &&
        NomeCartellaCore.stessoPercorso(v.fullPath, path.resolve(dir))) || null;
}

function registroProgetti() {
    const f = classiFile();
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : { classes:[] };
}

function archiviato(id) {
    return (registroProgetti().archivedClasses || []).some(c => c.projectIds?.includes(id));
}

function verificaDestinatario(p) {
    if (!p) throw new Error('Seleziona una destinazione annuale.');
    FilesCore.verificaProgetto(p, p.anno);
    if (p.tipo !== 'classe') return;
    const classi = registroProgetti().classes.filter(c => c.id === p.destinatario);
    const c = classi[0];
    if (classi.length !== 1 || c.name !== p.classe || (c.sede || '') !== p.sede ||
        (c.year && FilesCore.annoProgetto(c.year) !== p.anno) ||
        FilesCore.mapClassFolder(c.sede,c.name,c.classDir) !== p.classDir)
        throw new Error('Classe o anno cambiati. Verifica la destinazione.');
}

function destinazioneAnnuale(progetto, origine, riservati = []) {
    const base = preparaProgetti();
    const anno = path.join(base, FilesCore.annoProgetto(progetto.anno));
    const fratelli = fs.lstatSync(anno,{throwIfNoEntry:false}) ? fs.readdirSync(cartellaReale(anno)) : [];
    const altri = fratelli.filter(n => !origine || !NomeCartellaCore.stessoPercorso(path.join(anno,n), origine));
    const libero = NomeCartellaCore.nomeLibero(FilesCore.nomeProgetto(progetto), altri, riservati);
    return path.join(anno, libero.nome);
}

function riservaIdentita() {
    const registro = registroProgetti(), ids = new Set();
    for (const c of registro.archivedClasses || []) for (const id of c.projectIds || []) ids.add(id);
    for (const v of registro.riusoInCorso?.cartelle || []) ids.add(v.id);
    for (const elenco of Object.values(registro.riusi || {})) for (const id of elenco) ids.add(id);
    function visita(dir) {
        const stat = fs.lstatSync(dir, {throwIfNoEntry:false});
        if (!stat?.isDirectory()) return;
        for (const f of fs.readdirSync(dir,{withFileTypes:true})) {
            const full = path.join(dir,f.name);
            if (f.isDirectory()) visita(full);
            if (f.isFile() && f.name === 'session.json') {
                const id = JSON.parse(fs.readFileSync(full,'utf8')).projectId;
                if (FilesCore.idProgettoValido(id)) ids.add(id);
            }
        }
    }
    for (const r of studyRootsForListing()) visita(r.dir);
    return ids;
}

function verificaNuovoId(id) {
    if (!FilesCore.idProgettoValido(id) || inventarioAnnuale(true).some(v => v.projectId === id) ||
        riservaIdentita().has(id)) throw new Error('Identità del progetto non disponibile.');
}

// Non seguire collegamenti, neppure negli allegati o nelle cartelle nascoste.
function verificaAlbero(dir, impronta = false) {
    const hash = crypto.createHash('sha256');
    function visita(d) {
        for (const nome of fs.readdirSync(d).sort()) {
            const p = path.join(d, nome), st = fs.lstatSync(p);
            if (st.isDirectory()) {
                if (path.relative(dir,p).split(path.sep)[0] !== '.versioni' &&
                    fs.existsSync(path.join(p,'index.yaml'))) throw new Error('Seleziona un singolo vault.');
                visita(p);
            } else if (!st.isFile() || st.nlink !== 1) throw new Error('File o collegamento non ammesso: ' + nome);
            else if (impronta) hash.update(JSON.stringify([path.relative(dir,p),st.size])).update(fs.readFileSync(p));
        }
    }
    visita(cartellaReale(dir));
    return hash.digest('hex');
}

function pubblicaProgetto(pronto, finale) {
    cartellaReale(path.dirname(finale), true);
    if (fs.lstatSync(finale, {throwIfNoEntry:false})) throw new Error('Destinazione occupata');
    fs.renameSync(pronto, finale);
}
const copieInCorso = new Set();

function datiAnnuali(doc, progetto, projectId, profilo) {
    let userProfile = null;
    if (progetto.tipo === 'allievo') {
        const id = progetto.profiloId;
        const stessaScheda = id ? profilo?.profiloId === id : profilo?.nickname === progetto.destinatario;
        userProfile = { ...(stessaScheda ? profilo : {}), nickname:progetto.destinatario, ...(id && { profiloId:id }) };
        delete userProfile.nomeProgettiPreId;
    }
    return { ...doc, projectId, progetto, classe:progetto.classe, materia:progetto.materia,
        userProfile };
}

function scriviDestinazione(dir, progetto, id, profilo) {
    const doc = leggiIndiceProgetto(dir);
    if (doc.projectId !== id) throw new Error('Identità cambiata');
    scriviAtomico(path.join(dir, 'index.yaml'), yaml.dump(datiAnnuali(doc,progetto,id,profilo),{lineWidth:-1}));
}

function preparaSalvataggio(dir, dati) {
    if (!dir || !path.isAbsolute(dir) || !dati) throw new Error('Destinazione mancante');
    for (const n of [...(dati.nodes || []), ...(dati.studySets || [])]) {
        if (/[\\/\0]/.test(String(n.id))) throw new Error('Identificativo file non valido');
    }
    // Esportazione Jigsaw del docente. Solo una nuova sottocartella nella
    // posizione appena selezionata, senza accesso ai progetti preesistenti.
    if (dati.branchFolders && !dati.progetto && !dati.projectId && destinazioneRamo(dir)) {
        if (fs.lstatSync(dir,{throwIfNoEntry:false})) throw new Error('Destinazione occupata');
        const tmp = fs.mkdtempSync(path.join(path.dirname(dir),'.ramo-'));
        return { tmp, finale:dir, dati, ramo:true };
    }
    const attuale = progettoGestito(dir);
    if (attuale) {
        if (archiviato(attuale.projectId))
            throw new Error('Progetto archiviato. Usa il comando Riusa.');
        if (dati.progetto || (dati.projectId && dati.projectId !== attuale.projectId))
            throw new Error('Progetto già presente o cambiato');
        verificaAlbero(dir);
        const indice = leggiIndiceProgetto(dir);
        return { dati:datiAnnuali(dati, attuale.progetto, attuale.projectId, indice.userProfile) };
    }
    verificaDestinatario(dati.progetto);
    verificaNuovoId(dati.projectId);
    const finale = destinazioneAnnuale(dati.progetto);
    if (!NomeCartellaCore.stessoPercorso(finale,dir)) throw new Error('Destinazione cambiata. Riprova.');
    const tmp = fs.mkdtempSync(path.join(preparaProgetti(), '.crea-'));
    return { tmp, finale, dati:datiAnnuali(dati,dati.progetto,dati.projectId,dati.userProfile) };
}

/* LA STRUTTURA DELLA BETA.8 (0104, ADR 0023): «MappAI - file» con Allievi,
   Classi (le classi, Senza classe, Credenziali) e Sistema (tutto il resto che
   l'app scrive). Vale quando la riorganizzazione è avvenuta: `struttura: 2` nelle
   impostazioni, scritto da `riorganizzaStruttura` e tolto da «Torna alla
   struttura di prima». L'interruttore `mappai_struttura_v2` ('0' = spento) vive
   nelle stesse impostazioni (N7): la riorganizzazione gira prima della finestra,
   quando localStorage non c'è ancora. Governa se la riorganizzazione PARTE; le
   basi seguono `struttura`, cioè dove stanno davvero i file. */
function strutturaAccesa() { return readSettings().mappai_struttura_v2 !== '0'; }
function strutturaV2() { return filesOrganized() && readSettings().struttura === 2; }
function sistemaDir(...segs) { return path.join(mappaiRootDir(), FilesCore.SUB.system, ...segs); }
function credenzialiDir() { return path.join(subDir('classes'), FilesCore.CREDENZIALI); }
/* Dove scrive l'app ciò che NON è un progetto e stava in Mappe/: i contenitori di
   ripiego (Chat, Quiz e Flashcard, Studio Attivo: N2) e le copie mm_/kg_ (N1). */
function ripiegoDir(nome) { return sistemaDir(nome); }
function copieMappeDir() { return sistemaDir(FilesCore.COPIE_MAPPE); }

// ADR 0039. Progetti ha una sola posizione. Il flag strutturaV2 resta
// pertinente agli altri archivi, fra cui il registro e le attività.
function mapsBaseDir()     { return subDir('projects'); }
function sharedBaseDir()   { return filesOrganized() ? (strutturaV2() ? sistemaDir(FilesCore.SUB.shared) : subDir('shared')) : path.join(documentsDir(), 'MappAI - Materiali docente'); }
function classesBaseDir()  { return filesOrganized() ? subDir('classes')  : path.join(documentsDir(), 'MappAI - Classi'); }
function gardensBaseDir()  { return filesOrganized() ? (strutturaV2() ? sistemaDir(FilesCore.SUB.gardens) : subDir('gardens')) : path.join(documentsDir(), 'MappAI - Knowledge Garden'); }
function activityBaseDir() { return strutturaV2() ? sistemaDir(FilesCore.SUB.activity) : subDir('activity'); } // usata solo in modalità organizzata
// Allievi (2/8): la tessera di accesso di ogni allievo. Nessuna cartella
// storica da migrare — chi ha già organizzato i file non ce l'ha, quindi si
// crea alla prima scrittura (class-doc-save), non al setup.
function studentsBaseDir() { return filesOrganized() ? subDir('students') : path.join(documentsDir(), 'MappAI - Allievi'); }

// Cartella di UNA sessione di studio (live/tutor/lavagna).
//   organizzata → Attività di studio/<Classe>/<AAAA-MM-GG · Attività · Mappa (— ramo)>
//   storica     → <base legacy>/<slug flat storico>  (invariato → resume compatibile)
function studySessionDir(o) {
    o = o || {};
    if (filesOrganized()) {
        const segs = FilesCore.sessionRelPath({ className: o.className, activity: o.activity, map: o.name, scope: o.scope, date: Date.now() });
        return path.join(activityBaseDir(), ...segs.slice(1));   // 0104: segs[0] è «Attività di studio», la base lo sa già
    }
    return path.join(documentsDir(), o.legacyBase, o.legacySlug);
}

function bootPrimaryWindow() {
    if (legacyLauncherEnabled()) createLauncherWindow();
    else createWindow();
}

// ── Confini delle finestre (0123, lotto 1; packet 0028) ──────────────────────
// Le regole stanno in `mappai-confini-core.js`; qui si applicano a OGNI webContents che
// nasce (finestra principale, avvio, Studio, i popup delle stampe, le finestre nascoste
// delle stampe in PDF):
//  - una finestra nuova: dell'app → si apre; esterna → browser di sistema; altro → niente;
//  - una navigazione del riquadro principale: solo un file sotto la radice dell'app (la
//    ricarica di HOME); il resto si ferma, e l'esterno va al browser — la finestra col
//    ponte `electronAPI` non lascia mai l'app. Una figlia (window.open: ha `opener` alla
//    nascita, nasce senza ponte) carica anche i report LIVE su 127.0.0.1, i PDF in
//    blob: e le stampe su about: (packet 0129: prima restava bianca);
//  - una cornice interna (iframe): si ferma solo ciò che è esterno o che non si apre.
// Prima: `allow` a tutto in createWindow, nessun will-navigate, nessun gestore dei permessi.
const RADICE_APP = pathToFileURL(__dirname).href;
function guardiaFinestre(contents) {
    const apriFuori = (url) => shell.openExternal(url).catch(e => console.warn('[finestre] apertura esterna fallita:', url, e.message));
    contents.setWindowOpenHandler(({ url }) => {
        const esito = Confini.apertura(url);
        if (esito === 'app') return { action: 'allow' };
        if (esito === 'esterno') apriFuori(url);
        else console.warn('[finestre] finestra rifiutata:', url);
        return { action: 'deny' };
    });
    const ferma = (event, url, cornice) => {
        event.preventDefault();
        if (Confini.apertura(url) === 'esterno') apriFuori(url);
        else console.warn('[finestre] navigazione rifiutata' + (cornice ? ' (cornice)' : '') + ':', url);
    };
    const figlia = !!contents.opener;
    contents.on('will-navigate', (event, url) => {
        if (!Confini.navigazioneAmmessa(url, { radiceApp: RADICE_APP, figlia })) ferma(event, url, false);
    });
    contents.on('will-frame-navigate', (event) => {
        if (event.isMainFrame) return;                       // il riquadro principale lo tratta will-navigate
        if (Confini.apertura(event.url) !== 'app') ferma(event, event.url, true);
    });
}
app.on('web-contents-created', (_event, contents) => guardiaFinestre(contents));

// I permessi del browser (microfono, notifiche, posizione…): negati, salvo gli appunti.
// Ogni negato si legge nella console di main, così al gate si vede se una funzione ne chiedeva uno.
function impostaPermessi() {
    session.defaultSession.setPermissionRequestHandler((_contents, permesso, rispondi) => {
        const ok = Confini.permessoAmmesso(permesso);
        if (!ok) console.warn('[permessi] negato:', permesso);
        rispondi(ok);
    });
}

app.whenReady().then(() => {
    impostaPermessi();       // 0123: la sessione esiste solo da qui
    try {
        completaSpostamento(preparaProgetti());
        apriSessione();
    } catch (e) { console.warn('[Progetti]', e.message); }
    bootPrimaryWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            bootPrimaryWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// ── Helper AI condiviso (007) ──────────────────────────────────────────────
// Chiamata provider SENZA side-effect: usata dagli IPC generate-* (below,
// comportamento invariato) e dal tutor-server in-process (la chiave API resta
// confinata al main — mai serializzata verso i telefoni).
async function callGemini({ apiKey, payload, model }) {
    const modelName = model || "gemini-2.0-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
    // Rimuove i marker interni (chiavi con prefisso "_", es. _respectTemp usato dal bridge
    // Infomaniak) dal generationConfig: l'API Gemini rifiuta i campi sconosciuti (400).
    if (payload && payload.generationConfig && Object.keys(payload.generationConfig).some(k => k[0] === '_')) {
        const gc = {};
        for (const k of Object.keys(payload.generationConfig)) { if (k[0] !== '_') gc[k] = payload.generationConfig[k]; }
        payload = Object.assign({}, payload, { generationConfig: gc });
    }
    try {
        const response = await axios.post(url, payload, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 600000 // 10 minutes timeout for complex maps
        });
        return response.data;
    } catch (error) {
        let errorMsg = error.message;
        if (error.response && error.response.data) {
            errorMsg = JSON.stringify(error.response.data);
        }
        const err = new Error(errorMsg);
        err.status = error.response && error.response.status;
        throw err;
    }
}

async function callModel({ provider, apiKey, payload, model, productId }) {
    if (provider === 'infomaniak') return callInfomaniakChat({ apiKey, payload, productId });
    return callGemini({ apiKey, payload, model });
}

// IPC handler for proxying Gemini requests
ipcMain.handle('generate-gemini', async (event, { apiKey, payload, model }) => {
    const statusPath = path.join(__dirname, '.gemini_status.json');
    const updateStatus = (data) => {
        try { fs.writeFileSync(statusPath, JSON.stringify({ ...data, timestamp: Date.now() })); } catch(e) {}
    };

    const modelName = model || "gemini-2.0-flash";
    updateStatus({ state: 'started', model: modelName, message: 'Richiesta inviata a Google...' });

    try {
        const data = await callGemini({ apiKey, payload, model });
        updateStatus({ state: 'completed' });
        return data;
    } catch (error) {
        updateStatus({ state: 'error', message: error.message });
        throw new Error(error.message);
    }
});

// Chiamata Infomaniak (stream SSE obbligatorio per bypassare il Gateway Timeout).
// Estratta dall'IPC per essere riusata dal tutor-server (007).
async function callInfomaniakChat({ apiKey, payload, productId, guardia }) {
    // Infomaniak endpoint: https://api.infomaniak.com/2/ai/{product_id}/openai/v1/chat/completions
    const url = `https://api.infomaniak.com/2/ai/${productId}/openai/v1/chat/completions`;

    /* 0091: la GUARDIA DEL SILENZIO (mappai-sse-core.js). Conta da quando parte
       la richiesta: se la risposta non arriva, o lo stream smette di mandare
       dati senza chiudersi, la chiamata si chiude con un errore leggibile invece
       di restare aperta per sempre. `guardia === false` (renderer:
       localStorage.mappai_infomaniak_guardia = '0') = la chiamata di prima. */
    const conGuardia = guardia !== false;
    const annulla = conGuardia ? new AbortController() : null;
    let stream = null;
    let rifiutaStream = null;
    let scaduta = null;
    const sentinella = conGuardia ? SseCore.creaGuardia(Object.assign(
        SseCore.tempiGuardia(process.env.MAPPAI_INFOMANIAK_GUARDIA_MS), {
            alloScadere: (info) => {
                scaduta = info;
                console.warn('[Infomaniak] Nessun dato da', info.secondi, 's',
                    info.primoDato ? '(prima risposta)' : '(stream fermo)', '| modello:', payload.model,
                    '→ richiesta interrotta');
                if (rifiutaStream) rifiutaStream(new Error(SseCore.messaggioGuardia(info.secondi)));
                if (stream) { try { stream.destroy(); } catch (_) { } }
                try { annulla.abort(); } catch (_) { }
            }
        })) : null;

    try {
        // Forza stream per bypassare il Gateway Timeout
        payload.stream = true;

        if (sentinella) sentinella.avvia();
        const response = await axios.post(url, payload, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            responseType: 'stream',
            ...(annulla ? { signal: annulla.signal } : {})
        });

        return new Promise((resolve, reject) => {
            const lettore = SseCore.creaLettoreSSE();
            stream = response.data;
            rifiutaStream = reject;
            /* scaduta fra le intestazioni e qui: niente da leggere */
            if (scaduta) {
                reject(new Error(SseCore.messaggioGuardia(scaduta.secondi)));
                try { stream.destroy(); } catch (_) { }
                return;
            }

            response.data.on('data', (chunk) => {
                if (sentinella) sentinella.tocca();
                lettore.aggiungi(chunk);
            });

            response.data.on('end', () => {
                if (sentinella) sentinella.ferma();
                lettore.chiudi();
                // Il formato standard atteso da InfomaniakBridge (lo ricostruisce il core)
                const risposta = lettore.risposta(payload.model);
                const { finishReason, righeScartate, ultimoChunk } = lettore.stato();
                // Diagnostica: stream vuoto = problema lato provider (param rifiutati, ecc.)
                if (!risposta.choices[0].message.content) {
                    console.warn('[Infomaniak] Stream VUOTO. finish_reason:',
                        finishReason || 'ASSENTE', '| righe data: scartate:', righeScartate,
                        '| lastChunk:', JSON.stringify(ultimoChunk));
                    console.warn('[Infomaniak] Payload inviato (max_tokens, model):',
                        payload.max_tokens, payload.model,
                        '| response_format:', JSON.stringify(payload.response_format));
                } else if (righeScartate || !finishReason) {
                    // Testo arrivato ma forse monco: il ripiego 'stop' nasconderebbe un troncamento
                    console.warn('[Infomaniak] Stream anomalo. finish_reason:',
                        finishReason || 'ASSENTE (ripiego stop)', '| righe data: scartate:', righeScartate,
                        '| lastChunk:', JSON.stringify(ultimoChunk));
                }
                resolve(risposta);
            });

            response.data.on('error', (err) => {
                if (sentinella) sentinella.ferma();
                reject(new Error(scaduta ? SseCore.messaggioGuardia(scaduta.secondi) : err.message));
            });
        });

    } catch (error) {
        if (sentinella) sentinella.ferma();
        // La richiesta annullata dalla guardia prima della risposta: il messaggio è il suo
        if (scaduta) throw new Error(SseCore.messaggioGuardia(scaduta.secondi));
        let errorMsg = error.message;
        if (error.response) {
            const status = error.response.status;
            // Con responseType:'stream', error.response.data è uno stream — non serializzabile.
            // Leggiamo il body come testo.
            try {
                const bodyText = await new Promise((resolve) => {
                    let buf = '';
                    error.response.data.on('data', c => buf += c.toString());
                    error.response.data.on('end', () => resolve(buf));
                    error.response.data.on('error', () => resolve(''));
                });
                console.error("Infomaniak Full Error Data:", bodyText);
                errorMsg = `Infomaniak Error (${status}): ${bodyText}`;
            } catch (_) {
                errorMsg = `Infomaniak Error (${status}): ${error.message}`;
            }
        }
        console.error("Infomaniak API Error:", errorMsg);
        const err = new Error(errorMsg);
        err.status = error.response && error.response.status;
        throw err;
    }
}

// IPC handler for proxying Infomaniak requests (delega a callInfomaniakChat)
ipcMain.handle('generate-infomaniak', async (event, { apiKey, payload, productId, guardia }) => {
    return callInfomaniakChat({ apiKey, payload, productId, guardia });
});

// IPC handler per embeddings Infomaniak (default: bge-multilingual-gemma2).
// Endpoint: /openai/v1/embeddings (OpenAI-compatible, no streaming).
ipcMain.handle('generate-embeddings-infomaniak', async (event, { apiKey, productId, model, texts, strictOrder }) => {
    const url = `https://api.infomaniak.com/2/ai/${productId}/openai/v1/embeddings`;
    const payload = {
        model: model || 'bge-multilingual-gemma2',
        input: Array.isArray(texts) ? texts : [String(texts || '')]
    };
    try {
        const response = await axios.post(url, payload, {
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            timeout: 30000
        });
        const data = response.data || {};
        let embeddings;
        if (strictOrder === true) {
            const rows = data.data;
            if (!Array.isArray(rows) || rows.length !== payload.input.length) {
                throw new Error('Risposta embeddings incompleta');
            }
            embeddings = new Array(payload.input.length);
            const seen = new Set();
            for (const item of rows) {
                const index = item && item.index;
                if (!Number.isInteger(index) || index < 0 || index >= embeddings.length || seen.has(index)) {
                    throw new Error('Indici embeddings assenti, duplicati o fuori intervallo');
                }
                seen.add(index);
                embeddings[index] = item.embedding;
            }
        } else {
            embeddings = (data.data || []).map(item => item.embedding);
        }
        return {
            embeddings,
            model: data.model || payload.model,
            usage: data.usage || null
        };
    } catch (error) {
        const msg = error.response?.data?.error?.message || error.message;
        const code = error.response?.status || 'N/A';
        throw new Error(`Infomaniak Embeddings Error (${code}): ${msg}`);
    }
});

/* ── IL RERANKER DI INFOMANIAK (16/9/26) ─────────────────────────────────────
   Una domanda, un elenco di frasi, un voto per frase (formato Cohere Rerank v2:
   developer.infomaniak.com/docs/api/post/2/ai/{product_id}/cohere/v2/rerank).
   ⚠️ Si usa con le credenziali Infomaniak ANCHE quando la generazione gira su
   Google Gemini: chi chiama non guarda il provider (richiesta di Giacomo, 16/9).
   ⚠️ Non lancia: restituisce { ok:false, status, retryAfter, message }. Un errore
   che attraversa l'IPC perde tutto tranne il messaggio, e chi chiama deve sapere
   se è un 429 da aspettare o un token sbagliato da segnalare.
   maxRedirects 0: un reindirizzamento non deve portare il token altrove. */
ipcMain.handle('rerank-infomaniak', async (event, { apiKey, productId, query, documents, model }) => {
    const prodotto = String(productId || '').trim();
    if (!apiKey) return { ok: false, status: 0, retryAfter: 0, message: 'token Infomaniak mancante' };
    if (!/^\d+$/.test(prodotto)) return { ok: false, status: 0, retryAfter: 0, message: 'Product ID Infomaniak mancante o non numerico' };
    if (!Array.isArray(documents) || !documents.length) return { ok: true, scores: [], usage: null, model: null };
    const url = `https://api.infomaniak.com/2/ai/${prodotto}/cohere/v2/rerank`;
    try {
        const response = await axios.post(url, {
            model: model || 'BAAI/bge-reranker-v2-m3',
            query: String(query || ''),
            documents: documents.map(d => String(d == null ? '' : d))
        }, {
            headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            timeout: 60000,
            maxRedirects: 0
        });
        const data = response.data || {};
        const scores = new Array(documents.length).fill(null);
        (Array.isArray(data.results) ? data.results : []).forEach(r => {
            if (r && Number.isInteger(r.index) && r.index >= 0 && r.index < scores.length && typeof r.relevance_score === 'number') scores[r.index] = r.relevance_score;
        });
        return { ok: true, scores, usage: data.usage || null, model: data.model || null };
    } catch (error) {
        const res = error.response;
        const err = res && res.data && res.data.error;
        const message = (typeof err === 'string' ? err : err && (err.description || err.message || err.code))
            || (res && res.data && res.data.message) || error.message || 'errore sconosciuto';
        return { ok: false, status: (res && res.status) || 0, retryAfter: Number(res && res.headers && res.headers['retry-after']) || 0,
            message: String(message).split(String(apiKey)).join('«token»') };
    }
});

// IPC handler per embeddings Google (default: gemini-embedding-001).
// Endpoint: batchEmbedContents (fino a 100 richieste per chiamata).
ipcMain.handle('generate-embeddings-google', async (event, { apiKey, model, texts }) => {
    const modelName = model || 'gemini-embedding-001';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:batchEmbedContents?key=${apiKey}`;
    const payload = {
        requests: (Array.isArray(texts) ? texts : [String(texts || '')]).map(t => ({
            model: `models/${modelName}`,
            content: { parts: [{ text: String(t || '') }] },
            taskType: 'SEMANTIC_SIMILARITY',
            outputDimensionality: 768
        }))
    };
    try {
        const response = await axios.post(url, payload, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 30000
        });
        const data = response.data || {};
        const embeddings = (data.embeddings || []).map(item => item.values);
        return {
            embeddings,
            model: modelName,
            usage: null
        };
    } catch (error) {
        const msg = error.response?.data?.error?.message || error.message;
        const code = error.response?.status || 'N/A';
        throw new Error(`Google Embeddings Error (${code}): ${msg}`);
    }
});

// IPC handler for listing available Infomaniak models
ipcMain.handle('list-infomaniak-models', async (event, { apiKey, productId }) => {
    const catalogue = require('./public/js/mappai-catalogo-core.js');
    const base = 'https://api.infomaniak.com';
    const endpoint = suffix => '/1/ai/models?has_endpoint=' + encodeURIComponent('post/2/ai/{product_id}/openai/v1/' + suffix);
    const paths = [`/2/ai/${encodeURIComponent(productId)}/openai/v1/models`, '/1/ai/models', endpoint('chat/completions'), endpoint('embeddings')];
    try {
        const responses = await Promise.all(paths.map(path => axios.get(base + path, {
            headers: { Authorization: `Bearer ${apiKey}` }, timeout: 30000
        })));
        const rows = responses.map(response => {
            if (!Array.isArray(response.data?.data)) throw new Error('invalid_catalogue');
            return response.data.data;
        });
        if (rows[0].some(m => typeof m.id !== 'string') || rows.slice(1).some(list => list.some(m => typeof m.name !== 'string'))) {
            throw new Error('invalid_catalogue');
        }
        return catalogue.catalogue(rows[0], { all: rows[1], chat: rows[2], embeddings: rows[3] });
    } catch (error) {
        // Non propagare errori Axios con URL, credenziali o corpo della risposta.
        const status = Number(error.response?.status);
        throw new Error('Catalogo Infomaniak non aggiornato' + (status ? ` (HTTP ${status})` : '') + '.');
    }
});

// IPC handler for listing available Gemini models
ipcMain.handle('list-models', async (event, { apiKey }) => {
    return new Promise((resolve, reject) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;

        const req = https.request(url, {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' }
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try {
                        const parsed = JSON.parse(data);
                        // I modelli di chat (generateContent) e quelli dei vettori (embedContent, 10/10/26):
                        // `servizi` dice al renderer quali sono quali — la tendina principale li separa
                        // già per nome, il deposito `gemini_embedding_models` della Cabina per servizio.
                        const models = (parsed.models || [])
                            .filter(m => Array.isArray(m.supportedGenerationMethods)
                                && (m.supportedGenerationMethods.includes('generateContent') || m.supportedGenerationMethods.includes('embedContent')))
                            .map(m => ({
                                id: m.name.replace('models/', ''),
                                displayName: m.displayName || m.name.replace('models/', ''),
                                description: m.description || '',
                                servizi: m.supportedGenerationMethods.slice()
                            }));
                        resolve(models);
                    } catch(e) {
                        reject(new Error("Errore parsing lista modelli"));
                    }
                } else {
                    reject(new Error(`Errore Server ${res.statusCode}: ${data}`));
                }
            });
        });

        req.on('error', (e) => reject(e));
        req.setTimeout(30000, () => { req.abort(); reject(new Error("Timeout")); });
        req.end();
    });
});

ipcMain.handle('open-external', async (event, url) => {
    // 0123 (lotto 1; packet 0027): solo http, https e mailto — un `file:` o uno schema
    // come `smb:` lancerebbe ciò che indica, col renderer che decide che cosa.
    if (!Confini.schemaEsterno(url)) {
        console.warn('[finestre] open-external rifiutato:', url);
        return { success: false, error: 'indirizzo non ammesso: si aprono solo http, https e mailto' };
    }
    try {
        await shell.openExternal(url);
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// ===================== VISIONE: preparare un'immagine (20/8) ===============
// UN handler sottile (invariante 19): convertire e ridurre un file in qualcosa
// che si possa mostrare e mandare al modello. La lettura vera passa da
// `fetchModelAPI` nel renderer (Gemini): il choke point registra i consumi e
// applica la taratura da sé, e qui non serve un secondo client HTTP.
// (20/8 sera: il motore locale Ollama è stato tolto — restava un programma da
// installare e accendere a mano; Gemini è già configurato e legge meglio.)
// Le regole — formati, misure, guasti — stanno in `mappai-visione-core.js`.
//
// `sips` serve ancora anche con Gemini: l'HEIC il modello lo accetta, ma
// **Chromium non lo decodifica** — e l'immagine va mostrata nella scheda e
// incorporata nei documenti.

const { execFile } = require('child_process');

function _visioneTmpDir() {
    const d = path.join(app.getPath('userData'), 'visione-tmp');
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* esiste già */ }
    return d;
}

// `sips` è nel Mac e converte HEIC e TIFF, che né Chromium né llama.cpp sanno
// decodificare. Fuori da macOS non c'è: jpg e png passano letti e basta, gli
// altri due DICONO perché no invece di fallire con un errore di libreria.
ipcMain.handle('immagine-prepara', async (event, { path: filePath, quale }) => {
    try {
        if (!filePath || typeof filePath !== 'string') return { ok: false, motivo: 'percorso-mancante' };
        const nome = path.basename(filePath);
        if (!VisioneCore.accetta(nome)) return { ok: false, motivo: 'formato-non-supportato' };
        // 0123 lotto 4: la foto viene dalla finestra di sistema; mai da una cartella nascosta
        if (!fonteAmmessa(filePath, VisioneCore.ESTENSIONI)) return { ok: false, motivo: 'fuori' };

        let st;
        try { st = fs.statSync(filePath); }
        catch (e) { return { ok: false, motivo: 'file-non-trovato' }; }
        if (!st.isFile()) return { ok: false, motivo: 'file-non-trovato' };
        if (st.size > VisioneCore.MAX_BYTE_SORGENTE) return { ok: false, motivo: 'troppo-grande' };

        const prep = VisioneCore.preparazione(quale);
        const serve = VisioneCore.serveConversione(nome);

        // Niente da convertire E già piccola abbastanza? Si legge e basta.
        // (La riduzione la fa comunque `sips`: una foto da 12 MP mandata intera
        // al modello è tempo speso per niente.)
        if (process.platform !== 'darwin') {
            if (serve) return { ok: false, motivo: 'conversione-non-disponibile' };
            const b = fs.readFileSync(filePath);
            return { ok: true, base64: b.toString('base64'), mime: VisioneCore.mimeDi(nome), byte: b.length, convertita: false };
        }

        const fuori = path.join(_visioneTmpDir(),
            'v-' + crypto.randomBytes(6).toString('hex') + (prep.formato === 'jpeg' ? '.jpg' : '.png'));
        await new Promise((risolvi, rifiuta) => {
            execFile('/usr/bin/sips',
                ['-Z', String(prep.maxLato), '-s', 'format', prep.formato, filePath, '--out', fuori],
                { timeout: 60000 },
                (err) => err ? rifiuta(err) : risolvi());
        });
        const buf = fs.readFileSync(fuori);
        // Il temporaneo si cancella SUBITO: è lavoro in corso, non un materiale,
        // e una cartella che cresce e basta è già costata una volta (i clip TTS).
        try { fs.unlinkSync(fuori); } catch (e) { /* pazienza */ }
        return { ok: true, base64: buf.toString('base64'), mime: prep.mime, byte: buf.length, convertita: true };
    } catch (err) {
        return { ok: false, motivo: err.message || String(err) };
    }
});

// Capture current window content as image
ipcMain.handle('capture-page', async () => {
    if (!mainWindow) return null;
    const image = await mainWindow.capturePage();
    return image.toDataURL();
});

// IPC Handler to save JSON automatically
ipcMain.handle('save-map-json', async (event, mapData) => {
    try {
        const saveDir = copieMappeDir();   // 010; 0104 (N1): Sistema/Copie delle mappe con la struttura nuova
        if (!fs.existsSync(saveDir)) {
            fs.mkdirSync(saveDir, { recursive: true });
        }

        // Build filename: mm_ or kg_ prefix + rootNodeLabel keyword
        const prefix = (mapData.extractionMode === 'mindmap') ? 'mm' : 'kg';
        const label = mapData.rootNodeLabel || (mapData.nodes && mapData.nodes[0] ? mapData.nodes[0].label : 'mappa');
        const safeLabel = label.replace(/[^a-z0-9àèéìòù]/gi, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').toLowerCase();
        const fileName = `${prefix}_${safeLabel}.json`;
        const filePath = path.join(saveDir, fileName);

        fs.writeFileSync(filePath, JSON.stringify(mapData, null, 2), 'utf-8');
        return { success: true, path: filePath, folder: saveDir };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC Handler: salva un artefatto intermedio di pipeline (es. checkpoint L1).
// NON tocca il Vault dell'utente: scrive in una cartella "bus" sotto userData,
// organizzata per run. Usato da mappai-l1-checkpoint.js per materializzare lo
// stato tra una fase e l'altra (debug / resume / revisione umana).
ipcMain.handle('save-pipeline-artifact', async (event, { runId, fileName, content }) => {
    try {
        const safeRun = String(runId || 'run').replace(/[^a-z0-9_\-]/gi, '_');
        const safeName = String(fileName || 'artifact.json').replace(/[^a-z0-9_\-.]/gi, '_');
        const baseDir = path.join(app.getPath('userData'), 'MappAI-Pipeline');
        const runDir = path.join(baseDir, safeRun);
        if (!fs.existsSync(runDir)) fs.mkdirSync(runDir, { recursive: true });
        const filePath = path.join(runDir, safeName);
        fs.writeFileSync(filePath, typeof content === 'string' ? content : JSON.stringify(content, null, 2), 'utf-8');
        return { success: true, path: filePath, folder: runDir, baseFolder: baseDir };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC Handler: apre nel file manager la cartella bus di pipeline (root o di un run).
ipcMain.handle('open-pipeline-folder', async (event, { runId } = {}) => {
    try {
        const baseDir = path.join(app.getPath('userData'), 'MappAI-Pipeline');
        let target = baseDir;
        if (runId) {
            const safeRun = String(runId).replace(/[^a-z0-9_\-]/gi, '_');
            const runDir = path.join(baseDir, safeRun);
            if (fs.existsSync(runDir)) target = runDir;
        }
        if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
        await shell.openPath(target);
        return { success: true, path: target };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

/* `save-pdf-to-vault` TOLTO il 23/10/26 (0123 lotto 4, 0027): il preload non lo
   espone dal 25/9 e nessuno lo chiamava; con un `../` nel nome scriveva ovunque.
   Un PDF nel vault passa da `save-vault-file` (percorso relativo sanificato). */

// ── Pipeline «Genera materiali» (011) — 3 handler sottili (I/O + finestra) ──
// Nessuna logica di dominio qui: naming/sanitizzazione/manifest vivono nei moduli
// renderer e in FilesCore/PipelineCore (constitution VI).

// html-to-pdf: HTML stampabile → PDF senza interazione (webContents.printToPDF).
ipcMain.handle('html-to-pdf', async (event, { html, options } = {}) => {
    let win = null;
    try {
        if (!html || typeof html !== 'string') return { ok: false, error: 'html mancante' };
        const opts = options || {};
        win = new BrowserWindow({
            show: false,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
        });
        await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
        /* Si aspetta che i FONT siano davvero pronti, non un tempo a caso: i
           150ms fissi bastavano al layout inline ma non a scaricare un webfont,
           e le emoji delle tessere uscivano in stile di sistema invece che
           Noto/Android (2/8). Tetto a 4s: se la rete non c'è si stampa comunque
           col ripiego, invece di restare appesi. */
        await win.webContents.executeJavaScript(
            'Promise.race([' +
            '  document.fonts ? document.fonts.ready : Promise.resolve(),' +
            '  new Promise(function(r){ setTimeout(r, 4000); })' +
            ']).then(function(){ return true; })'
        ).catch(() => { });
        await new Promise(r => setTimeout(r, 150));   // settle del layout (immagini inline)
        /* ── PDF ACCESSIBILE (11/9/26) ────────────────────────────────────────
           Tutti i 32 PDF di una cartella vera erano privi di albero dei tag e di
           lingua dichiarata: il testo si seleziona, ma un lettore di schermo non
           sa che cosa è un titolo, che cosa una domanda e in che ordine leggere,
           e una voce sintetica può leggere l'italiano con la pronuncia inglese.
           `generateTaggedPDF` fa scrivere a Chromium la struttura ricavandola
           dall'HTML — ed è la ragione per cui i titoli dei documenti stampabili
           devono essere h1/h2/h3 veri e non tutti allo stesso livello.
           `generateDocumentOutline` aggiunge i segnalibri, cioè la navigazione
           per sezioni. Entrambe sono opzioni di Electron (qui la 41): su una
           versione che non le conosce vengono ignorate, non falliscono. */
        const pdf = await win.webContents.printToPDF({
            pageSize: opts.pageSize || 'A4',
            printBackground: true,
            landscape: !!opts.landscape,
            generateTaggedPDF: true,
            generateDocumentOutline: true
        });
        return { ok: true, base64: pdf.toString('base64') };
    } catch (err) {
        return { ok: false, error: err.message };
    } finally {
        if (win) { try { win.destroy(); } catch (e) { /* noop */ } }
    }
});

// save-vault-file: scrittura generica dentro il vault (HTML/MP3/PDF/JSON manifest).
// La sanitizzazione del percorso arriva da FilesCore — main NON reimplementa regole.
/* Le VARIANTI dello stesso materiale in un altro carattere (7/9): quando la pipeline
   scrive «Quiz-MC-Clima - TM Sans.pdf», «Quiz-MC-Clima - TestMe Sans.pdf» e
   «Quiz-MC-Clima.pdf» nella stessa cartella sono lo stesso documento di prima e
   vanno nel Cestino (mai cancellati). Solo `Materiale Studio/<file>`, solo con
   `potaVarianti:true` — che il preload mette da sé leggendo il kill-switch
   `mappai_pota_varianti` del renderer. La regola è in files-core (pura). */
async function potaVariantiCarattere(vaultPath, safe) {
    const segs = safe.split('/');
    if (segs.length !== 2 || segs[0] !== 'Materiale Studio') return [];
    const dir = path.join(vaultPath, 'Materiale Studio');
    let nomi = []; try { nomi = fs.readdirSync(dir).filter(n => n.charAt(0) !== '.'); } catch (e) { return []; }
    const via = FilesCore.variantiDaPotare(nomi, segs[1]);
    for (const n of via) {
        const abs = path.join(dir, n);
        /* prima il Cestino (si può ripescare); se il sistema lo nega (misurato il 7/9:
           `trashItem` su ~/Documents rifiutato senza eccezione sincrona) il file va in
           `Materiale Studio/.vecchi/` — una cartella nascosta che gli elenchi non
           leggono. In nessun caso `unlink`. */
        try { await shell.trashItem(abs); continue; } catch (e) { console.warn('[varianti] Cestino negato per', n, '—', e.message); }
        try {
            const vec = path.join(dir, '.vecchi'); fs.mkdirSync(vec, { recursive: true });
            let dest = path.join(vec, n), k = 2;
            while (fs.existsSync(dest)) { dest = path.join(vec, n.replace(/(\.[^.]+)$/, ' (' + k + ')$1')); k++; }
            fs.renameSync(abs, dest);
        } catch (e) { console.warn('[varianti] non spostato', n, e.message); }
    }
    if (via.length) console.log('[varianti] tolte dalla cartella:', via.join(' · '));
    return via;
}

/* ── I GEMELLI ORFANI (11/9/26) ───────────────────────────────────────────────
   Ogni materiale stampabile lascia in `Materiale Studio/Sorgenti/` un gemello
   `.html`: è la sorgente da cui INSEGNA ristampa il foglio senza le tracce di
   correzione. Il PDF viene potato quando se ne scrive una versione nuova; il
   gemello no, e restava lì per sempre.
   Misurato su una cartella vera: accanto ai sette fogli esportati ce n'erano
   altri sette con 237 domande DIVERSE, rimaste da un giro precedente con un
   altro schema di nomi. Chi apriva la cartella non aveva modo di sapere quali
   fossero quelle buone, e le vecchie contenevano errori gravi (la nomina di
   Guisan spostata al marzo 1939, una risposta modello che contraddiceva la
   fonte).
   La regola è quella che si può verificare: un gemello il cui materiale non
   esiste più è orfano. Il confronto è sul nome senza estensione — è la stessa
   corrispondenza che usa `_relSorgente` per scriverlo.
   ⚠️ Mai `unlink`: Cestino, e se il sistema lo nega la cartella nascosta. */
async function potaSorgentiOrfane(vaultPath) {
    const base = path.join(vaultPath, 'Materiale Studio');
    const dirS = path.join(base, 'Sorgenti');
    let gemelli = [], materiali = [];
    try { gemelli = fs.readdirSync(dirS).filter(n => n.charAt(0) !== '.' && /\.html?$/i.test(n)); } catch (e) { return []; }
    if (!gemelli.length) return [];
    try { materiali = fs.readdirSync(base).filter(n => n.charAt(0) !== '.'); } catch (e) { return []; }
    const senzaExt = n => n.replace(/\.[^.]+$/, '').trim().toLowerCase();
    const vivi = new Set(materiali.map(senzaExt));
    /* ⚠️ MAI toccare un gemello appena scritto. `scriviSorgente` può correre
       PRIMA che il PDF sia sul disco (in ELABORA il gemello si scrive con
       `ifAbsent`): senza questa guardia la potatura cestinerebbe il file nato
       due secondi fa, che è orfano solo perché il suo materiale deve ancora
       arrivare. Due minuti coprono con abbondanza una generazione. */
    const ADESSO = Date.now(), GRAZIA = 120000;
    const recente = (n) => {
        try { return (ADESSO - fs.statSync(path.join(dirS, n)).mtimeMs) < GRAZIA; }
        catch (e) { return true; }        // non leggibile: nel dubbio si tiene
    };
    const orfani = gemelli.filter(g => !vivi.has(senzaExt(g)) && !recente(g));
    for (const n of orfani) {
        const abs = path.join(dirS, n);
        try { await shell.trashItem(abs); continue; } catch (e) { console.warn('[sorgenti] Cestino negato per', n, '—', e.message); }
        try {
            const vec = path.join(dirS, '.vecchi'); fs.mkdirSync(vec, { recursive: true });
            let dest = path.join(vec, n), k = 2;
            while (fs.existsSync(dest)) { dest = path.join(vec, n.replace(/(\.[^.]+)$/, ' (' + k + ')$1')); k++; }
            fs.renameSync(abs, dest);
        } catch (e) { console.warn('[sorgenti] non spostato', n, e.message); }
    }
    if (orfani.length) console.log('[sorgenti] gemelli orfani tolti:', orfani.join(' · '));
    return orfani;
}

/* ── I CONFINI DEL DISCO (23/10/26, packet 0123 lotto 4; 0027) ──────────────────
   Gli sportelli che leggono, scrivono, aprono o copiano un file lo fanno solo
   sotto una di queste radici. La regola è `Confini.sottoRadice` (pura); qui la
   lista, in un punto solo. Le radici: «MappAI - file» (sotto la posizione
   scelta o Documenti: Classi, Allievi, Sistema e le cartelle di prima),
   Documenti (le cartelle storiche «MappAI - Vault», «MappAI - Classi»…, che
   valgono quando i file non sono organizzati) e le cartelle che il docente
   sceglie col dialogo in questa sessione (`radiciScelte`). userData NO, anche se
   il packet la elencava: nessuno sportello riceve dal renderer un percorso lì
   (censimento del 23/10; ci scrive solo main.js, coi percorsi suoi), e come
   radice esporrebbe `mappai-settings.json` a `save-vault-file`.
   `veroPercorso`: il realpath dell'antenato che esiste, più il resto — un
   percorso che sta per nascere (save-vault crea la cartella) si confronta con
   le radici risolte allo stesso modo (/tmp è /private/tmp). */
const radiciScelte = new Set();
const ramiEsportati = new Set();
function destinazioneRamo(dir) {
    const parent = path.dirname(dir);
    return radiciScelte.has(parent) && !dentroDi(dir,[mappaiRootDir()]) &&
        !fs.existsSync(path.join(parent,'index.yaml')) && !!cartellaReale(parent);
}
function ramoScelto(dir) {
    if (!destinazioneRamo(dir)) return false;
    verificaAlbero(dir);
    const indice = leggiIndiceProgetto(cartellaReale(dir));
    return !indice.progetto && !indice.projectId && _vaultWalkMd(path.join(dir,'Nodi')).some(file =>
        fs.existsSync(path.join(path.dirname(file),'_lock.yaml')));
}
function radiciAmmesse() {
    const r = [mappaiRootDir(), documentsDir()];
    radiciScelte.forEach(x => r.push(x));
    return r;
}
function veroPercorso(p) {
    let su = path.resolve(String(p)), resto = [];
    for (;;) {
        try { return path.join(fs.realpathSync.native(su), ...resto); }
        catch (e) {
            const padre = path.dirname(su);
            if (padre === su) return path.resolve(String(p));
            resto.unshift(path.basename(su)); su = padre;
        }
    }
}
const _opzConfini = { vero: veroPercorso, windows: process.platform === 'win32', ignoraMaiuscole: process.platform === 'darwin' || process.platform === 'win32' };
function dentroDi(p, basi) { return typeof p === 'string' && !!p && Confini.sottoRadice(path.resolve(p), basi.filter(Boolean).map(b => path.resolve(b)), _opzConfini); }
function dentroRadici(p) { return dentroDi(p, radiciAmmesse()); }
// la stessa cartella con la stessa regola (link, maiuscole), non per confronto di stringhe
function stessaCartella(a, b) { return dentroDi(a, [b]) && dentroDi(b, [a]); }
const FUORI = 'fuori dalle cartelle dell\'app';
/* IL PONTE (0123 lotto 4) — CHIUSO dallo 0124 (ADR 0025). Un progetto poteva stare fuori
   dalle radici: «Esporta nel Vault» adottava la cartella scelta (la Scrivania, «Analisi»…)
   e l'app la riapriva da sola nelle sessioni dopo; il ponte la riconosceva dall'`index.yaml`
   che scrive `save-vault` (almeno una delle sue chiavi in colonna 0). Con «Esporta» uscito
   (0124 lotto 1) un progetto entra solo da «Importa vault», la cui cartella è scelta col
   dialogo (`radiciScelte`): il ponte non serve più. Giacomo, 24/10: «Un progetto portato
   fuori con il Finder sparisce dall'app.» Torna solo con `ponteFuori: true` in
   mappai-settings.json (interruttore, inv. 1). */
function vaultDellApp(dir) {
    try {
        const t = fs.readFileSync(path.join(String(dir), 'index.yaml'), 'utf-8').slice(0, 8192);
        return /^(projectId|extractionMode|rootNodeLabel):/m.test(t);
    } catch (e) { return false; }
}
function cartellaAmmessa(dir, scrittura = false) {
    if (typeof dir !== 'string' || !dir) return false;
    if (typeof mapsBaseDir === 'function' && path.basename(mapsBaseDir()) === FilesCore.SUB.projects) {
        try {
            const v = progettoGestito(dir);
            return !!v && (!scrittura || !archiviato(v.projectId));
        } catch { return false; }
    }
    if (dentroRadici(dir)) return true;
    return readSettings().ponteFuori === true && vaultDellApp(dir);
}
/* Le fonti di CREA: dalla finestra di sistema, da qualunque cartella; il confine è il tipo. */
const EST_DOCX = ['.docx'];
const EST_CARICA = ['.pdf', '.mp3', '.wav', '.aac', '.m4a', '.ogg', '.oga', '.flac', '.aif', '.aiff', '.opus', '.weba', '.amr',
    '.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.mpeg', '.mpg', '.3gp', '.wmv', '.flv'];
function fonteAmmessa(p, estensioni) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) return false;
    return Confini.fonteLeggibile(p, estensioni, _opzConfini);
}

/* Scrittura atomica (0032): il file nuovo nasce accanto, nascosto, e prende il
   posto del vecchio con un rename. Se qualcosa va storto a metà (disco pieno,
   nome troppo lungo, l'app chiusa) resta il file di prima, intero, e nessun
   temporaneo orfano. Stessa forma di `_scriviRegistroRiordino` e di
   `ReviewStore.atomicWrite`; il contenuto (testo utf-8 o Buffer) non cambia. */
function scriviAtomico(file, dati) {
    // nome corto e fisso, non quello del file + un suffisso: un nodo dal nome lungo (fino al limite
    // di 255 byte del disco) si scriveva prima e deve scriversi ancora
    const tmp = path.join(path.dirname(file), '.mappai-' + process.pid + '-' + crypto.randomBytes(4).toString('hex') + '.tmp');
    try {
        if (Buffer.isBuffer(dati)) fs.writeFileSync(tmp, dati, { flag: 'wx' });
        else fs.writeFileSync(tmp, String(dati), { encoding: 'utf-8', flag: 'wx' });
        fs.renameSync(tmp, file);
    } finally {
        try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true }); } catch (e) { /* è solo il nostro temporaneo */ }
    }
}
/* Un file dell'utente che l'app toglie non si cancella (inv. 13): va in
   `<cartella>/.vecchi/<percorso relativo>`, una cartella nascosta che gli elenchi
   non leggono, col suffisso « (2)» se c'è già. `cartella` è il vault: i nodi
   tolti finiscono FUORI da Nodi/, che `load-vault` legge tutta. */
function mettiDaParte(cartella, abs) {
    const rel = path.relative(cartella, abs);
    let dest = path.join(cartella, '.vecchi', rel), k = 2;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    while (fs.existsSync(dest)) { dest = path.join(cartella, '.vecchi', rel.replace(/(\.[^./\\]+)?$/, ' (' + k + ')$1')); k++; }
    fs.renameSync(abs, dest);
    return dest;
}

const ReviewStore = require('./public/js/mappai-review-store.js');

ipcMain.handle('save-vault-file', async (event, { vaultPath, relPath, base64, text, ifAbsent, potaVarianti, expectedVersion } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        // 0123 lotto 4: la cartella sta sotto le radici o è un progetto dell'app
        if (!cartellaAmmessa(vaultPath,true)) return { ok: false, error: FUORI };
        const safe = FilesCore.sanitizeVaultRelPath(relPath);
        if (!safe) return { ok: false, error: 'percorso non valido: ' + relPath };
        if (base64 == null && text == null) return { ok: false, error: 'nessun contenuto' };
        const dest = path.join(vaultPath, safe);
        // e il file resta nel vault anche dopo i link simbolici (una sottocartella che porta fuori)
        if (!dentroDi(dest, [vaultPath]) || /^index\.yaml$/i.test(safe)) return { ok: false, error: FUORI };
        if (safe === 'pipeline.json') {
            if (ifAbsent && fs.existsSync(dest)) return { ok: false, error: 'exists', exists: true };
            const manifestText = text != null ? String(text) : Buffer.from(String(base64).replace(/^data:[^,]*,/, ''), 'base64').toString('utf8');
            const version = ReviewStore.saveManifest(vaultPath, JSON.parse(manifestText), expectedVersion);
            return { ok: true, path: dest, version };
        }
        // ifAbsent: non sovrascrivere (Fonti/ — il chiamante ritenta con suffisso)
        if (ifAbsent && fs.existsSync(dest)) return { ok: false, error: 'exists', exists: true };
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (base64 != null) {
            const b = (/^data:/i.test(base64) && base64.indexOf(',') >= 0) ? base64.slice(base64.indexOf(',') + 1) : base64;
            scriviAtomico(dest, Buffer.from(b, 'base64'));
        } else {
            scriviAtomico(dest, String(text));
        }
        const potate = potaVarianti === true ? await potaVariantiCarattere(vaultPath, safe) : [];
        /* Con la stessa autorizzazione si tolgono i gemelli rimasti senza il loro
           materiale. Si fa DOPO la scrittura, così il gemello appena scritto (o
           il PDF appena scritto) è già sul disco e non si autopota. */
        let orfani = [];
        if (potaVarianti === true) { try { orfani = await potaSorgentiOrfane(vaultPath); } catch (e) { /* la cartella resta com'è */ } }
        return { ok: true, path: dest, potate, orfani };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

// read-vault-file: lettura simmetrica di save-vault-file (stesse guardie di path
// via FilesCore — 22/7/26, anteprima PDF originali in ELABORA). Ritorna base64.
ipcMain.handle('read-vault-file', async (event, { vaultPath, relPath } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        if (!cartellaAmmessa(vaultPath)) return { ok: false, error: FUORI };   // 0123 lotto 4
        const safe = FilesCore.sanitizeVaultRelPath(relPath);
        if (!safe) return { ok: false, error: 'percorso non valido: ' + relPath };
        const src = path.join(vaultPath, safe);
        if (!dentroDi(src, [vaultPath])) return { ok: false, error: FUORI };
        if (!fs.existsSync(src)) return { ok: false, error: 'file non trovato: ' + safe };
        const stat = fs.statSync(src);
        const MAX = 50 * 1024 * 1024; // cap 50MB: evita payload IPC enormi
        if (stat.size > MAX) return { ok: false, error: 'file troppo grande (' + Math.round(stat.size / 1048576) + 'MB)' };
        return { ok: true, base64: fs.readFileSync(src).toString('base64'), size: stat.size };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

// pipeline-open-folder: apre nel Finder una cartella vault DENTRO mapsBaseDir
// (i vault della pipeline sono annidati nei contenitori di classe → basename non basta).
ipcMain.handle('pipeline-open-folder', async (event, { folderPath } = {}) => {
    try {
        if (!folderPath) return { ok: false, error: 'percorso mancante' };
        const base = mapsBaseDir();
        const resolved = path.resolve(folderPath);
        if (!dentroDi(resolved, [base]) || !cartellaAmmessa(resolved)) {
            return { ok: false, error: 'fuori da Mappe' };
        }
        if (!fs.existsSync(resolved)) return { ok: false, error: 'cartella-non-trovata' };
        await shell.openPath(resolved);
        return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
});

// delete-vault-file: sposta nel Cestino UN FILE dentro un vault (2/8/26).
// Mancava: «Elimina» sui materiali toglieva la voce dall'archivio in localStorage
// e lasciava il file nella cartella, e i materiali letti DAL DISCO non avevano
// affatto un comando per toglierli. Stesse guardie di save/read-vault-file
// (FilesCore.sanitizeVaultRelPath) più il vincolo che il vault stia sotto Mappe,
// e shell.trashItem come `delete-vault`: recuperabile, mai cancellazione dura.
ipcMain.handle('delete-vault-file', async (event, { vaultPath, relPath } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        const base = path.resolve(mapsBaseDir());
        const vault = path.resolve(vaultPath);
        if (!dentroDi(vault, [base]) || !cartellaAmmessa(vault,true)) return { ok: false, error: FUORI };
        const safe = FilesCore.sanitizeVaultRelPath(relPath);
        if (!safe) return { ok: false, error: 'percorso non valido: ' + relPath };
        const target = path.join(vault, safe);
        if (!dentroDi(target,[vault]) || /^index\.yaml$/i.test(safe)) return { ok:false, error:FUORI };
        if (!fs.existsSync(target)) return { ok: false, error: 'file-non-trovato', missing: true };
        if (fs.statSync(target).isDirectory()) return { ok: false, error: 'è una cartella, non un file' };
        await shell.trashItem(target);
        return { ok: true, path: target };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

// Il renderer propone il nome. La cartella di destinazione è sempre quella del sistema.
ipcMain.handle('scarica-pdf', async (event, { nome, bytes, vaultPath, relPath } = {}) => {
    try {
        if (!mainWindow || event.sender !== mainWindow.webContents ||
            event.senderFrame !== event.sender.mainFrame ||
            event.senderFrame.url.split('#')[0] !== pathToFileURL(path.join(__dirname, 'public/index.html')).href) {
            throw new Error('Apri il PDF nella finestra docente.');
        }
        const { componi } = require('./public/js/mappai-nome-pdf');
        const nomePdf = componi(nome);
        let pdf;
        if (bytes instanceof Uint8Array) {
            pdf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        } else {
            const safe = FilesCore.sanitizeVaultRelPath(relPath);
            if (!cartellaAmmessa(vaultPath) || !safe || path.extname(safe).toLowerCase() !== '.pdf') {
                throw new Error('Fonte PDF non valida.');
            }
            const src = path.join(vaultPath, safe);
            if (!dentroDi(src, [vaultPath])) throw new Error(FUORI);
            if (!(await fs.promises.stat(src)).isFile()) throw new Error('La fonte deve essere un file PDF.');
            pdf = await fs.promises.readFile(src);
        }
        if (!pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('Il documento non è un PDF.');

        const downloads = app.getPath('downloads');
        for (let copia = 1; ; copia++) {
            const file = copia === 1 ? nomePdf : componi(nomePdf, String(copia));
            const dest = path.join(downloads, file);
            let handle;
            try {
                handle = await fs.promises.open(dest, 'wx');
            } catch (err) {
                if (err.code === 'EEXIST') continue;
                throw err;
            }
            try {
                try {
                    await handle.writeFile(pdf);
                } finally {
                    await handle.close();
                }
            } catch (err) {
                await fs.promises.unlink(dest);
                throw err;
            }
            return { ok: true, nome: file };
        }
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

/* vault-file-download: SCARICA una copia di un materiale del vault, chiedendo
   all'utente nome e posizione (11/8/26).
   ⚠️ Chiede, non indovina. La prima idea era «copia in ~/Downloads»: un percorso
   scelto da noi, che su una macchina configurata diversamente è il posto
   sbagliato, e che non permette di rinominare il file mentre lo si salva — cioè
   proprio ciò che serve quando lo si sta per allegare a una mail. Il dialogo di
   sistema fa entrambe le cose ed è l'unico posto in cui l'utente può dire di no.
   Le guardie sono le STESSE di `delete-vault-file`, non una loro variante: il
   percorso va risolto e verificato sotto `Mappe`, o da qui si leggerebbe un file
   qualunque del disco passando un `relPath` costruito ad arte. */
ipcMain.handle('vault-file-download', async (event, { vaultPath, relPath } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        const base = path.resolve(mapsBaseDir());
        const vault = path.resolve(vaultPath);
        if (!dentroDi(vault, [base])) return { ok: false, error: 'fuori da Mappe' };
        const safe = FilesCore.sanitizeVaultRelPath(relPath);
        if (!safe) return { ok: false, error: 'percorso non valido: ' + relPath };
        const sorgente = path.join(vault, safe);
        if (!cartellaAmmessa(vault) || !dentroDi(sorgente,[vault])) return { ok:false, error:FUORI };
        if (!fs.existsSync(sorgente)) return { ok: false, error: 'file-non-trovato', missing: true };
        if (fs.statSync(sorgente).isDirectory()) return { ok: false, error: 'è una cartella, non un file' };

        const win = BrowserWindow.fromWebContents(event.sender);
        const r = await dialog.showSaveDialog(win, {
            title: 'Scarica una copia',
            defaultPath: path.join(app.getPath('downloads'), path.basename(safe)),
            buttonLabel: 'Scarica'
        });
        /* Annullare non è un errore: è una risposta. Chi chiama non deve
           mostrare un avviso rosso perché l'utente ha cambiato idea. */
        if (r.canceled || !r.filePath) return { ok: true, annullato: true };
        fs.copyFileSync(sorgente, r.filePath);
        return { ok: true, path: r.filePath };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

/* vault-file-print: apre il DIALOGO DI STAMPA di sistema su un materiale del
   vault (11/8/26).
   ⚠️ Perché serve un IPC e non basta `iframe.print()`: dentro l'app un PDF vive
   in un iframe a origine opaca, `contentWindow.print()` lancia SecurityError e
   il bottone non fa niente senza dirlo — è il difetto già annotato in
   `stampaIframe`, che infatti su un PDF torna `false`. Qui il file si apre in
   una finestra vera (nascosta) e si stampa di là.
   Il RIPIEGO è dichiarato e non silenzioso: se la stampa non parte si apre il
   file nell'applicazione di sistema, dove il docente stampa a mano — e chi
   chiama lo sa (`aperto: true`), così può dirlo invece di far finta.
   Guardie identiche a `delete-vault-file`: percorso risolto e verificato sotto
   `Mappe`, mai una loro variante. */
ipcMain.handle('vault-file-print', async (event, { vaultPath, relPath } = {}) => {
    let win = null, daAprire = null;
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        const base = path.resolve(mapsBaseDir());
        const vault = path.resolve(vaultPath);
        if (!dentroDi(vault, [base])) return { ok: false, error: 'fuori da Mappe' };
        const safe = FilesCore.sanitizeVaultRelPath(relPath);
        if (!safe) return { ok: false, error: 'percorso non valido: ' + relPath };
        const file = path.join(vault, safe);
        if (!cartellaAmmessa(vault) || !dentroDi(file,[vault])) return { ok:false, error:FUORI };
        if (!fs.existsSync(file)) return { ok: false, error: 'file-non-trovato', missing: true };
        if (fs.statSync(file).isDirectory()) return { ok: false, error: 'è una cartella, non un file' };
        daAprire = file;

        const padre = BrowserWindow.fromWebContents(event.sender);
        win = new BrowserWindow({
            show: false, parent: padre || undefined,
            webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, plugins: true }
        });
        await win.loadFile(file);
        /* i font e il visore PDF arrivano dopo il primo disegno: senza questa
           attesa si stampa una pagina bianca */
        await new Promise(r => setTimeout(r, 400));
        const stampato = await new Promise((risolvi) => {
            try {
                win.webContents.print({ silent: false, printBackground: true }, (ok) => risolvi(!!ok));
            } catch (e) { risolvi(false); }
        });
        if (stampato) return { ok: true };
        await shell.openPath(file);
        return { ok: true, aperto: true };
    } catch (err) {
        // 0123 lotto 4: il ripiego apre solo il file già verificato, mai `relPath` così com'è
        try { if (daAprire) await shell.openPath(daAprire); } catch (e) { /* noop */ }
        return { ok: false, error: err.message };
    } finally {
        /* ⚠️ la finestra si chiude DOPO: distruggerla subito annullerebbe la
           stampa che l'utente ha appena confermato. `print` ha già richiamato
           il suo callback, quindi qui il lavoro è finito. */
        if (win) { try { win.destroy(); } catch (e) { /* noop */ } }
    }
});

// delete-vault: sposta nel Cestino una cartella vault DENTRO mapsBaseDir (Elimina
// dalla sezione Insegna). shell.trashItem = recuperabile (mai cancellazione dura);
// validazione sotto Mappe + rifiuto della radice stessa.
ipcMain.handle('delete-vault', async (event, { folderPath } = {}) => {
    try {
        if (!folderPath) return { success: false, error: 'percorso mancante' };
        const base = path.resolve(mapsBaseDir());
        const resolved = path.resolve(folderPath);
        if (stessaCartella(resolved, base) || !dentroDi(resolved, [base]) || !cartellaAmmessa(resolved,true)) {
            return { success: false, error: 'fuori da Mappe' };
        }
        if (!fs.existsSync(resolved)) return { success: false, error: 'cartella-non-trovata' };
        await shell.trashItem(resolved);
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// vault-relocate (29/7): sposta una cartella vault sotto un'altra coppia
// (classe, disciplina) dentro Mappe — è così che l'assegnazione a posteriori da
// ELABORA diventa vera: la CARTELLA resta la fonte di verità, non un campo in
// localStorage che le contraddice. Il nesting lo decide FilesCore.mapVaultParents;
// qui solo I/O. Collisione di nome → suffisso « · 0N » (stessa regola dell'auto-vault).
// Le cartelle-genitore rimaste vuote vengono rimosse: nessun contenitore fantasma.
/* 0124 (ADR 0025, «Riassegna…»): anche da e verso un allievo. Con `parti` (e
   `base`: 'maps' | 'students') la destinazione l'ha calcolata il core
   (`MappAIRiassegnaCopiaCore.destinazione`) e qui si ricontrolla pezzo per pezzo
   (`partiSicure`): mai un percorso furbo, che prima finiva in «Senza classe». Con
   `dichiara` index.yaml dice la classe e la materia nuove (il resto byte per
   byte); la cartella vecchia entra fra le rinominate, così un salvataggio partito
   prima dello spostamento non la fa rinascere (`_scritturaSuRinominata`). La
   chiamata di prima ({ classDir, discDir }) resta com'era. */
ipcMain.handle('vault-relocate', async (event, { folderPath, classDir, discDir, base: baseDest, parti, dichiara, projectId, progetto, nome } = {}) => {
    function _idDellIndice(cartella) {
        try {
            const r = fs.readFileSync(path.join(cartella, 'index.yaml'), 'utf-8').split(/\r?\n/).find(l => /^projectId\s*:/.test(l));
            const id = r ? r.replace(/^projectId\s*:/, '').trim().replace(/^["']|["']$/g, '') : '';
            return FilesCore.idProgettoValido(id) ? id : null;
        } catch (e) { return null; }
    }
    try {
        if (!folderPath) return { success: false, error: 'percorso mancante' };
        const basi = [path.resolve(mapsBaseDir()), path.resolve(studentsBaseDir())];
        if (path.basename(basi[0]) === FilesCore.SUB.projects)
            return spostaAnnuale(folderPath, projectId, { progetto, nome, profilo:dichiara?.userProfile });
        const from = path.resolve(folderPath);
        const base = basi.find(b => !stessaCartella(from, b) && dentroDi(from, [b]));
        if (!base) return { success: false, error: 'fuori da Mappe' };
        if (!fs.existsSync(from)) return { success: false, error: 'cartella-non-trovata' };

        let destDir;
        if (parti !== undefined) {
            const segs = RiassegnaCopiaCore.partiSicure(parti);
            if (!segs) return { success: false, error: 'destinazione non valida' };
            const b = baseDest === 'students' ? basi[1] : basi[0];
            destDir = path.join(b, ...segs);
            if (!dentroDi(destDir, [b]) || stessaCartella(destDir, b)) return { success: false, error: 'destinazione non valida' };
        } else {
            destDir = path.join(basi[0], ...FilesCore.mapVaultParents(classDir || '', discDir || ''));
        }
        const folderName = path.basename(from);

        // Già al posto giusto → non toccare nulla (idempotente).
        if (path.resolve(path.join(destDir, folderName)) === from) {
            return { success: true, fullPath: from, folderName: folderName, classDir: classDir || null, discDir: discDir || null, moved: false };
        }

        fs.mkdirSync(destDir, { recursive: true });
        let finalName = folderName;
        if (fs.existsSync(path.join(destDir, finalName))) {
            const siblings = fs.readdirSync(destDir);
            const seq = FilesCore.sessionSeq(siblings, folderName, ' · ');
            finalName = folderName + ' · ' + String(Math.max(2, (seq.maxSeq || 0) + 1)).padStart(2, '0');
        }
        const to = path.join(destDir, finalName);
        const idPrima = _idDellIndice(from);
        try {
            fs.renameSync(from, to);
        } catch (e) {
            // EXDEV (volumi diversi) → copia + rimozione, come nella migrazione 010.
            if (e.code !== 'EXDEV') throw e;
            /* 0123 lotto 4 (0032 punto 4): se la copia si ferma a metà (disco pieno),
               via la copia parziale e l'origine resta com'era; si toglie l'origine
               solo a copia finita */
            try { fs.cpSync(from, to, { recursive: true }); }
            catch (e2) { try { fs.rmSync(to, { recursive: true, force: true }); } catch (e3) { /* resta da togliere a mano */ } throw e2; }
            fs.rmSync(from, { recursive: true, force: true });
        }
        _cartelleRinominate.set(from, { nuovo: to, ids: [idPrima, projectId].filter(x => FilesCore.idProgettoValido(x)) });
        /* 0032 punto 5 (pipeline.json col percorso nuovo) NON qui (0123 lotto 4): se la
           mappa spostata è quella aperta, il manifesto in memoria dice ancora il percorso
           vecchio e la versione di prima, e `conflittoDiScrittura` rifiuterebbe ogni
           scrittura dopo, finché il docente non riapre. Dallo 0124 lo ripara il renderer
           dopo «Riassegna…» (`MappAIRinomina.riparaRiferimenti`, col manifesto in memoria). */
        if (dichiara && typeof dichiara === 'object') {
            const ip = path.join(to, 'index.yaml');
            if (fs.existsSync(ip)) scriviAtomico(ip, RiassegnaCopiaCore.indiceConContesto(fs.readFileSync(ip, 'utf-8'), dichiara));
        }

        // Ripulisci i contenitori rimasti vuoti risalendo fino alla base (mai la radice).
        let up = path.dirname(from);
        while (up !== base && up.startsWith(base + path.sep)) {
            let left; try { left = fs.readdirSync(up); } catch (e2) { break; }
            if (left.filter(n => n !== '.DS_Store').length) break;
            try { fs.rmSync(up, { recursive: true, force: true }); } catch (e2) { break; }
            up = path.dirname(up);
        }
        return { success: true, fullPath: to, folderName: finalName, classDir: classDir || null, discDir: discDir || null, moved: true, projectId: idPrima };
    } catch (err) {
        console.error('vault-relocate:', err);
        return { success: false, error: err.message };
    }
});

/* ── 0094 (ADR 0021): RINOMINARE UN PROGETTO ─────────────────────────────────
   Il nome del progetto è il nome della sua cartella; lo cambia il docente con
   «Rinomina…». Qui solo I/O: il nome libero lo decide il core. Solo nella stessa
   cartella madre (classe e materia, o Allievi/<nome>/Mappe): spostare resta
   `vault-relocate`.
   `_cartelleRinominate`: le cartelle rinominate in questa sessione (percorso
   vecchio → { nuovo, ids }). Un salvataggio partito prima della rinomina e
   arrivato dopo farebbe rinascere la cartella vecchia (`save-vault` crea la
   cartella che manca): `_scritturaSuRinominata` lo riconosce dall'id. Un
   progetto NUOVO con quel nome ha un altro id, e si crea come sempre. */
const _cartelleRinominate = new Map();
function _scritturaSuRinominata(folderPath, mapData) {
    try {
        if (!folderPath || fs.existsSync(folderPath)) return false;
        const r = _cartelleRinominate.get(path.resolve(folderPath));
        if (!r) return false;
        /* senza id (un salvataggio costruito senza la cartella adottata) è comunque
           una scrittura sulla cartella che non c'è più: la si rifiuta lo stesso */
        const id = mapData && mapData.projectId;
        return !FilesCore.idProgettoValido(id) || r.ids.indexOf(id) >= 0;
    } catch (e) { return false; }
}
/* L'id del progetto in testa a `index.yaml`, se la cartella non ne ha ancora uno
   valido in colonna 0 (le cartelle di prima del 29/9). È la scrittura che il
   primo salvataggio farebbe comunque (ADR 0013, migrazione pigra), anticipata al
   gesto del docente. Il resto del file non si tocca. Restituisce l'id che la
   cartella dichiara dopo (o null). Riusabile (0095: il vault importato senza id). */
function _scriviIdSeManca(cartella, id) {
    const file = path.join(cartella, 'index.yaml');
    let testo;
    try { testo = fs.readFileSync(file, 'utf-8'); } catch (e) { return null; }
    const riga = testo.split('\n').find(l => l.startsWith('projectId:'));
    if (riga) {
        const c = riga.slice('projectId:'.length).trim().replace(/^["']|["']$/g, '');
        return FilesCore.idProgettoValido(c) ? c : null;
    }
    if (!FilesCore.idProgettoValido(id)) return null;
    /* 0123 lotto 4: atomico (tmp + rename, come `_scriviRegistroRiordino`); qui a
       mano e non con `scriviAtomico`, perché tests/rinomina-vault.test.js (fuori dal
       perimetro dello 0123) ritaglia questo tratto con i soli fs e path */
    fs.writeFileSync(file + '.tmp', 'projectId: ' + id + '\n' + testo, 'utf-8');
    fs.renameSync(file + '.tmp', file);
    return id;
}
ipcMain.handle('vault-rename', async (event, { folderPath, nome, projectId } = {}) => {
    try {
        if (path.basename(mapsBaseDir()) === FilesCore.SUB.projects)
            return spostaAnnuale(folderPath, projectId, { titolo:nome });
        if (!folderPath) return { success: false, error: 'percorso mancante' };
        const from = path.resolve(folderPath);
        const basi = [mapsBaseDir(), studentsBaseDir()].filter(Boolean).map(b => path.resolve(b));
        if (!basi.some(b => from !== b && from.startsWith(b + path.sep))) return { success: false, error: 'fuori dalle cartelle dei progetti' };
        if (!fs.existsSync(path.join(from, 'index.yaml'))) return { success: false, error: 'cartella-non-trovata' };
        if (!String(nome == null ? '' : nome).trim()) return { success: false, error: 'nome-vuoto' };
        const pulito = FilesCore.vaultFolderName(String(nome).trim());
        const madre = path.dirname(from), attuale = path.basename(from);
        const fratelli = fs.readdirSync(madre).filter(n => {
            if (n === attuale) return false;
            try { return fs.statSync(path.join(madre, n)).isDirectory(); } catch (e) { return false; }
        });
        const riservati = path.resolve(madre) === path.resolve(mapsBaseDir())
            ? [].concat(FilesCore.VAULT_CONTAINER_EXCLUDE || [], [FilesCore.GENERICO, FilesCore.SENZA_CLASSE]) : [];   // 0104: anche Senza classe (e Credenziali, nell'esclusione)
        const libero = NomeCartellaCore.nomeLibero(pulito, fratelli, riservati);
        let idPrima = null;
        try { idPrima = _scriviIdSeManca(from, null); } catch (e) { idPrima = null; }
        if (libero.nome === attuale) {
            return { success: true, invariato: true, fullPath: from, folderName: attuale, suffisso: false, projectId: idPrima, idScritto: false };
        }
        const to = path.join(madre, libero.nome);
        fs.renameSync(from, to);   // stessa madre: niente EXDEV; solo maiuscole diverse va su APFS
        const ids = [idPrima, projectId].filter(x => FilesCore.idProgettoValido(x));
        _cartelleRinominate.set(from, { nuovo: to, ids: ids });
        let idDopo = idPrima, idScritto = false;
        if (!idPrima) {
            try { idDopo = _scriviIdSeManca(to, projectId); idScritto = !!idDopo; } catch (e) { idDopo = null; }
        }
        return { success: true, fullPath: to, folderName: libero.nome, suffisso: libero.suffisso, projectId: idDopo, idScritto: idScritto };
    } catch (err) {
        console.error('vault-rename:', err);
        return { success: false, error: err.message };
    }
});

// pipeline-open-file: apre nel programma di sistema un file dentro un vault di Mappe
// (materiali della pipeline dalla sezione Insegna). Validazione sotto mapsBaseDir.
/* 0123 lotto 4 (decisione di Giacomo del 23/10): dallo stesso sportello passano
   le CONSEGNE degli allievi, file che arrivano da fuori. «Apri» li passava al
   sistema così com'erano: un `.command`, un `.app` o un `.sh` sarebbe partito
   coi permessi del docente. Si aprono solo i tipi che si leggono e non si
   eseguono; tutto il resto si MOSTRA nel Finder (`mostrato: true`), e chi
   chiama sa quale delle due è successa. */
const EST_APRIBILI = ['.pdf', '.html', '.htm', '.txt', '.md', '.csv', '.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic'];
ipcMain.handle('pipeline-open-file', async (event, { vaultPath, relPath } = {}) => {
    try {
        if (!vaultPath || !relPath) return { ok: false, error: 'parametri mancanti' };
        const safe = FilesCore.sanitizeVaultRelPath(relPath);
        if (!safe) return { ok: false, error: 'percorso non valido' };
        const base = path.resolve(mapsBaseDir());
        const target = path.resolve(path.join(vaultPath, safe));
        if (!dentroDi(target, [base]) || !cartellaAmmessa(vaultPath) || !dentroDi(target,[vaultPath])) return { ok:false, error:FUORI };
        if (!fs.existsSync(target)) return { ok: false, error: 'file-non-trovato' };
        let st = null; try { st = fs.lstatSync(target); } catch (e) { st = null; }
        const apribile = !!st && st.isFile() && EST_APRIBILI.indexOf(path.extname(target).toLowerCase()) >= 0;
        if (!apribile) { shell.showItemInFolder(target); return { ok: true, mostrato: true }; }
        await shell.openPath(target);
        return { ok: true };
    } catch (err) { return { ok: false, error: err.message }; }
});

// vault-materials-list: elenca i materiali su disco (Materiale Studio/) + manifest.
ipcMain.handle('vault-materials-list', async (event, { vaultPath, dir: dirName } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        if (!cartellaAmmessa(vaultPath)) return { ok: false, error: FUORI };   // 0123 lotto 4
        let manifest = null;
        try {
            const mp = path.join(vaultPath, 'pipeline.json');
            if (fs.existsSync(mp)) manifest = JSON.parse(fs.readFileSync(mp, 'utf-8'));
        } catch (e) { manifest = null; }   // parse tollerante: manifest corrotto ≠ errore
        /* `dir` (20/8): la proiezione elenca `Allegati/` (la foto piena del
           dossier). Allowlist, non stringa libera — stessa disciplina di
           sanitizeVaultRelPath. */
        const cartella = (dirName === 'Allegati') ? 'Allegati' : 'Materiale Studio';
        const dir = path.join(vaultPath, cartella);
        const files = [];
        if (fs.existsSync(dir)) {
            fs.readdirSync(dir).forEach(name => {
                if (name.charAt(0) === '.') return;   // .DS_Store & co.: non sono materiali
                try {
                    const fp = path.join(dir, name);
                    const st = fs.statSync(fp);
                    if (st.isFile()) files.push({ name: name, relPath: 'Materiale Studio/' + name, size: st.size, mtime: st.mtimeMs });
                } catch (e) { /* skip */ }
            });
        }
        return { ok: true, manifest: manifest, files: files };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

/* vault-sources-list: elenca la cartella `Fonti/` del vault — gli ORIGINALI delle
   fonti (i PDF) e i testi estratti che le accompagnano.
   Perché serve (9/8): riaprendo una mappa dal disco, `appState.sources` restava
   vuoto e ELABORA non aveva niente da mostrare — copertura, evidenziazione,
   «Domande scheda» e i due export lavorano tutti sulla fonte. Il PDF era già lì
   (lo scrive `flushSourcesToVault`), ma nessuno sapeva CHE COSA ci fosse dentro
   quella cartella: `vault-materials-list` guarda «Materiale Studio», non `Fonti`.
   Sola lettura, nessuna ricorsione: la cartella è piatta per contratto. */
ipcMain.handle('vault-sources-list', async (event, { vaultPath } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente' };
        if (!cartellaAmmessa(vaultPath)) return { ok: false, error: FUORI };   // 0123 lotto 4
        const dir = path.join(vaultPath, 'Fonti');
        const files = [];
        if (fs.existsSync(dir)) {
            fs.readdirSync(dir).forEach(name => {
                if (name.charAt(0) === '.') return;               // .DS_Store & co.
                try {
                    const fp = path.join(dir, name);
                    const st = fs.statSync(fp);
                    if (st.isFile()) files.push({
                        name: name, relPath: 'Fonti/' + name, size: st.size, mtime: st.mtimeMs,
                        ext: (path.extname(name) || '').replace('.', '').toLowerCase()
                    });
                } catch (e) { /* file illeggibile: si salta, non è un errore della lista */ }
            });
        }
        return { ok: true, files: files };
    } catch (err) {
        return { ok: false, error: err.message };
    }
});

// IPC Handler to save chat transcripts
ipcMain.handle('save-chat-transcript', async (event, { projectName, targetName, textContent, vaultPath, subFolder }) => {
    try {
        let chatDir;
        /* 0123 lotto 4: la sottocartella è UN nome (niente `../`), il vault sta sotto le
           radici o è un progetto dell'app, il nome del file non porta separatori */
        const targetSubFolder = FilesCore.safeName(subFolder, 'Chat').replace(/^[.\s]+/, '') || 'Chat';
        if (vaultPath && fs.existsSync(vaultPath)) {
            if (!cartellaAmmessa(vaultPath,true)) return { success: false, error: FUORI };
            chatDir = path.join(vaultPath, targetSubFolder);
        } else {
            chatDir = ripiegoDir(targetSubFolder);   // 010; 0104: Sistema/<nome> con la struttura nuova
        }

        if (!fs.existsSync(chatDir)) {
            fs.mkdirSync(chatDir, { recursive: true });
        }

        const now = new Date();
        const dateStr = `${now.getDate().toString().padStart(2, '0')}-${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getFullYear()}`;
        const fileName = FilesCore.safeName(`${projectName}_${targetName}_${dateStr}`, 'chat').replace(/\s+/g, '_').replace(/^\.+/, '') + '.txt';
        const filePath = path.join(chatDir, fileName);
        if (!dentroDi(filePath, [chatDir]) || filePath === chatDir) return { success: false, error: FUORI };

        const exists = fs.existsSync(filePath);
        const header = `RIFERIMENTO MAPPA: ${projectName}\nDOCUMENTO: ${targetName}\nDATA: ${dateStr}\n------------------------------------------\n\n`;
        
        // Append textContent, add header ONLY if new file
        fs.appendFileSync(filePath, (exists ? "" : header) + textContent + '\n\n', 'utf-8');
        return { success: true, path: filePath };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC Handler to save quiz text response
ipcMain.handle('save-quiz-text-response', async (event, { title, textContent, vaultPath }) => {
    try {
        let quizDir;
        if (vaultPath && fs.existsSync(vaultPath)) {
            if (!cartellaAmmessa(vaultPath,true)) return { success: false, error: FUORI };   // 0123 lotto 4
            quizDir = path.join(vaultPath, 'Quiz e Flashcard');
        } else {
            quizDir = ripiegoDir('Quiz e Flashcard');   // 010; 0104
        }

        if (!fs.existsSync(quizDir)) {
            fs.mkdirSync(quizDir, { recursive: true });
        }

        const safeTitle = (title || "Quiz").replace(/[^a-z0-9]/gi, '_').toLowerCase();
        const filename = `risposte_quiz_${safeTitle}_${Date.now()}.txt`;
        const filePath = path.join(quizDir, filename);

        fs.writeFileSync(filePath, textContent, 'utf-8');
        return { success: true, path: filePath };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC Handler: Studio Attivo — salva storico score (markdown per giorno) + JSONL meta-analisi
ipcMain.handle('save-study-record', async (event, { vaultPath, dateStr, markdownLine, jsonRecord }) => {
    try {
        let dir;
        if (vaultPath && fs.existsSync(vaultPath)) {
            if (!cartellaAmmessa(vaultPath,true)) return { success: false, error: FUORI };   // 0123 lotto 4
            dir = path.join(vaultPath, 'Studio Attivo');
        } else {
            dir = ripiegoDir('Studio Attivo');   // 010; 0104
        }
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        // 1) Storico leggibile, raggruppato per giorno
        const mdPath = path.join(dir, 'storico_score.md');
        let md = fs.existsSync(mdPath)
            ? fs.readFileSync(mdPath, 'utf-8')
            : '# Studio Attivo — Storico Score\n\n> Registro automatico delle sessioni di studio attivo.\n> Dati destinati a meta-analisi e neuro-feedback sui vault degli studenti.\n';
        const dayHeader = `\n## ${dateStr}\n`;
        if (!md.includes(dayHeader)) md += dayHeader;
        md += markdownLine.endsWith('\n') ? markdownLine : markdownLine + '\n';
        fs.writeFileSync(mdPath, md, 'utf-8');

        // 2) Dati strutturati append-only (una sessione per riga)
        const jsonlPath = path.join(dir, 'sessioni.jsonl');
        fs.appendFileSync(jsonlPath, JSON.stringify(jsonRecord) + '\n', 'utf-8');

        return { success: true, path: mdPath };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// ==========================================
// DATA ABSTRACTION LAYER (DAL) - MARKDOWN VAULT
// ==========================================

// === Sottocartelle per ramo dentro Nodi/ (gated da mapData.branchFolders) ===
// Layout JIGSAW: un ramo L1 = una cartella. Reversibile: flag OFF → layout piatto.
function _vaultSafeSeg(s) {
    return String(s || '').replace(/[^a-z0-9]/gi, '_').toLowerCase().slice(0, 40) || 'x';
}
// Cartella ramo per un nodo MindMap: risale la catena parent fino all'L1 (level 1).
// '' = scrivi nella radice Nodi/ (piatto). '_root' per il nodo radice/orfani.
function _vaultBranchFolder(node, nodesById) {
    if (!node) return '';
    if (node.level === 0) return '_root';
    let cur = node, guard = 0;
    while (cur && cur.level > 1 && cur.parent && guard < 64) {
        cur = nodesById[cur.parent];
        guard++;
    }
    if (!cur || cur.level !== 1) return '_root';
    return `g${cur.group != null ? cur.group : 0}_${_vaultSafeSeg(cur.label)}`;
}
// Walk ricorsivo: lista di path assoluti .md sotto dir (qualsiasi profondità).
function _vaultWalkMd(dir) {
    const out = [];
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
    for (const ent of entries) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) out.push(..._vaultWalkMd(full));
        else if (ent.name.endsWith('.md')) out.push(full);
    }
    return out;
}
/* Un `.md` di Nodi/ è un NODO se il suo frontmatter porta `id` e `label` in
   colonna 0: `save-vault` li scrive da sempre, una nota di Obsidian del docente
   non li ha (0123 lotto 4). Una regola sola per i due lati: `load-vault` legge
   come nodi solo questi (una nota diventava un nodo senza id né etichetta, e il
   salvataggio dopo si rompeva), la pulizia degli orfani sposta solo questi. */
function _fmDellApp(fm) {
    return typeof fm === 'string' && /^id:[ \t]*\S/m.test(fm) && /^label:/m.test(fm);
}
function _notaDellApp(abs) {
    let t = '';
    try { t = fs.readFileSync(abs, 'utf-8'); } catch (e) { return false; }   // intero: reviewMeta può essere lungo
    const fm = t.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    return !!fm && _fmDellApp(fm[1]);
}
// Rimuove ricorsivamente le sottocartelle vuote sotto dir (non dir stessa).
function _vaultPruneEmptyDirs(dir) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const sub = path.join(dir, ent.name);
        _vaultPruneEmptyDirs(sub);
        try { if (fs.readdirSync(sub).length === 0) fs.rmdirSync(sub); } catch (e) {}
    }
}

/* ── LA RETE DI SICUREZZA (12/9/26) ──────────────────────────────────────────
   L'11 settembre una cartella con 42 nodi si è ritrovata con 14, e nessuno se
   n'è accorto finché il docente non ha riaperto il progetto: il lavoro era già
   sul disco (cronaca in docs/INCIDENTE-11-9-nodi-spariti.md). La causa è stata
   corretta, ma una causa corretta protegge da QUELLA causa: questa rete protegge
   da tutte le prossime.

   PRIMA di scrivere si contano i nodi già in cartella. Se la mappa nuova è molto
   più piccola (la regola sta in FilesCore, pura e provata), l'intera cartella dei
   nodi più `links.json` e `index.yaml` finiscono in `.versioni/<data-ora>/`.
   ⚠️ Non si BLOCCA e non si CHIEDE. Bloccare un salvataggio è il modo più sicuro
   per perdere il lavoro in un altro modo — l'utente ha appena premuto salva, e un
   rifiuto lo lascia con le modifiche solo in memoria. Si mette al riparo e lo si
   dice a chi ha chiamato, che lo dirà al docente.
   ⚠️ Cartella nascosta: gli elenchi del vault non la leggono. Se ne tengono tre. */
function _contaNodiInCartella(folderPath) {
    const dir = path.join(folderPath, 'Nodi');
    let n = 0;
    const giro = (d) => {
        let voci = [];
        try { voci = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
        for (const v of voci) {
            if (v.name.charAt(0) === '.' || v.name === '_ponti') continue;
            if (v.isDirectory()) giro(path.join(d, v.name));
            else if (/\.md$/i.test(v.name)) n++;
        }
    };
    giro(dir);
    return n;
}

function _istantaneaVault(folderPath, quanti) {
    /* ⚠️ `slice(0, 14)`, non 15: `2026-09-11T10:20:42.123Z` senza separatori è
       `20260911102042.123Z`, e prendendone quindici si porta dietro il punto dei
       millisecondi. Con quel punto in coda il nome non è più una data e
       `istantaneeDaPotare` (che pretende `AAAAMMGG-HHMMSS`) non lo riconosce:
       le copie si accumulerebbero per sempre. Misurato alla prima prova. */
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14).replace(/(\d{8})(\d{6})/, '$1-$2');
    const base = path.join(folderPath, '.versioni');
    const dest = path.join(base, stamp);
    try {
        fs.mkdirSync(dest, { recursive: true });
        const nodi = path.join(folderPath, 'Nodi');
        if (fs.existsSync(nodi)) fs.cpSync(nodi, path.join(dest, 'Nodi'), { recursive: true });
        for (const f of ['links.json', 'index.yaml', 'vista.json']) {
            const src = path.join(folderPath, f);
            if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dest, f));
        }
        // si tengono le ultime N: una cartella di versioni senza limite è un
        // altro modo di perdere i dati, per esaurimento
        try {
            const via = FilesCore.istantaneeDaPotare(fs.readdirSync(base), quanti);
            for (const v of via) fs.rmSync(path.join(base, v), { recursive: true, force: true });
        } catch (e) { /* la potatura è un di più */ }
        return { ok: true, dove: path.join('.versioni', stamp) };
    } catch (err) {
        return { ok: false, error: err.message };
    }
}

ipcMain.handle('save-vault', async (event, { folderPath, mapData }) => {
    let creazione;
    try {
        // 0094: non far rinascere la cartella appena rinominata dallo stesso progetto
        if (typeof _scritturaSuRinominata === 'function' && _scritturaSuRinominata(folderPath, mapData)) return { success: false, error: 'cartella-rinominata' };
        // 0123 lotto 4: sotto le radici (anche una cartella nuova) o un progetto dell'app che c'è già
        if (typeof preparaSalvataggio === 'function') {
            creazione = preparaSalvataggio(folderPath, mapData);
            mapData = creazione.dati;
            folderPath = creazione.tmp || folderPath;
        } else if (!cartellaAmmessa(folderPath)) return { success: false, error: FUORI };
        ReviewStore.checkMapWrite(folderPath, mapData);
        if (!fs.existsSync(folderPath)) {
            fs.mkdirSync(folderPath, { recursive: true });
        }

        /* La rete di sicurezza, prima di qualunque scrittura: index.yaml si
           scrive qui sotto, e una copia presa dopo sarebbe già la copia nuova. */
        let istantanea = null;
        try {
            const prima = _contaNodiInCartella(folderPath);
            const dopo = ((mapData && mapData.nodes) || []).length;
            const v = FilesCore.serveIstantanea(prima, dopo);
            if (v.serve) {
                const r = _istantaneaVault(folderPath);
                istantanea = Object.assign({}, v, r);
                console.warn('[Vault] ' + v.perche + ': copia messa da parte in ' + (r.dove || '—'));
                /* si avvisa da qui, non dal chiamante: `saveVault` ha nove punti
                   di chiamata e quello che ha fatto il danno era un
                   autosalvataggio, che nessuno guarda. */
                try { if (event && event.sender) event.sender.send('istantanea-vault', istantanea); } catch (e) { }
            }
        } catch (e) { console.warn('[Vault] rete di sicurezza non applicata:', e.message); }

        /* 0061 (29/09, ADR 0013): la cartella porta l'id del suo progetto, in cima a
           `index.yaml`, in colonna 0. Qui sotto il file si riscrive da una lista
           chiusa: prima si legge l'id che c'è già, così un `mapData` senza un id valido
           (quelli scritti a mano, le copie JIGSAW) lo CONSERVA e non lo cancella. Solo la
           chiave in colonna 0: quelle annidate in `generationUsage` sono record dei
           consumi, spesso con l'id ereditato, e non sono mai l'identità. La forma la dice
           FilesCore (una fonte sola, inv. 6); nessuna decisione d'identità qui (inv. 19). */
        let idSuDisco;
        try {
            const vecchioIndex = path.join(folderPath, 'index.yaml');
            if (fs.existsSync(vecchioIndex)) {
                const testo = fs.readFileSync(vecchioIndex, 'utf-8');
                try { idSuDisco = (yaml.load(testo) || {}).projectId; }
                catch (e) {
                    const riga = testo.split('\n').find(l => l.startsWith('projectId:'));
                    if (riga) idSuDisco = riga.slice('projectId:'.length).trim().replace(/^["']|["']$/g, '');
                }
            }
        } catch (e) { idSuDisco = undefined; }

        // 1. Save index.yaml (Global Map Config) — serializzato con js-yaml
        const indexData = {
            // 0061: l'id della mappa, se ne porta uno valido; se no quello già su disco; se no niente
            // (js-yaml salta le chiavi `undefined`: una versione vecchia dell'app la scarta al suo salvataggio)
            projectId: FilesCore.idProgettoValido(mapData.projectId) ? mapData.projectId
                : (FilesCore.idProgettoValido(idSuDisco) ? idSuDisco : undefined),
            progetto: creazione?.dati.progetto,
            extractionMode: mapData.extractionMode,
            rootNodeLabel: mapData.rootNodeLabel,
            /* il DOSSIER di fonte si dichiara nel vault: le sidebar leggono da
               qui l'icona della foto senza aprire niente (20/8) */
            dossier: !!mapData.dossier,
            /* CLASSE e MATERIA dichiarate DENTRO il vault (9/8): finora vivevano
               solo nei nomi delle cartelle e nel progetto in localStorage, cioè in
               due posti che non viaggiano con la cartella. Un vault passato a un
               collega deve almeno sapere di che disciplina parla. */
            classe: mapData.classe || '',
            materia: mapData.materia || '',
            userProfile: mapData.userProfile || null,
            customColors: mapData.customColors || {},
            generationUsage: mapData.generationUsage || null,
            lastUpdated: new Date().toISOString()
        };
        const indexYaml = yaml.dump(indexData, { lineWidth: -1, quotingType: '"', forceQuotes: false });
        scriviAtomico(path.join(folderPath, 'index.yaml'), indexYaml);

        /* 1-bis. vista.json (15/8): le quattro cose che vivevano SOLO nello
           snapshot in localStorage — Vista studio, focus/lenti, timeline,
           foglio dei nodi rivisto — viaggiano con la cartella. Il contenuto lo
           decide il core (mappai-vista-core, lato renderer): qui solo I/O
           (invariante 19). `vista === null` = niente da dire: il file non si
           scrive, e uno VECCHIO si toglie — un vista.json stantio riporterebbe
           in vita una timeline cancellata apposta. `undefined` = il chiamante
           non sa di viste (flussi legacy, jigsaw): non si tocca nulla. */
        const vistaPath = path.join(folderPath, 'vista.json');
        if (mapData.vista !== undefined) {
            if (mapData.vista) {
                const v = Object.assign({}, mapData.vista, { salvato: new Date().toISOString() });
                scriviAtomico(vistaPath, JSON.stringify(v, null, 2));
            } else if (fs.existsSync(vistaPath)) {
                // 0123 lotto 4: in .vecchi/, mai cancellato (inv. 13)
                try { mettiDaParte(folderPath, vistaPath); } catch (e) { /* resta stantio: pazienza */ }
            }
        }

        // 2. Save Links (Relationship index) — i PONTI JIGSAW vanno isolati in Nodi/_ponti/_bridges.json
        const _mapLink = l => ({
            ...(l.id != null ? { id: l.id } : {}),
            ...(l.bidirectional != null ? { bidirectional: l.bidirectional } : {}),
            ...(typeof l.explanation === 'string' && l.explanation.trim() ? { explanation: l.explanation } : {}),
            ...(l.relNone === true && l.rel === '' ? { relNone: true } : {}),
            source: typeof l.source === 'object' ? l.source.id : l.source,
            target: typeof l.target === 'object' ? l.target.id : l.target,
            rel: l.rel || "",
            isCross: !!l.isCross
        });
        const _bridgesData = (mapData.links || []).filter(l => l.isBridge).map(l => Object.assign(_mapLink(l), {
            isBridge: true,
            bridgeStatus: l.bridgeStatus || 'proposed',
            bridgeAuthor: l.bridgeAuthor || '',
            justification: l.justification || ''
        }));
        const linksData = (mapData.links || []).filter(l => !l.isBridge).map(_mapLink);
        scriviAtomico(path.join(folderPath, 'links.json'), JSON.stringify(linksData, null, 2));

        // 3. Save Nodes & Allegati directory (Updated)
        const nodesDir = path.join(folderPath, 'Nodi');
        const allegatiDir = path.join(folderPath, 'Allegati');
        if (!fs.existsSync(nodesDir)) fs.mkdirSync(nodesDir, { recursive: true });
        if (!fs.existsSync(allegatiDir)) fs.mkdirSync(allegatiDir, { recursive: true });

        // 3b. Ponti JIGSAW isolati (contributi inter-area dello studente)
        const _pontiBridgesPath = path.join(nodesDir, '_ponti', '_bridges.json');
        if (_bridgesData.length > 0 || fs.existsSync(_pontiBridgesPath)) {
            const _pontiDir = path.join(nodesDir, '_ponti');
            if (!fs.existsSync(_pontiDir)) fs.mkdirSync(_pontiDir, { recursive: true });
            scriviAtomico(_pontiBridgesPath, JSON.stringify(_bridgesData, null, 2));
        }

        // Collect all links for the summary file
        const globalLinks = [];

        // === Sottocartelle per ramo (gated): mappa id→nodo + helper layout ===
        const _nodesById = {};
        (mapData.nodes || []).forEach(n => { _nodesById[n.id] = n; });
        const _authoredMetadata = new Map((mapData.nodes || []).map(n => [n.id, ReviewStore.nodeMetadata(n, mapData.sourcesDict || mapData.fontiDict || {})]));
        // Deriva parent dai link quando assente: le mappe appena generate non settano
        // node.parent, e senza parent _vaultBranchFolder manda tutti gli L2+ in _root/
        // (layout per-ramo JIGSAW rotto). Il parent derivato viene poi persistito nel
        // frontmatter → i vault si auto-riparano al primo salvataggio.
        const _endpointId = v => (v && typeof v === 'object') ? v.id : v;
        (mapData.links || []).forEach(l => {
            if (l.isCross || l.isBridge) return;
            const s = _nodesById[_endpointId(l.source)], t = _nodesById[_endpointId(l.target)];
            if (s && t && !t.parent && typeof s.level === 'number' && typeof t.level === 'number' && s.level === t.level - 1) {
                t.parent = s.id;
            }
        });
        const _useBranchFolders = !!mapData.branchFolders && mapData.extractionMode !== 'kg';
        const _nodeFolder = (node) => _useBranchFolders ? _vaultBranchFolder(node, _nodesById) : '';
        const _nodeFileName = (node) => `${node.label.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${node.id}.md`;

        // 4a. La pulizia degli orfani sta DOPO il ciclo dei nodi (4b-bis, 0123 lotto 4).

        // 4b. Save each node as a Markdown file
        (mapData.nodes || []).forEach(node => {
            const safeLabel = node.label.replace(/[^a-z0-9]/gi, '_').toLowerCase();
            const fileName = `${safeLabel}_${node.id}.md`;
            const branchFolder = _nodeFolder(node);
            const nodeTargetDir = branchFolder ? path.join(nodesDir, branchFolder) : nodesDir;
            if (branchFolder && !fs.existsSync(nodeTargetDir)) fs.mkdirSync(nodeTargetDir, { recursive: true });

            let frontmatter = '---\n';
            frontmatter += `id: ${JSON.stringify(String(node.id))}\n`;
            frontmatter += `label: ${JSON.stringify(node.label)}\n`;
            frontmatter += `level: ${node.level}\n`;
            frontmatter += `group: ${node.group || 0}\n`;
            if (node.parent) frontmatter += `parent: "${node.parent}"\n`;
            frontmatter += `reviewMeta: ${JSON.stringify(_authoredMetadata.get(node.id))}\n`;
            if (node.iconVisibility) frontmatter += `iconVisibility: ${JSON.stringify(node.iconVisibility)}\n`;
            if (node.hasCustomText) frontmatter += `hasCustomText: true\n`;
            if (node.hasCustomImage) frontmatter += `hasCustomImage: true\n`;
            if (node.x !== undefined) frontmatter += `x: ${node.x}\n`;
            if (node.y !== undefined) frontmatter += `y: ${node.y}\n`;
            if (node.savedX !== undefined) frontmatter += `savedX: ${node.savedX}\n`;
            if (node.savedY !== undefined) frontmatter += `savedY: ${node.savedY}\n`;
            // Stato di studio (spaced repetition): senza questi campi il semaforo
            // e la programmazione dei ripassi si perdono a ogni riapertura del vault.
            if (node.studyStatus && node.studyStatus !== 'none') frontmatter += `studyStatus: "${node.studyStatus}"\n`;
            if (node.nextReview) frontmatter += `nextReview: ${node.nextReview}\n`;
            if (node.lastReviewed) frontmatter += `lastReviewed: ${node.lastReviewed}\n`;
            
            // Handle Links Summary
            const nodeUrls = node.urls || (node.url ? [node.url] : []);
            nodeUrls.forEach(u => {
                if (u) globalLinks.push(`- [${node.label}] (${node.id}): ${u}`);
            });
            if (nodeUrls.length > 0) frontmatter += `urls: ${JSON.stringify(nodeUrls)}\n`;

            // Handle Images
            const nodeImages = node.images || (node.image ? [node.image] : []);
            const vaultImageRefs = [];
            
            nodeImages.forEach((img, idx) => {
                if (!img) return;
                
                if (img.startsWith('http')) {
                    vaultImageRefs.push(img); 
                } else if (img.startsWith('data:image')) {
                    // Handle Base64 Data URL
                    try {
                        const parts = img.split(';base64,');
                        const mime = parts[0].split(':')[1];
                        const ext = '.' + (mime.split('/')[1] || 'jpg');
                        const base64Data = parts[1];
                        const buffer = Buffer.from(base64Data, 'base64');
                        
                        const newFileName = `${node.id}_up_${idx}${ext}`;
                        const destPath = path.join(allegatiDir, newFileName);
                        fs.writeFileSync(destPath, buffer);
                        vaultImageRefs.push(`../Allegati/${newFileName}`);
                    } catch(e) {
                        vaultImageRefs.push(img);
                    }
                } else {
                    // Local file handling
                    let cleanPath = img.replace('file://', '');
                    try { cleanPath = decodeURIComponent(cleanPath); } catch(e) {}
                    
                    // 0123 lotto 4: si copia solo un'immagine delle cartelle dell'app o del vault stesso
                    if (fs.existsSync(cleanPath) && (dentroRadici(cleanPath) || dentroDi(cleanPath, [folderPath]))) {
                        const ext = path.extname(cleanPath) || '.jpg';
                        const newFileName = `${node.id}_${idx}${ext}`;
                        const destPath = path.join(allegatiDir, newFileName);
                        try {
                            fs.copyFileSync(cleanPath, destPath);
                            vaultImageRefs.push(`../Allegati/${newFileName}`);
                        } catch(e) {
                            vaultImageRefs.push(img);
                        }
                    } else {
                        vaultImageRefs.push(img);
                    }
                }
            });

            if (vaultImageRefs.length > 0) {
                frontmatter += `images: ${JSON.stringify(vaultImageRefs)}\n`;
            }
            frontmatter += '---\n\n';

            let content = `# ${node.label}\n\n`;
            
            // Add images to content
            vaultImageRefs.forEach(ref => {
                content += `![[${ref}]]\n\n`;
            });

            content += node.desc || node.content || "";
            
            if (node.chunks && node.chunks.length > 0) {
                content += "\n\n## Fonti\n";
                node.chunks.forEach(c => {
                    const cTitle = typeof c === 'string' ? 'Estratto' : (c.title || 'Estratto');
                    const cSource = typeof c === 'string' ? 'Originale' : (c.source || 'Originale');
                    const cText = typeof c === 'string' ? c : (c.text || '');
                    content += `- [${cTitle} | ${cSource}]: ${cText}\n`;
                });
            }

            scriviAtomico(path.join(nodeTargetDir, fileName), frontmatter + content);
        });

        /* 4b-bis. Pulizia orfani + migrazione layout — chiave = PATH RELATIVO (posix), non basename.
           Così i vecchi file piatti escono quando un nodo migra in sottocartella (e viceversa
           quando il flag viene spento), in un solo passaggio insieme agli orfani di merge/relink.
           0123 lotto 4 (0032 punto 1): prima stava PRIMA del ciclo e cancellava con `unlink`;
           un nodo che non si scriveva (un nome oltre il limite del disco: ENAMETOOLONG)
           lasciava senza file i nodi rinominati, e se ne andavano anche le note di Obsidian
           del docente. Ora: solo se il ciclo è arrivato in fondo (un errore lì salta qui),
           solo i `.md` che l'app ha scritto (`_notaDellApp`), e in `.vecchi/Nodi/`, fuori
           da Nodi/ che `load-vault` legge tutta. */
        const validRelPaths = new Set(
            (mapData.nodes || []).map(node => {
                const folder = _nodeFolder(node);
                return (folder ? folder + '/' : '') + _nodeFileName(node);
            })
        );
        try {
            _vaultWalkMd(nodesDir).forEach(abs => {
                const rel = path.relative(nodesDir, abs).split(path.sep).join('/');
                if (validRelPaths.has(rel) || !_notaDellApp(abs)) return;
                try { mettiDaParte(folderPath, abs); } catch (e) { console.warn('[Vault] orfano non spostato:', rel, e.message); }
            });
        } catch(e) {
            console.warn('[Vault] Pulizia file orfani fallita:', e.message);
        }

        // 4c. Rimuovi le sottocartelle ramo rimaste vuote (rinomina L1 / flag spento)
        _vaultPruneEmptyDirs(nodesDir);

        // 5. Save Global Links Summary
        const summaryHeader = `INDICE FONTI E LINK - ${mapData.rootNodeLabel}\n`;
        const summaryTxt = summaryHeader + "=".repeat(summaryHeader.length) + "\n\n" + 
                          (globalLinks.length > 0 ? globalLinks.join('\n') : "Nessun link esterno trovato.");
        scriviAtomico(path.join(folderPath, 'fonti_e_link.txt'), summaryTxt);

        // 6. Save Tutor Chat State
        if (mapData.tutorState) {
            scriviAtomico(path.join(folderPath, 'chat_state.json'), JSON.stringify(mapData.tutorState, null, 2));
        }

        // 6b. Save Mastery store (padronanza per pinpoint) → Studio Attivo/mastery.json (per meta-analisi docente)
        if (mapData.masteryStore && Object.keys(mapData.masteryStore).length > 0) {
            const studioDir = path.join(folderPath, 'Studio Attivo');
            if (!fs.existsSync(studioDir)) fs.mkdirSync(studioDir, { recursive: true });
            scriviAtomico(path.join(studioDir, 'mastery.json'), JSON.stringify(mapData.masteryStore, null, 2));
        }

        /* 7. I SET DI STUDIO (quiz e flashcard) — vedi `mappai-files-core.js`,
              blocco «I FILE DEI SET». Tre cose, tutte nate dai nove file trovati
              in «Project E» il 17/8:
               · il nome viene dall'`id` e non dal TITOLO, che cambia con la
                 rinomina del progetto e lasciava orfani con lo stesso id;
               · ogni file dichiara la MAPPA a cui appartiene (`_mappa`), così un
                 file finito nella cartella sbagliata non torna più in memoria al
                 caricamento — e quindi non viene nemmeno riscritto;
               · dopo la scrittura la cartella si ALLINEA: i file di set che non
                 corrispondono più a nessun set salvato vanno nel Cestino (non
                 cancellati: sono nella cartella dell'utente). */
        const studyDir = path.join(folderPath, 'Materiale Studio');
        const setsDaScrivere = FilesCore.setsDelVault(mapData.studySets || [], mapData.rootNodeLabel);
        if (setsDaScrivere.length > 0) {
            if (!fs.existsSync(studyDir)) fs.mkdirSync(studyDir, { recursive: true });
            setsDaScrivere.forEach(set => {
                const daScrivere = Object.assign({}, set, { _mappa: mapData.rootNodeLabel || '' });
                scriviAtomico(path.join(studyDir, FilesCore.nomeFileSet(set)), JSON.stringify(daScrivere, null, 2));
            });
            /* La potatura legge gli id dai file: un `.json` che non è un set
               (nessun `id`) non entra nell'elenco e non si tocca. */
            try {
                const esistenti = fs.readdirSync(studyDir)
                    .filter(f => f.endsWith('.json'))
                    .map(f => {
                        try { return { nome: f, id: (JSON.parse(fs.readFileSync(path.join(studyDir, f), 'utf-8')) || {}).id }; }
                        catch (e) { return null; }
                    })
                    .filter(x => x && x.id);
                FilesCore.setFileDaPotare(esistenti, setsDaScrivere).forEach(nome => {
                    const p = path.join(studyDir, nome);
                    // 0123 lotto 4: Cestino negato → .vecchi/, mai `unlink` (inv. 13)
                    shell.trashItem(p).catch(() => { try { mettiDaParte(folderPath, p); } catch (e) { console.warn('[Vault] set non spostato:', nome, e.message); } });
                });
            } catch (e) { /* la potatura è igiene: se fallisce, i set sono comunque scritti */ }
        }

        // 8. Return upgrades for image paths (Base64 -> Local File)
        const upgrades = (mapData.nodes || []).map(node => {
            const nodeImages = node.images || (node.image ? [node.image] : []);
            const absoluteVaultPaths = [];
            
            nodeImages.forEach((img, idx) => {
                if (!img || img.startsWith('http')) {
                    absoluteVaultPaths.push(img);
                } else if (img.startsWith('data:image')) {
                    const parts = img.split(';base64,');
                    const mime = parts[0].split(':')[1];
                    const ext = '.' + (mime.split('/')[1] || 'jpg');
                    const newFileName = `${node.id}_up_${idx}${ext}`;
                    absoluteVaultPaths.push(path.join(allegatiDir, newFileName));
                } else {
                    let cleanPath = img.replace('file://', '');
                    try { cleanPath = decodeURIComponent(cleanPath); } catch(e) {}
                    const ext = path.extname(cleanPath) || '.jpg';
                    const newFileName = `${node.id}_${idx}${ext}`;
                    absoluteVaultPaths.push(path.join(allegatiDir, newFileName));
                }
            });

            return { id: node.id, images: absoluteVaultPaths };
        });

        if (creazione?.tmp) {
            for (const u of upgrades) u.images = u.images.map(p => p && path.isAbsolute(p) && dentroDi(p,[folderPath])
                ? path.join(creazione.finale,path.relative(folderPath,p)) : p);
            pubblicaProgetto(folderPath,creazione.finale);
            folderPath = creazione.finale;
            if (creazione.ramo) ramiEsportati.add(folderPath);
            creazione.tmp = null;
        }
        return { success: true, path: folderPath, upgrades: upgrades, istantanea: istantanea };
    } catch (err) {
        return { success: false, error: err.message };
    } finally {
        if (creazione?.tmp) fs.rmSync(creazione.tmp,{recursive:true,force:true});
    }
});

// JIGSAW: scrive i marker _lock.yaml per cartella ramo + garantisce _ponti/ vuota.
// locks = { 'g1_cause': {editable, owner, role, ...}, ... }. Chiamato dopo save-vault
// (con branchFolders:true) su ciascuna copia esportata dal docente.
ipcMain.handle('write-branch-locks', async (event, { folderPath, locks }) => {
    try {
        if (!cartellaAmmessa(folderPath,true)) {
            if (!ramiEsportati.delete(folderPath) || !destinazioneRamo(folderPath)) return { success:false,error:FUORI };
            verificaAlbero(folderPath);
        }
        const nodesDir = path.join(folderPath, 'Nodi');
        if (!fs.existsSync(nodesDir)) return { success: false, error: 'Cartella Nodi assente' };
        Object.keys(locks || {}).forEach(branchKey => {
            const dir = path.join(nodesDir, branchKey);
            // la chiave del ramo è una cartella DENTRO Nodi/, mai `../`
            if (dir !== nodesDir && dentroDi(dir, [nodesDir]) && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
                const yml = yaml.dump(locks[branchKey], { lineWidth: -1, quotingType: '"', forceQuotes: false });
                scriviAtomico(path.join(dir, '_lock.yaml'), yml);
            }
        });
        // Cartella ponti (contributi inter-area dello studente) — sempre presente, anche vuota.
        const ponti = path.join(nodesDir, '_ponti');
        if (!fs.existsSync(ponti)) fs.mkdirSync(ponti, { recursive: true });
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

ipcMain.handle('load-vault', async (event, folderPath) => {
    try {
        if (!fs.existsSync(folderPath)) throw new Error("Cartella non trovata");
        if (!cartellaAmmessa(folderPath) && !ramoScelto(folderPath)) throw new Error(FUORI);

        if (typeof verificaAlbero === 'function') verificaAlbero(folderPath);
        // Load index.yaml — parsing robusto con js-yaml
        const indexPath = path.join(folderPath, 'index.yaml');
        const mapData = {
            nodes: [],
            links: [],
            sourcesDict: {},
            extractionMode: 'mindmap',
            rootNodeLabel: ''
        };
        if (fs.existsSync(indexPath)) {
            try {
                const indexContent = fs.readFileSync(indexPath, 'utf-8');
                const parsed = yaml.load(indexContent) || {};
                if (parsed.progetto) mapData.progetto = FilesCore.progettoDaIndice(parsed);
                if (parsed.extractionMode)  mapData.extractionMode  = parsed.extractionMode;
                if (parsed.rootNodeLabel)   mapData.rootNodeLabel   = parsed.rootNodeLabel;
                if (parsed.classe)          mapData.classe          = parsed.classe;
                if (parsed.materia)         mapData.materia         = parsed.materia;
                if (parsed.userProfile)     mapData.userProfile     = parsed.userProfile;
                if (parsed.customColors)    mapData.customColors    = parsed.customColors;
                if (parsed.generationUsage !== undefined) mapData.generationUsage = parsed.generationUsage;
                // 0061 (ADR 0013): l'id del progetto, solo nella forma che l'app conia
                if (FilesCore.idProgettoValido(parsed.projectId)) mapData.projectId = parsed.projectId;
            } catch(e) {
                console.warn('[MappAI] Errore parsing index.yaml con js-yaml, fallback manuale:', e.message);
                // Fallback legacy per vault creati con il vecchio formato
                const indexContent = fs.readFileSync(indexPath, 'utf-8');
                indexContent.split('\n').forEach(line => {
                    if (line.startsWith('extractionMode:')) mapData.extractionMode = line.split(':')[1].trim();
                    if (line.startsWith('rootNodeLabel:'))  mapData.rootNodeLabel  = line.substring(line.indexOf(':') + 1).trim();
                    if (line.startsWith('userProfile:'))    { try { mapData.userProfile     = JSON.parse(line.substring(line.indexOf(':') + 1).trim()); } catch(_){} }
                    if (line.startsWith('customColors:'))   { try { mapData.customColors    = JSON.parse(line.substring(line.indexOf(':') + 1).trim()); } catch(_){} }
                    if (line.startsWith('generationUsage:')){ try { mapData.generationUsage = JSON.parse(line.substring(line.indexOf(':') + 1).trim()); } catch(_){} }
                    // 0061: solo in colonna 0 — le chiavi `projectId` annidate nei consumi non sono l'identità
                    if (line.startsWith('projectId:')) {
                        const pid = line.substring(line.indexOf(':') + 1).trim().replace(/^["']|["']$/g, '');
                        if (FilesCore.idProgettoValido(pid)) mapData.projectId = pid;
                    }
                });
            }
        }

        // Load Tutor State
        const tutorPath = path.join(folderPath, 'chat_state.json');
        if (fs.existsSync(tutorPath)) {
            mapData.tutorState = JSON.parse(fs.readFileSync(tutorPath, 'utf-8'));
        }

        // Load links.json
        const linksPath = path.join(folderPath, 'links.json');
        if (fs.existsSync(linksPath)) {
            const rawLinks = JSON.parse(fs.readFileSync(linksPath, 'utf-8'));
            mapData.links = rawLinks.map(l => ({
                ...(l.id != null ? { id: l.id } : {}),
                ...(l.bidirectional != null ? { bidirectional: l.bidirectional } : {}),
                ...(typeof l.explanation === 'string' && l.explanation.trim() ? { explanation: l.explanation } : {}),
                source: l.source,
                target: l.target,
                rel: l.relNone === true && l.rel === '' ? '' : l.rel || "include",
                ...(l.relNone === true && l.rel === '' ? { relNone: true } : {}),
                isCross: !!l.isCross
            }));
        }

        // Load Nodes
        const nodesDir = path.join(folderPath, 'Nodi');
        if (fs.existsSync(nodesDir)) {
            /* 0123 lotto 4: due file con lo stesso id (un salvataggio fermato a metà
               lascia il file del nome vecchio accanto a quello nuovo, finché il primo
               salvataggio riuscito non lo mette da parte) → vale il più recente */
            const _idDi = (testo) => { const m = testo.match(/^id:[ \t]*"?([^"\r\n]*)"?[ \t]*$/m); return m ? m[1] : null; };
            const _scelto = new Map();
            _vaultWalkMd(nodesDir).forEach(abs => {
                let id = null, t = 0;
                try { id = _idDi(fs.readFileSync(abs, 'utf-8')); t = fs.statSync(abs).mtimeMs; } catch (e) { return; }
                if (id == null) return;
                const c = _scelto.get(id);
                if (!c || t > c.t) _scelto.set(id, { abs, t });
            });
            const _daLeggere = new Set(Array.from(_scelto.values(), x => x.abs));
            _vaultWalkMd(nodesDir).forEach(absPath => {
                if (!_daLeggere.has(absPath)) return;
                const content = fs.readFileSync(absPath, 'utf-8');
                const fmMatch = content.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
                const parts = fmMatch ? ['', fmMatch[1], fmMatch[2]] : content.split('---');
                // 0123 lotto 4: solo i nodi dell'app; le note del docente restano in Nodi/ e non entrano in mappa
                if (parts.length >= 3 && _fmDellApp(parts[1])) {
                    const fmLines = parts[1].trim().split('\n');
                    const node = { chunks: [] };
                    let parsedFm = null;
                    try { parsedFm = yaml.load(parts[1]); } catch (e) { /* vecchio YAML non escapato: rimane il parser legacy */ }
                    fmLines.forEach(l => {
                        const colonIdx = l.indexOf(':');
                        if (colonIdx === -1) return;
                        const k = l.substring(0, colonIdx).trim();
                        const v = l.substring(colonIdx + 1).trim();
                        const cleanV = v.replace(/^"(.*)"$/, '$1');
                        if (k === 'id') node.id = cleanV;
                        if (k === 'label') node.label = cleanV;
                        if (k === 'level') node.level = parseInt(cleanV);
                        if (k === 'group') node.group = parseInt(cleanV);
                        if (k === 'parent') node.parent = cleanV;
                        if (k === 'images') {
                            try { node.images = JSON.parse(v); } catch(e) {}
                        }
                        if (k === 'iconVisibility') {
                            try { node.iconVisibility = JSON.parse(v); } catch(e) {}
                        }
                        if (k === 'hasCustomText') node.hasCustomText = (cleanV === 'true');
                        if (k === 'hasCustomImage') node.hasCustomImage = (cleanV === 'true');
                        if (k === 'x') { node.x = parseFloat(cleanV); node.fx = node.x; }
                        if (k === 'y') { node.y = parseFloat(cleanV); node.fy = node.y; }
                        if (k === 'savedX') node.savedX = parseFloat(cleanV);
                        if (k === 'savedY') node.savedY = parseFloat(cleanV);
                        if (k === 'studyStatus') node.studyStatus = cleanV;
                        if (k === 'nextReview') node.nextReview = parseInt(cleanV);
                        if (k === 'lastReviewed') node.lastReviewed = parseInt(cleanV);
                    });
                    if (parsedFm && typeof parsedFm === 'object') {
                        // JSON quoting in new frontmatter preserves quotes and Unicode;
                        // legacy fallback above remains available for malformed old files.
                        ['id', 'label', 'level', 'group', 'parent', 'images', 'urls', 'iconVisibility', 'hasCustomText', 'hasCustomImage'].forEach(k => {
                            if (Object.prototype.hasOwnProperty.call(parsedFm, k)) node[k] = parsedFm[k];
                        });
                        node.id = String(node.id);
                    }

                    // Remove embedded images from description text since they are in node.images
                    let body = parts.slice(2).join('---').trim();
                    body = body.replace(/!\[\[.*?\]\]\n\n/g, '');
                    
                    const hasMetadata = parsedFm && parsedFm.reviewMeta && parsedFm.reviewMeta.schema === 'mappai-node-meta@1';
                    const fontiAt = hasMetadata ? ((parsedFm.reviewMeta.chunks || []).length ? body.lastIndexOf('\n\n## Fonti\n') : -1) : body.indexOf('## Fonti');
                    const fontiPart = fontiAt < 0 ? [body] : [body.slice(0, fontiAt), body.slice(fontiAt).replace(/^\s*## Fonti\s*\n?/, '')];
                    if (fontiPart.length > 1) {
                        node.desc = fontiPart[0].replace(/^# .*\n\n/, '').trim();
                        const fontiLines = fontiPart[1].trim().split('\n- ');
                        fontiLines.forEach(f => {
                            // Strip leading "- " if present due to split or format
                            let cleanLine = f.replace(/^- /, '').trim();
                            const matchWithSource = cleanLine.match(/\[(.*?) \| (.*?)\]: (.*)/);
                            if (matchWithSource) {
                                node.chunks.push({ title: matchWithSource[1], source: matchWithSource[2], text: matchWithSource[3] });
                            } else {
                                // Fallback for legacy vaults without " | Source"
                                const matchSimple = cleanLine.match(/\[(.*?)\]: (.*)/);
                                if (matchSimple) {
                                    node.chunks.push({ title: matchSimple[1], source: 'Originale', text: matchSimple[2] });
                                }
                            }
                        });
                    } else {
                        node.desc = body.replace(/^# .*\n\n/, '').trim();
                    }
                    node.content = node.desc;
                    const metadataRestored = ReviewStore.restoreNodeMetadata(node, parsedFm && parsedFm.reviewMeta, mapData);
                    if (!metadataRestored && node.chunks.length) mapData.sourcesDict[node.id] = node.chunks.map(c => Object.assign({}, c));
                    mapData.nodes.push(node);
                }
            });
        }
        // Load branch locks (JIGSAW): _lock.yaml per cartella ramo → mapData.branchLocks
        mapData.branchLocks = {};
        try {
            if (fs.existsSync(nodesDir)) {
                fs.readdirSync(nodesDir, { withFileTypes: true }).forEach(ent => {
                    if (!ent.isDirectory()) return;
                    const lp = path.join(nodesDir, ent.name, '_lock.yaml');
                    if (fs.existsSync(lp)) {
                        try { mapData.branchLocks[ent.name] = yaml.load(fs.readFileSync(lp, 'utf-8')); } catch (e) {}
                    }
                });
            }
        } catch (e) {}

        // Load JIGSAW bridges: Nodi/_ponti/_bridges.json → uniti ai link (con i marker isBridge)
        try {
            const bpath = path.join(nodesDir, '_ponti', '_bridges.json');
            if (fs.existsSync(bpath)) {
                const br = JSON.parse(fs.readFileSync(bpath, 'utf-8'));
                if (Array.isArray(br)) mapData.links = (mapData.links || []).concat(br);
            }
        } catch (e) {}

        // Load Study Sets
        mapData.studySets = [];
        const studyDir = path.join(folderPath, 'Materiale Studio');
        if (fs.existsSync(studyDir)) {
            const files = fs.readdirSync(studyDir).filter(f => f.endsWith('.json'));
            files.forEach(file => {
                try {
                    const content = fs.readFileSync(path.join(studyDir, file), 'utf-8');
                    const set = JSON.parse(content);
                    mapData.studySets.push(set);
                } catch(e) {}
            });
            /* Scarta i set marcati per un'ALTRA mappa e deduplica per `id`:
               due file con lo stesso id sono lo stesso set (i doppioni che la
               rinomina lasciava indietro). Senza questo, «Project E» apriva
               NOVE set invece di tre. */
            mapData.studySets = FilesCore.setsDelVault(mapData.studySets, mapData.rootNodeLabel);
        }

        // vista.json (15/8): Vista studio · focus · timeline · foglio nodi.
        // Solo lettura e consegna: ad applicarla è il core, lato renderer.
        try {
            const vp = path.join(folderPath, 'vista.json');
            if (fs.existsSync(vp)) mapData.vista = JSON.parse(fs.readFileSync(vp, 'utf-8'));
        } catch (e) { /* vista corrotta: la mappa si apre lo stesso, senza */ }

        const reviewManifest = ReviewStore.readManifest(folderPath);
        mapData._pipelineManifest = reviewManifest && mapData.progetto
            ? NomeCartellaCore.riparaPercorsi(reviewManifest,folderPath).manifest : reviewManifest || null;
        return { success: true, data: mapData };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// META-ANALISI: elenca le sottocartelle-vault dentro un parent (le copie studenti).
ipcMain.handle('list-vault-subfolders', async (event, parentPath) => {
    try {
        if (!parentPath || !fs.existsSync(parentPath)) return { folders: [] };
        if (!radiciScelte.has(parentPath) && !cartellaAmmessa(parentPath)) return { folders: [], error: FUORI };
        const folders = fs.readdirSync(parentPath, { withFileTypes: true })
            .filter(e => e.isDirectory())
            .map(e => ({ name: e.name, path: path.join(parentPath, e.name) }))
            .filter(f => fs.existsSync(path.join(f.path, 'Nodi')) || fs.existsSync(path.join(f.path, 'index.yaml')));
        return { folders: folders };
    } catch (err) {
        return { folders: [], error: err.message };
    }
});

// META-ANALISI: legge Studio Attivo/sessioni.jsonl di un vault → array di record sessione.
ipcMain.handle('read-study-sessions', async (event, vaultPath) => {
    try {
        if (!cartellaAmmessa(vaultPath)) return { sessions: [], mastery: null, error: FUORI };   // 0123 lotto 4
        let sessions = [];
        const p = path.join(vaultPath, 'Studio Attivo', 'sessioni.jsonl');
        if (fs.existsSync(p)) {
            sessions = fs.readFileSync(p, 'utf-8').split('\n').filter(Boolean).map(line => {
                try { return JSON.parse(line); } catch (e) { return null; }
            }).filter(Boolean);
        }
        // Store di padronanza (accuratezza + fluenza per pinpoint), se esportato nel vault.
        let mastery = null;
        const mp = path.join(vaultPath, 'Studio Attivo', 'mastery.json');
        if (fs.existsSync(mp)) {
            try { mastery = JSON.parse(fs.readFileSync(mp, 'utf-8')); } catch (e) {}
        }
        return { sessions: sessions, mastery: mastery };
    } catch (err) {
        return { sessions: [], mastery: null, error: err.message };
    }
});

// MEMORY DUNGEON: piani custom dal vault (Memory Dungeon/piani/*.json + Memory Dungeon/ruleset.json).
// Contratto mappai-dungeon-floor@1 — design: docs/game-design/VAULT_DUNGEON_MAPS_CONTRACT.md
// Nome file LIBERO: il legame al piano viene dal nome `piano-N.json` se presente,
// altrimenti dal campo "id" interno ("piano-N") — così un file ricevuto da docente o
// compagno si droppa in piani/ senza doverlo rinominare. Due file per lo stesso piano
// → vince il più recente (mtime), con warning.
// Cartella assente o file rotti → si torna al procedurale (fallback nel renderer).
ipcMain.handle('load-dungeon-floors', async (event, vaultPath) => {
    try {
        if (!vaultPath) return { success: false, error: 'vaultPath mancante' };
        if (!cartellaAmmessa(vaultPath)) return { success: false, error: FUORI };   // 0123 lotto 4
        const dir = path.join(vaultPath, 'Memory Dungeon');
        const pianiDir = path.join(dir, 'piani');
        const out = { success: true, plans: {}, ruleset: null, materials: null };
        const rp = path.join(dir, 'ruleset.json');
        if (fs.existsSync(rp)) {
            try { out.ruleset = JSON.parse(fs.readFileSync(rp, 'utf-8')); }
            catch (e) { console.warn('Memory Dungeon/ruleset.json non valido:', e.message); }
        }
        // texture + materiali del vault (contratto: mappai-dungeon-materials@1)
        const mp = path.join(dir, 'materiali.json');
        if (fs.existsSync(mp)) {
            try { out.materials = JSON.parse(fs.readFileSync(mp, 'utf-8')); }
            catch (e) { console.warn('Memory Dungeon/materiali.json non valido:', e.message); }
        }
        // mappa-mondo (contratto §11: mappai-dungeon-world@1) — se presente e valida,
        // il gioco può partire in modalità mondo al posto della pila di piani
        const wp = path.join(dir, 'mondo.json');
        out.world = null;
        if (fs.existsSync(wp)) {
            try { out.world = JSON.parse(fs.readFileSync(wp, 'utf-8')); }
            catch (e) { console.warn('Memory Dungeon/mondo.json non valido:', e.message); }
        }
        if (fs.existsSync(pianiDir)) {
            const chosen = {};   // idx → { mtime, file }
            for (const f of fs.readdirSync(pianiDir)) {
                if (!/\.json$/i.test(f)) continue;
                const full = path.join(pianiDir, f);
                let plan;
                try { plan = JSON.parse(fs.readFileSync(full, 'utf-8')); }
                catch (e) { console.warn('Memory Dungeon/piani/' + f + ' non valido:', e.message); continue; }
                const m = f.match(/^piano-(\d+)\.json$/i) ||
                    (plan && typeof plan.id === 'string' ? plan.id.match(/^piano-(\d+)$/) : null);
                if (!m) {
                    console.warn('Memory Dungeon/piani/' + f + ': manca il legame al piano (nome piano-N.json o campo "id") — ignorato');
                    continue;
                }
                const idx = m[1];
                const mtime = fs.statSync(full).mtimeMs;
                if (chosen[idx]) {
                    const keep = chosen[idx].mtime >= mtime ? chosen[idx].file : f;
                    console.warn('Memory Dungeon/piani: piano-' + idx + ' definito da più file (' + chosen[idx].file + ', ' + f + ') — vince il più recente: ' + keep);
                    if (chosen[idx].mtime >= mtime) continue;
                }
                chosen[idx] = { mtime, file: f };
                out.plans[idx] = plan;
            }
        }
        return out;
    } catch (err) {
        console.error('Errore load-dungeon-floors:', err);
        return { success: false, error: err.message };
    }
});

// MEMORY DUNGEON STUDIO: scrive texture+materiali del vault (Memory Dungeon/materiali.json).
// Schema mappai-dungeon-materials@1 — un piano con facce testurizzate senza le sue
// texture sarebbe rotto: le librerie viaggiano col vault (e col pacchetto classe).
ipcMain.handle('save-dungeon-materials', async (event, { vaultPath, materials }) => {
    try {
        if (!vaultPath || !materials) return { success: false, error: 'vaultPath o materials mancante' };
        if (!cartellaAmmessa(vaultPath,true)) return { success: false, error: FUORI };   // 0123 lotto 4
        const dir = path.join(vaultPath, 'Memory Dungeon');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        scriviAtomico(path.join(dir, 'materiali.json'), JSON.stringify(materials, null, 2));
        return { success: true };
    } catch (err) {
        console.error('Errore save-dungeon-materials:', err);
        return { success: false, error: err.message };
    }
});

// MEMORY DUNGEON STUDIO: scrive il ruleset del docente (Memory Dungeon/ruleset.json).
// Form nella landing Studio (contratto §3: soglie + severità, 1 per vault).
ipcMain.handle('save-dungeon-ruleset', async (event, { vaultPath, ruleset }) => {
    try {
        if (!vaultPath || !ruleset) return { success: false, error: 'vaultPath o ruleset mancante' };
        if (!cartellaAmmessa(vaultPath,true)) return { success: false, error: FUORI };   // 0123 lotto 4
        const dir = path.join(vaultPath, 'Memory Dungeon');
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        scriviAtomico(path.join(dir, 'ruleset.json'), JSON.stringify(ruleset, null, 2));
        return { success: true };
    } catch (err) {
        console.error('Errore save-dungeon-ruleset:', err);
        return { success: false, error: err.message };
    }
});

// MEMORY DUNGEON STUDIO: esporta un pacchetto classe (bundle multi-piano) da condividere.
// Legge i piani scelti dal vault, chiede dove salvare, scrive un file unico.
ipcMain.handle('export-dungeon-bundle', async (event, { vaultPath, ids, title, author }) => {
    try {
        if (!vaultPath || !Array.isArray(ids) || !ids.length) return { success: false, error: 'vaultPath o ids mancanti' };
        if (!cartellaAmmessa(vaultPath)) return { success: false, error: FUORI };   // 0123 lotto 4
        if (!ids.every(id => /^\d+$/.test(String(id)))) return { success: false, error: 'ids non validi' };
        const pianiDir = path.join(vaultPath, 'Memory Dungeon', 'piani');
        const floors = [];
        for (const id of ids) {
            const p = path.join(pianiDir, 'piano-' + id + '.json');
            if (fs.existsSync(p)) floors.push(JSON.parse(fs.readFileSync(p, 'utf-8')));
        }
        if (!floors.length) return { success: false, error: 'nessun piano trovato' };
        const bundle = {
            schema: 'mappai-dungeon-bundle@1',
            title: title || path.basename(vaultPath) + ' — pacchetto piani',
            author: author || '',
            created: new Date().toISOString().slice(0, 10),
            floors
        };
        // le texture/materiali del vault viaggiano col pacchetto (facce testurizzate)
        const bmp = path.join(vaultPath, 'Memory Dungeon', 'materiali.json');
        if (fs.existsSync(bmp)) {
            try { bundle.materials = JSON.parse(fs.readFileSync(bmp, 'utf-8')); } catch (e) { /* senza materiali */ }
        }
        const win = BrowserWindow.fromWebContents(event.sender);
        const res = await dialog.showSaveDialog(win, {
            title: 'Esporta pacchetto classe',
            defaultPath: path.join(app.getPath('documents'), (bundle.title || 'pacchetto').replace(/[/\\:]/g, '-') + '.mappai-dungeon.json'),
            filters: [{ name: 'Pacchetto Memory Dungeon', extensions: ['json'] }]
        });
        if (res.canceled || !res.filePath) return { success: false, canceled: true };
        fs.writeFileSync(res.filePath, JSON.stringify(bundle, null, 2), 'utf-8');
        return { success: true, file: res.filePath, floors: floors.length };
    } catch (err) {
        console.error('Errore export-dungeon-bundle:', err);
        return { success: false, error: err.message };
    }
});

// ============================================================
// KNOWLEDGE GARDEN (pivot 10/7/26) — sessione LAN dal PC docente.
// Lo Studio avvia il server (garden-server.js), gli studenti si collegano
// dal browser via QR. Archivio: ~/Documents/MappAI - Knowledge Garden/<slug>/
// ============================================================
const { createGardenServer } = require('./garden-server');
let gardenSrv = null;
let gardenInfo = null;   // { port, urls, token, dir, name }

function gardenBaseDir() {
    return gardensBaseDir();   // 010: Giardini se organizzato, altrimenti MappAI - Knowledge Garden
}
function lanUrls(port) {
    const urls = [];
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
        for (const i of ifaces[name] || []) {
            /* 0134 (A5, gate del 1/11: «sotto il QR ci sono due indirizzi url, perché?»): via i 169.254.x.x, gli
               indirizzi che il Mac si dà da solo su un'interfaccia senza rete (un cavo, Thunderbolt): gli allievi non
               ci arrivano, e il QR usa il primo dell'elenco */
            if (i.family === 'IPv4' && !i.internal && !/^169\.254\./.test(i.address)) urls.push('http://' + i.address + ':' + port);
        }
    }
    if (!urls.length) urls.push('http://localhost:' + port);
    return urls;
}

// ── Variante WEB (relay Infomaniak) ─────────────────────────────────────────
// Se il renderer passa netMode:'web', la sessione viene registrata sul relay
// (relay-client.js → wss in uscita) e il QR usa l'URL pubblico https://…/j/<code>.
// Il server locale resta identico: il relay gli inoltra le richieste studente
// su 127.0.0.1. Relay irraggiungibile → fallback LAN con flag relayFallback
// (il wizard mostra un toast e la sessione parte comunque in modalità WiFi).
const relayClient = require('./relay-client');
const relayHandles = {}; // kind ('live'|'collab'|'tutor'|'materials'|'garden') → handle

function closeRelay(kind) {
    if (relayHandles[kind]) {
        try { relayHandles[kind].close(); } catch (e) { /* già chiuso */ }
        relayHandles[kind] = null;
    }
}

async function maybeRelay(kind, info, opts, activity, mode) {
    closeRelay(kind); // il restart della sessione chiude sempre il relay precedente
    if (!opts || opts.netMode !== 'web') return info;
    try {
        const h = await relayClient.openSession({
            relayUrl: relayUrlSetting(), activity,
            token: info.token, localPort: info.port, mode: mode || null
        });
        relayHandles[kind] = h;
        console.log('[relay] sessione ' + kind + ' pubblicata: ' + h.publicUrl);
        return Object.assign({}, info, {
            netMode: 'web', urls: [h.publicUrl], lanUrls: info.urls, relayCode: h.code
        });
    } catch (e) {
        console.warn('[relay] non raggiungibile (' + e.message + ') → fallback LAN per ' + kind);
        return Object.assign({}, info, { netMode: 'lan', relayFallback: true, relayError: e.message });
    }
}

// Avvia (o RIPRENDE) una sessione. Payload dal renderer Studio:
// { name, plotSize, template (map JSON), libs {textures,materials,assets} }
ipcMain.handle('garden-start-session', async (event, opts) => {
    try {
        if (gardenSrv) { await gardenSrv.stop(); gardenSrv = null; gardenInfo = null; }
        const name = (opts && opts.name) || 'Knowledge Garden';
        const slug = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sessione';
        const dir = path.join(gardenBaseDir(), slug);
        const resuming = fs.existsSync(path.join(dir, 'session.json'));
        gardenSrv = createGardenServer({
            repoRoot: __dirname,
            dir,
            session: { name, plotSize: (opts && opts.plotSize) || 15 },
            template: opts && opts.template,
            libs: (opts && opts.libs) || {}
        });
        let port = null, lastErr = null;
        for (let p = 8765; p <= 8775; p++) {
            try { port = await gardenSrv.listen(p, '0.0.0.0'); break; }
            catch (e) { lastErr = e; }
        }
        if (!port) throw lastErr || new Error('nessuna porta libera 8765-8775');
        const st = gardenSrv.state();
        gardenInfo = {
            port, urls: lanUrls(port), token: st.session.token,
            adminToken: st.session.adminToken, dir, name, resumed: resuming,
            // la modalità viaggia con l'info: riagganciando una sessione dopo un
            // riavvio dell'app, la dashboard deve sapere quali report esistono
            mode: o.mode || 'quiz'
        };
        gardenInfo = await maybeRelay('garden', gardenInfo, opts, 'garden');
        console.log('[garden] sessione avviata su :' + port, resuming ? '(RIPRESA)' : '');
        return Object.assign({ success: true, plots: st.plots.length }, gardenInfo);
    } catch (err) {
        console.error('Errore garden-start-session:', err);
        gardenSrv = null;
        return { success: false, error: err.message };
    }
});

ipcMain.handle('garden-stop-session', async () => {
    try {
        closeRelay('garden');
        if (gardenSrv) { await gardenSrv.stop(); gardenSrv = null; gardenInfo = null; }
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// Polling della dashboard Studio: claims + consegne
ipcMain.handle('garden-session-status', async () => {
    if (!gardenSrv) return { success: false, error: 'nessuna sessione attiva' };
    return Object.assign({ success: true }, gardenSrv.state(), {
        port: gardenInfo.port, urls: gardenInfo.urls, dir: gardenInfo.dir
    });
});

ipcMain.handle('garden-open-folder', async () => {
    const dir = gardenInfo ? gardenInfo.dir : gardenBaseDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return { success: true, dir };
});

// ══════════════════════════════════════════════════════════════════════════
// LAVAGNA COLLABORATIVA (003) — server LAN, stesso pattern del Knowledge Garden
// ══════════════════════════════════════════════════════════════════════════
const { createCollabServer } = require('./collab-server');
let collabSrv = null;
let collabInfo = null;

function collabBaseDir() {
    // 010: sessioni Lavagna in "Attività di studio" se organizzato, altrimenti MappAI - Lavagna.
    return filesOrganized() ? activityBaseDir() : path.join(documentsDir(), 'MappAI - Lavagna');
}

// Avvia (o RIPRENDE) una sessione lavagna. Payload dal renderer:
// { name (nome mappa), rootLabel (tema centrale) }
ipcMain.handle('collab-start-session', async (event, opts) => {
    try {
        if (collabSrv) { await collabSrv.stop(); collabSrv = null; collabInfo = null; }
        const name = (opts && opts.name) || 'Lavagna';
        const legacySlug = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'sessione';
        const requestedMode = (opts && opts.loginMode) === 'individual' ? 'individual' : 'group';
        // Ripresa ESPLICITA di una sessione scelta dal docente (menu «Riprendi» nel modale):
        // punta il server alla cartella indicata → ne recupera board/gruppi/QR. Prevale sul
        // naming progressivo. Il loginMode effettivo lo detta il session.json su disco.
        let dir, resuming;
        const resumeDir = opts && opts.resumeDir ? String(opts.resumeDir) : '';
        if (resumeDir && !dentroRadici(resumeDir)) return { success: false, error: FUORI };   // 0123 lotto 4
        const annualita = accessoAnnualita(opts || {}, requestedMode === 'individual');
        if (resumeDir && fs.existsSync(path.join(resumeDir, 'session.json'))) {
            dir = resumeDir; resuming = true;
            const prima = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8')).session;
            if (prima.annualitaId !== annualita.annualitaId || (prima.loginMode || 'group') !== requestedMode) throw new Error('Annualità o modalità diversa.');
            if (requestedMode === 'individual' && !prima.annualitaId) accessoAnnualita({ className: prima.className }, true);
        } else {
            // Progressivo per somministrazione (…-00, …-01, …). Crash-safe: riprende l'ultima
            // Lavagna del giorno SOLO se è ancora aperta (phase ≠ closed → "Ferma server" la
            // chiude) E la modalità login coincide con quella scelta ora. Modalità diversa o
            // sessione conclusa → nuova cartella pulita (niente più ripresa della vecchia).
            ({ dir, resuming } = progressiveSessionDir(
                { name, activity: 'lavagna', className: (opts && opts.className) || '', scope: (opts && opts.scope) || '', legacyBase: 'MappAI - Lavagna', legacySlug },
                doc => doc && doc.session && doc.session.phase !== 'closed' && doc.session.annualitaId === annualita.annualitaId
                    && ((doc.session.loginMode === 'individual' ? 'individual' : 'group') === requestedMode)
            ));
        }
        fs.mkdirSync(dir, { recursive: true });
        collabSrv = createCollabServer({
            annualita,
            repoRoot: __dirname,
            dir,
            // Login flessibile (008 US5): loginMode/roster pass-through (default = gruppi)
            session: { name, rootLabel: (opts && opts.rootLabel) || name, loginMode: requestedMode, className: (opts && opts.className) || '', scope: (opts && opts.scope) || '',
                projectId: FilesCore.idProgettoValido(opts && opts.projectId) ? opts.projectId : '' },   // 0139: il progetto, per «Attività già svolte»
            roster: (opts && Array.isArray(opts.roster)) ? opts.roster : []
        });
        let port = null, lastErr = null;
        for (let p = 8766; p <= 8776; p++) {
            try { port = await collabSrv.listen(p, '0.0.0.0'); break; }
            catch (e) { lastErr = e; }
        }
        if (!port) throw lastErr || new Error('nessuna porta libera 8766-8776');
        const st = collabSrv.state();
        collabInfo = {
            codiceAnno: annualita.codiceAnno,
            port, urls: lanUrls(port), token: st.session.token,
            adminToken: st.session.adminToken, dir, name, resumed: resuming
        };
        collabInfo = await maybeRelay('collab', collabInfo, opts, 'collab');
        console.log('[collab] sessione lavagna avviata su :' + port, resuming ? '(RIPRESA)' : '');
        return Object.assign({ success: true, groups: st.groups.length }, collabInfo);
    } catch (err) {
        console.error('Errore collab-start-session:', err);
        collabSrv = null;
        return { success: false, error: err.message };
    }
});

ipcMain.handle('collab-stop-session', async () => {
    try {
        closeRelay('collab');
        // Chiusura ESPLICITA (il docente ferma il server): marca la sessione 'closed' su
        // disco → il prossimo avvio parte da una cartella progressiva nuova. Senza questo,
        // un semplice riavvio dell'app la riprenderebbe (crash-safety), riproponendo il
        // lavoro precedente. Se invece l'app crasha (nessuno stop) la sessione resta aperta
        // → ripresa voluta.
        if (collabSrv && collabSrv.markClosed) { try { collabSrv.markClosed(); } catch (e) { /* best-effort */ } }
        if (collabSrv) { await collabSrv.stop(); collabSrv = null; collabInfo = null; }
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// Info sessione corrente (il polling dei gruppi lo fa il renderer
// direttamente su 127.0.0.1:<port>/api/status con l'adminToken)
ipcMain.handle('collab-session-info', async () => {
    if (!collabSrv || !collabInfo) return { success: false, error: 'nessuna sessione attiva' };
    return Object.assign({ success: true }, collabInfo);
});

ipcMain.handle('collab-open-folder', async () => {
    const dir = collabInfo ? collabInfo.dir : collabBaseDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return { success: true, dir };
});

// Elenca le sessioni Lavagna salvate su disco (per il menu «Riprendi» del modale).
// Cammina la base (organizzata o storica) cercando i session.json della lavagna.
ipcMain.handle('collab-sessions-list', async () => {
    try {
        const out = [];
        const walk = (root, depth) => {
            if (depth > 4) return;
            let entries = [];
            try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
            const sj = path.join(root, 'session.json');
            if (entries.some(e => e.isFile() && e.name === 'session.json')) {
                try {
                    const doc = JSON.parse(fs.readFileSync(sj, 'utf8'));
                    const s = doc.session || doc;
                    if (s && (doc.schema === 'mappai-collab-session@1' || s.activity === 'lavagna')) {
                        let groupCount = Array.isArray(doc.groups) ? doc.groups.length : 0;
                        try {
                            const bp = path.join(root, 'board.json');
                            if (fs.existsSync(bp)) groupCount = (JSON.parse(fs.readFileSync(bp, 'utf8')).groups || []).length;
                        } catch (e) { /* board illeggibile → conteggio dai gruppi indice */ }
                        out.push({
                            dir: root, name: s.name || 'Lavagna', className: s.className || '',
                            loginMode: s.loginMode === 'individual' ? 'individual' : 'group',
                            phase: s.phase || 'open', startedAt: s.startedAt || null, groupCount
                        });
                    }
                } catch (e) { /* session.json illeggibile → salta */ }
                return; // cartella-sessione: niente sotto-sessioni
            }
            entries.filter(e => e.isDirectory()).forEach(e => walk(path.join(root, e.name), depth + 1));
        };
        const base = collabBaseDir();
        if (fs.existsSync(base)) walk(base, 0);
        out.sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
        return { success: true, sessions: out };
    } catch (err) { return { success: false, error: err.message, sessions: [] }; }
});

// ══════════════════════════════════════════════════════════════════════════
// MAPPAI LIVE — Studio attivo via QR + Materiali (stesso pattern LAN)
// Quiz: ~/Documents/MappAI - Live/<slug-sessione>/ · porte 8767-8777
// Materiali: sottocartella materiali-<slug>-<data>/ · porte 8768-8778
// Classi (roster credenziali): ~/Documents/MappAI - Classi/classi.json
// ══════════════════════════════════════════════════════════════════════════
const { createLiveServer, createMaterialsServer } = require('./live-server');
let liveSrv = null, liveInfo = null;
let liveMatSrv = null, liveMatInfo = null;

function liveBaseDir() { return filesOrganized() ? activityBaseDir() : path.join(documentsDir(), 'MappAI - Live'); }
/* 010; 0104 (bivio 6): con la struttura nuova sta in Sistema/. Se lì non c'è
   ancora e c'è quello vecchio (lo spostamento non è riuscito), si usa il vecchio:
   le classi non spariscono. */
function classiFile() {
    const vecchio = path.join(classesBaseDir(), FilesCore.CLASSI_JSON);
    if (!strutturaV2()) return vecchio;
    const nuovo = sistemaDir(FilesCore.CLASSI_JSON);
    return (!fs.existsSync(nuovo) && fs.existsSync(vecchio)) ? vecchio : nuovo;
}
function slugLive(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}
function dateStamp() {
    const d = new Date(); const p = n => String(n).padStart(2, '0');
    return p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear();
}

// (parent, baseName, sep) per una sessione — organizzato o storico. Riusato da tutte
// le attività LAN (live/tutor/lavagna) per il naming progressivo.
//   o = { name, activity, className, scope, legacyBase, legacySlug }
function sessionParentBase(o) {
    o = o || {};
    if (filesOrganized()) {
        const parent = path.join(activityBaseDir(), FilesCore.classFolder(o.className || ''));   // 0104: in Sistema/ con la struttura nuova
        const baseName = FilesCore.sessionFolderName({
            className: o.className || '', activity: o.activity || 'quiz',
            map: o.name || 'Sessione', scope: o.scope || '', date: Date.now()
        });
        return { parent, baseName, sep: ' · ' };
    }
    return { parent: path.join(documentsDir(), o.legacyBase), baseName: o.legacySlug, sep: '-' };
}

// Cartella di UNA somministrazione, con suffisso progressivo (…-00, …-01, …). Più sessioni
// per la stessa classe/mappa nello stesso giorno = cartelle DISTINTE → non si ricade più
// sulla sessione (chiusa) precedente. Crash-safe: se l'ultima è ancora RIPRENDIBILE
// (canResume(doc) → true, es. phase ≠ closed) la riprende con lo stesso token/QR; altrimenti
// ne crea una nuova col numero successivo. La prima del giorno termina sempre con "00".
//   o = come sessionParentBase;  canResume(sessionDoc) = predicato sul session.json su disco
function accessoAnnualita(opts, individuale) {
    if (!individuale) return {};
    const file = classiFile();
    if (!fs.existsSync(file)) return {};
    const registro = JSON.parse(fs.readFileSync(file, 'utf8'));
    const classe = registro.classes.find(c => c.id === opts.classId);
    if (!classe && (opts.classId || (registro.archivedClasses || []).some(c => c.name === opts.className) ||
        registro.classes.some(c => c.codiceAnno && c.name === opts.className))) throw new Error('Classe archiviata o non disponibile.');
    if (!classe?.codiceAnno) return {};
    return { annualitaId: classe.id, codiceAnno: classe.codiceAnno,
        roster: classe.students.map(({ emojiKey, emoji, num, name }) => ({ emojiKey, emoji, num, name })),
        iscritta(emojiKey, num) {
            try {
                const attuale = JSON.parse(fs.readFileSync(file, 'utf8')).classes.find(c => c.id === classe.id);
                return attuale?.codiceAnno === classe.codiceAnno && attuale.students.some(s =>
                    s.emojiKey === emojiKey && String(s.num).padStart(2, '0') === String(num).padStart(2, '0'));
            } catch { return false; }
        } };
}

function progressiveSessionDir(o, canResume) {
    const { parent, baseName, sep } = sessionParentBase(o);
    let names = [];
    try { names = fs.readdirSync(parent, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name); }
    catch (e) { /* genitore non esiste ancora → prima somministrazione */ }
    const seq = FilesCore.sessionSeq(names, baseName, sep);
    if (seq.last && typeof canResume === 'function') {
        try {
            const doc = JSON.parse(fs.readFileSync(path.join(parent, seq.last, 'session.json'), 'utf8'));
            if (canResume(doc)) return { dir: path.join(parent, seq.last), resuming: true };
        } catch (e) { /* session.json assente/illeggibile → nuova */ }
    }
    return { dir: path.join(parent, baseName + sep + seq.next), resuming: false };
}

// Avvia (o RIPRENDE) una sessione quiz live. Payload dal renderer:
// { name (titolo mappa), activity, className, durationMin, roster, questions }
ipcMain.handle('live-start-session', async (event, opts) => {
    try {
        if (liveSrv) { await liveSrv.stop(); liveSrv = null; liveInfo = null; }
        const o = opts || {};
        const name = o.name || 'Quiz';
        // Progressivo per somministrazione (…-00, …-01, …): due quiz stesso giorno/classe
        // = cartelle distinte, mai ripresa della sessione chiusa precedente (crash-safe
        // solo sull'ultima ancora aperta, phase ≠ closed).
        const annualita = accessoAnnualita(o, o.loginMode !== 'group');
        const legacySlug = [slugLive(name), slugLive(o.activity || 'quiz'), slugLive(o.className || 'classe'), dateStamp()].join('-');
        const { dir, resuming } = progressiveSessionDir(
            { name, activity: o.activity || 'quiz', className: o.className || '', scope: o.scope || '', legacyBase: 'MappAI - Live', legacySlug },
            doc => doc && doc.session && doc.session.phase !== 'closed' && doc.session.annualitaId === annualita.annualitaId
        );
        fs.mkdirSync(dir, { recursive: true });
        liveSrv = createLiveServer({
            annualita,
            repoRoot: __dirname, dir,
            // Timeline Live (008): mode/loginMode/hintMode/build pass-through (default = quiz storico)
            session: {
                name, activity: o.activity || 'Quiz', className: o.className || '',
                projectId: FilesCore.idProgettoValido(o.projectId) ? o.projectId : '',   // 0139: il progetto, per «Attività già svolte»
                materiale: typeof o.materiale === 'string' ? o.materiale : '',   // 0127: genere e angolo per i titoli dei report
                scope: o.scope || '',   // 010: ramo L1 coperto
                durationMin: Number(o.durationMin) || 0,
                mode: o.mode || 'quiz', loginMode: o.loginMode || 'individual',
                hintMode: o.hintMode || 'onrequest', build: o.build || null,
                scelta: o.scelta || null,   // «Domande a scelta»: le leve del docente
                feedbackImmediato: o.feedbackImmediato === true,   // «Correggi subito»
                font: typeof o.font === 'string' ? o.font : '',   // il carattere del docente (0112): il server lo espone solo se è nel catalogo
                revealAnswers: o.revealAnswers !== false   // report profilo con soluzioni (default ON)
            },
            roster: Array.isArray(o.roster) ? o.roster : [],
            questions: Array.isArray(o.questions) ? o.questions : []
        });
        let port = null, lastErr = null;
        for (let p = 8767; p <= 8777; p++) {
            try { port = await liveSrv.listen(p, '0.0.0.0'); break; } catch (e) { lastErr = e; }
        }
        if (!port) throw lastErr || new Error('nessuna porta libera 8767-8777');
        const st = liveSrv.state();
        liveInfo = {
            codiceAnno: annualita.codiceAnno,
            port, urls: lanUrls(port), token: st.session.token,
            adminToken: st.session.adminToken, dir, name, resumed: resuming
        };
        // Timeline "Costruisci" (mode build) ha una pagina studente diversa
        liveInfo = await maybeRelay('live', liveInfo, opts, 'live', o.mode === 'build' ? 'build' : null);
        console.log('[live] sessione quiz avviata su :' + port, resuming ? '(RIPRESA)' : '');
        return Object.assign({ success: true, questionCount: st.questionCount }, liveInfo);
    } catch (err) {
        console.error('Errore live-start-session:', err);
        liveSrv = null;
        return { success: false, error: err.message };
    }
});

ipcMain.handle('live-stop-session', async () => {
    try {
        closeRelay('live');
        if (liveSrv) { await liveSrv.stop(); liveSrv = null; liveInfo = null; }
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// Info sessione (il polling della dashboard lo fa il renderer direttamente su
// 127.0.0.1:<port>/api/status con l'adminToken)
ipcMain.handle('live-session-info', async () => {
    if (!liveSrv || !liveInfo) return { success: false, error: 'nessuna sessione attiva' };
    return Object.assign({ success: true }, liveInfo, liveSrv.state());
});

ipcMain.handle('live-open-folder', async () => {
    const dir = liveInfo ? liveInfo.dir : liveBaseDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return { success: true, dir };
});

// ── Materiali di studio (download via QR, nessun login) ──
ipcMain.handle('live-materials-start', async (event, opts) => {
    try {
        if (liveMatSrv) { await liveMatSrv.stop(); liveMatSrv = null; liveMatInfo = null; }
        const name = (opts && opts.name) || 'Materiali';
        const dir = path.join(liveBaseDir(), 'materiali-' + slugLive(name) + '-' + dateStamp());
        liveMatSrv = createMaterialsServer({
            repoRoot: __dirname, dir, session: { name },
            /* lo scambio con MappAI studente (7/9): il vault esposto per manifest e le
               consegne che tornano nel vault del docente. `scambio:false` dal renderer =
               kill-switch `mappai_scambio_studente`. Solo I/O qui: la regola sta in files-core. */
            scambio: !(opts && opts.scambio === false),
            vaultDir: findVaultDirByName,
            onConsegna: info => { try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('live-consegna', info); } catch (e) { } }
        });
        let port = null, lastErr = null;
        for (let p = 8768; p <= 8778; p++) {
            try { port = await liveMatSrv.listen(p, '0.0.0.0'); break; } catch (e) { lastErr = e; }
        }
        if (!port) throw lastErr || new Error('nessuna porta libera 8768-8778');
        const st = liveMatSrv.state();
        liveMatInfo = { port, urls: lanUrls(port), token: st.session.token, dir, name, filesDir: liveMatSrv.filesDir };
        liveMatInfo = await maybeRelay('materials', liveMatInfo, opts, 'materials');
        console.log('[live] server materiali avviato su :' + port);
        return Object.assign({ success: true, files: st.files }, liveMatInfo);
    } catch (err) {
        console.error('Errore live-materials-start:', err);
        liveMatSrv = null;
        return { success: false, error: err.message };
    }
});

ipcMain.handle('live-materials-stop', async () => {
    try {
        closeRelay('materials');
        if (liveMatSrv) { await liveMatSrv.stop(); liveMatSrv = null; liveMatInfo = null; }
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('live-materials-info', async () => {
    if (!liveMatSrv || !liveMatInfo) return { success: false, error: 'nessun server materiali attivo' };
    return Object.assign({ success: true }, liveMatInfo, { files: liveMatSrv.state().files });
});

// Aggiunge file scelti dal docente nella cartella materiali (copia)
ipcMain.handle('live-materials-add', async () => {
    if (!liveMatInfo) return { success: false, error: 'nessun server materiali attivo' };
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Aggiungi materiali di studio', properties: ['openFile', 'multiSelections']
    });
    if (result.canceled || !result.filePaths.length) return { success: false, canceled: true };
    let added = 0;
    for (const src of result.filePaths) {
        try { fs.copyFileSync(src, path.join(liveMatInfo.filesDir, path.basename(src))); added++; }
        catch (e) { console.warn('[live] copia materiale fallita', src, e.message); }
    }
    return { success: true, added, files: liveMatSrv.state().files };
});

// Pubblica un HTML generato (dossier, sintesi...) come file materiale
ipcMain.handle('live-materials-add-html', async (event, { filename, html }) => {
    if (!liveMatInfo) return { success: false, error: 'nessun server materiali attivo' };
    const safe = path.basename(String(filename || 'materiale.html')).replace(/[^a-zA-Z0-9._-]+/g, '_');
    const target = path.join(liveMatInfo.filesDir, safe.endsWith('.html') ? safe : safe + '.html');
    fs.writeFileSync(target, String(html || ''));
    return { success: true, file: path.basename(target), files: liveMatSrv.state().files };
});

/* ⚠️ 13/8/26 — LIBRERIA «FILE CONDIVISI» PENSIONATA (decisione di Giacomo).
   Qui stavano `sharedMatDir/_smRead/_smWrite/_smPublic` e i cinque handler
   `sharedmat-list|add|remove|open-folder|publish`: una libreria persistente di
   file del docente (copia + storico delle classi) ricondivisibile via QR.
   La si poteva RIEMPIRE ma non svuotare: la vista che la elencava scriveva in un
   contenitore che la landing non ha più dopo il riordino, quindi i file
   restavano condivisi e invisibili. Per dare un file alla classe resta
   `live-materials-add` («Aggiungi file…»), che lo copia nel server della
   sessione — un gesto solo, senza una seconda casa da tenere in ordine.
   ⚠️ La CARTELLA resta e non si tocca: `sharedBaseDir()` è una delle sei di
   «MappAI - file» e ci sono ancora i file dei docenti che l'hanno usata. Da oggi
   nessuno ci scrive più; si aprono dal Finder. */

// ── Store classi su disco (roster credenziali) ──
ipcMain.handle('live-classes-load', async () => {
    try {
        const f = classiFile();
        if (!fs.existsSync(f)) return { success: true, data: { schema: 'mappai-classes@1', classes: [] } };
        const data = JSON.parse(fs.readFileSync(f, 'utf8'));
        return { success: true, data: data.riusoInCorso ? completaRiuso(f, mapsBaseDir(), data) : data };
    } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('live-classes-save', async (event, data) => {
    try {
        const f = classiFile();
        let prima = { classes: [] };
        if (fs.existsSync(f)) {
            prima = JSON.parse(fs.readFileSync(f, 'utf8'));
            if (prima.riusoInCorso) return { success:false, conflittoFineAnno:true, error:'Riapri la CABINA per completare il riuso.' };
            if ((prima.fineAnnoRevision || 0) !== (data?.fineAnnoRevision || 0)) {
                return { success: false, conflittoFineAnno: true, error: 'Il registro è cambiato. Riapri la CABINA.' };
            }
        }
        if (Array.isArray(data?.classes) && (prima.fineAnnoRevision || prima.classes.some(c => c.codiceAnno) ||
            data.classes.some(c => c.accessoAnno === 1))) aggiornaCredenzialiAnno(prima, data);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        scriviAtomico(f, JSON.stringify(data || { schema: 'mappai-classes@1', classes: [] }, null, 2));   // 0123 lotto 4
        return { success: true, fineAnnoRevision: data?.fineAnnoRevision || 0,
            cartelleAnnualita: Object.fromEntries((data?.classes || []).filter(c => c.classDir).map(c => [c.id, c.classDir])) };
    } catch (err) { return { success: false, error: err.message }; }
});

function aggiornaCredenzialiAnno(prima, dopo) {
    const lc = require('./public/js/mappai-live-core.js');
    const chiavi = c => (c.students || []).filter(s => s.emojiKey && s.num != null).map(s => lc.identityKey(s.emojiKey, s.num));
    const codici = new Set(prima.classes.map(c => c.codiceAnno).filter(Boolean));
    for (const c of dopo.classes) {
        const esistente = prima.classes.find(v => v.id === c.id);
        if (esistente?.classDir) c.classDir = esistente.classDir;
        if (!esistente && !c.classDir && (prima.archivedClasses || []).some(v =>
            FilesCore.mapClassFolder(v.sede, v.name).normalize('NFC').toLowerCase() === FilesCore.mapClassFolder(c.sede, c.name).normalize('NFC').toLowerCase())) {
            c.classDir = cartellaAnnualita(c);
        }
        const coppie = chiavi(c);
        if (new Set(coppie).size !== coppie.length) throw new Error('Coppia già assegnata in questa classe.');
        if (esistente?.codiceAnno) c.codiceAnno = esistente.codiceAnno;
        else if (!esistente && c.accessoAnno === 1) {
            if (codici.size >= 10000) throw new Error('Tutti i codici classe sono in uso.');
            let numero = crypto.randomInt(10000);
            while (codici.has(String(numero).padStart(4, '0'))) numero = (numero + 1) % 10000;
            c.codiceAnno = String(numero).padStart(4, '0');
            codici.add(c.codiceAnno);
        } else delete c.codiceAnno;
    }
    const iscrizioni = elenco => elenco.map(c => [c.id, chiavi(c).sort()]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    if (JSON.stringify(iscrizioni(prima.classes)) !== JSON.stringify(iscrizioni(dopo.classes))) {
        dopo.fineAnnoRevision = (prima.fineAnnoRevision || 0) + 1;
    }
}

// Fine anno. L'inventario per una scrittura deve propagare errori e collisioni.
// Gli elenchi di sola consultazione tollerano invece anche un disco incompleto.
function inventarioFineAnno(radici) {
    if (radici[0]?.annuale) return inventarioAnnuale(true);
    const vault = [];
    function visita(dir, parti, studenti) {
        for (const voce of fs.readdirSync(dir, { withFileTypes: true })) {
            if (voce.name.startsWith('.') || (!parti.length && !studenti && FilesCore.VAULT_CONTAINER_EXCLUDE.includes(voce.name))) continue;
            const dest = path.join(dir, voce.name);
            if (voce.isSymbolicLink()) throw new Error('Collegamento da verificare: ' + voce.name);
            if (!voce.isDirectory()) continue;
            const segmenti = parti.concat(voce.name);
            const index = path.join(dest, 'index.yaml');
            const stat = fs.lstatSync(index, { throwIfNoEntry: false });
            if (stat) {
                if (!stat.isFile()) throw new Error('Indice non leggibile: ' + voce.name);
                const doc = yaml.load(fs.readFileSync(index, 'utf8')) || {};
                vault.push({ projectId: doc.projectId || '', folderName: voce.name, fullPath: dest,
                    classDir: !studenti && parti.length ? FilesCore.classDirDaCartella(parti[0]) : null,
                    discDir: parti.length > 1 ? parti.at(-1) : '', studentDir: studenti ? parti[0] || voce.name : null });
            } else if (segmenti.length < (studenti ? 4 : 3)) visita(dest, segmenti, studenti);
        }
    }
    for (const { dir, studenti } of radici) {
        const st = fs.lstatSync(dir, { throwIfNoEntry: false });
        if (!st) continue;
        if (!st.isDirectory()) throw new Error('Radice non leggibile');
        visita(dir, [], studenti);
    }
    return vault;
}

function radiciFineAnno() {
    return [{ dir: mapsBaseDir(), annuale: true }];
}

function percorsoRiuso(base, rel) {
    if (fs.lstatSync(base,{throwIfNoEntry:false})?.isSymbolicLink()) throw new Error('Radice collegata.');
    if (typeof rel !== 'string' || /[\\:\x00-\x1f]/.test(rel) || rel.split('/').some(p => !p || p.startsWith('.'))) throw new Error('Percorso non valido: ' + rel);
    let file = base;
    for (const p of rel.split('/')) {
        file = path.join(file, p);
        if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('Collegamento da verificare: ' + rel);
    }
    return file;
}

function firmaRiuso(dati) {
    return crypto.createHash('sha256').update(dati).digest('hex');
}

// Proietta il contenuto didattico, senza passare dai generatori o dai loro preset.
async function contenutiRiuso(vault, nuovoId, classe) {
    const origine = vault.fullPath;
    const output = new Map(), letture = new Map(), visitati = new Set(), elenchi = new Map();
    const mancanti = rel => new Error('Contenuto da verificare: ' + rel);
    const utf8 = bytes => new (require('node:util').TextDecoder)('utf-8', { fatal: true }).decode(bytes);
    function leggi(rel) {
        const file = percorsoRiuso(origine, rel);
        if (!fs.lstatSync(file).isFile()) throw mancanti(rel);
        const bytes = fs.readFileSync(file);
        letture.set(rel, firmaRiuso(bytes));
        return bytes;
    }
    function campi(obj, nomi) {
        const out = {};
        for (const k of nomi.split(' ')) {
            if (obj[k] == null) continue;
            if (!['string','number','boolean'].includes(typeof obj[k])) throw mancanti(k);
            out[k] = obj[k];
        }
        return out;
    }
    const personale = /(?:\b(?:nome(?: e cognome| (?:dell['’])?allievo)?|cognome|studentName|allievo|alunno|studente|punteggio ottenuto|risposta (?:data|inserita))\s*[:=]\s*["']?[\p{L}\d]|[/]Users[/]|[\\]Users[\\]|file:\/\/|data-chat-item-id)/iu;
    const parole = s => ' ' + s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim() + ' ';
    const nominativi = elenco('Consegne').filter(e => e.isDirectory()).map(e => parole(e.name)).filter(n=>n.trim().length >= 2);
    function controlla(testo, rel) {
        const normalizzato = parole(testo);
        if (personale.test(testo) || testo.includes(vault.projectId) || nominativi.some(n => normalizzato.includes(n))) throw mancanti(rel);
    }
    function scrivi(rel, dati) {
        if (output.has(rel)) throw mancanti(rel);
        output.set(rel, Buffer.isBuffer(dati) ? dati : Buffer.from(dati));
    }
    const index = yaml.load(utf8(leggi('index.yaml')));
    if (index.projectId !== vault.projectId) throw mancanti('index.yaml');
    const meta = campi(index, 'extractionMode rootNodeLabel dossier materia');
    controlla(JSON.stringify(meta), 'index.yaml');
    if (vault.progetto) {
        meta.progetto = FilesCore.datiProgetto({ titolo: vault.progetto.titolo, materia: vault.progetto.materia, classe });
        controlla(meta.progetto.titolo, 'index.yaml');
    }
    scrivi('index.yaml', yaml.dump({ projectId: nuovoId, ...meta, classe: classe.name }));
    function elenco(dir) {
        const full = percorsoRiuso(origine, dir);
        const voci = fs.existsSync(full) ? fs.readdirSync(full, { withFileTypes: true }).filter(e => !e.name.startsWith('.')).sort((a,b) => a.name.localeCompare(b.name)) : [];
        elenchi.set(dir,JSON.stringify(voci.map(v => v.name)));
        return voci;
    }
    function dipendenza(da, valore) {
        if (!valore || valore.startsWith('#')) return;
        const ref = decodeURIComponent(valore.split('#')[0]);
        if (!ref || /^[a-z]+:|^[\\/]|[?\\]/i.test(ref)) throw mancanti(valore);
        // Le immagini dei nodi usano ../Allegati anche nel layout per ramo.
        const rel = da.startsWith('Nodi/') && ref.startsWith('../Allegati/') ? ref.slice(3) :
            path.posix.normalize(path.posix.join(path.posix.dirname(da), ref));
        if (!/^(Allegati|Fonti|Materiale Studio)\//.test(rel)) throw mancanti(valore);
        // Il registro dei set assegna un nuovo nome al JSON nella copia.
        // Un riferimento letterale al vecchio nome renderebbe il documento incompleto.
        if (rel.startsWith('Materiale Studio/') && /\.json$/i.test(rel)) throw mancanti(valore + ' (collegamento diretto al set)');
        return rel;
    }
    async function riferimentiTesto(rel, testo) {
        controlla(testo, rel);
        if (/<(?:img|script|iframe|object|embed|form|input|textarea|a\s|!--)/i.test(testo)) throw mancanti(rel);
        for (const m of testo.matchAll(/!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|!?\[[^\]]*\]\(([^)]+)\)/g)) {
            const dep = dipendenza(rel, (m[1] || m[2]).trim());
            if (dep) await aggiungi(dep);
        }
    }
    async function pdfVerificato(bytes, rel) {
        const pdf = require('./public/js/pdf.min.js');
        const originale = bytes.toString('latin1');
        if (!/^%PDF-/.test(originale) || !/%%EOF\s*$/.test(originale) ||
            /\/Prev\b|\/EmbeddedFile\b|\/OpenAction\s*<<|\/JavaScript\b|\/RichMedia\b/.test(originale)) throw mancanti(rel);
        pdf.GlobalWorkerOptions.workerSrc = require.resolve('./public/js/vendor/pdf.worker.min.js');
        const doc = await pdf.getDocument({ data: Uint8Array.from(bytes), isEvalSupported: false, stopAtErrors: true, useSystemFonts:true }).promise;
        try {
            const { info, metadata } = await doc.getMetadata();
            controlla(JSON.stringify(info) + (metadata?.getRaw() || ''),rel);
            if (info.IsAcroFormPresent || info.IsXFAPresent || info.EncryptFilterName || info.Author ||
                info.Custom || await doc.getAttachments() || await doc.getJSActions() ||
                /<dc:creator|xmpMM:History/i.test(metadata?.getRaw() || '')) throw mancanti(rel);
            for (let i = 1; i <= doc.numPages; i++) {
                const pagina = await doc.getPage(i);
                if ((await pagina.getAnnotations()).length) throw mancanti(rel);
                const grafica = await pagina.getOperatorList();
                if (grafica.fnArray.some(op => [pdf.OPS.paintImageXObject,pdf.OPS.paintInlineImageXObject,pdf.OPS.paintImageMaskXObject].includes(op))) throw mancanti(rel+' (immagine incorporata)');
                const testo = (await pagina.getTextContent()).items.map(v => v.str || '').join(' ');
                if (!testo.trim()) throw mancanti(rel);
                controlla(testo, rel);
            }
        } finally { await doc.destroy(); }
    }
    async function setDidattico(rel, set) {
        if (!Array.isArray(set.items) || !set.items.length || (set._mappa && set._mappa !== meta.rootNodeLabel)) throw mancanti(rel);
        const copia = campi(set, 'title mode type angle quantity clone _mappa scope nodeId nodeLabel');
        copia.id = nuovoId + '-' + firmaRiuso(String(set.id || rel)).slice(0,12);
        copia.items = set.items.map(item => {
            const out = campi(item, 'front back q a question answer correct correctIndex a1 a2 a3 a4 explanation nodeId');
            if (!out.front && !out.q && !out.question) throw mancanti(rel);
            if (item.options) {
                if (!Array.isArray(item.options) || !item.options.every(o => typeof o === 'string')) throw mancanti(rel);
                out.options = item.options;
            }
            return out;
        });
        await riferimentiTesto(rel, JSON.stringify(copia));
        return copia;
    }
    async function aggiungi(rel) {
        if (visitati.has(rel)) return;
        visitati.add(rel);
        controlla(rel, rel);
        const bytes = leggi(rel), ext = path.extname(rel).toLowerCase();
        if (ext === '.pdf') {
            await pdfVerificato(bytes, rel);
        } else if (ext === '.jpg' || ext === '.jpeg') {
            // Conserva i segmenti immagine, esclude EXIF, IPTC, commenti e miniature.
            if (bytes.readUInt16BE(0) !== 0xffd8) throw mancanti(rel);
            const parti = [bytes.subarray(0,2)];
            let i = 2, immagine = false;
            while (i < bytes.length) {
                const start = i;
                if (bytes[i++] !== 255) throw mancanti(rel);
                while (bytes[i] === 255) i++;
                const tag = bytes[i++];
                if (tag === 0xd9) {
                    if (!immagine || i !== bytes.length) throw mancanti(rel);
                    parti.push(bytes.subarray(start,i));
                    scrivi(rel,Buffer.concat(parti));
                    return;
                }
                const len = bytes.readUInt16BE(i);
                if (len < 2 || i + len > bytes.length) throw mancanti(rel);
                i += len;
                if (tag === 0xda) {
                    immagine = true;
                    while (i < bytes.length) {
                        if (bytes[i] !== 255) { i++; continue; }
                        if (bytes[i+1] !== 0 && !(bytes[i+1] >= 0xd0 && bytes[i+1] <= 0xd7)) break;
                        i += 2;
                    }
                }
                if (tag !== 0xfe && (tag < 0xe0 || tag > 0xef)) parti.push(bytes.subarray(start,i));
            }
            throw mancanti(rel);
        } else if (ext === '.png') {
            if (bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' || bytes.subarray(-8,-4).toString() !== 'IEND') throw mancanti(rel);
            let i = 8, immagine = false;
            while (i < bytes.length) {
                const chunk = bytes.toString('ascii', i+4, i+8);
                if (i === 8 && (chunk !== 'IHDR' || bytes.readUInt32BE(i) !== 13)) throw mancanti(rel);
                if (chunk === 'IDAT') immagine = true;
                if (!['IHDR','PLTE','tRNS','IDAT','IEND','sRGB','gAMA','pHYs','cHRM'].includes(chunk)) throw mancanti(rel);
                i += 12 + bytes.readUInt32BE(i);
            }
            if (i !== bytes.length || !immagine) throw mancanti(rel);
        } else if (ext === '.txt' || ext === '.md') {
            await riferimentiTesto(rel, utf8(bytes));
        } else if (ext === '.html' || ext === '.htm') {
            const html = utf8(bytes);
            const $ = require('cheerio').load(html.replace(/<!--[\s\S]*?-->/g,''));
            // Le stampe incorporano i caratteri dell'installazione del docente.
            // La famiglia CSS conserva i fallback, senza portare percorsi locali nel vault.
            $('style').each((_,el) => $(el).text($(el).text().replace(/@font-face\s*\{[^{}]*\}/gi,'')));
            for (const el of $('script[type="application/json"][id="qp-set"]').toArray()) {
                const copia = await setDidattico(rel, JSON.parse($(el).text()));
                $(el).text(JSON.stringify(copia).replace(/</g,'\\u003c'));
            }
            controlla($.html(),rel);
            controlla($('body').text(),rel);
            if ($('script:not([type="application/json"][id="qp-set"]),iframe,object,embed,form,input,textarea,select,base,svg,template,canvas,audio,video,link,meta[http-equiv],meta[name="author"]').length ||
                /(?:@import|srcset\s*=|data:|javascript:)/i.test($.html())) throw mancanti(rel);
            for (const match of $.html().matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) {
                const dep = dipendenza(rel,match[1].trim());
                if (dep) await aggiungi(dep);
            }
            for (const el of $('*').toArray()) {
                if (Object.keys(el.attribs).some(k => /^on|^data-(?:student|answer|chat|profile)|^(?:background|action|poster)$/i.test(k))) throw mancanti(rel);
                for (const k of ['src','href']) {
                    const dep = dipendenza(rel, el.attribs[k]);
                    if (dep) await aggiungi(dep);
                }
            }
            scrivi(rel,$.html());
            return;
        } else if (ext === '.json' && rel.startsWith('Materiale Studio/')) {
            const copia = await setDidattico(rel, JSON.parse(utf8(bytes)));
            scrivi('Materiale Studio/' + FilesCore.nomeFileSet(copia), JSON.stringify(copia));
            return;
        } else throw mancanti(rel);
        // I file invariati sono già stati letti e verificati. Rileggerli uno
        // alla volta alla pubblicazione evita di trattenere un anno di PDF in memoria.
        if (output.has(rel)) throw mancanti(rel);
        const atteso = letture.get(rel);
        output.set(rel,() => {
            const attuale = fs.readFileSync(percorsoRiuso(origine,rel));
            if (firmaRiuso(attuale) !== atteso) throw new Error('Origine modificata: ' + rel);
            return attuale;
        });
    }
    const nodeIds = new Set();
    async function cammina(dir) {
        for (const e of elenco(dir)) {
            const rel = dir + '/' + e.name;
            if (rel === 'Nodi/_ponti') continue;
            if (dir.startsWith('Materiale Studio') && /(?:^|[ /_.-])(?:consegne?|risultati|report|credenziali|compilat[aoie]|chat|registro|risposte[-_ ]allievi)(?:[ /_.-]|$)/i.test(rel)) throw mancanti(rel);
            if (e.isDirectory()) { await cammina(rel); continue; }
            if (!e.isFile()) throw mancanti(rel);
            if (!rel.startsWith('Nodi/')) { await aggiungi(rel); continue; }
            if (!rel.endsWith('.md')) throw mancanti(rel);
            const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(utf8(leggi(rel)));
            if (!m) throw mancanti(rel);
            const front = yaml.load(m[1]);
            const nodo = campi(front,'id label level group parent x y savedX savedY hasCustomImage hasCustomText');
            if (nodo.id == null || String(nodo.id) === '') throw mancanti(rel);
            nodo.id = String(nodo.id);
            if (nodeIds.has(nodo.id)) throw mancanti(rel);
            nodeIds.add(nodo.id);
            if (front.urls?.length) throw mancanti(rel + ' (collegamento esterno)');
            if (front.images) {
                if (!Array.isArray(front.images)) throw mancanti(rel);
                for (const ref of front.images) await aggiungi(dipendenza(rel, ref));
                nodo.images = front.images;
            }
            controlla(JSON.stringify(nodo), rel);
            await riferimentiTesto(rel, m[2]);
            scrivi(rel, '---\n' + yaml.dump(nodo) + '---\n' + m[2]);
        }
    }
    await cammina('Nodi');
    if (!nodeIds.size) throw mancanti('Nodi');
    if (fs.existsSync(path.join(origine, 'links.json'))) {
        const links = JSON.parse(utf8(leggi('links.json'))).map(l => {
            if (!nodeIds.has(String(l.source)) || !nodeIds.has(String(l.target))) throw mancanti('links.json');
            return { ...campi(l, 'id rel bidirectional isCross relNone'), source:String(l.source), target:String(l.target) };
        });
        controlla(JSON.stringify(links), 'links.json');
        scrivi('links.json', JSON.stringify(links));
    }
    if (elenco('Fonti').length) {
        const indice = JSON.parse(utf8(leggi('Fonti/fonti.json')));
        if (indice.schema !== 'mappai-fonti@1' || !Array.isArray(indice.fonti)) throw mancanti('Fonti');
        const fonti = [];
        for (const f of indice.fonti) {
            const voce = campi(f, 'id tipo nome vaultRel testoRel caratteri');
            controlla(JSON.stringify(voce), 'Fonti');
            if (!voce.vaultRel && !voce.testoRel) throw mancanti(voce.nome);
            for (const ref of [voce.vaultRel, voce.testoRel].filter(Boolean)) {
                if (!/^(Fonti|Allegati)\//.test(ref)) throw mancanti(ref);
                await aggiungi(ref);
            }
            fonti.push(voce);
        }
        scrivi('Fonti/fonti.json', JSON.stringify({ schema: indice.schema, mappa: meta.rootNodeLabel, fonti }));
    }
    await cammina('Materiale Studio');
    if (fs.existsSync(path.join(origine,'vista.json'))) {
        const vista = JSON.parse(utf8(leggi('vista.json')));
        if (vista.schema !== 'mappai-vista@1') throw mancanti('vista.json');
        const copia = { schema:vista.schema };
        const chiavi = new Set(('id title titolo label clone cards layout text testo sezioni righe sections rows keywords paroleChiave anno evento year event date data desc description nodeId nodeIds level parent kind type name content fronte retro front back question answer area detail image images').split(' '));
        async function documento(v) {
            if (v == null || typeof v === 'number' || typeof v === 'boolean') return;
            if (typeof v === 'string') { await riferimentiTesto('vista.json',v); return; }
            if (Array.isArray(v)) { for (const r of v) await documento(r); return; }
            for (const [k,r] of Object.entries(v)) {
                if (!chiavi.has(k)) throw mancanti('vista.json · '+k);
                if (k === 'image' || k === 'images') {
                    for (const ref of [].concat(r)) await aggiungi(dipendenza('vista.json',ref));
                } else await documento(r);
            }
        }
        for (const k of ['timelineEvents','timelineAI','nodeSheet','causalDoc','causalDocCloni','nodeSheetCloni','pinned']) {
            if (!vista[k]) continue;
            if (k.endsWith('Cloni')) {
                for (const [nome,doc] of Object.entries(vista[k])) { controlla(nome,'vista.json'); await documento(doc); }
            } else await documento(vista[k]);
            copia[k] = vista[k];
        }
        scrivi('vista.json',JSON.stringify(copia));
    }
    if (fs.existsSync(path.join(origine,'pipeline.json'))) {
        const manifest = JSON.parse(utf8(leggi('pipeline.json')));
        const drafts = manifest.review?.drafts || {};
        const bozze = [...Object.values(drafts.B || {}), ...Object.values(drafts.C || {}), drafts.D, drafts.E];
        if (bozze.some(d => d && !d.published)) throw mancanti('pipeline.json (materiali in attesa di pubblicazione)');
        if (!manifest.steps || Object.values(manifest.steps).some(step => !['done','skipped'].includes(step.status))) throw mancanti('pipeline.json (lavoro incompleto)');
        for (const step of Object.values(manifest.steps)) for (const rel of step.files || []) {
            if (!output.has(rel) && !visitati.has(rel)) throw mancanti(rel);
        }
    }
    return { output, impronta: firmaRiuso(JSON.stringify(Array.from(letture).sort())), verifica() {
        for (const [rel, hash] of letture) {
            if (firmaRiuso(fs.readFileSync(percorsoRiuso(origine,rel))) !== hash) throw new Error('Origine modificata: ' + rel);
        }
        for (const [dir, nomi] of elenchi) {
            if (JSON.stringify(elenco(dir).map(v => v.name)) !== nomi) throw new Error('Cartella modificata: ' + dir);
        }
    } };
}

function cartellaAnnualita(c) {
    const nome = FilesCore.mapClassFolder(c.sede, c.name);
    return FilesCore.safeName(nome + ' · ' + (c.year || '').replace('/', '-') + ' · ' + firmaRiuso(c.id).slice(0,8));
}

function verificaCopiaRiuso(dir, hashes) {
    const attesi = new Map(hashes);
    function visita(rel) {
        const base = rel ? percorsoRiuso(dir,rel) : dir;
        for (const voce of fs.readdirSync(base,{withFileTypes:true})) {
            const nome = rel ? rel+'/'+voce.name : voce.name;
            if (voce.isDirectory()) { visita(nome); continue; }
            if (!voce.isFile() || !attesi.has(nome) || firmaRiuso(fs.readFileSync(percorsoRiuso(dir,nome))) !== attesi.get(nome)) {
                throw new Error('Copia modificata durante la pubblicazione: '+nome);
            }
            attesi.delete(nome);
        }
    }
    visita('');
    if (attesi.size) throw new Error('File mancanti nella copia.');
}

function completaRiuso(file, maps, registro) {
    const tx = registro.riusoInCorso;
    if (!tx) return registro;
    if (path.basename(maps) === FilesCore.SUB.projects && tx.formato !== 3)
        throw new Error('Riuso precedente sospeso. Verifica il registro prima di continuare.');
    const stage = percorsoRiusoStage(maps, tx.firma);
    verificaStageRiuso(stage, file, tx.firma);
    const conflitto = tx.cartelle.find(v => fs.existsSync(percorsoRiuso(stage,v.id)) && fs.existsSync(percorsoRiuso(maps,v.rel)));
    if (conflitto) {
        for (const v of tx.cartelle) {
            const pronto = percorsoRiuso(stage,v.id);
            if (fs.existsSync(pronto)) continue;
            const finale = percorsoRiuso(maps,v.rel);
            verificaCopiaRiuso(finale,v.hashes);
            fs.renameSync(finale,pronto);
        }
        delete registro.riusoInCorso;
        scriviAtomico(file,JSON.stringify(registro,null,2));
        fs.rmSync(stage,{recursive:true,force:true});
        throw new Error('Destinazione occupata: ' + conflitto.rel + '. Verifica di nuovo.');
    }
    for (const voce of tx.cartelle) {
        const pronto = percorsoRiuso(stage, voce.id);
        const finale = percorsoRiuso(maps, voce.rel);
        if (fs.existsSync(pronto)) {
            if (fs.existsSync(finale)) throw new Error('Destinazione occupata: ' + voce.rel);
            fs.mkdirSync(path.dirname(finale), { recursive: true });
            fs.renameSync(pronto, finale);
        }
        verificaCopiaRiuso(finale,voce.hashes);
    }
    const prima = { ...registro, classes: registro.classes.slice() };
    registro.classes = registro.classes.filter(c => c.id !== tx.classe.id).concat(tx.classe);
    aggiornaCredenzialiAnno(prima, registro);
    registro.fineAnnoRevision = (prima.fineAnnoRevision || 0) + 1;
    registro.riusi = { ...(registro.riusi || {}), [tx.firma]: tx.cartelle.map(c => c.id) };
    delete registro.riusoInCorso;
    scriviAtomico(file, JSON.stringify(registro, null, 2));
    // Solo la nostra cartella vuota: dopo il commit un residuo è inerte.
    try {
        fs.rmdirSync(stage);
        const marker = verificaStageRiuso(stage,file,tx.firma);
        fs.rmSync(marker);
        fs.rmdirSync(path.dirname(stage));
    } catch { /* Cartella pubblicata e registro già salvato. */ }
    return registro;
}

function percorsoRiusoStage(maps, firma) {
    if (!/^[a-f0-9]{64}$/.test(firma)) throw new Error('Operazione non valida');
    const dir = path.join(maps,'.mappai-fine-anno');
    if (fs.lstatSync(dir,{ throwIfNoEntry:false })?.isSymbolicLink()) throw new Error('Area temporanea non valida');
    return percorsoRiuso(dir, firma + '/pronti');
}

function verificaStageRiuso(stage, file, firma) {
    const marker = percorsoRiuso(path.dirname(stage),'operazione.json');
    if (!fs.lstatSync(marker).isFile()) throw new Error('Segnaposto temporaneo non valido.');
    const info = JSON.parse(fs.readFileSync(marker,'utf8'));
    if (info.firma !== firma || info.registro !== file) throw new Error('Area temporanea estranea.');
    return marker;
}

function preparaStageRiuso(maps, file, firma) {
    const stage = percorsoRiusoStage(maps,firma), madre = path.dirname(stage);
    fs.mkdirSync(path.dirname(madre),{recursive:true});
    if (fs.existsSync(madre)) {
        verificaStageRiuso(stage,file,firma);
        fs.rmSync(stage,{recursive:true,force:true});
    } else {
        fs.mkdirSync(madre);
        scriviAtomico(path.join(madre,'operazione.json'),JSON.stringify({firma,registro:file}));
    }
    fs.mkdirSync(stage);
    return stage;
}

async function fineAnnoRiuso(input, file, radici, attive) {
    const maps = radici[0].dir, core = require('./public/js/mappai-fine-anno-core.js');
    const registro = completaRiuso(file, maps, JSON.parse(fs.readFileSync(file,'utf8')));
    if (input.azione === 'riusa' && registro.riusi?.[input.firma]) return { registro, ids: registro.riusi[input.firma] };
    const { anno, progetti } = fineAnnoArchivio({ azione:'consulta', classId:input.classId }, file, radici, []);
    if (!Array.isArray(input.progetti) || !input.progetti.length || input.progetti.some(id => !anno.projectIds.includes(id))) throw new Error('Scegli i progetti di questa annualità.');
    const selezione = [...new Set(input.progetti)].sort();
    const identita = firmaRiuso(JSON.stringify([anno.id, input.destId || '', input.nome || '', input.sede || '', input.year || '', input.continua === true]));
    let classe;
    if (input.destId) {
        classe = registro.classes.find(c => c.id === input.destId);
        if (!classe || (input.continua && classe.previousId !== anno.id)) throw new Error('Destinazione non disponibile.');
        classe = { ...classe };
    } else {
        const name = String(input.nome || '').trim(), sede = String(input.sede || '').trim();
        const year = core.annoScolastico(input.year);
        if (!name || name !== FilesCore.safeName(name) || sede !== FilesCore.safeName(sede) || name.length > 80 || sede.length > 80) throw new Error('Nome o sede non validi.');
        if (input.continua && Number(year.slice(0,4)) !== Number(anno.year.slice(0,4))+1) throw new Error('Scegli l’anno scolastico successivo.');
        if (registro.classes.some(c => c.name.toLowerCase() === name.toLowerCase() && (c.sede || '').toLowerCase() === sede.toLowerCase())) throw new Error('Classe già attiva: selezionala fra le destinazioni.');
        if (input.continua && registro.classes.some(c => c.previousId === anno.id)) throw new Error('Questa classe prosegue già in una annualità attiva.');
        classe = { id:'classe-' + identita.slice(0,24), name, sede, year, accessoAnno:1, students:[], disciplines:[], system:anno.system || '' };
        const grado = /^(\d+)\s*(.*)$/.exec(name);
        if (grado) Object.assign(classe,{ gradeNum:Number(grado[1]), grade:grado[1]+'ª', section:grado[2] });
        if (input.continua) Object.assign(classe, { previousId:anno.id, disciplines:anno.disciplines || [] });
        classe.classDir = cartellaAnnualita(classe);
    }
    function verificaSessioni() {
        const nomi = typeof attive === 'function' ? attive() : attive;
        if (nomi.some(n => !n || n === classe.name)) throw new Error('Chiudi la sessione della classe di destinazione.');
    }
    verificaSessioni();
    const inventario = inventarioFineAnno(radici);
    const normalizza = s => String(s || '').normalize('NFC').toLowerCase();
    const chiave = c => normalizza(FilesCore.mapClassFolder(c.sede,c.name,c.classDir));
    if (registro.classes.some(c => c.id !== classe.id && chiave(c) === chiave(classe))) throw new Error('Cartella condivisa da più classi attive.');
    if ((registro.archivedClasses || []).some(c => chiave(c) === chiave(classe))) {
        const archiviati = core.progettiArchiviati(registro);
        if (inventario.some(v => normalizza(v.classDir) === chiave(classe) && !archiviati.has(v.projectId))) throw new Error('Progetti attivi e archiviati nella stessa cartella: verifica la destinazione.');
        classe.classDir = cartellaAnnualita(classe);
    }
    const cartella = FilesCore.mapClassFolder(classe.sede, classe.name, classe.classDir);
    const occupati = new Set(inventario.map(v => v.projectId));
    const pronti = [], esclusi = [];
    for (const id of selezione) {
        const p = progetti.find(v => v.projectId === id);
        try {
            if (!p || p.incerto) throw new Error('Identità incerta');
            if (classe.riusiDa?.[id]) throw new Error('Già riusato in questa classe');
            const numero = parseInt(firmaRiuso(identita + id).slice(0,12),16);
            const nuovoId = 'proj_' + String(numero).padStart(15,'0');
            if (occupati.has(nuovoId)) throw new Error('Identità di destinazione già presente');
            occupati.add(nuovoId);
            let rel;
            if (radici[0].annuale) {
                const progetto = FilesCore.datiProgetto({ titolo:p.progetto.titolo, materia:p.progetto.materia, classe });
                const nome = destinazioneAnnuale(progetto, null, pronti.map(x => path.basename(x.rel)));
                rel = [progetto.anno, path.basename(nome)].join('/');
            } else {
                const parents = FilesCore.mapVaultParents(cartella,p.discDir);
                const base = FilesCore.vaultFolderName(p.folderName);
                rel = [...parents,base].join('/');
                let n = 1;
                while (fs.existsSync(percorsoRiuso(maps, rel)) || pronti.some(v => v.rel === rel)) rel = [...parents,base + ' · ' + (++n)].join('/');
            }
            const dati = await contenutiRiuso(p, nuovoId, classe);
            pronti.push({ id:nuovoId, origine:id, disc:p.discDir, rel, files:dati.output.size, impronta:dati.impronta,
                ...(input.azione === 'riusa' ? {output:dati.output, verifica:dati.verifica} : {}) });
        } catch (e) { esclusi.push({ id, nome:p?.folderName || id, motivo:e.message }); }
    }
    const elenco = pronti.map(({id,origine,rel,impronta,files}) => ({id,origine,rel,impronta,files}));
    const firma = firmaRiuso(JSON.stringify([registro,identita,elenco,esclusi]));
    if (input.azione === 'anteprima-riuso') return { firma, pronti:elenco, esclusi, destinazione:[classe.year,classe.name,classe.sede].filter(Boolean).join(' · ') };
    if (firma !== input.firma || !pronti.length) throw new Error('Il riepilogo è cambiato. Verifica di nuovo.');
    verificaSessioni();
    for (const p of pronti) p.verifica();
    if (pronti.some(p => fs.existsSync(percorsoRiuso(maps,p.rel)))) throw new Error('Destinazione cambiata. Verifica di nuovo.');
    if (JSON.stringify(JSON.parse(fs.readFileSync(file,'utf8'))) !== JSON.stringify(registro)) throw new Error('Registro modificato durante la verifica.');
    const stage = preparaStageRiuso(maps,file,firma);
    const cartelle = [];
    try {
        for (const p of pronti) {
            const hashes = [];
            for (const [rel,contenuto] of p.output) {
                const bytes = typeof contenuto === 'function' ? contenuto() : contenuto;
                const dest = percorsoRiuso(stage,p.id + '/' + rel);
                fs.mkdirSync(path.dirname(dest),{recursive:true});
                fs.writeFileSync(dest,bytes,{flag:'wx'});
                hashes.push([rel,firmaRiuso(bytes)]);
            }
            verificaCopiaRiuso(percorsoRiuso(stage,p.id),hashes);
            cartelle.push({id:p.id,rel:p.rel,hashes});
        }
        classe.riusiDa = { ...(classe.riusiDa || {}), ...Object.fromEntries(pronti.map(p=>[p.origine,p.id])) };
        classe.reusedProjectIds = [...(classe.reusedProjectIds || []), ...pronti.map(p=>p.id)];
        registro.riusoInCorso = { firma, classe, cartelle, ...(radici[0].annuale && { formato: 3 }) };
        scriviAtomico(file,JSON.stringify(registro,null,2));
    } catch (e) {
        fs.rmSync(stage,{recursive:true,force:true});
        throw e;
    }
    return { registro:completaRiuso(file,maps,registro), ids:pronti.map(p=>p.id) };
}

function fineAnnoArchivio(input, fileRegistro, radici, attive) {
    const core = require('./public/js/mappai-fine-anno-core.js');
    const registro = JSON.parse(fs.readFileSync(fileRegistro, 'utf8'));
    if (registro.riusoInCorso) completaRiuso(fileRegistro,radici[0].dir,registro);
    const archivi = registro.archivedClasses || [];
    if (!Array.isArray(registro.classes) || !Array.isArray(archivi)) throw new Error('Registro illeggibile');
    const esistente = archivi.find(c => c.id === input.classId);
    if (input.azione === 'archivia' && esistente && input.firma && esistente.firma === input.firma) return { registro };
    const inventario = inventarioFineAnno(radici);
    if (input.azione === 'consulta') {
        const anno = archivi.find(c => c.id === input.classId);
        if (!anno) throw new Error('Annualità assente');
        return { anno, progetti: anno.projectIds.map(id => {
            const copie = inventario.filter(v => v.projectId === id);
            return copie.length === 1 && !copie[0].studentDir ? copie[0] : { projectId: id, incerto: true };
        }) };
    }
    if (!['anteprima', 'archivia'].includes(input.azione)) throw new Error('Operazione sconosciuta');
    const esclusi = core.progettiArchiviati(registro);
    const visti = new Set();
    for (const v of inventario) {
        if (!esclusi.has(v.projectId)) continue;
        if (visti.has(v.projectId)) throw new Error('Identità duplicata');
        visti.add(v.projectId);
    }
    const piano = core.pianoArchivio(registro.classes, input.classId, input.year, inventario.filter(v => !esclusi.has(v.projectId)));
    if (attive.some(nome => !nome || nome === piano.name)) throw new Error('Chiudi prima la sessione di classe aperta.');
    const ids = new Set(piano.projectIds);
    const progetti = inventario.filter(v => ids.has(v.projectId)).sort((a,b) => a.projectId.localeCompare(b.projectId));
    const firma = crypto.createHash('sha256').update(JSON.stringify([registro, piano, progetti])).digest('hex');
    if (input.azione === 'anteprima') return { piano, progetti, firma };
    if (input.firma !== firma) throw new Error('Il piano è cambiato. Riapri il riepilogo.');
    const precedente = { ...registro };
    registro.classes = registro.classes.filter(c => c.id !== piano.id);
    aggiornaCredenzialiAnno(precedente, registro);
    const chiusa = precedente.classes.find(c => c.id === piano.id);
    registro.archivedClasses = archivi.concat({ ...piano, firma, classDir: FilesCore.mapClassFolder(chiusa.sede, chiusa.name, chiusa.classDir),
        system: chiusa.system || '', disciplines: (chiusa.disciplines || []).filter(v => typeof v === 'string') });
    registro.fineAnnoRevision = (precedente.fineAnnoRevision || 0) + 1;
    scriviAtomico(fileRegistro, JSON.stringify(registro, null, 2));
    return { registro };
}

ipcMain.handle('fine-anno-id-archiviati', () => {
    const file = classiFile();
    if (!fs.existsSync(file)) return [];
    const registro = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (registro.riusoInCorso) completaRiuso(file,mapsBaseDir(),registro);
    return Array.from(require('./public/js/mappai-fine-anno-core.js').progettiArchiviati(registro));
});

ipcMain.handle('fine-anno-archivio', async (_event, input) => {
    try {
        if (input.azione === 'apri-progetto') {
            const { progetti } = fineAnnoArchivio({ azione: 'consulta', classId: input.classId }, classiFile(), radiciFineAnno(), []);
            const progetto = progetti.find(p => p.projectId === input.projectId && !p.incerto);
            if (!progetto) throw new Error('Progetto non disponibile in questa annualità.');
            const errore = await shell.openPath(progetto.fullPath);
            return errore ? { ok: false, error: errore } : { ok: true };
        }
        const attive = () => [liveSrv, collabSrv, tutorSrv, liveMatSrv, gardenSrv].filter(Boolean)
            .map(server => server.state?.()?.session).filter(s => s?.phase !== 'closed').map(s => s?.className || '');
        if (['riusa','anteprima-riuso'].includes(input.azione)) {
            return { ok:true, ...await fineAnnoRiuso(input,classiFile(),radiciFineAnno(),attive) };
        }
        return { ok: true, ...fineAnnoArchivio(input, classiFile(), radiciFineAnno(), attive()) };
    } catch (e) { return { ok: false, error: e.message }; }
});

// class-doc-save (2/8): scrive un documento nella cartella di UNA classe o di
// UN allievo — oggi il foglio delle credenziali, generato da solo quando la
// classe si salva. Non riusava `save-pdf-to-vault` (tolto il 23/10): quello, senza vaultPath,
// scrive dentro Mappe e NON sanitizza il nome del file.
ipcMain.handle('class-doc-save', async (event, { scope, name, fileName, base64 } = {}) => {
    try {
        if (!name || !fileName || !base64) return { success: false, error: 'dati mancanti' };
        const base = scope === 'student' ? studentsBaseDir() : classesBaseDir();
        const cartella = FilesCore.safeName(String(name));
        let file = FilesCore.safeName(String(fileName));
        if (!/\.pdf$/i.test(file)) file += '.pdf';
        if (!cartella || !file) return { success: false, error: 'nome non valido' };
        /* 0104 (bivi 7-8): con la struttura nuova il foglio della classe e la tessera
           dell'allievo stanno tutti in Classi/Credenziali, piatti: il nome del file
           dice già di chi sono. */
        const dir = strutturaV2() ? credenzialiDir() : path.join(base, cartella);
        const dest = path.join(dir, file);
        // la guardia sta sul percorso RISOLTO: safeName toglie i separatori, ma
        // il controllo finale è quello che conta
        if (!path.resolve(dest).startsWith(path.resolve(strutturaV2() ? classesBaseDir() : base) + path.sep)) {
            return { success: false, error: 'fuori dalla cartella' };
        }
        fs.mkdirSync(dir, { recursive: true });
        const b = (/^data:/i.test(base64) && base64.indexOf(',') >= 0) ? base64.slice(base64.indexOf(',') + 1) : base64;
        fs.writeFileSync(dest, Buffer.from(b, 'base64'));
        return { success: true, path: dest, dir: dir };
    } catch (err) { return { success: false, error: err.message }; }
});

// student-folder-ensure: crea la cartella di un allievo (e «Allievi» con lei).
// Nasce col PROFILO, non con il primo file scritto: chi la apre dopo una
// generazione deve trovarla, non scoprire che esiste solo se ci si è scritto.
ipcMain.handle('student-folder-ensure', async (event, { name } = {}) => {
    try {
        const n = FilesCore.safeName(String(name || ''));
        if (!n) return { success: false, error: 'nome non valido' };
        const base = studentsBaseDir();
        const dir = path.join(base, n);
        if (!path.resolve(dir).startsWith(path.resolve(base) + path.sep)) {
            return { success: false, error: 'fuori da Allievi' };
        }
        /* 0104 (N5): i progetti dell'allievo stanno direttamente qui, niente più «Mappe» */
        fs.mkdirSync(dir, { recursive: true });
        return { success: true, dir: dir };
    } catch (err) { return { success: false, error: err.message }; }
});

// class-doc-open: apre nel Finder la cartella di una classe o di un allievo.
// `pipeline-open-folder` non va bene: valida sotto Mappe, e queste stanno altrove.
ipcMain.handle('class-doc-open', async (event, { dir } = {}) => {
    try {
        if (!dir) return { success: false, error: 'percorso mancante' };
        const risolto = path.resolve(dir);
        const ok = dentroDi(risolto, [classesBaseDir(), studentsBaseDir()]);   // 0123 lotto 4: la regola unica
        if (!ok) return { success: false, error: 'fuori da Classi/Allievi' };
        if (!fs.existsSync(risolto)) return { success: false, error: 'cartella-non-trovata' };
        await shell.openPath(risolto);
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// ══════════════════════════════════════════════════════════════════════════
// REGISTRO CONSUMI AI — JSONL append-only su disco (una riga per chiamata AI).
// I record contengono SOLO token/modello/provider/contesto: i costi si
// calcolano a display-time nella dashboard (MODEL_KB + tasso USD→CHF).
// ══════════════════════════════════════════════════════════════════════════
function usageBaseDir() {
    if (strutturaV2()) return sistemaDir(FilesCore.USAGE);   // 0104
    return filesOrganized()
        ? path.join(mappaiRootDir(), FilesCore.USAGE)
        : path.join(documentsDir(), 'MappAI - Consumi AI');
}
function usageLogFile() { return path.join(usageBaseDir(), 'consumi-ai.jsonl'); }
function usageAppend(rec) {
    try {
        fs.mkdirSync(usageBaseDir(), { recursive: true });
        fs.appendFileSync(usageLogFile(), JSON.stringify(rec) + '\n', 'utf8');
        return true;
    } catch (e) { console.error('[usage] append fallito:', e.message); return false; }
}
ipcMain.handle('usage-log-append', (event, rec) => ({ success: usageAppend(rec || {}) }));
ipcMain.handle('usage-log-read', () => {
    try {
        if (!fs.existsSync(usageLogFile())) return { success: true, records: [] };
        const records = [];
        fs.readFileSync(usageLogFile(), 'utf8').split('\n').forEach(ln => {
            const t = ln.trim();
            if (!t) return;
            try { records.push(JSON.parse(t)); } catch (e) { /* riga corrotta: skip */ }
        });
        return { success: true, records };
    } catch (err) { return { success: false, error: err.message, records: [] }; }
});
ipcMain.handle('usage-open-folder', () => {
    try { fs.mkdirSync(usageBaseDir(), { recursive: true }); shell.openPath(usageBaseDir()); return { success: true }; }
    catch (err) { return { success: false, error: err.message }; }
});

// ══════════════════════════════════════════════════════════════════════════
// CACHE DEI CLIP DELLA VOCE NATURALE (17/8/26)
// Il TTS fa una chiamata per blocco di testo. Fino a ieri i clip vivevano
// SOLO in memoria: Giacomo ha esaurito la quota giornaliera al blocco 23 di
// 78, ha chiuso l'app, e i 23 già pagati sono spariti. Il giorno dopo si
// ricominciava da capo — cioè si ripagava.
// Sta in `userData` e NON nel vault (decisione di Giacomo): è lavoro in corso,
// non un materiale. Nel vault sarebbero ~20 MB di roba tecnica in mezzo ai
// documenti di classe, sincronizzati da Obsidian e da iCloud a ogni ritocco.
// Qui il main fa solo I/O (invariante 19): la chiave la compone il renderer
// (modello|voce|testo), l'hash serve solo a farne un nome di file.
// ⚠️ Il PCM è grezzo e pesa: ~250 KB per blocco, ~20 MB per una sintesi
// intera. Per questo si svuota appena la copia parlante è scritta.
const TTS_CACHE_TTL_MS = 7 * 24 * 3600 * 1000;   /* la valvola, vedi sotto */
function ttsCacheDir() { return path.join(app.getPath('userData'), 'tts-cache'); }
function ttsCacheHash(chiave) {
    return require('crypto').createHash('sha1').update(String(chiave || ''), 'utf8').digest('hex');
}
/* ⚠️ La FREQUENZA di campionamento viaggia nel NOME del file. Il PCM grezzo non
   la porta dentro di sé: cachando i soli byte, un clip ripreso domani userebbe
   il default (24 kHz) e, se un modello ne restituisse un'altra, sarebbero
   sbagliati sia l'intestazione del WAV sia i tempi del karaoke — che si
   calcolano proprio dividendo i byte per la frequenza. Tutti i modelli visti il
   17/8 danno 24000, ma un default silenzioso è la premessa del difetto di
   domani. Forma: `<sha1>-<rate>.pcm`.
   Un solo `readdir` per chiamata: i lookup poi sono in memoria. */
function ttsCacheIndice() {
    const idx = Object.create(null);
    try {
        const dir = ttsCacheDir();
        if (!fs.existsSync(dir)) return idx;
        fs.readdirSync(dir).forEach(n => {
            const m = /^([0-9a-f]{40})-(\d+)\.pcm$/.exec(n);
            if (m) idx[m[1]] = { file: path.join(dir, n), rate: parseInt(m[2], 10) };
        });
    } catch (e) { /* cartella illeggibile: si riparte da zero, si ripaga */ }
    return idx;
}
/* La regola di Giacomo — «si cancella quando la copia parlante è scritta» —
   copre il caso buono. Ma un annullamento, un crash o la pipeline lasciano
   clip orfani, e senza una seconda regola la cartella cresce e basta. Questa
   passata è la valvola: al primo uso di ogni sessione butta ciò che ha più di
   una settimana. Non tocca i clip recenti, che sono esattamente quelli di una
   registrazione da riprendere domani. */
let _ttsSpazzato = false;
function ttsCacheSpazza() {
    if (_ttsSpazzato) return;
    _ttsSpazzato = true;
    try {
        const dir = ttsCacheDir();
        if (!fs.existsSync(dir)) return;
        const ora = Date.now();
        fs.readdirSync(dir).forEach(n => {
            if (!/\.pcm$/.test(n)) return;
            const f = path.join(dir, n);
            try { if (ora - fs.statSync(f).mtimeMs > TTS_CACHE_TTL_MS) fs.unlinkSync(f); } catch (e) { }
        });
    } catch (e) { /* la cache è un risparmio: se non si può spazzare, pazienza */ }
}
/* Quali di queste chiavi sono già su disco. Non legge i byte: serve al
   preavviso, che deve dire «55 blocchi da leggere — 23 già pronti» e non
   spaventare con un numero che non è più vero. */
ipcMain.handle('tts-cache-has', (event, o) => {
    try {
        ttsCacheSpazza();
        const idx = ttsCacheIndice();
        const chiavi = (o && o.chiavi) || [];
        return { success: true, presenti: chiavi.map(k => !!idx[ttsCacheHash(k)]) };
    } catch (err) { return { success: false, error: err.message, presenti: [] }; }
});
ipcMain.handle('tts-cache-get', (event, o) => {
    try {
        const v = ttsCacheIndice()[ttsCacheHash(o && o.chiave)];
        if (!v) return { success: true, trovato: false };
        return { success: true, trovato: true, rate: v.rate, base64: fs.readFileSync(v.file).toString('base64') };
    } catch (err) { return { success: false, error: err.message, trovato: false }; }
});
ipcMain.handle('tts-cache-put', (event, o) => {
    try {
        fs.mkdirSync(ttsCacheDir(), { recursive: true });
        const rate = parseInt(o && o.rate, 10) || 24000;
        const h = ttsCacheHash(o && o.chiave);
        /* Stessa chiave con una frequenza diversa: si toglie il vecchio, o
           resterebbero due file per lo stesso blocco e vincerebbe il primo che
           l'indice incontra. */
        const vecchio = ttsCacheIndice()[h];
        if (vecchio) { try { fs.unlinkSync(vecchio.file); } catch (e) { } }
        fs.writeFileSync(path.join(ttsCacheDir(), h + '-' + rate + '.pcm'),
            Buffer.from(String((o && o.base64) || ''), 'base64'));
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('tts-cache-clear', (event, o) => {
    try {
        const idx = ttsCacheIndice();
        const chiavi = (o && o.chiavi) || [];
        let tolti = 0;
        chiavi.forEach(k => {
            const v = idx[ttsCacheHash(k)];
            if (!v) return;
            try { fs.unlinkSync(v.file); tolti++; } catch (e) { }
        });
        return { success: true, tolti };
    } catch (err) { return { success: false, error: err.message, tolti: 0 }; }
});

// ══════════════════════════════════════════════════════════════════════════
// REGISTRO LOCALE DEGLI ERRORI (15/8/26)
// Non è telemetria: NIENTE parte da qui. Le righe si scrivono su disco e le
// legge la Cabina, che le allega alla segnalazione solo quando il docente
// preme «invia» nel suo programma di posta.
// Perché serve: fino a oggi un crash non lasciava traccia — l'app si chiudeva
// e la segnalazione diceva «si è chiuso», che non è diagnosticabile. Metà
// degli errori muore nel MAIN (finestre, IPC, scritture su disco): il
// renderer non può vederli, quindi si registrano anche da questa parte.
// ══════════════════════════════════════════════════════════════════════════
function errorsBaseDir() {
    if (strutturaV2()) return sistemaDir(FilesCore.DIAGNOSTICA);   // 0104
    return filesOrganized()
        ? path.join(mappaiRootDir(), FilesCore.DIAGNOSTICA)
        : path.join(documentsDir(), 'MappAI - Diagnostica');
}
function errorLogFile() { return path.join(errorsBaseDir(), 'errori.jsonl'); }
const ERR_MAX_BYTES = 1024 * 1024;   // 1 MB: oltre, il file precedente scala di un posto
function errorAppend(rec) {
    try {
        fs.mkdirSync(errorsBaseDir(), { recursive: true });
        const f = errorLogFile();
        /* Rotazione a UNA copia: un registro che cresce senza fine è un file
           che nessuno apre più (e che finisce nei backup). Con due file si
           tiene comunque la sessione precedente, che è quella in cui il guasto
           è cominciato. */
        try {
            if (fs.existsSync(f) && fs.statSync(f).size > ERR_MAX_BYTES) {
                fs.renameSync(f, path.join(errorsBaseDir(), 'errori-precedenti.jsonl'));
            }
        } catch (e) { /* rotazione fallita: si continua ad accodare */ }
        const riga = Object.assign({ ts: new Date().toISOString() }, rec || {});
        fs.appendFileSync(f, JSON.stringify(riga) + '\n', 'utf8');
        return true;
    } catch (e) { console.error('[errori] append fallito:', e.message); return false; }
}
ipcMain.handle('error-log-append', (event, rec) => ({ success: errorAppend(rec || {}) }));
ipcMain.handle('error-log-read', (event, limite) => {
    try {
        if (!fs.existsSync(errorLogFile())) return { success: true, records: [], file: errorLogFile() };
        const records = [];
        fs.readFileSync(errorLogFile(), 'utf8').split('\n').forEach(ln => {
            const t = ln.trim();
            if (!t) return;
            try { records.push(JSON.parse(t)); } catch (e) { /* riga corrotta: skip */ }
        });
        const n = parseInt(limite, 10);
        return { success: true, file: errorLogFile(), totale: records.length, records: (n > 0 ? records.slice(-n) : records) };
    } catch (err) { return { success: false, error: err.message, records: [] }; }
});
ipcMain.handle('error-log-clear', () => {
    try {
        [errorLogFile(), path.join(errorsBaseDir(), 'errori-precedenti.jsonl')].forEach(f => {
            if (fs.existsSync(f)) fs.unlinkSync(f);
        });
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});
ipcMain.handle('error-open-folder', () => {
    try { fs.mkdirSync(errorsBaseDir(), { recursive: true }); shell.openPath(errorsBaseDir()); return { success: true }; }
    catch (err) { return { success: false, error: err.message }; }
});

/* ── La chiusura che nessuno può registrare, registrata al giro dopo ─────────
   `render-process-gone` prende il crash della FINESTRA col main ancora vivo.
   Non prende — e nessun programma può prendere — l'Uscita forzata, un `kill -9`
   o il computer che si spegne: lì muore anche chi dovrebbe scrivere (macOS manda
   SIGKILL, che non si intercetta). Provato da Giacomo il 15/8: dopo un'uscita
   forzata il registro non diceva niente, e sembrava rotto.
   Si guarda quindi dall'altra parte: al boot si posa un segnaposto e alla
   chiusura pulita lo si toglie. Se al boot successivo il segnaposto è ancora lì,
   la sessione prima è finita di colpo — e ORA lo si può scrivere. */
const SESSIONE_FILE = () => path.join(errorsBaseDir(), 'sessione-aperta.json');
let _sessioneAperta = null;
function apriSessione() {
    try {
        const f = SESSIONE_FILE();
        if (_sessioneAperta && _sessioneAperta.file === f) return;
        if (fs.existsSync(f)) {
            let prima = {};
            try { prima = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch (e) { }
            // Il riordino può avere spostato il segnaposto della sessione tuttora attiva.
            if (!_sessioneAperta || prima.pid !== process.pid || prima.avvio !== _sessioneAperta.avvio) errorAppend({
                dove: 'chiusura-improvvisa',
                messaggio: 'La sessione aperta il ' + (prima.avvio || '?') + ' non si è chiusa: uscita forzata, blocco o spegnimento. Nessun errore può essere stato registrato in quel momento.',
                versione: app.getVersion ? app.getVersion() : ''
            });
        }
        const avvio = _sessioneAperta ? _sessioneAperta.avvio : new Date().toISOString();
        fs.mkdirSync(errorsBaseDir(), { recursive: true });
        fs.writeFileSync(f, JSON.stringify({ avvio, pid: process.pid }), 'utf8');
        // Prima assicura il nuovo: se la scrittura fallisce, il vecchio resta valido.
        if (_sessioneAperta && fs.existsSync(_sessioneAperta.file)) chiudiSessione();
        _sessioneAperta = { file: f, avvio };
    } catch (e) { console.warn('[errori] segnaposto di sessione:', e.message); }
}
function chiudiSessione() {
    try {
        let f = _sessioneAperta ? _sessioneAperta.file : SESSIONE_FILE();
        if (_sessioneAperta && !fs.existsSync(f)) {
            // «Torna» può aver spostato la Diagnostica: si toglie solo il nostro segnaposto.
            const corrente = SESSIONE_FILE();
            const rec = JSON.parse(fs.readFileSync(corrente, 'utf8'));
            if (rec.pid === process.pid && rec.avvio === _sessioneAperta.avvio) f = corrente;
        }
        if (fs.existsSync(f)) fs.unlinkSync(f);
        _sessioneAperta = null;
        // Solo la base storica rimasta davvero vuota; eventi e altri file la conservano.
        if (strutturaAccesa() && path.dirname(f) === path.join(documentsDir(), 'MappAI - Diagnostica')) {
            try { fs.rmdirSync(path.dirname(f)); } catch (e) { }
        }
    } catch (e) { }
}
/* `will-quit` arriva anche su ⌘Q e sulla chiusura dell'ultima finestra: è la
   fine PULITA. Se non arriva, il segnaposto resta ed è esattamente il segnale. */
app.on('will-quit', chiudiSessione);

/* ── ⌘Q salva prima di uscire (15/8) ─────────────────────────────────────────
   Con una mappa aperta, chiudere l'app perdeva ciò che era successo dopo
   l'ultimo autosave (tipicamente: i nodi spostati). Qui si trattiene l'uscita
   UNA volta, si chiede al renderer di salvare (snapshot + vault), e si riparte
   al suo cenno — o allo scadere del tetto: un'app che non si chiude più perché
   il salvataggio è appeso sarebbe un guasto peggiore di quello curato. */
let _uscitaSalvata = false;
app.on('before-quit', (e) => {
    if (_uscitaSalvata) return;
    const w = BrowserWindow.getAllWindows()[0];
    if (!w || w.isDestroyed() || w.webContents.isDestroyed()) { _uscitaSalvata = true; return; }
    e.preventDefault();
    let chiuso = false;
    const via = () => {
        if (chiuso) return;
        chiuso = true;
        _uscitaSalvata = true;
        ipcMain.removeListener('salvataggio-uscita-fatto', via);
        app.quit();
    };
    ipcMain.once('salvataggio-uscita-fatto', via);
    try { w.webContents.send('salva-prima-di-uscire'); } catch (err) { return via(); }
    setTimeout(via, 3000);
});

/* Gli errori del MAIN e i processi che se ne vanno. `render-process-gone` è il
   crash vero e proprio della finestra: è l'unico modo di lasciarne una traccia,
   perché in quel momento il renderer non c'è più per registrarla da sé. */
app.on('render-process-gone', (event, contents, details) => {
    errorAppend({ dove: 'renderer-gone', motivo: details && details.reason, exit: details && details.exitCode });
});
app.on('child-process-gone', (event, details) => {
    errorAppend({ dove: 'child-gone', tipo: details && details.type, motivo: details && details.reason, exit: details && details.exitCode });
});
process.on('uncaughtException', (err) => {
    errorAppend({ dove: 'main', messaggio: String(err && err.message || err), stack: String(err && err.stack || '').slice(0, 4000) });
    console.error('[main] uncaughtException:', err);
});
process.on('unhandledRejection', (motivo) => {
    errorAppend({ dove: 'main-promise', messaggio: String(motivo && motivo.message || motivo), stack: String(motivo && motivo.stack || '').slice(0, 4000) });
});

// ══════════════════════════════════════════════════════════════════════════
// TUTOR AI VIA QR — "Chatta e Scrivi" (007) · porte 8769-8779
// Sessioni: ~/Documents/MappAI - Tutor/<mappa>-<classe>-<data>/
// SICUREZZA: apiKey + systemInstruction arrivano dal renderer all'avvio e
// restano in memoria del main (passate al server come opts.secrets, MAI
// persistite né servite ai telefoni). Le chiamate AI partono da qui (callModel).
// ══════════════════════════════════════════════════════════════════════════
const { createTutorServer } = require('./tutor-server');
let tutorSrv = null, tutorInfo = null;
function tutorBaseDir() { return filesOrganized() ? activityBaseDir() : path.join(documentsDir(), 'MappAI - Tutor'); }

ipcMain.handle('tutor-start-session', async (event, opts) => {
    try {
        if (tutorSrv) { await tutorSrv.stop(); tutorSrv = null; tutorInfo = null; }
        const o = opts || {};
        if (!o.apiKey) return { success: false, error: 'api-key-mancante' };
        // Progressivo per somministrazione (…-00, …-01, …), crash-safe solo sull'ultima
        // ancora aperta (phase ≠ closed). Come Live: due sessioni Tutor stesso giorno/classe
        // = cartelle distinte, mai ripresa di quella conclusa.
        const legacySlug = [slugLive(o.name || 'mappa'), slugLive(o.className || 'classe'), dateStamp()].join('-');
        const annualita = accessoAnnualita(o, true);
        const scopeStr = o.scope || (o.topic && o.topic.label) || (typeof o.topic === 'string' ? o.topic : '') || '';
        const { dir, resuming } = progressiveSessionDir(
            { name: o.name, activity: 'tutor', className: o.className || '', scope: scopeStr, legacyBase: 'MappAI - Tutor', legacySlug },
            doc => doc && doc.session && doc.session.phase !== 'closed' && doc.session.annualitaId === annualita.annualitaId
        );
        fs.mkdirSync(dir, { recursive: true });
        tutorSrv = createTutorServer({
            annualita,
            repoRoot: __dirname, dir,
            session: {
                name: o.name, className: o.className, topic: o.topic,
                projectId: FilesCore.idProgettoValido(o.projectId) ? o.projectId : '',   // 0139: il progetto, per «Attività già svolte»
                scope: o.scope || (o.topic && o.topic.label) || '',   // 010: argomento coperto
                mode: o.mode, cap: o.cap, writingBrief: o.writingBrief,
                provider: o.provider, model: o.model, productId: o.productId,
                maxTokens: o.maxTokens
            },
            secrets: { apiKey: o.apiKey, systemInstruction: o.systemInstruction },
            roster: Array.isArray(o.roster) ? o.roster : [],
            // Wrapper: registra i token di ogni scambio nel registro consumi
            // (il tutor QR non passa da fetchModelAPI del renderer).
            callModel: async (args) => {
                const resp = await callModel(args);
                try {
                    const um = resp && resp.usageMetadata, iu = resp && resp.usage;
                    const inTok = (um && um.promptTokenCount) || (iu && iu.prompt_tokens) || 0;
                    const outTok = (um && um.candidatesTokenCount) || (iu && iu.completion_tokens) || 0;
                    if (inTok || outTok) usageAppend({
                        ts: new Date().toISOString(),
                        provider: o.provider === 'infomaniak' ? 'infomaniak' : 'google',
                        model: o.model || '?', inTok, outTok,
                        cat: 'tutor', sub: 'qr',
                        project: o.name || 'Senza titolo', projectId: null
                    });
                } catch (e) { /* il tracking non deve mai rompere la chat */ }
                return resp;
            }
        });
        let port = null, lastErr = null;
        for (let p = 8769; p <= 8779; p++) {
            try { port = await tutorSrv.listen(p, '0.0.0.0'); break; } catch (e) { lastErr = e; }
        }
        if (!port) throw lastErr || new Error('nessuna porta libera 8769-8779');
        const st = tutorSrv.state();
        tutorInfo = {
            codiceAnno: annualita.codiceAnno,
            port, urls: lanUrls(port), token: st.session.token,
            adminToken: st.session.adminToken, dir, name: o.name, resumed: resuming
        };
        tutorInfo = await maybeRelay('tutor', tutorInfo, o, 'tutor');
        console.log('[tutor] sessione Chatta-e-Scrivi avviata su :' + port, resuming ? '(RIPRESA)' : '');
        return Object.assign({ success: true }, tutorInfo);
    } catch (err) {
        console.error('Errore tutor-start-session:', err);
        tutorSrv = null;
        return { success: false, error: err.message };
    }
});

ipcMain.handle('tutor-stop-session', async () => {
    try {
        closeRelay('tutor');
        if (tutorSrv) { await tutorSrv.stop(); tutorSrv = null; tutorInfo = null; }
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('tutor-session-info', async () => {
    if (!tutorSrv || !tutorInfo) return { success: false, error: 'nessuna sessione attiva' };
    return Object.assign({ success: true }, tutorInfo, tutorSrv.state());
});

ipcMain.handle('tutor-open-folder', async () => {
    const dir = tutorInfo ? tutorInfo.dir : tutorBaseDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return { success: true, dir };
});

// MEMORY DUNGEON: scrive un piano validato in Memory Dungeon/piani/piano-N.json.
// Usato dall'import in-app (la validazione avviene nel renderer, contratto §4).
ipcMain.handle('save-dungeon-floor', async (event, { vaultPath, plan }) => {
    try {
        if (!vaultPath || !plan) return { success: false, error: 'vaultPath o plan mancante' };
        if (!cartellaAmmessa(vaultPath,true)) return { success: false, error: FUORI };   // 0123 lotto 4
        const m = typeof plan.id === 'string' ? plan.id.match(/^piano-(\d+)$/) : null;
        if (!m) return { success: false, error: 'campo "id" non valido (atteso "piano-N")' };
        const pianiDir = path.join(vaultPath, 'Memory Dungeon', 'piani');
        if (!fs.existsSync(pianiDir)) fs.mkdirSync(pianiDir, { recursive: true });
        const target = path.join(pianiDir, 'piano-' + m[1] + '.json');
        const existed = fs.existsSync(target);
        scriviAtomico(target, JSON.stringify(plan, null, 2));
        return { success: true, file: 'piano-' + m[1] + '.json', overwritten: existed };
    } catch (err) {
        console.error('Errore save-dungeon-floor:', err);
        return { success: false, error: err.message };
    }
});

// L'indice annuale è l'unico inventario dei progetti, anche dopo un cambio di radice.
ipcMain.handle('get-all-vaults', async () => {
    return inventarioAnnuale();
});

ipcMain.handle('get-valid-vault-folders', async () => {
    return { projects: inventarioAnnuale() };
});

// ADR 0040. Il renderer conosce le schede locali, ma non sceglie percorsi.
// Rileggi il registro e gli indici: un'altra finestra può averli già aggiornati.
ipcMain.handle('associa-progetti-allievi', (_evento, proposte) => {
    if (!Array.isArray(proposte)) throw new Error('Associazioni non valide');
    const richieste = new Map(), perNome = new Map(), perId = new Map();
    for (const p of proposte) {
        if (!FilesCore.idProgettoValido(p?.projectId) || !FilesCore.idProfiloValido(p.profiloId) ||
            typeof p.nome !== 'string' || !p.nome.trim() || richieste.has(p.projectId))
            throw new Error('Associazione non valida');
        const nome = p.nome.trim().toLowerCase();
        if ((perNome.has(nome) && perNome.get(nome) !== p.profiloId) ||
            (perId.has(p.profiloId) && perId.get(p.profiloId) !== p.nome))
            throw new Error('Associazione ambigua');
        richieste.set(p.projectId,p);
        perNome.set(nome,p.profiloId);
        perId.set(p.profiloId,p.nome);
    }
    const esclusi = new Set((registroProgetti().archivedClasses || []).flatMap(c => c.projectIds || []));
    let aggiornati = 0, errori = 0;
    for (const v of inventarioAnnuale()) {
        const proposta = richieste.get(v.projectId);
        if (!proposta || esclusi.has(v.projectId) || copieInCorso.has(v.fullPath) || v.progetto.tipo !== 'allievo' ||
            v.progetto.profiloId || v.progetto.destinatario !== proposta.nome) continue;
        try {
            const file = path.join(v.fullPath, 'index.yaml'), st = fs.lstatSync(file);
            if (!st.isFile() || st.nlink !== 1) continue;
            const doc = leggiIndiceProgetto(v.fullPath);
            const p = FilesCore.progettoDaIndice(doc, v.progetto.anno);
            if (doc.projectId !== v.projectId || p.tipo !== 'allievo' || p.profiloId ||
                p.profiloIncerto || p.destinatario !== proposta.nome) continue;
            // Mantieni tutti gli altri campi e l'ordine dei progetti recenti.
            doc.progetto = { ...doc.progetto, profiloId:proposta.profiloId };
            if (doc.userProfile?.nickname === proposta.nome) doc.userProfile.profiloId = proposta.profiloId;
            scriviAtomico(file, yaml.dump(doc, { lineWidth:-1 }));
            fs.utimesSync(file, st.atime, st.mtime);
            aggiornati++;
        } catch (e) { errori++; }
    }
    return { aggiornati, errori };
});

// Contano anche le cartelle non indicizzate e quelle archiviate. Verifica
// nuovamente la posizione al salvataggio, dopo la conferma del docente.
ipcMain.handle('destinazione-progetto', (_event, { progetto, origine }) => {
    verificaDestinatario(progetto);
    if (origine && !progettoGestito(origine)) throw new Error('Origine non disponibile.');
    const folderPath = destinazioneAnnuale(progetto,origine);
    return { progetto, folderPath, folderName:path.basename(folderPath) };
});
ipcMain.handle('pick-folder', async () => {
    const { dialog } = require('electron');
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory', 'createDirectory'],
        title: 'Seleziona la cartella del Vault (Second Brain)'
    });
    if (!result.canceled && result.filePaths.length > 0) {
        radiciScelte.add(result.filePaths[0]);   // 0123 lotto 4: scelta dal docente, vale per la sessione
        return { canceled: false, folderPath: result.filePaths[0] };
    }
    return { canceled: true };
});

/* ── IMPORTARE UN VAULT (0095, ADR 0021) ─────────────────────────────────────
   «Importa dal Vault» non apre più la cartella dov'è: la COPIA in Mappe/ e
   apre la copia. Qui solo I/O (inv. 19): dove va, il nome, l'id e i percorsi
   li decide `mappai-import-vault-core.js`. La sorgente si apre solo in lettura.
   `dove` = { maps, students }: le basi, passate dall'handler (e dal test). */
function importaDentroDi(base, p) {
    if (!base || !p) return false;
    const vero = (x) => { try { return fs.realpathSync.native(x); } catch (e) { return path.resolve(x); } };
    const rel = path.relative(vero(base), vero(p));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Che cosa dice la cartella scelta: c'è index.yaml? sta già in Mappe/ o in Allievi/ (D3)?
function importaVaultInfo(src, dove) {
    const s = String(src || '');
    let st = null; try { st = fs.statSync(s); } catch (e) { st = null; }
    if (!s || !st || !st.isDirectory()) return { ok: false, error: 'non-trovata' };
    const nome = path.basename(path.resolve(s));
    const dentro = importaDentroDi(dove.maps, s) || importaDentroDi(dove.students, s);
    const indexPath = path.join(s, 'index.yaml');
    if (!fs.existsSync(indexPath)) return { ok: true, haIndice: false, dentro, nome, indice: {} };
    const testo = fs.readFileSync(indexPath, 'utf-8');
    // `dossier`: un dossier da foto importato si apre in «Proietta» (D9, gate del 13/10)
    const CHIAVI = ['projectId', 'classe', 'materia', 'rootNodeLabel', 'extractionMode', 'dossier'];
    const indice = {};
    let parsed = null;
    try { parsed = yaml.load(testo); } catch (e) { parsed = null; }
    if (parsed && typeof parsed === 'object') {
        CHIAVI.forEach(k => { if (parsed[k] != null && typeof parsed[k] !== 'object') indice[k] = String(parsed[k]); });
    } else {
        // come il ripiego di load-vault: riga per riga, solo in colonna 0
        testo.split(/\r?\n/).forEach(line => {
            CHIAVI.forEach(k => {
                if (line.startsWith(k + ':')) indice[k] = line.slice(k.length + 1).trim().replace(/^["']|["']$/g, '');
            });
        });
    }
    return { ok: true, haIndice: true, dentro, nome, indice };
}

// La copia: { src, classDir, discDir, nome, projectId } → { ok, folderPath, percorsi } | { ok:false, error }
async function importaVaultCopia(o, dove) {
    o = o || {};
    const src = String(o.src || '');
    if (!src || !fs.existsSync(path.join(src, 'index.yaml'))) return { ok: false, error: 'non-vault' };
    if (importaDentroDi(dove.maps, src) || importaDentroDi(dove.students, src)) return { ok: false, error: 'dentro' };
    if (!FilesCore.idProgettoValido(o.projectId)) return { ok: false, error: 'id' };
    const nome = FilesCore.vaultFolderName(o.nome);
    const segs = FilesCore.mapVaultParents(o.classDir || null, o.discDir || '').concat([nome]);
    fs.mkdirSync(dove.maps, { recursive: true });
    const dest = path.join(dove.maps, ...segs);
    // una cartella scelta che contiene Mappe/ si copierebbe dentro se stessa
    let baseVera; try { baseVera = fs.realpathSync.native(dove.maps); } catch (e) { baseVera = path.resolve(dove.maps); }
    if (importaDentroDi(src, path.join(baseVera, ...segs))) return { ok: false, error: 'dentro-se-stessa' };
    return _copiaInCartella(src, dest, o.projectId);
}

/* La copia vera, una sola per l'import (0095) e per «Copia…» (0124, ADR 0025): la
   cartella di destinazione si prende, si copia voce per voce, l'id vecchio si
   sostituisce nei file di testo, index.yaml prende l'id nuovo, i percorsi di
   pipeline.json passano sulla copia; a metà strada si toglie la copia parziale. */
async function _copiaInCartella(src, dest, projectId) {
    const IV = require('./public/js/mappai-import-vault-core.js');
    /* la cartella si PRENDE con un mkdir non ricorsivo: se c'è già (anche nata
       fra il piano e questo istante) non si scrive niente, e una cartella che
       esisteva prima non viene mai tolta dal ripulisti */
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try { fs.mkdirSync(dest); }
    catch (e) { return { ok: false, error: e.code === 'EEXIST' ? 'esiste' : ('copia: ' + e.message) }; }
    try {
        // voce per voce: `cp` rifiuterebbe la cartella `dest` appena presa
        for (const voce of fs.readdirSync(src)) {
            await fs.promises.cp(path.join(src, voce), path.join(dest, voce), { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
        }
        if (typeof verificaAlbero === 'function') verificaAlbero(dest);
        const ip = path.join(dest, 'index.yaml');
        const pp = path.join(dest, 'pipeline.json');
        const leggiMan = () => {
            if (!fs.existsSync(pp)) return null;
            try { const m = JSON.parse(fs.readFileSync(pp, 'utf-8')); return (m && typeof m === 'object') ? m : null; } catch (e) { return null; }
        };
        /* D10: con un id nuovo, l'id vecchio del vault si sostituisce in tutti i file
           di testo della copia (pipeline.json, documenti del percorso, verifiche):
           lettura e revisione controllano che sia lo stesso dappertutto */
        let idCambiati = 0;
        const rigaId = fs.readFileSync(ip, 'utf-8').split(/\r?\n/).find(l => /^projectId\s*:/.test(l));
        const idIndice = rigaId ? rigaId.replace(/^projectId\s*:/, '').trim().replace(/^["']|["']$/g, '') : '';
        const vecchiId = IV.idVecchiDelVault(idIndice, leggiMan(), projectId);
        if (vecchiId.length) {
            const TESTO = /\.(json|html?|md|ya?ml|txt|csv)$/i;
            const giro = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
                const p = path.join(d, e.name);
                if (e.isDirectory()) return giro(p);
                if (!e.isFile() || !TESTO.test(e.name)) return;
                const r = IV.sostituisciId(fs.readFileSync(p, 'utf-8'), vecchiId, projectId);
                if (r.cambi) { fs.writeFileSync(p, r.testo, 'utf-8'); idCambiati++; }
            });
            giro(dest);
        }
        fs.writeFileSync(ip, IV.indiceConId(fs.readFileSync(ip, 'utf-8'), projectId), 'utf-8');
        /* D6: i percorsi di pipeline.json sulla copia; un manifesto illeggibile resta com'è.
           Quali sono i percorsi vecchi lo dice il core dell'import (la sorgente e il
           `vaultPath` in cima, mai gli altri); la riscrittura è quella della rinomina,
           `NomeCartellaCore.riparaPercorsi` dello 0094, una chiamata per percorso vecchio. */
        let percorsi = 0;
        const man = leggiMan();
        if (man) {
            let r = { manifest: man, cambiati: 0 };
            IV.vecchiDelManifesto(man, src).forEach(v => {
                const x = NomeCartellaCore.riparaPercorsi(r.manifest, dest, v);
                r = { manifest: x.manifest, cambiati: r.cambiati + x.cambiati };
            });
            if (r.cambiati) { fs.writeFileSync(pp, JSON.stringify(r.manifest, null, 2), 'utf-8'); percorsi = r.cambiati; }
        }
        return { ok: true, folderPath: dest, percorsi, idCambiati };
    } catch (e) {
        try { fs.rmSync(dest, { recursive: true, force: true }); } catch (_) { /* resta da togliere a mano */ }
        return { ok: false, error: 'copia: ' + e.message };
    }
}

/* «Copia…» (0124, ADR 0025): un progetto DENTRO «MappAI - file» va in un'altra classe
   o in un allievo, e la materia scelta: { src, base, parti, nome, projectId, dichiara }.
   La sorgente deve stare in Classi/ o in Allievi/ (fuori è il lavoro dell'import);
   i pezzi della destinazione li ricontrolla il core; il nome libero col suffisso
   « · 0N» è la regola della rinomina; index.yaml dice la classe e la materia nuove. */
async function copiaVaultInterna(o, dove) {
    o = o || {};
    const src = String(o.src || '');
    if (!src || !fs.existsSync(path.join(src, 'index.yaml'))) return { ok: false, error: 'non-vault' };
    if (!importaDentroDi(dove.maps, src) && !importaDentroDi(dove.students, src)) return { ok: false, error: 'fuori' };
    const segs = RiassegnaCopiaCore.partiSicure(o.parti);
    if (!segs) return { ok: false, error: 'destinazione' };
    if (!FilesCore.idProgettoValido(o.projectId)) return { ok: false, error: 'id' };
    const madre = path.join(o.base === 'students' ? dove.students : dove.maps, ...segs);
    if (importaDentroDi(src, madre)) return { ok: false, error: 'dentro-se-stessa' };
    let fratelli = [];
    try { fratelli = fs.readdirSync(madre).filter(n => { try { return fs.statSync(path.join(madre, n)).isDirectory(); } catch (e) { return false; } }); } catch (e) { fratelli = []; }
    const libero = NomeCartellaCore.nomeLibero(FilesCore.vaultFolderName(o.nome || path.basename(src)), fratelli, []);
    const r = await _copiaInCartella(src, path.join(madre, libero.nome), o.projectId);
    if (!r.ok) return r;
    if (o.dichiara && typeof o.dichiara === 'object') {
        const ip = path.join(r.folderPath, 'index.yaml');
        fs.writeFileSync(ip, RiassegnaCopiaCore.indiceConContesto(fs.readFileSync(ip, 'utf-8'), o.dichiara), 'utf-8');
    }
    return Object.assign(r, { folderName: libero.nome, suffisso: libero.suffisso });
}

function sorgenteImportazione(src) {
    if (!src || !radiciScelte.has(src)) throw new Error('Seleziona la cartella da importare.');
    const base = preparaProgetti();
    if (dentroDi(base,[src])) throw new Error('dentro-se-stessa');
    const indice = leggiIndiceProgetto(cartellaReale(src));
    const dentro = dentroDi(src,[base]) && !!indice.progetto;
    if (dentro) return { ok:true, projectsBaseDir:base, dentro:true };
    return { ok:true, projectsBaseDir:base, haIndice:true, nome:path.basename(src),
        indice:{ projectId:indice.projectId, classe:indice.classe, materia:indice.materia,
            rootNodeLabel:indice.rootNodeLabel, dossier:indice.dossier, progetto:indice.progetto },
        riservati:[...riservaIdentita()].map(projectId => ({projectId})), impronta:verificaAlbero(src,true) };
}

// Prima di pubblicare la copia, controllare i riferimenti locali che
// l'app stessa salva. Un link web o un'immagine incorporata non è un file.
function verificaAllegati(dir) {
    function presente(ref) {
        const rel = FilesCore.sanitizeVaultRelPath(ref);
        if (!rel || !/^(Allegati|Fonti)\//.test(rel) ||
            !fs.lstatSync(path.join(dir,rel),{throwIfNoEntry:false})?.isFile())
            throw new Error('Allegato mancante o non valido: ' + ref);
    }
    const indice = path.join(dir,'Fonti','fonti.json');
    if (fs.existsSync(indice)) {
        const {fonti} = JSON.parse(fs.readFileSync(indice,'utf8'));
        if (!Array.isArray(fonti)) throw new Error('Indice delle fonti non valido.');
        for (const f of fonti) for (const ref of [f.vaultRel,f.testoRel,f.pdfRel]) if (ref) presente(ref);
    }
    for (const file of _vaultWalkMd(path.join(dir,'Nodi'))) {
        const md = fs.readFileSync(file,'utf8');
        const fm = md.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
        if (!fm || !_fmDellApp(fm)) continue;
        const immagini = fm.match(/^images:\s*(\[.*\])\s*$/m);
        if (!immagini) continue;
        for (const ref of yaml.load(immagini[1])) {
            if (ref && !/^(https?:|data:image\/)/i.test(ref)) presente(ref.replace(/^\.\.\/Allegati\//,'Allegati/'));
        }
    }
}

function riparaDocumenti(dir, originale, finale) {
    const man = path.join(dir,'pipeline.json');
    const prima = fs.existsSync(man) ? JSON.parse(fs.readFileSync(man,'utf8')) : null;
    const percorsi = require('./public/js/mappai-import-vault-core.js').vecchiDelManifesto(prima, originale);
    function visita(d) {
        for (const voce of fs.readdirSync(d,{withFileTypes:true})) {
            const f = path.join(d,voce.name);
            if (voce.isDirectory()) { visita(f); continue; }
            if (!voce.isFile() || !/\.json$/i.test(voce.name)) continue;
            const testo = fs.readFileSync(f,'utf8');
            let doc;
            try { doc = JSON.parse(testo); }
            catch (e) {
                if (f === man || percorsi.some(v => testo.includes(v))) throw e;
                continue;
            }
            let cambi = 0;
            for (const vecchio of percorsi) {
                const r = NomeCartellaCore.riparaPercorsi(doc,finale,vecchio);
                doc = r.manifest;
                cambi += r.cambiati;
            }
            if (cambi) scriviAtomico(f,JSON.stringify(doc,null,2));
        }
    }
    visita(dir);
}

async function copiaAnnuale(o, esterna) {
    const { src, progetto, projectId } = o;
    if (copieInCorso.has(src)) throw new Error('Copia già in corso');
    const base = preparaProgetti();
    const originale = esterna ? sorgenteImportazione(src) : progettoGestito(src,o.sourceId);
    if (!originale || originale.dentro || (esterna ? originale.impronta !== o.impronta : !o.sourceId || archiviato(o.sourceId)))
        throw new Error('Sorgente cambiata o già gestita');
    verificaDestinatario(progetto);
    verificaNuovoId(projectId);
    const dest = destinazioneAnnuale(progetto);
    if (path.basename(dest) !== o.nome || dentroDi(dest,[src])) throw new Error('Destinazione cambiata.');
    const impronta = esterna ? o.impronta : verificaAlbero(src,true);
    const tmp = fs.mkdtempSync(path.join(base,'.importa-'));
    copieInCorso.add(src);
    try {
        const pronto = path.join(tmp,'vault');
        const copia = await _copiaInCartella(src,pronto,projectId);
        if (!copia.ok) throw new Error(copia.error);
        verificaAlbero(pronto);
        verificaAllegati(pronto);
        riparaDocumenti(pronto,src,dest);
        scriviDestinazione(pronto,progetto,projectId,o.dichiara?.userProfile);
        if (base !== preparaProgetti() || (!esterna && archiviato(o.sourceId)) || verificaAlbero(src,true) !== impronta ||
            destinazioneAnnuale(progetto) !== dest) throw new Error('Copia cambiata durante la verifica.');
        verificaNuovoId(projectId);
        verificaDestinatario(progetto);
        pubblicaProgetto(pronto,dest);
        if (esterna) radiciScelte.delete(src);
        return { ...copia, folderName:path.basename(dest), folderPath:dest, projectId };
    } finally {
        copieInCorso.delete(src);
        fs.rmSync(tmp,{recursive:true,force:true});
    }
}

// Una rinomina atomica sullo stesso volume. Il promemoria relativo consente
// di completare la riscrittura dei riferimenti anche dopo un'interruzione.
function completaSpostamento(base) {
    const file = path.join(base,'.spostamento.json');
    const stat = fs.lstatSync(file,{throwIfNoEntry:false});
    if (!stat) return;
    if (!stat.isFile()) throw new Error('Spostamento da verificare.');
    const { da, a, id, progetto } = JSON.parse(fs.readFileSync(file,'utf8'));
    if (!FilesCore.idProgettoValido(id) || [da,a].some(r => r.split('/').length !== 2 ||
        FilesCore.annoProgetto(r.split('/')[0]) !== r.split('/')[0])) throw new Error('Spostamento non valido.');
    const src = percorsoRiuso(base,da), dest = percorsoRiuso(base,a);
    FilesCore.verificaProgetto(progetto,a.split('/')[0]);
    if (fs.existsSync(src) && !fs.existsSync(dest)) {
        if (leggiIndiceProgetto(src).projectId !== id) throw new Error('Sorgente cambiata.');
        fs.rmSync(file); // solo il promemoria dell’app, interruzione prima del rename
        return;
    }
    if (src !== dest && fs.existsSync(src) && !stessaCartella(src,dest)) throw new Error('Destinazione occupata.');
    verificaAlbero(dest);
    const indice = leggiIndiceProgetto(dest);
    if (indice.projectId !== id) throw new Error('Identità cambiata.');
    riparaDocumenti(dest,src,dest);
    scriviDestinazione(dest,progetto,id,indice.userProfile);
    fs.rmSync(file);
}

function spostaAnnuale(src, id, opts) {
    const base = preparaProgetti();
    completaSpostamento(base);
    const v = progettoGestito(src,id);
    if (!id || !v || archiviato(id) || copieInCorso.has(src)) throw new Error('Progetto non disponibile.');
    const p = opts.progetto || { ...v.progetto, titolo:String(opts.titolo || '').trim() };
    verificaDestinatario(p);
    verificaAlbero(src);
    const dest = destinazioneAnnuale(p,src);
    if (opts.nome && opts.nome !== path.basename(dest)) throw new Error('Destinazione cambiata.');
    const rel = d => path.relative(base,d).split(path.sep).join('/');
    cartellaReale(path.dirname(dest),true);
    if (fs.existsSync(dest) && !stessaCartella(src,dest)) throw new Error('Destinazione occupata.');
    scriviAtomico(path.join(base,'.spostamento.json'), JSON.stringify({ da:rel(src), a:rel(dest), id, progetto:p }));
    if (src !== dest) fs.renameSync(src,dest);
    completaSpostamento(base);
    _cartelleRinominate.set(path.resolve(src),{ nuovo:dest, ids:[id] });
    return { success:true, fullPath:dest, folderName:path.basename(dest), projectId:id, progetto:p,
        classDir:p.classDir || null, discDir:FilesCore.disciplineFolder(p.materia) || null,
        moved:dest !== src, suffisso:path.basename(dest) !== FilesCore.nomeProgetto(p) };
}

ipcMain.handle('import-vault-info', async (event, data) => {
    try { return sorgenteImportazione(data?.src); }
    catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('import-vault-copy', async (event, data) => {
    try { return await copiaAnnuale(data,true); }
    catch (e) { return { ok: false, error: e.message }; }
});

// 0124 (ADR 0025): «Copia…» dal menu della briciola
ipcMain.handle('vault-copy', async (event, data) => {
    try { return await copiaAnnuale(data,false); }
    catch (e) { return { ok: false, error: e.message }; }
});

// IPC Handler to open the specific folder in macOS Finder
ipcMain.handle('open-save-folder', async () => {
    const saveDir = preparaProgetti();
    shell.openPath(saveDir);
});

// ── Apri la cartella vault di una mappa nel Finder (sezione Progetti, Insegna 19/7) ──
// Finder e condivisione usano l'ID. Il solo nome vale se univoco fra tutti gli anni.
function cercaAnnuale(nome, id) {
    const lista = inventarioAnnuale().filter(v => id ? v.projectId === id : v.folderName === nome);
    return lista.length === 1 ? lista[0] : null;
}
function findVaultDirByName(safe) {
    const v = cercaAnnuale(safe, FilesCore.idProgettoValido(safe) ? safe : null);
    return v && !v.studentDir ? v.fullPath : null;
}

ipcMain.handle('open-vault-folder', async (event, { vaultName, projectId } = {}) => {
    try {
        const safe = path.basename(String(vaultName || ''));
        if (!safe || safe === '.' || safe === '..') return { success: false, error: 'nome-non-valido' };
        const dir = cercaAnnuale(safe, projectId)?.fullPath;
        if (!dir) return { success: false, error: 'cartella-non-trovata' };
        await shell.openPath(dir);
        return { success: true, dir };
    } catch (err) { return { success: false, error: err.message }; }
});

// ── Zip della cartella vault → cartella materiali attiva (condivisione QR, 19/7) ──
// Richiede il server Materiali attivo (liveMatInfo). jszip è dipendenza transitiva
// di docx/mammoth (produzione) → presente anche nell'app pacchettizzata.
ipcMain.handle('zip-vault-to-materials', async (event, { vaultName, projectId } = {}) => {
    try {
        if (!liveMatInfo) return { success: false, error: 'nessun server materiali attivo' };
        const safe = path.basename(String(vaultName || ''));
        if (!safe || safe === '.' || safe === '..') return { success: false, error: 'nome-non-valido' };
        const hit = cercaAnnuale(safe, projectId);
        const srcDir = hit && !hit.studentDir && !archiviato(hit.projectId) && hit.fullPath;
        if (!srcDir) return { success: false, error: 'cartella-non-trovata' };
        verificaAlbero(srcDir);
        const JSZip = require('jszip');
        const zip = new JSZip();
        const root = zip.folder(hit.folderName);
        /* ⚠️ SOLO l'elenco chiuso dello studente (17/9): lo zip portava TUTTO il vault —
           Studio Attivo (padronanza), Consegne/<classe-numero> degli allievi, chat,
           pipeline — a chiunque inquadrasse il QR. Ora passa la stessa regola del
           manifest (`relVaultStudente`): mappa, nodi, materiali per l'allievo, Allegati. */
        const addDir = (absDir, rel) => {
            for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
                const abs = path.join(absDir, ent.name), r = rel ? rel + '/' + ent.name : ent.name;
                if (ent.isDirectory()) { if (ent.name.charAt(0) !== '.') addDir(abs, r); }
                else if (ent.isFile()) {
                    const ok = FilesCore.relVaultStudente(r); if (!ok) continue;
                    try { root.file(ok, fs.readFileSync(abs)); } catch (e) { /* skip unreadable */ }
                }
            }
        };
        addDir(srcDir, '');
        const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        const fileName = hit.projectId + '.zip';
        fs.writeFileSync(path.join(liveMatInfo.filesDir, fileName), buf);
        /* e lo stesso vault ESPOSTO per manifest, per l'app studente (7/9): lo zip resta
           per il telefono, il QR è lo stesso file (origine + token) */
        let vault = null;
        if (liveMatSrv && liveMatSrv.esponiVault) {
            let root = safe;
            try { root = (yaml.load(fs.readFileSync(path.join(srcDir, 'index.yaml'), 'utf-8')) || {}).rootNodeLabel || safe; } catch (e) { }
            try { vault = liveMatSrv.esponiVault({ nome: hit.projectId, dir: srcDir, classe: hit.classDir || null, materia: hit.discDir || null, rootNodeLabel: root }); } catch (e) { console.warn('esponiVault:', e.message); }
        }
        return { success: true, vaultKey:hit.projectId, file: fileName, files: liveMatSrv ? liveMatSrv.state().files : [], vault: vault ? { n: vault.files.length, totale: vault.totale } : null };
    } catch (err) { console.error('zip-vault-to-materials:', err); return { success: false, error: err.message }; }
});

// ── Le consegne degli allievi (scambio con MappAI studente, 7/9) ──────────────
// <vault>/Consegne/<classe-numero>/<file>: due livelli, solo I/O — INSEGNA le elenca sulla mappa.
ipcMain.handle('vault-consegne-list', async (event, { vaultPath } = {}) => {
    try {
        if (!vaultPath || !fs.existsSync(vaultPath)) return { ok: false, error: 'vault inesistente', files: [] };
        if (!cartellaAmmessa(vaultPath)) return { ok: false, error: FUORI, files: [] };   // 0123 lotto 4
        const base = path.join(vaultPath, FilesCore.CONSEGNE);
        if (!fs.existsSync(base)) return { ok: true, files: [] };
        const files = [];
        fs.readdirSync(base, { withFileTypes: true }).forEach(st => {
            if (!st.isDirectory() || st.name.charAt(0) === '.') return;
            const d = path.join(base, st.name);
            fs.readdirSync(d, { withFileTypes: true }).forEach(f => {
                if (!f.isFile() || f.name.charAt(0) === '.') return;
                let stat; try { stat = fs.statSync(path.join(d, f.name)); } catch (e) { return; }
                files.push({ studente: st.name, name: f.name, relPath: FilesCore.CONSEGNE + '/' + st.name + '/' + f.name, size: stat.size, mtime: stat.mtimeMs });
            });
        });
        files.sort((a, b) => b.mtime - a.mtime);
        return { ok: true, files };
    } catch (err) { return { ok: false, error: err.message, files: [] }; }
});

// ── Apri la cartella di una sessione di studio nel Finder (registro attività, 19/7) ──
ipcMain.handle('study-session-open-folder', async (event, { dir } = {}) => {
    try {
        const abs = path.resolve(String(dir || ''));
        const roots = studyRootsForListing().map(r => path.resolve(r.dir));
        const ok = dentroDi(abs, roots) && fs.existsSync(abs);   // 0123 lotto 4: la regola unica
        if (!ok) return { success: false, error: 'percorso-non-consentito' };
        await shell.openPath(abs);
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// ══════════════════════════════════════════════════════════════════════════
// ORGANIZZAZIONE FILE (010) — IPC: stato, scelta posizione, setup+migrazione,
// registro attività di studio (enumerazione sessioni + apertura report).
// ══════════════════════════════════════════════════════════════════════════

// Stato corrente per la UI impostazioni.
ipcMain.handle('files-root-get', async () => {
    const s = readSettings();
    return {
        organized: filesOrganized(),
        filesRoot: s.filesRoot || null,
        rootDir: filesOrganized() ? mappaiRootDir() : null,
        documentsDir: documentsDir(),
        mapsBaseDir: mapsBaseDir(), projectsBaseDir: mapsBaseDir(),
        studentsBaseDir: studentsBaseDir(),   // 2/8: le mappe di un profilo allievo stanno qui
        struttura: 3
    };
});

// Selezione cartella dove creare "MappAI - file" (nessuna scrittura).
ipcMain.handle('files-root-choose', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory', 'createDirectory'],
        title: 'Scegli dove creare la cartella "MappAI - file"'
    });
    if (result.canceled || !result.filePaths.length) return { canceled: true };
    // 0123 lotto 4: radice per la sessione la sola «MappAI - file» che nascerà lì, non tutta la posizione
    radiciScelte.add(path.join(result.filePaths[0], FilesCore.ROOT_FOLDER));
    return { canceled: false, filesRoot: result.filePaths[0] };
});

ipcMain.handle('files-migrate-preview', async () => {
    return { success: true, total: 0, byType: [] };
});

// Sposta una cartella (rename atomico; fallback copia+cancella se cross-device).
function moveDirSafe(from, to) {
    if (fs.existsSync(to)) return 'skipped'; // mai sovrascrivere
    fs.mkdirSync(path.dirname(to), { recursive: true });
    try {
        fs.renameSync(from, to);
    } catch (e) {
        if (e.code !== 'EXDEV') throw e;
        // 0123 lotto 4: copia fermata a metà → via la copia parziale, l'origine resta, l'errore sale
        try { copyRecursiveSync(from, to); }
        catch (e2) { try { fs.rmSync(to, { recursive: true, force: true }); } catch (e3) { /* resta da togliere a mano */ } throw e2; }
        fs.rmSync(from, { recursive: true, force: true });
    }
    return 'moved';
}

// La scelta della radice non sposta nessun progetto (ADR 0039).
ipcMain.handle('files-setup', async (event, opts) => {
    try {
        const o = opts || {};
        const filesRoot = String(o.filesRoot || '').trim();
        if (!filesRoot || !fs.existsSync(filesRoot)) return { success: false, error: 'posizione-non-valida' };
        const root = path.join(filesRoot, FilesCore.ROOT_FOLDER);
        /* 0123 lotto 4: la posizione è quella scelta col dialogo (`files-root-choose`
           registra la sua «MappAI - file»), Documenti o quella già salvata */
        if (!dentroRadici(root)) return { success: false, error: 'posizione-non-valida' };
        return configuraProgetti(filesRoot);
    } catch (err) {
        console.error('[files] files-setup', err);
        return { success: false, error: err.message };
    }
});

// ══════════════════════════════════════════════════════════════════════════
/* pipeline.json del progetto spostato: i suoi `vaultPath` dicono la cartella nuova (lo scrittore dello 0094).
   I percorsi vecchi sono due, come nell'importazione dello 0095 (D6): dove stava la
   cartella, e il `vaultPath` in cima al manifesto se è diverso (una cartella copiata
   o spostata a mano prima della beta.8 lo porta ancora); mai gli altri. */
function _riparaPipelineSpostata(nuovo, vecchio) {
    const f = path.join(nuovo, 'pipeline.json');
    if (!fs.existsSync(f)) return 0;
    const m = JSON.parse(fs.readFileSync(f, 'utf8'));
    const vecchi = [vecchio];
    if (m && typeof m.vaultPath === 'string' && m.vaultPath && !NomeCartellaCore.stessoPercorso(m.vaultPath, vecchio)
        && !NomeCartellaCore.stessoPercorso(m.vaultPath, nuovo)) vecchi.push(m.vaultPath);
    let r = { manifest: m, cambiati: 0 };
    vecchi.forEach(v => { const x = NomeCartellaCore.riparaPercorsi(r.manifest, nuovo, v); r = { manifest: x.manifest, cambiati: r.cambiati + x.cambiati }; });
    if (!r.cambiati) return 0;
    // 0123 lotto 4: senza pipeline.prev.json — cambiano i percorsi, non le decisioni del docente
    ReviewStore.saveManifest(nuovo, r.manifest, (m && m._storageVersion) || 0, { copia: false });
    return r.cambiati;
}
// I comandi delle precedenti versioni non possono ripristinare il vecchio albero.
ipcMain.handle('struttura-stato', async () => ({
    ok:true, struttura:3, acceso:true, rootDir:mappaiRootDir(), registro:null
}));
for (const canale of ['struttura-torna-indietro','struttura-riprova']) {
    ipcMain.handle(canale, async () => ({ ok:false, error:'Importa un vault da CREA.' }));
}
// Apre la cartella madre "MappAI - file" nel file manager.
ipcMain.handle('files-open-root', async () => {
    const dir = mappaiRootDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return { success: true, dir };
});

// ── Registro attività di studio: enumera le sessioni su disco + i report ────
// Cerca in "Attività di studio" (organizzato) o nelle 3 cartelle storiche.
function studyRootsForListing() {
    if (filesOrganized()) return [{ dir: activityBaseDir(), type: 'auto' }];
    return [
        { dir: path.join(documentsDir(), 'MappAI - Live'), type: 'live' },
        { dir: path.join(documentsDir(), 'MappAI - Tutor'), type: 'tutor' },
        { dir: path.join(documentsDir(), 'MappAI - Lavagna'), type: 'lavagna' }
    ];
}
// Riconosce una cartella-sessione (ha session.json) e ne costruisce il record.
function readSessionFolder(absDir, type) {
    const sjPath = path.join(absDir, 'session.json');
    if (!fs.existsSync(sjPath)) return null;
    let session = null, results = null;
    try { session = JSON.parse(fs.readFileSync(sjPath, 'utf8')); } catch (e) { return null; }
    try { const rp = path.join(absDir, 'results.json'); if (fs.existsSync(rp)) results = JSON.parse(fs.readFileSync(rp, 'utf8')); } catch (e) { }
    let files = [];
    try { files = fs.readdirSync(absDir).filter(f => /^report-.*\.html$/i.test(f)); } catch (e) { }
    // materiali/lavagna senza session-quiz: tipo dedotto da session.activity
    const rec = FilesCore.sessionRecordFrom({ folder: absDir, activityType: type === 'auto' ? '' : type, session, results, reportFiles: files });
    rec.reports = rec.reports.map(r => ({ which: r.which, label: r.label, file: path.join(absDir, r.file) }));
    rec.dir = absDir;
    // Lavagna: nessun report HTML né roster → i gruppi (board.json) fanno da partecipanti,
    // altrimenti la sessione sparirebbe dal registro (filtro reports/total nel list).
    const sObj = session.session || session;
    if ((session.schema === 'mappai-collab-session@1' || (sObj && sObj.activity === 'lavagna'))) {
        try {
            const bp = path.join(absDir, 'board.json');
            if (fs.existsSync(bp)) {
                const groups = JSON.parse(fs.readFileSync(bp, 'utf8')).groups || [];
                rec.total = groups.length;
                rec.participants = groups.filter(g => g && g.done).length;
            }
        } catch (e) { /* board illeggibile → resta 0 (verrà filtrata) */ }
    }
    return rec;
}
// Cammina ricorsivamente (max 3 livelli: sub/classe/sessione) cercando session.json.
function walkStudySessions(root, type, depth, acc) {
    if (depth > 3) return;
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (e) { return; }
    if (entries.some(e => e.isFile() && e.name === 'session.json')) {
        const rec = readSessionFolder(root, type);
        if (rec) acc.push(rec);
        return; // una cartella-sessione non contiene sotto-sessioni
    }
    entries.filter(e => e.isDirectory()).forEach(e => walkStudySessions(path.join(root, e.name), type, depth + 1, acc));
}

ipcMain.handle('study-sessions-list', async () => {
    try {
        const acc = [];
        studyRootsForListing().forEach(r => { if (fs.existsSync(r.dir)) walkStudySessions(r.dir, r.type, 0, acc); });
        // solo sessioni con almeno un report O una classe/data (esclude cartelle materiali vuote)
        const rows = acc.filter(r => r.reports.length > 0 || r.total > 0);
        rows.sort((a, b) => (b.date || 0) - (a.date || 0)); // più recenti prima
        return { success: true, rows };
    } catch (err) { return { success: false, error: err.message, rows: [] }; }
});

// Apre un file di report nel browser/visualizzatore di sistema. Sicurezza:
// il file deve stare dentro una delle radici di studio conosciute.
ipcMain.handle('study-report-open', async (event, filePath) => {
    try {
        const abs = path.resolve(String(filePath || ''));
        const roots = studyRootsForListing().map(r => path.resolve(r.dir));
        const ok = dentroDi(abs, roots) && /\.html?$/i.test(abs) && fs.existsSync(abs);   // 0123 lotto 4: la regola unica
        if (!ok) return { success: false, error: 'percorso-non-consentito' };
        await shell.openPath(abs);
        return { success: true };
    } catch (err) { return { success: false, error: err.message }; }
});

// IPC Handler for Google File API Upload (for Audio/Video)
ipcMain.handle('upload-file-gemini', async (event, { apiKey, filePath, mimeType, displayName }) => {
    // 0123 lotto 4: il file va a Google — solo i tipi delle fonti, mai da una cartella nascosta
    if (!fonteAmmessa(filePath, EST_CARICA)) throw new Error('Tipo di file non ammesso per il caricamento: ' + path.basename(String(filePath || '')));
    return new Promise((resolve, reject) => {
        const stats = fs.statSync(filePath);
        const fileSize = stats.size;
        const fileName = path.basename(filePath);

        // Phase 1: Initial request to get resumable URL
        const options = {
            hostname: 'generativelanguage.googleapis.com',
            path: `/upload/v1beta/files?key=${apiKey}`,
            method: 'POST',
            headers: {
                'X-Goog-Upload-Protocol': 'resumable',
                'X-Goog-Upload-Command': 'start',
                'X-Goog-Upload-Header-Content-Length': fileSize,
                'X-Goog-Upload-Header-Content-Type': mimeType,
                'Content-Type': 'application/json'
            }
        };

        const req = https.request(options, (res) => {
            const uploadUrl = res.headers['x-goog-upload-url'];
            if (!uploadUrl) {
                reject(new Error("Fallito recupero URL di caricamento"));
                return;
            }

            // Phase 2: Actual Upload
            const fileStream = fs.createReadStream(filePath);
            const uploadReq = https.request(uploadUrl, {
                method: 'POST',
                headers: {
                    'X-Goog-Upload-Command': 'upload, finalize',
                    'X-Goog-Upload-Offset': 0,
                    'Content-Length': fileSize
                }
            }, (uploadRes) => {
                let data = '';
                uploadRes.on('data', chunk => data += chunk);
                uploadRes.on('end', () => {
                    try {
                        const parsed = JSON.parse(data);
                        resolve(parsed.file); // Returns the file object with URI
                    } catch (e) {
                        reject(new Error("Errore parsing risposta upload"));
                    }
                });
            });

            uploadReq.on('error', (e) => reject(e));
            fileStream.pipe(uploadReq);
        });

        req.on('error', (e) => reject(e));
        req.write(JSON.stringify({ file: { display_name: displayName || fileName } }));
        req.end();
    });
});

// IPC Handler to pick a local file
ipcMain.handle('pick-file', async () => {
    const { dialog } = require('electron');
    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        title: 'Seleziona Documento da collegare al Nodo'
    });
    
    if (!result.canceled && result.filePaths.length > 0) {
        radiciScelte.add(result.filePaths[0]);   // 0123 lotto 4: il solo file scelto
        return { canceled: false, filePath: result.filePaths[0] };
    }
    return { canceled: true };
});

// IPC Handler to extract text from DOCX
ipcMain.handle('parse-docx', async (event, filePath) => {
    try {
        if (!fonteAmmessa(filePath, EST_DOCX)) throw new Error('non è un documento Word ammesso');   // 0123 lotto 4
        const result = await mammoth.extractRawText({ path: filePath });
        return result.value;
    } catch (err) {
        throw new Error("Errore parsing DOCX: " + err.message);
    }
});

// IPC Handler to get Machine ID for offline algorithmic lock
ipcMain.handle('get-machine-id', () => {
    const interfaces = os.networkInterfaces();
    let macAddress = '';
    for (let key in interfaces) {
        for (let net of interfaces[key]) {
            if (!net.internal && net.mac && net.mac !== '00:00:00:00:00:00') {
                macAddress = net.mac;
                break;
            }
        }
        if (macAddress) break;
    }
    const cpu = os.cpus()[0] ? os.cpus()[0].model : 'UNKNOWN-CPU';
    const rawId = macAddress + '-' + cpu;
    return crypto.createHash('sha256').update(rawId).digest('hex').substring(0, 10).toUpperCase();
});
// IPC Handler to fetch and scrape URL content
ipcMain.handle('fetch-url', async (event, url) => {
    try {
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            },
            timeout: 10000
        });
        const $ = cheerio.load(response.data);
        
        // Remove scripts and styles
        $('script, style, nav, footer, header, aside').remove();
        
        let text = '';
        if (url.includes('wikipedia.org')) {
            text = $('#mw-content-text p').text();
        } else {
            text = $('body').text();
        }
        
        return { success: true, text: text.replace(/\s+/g, ' ').trim().substring(0, 50000) };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC Handler to load prompts configuration
ipcMain.handle('load-prompts', async () => {
    try {
        // 1. Carica i prompt di sistema (default)
        const defaultPromptsPath = path.join(__dirname, 'prompts_config.json');
        let combinedPrompts = {};
        if (fs.existsSync(defaultPromptsPath)) {
            const data = fs.readFileSync(defaultPromptsPath, 'utf-8');
            combinedPrompts = JSON.parse(data);
        }
        
        // 2. Sovrapponi i prompt personalizzati dall'utente (se esistono)
        const userDataPath = app.getPath('userData');
        const userPromptsPath = path.join(userDataPath, 'prompts_config.json');
        if (fs.existsSync(userPromptsPath)) {
            const userData = fs.readFileSync(userPromptsPath, 'utf-8');
            const overrides = JSON.parse(userData);
            combinedPrompts = { ...combinedPrompts, ...overrides };
        }
        
        return { success: true, data: combinedPrompts };
    } catch (err) {
        return { success: false, error: err.message };
    }
});

// IPC Handler to save prompts configuration
ipcMain.handle('save-prompts', async (event, promptsData) => {
    try {
        const userDataPath = app.getPath('userData');
        const userPromptsPath = path.join(userDataPath, 'prompts_config.json');
        
        fs.writeFileSync(userPromptsPath, JSON.stringify(promptsData, null, 4), 'utf-8');
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
});
