/*
 * MappAI — ponte contextBridge fra renderer e main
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
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    apriScannerCartoncini: quiz => ipcRenderer.invoke('apri-scanner-cartoncini', quiz),
    raccolteCartoncini: () => ipcRenderer.invoke('cartoncini-elenco'),
    risultatiCartoncini: id => ipcRenderer.invoke('cartoncini-raccolta', id),
    riprendiCartoncini: (id, font) => ipcRenderer.invoke('cartoncini-riprendi', id, font),
    paletteCartonciniPubblica: colori => ipcRenderer.send('cartoncini-palette-console', colori),
    paletteCartonciniRileggi: ricevi => ipcRenderer.on('cartoncini-palette-rileggi', () => ricevi()),
    paletteCartonciniSalvata: ricevi => ipcRenderer.on('cartoncini-palette-salvata', (_e, colori) => ricevi(colori)),
    proiettaCartoncini: ricevi => ipcRenderer.on('cartoncini-proietta-classe', (_e, id, vista) => ricevi(id, vista)),
    regiaCartoncini: ricevi => ipcRenderer.on('cartoncini-regia', (_e, id, vista) => ricevi(id, vista)),
    generateGemini: (data) => ipcRenderer.invoke('generate-gemini', data),
    /* 0091: la guardia del silenzio sulla chiamata (main.js, callInfomaniakChat)
       è accesa di default; localStorage.mappai_infomaniak_guardia = '0' la toglie */
    generateInfomaniak: (data) => ipcRenderer.invoke('generate-infomaniak', Object.assign({}, data, {
        guardia: (function () { try { return localStorage.getItem('mappai_infomaniak_guardia') !== '0'; } catch (e) { return true; } })()
    })),
    generateEmbeddingsInfomaniak: (data) => ipcRenderer.invoke('generate-embeddings-infomaniak', data),
    rerankInfomaniak: (data) => ipcRenderer.invoke('rerank-infomaniak', data),
    generateEmbeddingsGoogle: (data) => ipcRenderer.invoke('generate-embeddings-google', data),
    listModels: (data) => ipcRenderer.invoke('list-models', data),
    listInfomaniakModels: (data) => ipcRenderer.invoke('list-infomaniak-models', data),
    saveMapJSON: (mapData) => ipcRenderer.invoke('save-map-json', mapData),
    savePipelineArtifact: (data) => ipcRenderer.invoke('save-pipeline-artifact', data),
    openPipelineFolder: (data) => ipcRenderer.invoke('open-pipeline-folder', data),
    openSaveFolder: () => ipcRenderer.invoke('open-save-folder'),
    // Organizzazione file (010)
    filesRootGet: () => ipcRenderer.invoke('files-root-get'),
    destinazioneProgetto: data => ipcRenderer.invoke('destinazione-progetto', data),
    associaProgettiAllievi: proposte => ipcRenderer.invoke('associa-progetti-allievi', proposte),
    filesRootChoose: () => ipcRenderer.invoke('files-root-choose'),
    filesMigratePreview: () => ipcRenderer.invoke('files-migrate-preview'),
    filesSetup: (opts) => ipcRenderer.invoke('files-setup', opts),
    strutturaStato: () => ipcRenderer.invoke('struttura-stato'),                    // 0104: struttura, interruttore, registro
    strutturaTornaIndietro: () => ipcRenderer.invoke('struttura-torna-indietro'),   // 0104: «Torna alla struttura di prima»
    strutturaRiprova: () => ipcRenderer.invoke('struttura-riprova'),               // 0104: riorganizza al prossimo avvio
    filesOpenRoot: () => ipcRenderer.invoke('files-open-root'),
    studySessionsList: () => ipcRenderer.invoke('study-sessions-list'),
    // Registro consumi AI
    usageLogAppend: (rec) => ipcRenderer.invoke('usage-log-append', rec),
    usageLogRead: () => ipcRenderer.invoke('usage-log-read'),
    /* Cache su disco dei clip della voce naturale: una registrazione fermata
       dalla quota giornaliera riprende domani senza ripagare i blocchi già
       letti. Sta in userData, non nel vault: è lavoro in corso. */
    ttsCacheHas: (o) => ipcRenderer.invoke('tts-cache-has', o),
    ttsCacheGet: (o) => ipcRenderer.invoke('tts-cache-get', o),
    ttsCachePut: (o) => ipcRenderer.invoke('tts-cache-put', o),
    ttsCacheClear: (o) => ipcRenderer.invoke('tts-cache-clear', o),
    usageOpenFolder: () => ipcRenderer.invoke('usage-open-folder'),
    // Registro locale degli errori (niente esce da solo: lo legge la Cabina)
    errorLogAppend: (rec) => ipcRenderer.invoke('error-log-append', rec),
    errorLogRead: (limite) => ipcRenderer.invoke('error-log-read', limite),
    errorLogClear: () => ipcRenderer.invoke('error-log-clear'),
    errorOpenFolder: () => ipcRenderer.invoke('error-open-folder'),
    // ⌘Q salva prima di uscire (15/8): il main trattiene l'uscita e chiede;
    // il renderer salva e risponde. Il tetto di 3s sta nel main.
    onSalvaPrimaDiUscire: (cb) => ipcRenderer.on('salva-prima-di-uscire', cb),
    /* La rete di sicurezza del vault parla da sé (12/9): l'avviso NON può
       dipendere da quale dei nove punti ha chiamato `saveVault` — il salvataggio
       che l'11 settembre ha fatto il danno era un autosalvataggio, non un gesto
       del docente. Il main lo manda, il renderer lo mostra e basta. */
    onIstantaneaVault: (cb) => ipcRenderer.on('istantanea-vault', (_e, d) => cb(d)),
    salvataggioUscitaFatto: () => ipcRenderer.send('salvataggio-uscita-fatto'),
    studyReportOpen: (filePath) => ipcRenderer.invoke('study-report-open', filePath),
    uploadFileGemini: (data) => ipcRenderer.invoke('upload-file-gemini', data),
    getPathForFile: (file) => webUtils.getPathForFile(file),
    parseDocx: (filePath) => ipcRenderer.invoke('parse-docx', filePath),
    pickFile: () => ipcRenderer.invoke('pick-file'),
    getMachineId: () => ipcRenderer.invoke('get-machine-id'),
    saveChatTranscript: (data) => ipcRenderer.invoke('save-chat-transcript', data),
    saveQuizTextResponse: (data) => ipcRenderer.invoke('save-quiz-text-response', data),
    saveStudyRecord: (data) => ipcRenderer.invoke('save-study-record', data),
    /* `savePDFToVault` tolto il 25/9: nessuno lo chiamava, e `save-pdf-to-vault`
       scrive dove dicono `vaultPath` e un `fileName` con `../`. Per il vault c'è
       `saveVaultFile`, che passa da `sanitizeVaultRelPath`. */
    // Pipeline «Genera materiali» (011)
    htmlToPdf: (data) => ipcRenderer.invoke('html-to-pdf', data),
    /* `potaVarianti` (7/9): le varianti dello stesso materiale in un altro carattere
       vanno nel Cestino quando se ne scrive una nuova; kill-switch `mappai_pota_varianti='0'` */
    saveVaultFile: (data) => ipcRenderer.invoke('save-vault-file', Object.assign({
        potaVarianti: (function () { try { return localStorage.getItem('mappai_pota_varianti') !== '0'; } catch (e) { return true; } })()
    }, data || {})),
    readVaultFile: (data) => ipcRenderer.invoke('read-vault-file', data),
    // sposta nel Cestino un file dentro un vault (materiali di INSEGNA)
    deleteVaultFile: (data) => ipcRenderer.invoke('delete-vault-file', data),
    /* Scarica una copia di un materiale chiedendo nome e posizione (dialogo di
       sistema). Torna { ok, path } · { ok, annullato:true } se l'utente rinuncia. */
    vaultFileDownload: (data) => ipcRenderer.invoke('vault-file-download', data),
    scaricaPdf: (data) => ipcRenderer.invoke('scarica-pdf', data),
    /* Apre il dialogo di stampa di sistema su un materiale del vault. Torna
       { ok } · { ok, aperto:true } se la stampa non è partita e il file è stato
       aperto nell'applicazione di sistema come ripiego. */
    vaultFilePrint: (data) => ipcRenderer.invoke('vault-file-print', data),
    vaultMaterialsList: (data) => ipcRenderer.invoke('vault-materials-list', data),
    // elenca `Fonti/`: gli originali delle fonti e i testi estratti (9/8)
    vaultSourcesList: (data) => ipcRenderer.invoke('vault-sources-list', data),
    pipelineOpenFolder: (data) => ipcRenderer.invoke('pipeline-open-folder', data),
    pipelineOpenFile: (data) => ipcRenderer.invoke('pipeline-open-file', data),
    saveVault: (data) => {
        // Propaga il flag sottocartelle-per-ramo (gated). NON sovrascrive un valore esplicito
        // (l'export JIGSAW forza branchFolders:true a prescindere dal flag utente).
        try {
            if (data && data.mapData && data.mapData.branchFolders === undefined) {
                data.mapData.branchFolders = (typeof localStorage !== 'undefined') &&
                    ['1', 'true'].includes(localStorage.getItem('mappai_vault_branch_folders'));
            }
            // Padronanza del vault (localStorage) → verrà scritta in Studio Attivo/mastery.json.
            // Chiave = 'mappai_mastery::' + activeVaultPath; sul risalvataggio dello studente coincide con folderPath.
            // PRIMO salvataggio: activeVaultPath non esisteva ancora → lo studio fatto prima
            // vive sotto la chiave-label ('mappai_mastery::' + rootNodeLabel). Fallback su quella.
            if (data && data.mapData && data.folderPath && data.mapData.masteryStore === undefined) {
                let raw = (typeof localStorage !== 'undefined') && localStorage.getItem('mappai_mastery::' + data.folderPath);
                if (!raw && (typeof localStorage !== 'undefined') && data.mapData.rootNodeLabel) {
                    raw = localStorage.getItem('mappai_mastery::' + String(data.mapData.rootNodeLabel));
                }
                if (raw) { try { data.mapData.masteryStore = JSON.parse(raw); } catch (_) {} }
            }
            // Anonimato: in modalità JIGSAW il profilo (nome/età) NON viene mai persistito nel vault.
            if (data && data.mapData &&
                (typeof localStorage !== 'undefined') && ['1', 'true'].includes(localStorage.getItem('mappai_jigsaw_mode'))) {
                data.mapData.userProfile = null;
            }
        } catch (_) {}
        return ipcRenderer.invoke('save-vault', data);
    },
    writeBranchLocks: (data) => ipcRenderer.invoke('write-branch-locks', data),
    listVaultSubfolders: (parentPath) => ipcRenderer.invoke('list-vault-subfolders', parentPath),
    readStudySessions: (vaultPath) => ipcRenderer.invoke('read-study-sessions', vaultPath),
    loadDungeonFloors: (vaultPath) => ipcRenderer.invoke('load-dungeon-floors', vaultPath),
    saveDungeonFloor: (data) => ipcRenderer.invoke('save-dungeon-floor', data),
    saveDungeonRuleset: (data) => ipcRenderer.invoke('save-dungeon-ruleset', data),
    saveDungeonMaterials: (data) => ipcRenderer.invoke('save-dungeon-materials', data),
    exportDungeonBundle: (data) => ipcRenderer.invoke('export-dungeon-bundle', data),
    // --- Knowledge Garden (sessione LAN dal PC docente) ---
    gardenStartSession: (data) => ipcRenderer.invoke('garden-start-session', data),
    gardenStopSession: () => ipcRenderer.invoke('garden-stop-session'),
    gardenSessionStatus: () => ipcRenderer.invoke('garden-session-status'),
    gardenOpenFolder: () => ipcRenderer.invoke('garden-open-folder'),
    // --- Lavagna Collaborativa (sessione LAN dal PC docente) ---
    collabStartSession: (data) => ipcRenderer.invoke('collab-start-session', data),
    collabStopSession: () => ipcRenderer.invoke('collab-stop-session'),
    collabSessionInfo: () => ipcRenderer.invoke('collab-session-info'),
    collabOpenFolder: () => ipcRenderer.invoke('collab-open-folder'),
    collabSessionsList: () => ipcRenderer.invoke('collab-sessions-list'),
    // --- Tutor AI via QR "Chatta e Scrivi" (007) ---
    tutorStartSession: (data) => ipcRenderer.invoke('tutor-start-session', data),
    tutorStopSession: () => ipcRenderer.invoke('tutor-stop-session'),
    tutorSessionInfo: () => ipcRenderer.invoke('tutor-session-info'),
    tutorOpenFolder: () => ipcRenderer.invoke('tutor-open-folder'),
    // --- MappAI Live (Studio attivo via QR + Materiali + Classi) ---
    liveStartSession: (data) => ipcRenderer.invoke('live-start-session', data),
    liveStopSession: () => ipcRenderer.invoke('live-stop-session'),
    liveSessionInfo: () => ipcRenderer.invoke('live-session-info'),
    liveOpenFolder: () => ipcRenderer.invoke('live-open-folder'),
    liveMaterialsStart: (data) => ipcRenderer.invoke('live-materials-start', data),
    liveMaterialsStop: () => ipcRenderer.invoke('live-materials-stop'),
    liveMaterialsInfo: () => ipcRenderer.invoke('live-materials-info'),
    liveMaterialsAdd: () => ipcRenderer.invoke('live-materials-add'),
    liveMaterialsAddHtml: (data) => ipcRenderer.invoke('live-materials-add-html', data),
    // Sezione Progetti/Attività Insegna (19/7): apri cartelle, zip vault → QR.
    openVaultFolder: (data) => ipcRenderer.invoke('open-vault-folder', data),
    zipVaultToMaterials: (data) => ipcRenderer.invoke('zip-vault-to-materials', data),
    /* scambio con MappAI studente (7/9): le consegne nel vault e il segnale «ne è arrivata una» */
    vaultConsegneList: (data) => ipcRenderer.invoke('vault-consegne-list', data),
    onLiveConsegna: (cb) => ipcRenderer.on('live-consegna', (e, info) => cb(info)),
    openMapsFolder: () => ipcRenderer.invoke('open-save-folder'),
    studySessionOpenFolder: (data) => ipcRenderer.invoke('study-session-open-folder', data),
    liveClassesLoad: () => ipcRenderer.invoke('live-classes-load'),
    fineAnno: (richiesta) => ipcRenderer.invoke('fine-anno-archivio', richiesta),
    liveClassesSave: (data) => ipcRenderer.invoke('live-classes-save', data),
    // documento nella cartella di una classe o di un allievo (foglio credenziali)
    classDocSave: (data) => ipcRenderer.invoke('class-doc-save', data),
    classDocOpen: (data) => ipcRenderer.invoke('class-doc-open', data),
    studentFolderEnsure: (data) => ipcRenderer.invoke('student-folder-ensure', data),
    launcherChoice: (choice) => ipcRenderer.invoke('launcher-choice', choice),
    launcherReturn: () => ipcRenderer.invoke('launcher-return'),
    // ADR 0039. L'importazione manuale copia il vault nell'annualità scelta.
    importVaultInfo: (data) => ipcRenderer.invoke('import-vault-info', data),
    importVaultCopy: (data) => ipcRenderer.invoke('import-vault-copy', data),
    loadVault: (folderPath) => ipcRenderer.invoke('load-vault', folderPath),
    pickFolder: () => ipcRenderer.invoke('pick-folder'),
    fetchUrl: (url) => ipcRenderer.invoke('fetch-url', url),
    getAllVaults: async () => {
        const ids = await ipcRenderer.invoke('fine-anno-id-archiviati');
        const vault = await ipcRenderer.invoke('get-all-vaults');
        const esclusi = new Set(ids);
        return vault.filter(v => !esclusi.has(v.projectId));
    },
    deleteVault: (data) => ipcRenderer.invoke('delete-vault', data),
    vaultRelocate: (data) => ipcRenderer.invoke('vault-relocate', data),
    vaultCopy: (data) => ipcRenderer.invoke('vault-copy', data),   // 0124 (ADR 0025): «Copia…» dentro «MappAI - file»
    vaultRename: (data) => ipcRenderer.invoke('vault-rename', data),   // 0094: { folderPath, nome, projectId }
    getValidVaultFolders: () => ipcRenderer.invoke('get-valid-vault-folders'),
    loadPrompts: () => ipcRenderer.invoke('load-prompts'),
    savePrompts: (data) => ipcRenderer.invoke('save-prompts', data),
    openExternal: (url) => ipcRenderer.invoke('open-external', url),
    capturePage: () => ipcRenderer.invoke('capture-page'),
    // --- VISIONE: preparare un'immagine (la lettura passa da fetchModelAPI) ---
    immaginePrepara: (data) => ipcRenderer.invoke('immagine-prepara', data)
});
