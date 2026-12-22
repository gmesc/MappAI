/* ═══════════════════════════════════════════════════════════════════════════
   La proposta di un modello per l'analisi di una frase (packet 0151, ADR 0033).
   Core puro, senza rete, disco né DOM (GUIDA, invariante 4). Non è caricato
   dall'app: è spento perché nessuno lo monta (invarianti 1 e 5).

   Fa cinque cose, e solo queste:
   - divide la frase in parole numerate, come il dossier del lotto 1;
   - legge la risposta del modello con MappAIJsonSalvage (invariante 8) e le dà
     una classe: letta, non leggibile, tagliata, fuori forma, assente. Una
     lettura stretta fa solo da controllo (Giacomo, 15/11: «Sì, solo come
     controllo»): se il lettore ha dovuto aggiustare o ha cambiato la risposta,
     è «non leggibile»; il valore non lo dà mai;
   - monta il dossier `mappai-grammatica@1` SENZA riscrivere: aggiunge solo ID,
     revisione, titolo, testo, contesto vuoto, origine, segmenti, liste vuote e
     l'ID della costruzione con il suo rinvio. Non corregge, non riordina, non
     completa: se un pezzo è sbagliato lo dice il validatore del lotto 1;
   - compone la busta `mappai-grammatica-busta@1`, con le decisioni sempre vuote;
   - ricava lo stato rivalidando il dossier, senza fidarsi della ricevuta.
   ═══════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mappai-json-salvage.js'), require('./mappai-grammatica-core.js'));
  else root.MappAIGrammaticaPropostaCore = factory(root.MappAIJsonSalvage, root.MappAIGrammaticaCore);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (Salvage, Grammatica) {
  'use strict';
  const SCHEMA_BUSTA = 'mappai-grammatica-busta@1';
  const CAMPI = ['perimetro', 'grammaticale', 'logica', 'costruzione', 'valenziale', 'dubbi'];
  const PEZZI = ['grammaticale', 'logica', 'costruzione', 'valenziale'];
  const CLASSI = ['letta', 'non_leggibile', 'tagliata', 'fuori_forma', 'assente'];
  const MOTIVI_PERIMETRO = ['passiva', 'piu_predicati', 'tempo_modo_non_previsti', 'ruolo_non_previsto', 'altro'];
  const LIVELLI_DUBBIO = ['perimetro', 'grammaticale', 'logica', 'valenziale'];
  const copia = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const ha = (x, k) => Object.prototype.hasOwnProperty.call(x, k);
  const semplice = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const esatte = (x, campi) => Object.keys(x).length === campi.length && campi.every(k => ha(x, k));
  const testoPieno = x => typeof x === 'string' && x.trim() !== '';

  /* Le parole: lettere e cifre; ogni altro segno è punteggiatura di un carattere (core del lotto 1, :206–208). */
  function segmenta(id, testo) {
    const out = [], re = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*|[^\p{L}\p{M}\p{N}\s]/gu;
    let m, n = 0;
    while ((m = re.exec(testo))) {
      n++;
      out.push({ id: id + '-p' + String(n).padStart(2, '0'), tipo: /^[\p{L}\p{N}]/u.test(m[0]) ? 'parola' : 'punteggiatura',
        inizio: m.index, fine: m.index + m[0].length, testo: m[0] });
    }
    return out;
  }

  /* MappAIJsonSalvage, e se ha dovuto CHIUDERE il JSON (il ramo «salvataggio da troncamento», che annuncia
     «Parse fallito» con console.warn) la risposta non si legge: completarla sarebbe una riparazione (ADR 0033, B4). */
  function leggiJson(testo) {
    const c = typeof console !== 'undefined' ? console : null, warn = c && c.warn, error = c && c.error;
    let completata = false;
    if (c) { c.warn = (...a) => { if (/Parse fallito/.test(String(a[0]))) completata = true; }; c.error = () => {}; }
    try { return { valore: Salvage.salvage(testo), completata, errore: false }; }
    catch (_) { return { valore: undefined, completata, errore: true }; }
    finally { if (c) { c.warn = warn; c.error = error; } }
  }

  /* Il controllo stretto (rilievo M3, consegna 3). Giacomo, chat «ADMIN fable», 15/11/2026 alle 22:32, alla domanda
     «Permetti la lettura rigida come solo controllo, che può rifiutare ma mai dare il valore?»: «Sì, solo come
     controllo». Il valore viene sempre e solo da MappAIJsonSalvage (invariante 8): questa lettura stretta dello stesso
     testo dice soltanto se il lettore ha dovuto aggiustare la risposta («aggiustata») o se, leggendola, l'ha cambiata
     («cambiata»). Non restituisce mai quello che ha letto. */
  function controlloStretto(testo, valore) {
    let stretto;
    try { stretto = JSON.parse(testo); } catch (_) { return 'aggiustata'; }
    return JSON.stringify(stretto) === JSON.stringify(valore) ? 'regge' : 'cambiata';
  }

  /* La forma della risposta (ADR 0033, §3): sei campi, niente di più, niente di meno. Dentro i quattro pezzi
     guarda solo che siano dati della forma giusta e che non portino i campi che aggiunge il banco: il resto
     lo giudica il validatore del lotto 1 sul dossier montato. */
  function forma(v) {
    const motivi = [];
    Object.keys(v).filter(k => !CAMPI.includes(k)).forEach(k => motivi.push('Campo in più: ' + k + '.'));
    CAMPI.filter(k => !ha(v, k)).forEach(k => motivi.push('Campo mancante: ' + k + '.'));
    const p = v.perimetro;
    let esito = null;
    if (ha(v, 'perimetro')) {
      if (!semplice(p) || !esatte(p, ['esito', 'motivo', 'nota'])) motivi.push('perimetro: servono esattamente esito, motivo e nota.');
      else {
        if (!['dentro', 'fuori'].includes(p.esito)) motivi.push('perimetro.esito: «dentro» o «fuori».');
        else esito = p.esito;
        if (p.esito === 'fuori' && !MOTIVI_PERIMETRO.includes(p.motivo)) motivi.push('perimetro.motivo: uno di ' + MOTIVI_PERIMETRO.join(', ') + '.');
        if (p.esito === 'dentro' && p.motivo !== null) motivi.push('perimetro.motivo: null quando la frase è dentro.');
        if (typeof p.nota !== 'string') motivi.push('perimetro.nota: un testo.');
      }
    }
    if (ha(v, 'dubbi')) {
      if (!Array.isArray(v.dubbi)) motivi.push('dubbi: una lista.');
      else v.dubbi.forEach((d, i) => {
        const q = 'dubbi[' + i + ']';
        if (!semplice(d) || !esatte(d, ['livello', 'parole', 'motivo', 'alternative'])) { motivi.push(q + ': servono esattamente livello, parole, motivo e alternative.'); return; }
        if (!LIVELLI_DUBBIO.includes(d.livello)) motivi.push(q + '.livello: uno di ' + LIVELLI_DUBBIO.join(', ') + '.');
        if (!Array.isArray(d.parole) || !d.parole.length || !d.parole.every(testoPieno)) motivi.push(q + '.parole: almeno un ID di parola.');
        if (!testoPieno(d.motivo)) motivi.push(q + '.motivo: un testo non vuoto.');
        if (!Array.isArray(d.alternative) || d.alternative.length < 2 || !d.alternative.every(testoPieno)) motivi.push(q + '.alternative: almeno due, non vuote.');
      });
    }
    if (esito === 'dentro') {
      if (ha(v, 'grammaticale') && !Array.isArray(v.grammaticale)) motivi.push('grammaticale: una lista.');
      ['logica', 'costruzione', 'valenziale'].forEach(k => { if (ha(v, k) && !semplice(v[k])) motivi.push(k + ': un oggetto.'); });
      if (semplice(v.costruzione)) ['id', 'riferimentiRegola'].forEach(k => { if (ha(v.costruzione, k)) motivi.push('costruzione.' + k + ': lo aggiunge il banco, non il modello.'); });
      if (semplice(v.valenziale) && ha(v.valenziale, 'costruzioneId')) motivi.push('valenziale.costruzioneId: lo aggiunge il banco, non il modello.');
    }
    if (esito === 'fuori') PEZZI.forEach(k => { if (ha(v, k) && v[k] !== null) motivi.push('Fuori perimetro ma con un\'analisi: ' + k + ' deve essere null.'); });
    return motivi;
  }

  const lettura = (classe, valore, motivi) => ({ classe, valore, motivi });
  /* r = { presente, testo, fineRegolare, motivoFine, errore }: il banco dice se la risposta c'è e se il fornitore
     l'ha chiusa in modo regolare; il core non sa da quale fornitore viene. */
  function leggi(r) {
    if (!r || !r.presente) return lettura('assente', null, ['Nessuna risposta dal fornitore' + (r && r.errore ? ': ' + r.errore : '.')]);
    if (!r.fineRegolare) return lettura('tagliata', null, ['Il fornitore non dichiara una fine regolare (' + (r.motivoFine || 'nessun motivo') + ')' +
      (typeof r.testo === 'string' && r.testo.trim() ? '.' : ', e la risposta è vuota.')]);
    const testo = typeof r.testo === 'string' ? r.testo : '';
    if (!testo.trim()) return lettura('non_leggibile', null, ['Risposta vuota, con una fine regolare.']);
    const j = leggiJson(testo);
    if (j.errore || !semplice(j.valore)) return lettura('non_leggibile', null, ['Non è un oggetto JSON leggibile con MappAIJsonSalvage.']);
    if (j.completata) return lettura('non_leggibile', null, ['Si legge solo completandola: MappAIJsonSalvage ha dovuto chiudere il JSON.']);
    const controllo = controlloStretto(testo, j.valore);
    if (controllo === 'aggiustata') return lettura('non_leggibile', null, ['Si legge solo aggiustandola: MappAIJsonSalvage ha dovuto ' +
      'sistemarla (recinto, testo attorno, virgole o chiavi), e la lettura stretta di controllo non riesce.']);
    if (controllo === 'cambiata') return lettura('non_leggibile', null, ['Il lettore la cambia leggendola: il valore di ' +
      'MappAIJsonSalvage non è quello del testo arrivato (lettura stretta di controllo).']);
    const motivi = forma(j.valore);
    return motivi.length ? lettura('fuori_forma', null, motivi) : lettura('letta', j.valore, []);
  }

  /* frase = { id, testo }. La risposta deve essere già letta, dentro il perimetro. */
  function monta(frase, v) {
    const id = frase.id, cid = id + '-costruzione';
    return {
      schema: 'mappai-grammatica@1', id: 'proposta-' + id, revisione: 1, lingua: 'it', profilo: 'campione-otto-frasi@1', riferimenti: [],
      costruzioni: [{ id: cid, ...copia(v.costruzione), riferimentiRegola: [] }],
      frasi: [{
        id, revisione: 1, titolo: 'Proposta per ' + id, testo: frase.testo, contesto: '',
        origine: { tipo: 'esempio_costruito', riferimentoCampione: id }, riferimentiRegola: [], segmenti: segmenta(id, frase.testo),
        grammaticale: copia(v.grammaticale), logica: copia(v.logica), valenziale: { costruzioneId: cid, ...copia(v.valenziale) }, note: []
      }],
      confronti: []
    };
  }

  /* I quattro pezzi del modello, tolte le sole aggiunte del montaggio: per vedere che non è stato riscritto niente. */
  function pezzi(d) {
    const f = d.frasi[0], { id, riferimentiRegola, ...costruzione } = d.costruzioni[0], { costruzioneId, ...valenziale } = f.valenziale;
    return copia({ grammaticale: f.grammaticale, logica: f.logica, costruzione, valenziale });
  }

  function componi({ frase, generazione, risposta, improntaCore }) {
    const l = leggi(risposta), letta = l.classe === 'letta';
    const dossier = letta && l.valore.perimetro.esito === 'dentro' ? monta(frase, l.valore) : null;
    const v = dossier ? Grammatica.valida(dossier) : null;
    return {
      schema: SCHEMA_BUSTA, frase: { id: frase.id, testo: frase.testo }, generazione: copia(generazione) || null,
      lettura: { classe: l.classe, motivi: l.motivi }, perimetro: letta ? copia(l.valore.perimetro) : null, dossier,
      struttura: v ? { ok: v.ok, errori: v.errori, improntaCore: improntaCore || null } : null,
      dubbi: letta ? copia(l.valore.dubbi) : [], decisioni: []
    };
  }

  /* Lo stato non si salva come verità: si ricava (ADR 0033, §1). Nel 2A nessun dubbio ha una decisione. */
  function stato(b) {
    const struttura = b.dossier ? (Grammatica.valida(b.dossier).ok ? 'valida' : 'non_valida') : 'nessun_dossier';
    const decisi = new Set((Array.isArray(b.decisioni) ? b.decisioni : []).map(d => d && d.dubbio).filter(Number.isInteger));
    const dubbiAperti = (Array.isArray(b.dubbi) ? b.dubbi : []).filter((_, i) => !decisi.has(i)).length;
    const classe = b.lettura && b.lettura.classe;
    const nome = classe !== 'letta' || struttura === 'non_valida' ? 'tentativo_fallito'
      : b.perimetro && b.perimetro.esito === 'fuori' ? 'fuori_perimetro' : dubbiAperti ? 'con_dubbi' : 'da_rivedere';
    return { lettura: classe, struttura, dubbiAperti, nome };
  }

  return Object.freeze({ SCHEMA_BUSTA, CAMPI, PEZZI, CLASSI, MOTIVI_PERIMETRO, LIVELLI_DUBBIO, segmenta, leggi, forma, monta, pezzi, componi, stato });
}));
