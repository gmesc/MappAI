'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const live = require('../public/js/mappai-live-core.js');
const teacher = fs.readFileSync(require.resolve('../public/js/mappai-timeline-teacher.js'), 'utf8');

// Render dei tre QR con lo stesso input, senza server, finestre reali o timer.
for (const [tipo, codice] of [['LAN', '0012'], ['web', '0987'], ['senza classe', '']]) {
    test('Timeline LIVE · QR e codice coerenti fra pannello, ingrandimento e LIM · ' + tipo, () => {
        const urls = [];
        const trigger = { focus() {} };
        let overlay, proiezione;
        const lim = {
            open() {}, close() {}, addEventListener() {}, getElementById() {},
            write(html) { proiezione = html; }
        };
        const window = {
            MappAILiveCore: live,
            MappAIModal: { prossimoZ: () => 20005 },
            MappAILive: { finestraMobile: () => ({
                querySelector: () => ({ closest: () => trigger })
            }) },
            MappAITimeline: { mergedEventsHtml: () => '' },
            open: () => ({ document: lim })
        };
        vm.runInNewContext(teacher, {
            window, document: {
                body: { appendChild(el) { overlay = el; } },
                getElementById() {},
                createElement: () => ({
                    style: {}, setAttribute() {}, focus() {},
                    set textContent(value) { this.innerHTML = value; }
                })
            },
            setInterval() {}, clearInterval() {},
            fetch: async () => ({ json: async () => ({}) }),
            qrcode: () => ({ addData(url) { urls.push(url); }, make() {}, createDataURL: () => 'qr' })
        });
        const web = tipo === 'web';
        const base = web ? 'https://example.test/j/prova' : 'http://127.0.0.1:8080';
        const url = web ? base : base + '/public/live/timeline-build.html?s=esempio';
        const atteso = codice ? url + '#anno=' + codice : url;
        const tl = window.MappAITimelineLive;
        tl.riaggancia({ urls: [base], codiceAnno: codice, netMode: tipo, token: 'esempio' });
        trigger.onclick();
        tl.openProjection();
        assert.deepEqual(urls, [atteso, atteso, atteso]);
        assert.match(overlay.style.cssText, /z-index:20005;/);
        assert.ok(overlay.innerHTML.includes(url));
        for (const html of [overlay.innerHTML, proiezione]) {
            assert.doesNotMatch(html, /#anno=/);
            assert.equal(html.includes('Codice classe'), Boolean(codice));
            if (codice) assert.ok(html.includes('<strong>' + codice + '</strong>'));
        }
    });
}
