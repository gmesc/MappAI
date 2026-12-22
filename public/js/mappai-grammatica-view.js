/* ADR 0032 · un solo builder per interattivo e stampa; nessun montaggio automatico. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./mappai-grammatica-core.js'));
  else root.MappAIGrammaticaView = factory(root.MappAIGrammaticaCore);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (core) {
  'use strict';
  const escape = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const jsonSicuro = x => JSON.stringify(x).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const registro = Object.freeze(Object.fromEntries(Object.entries({
    nome: ['Nome', 'arancio', 'tag'], verbo: ['verbo', 'blu', 'zap'], articolo: ['Articolo', 'verde', 'bookmark'],
    aggettivo: ['Aggettivo', 'rosa', 'palette'], preposizione: ['Preposizione', 'viola', 'link'],
    avverbio: ['Avverbio', 'turchese', 'clock'], pronome: ['Pronome', 'grigio', 'user-round'],
    soggetto: ['soggetto', 'arancio', 'circle-user-round'], predicato_verbale: ['predicato verbale', 'blu', 'zap'],
    complemento_oggetto: ['complemento oggetto', 'verde', 'box'], complemento_termine: ['complemento di termine', 'viola', 'arrow-right'],
    complemento_stato_in_luogo: ['complemento di stato in luogo', 'grigio', 'map-pin'],
    complemento_tempo_determinato: ['complemento di tempo determinato', 'turchese', 'clock'],
    oggetto_diretto: ['oggetto diretto', 'verde', 'box'], oggetto_indiretto: ['oggetto indiretto', 'viola', 'arrow-right'],
    argomento_locativo: ['argomento locativo', 'grigio', 'map-pin'], attributo: ['attributo', 'rosa', 'palette'],
    circostante: ['circostante', 'rosa', 'palette'], espansione: ['espansione', 'turchese', 'maximize-2']
  }).map(([k, v]) => [k, Object.freeze({ etichetta: v[0], colore: v[1], icona: v[2] })])));
  const tipi = ['grammaticale', 'logica', 'valenziale'];
  // Stampa. Una sola fonte per la geometria: vale nei media di stampa e nella misura a schermo di
  // preparaStampa(), che vi aggiunge il prefisso. Il foglio è quello di @page: A4 meno i due margini.
  // Contorni in px interi: il PDF (scala 1) arrotonda 1,5 px a 1, la misura su Retina (scala 2) no.
  const geometriaStampa = '.g-sheet{border:0;padding:0;border-radius:0}.g-sheet h1{font-size:20px}.g-area{padding:12px 32px;border-width:1px}.g-area[data-area=nucleo]{padding-left:54px}.g-cards{gap:10px}.g-card{min-height:56px;padding:8px 10px;gap:10px}.g-word{font-size:16px}.g-role{font-size:13px}.g-key{font-size:12px;padding:4px 6px}';
  const foglio = { formato: 'A4', larghezza: 210, margine: 14 };
  const misuraStampa = '.g-print[data-misura]{display:block;position:absolute;left:0;top:0;width:' + (foglio.larghezza - 2 * foglio.margine) + 'mm;visibility:hidden;font-size:12px}' +
    geometriaStampa.replace(/(^|\})([^{}]+)\{/g, (_, fine, sel) => fine + '.g-print[data-misura] ' + sel.trim() + '{');
  // Il tema scuro vale a schermo; in stampa le variabili tornano ai valori chiari di riserva.
  const temaScuro = '--paper:#222933;--muted:#c4cbd6;--line:#c3cbd7;--blu:#263f66;--arancio:#553b26;--verde:#294b37;--rosa:#543044;--viola:#45325a;--turchese:#254b50;--grigio:#404652';
  const stampaChiara = '[data-theme=scuro]{' + temaScuro.replace(/:#[0-9a-f]+/g, ':initial') + ';background:white;color:#20242b}';
  const css = `
*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:#20242b;font-family:Atkinson,Arial,sans-serif;font-size:16px;line-height:1.45}
.g-app{max-width:1100px;margin:auto;padding:16px}.g-bar{display:flex;flex-wrap:wrap;gap:12px;align-items:end;margin-bottom:20px}.g-bar label{display:flex;flex-direction:column;gap:4px}select,button{font:inherit;padding:8px;border:1px solid #666;border-radius:6px;background:inherit;color:inherit}button{cursor:pointer}button:focus-visible,select:focus-visible{outline:3px solid #3659b8;outline-offset:3px}
.g-sheet{background:var(--paper,#fff);padding:20px;border:1px solid #abb0ba;border-radius:10px}.g-sheet h1{font-size:24px;margin:0 0 8px}.g-context,.g-meta{color:var(--muted,#525964)}.g-meta{font-size:13px}.g-legend{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0;padding:0;list-style:none}.g-key{display:inline-flex;gap:6px;align-items:center;border:1px solid #969ca5;border-radius:6px;padding:5px 8px;font-size:14px}
.g-icon{width:22px;height:22px;flex:0 0 22px;vertical-align:middle;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.g-blu{background:var(--blu,#dce7fb)}.g-arancio{background:var(--arancio,#ffead4)}.g-verde{background:var(--verde,#dcefe0)}.g-rosa{background:var(--rosa,#f8deec)}.g-viola{background:var(--viola,#eee0fa)}.g-turchese{background:var(--turchese,#d8eff0)}.g-grigio{background:var(--grigio,#e7e8ec)}
.g-diagram{position:relative;isolation:isolate}.g-area{position:relative;border:1.5px solid #777e88;border-radius:14px;padding:16px 40px;min-width:0}.g-area>.g-area{margin-bottom:16px}.g-area-title{font-size:13px;letter-spacing:.06em;font-weight:bold;font-style:normal;display:block;margin:0 0 12px}.g-area[data-area=nucleo]{padding-left:64px}.g-cards{display:grid;gap:16px;position:relative;z-index:1}.g-card{border:1px solid #8e959e;border-radius:9px;padding:10px 12px;min-height:72px;display:flex;align-items:start;gap:10px;min-width:0;break-inside:avoid}.g-card[data-implicit=true]{border-style:dashed;border-width:2px}.g-card-body{min-width:0;flex:1}.g-word{display:block;font-style:normal;font-weight:normal;font-size:18px;overflow-wrap:anywhere}.g-role{display:block;font-style:italic;font-size:15px;overflow-wrap:anywhere}.g-empty{margin:0 0 4px;color:var(--muted,#525964)}.g-lines{position:absolute;inset:0;width:100%;height:100%;z-index:0;overflow:visible;pointer-events:none}.g-lines path{fill:none;stroke:var(--line,#656d77);stroke-width:1.6}.g-lines path[data-link=circostante]{stroke-dasharray:5 4}
.g-gram{display:grid;gap:10px}.g-gram-row{display:grid;grid-template-columns:minmax(100px,1fr) minmax(0,2fr);border:1px solid #aab0ba;border-radius:8px;overflow:hidden;break-inside:avoid}.g-gram-word{padding:10px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:6px}.g-gram-word strong{font-size:1.5em;line-height:1.2;overflow-wrap:anywhere}.g-traits{padding:10px;background:var(--paper,#fff);overflow-wrap:anywhere}.g-trait-list{margin:0;display:grid;grid-template-columns:max-content minmax(0,1fr);gap:2px 12px}.g-trait{display:contents}.g-trait-label,.g-trait-value{margin:0}.g-trait-label{font-style:italic}.g-trait-value{font-style:normal}.g-trait-head .g-trait-label{font-style:normal;font-weight:bold}.g-logica{display:grid;gap:12px}.g-attribute{margin-top:8px;padding:8px;border-radius:6px}.g-notes{padding-left:20px}.g-notes li{margin-bottom:8px;overflow-wrap:anywhere}.g-compare{border-top:1px solid #abb0ba;padding-top:16px;margin-top:24px}.g-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:12px}.g-error{padding:16px;border:2px solid #ad3333;overflow-wrap:anywhere}.g-print{display:none}
[data-theme=scuro]{${temaScuro};background:#161c24;color:#f2f4f8}
@media(max-width:440px){.g-app{padding:8px}.g-sheet{padding:10px}.g-area{padding:10px 16px}.g-area[data-area=nucleo]{padding-left:32px}.g-card{padding:9px 8px;gap:6px}.g-word{font-size:17px}.g-role{font-size:15px}.g-gram-row{grid-template-columns:1fr}.g-sheet h1{font-size:21px}}
.g-legend-box{margin:16px 0}.g-legend-box>summary{cursor:pointer;width:max-content;max-width:100%}.g-legend-box>summary:hover{text-decoration:underline}.g-legend-box>summary:active{opacity:.8}.g-legend-box>summary:focus-visible{outline:3px solid #3659b8;outline-offset:3px}.g-legend-box>.g-legend{margin:8px 0 0}
@page{size:${foglio.formato};margin:${foglio.margine}mm}
@media print{body{background:white;color:#20242b;font-size:12px}.g-app{display:none}.g-print{display:block}.g-page{break-before:page}.g-page:first-child{break-before:auto}${geometriaStampa}.g-diagram,.g-compare,.g-gram-row{break-inside:avoid}.g-legend{margin:10px 0}.g-notes,.g-biblio{overflow-wrap:anywhere}.g-gram{gap:6px}.g-gram-word,.g-traits{padding:6px 10px}.g-gram-word{gap:4px}.g-gram-word strong{font-size:1.25em}.g-trait-list{grid-template-columns:max-content minmax(0,1fr) max-content minmax(0,1fr)}.g-legend-box{margin:10px 0}.g-legend-box>summary{list-style:none;cursor:default}.g-legend-box>summary::-webkit-details-marker{display:none}.g-legend-box>.g-legend{margin:6px 0 0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}${stampaChiara}}
${misuraStampa}
`;
  function icona(nome, icone) {
    const key = nome.replace(/(^|-)(\w)/g, (_, a, b) => b.toUpperCase());
    const nodes = icone && icone[key];
    if (!nodes) return '<span class="g-icon" aria-hidden="true">◇</span>';
    return '<svg class="g-icon" data-icon="' + escape(nome) + '" viewBox="0 0 24 24" aria-hidden="true">' + nodes.map(([tag, attrs]) => '<' + tag + ' ' + Object.entries(attrs).map(([k, v]) => k + '="' + escape(v) + '"').join(' ') + '></' + tag + '>').join('') + '</svg>';
  }
  function badge(chiave, icone, etichetta) {
    const r = registro[chiave];
    return '<span class="g-key g-' + r.colore + '" data-key="' + escape(chiave) + '">' + icona(r.icona, icone) + escape(etichetta || r.etichetta) + '</span>';
  }
  function legenda(vista, icone, aperta = false) {
    const keys = vista === 'grammaticale' ? ['nome','verbo','articolo','aggettivo','preposizione','avverbio','pronome'] : vista === 'logica' ? ['soggetto','predicato_verbale','complemento_oggetto','complemento_termine','attributo','complemento_tempo_determinato','complemento_stato_in_luogo'] : ['verbo','soggetto','oggetto_diretto','oggetto_indiretto','argomento_locativo','circostante','espansione'];
    return '<details class="g-legend-box"' + (aperta ? ' open' : '') + '><summary class="g-meta">Legenda · analisi ' + vista + '</summary><ul class="g-legend">' + keys.map(k => '<li>' + badge(k, icone) + '</li>').join('') + '</ul></details>';
  }
  function ruolo(n) {
    return (n.posto ? n.posto + ' · ' : '') + registro[n.ruolo].etichetta + (n.sottinteso ? ' sottinteso' : '');
  }
  function card(n, icone) {
    const r = registro[n.ruolo];
    return '<div class="g-card g-' + r.colore + '" data-node="' + escape(n.id) + '" data-role="' + n.ruolo + '" data-band="' + (n.area || 'logica') + '" data-implicit="' + !!n.sottinteso + '">' + icona(r.icona, icone) + '<div class="g-card-body"><span class="g-word">' + escape(n.sottinteso ? '[' + n.testo + ']' : n.testo) + '</span><em class="g-role">' + escape(ruolo(n)) + '</em>' + (n.attributi || []).map(a => '<div class="g-attribute g-rosa">' + badge('attributo', icone) + ' ' + escape(a.testo + ' → ' + a.testa) + '</div>').join('') + '</div></div>';
  }
  function diagramma(v, icone) {
    const nodes = area => v.nodi.filter(n => n.area === area).map(n => card(n, icone)).join('');
    const fascia = (area, dentro, vuoto) => '<section class="g-area" data-area="' + area + '"><span class="g-area-title">' + area.toUpperCase() + '</span>' + dentro + '<div class="g-cards">' + (nodes(area) || '<p class="g-empty">' + vuoto + '</p>') + '</div></section>';
    const html = fascia('espansioni', fascia('circostanti', fascia('nucleo', '', ''), 'nessuno'), 'nessuna');
    return '<div class="g-diagram" data-links="' + escape(JSON.stringify(v.legami)) + '" aria-label="Diagramma valenziale: nucleo, circostanti ed espansioni">' + html + '<svg class="g-lines" aria-hidden="true"></svg></div>';
  }
  function contenuto(v, tipo, icone) {
    if (tipo === 'valenziale') return '<p>' + escape(v.valenziale.costruzione.lemma + ' = ' + v.valenziale.costruzione.significato + ' · ' + v.valenziale.costruzione.posti.length + ' argomenti') + '</p>' + diagramma(v.valenziale, icone);
    if (tipo === 'logica') return '<div class="g-logica">' + v.logica.map(n => card(n, icone)).join('') + '</div>';
    const nomi = {tipoNome:'Tipo di nome',numero:'Numero',genere:'Genere',referente:'Riferito a',astratto:'Astratto',coniugazione:'Coniugazione',modo:'Modo',tempo:'Tempo',persona:'Persona',forma:'Forma',transitivita:'Transitività',tipoArticolo:'Tipo di articolo',tipoAggettivo:'Tipo di aggettivo',grado:'Grado',tipoPreposizione:'Tipo di preposizione',tipoAvverbio:'Tipo di avverbio',invariabile:'Invariabile',tipoPronome:'Tipo di pronome',atono:'Atono'};
    const valore = (k,val) => typeof val === 'boolean' ? (val ? 'sì' : 'no') : ['persona','coniugazione'].includes(k) ? val + 'ª' : val;
    const tratto = (chiave, etichetta, testo, testa = false) => '<div class="g-trait' + (testa ? ' g-trait-head' : '') + '" data-trait="' + escape(chiave) + '"><dt class="g-trait-label">' + escape(etichetta) + '</dt><dd class="g-trait-value">' + escape(testo) + '</dd></div>';
    return '<div class="g-gram">' + v.grammaticale.map(g => {
      const lemma = g.categoria === 'verbo' || g.lemma.toLowerCase() !== g.testo.toLowerCase()
        ? tratto('lemma', g.categoria === 'verbo' ? 'Verbo:' : 'Forma base:', g.lemma, true) : '';
      const tratti = Object.entries(g.tratti).map(([k, val]) => tratto(k, nomi[k] + ':', valore(k, val))).join('');
      const nonValutati = g.nonValutati.length ? tratto('nonValutati', 'Non valutato:', g.nonValutati.join(', ')) : '';
      return '<div class="g-gram-row" data-word-id="' + escape(g.id) + '"><div class="g-gram-word g-' + registro[g.categoria].colore + '"><strong>' + escape(g.testo) + '</strong>' + badge(g.categoria, icone) + '</div><div class="g-traits"><dl class="g-trait-list">' + lemma + tratti + nonValutati + '</dl></div></div>';
    }).join('') + '</div>';
  }
  function erroreHtml(errori) { return '<div class="g-error" role="alert">' + errori.map(e => escape(e.codice + ' · ' + e.percorso + ': ' + e.messaggio)).join('<br>') + '</div>'; }
  function scheda(dossier, fraseId, tipo, icone, legendaAperta = false) {
    if (!tipi.includes(tipo)) return erroreHtml([{ codice:'vista_non_supportata', percorso:'vista', messaggio:'Vista non supportata.' }]);
    const r = core.viste(dossier, fraseId);
    if (!r.ok) return erroreHtml(r.errori);
    const v = r.viste, f = v.frase;
    return '<section class="g-sheet" data-frase="' + escape(f.id) + '" data-vista="' + tipo + '"><p class="g-meta">' + escape(dossier.id + ' · revisione ' + dossier.revisione + ' · ' + f.id + ' · revisione frase ' + f.revisione) + '</p><h1>' + escape(f.id + ' · ' + f.titolo) + '</h1><p class="g-word">' + escape(f.testo) + '</p><p class="g-context">' + escape(f.contesto) + '</p><p class="g-meta">Esempio costruito · Riferimenti didattici: ' + f.riferimentiRegola.map(escape).join(', ') + '</p><h2>Analisi ' + tipo + '</h2>' + legenda(tipo, icone, legendaAperta) + contenuto(v, tipo, icone) + '</section>';
  }
  function confronti(d, icone) {
    return d.confronti.map(c => '<section class="g-compare"><h2>' + escape(c.id + ' · ' + c.focus) + '</h2><div class="g-pair">' + c.frasi.map(id => '<p>' + escape(id + ' · ' + d.frasi.find(f => f.id === id).testo) + '</p>').join('') + '</div><p>' + escape(c.spiegazione) + '</p></section>').join('');
  }
  function bibliografia(d) {
    return '<p>Le fonti sostengono le distinzioni: le frasi sono esempi costruiti, non citazioni.</p><ol class="g-biblio">' + d.riferimenti.map(r => '<li><p>' + escape(r.id + ' · ' + r.titolo + ' · ' + r.localizzatore) + '<br>' + escape(r.url) + '</p></li>').join('') + '</ol>';
  }
  function stampa(d, icone) {
    const r = core.valida(d); if (!r.ok) return erroreHtml(r.errori);
    return '<article class="g-page"><h1>Otto frasi · tre analisi</h1><p>' + escape(d.id + ' · revisione ' + d.revisione) + '</p><p>Esempi costruiti. Categoria della parola e funzione nella frase sono analisi distinte. I ruoli valenziali sono in corsivo; le parole in tondo.</p><p>Il nucleo è contenuto nei circostanti, a loro volta contenuti nelle espansioni. La fascia più interna che contiene il nodo ne indica l’appartenenza.</p></article>' + d.frasi.map(f => tipi.map(tipo => '<article class="g-page">' + scheda(d, f.id, tipo, icone, true) + '</article>').join('') + '<article class="g-page"><h2>' + escape(f.id + ' · Note e spiegazioni') + '</h2><ul class="g-notes">' + f.note.map(n => '<li>' + escape(n) + '</li>').join('') + '</ul></article>').join('') + '<article class="g-page"><h1>Casi contrastivi</h1>' + confronti(d, icone) + '</article><article class="g-page"><h1>Riferimenti didattici</h1><p>Le fonti sostengono le distinzioni: le frasi sono esempi costruiti, non citazioni.</p><ol class="g-biblio">' + d.riferimenti.map(r => '<li><p>' + escape(r.id + ' · ' + r.titolo + ' · ' + r.localizzatore) + '<br>' + escape(r.url) + '</p></li>').join('') + '</ol></article>';
  }
  function creaIstanza() {
    let d = null, frase = null, vista = 'valenziale', errori = [], chiusa = false, giro = 0;
    function carica(input, opzioni = {}) {
      giro++; if (chiusa) return false;
      d = null; frase = null; vista = 'valenziale'; errori = [];
      const r = core.valida(input); if (!r.ok) { errori = r.errori; return false; }
      const id = opzioni.fraseId === undefined ? input.frasi[0].id : opzioni.fraseId;
      const tipo = opzioni.vista === undefined ? 'valenziale' : opzioni.vista;
      if (!input.frasi.some(f => f.id === id) || !tipi.includes(tipo)) { errori = [{ codice:'selezione_non_valida', percorso:'selezione', fraseId:null, messaggio:'Frase o vista richiesta inesistente.' }]; return false; }
      d = JSON.parse(JSON.stringify(input)); frase = id; vista = tipo; return true;
    }
    return {
      carica,
      async caricaAsync(promessa, opzioni) {
        const ticket = ++giro; d = null; frase = null; vista = 'valenziale'; errori = [];
        try { const input = await promessa; if (chiusa || ticket !== giro) return false; return carica(input, opzioni); }
        catch (e) { if (!chiusa && ticket === giro) errori = [{ codice:'caricamento_fallito', percorso:'$', fraseId:null, messaggio:String(e.message || e) }]; return false; }
      },
      seleziona(id, tipo = vista) { if (!d || chiusa || !d.frasi.some(f => f.id === id) || !tipi.includes(tipo)) return false; frase = id; vista = tipo; return true; },
      stato() { return JSON.parse(JSON.stringify({ dossier:d, fraseId:frase, vista, errori, chiusa })); },
      chiudi() { giro++; chiusa = true; d = null; frase = null; errori = []; }
    };
  }
  function layout(host) {
    host.querySelectorAll('.g-diagram').forEach(diagram => {
      const box = diagram.getBoundingClientRect(); if (!box.width || !box.height) return;
      const nodi = new Map(Array.from(diagram.querySelectorAll('[data-node]')).map(n => [n.dataset.node, n]));
      const svg = diagram.querySelector('.g-lines');
      const path = JSON.parse(diagram.dataset.links).map(l => {
        const a = nodi.get(l.da).getBoundingClientRect(), b = nodi.get(l.a).getBoundingClientRect();
        const ax = a.left - box.left, bx = b.left - box.left, ay = a.top + a.height / 2 - box.top, by = b.top + b.height / 2 - box.top;
        let x = Math.min(ax, bx) - 10;
        if (l.tipo === 'circostante') {
          const esterna = diagram.querySelector('[data-area=circostanti]'), interna = diagram.querySelector('[data-area=nucleo]');
          // Centro dello spazio bianco: dal lato interno del bordo esterno al bordo del nucleo.
          const bordo = esterna.getBoundingClientRect().left + parseFloat(diagram.ownerDocument.defaultView.getComputedStyle(esterna).borderLeftWidth);
          x = (bordo + interna.getBoundingClientRect().left) / 2 - box.left;
        }
        return '<path data-link="' + l.tipo + '" data-da="' + escape(l.da) + '" data-a="' + escape(l.a) + '" d="M ' + ax + ' ' + ay + ' H ' + x + ' V ' + by + ' H ' + bx + '"/>';
      }).join('');
      // Senza viewBox: un'unità SVG è un pixel CSS dall'angolo del diagramma, anche se il foglio stampato
      // è un po' più largo o più stretto di quello misurato. A schermo la scala era già 1.
      svg.innerHTML = path;
    });
  }
  // Parte di stampa: a schermo è display:none e layout() non la può misurare. La si rende per un istante
  // misurabile e invisibile, alla larghezza del foglio e con la geometria della stampa, poi torna nascosta.
  function preparaStampa(doc) {
    const parte = doc && doc.querySelector('.g-print'); if (!parte) return 0;
    parte.setAttribute('data-misura', '');
    try { layout(parte); } finally { parte.removeAttribute('data-misura'); }
    return parte.querySelectorAll('.g-diagram .g-lines path').length;
  }
  function monta(host, dossier, opzioni = {}) {
    const istanza = creaIstanza(); let vivo = true;
    function disegna() {
      if (!vivo) return;
      const s = istanza.stato();
      if (!s.dossier) { host.innerHTML = erroreHtml(s.errori); return; }
      const d = s.dossier;
      host.innerHTML = '<div class="g-bar"><label>Frase<select data-control="frase">' + d.frasi.map(f => '<option value="' + escape(f.id) + '"' + (f.id === s.fraseId ? ' selected' : '') + '>' + escape(f.id + ' · ' + f.titolo) + '</option>').join('') + '</select></label><label>Analisi<select data-control="vista">' + tipi.map(t => '<option' + (t === s.vista ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label></div>' + scheda(d, s.fraseId, s.vista, opzioni.icone) + '<details><summary>Note e spiegazioni</summary><ul class="g-notes">' + d.frasi.find(f => f.id === s.fraseId).note.map(n => '<li>' + escape(n) + '</li>').join('') + '</ul></details>' + confronti(d, opzioni.icone) + '<details><summary>Riferimenti didattici</summary>' + bibliografia(d) + '</details>';
      layout(host);
    }
    const change = e => {
      if (!e.target.dataset.control) return;
      const s = istanza.stato();
      istanza.seleziona(e.target.dataset.control === 'frase' ? e.target.value : s.fraseId, e.target.dataset.control === 'vista' ? e.target.value : s.vista); disegna();
    };
    host.addEventListener('change', change);
    const RO = host.ownerDocument.defaultView.ResizeObserver;
    const observer = RO ? new RO(() => { if (vivo) layout(host); }) : null;
    if (observer) observer.observe(host);
    istanza.carica(dossier, opzioni); disegna();
    if (host.ownerDocument.fonts) host.ownerDocument.fonts.ready.then(() => { if (vivo) layout(host); });
    return {
      carica(input, opts) { const ok = istanza.carica(input, opts); disegna(); return ok; },
      seleziona(id, tipo) { const ok = istanza.seleziona(id, tipo); disegna(); return ok; },
      stato: istanza.stato,
      distruggi() { vivo = false; observer?.disconnect(); host.removeEventListener('change', change); istanza.chiudi(); host.replaceChildren(); }
    };
  }
  return Object.freeze({ escape, jsonSicuro, registro, css, legenda, scheda, stampa, creaIstanza, monta, layout, preparaStampa });
}));
