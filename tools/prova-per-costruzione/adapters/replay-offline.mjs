// Replay locale separato. I moduli storici sono codice fidato, indicato e sigillato dal chiamante.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { creaAdapterInfomaniakStream, VERSIONE_ADAPTER } from './infomaniak-stream.mjs';
import { eseguiOffline } from './collegamento-offline.mjs';
import { nuovaCassa } from '../cassa.mjs';
import { PROFILO_RIGOROSO, verificaProfilo } from './metadati-infomaniak.mjs';
const sha = b => createHash('sha256').update(b).digest('hex');
const leggi = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const dentro = (file, dir) => file === dir || file.startsWith(dir + path.sep);
function fileLocale(dir, nome) {
    assert.equal(typeof nome, 'string');
    const file = path.resolve(dir, nome);
    assert.ok(dentro(file, dir) && file !== dir, 'Percorso fuori dal giro');
    assert.equal(fs.lstatSync(file).isSymbolicLink(), false, 'Link non ammesso nei dati');
    assert.ok(dentro(fs.realpathSync(file), dir), 'Percorso risolto fuori dal giro');
    return file;
}
export function caricaGiro(directory, improntaGiro) {
    const dir = fs.realpathSync(directory), fileGiro = fileLocale(dir, 'giro.json');
    assert.equal(sha(fs.readFileSync(fileGiro)), improntaGiro, 'Impronta giro diversa');
    const giro = leggi(fileGiro);
    assert.equal(giro.stato, 'concluso'); assert.equal(fs.existsSync(path.join(dir, 'run.lock')), false);
    assert.ok(giro.sigillo && Object.keys(giro.sigillo).length);
    const impronte = { 'giro.json': improntaGiro, ...giro.sigillo };
    for (const [nome, hash] of Object.entries(impronte)) assert.equal(sha(fs.readFileSync(fileLocale(dir, nome))), hash, nome);
    const entries = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
    assert.ok(entries.every(e => !e.isSymbolicLink()), 'Link nell’inventario');
    const files = entries.filter(e => e.isFile()).map(e => path.relative(dir, path.join(e.parentPath, e.name))).sort();
    assert.deepEqual(files, Object.keys(impronte).sort(), 'Inventario non sigillato');
    assert.deepEqual(giro.rapporto, leggi(fileLocale(dir, 'rapporto.json')));
    const manifestFile = fileLocale(dir, 'manifest.json');
    // Il runner storico sigilla il file e identifica il manifest anche come JSON compatto.
    assert.equal(sha(JSON.stringify(leggi(manifestFile))), giro.manifestSha256, 'Manifest diverso');
    const manifest = leggi(manifestFile), ids = new Set();
    assert.ok(Array.isArray(manifest.richieste) && manifest.richieste.length);
    const fixture = manifest.richieste.map(sonda => {
        assert.match(sonda.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/); assert.ok(!ids.has(sonda.id)); ids.add(sonda.id);
        const ufficiale = leggi(fileLocale(dir, 'tentativo-' + sonda.id + '-esito.json'));
        const raw = fs.readFileSync(fileLocale(dir, ufficiale.raw.file));
        const righe = fs.readFileSync(fileLocale(dir, ufficiale.raw.indice), 'utf8').trim().split('\n').map(JSON.parse);
        let offset = 0;
        const chunks = righe.map((r, i) => {
            assert.equal(r.pezzo, i + 1); assert.equal(r.offset, offset); assert.equal(r.prefisso, false);
            assert.ok(Number.isSafeInteger(r.bytes) && r.bytes >= 0);
            offset += r.bytes; assert.ok(offset <= raw.length);
            return raw.subarray(r.offset, offset);
        });
        assert.equal(offset, raw.length); assert.equal(sha(raw), ufficiale.raw.sha256);
        assert.equal(raw.length, ufficiale.raw.bytes); assert.equal(chunks.length, ufficiale.raw.pezzi);
        assert.equal(ufficiale.raw.integro, true); assert.equal(ufficiale.raw.limite, false);
        return { sonda, ufficiale, raw, chunks, status: leggi(fileLocale(dir, 'tentativo-' + sonda.id + '-http.json')).status };
    });
    return { dir, giro, impronte, fixture };
}
// Nei 12 raw (nessun rifiuto, ragionamento zero): due versioni aggiornate e una diagnosi aggiunta.
// Non si eliminano campi dal confronto e non si accettano versioni storiche arbitrarie.
function versione0142(risposta) {
    const r = structuredClone(risposta);
    assert.equal(r._giudiceJSON.versioneAdapter, 'infomaniak-giudice-json-stream-offline@2');
    assert.equal(r._streamInfomaniak.versione, 'infomaniak-giudice-json-stream-offline@2');
    r._giudiceJSON.versioneAdapter = VERSIONE_ADAPTER;
    r._streamInfomaniak.versione = VERSIONE_ADAPTER;
    assert.equal(r._giudiceJSON.metadati.finishReason, 'stop');
    assert.notEqual(r._giudiceJSON.metadati.refusal.stato, 'rifiuto-osservato');
    assert.equal(r.usageMetadata.thoughtsTokenCount, 0);
    r._giudiceJSON.diagnosticaFine = {categoria: 'regolare', motivoRicevuto: 'stop'};
    return r;
}
function differenze(a, b, prefisso = '') {
    if (JSON.stringify(a) === JSON.stringify(b)) return [];
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b))
        return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => differenze(a[k], b[k], prefisso + '/' + k));
    return [prefisso];
}
export async function eseguiReplay({ indice, uscita }) {
    const fileIndice = fs.realpathSync(indice), config = leggi(fileIndice);
    assert.equal(config.versione, 1); assert.ok(Number.isSafeInteger(config.attese) && config.attese > 0);
    assert.ok(Array.isArray(config.giri) && config.giri.length);
    const output = path.join(fs.realpathSync(path.dirname(path.resolve(uscita))), path.basename(uscita));
    assert.equal(fs.existsSync(output), false, 'Uscita già esistente: nessuna sovrascrittura');
    const giri = config.giri.map(g => {
        assert.match(g.id, /^[a-z0-9-]+$/);
        const dati = caricaGiro(g.directory, g.giroSha256);
        assert.ok(!dentro(output, dati.dir), 'Uscita dentro sorgenti');
        verificaProfilo(g.profilo);
        assert.equal(g.profilo, dati.giro.profilo ?? PROFILO_RIGOROSO, 'Profilo diverso dal giro ufficiale');
        return { ...g, ...dati };
    });
    assert.equal(new Set(giri.map(g => g.id)).size, giri.length);
    assert.equal(new Set(giri.map(g => g.dir)).size, giri.length);
    assert.equal(giri.reduce((n, g) => n + g.fixture.length, 0), config.attese);
    // Le dipendenze dei moduli storici vanno tutte elencate nell’indice locale.
    for (const [file, hash] of Object.entries(config.moduliSha256 ?? {})) assert.equal(sha(fs.readFileSync(file)), hash, file);
    for (const file of new Set(giri.flatMap(g => [g.moduloOriginale, g.moduloAdottato]))) {
        assert.equal(path.isAbsolute(file), true); assert.ok(Object.hasOwn(config.moduliSha256, file), 'Modulo storico non sigillato');
        assert.ok(!dentro(output, path.dirname(fs.realpathSync(file))), 'Uscita dentro moduli storici');
    }
    const risultati = [];
    for (const g of giri) {
        const originale = await import(pathToFileURL(g.moduloOriginale));
        const adottato = await import(pathToFileURL(g.moduloAdottato));
        for (const f of g.fixture) {
            let inviiFinti = 0;
            const trasporto = async native => {
                inviiFinti++; assert.deepEqual(native, f.sonda.richiestaNativa);
                return { status: f.status, body: (async function* () { for (const b of f.chunks) yield Buffer.from(b); })() };
            };
            const richiesta = { provider: 'infomaniak', model: f.sonda.modello, fase: 'giudice',
                payload: f.sonda.payload, opzioniPonte: {}, dati: null };
            const args = { contesto: f.sonda.contesto, trasporto, profilo: g.profilo };
            const storico = originale.creaAdapterInfomaniakStream(args), riferimento = adottato.creaAdapterInfomaniakStream(args);
            const vecchia = await storico.spedisci(richiesta), base = await riferimento.spedisci(richiesta);
            assert.deepEqual(vecchia, f.ufficiale.esitoRouter.risposta, 'Il modulo originale non riproduce la risposta salvata');
            assert.deepEqual(storico.validaCompletamento(vecchia), f.ufficiale.esitoRouter.completamento);
            const adapter = creaAdapterInfomaniakStream(args), portata = await adapter.spedisci(richiesta);
            assert.deepEqual(portata, versione0142(base), 'Differenza non prevista dal giro di correzioni 0142');
            assert.deepEqual(adapter.archivio(), riferimento.archivio().map(record => ({...record,
                stream: {...record.stream, versione: VERSIONE_ADAPTER}, risposta: versione0142(record.risposta)})));
            assert.deepEqual(adapter.validaCompletamento(portata), riferimento.validaCompletamento(base));
            const cassa = nuovaCassa({ tetto: 1 });
            const out = await eseguiOffline({ acceso: true, richiesta,
                identita: { provider: 'infomaniak', model: f.sonda.modello, fase: 'giudice' }, ...args,
                simulazione: { confermata: true, cassa, massimoCosto: () => 1, costoRisposta: () => 0,
                    maxCosto: 1, listino: { valuta: 'CHF', versione: 'replay@1', data: '2026-11-09',
                        convenzione: 'SIMULAZIONE: massimo 1, costo 0; nessuna nuova spesa' } } });
            assert.equal(inviiFinti, 4); assert.deepEqual(out.archivio, adapter.archivio());
            assert.deepEqual(out.esitoRouter.risposta, portata);
            assert.deepEqual(out.esitoRouter.completamento, adapter.validaCompletamento(portata));
            assert.deepEqual(Buffer.from(portata._streamInfomaniak.rawBase64, 'base64'), f.raw);
            assert.deepEqual(portata._streamInfomaniak.pezziRaw, f.chunks.map(b => b.toString('base64')));
            for (const k of ['requestNative', 'raw', 'rawRicostruito', 'testoFinale', 'usageOriginale', 'usagePresente', 'diagnosticaUso', 'validazione'])
                assert.deepEqual(portata._giudiceJSON[k], vecchia._giudiceJSON[k], k);
            assert.deepEqual(portata.usageMetadata, vecchia.usageMetadata); assert.deepEqual(portata.candidates, vecchia.candidates);
            assert.deepEqual(adapter.validaCompletamento(portata).copertura, storico.validaCompletamento(vecchia).copertura);
            assert.equal(adapter.validaCompletamento(portata).stato, storico.validaCompletamento(vecchia).stato);
            // La v1 usava una sentinella; la v2 già approvata distingue osservazioni e politica.
            if (vecchia._giudiceJSON.versioneAdapter.endsWith('@1')) {
                assert.equal(g.profilo, PROFILO_RIGOROSO);
                assert.equal(vecchia._giudiceJSON.metadati.refusal, 'stato-assente');
                assert.deepEqual(portata._giudiceJSON.metadati.refusal, { stato: 'non-osservato', osservazioni: [], anomalie: [] });
                for (const k of ['provider', 'modello', 'finishReason', 'truncated', 'toolCalls'])
                    assert.deepEqual(portata._giudiceJSON.metadati[k], vecchia._giudiceJSON.metadati[k]);
                assert.equal(portata._giudiceJSON.validazione, null);
                assert.deepEqual(portata._giudiceJSON.errori, ['refusal-non-osservato-profilo-rigoroso']);
            } else assert.deepEqual(portata, versione0142(vecchia));
            risultati.push({ giro: g.id, id: f.sonda.id, profilo: g.profilo, rawSha256: sha(f.raw), pezzi: f.chunks.length,
                inviiFinti, nuoveChiamate: 0, riferimentoOriginaleEAdottatoCoincidono: g.moduloOriginale === g.moduloAdottato,
                naturaConfrontoStorico: g.moduloOriginale === g.moduloAdottato ? 'ripetibilita-stesso-modulo' : 'due-versioni-storiche',
                confrontoModuloAdottato: 'intero-con-due-versioni-e-diagnostica-fine', confrontoOriginaleSalvato: 'identico-intero',
                differenzeRispettoOriginale: differenze(vecchia, portata), differenzeRispettoAdottato: differenze(base, portata),
                motivoOriginale: storico.validaCompletamento(vecchia).motivo, motivoAdottato: adapter.validaCompletamento(portata).motivo,
                completamento: out.esitoRouter.completamento, costoStoricoCHF: f.ufficiale.costoCHF, output: out });
        }
    }
    // Ricontrollo dopo tutte le letture, prima di creare l’unica directory scrivibile.
    for (const g of giri) assert.deepEqual(caricaGiro(g.dir, g.giroSha256).impronte, g.impronte);
    for (const [file, hash] of Object.entries(config.moduliSha256)) assert.equal(sha(fs.readFileSync(file)), hash);
    fs.mkdirSync(output, { mode: 0o700 });
    for (const r of risultati) fs.writeFileSync(path.join(output, r.giro + '-' + r.id + '.json'), JSON.stringify(r, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    const rapporto = { versione: 'replay-adapter-0142@2', indiceSha256: sha(fs.readFileSync(fileIndice)), confronti: risultati.length,
        nuoveChiamate: 0, spesaNuovaCHF: 0, risultati: risultati.map(({ output: _output, ...sintesi }) => sintesi) };
    fs.writeFileSync(path.join(output, 'RAPPORTO.json'), JSON.stringify(rapporto, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    return rapporto;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [, , flag, indice, uscita, ...extra] = process.argv;
    if (flag !== '--indice' || !indice || !uscita || extra.length) {
        console.error('Uso: node replay-offline.mjs --indice indice-locale.json directory-nuova'); process.exitCode = 1;
    } else eseguiReplay({ indice, uscita }).then(r => console.log(JSON.stringify({ confronti: r.confronti, nuoveChiamate: 0, spesaNuovaCHF: 0 })))
        .catch(e => { console.error('Replay non riuscito: ' + e.message); process.exitCode = 1; });
}
