/*
 * mappai-mastery-view.js — Overlay "Padronanza" sul grafo
 * -------------------------------------------------------
 * Tinge i nodi secondo la padronanza per concetto (MappAIMastery): lo studente
 * VEDE cosa padroneggia. È il payoff visivo dello store keystone + supporto al
 * Mastery Learning (sapere cosa è acquisito e cosa va ripassato).
 *
 *   nuovo      → grigio   (mai studiato)
 *   in-corso   → ambra    (accuracy < soglia)
 *   acquisito  → verde    (accuracy >= soglia)
 *   (fluente   → arriverà con la dimensione rate/tempo)
 *
 * Reversibile: avvolge window.renderGraph e ri-applica la tinta dopo ogni render
 * SOLO quando attivo; allo spegnimento richiama renderGraph() → colori originali.
 * Non scrive nulla, non tocca i dati. Caricare DOPO mappai-active-study.js.
 */
(function () {
  'use strict';

  const ACC_THR = 0.8;
  const COLORS = {
    'nuovo':     { fill: '#e5e7eb', stroke: '#9ca3af' }, // slate-200 / slate-400
    'in-corso':  { fill: '#fcd34d', stroke: '#d97706' }, // amber-300 / amber-600
    'acquisito': { fill: '#86efac', stroke: '#16a34a' }, // green-300 / green-600
    'fluente':   { fill: '#93c5fd', stroke: '#2563eb' }  // blue-300 / blue-600 (accurato + rapido)
  };

  const MV = window.MappAIMasteryView = { active: false, _wrapped: false };

  function levelOfNode(id) {
    const MM = window.MappAIMastery;
    if (!MM || typeof MM.node !== 'function') return 'nuovo';
    const agg = MM.node(id);
    if (!agg || !agg.attempts) return 'nuovo';
    // usa la classificazione a 2 fasi dello store (accuratezza → fluenza via rate)
    if (typeof MM.masteryLevel === 'function') {
      return MM.masteryLevel({ attempts: agg.attempts, accuracy: agg.accuracy, rate: agg.rate });
    }
    return agg.accuracy >= ACC_THR ? 'acquisito' : 'in-corso';
  }

  // legge extractionMode senza dipendere da window.appState (appState è `let`)
  function _mode() {
    try { return (typeof appState !== 'undefined' ? appState : window.appState)?.extractionMode; }
    catch (e) { return window.appState?.extractionMode; }
  }

  function applyTint() {
    if (typeof d3 === 'undefined') return;
    const svg = d3.select('#map-svg');
    if (svg.empty()) return;
    const isKG = _mode() === 'kg';
    svg.selectAll('circle.node-circle').each(function (d) {
      if (!d || d.level === 0) return; // root invariato
      const c = COLORS[levelOfNode(d.id)];
      const sel = d3.select(this).attr('fill', c.fill).attr('stroke', c.stroke);
      // KG: il node-circle ha stroke-width 0 (l'outline è l'anello parentela). In heatmap
      // diamo spessore così l'unico bordo visibile è quello della padronanza.
      if (isKG && d.level > 1) sel.attr('stroke-width', 2.5);
    });
    // KG: nascondi gli anelli colorati di parentela con gli hub → restano solo i colori heatmap
    if (isKG) svg.selectAll('g.node-segments').style('display', 'none');
  }

  function wrapRender() {
    if (MV._wrapped || typeof window.renderGraph !== 'function') return;
    const orig = window.renderGraph;
    window.renderGraph = function () {
      orig.apply(this, arguments);
      if (MV.active) { try { applyTint(); } catch (e) { console.warn('[MasteryView]', e); } }
    };
    MV._wrapped = true;
  }

  MV.enable = function () {
    MV.active = true;
    wrapRender();
    if (typeof window.renderGraph === 'function') window.renderGraph();
    showLegend();
  };
  MV.disable = function () {
    MV.active = false;
    const l = document.getElementById('mv-legend'); if (l) l.remove();
    if (typeof d3 !== 'undefined') {
      const svg = d3.select('#map-svg');
      svg.selectAll('g.node-segments').style('display', null);  // ripristina anelli parentela KG nascosti in heatmap
    }
    if (typeof window.renderGraph === 'function') window.renderGraph(); // ripristina i colori
  };
  MV.toggle = function () { MV.active ? MV.disable() : MV.enable(); };

  // ─────────────────────────────── UI ───────────────────────────────
  function showLegend() {
    document.getElementById('mv-legend')?.remove();
    const box = document.createElement('div');
    box.id = 'mv-legend';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-labelledby', 'mv-legend-title');
    const row = (c, t) => '<li><span aria-hidden="true" style="--mv-fill:' + c.fill + ';--mv-stroke:' + c.stroke + '"></span>' + t + '</li>';
    box.innerHTML = '<h2 id="mv-legend-title">Padronanza</h2><ul>' +
      row(COLORS['fluente'], 'Fluente') + row(COLORS['acquisito'], 'Acquisito') +
      row(COLORS['in-corso'], 'In corso') + row(COLORS['nuovo'], 'Da studiare') +
      '<li class="mv-sintesi"><span aria-hidden="true"></span>Sintesi scritta ≥60%</li></ul>';
    document.body.appendChild(box);
  }

  console.log('[MasteryView] overlay padronanza caricato');
})();
