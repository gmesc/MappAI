// ══════════════════════════════════════════════════════════════════════════
// MappAI — EDITOR DOCUMENTI (modalità «Documenti» del tab ELABORA)
// ══════════════════════════════════════════════════════════════════════════
//
// ELABORA lavora sulla FONTE (modalità «Fonte»). Qui lavora sugli OUTPUT già
// generati: quiz (V/F, scelta multipla, domande proprie), flashcard e sintesi.
//
// Principio: si edita la SORGENTE (gli item del set di studio, i blocchi della
// sintesi) e la resa resta quella dei builder di stampa esistenti — l'editor
// mostra il FOGLIO, non una sua imitazione: stesse misure, stessi colori,
// stessa gerarchia tipografica di buildQuizSetHtml / _buildSynthesisPrintHtml.
// Così quello che il docente vede a schermo è quello che esce dalla stampante.
//
// Dipendenze: mappai-docedit-core.js (modello puro, undo, sanitizzazione),
// mappai-quiz-print.js (builder foglio), mappai-branch-synthesis.js (sintesi),
// mappai-print-dossier.js (foglio flashcard PDF), mappai-study-export-core.js
// (archivio documenti). Caricato DOPO mappai-elabora.js.
//
// Font: le DIMENSIONI non sono modificabili — dipendono dal tipo di campo
// (titolo / testo / note), come nel foglio stampato. Il docente può cambiare
// solo corsivo, grassetto, sottolineato e colore.
(function () {
    'use strict';

    function _appState() {
        try { return (typeof appState !== 'undefined') ? appState : window.appState; }
        catch (e) { return window.appState; }
    }
    function t(k, f) { return window.t ? window.t(k, f) : f; }
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function DE() { return window.MappAIDocEdit; }
    function toast(msg, kind) { if (window.showToast) window.showToast(msg, kind || 'info'); }

    // ── stato di modulo ─────────────────────────────────────────────────────
    let _view = 'list';        // 'list' | 'doc'
    let _kind = null;          // 'quiz' | 'flashcards' | 'synthesis' | 'nodesheet' | 'causal'
    let _doc = null;           // documento editabile corrente (quiz/flashcard)
    let _srcSet = null;        // set di studio di provenienza (per il round-trip)
    let _syn = null;           // { data, blocks:[{tag,html}], base:[…], archiveId }
    let _sheet = null;         // foglio nodi: { fmt, bg, depth, cards:[…], excluded:[…] }
    let _cc = null;            // catena dei perché: { sections:[{kind,label,rows:[…]}] }
    let _nsMenu = -1;          // card con il menu «+ contenuto» aperto (-1 = nessuno)
    // Sintesi: quale menu dei tipi è aperto. i = «cambia il tipo del blocco i»;
    // -100 - i = «aggiungi un blocco sotto il blocco i». -1 = nessuno.
    let _bMenu = -1;
    let _hist = null;          // cronologia annulla (core)
    let _dirty = false;
    const _flashFmt = '2x2v';   // unico formato del foglio flashcard
    /* 0128, allargamento 10: «1 faccia» (pieghevole) o «2 facce» (fronte/retro) decide anche l'anteprima dell'editor;
       la ricorda il computer del docente, e la finestra «Foglio flashcard» parte da lì */
    let _flashBack = (function () { try { const v = localStorage.getItem('mappai_flash_facce'); return v === '2' || v === 'a6'; } catch (e) { return false; } })();
    /* 0133 (D3, Giacomo, 27/10: «si aggiunge come terza voce»): «A6 piegata», domanda e risposta affiancate a una faccia.
       `_flashBack` resta vero anche qui — la domanda ha tutta la metà, quindi soglie, corpi e anteprima sono quelli del
       «2 facce» —, e `_flashA6` dice la forma al foglio, alla finestra «Foglio flashcard» e al nome del file (D2) */
    let _flashA6 = (function () { try { return localStorage.getItem('mappai_flash_facce') === 'a6'; } catch (e) { return false; } })();
    function _facceVal() { return _flashA6 ? 'a6' : (_flashBack ? '2' : '1'); }
    let _fcSporco = false;      // un campo di una carta è cambiato: lasciandolo, l'anteprima ricalcola i corpi
    let _flashLato = 'lungo';   // 0128: il lato su cui la stampante gira il foglio, per l'ordine del retro
    /* 0128, allargamento 12 (Giacomo, 27/10: dopo «PDF» l'anteprima mostrava il file di prima, o «file non trovato»):
       il file che questo documento ha appena scritto; l'uscita lo annuncia, e la console apre quello */
    let _ultimoScritto = null;
    let _ultimoSet = null;     // 0128, allargamento 16: la copia del mazzo nata da «PDF» con un nome nuovo
    let _stylesInjected = false;
    let _mapKey = null;        // mappa da cui viene il documento aperto (vedi _currentMapKey)

    // Identità della mappa aperta: id di progetto + titolo. Serve a impedire che un
    // documento aperto su una mappa venga salvato dentro un'altra (in ELABORA si
    // cambia progetto senza uscire dal tab).
    function _currentMapKey() {
        const s = _appState();
        let pid = null;
        try { if (typeof StorageManager !== 'undefined') pid = StorageManager.currentProjectId || null; } catch (e) { }
        return (pid || '') + '|' + ((s && s.rootNodeLabel) || '');
    }
    function _sameMap() { return _mapKey === null || _mapKey === _currentMapKey(); }

    function _chatRef() {
        const s = _appState(), vault = window.MappAIChatMaterialiVault;
        if (s?.extractionMode !== 'materiali-chat' || !vault?.reviewRef) return null;
        const mid = _syn?.data?.fromVault ? 'disk:' + _syn.data.fromVault.relPath :
            _doc ? (_kind === 'openq' ? 'oq:' : 'set:') + _doc.id : '';
        const project = typeof StorageManager === 'undefined' ? null : StorageManager;
        return mid && vault.reviewRef(s.activeVaultPath, project?.currentProjectId, mid);
    }
    function _bancoChatButton() {
        if (!_chatRef()) return '';
        return '<button type="button" class="de-btn de-banco-trigger" data-banco-chat aria-controls="de-banco-slot" aria-expanded="false" title="' +
            esc(t('chb_title', 'Revisione dei materiali')) + '"><i data-lucide="list-checks"></i>' + esc(t('chb_banco', 'Revisione')) + '</button>';
    }
    let _bancoSession = null;
    const _chatField = '[contenteditable="true"],[data-oq]';
    function _chatBookmark(host, field) {
        const rowId = field.closest('[data-de-chat-id]')?.dataset.deChatId;
        if (!rowId || !host.contains(field)) return;
        const sel = window.getSelection();
        // Per una riapertura dopo «Applica» gli offset restano validi anche se
        // grassetti, nodi di testo e istanze dei campi sono stati ricostruiti.
        function end(node, offset) {
            const el = (node?.nodeType === 1 ? node : node?.parentElement)?.closest(_chatField);
            const id = el?.closest('[data-de-chat-id]')?.dataset.deChatId;
            if (!id || !host.contains(el)) return null;
            const r = document.createRange();
            r.selectNodeContents(el); r.setEnd(node, offset);
            return { id, field: el.dataset.f || el.dataset.oq || '', offset: r.toString().length };
        }
        host._deChatBookmark = { doc: _syn || _doc, rowId, field: field.dataset.f || field.dataset.oq || '',
            selection: sel?.rangeCount && field.contains(sel.focusNode) ? {
                anchor: end(sel.anchorNode, sel.anchorOffset), focus: end(sel.focusNode, sel.focusOffset),
                range: sel.getRangeAt(0).cloneRange(), backwards: !sel.isCollapsed && sel.anchorNode === sel.getRangeAt(0).endContainer && sel.anchorOffset === sel.getRangeAt(0).endOffset
            } : null };
    }
    function _restoreChatPlace(host, bookmark, row, scroll, oldIndex) {
        const rows = Array.from(host.querySelectorAll('[data-de-chat-id]'));
        const ids = [row?.id, ...(row?.blockIds || [])];
        const element = id => rows.find(el => el.dataset.deChatId === id);
        const field = (id, key) => Array.from(element(id)?.querySelectorAll(_chatField) || [])
            .find(el => (el.dataset.f || el.dataset.oq || '') === key);
        const original = bookmark && ids.includes(bookmark.rowId) && field(bookmark.rowId, bookmark.field);
        const surviving = rows.find(el => ids.includes(el.dataset.deChatId)) || rows[Math.min(oldIndex, rows.length - 1)];
        const target = original || surviving?.querySelector(_chatField);
        if (!target) { host.querySelector('[data-banco-chat]')?.focus({ preventScroll: true }); return; }
        target.focus({ preventScroll: true });
        const sel = window.getSelection(), saved = original && bookmark.selection;
        if (saved?.anchor && saved?.focus) {
            function point(end) {
                const el = field(end.id, end.field);
                if (!el) return null;
                let offset = end.offset;
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                    if (offset <= n.length) return [n, offset];
                    offset -= n.length;
                }
                return [el, el.childNodes.length];
            }
            const { range } = saved;
            if (target.contains(range.commonAncestorContainer) && range.startContainer.isConnected) {
                const start = [range.startContainer, range.startOffset], end = [range.endContainer, range.endOffset];
                sel.setBaseAndExtent(...(saved.backwards ? end : start), ...(saved.backwards ? start : end));
            } else {
                const a = point(saved.anchor), b = point(saved.focus);
                if (a && b) sel.setBaseAndExtent(...a, ...b);
            }
        }
        const wrap = host.querySelector('.de-sheet-wrap');
        if (original) wrap.scrollTo(scroll.x, scroll.y);
        // Il docente può aver raggiunto la testata scorrendo una sintesi lunga.
        // In quel caso il punto cui torna è il testo selezionato.
        const visible = wrap.getBoundingClientRect();
        const place = original && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : target.getBoundingClientRect();
        if (!original) target.scrollIntoView({ block: 'nearest' });
        else if (place.height && place.top < visible.top) wrap.scrollTop += place.top - visible.top - 8;
        else if (place.height && place.bottom > visible.bottom) wrap.scrollTop += place.bottom - visible.bottom + 8;
    }
    async function openChatBanco(ref, itemId, bookmark) {
        const current = _chatRef(), doc = _syn || _doc, host = _host();
        if (_view !== 'doc' || !_sameMap() || !host || !ref || !current ||
            !['documentId', 'projectId', 'vaultPath'].every(k => current[k] === ref[k])) return false;
        if (_bancoSession) return false;
        const slot = host.querySelector('#de-banco-slot'), sheet = host.querySelector('.de-sheet-wrap');
        if (!slot || !sheet) return false;
        const layout = slot.parentElement, trigger = host.querySelector('[data-banco-chat]'), bar = host.querySelector('.de-bar');
        const scroll = { x: sheet.scrollLeft, y: sheet.scrollTop };
        const fromVault = _syn?.data?.fromVault, session = { host, doc, ref };
        _bancoSession = session;
        host._deCloseBanco = _leaveChatBanco;
        trigger.setAttribute('aria-busy', 'true');
        const currentDoc = () => (_syn || _doc) === doc && _view === 'doc' && slot.isConnected &&
            _sameMap() && _appState()?.activeVaultPath === ref.vaultPath;
        const assertCurrent = () => _bancoSession === session && currentDoc() && !_dirty;
        function clean() {
            if (_bancoSession !== session) return;
            _bancoSession = null;
            delete host._deCloseBanco;
            slot.hidden = true;
            layout.classList.remove('de-banco-open');
            trigger.setAttribute('aria-expanded', 'false');
            trigger.removeAttribute('aria-busy');
            host.querySelectorAll('.de-banco-active').forEach(el => el.classList.remove('de-banco-active'));
        }
        session.cancel = clean;
        function selectRow(row) {
            slot.hidden = false;
            layout.classList.add('de-banco-open');
            trigger.setAttribute('aria-expanded', 'true');
            trigger.removeAttribute('aria-busy');
            const ids = new Set([row.id, ...(row.blockIds || [])]);
            let first;
            host.querySelectorAll('[data-de-chat-id]').forEach((el, index) => {
                const match = ids.has(el.dataset.deChatId);
                el.classList.toggle('de-banco-active', match);
                if (match && !first) { first = el; session.index = index; }
            });
            if (first && session.rowId !== row.id) first.scrollIntoView({ block: 'nearest' });
            session.rowId = row.id;
        }
        async function returnToText({ changed, row, restore }) {
            clean();
            if (!currentDoc()) return;
            if (changed && !_dirty) {
                if (fromVault) {
                    const summary = _appState().db.chatSummaries.find(s => s.id === ref.documentId);
                    if (!await openSynthesisFromVault({ ...fromVault, title: summary?.title, mapName: _appState().rootNodeLabel,
                        assertCurrent: () => currentDoc() && !_dirty })) return;
                } else if (_kind === 'openq') openOpenQuestions(ref.documentId);
                else openSet(ref.documentId);
            }
            const now = _host();
            if (restore && now && _chatRef()?.documentId === ref.documentId) _restoreChatPlace(now, bookmark, row, scroll, session.index);
        }
        function setWriting(writing) {
            sheet.inert = writing;
            bar.inert = writing;
        }
        try {
            if (_dirty) await save();
            if (!assertCurrent()) return false;
            const opened = await window.MappAIReview.openChatMaterial(ref, itemId, { host: slot, selectRow, returnToText, setWriting, assertCurrent });
            if (!opened) clean();
            return opened;
        } finally {
            if (!slot.firstElementChild || !currentDoc()) clean();
        }
    }
    function _leaveChatBanco() {
        if (!_bancoSession) return;
        if (!window.MappAIReview?.closeChatMaterial?.({ restore: false })) _bancoSession.cancel();
    }
    function hostBancoChat(expected) {
        const session = _bancoSession;
        if (!session || _view !== 'doc' || !_sameMap() || session.doc !== (_syn || _doc)) return null;
        const ref = _chatRef();
        if (expected && !['projectId', 'vaultPath', 'documentId'].every(k => expected[k] === ref?.[k])) return null;
        return ref && ref.vaultPath === session.ref.vaultPath && ref.projectId === session.ref.projectId &&
            ref.documentId === session.ref.documentId ? session.host : null;
    }

    // ── DIMENSIONE DELL'ANTEPRIMA ───────────────────────────────────────────
    // Quanto è grande il foglio a schermo, deciso dal docente e ricordato PER
    // TIPO di documento: il foglio dei nodi si guarda da lontano (tante card
    // insieme), la sintesi da vicino (si legge). Un solo valore per tutti
    // avrebbe costretto a rimetterlo a mano a ogni cambio di documento.
    const ZOOM_KEY = 'mappai_doc_zoom_';
    function _zoom() {
        try {
            const raw = localStorage.getItem(ZOOM_KEY + (_kind || 'doc'));
            if (raw != null) return DE().nearestZoom(raw);
        } catch (e) { /* default */ }
        return 1;
    }
    function _saveZoom(v) { try { localStorage.setItem(ZOOM_KEY + (_kind || 'doc'), String(v)); } catch (e) { } }

    /** − / + sulla dimensione dell'anteprima. Non tocca il documento: niente undo, niente «da salvare». */
    function zoomStep(dir) {
        const next = DE().stepZoom(_zoom(), dir);
        _saveZoom(next);
        _paintZoom();
    }
    function zoomReset() { _saveZoom(1); _paintZoom(); }

    /** Il carattere di QUESTO documento. '' = torna a quello della Cabina.
     *  ⚠️ A differenza dello zoom, questo È una modifica del documento: si
     *  segna «da salvare» e finisce nella sorgente, perché è ciò che uscirà
     *  dalla stampante anche fra un mese. */
    /* Il carattere del documento APERTO, qualunque sia il suo genere.
       ⚠️ Ogni genere tiene il suo stato in una variabile diversa (`_doc` per
       quiz e domande aperte, `_syn` per la sintesi, `_sheet` per il foglio dei
       nodi, `_cc` per la catena): leggendo solo `_doc` — come faceva la prima
       stesura — il selettore si disegnava anche sulla SINTESI e non faceva
       niente. Un comando inerte è peggio di un comando assente. */
    function _fontCorrente() {
        if (_kind === 'synthesis') return (_syn && _syn.data && _syn.data.font) || '';
        if (_kind === 'nodesheet') return (_sheet && _sheet.font) || '';
        if (_kind === 'causal') return (_cc && _cc.font) || '';
        return (_doc && _doc.font) || '';
    }
    /* Il nome del carattere SCELTO per questo documento, come lo scrive il nome del file (« - TM Alt»); senza scelta
       `undefined`, e `buildFileName` mette quello dell'app. 0128, allargamento 14 (Giacomo, 27/10: «il nome del file a
       volte conserva il nome del font originale con cui è stato creato») */
    function _fontNomeFile() {
        const id = _fontCorrente();
        const FC = window.MappAIFontCore;
        try { return (id && FC && FC.valido && FC.valido(id)) ? FC.font(id).etichetta : undefined; } catch (e) { return undefined; }
    }
    function _scriviFontCorrente(val) {
        if (_kind === 'synthesis') { if (!_syn || !_syn.data) return false; _syn.data.font = val; return true; }
        if (_kind === 'nodesheet') { if (!_sheet) return false; _sheet.font = val; return true; }
        if (_kind === 'causal') { if (!_cc) return false; _cc.font = val; return true; }
        if (!_doc) return false;
        _doc.font = val; return true;
    }

    /** Accende o spegne una sezione generata della sintesi (catena · Note).
     *  È una modifica del DOCUMENTO — si segna «da salvare» e finisce nella
     *  sorgente — non un'opzione di stampa che vale per una volta sola. */
    function mostraSezione(campo, on) {
        if (_kind !== 'synthesis' || !_syn || !_syn.data) return;
        if (campo !== 'mostraCausale' && campo !== 'mostraNote') return;
        const val = !!on;
        if ((_syn.data[campo] !== false) === val) return;
        _syn.data[campo] = val;
        _dirty = true;
        render();
    }

    function setFont(id) {
        const C = window.MappAIFontCore;
        const val = (C && C.valido(id)) ? id : '';
        if (_fontCorrente() === val) return;
        if (!_scriviFontCorrente(val)) return;
        _dirty = true;
        render();
    }


    /** Applica la dimensione senza ridisegnare (un re-render sposterebbe il cursore). */
    function _paintZoom() {
        const host = _host(); if (!host) return;
        const z = _zoom();
        host.querySelectorAll('.de-sheet').forEach(function (el) { el.style.setProperty('--de-user', z); });
        aggiornaZoom(host.querySelector('#de-zoom-lbl'), z);
    }

    const COLOR_KEY = 'mappai_doc_colors';
    function _slots() {
        try {
            const raw = JSON.parse(localStorage.getItem(COLOR_KEY) || 'null');
            if (Array.isArray(raw) && raw.length) return raw.slice(0, DE().COLOR_SLOTS);
        } catch (e) { /* default */ }
        return DE().DEFAULT_SLOTS.slice();
    }
    function _saveSlots(arr) { try { localStorage.setItem(COLOR_KEY, JSON.stringify(arr)); } catch (e) { } }

    function _host() { return document.getElementById('elab-doc-host'); }

    // ── elenco documenti disponibili ────────────────────────────────────────
    function _sets() {
        const s = _appState();
        return ((s && s.db && s.db.studySets) || []).filter(x => x && Array.isArray(x.items) && x.items.length);
    }
    function _synthesisEntries() {
        const out = [];
        try {
            const cur = window.MappAIBranchSynthesis && window.MappAIBranchSynthesis.getData && window.MappAIBranchSynthesis.getData();
            if (cur) out.push({ id: 'current', title: cur.branchLabel || t('de_synth', 'Sintesi'), live: true });
        } catch (e) { /* nessuna sintesi in memoria */ }
        try {
            const s = _appState();
            const mapNow = (s && s.rootNodeLabel) || '';
            const docs = (window.MappAIStudyDocs && window.MappAIStudyDocs.list && window.MappAIStudyDocs.list()) || [];
            // `hasHtml`, non `html`: l'elenco dell'archivio porta i soli metadati
            // (il corpo si legge con get(id) all'apertura).
            docs.filter(d => d.kind === 'synthesis' && d.hasHtml !== false)
                .forEach(d => out.push({
                    id: d.id, title: d.title, date: d.date, mapName: d.mapName || '',
                    // Le sintesi di ALTRE mappe restano visibili — nasconderle
                    // sarebbe l'ennesimo elenco vuoto senza spiegazione — ma
                    // vanno in fondo e la riga dice a quale mappa appartengono.
                    other: !!(mapNow && d.mapName && d.mapName !== mapNow)
                }));
        } catch (e) { /* archivio vuoto */ }
        out.sort(function (a, b) { return (a.other ? 1 : 0) - (b.other ? 1 : 0); });
        return out;
    }

    /* ── «HO UN DOCUMENTO APERTO» ────────────────────────────────────────────
       Gemello di `mappai-doc-uscito`. L'editor si disegna SOLO dentro
       `#elab-doc-host`, che esiste quando la console ELABORA è in modalità
       documento: un'apertura che arriva da fuori (il percorso «Crea un
       documento → Quiz → Le scrivo io») caricava il documento in memoria e
       non mostrava NIENTE — l'utente vedeva l'elenco di prima e concludeva,
       giustamente, che il gesto non aveva funzionato.
       Annuncia l'EDITOR e non chi lo apre: è l'unico che sa di aver caricato
       qualcosa, e così ogni ingresso — anche quelli di domani — è coperto.
       La console ignora l'eco delle proprie aperture (è già in editing). */
    function _annunciaAperto(dettaglio) {
        try { document.dispatchEvent(new CustomEvent('mappai-doc-aperto', { detail: dettaglio || {} })); }
        catch (e) { /* un annuncio mancato non deve impedire l'apertura */ }
    }

    /* LA TIPOGRAFIA DEL MAZZO (0128, allargamento 18; Giacomo, 27/10: corpo, interlinea e «1 / 2 facce» — «Ogni mazzo i
       suoi»). Si salvano nel set (`set.tipografia = { corpo, interlinea, facce }`): aprendo un mazzo diventano la scelta
       in vigore — quella che leggono anteprima, soglie, stampa e PDF (`PL.corpo`, `PL.interlinea`, `_flashBack`) — e un
       passo li riscrive nel mazzo aperto, come una modifica da salvare. Un mazzo che non li ha parte dall'ultima scelta;
       una copia parte da quelli del mazzo da cui nasce. */
    function _tipoMazzoApplica(set) {
        const PL = window.MappAIPrintLayout, tp = set && set.tipografia;
        if (!PL || !tp) return;
        if (PL.setCorpo) PL.setCorpo(tp.corpo != null ? tp.corpo : null);
        if (PL.setInterlinea) PL.setInterlinea(tp.interlinea != null ? tp.interlinea : null);
        if (tp.facce === 1 || tp.facce === 2 || tp.facce === 'a6') {
            _flashBack = tp.facce !== 1;
            _flashA6 = tp.facce === 'a6';
            try { localStorage.setItem('mappai_flash_facce', _facceVal()); } catch (e) { }
        }
    }
    function _tipoMazzoCorrente() {
        const PL = window.MappAIPrintLayout;
        return { corpo: (PL && PL.corpo) ? PL.corpo() : null, interlinea: (PL && PL.interlinea) ? PL.interlinea() : null, facce: _flashA6 ? 'a6' : (_flashBack ? 2 : 1) };
    }
    function _tipoMazzoCambiato() {
        if (_kind !== 'flashcards' || !_doc) return;
        _doc.tipografia = _tipoMazzoCorrente();
        _dirty = true;
        _paintDirty();
    }

    // ── apertura documenti ──────────────────────────────────────────────────
    function openSet(setId) {
        const set = _sets().find(s => s.id === setId);
        if (!set) { toast(t('de_no_set', 'Set non trovato'), 'warning'); return; }
        _srcSet = set;
        _doc = DE().docFromSet(set);
        _kind = _doc.kind;
        if (_kind === 'flashcards') { _tipoMazzoApplica(set); _doc.tipografia = _tipoMazzoCorrente(); }
        _syn = null;
        _hist = DE().createHistory(20);
        _dirty = false;
        _mapKey = _currentMapKey();
        _view = 'doc';
        render();
        _annunciaAperto({ kind: _kind, setId: setId });
    }

    /* ══ DOMANDE APERTE — l'editor (11/8/26) ══════════════════════════════════
       La sorgente non è un set di studio (le domande aperte non ci entrano: il
       player pretende opzioni) ma la VOCE D'ARCHIVIO, cioè il foglio HTML che
       la pipeline salva con la sua sorgente incorporata. Da lì `setFromHtml`
       ricostruisce gli item — la stessa strada dei quiz cartacei di INSEGNA, e
       il motivo per cui in archivio va l'HTML e non il PDF.
       `docId` = id della voce in `MappAIStudyDocs`. */
    function openOpenQuestions(docId) {
        const state = _appState();
        if (state?.extractionMode === 'materiali-chat') {
            const set = state.db.chatOpenSheets.find(d => d.id === docId);
            return set ? _openQuestionSet(docId, set) : false;
        }
        const store = window.MappAIStudyDocs;
        const doc = store && store.get ? store.get(docId) : null;
        if (!doc || !doc.html) { toast(t('de_oq_no_src', 'Non trovo la sorgente di questo documento.'), 'warning'); return false; }
        const QP = window.MappAIQuizPrint;
        const set = QP && QP.setFromHtml ? QP.setFromHtml(doc.html) : null;
        if (!set || !Array.isArray(set.items) || !set.items.length) {
            /* un foglio senza sorgente incorporata è un documento che si può
               guardare e stampare, non correggere: dirlo è meglio che aprire un
               editor vuoto */
            toast(t('de_oq_no_items', 'Questo foglio non porta con sé le domande: si può stampare, ma non correggere qui.'), 'warning');
            return false;
        }
        return _openQuestionSet(docId, set, doc.title);
    }
    function _openQuestionSet(docId, set, title) {
        _srcSet = null;
        _openDocId = docId;
        _doc = {
            id: set.id || docId,
            title: set.title || title || t('de_oq', 'Domande aperte'),
            kind: 'openq',
            font: set.font || '',
            /* ⚠️ La FONTE ICONOGRAFICA viaggia col documento (20/8): se non la
               si riprende qui, il primo salvataggio dall'editor riscrive il
               foglio SENZA l'immagine — e il foglio di domande su una fonte
               diventa un foglio di domande su niente. */
            intro: set.intro || null,
            items: DE().normOpenItems(set.items)
        };
        _kind = 'openq';
        _syn = null; _sheet = null; _cc = null;
        _hist = DE().createHistory(20);
        _dirty = false;
        _mapKey = _currentMapKey();
        _view = 'doc';
        render();
        _annunciaAperto({ kind: 'openq', docId: docId });
        return true;
    }
    /* La voce d'archivio da cui il documento aperto viene, e su cui torna a
       scriversi: senza, un salvataggio creerebbe una seconda voce a ogni giro. */
    let _openDocId = null;

    /* Le macro-aree della mappa, per i chip delle domande aperte. Sono i rami
       veri (L1), non una lista scritta a mano: la domanda dichiara quali aree
       richiede, e quelle devono esistere nella mappa. */
    function _macroAree() {
        const s = _appState();
        const nodes = (s && s.db && s.db.nodes) || [];
        const isMM = s && s.extractionMode === 'mindmap';
        let rami = isMM ? nodes.filter(n => (n.level || 0) === 1) : nodes.filter(n => (n.level || 0) <= 1);
        const nomi = rami.map(n => String((window.cleanLabel ? window.cleanLabel(n.label) : n.label) || '').trim()).filter(Boolean);
        /* le aree già scritte nel documento restano scegliibili anche se la
           mappa nel frattempo è cambiata: toglierle dall'elenco farebbe sparire
           un chip che il foglio mostra */
        (_doc && _doc.items || []).forEach(it => (it.areas || []).forEach(a => {
            if (a && !nomi.some(n => n.toLowerCase() === String(a).toLowerCase())) nomi.push(a);
        }));
        return nomi;
    }

    // Dal foglio completo di una sintesi si recupera il solo CORPO (.bs-body):
    // header, citazioni e lettore audio restano quelli del builder, che li
    // ricostruisce al salvataggio. Una regex sola per l'archivio e per il file
    // del vault: sono lo stesso documento, scritto dallo stesso builder — due
    // copie divergerebbero al primo ritocco alla struttura del foglio.
    function _synthesisBody(html) {
        const src = String(html || '');
        const m = /<div class="bs-body">([\s\S]*?)<\/div>\s*(?:<div class="bs-footer|<script|<\/body)/i.exec(src);
        return m ? m[1] : src;
    }

    /* Voce naturale già incorporata nel file (data-URI) + cue map del karaoke.
       ⚠️ Vanno raccolte e ridate al builder al salvataggio: `blocksFromHtml`
       conosce solo h3/h4/p/li/blockquote e i `<div>`, quindi un `<audio>` non
       diventa un blocco — riscrivere il file senza recuperarlo qui vorrebbe dire
       cancellare la voce naturale a chi ha solo corretto un refuso.
       (Il file della pipeline non ne ha: `buildHtml(data)` è chiamato senza opts
       e l'MP3 sta accanto come file separato. Questo copre gli altri.) */
    function _embeddedAudio(html) {
        const src = String(html || '');
        const a = /<audio[^>]*id="ap-audio"[^>]*>[\s\S]*?<source[^>]*src="([^"]*)"[^>]*type="([^"]*)"/i.exec(src);
        if (!a) return null;
        let cues = null;
        const c = /<script[^>]*id="ap-cues"[^>]*>([\s\S]*?)<\/script>/i.exec(src);
        if (c) { try { cues = JSON.parse(c[1]); } catch (e) { cues = null; } }
        return { audioDataUri: a[1], audioMime: a[2] || 'audio/wav', cues: cues };
    }

    // ⚠️ `read-vault-file` ritorna SEMPRE base64 (è nato per i PDF): il testo va
    // decodificato con `TextDecoder`, perché `atob` da solo rende BYTE e non
    // caratteri UTF-8 — «Elettricità» diventerebbe «ElettricitÃ ». Stessa cura
    // già presa in mappai-elabora.js (_testoDaBase64).
    function _textFromBase64(b64) {
        try {
            const bin = atob(String(b64 || ''));
            const buf = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
            return new TextDecoder('utf-8').decode(buf);
        } catch (e) { return ''; }
    }

    function openSynthesis(id, { bozzaVuota = false } = {}) {
        const BS = window.MappAIBranchSynthesis;
        let data = null, html = '', archiveId = null, archiveTitle = null;
        if (id === 'current' && BS && BS.getData) {
            data = BS.getData();
            html = (BS.bodyHtml && BS.bodyHtml(data)) || '';
        } else if (window.MappAIStudyDocs) {
            const rec = window.MappAIStudyDocs.get(id);
            if (rec && rec.html) {
                archiveId = rec.id; archiveTitle = rec.title;
                html = _synthesisBody(rec.html);
                data = { branchLabel: rec.title, mapName: rec.mapName, rawText: '', archived: true };
            }
        }
        if (!data) { toast(t('de_no_synth', 'Nessuna sintesi disponibile: generane una dal menu «Materiali di studio».'), 'warning'); return; }
        const blocks = DE().blocksFromHtml(html);
        if (!blocks.length && bozzaVuota) blocks.push({ tag: 'p', html: '' });
        if (!blocks.length) { toast(t('de_synth_empty', 'La sintesi non contiene testo editabile.'), 'warning'); return; }
        _syn = {
            data: data, blocks: blocks, base: JSON.parse(JSON.stringify(blocks)),
            archiveId: archiveId, archiveTitle: archiveTitle, id: id
        };
        _kind = 'synthesis'; _doc = null; _srcSet = null;
        _bMenu = -1;
        _hist = DE().createHistory(20);
        _dirty = false;
        _mapKey = _currentMapKey();
        _view = 'doc';
        render();
        /* 🐛 17/8: le DUE aperture della sintesi erano le sole a non annunciarsi.
           L'annuncio era stato messo il 13/8 su quiz, domande aperte, foglio dei
           nodi e catena, e il commento sopra dichiara «ogni ingresso, anche
           quelli di domani»: queste due erano rimaste indietro. Conseguenza —
           una sintesi aperta da fuori dalla console (dal percorso «Crea un
           documento», o dopo averla appena generata) caricava tutto in memoria e
           non disegnava NIENTE, perché `#elab-doc-host` non esiste finché la
           console non è in modalità documento. Lo stesso sintomo dei quiz. */
        _annunciaAperto({ kind: 'synthesis', synId: id });
    }

    /* Sintesi aperta dal FILE che sta nel vault — non dalla memoria di sessione.
       È il caso normale, non un ripiego: il nome «Sintesi -VERDE.html» lo scrive
       solo la pipeline dei materiali, che gira in silenzio (`runWholeMap({silent:
       true})`) e quindi non passa mai dal modale dove la sintesi verrebbe
       archiviata. Nessun record in MappAIStudyDocs, e `_lastSynthesis` è memoria
       di sessione che nessuno persiste: riaperto il progetto è `null`. Il file su
       disco, invece, c'è sempre — ed è la fonte di verità (decisione del 9/8).

       opts = { vaultPath, relPath, title, mapName }
       → Promise<boolean>: true = documento caricato (chi chiama può ridisegnare);
         false = ha rinunciato, e l'utente è GIÀ stato avvisato. Non lancia mai. */
    async function openSynthesisFromVault(opts) {
        const o = opts || {};
        const vaultPath = o.vaultPath, relPath = o.relPath;
        if (!vaultPath || !relPath) {
            toast(t('de_vault_doc_ko', 'Non riesco a leggere questo documento dalla cartella della mappa.'), 'warning');
            return false;
        }
        /* ⚠️ LA COPIA CON LA VOCE NON SI APRE QUI (10/8/26). È un prodotto
           finito: porta l'MP3 dentro (~8 MB) e serve a essere consegnata, non
           corretta. Aprendola, `_saveSynthesisFile` la riscriverebbe sopra sé
           stessa e la renderebbe editabile di fatto — con l'audio conservato o
           lasciato cadere a seconda di quanto è stato toccato il testo.
           La guardia sta QUI e non solo in chi apre: la console di ELABORA già
           non la elenca, ma questa funzione è esportata e chiunque può
           chiamarla. La difesa va dove accade il danno. */
        if (/(^|\/)Sintesi-voce\b/i.test(String(relPath))) {
            toast(t('de_voce_non_editabile', 'Questa è la copia con la voce, da consegnare: si corregge la sintesi normale e poi si rigenera la voce.'), 'warning');
            return false;
        }
        const api = window.electronAPI;
        if (!api || !api.readVaultFile) { toast(t('de_need_app', 'Richiede l\'app desktop.'), 'warning'); return false; }

        let html = '';
        try {
            const res = await api.readVaultFile({ vaultPath: vaultPath, relPath: relPath });
            if (!res || !res.ok || !res.base64) {
                toast(t('de_vault_doc_ko', 'Non riesco a leggere questo documento dalla cartella della mappa.') +
                    (res && res.error ? ' (' + res.error + ')' : ''), 'error');
                return false;
            }
            html = _textFromBase64(res.base64);
        } catch (e) {
            toast(t('de_vault_doc_ko', 'Non riesco a leggere questo documento dalla cartella della mappa.') + ' (' + e.message + ')', 'error');
            return false;
        }

        if (o.assertCurrent && !o.assertCurrent()) return false;
        const blocks = html ? DE().blocksFromHtml(_synthesisBody(html)) : [];
        if (!blocks.length) {
            const primo = window.MappAIChatMaterialiVault?.paragrafoIniziale?.(html, relPath);
            if (primo) blocks.push(primo);
        }
        if (!blocks.length) { toast(t('de_synth_empty', 'La sintesi non contiene testo editabile.'), 'warning'); return false; }

        const data = {
            branchLabel: o.title || relPath.split('/').pop().replace(/\.html?$/i, ''),
            mapName: o.mapName || '',
            rawText: '',
            /* Il perno del salvataggio: da QUALE file viene questo documento.
               Senza, «Salva» dovrebbe inventarsi un nome — ed è così che nascono
               le seconde copie divergenti nella stessa cartella. */
            fromVault: { vaultPath: vaultPath, relPath: relPath }
        };
        _syn = {
            data: data, blocks: blocks, base: JSON.parse(JSON.stringify(blocks)),
            archiveId: null, archiveTitle: null, id: relPath,
            vaultAudio: _embeddedAudio(html)
        };
        _kind = 'synthesis'; _doc = null; _srcSet = null;
        _bMenu = -1;
        _hist = DE().createHistory(20);
        _dirty = false;
        _mapKey = _currentMapKey();
        _view = 'doc';
        render();
        /* Come `openSynthesis`: senza annuncio, una sintesi aperta dal vault da
           fuori dalla console non trova `#elab-doc-host` e non si vede. */
        _annunciaAperto({ kind: 'synthesis', dalVault: relPath });
        return true;
    }

    // ── FOGLIO DEI NODI ─────────────────────────────────────────────────────
    // Una card per nodo, ognuna col PROPRIO tipo di contenuto (solo titolo ·
    // titolo + spazio da scrivere · titolo + parole chiave · titolo + descrizione).
    // Il foglio storico applicava lo stesso tipo a tutte le card: qui il docente
    // lo decide card per card, e quello che vede è la card che esce dalla
    // stampante (stesse proporzioni, stesse soglie di testo).
    function NS() { return window.MappAINodeSheet; }

    /** Nodi della mappa fino alla profondità scelta, già ripuliti per la stampa. */
    function _sheetNodes(depth) {
        const s = _appState();
        const all = (s && s.db && s.db.nodes) || [];
        const max = (depth == null || depth === 'all') ? null : parseInt(depth, 10);
        return all
            .filter(n => (max == null || isNaN(max)) ? true : (n.level || 0) <= max)
            .map(n => ({
                id: n.id,
                label: (window.cleanLabel ? window.cleanLabel(n.label) : String(n.label || '')),
                desc: String(n.desc || n.content || '').trim()
            }));
    }
    /** Livello massimo presente nella mappa (per il selettore di profondità). */
    function _maxLevel() {
        const s = _appState();
        return ((s && s.db && s.db.nodes) || []).reduce((m, n) => Math.max(m, n.level || 0), 0);
    }
    function _nodeById(id) {
        const s = _appState();
        return ((s && s.db && s.db.nodes) || []).find(n => n.id === id) || null;
    }

    /* ── QUALE COPIA SI STA CORREGGENDO (11/8/26) ────────────────────────────
       Foglio dei nodi e catena vivono DENTRO il progetto, e finora ce n'era uno
       solo per mappa. Col clone ce ne può essere più d'uno: `_clone` dice quale
       — '' è l'originale, dov'era. Dove leggere e dove riscrivere lo sa
       `mappai-clona-core.js`, una regola sola per tutti e due i generi. */
    let _clone = '';
    function _CLN() { return (typeof window !== 'undefined' && window.MappAIClona) || null; }
    function _leggiDoc(db, campo) {
        const C = _CLN();
        return C ? C.leggiDoc(db, campo, _clone) : (db && db[campo]) || null;
    }
    function _scriviDoc(db, campo, valore) {
        const C = _CLN();
        if (C) { C.scriviDoc(db, campo, _clone, valore); return; }
        db[campo] = valore;                     /* senza il core: comportamento storico */
    }

    function openNodeSheet(clone) {
        _clone = (_CLN() ? _CLN().pulisci(clone) : (clone || ''));
        if (!NS()) { toast(t('de_ns_no_core', 'Modulo del foglio nodi non caricato.'), 'error'); return; }
        const s = _appState();
        if (!((s && s.db && s.db.nodes) || []).length) { toast(t('de_ns_no_nodes', 'Questa mappa non ha nodi.'), 'warning'); return; }
        const saved = _leggiDoc(s.db, 'nodeSheet');
        let doc;
        if (saved && Array.isArray(saved.cards) && saved.cards.length) {
            doc = NS().normDoc(saved);
            doc.font = saved.font || '';
            doc.excluded = Array.isArray(saved.excluded) ? saved.excluded.slice() : [];
            // La mappa può essere cambiata dopo l'ultimo salvataggio: i nodi nuovi
            // entrano col solo titolo, quelli spariti escono. I testi rivisti dal
            // docente restano com'erano.
            const sync = NS().syncCards(doc.cards, _sheetNodes(doc.depth), { exclude: doc.excluded });
            doc.cards = sync.cards;
            if (sync.added || sync.removed) {
                toast(t('de_ns_synced', 'Foglio riallineato alla mappa: {a} card nuove, {r} rimosse.')
                    .replace('{a}', sync.added).replace('{r}', sync.removed), 'info');
            }
        } else {
            /* 0102 (Giacomo, 15/10): un foglio nuovo parte da «Titolo + descrizione» */
            const nodiNuovi = _sheetNodes('all'), descs = {};
            nodiNuovi.forEach(n => { descs[n.id] = String(n.desc || n.content || '').trim(); });
            doc = NS().docFromNodes(nodiNuovi, {
                fmt: '2x2', layout: 'card', depth: 'all', descs,
                title: (s && s.rootNodeLabel) || ''
            });
            doc.excluded = [];
        }
        _sheet = doc;
        _kind = 'nodesheet'; _doc = null; _syn = null; _srcSet = null;
        _hist = DE().createHistory(20);
        _dirty = false;
        _nsMenu = -1;
        _mapKey = _currentMapKey();
        _view = 'doc';
        render();
        _annunciaAperto({ kind: 'nodesheet', dallaMappa: 'nodesheet', clone: _clone || '' });
    }

    function _nsSnapshot(label) {
        if (!_hist) return;
        _hist.push({ cards: _sheet.cards, fmt: _sheet.fmt, bg: _sheet.bg, depth: _sheet.depth, excluded: _sheet.excluded }, label);
    }

    // ── CATENA DEI PERCHÉ ───────────────────────────────────────────────────
    // I nessi si estraggono dalla mappa in modo deterministico, quindi grezzo:
    // qui il docente li sistema. La revisione vive nel PROGETTO (come il foglio
    // dei nodi), non nell'archivio: l'archivio tiene documenti già resi, e
    // rileggere le righe da un HTML stampato sarebbe fragile.
    function CC() { return window.MappAICausalCore; }
    function CCU() { return window.MappAICausal; }

    function openCausal(clone) {
        _clone = (_CLN() ? _CLN().pulisci(clone) : (clone || ''));
        if (!CC() || !CCU()) { toast(t('de_cc_no_core', 'Modulo della catena dei perché non caricato.'), 'error'); return; }
        const s = _appState();
        const saved = _leggiDoc(s && s.db, 'causalDoc');
        let doc = null;
        if (saved && CC().countRows(saved)) {
            doc = CC().normDoc(saved);
            doc.font = saved.font || '';
        } else {
            const chains = CCU().buildForCurrentMap();
            if (!chains || !chains.total) {
                toast(t('cc_empty', 'Nessun nesso causa-effetto trovato: servono verbi significativi sui link o connettivi (perché, quindi…) nelle descrizioni.'), 'warning');
                return;
            }
            doc = CC().docFromChains(chains, {
                root: t('cc_general', 'In generale'),
                cross: t('cc_cross', 'Ponti tra i rami')
            });
        }
        _cc = doc;
        _kind = 'causal'; _doc = null; _syn = null; _sheet = null; _srcSet = null;
        _hist = DE().createHistory(20);
        _dirty = false;
        _mapKey = _currentMapKey();
        _view = 'doc';
        render();
        _annunciaAperto({ kind: 'causal', dallaMappa: 'causal', clone: _clone || '' });
    }

    function _ccSnapshot(label) { if (_hist) _hist.push({ cc: _cc }, label); }
    function _ccTouch() { _dirty = true; _paintDirty(); }

    /** Riga → campo. Chiamata dall'input: nessun re-render, il cursore resta dov'è. */
    function _commitCc(el) {
        const si = parseInt(el.getAttribute('data-si'), 10);
        const ri = parseInt(el.getAttribute('data-ri'), 10);
        const f = el.getAttribute('data-cc');
        if (isNaN(si) || isNaN(ri) || !f || !_cc) return;
        _cc = CC().setRowField(_cc, si, ri, f, el.innerText.replace(/\n+/g, ' '));
        _ccTouch();
    }
    function ccFamily(si, ri, fam) {
        _ccSnapshot(t('de_cc_op_fam', 'famiglia del nesso'));
        _cc = CC().setRowField(_cc, si, ri, 'family', fam);
        _ccTouch(); render();
    }
    /** Causa ⇄ contrasto: cambia la freccia e il significato della riga. */
    function ccType(si, ri) {
        const cur = _cc.sections[si] && _cc.sections[si].rows[ri];
        if (!cur) return;
        _ccSnapshot(t('de_cc_op_type', 'tipo di nesso'));
        _cc = CC().setRowField(_cc, si, ri, 'type', cur.type === 'contrast' ? 'cause' : 'contrast');
        _ccTouch(); render();
    }
    function ccAdd(si, ri) {
        _ccSnapshot(t('de_cc_op_add', 'aggiungi nesso'));
        _cc = CC().insertRow(_cc, si, ri);
        _ccTouch(); render();
    }
    function ccDel(si, ri) {
        _ccSnapshot(t('de_cc_op_del', 'elimina nesso'));
        _cc = CC().removeRow(_cc, si, ri);
        _ccTouch(); render();
    }
    function ccMove(si, ri, dir) {
        _ccSnapshot(t('de_cc_op_move', 'sposta nesso'));
        _cc = CC().moveRow(_cc, si, ri, dir);
        _ccTouch(); render();
    }

    function _ccChains() { return CC().chainsFromDoc(_cc); }
    function _ccHtml() { return CCU().buildDocHtml(_ccChains(), CCU().mapName(), _fontCorrente()); }

    async function _saveCausal() {
        const s = _appState();
        if (!_sameMap()) {
            toast(t('de_map_changed', 'La mappa aperta è cambiata: questo documento appartiene a un\'altra mappa e non viene salvato. Riaprilo dalla mappa giusta.'), 'error');
            return;
        }
        /* ⚠️ 13/8: salvare NON contesta più i campi vuoti. Un documento su cui
           si lavora per giorni è incompleto quasi sempre, e la domanda aveva
           una risposta sola. I problemi si contestano dove il documento esce:
           «Stampa» e «Crea PDF» (`_problemiAccettati`). */
        const out = CC().normDoc(_cc);
        out.font = _cc.font || '';
        if (!CC().countRows(out)) {
            // Documento svuotato: senza questa guardia il salvataggio lascerebbe
            // `causalDoc` vuoto e stampa e PDF tornerebbero all'estrazione grezza
            // senza dirlo (chainsForOutput ripiega sulla mappa).
            toast(t('de_cc_empty_doc', 'La catena non ha più nessi: aggiungine almeno uno prima di salvare.'), 'warning');
            return;
        }
        _cc = out;
        _scriviDoc(s.db, 'causalDoc', out);
        try { if (typeof StorageManager !== 'undefined' && StorageManager.saveCurrentProject) StorageManager.saveCurrentProject(); } catch (e) { }
        // L'archivio tiene la versione RESA: INSEGNA e «Documenti salvati» la
        // riaprono senza passare dall'editor.
        try {
            if (window.MappAIStudyDocs && window.MappAIStudyDocs.save) {
                window.MappAIStudyDocs.save({
                    kind: 'causal', title: t('cc_doc_title', 'Catena dei perché'),
                    mapName: CCU().mapName(), html: _ccHtml()
                });
            }
        } catch (e) { console.warn('[DocEditor] archivio catena:', e); }
        _dirty = false; _paintDirty();
        toast(t('de_cc_saved', '✓ Catena salvata — {n} nessi, validi per stampa, PDF e vault').replace('{n}', CC().countRows(out)), 'success');
        render();
    }

    function nsSetFmt(v) {
        _nsSnapshot(t('de_ns_op_fmt', 'formato foglio'));
        const before = _sheet.cards;
        const next = NS().setFmt(_sheet, v);
        _sheet.fmt = next.fmt;
        _sheet.cards = next.cards;
        // 3×4: card troppo piccola per un contenuto sotto il titolo → il tipo
        // torna «solo titolo». Lo diciamo, invece di farlo di nascosto.
        const lost = before.filter(c => c.layout !== 'title').length;
        if (!NS().allowsContent(_sheet.fmt) && lost) {
            toast(t('de_ns_fmt_reset', 'Con 3 × 4 entra solo il titolo: {n} card hanno perso il contenuto sotto (torna a 2 × 2 per riaverlo).').replace('{n}', lost), 'warning');
        }
        _dirty = true; _nsMenu = -1; render();
    }
    function nsSetBg(v) {
        _sheet.bg = (v === 'grid') ? 'grid' : 'none';
        _dirty = true; render();
    }
    function nsSetDepth(v) {
        _nsSnapshot(t('de_ns_op_depth', 'profondità del foglio'));
        _sheet.depth = (v === 'all') ? 'all' : parseInt(v, 10);
        const sync = NS().syncCards(_sheet.cards, _sheetNodes(_sheet.depth), { exclude: _sheet.excluded });
        _sheet.cards = sync.cards;
        _dirty = true; _nsMenu = -1; render();
    }

    /** Menu «+ contenuto» di una card (apri/chiudi). */
    function nsMenu(i) {
        if (!NS().allowsContent(_sheet.fmt)) {
            toast(t('de_ns_only_title', 'Con il formato 3 × 4 nella card entra solo il titolo.'), 'info');
            return;
        }
        _nsMenu = (_nsMenu === i) ? -1 : i;
        render();
    }

    /**
     * Dà (o toglie) un contenuto alla card. Passando da «solo titolo» a
     * qualunque altro tipo il titolo smette di essere centrato e sale in alto:
     * lo fa la resa, qui cambia solo il tipo di contenuto. I campi vuoti vengono
     * riempiti con quello che la mappa già sa (figli del nodo → parole chiave,
     * descrizione del nodo → testo della scheda); se la mappa non ha nulla, la
     * card resta vuota e la si scrive a mano.
     */
    function nsSetLayout(i, layout) {
        _nsSnapshot(t('de_ns_op_layout', 'contenuto della card'));
        const card = _sheet.cards[i] || {};
        const node = _nodeById(card.id);
        const prefill = {};
        if (layout === 'keywords' && node && typeof window._fallbackKeywords === 'function') {
            try { prefill.keywords = window._fallbackKeywords(node) || []; } catch (e) { /* niente prefill */ }
        }
        if (layout === 'card' && node) prefill.desc = String(node.desc || node.content || '').trim();
        _sheet.cards = NS().setLayout(_sheet.cards, i, layout, prefill);
        _dirty = true; _nsMenu = -1; render();
    }
    /** Applica lo stesso tipo di contenuto a tutte le card (punto di partenza). */
    function nsSetAll(layout) {
        if (!NS().allowsContent(_sheet.fmt) && layout !== 'title') {
            toast(t('de_ns_only_title', 'Con il formato 3 × 4 nella card entra solo il titolo.'), 'info');
            return;
        }
        _nsSnapshot(t('de_ns_op_layout_all', 'contenuto di tutte le card'));
        _sheet.cards = NS().setAllLayouts(_sheet.cards, layout, function (c) {
            const node = _nodeById(c.id);
            const p = {};
            if (layout === 'keywords' && node && typeof window._fallbackKeywords === 'function') {
                try { p.keywords = window._fallbackKeywords(node) || []; } catch (e) { }
            }
            if (layout === 'card' && node) p.desc = String(node.desc || node.content || '').trim();
            return p;
        });
        _dirty = true; _nsMenu = -1; render();
    }

    function nsAddKeyword(i) {
        _nsSnapshot(t('de_ns_op_kw', 'parola chiave'));
        const before = (_sheet.cards[i] && _sheet.cards[i].keywords.length) || 0;
        _sheet.cards = NS().addKeyword(_sheet.cards, i, '');
        if ((_sheet.cards[i].keywords.length) === before) {
            toast(t('de_ns_kw_max', 'Sette parole chiave sono il massimo che entra nella card.'), 'info');
            return;
        }
        _dirty = true; render();
        setTimeout(function () {
            const el = _host() && _host().querySelector('[data-i="' + i + '"][data-ns="kw:' + before + '"]');
            if (el) el.focus();
        }, 30);
    }
    function nsDelKeyword(i, ki) {
        _nsSnapshot(t('de_ns_op_kw_del', 'elimina parola chiave'));
        _sheet.cards = NS().removeKeyword(_sheet.cards, i, ki);
        _dirty = true; render();
    }
    function nsMove(i, dir) {
        _nsSnapshot(t('de_ns_op_move', 'sposta card'));
        _sheet.cards = NS().moveCard(_sheet.cards, i, i + dir);
        _dirty = true; _nsMenu = -1; render();
    }
    /** Toglie la card dal FOGLIO (il nodo resta nella mappa). */
    async function nsDelCard(i) {
        const c = _sheet.cards[i]; if (!c) return;
        if (!await _chiedi(t('de_ns_del', 'Togliere questa card dal foglio? Il nodo resta nella mappa.') + '\n\n' + c.label,
            t('de_ns_del_ok', 'Togli la card'))) return;
        _nsSnapshot(t('de_ns_op_del', 'togli card'));
        _sheet.excluded = (_sheet.excluded || []).concat([c.id]);
        _sheet.cards = NS().removeAt(_sheet.cards, i);
        _dirty = true; _nsMenu = -1; render();
    }
    function nsRestoreAll() {
        _nsSnapshot(t('de_ns_op_restore', 'ripristina card'));
        _sheet.excluded = [];
        const sync = NS().syncCards(_sheet.cards, _sheetNodes(_sheet.depth), { exclude: [] });
        _sheet.cards = sync.cards;
        _dirty = true; render();
        toast(t('de_ns_restored', 'Card ripristinate: {n}.').replace('{n}', sync.added), 'success');
    }

    /**
     * Parole chiave con l'AI. Stesso motore del foglio automatico
     * (`_generateNodeKeywords` in mappai-print-dossier.js).
     *
     * 🐛 Fino al 19/8 questo bottone non faceva NIENTE, e la ragione è la
     * trappola 27: la sua condizione era falsa per costruzione. Cercava le card
     * «parole chiave» ancora VUOTE — ma dare quel contenuto a una card la
     * riempie subito col ripiego deterministico (`_fallbackKeywords`: le label
     * dei figli, o le parole salienti della desc), sia dal menu «+» sia da «a
     * tutte le card». Quindi una card con quel contenuto e senza parole non
     * esisteva quasi mai, e il bottone rispondeva «Nessuna card da riempire»:
     * il docente leggeva «non funziona», e aveva ragione.
     * Ora fa le due cose che ha senso fare: riempie i buchi se ce ne sono,
     * altrimenti CHIEDE se riscrivere con l'AI quelle che il ripiego ha già
     * messo — perché è lì che l'AI serve davvero (il ripiego dà parole grezze,
     * l'AI dei concetti). La domanda è esplicita perché fra quelle parole
     * possono esserci quelle scritte a mano, e non si distinguono: `_nsSnapshot`
     * mette comunque l'annulla prima di toccare qualsiasi cosa.
     */
    async function nsKeywordsAI() {
        /* la regola sta nel core, dove si può provare senza un editor aperto */
        const bersagli = NS().keywordTargets(_sheet.cards);
        const conKw = bersagli.conKw;
        if (!conKw.length) { toast(t('de_ns_kw_none', 'Scegli «Parole chiave» nel menu Tipo di card.'), 'info'); return; }
        let todo = bersagli.vuote;
        if (!todo.length) {
            const MM = window.MappAIModal;
            const testo = t('de_ns_kw_gia',
                'Le {n} card «parole chiave» le hanno già: le ha messe la mappa (le parole dei nodi figli). L\'AI le riscrive con i concetti della descrizione — anche quelle che hai corretto a mano. Puoi annullare subito dopo.')
                .replace('{n}', conKw.length);
            const ok = MM && MM.conferma
                ? await MM.conferma({ titolo: t('de_ns_kw_gia_t', 'Riscrivere le parole chiave con l\'AI?'), icona: 'sparkles', testo: testo, conferma: t('de_ns_kw_gia_ok', 'Riscrivi') })
                : window.confirm(testo);
            if (!ok) return;
            todo = conKw;
        }
        const apiKey = window.getSystemKey ? window.getSystemKey() : '';
        if (!apiKey) { toast(t('de_ns_kw_nokey', 'Serve la chiave AI: le parole chiave si possono comunque scrivere a mano.'), 'warning'); return; }
        if (typeof window._generateNodeKeywords !== 'function') { toast(t('de_ns_kw_noengine', 'Motore parole chiave non disponibile.'), 'error'); return; }
        const nodes = todo.map(i => _nodeById(_sheet.cards[i].id)).filter(Boolean);
        if (!nodes.length) { toast(t('de_ns_kw_nonodes', 'Le card da riempire non hanno più un nodo nella mappa.'), 'warning'); return; }
        _nsSnapshot(t('de_ns_op_kw_ai', 'parole chiave AI'));
        try {
            if (window.showLoadingOverlay) window.showLoadingOverlay(true, t('de_ns_kw_wait', 'Genero le parole chiave…'));
            const map = (await window._generateNodeKeywords(nodes, apiKey)) || {};
            let filled = 0;
            todo.forEach(function (i) {
                const id = _sheet.cards[i].id;
                let kw = map[id];
                if (!Array.isArray(kw) || !kw.length) {
                    const n = _nodeById(id);
                    kw = (n && typeof window._fallbackKeywords === 'function') ? window._fallbackKeywords(n) : [];
                }
                if (kw && kw.length) {
                    _sheet.cards[i].keywords = NS().normKeywords(kw);
                    filled++;
                }
                /* se né AI né ripiego danno niente, la card resta com'era:
                   svuotarla sarebbe una perdita in cambio di niente */
            });
            _dirty = true; render();
            toast(t('de_ns_kw_done', 'Parole chiave riempite su {n} card — controllale prima di stampare.').replace('{n}', filled), filled ? 'success' : 'warning');
        } catch (e) {
            toast(t('de_ns_kw_ko', 'Generazione non riuscita') + ': ' + e.message, 'error');
        } finally {
            if (window.showLoadingOverlay) window.showLoadingOverlay(false);
        }
    }

    async function _saveNodeSheet() {
        const s = _appState();
        if (!_sameMap()) {
            toast(t('de_map_changed', 'La mappa aperta è cambiata: questo documento appartiene a un\'altra mappa e non viene salvato. Riaprilo dalla mappa giusta.'), 'error');
            return;
        }
        const out = NS().normDoc(_sheet);
        out.font = _sheet.font || '';
        out.excluded = (_sheet.excluded || []).slice();
        out.editedAt = Date.now();
        _scriviDoc(s.db, 'nodeSheet', out);
        try { if (typeof StorageManager !== 'undefined' && StorageManager.saveCurrentProject) StorageManager.saveCurrentProject(); } catch (e) { }
        _dirty = false; _paintDirty();
        toast(t('de_ns_saved', '✓ Foglio nodi salvato — {n} card').replace('{n}', out.cards.length), 'success');
    }

    /** Opzioni di stampa comuni (foglio rivisto → il motore usa le card). */
    function _nsPrintOpts(extra) {
        return Object.assign({
            cards: NS().toPrintCards(_sheet),
            fmt: _sheet.fmt,
            bg: _sheet.bg,
            causal: false,
            tuned: false,
            font: _fontCorrente()
        }, extra || {});
    }
    async function _printNodeSheet(nome) {
        if (typeof window.printAllNodeLabels !== 'function') { toast(t('de_ns_no_engine', 'Motore di stampa non disponibile.'), 'error'); return; }
        const opts = _nsPrintOpts({fileName: nome, stampa: true});
        const avviso = _testoLimitiNodi(await _analisiNodi(opts));
        if (avviso && !await _chiedi(avviso + '\n\n' + t('de_ns_print_anyway', 'Stampare comunque?'),
            t('de_ns_print_anyway_ok', 'Stampa comunque'), { iconaConferma: 'printer', soloIcona: true })) return;
        await window.printAllNodeLabels(opts);
    }

    /* ⚠️ Async come le altre domande (vedi `_chiedi`), ma con una proprietà che
       qui conta: senza modifiche in sospeso NESSUN `await` viene eseguito,
       quindi il corpo resta SINCRONO — e con esso l'annuncio
       `mappai-doc-uscito`, su cui la console conta per togliere l'host PRIMA
       che `render()` cerchi dove disegnare. È il percorso di `esci()`, dove
       `_dirty` è già falso per costruzione. */
    async function backToList() {
        if (_dirty && !await _chiedi(t('de_leave', 'Ci sono modifiche non salvate. Uscire comunque?'),
            t('de_leave_ok', 'Esci senza salvare'))) return;
        _leaveChatBanco();
        _view = 'list'; _doc = null; _syn = null; _sheet = null; _cc = null; _kind = null; _dirty = false; _nsMenu = -1; _bMenu = -1;
        const scritto = _ultimoScritto, setNuovo = _ultimoSet; _ultimoScritto = null; _ultimoSet = null;
        /* ⚠️ Uscire da un documento ANNUNCIA l'uscita (8/8 notte). Nel workspace
           classico la lista dei documenti È la superficie giusta e `render()`
           qui sotto la disegna come sempre. Nella console di ELABORA no: là
           l'elenco vive nella COLONNA e la tela deve tornare al segnaposto —
           senza l'annuncio ricompariva la vecchia superficie di selezione dentro
           l'area, cioè due elenchi degli stessi documenti nella stessa
           schermata. L'evento è sincrono e arriva PRIMA del render: chi lo
           ascolta rimuove l'host, e `render()` non trova dove disegnare. */
        try { document.dispatchEvent(new CustomEvent('mappai-doc-uscito', { detail: { scritto: scritto, set: setNuovo } })); } catch (e) { }
        render();
    }

    /* ── L'USCITA: un bottone solo, che dice se salva ─────────────────────────
       Decisione di Giacomo (9/8), valida per tutti e cinque gli editor: il
       bottone conclusivo è un'USCITA e cambia parola secondo lo stato del
       documento — «Esci» quando non c'è niente da salvare, «Salva ed Esci»
       appena si tocca qualcosa. Due bottoni separati («Salva» e «‹ Documenti»)
       lasciavano scegliere fra due cose che si fanno quasi sempre insieme, e
       rendevano comodo proprio il caso che non deve esserlo: uscire buttando
       via il lavoro.
       ⚠️ Se il salvataggio RINUNCIA — validazione rifiutata, set sparito dalla
       mappa, scrittura non riuscita — NON si esce: si perderebbe esattamente
       ciò che si era chiesto di salvare. È la stessa regola di `_conSalvataggio`
       nella console di ELABORA. Il segnale è `_dirty`: chi salva lo abbassa solo
       quando ha davvero scritto. */
    /* ══ I TRE GESTI DELLA BARRA (13/8/26, modello di Giacomo) ═══════════════
       Erano confusi in uno solo: «Salva ed Esci» chiedeva il nome, scriveva il
       PDF nella cartella e lo faceva comparire in INSEGNA. Su un documento a cui
       si lavora per giorni questo produce PDF transitori — pubblicati prima di
       essere finiti — e obbliga a rispondere a domande («che nome?», «ci sono
       campi vuoti, salvo comunque?») a ogni salvataggio.
       Ora salvare non è pubblicare:
         · SALVA ED ESCI → salva la SORGENTE modificabile (memoria, progetto e
           vault) e basta. Niente nome, niente file, niente contestazioni: un
           documento a metà è normale.
         · STAMPA         → apre la stampa su una copia EFFIMERA. Qui i campi
           vuoti si contestano: sta per finire su carta.
         · CREA PDF       → scrive il file in «Materiale Studio/» e lo rende
           visibile nelle tabelle di INSEGNA. È l'atto di pubblicare, e si fa
           quando il documento è pronto.
       ⚠️ Deroga: un documento aperto DA un file del vault (`_origine()` — la
       sintesi, per esempio) continua a riscrivere il SUO file salvando: lì il
       file esiste già ed è la sua casa, non una pubblicazione nuova. */
    async function esci() {
        if (_dirty) {
            let ok;
            try { ok = await _salvaDoveVive(); }
            catch (e) {
                toast(t('de_exit_ko', 'Salvataggio non riuscito: resto nel documento.') +
                    (e && e.message ? ' (' + e.message + ')' : ''), 'error');
                return;
            }
            if (!ok) return;      // ha rinunciato, e l'ha già detto
            if (_dirty) return;
        }
        // Qui `_dirty` è falso per costruzione: `backToList()` non chiede
        // conferma, quindi non esegue nessun `await` e resta sincrona (con
        // essa l'annuncio dell'uscita, su cui la console conta).
        return backToList();
    }

    /* «Crea PDF»: il gesto che PUBBLICA. Chiede il nome solo a chi non ce l'ha,
       scrive in «Materiale Studio/» e da lì il materiale compare in INSEGNA. */
    async function creaPdf() {
        /* Anche qui i problemi si contestano: il PDF finisce fra i materiali
           che la classe vede, ed è l'ultimo momento in cui dirlo. */
        if (!await _problemiAccettati(true)) return;
        const esito = await _salvaConNome({ chiedi: true, pdf: true });
        if (esito === null) return;              // ha rinunciato: nessun file
        if (esito === false) return;             // non si è potuto scrivere: già detto
    }

    async function scaricaPdf() {
        if (!await _problemiAccettati('scarica')) return;
        const nome = _nomeUscita('', false, true);
        try {
            const copia = await _payloadFile(null, nome, true);
            if (copia?.base64) await window.MappAINomePdf.scarica(nome, copia.base64);
            else if (copia) toast(t('de_pdf_ko', 'Impossibile creare il PDF.'), 'error');
        } catch (e) { toast(e.message || t('de_pdf_ko', 'Impossibile creare il PDF.'), 'error'); }
    }

    // ── cronologia ──────────────────────────────────────────────────────────
    function _snapshot(label) {
        if (!_hist) return;
        if (_kind === 'nodesheet') return _nsSnapshot(label);
        if (_kind === 'causal') return _ccSnapshot(label);
        _hist.push(_statoCorrente(), label);
    }
    /* lo stato di ADESSO nella forma in cui la cronologia lo tiene (per genere di documento):
       è quello che «annulla» mette da parte per il «rifai» (12/10/2026, 0087 lotto 10-editor) */
    function _statoCorrente() {
        if (_kind === 'synthesis') return { blocks: _syn.blocks };
        if (_kind === 'nodesheet') return { cards: _sheet.cards, fmt: _sheet.fmt, bg: _sheet.bg, depth: _sheet.depth, excluded: _sheet.excluded };
        if (_kind === 'causal') return { cc: _cc };
        return {
            items: _doc.items, title: _doc.title, cartonciniAttivi: _doc.cartonciniAttivi,
            stampaNascondiRisposte: _doc.stampaNascondiRisposte, stampaNascondiSoluzioni: _doc.stampaNascondiSoluzioni
        };
    }
    function _applicaStato(st) {
        if (_kind === 'synthesis') { _syn.blocks = st.blocks; _bMenu = -1; }
        else if (_kind === 'nodesheet') {
            _sheet.cards = st.cards;
            _sheet.fmt = st.fmt; _sheet.bg = st.bg;
            _sheet.depth = st.depth; _sheet.excluded = st.excluded || [];
            _nsMenu = -1;
        }
        else if (_kind === 'causal') { _cc = st.cc; }
        else {
            _doc.items = st.items;
            _doc.title = st.title;
            _doc.cartonciniAttivi = st.cartonciniAttivi;
            if (_kind === 'quiz') {
                _doc.stampaNascondiRisposte = st.stampaNascondiRisposte !== false;
                _doc.stampaNascondiSoluzioni = st.stampaNascondiSoluzioni !== false;
            }
        }
        _dirty = true;
        render();
    }
    function undo() {
        if (!_hist || !_hist.canUndo()) { toast(t('de_no_undo', 'Niente da annullare'), 'info'); return; }
        const prev = _hist.undo(_statoCorrente());
        if (!prev) return;
        _applicaStato(prev.state);
        toast(t('de_undone', 'Annullato') + (prev.label ? ': ' + prev.label : ''), 'info');
    }
    function redo() {
        if (!_hist || !_hist.canRedo || !_hist.canRedo()) { toast(t('de_no_redo', 'Niente da rifare'), 'info'); return; }
        const next = _hist.redo(_statoCorrente());
        if (!next) return;
        _applicaStato(next.state);
        toast(t('de_redone', 'Rifatto') + (next.label ? ': ' + next.label : ''), 'info');
    }

    // ── modifiche quiz ──────────────────────────────────────────────────────
    function _commitField(i, path, value) {
        /* ⚠️ Le domande aperte hanno le LORO funzioni: `setField` normalizza
           verso la forma del quiz e butterebbe traccia, righe e aree senza
           dire niente (c'è un test che lo fissa). */
        /* 0050: la regola che divide la traccia in criteri resta una sola
           (`criteriDaItem`): il core la riceve come funzione. */
        _doc.items = (_kind === 'openq')
            ? DE().setOpenField(_doc.items, i, path, value, { criteriDa: PC() && PC().criteriDaItem })
            : DE().setField(_doc.items, i, path, value);
        _dirty = true;
        _paintDirty();
    }
    /* Un'area si accende o si spegne (il core tiene il tetto di due). */
    function oqArea(i, nome) {
        _snapshot(t('de_oq_op_area', 'aree della domanda'));
        _doc.items = DE().setOpenField(_doc.items, i, 'area:' + nome);
        _dirty = true; render();
    }
    /* Il LIVELLO della domanda, cambiato a mano (13/8 sera).
       Lo dichiara l'AI quando genera, ma è chi CORREGGE ad avere l'ultima
       parola: una domanda d'avvio a cui si aggiunge un collegamento non è più
       un avvio, e il foglio delle tracce continuerebbe a dire di sì. */
    function oqLivello(i, valore) {
        _snapshot(t('de_oq_op_liv', 'livello della domanda'));
        _doc.items = DE().setOpenField(_doc.items, i, 'livello', valore);
        _dirty = true; render();
    }
    function addQuestion(after) {
        _snapshot(t('de_op_add_q', 'aggiungi domanda'));
        const at = (after == null) ? _doc.items.length : after + 1;
        _doc.items = DE().insertAt(_doc.items, at, DE().blankItemFor(_doc));
        _dirty = true; render();
        setTimeout(function () {
            const el = _inVista(at);
            if (el) el.focus({ preventScroll: true });
        }, 30);
    }
    async function delQuestion(i) {
        const label = DE().plainText(_doc.items[i] && _doc.items[i].question) || ('#' + (i + 1));
        if (!await _chiedi(t('de_del_q', 'Eliminare la domanda') + ' ' + (i + 1) + '?\n\n' + label.slice(0, 120),
            t('de_del_ok', 'Elimina'))) return;
        _snapshot(t('de_op_del_q', 'elimina domanda'));
        _doc.items = DE().removeAt(_doc.items, i);
        _dirty = true; render();
        _inVista(Math.min(i, _doc.items.length - 1));
    }
    function moveQ(i, dir) {
        _snapshot(t('de_op_move', 'sposta domanda'));
        const to = (i + dir >= 0 && i + dir < _doc.items.length) ? i + dir : i;
        _doc.items = DE().moveItem(_doc.items, i, i + dir);
        _dirty = true; render();
        _inVista(to);
    }
    /* 0123 lotto 2b: la domanda toccata resta sotto gli occhi. «nearest» non muove
       niente se si vede già, e scorre il minimo se è fuori. Restituisce il campo
       della domanda (per il focus di `addQuestion`). */
    function _inVista(i) {
        const host = _host();
        const el = host && host.querySelector('[data-i="' + i + '"][data-f="question"]');
        const box = el && (el.closest('.de-item') || el);
        if (box && box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
        return el;
    }
    function addOption(i) {
        if (_doc.items[i]?.options?.length >= (_chatRef() ? 4 : 6)) return;
        _snapshot(t('de_op_add_opt', 'aggiungi opzione'));
        _doc.items = DE().addOption(_doc.items, i);
        _dirty = true; render();
    }
    function delOption(i, oi) {
        if (_doc.items[i]?.options?.length <= 2 || (_chatRef() && _srcSet?.qr)) return;
        _snapshot(t('de_op_del_opt', 'elimina opzione'));
        _doc.items = DE().removeOption(_doc.items, i, oi);
        _dirty = true; render();
    }
    function setCorrect(i, oi) {
        _snapshot(t('de_op_correct', 'risposta corretta'));
        _doc.items = DE().setField(_doc.items, i, 'correctIndex', oi);
        _dirty = true; _paintDirty();
        const host = _host();
        if (host) {
            _aggiornaSoluzioniStampa(host);
            const modo = host.querySelector('[data-modo-cartoncini="' + i + '"]');
            if (modo) modo.value = DE().modalitaCartoncini(_doc.items[i]);
            const istruzione = host.querySelector('[data-soluzione-cartoncini="' + i + '"]');
            if (istruzione) istruzione.hidden = true;
            host.querySelectorAll('.de-opt[data-i="' + i + '"]').forEach(function (el) {
                const index = Number(el.getAttribute('data-oi')), correct = index === _doc.items[i].correctIndex;
                el.classList.toggle('correct', correct);
                const letter = el.querySelector('.de-letter');
                if (letter) {
                    letter.setAttribute('aria-checked', String(correct));
                    letter.title = correct ? t('de_is_correct', 'Risposta corretta') : t('de_mark_correct', 'Segna come risposta corretta');
                    letter.textContent = (correct ? '✓' : '') + (!correct || _chatRef() ? String.fromCharCode(65 + index) : '');
                }
            });
        }
    }

    function setModalitaCartoncini(i, modo) {
        _snapshot(t('qc_modalita', 'Modalità con cartoncini'));
        _doc.items = DE().setField(_doc.items, i, 'modalitaCartoncini', modo);
        _dirty = true; _paintDirty();
        const host = _host();
        _aggiornaSoluzioniStampa(host);
        const istruzione = host?.querySelector('[data-soluzione-cartoncini="' + i + '"]');
        if (istruzione) istruzione.hidden = modo !== 'quiz' || _doc.items[i].correctIndex >= 0;
    }

    function setOpzioneStampaQuiz(campo, nascondi) {
        if (_kind !== 'quiz' || !_doc) return;
        const risposte = campo === 'stampaNascondiRisposte';
        if (!risposte && (campo !== 'stampaNascondiSoluzioni' || DE().isPoll(_doc.items))) return;
        const valore = !!nascondi;
        if (_doc[campo] === valore) return;
        _snapshot(risposte ? t('de_stampa_risposte', 'Ometti alternative') : t('de_stampa_soluzioni', 'Ometti soluzioni'));
        _doc[campo] = valore;
        _dirty = true;
        _paintDirty();
    }

    function setCartonciniAttivi(attivi) {
        if (_kind !== 'quiz' || !_doc) return;
        _snapshot(t('de_cartoncini_materiale', 'Per cartoncini'));
        _doc.cartonciniAttivi = !!attivi;
        _dirty = true;
        _paintDirty();
        const apri = _host()?.querySelector('[data-apri-raccolta]');
        if (apri) apri.hidden = !attivi;
    }

    function apriRaccolta() {
        if (_kind === 'quiz' && _doc && _doc.cartonciniAttivi !== false) {
            window.apriRaccoltaMateriale?.(_doc);
        }
    }

    // ── modifiche sintesi ───────────────────────────────────────────────────
    function _commitBlock(i, html) {
        if (!_syn.blocks[i]) return;
        _syn.blocks[i].html = html;
        _dirty = true;
        _paintDirty();
    }
    /** Apre/chiude il menu «che tipo è questo blocco». */
    function blockMenu(i) { _bMenu = (_bMenu === i) ? -1 : i; render(); }
    /** Apre/chiude il menu «che tipo di blocco aggiungo qui sotto». */
    function blockAddMenu(i) { const k = -100 - i; _bMenu = (_bMenu === k) ? -1 : k; render(); }

    function setBlockTag(i, tag) {
        _bMenu = -1;
        // Il core potrebbe essere una versione più vecchia (cache del browser):
        // meglio un avviso che un menu che non fa niente senza dire perché.
        if (!DE().setBlockTag) { toast(t('de_tag_no_core', 'Ricarica la pagina: il modulo dei documenti è una versione precedente.'), 'warning'); render(); return; }
        const next = DE().setBlockTag(_syn.blocks, i, tag);
        if (next === _syn.blocks || next[i].tag === _syn.blocks[i].tag) { render(); return; }
        _snapshot(t('de_op_tag_b', 'cambia tipo di blocco'));
        _syn.blocks = next;
        _dirty = true; render();
    }

    function addBlock(i, tag) {
        _bMenu = -1;
        _snapshot(t('de_op_add_b', 'aggiungi blocco'));
        _syn.blocks = DE().insertBlock(_syn.blocks, i + 1, tag || 'p');
        _dirty = true; render();
        setTimeout(function () {
            const el = _host() && _host().querySelector('[data-b="' + (i + 1) + '"]');
            if (el) el.focus();
        }, 30);
    }
    async function delBlock(i) {
        if (!await _chiedi(t('de_del_b', 'Eliminare questo blocco di testo?'), t('de_del_ok', 'Elimina'))) return;
        _snapshot(t('de_op_del_b', 'elimina blocco'));
        _syn.blocks = DE().removeBlock(_syn.blocks, i);
        _dirty = true; render();
    }
    function moveBlock(i, dir) {
        _snapshot(t('de_op_move_b', 'sposta blocco'));
        _syn.blocks = DE().moveBlock(_syn.blocks, i, i + dir);
        _dirty = true; render();
    }

    // Stile inline: execCommand è l'unica via su contenteditable. Per grassetto/
    // corsivo/sottolineato serve styleWithCSS SPENTO (produce <b>/<i>/<u>); per il
    // colore ACCESO (produce <span style="color:…">). Il sanitizer del core tiene
    // entrambe le forme (e converte <font color> se il motore la produce).
    function fmt(cmd) {
        const sel = document.getSelection();
        if (!sel || sel.isCollapsed) { toast(t('de_select_first', 'Seleziona prima il testo da formattare'), 'info'); return; }
        _snapshot(t('de_op_style', 'stile testo'));
        try {
            document.execCommand('styleWithCSS', false, false);
            document.execCommand(cmd, false, null);
        } catch (e) { /* motore senza execCommand */ }
        _syncFocusedBlock();
    }
    function applyColor(hex) {
        const col = DE().normColor(hex);
        if (!col) return;
        const sel = document.getSelection();
        if (!sel || sel.isCollapsed) { toast(t('de_select_first', 'Seleziona prima il testo da formattare'), 'info'); return; }
        _snapshot(t('de_op_color', 'colore testo'));
        try {
            document.execCommand('styleWithCSS', false, true);
            document.execCommand('foreColor', false, col);
        } catch (e) { /* motore senza execCommand */ }
        _syncFocusedBlock();
        const arr = DE().pushColorSlot(_slots(), col);
        _saveSlots(arr);
        _paintSlots(arr);
    }
    async function eyedropper() {
        if (typeof window.EyeDropper !== 'function') { toast(t('de_no_eyedropper', 'Pipetta non disponibile in questa finestra'), 'warning'); return; }
        try {
            const res = await new window.EyeDropper().open();
            if (res && res.sRGBHex) applyColor(res.sRGBHex);
        } catch (e) { /* annullata dall'utente */ }
    }
    // Dopo un execCommand il DOM è cambiato: riporta l'HTML nel modello.
    function _syncFocusedBlock() {
        const el = document.activeElement;
        if (!el || !el.hasAttribute || !el.hasAttribute('data-b')) return;
        _commitBlock(parseInt(el.getAttribute('data-b'), 10), el.innerHTML);
    }

    // ── salvataggio ─────────────────────────────────────────────────────────
    function save() {
        if (_doc && _chatRef()) _doc.items = DE().withChatItemIds(_doc.items);
        if (_kind === 'synthesis') return _saveSynthesis();
        if (_kind === 'nodesheet') return _saveNodeSheet();
        if (_kind === 'causal') return _saveCausal();
        if (_kind === 'openq') return _saveOpenq();
        return _saveQuiz();
    }

    function _modificaChatSalvata(prima) {
        // La digitazione resta disponibile durante la scrittura sul disco.
        // Il salvataggio conferma solo la versione che ha preso in carico.
        _dirty = JSON.stringify(_doc) !== prima;
        _paintDirty();
        if (_dirty) toast('Le modifiche più recenti sono ancora da salvare.', 'info');
        else toast(t('de_saved', '✓ Documento salvato'), 'success');
    }
    /* Le domande aperte vivono NELL'ARCHIVIO (non in `studySets`): salvare
       vuol dire riscrivere quella voce, con dentro il foglio rigenerato dal
       builder — che è ciò che porta la sorgente aggiornata per la volta dopo.
       Il PDF nella cartella della mappa lo riscrive «Stampa», come per gli
       altri generi: qui non si tocca il disco. */
    async function _saveOpenq() {
        const s = _appState();
        if (s?.extractionMode === 'materiali-chat') {
            if (!_sameMap()) throw new Error('Il progetto aperto è cambiato.');
            const doc = _doc, prima = JSON.stringify(doc), sheets = s.db.chatOpenSheets;
            const idx = sheets.findIndex(d => d.id === doc.id);
            if (idx < 0) throw new Error('Il foglio non è più nel progetto.');
            const updated = Object.assign({}, sheets[idx], { title: doc.title, items: doc.items, font: _fontCorrente(),
                editedAt: Math.max(Date.now(), (sheets[idx].editedAt || 0) + 1) });
            await window.MappAIChatMaterialiVault.salvaModifica(s.activeVaultPath, updated);
            if (_doc !== doc || s.db.chatOpenSheets !== sheets) return;
            sheets[idx] = updated;
            _modificaChatSalvata(prima);
            return;
        }
        const store = window.MappAIStudyDocs;
        if (!store || !store.save) { toast(t('de_oq_no_store', 'Archivio dei documenti non disponibile.'), 'error'); return; }
        const html = _openqHtml();
        try {
            /* ⚠️ NON si passa `id`. `saveDoc` deduplica per (kind|title|mapName) e
               in quel caso riusa da sé l'id della voce che sostituisce; passarlo
               a mano quando il TITOLO è cambiato produrrebbe invece due record
               con lo STESSO id — la chiave nuova non combacia, quindi la voce si
               aggiunge invece di sostituire, e `get(id)` diventa ambiguo.
               Il titolo cambiato si gestisce qui: si toglie la voce di prima,
               altrimenti resterebbe accanto alla nuova col nome vecchio. */
            const vecchia = _openDocId ? (store.get ? store.get(_openDocId) : null) : null;
            if (vecchia && String(vecchia.title || '') !== String(_doc.title || '') && store.remove) {
                store.remove(_openDocId);
            }
            _openDocId = store.save({
                kind: 'quizpaper', title: _doc.title, html: html,
                mapName: (s && s.rootNodeLabel) || ''
            }) || _openDocId;
        } catch (e) {
            toast(t('de_oq_save_ko', 'Salvataggio non riuscito') + ': ' + (e.message || e), 'error');
            return;
        }
        _dirty = false; _paintDirty();
        toast(t('de_saved', '✓ Documento salvato') + ' — ' + _doc.items.length + ' ' + t('de_questions', 'domande'), 'success');
    }
    function _openqHtml(includeAnswers) {
        const s = _appState();
        return window.buildOpenQuestionsHtml(
            { id: _doc.id, title: _doc.title, type: 'Domande aperte', intro: _doc.intro || null, items: _doc.items },
            { mapName: (s && s.rootNodeLabel) || '', includeBar: false, includeAnswers: includeAnswers !== false,
              ...(s?.extractionMode === 'materiali-chat' ? { classe: s.vaultClasse, materia: s.vaultMateria } : {}),
              font: _fontCorrente() });
    }

    /* ⚠️ In ELECTRON `confirm()` è un dialog NATIVO del main process e BLOCCA
       il renderer: l'app resta immobile finché non si risponde, e da CDP il
       dominio Page non lo vede nemmeno («No dialog is showing») — sembra un
       crash. Erano gli ultimi due pezzi fuori dal motore dei modali, ed erano
       proprio sulla strada di «Stampa» (che dall'9/8 passa dal salvataggio):
       in ELABORA v2, dove «Modifica» è a un clic, si incontravano subito.
       Ora la domanda è un modale del motore → `_saveQuiz` diventa ASINCRONA, e
       con essa `save()`. I due chiamanti la attendono già (`_salvaDoveVive` con
       `await`, la console con `Promise.resolve`); chi non l'aspetta ottiene una
       Promise ignorata, che è ciò che otteneva prima da una funzione void. */
    async function _chiedi(testo, conferma, azione) {
        const M = window.MappAIModal;
        if (M && M.conferma) return await M.conferma({ testo, conferma, ...azione });
        return confirm(testo);   /* ripiego dove il motore non c'è (banchi, harness) */
    }

    /* ══ DOVE VIVE DAVVERO UN SET (13/8) ═════════════════════════════════════
       🐛 Difetto trovato da Giacomo usando l'app: un quiz creato a mano spariva
       dagli elenchi di ELABORA (e dal selettore delle live), mentre il suo PDF
       e la voce d'archivio restavano — quindi ricompariva in INSEGNA. Sembrava
       che si fosse spostato; in realtà non era mai stato scritto.
       Il set sta in `appState.db.studySets` e si salvava SOLO con
       `saveCurrentProject`. Ma una mappa aperta dal DISCO può non avere un
       progetto in localStorage: lì quel salvataggio non ha dove scrivere, e al
       ricaricamento il set non c'è più. Sul disco resta il file — che ELABORA
       non elenca fra le sorgenti, perché un PDF non è modificabile.
       La pipeline non aveva il problema perché chiude sempre con `saveVault`.
       Questa funzione fa le DUE scritture, ed è l'unica strada per entrambe. */
    function _persistiSet() {
        try { if (typeof StorageManager !== 'undefined' && StorageManager.saveCurrentProject) StorageManager.saveCurrentProject(); } catch (e) { }
        var s = _appState();
        var vp = s && s.activeVaultPath;
        if (!vp || !window.electronAPI || !window.electronAPI.saveVault || !window.buildVaultMapData) return;
        try {
            window.electronAPI.saveVault({ folderPath: vp, mapData: window.buildVaultMapData() })
                .then(function () {
                    /* e lo si DICE: gli elenchi già aperti (ELABORA, INSEGNA)
                       mostrerebbero altrimenti quello che c'era prima — è il
                       motivo per cui un materiale nuovo «ci metteva molto ad
                       apparire»: non arrivava, arrivava al giro dopo. */
                    try { if (window.MappAIVaults) window.MappAIVaults.segnala('materiali-generati', { vaultPath: vp }); } catch (e) { }
                })
                .catch(function () { /* best-effort: il set è comunque in memoria */ });
        } catch (e) { /* idem */ }
    }

    async function _saveQuiz() {
        const s = _appState();
        // La mappa è cambiata sotto i piedi (cambio progetto in ELABORA): salvare
        // qui inietterebbe il quiz in un progetto che non è il suo.
        if (!_sameMap()) {
            toast(t('de_map_changed', 'La mappa aperta è cambiata: questo documento appartiene a un\'altra mappa e non viene salvato. Riaprilo dalla mappa giusta.'), 'error');
            return;
        }

        const sets = (s.db.studySets = s.db.studySets || []);
        const idx = sets.findIndex(x => x.id === _srcSet.id);
        const updated = DE().applyToSet(_srcSet, _doc);
        if (_doc && _doc.tipografia) updated.tipografia = Object.assign({}, _doc.tipografia);   // allargamento 18
        updated.editedAt = Date.now();
        if (s.extractionMode === 'materiali-chat') {
            const doc = _doc, prima = JSON.stringify(doc);
            if (idx < 0) throw new Error('Il materiale non è più nel progetto.');
            await window.MappAIChatMaterialiVault.salvaModifica(s.activeVaultPath, updated);
            if (_doc !== doc || s.db.studySets !== sets) return;
            sets[idx] = updated;
            _srcSet = updated;
            _modificaChatSalvata(prima);
            return;
        }
        // Set sparito dalla mappa (eliminato altrove, o progetto ricaricato): meglio
        // dirlo che ricrearlo in silenzio dove non era.
        if (idx < 0) {
            if (!await _chiedi(t('de_set_gone', 'Questo set non è più nella mappa (eliminato o mappa ricaricata). Vuoi aggiungerlo di nuovo?'),
                t('de_set_gone_ok', 'Aggiungilo'))) return;
            sets.push(updated);
        } else {
            sets[idx] = updated;
        }
        _srcSet = updated;
        _persistiSet();
        try { if (typeof window.renderStudySets === 'function') window.renderStudySets(); } catch (e) { }
        _dirty = false; _paintDirty();
        toast(t('de_saved', '✓ Documento salvato') + ' — ' + _doc.items.length + ' ' +
            (_kind === 'flashcards' ? t('de_cards', 'carte') : t('de_questions', 'domande')), 'success');
        _archivePaper();
    }

    // Archivio documenti (INSEGNA → «Quiz cartacei»): il foglio stampabile viene
    // salvato come HTML, così è richiamabile per QR/stampa senza rigenerarlo.
    function _archivePaper() {
        try {
            if (!window.MappAIStudyDocs || _kind === 'synthesis') return;
            const s = _appState();
            const isFlash = _kind === 'flashcards';
            const html = isFlash
                ? window.buildFlashcardSetHtml(_srcSet, { includeBar: true })
                : window.buildQuizSetHtml(_srcSet, { includeBar: true, sorgenteArchivio: true });
            window.MappAIStudyDocs.save({
                kind: isFlash ? 'flashsheet' : 'quizpaper',
                // L'archivio deduplica per kind|titolo|mappa: due set diversi con lo
                // stesso titolo (MC e V/F dello stesso ramo) si sovrascriverebbero →
                // il tipo entra nel titolo quando non c'è già.
                title: _archiveTitle(),
                mapName: (s && s.rootNodeLabel) || '',
                // carte oltre soglia → badge «da rivedere» in INSEGNA
                overLimit: isFlash ? _overCards().length : 0,
                html: html
            });
        } catch (e) { console.warn('[DocEditor] archivio non aggiornato:', e); }
    }
    function _archiveTitle() {
        const base = _doc.title || (_srcSet && _srcSet.title) || t('de_quiz', 'Quiz');
        const type = (_srcSet && _srcSet.type) || _doc.type || '';
        if (!type || base.toLowerCase().indexOf(type.toLowerCase()) >= 0) return base;
        return base + ' · ' + type;
    }

    function _saveSynthesis() {
        const BS = window.MappAIBranchSynthesis;
        if (!BS) return;
        // Documento che viene da un file del vault: si riscrive QUEL file.
        // ⚠️ Qui la guardia `_sameMap()` non si applica ed è giusto così: la
        // destinazione è scritta nel documento (`fromVault`), non dedotta dalla
        // mappa aperta — cambiare progetto in ELABORA non può farla sbagliare.
        if (_syn && _syn.data && _syn.data.fromVault) return _saveSynthesisFile();
        if (!_sameMap()) {
            toast(t('de_map_changed', 'La mappa aperta è cambiata: questo documento appartiene a un\'altra mappa e non viene salvato. Riaprilo dalla mappa giusta.'), 'error');
            return;
        }
        // Zero blocchi = documento svuotato: salvarlo farebbe ricomparire in stampa
        // il testo originale dell'AI (il builder torna alla sorgente), senza dirlo.
        if (!_syn.blocks.filter(b => b.tag !== 'raw').length) {
            toast(t('de_synth_no_blocks', 'La sintesi non ha più testo: aggiungi almeno un paragrafo prima di salvare.'), 'warning');
            return;
        }
        const data = Object.assign({}, _syn.data, { editedBlocks: JSON.parse(JSON.stringify(_syn.blocks)) });
        // L'audio con voce naturale è allineato ai BLOCCHI: se il testo letto cambia
        // i cue non corrispondono più → si invalida e va rigenerato.
        if (DE().audioStale(_syn.base, _syn.blocks)) {
            data._audioBlob = null; data._audioUrl = null; data._cues = null;
        }
        if (_syn.id === 'current' && BS.setData) BS.setData(data);
        _syn.data = data;
        _syn.base = JSON.parse(JSON.stringify(_syn.blocks));
        try {
            if (_syn.archiveId && window.MappAIStudyDocs) {
                // Documento riaperto dall'archivio: si aggiorna QUELLA voce (stesso
                // id e stesso titolo → stessa chiave di dedup).
                window.MappAIStudyDocs.save({
                    id: _syn.archiveId, kind: 'synthesis',
                    title: _syn.archiveTitle || data.branchLabel || t('de_synth', 'Sintesi'),
                    mapName: data.mapName || '', html: BS.buildPrintHtml(data)
                });
            } else if (BS.archiveDoc) {
                BS.archiveDoc(data);   // stessa chiave dell'auto-salvataggio: aggiorna, non duplica
            }
        } catch (e) { console.warn('[DocEditor] archivio sintesi:', e); }
        _dirty = false; _paintDirty();
        toast(t('de_saved_synth', '✓ Sintesi salvata — il testo rivisto vale per stampa, PDF e condivisione'), 'success');
    }

    /* Riscrive il file da cui il documento è stato aperto — stesso percorso,
       stesso nome. Nessun suffisso «(rivista)»: quel nome era il ripiego di
       quando l'editor non sapeva da dove veniva il documento, e lasciava due
       sintesi divergenti nella stessa cartella. Il file che si è aperto è il
       file che si salva; i nomi dei materiali sono un lavoro a sé. */
    /* Il foglio della sintesi pronto per il disco, con la voce naturale se il
       testo non è cambiato. Uno solo, per «Salva» e per «Stampa»: due copie di
       questa logica divergerebbero al primo ritocco, e a divergere sarebbe
       proprio la sorte dell'audio.
       ⚠️ La voce naturale è agganciata ai BLOCCHI: se il testo letto cambia, i
       cue non corrispondono più → si lascia cadere e lo si dice, invece di
       riscrivere un karaoke fuori sincrono.
       → { data, text, audioPerso } */
    function _synFoglio() {
        const BS = window.MappAIBranchSynthesis;
        const data = Object.assign({}, _syn.data, { editedBlocks: JSON.parse(JSON.stringify(_syn.blocks)) });
        const stale = DE().audioStale(_syn.base, _syn.blocks);
        if (stale) { data._audioBlob = null; data._audioUrl = null; data._cues = null; }
        const audio = (!stale && _syn.vaultAudio) ? _syn.vaultAudio : null;
        return {
            data: data,
            /* il carattere del documento viaggia con la resa (18/8) */
            text: BS.buildPrintHtml(data, Object.assign({ font: _fontCorrente() }, audio || {})),
            audioPerso: !!(_syn.vaultAudio && !audio)
        };
    }

    /** Il documento aperto ha ancora del testo? (svuotarlo e salvare farebbe
        ricomparire in stampa il testo originale dell'AI, senza dirlo) */
    function _synHaTesto() {
        if (_syn.blocks.filter(b => b.tag !== 'raw').length) return true;
        toast(t('de_synth_no_blocks', 'La sintesi non ha più testo: aggiungi almeno un paragrafo prima di salvare.'), 'warning');
        return false;
    }

    async function _saveSynthesisFile() {
        const BS = window.MappAIBranchSynthesis;
        const fv = _syn && _syn.data && _syn.data.fromVault;
        if (!BS || !fv) return;
        if (!window.electronAPI || !window.electronAPI.saveVaultFile) {
            toast(t('de_need_app', 'Richiede l\'app desktop.'), 'warning'); return;
        }
        if (!_synHaTesto()) return;
        const ref = _chatRef(), original = _syn;
        if (ref) {
            if (!_sameMap() || fv.vaultPath !== ref.vaultPath) throw new Error(t('chb_project_changed', 'Il progetto aperto è cambiato.'));
            if (!_syn.data.branchLabel.trim()) { toast(t('chb_need_title', 'Scrivi un titolo prima di salvare.'), 'warning'); return; }
            _syn.blocks = DE().withChatItemIds(_syn.blocks);
        }
        const foglio = _synFoglio();
        const data = foglio.data;
        try {
            const out = ref ? await window.MappAIChatMaterialiVault.salvaSintesi(ref, data.branchLabel, data.editedBlocks, foglio.text) : await window.electronAPI.saveVaultFile({
                vaultPath: fv.vaultPath, relPath: fv.relPath, text: foglio.text
            });
            if (!out || !out.ok) {
                toast(t('de_vault_ko', 'Salvataggio nel vault non riuscito') + (out && out.error ? ': ' + out.error : ''), 'error');
                return;
            }
            // La voce c'era ma il testo è cambiato: è caduta, e va detto — non è
            // un dettaglio interno, è un file in meno da dare agli allievi.
            const audioPerso = foglio.audioPerso;
            if (_syn !== original) return;
            const editedDuringSave = ref && (_syn.data.branchLabel !== data.branchLabel || JSON.stringify(_syn.blocks) !== JSON.stringify(data.editedBlocks));
            if (!editedDuringSave) _syn.data = data;
            _syn.base = data.editedBlocks;
            if (audioPerso) _syn.vaultAudio = null;   // caduta una volta, non riappare al salvataggio dopo
            // Chi scrive su disco lo DICE: senza questo annuncio gli elenchi già
            // aperti continuerebbero a mostrare la data di scrittura vecchia.
            try {
                if (window.MappAIVaults) window.MappAIVaults.segnala('doc-salvato', { vaultPath: fv.vaultPath, relPath: fv.relPath });
            } catch (e) { /* canale assente: il salvataggio è comunque avvenuto */ }
            _dirty = !!editedDuringSave; _paintDirty();
            if (_dirty) { toast(t('chb_new_edits', 'Le modifiche più recenti sono ancora da salvare.'), 'info'); return; }
            toast(audioPerso
                ? t('de_saved_synth_file_audio', '✓ Sintesi salvata — il testo è cambiato: la voce naturale va rigenerata')
                : t('de_saved_synth_file', '✓ Sintesi salvata nella cartella della mappa'), 'success');
        } catch (e) {
            toast(t('de_vault_ko', 'Salvataggio nel vault non riuscito') + ': ' + e.message, 'error');
        }
    }

    // ══════════════════════════════════════════════════════════════════════
    // IL NOME DEL FILE — si chiede, non si indovina
    // ══════════════════════════════════════════════════════════════════════
    // Fino a ieri «Stampa» apriva il foglio e basta, e «Nel vault» scriveva un
    // file con un nome deciso dal codice, sovrascrivendo in silenzio quello che
    // c'era. Da oggi il gesto è uno solo: si dà un nome, si scrive, si stampa.
    // La parte fissa (tipo di materiale, mappa, marcatore della taratura) la
    // mette `buildFileName`, unica fonte della convenzione — comporre nomi a
    // mano qui spegnerebbe il riconoscimento per prefisso su cui si reggono il
    // raggruppamento per genere e il bottone «Modifica» delle colonne.

    function PC() { return window.MappAIPipelineCore; }

    /** Nome della mappa a cui appartiene il documento aperto. */
    function _mapName() {
        if (_kind === 'synthesis' && _syn && _syn.data && _syn.data.mapName) return _syn.data.mapName;
        if (_kind === 'causal' && CCU()) { try { return CCU().mapName(); } catch (e) { /* ripiego sotto */ } }
        const s = _appState();
        return (s && s.rootNodeLabel) || '';
    }

    /** Il file da cui il documento è stato aperto (solo la sintesi ce l'ha). */
    function _origine() {
        return (_kind === 'synthesis' && _syn && _syn.data && _syn.data.fromVault) ? _syn.data.fromVault : null;
    }
    /* La taratura la DICHIARA il nome del file di partenza, non un'ipotesi: se
       si riapre «Sintesi-Il Clima -VERDE.html», il marcatore resta dov'era. Per
       i documenti che nascono qui non c'è taratura da dichiarare. */
    function _tarato() {
        const o = _origine();
        return !!(o && / -VERDE\.[A-Za-z0-9]+$/.test(o.relPath));
    }

    /* ── 🐛 IL NOME DELLA COPIA DEVE ENTRARE NEL NOME DEL FILE (11/8/26) ─────
       La copia LEGGEVA il suo file ma ne SCRIVEVA un altro: il nome si componeva
       da genere + mappa e basta, quindi stampando «Scelta Multipla - verifica
       ottobre» usciva «Quiz-MC-<Mappa>.pdf» — cioè SOPRA il file
       dell'originale, in silenzio e senza modo di accorgersene se non aprendo
       la cartella. È il guasto che i test di `mappai-clona-core.js` dichiarano
       («un clone senza nome scriverebbe sopra il file dell'originale»): la
       regola c'era, questo lato non la usava.

       Dove sta il nome della copia dipende dal genere, come tutto il resto del
       clone: nel SET per i quiz, nella variabile del documento per il foglio dei
       nodi e la catena, nel TITOLO per le domande aperte (che vengono
       dall'archivio). La sintesi non compare: quella riapre il suo file e
       continua a scrivere lì (`_origine()`), quindi il nome ce l'ha già. */
    function _cloneCorrente() {
        try {
            if (_kind === 'nodesheet' || _kind === 'causal') return _clone || '';
            if (_kind === 'openq') {
                var C = _CLN();
                var base = C ? C.etichetta('Domande aperte', '') : 'Domande Aperte';
                var tt = String((_doc && _doc.title) || '').trim();
                return tt.indexOf(base + ' - ') === 0 ? tt.slice(base.length + 3).trim() : '';
            }
            return (_srcSet && _srcSet.clone) || '';
        } catch (e) { return ''; }
    }

    /** Genere del materiale e suo dettaglio, nella lingua di `buildFileName`. */
    function _genereFile() {
        if (_kind === 'nodesheet') {
            // Ogni card ha il SUO tipo di contenuto: se sono tutte uguali il
            // dettaglio è quello, altrimenti è un foglio misto e lo dice.
            const lay = (_sheet.cards || []).map(c => c.layout);
            const uno = lay.length && lay.every(x => x === lay[0]);
            return { kind: 'nodesheet', dettaglio: uno ? lay[0] : 'misto' };
        }
        if (_kind === 'causal') return { kind: 'causal', dettaglio: '' };
        if (_kind === 'synthesis') {
            // Il ramo distingue due sintesi della stessa mappa. Per un documento
            // che viene da un file il ramo è già nel nome del file: ripeterlo
            // qui lo scriverebbe due volte.
            const lab = (!_origine() && !_syn.data.whole) ? String(_syn.data.branchLabel || '') : '';
            return { kind: 'synthesis', dettaglio: lab };
        }
        if (_kind === 'flashcards') return { kind: 'flashcards', dettaglio: (_flashA6 && PC() && PC().DETTAGLIO_A6) || '' };
        if (_kind === 'openq') return { kind: 'open_questions', dettaglio: '' };
        return { kind: (_doc && _doc.quizType === 'tf') ? 'quiz_tf' : 'quiz_mc', dettaglio: '' };
    }

    /* La parte fissa del nome (fino a dove entra quella scelta dal docente) e la
       coda (marcatore della taratura + estensione).
       ⚠️ Per un documento che viene da un file la parte fissa È quella del file:
       si riapre «Sintesi-Il Clima -VERDE.html» e si continua a scrivere lì.
       Ricostruire il nome da capo produrrebbe una seconda copia quasi uguale
       accanto alla prima — ed è così che nascono le cartelle in cui non si
       capisce più quale sia la sintesi buona. */
    function _pezziNome(senzaCopia) {
        const o = _origine();
        let pieno;
        if (o) pieno = o.relPath.split('/').pop();
        else {
            const g = _genereFile();
            // Senza il modulo della convenzione si ripiega su un nome onesto ma
            // muto: meglio di un errore, e non capita nell'app (pipeline-core è
            // caricato prima di questo file).
            pieno = PC()
                ? PC().buildFileName(g.kind, null, _tarato(),
                    { mappa: _mapName(), dettaglio: g.dettaglio, nome: senzaCopia ? '' : _cloneCorrente(), font: _fontNomeFile() })
                : (g.kind + '-' + (_mapName() || 'mappa') + (g.kind === 'synthesis' ? '.html' : '.pdf'));
        }
        const m = /^(.*?)( -VERDE)?(\.[A-Za-z0-9]+)$/.exec(pieno);
        return m
            ? { base: m[1], coda: (m[2] || '') + m[3] }
            : { base: pieno, coda: '' };
    }

    /* Stessa ripulitura di `buildFileName` (che passa da `FilesCore.safeName`):
       la parte scritta dal docente finisce in un nome di file, quindi i
       caratteri che il filesystem rifiuta vanno tolti anche qui. */
    function _safeParte(s) {
        return String(s == null ? '' : s)
            .replace(/[\/\\:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()
            .replace(/[. ]+$/, '');
    }
    /* `senzaCopia`: il nome della copia non sta nella parte fissa perché è già nel campo (0128, allargamento 12).
       ⚠️ Il pezzo scritto dal docente si dà a `buildFileName` come `nome`, non si attacca in coda alla parte fissa: la
       parte fissa finisce col carattere (« - TM Alt»), e attaccato dopo usciva «Flashcard-Mappa - TM Alt-MINISTRAL.pdf»
       — un nome che la riga del mazzo non riconosce più come suo, così riapriva il file di prima (0128, allargamento 15;
       Giacomo, 27/10: «se riapro le flashcard le vedo di nuovo con il vecchio layout e il font precedente, e il nome del
       vecchio file»). Un documento che viene da un file (`_origine`) tiene la parte fissa del file, come prima. */
    function _componiNome(nome, senzaCopia) {
        const n = _safeParte(nome);
        if (!_origine() && PC()) {
            const g = _genereFile();
            const pezzo = [senzaCopia ? '' : _safeParte(_cloneCorrente()), n].filter(Boolean).join('-');
            return PC().buildFileName(g.kind, null, _tarato(), { mappa: _mapName(), dettaglio: g.dettaglio, nome: pezzo, font: _fontNomeFile() });
        }
        const p = _pezziNome(senzaCopia);
        return p.base + (n ? '-' + n : '') + p.coda;
    }

    /* Un nome che coincide con il file da cui il documento viene NON è una
       collisione: è lo stesso documento salvato dov'era. Chiederlo ogni volta
       sarebbe una domanda a cui la risposta è sempre la stessa. */
    function _eOrigine(fileName) {
        const o = _origine();
        return !!(o && String(o.relPath).split('/').pop().toLowerCase() === String(fileName).toLowerCase());
    }
    function _collide(fileName, esistenti) {
        if (_eOrigine(fileName)) return false;
        const n = String(fileName).toLowerCase();
        return (esistenti || []).some(x => String(x).toLowerCase() === n);
    }

    /** I file già presenti in `Materiale Studio/`. Elenco vuoto = non lo sappiamo. */
    async function _materialiEsistenti(vaultPath) {
        try {
            const api = window.electronAPI;
            if (!api || !api.vaultMaterialsList) return [];
            const res = await api.vaultMaterialsList({ vaultPath: vaultPath });
            return (res && res.ok && Array.isArray(res.files)) ? res.files.map(f => f.name) : [];
        } catch (e) { return []; }
    }

    /* Chiede la parte di nome scelta dal docente. Il nome che ne risulta si vede
       mentre si scrive — un campo che dice solo «aggiungi un nome» costringe a
       immaginarsi il file che ne esce.
       → Promise<string|null> (null = ha annullato: non si scrive e non si stampa) */
    /* COPIA DEL MAZZO DA UN NOME NUOVO (0128, allargamento 16; Giacomo, 27/10: «permetti anche di salvare e visualizzare
       nell'elenco dei materiali FLASHCARD più versioni delle carte», poi «Copia del mazzo»). Solo per i documenti che
       vengono da un set (flashcard e quiz): un nome diverso da quello del mazzo è una COPIA del mazzo, come «Fai una
       copia» di ELABORA (`MappAIClona.clonaSet`), con la sua riga e il suo PDF. In ELABORA restano solo le sorgenti
       (decisione dell'11/8): un PDF col nome cambiato e nessun mazzo dietro non si vedeva.
       → { tipo: 'file' } (non è un mazzo) · 'stesso' · 'copia' (+ nome) · 'duplicato' · 'vuoto' */
    function _genereCopia() {
        const k = _genereFile().kind;
        return k === 'flashcards' ? 'Flashcard' : k === 'quiz_tf' ? 'Quiz V/F' : k === 'quiz_mc' ? 'Quiz MC' : '';
    }
    function _cloniDelGenere() {
        const s = _appState(), mode = _srcSet && _srcSet.mode;
        return ((s && s.db && s.db.studySets) || []).filter(function (x) { return x && x.id !== (_srcSet && _srcSet.id) && x.mode === mode; })
            .map(function (x) { return String(x.clone || ''); });
    }
    function _esitoNome(prima, scelto) {
        const CL = window.MappAIClona;
        if (!_srcSet || !CL || !_genereCopia()) return { tipo: 'file' };
        const a = CL.pulisci(prima), b = CL.pulisci(scelto);
        if (a.toLowerCase() === b.toLowerCase()) return { tipo: 'stesso' };
        if (!b) return { tipo: 'vuoto' };
        const v = CL.valida(b, _genereCopia(), _cloniDelGenere());
        return v.ok ? { tipo: 'copia', nome: v.nome } : { tipo: 'duplicato', nome: b };
    }
    function _faiCopia(nome) {
        const s = _appState(), CL = window.MappAIClona;
        const base = DE().applyToSet(_srcSet, _doc);
        if (_doc && _doc.tipografia) base.tipografia = Object.assign({}, _doc.tipografia);   // la copia parte dalla tipografia del mazzo
        const nuovo = CL.clonaSet(base, nome, {
            id: 'set_' + Date.now() + '_' + Math.floor(Math.random() * 1e4), genere: _genereCopia(), data: new Date().toISOString()
        });
        s.db.studySets = s.db.studySets || [];
        s.db.studySets.push(nuovo);
        /* da qui l'editor lavora sulla copia: il mazzo di partenza resta com'era all'ultimo salvataggio */
        _srcSet = nuovo;
        if (_doc) _doc.title = nuovo.title;
        _ultimoSet = nuovo.id;
    }

    /* 0128, allargamento 12 (Giacomo, 27/10: «Sempre «Che nome dai…»»): `proprio` = il nome che il documento ha già;
       sta nel campo, e lasciato com'è riscrive il file del materiale senza un secondo modale */
    function _nomeUscita(nome, senzaCopia, pdf) {
        const proposto = _componiNome(nome, senzaCopia);
        return pdf ? proposto.replace(/\.[^.]+$/, '') + '.pdf' : proposto;
    }
    function _chiediNomeFile(esistenti, proprio, pdf) {
        proprio = proprio || '';
        const MM = window.MappAIModal;
        const ph = t('de_nome_ph', 'ripasso finale, verifica 2B, …');
        if (!MM || !MM.open) {
            const v = window.prompt(t('de_nome_titolo', 'Che nome dai a questo materiale?') +
                '\n' + _nomeUscita('', true, pdf), proprio);
            return Promise.resolve(v === null ? null : v);
        }
        return MM.open({
            titolo: t('de_nome_titolo', 'Che nome dai a questo materiale?'),
            icona: 'file-pen',
            taglia: 's',
            sezioni: [{
                testo: t('de_nome_testo', 'La prima parte del nome la mette MappAI: dice che materiale è e di quale mappa. Tu aggiungi come lo riconoscerai — puoi anche lasciare vuoto.'),
                campi: [{ id: 'nome', tipo: 'testo', etichetta: ph, valore: proprio }]
            }],
            azioni: [
                { id: 'no', etichetta: t('de_cancel', 'Annulla') },
                { id: 'si', etichetta: t('de_nome_ok', 'Salva'), icona: 'save', ruolo: 'primario' }
            ],
            /* Il nome finale si aggiorna sotto le dita. `suApertura` e non
               `__campo`: quell'evento nasce da `change`, che su un campo di testo
               scatta al BLUR — e il blur lo produce il clic sul bottone, che
               ridisegnerebbe il modale sotto il dito prima che il clic arrivi. */
            suApertura: function (box) {
                const inp = box.querySelector('#mmf-nome');
                if (!inp) return;
                const out = document.createElement('span');
                out.className = 'mm-hint de-nome-out';
                const dipingi = function () {
                    const n = _nomeUscita(inp.value, true, pdf);
                    const e = _esitoNome(proprio, inp.value);
                    /* allargamento 16: per un mazzo la riga dice se il nome resta, fa una copia o non si può usare */
                    let nota = '', avviso = false;
                    if (e.tipo === 'copia') nota = t('de_nome_copia', 'nome nuovo: nasce una copia, con la sua riga in ELABORA');
                    else if (e.tipo === 'duplicato') { nota = t('de_nome_dup', 'esiste già una copia con questo nome'); avviso = true; }
                    else if (e.tipo === 'vuoto') { nota = t('de_nome_vuoto', 'serve un nome: è quello che lega il PDF al mazzo'); avviso = true; }
                    else if (e.tipo === 'stesso') nota = _collide(n, esistenti) ? t('de_nome_stesso', 'sostituisce il PDF di questo materiale') : '';
                    else if (_collide(n, esistenti)) { nota = t('de_nome_gia', 'un file con questo nome c\'è già'); avviso = true; }
                    out.textContent = n + (nota ? '  · ' + nota : '');
                    out.style.color = avviso ? '#b45309' : '';
                };
                inp.addEventListener('input', dipingi);
                dipingi();
                (inp.closest('.mm-campo-riga') || inp.parentNode).appendChild(out);
            }
        }).then(function (r) { return (r && r.azione === 'si') ? String(r.valori.nome || '') : null; });
    }

    /* Il nome c'è già. Si DICE e si lascia scegliere — decidere al posto suo
       vorrebbe dire o cancellare un file che non si sapeva ci fosse, o
       riempire la cartella di « · 02» che nessuno ha chiesto.
       → Promise<string|null>: il nome con cui scrivere, oppure null (rinuncia). */
    async function _risolviCollisione(fileName, esistenti) {
        const alt = PC() ? PC().nomeLibero(fileName, esistenti) : null;
        const MM = window.MappAIModal;
        if (!MM || !MM.open) {
            if (confirm(t('de_coll_confirm', 'Un file con questo nome c\'è già. Vuoi sovrascriverlo?') + '\n\n' + fileName)) return fileName;
            return alt || null;
        }
        const azioni = [{ id: 'no', etichetta: t('de_cancel', 'Annulla') }];
        if (alt) azioni.push({ id: 'accanto', etichetta: t('de_coll_accanto', 'Salva accanto'), ruolo: 'primario' });
        azioni.push({ id: 'sovra', etichetta: t('de_coll_sovra', 'Sovrascrivi'), ruolo: 'distruttivo' });
        const r = await MM.open({
            titolo: t('de_coll_titolo', 'Un file con questo nome c\'è già'),
            icona: 'alert-triangle',
            taglia: 's',
            /* Senza l'alternativa l'unica azione affermativa è quella che
               cancella un file: Invio non deve poterla scegliere per inerzia.
               Con l'alternativa il primario è «Salva accanto», ed è giusto che
               Invio prenda la strada che non perde niente. */
            invio: !!alt,
            sezioni: [{
                testo: alt
                    ? t('de_coll_testo', '«{n}» è già nella cartella della mappa. Posso sovrascriverlo — quello che c\'è ora si perde — oppure salvare accanto come «{a}».')
                        .replace('{n}', fileName).replace('{a}', alt)
                    : t('de_coll_testo_pieno', '«{n}» è già nella cartella della mappa, e ci sono già troppe varianti dello stesso nome per aggiungerne un\'altra. Posso solo sovrascriverlo, oppure lasciar perdere e dargli un altro nome.')
                        .replace('{n}', fileName)
            }],
            azioni: azioni
        });
        const a = r && r.azione;
        if (a === 'sovra') return fileName;
        if (a === 'accanto') return alt;
        return null;
    }

    /* Che cosa finisce su disco per il documento aperto, dato il nome del file.
       → { vaultPath, relPath, text|base64 } oppure null (con l'avviso già dato).
       ⚠️ Il quiz esce in PDF, ma se il motore headless non c'è si ripiega
       sull'HTML: l'estensione cambia QUI, quindi la collisione va controllata
       dopo — sul nome che finisce davvero sul disco. */
    async function _payloadFile(vaultPath, fileName, pdf) {
        const rel = 'Materiale Studio/' + fileName;
        /* I byte del carattere del documento, PRIMA di costruire il foglio (allargamento 14; Giacomo, 27/10: «il font usato
           per il PDF non appartiene al set di font di MappAI»). Al via si caricano solo quelli del carattere dell'app: per
           un altro, `styleDocumento` scriveva un indirizzo file:// che la finestra di printToPDF (origine data:) non legge,
           e il PDF usciva in Helvetica. Con i byte in memoria il carattere entra nel documento. */
        try {
            if (window.MappAIFont && window.MappAIFont.precaricaIncorporabile) await window.MappAIFont.precaricaIncorporabile(_fontCorrente() || undefined);
        } catch (e) { /* senza, il ripiego di prima */ }
        if (_kind === 'nodesheet') {
            const res = await window.printAllNodeLabels(_nsPrintOpts({ toDisk: { vaultPath: vaultPath } }));
            if (!res || !res.ok || !res.base64) { toast(t('de_ns_pdf_ko', 'PDF del foglio nodi non generato.'), 'error'); return null; }
            return { vaultPath: vaultPath, relPath: rel, base64: res.base64 };
        }
        if (_kind === 'causal') {
            /* La convenzione dice `.pdf` per la catena, e il file deve essere
               quello che l'estensione promette: PDF dallo STESSO html del
               documento stampabile, con la stessa impaginazione della pipeline
               (A4 verticale — è una colonna di righe «causa → effetto», non una
               tabella larga). Senza il motore headless si ripiega sull'HTML,
               cambiando anche l'estensione. */
            const html = _ccHtml();
            if (window.electronAPI.htmlToPdf) {
                const res = await window.electronAPI.htmlToPdf({ html: html, options: { pageSize: 'A4', landscape: false } });
                if (res && res.ok && res.base64) return { vaultPath: vaultPath, relPath: rel, base64: res.base64 };
            }
            return { vaultPath: vaultPath, relPath: rel.replace(/\.pdf$/i, '.html'), text: html };
        }
        if (_kind === 'synthesis') {
            if (!_synHaTesto()) return null;
            // `foglio` viaggia a parte e NON entra nella richiesta IPC: serve
            // dopo la scrittura, per la contabilità della voce naturale.
            const foglio = _synFoglio();
            if (pdf) {
                const res = await window.electronAPI.htmlToPdf?.({ html: foglio.text, options: { pageSize: 'A4', landscape: false } });
                if (!res?.ok || !res.base64) { toast(t('de_pdf_ko', 'Impossibile creare il PDF.'), 'error'); return null; }
                return { vaultPath, relPath: rel, base64: res.base64 };
            }
            return { vaultPath: vaultPath, relPath: rel, text: foglio.text, foglio: foglio };
        }
        if (_kind === 'openq') {
            /* Come i quiz: il file che resta nella cartella è la copia del
               DOCENTE, con le tracce. La copia per gli allievi si ottiene da
               «Stampa → Senza tracce». */
            const chat = _appState()?.extractionMode === 'materiali-chat';
            const htmlOq = _openqHtml(!chat);
            /* il gemello `.html` in Sorgenti/ segue le correzioni del docente (6/9) */
            try {
                if (vaultPath && !chat && window.MappAIQuizPrint && window.MappAIQuizPrint.scriviSorgente) await window.MappAIQuizPrint.scriviSorgente(vaultPath, fileName, htmlOq);
            } catch (e) { console.warn('[DocEditor] sorgente domande aperte:', e && e.message); }
            if (window.electronAPI.htmlToPdf) {
                const r = await window.electronAPI.htmlToPdf({ html: htmlOq, options: { landscape: false } });
                if (r && r.ok && r.base64) return { vaultPath: vaultPath, relPath: rel, base64: r.base64 };
            }
            return { vaultPath: vaultPath, relPath: rel.replace(/\.pdf$/i, '.html'), text: htmlOq };
        }
        /* Il PDF del quiz segue le spunte del documento corrente. La copia per
           gli allievi parte dal set tramite Stampa o condivisione QR. */
        /* 0128, allargamento 12 (Giacomo, 27/10: «Il foglio scelto»): il PDF delle flashcard nella cartella è il foglio
           dell'anteprima — «1 faccia» il pieghevole, «2 facce» fronte e retro col lato scelto —, lo stesso della stampante.
           Prima era sempre il foglio HTML pieghevole, e l'anteprima mostrava un formato diverso da quello scelto. */
        if (_kind === 'flashcards' && typeof window.printFlashcardSheet === 'function') {
            const fc = await window.printFlashcardSheet(_flashOpzioni(fileName, { toDisk: { vaultPath } }));
            if (!fc || !fc.ok || !fc.base64) { toast(t('de_fc_pdf_ko', 'PDF delle flashcard non generato.'), 'error'); return null; }
            if (fc.avvisi && fc.avvisi.messaggio) toast(fc.avvisi.messaggio, 'info');
            return { vaultPath: vaultPath, relPath: rel, base64: fc.base64 };
        }
        const html = _quizHtml(true, false);
        if (window.electronAPI.htmlToPdf) {
            // Il foglio flashcard è orizzontale: senza questo flag printToPDF lo
            // impagina in verticale e le carte escono tagliate.
            const res = await window.electronAPI.htmlToPdf({ html: html, options: { landscape: _flashLandscape() } });
            if (res && res.ok && res.base64) return { vaultPath: vaultPath, relPath: rel, base64: res.base64 };
        }
        return { vaultPath: vaultPath, relPath: rel.replace(/\.pdf$/i, '.html'), text: html };
    }

    /* Il documento si salva DOVE VIVE: quiz e flashcard nei set di studio del
       progetto, il foglio dei nodi e la catena nel progetto, la sintesi in
       memoria nell'archivio. Il file in «Materiale Studio» è un'altra cosa —
       è la copia che si stampa e si consegna — e scrivere solo quello lascerebbe
       il lavoro fuori dal progetto: riaprendo la mappa le correzioni non ci
       sarebbero più.
       ⚠️ Unica eccezione: la sintesi aperta DA un file. Lì il posto in cui vive
       è il file stesso, e chiamare anche `save()` lo scriverebbe due volte — la
       seconda con un altro nome.
       → false = il salvataggio ha rinunciato, e l'ha già detto. */
    async function _salvaDoveVive() {
        if (_origine() && !_chatRef()) return true;
        try { await save(); }
        catch (e) {
            toast(t('de_exit_ko', 'Salvataggio non riuscito: resto nel documento.') +
                (e && e.message ? ' (' + e.message + ')' : ''), 'error');
            return false;
        }
        return !_dirty;
    }

    /* Chiede il nome, salva il documento, scrive il file e lo annuncia.
       → Promise<boolean|null>: true = scritto · false = non si è potuto
       scrivere il file (l'utente lo sa, e si stampa lo stesso) · null = si è
       rinunciato, quindi non si stampa nemmeno. */
    async function _salvaConNome(o) {
        const s = _appState();
        const pdf = !!o?.pdf;
        if (s?.extractionMode === 'materiali-chat' && !o?.chiedi) {
            return await _salvaDoveVive() ? (_syn?.data.branchLabel || _doc?.title || null) : null;
        }
        const vaultPath = (_origine() && _origine().vaultPath) || (s && s.activeVaultPath);
        const puoScrivere = !!(window.electronAPI && window.electronAPI.saveVaultFile && vaultPath);
        if (!puoScrivere) {
            if (pdf) {
                toast(t('de_pdf_vault_required', 'Per salvare il PDF apri un progetto con una cartella.'), 'info');
                return false;
            }
            // Senza cartella (o fuori dall'app desktop) il file non si può
            // scrivere, ma il documento sì: quello va salvato comunque.
            toast(window.electronAPI && window.electronAPI.saveVaultFile
                ? t('de_print_no_vault', 'Questa mappa non ha ancora una cartella: stampo senza salvare il file.')
                : t('de_print_no_app', 'Fuori dall\'app desktop non posso salvare il file: stampo e basta.'), 'info');
            return (await _salvaDoveVive()) ? false : null;
        }
        const esistenti = await _materialiEsistenti(vaultPath);
        /* 🐛 13/8: il nome si chiedeva SEMPRE, anche a chi lo aveva appena dato
           creando il documento — «Salva ed Esci» lo richiedeva daccapo, e
           lasciandolo vuoto il file perdeva il nome scelto un minuto prima.
           Se il documento ne ha già uno, quello vale: si chiede solo a chi non
           l'ha ancora scelto. Il nome si cambia rinominando il documento, non
           salvandolo. */
        // Il nome si chiede PRIMA di scrivere qualunque cosa: annullarlo deve
        // poter voler dire «lascia tutto com'era».
        /* ⚠️ Quando il nome c'è già si passa la stringa VUOTA, non il nome: la
           parte fissa che `_pezziNome` compone lo contiene di suo (arriva da
           `_cloneCorrente`), e ripeterlo qui darebbe
           «Quiz-MC-Mappa-test-test.pdf». */
        /* 0128, allargamento 12: con `o.chiedi` («PDF») il nome si chiede SEMPRE, col nome che il documento ha già
           scritto nel campo; lasciato com'è è il file del materiale, e si riscrive senza «c'è già» */
        const prima = _cloneCorrente();
        const chiedi = !!(o && o.chiedi) || !prima;
        const scelto = chiedi ? await _chiediNomeFile(esistenti, prima, pdf) : '';
        if (scelto === null) return null;                    // annullato: niente stampa
        const suo = !!prima && chiedi && scelto === prima;
        if (chiedi) {
            const e = _esitoNome(prima, scelto);
            if (e.tipo === 'duplicato') { toast(t('ec_clona_dup', 'Esiste già una copia con questo nome.'), 'warning'); return null; }
            if (e.tipo === 'vuoto') { toast(t('de_nome_vuoto_t', 'Serve un nome: è quello che lega il PDF al mazzo.'), 'warning'); return null; }
            if (e.tipo === 'copia') _faiCopia(e.nome);
        }
        if (!await _salvaDoveVive()) return null;            // ha rinunciato: niente stampa

        let payload;
        try { payload = await _payloadFile(vaultPath, _nomeUscita(scelto, chiedi, pdf), pdf); }
        catch (e) { toast(t('de_pdf_ko', 'Impossibile creare il PDF.') + ' ' + e.message, 'error'); return false; }
        if (!payload) return false;
        if (pdf && !payload.base64) { toast(t('de_pdf_ko', 'Impossibile creare il PDF.'), 'error'); return false; }

        // La collisione si controlla sul nome VERO (l'estensione può essere
        // cambiata costruendo il payload).
        let nomeVero = payload.relPath.split('/').pop();
        if (!suo && _collide(nomeVero, esistenti)) {
            const deciso = await _risolviCollisione(nomeVero, esistenti);
            if (!deciso) return null;                        // rinuncia: niente stampa
            nomeVero = deciso;
            payload.relPath = 'Materiale Studio/' + deciso;
        }

        const sorgenteSintesi = pdf && _kind === 'synthesis' && _origine();
        if (sorgenteSintesi && _dirty) {
            await _saveSynthesisFile();
            if (_dirty) return false;
        }
        try {
            const out = await window.electronAPI.saveVaultFile({
                vaultPath: payload.vaultPath, relPath: payload.relPath,
                text: payload.text, base64: payload.base64
            });
            if (!out || !out.ok) {
                toast(t('de_vault_ko', 'Salvataggio nel vault non riuscito') + (out && out.error ? ': ' + out.error : ''), 'error');
                return false;
            }
        } catch (e) {
            toast(t('de_vault_ko', 'Salvataggio nel vault non riuscito') + ': ' + e.message, 'error');
            return false;
        }

        // Contabilità della sintesi: da qui in poi il documento vive in QUESTO
        // file (un salvataggio successivo non deve tornare su quello di prima),
        // e se la voce naturale è caduta si dice — è un file in meno da dare
        // agli allievi, non un dettaglio interno.
        let audioPerso = false;
        if (payload.foglio) {
            audioPerso = payload.foglio.audioPerso;
            _syn.data = Object.assign({}, payload.foglio.data, {
                fromVault: { vaultPath: vaultPath, relPath: payload.relPath }
            });
            _syn.base = JSON.parse(JSON.stringify(_syn.blocks));
            if (audioPerso) _syn.vaultAudio = null;
        }
        // Chi scrive su disco lo DICE, o gli elenchi già aperti continuerebbero
        // a mostrare quello che c'era prima.
        try {
            if (window.MappAIVaults) window.MappAIVaults.segnala('file-scritto', { vaultPath: vaultPath, relPath: payload.relPath });
        } catch (e) { /* canale assente: la scrittura è comunque avvenuta */ }
        _ultimoScritto = sorgenteSintesi ? sorgenteSintesi.relPath : payload.relPath;
        if (!pdf) _dirty = false;
        _paintDirty();
        toast(t('de_print_saved', '✓ {n} salvato in Materiale Studio').replace('{n}', nomeVero) +
            (audioPerso ? ' — ' + t('de_print_audio', 'il testo è cambiato: la voce naturale va rigenerata') : ''), 'success');
        /* Ritorna il NOME con cui il file è stato scritto, non `true`: chi
           stampa deve poterlo riusare. Foglio dei nodi e flashcard escono da
           jsPDF, che apre il dialogo di salvataggio del sistema con un nome
           SUO — e il docente si vedeva proposta una cosa diversa da quella che
           aveva appena scelto. È una stringa, quindi resta vera per i due
           chiamanti che guardano solo `=== null`. */
        return nomeVero;
    }

    // ── uscite: stampa / esporta ────────────────────────────────────────────
    // includeBar:false = niente barra «Stampa/Chiudi» in cima: serve per il PDF
    // (la barra è no-print a schermo, ma nel PDF via printToPDF resterebbe).
    function _quizHtml(includeAnswers, includeBar) {
        const set = DE().applyToSet(_srcSet || { id: _doc.id, title: _doc.title }, _doc);
        /* `font` viaggia col documento fino alla RESA: il foglio stampato e il
           PDF escono nel carattere scelto qui, non in quello dell'app. */
        const conSoluzioni = includeAnswers !== false && (_kind !== 'quiz' ||
            (!set.stampaNascondiSoluzioni && !DE().isPoll(_doc.items)));
        const opts = { includeAnswers: conSoluzioni, includeBar: includeBar !== false,
                       font: _fontCorrente() };
        const s = _appState();
        if (s?.extractionMode === 'materiali-chat') Object.assign(opts, { mapName: s.rootNodeLabel, classe: s.vaultClasse, materia: s.vaultMateria });
        return (_kind === 'flashcards')
            ? window.buildFlashcardSetHtml(set, opts)
            : window.buildQuizSetHtml(set, opts);
    }

    /* «Stampa» chiede il nome, salva e POI stampa (Giacomo, 9/8). Prima erano
       due gesti — «Nel vault» e «Stampa» — e nessuno dei due diceva che il file
       stava per prendere un nome deciso dal codice e sovrascrivere quello che
       c'era. Su un documento non modificato non si chiede niente: il file
       esiste già o la stampa è quella effimera di sempre. */
    async function print() {
        /* 13/8: stampare non scrive più niente nella cartella — la copia è
           effimera, come la stampa di una pagina qualunque. Il file lo fa
           «Crea PDF», che è un gesto dichiarato.
           I problemi del documento si contestano QUI, perché è qui che finisce
           su carta: salvando invece no, un documento a metà è normale. */
        if (!await _problemiAccettati()) return;
        /* Il nome del file proposto dal dialogo di sistema (foglio nodi e
           flashcard escono da jsPDF) resta quello canonico: `_stampaOra` lo
           compone da sé quando non gliene passiamo uno. */
        return _stampaOra(null);
    }

    /* I problemi del documento, chiesti una volta sola e nel posto giusto.
       ⚠️ Un documento MAI salvato non si contesta: appena creato è vuoto per
       definizione, e la domanda avrebbe una risposta sola. */
    async function _problemiAccettati(pdf) {
        let problemi = [];
        try {
            if (_kind === 'openq') problemi = DE().validateOpenDoc(_doc, { senzaMappa: _appState()?.extractionMode === 'materiali-chat' }) || [];
            else if (_doc) problemi = DE().validateDoc(_doc) || [];
        } catch (e) { problemi = []; }
        if (!problemi.length) return true;
        const domanda = pdf === 'scarica' ? t('de_download_anyway', 'Scaricare comunque il PDF?') :
            pdf ? t('de_pdf_anyway', 'Salvare comunque il PDF?') : t('de_print_anyway', 'Stampare comunque?');
        return await _chiedi(
            t('de_problems', 'Il documento ha dei problemi:') + '\n\n' +
            problemi.slice(0, 6).map(p => '• ' + p.msg).join('\n') +
            (problemi.length > 6 ? '\n…' : '') + '\n\n' + domanda,
            pdf === 'scarica' ? t('pdf_scarica', 'Scarica') : pdf ? t('de_nome_ok', 'Salva') : t('de_print_anyway_ok', 'Stampa comunque'),
            { iconaConferma: pdf === 'scarica' ? 'file-down' : pdf ? 'save' : 'printer', soloIcona: !pdf });
    }

    /* `nome` = come si chiama il file appena scritto in `Materiale Studio/`.
       Serve solo ai due generi che escono da jsPDF (foglio dei nodi e
       flashcard): lì «stampare» apre il dialogo di salvataggio del sistema, e
       senza questo si proponeva un nome inventato dal motore di stampa invece
       di quello scelto dal docente. Quiz, sintesi e catena aprono una finestra:
       non c'è nessun nome file di mezzo. */
    function _stampaOra(nome) {
        /* 🐛 12/8/26 — SENZA MODIFICHE IN SOSPESO NON SI CHIEDE NIENTE, e fin qui
           è giusto: il file esiste già. Ma allora `nome` resta vuoto, e i due
           generi che passano da jsPDF ripiegavano sul nome che il motore di
           stampa si inventa — «Foglio-nodi-<Mappa> (rivisto).pdf» — che non sa
           né della COPIA né del dettaglio, quindi propone un file diverso da
           quello che sta nella cartella. È il gemello del difetto chiuso
           l'11/8: là il ramo «salva», qui il ramo «stampa e basta».
           Il nome canonico lo sa già `_componiNome`, che passa da
           `buildFileName` con il nome della copia (`_cloneCorrente`). */
        if (!nome && (_kind === 'nodesheet' || _kind === 'flashcards')) {
            try { nome = _componiNome(''); } catch (e) { /* ripiego del motore */ }
        }
        if (_kind === 'nodesheet') return _printNodeSheet(nome);
        if (_kind === 'openq') return openOpenqModal();
        // La catena ha una resa sola: il documento vero, con modalità esercizio
        // e stampa dentro. Aprirlo archivia anche la versione mostrata.
        if (_kind === 'causal') return CCU().openDoc(_ccChains(), { autoPrint: true, font: _fontCorrente() });
        if (_kind === 'synthesis') {
            return _openPrintable(_synFoglio().text);
        }
        if (_kind === 'flashcards') return openFlashModal(nome);
        openAnswersModal();
    }

    /* ── LA CORNICE CONDIVISA nell'ANTEPRIMA (mappai-doc-head.js, 11/8/26) ──
       L'anteprima dell'editor è un'imitazione del foglio stampato: se la testata
       cambia di là e non di qua, l'editor mostra un documento che non esiste.
       Qui si prendono le REGOLE (così i chip sono gli stessi pixel) e i due chip
       di CONTESTO. Il titolo resta scritto dall'editor: è modificabile, e
       `testata()` produce markup fermo.
       Fuori: il foglio dei NODI e le FLASHCARD, che restano com'erano. */
    function _deDH() { return (typeof window !== 'undefined' && window.MappAIDocHead) || null; }
    function _deCornice() {
        const DH = _deDH();
        return DH ? DH.stile({ accento: '#4f46e5', pagina: false }) : '';
    }
    function _deChip() {
        const DH = _deDH();
        if (!DH) return '';
        const c = DH.contestoAttivo();
        if (!c.classe && !c.materia) return '';
        return '<div class="mm-dh__r">' +
            (c.classe ? '<span class="mm-dh__c mm-dh__c--cls">' + DH.esc(DH.nomeClasse?.(c.classe) ?? c.classe) + '</span>' : '') +
            (c.materia ? '<span class="mm-dh__c mm-dh__c--mat">' + DH.esc(c.materia) + '</span>' : '') +
            '</div>';
    }

    function _openPrintable(html) {
        if (window.MappAIStudyExport && window.MappAIStudyExport.openPrintable) {
            return window.MappAIStudyExport.openPrintable(html, { autoPrint: true });
        }
        const w = window.open('', '_blank');
        if (!w) { toast(t('de_popup', 'Popup bloccato'), 'warning'); return; }
        w.document.write(html); w.document.close();
        w.focus(); w.print();
    }

    // Modale «con o senza soluzioni» (stesso pattern usato da INSEGNA).
    function openAnswersModal() {
        if (_doc?.stampaNascondiSoluzioni || (_doc && DE().isPoll(_doc.items))) return _openPrintable(_quizHtml(false));
        _modal(t('de_print_quiz', 'Stampa il quiz'), t('de_print_quiz_sub', 'Il foglio soluzioni va in una pagina a parte, in coda.'),
            '<label class="de-radio"><input type="radio" name="de-ans" value="1" checked><span><b>' +
            esc(t('de_with_answers', 'Con soluzioni')) + '</b><small>' + esc(t('de_with_answers_d', 'Copia del docente: domande + foglio soluzioni.')) + '</small></span></label>' +
            '<label class="de-radio"><input type="radio" name="de-ans" value="0"><span><b>' +
            esc(t('de_no_answers', 'Senza soluzioni')) + '</b><small>' + esc(t('de_no_answers_d', 'Copia per gli allievi. Seleziona Ometti alternative per nasconderle.')) + '</small></span></label>',
            function (root) {
                const withAns = root.querySelector('input[name="de-ans"]:checked').value === '1';
                _openPrintable(_quizHtml(withAns));
            });
    }

    /* Le due copie del foglio di domande aperte: quella del docente porta le
       TRACCE di correzione in coda, quella per gli allievi no — ed è la stessa
       scelta del quiz, con le stesse parole. */
    function openOpenqModal() {
        _modal(t('de_print_oq', 'Stampa le domande aperte'), t('de_print_oq_sub', 'Le tracce di correzione vanno in una pagina a parte, in coda.'),
            '<label class="de-radio"><input type="radio" name="de-oq" value="1" checked><span><b>' +
            esc(t('de_with_guides', 'Con le tracce')) + '</b><small>' + esc(t('de_with_guides_d', 'Copia del docente: domande + tracce di correzione.')) + '</small></span></label>' +
            '<label class="de-radio"><input type="radio" name="de-oq" value="0"><span><b>' +
            esc(t('de_no_guides', 'Senza tracce')) + '</b><small>' + esc(t('de_no_guides_d', 'Copia per gli allievi: solo le domande e le righe per scrivere.')) + '</small></span></label>',
            function (root) {
                const withG = root.querySelector('input[name="de-oq"]:checked').value === '1';
                _openPrintable(_openqHtml(withG));
            });
    }

    // Modale foglio flashcard: formato + fronte/retro.
    /* Le opzioni del foglio flashcard: le stesse per la stampante e per «PDF» (0128, allargamento 12) */
    function _flashOpzioni(nome, destinazione = { stampa: true }) {
        const s = _appState();
        return {
            items: _doc.items,
            title: _doc.title || (_srcSet && _srcSet.title) || 'Flashcard',
            mapName: (s && s.rootNodeLabel) || '',
            fmt: _flashFmt,
            backside: _flashBack,
            /* 0133: la forma vince sul fronte e retro (il foglio non fa la pagina del retro) */
            forma: _flashA6 ? ((window.MappAIPrintLayout && window.MappAIPrintLayout.FORMA_A6) || 'piega-a6') : null,
            lato: _flashLato,
            /* il carattere del documento (allargamento 14): senza, il foglio usciva nel carattere dell'app */
            font: _fontCorrente(),
            fileName: nome || null,
            ...destinazione
        };
    }
    function openFlashModal(nome) {
        /* 0133: «A6 piegata» non ha una pagina del retro, un lato di ribaltamento né un foglio di prova: la finestra dice
           la forma e stampa */
        if (_flashA6) {
            _modal(t('de_flash_sheet', 'Foglio flashcard'), t('de_flash_a6_sub', 'A4 verticale, a una faccia, 2 carte per foglio: si taglia attorno alla coppia e si piega in mezzo, con la stampa fuori.'),
                '', async function () { await window.printFlashcardSheet(_flashOpzioni(nome)); });
            return;
        }
        // Un solo formato: 2×2 verticale (4 carte da 95×133 mm su A4 in piedi).
        // Niente scelta da fare — il foglio è quello, e le soglie di caratteri
        // mostrate nell'editor valgono per quel formato.
        _modal(t('de_flash_sheet', 'Foglio flashcard'), t('de_flash_sheet_sub', 'A4 verticale, 4 carte per foglio, con linee di taglio.'),
            '<label class="de-radio"><input type="checkbox" id="de-back"' + (_flashBack ? ' checked' : '') + '><span><b>' +
            esc(t('de_duplex', 'Pagina retro separata (stampa fronte/retro)')) + '</b><small>' +
            esc(t('de_duplex_d', 'Senza: domanda sopra e risposta sotto, con la piega a metà carta.')) + '</small></span></label>' +
            /* 0128 (Giacomo, 26/10: il fronte/retro «Riapro e si rifinisce»): il lato su cui la stampante gira il
               foglio decide dove cade ogni risposta; il foglio di prova lo verifica prima di stampare il mazzo */
            '<div class="de-sec-title">' + esc(t('de_flip_title', 'Lato di ribaltamento (fronte/retro)')) + '</div>' +
            '<label class="de-radio"><input type="radio" name="de-lato" value="lungo"' + (_flashLato !== 'corto' ? ' checked' : '') + '><span><b>' +
            esc(t('de_flip_long', 'Lato lungo')) + '</b><small>' + esc(t('de_flip_long_d', 'Il foglio si gira come un libro: è il modo più comune.')) + '</small></span></label>' +
            '<label class="de-radio"><input type="radio" name="de-lato" value="corto"' + (_flashLato === 'corto' ? ' checked' : '') + '><span><b>' +
            esc(t('de_flip_short', 'Lato corto')) + '</b><small>' + esc(t('de_flip_short_d', 'Il foglio si gira come un blocco, dall\'alto in basso.')) + '</small></span></label>' +
            '<button type="button" class="pm-btn-cancel" id="de-prova" title="' + esc(t('de_test_sheet', 'Stampa il foglio di prova')) +
                '" aria-label="' + esc(t('de_test_sheet', 'Stampa il foglio di prova')) + '"><i data-lucide="printer" aria-hidden="true" class="w-4 h-4"></i></button>' +
            '<small class="block">' + esc(t('de_test_sheet_d', 'Due pagine con numeri e croci: stampate fronte e retro e guardate in controluce, dicono se il lato è giusto e di quanti millimetri si sposta la stampante.')) + '</small>',
            async function (root) {
                const prima = _flashBack;
                _flashBack = !!root.querySelector('#de-back').checked;
                try { localStorage.setItem('mappai_flash_facce', _facceVal()); } catch (e) { }
                if (prima !== _flashBack) _tipoMazzoCambiato();
                const l = root.querySelector('input[name="de-lato"]:checked');
                _flashLato = (l && l.value === 'corto') ? 'corto' : 'lungo';
                await window.printFlashcardSheet(_flashOpzioni(nome));
            });
        const m = document.getElementById('de-modal');
        const prova = m && m.querySelector('#de-prova');
        if (prova && typeof window.printFlashcardTestSheet === 'function') {
            prova.onclick = function () {
                const l = m.querySelector('input[name="de-lato"]:checked');
                window.printFlashcardTestSheet({ fmt: _flashFmt, lato: (l && l.value === 'corto') ? 'corto' : 'lungo', stampa: true });
            };
        }
    }

    // ── LA VOCE NATURALE NELL'HTML ──────────────────────────────────────────
    // È il file che si consegna all'allievo con DSA, e la voce è il motivo per
    // cui esiste. Finora `exportHtml` chiamava `buildPrintHtml(data)` senza
    // opzioni: l'audio veniva perso in silenzio.

    function _blobToDataUri(blob) {
        return new Promise(function (ok) {
            try {
                const r = new FileReader();
                r.onload = function () { ok(String(r.result || '') || null); };
                r.onerror = function () { ok(null); };
                r.readAsDataURL(blob);
            } catch (e) { ok(null); }
        });
    }
    function _mimeAudio(nome) {
        const e = (/\.([A-Za-z0-9]+)$/.exec(String(nome || '')) || [])[1];
        return ({ mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg' })[String(e).toLowerCase()] || 'audio/mpeg';
    }

    /* La voce naturale del documento aperto, pronta da incorporare.
       → { audioDataUri, audioMime, cues } | null
       ⚠️ L'MP3 scritto dalla pipeline sta ACCANTO al file, e da solo non porta i
       cue del karaoke (li scrive solo chi incorpora l'audio nell'HTML): senza
       cue il lettore ripiega sulla stima proporzionale, che è quello che fa già
       per gli audio più vecchi. Meglio una sincronia approssimata che il
       silenzio. */
    /** Legge un file audio della cartella e lo trasforma in data-URI. */
    async function _audioDalVault(vaultPath, nome, cues) {
        try {
            const res = await window.electronAPI.readVaultFile({ vaultPath: vaultPath, relPath: 'Materiale Studio/' + nome });
            if (!res || !res.ok || !res.base64) return null;
            const mime = _mimeAudio(nome);
            return { audioDataUri: 'data:' + mime + ';base64,' + res.base64, audioMime: mime, cues: cues || null };
        } catch (e) { return null; }
    }

    async function _voceNaturale() {
        const va = _syn && _syn.vaultAudio;
        const fv = _origine();
        const api = window.electronAPI;
        /* 0. REGISTRATA ADESSO, in questa sessione, per questo documento: vince
              su tutto. Stava al posto 3, DOPO l'audio del file aperto e dopo
              l'MP3 che gli sta accanto nella cartella — e quei due, su una
              sintesi che una voce ce l'ha già, arrivavano sempre primi. Il
              risultato era il guasto peggiore possibile qui: si premeva «Voce»,
              si aspettava la registrazione, e l'HTML usciva con la voce
              VECCHIA, muta sulle frasi appena corrette. Misurato il 17/8 su
              «Il Clima», che ha `Sintesi-audio-Il Clima -VERDE.mp3` nel vault:
              l'export riceveva 59 cue del file vecchio invece di quelli nuovi.
              Un blob in memoria non può che essere il più recente: è nato dal
              testo di adesso, e `voceNaturale()` riallinea `_syn.base` con lui. */
        if (_syn && _syn.data && _syn.data._audioBlob) {
            const uriNuovo = await _blobToDataUri(_syn.data._audioBlob);
            if (uriNuovo) return {
                audioDataUri: uriNuovo,
                audioMime: _syn.data._audioBlob.type || 'audio/wav',
                cues: _syn.data._cues || null
            };
        }
        // 1. Audio già INCORPORATO nel file che si è aperto: è già tutto qui.
        if (va && /^data:/i.test(String(va.audioDataUri || ''))) return va;
        /* 2. Il file del vault non incorpora l'audio: lo RICHIAMA per nome,
              perché sta nella cartella accanto (è la forma leggera scelta dalla
              pipeline). Quel percorso relativo, dentro un HTML scaricato in
              «Download», non punta più a niente: qui si va a prendere il file
              vero e lo si incorpora. I cue del karaoke invece ci sono già nel
              documento — ed è la sincronia buona, non la stima. */
        if (va && va.audioDataUri && fv && api && api.readVaultFile) {
            let nome = String(va.audioDataUri);
            try { nome = decodeURIComponent(nome); } catch (e) { /* già in chiaro */ }
            nome = nome.split('/').pop();
            const daFile = await _audioDalVault(fv.vaultPath, nome, va.cues);
            if (daFile) return daFile;
        }
        /* (Il vecchio passo 3 — «generato in questa sessione» — è salito in
           testa come passo 0: vedi lì il perché.) */
        // 4. Il documento non dichiara nessun audio: si cerca l'MP3 fratello.
        if (!fv || !api || !api.readVaultFile) return null;
        const files = await _materialiEsistenti(fv.vaultPath);
        if (!files.length) return null;
        const mappa = _mapName();
        /* I nomi attesi, dal più preciso al più vecchio: la convenzione ha
           cambiato forma (l'MP3 non portava né la mappa né il marcatore della
           taratura) e sul disco di chi usa MappAI da mesi ci sono entrambe. */
        const attesi = (PC() ? [
            PC().buildFileName('tts', null, _tarato(), { mappa: mappa }),
            PC().buildFileName('tts', null, !_tarato(), { mappa: mappa })
        ] : []).concat(['Sintesi-audio.mp3']);
        let nome = null;
        for (let i = 0; i < attesi.length && !nome; i++) {
            nome = files.filter(f => f.toLowerCase() === String(attesi[i]).toLowerCase())[0] || null;
        }
        if (!nome) {
            // Nessuno dei nomi attesi: se nella cartella c'è UNA sola voce, è
            // quella. Se ce ne sono due non si tira a indovinare quale.
            const soli = files.filter(f => /^Sintesi-audio/i.test(f));
            if (soli.length === 1) nome = soli[0];
        }
        if (!nome) return null;
        // Senza cue il lettore ripiega sulla stima proporzionale: è ciò che fa
        // già per gli audio più vecchi, e una sincronia approssimata è meglio
        // del silenzio.
        return _audioDalVault(fv.vaultPath, nome, null);
    }

    /* ── VOCE NATURALE su una sintesi GIÀ ESISTENTE (17/8) ───────────────────
       Il difetto segnalato da Giacomo: la voce si poteva registrare solo nel
       modale che compare SUBITO DOPO la generazione. Riaperta domani
       dall'archivio o dal vault — cioè nel caso normale, perché una sintesi si
       rivede prima di consegnarla — quella strada non c'era più, e con essa
       spariva l'unico modo di dare l'audio a un allievo dislessico.
       Il motore non si riscrive: è `window.generateSynthesisAudio(data)`, lo
       stesso del modale di risultato. Qui si porta solo il documento aperto.
       ⚠️ Il bottone si mostra SEMPRE su una sintesi, e non è un comando inerte
       (invariante 21): quando non può registrare, il motore dice il perché —
       serve la chiave Google, serve l'app desktop, ci sono modifiche da
       salvare. Nasconderlo lascerebbe il docente a chiedersi dove sia finito.
       ⚠️ Registrare NON è salvare: il blob resta nel documento aperto e viaggia
       con HTML / Stampa / Crea PDF, che sono i tre modi in cui esce di qui. */
    async function voceNaturale() {
        if (_kind !== 'synthesis' || !_syn) return;
        if (!window.generateSynthesisAudio) {
            toast(t('de_voce_ko', 'Il generatore della voce naturale non è caricato.'), 'warning');
            return;
        }
        /* Il testo di ADESSO, blocchi rivisti compresi: si registra quello che
           si vede, non la versione con cui la sintesi era nata. */
        const data = Object.assign({}, _syn.data, {
            editedBlocks: JSON.parse(JSON.stringify(_syn.blocks))
        });
        const res = await window.generateSynthesisAudio(data);
        /* Niente `res` = il motore ha già spiegato perché con un toast suo
           (dirty, chiave mancante, fuori dall'app desktop): un secondo avviso
           qui direbbe la stessa cosa con parole diverse. */
        if (!res || !res.blob) return;
        _syn.data._audioBlob = res.blob;
        _syn.data._cues = res.cues || null;
        /* La firma di partenza si RIALLINEA al testo appena registrato: senza,
           `audioStale(_syn.base, _syn.blocks)` continuerebbe a confrontare la
           voce nuova con i blocchi di quando il documento è stato aperto, e su
           una sintesi corretta prima di registrare l'audio verrebbe scartato
           subito come «già superato». */
        _syn.base = JSON.parse(JSON.stringify(_syn.blocks));
        const scritta = await _scriviCopiaParlante(res);
        /* La cache dei clip si svuota SOLO a copia scritta (regola di Giacomo):
           finché quel file non è sul disco i clip servono ancora, ed è proprio
           il caso in cui la scrittura fallisce che non deve costare una seconda
           registrazione da capo. */
        if (scritta && res.chiavi && window.MappAISynthesis && window.MappAISynthesis.svuotaCache) {
            try { await window.MappAISynthesis.svuotaCache(res.chiavi); } catch (e) { }
        }
    }

    /* ── LA COPIA PARLANTE, nella cartella della mappa ───────────────────────
       🐛 Segnalato da Giacomo (17/8): «la generazione della voce inizia ma il
       file non appare in Materiale Studio». Vero: registrare depositava il blob
       in memoria e si fermava lì — a scrivere il file era solo la pipeline. Chi
       registrava dall'editor otteneva una voce che moriva alla chiusura.
       ⚠️ NON si scrive un MP3 accanto al documento: è la decisione del 10/8, e
       la ragione è che un HTML che PUNTA all'MP3 fratello funziona solo finché i
       due file restano nella stessa cartella — via QR, per email o
       nell'anteprima `srcdoc` il riferimento non risolve e il documento ripiega
       in silenzio sulla voce di sistema. L'audio va DENTRO il documento, in un
       SECONDO file (`Sintesi-voce-<Mappa>.html`): l'editabile resta leggero per
       chi corregge, la copia parlante basta a sé stessa per chi la consegna.
       Il nome lo compone `buildFileName('synthesis_voice', …)`, la stessa
       funzione della pipeline: una seconda convenzione qui spegnerebbe il
       riconoscimento per prefisso su cui si reggono gli elenchi per genere.
       ⚠️ `_syn.vaultAudio` NON si tocca: dichiara l'audio del file APERTO, e
       valorizzarlo farebbe incorporare l'audio anche nell'EDITABILE al
       salvataggio successivo — cioè 8 MB da riaprire a ogni ritocco, che è
       esattamente ciò che i due file separati evitano.
       📌 Ri-registrare SOVRASCRIVE, e va bene così: è la voce dello stesso
       documento, rifatta. Passare da `nomeLibero` produrrebbe un
       «Sintesi-voce-… · 02.html» a ogni ripensamento, cioè una cartella piena di
       versioni fra cui il docente dovrebbe indovinare l'ultima. */
    async function _scriviCopiaParlante(res) {
        const BS = window.MappAIBranchSynthesis;
        const s = _appState();
        const vaultPath = (_origine() && _origine().vaultPath) || (s && s.activeVaultPath);
        if (!BS || !PC() || !window.electronAPI || !window.electronAPI.saveVaultFile || !vaultPath) {
            /* Registrata comunque: vive nel documento aperto e finisce in HTML e
               nella stampa. Manca solo il file, e si dice quale manca. */
            toast(t('de_voce_no_vault', 'Voce registrata, ma non ho una cartella dove scrivere la copia parlante: resta nel documento aperto.'), 'warning');
            return false;
        }
        try {
            const uri = await _blobToDataUri(res.blob);
            if (!uri) throw new Error('data-URI vuoto');
            const data = Object.assign({}, _syn.data, {
                editedBlocks: JSON.parse(JSON.stringify(_syn.blocks))
            });
            const html = BS.buildPrintHtml(data, {
                audioDataUri: uri, audioMime: res.mime || 'audio/mpeg', cues: res.cues || null
            });
            const nome = PC().buildFileName('synthesis_voice', null, _tarato(), { mappa: _mapName() });
            const rel = 'Materiale Studio/' + nome;
            const out = await window.electronAPI.saveVaultFile({ vaultPath: vaultPath, relPath: rel, text: html });
            if (!out || !out.ok) throw new Error((out && out.error) || '?');
            /* Chi scrive su disco lo DICE, o gli elenchi già aperti non se ne
               accorgono (stessa regola di `_saveSynthesisFile`). */
            try {
                if (window.MappAIVaults) window.MappAIVaults.segnala('doc-salvato', { vaultPath: vaultPath, relPath: rel });
            } catch (e) { /* canale assente: il file è comunque scritto */ }
            toast(t('de_voce_ok', '✓ Voce registrata — copia parlante scritta: ') + nome, 'success');
            return true;
        } catch (e) {
            /* Degradabile come nella pipeline: la voce c'è comunque nel documento
               aperto, si perde solo la copia su disco — e si dice il perché. */
            toast(t('de_voce_file_ko', 'Voce registrata, ma la copia parlante non è stata scritta: ') + (e.message || e), 'warning');
            return false;
        }
    }

    // Sintesi: export .html (conserva il lettore TTS e la voce naturale).
    async function exportHtml() {
        if (_kind === 'causal') {
            const name = 'Catena-dei-perche-' + String(CCU().mapName()).replace(/[\\/:*?"<>|]/g, '-') + '.html';
            const blobCc = new Blob([_ccHtml()], { type: 'text/html;charset=utf-8' });
            const aCc = document.createElement('a');
            aCc.href = URL.createObjectURL(blobCc); aCc.download = name;
            document.body.appendChild(aCc); aCc.click();
            setTimeout(function () { URL.revokeObjectURL(aCc.href); aCc.remove(); }, 500);
            toast(t('de_cc_html_done', '✓ HTML scaricato'), 'success');
            return;
        }
        const data = Object.assign({}, _syn.data, { editedBlocks: _syn.blocks });
        /* Se il testo è cambiato rispetto alla registrazione, l'audio NON si
           allega: un karaoke fuori sincrono è peggio del silenzio, e non se ne
           accorgerebbe l'insegnante ma l'allievo, da solo, a casa. */
        const stale = DE().audioStale(_syn.base, _syn.blocks);
        const audio = stale ? null : await _voceNaturale();
        if (stale && (_syn.vaultAudio || _syn.data._audioBlob)) {
            toast(t('de_html_stale', 'HTML senza voce naturale: il testo è cambiato dopo la registrazione, va rigenerata.'), 'warning');
        }
        const html = window.MappAIBranchSynthesis.buildPrintHtml(data, audio || {});
        /* Il nome del file è quello della convenzione (`_componiNome`), non
           «Sintesi-» + l'etichetta del ramo: per un documento aperto dal vault
           quell'etichetta È già il nome del file, e ne usciva «Sintesi-Sintesi-…». */
        const name = _componiNome('').replace(/\.[A-Za-z0-9]+$/, '') + '.html';
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
        toast(audio
            ? t('de_html_done_audio', '✓ HTML scaricato — con la voce naturale incorporata')
            : t('de_html_done', '✓ HTML scaricato — il lettore audio resta funzionante'), 'success');
    }

    // Orientamento del foglio da mandare a printToPDF: lo decide la geometria
    // del foglio flashcard (MappAIQuizPrint.flashSheet). I quiz restano verticali.
    function _flashLandscape() {
        if (_kind !== 'flashcards') return false;
        try {
            const QP = window.MappAIQuizPrint;
            return !!(QP && QP.flashSheet && QP.flashSheet().landscape);
        } catch (e) { return false; }
    }

    /* Scrive il foglio in «Materiale Studio». Dalla barra non ci si arriva più —
       il bottone «Nel vault» è stato tolto il 9/8 perché faceva la stessa cosa
       di «Stampa» senza dirlo — ma la funzione resta esposta.
       ⚠️ Non ha più un'implementazione sua: ne aveva una che componeva i nomi
       per conto proprio («Sintesi — <ramo> (rivista).html», «Catena dei perche
       (rivista).html», il quiz col titolo al posto della mappa). Erano nomi nati
       prima che la convenzione fosse una sola, e tenerli in vita voleva dire due
       grafie per lo stesso mestiere: la prossima volta che `buildFileName`
       cambia, una delle due resta indietro — e a restare indietro sarebbe quella
       che nessuno guarda. Ora passa dalla stessa strada di «Stampa»: il nome si
       chiede, la collisione si dichiara, la scrittura si annuncia. */
    async function saveToVault() {
        return _salvaConNome();
    }
    /* «Salva» quando la domanda arriva da FUORI (la console, uscendo da un
       documento con modifiche in sospeso). Passa dalla stessa strada di
       «Stampa» e di «Salva ed Esci»: chiede il nome, avvisa se esiste già, e
       scrive il file — non `save()`, che per quattro generi su cinque tocca
       solo memoria e localStorage e non lascerebbe nessun file.
       → Promise: il nome scritto (stringa) · `false` (documento salvato ma
         file no, ed è già stato detto) · `null` (ha rinunciato: non si esce). */
    async function salvaConNome() {
        return _salvaConNome();
    }

    // ── modale generico (stile .pm-* dell'app) ──────────────────────────────
    function _modal(title, sub, bodyHtml, onOk) {
        const old = document.getElementById('de-modal'); if (old) old.remove();
        const m = document.createElement('div');
        m.id = 'de-modal';
        m.className = 'fixed inset-0 z-[1200] flex items-center justify-center';
        /* 🐛 «Stampa» non faceva NIENTE su quiz e flashcard, e solo dentro la
           console di ELABORA. Non era la stampa: il file veniva scritto e i
           toast comparivano. Era questo pannello, che nasce a z-index 1200
           mentre la console è un modale del motore a 12100 con un riquadro
           opaco a tutto schermo — il foglio si apriva SOTTO, invisibile, e
           prendeva anche il fuoco. La sintesi funzionava perché esce da
           `window.open`: una finestra nuova allo z-index non deve niente.
           Il piano non si calcola: si CHIEDE al motore, che lo fa salire a ogni
           finestra aperta (stesso gesto di `mappai-cabina.js:114`). Un numero
           fisso più alto tornerebbe a sbagliare appena si impila un modale in
           più. Fuori dalla console `prossimoZ` non c'è o vale la base, e il
           comportamento storico non cambia. */
        try {
            const MM = window.MappAIModal;
            if (MM && MM.prossimoZ) m.style.zIndex = String(MM.prossimoZ());
        } catch (e) { /* senza motore resta la classe di prima */ }
        // Struttura canonica dei modali dell'app (index.html §11): card bianca +
        // header con pm-icon-wrap/pm-title + pm-section + footer a due bottoni.
        m.innerHTML =
            /* 0122 lotto 4b2: il velo è sul contenitore (MappAIVelo) e il clic fuori non chiude (Giacomo, 23/10): il figlio che faceva da velo non c'è più */
            '<div class="relative bg-white rounded-2xl shadow-2xl w-[92vw] max-w-[560px] max-h-[90vh] overflow-y-auto p-6 space-y-5">' +
            '<div class="flex items-center gap-3">' +
            '<div class="pm-icon-wrap"><i data-lucide="printer" class="w-5 h-5 text-indigo-600"></i></div>' +
            '<div><div class="pm-title">' + esc(title) + '</div><div class="pm-subtitle">' + esc(sub) + '</div></div>' +
            '</div>' +
            '<div class="pm-section space-y-2">' + bodyHtml + '</div>' +
            '<div class="flex gap-3">' +
            '<button type="button" class="pm-btn-cancel" id="de-modal-x">' + esc(t('de_cancel', 'Annulla')) + '</button>' +
            '<button type="button" class="pm-btn-primary" id="de-modal-ok" title="' + esc(t('de_print', 'Stampa')) +
                '" aria-label="' + esc(t('de_print', 'Stampa')) + '"><i data-lucide="printer" class="w-4 h-4" aria-hidden="true"></i></button>' +
            '</div></div>';
        document.body.appendChild(m);
        if (window.safeCreateIcons) window.safeCreateIcons({ root: m });
        const prevFocus = document.activeElement;
        function close() {
            m.remove();
            try { if (prevFocus && prevFocus.focus) prevFocus.focus(); } catch (e) { }
        }
        if (window.MappAIVelo) window.MappAIVelo.monta(m, close);   /* 0122 lotto 4b2: velo, piano, sfondo bloccato ed Esc li fa MappAIVelo (mappai-velo.js) */
        m.querySelector('#de-modal-x').onclick = close;
        m.querySelector('#de-modal-ok').onclick = function () { const r = m; close(); onOk(r); };
        setTimeout(function () { const b = m.querySelector('#de-modal-ok'); if (b) b.focus(); }, 20);
    }

    // ── render ──────────────────────────────────────────────────────────────
    function render() {
        const host = _host();
        if (!host) return;
        host._deCloseBanco?.();
        _injectStyles();
        /* ⚠️ NELLA CONSOLE LA LISTA NON SI DISEGNA MAI (9/8). L'elenco dei
           documenti è la colonna: la lista dell'editor nell'area sarebbe un
           secondo elenco delle stesse cose. Non basta gestire l'uscita dal
           documento (`backToList` lo annuncia): ci si arriva anche quando
           un'apertura FALLISCE — «Catena dei perché» su una mappa senza nessi
           esce con un avviso e l'editor resta in modalità lista, e Giacomo
           vedeva comparire nell'area la vecchia superficie di selezione.
           Qui si chiude la strada in un punto solo, invece di rincorrere ogni
           apertura che può rinunciare. */
        if (_view !== 'doc' && _inConsole()) { host.innerHTML = ''; return; }
        /* 0123 lotto 2b: chi scorre è `.de-sheet-wrap`, che sta DENTRO l'HTML
           riscritto qui sotto: il riquadro nuovo nasceva a scorrimento zero e ogni
           gesto che ridisegna (aggiungi, sposta, elimina, un'opzione, il livello…)
           riportava la vista in cima. Si ricorda dov'era e lo si rimette, ma solo
           se il documento è lo stesso: un documento appena aperto parte dall'alto. */
        const chi = _doc || _syn || _sheet || _kind;
        const prima = (host._deChi === chi) && host.querySelector('.de-sheet-wrap');
        const scorso = prima ? prima.scrollTop : 0;
        host.innerHTML = (_view === 'doc') ? _docHtml() : _listHtml();
        host._deChi = chi;
        if (window.safeCreateIcons) window.safeCreateIcons({ root: host });
        _bind(host);
        _mountTts(host);
        _paintDirty();
        _paintZoom();
        if (_kind === 'nodesheet') _aggiornaLimitiNodi(host);
        if (_kind === 'flashcards') _aggiornaAvvisoFlash(host);
        const dopo = scorso && host.querySelector('.de-sheet-wrap');
        if (dopo) dopo.scrollTop = scorso;
    }

    /**
     * Chip di lettura sul foglio sintesi. Il DOM è stato appena riscritto: i
     * chunk del lettore puntavano ai nodi di prima, quindi si invalida sempre —
     * anche quando il chip non c'è (l'utente potrebbe aver chiuso il documento
     * mentre leggeva).
     */
    function _mountTts(host) {
        try { if (window.MappAITTS && window.MappAITTS.invalidate) window.MappAITTS.invalidate(); } catch (e) {}
        if (_view !== 'doc' || _kind !== 'synthesis') return;
        const slot = host.querySelector('#de-tts-slot');
        if (!slot || !window.MappAITTS || !window.MappAITTS.mountSlot) return;
        try { window.MappAITTS.mountSlot(slot); } catch (e) {}
    }

    function _listHtml() {
        const sets = _sets();
        const quiz = sets.filter(s => DE().kindOfSet(s) === 'quiz');
        const flash = sets.filter(s => DE().kindOfSet(s) === 'flashcards');
        const syn = _synthesisEntries();

        function row(icon, title, meta, onclick, badge) {
            return '<button type="button" class="de-row" onclick="' + onclick + '">' +
                '<i data-lucide="' + icon + '" class="w-4 h-4 text-indigo-400"></i>' +
                '<span class="de-row-t">' + esc(title) + '</span>' +
                (badge ? '<span class="de-row-b">' + esc(badge) + '</span>' : '') +
                '<span class="de-row-m">' + esc(meta) + '</span>' +
                '<i data-lucide="chevron-right" class="w-4 h-4 text-slate-300"></i>' +
                '</button>';
        }
        function group(icon, label, rows, empty) {
            return '<div class="de-group"><div class="de-group-h"><i data-lucide="' + icon + '" class="w-4 h-4 text-indigo-400"></i>' +
                esc(label) + '</div>' + (rows || '<div class="de-empty-row">' + esc(empty) + '</div>') + '</div>';
        }

        return '<div class="de-list">' +
            '<div class="de-list-head">' +
            '<div class="de-list-h">' + esc(t('de_hub_h', 'Documenti da elaborare')) + '</div>' +
            '<div class="de-list-p">' + esc(t('de_hub_p', 'Rivedi quello che l\'AI ha generato prima di darlo in mano alla classe: correggi i testi, togli le domande che non servono, aggiungine di tue. Il foglio che vedi qui è quello che esce dalla stampante.')) + '</div>' +
            '</div>' +
            group('list-checks', t('de_g_quiz', 'Quiz e verifiche'),
                quiz.map(s => row('file-question', s.title || t('de_quiz', 'Quiz'),
                    s.items.length + ' ' + t('de_questions', 'domande'),
                    'MappAIDocEditor.openSet(\'' + _q(s.id) + '\')',
                    DE().isTrueFalse(s.items) ? 'V/F' : (s.type || 'MC'))).join(''),
                t('de_g_quiz_e', 'Nessun quiz generato per questa mappa.')) +
            group('layers', t('de_g_flash', 'Flashcard'),
                flash.map(s => row('layers', s.title || 'Flashcard',
                    s.items.length + ' ' + t('de_cards', 'carte'),
                    'MappAIDocEditor.openSet(\'' + _q(s.id) + '\')')).join(''),
                t('de_g_flash_e', 'Nessun set di flashcard.')) +
            group('scissors', t('de_g_ns', 'Foglio dei nodi'), _nsRow(row),
                t('de_g_ns_e', 'Questa mappa non ha nodi da stampare.')) +
            group('file-text', t('de_g_synth', 'Sintesi e catene'),
                syn.map(d => row('file-text', d.title,
                    d.live ? t('de_current', 'in memoria')
                        : (d.other ? d.mapName + ' · ' + _date(d.date) : _date(d.date)),
                    'MappAIDocEditor.openSynthesis(\'' + _q(d.id) + '\')')).join('') + _ccRow(row),
                t('de_g_synth_e', 'Nessuna sintesi: generane una da «Materiali di studio → Sintesi».')) +
            '</div>';
    }

    // Riga «Foglio dei nodi» nell'elenco documenti: c'è sempre (finché la mappa ha
    // nodi), perché il foglio si costruisce dalla mappa — non serve averlo generato
    // prima. Se è già stato rivisto, la riga lo dice e riapre quello.
    function _nsRow(row) {
        const s = _appState();
        const nodes = (s && s.db && s.db.nodes) || [];
        if (!nodes.length || !NS()) return '';
        const saved = (s.db && s.db.nodeSheet) || null;
        const n = (saved && Array.isArray(saved.cards) && saved.cards.length) ? saved.cards.length : nodes.length;
        return row('scissors', t('de_ns', 'Foglio dei nodi') + ' — ' + ((s && s.rootNodeLabel) || ''),
            n + ' ' + t('de_ns_cards', 'card'),
            'MappAIDocEditor.openNodeSheet()',
            saved ? t('de_ns_revised', 'rivisto') : '');
    }

    /**
     * Riga «Catena dei perché», nella stessa sezione delle sintesi: è l'altro
     * documento di testo che si ricava dalla mappa. Come il foglio dei nodi c'è
     * sempre — purché la mappa abbia dei nessi da mostrare — perché si costruisce
     * al volo e non serve averlo generato prima.
     */
    function _ccRow(row) {
        if (!CC() || !CCU()) return '';
        const s = _appState();
        const saved = (s && s.db && s.db.causalDoc) || null;
        let n = saved ? CC().countRows(saved) : 0;
        if (!n) {
            // Estrazione deterministica: costa un conteggio, non una chiamata AI.
            try { const ch = CCU().buildForCurrentMap(); n = (ch && ch.total) || 0; } catch (e) { n = 0; }
        }
        if (!n) return '';
        return row('git-branch-plus', t('cc_doc_title', 'Catena dei perché') + ' — ' + ((s && s.rootNodeLabel) || ''),
            n + ' ' + t(n === 1 ? 'de_cc_nexus' : 'de_cc_nexi', n === 1 ? 'nesso' : 'nessi'),
            'MappAIDocEditor.openCausal()',
            saved ? t('de_ns_revised', 'rivisto') : '');
    }

    function _q(s) { return String(s).replace(/'/g, "\\'"); }
    function _date(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    }

    // ── foglio quiz/flashcard editabile ─────────────────────────────────────
    function _docHtml() {
        const sheet = (_kind === 'synthesis') ? _synthSheet()
            : (_kind === 'nodesheet') ? _conMetricheNodi(_nodeSheet)
            : (_kind === 'causal') ? _causalSheet()
            : (_kind === 'openq') ? _openqSheet() : _quizSheet();
        /* L'anteprima mostra il carattere del documento, non quello dell'app:
           si sceglie guardando il foglio che uscirà, non un campione. La
           variabile la legge la regola di .de-sheet; senza scelta resta vuota e
           il foglio segue la Cabina come tutto il resto. */
        const _fc = _fontCorrente();
        const fdoc = (_fc && window.MappAIFontCore)
            ? ' de-fontdoc" style="--doc-font:' + window.MappAIFontCore.stackDi(_fc) + '"'
            : '"';
        const wrap = '<div class="de-sheet-wrap' + fdoc + '>' + sheet + '</div>';
        if (_chatRef()) return '<div class="de-doc de-chat-doc">' + _docBar() + '<div class="de-chat-layout">' +
            wrap + '<div id="de-banco-slot" hidden></div></div></div>';
        return '<div class="de-doc">' + _docBar() + wrap + '</div>';
    }

    /* Chi ospita l'editor in questo momento: la console di ELABORA o il
       workspace classico. Cambia quali comandi hanno senso nella barra. */
    function _inConsole() {
        try {
            const C = window.MappAIElaboraConsole;
            return !!(C && C.aperta && C.aperta());
        } catch (e) { return false; }
    }

    function _nelLaboratorio() { return document.documentElement?.hasAttribute?.('data-editor-materiali-lab'); }

    function _barraMateriali() {
        return _nelLaboratorio() || (_inConsole() && document.documentElement.classList.contains('mn-bento-app'));
    }

    function _docBar() {
        const isQuiz = _kind === 'quiz';
        const isSyn = _kind === 'synthesis';
        const isNs = _kind === 'nodesheet';
        const isCc = _kind === 'causal';
        const tipografiaInBarra = _barraMateriali() || isQuiz || _kind === 'openq' || isCc || isNs;
        const title = isSyn ? (_syn.data.branchLabel || t('de_synth', 'Sintesi'))
            : isNs ? t('de_ns', 'Foglio dei nodi')
            : isCc ? t('cc_doc_title', 'Catena dei perché')
            : (_doc.title || (_kind === 'openq' ? t('de_oq', 'Domande aperte') : t('de_quiz', 'Quiz')));
        const font = _fontBar();
        const passi = tipografiaInBarra ? (isNs ? _passiNodi() : _bloccoTesto()) : '';
        const tipografia = passi ? '<div class="de-bar-tipografia">' + font +
            '<div class="de-bar-passi">' + passi + '</div></div>' : font;
        const stile = isSyn ? _styleBar() : '';
        const sezioni = _sezioniBar();
        const spazio = '<div class="de-spacer"></div>';
        return '<div class="de-bar">' +
            /* «‹ Documenti» solo FUORI dalla console (Giacomo, 8/8 notte): là
               l'elenco dei documenti è la COLONNA — sempre a schermo, con la voce
               aperta marcata — quindi un bottone che dice «Documenti» dentro la
               barra del documento è un secondo comando per una cosa che non è
               nascosta. Nel workspace classico invece è l'UNICA uscita dal
               documento e resta: la sua lista occupa lo stesso posto del foglio.
               ⚠️ La condizione la dichiara la console (`aperta()`), non un flag
               letto qui: il flag dice che il cablaggio è acceso, non che in questo
               momento sia lei a ospitare l'editor. */
            (_inConsole() ? '' :
                '<button type="button" class="de-btn de-ghost" onclick="MappAIDocEditor.backToList()">‹ ' + esc(t('de_back', 'Documenti')) + '</button>') +
            /* …e per la stessa ragione, dentro la console, nemmeno il TITOLO (0093, G, Giacomo):
               il documento aperto è marcato nella colonna e il titolo sta in testa al foglio.
               A 1470 i suoi 120px mandavano a capo «Salva ed Esci» (121px) e la tendina con
               Atkinson. Le modifiche in sospeso le dice già il bottone («Salva ed Esci»);
               `_paintDirty` regge l'assenza del pallino. */
            (_inConsole() ? '' :
                '<div class="de-bar-t">' + esc(title) + '<span class="de-dirty" id="de-dirty">•</span></div>') +
            (tipografiaInBarra ? tipografia + spazio + stile + sezioni : stile + spazio + sezioni + tipografia) +
            _zoomBar() +
            /* il bottone che DISFA dice il suo tasto, «⌘Z» o «Ctrl+Z» (09/10/26, packet 0087 lotto 8,
               MappAIScorciatoia in mappai-undo.js); la frase resta nel titolo e nell'aria-label */
            /* 12/10 (lotto 10-editor, Giacomo): un bottone DOPPIO con le due icone, annulla e rifai,
               senza testo; il tasto resta nel titolo e nell'aria-label (⌘Z / ⌘⇧Z) */
            (function () { var S = window.MappAIScorciatoia, ku = S ? S('Z') : '⌘Z', kr = S ? S('Z', true) : '⌘⇧Z',
                fu = t('de_undo_tip', 'Annulla l\'ultima operazione') + ' (' + ku + ')', fr = t('de_redo_tip', 'Rifai l\'ultima operazione annullata') + ' (' + kr + ')';
                return '<div class="de-undo">' +
                    '<button type="button" class="de-zbtn" onclick="MappAIDocEditor.undo()" title="' + esc(fu) + '" aria-label="' + esc(fu) + '"><i data-lucide="undo-2"></i></button>' +
                    '<button type="button" class="de-zbtn" onclick="MappAIDocEditor.redo()" title="' + esc(fr) + '" aria-label="' + esc(fr) + '"><i data-lucide="redo-2"></i></button>' +
                    '</div>'; })() +
            /* «Voce» = registra la voce naturale (Google) su QUESTA sintesi,
               anche se è stata generata giorni fa. Prima si poteva solo nel
               modale che compariva subito dopo la generazione: riaperta
               dall'archivio, la sintesi non aveva più modo di avere l'audio. */
            /* «Voce» e «HTML» solo icona, come la stampante (0093, G, Giacomo): la parola
               resta nel fumetto e nell'aria-label. A 1470 la barra della sintesi andava a capo. */
            (isSyn
                ? '<button type="button" class="de-btn" onclick="MappAIDocEditor.voceNaturale()" title="' +
                  esc(t('de_voce', 'Voce') + ' — ' + t('de_voce_tip', 'Registra la lettura ad alta voce con la voce naturale di Google: resta dentro l\'HTML e nel PDF. Utile agli allievi dislessici.')) +
                  '" aria-label="' + esc(t('de_voce', 'Voce')) + '"><i data-lucide="headphones" class="w-4 h-4"></i></button>'
                : '') +
            (isSyn
                ? '<button type="button" class="de-btn" onclick="MappAIDocEditor.exportHtml()" title="' +
                  esc(t('de_html_tip', 'Scarica la pagina HTML: conserva il lettore audio')) +
                  '" aria-label="HTML"><i data-lucide="file-code-2" class="w-4 h-4"></i></button>'
                : '') +
            /* «Nel vault» NON c'è più (Giacomo, 9/8): faceva la stessa cosa di
               «Stampa» senza dirlo — due bottoni per un gesto solo, e il docente
               doveva indovinare quale dei due lasciava il file nella cartella.
               Ora è «Stampa» che chiede il nome, scrive e poi stampa; la
               funzione `saveToVault` resta esportata per chi la chiamasse da
               fuori. */
            '<button type="button" class="de-btn" onclick="MappAIDocEditor.print()" title="' +
            esc(t('de_print_tip2', 'Apre la stampa su una copia effimera: non lascia file nella cartella')) +
            '" aria-label="' + esc(t('de_print', 'Stampa')) + '"><i data-lucide="printer" class="w-4 h-4"></i></button>' +
            /* «Crea PDF» = l'atto di PUBBLICARE (13/8, Giacomo): scrive il file
               in «Materiale Studio/» e da lì il materiale compare in INSEGNA.
               Sta separato dal salvataggio perché su un documento a cui si
               lavora per giorni ogni salvataggio avrebbe pubblicato un PDF
               transitorio, già visibile alla classe. */
            '<button type="button" class="de-btn" data-menu-pdf aria-haspopup="menu" aria-expanded="false" onclick="MappAINomePdf.apri(this, modo => modo === \'salva\' ? MappAIDocEditor.creaPdf() : MappAIDocEditor.scaricaPdf())">' +
            (window.MappAINomePdf?.contenuto() || 'PDF') + '</button>' +
            /* Il bottone conclusivo è l'uscita (vedi `esci()`): tutte e due le
               facce nel markup, `_paintDirty()` accende quella giusta senza
               ridisegnare la barra. */
            '<button type="button" class="de-btn de-primary" id="de-exit" onclick="MappAIDocEditor.esci()">' +
            '<span class="de-exit-clean">' + esc(t('de_exit', 'Esci')) + '</span>' +
            '<span class="de-exit-dirty">' + esc(t('de_exit_save', 'Salva ed Esci')) + '</span>' +
            '</button>' +
            '</div>';
    }

    /**
     * Dimensione dell'anteprima: − / percentuale / +. La percentuale è cliccabile
     * e riporta a 100. Il titolo dice a chiare lettere che la stampa non cambia:
     * senza, ingrandire sembra «ci sta più testo nella card».
     */
    /* IL CARATTERE DI QUESTO DOCUMENTO (18/8/26).
       Sta accanto alla dimensione dell'anteprima perché risponde alla stessa
       domanda — «come si legge questo foglio» — ma con una differenza che va
       detta: lo zoom è solo a schermo, il carattere finisce nella STAMPA e nel
       PDF. È scritto nel titolo del comando.

       La prima voce è «Come l'app»: non è un carattere, è la rinuncia a
       sceglierne uno. Senza, per tornare alla Cabina bisognerebbe indovinare
       quale delle quattro voci sia quella attiva là. */
    function _fontBar() {
        const C = window.MappAIFontCore;
        if (!C || !window.MappAIFont || !window.MappAIFont.accesa()) return '';
        const scelto = _fontCorrente();
        const dellApp = C.font(window.MappAIFont.attivo()).etichetta;
        /* «Space Mono · app» e non «Come l'app · Space Mono» (0093, G): ~70px in meno, e a
           1470 «PDF» ed «Esci» tornano sulla prima riga della barra della sintesi */
        let o = '<option value=""' + (scelto ? '' : ' selected') + '>' +
            esc(dellApp) + ' · ' + esc(t('de_font_app_breve', 'app')) + '</option>';
        C.elenco().forEach(function (f) {
            o += '<option value="' + esc(f.id) + '"' + (scelto === f.id ? ' selected' : '') + '>' +
                esc(f.etichetta) + '</option>';
        });
        return '<select class="de-ns-sel de-font" onchange="MappAIDocEditor.setFont(this.value)" title="' +
            esc(_nelLaboratorio() ? (scelto ? C.font(scelto).etichetta : dellApp + ' · ' + t('de_font_app_breve', 'app')) :
                t('de_font_tip', 'Il carattere di QUESTO documento. A differenza della dimensione dell’anteprima, finisce anche nel foglio stampato e nel PDF.')) +
            '" aria-label="' + esc(t('de_font_lbl', 'Carattere del documento')) + '">' + o + '</select>';
    }

    /* LE DUE SEZIONI DELLA SINTESI (18/8/26).
       «La catena dei perché» e le «Note» sono generate, non editabili, e nel
       foglio stanno in coda al testo. Da qui si accendono e si spengono, e la
       scelta vale per HTML, PDF e stampa insieme — escono tutti dallo stesso
       costruttore.

       ⚠️ Compaiono solo se quel documento quelle sezioni CE LE HA: una spunta
       per una sezione che non esiste è un comando inerte, e non si accorgerebbe
       nessuno che non fa niente perché il risultato è identico in entrambe le
       posizioni.

       ⚠️ E solo sulla sintesi di RAMO: in quella di tutta la mappa le citazioni
       stanno DENTRO il corpo, sezione per sezione, come blocchi già visibili e
       cancellabili a mano — un interruttore lì governerebbe un'altra cosa.

       Il fumetto dice che cosa aggiungono o tolgono: nell'editor quei due pezzi
       non si vedono, e senza spiegazione la spunta sarebbe cieca. */
    function _sezioniBar() {
        if (_kind !== 'synthesis' || !_syn || !_syn.data || _syn.data.whole) return '';
        const d = _syn.data;
        const haCausale = !!(d.causalTriples && d.causalTriples.length);
        const haNote = !!(d.sourcesArr && d.sourcesArr.length);
        if (!haCausale && !haNote) return '';
        function spunta(campo, etichetta, aiuto) {
            const on = d[campo] !== false;
            return '<label class="de-ns-check" data-tip="' + esc(aiuto) + '">' +
                '<input type="checkbox"' + (on ? ' checked' : '') +
                ' onchange="MappAIDocEditor.mostraSezione(\'' + campo + '\', this.checked)"> ' +
                esc(etichetta) + '</label>';
        }
        const dentro =
            (haCausale ? spunta('mostraCausale', t('de_sez_causale', 'Catena dei perché'),
                t('de_sez_causale_tip', 'Il riquadro con i nessi causa-effetto del ramo, in coda al foglio. Spento, non compare né nell’HTML né nel PDF.')) : '') +
            (haNote ? spunta('mostraNote', t('de_sez_note', 'Note'),
                t('de_sez_note_tip', 'Le fonti citate, in coda al foglio. Spente, spariscono anche i richiami [1] [2] dal testo — altrimenti resterebbero puntati a niente.')) : '');

        /* ⚠️ Le due spunte NON stanno nella barra a chiare lettere, e non è una
           preferenza: misurato a 1440px, la barra ha 113px liberi e le due
           etichette ne vogliono 166 — mandavano tutto a capo su due righe
           (51px → 89px). Ci stanno dentro un comando compatto, che ne chiede 85.
           `<details>` e non un menu costruito a mano: è nativo, quindi tastiera,
           `aria-expanded` e chiusura li fa il browser, e non serve una riga di
           JS per posizionarlo.
           Il conteggio nell'etichetta («2 di 2») è quello che salva la spunta
           dall'essere cieca: quei due pezzi nell'editor non si vedono, e senza
           un numero non ci sarebbe modo di sapere da fuori che una è spenta. */
        const tot = (haCausale ? 1 : 0) + (haNote ? 1 : 0);
        const on = (haCausale && d.mostraCausale !== false ? 1 : 0) +
                   (haNote && d.mostraNote !== false ? 1 : 0);
        return '<details class="de-sez"' + (on < tot ? ' data-spente="1"' : '') + '>' +
            '<summary title="' + esc(t('de_sez_tip', 'Che cosa entra nel foglio oltre al testo: la catena dei perché e le note delle fonti.')) + '">' +
            esc(t('de_sez', 'Sezioni')) + ' <b>' + on + '/' + tot + '</b></summary>' +
            '<div class="mm-pdf-menu de-sez-p">' + dentro + '</div></details>';
    }

    function aggiornaZoom(lbl, z) {
        if (!lbl) return;
        const valore = Math.round(z * 100) + '%';
        lbl.textContent = valore;
        lbl.setAttribute('aria-label', valore + ' · ' + (lbl.title || t('de_zoom_reset', 'Torna alla dimensione normale')));
        const box = lbl.closest('.de-zoom');
        box?.classList.toggle('changed', z !== 1);
        const frecce = box?.querySelectorAll('.de-misura-frecce .de-zbtn');
        if (frecce?.length === 2) {
            frecce[0].disabled = DE().stepZoom(z, 1) === z;
            frecce[1].disabled = DE().stepZoom(z, -1) === z;
        }
    }

    function _zoomBar() {
        return comandoMisura({classe:'de-zoom', icona:'zoom-in', etichetta:'Zoom',
            meno:t('de_zoom_out', 'Rimpicciolisci l’anteprima'), piu:t('de_zoom_in', 'Ingrandisci l’anteprima'),
            reset:t('de_zoom_reset', 'Torna alla dimensione normale'),
            azione:d => d ? ' onclick="MappAIDocEditor.zoomStep(' + d + ')"'
                : ' id="de-zoom-lbl" onclick="if (!event.detail) MappAIDocEditor.zoomReset()" ondblclick="MappAIDocEditor.zoomReset()"'});
    }

    // Barra stile (solo sintesi): niente dimensioni — le decide il tipo di campo.
    function _styleBar() {
        const slots = _slots();
        return '<div class="de-style">' +
            '<button type="button" class="de-sbtn" onclick="MappAIDocEditor.fmt(\'bold\')" title="' + esc(t('de_bold', 'Grassetto')) + '"><b>B</b></button>' +
            '<button type="button" class="de-sbtn" onclick="MappAIDocEditor.fmt(\'italic\')" title="' + esc(t('de_italic', 'Corsivo')) + '"><i>I</i></button>' +
            '<button type="button" class="de-sbtn" onclick="MappAIDocEditor.fmt(\'underline\')" title="' + esc(t('de_underline', 'Sottolineato')) + '"><u>U</u></button>' +
            '<span class="de-sep"></span>' +
            '<input type="color" id="de-color" class="de-color" value="' + esc(slots[0] || '#1e293b') + '" title="' + esc(t('de_color', 'Colore del testo')) + '">' +
            '<button type="button" class="de-sbtn" onclick="MappAIDocEditor.eyedropper()" title="' + esc(t('de_pipette', 'Pipetta: prendi un colore dallo schermo')) + '"><i data-lucide="pipette" class="w-4 h-4"></i></button>' +
            '<span class="de-slots" id="de-slots">' + slots.map((c, i) =>
                '<button type="button" class="de-slot" data-c="' + esc(c) + '" style="background:' + esc(c) + '" title="' + esc(t('de_slot', 'Colore salvato') + ' ' + (i + 1)) + '"></button>').join('') + '</span>' +
            '</div>';
    }

    function _paintSlots(arr) {
        const box = document.getElementById('de-slots');
        if (!box) return;
        box.innerHTML = arr.map((c, i) => '<button type="button" class="de-slot" data-c="' + esc(c) + '" style="background:' + esc(c) + '" title="' + esc(t('de_slot', 'Colore salvato') + ' ' + (i + 1)) + '"></button>').join('');
    }

    /* Il pallino «da salvare» E la parola del bottone di uscita, insieme e qui.
       ⚠️ Non basta scrivere l'etichetta in `_docBar()`: dei ventisette punti che
       sporcano il documento, otto NON ridisegnano la barra — e sono proprio
       quelli della digitazione (`_commitBlock`, `_commitField`, `_commitNs`,
       `_commitCc`, `setCorrect`, il titolo del quiz, più `fmt()`/`applyColor()`
       via `_syncFocusedBlock`), che chiamano solo di qui perché un re-render
       sposterebbe il cursore mentre si scrive. Scrivendo, il bottone sarebbe
       rimasto «Esci» su un documento appena riscritto.
       Le due facce stanno GIÀ nel markup, una accesa e una spenta: cambiare
       l'icona vorrebbe dire richiamare `safeCreateIcons`, che è l'hub globale e
       ridisegna le icone di tutta la pagina — a ogni tasto premuto. */
    function _paintDirty() {
        const d = document.getElementById('de-dirty');
        if (d) d.style.visibility = _dirty ? 'visible' : 'hidden';
        const ex = document.getElementById('de-exit');
        if (!ex) return;
        const pulita = ex.querySelector('.de-exit-clean');
        const sporca = ex.querySelector('.de-exit-dirty');
        if (pulita) pulita.style.display = _dirty ? 'none' : 'inline-flex';
        if (sporca) sporca.style.display = _dirty ? 'inline-flex' : 'none';
        ex.setAttribute('title', _dirty
            ? t('de_exit_save_tip2', 'Salva il documento e torna indietro. «PDF › Salva» mette una copia in INSEGNA.')
            : t('de_exit_tip', 'Torna indietro: non c\'è niente da salvare'));
    }

    // ── SOGLIA DI CARATTERI DELLE CARTE ──────────────────────────────────────
    // Quanto testo entra davvero in una carta stampata: il numero lo calcola il
    // layout di stampa dalla geometria della carta e dal corpo del testo, quindi
    // cambia se cambia il formato. Qui serve a due cose: dirlo al docente mentre
    // scrive, e far capire perché una carta generata in automatico non è stata
    // stampata (la pipeline salta quelle fuori soglia).
    /* IL CORPO DEL TESTO (0128, allargamento 3; Giacomo, 27/10: «nell'editor se serve inserisci la modifica della
       dimensione del font per aiutare il docente a ottimizzare dimensioni e testi per limitare le troncature»).
       Un passo − / + accanto alla regola scritta: il corpo sta nei core della stampa (flashcard: PL.setCorpo;
       schede: NS.setCorpi), quindi soglie, anteprima e PDF lo seguono insieme. «di serie» lo toglie. */
    function _senzaTagli() { const PL = window.MappAIPrintLayout; return !!(PL && PL.senzaTagliAttivo && PL.senzaTagliAttivo()); }
    function comandoMisura(o) {
        function freccia(dir, icon, label) {
            return '<button type="button" class="de-zbtn"' + o.azione(dir) + ' aria-label="' + esc(label) +
                '"><i data-lucide="' + icon + '" aria-hidden="true"></i></button>';
        }
        return '<span class="de-misura ' + esc(o.classe) + '" role="group"' + (o.attr || '') +
            ' aria-label="' + esc(o.etichetta) + '" title="' + esc(o.tip || o.etichetta) + '"><i data-lucide="' + esc(o.icona) +
            '" aria-hidden="true"></i><button type="button" class="de-zlbl"' + o.azione(0) +
            ' title="' + esc(o.reset) + '"' + (o.nomeReset ? ' aria-label="' + esc(o.nomeReset) + '"' : '') +
            '>' + esc(o.valore ?? '') + '</button><span class="de-misura-frecce">' +
            freccia(1, 'chevron-up', o.piu) + freccia(-1, 'chevron-down', o.meno) + '</span></span>';
    }

    // La tipografia di correzione vive nella superficie e non entra nei dati del materiale.
    function montaTipografiaCorrezione(barra, superficie, stato = {}) {
        const fontCore = window.MappAIFontCore, fontApp = window.MappAIFont;
        if (!barra || !superficie || !fontCore || !fontApp) return;
        _injectStyles();
        const doc = barra.ownerDocument, gruppo = doc.createElement('div'), font = doc.createElement('select');
        const attivo = fontApp.attivo();
        gruppo.className = 'de-bar-tipografia de-tipografia-correzione';
        font.className = 'de-ns-sel de-font';
        font.setAttribute('aria-label', t('de_font_lbl', 'Carattere del documento'));
        font.add(new doc.defaultView.Option(fontCore.font(attivo).etichetta + ' · ' + t('de_font_app_breve', 'app'), ''));
        fontCore.elenco().forEach(f => font.add(new doc.defaultView.Option(f.etichetta, f.id)));
        font.value = stato.font || '';
        const misure = [
            {campo:'corpo', base:12, min:8, max:20, passo:1, unita:' pt', icona:'a-large-small',
                etichetta:t('de_passo_corpo', 'Dimensione del testo'), meno:t('de_corpo_meno', 'Più piccolo'), piu:t('de_corpo_piu', 'Più grande')},
            {campo:'interlinea', base:1.6, min:1.2, max:2, passo:.1, unita:'', icona:'list-chevrons-up-down',
                etichetta:t('de_interlinea', 'Interlinea'), meno:t('de_interl_meno', 'Più stretta'), piu:t('de_interl_piu', 'Più larga')}
        ];
        gruppo.innerHTML = '<div class="de-bar-passi">' + misure.map(misura => comandoMisura({
            ...misura, classe:'de-passo de-passo-testo', reset:t('de_passo_serie', 'Torna al valore di serie'),
            azione:d => ' data-passo-correzione="' + d + '"'
        })).join('') + '</div>';
        const passi = Array.from(gruppo.querySelectorAll('.de-passo'));
        gruppo.prepend(font);
        barra.prepend(gruppo);
        superficie.classList.add('de-correzione');
        menuDaSelect(font);

        function aggiornaFont() {
            stato.font = font.value;
            superficie.style.setProperty('--de-correzione-font', fontCore.stackDi(stato.font || attivo));
        }
        font.addEventListener('change', aggiornaFont);
        aggiornaFont();
        misure.forEach(({campo, base, min, max, passo, unita}, i) => {
            const controllo = passi[i], valore = controllo.querySelector('.de-zlbl');
            const meno = controllo.querySelector('[data-passo-correzione="-1"]');
            const piu = controllo.querySelector('[data-passo-correzione="1"]');
            function aggiorna(v) {
                stato[campo] = v;
                superficie.style.setProperty('--de-correzione-' + campo, v + unita.trim());
                valore.textContent = v.toLocaleString(doc.documentElement.lang || 'it') + unita;
                valore.setAttribute('aria-label', valore.textContent + ' · ' + valore.title);
                meno.disabled = v <= min;
                piu.disabled = v >= max;
                controllo.classList.toggle('changed', v !== base);
            }
            function cambia(d) {
                const prossimo = Math.round((stato[campo] + d * passo) * 10) / 10;
                aggiorna(Math.min(max, Math.max(min, prossimo)));
            }
            meno.addEventListener('click', () => cambia(-1));
            piu.addEventListener('click', () => cambia(1));
            valore.addEventListener('click', () => aggiorna(base));
            aggiorna(stato[campo] ?? base);
        });
    }
    /* IL PASSO CON L'ICONA (0128, allargamento 7; Giacomo, 27/10: «Ingrandisci la dimensione dei bottoni dei settings
       dimensione e interlinea per allinearlo al resto dei bottoni dei settings. Al posto del titolo dell'opzione usa due icone
       del set lucide»). La cornice del − 100% + della barra (il valore in mezzo torna a quello di serie), alta come gli altri
       comandi del riquadro. Senza `chiamata` il passo è spento e `o.tip` dice perché. */
    function _passoIcona(icona, aria, valore, chiamata, o) {
        o = o || {};
        const off = !chiamata;
        const v = o.interl ? String(Math.round(Number(valore) * 100) / 100).replace('.', ',') : String(valore).replace('.', ',') + ' pt';
        const reset = t('de_passo_serie', 'Torna al valore di serie');
        const nomeReset = o.interl ? v + ' · ' + reset : '';
        const classe = 'de-passo de-passo-testo' + (o.cambiato ? ' changed' : '') + (off ? ' off' : '');
        return comandoMisura({classe,
            icona, etichetta:aria, tip:o.tip, valore:v, reset, nomeReset,
            meno:o.interl ? t('de_interl_meno', 'Più stretta') : t('de_corpo_meno', 'Più piccolo'),
            piu:o.interl ? t('de_interl_piu', 'Più larga') : t('de_corpo_piu', 'Più grande'),
            azione:d => off ? ' disabled' : ' onclick="' + chiamata.replace('#', d) + '"'});
    }
    /* IL BLOCCO DELLE IMPOSTAZIONI (0128, allargamento 9; Giacomo, 27/10: «organizza meglio gli elementi per la gestione delle
       impostazioni di dimensione e interlinea affinche il loro blocco sia simile in tutti gli editor, e, come ti ho già chiesto
       per l'editor dei fogli dei nodi, fai in modo che le descrizioni dei vincoli e gli avvisi degli eventuali errori siano
       riportati in maniera chiara e sintetica sotto i bottoni dei setting di layout»). Lo stesso riquadro in ogni editor, sotto
       la testata: le righe proprie del materiale (il foglio dei nodi: formato, profondità, tipo di card), la riga del testo
       (dimensione e interlinea, con le icone, sempre in quest'ordine) e sotto una riga corta: i vincoli, poi in grassetto
       l'avviso, se c'è. */
    function _impostazioni(o) {
        return '<div class="de-ns-ctrl de-set">' + (o.righe || '') +
            (o.testo && !_barraMateriali() ? '<div class="de-ns-ctrl-row de-set-testo">' + o.testo + '</div>' : '') +
            ((o.vincoli || o.avviso)
                ? '<div class="de-set-info' + (o.avviso ? ' warn' : '') + '">' + esc(o.vincoli || '') +
                  (o.avviso ? (o.vincoli ? ' ' : '') + '<b>' + esc(o.avviso) + '</b>' : '') + '</div>'
                : '') +
            '</div>';
    }
    /* La riga del testo per i materiali che non sono il foglio dei nodi (quello ha la dimensione che segue il tipo di card):
       le flashcard dal loro core (PL.setCorpo / PL.setInterlinea), gli altri dalla scelta per materiale (PL.setTipografia). */
    function _tipografiaEditor() {
        const T = window.MappAIPrintLayout?.tipografia?.(_kind);
        return T && _kind === 'synthesis' && !T.scelto.corpo ? {...T, corpo: 12} : T;
    }

    function _bloccoTesto() {
        const PL = window.MappAIPrintLayout;
        if (!PL) return '';
        if (_kind === 'flashcards') {
            if (!PL.setCorpo || !PL.setInterlinea) return '';
            const g = PL.flashGeom();
            return _passoIcona('a-large-small', t('de_passo_corpo', 'Dimensione del testo'), g.q, 'MappAIDocEditor.corpoFlash(#)', { cambiato: PL.corpo() != null }) +
                _passoIcona('list-chevrons-up-down', t('de_interlinea', 'Interlinea'), g.lineH, 'MappAIDocEditor.interlineaFlash(#)', { interl: true, cambiato: PL.interlinea() != null });
        }
        const T = _tipografiaEditor();
        if (!T) return '';
        const tip = _kind === 'quiz' ? _notaStampa() : '';
        return _passoIcona('a-large-small', t('de_passo_corpo', 'Dimensione del testo'), T.corpo, 'MappAIDocEditor.tipoDoc(\'corpo\', #)', { cambiato: T.scelto.corpo, tip }) +
            _passoIcona('list-chevrons-up-down', t('de_interlinea', 'Interlinea'), T.interlinea, 'MappAIDocEditor.tipoDoc(\'interlinea\', #)', { interl: true, cambiato: T.scelto.interlinea, tip });
    }
    function _campoTipografiaNodi(tipoComune, counts) {
        return tipoComune === 'card' ? 'desc' : tipoComune === 'keywords' ? 'kw' : tipoComune ? null :
            (counts.card || counts.keywords) ? (counts.card >= counts.keywords ? 'desc' : 'kw') : null;
    }
    function _passiNodi() {
        const NSC = NS();
        const canContent = NSC.allowsContent(_sheet.fmt);
        const motivoFormato = t('de_ns_only_title', 'Con il formato 3 × 4 nella card entra solo il titolo.');
        const counts = NSC.countsByLayout(_sheet.cards), g = _nsPx(_sheet.fmt).g;
        const tipoComune = ['title', 'summary', 'keywords', 'card'].find(v => counts[v] === _sheet.cards.length);
        const campo = canContent ? _campoTipografiaNodi(tipoComune, counts) : null;
        const scelti = NSC.corpi?.()[_sheet.fmt] || {};
        return (NSC.setCorpi ? _passoIcona('a-large-small',
            campo === 'kw' ? t('de_passo_corpo_kw', 'Dimensione delle parole chiave') : t('de_passo_corpo_desc', 'Dimensione delle descrizioni'),
            campo === 'kw' ? g.kwPt : g.descPt, campo ? 'MappAIDocEditor.corpoNodi(\'' + campo + '\', #)' : '',
            { cambiato: !!(campo && scelti[campo]), tip: !canContent ? motivoFormato :
                campo ? '' : t('de_passo_niente', 'NIENTE e SPAZIO VUOTO non hanno testo da regolare') }) : '') +
            (NSC.setInterlinea ? _passoIcona('list-chevrons-up-down', t('de_interlinea_desc', 'Interlinea delle descrizioni'),
                NSC.interlinea() || NSC.DESC_LINE_K, campo === 'desc' ? 'MappAIDocEditor.interlineaNodi(#)' : '',
                { interl: true, cambiato: canContent && NSC.interlinea() != null, tip: !canContent ? motivoFormato :
                    campo === 'desc' ? '' : t('de_passo_solo_desc', 'L\'interlinea vale per le descrizioni') }) : '');
    }
    /* quiz, domande aperte, sintesi, catena (allargamento 7): la scelta nel core della stampa, che i quattro fogli leggono */
    function tipoDoc(campo, d) {
        const PL = window.MappAIPrintLayout;
        const T = _tipografiaEditor();
        if (!T) return;
        if (d === 0) PL.setTipografia(_kind, campo, null);
        else PL.setTipografia(_kind, campo, campo === 'corpo' ? T.corpo + d : Math.round((T.interlinea + d / 10) * 10) / 10);
        render();
    }
    function _notaStampa() { return t('de_set_stampa', 'Dimensione e interlinea valgono per la stampa e il PDF.'); }
    function corpoFlash(d) {
        const PL = window.MappAIPrintLayout;
        if (!PL || !PL.setCorpo) return;
        const cur = PL.corpo() || PL.flashGeom().q;
        if (d === 0) PL.setCorpo(null); else PL.setCorpo(cur + d);
        _tipoMazzoCambiato();
        render();
    }
    function corpoNodi(campo, d) {
        const N = NS();
        if (!N || !N.setCorpi || !_sheet || (_sheet.fmt !== '2x2' && _sheet.fmt !== '2x1')) return;
        const tutti = N.corpi(), g = N.geom(_sheet.fmt);
        const c = Object.assign({}, tutti[_sheet.fmt] || {});
        if (d === 0) delete c[campo]; else c[campo] = (campo === 'desc' ? g.descPt : g.kwPt) + d;
        tutti[_sheet.fmt] = c;
        N.setCorpi(tutti);
        render();
    }
    /* L'INTERLINEA (0128, allargamento 5; Giacomo, 27/10: «aggiungi anche l'opzione per l'interlinea»): a passi di 0,1,
       nei core della stampa come il corpo (flashcard: PL.setInterlinea; schede, la descrizione: NS.setInterlinea). */
    function interlineaFlash(d) {
        const PL = window.MappAIPrintLayout;
        if (!PL || !PL.setInterlinea) return;
        if (d === 0) PL.setInterlinea(null); else PL.setInterlinea(PL.flashGeom().lineH + d / 10);
        _tipoMazzoCambiato();
        render();
    }
    function interlineaNodi(d) {
        const N = NS();
        if (!N || !N.setInterlinea || !_sheet || !N.allowsContent(_sheet.fmt)) return;
        if (d === 0) N.setInterlinea(null); else N.setInterlinea((N.interlinea() || N.DESC_LINE_K) + d / 10);
        render();
    }

    function _flashLimits() {
        try {
            const PL = window.MappAIPrintLayout;
            const QP = window.MappAIQuizPrint;
            if (!PL) return null;
            const head = (QP && QP.cardHeader)
                ? QP.cardHeader({ title: _doc.title || (_srcSet && _srcSet.title) || '' }, {})
                : null;
            const G = PL.flashGeom();
            if (!_flashBack) return PL.charLimits(G, head);
            /* «2 facce» (0128, allargamento 17; Giacomo, 27/10: «perché sono segnalati dei casi di superamento della soglia
               […] ma se controllo le card tutto il testo ha il suo spazio?»): la domanda ha tutta la carta davanti e la
               risposta tutta la carta dietro. Le soglie di prima erano quelle del pieghevole, mezza carta ciascuna, e
               segnavano fuori soglia carte che in fronte e retro ci stanno. */
            /* col margine del fronte e retro rifinito (`safe`, per lato), come l'anteprima e il foglio: misurato, una carta
               alla soglia esce al corpo scelto (11, 13, 15, 16 pt) e oltre rimpicciolisce */
            let rifinito = true;
            try { rifinito = localStorage.getItem('mappai_fronte_retro_rifinito') !== '0'; } catch (e) { }
            if (_flashA6) rifinito = true;   // 0133: «A6 piegata» non ha un retro di prima, come nel foglio
            const m = rifinito ? (G.safe || 0) : 0;
            const Gs = Object.assign({}, G, { cardW: G.cardW - 2 * m, cardH: G.cardH - 2 * m });
            const fronte = PL.charLimits(Gs, head, { split: 100 }), retro = PL.charLimits(Gs, head, { split: 0 });
            return Object.assign({}, fronte, { answer: retro.answer, explanation: retro.explanation, aLines: retro.aLines, duplex: true });
        } catch (e) { return null; }
    }

    // Carte attualmente fuori soglia: quelle che farebbero uscire il mazzo sotto il corpo scelto (allargamento 19).
    function _overCards() {
        if (_kind !== 'flashcards' || !_flashLimits()) return [];
        try {
            return _colpevoli(_flashFit()).map(function (i) { return { i: i }; });
        } catch (e) { return []; }
    }

    function _countOf(i) {
        const it = _doc.items[i] || {};
        return {
            q: DE().plainText(it.question || '').length,
            a: DE().plainText(it.answer || '').length
        };
    }

    // Aggiorna il contatore di UNA carta senza ri-renderizzare (il re-render
    // sposterebbe il cursore mentre si scrive).
    function _paintCount(i) {
        if (_kind !== 'flashcards') return;
        const host = _host(); if (!host) return;
        const el = host.querySelector('.de-count[data-count="' + i + '"]');
        if (!el) return;
        const L = _flashLimits(); if (!L) return;
        const c = _countOf(i);
        el.textContent = c.q + '/' + L.question + ' · ' + c.a + '/' + L.answer;
        el.setAttribute('title', t('de_count_tip', 'Caratteri della domanda e della risposta rispetto al massimo che entra nella carta stampata'));
    }

    function _testoAvvisoFlash(limiti) {
        const gruppi = new Map();
        const numeri = new Intl.NumberFormat(document.documentElement.lang || 'it', { maximumFractionDigits: 2 });
        for (const {i, campo, esito, corpo} of limiti) {
            const testo = esito === 'riduzione'
                ? t('de_fc_ridotta', 'Il testo entra intero nel PDF. Corpo della domanda: {pt} pt.').replace('{pt}', numeri.format(corpo))
                : esito === 'omessa' ? t('de_fc_spiegazione_omessa', 'La spiegazione non entra ed è omessa nel PDF.')
                : campo === 'question' ? t('de_fc_domanda_tagliata', 'La domanda viene troncata nel PDF a {pt} pt.').replace('{pt}', numeri.format(corpo))
                : campo === 'answer' ? t('de_fc_risposta_tagliata', 'La risposta viene troncata nel PDF a {pt} pt.').replace('{pt}', numeri.format(corpo))
                : t('de_fc_spiegazione_tagliata', 'La spiegazione viene troncata nel PDF a {pt} pt.').replace('{pt}', numeri.format(corpo));
            if (!gruppi.has(testo)) gruppi.set(testo, []);
            gruppi.get(testo).push(i);
        }
        return Array.from(gruppi, ([testo, indici]) => indici.map(i => '#' + (i + 1)).join(', ') + ' · ' + testo).join('\n');
    }

    let _flashAvvisoTimer, _flashAvvisoVersione = 0;
    function _aggiornaAvvisoFlash(host) {
        const avviso = host.querySelector('[data-flash-avviso]');
        if (!avviso || typeof window.printFlashcardSheet !== 'function') return;
        clearTimeout(_flashAvvisoTimer);
        const versione = ++_flashAvvisoVersione;
        _flashAvvisoTimer = setTimeout(async () => {
            if (!avviso.isConnected) return;
            try {
                const {limiti = []} = await window.printFlashcardSheet(_flashOpzioni(null, {soloAnalisi: true}));
                if (versione !== _flashAvvisoVersione || !avviso.isConnected) return;
                const testo = _testoAvvisoFlash(limiti);
                if (avviso.textContent !== testo) avviso.textContent = testo;
                const oltre = new Set(limiti.map(l => l.i));
                host.querySelectorAll('.de-count[data-count]').forEach(el => el.classList.toggle('over', oltre.has(Number(el.dataset.count))));
            } catch (e) {
                console.warn('[DocEditor] Misura delle Flashcard:', e);
            }
        }, 140);
    }

    // Il foglio: stessa gerarchia del PDF (header card, domanda, opzioni A/B/C).
    /* ══ IL FOGLIO DELLE DOMANDE APERTE ═══════════════════════════════════════
       Gemello del foglio quiz — stessa cornice, stessi comandi di riga — con al
       posto delle opzioni i tre campi che questo genere ha: la TRACCIA di
       correzione, le RIGHE su cui lo studente scriverà, e le AREE della mappa.
       Le aree sono chip che si accendono: le sceglie l'AI, e il docente le
       corregge cliccando. Al massimo due, ed è il core a farlo rispettare
       (`setOpenField`) — qui i chip oltre il tetto si spengono da soli, così la
       regola si VEDE prima di essere contestata. */
    function _openqSheet() {
        const s = _appState();
        const aree = _macroAree();
        const items = _doc.items.map(function (it, i) {
            const scelte = (it.areas || []);
            const attiva = (a) => scelte.some(x => String(x).toLowerCase() === a.toLowerCase());
            const pieno = scelte.length >= DE().OPEN_AREAS_MAX;
            const chips = aree.map(function (a) {
                const on = attiva(a);
                return '<button type="button" class="de-area' + (on ? ' on' : '') + '"' +
                    (!on && pieno ? ' disabled title="' + esc(t('de_oq_max_aree', 'Al massimo due aree per domanda: togline una.')) + '"' : '') +
                    ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
                    ' onclick="MappAIDocEditor.oqArea(' + i + ',\'' + _q(a) + '\')">' + esc(a) + '</button>';
            }).join('');
            /* ── AVVIO / PONTE, accanto al numero della domanda (13/8 sera) ──
               Il livello lo dichiara l'AI, ma è chi corregge ad avere l'ultima
               parola: aggiungendo un collegamento a una domanda d'avvio quella
               smette di esserlo, e le tracce continuerebbero a dire di sì.
               Sta nella TESTATA della domanda e non fra le «Aree» perché non è
               un attributo del contenuto: è che cosa quella domanda chiede.
               ⚠️ Due bottoni-chip, non una tendina: gli stati sono due e si
               vedono entrambi senza aprire niente — e si vede a colpo d'occhio
               com'è graduato il foglio scorrendolo. */
            const liv = String(it.livello || '').toLowerCase() === 'base' ? 'base' : 'ponte';
            const chipLiv = '<span class="de-liv" role="group" aria-label="' +
                esc(t('de_oq_liv_a11y', 'Livello della domanda') + ' — ' + (i + 1)) + '">' +
                ['base', 'ponte'].map(function (v) {
                    const on = liv === v;
                    const et = v === 'base' ? t('de_oq_liv_base', 'Avvio') : t('de_oq_liv_ponte', 'Ponte');
                    const tip = v === 'base'
                        ? t('de_oq_liv_base_tip', 'Si risponde con UN concetto solo: la può affrontare anche chi ha studiato una parte della scheda. Sul foglio degli allievi non si vede — compare solo nelle tue tracce di correzione.')
                        : t('de_oq_liv_ponte_tip', 'Richiede di collegare due o più concetti, o di applicarli a un caso nuovo.');
                    return '<button type="button" class="de-liv-b' + (on ? ' on ' + v : '') + '"' +
                        ' aria-pressed="' + (on ? 'true' : 'false') + '" title="' + esc(tip) + '"' +
                        ' onclick="MappAIDocEditor.oqLivello(' + i + ',\'' + v + '\')">' + esc(et) + '</button>';
                }).join('') + '</span>';
            return '<div class="de-item">' +
                '<div class="de-item-h">' +
                '<span class="de-qn">' + esc(t('de_q_n', 'Domanda')) + ' ' + (i + 1) + '</span>' +
                chipLiv +
                '<span class="de-item-tools">' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveQ(' + i + ',-1)" title="' + esc(t('de_up', 'Sposta su')) + '"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveQ(' + i + ',1)" title="' + esc(t('de_down', 'Sposta giù')) + '"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.addQuestion(' + i + ')" title="' + esc(t('de_add_after', 'Aggiungi qui sotto')) + '"><i data-lucide="plus" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t de-del" onclick="MappAIDocEditor.delQuestion(' + i + ')" title="' + esc(t('de_del', 'Elimina')) + '"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>' +
                '</span></div>' +
                '<div class="de-q" contenteditable="true" role="textbox" aria-label="' +
                esc(t('de_q_n', 'Domanda') + ' ' + (i + 1)) + '"' +
                ' data-i="' + i + '" data-f="question" data-ph="' + esc(t('de_ph_q', 'Scrivi qui la domanda…')) + '">' + esc(it.question) + '</div>' +
                '<div class="de-oq-meta">' +
                (s?.extractionMode === 'materiali-chat' ? '' : '<span class="de-lbl">' + esc(t('de_oq_aree', 'Aree')) + '</span>' +
                '<span class="de-areas">' + (chips || '<span class="de-oq-noaree">' + esc(t('de_oq_noaree', 'La mappa non dichiara macro-aree.')) + '</span>') + '</span>') +
                '<span class="de-lbl de-oq-lbl-righe">' + esc(t('de_oq_righe', 'Righe')) + '</span>' +
                '<input type="number" class="de-lines" min="' + DE().OPEN_LINES_MIN + '" max="' + DE().OPEN_LINES_MAX + '"' +
                ' value="' + (it.lines || 4) + '" data-i="' + i + '" data-oq="lines"' +
                ' aria-label="' + esc(t('de_oq_righe_a11y', 'Righe per la risposta') + ' — ' + (i + 1)) + '"' +
                ' title="' + esc(t('de_oq_righe_tip', 'Quante righe lo studente ha per rispondere: 3 breve, 5 spiegazione, 8 confronto.')) + '">' +
                '</div>' +
                '<div class="de-expl-row"><span class="de-lbl">' + esc(t('de_oq_traccia', 'Traccia')) + '</span>' +
                '<div class="de-expl" contenteditable="true" role="textbox" aria-label="' + esc(t('de_oq_traccia', 'Traccia') + ' — ' + (i + 1)) + '"' +
                ' data-i="' + i + '" data-f="guide" data-ph="' + esc(t('de_ph_guide', 'Che cosa deve contenere una risposta corretta (compare solo nella tua copia)…')) + '">' + esc(it.guide) + '</div></div>' +
                '</div>';
        }).join('');

        const TO = (window.MappAIPrintLayout && window.MappAIPrintLayout.tipografia) ? window.MappAIPrintLayout.tipografia('openq') : null;
        return '<div class="de-sheet quiz de-sheet-aperte"' + (TO ? ' style="--de-tk:' + TO.k + ';--de-tlk:' + TO.lk + '"' : '') + '>' +
            '<div class="de-sheet-head">' +
            '<div class="de-sheet-title" contenteditable="true" data-f="title" data-ph="' + esc(t('de_ph_title', 'Titolo del documento')) + '">' + esc(_doc.title) + '</div>' +
            '<div class="de-sheet-sub">' + esc((s && s.rootNodeLabel) || '') + ' · ' + esc(t('de_oq', 'Domande aperte')) + '</div>' +
            _bancoChatButton() +
            _deChip() +
            '<div class="de-badge">' + _doc.items.length + ' ' + esc(t('de_questions', 'domande')) + '</div>' +
            '</div>' +
            '<div class="de-items">' + items + '</div>' + _aggiungiDomanda(false) +
            '</div>';
    }

    /* L'ANTEPRIMA DELLE FLASHCARD (0128, allargamento 10; Giacomo, 27/10: «l'editor delle flashcard deve mostrare un anteprima
       uguale a quella del layout di stampa e deve esserci l'opzione 1 faccia 2 faccie per formato pieghevole o formato
       fronte/retro. Quando lo user sceglie la modalità 2 faccie allora fronte e retro della carta sono disposte una a fianco
       dell'altra e per ogni riga c'è una flashcard»). Le carte si disegnano con la geometria e i corpi del foglio vero:
       PL.flashGeom e PL.fitFlash con le opzioni di printFlashcardSheet (testata, senza tagli, fronte/retro rifinito), misure
       in frazioni della larghezza della carta (cqw). 1 faccia = il pieghevole (domanda sopra, piega, risposta sotto, due carte
       per riga come sul foglio); 2 facce = fronte e retro affiancati, una carta per riga. I campi restano scrivibili; i corpi
       si ricalcolano quando si lascia un campo. Se un testo non entra, la carta si allunga: lo dice anche il contatore. */
    /* Il calcolo del foglio per le carte del mazzo, con le opzioni di printFlashcardSheet: lo leggono l'anteprima e il rosso. */
    function _flashFit() {
        const PL = window.MappAIPrintLayout, QP = window.MappAIQuizPrint;
        if (!PL || !PL.fitFlash || !_doc) return null;
        const opts = _flashOpzioni(null);
        const G = PL.flashGeom(opts.fmt, undefined, window.MappAIFont?.metriche?.(opts.font));
        const head = (QP && QP.cardHeader) ? QP.cardHeader({ title: opts.title }, {rootLabel: opts.mapName}) : { root: '', theme: '' };
        const pre = String((G.labels && G.labels.themePrefix) || '');
        const righeTesta = [String(head.root || ''), head.theme ? (pre ? pre + ' ' + head.theme : head.theme) : ''];
        const senzaTagli = _senzaTagli();
        let rifinito = true;
        try { rifinito = localStorage.getItem('mappai_fronte_retro_rifinito') !== '0'; } catch (e) { }
        if (_flashA6) rifinito = true;   // 0133: «A6 piegata» non ha un retro di prima, come nel foglio
        const due = !!_flashBack, SAFE = (due && rifinito) ? (G.safe || 0) : 0;
        const carte = _doc.items.map(function (it) {
            const ex = String(it.explanation || '');
            return { question: String(it.question || ''), answer: String(it.answer || '—'),
                explanation: (!senzaTagli && ex.length > G.explMax) ? ex.slice(0, G.explMax) : ex };
        });
        let fit = null;
        try {
            fit = PL.fitFlash(carte, G, { lines: righeTesta },
                { policy: 'uniform', withExpl: true, duplex: due, retro: (due && rifinito) ? { safe: SAFE, allineaTestata: true } : null, senzaTagli: senzaTagli });
        } catch (e) { fit = null; }
        return { PL: PL, G: G, righeTesta: righeTesta, rifinito: rifinito, due: due, SAFE: SAFE, fit: fit };
    }
    /* IL ROSSO SEGUE IL PDF (0128, allargamento 19; Giacomo, 27/10: «il rosso e «Fuori soglia» solo quando una carta farebbe
       uscire il mazzo più piccolo del corpo scelto»). La soglia in caratteri è una stima prudente (arrotonda per difetto,
       conta il 10% perso agli a capo, tiene due righe per la spiegazione) e resta come indicazione; il rosso lo decide il
       calcolo del foglio: una carta è fuori soglia quando da sola, con la piega del mazzo, non arriva al corpo scelto
       (`G.q`; senza scelta il corpo di serie, anche quando il fronte e retro può crescere oltre). */
    function _colpevoli(F) {
        if (!F || !F.fit || !F.fit.perCard) return [];
        return F.fit.perCard.reduce(function (out, pc, i) { if (pc.q < F.G.q - 0.001) out.push(i); return out; }, []);
    }
    function _flashPreview(LIM) {
        const F = _flashFit();
        if (!F) return '';
        const PL = F.PL, G = F.G, righeTesta = F.righeTesta, rifinito = F.rifinito, due = F.due, SAFE = F.SAFE, fit = F.fit;
        const W = G.cardW, MM = PL.PT2MM;
        const c = function (mm) { return (mm / W * 100).toFixed(3) + 'cqw'; };
        const corpo = function (i) {
            if (!fit) return { q: G.q, a: G.aStart, e: G.q * (G.explRatio || .85) };
            return ((fit.sotto || []).indexOf(i) >= 0 && fit.perCard && fit.perCard[i]) ? fit.perCard[i] : fit;
        };
        const testo = function (pt) {
            return 'font-size:' + c(pt * MM) + ';line-height:' + G.lineH + ';' + (G.wordSpace ? 'word-spacing:' + G.wordSpace + 'em;' : '');
        };
        const testata = function (rientro) {
            const r = 'font-size:' + c(G.head * MM) + ';line-height:' + G.headLineH + ';';
            return '<div class="de-fc-head" style="margin-bottom:' + c(G.card.headGap) + (rientro ? ';padding:' + c(rientro) + ' ' + c(rientro) + ' 0' : '') + '">' +
                (righeTesta[0] ? '<div class="de-fc-root" style="' + r + 'color:' + G.colors.accent + '">' + esc(righeTesta[0]) + '</div>' : '') +
                (righeTesta[1] ? '<div class="de-fc-theme" style="' + r + 'color:' + G.colors.muted + '">' + esc(righeTesta[1]) + '</div>' : '') + '</div>';
        };
        const campo = function (i, f, v, pt, cls, ph, extra) {
            return '<div class="' + cls + '" contenteditable="true" role="textbox" data-i="' + i + '" data-f="' + f + '"' +
                ' aria-label="' + esc(ph + ' — ' + t('de_card_n', 'Carta') + ' ' + (i + 1)) + '" data-ph="' + esc(ph) + '"' +
                ' style="' + testo(pt) + (extra || '') + '">' + esc(v) + '</div>';
        };
        const bordo = 'border:max(1px,' + c(G.cut.width) + ') dashed ' + G.cut.color + ';border-radius:' + c(G.card.radius) + ';';
        const domanda = function (it, i, pc) {
            return '<div class="de-fc-qbox">' + campo(i, 'question', it.question, pc.q, 'de-fc-q', t('de_ph_q', 'Scrivi qui la domanda…'), 'color:' + G.colors.ink) + '</div>';
        };
        const risposta = function (it, i, pc) {
            return campo(i, 'answer', it.answer, pc.a, 'de-fc-a', t('de_ph_a', 'Risposta sul retro…'), 'color:' + G.colors.ink) +
                campo(i, 'explanation', it.explanation, pc.e, 'de-fc-e', t('de_ph_fc_e', 'Spiegazione (facoltativa)…'),
                    'color:' + G.colors.expl + ';margin-top:' + c(G.card.explGap));
        };
        const testaCarta = function (it, i) {
            const q = DE().plainText(it.question || '').length, a = DE().plainText(it.answer || '').length;
            return '<div class="de-item-h">' +
                '<span class="de-qn">' + esc(t('de_card_n', 'Carta')) + ' ' + (i + 1) + '</span>' +
                (LIM ? '<span class="de-count" data-count="' + i + '" title="' +
                    esc(t('de_count_tip', 'Caratteri della domanda e della risposta rispetto al massimo che entra nella carta stampata')) + '">' +
                    q + '/' + LIM.question + ' · ' + a + '/' + LIM.answer + '</span>' : '') +
                '<span class="de-item-tools">' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveQ(' + i + ',-1)" title="' + esc(t('de_up', 'Sposta su')) + '"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveQ(' + i + ',1)" title="' + esc(t('de_down', 'Sposta giù')) + '"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.addQuestion(' + i + ')" title="' + esc(t('de_add_after', 'Aggiungi qui sotto')) + '"><i data-lucide="plus" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t de-del" onclick="MappAIDocEditor.delQuestion(' + i + ')" title="' + esc(t('de_del', 'Elimina')) + '"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>' +
                '</span></div>';
        };
        /* la carta è il contenitore dei cqw: bordo e fondo stanno nella scatola di dentro, misurati sulla carta */
        /* «A6 piegata» (0133): le due metà unite, il taglio solo sul bordo esterno della coppia e, fra le due, la piega */
        const r = c(G.card.radius), piega = 'max(1px,' + c(PL.A6_PIEGA ? PL.A6_PIEGA.width : G.fold.width) + ') dashed ' + (PL.A6_PIEGA ? PL.A6_PIEGA.color : G.fold.color);
        const bordoA6 = {
            q: bordo + 'border-right:' + piega + ';border-radius:' + r + ' 0 0 ' + r + ';',
            a: bordo + 'border-left-color:transparent;border-radius:0 ' + r + ' ' + r + ' 0;'
        };
        const carta = function (dentro, fondo, lato) {
            return '<div class="de-fc-carta" style="aspect-ratio:' + W + ' / ' + G.cardH + '"><div class="de-fc-corpo" style="' + ((_flashA6 && lato) ? bordoA6[lato] : bordo) +
                (fondo ? 'background:' + fondo + ';' : '') + '">' + dentro + '</div></div>';
        };
        const pad = function (top, extra) { return 'padding:' + c(top + extra) + ' ' + c(G.card.padX + extra) + ' ' + c(G.card.padBottom + extra) + ';'; };
        return _doc.items.map(function (it, i) {
            const pc = corpo(i);
            if (!due) {
                const split = fit ? fit.split : 50;
                return '<div class="de-fc-cella">' + testaCarta(it, i) + carta(
                    '<div class="de-fc-fronte" style="flex:0 0 auto;min-height:' + c(G.cardH * split / 100) + ';' + pad(G.card.padTop, 0) +
                    'border-bottom:max(1px,' + c(G.fold.width) + ') dashed ' + G.fold.color + '">' + testata(0) + domanda(it, i, pc) + '</div>' +
                    '<div class="de-fc-retro" style="background:' + G.colors.back + ';' + pad(G.card.backPadTop, 0) + '">' + risposta(it, i, pc) + '</div>') +
                    '</div>';
            }
            return '<div class="de-fc-riga">' + testaCarta(it, i) +
                '<div class="de-fc-coppia">' +
                carta('<div class="de-fc-fronte de-fc-intera" style="' + pad(G.card.padTop, 0) + '">' + testata(SAFE) + domanda(it, i, pc) + '</div>', '', 'q') +
                carta('<div class="de-fc-retro de-fc-intera" style="' + pad(G.card.padTop, SAFE) + '">' +
                    (rifinito ? testata(0) : '') + '<div class="de-fc-abox">' + risposta(it, i, pc) + '</div></div>', G.colors.back, 'a') +
                '</div></div>';
        }).join('');
    }
    /* 1 faccia (pieghevole) / 2 facce (fronte/retro) / 'a6' (A6 piegata, 0133) */
    function setFacce(n) {
        _flashBack = (n === 2 || n === 'a6');
        _flashA6 = (n === 'a6');
        try { localStorage.setItem('mappai_flash_facce', _facceVal()); } catch (e) { }
        _tipoMazzoCambiato();
        render();
    }

    function _aggiungiDomanda(isFlash) {
        return '<button type="button" class="de-add" onclick="MappAIDocEditor.addQuestion()"><i data-lucide="plus" class="w-4 h-4" aria-hidden="true"></i> ' +
            esc(isFlash ? t('de_add_card', 'Aggiungi una carta') : t('de_add_q', 'Aggiungi una domanda')) + '</button>';
    }

    function _descrizioneSoluzioniStampa(isPoll) {
        return isPoll ? t('de_stampa_sondaggio_tip', 'Il sondaggio raccoglie preferenze. La chiave delle soluzioni si applica ai quiz.')
            : t('de_stampa_soluzioni_tip', 'Seleziona per nascondere la chiave delle soluzioni in coda.');
    }

    function _aggiornaSoluzioniStampa(host) {
        const controllo = host?.querySelector('[data-stampa-quiz="stampaNascondiSoluzioni"]');
        if (!controllo) return;
        const isPoll = DE().isPoll(_doc.items);
        const descrizione = _descrizioneSoluzioniStampa(isPoll);
        controllo.checked = isPoll || _doc.stampaNascondiSoluzioni !== false;
        controllo.disabled = isPoll;
        controllo.setAttribute('aria-description', descrizione);
        controllo.parentElement.title = descrizione;
    }

    function _spunteStampaQuiz(isPoll) {
        const spunta = (campo, nome, descrizione, disattiva = false) =>
            '<label class="de-ns-check" title="' + esc(descrizione) + '"><input type="checkbox" data-stampa-quiz="' + campo +
            '" aria-description="' + esc(descrizione) + '" onchange="MappAIDocEditor.setOpzioneStampaQuiz(this.dataset.stampaQuiz,this.checked)"' +
            (disattiva || _doc[campo] !== false ? ' checked' : '') + (disattiva ? ' disabled' : '') + '> ' + esc(nome) + '</label>';
        return '<div class="de-quiz-stampa" role="group" aria-labelledby="de-stampa-quiz-label">' +
            '<span id="de-stampa-quiz-label" class="de-ns-lbl de-quiz-stampa-label">' + esc(t('de_print', 'Stampa')) + '</span>' +
            spunta('stampaNascondiSoluzioni', t('de_stampa_soluzioni', 'Ometti soluzioni'), _descrizioneSoluzioniStampa(isPoll), isPoll) +
            spunta('stampaNascondiRisposte', t('de_stampa_risposte', 'Ometti alternative'),
                t('de_stampa_risposte_tip', 'Seleziona per nascondere le alternative sotto le domande.')) + '</div>';
    }

    function _quizSheet() {
        const s = _appState();
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
        const isFlash = _kind === 'flashcards';
        const LIM = isFlash ? _flashLimits() : null;
        const isPoll = !isFlash && DE().isPoll(_doc.items);
        const conteggio = _doc.items.length;
        const unita = isFlash ? t('de_cards', 'carte')
            : isPoll && conteggio === 1 ? t('de_question', 'domanda') : t('de_questions', 'domande');
        const facce = isFlash ? '<div class="de-sheet-settings de-ns-ctrl-row"><span class="de-ns-lbl">' +
            esc(t('de_facce', 'Facce')) + '</span>' +
            _menuScelta('de-fc-facce', t('de_facce', 'Facce'), [
                ['1', t('de_facce_1', '1 faccia'), false, t('de_facce_1d', 'pieghevole')],
                ['2', t('de_facce_2', '2 facce'), false, t('de_facce_2d', 'fronte e retro')],
                ['a6', t('de_facce_3', 'A6 piegata'), false, t('de_facce_3d', 'domanda e risposta affiancate')]
            ], String(_facceVal())) + '</div>' : '';
        const mostraCartoncini = window.apriRaccoltaMateriale || _doc.items.some(DE().opzioniCartoncini);
        const comandi = isFlash ? '' : '<div class="de-quiz-comandi">' +
            (mostraCartoncini ? '<div class="de-cartoncini de-toolbar-controls"><label class="de-ns-check">' +
                '<input type="checkbox" data-cartoncini-attivi onchange="MappAIDocEditor.setCartonciniAttivi(this.checked)"' +
                (_doc.cartonciniAttivi !== false ? ' checked' : '') + '> ' + esc(t('de_cartoncini_materiale', 'Per cartoncini')) + '</label>' +
                (window.apriRaccoltaMateriale ? '<button type="button" class="de-btn" data-apri-raccolta onclick="MappAIDocEditor.apriRaccolta()"' +
                    (_doc.cartonciniAttivi === false ? ' hidden' : '') + '>' + esc(t('de_apri_raccolta', 'Apri raccolta risposte')) + '</button>' : '') + '</div>' : '') +
            _spunteStampaQuiz(isPoll) + '</div>';
        /* quiz (allargamento 10: «i campi delle domande e delle risposte devono adattarsi alla dimensione del font»): il corpo
           e l'interlinea scelti scalano i campi; gli stili restano quelli di sempre */
        const TQ = (!isFlash && window.MappAIPrintLayout && window.MappAIPrintLayout.tipografia) ? window.MappAIPrintLayout.tipografia('quiz') : null;
        const items = isFlash ? _flashPreview(LIM) : _doc.items.map(function (it, i) {
            const modo = DE().modalitaCartoncini(it);
            const selettore = DE().opzioniCartoncini(it) ? (_nelLaboratorio() ? '' : '<label class="de-lbl">' + esc(t('qc_modalita', 'Modalità con cartoncini')) +
                ' <select class="de-ns-sel" data-modo-cartoncini="' + i + '" onchange="MappAIDocEditor.setModalitaCartoncini(' + i + ',this.value)">' +
                '<option value="quiz"' + (modo === 'quiz' ? ' selected' : '') + '>' + esc(t('qc_quiz', 'Quiz a risposta singola')) + '</option>' +
                '<option value="sondaggio"' + (modo === 'sondaggio' ? ' selected' : '') + '>' + esc(t('qc_sondaggio', 'Sondaggio a scelta multipla')) + '</option></select></label>') +
                '<span role="status" data-soluzione-cartoncini="' + i + '"' + (modo === 'quiz' && it.correctIndex < 0 ? '' : ' hidden') +
                '> ' + esc(t('qc_indica_soluzione', 'Seleziona la lettera della risposta corretta.')) + '</span>' : '';
            const opts = (it.options || []).map(function (o, oi) {
                const isCorrect = it.correctIndex === oi;
                // La risposta corretta non è segnalata SOLO dal colore: la lettera
                // porta un ✓, ha aria-checked e il titolo lo dice a parole.
                return '<div class="de-opt' + (isCorrect ? ' correct' : '') + '" data-i="' + i + '" data-oi="' + oi + '">' +
                    '<button type="button" class="de-letter" role="radio" aria-checked="' + (isCorrect ? 'true' : 'false') + '"' +
                    ' onclick="MappAIDocEditor.setCorrect(' + i + ',' + oi + ')" title="' +
                    esc(isCorrect ? t('de_is_correct', 'Risposta corretta') : t('de_mark_correct', 'Segna come risposta corretta')) + '">' +
                    (isCorrect ? '✓' : '') + (!isCorrect || _chatRef() ? letters[oi] : '') + '</button>' +
                    '<div class="de-opt-txt" contenteditable="true" role="textbox" aria-label="' +
                    esc(t('de_a11y_opt', 'Opzione') + ' ' + letters[oi] + ' — ' + t('de_q_n', 'Domanda') + ' ' + (i + 1)) + '"' +
                    ' data-i="' + i + '" data-f="option:' + oi + '" data-ph="' + esc(t('de_ph_opt', 'Testo dell\'opzione…')) + '">' + esc(o) + '</div>' +
                    (it.options.length <= 2 || (_chatRef() && _srcSet?.qr) ? '' : '<button type="button" class="de-x" onclick="MappAIDocEditor.delOption(' + i + ',' + oi + ')" title="' + esc(t('de_del_opt', 'Elimina opzione')) + '">×</button>') +
                    '</div>';
            }).join('');
            return '<div class="de-item">' +
                '<div class="de-item-h">' +
                '<span class="de-qn">' + esc(isFlash ? t('de_card_n', 'Carta') : t('de_q_n', 'Domanda')) + ' ' + (i + 1) + '</span>' +
                // Contatore caratteri: quanto testo entra nella carta stampata.
                (LIM ? (function () {
                    const q = DE().plainText(it.question || '').length;
                    const a = DE().plainText(it.answer || '').length;
                    const over = (q > LIM.question || a > LIM.answer);
                    return '<span class="de-count' + (over ? ' over' : '') + '" data-count="' + i + '" title="' +
                        esc(t('de_count_tip', 'Caratteri della domanda e della risposta rispetto al massimo che entra nella carta stampata')) + '">' +
                        q + '/' + LIM.question + ' · ' + a + '/' + LIM.answer + '</span>';
                })() : '') +
                '<span class="de-item-tools">' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveQ(' + i + ',-1)" title="' + esc(t('de_up', 'Sposta su')) + '"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveQ(' + i + ',1)" title="' + esc(t('de_down', 'Sposta giù')) + '"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.addQuestion(' + i + ')" title="' + esc(t('de_add_after', 'Aggiungi qui sotto')) + '"><i data-lucide="plus" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t de-del" onclick="MappAIDocEditor.delQuestion(' + i + ')" title="' + esc(t('de_del', 'Elimina')) + '"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>' +
                '</span></div>' +
                '<div class="de-q" contenteditable="true" role="textbox" aria-label="' +
                esc((isFlash ? t('de_card_n', 'Carta') : t('de_q_n', 'Domanda')) + ' ' + (i + 1)) + '"' +
                ' data-i="' + i + '" data-f="question" data-ph="' + esc(t('de_ph_q', 'Scrivi qui la domanda…')) + '">' + esc(it.question) + '</div>' +
                (isFlash
                    ? '<div class="de-answer"><span class="de-lbl">' + esc(t('de_back_side', 'Retro')) + '</span>' +
                    '<div class="de-a" contenteditable="true" role="textbox" aria-label="' + esc(t('de_back_side', 'Retro') + ' — ' + t('de_card_n', 'Carta') + ' ' + (i + 1)) + '"' +
                    ' data-i="' + i + '" data-f="answer" data-ph="' + esc(t('de_ph_a', 'Risposta sul retro…')) + '">' + esc(it.answer) + '</div></div>'
                    : '<div class="de-opts">' + opts +
                    (it.options.length >= (_chatRef() ? 4 : 6) ? '' : '<button type="button" class="de-addopt" onclick="MappAIDocEditor.addOption(' + i + ')">+ ' + esc(t('de_add_opt', 'opzione')) + '</button>') + '</div>' + selettore) +
                '<div class="de-expl-row"><span class="de-lbl">' + esc(t('de_expl', 'Spiegazione')) + '</span>' +
                '<div class="de-expl" contenteditable="true" role="textbox" aria-label="' + esc(t('de_expl', 'Spiegazione') + ' — ' + (i + 1)) + '"' +
                ' data-i="' + i + '" data-f="explanation" data-ph="' + esc(t('de_ph_e', 'Perché la risposta è questa (compare solo nelle soluzioni)…')) + '">' + esc(it.explanation) + '</div></div>' +
                '</div>';
        }).join('');

        return '<div class="de-sheet' + (isFlash ? ' flash' + (_flashA6 ? ' a6' : '') : ' quiz' + (isPoll ? ' sondaggio' : '')) +
            '"' + (TQ ? ' style="--de-tk:' + TQ.k + ';--de-tlk:' + TQ.lk + '"' : '') + '>' +
            '<div class="de-sheet-head">' +
            (isFlash ? '' : '<div class="de-sheet-title" contenteditable="true" data-f="title" data-ph="' +
                esc(t('de_ph_title', 'Titolo del documento')) + '">' + esc(_doc.title) + '</div>') +
            '<div class="de-sheet-sub' + (isFlash ? '' : ' de-quiz-sub') + '">' + esc((s && s.rootNodeLabel) || '') +
            (isPoll ? '' : ' · ' + esc(isFlash ? t('de_flash', 'Flashcard') : t('de_quiz', 'Quiz'))) + '</div>' +
            _bancoChatButton() +
            (isFlash ? '' : _deChip()) +
            '<div class="de-badge">' + conteggio + ' ' + esc(unita) + '</div>' + facce +
            '</div>' +
            comandi +
            (isFlash ? (_barraMateriali() ? '' : _impostazioni({testo: _bloccoTesto()})) +
                '<div class="de-warn de-flash-avviso" data-flash-avviso role="status" aria-atomic="true"></div>' : '') +
            (_barraMateriali() ? '' : '<div class="de-sec-title">' + esc(isFlash ? t('de_cards_c', 'Carte') : t('de_questions_c', 'Domande')) + '</div>') +
            // Le carte/domande stanno in una griglia: a schermo largo vanno su due
            // colonne (solo la PREVIEW — la stampa resta a una colonna come prima).
            (isFlash ? '<div class="de-fc ' + (_flashBack ? 'due' : 'una') + '">' + items + '</div>' : '<div class="de-items">' + items + '</div>') +
            _aggiungiDomanda(isFlash) +
            '</div>';
    }

    // ── FOGLIO DEI NODI: la card come esce dalla stampante ──────────────────
    // Le card sono disegnate con le PROPORZIONI vere (A4 orizzontale diviso per
    // il formato) e con i corpi del testo in scala: quello che qui sta dentro la
    // card, sta dentro anche sulla carta.
    // Le misure DENTRO la card non sono più pixel calcolati su un foglio da 800:
    // sono FRAZIONI della card stessa (unità `cqw`, la card è il contenitore di
    // misura). Così la card può crescere quanto vuole con la finestra e il testo
    // resta nella stessa proporzione che avrà sulla carta.
    function _nsPx(fmt) {
        const g = NS().geom(fmt);
        const cq = mm => (mm / g.cardW) * 100;           // mm → % della larghezza card
        const pt = p => cq(p * g.PT2MM);                 // pt → idem
        return {
            g: g,
            title: pt(g.titlePt), kw: pt(g.kwPt), desc: pt(g.descPt), cardTitle: pt(g.cardTitlePt),
            descLh: cq(NS().descPasso(g.descPt)),        // il passo della descrizione (0122: 6,35 mm fissi; 0128: almeno corpo × 1,6), in frazione di card
            descWs: NS().DESC_WORD_EM || 0,              // 0128: lo spazio in più fra le parole, in em del corpo (come nel PDF)
            padX: cq(g.padX), rule: cq(8)                // 8 mm = passo delle righe guida
        };
    }

    /** Conteggi mostrati sulla card: testo scritto vs testo che ci entra. */
    function _nsCountText(i) {
        const c = _sheet.cards[i]; if (!c) return '';
        const L = NS().charLimits(_sheet.fmt, c.layout, c.label);
        let s = c.label.length + '/' + L.title;
        if (c.layout === 'keywords') s += ' · ' + NS().filledKeywords(c.keywords).length + '/' + L.keywords + ' ' + t('de_ns_kw_short', 'parole');
        if (c.layout === 'card') s += ' · ' + c.desc.length + '/' + L.desc;
        return s;
    }
    function _conMetricheNodi(calcola) {
        const N = NS(), metriche = window.MappAIFont?.metriche?.(_fontCorrente());
        if (!metriche || !N?.fontMetrics || !N.setFontMetrics) return calcola();
        const prima = N.fontMetrics();
        N.setFontMetrics(metriche);
        try { return calcola(); }
        finally { N.setFontMetrics(prima); }
    }

    /** Aggiorna badge e bordo di UNA card senza ri-renderizzare (il cursore resta dov'è). */
    function _paintNsCount(i) {
        const host = _host(); if (!host) return;
        const el = host.querySelector('.de-count[data-nscount="' + i + '"]');
        if (el) el.textContent = _conMetricheNodi(() => _nsCountText(i));
        _aggiornaLimitiNodi(host);
    }

    async function _analisiNodi(opts) {
        if (window.jspdf?.jsPDF && typeof window.printAllNodeLabels === 'function') {
            try {
                const esito = await window.printAllNodeLabels({...opts, soloAnalisi: true});
                if (Array.isArray(esito?.limiti)) return esito.limiti;
            } catch (e) { console.warn('[DocEditor] Misura del Foglio dei nodi:', e); }
        }
        return _conMetricheNodi(() => NS().overCards(opts.cards, opts.fmt).flatMap(({i, fields}) =>
            fields.map(f => ({i, campo: {title: 'titolo', desc: 'descrizione', keywords: 'parole'}[f], esito: 'stima'}))));
    }

    function _testoLimitiNodi(limiti) {
        const gruppi = new Map();
        for (const {i, campo, esito, corpo} of limiti) {
            let testo;
            if (esito === 'stima') {
                testo = {
                    titolo: t('de_ns_avv_stima_titolo', 'Stima: titolo oltre la soglia della card. Accorcialo.'),
                    descrizione: t('de_ns_avv_stima_desc', 'Stima: descrizione oltre la soglia della card. Accorciala o scegli card più grandi.'),
                    parole: t('de_ns_avv_stima_kw', 'Stima: parole chiave oltre la soglia della card. Riducile o accorciale.')
                }[campo];
            } else if (campo === 'titolo') {
                testo = esito === 'fuori'
                    ? t('de_ns_avv_titolo_fuori', 'Il titolo può uscire dai bordi della card nel PDF. Accorcialo o scegli card più grandi.')
                    : t('de_ns_avv_titolo_righe', 'Nel PDF restano le prime tre righe del titolo. Accorcialo.');
            } else if (campo === 'descrizione') {
                testo = esito === 'riduzione'
                    ? t('de_ns_avv_desc_ridotta', 'La descrizione entra nel PDF a {pt} pt. Accorciala per mantenere il corpo scelto.')
                    : corpo != null
                        ? t('de_ns_avv_desc_ridotta_taglio', 'La descrizione viene ridotta a {pt} pt e troncata con puntini nel PDF. Accorciala o scegli card più grandi.')
                        : t('de_ns_avv_desc_taglio', 'La descrizione viene troncata con puntini nel PDF. Accorciala o scegli card più grandi.');
            } else {
                testo = esito === 'riduzione'
                    ? t('de_ns_avv_kw_ridotte', 'Le parole chiave entrano nel PDF a {pt} pt. Accorciale o riducine il numero per mantenere il corpo scelto.')
                    : corpo != null
                        ? t('de_ns_avv_kw_ridotte_omesse', 'Le parole chiave vengono ridotte a {pt} pt e le righe che non entrano sono omesse nel PDF. Accorciale o riducine il numero.')
                        : t('de_ns_avv_kw_omesse', 'Le righe di parole chiave che non entrano sono omesse nel PDF. Accorciale o riducine il numero.');
            }
            if (corpo != null) testo = testo.replace('{pt}', new Intl.NumberFormat(document.documentElement.lang || 'it').format(corpo));
            if (!gruppi.has(testo)) gruppi.set(testo, []);
            gruppi.get(testo).push(i);
        }
        return Array.from(gruppi, ([testo, indici]) => indici.slice(0, 12).map(i => '#' + (i + 1)).join(', ') +
            (indici.length > 12 ? '…' : '') + ' · ' + testo).join('\n');
    }

    let _nsLimitiTimer, _nsLimitiVersione = 0;
    function _aggiornaLimitiNodi(host) {
        const avviso = host.querySelector('[data-ns-avviso]');
        if (!avviso) return;
        clearTimeout(_nsLimitiTimer);
        const versione = ++_nsLimitiVersione;
        _nsLimitiTimer = setTimeout(async () => {
            if (!avviso.isConnected) return;
            const limiti = await _analisiNodi(_nsPrintOpts());
            if (versione !== _nsLimitiVersione || !avviso.isConnected) return;
            const testo = _testoLimitiNodi(limiti);
            if (avviso.textContent !== testo) avviso.textContent = testo;
            const oltre = new Set(limiti.map(l => l.i));
            host.querySelectorAll('.de-ns-card').forEach(card => {
                const over = oltre.has(Number(card.dataset.card));
                card.classList.toggle('over', over);
                card.querySelector('.de-count')?.classList.toggle('over', over);
            });
        }, 140);
    }

    function _menuScelta(id, nome, opzioni, scelto, valoreMisto, suggerimento) {
        const etichetta = opzioni.find(([valore]) => valore === scelto)?.[1] ?? valoreMisto;
        return '<button type="button" id="' + id + '" class="de-ns-fmt de-ns-menu-btn"' +
            ' popovertarget="' + id + '-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="' + id + '-menu' +
            '" aria-label="' + esc(nome + ' · ' + etichetta) + '" title="' + esc(suggerimento || etichetta) +
            '"><span>' + esc(etichetta) + '</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
            'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>' +
            '<div id="' + id + '-menu" class="mm-pdf-menu de-ns-menu-scelta" popover role="menu" aria-label="' + esc(nome) + '">' +
            opzioni.map(([valore, testo, disattiva, dettaglio]) => '<button type="button" role="menuitemradio" tabindex="-1" data-valore="' +
                esc(valore) + '" aria-checked="' + (valore === scelto) + '"' + (disattiva ? ' disabled' : '') + '>' + esc(testo) +
                (dettaglio ? '<small>' + esc(dettaglio) + '</small>' : '') + '</button>').join('') +
            '</div>';
    }

    function _nodeSheet() {
        const s = _appState();
        const NSC = NS();
        const P = _nsPx(_sheet.fmt);
        const g = P.g;
        const canContent = NSC.allowsContent(_sheet.fmt);
        const counts = NSC.countsByLayout(_sheet.cards);
        const maxLv = _maxLevel();

        // Selettore di profondità: le stesse scelte del modale storico.
        const tuttiLivelli = t('de_ns_depth_all', 'Tutti i livelli');
        const depthOpts = [['all', tuttiLivelli]];
        for (let lv = 1; lv <= maxLv; lv++) {
            depthOpts.push([String(lv), t('de_ns_depth_upto', 'Fino al livello') + ' ' + lv]);
        }

        const formati = [
            ['3x4', '3 × 4', false, t('de_ns_fmt_12', '12 etichette per foglio')],
            ['2x2', '2 × 2', false, t('de_ns_fmt_4', '4 etichette per foglio')],
            ['2x1', '2 × 1', false, t('de_ns_fmt_2', '2 etichette per foglio')]
        ];
        const tipi = [['title', t('de_ns_o_title', 'Titolo')], ['summary', t('de_ns_o_summary', 'Spazio e linee')],
            ['keywords', t('de_ns_o_keywords', 'Parole chiave')], ['card', t('de_ns_o_card', 'Descrizioni')]];
        const tipoComune = tipi.map(function (o) { return o[0]; }).filter(function (v) { return counts[v] === _sheet.cards.length; })[0] || '';
        const tipoSel = _menuScelta('de-ns-scelta-tipo', t('de_ns_tipo', 'Tipo di card'),
            tipi.map(([valore, label]) => [valore, label, !canContent && valore !== 'title']),
            tipoComune, t('de_ns_o_misto', '—'), !canContent ? t('de_ns_only_title', 'Con il formato 3 × 4 nella card entra solo il titolo.') : '');
        const generaParole = canContent && tipoComune === 'keywords'
            ? '<button type="button" class="de-ns-ai" onclick="MappAIDocEditor.nsKeywordsAI()" title="' +
                esc(t('de_ns_ai_tip', 'Riempie le card «parole chiave» ancora vuote. Se le hanno già — le mette la mappa da sé — chiede se riscriverle con l\'AI, che ne ricava i concetti dalla descrizione.')) +
                '"><i data-lucide="sparkles" aria-hidden="true"></i>' + esc(t('de_ns_ai', 'Genera parole chiave')) + '</button>'
            : '';

        const ctrl =
            '<div class="de-sheet-settings de-ns-ctrl-row">' +
            '<div class="de-ns-formati"><span class="de-ns-lbl">' + esc(t('de_ns_fmt', 'Formato')) + '</span>' +
            _menuScelta('de-ns-scelta-formato', t('de_ns_fmt', 'Formato'), formati, _sheet.fmt) + '</div>' + tipoSel + generaParole +
            _menuScelta('de-ns-scelta-profondita', t('de_ns_depth', 'Profondità'), depthOpts, String(_sheet.depth), tuttiLivelli) +
            '<label class="de-ns-check"><input type="checkbox"' + (_sheet.bg === 'grid' ? ' checked' : '') +
            ' onchange="MappAIDocEditor.nsSetBg(this.checked?\'grid\':\'none\')"> ' + esc(t('de_ns_grid', 'Quadretti 5 mm')) + '</label>' +
            '</div>';

        const cards = _sheet.cards.map(function (c, i) {
            let body = '';
            if (c.layout === 'keywords') {
                const kws = c.keywords.map(function (k, ki) {
                    return '<div class="de-ns-kw">' +
                        '<div class="de-ns-kw-t" contenteditable="true" role="textbox" aria-label="' +
                        esc(t('de_ns_a11y_kw', 'Parola chiave') + ' ' + (ki + 1) + ' — ' + t('de_ns_a11y_card', 'Card') + ' ' + (i + 1)) + '"' +
                        ' data-i="' + i + '" data-ns="kw:' + ki + '" data-ph="' + esc(t('de_ns_ph_kw', 'parola chiave…')) + '"' +
                        ' style="font-size:' + P.kw.toFixed(2) + 'cqw">' + esc(k) + '</div>' +
                        '<button type="button" class="de-x" onclick="MappAIDocEditor.nsDelKeyword(' + i + ',' + ki + ')" title="' +
                        esc(t('de_ns_kw_del', 'Elimina parola chiave')) + '">×</button></div>';
                }).join('');
                body = '<div class="de-ns-kws">' + kws +
                    (c.keywords.length < NSC.MAX_KEYWORDS
                        ? '<button type="button" class="de-ns-addkw" onclick="MappAIDocEditor.nsAddKeyword(' + i + ')">+ ' + esc(t('de_ns_kw_add', 'parola chiave')) + '</button>'
                        : '') + '</div>';
            } else if (c.layout === 'card') {
                body = '<div class="de-ns-desc" contenteditable="true" role="textbox" aria-label="' +
                    esc(t('de_ns_a11y_desc', 'Descrizione') + ' — ' + t('de_ns_a11y_card', 'Card') + ' ' + (i + 1)) + '"' +
                    ' data-i="' + i + '" data-ns="desc" data-ph="' + esc(t('de_ns_ph_desc', 'Descrizione stampata sulla card…')) + '"' +
                    ' style="font-size:' + P.desc.toFixed(2) + 'cqw;line-height:' + P.descLh.toFixed(2) + 'cqw;word-spacing:' + P.descWs + 'em">' + esc(c.desc) + '</div>';
            } else if (c.layout === 'summary') {
                // Righe guida: lo spazio dove lo studente scrive a mano. Passo di
                // 8 mm come sul PDF, ma espresso in frazione di card (mai sotto
                // 7px, altrimenti sulle card piccole diventano una campitura).
                const step = 'max(7px,' + P.rule.toFixed(2) + 'cqw)';
                /* 0128, allargamento 6 (Giacomo, 27/10: «il colore della quadrettatura e delle linee il 10% più
                   saturo», +10 punti): il bordo del motore con la saturazione +10, lo stesso colore del PDF */
                const riga = 'hsl(from var(--mm-bordo, #cbd5e1) h calc(s + 10) l)';
                body = '<div class="de-ns-rules" aria-hidden="true" style="background-image:' +
                    'repeating-linear-gradient(to bottom,transparent 0,transparent calc(' + step + ' - 1px),' +
                    riga + ' calc(' + step + ' - 1px),' + riga + ' ' + step + ')"></div>';
            }

            // Menu «+»: dà alla card un contenuto sotto il titolo (o glielo toglie).
            const menu = (_nsMenu === i)
                ? '<div class="de-ns-menu">' +
                tipi.filter(([lay]) => lay !== 'title' || c.layout !== 'title').map(function ([lay, lbl]) {
                    const sub = { title: t('de_ns_l_title_d', 'il titolo torna al centro della card'),
                        summary: t('de_ns_l_summary_d', 'righe vuote da riempire a mano'),
                        keywords: t('de_ns_l_keywords_d', 'fino a 7 parole, una per riga'),
                        card: t('de_ns_l_card_d', 'il testo della scheda, allineato a sinistra') }[lay];
                    return '<button type="button" class="de-ns-mi' + (c.layout === lay ? ' active' : '') +
                        (lay === 'title' ? ' de-ns-mi-off' : '') + '" onclick="MappAIDocEditor.nsSetLayout(' + i + ',\'' + lay + '\')">' +
                        '<b>' + esc(lbl) + '</b><small>' + esc(sub) + '</small></button>';
                }).join('') +
                '</div>'
                : '';

            return '<div class="de-ns-card lay-' + c.layout + '" data-card="' + i + '">' +
                '<div class="de-ns-head">' +
                '<span class="de-ns-n">#' + (i + 1) + '</span>' +
                '<span class="de-count" data-nscount="' + i + '" title="' +
                esc(t('de_ns_count_tip', 'Conteggi indicativi al corpo scelto. L’avviso usa l’impaginazione del PDF.')) + '">' +
                esc(_nsCountText(i)) + '</span>' +
                '<span class="de-ns-tools">' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.nsMove(' + i + ',-1)" title="' + esc(t('de_up', 'Sposta su')) + '"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.nsMove(' + i + ',1)" title="' + esc(t('de_down', 'Sposta giù')) + '"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t de-ns-plus' + (_nsMenu === i ? ' active' : '') + '"' + (canContent ? '' : ' disabled') +
                ' onclick="MappAIDocEditor.nsMenu(' + i + ')" aria-expanded="' + (_nsMenu === i ? 'true' : 'false') + '" title="' +
                esc(canContent ? t('de_ns_plus_tip', 'Aggiungi un contenuto sotto il titolo') : t('de_ns_only_title', 'Con il formato 3 × 4 nella card entra solo il titolo.')) +
                '"><i data-lucide="plus" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t de-del" onclick="MappAIDocEditor.nsDelCard(' + i + ')" title="' + esc(t('de_ns_del_tip', 'Togli la card dal foglio')) + '"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>' +
                '</span></div>' +
                // Le proporzioni vere della card stampata stanno QUI, non sulla
                // cornice: la barra degli strumenti non fa parte del foglio.
                // Il corpo è il CONTENITORE DI MISURA (container-type): tutto ciò
                // che sta dentro è espresso in frazioni della sua larghezza. Il
                // padding sta sull'involucro interno, non qui: un contenitore non
                // può misurare sé stesso.
                '<div class="de-ns-body" style="aspect-ratio:' +
                g.cardW.toFixed(2) + ' / ' + g.cardH.toFixed(2) + '">' +
                '<div class="de-ns-inner" style="padding:' + P.padX.toFixed(2) + 'cqw">' +
                '<div class="de-ns-title" contenteditable="true" role="textbox" aria-label="' +
                esc(t('de_ns_a11y_title', 'Titolo della card') + ' ' + (i + 1)) + '"' +
                ' data-i="' + i + '" data-ns="label" data-ph="' + esc(t('de_ns_ph_title', 'Titolo…')) + '"' +
                ' style="font-size:' + (c.layout === 'card' ? P.cardTitle : P.title).toFixed(2) + 'cqw">' + esc(c.label) + '</div>' +
                body +
                '</div></div>' + menu +
                '</div>';
        }).join('');

        const nPages = NSC.pages(_sheet.cards.length, _sheet.fmt);
        return '<div class="de-sheet ns fmt-' + esc(_sheet.fmt) + '">' +
            '<div class="de-sheet-head">' +
            '<div class="de-sheet-sub">' + esc((s && s.rootNodeLabel) || '') + ' · ' +
            esc(t('de_ns_sub', 'A4 orizzontale, card da ritagliare')) + '</div>' +
            '<div class="de-badge">' + _sheet.cards.length + ' ' + esc(t('de_ns_cards', 'card')) + ' · ' +
            nPages + ' ' + esc(nPages === 1 ? t('de_ns_page', 'pagina') : t('de_ns_pages', 'pagine')) + '</div>' +
            ctrl + '</div>' +
            '<div class="de-warn de-ns-avviso" data-ns-avviso role="status" aria-atomic="true"></div>' +
            '<div class="de-ns-grid" style="grid-template-columns:repeat(' + g.cols + ',1fr)">' + cards + '</div>' +
            ((_sheet.excluded && _sheet.excluded.length)
                ? '<button type="button" class="de-add" onclick="MappAIDocEditor.nsRestoreAll()"><i data-lucide="rotate-ccw" class="w-4 h-4"></i> ' +
                esc(t('de_ns_restore', 'Rimetti le card tolte dal foglio') + ' (' + _sheet.excluded.length + ')') + '</button>'
                : '') +
            '<div class="de-note">' + esc(t('de_ns_note', 'Le card si stampano nell\'ordine che vedi, con il tratteggio di taglio. Il nodo nella mappa non viene toccato: qui si lavora solo sul foglio.')) + '</div>' +
            '</div>';
    }

    // Foglio sintesi: stessi tag di blocco del documento stampato (h3/h4/p/li)
    // → il lettore audio continua a trovarli.
    // ── FOGLIO: catena dei perché ───────────────────────────────────────────
    // Stessa cornice degli altri editor (testata, riquadri, strumenti di riga) e
    // stessa resa del documento stampato: un nesso è due lati e un connettivo,
    // con il colore della famiglia sulla pastiglia centrale.
    function _causalSheet() {
        const FAMS = CC().CHAIN_FAMILY_LIST;
        const famMeta = function (f) {
            try { return CCU().famMeta(f); } catch (e) { return { color: '#475569', label: f }; }
        };
        const legend = FAMS.map(function (f) {
            const fm = famMeta(f);
            return '<span class="de-cc-leg"><i style="background:' + esc(fm.color) + '"></i>' + esc(fm.label) + '</span>';
        }).join('');

        const secs = _cc.sections.map(function (sec, si) {
            const rows = sec.rows.map(function (r, ri) {
                const fm = famMeta(r.family);
                const arr = r.type === 'contrast' ? '↔' : '→';
                const origin = r.origin === 'link' ? t('cc_from_map', 'dalla mappa')
                    : r.origin === 'desc' ? (t('cc_from_text', 'dal testo') + (r.nodeLabel ? ' · ' + r.nodeLabel : ''))
                    : t('de_cc_manual', 'scritto da te');
                const field = function (f, ph, cls) {
                    return '<span class="' + cls + '" contenteditable="true" role="textbox"' +
                        ' aria-label="' + esc(ph + ' — ' + sec.label + ' ' + (ri + 1)) + '"' +
                        ' data-cc="' + f + '" data-si="' + si + '" data-ri="' + ri + '"' +
                        ' data-ph="' + esc(ph) + '">' + esc(r[f]) + '</span>';
                };
                return '<div class="de-cc-row">' +
                    '<div class="de-cc-line">' +
                    field('left', t('de_cc_ph_left', 'causa…'), 'de-cc-side') +
                    '<span class="de-cc-conn" style="border-color:' + esc(fm.color) + ';color:' + esc(fm.color) + '">' +
                    '<b class="de-cc-arr">' + arr + '</b>' +
                    field('conn', t('de_cc_ph_conn', 'connettivo…'), 'de-cc-conn-txt') +
                    '<b class="de-cc-arr">' + arr + '</b></span>' +
                    field('right', t('de_cc_ph_right', 'effetto…'), 'de-cc-side') +
                    '</div>' +
                    '<div class="de-cc-meta">' +
                    '<span class="de-cc-badge' + (r.origin === 'manual' ? ' de-cc-badge-man' : '') + '">' + esc(origin) + '</span>' +
                    // Famiglia = colore del nesso: quattro pallini, quello attivo cerchiato.
                    '<span class="de-cc-fams" role="group" aria-label="' + esc(t('de_cc_fam', 'Famiglia del nesso')) + '">' +
                    FAMS.map(function (f) {
                        const m = famMeta(f);
                        return '<button type="button" class="de-cc-fam' + (r.family === f ? ' on' : '') + '"' +
                            ' style="background:' + esc(m.color) + '" title="' + esc(m.label) + '"' +
                            ' aria-pressed="' + (r.family === f ? 'true' : 'false') + '"' +
                            ' onclick="MappAIDocEditor.ccFamily(' + si + ',' + ri + ',\'' + f + '\')"></button>';
                    }).join('') + '</span>' +
                    '<button type="button" class="de-t de-cc-type" onclick="MappAIDocEditor.ccType(' + si + ',' + ri + ')" title="' +
                    esc(r.type === 'contrast' ? t('de_cc_to_cause', 'Trasformalo in causa → effetto') : t('de_cc_to_contrast', 'Trasformalo in contrasto ↔')) + '">' + arr + '</button>' +
                    '<span class="de-cc-tools">' +
                    '<button type="button" class="de-t" onclick="MappAIDocEditor.ccMove(' + si + ',' + ri + ',-1)" title="' + esc(t('de_up', 'Sposta su')) + '"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>' +
                    '<button type="button" class="de-t" onclick="MappAIDocEditor.ccMove(' + si + ',' + ri + ',1)" title="' + esc(t('de_down', 'Sposta giù')) + '"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>' +
                    '<button type="button" class="de-t" onclick="MappAIDocEditor.ccAdd(' + si + ',' + ri + ')" title="' + esc(t('de_cc_add_here', 'Aggiungi un nesso qui sotto')) + '"><i data-lucide="plus" class="w-3.5 h-3.5"></i></button>' +
                    '<button type="button" class="de-t de-del" onclick="MappAIDocEditor.ccDel(' + si + ',' + ri + ')" title="' + esc(t('de_del', 'Elimina')) + '"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>' +
                    '</span></div></div>';
            }).join('');
            return '<div class="de-cc-sec' + (sec.kind === 'cross' ? ' de-cc-sec-cross' : '') + '">' +
                '<div class="de-cc-sec-title">' + esc(sec.label) +
                (sec.kind === 'cross' ? ' <span class="de-cc-sec-tag">' + esc(t('de_cc_bridges', 'fra rami diversi')) + '</span>' : '') +
                '</div>' + rows +
                (sec.truncated ? '<div class="de-cc-trunc">+' + sec.truncated + ' ' + esc(t('cc_truncated', 'altri nessi non mostrati')) + '</div>' : '') +
                '<button type="button" class="de-cc-addrow" onclick="MappAIDocEditor.ccAdd(' + si + ',' + (sec.rows.length - 1) + ')">+ ' + esc(t('de_cc_add', 'nesso')) + '</button>' +
                '</div>';
        }).join('');

        const n = CC().countRows(_cc);
        const tipo = window.MappAIPrintLayout?.tipografia?.('causal');
        return '<div class="de-sheet causal" style="--de-cc-corpo:' + (tipo?.corpo ?? 12) + 'pt;--de-cc-interlinea:' +
            (tipo?.interlinea ?? 1.7) + '">' +
            '<div class="de-sheet-head">' +
            '<div class="de-sheet-title">' + esc(t('cc_doc_title', 'Catena dei perché')) + '</div>' +
            '<div class="de-sheet-sub">' + esc(CCU().mapName()) + ' · ' +
            esc(t('cc_footer', 'nessi estratti dalla mappa e dalle descrizioni — nessuna AI')) + '</div>' +
            '<div class="de-badge">' + n + ' ' + esc(n === 1 ? t('de_cc_nexus', 'nesso') : t('de_cc_nexi', 'nessi')) + '</div>' +
            '<div class="de-cc-legend">' + legend + '</div>' +
            '</div>' +
            secs +
            '<div class="de-note">' + esc(t('de_cc_foot', 'La versione rivista vale per il documento stampabile, per le pagine in coda al foglio dei nodi e per il vault. La mappa non viene toccata.')) + '</div>' +
            '</div>';
    }

    function _synthSheet() {
        const TAGS = { h3: t('de_tag_h3', 'Titolo'), h4: t('de_tag_h4', 'Sottotitolo'), p: t('de_tag_p', 'Testo'), li: t('de_tag_li', 'Elenco'), blockquote: t('de_tag_q', 'Nota') };
        // Il menu dei tipi: sottotitolo esplicativo, così «Nota» non resta un
        // tipo che esiste nel modello ma che nessuno sa come ottenere.
        const TAG_DESC = {
            h3: t('de_tag_h3_d', 'apre una sezione'),
            h4: t('de_tag_h4_d', 'divide la sezione'),
            p: t('de_tag_p_d', 'il testo che si legge'),
            li: t('de_tag_li_d', 'voce puntata'),
            blockquote: t('de_tag_q_d', 'a margine, in corsivo')
        };
        const TAG_ORDER = ['h3', 'h4', 'p', 'li', 'blockquote'];
        /** Menu dei tipi: `mode` 'set' cambia il blocco i, 'add' ne aggiunge uno sotto. */
        const tagMenu = (i, mode, cur) => '<div class="de-b-menu">' +
            TAG_ORDER.map(function (tg) {
                return '<button type="button" class="de-ns-mi' + (mode === 'set' && tg === cur ? ' active' : '') + '"' +
                    ' onclick="MappAIDocEditor.' + (mode === 'set' ? 'setBlockTag' : 'addBlock') + '(' + i + ',\'' + tg + '\')">' +
                    '<b>' + esc(TAGS[tg]) + '</b><small>' + esc(TAG_DESC[tg]) + '</small></button>';
            }).join('') + '</div>';

        const blocks = _syn.blocks.map(function (b, i) {
            // Blocco generato (citazioni numerate, catena dei perché): resta com'è,
            // in posizione. Non si edita — il suo contenuto viene dalla fonte.
            if (b.tag === 'raw') {
                // `data-ap-skip`: il lettore ad alta voce salta il materiale
                // generato, qui come nel documento stampabile.
                return '<div class="de-block de-b-raw">' +
                    '<div class="de-b-locked" data-ap-skip>' + b.html + '</div>' +
                    '</div>';
            }
            // Il campo editabile porta il TAG VERO del blocco (h3/h4/p/blockquote;
            // «li» diventa un p, un <li> fuori da una lista non è HTML valido).
            // Senza, il lettore non riconoscerebbe i blocchi e leggerebbe tutto
            // il foglio in un fiato, etichette comprese.
            const et = (b.tag === 'li') ? 'p' : b.tag;
            return '<div class="de-block de-b-' + b.tag + '">' +
                (_bMenu === i ? tagMenu(i, 'set', b.tag) : '') +
                (_bMenu === -100 - i ? tagMenu(i, 'add', null) : '') +
                '<' + et + ' class="de-b-txt" contenteditable="true" role="textbox" aria-label="' + esc((TAGS[b.tag] || b.tag) + ' ' + (i + 1)) + '"' +
                ' data-b="' + i + '" data-ph="' + esc(t('de_ph_b', 'Scrivi…')) + '">' + b.html + '</' + et + '>' +
                '<span class="de-b-tools">' +
                '<button type="button" class="de-t' + (_bMenu === i ? ' de-t-on' : '') + '" onclick="MappAIDocEditor.blockMenu(' + i +
                ')" aria-expanded="' + (_bMenu === i) + '" aria-label="' + esc(t('de_tag_tip', 'Cambia il tipo di questo blocco')) +
                '" title="' + esc(t('de_tag_tip', 'Cambia il tipo di questo blocco')) + '"><i data-lucide="list-tree" aria-hidden="true"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveBlock(' + i + ',-1)" title="' + esc(t('de_up', 'Sposta su')) + '"><i data-lucide="chevron-up" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t" onclick="MappAIDocEditor.moveBlock(' + i + ',1)" title="' + esc(t('de_down', 'Sposta giù')) + '"><i data-lucide="chevron-down" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t' + (_bMenu === -100 - i ? ' de-t-on' : '') + '" onclick="MappAIDocEditor.blockAddMenu(' + i + ')" title="' + esc(t('de_add_b_tip', 'Aggiungi un blocco qui sotto: scegli il tipo')) + '"><i data-lucide="plus" class="w-3.5 h-3.5"></i></button>' +
                '<button type="button" class="de-t de-del" onclick="MappAIDocEditor.delBlock(' + i + ')" title="' + esc(t('de_del', 'Elimina')) + '"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>' +
                '</span></div>';
        }).join('');
        const stale = DE().audioStale(_syn.base, _syn.blocks);
        const tipo = _tipografiaEditor();
        return '<div class="de-sheet synth" style="--de-synth-corpo:' + (tipo?.corpo ?? 12) + 'pt;--de-synth-interlinea:' +
            (tipo?.interlinea ?? 1.7) + '">' +
            '<div class="de-sheet-head">' +
            '<div class="de-sheet-title"' + (_chatRef() ? ' contenteditable="true" data-chat-syn-title role="textbox" aria-label="' +
                esc(t('rv_label', 'Titolo')) + '"' : '') + '>' + esc(_syn.data.branchLabel || t('de_synth', 'Sintesi')) + '</div>' +
            '<div class="de-sheet-sub">' + esc(_syn.data.mapName || '') + ' · ' + esc(t('de_synth', 'Sintesi')) + '</div>' +
            _bancoChatButton() +
            _deChip() +
            // Lettura ad alta voce del testo IN EDITING: il chip legge i blocchi
            // qui sotto, non una copia. L'evidenziazione usa la CSS Custom
            // Highlight API (Range, nessun tag iniettato) → si può leggere un
            // campo contenteditable senza sporcare quello che poi si salva.
            '<div class="de-tts-row"><span class="de-tts-lbl">' + esc(t('de_tts_label', 'Ascolta come suona')) + '</span>' +
            '<span id="de-tts-slot" data-tts-body="#de-blocks"></span></div>' +
            '</div>' +
            _impostazioni({ testo: _bloccoTesto(), vincoli: _notaStampa(), avviso: stale ? t('de_set_voce', 'Il testo è cambiato: la voce naturale registrata va rifatta.') : '' }) +
            '<div class="de-blocks" id="de-blocks">' + blocks + '</div>' +
            '<button type="button" class="de-add" onclick="MappAIDocEditor.addBlock(' + (_syn.blocks.length - 1) + ',\'p\')"><i data-lucide="plus" class="w-4 h-4"></i> ' + esc(t('de_add_block', 'Aggiungi un paragrafo')) + '</button>' +
            /* ⚠️ Questa riga diceva solo «non si modificano da qui», ed era vera
               finché non si poteva farci NIENTE. Da quando esiste «Sezioni» si
               possono spegnere, e lasciarla com'era voleva dire che il foglio
               contraddiceva un comando che ha due dita più in alto. */
            '<div class="de-note">' + esc(t('de_synth_note',
                'Le fonti citate e la catena dei perché sono generate: qui non si modificano, ma da «Sezioni» si può scegliere se farle comparire nel foglio. I richiami [1] [2] restano nel testo e seguono le Note.')) + '</div>' +
            '</div>';
    }

    // Testo di una card del foglio nodi → modello (senza re-render: il cursore
    // resta dov'è; badge e bordo ambra si aggiornano da soli).
    function _commitNs(el) {
        const i = parseInt(el.getAttribute('data-i'), 10);
        if (isNaN(i) || !_sheet) return;
        const ns = el.getAttribute('data-ns');
        const txt = el.innerText.replace(/\n+/g, ' ');
        const m = /^kw:(\d+)$/.exec(ns);
        if (m) _sheet.cards = NS().setKeyword(_sheet.cards, i, parseInt(m[1], 10), txt);
        else if (ns === 'label' || ns === 'desc') _sheet.cards = NS().setField(_sheet.cards, i, ns, txt);
        else return;
        _dirty = true; _paintDirty(); _paintNsCount(i);
    }

    // ── binding ─────────────────────────────────────────────────────────────
    function _legaMenuScelta(trigger, menu, applica) {
        const doc = trigger.ownerDocument;
        const vociAttive = () => Array.from(menu.querySelectorAll('button:not(:disabled)'));
        let ingresso;
        trigger.addEventListener('keydown', e => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
            e.preventDefault();
            const voci = vociAttive();
            ingresso = e.key === 'ArrowUp' ? voci.at(-1) : voci[0];
            if (menu.matches(':popover-open')) { ingresso?.focus(); ingresso = null; }
            else trigger.click();
        });
        menu.addEventListener('beforetoggle', e => {
            trigger.setAttribute('aria-expanded', String(e.newState === 'open'));
        });
        menu.addEventListener('toggle', e => {
            if (e.newState !== 'open') return;
            if (!menu.contains(doc.activeElement)) {
                (ingresso || menu.querySelector('[aria-checked="true"]:enabled') || vociAttive()[0])?.focus();
            }
            ingresso = null;
        });
        menu.addEventListener('keydown', e => {
            if (e.key === 'Escape' || e.key === 'Tab') {
                if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
                menu.hidePopover();
                trigger.focus({preventScroll: true});
                return;
            }
            const voci = vociAttive(), i = voci.indexOf(doc.activeElement);
            const prossima = { Home: voci[0], End: voci.at(-1),
                ArrowDown: voci[(i + 1) % voci.length], ArrowUp: voci[(i - 1 + voci.length) % voci.length] };
            if (!Object.hasOwn(prossima, e.key) || !prossima[e.key]) return;
            e.preventDefault();
            prossima[e.key].focus();
        });
        menu.addEventListener('click', e => {
            const voce = e.target.closest('[data-valore]');
            if (!voce || voce.disabled || trigger.disabled) return;
            menu.hidePopover();
            trigger.focus({preventScroll: true});
            if (voce.getAttribute('aria-checked') !== 'true') applica(voce.dataset.valore);
            if (!trigger.isConnected) doc.getElementById(trigger.id)?.focus({preventScroll: true});
        });
    }

    // Il select conserva il valore e gli eventi di cambio usati da salvataggio, cronologia e stampa.
    let prossimaScelta = 0;
    function menuDaSelect(select, {id = 'de-font-menu-' + ++prossimaScelta, sede = select?.parentElement, descrivi, misura} = {}) {
        if (!select) return;
        const doc = select.ownerDocument;
        const nascosto = select.hidden;
        const nome = select.getAttribute('aria-label') || select.labels?.[0]?.textContent.trim() || '';
        const voci = () => Array.from(select.options, o => descrivi
            ? [o.value, ...descrivi(o), o.disabled] : [o.value, o.textContent, o.dataset.descrizione, o.disabled]);
        const pezzo = doc.createElement('template');
        function prepara() {
            pezzo.innerHTML = _menuScelta(id, nome, voci().map(([valore, et, dettaglio, disattiva]) => [valore, et, disattiva, dettaglio]),
                select.value, select.selectedOptions[0]?.textContent || nome);
        }
        prepara();
        const [trigger, menu] = pezzo.content.children;
        select.hidden = true;
        select.after(trigger);
        sede.append(menu);
        function aggiorna() {
            const scelta = select.selectedOptions[0];
            const [etichetta, dettaglio] = scelta && descrivi ? descrivi(scelta) : [scelta?.textContent || nome];
            trigger.firstElementChild.textContent = etichetta;
            if (dettaglio) {
                const tariffa = doc.createElement('small'); tariffa.textContent = dettaglio;
                trigger.firstElementChild.append(' ', tariffa);
            }
            trigger.title = dettaglio ? etichetta + ' · ' + dettaglio : etichetta;
            trigger.setAttribute('aria-label', nome + ' · ' + trigger.title);
            trigger.disabled = select.disabled;
            menu.querySelectorAll('[data-valore]').forEach(voce => {
                voce.setAttribute('aria-checked', String(voce.dataset.valore === select.value));
            });
            if (trigger.disabled && menu.matches(':popover-open')) menu.hidePopover();
        }
        select.addEventListener('change', aggiorna);
        _legaMenuScelta(trigger, menu, value => {
            select.value = value;
            select.dispatchEvent(new doc.defaultView.Event('change', {bubbles: true}));
        });
        aggiorna();
        const dimensiona = () => { if (trigger.isConnected) misura?.(trigger, voci()); };
        let osserva;
        if (descrivi && doc.defaultView?.MutationObserver) {
            osserva = new doc.defaultView.MutationObserver(() => {
                const fuoco = menu.contains(doc.activeElement);
                prepara();
                menu.replaceChildren(...pezzo.content.lastElementChild.children);
                aggiorna(); dimensiona();
                if (fuoco && menu.matches(':popover-open')) (menu.querySelector('[aria-checked="true"]:enabled') || menu.querySelector('button:enabled'))?.focus();
            });
            osserva.observe(select, { childList: true, subtree: true, attributes: true, characterData: true });
        }
        if (misura) { dimensiona(); doc.fonts?.ready.then(dimensiona); }
        return { trigger, aggiorna, stacca() {
            osserva?.disconnect(); select.removeEventListener('change', aggiorna);
            trigger.remove(); menu.remove(); select.hidden = nascosto;
        } };
    }

    function _bindMenuFoglio(host) {
        const applica = {
            'de-ns-scelta-tipo': nsSetAll,
            'de-ns-scelta-profondita': nsSetDepth,
            'de-ns-scelta-formato': nsSetFmt,
            'de-fc-facce': valore => setFacce(valore === 'a6' ? valore : Number(valore))
        };
        Object.entries(applica).forEach(([id, scegli]) => {
            const trigger = host.querySelector('#' + id);
            if (!trigger) return;
            const menu = host.querySelector('#' + trigger.getAttribute('popovertarget'));
            // Il menu vive fuori dal foglio per conservare la scala dei comandi anche con lo zoom delle card.
            trigger.closest('.de-doc').append(menu);
            _legaMenuScelta(trigger, menu, scegli);
        });
    }

    function _bind(host) {
        // Quiz, aperte, carte a una/due facce e sintesi condividono i campi
        // dell'editor. L'ID segue il campo anche quando cambia il suo ordine.
        if (host.querySelector('#de-banco-slot')) {
            const items = _syn?.blocks || _doc.items;
            host.querySelectorAll('.de-sheet [data-f="question"],.de-sheet [data-b]').forEach(field => {
                const row = field.closest('.de-item,.de-fc-cella,.de-fc-riga,.de-block');
                const id = items[field.dataset.b ?? field.dataset.i]?.chatItemId;
                if (row && id) row.dataset.deChatId = id;
            });
        }
        // Il picker colore è DENTRO l'HTML rigenerato: va riagganciato a ogni render.
        const col = host.querySelector('#de-color');
        if (col) col.addEventListener('change', function () { applyColor(col.value); });
        const font = host.querySelector('.de-bar select.de-font');
        if (font) menuDaSelect(font, {id: _kind === 'nodesheet' ? 'de-ns-scelta-font' : 'de-doc-font'});
        if (_kind === 'nodesheet' || _kind === 'flashcards') _bindMenuFoglio(host);

        // Gli altri listener stanno sull'HOST, che `host.innerHTML = …` NON distrugge:
        // senza questa guardia ogni render ne aggiungerebbe una copia (un incolla
        // inserirebbe il testo N volte, Ctrl+Z annullerebbe N operazioni, e la
        // cronologia si riempirebbe di snapshot identici). Il flag muore col nodo:
        // ELABORA ricrea #elab-doc-host a ogni suo render.
        if (host._deBound) return;
        host._deBound = true;
        host.addEventListener('focusout', function (e) {
            if (e.target.matches?.(_chatField)) _chatBookmark(host, e.target);
        });
        host.addEventListener('pointerdown', function (e) {
            if (!e.target.closest?.('[data-banco-chat]')) return;
            const field = document.activeElement;
            if (field?.matches(_chatField)) _chatBookmark(host, field);
            // Il click sul comando deve conservare anche una selezione all'indietro.
            if (e.button === 0) e.preventDefault();
        });
        host.addEventListener('click', function (e) {
            const btn = e.target.closest?.('[data-banco-chat]');
            if (btn) {
                if (_bancoSession) {
                    if (btn.hasAttribute('aria-busy')) _bancoSession.cancel();
                    else window.MappAIReview.closeChatMaterial();
                    return;
                }
                const active = document.activeElement;
                if (active?.matches(_chatField)) _chatBookmark(host, active);
                const last = host._deChatBookmark;
                const mark = last?.doc === (_syn || _doc) && (_syn?.blocks || _doc?.items || []).some(i => i.chatItemId === last.rowId) ? last : null;
                openChatBanco(_chatRef(), mark?.rowId, mark).catch(err => toast(err.message, 'error'));
            } else {
                const row = e.target.closest?.('[data-de-chat-id]');
                if (row && row.dataset.deChatId !== host._deChatBookmark?.rowId) {
                    const field = row.querySelector(_chatField);
                    if (field) _chatBookmark(host, field);
                }
                if (e.target.closest?.('.de-sheet-wrap button,.de-bar button,.de-bar select')) _leaveChatBanco();
            }
        }, true);
        host.addEventListener('beforeinput', e => {
            if (e.target.closest?.('.de-sheet-wrap')) _leaveChatBanco();
        });

        // testo: si scrive nel modello mentre si digita, senza ri-renderizzare
        // (un re-render sposterebbe il cursore).
        host.addEventListener('input', function (e) {
            const el = e.target;
            if (!el || !el.hasAttribute) return;
            if (_bancoSession && el.closest('.de-sheet-wrap')) _leaveChatBanco();
            if (el.hasAttribute('data-chat-syn-title') && _syn) {
                _syn.data.branchLabel = el.innerText.trim(); _dirty = true; _paintDirty(); return;
            }
            if (el.hasAttribute('data-b')) {
                _commitBlock(parseInt(el.getAttribute('data-b'), 10), el.innerHTML);
                // Il testo sotto la lettura è cambiato: via i chunk (e stop, se
                // stava leggendo la frase che si sta riscrivendo). Al prossimo
                // ▶ il lettore ricostruisce dal testo di adesso.
                try { if (window.MappAITTS && window.MappAITTS.invalidate) window.MappAITTS.invalidate(); } catch (er) {}
                return;
            }
            if (el.hasAttribute('data-oq')) {
                /* le RIGHE sono un <input number>: l'evento è lo stesso, ma il
                   valore sta in `.value` e non in `.innerText` */
                const io_ = parseInt(el.getAttribute('data-i'), 10);
                if (!isNaN(io_)) _commitField(io_, el.getAttribute('data-oq'), el.value);
                return;
            }
            if (el.hasAttribute('data-ns')) { _commitNs(el); return; }
            if (el.hasAttribute('data-cc')) { _commitCc(el); return; }
            const f = el.getAttribute('data-f');
            if (!f) return;
            if (f === 'title') { _doc.title = el.innerText.replace(/\s+/g, ' ').trim(); _dirty = true; _paintDirty(); return; }
            const i = parseInt(el.getAttribute('data-i'), 10);
            if (isNaN(i)) return;
            _commitField(i, f, el.innerText.replace(/\n+/g, ' '));
            // il contatore caratteri segue la digitazione (senza re-render)
            if (f === 'question' || f === 'answer') _paintCount(i);
            if (_kind === 'flashcards' && el.closest?.('.de-fc')) {
                _fcSporco = true;
                _aggiornaAvvisoFlash(host);
            }
        });

        /* 0128, allargamento 10: lasciando un campo di una carta cambiata, l'anteprima ricalcola i corpi come il foglio
           (PL.fitFlash); se si è passati a un altro campo, il cursore ci torna dopo il ridisegno */
        host.addEventListener('focusout', function (e) {
            const el = e.target;
            if (!_fcSporco || _kind !== 'flashcards' || !el || !el.closest || !el.closest('.de-fc')) return;
            _fcSporco = false;
            const rel = e.relatedTarget;
            const dove = (rel && rel.getAttribute && rel.closest && rel.closest('.de-fc') && rel.hasAttribute('data-f'))
                ? [rel.getAttribute('data-i'), rel.getAttribute('data-f')] : null;
            setTimeout(function () {
                if (_bancoSession) return;
                render();
                if (!dove) return;
                const h = _host();
                const n = h && h.querySelector('.de-fc [data-i="' + dove[0] + '"][data-f="' + dove[1] + '"]');
                if (n) n.focus();
            }, 0);
        });

        // primo tasto su un campo = punto di ripristino per l'annulla
        host.addEventListener('focusin', function (e) {
            const el = e.target;
            if (el && el.hasAttribute && (el.hasAttribute('data-f') || el.hasAttribute('data-b') || el.hasAttribute('data-ns') || el.hasAttribute('data-cc'))) {
                _snapshot(t('de_op_text', 'modifica testo'));
            }
        });

        // incolla SEMPRE come testo semplice: dal web arriverebbe markup che il
        // foglio non sa rendere (e che il sanitizer butterebbe comunque).
        host.addEventListener('paste', function (e) {
            const el = e.target;
            if (!el || !el.hasAttribute || !(el.hasAttribute('data-f') || el.hasAttribute('data-b') || el.hasAttribute('data-ns') || el.hasAttribute('data-cc'))) return;
            e.preventDefault();
            const txt = (e.clipboardData || window.clipboardData).getData('text/plain');
            document.execCommand('insertText', false, txt);
        });

        // Ctrl+Z dentro l'editor = annulla del DOCUMENTO. Senza questa cattura
        // finirebbe all'undo globale del grafo (che qui non c'entra nulla).
        host.addEventListener('keydown', function (e) {
            if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
                e.preventDefault(); e.stopPropagation();
                if (e.shiftKey) redo(); else undo();
            }
        }, true);

        // Invio: nei campi a riga singola non deve creare righe nel foglio; dentro
        // un blocco di sintesi inserisce un <br> (a capo VERO, che sopravvive alla
        // sanitizzazione) invece del <div> del browser, che verrebbe scartato
        // incollando le due righe in una parola sola.
        host.addEventListener('keydown', function (e) {
            const el = e.target;
            if (e.key !== 'Enter' || e.shiftKey || !el || !el.hasAttribute) return;
            if (el.hasAttribute('data-b')) {
                e.preventDefault();
                // insertLineBreak piazza anche il cursore DOPO l'a capo (con un
                // insertHTML('<br>') secco il testo successivo finirebbe prima).
                let ok = false;
                try { ok = document.execCommand('insertLineBreak'); } catch (err) { ok = false; }
                if (!ok) { try { document.execCommand('insertHTML', false, '<br>&#8203;'); } catch (err) { } }
                _commitBlock(parseInt(el.getAttribute('data-b'), 10), el.innerHTML);
                return;
            }
            // Foglio nodi: nessun campo è multiriga (titolo, parola chiave e
            // descrizione vengono impaginati dal motore di stampa).
            if (el.hasAttribute('data-ns') || el.hasAttribute('data-cc')) { e.preventDefault(); el.blur(); return; }
            const f = el.getAttribute('data-f');
            if (f && f !== 'explanation') { e.preventDefault(); el.blur(); }
        });

        host.addEventListener('click', function (e) {
            const b = e.target.closest ? e.target.closest('.de-slot') : null;
            if (b) applyColor(b.getAttribute('data-c'));
        });
    }

    // ── stili ───────────────────────────────────────────────────────────────
    // Idempotente, e per due vie: il flag di modulo e la presenza del foglio nel
    // documento. Serve la seconda perché ora la chiama anche chi NON apre un
    // editor (la console, per disegnare una barra in stile `.de-bar`), e quel
    // chiamante non sa se un editor sia mai stato montato.
    function _injectStyles() {
        if (_stylesInjected || document.getElementById('de-styles')) { _stylesInjected = true; return; }
        _stylesInjected = true;
        const css = `
${_deCornice()}
/* L'AREA DI EDITING di ELABORA (09/10/26, packet 0087 lotto 7, variante V2 scelta da Giacomo sul banco): niente
   fondo grigio, come la tela dei Consumi e delle Impostazioni AI. Senza il grigio le card restano distinte per il
   loro bordo (--mm-bordo, il grigio dei controlli e dei filetti): testata, domande, sezioni, blocchi della sintesi. */
#elab-doc-host { height:100%; overflow:auto; background:var(--mm-fondo, #fff); }
.de-list { max-width:900px; margin:0 auto; padding:26px 22px 60px; }
.de-list-head { margin-bottom:22px; }
.de-list-h { font-size:var(--de-fs-titolo, var(--mm-fs-titolo, 20px)); font-weight:900; color:var(--mm-testo, #404040); }
.de-list-p { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); line-height:1.65; color:#64748b; margin-top:6px; max-width:680px; }
.de-group { background:#fff; border:1px solid var(--mm-bordo, #cbd5e1); border-radius:calc(var(--mm-r-box, 16px) - 4px); margin-bottom:14px; overflow:hidden; }
.de-group-h { display:flex; align-items:center; gap:8px; font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:800; color:#475569; padding:11px 16px; background:#f8fafc; border-bottom:1px solid #eef2f6; }
.de-row { display:flex; align-items:center; gap:10px; width:100%; padding:11px 16px; background:#fff; border:0; border-top:1px solid #f1f5f9; cursor:pointer; text-align:left; font:inherit; }
.de-row:first-of-type { border-top:0; }
.de-row:hover { background:#eef2ff; }
.de-row-t { font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); font-weight:700; color:var(--mm-testo, #404040); flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.de-row-b { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:800; color:var(--mm-accent, #4f46e5); background:var(--mm-accent-soft, #eef2ff); border-radius:999px; padding:2px 9px; flex:0 0 auto; }
.de-row-m { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:var(--mm-testo-3, #64748b); flex:0 0 auto; }
.de-empty-row { padding:14px 16px; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:var(--mm-testo-3, #64748b); font-style:italic; }

.de-doc { display:flex; flex-direction:column; height:100%; }
.de-chat-doc { container:chat-editor / inline-size; min-width:0; }
.de-chat-layout { display:flex; flex:1 1 0; min-height:0; min-width:0; }
.de-chat-layout .de-sheet-wrap { min-width:0; }
.de-chat-doc .de-sheet-head { display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:12px; align-items:center; }
.de-chat-doc .de-sheet-head > * { grid-column:1; justify-self:center; max-width:100%; }
.de-chat-doc .de-sheet-head .de-sheet-title { min-width:0; overflow-wrap:anywhere; }
.de-chat-doc .de-sheet-head .de-banco-trigger { grid-column:2; grid-row:1 / 3; }
.de-banco-trigger[aria-expanded=true] { background:var(--mm-accent-soft,#eef2ff); color:var(--mm-accent,#4f46e5); }
.de-chat-layout.de-banco-open { display:grid; grid-template-columns:minmax(0,1fr) clamp(19rem,34%,27rem); }
#de-banco-slot { min-height:0; min-width:0; background:var(--mm-fondo,#fff); border-inline-start:1px solid var(--mm-bordo,#cbd5e1); overflow:auto; overscroll-behavior:contain; }
.de-banco-panel { height:100%; min-height:0; display:flex; flex-direction:column; color:var(--mm-testo,#404040); font-size:var(--mm-fs-label,14px); line-height:1.55; overflow-wrap:anywhere; }
.de-banco-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:12px 16px; border-bottom:1px solid var(--mm-bordo,#cbd5e1); background:var(--mm-fondo,#fff); }
.de-banco-head h2 { margin:0; font-size:var(--mm-fs-titolo,20px); font-weight:800; line-height:1.25; }
.de-banco-head { flex:0 0 auto; }
.de-banco-body { flex:1 1 auto; overflow:auto; overscroll-behavior:contain; padding:16px; }
.de-banco-panel p, .de-banco-panel h3, .de-banco-panel figure { margin:0 0 10px; }
.de-banco-panel h3 { font-size:var(--mm-fs-label,15px); font-weight:800; line-height:1.45; }
.de-banco-origin, .de-banco-proof figcaption { font-size:var(--mm-ctl-fs,12px); color:var(--mm-testo-2,#475569); }
.de-banco-nav { width:100%; max-width:100%; min-height:var(--mm-ctl-h,40px); margin-bottom:12px; padding:6px 9px; border:1px solid var(--mm-bordo,#cbd5e1); border-radius:var(--mm-r-btn,10px); font:inherit; color:inherit; background:var(--mm-fondo-sez,#f8fafc); }
.de-banco-issue { padding-block:10px; }
.de-banco-proof { padding:9px 12px; border-inline-start:3px solid var(--mm-accent,#4f46e5); background:var(--mm-fondo-sez,#f8fafc); }
.de-banco-proof blockquote { margin:0 0 5px; white-space:pre-wrap; }
.de-banco-actions { display:flex; flex-wrap:wrap; gap:var(--mm-btn-gap,8px); margin-block:12px; }
.de-banco-actions .de-btn, .de-banco-head .de-btn { white-space:normal; line-height:1.25; }
.de-banco-details { border-top:1px solid var(--mm-bordo,#cbd5e1); padding:8px 0; }
.de-banco-details summary { cursor:pointer; color:var(--mm-testo-2,#475569); font-weight:700; }
.de-banco-item-preview { display:none; }
.de-banco-details[open] > summary { margin-bottom:8px; }
.de-banco-source-text { max-height:18rem; overflow:auto; white-space:pre-wrap; padding:8px; background:var(--mm-fondo-sez,#f8fafc); }
.de-banco-trigger:focus-visible, .de-banco-panel :focus-visible { outline:2px solid var(--mm-focus,#ea580c); outline-offset:2px; }
.de-chat-doc .de-banco-active { box-shadow:inset 3px 0 var(--mm-accent,#4f46e5); }
@container chat-editor (max-width:52rem) {
    .de-chat-layout.de-banco-open { display:block; }
    .de-chat-layout.de-banco-open .de-sheet-wrap { display:none; }
    #de-banco-slot { height:100%; border-inline-start:0; }
    .de-banco-item-preview { display:block; }
}
.de-bar { display:flex; align-items:center; gap:var(--mm-btn-gap, 8px); padding:8px 14px; background:#fff; border-bottom:1px solid var(--mm-bordo, #cbd5e1); flex:0 0 auto; flex-wrap:wrap; }
.de-bar-tipografia, .de-bar-passi { display:flex; flex-wrap:wrap; align-items:center; gap:var(--mm-btn-gap, 8px); max-inline-size:100%; }
.de-bar-tipografia > :is(.de-font, .de-ns-menu-btn) { flex:1 1 100px; min-inline-size:0; }
.de-bar-passi { flex:none; }
.de-tipografia-correzione, .de-tipografia-correzione .de-bar-passi { gap:var(--mm-toolbar-gap-affini, 7px); }
.de-tipografia-correzione .de-bar-passi { flex:0 1 auto; }
:is(.de-bar, .elab-fonte-comandi):has(> .de-tipografia-correzione) { gap:var(--mm-toolbar-gap-gruppi, 12px); }
.de-correzione :is(.lettura-source-leggi,.lettura-source-campo,.elab-reading p,.elab-fig-tx,.elab-fig-pre,.elab-fig-righe,
    input[type="text"][data-campo]:not([data-campo="titolo"]),textarea[data-campo]) {
    font-size:calc(var(--de-correzione-corpo) * var(--lettura-src-zoom, 1));
    line-height:var(--de-correzione-interlinea);
}
.de-correzione :is(.lettura-source-leggi,.lettura-source-campo,.elab-reading p,.elab-fig-tx,.elab-fig-pre,.elab-fig-righe,
    input[type="text"][data-campo]:not([data-campo="titolo"]),textarea[data-campo]),
.de-correzione :is(.lettura-source-leggi,.elab-reading p,.elab-fig-pre,.elab-fig-righe) * {
    font-family:var(--de-correzione-font) !important;
}
.de-correzione :is(.lettura-source-testa > b,.elab-fig-h,input[data-campo="titolo"]) {
    font-size:32px; font-weight:900; overflow-wrap:anywhere;
}
/* Dentro la CONSOLE la maniglia della colonna sta nell'angolo in alto a sinistra
   dell'area, proprio alla quota della barra. Misurato: copriva i primi 20px del
   titolo — le lettere «Ca» di «Catena…» — e il clic lì finiva alla maniglia.
   La console-EDITOR è l'unica dove l'area sta a padding:0 (la tela è a filo),
   quindi il posto lo riserva la barra; ma il numero è lo STESSO token dell'area
   (--mnc-man-size), non un 46 scritto a mano: se la maniglia cambia taglia
   nell'officina, il respiro la segue. +12px di aria, che il resto della barra
   ha già. Fuori dalla console non serve e non c'è.
   ⚠️ Niente apici inversi in questo commento: è dentro un template literal e
   il primo che capita chiude la stringa (quarta volta nel progetto). */
.mm-console__area .de-bar { padding-left: calc(var(--mnc-man-size, 34px) + 12px); }
html.mn-bento-app .mm-box--piena .mm-console__area .de-bar { padding-inline-start: 14px; }
html.mn-bento-app #ec-file > .de-bar { gap: var(--mm-toolbar-gap-affini, 7px); }
html.mn-bento-app #ec-file > .de-bar > [data-menu-pdf] { padding-inline: 10px; }
html.mn-bento-app #elab-doc-host :is(.de-bar-tipografia, .de-bar-passi) {
    gap: var(--mm-toolbar-gap-affini, 7px);
}
html.mn-bento-app #elab-doc-host .de-bar:has(> :is(.de-bar-tipografia, .de-zoom)) {
    gap: var(--mm-toolbar-gap-gruppi, 12px);
}
html.mn-bento-app #elab-doc-host .de-zoom > .de-zlbl { padding-inline-start: 7px; }
html.mn-bento-app #elab-doc-host .de-sheet-title { font-size: 32px; overflow-wrap: anywhere; }
html.mn-bento-app #elab-doc-host .de-sheet-sub { font-size: calc(20px / var(--de-k, 1)); overflow-wrap: anywhere; }
/* Come nel laboratorio, titolo sulla prima riga e dati del documento affiancati.
   Le schede della chat conservano la colonna dedicata al Banco. */
html.mn-bento-app #elab-doc-host .de-sheet-head:not(.de-chat-doc *) {
    display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px;
}
html.mn-bento-app #elab-doc-host .de-sheet-head:not(.de-chat-doc *) .de-sheet-title { flex-basis:100%; }
html.mn-bento-app #elab-doc-host .de-sheet-head:not(.de-chat-doc *) :is(.de-sheet-sub,.de-badge,.mm-dh__r) { margin:0; }
/* Il titolo cede per primo: con i controlli a 40 la barra della sintesi (stile + Voce + HTML) a 1880 mandava
   «Esci» a capo. In una barra che va a capo il capo si decide PRIMA della compressione, quindi il titolo
   deve pesare poco nel conto della riga: base flessibile 0 (conta i suoi 120px minimi), poi cresce fino al
   suo testo (max-content) prima dello spazio vuoto. Il titolo intero sta comunque nella testata del foglio. */
.de-bar-t { font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); font-weight:700; color:var(--mm-testo, #404040); flex:999 1 0; min-width:120px; max-width:max-content; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.de-dirty { color:#f59e0b; font-size:20px; line-height:0; margin-left:4px; visibility:hidden; }
.de-spacer { flex:1 1 auto; }
/* LO STANDARD DEI CONTROLLI (11/10/26, packet 0087 lotto 10a, banco 10a — Giacomo: «applica V2»):
   bottone alto --mm-ctl-h (40), corpo --mm-ctl-fs (12), raggio --mm-r-btn (10), icona --mm-icona (20);
   a riposo il fondo di sezione col bordo, al passaggio l'accento tenue col testo d'accento. È il gemello
   di .mm-btn--secondario del motore, che legge gli stessi token. Niente font-family: la impone style.css. */
.de-btn { display:inline-flex; align-items:center; gap:var(--mm-btn-gap, 8px); min-height:var(--mm-ctl-h, 40px); border:var(--mm-bordo-spessore, 1px) solid var(--mm-bordo, #cbd5e1); background:var(--mm-fondo-sez, #f8fafc); color:var(--mm-testo-2, #475569); border-radius:var(--mm-r-btn, 10px); padding:0 12px; font-size:var(--mm-ctl-fs, 12px); font-weight:700; cursor:pointer; }
.de-btn svg { width:var(--mm-icona, 20px); height:var(--mm-icona, 20px); }
.de-btn:hover { background:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); }
.de-btn.de-primary { background:var(--mm-accent, #4f46e5); border-color:transparent; color:#fff; }
.de-btn.de-primary:hover { background:var(--mm-accent-hover, #4338ca); color:#fff; }
.de-btn.de-ghost { background:var(--mm-fondo, #fff); }
/* L'INTERRUTTORE acceso (0096, «Modalità esercizio» della Catena in ELABORA): lo stesso segno della voce
   attiva del motore (.mm-voce.is-attiva) — fondo stemperato, bordo e testo d'accento. Non pieno: pieno è il
   primario («Modifica», accanto), e un acceso uguale a lui si leggerebbe come un secondo comando principale. */
.de-btn[aria-pressed="true"], .de-btn[aria-pressed="true"]:hover { background:var(--mm-accent-soft, #eef2ff); border-color:var(--mm-accent, #4f46e5); color:var(--mm-accent, #4f46e5); }
/* Le due facce del bottone di uscita: convivono nel markup ed è _paintDirty()
   ad accendere quella giusta (vedi il commento lì). La faccia «sporca» parte
   spenta, così fra la scrittura dell'HTML e il primo ridisegno non lampeggiano
   tutte e due.
   ⚠️ Niente apici inversi qui dentro: questo CSS vive in un template literal. */
.de-btn .de-exit-clean, .de-btn .de-exit-dirty { display:inline-flex; align-items:center; gap:6px; }
.de-btn .de-exit-dirty { display:none; }
/* Il fondo di sezione raggruppa i comandi di formattazione. */
.de-style { display:inline-flex; align-items:center; gap:4px; height:var(--mm-ctl-h, 40px); padding:0 4px; background:var(--mm-toolbar-fondo, #f1f4f8); border:0; border-radius:var(--mm-r-btn, 10px); }
.de-sbtn { width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; border:0; background:transparent; color:var(--mm-testo-2, #475569); border-radius:var(--mm-r-btn, 10px); cursor:pointer; font-size:var(--mm-ctl-fs, 12px); font-weight:700; }
.de-sbtn:hover { background:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); }
.de-sep { width:1px; height:var(--mm-icona, 20px); background:var(--mm-bordo, #cbd5e1); margin:0 3px; }
.de-color { width:32px; height:32px; padding:0; border:var(--mm-bordo-spessore, 1px) solid var(--mm-bordo, #cbd5e1); border-radius:var(--mm-r-btn, 10px); background:none; cursor:pointer; }
.de-slots { display:inline-flex; gap:3px; }
.de-slot { width:16px; height:16px; border-radius:4px; border:1px solid rgba(15,23,42,.18); cursor:pointer; padding:0; }

/* Dimensione dell'anteprima: − 100% + . Sta a destra, staccata dalle azioni del
   documento (salva/stampa): non è una modifica al documento, è come lo si guarda. */
.de-zoom, .de-undo { display:inline-flex; align-items:center; gap:2px; height:var(--mm-ctl-h, 40px); padding:0 5px; margin-right:0;
           background:var(--mm-toolbar-fondo, #f1f4f8); border:0; border-radius:var(--mm-r-btn, 10px); }
.de-undo .de-zbtn svg { width:var(--mm-icona, 20px); height:var(--mm-icona, 20px); }
.de-zbtn, .de-zlbl { border:0; background:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-testo-2, #475569); border-radius:var(--mm-r-btn, 10px); cursor:pointer; }
.de-zbtn { width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center;
           font-size:var(--mm-ctl-fs, 12px); font-weight:700; line-height:1; }
.de-zlbl { min-width:44px; font-size:var(--mm-ctl-fs, 12px); font-weight:700; }
.de-zbtn:hover:enabled, .de-zlbl:hover:enabled { background:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); }
.de-zoom.changed .de-zlbl { color:var(--mm-accent, #4f46e5); }
.de-zbtn:focus-visible, .de-zlbl:focus-visible { outline:2px solid var(--mm-focus, #ea580c); outline-offset:2px; }
.de-misura { display:inline-flex; flex:none; align-items:center; gap:3px; color:var(--mm-testo-2,#475569); }
.de-misura:not(.de-passo-testo) { padding-inline:9px 5px; }
.de-misura:is(.de-zoom,.de-passo) > svg { inline-size:calc(17px / var(--de-k, 1)); block-size:calc(17px / var(--de-k, 1)); margin:0; flex:none; }
.de-misura > .de-zlbl { box-sizing:border-box; flex:none; inline-size:calc(52px / var(--de-k, 1)); min-inline-size:0;
    padding-inline:0; white-space:nowrap; font-variant-numeric:tabular-nums; }
.de-zoom:not(.de-misura) > .de-zlbl { flex:none; inline-size:52px; font-variant-numeric:tabular-nums; }
.de-misura-frecce button:disabled { opacity:.45; cursor:default; }
.de-misura-frecce { display:grid; }
.de-misura .de-misura-frecce .de-zbtn { position:relative; inline-size:calc(26px / var(--de-k, 1)); block-size:calc(20px / var(--de-k, 1)); }
.de-misura-frecce svg { position:absolute; inline-size:calc(13px / var(--de-k, 1)); block-size:calc(13px / var(--de-k, 1)); pointer-events:none; }
/* Il 30% si applica al vuoto fra i tratti anche nei pannelli con pulsanti più alti. */
.de-misura-frecce .de-zbtn:first-child svg { inset-block-start:calc(65% - 7.15px / var(--de-k, 1)); }
.de-misura-frecce .de-zbtn:last-child svg { inset-block-end:calc(65% - 7.15px / var(--de-k, 1)); }
/* Comandi della toolbar. Le classi degli stessi controlli nel corpo del foglio
   mantengono la resa dei campi e dei riquadri in cui vivono. */
:is(.de-bar,.de-toolbar-controls) :is(.de-btn:not(.de-primary), .de-sbtn, .de-zbtn, .de-zlbl, .de-sez > summary) {
    border-width:0; padding-inline:0; justify-content:center;
    background:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-testo-2, #475569);
}
.de-bar .de-btn[data-menu-pdf] { padding-block:7px; padding-inline:11px 5px; gap:7px 5px; }
:is(.de-bar,.de-toolbar-controls) :is(.de-btn:not(.de-primary), .de-sez > summary) { min-inline-size:var(--mm-ctl-h, 40px); }
:is(.de-bar,.de-toolbar-controls) :is(.de-btn:not(.de-primary), .de-sbtn, .de-zbtn, .de-zlbl, .de-sez > summary):hover:not(:disabled) {
    background:var(--mm-toolbar-hover-fondo, #4f46e5); color:var(--mm-toolbar-hover-testo, #fff);
    border:0; box-shadow:none;
}
:is(.de-bar,.de-toolbar-controls) :is(.de-btn:not(.de-primary), .de-sbtn)[aria-pressed="true"] {
    background:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-accent, #4f46e5);
    text-decoration:underline; text-underline-offset:.2em;
}
:is(.de-bar,.de-toolbar-controls) :is(.de-btn:not(.de-primary), .de-sbtn, .de-zbtn, .de-zlbl):active:enabled {
    background:#e0e7ff; color:var(--mm-accent, #4f46e5);
}
:is(.de-bar,.de-toolbar-controls) :is(.de-btn:not(.de-primary), .de-sbtn, .de-zbtn, .de-zlbl, .de-sez > summary):focus-visible {
    outline:2px solid var(--mm-focus, #ea580c); outline-offset:2px;
}
.de-bar .de-btn.de-btn--rosso:is(:hover:enabled, :focus-visible) { background:var(--mm-danger-soft, #fee2e2); color:var(--mm-danger, #dc2626); }
.de-bar .de-zoom.changed .de-zlbl { color:var(--mm-accent, #4f46e5); }
/* 0128, allargamento 7: il passo della dimensione e dell'interlinea nel riquadro del foglio, con la cornice dello zoom e
   alto come i comandi del riquadro (che stanno nel foglio ingrandito: le misure si dividono per --de-k) */
.de-passo { --de-k:calc(var(--de-zoom, 1) * var(--de-user, 1)); display:inline-flex; align-items:center; gap:calc(2px / var(--de-k));
            height:calc(var(--mm-ctl-h, 40px) / var(--de-k)); padding:0 calc(5px / var(--de-k)); color:var(--mm-testo-2, #475569);
            background:var(--mm-toolbar-fondo, #f1f4f8); border:0; border-radius:calc(var(--mm-r-btn, 10px) / var(--de-k)); }
.de-passo-testo { padding-inline:calc(10px / var(--de-k)); justify-content:center; }
.de-misura.de-passo-testo { padding-inline:calc(12px / var(--de-k)) calc(8px / var(--de-k)); }
.de-passo > svg { width:calc(var(--mm-icona, 20px) / var(--de-k)); height:calc(var(--mm-icona, 20px) / var(--de-k)); margin:0 calc(4px / var(--de-k)); flex:none; }
.de-passo .de-zbtn { width:calc(32px / var(--de-k)); height:calc(32px / var(--de-k)); font-size:calc(var(--mm-ctl-fs, 12px) / var(--de-k)); border-radius:calc(var(--mm-r-btn, 10px) / var(--de-k)); }
.de-passo .de-zlbl { min-width:calc(44px / var(--de-k)); font-size:calc(var(--mm-ctl-fs, 12px) / var(--de-k)); white-space:nowrap; }
.de-passo.changed .de-zlbl { color:var(--mm-accent, #4f46e5); }
.de-passo.off { opacity:.45; }
.de-passo.off button { cursor:not-allowed; }
/* 0128, allargamento 9: il blocco delle impostazioni — la riga corta dei vincoli e degli avvisi, sotto i passi */
.de-set-info { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); line-height:1.5; color:var(--mm-testo-2, #475569); margin-top:9px; padding-top:9px; border-top:1px solid #f1f5f9; }
.de-set-info.warn b { color:#7c2d12; }

/* Il contenitore di misura: le regole responsive guardano LA LARGHEZZA DI QUESTO
   riquadro, non quella della finestra — l'editor vive in un pannello di ELABORA
   (affiancato alla fonte), quindi le unità di viewport mentirebbero sullo
   spazio davvero disponibile. */
.de-sheet-wrap { flex:1 1 auto; overflow:auto; container-type:inline-size;
                 padding:24px clamp(14px,3%,56px) 80px; }
/* Il foglio: stesse misure del PDF (A4 a 800px, Space Mono, header card).
   --de-max = quanto può allargarsi · --de-zoom = ingrandimento proporzionale
   sugli schermi grandi. Nessuno dei due tocca la stampa: il PDF esce dai builder,
   che non leggono nulla di questa preview. */
/* --de-user = la dimensione scelta dal docente (bottoni − / + nella barra), che
   MOLTIPLICA quella automatica. Il max-width min(…, 100%): con lo zoom il 100%
   vale la larghezza del pannello diviso lo zoom, quindi il foglio si ferma al
   bordo del pannello per costruzione — a qualunque ingrandimento, senza dover
   ricalcolare i tetti a mano. Nulla di tutto questo tocca la stampa: i builder
   del PDF non leggono il CSS dell'anteprima. */
.de-sheet { --de-max:800px; --de-zoom:1; --de-user:1;
            /* 0128, allargamento 8 (Giacomo, 27/10: «molti testi nell'editor dei fogli nodo hanno una dimensione troppo piccola»;
               «alcuni sono titoli di opzioni, altri sono sottotitoli della testata, altri sono indicazioni o riferimenti tecnici»;
               «alliena tutti gli editor affinché i testi abbiano gli stessi token di dimensione e stile»). I testi dell'INTERFACCIA
               dell'editor stanno sulla famiglia C e restano fermi a ogni ingrandimento del foglio (÷ --de-k, come i comandi): titolo
               20 · titoli delle opzioni e targhette 12 (sezione) · sottotitoli, indicazioni e riferimenti tecnici 13 · comandi e voci
               14 · titoli delle parti 16. I testi del DOCUMENTO (domande, carte, paragrafi) crescono ancora col foglio. Fuori dal
               foglio (elenco, finestre) valgono i token del motore, senza divisione. */
            --de-k:calc(var(--de-zoom) * var(--de-user));
            --de-fs-titolo:calc(var(--mm-fs-titolo, 20px) / var(--de-k)); --de-fs-parte:calc(var(--mm-fs-testo, 16px) / var(--de-k));
            --de-fs-ctl:calc(var(--mm-ctl-fs, 14px) / var(--de-k)); --de-fs-label:calc(var(--mm-fs-label, 13px) / var(--de-k));
            --de-fs-sez:calc(var(--mm-fs-sez, 12px) / var(--de-k));
            zoom:calc(var(--de-zoom) * var(--de-user));
            width:100%; max-width:min(var(--de-max), 100%); margin:0 auto;
            font-family:var(--doc-font, var(--app-font, 'Space Mono', var(--emoji-font), monospace)); color:var(--mm-testo, #404040); }
/* ⚠️ Il carattere del DOCUMENTO nell'anteprima ha bisogno di !important e di
   specificità: style.css porta una regola sull'universale con font-family
   var(--app-font) !important, che batte qualunque regola di modulo non-important
   — compresa quella qui sopra (misurato: il foglio restava in Space Mono con
   Atkinson già scelto). Una classe in più basta a superarla, e la regola vale
   solo quando una scelta c'è davvero: senza .de-fontdoc il foglio segue la
   Cabina come tutto il resto.
   (E niente apici inversi in questo commento: siamo dentro un template literal,
   dove chiuderebbero la stringa — trappola nota, ottava volta.) */
.de-fontdoc .de-sheet, .de-fontdoc .de-sheet * { font-family:var(--doc-font) !important; }
/* Stesse misure della cornice condivisa (mappai-doc-head.js): l'anteprima
   non può essere impaginata diversamente dal foglio che descrive. */
/* 13/10 (0087 lotto 10d, Giacomo: «mantieni i colori differenziati per tipi di materiali», «falli diventare token»):
   i colori di genere sono i token --mm-genere-* di mappai-modal-tokens.css (quiz = accento; flash = --mm-ok;
   foglio = arancio, testo scuro, tenue; aree = teal). Due valori si sono unificati: il tratteggio delle card del
   foglio (#fb923c) va sul colore del genere, le due tinte arancio (#ffedd5 badge, #fff7ed formati) su una sola;
   lo small del formato attivo (#ea580c, che era il colore del fuoco) sul testo del genere. Il verde del «giusto»
   (.de-opt.correct) resta --mm-ok; gli arancio di avviso (.de-limit.warn, .over) restano: sono l'ambra del 10f. */
.de-sheet-head { text-align:center; padding:26px 16px 20px; background:#fff; border-radius:var(--mm-r-box, 16px); margin-bottom:24px; border:var(--mm-bordo-spessore, 1px) solid var(--mm-bordo, #cbd5e1); border-bottom:2px solid var(--mm-genere-quiz, #4f46e5); }
.de-sheet.flash .de-sheet-head { border-bottom-color:var(--mm-genere-flash, #059669); }
.de-sheet-title { font-size:var(--de-fs-titolo, var(--mm-fs-titolo, 20px)); font-weight:900; color:var(--mm-testo, #404040); outline:none; }
.de-sheet-sub { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:#64748b; margin-top:4px; }
.de-quiz-sub { font-size:calc(20px / var(--de-k, 1)); }
.de-cartoncini [data-apri-raccolta][hidden] { display:none; }
.de-cartoncini.de-toolbar-controls [data-apri-raccolta] { padding-inline:12px; }
.de-badge { display:inline-block; margin-top:8px; background:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); border-radius:999px; padding:2px 12px; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:bold; }
.de-sheet.quiz .mm-dh__c { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); }
@media screen { .de-sheet .mm-dh__r .mm-dh__c--mat { font-size:calc(var(--mm-fs-testo,16px) / var(--de-k,1)); } }
.de-quiz-comandi, .de-quiz-comandi > div { display:flex; flex-wrap:wrap; align-items:center; gap:var(--mm-btn-gap,8px); }
.de-quiz-comandi { column-gap:var(--mm-gap,12px); margin-block-end:12px; }
.de-quiz-comandi .de-ns-check { min-height:calc(var(--mm-ctl-h,40px) / var(--de-k,1)); }
.de-quiz-comandi .de-ns-check, .de-quiz-comandi .de-ns-check:has(input:enabled):hover { background-color:transparent; }
.de-quiz-stampa .de-quiz-stampa-label { text-transform:none; letter-spacing:normal; }
.de-quiz-stampa .de-ns-check:has(input:disabled) { color:var(--mm-testo-3,#64748b); cursor:default; }
.de-sheet.flash .de-badge { background:var(--mm-genere-flash-soft, #dcfce7); color:var(--mm-genere-flash, #059669); }
.de-sec-title { font-size:var(--de-fs-parte, var(--mm-fs-testo, 16px)); font-weight:900; color:var(--mm-genere-quiz, #4f46e5); margin:20px 0 14px; padding-bottom:5px; border-bottom:2px solid var(--mm-bordo, #cbd5e1); }
.de-sheet.flash .de-sec-title { color:var(--mm-genere-flash, #059669); }
/* ── Griglia della preview ────────────────────────────────────────────────
   Una colonna di default; due quando il pannello è largo abbastanza perché
   una colonna resti leggibile (~520px l'una). align-items:start = le card
   non si allungano per pareggiare la vicina (altezze diverse = altezze vere).
   L'ordine resta quello di lettura: sinistra→destra, riga per riga, e ogni
   card porta il proprio numero («CARTA 3») — riordinare resta chiaro. */
.de-items { display:grid; grid-template-columns:1fr; gap:16px; align-items:start; }
/* 0128, allargamento 10: l'anteprima delle flashcard (misure e corpi dalla geometria del foglio, in cqw della carta) */
.de-fc.una { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:18px 10px; align-items:start; }
.de-fc.due { display:flex; flex-direction:column; gap:22px; }
.de-fc-coppia { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; align-items:start; }
.de-sheet.a6 .de-fc-coppia { gap:0; }
.de-fc-carta { container-type:inline-size; display:grid; }
.de-fc-corpo { box-sizing:border-box; background:#fff; display:flex; flex-direction:column; overflow:clip; min-width:0; }
.de-fc-fronte, .de-fc-retro { box-sizing:border-box; display:flex; flex-direction:column; }
.de-fc-retro { flex:1 1 auto; justify-content:center; }
.de-fc-intera { flex:1 1 auto; }
.de-fc-qbox { flex:1 1 auto; display:flex; align-items:center; }
.de-fc-qbox > .de-fc-q { flex:1 1 auto; }
.de-fc-abox { flex:1 1 auto; display:flex; flex-direction:column; justify-content:center; }
.de-fc-root, .de-fc-theme { font-weight:700; text-transform:uppercase; letter-spacing:.06em; overflow-wrap:anywhere; }
.de-fc-q { font-weight:bold; }
.de-fc-e { font-style:italic; }
.de-fc-q, .de-fc-a, .de-fc-e { outline:none; overflow-wrap:anywhere; border-radius:4px; }
.de-fc-q:focus, .de-fc-a:focus, .de-fc-e:focus { box-shadow:0 0 0 2px var(--mm-accent-soft, #eef2ff); }
.de-fc-e:empty::before { content:attr(data-ph); opacity:.45; }
/* la spiegazione vuota non occupa il posto che sulla carta stampata non ha: sta in fondo al retro, piccola, e rientra nel
   flusso appena la si scrive */
.de-fc-retro { position:relative; }
.de-fc-e:empty { position:absolute; left:8%; right:8%; bottom:2%; margin:0 !important; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)) !important; line-height:1.4 !important; }
.de-fc .de-item-h { margin-bottom:6px; }
.de-item { background:#fff; border-radius:calc(var(--mm-r-box, 16px) - 4px); padding:16px 20px; border:var(--mm-bordo-spessore, 1px) solid var(--mm-bordo, #cbd5e1); border-left:4px solid var(--mm-genere-quiz, #4f46e5); }
.de-sheet.flash .de-item { border-left-color:var(--mm-genere-flash, #059669); }
.de-item-h { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
.de-qn { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.06em; color:var(--mm-genere-quiz, #4f46e5); }
/* Contatore caratteri della carta: nero finché il testo entra, ambra quando no. */
.de-count { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:700; color:#64748b; background:#f1f5f9;
            border-radius:999px; padding:1px 8px; white-space:nowrap; }
.de-count.over { color:#7c2d12; background:#ffedd5; }
.de-sheet.flash .de-qn { color:var(--mm-genere-flash, #059669); }
/* Strumenti di riga: attenuati ma SEMPRE presenti (a opacity:0 sparivano per chi
   naviga da tastiera) e pieni su hover o quando il fuoco entra nella riga. */
.de-item-tools { margin-left:auto; display:inline-flex; gap:2px; opacity:.45; transition:opacity .12s; }
.de-item:hover .de-item-tools, .de-block:hover .de-b-tools,
.de-item:focus-within .de-item-tools, .de-block:focus-within .de-b-tools { opacity:1; }
.de-t:focus-visible, .de-x:focus-visible, .de-letter:focus-visible, .de-slot:focus-visible,
.de-sbtn:focus-visible, .de-addopt:focus-visible, .de-add:focus-visible { outline:2px solid var(--mm-focus, #ea580c); outline-offset:2px; }
/* Gli strumenti di riga (su, giù, aggiungi, elimina) sono bottoni della barra messi nel foglio (10a, Giacomo:
   «stessa dimensione di bottone e icone dei bottoni della top bar»). Il foglio è ingrandito dal gradino e dallo
   zoom dell'utente: la misura si DIVIDE per quel fattore, così a schermo il bottone fa 40 e l'icona 20 a ogni
   gradino (nel foglio dei nodi, che non ha zoom, 40 e 20 pieni). */
.de-t { --de-k:calc(var(--de-zoom, 1) * var(--de-user, 1)); width:calc(var(--mm-ctl-h, 40px) * .75 / var(--de-k)); height:calc(var(--mm-ctl-h, 40px) * .75 / var(--de-k)); display:inline-flex; align-items:center; justify-content:center; border:0; background:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-testo-2, #475569); border-radius:calc(var(--mm-r-btn, 10px) / var(--de-k)); cursor:pointer; padding:0; }
.de-t svg { width:calc(var(--mm-icona, 20px) * .75 / var(--de-k)); height:calc(var(--mm-icona, 20px) * .75 / var(--de-k)); }
/* 12/10 (lotto 10-editor): i bottoni sugli item (su/giù, aggiungi, elimina) ridotti del 25 % — 30 e icone 15 a zoom 1 */
.de-t:hover:enabled { background:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); }
.de-t.de-del:hover:enabled { background:var(--mm-danger-soft, #fee2e2); color:var(--mm-danger, #dc2626); }
.de-t:disabled { opacity:.45; cursor:default; }
.de-q { font-size:calc(15px * var(--de-tk, 1)); font-weight:bold; color:var(--mm-testo, #404040); line-height:calc(1.55 * var(--de-tlk, 1)); margin-bottom:12px; outline:none; border-radius:6px; padding:2px 4px; }
.de-opts { display:flex; flex-direction:column; gap:8px; }
.de-opt { display:flex; align-items:flex-start; gap:10px; padding:8px 10px; border-radius:8px; background:#f8fafc; border:1px solid var(--mm-bordo, #cbd5e1); }
.de-opt.correct { background:#f0fdf4; border-color:#86efac; }
.de-letter { flex-shrink:0; width:24px; height:24px; border-radius:50%; background:var(--mm-toolbar-fondo, #f1f4f8); color:#475569; font:bold 12px 'Space Mono',monospace; display:flex; align-items:center; justify-content:center; border:0; cursor:pointer; }
.de-opt.correct .de-letter { background:var(--mm-ok, #059669); color:#fff; }
.de-opt-txt { font-size:calc(13px * var(--de-tk, 1)); color:var(--mm-testo, #404040); line-height:calc(1.5 * var(--de-tlk, 1)); flex:1 1 auto; outline:none; padding:2px 4px; border-radius:5px; }
.de-x { border:0; background:transparent; color:#64748b; font-size:15px; cursor:pointer; padding:0 4px; line-height:1; }
.de-x:hover { color:#dc2626; }
.de-addopt { align-self:flex-start; margin-top:2px; border:1px dashed #cbd5e1; background:#fff; color:#64748b; border-radius:8px; padding:5px 12px; font:700 11px 'Space Mono',monospace; cursor:pointer; }
.de-addopt:hover { border-color:#4f46e5; color:#4f46e5; }
.de-answer, .de-expl-row { margin-top:12px; }
.de-lbl { display:block; font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:var(--mm-testo-3, #64748b); margin-bottom:4px; }
/* DOMANDE APERTE: le aree (chip che si accendono, max due) e le righe. */
/* AVVIO / PONTE nella testata della domanda: due chip, uno acceso.
   ⚠️ margin-right:auto spinge gli strumenti (su · giù · + · cestino) a destra
   come prima — senza, il chip li trascinerebbe verso il centro e la colonna
   dei comandi ballerebbe da una domanda all'altra.
   L'AVVIO è ambra e non verde: non è uno stato «giusto», è un grado di
   difficoltà — il verde lo si legge come una spunta.
   (Niente apici inversi in questo commento: è dentro un template literal.) */
.de-liv { display:inline-flex; gap:4px; margin-right:auto; }
.de-liv-b { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.06em;
    padding:2px 8px; border-radius:999px; border:1px solid var(--mm-bordo, #cbd5e1); background:#fff;
    color:var(--mm-testo-3, #64748b); cursor:pointer; }
.de-liv-b:hover { border-color:#cbd5e1; color:#475569; }
.de-liv-b.on.base { background:#fef3c7; border-color:#fcd34d; color:#92400e; }
.de-liv-b.on.ponte { background:#eef2ff; border-color:#c7d2fe; color:#4338ca; }
.de-liv-b:focus-visible { outline:2px solid var(--mm-focus, #ea580c); outline-offset:2px; }
.de-oq-meta { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:12px; }
.de-oq-meta .de-lbl { margin-bottom:0; }
.de-oq-lbl-righe { margin-left:8px; }
.de-areas { display:inline-flex; gap:6px; flex-wrap:wrap; }
.de-area { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:700; padding:3px 10px; border-radius:999px;
  border:1px solid var(--mm-bordo, #cbd5e1); background:var(--mm-toolbar-fondo, #f1f4f8); color:#475569; cursor:pointer; }
.de-area:hover:not(:disabled) { border-color:#99f6e4; background:#f0fdfa; }
.de-area.on { background:var(--mm-genere-aree, #0f766e); border-color:var(--mm-genere-aree, #0f766e); color:#fff; }
/* spenta e non scegliibile: due aree ci sono già. Non si sostituisce a sorpresa. */
.de-area:disabled { opacity:.4; cursor:not-allowed; }
.de-area:focus-visible { outline:2px solid var(--mm-focus, #ea580c); outline-offset:2px; }
.de-lines { width:56px; font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); padding:3px 6px; border:1px solid var(--mm-bordo, #cbd5e1);
  border-radius:8px; font-family:inherit; color:var(--mm-testo, #404040); }
.de-oq-noaree { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:var(--mm-testo-3, #64748b); }
.de-a { font-size:calc(13px * var(--de-tk, 1)); color:#065f46; background:#f0fdf4; border-radius:8px; padding:8px 12px; outline:none; line-height:calc(1.5 * var(--de-tlk, 1)); }
.de-expl { font-size:calc(11px * var(--de-tk, 1)); color:#475569; font-style:italic; line-height:calc(1.5 * var(--de-tlk, 1)); background:#f8fafc; border-radius:8px; padding:7px 11px; outline:none; }
[contenteditable]:hover { box-shadow:inset 0 0 0 1px var(--mm-bordo, #cbd5e1); }
[contenteditable]:focus { box-shadow:inset 0 0 0 2px var(--mm-focus, #ea580c); background:#fff; }
[contenteditable]:empty:before { content:attr(data-ph); color:#64748b; font-style:italic; }
.de-add { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; margin-top:6px; padding:12px; border:2px dashed #cbd5e1; background:#fff; color:#64748b; border-radius:12px; font:700 12px 'Space Mono',monospace; cursor:pointer; }
.de-add:hover { border-color:#4f46e5; color:#4f46e5; background:#eef2ff; }

/* La carta in preview richiama la carta stampata: domanda sopra, piega
   tratteggiata, retro sul fondo verde. Solo resa a schermo — le misure vere
   della stampa restano quelle di mappai-print-layout.js. */
.de-sheet.flash .de-answer { margin-top:14px; padding-top:12px; border-top:1px dashed #cbd5e1; }
.de-sheet.flash .de-item { display:flex; flex-direction:column; }

/* ══ LA SCALA UNICA DELL'EDITOR (13/8 notte — lo standard è Sintesi/Catena) ══
   Prima c'erano DUE modi di occupare il pannello: Sintesi e Catena crescevano
   IN SCALA (zoom a gradini), quiz, domande aperte e flashcard si ALLARGAVANO
   restando a corpo piccolo — colonne da 1400px con testo a 13px, bande chiare
   ai lati, header minuscoli accanto a fogli enormi. Giacomo ha scelto il primo
   modo come standard: stessa larghezza visiva, stessi caratteri per riga della
   stampa (800px), testo che cresce col pannello.
   --de-lad È IL TOKEN: un gradino solo, deciso dalla larghezza del PANNELLO
   (container query sul wrap, non sulla finestra: l'editor può essere
   affiancato alla fonte). Chi deve crescere lo legge; toccando questi cinque
   numeri si ritara TUTTA la scala dell'editor, ogni genere insieme. */
.de-sheet { --de-lad:1; }
@container (min-width:1120px) { .de-sheet { --de-lad:1.3; } }
@container (min-width:1360px) { .de-sheet { --de-lad:1.6; } }
@container (min-width:1700px) { .de-sheet { --de-lad:1.85; } }
@container (min-width:1900px) { .de-sheet { --de-lad:2; } }
@container (min-width:2300px) { .de-sheet { --de-lad:2.4; } }
/* I fogli di TESTO seguono il gradino per intero: sintesi, catena, quiz e
   domande aperte (classe .quiz), flashcard. La larghezza di impaginazione
   resta 800 (i caratteri per riga del foglio stampato); il max-width
   min(…, 100%) fa sì che 800 × gradino non sfori mai il pannello. */
.de-sheet.synth, .de-sheet.causal, .de-sheet.quiz, .de-sheet.flash { --de-zoom:var(--de-lad); }
/* Le flashcard sono contenuto CORTO: dentro la stessa scala reggono due carte
   per riga (colonna visiva ≥ ~560px dal gradino 1.3 in su), tre sui pannelli
   larghi. La griglia divide la larghezza GIÀ scalata: la soglia è visiva.
   ⚠️ Il tetto largo vale SOLO da quando le colonne sono due: a colonna singola
   il foglio resta a 800 come tutti gli altri — misurato: a 1180 la carta
   singola usciva più larga del quiz accanto, e le bande non coincidevano. */
@container (min-width:1120px) { .de-sheet.flash { --de-max:1180px; } }
/* 0128, allargamento 10: le flashcard non stanno più in .de-items (l'anteprima è .de-fc, due carte per riga come sul
   foglio, o fronte e retro per riga): le due regole a 2 e 3 colonne sono uscite */
/* ── Il foglio dei NODI è l'eccezione dichiarata: specchia la stampa A4 e i
   corpi DENTRO le card sono calcolati dalla geometria della carta (px/mm) —
   uno zoom sopra quel calcolo scalerebbe due volte. Quindi le card continuano
   ad ALLARGARSI (è la carta che cresce), e alla scala unica si aggancia la
   sola TESTATA, che era rimasta minuscola accanto a card enormi. */
/* Un tetto comune conserva la scala delle card verticali del formato 2 × 1. */
.de-sheet-wrap:has(> .de-sheet.ns) { scrollbar-gutter:stable; }
.de-sheet.ns { --de-max:1180px; }
.de-sheet.ns .de-sheet-head { zoom:var(--de-lad); }

/* (La scala di Sintesi e Catena vive nel token --de-lad qui sopra: era il loro
   modo di crescere, ed è diventato lo standard di tutti i fogli di testo.) */

/* ── Catena dei perché: stessa resa del documento stampato ───────────────── */
.de-sheet.causal .de-sheet-head { border-bottom-color:var(--mm-genere-quiz, #4f46e5); }
.de-cc-legend { display:flex; flex-wrap:wrap; gap:12px; justify-content:center; margin-top:12px; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:#475569; }
.de-cc-leg i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:5px; vertical-align:-1px; }
.de-cc-sec { background:#fff; border-radius:calc(var(--mm-r-box, 16px) - 4px); padding:14px 18px; margin-bottom:14px; border:var(--mm-bordo-spessore, 1px) solid var(--mm-bordo, #cbd5e1); }
.de-cc-sec-cross { border:2px dashed #a5b4fc; }
.de-cc-sec-title { font-size:var(--de-fs-parte, var(--mm-fs-testo, 16px)); font-weight:900; color:var(--mm-genere-quiz, #4f46e5); margin:0 0 8px; padding-bottom:6px; border-bottom:1px solid #eef2ff; }
.de-cc-sec-tag { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.06em; color:var(--mm-testo-3, #64748b); }
.de-cc-row { padding:7px 0; border-bottom:1px dashed var(--mm-bordo, #cbd5e1); }
.de-cc-row:last-of-type { border-bottom:0; }
.de-cc-line { display:flex; align-items:baseline; gap:8px; flex-wrap:wrap; line-height:var(--de-cc-interlinea); font-size:var(--de-cc-corpo); }
.de-cc-side { flex:1 1 34%; min-width:min(120px, 100%); overflow-wrap:anywhere; color:var(--mm-testo, #404040); outline:none; padding:2px 5px; border-radius:6px; }
.de-cc-conn { display:inline-flex; align-items:baseline; gap:5px; border:1.5px solid; border-radius:9999px;
              padding:1px 9px; font-size:inherit; font-weight:700; max-inline-size:100%; min-inline-size:0; }
.de-cc-conn-txt { outline:none; min-width:min(52px, 100%); display:inline-block; overflow-wrap:anywhere; }
.de-cc-arr { font-weight:700; }
.de-cc-meta { display:flex; align-items:center; gap:8px; margin-top:3px; flex-wrap:wrap; }
.de-cc-badge { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); color:var(--mm-testo-3, #64748b); text-transform:uppercase; letter-spacing:.05em; }
.de-cc-badge-man { color:#4f46e5; }
.de-cc-fams { display:inline-flex; gap:3px; }
/* Pallini della famiglia: 14px di colore, ma il bersaglio del clic è 22px
   (i pallini stanno in fila e a 14 si sbaglia mira). */
.de-cc-fam { width:22px; height:22px; padding:0; border:0; border-radius:50%; cursor:pointer;
             background-clip:content-box !important; border:4px solid transparent; }
.de-cc-fam.on { outline:2px solid #0f172a; outline-offset:-1px; }
.de-cc-fam:focus-visible { outline:2px solid var(--mm-focus, #ea580c); outline-offset:1px; }
.de-cc-tools { margin-left:auto; display:inline-flex; gap:2px; opacity:.45; transition:opacity .12s; }
.de-cc-row:hover .de-cc-tools, .de-cc-row:focus-within .de-cc-tools { opacity:1; }
.de-cc-type { font:700 12px 'Space Mono',monospace; }
.de-cc-trunc { margin-top:6px; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:var(--mm-testo-3, #64748b); font-style:italic; }
.de-cc-addrow { margin-top:8px; border:1px dashed #cbd5e1; background:#fff; color:#64748b;
                border-radius:8px; padding:4px 12px; font:700 11px 'Space Mono',monospace; cursor:pointer; }
.de-cc-addrow:hover { border-color:#4f46e5; color:#4f46e5; background:#eef2ff; }

.de-sheet.synth .de-blocks { background:#fff; border-radius:var(--mm-r-box, 16px); padding:20px 24px; border:var(--mm-bordo-spessore, 1px) solid var(--mm-bordo, #cbd5e1); }
.de-block { position:relative; display:flex; align-items:baseline; gap:10px; padding:3px 0; }
/* Menu dei tipi di blocco (stessa forma di quello del foglio nodi). */
.de-b-menu { position:absolute; left:0; top:26px; z-index:6; width:min(250px,90%);
             background:#fff; border:1px solid var(--mm-bordo, #cbd5e1); border-radius:10px;
             box-shadow:0 12px 28px rgba(15,23,42,.16); padding:4px; }
.de-b-menu .de-ns-mi b { font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); }
.de-t.de-t-on { background:#eef2ff; color:#4f46e5; }
/* margin:0 — il campo editabile ora è il tag vero (p/h3/h4/blockquote), che
   porterebbe i margini di default del browser. */
.de-b-txt { flex:1 1 auto; outline:none; padding:3px 6px; border-radius:6px; min-height:1.2em; margin:0; }
/* Lettura ad alta voce del testo in editing */
.de-tts-row { display:flex; align-items:center; justify-content:center; gap:10px; margin-top:12px; flex-wrap:wrap; }
.de-tts-lbl { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:var(--mm-testo-3, #64748b); }
/* Il lettore audio nella testata della sintesi è un CONTROLLO (10a, Giacomo 11/10: «anche il player audio deve
   avere le dimensioni del chip e delle icone allineate a quelle dei bottoni»). Il suo foglio vive in
   mappai-tts-reader.js, che il reader iPad copia: lo si lascia com'è e qui, dentro il foglio ingrandito, si DIVIDE
   per il fattore come per .de-t, così a schermo il chip fa 40 e le icone 20 a ogni gradino. */
.de-tts-row { --de-k:calc(var(--de-zoom, 1) * var(--de-user, 1)); }
.de-tts-row .mai-tts-wrap { gap:calc(10px / var(--de-k)); }
.de-tts-row .mai-tts-chip { height:calc(var(--mm-ctl-h, 40px) / var(--de-k)); border-width:calc(var(--mm-bordo-spessore, 1px) / var(--de-k)); }
.de-tts-row .mai-tts-seg { min-width:calc(46px / var(--de-k)); padding:0 calc(12px / var(--de-k)); font-size:calc(var(--mm-ctl-fs, 12px) / var(--de-k)); gap:calc(2px / var(--de-k)); }
.de-tts-row .mai-tts-play { min-width:calc(52px / var(--de-k)); }
.de-tts-row .mai-tts-rate { min-width:calc(54px / var(--de-k)); }
.de-tts-row .mai-tts-seg i, .de-tts-row .mai-tts-seg svg { width:calc(var(--mm-icona, 20px) / var(--de-k)); height:calc(var(--mm-icona, 20px) / var(--de-k)); }
.de-tts-row .mai-tts-seg span { font-size:calc(var(--mm-fs-label, 13px) / var(--de-k)); }
.de-tts-row .mai-tts-progress { height:calc(8px / var(--de-k)); min-width:calc(120px / var(--de-k)); flex-basis:calc(160px / var(--de-k)); }
.de-tts-row .mai-tts-thumb { width:calc(14px / var(--de-k)); height:calc(14px / var(--de-k)); }
.de-tts-row .mai-tts-time { font-size:calc(var(--mm-ctl-fs, 12px) / var(--de-k)); min-width:calc(34px / var(--de-k)); }
.de-tts-row .mai-tts-sec { width:calc(22px / var(--de-k)); height:calc(22px / var(--de-k)); margin-right:calc(8px / var(--de-k)); }
.de-block + .de-b-h3 { margin-top:12px; }
.de-block + .de-b-h4 { margin-top:8px; }
.de-b-txt { font-size:var(--de-synth-corpo, 12pt); line-height:var(--de-synth-interlinea, 1.7); }
.de-b-h3 .de-b-txt { font-weight:900; color:var(--mm-accent); margin-block-end:4px; }
.de-b-h4 .de-b-txt { font-weight:700; margin-block-end:2px; }
.de-b-li .de-b-txt { margin-inline-start:18px; }
.de-b-li .de-b-txt:before { content:'•'; color:var(--mm-testo-3, #64748b); margin-inline-end:7px; }
.de-b-blockquote .de-b-txt { color:var(--mm-testo-2, #475569); border-inline-start:3px solid var(--mm-bordo, #cbd5e1); padding-inline-start:10px; font-style:italic; }
.de-b-txt sup { color:#4f46e5; font-weight:bold; }
/* blocchi generati (citazioni, catena dei perché): visibili, non editabili */
.de-b-locked { flex:1 1 auto; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); line-height:1.6; color:#64748b; background:#f8fafc; border:1px dashed var(--mm-bordo, #cbd5e1); border-radius:8px; padding:8px 10px; max-height:140px; overflow:auto; }
.de-b-locked * { font-size:inherit !important; color:#64748b !important; }
/* I comandi occupano spazio proprio nella riga anche quando il foglio cambia zoom. */
.de-b-txt { min-width:0; overflow-wrap:anywhere; }
.de-b-tools { --de-k:calc(var(--de-zoom, 1) * var(--de-user, 1)); display:grid;
    grid-template-columns:repeat(3,max-content); gap:calc(2px / var(--de-k)); flex:none; align-self:flex-start;
    opacity:.45; transition:opacity .12s; }
.de-chat-doc .de-b-tools { display:inline-flex; }
@container (max-width:38rem) {
    .de-chat-doc .de-b-tools { display:grid; grid-template-columns:repeat(2,max-content); }
}
.de-warn { background:#fffbeb; border:1px solid #fde68a; color:#92400e; border-radius:10px; padding:9px 13px; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); line-height:1.5; margin-bottom:14px; }
.de-note { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:#64748b; font-style:italic; margin-top:14px; text-align:center; }

/* ── Foglio dei nodi: le card hanno le proporzioni della carta ────────────── */
.de-sheet.ns .de-sheet-head { border-bottom-color:var(--mm-genere-foglio, #f97316); }
.de-sheet.ns .de-badge { background:var(--mm-genere-foglio-soft, #fff7ed); color:var(--mm-genere-foglio-testo, #c2410c); }
.de-ns-ctrl { background:var(--mm-toolbar-fondo, #f1f4f8); border:0; border-radius:calc(var(--mm-r-box, 16px) - 4px); padding:11px 13px; margin-bottom:14px; }
.de-ns-ctrl-row { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
.de-ns-formati { display:flex; align-items:center; gap:7px; flex-wrap:wrap; min-inline-size:0; }
.de-ns-ctrl-row + .de-ns-ctrl-row { margin-top:9px; }
.de-sheet-head > .de-sheet-settings { width:100%; margin-top:8px; justify-content:start; }
.de-ns-lbl { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:var(--mm-testo-3, #64748b); }
/* I bottoni del pannello del foglio dei nodi: lo standard della barra (10a). Se il pannello sta dentro un foglio
   ingrandito, la misura si divide per il fattore come per .de-t; fuori, il fattore vale 1. */
.de-ns-fmt, .de-ns-ai { --de-k:calc(var(--de-zoom, 1) * var(--de-user, 1)); min-height:calc(var(--mm-ctl-h, 40px) / var(--de-k)); font-size:calc(var(--mm-ctl-fs, 12px) / var(--de-k)); border-radius:calc(var(--mm-r-btn, 10px) / var(--de-k)); }
.de-ns-fmt, .de-ns-ai, .de-ns-sel, .de-ns-check { border:0; background-color:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-testo-2, #475569); }
.de-ns-fmt { padding:0 10px; font-weight:800; cursor:pointer; text-align:left; }
.de-ns-fmt small { display:block; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:400; color:var(--mm-testo-3, #64748b); margin-top:1px; }
:is(.de-ns-fmt,.de-ns-ai,.de-ns-sel):hover:enabled, .de-ns-check:has(input:enabled):hover { background-color:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); }
.de-ns-fmt:is(.active,[aria-pressed="true"]) { background-color:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-genere-foglio-testo, #c2410c); text-decoration:underline; text-underline-offset:.2em; }
.de-ns-fmt:is(.active,[aria-pressed="true"]) small { color:var(--mm-genere-foglio-testo, #c2410c); }
:is(.de-ns-fmt,.de-ns-ai,.de-ns-sel):focus-visible, .de-ns-check:has(:focus-visible) { outline:2px solid var(--mm-focus, #ea580c); outline-offset:2px; }
.de-ns-fmt.de-ns-menu-btn { display:inline-flex; align-items:center; gap:calc(5px / var(--de-k)); padding-inline:calc(8px / var(--de-k));
                            font-size:calc(var(--mm-fs-testo, 16px) / var(--de-k)); font-weight:400;
                            box-sizing:border-box; max-inline-size:min(100%, calc(128px / var(--de-k))); }
.de-ns-menu-btn span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.de-ns-menu-btn svg { flex:none; width:calc(14px / var(--de-k)); height:calc(14px / var(--de-k)); }
.de-ns-menu-btn[aria-expanded="true"] svg { transform:rotate(180deg); }
.de-ns-menu-scelta small { display:block; color:var(--mm-testo-2, #475569); font-weight:400; }
.de-ns-avviso, .de-flash-avviso { white-space:pre-line; }
.de-ns-avviso:empty, .de-flash-avviso:empty { padding:0; border:0; margin:0; }
.de-ns-menu-scelta button:disabled { opacity:.45; cursor:default; }
.de-ns-sel { height:var(--mm-ctl-h, 40px); border-radius:var(--mm-r-campo, 10px); padding:0 2.25rem 0 12px; font-size:var(--mm-ctl-fs, 12px); font-weight:700; cursor:pointer; }
/* La tendina del carattere larga quanto la voce SCELTA, non quanto la più lunga dell'elenco
   («Atkinson Hyperlegible»): misurato a 1470 nella console (0093, G), 239px → 225 col solo
   nome corto, e «Esci» restava a capo per 27px. */
.de-font { field-sizing:content; }
/* Il comando compatto delle sezioni della sintesi: le due spunte nella barra
   la mandavano a capo (misurato: 113px liberi contro 166 richiesti). */
.de-sez { anchor-scope:--de-sezioni; position:relative; flex:0 0 auto; }
.de-sez > summary { anchor-name:--de-sezioni; list-style:none; cursor:pointer; display:inline-flex; align-items:center; min-height:var(--mm-ctl-h, 40px); border:0; background:var(--mm-toolbar-fondo, #f1f4f8);
                    color:var(--mm-testo-2, #475569); border-radius:var(--mm-r-btn, 10px); padding:0 12px; font-size:var(--mm-ctl-fs, 12px); font-weight:700;
                    white-space:nowrap; user-select:none; }
.de-sez > summary::-webkit-details-marker { display:none; }
.de-sez > summary:hover { background:var(--mm-accent-soft, #eef2ff); color:var(--mm-accent, #4f46e5); }
.de-bar .de-sez[data-spente] > summary { background:var(--mm-toolbar-fondo, #f1f4f8); }
.de-sez[data-spente] > summary b { color:#92400e; }
.de-bar .de-sez[open] > summary { background:var(--mm-toolbar-fondo, #f1f4f8); color:var(--mm-accent, #4f46e5); text-decoration:underline; text-underline-offset:.2em; }
.de-sez-p { position-anchor:--de-sezioni; z-index:40; display:flex; flex-direction:column; }
.de-sez-p .de-ns-check { white-space:normal; }
.de-ns-check { display:inline-flex; align-items:center; gap:6px; border-radius:var(--mm-r-btn, 10px); padding-inline:6px; font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); font-weight:700; cursor:pointer; }
.de-ns-check:has(:checked) { color:var(--mm-accent, #4f46e5); }
/* la casella come quelle del motore (.mm-opz input), ferma a ogni ingrandimento */
.de-ns-check input { accent-color:var(--mm-accent, #4f46e5); width:calc(16px / var(--de-k, 1)); height:calc(16px / var(--de-k, 1)); margin:0; }
.de-ns-ai { display:inline-flex; align-items:center; gap:var(--mm-btn-gap, 8px); padding:0 12px; font-weight:700; cursor:pointer; }
.de-ns-ai svg { width:calc(var(--mm-icona, 20px) / var(--de-k)); height:calc(var(--mm-icona, 20px) / var(--de-k)); }
.de-ns-grid { display:grid; gap:10px; }
/* La card: proporzioni reali (aspect-ratio dalla geometria del foglio). */
.de-ns-card { position:relative; background:#fff; border:1px dashed var(--mm-genere-foglio, #f97316); border-radius:calc(var(--mm-r-box, 16px) - 4px); display:flex; flex-direction:column; overflow:hidden; }
.de-ns-card.over { border-color:#f59e0b; box-shadow:0 0 0 2px #fef3c7 inset; }
.de-ns-head { display:flex; align-items:center; gap:6px; padding:4px 6px; background:#f8fafc; border-bottom:1px solid #f1f5f9; flex:0 0 auto; }
.de-ns-n { font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:800; color:var(--mm-genere-foglio-testo, #c2410c); }
.de-ns-tools { margin-left:auto; display:inline-flex; gap:2px; opacity:.45; transition:opacity .12s; }
.de-ns-card:hover .de-ns-tools, .de-ns-card:focus-within .de-ns-tools { opacity:1; }
.de-ns-plus.active { background:#eef2ff; color:#4f46e5; }
/* box-sizing esplicito: l'aspect-ratio deve valere sul RIQUADRO della card
   (padding compreso), altrimenti le proporzioni a schermo non sono quelle
   della carta. container-type: la card è l'unità di misura di quel che contiene
   (corpi del testo e margini interni sono frazioni di questa larghezza). */
.de-ns-body { box-sizing:border-box; flex:1 1 auto; display:flex; min-height:0; overflow:hidden;
              container-type:inline-size; }
.de-ns-inner { box-sizing:border-box; flex:1 1 auto; min-width:0; min-height:0;
               display:flex; flex-direction:column; overflow:hidden;
              /* Il GRUPPO titolo + contenuto sta al centro della card e cresce nei
                 due versi: una sola parola chiave non spinge il titolo in cima.
                 «safe» = quando il blocco è più alto della card riparte dall'alto,
                 così non si taglia la testa del testo. */
              justify-content:safe center; }
/* Centratura: la regola vale per TUTTI i tipi di contenuto (vedi .de-ns-inner).
   Con «spazio da scrivere» le righe riempiono la card (.de-ns-rules cresce),
   quindi lì il titolo resta in alto — come nel foglio stampato. */
.de-ns-title { font-weight:900; color:var(--mm-testo, #404040); line-height:1.25; text-align:center; outline:none; border-radius:5px; word-break:break-word; }
.de-ns-card.lay-card .de-ns-title { text-align:left; line-height:1.2; margin-bottom:4px; }
.de-ns-kws { flex:0 1 auto; display:flex; flex-direction:column; gap:2px; margin-top:5px; overflow:auto; }
.de-ns-kw { display:flex; align-items:center; gap:4px; }
.de-ns-kw-t { flex:1 1 auto; text-align:center; color:#5a5a5a; outline:none; border-radius:4px; padding:1px 3px; word-break:break-word; }
.de-ns-addkw { align-self:center; margin-top:3px; border:1px dashed #cbd5e1; background:#fff; color:var(--mm-testo-3, #64748b); border-radius:7px; padding:2px 9px; font:700 10px 'Space Mono',monospace; cursor:pointer; }
.de-ns-addkw:hover { border-color:#4f46e5; color:#4f46e5; }
/* 0122, lotto 3 (Giacomo, «E»): a bandiera, niente più giustificazione (su Space Mono allargava gli
   spazi fra le parole); l'interlinea è il passo fisso del core, scritto inline in cqw accanto al corpo. */
.de-ns-desc { flex:0 1 auto; color:#1e1e1e; text-align:left; outline:none; border-radius:5px; overflow:auto; word-break:break-word; }
.de-ns-rules { flex:1 1 auto; margin-top:6px; }
.de-ns-menu { position:absolute; right:6px; top:30px; z-index:5; width:min(230px,92%); background:#fff; border:1px solid var(--mm-bordo, #cbd5e1); border-radius:10px; box-shadow:0 12px 28px rgba(15,23,42,.16); padding:4px; }
.de-ns-mi { display:block; width:100%; text-align:left; border:0; background:transparent; border-radius:7px; padding:6px 8px; cursor:pointer; font:inherit; }
.de-ns-mi:hover { background:#eef2ff; }
.de-ns-mi b { display:block; font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); font-weight:800; color:var(--mm-testo, #404040); }
.de-ns-mi small { display:block; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:var(--mm-testo-3, #64748b); margin-top:1px; }
.de-ns-mi.active b { color:#4f46e5; }
.de-ns-mi-off { border-top:1px solid #f1f5f9; margin-top:2px; }
.de-ns-mi-off b { color:#64748b; }

.de-radio { display:flex; align-items:flex-start; gap:10px; padding:10px 12px; border:1px solid var(--mm-bordo, #cbd5e1); border-radius:10px; background:#fff; margin-bottom:8px; cursor:pointer; }
.de-radio:hover { border-color:#a5b4fc; background:#f8fafc; }
.de-radio b { display:block; font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); color:var(--mm-testo, #404040); }
.de-radio small { display:block; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); color:#64748b; margin-top:2px; }
.de-modal-lbl { font-size:var(--de-fs-sez, var(--mm-fs-sez, 12px)); font-weight:700; text-transform:uppercase; letter-spacing:.08em; color:var(--mm-testo-3, #64748b); margin:4px 0 8px; }
.de-fmt-row { display:flex; gap:8px; margin-bottom:12px; }
.de-fmt { flex:1 1 0; text-align:center; border:1px solid var(--mm-bordo, #cbd5e1); border-radius:10px; padding:10px 6px; cursor:pointer; font-size:var(--de-fs-ctl, var(--mm-ctl-fs, 14px)); font-weight:800; color:var(--mm-testo, #404040); }
.de-fmt small { display:block; font-size:var(--de-fs-label, var(--mm-fs-label, 13px)); font-weight:400; color:var(--mm-testo-3, #64748b); margin-top:3px; }
.de-fmt input { display:none; }
.de-fmt:has(input:checked) { border-color:#4f46e5; background:#eef2ff; color:#4f46e5; }
`;
        const st = document.createElement('style');
        st.id = 'de-styles';
        st.textContent = css;
        document.head.appendChild(st);
    }

    // ── superficie pubblica ─────────────────────────────────────────────────
    window.MappAIDocEditor = {
        render: render,
        /* l'editor ha davvero un documento aperto? La console lo chiede dopo un
           tentativo di apertura: se ha rinunciato, torna al suo segnaposto. */
        haDocumento: function () { return _view === 'doc'; },
        reset: function () { _ultimoScritto = null; _ultimoSet = null; _leaveChatBanco(); _view = 'list'; _doc = null; _syn = null; _sheet = null; _kind = null; _dirty = false; _nsMenu = -1; _bMenu = -1; },
        openChatBanco, hostBancoChat,
        comandoMisura, aggiornaZoom, menuDaSelect, montaTipografiaCorrezione,
        hasUnsaved: function () { return _dirty; },
        // «Il documento aperto appartiene alla mappa che è aperta adesso?» — ELABORA
        // lo chiede all'entrata per non mostrare i documenti di un'altra mappa.
        sameMap: function () { return _sameMap(); },
        // Che tipo di documento è aperto: serve alla voce naturale, che si
        // genera solo a sintesi salvata (è una registrazione, non segue le
        // modifiche come la lettura a voce di sistema).
        kind: function () { return (_view === 'doc') ? _kind : null; },
        openSet: openSet, openSynthesis: openSynthesis, backToList: backToList,
        creaPdf: creaPdf,
        scaricaPdf: scaricaPdf,
        /* Domande aperte: si aprono dalla voce d'ARCHIVIO (il foglio HTML porta
           la sua sorgente incorporata) — non da `studySets`, dove non entrano. */
        openOpenQuestions: openOpenQuestions, oqArea: oqArea, oqLivello: oqLivello,
        /* L'uscita a due stati (vedi `esci()`). `save()` resta esposta perché la
           console di ELABORA la chiama per conto suo quando si cambia documento
           con del lavoro in sospeso (`_conSalvataggio`). */
        esci: esci,
        // Sintesi dal FILE nel vault (Promise<boolean>: false = ha già avvisato).
        openSynthesisFromVault: openSynthesisFromVault,
        /* Il foglio `.de-bar`/`.de-btn`/`.de-spacer` senza aprire un editor: la
           console disegna la sua barra con le stesse classi, e senza questo lo
           stile arriverebbe solo dopo il primo documento aperto. */
        assicuraStili: _injectStyles,
        // foglio dei nodi
        openNodeSheet: openNodeSheet, nsSetFmt: nsSetFmt, nsSetBg: nsSetBg, nsSetDepth: nsSetDepth,
        nsMenu: nsMenu, nsSetLayout: nsSetLayout, nsSetAll: nsSetAll, nsAddKeyword: nsAddKeyword,
        nsDelKeyword: nsDelKeyword, nsMove: nsMove, nsDelCard: nsDelCard, nsRestoreAll: nsRestoreAll,
        nsKeywordsAI: nsKeywordsAI,
        // catena dei perché
        openCausal: openCausal, ccFamily: ccFamily, ccType: ccType,
        ccAdd: ccAdd, ccDel: ccDel, ccMove: ccMove,
        addQuestion: addQuestion, delQuestion: delQuestion, moveQ: moveQ,
        addOption: addOption, delOption: delOption, setCorrect: setCorrect, setModalitaCartoncini: setModalitaCartoncini, setCartonciniAttivi, apriRaccolta,
        setOpzioneStampaQuiz,
        addBlock: addBlock, delBlock: delBlock, moveBlock: moveBlock,
        blockMenu: blockMenu, blockAddMenu: blockAddMenu, setBlockTag: setBlockTag,
        zoomStep: zoomStep, zoomReset: zoomReset, setFont: setFont, mostraSezione: mostraSezione,
        corpoFlash: corpoFlash, corpoNodi: corpoNodi, interlineaFlash: interlineaFlash, interlineaNodi: interlineaNodi, tipoDoc: tipoDoc, setFacce: setFacce,
        fmt: fmt, applyColor: applyColor, eyedropper: eyedropper,
        undo: undo, redo: redo, save: save, print: print, exportHtml: exportHtml, saveToVault: saveToVault,
        voceNaturale: voceNaturale,
        salvaConNome: salvaConNome,
        openAnswersModal: openAnswersModal, openFlashModal: openFlashModal
    };

    console.log('[MappAI] mappai-doc-editor.js caricato ✓');
})();
