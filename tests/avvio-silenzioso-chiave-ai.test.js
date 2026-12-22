'use strict';
// In Electron prova l'app completa, incluso l'avvio. Da Node esercita l'accesso
// con le due configurazioni, senza disco, provider o credenziali del docente.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

if (!process.versions.electron) {
    const { test } = require('node:test');
    const vm = require('node:vm');
    const ui = fs.readFileSync(path.join(root, 'public/js/mappai-ui-modals.js'), 'utf8');
    for (const provider of ['google', 'infomaniak']) {
        test('Accesso AI · ' + provider + ' chiede solo il dato mancante una volta per tentativo', async () => {
            const dialogs = [], settings = [];
            let key = '  ';
            const w = {
                appState: { aiProvider: provider },
                t: (_, fallback) => fallback,
                document: { getElementById: () => null },
                getProviderKey: name => name === provider ? key : 'altro-provider',
                openCabina: section => settings.push(section),
                MappAIModal: { conferma: options => new Promise(resolve => dialogs.push({ options, resolve })) }
            };
            w.window = w;
            vm.runInNewContext(ui, w);
            assert.equal(dialogs.length, 0);
            assert.equal(w.verificaAccessoAI(), false);
            assert.equal(w.verificaAccessoAI(), false);
            assert.equal(dialogs.length, 1);
            assert.match(dialogs[0].options.testo, /chiave API|token/i);
            dialogs[0].resolve(false);
            await new Promise(setImmediate);
            assert.deepEqual(settings, []);
            key = 'prova-locale';
            if (provider === 'infomaniak') {
                assert.equal(w.verificaAccessoAI(), false);
                assert.match(dialogs[1].options.testo, /Product ID/);
                dialogs[1].resolve(true);
                await new Promise(setImmediate);
                assert.deepEqual(settings, ['ai']);
                w.appState.infomaniakProductId = '123';
            }
            assert.equal(w.verificaAccessoAI(), true);
            assert.equal(dialogs.length, provider === 'google' ? 1 : 2);
        });
    }
} else {
    const { app, session, ipcMain } = require('electron');
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mappai-avvio-ai-'));
    app.disableHardwareAcceleration();
    app.dock?.hide();
    app.setAppPath(root);
    for (const key of ['userData', 'documents', 'sessionData', 'downloads', 'logs', 'temp', 'crashDumps']) {
        const dir = path.join(tmp, key);
        fs.mkdirSync(dir);
        app.setPath(key, dir);
    }
    const filesRoot = app.getPath('documents');
    fs.mkdirSync(path.join(filesRoot, 'MappAI - file', 'Progetti'), { recursive: true });
    for (const suffix of ['', 'dev']) {
        const dir = path.join(app.getPath('userData'), suffix);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'mappai-settings.json'), JSON.stringify({ filesRoot, filesOrganized: true, struttura: 2 }));
    }
    app.once('ready', () => session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true })));
    const ipc = [], handle = ipcMain.handle.bind(ipcMain);
    ipcMain.handle = (name, fn) => handle(name, /^(list-(infomaniak-)?models|generate-|upload-file-gemini|rerank-)/.test(name)
        ? async () => {
            ipc.push(name);
            if (name === 'generate-gemini') return { candidates: [{ content: { parts: [{ text: 'Risposta simulata.' }] } }] };
            throw new Error('Provider disabilitato nella prova');
        } : fn);
    app.once('browser-window-created', (_, win) => {
        win.hide();
        win.once('show', () => win.hide());
        win.webContents.once('did-finish-load', () => verify(win.webContents, ipc).then(() => app.exit(0), error => {
            console.error(error);
            app.exit(1);
        }));
    });
    setTimeout(() => app.exit(2), 45000);
    require(path.join(root, 'main.js'));
}

async function verify(wc, ipc) {
    wc.setBackgroundThrottling(false);
    const run = code => wc.executeJavaScript(code);
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const until = async (expr, label) => {
        for (let i = 0; i < 80; i++) {
            if (await run(expr)) return;
            await wait(50);
        }
        throw new Error(label);
    };
    const click = async selector => {
        assert.ok(await run('!!document.querySelector(' + JSON.stringify(selector) + ')'), selector);
        await run('document.querySelector(' + JSON.stringify(selector) + ').click()');
    };
    await run('(' + observe.toString() + ')()');
    await wait(1250);
    assert.deepEqual(await run('avvisiProva'), [], 'Primo avvio');
    assert.deepEqual(ipc, []);
    await run('localStorage.mappai_lang_onboarded="1"; localStorage.mappai_language="it";' +
        'MappAITeacherProfile.salva({nickname:"Prova", anno:"2026-2027", sedi:["Nord"], discipline:["Scienze"]}); void 0');
    for (const provider of ['infomaniak', 'google']) {
        await run('localStorage.ai_provider = ' + JSON.stringify(provider));
        await new Promise(resolve => { wc.once('did-finish-load', resolve); wc.reload(); });
        await run('(' + observe.toString() + ')()');
        await wait(1450); // compreso il ripristino ritardato di app.js
        assert.equal(await run('appState.aiProvider'), provider);
        assert.equal(await run('!!getSystemKey()'), false);
        assert.deepEqual(await run('avvisiProva'), [], 'Avvio ' + provider);
        assert.equal(await run('document.querySelectorAll(".mm-overlay, #alert-modal.flex, #confirm-modal.flex").length'), 0);
        assert.deepEqual(ipc, []);
    }
    await run('openCabina("classi"); void 0');
    await until('document.querySelector(".cb-heading h1")?.textContent === "Classi"', 'CABINA Classi');
    await click('[data-nav="ai"]');
    await until('document.querySelector("[data-tela=ai] #models-status")?.offsetHeight > 0', 'Stato AI in CABINA');
    for (const name of ['infomaniak', 'google']) {
        await click('#provider-' + name);
        await click('#refresh-models-btn');
        await run('document.activeElement.blur()');
    }
    await click('.mm-box--console .mm-close');
    await wait(180);
    assert.deepEqual(await run('avvisiProva'), [], 'Navigazione e preferenze');
    assert.deepEqual(ipc, []);
    console.log('Avvio, CABINA e cambio di provider senza avvisi e senza richieste.');
    await run('(' + prepare.toString() + ')()');
    await wait(300);
    await run('MappAICreaOutput.imposta("materiali-chat"); void 0');
    await wait(300);
    await run('(' + typeDraft.toString() + ')()');
    const draft = 'Spiega il ciclo dell’acqua.';
    const checkDraft = async () => assert.equal(await run('document.querySelector(".chat-materiali-input").value'), draft);
    for (const action of ['ask', 'generate']) {
        const button = '.chat-materiali-composer [data-action="' + action + '"]';
        assert.equal(await run('document.querySelector(' + JSON.stringify(button) + ').disabled'), false);
        await click(button);
        await until('document.querySelector(".mm-overlay [data-azione=si]")', 'Accesso diretto da ' + action);
        assert.equal(await run('document.querySelectorAll(".mm-overlay [data-azione=si]").length'), 1);
        assert.match(await run('document.querySelector(".mm-overlay [data-azione=si]").innerText'), /Impostazioni AI/i);
        assert.deepEqual(ipc, []);
        if (action === 'ask') {
            await click('.mm-overlay [data-azione=no]');
        } else {
            await click('.mm-overlay [data-azione=si]');
            await until('document.querySelector("[data-tela=ai] #gemini-api-key-input")?.offsetHeight > 0', 'Impostazioni AI');
            assert.equal(await run('document.activeElement.id'), 'gemini-api-key-input');
            await click('.mm-box--console .mm-close');
        }
        await wait(150);
        await checkDraft();
        assert.deepEqual(await run('avvisiProva'), []);
    }
    console.log('Chat e generazione bloccate una volta, bozza conservata e CABINA raggiungibile.');
    await run('document.getElementById("ai-sidebar-input").value = "Una domanda"');
    await click('#btn-sidebar-tutor-send');
    await until('document.querySelector(".mm-overlay [data-azione=no]")', 'Avviso tutor');
    await click('.mm-overlay [data-azione=no]');
    assert.equal(await run('document.getElementById("ai-sidebar-input").value'), 'Una domanda');
    assert.deepEqual(ipc, []);
    await run('document.getElementById("gemini-api-key-input").value="simulazione"; localStorage.gemini_selected_model="gemini-2.0-flash"');
    await click('.chat-materiali-composer [data-action=ask]');
    await until('document.body.innerText.includes("Risposta simulata.")', 'Risposta del provider simulato');
    assert.deepEqual(ipc, ['generate-gemini']);
    console.log('Credenziali fittizie, un solo invio al provider simulato.');
    await run('document.getElementById("gemini-api-key-input").value=""; switchAIProvider("infomaniak"); MappAICreaOutput.imposta("differenziazione"); void 0');
    await wait(250);
    await run('addSource("text"); void 0');
    await run('(' + typeSource.toString() + ')()');
    await until('!document.querySelector("#mn-genera").disabled', 'Pulsante CREA');
    await click('#mn-genera');
    await until('document.querySelector(".mm-overlay [data-azione=si]")', 'Avviso CREA');
    assert.match(await run('document.querySelector(".mm-overlay").innerText'), /token API/i);
    await click('.mm-overlay [data-azione=si]');
    await until('document.activeElement.id === "infomaniak-api-key-input"', 'Campo token Infomaniak');
    await click('.mm-box--console .mm-close');
    assert.equal(await run('Array.from(document.querySelectorAll(".source-entry textarea")).at(-1).value'), 'L’acqua evapora.');
    assert.deepEqual(ipc, ['generate-gemini']);
    assert.deepEqual(await run('avvisiProva'), []);
    console.log('Tutor e CREA conservano domanda e fonte, senza invii o avvisi aggiuntivi.');
}

// Si osservano anche i messaggi transitori, compresi quelli già montati al caricamento.
function observe() {
    const toast = document.querySelector('#toast-container');
    window.avvisiProva = [...toast.children].map(e => e.textContent.trim());
    new MutationObserver(records => {
        for (const r of records) for (const e of r.addedNodes) {
            if (e.nodeType === 1) window.avvisiProva.push(e.textContent.trim());
        }
    }).observe(toast, { childList: true });
}

function prepare() {
    MappAIClasses.data.classes = [{ id: 'cb0', name: '2ª B', year: '2026-2027', sede: 'Nord',
        register: 'medio', disciplines: ['Scienze'], gradeNum: 2, section: 'B', students: [] }];
    MappAIClasses.setActive('cb0', { silenzioso: true });
    MappAITeach.setMode('build');
}

function typeSource() {
    const field = Array.from(document.querySelectorAll('.source-entry textarea')).at(-1);
    field.value = 'L’acqua evapora.';
    field.dispatchEvent(new Event('input', { bubbles: true }));
}

function typeDraft() {
    for (const id of ['mp-chi', 'mp-disc']) {
        const el = document.getElementById(id);
        if (!el.value) {
            if (id === 'mp-chi') el.value = 'c:cb0';
            else el.selectedIndex = el.options.length - 1;
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }
    const input = document.querySelector('.chat-materiali-input');
    input.value = 'Spiega il ciclo dell’acqua.';
    input.dispatchEvent(new Event('input', { bubbles: true }));
}
