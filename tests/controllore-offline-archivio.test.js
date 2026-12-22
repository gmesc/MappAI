'use strict';
// H01–H23: recupero di test-archivio.mjs del 5/11; adattamenti descritti nel LEGGIMI.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createHash } = require('node:crypto');
const { apriArchivio, leggiStato, LIMITI_RAW } = require('../tools/controllore-offline/archivio.mjs');
const { fotografia } = require('./fixtures/controllore-offline-0145/casi.mjs');
const hash = value => createHash('sha256').update(value).digest('hex'), digest = hash('{}');
const cloneIo = changes => Object.assign(Object.create(fs), changes);
function ambiente(t) {
    const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'archivio-0145-'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true })); return path.join(base, 'nuovo');
}
const apri = (dir, extra = {}) => apriArchivio({ dir, manifestSha256: digest, modalita: 'simulazione', ...extra });
const code = expected => e => e.code === expected && e.message === expected;
test('H01 lock esclusivo, nessuna modalità reale o riapertura', t => {
    const dir = ambiente(t), a = apri(dir), prima = fs.readFileSync(path.join(dir, 'run.lock'));
    const lock = JSON.parse(prima);
    assert.equal(lock.manifestSha256, digest); assert.equal(lock.modalita, 'simulazione');
    assert.equal(lock.pid, process.pid); assert.ok(lock.proprietario);
    assert.throws(() => apri(dir), code('archivio-uscita-esistente'));
    assert.throws(() => apri(dir, { modalita: 'reale' }), code('archivio-configurazione-invalida'));
    assert.deepEqual(fs.readFileSync(path.join(dir, 'run.lock')), prima);
    a.chiudi(); assert.equal(fs.existsSync(path.join(dir, 'run.lock')), false);
    assert.throws(() => apri(dir), code('archivio-uscita-esistente'));
});
test('H02 directory 700 e file 600; genitore già esistente', t => {
    const dir = ambiente(t), a = apri(dir); a.crea('caso.json', { numero: 3 });
    for (const nome of ['run.lock', 'caso.json']) assert.equal(fs.statSync(path.join(dir, nome)).mode & 0o777, 0o600);
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700); a.chiudi();
    const impossibile = path.join(ambiente(t), 'figlia'); assert.throws(() => apri(impossibile));
    assert.equal(fs.existsSync(path.dirname(impossibile)), false);
});
test('H03 creazione esclusiva, impronte e nessun temporaneo residuo', t => {
    const dir = ambiente(t), a = apri(dir), prima = a.crea('caso.json', { stato: 'prima' });
    const file = path.join(dir, 'caso.json'), bytes = fs.readFileSync(file);
    assert.equal(prima.sha256, hash(bytes)); assert.equal(prima.bytes, bytes.length);
    assert.throws(() => a.crea('caso.json', { stato: 'dopo' }), code('archivio-file-esistente'));
    assert.deepEqual(fs.readFileSync(file), bytes); assert.deepEqual(fs.readdirSync(dir).sort(), ['caso.json', 'run.lock']);
    for (const nome of ['scrivi', 'leggi', 'esiste', 'elenca']) assert.equal(Object.hasOwn(a, nome), false);
    a.chiudi();
});
test('H04 nomi ambigui, assoluti e traversal non scrivono', t => {
    const dir = ambiente(t), a = apri(dir);
    for (const nome of ['../fuori.json', '/tmp/file.json', 'raw/id.json', '.json', '.manifest.json',
        'run.lock', 'FILE.json', 'test.json/altro', 'nome\0.json', 'x'.repeat(121) + '.json'])
        assert.throws(() => a.crea(nome, {}), code('archivio-nome-non-valido'));
    assert.deepEqual(fs.readdirSync(dir), ['run.lock']); a.chiudi();
});
test('H05 directory alias e antenato symlink non vengono seguiti', t => {
    const root = path.dirname(ambiente(t)), reale = path.join(root, 'reale'), link = path.join(root, 'link');
    fs.mkdirSync(reale); fs.symlinkSync(reale, link);
    assert.throws(() => apri(link), code('archivio-uscita-esistente'));
    assert.throws(() => apri(path.join(link, 'figlia')), code('archivio-percorso-non-sicuro'));
    assert.deepEqual(fs.readdirSync(reale), []);
});
test('H06 file JSON symlink non viene sovrascritto', t => {
    const dir = ambiente(t), a = apri(dir), fuori = path.join(path.dirname(dir), 'fuori.txt');
    fs.writeFileSync(fuori, 'intatto'); fs.symlinkSync(fuori, path.join(dir, 'caso.json'));
    assert.throws(() => a.crea('caso.json', {}), code('archivio-percorso-non-sicuro'));
    assert.equal(fs.readFileSync(fuori, 'utf8'), 'intatto');
    assert.throws(() => a.chiudi(), code('archivio-da-riconciliare'));
    assert.equal(fs.existsSync(path.join(dir, 'run.lock')), true);
});
test('H07 lock symlink preesistente non viene seguito o rimosso', t => {
    const dir = ambiente(t), fuori = path.join(path.dirname(dir), 'intatto'); fs.mkdirSync(dir);
    fs.writeFileSync(fuori, 'originale'); fs.symlinkSync(fuori, path.join(dir, 'run.lock'));
    assert.throws(() => apri(dir), code('archivio-uscita-esistente'));
    assert.equal(fs.readFileSync(fuori, 'utf8'), 'originale'); assert.ok(fs.lstatSync(path.join(dir, 'run.lock')).isSymbolicLink());
});
test('H08 raw e indice dopo ogni frammento; Unicode e frammenti vuoti', t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta');
    const bytes = Buffer.from('è una prova 🧪'), chunks = [bytes.subarray(0, 1), new Uint8Array(), bytes.subarray(1, 6), bytes.subarray(6)];
    let tot = 0;
    for (const c of chunks) { r.aggiungi(c); tot += c.length; assert.equal(fs.statSync(path.join(dir, 'raw/risposta.bin')).size, tot); }
    const s = r.chiudi();
    assert.deepEqual(fs.readFileSync(path.join(dir, s.file)), bytes);
    assert.equal(s.bytes, bytes.length); assert.equal(s.bytesOsservati, bytes.length);
    assert.equal(s.pezzi, 4); assert.equal(s.pezziOsservati, 4); assert.equal(s.limite, false);
    assert.equal(s.sha256, hash(bytes)); assert.equal(s.integro, true);
    const righe = fs.readFileSync(path.join(dir, s.indice), 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(righe.map(v => v.bytes), chunks.map(c => c.length)); assert.deepEqual(righe.map(v => v.offset), [0, 1, 1, 6]);
    assert.ok(righe.every(v => v.prefisso === false));
    for (const file of [s.file, s.indice]) assert.equal(fs.statSync(path.join(dir, file)).mode & 0o777, 0o600);
    assert.deepEqual(r.chiudi(), s); assert.throws(() => r.aggiungi(Buffer.from('a')), code('archivio-raw-chiuso')); a.chiudi();
});
test('H09 raw esistente non viene ripetuto o sovrascritto', t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta'); r.aggiungi(Buffer.from('prima')); r.chiudi();
    assert.throws(() => a.iniziaRaw('risposta'), code('archivio-raw-esistente'));
    assert.equal(fs.readFileSync(path.join(dir, 'raw/risposta.bin'), 'utf8'), 'prima'); a.chiudi();
});
test('H10 limite byte: prefisso conservato e taglio dichiarato', t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta', { maxBytes: 5 }); r.aggiungi(Buffer.from('abc'));
    assert.throws(() => r.aggiungi(Buffer.from('defg')), code('archivio-raw-limite'));
    assert.throws(() => r.aggiungi(Buffer.from('h')), code('archivio-raw-limite')); const s = r.chiudi();
    assert.equal(fs.readFileSync(path.join(dir, s.file), 'utf8'), 'abcde');
    assert.deepEqual({ bytes: s.bytes, osservati: s.bytesOsservati, pezzi: s.pezzi, limite: s.limite },
        { bytes: 5, osservati: 7, pezzi: 2, limite: true });
    const ultimo = fs.readFileSync(path.join(dir, s.indice), 'utf8').trim().split('\n').map(JSON.parse).at(-1);
    assert.deepEqual(ultimo, { pezzo: 2, offset: 3, bytes: 2, bytesOsservati: 4, prefisso: true });
    assert.equal(s.sha256, hash('abcde')); a.crea('esito.json', s); a.chiudi();
});
test('H11 limite frammenti include quelli vuoti', t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta', { maxChunks: 2 });
    r.aggiungi(new Uint8Array()); r.aggiungi(new Uint8Array());
    assert.throws(() => r.aggiungi(new Uint8Array()), code('archivio-raw-limite')); const s = r.chiudi();
    assert.equal(s.pezzi, 2); assert.equal(s.pezziOsservati, 3); assert.equal(s.bytes, 0); assert.equal(s.limite, true);
    assert.equal(fs.readFileSync(path.join(dir, s.indice), 'utf8').trim().split('\n').length, 2); a.chiudi();
});
test('H12 raw: nomi, limiti e input non byte rifiutati', t => {
    const dir = ambiente(t), a = apri(dir);
    for (const id of ['../x', '', '/x', 'X', 'x/y']) assert.throws(() => a.iniziaRaw(id), code('archivio-raw-configurazione-invalida'));
    for (const opts of [{ maxBytes: 0 }, { maxBytes: LIMITI_RAW.maxBytes + 1 }, { maxChunks: 0 }, { maxChunks: 1.5 }])
        assert.throws(() => a.iniziaRaw('risposta', opts), code('archivio-raw-configurazione-invalida'));
    const r = a.iniziaRaw('risposta'); assert.throws(() => r.aggiungi('testo'), code('archivio-raw-non-byte'));
    assert.equal(r.chiudi().bytes, 0); a.chiudi();
});
test('H13 chiusura chiude tutti i registri aperti, una volta sola', t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta'); r.aggiungi(Buffer.from('x'));
    a.chiudi(); a.chiudi(); assert.throws(() => a.crea('esito.json', {}), code('archivio-chiuso'));
    assert.throws(() => r.aggiungi(Buffer.from('y')), code('archivio-raw-chiuso')); assert.equal(fs.existsSync(path.join(dir, 'run.lock')), false);
});
test('H14 lock sostituito da un altro proprietario non viene cancellato', t => {
    const dir = ambiente(t), a = apri(dir), lock = path.join(dir, 'run.lock'); fs.renameSync(lock, path.join(dir, 'lock-precedente'));
    fs.writeFileSync(lock, JSON.stringify({ proprietario: 'altro' }));
    assert.throws(() => a.chiudi(), code('archivio-rilascio-lock-fallito'));
    assert.equal(JSON.parse(fs.readFileSync(lock)).proprietario, 'altro'); assert.equal(a.diagnostica('prova'), false);
});
test('H15 lock alterato sullo stesso inode blocca altre scritture', t => {
    const dir = ambiente(t), a = apri(dir); fs.writeFileSync(path.join(dir, 'run.lock'), '{}');
    assert.throws(() => a.crea('esito.json', {}), code('archivio-lock-modificato'));
    assert.throws(() => a.chiudi(), code('archivio-da-riconciliare')); assert.equal(fs.existsSync(path.join(dir, 'esito.json')), false);
});
test('H16 raw sostituito dopo apertura blocca il registro e conserva il lock', t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta'), file = path.join(dir, 'raw/risposta.bin');
    fs.renameSync(file, file + '.precedente'); fs.writeFileSync(file, 'estraneo');
    assert.throws(() => r.aggiungi(Buffer.from('nuovo')), code('archivio-percorso-non-sicuro'));
    assert.equal(fs.readFileSync(file, 'utf8'), 'estraneo'); assert.throws(() => r.chiudi(), code('archivio-io-fallita'));
    assert.throws(() => a.chiudi(), code('archivio-da-riconciliare'));
});
test('H17 serializzazione non perde getter, buchi, undefined o numeri non finiti', t => {
    const dir = ambiente(t), a = apri(dir), cycle = {}; cycle.a = cycle;
    for (const v of [{ x: undefined }, { x: NaN }, { x: Infinity }, { x: () => 1 },
        { get x() { throw Error('NON LEGGERE'); } }, [, 'x'], cycle, new Date()])
        assert.throws(() => a.crea('esito.json', v), code('archivio-dati-non-json'));
    assert.equal(fs.existsSync(path.join(dir, 'esito.json')), false); a.chiudi();
});
test('H18 guasto fsync JSON: nessuna pubblicazione, file precedente intatto, nessun nuovo invio', t => {
    const dir = ambiente(t); let guasto = false;
    const io = cloneIo({ fsyncSync(fd) { if (guasto) throw Error('SEGRETO-FINTO'); fs.fsyncSync(fd); } });
    const a = apri(dir, { fsImpl: io }); a.crea('caso.json', { prima: true }); guasto = true;
    assert.throws(() => a.crea('esito.json', {}), code('archivio-io-fallita'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'caso.json'))), { prima: true });
    assert.equal(fs.existsSync(path.join(dir, 'esito.json')), false);
    assert.throws(() => a.crea('altro.json', {}), code('archivio-da-riconciliare'));
    assert.equal(a.diagnostica('archivio-io-fallita'), false);
    assert.throws(() => a.chiudi(), code('archivio-da-riconciliare')); assert.ok(fs.existsSync(path.join(dir, 'run.lock')));
});
test('H19 guasto indice dopo raw fsync non certifica il prefisso come integro', t => {
    const dir = ambiente(t); let indexFd, guasto = false;
    const io = cloneIo({ openSync(file, flags, mode) { const fd = fs.openSync(file, flags, mode);
        if (String(file).endsWith('.chunks.ndjson')) indexFd = fd; return fd; },
    writeSync(fd, ...args) { if (guasto && fd === indexFd) throw Error('non-divulgare'); return fs.writeSync(fd, ...args); } });
    const a = apri(dir, { fsImpl: io }), r = a.iniziaRaw('risposta'); guasto = true;
    assert.throws(() => r.aggiungi(Buffer.from('raw arrivato')), code('archivio-io-fallita'));
    assert.equal(fs.readFileSync(path.join(dir, 'raw/risposta.bin'), 'utf8'), 'raw arrivato');
    assert.equal(r.stato().integro, false); assert.equal(r.stato().sha256, null);
    r.chiudi(); assert.throws(() => a.chiudi(), code('archivio-da-riconciliare'));
});
test('H20 guasto nella creazione lock conserva il lock parziale senza divulgare il messaggio', t => {
    const dir = ambiente(t); let n = 0;
    const io = cloneIo({ fsyncSync(fd) { if (++n === 2) throw Error('Authorization: SEGRETO-FINTO'); return fs.fsyncSync(fd); } });
    assert.throws(() => apri(dir, { fsImpl: io }), code('archivio-apertura-fallita'));
    assert.ok(fs.existsSync(path.join(dir, 'run.lock'))); assert.throws(() => apri(dir), code('archivio-uscita-esistente'));
});
test('H21 scritture parziali completate prima del fsync', t => {
    const dir = ambiente(t);
    const io = cloneIo({ writeSync(fd, buffer, offset, length) { return fs.writeSync(fd, buffer, offset, Math.min(2, length)); } });
    const a = apri(dir, { fsImpl: io }); a.crea('esito.json', { frase: 'è completa' });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'esito.json'))), { frase: 'è completa' });
    const r = a.iniziaRaw('risposta'); r.aggiungi(Buffer.from('completo')); assert.equal(r.chiudi().sha256, hash('completo')); a.chiudi();
});
test('H22 configurazioni invalide respinte prima di qualsiasi scrittura', t => {
    const dir = ambiente(t);
    for (const config of [{ dir: 'relativo' }, { dir, manifestSha256: 'errato' }, { dir, modalita: 'prod' }])
        assert.throws(() => apriArchivio({ dir, manifestSha256: digest, modalita: 'simulazione', ...config }), code('archivio-configurazione-invalida'));
    assert.equal(fs.existsSync(dir), false);
});
test('H23 archivio v1 sigillato leggibile; JSON corrotto non viene corretto o azzerato', t => {
    const dir = ambiente(t), a = apri(dir); a.crea('caso.json', {}); a.crea('adapter.json', []);
    a.crea('esito.json', { statoArchivio: 'concluso', casoSha256: digest }); a.sigilla(); a.chiudi();
    assert.equal(leggiStato({ dir }).statoArchivio, 'concluso'); fs.writeFileSync(path.join(dir, 'caso.json'), '{');
    const prima = fotografia(dir); assert.equal(leggiStato({ dir }).statoArchivio, 'corrotto'); assert.deepEqual(fotografia(dir), prima);
});
for (const modifica of ['riordina', 'duplica']) test('A4 indice dei frammenti alterato: ' + modifica, t => {
    const dir = ambiente(t), a = apri(dir), r = a.iniziaRaw('risposta'), chunks = [Buffer.from('uno'), Buffer.from('due')];
    for (const c of chunks) r.aggiungi(c); r.chiudi(); const originali = chunks.map(x => x.toString('base64'));
    a.verificaRaw(originali); const file = path.join(dir, 'raw/risposta.chunks.ndjson');
    const righe = fs.readFileSync(file, 'utf8').trim().split('\n');
    fs.writeFileSync(file, (modifica === 'riordina' ? righe.reverse() : [righe[0], righe[0]]).join('\n') + '\n');
    assert.throws(() => a.verificaRaw(originali), code('archivio-raw-diverso'));
});
