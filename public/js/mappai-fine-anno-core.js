/* Piano di archiviazione su un inventario completo. I file restano al loro posto.
   Il chiamante deve interrompere il piano se la scansione su disco è fallita. */
(function () {
  'use strict';
  const files = typeof module !== 'undefined' && module.exports
    ? require('./mappai-files-core.js') : window.MappAIFilesCore;

  function annoScolastico(value) {
    return files.annoProgetto(value);
  }

  function chiaveCartella(nome) {
    return nome.normalize('NFC').toLowerCase();
  }

  function cartellaClasse(classe) {
    return chiaveCartella(classe.classDir || files.mapClassFolder(classe.sede, classe.name));
  }

  function pianoArchivio(classi, classId, anno, vault) {
    if (!Array.isArray(classi) || !Array.isArray(vault)) throw new Error('inventario-mancante');
    const year = annoScolastico(anno);
    const selezione = classi.filter(c => c && c.id === classId);
    if (!classId || selezione.length !== 1 || !selezione[0].name) throw new Error('classe-incerta');
    const classe = selezione[0];
    const cartella = cartellaClasse(classe);
    if ((!vault.length || vault.some(v => !v?.progetto)) && classi.some(c => c && c !== classe && cartellaClasse(c) === cartella)) {
      throw new Error('cartella-classe-ambigua');
    }
    const occorrenze = new Map();
    for (const v of vault) {
      if (v && files.idProgettoValido(v.projectId)) {
        occorrenze.set(v.projectId, (occorrenze.get(v.projectId) || 0) + 1);
      }
    }
    const projectIds = [];
    for (const v of vault) {
      if (v?.progetto) {
        const p = files.verificaProgetto(v.progetto, files.annoProgetto(v.progetto.anno));
        if (p.tipo !== 'classe' || p.destinatario !== classId) continue;
        if (p.anno !== files.annoProgetto(year)) throw new Error('anno-classe-incoerente');
      } else if (!v || v.studentDir || !v.classDir || chiaveCartella(v.classDir) !== cartella) continue;
      if (occorrenze.get(v.projectId) !== 1) throw new Error('identita-progetto-incerta');
      projectIds.push(v.projectId);
    }
    return { id: classe.id, name: classe.name, sede: classe.sede || '', year,
      previousId: classe.previousId || null, projectIds: projectIds.sort() };
  }

  function progettiArchiviati(registro) {
    const ids = new Set();
    for (const annualita of registro?.archivedClasses || []) {
      for (const id of annualita.projectIds) ids.add(id);
    }
    return ids;
  }

  // I report storici senza projectId erano collegati per titolo e classe.
  // Conservare quel ripiego solo finché non si confondono classi o annualità.
  function ammetteReportSenzaId(registro, id, nomeClasse) {
    const nome = chiaveCartella(String(nomeClasse || '').trim());
    const classi = registro?.classes || [];
    if (classi.some(c => c.reusedProjectIds?.includes(id))) return false;
    if ((registro?.archivedClasses || []).some(c =>
      c.projectIds.includes(id) || chiaveCartella(c.name.trim()) === nome)) return false;
    return classi.filter(c => chiaveCartella(c.name.trim()) === nome).length <= 1;
  }

  const core = { annoScolastico, pianoArchivio, progettiArchiviati, ammetteReportSenzaId };
  if (typeof module !== 'undefined' && module.exports) module.exports = core;
  if (typeof window !== 'undefined') window.MappAIFineAnnoCore = core;
})();
