/* ═══════════════════════════════════════════════════════════════════════════
   COSTRUISCI — stile «manifesto»: la tabella dei file e il BENTO delle opzioni
   (progetto Inkscape di Giacomo, pagina 2)

   Due pezzi, tutti e due nati da una richiesta precisa:

   1. LA TABELLA DEI FILE, accanto al bottone delle fonti. Prima il file caricato
      si vedeva solo dentro il campo di caricamento («3 file»): il nome intero, il
      peso e quante pagine sono non si leggevano da nessuna parte. La tabella usa
      il contenitore del motore (`.mm-tab-wrap` + `.mm-tab`), come gli elenchi
      delle console: una veste sola per la stessa cosa.
      ⚠️ Niente colonna «pagine»: sembrava un dato da leggere al volo dal file,
      invece costava l'apertura del PDF con pdf.js — che prende il suo worker da
      una CDN e senza rete lascia la pagina appesa. Decisione di Giacomo (3/8):
      non è un'informazione indispensabile, e toglierla toglie una dipendenza.

   2. IL BENTO DELLE OPZIONI, che sostituisce il modale «Genera materiali».
      ⚠️ Le card portano gli STESSI id dei campi del modale (`mp-quiz-on`,
      `mp-qt-mc`, `mp-ns-fmt`…). Non è un trucco: è la condizione perché
      `MappAIPipeline._readConfig()` continui a essere l'unico posto che legge la
      configurazione. Riscriverne una copia qui vorrebbe dire due letture della
      stessa cosa, che divergono al primo campo aggiunto.
      Per questo il modale, con la veste accesa, non si apre più: due superfici
      con gli stessi id aperte insieme sarebbero un guaio vero.

   Vive sotto `html.manifesto`: col kill-switch `mappai_stile_manifesto='0'`
   questo modulo non monta niente e il modale storico torna quello di prima.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    function t(k, f) { try { return window.t ? window.t(k, f) : f; } catch (e) { return f; } }
    function esc(s) {
        return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function attivo() { return document.documentElement.classList.contains('manifesto'); }
    function icone() { if (window.safeCreateIcons) window.safeCreateIcons(); }

    /* ═══ 1. LA TABELLA DEI FILE ══════════════════════════════════════════ */

    /* ⚠️ Il cestino è un SVG IN LINEA (tracciato Lucide `trash-2`), non un
       `<i data-lucide>`. Motivo trovato misurando, e costoso: ridisegnare la
       tabella chiamava `safeCreateIcons()`, che è l'hub GLOBALE dell'app e
       riscrive le icone di tutta la pagina — comprese quelle dentro
       `#sources-container`, che è proprio ciò che il nostro osservatore guarda.
       Ridisegno → icone → mutazione → ridisegno: la pagina si fermava.
       È la stessa scelta di `mappai-doc-bar.js`, per la stessa ragione: non
       dipendere da chi disegna le icone altrove. */
    /* ⚠️ Il comando di eliminazione è un SVG IN LINEA, non un `<i data-lucide>`.
       Motivo trovato misurando, e costoso: ridisegnare l'elenco chiamava
       `safeCreateIcons()`, che è l'hub GLOBALE dell'app e riscrive le icone di
       tutta la pagina — comprese quelle dentro `#sources-container`, che è
       proprio ciò che il nostro osservatore guarda. Ridisegno → icone →
       mutazione → ridisegno: la pagina si fermava.
       È la stessa scelta di `mappai-doc-bar.js`, per la stessa ragione. */

    /* Il pallino di eliminazione (5/8, disegno di Giacomo): cerchio `#404040` con
       la × **bucata**, cioè ritagliata nel disco — non disegnata sopra. Si ottiene
       con un solo path e `fill-rule="evenodd"`: il cerchio e le due barre della ×
       sono sottopercorsi, e dove si sovrappongono il riempimento si cancella,
       lasciando vedere il fondo del box. Un tratto disegnato sopra sarebbe una
       seconda tinta da scegliere e da tenere leggibile; un foro no.
       Il riflesso in alto a sinistra è ciò che lo rende «lucido»: un ovale bianco
       al 22%, non un gradiente — su 20px un gradiente non si legge, una lumeggiatura
       sì. */
    var SVG_PALLINO_X =
        '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
        '<path fill="currentColor" fill-rule="evenodd" d="' +
        'M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22Z' +                    /* il disco */
        'M8.4 7.05 12 10.64l3.6-3.59 1.35 1.35L13.36 12l3.59 3.6-1.35 1.35L12 13.36l-3.6 3.59-1.35-1.35L10.64 12 7.05 8.4Z' +
        '"/>' +
        '<ellipse cx="8.6" cy="6.4" rx="4.6" ry="2.9" fill="#ffffff" opacity=".22" ' +
        'transform="rotate(-32 8.6 6.4)"/></svg>';

    function peso(n) {
        if (!n && n !== 0) return '—';
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
        return (n / 1048576).toFixed(1).replace('.', ',') + ' MB';
    }

    /* ── L'elenco di TUTTE le fonti caricate (5/8, decisione di Giacomo) ──────
       Prima elencava i soli file: chi incollava un URL o un testo non aveva un
       posto dove vedere che cosa avesse messo dentro — la stessa domanda («che
       cosa sto per dare in pasto all'AI?») trovava risposta per i PDF e non per il
       resto. Ora una riga per fonte, qualunque sia il genere; il CAMPO dove si
       incolla resta nel box «Fonti caricate», che è un'altra cosa: lì si scrive,
       qui si vede l'inventario.
       La riga determina se la fonte è ancora scelta. Per le scelte multiple
       handleFileUpload assegna un File e un id a ciascuna riga: solo la prima
       ha il FileList del Finder, le successive hanno il file in appState.
       La riga conserva quel riferimento quando ELABORA cambia progetto. */
    var fonteDellaRiga = new WeakMap();
    function fontiCaricate() {
        var stato = _stato(), perId = new Map(((stato && stato.sources) || []).map(f => [f.id, f]));
        var out = [];
        /* ⚠️ Si cercano nel DOCUMENTO, non dentro `#sources-container`: la riga del
           testo libero viene spostata nel suo box, e cercandola solo nel contenitore
           sparirebbe dall'inventario proprio mentre la si sta scrivendo. */
        var righe = document.querySelectorAll('.source-entry');
        for (var i = 0; i < righe.length; i++) {
            var riga = righe[i];
            var fonte = perId.get(riga.id) || fonteDellaRiga.get(riga);
            if (fonte) fonteDellaRiga.set(riga, fonte);
            /* il genere lo dichiara il titolo della riga («File PDF», «Link Web»,
               «Video YouTube», «Testo Libero», «Documenti…»): è il testo che
               `addSource` scrive, quindi non c'è una seconda lista da tenere
               allineata a quella dei tipi */
            var tit = riga.querySelector('.font-bold');
            var genere = tit ? tit.textContent.trim().split('(')[0].trim() : '';
            var inp = riga.querySelector('input[type="file"]');
            if (inp) {
                var file = (inp.files && inp.files[0]) || (fonte && fonte.file);
                if (file) {
                    out.push({ id: riga.id, nome: file.name, dett: peso(file.size), file: file,
                        testoCaricato: fonte && fonte.file === file ? fonte.content : null });
                }
                continue;
            }
            var url = riga.querySelector('input[type="url"]');
            if (url && url.value.trim()) {
                var link = url.value.trim();
                out.push({ id: riga.id, nome: link.replace(/^https?:\/\/(www\.)?/, ''), dett: genere,
                    url: link, web: fonte ? fonte.type === 'url' : !!riga.querySelector('[data-lucide="link"]') });
                continue;
            }
            var ta = riga.querySelector('textarea');
            if (ta && ta.value.trim()) {
                var testo = ta.value.trim(), parole = testo.split(/\s+/).length;
                out.push({
                    id: riga.id, text: testo,
                    nome: testo.replace(/\s+/g, ' ').slice(0, 60),
                    dett: parole + (parole === 1 ? ' parola' : ' parole')
                });
            }
            /* una riga appena aperta e ancora vuota NON si elenca: non c'è niente
               da mostrare, e comparirebbe un posto vuoto per un gesto a metà */
        }
        return out;
    }

    /* ── 0101: CREA PARTE CON LE SUE FONTI ─────────────────────────────────────
       Al clic su «Genera» o «Solo la mappa» `appState.sources` deve contenere
       solo quello che CREA mostra: le fonti rimaste da un altro progetto
       (ELABORA, «Carica un progetto») e le righe vuote escono. Chi tenere lo dice
       `MappAIFontiCore.fontiDiCrea`; qui si leggono le righe (come
       `fontiCaricate`: nel DOCUMENTO, la riga del testo libero sta nel suo box)
       e si toglie. `appState` è un `let` lessicale: si raggiunge per nome. */
    function _stato() {
        try { return (typeof appState !== 'undefined') ? appState : window.appState; }
        catch (e) { return window.appState; }
    }
    function chatAttiva() {
        var output = window.MappAICreaOutput;
        return !!(output && output.scelta() === 'materiali-chat');
    }
    /* Il piano resta montato cambiando output. Etichetta, disponibilità e clic
       lo consultano solo quando il docente sta lavorando su Metacomprensione. */
    function letturaAttiva() {
        var output = window.MappAICreaOutput;
        return !output || output.scelta() === 'metacomprensione' ? window.MappAIPercorsoLettura : null;
    }
    function contestoChatMateriali() {
        var chi = document.getElementById('mp-chi'), materia = document.getElementById('mp-disc');
        var selezione = (chi && chi.value) || '';
        var classe = selezione.indexOf('c:') === 0 ? classeDiChi(selezione) : null;
        var formato = document.getElementById('mn-chat-formato');
        return { classId: classe ? classe.id : '', className: classe ? classe.name : '',
            discipline: (materia && materia.value) || '', type: (formato && formato.value) || '',
            language: window.getMapLanguage ? window.getMapLanguage() : 'it', sources: [] };
    }

    var testiFileChat = new WeakMap();
    async function leggiFileChat(file) {
        if (testiFileChat.has(file)) return testiFileChat.get(file);
        var text, api = window.electronAPI;
        if (/\.pdf$/i.test(file.name) && window.extractTextFromPDF) text = await window.extractTextFromPDF(file);
        else if (/\.docx$/i.test(file.name) && api && api.parseDocx) {
            var path = api.getPathForFile ? api.getPathForFile(file) : file.path;
            if (path) text = await api.parseDocx(path);
        }
        if (typeof text !== 'string' || !text.trim()) throw new Error('Documento senza testo');
        text = text.trim();
        testiFileChat.set(file, text);
        return text;
    }
    async function leggiFonteChat(file) {
        if (!file || !/\.(pdf|docx)$/i.test(file.name)) throw new Error(t('chm_files_only', 'Puoi allegare solo file PDF o DOCX.'));
        let text;
        try { text = await leggiFileChat(file); }
        catch (_) {
            throw new Error(t('chm_source_unreadable', 'Non riesco a leggere il testo di «{name}». Rimuovi il file o sostituiscilo con una copia leggibile.').replace('{name}', () => file.name));
        }
        const source = { title: file.name, text };
        if (!window.crypto?.subtle) return source;
        // Nel vault basta poter riconoscere lo stesso file selezionato di nuovo.
        // Il percorso resta sul computer e la chiave non entra nel prompt.
        try {
            const path = window.electronAPI?.getPathForFile?.(file);
            if (path) {
                const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(path));
                source.sourceKey = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
            }
        } catch (_) { /* Un File virtuale conserva la sua copia immutabile del testo. */ }
        return source;
    }
    async function preparaContestoChatMateriali(files = []) {
        if (!chatAttiva()) throw new Error('Scegli Materiali da chat in CREA.');
        var ctx = contestoChatMateriali();
        if (!ctx.classId || !ctx.discipline) throw new Error('Scegli classe e materia in CREA.');
        if (!ctx.type) throw new Error('Scegli il formato del materiale.');
        var allegati = Array.from(files);
        if (allegati.some(file => !/\.(pdf|docx)$/i.test(file && file.name))) {
            throw new Error(t('chm_files_only', 'Puoi allegare solo file PDF o DOCX.'));
        }
        for (var file of allegati) ctx.sources.push(await leggiFonteChat(file));
        return ctx;
    }
    function soloFontiDiCrea() {
        var FO = window.MappAIFontiCore, s = _stato();
        if (!FO || !FO.fontiDiCrea || !s || !Array.isArray(s.sources)) return 0;
        var righe = {};
        var el = document.querySelectorAll('.source-entry');
        for (var i = 0; i < el.length; i++) {
            var inp = el[i].querySelector('input[type="file"]');
            var campo = el[i].querySelector('input[type="url"], textarea');
            righe[el[i].id] = { valore: !!((inp && inp.files && inp.files.length) || (campo && String(campo.value || '').trim())) };
        }
        var esito = FO.fontiDiCrea(s.sources, righe);
        if (!esito.tolte.length) return 0;
        esito.tolte.forEach(function (f) {
            try { console.log('[CREA] fonte non di CREA tolta prima della generazione:', f && f.id, (f && f.name) || ''); } catch (e) { }
            /* una riga vuota se ne va con `removeSource` (riga e voce insieme) */
            if (f && righe[f.id] && window.removeSource) {
                try { window.removeSource(f.id); } catch (e) { }
            }
        });
        var tenute = esito.tenute;
        _stato().sources = (_stato().sources || []).filter(function (f) { return tenute.indexOf(f) >= 0; });
        try { disegnaTabella(); } catch (e) { }
        return esito.tolte.length;
    }

    function montaTabellaFile() {
        var step = document.querySelector('#setup-form .source-buttons-container');
        if (!step || document.getElementById('mn-files')) return;
        var box = document.createElement('div');
        box.id = 'mn-files';
        step.parentNode.insertBefore(box, step.nextSibling);
        disegnaTabella();
    }

    /* Le due righe a colonne del progetto: comandi stretti a sinistra, ciò che
       producono a destra. ⚠️ Non con un `float`: lo step è un contenitore flex e
       lì il float è IGNORATO (misurato: la tabella finiva sotto i bottoni, non
       accanto). Serve un contenitore vero, e lo si costruisce qui invece che in
       index.html — così il kill-switch della veste resta una riga sola e il
       markup dell'app non si biforca. */
    /* Gli span arrivano da `MappAIBento.RIGHE` (5/8): la griglia è la STESSA del
       bento — `repeat(4, 1fr)`, gap 14 — quindi le colonne di queste due righe si
       allineano ai riquadri sotto. Prima erano `340px | 1fr` scritti nel CSS: una
       misura vicina a quella del bento e diversa, e «due colonne» non voleva dire
       niente. Ora è un dato, e si ritocca nell'Officina §7. */
    /* Un pezzo montato nel bento non va impaginato nella riga storica: sarebbe un
       contenitore che lo aspetta e non lo riceve mai (il bento se lo prende), cioè
       una riga vuota che consuma comunque il suo spazio — la trappola dell'item
       alto zero, già vista tre volte. Si chiede al DATO, non si indovina. */
    function nelBento(selettore) {
        var B = window.MappAIBento;
        if (!B) return false;
        var moduli = comp() || [];
        return moduli.some(function (m) {
            return B.vociDi(m).some(function (v) { return v.base && v.base.sposta === selettore; });
        });
    }

    function impagina(sinistra, destra, id) {
        if (nelBento(sinistra) || nelBento(destra)) return;
        var s = document.querySelector(sinistra), d = document.querySelector(destra);
        if (!s || !d || document.getElementById(id)) return;
        var riga = document.createElement('div');
        riga.id = id;
        riga.className = 'mn-riga';
        var B = window.MappAIBento;
        var def = (B && B.riga) ? B.riga(id) : null;
        if (def && def.span) {
            s.style.gridColumn = 'span ' + def.span[0];
            d.style.gridColumn = 'span ' + def.span[1];
        }
        s.parentNode.insertBefore(riga, s);
        riga.appendChild(s);
        riga.appendChild(d);
    }

    /* La riga del genere: MM/KG a sinistra e, accanto, il TEMA CENTRALE (MindMap)
       oppure lo SLIDER dei nodi (Knowledge Graph). I due pezzi vivono in due punti
       distanti del form: qui si portano nello stesso contenitore e si mostra quello
       che serve — non si duplicano, si spostano.
       Perché in un contenitore mio e non lasciandoli dov'erano: sono le due facce
       della stessa domanda («che mappa, e su cosa»), e devono occupare lo stesso
       posto sullo schermo, altrimenti passando da MM a KG la pagina salta. */
    function impaginaGenere() {
        if (document.getElementById('mn-genere-dx')) return;
        var root = document.getElementById('step-root-container');
        var kg = document.getElementById('step-kg-density-container');
        if (!root && !kg) return;
        var box = document.createElement('div');
        box.id = 'mn-genere-dx';
        (root || kg).parentNode.insertBefore(box, root || kg);
        if (root) box.appendChild(root);
        if (kg) box.appendChild(kg);
        sincronizzaGenere();
    }

    /* Quale dei due si vede lo decide `window.setMode`, che è la funzione VERA
       dell'app (mappai-ui-canvas.js): quella che i due bottoni chiamano già, e che
       oltre alle classi imposta `style.display` — quindi un toggle di classe scritto
       qui non potrebbe nemmeno vincerle contro.
       ⚠️ Prima questa funzione faceva il lavoro da sé, e all'avvio il tema restava
       nascosto: qualcuno metteva `hidden` DOPO il montaggio del bento e il mio
       toggle, girato una volta sola, aveva già perso. Delegare risolve il conflitto
       alla radice invece di rincorrerlo — e `setMode` è idempotente, quindi
       chiamarla per normalizzare lo stato non ha effetti collaterali. */
    function sincronizzaGenere() {
        if (typeof window.setMode !== 'function') return;
        var sel = document.getElementById('extraction-mode');
        var m = (sel && sel.value) || 'mindmap';
        try { window.setMode(m === 'kg' ? 'kg' : 'mindmap'); } catch (e) { }
    }

    /* ── Il Finder si apre al PRIMO clic ─────────────────────────────────────
       «Carica fonti» apre direttamente il selettore. Durante la selezione
       multipla il gestore crea le altre righe richiamando addSource senza
       pulsante. In quel caso i file sono già scelti.
       ⚠️ Il `.click()` va fatto **nello stesso task** del gesto dell'utente: il
       selettore di file richiede una *transient activation*, che un `setTimeout`
       lascia scadere. Per questo qui non c'è nessun rinvio. */
    var TIPI_FILE = { doc: 1, pdf: 1, audio: 1, video: 1 };
    function apriSubitoIlFinder() {
        var orig = window.addSource;
        if (typeof orig !== 'function' || orig._mnFinder) return;
        var patch = function (tipo, comando) {
            var prima = document.querySelectorAll('#sources-container .source-entry').length;
            orig.apply(this, arguments);
            if (!attivo() || !TIPI_FILE[tipo]) return;
            var righe = document.querySelectorAll('#sources-container .source-entry');
            if (righe.length <= prima) return;                 // nessuna riga nuova
            var riga = righe[righe.length - 1];
            /* La riga si MARCA e il foglio la nasconde: con il Finder che si apre
               da sé, quel riquadro direbbe una seconda volta il nome del file che
               l'elenco a destra già mostra — nella veste di prima.
               Marcata e non rimossa: l'`<input type=file>` vive lì ed è quello che
               il Finder riempie e che `handleFileUpload` legge. Le fonti che hanno
               davvero un campo da compilare (URL, YouTube, testo) NON si marcano e
               restano a schermo. */
            riga.classList.add('mn-src-file');
            if (tipo === 'doc' && !comando) return;
            var inp = riga.querySelector('input[type="file"]');
            if (inp) { try { inp.click(); } catch (e) { /* il riquadro resta usabile */ } }
        };
        patch._mnFinder = true;
        window.addSource = patch;
    }

    var inDisegno = false;
    function disegnaTabella() {
        var box = document.getElementById('mn-files');
        if (!box || inDisegno) return;      // rete: un ridisegno non ne innesca un altro
        inDisegno = true;
        /* le righe nuove vanno al loro posto PRIMA di contarle: l'inventario le
           trova comunque (cerca nel documento), ma la textarea deve trovarsi nel
           box dove si scrive già alla prima comparsa, non al ridisegno dopo */
        try { raccogliRighe(); _disegnaTabella(box); } finally { inDisegno = false; }
    }

    /* Le composizioni che usano ancora la riga storica scelgono in RIGHE
       quanto spazio concedere ai comandi a elenco vuoto. */
    function segnalaColonna(pieno) {
        var riga = document.getElementById('mn-riga-fonti');
        if (!riga) return;
        var B = window.MappAIBento, def = (B && B.riga) ? B.riga('mn-riga-fonti') : null;
        var s = riga.querySelector('.source-buttons-container');
        if (s && def) s.style.gridColumn = 'span ' + (pieno ? def.span[0] : (def.vuotoASinistra || def.span[0]));
    }

    function comandoLettura(f) {
        if (!f.text && !(f.file && /\.(pdf|docx|txt|md|csv|rtf)$/i.test(f.nome))) return '';
        var nome = t('mn_leggi_fonte', 'Leggi la fonte');
        return '<button type="button" class="mn-leggi-fonte" aria-label="' + esc(nome + ' · ' + f.nome) + '">' +
            '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">' +
            '<path d="M12 7v14M3 3h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v14h-6a4 4 0 0 0-4 3 4 4 0 0 0-4-3H2V4a1 1 0 0 1 1-1Z"/></svg>' +
            esc(nome) + '</button>';
    }

    // Rileggere la riga al clic. Due file omonimi e il testo libero in corso
    // di modifica non corrispondono necessariamente alla fonte di ELABORA.
    function apriFonte(id) {
        var f = fontiCaricate().find(r => r.id === id);
        if (!f) return;
        window.MappAIModal.open({
            titolo: f.text ? t('mn_leggi_fonte', 'Leggi la fonte') : f.nome,
            icona: 'book-open', taglia: 'l',
            sezioni: [{ id: 'crea-lettura-fonte', nuda: true, testo: t('mn_lettura_fonte', 'Lettura in corso…') }],
            azioni: [{ id: 'chiudi', etichetta: t('mm_chiudi', 'Chiudi') }],
            suApertura: async function (box) {
                var pagina = box.querySelector('[data-sez="crea-lettura-fonte"] .mm-testo');
                pagina.setAttribute('aria-live', 'polite');
                // Il caricatore conserva il sorgente RTF, inclusi i codici di formattazione.
                if (f.file && /\.rtf$/i.test(f.nome)) {
                    pagina.textContent = t('mn_fonte_rtf', 'Per leggere questo file RTF, aggiungi una copia in formato PDF, DOCX o TXT.');
                    return;
                }
                try {
                    var testo = f.text || f.testoCaricato || await (/\.(pdf|docx)$/i.test(f.nome)
                        ? leggiFileChat(f.file) : f.file.text());
                    if (typeof testo !== 'string' || !testo.trim()) throw new Error();
                    pagina.textContent = testo;
                } catch (_) {
                    pagina.textContent = t('mn_fonte_vuota', 'Non trovo testo leggibile in questo documento.');
                }
            }
        }).then(function () {
            // Il ridisegno dell’elenco può aver sostituito il pulsante di partenza.
            var box = document.getElementById('mn-files');
            var riga = box && Array.from(box.querySelectorAll('.mn-file')).find(r => r.dataset.src === id);
            if (riga) riga.querySelector('.mn-leggi-fonte')?.focus();
        });
    }

    function _disegnaTabella(box) {
        var files = fontiCaricate();
        /* L'elenco conserva il suo posto anche prima di scegliere la prima fonte. */
        segnalaColonna(files.length > 0);
        if (!files.length) {
            box.classList.remove('ha-file');
            box.innerHTML = '<div class="mn-files__box mn-files__box--vuoto" data-i18n="mn_fonti_assenti">' +
                esc(t('mn_fonti_assenti', 'Nessuna fonte selezionata')) + '</div>';
            return;
        }
        /* Il nome rimane integro nel titolo. La lista scorre nella scheda. */
        box.classList.add('ha-file');
        box.innerHTML = '<div class="mn-files__box">' + files.map(function (f) {
            var nome = f.nome;
            return '<div class="mn-file" data-src="' + esc(f.id) + '">' +
                '<span class="mn-file__n" title="' + esc(nome) + '">' + esc(nome) + '</span>' +
                '<span class="mn-file__p">' + esc(f.dett) + '</span>' +
                '<button type="button" class="mn-togli" data-src="' + esc(f.id) + '" ' +
                'aria-label="' + esc(t('mn_togli', 'Togli il file')) + '" ' +
                'title="' + esc(t('mn_togli', 'Togli il file')) + '">' + SVG_PALLINO_X + '</button>' +
                comandoLettura(f) +
                '</div>';
        }).join('') + '</div>';
    }

    /* ═══ 2. IL BENTO DELLE OPZIONI ═══════════════════════════════════════
       La COMPOSIZIONE non è scritta qui: sta in `mappai-bento-composizione.js`
       e si modifica nell'Officina §7 (trascinando). Qui si monta e basta.
       Perché: i corpi diversi, i preset spariti e la card fuori griglia erano lo
       stesso difetto — la composizione non era un dato, quindi non poteva essere
       né controllata né discussa. Ora il validatore dice cosa è rimasto fuori.
       Se l'officina ha scritto una composizione, vince quella. */

    function comp() {
        var B = window.MappAIBento;
        if (!B) return null;
        try {
            var s = localStorage.getItem('mappai_bento_layout');
            if (s) {
                var j = JSON.parse(s);
                if (Array.isArray(j) && j.length) {
                    if (B.withMaterialControls) {
                        var next = B.withMaterialControls(j);
                        if (next !== j) localStorage.setItem('mappai_bento_layout', JSON.stringify(next));
                        j = next;
                    }
                    return j;
                }
            }
        } catch (e) { }
        return B.MODULI;
    }

    /* ── I pop-up informativi (5/8, richiesta di Giacomo) ─────────────────────
       Ogni opzione porta il suo `aiuto` come `data-tip`: il fumetto lo disegna
       `MappAITips`, che è già la delega globale dell'app e ora aspetta 950ms prima
       di aprire. Il testo sta nel DATO (`VOCI[].aiuto`) e si riscrive in officina,
       come l'etichetta: una spiegazione scritta nel renderer sarebbe una cosa che
       nessuno può correggere senza toccare il codice. */
    var _voceCorrente = null;
    function tip(v) {
        var a = v && (v.aiuto || (v.base && v.base.aiuto));
        return a ? ' data-tip="' + esc(a) + '"' : '';
    }
    function spunta(id, etichetta, on) {
        return '<label class="mn-op"' + tip(_voceCorrente) + '><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '>' +
            '<span>' + esc(etichetta) + '</span></label>';
    }
    /* ── La voce va a Google (0065, ADR 0004 rev. 3) ─────────────────────────
       Sotto «Voce naturale (audio)» una riga dice dove va il testo della sintesi;
       se la chiave Google manca diventa l'avviso rosso, con lo stesso testo del
       toast al via. La chiave si legge come la legge la voce (`gemini_api_key`):
       il controllo e la chiamata vedono la stessa cosa. Il valore non si mostra. */
    function rigaVoce() {
        return '<p id="mn-voce-riga" role="status" hidden></p>';
    }
    function aggiornaRigaVoce() {
        var r = document.getElementById('mn-voce-riga');
        if (!r) return;
        var a = document.getElementById('mp-syn-audio'), s = document.getElementById('mp-syn-on');
        var voce = !!(a && a.checked) && !(s && !s.checked);
        var chiave = '';
        try { chiave = localStorage.getItem('gemini_api_key') || ''; } catch (e) { }
        var manca = voce && !chiave;
        r.hidden = !voce;
        r.classList.toggle('mn-voce-avviso', manca);
        r.setAttribute('role', manca ? 'alert' : 'status');
        r.textContent = !voce ? '' : manca
            ? t('mp_voce_no_google', 'La voce naturale usa Google: manca la chiave Google. La sintesi uscirà senza voce. Inseriscila in Impostazioni AI › Google Gemini.')
            : t('mp_voce_google', 'La voce si fa con Google: il testo della sintesi esce dalla Svizzera.');
    }
    function campo(etichetta, dentro) {
        return '<label class="mn-campo"' + tip(_voceCorrente) + '><span>' + esc(etichetta) + '</span>' + dentro + '</label>';
    }

    /* 0124: classi, allievi e materie in ordine crescente, con la regola delle briciole
       (`MappAIConsoleBento.ordinaElenco`, inv. 6); senza il modulo, l'ordine di prima */
    function ordinaElenco(arr, chiave) {
        var CB = window.MappAIConsoleBento;
        return (CB && CB.ordinaElenco) ? CB.ordinaElenco(arr, chiave) : (arr || []).slice();
    }

    function opzioniClassi() {
        var out = '<option value="">' + esc(t('mp_no_class', '— nessuna classe —')) + '</option>';
        try {
            var CL = window.MappAIClasses;
            var att = CL && CL.activeId ? CL.activeId() : '';
            var classi = ordinaElenco(CL && CL.list ? CL.list() : [], 'name');
            classi.forEach(function (c) {
                out += '<option value="' + esc(c.id) + '"' + (c.id === att ? ' selected' : '') + '>' + esc(window.MappAIAccesso?.etichettaClasse?.(c, classi) || c.name) + '</option>';
            });
        } catch (e) { }
        return out;
    }
    /* ── «Chi» e «Cosa»: il contesto, dichiarato nel bento ───────────────────
       In COSTRUISCI il chip dell'header è nascosto (una sola superficie per la
       stessa informazione), quindi queste due tendine SONO il contesto. Non
       portano campi nuovi alla pipeline: scrivono `mappai_active_class` /
       `mappai_active_discipline` / il profilo attivo, da cui `_resolveFolderPath`
       e la taratura già leggono. I valori sono prefissati `c:` / `s:` perché una
       classe e un allievo non sono la stessa cosa e si escludono a vicenda. */
    function elencoAllievi() {
        try {
            var CL = window.MappAIClasses;
            return (CL && CL.students) ? CL.students() : [];
        } catch (e) { return []; }
    }

    // ADR 0040. La selezione deve seguire la stessa scheda anche se
    // l'elenco cambia ordine o due vecchi profili hanno lo stesso nome.
    function allievoDiChi(val) {
        const CL = window.MappAIClasses, chiave = val.slice(2);
        if (CL?.activeStudentId) return CL.profiloPerId(chiave);
        return elencoAllievi()[parseInt(chiave, 10)];
    }

    function chiCorrente() {
        try {
            var CL = window.MappAIClasses;
            if (!CL) return '';
            if (CL.activeStudentId) {
                const profiloId = CL.activeStudentId();
                if (profiloId) return 's:' + profiloId;
            } else if (CL.activeStudentName) {
                const nick = CL.activeStudentName();
                var l = elencoAllievi();
                for (var i = 0; nick && i < l.length; i++) if (l[i] && l[i].nickname === nick) return 's:' + i;
            }
            var id = CL.activeId ? CL.activeId() : '';
            return id ? 'c:' + id : '';
        } catch (e) { return ''; }
    }

    function opzioniChi() {
        var cur = chiCorrente();
        var sel = function (v) { return v === cur ? ' selected' : ''; };
        /* «scegli» senza lineette, come i segnaposto di «Cosa:» (0093, Giacomo) */
        var out = '<option value="">' + esc(t('mn_chi_vuoto', 'scegli')) + '</option>';
        var CL = window.MappAIClasses;
        var classi = [];
        try { classi = (CL && CL.list) ? CL.list() : []; } catch (e) { }
        if (classi.length) {
            out += '<optgroup label="' + esc(t('mn_chi_classi', 'Classi')) + '">';
            ordinaElenco(classi, 'name').forEach(function (c) {
                out += '<option value="c:' + esc(c.id) + '"' + sel('c:' + c.id) + '>' + esc(window.MappAIAccesso?.etichettaClasse?.(c, classi) || c.name) + '</option>';
            });
            out += '</optgroup>';
        }
        if (chatAttiva()) return out;
        var allievi = elencoAllievi();
        var conNome = allievi.filter(function (p) { return p && p.nickname; });
        if (conNome.length) {
            out += '<optgroup label="' + esc(t('mn_chi_allievi', 'Allievi')) + '">';
            ordinaElenco(allievi.map(function (p, i) { return { p: p, i: i, nickname: p && p.nickname }; }), 'nickname').forEach(function (x) {
                if (!x.p || !x.p.nickname) return;
                const chiave = CL.activeStudentId ? x.p.profiloId : x.i;
                if (chiave == null) return;
                const valore = 's:' + chiave;
                out += '<option value="' + esc(valore) + '"' + sel(valore) + '>' + esc(x.p.nickname) + '</option>';
            });
            out += '</optgroup>';
        }
        return out;
    }

    /* La classe di riferimento di «Chi»: se è un allievo, quella della sua scheda
       (se ce l'ha). Serve a sapere QUALI materie proporre — un allievo di 2A non
       studia le materie di un'altra classe. */
    function classeDiChi(val) {
        var CL = window.MappAIClasses;
        if (!CL) return null;
        var v = String(val || '');
        try {
            if (v.indexOf('c:') === 0) return CL.get ? CL.get(v.slice(2)) : null;
            if (v.indexOf('s:') === 0) {
                var p = allievoDiChi(v);
                return (p && p.classId && CL.get) ? CL.get(p.classId) : null;
            }
        } catch (e) { }
        return null;
    }

    function materieDi(val) {
        var CL = window.MappAIClasses;
        if (!CL || !CL.disciplineChoices) return [];
        var cls = classeDiChi(val);
        try { return ordinaElenco(CL.disciplineChoices(cls || {}) || []); } catch (e) { return []; }
    }

    function opzioniLivello() {
        var out = '<option value="all">' + esc(t('mp_all_levels', 'tutti')) + '</option>';
        for (var i = 1; i <= 5; i++) out += '<option value="' + i + '">L' + i + '</option>';
        return out;
    }
    function opzioniPreset() {
        var out = '<option value="">' + esc(t('mp_no_preset', '— nessun preset —')) + '</option>';
        try {
            var l = JSON.parse(localStorage.getItem('mappai_material_presets') || '[]');
            l.forEach(function (p) { out += '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; });
        } catch (e) { }
        return out;
    }
    /* ⚠️ Acceso SEMPRE dal 19/8 (Giacomo): prima seguiva il contesto — spento
       per una classe, acceso per un allievo. La regola era buona e invisibile:
       il campo vive in un box nascosto, quindi nessuno vedeva perché cambiasse.
       Ora è un default come gli altri, e la scelta di chi lo tocca si ricorda. */
    function pdfDefault() { return true; }

    /* una voce della composizione → il suo pezzo di interfaccia, con l'id VERO.
       `v.et` è l'etichetta (riscrivibile dall'officina) e `v.w` la larghezza del
       campo: due leve che prima erano scritte qui dentro, cioè in nessun posto
       dove si potessero discutere. */
    function pezzo(v) {
        _voceCorrente = v;          /* lo leggono spunta() e campo() per il pop-up */
        var B = window.MappAIBento;
        var w = v.w ? ' style="width:' + parseInt(v.w, 10) + 'px;max-width:100%"' : '';
        /* gli strumenti si riconoscono dal TIPO, non dall'id: sono diciannove e
           crescono, e un `case` per ognuno sarebbe un elenco da tenere allineato
           a `VOCI` — cioè due liste che divergono.
           ⚠️ Si ritorna l'HTML QUI: rimandare a `pezzo()` con un id finto rientrava
           in questo stesso ramo — ricorsione infinita, e il bento non si montava
           affatto (nessun errore in console: lo stack esplode dentro il try). */
        if (v.base && v.base.tipo === 'strumento') {
            /* `raccoglie` invece di `sposta`: il pezzo non esiste al montaggio —
               nasce quando si preme «Testo» — quindi il posto dichiara CHE COSA
               raccoglie e `raccogliRighe()` glielo porta appena compare. */
            var dove = v.base.raccoglie
                ? ' data-raccoglie="' + esc(v.base.raccoglie) + '"'
                : ' data-sposta="' + esc(v.base.sposta || '') + '"';
            /* `mostraEt`: l'etichetta del posto resta anche quando il pezzo è
               dentro. Serve dove il pezzo mostra un VALORE e non il proprio nome
               («ON», «A»…) — di norma non serve, perché le righe montate portano
               già la loro etichetta. È una leva per voce, decisa in officina. */
            /* il titolo del posto in tre stati, deciso dal dato: auto · sempre ·
               mai. «mai» non si nasconde col foglio — non si emette, e quello che
               non c'è non può ricomparire per una regola più forte. */
            var quale = B.titoloPosto ? B.titoloPosto(v) : 'auto';
            var att = quale === 'mai' ? '' : '<span class="mn-str__att">' + esc(v.et) + '</span>';
            var fonte = v.base.gruppo === 'Fonti' ? ' mn-fonte-generica' : '';
            return '<div class="mn-str' + (quale === 'sempre' ? ' mn-str--et' : '') + fonte + '"' +
                dove + tip(v) + '>' + att + '</div>';
        }
        switch (v.id) {
            /* i due punti di «Chi:» / «Cosa:» arrivano dall'etichetta in VOCI, non
               da qui: l'anteprima dell'Officina non deve divergere dal prodotto */
            case 'mp-chi':
                return campo(v.et, '<select id="mp-chi" class="mn-sel"' + w +
                    ' aria-label="' + esc(t('mn_chi_aria', 'Chi: classe o allievo destinatario')) + '">' + opzioniChi() + '</select>');
            case 'mp-disc':
                /* le opzioni le riempie `sincronizzaContesto()`: dipendono da «Chi»,
                   e scriverle qui vorrebbe dire due posti che le calcolano */
                return campo(v.et, '<select id="mp-disc" class="mn-sel"' + w +
                    ' aria-label="' + esc(t('mn_disc_aria', 'Cosa: materia')) + '"></select>');
            case 'mp-class':
                return '<select id="mp-class" class="mn-sel"' + w + ' aria-label="' + esc(v.et) + '">' + opzioniClassi() + '</select>';
            case 'mp-preset':
                /* Era la voce che mancava: si sceglievano le opzioni e non si
                   potevano conservare. I tre comandi chiamano le funzioni VERE
                   della pipeline — nessuna logica nuova. */
                var salvaPreset = esc(t('mp_save', 'Salva'));
                var eliminaPreset = esc(t('mp_delete', 'Elimina'));
                return '<select id="mp-preset" class="mn-sel"' + w + ' aria-label="' + esc(v.et) + '">' + opzioniPreset() + '</select>' +
                    '<div class="mn-preset-az">' +
                    '<button type="button" class="mn-btn" data-preset="applica">' + esc(t('mp_apply', 'Applica')) + '</button>' +
                    '<button type="button" class="mn-btn" data-preset="salva" aria-label="' + salvaPreset + '" title="' + salvaPreset + '"><i data-lucide="save" aria-hidden="true"></i></button>' +
                    '<button type="button" class="mn-btn" data-preset="elimina" aria-label="' + eliminaPreset + '" title="' + eliminaPreset + '"><i data-lucide="trash-2" aria-hidden="true"></i></button>' +
                    '</div>';
            case 'mp-adapt-on': return spunta('mp-adapt-on', v.et, false);
            case 'mp-adapt-scope':
                return '<div id="mp-adapt-body" class="mn-radio">' +
                    '<label><input type="radio" name="mp-adapt-scope" value="map"><span>' + esc(t('mp_adapt_map', 'Solo la mappa')) + '</span></label>' +
                    '<label><input type="radio" name="mp-adapt-scope" value="materials"><span>' + esc(t('mp_adapt_materials', 'Solo i materiali')) + '</span></label>' +
                    '<label><input type="radio" name="mp-adapt-scope" value="both" checked><span>' + esc(t('mp_adapt_both', 'Entrambi')) + '</span></label>' +
                    '</div>';
            case 'mp-fc-count':
                return campo(v.et, '<input type="number" id="mp-fc-count" min="1" max="30" value="5" class="mn-num"' + w + ' aria-label="' + esc(v.et) + '">');
            case 'mp-perbranch':
                return campo(v.et, '<input type="number" id="mp-perbranch" min="1" max="10" value="2" class="mn-num"' + w + ' aria-label="' + esc(v.et) + '">');
            case 'mp-angle':
                return campo(v.et, '<select id="mp-angle" class="mn-sel"' + w + ' aria-label="' + esc(v.et) + '">' +
                    (window.buildQuizAngleOptions ? window.buildQuizAngleOptions('auto') : '<option value="auto">auto</option>') + '</select>');
            case 'mp-ns-level':
                return campo(v.et, '<select id="mp-ns-level" class="mn-sel"' + w + ' aria-label="' + esc(v.et) + '">' + opzioniLivello() + '</select>');
            case 'mp-ns-fmt':
                return campo(v.et, '<select id="mp-ns-fmt" class="mn-sel"' + w + ' aria-label="' + esc(v.et) + '">' +
                    '<option value="3x4">3×4</option><option value="2x2" selected>2×2</option><option value="2x1">2×1</option></select>');
            case 'mp-estimate':
                return '<div id="mp-estimate" class="mn-est" role="status"></div>';
            /* GLI STRUMENTI sono gestiti in cima alla funzione, per TIPO: il modulo
               accoglie l'ELEMENTO VERO e `spostaStrumenti()` lo mette dentro dopo il
               montaggio. Ridisegnare la copia di un toggle vorrebbe dire due
               controlli per lo stesso stato (la lezione di `#mn-genere-dx`). */
            case 'mp-src-pdf': return spunta('mp-src-pdf', v.et, pdfDefault());
            case 'mp-qt-mixed': return spunta('mp-qt-mixed', v.et, true);
            case 'mp-qt-mc': return spunta('mp-qt-mc', v.et, false);
            case 'mp-qt-open': return spunta('mp-qt-open', v.et, false);
            // Le varianti si aggiungono su richiesta; il primo lotto usa il misto.
            case 'mp-ns-title': return spunta('mp-ns-title', v.et, true);
            default:
                if (v.base && v.base.tipo === 'azione') return comandoGenera(v);
                /* le sette caselle degli angoli: spente, e riconosciute dal
                   PREFISSO invece che con sette `case` — l'elenco vero sta in
                   `QUIZ_ANGLES`, e una lista qui divergerebbe al primo angolo
                   aggiunto (inv. 6). */
                if (v.id.indexOf('mp-ang-') === 0) return spunta(v.id, v.et, false);
                if ((v.base && v.base.tipo) === 'spunta' || v.tipo === 'spunta') return spunta(v.id, v.et, false) + (v.id === 'mp-syn-audio' ? rigaVoce() : '');
                return '';
        }
    }

    /* Stessa azione anche nei moduli personalizzati. Il bento decide la posizione,
       la Regia assegna alla famiglia crea.genera aspetto e dimensioni. */
    function comandoGenera(v, modulo) {
        var classe = modulo ? 'mn-card ' + (v.base.primaria ? 'mn-card--genera' : 'mn-card--azione') : 'mn-azione-int';
        return '<button type="button" id="' + esc(v.id) + '" class="' + classe + '" data-ui-item="crea.genera"' +
            ' title="' + esc(v.et) + '" aria-label="' + esc(v.et) + '"' + tip(v) + '>' +
            '<i data-lucide="' + (v.base.primaria ? 'package' : 'git-merge') + '"></i>' +
            '<span>' + esc(v.et) + '</span></button>';
    }

    /* L'aspetto scelto nell'officina diventa stile INLINE: fondo, testo, bordo,
       altezza e colonne occupate. Inline e non classi perché sono scelte per-
       modulo, non famiglie: una classe per ogni combinazione sarebbe un foglio
       che cresce a ogni ritocco. */
    function stileAttr(m) {
        var B = window.MappAIBento;
        var st = B.stileDi(m);
        /* ⚠️ Un modulo NUDO non porta fondo, testo e bordo: quelli sono del pezzo
           che accoglie. Scritti qui, il bottone che carica i documenti si
           ritroverebbe un rettangolo scuro dietro (il fondo di base) e un colore
           di testo che non è il suo. Del riquadro resta la sola cosa che è
           davvero sua: quante colonne occupa. */
        if (m.nuda) {
            var Pn = B.presentazione ? B.presentazione(m) : { vars: '', attr: '' };
            return ' style="grid-column: span ' + (m.span || 1) + ';' +
                (m.altezza ? 'min-height:' + parseInt(m.altezza, 10) + 'px;' : '') +
                Pn.vars + '"' + Pn.attr;
        }
        var css = 'grid-column: span ' + (m.span || 1) + ';' +
            'background:' + st.bg + ';' +
            'color:' + st.testo + ';' +
            (st.bordoPx ? 'border:' + parseInt(st.bordoPx, 10) + 'px solid ' + st.bordoCol + ';' : 'border:none;') +
            /* ⚠️ Per un modulo di STRUMENTI il minimo è `altezza + 15`, non `altezza`:
               i 15 sono lo scarto già misurato nel token `--mn-h-modulo` (130
               dichiarati = 145 reali). Senza, un box con poche voci si fermava a
               130 mentre i vicini stavano a 145 — disuniforme proprio nella riga
               che deve essere modulare (misurato su «Modalità» dopo che le sue voci
               si sono affiancate: il contenuto non arrivava più a 145). */
            (m.altezza
                ? 'min-height:' + (parseInt(m.altezza, 10) + (haStrumenti(m) ? 15 : 0)) + 'px;'
                : '') +
            /* ⚠️ Un modulo di STRUMENTI non può CRESCERE: le voci che accoglie sono
               elementi veri e in numero deciso da chi compone, e col solo
               `min-height` il riquadro arrivava a 365px sfondando la modularità
               della griglia (misurato con cinque voci). Con un tetto, il corpo
               scorre e chi compone vede subito che quel riquadro è pieno.
               Il tetto è `altezza + 15`, e i 15 sono lo STESSO scarto già misurato
               nel token `--mn-h-modulo`: un modulo che dichiara 130 viene alto 145.
               Così un box di strumenti pesa esattamente come i vicini — che è il
               punto — e se ne dichiara 300 il tetto sale a 315.
               ⚠️ `height` fisso non andava: include il padding, quindi il modulo
               veniva 130 contro i 145 dei vicini (misurato). Col `+36` del padding
               pieno veniva 166: sempre fuori. Il numero giusto è lo scarto, non il
               padding. */
            /* Un modulo di strumenti senza `altezza` dichiarata prende comunque il
               tetto di UN modulo: senza, FOCUS con cinque strumenti dentro arrivava
               a 529px (misurato) e la griglia non era più modulare. Chi vuole un box
               più alto lo dichiara. */
            (haStrumenti(m) && !puoCrescere(m)
                ? 'max-height:' + (m.altezza ? parseInt(m.altezza, 10) + 15 : 145) + 'px;' : '');
        /* I controlli granulari (disposizione delle voci, colonna delle etichette,
           colori dei bottoni interni) arrivano da `presentazione()`, che sta nel
           dato: l'anteprima dell'officina chiama la STESSA funzione, così il banco
           non può divergere dal prodotto. Emette solo ciò che è stato scelto —
           il resto resta al fallback del foglio. */
        var P = B.presentazione ? B.presentazione(m) : { vars: '', attr: '' };
        return ' style="' + css + P.vars + '"' + P.attr;
    }

    function haStrumenti(m) {
        var B = window.MappAIBento;
        if (!B) return false;
        return B.vociDi(m).some(function (v) { return v.base && v.base.tipo === 'strumento'; });
    }

    /* Un modulo che contiene una voce `cresce` (le fonti caricate) NON prende il
       tetto dei moduli-strumento: deve poter salire fino alle 30 righe di un testo
       incollato. Per questo la sua riga sta in fondo al bento. */
    function puoCrescere(m) {
        var B = window.MappAIBento;
        if (!B) return false;
        return B.vociDi(m).some(function (v) { return v.base && v.base.cresce; });
    }

    /* ⚠️ La classe destinataria può NON essere nel bento (è la scelta del 3/8:
       il contesto vive nel chip dell'header, e ripeterlo qui sarebbe la stessa
       informazione in due posti). Ma `_readConfig` cerca comunque `mp-class`:
       senza, `classId` resta vuoto e i materiali non finiscono nella cartella
       della classe. Quindi il campo si monta lo stesso, NASCOSTO, col valore del
       contesto attivo — la config resta vera e l'interfaccia non ripete niente. */
    /* ⚠️ Se «Adatta alla classe» non è nel bento, la taratura della classe
       attiva si applica LO STESSO: la spunta si monta nascosta e accesa.
       Scelta di Giacomo (4/8): chi ha assegnato un preset e delle note a una
       classe le ha già decise una volta — richiedergliele a ogni generazione
       vorrebbe dire che quella configurazione non conta. Senza radio dell'ambito
       la pipeline usa «Entrambi» (mappa + materiali), che è il suo default. */
    function adattaNascosta(moduli) {
        var B = window.MappAIBento;
        var montata = moduli.some(function (m) {
            return m.master === 'mp-adapt-on' ||
                B.vociDi(m).some(function (v) { return v.id === 'mp-adapt-on'; });
        });
        if (montata) return '';
        return '<input type="checkbox" id="mp-adapt-on" checked hidden>';
    }

    function classeNascosta(moduli) {
        var B = window.MappAIBento;
        var montata = moduli.some(function (m) {
            return B.vociDi(m).some(function (v) { return v.id === 'mp-class'; });
        });
        if (montata) return '';
        var id = '';
        try { var CL = window.MappAIClasses; id = (CL && CL.activeId && CL.activeId()) || ''; } catch (e) { }
        return '<input type="hidden" id="mp-class" value="' + esc(id) + '">';
    }

    /* ⚠️ I check «generici» (Quiz e flashcard · Fogli nodi) non stanno più a
       schermo: spuntare «Scelta multipla» dice già che i quiz si generano, e una
       conferma in più non è una decisione in più. Ma `_readConfig()` li cerca —
       e deve continuare a essere l'unico posto che legge la configurazione.
       Quindi si montano NASCOSTI e `derivaMaster()` li accende in base ai figli:
       la pipeline non cambia di una riga, e il modale storico (veste spenta)
       resta identico. Quali master e da quali figli lo dice `MappAIBento`. */
    function masterNascosti(moduli) {
        var B = window.MappAIBento;
        if (!B || !B.mastersDerivati) return '';
        return B.mastersDerivati(moduli).map(function (d) {
            return '<input type="checkbox" id="' + esc(d.id) + '" hidden>';
        }).join('');
    }

    function derivaMaster() {
        var B = window.MappAIBento;
        if (!B || !B.mastersDerivati) return;
        B.mastersDerivati(comp() || []).forEach(function (d) {
            var m = document.getElementById(d.id);
            if (!m) return;
            m.checked = d.da.some(function (id) {
                var e = document.getElementById(id);
                return !!(e && e.checked);
            });
        });
    }

    /* Riempie i posti lasciati da `pezzo()` con gli elementi VERI. Sposta, non
       clona: un toggle clonato è un secondo controllo per lo stesso stato.
       ⚠️ L'elemento esce dal suo posto storico anche nella vista piena — una casa
       sola per ogni controllo. Se il selettore non trova niente (markup cambiato,
       modulo non caricato) il posto resta con la sua etichetta, così nel banco si
       vede che quella voce è montata ma non ha trovato il suo pezzo. */
    function spostaStrumenti(radice) {
        var posti = (radice || document).querySelectorAll('.mn-str[data-sposta]');
        for (var i = 0; i < posti.length; i++) {
            var posto = posti[i];
            var sel = posto.getAttribute('data-sposta');
            if (!sel || posto.querySelector('*:not(.mn-str__att)')) continue;
            var el = null;
            try { el = document.querySelector(sel); } catch (e) { el = null; }
            if (!el || posto.contains(el)) continue;
            el.classList.add('mn-spostato');
            posto.appendChild(el);
            posto.classList.add('mn-str--pieno');
        }
    }

    /* ── I posti che RACCOLGONO (5/8) ────────────────────────────────────────
       Un posto normale accoglie un elemento che c'è già: lo si sposta una volta e
       finisce lì. Il testo libero no — la sua riga nasce quando si preme «Testo»,
       cioè dopo, e più volte. Quindi il posto dichiara che cosa raccoglie (un tipo
       di campo) e questa funzione, chiamata a ogni cambio delle fonti, gli porta le
       righe che gli spettano.
       Perché non lasciarle nell'elenco: là una riga è alta 32px e la textarea è
       l'unico posto della pagina dove si SCRIVE. Sono due gesti diversi. */
    function raccogliRighe() {
        var posti = document.querySelectorAll('#mn-bento .mn-str[data-raccoglie]');
        for (var i = 0; i < posti.length; i++) {
            var posto = posti[i], campo = posto.getAttribute('data-raccoglie');
            if (!campo) continue;
            var righe = document.querySelectorAll('.source-entry');
            for (var j = 0; j < righe.length; j++) {
                if (!righe[j].querySelector(campo)) continue;
                if (posto.contains(righe[j])) continue;
                righe[j].classList.add('mn-spostato');
                posto.appendChild(righe[j]);
                /* ⚠️ Via il segnaposto «Incolla qui i tuoi appunti…» (5/8, richiesta
                   di Giacomo): qui il campo bianco È l'invito, e la frase dentro
                   sarebbe la terza volta che si dice la stessa cosa (il bottone
                   «Testo», il titolo del box, il segnaposto). Si svuota SOLO la
                   copia che sta nel bento e si conserva l'originale: il campo è lo
                   stesso della UI storica, dove il segnaposto ha ancora senso. */
                var ta = righe[j].querySelector('textarea');
                if (ta && ta.placeholder) { ta.dataset.ph = ta.placeholder; ta.placeholder = ''; }
            }
            posto.classList.toggle('mn-str--pieno', !!posto.querySelector('.source-entry'));
        }
    }

    /* ── I contenitori RESIDUI del form ──────────────────────────────────────
       Quando uno strumento viene spostato nel bento, il contenitore che lo ospitava
       resta nel form: vuoto, ma vivo. In vista compatta non si vede (lo spegne il
       blocco dei nascondimenti), ma **uscendo** dalla vista compatta ricompare — e
       il mega-bento scende di 364px (misurato) portandosi dietro tutto.
       Qui si spengono i contenitori che non hanno più NIENTE di visibile dentro. È
       una condizione sul contenuto, non un elenco di id: se un domani una voce non
       viene montata nel bento, il suo contenitore ha ancora qualcosa da mostrare e
       resta a schermo, dove serve. */
    var RESIDUI = ['step-3-container', 'step-3-head', 'step-4-head', 'step-focus-container',
        'step-gen-settings-container', 'gen-settings-box', 'step-l1-wrap'];
    function svuotaContenitoriResidui() {
        RESIDUI.forEach(function (id) {
            var el = document.getElementById(id);
            if (!el) return;
            /* ⚠️ Un contenitore che è stato MONTATO nel bento non è un residuo: è
               il pezzo. `#step-l1-wrap` sta in questa lista (era il contenitore da
               spegnere) ed è anche la voce «Macro-aree a mano» — spegnendolo, la
               voce restava a schermo con la sua etichetta e niente accanto: montata
               e inerte, che è il peggio dei due mondi. */
            if (el.closest('#mn-bento')) { el.style.removeProperty('display'); return; }
            /* «visibile» = un figlio che occupa spazio. Si guarda il DOM, non una
               lista di eccezioni: l'unica cosa che conta è se è rimasto qualcosa. */
            var vivo = false;
            var figli = el.querySelectorAll('*');
            for (var i = 0; i < figli.length; i++) {
                var f = figli[i];
                if (f.classList.contains('mn-spostato')) continue;
                if (f.offsetWidth > 0 || f.offsetHeight > 0) { vivo = true; break; }
            }
            if (vivo) el.style.removeProperty('display');
            else el.style.setProperty('display', 'none', 'important');
        });
    }

    /* ── I DEFAULT del bento (5/8, scelti da Giacomo) ─────────────────────────
       Adattiva · Multi · Profondità automatica ON · Adatta ON · KG A.
       ⚠️ Si scrive SOLO ciò che l'utente non ha mai scelto: `mappai_mm_logic`,
       `mappai_auto_depth` e `mappai_generation_pipeline` persistono, e riscriverli
       a ogni apertura cancellerebbe la scelta della sessione precedente — un
       default è il punto di partenza, non una decisione ripetuta ogni volta.
       «Adatta» invece non persiste da nessuna parte (vive in `MappAITune`), quindi
       va acceso ogni volta: è quello il suo default. */
    var CHIAVE_DEFAULT = 'mappai_bento_default_v1';
    function defaultDelBento() {
        if (chatAttiva()) return;
        /* ⚠️ Non basta guardare se la chiave è vuota: `mappai-storage-lang.js` al
           boot SCRIVE già un default suo (la pipeline a «B»), quindi quando questo
           codice gira non esiste più niente di «mai scelto». Serve un marcatore
           proprio: i default del bento si applicano UNA volta, poi la scelta
           dell'utente comanda per sempre. */
        var primaVolta = false;
        try { primaVolta = localStorage.getItem(CHIAVE_DEFAULT) == null; } catch (e) { }
        try {
            if (primaVolta) {
                if (window.setMMLogic) window.setMMLogic('triage', true);
                if (window.setAutoDepth) window.setAutoDepth(true);
                /* ⚠️ La pipeline KG resta al suo default storico (**B**, MappAI
                   classico), che `mappai-storage-lang.js` scrive già al boot:
                   qui non si tocca. Scelta di Giacomo, 5/8. */
                try { localStorage.setItem(CHIAVE_DEFAULT, '1'); } catch (e) { }
            }
            if (window.setMultiPassMode) window.setMultiPassMode(true, true);
            /* ⚠️ «Adatta» è DISABILITATA finché non c'è un contesto attivo: senza
               una classe o un allievo non esiste un livello a cui adattare, e la
               riga lo dice («nessun contesto attivo»). Accenderla lo stesso
               produrrebbe una spunta accesa che non fa niente — `levelBlock()`
               tornerebbe vuoto. Si accende quando si può, e `sincronizzaBento`
               ripassa a ogni scelta nel box giallo. */
            var lt = document.getElementById('level-tune-toggle');
            if (lt && !lt.disabled && !lt.checked) {
                lt.checked = true;
                /* ⚠️ Impostare `.checked` da JS NON scatena `onchange`: senza questa
                   riga la spunta sarebbe accesa a schermo e `MappAITune.levelArmed`
                   resterebbe falso — la taratura non finirebbe mai nel prompt. È lo
                   stesso difetto già trovato nella pipeline il 3/8. */
                if (window.MappAITune && window.MappAITune.armLevel) window.MappAITune.armLevel();
            }
        } catch (e) { }
    }

    /* ── I GRUPPI (13/10/26, 0087 lotto 11) ──────────────────────────────────
       I moduli consecutivi con lo stesso `gruppo` stanno in un riquadro solo: il box
       unico delle opzioni dei materiali, con la veste del box della Lettura (grigio, titolo,
       sotto-box bianchi). Il riquadro occupa tutte le colonne e ha la sua griglia a
       `COLONNE`: gli span dei moduli valgono lì dentro come fuori. Il titolo lo dà
       `GRUPPI` del dato. ⚠️ Le card di un gruppo non sono più figlie DIRETTE di `#mn-bento`:
       chi le cerca con `#mn-bento > .mn-card` (la modalità iconografica) non le trova —
       con quella modalità il riquadro è nascosto. */
    function areaChatMateriali(formati, gruppo) {
        var opzioni = formati.map(f => '<option value="' + esc(f.valore) + '" data-i18n="chm_fmt_' +
            esc(f.valore) + '">' + esc(t('chm_fmt_' + f.valore, f.et)) + '</option>').join('');
        var titolo = gruppo?.titolo && gruppo.chiave !== 'mn_gruppo_materiali'
            ? '<h2 class="mn-gruppo__t">' + esc(gruppo.chiave ? t(gruppo.chiave, gruppo.titolo) : gruppo.titolo) + '</h2>'
            : '<h2 class="mn-gruppo__t" data-i18n="chm_material_heading">' + esc(t('chm_material_heading', 'Materiale da generare')) + '</h2>';
        return '<div class="mn-materiali-chat">' + titolo +
            '<label class="mn-campo" for="mn-chat-formato"><span class="sr-only" data-i18n="chm_format">' +
            esc(t('chm_format', 'Formato')) + '</span><select id="mn-chat-formato" class="mn-sel">' + opzioni +
            '</select></label><div id="mn-chat-materiali-host"></div></div>';
    }

    function raggruppa(moduli, pezzi) {
        var B = window.MappAIBento, G = (B && B.GRUPPI) || {};
        var out = '', i = 0, chatInserita = false;
        while (i < moduli.length) {
            var g = moduli[i].gruppo;
            if (!g) { out += pezzi[i]; i++; continue; }
            var dentro = '';
            while (i < moduli.length && moduli[i].gruppo === g) { dentro += pezzi[i]; i++; }
            var d = G[g] || {};
            var chat = '';
            if (g === 'materiali' && !chatInserita) {
                chat = areaChatMateriali(B.FORMATI_CHAT, d);
                chatInserita = true;
            }
            out += '<section class="mn-gruppo mn-gruppo--' + esc(g) + '" style="grid-column: 1 / -1;">' +
                (d.titolo ? '<h2 class="mn-gruppo__t">' + esc(d.chiave ? t(d.chiave, d.titolo) : d.titolo) + '</h2>' : '') +
                chat + '<div class="mn-gruppo__b">' + dentro + '</div></section>';
        }
        return chatInserita ? out : out + areaChatMateriali(B.FORMATI_CHAT);
    }

    /* 0135, lotto 1 (Giacomo, 28/10: «Spegni il materiale 'catena dei perché' e nascondilo dalle
       opzioni […] di CREA»): con `mappai_catena_perche` spento la voce non si disegna. Resta in
       `VOCI` (mappai-bento-composizione.js, copiato nel reader): la toglie chi disegna. */
    function _catenaAccesa() {
        var C = window.MappAIMaterialiAttesaCore;
        try { return !!(C && C.catenaAccesa && C.catenaAccesa(window.localStorage)); } catch (e) { return false; }
    }

    function montaBento() {
        var host = document.getElementById('generation-details-card');
        var B = window.MappAIBento;
        if (!host || !B || document.getElementById('mn-bento')) return;

        // Anche i layout salvati prima dello spostamento delle importazioni
        // usano la briciola. Non modificare la composizione del docente su disco.
        var moduli = comp().flatMap(function (m) {
            if (!m.voci) return [m];
            var voci = m.voci.filter(v => !['mn-apri-vault', 'mn-apri-json'].includes(v?.id || v));
            if (voci.length === m.voci.length) return [m];
            return voci.length || m.master ? [{ ...m, voci }] : [];
        });
        /* il validatore parla anche qui, in console: una composizione che perde
           una voce non deve poterlo fare in silenzio */
        try {
            var esito = B.valida(moduli);
            if (esito.errori.length) console.warn('[Bento] errori di composizione:', esito.errori);
            if (esito.fuori.length) console.warn('[Bento] voci non montate:', esito.fuori.join(', '));
        } catch (e) { }

        var b = document.createElement('div');
        b.id = 'mn-bento';
        var pezzi = moduli.map(function (m) {
            /* ⚠️ La condizione è `soloAzioni`, non più `m.nuda`: dal 5/8 `nuda`
               vuol dire «senza riquadro», e i quattro moduli della prima sezione
               sono nudi ma NON sono bottoni. Il modulo di sole azioni resta il
               bottone, e lo si deduce dal contenuto. */
            if (B.soloAzioni(m)) {
                return B.vociDi(m).map(function (v) { return comandoGenera(v, m); }).join('');
            }
            var corpo = B.vociDi(m).filter(function (v) { return v.id !== 'mp-ns-causal' || _catenaAccesa(); })
                .map(function (v) { return pezzo(v); }).join('');
            var testata;
            if (m.master) {
                var vm = B.voce(m.master);
                testata = '<label class="mn-card__t mn-card__t--on"><input type="checkbox" id="' + esc(m.master) + '" checked>' +
                    (m.icona ? '<i data-lucide="' + esc(m.icona) + '"></i>' : '') +
                    '<span>' + esc(m.titolo || (vm ? vm.et : '')) + '</span></label>';
            } else {
                testata = '<div class="mn-card__t">' + (m.icona ? '<i data-lucide="' + esc(m.icona) + '"></i>' : '') +
                    '<span>' + esc(m.titolo || '') + '</span></div>';
            }
            /* il corpo di una sezione che si accende porta l'id che `_syncSections`
               cerca per nasconderlo: <master senza «-on»> + «-body» */
            var idCorpo = m.master ? ' id="' + esc(m.master.replace(/-on$/, '')) + '-body"' : '';
            /* lo stato vuoto del box che cresce: senza fonti dice a che serve,
               invece di essere un rettangolo scuro di cui non si capisce niente.
               Sta in un attributo perché il testo lo mostra il CSS (`::after`), che
               non può leggere una stringa da nessun'altra parte. */
            var vuoto = B.vociDi(m).map(function (v) { return v.base && v.base.vuoto; }).filter(Boolean)[0];
            if (puoCrescere(m) || vuoto) idCorpo += ' data-vuoto="' +
                esc(vuoto || t('mn_input_vuoto', 'Scegli una fonte qui a sinistra: il campo per incollare il link o il testo compare qui.')) + '"';
            /* Le classi dicono CHE COS'È il modulo, e il foglio fa il resto:
               `--extra` = compare solo nella vista estesa (fondo scuro, §nascondibile)
               `--str`   = contiene strumenti (righe compatte, corpo che scorre)
               `--cresce`= può salire fino alle 30 righe di un testo incollato */
            var extra = (B.nascondibile && B.nascondibile(m)) ? ' mn-card--extra' : '';
            var str = haStrumenti(m) ? ' mn-card--str' : '';
            var cre = puoCrescere(m) ? ' mn-card--cresce' : '';
            /* `--nuda`: il modulo È il pezzo. Niente fondo, niente imballaggio,
               nessuna compattazione di ciò che accoglie — il bottone che carica i
               documenti e l'elenco delle fonti la loro veste ce l'hanno già. */
            var nuda = m.nuda ? ' mn-card--nuda' : '';
            return '<div class="mn-card' + extra + str + cre + nuda + '"' + stileAttr(m) + '>' +
                testata + '<div class="mn-card__b"' + idCorpo + '>' + corpo + '</div></div>';
        });
        b.innerHTML = raggruppa(moduli, pezzi) + classeNascosta(moduli) + adattaNascosta(moduli) + masterNascosti(moduli);

        host.appendChild(b);
        raccogliRighe();
        /* dopo lo spostamento: i controlli sono nel bento e i loro `sync*` li
           ridipingono lì dentro */
        setTimeout(defaultDelBento, 0);
        /* prima le icone: spostare un elemento non ne cambia il contenuto, ma il
           posto va riempito appena il bento è nel DOM, o si vedrebbe un modulo con
           la sola etichetta della voce */
        spostaStrumenti(b);
        svuotaContenitoriResidui();
        icone();
        /* Rete sulle icone: `safeCreateIcons` converte gli <i data-lucide> in
           <svg>, ma se lucide non è ancora pronto quando il bento si monta gli
           <i> restano lì, muti. Il bento si monta UNA volta sola, quindi un
           secondo passaggio differito è sicuro (nessun osservatore da innescare). */
        setTimeout(function () {
            if (b.querySelector('i[data-lucide]')) icone();
        }, 400);

        b.addEventListener('click', function (ev) {
            var el = ev.target.closest ? ev.target.closest('[data-preset], #mn-genera, #mn-solo-mappa') : null;
            if (!el) return;
            var P = window.MappAIPipeline;
            if (chatAttiva()) {
                if (el.id === 'mn-genera') {
                    var chat = window.MappAIChatMateriali;
                    if (chat && chat.generate) chat.generate();
                    else if (window.showToast) window.showToast('La chat dei materiali non è disponibile.', 'error');
                }
                return;
            }
            /* 0101: una generazione nuova parte solo dalle fonti che CREA mostra */
            if (el.id === 'mn-genera' || el.id === 'mn-solo-mappa') soloFontiDiCrea();
            if (el.id === 'mn-genera') {
                /* rete: un `<button disabled>` non emette click, ma il gate non
                   deve dipendere da quel dettaglio del browser */
                var st = statoContesto();
                if (!st.ok) { if (window.showToast) window.showToast(st.motivo, 'warning'); return; }
                var lettura = letturaAttiva();
                var piano = lettura && lettura.creationStatus ? lettura.creationStatus() : null;
                if (piano && piano.total > 0) {
                    if (piano.valid && !piano.pending) lettura.startFromCreate().catch(function (error) {
                        if (window.showToast) window.showToast(error.message, 'error');
                    });
                    return;
                }
                if (soloMappa()) { generaSoloMappa(); return; }
                if (P && P._startFromModal) P._startFromModal();
                return;
            }
            if (el.id === 'mn-solo-mappa') {
                /* 0103: anche il modulo passa dal riquadro giallo — senza il modale
                   «Per chi è questa mappa?» era lui a fare da rete */
                var st2 = statoContesto();
                if (!st2.ok) { if (window.showToast) window.showToast(st2.motivo, 'warning'); return; }
                generaSoloMappa();
                return;
            }
            var a = el.getAttribute('data-preset');
            if (!P) return;
            if (a === 'applica' && P._applyPreset) { P._applyPreset(); aggiornaRigaVoce(); }   /* il preset scrive `.checked` senza `change` (trappola 10) */
            else if (a === 'salva' && P._savePreset) P._savePreset();
            else if (a === 'elimina' && P._deletePreset) P._deletePreset();
        });
        b.addEventListener('change', function (ev) {
            var id = ev.target && ev.target.id;
            if (id === 'mn-chat-formato') window.MappAIChatMateriali?.refresh?.();
            if (ev.target.closest && ev.target.closest('.mn-materiali-chat')) return;
            /* Scrivere il contesto SOLO da un gesto vero. Farlo anche al
               montaggio significherebbe un toast «Classe attiva: …» a ogni
               apertura della pagina, per una scelta che nessuno ha fatto ora. */
            if (id === 'mp-chi' || id === 'mp-disc') scriviContesto(id);
            if (chatAttiva()) { sincronizzaBento(); return; }
            if (id === 'mp-preset' && window.MappAIPipeline) window.MappAIPipeline._applyPreset();
            if (window.MappAIPipeline && window.MappAIPipeline._syncQuizSelection) window.MappAIPipeline._syncQuizSelection(id);
            sincronizzaBento();
            memorizza();
        });
        b.addEventListener('input', function (ev) {
            if (chatAttiva()) return;
            ristima(); memorizza();
        });
        sincronizzaBento();
    }

    /* ── Il contesto scelto nel bento diventa il contesto ATTIVO dell'app ─────
       Non si tiene una copia locale: classe, allievo e materia vivono già in
       localStorage e li leggono la taratura dei prompt, la cartella del vault e
       la sezione Insegna. Scriverli qui è ciò che rende il box giallo la fonte
       del contesto in COSTRUISCI, invece di una terza verità accanto al chip. */
    function scriviContesto(sorgente) {
        var CL = window.MappAIClasses;
        if (!CL) return;
        var chi = document.getElementById('mp-chi');
        var val = chi ? String(chi.value || '') : '';
        try {
            if (sorgente === 'mp-chi') {
                if (val.indexOf('s:') === 0) {
                    var p = allievoDiChi(val);
                    if (CL.setActiveStudent) CL.setActiveStudent(p || null);
                } else if (val.indexOf('c:') === 0) {
                    if (CL.setActiveStudent) CL.setActiveStudent(null);
                    if (CL.setActive) CL.setActive(val.slice(2));
                } else {
                    if (CL.setActiveStudent) CL.setActiveStudent(null);
                    if (CL.setActive) CL.setActive('');
                }
                /* cambiando destinatario la materia resta solo se lui la fa:
                   è la stessa regola del chip e di «Assegna classe e disciplina» */
                var mat = materieDi(val), att = CL.activeDiscipline ? CL.activeDiscipline() : '';
                if (att && mat.indexOf(att) < 0 && CL.setActiveDiscipline) CL.setActiveDiscipline('');
            } else {
                var d = document.getElementById('mp-disc');
                if (CL.setActiveDiscipline) CL.setActiveDiscipline(d ? String(d.value || '') : '');
            }
        } catch (e) { }
    }

    /* ── IL BOX GIALLO SEGUE IL CONTESTO, ANCHE SE CAMBIA ALTROVE (11/8) ──────
       Le opzioni di «Chi» le scrive `opzioniChi()` al MONTAGGIO, con la scelta
       corrente già selezionata: se il contesto cambia dopo — dalla console
       ELABORA o INSEGNA, dalla Cabina, da «Assegna classe e disciplina» — il
       box giallo resta indietro e la generazione userebbe un destinatario
       diverso da quello che il docente crede.
       Il difetto è preesistente ma era MASCHERATO dal chip in alto, che quel
       cambio lo mostrava; togliendo chip e briciole da CREA (11/8) sarebbe
       diventato invisibile — cioè peggiore. Qui il box si riallinea sullo
       stesso evento che tutti gli altri ascoltano.
       ⚠️ Guardia anti-rientro: scegliendo NEL box giallo si chiama `setActive`,
       che emette lo stesso evento — senza la guardia si ricostruirebbe il
       select mentre l'utente ci sta dentro. */
    var _riallineo = false;
    function riallineaContesto() {
        if (_riallineo) return;
        var chi = document.getElementById('mp-chi');
        if (!chi) return;                     /* box giallo non montato: niente da fare */
        _riallineo = true;
        try {
            /* si ricostruiscono anche le OPZIONI: nel frattempo può essere nata
               una classe nuova (o esserne sparita una) */
            chi.innerHTML = opzioniChi();
            sincronizzaBento();
        } catch (e) { }
        _riallineo = false;
    }

    /* Le materie dipendono da «Chi»: senza un destinatario non c'è nulla da
       proporre, e un campo grigio senza spiegazione lascia indovinare. */
    function sincronizzaContesto() {
        var chi = document.getElementById('mp-chi');
        var disc = document.getElementById('mp-disc');
        var cls = document.getElementById('mp-class');
        if (!chi) return;
        var val = String(chi.value || '');
        /* `mp-class` resta il campo che la pipeline legge: un allievo NON è una
           classe, quindi lì il valore si azzera e la mappa finisce nella sua
           cartella (esclusione mutua, già nel modello). */
        if (cls) cls.value = val.indexOf('c:') === 0 ? val.slice(2) : '';
        if (!disc) return;
        var mat = materieDi(val);
        var CL = window.MappAIClasses;
        var att = '';
        try { att = (CL && CL.activeDiscipline) ? CL.activeDiscipline() : ''; } catch (e) { }
        /* 13/10 (0087, Giacomo): «togliendo dal testo placeholder i due '-'» — i segnaposto di «Cosa:»
           senza le lineette (quello di «Chi:», in `opzioniChi`, aspetta lo 0093); e «prima «Chi»»
           invece di «scegli prima «Chi»»: la tendina nativa lascia al testo ~138px, e la frase
           lunga ne chiedeva 143 (misurato a 13px) */
        if (!val) {
            disc.innerHTML = '<option value="">' + esc(t('mn_disc_prima', 'prima «Chi»')) + '</option>';
            disc.disabled = true;
            return;
        }
        if (!mat.length) {
            disc.innerHTML = '<option value="">' + esc(t('mn_disc_nessuna', 'nessuna materia nel profilo')) + '</option>';
            disc.disabled = true;
            return;
        }
        disc.disabled = false;
        /* una materia sola non è una scelta: si preseleziona, così il gate si apre
           senza chiedere di confermare l'unica risposta possibile */
        var scelto = mat.indexOf(att) >= 0 ? att : (mat.length === 1 ? mat[0] : '');
        disc.innerHTML = '<option value="">' + esc(t('mn_disc_vuoto', 'scegli')) + '</option>' +
            mat.map(function (d) {
                return '<option value="' + esc(d) + '"' + (d === scelto ? ' selected' : '') + '>' + esc(d) + '</option>';
            }).join('');
        if (scelto && scelto !== att) { try { if (CL && CL.setActiveDiscipline) CL.setActiveDiscipline(scelto); } catch (e) { } }
    }

    /* ── Il GATE di «Genera materiali» ────────────────────────────────────────
       Serve (classe + materia) oppure (allievo): sono le due forme complete di
       destinatario. Con un allievo la materia è facoltativa — la sua cartella non
       ha il livello disciplina, quindi non c'è niente da decidere.
       Perché è un gate e non un avviso al click: la generazione partiva e si
       fermava a metà su un contesto incompleto, senza dire dove. Meglio non farla
       partire, e dire nel bottone stesso che cosa manca. */
    function statoContesto() {
        var chi = document.getElementById('mp-chi');
        var B = window.MappAIBento;
        if (!chi || !B || !B.gate) return { ok: true, motivo: '' };   // box giallo non montato
        var val = String(chi.value || '');
        var disc = document.getElementById('mp-disc');
        var r = B.gate({
            chi: val,
            materia: disc ? disc.value : '',
            /* «quante materie si possono proporre»: se zero, la materia non è
               richiedibile e il gate non la pretende (profilo senza materie) */
            materieDisponibili: materieDi(val).length
        });
        if (r.ok) return { ok: true, motivo: '' };
        return {
            ok: false,
            motivo: r.manca === 'chi'
                ? t('mn_gate_chi', 'Scegli prima CHI: una classe o un allievo')
                : t('mn_gate_cosa', 'Scegli anche COSA: la materia della classe')
        };
    }

    /* Il pulsante cambia nome e glifo secondo la selezione. La sola mappa
       conserva la stessa veste di «Genera materiali».
       ⚠️ «C'è un materiale?» lo chiede alla pipeline (`_hasOutputNow`): il bento
       non deve sapere quali campi sono materiali, o alla prossima aggiunta le due
       liste divergerebbero (è appena successo con la catena dei perché). */
    /* ── «Solo la mappa» come il giro coi materiali (0103, Giacomo 16/10) ──────
       Destinatario e materia stanno nel riquadro giallo, già scritti nel contesto
       attivo (`scriviContesto`): il modale «Per chi è questa mappa?» chiederebbe
       due volte la stessa cosa, quindi `contestoDaCrea` lo salta come fa la
       pipeline. Il velo è quello del giro di CREA (0062): a tutta finestra dal
       clic, cade sulla mappa, e la presa si lascia SEMPRE — anche su errore o
       annullamento, o un velo orfano resterebbe davanti a tutta l'app.
       Interruttore del velo: `mappai_velo_finestra='0'` → nessuna presa. */
    async function generaSoloMappa() {
        if (!window.startGeneration) return;
        if (window.verificaAccessoAI && !window.verificaAccessoAI()) return;
        var G = window.MappAIGen;
        var presa = G && G.prendi ? G.prendi('velo') : 0;
        try {
            if (presa && window.showLoadingOverlay) window.showLoadingOverlay(t('mp_step_a', 'Genero la mappa…'));
            var nata = await window.startGeneration({ contestoDaCrea: true });
            if (presa && nata && G.allaMappa) G.allaMappa();
        } finally {
            if (presa && G.lascia) G.lascia(presa);
        }
    }

    function soloMappa() {
        var P = window.MappAIPipeline;
        if (!P || !P._hasOutputNow) return false;
        try { return !P._hasOutputNow(); } catch (e) { return false; }
    }

    /* 0103 (Giacomo 16/10, gate 3): con Output = Differenziazione i fogli dei nodi nascono sempre (0102), quindi
       `soloMappa()` non è mai vero. Se sono l'UNICO materiale, il bottone dice «Genera Mappa»: sono un derivato
       automatico della mappa, non una scelta. Lo chiede alla pipeline, come `soloMappa()`. */
    function soloFogli() {
        var P = window.MappAIPipeline;
        if (!P || !P._soloFogliNow) return false;
        try { return !!P._soloFogliNow(); } catch (e) { return false; }
    }

    document.addEventListener('mappai-reading-plan-changed', function () { aggiornaGate(); });
    document.addEventListener('mappai-crea-output-changed', function () {
        riallineaContesto();
        aggiornaGate();
    });
    var postiContestoChat = new Map();
    function disponiContestoChat(attiva) {
        if (!attiva) {
            postiContestoChat.forEach((posto, box) => posto.replaceWith(box));
            postiContestoChat.clear();
            return;
        }
        var bento = document.getElementById('mn-bento');
        var output = bento?.querySelector('#mn-output-campo')?.closest('.mn-card');
        if (!output) return;
        // Muovi i box reali: anche con una composizione personalizzata il docente
        // ritrova gli stessi campi, con gli stessi eventi e nello stesso ordine di tab.
        var dopo = output;
        for (var id of ['mp-chi', 'mp-disc']) {
            var box = bento.querySelector('select#' + id)?.closest('.mn-card');
            if (!box || box === output || box === dopo) continue;
            if (dopo.nextElementSibling !== box) {
                if (!postiContestoChat.has(box)) {
                    var posto = document.createComment('Posizione del contesto in CREA');
                    box.before(posto);
                    postiContestoChat.set(box, posto);
                }
                dopo.after(box);
            }
            dopo = box;
        }
    }
    var identitaChat = '', hostChat = null;
    function sincronizzaChat(attiva) {
        disponiContestoChat(attiva);
        var chat = window.MappAIChatMateriali;
        if (!chat || !attiva) return;
        var ctx = contestoChatMateriali();
        var identita = JSON.stringify([ctx.classId, ctx.discipline]);
        if (identita !== identitaChat) {
            if (identitaChat) chat.contextChanged();
            identitaChat = identita;
        }
        if (attiva) {
            var host = document.getElementById('mn-chat-materiali-host');
            if (host && host !== hostChat) { chat.mount(host); hostChat = host; }
        }
    }
    function aggiornaGate() {
        var chat = chatAttiva();
        sincronizzaChat(chat);
        var b = document.getElementById('mn-genera');
        if (!b) return;
        var st = statoContesto();
        if (chat) {
            var ctx = contestoChatMateriali();
            st = { ok: !!(ctx.classId && ctx.discipline), motivo: 'Scegli classe e materia.' };
        }
        var lettura = letturaAttiva();
        var piano = lettura && lettura.creationStatus ? lettura.creationStatus() : null;
        var testo = piano && piano.total > 0;
        if (testo && (!piano.valid || piano.pending)) st = { ok: false, motivo: piano.pending
            ? t('pl_plan_preparing', 'Preparazione del percorso…')
            : t('pl_plan_invalid', 'Controlla quantità e varianti: non ripetere la stessa combinazione e rispetta i limiti indicati.') };
        /* Con i soli fogli automatici il nome resta «Genera Mappa» e il clic
           passa dalla pipeline che crea anche i fogli. */
        var mappa = !chat && !testo && (soloMappa() || soloFogli());
        b.disabled = !st.ok;
        b.classList.toggle('mn-card--spento', !st.ok);
        b.classList.toggle('mn-card--mappa', mappa);
        b.setAttribute('aria-disabled', st.ok ? 'false' : 'true');
        var nome = testo ? t('pl_generate_path', 'Genera percorso') : mappa ? t('mn_genera_mappa', 'Genera Mappa') : t('mp_generate', 'Genera materiali');
        var etichetta = b.querySelector('span');
        if (etichetta) etichetta.textContent = nome;
        var glifo = b.querySelector('svg, i[data-lucide]');
        var icona = mappa ? 'git-merge' : 'package';
        if (glifo && glifo.getAttribute('data-lucide') !== icona) {
            /* `safeCreateIcons` converte gli <i> in <svg>: per cambiare glifo si
               rimette un <i> e si richiama la conversione. Solo quando l'icona
               cambia davvero — è l'hub globale, e chiamarlo a ogni spunta
               riscriverebbe le icone di tutta la pagina (fu il blocco del 3/8). */
            glifo.outerHTML = '<i data-lucide="' + icona + '"></i>';
            icone();
        }
        /* Anche il nome accessibile spiega perché il comando è spento. */
        /* 0110 D4: coi soli fogli dei nodi automatici la faccia è «Genera Mappa» (0103), ma i fogli escono: il suggerimento lo dice */
        var tipMappa = (mappa && !soloMappa() && soloFogli())
            ? t('mn_solo_fogli_tip', 'solo i fogli dei nodi automatici: genera la mappa e i fogli')
            : t('mn_solo_mappa_tip', 'nessun materiale spuntato: genera la sola mappa');
        b.title = st.ok
            ? (mappa ? nome + ' — ' + tipMappa : nome)
            : nome + ' — ' + st.motivo;
        b.setAttribute('aria-label', b.title);
        /* 0137 C (Giacomo, 1/11: il suggerimento «è fuorviante perché dei materiali per l'output METACOMPRENSIONE sono stati
           selezionati»): il fumetto (`data-tip`, testo fisso di mappai-bento-composizione.js) segue lo stato come il titolo. Col
           percorso di lettura dice che cosa fa; altrimenti torna quello del bento. */
        if (typeof b.getAttribute === 'function') {
            var tipBase = b.getAttribute('data-tip-base');
            if (tipBase === null) { tipBase = b.getAttribute('data-tip') || ''; b.setAttribute('data-tip-base', tipBase); }
            b.setAttribute('data-tip', testo
                ? t('pl_generate_path_tip', 'Prepara il percorso e apre «Controlla il testo»: le attività si generano dopo, da lì.')
                : chat ? 'Genera il materiale richiesto nella chat per la classe e la materia scelte.' : tipBase);
        }
        var box = document.getElementById('mn-bento');
        if (box) box.classList.toggle('mn-manca-ctx', !st.ok);
    }

    function sincronizzaBento() {
        if (chatAttiva()) {
            sincronizzaContesto();
            aggiornaGate();
            return;
        }
        if (window.MappAIPipeline && window.MappAIPipeline._syncQuizSelection) window.MappAIPipeline._syncQuizSelection();
        var on = function (id) { var e = document.getElementById(id); return e ? e.checked : false; };
        /* ⚠️ Il corpo di una sezione si nasconde solo se il master è a SCHERMO:
           un master derivato è nascosto e si accende dai figli, quindi spegnere il
           corpo che li contiene li renderebbe irraggiungibili — la sezione non si
           potrebbe più riaccendere. */
        var mostra = function (idCorpo, idMaster) {
            var e = document.getElementById(idCorpo), m = document.getElementById(idMaster);
            if (!e || !m || m.hidden) return;
            e.style.display = m.checked ? '' : 'none';
        };
        sincronizzaContesto();
        /* scegliendo «Chi» la riga «Adatta» si riabilita: il suo default (acceso)
           va applicato allora, non solo al montaggio */
        defaultDelBento();
        derivaMaster();
        mostra('mp-quiz-body', 'mp-quiz-on');
        mostra('mp-ns-body', 'mp-ns-on');
        mostra('mp-syn-body', 'mp-syn-on');
        mostra('mp-adapt-body', 'mp-adapt-on');
        sincronizzaMulti();
        aggiornaRigaVoce();
        aggiornaGate();
        ristima();
    }

    /* «Più set per angolo»: i sette angoli dicono QUANTE versioni; A CHE COSA
       lo dicono i generi spuntati in «Output automatici» (scelta multipla,
       domande aperte) — dal 4/9 il box non li ripete. Senza nessuno dei due
       gli angoli non governano niente → si spengono (inv. 21: un comando
       inerte è peggio che assente). Il filtro vero lo fa il core (`multiTypes`),
       che è anche ciò che legge la stima. */
    function sincronizzaMulti() {
        var on = function (id) { var e = document.getElementById(id); return !!(e && e.checked); };
        var almenoUnGenere = !on('mp-qt-mixed') && (on('mp-qt-open') || on('mp-qt-mc'));
        var caselle = document.querySelectorAll('#mn-bento input[id^="mp-ang-"]');
        for (var i = 0; i < caselle.length; i++) caselle[i].disabled = !almenoUnGenere;
    }

    /* ══ LE SCELTE DEI BOX NASCOSTI SI RICORDANO (19/8) ══════════════════════
       Prima no, e la ragione era dichiarata: le spunte sono campi del DOM,
       ricostruiti dal markup a ogni avvio, quindi la configurazione di partenza
       la dava il preset «Default» applicato al montaggio. Funzionava per il
       DEFAULT e non per le SCELTE: chi apriva la vista estesa e toglieva una
       spunta se la ritrovava al riavvio. Ora ciò che si lascia nei box resta.
       Perché una chiave sua e non il preset: un preset è uno scatto che si
       richiama per nome («Verifica di ottobre»), e riscriverlo a ogni casella
       spuntata lo renderebbe inservibile. Qui si tiene lo STATO corrente, che
       vince sul preset applicato al boot — e `_applyPreset` lo riscrive, così
       applicare un preset resta l'ultima parola.
       ⚠️ Il CONTESTO (chi · cosa · classe) non entra: vive in `localStorage`
       come contesto attivo dell'app, e una seconda copia divergerebbe (inv. 6). */
    var CHIAVE_SCELTE = 'mappai_bento_scelte';
    var FUORI_MEMORIA = { 'mp-chi': 1, 'mp-disc': 1, 'mp-class': 1, 'mp-preset': 1 };

    function campiDelBento() {
        var b = document.getElementById('mn-bento');
        if (!b) return [];
        var out = [], q = b.querySelectorAll('input[id^="mp-"], select[id^="mp-"], input[id^="mn-"]');
        for (var i = 0; i < q.length; i++) if (!FUORI_MEMORIA[q[i].id]) out.push(q[i]);
        return out;
    }

    function memorizza() {
        var o = {};
        campiDelBento().forEach(function (e) {
            o[e.id] = (e.type === 'checkbox') ? !!e.checked : String(e.value == null ? '' : e.value);
        });
        try { localStorage.setItem(CHIAVE_SCELTE, JSON.stringify(o)); } catch (e) { }
    }

    function ripristina() {
        var o = null;
        try { o = JSON.parse(localStorage.getItem(CHIAVE_SCELTE) || 'null'); } catch (e) { o = null; }
        if (!o || typeof o !== 'object') return false;
        if (!Object.prototype.hasOwnProperty.call(o, 'mp-fc-count') && o['mp-perbranch'] != null) {
            var flashCount = document.getElementById('mp-fc-count');
            if (flashCount) flashCount.value = o['mp-perbranch'];
        }
        campiDelBento().forEach(function (e) {
            if (!(e.id in o)) return;          /* campo nato dopo: tiene il suo default */
            if (e.type === 'checkbox') e.checked = !!o[e.id];
            else e.value = o[e.id];
        });
        return true;
    }

    function ristima() {
        if (window.MappAIPipeline && window.MappAIPipeline._reestimate) window.MappAIPipeline._reestimate();
    }

    /* ═══ montaggio ═══════════════════════════════════════════════════════ */

    function avvio() {
        if (!attivo()) return;
        montaTabellaFile();
        apriSubitoIlFinder();
        impaginaGenere();
        impagina('#setup-form .source-buttons-container', '#mn-files', 'mn-riga-fonti');
        impagina('#setup-form .mode-buttons-container', '#mn-genere-dx', 'mn-riga-genere');
        /* I due bottoni chiamano già `setMode`, quindi al cambio non serve nessun
           aggancio: basta NORMALIZZARE lo stato una volta, perché all'avvio il tema
           poteva restare nascosto (qualcuno mette `hidden` dopo il montaggio).
           La seconda chiamata differita è la rete per quel «dopo»: `setMode` è
           idempotente, quindi eseguirla due volte non costa niente. */
        sincronizzaGenere();
        setTimeout(sincronizzaGenere, 300);
        /* La combo SHIFT+CTRL+L,K,J,H cambia vista: i contenitori residui del form
           tornerebbero a vista nella estesa, spingendo giù il mega-bento. Si guarda
           la classe su <html>, che è il segnale vero (nessun evento da attendere). */
        if (window.MutationObserver) {
            new MutationObserver(function () { svuotaContenitoriResidui(); })
                .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
        }
        /* la prima passata di `disegnaTabella` avviene dentro `montaTabellaFile`,
           cioè PRIMA che la riga a due colonne esista: senza questa seconda
           chiamata la colonna unica non verrebbe mai segnalata all'avvio. */
        disegnaTabella();
        montaBento();
        /* il box giallo si riallinea quando il contesto cambia da un'altra
           superficie (console, Cabina, «Assegna classe e disciplina»).
           ⚠️ DUE eventi, non uno: `setActive` annuncia `…-class-changed` e
           `setActiveDiscipline` annuncia `…-discipline-changed`. Ascoltandone
           uno solo, «Chi» seguiva e la materia restava indietro — misurato
           cambiando classe e materia dalla console. */
        document.addEventListener('mappai-active-class-changed', riallineaContesto);
        document.addEventListener('mappai-active-discipline-changed', riallineaContesto);
        /* …e un TERZO (0093, A): creare, rinominare o eliminare una classe in
           Cabina non cambia la classe attiva, quindi i due eventi sopra tacciono
           e «Chi» restava senza la classe nuova fino al riavvio dell'app.
           `STORE.save()` di mappai-live-classes.js annuncia ogni scrittura. */
        document.addEventListener('mappai-profili-cambiati', riallineaContesto);
        /* ⚠️ DOPO `montaBento`: il preset scrive nei campi della pipeline, e
           quei campi esistono solo quando il bento li ha montati.
           Dall'11/8 i quattro box delle opzioni stanno nella vista estesa, e la
           configurazione di partenza non può più venire dalle spunte del markup
           — nessuno le vede. La dice il preset «Default», che si crea da sé, si
           applica una volta e resta modificabile da chi apre la vista estesa. */
        var restoredPreset;
        try { if (window.MappAIPipeline && MappAIPipeline.assicuraPresetDefault) restoredPreset = MappAIPipeline.assicuraPresetDefault(); } catch (e) { }
        /* …e SOPRA il preset, quello che il docente ha lasciato l'ultima volta.
           L'ordine è la regola: il preset dà la configurazione di partenza, le
           sue scelte la correggono. Poi si risincronizza, o i campi riabilitati
           dal ripristino resterebbero spenti. */
        try {
            // A used preset wins over unsaved changes left in the bento.
            if (!restoredPreset || !restoredPreset.usedForGeneration) ripristina();
            sincronizzaBento();
            memorizza();
        } catch (e) { }
        /* la landing può comparire: il mega-bento c'è. Prima di questo punto si
           vedrebbe il form storico — è il lampo che Giacomo ha segnalato (5/8).
           Le due reti nello script di boot restano: se questa riga non si
           raggiunge, la pagina compare lo stesso. */
        try { if (window.__mnBootFine) window.__mnBootFine(); } catch (e) { }

        /* la tabella si ridisegna quando le fonti cambiano: le righe si
           aggiungono costruendo HTML (non c'è una funzione di render da cui
           passare), quindi il segnale è il DOM */
        var cont = document.getElementById('sources-container');
        if (cont && window.MutationObserver) {
            new MutationObserver(disegnaTabella).observe(cont, { childList: true, subtree: true });
            cont.addEventListener('change', function () { setTimeout(disegnaTabella, 0); });
        }
        /* ⚠️ Delegato sul DOCUMENTO, non sul contenitore: la riga del testo libero
           vive nel suo box, fuori da `#sources-container`, quindi un ascolto legato
           al contenitore non sentirebbe mai quello che ci si scrive dentro — e
           l'inventario resterebbe fermo a «0 parole». */
        document.addEventListener('input', function (ev) {
            var t = ev.target;
            if (!t || !t.closest || !t.closest('.source-entry')) return;
            clearTimeout(avvio._t);
            avvio._t = setTimeout(disegnaTabella, 250);
        });
        /* il cestino della tabella toglie la fonte vera */
        document.addEventListener('click', function (ev) {
            var leggi = ev.target.closest && ev.target.closest('#mn-files .mn-leggi-fonte');
            if (leggi) return apriFonte(leggi.closest('.mn-file').dataset.src);
            var b = ev.target.closest && ev.target.closest('#mn-files .mn-togli');
            if (!b) return;
            if (window.removeSource) window.removeSource(b.getAttribute('data-src'));
            setTimeout(disegnaTabella, 0);
        });
    }

    window.MappAICostruisci = {
        avvio: avvio, disegnaTabella: disegnaTabella, montaBento: montaBento,
        sincronizzaGenere: sincronizzaGenere, aggiornaGate: aggiornaGate,
        soloFontiDiCrea: soloFontiDiCrea,
        contestoChatMateriali: contestoChatMateriali, preparaContestoChatMateriali: preparaContestoChatMateriali, leggiFonteChat: leggiFonteChat,
        generaSoloMappa: generaSoloMappa,
        /* la chiama `_applyPreset` dopo aver scritto i campi: impostare
           `.checked` da JS non scatena `change` (trappola 10), quindi senza
           questa riga un preset applicato a mano non verrebbe ricordato */
        memorizza: memorizza
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvio);
    else avvio();
}());
