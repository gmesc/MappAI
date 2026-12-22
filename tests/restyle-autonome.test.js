'use strict';

// Per le prove di stile effettivo eseguire node_modules/.bin/electron tests/restyle-autonome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

if (!process.versions.electron) {
    const { test } = require('node:test');
    test('Regia · i pulsanti grigi condividono il fondo e non cambiano scala', () => {
        for (const name of ['mappai-ui', 'mappai-modal-tokens', 'mappai-regia', 'style']) {
            const css = read('public/css/' + name + '.css');
            assert.doesNotMatch(css, /#f4f4f4|\bscale:\s*1\.0*[1-9]|\bscale\(1\.0*[1-9]/i, name);
            if (name === 'mappai-ui' || name === 'mappai-modal-tokens') {
                assert.match(css, /--(?:mm|ui)-toolbar-fondo:\s*(?:#f1f4f8|var\(--mm-neutro\))/i);
            }
        }
        for (const file of ['public/quiz-cartoncini/scanner.css', 'public/live/materials.html', 'public/js/mappai-lenses.js', 'tools/voxel-proto/studio.html']) {
            assert.doesNotMatch(read(file), /\bscale:\s*1\.0*[1-9]|\bscale\(1\.0*[1-9]/i, file);
        }
        assert.match(read('public/css/mappai-modal-tokens.css'), /--mm-neutro:\s*#f1f4f8\b/i);
        assert.match(read('public/css/style.css'), /#floating-actions-menu label\s*\{[^}]*background-color:\s*var\(--mm-neutro,/);
        assert.match(read('public/js/mappai-live-teacher.js'), /actBtn\('lv-mstop',[^\n]*var\(--mm-neutro,/);
    });
    test('Regia · scanner e telefono non ereditano cornici o hover sul pulsante spento', () => {
        const css = read('public/css/mappai-ui.css');
        assert.ok(!/\.ui-btn:hover\s*\{/.test(css), 'Il colore hover esclude i pulsanti disabilitati');
        const scanner = read('public/quiz-cartoncini/scanner.css');
        assert.ok(!/select\.ui-btn[^{]*:hover\s*\{[^}]*box-shadow:\s*inset/.test(scanner), 'La tendina è senza cornice');
        for (const file of ['index', 'telefono', 'hotspot/index']) {
            assert.match(read('public/quiz-cartoncini/' + file + '.html'), /href="[^"]*ui\.css"/);
        }
    });
} else {
    const { app, BrowserWindow, session } = require('electron');
    app.disableHardwareAcceleration();
    app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'regia-autonome-')));
    setTimeout(() => app.exit(2), 45000);
    app.whenReady().then(async () => {
        // Usare l'HTML e i fogli reali, senza avviare i gestori di rete, cartelle o fotocamera.
        const ses = session.fromPartition('regia-autonome');
        const origin = 'https://mappai.invalid';
        const assets = { '/ui.css':'/public/css/mappai-ui.css', '/telefono.css':'/public/quiz-cartoncini/telefono.css' };
        ses.protocol.handle('https', request => {
            const url = new URL(request.url);
            if (url.origin === origin && url.pathname === '/proiezione') {
                // La LIM riceve l'HTML da statistiche.js nella finestra di proiezione.
                const lim = read('public/quiz-cartoncini/statistiche.js').match(/d\.write\(`([^`]+)`\);/)[1];
                const css = ['mappai-ui', 'mappai-console-manifesto'].map(name =>
                    '<link rel="stylesheet" href="/public/css/' + name + '.css">').join('');
                return new Response(lim.replace('</head>', css + '</head>'), { headers:{ 'Content-Type':'text/html' } });
            }
            const file = assets[url.pathname] || url.pathname;
            const mime = { '.css':'text/css', '.html':'text/html', '.ttf':'font/ttf' }[path.extname(file)];
            if (url.origin !== origin || !mime || !/^\/(public\/|tools\/voxel-proto\/studio\.html$)/.test(file)
                || !fs.existsSync(path.join(root, file))) return new Response(null, { status:404 });
            const body = mime === 'text/html' ? read(file).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
                : fs.readFileSync(path.join(root, file));
            return new Response(body, { headers:{ 'Content-Type':mime } });
        });
        const win = new BrowserWindow({ show:false, width:1137, height:810, useContentSize:true,
            webPreferences:{ session:ses, sandbox:true, backgroundThrottling:false } });
        const wc = win.webContents;
        const open = async (file, setup) => {
            await win.loadURL(origin + '/' + file);
            await wc.executeJavaScript('(' + setup.toString() + ')(); document.fonts.ready.then(() => true)');
        };
        const green = 'rgb(110, 231, 183)', indigo = 'rgb(79, 70, 229)';
        const sample = async (selector, hovered) => {
            const el = document.querySelector(selector);
            el.scrollIntoView({ block:'center', behavior:'instant' });
            // Il puntatore e la transizione possono arrivare in fotogrammi diversi.
            let stable = 0;
            for (let i = 0; i < 90 && stable < 2; i++) {
                await new Promise(requestAnimationFrame);
                const ready = el.matches(':hover') === hovered &&
                    !el.getAnimations().some(a => a instanceof CSSTransition && (a.pending || a.playState === 'running'));
                stable = ready ? stable + 1 : 0;
            }
            if (stable < 2) throw new Error('Stato del puntatore instabile su ' + selector);
            const r = el.getBoundingClientRect(), s = getComputedStyle(el);
            return { x:Math.round(r.x + r.width/2), y:Math.round(r.y + r.height/2), hover:el.matches(':hover'),
                bg:s.backgroundColor, text:s.color, border:s.borderWidth, shadow:s.boxShadow, scale:s.scale, line:s.textDecorationLine,
                weight:s.fontWeight, size:[r.width,r.height] };
        };
        const move = ({x,y}) => wc.sendInputEvent({ type:'mouseMove', x, y });
        async function focus(selector, width) {
            // Rende visibile il focus del documento caricato senza attivare la finestra nascosta.
            if (!wc.debugger.isAttached()) wc.debugger.attach();
            await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled:true });
            wc.sendInputEvent({ type:'keyDown', keyCode:'Tab' });
            wc.sendInputEvent({ type:'keyUp', keyCode:'Tab' });
            const outline = await wc.executeJavaScript(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                el.focus({ preventScroll:true });
                const style = getComputedStyle(el);
                return [el.matches(':focus-visible'), style.outlineWidth, style.outlineStyle, style.outlineColor];
            })()`);
            assert.deepEqual(outline, [true, width + 'px', 'solid', 'rgb(234, 88, 12)'], selector);
        }
        async function check(selector, expected) {
            const state = hovered => wc.executeJavaScript('(' + sample.toString() + ')(' + JSON.stringify(selector) + ',' + hovered + ')');
            move({ x:0, y:0 });
            const base = await state(false);
            move(base);
            const hover = await state(true);
            move({ x:0, y:0 });
            const out = await state(false);
            assert.ok(hover.hover && !out.hover, selector);
            assert.deepEqual([hover.border, hover.shadow, hover.line, out.bg, out.scale], ['0px','none','none',base.bg,'none'], selector);
            assert.equal(hover.scale, 'none', selector);
            assert.deepEqual(hover.size, base.size, selector);
            if (expected === 'menu') {
                assert.equal(hover.weight, '400', selector);
                assert.equal(hover.bg, base.bg, selector);
            } else {
                assert.equal(hover.bg, expected, selector);
                if (expected === green) assert.deepEqual([base.bg,hover.text], [green,base.text], selector);
            }
        }
        await open('public/live/timeline-build.html', () => {
            document.querySelector('#build').classList.add('on');
            document.querySelector('#free-wrap').style.display='block';
        });
        await check('#f-add', green);
        await open('public/tutor/student.html', () => {
            document.querySelectorAll('#app,#write-view').forEach(n=>n.classList.remove('hidden'));
            document.querySelector('#composer').classList.add('hidden');
        });
        await check('#submit-btn', green);
        await open('public/collab/student.html', () => {
            document.querySelector('#join').style.display='none';
            document.querySelector('#editor').style.display='flex';
        });
        await check('#add-btn', green);
        await check('#done-btn', green);
        await check('#link-btn', indigo);
        await check('#center-btn', indigo);
        await open('tools/voxel-proto/studio.html', () => {
            document.querySelector('#p-new').classList.add('open');
            for (let el=document.querySelector('#new-kind');el && el.id!=='p-new';el=el.parentElement) el.style.removeProperty('display');
            document.querySelector('#src-list').innerHTML='<button type="button" class="it">Acqua</button>';
        });
        await check('#new-kind', 'menu');
        await check('#src-list .it', indigo);
        await check('#new-go', green);
        await open('public/quiz-cartoncini/index.html', () => {
            document.querySelector('#scelta-sorgente').hidden=false;
            document.querySelector('#qc-proiezione').hidden=false;
        });
        await check('#qc-grafico', 'menu');
        await focus('#qc-grafico', 2);
        await check('#sorgente', 'menu');
        await wc.executeJavaScript('document.getElementById("sorgente").disabled=true');
        await check('#sorgente:disabled', 'menu');
        await check('#carica', indigo);
        await focus('#carica', 2);
        win.setContentSize(390, 810);
        await wc.executeJavaScript('document.getElementById("guida-smartphone").showModal()');
        await check('#guida-telefono', 'menu');
        assert.ok(await wc.executeJavaScript(`(() => {
            const d = document.getElementById('guida-smartphone');
            return d.scrollWidth <= d.clientWidth && [...d.querySelectorAll('select')].every(s => s.scrollWidth <= s.clientWidth);
        })()`), 'Nella guida a 390 px le due tendine sono leggibili per intero');
        win.setContentSize(1137, 810);
        await open('proiezione', () => {
            document.documentElement.dataset.theme = 'light';
            document.querySelector('#qc-tema').textContent = 'Tema scuro';
        });
        await focus('#qc-tema', 3);
        await open('public/quiz-cartoncini/telefono.html', () => { document.querySelector('#vota').hidden=false; });
        await check('#vota:disabled', green);
        await focus('#avvia', 2);
        await open('public/live/materials.html', () => {
            document.querySelector('#list').innerHTML='<div class="card"><a class="fn" href="#" data-pdf>Acqua.pdf</a><button class="dl">PDF</button></div>';
        });
        await check('.fn[data-pdf]', indigo);
        await check('button.dl', indigo);
        await open('public/index.html', () => {
            document.documentElement.classList.add('manifesto');
            document.body.innerHTML='<div class="fx-dialog"><div class="fx-actions"><button class="fx-confirm">Crea</button><button class="fx-cancel">Annulla</button></div></div>';
        });
        await check('.fx-confirm', green);
        await check('.fx-cancel', indigo);
        await wc.debugger.sendCommand('Emulation.setEmulatedMedia', {
            features:[{ name:'prefers-reduced-motion', value:'reduce' }]
        });
        await check('.fx-confirm', green);
        console.log('OK · Regia su Timeline, Tutor, Mappa, Studio, Cartoncini, LIM, telefono, Portale e cartelle');
        app.exit(0);
    }).catch(err => { console.error(err); app.exit(1); });
}
