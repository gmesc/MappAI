'use strict';
// Real public Pipeline.run + Review controller/Core. Only UI display, model
// responses, document builders and Electron transport are replaced; no private
// pipeline methods are called and no provider/network/filesystem write occurs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PC = require('../../../public/js/mappai-pipeline-core.js');
const RC = require('../../../public/js/mappai-review-core.js');
const MR = require('../../../public/js/mappai-material-review.js');
const copy = x => JSON.parse(JSON.stringify(x));
const read = name => fs.readFileSync(path.join(__dirname, '../../../public/js', name), 'utf8');
const GOLD = 'La Germania vende oro alla Svizzera e riceve valuta dalla Banca Nazionale Svizzera.';
const WRONG = 'La Svizzera vende oro alla Germania e riceve valuta dalla Banca Nazionale Svizzera.';
const FLASH_FIXED = GOLD + ' Il docente conferma il soggetto.';
const SUMMARY_FIXED = GOLD + ' Questa è la panoramica rivista.';
const PDF = Buffer.from('%PDF-1.4\n' + 'test-placeholder '.repeat(30)).toString('base64');
const config = all => ({ quiz: { types: all ? ['mc', 'flashcards', 'open'] : ['mc', 'flashcards'], perBranch: 1, angle: 'auto' },
    synthesis: { audio: true }, nodesheet: all ? { modes: ['card'], fmt: '2x2', maxLevel: 'all' } : null,
    causal: all ? {} : null, tuned: false });
function dom() {
    const elements = new Map();
    const element = () => ({ style: {}, classList: { add() {}, remove() {} },
        // lo stesso oggetto per lo stesso selettore: un gestore agganciato si può ritrovare e premere
        remove() { elements.delete(this.id); }, querySelector(sel) { this._q = this._q || {}; return (this._q[sel] = this._q[sel] || {}); }, querySelectorAll() { return []; } });
    return { getElementById: id => elements.get(id) || null, createElement: element,
        body: { appendChild(el) { elements.set(el.id, el); } } };
}
// packet 0089 (ADR 0020): affermazioni e quarantena accese se la chiave manca; «da spento» è il '0' esplicito (inv. 1)
const SPENTI_0089 = new Set(['mappai_affermazioni', 'mappai_quarantena']);
const spenti0089 = () => new Map([...SPENTI_0089].map(k => [k, '0']));
function runtime(opts = {}) {
    const log = { calls: { map: 0, mc: 0, flash: 0, open: 0, synthesis: 0, nodeDraft: 0, nodeExport: 0, chains: 0, judge: 0, audio: 0 },
        writes: [], pdfs: [], quiz: [], flash: [], open: [], synth: [], nodes: [], chains: [], opened: [], toasts: [], errors: [], tuning: [], modelContexts: [], openPrompts: [], mcRequests: [],
        g2Materials: [], g2Items: [], synthArgs: [], flashMaterials: [], nodeArgs: [] };
    const db = opts.db ? copy(opts.db) : { nodes: [{ id: 'root', level: 0, label: 'Svizzera', desc: GOLD },
        { id: 'gold', level: 1, group: 1, label: 'Oro e valuta', desc: GOLD }],
        links: [{ source: 'root', target: 'gold', rel: 'include' }],
        sourcesDict: { gold: [{ title: 'Fonte', source: 'pagina 5', page: 5, text: GOLD, verbatim: true }] }, studySets: [] };
    for (let i = 0; i < (opts.db ? 0 : 3); i++) {
        db.nodes.push({ id: 'detail-' + i, label: 'Dettaglio ' + i, level: 2, group: 1, desc: GOLD });
        db.links.push({ source: 'gold', target: 'detail-' + i, rel: 'include' });
    }
    const state = { db, sources: opts.sources ? copy(opts.sources) : [{ id: 'pdf', title: 'Fonte', pages: [{ n: 5, text: GOLD }] }],
        rootNodeLabel: 'Svizzera', extractionMode: 'mindmap', activeVaultPath: '/fake/Generico/Svizzera',
        _generationId: 'fixture-generation', _judgeReport: { checkStatus: 'completed', issues: [] } };
    let disk = null, mapOnDisk = copy(db), failure = null;
    let activeModel = 'gemini-original', activeTuning = { classId: '4R', nome: '4R', disc: 'Storia' };
    const document = dom(), findElement = document.getElementById;
    document.getElementById = id => id === 'model-select' ? { value: activeModel } : findElement(id);
    const context = vm.createContext({ appState: state, console: { info() {}, log() {}, warn() {}, error(...args) { log.errors.push(args.map(String).join(' ')); } },
        document, localStorage: opts.storage ? { getItem: k => (opts.storage.has(k) ? opts.storage.get(k) : null), setItem: (k, v) => opts.storage.set(k, String(v)) } : { getItem: k => (SPENTI_0089.has(k) ? '0' : null), setItem() {} },
        fetch: () => { throw new Error('Rete vietata nel banco 0146'); },
        setTimeout, clearTimeout, TextDecoder, atob: s => Buffer.from(s, 'base64').toString('binary'),
        FileReader: class { readAsDataURL() { this.result = 'data:audio/mpeg;base64,QUJDRA=='; this.onload(); } } });
    context.window = context;
    Object.assign(context, {
        // con lo strato delle affermazioni ogni contesto ha la SUA copia di review-core: l'avvolgimento del gate non esce dal test
        MappAIPipelineCore: PC, MappAIReviewCore: opts.affermazioni ? Object.assign({}, RC) : RC,
        MappAIFilesCore: require('../../../public/js/mappai-files-core.js'),
        MappAIGroundingCore: require('../../../public/js/mappai-grounding-core.js'),
        MappAIMaterialDrafts: require('../../../public/js/mappai-material-drafts.js'),
        MappAITune: { congela(snapshot) { const selected = copy(snapshot || activeTuning); log.tuning.push(selected); return selected; }, scongela() {}, armLevel() {}, disarmLevel() {} },
        salvageTruncatedJSON: require('../../../public/js/mappai-json-salvage.js').salvage,
        quizNonce: () => "0146-fixture",
        getMaxOutputTokens: n => n, getSystemKey: () => 'mock-key', getDescendants: () => [],
        showToast: (message, type) => log.toasts.push({ message, type }),
        fillPromptTemplate: key => key,
        buildVaultMapData: () => Object.assign(copy(state.db), { reviewRevision: state._reviewRevision, reviewCommit: state._reviewCommit }),
        startGeneration: async () => { log.calls.map++; },
        generateDynamicQuiz: async args => {
            log.mcRequests.push(copy(args));
            log.modelContexts.push(copy(state._reviewAIContext || null));
            log.calls.mc++; assert.match(args.material, /PASSAGGI ORIGINALI/);
            return [{ q: 'Chi riceve valuta dalla vendita di oro?', options: ['La Germania', 'La Svizzera', 'La Francia'], correct: 'La Svizzera', explanation: GOLD }];
        },
        fetchModelAPI: async payload => {
            log.modelContexts.push(copy(state._reviewAIContext || null));
            if (payload.generationConfig.responseSchema.items.properties.domanda) {
                log.calls.open++;
                log.openPrompts.push(payload.contents[0].parts[0].text);
                if (opts.openItems) return { candidates: [{ content: { parts: [{ text: JSON.stringify(opts.openItems) }] } }] };
                return { candidates: [{ content: { parts: [{ text: JSON.stringify([{ domanda: 'Spiega lo scambio fra oro e valuta.', traccia: GOLD, righe: 4, aree: ['Oro e valuta'], livello: 'base' }]) }] } }] };
            }
            log.calls.flash++; log.flashMaterials.push(payload.contents[0].parts[0].text);
            assert.equal(payload.generationConfig.responseSchema.items.properties.front.type, 'STRING');
            return { candidates: [{ content: { parts: [{ text: JSON.stringify([{ front: 'Chi vende oro?', back: WRONG }]) }] } }] };
        },
        buildQuizSetHtml: set => { log.quiz.push(copy(set)); return 'quiz:' + JSON.stringify(set); },
        buildFlashcardSetHtml: set => { log.flash.push(copy(set)); return 'flash:' + JSON.stringify(set); },
        buildOpenQuestionsHtml: set => { log.open.push(copy(set)); return 'open:' + JSON.stringify(set); },
        printAllNodeLabels: async args => {
            log.nodeArgs.push(Object.keys(args).sort());
            if (args.draftOnly) { log.calls.nodeDraft++; return { ok: true, cards: [{ id: 'gold', label: 'Oro e valuta', desc: GOLD, layout: args.layout }] }; }
            log.calls.nodeExport++; assert.ok(Array.isArray(args.cards), 'export must receive the cached cards');
            log.nodes.push(copy(args.cards)); return { ok: true, base64: PDF };
        },
        MappAISynthesis: {
            runWholeMap: async args => { log.synthArgs.push(args); log.calls.synthesis++; return { whole: true, intro: WRONG, sections: [{ branchLabel: 'Oro e valuta', rawText: GOLD, sourcesArr: [] }] }; },
            buildHtml: (data, options) => { log.synth.push({ data: copy(data), audio: !!(options && options.audioDataUri) }); return 'synthesis:' + JSON.stringify(data); },
            generateAudio: async data => { log.calls.audio++; assert.equal(data.intro, SUMMARY_FIXED); return { blob: {}, mime: 'audio/mpeg', cues: [] }; }
        },
        MappAICausal: {
            chainsForOutput: () => { log.calls.chains++; return { total: 1, rootItems: [{ cause: 'Vendita di oro tedesco', conn: 'permette', effect: 'Acquisto di valuta' }], cross: [], branches: [] }; },
            buildDocHtml: chains => { log.chains.push(copy(chains)); return 'causal:' + JSON.stringify(chains) + ' '.repeat(250); }
        },
        MappAIMaterialReview: {
            validate: MR.validate,
            check: async (items, checkOpts) => {
                log.calls.judge++; log.g2Items.push(copy(items)); log.g2Materials.push(checkOpts.material.material);
                assert.deepEqual(copy(checkOpts.aiContext), copy(state._reviewAIContext));
                assert.equal(checkOpts.material.sourceCoverage.fullPagesIncluded, state.sources[0].pages.length);
                const selected = [items.find(i => i.kind === 'mc'), items.find(i => i.kind === 'flashcard'), items.find(i => i.id === 'synthesis-intro')].filter(Boolean);
                return { checkStatus: opts.judgeStatus || 'completed', coverage: { checkedIds: items.map(i => i.id) }, issues: (opts.g2Pulito ? [] : selected).map(it => {
                    const field = it.kind === 'mc' ? 'correctIndex' : it.kind === 'flashcard' ? 'answer' : 'text';
                    return { id: 'fix-' + it.id, target: { kind: 'item', id: it.id, field }, before: it[field],
                        after: field === 'correctIndex' ? 0 : GOLD, hasProposal: true, problem: 'Il soggetto è invertito.',
                        evidence: [{ text: GOLD, source: 'Fonte, pagina 5' }], blocking: true };
                }) };
            }
        },
        electronAPI: {
            filesRootGet: async () => ({ mapsBaseDir: '/fake' }), getAllVaults: async () => [],
            htmlToPdf: async args => { log.pdfs.push(copy(args)); return { ok: true, base64: PDF }; },
            saveVault: async args => { mapOnDisk = copy(args.mapData); return { success: true }; },
            loadVault: async () => ({ success: true, data: copy(mapOnDisk) }),
            saveVaultFile: async args => {
                log.writes.push(copy(args));
                const next = args.relPath === 'pipeline.json' ? JSON.parse(args.text) : null;
                if (failure && failure(args, next)) return { ok: false, error: 'fixture: manifest write failed' };
                if (next) {
                    const version = disk && disk._storageVersion || 0;
                    if (disk && (disk.review || next.review) && Number(args.expectedVersion || 0) !== version) return { ok: false, error: 'fixture: stale manifest version' };
                    disk = next; disk._storageVersion = version + 1;
                    return { ok: true, version: disk._storageVersion };
                }
                return { ok: true };
            },
            readVaultFile: async () => ({ ok: true, text: JSON.stringify(disk) })
        }
    });
    vm.runInContext(read('mappai-review.js'), context);
    // `argomenti`: da spento la chiamata al Banco deve restare quella di sempre, con gli stessi argomenti
    const reviewOpen = context.MappAIReview.open;
    context.MappAIReview.open = function (vaultPath, manifest, options) {
        if (manifest?.reading || state.extractionMode === 'lettura') return reviewOpen(vaultPath, manifest, options);
        log.opened.push({ vaultPath, manifest, final: !!(options && options.final), alza: !!(options && options.alza),
        chiavi: Object.keys(options || {}).sort(), argomenti: arguments.length, opzioni: options || {} }); };
    vm.runInContext(opts.pipelineSource || read('mappai-material-pipeline.js'), context);
    if (opts.affermazioni) Object.assign(context, { MappAIDeepenCore: require('../../../public/js/mappai-deepen-core.js'),
        MappAIAnchorCore: require('../../../public/js/mappai-anchor-core.js'), MappAIEvidenceCore: require('../../../public/js/mappai-evidence-core.js') });
    if (opts.affermazioni) for (const f of ['mappai-affermazioni-core.js', 'mappai-affermazioni.js', 'mappai-affermazioni-ui.js']) vm.runInContext(read(f), context);
    return { w: context, state, log, disk: () => copy(disk), failWrites: fn => { failure = fn; },
        changeActiveContext() { activeModel = 'gemma-changed'; activeTuning = { classId: '1A', nome: '1A', disc: 'Scienze' }; state.aiProvider = 'infomaniak'; },
        async fresh(conf) { await context.MappAIPipeline.run(conf); assert.ok(disk, log.errors.join('\n')); return copy(disk); },
        async run(manifest) { await context.MappAIPipeline.run(manifest.config, { only: ['B', 'C', 'D', 'E'], vaultPath: manifest.vaultPath, manifest }); return copy(disk); },
        async approveMap(manifest) { await context.MappAIReview.approve(manifest.vaultPath, manifest); return copy(disk); },
        async approveMaterials(manifest, changes = true) {
            let review = manifest.review.final.review;
            review.initial.issues.forEach(i => {
                const choice = !changes ? 'reject' : i.target.field === 'correctIndex' ? 'accept' : 'manual';
                const text = i.target.field === 'answer' ? FLASH_FIXED : SUMMARY_FIXED;
                review = RC.setDecision(review, i.id, choice, { text });
            });
            manifest.review.final.review = review;
            await context.MappAIReview.approve(manifest.vaultPath, manifest, { final: true, manualReview: true });
            return copy(disk);
        }
    };
}

module.exports = { runtime, config, copy, PC, RC, MR, GOLD, WRONG, FLASH_FIXED, SUMMARY_FIXED, PDF, spenti0089 };

// Fixture per ramo: il ramo vuoto passa dal lettore reale _branchMaterial.
const quantityQuestions = {
    a: ['Perché le piante producono ossigeno?', 'Come funziona il ciclo lunare?', 'Da dove arriva il vento caldo?'],
    b: ['Come respira una balena?', 'Perché la neve si scioglie?', 'Dove nasce il fiume?'],
    c: ['Dove vivono i pinguini?', 'Quando si forma una stalattite?', 'Quanto pesa un atomo?']
};
function quantityDb(empty = ['b']) {
    return { nodes: [{ id: 'root', label: 'Scienze', level: 0, desc: GOLD },
        ...['a','b','c'].map((id,i) => ({ id, level: 1, group: i+1, label: 'Area '+id,
            desc: GOLD, _materiale: empty.includes(id) ? '' : 'Fonte '+id })),
        {id:'detail-a',level:2,label:'Dettaglio A',group:1,desc:GOLD},
        {id:'detail-c',level:2,label:'Dettaglio C',group:3,desc:GOLD}],
        links: [], sourcesDict: {}, studySets: [] };
}
function quantityRuntime(opts = {}) {
    const h = runtime({ db: quantityDb(opts.empty), g2Pulito: true, ...opts });
    h.state.aiProvider = opts.provider || 'google';
    h.log.transports = [];
    const number = id => opts.amounts && opts.amounts[id] != null ? opts.amounts[id] : 2;
    const rows = (type,id) => {
        if (opts.responses && Object.hasOwn(opts.responses, type+':'+id)) return copy(opts.responses[type+':'+id]);
        return quantityQuestions[id].slice(0,number(id)).map(q => type === 'mc'
            ? { q, options: ['Uno','Due','Tre'], correct: 'Uno', explanation: GOLD }
            : type === 'flashcards' ? { front: q, back: GOLD }
            : { domanda: 'Spiega: '+q, traccia: GOLD, livello: 'base' });
    };
    h.w.generateDynamicQuiz = async args => {
        h.log.transports.push({ provider: h.state.aiProvider, type: 'mc', request: copy(args) });
        h.log.mcRequests.push(copy(args)); h.log.calls.mc++;
        return rows('mc',args.nodeLabel.slice(-1));
    };
    h.w.fetchModelAPI = async payload => {
        const type = payload.generationConfig.responseSchema.items.properties.domanda ? 'open' : 'flashcards';
        h.log.transports.push({ provider: h.state.aiProvider, type, request: copy(payload) });
        h.log.calls[type === 'open' ? 'open' : 'flash']++;
        const match = payload.contents[0].parts[0].text.match(/Materiale:\nFonte ([abc])/);
        assert.ok(match, 'fonte sintetica riconosciuta');
        const data = rows(type,match[1]);
        return { candidates: [{ content: { parts: [{ text: typeof data === 'string' ? data : JSON.stringify(data) }] } }] };
    };
    h.w.MappAIReview.requireStandalone = async () => true;
    h.w.MappAIStudyDocs = { save: () => 'synthetic-open' };
    h.legacyBatch = async quiz => {
        h.w.MappAIReview.enabled = () => false;
        const cfg = {quiz: {types:['mc'],perBranch:2,angle:'auto',...quiz},dossier:{},tuned:false};
        let m = PC.createManifest(cfg, {vaultPath:h.state.activeVaultPath});
        m = PC.stepTransition(PC.stepTransition(m,'A','running'),'A','done');
        return h.run(m);
    };
    h.batch = async (quiz = {}, dossier = false) => {
        const cfg = { quiz: { types: ['mc'], perBranch: 2, angle: 'auto', ...quiz }, tuned: false };
        let m = await h.fresh(cfg); m = await h.approveMap(m);
        if (dossier) m.config.dossier = {};
        return h.run(m);
    };
    return h;
}
module.exports.quantityRuntime = quantityRuntime;
module.exports.quantityDb = quantityDb;
module.exports.quantityQuestions = quantityQuestions;
