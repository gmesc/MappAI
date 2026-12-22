/*
 * mappai-menu-hubs.js — hub modali del menu azioni rapide (11/7/26)
 * -------------------------------------------------------------------
 * Richiesta utente: il menu lungo spaventa i docenti poco esperti.
 * Il menu si asciuga a pochi bottoni; le voci vivono in due modali
 * stile launcher "Studio attivo":
 *   - window.openStudyMaterialsModal() → 🖨 Materiali di studio
 *       sezioni: Stampati (Foglio nodi, Sintesi ramo, Dossier, Timeline)
 *                JIGSAW  (Esporta, Ricomponi, Revisione lacune)
 *   (il «Graph manager» è uscito il 24/10/2026 col packet 0124: un progetto entra
 *    solo da «Importa vault» in CREA)
 * Le card sono PULITE (icona + titolo): niente testi grigi esplicativi.
 * Le spiegazioni vivono nei TOOLTIP HOVER (window.MappAITips): qualunque
 * elemento con data-tip="..." in QUALSIASI modale li eredita (delega globale).
 *
 * i18n: titoli card riusano le chiavi ui_* / tt_* già presenti in ENTRAMBI
 * i dizionari; le stringhe nuove solo-JS seguono la regola 13 (fallback IT
 * inline + chiave in en_translations.js).
 */
(function () {
    'use strict';

    /* ── Tooltip hover globale ─────────────────────────────────────────────
     * Un solo div riusato, delega su document: vale per tutti i modali
     * presenti e futuri. Posizionato sopra l'elemento (sotto se non c'è
     * spazio), clamp ai bordi finestra. Sparisce su mouseout/scroll. */
    let tipEl = null;
    function ensureTip() {
        if (tipEl) return tipEl;
        tipEl = document.createElement('div');
        tipEl.id = 'mappai-tip';
        tipEl.style.cssText = 'position:fixed;z-index:2147483000;max-width:280px;' +
            'background:#0f172a;color:#f1f5f9;font-size:12.5px;line-height:1.5;' +
            'padding:8px 12px;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.28);' +
            'pointer-events:none;opacity:0;transition:opacity .12s;';
        document.body.appendChild(tipEl);
        return tipEl;
    }
    let tipTarget = null;   // elemento attualmente hoverato (per rilevare rimozione dal DOM)
    function showTip(target) {
        const txt = target.getAttribute('data-tip');
        if (!txt) return;
        tipTarget = target;
        const el = ensureTip();
        el.textContent = txt;
        el.style.opacity = '0';
        /* ⚠️ Posizionamento SINCRONO, non dentro `requestAnimationFrame`: rAF non
           scatta quando la finestra non è in primo piano (è la stessa trappola
           corretta in `mappai-a11y.js`), e lì il fumetto restava creato, col testo
           giusto, ma invisibile per sempre. Il testo è già nel DOM, quindi
           `offsetWidth` è misurabile subito: l'attesa non serviva a niente. */
        const r = target.getBoundingClientRect();
        const w = el.offsetWidth, h = el.offsetHeight;
        let x = r.left + r.width / 2 - w / 2;
        x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
        let y = r.top - h - 8;
        if (y < 8) y = r.bottom + 8;
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        el.style.opacity = '1';
    }
    function hideTip() { tipTarget = null; clearTimeout(attesa); if (tipEl) tipEl.style.opacity = '0'; }
    /* ⚠️ Il fumetto compare dopo un'ATTESA, non subito (950ms, scelta di Giacomo —
       5/8). Senza, passando il mouse sulla pagina per arrivare altrove si accendeva
       una spiegazione dopo l'altra: chi sa già dove sta andando non deve leggere
       niente. È la stessa soglia dei suggerimenti delle console (`.mm-tip`, 900ms):
       abbastanza da distinguere «sto guardando questo» da «sto passando di qui». */
    const ATTESA = 950;
    let attesa = null;
    document.addEventListener('mouseover', (e) => {
        // guardia: se il target hoverato è stato rimosso dal DOM (cambio step del
        // modale) mouseout non scatta → tooltip orfano. Chiudilo appena il mouse
        // si muove su altro contenuto.
        if (tipTarget && !tipTarget.isConnected) hideTip();
        const t = e.target.closest && e.target.closest('[data-tip]');
        if (!t) return;
        clearTimeout(attesa);
        attesa = setTimeout(() => showTip(t), ATTESA);
    });
    document.addEventListener('mouseout', (e) => {
        const t = e.target.closest && e.target.closest('[data-tip]');
        if (t) hideTip();
    });
    // qualunque click (es. bottone che avanza uno step del prompt-modal) chiude
    // il tooltip: l'elemento hoverato sparisce prima che mouseout possa scattare.
    document.addEventListener('mousedown', hideTip, true);
    window.addEventListener('scroll', hideTip, true);
    window.MappAITips = { show: showTip, hide: hideTip };

    /* ── Modale hub (stesso linguaggio visivo del launcher Studio attivo) ── */
    /* L'escape toccava solo `"`: bastava per i fumetti, che sono attributi, ma
       qui passano anche titolo, classe e id dei DOCUMENTI SALVATI, cioè nomi di
       mappe e di nodi (vault passati fra colleghi) messi come TESTO. Un titolo
       `<img src=x onerror=…>` era codice all'apertura di «Documenti salvati», con
       `window.electronAPI` in mano (25/9/2026). Ora i cinque caratteri, sempre:
       il nucleo (mappai-html-sicuro.js) o, se manca, lo stesso escape qui. */
    function esc(s) {
        if (window.MappAIHtmlSicuro) return window.MappAIHtmlSicuro.esc(s || '');
        return String(s || '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
    }

    // titolo con icona Lucide SVG (mai emoji — richiesta utente 11/7/26)
    function buildHubModal(icon, title, bodyHtml, maxWidth) {
        const overlay = document.createElement('div');
        /* velo e piano: MappAIVelo, sotto (0122 lotto 4b2; prima .45 senza sfumato a 9990 fisso) */
        overlay.style.cssText = 'position:fixed;inset:0;z-index:9990;' +
            'display:flex;align-items:center;justify-content:center;padding:18px;';
        overlay.innerHTML = `<div style="background:#f8fafc;border-radius:16px;box-shadow:0 25px 60px -12px rgba(0,0,0,.35);
            width:min(${maxWidth || 'var(--mm-l)'},94vw);max-height:88vh;overflow-y:auto;padding:20px 24px" role="dialog" aria-modal="true">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px">
                <div style="display:flex;align-items:center;gap:10px;font-weight:800;font-size:17px;color:var(--mm-testo, #404040)">
                    <i data-lucide="${icon}" style="width:22px;height:22px;color:#4f46e5;flex:0 0 auto"></i>${title}</div>
                <button type="button" class="hub-close" style="background:none;border:none;cursor:pointer;color:var(--mm-testo-3, #64748b);font-size:22px;line-height:1;padding:4px" aria-label="Chiudi">×</button>
            </div>
            ${bodyHtml}
        </div>`;
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
        overlay.querySelector('.hub-close').onclick = () => overlay.remove();
        document.body.appendChild(overlay);
        if (window.MappAIVelo) window.MappAIVelo.monta(overlay, () => overlay.remove());   /* 0122 lotto 4b2: velo, piano, sfondo bloccato ed Esc li fa MappAIVelo (mappai-velo.js) */
        if (window.safeCreateIcons) window.safeCreateIcons();
        return overlay;
    }

    const sectionHeader = (txt) =>
        `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--mm-testo-3, #64748b);margin:14px 0 8px">${txt}</div>`;

    // card pulita: icona + titolo; spiegazione SOLO nel tooltip hover.
    // ok=false → card spenta con motivo nel tooltip (niente attributo disabled:
    // gli elementi disabled non emettono eventi mouse → il tooltip non uscirebbe).
    function card(c) {
        const off = !c.ok;
        return `<button type="button" class="hub-card" aria-disabled="${off}" data-act="${c.key}" data-tip="${esc(off ? c.offTip : c.tip)}"
            style="display:flex;gap:10px;align-items:center;width:100%;text-align:left;cursor:${off ? 'default' : 'pointer'};${off ? 'opacity:.45' : ''}">
            <i data-lucide="${c.icon}" aria-hidden="true"></i>
            <span>${c.title}</span>
        </button>`;
    }

    function grid(cards) {
        return `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:10px">${cards.map(card).join('')}</div>`;
    }

    function wire(overlay, actions) {
        overlay.querySelectorAll('.hub-card').forEach(btn => {
            const act = actions[btn.dataset.act];
            if (!act || !act.ok) return;
            const scegli = modo => { hideTip(); overlay.remove(); return act.fn(modo); };
            if (act.key === 'pdf' && window.MappAINomePdf?.collega) window.MappAINomePdf.collega(btn, scegli);
            else btn.onclick = () => scegli();
        });
    }

    const t = (k, f) => (window.t ? window.t(k, f) : f);

    // Modalità JIGSAW studente: le funzioni docente (export/ricomponi/lacune)
    // e l'import JSON bulk NON devono comparire (prima li nascondeva
    // _syncStudentUI sui bottoni del menu; ora il gate vive qui).
    const jigsawStudentOn = () => ['1', 'true'].includes(localStorage.getItem('mappai_jigsaw_mode'));
    // Il set del lavoro a gruppi (JIGSAW, «Revisione lacune», meta-analisi) è
    // parcheggiato (ADR 0007): la sezione torna solo con `mappai_set_gruppi = '1'`.
    const setGruppiOn = () => !!(window.MappAISetGruppi && window.MappAISetGruppi.on());
    /* 0135, lotto 1: `mappai_catena_perche` spento salvo '1' — la regola è del core */
    const catenaAccesa = () => { try { const C = window.MappAIMaterialiAttesaCore; return !!(C && C.catenaAccesa && C.catenaAccesa(localStorage)); } catch (e) { return false; } };

    /* ── 🖨 Materiali di studio ────────────────────────────────────────────── */
    window.openStudyMaterialsModal = function () {
        const J = window.MappAIJigsaw;
        const offTip = t('hub_fn_missing', 'Funzione non disponibile in questa versione.');
        const defs = {
            pdf:      { icon: 'chevron-down',    ok: !!window.exportPDF,                 fn: modo => (window.exportPDFVista || window.exportPDF)(modo),
                        title: 'PDF', tip: t('tt_export_pdf', 'Esporta la mappa visibile in formato PDF (vettoriale).') },
            sheet:    { icon: 'scissors',        ok: !!window.openNodeLabelsPrintModal,  fn: () => window.openNodeLabelsPrintModal(),
                        title: t('ui_node_sheet_btn', 'Foglio nodi'),        tip: t('tt_node_sheet', 'Foglio stampabile con i nodi da ritagliare (forbici).') },
            synth:    { icon: 'sparkles',        ok: !!window.openBranchSynthesisModal,  fn: () => window.openBranchSynthesisModal(),
                        title: t('ui_branch_synth', 'Sintesi materiale'), tip: t('tt_branch_synthesis', 'Genera una sintesi narrativa con citazioni di un ramo.') },
            dossier:  { icon: 'files',           ok: !!window.openDossierPrintModal,     fn: () => window.openDossierPrintModal(),
                        title: t('sd_kind_dossier', 'Dossier'), tip: t('tt_print_dossier', 'Dossier PDF stampabile con i contenuti della mappa.') },
            timeline: { icon: 'gantt-chart',     ok: !!window.openTimelineGeneratorModal, fn: () => window.openTimelineGeneratorModal(),
                        title: t('ui_create_timeline', 'Crea Timeline'),     tip: t('tt_gen_timeline', 'Genera una timeline cronologica con l\'AI.') },
            causal:   { icon: 'route',           ok: !!(window.MappAICausal && window.MappAICausal.openDoc), fn: () => window.MappAICausal.openDoc(),
                        title: t('cc_doc_title', 'Catena dei perché'),       tip: t('cc_card_tip', 'Documento stampabile con i nessi causa-effetto della mappa (dai link e dalle descrizioni, zero AI) + modalità esercizio.') },
            jexport:  { icon: 'users',           ok: !!(J && J.openExportModal),    fn: () => J.openExportModal(),
                        title: t('ui_export_jigsaw', 'Esporta JIGSAW'),      tip: t('tt_jigsaw_export', 'Una copia per gruppo: editing sbloccato su un solo ramo, studio su tutta la mappa.') },
            jmerge:   { icon: 'git-merge',       ok: !!(J && J.openReconcileModal), fn: () => J.openReconcileModal(),
                        title: t('ui_reassemble_copies', 'Ricomponi copie'), tip: t('tt_jigsaw_merge', 'Ricompone le copie dei gruppi nel master: rami lavorati + ponti ratificati.') },
            jgap:     { icon: 'clipboard-check', ok: !!(J && J.openGapModal),       fn: () => J.openGapModal(),
                        title: t('ui_gap_review', 'Revisione lacune'),       tip: t('tt_jigsaw_compare', 'Confronta le copie col master: elenco lacune per la revisione privata.') },
            saved:    { icon: 'folder-clock',    ok: !!window.openSavedDocsModal,   fn: () => window.openSavedDocsModal(),
                        title: t('sd_card', 'Documenti salvati'), tip: t('sd_card_tip', 'Sintesi e dossier già generati: riaprili o condividili via QR senza rigenerare.') }
        };
        Object.keys(defs).forEach(k => { defs[k].key = k; defs[k].offTip = offTip; });
        const nDocs = window.MappAIStudyDocs ? window.MappAIStudyDocs.list().length : 0;
        if (nDocs) defs.saved.title = t('sd_card', 'Documenti salvati') + ' (' + nDocs + ')';
        let body =
            sectionHeader(t('mh_section_print', 'Stampati')) +
            grid([defs.pdf, defs.sheet, defs.synth, defs.dossier, defs.timeline].concat(catenaAccesa() ? [defs.causal] : [])) +
            sectionHeader(t('sd_section', 'Salvati')) +
            grid([defs.saved]);
        if (!jigsawStudentOn() && setGruppiOn()) {   // funzioni docente: nascoste sulle copie studente e col set parcheggiato
            body += sectionHeader(t('mh_section_jigsaw', 'JIGSAW — lavoro a gruppi')) +
                grid([defs.jexport, defs.jmerge, defs.jgap]);
        }
        const overlay = buildHubModal('printer', t('ui_materials_hub', 'Materiali di studio'), body, 'var(--mm-l)');
        wire(overlay, defs);
    };

    /* ── 🗂 Documenti salvati (tabella stile drawer progetti recenti) ────────── */
    window.openSavedDocsModal = function () {
        // dedup: chiudi un'eventuale istanza già aperta (re-render post-delete,
        // doppio click) → mai overlay impilati.
        document.querySelectorAll('[data-hub="saved-docs"]').forEach(el => el.remove());
        const docs = window.MappAIStudyDocs ? window.MappAIStudyDocs.list() : [];
        let body;
        if (!docs.length) {
            body = '<div style="color:var(--mm-testo-3, #64748b);font-size:13px;padding:10px 2px;line-height:1.6">' +
                esc(t('sd_empty', 'Nessun documento salvato. Genera una Sintesi o un Dossier: verranno archiviati qui e potrai riaprirli o condividerli via QR senza rigenerare.')) + '</div>';
        } else {
            const head = '<div class="sd-grid sd-head">' +
                '<span>' + esc(t('sd_col_kind', 'Tipo')) + '</span>' +
                '<span>' + esc(t('sd_col_title', 'Titolo')) + '</span>' +
                '<span>' + esc(t('sd_col_class', 'Classe')) + '</span>' +
                '<span>' + esc(t('sd_col_date', 'Data')) + '</span>' +
                '<span style="text-align:right">' + esc(t('sd_col_actions', 'Azioni')) + '</span></div>';
            const KIND_META = {
                synthesis: { icon: 'sparkles', label: t('sd_kind_synthesis', 'Sintesi') },
                dossier:   { icon: 'files',    label: t('sd_kind_dossier', 'Dossier') },
                nodesheet: { icon: 'scissors', label: t('lt_kind_nodesheet', 'Foglio nodi') },
                timeline:  { icon: 'gantt-chart', label: t('lt_kind_timeline', 'Timeline') },
                map:       { icon: 'file-text', label: t('sd_kind_map', 'Mappa PDF') },
                causal:    { icon: 'route', label: t('cc_doc_title', 'Catena dei perché') }
            };
            const rows = docs.map(d => {
                const meta = KIND_META[d.kind] || KIND_META.dossier;
                const icon = meta.icon;
                const kindLbl = meta.label;
                const dt = new Date(d.date).toLocaleDateString('it-CH', { day: '2-digit', month: 'short', year: 'numeric' });
                const cls = d.cls
                    ? '<span class="sd-class"><i data-lucide="graduation-cap" aria-hidden="true"></i>' + esc(window.MappAIAccesso?.nomeClasse?.(d.cls) ?? d.cls) + '</span>'
                    : '<span class="sd-class">—</span>';
                return '<div class="sd-grid sd-row">' +
                    '<span class="sd-kind"><i data-lucide="' + icon + '" aria-hidden="true"></i>' + esc(kindLbl) + '</span>' +
                    '<span class="sd-title" title="' + esc(d.title) + '">' + esc(d.title) + '</span>' +
                    cls +
                    '<span class="sd-date">' + esc(dt) + '</span>' +
                    '<span class="sd-actions">' +
                        '<button type="button" class="sd-open" data-id="' + esc(d.id) + '" data-tip="' + esc(t('sd_open', 'Riapri il documento')) + '" aria-label="' + esc(t('sd_open', 'Riapri')) + '"><i data-lucide="external-link" aria-hidden="true"></i></button>' +
                        '<button type="button" class="sd-qr" data-id="' + esc(d.id) + '" data-tip="' + esc(t('sd_qr', 'Condividi via QR')) + '" aria-label="' + esc(t('sd_qr', 'QR')) + '"><i data-lucide="qr-code" aria-hidden="true"></i></button>' +
                        '<button type="button" class="sd-del" data-id="' + esc(d.id) + '" data-tip="' + esc(t('sd_delete', 'Elimina dall\'archivio')) + '" aria-label="' + esc(t('sd_delete', 'Elimina')) + '"><i data-lucide="trash-2" aria-hidden="true"></i></button>' +
                    '</span></div>';
            }).join('');
            body = '<div class="sd-list">' + head + rows + '</div>';
        }
        const overlay = buildHubModal('folder-clock', t('sd_title', 'Documenti salvati'), body, 'var(--mm-l)');
        overlay.setAttribute('data-hub', 'saved-docs');

        overlay.querySelectorAll('.sd-open').forEach(b => b.onclick = () => {
            hideTip();
            const rec = window.MappAIStudyDocs.get(b.dataset.id);
            if (!rec) { window.showToast && window.showToast(t('sd_missing', 'Documento non disponibile'), 'error'); return; }
            if (rec.pdf) { (window._apriPdfInFinestra ? window._apriPdfInFinestra(rec.pdf) : window.open(rec.pdf, '_blank')); return; } // Foglio nodi (PDF)
            if (!rec.html) { window.showToast && window.showToast(t('sd_missing', 'Documento non disponibile'), 'error'); return; }
            window.MappAIStudyExport.openPrintable(rec.html, { successMsg: t('sd_reopened', '✓ Documento riaperto') });
        });
        overlay.querySelectorAll('.sd-qr').forEach(b => b.onclick = () => {
            hideTip();
            const rec = window.MappAIStudyDocs.get(b.dataset.id);
            if (!rec || !rec.html) { window.showToast && window.showToast(rec && rec.pdf ? t('sd_pdf_no_qr', 'Il Foglio nodi (PDF) non è condivisibile via QR.') : t('sd_missing', 'Documento non disponibile'), 'warning'); return; }
            if (!(window.MappAILive && window.MappAILive.shareDocQr)) { window.showToast && window.showToast(t('lv_electron', 'MappAI Live richiede l\'app desktop.'), 'warning'); return; }
            const fname = String(rec.title || 'documento').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'documento';
            window.MappAILive.shareDocQr(fname + '.html', rec.html);
        });
        overlay.querySelectorAll('.sd-del').forEach(b => b.onclick = () => {
            hideTip();
            const rec = window.MappAIStudyDocs.get(b.dataset.id);
            window.showConfirm(
                t('sd_del_title', 'Elimina documento'),
                t('sd_del_msg', 'Rimuovere «') + (rec ? rec.title : '') + t('sd_del_msg2', '» dall\'archivio? La mappa non viene toccata.'),
                () => { window.MappAIStudyDocs.remove(b.dataset.id); overlay.remove(); window.openSavedDocsModal(); }
            );
        });
    };

    /* 0124 (ADR 0025): qui c'era il «Graph manager» (Esporta nel Vault, Importa dal Vault, Importa JSON, Esporta
       Appunti). Giacomo, 24/10: «il Graph manager sparisce del tutto (voce e finestra); «Importa vault» resta solo
       in CREA. «Apri JSON» di CREA resta.» */

    console.log('[MappAIMenuHubs] hub Materiali di studio + tooltip caricati');
})();
