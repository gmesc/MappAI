/*
 * mappai-cabina.js — CONSOLE «CABINA» (2/8/26)
 * ---------------------------------------------------------------------------
 * La console dell'entità «io e l'app». Raccoglie i quattro bottoni solo-icona
 * dell'header (Config AI · Guida · Tutorial · Profilo) — che l'audit del 31/7
 * aveva contato fra i 26 comandi senza nome accessibile — più i profili di
 * classi e allievi, i consumi e le note d'uso.
 *
 * Che cosa è MIGRATO davvero e che cosa è ancora un rimando (dirlo è metà del
 * lavoro: una console che finge di aver assorbito tutto nasconde il debito):
 *   - «Profilo insegnante» → schema VERO, le sezioni sono le stesse che apre
 *     `showTeacherProfileModal` (`MappAITeacherProfile.sezioni`): una fonte sola.
 *   - «Allievi & Classi» → due elenchi veri: un clic sulla riga attiva quel
 *     contesto, il comando in coda apre la scheda per modificarla.
 *   - «Consumi AI» → il cruscotto vero (`MappAIUsageDash.contentHtml`), con
 *     l'elenco delle mappe in testa e due tendine: classe/allievo e materia.
 *   - «Consigli di studio» e «Tutorial» → testo, scritto qui.
 *   - «Termini & Condizioni» e «Privacy» → testo, scritto qui.
 *   - «Impostazioni AI» → per ora APRE la finestra che esiste già.
 *
 * Namespace: window.MappAICabina. Caricare DOPO mappai-teacher-profile.js.
 */
(function () {
    'use strict';
    var t = function (k, f) { return window.t ? window.t(k, f) : f; };
    function MM() { return window.MappAIModal; }
    function toast(m, k) { if (window.showToast) window.showToast(m, k || 'info'); }

    /* Undici voci in colonna diventano un muro: i gruppi dicono di che cosa
       parla ciascuna (di me · dell'app · dello studio · delle regole). */
    /* ⚠️ Il primo gruppo NON ha intestazione (scelta di Giacomo, 4/8, dal
       disegno): le tre voci in cima parlano di chi sei e di chi hai, e in cima
       a una colonna vuota un'etichetta «Io» dice meno di quanto costa — le
       intestazioni servono a spezzare il muro più in basso, dove il muro c'è. */
    var VOCI = [
        { id: 'profilo', chiave: 'cb_v_profilo', testo: 'Profilo insegnante', icona: 'id-card' },
        /* Due voci, non una: sono due elenchi con colonne diverse e due gesti
           diversi («crea una classe» ≠ «crea una scheda»). Insieme obbligavano
           a scorrere una tabella per arrivare all'altra. */
        { id: 'allievi', chiave: 'cb_v_allievi', testo: 'Allievi', icona: 'user-round' },
        { id: 'classi', chiave: 'cb_v_classi_solo', testo: 'Classi', icona: 'graduation-cap' },
        { id: 'cartoncini', chiave: 'cb_v_cartoncini', testo: 'Cartoncini', icona: 'cartoncino' },
        { gruppo: 'cb_g_app', gruppoTesto: 'L’app' },
        { id: 'aspetto', chiave: 'cb_v_aspetto', testo: 'Aspetto e leggibilità', icona: 'type' },
        { id: 'ai', chiave: 'cb_v_ai', testo: 'Impostazioni AI', icona: 'bot' },
        { id: 'consumi', chiave: 'cb_v_consumi', testo: 'Consumi AI', icona: 'coins' },
        { gruppo: 'cb_g_studio', gruppoTesto: 'Imparare' },
        { id: 'consigli', chiave: 'cb_v_consigli', testo: 'Consigli di studio', icona: 'lightbulb' },
        { id: 'tutorial', chiave: 'cb_v_tutorial', testo: 'Tutorial', icona: 'book-open' },
        /* La pagina offre i percorsi del kit e rimanda alla guida illustrata online. */
        { id: 'guida-online', chiave: 'cb_v_guida', testo: 'Guida per i docenti', icona: 'book-marked' },
        { gruppo: 'cb_g_note', gruppoTesto: 'Note d’uso' },
        { id: 'termini', chiave: 'cb_v_termini', testo: 'Termini & Condizioni', icona: 'scroll-text' },
        { id: 'privacy', chiave: 'cb_v_privacy', testo: 'Privacy', icona: 'shield-check' },
        /* Sviluppo: chi fa l'app e come gli si scrive. Sono le due cose che
           finora vivevano SOLO nel cassetto insegnai — visibile a schermo solo
           sulla landing vuota, quindi irraggiungibile appena si comincia a
           lavorare (e con la veste manifesto anche prima). */
        { gruppo: 'cb_g_dev', gruppoTesto: 'Sviluppo' },
        { id: 'insegnai', chiave: 'cb_v_insegnai', testo: 'insegnai.ch', icona: 'globe' },
        /* ⚠️ La sola voce con una veste sua: è il CLONE del bottone ambra del
           cassetto (`.btn_feedback_action`), stesso comando in due posti. */
        {
            id: 'feedback', chiave: 'cb_v_feedback', testo: 'Segnalazione', icona: 'alert-triangle',
            sottoChiave: 'cb_v_feedback_sub', sottoTesto: 'Invia feedback o bug',
            classe: 'mm-nav__v--segnala'
        }
    ];
    var IDS = VOCI.filter(function (v) { return v.id; }).map(function (v) { return v.id; });
    /* «classe» era il nome della vista prima che diventasse l'elenco dei due
       generi di profilo: chi la chiama così (link vecchi, header non aggiornato)
       non deve trovarsi altrove. */
    var ALIAS = { classe: 'classi', guida: 'tutorial' };
    /* Indirizzo pubblico della guida illustrata (13 capitoli, agosto 2026),
       confermato da Giacomo il 6/9: se cambia, cambia QUI e basta. */
    var GUIDA_DOCENTI_URL = 'https://insegnai.ch/mappai/guida/';
    function _apriEsterno(url) {
        if (window.electronAPI && window.electronAPI.openExternal) window.electronAPI.openExternal(url);
        else window.open(url, '_blank', 'noopener');
    }
    /* Le due viste dei profili si aggiornano quando i dati cambiano ALTROVE:
       la scheda si modifica e si elimina dalla finestra di gestione, che di
       questa console non sa niente. Senza, la riga eliminata restava a schermo
       fino a un cmd+R (segnalato da Giacomo). */
    var VISTE_PROFILI = ['classi', 'allievi'];

    var _st = null;
    function _vuoto() {
        return {
            voce: 'profilo', profilo: null, rid: null,
            tabClassi: { ordine: { colonna: 0, verso: 1 } },
            tabAllievi: { ordine: { colonna: 0, verso: 1 } },
            ud: { stato: 'vuoto', records: [], catalogo: [], vaultDisponibile: false, storico: false, ctx: null, sel: '', fCtx: '', fMat: '', drill: null },
            err: { stato: 'vuoto', records: [], totale: 0, file: '', disco: false },
            cart: { stato: 'vuoto', organizzata: false, root: '', documenti: '' },
            mazzo: { numero: 12, lato: 'lungo', ambito: 'singolo' },
            /* la segnalazione che si sta scrivendo: sopravvive al cambio di
               categoria (che ridisegna) e al giro in un'altra vista */
            fb: { cat: 'ui', testo: '' }
        };
    }

    /* Dove finiscono i file: la risposta la sa il main (le impostazioni vivono
       in `userData`), quindi si chiede via IPC entrando nel profilo. */
    function _caricaCartelle() {
        var C = _st.cart;
        if (C.stato !== 'vuoto') return;
        var api = window.electronAPI;
        if (!api || !api.filesRootGet) { C.stato = 'nonapp'; return; }
        C.stato = 'carico';
        api.filesRootGet().then(function (st) {
            C.organizzata = !!(st && st.organized);
            C.annuale = !!st?.projectsBaseDir;
            C.root = (st && (st.rootDir || st.filesRoot)) || '';
            C.documenti = (st && st.documentsDir) || '';
            /* 0104: la struttura della beta.8 e il suo registro */
            return !C.annuale && api.strutturaStato ? api.strutturaStato() : null;
        }).then(function (rs) {
            C.riordino = (rs && rs.ok) ? rs : null;
        }).catch(function () { }).then(function () {
            C.stato = 'pronto';
            _ridisegna();
        });
    }

    /* Gli errori arrivano dal disco (IPC): si leggono entrando nella vista, non
       all'apertura della console — chi va in «Consigli di studio» non ha motivo
       di far leggere un file. */
    function _caricaErrori() {
        var E = _st.err;
        if (E.stato !== 'vuoto') return;
        E.stato = 'carico';
        var M = window.MappAIErrori;
        if (!M || !M.ultimi) { E.stato = 'pronto'; return; }
        M.ultimi(8).then(function (r) {
            E.records = (r && r.records) || [];
            E.totale = (r && r.totale) || 0;
            E.file = (r && r.file) || '';
            E.disco = !!(r && r.disco);
        }).catch(function () { }).then(function () {
            E.stato = 'pronto';
            _ridisegna();
        });
    }

    const nomeClasse = window.MappAIAccesso?.nomeClasse || (nome => nome);
    function etichettaClasse(c, classi = _classi(), formato) {
        return window.MappAIAccesso?.etichettaClasse?.(c, classi, formato) ??
            (formato ? formato(c, nomeClasse(c.name), false) : nomeClasse(c.name));
    }
    function _classi() {
        try { return (window.MappAIClasses && window.MappAIClasses.list()) || []; } catch (e) { return []; }
    }
    function _allievi() {
        try { return (window.MappAIClasses && window.MappAIClasses.students) ? window.MappAIClasses.students() : []; }
        catch (e) { return []; }
    }
    function _attiva() {
        try { return (window.MappAIClasses && window.MappAIClasses.getActive && window.MappAIClasses.getActive()) || null; }
        catch (e) { return null; }
    }
    function _allievo() {
        try {
            var CL = window.MappAIClasses;
            return (CL && CL.activeStudentName) ? CL.activeStudentName() : '';
        } catch (e) { return ''; }
    }
    function _speciale(kind, o) {
        try {
            var CL = window.MappAIClasses;
            if (kind === 'cls' && CL && CL.classSpecial) return !!CL.classSpecial(o);
            if (kind === 'stu' && CL && CL.studentSpecial) return !!CL.studentSpecial(o);
        } catch (e) { }
        return false;
    }

    /* I modali NON ancora migrati stanno sotto il motore (config AI a 9999, il
       cruscotto dei consumi a 1200, gli account classi a 9992) mentre la console
       parte da 12000: aperti DA QUI finirebbero dietro alla finestra che li ha
       chiamati — cioè invisibili. Finché non sono migrati si alzano sopra la pila.
       ⚠️ Dal 17/8 la logica NON vive più qui: è `MappAIModal.alza`, perché il
       problema non era della Cabina — ELABORA ci è inciampata allo stesso modo
       («Crea un documento → Sintesi» apriva l'hub a 9990 dietro la console) e
       una seconda copia sarebbe tornata a indovinare il numero. Il motore tiene
       la pila, quindi il motore sa a che piano mettere chi ci sale sopra. */
    function _alza(sel) {
        var MM2 = window.MappAIModal;
        if (MM2 && MM2.alza) MM2.alza(sel);
    }

    /* Quale finestra storica è aperta SOPRA la console, e come si chiude. Il
       motore tiene la sua pila e non sa niente di queste: senza questo elenco,
       ESC scavalcherebbe quella in cima. */
    function _legacySopra() {
        /* la finestra delle cartelle non ha un id: si riconosce dalla classe.
           Ha un ESC suo, ma senza questa riga lo stesso tasto chiuderebbe
           ANCHE la console sotto — due strati in un colpo. */
        var f = document.querySelector('.mappai-files-overlay');
        if (f) {
            return function () {
                var chiudi = f.querySelector('.fx-close');
                if (chiudi && chiudi.onclick) chiudi.onclick(); // rispetta il blocco durante il setup
                else f.remove();
            };
        }
        var m = document.getElementById('class-accounts-modal');
        if (m) {
            return function () {
                if (window.MappAIClasses && window.MappAIClasses.closeModal) window.MappAIClasses.closeModal();
                else m.remove();
            };
        }
        var statici = [
            ['app-guide-modal', 'closeAppGuide'],
            ['app-tutorial-modal', 'closeAppTutorial']
        ];
        for (var i = 0; i < statici.length; i++) {
            var el = document.getElementById(statici[i][0]);
            /* questi vivono nel markup e si nascondono con una classe: la
               presenza nel DOM non basta a dire che sono a schermo */
            if (!el || el.classList.contains('hidden')) continue;
            var fn = statici[i][1];
            return (function (nodo, nome) {
                return function () {
                    if (nome && typeof window[nome] === 'function') window[nome]();
                    else { nodo.classList.add('hidden'); nodo.classList.remove('flex'); }
                };
            })(el, fn);
        }
        return null;
    }

    /* ⚠️ Niente chip in testata alla Cabina (2/8). Il contesto attivo sta nel
       chip dell'header della landing, che è anche il posto da cui si cambia;
       qui era un doppione in sola lettura — e per giunta accanto alle viste
       «Allievi» e «Classi», che il contesto lo mostrano riga per riga col
       bollino e lo cambiano con un clic. */

    /* ═══════════════════════════════════════════════════════════════════════
       CONSUMI — i dati e i filtri
       Il registro NON sa di classi, allievi e materie: sa solo da quale mappa
       viene ogni chiamata. Le tre coordinate arrivano dal contesto delle mappe
       (`MappAITeach.contestoDelleMappe`), che le legge dal disco.
       ═══════════════════════════════════════════════════════════════════════ */
    function _UC() { return window.MappAIUsageCore; }

    /* ⚠️ Una riga di tabella CONCLUDE per default, come una voce di elenco:
       giusto in un picker, sbagliato in una console — sceglierla chiuderebbe la
       finestra in cui si sta lavorando. Qui una riga è sempre una SELEZIONE,
       quindi il default si rovescia una volta sola, in un posto solo. */
    function _riga(id, celle) {
        celle.id = id;
        celle.chiude = false;
        return celle;
    }

    function _caricaConsumi() {
        var U = _st.ud;
        if (U.stato !== 'vuoto') return;
        U.stato = 'carico';
        U.catalogo = [];
        U.vaultDisponibile = false;
        var UD = window.MappAIUsageDash;
        var pRec = (UD && UD.readAll) ? UD.readAll() : Promise.resolve([]);
        var api = window.electronAPI;
        var pVault = (api && api.getAllVaults)
            ? api.getAllVaults().catch(function () { return null; })
            : Promise.resolve(null);
        Promise.all([pRec, pVault]).then(function (r) {
            U.records = r[0] || [];
            U.vaultDisponibile = Array.isArray(r[1]);
            var projects = [];
            try { projects = JSON.parse(localStorage.getItem('tutor_ai_projects') || '[]'); } catch (e) { }
            // Le cartelle annuali hanno anche sede e anno nel percorso. Nei
            // filtri usare il nome della classe e la materia del progetto.
            const vault = (r[1] || []).map(v => {
                if (v?.progetto?.tipo !== 'allievo') return v;
                const p = window.MappAIClasses?.profiloProgetto?.(v.progetto);
                return { ...v, studentDir: p?.nickname || '', profiloId: p?.profiloId || v.progetto.profiloId };
            });
            U.catalogo = _UC().vaultProjects(U.records, vault, projects);
            const dati = new Map(vault.filter(v => v?.progetto?.tipo === 'classe')
                .map(v => ['vault:' + v.fullPath, v.progetto]));
            U.ctx = { byKey: {}, classi: [], materie: [], allievi: [] };
            U.catalogo.forEach(function (p) {
                const progetto = dati.get(p.key);
                if (progetto) {
                    p.classe = progetto.classe || p.classe;
                    p.materia = progetto.materia || p.materia;
                }
                U.ctx.byKey[p.key] = p;
                [['classe', 'classi'], ['materia', 'materie'], ['allievo', 'allievi']].forEach(function (c) {
                    if (p[c[0]] && U.ctx[c[1]].indexOf(p[c[0]]) < 0) U.ctx[c[1]].push(p[c[0]]);
                });
            });
        }).catch(function () {
            U.ctx = { byKey: {}, classi: [], materie: [], allievi: [] };
        }).then(function () {
            U.stato = 'pronto';
            _ridisegna();
        });
    }


    /* `conSel` false = i record che alimentano l'ELENCO delle mappe: le due
       tendine restringono l'elenco, la riga scelta restringe il cruscotto. */
    function _progettiConsumi(conSel) {
        var U = _st.ud;
        return U.catalogo.filter(function (c) {
            if (!U.storico && !c.nelVault) return false;
            if (conSel && U.sel && c.key !== U.sel) return false;
            if (U.fCtx) {
                if (U.fCtx.indexOf('cls:') === 0 && c.classe !== U.fCtx.slice(4)) return false;
                if (U.fCtx.indexOf('all:') === 0 && (c.profiloId || c.allievo) !== U.fCtx.slice(4)) return false;
            }
            if (U.fMat && c.materia !== U.fMat) return false;
            return true;
        });
    }
    function _recordFiltrati(conSel) {
        return _progettiConsumi(conSel).reduce(function (out, p) { return out.concat(p.records); }, []);
    }

    /* Le tendine elencano i PROFILI (è la domanda del docente: «quanto ho speso
       per la 2A?»), più i nomi che il disco conosce ma il profilo no — senza,
       una mappa in una cartella di classe cancellata non sarebbe raggiungibile. */
    function _opzioniContesto() {
        var ctx = _st.ud.ctx || { classi: [], allievi: [] };
        var out = [{ valore: '', etichetta: t('cb_ud_tutti', '— tutte le classi e gli allievi —') }];
        const classi = _classi();
        // Il filtro consumi raggruppa per nome salvato. Se comprende più
        // classi non attribuire il totale alla sede della prima.
        const gruppi = new Map();
        for (const c of classi) {
            if (!c.name) continue;
            if (!gruppi.has(c.name)) gruppi.set(c.name, []);
            gruppi.get(c.name).push(c);
        }
        for (const nome of ctx.classi || []) if (!gruppi.has(nome)) gruppi.set(nome, []);
        const opzioni = Array.from(gruppi, ([name, gruppo]) => gruppo.length === 1 ? gruppo[0] : { name });
        function descrivi(c, nome, ambigua) {
            const n = gruppi.get(c.name).length;
            if (n > 1) return nome + ' · ' + t('cb_ud_classi_omonime', '{n} classi').replace('{n}', n);
            if (!ambigua) return nome;
            return n ? classeSedeAnno(c, nome) : nome + ' · ' + t('cb_ud_senza_profilo', 'Senza profilo');
        }
        for (const c of opzioni) {
            out.push({ valore: 'cls:' + c.name, etichetta: etichettaClasse(c, opzioni, descrivi) });
        }
        const nomi = new Map();
        for (const p of _allievi()) {
            if (!p?.nickname || !p.profiloId) continue;
            if (!nomi.has(p.nickname)) nomi.set(p.nickname, []);
            nomi.get(p.nickname).push(p);
        }
        for (const [nome, gruppo] of nomi) {
            gruppo.forEach((p, i) => {
                const classe = classi.find(c => c.id === p.classId);
                const dettaglio = classe ? etichettaClasse(classe) : nomeClasse(p.classeManuale || '');
                const etichetta = gruppo.length === 1 ? nome : [nome, dettaglio, i + 1].filter(Boolean).join(' · ');
                out.push({ valore: 'all:' + p.profiloId, etichetta });
            });
        }
        for (const nome of ctx.allievi || []) {
            if (!nomi.has(nome)) out.push({ valore: 'all:' + nome, etichetta: nome });
        }
        return out;
    }
    function _opzioniMateria() {
        var ctx = _st.ud.ctx || { materie: [] };
        var out = [{ valore: '', etichetta: t('cb_ud_mat_tutte', '— tutte le materie —') }];
        var visti = {};
        var prof = [];
        try { prof = (window.MappAITeacherProfile && window.MappAITeacherProfile.disciplineList()) || []; } catch (e) { }
        prof.concat(ctx.materie || []).forEach(function (n) {
            if (n && !visti[n]) { visti[n] = 1; out.push({ valore: n, etichetta: n }); }
        });
        return out;
    }

    function _tabellaMappe() {
        const dash = window.MappAIUsageDash;
        const intestazioni = dash.misure();
        const righe = [_riga('udp:', [
            t('cb_totale_progetti', 'Totale di tutti i progetti'),
            ...dash.riepilogo(_recordFiltrati(false))
        ])];
        righe[0].fissa = true;
        for (const p of _progettiConsumi(false)) {
            const nome = p.label + (p.nelVault ? '' : ' · ' + t('cb_ud_storico_tag', 'Storico non associato al vault'));
            righe.push(_riga('udp:' + p.key, [nome, ...dash.riepilogo(p.records)]));
        }
        return {
            id: 'ud-mappe', collassabile: true, ridimensionabile: false,
            titolo: _st.ud.sel ? t('cb_progetto', 'Progetto') + ': ' + _etichettaSelezione() : t('cb_progetti', 'Progetti'),
            colonne: [t('cb_progetto', 'Progetto'), ...intestazioni].map(etichetta => ({etichetta, ordinabile: false})),
            righe
        };
    }

    function montaProgettiConsumi(area) {
        const tab = area.querySelector('[data-sez="ud-mappe"]');
        if (!tab) return;
        const doc = tab.ownerDocument;
        const filtri = area.querySelector('.mm-filtri');
        tab.prepend(filtri);
        const azioni = doc.createElement('div');
        azioni.className = 'cb-ud-azioni';
        azioni.append(...filtri.querySelectorAll('button[data-azione]'));
        filtri.append(azioni);
        const tasso = filtri.querySelector('[data-campo="ud-tasso"]');
        tasso.step = '0.01';
        const wrap = tab.querySelector('.mm-tab-wrap');
        wrap.scrollTop = _st.ud.scrollY || 0;
        wrap.scrollLeft = _st.ud.scrollX || 0;
        for (const riga of tab.querySelectorAll('tr[data-azione]')) {
            const key = riga.dataset.azione.slice(4);
            const p = _st.ud.ctx.byKey[key];
            const cella = riga.cells[0];
            const radio = doc.createElement('input');
            radio.type = 'radio';
            radio.name = 'cb-ud-progetto';
            radio.value = key;
            radio.checked = key === _st.ud.sel;
            const label = doc.createElement('label');
            label.append(radio, cella.textContent);
            if (p) label.title = [p.label, p.allievo || nomeClasse(p.classe), p.materia,
                p.created && new Date(p.created).toLocaleDateString()].filter(Boolean).join(' · ');
            cella.replaceChildren(label);
            riga.removeAttribute('role');
            riga.removeAttribute('tabindex');
            // Il radio usa il gestore della riga anche quando si seleziona con le frecce.
            label.addEventListener('click', e => e.stopPropagation());
            radio.addEventListener('change', () => riga.click());
        }
    }

    /* Il cruscotto lo disegna la dashboard: è lo stesso che apre il bottone
       della landing. Due copie diverse degli stessi numeri divergono al primo
       ritocco, quindi qui si riempie soltanto la tela. */
    var _consumiResize = null;
    function _fermaMisuraConsumi() {
        if (_consumiResize) _consumiResize.disconnect();
        _consumiResize = null;
    }
    function _limitaListaConsumi(box) {
        var wrap = box.querySelector('[data-sez="ud-mappe"] .mm-tab-wrap');
        var table = wrap && wrap.querySelector('table');
        if (!table) return;
        function misura() {
            // Intestazione, riepilogo e fino a sei progetti: dimensioni non scalate dallo zoom.
            var scala = table.getBoundingClientRect().width / table.offsetWidth;
            if (!scala) return;
            var altezza = table.tHead ? table.tHead.getBoundingClientRect().height / scala : 0;
            wrap.style.setProperty('--cb-consumi-testa', altezza + 'px');
            Array.from(table.tBodies[0].rows).slice(0, 7).forEach(function (r) { altezza += r.getBoundingClientRect().height / scala; });
            if (altezza) wrap.style.setProperty('--cb-consumi-lista', altezza + 'px');
        }
        misura();
        _consumiResize = new ResizeObserver(misura);
        _consumiResize.observe(table);
    }
    function vaiDallaCabina(box, apri) {
        if (_profiloSporco()) {
            toast(t('cb_salva_prima', 'Salva prima le modifiche del profilo insegnante.'), 'info');
            return;
        }
        box.querySelector('.mm-close').click();
        apri();
    }

    async function progettiRecenti(box, sezione, tipo, destinatario) {
        if (!window.electronAPI?.getAllVaults || !window.MappAITeach?.openConsole) return;
        const doc = box.ownerDocument;
        const titolo = doc.createElement('h3');
        titolo.textContent = t('cb_progetti_recenti', 'Progetti recenti');
        const elenco = doc.createElement('div');
        elenco.className = 'cb-recenti';
        sezione.append(titolo, elenco);
        try {
            const inventario = await window.electronAPI.getAllVaults();
            if (!box.isConnected) return;
            const recenti = inventario.filter(v => v.fullPath && destinatario && v.progetto?.tipo === tipo &&
                (tipo === 'allievo' ? window.MappAIClasses.profiloProgetto(v.progetto)?.profiloId : v.progetto.destinatario) === destinatario)
                .sort((a,b) => b.mtime - a.mtime).slice(0, 4);
            if (!recenti.length) elenco.textContent = tipo === 'allievo'
                ? t('cb_no_progetti_allievo', 'Nessun progetto per questo allievo.')
                : t('lt_no_projects_class', 'Nessun progetto per questa classe.');
            const icone = await Promise.all(recenti.map(async v => {
                const materialiChat = v.extractionMode === 'materiali-chat'
                    ? await window.MappAIIconeMaterialiChat?.leggiProgetto(window.electronAPI, v) : null;
                return window.MappAITeach.iconaProgetto({ v, type: v.extractionMode, dossier: v.dossier, materialiChat });
            }));
            if (!elenco.isConnected) return;
            for (const [indice, v] of recenti.entries()) {
                const apri = doc.createElement('button');
                apri.type = 'button';
                apri.className = 'mm-btn';
                const materia = doc.createElement('span');
                materia.className = 'cb-chip';
                materia.textContent = v.progetto.materia;
                apri.innerHTML = MM().icona(icone[indice]);
                const nome = doc.createElement('span');
                nome.className = 'cb-recente-nome';
                nome.textContent = v.progetto.titolo;
                apri.append(nome);
                if (v.progetto.materia) apri.append(materia);
                apri.addEventListener('click', () => vaiDallaCabina(box,
                    () => window.MappAITeach.openConsole('path:' + v.fullPath)));
                elenco.append(apri);
            }
            window.safeCreateIcons?.();
        } catch (e) {
            elenco.textContent = t('cb_recenti_errore', 'Elenco dei progetti non disponibile.');
        }
    }

    function menuMaterie(contenitore, classe, modifica) {
        const doc = contenitore.ownerDocument;
        const classi = window.MappAIClasses;
        const assegnate = classi.disciplinesOf(classe);
        const materie = new Set([...(window.MappAITeacherProfile?.disciplineList?.() || []), ...assegnate]);
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'mm-btn';
        b.textContent = t('cb_c_materie', 'Materie');
        contenitore.append(b);
        if (!materie.size) {
            b.addEventListener('click', () => modifica.click());
            return;
        }
        const menu = doc.createElement('div');
        menu.id = 'cb-scelta-materie';
        menu.className = 'mm-pdf-menu';
        menu.popover = 'auto';
        menu.setAttribute('role', 'dialog');
        menu.setAttribute('aria-label', b.textContent);
        b.setAttribute('popovertarget', menu.id);
        b.setAttribute('aria-haspopup','dialog');
        b.setAttribute('aria-expanded','false');
        menu.addEventListener('beforetoggle', e => b.setAttribute('aria-expanded',String(e.newState === 'open')));
        const icona = doc.createElement('i');
        icona.dataset.lucide = 'chevron-down';
        b.append(icona);
        for (const nome of materie) {
            const label = doc.createElement('label');
            label.className = 'mm-menu-voce';
            const campo = doc.createElement('input');
            campo.type = 'checkbox';
            campo.checked = assegnate.includes(nome);
            campo.value = nome;
            campo.autofocus = !menu.childElementCount;
            label.append(campo, nome);
            menu.append(label);
        }
        menu.addEventListener('change', e => {
            if (classi.illeggibile || classi.getActive()?.id !== classe.id) {
                e.target.checked = !e.target.checked;
                toast(t('cls_save_ko','Classi non salvate su disco.'), 'error');
                return;
            }
            classe.disciplines = Array.from(menu.querySelectorAll('input:checked'), campo => campo.value);
            if (!classe.disciplines.includes(classi.activeDiscipline())) classi.setActiveDiscipline(classe.disciplines[0] || '');
            // save notifica il cambio dei profili e ricostruisce tabella, chip e menu.
            classi.save();
            const nuovo = doc.getElementById(menu.id);
            if (nuovo && nuovo !== menu) {
                nuovo.showPopover({source: doc.querySelector('[popovertarget="cb-scelta-materie"]')});
                Array.from(nuovo.querySelectorAll('input')).find(campo => campo.value === e.target.value)?.focus();
            }
        });
        contenitore.append(menu);
    }

    // Mantiene i controlli del motore (azioni, focus, ordinamento e scorciatoie).
    function montaPagina(box) {
        const area = box.querySelector?.('.mm-console__area');
        if (!area?.ownerDocument || area.querySelector('.cb-heading')) return;
        const doc = area.ownerDocument;
        const voce = box.querySelector('.mm-nav__v.is-attiva');
        if (!voce) return;
        box.classList.add('cb-kit');
        box.dataset.pagina = _st.voce;
        voce.setAttribute('aria-current', 'page');
        const testa = doc.createElement('div');
        testa.className = 'cb-heading';
        const titolo = doc.createElement('h1');
        titolo.textContent = voce.querySelector('.mm-nav__t').textContent;
        titolo.title = titolo.textContent;
        testa.append(titolo);
        area.prepend(testa);
        const maniglia = box.querySelector('[data-nav-toggle]');
        maniglia?.addEventListener('click', () => { _st.navChiusa = !box.classList.contains('is-nav-chiusa'); });
        if (_st.voce === 'profilo') {
            const materie = area.querySelector('[data-sez="pr-materie"]');
            const nota = materie?.querySelector('.mm-hint');
            const comandi = materie?.querySelector('.mm-sez__azioni');
            if (nota && comandi) {
                const testo = nota.textContent;
                const titolo = materie.querySelector('.mm-sez__t').textContent;
                const aiuto = doc.createElement('button');
                aiuto.type = 'button';
                aiuto.className = 'cb-aiuto-materie';
                aiuto.title = t('cb_materie_aiuto', 'Aiuto sulle materie del profilo');
                aiuto.setAttribute('aria-label', aiuto.title);
                aiuto.setAttribute('aria-haspopup', 'dialog');
                aiuto.innerHTML = '<i data-lucide="circle-help" aria-hidden="true"></i>';
                aiuto.addEventListener('click', async () => {
                    await MM().avviso({ titolo, testo, icona: 'circle-help' });
                    aiuto.focus();
                });
                comandi.append(aiuto);
                nota.remove();
            }
        }
        if (_st.voce === 'aspetto') {
            const esempio = doc.createElement('p');
            esempio.className = 'mm-testo cb-frase';
            esempio.textContent = t('cb_frase_font', 'Il passaggio di stato dell’acqua può essere osservato anche a temperatura ambiente.');
            area.querySelector('[data-sez="cb-testo-lingue"] .mm-sez__c')?.append(esempio);
            for (const b of area.querySelectorAll('[data-sez="fn-elenco"] .mm-voce')) {
                const note = b.querySelector('.mm-voce__s')?.textContent;
                if (note) b.title = note;
            }
        }
        for (const nome of area.querySelectorAll(':is([data-sez="fn-elenco"],[data-sez="fb-cat"]) .mm-voce__n')) {
            nome.dataset.misura = nome.textContent;
        }
        if (_st.voce === 'cartoncini') {
            montaMazzo(box, area);
        }
        if (_st.voce === 'consumi') montaProgettiConsumi(area);
        if (!VISTE_PROFILI.includes(_st.voce)) return;
        const allievi = _st.voce === 'allievi';
        const tab = area.querySelector('[data-sez="tb-' + _st.voce + '"]');
        const nuovo = area.querySelector(allievi ? '[data-azione="nuovo-allievo"]' : '[data-azione="nuova-classe"]');
        const comando = area.querySelector(allievi ? '[data-azione="colonne-allievi"]' : '[data-azione="anno-archivio"]');
        if (nuovo) testa.append(nuovo);
        if (comando) tab.prepend(comando);
        if (allievi) {
            tab.classList.toggle('cb-estesa', !!_st.dettagliAllievi);
            comando?.setAttribute('aria-expanded', String(!!_st.dettagliAllievi));
        }
        const scorre = tab.querySelector('.mm-tab-wrap');
        scorre.tabIndex = 0;
        scorre.setAttribute('role', 'region');
        scorre.setAttribute('aria-label', allievi ? t('cb_tb_allievi', 'Profili allievi') : titolo.textContent);
        for (const riga of tab.querySelectorAll('tbody tr[data-azione]')) {
            const nome = riga.cells[0];
            const sede = riga.cells[allievi ? 3 : 4];
            const scelta = doc.createElement('button');
            scelta.type = 'button';
            scelta.textContent = nome.textContent;
            scelta.className = 'cb-scelta';
            scelta.setAttribute('aria-pressed', String(!!nome.querySelector('.mm-bollino--attivo')));
            if (sede.textContent !== '—') scelta.setAttribute('aria-description', sede.textContent);
            scelta.dataset.azione = riga.dataset.azione;
            riga.removeAttribute('tabindex');
            riga.removeAttribute('role');
            nome.replaceChildren(scelta);
            if (sede.textContent !== '—') {
                const chip = doc.createElement('span');
                chip.className = 'cb-chip';
                chip.textContent = sede.textContent;
                sede.replaceChildren(chip);
            }
        }
        const dettaglio = area.querySelector('[data-sez="cb-attiva"]');
        if (dettaglio) {
            tab.after(dettaglio.parentElement);
            const modifica = dettaglio.querySelector('.mm-rimando');
            modifica.title = modifica.textContent;
            modifica.setAttribute('aria-label', modifica.textContent);
            modifica.innerHTML = '<i data-lucide="pencil" aria-hidden="true"></i>';
            if (allievi) {
                window.safeCreateIcons?.();
                progettiRecenti(box, dettaglio, 'allievo', window.MappAIClasses.activeStudentId?.());
                return;
            }
            const materie = doc.createElement('div');
            materie.className = 'cb-materie';
            menuMaterie(materie, _attiva(), modifica);
            for (const nome of window.MappAIClasses.disciplinesOf(_attiva())) {
                const chip = doc.createElement('span');
                chip.className = 'cb-chip';
                chip.textContent = nome;
                materie.append(chip);
            }
            dettaglio.querySelector('.mm-sez__c').prepend(materie);
            window.safeCreateIcons?.();
            progettiRecenti(box, dettaglio, 'classe', _attiva().id);
        }
    }

    function _riempiTela(box) {
        _fermaMisuraConsumi();
        if (!box) return;
        montaPagina(box);
        if (_st.voce === 'profilo') {
            const cartelle = box.querySelector?.('[data-piega="pr-cartelle"]');
            cartelle?.addEventListener('click', () => { _st.cartAperta = cartelle.getAttribute('aria-expanded') === 'false'; });
            box.querySelectorAll?.('[data-azione="pr-modifica-nome"], [data-azione="pr-modifica-materie"]').forEach(b => {
                b.setAttribute('aria-label', b.textContent);
                b.title = b.textContent;
                b.innerHTML = '<i data-lucide="pencil" aria-hidden="true"></i>';
            });
            const materia = box.querySelector?.('[data-campo="pr-materia"]');
            materia?.addEventListener('keydown', e => {
                if (e.key !== 'Enter' || e.isComposing) return;
                e.preventDefault();
                box.querySelector('[data-azione="pr-aggiungi-materia"]').click();
            });
            if (window.safeCreateIcons) window.safeCreateIcons();
        }
        const campiMenu = {
            aspetto: '[data-sez="cb-testo-lingue"] select[data-campo]',
            cartoncini: '[data-sez="cb-mazzo"] select[data-campo]',
            consumi: 'select[data-campo^="ud-"]'
        }[_st.voce];
        if (campiMenu && window.MappAIDocEditor) {
            const editor = window.MappAIDocEditor;
            editor.assicuraStili();
            box.querySelectorAll(campiMenu).forEach(select => {
                editor.menuDaSelect(select, { id: 'cabina-' + select.dataset.campo });
            });
        }
        if (_st.voce === 'cartoncini') {
            var nota = box.querySelector('[data-sez="cb-mazzo-intro"] .mm-sez__esito');
            if (nota) {
                var parti = nota.textContent.split('**');
                if (parti.length > 1) nota.replaceChildren(...parti.map(function (testo, i) {
                    if (i % 2 === 0) return testo;
                    var enfasi = nota.ownerDocument.createElement('strong');
                    enfasi.textContent = testo;
                    return enfasi;
                }));
            }
            aggiornaFacceCartoncino(box);
            return;
        }
        if (_st.voce === 'ai') {
            var hAi = box.querySelector('[data-tela="ai"]');
            if (hAi) _portaAi(hAi);
            return;
        }
        if (_st.voce !== 'consumi') return;
        var host = box.querySelector('[data-tela="ud"]');
        if (!host) return;
        _limitaListaConsumi(box);
        var UD = window.MappAIUsageDash;
        if (!UD || !UD.contentHtml) {
            host.textContent = t('cb_ud_no_dash', 'Il cruscotto dei consumi non è caricato.');
            return;
        }
        host.innerHTML = UD.contentHtml(_recordFiltrati(true), { drillCat: _st.ud.drill, registro: _st.ud.records });
        UD.wireContent(host, function (cat) {
            _st.ud.drill = cat;
            const nuova = _ridisegna();
            nuova?.querySelector('#ud-drill-back, #ud-chart-cat button[data-donut-slice]')?.focus({preventScroll:true});
        });
        if (window.safeCreateIcons) window.safeCreateIcons();
    }

    /* ═══════════════════════════════════════════════════════════════════════
       LE VISTE
       ═══════════════════════════════════════════════════════════════════════ */

    /* Le voci arrivano dal dizionario dei metodi di studio: sono le stesse che
       il modale storico mostra, lette dalle stesse chiavi — la fonte è una.
       L'emoji in testa al titolo sparisce: nella console il titolo di sezione
       è testo, e le icone in MappAI le disegna Lucide. */
    var CONSIGLI = ['sr', 'ar', 'feynman', 'interleaving', 'elaboration', 'local_files'];
    function _senzaEmoji(s) {
        return String(s || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
    }
    function _vistaConsigli(s) {
        s.area = 'due';
        s.sezioni.push({
            id: 'cs-intro', nuda: true, largo: true,
            testo: t('study_intro', 'MappAI non è solo un generatore di schemi: è un ambiente di apprendimento attivo. La mappa generata dall’AI è il tuo punto di partenza — il vero studio inizia quando la personalizzi.')
        });
        CONSIGLI.forEach(function (k) {
            var tit = t('study_' + k + '_title', '');
            var des = t('study_' + k + '_desc', '');
            if (!tit && !des) return;
            s.sezioni.push({ id: 'cs-' + k, titolo: _senzaEmoji(tit), testo: des });
        });
        s.sezioni.push({
            id: 'cs-fine', nuda: true, largo: true,
            testo: t('study_footer', ''),
            azioni: [{ id: 'apri-consigli', etichetta: t('cb_cs_ascolta', 'Apri con la lettura ad alta voce'), icona: 'volume-2', chiude: false }]
        });
        s.nota = t('cb_cs_nota', 'Sono i metodi che le funzioni di studio dell’app mettono in pratica: flashcard a intervalli, richiamo attivo, quiz, cloze.');
        return s;
    }

    /* Il tutorial non racconta i bottoni: racconta una PROGRESSIONE. La mappa
       che l'AI genera non è il materiale da studiare — è il modello con cui
       l'allievo confronta la propria. Quindi si comincia con schede corte e
       mappe piccole, e si sale solo quando costruire è diventato facile. */
    var PASSI = [
        {
            id: 'p1', chiave: 'cb_tu_p1',
            titolo: 'Passo 1 — una scheda corta, una mappa piccola',
            testo: 'Parti da 200-400 parole su un solo tema e imposta «Genera fino a» su L2: escono 8-12 nodi. È il formato in cui l’allievo riesce a tenere tutta la mappa in testa, e in cui un errore si vede. Una scheda lunga alla prima prova produce una mappa che nessuno finisce di leggere.'
        },
        {
            id: 'p2', chiave: 'cb_tu_p2',
            titolo: 'Passo 2 — la mappa la costruisce l’allievo',
            testo: 'Con la stessa scheda, stampa il Foglio dei nodi con i soli titoli, oppure apri la Mappa LIVE: gli allievi costruiscono, e la mappa dell’AI si mostra alla fine come confronto. È qui che si impara: costruire vale più che studiare una mappa già fatta.'
        },
        {
            id: 'p3', chiave: 'cb_tu_p3',
            titolo: 'Passo 3 — due schede sullo stesso tema',
            testo: 'Aggiungi una seconda fonte e sali a L3. Compaiono i primi legami trasversali, e con essi la domanda che conta: che cosa dice una fonte che l’altra non dice? Le parole-legame sugli archi diventano materia di discussione.'
        },
        {
            id: 'p4', chiave: 'cb_tu_p4',
            titolo: 'Passo 4 — il capitolo intero',
            testo: 'Testo denso, L3-L4, e «Genera materiali» che produce in un colpo quiz, flashcard, foglio dei nodi e sintesi nella cartella della classe. A questo punto la classe sa già costruire: il materiale serve ad allenare, non a spiegare.'
        }
    ];
    /* Sei casi d'uso, uno per prodotto: la situazione del docente, il gesto in
       MappAI, che cosa ricevono gli allievi. Ogni frase è verificata sull'app. */
    var CASI = [
        { id: 'uc1', chiave: 'cb_tu_uc1', titolo: 'Ripasso prima della verifica',
          testo: 'Dalla scheda del capitolo genera la mappa a L3 e premi «Genera materiali»: quiz a scelta multipla e flashcard finiscono nella cartella della classe. In classe, venti minuti di flashcard a coppie, poi il quiz via QR («Studio attivo live»): il registro dei risultati ti dice su quali rami tornare.' },
        { id: 'uc2', chiave: 'cb_tu_uc2', titolo: 'L’allievo con DSA legge con la voce',
          testo: 'Genera la sintesi e registrale la voce naturale dall’editor di ELABORA: in INSEGNA compare «Sintesi con voce», da consegnare via QR o come file. Con il contesto dell’allievo attivo il testo è tarato sul suo registro; da Cabina › Aspetto e leggibilità scegli un carattere ad alta leggibilità per tutta l’app.' },
        { id: 'uc3', chiave: 'cb_tu_uc3', titolo: 'La mappa si costruisce sul banco',
          testo: 'Stampa il Foglio dei nodi con i soli titoli e ritaglia le card: i gruppi costruiscono la mappa sul banco, poi «Proietta» da INSEGNA mostra quella dell’AI per il confronto. Le differenze sono la lezione: perché questo nodo sta qui e non lì?' },
        { id: 'uc4', chiave: 'cb_tu_uc4', titolo: 'Dalla fotografia del libro',
          testo: 'Fotografa la pagina del manuale o la lavagna a fine ora e caricala con «Documenti»: l’AI la legge e ne fa la scheda, che correggi prima di generare. Da lì nascono mappa e materiali come da un PDF.' },
        { id: 'uc5', chiave: 'cb_tu_uc5', titolo: 'Domande aperte, un angolo al giorno',
          testo: 'Con «Più set per angolo» ottieni un foglio di domande aperte per ogni taglio: «Causa» come compito di oggi, «Confronto» domani, «Applicazione» per la verifica. Ogni foglio porta in coda le tracce di correzione per te; la copia per gli allievi esce da «Stampa → Senza tracce».' },
        { id: 'uc6', chiave: 'cb_tu_uc6', titolo: 'Stessa scheda, due classi diverse',
          testo: 'Genera una volta con la classe a registro semplice e una con quella a registro ricco: i fatti restano gli stessi, cambiano frasi ed esempi, e i materiali finiscono ognuno nella cartella della sua classe. «Fai una copia» in ELABORA ti dà varianti della stessa verifica per due gruppi.' }
    ];
    const percorsiGuida = [
        ['build', 'Preparare un materiale', 'Scegli una fonte e prepara le domande.', 'Apri Crea'],
        ['elabora', 'Modificare il foglio della classe', 'Apri un progetto della classe e modifica uno dei materiali disponibili.', 'Apri Elabora'],
        ['teach', 'Raccogliere le risposte', 'Apri il quiz con cartoncini e confronta le risposte dopo ogni giro.', 'Apri Insegna']
    ];

    function schedeGuida() {
        return percorsiGuida.map(([modo, titolo, testo, comando]) => ({
            id: 'guida-' + modo, titolo: t('cb_guida_' + modo, titolo), testo: t('cb_guida_' + modo + '_d', testo),
            azioni: [{id: 'percorso:' + modo, etichetta: t('cb_guida_' + modo + '_apri', comando), icona: 'arrow-up-right', chiude: false}]
        }));
    }

    function _vistaTutorial(s) {
        s.area = 'due';
        s.sezioni.push({
            id: 'tu-intro', nuda: true, largo: true,
            testo: t('cb_tu_intro', 'Una progressione in quattro passi per allenare la costruzione di mappe. Si comincia da schede corte e mappe con pochi nodi e si sale verso contenuti più densi: la difficoltà cresce quando costruire è diventato facile, non prima.')
        });
        PASSI.forEach(function (p) {
            s.sezioni.push({ id: 'tu-' + p.id, titolo: t(p.chiave + '_t', p.titolo), testo: t(p.chiave + '_d', p.testo) });
        });
        s.sezioni.push({
            id: 'tu-tara', titolo: t('cb_tu_tara_t', 'Le due leve che cambiano tutto'), largo: true,
            testo: t('cb_tu_tara_d', 'La prima è il contesto attivo: con una classe o un allievo selezionato l’AI adatta registro, lunghezza delle frasi ed esempi, senza toccare i fatti. La seconda è «Genera fino a», che decide quanti livelli finiscono nei DATI — diverso da «Mostra fino a», che nasconde e basta: una mappa generata a L5 resta a L5 dentro quiz e materiali anche se sul canvas ne vedi tre.'),
            azioni: [
                { id: 'apri-guida', etichetta: t('cb_tu_guida', 'Come usare MappAI'), icona: 'help-circle', chiude: false },
                { id: 'vai-consumi', etichetta: t('cb_tu_costi', 'Quanto costa'), icona: 'coins', chiude: false }
            ]
        });
        s.sezioni.push({
            id: 'tu-casi', nuda: true, largo: true,
            testo: t('cb_tu_uc_intro', 'In classe — sei casi d’uso, uno per prodotto. Ognuno parte da una situazione vera e dice il gesto in MappAI e che cosa ricevono gli allievi.')
        });
        CASI.forEach(function (c) {
            s.sezioni.push({ id: 'tu-' + c.id, titolo: t(c.chiave + '_t', c.titolo), testo: t(c.chiave + '_d', c.testo) });
        });
        s.sezioni.push(...schedeGuida());
        s.nota = t('cb_tu_nota', 'Ogni passo si prova con la stessa fonte: cambiano la profondità e chi disegna la mappa, non l’argomento.');
        return s;
    }

    /* Note d'uso. Il testo dice quello che il codice fa davvero — che cosa esce
       dal computer e che cosa no — perché è l'unica versione che si può
       verificare. Non sostituisce il testo legale pubblicato dall'autore. */
    function _vistaTermini(s) {
        s.area = 'due';
        s.sezioni.push({
            id: 'tc-cosa', titolo: t('cb_tc_cosa_t', 'Che cos’è MappAI'), largo: true,
            testo: t('cb_tc_cosa_d', 'Uno strumento di lavoro per chi insegna: genera mappe e materiali a partire da fonti che scegli tu, e li scrive sul tuo computer. Non è un registro, non è una piattaforma didattica e non ospita nulla in rete per conto tuo.')
        });
        s.sezioni.push({
            id: 'tc-ai', titolo: t('cb_tc_ai_t', 'I contenuti li scrive un modello'),
            testo: t('cb_tc_ai_d', 'Mappe, quiz, sintesi e risposte del tutor arrivano da un modello linguistico: possono contenere errori, omissioni e semplificazioni sbagliate anche quando la fonte è corretta. Ogni materiale va riletto prima di darlo alla classe. La responsabilità di quello che consegni resta di chi insegna.')
        });
        s.sezioni.push({
            id: 'tc-chiavi', titolo: t('cb_tc_chiavi_t', 'Chiave AI e costi'),
            testo: t('cb_tc_chiavi_d', 'La chiave API è tua e resta sul tuo computer: le chiamate le paghi al provider che hai scelto, secondo le sue tariffe. MappAI misura token e costo stimato in «Consumi AI», ma non fattura, non rivende e non fa da intermediario.')
        });
        s.sezioni.push({
            id: 'tc-classe', titolo: t('cb_tc_classe_t', 'Uso con gli allievi'),
            testo: t('cb_tc_classe_d', 'Mappa LIVE, attività LIVE e Chiedi e Rispondi aprono un server sul tuo computer a cui i dispositivi si collegano via Wi-Fi. Chi somministra l’attività risponde dei dati che raccoglie e delle regole del proprio istituto: prima di usarle con minori, verifica cosa prevede la tua scuola.')
        });
        s.sezioni.push({
            id: 'tc-fonti', titolo: t('cb_tc_fonti_t', 'Le fonti che carichi'),
            testo: t('cb_tc_fonti_d', 'Carichi tu i PDF, i link e i testi: assicurati di averne il diritto. I materiali generati ne sono una rielaborazione e ne seguono i vincoli — un capitolo sotto copyright non diventa libero perché ci hai fatto una mappa.')
        });
        s.nota = t('cb_note_nota', 'Sintesi informativa, non un contratto. Per le condizioni complete: insegnai.ch — giacomo@insegnai.ch');
        return s;
    }

    function _vistaPrivacy(s) {
        s.area = 'due';
        s.sezioni.push({
            id: 'pv-dove', titolo: t('cb_pv_dove_t', 'Dove vivono i dati'), largo: true,
            testo: t('cb_pv_dove_d', 'Sul tuo computer, in cartelle che puoi aprire dal Finder: mappe e vault, materiali, sessioni delle attività, profili di classi e allievi, registro dei consumi. Non c’è un account MappAI e non c’è sincronizzazione. L’unico server di MappAI serve alle attività via QR in modalità «Internet» (live.insegnai.ch, presso Infomaniak): fa passare la sessione e non la conserva.')
        });
        s.sezioni.push({
            id: 'pv-esce', titolo: t('cb_pv_esce_t', 'Che cosa esce dal computer'),
            testo: t('cb_pv_esce_d', 'Solo quello che mandi a generare: il testo delle fonti che hai caricato e le istruzioni del prompt, verso il provider AI attivo (Google Gemini, oppure Infomaniak che tiene i dati in Svizzera). Nient’altro parte da solo.')
        });
        s.sezioni.push({
            id: 'pv-allievi', titolo: t('cb_pv_allievi_t', 'I profili degli allievi'),
            testo: t('cb_pv_allievi_d', 'Quando la taratura è attiva, nel prompt entrano età, grado, sistema scolastico e le note che hai scritto nella scheda (per una classe: grado, disciplina, registro e note). Il NOME dell’allievo non entra mai. Le note servono a cambiare come l’AI scrive: scrivici i bisogni linguistici, non le diagnosi.')
        });
        s.sezioni.push({
            id: 'pv-lan', titolo: t('cb_pv_lan_t', 'Le attività in classe'),
            testo: t('cb_pv_lan_d', 'Mappa LIVE, quiz LIVE e Chiedi e Rispondi restano sulla rete locale: i telefoni parlano col tuo computer, non con Internet, e le risposte finiscono in una cartella tua. L’eccezione è Chiedi e Rispondi, dove i messaggi che gli allievi scrivono vengono inoltrati all’AI per ottenere la risposta.')
        });
        s.sezioni.push({
            id: 'pv-errori', titolo: t('cb_pv_errori_t', 'Il registro degli errori'),
            testo: t('cb_pv_errori_d', 'Quando qualcosa va storto MappAI scrive una riga in «Diagnostica», sul tuo computer: messaggio, file e riga, provider e modello attivi, titolo della mappa aperta. Non contiene il testo delle fonti né i profili di allievi e classi, e non parte da solo — lo si allega alla segnalazione, che spedisci tu dal tuo programma di posta. Si svuota dalla Cabina, in «Segnalazione».')
        });
        s.sezioni.push({
            id: 'pv-cancella', titolo: t('cb_pv_cancella_t', 'Cancellare'),
            testo: t('cb_pv_cancella_d', 'Le cartelle sono file normali: si eliminano dal Finder e spariscono davvero. Le identità degli allievi (emoji + numero) esistono solo dentro la classe, sul tuo disco, e si rigenerano quando vuoi.'),
            azioni: [{ id: 'apri-cartella-consumi', etichetta: t('cb_pv_apri', 'Apri la cartella dei consumi'), icona: 'folder-open', chiude: false }]
        });
        s.nota = t('cb_note_nota', 'Sintesi informativa, non un contratto. Per le condizioni complete: insegnai.ch — giacomo@insegnai.ch');
        return s;
    }

    /* ── GESTIONE CARTELLE (in coda al profilo insegnante) ───────────────────
       Dice DOVE finiscono i file e ci porta. Il nome è quello che si cerca
       («cartelle»), non quello del codice («files root»).
       ⚠️ Le sottocartelle NON sono un elenco scritto qui: arrivano da
       `FilesCore.SUB`, che è ciò che il main crea davvero — una lista a mano
       resterebbe indietro alla prima cartella nuova (com'è successo con
       «Allievi» e «Diagnostica», nate dopo). */
    function _sottocartelle() {
        var FC = window.MappAIFilesCore;
        /* 0104 (ADR 0023): con la struttura della beta.8 sono tre, e sono quelle */
        var R = _st && _st.cart && _st.cart.riordino;
        if (_st?.cart?.annuale) return [FC.SUB.projects, ...FC.RADICE_V2].join(' · ');
        if (FC && FC.RADICE_V2 && R && R.struttura === 2) return FC.RADICE_V2.join(' · ');
        var base = (FC && FC.SUB) ? Object.keys(FC.SUB).filter(function (k) { return k !== 'system'; }).map(function (k) { return FC.SUB[k]; }) : [];
        return base.concat([t('cb_ca_diag', 'Diagnostica')]).join(' · ');
    }
    /* 0104: la riga della riorganizzazione — quando, quanti spostati, e chi è rimasto
       al suo posto e perché (in fila, separati da « · »: il motore dei modali
       disegna il valore su una riga). Il conto lo fa il core dal registro. */
    var _MOTIVI_RIORDINO = {
        'destinazione-esiste': ['cb_ro_m_esiste', 'c’è già una cartella con quel nome'],
        'nome-non-valido': ['cb_ro_m_nome', 'il nome non va bene su Windows'],
        'stessa-destinazione': ['cb_ro_m_stessa', 'un altro progetto va nello stesso posto'],
        'classe-riservata': ['cb_ro_m_riservata', 'la classe ha un nome riservato'],
        'non-riuscito': ['cb_ro_m_fallito', 'non si è potuto spostare: si riprova al prossimo avvio']
    };
    function _rigaRiordino(R) {
        var RC = window.MappAIRiordinoCore;
        var r = (RC && R && R.registro) ? RC.riepilogo(R.registro) : null;
        if (!r) return null;
        var d = new Date(r.quando), p = function (n) { return String(n).padStart(2, '0'); };
        var data = isNaN(d.getTime()) ? '' : p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
        var testa = (r.tornataIndietro
            ? t('cb_ro_indietro', 'Tornata alla struttura di prima il {d}: {n} spostati')
            : t('cb_ro_fatta', 'Riorganizzata il {d}: {n} spostati')).replace('{d}', data).replace('{n}', r.spostati);
        if (r.rimasti.length) testa += ', ' + t('cb_ro_rimasti', '{n} rimasti al loro posto').replace('{n}', r.rimasti.length);
        var righe = r.rimasti.map(function (x) {
            var m = _MOTIVI_RIORDINO[x.motivo] || _MOTIVI_RIORDINO['non-riuscito'];
            return x.da + ' — ' + t(m[0], m[1]);
        });
        return { etichetta: t('cb_ro_t', 'Riorganizzazione'), valore: testa + (righe.length ? ': ' + righe.join(' · ') : '') };
    }
    /* Aspetta che la finestra delle cartelle sparisca, poi rilegge e ridisegna.
       Un osservatore invece di un timer: la finestra può restare aperta un
       minuto (c'è un dialogo di sistema per scegliere la cartella, e una
       migrazione di mezzo), e un'attesa a tempo o scatta troppo presto o fa
       aspettare per niente. */
    function _quandoChiusaCartelle() {
        if (typeof MutationObserver === 'undefined') return;
        var obs = new MutationObserver(function () {
            if (document.querySelector('.mappai-files-overlay')) return;
            obs.disconnect();
            if (!_st) return;
            _st.cart.stato = 'vuoto';
            _caricaCartelle();          // al termine ridisegna da sé
        });
        obs.observe(document.body, { childList: true });
    }

    function _sezCartelle() {
        var C = _st.cart;
        /* ⚠️ La lettura si avvia DA QUI e non solo dagli agganci di apertura e
           cambio vista: dopo «Cambia posizione» lo stato torna «da rileggere»,
           e se la finestra delle cartelle si chiude con la × o col velo nessuno
           la richiamerebbe — il riquadro resterebbe su «Cerco la cartella…»
           per sempre. Idempotente: al secondo giro lo stato non è più vuoto. */
        if (C.stato === 'vuoto') { _caricaCartelle(); C = _st.cart; }
        var sez = { id: 'pr-cartelle', titolo: t('cb_ca_t', 'Gestione cartelle'), largo: true, collassabile: true, chiusa: !_st.cartAperta };
        /* 0076 (ADR 0018): a interruttore acceso «Libera spazio» c'è SEMPRE quando
           c'è l'app, e la riga «Spazio di lavoro» anche negli stati in cui prima
           mancava — il 03/10 il docente col cassetto pieno non aveva niente da
           premere. Spento: la sezione di prima. */
        var sn = _snelloAcceso();
        if (C.stato === 'nonapp') {
            sez.testo = t('cb_ca_nonapp', 'I file di MappAI si gestiscono dall’app installata: qui, nel browser, non c’è un disco da mostrare.');
            if (sn) _conSpazio(sez, _anteprimaCassetto(), false);
            return sez;
        }
        if (C.stato !== 'pronto') {
            sez.testo = t('cb_ca_leggo', 'Cerco la cartella…');
            if (sn) _conSpazio(sez, _anteprimaCassetto(), true);
            return sez;
        }
        if (!C.organizzata) {
            sez.testo = t('cb_ca_sparsi', 'I documenti che MappAI produce sono sparsi in più cartelle dentro Documenti. Puoi raccoglierli in una sola — «MappAI - file» — nella posizione che scegli tu: quelli che ci sono già vengono spostati, non copiati.');
            sez.azioni = [{ id: 'cart-cambia', etichetta: t('cb_ca_scegli', 'Scegli la posizione'), ruolo: 'primario', icona: 'folder-plus', chiude: false }];
            if (sn) _conSpazio(sez, _anteprimaCassetto(), true);
            return sez;
        }
        sez.testo = t('cb_ca_d', 'Tutto quello che MappAI scrive — mappe e vault, materiali, sessioni delle attività, profili, registri — vive in questa cartella sul tuo computer. È una cartella normale: puoi aprirla, copiarla su un disco esterno, metterla in un backup.');
        sez.dati = [
            { etichetta: t('cb_ca_dove', 'Cartella'), valore: C.root },
            { etichetta: t('cb_ca_dentro', 'Dentro'), valore: _sottocartelle() }
        ];
        /* Lo spazio di lavoro interno (localStorage) e le copie in eccesso.
           Il conto si fa QUI, alla costruzione della vista: è una passata su
           chiavi già in memoria, e mostrare un numero vecchio in un riquadro
           che offre di liberarlo sarebbe una bugia. */
        var ant = _anteprimaCassetto();
        if (ant) sez.dati.push(_rigaSpazio(ant));
        var R = C.riordino, rr = _rigaRiordino(R);
        if (rr) sez.dati.push(rr);
        sez.azioni = [
            { id: 'cart-apri', etichetta: (window.tApriCartella ? window.tApriCartella() : t('cb_ca_apri', 'Apri la cartella')), ruolo: 'primario', icona: 'folder-open', chiude: false },
            { id: 'cart-cambia', etichetta: t('cb_ca_cambia', 'Cartella progetti'), icona: 'folder-cog', chiude: false }   /* 0122 lotto 4b2 (Giacomo, 23/10): era «Cambia posizione» */
        ];
        /* 0104: tornare indietro si può finché c'è un registro della struttura nuova;
           dopo il ritorno, l'interruttore è spento e si può riaccendere */
        if (R && R.struttura === 2 && R.registro) sez.azioni.push({ id: 'cart-indietro', etichetta: t('cb_ro_torna', 'Torna alla struttura di prima'), icona: 'undo-2', chiude: false });
        else if (R && R.struttura !== 2 && !R.acceso) sez.azioni.push({ id: 'cart-riordina', etichetta: t('cb_ro_riordina', 'Riorganizza la cartella'), icona: 'folder-tree', chiude: false });
        if (sn || (ant && ant.via.length)) {
            sez.azioni.push(_azionePota());
        }
        return sez;
    }

    function _azionePota() {
        return { id: 'cart-pota', etichetta: t('cb_ca_pota', 'Libera spazio'), icona: 'brush-cleaning', chiude: false };
    }
    function _snelloAcceso() {
        try { return localStorage.getItem('mappai_cassetto_snello') === '1'; } catch (e) { return false; }
    }
    /* 0076: la riga «Spazio di lavoro» (e, con l'app, «Libera spazio») negli
       stati della sezione che non arrivano all'elenco completo */
    function _conSpazio(sez, ant, conBottone) {
        if (ant) sez.dati = (sez.dati || []).concat([_rigaSpazio(ant)]);
        if (conBottone) sez.azioni = (sez.azioni || []).concat([_azionePota()]);
    }
    function _rigaSpazio(ant) {
        /* La PERCENTUALE, non solo i MB: «17,4 MB» non dice se è tanto o
           poco, «36% di ~48» sì — ed è lo stesso numero su cui il registro
           alza l'allarme, letto dalla stessa funzione (due conti diversi
           per la stessa cosa sarebbero due verità). */
        var sat = '';
        try {
            var E = window.MappAIErrori;
            if (E && E.cassetto) {
                var m = E.cassetto();
                if (m) sat = ' · ' + m.pct + '% ' + t('cb_ca_di_quota', 'dello spazio disponibile') +
                    (m.livello ? ' — ' + t('cb_ca_sat_' + m.livello, m.livello.toUpperCase()) : '');
            }
        } catch (e) { }
        return {
            etichetta: t('cb_ca_spazio', 'Spazio di lavoro'),
            valore: ant.totMB + ' MB' + sat + (ant.via.length
                ? ' · ' + ant.via.length + ' ' + t('cb_ca_copie', 'copie vecchie dei progetti') + ' (' + ant.MB + ' MB)'
                : ' · ' + t('cb_ca_pulito', 'nessuna copia in eccesso'))
        };
    }

    /* ── «LIBERA SPAZIO» A INTERRUTTORE ACCESO (0076, ADR 0018) ──────────────
       La potatura di prima (le copie doppie della stessa mappa) E la copia
       snella dei progetti con una cartella: nel cassetto resta solo ciò che la
       cartella non ha (la regola è di MappAIVistaCore, la stessa del
       salvataggio). Un progetto SENZA cartella non si tocca: lì il cassetto è
       l'unica copia. Prima si dice quanto si libera e che cosa, poi si fa, e
       alla fine si dice quanto si è liberato davvero (misurato, non stimato). */
    /* Un percorso di cartella nella forma con cui si confronta: NFC (trappola 25:
       il disco può dare i nomi scomposti, la memoria composti), `\` portate a `/`,
       senza la barra finale (trappola 50: lo stesso percorso nella stessa forma). */
    function _percorso(x) {
        var s = String(x == null ? '' : x);
        try { s = s.normalize('NFC'); } catch (e) { }
        return s.replace(/\\/g, '/').replace(/\/+$/, '');
    }
    function _pesoCassetto() {
        var tot = 0;
        try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); tot += k.length + (localStorage.getItem(k) || '').length; } } catch (e) { }
        return tot;
    }
    /* L'esistenza di una cartella si decide sul PERCORSO INTERO, con l'elenco
       delle cartelle delle mappe (`getAllVaults`, Mappe/<classe>/<materia>/<mappa>),
       letto una volta al momento di «Libera spazio». Gate 3 (05/10): l'elenco di
       prima, `validVaultFolders`, è il PRIMO livello di Mappe/ — le classi —, e
       confrontato coi nomi teneva fuori tutti i dossier veri e lasciava passare una
       riga rovinata che puntava alla cartella di classe. Se l'elenco non si legge:
       `null`, e nessuna copia con cartella si alleggerisce (niente ripiego sulla
       riga d'indice: è il ripiego che ha ingannato). */
    function _cartelleDelleMappe() {
        var api = window.electronAPI;
        if (!api || !api.getAllVaults) return Promise.resolve(null);
        return Promise.resolve()
            .then(function () { return api.getAllVaults(); })
            .then(function (all) {
                if (!Array.isArray(all)) return null;
                var insieme = {};
                all.forEach(function (v) { if (v && v.fullPath) insieme[_percorso(v.fullPath)] = 1; });
                return insieme;
            }, function () { return null; });
    }
    function _liberaSpazio() {
        _cartelleDelleMappe().then(function (cartelle) { _liberaSpazioCon(cartelle); });
    }
    function _liberaSpazioCon(cartelle) {
        var ant = _anteprimaCassetto();
        var VCc = window.MappAIVistaCore;
        var senzaElenco = t('cb_ca_no_cartelle', 'Non riesco a leggere le cartelle: alleggerisco solo le copie doppie.');
        if (!ant) { toast(t('cb_ca_pulito', 'nessuna copia in eccesso'), 'info'); return; }
        var viaSet = {};
        ant.via.forEach(function (vid) { viaSet[vid] = 1; });
        var piano = (cartelle && VCc && VCc.pianoLiberaSpazio)
            ? VCc.pianoLiberaSpazio(ant.progetti, function (id) { return localStorage.getItem(id); }, viaSet,
                function (p, voce) { return !!(voce && voce.activeVaultPath && cartelle[_percorso(voce.activeVaultPath)] === 1); })
            : { voci: [], byte: 0 };
        if (!ant.via.length && !piano.voci.length) {
            toast(cartelle ? t('cb_ca_niente', 'Non c’è niente da liberare: le copie dei progetti con una cartella sono già leggere, e quelle senza cartella restano intere.')
                : senzaElenco, 'info');
            return;
        }
        var mb = function (b) { return (b / 1048576).toFixed(1); };
        var righe = [];
        if (ant.via.length) {
            var prime = ant.perMappa.slice(0, 5).map(function (r) { return r.mappa + ' (' + r.tolte + ')'; }).join(' · ');
            var altre = ant.perMappa.length > 5 ? ' · +' + (ant.perMappa.length - 5) + ' ' + t('cb_ca_altre', 'altre mappe') : '';
            righe.push(t('cb_ca_pota_via', 'Vanno via') + ' ' + ant.via.length + ' ' + t('cb_ca_copie', 'copie vecchie dei progetti') +
                ' (' + ant.MB + ' MB): ' + prime + altre);
        }
        if (piano.voci.length) {
            righe.push(t('cb_ca_snella', 'Si alleggeriscono {n} progetti con una cartella ({mb} MB): nella memoria rapida resta solo ciò che la cartella non ha.')
                .replace('{n}', piano.voci.length).replace('{mb}', mb(piano.byte)));
        }
        if (!cartelle) righe.push(senzaElenco);
        MM().conferma({
            titolo: t('cb_ca_pota', 'Libera spazio'),
            testo: t('cb_ca_libera_d', 'Le mappe su disco non vengono toccate, e i progetti senza una cartella restano interi: lì la memoria rapida è l’unica copia.') +
                '\n\n' + righe.join('\n\n') +
                '\n\n' + t('cb_ca_libera_tot', 'In tutto si liberano {mb} MB.').replace('{mb}', mb((ant.byte || 0) + piano.byte)),
            conferma: t('cb_ca_pota', 'Libera spazio')
        }).then(function (si) {
            if (!si) return;
            var prima = _pesoCassetto();
            if (ant.via.length) {
                ant.via.forEach(function (vid) { try { localStorage.removeItem(vid); } catch (e) { } });
                try {
                    localStorage.setItem('tutor_ai_projects',
                        JSON.stringify(ant.progetti.filter(function (p) { return !viaSet[p.id]; })));
                } catch (e) { }
            }
            /* una copia snella è più corta di quella che sostituisce: entra anche
               a cassetto pieno. Se una non entra resta quella di prima, intera. */
            piano.voci.forEach(function (v) { try { localStorage.setItem(v.id, v.testo); } catch (e) { } });
            toast(t('cb_ca_liberati', 'Liberati {mb} MB.').replace('{mb}', mb(Math.max(0, prima - _pesoCassetto()))), 'success');
            _st.cart.stato = 'vuoto';
            _ridisegna();
        });
    }

    /* La potatura RACCONTATA prima di farla: per ogni mappa resta la copia più
       recente — quella che l'app apre comunque (il match prende sempre
       l'ultima; le altre nessuna schermata sa aprirle). Il core dice CHI va
       via; qui solo i pesi, perché localStorage sta di qua. */
    function _anteprimaCassetto() {
        var TC = window.MappAITeachCore;
        if (!TC || !TC.anteprimaPotatura) return null;
        try {
            var P = JSON.parse(localStorage.getItem('tutor_ai_projects') || '[]');
            var ant = TC.anteprimaPotatura(P, 1, function (id) { return (localStorage.getItem(id) || '').length; });
            var tot = 0;
            for (var i = 0; i < localStorage.length; i++) tot += (localStorage.getItem(localStorage.key(i)) || '').length;
            ant.MB = (ant.byte / 1048576).toFixed(1);
            ant.totMB = (tot / 1048576).toFixed(1);
            ant.progetti = P;
            return ant;
        } catch (e) { return null; }
    }

    /* ── SVILUPPO ────────────────────────────────────────────────────────────
       Le due voci che finora vivevano SOLO nel cassetto insegnai. Il testo di
       presentazione arriva dalle stesse chiavi del cassetto (`about_desc*`):
       una fonte sola, o le due superfici divergono al primo ritocco.
       I collegamenti sono AZIONI, non link: in Electron un `<a target=_blank>`
       passa da `setWindowOpenHandler` e apre una finestra dell'app, mentre
       `openExternal` li consegna al browser di sistema — che è dove ci si
       aspetta di trovare un profilo social. */
    function _senzaTag(s) {
        return String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    }
    var LINK_INSEGNAI = [
        { id: 'ins:sito', url: 'https://insegnai.ch', chiave: 'cb_in_sito', testo: 'insegnai.ch', icona: 'globe' },
        { id: 'ins:mail', url: 'mailto:giacomo@insegnai.ch', chiave: 'cb_in_mail', testo: 'giacomo@insegnai.ch', icona: 'mail' },
        { id: 'ins:ig', url: 'https://www.instagram.com/insegnai.ch/', chiave: 'cb_in_ig', testo: 'Instagram', icona: 'instagram' },
        { id: 'ins:fb', url: 'https://www.facebook.com/insegnai.ch/', chiave: 'cb_in_fb', testo: 'Facebook', icona: 'facebook' }
    ];
    /* Il codice e le versioni del progetto (0088, R3). Stanno in una lista a parte:
       «Dove trovarmi» mostra TUTTI i collegamenti di LINK_INSEGNAI, e questi due
       sono del software, non della persona. Li apre lo stesso gestore `ins:`. */
    var LINK_PROGETTO = [
        { id: 'ins:codice', url: 'https://github.com/gmesc/MappAI', chiave: 'cb_in_codice', testo: 'Codice sorgente', icona: 'code-xml' },
        { id: 'ins:versioni', url: 'https://github.com/gmesc/MappAI/releases', chiave: 'cb_in_versioni', testo: 'Versioni e note di rilascio', icona: 'tag' }
    ];
    /* La versione sta nello user agent: Electron ci mette `<nome>/<versione>` (la stessa
       cifra di `package.json`), quindi non c'è una seconda copia da tenere allineata.
       Fuori da Electron, o senza `navigator`, si dice «—» invece di inventarla. */
    function _versioneApp() {
        try {
            var ua = (typeof navigator !== 'undefined' && navigator && navigator.userAgent) || '';
            var m = /\bmappai\/(\d\S*)/i.exec(ua);
            return m ? m[1] : '—';
        } catch (e) { return '—'; }
    }
    function _vistaInsegnai(s) {
        s.area = 'due';
        s.sezioni.push({
            id: 'in-chi', titolo: t('cb_in_chi_t', 'Chi c’è dietro MappAI'), largo: true,
            /* il ritratto tondo del sito, non una foto nuova: è la stessa
               immagine con cui insegnai.ch si presenta altrove */
            figura: { src: 'insegnai_profilo.png', alt: t('cb_in_foto_alt', 'Ritratto di Giacomo Meschini, autore di MappAI'), tonda: true },
            /* ⚠️ Quelle chiavi nascono per il cassetto, che è HTML: `about_desc1`
               porta un `<strong>`. Il motore ESCAPA il testo (giustamente), e
               senza questa pulizia a schermo si leggeva «<strong>MappAI</strong>». */
            testo: _senzaTag([
                t('about_desc1', 'Ciao, mi chiamo Giacomo e sono lo sviluppatore di MappAI.'),
                t('about_desc2', 'Ho creato questo software come strumento di organizzazione e assistenza per lo studio.'),
                t('about_desc3', 'Sono anche un docente di scuola media e da anni mi interesso all’utilizzo dell’Intelligenza Artificiale in ambito educativo e non solo. Spero che questo software possa esservi d’aiuto.')
            ].join(' '))
        });
        s.sezioni.push({
            id: 'in-prog', titolo: t('cb_in_prog_t', 'Il progetto insegnai.ch'), largo: true,
            testo: t('cb_in_prog_d', 'insegnai.ch è il posto dove il lavoro viene pubblicato. Oltre allo sviluppo di MappAI e delle altre applicazioni, il sito propone approfondimenti ad ampio spettro sull’AI literacy: come funzionano davvero questi strumenti, che cosa cambiano nel modo di pensare, di scrivere e di insegnare, e come portarli in classe con criterio.')
        });
        s.sezioni.push({
            id: 'in-ver', titolo: t('cb_in_ver_t', 'Versione e licenza'), largo: true,
            dati: [
                { etichetta: t('cb_in_ver_v', 'Versione'), valore: _versioneApp() },
                { etichetta: t('cb_in_ver_l', 'Licenza'), valore: t('cb_in_ver_lic', 'Software libero: GNU GPL v3 o successiva') }
            ],
            azioni: LINK_PROGETTO.map(function (l) {
                return { id: l.id, etichetta: t(l.chiave, l.testo), icona: l.icona, chiude: false };
            })
        });
        s.sezioni.push({
            id: 'in-link', titolo: t('cb_in_link_t', 'Dove trovarmi'), largo: true,
            testo: t('cb_in_link_d', 'Sito, posta e i due profili su cui pubblico il lavoro su AI e didattica. Si aprono nel browser di sistema, fuori da MappAI.'),
            azioni: LINK_INSEGNAI.map(function (l) {
                return { id: l.id, etichetta: t(l.chiave, l.testo), icona: l.icona, chiude: false };
            })
        });
        s.nota = t('cb_in_nota', 'Le novità di ogni versione stanno nelle note di rilascio, su GitHub.');
        return s;
    }

    /* ── FEEDBACK & BUG ──────────────────────────────────────────────────────
       ⚠️ La vista dice come funziona DAVVERO: nessun crash reporter, nessuna
       telemetria (verificato nel repo: zero `crashReporter`, zero Sentry, zero
       endpoint). Se l'app si chiude di colpo non resta niente da spedire —
       quindi la descrizione di che cosa si stava facendo È la segnalazione,
       e chi scrive deve saperlo prima di scrivere «si è chiuso». */
    /* ⚠️ Il MODALE «Invia segnalazione» è stato pensionato (15/8): scrivere una
       segnalazione è la cosa che si viene a fare qui, e una finestra sopra la
       console era una superficie in più per lo stesso gesto (con le sue emoji
       nei bottoni, contro la regola: solo Lucide). Categorie, testo e invio
       stanno nell'area, e il cassetto insegnai porta QUI. */
    function _vistaFeedback(s) {
        s.area = 'due';
        var F = _st.fb;
        var cats = (window.categorieSegnalazione ? window.categorieSegnalazione() : []);
        s.sezioni.push({
            id: 'fb-cat', titolo: t('cb_fb_cat_t', 'Che cosa vuoi segnalare'), largo: true,
            /* voci e non radio: la scelta è una sola, si fa con un colpo e si
               vede da lontano quale è accesa — con sei radio in fila servirebbe
               leggerle tutte per sapere dove si è */
            voci: cats.map(function (c) {
                return { id: 'fb-cat:' + c.id, etichetta: c.etichetta, icona: c.icona, attiva: F.cat === c.id, chiude: false };
            })
        });
        s.sezioni.push({
            id: 'fb-testo', titolo: t('cb_fb_testo_t', 'Racconta cosa è successo'), largo: true,
            testo: t('cb_fb_testo_d', 'Più sei preciso, più è probabile che si possa correggere: che cosa stavi facendo, che cosa ti aspettavi, che cosa è successo invece. Se è un suggerimento, dimmi il problema che risolverebbe.'),
            campi: [{
                id: 'fb-txt', tipo: 'area', etichetta: t('cb_fb_txt_lbl', 'Descrizione della segnalazione'),
                valore: F.testo
            }],
            azioni: [{ id: 'fb-invia', etichetta: t('cb_fb_invia', 'Prepara l’email'), ruolo: 'primario', icona: 'send', chiude: false }]
        });
        s.sezioni.push({
            id: 'fb-come', titolo: t('cb_fb_come_t', 'Come arriva la segnalazione'),
            testo: t('cb_fb_come_d', 'MappAI prepara un’email, la copia negli appunti e apre il tuo programma di posta con giacomo@insegnai.ch già compilato. Niente parte da solo: fino a quando non premi «invia» nel tuo client, la segnalazione non ha lasciato il computer.')
        });
        s.sezioni.push({
            id: 'fb-cosa', titolo: t('cb_fb_cosa_t', 'Che cosa viene allegato'),
            testo: t('cb_fb_cosa_d', 'La categoria che scegli, il modello AI selezionato, la versione dell’app e la stringa del browser interno. Nient’altro: né le tue mappe, né le fonti caricate, né i profili di classi e allievi.')
        });
        s.sezioni.push({
            id: 'fb-crash', titolo: t('cb_fb_crash_t', 'Gli errori restano su questo computer'),
            testo: t('cb_fb_crash_d', 'MappAI registra gli errori in un file sul tuo disco e non li spedisce a nessuno: nessun servizio esterno, nessun invio automatico. Le ultime righe finiscono in coda alla segnalazione quando apri il modulo — e partono solo se premi «invia» nel tuo programma di posta.')
        });
        s.sezioni.push(_sezErrori());
        s.nota = t('cb_fb_nota', 'Consigli e richieste valgono quanto i bug: la scelta di che cosa costruire dopo si fa anche così.');
        return s;
    }

    /* Il registro visto da qui. Mostra le ULTIME righe, non tutte: chi guarda
       vuole sapere se è successo qualcosa e che cosa, non leggere un file di
       log — quello si apre nella cartella. */
    function _sezErrori() {
        var E = _st.err;
        var sez = {
            id: 'fb-reg', titolo: t('cb_fb_reg_t', 'Errori registrati'), largo: true,
            azioni: [
                { id: 'err-copia', etichetta: t('cb_fb_reg_copia', 'Copia gli ultimi errori'), icona: 'clipboard-copy', chiude: false },
                /* «Apri Diagnostica», non «Apri la cartella»: nella stessa
                   console c'è già un bottone con quel nome (Gestione cartelle,
                   nel profilo) e porta ALTROVE — alla cartella madre. Due
                   comandi omonimi che aprono due posti diversi sono un modo di
                   sbagliare. L'icona resta la stessa: il gesto è lo stesso. */
                { id: 'err-cartella', etichetta: t('cb_fb_reg_cartella', 'Apri Diagnostica'), icona: 'folder-open', chiude: false },
                { id: 'err-svuota', etichetta: t('cb_fb_reg_svuota', 'Svuota il registro'), ruolo: 'distruttivo', icona: 'trash-2', chiude: false }
            ]
        };
        if (!window.MappAIErrori) {
            sez.testo = t('cb_fb_reg_off', 'Il registro degli errori non è caricato.');
            sez.azioni = [];
            return sez;
        }
        if (E.stato !== 'pronto') {
            sez.testo = t('cb_fb_reg_leggo', 'Leggo il registro…');
            return sez;
        }
        if (!E.records.length) {
            sez.testo = t('cb_fb_reg_vuoto', 'Nessun errore registrato. È la condizione normale: qui compaiono solo i guasti veri, non i messaggi di lavoro dell’app.');
            /* niente da copiare e niente da svuotare: resta la cartella */
            sez.azioni = sez.azioni.filter(function (a) { return a.id === 'err-cartella'; });
            return sez;
        }
        sez.testo = t('cb_fb_reg_d', 'Le ultime righe scritte sul disco. Ogni riga porta il messaggio, il file e la riga, il provider e il modello attivi e il titolo della mappa aperta — mai il contenuto delle fonti o i profili di allievi e classi.');
        /* ⚠️ Le righe si passano come OGGETTI, non come stringhe «etichetta:
           valore»: la forma breve spezza al PRIMO due punti, e nell'ora
           («11:46») il primo due punti è dentro il dato — l'etichetta sarebbe
           «2026-08-15 11». */
        sez.dati = E.records.slice().reverse().map(function (e) {
            var q = e.ctx || {};
            var dove = e.file ? (' — ' + String(e.file).split('/').pop() + ':' + (e.riga || 0)) : '';
            var chi = q.modello ? (' · ' + q.modello) : '';
            return {
                etichetta: String(e.ts || '').replace('T', ' ').slice(0, 16),
                valore: String(e.messaggio || '').slice(0, 120) + dove + chi
            };
        });
        sez.sotto = t('cb_fb_reg_tot', 'Registrati in tutto: ') + E.totale +
            (E.disco ? '' : ' · ' + t('cb_fb_reg_nodisco', 'copia in memoria del browser (fuori dall’app installata)'));
        return sez;
    }

    /* Il nome attiva il contesto. Solo la matita ne apre la modifica. */
    function _righeContesto() {
        var att = _attiva(), all = window.MappAIClasses?.activeStudentId?.();
        const adattamento = {
            semplice: t('cls_lang_base', 'Base (BES/DSA)'),
            medio: t('cls_lang_medium', 'Medio (normale)'),
            ricco: t('cls_lang_advanced', 'Avanzato')
        };
        var pallino = function (attivo, speciale, nome) {
            return {
                testo: nome,
                bollino: attivo ? 'attivo' : (speciale ? 'ok' : 'spento'),
                titolo: attivo ? t('cb_b_attivo', 'Contesto attivo')
                    : (speciale ? t('tune_special', 'Profilo con taratura speciale') : t('tune_standard', 'Profilo standard'))
            };
        };

        return {
            classi: _classi().map(function (c) {
                const conteggio = window.MappAIClasses.disciplinesOf(c).length;
                return _riga('cls:' + c.id, [
                    pallino(!!(att && att.id === c.id), _speciale('cls', c), etichettaClasse(c)),
                    { testo: String((c.students || []).length), ordine: (c.students || []).length },
                    adattamento[c.register] || '—',
                    { testo: String(conteggio), ordine: conteggio },
                    c.sede || '—'
                ]);
            }),
            allievi: _allievi().map(function (p, i) {
                var cls = p.classId ? window.MappAIClasses.get(p.classId) : null;
                var attivo = !!all && p.profiloId === all;
                return _riga('stu:' + i, [
                    pallino(attivo, _speciale('stu', p), p.nickname || '—'),
                    cls ? etichettaClasse(cls) : nomeClasse(p.classeManuale || '') || '—',
                    adattamento[p.register] || '—',
                    cls?.sede || '—',
                    ...(_st.dettagliAllievi ? [
                        p.grade || '—', p.age ? String(p.age) : '—',
                        (p.notes && String(p.notes).trim()) || '—'
                    ] : []),
                    { azioni: [{ id: 'stu-edit:' + i, icona: 'pencil', soloIcona: true,
                        etichetta: t('stu_edit_title', 'Profilo allievo') + ' · ' + p.nickname }] }
                ]);
            })
        };
    }

    /* Il contesto attivo, detto a parole: sta nella NOTA, cioè sotto la tabella
       e sopra i comandi — dove si guarda prima di premerli. */
    function _notaContesto() {
        var att = _attiva(), all = _allievo();
        return all
            ? t('cb_ctx_allievo', 'Contesto attivo: allievo ') + all
            : (att ? t('cb_ctx_classe', 'Contesto attivo: classe ') + etichettaClasse(att)
                : t('cb_ctx_generico', 'Contesto attivo: generico — nessuna taratura.'));
    }

    function annoVisibile(anno) { return window.MappAIFilesCore.annoVisibile(anno); }
    function classeSedeAnno(c, nome) { return [nome, c.sede, annoVisibile(c.year)].filter(Boolean).join(' · '); }
    function classeArchiviata(c, conAnno = true) {
        const anno = annoVisibile(c.year);
        const elenco = (window.MappAIClasses?.data?.archivedClasses || []).filter(v => annoVisibile(v.year) === anno);
        const label = etichettaClasse(c, elenco, (v, nome) => [nome, v.sede || '—'].join(' · '));
        return conAnno && anno ? anno + ' · ' + label : label;
    }

    function _vistaClassi(s) {
        const attiva = _attiva();
        s.tabelle = [{
            id: 'tb-classi', collassabile: false, ridimensionabile: false,
            statoColonne: _st.tabClassi,
            vuota: t('cb_classe_nessuna', 'Nessuna classe. Creane una per tarare i contenuti sul livello dei tuoi allievi.'),
            colonne: [
                { etichetta: t('cb_c_classe', 'Classe') },
                { etichetta: t('cb_c_allievi', 'Allievi') },
                { etichetta: t('cb_c_adattamento', 'Adattamento') },
                { etichetta: t('cb_c_materie', 'Materie') },
                { etichetta: t('cls_sede', 'Sede') }
            ],
            righe: _righeContesto().classi
        }];
        if (attiva) {
            s.sezioni.push({ id: 'cb-attiva', titolo: etichettaClasse(attiva),
                rimandi: [{ id: 'cls-edit:' + attiva.id, etichetta: t('cls_class_details', 'Dettagli della classe'),
                    soloIcona: true, icona: 'pencil', chiude: false }] });
        }
        s.azioni = [
            { id: 'ctx-generico', etichetta: t('cls_generic', 'Generico'), icona: 'circle-dashed', chiude: false },
            comandoStampaCartoncini(),
            { id: 'nuova-classe', etichetta: t('cls_new_title', 'Nuova classe'), icona: 'plus', ruolo: 'primario', chiude: false }
        ];
        s.nota = _notaContesto();
        if (window.electronAPI?.fineAnno) {
            if (window.localStorage?.getItem('mappai_fine_anno') !== '0' && _classi().length) {
                s.azioni.unshift({ id: 'anno-archivia', etichetta: t('fa_archivia', 'Archivia classe'), icona: 'archive', chiude: false });
            }
            s.azioni.unshift({ id: 'anno-archivio', etichetta: t('fa_archivio', 'Archivio delle classi'), icona: 'archive', chiude: false });
        }
        return s;
    }

    async function archivioClassi() {
        const archivio = window.MappAIClasses?.data?.archivedClasses || [];
        const anni = [...new Set(archivio.map(c => annoVisibile(c.year)))].sort().reverse();
        const scelta = await MM().open({
            titolo: t('fa_archivio', 'Archivio delle classi'),
            suApertura(box) { box.classList.add('cb-archivio'); },
            sezioni: anni.length ? anni.map((anno, i) => ({
                id: 'anni-archiviati-' + i, titolo: t('cls_year', 'Anno scolastico') + ' ' + anno,
                collassabile: true, chiusa: i > 0,
                azioni: archivio.filter(c => annoVisibile(c.year) === anno)
                    .sort((a,b) => nomeClasse(a.name).localeCompare(nomeClasse(b.name), 'it', {numeric:true}) || (a.sede || '').localeCompare(b.sede || ''))
                    .map(c => ({ id: 'anno-storico:' + c.id, etichetta: classeArchiviata(c, false), chiude: true }))
            })) : [{ id: 'vuoto', testo: t('fa_vuoto', 'Nessuna classe archiviata.') }],
            azioni: [{ id: 'fine', etichetta: t('mm_chiudi', 'Chiudi') }]
        });
        if (scelta?.azione?.startsWith('anno-storico:')) await consultaAnnualita(scelta.azione.slice('anno-storico:'.length));
    }

    async function operazioneAnno(input) {
        const r = await window.electronAPI.fineAnno(input);
        if (!r?.ok) throw new Error(r?.error || t('fa_errore', 'Operazione non riuscita.'));
        return r;
    }

    function aiutoAnno(azione) {
        const info = {
            archivia: ['fa_archivia', 'Archivia classe', 'fa_riepilogo', 'Progetti e attività restano nell’archivio.'],
            riusa: ['fa_riusa', 'Riusa in altra classe', 'fa_solo_didattica', 'Copia mappa, fonti e materiali.'],
            continua: ['fa_continua', 'Continua con la stessa classe', 'fa_solo_didattica', 'Collega la nuova annualità alla precedente.']
        }[azione];
        return MM().avviso({ titolo:t(info[0],info[1]), testo:t(info[2],info[3]), icona:'circle-help' });
    }

    async function archiviaClasse(classe) {
        const classi = classe ? [classe] : _classi();
        const scelta = await MM().open({
            titolo: t('fa_archivia', 'Archivia classe'), icona: 'archive',
            suApertura(box) { box.classList.add('mm-annualita'); },
            sezioni: [{ campi: [
                { id: 'classe', tipo: 'scelta', valore: classe?.id || '', etichetta: t('cb_c_classe', 'Classe'), opzioni: classi.map(c =>
                    ({ valore: c.id, etichetta: etichettaClasse(c, classi, classeSedeAnno) })) },
                { id: 'anno', tipo: 'testo', valore: annoVisibile(classe?.year), etichetta: t('fa_anno', 'Anno scolastico (es. 2025-2026)'), obbligatorio: true }
            ] }], azioni: [{ id: 'no', etichetta: t('mm_annulla', 'Annulla') }, { id: 'ok', etichetta: t('fa_verifica', 'Verifica'), ruolo: 'primario' }]
        });
        if (scelta?.azione !== 'ok') return;
        const richiesta = { classId: scelta.valori.classe, year: scelta.valori.anno };
        const r = await operazioneAnno({ ...richiesta, azione: 'anteprima' });
        const titoli = r.progetti.map(p => [p.discDir, p.progetto?.titolo || p.folderName].filter(Boolean).join(' · '));
        if (!await MM().conferma({ titolo: [nomeClasse(r.piano.name), r.piano.sede, annoVisibile(r.piano.year)].filter(Boolean).join(' · '),
            testo: [t('fa_riepilogo', 'La classe esce dagli elenchi attivi. I progetti e le attività svolte restano consultabili in archivio.'), ...titoli].join('\n'),
            conferma: t('fa_archivia', 'Archivia classe') })) return;
        const aperto = typeof appState !== 'undefined' && appState.activeVaultPath;
        const idAperto = typeof StorageManager !== 'undefined' && StorageManager.currentProjectId;
        if (window.mappaiOccupato?.() || r.progetti.some(p => p.fullPath === aperto || p.projectId === idAperto)) {
            throw new Error(t('fa_occupato', 'Chiudi prima il progetto aperto e attendi il salvataggio.'));
        }
        const esito = await operazioneAnno({ ...richiesta, azione: 'archivia', firma: r.firma });
        window.MappAIClasses.applicaFineAnno(esito.registro);
        _ridisegna();
        return true;
    }

    async function consultaAnnualita(classId) {
        const r = await operazioneAnno({ azione: 'consulta', classId });
        const attivita = await window.electronAPI.studySessionsList();
        if (!attivita.success) throw new Error(attivita.error);
        const ids = new Set(r.progetti.filter(p => !p.incerto).map(p => p.projectId));
        const sessioni = (attivita.rows || []).filter(s => ids.has(s.projectId));
        const legacy = (attivita.rows || []).filter(s => !s.projectId && s.className === r.anno.name);
        const prosegui = t('fa_continua_classe','Continua con la {classe}').replace('{classe}', () => nomeClasse(r.anno.name));
        const scelta = await MM().open({
            titolo: classeArchiviata(r.anno),
            taglia: 'l', icona: 'archive',
            sezioni: [{ titolo: t('fa_progetti', 'Progetti e materiali'), azioni: r.progetti.map((p,i) =>
                ({ id: 'p'+i, etichetta: p.incerto ? p.projectId + ' · ' + t('fa_incerto', 'Da verificare') :
                    [p.discDir, p.progetto?.titolo || p.folderName].filter(Boolean).join(' · '), spento: !!p.incerto, icona: 'folder' })) },
            { titolo: t('fa_attivita', 'Attività svolte'), azioni: sessioni.map((s,i) =>
                ({ id: 's'+i, etichetta: [s.date, s.activity, s.map].filter(Boolean).join(' · '), icona: 'folder' })),
                testo: legacy.length ? t('fa_legacy', 'Attività senza ID non attribuite') + ': ' + legacy.length : '' }],
            azioni: [
                ...(ids.size && window.localStorage?.getItem('mappai_fine_anno') !== '0' ? [
                    { id:'riusa', etichetta:t('fa_riusa','Riusa in altra classe') },
                    { id:'aiuto-riusa', etichetta:t('fa_riusa','Riusa in altra classe') + ' · ?', icona:'circle-help', soloIcona:true, chiude:false },
                    { id:'continua', etichetta:prosegui },
                    { id:'aiuto-continua', etichetta:prosegui + ' · ?', icona:'circle-help', soloIcona:true, chiude:false }
                ] : []),
                { id: 'fine', etichetta: t('mm_chiudi', 'Chiudi') }],
            suApertura(box) {
                box.classList.add('mm-annualita', 'mm-archivio-classe');
                // Come yearAction del kit, il comando resta accanto al suo aiuto.
                for (const id of ['riusa','continua']) {
                    const pulsante = box.querySelector('[data-azione="' + id + '"]');
                    const aiuto = box.querySelector('[data-azione="aiuto-' + id + '"]');
                    if (!pulsante || !aiuto) continue;
                    const gruppo = document.createElement('div');
                    gruppo.className = 'mm-azione-anno';
                    pulsante.before(gruppo);
                    gruppo.append(pulsante,aiuto);
                }
            },
            suAzione(ev,box) {
                if (!ev.azione.startsWith('aiuto-')) return;
                const comando = box.querySelector('[data-azione="' + ev.azione + '"]');
                aiutoAnno(ev.azione.slice(6)).then(() => comando?.focus());
                return false;
            }
        });
        const id = scelta?.azione || '';
        if (id === 'riusa' || id === 'continua') return scegliRiuso(r, id === 'continua');
        let aperto;
        if (/^p\d+$/.test(id)) aperto = await operazioneAnno({ azione: 'apri-progetto', classId, projectId: r.progetti[Number(id.slice(1))].projectId });
        if (/^s\d+$/.test(id)) aperto = await window.electronAPI.studySessionOpenFolder({ dir: sessioni[Number(id.slice(1))].dir });
        if (aperto && (aperto.ok === false || aperto.success === false)) throw new Error(aperto.error);
    }

    async function scegliRiuso(archivio, continua) {
        const anno = archivio.anno, disponibili = archivio.progetti.filter(p => !p.incerto);
        const titolo = continua ? t('fa_continua','Continua con la stessa classe') : t('fa_riusa','Riusa in altra classe');
        const nuova = { valore:'', etichetta:t('fa_crea','Crea una nuova classe') };
        const attive = _classi();
        const successiva = continua && attive.find(c => c.previousId === anno.id);
        const campi = disponibili.map((p,i) => ({ id:'p'+i, tipo:'spunta', valore:false,
            etichetta:[p.discDir,p.progetto?.titolo || p.folderName].filter(Boolean).join(' · ') }));
        if (!continua) campi.push({ id:'dest', tipo:'scelta', etichetta:t('fa_dest','Classe di destinazione'),
            opzioni:[...attive.map(c => ({ valore:c.id, etichetta:etichettaClasse(c, attive, classeSedeAnno) })), nuova] });
        const scelta = await MM().open({ titolo, icona:'archive', sezioni:[{ titolo:classeArchiviata(anno), campi }],
            suApertura(box) {
                box.classList.add('mm-annualita');
                const dest = box.querySelector('select[data-campo="dest"]');
                if (dest) {
                    window.MappAIDocEditor?.assicuraStili?.();
                    window.MappAIDocEditor?.menuDaSelect?.(dest);
                }
            },
            azioni:[{id:'no',etichetta:t('mm_annulla','Annulla')},{id:'ok',etichetta:t('fa_verifica','Verifica'),ruolo:'primario'}] });
        if (scelta?.azione !== 'ok') return;
        const richiesta = { classId:anno.id, continua, destId:successiva?.id || scelta.valori.dest || '',
            progetti:disponibili.filter((p,i) => scelta.valori['p'+i]).map(p=>p.projectId) };
        if (!richiesta.progetti.length) throw new Error(t('fa_seleziona','Seleziona almeno un progetto.'));
        if (!richiesta.destId) {
            const prossimo = Number(anno.year.slice(0,4))+1;
            const nomeIniziale = continua ? nomeClasse(anno.name) : '';
            const meta = await MM().open({ titolo:t('fa_crea','Crea una nuova classe'), icona:'graduation-cap',
                suApertura(box) { box.classList.add('mm-annualita'); },
                sezioni:[{ campi:[
                {id:'nome',tipo:'testo',etichetta:t('cb_c_classe','Classe'),valore:nomeIniziale,obbligatorio:true},
                {id:'sede',tipo:'testo',etichetta:t('fa_sede','Sede'),valore:anno.sede},
                {id:'year',tipo:'testo',etichetta:t('cls_year','Anno scolastico'),valore:prossimo+'-'+(prossimo+1),obbligatorio:true}
            ] }], azioni:[{id:'no',etichetta:t('mm_annulla','Annulla')},{id:'ok',etichetta:t('fa_verifica','Verifica'),ruolo:'primario'}] });
            if (meta?.azione !== 'ok') return;
            const nome = continua && meta.valori.nome === nomeIniziale ? anno.name : meta.valori.nome;
            Object.assign(richiesta,{ nome, sede:meta.valori.sede, year:meta.valori.year });
        }
        const piano = await operazioneAnno({ ...richiesta, azione:'anteprima-riuso' });
        const destinazione = piano.destinazione.split(' · ').map((valore, i) =>
            i === 0 ? annoVisibile(valore) : i === 1 ? nomeClasse(valore) : valore).join(' · ');
        const testo = [[nomeClasse(anno.name),anno.sede,annoVisibile(anno.year)].filter(Boolean).join(' · ')+' → '+destinazione,
            t('fa_copia','Copia i progetti pronti')+' ('+piano.pronti.length+'/'+richiesta.progetti.length+')',
            t('fa_solo_didattica','Copie locali di mappa, fonti e materiali. Iscritti, consegne e risultati restano nell’anno di origine.'),
            ...piano.pronti.map(p => p.rel), ...piano.esclusi.map(p => p.nome+' · '+p.motivo)].join('\n');
        if (!piano.pronti.length) { await MM().avviso({ titolo:destinazione, testo }); return; }
        if (!await MM().conferma({ titolo:destinazione, testo, conferma:t('fa_copia','Copia i progetti pronti') })) return;
        if (window.mappaiOccupato?.()) throw new Error(t('fa_occupato','Chiudi prima il progetto aperto e attendi il salvataggio.'));
        const risposta = await operazioneAnno({ ...richiesta, azione:'riusa', firma:piano.firma });
        window.MappAIClasses.applicaFineAnno(risposta.registro);
        _ridisegna();
        toast(t('fa_copiati','Progetti copiati')+' · '+risposta.ids.length,'success');
    }

    function comandoStampaCartoncini() {
        return { id: 'stampa-cartoncini', etichetta: t('cb_stampa_cartoncini', 'Stampa cartoncini'), icona: 'printer', soloIcona: true, chiude: false };
    }

    function montaMazzo(box, area) {
        const doc = area.ownerDocument;
        const mazzo = area.querySelector('[data-sez="cb-mazzo"]');
        const stato = _st.mazzo;
        mazzo.parentElement.prepend(mazzo);
        const intro = area.querySelector('[data-sez="cb-mazzo-intro"] .mm-sez__c');
        intro.append(mazzo.querySelector('.mm-testo'));
        const facce = doc.createElement('div');
        facce.className = 'cb-facce';
        for (const lato of ['fronte','retro']) {
            const sezione = area.querySelector('[data-sez="cb-mazzo-' + lato + '"]');
            sezione.querySelector('.mm-sez__t').textContent = lato === 'fronte' ? t('cb_card_front','Fronte') : t('cb_card_back','Retro');
            sezione.querySelector('.mm-testo').remove();
            facce.append(sezione);
        }
        mazzo.append(facce);
        const stampa = mazzo.querySelector('[data-azione="stampa-cartoncini"]');
        stampa.removeAttribute('data-azione');
        const menu = doc.createElement('div');
        menu.id = 'cb-stampa-mazzo';
        menu.className = 'mm-pdf-menu cb-stampa-mazzo';
        menu.popover = 'auto';
        menu.setAttribute('role', 'dialog');
        menu.setAttribute('aria-label', stampa.getAttribute('aria-label'));
        stampa.setAttribute('popovertarget', menu.id);
        stampa.setAttribute('aria-haspopup', 'dialog');
        function bottone(label, classe, azione) {
            const b = doc.createElement('button');
            b.type = 'button';
            b.className = classe;
            b.textContent = label;
            b.addEventListener('click', azione);
            return b;
        }
        const pdf = bottone('PDF', 'mm-btn cb-mazzo-pdf', () => prepara('pdf'));
        async function prepara(azione) {
            if (pdf.disabled) return;
            stampa.disabled = pdf.disabled = true;
            try {
                await stampaCartoncini({...stato}, {azione, destinazionePdf:'scarica', valori:{...stato}});
            } finally { stampa.disabled = pdf.disabled = false; }
        }
        const ambiti = {
            singolo: t('cb_stampa_uno','Stampa singolo'),
            mazzo: t('cb_stampa_tutti','Stampa tutti'),
            prova: t('cb_stampa_prova','Stampa foglio di prova')
        };
        for (const [ambito, testo] of Object.entries(ambiti)) {
            menu.append(bottone(testo, 'mm-menu-voce', async () => {
                stato.ambito = ambito;
                pdf.title = 'PDF · ' + testo;
                menu.hidePopover();
                await prepara('stampa');
                stampa.focus();
            }));
        }
        pdf.title = 'PDF · ' + ambiti[stato.ambito];
        const gruppo = doc.createElement('fieldset');
        const legenda = doc.createElement('legend');
        legenda.textContent = t('cb_cartoncini_lato','Ribaltamento fronte-retro');
        gruppo.append(legenda);
        for (const {valore,etichetta} of latiCartoncini()) {
            const label = doc.createElement('label');
            label.className = 'mm-menu-voce';
            const radio = doc.createElement('input');
            radio.type = 'radio';
            radio.name = 'cb-lato';
            radio.checked = stato.lato === valore;
            radio.addEventListener('change', () => {
                stato.lato = valore;
                aggiornaFacceCartoncino(box);
            });
            label.append(radio, etichetta);
            gruppo.append(label);
        }
        menu.append(gruppo);
        menu.addEventListener('toggle', () => {
            if (menu.matches(':popover-open')) menu.querySelector('button').focus();
        });
        const prova = bottone(t('cb_prova_scanner','Prova lo scanner'), 'mm-btn cb-scanner', () =>
            vaiDallaCabina(box, () => window.MappAITeach.setMode('teach', 'quiz-cartoncini')));
        const icona = doc.createElement('i');
        icona.dataset.lucide = 'scan-line';
        icona.setAttribute('aria-hidden','true');
        prova.prepend(icona);
        const gruppoPdf = doc.createElement('div');
        gruppoPdf.className = 'cb-uscita';
        gruppoPdf.append(pdf, prova);
        stampa.after(menu, gruppoPdf);
        window.safeCreateIcons?.();
    }

    function _vistaCartoncini(s) {
        s.area = 'due';
        s.sezioni = [
            { id: 'cb-mazzo-intro', largo: true, titolo: t('cb_mazzo_intro', 'Interattivo e senza smartphone'),
                dati: [
                    { etichetta: t('cb_mazzo_domande', 'Le domande'),
                        valore: t('cb_mazzo_domande_d', 'Distribuiscile stampate su carta. Gli allievi possono leggerle e riflettere.') },
                    { etichetta: t('cb_mazzo_ipotesi', 'Le ipotesi'),
                        valore: t('cb_mazzo_ipotesi_d', 'Se serve, ogni allievo può scrivere una prima ipotesi personale sul retro del foglio plastificato.') },
                    { etichetta: t('cb_mazzo_risposte', 'Poi le risposte'),
                        valore: t('cb_mazzo_risposte_d', 'Quando vuoi, puoi proiettare le opzioni di risposta e scansionare i codici per raccogliere le scelte individuali. Poi puoi analizzarle insieme alla classe.') }
                ],
                sotto: t('cb_mazzo_intro_sondaggi', 'Oltre alle domande a scelta multipla con una sola risposta corretta, puoi avviare **sondaggi in cui ogni allievo può dare più risposte**.') + '\n' +
                    t('cb_mazzo_intro_report', '**Tutti i report delle attività rimangono salvati.** Puoi avviare una nuova raccolta anche in un altro momento dell’anno per **osservare come cambiano le risposte nel tempo**.') },
            { id: 'cb-mazzo', largo: true, nuda: true,
                titolo: t('cb_mazzo_t', 'Il mazzo per la classe'),
                testo: t('cb_mazzo_d', 'Ogni allievo risponde ruotando un cartoncino. Stampa i 30 fogli A4 al 100%, scegliendo lo stesso lato di ribaltamento nel PDF e nella stampante. Plastifica il mazzo e distribuiscilo quando serve, oppure lascia a ogni allievo il suo cartoncino.'),
                campi: [
                    { id: 'mazzo-numero', tipo: 'scelta', etichetta: t('cb_card_preview', 'Cartoncino in anteprima'),
                        valore: String(_st.mazzo.numero), opzioni: Array.from({length: window.MappAIStampaCartoncini?.conta?.() || 30}, (_, i) => ({
                            valore: String(i + 1), etichetta: t('cb_card', 'Cartoncino') + ' ' + (i + 1) })) }
                ],
                azioni: [comandoStampaCartoncini()] },
            { id: 'cb-mazzo-fronte', titolo: t('cb_mazzo_fronte', 'Fronte · verso la fotocamera'),
                figura: { src: 'quiz-cartoncini/esempio-12-fronte.png', larga: true,
                    alt: t('cb_mazzo_fronte_alt', 'Fronte del cartoncino 12. Attorno al codice, A in alto, B a destra, C in basso e D a sinistra.') },
                testo: t('cb_mazzo_fronte_d', 'Il disegno identifica il cartoncino. La lettera sul bordo superiore dà la risposta. Qui il cartoncino 12 comunica A.') },
            { id: 'cb-mazzo-retro', titolo: t('cb_mazzo_retro', 'Retro · verso l’allievo'),
                figura: { src: 'quiz-cartoncini/esempio-12-retro.png', larga: true,
                    alt: t('cb_mazzo_retro_alt', 'Retro del 12, ribaltato sul lato lungo. Numero bianco nel disco nero, centro libero, A in alto, B a sinistra, C in basso e D a destra.') },
                testo: t('cb_mazzo_retro_d', 'Per rispondere B, gira il foglio finché vedi la B in alto sul retro. Controlla la lettera e alza il cartoncino con il codice rivolto al docente.') },
            { id: 'cb-mazzo-camera', largo: true, titolo: t('cb_mazzo_camera', 'Scegli come collegare la fotocamera'),
                dati: [
                    { etichetta: t('cb_mazzo_continuity', 'Mac e iPhone · Continuity'),
                        valore: t('cb_mazzo_continuity_d', 'Interrompi la condivisione dell’hotspot dell’iPhone e lascia attivi Wi-Fi e Bluetooth. Nello scanner di INSEGNA scegli «Fotocamera di sistema», seleziona l’iPhone e premi «Attiva fotocamera».') },
                    { etichetta: t('cb_mazzo_browser', 'Telefono via hotspot'),
                        valore: t('cb_mazzo_browser_d', 'Prima della lezione, in «Quiz con cartoncini» scegli «Telefono via hotspot» come sorgente video e premi «Prepara telefono». Apri la pagina sul telefono e attendi «Pronto per l’uso offline». Internet serve a scaricare o aggiornare la pagina. Il sito riceve i normali dati della visita, come l’indirizzo IP. Se cancelli i dati del sito, ripeti la preparazione.') }
                ] },
            { id: 'cb-mazzo-hotspot', largo: true, titolo: t('cb_mazzo_hotspot', 'Dal telefono al portatile via hotspot'),
                testo: t('cb_mazzo_hotspot_d', 'In aula, attiva l’hotspot del telefono e collegavi il portatile. Con la pagina già preparata bastano i due dispositivi e la loro rete Wi-Fi.'),
                dati: [
                    { etichetta: t('cb_mazzo_invito', '1. Invito sul portatile'),
                        valore: t('cb_mazzo_invito_d', 'Premi «Abbina via hotspot». Inquadra il QR con il telefono, aprilo nello stesso browser usato per la preparazione e consenti l’accesso alla fotocamera. La parte dell’indirizzo dopo # contiene i dati dell’invito e viene letta solo sul telefono.') },
                    { etichetta: t('cb_mazzo_conferma', '2. Conferma sul telefono'),
                        valore: t('cb_mazzo_conferma_d', 'Sul portatile premi «Leggi la conferma con la webcam» e mostra il QR del telefono alla webcam. MappAI controlla che corrisponda all’invito e chiude la webcam. Ora puoi girare il telefono verso la classe.') },
                    { etichetta: t('cb_mazzo_video', '3. Scansione in classe'),
                        valore: t('cb_mazzo_video_d', 'WebRTC trasmette il video dal telefono direttamente al portatile. Sullo stesso Wi-Fi viaggiano i comandi per aprire e chiudere i giri, il testo della domanda, lo stato del giro e il numero di schede lette. I due QR permettono di collegarsi senza un server di abbinamento o di inoltro.') },
                    { etichetta: t('cb_mazzo_locale', '4. Salvataggio locale'),
                        valore: t('cb_mazzo_locale_d', 'Sul portatile MappAI analizza i fotogrammi in memoria e salva il numero del cartoncino e la scelta. Lo scanner non registra il video e non invia immagini, nomi o risposte al sito o a servizi di intelligenza artificiale. La finestra di prova conserva le sue raccolte in un registro locale separato.') }
                ] },
            { id: 'cb-mazzo-risultati', largo: true, titolo: t('cb_mazzo_risultati', 'Rivedi le risposte'),
                testo: t('cb_mazzo_risultati_d', 'Per le raccolte avviate da INSEGNA, apri «Risultati cartoncini» e scegli classe e materia. Le risposte restano sul portatile anche quando cambi domanda o chiudi il quiz.'),
                dati: [
                    { etichetta: t('cb_mazzo_quiz', 'Quiz a risposta singola'),
                        valore: t('cb_mazzo_quiz_d', 'Per ogni allievo vedi 1 punto per la risposta corretta e 0 per quella errata. Le risposte mancanti sono indicate a parte.') },
                    { etichetta: t('cb_mazzo_sondaggio', 'Sondaggio a scelta multipla'),
                        valore: t('cb_mazzo_sondaggio_d', 'Vedi le lettere scelte da ogni allievo e i totali per opzione. Ogni cartoncino conta una sola volta per lettera, senza punteggio.') }
                ] }
        ];
        return s;
    }

    function latiCartoncini() {
        return [{ valore: 'lungo', etichetta: t('cb_cartoncini_lungo', 'Lato lungo') },
            { valore: 'corto', etichetta: t('cb_cartoncini_corto', 'Lato corto') }];
    }

    let aggiornamentoCartoncino = 0;
    async function aggiornaFacceCartoncino(box) {
        const generation = ++aggiornamentoCartoncino;
        const {numero, lato} = _st.mazzo;
        const titolo = box.querySelector('[data-sez="cb-mazzo"] > .mm-sez__t');
        if (titolo) {
            titolo.setAttribute('aria-live', 'polite');
            titolo.textContent = t('cb_card', 'Cartoncino') + ' ' + numero;
        }
        const facce = ['fronte', 'retro'].map(face => box.querySelector('[data-sez="cb-mazzo-' + face + '"] .mm-fig'));
        if (facce.some(face => !face) || !window.MappAIStampaCartoncini || !window.pdfjsLib) return;
        let doc;
        try {
            const pdf = await window.MappAIStampaCartoncini.genera(lato, {numero});
            if (generation !== aggiornamentoCartoncino || !box.isConnected) return;
            const data = pdf.output('arraybuffer');
            doc = await window.pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
            const canvases = await Promise.all(facce.map(async (face, i) => {
                const page = await doc.getPage(i + 1);
                const viewport = page.getViewport({scale: .8});
                const canvas = face.ownerDocument.createElement('canvas');
                canvas.className = face.className;
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                canvas.setAttribute('role', 'img');
                canvas.setAttribute('aria-label', (i ? t('cb_card_back', 'Retro') : t('cb_card_front', 'Fronte')) + ' · ' + t('cb_card', 'Cartoncino') + ' ' + numero);
                await page.render({viewport, canvasContext: canvas.getContext('2d')}).promise;
                return canvas;
            }));
            if (generation === aggiornamentoCartoncino && box.isConnected) facce.forEach((face,i) => face.replaceWith(canvases[i]));
        } catch (error) {
            if (generation === aggiornamentoCartoncino && box.isConnected) toast(t('cb_card_preview_error', 'Anteprima del cartoncino non disponibile.'), 'warning');
        } finally { await doc?.destroy(); }
    }

    async function stampaCartoncini(anteprima, diretta) {
        var scelta = diretta || await MM().open({
            titolo: t('cb_stampa_cartoncini', 'Stampa cartoncini'), icona: 'printer', taglia: 's',
            sezioni: [{ testo: t('cb_cartoncini_istruzioni', '30 cartoncini su 30 fogli A4. Scegli il lato su cui giri il foglio. Nella finestra di stampa usa lo stesso lato e la scala 100%.'),
                campi: [{ id: 'lato', tipo: 'scelta', etichetta: t('cb_cartoncini_lato', 'Ribaltamento fronte-retro'), valore: anteprima?.lato || 'lungo',
                    opzioni: latiCartoncini() }, ...(anteprima ? [{ id: 'ambito', tipo: 'scelta', etichetta: t('cb_card_pages', 'Fogli'), valore: 'mazzo', opzioni: [
                        {valore: 'mazzo', etichetta: t('cb_card_deck', 'Mazzo completo')},
                        {valore: 'singolo', etichetta: t('cb_card', 'Cartoncino') + ' ' + anteprima.numero},
                        {valore: 'prova', etichetta: t('cb_card_test_sheet', 'Foglio di prova')}
                    ] }] : [])] }],
            azioni: [{ id: 'annulla', etichetta: t('mm_annulla', 'Annulla') },
                { id: 'stampa', etichetta: t('cb_stampa_cartoncini', 'Stampa cartoncini'), icona: 'printer', soloIcona: true },
                { id: 'pdf', etichetta: 'PDF', ruolo: 'primario', menuPdf: true }]
        });
        if (!scelta || !['pdf', 'stampa'].includes(scelta.azione)) return;
        try {
            var lato = scelta.valori.lato;
            var ambito = scelta.valori.ambito || 'mazzo';
            var opzioni = anteprima && ambito !== 'mazzo' ? {numero: anteprima.numero, prova: ambito === 'prova'} : undefined;
            var parte = !opzioni ? 'cartoncini' : (opzioni.prova ? 'prova-cartoncino-' : 'cartoncino-') + opzioni.numero;
            var proposto = 'MappAI-' + parte + '-A4-lato-' + lato + '.pdf';
            if (scelta.azione === 'stampa') {
                var fogli = await window.MappAIStampaCartoncini.genera(lato, opzioni);
                await window.MappAIDocBar.stampaPdf(fogli, proposto);
                return;
            }
            var nome = scelta.destinazionePdf === 'scarica' ? proposto : await window.MappAINomePdf.scegli(proposto);
            if (!nome) return;
            var pdf = await window.MappAIStampaCartoncini.genera(lato, opzioni);
            await window.MappAINomePdf.scarica(nome, pdf.output('blob'));
        } catch (e) {
            toast(t('cb_cartoncini_errore', 'Impossibile creare il PDF dei cartoncini.'), 'error');
        }
    }

    function _vistaAllievi(s) {
        s.tabelle = [{
            id: 'tb-allievi', collassabile: false, ridimensionabile: false,
            statoColonne: _st.tabAllievi,
            vuota: t('cb_allievi_vuoto', 'Nessun profilo. Seleziona «Nuovo allievo» per aggiungerne uno.'),
            colonne: [
                { etichetta: t('cb_c_allievo', 'Allievo') },
                { etichetta: t('cb_c_classe', 'Classe') },
                { etichetta: t('cb_c_adattamento', 'Adattamento') },
                { etichetta: t('cls_sede', 'Sede') },
                ...(_st.dettagliAllievi ? [
                    { etichetta: t('cb_c_grado', 'Grado') },
                    { etichetta: t('cb_c_eta', 'Età') },
                    { etichetta: t('cb_c_note', 'Note per la taratura') }
                ] : []),
                { etichetta: '', larghezza: '52px', ordinabile: false }
            ],
            righe: _righeContesto().allievi
        }];
        const attivo = _allievo();
        const idAttivo = window.MappAIClasses?.activeStudentId?.();
        const indice = idAttivo ? _allievi().findIndex(p => p.profiloId === idAttivo) : -1;
        if (indice >= 0) {
            s.sezioni.push({ id: 'cb-attiva', titolo: attivo,
                rimandi: [{ id: 'stu-edit:' + indice, etichetta: t('stu_edit_title', 'Profilo allievo') + ' · ' + attivo,
                    soloIcona: true, icona: 'pencil', chiude: false }] });
        }
        s.azioni = [
            { id: 'ctx-generico', etichetta: t('cls_generic', 'Generico'), icona: 'circle-dashed', chiude: false },
            { id: 'colonne-allievi', etichetta: _st.dettagliAllievi ? t('cb_meno_colonne', 'Nascondi dettagli') : t('cb_piu_colonne', 'Mostra dettagli'), chiude: false },
            { id: 'nuovo-allievo', etichetta: t('cb_nuovo_allievo', 'Nuovo allievo'), icona: 'plus', ruolo: 'primario', chiude: false }
        ];
        s.nota = _notaContesto();
        return s;
    }

    async function apriRegistroConsumi() {
        const C = _UC();
        const scelta = await MM().open({
            titolo: t('cb_registro_consumi','Registro dei consumi'), taglia: 'l',
            suApertura(box) { box.classList.add('cb-registro'); },
            tabelle: [{
                id: 'ud-registro', ridimensionabile: false,
                colonne: [t('cb_progetto','Progetto'), 'Provider', t('cb_modello','Modello'), 'Token IN', 'Token OUT']
                    .map(etichetta => ({ etichetta })),
                righe: _st.ud.records.map(r => [r.project || '—', r.provider === 'infomaniak' ? 'Infomaniak' : 'Google Gemini',
                    r.model || '—', ...[r.inTok,r.outTok].map(n => r.usageKnown === false ? '—' : {testo:C.fmtTok(n),ordine:n})]),
                vuota: t('ud_empty_title','Nessun consumo registrato')
            }],
            azioni: [
                { id:'cartella', etichetta:t('ud_tip_folder','Apri la cartella del registro su disco'), icona:'folder-open' },
                { id:'fine', etichetta:t('mm_chiudi','Chiudi') }
            ]
        });
        if (scelta?.azione === 'cartella') {
            if (window.electronAPI?.usageOpenFolder) window.electronAPI.usageOpenFolder();
            else toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning');
        }
    }

    function _vistaConsumi(s) {
        if (_st.ud.stato !== 'pronto') {
            s.sezioni.push({
                id: 'ud-carico', nuda: true,
                testo: t('cb_ud_carico', 'Leggo il registro delle chiamate AI…')
            });
            return s;
        }
        s.sezioni.push({
            id: 'ud-filtri', colonna: 'filtri',
            campi: [
                {
                    id: 'ud-vista', tipo: 'scelta', valore: _st.ud.storico ? 'storico' : 'vault',
                    etichetta: t('cb_ud_vista', 'Mostra'), opzioni: [
                        { valore: 'vault', etichetta: t('cb_ud_vault', 'Progetti nel vault') },
                        { valore: 'storico', etichetta: t('cb_ud_storico', 'Mostra anche lo storico') }
                    ]
                },
                {
                    id: 'ud-ctx', tipo: 'scelta', valore: _st.ud.fCtx,
                    etichetta: t('cb_ud_f_ctx', 'Classe o allievo'), opzioni: _opzioniContesto()
                },
                {
                    id: 'ud-mat', tipo: 'scelta', valore: _st.ud.fMat,
                    etichetta: t('cb_ud_f_mat', 'Materia'), opzioni: _opzioniMateria()
                },
                {
                    id: 'ud-tasso', tipo: 'numero', larghezza: 'breve',
                    valore: (window.MappAIUsageDash && window.MappAIUsageDash.rate) ? window.MappAIUsageDash.rate() : 0.9,
                    /* Niente `aiuto` col nome ripetuto sotto: un campo con un valore
                       ha già il nome SOPRA (lo emette `campoHtml` del motore dal
                       16/8), e la copia sotto spingeva il campo fuori dalla riga
                       dei bottoni (packet 0087, 8/10). */
                    etichetta: '$→CHF', min: 0.1, max: 3
                }
            ],
            azioni: [
                { id: 'ud-stampa', etichetta: t('ud_tip_print', 'Genera il report stampabile'), icona: 'printer', soloIcona: true, chiude: false },
                { id: 'ud-aggiorna', etichetta: t('cb_ud_aggiorna', 'Aggiorna elenco'), icona: 'refresh-cw', soloIcona: true, chiude: false },
                { id: 'ud-registro', etichetta: t('cb_registro_consumi','Registro dei consumi'), icona: 'folder-open', soloIcona: true, chiude: false }
            ]
        });
        if (!_st.ud.vaultDisponibile) s.sezioni.push({ id: 'ud-vault-errore', nuda: true,
            testo: t('cb_ud_vault_errore', 'Elenco dei vault non disponibile. Premi Aggiorna elenco nell’app oppure scegli Mostra anche lo storico.') });
        s.tabelle = [_tabellaMappe()];
        s.tela = { id: 'ud', segnaposto: '' };
        s.nota = t('cb_ud_associazione', 'Sono inclusi solo i consumi associabili con certezza ai progetti elencati. “—” indica nessun consumo associato; le chiamate non attribuibili restano nello storico.') + ' ' +
            t('cb_ud_nota', 'I costi si calcolano qui dalle tariffe dei modelli: il registro salva solo i token, quindi correggere il tasso o un prezzo aggiorna anche lo storico.');
        return s;
    }

    /* ═══════════════════════════════════════════════════════════════════════
       LO SCHEMA
       ═══════════════════════════════════════════════════════════════════════ */
    /* «Uscire senza salvare?» si chiede solo se c'è qualcosa da perdere: il
       profilo a schermo diverso da quello su disco. Prima la domanda dipendeva
       dalla SEZIONE aperta (profilo = sempre, le altre = mai): dopo «Salva
       profilo» chiedeva lo stesso, e da un'altra sezione non chiedeva nemmeno
       con modifiche vere in sospeso (Giacomo, 4/9). Si legge al momento di
       uscire, per questo è una funzione e non un valore. */
    function _canon(o) {
        if (o === null || typeof o !== 'object') return o === undefined || o === '' ? null : o;
        if (Array.isArray(o)) return o.map(_canon);
        var out = {}; Object.keys(o).sort().forEach(function (k) { var v = _canon(o[k]); if (v !== null) out[k] = v; }); return out;
    }
    function _profiloSporco() {
        try {
            var TP = window.MappAITeacherProfile;
            if (!TP || !_st || !_st.profilo) return false;
            return JSON.stringify(_canon(_st.profilo)) !== JSON.stringify(_canon(TP.get()));
        } catch (e) { return false; }
    }

    function salvaMaterieProfilo(discipline) {
        const TP = window.MappAITeacherProfile, C = window.MappAIClasses;
        _st.profilo.discipline = discipline;
        TP.salva({ ...TP.get(), discipline });
        if (C) {
            const attiva = C.activeDiscipline();
            const inUso = C.disciplineChoices(C.getActive() || {}).includes(attiva);
            C.setActiveDiscipline(inUso ? attiva : '');
        }
    }

    function schema() {
        var s = {
            titolo: t('cb_titolo', 'Cabina'),
            navChiusa: !!_st.navChiusa,
            sottotitolo: t('cb_sub', 'Il tuo profilo, il contesto di lavoro e l’AI'),
            icona: 'sliders-horizontal', taglia: 'xl', layout: 'console', piena: true,
            invio: false, veloChiude: false, sporco: _profiloSporco,
            nav: VOCI.map(function (v) {
                if (v.gruppo) return { gruppo: t(v.gruppo, v.gruppoTesto) };
                return {
                    id: v.id, etichetta: t(v.chiave, v.testo), icona: v.icona,
                    sotto: v.sottoChiave ? t(v.sottoChiave, v.sottoTesto) : '',
                    classe: v.classe || '',
                    attiva: _st.voce === v.id
                };
            }),
            sezioni: [],
            azioni: []
        };

        if (_st.voce === 'profilo') {
            var TP = window.MappAITeacherProfile;
            if (!TP) {
                s.sezioni.push({ id: 'no-tp', nuda: true, testo: t('cb_no_profilo', 'Il modulo del profilo insegnante non è caricato.') });
                return s;
            }
            if (!_st.profilo) _st.profilo = JSON.parse(JSON.stringify(TP.get()));
            s.area = 'due';
            s.sezioni = TP.sezioni(_st.profilo);
            const [dati, sedi, materie] = s.sezioni;
            if (dati && sedi && materie) s.sezioni = [{ ...dati, titolo: t('cb_profilo_dati', 'Dati del docente'), colonne: 0,
                campi: [{ ...dati.campi[0], etichetta: t('cb_profilo_nome', 'Nome per i materiali') }],
                rimandi: [{ id: 'pr-modifica-nome', etichetta: t('cb_profilo_modifica', 'Modifica profilo'), chiude: false }],
                azioni: [{ id: 'salva-prof', etichetta: t('tp_save', 'Salva profilo'), ruolo: 'primario', icona: 'save', chiude: false }]
            }, { ...materie, id: 'pr-materie', titolo: t('cb_profilo_materie', 'Materie del profilo docente'),
                rimandi: [{ id: 'pr-modifica-materie', etichetta: t('cb_materie_modifica', 'Modifica materie insegnate'), chiude: false }],
                campi: [...materie.campi, { id: 'pr-materia', etichetta: t('cb_materia_nuova', 'Nuova materia') }],
                azioni: [{ id: 'pr-aggiungi-materia', etichetta: t('tp_materie_add','Aggiungi materia'), icona: 'plus', soloIcona: true, chiude: false }]
            }, { ...sedi, titolo: t('cb_profilo_sedi_anno', 'Sedi e anno scolastico'), campi: [...sedi.campi, dati.campi[1]] }];
            /* In coda al profilo, non dentro: `TP.sezioni` è la fonte condivisa
               col modale storico e queste non sono cose del docente, sono cose
               dell'installazione. Stanno QUI perché è la prima schermata che si
               apre — e perché la domanda «dove me li ha messi?» arriva a
               chiunque, mentre la finestra che risponde non aveva più un
               ingresso da nessuna parte. */
            s.sezioni.push(_sezCartelle());
            return s;
        }
        if (_st.voce === 'classi') return _vistaClassi(s);
        if (_st.voce === 'cartoncini') return _vistaCartoncini(s);
        if (_st.voce === 'allievi') return _vistaAllievi(s);
        if (_st.voce === 'aspetto') return _vistaAspetto(s);
        if (_st.voce === 'consumi') return _vistaConsumi(s);
        if (_st.voce === 'consigli') return _vistaConsigli(s);
        if (_st.voce === 'tutorial') return _vistaTutorial(s);
        if (_st.voce === 'guida-online') {
            s.sezioni = [{ id: 'guida-illustrata', titolo: t('cb_guida_illustrata', 'Guida illustrata'),
                azioni: [{ id: 'guida-web', etichetta: t('cb_guida_web', 'Apri la guida per i docenti'), icona: 'external-link', chiude: false }]
            }, ...schedeGuida()];
            return s;
        }
        if (_st.voce === 'termini') return _vistaTermini(s);
        if (_st.voce === 'privacy') return _vistaPrivacy(s);
        if (_st.voce === 'insegnai') return _vistaInsegnai(s);
        if (_st.voce === 'feedback') return _vistaFeedback(s);

        return _vistaAi(s);
    }

    /* ══ ASPETTO E LEGGIBILITÀ — il carattere dell'app (18/8) ═════════════
       Il carattere scelto qui vale per TUTTA l'app e per tutto ciò che l'app
       genera: le mappe, i quiz, le flashcard, le sintesi, i fogli stampabili.
       In ELABORA un singolo documento può avere il suo, che vince solo lì.

       ⚠️ Non c'è un riquadro di anteprima, ed è una scelta: la console È
       l'anteprima. Scegliendo un carattere cambia tutto quello che si sta
       guardando — la navigazione, i titoli, questa nota — cioè esattamente
       quello che cambierà lavorando. Un campione «Il pane della zia…» dentro un
       riquadro direbbe meno, e sarebbe una seconda superficie da tenere
       allineata al catalogo. */
    function _vistaAspetto(s) {
        var F = window.MappAIFont, C = window.MappAIFontCore;
        if (!F || !C) {
            s.sezioni.push({
                id: 'fn-no', nuda: true,
                testo: t('cb_fn_no', 'Il modulo dei caratteri non è caricato.')
            });
            return s;
        }
        var attivo = F.attivo();
        s.sezioni.push({
            id: 'fn-elenco',
            titolo: t('cb_fn_t', 'Carattere dell’app'),
            testo: t('cb_fn_d', 'Vale per l’interfaccia e per tutto quello che MappAI produce: mappe, quiz, flashcard, sintesi e fogli da stampare.'),
            largo: true,
            voci: C.elenco().map(function (f) {
                var note = [];
                if (!f.corsivo) note.push(t('cb_fn_no_corsivo', 'senza corsivo'));
                return {
                    id: 'fn:' + f.id,
                    etichetta: f.etichetta,
                    sotto: f.descrizione,
                    icona: f.id === attivo ? 'check' : 'type',
                    attiva: f.id === attivo,
                    badge: f.id === attivo ? t('cb_fn_in_uso', 'in uso')
                        : (note.length ? note.join(' · ') : ''),
                    /* `chiude:false`: scegliere un carattere non è uscire dalla
                       Cabina — si prova, si guarda, si cambia idea. Ed è anche
                       il modo in cui la console diventa l'anteprima. */
                    chiude: false
                };
            })
        });
        /* Il corsivo NON è un dettaglio tipografico: nei fogli dei quiz la
           spiegazione della risposta è in corsivo. Dove il carattere non ce
           l'ha, il browser inclina il tondo — si può fare, ma va detto invece
           che promesso. */
        if (!C.haCorsivo(attivo)) {
            s.sezioni.push({
                id: 'fn-corsivo', nuda: true, largo: true,
                testo: t('cb_fn_corsivo_avviso', 'Questo carattere non ha un corsivo suo: dove serve (la spiegazione di una risposta nei quiz) il testo viene inclinato dal computer.')
            });
        }
        const lingue = [{valore:'it',etichetta:'Italiano'}, {valore:'en',etichetta:'English'}];
        s.sezioni.push({
            id: 'cb-testo-lingue', titolo: t('cb_text_languages', 'Testo e lingue'), largo: true,
            campi: [
                { id: 'testo-grande', tipo: 'scelta', etichetta: t('cb_text_size', 'Testo dei campi e contenuti'),
                    valore: localStorage.getItem('mappai_testo_grande') === '1' ? 'grande' : 'standard', opzioni: [
                        { valore: 'standard', etichetta: t('cb_text_standard', 'Standard') }, { valore: 'grande', etichetta: t('cb_text_large', 'Grande') }] },
                { id: 'lingua-app', tipo: 'scelta', etichetta: t('cb_interface_language', 'Lingua dell’interfaccia'),
                    valore: window.currentLanguage || 'it', opzioni: lingue },
                { id: 'lingua-mappa', tipo: 'scelta', etichetta: t('ui_map_lang_label', 'Lingua delle mappe'),
                    valore: localStorage.getItem('mappai_map_language') || 'ui', opzioni: [
                        { valore: 'ui', etichetta: t('ui_map_lang_ui', 'Come l’interfaccia') }, ...lingue,
                        { valore: 'auto', etichetta: t('ui_map_lang_auto', 'Lingua delle fonti') }] }
            ]
        });
        s.nota = t('cb_fn_nota', 'I caratteri sono installati dentro MappAI: funzionano anche senza collegamento a internet. In ELABORA puoi dare a un singolo documento un carattere diverso da questo.');
        return s;
    }

    /* ══ IMPOSTAZIONI AI — l'ultimo ponte, chiuso (13/8) ═══════════════════
       Era l'unica voce che apriva ancora la finestra storica. Ora i comandi
       vivono nell'area della console.

       ⚠️ I comandi NON sono riscritti come schema: si SPOSTANO. Provider,
       chiave, Product ID, modello e listino sono cablati per ID a una dozzina
       di funzioni globali (`switchAIProvider`, `refreshGeminiModels`,
       `saveApiKey`, `updateModelCapabilities`…) e a `changeLanguage`, che li
       cerca nel documento. Ricostruirli come dati vorrebbe dire due superfici
       con gli stessi id — la trappola che il bento di CREA evita nello stesso
       modo, montando gli elementi VERI invece di copiarli.
       Conseguenza da sapere: gli elementi vanno RESTITUITI al loro posto
       quando la console si chiude, o alla riapertura non esisterebbero più
       (il motore butta via il riquadro, e con lui tutto ciò che contiene). */
    function _vistaAi(s) {
        /* `forma: 'colonna'`: la tela centra il contenuto (nasce per UN pezzo,
           il cruscotto dei consumi). Qui dentro ne spostiamo TRE, e centrati
           finivano in fila — provider e chiave in una colonna stretta a destra,
           la lingua a mezz'altezza, 300px di vuoto in cima. */
        s.tela = { id: 'ai', segnaposto: '', forma: 'colonna' };
        s.nota = t('cb_ai_nota', 'Le chiavi restano su questo computer: non vengono mai inviate se non al provider che scegli qui.');
        return s;
    }

    /* Dove stavano prima: un segnaposto vuoto nel modale storico, così il
       ritorno è esatto anche se nel frattempo il markup attorno è cambiato. */
    var _aiSegno = null, _aiPezzi = null, _chiudiMenuModelli = null;
    function _aiCorpo() {
        var m = document.getElementById('config-ai-modal');
        if (!m) return null;
        /* il corpo è tutto ciò che sta nel riquadro TRANNE la × e il titolo:
           quelli la console ce li ha già, e ripeterli sarebbe due volte lo
           stesso comando nella stessa schermata */
        var riquadro = m.firstElementChild;
        if (!riquadro) return null;
        var pezzi = [];
        for (var i = 0; i < riquadro.children.length; i++) {
            var el = riquadro.children[i];
            if (el.tagName === 'BUTTON' || el.tagName === 'H2' || el.querySelector('#lang-btn-it, #map-language-select')) continue;
            pezzi.push(el);
        }
        return { riquadro: riquadro, pezzi: pezzi };
    }
    // Usa i controlli esistenti con i loro listener. Le sole aggiunte della
    // Cabina vengono rimosse prima di restituire il form al modale.
    function organizzaAi(host) {
        const google = host.querySelector?.('#gemini-api-key-container');
        const token = host.querySelector?.('#infomaniak-api-key-container');
        if (!google || !token) return null;
        const doc = host.ownerDocument;
        const accesso = doc.createElement('section');
        accesso.className = 'cb-accesso';
        const titoli = [];
        function titolo(card, testo) {
            if (!card) return;
            const h = doc.createElement('h2');
            h.textContent = testo;
            h.className = 'cb-titolo';
            card.prepend(h);
            titoli.push(h);
        }
        google.before(accesso);
        accesso.append(google, token);
        titolo(accesso, t('cb_accesso_ai', 'Dati di accesso'));
        titolo(google, 'Google Gemini');
        titolo(token, 'Infomaniak');
        titolo(host.querySelector('#pricing-legend'), t('cb_tariffe_ai', 'Tariffe e informazioni sul provider'));
        const pulsanti = [...host.querySelectorAll('#provider-google,#provider-infomaniak')];
        function selezione() {
            for (const b of pulsanti) {
                b.setAttribute('aria-pressed', String(b.classList.contains('bg-white')));
                if (b.textContent.startsWith('✅')) b.textContent = b.textContent.replace(/^✅\s*/, '');
                b.dataset.misura = b.textContent.trim();
            }
        }
        const observer = new MutationObserver(selezione);
        pulsanti.forEach(b => observer.observe(b, {childList: true, attributes: true, attributeFilter: ['class']}));
        selezione();
        return () => {
            observer.disconnect();
            pulsanti.forEach(b => {
                b.removeAttribute('aria-pressed');
                delete b.dataset.misura;
            });
            titoli.forEach(h => h.remove());
            accesso.replaceWith(google, token);
        };
    }
    var smontaAi = null;
    function _portaAi(host) {
        var c = _aiCorpo();
        if (!c || !c.pezzi.length) {
            host.textContent = t('cb_ai_no_dom', 'I comandi delle impostazioni AI non sono caricati.');
            return;
        }
        if (!_aiSegno) {
            _aiSegno = document.createComment(' comandi AI: ora nella Cabina ');
            c.riquadro.insertBefore(_aiSegno, c.pezzi[0]);
        }
        /* ⚠️ Si ricordano I PEZZI, non «il contenuto della tela»: quando la
           restituzione parte, la tela può già essere di un'altra vista o non
           esistere più (misurato — cambiando vista i comandi restavano orfani
           in un riquadro buttato via, e alla riapertura la Cabina mostrava una
           schermata muta). Coi nodi in mano il ritorno è esatto comunque. */
        _aiPezzi = c.pezzi.slice();
        /* ORDINE di lettura: prima quello per cui si apre questa vista
           (provider · chiave · modello), poi le due righe della lingua, che
           riguardano l'app intera. Nel modale storico stavano in cima perché
           erano due righe sottili sopra un form; qui, a tutta larghezza,
           mettevano l'essenziale sotto la piega. Si RIORDINA l'append, non il
           markup: gli elementi restano gli stessi e tornano al loro posto. */
        var ordinati = c.pezzi.slice().sort(function (a, b) {
            var pa = a.querySelector && a.querySelector('#provider-google') ? 0 : 1;
            var pb = b.querySelector && b.querySelector('#provider-google') ? 0 : 1;
            return pa - pb;
        });
        for (var i = 0; i < ordinati.length; i++) host.appendChild(ordinati[i]);
        smontaAi = organizzaAi(host);
        _chiudiMenuModelli = window.MappAIModelliUI?.montaMenuCabina?.(host);
        /* Il modale storico non si apre più da nessuna parte, ma resta nel DOM
           col suo velo: senza questo, un click a vuoto lo riporterebbe davanti. */
        var m = document.getElementById('config-ai-modal');
        if (m) m.classList.add('hidden');
        if (window.safeCreateIcons) window.safeCreateIcons();
    }

    function _restituisciAi() {
        smontaAi?.(); smontaAi = null;
        _chiudiMenuModelli?.(); _chiudiMenuModelli = null;
        if (!_aiSegno || !_aiSegno.parentNode || !_aiPezzi) { _aiSegno = null; _aiPezzi = null; return; }
        for (var i = 0; i < _aiPezzi.length; i++) _aiSegno.parentNode.insertBefore(_aiPezzi[i], _aiSegno);
        _aiSegno.parentNode.removeChild(_aiSegno);
        _aiSegno = null; _aiPezzi = null;
    }

    /* Ridisegnare la console è sempre due cose: rimontare lo schema e
       ripopolare la tela — che il motore non sa disegnare e quindi non
       ridisegna da sé. Passare da una parte sola lascia il cruscotto vuoto. */
    function _ridisegna() {
        if (!_st || !_st.rid) return null;
        // Se cambia il profilo selezionato, la stessa riga deve rimanere sotto
        // il puntatore anche nei due pannelli scorrevoli del layout compatto.
        const prima = typeof document !== 'undefined' && document.querySelector?.('.cb-kit');
        const posizioni = [];
        if (prima && prima.dataset.pagina === _st.voce) {
            const pannelli = ['.mm-body--console', '.mm-console__area', '.mm-console__side'];
            if (VISTE_PROFILI.includes(_st.voce)) pannelli.push('.mm-tab-wrap');
            for (const selettore of pannelli) {
                const y = prima.querySelector(selettore)?.scrollTop;
                if (y) posizioni.push([selettore, y]);
            }
        }
        var box = _st.rid(schema());
        _riempiTela(box);
        for (const [selettore, y] of posizioni) {
            const pannello = box?.querySelector(selettore);
            if (pannello) pannello.scrollTop = y;
        }
        _inVista(box);
        return box;
    }

    /* 0076: chi apre la Cabina per un motivo preciso (il cassetto pieno, il
       preavviso dell'80%) chiede anche la SEZIONE: `apri('profilo', { sezione:
       'pr-cartelle' })` porta «Gestione cartelle» in vista, che sta in coda al
       profilo. La sezione si ridisegna quando la cartella è stata letta: si
       riporta in vista fino a quel ridisegno, poi si lascia scorrere chi legge. */
    function _inVista(box) {
        if (!_st || !_st.sezione || !box || !box.querySelector) return;
        try {
            var el = box.querySelector('[data-sez="' + _st.sezione + '"]');
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
        } catch (e) { }
        if (_st.voce !== 'profilo' || (_st.cart && (_st.cart.stato === 'pronto' || _st.cart.stato === 'nonapp'))) _st.sezione = null;
    }

    function apri(voce, opts) {
        if (!MM()) { if (window.showTeacherProfileModal) window.showTeacherProfileModal(); return; }
        _st = _vuoto();
        _st.sezione = (opts && opts.sezione) ? String(opts.sezione) : null;
        _st.cartAperta = _st.sezione === 'pr-cartelle';
        var v = ALIAS[voce] || voce;
        _st.voce = IDS.indexOf(v) >= 0 ? v : 'profilo';
        var s = schema();

        /* Dice alla veste «manifesto» che console è questa: qui il pallino in
           testata è ACCESO e chiude, mentre in ogni altra console è il bottone
           che porta QUI. Nessuna forma del rail si accende: la Cabina non è una
           delle tre modalità di lavoro, è il pallino. */
        try { document.documentElement.dataset.manSezionePendente = 'cabina'; } catch (e) { }

        /* La lettura del registro parte da QUI, non prima di `open()`: se
           finisse mentre la finestra non è ancora montata, `_ridisegna` non
           avrebbe la funzione con cui rimontarla e la vista resterebbe per
           sempre su «Leggo il registro…». */
        s.suApertura = function (box, ridisegna) {
            _st.rid = ridisegna;
            _riempiTela(box);
            _inVista(box);
            if (_st.voce === 'consumi') _caricaConsumi();
            if (_st.voce === 'feedback') _caricaErrori();
            if (_st.voce === 'profilo') _caricaCartelle();
        };

        s.suAzione = function (ev, box, ridisegna) {
            var id = ev.azione;
            _st.rid = ridisegna;

            /* Il profilo si porta dietro quello che è stato scritto: cambiando
               vista non si perde, e tornando indietro è ancora lì. */
            if (_st.voce === 'profilo' && _st.profilo && window.MappAITeacherProfile) {
                window.MappAITeacherProfile.assorbi(_st.profilo, ev.valori);
            }

            /* ⚠️ Ogni comando di questa vista RIDISEGNA (scegliere la categoria,
               inviare): senza raccogliere il campo prima, il testo scritto
               sparirebbe al primo clic — il riquadro viene ricostruito da capo
               e il valore lo porta lo SCHEMA, non il DOM. */
            if (_st.voce === 'feedback' && ev.valori && ev.valori['fb-txt'] !== undefined) {
                _st.fb.testo = ev.valori['fb-txt'];
            }

            if (id === 'guida-web') { _apriEsterno(GUIDA_DOCENTI_URL); return; }
            if (id.startsWith('percorso:') && window.MappAITeach?.setMode) {
                vaiDallaCabina(box, () => window.MappAITeach.setMode(id.slice('percorso:'.length)));
                return;
            }
            if (id === '__nav') {
                if (_st.voce === 'ai') _restituisciAi();
                _st.voce = ev.voce;
                if (_st.voce === 'consumi') _caricaConsumi();
                if (_st.voce === 'feedback') _caricaErrori();
                if (_st.voce === 'profilo') _caricaCartelle();
                _ridisegna();
                return;
            }
            /* ESC A STRATI: se da qui è stata aperta una finestra non ancora
               migrata (che il motore non conosce e non ha nella sua pila), il
               primo ESC chiude quella. Senza, chiuderebbe la console SOTTO e
               lascerebbe l'altra sospesa per aria. */
            if (id === '__esc') {
                var chiudi = _legacySopra();
                if (chiudi) { chiudi(); return false; }
                return;                                   // ESC chiude la console
            }

            if (id === '__campo') {
                if (_st.voce === 'cartoncini' && ev.valori) {
                    if (ev.campo === 'mazzo-numero') _st.mazzo.numero = Number(ev.valori[ev.campo]);
                    aggiornaFacceCartoncino(box);
                }
                if (_st.voce === 'aspetto' && ev.valori) {
                    if (ev.campo === 'testo-grande') {
                        const grande = ev.valori[ev.campo] === 'grande';
                        localStorage.setItem('mappai_testo_grande', grande ? '1' : '0');
                        document.documentElement.toggleAttribute('data-testo-grande', grande);
                    }
                    if (ev.campo === 'lingua-app') {
                        window.changeLanguage(ev.valori[ev.campo]);
                        _ridisegna()?.querySelector('#cabina-lingua-app')?.focus({preventScroll:true});
                    }
                    if (ev.campo === 'lingua-mappa') {
                        localStorage.setItem('mappai_map_language', ev.valori[ev.campo]);
                        const select = document.getElementById('map-language-select');
                        if (select) select.value = ev.valori[ev.campo];
                    }
                }
                if (_st.voce === 'consumi') {
                    var v2 = ev.valori || {};
                    if (ev.campo === 'ud-vista') { _st.ud.storico = v2['ud-vista'] === 'storico'; _st.ud.sel = ''; _st.ud.drill = null; }
                    if (ev.campo === 'ud-ctx') { _st.ud.fCtx = v2['ud-ctx'] || ''; _st.ud.sel = ''; _st.ud.drill = null; }
                    if (ev.campo === 'ud-mat') { _st.ud.fMat = v2['ud-mat'] || ''; _st.ud.sel = ''; _st.ud.drill = null; }
                    if (ev.campo === 'ud-tasso' && window.MappAIUsageDash) window.MappAIUsageDash.setRate(v2['ud-tasso']);
                    _st.ud.scrollY = _st.ud.scrollX = 0;
                    _ridisegna()?.querySelector(ev.campo === 'ud-tasso' ? '#mmf-ud-tasso' : '#cabina-' + ev.campo)?.focus({preventScroll:true});
                }
                return;
            }
            if (_st.voce === 'profilo' && window.MappAITeacherProfile &&
                (id.indexOf('__piu-') === 0 || id.indexOf('__via-') === 0)) {
                return window.MappAITeacherProfile.comandoElenco(_st.profilo, id, function () { _ridisegna(); });
            }
            if (_st.voce === 'profilo' && id === 'pr-modifica-nome') {
                const titolo = t('cb_profilo_elimina', 'Elimina profilo');
                return window.MappAIModal.conferma({ titolo, conferma: titolo, distruttivo: true,
                    testo: t('cb_profilo_elimina_avviso','Il nome per i materiali verrà svuotato.') }).then(si => {
                    if (!si || !_st) return;
                    const TP = window.MappAITeacherProfile;
                    _st.profilo.nickname = '';
                    TP.salva({ ...TP.get(), nickname: '' });
                    _ridisegna()?.querySelector('[data-azione="pr-modifica-nome"]')?.focus();
                });
            }
            if (_st.voce === 'profilo' && id === 'pr-aggiungi-materia') {
                const nome = String(ev.valori?.['pr-materia'] || '').trim();
                if (!nome || _st.profilo.discipline.includes(nome)) return;
                salvaMaterieProfilo([..._st.profilo.discipline, nome]);
                _ridisegna()?.querySelector('[data-campo="pr-materia"]')?.focus();
                return;
            }
            if (_st.voce === 'profilo' && id === 'pr-modifica-materie') {
                const elenco = _st.profilo.discipline.slice(), modifica = t('cb_materie_modifica', 'Modifica materie insegnate');
                return window.MappAIModal.open({ titolo: modifica, icona: 'pencil', invio: false,
                    sezioni: [elenco.length ? { testo: t('cb_materie_scegli','Seleziona le materie da rimuovere dal profilo docente.'),
                        campi: elenco.map((etichetta, i) => ({ id: 'materia-' + i, tipo: 'spunta', etichetta })) }
                        : { testo: t('cb_materie_vuote', 'Il profilo docente non ha materie.') }],
                    azioni: [{ id: 'no', etichetta: t('mm_annulla', 'Annulla') }, ...(elenco.length ? [
                        { id: 'elimina', etichetta: t('cb_materie_conferma', 'Conferma eliminazioni'), ruolo: 'distruttivo' }] : [])]
                }).then(r => {
                    if (r?.azione !== 'elimina' || !_st) return;
                    salvaMaterieProfilo(elenco.filter((_, i) => !r.valori['materia-' + i]));
                    _ridisegna()?.querySelector('[data-azione="pr-modifica-materie"]')?.focus();
                });
            }
            /* Il carattere dell'app. `imposta` scrive, applica e annuncia;
               qui basta ridisegnare, così la spunta si sposta e la console si
               ridisegna NEL carattere nuovo — che è l'anteprima. */
            if (id.indexOf('fn:') === 0) {
                if (window.MappAIFont) window.MappAIFont.imposta(id.slice(3));
                _ridisegna();
                return;
            }
            if (id === 'salva-prof') {
                window.MappAITeacherProfile.salva(_st.profilo);
                /* riletto dallo store: quello che resta a schermo è quello che
                   è finito su disco, non quello che si era digitato */
                _st.profilo = JSON.parse(JSON.stringify(window.MappAITeacherProfile.get()));
                toast(t('tp_saved', 'Profilo insegnante salvato.'), 'success');
                _ridisegna();
                return;
            }

            // ── Allievi & Classi ───────────────────────────────────────────
            if (id === 'anno-archivia' || id === 'anno-archivio') {
                const op = id === 'anno-archivia' ? archiviaClasse() : archivioClassi();
                op.catch(e => toast(e.message, 'error'));
                return;
            }
            if (id === 'stampa-cartoncini') { stampaCartoncini(_st.voce === 'cartoncini' ? {..._st.mazzo} : null); return; }
            if (id.indexOf('cls-edit:') === 0) {
                if (window.MappAIClasses && window.MappAIClasses.openClassEdit) {
                    window.MappAIClasses.openClassEdit(id.slice(9));
                    _alza('#class-accounts-modal');
                }
                return;
            }
            if (id.indexOf('stu-edit:') === 0) {
                if (window.MappAIClasses && window.MappAIClasses.openStudentEdit) {
                    window.MappAIClasses.openStudentEdit(parseInt(id.slice(9), 10));
                    _alza('#class-accounts-modal');
                }
                return;
            }
            if (id.indexOf('cls:') === 0) {
                try { window.MappAIClasses.setActive(id.slice(4)); } catch (e) { }
                _ridisegna()?.querySelector('.cb-scelta[aria-pressed="true"]')?.focus({ preventScroll: true });
                return;
            }
            if (id.indexOf('stu:') === 0) {
                var p = _allievi()[parseInt(id.slice(4), 10)];
                if (p && window.MappAIClasses && window.MappAIClasses.setActiveStudent) {
                    window.MappAIClasses.setActiveStudent(p);
                    toast(t('stu_activated', 'Scheda attiva per la taratura.'), 'success');
                }
                _ridisegna()?.querySelector('.cb-scelta[aria-pressed="true"]')?.focus({ preventScroll: true });
                return;
            }
            if (id === 'ctx-generico') {
                try {
                    if (window.MappAIClasses.setActiveStudent) window.MappAIClasses.setActiveStudent(null);
                    window.MappAIClasses.setActive('');
                } catch (e) { }
                _ridisegna();
                return;
            }
            if (id === 'nuova-classe') {
                if (window.MappAIClasses && window.MappAIClasses.openClassCreate) {
                    window.MappAIClasses.openClassCreate(); _alza('#class-accounts-modal');
                }
                return;
            }
            if (id === 'colonne-allievi') {
                _st.dettagliAllievi = !_st.dettagliAllievi;
                // Grado, età e note non sono ordinabili quando sono nascosti.
                if (!_st.dettagliAllievi && _st.tabAllievi.ordine.colonna >= 4) {
                    _st.tabAllievi.ordine = { colonna: 0, verso: 1 };
                }
                _ridisegna()?.querySelector('[data-azione="colonne-allievi"]')?.focus({preventScroll:true});
                return;
            }
            if (id === 'nuovo-allievo') {
                if (window.MappAIClasses && window.MappAIClasses.openStudentCreate) {
                    window.MappAIClasses.openStudentCreate(); _alza('#class-accounts-modal');
                }
                return;
            }

            // ── Consumi ────────────────────────────────────────────────────
            if (id === 'ud-aggiorna') {
                _st.ud.stato = 'vuoto'; _st.ud.sel = ''; _st.ud.drill = null;
                _caricaConsumi(); _ridisegna(); return;
            }
            if (id.indexOf('udp:') === 0) {
                var k = id.slice(4);
                const wrap = box?.querySelector('[data-sez="ud-mappe"] .mm-tab-wrap');
                _st.ud.scrollY = wrap?.scrollTop;
                _st.ud.scrollX = wrap?.scrollLeft;
                _st.ud.sel = k;
                _st.ud.drill = null;
                _ridisegna()?.querySelector('[name="cb-ud-progetto"]:checked')?.focus({preventScroll:true});
                return;
            }
            if (id === 'ud-stampa') {
                if (window.MappAIUsageDash && window.MappAIUsageDash.printReport) {
                    window.MappAIUsageDash.printReport(_recordFiltrati(true), _etichettaSelezione());
                }
                return;
            }
            if (id === 'ud-registro') { apriRegistroConsumi(); return; }
            if (id === 'apri-cartella-consumi') {
                if (window.electronAPI && window.electronAPI.usageOpenFolder) window.electronAPI.usageOpenFolder();
                else toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning');
                return;
            }
            if (id === 'vai-consumi') { _st.voce = 'consumi'; _caricaConsumi(); _ridisegna(); return; }

            // ── Ponti verso le finestre non ancora migrate ──────────────────
            if (id === 'apri-guida') {
                if (window.showAppGuide) { window.showAppGuide(); _alza('#app-guide-modal'); }
                return;
            }
            if (id === 'apri-consigli') {
                if (window.showAppTutorial) { window.showAppTutorial(); _alza('#app-tutorial-modal'); }
                return;
            }
            // ── Segnalazione ────────────────────────────────────────────────
            if (id.indexOf('fb-cat:') === 0) {
                _st.fb.cat = id.slice(7);
                _ridisegna();
                return;
            }
            if (id === 'fb-invia') {
                if (!window.inviaSegnalazione) {
                    toast(t('cb_fb_no_modulo', 'Il modulo di segnalazione non è caricato.'), 'warning');
                    return;
                }
                window.inviaSegnalazione(_st.fb.cat, _st.fb.testo).then(function (partita) {
                    if (!partita) return;          // testo vuoto: l'avviso l'ha già dato
                    _st.fb = { cat: 'ui', testo: '' };
                    _ridisegna();
                });
                return;
            }

            // ── Gestione cartelle ───────────────────────────────────────────
            if (id === 'cart-apri') {
                if (window.electronAPI && window.electronAPI.filesOpenRoot) window.electronAPI.filesOpenRoot();
                else toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning');
                return;
            }
            if (id === 'cart-cambia') {
                if (window.MappAIFiles && window.MappAIFiles.openSettings) {
                    window.MappAIFiles.openSettings();
                    _alza('.mappai-files-overlay');
                    /* La posizione può cambiare lì dentro, e quella finestra non
                       avvisa nessuno quando si chiude (× · velo · ESC): si
                       aspetta che sparisca dal DOM e si rilegge. Senza, il
                       riquadro continuerebbe a dichiarare il percorso VECCHIO
                       dopo che i file sono già stati spostati. */
                    _quandoChiusaCartelle();
                } else toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning');
                return;
            }

            // 0104 (ADR 0023): la struttura della beta.8, avanti e indietro
            if (id === 'cart-indietro') {
                var api0104 = window.electronAPI;
                if (!api0104 || !api0104.strutturaTornaIndietro) { toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning'); return; }
                MM().conferma({
                    titolo: t('cb_ro_torna', 'Torna alla struttura di prima'),
                    testo: t('cb_ro_torna_d', 'Rimetto le cartelle dove stavano prima della beta.8. Poi l’app non riorganizza più finché non lo chiedi.'),
                    conferma: t('cb_ro_torna_si', 'Torna indietro')
                }).then(function (si) {
                    if (!si) return null;
                    return api0104.strutturaTornaIndietro().then(function (r) {
                        if (!r || !r.ok) { toast(t('cb_ro_torna_ko', 'Non sono riuscito a tornare indietro: ') + ((r && r.error) || ''), 'error'); return; }
                        var fine = function () {
                            toast(t('cb_ro_torna_ok', 'Cartelle rimesse come prima: {n}.').replace('{n}', r.fatti) +
                                (r.conflitti || r.falliti ? ' ' + t('cb_ro_torna_resto', 'Alcune sono rimaste dov’erano: lo dice la riga «Riorganizzazione».') : ''), 'success');
                            _st.cart.stato = 'vuoto';
                            _ridisegna();
                        };
                        /* i riferimenti (cassetto, «Riprendi», padronanza) seguono subito */
                        var RO = window.MappAIRiordino;
                        return (RO && RO.applica ? RO.applica() : Promise.resolve()).catch(function () { }).then(fine);
                    });
                });
                return;
            }
            if (id === 'cart-riordina') {
                if (!window.electronAPI || !window.electronAPI.strutturaRiprova) { toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning'); return; }
                window.electronAPI.strutturaRiprova().then(function () {
                    toast(t('cb_ro_riordina_ok', 'La cartella si riorganizza al prossimo avvio di MappAI.'), 'success');
                    _st.cart.stato = 'vuoto';
                    _ridisegna();
                });
                return;
            }

            if (id === 'cart-pota') {
                if (_snelloAcceso()) { _liberaSpazio(); return; }   /* 0076; spento: la potatura di prima */
                var ant = _anteprimaCassetto();
                if (!ant || !ant.via.length) { toast(t('cb_ca_pulito', 'nessuna copia in eccesso'), 'info'); return; }
                /* l'ANTEPRIMA sta nella conferma: si vede che cosa va via e
                   quanto si libera PRIMA di dire sì. Le prime mappe per nome,
                   il resto in un conteggio — un elenco di 98 righe non è
                   un'anteprima, è un muro. */
                var prime = ant.perMappa.slice(0, 5).map(function (r) {
                    return r.mappa + ' (' + r.tolte + ')';
                }).join(' · ');
                var altre = ant.perMappa.length > 5 ? ' · +' + (ant.perMappa.length - 5) + ' ' + t('cb_ca_altre', 'altre mappe') : '';
                MM().conferma({
                    titolo: t('cb_ca_pota', 'Libera spazio'),
                    testo: t('cb_ca_pota_d', 'Di ogni mappa resta la copia più recente — quella che l’app apre. Le copie più vecchie non sono raggiungibili da nessuna schermata, e le mappe su disco non vengono toccate.') +
                        '\n\n' + t('cb_ca_pota_via', 'Vanno via') + ' ' + ant.via.length + ' ' + t('cb_ca_copie', 'copie vecchie dei progetti') +
                        ' (' + ant.MB + ' MB): ' + prime + altre,
                    conferma: t('cb_ca_pota', 'Libera spazio')
                }).then(function (si) {
                    if (!si) return;
                    var viaSet = {};
                    ant.via.forEach(function (vid) { viaSet[vid] = 1; try { localStorage.removeItem(vid); } catch (e) { } });
                    try {
                        localStorage.setItem('tutor_ai_projects',
                            JSON.stringify(ant.progetti.filter(function (p) { return !viaSet[p.id]; })));
                    } catch (e) { }
                    toast(t('cb_ca_potato', 'Spazio liberato: ') + ant.MB + ' MB (' + ant.via.length + ')', 'success');
                    _st.cart.stato = 'vuoto';
                    _ridisegna();
                });
                return;
            }

            // ── Registro locale degli errori ────────────────────────────────
            if (id === 'err-copia') {
                if (!window.MappAIErrori) return;
                window.MappAIErrori.blocco(8).then(function (txt) {
                    if (!txt) { toast(t('cb_fb_reg_niente', 'Nessun errore da copiare.'), 'info'); return; }
                    navigator.clipboard.writeText(txt).then(function () {
                        toast(t('cb_fb_reg_copiati', 'Errori copiati: incollali nella segnalazione.'), 'success');
                    }, function () { toast(t('cb_fb_reg_nocopia', 'Copia non riuscita.'), 'warning'); });
                });
                return;
            }
            if (id === 'err-cartella') {
                if (window.electronAPI && window.electronAPI.errorOpenFolder) window.electronAPI.errorOpenFolder();
                else toast(t('cb_no_electron', 'Disponibile solo nell’app installata.'), 'warning');
                return;
            }
            if (id === 'err-svuota') {
                /* distruttivo: si conferma. Il registro è l'unica traccia di
                   quello che è andato storto — svuotarlo per sbaglio significa
                   perdere proprio la segnalazione che si stava per scrivere. */
                MM().conferma({
                    titolo: t('cb_fb_reg_svuota', 'Svuota il registro'),
                    testo: t('cb_fb_reg_conf', 'Cancella le righe degli errori registrati su questo computer. Non si torna indietro, e con esse sparisce il dettaglio da allegare alla segnalazione.'),
                    conferma: t('cb_fb_reg_svuota', 'Svuota il registro'), distruttivo: true
                }).then(function (si) {
                    if (!si || !window.MappAIErrori) return;
                    window.MappAIErrori.pulisci().then(function () {
                        _st.err = { stato: 'vuoto', records: [], totale: 0, file: '', disco: false };
                        _caricaErrori();
                        _ridisegna();
                        toast(t('cb_fb_reg_svuotato', 'Registro svuotato.'), 'success');
                    });
                });
                return;
            }

            // ── Sviluppo: i collegamenti di insegnai.ch ─────────────────────
            if (id.indexOf('ins:') === 0) {
                var L = LINK_INSEGNAI.concat(LINK_PROGETTO).filter(function (x) { return x.id === id; })[0];
                if (!L) return;
                if (window.electronAPI && window.electronAPI.openExternal) window.electronAPI.openExternal(L.url);
                else window.open(L.url, '_blank', 'noopener');
                return;
            }
        };
        MM().open(s).then(function () { _fermaMisuraConsumi(); _restituisciAi(); }, function () { _fermaMisuraConsumi(); _restituisciAi(); });
    }

    function _etichettaSelezione() {
        var U = _st.ud;
        var p = U.catalogo.filter(function (x) { return x.key === U.sel; })[0];
        return (p && p.label) || (U.storico ? t('cb_ud_tutte_storico', 'Tutti i progetti e lo storico') : t('cb_ud_tutte_vault', 'Tutti i progetti nel vault'));
    }

    /* `_ridisegna` non fa niente a console chiusa (il `ridisegna` del motore si
       tira indietro da sé), quindi l'ascolto può restare acceso una volta sola. */
    if (typeof document !== 'undefined') {
        document.addEventListener('mappai-profili-cambiati', function () {
            // Il docente può tornare ai consumi senza chiudere CABINA.
            // Il filtro è per ID, ma le etichette in memoria possono essere vecchie.
            if (_st?.ud?.stato === 'pronto') {
                _st.ud.stato = 'vuoto';
                if (_st.ud.fCtx.startsWith('all:') && !window.MappAIClasses?.profiloPerId?.(_st.ud.fCtx.slice(4))) {
                    _st.ud.fCtx = _st.ud.sel = '';
                    _st.ud.drill = null;
                }
                if (_st.voce === 'consumi') _caricaConsumi();
            }
            if (_st && VISTE_PROFILI.indexOf(_st.voce) >= 0) _ridisegna();
        });
    }

    try { document.documentElement.toggleAttribute('data-testo-grande', localStorage.getItem('mappai_testo_grande') === '1'); } catch (e) { }
    window.MappAICabina = { apri: apri, VOCI: VOCI, archiviaClasse, aiutoAnno, _schema: function () { if (!_st) _st = _vuoto(); return schema(); } };
    window.openCabina = apri;
    console.log('[MappAICabina] console «Cabina» caricata');
})();
