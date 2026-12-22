'use strict';

// Prova interattiva locale dalla radice:
// node_modules/.bin/electron tests/restyle-regia-chat.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const titoloCondiviso = 'Acqua e territorio tra fiumi, laghi e montagne';

if (!process.versions.electron) {
    const test = require('node:test');
    test('Regia · Progetti e maniglia condividono la testata fuori dalla lista scorrevole', () => {
        const css = fs.readFileSync(path.join(root, 'public/css/mappai-console-manifesto.css'), 'utf8');
        const rule = css.match(/& \.mn-progetti\s*\{([^{}]+)/);
        assert.ok(rule);
        assert.match(rule[1], /display:\s*flex/);
        assert.match(rule[1], /align-items:\s*center/);
        assert.match(css, /margin-inline-start:\s*calc\(var\(--progetti-testo\) - var\(--mm-ctl-h\)\)/);
    });
    test('Regia · la verifica rileva scarti di titolo e icona su entrambi gli assi', () => {
        const row = { kind:'projects', width:320, button:[21,110,40,40], icon:[32,121,18,18],
            title:[53,117,76,26], items:[53,53] };
        checkHeading(row, 'Progetti');
        assert.throws(() => checkHeading({ ...row, items:[53,60] }, 'Progetti'), assert.AssertionError);
        for (const key of ['icon', 'title']) {
            for (const axis of [0, 1]) {
                const moved = row[key].slice();
                moved[axis] += 7;
                assert.throws(() => checkHeading({ ...row, [key]:moved }, 'Progetti'), assert.AssertionError);
            }
        }
    });
    test('Regia · la barra neutra esclude Invia e mantiene Allega', () => {
        const css = fs.readFileSync(path.join(root, 'public/css/mappai-modal-tokens.css'), 'utf8');
        const controls = css.match(/\.chat-materiali-composer button[^\n]+/g);
        assert.ok(controls.some(s => s.includes('[data-action="attach"]')));
        assert.ok(controls.every(s => !s.includes('[data-action="ask"]')));
    });
} else {
    const { app, session } = require('electron');
    const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'regia-chat-'));
    app.disableHardwareAcceleration();
    app.setAppPath(root);
    for (const key of ['userData', 'sessionData', 'documents', 'downloads', 'logs', 'crashDumps']) {
        const directory = path.join(tmp, key);
        fs.mkdirSync(directory);
        app.setPath(key, directory);
    }
    const filesRoot = app.getPath('documents');
    fs.mkdirSync(path.join(filesRoot, 'MappAI - file', 'Progetti'), { recursive: true });
    for (const suffix of ['', 'dev']) {
        const dir = path.join(app.getPath('userData'), suffix);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'mappai-settings.json'),
            JSON.stringify({ filesRoot, filesOrganized: true, struttura: 2 }));
    }
    app.once('ready', () => session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true })));
    app.once('browser-window-created', (_, win) => {
        win.webContents.once('did-finish-load', () => verify(win, tmp).then(() => app.exit(0), error => {
            console.error(error);
            app.exit(1);
        }));
    });
    // La prova completa attraversa anche le viste strette e il selettore di file.
    setTimeout(() => {
        console.error('Tempo esaurito nella prova integrata Electron');
        app.exit(2);
    }, 240000);
    require(path.join(root, 'main.js'));
}

async function verify(win, tmp) {
    const wc = win.webContents;
    const run = code => wc.executeJavaScript(code).catch(err => {
        // Electron restituisce un errore generico quando il renderer fallisce.
        throw new Error('Prova nel renderer · ' + code.trim().slice(0,200), {cause:err});
    });
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    wc.setBackgroundThrottling(false);
    // Il documento di collaudo continua a ricevere Tab anche se un'altra
    // finestra si trova in primo piano. Il focus visibile è quello del CSS reale.
    wc.debugger.attach();
    await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    win.setMinimumSize(320, 420);
    await run(`
        localStorage.mappai_lang_onboarded = "1";
        localStorage.mappai_language = "it";
        MappAITeacherProfile.salva({nickname:"Prova", anno:"2026-2027", sedi:["Nord"], discipline:["Scienze"]});
        void 0`);
    await new Promise(resolve => { wc.once('did-finish-load', resolve); wc.reload(); });
    await wait(500);
    if (process.argv.includes('--conversazioni')) return checkConversations(win, run, wait, tmp);
    await run(`
        MappAIClasses.data.classes = [{id:"cb0", name:"2ª B", year:"2026-2027", sede:"Nord",
            register:"medio", disciplines:["Scienze"], gradeNum:2, section:"B", students:[]}];
        MappAIClasses.setActive("cb0",{silenzioso:true});
        MappAITeach.setMode("build"); void 0`);
    await wait(250);
    await run('MappAICreaOutput.imposta("materiali-chat"); void 0');
    await wait(300);
    await run(`
        for (const id of ["mp-chi","mp-disc"]) {
            const el = document.getElementById(id);
            if (!el.value) {
                if (id === "mp-chi") el.value = "c:cb0";
                else el.selectedIndex = el.options.length - 1;
                el.dispatchEvent(new Event("change", {bubbles:true}));
            }
        }
        document.querySelector('[data-action="toggle-chat-archive"][aria-expanded="true"]')?.click();
        window.typeDraft = text => {
            const input = document.querySelector('.chat-materiali-input');
            input.value = text;
            input.dispatchEvent(new Event("input", {bubbles:true}));
        }; void 0`);
    const green = 'rgb(110, 231, 183)', indigo = 'rgb(79, 70, 229)';
    for (const [width, large] of [[1137,false], [729,false], [390,false], [320,false], [390,true], [320,true]]) {
        win.setContentSize(width, 810);
        await run('document.documentElement.toggleAttribute("data-testo-grande",' + large + '); typeDraft("")');
        await wait(250);
        checkHeading(await run('(' + readHeading + ')("chat")'), 'Conversazioni ' + width);
        if (width === 1137) await checkPencil(win,run,'[data-action="rename-chat"]');
        const measure = async selector => {
            const [x,y] = await run(`(async () => {
                await new Promise(requestAnimationFrame);
                const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
                return [Math.round(b.x + b.width/2), Math.round(b.y + b.height/2)];
            })()`);
            await spostaPuntatore(win, run, selector, { x, y });
            return run(`(() => {
                const b = document.querySelector(${JSON.stringify(selector)}), s = getComputedStyle(b);
                const icon = b.querySelector('svg'), r = b.getBoundingClientRect();
                return { hover:b.matches(':hover'), bg:s.backgroundColor, opacity:s.opacity,
                    weight:s.fontWeight, border:s.borderWidth, shadow:s.boxShadow,
                    size:[b.offsetWidth,b.offsetHeight], y:r.y+r.height/2, scale:s.scale,

                    icon:icon && [icon.clientWidth,getComputedStyle(icon).color],
                    overflow:b.scrollWidth-b.clientWidth };
            })()`);
        };
        const ask = '.chat-materiali-spiega', generate = '.chat-materiali-genera';
        const toggle = '[data-action="toggle-chat-archive"][data-ui-item="nav.chevron"]';
        for (const open of [true,false]) {
            await run(`document.querySelector('${toggle}').click()`);
            const arrow = await measure(toggle);
            assert.ok(arrow.hover);
            assert.deepEqual(arrow.size,[40,40]);
            assert.deepEqual(arrow.icon,[18,'rgb(64, 64, 64)']);
            assert.deepEqual([arrow.bg,arrow.border,arrow.shadow],['rgb(241, 244, 248)','0px','none']);
            assert.equal(await run(`document.querySelector('${toggle}').ariaExpanded`),String(open));
        }
        for (const selector of [ask,generate]) {
            const off = await measure(selector);
            assert.ok(off.hover);
            assert.equal(off.scale, 'none');
            assert.equal(off.opacity, selector === generate ? '0.5' : '0.6');
            assert.equal(off.bg, selector === generate ? green : 'rgb(241, 244, 248)');
        }
        await run('typeDraft("Prova locale")');
        const send = await measure(ask), create = await measure(generate);
        assert.deepEqual(send.size, [40,40]);
        assert.deepEqual(send.icon, [25,'rgb(255, 255, 255)']);
        assert.ok(send.hover && create.hover);
        assert.equal(send.bg, green);
        assert.equal(create.bg, green);
        for (const item of [send, create]) {
            assert.deepEqual([item.border, item.shadow], ['0px', 'none']);
            assert.equal(item.scale, 'none');
            assert.ok(item.overflow <= 1, JSON.stringify(item));
        }
        assert.deepEqual(create.icon, [20,'rgb(64, 64, 64)']);
        if (!large) assert.equal(create.size[1],40);
        assert.ok(create.y > send.y, 'Genera segue il campo di scrittura');
        if (width === 1137) await checkGenerate(win,run,generate,'materiali-chat');
        for (const selector of ['.chat-materiali-allega', '#mn-chat-formato', '.chat-materiali-richieste select']) {
            const result = await measure(selector);
            assert.ok(result.hover && result.overflow <= 1, selector + ' ' + JSON.stringify(result));
            assert.equal(result.bg, indigo);
            if (selector !== '.chat-materiali-allega') {
                assert.deepEqual([result.weight, result.border, result.shadow], ['400', '0px', 'none']);
                await checkMenu(win, run, selector);
            }
        }
        console.log('Regia chat OK', width, large ? 'grande' : 'standard');
    }

    // Dalla chat a Differenziazione, mantenendo la larghezza minima e il testo grande.
    await run('MappAICreaOutput.imposta("differenziazione"); void 0');
    await wait(250);
    await checkSourcePanel(win, run, wait, tmp);
    await run('addSource("text"); void 0');
    for (const text of ['Acqua <b>testo letterale</b>', 'Testo aggiornato\nSeconda riga']) {
        await run(`(() => {
            const field = Array.from(document.querySelectorAll('.source-entry textarea')).at(-1);
            field.value = ${JSON.stringify(text)};
            field.dispatchEvent(new Event('input', {bubbles:true}));
        })()`);
        await wait(380);
        const reader = await run(`(async () => {
            const button = document.querySelector('#mn-files .mn-leggi-fonte');
            const row = button.closest('.mn-file');
            button.focus();
            button.click();
            await new Promise(resolve => setTimeout(resolve, 180));
            const page = document.querySelector('[data-sez="crea-lettura-fonte"] .mm-testo');
            const box = page.closest('.mm-box');
            const result = {text:page.textContent, markup:page.childElementCount,
                overflow:Math.max(box.scrollWidth-box.clientWidth, row.scrollWidth-row.clientWidth)};
            box.querySelector('.mm-close').click();
            return result;
        })()`);
        assert.equal(reader.text, text);
        assert.equal(reader.markup, 0);
        assert.ok(reader.overflow <= 1);
        await wait(150);
        assert.ok(await run('document.activeElement.matches("#mn-files .mn-leggi-fonte")'));
    }
    console.log('Regia CREA · lettura e aggiornamento della fonte OK');
    await checkSurfaces(win, run, wait);
    await checkLayout(win, run, wait);
}

// Passare --conversazioni per eseguire la prova con scritture vere nel profilo temporaneo.
async function checkConversations(win, run, wait, tmp) {
    const wc = win.webContents;
    async function until(expr) {
        for (let i = 0; i < 120; i++) {
            if (await run(expr)) return;
            await wait(50);
        }
        assert.fail('Attesa scaduta per ' + expr);
    }
    function prepare() {
        MappAIClasses.data.classes = [{id:'cb0', name:'2ª B', year:'2026-2027', sede:'Nord',
            register:'medio', disciplines:['Scienze','Storia'], gradeNum:2, section:'B', students:[]}];
        MappAIClasses.setActive('cb0',{silenzioso:true});
        MappAIClasses.setActiveDiscipline('Scienze');
        MappAITeach.setMode('build');
        window.q = selector => document.querySelector(selector);
        window.many = selector => Array.from(document.querySelectorAll(selector));
        window.edit = (el, value) => {
            el.value = value;
            el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        window.choose = (id, value) => {
            const el = q(id);
            el.value = value;
            el.dispatchEvent(new Event('change', {bubbles: true}));
        };
        window.archive = () => JSON.parse(localStorage.mappai_crea_conversazioni_v1 || '[]');
        // Il profilo non ha chiavi e il traffico HTTP è bloccato prima di caricare la pagina.
        window.verificaAccessoAI = () => true;
        window.getProviderKey = () => 'simulata';
        window.MappAIModelli = {...window.MappAIModelli, acceso: () => false};
        appState.aiProvider = 'google';
        localStorage.gemini_selected_model = 'simulato';
        window.fetchModelAPI = async () => ({candidates:[{ finishReason:'STOP', content:{ parts:[{
            text:JSON.stringify({type:'mc', title:'Documento vapore', items:[
                {question:'Come si formano le nuvole?', options:['Fusione','Evaporazione','Condensazione'], correctIndex:2}
            ]})
        }]}}]});
    }
    const act = async code => { await run(code + '; void 0'); await wait(110); };
    const click = selector => act('q(' + JSON.stringify(selector) + ').click()');
    const modal = id => click('.mm-foot [data-azione="' + id + '"]');
    async function start() {
        win.setContentSize(1280,850);
        await act('(' + prepare.toString() + ')()');
        assert.ok(await run('electronAPI.liveClassesSave(MappAIClasses.data).then(r=>r.success)'));
        await act('MappAICreaOutput.imposta("materiali-chat")');
        await until('!!q(".chat-archivio-nome")');
        await act('choose("#mp-chi","c:cb0"); choose("#mp-disc","Scienze"); choose("#mn-chat-formato","mc")');
        await until('q(".chat-archivio-voce")?.offsetWidth > 0');
    }
    async function generate() {
        const result = await run('MappAIChatMateriali.generate("Prepara una domanda sulle nuvole").then(x=>x?.saved)');
        assert.ok(result?.documentId, await run('q(".chat-materiali-stato").textContent'));
        assert.ok(result.vaultPath.startsWith(tmp + path.sep));
        return result;
    }
    const current = '.chat-archivio-voce[aria-current=true]';
    const menu = async (selector = current, mouse = false) => {
        const node = 'q(' + JSON.stringify(selector) + ')';
        if (mouse) {
            const { x, y } = await run('(() => {const r = ' + node + '.getBoundingClientRect();return {x:r.x + 45, y:r.y + 20};})()');
            for (const type of ['mousePressed','mouseReleased']) {
                await wc.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button:'right', clickCount:1 });
            }
        } else {
            await act(node + '.focus();document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,shiftKey:true,key:"F10"}))');
        }
        await until('q(".chat-archivio-menu")?.matches(":popover-open")');
        assert.equal(await run('document.activeElement.dataset.action'), 'rename-conversation');
        assert.ok(await run('(() => {const r=q(".chat-archivio-menu").getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight;})()'));
    };
    const rename = async name => {
        await click('[data-action=rename-conversation]');
        await until('!!q("#mmf-nome")');
        await act('edit(q("#mmf-nome"), ' + JSON.stringify(name) + ')');
        await modal('si');
        await until('q(".chat-archivio-nome").value===' + JSON.stringify(name));
    };
    const project = id => run('electronAPI.getAllVaults().then(rows=>rows.find(v=>v.projectId===' + JSON.stringify(id) + '))');
    await start();
    assert.equal(await run('q(".chat-archivio-nome").placeholder'), 'Nome progetto');
    assert.equal(await run('q("[data-action=archive-chat]")'), null);
    await act('edit(q(".chat-archivio-nome"), "Acqua")');
    const first = await generate();
    const v = await project(first.projectId);
    assert.deepEqual([v.progetto.destinatario, v.progetto.materia, v.progetto.titolo], ['cb0','Scienze','Acqua']);
    assert.equal(await run('archive().length'), 0);
    assert.ok(await run('Math.abs(q(".chat-archivio-testata h3").getBoundingClientRect().x-q(".chat-archivio-voce svg").getBoundingClientRect().x)<1'));
    await menu(current, true);
    await rename('Acqua e clima');
    const renamed = await project(first.projectId);
    assert.equal(renamed.progetto.titolo, 'Acqua e clima');
    assert.ok(!fs.existsSync(first.vaultPath));
    assert.ok(fs.existsSync(renamed.fullPath));
    const again = await generate();
    assert.equal(again.projectId, first.projectId);
    assert.equal(again.vaultPath, renamed.fullPath);
    assert.notEqual(first.documentId, again.documentId);
    console.log('Conversazioni · destinazione, tasto destro, rinomina e nuovo documento OK');

    function key(value) {
        return act('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{bubbles:true,cancelable:true,key:' + JSON.stringify(value) + '}))');
    }
    await menu();
    await key('ArrowUp');
    assert.equal(await run('document.activeElement.dataset.action'), 'delete-conversation');
    await key('Escape');
    assert.equal(await run('document.activeElement.dataset.action'), 'select-chat');
    await menu();
    await click('[data-action=archive-conversation]');
    await modal('no');
    assert.equal(await run('archive().length'), 0);
    assert.equal(await run('q(".chat-archivio-nome").value'), 'Acqua e clima');
    await menu();
    await click('[data-action=archive-conversation]');
    await modal('salva');
    await until('archive()[0]?.archived && !!q("details.chat-archivio-gruppo")');
    const record = await run('archive()[0]');
    assert.equal(record.name, 'Acqua e clima');
    assert.equal(record.projectId, first.projectId);
    assert.equal(record.turns.filter(t=>t.saved && t.saved.vaultPath===renamed.fullPath).length, 2);
    assert.equal(await run('q(".chat-archivio-nome").value'), '');
    await act('choose("#mp-disc","Storia")');
    assert.equal(await run('MappAICostruisci.contestoChatMateriali().discipline'), 'Storia');
    assert.equal(await run('q(".chat-archivio-gruppo")'), null);
    await act('edit(q(".chat-archivio-nome"),"Acqua e clima")');
    await menu();
    await click('[data-action=archive-conversation]');
    await modal('salva');
    await until('archive().length === 2');
    const history = await run('archive()[0]');
    assert.notEqual(history.projectId, first.projectId);
    console.log('Conversazioni · annullamento, archivio e titoli uguali in materie distinte OK');

    await new Promise(resolve => { wc.once('did-finish-load', resolve); wc.reload(); });
    await wait(600);
    await start();
    const summary = '.chat-archivio-gruppo summary';
    const archived = '.chat-archivio-gruppo .chat-archivio-voce';
    assert.equal(await run('many(".chat-archivio-gruppo .chat-archivio-voce").length'), 1);
    await click(summary);
    await click(archived);
    await until('q(".chat-archivio-nome").value === "Acqua e clima"');
    assert.equal(await run('archive().find(c=>c.target.includes("Scienze")).archived'), false);
    assert.equal(await run('many(".chat-archivio-voce").length'), 1);
    assert.ok(await run('q(".chat-materiali-turni").textContent.includes("nuvole")'));
    await click('[data-action=open-last-chat-material]');
    await until('!!q(".mm-foot [data-azione=continua]")');
    await click('.mm-box:has([data-sez=chat-archivio]) .mm-close');
    assert.equal(await run('archive().length'), 2);
    console.log('Conversazioni · riapertura dopo riavvio e conferma prima di ELABORA OK');

    // Un altro punto dell'app avvia la stessa rinomina. La bozza successiva
    // alla riapertura non deve entrare nell'archivio senza consenso.
    const otherName = 'Acqua e clima ' + '– prova di titolo molto lungo '.repeat(2).trim();
    await act('edit(q(".chat-materiali-input"), "Richiesta privata"); MappAITeach.setMode("elabora")');
    const row = 'many(".mm-box--console .mm-nav__v[data-nav]").find(b=>b.innerText.includes("Acqua e clima"))';
    await until(row+'?.offsetWidth>0');
    await act(row+'.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,clientX:125,clientY:200,cancelable:true}))');
    await click('[data-rinomina] button');
    await until('!!q("#mmf-nome")');
    await act('edit(q("#mmf-nome"), ' + JSON.stringify(otherName) + ')');
    await modal('si');
    await until('q(".chat-archivio-nome").value===' + JSON.stringify(otherName));
    await click('.mm-box--console .mm-close');
    await until('!q(".mm-box--console")');
    await act('MappAITeach.setMode("build")');
    await wait(350);
    await act('MappAICreaOutput.imposta("materiali-chat")');
    await wait(250);
    const after = await project(first.projectId);
    const saved = await run('archive().find(c=>c.target.includes("Scienze"))');
    assert.equal(saved.name, otherName);
    assert.equal(saved.draft, '');
    assert.equal(await run('q(".chat-materiali-input").value'), 'Richiesta privata');
    assert.ok(saved.turns.filter(t=>t.saved).every(t=>t.saved.vaultPath === after.fullPath));
    const docs = [first, again].map(d => path.join(after.fullPath, 'Materiale Studio', 'set-' + d.documentId + '.json'));
    const bytes = docs.map(p => fs.readFileSync(p));
    assert.ok(bytes.every(b=>b.includes('Documento vapore')));
    console.log('Conversazioni · rinomina dal progetto senza memorizzare la bozza OK');

    win.setContentSize(320,480);
    await act('document.documentElement.setAttribute("data-testo-grande","")');
    await wait(300);
    await click('[data-action=toggle-chat-archive]');
    await until('q(".chat-archivio-dialogo").inert');
    assert.ok(await run('q(".chat-archivio-elenco").scrollWidth <= q(".chat-archivio-elenco").clientWidth + 1'));
    assert.ok(await run('q("[data-action=chat-actions]").getBoundingClientRect().right <= innerWidth'));
    await menu();
    await click('[data-action=delete-conversation]');
    await modal('no');
    assert.equal(await run('archive().length'), 2);
    await menu();
    await click('[data-action=delete-conversation]');
    await modal('elimina');
    await until('archive().length === 1');
    assert.deepEqual(await run('archive()[0]'), history);
    assert.ok(await run('!q(".chat-archivio-nome").value && q(".chat-materiali-turni").childElementCount === 0'));
    await act('choose("#mp-disc","Storia");choose("#mp-disc","Scienze")');
    assert.equal(await run('many(".chat-archivio-voce").length'), 1);
    assert.ok(await run('!q(".chat-archivio-nome").value && !q(".chat-archivio-gruppo")'));
    assert.equal((await project(first.projectId)).progetto.titolo, otherName);
    docs.forEach((p,i) => assert.deepEqual(fs.readFileSync(p), bytes[i]));
    console.log('Conversazioni · 320 × 480, annulla, elimina, altra materia e copie dei documenti intatte OK');
}

// Un angolo della finestra su macOS può non ricevere mouseMove. Aspetta due
// fotogrammi consecutivi con il puntatore nel posto atteso e senza transizioni
// in corso sul pulsante o sulle sue icone, anche quando il DOM si ridisegna.
async function spostaPuntatore(win, run, selector, punto) {
    const atteso = !!punto;
    const { x, y } = punto || { x:10, y:80 };
    const invia = () => win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {type:'mouseMoved', x, y});
    const misura = () => run(`(async () => {
        let fermo = 0, precedente;
        for (let i=0; i<90; i++) {
            await new Promise(requestAnimationFrame);
            const b = document.querySelector(${JSON.stringify(selector)});
            const stabile = b && b.matches(':hover') === ${atteso}
                && !b.getAnimations({subtree:true}).some(a => a instanceof CSSTransition && (a.pending || a.playState === 'running'));
            fermo = stabile ? (b === precedente ? fermo + 1 : 1) : 0;
            if (fermo === 2) return true;
            precedente = b;
        }
        const hit = document.elementFromPoint(${x}, ${y});
        const button = document.querySelector(${JSON.stringify(selector)});
        return {x:${x}, y:${y}, target:hit?.outerHTML.slice(0,120),
            dentro:button?.contains(hit), hover:button?.matches(':hover')};
    })()`);
    await invia();
    let esito = await misura();
    // Su macOS un ridimensionamento può spostare il puntatore di sistema.
    // Ritenta una sola volta sullo stesso punto e solo se è ancora raggiungibile.
    if (esito.dentro === atteso && esito.hover !== atteso) {
        await invia();
        esito = await misura();
    }
    assert.equal(esito, true, (atteso ? 'Entrata' : 'Uscita') + ' del puntatore · ' + selector);
}

// Il foglio deve vincere anche con il markup creato a runtime, quando la
// pagina di partenza e il kit caricano entrambi i propri stili.
async function checkRole(win, run, selector, bg, color, checkEdges = false) {
    const query = 'document.querySelector(' + JSON.stringify(selector) + ')';
    const point = await run(`(async () => {
        const b = ${query};
        if (!b || !b.offsetWidth || !b.offsetHeight) return null;
        b.scrollIntoView({behavior:'instant',block:'center'});
        await new Promise(requestAnimationFrame);
        const r = b.getBoundingClientRect();
        return { x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2) };
    })()`);
    assert.ok(point, 'Comando visibile · ' + selector);
    await spostaPuntatore(win,run,selector,point);
    const actual = await run(`(() => {
        const b = ${query};
        const s = getComputedStyle(b);
        const r = b.getBoundingClientRect();
        const edges = [r.left + 0.6, r.right - 0.6].every(x => b.contains(document.elementFromPoint(x, r.top + r.height / 2)));
        return { hover:b.matches(':hover'), bg:s.backgroundColor, color:s.color, border:s.borderWidth, edges,
            shadow:s.boxShadow, scale:s.scale, disabled:b.matches(':disabled,[aria-disabled="true"]') };
    })()`);
    assert.equal(actual.disabled, false, selector);
    assert.equal(actual.hover, true, selector);
    assert.deepEqual([actual.bg, actual.color, actual.border, actual.shadow],
        [bg,color,'0px','none'], selector);
    assert.equal(actual.scale, 'none', selector);
    if (checkEdges) assert.ok(actual.edges, selector + ' · lati visibili al passaggio del mouse');
    await spostaPuntatore(win,run,selector);
}

// I limiti dei pulsanti e il testo della nota sono indipendenti dalla
// larghezza esterna della scheda. Misuriamo i margini visibili nel renderer.
function readMarginErrors(view) {
    const errors = [];
    const near = (name, a, b) => {
        if (!(Math.abs(a-b) <= 1)) errors.push([name,a,b]);
    };
    const rect = el => el.getBoundingClientRect();
    const visible = selector => [...document.querySelectorAll(selector)].filter(el => el.offsetWidth);
    const edges = (name, el, a, b) => {
        near(name+' sx', rect(el).left, a);
        near(name+' dx', rect(el).right, b);
        if (el.scrollWidth > el.clientWidth+1) errors.push([name, 'overflow', el.scrollWidth-el.clientWidth]);
    };
    const commands = (buttons, a, b, gap = 14) => {
        if (!buttons.length) errors.push(['comandi assenti']);
        const boxes = buttons.map(rect);
        for (const [i,box] of boxes.entries()) {
            const prev = boxes[i-1];
            if (prev?.top !== box.top) near('primo comando', box.left, a);
            else near('distanza comandi', box.left-prev.right, gap);
            if (boxes[i+1]?.top !== box.top) near('ultimo comando', box.right, b);
        }
    };
    if (view === 'scheda-fonte' || view === 'editor-fonte') {
        const source = document.querySelector('.vs-superficie');
        const body = rect(source.querySelector('.mm-body'));
        const title = source.querySelector('.de-bar-t');
        near('barra fonte sx', rect(source.querySelector('.de-bar > :first-child')).left, body.left);
        near('barra fonte dx', rect(source.querySelector('.de-bar > .de-primary')).right, body.right);
        for (const action of source.querySelectorAll('.de-bar > .de-btn:not([aria-label], [data-menu-pdf])')) {
            const style = getComputedStyle(action);
            near('spazio interno sx', parseFloat(style.paddingLeft), 10);
            near('spazio interno dx', parseFloat(style.paddingRight), 10);
        }
        if (title.scrollWidth > title.clientWidth+1) errors.push(['titolo fonte tagliato']);
        if (view === 'scheda-fonte') edges('nota scheda', source.querySelector('.mm-piede-nota'), body.left, body.right);
        return errors;
    }
    if (view === 'materiali-chat') {
        const field = rect(document.querySelector('#chat-materiali-richiesta'));
        const note = document.querySelector('.chat-materiali-stato');
        if (note.offsetWidth) {
            const range = new Range();
            range.selectNodeContents(note);
            near('nota chat', rect(range).left, field.left);
        }
        near('allega', rect(document.querySelector('.chat-materiali-allega')).left, field.left);
        const composer = document.querySelector('.chat-materiali-composer');
        const primary = rect(document.querySelector('.chat-materiali-genera'));
        near('genera sotto chat', primary.top, rect(composer).bottom+14);
        near('genera dx', primary.right, rect(composer).right);
        near('senza bordo', parseFloat(getComputedStyle(composer).borderTopWidth), 0);
        const controls = visible('.chat-materiali-allega, #mn-chat-formato, .chat-materiali-richieste select, .chat-materiali-spiega');
        for (const el of controls) {
            near('controllo chat', rect(el).height, 40);
            const icon = el.querySelector('svg');
            if (icon) near('centro icona chat', rect(icon).top + rect(icon).height/2, rect(el).top + rect(el).height/2);
            if (el.matches('select') && CSS.supports('appearance: base-select')) {
                // Testo e triangolo occupano la prima riga. La seconda serve solo a misurare la larghezza.
                const css = getComputedStyle(el);
                const center = parseFloat(css.borderTopWidth) + parseFloat(css.paddingTop) + parseFloat(css.gridTemplateRows)/2;
                near('centro etichetta e triangolo chat', center, el.offsetHeight/2);
            }
            if (innerWidth >= 420) near('asse comandi chat',rect(el).top,rect(controls[0]).top);
        }
        return errors;
    }
    if (!['elabora','cartoncini','teach','live'].includes(view)) {
        const grid = document.querySelector('#mn-bento');
        const pad = parseFloat(getComputedStyle(grid).paddingLeft) + parseFloat(getComputedStyle(grid).getPropertyValue('--crea-pad'));
        const a = rect(grid).left+pad, b = rect(grid).right-pad;
        if (view === 'manuale') {
            const card = document.querySelector('.mn-manuale-scheda');
            const open = document.querySelector('.mn-manuale-primaria');
            const panel = document.querySelector('#mn-materiale-manuale');
            const glass = document.querySelector('#landing-view .glass-card');
            edges('apri editor',open,rect(card).left,rect(card).right);
            near('editor sotto', rect(open).top, rect(card).bottom+14);
            near('centro manuale', (rect(panel).left+rect(panel).right)/2,innerWidth/2);
            if (rect(panel).height + 28 <= glass.clientHeight)
                near('centro in altezza', (rect(panel).top+rect(panel).bottom)/2,rect(glass).top+glass.clientHeight/2);
            const format = document.querySelector('#mn-manuale-formato');
            near('chevron manuale',parseFloat(getComputedStyle(format).paddingRight),10);
            if (getComputedStyle(format,'::after').clipPath === 'none' || panel.querySelector('h2')) errors.push(['formato manuale']);
            if (innerWidth >= 760) {
                const measure = document.querySelector('.mn-manuale-misura');
                const widths = [...measure.children].map(s => {
                    const range = new Range();
                    range.selectNodeContents(s);
                    return rect(range).width;
                });
                const triangle = parseFloat(getComputedStyle(format,'::after').width);
                near('scelta più lunga',rect(format).width,Math.max(...widths)+20+7+triangle);
            }
        } else {
            const generate = document.querySelector('#mn-genera');
            const outside = view === 'differenziazione' || view === 'iconografica';
            const margin = outside ? parseFloat(getComputedStyle(grid).paddingRight) : pad;
            near('genera dx', rect(generate).right, rect(grid).right-margin);
            if (outside) {
                const kg = document.getElementById('mode-kg');
                if (kg?.offsetWidth) near('larghezza genera',rect(generate).width,rect(kg).width);
                const last = view === 'differenziazione'
                    ? document.querySelector('.mn-gruppo--materiali')
                    : document.querySelector('#mn-scheda-attesa').closest('.mn-card');
                near('sotto le schede',rect(generate).top,rect(last).bottom+14);
                if (view === 'differenziazione')
                    near('chevron preset',parseFloat(getComputedStyle(document.getElementById('mp-preset')).paddingRight),10);
            }
            const label = generate.querySelector('span');
            if (!label.offsetWidth || getComputedStyle(label).opacity !== '1' ||
                getComputedStyle(label).color === getComputedStyle(generate).backgroundColor ||
                rect(generate).height > 64 || rect(generate).left < rect(grid).left+margin-1)
                errors.push(['comando genera', label.offsetWidth, getComputedStyle(label).opacity, rect(generate).height, rect(generate).left, a]);
            if (view === 'differenziazione') {
                near('fonte', rect(document.querySelector('#mn-files .mn-file')).left, a);
                const group = document.querySelector('.mn-gruppo--materiali');
                const cards = visible('#mn-bento > .mn-card, .mn-gruppo--materiali .mn-gruppo__b > .mn-card');
                const theme = document.querySelector('#mn-genere-dx');
                const details = visible('#step-kg-density-container, #mn-files .mn-files__box:has(> .mn-file:only-child)');
                for (const block of [grid,theme,group,...cards,...details]) {
                    if (block.scrollWidth>block.clientWidth+1 || block.scrollHeight>block.clientHeight+1)
                        errors.push(['contenuto fuori scheda',block.id||block.innerText.slice(0,16)]);
                }
                for (const field of visible('#mp-perbranch, #mp-fc-count')) {
                    const size = rect(field).width;
                    const font = parseFloat(getComputedStyle(field).fontSize);
                    if (size < 2 * font || size > 4 * font + 12 || field.scrollWidth > field.clientWidth + 1)
                        errors.push(['campo per ramo', field.id, size]);
                }
                const boxes = cards.map(rect);
                for (const [i,r] of boxes.entries()) {
                    if (boxes.slice(i+1).some(s=>s.left<r.right-1 && s.right>r.left+1 && s.top<r.bottom-1 && s.bottom>r.top+1))
                        errors.push(['schede sovrapposte',i]);
                }
                if (innerWidth>=861) {
                    const start = id => rect(document.querySelector(id).closest('.mn-card')).top;
                    near('titoli opzioni', start('#mp-src-pdf'), start('#mp-preset'));
                    near('titoli materiali', start('#mp-perbranch'), start('#mp-ang-definizione'));
                }
            }
            if (visible('#landing-quick-actions button').length) errors.push(['avvii duplicati sotto il bento']);
            if (view === 'metacomprensione') edges('piano', document.querySelector('#lettura-crea-host'), a, b);
        }
        return errors;
    }
    const area = document.querySelector('.mm-box--console .mm-console__area');
    const column = area.querySelector('.mn-bento-area, .mm-console__sez');
    const pad = parseFloat(getComputedStyle(area).getPropertyValue('--progetto-pad'));
    const a = rect(column).left+pad, b = rect(column).right-pad;
    if (view === 'cartoncini') {
        const buttons = visible('.mm-box--console [data-mod="cartoncini"] .mn-btn');
        if (buttons.length !== 2) errors.push(['cartoncini assenti']);
        commands(buttons, a, Math.min(b, a+464));
        return errors;
    }
    if (view === 'teach') {
        if (!visible('[data-sez="consegne"] .mm-cella-az button').length) errors.push(['consegna assente']);
        const buttons = visible('.mm-box--console [data-mod="mappa-azioni"] .mn-btn');
        commands(buttons, a-pad, b+pad);
        for (const button of buttons) near('larghezza comando', rect(button).width, rect(buttons[0]).width);
    } else if (view === 'live') {
        near('nuova attività', rect(area.querySelector('[data-azione="live-nuova"]')).left, a);
        if (visible('[data-sez="live-rep"] .mm-cella-az button').length !== 4) errors.push(['report o cartella assenti']);
    } else {
        commands(visible('.mm-console__area [data-sez="g:fonte"] .mm-filtri .mm-btn'), a, b, 7);
    }
    const tables = visible('.mm-box--console .mm-tab-wrap');
    if (!tables.length) errors.push(['tabelle assenti']);
    const cards = visible('.mm-box--console :is(.mm-tabelle-progetto, [data-mod="mappa-materiali"] .mn-materiali)');
    if (cards.length !== 1) errors.push(['schede di progetto', cards.length]);
    else {
        const card = cards[0], style = getComputedStyle(card);
        if (style.backgroundColor !== 'rgb(255, 255, 255)' || !parseFloat(style.borderRadius) ||
            style.boxShadow !== 'none' || parseFloat(style.borderWidth)) errors.push(['fondo o bordo scheda', view]);
        if ([...area.querySelectorAll('.mm-tabg')].some(t => !card.contains(t))) errors.push(['gruppo fuori scheda']);
        edges('scheda',card,a-pad,b+pad);
        for (const side of ['Top','Bottom','Left','Right']) near('spazio '+side, parseFloat(style['padding'+side]), pad);
    }
    for (const wrap of tables) {
        edges('tabella', wrap.querySelector('.mm-tab'), a, b);
        if (wrap.scrollWidth > wrap.clientWidth+1) errors.push(['tabella oltre il margine', wrap.scrollWidth-wrap.clientWidth]);
        const row = wrap.querySelector('.mm-tab__riga[data-azione^="m:"]');
        if (!row || row.closest('[data-sez="g:fonte"]')) continue;
        const name = getComputedStyle(row.cells[0]), type = getComputedStyle(row.cells[1]);
        if (getComputedStyle(row).backgroundColor !== 'rgba(0, 0, 0, 0)' ||
            name.fontWeight !== '700' || type.fontWeight !== '400') errors.push(['stile riga materiali', view]);
        if (rect(wrap).width > 730 && row.cells.length === 4) {
            const cols = Array.from(row.cells, c=>rect(c).width);
            near('colonna Tipo', cols[1], 130);
            near('colonna Data', cols[2], 116);
            near('colonna Comandi', cols[3], 214);
        }
    }
    for (const count of visible('.mm-box--console .mm-tabg__n')) near('contatore',rect(count).right,b);
    for (const last of visible('.mm-box--console .mm-cella-az button:last-child')) near('azione di riga',rect(last).right,b);
    return errors;
}

async function checkMargins(run, view, width, open) {
    const errors = await run(`(async () => {
        const btn = document.querySelector('${view === 'materiali-chat' ? '[data-action="toggle-chat-archive"]' : '.mn-progetti .mm-console__man'}');
        if (${open != null} && btn && btn.getAttribute('aria-expanded') !== '${open}') btn.click();
        await document.fonts.ready;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        if (innerWidth !== ${width}) return ['larghezza', innerWidth];
        if (${open != null} && btn?.getAttribute('aria-expanded') !== '${open}') return ['barra'];
        return (${readMarginErrors})('${view}');
    })()`);
    assert.deepEqual(errors, [], view+' '+width+' '+open+' '+JSON.stringify(errors));
}

// Il menu viene montato fuori dalla testata. Misurare il testo finale
// intercetta anche le regole della landing e gli stili dei titoli.
async function checkBreadcrumbs(run, view) {
    const result = await run(`(async () => {
        const buttons = [...document.querySelectorAll('.mn-briciole__l--menu')].filter(b=>b.offsetWidth);
        const errors = [];
        for (const b of buttons) {
            b.click();
            await new Promise(requestAnimationFrame);
            const menu = document.querySelector('.mn-bric-menu[role="menu"]');
            const ref = getComputedStyle(b.querySelector('span'));
            if (!menu || !menu.querySelector('.mn-bric-menu__et')) {
                errors.push('menu assente '+b.textContent);
                break;
            }
            const r = menu.getBoundingClientRect();
            if (!r.width || r.x < -1 || r.right > innerWidth+1 || menu.scrollWidth > menu.clientWidth+1)
                errors.push('menu fuori spazio '+b.textContent);
            for (const item of menu.querySelectorAll('.mn-bric-menu__et')) {
                const s = getComputedStyle(item);
                if (s.fontFamily !== ref.fontFamily || s.fontSize !== ref.fontSize ||
                    item.scrollWidth > item.clientWidth+1)
                    errors.push([b.textContent,item.textContent,ref.fontSize,s.fontSize]);
            }
            b.click();
        }
        return {count:buttons.length, errors};
    })()`);
    assert.ok(result.count > 0, view+' · briciole mancanti');
    assert.deepEqual(result.errors, [], view+' · briciole '+JSON.stringify(result.errors));
}

// La stessa azione occupa lo spazio della propria etichetta. L'icona e
// il testo restano leggibili anche se il contesto è incompleto.
async function checkGenerate(win, run, selector, view) {
    const metrics = await run(`(() => {
        const visible = [...document.querySelectorAll('#mn-bento [data-ui-item="crea.genera"]')].filter(b => b.offsetWidth);
        const b = document.querySelector(${JSON.stringify(selector)});
        if (visible.length !== 1 || visible[0] !== b) return { buttons:visible.map(el=>el.id || el.className) };
        const s = getComputedStyle(b), label = b.querySelector('span'), icon = b.querySelector('svg');
        const t = getComputedStyle(label);
        return { family:b.dataset.uiItem, label:label.innerText, disabled:b.matches(':disabled, [aria-disabled="true"]'),
            bg:s.backgroundColor, fg:t.color, opacity:s.opacity, text:[t.fontSize,t.fontWeight,t.lineHeight,t.opacity],
            icon:[icon.clientWidth,icon.clientHeight,getComputedStyle(icon).color,getComputedStyle(icon).opacity],
            size:[b.offsetHeight,s.padding,s.gap,s.borderRadius,s.borderWidth,s.boxShadow],
            extra:b.offsetWidth-label.offsetWidth, overflow:b.scrollWidth-b.clientWidth };
    })()`);
    const green = 'rgb(110, 231, 183)', dark = 'rgb(64, 64, 64)';
    assert.equal(metrics.family, 'crea.genera', view+' · '+JSON.stringify(metrics));
    assert.deepEqual([metrics.bg,metrics.fg,metrics.opacity],[green,dark,metrics.disabled?'0.5':'1'], view);
    assert.deepEqual(metrics.text,['16px','700','20px','1'], view);
    assert.deepEqual(metrics.icon,[20,20,dark,'1'], view);
    assert.deepEqual(metrics.size,[40,'10px','7px','10px','0px','none'], view);
    if (view === 'metacomprensione') assert.equal(metrics.extra, 20+7+2*10, view);
    else assert.ok(metrics.extra >= 20+7+2*10, view);
    assert.ok(metrics.overflow <= 1, view);
    if (view !== 'metacomprensione') assert.notEqual(metrics.label,'Genera percorso',view);
    if (!metrics.disabled) await checkRole(win,run,selector,green,dark,true);
}

// Le importazioni non sono nuovi tipi di output. I due selettori nativi
// vengono intercettati al confine con il disco per simulare l'annullamento.
async function checkImportMenu(run, id) {
    const result = await run(`(() => {
        const trigger = document.querySelectorAll('#header-utils .mn-briciole__l--menu')[1];
        const context = () => ['mn-output-campo','mp-chi','mp-disc'].map(key=>document.getElementById(key)?.value);
        const before = context();
        const visible = [...document.querySelectorAll('#qa-mappa-manuale,#qa-apri-vault,#qa-apri-json,.mn-manuale-import')]
            .filter(b=>b.offsetWidth).length;
        const vault = window.loadMapVault, json = window.openJSONUploader;
        const calls = [];
        try {
            window.loadMapVault = () => calls.push('vault');
            window.openJSONUploader = () => calls.push('json');
            trigger.click();
            const actions = () => [...document.querySelectorAll('.mn-bric-menu [role="menuitem"]')];
            const names = actions().map(item => item.innerText.trim());
            const checked = document.querySelectorAll('.mn-bric-menu [aria-checked=true]').length;
            actions()[0]?.click();
            trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));
            const last = document.activeElement === actions()[1];
            actions()[1]?.click();
            return {visible, before, after:context(), names, calls, checked, last,
                focus:document.activeElement === trigger, closed:trigger.ariaExpanded==='false'};
        } finally {
            window.loadMapVault = vault;
            window.openJSONUploader = json;
        }
    })()`);
    assert.equal(result.before[0],id);
    assert.deepEqual(result.after,result.before);
    assert.deepEqual(result.names,['Importa vault','Apri JSON']);
    assert.deepEqual(result.calls,['vault','json']);
    assert.deepEqual([result.visible,result.checked,result.last,result.focus,result.closed], [0,1,true,true,true], id);
}

async function checkSourcePanel(win, run, wait, tmp) {
    const wc = win.webContents, protocol = wc.debugger;
    win.setContentSize(1137, 900);
    await run('document.documentElement.removeAttribute("data-testo-grande")');
    await wait(200);
    const geometry = () => run(`['#btn-src-doc', '#mn-files', '#mn-genere-dx', '.mn-gruppo--materiali'].map(s => {
        const r = document.querySelector(s).getBoundingClientRect();
        return [r.left, r.top, r.width, r.height, r.bottom];
    })`);
    const empty = await geometry();
    const [load, list, options] = empty;
    assert.equal(load[3], 40);
    assert.equal(load[0], list[0]);
    assert.equal(load[2], list[2]);
    assert.ok(list[1] > load[4] && Math.abs(list[4] - options[4]) <= 1);
    assert.equal(await run('document.querySelector("#btn-src-doc").innerText.trim()'), 'Carica fonti');
    for (const id of ['btn-src-doc', 'mode-mindmap', 'mode-kg']) {
        await checkRole(win, run, '#' + id, 'rgb(79, 70, 229)', 'rgb(255, 255, 255)', true);
    }
    await chooseMapMode(win, run, 'kg');
    assert.deepEqual(await geometry(), empty, 'Il grafo mantiene la posizione delle fonti e delle opzioni');

    // Intercetta il selettore nativo. Un gesto e quattro nomi reali, in un profilo isolato.
    const names = ['Fusto.txt', 'Le radici del bosco in autunno e in primavera.txt', 'Rami.txt', 'Semi.txt'];
    const files = names.map(name => {
        const file = path.join(tmp, name);
        fs.writeFileSync(file, 'Fonte di prova ' + name);
        return file;
    });
    const dialogs = [];
    const onDialog = (_, method, data) => { if (method === 'Page.fileChooserOpened') dialogs.push(data); };
    protocol.on('message', onDialog);
    await protocol.sendCommand('Page.enable');
    await protocol.sendCommand('Page.setInterceptFileChooserDialog', {enabled:true});
    try {
        await wc.executeJavaScript('document.querySelector("#btn-src-doc").click()', true);
        for (let i = 0; i < 40 && !dialogs.length; i++) await wait(50);
        assert.equal(dialogs[0]?.mode, 'selectMultiple');
        await protocol.sendCommand('DOM.setFileInputFiles', {files, backendNodeId:dialogs[0].backendNodeId});
        for (let i = 0; i < 60 && await run('document.querySelectorAll(".mn-file").length') < files.length; i++) await wait(50);
        const data = await run(`(() => {
            const box = document.querySelector('#mn-files .mn-files__box');
            const items = [...box.querySelectorAll('.mn-file__n')];
            return {
                names:items.map(i => i.title), scroll:box.scrollHeight > box.clientHeight,
                ellipsis:items.some(i => i.scrollWidth > i.clientWidth && getComputedStyle(i).textOverflow === 'ellipsis')
            };
        })()`);
        assert.deepEqual(data, {names, scroll:true, ellipsis:true});
        assert.equal(dialogs.length, 1, 'Un solo selettore per tutta la scelta');
    } finally {
        protocol.off('message', onDialog);
        await protocol.sendCommand('Page.setInterceptFileChooserDialog', {enabled:false});
        await protocol.sendCommand('Page.disable');
    }
    await chooseMapMode(win, run, 'mindmap');
    assert.deepEqual(await geometry(), empty, 'Le fonti scorrono senza allungare la scheda');
    for (const name of names) {
        assert.equal(await run('document.querySelector(".mn-file__n").title'), name);
        await run('document.querySelector(".mn-togli").click()');
        await wait(80);
    }
    assert.equal(await run('document.querySelector("#mn-files").innerText.trim()'), 'Nessuna fonte selezionata');
    assert.deepEqual(await geometry(), empty);
    win.setContentSize(320, 810);
    await run('document.documentElement.setAttribute("data-testo-grande","")');
    console.log('Regia CREA · caricamento multiplo, ellissi, pulsanti stabili e altezza delle fonti OK');
}

// Le due modalità sono div. Cinque .click() a coordinate (0,0) attivano
// la scorciatoia del launcher. Verificare il bersaglio e premere al centro.
async function chooseMapMode(win, run, mode) {
    const selector = '#mode-'+mode;
    const point = await run(`(async () => {
        const el = document.querySelector('${selector}');
        el.scrollIntoView({block:'center',behavior:'instant'});
        await new Promise(requestAnimationFrame);
        const r = el.getBoundingClientRect();
        const x = Math.round(r.x+r.width/2), y = Math.round(r.y+r.height/2);
        return el.contains(document.elementFromPoint(x,y)) ? {x,y} : null;
    })()`);
    assert.ok(point, 'Rappresentazione raggiungibile '+mode);
    for (const type of ['mouseDown','mouseUp']) {
        win.webContents.sendInputEvent({ type,...point,button:'left',clickCount:1 });
    }
    assert.ok(await run(`new Promise(resolve=>requestAnimationFrame(()=>resolve(
        !!document.querySelector('${selector}.active')
    )))`), mode);
    await spostaPuntatore(win, run, '#mn-bento');
}

// Un percorso già impostato appartiene alla sola Metacomprensione. Verifica
// il clic oltre alla dicitura, fermandosi prima della generazione effettiva.
async function checkGenerateRoutes(win, run) {
    const result = await run(`(() => {
        const pipeline = window.MappAIPipeline, reading = window.MappAIPercorsoLettura;
        const names = [], calls = [];
        const button = () => document.getElementById('mn-genera');
        try {
            window.MappAIPercorsoLettura = { ...reading,
                creationStatus: () => ({total:2, valid:true, pending:false}),
                startFromCreate: async () => calls.push('percorso') };
            window.MappAIPipeline = { ...pipeline, _hasOutputNow: () => true, _soloFogliNow: () => false,
                _startFromModal: () => calls.push('materiali') };
            for (const id of ['metacomprensione','differenziazione']) {
                MappAICreaOutput.imposta(id);
                names.push(button().innerText.trim());
                button().click();
            }
            window.MappAIPipeline._hasOutputNow = () => false;
            MappAICostruisci.aggiornaGate();
            names.push(button().innerText.trim());
            return {names, calls};
        } finally {
            window.MappAIPipeline = pipeline;
            window.MappAIPercorsoLettura = reading;
            MappAICostruisci.aggiornaGate();
        }
    })()`);
    assert.deepEqual(result.names, ['Genera percorso','Genera materiali','Genera Mappa']);
    assert.deepEqual(result.calls, ['percorso','materiali']);
    const media = features => win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia', {features});
    await media([{name:'prefers-reduced-motion', value:'reduce'}]);
    try {
        await checkRole(win, run, '#mn-genera', 'rgb(110, 231, 183)', 'rgb(64, 64, 64)', true);
    } finally {
        await media([]);
    }
}

async function checkSurfaces(win, run, wait) {
    const indigo = 'rgb(79, 70, 229)', green = 'rgb(110, 231, 183)';
    const white = 'rgb(255, 255, 255)', dark = 'rgb(64, 64, 64)', red = 'rgb(220, 38, 38)';
    win.setContentSize(1704, 940);
    await run("document.documentElement.removeAttribute('data-testo-grande');localStorage.setItem('mappai_output_metacomprensione','1')");
    const actions = new Map();
    for (const id of ['manuale','materiali-chat','metacomprensione','iconografica','differenziazione']) {
        await run(`MappAICreaOutput.imposta('${id}');void 0`);
        await wait(220);
        const aligned = await run(`(() => {
            const root = document.querySelector('#landing-view .glass-card');
            const b = root.getBoundingClientRect();
            return [...root.querySelectorAll('#mn-bento')].filter(e=>e.offsetWidth).map(e=>{
                const r=e.getBoundingClientRect();
                return [r.width, Math.abs(r.left-b.left-(root.clientWidth-r.width)/2), root.clientWidth];
            });
        })()`);
        assert.ok(aligned.length && aligned.every(([width,dx,available])=>
            Math.abs(width-(id === 'metacomprensione' ? 1240 : available))<=1 && dx<=1), id+' '+JSON.stringify(aligned));
        for (const width of [1704,861,860,760,320]) {
            win.setContentSize(width,940);
            await run(`document.documentElement.toggleAttribute('data-testo-grande',${width===320})`);
            // La scala sporge intenzionalmente dalla scheda durante l'hover.
            // Le misure di impaginazione si prendono a transizione terminata.
            if (id === 'differenziazione' || id === 'iconografica') await spostaPuntatore(win, run, '#mn-bento');
            for (const open of id === 'materiali-chat' ? [true,false] : [null]) {
                await checkMargins(run,id,width,open);
                if (id === 'metacomprensione') continue;
                // Una scheda e il suo pulsante possono risultare allineati fra loro
                // ma spostati rispetto alle altre viste alla stessa larghezza.
                const action = await run(`(() => {
                    const button = Array.from(document.querySelectorAll('#mn-bento [data-ui-item="crea.genera"]')).find(e=>e.offsetWidth);
                    const r = button.getBoundingClientRect();
                    return {width:r.width, right:r.right};
                })()`);
                const ref = actions.get(width) || {width:action.width};
                const detail = id+' '+width+' '+JSON.stringify({ref,action});
                assert.ok(Math.abs(action.width-ref.width)<=1, 'Larghezza Genera '+detail);
                if (id !== 'manuale') {
                    ref.right ??= action.right;
                    assert.ok(Math.abs(action.right-ref.right)<=1, 'Margine Genera '+detail);
                }
                actions.set(width,ref);
            }
            if (width === 1704) {
                const selector = id === 'manuale' ? '.mn-manuale-primaria' : id === 'materiali-chat' ? '.chat-materiali-genera' : '#mn-genera';
                await checkGenerate(win,run,selector,id);
            }
            if (width !== 860) await checkBreadcrumbs(run, id+' '+width);
            if (id === 'differenziazione') {
                await chooseMapMode(win,run,'kg');
                await checkMargins(run,id,width,null);
                if (width === 320) {
                    await run('MappAIFont.applica("space-mono")');
                    await checkMargins(run,id,width,null);
                    await run('MappAIFont.applica()');
                }
                await chooseMapMode(win,run,'mindmap');
                if (width === 1704) {
                    const spento = await run(`(() => {
                        const btn = document.querySelector('#mn-genera');
                        const disabled = btn.disabled, off = btn.classList.contains('mn-card--spento');
                        try {
                            btn.disabled = true;
                            btn.classList.add('mn-card--spento');
                            const label = getComputedStyle(btn.querySelector('span'));
                            return [label.color, label.fontSize, label.opacity];
                        } finally {
                            btn.disabled = disabled;
                            btn.classList.toggle('mn-card--spento', off);
                        }
                    })()`);
                    assert.deepEqual(spento, [dark, '16px', '1'], 'Didascalia di Genera senza materia');
                }
            }
        }
        await checkImportMenu(run, id);
        if (id === 'iconografica') {
            await run(`MappAIVisione.montaSuperficie({titolo:'Prova',nomeFile:'test.png',blocchi:[],opzioni:{}}, {modo:'crea'}); void 0`);
            for (const width of [1137,760,320]) {
                win.setContentSize(width,940);
                await run(`document.documentElement.toggleAttribute('data-testo-grande',${width===320})`);
                await checkMargins(run,'scheda-fonte',width,null);
            }
            await run(`document.querySelector('.vs-superficie--crea [data-azione="scarta"]').click()`);
        }
        win.setContentSize(1704,940);
        await run("document.documentElement.removeAttribute('data-testo-grande')");
        await wait(100);
    }
    await checkGenerateRoutes(win, run);
    console.log('Regia CREA · briciole, tema, cursore del grafo e comandi Genera verificati');
    await checkRole(win, run, '#mn-files .mn-leggi-fonte', indigo, white, true);
    await run(`MappAIModal.open({titolo:'Verifica',
        azioniTestata:[{id:'rimuovi',etichetta:'Rimuovi',ruolo:'distruttivo',icona:'trash-2',soloIcona:true},
            {id:'conferma',etichetta:'Conferma',ruolo:'primario',icona:'check',soloIcona:true},
            {id:'apri',etichetta:'Apri'}],
        azioni:[{id:'cancella',etichetta:'Elimina',ruolo:'distruttivo',icona:'trash-2'},
            {id:'ok',etichetta:'Salva',ruolo:'primario'},{id:'no',etichetta:'Annulla'},
            {id:'chiudi',etichetta:'Chiudi',ruolo:'quieto'}]}); void 0`);
    await wait(200);
    await checkRole(win,run,'.mm-foot .mm-btn--primario',green,dark,true);
    await checkRole(win,run,'.mm-foot .mm-btn--secondario',indigo,white,true);
    await checkRole(win,run,'.mm-foot .mm-btn--quieto',indigo,white,true);
    await checkRole(win,run,'.mm-foot .mm-btn--distruttivo',red,white);
    await checkRole(win,run,'.mm-head__az .mm-btn--distruttivo',red,white);
    await checkRole(win,run,'.mm-head__az .mm-btn--primario',green,dark,true);
    await checkRole(win,run,'.mm-head__az .mm-btn--secondario',indigo,white,true);
    await run("document.querySelector('.mm-foot [data-azione=no]').click()");
    await wait(250);
    // Anche le vecchie finestre in index.html usano i ruoli della Regia.
    // Apri i modali veri, controlla i comandi e chiudi senza eseguire le azioni.
    const primary = [green,dark,true], secondary = [indigo,white,true], danger = [red,white];
    for (const [open, commands, close] of [
        ['showAlert("Avviso","Prova")', [['#alert-ok',primary]], '#alert-ok'],
        ['showPrompt("Titolo","Acqua",()=>{})', [['#prompt-ok',primary],['#prompt-cancel',secondary]], '#prompt-cancel'],
        ['showConfirm("Conferma","Prova",()=>{})', [['#confirm-ok',danger],['#confirm-cancel',secondary]], '#confirm-cancel'],
        ['showLinkFamilyPrompt("Acqua","Vapore",()=>{})', [['#link-bidir-toggle',secondary],['#link-family-ok',primary]], '#link-family-cancel'],
        ['openDossierPrintModal()', [['#dossier-print-modal .pm-btn-primary',primary],['#dossier-print-modal .pm-btn-cancel',secondary]], '#dossier-print-modal .pm-btn-cancel']
    ]) {
        await run('window.'+open+';void 0');
        await wait(250);
        for (const [selector, role] of commands) {
            await checkRole(win,run,selector,...role);
            if (selector === '#link-bidir-toggle') {
                await run('document.querySelector("#link-bidir-toggle").click()');
                // Misura la tinta finale anche se Electron ha saltato un fotogramma.
                await spostaPuntatore(win,run,selector);
                const active = 'getComputedStyle(document.querySelector("#link-bidir-toggle")).backgroundColor';
                const before = await run(active);
                assert.equal(before,'rgb(238, 242, 255)');
                await checkRole(win,run,selector,...role);
                assert.equal(await run(active),before);
            }
        }
        await run('document.querySelector('+JSON.stringify(close)+').click()');
        await wait(250);
    }
    await run('window.openStudyMaterialsModal()');
    await wait(170);
    await checkRole(win,run,'.hub-card[data-act=saved]',indigo,white,true);
    await run(`(() => {
        const docs = window.MappAIStudyDocs;
        try {
            window.MappAIStudyDocs = {list:()=>[{id:'1', date:1720000000000, kind:'dossier', cls:'2ª B', title:'Il ciclo dell’acqua'}]};
            document.querySelector('.hub-card[data-act=saved]').click();
        } finally { window.MappAIStudyDocs = docs; }
    })()`);
    for (const width of [1137,390,320]) {
        win.setContentSize(width,810);
        await run("document.documentElement.toggleAttribute('data-testo-grande',innerWidth===320)");
        await wait(180);
        const row = await run(`(() => {
            const box = document.querySelector('[data-hub=saved-docs] .sd-list');
            return [box.querySelector('.sd-class').innerText.trim(),box.scrollWidth-box.clientWidth,
                box.querySelector('.sd-title').innerText,box.querySelectorAll('.sd-actions button').length];
        })()`);
        assert.deepEqual(row,['2B',0,'Il ciclo dell’acqua',3]);
    }
    await checkRole(win,run,'.sd-open',indigo,white);
    await checkRole(win,run,'.sd-del',red,white);
    await run("document.querySelector('.hub-close').click()");
    console.log('Regia CREA · cinque viste centrate, hover delle finestre e documenti salvati OK');
}

// Misuriamo il testo visibile, non il bordo del blocco che lo contiene.
// Se il titolo va a capo l'icona accompagna la prima riga.
function readHeading(kind) {
    const chat = kind === 'chat', cabina = kind === 'cabina';
    const root = document.querySelector(chat ? '.chat-archivio-corpo' : '.mm-box--console');
    const button = root.querySelector(chat ? '[data-action=toggle-chat-archive]' : '.mm-console__man');
    const title = root.querySelector(chat ? '.chat-archivio-nome' : cabina ? '.cb-heading h1' : '.mn-progetti h2');
    const rect = r => r && [r.x, r.y, r.width, r.height];
    const box = el => rect(el.getBoundingClientRect());
    const text = document.createRange();
    text.selectNodeContents(title);
    const expanded = button.getAttribute('aria-expanded') === 'true';
    const side = chat ? null : root.querySelector('.mm-console__side');
    const card = cabina && root.querySelector('.mm-sez, .mm-tabg, [data-tela="ai"] > .space-y-5 > *');
    const origin = card ? box(card)[0] + parseFloat(getComputedStyle(card).paddingInlineStart) : null;
    const items = kind === 'projects' && expanded
        ? [...side.querySelectorAll('.mn-filtro:first-child .mn-filtro__k, .mn-filtri__conto, .mm-nav__gt, .mm-nav__t')]
            .filter(el => el.offsetWidth && el.textContent.trim()).map(el => {
                const icon = el.closest('.mm-nav__v')?.querySelector(':scope > svg');
                if (icon) return icon.getBoundingClientRect().left;
                const r = document.createRange();
                r.selectNodeContents(el);
                return r.getClientRects()[0]?.left;
            })
        : [];
    return {
        insets: [...root.querySelectorAll(chat ? '.chat-archivio-riga' : '.mm-console__side .mm-nav__v')]
            .filter(el => el.offsetWidth).map(el => {
                const host = el.closest(chat ? '.chat-archivio-elenco' : '.mm-console__side');
                const left = box(el)[0] - box(host)[0] - host.clientLeft;
                return [left, host.clientWidth - left - box(el)[2]];
            }),
        kind, items, width: innerWidth, expanded, button: box(button), icon: box(button.querySelector('svg')),
        text: title.textContent,
        title: chat ? box(title) : rect(text.getClientRects()[0]), origin,
        side: side && box(side), focused: button === document.activeElement,
        actions: Array.from(root.querySelectorAll('[data-mod=cartoncini] .mn-btn'), box)
    };
}

function checkHeading(m, label) {
    const { button: b, icon: i, title: t } = m;
    const near = (a, b) => assert.ok(Math.abs(a-b) <= 1, label + ' ' + JSON.stringify(m));
    assert.ok(b[2] > 0 && b[3] > 0 && i[2] > 0 && i[3] > 0, label);
    near(i[0]+i[2]/2, b[0]+b[2]/2);
    near(i[1]+i[3]/2, b[1]+b[3]/2);
    assert.ok(t && t[2] > 0 && t[0]+t[2] <= m.width, label);
    near(t[1]+t[3]/2, b[1]+b[3]/2);
    for (const [start, end] of m.insets || []) {
        assert.ok(start >= 6 && end >= 6, label + ' margini ' + start + ' / ' + end);
        near(start, end);
    }
    if (m.kind === 'projects') {
        near(t[0], b[0]+32);
        if (m.expanded && m.width > 700) near(m.side[2],335);
        for (const x of m.items) near(x, t[0]);
        return;
    }
    if (m.origin != null) assert.ok(t[0] >= b[0]+b[2]+6, label + ' spazio per il chevron');
    near(t[0], m.origin ?? b[0]+b[2]+7);
}

async function checkProjects(win, run, mode) {
    const read = () => run('(' + readHeading + ')("projects")');
    const toggle = () => run(`(async () => {
        const b = document.querySelector('.mn-progetti .mm-console__man');
        b.focus();
        b.click();
        await new Promise(requestAnimationFrame);
    })()`);
    for (const [width, large] of [[1137,false], [760,true], [701,false], [700,false], [390,false], [320,true]]) {
        win.setContentSize(width, 810);
        await run(`(async () => {
            document.documentElement.toggleAttribute('data-testo-grande', ${large});
            await document.fonts.ready;
            await new Promise(requestAnimationFrame);
        })()`);
        const label = mode + ' ' + width;
        const open = await read();
        assert.equal(open.width, width);
        assert.equal(open.expanded, true);
        assert.equal(open.text, 'Progetti');
        assert.ok(open.items.length, label + ' · voci della barra');
        checkHeading(open, label);
        assert.deepEqual(open.button.slice(2), [40,40]);
        assert.deepEqual(open.icon.slice(2), [18,18]);
        assert.equal(open.button[0], open.side[0]);
        assert.ok(open.side[1] >= open.button[1]+open.button[3]);
        if (mode === 'teach') await checkMargins(run,'cartoncini',width,true);
        await toggle();
        const closed = await read();
        assert.ok(!closed.expanded && !closed.title && !closed.side[2] && closed.focused, label);
        assert.deepEqual(closed.button, open.button, label);
        assert.deepEqual(closed.actions, open.actions, label);
        if (mode === 'teach') await checkMargins(run,'cartoncini',width,false);
        await toggle();
        const back = await read();
        assert.ok(back.expanded && back.focused, label);
        checkHeading(back, label);
        assert.deepEqual(back.button, open.button, label);
        assert.deepEqual(back.title, open.title, label);
    }
    console.log('Regia · Progetti, assi X e Y e riapertura OK', mode);
}

async function checkMaterialFrame(run, label) {
    const result = await run(`(async () => {
        const frame = document.querySelector('.mm-console__area .mm-tela');
        const s = getComputedStyle(frame);
        const radii = ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map(k => s['border'+k+'Radius']);
        // Con la barra sopra il foglio i due angoli in basso possono essere fuori campo.
        // Un punto fuori schermo restituirebbe null anche con un angolo retto.
        const positions = [], errors = [];
        for (let p=frame.parentElement; p; p=p.parentElement) {
            if (p.scrollHeight > p.clientHeight) positions.push([p,p.scrollTop]);
        }
        for (const block of ['start','end']) {
            frame.scrollIntoView({block, behavior:'instant'});
            await new Promise(requestAnimationFrame);
            const r = frame.getBoundingClientRect(), y = block === 'start' ? r.top+1 : r.bottom-2;
            for (const x of [r.left+1,r.right-2]) {
                const el = document.elementFromPoint(x,y);
                if (!el || frame.contains(el)) errors.push([x,y,el?.id || el?.className || 'fuori campo']);
            }
        }
        for (const [p,y] of positions) p.scrollTop = y;
        return {radii, errors, border:s.borderTopWidth, token:s.getPropertyValue('--mm-r-box').trim()};
    })()`);
    assert.equal(result.border, '0px', label);
    assert.deepEqual(result.errors, [], label);
    assert.ok(parseFloat(result.token) > 0, label);
    assert.deepEqual(result.radii, Array(4).fill(result.token), label);
}

// La stessa anteprima passa da una colonna desktop alle due disposizioni
// strette. Il cambio a 700 px non deve azzerare il contenuto dell'iframe.
async function checkPreview(win, run, ready) {
    win.setContentSize(1710, 810);
    await run(`document.querySelector('[data-sez="g:sintesi"] .mm-tab__riga').click()`);
    await ready('#ec-file .ec-preview-html');
    await ready('#ec-file .ec-rsvp');
    for (const [width, font] of [[1710],[1437,'space-mono'],[1137],[958,'space-mono'],[701],[700],[510],[390],[320]]) {
        win.setContentSize(width, 810);
        await run(`MappAIFont.applica(${JSON.stringify(font)})`);
        if (font) await checkBreadcrumbs(run, 'ELABORA · '+font+' '+width);
        for (const open of [true,false]) {
            const errors = await run(`(async () => {
                document.documentElement.toggleAttribute('data-testo-grande', ${width===320});
                const toggle = document.querySelector('.mn-progetti .mm-console__man');
                if (toggle.getAttribute('aria-expanded') !== '${open}') toggle.click();
                await document.fonts.ready;
                await new Promise(r => requestAnimationFrame(()=>requestAnimationFrame(r)));
                const host = document.querySelector('#ec-file'), bar = host.querySelector('.de-bar');
                const rect = el => el.getBoundingClientRect(), errors = [];
                const mid = el => rect(el).top+rect(el).height/2;
                const side = document.querySelector('.mm-console__side');
                if (${open} && innerWidth <= 700 && rect(side).bottom > rect(bar).top + 1)
                    errors.push('elenco sovrapposto alla barra');
                if (rect(host).height < rect(host.parentElement).height - 1) errors.push('tela incompleta');
                if (bar.scrollWidth > bar.clientWidth+1 || bar.querySelector('.ec-fn-nota')) errors.push('spazio barra');
                if (host.querySelector('iframe').offsetHeight < 100) errors.push('documento nascosto');
                if (!${open} && (rect(toggle).right > rect(bar).left || Math.abs(mid(toggle)-mid(bar))>1))
                    errors.push('maniglia anteprima');
                if (bar.querySelectorAll('.ec-diretto').length !== 2 || !bar.querySelector('.de-bar-t').offsetWidth)
                    errors.push('nome o comandi mancanti');
                const buttons = [...bar.querySelectorAll('.de-btn')];
                for (const btn of buttons) {
                    if (btn.matches('.ec-diretto') && !btn.offsetWidth) errors.push('azione nascosta');
                    if (!btn.offsetWidth) continue;
                    if (Math.abs(mid(btn)-mid(bar))>1) errors.push('a capo '+btn.innerText);
                    if (btn.scrollWidth > btn.clientWidth+1 || btn.scrollHeight > btn.clientHeight+1)
                        errors.push('contenuto compresso '+btn.innerText);
                    if (!btn.innerText.trim()) continue;
                    const css = getComputedStyle(btn);
                    if (css.paddingLeft !== '10px' || css.paddingRight !== '10px') errors.push('spazi '+btn.innerText);
                }
                for (const trigger of bar.querySelectorAll('[popovertarget]')) {
                    if (!trigger.offsetWidth) continue;
                    if (${width} === 1710) errors.push('menu compatto superfluo');
                    trigger.click();
                    const menu = trigger.popoverTargetElement;
                    if (!menu.matches(':popover-open') || rect(menu).left < 0 || rect(menu).right > innerWidth+1 ||
                        menu.scrollWidth > menu.clientWidth+1) errors.push('menu '+menu.id);
                    trigger.click();
                }
                return errors;
            })()`);
            assert.deepEqual(errors, [], 'Anteprima '+width+' '+open+' '+errors);
            await checkMaterialFrame(run, 'Anteprima sintesi '+width+' '+open);
        }
    }
    // Il lettore in pagina non deve essere coperto dal menu che lo ha aperto.
    await run(`document.querySelector('[popovertarget="ec-lettura"]').click();
        document.querySelector('#ec-file .ec-rsvp').click()`);
    await ready('#ec-file .mai-lv--in');
    assert.ok(await run(`!document.querySelector('#ec-file :popover-open')`));
    await run(`document.querySelector('#ec-file .mai-lv-x').click();
        document.querySelector('[popovertarget="ec-strumenti"]').click()`);
    // Se cambia la larghezza, il pannello aperto resta sotto il suo pulsante.
    win.setContentSize(1710,810);
    assert.ok(await run(`(async () => {
        document.documentElement.removeAttribute('data-testo-grande');
        await new Promise(r => requestAnimationFrame(()=>requestAnimationFrame(r)));
        const button = document.querySelector('[popovertarget="ec-strumenti"]');
        const menu = button.popoverTargetElement;
        const anchored = button.offsetWidth && menu.matches(':popover-open') &&
            menu.getBoundingClientRect().top >= button.getBoundingClientRect().bottom;
        button.click();
        return anchored && !button.offsetWidth && !!menu.querySelector('.de-btn').offsetWidth;
    })()`), 'Strumenti ancorati anche dopo il ridimensionamento');
    await run(`document.querySelector('#ec-file .ec-diretto:not(.de-primary)').click()`);
    await ready('.mm-console__area [data-sez="nuovo"] h1');
}

// Il corpo della sintesi deve scorrere sotto la barra senza disegnare la
// scrollbar sopra gli angoli. La palette e il lettore restano dentro il foglio.
async function checkSynthesisEditor(win, run, ready) {
    await ready('[data-sez="g:sintesi"] .mm-tab__riga');
    await run(`document.querySelector('[data-sez="g:sintesi"] .mm-tab__riga').click()`);
    await ready('#ec-file .de-modifica-anteprima');
    await run(`document.querySelector('#ec-file .de-modifica-anteprima').click()`);
    await ready('#elab-doc-host .de-tts-row .mai-tts-chip');
    for (const width of [1280,701,390,320]) {
        win.setContentSize(width,810);
        for (const open of [true,false]) {
            const errors = await run(`(async () => {
                const toggle = document.querySelector('.mn-progetti .mm-console__man');
                if (toggle.getAttribute('aria-expanded') !== '${open}') toggle.click();
                await document.fonts.ready;
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                const host = document.querySelector('#elab-doc-host');
                const sheet = host.querySelector('.de-sheet-head').getBoundingClientRect();
                const errors = [];
                if (host.scrollWidth > host.clientWidth + 1) errors.push('barra di formattazione');
                for (const el of host.querySelectorAll('.de-tts-row :is(button,.mai-tts-progress,.mai-tts-time)')) {
                    const b = el.getBoundingClientRect();
                    if (b.width && (b.left < sheet.left - 1 || b.right > sheet.right + 1)) errors.push(el.className);
                }
                return errors;
            })()`);
            const label = 'Editor sintesi '+width+' '+open;
            assert.deepEqual(errors, [], label);
            await checkMaterialFrame(run, label);
        }
    }
    await run(`document.querySelector('#elab-doc-host #de-exit').click()`);
    // Una sintesi salvata torna alla propria anteprima prima dell'elenco.
    await ready('#ec-file .ec-preview-html');
    await checkMaterialFrame(run, 'Ritorno alla sintesi');
    await run(`document.querySelector('#ec-file .ec-diretto:not(.de-primary)').click()`);
    await ready('.mm-console__area [data-sez="nuovo"] h1');
}

// Con la sidebar aperta la tabella può essere stretta anche su desktop.
// Il titolo è a filo scheda. Le intestazioni interne seguono il loro chevron.
async function checkElabora(win, run, wait) {
    win.setContentSize(1137, 810);
    const ready = async selector => {
        for (let i=0; i<100; i++) {
            if (await run('Boolean(document.querySelector('+JSON.stringify(selector)+')?.offsetWidth)')) return;
            await wait(50);
        }
        assert.fail('ELABORA · manca ' + selector);
    };
    await run(`document.documentElement.removeAttribute('data-testo-grande')`);
    await ready('.mm-box--console .mm-nav__v[data-nav]');
    await run(`(async () => {
        const mapName = 'Il ciclo dell’acqua';
        const html = buildAnalisiFonteHtml({titolo:'Prova',blocchi:[]},{mapName,includeBar:false});
        MappAIStudyDocs.save({kind:'analisi',title:'Analisi della fonte',html,mapName});
        await MappAIStudyDocs._coda();
        [...document.querySelectorAll('.mm-box--console .mm-nav__v[data-nav]')].find(b => b.innerText.includes(mapName)).click();
    })()`);
    await ready('.mm-console__area [data-sez="nuovo"] h1');
    await ready('.mm-console__area [data-sez="g:fonte"] .mm-tabg__t');
    for (const action of ['src-pdf','src-text']) {
        const selector = '.mm-box--console .mm-btn[data-azione="'+action+'"]';
        await ready(selector);
        await checkRole(win, run, selector, 'rgb(79, 70, 229)', 'rgb(255, 255, 255)', true);
    }
    for (const width of [1704,1137,760,701,700,390,320]) {
        win.setContentSize(width, 810);
        for (const open of [true,false]) {
            const info = await run(`(async () => {
                document.documentElement.toggleAttribute('data-testo-grande', ${width===760});
                const toggle = document.querySelector('.mn-progetti .mm-console__man');
                if (toggle.getAttribute('aria-expanded') !== '${open}') toggle.click();
                await document.fonts.ready;
                await new Promise(requestAnimationFrame);
                const box = document.querySelector('.mm-box--console .mm-console__area');
                const title = box.querySelector('[data-sez="nuovo"] h1').getBoundingClientRect();
                const card = box.querySelector('.mm-tabelle-progetto').getBoundingClientRect();
                const left = box.querySelector('[data-sez="g:fonte"] .mm-tabg__t > span').getBoundingClientRect().left;
                const offsets = [...box.querySelectorAll('.mm-tabg__t > span:first-of-type')]
                    .filter(el => el.offsetWidth).map(el => el.getBoundingClientRect().left-left);
                offsets.push(title.left-card.left);
                if (innerWidth > 700) {
                    const center = r => r.y + r.height / 2;
                    offsets.push(center(title)-center(toggle.getBoundingClientRect()));
                    const projects = document.querySelector('.mn-progetti h2');
                    if (projects.offsetWidth) offsets.push(center(title)-center(projects.getBoundingClientRect()));
                }
                const lines = [...box.querySelectorAll('.mm-tab__ord[data-ord="0"]')]
                    .filter(el => el.offsetWidth && el.textContent.trim()==='Nome').map(el => {
                        const r = new Range();
                        r.selectNodeContents(el.firstChild);
                        return r.getClientRects().length;
                    });
                return { offsets, lines, open:toggle.getAttribute('aria-expanded') };
            })()`);
            const label = 'ELABORA ' + width + ' ' + JSON.stringify(info);
            assert.equal(info.open, String(open), label);
            assert.ok(info.offsets.length >= 2 && info.offsets.every(dx => Math.abs(dx) <= 1), label);
            assert.ok(info.lines.length && info.lines.every(n => n === 1), label);
            await checkMargins(run,'elabora',width,open);
            if (open && (width===1704 || width===320)) await checkBreadcrumbs(run, 'ELABORA '+width);
        }
    }
    win.setContentSize(1137,810);
    await run(`document.querySelectorAll('.mm-console__area .mm-tabg.is-chiusa .mm-tabg__t').forEach(b => b.click())`);
    await ready('.mm-console__area .mm-tab__riga[data-azione^="m:an:"]');
    await ready('[data-sez="g:sintesi"] .mm-tab__riga');
    assert.deepEqual(await run(`Array.from(document.querySelectorAll('[data-sez="g:sintesi"] .mm-tab__riga'),
        row => row.cells[1].textContent.trim())`), ['Modificabile'], 'Una sola sorgente HTML anche dopo il salvataggio del PDF');
    await checkPreview(win, run, ready);
    await checkSynthesisEditor(win, run, ready);
    await ready('.mm-console__area .mm-tab__riga[data-azione^="m:an:"]');
    await run(`document.querySelector('.mm-console__area .mm-tab__riga[data-azione^="m:an:"]').click()`);
    await ready('#elab-doc-host .vs-superficie .de-bar');
    for (const width of [1704,1137,760,320]) {
        win.setContentSize(width,810);
        await run(`document.documentElement.toggleAttribute('data-testo-grande',${width===760||width===320})`);
        for (const open of [true,false]) {
            await checkMargins(run,'editor-fonte',width,open);
            await checkMaterialFrame(run, 'Editor fonte '+width+' '+open);
        }
    }
    console.log('Regia ELABORA · fonti, titoli delle tabelle, colonna Nome e scheda OK');
}

// Il profilo di prova ha già i due progetti di checkCabina.
// Flashcard, una consegna e una sessione chiusa, senza server né chiamate AI.
async function checkTeach(win, run, wait) {
    const { SUB } = require('../public/js/mappai-files-core.js');
    const base = path.join(require('electron').app.getPath('documents'),'MappAI - file');
    const dir = path.join(base, SUB.system, SUB.activity, '2B', 'Prova');
    fs.mkdirSync(dir, {recursive:true});
    fs.writeFileSync(path.join(dir,'session.json'), JSON.stringify({
        session:{ name:'Il ciclo dell’acqua', className:'2ª B', activity:'quiz', projectId:'proj_1790000000051', closedAt:1790000010000 },
        roster:[{}], students:[{}]
    }));
    for (const type of ['questions','students','scelta']) fs.writeFileSync(path.join(dir,'report-'+type+'.html'),'<p>Prova</p>');
    for (const [view, label, ready] of [
        ['teach','Il ciclo','[data-sez="consegne"] .mm-tabg__t'],
        ['live','Attività LIVE','[data-sez="live-rep"] .mm-tabg__t']
    ]) {
        win.setContentSize(1137,810);
        await run(`(() => {
            const nav = document.querySelector('.mn-progetti .mm-console__man');
            if (nav.getAttribute('aria-expanded') === 'false') nav.click();
            const item = Array.from(document.querySelectorAll('.mm-box--console .mm-nav__v')).find(b => b.innerText.includes('${label}'));
            item.click();
        })()`);
        for (let i=0; i<100; i++) {
            if (await run(`!!document.querySelector('${ready}')?.offsetWidth`)) break;
            await wait(50);
        }
        assert.ok(await run(`!!document.querySelector('${ready}')?.offsetWidth`), label);
        await run(`document.querySelectorAll('.mm-box--console .mm-tabg.is-chiusa .mm-tabg__t').forEach(b => b.click())`);
        if (view === 'teach') {
            assert.deepEqual(await run(`Array.from(document.querySelectorAll('[data-sez="g:sintesi"] .mm-tab__riga'),
                row => row.cells[1].textContent.trim())`), ['PDF'], 'INSEGNA elenca il PDF di sintesi senza duplicare la sorgente');
        }
        for (const width of [1704,1137,861,760,701,700,390,320]) {
            win.setContentSize(width,810);
            await run(`document.documentElement.toggleAttribute('data-testo-grande',${width===760||width===320})`);
            for (const open of [true,false]) await checkMargins(run,view,width,open);
            if (view==='teach' && (width===1704 || width===320)) await checkBreadcrumbs(run, 'INSEGNA '+width);
        }
    }
    console.log('Regia INSEGNA · comandi, materiali, consegne e report LIVE OK');
}

// La misura del campo e dei comandi vicini rimane invariata al passaggio del mouse.
async function checkMenu(win, run, selector) {
    await run('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"nearest",behavior:"instant"})');
    const read = () => run(`(() => {
        const button = document.querySelector(${JSON.stringify(selector)});
        const field = button.querySelector('.mn-filtro__v') || button;
        const label = button.querySelector('.mn-filtro__k');
        const s = getComputedStyle(field), r = field.getBoundingClientRect();
        const group = button.closest('.mn-filtri,.chat-materiali-azioni') || button.parentElement;
        return { width:r.width, height:r.height, x:r.x+r.width/2, y:r.y+r.height/2,
            layout:[field.offsetWidth,field.offsetHeight,button.offsetLeft,button.offsetTop],
            peers:[...group.children].filter(c=>!c.contains(button) && !c.hasAttribute('popover') && c.offsetWidth).map(c=>{
                const p = c.getBoundingClientRect();
                return [p.x,p.y,p.width,p.height];
            }),
            popover:button.hasAttribute('popovertarget'),
            weight:s.fontWeight, title:label && getComputedStyle(label).fontWeight,
            border:s.borderWidth, shadow:s.boxShadow, hover:button.matches(':hover'),
            scale:s.scale, transition:s.transitionProperty };
    })()`);
    await spostaPuntatore(win, run, selector);
    const base = await read();
    assert.ok(base.width > 0 && base.height > 0, 'Filtro visibile · ' + selector);
    await spostaPuntatore(win, run, selector, { x:Math.round(base.x), y:Math.round(base.y) });
    const hover = await read();
    const states = [base,hover];
    if (base.popover) {
        const point = { x:Math.round(base.x), y:Math.round(base.y), button:'left', clickCount:1 };
        for (const type of ['mouseDown','mouseUp']) {
            win.webContents.sendInputEvent({ type,...point });
            await new Promise(resolve => setTimeout(resolve, 80));
            states.push(await read());
        }
        assert.ok(await run('document.querySelector("#cb-scelta-materie").matches(":popover-open")'));
        await run('document.querySelector("#cb-scelta-materie").hidePopover()');
    }
    await spostaPuntatore(win, run, selector);
    const end = await read();
    assert.deepEqual([base.hover, hover.hover, end.hover], [false, true, false], selector);
    for (const item of [...states, end]) {
        assert.deepEqual([item.weight, item.border, item.shadow], ['400', '0px', 'none'], selector);
        assert.deepEqual(item.layout, base.layout, selector);
        assert.deepEqual(item.peers, base.peers, selector + ' vicini');
        if (item.title) assert.equal(item.title, '700');
        for (const axis of ['x','y']) assert.ok(Math.abs(item[axis] - base[axis]) < .5, selector + ' ' + axis);
        for (const side of ['width','height']) {
            assert.ok(Math.abs(item[side] - base[side]) < .1, selector + ' ' + side + ' ' + JSON.stringify(item));
        }
        assert.equal(item.scale, 'none', selector);
        assert.doesNotMatch(item.transition, /\bscale\b/, selector);
    }
}

// Il bordo CSS può essere zero anche quando il foglio disegna un filetto con box-shadow.
async function checkPrimary(win, run, selector, weight = '700') {
    const button = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await run(button + '.scrollIntoView({block:"nearest",behavior:"instant"})');
    const move = async point => {
        await spostaPuntatore(win, run, selector, point && { x:Math.round(point.x), y:Math.round(point.y) });
        return run(`(() => {
            const b = ${button}, s = getComputedStyle(b), r = b.getBoundingClientRect();
            const neighbors = [...b.parentElement.children].filter(el=>el!==b && el.offsetWidth)
                .map(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]);
            return { box:[b.offsetLeft,b.offsetTop,b.offsetWidth,b.offsetHeight], neighbors, x:r.left+r.width/2, y:r.top+r.height/2,
                scale:s.scale, transition:s.transition, size:[r.width,r.height], transform:s.transform,

                weight:s.fontWeight, bg:s.backgroundColor, color:s.color, hover:b.matches(':hover'),
                border:s.borderWidth, shadow:s.boxShadow, gap:s.gap, outline:s.outlineStyle, keyboard:b.matches(':focus-visible') };
        })()`);
    };
    const base = await move();
    const states = [base, await move(base), await move()];
    assert.deepEqual(states.map(s => s.hover), [false,true,false], selector);
    for (const s of states) {
        assert.deepEqual([s.border, s.shadow], ['0px','none'], selector);
        if (!s.keyboard) assert.equal(s.outline, 'none', selector);
        assert.equal(s.gap, '7px', selector);
        assert.deepEqual([s.bg, s.color], ['rgb(110, 231, 183)','rgb(64, 64, 64)'], selector);
        assert.equal(s.weight, weight, selector);
        assert.deepEqual(s.box, base.box, selector);
        assert.deepEqual(s.neighbors, base.neighbors, selector);
        assert.equal(s.scale, 'none', selector);
        assert.equal(s.transform, 'none', selector);
        assert.doesNotMatch(s.transition, /\bscale\b/,selector);
        assert.ok(Math.abs(s.x-base.x)<0.1 && Math.abs(s.y-base.y)<0.1, selector);
        for (const axis of [0,1]) assert.ok(Math.abs(s.size[axis]-base.size[axis])<0.1, selector);
    }
    // Rientrare da tastiera dopo il puntatore deve rendere visibile il focus.
    win.webContents.sendInputEvent({type:'keyDown',keyCode:'Tab'});
    win.webContents.sendInputEvent({type:'keyUp',keyCode:'Tab'});
    const focus = await run(`(async () => {
        await new Promise(requestAnimationFrame);
        const b = ${button};
        b.focus({preventScroll:true});
        await new Promise(requestAnimationFrame);
        const style = getComputedStyle(b);
        const visible = b.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
        b.blur();
        return visible;
    })()`);
    assert.ok(focus, selector + ' focus da tastiera');
}

// L'area scorre direttamente sul desktop. Nel layout compatto i suoi
// figli partecipano al flusso del corpo, che ospita anche la navigazione.
function readColumn() {
    const box = document.querySelector('.cb-kit');
    const area = box.querySelector('.mm-console__area');
    const frame = area.clientWidth ? area : area.parentElement;
    const styles = getComputedStyle(frame);
    const available = frame.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    const width = Math.min(available, parseFloat(styles.getPropertyValue('--mnc-max')));
    const start = frame.getBoundingClientRect().left + parseFloat(styles.paddingLeft) + (available-width)/2;
    const span = el => {
        const r = el.getBoundingClientRect();
        return [r.left, r.right];
    };
    const rows = [...area.children].filter(c => c.offsetWidth).map(c => [c.className, ...span(c)]);
    const out = { start, width, rows, overflow:frame.scrollWidth-frame.clientWidth };
    // Le righe occupano la colonna intera. Il testo e i pulsanti devono
    // invece seguire i margini interni delle schede, anche quando vanno a capo.
    const note = area.querySelector(':scope > .mm-piede-nota');
    const foot = area.querySelector(':scope > .mm-foot');
    const text = el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return span(range);
    };
    out.heading = text(area.querySelector('.cb-heading h1'))[0];
    if (note) out.note = text(note);
    if (foot) out.buttons = [...foot.querySelectorAll('button')].filter(b => b.offsetWidth)
        .map(b => [...span(b), b.offsetTop]);
    const title = area.querySelector('[data-sez="ud-mappe"] .mm-tabg__t');
    if (title) out.consumption = getComputedStyle(title).fontSize;
    const detail = area.querySelector('[data-sez="cb-attiva"]');
    if (detail) {
        const name = detail.querySelector('.mm-sez__t');
        const subjects = detail.querySelector('.cb-materie');
        const projects = detail.querySelector('.cb-recenti');
        const table = area.querySelector('[data-sez="tb-classi"]');
        out.active = {
            name:name.textContent, size:getComputedStyle(name).fontSize,
            classCell:table.querySelector('.cb-scelta[aria-pressed=true]').textContent,
            note:area.querySelector('.mm-piede-nota').innerText,
            projectsTitle:text(detail.querySelector('h3'))[0],
            table:table.innerText, detail:detail.innerText,
            range:span(subjects), centers:[...subjects.children].filter(e => e.offsetWidth)
                .map(e => { const r = e.getBoundingClientRect(); return r.y+r.height/2; }),
            recent:projects ? [...projects.children].map(b => [...span(b), b.scrollWidth-b.clientWidth]) : []
        };
    }
    return out;
}

function checkColumn(row, label) {
    const near = (a,b) => assert.ok(Math.abs(a-b) <= 1, label + ' ' + a + ' ≠ ' + b);
    assert.ok(row.overflow <= 1, label);
    for (const [what, start, end] of row.rows) {
        near(start, row.start);
        near(end, row.start+row.width);
    }
    const right = row.start + row.width - (row.heading - row.start);
    if (row.note) {
        near(row.note[0], row.heading);
        assert.ok(row.note[1] <= right + 1, label + ' · nota');
    }
    if (row.buttons) {
        assert.ok(row.buttons.length && row.buttons.every(([x,end]) => x >= row.heading-1 && end <= right+1),
            label + ' · comandi a fondo pagina');
        // L'ultimo comando di ogni riga deve chiudere sullo stesso margine.
        row.buttons.forEach(([,end,top], i) => {
            if (top !== row.buttons[i+1]?.[2]) near(end, right);
        });
    }
    const c = row.active;
    if (!c) return;
    assert.deepEqual([c.name,c.classCell], ['2B','2B']);
    assert.match(c.note, /classe 2B/);
    assert.match(c.table, /Medio \(normale\)/);
    assert.doesNotMatch(c.detail, /Adattamento|Medio \(normale\)/);
    assert.equal(c.centers.length, 4, label);
    const space = c.range[1]-c.range[0];
    if (space >= 540) for (const y of c.centers) near(y, c.centers[0]);
    if (space < 320) assert.ok(c.centers.at(-1)>c.centers[0], label);
    assert.equal(c.recent.length, 2, label);
    near(row.note[0], c.projectsTitle);
    near(row.buttons.at(-1)[1], c.recent.at(-1)[1]);
    near(c.range[0], c.recent[0][0]);
    near(c.range[1], c.recent[1][1]);
    for (const [left,right,overflow] of c.recent) {
        assert.ok(overflow <= 1, label);
        if (space < 500) near(right-left, space);
    }
}

async function checkPencil(win, run, selector) {
    const read = () => run(`(() => {
        const b = document.querySelector(${JSON.stringify(selector)});
        const icon = b.querySelector('svg'), s = getComputedStyle(b);
        const r = b.getBoundingClientRect(), i = icon.getBoundingClientRect();
        return { x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2), w:r.width, h:r.height,
            color:getComputedStyle(icon).color, bg:s.backgroundColor, shadow:s.boxShadow,
            icon:[i.width,i.height], hover:b.matches(':hover') };
    })()`);
    await run(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"nearest",behavior:"instant"})`);
    await spostaPuntatore(win,run,selector);
    const base = await read();
    await spostaPuntatore(win,run,selector,base);
    const hover = await read();
    assert.deepEqual([base.hover,hover.hover], [false,true], selector);
    assert.deepEqual([base.color,hover.color], ['rgb(124, 124, 124)','rgb(64, 64, 64)'], selector);
    for (const s of [base,hover]) {
        assert.deepEqual([s.icon,s.bg,s.shadow], [[16,16],'rgba(0, 0, 0, 0)','none'], selector);
        assert.deepEqual([s.x,s.y,s.w,s.h],[base.x,base.y,base.w,base.h], selector);
    }
    await spostaPuntatore(win,run,selector);
    assert.deepEqual(await read(), base, selector);
}

async function checkProfiles(win, run) {
    const click = q => run(`document.querySelector(${JSON.stringify(q)}).click()`);
    const wait = async condition => run(`(async () => {
        for (let i=0;i<150;i++) {
            if (${condition}) return;
            await new Promise(requestAnimationFrame);
        }
        throw Error('Allievi');
    })()`);
    const select = value => run(`(() => {
        const field = document.getElementById('stu-class');
        field.value = ${JSON.stringify(value)};
        field.dispatchEvent(new Event("change",{bubbles:true}));
    })()`);
    win.setContentSize(1137,810);
    await run("document.documentElement.removeAttribute('data-testo-grande')");
    await click('.cb-kit [data-nav=allievi]');
    const add = '.cb-heading [data-azione=nuovo-allievo]';
    await click(add);
    await select('cb0');
    assert.ok(await run("document.getElementById('stu-class').value==='cb0' && document.getElementById('stu-class-manual').disabled"));
    await select('__manuale__');
    await run("document.getElementById('stu-class-manual').value='3ª A';document.getElementById('stu-nick').value='Ada'");
    await click('[data-ssave]');
    await wait("document.querySelector('[data-sez=tb-allievi] .cb-scelta') && !document.querySelector('#stu-nick')");
    const manual = await run('MappAIClasses.students().find(p=>p.nickname==="Ada")');
    assert.deepEqual([manual.classId,manual.classeManuale,manual.tesseraLive],[null,'3ª A',null]);
    assert.match(await run('document.querySelector("[data-sez=tb-allievi]").innerText'), /3A/);
    await checkPencil(win,run,'[data-sez=tb-allievi] [data-azione^="stu-edit:"]');
    await click('[data-sez=tb-allievi] .cb-scelta');
    await wait("document.querySelector('.cb-recenti')?.textContent");
    assert.equal(await run("document.querySelector('.cb-recenti').innerText"), 'Nessun progetto per questo allievo.');
    assert.match(await run("document.querySelector('.cb-kit .mm-piede-nota').innerText"), /^Contesto attivo: allievo Ada$/);
    const edit = '[data-sez=cb-attiva] [data-azione^="stu-edit:"]';
    await checkPencil(win,run,edit);
    await click(edit);
    assert.deepEqual(await run("['stu-class','stu-class-manual'].map(id=>document.getElementById(id).value)"),['__manuale__','3ª A']);
    await select('cb0');
    await click('#class-accounts-modal .cls-close');
    assert.equal(await run('MappAIClasses.students().find(p=>p.nickname==="Ada").classeManuale'),'3ª A');
    // Un progetto annuale conserva l'etichetta alla creazione. CABINA deve
    // seguire l'ID anche dopo la rinomina e il riuso del vecchio nome.
    assert.ok(await run('MappAIFilesCore.idProfiloValido(MappAIClasses.activeStudentId())'));
    const progetto = await run(`(async () => {
        const p = MappAIFilesCore.datiProgetto({ titolo:${JSON.stringify(titoloCondiviso)}, anno:'2025-2026',
            materia:'Scienze', allievo:'Ada', profiloId:MappAIClasses.activeStudentId() });
        const { folderPath } = await electronAPI.destinazioneProgetto({ progetto:p });
        return electronAPI.saveVault({ folderPath, mapData:{ progetto:p, projectId:'proj_1790000000961',
            rootNodeLabel:p.titolo, userProfile:profiloDestinazioneProgetto(p),
            extractionMode:'mindmap', nodes:[], links:[], studySets:[] } });
    })()`);
    assert.equal(progetto.success, true, progetto.error);
    await click(edit);
    await run("document.getElementById('stu-nick').value='Adele'");
    await click('[data-ssave]');
    await wait("!document.querySelector('#stu-nick') && document.querySelector('.cb-recenti button')?.innerText.includes('Acqua')");
    assert.deepEqual(await run('[MappAIClasses.activeStudentName(), MappAIClasses.activeStudentId()]'), ['Adele',manual.profiloId]);
    await click(add);
    await select('__manuale__');
    await run("document.getElementById('stu-class-manual').value='3B';document.getElementById('stu-nick').value='Ada'");
    await click('[data-ssave]');
    await wait("!document.querySelector('#stu-nick') && MappAIClasses.profiloPerNome('Ada')");
    await click('[data-sez=tb-allievi] [data-azione="stu:1"].cb-scelta');
    await wait("document.querySelector('.cb-recenti')?.innerText.includes('Nessun progetto')");
    assert.notEqual(await run('MappAIClasses.activeStudentId()'), manual.profiloId);
    // Regressione: la selezione ridisegnava la tabella in cima e per nome,
    // facendo saltare anche i pulsanti vicini in un elenco lungo.
    await run(`appState.allProfiles.push(...Array.from({length:12},(_,i)=>({
        nickname:'Profilo '+String(i).padStart(2,'0'), classeManuale:'3A'
    })))`);
    await click('.cb-kit [data-nav=allievi]');
    await click('[data-sez=tb-allievi] [data-ord="0"]');
    const row = '[data-sez=tb-allievi] tbody tr:nth-child(8) .cb-scelta';
    await run(`document.querySelector('${row}').scrollIntoView({block:'center',behavior:'instant'})`);
    const positions = () => run(`(() => {
        const b = document.querySelector('${row}'), p = b.getBoundingClientRect();
        const peer = b.closest('tr').nextElementSibling.querySelector('.cb-scelta').getBoundingClientRect();
        return [b.innerText, b.closest('.mm-tab-wrap').scrollTop, peer.x,peer.y,peer.width,peer.height,
            b.offsetWidth,b.offsetHeight, Math.round(p.x+p.width/2), Math.round(p.y+p.height/2)];
    })()`);
    const initial = await positions();
    assert.ok(initial[1] > 0);
    const point = {x:initial.at(-2), y:initial.at(-1)};
    for (const type of ['mouseMove','mouseDown','mouseUp']) {
        win.webContents.sendInputEvent({type,...point,...(type==='mouseMove'?{}:{button:'left',clickCount:1})});
        await new Promise(resolve=>setTimeout(resolve,type==='mouseDown'?60:280));
        assert.deepEqual(await positions(),initial, type+' in un elenco ordinato e scorso');
    }
    assert.equal(await run("MappAIClasses.activeStudentName()"),initial[0]);
    win.webContents.sendInputEvent({type:'mouseMove',x:1,y:1});
    await click('[data-azione=colonne-allievi]');
    for (const width of [1704,1137,760,320]) {
        win.setContentSize(width,810);
        for (let i=0; i<2; i++) {
            await run('document.fonts.ready.then(()=>new Promise(requestAnimationFrame))');
            assert.ok(await run(`[...document.querySelectorAll('[data-sez=tb-allievi] :is(.mm-tab-wrap,td)')]
                .every(c=>c.scrollWidth<=c.clientWidth+1)`), 'Dettagli Allievi ' + width);
            await click('.cb-kit .mm-console__man');
        }
    }
    await click('[data-sez=tb-allievi] [data-ord="6"]');
    await click('[data-azione=colonne-allievi]');
    assert.equal(await run("document.querySelector('[data-sez=tb-allievi] th').getAttribute('aria-sort')"),'ascending');
    await run("appState.allProfiles.splice(-12);MappAIClasses.setActive('cb0',{silenzioso:true});void 0");
    console.log('Regia Allievi · creazione, dettaglio, identità dopo rinomina e riuso del nome, annullamento e matite OK');
}

// Le due mappe hanno lo stesso titolo lungo e lo stesso tipo di materiale.
// L'icona in coda deve distinguerle anche con il filtro di Adele attivo.
async function checkProjectRecipients(win, run, wait) {
    await run('MappAIClasses.setActiveStudent(MappAIClasses.profiloPerNome("Adele")); void 0');
    for (const mode of ['teach', 'elabora']) {
        win.setContentSize(1137, 810);
        await run(`MappAITeach.setMode("${mode}"); void 0`);
        const rows = `[...document.querySelectorAll('.mm-box--console .mm-nav__v')]
            .filter(b => b.querySelector('.mm-nav__t')?.textContent === ${JSON.stringify(titoloCondiviso)})`;
        for (let i=0; i<60 && !await run(rows + '.length === 2'); i++) await wait(50);
        for (const width of [1137, 390, 320]) {
            win.setContentSize(width, 810);
            await run(`document.documentElement.toggleAttribute('data-testo-grande', ${width === 320})`);
            await run('document.fonts.ready.then(() => new Promise(requestAnimationFrame))');
            const icons = await run(rows + `.map(b => {
                const d = b.querySelector('.mm-nav__dest'), icon = d?.querySelector('svg');
                const r = b.getBoundingClientRect(), p = icon?.getBoundingClientRect();
                return [b.querySelector(':scope > svg')?.dataset.lucide, icon?.dataset.lucide,
                    d?.getAttribute('aria-label'), d?.title, !!p && p.width > 0 && p.right <= r.right &&
                    p.right <= b.closest('.mm-console__side').getBoundingClientRect().right &&
                    p.left >= b.querySelector('.mm-nav__t').getBoundingClientRect().right &&
                    Math.abs(p.y+p.height/2-r.y-r.height/2) <= 1];
            })`);
            checkHeading(await run('(' + readHeading + ')("projects")'), mode + ' · nomi omonimi ' + width);
            assert.deepEqual(icons.sort(), [
                ['map', 'graduation-cap', 'Progetto di classe', 'Progetto di classe', true],
                ['map', 'user-round', 'Progetto personale', 'Progetto personale', true]
            ], mode + ' · ' + width);
        }
        await run('document.documentElement.removeAttribute("data-testo-grande"); document.querySelector(".mm-box--console .mm-close").click()');
        await wait(180);
    }
    await run('MappAIClasses.setActive("cb0",{silenzioso:true}); void 0');
    console.log('ELABORA e INSEGNA · progetti omonimi, icone e destinatari OK');
}

async function checkCabina(win, run) {
    const classe = await run(`(() => {
        const c = MappAIClasses.getActive();
        c.disciplines = ['Scienze','Matematica','Italiano'];
        return c;
    })()`);
    const { datiProgetto, CONSEGNE } = require('../public/js/mappai-files-core.js');
    const documents = require('electron').app.getPath('documents');
    for (const [i,titolo] of [titoloCondiviso,'Il ciclo dell’acqua'].entries()) {
        const folder = path.join(documents,'MappAI - file','Progetti','2026-2027','Scienze · 2ª B · Nord · '+titolo);
        fs.mkdirSync(folder, { recursive:true });
        fs.writeFileSync(path.join(folder,'index.yaml'), JSON.stringify({
            projectId:'proj_179000000005'+i, rootNodeLabel:titolo, extractionMode:'mindmap',
            progetto:datiProgetto({ titolo, materia:'Scienze', classe })
        }));
        if (i === 1) {
            const materials = path.join(folder, 'Materiale Studio');
            fs.mkdirSync(materials, {recursive:true});
            // Per l'elenco conta il formato sul disco. I due file hanno lo stesso titolo.
            fs.writeFileSync(path.join(materials,'Sintesi-acqua.html'),'<p>Il ciclo dell’acqua.</p>'.repeat(24));
            fs.writeFileSync(path.join(materials,'Sintesi-acqua.pdf'),'%PDF-1.4\n%%EOF');
            // Oltre cinque righe compare lo scorrimento locale su desktop.
            for (let n=1; n<=8; n++) fs.writeFileSync(path.join(materials,'Flashcard-acqua-'+n+'.html'),'<p>Prova</p>');
            const submissions = path.join(folder, CONSEGNE, '2B-03');
            fs.mkdirSync(submissions, {recursive:true});
            fs.writeFileSync(path.join(submissions,'Il ciclo dell’acqua in montagna.html'),'<p>Prova</p>');
        }
    }
    const ids = await run("Array.from(document.querySelectorAll('.cb-kit .mm-nav__v[data-nav]'), b => b.dataset.nav)");
    assert.ok(ids.includes('classi') && ids.includes('profilo') && ids.includes('consumi'));
    const read = () => run('(' + readHeading + ')("cabina")');
    for (const width of [1704, 2048, 1137, 760, 701, 700, 390, 320]) {
        win.setContentSize(width, 810);
        await run(`document.documentElement.toggleAttribute('data-testo-grande', ${width===320||width===760})`);
        const sizes = {};
        for (const id of ids) {
            await run(`document.querySelector('.cb-kit [data-nav="${id}"]').click()`);
            await run('document.fonts.ready.then(() => new Promise(requestAnimationFrame))');
            assert.equal(await run("document.querySelector('.cb-kit .mm-nav__v.is-attiva').dataset.nav"), id);
            if (id === 'classi' || id === 'consumi') {
                const selector = id === 'classi' ? '.cb-recenti button:nth-child(2)' : '[data-sez=ud-mappe] .mm-tabg__t';
                await run(`(async () => {
                    for (let i=0; i<120; i++) {
                        if (document.querySelector('${selector}')) return;
                        await new Promise(requestAnimationFrame);
                    }
                    throw Error('Non trovato ' + '${selector}');
                })()`);
            }
            const column = async () => {
                const row = await run('(' + readColumn + ')()');
                if (id === 'classi' || id === 'allievi') assert.ok(row.note && row.buttons, id);
                checkColumn(row, id + ' ' + width);
                if (row.active) sizes.className = row.active.size;
                if (row.consumption) sizes.projects = row.consumption;
            };
            await column();
            const before = await read();
            checkHeading(before, id);
            if (id === 'classi' || id === 'allievi') {
                const action = id === 'classi' ? 'nuova-classe' : 'nuovo-allievo';
                await checkPrimary(win, run, '.cb-kit .cb-heading [data-azione="'+action+'"]', '400');
            }
            const primary = { cartoncini:'.cb-scanner', profilo:'[data-azione="salva-prof"]',
                feedback:'[data-azione="fb-invia"]' };
            if (primary[id] && width === 1137) await checkPrimary(win, run, '.cb-kit ' + primary[id]);
            if (id === 'classi' && width === 1137) {
                await checkPencil(win,run,'[data-sez=cb-attiva] [data-azione^="cls-edit:"]');
                const selector = '[popovertarget="cb-scelta-materie"]';
                await checkMenu(win, run, selector);
            }
            // Le prove di focus sui pulsanti in fondo alla pagina possono
            // aver fatto scorrere il pannello. Confronta le due testate in cima.
            await run(`document.querySelector('.cb-kit .mm-console__area').scrollTop=0;
                document.querySelector('.cb-kit .mm-console__man').click()`);
            const after = await read();
            assert.notEqual(before.expanded, after.expanded);
            await column();
            checkHeading(after, id);
            assert.deepEqual(before.button, after.button);
            await run("document.querySelector('.cb-kit .mm-console__man').click()");
        }
        assert.ok(sizes.className && sizes.projects);
        assert.equal(sizes.className, sizes.projects);
    }
    assert.equal(await run('MappAIClasses.getActive().name'), '2ª B');
    await run("MappAIClasses.getActive().disciplines = ['Scienze']");
    console.log('Regia CABINA · assi X e Y nelle pagine del menu', ids.length);
}

// Riproduce il caso in cui la larghezza utile cambia anche a finestra
// affiancata, con la colonna di CABINA che rimane aperta.
async function checkLayout(win, run, wait) {
    const fits = async (selector, expected) => {
        const measurements = await run(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
            .filter(el => el.offsetWidth > 0)
            .map(el => [el.innerText.slice(0, 32), el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])`);
        assert.equal(measurements.length, expected, selector);
        for (const [label, dx, dy] of measurements) {
            assert.ok(dx <= 1 && dy <= 1, selector + ' ' + label + ' ' + dx + '×' + dy);
        }
    };
    await run('localStorage.setItem("mappai_output_metacomprensione", "1"); MappAICreaOutput.imposta("metacomprensione"); void 0');
    for (const [width, large] of [[320, true], [390, false]]) {
        win.setContentSize(width, 810);
        await run('document.documentElement.toggleAttribute("data-testo-grande",' + large + ')');
        await wait(250);
        await fits('#header-utils .mn-briciole, #lettura-crea-host select[data-field="purpose"]', 2);
        await checkBreadcrumbs(run, 'Metacomprensione ' + width);
    }
    await run('window.openCabina("consumi"); void 0');
    await wait(350);
    for (const [width, large] of [[1137, false], [760, true], [320, true]]) {
        win.setContentSize(width, 810);
        await run('document.documentElement.toggleAttribute("data-testo-grande",' + large + ')');
        await wait(250);
        await fits('.cb-kit [data-sez="ud-mappe"] .de-ns-menu-btn > span', 3);
        checkHeading(await run('(' + readHeading + ')("cabina")'), 'Consumi AI ' + width);
    }
    await run('document.querySelector(".cb-kit [data-nav=aspetto]").click()');
    await wait(250);
    await fits('.cb-heading h1', 1);
    checkHeading(await run('(' + readHeading + ')("cabina")'), 'Aspetto e leggibilità');
    assert.ok(await run(`Array.from(document.querySelectorAll('[data-sez="fn-elenco"] .mm-voce'))
        .some(el => el.textContent.includes("Atkinson") && el.offsetWidth && el.getBoundingClientRect().right <= innerWidth)`));
    console.log('Regia CREA e CABINA · testi, titoli e filtri OK');
    await checkCabina(win, run);
    await checkProfiles(win, run);
    await run('document.querySelector(".cb-kit .mm-close").click()');
    await wait(250);
    await checkProjectRecipients(win, run, wait);
    // Un progetto aperto in ELABORA diventa il contesto anche di INSEGNA,
    // dove i filtri sono presenti solo nella vista generale.
    for (const mode of ['teach', 'elabora']) {
        await run(`MappAITeach.setMode("${mode}"); void 0`);
        await wait(350);
        await checkProjects(win, run, mode);
        await checkMenu(win, run, '.mm-box--console .mn-filtro');
        await checkMenu(win, run, '.mm-box--console .mn-filtro + .mn-filtro');
        if (mode === 'elabora') await checkElabora(win, run, wait);
        else await checkTeach(win, run, wait);
        await run('document.querySelector(".mm-box--console .mm-close").click()');
        await wait(180);
    }
    console.log('Regia ELABORA e INSEGNA · hover del filtro Classe OK');
}
