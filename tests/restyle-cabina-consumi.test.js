'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const core = require('../public/js/mappai-usage-core.js');

function cruscotto() {
    const window = { MappAIUsageCore: core };
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/mappai-usage-dashboard.js'), 'utf8'), {
        window, localStorage: { getItem: () => '0.9' },
        matchModelKB: (modello, provider) => modello === 'ignoto' ? null :
            { inputCost: provider === 'google' ? 1 : 2, outputCost: 4 }
    });
    return window.MappAIUsageDash;
}

const google = { model: 'uno', provider: 'google', inTok: 1000000, outTok: 500000, cat: 'pipeline', sub:'mappa' };
const infomaniak = { ...google, model: 'due', provider: 'infomaniak', cat:'study', sub:'quiz_mc' };

test('CABINA usa le stesse sei misure per i progetti e il dettaglio, con la valuta del provider', () => {
    const d = cruscotto();
    assert.deepEqual([...d.misure()], ['Chiamate AI', 'Token IN', 'Token OUT', 'Costo IN', 'Costo OUT', 'Totale']);
    assert.deepEqual([...d.riepilogo([google, infomaniak])], ['2',core.fmtTok(2000000),core.fmtTok(1000000),
        core.fmtChf(2.9),core.fmtChf(3.8),core.fmtChf(6.7)]);
    assert.deepEqual([...d.riepilogo([])], Array(6).fill('—'));
    const mancanti = d.riepilogo([{...google, model:'ignoto', usageKnown:false}]);
    assert.deepEqual([...mancanti], ['1','—','—','—','—','—']);
});

test('Consumi mantiene i colori di modello e categoria quando cambia il progetto', () => {
    const d = cruscotto();
    const registro = [google, infomaniak];
    const html = d.contentHtml([infomaniak], {registro});
    assert.match(html, /fill="#734398"/);
    assert.match(html, /fill="#f59e0b"/);
    assert.match(html, /class="ud-legenda".*#f59e0b/);
    assert.match(html, /class="ud-voci"/);
    assert.match(d.contentHtml(registro, {registro, drillCat:'study'}), /id="ud-drill-back"/);
    assert.doesNotMatch(d.contentHtml(registro, {registro}), /id="ud-drill-back"/);
    assert.match(d.contentHtml([], {registro}), /Nessun consumo registrato/);
});
