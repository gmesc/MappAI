'use strict';

// Da eseguire anche con node_modules/.bin/electron tests/restyle-superfici.test.js
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.join(__dirname, '../public');

if (!process.versions.electron) {
    const test = require('node:test');
    const { CSS } = require('../public/js/mappai-quiz-mc-view.js');
    test('Regia LIVE · Quiz e Domande aperte usano la stessa variante per la lettura vocale', () => {
        for (const file of ['student.html', 'scelta.html']) {
            const page = fs.readFileSync(path.join(root, 'live', file), 'utf8');
            assert.match(page, /<body class="qmc-live">/);
            assert.match(page, /mappai-quiz-mc-view\.js/);
        }
        assert.match(CSS, /\.qmc-live \.qmc button\.tts \{[^}]*min-height:44px/);
        assert.match(CSS, /\.qmc-live \.qmc \.opt \{[^}]*var\(--mm-btn-pad-testo\)/);
    });
} else {
    const { app, BrowserWindow, session } = require('electron');
    const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'regia-live-'));
    app.setPath('userData', profile);
    app.disableHardwareAcceleration();
    setTimeout(() => app.exit(2), 45000);
    app.whenReady().then(async () => {
        // Il renderer carica la pagina del prodotto. Il protocollo locale risponde
        // solo con i suoi asset e con una sessione fittizia, senza aprire porte.
        const ses = session.fromPartition('regia-live');
        const origin = 'https://mappai.invalid';
        let mappa = false;
        ses.protocol.handle('https', request => {
            const url = new URL(request.url);
            const mime = { '.css':'text/css', '.html':'text/html', '.js':'text/javascript',
                '.ttf':'font/ttf', '.woff2':'font/woff2' };
            const file = url.pathname;
            const type = mime[path.extname(file)];
            if (url.origin !== origin) return new Response(null, { status:403 });
            if (file === '/api/materials') return Response.json({ name:'Scienze', files:[
                { file:'Il ciclo della materia e le trasformazioni degli stati fisici.pdf', size:1200 },
                { file:'La pioggia.txt', size:100 }
            ] });
            if (mappa) {
                if (file === '/api/session') return Response.json({ session:{ name:'Scienze', rootLabel:'La fotosintesi clorofilliana' } });
                if (file === '/api/join') return Response.json({ nick:'Prova', color:'#eab308',
                    nodes:[{ id:'n1', x:0, y:1, size:'m', text:'Foglia', color:'#eab308' }] });
                if (file === '/api/board') return Response.json({ groups:[] });
            }
            if (file === '/api/session') return Response.json({ phase:'running', name:'Acqua', activity:'Quiz', className:'2B' });
            if (file === '/api/join') return Response.json({ phase:'running', questions:[
                { idx:0, kind:'mc', text:'Che cosa si forma sul vetro?', options:['Gocce di acqua', 'Granelli di sale'] }
            ] });
            if (!type || !/^\/public\/[\w./-]+$/.test(file)) return new Response(null, { status:404 });
            const asset = path.join(root, file.slice('/public/'.length));
            return fs.existsSync(asset) ? new Response(fs.readFileSync(asset), { headers:{ 'Content-Type':type } })
                : new Response(null, { status:404 });
        });
        ses.protocol.handle('http', () => new Response(null, { status:403 }));
        const win = new BrowserWindow({ show:false, useContentSize:true,
            webPreferences:{ session:ses, sandbox:true, backgroundThrottling:false } });
        const attendi = async selector => {
            for (let i=0; i<100; i++) {
                const el = document.querySelector(selector);
                if (el) return el;
                await new Promise(resolve => setTimeout(resolve, 25));
            }
            throw new Error('Elemento mancante ' + selector);
        };
        const run = fn => win.webContents.executeJavaScript('(' + fn.toString() + ')(' + attendi.toString() + ')');
        await win.loadURL(origin + '/public/live/student.html?s=regia');
        await run(async attendi => {
            (await attendi('.ma-cella')).click();
            document.querySelector('.ma-numero').value = '07';
            document.querySelector('.ma-entra').click();
            await attendi('#player .opt');
            await document.fonts.ready;
        });
        for (const width of [1137, 390, 320]) {
            win.setContentSize(width, 810);
            const sizes = await run(async () => {
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const buttons = Array.from(document.querySelectorAll('#qbody button'));
                const measure = () => buttons.map(b => ({
                    width:b.offsetWidth, height:b.offsetHeight, padding:getComputedStyle(b).padding,
                    voice:b.classList.contains('tts')
                }));
                const before = measure();
                buttons.forEach(b => { b.disabled = true; });
                const after = measure();
                buttons.forEach(b => { b.disabled = false; });
                return { before, after, width:innerWidth, overflow:document.documentElement.scrollWidth - innerWidth };
            });
            assert.equal(sizes.width, width);
            assert.equal(sizes.overflow, 0);
            assert.deepEqual(sizes.before, sizes.after);
            assert.equal(sizes.before.length, 4);
            for (const b of sizes.before) {
                assert.ok(b.height >= 44);
                if (b.voice) assert.equal(b.width, 44);
                else assert.equal(b.padding, '10px');
            }
        }
        console.log('OK · Quiz LIVE, misure di opzioni e audio in risposta e correzione alle tre larghezze');
        // Un solo quesito fittizio. Passare al riepilogo senza inviare la consegna.
        const center = await run(async attendi => {
            document.getElementById('next').click();
            const submit = await attendi('#done.on #submit');
            submit.scrollIntoView({block:'center', behavior:'instant'});
            const r = submit.getBoundingClientRect();
            return { x:Math.round(r.x+r.width/2), y:Math.round(r.y+r.height/2) };
        });
        win.webContents.sendInputEvent({ type:'mouseMove', ...center });
        await new Promise(resolve => setTimeout(resolve, 250));
        const submit = await run(() => {
            const b = document.getElementById('submit'), s = getComputedStyle(b);
            return [b.matches(':hover'), s.backgroundColor, s.color, s.borderWidth, s.boxShadow];
        });
        assert.deepEqual(submit, [true,'rgb(110, 231, 183)','rgb(64, 64, 64)','0px','none']);
        console.log('OK · Consegna LIVE verde senza cornice al passaggio del puntatore');
        for (const width of [320, 390]) {
            win.setContentSize(width, 568);
            await win.loadURL(origin + '/public/live/materials.html?s=regia');
            const portale = await run(async attendi => {
                const pdf = await attendi('button.dl');
                await document.fonts.ready;
                pdf.click();
                const menu = await attendi('.mm-pdf-menu');
                const rect = menu.getBoundingClientRect();
                return {
                    cards:Array.from(document.querySelectorAll('.card'), c => c.offsetWidth),
                    rows:Array.from(menu.querySelectorAll('small'), el => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)),
                    left:rect.left, right:innerWidth - rect.right, overflow:document.documentElement.scrollWidth - innerWidth
                };
            });
            assert.equal(portale.cards.length, 2);
            assert.equal(portale.cards[0], portale.cards[1]);
            assert.ok(portale.left >= 10 && portale.right >= 10 && portale.overflow <= 0);
            assert.equal(portale.rows.length, 2);
            assert.ok(portale.rows.every(n => n > 0 && n < 1.1));
        }
        console.log('OK · Portale, schede allineate e menu PDF leggibile a 320 e 390 px');
        mappa = true;
        win.setContentSize(320, 810);
        await win.loadURL(origin + '/public/collab/student.html?s=regia');
        const misure = await run(async attendi => {
            for (const fila of [0,1,2]) (await attendi('[data-fila="' + fila + '"]')).click();
            document.querySelector('.ma-entra').click();
            const root = await attendi('.sroot .map-label');
            await document.fonts.ready;
            const center = el => { const r = el.getBoundingClientRect(); return r.y + r.height / 2; };
            return {
                badge:getComputedStyle(document.querySelector('.nick-badge')).color,
                fill:getComputedStyle(root).fill, stroke:getComputedStyle(root).stroke,
                offsets:Array.from(document.querySelectorAll('.map-label'), label => center(label) - center(label.previousElementSibling)),
                rows:new Set(Array.from(document.querySelectorAll('.chip, .size-btn'), el => el.offsetTop)).size
            };
        });
        assert.equal(misure.badge, 'rgb(64, 64, 64)');
        assert.equal(misure.fill, 'rgb(255, 255, 255)');
        assert.equal(misure.stroke, 'rgb(15, 23, 42)');
        assert.equal(misure.offsets.length, 2);
        assert.ok(misure.offsets.every(d => Math.abs(d) < 1));
        assert.equal(misure.rows, 2);
        console.log('OK · Mappa LIVE, identità, radice lunga, centratura dei nodi e tavolozza a 320 px');
    }).then(() => app.exit(0), err => { console.error(err); app.exit(1); });
}
