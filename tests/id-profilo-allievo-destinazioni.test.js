'use strict';
// ADR 0040. Moduli renderer veri, archivio e scelta dell'anno simulati.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('../public/js/mappai-files-core.js');
const RC = require('../public/js/mappai-riassegna-copia-core.js');

const ada = { nickname: 'Ada', profiloId: '11111111-1111-4111-8111-111111111111', nomeProgettiPreId: 'A' };
const leo = { nickname: 'Leo', profiloId: '22222222-2222-4222-8222-222222222222' };
const anno = '2026-2027', materia = 'Scienze', titolo = 'Acqua';
const origine = { projectId: 'proj_1790000000001', fullPath: '/R/Progetti/2025-2026/Individuale',
    progetto: F.datiProgetto({ titolo, materia, anno: '2025-2026', allievo: leo.nickname, profiloId: leo.profiloId }) };

function banco() {
    const radice = { projectsBaseDir: '/R/Progetti', mapsBaseDir: '/R/Progetti' };
    const traccia = [], attivazioni = [], messaggi = [];
    const stato = { allProfiles: [ada, leo], userProfile: ada, db: { nodes: [{ id: 'r' }] },
        rootNodeLabel: titolo, generationDiscipline: materia };
    const classi = {
        list: () => [], students: () => stato.allProfiles, getActive: () => null,
        activeStudentName: () => stato.userProfile.nickname, activeStudentId: () => stato.userProfile.profiloId,
        profiloPerId(id) {
            const unici = stato.allProfiles.filter(p => p.profiloId === id);
            return unici.length === 1 ? unici[0] : null;
        },
        profiloProgetto(p) { return this.profiloPerId(p.profiloId); },
        setActiveStudent(p) { stato.userProfile = p; },
        attivaProfiloProgetto(p) { attivazioni.push(p); }
    };
    const api = {
        filesRootGet: async () => radice,
        getAllVaults: async () => [origine],
        importVaultInfo: async () => ({ ...radice, ok: true, haIndice: true, indice: origine }),
        importVaultCopy: async d => { traccia.push(d); return { ok: true, folderPath: '/R/copia' }; },
        vaultCopy: async d => { traccia.push(d); return { ok: true, folderPath: '/R/copia' }; },
        vaultRelocate: async d => { traccia.push(d); return { success: true, fullPath: '/R/copia' }; },
        readVaultFile: async ({ relPath }) => ({ ok: false, error: relPath === 'index.yaml' ? 'vault inesistente' : 'file inesistente' }),
        saveVault: async d => { traccia.push(d.mapData); return { success: true }; },
        vaultMaterialsList: async () => ({ ok: true, files: [] })
    };
    const modale = {
        chiedi: async () => anno,
        conferma: async () => true,
        open: async schema => ({
            azione: schema.azioni.at(-1).id, valori: { titolo, materia, chi: 'a:' + ada.profiloId }
        })
    };
    const w = { appState: stato, addEventListener() {}, localStorage: { getItem: () => null },
        console: { warn() {}, log() {}, error() {} }, document: { getElementById: () => null },
        showToast: m => messaggi.push(m), serializeTutorState: () => null, tutorState: null,
        MappAIClasses: classi, MappAITeacherProfile: { disciplineList: () => [materia] }, MappAIModal: modale,
        MappAIFilesCore: F, MappAIRiassegnaCopiaCore: RC, electronAPI: api };
    w.window = w;
    vm.createContext(w);
    for (const f of ['nome-cartella-core', 'import-vault-core', 'import-vault', 'riassegna-copia', 'vault-io', 'material-pipeline']) {
        const nome = path.join(__dirname, '../public/js/mappai-' + f + '.js');
        vm.runInContext(fs.readFileSync(nome, 'utf8'), w, { filename: nome });
    }
    return { w, modale, stato, traccia, attivazioni, messaggi };
}

test('opzioni e recenti distinguono omonimi, rifiutano un ID ambiguo e non ereditano il profilo verso una classe', () => {
    const omonima = { ...leo, nickname: ada.nickname };
    const opzioni = RC.scelteChi([{ id: 'c1', name: '1A' }], [ada, omonima]);
    const scelta = RC.sceltaDa('a:' + omonima.profiloId, opzioni);
    const riga = RC.rigaRiassegnata({}, RC.destinazione(scelta, materia), scelta);
    assert.equal(riga.profiloId, leo.profiloId);
    assert.equal(riga.studentDir, ada.nickname);
    const classe = RC.rigaRiassegnata(riga, RC.destinazione(opzioni[0], materia), opzioni[0]);
    assert.equal('profiloId' in classe || 'studentDir' in classe, false);
    assert.equal(RC.sceltaDa(scelta.valore, [...opzioni, scelta]), null);
});

for (const modo of ['mappa', 'lettura', 'pipeline']) {
    test(modo + ' conserva il profilo di partenza se cambia l’allievo durante la creazione', async () => {
        const { w, modale, stato, traccia, messaggi } = banco();
        modale.chiedi = async () => { stato.userProfile = leo; return anno; };
        if (modo === 'mappa') await w.ensureProjectVault();
        if (modo === 'lettura') await w.createReadingVault({ projectId: 'proj_1790000000002', title: titolo,
            language: 'it', assertCurrent: () => true });
        if (modo === 'pipeline') {
            w.getSystemKey = () => 'simulata';
            w.startGeneration = async () => { stato.userProfile = leo; return true; };
            w.MappAIPipelineCore = { validateMapResult: () => ({ ok: true }) };
            // Ci interessa solo il primo salvataggio, prima dei generatori di materiali.
            w.electronAPI.saveVault = async d => { traccia.push(d.mapData); return { success: false }; };
            await w.MappAIPipeline.run({});
        }
        assert.equal(traccia.length, 1, messaggi.join(' '));
        assert.equal(traccia[0].progetto.profiloId, ada.profiloId);
        assert.equal(traccia[0].userProfile.profiloId, ada.profiloId);
        assert.equal('nomeProgettiPreId' in traccia[0].userProfile, false);
    });
}

for (const modo of ['importa', 'copia', 'riassegna']) {
    const esegui = w => modo === 'importa' ? w.MappAIImportVault.importa('/esterno')
        : w.MappAIRiassegnaCopia.apri(modo, { ...origine, vaultPath: origine.fullPath });
    test(modo + ' usa il profilo scelto, anche con una sorgente e un contesto attivo differenti', async () => {
        const { w, stato, traccia, messaggi } = banco();
        stato.userProfile = leo;
        await esegui(w);
        assert.equal(traccia.length, 1, messaggi.join(' '));
        assert.equal(traccia[0].progetto.profiloId, ada.profiloId);
        assert.equal(traccia[0].dichiara.userProfile.profiloId, ada.profiloId);
        assert.equal('nomeProgettiPreId' in traccia[0].dichiara.userProfile, false);
        assert.equal(traccia[0].progetto.destinatario, ada.nickname);
        assert.equal(traccia[0].nome.includes(ada.nickname), false);
        if (modo !== 'importa') assert.equal(stato.userProfile.profiloId, ada.profiloId);
    });
    test(modo + ' non trasferisce nulla a un nuovo omonimo comparso durante la conferma', async () => {
        const { w, stato, traccia, modale, messaggi } = banco();
        modale.conferma = async () => { stato.allProfiles = [{ ...leo, nickname: ada.nickname }]; return true; };
        await esegui(w);
        assert.equal(traccia.length, 0);
        assert.match(messaggi.join(' '), /profilo allievo/);
    });
}

test('ripresa di una vecchia copia per classe o generica senza le note personali della sorgente', async () => {
    const { w, stato } = banco();
    stato.userProfile = {};
    const vaultPath = '/R/copia', classe = { id:'c', name:'2A', year:anno };
    const congelate = [];
    w.MappAIClasses.get = () => classe;
    w.MappAITune = { congela(s) { congelate.push(s); return s || {}; } };
    async function riprendi(dest, nome, classId) {
        const progetto = F.datiProgetto({ anno, titolo, classe:dest });
        w.StorageManager = { idInCartella: { percorso:vaultPath, progetto } };
        await w.MappAIPipeline.run({ classId, tuningContext:{ nome, pieno:'Nota', livello:'', disc:materia } },
            { vaultPath, only:['B'] });
    }
    await riprendi(classe, 'Ada', 'c');
    await riprendi(null, 'Ada');
    await riprendi(classe, '2A', 'diversa');
    await riprendi(classe, '2A', 'c');
    assert.deepEqual(congelate.map(s => s?.nome), [undefined, undefined, undefined, '2A']);
});

test('la ripresa di una copia conserva solo la taratura del titolare verificato, anche se è stato rinominato', async () => {
    const { w, stato, messaggi } = banco();
    const vaultPath = '/R/copia', progetto = { ...origine.progetto, profiloId: ada.profiloId };
    w.StorageManager = { idInCartella: { percorso: vaultPath, progetto } };
    const congelate = [];
    w.MappAITune = { congela(s) { congelate.push(s); return s || {}; } };
    // Senza chiave il giro si ferma prima della generazione.
    const riprendi = profiloId => w.MappAIPipeline.run(
        { tuningContext: { nome: 'Nome storico', profiloId } }, { vaultPath, only: ['B'] });
    await riprendi(leo.profiloId);
    await riprendi(ada.profiloId);
    assert.equal(congelate[0], undefined);
    assert.equal(congelate[1].profiloId, ada.profiloId);
    stato.userProfile = leo;
    await riprendi(leo.profiloId);
    assert.equal(congelate.length, 2);
    assert.match(messaggi.at(-1), /profilo allievo/);
});

test('il raccordo dei progetti storici resta nella scheda locale anche durante il salvataggio della mappa', () => {
    const { w, stato } = banco();
    const scheda = w.buildVaultMapData().userProfile;
    assert.equal(scheda.profiloId, ada.profiloId);
    assert.equal('nomeProgettiPreId' in scheda, false);
    assert.equal(stato.userProfile.nomeProgettiPreId, 'A');
});

test('la destinazione individuale annuale rifiuta ID assente o non univoco', async () => {
    const { w, stato } = banco();
    const dati = { titolo, materia, allievo: ada.nickname };
    await assert.rejects(w.destinazioneProgetto({}, dati), /profilo allievo/);
    stato.allProfiles.push({ ...ada });
    await assert.rejects(w.destinazioneProgetto({}, { ...dati, profiloId: ada.profiloId }), /profilo allievo/);
});

test('aprendo una chat annuale si adotta il progetto e si attiva il profilo solo dopo i controlli', async () => {
    const { w, attivazioni } = banco();
    const dati = { ...origine, extractionMode: 'materiali-chat', userProfile: ada };
    w.StorageManager = { adottaVault: async () => 'errato' };
    w.MappAIElaboraConsole = { open: async () => true };
    const apri = () => w.MappAIChatMaterialiVault.apriVault(origine.fullPath, dati);
    await assert.rejects(apri(), /identità/);
    assert.equal(attivazioni.length, 0);
    w.StorageManager.adottaVault = function (percorso, stato, opts) {
        this.idInCartella = { percorso, progetto: opts.progetto };
        return opts.idCartella;
    };
    assert.equal(await apri(), true);
    assert.equal(w.StorageManager.idInCartella.progetto.profiloId, leo.profiloId);
    assert.equal(attivazioni[0].profiloId, leo.profiloId);
});
