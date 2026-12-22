'use strict';

    /* Il CARATTERE di questo documento: le @font-face + la variabile --doc-font
       che la regola del `body` legge. Un documento in finestra propria non carica
       style.css, quindi `--app-font` lì non esiste: il blocco va scritto dentro.
       Argomento = la scelta fatta in ELABORA per QUESTO documento; senza, comanda
       il carattere dell'app (18/8/26). */
    function _fontDoc(id) {
        try {
            return (typeof window !== 'undefined' && window.MappAIFont)
                ? window.MappAIFont.styleDocumento(id) : '';
        } catch (e) { return ''; }
    }

/*
 * mappai-usage-dashboard.js — dashboard "Consumi AI" (vista in-app + stampa).
 * Apertura: window.MappAIUsageDash.open() dal bottone in fondo alla landing.
 *
 * Dati: registro JSONL su disco (via MappAIUsage.readAll), aggregati con
 * MappAIUsageCore. I costi si calcolano QUI a display-time: prezzi per 1M
 * token da MODEL_KB (matchModelKB), Google in USD convertito in CHF col
 * tasso configurabile (localStorage 'mappai_usd_chf_rate'), Infomaniak già CHF.
 *
 * Ciambelle: SVG puro (niente dipendenze), drill-down categoria → sottovoci.
 */
(function () {
    const Core = () => window.MappAIUsageCore;
    const t = (k, f) => (window.t ? window.t(k, f) : f);
    const RATE_KEY = 'mappai_usd_chf_rate';
    const RATE_DEFAULT = 0.90;

    const PALETTE = ['#6366f1', '#0ea5e9', '#f59e0b', '#10b981', '#ef4444',
        '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#64748b'];

    const S = { records: [], selKey: null, drillCat: null };
    const categorie = { materials: '#6366f1', pipeline: '#0ea5e9', study: '#f59e0b', map: '#10b981', tutor: '#ef4444', live: '#8b5cf6', other: '#64748b' };
    const coloriModelli = ['#db4378', '#734398', '#76b83e', '#008578'];

    function misure() {
        return [t('ud_calls','Chiamate AI'), 'Token IN', 'Token OUT', t('cb_costo_in','Costo IN'),
            t('cb_costo_out','Costo OUT'), t('ud_cost_total','Totale')];
    }
    function valori(b) {
        return [Core().fmtTok(b.calls), _tokens(b,'inTok'), _tokens(b,'outTok'),
            _cost(b,'inCost'), _cost(b,'outCost'), _cost(b,'total')];
    }
    function riepilogo(records) {
        return records.length ? valori(_agg(records).totals) : misure().map(() => '—');
    }

    function _rate() {
        const v = parseFloat(localStorage.getItem(RATE_KEY));
        return (isFinite(v) && v > 0) ? v : RATE_DEFAULT;
    }
    function _kbLookup(model, provider) {
        try { if (typeof matchModelKB === 'function') return matchModelKB(model, provider); } catch (e) { /* noop */ }
        return null;
    }
    function _cost(bucket, field) {
        if (bucket.calls && bucket.calls === bucket.unpriced) return '—';
        return Core().fmtChf(bucket[field || 'total']) + (bucket.unpriced ? ' *' : '');
    }
    function _tokens(bucket, field) {
        if (bucket.calls && bucket.calls === bucket.missingUsage) return '—';
        return Core().fmtTok(bucket[field]) + (bucket.missingUsage ? ' *' : '');
    }
    function _coverageHtml(agg) {
        const notes = [];
        if (agg.byProvider.infomaniak && window.MappAICatalogo) notes.push(t('catalog_rates', 'Tariffe CHF, IVA esclusa, listino del') + ' ' + window.MappAICatalogo.DATE);
        if (agg.totals.unpriced) notes.push('* ' + t('usage_partial_note', 'Subtotale noto: chiamate escluse per prezzo o token mancanti:') + ' ' + agg.totals.unpriced);
        if (agg.totals.missingUsage) notes.push(t('usage_missing_tokens', 'Chiamate senza conteggio token:') + ' ' + agg.totals.missingUsage);
        if (agg.totals.assumedModel) notes.push(t('usage_assumed_note', 'Stima sul modello richiesto perché quello effettivo non è dichiarato:') + ' ' + agg.totals.assumedModel);
        if (agg.unknownModels.length) notes.push(t('catalog_price_unknown', 'Prezzo non disponibile') + ': ' + agg.unknownModels.join(', '));
        return notes.length ? '<p class="mt-2 text-amber-700" style="font-size:var(--mm-fs-label)">' + notes.map(_esc).join('<br>') + '</p>' : '';
    }
    function _agg(records) {
        return Core().aggregate(records, { kbLookup: _kbLookup, usdChf: _rate() });
    }
    function _selRecords() {
        return S.selKey ? Core().filterByProject(S.records, S.selKey) : S.records;
    }

    // ── SVG ciambella (senza librerie: funziona anche nel report stampato) ──
    function _polar(cx, cy, r, a) { return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; }
    function _arcPath(cx, cy, rOut, rIn, a0, a1) {
        const large = (a1 - a0) > Math.PI ? 1 : 0;
        const [x0, y0] = _polar(cx, cy, rOut, a0), [x1, y1] = _polar(cx, cy, rOut, a1);
        const [x2, y2] = _polar(cx, cy, rIn, a1), [x3, y3] = _polar(cx, cy, rIn, a0);
        return `M ${x0} ${y0} A ${rOut} ${rOut} 0 ${large} 1 ${x1} ${y1} L ${x2} ${y2} A ${rIn} ${rIn} 0 ${large} 0 ${x3} ${y3} Z`;
    }
    // data: [{key,label,value}] → { svg, colorOf } — slice cliccabili se clickable
    function _donutSvg(data, opts) {
        const o = opts || {};
        const size = o.size || 230, thick = o.thick || 44;
        const cx = size / 2, cy = size / 2, rOut = size / 2 - 4, rIn = rOut - thick;
        const total = data.reduce((s, d) => s + d.value, 0);
        const colorOf = {};
        let a = -Math.PI / 2, paths = '';
        data.forEach((d, i) => {
            const col = o.colore?.(d) || PALETTE[i % PALETTE.length];
            colorOf[d.key] = col;
            const frac = total > 0 ? d.value / total : 0;
            // slice unica a 360°: epsilon per non degenerare il path
            const a1 = a + Math.max(0.004, frac * 2 * Math.PI - 0.004);
            paths += `<path d="${_arcPath(cx, cy, rOut, rIn, a, a1)}" fill="${col}"` +
                (o.clickable ? ` data-donut-slice="${d.key}" style="cursor:pointer" ` : ' ') +
                `><title>${_esc(d.label)} — ${Core().fmtChf(d.value)}</title></path>`;
            a = a1 + 0.004;
        });
        const center = `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-weight="700" fill="#0f172a" style="font-size:var(--mm-fs-testo)" font-family="'Space Mono',monospace">${_esc(o.centerValue || '')}</text>` +
            `<text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#64748b" style="font-size:var(--mm-fs-sez)">${_esc(o.centerTitle || '')}</text>`;
        return {
            svg: `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">${paths}${center}</svg>`,
            colorOf, total
        };
    }
    function _legend(data, colorOf, total, clickable) {
        return data.map(d => {
            const pct = total > 0 ? Math.round(d.value / total * 100) : 0;
            return `<button type="button" ${clickable ? `data-donut-slice="${d.key}"` : 'disabled'} ` +
                `class="flex items-center gap-2 w-full text-left px-2 py-1 rounded-lg ${clickable ? 'hover:bg-slate-100 cursor-pointer' : 'cursor-default'}">` +
                `<span class="w-3 h-3 rounded-full shrink-0" style="background:${colorOf[d.key]}"></span>` +
                `<span class="text-slate-700 flex-1 truncate" style="font-size:var(--mm-fs-label)">${_esc(d.label)}</span>` +
                `<span class="font-bold text-slate-900 whitespace-nowrap" style="font-size:var(--mm-fs-label)">${Core().fmtChf(d.value)}</span>` +
                `<span class="text-slate-400 w-10 text-right" style="font-size:var(--mm-fs-label)">${pct}%</span></button>`;
        }).join('');
    }
    function _esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // ── Tiles riepilogo ──────────────────────────────────────────────────────
    // 0122 lotto 4c (22/10): da qui a `contentHtml` i corpi sono quelli della famiglia C
    // (titolo 20 · testo 16 · controlli 14 · etichette 13 · sezioni 12), non più i Tailwind 9-16.
    // I titoletti («Per categoria», «Per modello», «Dettaglio voci») maiuscoli a 16: Giacomo, 22/10,
    // «come nella schermata del banco che ho approvato».
    // `_docsHtml` resta com'era: lo usa solo la finestra a sé (`open`), che nessuno apre più.
    function _tile(label, value, sub) {
        return `<div class="bg-slate-50 border border-slate-200 rounded-xl p-3">` +
            `<div class="uppercase tracking-wide text-slate-400 font-bold" style="font-size:var(--mm-fs-sez)">${_esc(label)}</div>` +
            `<div class="font-bold text-slate-900 mt-0.5" style="font-size:var(--mm-fs-titolo);font-family:'Space Mono',monospace">${_esc(value)}</div>` +
            (sub ? `<div class="text-slate-400 mt-0.5" style="font-size:var(--mm-fs-label)">${_esc(sub)}</div>` : '') + `</div>`;
    }

    function _statsHtml(agg) {
        const C = Core();
        const tt = agg.totals;
        const provs = Object.keys(agg.byProvider).map(k => agg.byProvider[k].label).join(' · ') || '—';
        const models = Object.keys(agg.byModel).join(', ') || '—';
        return `<div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">` +
            _tile(t('ud_calls', 'Chiamate AI'), C.fmtTok(tt.calls)) +
            _tile(t('ud_tok_in', 'Token input'), _tokens(tt, 'inTok')) +
            _tile(t('ud_tok_out', 'Token output'), _tokens(tt, 'outTok')) +
            _tile(t('ud_cost_in', 'Costo input'), _cost(tt, 'inCost')) +
            _tile(t('ud_cost_out', 'Costo output'), _cost(tt, 'outCost')) +
            _tile(t('ud_cost_total', 'Totale'), _cost(tt, 'total')) +
            `</div>` +
            `<div class="mt-3 text-slate-500" style="font-size:var(--mm-fs-label)"><span class="font-bold text-slate-600">${t('ud_providers', 'Provider')}:</span> ${_esc(provs)}` +
            ` &nbsp;·&nbsp; <span class="font-bold text-slate-600">${t('ud_models', 'Modelli')}:</span> <span style="font-family:'Space Mono',monospace">${_esc(models)}</span></div>` +
            _coverageHtml(agg);
    }

    // ── Grafici ──────────────────────────────────────────────────────────────
    function _chartsHtml(agg, registro) {
        const C = Core();
        let catData, catTitle, crumbs = '';
        if (S.drillCat && agg.byCat[S.drillCat]) {
            catData = C.donutBySub(agg, S.drillCat);
            catTitle = agg.byCat[S.drillCat].label;
            crumbs = `<button type="button" id="ud-drill-back" class="inline-flex items-center gap-1 font-bold text-indigo-600 hover:text-indigo-800 mb-1" style="font-size:var(--mm-btn-fs)">` +
                `<i data-lucide="arrow-left" class="w-3.5 h-3.5"></i> ${t('ud_back_cats', 'Tutte le categorie')}</button>`;
        } else {
            S.drillCat = null;
            catData = C.donutByCat(agg);
            catTitle = t('ud_by_category', 'Per categoria');
        }
        const dc = _donutSvg(catData, { colore: d => !S.drillCat && categorie[d.key], clickable: !S.drillCat, centerValue: _cost(S.drillCat ? agg.byCat[S.drillCat] : agg.totals), centerTitle: t('ud_total', 'totale') });
        const modData = C.donutByModel(agg);
        const modelli = new Map();
        for (const r of registro || []) {
            if (!modelli.has(r.model)) modelli.set(r.model, coloriModelli[modelli.size % coloriModelli.length]);
        }
        const dm = _donutSvg(modData, { colore: d => modelli.get(agg.byModel[d.key].label), centerValue: _cost(agg.totals, 'total'), centerTitle: t('ud_total', 'totale') });

        const empty = `<div class="text-slate-400 italic p-6" style="font-size:var(--mm-fs-testo)">${t('usage_no_known_cost', 'Nessun costo noto da mostrare.')}</div>`;
        return `<div class="ud-anelli flex flex-wrap gap-5 mt-5">` +
            `<div class="flex-1 min-w-[300px] bg-white border border-slate-200 rounded-2xl p-4" id="ud-chart-cat">` +
            `${crumbs}<h3 class="uppercase font-bold mb-1" style="font-size:var(--mm-fs-testo);letter-spacing:.06em;color:var(--mm-testo-3)">${_esc(catTitle)}</h3>` +
            `<p class="text-slate-400 mb-2" style="font-size:var(--mm-fs-label)">${S.drillCat ? t('ud_hint_sub', 'Dettaglio della categoria selezionata') : t('ud_hint_click', 'Clicca una fetta per il dettaglio')}</p>` +
            (catData.length ? `<div class="flex flex-wrap items-center gap-4"><div>${dc.svg}</div><div class="flex-1 min-w-[200px]">${_legend(catData, dc.colorOf, dc.total, !S.drillCat)}</div></div>` : empty) +
            `</div>` +
            `<div class="flex-1 min-w-[300px] bg-white border border-slate-200 rounded-2xl p-4">` +
            `<h3 class="uppercase font-bold mb-1" style="font-size:var(--mm-fs-testo);letter-spacing:.06em;color:var(--mm-testo-3)">${t('ud_by_model', 'Per modello')}</h3>` +
            `<p class="text-slate-400 mb-2" style="font-size:var(--mm-fs-label)">${t('ud_hint_model', 'Costo per ciascun modello usato')}</p>` +
            (modData.length ? `<div class="flex flex-wrap items-center gap-4"><div>${dm.svg}</div><div class="flex-1 min-w-[200px]">${_legend(modData, dm.colorOf, dm.total, false)}</div></div>` : empty) +
            `</div></div>`;
    }

    // ── Tabella dettaglio (alternativa accessibile ai grafici) ──────────────
    function _tableHtml(agg) {
        const C = Core();
        let rows = '';
        Object.keys(agg.byCat).forEach(cat => {
            const c = agg.byCat[cat];
            rows += `<tr class="bg-slate-50 font-bold"><td class="px-3 py-1.5">${_esc(c.label)}</td>` +
                `<td class="px-3 py-1.5 text-right">${C.fmtTok(c.calls)}</td>` +
                `<td class="px-3 py-1.5 text-right">${_tokens(c, 'inTok')}</td>` +
                `<td class="px-3 py-1.5 text-right">${_tokens(c, 'outTok')}</td>` +
                `<td class="px-3 py-1.5 text-right">${_cost(c, 'inCost')}</td>` +
                `<td class="px-3 py-1.5 text-right">${_cost(c, 'outCost')}</td>` +
                `<td class="px-3 py-1.5 text-right">${_cost(c, 'total')}</td></tr>`;
            Object.keys(c.bySub).forEach(sub => {
                const s = c.bySub[sub];
                rows += `<tr class="text-slate-600"><td class="px-3 py-1 pl-7">${_esc(s.label)}</td>` +
                    `<td class="px-3 py-1 text-right">${C.fmtTok(s.calls)}</td>` +
                    `<td class="px-3 py-1 text-right">${_tokens(s, 'inTok')}</td>` +
                    `<td class="px-3 py-1 text-right">${_tokens(s, 'outTok')}</td>` +
                    `<td class="px-3 py-1 text-right">${_cost(s, 'inCost')}</td>` +
                    `<td class="px-3 py-1 text-right">${_cost(s, 'outCost')}</td>` +
                    `<td class="px-3 py-1 text-right">${_cost(s, 'total')}</td></tr>`;
            });
        });
        if (!rows) return '';
        return `<div class="mt-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">` +
            `<h3 class="uppercase font-bold px-4 pt-4" style="font-size:var(--mm-fs-testo);letter-spacing:.06em;color:var(--mm-testo-3)">${t('ud_table_title', 'Dettaglio voci')}</h3>` +
            `<div class="overflow-x-auto mt-2"><table class="w-full" style="font-size:var(--mm-ctl-fs)">` +
            `<thead><tr class="text-slate-400 uppercase tracking-wide border-b border-slate-200" style="font-size:var(--mm-fs-sez)">` +
            `<th class="px-3 py-2 text-left">${t('ud_col_item', 'Voce')}</th><th class="px-3 py-2 text-right">${t('ud_calls', 'Chiamate AI')}</th>` +
            `<th class="px-3 py-2 text-right">${t('ud_tok_in', 'Token input')}</th><th class="px-3 py-2 text-right">${t('ud_tok_out', 'Token output')}</th>` +
            `<th class="px-3 py-2 text-right">${t('ud_cost_in', 'Costo input')}</th><th class="px-3 py-2 text-right">${t('ud_cost_out', 'Costo output')}</th>` +
            `<th class="px-3 py-2 text-right">${t('ud_cost_total', 'Totale')}</th></tr></thead>` +
            `<tbody class="divide-y divide-slate-100">${rows}</tbody></table></div></div>`;
    }

    // ── Lista documenti (progetti/mappe) ─────────────────────────────────────
    function _docsHtml() {
        const C = Core();
        const projects = C.listProjects(S.records);
        const btn = (key, label, meta, active) =>
            `<button type="button" data-ud-doc="${_esc(key || '')}" class="w-full text-left px-3 py-2 rounded-xl mb-1 border ${active ? 'border-indigo-300 bg-indigo-50' : 'border-transparent hover:bg-slate-100'}">` +
            `<div class="text-xs font-bold ${active ? 'text-indigo-700' : 'text-slate-700'} truncate">${_esc(label)}</div>` +
            (meta ? `<div class="text-[10px] text-slate-400 mt-0.5">${_esc(meta)}</div>` : '') + `</button>`;
        let html = `<div class="text-[10px] uppercase tracking-wide text-slate-400 font-bold px-2 pb-2">${t('ud_docs', 'Documenti')}</div>`;
        html += btn('', t('ud_all_maps', 'Tutte le mappe'), S.records.length + ' record', !S.selKey);
        projects.forEach(p => {
            const agg = _agg(C.filterByProject(S.records, p.key));
            html += btn(p.key, p.label, _cost(agg.totals, 'total') + ' · ' + p.calls + ' ' + t('ud_calls_short', 'chiamate'), S.selKey === p.key);
        });
        return html;
    }

    // ── Il contenuto, riusabile ──────────────────────────────────────────────
    // La console «Cabina» mostra QUESTO nella sua area (2/8). Le due superfici
    // devono dire la stessa cosa: se la Cabina si ridisegnasse le sue ciambelle,
    // al primo ritocco i due cruscotti divergerebbero. Il drill-down è uno stato
    // del chiamante (`st.drillCat`), non una variabile globale di questo file.
    // Il cruscotto di CABINA condivide gli aggregati e le stesse regole sui costi
    // non dichiarati con le righe dei progetti e il report di stampa.
    function contenutoCabina(agg, registro) {
        const intestazioni = misure();
        const totali = valori(agg.totals);
        const schede = intestazioni.map((nome,i) => _tile(nome, totali[i])).join('');
        let righe = '', legenda = '';
        for (const [cat,c] of Object.entries(agg.byCat)) {
            const pallino = '<i aria-hidden="true" style="background:' + categorie[cat] + '"></i>';
            legenda += '<span>' + pallino + _esc(c.label) + '</span>';
            for (const s of Object.values(c.bySub)) {
                righe += '<tr><th scope="row" aria-label="' + _esc(c.label + ' · ' + s.label) + '">' +
                    pallino + _esc(s.label) + '</th>' + valori(s).map(n => '<td>' + _esc(n) + '</td>').join('') + '</tr>';
            }
        }
        return '<div class="ud-misure">' + schede + '</div>' + _chartsHtml(agg, registro) +
            '<section class="ud-voci"><h3>' + _esc(t('ud_table_title','Dettaglio voci')) + '</h3>' +
            '<div class="ud-scorri" tabindex="0"><table><thead><tr>' +
            [t('ud_col_item','Voce'),...intestazioni].map(n => '<th scope="col">' + _esc(n) + '</th>').join('') +
            '</tr></thead><tbody>' + righe + '</tbody></table></div><div class="ud-legenda">' +
            legenda + '</div></section>' + _coverageHtml(agg);
    }

    function contentHtml(records, st) {
        const s = st || {};
        const agg = Core().aggregate(records || [], { kbLookup: _kbLookup, usdChf: _rate() });
        if (!(records || []).length) {
            return `<div class="flex flex-col items-center justify-center text-center p-10">` +
                `<i data-lucide="pie-chart" class="w-12 h-12 text-slate-300 mb-3"></i>` +
                `<p class="font-bold text-slate-500" style="font-size:var(--mm-fs-testo)">${t('ud_empty_title', 'Nessun consumo registrato')}</p>` +
                `<p class="text-slate-400 mt-1 max-w-sm" style="font-size:var(--mm-btn-fs)">${t('ud_empty_hint', 'Il registro parte da adesso: genera una mappa o un materiale di studio e qui compariranno token e costi di ogni operazione AI.')}</p></div>`;
        }
        // `_chartsHtml` legge S.drillCat: lo si presta per la durata del disegno,
        // così un solo renderer serve la finestra storica e la console.
        const prima = S.drillCat;
        S.drillCat = s.drillCat || null;
        try {
            return s.registro ? contenutoCabina(agg, s.registro) : _statsHtml(agg) + _chartsHtml(agg) + _tableHtml(agg);
        } finally { S.drillCat = prima; }
    }
    // Aggancia il drill-down delle ciambelle dentro un contenitore qualunque.
    // `onDrill(cat|null)` dice al chiamante di ridisegnare col nuovo stato.
    function wireContent(host, onDrill) {
        if (!host || typeof onDrill !== 'function') return;
        host.querySelectorAll('[data-donut-slice]').forEach(el => {
            el.addEventListener('click', () => onDrill(el.getAttribute('data-donut-slice')));
        });
        const back = host.querySelector('#ud-drill-back');
        if (back) back.addEventListener('click', () => onDrill(null));
    }

    // ── Report stampabile ────────────────────────────────────────────────────
    function _printReport(recsIn, labelIn) {
        const C = Core();
        const recs = recsIn || _selRecords();
        const agg = _agg(recs);
        const catData = C.donutByCat(agg);
        const dc = _donutSvg(catData, { clickable: false, centerValue: _cost(agg.totals, 'total'), centerTitle: 'totale' });
        const docLabel = labelIn != null ? labelIn
            : (S.selKey ? (C.listProjects(recs)[0] || {}).label || '' : t('ud_all_maps', 'Tutte le mappe'));
        const today = new Date().toLocaleDateString('it-CH');
        let subTables = '';
        Object.keys(agg.byCat).forEach(cat => {
            const c = agg.byCat[cat];
            const subData = C.donutBySub(agg, cat);
            const ds = subData.length > 1 ? _donutSvg(subData, { size: 170, thick: 34, centerValue: _cost(c, 'total'), centerTitle: '' }) : null;
            subTables += `<div class="cat-block"><h3>${_esc(c.label)} — ${_cost(c, 'total')}</h3><div class="cat-flex">` +
                (ds ? `<div>${ds.svg}</div>` : '') +
                `<table><thead><tr><th>Voce</th><th>Chiamate</th><th>Tok in</th><th>Tok out</th><th>Costo</th></tr></thead><tbody>` +
                Object.keys(c.bySub).map(sub => {
                    const s = c.bySub[sub];
                    return `<tr><td>${_esc(s.label)}</td><td>${C.fmtTok(s.calls)}</td><td>${_tokens(s, 'inTok')}</td><td>${_tokens(s, 'outTok')}</td><td>${_cost(s, 'total')}</td></tr>`;
                }).join('') + `</tbody></table></div></div>`;
        });
        const modelRows = Object.keys(agg.byModel).map(m => {
            const b = agg.byModel[m];
            return `<tr><td>${_esc(m)}</td><td>${b.provider === 'infomaniak' ? 'Infomaniak' : 'Google'}</td><td>${_tokens(b, 'inTok')}</td><td>${_tokens(b, 'outTok')}</td><td>${_cost(b, 'total')}</td></tr>`;
        }).join('');
        const html = `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8">
<title>Consumi AI — ${_esc(docLabel)}</title>
<!-- Niente Noto da fonts.googleapis.com (packet 0108, 16/10/2026): questo
     documento non scrive emoji, e il carattere arriva da _fontDoc(). -->
<style>
${_fontDoc()}
 body{font-family:var(--doc-font, 'Space Mono', monospace);color:var(--mm-testo, #404040);margin:0;background:#fff}
 .topbar{position:sticky;top:0;background:#eef2ff;border-bottom:2px solid #6366f1;padding:10px 24px;display:flex;align-items:center;gap:12px}
 .topbar h1{font-size:15px;margin:0;flex:1}
 .topbar button{font-family:var(--doc-font, 'Space Mono', monospace);font-weight:700;font-size:12px}
 ${window.MappAIDocBar?.stileComando?.('.topbar button') || ''}
 main{max-width:820px;margin:0 auto;padding:24px}
 .meta{font-size:11px;color:#64748b;margin-bottom:16px}
 table{border-collapse:collapse;width:100%;font-size:11px;margin:8px 0 20px}
 th,td{border:1px solid #cbd5e1;padding:4px 8px;text-align:left}
 th{background:#f1f5f9;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
 td:nth-child(n+2),th:nth-child(n+2){text-align:right}
 h2{font-size:14px;border-bottom:2px solid #6366f1;padding-bottom:4px;margin-top:28px}
 h3{font-size:12px;margin:14px 0 4px}
 .cat-flex{display:flex;gap:16px;align-items:flex-start}
 .cat-flex table{flex:1}
 .cat-block{page-break-inside:avoid}
 .donut-wrap{text-align:center;margin:12px 0}
 @media print {.topbar{display:none}}
</style></head><body>
<div class="topbar"><h1>MappAI — ${t('ud_title', 'Consumi AI')}</h1><button type="button" onclick="window.print()" title="${_esc(t('ud_print', 'Stampa'))}" aria-label="${_esc(t('ud_print', 'Stampa'))}">${window.MappAIDocBar?.icona('printer') || ''}</button></div>
<main>
 <div class="meta">${t('ud_doc', 'Documento')}: <b>${_esc(docLabel)}</b> · ${t('ud_generated', 'Generato il')} ${today} · ${t('ud_rate', 'Tasso USD→CHF')}: ${_rate()}</div>
 <h2>${t('ud_summary', 'Riepilogo')}</h2>
 ${_coverageHtml(agg)}
 <table><tbody>
  <tr><td>${t('ud_calls', 'Chiamate AI')}</td><td>${C.fmtTok(agg.totals.calls)}</td></tr>
  <tr><td>${t('ud_tok_in', 'Token input')}</td><td>${_tokens(agg.totals, 'inTok')}</td></tr>
  <tr><td>${t('ud_tok_out', 'Token output')}</td><td>${_tokens(agg.totals, 'outTok')}</td></tr>
  <tr><td>${t('ud_cost_in', 'Costo input')}</td><td>${_cost(agg.totals, 'inCost')}</td></tr>
  <tr><td>${t('ud_cost_out', 'Costo output')}</td><td>${_cost(agg.totals, 'outCost')}</td></tr>
  <tr><td><b>${t('ud_cost_total', 'Totale')}</b></td><td><b>${_cost(agg.totals, 'total')}</b></td></tr>
 </tbody></table>
 ${catData.length ? `<div class="donut-wrap">${dc.svg}</div>` : ''}
 <h2>${t('ud_by_category', 'Per categoria')}</h2>
 ${subTables || '<p>—</p>'}
 <h2>${t('ud_by_model', 'Per modello')}</h2>
 <table><thead><tr><th>${t('ud_models', 'Modelli')}</th><th>Provider</th><th>Tok in</th><th>Tok out</th><th>Costo</th></tr></thead><tbody>${modelRows || ''}</tbody></table>
</main></body></html>`;
        const w = window.open('', '_blank');
        if (!w) { window.showToast && window.showToast(t('ud_popup_blocked', 'Popup bloccato dal browser'), 'error'); return; }
        w.document.write(html);
        w.document.close();
    }

    // ── Render principale ────────────────────────────────────────────────────
    function _render() {
        const overlay = document.getElementById('usage-dash-overlay');
        if (!overlay) return;
        const agg = _agg(_selRecords());
        overlay.querySelector('#ud-docs').innerHTML = _docsHtml();
        const main = overlay.querySelector('#ud-main');
        if (!S.records.length) {
            main.innerHTML = `<div class="flex flex-col items-center justify-center h-full text-center p-10">` +
                `<i data-lucide="pie-chart" class="w-12 h-12 text-slate-300 mb-3"></i>` +
                `<p class="text-sm font-bold text-slate-500">${t('ud_empty_title', 'Nessun consumo registrato')}</p>` +
                `<p class="text-xs text-slate-400 mt-1 max-w-sm">${t('ud_empty_hint', 'Il registro parte da adesso: genera una mappa o un materiale di studio e qui compariranno token e costi di ogni operazione AI.')}</p></div>`;
        } else {
            main.innerHTML = _statsHtml(agg) + _chartsHtml(agg) + _tableHtml(agg);
        }
        // interazioni drill-down + selezione documento
        main.querySelectorAll('[data-donut-slice]').forEach(el => {
            el.addEventListener('click', () => { S.drillCat = el.getAttribute('data-donut-slice'); _render(); });
        });
        const back = main.querySelector('#ud-drill-back');
        if (back) back.addEventListener('click', () => { S.drillCat = null; _render(); });
        overlay.querySelectorAll('[data-ud-doc]').forEach(el => {
            el.addEventListener('click', () => {
                const k = el.getAttribute('data-ud-doc') || null;
                S.selKey = k || null; S.drillCat = null; _render();
            });
        });
        window.safeCreateIcons && window.safeCreateIcons();
    }

    function _close() {
        const el = document.getElementById('usage-dash-overlay');
        if (el) el.remove();
        document.removeEventListener('keydown', _escHandler);
    }
    function _escHandler(e) { if (e.key === 'Escape') _close(); }

    async function open() {
        if (!Core()) { console.error('[usage-dash] MappAIUsageCore mancante'); return; }
        _close();
        S.selKey = null; S.drillCat = null;
        S.records = window.MappAIUsage ? await window.MappAIUsage.readAll() : [];

        const overlay = document.createElement('div');
        overlay.id = 'usage-dash-overlay';
        overlay.className = 'fixed inset-0 z-[1200] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4';
        /* Il piano si CHIEDE al motore: aperto da dentro una console — che è un
           modale a 12100 con riquadro opaco a tutto schermo — un `z-[1200]`
           nasce SOTTO e non si vede. Stessa forma del difetto che rendeva muto
           «Stampa» sui quiz in ELABORA. */
        try { if (window.MappAIModal && MappAIModal.prossimoZ) overlay.style.zIndex = String(MappAIModal.prossimoZ()); } catch (e) { }
        overlay.innerHTML =
            `<div class="bg-white rounded-2xl shadow-2xl w-full max-w-[1160px] h-[88vh] flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label="${t('ud_title', 'Consumi AI')}">` +
            `<div class="px-6 py-4 border-b border-slate-200 flex items-center gap-3 flex-wrap">` +
            `<div class="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0"><i data-lucide="coins" class="w-5 h-5"></i></div>` +
            `<div class="min-w-0"><h2 class="text-base font-black text-slate-900 leading-tight">${t('ud_title', 'Consumi AI')}</h2>` +
            `<p class="text-[11px] text-slate-400">${t('ud_subtitle', 'Registro locale di token e costi delle generazioni AI')}</p></div>` +
            `<div class="flex-1"></div>` +
            `<label class="flex items-center gap-1.5 text-[11px] text-slate-500 font-bold">${t('ud_rate', 'Tasso USD→CHF')}` +
            `<input type="number" id="ud-rate" step="0.01" min="0.1" max="3" value="${_rate()}" class="w-20 border border-slate-300 rounded-lg px-2 py-1 text-xs text-right"></label>` +
            (window.electronAPI && window.electronAPI.usageOpenFolder
                ? `<button type="button" id="ud-folder" data-tip="${t('ud_tip_folder', 'Apri la cartella del registro su disco')}" class="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-indigo-600 hover:border-indigo-300"><i data-lucide="folder-open" class="w-4 h-4"></i></button>` : '') +
            `<button type="button" id="ud-print" title="${t('ud_tip_print', 'Genera il report stampabile')}" aria-label="${t('ud_tip_print', 'Genera il report stampabile')}" class="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-indigo-600 hover:border-indigo-300"><i data-lucide="printer" class="w-4 h-4" aria-hidden="true"></i></button>` +
            `<button type="button" id="ud-close" class="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-300"><i data-lucide="x" class="w-4 h-4"></i></button>` +
            `</div>` +
            `<div class="flex-1 flex min-h-0">` +
            `<aside id="ud-docs" class="w-60 shrink-0 border-r border-slate-200 overflow-y-auto p-3 bg-slate-50/50"></aside>` +
            `<main id="ud-main" class="flex-1 overflow-y-auto p-5 bg-slate-50/30"></main>` +
            `</div></div>`;
        document.body.appendChild(overlay);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) _close(); });
        overlay.querySelector('#ud-close').addEventListener('click', _close);
        // niente riferimento diretto: l'oggetto evento finirebbe come elenco di record
        overlay.querySelector('#ud-print').addEventListener('click', () => _printReport());
        const folderBtn = overlay.querySelector('#ud-folder');
        if (folderBtn) folderBtn.addEventListener('click', () => window.electronAPI.usageOpenFolder());
        overlay.querySelector('#ud-rate').addEventListener('change', (e) => {
            const v = parseFloat(e.target.value);
            if (isFinite(v) && v > 0) localStorage.setItem(RATE_KEY, String(v));
            _render();
        });
        document.addEventListener('keydown', _escHandler);
        _render();
        window.safeCreateIcons && window.safeCreateIcons();
    }

    window.MappAIUsageDash = {
        open,
        /* usati dalla console «Cabina»: stesso cruscotto, altra cornice */
        contentHtml, wireContent, misure, riepilogo,
        printReport: _printReport,
        rate: _rate,
        setRate: (v) => { const n = parseFloat(v); if (isFinite(n) && n > 0) localStorage.setItem(RATE_KEY, String(n)); },
        readAll: () => (window.MappAIUsage ? window.MappAIUsage.readAll() : Promise.resolve([]))
    };
})();
