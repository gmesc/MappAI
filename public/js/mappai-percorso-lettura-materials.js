/* 0070: catalogo derivato dal canonico e metadati dei documenti su disco. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mappai-percorso-lettura-core'));
  else root.MappAIPercorsoLetturaMaterials = factory(root.MappAIPercorsoLetturaCore);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (C) {
  'use strict';
  const copy = x => JSON.parse(JSON.stringify(x));
  function fileName(title) {
    const value = String(title || '').normalize('NFC').replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '');
    const points = Array.from(value).slice(0, 90);
    // Lascia spazio ai suffissi e all'estensione anche con nomi Unicode.
    while (new TextEncoder().encode(points.join('')).length > 160) points.pop();
    return points.join('').trim() || 'Lettura';
  }
  function list(draft, reading, t = (_, fallback) => fallback) {
    C.validateDraft(draft);
    const records = reading.documents || {}, present = new Set(draft.activities.map(a => a.id));
    const title = draft.title.replace(/\.(pdf|docx|txt)$/i, '').trim();
    const groups = { source: t('pl_documents_source', 'Testo originale'), open: t('pl_documents_open', 'Domande aperte'), mc: t('pl_documents_mc', 'Scelta multipla') };
    const rows = [{ key: 'source', audience: 'source', format: 'source', group: groups.source, title: title + ' — ' + groups.source, activityIds: [] }];
    const claimed = new Set();
    Object.values(records).filter(r => r?.copy === true).forEach(r => (r.activityIds || []).forEach(id => claimed.add(id)));
    const batches = [], seen = new Set();
    for (let g = reading.generation; g && !seen.has(g); g = g.previous) { seen.add(g); batches.unshift(g.selection?.items || []); }
    Object.values(records).filter(r => !r.copy && Array.isArray(r.activityIds)).forEach(r => batches.push(r.activityIds.map(id => ({ id, format: r.format }))));
    batches.push(draft.activities);
    const counts = { open: 0, mc: 0 };
    for (const batch of batches) {
      const ids = new Set(batch.map(item => item.id).filter(id => present.has(id) && !claimed.has(id)));
      for (const format of C.FORMATS) {
        const activityIds = draft.activities.filter(a => ids.has(a.id) && a.format === format).map(a => a.id);
        if (!activityIds.length) continue;
        activityIds.forEach(id => claimed.add(id)); counts[format]++;
        const base = title + ' — ' + groups[format] + (counts[format] > 1 ? ' ' + counts[format] : '');
        const originalIds = batch.filter(item => item.format === format || activityIds.includes(item.id)).map(item => item.id);
        for (const audience of ['student', 'teacher']) {
          const anchor = originalIds.find(id => records[audience + '-' + id]) || originalIds[0] || activityIds[0];
          rows.push({ key: audience + '-' + anchor, audience, format,
            group: groups[format], activityIds, title: base + (audience === 'teacher' ? ' — ' + t('pl_documents_guide', 'Guida docente') : '') });
        }
      }
    }
    Object.entries(records).filter(([, r]) => r?.copy === true).forEach(([key, r]) => {
      if (!/^[A-Za-z0-9_-]+$/.test(key) || !C.FORMATS.includes(r.format) || !['student', 'teacher'].includes(r.audience) ||
        !Array.isArray(r.activityIds)) return;
      const activityIds = r.activityIds.filter(id => present.has(id));
      if (!activityIds.length) return;
      rows.push({ key, audience: r.audience, format: r.format, group: groups[r.format], activityIds, title: r.title, copy: true });
    });
    const names = new Set();
    return rows.map(row => {
      const saved = records[row.key] || {};
      if (typeof saved.title === 'string' && saved.title.trim()) row.title = saved.title.trim();
      const stem = fileName(row.title); let unique = stem, count = 1;
      while (names.has(unique.toLocaleLowerCase())) unique = stem + ' — ' + (++count);
      names.add(unique.toLocaleLowerCase());
      return { ...row, id: 'lettura:' + row.key, hidden: saved.hidden === true,
        relPath: saved.preview?.title === row.title && /^Documenti\/[^/\\]+\.html$/.test(saved.preview.path) ? saved.preview.path : 'Documenti/' + unique + '.html', options: copy(saved.options || {}) };
    }).filter(r => !r.hidden);
  }
  function subset(draft, row) {
    const result = copy(draft), ids = new Set(row.activityIds);
    result.activities = result.activities.filter(a => ids.has(a.id));
    result.sequence = result.sequence.filter(b => b.kind === 'paragraph' || ids.has(b.activityId));
    result.title = row.title; C.validateDraft(result); return result;
  }
  function duplicate(draft, row, newId) {
    if (!row.activityIds.length || row.audience === 'source') throw Error('Materiale non copiabile');
    const result = copy(draft), activityIds = [];
    for (const id of row.activityIds) {
      const item = copy(draft.activities.find(a => a.id === id));
      item.id = newId(); item.revision = 1; activityIds.push(item.id);
      result.activities.push(item); result.sequence.push({ kind: 'activity', activityId: item.id });
    }
    C.validateDraft(result); return { draft: result, activityIds };
  }
  function move(draft, index, direction, ids) {
    if (!ids) return C.moveBlock(draft, index, direction);
    const allowed = new Set(ids), positions = draft.sequence.flatMap((b, i) => b.kind === 'activity' && allowed.has(b.activityId) ? [i] : []);
    const next = positions[positions.indexOf(index) + direction];
    const result = copy(draft);
    if (next !== undefined && positions.includes(index)) [result.sequence[index], result.sequence[next]] = [result.sequence[next], result.sequence[index]];
    C.validateDraft(result); return result;
  }
  // 0137 (A1): il nome che ELABORA mostra. `title` resta com'è: decide anche il file su disco.
  function nomeBreve(title, prefissi) {
    const s = String(title || '').trim(), basso = s.toLocaleLowerCase();
    for (const p of prefissi || []) {
      const q = String(p || '').trim() + ' — ';
      if (q.length > 3 && basso.startsWith(q.toLocaleLowerCase()) && s.length > q.length) return s.slice(q.length).trim();
    }
    return s;
  }
  // La guida del docente di una scheda: stessa formula, stesse attività; le copie hanno vita propria.
  function guidaGemella(rows, row) {
    if (!row || row.audience !== 'student' || row.copy) return null;
    const firma = r => r.format + '|' + [...r.activityIds].sort().join('|');
    return (rows || []).find(r => r.audience === 'teacher' && !r.copy && firma(r) === firma(row)) || null;
  }
  function dataBreve(iso) {
    const d = new Date(iso || ''), due = n => String(n).padStart(2, '0');
    return isNaN(d) ? '' : due(d.getDate()) + '/' + due(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  // Le verifiche consegnate, dalla più recente. `info` viene dal disco: data, attività, PDF presente.
  function consegnate(exports, info, prefissi, t = (_, fallback) => fallback) {
    const conta = new Map(), prefissiPuliti = (prefissi || []).map(p => String(p || '').trim().toLocaleLowerCase());
    const righe = (exports || []).map((r, ordine) => {
      const n = (conta.get(r.verificaId) || 0) + 1, x = info?.[r.versioneId] || {}, titolo = String(r.title || '').trim();
      conta.set(r.verificaId, n);
      const base = !titolo || prefissiPuliti.includes(titolo.toLocaleLowerCase()) ? t('pl_delivered_test', 'Verifica') : nomeBreve(titolo, prefissi);
      return { versioneId: r.versioneId, ordine, nome: base + ' — ' + t('pl_delivered_version', 'versione') + ' ' + n,
        data: dataBreve(x.createdAt), quando: Date.parse(x.createdAt || '') || 0, attivita: Number.isInteger(x.attivita) ? x.attivita : null,
        stato: r.status !== 'done' ? 'da-completare' : x.pdf === false ? 'manca-pdf' : 'ok', guida: !!r.paths?.guidePdf };
    });
    return righe.sort((a, b) => (b.quando - a.quando) || (b.ordine - a.ordine)).map(({ quando, ordine, ...r }) => r);
  }
  // 0137 (A2): i conti del pannello «Crea e apri PDF» e il motivo per cui il bottone è spento.
  // `ordine` = le attività della scheda nell'ordine della sequenza; i numeri sono quelli che il docente vede.
  function pannelloPdf(ordine, scelte, stati, gate, t = (_, fallback) => fallback) {
    const ids = ordine || [], dentro = new Set(scelte || []), riletta = id => stati?.[id]?.current === true;
    const scelti = ids.filter(id => dentro.has(id)), mancano = scelti.filter(id => !riletta(id)).map(id => ids.indexOf(id) + 1);
    let motivo = '';
    if (!gate) motivo = t('pl_material_review_first', 'Completa il controllo G2 prima di confermare la rilettura e comporre la verifica.');
    else if (!scelti.length) motivo = t('pl_pdf_none', 'Scegli almeno una domanda.');
    else if (mancano.length === 1) motivo = t('pl_pdf_unread_one', 'La n. {n} è da rileggere.').replace('{n}', mancano[0]);
    else if (mancano.length && mancano.length <= 3) motivo = t('pl_pdf_unread_many', 'Le n. {n} sono da rileggere.').replace('{n}', mancano.join(', '));
    else if (mancano.length) motivo = t('pl_pdf_unread_count', '{k} domande da rileggere.').replace('{k}', mancano.length);
    return { scelte: scelti.length, rilette: scelti.length - mancano.length, totale: ids.length, scelti, motivo, pronto: !motivo, gate: !!gate };
  }
  // 0137 (A2, decisione 7): i − e + del riquadro delle regolazioni. Limiti = quelli di `typography` della vista; il passo parte
  // dal gradino più vicino (dallo spazio di serie 15/26 em si va a 0,6 o a 0,55, non a 0,6269). `dir` 0 = il valore di serie.
  const PASSI_STAMPA = { size: [12, 40, 1], line: [1.2, 2.5, 0.05], gap: [0.3, 2.5, 0.05], spacing: [0, 0.2, 0.01] };
  function passoStampa(values, campo, dir, serie) {
    const r = PASSI_STAMPA[campo]; if (!r) throw new Error('campo di stampa sconosciuto: ' + campo);
    const out = { ...values }, [min, max, passo] = r, v = Number(values?.[campo]);
    if (!dir) { out[campo] = serie?.[campo]; return out; }
    const gradino = dir > 0 ? Math.floor(v / passo + 1e-6) + 1 : Math.ceil(v / passo - 1e-6) - 1;
    out[campo] = Math.min(max, Math.max(min, Math.round(gradino * passo * 1000) / 1000));
    return out;
  }
  return Object.freeze({ list, subset, duplicate, fileName, move, nomeBreve, guidaGemella, consegnate, pannelloPdf, passoStampa });
}));
