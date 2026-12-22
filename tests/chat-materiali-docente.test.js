'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../public/js/mappai-chat-materiali-core');
const Editor = require('../public/js/mappai-docedit-core');
const Modelli = require('../public/js/mappai-modelli-core');
const jsDir = path.join(__dirname, '..', 'public', 'js');

const esempi = {
    mc: { question: 'Quando si formano le goccioline sul vetro?', options: ['Per fusione.', 'Per condensazione.', 'Per sublimazione.'], correctIndex: 1 },
    tf: { statement: 'Il ghiaccio deve bollire per fondere.', truth: false },
    flashcards: { front: 'Come si chiama il passaggio da gas a liquido?', back: 'Condensazione.' },
    open: { question: 'Perché il vapore forma gocce sul vetro?', guide: 'Spiega il raffreddamento e la condensazione.', lines: 4 }
};
function wire(type, items = [esempi[type]]) {
    return JSON.stringify({ type, title: 'Passaggi di stato', items });
}
const target = { classId: 'classe-2', className: '2ª media', discipline: 'Scienze', type: 'tf', language: 'it', sources: [] };

test('chat materiali · il totale si riferisce agli elementi richiesti e segue la precisazione', () => {
    assert.equal(Core.quantity('Prepara quattro affermazioni per la 2a media, con due false'), 4);
    assert.equal(Core.quantity('Una scheda con 6 domande sul 1945'), 6);
    assert.equal(Core.quantity('Fanne tre, di cui una domanda difficile', 6), 3);
    assert.equal(Core.quantity('Trasforma questa risposta in cinque domande'), 5);
    assert.equal(Core.quantity('Tieni lo stesso tema, includi il 1945', 3), 3);
    assert.equal(Core.quantity('Spiegami il tema in 3 paragrafi'), null);
    assert.equal(Core.quantity('1945 nella storia europea'), null);
    assert.equal(Core.quantity('12'), 12);
    assert.equal(Core.quantity('Prepare five short questions'), 5);
});

test('chat materiali · i quattro tipi si convertono nei documenti che ELABORA legge', () => {
    const documents = Object.fromEntries(Object.keys(esempi).map(type => [type, Core.parse('Ecco:\n' + wire(type), type, 1, 'it')]));
    const mc = Editor.docFromSet({ type: 'Scelta Multipla', items: documents.mc.items });
    assert.equal(mc.quizType, 'mc');
    assert.equal(mc.items[0].answer, esempi.mc.options[1]);
    const tf = Editor.docFromSet({ type: 'Vero o Falso', items: documents.tf.items });
    assert.equal(tf.quizType, 'tf');
    assert.equal(tf.items[0].answer, 'Falso');
    assert.equal(Editor.docFromSet({ items: Core.parse(wire('tf'), 'tf', 1, 'en').items }).items[0].answer, 'False');
    const fc = Editor.docFromSet({ mode: 'flashcard', items: documents.flashcards.items });
    assert.equal(fc.kind, 'flashcards');
    assert.equal(fc.items[0].answer, esempi.flashcards.back);
    assert.equal(documents.open.items[0].guide, esempi.open.guide);
    assert.deepEqual(documents.open.items[0].areas, []);
    for (const doc of Object.values(documents)) {
        assert.equal(doc.partial, false);
        assert.equal(doc.requested, 1);
    }
});

test('chat materiali · scarta item privi di chiave valida e campi di servizio del modello', () => {
    const bad = { mc: [
        { ...esempi.mc, correctIndex: 3 }, { ...esempi.mc, correctIndex: '1' },
        { ...esempi.mc, options: ['Sì', 'sì', 'Forse'] }, { ...esempi.mc, options: ['A', 'B', 3] }
    ], tf: [{ ...esempi.tf, truth: 'false' }, { ...esempi.tf, truth: 0 }],
    open: [{ ...esempi.open, guide: ' ' }, { ...esempi.open, lines: '4' }],
    flashcards: [{ ...esempi.flashcards, back: '' }, { ...esempi.flashcards, front: {} }] };
    for (const [type, items] of Object.entries(bad)) {
        const extra = { ...esempi[type], id: 'scelto-dal-modello', prove: ['inventata'], path: 'altro-progetto' };
        const result = Core.parse(wire(type, [...items, extra]), type, 4, 'it');
        assert.equal(result.received, items.length + 1);
        assert.equal(result.rejected, items.length);
        assert.equal(result.items.length, 1);
        assert.equal(result.partial, true);
        assert.ok(!('prove' in result.items[0]) && !('id' in result.items[0]) && !('path' in result.items[0]));
        assert.throws(() => Core.parse(wire(type, items), type, 4), /utilizzabili/);
    }
    assert.throws(() => Core.parse(wire('mc'), 'open'), /formato/);
    assert.throws(() => Core.parse('Questa è una spiegazione', 'tf'), /illeggibile/);
    assert.throws(() => Core.parse('{"type":"tf","title":"","items":[]}', 'tf'), /titolo/);
    const missing = Core.parse(wire('open'), 'open', 4);
    assert.equal(missing.partial, true);
    assert.equal(missing.requested, 4);
    const extra = Core.parse(wire('tf', [esempi.tf, { statement: 'La rugiada è acqua liquida.', truth: true }]), 'tf', 1);
    assert.equal(extra.items.length, 1);
    assert.equal(extra.received, 2);
    assert.equal(extra.partial, true);
});

test('chat materiali · la risposta selezionata arriva al trasporto anche col bridge Infomaniak', () => {
    const g = { window: {}, console };
    vm.runInNewContext(fs.readFileSync(path.join(jsDir, 'infomaniak_bridge.js'), 'utf8'), g);
    const ctx = { ...target, sources: [{ title: 'Scheda laboratorio', text: 'Il ghiaccio si può fondere.' }] };
    const history = [{ role: 'model', text: 'Tema più recente: le correnti oceaniche.' }];
    const raw = Core.payload({ context: ctx, instruction: 'Fanne tre', selectedText: 'Il tema è la brina.',
        history, count: 3 });
    const out = g.window.InfomaniakBridge.translatePayload(raw, 'modello-di-prova');
    assert.match(out.messages[0].content, /booleano JSON/);
    const req = JSON.parse(out.messages.at(-1).content);
    assert.equal(req.classe, target.className);
    assert.equal(req.materia, target.discipline);
    assert.equal(req.quantitaTotale, 3);
    assert.equal(req.rispostaScelta, 'Il tema è la brina.');
    assert.equal(req.fonti[0].testo, ctx.sources[0].text);
    assert.doesNotMatch(JSON.stringify(out), /correnti oceaniche/);
    const chat = Core.payload({ context: target, instruction: 'Spiega meglio', history, explain: true });
    assert.equal(chat.contents[0].parts[0].text, history[0].text);
    assert.doesNotMatch(JSON.stringify(chat), /booleano JSON|fonti":\[/);
});

// Sul disco temporaneo ci sono il progetto e i file scritti dai moduli veri.
// Il renderer della riapertura viene ricreato da zero. Gli unici sostituti
// sono il trasporto LLM, l'IPC nativo, il contenitore DOM e la console esterna.
function disk(t) {
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mappai-crea-chat-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const list = vault => fs.readdirSync(path.join(vault, 'Materiale Studio'), { withFileTypes: true })
        .filter(entry => entry.isFile()).map(entry => entry.name);
    return {
        filesRootGet: async () => ({ mapsBaseDir: root }),
        getAllVaults: async () => fs.readdirSync(root, { recursive: true, withFileTypes: true })
            .filter(entry => entry.name === 'index.yaml')
            .map(entry => ({ ...JSON.parse(fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8')),
                fullPath: entry.parentPath, folderName: path.basename(entry.parentPath) })),
        async saveVault({ folderPath, mapData }) {
            fs.mkdirSync(path.join(folderPath, 'Materiale Studio'), { recursive: true });
            fs.writeFileSync(path.join(folderPath, 'index.yaml'), JSON.stringify(mapData));
            return { success: true };
        },
        async loadVault(folder) {
            const data = JSON.parse(fs.readFileSync(path.join(folder, 'index.yaml'), 'utf8'));
            data.studySets = list(folder).filter(name => name.endsWith('.json')).map(name =>
                JSON.parse(fs.readFileSync(path.join(folder, 'Materiale Studio', name), 'utf8')));
            return { success: true, data };
        },
        async saveVaultFile({ vaultPath, relPath, text, ifAbsent }) {
            const file = path.join(vaultPath, relPath);
            if (ifAbsent && fs.existsSync(file)) return { ok: false, exists: true };
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text);
            return { ok: true };
        },
        async readVaultFile({ vaultPath, relPath }) {
            const file = path.join(vaultPath, relPath);
            return fs.existsSync(file) ? { ok: true, base64: fs.readFileSync(file).toString('base64') }
                : { ok: false, error: fs.existsSync(vaultPath) ? 'file inesistente' : 'vault inesistente' };
        },
        vaultMaterialsList: async ({ vaultPath }) => ({ ok: true, files: list(vaultPath).map(name => ({ name, relPath: 'Materiale Studio/' + name })) })
    };
}

function renderer(api, provider = 'google') {
    const ctx = { ...target, sources: [] }, calls = [], opened = [], editorEvents = new Map();
    const format = { get value() { return ctx.type; }, set value(type) { ctx.type = type; } };
    const local = new Map();
    const editorHost = {
        querySelector: () => null, querySelectorAll: () => [], closest: () => null,
        addEventListener: (name, listener) => editorEvents.set(name, listener)
    };
    const g = {
        console: { log() {}, warn() {}, error() {} }, TextDecoder, Uint8Array, atob, setTimeout, clearTimeout,
        localStorage: { getItem: key => local.get(key) ?? null, setItem: (k, v) => local.set(k, v), removeItem: k => local.delete(k) }, addEventListener() {},
        document: {
            getElementById: id => id === 'elab-doc-host' ? editorHost : id === 'de-styles' ? {} : id === 'mn-chat-formato' ? format : null,
            querySelector: () => null, addEventListener() {}
        },
        appState: { aiProvider: provider, infomaniakProductId: 'produit', activeVaultPath: '/autre-classe',
            sources: [{ text: 'source confidentielle de l’autre projet' }], db: { nodes: [], studySets: [] } },
        StorageManager: { adottaVault: async (_path, _state, o) => o.idCartella },
        electronAPI: api, cleanLabel: s => s, showLoadingOverlay() {},
        MappAIClasses: { get: id => id === ctx.classId ? { name: ctx.className } : null },
        MappAIFilesCore: require('../public/js/mappai-files-core'),
        MappAINomeCartellaCore: require('../public/js/mappai-nome-cartella-core'),
        MappAIDocEdit: Editor, MappAIPipelineCore: require('../public/js/mappai-pipeline-core'),
        MappAIPrintLayout: require('../public/js/mappai-print-layout'), MappAIDocBar: require('../public/js/mappai-doc-bar'),
        MappAIChatMaterialiCore: Core, MappAIModelliCore: Modelli,
        MappAICostruisci: { contestoChatMateriali: () => ({ ...ctx, sources: [...ctx.sources] }) },
        MappAIModelli: { acceso: () => true, profiloSetup: () => ({ schema: Modelli.SCHEMA, provider,
            modelli: { mappa: 'modello-mappa', materiali: 'modello-materiali', embeddings: 'vettori', giudice: 'giudice' } }) },
        getProviderKey: () => 'chiave-simulata',
        async fetchModelAPI(payload, key, phase) {
            calls.push({ payload, key, phase: Modelli.contesto(phase, 'chat') });
            return { candidates: [{ finishReason: h.finishReason || 'STOP', content: { parts: [{ text: await h.answer(payload) }] } }] };
        },
        MappAIElaboraConsole: { open({ materialeChat } = {}) {
            opened.push(materialeChat);
            if (materialeChat?.startsWith('oq:')) g.MappAIDocEditor.openOpenQuestions(materialeChat.slice(3));
            else if (materialeChat?.startsWith('disk:')) return g.MappAIDocEditor.openSynthesisFromVault({ vaultPath: g.appState.activeVaultPath, relPath: materialeChat.slice(5) });
            else if (materialeChat) g.MappAIDocEditor.openSet(materialeChat.slice(4));
        } }
    };
    const h = { ctx, g, calls, opened, editorHost,
        answer: () => wire(ctx.type),
        editField(field, value) {
            const attrs = { 'data-i': '0', 'data-f': field };
            editorEvents.get('input')({ target: { getAttribute: key => attrs[key],
                hasAttribute: key => Object.hasOwn(attrs, key), innerText: value } });
        }
    };
    g.window = g;
    vm.createContext(g);
    for (const file of ['mappai-quiz-print', 'mappai-doc-editor', 'mappai-branch-synthesis', 'mappai-vault-io', 'mappai-vault-manager', 'mappai-crea-quiz',
        'mappai-material-review', 'mappai-chat-materiali-revisione', 'mappai-study-session', 'mappai-chat-materiali-richieste', 'mappai-chat-prompt-ui', 'mappai-chat-materiali']) {
        const filename = path.join(jsDir, file + '.js');
        vm.runInContext(fs.readFileSync(filename, 'utf8'), g, { filename });
    }
    h.chat = g.MappAIChatMateriali;
    return h;
}

function annuale(t) {
    const api = disk(t), info = api.filesRootGet();
    api.filesRootGet = async () => ({ ...await info, projectsBaseDir: (await info).mapsBaseDir });
    return api;
}

function manuale(api) {
    const h = renderer(api);
    h.g.t = (_key, fallback) => fallback;
    h.classe = { id: target.classId, name: target.className, year: '2026-2027', sede: 'Nord' };
    h.g.MappAIClasses.get = id => h.classe.id === id ? h.classe : null;
    h.apri = (type, nome) => h.g.MappAICreaQuiz.apriManuale(type, nome);
    return h;
}

test('Manuale · sei editor senza mappa nello stesso progetto annuale, riapertura e nessun modello', async t => {
    const api = annuale(t);
    for (const type of ['mc', 'poll', 'tf', 'flashcards', 'open', 'summary']) {
        const h = manuale(api);
        h.ctx.type = '';
        assert.equal(await h.apri(type, 'Prova ' + type), '', type);
        assert.ok(h.g.MappAIDocEditor.haDocumento(), type);
        assert.equal(h.opened.length, 1);
        assert.equal(h.calls.length, 0);
        assert.notEqual(h.g.appState.activeVaultPath, '/autre-classe');
        if (type === 'flashcards') {
            h.editField('answer', 'Resta sul disco');
            await h.g.MappAIDocEditor.save();
            assert.equal(h.g.MappAIDocEditor.hasUnsaved(), false);
        }
    }
    const list = await api.getAllVaults();
    assert.equal(list.length, 1);
    assert.equal(list[0].progetto.destinatario, target.classId);
    assert.equal(list[0].progetto.materia, target.discipline);
    assert.equal(list[0].progetto.anno, '2026-2027');
    const again = manuale(api);
    await again.g.directLoadVault(list[0].fullPath);
    const db = again.g.appState.db;
    assert.equal(db.nodes.length, 0);
    assert.equal(db.studySets.length, 4);
    const item = tipo => db.studySets.find(s => s.title === 'Prova ' + tipo).items[0];
    assert.equal(item('mc').options.length, 4);
    assert.equal(item('poll').modalitaCartoncini, 'sondaggio');
    assert.deepEqual([...item('tf').options], ['Vero', 'Falso']);
    assert.equal(item('flashcards').back, 'Resta sul disco');
    assert.equal(db.chatOpenSheets[0].title, 'Prova open');
    assert.equal(db.chatSummaries[0].title, 'Prova summary');
    assert.match(await again.apri('mc', 'Prova mc'), /già/);
    assert.equal((await api.loadVault(list[0].fullPath)).data.studySets.length, 4);
});

test('Manuale · due aperture contemporanee non duplicano né raccolta né documento', async t => {
    const api = annuale(t), h = manuale(api);
    const esiti = await Promise.all([h.apri('mc', 'Fiumi'), h.apri('mc', 'Fiumi')]);
    assert.equal(esiti.filter(e => e === '').length, 1);
    const list = await api.getAllVaults();
    assert.equal(list.length, 1);
    assert.equal((await api.loadVault(list[0].fullPath)).data.studySets.length, 1);
});

test('Manuale · una classe senza anno usa quello del profilo e una rinomina conserva la raccolta', async t => {
    const api = annuale(t), h = manuale(api);
    delete h.classe.year;
    h.g.MappAITeacherProfile = { data: { anno: '2026/27' } };
    assert.equal(await h.apri('tf', 'Prima'), '');
    const [v] = await api.getAllVaults();
    assert.equal(v.progetto.anno, '2026-2027');
    const index = path.join(v.fullPath, 'index.yaml');
    const record = JSON.parse(fs.readFileSync(index, 'utf8'));
    record.progetto.titolo = record.rootNodeLabel = 'Raccolta rinominata';
    fs.writeFileSync(index, JSON.stringify(record));
    assert.equal(await h.apri('tf', 'Seconda'), '');
    assert.equal((await api.getAllVaults()).length, 1);
    assert.equal(h.g.appState.rootNodeLabel, 'Raccolta rinominata');
    assert.equal(h.g.MappAIFilesCore.relVaultStudente('Materiale Studio/Sorgenti/Raccolta-manuale.json'), null);
});

test('Manuale · classe, materia e anno separano le raccolte anche con una chat omonima', async t => {
    const api = annuale(t), h = manuale(api);
    const chat = await h.g.MappAIChatMaterialiVault.save({ projectId: 'proj_1734954885000', title: 'Materiali manuali',
        context: h.ctx, assertCurrent: () => true, document: { id: 'set_1', type: 'tf', title: 'Bozza',
            items: Core.parse(wire('tf'), 'tf', 1).items } });
    assert.equal(await h.apri('tf', 'Bozza'), '');
    assert.notEqual(h.g.appState.activeVaultPath, chat.vaultPath);
    h.ctx.discipline = 'Storia';
    assert.equal(await h.apri('tf', 'Bozza'), '');
    h.classe.id = h.ctx.classId = 'altra-classe';
    assert.equal(await h.apri('tf', 'Bozza'), '');
    h.classe.year = '2027-2028';
    assert.equal(await h.apri('tf', 'Bozza'), '');
    assert.equal((await api.getAllVaults()).length, 5);
    assert.equal((await api.loadVault(chat.vaultPath)).data.studySets.length, 1);
});

test('Manuale · nessuna scrittura se manca la destinazione, cambia in attesa o si sta modificando un documento', async t => {
    const api = annuale(t), h = manuale(api);
    assert.match(await h.apri('tf', '   '), /titolo/i);
    h.ctx.discipline = '';
    assert.match(await h.apri('tf', 'Prova'), /materia/i);
    h.ctx.discipline = 'Storia';
    h.ctx.classId = '';
    assert.match(await h.apri('tf', 'Prova'), /classe/i);
    h.ctx.classId = target.classId;
    h.g.MappAIDocEditor.hasUnsaved = () => true;
    assert.match(await h.apri('summary', 'Prova'), /lavoro|salva/i);
    h.g.MappAIDocEditor.hasUnsaved = () => false;
    const elenco = api.getAllVaults;
    api.getAllVaults = async () => { h.ctx.discipline = 'Musica'; return elenco(); };
    assert.match(await h.apri('tf', 'Prova'), /cambiat|destinazione/i);
    assert.equal((await elenco()).length, 0);
    assert.equal(h.g.appState.activeVaultPath, '/autre-classe');
    assert.equal(h.calls.length, 0);
});

test('Chat · indica il passo mancante, distingue il salvataggio dalla generazione e localizza il risultato', async t => {
    const api = disk(t), h = renderer(api), { host } = montaChat(h);
    const stato = () => host.querySelector('.chat-materiali-stato').textContent;
    assert.match(stato(), /scrivi|richiesta/i);
    const save = api.saveVault;
    api.saveVault = async () => { throw Error("Error invoking remote method 'save-vault': Error: classe-non-trovata"); };
    const turn = await h.chat.generate('Prepara una domanda');
    assert.ok(turn.material && !turn.saved);
    assert.match(stato(), /classe/i);
    assert.doesNotMatch(stato(), /invoking|remote method|save-vault/);
    api.saveVault = save;
    await h.chat.save(turn.id);
    assert.match(stato(), /ELABORA/);
    assert.ok(stato().includes(target.className) && stato().includes(target.discipline));
    assert.equal(h.calls.length, 1);
});

// Stesso approccio dei test della console ELABORA: Cheerio conserva struttura e
// selettori HTML. Per la chat servono anche eventi del compositore e focus.
function montaChat(h, lingua = 'it') {
    const $ = require('cheerio').load('<main id="chat"></main>');
    const cache = new WeakMap(), document = h.g.document;
    const asText = value => $('<span>').text(value).contents().get(0);
    function wrap(node) {
        if (!node) return null;
        if (cache.has(node)) return cache.get(node);
        const el = $(node), listeners = new Map();
        const e = {
            node, listeners, localName: node.name, value: '', scrollTop: 0, clientHeight: 300, scrollHeight: 300,
            getBoundingClientRect: () => ({ top: 0 }),
            scrollIntoView() {},
            get id() { return el.attr('id'); }, set id(v) { el.attr('id', v); },
            get className() { return el.attr('class'); }, set className(v) { el.attr('class', v); },
            get textContent() { return el.text(); }, set textContent(v) { el.text(v); },
            get hidden() { return el.is('[hidden]'); }, set hidden(v) { if (v) el.attr('hidden', ''); else el.removeAttr('hidden'); },
            get isConnected() { return el.closest('html').length > 0; },
            get children() { return el.children().toArray().map(wrap); },
            get firstElementChild() { return wrap(el.children().get(0)); },
            get parentElement() { return wrap(el.parent().get(0)); },
            dataset: new Proxy({}, {
                set(_obj, key, value) { el.attr('data-' + key, value); return true; },
                get(_obj, key) { return el.attr('data-' + key); }
            }),
            classList: { add: (...v) => el.addClass(v.join(' ')), toggle: (k, on) => el.toggleClass(k, on) },
            querySelectorAll: sel => el.find(sel).toArray().map(wrap),
            querySelector: sel => wrap(el.find(sel).get(0)), closest: sel => wrap(el.closest(sel).get(0)),
            getAttribute: k => el.attr(k), setAttribute: (k,v) => el.attr(k, String(v)),
            contains: other => !!other && (other === e || $.contains(node, other.node)),
            append(...parts) { for (const part of parts) el.append(typeof part === 'string' ? asText(part) : part.node); },
            replaceChildren(...parts) { el.empty(); e.append(...parts); },
            focus() { document.activeElement = e; },
            showModal() { el.attr('open', ''); },
            close() { el.removeAttr('open'); e.fire('close'); },
            remove() { el.remove(); },
            addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
            fire(type, init = {}) {
                const evt = { type, target: e, preventDefault() { this.defaultPrevented = true; },
                    stopPropagation() { this.cancelBubble = true; }, ...init };
                for (let current = e; current; current = current.parentElement) {
                    for (const fn of current.listeners.get(type) || []) fn(evt);
                    if (evt.cancelBubble) break;
                }
                return evt;
            },
            click() { if (!e.disabled) e.fire('click'); }
        };
        cache.set(node, e);
        return e;
    }
    Object.assign(document, { createElement: tag => wrap($('<' + tag + '>').get(0)),
        createTextNode: str => wrap(asText(str)), body: wrap($('body').get(0)), documentElement: wrap($('html').get(0)) });
    h.g.currentLanguage = lingua;
    if (!h.g.t) {
        for (const file of ['en_translations.js', 'it_translations.js', 'i18n-helper.js'])
            vm.runInContext(fs.readFileSync(path.join(jsDir, '../traduzioni', file), 'utf8'), h.g);
    }
    const host = wrap($('#chat').get(0));
    h.chat.mount(host);
    const action = (name, parent = host) => parent.querySelector('button[data-action="' + name + '"]');
    return { host, action, input: host.querySelector('#chat-materiali-richiesta') };
}

test('chat · il nome del progetto è distinto dal titolo del documento e il salvataggio dei turni richiede il consenso', async t => {
    const api = disk(t), h = renderer(api), ui = montaChat(h);
    const key = 'mappai_crea_conversazioni_v1';
    const field = ui.host.querySelector('.chat-archivio-nome');
    assert.equal(field.getAttribute('placeholder'), 'Nome progetto');
    field.value = '  Vapore e acqua  ';
    field.fire('input');
    const turn = await h.chat.generate('Prepara una domanda');
    assert.equal(turn.material.title, 'Passaggi di stato');
    assert.equal((await api.getAllVaults())[0].rootNodeLabel, 'Vapore e acqua');
    assert.equal(field.value, 'Vapore e acqua');
    assert.ok(field.readOnly);
    assert.equal(h.g.localStorage.getItem(key), null);
    let action = 'continua', opened = 0;
    h.g.MappAIModal = { open: async () => ({azione:action}) };
    h.g.MappAIChatMaterialiVault = {...h.g.MappAIChatMaterialiVault, open:async () => { opened++; }};
    const open = async () => { ui.action('open-last-chat-material').click(); await new Promise(setImmediate); };
    await open();
    assert.equal(opened, 1);
    assert.equal(h.g.localStorage.getItem(key), null);
    action = 'salva';
    await open();
    const [record] = JSON.parse(h.g.localStorage.getItem(key));
    assert.equal(record.projectId, turn.saved.projectId);
    assert.equal(record.name, 'Vapore e acqua');
    assert.equal(record.archived, false);
    assert.equal(opened, 2);
    assert.equal(ui.host.querySelectorAll('.chat-archivio-voce').length, 1);
    h.g.localStorage.setItem = () => { throw Error('Spazio esaurito'); };
    await open();
    assert.equal(opened, 2);
    assert.match(ui.host.querySelector('.chat-materiali-stato').textContent, /Spazio esaurito/);
    assert.deepEqual(JSON.parse(h.g.localStorage.getItem(key)), [record]);
});

test('chat · un vecchio archivio si riapre per ID, anche con titoli uguali. Un errore lascia intatte chat e bozza', async t => {
    const h = renderer(disk(t));
    const key = 'mappai_crea_conversazioni_v1';
    const target = JSON.stringify([h.ctx.classId,h.ctx.discipline]);
    const old = {projectId:'proj_1', name:'Stesso titolo', title:'', target, turns:[], sequence:0, draft:'A'};
    const raw = JSON.stringify([old, {...old, projectId:'proj_2', draft:'B'}]);
    const {setItem} = h.g.localStorage;
    setItem(key, raw);
    const ui = montaChat(h);
    ui.input.value = 'Bozza in corso';
    ui.input.fire('input');
    const rows = () => ui.host.querySelectorAll('.chat-archivio-gruppo .chat-archivio-voce');
    assert.equal(rows().length, 2);
    h.g.localStorage.setItem = () => { throw Error('Scrittura fallita'); };
    rows()[1].click();
    assert.equal(h.g.localStorage.getItem(key), raw);
    assert.equal(ui.input.value, 'Bozza in corso');
    assert.match(ui.host.querySelector('.chat-materiali-stato').textContent, /Scrittura fallita/);
    h.g.localStorage.setItem = setItem;
    rows()[1].click();
    assert.equal(ui.input.value, 'B');
    assert.equal(rows().length, 1);
    assert.deepEqual(JSON.parse(h.g.localStorage.getItem(key))[0], old);
    ui.host.querySelector('.chat-archivio-voce[aria-current=false]').click();
    assert.equal(ui.input.value, 'Bozza in corso');
});

test('richiesta personale: anteprima, nessuna chiamata alla scelta, riapertura con altro tema e angoli della Differenziazione', async t => {
    const api = disk(t), first = renderer(api), a = montaChat(first);
    const select = a.host.querySelector('.chat-materiali-richieste select');
    assert.equal(a.host.querySelectorAll('.chat-materiali-richieste select').length, 1);
    const groups = select.querySelectorAll('optgroup');
    assert.deepEqual(groups.map(g => g.getAttribute('label')), ['Preset', 'I miei prompt']);
    for (const g of groups) assert.equal(g.children.at(-1).textContent, 'Gestisci');
    select.value = 'preset:1'; select.fire('change');
    assert.equal(first.ctx.type, 'open');
    const subject = a.host.querySelector('.chp-topic input');
    for (const value of ['e', 'eva', 'evaporazione']) { subject.value = value; subject.fire('input'); }
    assert.match(a.input.value, /Su evaporazione, prepara sei domande/);
    assert.match(a.host.querySelector('.chat-materiali-distribuzione').textContent, /6 in totale.*2 Causa.*2 Confronto.*2 Applicazione/i);
    select.value = 'personal:new'; select.fire('change');
    const dialog = first.g.document.body.querySelector('dialog');
    const name = dialog.querySelector('.chp-editor input');
    name.value = 'Tre tagli'; name.fire('input');
    assert.match(dialog.querySelector('textarea').value, /\{argomento\}/);
    dialog.querySelector('.chp-ok').click();
    first.ctx.sources = [{ title: 'Lezione A', text: 'Testo della lezione A.' }];
    const response = wire('open', ['causa','causa','confronto','confronto','applicazione','applicazione'].map(angle => ({...esempi.open, angle})));
    first.answer = () => response;
    assert.equal(first.calls.length, 0);
    const generated = await first.chat.generate();
    assert.ok(generated?.saved, generated?.error);
    const payload = first.calls[0].payload;
    for (const key of ['causa','confronto','applicazione']) {
        assert.ok(payload.systemInstruction.parts[0].text.includes('Per il gruppo «' + key + '» soltanto: ' + first.g.openQuestionsAngleBlock(key)),
            'il testo del gruppo usa proprio il blocco della Differenziazione per ' + key);
    }
    assert.deepEqual(JSON.parse(payload.contents.at(-1).parts[0].text).angoli, { causa: 2, confronto: 2, applicazione: 2 });

    const second = renderer(api);
    second.g.localStorage = first.g.localStorage;
    const b = montaChat(second), my = b.host.querySelector('.chat-materiali-richieste select');
    my.value = 'personal:0'; my.fire('change');
    const topic = b.host.querySelector('.chp-topic input');
    topic.value = 'condensazione'; topic.fire('input');
    second.answer = () => response;
    const result = await second.chat.generate();
    assert.ok(result?.saved);
    assert.doesNotMatch(JSON.stringify(second.calls[0].payload), /evaporazione|Lezione A/);
    assert.match(JSON.stringify(second.calls[0].payload), /condensazione/);
    assert.equal(second.calls.length, 1);
    assert.equal(await second.chat.generate('Sette domande: due di causa e due di confronto'), null);
    assert.equal(second.calls.length, 1, 'totale incoerente corretto prima dell’invio');
});

test('slash completa il preset nella bozza e intercetta Invio prima della generazione', t => {
    const h = renderer(disk(t)), ui = montaChat(h);
    ui.input.value = '/cartoncini evaporazione'; ui.input.fire('input');
    assert.equal(ui.host.querySelector('.chp-suggestions').hidden, false);
    const event = ui.input.fire('keydown', { key: 'Enter' });
    assert.ok(event.defaultPrevented);
    assert.equal(h.calls.length, 0);
    assert.match(ui.input.value, /quiz su evaporazione/);
    assert.equal(ui.host.querySelector('.chp-suggestions').hidden, true);
    assert.equal(h.ctx.type, 'mc');
});

test('smontare e rimontare il bento ricrea il selettore e conserva formato e consegna della chat attuale', async t => {
    const h = renderer(disk(t)), a = montaChat(h);
    const menu = a.host.querySelector('.chat-materiali-richieste select');
    menu.value = 'preset:0'; menu.fire('change');
    assert.equal(h.ctx.type, 'summary');
    a.input.value = 'Sintesi sul vapore'; a.input.fire('input');
    h.ctx.type = 'mc'; // default del select appena ricostruito dal bento
    const b = montaChat(h);
    assert.equal(h.ctx.type, 'summary');
    assert.equal(b.input.value, 'Sintesi sul vapore');
    h.answer = () => JSON.stringify({type: 'summary', title: 'Vapore', blocks: [{ tag: 'p', text: 'Sintesi.' }]});
    const material = await h.chat.generate();
    assert.ok(material?.saved);
    assert.equal(material.material.type, 'summary');
});

test('sintesi dalla chat: con e senza fonte, kit Markdown dal turno originale e riscrittura richiesta al modello', async t => {
    const h = renderer(disk(t)), ui = montaChat(h);
    h.ctx.type = 'summary';
    h.chat.refresh();
    const source = { title: 'Esperimento', text: 'Il vetro si è appannato.' };
    h.ctx.sources = [source];
    h.answer = () => '# Kit\n## Sintesi\n### Osservazione\nIl vetro si è appannato.\n\nSono comparse gocce.\n## Flashcard\nAltri dettagli.';
    const dialog = await h.chat.ask('Presenta il risultato in tre paragrafi');
    h.ctx.sources = [];
    const local = await h.chat.generate('', dialog.id);
    assert.ok(local?.saved, local?.error);
    assert.equal(h.calls.length, 1, 'il kit non viene inviato nuovamente');
    assert.equal(local.context.sources[0].text, source.text);
    assert.equal(local.material.paragraphs, 2);
    assert.equal(local.material.paragraphTarget, 3);
    assert.doesNotMatch(JSON.stringify(local.material.blocks), /Altri dettagli/);
    assert.match(ui.host.querySelector('.chat-materiali-documento').textContent, /8 parole.*2 paragrafi.*Paragrafi richiesti: 3/);
    assert.equal((await h.chat.generate('', dialog.id)).documentId, local.documentId);
    assert.equal(h.calls.length, 1);
    assert.ok(await h.chat.open(local.id));
    await new Promise(setImmediate);
    assert.equal(h.g.MappAIDocEditor.kind(), 'synthesis');
    const summary = { type: 'summary', title: 'Risultati', blocks: [{ tag: 'p', text: 'Risultato breve.' }] };
    h.answer = () => JSON.stringify(summary);
    const rewritten = await h.chat.generate('Riduci a un paragrafo', dialog.id);
    assert.ok(rewritten?.saved);
    const reduced = h.calls.at(-1).payload;
    assert.equal(JSON.parse(reduced.contents.at(-1).parts[0].text).rispostaScelta, dialog.text);
    assert.equal(JSON.parse(reduced.contents.at(-1).parts[0].text).fonti[0].testo, source.text);
    const noSource = await h.chat.generate('Sintesi su un altro tema in 120–150 parole');
    assert.ok(noSource?.saved);
    assert.equal(noSource.context.sources.length, 0);
    const request = JSON.parse(h.calls.at(-1).payload.contents.at(-1).parts[0].text);
    assert.equal(request.quantitaTotale, undefined);
    assert.equal(request.fonti, undefined);
    h.ctx.sources = [source];
    assert.ok((await h.chat.generate('Riassumi il documento in due paragrafi'))?.saved);
    assert.match(h.calls.at(-1).payload.systemInstruction.parts[0].text, /passaggi delle fonti/);
    assert.equal(JSON.parse(h.calls.at(-1).payload.contents.at(-1).parts[0].text).fonti[0].testo, source.text);
    h.finishReason = 'MAX_TOKENS';
    const partial = await h.chat.generate('Prepara una sintesi nuova');
    assert.equal(partial.material.partial, true);
    assert.equal(partial.saved, undefined);
    assert.ok((await h.chat.save(partial.id)).saved);
});

test('cartoncino QR nella chat: quattro alternative leggibili, soluzione D e regola mantenuta sul disco', async t => {
    const api = disk(t), h = renderer(api), ui = montaChat(h);
    const select = ui.host.querySelector('.chat-materiali-richieste select');
    select.value = 'preset:2'; select.fire('change');
    assert.equal(h.ctx.type, 'mc');
    h.ctx.sources = [{ title: 'Fonte', text: 'L’acqua evapora.' }];
    h.answer = () => wire('mc', [{ question: 'Quale?', options: ['A. x', 'B. y', 'C. z', 'D. acqua'], correctIndex: 3 }]);
    const reply = await h.chat.generate();
    assert.ok(reply?.saved);
    const quiz = ui.host.querySelector('.chat-materiali-opzioni');
    assert.equal(quiz.type, 'A');
    assert.deepEqual(quiz.querySelectorAll('li').map(el => el.textContent.trim()), ['x', 'y', 'z', 'acqua Corretta']);
    const sets = (await api.loadVault(reply.saved.vaultPath)).data.studySets;
    assert.equal(sets[0].qr, true);
    assert.deepEqual(sets[0].items[0].options, ['x', 'y', 'z', 'acqua']);
    assert.equal(sets[0].items[0].correct, 'acqua');
    const sheet = (withKey) => require('cheerio').load(h.g.buildQuizSetHtml(sets[0], { includeBar: false, includeAnswers: withKey }));
    const student = sheet(false), teacher = sheet(true);
    assert.deepEqual(student('.quiz-options li').map((_i, el) => student(el).find('span').first().text().trim()).get(), ['A', 'B', 'C', 'D']);
    assert.equal(student('.answer-key, #qp-set').length, 0);
    assert.match(teacher('.answer-key').text(), /D\)\s*acqua/);
});

test('chat montata · consegna dal compositore, tre schede espandibili, ogni editor si apre sul proprio documento', async t => {
    const h = renderer(disk(t)), { host, action, input } = montaChat(h);
    h.ctx.type = 'flashcards';
    h.chat.refresh();
    const cards = Array.from({ length: 15 }, (_, i) => ({ front: 'Fronte ' + (i + 1), back: 'Retro ' + (i + 1) }));
    h.answer = () => wire('flashcards', cards);
    input.value = 'Crea 15 flashcard sui cambiamenti di stato';
    input.focus();
    input.fire('input');
    const shiftEnter = input.fire('keydown', { key: 'Enter', shiftKey: true });
    assert.ok(!shiftEnter.defaultPrevented);
    assert.equal(h.calls.length, 0, 'Maiusc+Invio consente di andare a capo');
    assert.equal(action('generate').textContent.trim(), 'Genera materiale');
    assert.equal(input.fire('keydown', { key: 'Enter' }).defaultPrevented, true);
    await new Promise(setImmediate);
    assert.equal(h.g.document.activeElement, input);
    const first = host.querySelector('[data-role="model"]');
    const visible = () => first.querySelectorAll('.chat-materiali-scheda').filter(el => !el.closest('[hidden]'));
    assert.equal(visible().length, 3);
    assert.match(visible()[0].textContent, /Fronte 1/);
    assert.match(visible()[0].textContent, /Retro 1/);
    assert.match(action('expand', first).textContent, /15/);
    action('expand', first).click();
    assert.equal(action('expand', first).getAttribute('aria-expanded'), 'true');
    assert.equal(visible().length, 15);
    assert.match(visible().at(-1).textContent, /Retro 15/);
    assert.equal(h.calls.length, 1);
    assert.equal(action('convert', first), null);
    assert.equal(action('open', first).textContent.trim(), 'Apri EDITOR');

    h.ctx.type = 'open';
    h.chat.refresh();
    h.answer = () => wire('open');
    const openTurn = await h.chat.generate('Crea una domanda aperta');
    const turns = host.querySelectorAll('[data-role="model"]');
    assert.equal(turns.length, 2);
    const sheets = turns[1].querySelectorAll('.chat-materiali-scheda');
    assert.equal(sheets.length, 1);
    assert.match(sheets[0].textContent, /traccia/i);
    assert.ok(sheets[0].textContent.includes(esempi.open.guide));
    action('open', turns[0]).click();
    await new Promise(setImmediate);
    assert.equal(h.g.MappAIDocEditor.kind(), 'flashcards', 'il primo pulsante apre il primo materiale');
    action('open', host.querySelectorAll('[data-role="model"]')[1]).click();
    await new Promise(setImmediate);
    assert.equal(h.g.MappAIDocEditor.kind(), 'openq');
    assert.equal(h.opened.at(-1), 'oq:' + openTurn.documentId);
    assert.equal(h.calls.length, 2, 'l’apertura e l’espansione sono locali');
});

test('Apri Banco dal turno aspetta ELABORA e trasmette il riferimento della sintesi senza rigenerarla', async t => {
    const h = renderer(disk(t));
    h.ctx.type = 'summary';
    const ui = montaChat(h);
    h.answer = () => JSON.stringify({ type: 'summary', title: 'Evaporazione', blocks: [{ tag: 'p', text: 'Una prova.' }] });
    const turn = await h.chat.generate('Scrivi una sintesi breve');
    let richiesta, termina;
    h.g.MappAIElaboraConsole.open = async options => {
        richiesta = options;
        const registro = await h.g.MappAIChatMaterialiVault.readReview(options.bancoChat.ref);
        assert.equal(registro.documentId, turn.documentId);
        return new Promise(resolve => { termina = resolve; });
    };
    ui.action('review', ui.host.querySelector('[data-role="model"]')).click();
    await new Promise(setImmediate);
    assert.equal(richiesta.materialeChat, 'disk:Materiale Studio/Sintesi-chat-' + turn.documentId + '.html');
    assert.equal(richiesta.bancoChat.ref.documentId, turn.saved.documentId);
    assert.equal(richiesta.bancoChat.ref.vaultPath, turn.saved.vaultPath);
    assert.equal(richiesta.bancoChat.ref.projectId, turn.saved.projectId);
    assert.equal(await h.chat.open(turn.id), null, 'il secondo clic attende il montaggio del primo');
    termina(true);
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 1);
});

test('chat montata · spiegazione formattata, conversione per formato e un solo pulsante editor al successo', async t => {
    const h = renderer(disk(t)), { host, input, action } = montaChat(h);
    input.value = 'Spiegami la condensazione';
    input.fire('input');
    h.answer = () => '**Condensazione**\n\n- Vapore\n- Gocce';
    action('ask').click();
    await new Promise(setImmediate);
    const source = () => host.querySelector('[data-role="model"]');
    assert.ok(source().querySelectorAll('strong').some(s => s.textContent === 'Condensazione'));
    assert.deepEqual(source().querySelectorAll('li').map(el => el.textContent), ['Vapore', 'Gocce']);
    h.answer = () => 'Risposta inutilizzabile';
    action('convert', source()).click();
    await new Promise(setImmediate);
    assert.ok(action('convert', source()), 'la spiegazione resta utilizzabile se il modello fallisce');
    h.answer = () => wire('tf');
    action('convert', source()).click();
    action('convert', source())?.click();
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 3, 'la conversione non si duplica sul doppio clic');
    assert.equal(host.querySelectorAll('[data-role="user"]').length, 1, 'i gesti della UI non sono messaggi del docente');
    assert.ok(!host.textContent.includes('Prepara il materiale dalla risposta scelta.'));
    assert.equal(action('convert', source()), null);
    assert.match(source().textContent, /materiale creato/i);
    const result = host.querySelectorAll('[data-role="model"]').at(-1);
    const jump = source().querySelector('a[data-action="jump"]');
    assert.equal(jump.getAttribute('href'), '#' + result.id);
    jump.click();
    assert.equal(h.g.document.activeElement, result);
    assert.equal(h.calls.length, 3);
    assert.deepEqual(h.opened, [], 'il link mostra la scheda nella conversazione');
    assert.deepEqual(result.querySelectorAll('button').map(b => b.dataset.action), ['open', 'review']);
    assert.ok(action('open', result));
    assert.match(result.querySelector('.chat-materiali-scheda').textContent, /Falso/);
    h.ctx.type = 'mc';
    h.chat.refresh();
    assert.match(action('convert', source()).textContent, /scelta multipla/i);
    h.answer = () => wire('mc');
    action('convert', source()).click();
    await new Promise(setImmediate);
    const mc = host.querySelector('[data-type="mc"]');
    const secondJump = source().querySelector('[data-action="jump"]');
    secondJump.click();
    assert.equal(h.g.document.activeElement, mc.closest('[data-turn]'));
    assert.equal(mc.querySelectorAll('.chat-materiali-opzioni li').length, 3);
    assert.ok(mc.querySelector('.chat-materiali-corretta').closest('li').textContent.includes(esempi.mc.options[1]));
    assert.match(mc.textContent, /corretta|soluzione/i);
    h.ctx.type = 'tf';
    h.chat.refresh();
    assert.equal(action('convert', source()), null, 'tornando al formato già ottenuto la spiegazione resta convertita');
    source().querySelector('[data-action="jump"]').click();
    assert.equal(h.g.document.activeElement, result, 'ripristina il riferimento al V/F anche a parità di etichetta');
    assert.equal(host.querySelectorAll('[data-action="open"]').length, 2);
    assert.equal(h.calls.length, 4);
});

test('chat montata · risposta parziale e fallimento del salvataggio si recuperano sullo stesso turno', async t => {
    const api = disk(t), h = renderer(api), { host, action } = montaChat(h);
    h.answer = () => 'La condensazione è un passaggio di stato.';
    const source = await h.chat.ask('Spiegami la condensazione');
    h.answer = () => wire('tf');
    const partial = await h.chat.generate('Prepara tre affermazioni', source.id);
    const turn = id => host.querySelector('[data-turn="' + id + '"]');
    assert.match(turn(partial.id).textContent, /1\s+su\s+3/);
    assert.equal(action('open', turn(partial.id)), null);
    assert.equal(action('convert', turn(source.id)), null);
    assert.doesNotMatch(turn(source.id).textContent, /materiale creato/i);
    const jump = () => turn(source.id).querySelector('a[data-action="jump"]');
    assert.equal(jump().getAttribute('href'), '#' + turn(partial.id).id);
    jump().click();
    assert.equal(h.g.document.activeElement, turn(partial.id));
    const saveFile = api.saveVaultFile;
    api.saveVaultFile = async () => ({ ok: false, error: 'Scrittura interrotta' });
    action('save', turn(partial.id)).click();
    await new Promise(setImmediate);
    assert.match(action('save', turn(partial.id)).textContent, /riprova/i);
    assert.match(turn(partial.id).textContent, /scrittura del materiale non riuscita/i);
    assert.equal(action('open', turn(partial.id)), null);
    api.saveVaultFile = saveFile;
    action('save', turn(partial.id)).focus();
    action('save', turn(partial.id)).click();
    await new Promise(setImmediate);
    assert.deepEqual(turn(partial.id).querySelectorAll('button').map(b => b.dataset.action), ['open', 'review']);
    assert.ok(action('open', turn(partial.id)));
    assert.equal(h.g.document.activeElement, action('open', turn(partial.id)), 'il pulsante di salvataggio cede il focus all’editor');
    assert.match(turn(source.id).textContent, /materiale creato/i);
    assert.equal(h.calls.length, 2);
    assert.equal(host.querySelectorAll('[data-role="model"]').length, 2);
});

test('chat montata · in inglese l’azione del compositore e quella del documento usano il dizionario UI', async t => {
    const h = renderer(disk(t)), { host, action, input } = montaChat(h, 'en');
    assert.equal(action('ask').textContent, 'Reply in chat');
    assert.match(action('generate').textContent, /generate|create/i);
    input.value = 'Prepare one question';
    input.fire('input');
    action('generate').click();
    await new Promise(setImmediate);
    assert.match(action('open').textContent, /open editor/i);
    assert.doesNotMatch(host.textContent, /Rispondi in chat|Apri EDITOR|Tu\b/);
    assert.equal(h.calls.length, 1);
});

test('chat montata · PDF e DOCX passano dalla bozza rimovibile alle fonti usate della conversazione', async t => {
    const h = renderer(disk(t)), { host, action, input } = montaChat(h);
    const picker = host.querySelector('input[type="file"]');
    const attachments = host.querySelector('.chat-materiali-allegati');
    const used = host.querySelector('aside.chat-materiali-fonti-usate');
    assert.equal(attachments.hidden, true);
    assert.equal(used.hidden, true);
    assert.equal(picker.getAttribute('accept'), '.pdf,.docx');
    assert.ok(picker.getAttribute('multiple') != null);
    assert.ok(input.getAttribute('placeholder'));
    assert.equal(input.rows, 1);
    assert.equal(host.querySelector('label.sr-only').htmlFor, input.id);
    const pdf = { name: 'Unità A.PDF' }, docx = { name: 'Parte <due>.docx' };
    const reads = [];
    h.g.MappAICostruisci.preparaContestoChatMateriali = async files => {
        reads.push(Array.from(files));
        return { ...h.ctx, sources: files.map(file => ({title: file.name, text: 'Contenuto di ' + file.name})) };
    };
    let pickerClicks = 0;
    picker.addEventListener('click', () => pickerClicks++);
    action('attach').click();
    assert.equal(pickerClicks, 1);
    picker.files = [pdf, docx, { name: 'appunti.txt' }];
    picker.fire('change');
    assert.match(host.querySelector('[role="status"]').textContent, /appunti\.txt/);
    assert.equal(reads.length, 0);
    assert.equal(attachments.hidden, false);
    assert.deepEqual(attachments.children.map(li => li.dataset.formato), ['pdf', 'docx']);
    assert.equal(attachments.querySelector('[data-formato="docx"] .chat-materiali-file-nome').textContent, docx.name);
    assert.match(action('remove-file').textContent, /Unità A\.PDF/);
    action('remove-file').click();
    assert.equal(h.g.document.activeElement, action('remove-file'));
    action('attach').click();
    picker.files = [pdf];
    picker.fire('change');
    const request = () => JSON.parse(h.calls.at(-1).payload.contents.at(-1).parts[0].text);
    h.answer = () => 'Iniziamo dalla prima unità.';
    await h.chat.ask('Confronta i documenti');
    assert.deepEqual(request().fonti.map(f => f.titolo), [docx.name, pdf.name]);
    assert.ok(attachments.hidden);
    assert.ok(!used.hidden);
    assert.equal(used.querySelectorAll('button').length, 0);
    const sourceNames = () => used.querySelectorAll('li').map(item => item.getAttribute('title'));
    assert.deepEqual(sourceNames(), [docx.name, pdf.name]);
    assert.equal(used.querySelector('.chat-materiali-file-nome').textContent, docx.name);
    action('attach').click();
    picker.files = [{ ...docx }, { ...pdf }];
    picker.fire('change');
    assert.ok(attachments.hidden, 'rileggere gli stessi file non li duplica nella bozza');
    h.answer = () => wire(h.ctx.type);
    await h.chat.generate('Prepara una domanda');
    assert.deepEqual(request().fonti.map(f => f.titolo), [docx.name, pdf.name]);
    assert.deepEqual(sourceNames(), [docx.name, pdf.name]);
    h.ctx.classId = 'altra-classe';
    h.chat.contextChanged();
    assert.ok(used.hidden);
    await h.chat.generate('Prepara una domanda per un’altra classe');
    assert.ok(!request().fonti);
    assert.deepEqual(reads, [[docx, pdf], [docx, pdf], []]);
});

test('chat montata · una risposta fallita conserva il nuovo allegato in bozza fino al primo invio riuscito', async t => {
    const h = renderer(disk(t)), { host, action } = montaChat(h);
    const attach = file => {
        action('attach').click();
        const picker = host.querySelector('input[type="file"]');
        picker.files = [file];
        picker.fire('change');
    };
    const draft = host.querySelector('.chat-materiali-allegati');
    const used = host.querySelector('.chat-materiali-fonti-elenco');
    h.g.MappAICostruisci.preparaContestoChatMateriali = async files => ({
        ...h.ctx, sources: files.map(file => ({ title: file.name, text: 'Una fonte.' }))
    });
    attach({ name: 'Prima.pdf' });
    await h.chat.ask('Leggi la prima fonte');
    attach({ name: 'Seconda.docx' });
    h.answer = () => { throw new Error('Modello occupato'); };
    assert.equal(await h.chat.generate('Prepara una scheda'), null);
    assert.deepEqual(used.children.map(el => el.getAttribute('title')), ['Prima.pdf']);
    assert.deepEqual(draft.children.map(el => el.getAttribute('title')), ['Seconda.docx']);
    h.answer = () => wire(h.ctx.type);
    assert.ok((await h.chat.generate('Prepara una scheda')).saved);
    assert.deepEqual(used.children.map(el => el.getAttribute('title')), ['Prima.pdf', 'Seconda.docx']);
    assert.equal(draft.children.length, 0);
});

test('chat montata · fonte illeggibile conserva bozza e tile, cambiar classe scarta anche una selezione in corso', async t => {
    const h = renderer(disk(t)), { host, action, input } = montaChat(h);
    const picker = host.querySelector('input[type="file"]');
    const attachments = host.querySelector('.chat-materiali-allegati');
    action('attach').click();
    picker.files = [{ name: 'Foglio.docx' }];
    picker.fire('change');
    input.value = 'Crea una scheda';
    input.fire('input');
    h.g.MappAICostruisci.preparaContestoChatMateriali = async () => { throw new Error('Foglio.docx illeggibile'); };
    action('generate').click();
    await new Promise(setImmediate);
    assert.equal(h.calls.length, 0);
    assert.equal(input.value, 'Crea una scheda');
    assert.equal(attachments.children.length, 1);
    assert.ok(host.querySelector('.chat-materiali-fonti-usate').hidden);
    assert.match(host.querySelector('[role="status"]').textContent, /Foglio\.docx/);
    action('attach').click();
    h.ctx.classId = 'classe-altra';
    h.chat.contextChanged();
    picker.files = [{ name: 'Altro.pdf' }];
    picker.fire('change');
    assert.equal(attachments.hidden, true);
    assert.equal(attachments.children.length, 0);
    assert.equal(input.value, '');
    assert.equal(h.calls.length, 0);
    action('attach').click();
    picker.files = [{ name: 'Solo per la seconda classe.pdf' }];
    picker.fire('change');
    assert.equal(attachments.children.length, 1);
    h.ctx.classId = 'terza-classe';
    h.g.MappAICostruisci.preparaContestoChatMateriali = async files => {
        assert.equal(files.length, 0, 'l’identità della destinazione si controlla anche al momento dell’invio');
        return { ...h.ctx, sources: [] };
    };
    assert.ok((await h.chat.generate('Una domanda per la terza classe'))?.saved);
    assert.equal(attachments.children.length, 0);
});

for (const provider of ['google', 'infomaniak']) {
    test('chat materiali · ' + provider + ' genera i quattro formati e riapre le modifiche in una nuova sessione', async t => {
        const api = disk(t), h = renderer(api, provider), generated = {};
        for (const type of Object.keys(esempi)) {
            h.ctx.type = type;
            const turn = await h.chat.generate('Prepara un elemento sui cambiamenti di stato');
            assert.ok(turn?.saved, type + ': il documento deve risultare scritto');
            generated[type] = turn.saved;
            const call = h.calls.at(-1);
            assert.equal(call.phase.provider, provider);
            assert.equal(call.phase.model, 'modello-materiali');
            assert.equal(call.phase.phase, 'materiali');
            assert.equal(call.phase.projectId, turn.saved.projectId);
            assert.notEqual(call.phase.vaultPath, '/autre-classe');
            const user = JSON.parse(call.payload.contents.at(-1).parts[0].text);
            assert.equal(user.classe, h.ctx.className);
            assert.equal(user.materia, h.ctx.discipline);
            assert.ok(!user.fonti);
            assert.doesNotMatch(JSON.stringify(call.payload), /confidentielle/);
            const opened = await h.chat.open(turn.id);
            assert.ok(opened, 'Apri in ELABORA: ' + type);
            const editor = h.g.MappAIDocEditor;
            assert.ok(editor.haDocumento(), type);
            if (type === 'tf' || type === 'mc') editor.setCorrect(0, 0);
            else h.editField(type === 'open' ? 'guide' : 'answer', 'Correzione del docente.');
            await editor.save();
            assert.equal(editor.hasUnsaved(), false, type);
        }
        assert.equal(h.calls.length, 4, 'una chiamata materiali per documento');
        assert.equal(new Set(Object.values(generated).map(x => x.vaultPath)).size, 1);
        const again = renderer(api, provider);
        await again.g.directLoadVault(generated.open.vaultPath);
        const db = again.g.appState.db;
        assert.equal(db.nodes.length, 0);
        const read = type => Editor.docFromSet(db.studySets.find(s => s.id === generated[type].documentId));
        assert.equal(read('tf').items[0].answer, 'Vero');
        assert.equal(read('mc').items[0].answer, esempi.mc.options[0]);
        assert.equal(read('flashcards').items[0].answer, 'Correzione del docente.');
        const sheet = db.chatOpenSheets.find(s => s.id === generated.open.documentId);
        assert.equal(sheet.items[0].guide, 'Correzione del docente.');
        const files = await api.vaultMaterialsList({ vaultPath: generated.open.vaultPath });
        const studentPage = files.files.find(f => f.name.endsWith('.html'));
        assert.ok(studentPage);
        const folder = path.join(generated.open.vaultPath, 'Materiale Studio');
        const studentHtml = fs.readFileSync(path.join(folder, studentPage.name), 'utf8');
        assert.match(studentHtml, /il vapore forma gocce/);
        assert.doesNotMatch(studentHtml, /Correzione del docente|id="qp-set"/);
        const teacherHtml = fs.readFileSync(path.join(folder, 'Sorgenti', studentPage.name), 'utf8');
        assert.equal(again.g.MappAIQuizPrint.setFromHtml(teacherHtml).items[0].guide, 'Correzione del docente.');
        assert.equal(again.calls.length, 0);
    });
}

test('chat materiali · sola scheda aperta in un progetto senza mappa', async t => {
    const api = disk(t), first = renderer(api);
    first.ctx.type = 'open';
    const turn = await first.chat.generate('Prepara una domanda aperta');
    assert.ok(turn?.saved);
    const next = renderer(api);
    await next.g.MappAIChatMaterialiVault.open({ ...turn.saved, type: 'open' });
    assert.equal(next.g.appState.db.studySets.length, 0);
    assert.equal(next.g.MappAIDocEditor.kind(), 'openq');
    assert.match(next.editorHost.innerHTML, /il vapore forma gocce/);
    assert.doesNotMatch(next.editorHost.innerHTML, /non dichiara macro-aree/);
    assert.deepEqual(Editor.validateOpenDoc(next.g.appState.db.chatOpenSheets[0], { senzaMappa: true }), []);
});

test('chat materiali · dopo un’interruzione alla prima scrittura del foglio allievo la riapertura recupera la sorgente', async t => {
    const api = disk(t), first = renderer(api);
    first.ctx.type = 'open';
    const write = api.saveVaultFile;
    let studentPath;
    api.saveVaultFile = async args => {
        if (/^Materiale Studio\/Scheda-chat-[\w-]+\.html$/.test(args.relPath)) {
            studentPath = path.join(args.vaultPath, args.relPath);
            return { ok: false, error: 'scrittura del foglio allievo interrotta' };
        }
        return write(args);
    };
    const turn = await first.chat.generate('Prepara una domanda aperta');
    assert.ok(turn?.material && !turn.saved);
    assert.ok(studentPath);
    assert.equal(fs.existsSync(studentPath), false);
    const sourcePath = path.join(path.dirname(studentPath), 'Sorgenti', path.basename(studentPath));
    const source = first.g.MappAIQuizPrint.setFromHtml(fs.readFileSync(sourcePath, 'utf8'));
    assert.equal(source.id, turn.documentId);
    assert.equal(source.items[0].guide, esempi.open.guide);
    assert.equal(first.calls.length, 1);

    api.saveVaultFile = write;
    const [project] = await api.getAllVaults();
    const next = renderer(api);
    await next.g.directLoadVault(project.fullPath);
    const sheets = next.g.appState.db.chatOpenSheets;
    assert.equal(sheets.length, 1);
    assert.equal(sheets[0].id, source.id);
    assert.equal(sheets[0].items[0].guide, esempi.open.guide);
    next.g.MappAIDocEditor.openOpenQuestions(source.id);
    assert.equal(next.g.MappAIDocEditor.kind(), 'openq');
    const html = fs.readFileSync(studentPath, 'utf8');
    assert.match(html, /il vapore forma gocce/);
    assert.doesNotMatch(html, /Spiega il raffreddamento|id="qp-set"/);
    assert.equal(next.calls.length, 0);
});

for (const type of ['flashcards', 'open']) {
    test('chat materiali · ' + type + ' conserva come non salvate le modifiche digitate durante la scrittura', async t => {
        const api = disk(t), h = renderer(api);
        h.ctx.type = type;
        const turn = await h.chat.generate('Prepara un elemento');
        await h.chat.open(turn.id);
        const editor = h.g.MappAIDocEditor, field = type === 'open' ? 'guide' : 'answer';
        h.editField(field, 'Prima versione del docente.');
        if (type === 'open') h.editField('question', 'Prima domanda sul foglio?');
        const write = api.saveVaultFile, started = Promise.withResolvers(), release = Promise.withResolvers();
        api.saveVaultFile = async args => {
            started.resolve();
            await release.promise;
            return write(args);
        };
        const firstSave = editor.save();
        await started.promise;
        h.editField(field, 'Seconda versione del docente.');
        if (type === 'open') h.editField('question', 'Seconda domanda sul foglio?');
        release.resolve();
        await firstSave;
        assert.equal(editor.hasUnsaved(), true);

        const savedAnswer = async () => {
            const next = renderer(api);
            await next.g.directLoadVault(turn.saved.vaultPath);
            const db = next.g.appState.db;
            return type === 'open' ? db.chatOpenSheets[0].items[0].guide : Editor.docFromSet(db.studySets[0]).items[0].answer;
        };
        assert.equal(await savedAnswer(), 'Prima versione del docente.');
        const studentHtml = () => fs.readFileSync(path.join(turn.saved.vaultPath, 'Materiale Studio',
            'Scheda-chat-' + turn.documentId + '.html'), 'utf8');
        if (type === 'open') {
            assert.match(studentHtml(), /Prima domanda sul foglio/);
            assert.doesNotMatch(studentHtml(), /Seconda domanda sul foglio/);
        }
        api.saveVaultFile = write;
        await editor.save();
        assert.equal(editor.hasUnsaved(), false);
        assert.equal(await savedAnswer(), 'Seconda versione del docente.');
        if (type === 'open') assert.match(studentHtml(), /Seconda domanda sul foglio/);
    });
}

test('chat materiali · due spiegazioni, conversione del primo turno e precisazione della quantità', async t => {
    const h = renderer(disk(t));
    h.ctx.sources = [{ title: 'Osservazione', text: 'Le gocce sul vetro freddo.' }];
    h.answer = () => 'Il primo tema è la condensazione.';
    const first = await h.chat.ask('Spiegami la condensazione');
    h.answer = () => 'Il secondo tema è l’evaporazione.';
    await h.chat.ask('Spiegami anche l’evaporazione');
    h.answer = () => wire('tf', [esempi.tf, { statement: 'Il vapore può condensare.', truth: true }]);
    const two = await h.chat.generate('Ricava due affermazioni da questa risposta', first.id);
    assert.ok(two?.saved);
    const selectedPayload = h.calls[2].payload;
    const req = JSON.parse(selectedPayload.contents.at(-1).parts[0].text);
    assert.equal(req.rispostaScelta, first.text);
    assert.equal(req.fonti[0].testo, h.ctx.sources[0].text);
    assert.doesNotMatch(JSON.stringify(selectedPayload), /evaporazione/);
    const partial = await h.chat.generate('Fanne tre');
    assert.equal(partial.material.requested, 3);
    assert.equal(partial.material.items.length, 2);
    assert.equal(partial.saved, undefined);
    assert.ok((await h.chat.save(partial.id))?.saved);
    assert.equal(h.calls.length, 4, 'salvare la risposta parziale è locale');
});

test('chat materiali · una risposta strutturata si salva direttamente e il retry conserva l’identità', async t => {
    const api = disk(t), h = renderer(api);
    const source = await h.chat.ask('Proponi una domanda');
    assert.ok(source.material && !source.saved);
    const write = api.saveVaultFile;
    const files = [];
    api.saveVaultFile = async args => {
        files.push(args.relPath);
        return files.length === 1 ? { ok: false, error: 'disco occupato' } : write(args);
    };
    assert.equal(await h.chat.generate('', source.id), null);
    assert.ok(!source.saved, 'il primo tentativo è fallito sul disco');
    const retried = await h.chat.save(source.id);
    assert.ok(retried?.saved);
    assert.equal(files[0], files[1]);
    assert.equal((await api.loadVault(retried.saved.vaultPath)).data.studySets.length, 1);
    const writesAfterRetry = files.length;
    await h.chat.save(source.id);
    assert.equal(files.length, writesAfterRetry);
    assert.equal(h.calls.length, 1, 'l’unica chiamata è quella del turno originale');
});

test('chat materiali · doppio clic e cambio di classe prima della risposta non scrivono nella classe sbagliata', async t => {
    const api = disk(t), h = renderer(api);
    let release;
    const started = Promise.withResolvers();
    h.answer = () => new Promise(resolve => { release = resolve; started.resolve(); });
    const waiting = h.chat.generate('Prepara una domanda');
    await started.promise;
    assert.equal(await h.chat.generate('Prepara una domanda'), null);
    h.ctx.classId = 'classe-nuova';
    h.ctx.className = '3ª media';
    h.chat.contextChanged();
    release(wire('tf'));
    assert.equal(await waiting, null);
    assert.equal(h.calls.length, 1);
    assert.deepEqual(await api.getAllVaults(), []);
    h.answer = () => wire('tf');
    const next = await h.chat.generate('Prepara una domanda');
    assert.ok(next?.saved);
    assert.notEqual(next.saved.projectId, h.calls[0].phase.projectId);
    const reopened = await api.loadVault(next.saved.vaultPath);
    assert.equal(reopened.data.classe, '3ª media');
});

test('chat materiali · una fonte illeggibile blocca l’invio, un errore del modello lascia la richiesta ripetibile', async t => {
    const api = disk(t), h = renderer(api);
    h.g.MappAICostruisci.preparaContestoChatMateriali = async () => { throw new Error('Fonte illeggibile'); };
    assert.equal(await h.chat.generate('Prepara una domanda'), null);
    assert.equal(h.calls.length, 0);
    delete h.g.MappAICostruisci.preparaContestoChatMateriali;
    h.answer = () => wire('mc');
    assert.equal(await h.chat.generate('Prepara una domanda'), null);
    assert.deepEqual(await api.getAllVaults(), []);
    h.answer = () => wire('tf');
    assert.ok((await h.chat.generate('Prepara una domanda'))?.saved);
    const last = h.calls.at(-1).payload;
    assert.equal(last.contents.length, 1, 'la richiesta fallita non diventa un turno di contesto');
});

test('chat materiali · un documento leggibile da una risposta troncata richiede conferma anche senza quantità', async t => {
    const api = disk(t), h = renderer(api);
    h.finishReason = 'MAX_TOKENS';
    const reply = await h.chat.generate('Prepara una scheda sui passaggi di stato');
    assert.ok(reply?.material?.partial);
    assert.equal(reply.material.requested, null);
    assert.equal(reply.material.items.length, 1);
    assert.equal(reply.saved, undefined);
    assert.deepEqual(await api.getAllVaults(), []);
    assert.ok((await h.chat.save(reply.id))?.saved);
});

test('prima risposta in chat · propone ogni flashcard in una scheda, conservando fronte, retro e testo da convertire', async t => {
    const api = disk(t), h = renderer(api), { host, action } = montaChat(h);
    const raw = ['Ecco le proposte per la classe.', '---', '**FLASHCARD 1**',
        '- **FRONTE:** Come si distinguono gli animali?', '- **RETRO:**',
        '• Eterotermi: dipendono dall’ambiente.', '• Omeotermi: regolano la temperatura.',
        '---', '### Flashcard 2', 'Fronte: Quale apparato?', 'Retro: Usa le branchie.',
        '---', 'Possiamo approfondire il secondo esempio.'].join('\n');
    h.answer = () => raw;
    const reply = await h.chat.ask('Creami 2 flash card sul regno animale.');
    const turn = host.querySelector('[data-turn="' + reply.id + '"]');
    const cards = turn.querySelectorAll('.chat-materiali-scheda');
    assert.equal(cards.length, 2);
    assert.equal(turn.querySelector('.chat-materiali-proposta').firstElementChild.textContent, 'Ecco le proposte per la classe.');
    assert.match(cards[0].textContent, /FLASHCARD 1.*FRONTE.*Come si distinguono/s);
    assert.deepEqual(cards[0].querySelectorAll('.chat-materiali-risposta li').map(li => li.textContent), [
        'Eterotermi: dipendono dall’ambiente.', 'Omeotermi: regolano la temperatura.'
    ]);
    assert.doesNotMatch(cards[1].textContent, /approfondire/);
    assert.match(turn.textContent, /Possiamo approfondire/);
    assert.equal(h.calls.length, 1);
    assert.deepEqual(await api.getAllVaults(), []);
    h.answer = () => wire('tf');
    action('convert', turn).click();
    await new Promise(setImmediate);
    assert.equal(JSON.parse(h.calls[1].payload.contents.at(-1).parts[0].text).rispostaScelta, raw);
});

test('prima risposta in chat · scelta multipla, vero/falso, aperte e sintesi hanno schede, le spiegazioni restano paragrafi', async t => {
    const h = renderer(disk(t)), { host } = montaChat(h, 'en');
    for (const [request, text, count] of [
        ['Give me 2 multiple-choice questions', '1. Which is a mammal?\nA) Trout\nB) Rabbit\nAnswer: B\n2. Where do trout live?\nA) In water\nB) On land\nAnswer: A', 2],
        ['Fammi due esercizi V/F', '1. I pesci respirano.\nSoluzione: Vero\n2. Le rane sono rettili.\nSoluzione: Falso', 2],
        ['Prepare two open-ended questions', 'Question: What is a habitat?\nAnswer: An environment.\nQuestion: Why does it matter?\nAnswer: It supports life.', 2],
        ['Riassumi in due paragrafi.', 'I mammiferi vivono in diversi habitat.\n\nGli anfibi vivono anche in acqua.', 1],
        ['Puoi farmi una sintesi?', 'Un mammifero respira con i polmoni.', 1],
        ['Proponi due flashcard', 'Ecco le carte.\n| Fronte | Retro |\n| --- | --- |\n| Esempio? | Coniglio |\n| Altro esempio? | Trota |\n\nPossiamo discuterne.', 2],
        ['Come posso spiegare gli habitat?', 'Due esempi da discutere:\n1. La foresta.\n2. Il lago.', 0]
    ]) {
        h.answer = () => text;
        const reply = await h.chat.ask(request);
        const turn = host.querySelector('[data-turn="' + reply.id + '"]');
        assert.equal(turn.querySelectorAll('.chat-materiali-scheda').length, count, request);
        if (request.includes('multiple-choice')) {
            assert.deepEqual(turn.querySelectorAll('ol[type="A"] li').map(opt => opt.textContent), ['Trout', 'Rabbit', 'In water', 'On land']);
        }
        if (request.startsWith('Riassumi')) assert.equal(turn.querySelectorAll('.chat-materiali-scheda p').length, 2);
        if (request.startsWith('Proponi')) {
            assert.deepEqual(turn.querySelectorAll('.chat-materiali-scheda .chat-materiali-risposta').map(el => el.textContent),
                ['RetroConiglio', 'RetroTrota']);
            assert.match(turn.textContent, /Possiamo discuterne/);
        }
    }
});

test('Banco chat · una proposta interrotta dopo la scrittura del documento recupera decisione e versione alla riapertura', async t => {
    const api = disk(t), h = renderer(api), vault = h.g.MappAIChatMaterialiVault;
    const ref = await vault.save({ title: 'Banco', projectId: 'proj_1796083200000', assertCurrent: () => true,
        context: { ...h.ctx, sources: [] }, document: { type: 'open', title: 'Esperimento', id: 'proposta-aperta',
            items: [{ question: 'Quando cambia?', guide: 'Prima' }, { question: 'Perché cambia?', guide: 'Invariata' }] } });
    const previous = await vault.readReview(ref);
    const { id, version } = previous.items[0];
    const issue = { id: 'issue-1', hasProposal: true, target: { kind: 'item', id, field: 'guide' },
        before: 'Prima', after: 'Guida corretta', evidence: [] };
    await vault.updateReview(ref, state => ({ ...state,
        items: state.items.map(row => row.id === id ? { ...row, issues: [issue] } : row) }));
    const write = api.saveVaultFile;
    let staged = false, interrupted = false;
    api.saveVaultFile = async args => {
        if (args.relPath.includes('Revisione-chat-')) {
            if (JSON.parse(args.text).pendingProposal) staged = true;
            else if (staged && !interrupted) {
                interrupted = true;
                return { ok: false, error: 'scrittura del registro interrotta' };
            }
        }
        return write(args);
    };
    await assert.rejects(vault.applyProposal(ref, id, issue.id, { version }), /Scrittura/);
    assert.ok(interrupted);
    const fresh = renderer(api).g.MappAIChatMaterialiVault;
    const recovered = await fresh.readReview(ref);
    assert.equal(recovered.items[0].material.guide, 'Guida corretta');
    assert.equal(recovered.items[0].version, version + 1);
    assert.deepEqual(Array.from(recovered.items[0].decisions, d => d.choice), ['accept']);
    assert.deepEqual(JSON.parse(JSON.stringify(recovered.items[1])), JSON.parse(JSON.stringify(previous.items[1])));
    const publicHtml = fs.readFileSync(path.join(ref.vaultPath, 'Materiale Studio/Scheda-chat-proposta-aperta.html'), 'utf8');
    assert.doesNotMatch(publicHtml, /Guida corretta|Invariata|issue-1/);
    await assert.rejects(fresh.applyProposal(ref, id, issue.id, { version }));
});
