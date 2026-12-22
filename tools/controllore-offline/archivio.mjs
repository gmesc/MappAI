// Recuperato dall’archivio stream del 5/11/2026; differenze nel LEGGIMI.
// Solo directory nuove e simulazione; un errore I/O conserva il lock, senza ripresa.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const VERSIONE_ARCHIVIO = 'archivio-controllore-offline@1';
export const LIMITI_RAW = Object.freeze({ maxBytes: 4 * 1024 * 1024, maxChunks: 100000 });
const nomi = new Set(['caso.json', 'iniziato.json', 'richiesta-nativa.json', 'http.json', 'cassa.json',
    'adapter.json', 'esito.json', 'errore.json', 'raw/risposta.bin', 'raw/risposta.chunks.ndjson']);
const nomeJSON = /^[a-z0-9][a-z0-9_-]{0,119}\.json$/;
const nomeId = /^[a-z0-9][a-z0-9_-]{0,119}$/;
const errore = code => { const e = new Error(code); e.code = code; throw e; };
const proprieta = (o, k) => Object.hasOwn(o, k);

// Controllo senza scritture, condiviso dal consumatore e dal banco dei raw storici.
export function verificaDestinazione(dir, { fsImpl = fs, fonti = [] } = {}) {
    if (typeof dir !== 'string' || !path.isAbsolute(dir) || dir.includes('\0')) errore('archivio-percorso-non-sicuro');
    const base = path.resolve(dir), parent = path.dirname(base);
    let corrente = path.parse(parent).root;
    for (const parte of ['', ...parent.slice(corrente.length).split(path.sep).filter(Boolean)]) {
        corrente = path.join(corrente, parte);
        const st = fsImpl.lstatSync(corrente);
        if (st.isSymbolicLink() || !st.isDirectory()) errore('archivio-percorso-non-sicuro');
        try { fsImpl.lstatSync(path.join(corrente, '.git')); }
        catch (e) { if (e.code === 'ENOENT') continue; throw e; }
        errore('archivio-dentro-repository');
    }
    const canonico = path.join(fsImpl.realpathSync(parent), path.basename(base));
    for (const fonte of fonti) {
        const relativa = path.relative(fsImpl.realpathSync(fonte), canonico);
        if (relativa === '' || (!path.isAbsolute(relativa) && relativa !== '..' && !relativa.startsWith('..' + path.sep)))
            errore('archivio-dentro-fonte');
    }
    return canonico;
}

function serializza(value) {
    const ancestors = new Set();
    function valida(v, depth) {
        if (depth > 128) errore('archivio-dati-non-json');
        if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
        if (typeof v === 'number' && Number.isFinite(v)) return;
        if (!v || typeof v !== 'object' || ancestors.has(v) ||
            ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(v))) errore('archivio-dati-non-json');
        ancestors.add(v);
        const keys = Reflect.ownKeys(v);
        for (const k of keys) {
            if (Array.isArray(v) && k === 'length') continue;
            const d = Object.getOwnPropertyDescriptor(v, k);
            if (typeof k !== 'string' || !d.enumerable || !proprieta(d, 'value')) errore('archivio-dati-non-json');
            valida(d.value, depth + 1);
        }
        if (Array.isArray(v) && (Object.keys(v).length !== v.length || Object.keys(v).some((k, i) => k !== String(i))))
            errore('archivio-dati-non-json');
        ancestors.delete(v);
    }
    valida(value, 0);
    return JSON.stringify(value, null, 2) + '\n';
}

// Lettura separata: non apre la cassa e non acquisisce né rilascia lock.
function leggiLocale(dir, nome, io) {
    const file = path.join(dir, nome), root = path.parse(file).root;
    let current = root;
    for (const parte of file.slice(root.length).split(path.sep).filter(Boolean)) {
        current = path.join(current, parte);
        const st = io.lstatSync(current);
        if (st.isSymbolicLink() || (current !== file && !st.isDirectory())) errore('archivio-percorso-non-sicuro');
    }
    const fd = io.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
        const st = io.fstatSync(fd);
        if (!st.isFile() || st.size > 64 * 1024 * 1024) errore('archivio-file-non-valido');
        return io.readFileSync(fd);
    } finally { io.closeSync(fd); }
}
function inventarioLocale(dir, io) {
    const risultato = {};
    for (const entry of io.readdirSync(dir, { recursive: true, withFileTypes: true })) {
        const nome = path.relative(dir, path.join(entry.parentPath, entry.name));
        if (entry.isSymbolicLink()) errore('archivio-percorso-non-sicuro');
        if (entry.isDirectory() && nome === 'raw') continue;
        if (['run.lock', 'sigillo.json'].includes(nome) && entry.isFile()) continue;
        if (!entry.isFile() || !nomi.has(nome)) errore('archivio-inventario-invalido');
        risultato[nome] = createHash('sha256').update(leggiLocale(dir, nome, io)).digest('hex');
    }
    return risultato;
}
export function leggiStato({ dir, fsImpl = fs } = {}) {
    if (typeof dir !== 'string' || !path.isAbsolute(dir)) errore('archivio-percorso-non-sicuro');
    const io = fsImpl, base = path.resolve(dir);
    try { io.lstatSync(base); }
    catch (e) { if (e.code === 'ENOENT') errore('archivio-assente'); throw e; }
    try {
        // Controllare anche gli antenati prima di leggere un archivio incompleto.
        let current = path.parse(base).root;
        for (const parte of base.slice(current.length).split(path.sep).filter(Boolean)) {
            current = path.join(current, parte);
            const st = io.lstatSync(current);
            if (st.isSymbolicLink() || !st.isDirectory()) errore('archivio-percorso-non-sicuro');
        }
        const presenti = io.readdirSync(base);
        if (!presenti.includes('sigillo.json') || presenti.includes('run.lock'))
            return { statoArchivio: 'incompleto', bloccoPresente: presenti.includes('run.lock') };
        const sigillo = JSON.parse(leggiLocale(base, 'sigillo.json', io));
        const attuale = inventarioLocale(base, io), atteso = sigillo.fileSha256;
        if (sigillo.versione !== VERSIONE_ARCHIVIO || !atteso ||
            Object.keys(attuale).length !== Object.keys(atteso).length ||
            Object.keys(attuale).some(k => attuale[k] !== atteso[k]) ||
            !['caso.json', 'esito.json', 'adapter.json'].every(k => Object.hasOwn(attuale, k))) errore('archivio-sigillo-invalido');
        const caso = JSON.parse(leggiLocale(base, 'caso.json', io));
        if (createHash('sha256').update(JSON.stringify(caso)).digest('hex') !== sigillo.manifestSha256)
            errore('archivio-caso-modificato');
        const esito = JSON.parse(leggiLocale(base, 'esito.json', io));
        if (esito.casoSha256 !== sigillo.manifestSha256) errore('archivio-esito-invalido');
        if (Object.hasOwn(esito, 'applicazioneCandidata')) {
            const { applicazioneCandidata, ...dati } = esito;
            if (typeof applicazioneCandidata !== 'boolean' || dati.statoArchivio !== 'incompleto' || dati.esitoApplicabile !== null)
                errore('archivio-esito-invalido');
            return { statoArchivio: 'concluso', esito: { ...dati, statoArchivio: 'concluso',
                esitoApplicabile: applicazioneCandidata ? dati.risultato0142.validazioneApplicabile : null } };
        }
        // Gli archivi v1 già consegnati restano leggibili solo con sigillo valido e senza lock.
        if (esito.statoArchivio !== 'concluso')
            errore('archivio-esito-invalido');
        return { statoArchivio: 'concluso', esito };
    } catch { return { statoArchivio: 'corrotto' }; }
}

/** fsImpl è una dipendenza fidata per simulare guasti nei test, non una sandbox. */
export function apriArchivio({ dir, manifestSha256, modalita, fsImpl = fs } = {}) {
    if (typeof dir !== 'string' || !path.isAbsolute(dir) || dir.includes('\0') ||
        typeof manifestSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifestSha256) ||
        modalita !== 'simulazione') errore('archivio-configurazione-invalida');
    const io = fsImpl, base = path.resolve(dir), lockPath = path.join(base, 'run.lock');
    const flags = fs.constants;
    const nofollow = flags.O_NOFOLLOW;
    if (typeof nofollow !== 'number') errore('archivio-nofollow-non-disponibile');
    let chiuso = false, compromesso = false;
    const registri = new Set();
    const token = randomUUID();
    let lockStat;

    function lstat(file) {
        try { return io.lstatSync(file); }
        catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    }
    function controllaDirectory(file, crea = false) {
        const root = path.parse(file).root;
        let current = root;
        for (const parte of file.slice(root.length).split(path.sep).filter(Boolean)) {
            current = path.join(current, parte);
            let st = lstat(current);
            if (!st && crea) {
                io.mkdirSync(current, { mode: 0o700 });
                sincronizzaDir(path.dirname(current));
                st = lstat(current);
            }
            if (!st || st.isSymbolicLink() || !st.isDirectory()) errore('archivio-percorso-non-sicuro');
        }
    }
    function sincronizzaDir(file) {
        let fd;
        try { fd = io.openSync(file, flags.O_RDONLY | nofollow); io.fsyncSync(fd); }
        finally { if (fd !== undefined) io.closeSync(fd); }
    }
    function scrittoIntero(fd, data) {
        const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
        let offset = 0;
        while (offset < bytes.length) {
            const n = io.writeSync(fd, bytes, offset, bytes.length - offset);
            if (!Number.isInteger(n) || n <= 0) throw new Error('scrittura-interrotta');
            offset += n;
        }
    }
    function leggiFile(file) {
        let fd;
        try {
            fd = io.openSync(file, flags.O_RDONLY | nofollow | flags.O_NONBLOCK);
            const st = io.fstatSync(fd);
            if (!st.isFile() || st.size > 64 * 1024 * 1024) errore('archivio-file-non-valido');
            return io.readFileSync(fd, 'utf8');
        }
        finally { if (fd !== undefined) io.closeSync(fd); }
    }
    verificaDestinazione(base, { fsImpl: io });
    try {
        controllaDirectory(path.dirname(base));
        io.mkdirSync(base, { mode: 0o700 });
        sincronizzaDir(path.dirname(base));
        controllaDirectory(base);
        let fd;
        try {
            fd = io.openSync(lockPath, flags.O_WRONLY | flags.O_CREAT | flags.O_EXCL | nofollow, 0o600);
            scrittoIntero(fd, serializza({ schema: VERSIONE_ARCHIVIO, pid: process.pid,
                iniziato: new Date().toISOString(), manifestSha256, modalita, proprietario: token }));
            io.fsyncSync(fd); lockStat = io.fstatSync(fd);
        } finally { if (fd !== undefined) io.closeSync(fd); }
        sincronizzaDir(base);
    } catch (e) {
        // Se abbiamo creato il lock e il disco ha fallito, conservarlo anche qui.
        if (e.code === 'EEXIST') errore('archivio-uscita-esistente');
        if (e.code === 'archivio-percorso-non-sicuro') throw e;
        errore('archivio-apertura-fallita');
    }

    function controllaLock() {
        const st = lstat(lockPath);
        if (!st || st.isSymbolicLink() || !st.isFile() || st.dev !== lockStat.dev || st.ino !== lockStat.ino)
            errore('archivio-lock-modificato');
        let contenuto;
        try { contenuto = JSON.parse(leggiFile(lockPath)); } catch { errore('archivio-lock-modificato'); }
        if (contenuto.proprietario !== token || contenuto.manifestSha256 !== manifestSha256 || contenuto.modalita !== modalita)
            errore('archivio-lock-modificato');
    }
    function pronto() {
        if (chiuso) errore('archivio-chiuso');
        if (compromesso) errore('archivio-da-riconciliare');
        controllaDirectory(base); controllaLock();
    }
    function operazione(fn) {
        try { pronto(); return fn(); }
        catch (e) {
            if (typeof e.code === 'string' && e.code.startsWith('archivio-') &&
                !['archivio-lock-modificato', 'archivio-percorso-non-sicuro', 'archivio-json-illeggibile'].includes(e.code)) throw e;
            compromesso = true;
            if (['archivio-lock-modificato', 'archivio-percorso-non-sicuro', 'archivio-json-illeggibile'].includes(e.code)) throw e;
            errore('archivio-io-fallita');
        }
    }
    function target(nome) {
        if (typeof nome !== 'string' || !nomeJSON.test(nome)) errore('archivio-nome-non-valido');
        const file = path.join(base, nome), st = lstat(file);
        if (st && (st.isSymbolicLink() || !st.isFile())) errore('archivio-percorso-non-sicuro');
        return { file, esiste: Boolean(st) };
    }
    function salva(nome, value, diagnostica = false) {
        const data = serializza(value);
        const scrivi = () => {
            const t = target(nome);
            if (t.esiste) errore('archivio-file-esistente');
            const temp = path.join(base, '.' + randomUUID() + '.tmp');
            let fd;
            try {
                fd = io.openSync(temp, flags.O_WRONLY | flags.O_CREAT | flags.O_EXCL | nofollow, 0o600);
                scrittoIntero(fd, data); io.fsyncSync(fd); io.closeSync(fd); fd = undefined;
                // link è esclusivo; diversamente da rename non sovrascrive il target.
                io.linkSync(temp, t.file); io.unlinkSync(temp);
                sincronizzaDir(base);
            } finally {
                if (fd !== undefined) { try { io.closeSync(fd); } catch { /* causa conservata */ } }
                try { io.unlinkSync(temp); } catch { /* rinominato o da riconciliare */ }
            }
            return Object.freeze({ bytes: Buffer.byteLength(data), sha256: createHash('sha256').update(data).digest('hex') });
        };
        if (!diagnostica) return operazione(scrivi);
        // Ultimo tentativo diagnostico: consentito anche dopo guasto, solo col nostro lock intatto.
        controllaDirectory(base); controllaLock(); return scrivi();
    }

    function iniziaRaw(id, { maxBytes = LIMITI_RAW.maxBytes, maxChunks = LIMITI_RAW.maxChunks } = {}) {
        if (typeof id !== 'string' || !nomeId.test(id) || !Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
            maxBytes > LIMITI_RAW.maxBytes || !Number.isSafeInteger(maxChunks) || maxChunks < 1 || maxChunks > LIMITI_RAW.maxChunks)
            errore('archivio-raw-configurazione-invalida');
        return operazione(() => {
            const directory = path.join(base, 'raw'); controllaDirectory(directory, true);
            sincronizzaDir(base);
            const rawPath = path.join(directory, id + '.bin'), indexPath = path.join(directory, id + '.chunks.ndjson');
            if (lstat(rawPath) || lstat(indexPath)) errore('archivio-raw-esistente');
            let rawFd, indexFd, rawStat, indexStat;
            try {
                rawFd = io.openSync(rawPath, flags.O_WRONLY | flags.O_CREAT | flags.O_EXCL | nofollow, 0o600);
                indexFd = io.openSync(indexPath, flags.O_WRONLY | flags.O_CREAT | flags.O_EXCL | nofollow, 0o600);
                io.fsyncSync(rawFd); io.fsyncSync(indexFd); sincronizzaDir(directory);
                rawStat = io.fstatSync(rawFd); indexStat = io.fstatSync(indexFd);
            } catch (e) {
                if (rawFd !== undefined) { try { io.closeSync(rawFd); } catch { /* causa conservata */ } }
                if (indexFd !== undefined) { try { io.closeSync(indexFd); } catch { /* causa conservata */ } }
                throw e;
            }
            let bytes = 0, bytesOsservati = 0, pezzi = 0, pezziOsservati = 0, limite = false, terminato = false, digest;
            const hash = createHash('sha256');
            const risultato = () => Object.freeze({ file: 'raw/' + id + '.bin', indice: 'raw/' + id + '.chunks.ndjson',
                bytes, bytesOsservati, pezzi, pezziOsservati, limite, integro: !compromesso,
                sha256: compromesso ? null : digest ?? hash.copy().digest('hex') });
            function controllaFileRaw() {
                for (const [file, originale] of [[rawPath, rawStat], [indexPath, indexStat]]) {
                    const st = lstat(file);
                    if (!st || st.isSymbolicLink() || !st.isFile() || st.ino !== originale.ino || st.dev !== originale.dev)
                        errore('archivio-percorso-non-sicuro');
                }
            }
            const registro = {
                aggiungi(chunk) {
                    if (terminato) errore('archivio-raw-chiuso');
                    if (limite) errore('archivio-raw-limite');
                    if (!(chunk instanceof Uint8Array)) errore('archivio-raw-non-byte');
                    return operazione(() => {
                        controllaDirectory(directory);
                        controllaFileRaw();
                        bytesOsservati += chunk.byteLength; pezziOsservati++;
                        const lunghezza = pezziOsservati <= maxChunks ? Math.min(chunk.byteLength, maxBytes - bytes) : 0;
                        const conservato = Buffer.from(chunk.subarray(0, lunghezza));
                        limite = bytesOsservati > maxBytes || pezziOsservati > maxChunks;
                        if (pezziOsservati <= maxChunks) {
                            scrittoIntero(rawFd, conservato); io.fsyncSync(rawFd);
                            const indice = { pezzo: pezzi + 1, offset: bytes, bytes: conservato.byteLength,
                                bytesOsservati: chunk.byteLength, prefisso: conservato.byteLength !== chunk.byteLength };
                            scrittoIntero(indexFd, JSON.stringify(indice) + '\n'); io.fsyncSync(indexFd);
                            hash.update(conservato); bytes += conservato.byteLength; pezzi++;
                        }
                        if (limite) errore('archivio-raw-limite');
                        return risultato();
                    });
                },
                stato: risultato,
                chiudi() {
                    if (terminato) return risultato();
                    terminato = true;
                    let guasto = false;
                    try { controllaDirectory(directory); controllaFileRaw(); } catch { guasto = true; }
                    for (const fd of [rawFd, indexFd]) {
                        try { io.fsyncSync(fd); } catch { guasto = true; }
                        try { io.closeSync(fd); } catch { guasto = true; }
                    }
                    digest = hash.digest('hex'); registri.delete(registro);
                    if (guasto) { compromesso = true; errore('archivio-io-fallita'); }
                    return risultato();
                }
            };
            registri.add(registro);
            return Object.freeze(registro);
        });
    }

    return Object.freeze({
        verifica: () => operazione(() => target('cassa.json')),
        verificaRaw: pezzi => operazione(() => {
            const bytes = leggiLocale(base, 'raw/risposta.bin', io);
            const testo = leggiLocale(base, 'raw/risposta.chunks.ndjson', io).toString('utf8').trim();
            const indice = testo ? testo.split('\n').map(JSON.parse) : [];
            if (indice.length !== pezzi.length) errore('archivio-raw-diverso');
            let offset = 0;
            for (let i = 0; i < pezzi.length; i++) {
                const chunk = Buffer.from(pezzi[i], 'base64'), r = indice[i];
                if (r.pezzo !== i + 1 || r.offset !== offset || r.bytes !== chunk.length ||
                    r.bytesOsservati !== chunk.length || r.prefisso !== false ||
                    !bytes.subarray(offset, offset + chunk.length).equals(chunk)) errore('archivio-raw-diverso');
                offset += chunk.length;
            }
            if (offset !== bytes.length) errore('archivio-raw-diverso');
        }),
        sigilla: () => {
            const inventario = inventarioLocale(base, io);
            return salva('sigillo.json', { versione: VERSIONE_ARCHIVIO, manifestSha256, fileSha256: inventario });
        },
        crea: (nome, value) => salva(nome, value),
        diagnostica(codice) {
            try { salva('errore.json', { versione: VERSIONE_ARCHIVIO, codice }, true); return true; }
            catch { return false; } // Nessuna promessa se disco o proprietà del lock non lo consentono.
        },
        iniziaRaw,
        chiudi(valido = () => true) {
            if (chiuso) return;
            for (const registro of registri) { try { registro.chiudi(); } catch { compromesso = true; } }
            chiuso = true;
            if (compromesso) errore('archivio-da-riconciliare');
            try {
                controllaDirectory(base); controllaLock(); sincronizzaDir(base);
                if (valido() !== true) errore('archivio-chiusura-annullata');
                // Punto conclusivo: nessuna operazione I/O fallibile dopo il rilascio.
                // Dopo un crash il lock può ricomparire: in tal caso lo stato resta incompleto.
                io.unlinkSync(lockPath);
            } catch { compromesso = true; errore('archivio-rilascio-lock-fallito'); }
        }
    });
}
