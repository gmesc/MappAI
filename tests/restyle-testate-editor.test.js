'use strict';

// Eseguire anche con node_modules/.bin/electron tests/restyle-testate-editor.test.js
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.join(__dirname, '../public');

if (!process.versions.electron) {
    require('node:test')('Lettura · il chevron segue la prima riga del titolo e la distanza del kit', () => {
        const css = fs.readFileSync(path.join(root, 'css/mappai-percorso-lettura.css'), 'utf8');
        assert.match(css, /\.lettura-materials-block > \.lettura-materials-heading\s*\{[^}]*gap:\s*var\(--ui-gap\)/);
        assert.match(css, /\.lettura-materials-heading > :is\(i,svg\)\s*\{[^}]*margin-block-start:[^;]*1lh[^;]*var\(--mm-icona\)/);
    });
} else {
    const { app, BrowserWindow, session } = require('electron');
    app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'regia-editor-')));
    app.disableHardwareAcceleration();
    setTimeout(() => app.exit(2), 30000);
    app.whenReady().then(async () => {
        session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, cb) => cb({ cancel:true }));
        const win = new BrowserWindow({ show:false, useContentSize:true, webPreferences:{ backgroundThrottling:false } });
        const run = (fn, doc = false) => win.webContents.executeJavaScript('(' + fn.toString() + ')(' + doc + ')');
        await win.loadFile(path.join(root, 'index.html'));
        await run(() => { localStorage.mappai_lang_onboarded = '1'; });
        await win.loadFile(path.join(root, 'index.html'));
        const open = doc => {
            const E = window.MappAIPercorsoLetturaEditor;
            const paragraphs = [{ id:'p', type:'paragraph', text:'Ada parte domani.', emphasis:[] }];
            const activities = [{ id:'q', revision:1, format:'open', question:'Quando parte Ada? Indica le parole che lo spiegano.',
                operation:'inferenze', difficulty:'base', lines:3, reference:{ scope:'whole', paragraphIds:[] },
                teacher:{ answer:'Domani.', criteria:[], evidence:[] } }];
            const draft = { schemaVersion:1, kind:'percorso-lettura', projectId:'test', percorsoId:'lettura', title:'Viaggio', language:'it',
                source:{ sourceId:'fonte', sourceRevision:1, paragraphs, provenance:{ kind:'text' } }, activities,
                sequence:window.MappAIPercorsoLetturaCore.initialSequence(paragraphs, activities) };
            document.documentElement.dataset.manSezionePendente = 'elabora';
            window.MappAIModal.open({ titolo:draft.title, taglia:'xl', layout:'console', piena:true,
                nav:doc ? [] : [{ id:'attivita', etichetta:'Attività e verifiche', attiva:true }],
                tela:doc ? { id:'lettura-fonte' } : { id:'lettura-materiali', forma:'colonna' },
                azioni:doc ? [] : [{ id:'__chiudi', etichetta:'Chiudi' }],
                suApertura(box) {
                    const host = box.querySelector('[data-tela]');
                    if (doc) {
                        box.classList.add('lettura-source-console', 'lettura-source-console--doc');
                        window.MappAIDocEditor.assicuraStili();
                        E.mountSource(host, { draft, labels:E.sourceLabels(), readOnly:true, documento:true,
                            onExit:() => box.querySelector('.mm-close').click() });
                    } else {
                        box.classList.add('lettura-materials-console');
                        E.mountMaterials(host, { draft, labels:E.materialsLabels(), readOnly:true });
                    }
                    window.safeCreateIcons();
                } });
        };
        await run(open);
        for (const width of [1137, 743]) {
            win.setContentSize(width, 810);
            const rows = await run(async () => {
                document.documentElement.toggleAttribute('data-testo-grande', innerWidth === 743);
                await document.fonts.ready;
                return Array.from(document.querySelectorAll('.lettura-materials-heading'), row => {
                    const measure = () => {
                        const a = row.querySelector(':scope > svg').getBoundingClientRect();
                        const b = row.querySelector('strong').getBoundingClientRect();
                        return { open:row.parentElement.open, x:b.left, gap:b.left - a.right,
                            dy:a.top + a.height / 2 - b.top - b.height / 2, visible:a.width > 0 && b.width > 0 };
                    };
                    const before = measure();
                    row.click();
                    const after = measure();
                    row.click();
                    return [before, after, measure()];
                });
            });
            assert.equal(rows.length, 2);
            const [openArea, closedArea, backArea] = await run(() => {
                const box = document.querySelector('[data-man-sezione="elabora"] .lettura-materials-console');
                const handle = box.querySelector('.mm-head .mm-console__man');
                const area = () => box.querySelector('.mm-console__area').getBoundingClientRect().toJSON();
                const a = area();
                handle.click();
                const b = area();
                handle.click();
                return [a, b, area()];
            });
            assert.equal(openArea.y, closedArea.y);
            assert.ok(closedArea.width > openArea.width);
            assert.deepEqual(backArea, openArea);
            for (const [before, after, back] of rows) {
                assert.notEqual(before.open, after.open);
                assert.deepEqual(back, before);
                for (const r of [before, after]) {
                    assert.ok(r.visible);
                    assert.equal(r.gap, 12);
                    assert.equal(r.x, rows[0][0].x);
                    assert.ok(Math.abs(r.dy) < 0.5, JSON.stringify({ width, ...r }));
                }
            }
            console.log('OK · Testo e Attività, centratura e distanza dopo apertura e chiusura a', width, 'px');
        }
        await run(() => document.querySelector('.lettura-materials-console .mm-close').click());
        await run(open, true);
        for (const width of [1137, 390]) {
            win.setContentSize(width, 810);
            const frame = await run(() => {
                const box = document.querySelector('[data-man-sezione="elabora"] .lettura-source-console--doc');
                const body = box.querySelector('.mm-body--console');
                const style = getComputedStyle(body);
                const area = box.querySelector('.lettura-source-doc').getBoundingClientRect();
                return { side:box.querySelector('.mm-console__side').offsetWidth, button:box.querySelector('.mm-console__man').offsetWidth,
                    available:body.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), width:area.width };
            });
            assert.equal(frame.side, 0);
            assert.equal(frame.button, 0);
            assert.ok(frame.width > 0 && Math.abs(frame.width - frame.available) < 1, JSON.stringify(frame));
            console.log('OK · Controlla il testo occupa tutta la larghezza disponibile a', width, 'px');
        }
    }).then(() => app.exit(0), e => { console.error(e); app.exit(1); });
}
