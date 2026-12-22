'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const pdfjs = require('../public/js/pdf.min.js');
const jspdf = require('../public/js/jspdf.umd.min.js');
const { AR } = require('../public/js/vendor/js-aruco2/aruco.js');
require('../public/js/vendor/js-aruco2/dictionaries/apriltag_16h5.js');
pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('../public/js/vendor/pdf.worker.min.js');

function generatore() {
    const window = {jspdf, AR};
    for (const file of ['js/vendor/atkinson-font.js', 'quiz-cartoncini/stampa-mazzo.js']) {
        vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public',file),'utf8'),{window});
    }
    window.MappAIFont = {registraIn(pdf, id) {
        assert.equal(id,'atkinson');
        const font = window.MappAIFont_atkinson;
        assert.ok(font.registerInto(pdf));
        return font.fontName;
    }};
    return window.MappAIStampaCartoncini;
}

function lettereAiBordi(oggetti) {
    const bordi = new Map();
    for (const {str, transform} of oggetti) {
        if (!/^[ABCD]$/.test(str)) continue;
        const x = transform[4] - 595.28 / 2, y = transform[5] - 841.89 / 2;
        const lato = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'destra' : 'sinistra') : (y > 0 ? 'alto' : 'basso');
        bordi.set(lato,str);
    }
    return ['alto','destra','basso','sinistra'].map(lato=>bordi.get(lato)).join('');
}

for (const lato of ['lungo','corto']) {
    test('PDF dei cartoncini con ribaltamento sul lato ' + lato, async t => {
        const pdf = await generatore().genera(lato);
        const doc = await pdfjs.getDocument({data:new Uint8Array(pdf.output('arraybuffer')),verbosity:0}).promise;
        t.after(()=>doc.destroy());
        assert.equal(doc.numPages,60);
        assert.deepEqual(await doc.getViewerPreferences(), {PrintScaling:'None', Duplex:lato==='lungo' ? 'DuplexFlipLongEdge' : 'DuplexFlipShortEdge'});
        for (let n=1; n<=30; n++) {
            const fronte = await doc.getPage(2*n-1), retro = await doc.getPage(2*n);
            assert.deepEqual(fronte.view,[0,0,595.28,841.89]);
            assert.deepEqual(retro.view,fronte.view);
            const a = (await fronte.getTextContent()).items.filter(i=>i.str.trim());
            const b = (await retro.getTextContent()).items.filter(i=>i.str.trim());
            assert.equal(lettereAiBordi(a),'ABCD');
            assert.equal(a.length,4);
            assert.equal(lettereAiBordi(b),lato==='lungo' ? 'ADCB' : 'CBAD');
            assert.deepEqual(b.filter(i=>/^\d+$/.test(i.str)).map(i=>i.str),[String(n).padStart(2,'0')]);
        }
    });
}

