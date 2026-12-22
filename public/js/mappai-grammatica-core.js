/* ADR 0032 · contratto chiuso e proiezioni, senza DOM né stato del progetto. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MappAIGrammaticaCore = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const categorie = {
    nome: ['tipoNome', 'numero', 'genere', 'referente', 'astratto'],
    verbo: ['coniugazione', 'modo', 'tempo', 'persona', 'numero', 'forma', 'transitivita'],
    articolo: ['tipoArticolo', 'genere', 'numero'],
    aggettivo: ['tipoAggettivo', 'grado', 'genere', 'numero'],
    preposizione: ['tipoPreposizione', 'invariabile'],
    avverbio: ['tipoAvverbio', 'invariabile'],
    pronome: ['tipoPronome', 'persona', 'genere', 'numero', 'atono']
  };
  const valori = {
    genere: ['maschile', 'femminile'], numero: ['singolare', 'plurale'], persona: [1, 2, 3],
    modo: ['indicativo'], tempo: ['presente'], forma: ['attiva'], coniugazione: [1, 2, 3],
    transitivita: ['transitivo', 'intransitivo'], tipoNome: ['comune', 'proprio'],
    referente: ['persona', 'cosa', 'luogo'], astratto: [true, false],
    tipoArticolo: ['determinativo', 'indeterminativo'], tipoAggettivo: ['qualificativo'],
    grado: ['positivo'], tipoPreposizione: ['semplice'], tipoAvverbio: ['tempo'],
    tipoPronome: ['personale'], atono: [true], invariabile: [true]
  };
  const ruoliLogici = ['soggetto', 'predicato_verbale', 'complemento_oggetto',
    'complemento_termine', 'complemento_stato_in_luogo', 'complemento_tempo_determinato'];
  const ruoliPosti = ['soggetto', 'oggetto_diretto', 'oggetto_indiretto', 'argomento_locativo'];
  const copia = x => JSON.parse(JSON.stringify(x));
  const uguali = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const chiavi = Object.keys(a);
    return chiavi.length === Object.keys(b).length && chiavi.every(k => Object.prototype.hasOwnProperty.call(b, k) && uguali(a[k], b[k]));
  };

  function valida(dossier) {
    const errori = [], ids = new Set();
    let fraseId = null;
    const errore = (codice, percorso, messaggio) => errori.push({ codice, percorso, fraseId, messaggio });
    const oggetto = (x, campi, p) => {
      if (!x || typeof x !== 'object' || Array.isArray(x)) {
        errore('tipo_non_valido', p, 'È richiesto un oggetto.'); return false;
      }
      Object.keys(x).forEach(k => { if (!campi.includes(k)) errore('campo_non_ammesso', p + '.' + k, 'Campo non ammesso.'); });
      campi.forEach(k => { if (!Object.prototype.hasOwnProperty.call(x, k)) errore('tipo_non_valido', p + '.' + k, 'Campo obbligatorio assente.'); });
      return true;
    };
    const lista = (x, p, minimo = 0) => {
      if (!Array.isArray(x)) { errore('tipo_non_valido', p, 'È richiesta una lista.'); return []; }
      if (x.length < minimo) errore('tipo_non_valido', p, 'Lista troppo corta.');
      return x;
    };
    const testo = (x, p, vuoto = false) => {
      if (typeof x !== 'string' || (!vuoto && !x.trim())) errore('tipo_non_valido', p, 'È richiesto un testo' + (vuoto ? '.' : ' non vuoto.'));
    };
    const intero = (x, p, minimo = 1) => {
      if (!Number.isInteger(x) || x < minimo) errore('tipo_non_valido', p, 'Intero fuori intervallo.');
    };
    const enumera = (x, valoriAmmessi, p, codice = 'tipo_non_valido') => {
      if (!valoriAmmessi.includes(x)) errore(codice, p, 'Valore non ammesso.');
    };
    const id = (x, p) => {
      testo(x, p);
      if (typeof x !== 'string') return;
      if (ids.has(x)) errore('id_duplicato', p, 'ID già presente nel dossier.');
      ids.add(x);
    };
    const idLista = (x, p, minimo = 0) => {
      const a = lista(x, p, minimo);
      a.forEach((v, i) => testo(v, p + '[' + i + ']'));
      if (new Set(a).size !== a.length) errore('id_duplicato', p, 'La lista ripete un riferimento.');
      return a;
    };
    const realizzazione = (r, p, ruolo) => {
      if (!r || typeof r !== 'object') { oggetto(r, [], p); return; }
      if (r.tipo === 'espressa') {
        if (oggetto(r, ['tipo', 'segmenti'], p)) idLista(r.segmenti, p + '.segmenti', 1);
      } else if (r.tipo === 'sottintesa') {
        if (!oggetto(r, ['tipo', 'testoRicostruito', 'indizi'], p)) return;
        testo(r.testoRicostruito, p + '.testoRicostruito'); idLista(r.indizi, p + '.indizi', 1);
        if (ruolo !== 'soggetto') errore('coerenza_analisi_non_valida', p, 'Solo il soggetto può essere sottinteso.');
      } else errore('tipo_non_valido', p + '.tipo', 'Realizzazione non supportata.');
    };
    try {
      if (!oggetto(dossier, ['schema', 'id', 'revisione', 'lingua', 'profilo', 'riferimenti', 'costruzioni', 'frasi', 'confronti'], '$')) return { ok: false, errori };
      enumera(dossier.schema, ['mappai-grammatica@1'], '$.schema', 'schema_non_supportato');
      enumera(dossier.profilo, ['campione-otto-frasi@1'], '$.profilo', 'profilo_non_supportato');
      enumera(dossier.lingua, ['it'], '$.lingua'); id(dossier.id, '$.id'); intero(dossier.revisione, '$.revisione');
      const riferimenti = lista(dossier.riferimenti, '$.riferimenti');
      riferimenti.forEach((r, i) => {
        const p = '$.riferimenti[' + i + ']';
        if (!oggetto(r, ['id', 'titolo', 'url', 'localizzatore'], p)) return;
        id(r.id, p + '.id'); ['titolo', 'url', 'localizzatore'].forEach(k => testo(r[k], p + '.' + k));
        if (typeof r.url === 'string' && !/^https:\/\/[^\s/]+(?:\/[^\s]*)?$/.test(r.url)) errore('tipo_non_valido', p + '.url', 'URL HTTPS richiesto.');
      });
      const costruzioni = lista(dossier.costruzioni, '$.costruzioni', 1);
      costruzioni.forEach((c, i) => {
        const p = '$.costruzioni[' + i + ']';
        if (!oggetto(c, ['id', 'lemma', 'significato', 'posti', 'riferimentiRegola'], p)) return;
        id(c.id, p + '.id'); testo(c.lemma, p + '.lemma'); testo(c.significato, p + '.significato');
        idLista(c.riferimentiRegola, p + '.riferimentiRegola');
        const posti = lista(c.posti, p + '.posti');
        if (![2, 3].includes(posti.length)) errore('costruzione_non_coerente', p + '.posti', 'La costruzione richiede due o tre posti.');
        posti.forEach((q, j) => {
          if (!oggetto(q, ['numero', 'ruolo'], p + '.posti[' + j + ']')) return;
          enumera(q.ruolo, ruoliPosti, p + '.posti[' + j + '].ruolo');
          if (q.numero !== j + 1 || ((j === 0) !== (q.ruolo === 'soggetto'))) errore('costruzione_non_coerente', p + '.posti', 'Posti consecutivi, soggetto solo al posto 1.');
        });
        if (new Set(posti.map(q => q && q.ruolo)).size !== posti.length) errore('costruzione_non_coerente', p + '.posti', 'Ruoli dei posti ripetuti.');
      });
      const frasi = lista(dossier.frasi, '$.frasi', 1);
      frasi.forEach((f, i) => {
        fraseId = f && typeof f.id === 'string' ? f.id : null;
        const p = '$.frasi[' + i + ']';
        if (!oggetto(f, ['id', 'revisione', 'titolo', 'testo', 'contesto', 'origine', 'riferimentiRegola', 'segmenti', 'grammaticale', 'logica', 'valenziale', 'note'], p)) return;
        id(f.id, p + '.id'); intero(f.revisione, p + '.revisione');
        ['titolo', 'testo'].forEach(k => testo(f[k], p + '.' + k)); testo(f.contesto, p + '.contesto', true);
        if (oggetto(f.origine, ['tipo', 'riferimentoCampione'], p + '.origine')) {
          enumera(f.origine.tipo, ['esempio_costruito'], p + '.origine.tipo');
          enumera(f.origine.riferimentoCampione, ['F01','F02','F03','F04','F05','F06','F07','F08'], p + '.origine.riferimentoCampione');
        }
        idLista(f.riferimentiRegola, p + '.riferimentiRegola');
        lista(f.note, p + '.note').forEach((n, j) => testo(n, p + '.note[' + j + ']', true));
        lista(f.segmenti, p + '.segmenti', 1).forEach((s, j) => {
          const q = p + '.segmenti[' + j + ']';
          if (!oggetto(s, ['id', 'tipo', 'inizio', 'fine', 'testo'], q)) return;
          id(s.id, q + '.id'); enumera(s.tipo, ['parola', 'punteggiatura'], q + '.tipo');
          intero(s.inizio, q + '.inizio', 0); intero(s.fine, q + '.fine', 0); testo(s.testo, q + '.testo');
        });
        lista(f.grammaticale, p + '.grammaticale', 1).forEach((g, j) => {
          const q = p + '.grammaticale[' + j + ']';
          if (!oggetto(g, ['segmentoId', 'lemma', 'categoria', 'tratti', 'nonValutati'], q)) return;
          testo(g.segmentoId, q + '.segmentoId'); testo(g.lemma, q + '.lemma'); enumera(g.categoria, Object.keys(categorie), q + '.categoria');
          const nv = idLista(g.nonValutati, q + '.nonValutati');
          if (nv.some(k => g.categoria !== 'nome' || k !== 'genere')) errore('tratto_non_ammesso', q + '.nonValutati', 'Solo il genere del nome può non essere valutato.');
          if (!g.tratti || typeof g.tratti !== 'object' || Array.isArray(g.tratti)) { errore('tipo_non_valido', q + '.tratti', 'Tratti non validi.'); return; }
          const ammessi = categorie[g.categoria] || [];
          Object.entries(g.tratti).forEach(([k, v]) => {
            if (!ammessi.includes(k) || !(valori[k] || []).includes(v) || nv.includes(k)) errore('tratto_non_ammesso', q + '.tratti.' + k, 'Tratto non pertinente, valore non ammesso o dichiarato non valutato.');
          });
          ammessi.filter(k => !['referente', 'astratto'].includes(k)).forEach(k => {
            if (!(k in g.tratti) && !(k === 'genere' && g.categoria === 'nome' && nv.includes(k))) errore('tratto_mancante', q + '.tratti.' + k, 'Tratto obbligatorio assente.');
          });
        });
        if (oggetto(f.logica, ['unita', 'attributi'], p + '.logica')) {
          lista(f.logica.unita, p + '.logica.unita', 1).forEach((u, j) => {
            const q = p + '.logica.unita[' + j + ']';
            if (!oggetto(u, ['id', 'ruolo', 'realizzazione'], q)) return;
            id(u.id, q + '.id'); enumera(u.ruolo, ruoliLogici, q + '.ruolo'); realizzazione(u.realizzazione, q + '.realizzazione', u.ruolo);
          });
          lista(f.logica.attributi, p + '.logica.attributi').forEach((a, j) => {
            const q = p + '.logica.attributi[' + j + ']';
            if (!oggetto(a, ['id', 'segmenti', 'unitaId', 'testaId'], q)) return;
            id(a.id, q + '.id'); idLista(a.segmenti, q + '.segmenti', 1); testo(a.unitaId, q + '.unitaId'); testo(a.testaId, q + '.testaId');
          });
        }
        if (oggetto(f.valenziale, ['costruzioneId', 'verbo', 'argomenti', 'circostanti', 'espansioni'], p + '.valenziale')) {
          const v = f.valenziale; testo(v.costruzioneId, p + '.valenziale.costruzioneId');
          if (oggetto(v.verbo, ['id', 'segmenti'], p + '.valenziale.verbo')) {
            id(v.verbo.id, p + '.valenziale.verbo.id'); idLista(v.verbo.segmenti, p + '.valenziale.verbo.segmenti', 1);
          }
          lista(v.argomenti, p + '.valenziale.argomenti', 1).forEach((a, j) => {
            const q = p + '.valenziale.argomenti[' + j + ']';
            if (!oggetto(a, ['id', 'posto', 'realizzazione'], q)) return;
            id(a.id, q + '.id'); intero(a.posto, q + '.posto'); realizzazione(a.realizzazione, q + '.realizzazione', a.posto === 1 ? 'soggetto' : 'altro');
          });
          ['circostanti', 'espansioni'].forEach(k => lista(v[k], p + '.valenziale.' + k).forEach((n, j) => {
            const q = p + '.valenziale.' + k + '[' + j + ']';
            if (!oggetto(n, k === 'circostanti' ? ['id', 'segmenti', 'bersaglioId'] : ['id', 'segmenti'], q)) return;
            id(n.id, q + '.id'); idLista(n.segmenti, q + '.segmenti', 1);
            if (k === 'circostanti') testo(n.bersaglioId, q + '.bersaglioId');
          }));
        }
      });
      fraseId = null;
      lista(dossier.confronti, '$.confronti').forEach((c, i) => {
        const p = '$.confronti[' + i + ']';
        if (!oggetto(c, ['id', 'frasi', 'focus', 'spiegazione'], p)) return;
        id(c.id, p + '.id'); const f = idLista(c.frasi, p + '.frasi');
        if (f.length !== 2) errore('tipo_non_valido', p + '.frasi', 'Un confronto richiede due frasi distinte.');
        testo(c.focus, p + '.focus'); testo(c.spiegazione, p + '.spiegazione');
      });
      if (errori.length) return { ok: false, errori };
      const refSet = new Set(riferimenti.map(r => r.id));
      const rinvii = (a, validi, p) => a.forEach(x => { if (!validi.has(x)) errore('riferimento_inesistente', p, 'Riferimento inesistente: ' + x); });
      costruzioni.forEach((c, i) => rinvii(c.riferimentiRegola, refSet, '$.costruzioni[' + i + '].riferimentiRegola'));
      dossier.confronti.forEach((c, i) => rinvii(c.frasi, new Set(frasi.map(f => f.id)), '$.confronti[' + i + '].frasi'));
      frasi.forEach((f, i) => {
        fraseId = f.id; const p = '$.frasi[' + i + ']', prima = errori.length;
        rinvii(f.riferimentiRegola, refSet, p + '.riferimentiRegola');
        const parole = f.segmenti.filter(s => s.tipo === 'parola'), wordIds = new Set(parole.map(s => s.id));
        const ordine = new Map(parole.map((s, j) => [s.id, j]));
        const gm = new Map(f.grammaticale.map(g => [g.segmentoId, g]));
        const gruppi = (a, q) => {
          rinvii(a, wordIds, q);
          if (a.some((x, j) => j && ordine.get(x) <= ordine.get(a[j - 1]))) errore('copertura_non_valida', q, 'Segmenti non ordinati.');
        };
        const copertura = (a, q) => {
          if (a.length !== wordIds.size || new Set(a).size !== a.length || a.some(x => !wordIds.has(x))) errore('copertura_non_valida', q, 'Le parole devono comparire tutte una sola volta.');
        };
        let fine = 0;
        f.segmenti.forEach((s, j) => {
          const q = p + '.segmenti[' + j + ']';
          if (s.inizio < fine || s.fine <= s.inizio || s.fine > f.testo.length || f.testo.slice(s.inizio, s.fine) !== s.testo) errore('testo_non_coerente', q, 'Intervallo o superficie non coerente con il testo originale.');
          if (/\S/u.test(f.testo.slice(fine, s.inizio))) errore('copertura_non_valida', q, 'Caratteri non coperti fra i segmenti.');
          const parola = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*$/u.test(s.testo);
          const segno = /^[^\p{L}\p{M}\p{N}\s]$/u.test(s.testo);
          if ((s.tipo === 'parola' ? !parola : !segno) || (j > 0 && s.inizio === fine && s.tipo === 'parola' && f.segmenti[j - 1].tipo === 'parola')) errore('testo_non_coerente', q, 'Parole intere e segni di punteggiatura distinti; nessuna ricostruzione tra le parole scritte.');
          fine = s.fine;
        });
        if (/\S/u.test(f.testo.slice(fine))) errore('copertura_non_valida', p + '.segmenti', 'Testo finale non coperto.');
        copertura(f.grammaticale.map(g => g.segmentoId), p + '.grammaticale');
        const l = f.logica, v = f.valenziale;
        l.unita.forEach((u, j) => gruppi(u.realizzazione.tipo === 'espressa' ? u.realizzazione.segmenti : u.realizzazione.indizi, p + '.logica.unita[' + j + '].realizzazione'));
        copertura(l.unita.flatMap(u => u.realizzazione.tipo === 'espressa' ? u.realizzazione.segmenti : []), p + '.logica.unita');
        ['soggetto', 'predicato_verbale'].forEach(r => { if (l.unita.filter(u => u.ruolo === r).length !== 1) errore('coerenza_analisi_non_valida', p + '.logica', 'Serve un solo ' + r + '.'); });
        l.attributi.forEach((a, j) => {
          const q = p + '.logica.attributi[' + j + ']'; gruppi(a.segmenti, q + '.segmenti');
          const u = l.unita.find(u => u.id === a.unitaId);
          if (!u) errore('riferimento_inesistente', q + '.unitaId', 'Unità non presente nella frase.');
          if (!u || u.realizzazione.tipo !== 'espressa' || !u.realizzazione.segmenti.includes(a.testaId) || a.segmenti.includes(a.testaId) || a.segmenti.some(x => !u.realizzazione.segmenti.includes(x)) || gm.get(a.testaId)?.categoria !== 'nome') errore('coerenza_analisi_non_valida', q, 'Attributo e testa nominale devono appartenere alla propria unità.');
        });
        gruppi(v.verbo.segmenti, p + '.valenziale.verbo.segmenti');
        v.argomenti.forEach((a, j) => gruppi(a.realizzazione.tipo === 'espressa' ? a.realizzazione.segmenti : a.realizzazione.indizi, p + '.valenziale.argomenti[' + j + '].realizzazione'));
        ['circostanti', 'espansioni'].forEach(k => v[k].forEach((n, j) => gruppi(n.segmenti, p + '.valenziale.' + k + '[' + j + '].segmenti')));
        const nucleo = v.verbo.segmenti.concat(v.argomenti.flatMap(a => a.realizzazione.tipo === 'espressa' ? a.realizzazione.segmenti : []));
        copertura(nucleo.concat(v.circostanti.flatMap(n => n.segmenti), v.espansioni.flatMap(n => n.segmenti)), p + '.valenziale');
        v.circostanti.forEach((c, j) => { if (!nucleo.includes(c.bersaglioId)) errore('riferimento_inesistente', p + '.valenziale.circostanti[' + j + '].bersaglioId', 'Il bersaglio deve essere una parola del nucleo.'); });
        const costruzione = costruzioni.find(c => c.id === v.costruzioneId);
        if (!costruzione) errore('riferimento_inesistente', p + '.valenziale.costruzioneId', 'Costruzione inesistente.');
        else if (v.argomenti.length !== costruzione.posti.length || new Set(v.argomenti.map(a => a.posto)).size !== v.argomenti.length || v.argomenti.some(a => !costruzione.posti.some(q => q.numero === a.posto))) errore('costruzione_non_coerente', p + '.valenziale.argomenti', 'Serve una realizzazione per ciascun posto, senza posti aggiuntivi.');
        if (v.verbo.segmenti.length !== 1 || gm.get(v.verbo.segmenti[0])?.categoria !== 'verbo' || (costruzione && gm.get(v.verbo.segmenti[0])?.lemma !== costruzione.lemma)) errore('costruzione_non_coerente', p + '.valenziale.verbo', 'Un solo verbo, con lemma coerente con la costruzione.');
        if (errori.length !== prima) return;
        const predicato = l.unita.find(u => u.ruolo === 'predicato_verbale');
        if (!uguali(predicato.realizzazione, { tipo: 'espressa', segmenti: v.verbo.segmenti })) errore('coerenza_analisi_non_valida', p + '.logica', 'Predicato e verbo centrale non concordano.');
        l.unita.forEach(u => {
          if (u.realizzazione.tipo === 'sottintesa' && !u.realizzazione.indizi.includes(v.verbo.segmenti[0])) errore('coerenza_analisi_non_valida', p + '.logica', 'Gli indizi del sottinteso devono comprendere il verbo.');
        });
        const corrispondenze = { soggetto: 'soggetto', oggetto_diretto: 'complemento_oggetto', oggetto_indiretto: 'complemento_termine', argomento_locativo: 'complemento_stato_in_luogo' };
        costruzione.posti.forEach(posto => {
          const a = v.argomenti.find(a => a.posto === posto.numero), us = l.unita.filter(u => u.ruolo === corrispondenze[posto.ruolo]);
          const corrisponde = us.some(u => {
            const r = copia(u.realizzazione);
            if (r.tipo === 'espressa') r.segmenti = r.segmenti.filter(x => !l.attributi.some(t => t.unitaId === u.id && t.segmenti.includes(x)));
            return r.tipo === a.realizzazione.tipo && (r.tipo === 'espressa' ? uguali(r.segmenti, a.realizzazione.segmenti) : r.testoRicostruito === a.realizzazione.testoRicostruito && uguali(r.indizi, a.realizzazione.indizi));
          });
          if (!corrisponde) errore('coerenza_analisi_non_valida', p + '.valenziale.argomenti', 'Argomento non concorde con l’unità logica.');
        });
        if (l.attributi.length !== v.circostanti.length || l.attributi.some(a => v.circostanti.filter(c => c.bersaglioId === a.testaId && uguali(c.segmenti, a.segmenti)).length !== 1)) errore('coerenza_analisi_non_valida', p + '.valenziale.circostanti', 'Attributi e circostanti non concordano.');
        v.espansioni.forEach(e => {
          if (!l.unita.some(u => ['complemento_stato_in_luogo', 'complemento_tempo_determinato'].includes(u.ruolo) && u.realizzazione.tipo === 'espressa' && uguali(u.realizzazione.segmenti, e.segmenti))) errore('coerenza_analisi_non_valida', p + '.valenziale.espansioni', 'L’espansione deve conservare il gruppo logico.');
        });
      });
    } catch (e) {
      errore('tipo_non_valido', '$', 'Dossier non leggibile come dati del contratto.');
    }
    return { ok: errori.length === 0, errori };
  }

  function viste(dossier, fraseId) {
    const esito = valida(dossier);
    if (!esito.ok) return { ...esito, viste: null };
    const f = dossier.frasi.find(f => f.id === fraseId);
    if (!f) return { ok: false, errori: [{ codice: 'frase_inesistente', percorso: '$.frasi', fraseId: typeof fraseId === 'string' ? fraseId : null, messaggio: 'Frase richiesta inesistente.' }], viste: null };
    const sm = new Map(f.segmenti.map(s => [s.id, s]));
    const testo = a => a.map(id => sm.get(id).testo).join(' ');
    const realizza = r => r.tipo === 'espressa' ? { segmenti: r.segmenti.slice(), testo: testo(r.segmenti), sottinteso: false } : { segmenti: [], testo: r.testoRicostruito, sottinteso: true, indizi: r.indizi.slice() };
    const v = f.valenziale, c = dossier.costruzioni.find(c => c.id === v.costruzioneId);
    const nodi = [{ id: v.verbo.id, ruolo: 'verbo', area: 'nucleo', segmenti: v.verbo.segmenti.slice(), testo: testo(v.verbo.segmenti), sottinteso: false }];
    v.argomenti.forEach(a => nodi.push({ id: a.id, ruolo: c.posti.find(p => p.numero === a.posto).ruolo, posto: a.posto, area: 'nucleo', ...realizza(a.realizzazione) }));
    v.circostanti.forEach(n => nodi.push({ id: n.id, ruolo: 'circostante', area: 'circostanti', segmenti: n.segmenti.slice(), testo: testo(n.segmenti), bersaglioId: n.bersaglioId, sottinteso: false }));
    v.espansioni.forEach(n => nodi.push({ id: n.id, ruolo: 'espansione', area: 'espansioni', segmenti: n.segmenti.slice(), testo: testo(n.segmenti), sottinteso: false }));
    const legami = v.argomenti.map(a => ({ da: v.verbo.id, a: a.id, tipo: 'argomento' }));
    v.circostanti.forEach(n => legami.push({ da: n.id, a: nodi.find(x => x.area === 'nucleo' && x.segmenti.includes(n.bersaglioId)).id, tipo: 'circostante' }));
    return { ok: true, errori: [], viste: {
      frase: { id: f.id, revisione: f.revisione, titolo: f.titolo, testo: f.testo, contesto: f.contesto, origine: copia(f.origine), riferimentiRegola: f.riferimentiRegola.slice(), note: f.note.slice() },
      grammaticale: f.grammaticale.map(g => ({ ...copia(g), id: g.segmentoId, testo: sm.get(g.segmentoId).testo })),
      logica: f.logica.unita.map(u => ({ id: u.id, ruolo: u.ruolo, ...realizza(u.realizzazione), attributi: f.logica.attributi.filter(a => a.unitaId === u.id).map(a => ({ ...copia(a), testo: testo(a.segmenti), testa: sm.get(a.testaId).testo })) })),
      valenziale: { costruzione: copia(c), nodi, legami }
    } };
  }
  return Object.freeze({ valida, viste });
}));
