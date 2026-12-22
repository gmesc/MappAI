'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFile, spawn } = require('node:child_process'), { promisify } = require('node:util');
const { setTimeout: pausa } = require('node:timers/promises');
const { eseguiCaso, validaCaso, leggiCaso, cli, serviziSimulati, MAX_CASO_BYTES } = require('../tools/controllore-offline/esegui.mjs');
const { leggiStato, verificaDestinazione } = require('../tools/controllore-offline/archivio.mjs');
const { eseguiOffline } = require('../tools/prova-per-costruzione/adapters/collegamento-offline.mjs');
const { nuovaCassa } = require('../tools/prova-per-costruzione/cassa.mjs');
const { timerFinto, microgiri } = require('./fixtures/router-adapter-0142/casi.mjs');
const { creaCaso, MODELLI, anomalie, discoFinto, fotografia, sha } = require('./fixtures/controllore-offline-0145/casi.mjs');
const attesi = require('./fixtures/router-adapter-0142/attesi.json');
const root = path.resolve(__dirname, '..'), eseguibile = path.join(root, 'tools/controllore-offline/esegui.mjs');
const ambiente = () => ({ PATH: process.env.PATH });
function preparaUscitaPrivata(dir, fonti) {
    verificaDestinazione(dir, { fonti });
    fs.mkdirSync(dir, { mode: 0o700 });
}
function casa(t) {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'controllore-0145-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir;
}
const finto = c => async () => ({ status: c.risposta.status, body: (async function* () {
    for (const b of c.risposta.chunks) yield Buffer.from(b, 'base64');
})() });
const diretto = c => eseguiOffline({ acceso: true, richiesta: c.richiesta, identita: c.identita, contesto: c.contesto,
    profilo: c.profilo, trasporto: finto(c), simulazione: serviziSimulati(c, nuovaCassa({ tetto: c.simulazione.tettoCHF })) });
async function processo(args, cwd = root, opzioni = {}) {
    try { return { code: 0, ...await promisify(execFile)(process.execPath, args, { cwd, env: ambiente(), ...opzioni }) }; }
    catch (e) { return { code: e.code, stdout: e.stdout, stderr: e.stderr }; }
}
for (const [nome, cambia] of [
    ['chiave ignota', c => { c.apiKey = 'non-ammessa'; }], ['versione', c => { c.versione = 'altra'; }],
    ['fase', c => { c.richiesta.fase = 'materiali'; }], ['provider', c => { c.identita.provider = 'google'; }],
    ['modello', c => { c.contesto.modello = 'inesistente'; }], ['profilo', c => { c.profilo = 'altro'; }],
    ['altro checkpoint valido', c => { c.contesto.modello = MODELLI[1]; }],
    ['schema', c => { c.richiesta.payload.generationConfig.responseSchema = {}; }],
    ['base64', c => { c.risposta.chunks = ['!']; }], ['status', c => { c.risposta.status = 99; }],
    ['raw oltre limite', c => { c.risposta.chunks = [Buffer.alloc(4194305).toString('base64')]; }],
    ['tetto assente', c => { delete c.simulazione.tettoCHF; }], ['tetto infinito', c => { c.simulazione.tettoCHF = Infinity; }],
    ['prezzo negativo', c => { c.simulazione.prezzoInputCHFPerMilione = -1; }],
    ['massimo oltre tetto', c => { c.simulazione.massimoCHF = 3; }], ['valuta EUR', c => { c.simulazione.listino.valuta = 'EUR'; }],
    ['data impossibile', c => { c.simulazione.listino.data = '9999-99-99'; }],
    ['impronta raw falsa', c => { c.origine = 'raw-storico'; c.risposta.provenienza = {
        giro: 'g', tentativo: 't', giroSha256: 'a'.repeat(64), rawSha256: 'b'.repeat(64), costoStoricoCHF: null }; }],
    ['listino reale', c => { c.simulazione.listino.convenzione = 'reale'; }],
    ['provenienza inventata', c => { c.origine = 'raw-storico'; }], ['getter', c => { Object.defineProperty(c, 'id', { get() { throw Error('getter eseguito'); } }); }]
]) test('T01 rifiuto prima del disco e del trasporto: ' + nome, async t => {
    const out = path.join(casa(t), 'nuovo'), c = creaCaso(); cambia(c); let n = 0;
    await assert.rejects(eseguiCaso(c, { out, trasportoFinto: async () => { n++; } }));
    assert.equal(n, 0); assert.equal(fs.existsSync(out), false);
});
test('T01 file troppo grande prima della lettura; CLI chiusa, nessun modo reale', async t => {
    const dir = casa(t), file = path.join(dir, 'grande.json'), fd = fs.openSync(file, 'wx');
    fs.ftruncateSync(fd, MAX_CASO_BYTES + 1); fs.closeSync(fd);
    let letture = 0; const io = discoFinto(e => { if (e.operazione === 'readFileSync') letture++; return false; });
    assert.throws(() => leggiCaso(file, io)); assert.equal(letture, 0);
    for (const args of [[], ['--avvia'], ['--reale'], ['--stato', '--out'], ['--secco', '--caso', file, '--out', dir, '--forza']])
        assert.equal(await cli(args, { stampa() {}, errore() {} }), 1);
});
for (const modello of MODELLI) test('T02 nativa indipendente, risultato intero e conservazione: ' + modello, async t => {
    const c = creaCaso(modello), prima = structuredClone(c), out = path.join(casa(t), 'caso');
    let n = 0; const r = await eseguiCaso(c, { out, trasportoFinto: async native => {
        n++; assert.deepEqual(native, { ...structuredClone(attesi.infomaniak), model: modello }); return finto(c)();
    } });
    assert.equal(n, 1); assert.deepEqual(c, prima); assert.deepEqual(r.risultato0142, await diretto(c));
    assert.deepEqual(r.contatori, { ingressiTrasporto: 1, inviiFinti: 1 }); assert.equal(r.statoArchivio, 'concluso');
    assert.equal(r.esitoApplicabile.qualita, 'non-verificata'); assert.equal(r.risultato0142.cassaSimulata.speso, 0.00005);
    assert.deepEqual(r.risultato0142.esitoRouter.completamento.copertura, { richiesti: 4, ottenuti: 4 });
    assert.deepEqual(leggiStato({ dir: out }).esito, r);
    const candidato = JSON.parse(fs.readFileSync(path.join(out, 'esito.json')));
    assert.equal(candidato.statoArchivio, 'incompleto'); assert.equal(candidato.esitoApplicabile, null); assert.equal(candidato.applicazioneCandidata, true);
    assert.deepEqual(fs.readFileSync(path.join(out, 'raw/risposta.bin')), Buffer.concat(c.risposta.chunks.map(b => Buffer.from(b, 'base64'))));
});
for (const modo of ['--secco', '--stato']) test('T01/T08 FIFO rifiutata senza bloccare la CLI: ' + modo,
{ skip: process.platform === 'win32' }, async t => {
    const dir = casa(t), out = path.join(dir, 'uscita');
    if (modo === '--stato') { await eseguiCaso(creaCaso(), { out }); fs.unlinkSync(path.join(out, 'sigillo.json')); }
    const file = modo === '--stato' ? path.join(out, 'sigillo.json') : path.join(dir, 'caso.json');
    await promisify(execFile)('mkfifo', [file]); const prima = fotografia(dir);
    const args = modo === '--stato' ? [modo, '--out', out] : [modo, '--caso', file, '--out', out];
    const r = await processo([eseguibile, ...args], root, { timeout: 2000, killSignal: 'SIGKILL' });
    assert.equal(r.code, 1); assert.deepEqual(fotografia(dir), prima);
});
for (const indice of [2, 3, 12]) test('T03 qualità e copertura separate, fixture ' + indice, async t => {
    const c = creaCaso(MODELLI[0], indice), r = await eseguiCaso(c, { out: path.join(casa(t), 'caso') });
    assert.deepEqual(r.risultato0142, await diretto(c));
    assert.equal(r.risultato0142.esitoRouter.completamento.copertura.richiesti, 4);
    if (indice === 3) assert.equal(r.risultato0142.esitoRouter.completamento.stato, 'parziale');
    if (indice === 12) assert.equal(r.esitoApplicabile, null);
});
for (const [nome, body, raw, stato, incerto] of anomalie) test('T04 equivalenza: ' + nome, async t => {
    const c = creaCaso(MODELLI[0], 0, body, raw), r = await eseguiCaso(c, { out: path.join(casa(t), 'caso') });
    assert.deepEqual(r.risultato0142, await diretto(c));
    assert.equal(r.risultato0142.esitoRouter.completamento.stato, stato);
    assert.equal(r.risultato0142.cassaSimulata.accantonato, incerto ? 1 : 0);
    if (stato === 'non_disponibile') assert.equal(r.esitoApplicabile, null);
});
for (const [nome, cambia] of [['chunk vuoto', c => c.risposta.chunks.unshift('')], ['lista vuota', c => { c.risposta.chunks = []; }],
    ['massimo zero', c => { c.simulazione.massimoCHF = 0; }]]) test('A3 limite dichiarativo: ' + nome, async t => {
    const c = creaCaso(); cambia(c); const r = await eseguiCaso(c, { out: path.join(casa(t), 'caso') });
    assert.equal(r.statoArchivio, 'concluso'); assert.deepEqual(r.risultato0142, await diretto(c));
});
test('T04 buffer riusato e UTF-8 diviso: i byte archiviati sono quelli consegnati', async t => {
    const c = creaCaso(), bytes = Buffer.concat(c.risposta.chunks.map(b => Buffer.from(b, 'base64')));
    c.risposta.chunks = Array.from({ length: Math.ceil(bytes.length / 47) }, (_, i) => bytes.subarray(i * 47, (i + 1) * 47).toString('base64'));
    const r = await eseguiCaso(c, { out: path.join(casa(t), 'caso'), fsImpl: discoFinto(() => false, { brevi: true }),
        trasportoFinto: async () => ({ status: 200, body: (async function* () {
            const buffer = Buffer.alloc(47);
            for (const b of c.risposta.chunks) { const pezzo = Buffer.from(b, 'base64'); pezzo.copy(buffer); yield buffer.subarray(0, pezzo.length); buffer.fill(0); }
        })() }) });
    assert.equal(r.statoArchivio, 'concluso'); assert.deepEqual(r.risultato0142, await diretto(c));
});
test('T03 ragionamento contato una volta e zero distinto da uso ignoto', async t => {
    for (const usage of [{ prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, completion_tokens_details: { reasoning_tokens: 7 } },
        { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }]) {
        const c = creaCaso(MODELLI[0], 0, b => { b.usage = usage; });
        const r = await eseguiCaso(c, { out: path.join(casa(t), 'caso') });
        assert.equal(r.risultato0142.cassaSimulata.speso, usage.total_tokens ? 0.00005 : 0);
        assert.equal(r.risultato0142.cassaSimulata.nonPrezzate, 0);
    }
});
for (const fase of ['iniziato.json', 'raw/risposta.bin', 'adapter.json', 'sigillo.json'])
test('T05 salvataggio interrotto: ' + fase, async t => {
    const out = path.join(casa(t), 'caso'); let scrittureRaw = 0;
    const io = discoFinto(e => fase.startsWith('raw/') ? e.operazione === 'writeSync' && e.file?.endsWith(fase) && ++scrittureRaw === 2
        : e.operazione === 'linkSync' && e.file?.endsWith(fase));
    const c = creaCaso(), bytes = Buffer.concat(c.risposta.chunks.map(b => Buffer.from(b, 'base64')));
    c.risposta.chunks = [bytes.subarray(0, 127), bytes.subarray(127)].map(b => b.toString('base64'));
    const r = await eseguiCaso(c, { out, fsImpl: io });
    assert.equal(r.statoArchivio, 'incompleto'); assert.equal(r.esitoApplicabile, null);
    assert.equal(leggiStato({ dir: out }).statoArchivio, 'incompleto');
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'errore.json'))).codice, r.errore);
    if (fs.existsSync(path.join(out, 'esito.json'))) {
        const e = JSON.parse(fs.readFileSync(path.join(out, 'esito.json')));
        assert.equal(e.statoArchivio, 'incompleto'); assert.equal(e.esitoApplicabile, null);
    }
    assert.equal(r.contatori.inviiFinti, fase === 'iniziato.json' ? 0 : 1);
    if (fase === 'adapter.json' || fase === 'sigillo.json')
        assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'cassa.json'))).speso, 0.00005);
});
test('T05 byte realmente su disco diversi: nessun sigillo applicabile', async t => {
    const out = path.join(casa(t), 'caso'); let alterato = false;
    const io = discoFinto(e => {
        if (!alterato && e.operazione === 'linkSync' && e.file?.endsWith('adapter.json')) {
            const file = path.join(out, 'raw/risposta.bin'), bytes = fs.readFileSync(file);
            bytes[0] ^= 1; fs.writeFileSync(file, bytes); alterato = true;
        }
        return false;
    });
    const r = await eseguiCaso(creaCaso(), { out, fsImpl: io });
    assert.equal(alterato, true); assert.equal(r.statoArchivio, 'incompleto'); assert.equal(r.esitoApplicabile, null);
});
for (const n of [2, 3, 'ramo-errore']) test('K1 guasto del disco vero della cassa, operazione ' + n,
{ skip: process.platform === 'win32' || process.getuid?.() === 0 }, async t => {
    const out = path.join(casa(t), 'caso'); let visite = 0, armato = false, ripristinato = false;
    const io = discoFinto(e => {
        const cassa = e.operazione === 'lstatSync' && e.file === path.join(out, 'cassa.json');
        if (armato && !ripristinato && !cassa) { fs.chmodSync(out, 0o700); ripristinato = true; }
        if (cassa && ++visite === (n === 'ramo-errore' ? 3 : n)) { fs.chmodSync(out, 0o500); armato = true; } return false;
    });
    const r = await eseguiCaso(creaCaso(), { out, fsImpl: io,
        trasportoFinto: n === 'ramo-errore' ? async () => { throw Error('guasto trasporto simulato'); } : undefined });
    assert.equal(armato && ripristinato, true); assert.equal(r.errore, 'cassa-non-salvata');
    assert.equal(r.statoArchivio, 'incompleto'); assert.equal(r.esitoApplicabile, null);
    assert.equal(leggiStato({ dir: out }).statoArchivio, 'incompleto'); assert.equal(fs.existsSync(path.join(out, 'sigillo.json')), false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'errore.json'))).codice, r.errore);
});
for (const tipo of ['coda-raw', 'file-estraneo']) test('K3 alterazione durante il candidato: ' + tipo, async t => {
    const out = path.join(casa(t), 'caso'); let fatto = false;
    const io = discoFinto(e => {
        if (!fatto && e.operazione === 'linkSync' && e.file?.endsWith('esito.json')) {
            fatto = true; const file = path.join(out, tipo === 'coda-raw' ? 'raw/risposta.bin' : 'raw/estraneo.bin');
            fs.appendFileSync(file, 'X');
        } return false;
    });
    const r = await eseguiCaso(creaCaso(), { out, fsImpl: io });
    assert.equal(fatto, true); assert.equal(r.statoArchivio, 'incompleto'); assert.equal(r.esitoApplicabile, null);
    assert.equal(leggiStato({ dir: out }).statoArchivio, 'incompleto');
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'esito.json'))).esitoApplicabile, null);
});
test('K3 cassa sostituita con un link prima della chiusura: rifiuto senza seguirlo', async t => {
    const dir = casa(t), out = path.join(dir, 'caso'), fuori = path.join(dir, 'intatto'), c = creaCaso(); fs.writeFileSync(fuori, 'intatto');
    const r = await eseguiCaso(c, { out, trasportoFinto: async () => {
        fs.unlinkSync(path.join(out, 'cassa.json')); fs.symlinkSync(fuori, path.join(out, 'cassa.json')); return finto(c)();
    } });
    assert.equal(r.statoArchivio, 'incompleto'); assert.equal(r.esitoApplicabile, null);
    assert.equal(fs.readFileSync(fuori, 'utf8'), 'intatto'); assert.ok(fs.lstatSync(path.join(out, 'cassa.json')).isSymbolicLink());
});
test('T06 cartelle preesistenti e link: nessuna modifica o trasporto', async t => {
    const dir = casa(t), c = creaCaso();
    for (const stato of ['vuota', 'incompleta', 'conclusa', 'corrotta']) {
        const out = path.join(dir, stato);
        if (stato === 'conclusa' || stato === 'corrotta') await eseguiCaso(c, { out }); else fs.mkdirSync(out);
        if (stato === 'corrotta') fs.writeFileSync(path.join(out, 'esito.json'), '{}');
        const prima = fotografia(out);
        await assert.rejects(eseguiCaso(c, { out, trasportoFinto() { assert.fail('trasporto invocato'); } }));
        assert.deepEqual(fotografia(out), prima);
    }
    fs.symlinkSync(path.join(dir, 'vuota'), path.join(dir, 'link'));
    await assert.rejects(eseguiCaso(c, { out: path.join(dir, 'link', 'figlio') })); assert.equal(fs.existsSync(path.join(dir, 'vuota', 'figlio')), false);
});
test('T06 due processi concorrenti: un solo proprietario; CLI pubblica', async t => {
    const dir = casa(t), file = path.join(dir, 'caso.json'), out = path.join(dir, 'nuovo');
    fs.writeFileSync(file, JSON.stringify(creaCaso()));
    const args = [eseguibile, '--secco', '--caso', file, '--out', out];
    const risultati = await Promise.all([processo(args), processo(args)]);
    assert.deepEqual(risultati.map(r => r.code).sort(), [0, 1]);
    assert.equal(leggiStato({ dir: out }).esito.contatori.inviiFinti, 1);
});
for (const tipo of ['directory', 'file']) test('T06 uscita dentro repository: .git come ' + tipo, async t => {
    const dir = casa(t), git = path.join(dir, '.git'), figlio = path.join(dir, 'figlio');
    if (tipo === 'directory') fs.mkdirSync(git); else fs.writeFileSync(git, 'gitdir: /non-usato');
    fs.mkdirSync(figlio); const prima = fotografia(dir), out = path.join(figlio, 'nuovo');
    await assert.rejects(eseguiCaso(creaCaso(), { out, trasportoFinto() { assert.fail('trasporto invocato'); } }),
        { code: 'archivio-dentro-repository' });
    assert.deepEqual(fotografia(dir), prima); assert.equal(fs.existsSync(out), false);
});
test('T10 preflight delle fonti: discendenti e alias rifiutati prima delle scritture', t => {
    const dir = casa(t), fonte = path.join(dir, 'giro'), figlio = path.join(fonte, 'figlio');
    fs.mkdirSync(fonte); fs.mkdirSync(figlio); fs.symlinkSync(fonte, path.join(dir, 'alias'));
    const prima = fotografia(fonte);
    for (const out of [path.join(fonte, 'nuovo'), path.join(figlio, 'nuovo'), path.join(dir, 'alias', 'nuovo')])
        assert.throws(() => preparaUscitaPrivata(out, [fonte]));
    preparaUscitaPrivata(path.join(dir, 'giro-nuovo'), [fonte]);
    assert.equal(fs.statSync(path.join(dir, 'giro-nuovo')).isDirectory(), true);
    assert.deepEqual(fotografia(fonte), prima);
});
test('T06 lock di un altro proprietario: stop senza pubblicare', async t => {
    const out = path.join(casa(t), 'caso');
    const io = discoFinto(e => {
        if (e.operazione === 'linkSync' && e.file?.endsWith('caso.json')) fs.writeFileSync(path.join(out, 'run.lock'), '{"proprietario":"altro"}');
        return false;
    });
    const r = await eseguiCaso(creaCaso(), { out, fsImpl: io });
    assert.equal(r.statoArchivio, 'incompleto'); assert.equal(r.esitoApplicabile, null); assert.equal(r.contatori.inviiFinti, 0);
});
for (const fase of ['prima', 'durante', 'dopo']) test('T07 annullamento ' + fase, async t => {
    const out = path.join(casa(t), 'caso'), c = creaCaso(), ac = new AbortController();
    if (fase === 'prima') ac.abort();
    const r = await eseguiCaso(c, { out, signal: ac.signal, fsImpl: discoFinto(e => {
        if (fase === 'dopo' && e.operazione === 'linkSync' && e.file?.endsWith('adapter.json')) ac.abort(); return false;
    }), trasportoFinto: async () => ({ status: 200, body: (async function* () {
        yield Buffer.from(c.risposta.chunks[0], 'base64'); if (fase === 'durante') ac.abort();
        for (const b of c.risposta.chunks.slice(1)) yield Buffer.from(b, 'base64');
    })() }) });
    assert.equal(r.esitoApplicabile, null); const prima = fotografia(out); await microgiri(); assert.deepEqual(fotografia(out), prima);
    if (fase === 'prima') assert.equal(r.contatori.inviiFinti, 0);
    if (fase === 'dopo') {
        const candidato = JSON.parse(fs.readFileSync(path.join(out, 'esito.json')));
        assert.equal(candidato.esitoApplicabile, null); assert.equal(candidato.applicazioneCandidata, false);
    }
});
test('K4 abort durante la scrittura raw resta un annullamento, non una corruzione', async t => {
    const out = path.join(casa(t), 'caso'), ac = new AbortController();
    const io = discoFinto(e => { if (e.operazione === 'writeSync' && e.file?.endsWith('risposta.bin')) ac.abort(); return false; });
    const r = await eseguiCaso(creaCaso(), { out, fsImpl: io, signal: ac.signal });
    assert.equal(r.esitoApplicabile, null); assert.equal(r.errore, 'giro-non-piu-attivo');
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'errore.json'))).codice, r.errore);
});
for (const fase of ['apertura', 'chunk']) test('T07 scadenza e risposta tardiva non cooperativa: ' + fase, { timeout: 2000 }, async t => {
    const out = path.join(casa(t), 'caso'), c = creaCaso(), timer = timerFinto(); let risolvi;
    const attesa = new Promise(r => { risolvi = r; });
    const corpo = { [Symbol.asyncIterator]: () => ({ next: () => attesa, return: () => new Promise(() => {}) }) };
    const pending = eseguiCaso(c, { out, timer, trasportoFinto: () => fase === 'apertura' ? attesa : Promise.resolve({ status: 200, body: corpo }) });
    await microgiri(); timer.scatta(); const r = await pending, prima = fotografia(out);
    assert.equal(r.esitoApplicabile, null); assert.equal(r.risultato0142.cassaSimulata.accantonato, 1);
    risolvi(fase === 'apertura' ? { status: 200, body: corpo } : { done: false, value: Buffer.from(c.risposta.chunks[0], 'base64') });
    await microgiri(); assert.deepEqual(fotografia(out), prima); assert.equal(timer.attivi.size, 0);
});
test('T07 guardia falsa: zero invii e nessun risultato applicabile', async t => {
    const r = await eseguiCaso(creaCaso(), { out: path.join(casa(t), 'caso'), valido: () => false });
    assert.equal(r.contatori.inviiFinti, 0); assert.equal(r.esitoApplicabile, null);
});
for (const fase of ['abort', 'guardia', 'esito', 'fsync', 'unlink', 'dopo-rilascio'])
test('T05/T07 chiusura coerente anche su disco: ' + fase, async t => {
    const out = path.join(casa(t), 'caso'), ac = new AbortController();
    let sigillato = false, lettoLock = false, rilasciato = false, accessiDopo = 0, valido = true;
    const io = discoFinto(e => {
        if (rilasciato) { accessiDopo++; throw Error('I/O dopo il punto conclusivo'); }
        if (fase === 'esito' && e.operazione === 'linkSync' && e.file?.endsWith('esito.json')) ac.abort();
        if (e.operazione === 'linkSync' && e.file?.endsWith('sigillo.json')) {
            sigillato = true; if (fase === 'abort') ac.abort(); if (fase === 'guardia') valido = false;
        }
        if (sigillato && e.operazione === 'readFileSync') lettoLock = true;
        if (fase === 'fsync' && lettoLock && e.operazione === 'fsyncSync') return true;
        if (e.operazione === 'unlinkSync' && e.file?.endsWith('run.lock')) {
            if (fase === 'unlink') return true; rilasciato = true;
        }
        return false;
    });
    const r = await eseguiCaso(creaCaso(), { out, fsImpl: io, signal: ac.signal, valido: () => valido });
    assert.equal(accessiDopo, 0); const s = leggiStato({ dir: out });
    const stato = fase === 'dopo-rilascio' ? 'concluso' : 'incompleto';
    assert.equal(r.statoArchivio, stato); assert.equal(s.statoArchivio, stato);
    if (stato === 'incompleto') { assert.equal(r.esitoApplicabile, null); assert.equal(s.esito, undefined); }
});
test('T08 stato in sola lettura; corruzione e file estranei riconosciuti', async t => {
    const out = path.join(casa(t), 'caso'); await eseguiCaso(creaCaso(), { out }); const prima = fotografia(out);
    const mtimeGenitore = fs.statSync(path.dirname(out)).mtimeMs;
    const io = discoFinto(e => { assert.ok(!/^(write|mkdir|link|unlink|rename|fsync)/.test(e.operazione)); return false; });
    assert.equal(await cli(['--stato', '--out', out], { io, stampa() {}, errore() {} }), 0); assert.deepEqual(fotografia(out), prima);
    assert.equal(fs.statSync(path.dirname(out)).mtimeMs, mtimeGenitore);
    fs.writeFileSync(path.join(out, 'run.lock'), JSON.stringify({ pid: process.pid }));
    const bloccato = fotografia(out), messaggi = [];
    assert.equal(await cli(['--stato', '--out', out], { io, stampa: x => messaggi.push(x), errore() {} }), 1);
    assert.match(messaggi.join('\n'), /in corso oppure interrotta/); assert.deepEqual(fotografia(out), bloccato);
    fs.unlinkSync(path.join(out, 'run.lock'));
    fs.writeFileSync(path.join(out, 'intruso.json'), '{}'); assert.equal(leggiStato({ dir: out }).statoArchivio, 'corrotto');
    fs.unlinkSync(path.join(out, 'intruso.json')); fs.writeFileSync(path.join(out, 'cassa.json'), '{}');
    assert.equal(leggiStato({ dir: out }).statoArchivio, 'corrotto');
});
test('K6 archivio assente distinto da corrotto, senza crearlo', async t => {
    const dir = casa(t), out = path.join(dir, 'assente'), righe = [], prima = fotografia(dir);
    assert.throws(() => leggiStato({ dir: out }), { code: 'archivio-assente' });
    assert.equal(await cli(['--stato', '--out', out], { stampa: x => righe.push(x), errore: x => righe.push(x) }), 1);
    assert.match(righe.join('\n'), /Archivio assente/); assert.deepEqual(fotografia(dir), prima);
});
for (const segnale of ['SIGINT', 'SIGTERM']) test('A1 arresto della CLI vera: ' + segnale, { timeout: 5000 }, async t => {
    const dir = casa(t), out = path.join(dir, 'caso'), file = path.join(dir, 'input.json'), c = creaCaso();
    const raw = Buffer.concat(c.risposta.chunks.map(x => Buffer.from(x, 'base64')));
    c.risposta.chunks = Array.from({ length: Math.ceil(raw.length / 64) }, (_, i) => raw.subarray(i * 64, (i + 1) * 64).toString('base64'));
    fs.writeFileSync(file, JSON.stringify(c));
    const p = spawn(process.execPath, [eseguibile, '--secco', '--caso', file, '--out', out], { env: ambiente(), stdio: 'ignore' });
    t.after(() => { if (p.exitCode === null && p.signalCode === null) p.kill('SIGKILL'); });
    const fine = new Promise((resolve, reject) => { p.once('error', reject); p.once('close', (code, signal) => resolve({ code, signal })); });
    const inizio = Date.now();
    while (!fs.existsSync(path.join(out, 'iniziato.json')) && Date.now() - inizio < 1500 && p.exitCode === null) await pausa(5);
    assert.ok(fs.existsSync(path.join(out, 'iniziato.json'))); assert.equal(p.kill(segnale), true);
    const r = await fine, stato = leggiStato({ dir: out });
    assert.equal(r.signal, null); assert.equal(r.code, stato.statoArchivio === 'concluso' ? 0 : 1);
    assert.equal(stato.esito?.esitoApplicabile ?? null, null); assert.ok(Date.now() - inizio < 2500);
    const prima = fotografia(out); await pausa(25); assert.deepEqual(fotografia(out), prima);
});
test('T09 rete e credenziali non consultate, CLI autonoma in copia minima', async t => {
    const copia = casa(t), visti = new Set();
    function porta(file) {
        if (visti.has(file)) return; visti.add(file); const testo = fs.readFileSync(file, 'utf8');
        const dest = path.join(copia, path.relative(root, file)); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(file, dest);
        for (const m of testo.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) porta(path.resolve(path.dirname(file), m[1]));
    }
    porta(eseguibile); assert.ok(visti.size < 20);
    const guardia = path.join(copia, 'guardia.mjs');
    fs.writeFileSync(guardia, "import net from 'node:net'; import http from 'node:http'; import https from 'node:https';\n" +
        "const stop=()=>{throw Error('accesso vietato')}; globalThis.fetch=stop; net.connect=stop; net.createConnection=stop;\n" +
        "http.request=http.get=https.request=https.get=stop;\n" +
        "process.env=new Proxy(process.env,{get(o,k){if(/API_KEY|PRODUCT_ID|INFOMANIAK|GOOGLE/.test(String(k)))stop();return o[k]}});\n");
    const file = path.join(copia, 'caso.json'), out = path.join(copia, 'nuovo'); fs.writeFileSync(file, JSON.stringify(creaCaso()));
    const r = await processo(['--import', guardia, path.join(copia, path.relative(root, eseguibile)), '--secco', '--caso', file, '--out', out], copia);
    assert.equal(r.code, 0, r.stderr); assert.match(r.stdout, /nessuna chiamata ai modelli/); assert.equal(leggiStato({ dir: out }).statoArchivio, 'concluso');
});
const indicePrivato = process.env.MAPPAI_0145_INDICE_REPLAY, uscitaPrivata = process.env.MAPPAI_0145_OUT;
if (indicePrivato || uscitaPrivata) test('T10 dodici raw ufficiali attraverso lo stesso ingresso', async () => {
    assert.ok(indicePrivato && uscitaPrivata, 'Servono entrambe le variabili private');
    const indiceBytes = fs.readFileSync(indicePrivato);
    assert.equal(sha(indiceBytes), '11f180bf1d528b08865648be662ec799c46fc45e363e74d535c3c1bfc19b79a1');
    const config = JSON.parse(indiceBytes), { caricaGiro } = require('../tools/prova-per-costruzione/adapters/replay-offline.mjs');
    const rapporto0142 = path.resolve(path.dirname(indicePrivato), '../router-0142-evidenze-giro2/replay-12-integrato/RAPPORTO.json');
    assert.equal(sha(fs.readFileSync(rapporto0142)), 'd1da318ad97744b928702518211b2ab6d783528ec7e76f3bed746103ed7a767f');
    const giri = config.giri.map(g => ({ ...g, ...caricaGiro(g.directory, g.giroSha256) }));
    assert.equal(giri.reduce((n, g) => n + g.fixture.length, 0), 12); assert.equal(fs.existsSync(uscitaPrivata), false);
    preparaUscitaPrivata(uscitaPrivata, giri.map(g => g.dir).concat(path.dirname(indicePrivato), path.dirname(rapporto0142)));
    const risultati = [];
    for (const g of giri) for (const f of g.fixture) {
        const c = creaCaso(f.sonda.modello);
        c.id = f.sonda.id; c.origine = 'raw-storico'; c.contesto = f.sonda.contesto; c.profilo = g.profilo; c.richiesta.payload = f.sonda.payload;
        c.risposta = { status: f.status, chunks: f.chunks.map(b => b.toString('base64')), provenienza: {
            giro: g.id, tentativo: f.sonda.id, giroSha256: g.giroSha256, rawSha256: sha(f.raw), costoStoricoCHF: f.ufficiale.costoCHF } };
        const out = path.join(uscitaPrivata, g.id + '-' + f.sonda.id), r = await eseguiCaso(c, { out });
        assert.equal(r.statoArchivio, 'concluso'); assert.deepEqual(r.risultato0142, await diretto(c));
        assert.deepEqual(r.risultato0142.archivio[0].requestNative, f.sonda.richiestaNativa);
        assert.deepEqual(r.risultato0142.archivio[0].stream.pezziRaw, c.risposta.chunks);
        assert.deepEqual(fs.readFileSync(path.join(out, 'raw/risposta.bin')), f.raw); assert.deepEqual(leggiStato({ dir: out }).esito, r);
        risultati.push({ giro: g.id, id: f.sonda.id, rawSha256: sha(f.raw), equivalenteIntero: true, nuoveChiamate: 0 });
    }
    for (const g of giri) assert.deepEqual(caricaGiro(g.dir, g.giroSha256).impronte, g.impronte);
    fs.writeFileSync(path.join(uscitaPrivata, 'RAPPORTO.json'), JSON.stringify({ confronti: risultati.length, nuoveChiamate: 0, spesaNuovaCHF: 0, risultati }, null, 2), { flag: 'wx' });
    assert.equal(risultati.length, 12);
});
else console.log('# T10 privata non richiesta: i 12 raw ufficiali non sono conteggiati in questa esecuzione.');
