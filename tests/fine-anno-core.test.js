'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { annoScolastico, pianoArchivio } = require('../public/js/mappai-fine-anno-core.js');

test('salvataggi, importazione e riassegnazione usano la destinazione della classe selezionata',()=>{
  const fc=require('../public/js/mappai-files-core.js');
  const ri=require('../public/js/mappai-riassegna-copia-core.js');
  const imp=require('../public/js/mappai-import-vault-core.js');
  const classi=[{id:'n',name:'2B',sede:'Nord',classDir:'Nord-2B · 2026-27 · 123'},
    {id:'s',name:'2B',sede:'Sud'}];
  const scelta=ri.scelteChi(classi,[])[0];
  assert.equal(ri.destinazione(scelta,'Scienze').classDir,classi[0].classDir);
  const d=imp.destinazioneScelta({nomeOrigine:'Acqua'},{classe:'2B',classId:'n',materia:'Scienze'},
    {classi,cartelle:[],nomeLibero:nome=>({nome})});
  assert.deepEqual(d.segmenti,[classi[0].classDir,'Scienze','Acqua']);
  assert.equal(fc.mapClassFolder('Sud','2B',classi[1].classDir),'Sud-2B');
  assert.throws(()=>fc.mapClassFolder('Nord','2B','../altro'));
});

const nord = { id: 'n', name: '2B', sede: 'Nord', students: [{ name: 'Fittizio', num: '03' }], notes: 'nota privata' };
const sud = { id: 's', name: '2B', sede: 'Sud' };
const acqua = { classDir: 'Nord-2B', folderName: 'Acqua', projectId: 'proj_1790000000001' };
const altraAcqua = { classDir: 'Sud-2B', folderName: 'Acqua', projectId: 'proj_1790000000002' };

test('anno di lavoro scelto dal docente, in entrambe le notazioni', () => {
  assert.equal(annoScolastico(' 2025/2026 '), '2025-2026');
  assert.equal(annoScolastico('2099/00'), '2099-2100');
  for (const anno of ['', '2025', '2025/27', '2025/1926', '2025/2', '2026/25']) {
    assert.throws(() => annoScolastico(anno), /anno-non-valido/);
  }
});

test('due sedi e titoli omonimi: appartenenza fisica, soli ID, nessun profilo o percorso personale', () => {
  const inventario = [acqua, altraAcqua, { ...acqua, studentDir: 'Allievo', projectId: 'proj_1790000000003' }];
  const registro = [nord, sud];
  const prima = JSON.stringify([registro, inventario]);
  assert.deepEqual(pianoArchivio(registro, 'n', '2025/26', inventario), {
    id: 'n', name: '2B', sede: 'Nord', year: '2025-2026', previousId: null, projectIds: [acqua.projectId]
  });
  assert.equal(JSON.stringify([registro, inventario]), prima);
});

test('la nuova annualità della stessa sede e classe usa la propria destinazione', () => {
  const nuova = { ...nord, id: 'n2', previousId: nord.id, classDir: 'Nord-2B 2026-27' };
  const copia = { ...acqua, classDir: nuova.classDir, projectId: 'proj_1790000000004' };
  const archivio = pianoArchivio([nuova, sud], nuova.id, '2026/27', [acqua, copia]);
  assert.equal(archivio.previousId, nord.id);
  assert.deepEqual(archivio.projectIds, [copia.projectId]);
});

test('una collisione anche fuori dalla classe o un ID mancante blocca il piano', () => {
  assert.throws(() => pianoArchivio([nord], 'n', '2025/26', [acqua, { ...altraAcqua, projectId: acqua.projectId }]), /identita-progetto/);
  assert.throws(() => pianoArchivio([nord], 'n', '2025/26', [{ ...acqua, projectId: '' }]), /identita-progetto/);
  assert.throws(() => pianoArchivio([nord, { ...sud, sede: 'NORD' }], 'n', '2025/26', []), /cartella-classe-ambigua/);
  assert.throws(() => pianoArchivio([nord, nord], 'n', '2025/26', []), /classe-incerta/);
  assert.throws(() => pianoArchivio([nord], 'n', '2025/26', null), /inventario-mancante/);
});
