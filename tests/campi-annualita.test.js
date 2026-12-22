const {test} = require('node:test');
const assert = require('node:assert/strict');
const files = require('../public/js/mappai-files-core.js');
const fineAnno = require('../public/js/mappai-fine-anno-core.js');
const destinazioni = require('../public/js/mappai-riassegna-copia-core.js');

test('stesso anno in archivio, in importazione e nelle scelte tra sedi omonime', () => {
  for (const anno of ['2025/26', '2025/2026', '2025-2026', ' 2025 / 26 ']) {
    const c = {id:'n', name:'2B', sede:'Nord', year:anno};
    const opzioni = destinazioni.scelteChi([c,{...c,id:'s',sede:'Sud'}],[]);
    assert.equal(opzioni[0].etichetta,'2B · Nord · 2025-2026');
    assert.equal(opzioni[1].etichetta,'2B · Sud · 2025-2026');
    assert.equal(files.annoVisibile(anno),'2025-2026');
    assert.equal(fineAnno.pianoArchivio([c],c.id,anno,[]).year,'2025-2026');
    assert.equal(c.year,anno);
  }
});

test('il cambio di secolo e la mancanza dell’anno non alterano il registro', () => {
  assert.equal(files.annoVisibile('2099/00'),'2099-2100');
  assert.equal(files.annoVisibile(null),'');
  assert.equal(files.annoVisibile('2026/29'),'2026/29');
  assert.throws(()=>fineAnno.annoScolastico('2026/29'),/anno-non-valido/);
});
