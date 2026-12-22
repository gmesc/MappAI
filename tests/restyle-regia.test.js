'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const cheerio = require('cheerio');
const leggi = file => fs.readFileSync(require.resolve('../public/' + file), 'utf8');

test('Regia è caricata una volta a schermo e non dipende dal censimento del mockup', () => {
    const $ = cheerio.load(leggi('index.html'));
    const fogli = $('link[rel="stylesheet"]').map((_, link) => $(link).attr('href').split('?')[0]).get();
    const file = 'css/mappai-regia.css';
    assert.equal(fogli.filter(f => f === file).length, 1);
    assert.ok(fogli.indexOf(file) > fogli.indexOf('css/mappai-percorso-lettura.css'));
    assert.equal($('link[href^="' + file + '"]').attr('media'), 'screen');
    assert.doesNotMatch(leggi(file), /rx-[a-f0-9]{16}|data-regia-id|output\/visualizzazioni|@import/);
});

test('Preset di CREA, Applica resta leggibile e le due icone conservano nome e azione', () => {
    const contesto = {
        document: { readyState: 'loading', addEventListener() {} },
        window: { t: (id, testo) => testo + ' "A & B"' }
    };
    // Espone il renderer privato soltanto nel contesto della prova.
    const codice = leggi('js/mappai-costruisci-manifesto.js');
    vm.runInNewContext(codice.replace('function pezzo(v)', 'window.pezzo = pezzo; function pezzo(v)'), contesto);
    const $ = cheerio.load(contesto.window.pezzo({ id: 'mp-preset', et: 'Preset' }));
    assert.equal($('.mn-preset-az button').length, 3);
    assert.equal($('[data-preset="applica"]').text(), 'Applica "A & B"');
    for (const [azione, nome, icona] of [['salva', 'Salva', 'save'], ['elimina', 'Elimina', 'trash-2']]) {
        const b = $('[data-preset="' + azione + '"]');
        assert.equal(b.attr('title'), nome + ' "A & B"');
        assert.equal(b.attr('aria-label'), b.attr('title'));
        assert.equal(b.find('[aria-hidden="true"]').attr('data-lucide'), icona);
    }
});

test('Portale, solo il titolo PDF usa il ruolo azione e il download conserva il proprio comando', async () => {
    const pagina = cheerio.load(leggi('live/materials.html'));
    const programma = pagina('script:not([src])').last().text();
    for (const vault of [false, true]) {
        const $ = cheerio.load('<div id="name"></div><div id="list"></div>');
        const nomi = ['Una scheda.PDF', 'Una scheda.pdf.txt'];
        const collegati = [];
        const list = {
            set innerHTML(html) { $('#list').html(html); },
            querySelectorAll(sel) {
                return $(sel).toArray().map(n => ({ setAttribute: (k, v) => $(n).attr(k, v) }));
            }
        };
        vm.runInNewContext(programma, {
            location: { search: '?s=prova' + (vault ? '&vault=1' : '') }, URLSearchParams,
            document: {
                getElementById: id => id === 'list' ? list : {},
                createElement: () => ({ get innerHTML() { return this.textContent; } })
            },
            window: { MappAILivePdf: { collega(link, nome) { collegati.push(nome); return link; } } },
            fetch: async () => ({ ok: true, json: () => ({
                files: nomi.map(nome => ({ [vault ? 'rel' : 'file']: nome, size: 3 }))
            }) })
        });
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(collegati, [nomi[0]]);
        assert.equal($('.fn[data-pdf]').text(), nomi[0]);
        assert.equal($('.fn:not([data-pdf])').text(), nomi[1]);
        assert.equal($('a.fn[href^="file.html?"]').length, 2);
        assert.equal($('.dl[download]').length, 2);
    }
});
