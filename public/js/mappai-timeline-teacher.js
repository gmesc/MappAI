/*
 * mappai-timeline-teacher.js — attività "Timeline" di MappAI Live (008)
 * ----------------------------------------------------------------------------
 * Wizard di setup (Completa / Costruisci), dashboard docente, proiezione LIM.
 * Riusa l'infrastruttura di mappai-live-teacher.js (MappAILive.launchExternal)
 * e la logica pura di mappai-timeline-core.js. Zero chiamate AI (pool dal progetto).
 */
(function () {
  'use strict';
  var TL = window.MappAITimelineLive = window.MappAITimelineLive || {};

  function S() { try { return (typeof appState !== 'undefined') ? appState : window.appState; } catch (e) { return window.appState; } }
  function core() { return window.MappAITimelineCore; }
  function _t(k, f) { try { return window.t ? window.t(k, f) : f; } catch (e) { return f; } }
  function esc(s) { var d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; }
  function toast(m, k) { if (window.showToast) window.showToast(m, k || 'info'); else console.log(m); }

  // Pool = date dell'ultima generazione AI + manuali/studente, deduplicato.
  function pool() {
    var db = (S() && S().db) || {};
    var c = core();
    if (!c) return [];
    return c.buildPool(db.timelineAI || [], db.timelineEvents || []);
  }
  // Testo sorgente (per gaps/sourceYears in Costruisci).
  function sourceText() {
    try { return window.MappAITimeline ? window.MappAITimeline._sourceText() : ''; } catch (e) { return ''; }
  }

  function closeModal() { var m = document.getElementById('tl-live-modal'); if (m) m.remove(); }
  /* 0131 (Giacomo, 27/10: «Sì a (b)»): si esce dalla ×, non più dal clic sullo sfondo — lasciava la sessione
     «Costruisci» aperta senza dirlo. `onX` è l'uscita del pannello; senza, la × chiude e basta. */
  function modal(title, subtitle, bodyHtml, onX) {
    closeModal();
    var ov = document.createElement('div');
    ov.id = 'tl-live-modal';
    ov.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:inherit';
    ov.innerHTML =
      '<div style="background:#fff;border-radius:18px;max-width:var(--mm-m);width:100%;max-height:90vh;overflow:auto;padding:24px 26px;box-shadow:0 20px 60px rgba(0,0,0,.3)">' +
        '<div style="display:flex;align-items:center;gap:12px;margin-bottom:6px">' +
          '<div style="width:40px;height:40px;border-radius:12px;background:#eef2ff;display:flex;align-items:center;justify-content:center"><i data-lucide="calendar-clock" style="color:#4f46e5"></i></div>' +
          '<div><div style="font-weight:800;font-size:17px;color:var(--mm-testo, #404040)">' + esc(title) + '</div>' +
          '<div style="font-size:12px;color:#64748b">' + esc(subtitle || '') + '</div></div>' +
          '<button type="button" id="tl-x" class="mm-close" style="margin-left:auto" aria-label="' + esc(_t('tl_x', 'Chiudi')) + '" title="' + esc(_t('tl_x', 'Chiudi')) + '">&times;</button>' +
        '</div>' +
        '<div id="tl-live-body" style="margin-top:14px">' + bodyHtml + '</div>' +
      '</div>';
    document.body.appendChild(ov);
    ov.querySelector('#tl-x').onclick = onX || closeModal;
    if (window.safeCreateIcons) window.safeCreateIcons();
    return ov;
  }

  // ── Entry: guard pool → wizard ──────────────────────────────────────────────
  TL.openSetup = function () {
    var p = pool();
    if (!p.length) {
      var b = '<p style="font-size:13.5px;color:var(--mm-testo, #404040);line-height:1.6">' +
        esc(_t('tl_need_pool', 'Nessuna data disponibile. Genera prima la Timeline della mappa: le date estratte (e quelle che aggiungi a mano) diventano le domande dell\'attività.')) + '</p>' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">' +
        '<button type="button" id="tl-cancel" style="background:#fff;border:1px solid var(--mm-bordo, #cbd5e1);color:var(--mm-testo, #404040);border-radius:10px;padding:10px 16px;cursor:pointer;font-weight:700">' + esc(_t('tl_cancel', 'Annulla')) + '</button>' +
        '<button type="button" id="tl-gen" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:10px 20px;cursor:pointer;font-weight:800">' + esc(_t('tl_generate', 'Genera la Timeline')) + '</button></div>';
      var ov = modal(_t('tl_title', 'Timeline live'), _t('tl_sub_nopool', 'Serve un pool di date'), b);
      ov.querySelector('#tl-cancel').onclick = closeModal;
      ov.querySelector('#tl-gen').onclick = function () { closeModal(); if (window.openTimelineGeneratorModal) window.openTimelineGeneratorModal(); };
      return;
    }
    _wizard(p);
  };

  function _wizard(p) {
    var classes = (window.MappAIClasses && window.MappAIClasses.list()) || [];
    /* 0139: la tendina parte sulla classe del progetto aperto (la regola del quiz, 0116), non sulla classe attiva */
    var delProgetto = (window.MappAILive && window.MappAILive.classeDelProgetto) ? window.MappAILive.classeDelProgetto() : null;
    var activeId = (delProgetto && delProgetto.id) || (window.MappAIClasses && window.MappAIClasses.activeId && window.MappAIClasses.activeId()) || '';
    var classOpts = classes.map(function (c) {
      const nome = window.MappAIAccesso?.nomeClasse?.(c.name) ?? c.name;
      const etichetta = window.MappAIAccesso?.etichettaClasse?.(c, classes) ?? nome;
      const anno = c.year && etichetta === nome ? ' (' + esc(window.MappAIFilesCore?.annoVisibile?.(c.year) || c.year) + ')' : '';
      return '<option value="' + c.id + '"' + (c.id === activeId ? ' selected' : '') + '>' + esc(etichetta) + anno + ' · ' + (c.students || []).length + '</option>';
    }).join('');
    var classField = classes.length
      ? '<select id="tl-class" class="tl-in">' + classOpts + '</select>'
      : '<div style="font-size:12px;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 12px">' +
        esc(_t('tl_no_class', 'Nessuna classe. Creala in Profilo → Account classi.')) + '</div>';

    var body = '<style>' +
      /* 11/10 (0087 lotto 10b): il campo del motore — neutro senza bordo, 40/12, al mouse bianco col bordo, a fuoco --mm-focus */
      '.tl-in{width:100%;height:var(--mm-ctl-h, 40px);border:var(--mm-bordo-spessore, 1px) solid transparent;border-radius:var(--mm-r-campo, 10px);padding:0 12px;font:inherit;font-size:var(--mm-ctl-fs, 12px);color:var(--mm-testo, #404040);background:var(--mm-neutro, #f1f4f8)}' +
      '.tl-in:hover:not(:focus){background:var(--mm-fondo, #fff);border-color:var(--mm-bordo, #cbd5e1)}.tl-in:focus{outline:none;box-shadow:0 0 0 2px var(--mm-focus, #ea580c)}' +
      '.tl-lab{display:block;font-size:11px;font-weight:700;color:#475569;margin:12px 0 4px}' +
      '.tl-cards{display:flex;gap:8px}.tl-cards button{flex:1;border:2px solid var(--mm-bordo, #cbd5e1);background:#fff;border-radius:12px;padding:12px;cursor:pointer;text-align:left}' +
      '.tl-cards button.sel{border-color:#4f46e5;background:#eef2ff}.tl-cards b{display:block;font-size:13px;color:var(--mm-testo, #404040);margin-bottom:3px}.tl-cards span{font-size:11px;color:#64748b}' +
      '.tl-row{display:flex;gap:12px}.tl-row>div{flex:1}</style>' +

      '<span class="tl-lab">' + esc(_t('tl_class', 'Classe')) + '</span>' + classField +

      '<span class="tl-lab">' + esc(_t('tl_mode', 'Modalità')) + '</span>' +
      '<div class="tl-cards" id="tl-mode">' +
        '<button type="button" data-m="complete" class="sel"><b>' + esc(_t('tl_m_complete', 'Completa la timeline')) + '</b><span>' + esc(_t('tl_m_complete_d', 'Domande autovalutate: dato l\'anno l\'evento, o viceversa.')) + '</span></button>' +
        '<button type="button" data-m="build"><b>' + esc(_t('tl_m_build', 'Costruisci la timeline')) + '</b><span>' + esc(_t('tl_m_build_d', 'Gli allievi propongono le date mancanti; tu approvi.')) + '</span></button>' +
      '</div>' +

      '<span class="tl-lab">' + esc(_t('tl_login', 'Accesso allievi')) + '</span>' +
      '<select id="tl-login" class="tl-in">' +
        '<option value="individual">' + esc(_t('tl_login_ind', 'Individuale (emoji + numero)')) + '</option>' +
        /* 0139: «Completa» a gruppi non entra (student.html non ha il campo del nome): la scelta c'è solo con «Costruisci» */
        '<option value="group" hidden disabled>' + esc(_t('tl_login_grp', 'A gruppi (tre emoji)')) + '</option>' +
      '</select>' +

      // Opzioni Completa
      '<div id="tl-opts-complete">' +
        '<div class="tl-row">' +
          '<div><span class="tl-lab">' + esc(_t('tl_dir', 'Direzione')) + '</span>' +
            '<select id="tl-dir" class="tl-in"><option value="mixed">' + esc(_t('tl_dir_mixed', 'Mista')) + '</option>' +
            '<option value="toEvent">' + esc(_t('tl_dir_toevent', 'Anno → Evento')) + '</option>' +
            '<option value="toYear">' + esc(_t('tl_dir_toyear', 'Evento → Anno')) + '</option></select></div>' +
          '<div><span class="tl-lab">' + esc(_t('tl_format', 'Risposta')) + '</span>' +
            '<select id="tl-format" class="tl-in"><option value="open">' + esc(_t('tl_fmt_open', 'Aperta')) + '</option>' +
            '<option value="mc">' + esc(_t('tl_fmt_mc', 'Scelta multipla')) + '</option></select></div>' +
        '</div>' +
        '<div class="tl-row">' +
          '<div><span class="tl-lab">' + esc(_t('tl_hint', 'Indizio dalla fonte')) + '</span>' +
            '<select id="tl-hint" class="tl-in"><option value="onrequest">' + esc(_t('tl_hint_req', 'Su richiesta 💡')) + '</option>' +
            '<option value="always">' + esc(_t('tl_hint_always', 'Sempre visibile')) + '</option>' +
            '<option value="never">' + esc(_t('tl_hint_never', 'Mai')) + '</option></select></div>' +
          '<div><span class="tl-lab">' + esc(_t('tl_tol', 'Tolleranza anni')) + '</span>' +
            '<select id="tl-tol" class="tl-in"><option value="2">± 2</option><option value="0">' + esc(_t('tl_tol_exact', 'Esatto')) + '</option><option value="5">± 5</option></select></div>' +
        '</div>' +
        '<div class="tl-row">' +
          '<div><span class="tl-lab">' + esc(_t('tl_order', 'Ordine')) + '</span>' +
            '<select id="tl-order" class="tl-in"><option value="shuffle">' + esc(_t('tl_order_shuffle', 'Mescolato')) + '</option><option value="chrono">' + esc(_t('tl_order_chrono', 'Cronologico')) + '</option></select></div>' +
          '<div><span class="tl-lab">' + esc(_t('tl_qty', 'N. domande')) + '</span><input id="tl-qty" type="number" class="tl-in" value="8" min="1" max="' + p.length + '" inputmode="numeric"></div>' +
        '</div>' +
      '</div>' +

      // Opzioni Costruisci
      '<div id="tl-opts-build" style="display:none">' +
        '<div class="tl-row">' +
          '<div><span class="tl-lab">' + esc(_t('tl_build_src', 'Cosa proporre')) + '</span>' +
            '<select id="tl-bsrc" class="tl-in"><option value="both">' + esc(_t('tl_bsrc_both', 'Buchi + proposta libera')) + '</option>' +
            '<option value="gaps">' + esc(_t('tl_bsrc_gaps', 'Solo buchi dalla fonte')) + '</option>' +
            '<option value="free">' + esc(_t('tl_bsrc_free', 'Solo proposta libera')) + '</option></select></div>' +
          '<div><span class="tl-lab">' + esc(_t('tl_maxprop', 'Max proposte / allievo')) + '</span><input id="tl-maxprop" type="number" class="tl-in" value="3" min="1" max="10" inputmode="numeric"></div>' +
        '</div>' +
        /* 0134 (gate del 1/11, Giacomo: «crea l'opzione per proiettare una timeline vuota») */
        '<div class="tl-row">' +
          '<div><span class="tl-lab">' + esc(_t('tl_lim', 'Sulla LIM')) + '</span>' +
            /* di serie «Una timeline vuota» (Giacomo, 1/11: «rendi l'opzione 'timeline vuota' la scelta di default») */
            '<select id="tl-lim" class="tl-in"><option value="vuota" selected>' + esc(_t('tl_lim_vuota', 'Una timeline vuota')) + '</option>' +
            '<option value="mappa">' + esc(_t('tl_lim_mappa', 'Le date della mappa')) + '</option></select></div><div></div>' +
        '</div>' +
      '</div>' +

      /* 0134 (gate del 1/11, Giacomo: «leva l'opzione timer dal pannello dei setting»): niente timer nella timeline */

      (window.MappAINetMode ? window.MappAINetMode.fieldHtml('tl') : '') +

      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px">' +
        '<button type="button" id="tl-cancel" style="background:#fff;border:1px solid var(--mm-bordo, #cbd5e1);color:var(--mm-testo, #404040);border-radius:10px;padding:10px 16px;cursor:pointer;font-weight:700">' + esc(_t('tl_cancel', 'Annulla')) + '</button>' +
        '<button type="button" id="tl-go" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:10px 20px;cursor:pointer;font-weight:800">' + esc(_t('tl_go', 'Avvia sessione')) + '</button></div>';

    var ov = modal(_t('tl_title', 'Timeline live'), esc(p.length) + ' ' + esc(_t('tl_dates', 'date disponibili')), body);
    if (window.MappAINetMode) window.MappAINetMode.bind(ov, 'tl');
    var mode = 'complete';
    ov.querySelectorAll('#tl-mode button').forEach(function (b) {
      b.onclick = function () {
        mode = b.getAttribute('data-m');
        ov.querySelectorAll('#tl-mode button').forEach(function (x) { x.classList.toggle('sel', x === b); });
        ov.querySelector('#tl-opts-complete').style.display = mode === 'complete' ? '' : 'none';
        ov.querySelector('#tl-opts-build').style.display = mode === 'build' ? '' : 'none';
        var login = ov.querySelector('#tl-login'), grp = login && login.querySelector('option[value="group"]');
        if (grp) { grp.hidden = mode !== 'build'; grp.disabled = mode !== 'build'; }   // disabled: anche dove il menu nativo ignora hidden
        if (login && mode !== 'build') login.value = 'individual';
      };
    });
    ov.querySelector('#tl-cancel').onclick = closeModal;
    ov.querySelector('#tl-go').onclick = function () {
      var cls = classes.find(function (c) { return c.id === (ov.querySelector('#tl-class') && ov.querySelector('#tl-class').value); });
      if (!cls) { toast(_t('tl_pick_class', 'Scegli o crea una classe.'), 'error'); return; }
      var loginMode = ov.querySelector('#tl-login').value;
      if (mode === 'complete') loginMode = 'individual';   // 0139: rete di sicurezza, vedi la tendina
      var timer = 0;   // 0134: il campo del timer non c'è più
      if (mode === 'complete') {
        _launchComplete(cls, p, {
          direction: ov.querySelector('#tl-dir').value,
          format: ov.querySelector('#tl-format').value,
          hintMode: ov.querySelector('#tl-hint').value,
          yearTolerance: parseInt(ov.querySelector('#tl-tol').value, 10),
          order: ov.querySelector('#tl-order').value,
          count: Math.max(1, parseInt(ov.querySelector('#tl-qty').value, 10) || 8),
          loginMode: loginMode, timer: timer
        });
      } else {
        if (TL._launchBuild) TL._launchBuild(cls, p, {
          bsrc: ov.querySelector('#tl-bsrc').value,
          maxProposals: Math.max(1, parseInt(ov.querySelector('#tl-maxprop').value, 10) || 3),
          hintMode: ov.querySelector('#tl-hint').value,
          lim: ov.querySelector('#tl-lim').value,
          loginMode: loginMode, timer: timer
        });
        else toast(_t('tl_build_soon', 'Modalità Costruisci non ancora disponibile.'), 'warning');
      }
    };
  }

  // ── Completa: genera domande dal pool e avvia (zero AI) ──────────────────────
  function _launchComplete(cls, p, opts) {
    var c = core();
    var built = c.buildQuestions(p, {
      direction: opts.direction, format: opts.format, hintMode: opts.hintMode,
      yearTolerance: opts.yearTolerance, order: opts.order, count: opts.count,
      seed: (S().rootNodeLabel || 'timeline') + ':' + Date.now()
    });
    if (!built.questions.length) { toast(_t('tl_no_q', 'Pool insufficiente per generare domande.'), 'error'); return; }
    if (built.degraded) toast(_t('tl_degraded', 'Poche date: alcune domande a scelta multipla sono diventate aperte.'), 'info');
    /* 0139: la finestra della Timeline si chiude quando la sessione è partita (restava sotto il pannello del quiz);
       se l'avvio non riesce resta, col toast d'errore del quiz */
    return Promise.resolve(window.MappAILive.launchExternal(cls, 'timeline', built.questions, opts.timer, {
      mode: 'quiz', loginMode: opts.loginMode, hintMode: opts.hintMode, logActivity: 'timeline',
      materiale: _t('tl_materiale', 'Timeline')   // 0127: il titolo dei report
    })).then(function (r) { if (r) closeModal(); return r; });
  }

  // ── Costruisci: calcola buchi/pool e avvia la sessione build ────────────────
  function _launchBuild(cls, p, opts) {
    var c = core();
    var src = sourceText();
    var years = c.extractYears(src);
    var sourceYears = years.map(function (y) { return y.year; });
    var poolKeys = p.map(function (e) { return c.eventKey(e); });
    var gaps = (opts.bsrc === 'free') ? [] : c.buildGaps(src, p);
    var build = {
      gaps: gaps, freeAllowed: opts.bsrc !== 'gaps',
      maxProposals: opts.maxProposals, sourceYears: sourceYears, poolKeys: poolKeys
    };
    window.MappAILive.launchExternal(cls, 'timeline', [], opts.timer, {
      mode: 'build', loginMode: opts.loginMode, hintMode: opts.hintMode, logActivity: 'timeline',
      materiale: _t('tl_materiale', 'Timeline'),   // 0127: il titolo del «Report costruzione»
      build: build, onLaunched: function (info) { TL._info = info; _limVuota(info, opts.lim === 'vuota'); _buildDashboard(info); }
    });
  }
  TL._launchBuild = _launchBuild;
  /* 0134: «Sulla LIM: una timeline vuota», scelta all'avvio. Per sessione (il token), e ricordata: un riaggancio dopo HOME la ritrova.
     Con un valore lo scrive, senza lo legge. */
  function _limVuota(info, vuota) {
    var k = 'mappai_tl_lim_vuota::' + ((info && info.token) || '');
    try {
      if (arguments.length > 1) { if (vuota) localStorage.setItem(k, '1'); else localStorage.removeItem(k); return !!vuota; }
      return localStorage.getItem(k) === '1';
    } catch (e) { return !!vuota; }
  }

  function qrUrl(text, cell) {
    if (typeof qrcode !== 'function') return null;
    var qr = qrcode(0, 'M'); qr.addData(text); qr.make(); return qr.createDataURL(cell || 7, 8);
  }
  function buildStudentUrl(info) {
    // web mode: il QR punta all'ingresso corto /j/<code> — il relay conosce il
    // mode 'build' e fa il 302 alla pagina giusta (il redirect '/' del server
    // locale invece va sempre a student.html, per questo in LAN il path è esplicito)
    if (info.netMode === 'web' && info.urls && info.urls[0]) return info.urls[0];
    var base = (info.urls && info.urls[0]) || ('http://localhost:' + info.port);
    return base + '/public/live/timeline-build.html?s=' + info.token;
  }
  function adminApi(info, p, opts) {
    return fetch('http://127.0.0.1:' + info.port + p, opts).then(function (r) { return r.json().then(function (b) { return { status: r.status, body: b }; }, function () { return { status: r.status, body: null }; }); });
  }

  // ── Dashboard di revisione (polling proposte) ───────────────────────────────
  /* 0134 D19: i bottoni della «Sessione live» del quiz (`actBtn`, mappai-live-teacher.js), stesse misure */
  function _bottone(id, label, bg, fg) {
    return '<button type="button" id="' + id + '" style="background:' + bg + ';color:' + fg + ';border:0;border-radius:10px;padding:9px 15px;cursor:pointer;font-weight:700;font-size:var(--mm-btn-fs)">' + esc(label) + '</button>';
  }
  TL._reviewed = TL._reviewed || {};
  /* 0131: `chiusa` = la sessione è chiusa ma il server resta acceso, come il quiz dopo «Chiudi sessione» (0127):
     il report si riapre da qui, e il server si spegne solo dalla × («Chiudi pannello»). */
  function _buildDashboard(info, chiusa) {
    var url = buildStudentUrl(info);
    var urlQr = window.MappAILiveCore?.urlQrAnno(url, info.codiceAnno, info.token) || url;
    var qr = qrUrl(urlQr);
    var ML = window.MappAILive;
    var accesso = ML?.accessoQr ? ML.accessoQr(qr, info.codiceAnno, 'id="tl-qr"') :
      (qr ? '<button type="button" class="mm-live-qr" aria-label="' + esc(_t('lv_qr_hint', 'Ingrandisci il QR')) + '">' +
        '<img id="tl-qr" src="' + esc(qr) + '" alt="QR"></button>' : '<p>QR non disponibile</p>');
    /* 0134 D19 (Giacomo, 1/11: la finestra della timeline «uguale alle altre attività», e alla domanda quale: «tutte»): il
       corpo della «Sessione live» del quiz (`dashBodyHtml`, mappai-live-teacher.js) — QR a sinistra con l'indirizzo e la
       riga della rete, a destra «Allievi» con la fase e il conto, la nota sulla rete, i bottoni in fila in basso; sotto gli
       allievi, le proposte, che sono solo di «Costruisci». */
    var body =
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;align-items:start">' +
        '<div class="mm-live-ingresso">' +
          accesso +
          '<div class="mm-live-url">' + esc(url) + '</div>' +
          (window.MappAINetMode ? window.MappAINetMode.lanLineHtml(info) : '') +
          '<div style="font-size:11px;color:var(--mm-testo-3, #64748b);margin-top:4px">' + esc(_t('lv_qr_hint', 'Clic sul QR per proiettarlo (LIM)')) + '</div>' +
        '</div>' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">' +
            '<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--mm-testo-3, #64748b)">' + esc(_t('tl_students', 'Allievi')) + '</span>' +
            '<span id="tl-phase" style="font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:#eef2ff;color:#4f46e5">' +
              esc(chiusa ? _t('lv_ph_closed', 'chiusa') : _t('lv_ph_running', 'in corso')) + '</span>' +
            '<span style="flex:1"></span><span id="tl-scount" style="font-size:11px;color:var(--mm-testo-3, #64748b)"></span></div>' +
          '<div id="tl-rosterlist" style="display:flex;flex-direction:column;gap:5px;max-height:220px;overflow-y:auto;margin-bottom:14px"></div>' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">' +
            '<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--mm-testo-3, #64748b)">' + esc(_t('tl_proposals', 'Proposte')) + '</span>' +
            '<span style="flex:1"></span><span id="tl-pcount" style="font-size:11px;color:var(--mm-testo-3, #64748b)"></span></div>' +
          '<div id="tl-proplist" style="max-height:260px;overflow:auto"></div>' +
        '</div>' +
      '</div>' +
      '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:8px 12px;font-size:11.5px;color:#92400e;margin-top:14px">' +
        esc(_t('lv_net_note', 'Rete: usa l\'hotspot del PC o un router d\'aula. Le reti scolastiche spesso bloccano il traffico tra dispositivi.')) + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;align-items:center">' +
        (chiusa
          ? _bottone('tl-report', _t('tl_rep_build', 'Report costruzione'), '#4f46e5', '#fff') +
            _bottone('tl-openfolder', (window.tApriCartella ? window.tApriCartella() : _t('tl_openfolder', 'Apri cartella')), 'var(--mm-neutro, #f1f4f8)', 'var(--mm-testo, #404040)')
          : _bottone('tl-project', '📽 ' + _t('tl_project', 'Proietta sulla LIM'), 'var(--mm-neutro, #f1f4f8)', 'var(--mm-testo, #404040)') +
            _bottone('tl-openfolder', (window.tApriCartella ? window.tApriCartella() : _t('tl_openfolder', 'Apri cartella')), 'var(--mm-neutro, #f1f4f8)', 'var(--mm-testo, #404040)') +
            '<span style="flex:1"></span>' +
            _bottone('tl-close', _t('lv_close', 'Chiudi sessione'), '#7f1d1d', '#fecaca')) +
      '</div>';

    /* 0134 D19: la sessione nella finestra mobile delle attività live (`MappAILive.finestraMobile`), con l'id del pannello di
       prima; il modale solo con `mappai_live_legacy_modal` o senza il modulo del quiz */
    var ov = (ML && ML.finestraMobile && ML.finestraMobile({ id: 'tl-live-modal', icona: 'calendar-clock', titolo: _t('tl_build_title', 'Costruisci la timeline'),
      sottotitolo: info.name || '', corpo: body, onX: function () { _xBuild(info, chiusa); } })) ||
      modal(_t('tl_build_title', 'Costruisci la timeline'), esc(info.name || ''), body, function () { _xBuild(info, chiusa); });
    var qrButton = ov.querySelector('#tl-qr')?.closest('button');
    if (qrButton) qrButton.onclick = function () { _fullscreenQr(urlQr, url, info.codiceAnno, qrButton); };
    ov.querySelector('#tl-openfolder').onclick = function () { if (window.electronAPI && window.electronAPI.liveOpenFolder) window.electronAPI.liveOpenFolder(); };
    if (chiusa) {
      ov.querySelector('#tl-report').onclick = function () { _openReport(info); };
      // le proposte della classe restano, da leggere: una lettura sola, la sessione non cambia più
      adminApi(info, '/api/status?admin=' + info.adminToken).then(function (r) {
        if (r.body) _renderAllievi(r.body);
        if (r.body && Array.isArray(r.body.proposals)) _renderProposals(info, r.body.proposals, true);
      }).catch(function () {});
      return;
    }
    ov.querySelector('#tl-project').onclick = function () { TL.openProjection(); };
    ov.querySelector('#tl-close').onclick = function () { _closeBuild(info); };

    _pollProposals(info, ov);
  }

  /* 0131: la × del pannello. Aperta: la scelta del quiz (`chiudiOChiedi`). Chiusa: «Chiudi pannello» del quiz,
     che spegne il server e azzera la sessione anche là (`MappAILive.chiudiPannello`). */
  function _xBuild(info, chiusa) {
    if (chiusa) {
      var ML = window.MappAILive;
      if (!ML || !ML.chiudiPannello) { closeModal(); return; }
      ML.chiudiPannello({ chiusa: true }).then(function (spento) { if (spento) { TL._info = null; closeModal(); } });
      return;
    }
    var MM = window.MappAIModal;
    if (!MM || !MM.open) { closeModal(); return; }
    MM.open({
      titolo: _t('lv_x_t', 'La sessione è ancora attiva'), icona: 'radio', taglia: 's',
      sezioni: [{ testo: _t('lv_x_d', 'Gli allievi stanno ancora rispondendo. Che cosa vuoi fare?') }],
      azioni: [{ id: 'annulla', etichetta: _t('ds_annulla', 'Annulla'), ruolo: 'quieto' },
        { id: 'chiudi', etichetta: _t('lv_close', 'Chiudi sessione'), ruolo: 'primario' }]
    }).then(function (r) { if (r && r.azione === 'chiudi') _closeBuild(info, true); });   // 0134 A4: la × ha già chiesto
  }

  /* 0131 (Giacomo, 27/10: «Sì a (c)»): dalla sidebar («Studio attivo live») si torna a questo pannello, nello stato
     della sessione; lo chiama `mappai-live-teacher.js` quando il server acceso è una sessione «build». */
  TL.riaggancia = function (info, fase) {
    TL._info = info;
    _buildDashboard(info, fase === 'closed');
  };

  function _pollProposals(info, ov) {
    if (TL._poll) clearInterval(TL._poll);
    var tick = function () {
      if (!document.getElementById('tl-live-modal')) { clearInterval(TL._poll); TL._poll = null; return; }
      adminApi(info, '/api/status?admin=' + info.adminToken).then(function (r) {
        if (!TL._poll) return;   // 0131: arrivata dopo la chiusura, rimetterebbe ✓ e ✗
        if (r.body) _renderAllievi(r.body);
        if (!r.body || !Array.isArray(r.body.proposals)) return;
        _renderProposals(info, r.body.proposals);
      }).catch(function () {});
    };
    tick();
    TL._poll = setInterval(tick, 3000);
  }

  /* 0134 A3: la colonna degli allievi. Singoli: le righe della «Sessione live» (MappAILive.rigaAllievo, una fonte), con le
     proposte di ciascuno; a gruppi: i gruppi entrati, col nome dei report («🦊🍓🚀») */
  function _renderAllievi(body) {
    var box = document.getElementById('tl-rosterlist'), cnt = document.getElementById('tl-scount');
    if (!box) return;
    var ML = window.MappAILive;
    function prop(n) { return n + ' ' + (n === 1 ? _t('tl_prop_1', 'proposta') : _t('tl_props_n', 'proposte')); }   /* «1 proposta», non «1 proposte» */
    if (Array.isArray(body.gruppi)) {
      if (cnt) cnt.textContent = body.gruppi.length + ' ' + (body.gruppi.length === 1 ? _t('tl_group_1', 'gruppo') : _t('tl_groups_in', 'gruppi'));
      box.innerHTML = body.gruppi.length ? body.gruppi.map(function (g) {
        return '<div style="display:flex;align-items:center;gap:8px;background:#fff;border:1px solid var(--mm-bordo, #cbd5e1);border-radius:10px;padding:6px 10px">' +
          '<span style="font-size:18px;flex:1">' + esc(g.nome) + '</span><span style="color:#4f46e5;font-weight:700">' + esc(prop(g.proposte)) + '</span></div>';
      }).join('') : '<div class="muted">' + esc(_t('tl_wait_groups', 'In attesa dei gruppi…')) + '</div>';
      return;
    }
    var roster = body.roster || [];
    if (cnt) cnt.textContent = roster.filter(function (r) { return r.present; }).length + '/' + roster.length + ' ' + _t('lv_joined', 'entrati');
    box.innerHTML = roster.map(function (r) {
      var stato = r.present ? '<span style="color:#4f46e5;font-weight:700">' + esc(prop(r.answered)) + '</span>' : '<span style="color:#cbd5e1">—</span>';
      return ML && ML.rigaAllievo ? ML.rigaAllievo(r, stato) : '<div>' + esc(r.emoji) + ' ' + esc(r.num) + ' ' + stato + '</div>';
    }).join('');
  }

  function _renderProposals(info, proposals, chiusa) {
    var list = document.getElementById('tl-proplist'); if (!list) return;
    document.getElementById('tl-pcount').textContent = proposals.length + ' · ' +
      proposals.filter(function (p) { return p.status === 'approved'; }).length + ' ✓';
    if (!proposals.length) { list.innerHTML = '<div class="muted" style="color:var(--mm-testo-3, #64748b);font-size:12px">' + esc(_t('tl_no_prop', 'Nessuna proposta ancora.')) + '</div>'; return; }
    list.innerHTML = proposals.slice().sort(function (a, b) { return a.anno - b.anno; }).map(function (p) {
      var flags = '';
      if (p.flags && p.flags.duplicate) flags += ' <span style="font-size:9px;background:#f1f5f9;color:#64748b;border-radius:5px;padding:1px 5px">duplicato</span>';
      if (p.flags && p.flags.yearNotInSources) flags += ' <span style="font-size:9px;background:#fef3c7;color:#b45309;border-radius:5px;padding:1px 5px">anno non nelle fonti</span>';
      var actions = p.status === 'pending' && chiusa ? ''   // 0131: a sessione chiusa niente ✓ né ✗
        : p.status === 'pending'
        ? '<button data-approve="' + p.id + '" style="background:#dcfce7;color:#15803d;border:0;border-radius:7px;padding:5px 9px;cursor:pointer;font-weight:700;font-size:12px">✓</button>' +
          '<button data-reject="' + p.id + '" style="background:#fee2e2;color:#b91c1c;border:0;border-radius:7px;padding:5px 9px;cursor:pointer;font-weight:700;font-size:12px;margin-left:4px">✗</button>'
        : '<span style="font-size:11px;font-weight:700;color:' + (p.status === 'approved' ? '#15803d' : '#b91c1c') + '">' + (p.status === 'approved' ? '✓ approvata' : '✗ bocciata') + '</span>';
      return '<div style="display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid #f1f5f9">' +
        '<div style="font-weight:900;color:#4f46e5;min-width:44px">' + esc(p.anno) + '</div>' +
        '<div style="flex:1;font-size:13px">' + esc(p.evento) + flags + '</div>' + actions + '</div>';
    }).join('');
    list.querySelectorAll('[data-approve]').forEach(function (b) { b.onclick = function () { _review(info, b.getAttribute('data-approve'), 'approve', proposals); }; });
    list.querySelectorAll('[data-reject]').forEach(function (b) { b.onclick = function () { _review(info, b.getAttribute('data-reject'), 'reject', proposals); }; });
  }

  function _review(info, proposalId, action, proposals) {
    adminApi(info, '/api/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adminToken: info.adminToken, proposalId: proposalId, action: action }) })
      .then(function (r) {
        if (r.status !== 200) { toast(_t('tl_review_err', 'Revisione non riuscita.'), 'error'); return; }
        // approvata → entra nel progetto (attribuita all'autore) una sola volta
        if (action === 'approve' && !TL._reviewed[proposalId]) {
          TL._reviewed[proposalId] = true;
          var pr = (proposals || []).find(function (x) { return x.id === proposalId; }) || r.body.proposal;
          if (pr && window.MappAITimeline) window.MappAITimeline.add({ anno: pr.anno, evento: pr.evento, contesto: pr.contesto || '', origin: 'student', author: pr.author });
        }
        adminApi(info, '/api/status?admin=' + info.adminToken).then(function (s) { if (s.body && s.body.proposals) _renderProposals(info, s.body.proposals); });
      });
  }

  function _openReport(info) {
    window.open('http://127.0.0.1:' + info.port + '/api/report?which=workshop&admin=' + info.adminToken, '_blank');
  }
  /* 0131: qui il server si spegneva subito dopo `window.open`, e la finestra del report trovava la porta chiusa
     (ERR_CONNECTION_REFUSED, gate dello 0129). Ora resta acceso, come il quiz; lo spegne la × del pannello. */
  function _closeBuild(info, confermata) {
    /* 0134 A4 (Giacomo, 1/11: «quando chiudo deve sempre chiedere la conferma usando la stessa procedura e gli stessi
       modali usati per le altre attività»): la conferma del quiz (`doClose` di mappai-live-teacher.js), stesse parole */
    var MM = window.MappAIModal;
    if (!confermata && MM && MM.conferma) {
      return MM.conferma({ titolo: _t('lv_close_confirm', 'Chiudere la sessione e generare i report?'), icona: 'radio',
        conferma: _t('lv_close', 'Chiudi sessione') }).then(function (si) { if (si) _closeBuild(info, true); });
    }
    if (TL._poll) { clearInterval(TL._poll); TL._poll = null; }
    adminApi(info, '/api/close', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ adminToken: info.adminToken }) })
      .then(function () {
        _openReport(info);
        _buildDashboard(info, true);
        toast(_t('tl_closed', 'Sessione chiusa — report aperto.'), 'success');
      });
  }

  function _codiceProiettato(codice) {
    var testo = window.MappAILiveCore?.etichettaAnno(codice);
    return testo ? '<div class="mm-live-code"><span>' + esc(_t('lv_codice_anno', 'Codice classe')) +
      '</span><strong>' + esc(testo) + '</strong></div>' : '';
  }
  function _fullscreenQr(urlQr, url, codice, pulsante) {
    var big = qrUrl(urlQr, 14); if (!big) return;
    var ov = document.createElement('div');
    var z = window.MappAIModal?.prossimoZ?.() || 10002;
    ov.style.cssText = 'position:fixed;inset:0;z-index:' + z + ';background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:safe center;gap:12px;cursor:zoom-out;text-align:center;overflow:auto;padding:12px';
    ov.innerHTML = '<img src="' + big + '" alt="QR" style="width:min(65vh,70vw);image-rendering:pixelated;flex:none"><div style="font-size:20px;font-weight:800;max-width:100%;overflow-wrap:anywhere">' + esc(url) + '</div>' + _codiceProiettato(codice);
    ov.tabIndex = 0;
    ov.setAttribute('role', 'button');
    ov.setAttribute('aria-label', _t('mm_chiudi', 'Chiudi') + ' QR');
    ov.onclick = function () { ov.remove(); pulsante.focus(); };
    ov.onkeydown = function (e) {
      if (['Escape', 'Enter', ' '].includes(e.key)) { e.preventDefault(); e.stopPropagation(); ov.click(); }
    };
    document.body.appendChild(ov);
    ov.focus();
  }

  // ── Proiezione LIM (US4): timeline che cresce con le proposte approvate ─────
  function _poolToBase(lista) {   // 0134: senza argomento il pool della mappa; con una lista (le date approvate) quella
    var db = (S() && S().db) || {}; var c = core();
    return (lista || db.timelineAI || []).map(function (e) {
      return {
        year: e.anno, yearEnd: e.annoFine || null, raw: e.dataLabel || String(e.anno),
        type: e.annoFine ? 'range' : 'year', sortKey: e.anno * 10000, nodeLabel: e.evento,
        macroLabel: e.macroArea || '', macroColor: c.categoryColor(e.macroArea),
        chunkText: e.contesto || '', chunkSource: 'Fonte', chunkTitle: 'Evento'
      };
    });
  }
  /* 0134 (gate del 1/11, Giacomo: «la finestra per la LIM è una schermata dentro la finestra di MappAI, non è una finestra
     indipendente»): la proiezione è una finestra sua, da portare sullo schermo della LIM, col pannello che resta sul Mac.
     Una sola: un secondo «Proietta sulla LIM» la riporta davanti. Si chiude come ogni finestra, o con Esc. */
  TL.openProjection = function () {
    var info = TL._info;
    if (!info) { toast(_t('tl_no_session', 'Nessuna sessione attiva.'), 'warning'); return; }
    if (TL._lim && !TL._lim.closed) { try { TL._lim.focus(); } catch (e) { } return; }
    /* seed della base dal pool AI → la proiezione parte dalla timeline esistente; con «una timeline vuota» (0134) parte vuota
       e mostra solo le date approvate in QUESTA sessione — non le date manuali del vault, che restano per la timeline normale */
    var vuota = _limVuota(info), approvate = [];
    window.MappAITimeline._lastBase = vuota ? [] : _poolToBase();
    var w = window.open('', 'mappai-timeline-lim', 'width=1280,height=800');
    if (!w) { toast(_t('tl_lim_no', 'La finestra per la LIM non si è aperta.'), 'error'); return; }
    TL._lim = w;
    var url = buildStudentUrl(info);
    var qr = qrUrl(window.MappAILiveCore?.urlQrAnno(url, info.codiceAnno, info.token) || url, 8);
    var font = '';
    try { font = window.MappAIFont ? window.MappAIFont.styleDocumento() : ''; } catch (e) { /* senza: Space Mono */ }
    // stili minimi delle card timeline (il popup normale li ha inline nel doc)
    var css = font +
      'html,body{margin:0;background:#f8fafc;color:#404040;font-family:var(--doc-font, \'Space Mono\', monospace), \'Noto Color Emoji\', sans-serif}' +
      'body{padding:24px 32px}' +
      '.mm-live-code{display:grid;gap:2px;margin-top:6px;font-size:16px}.mm-live-code strong{font-size:28px;letter-spacing:.12em}' +
      '#tl-proj-qr{position:fixed;top:16px;right:16px;text-align:center;background:#fff;border:1px solid #cbd5e1;border-radius:14px;padding:10px;z-index:2}' +
      '@media(max-width:1320px){#tl-proj-qr{position:static;width:fit-content;margin:0 auto 16px}}' +
      '#tl-proj-body{position:relative}' +
      '#tl-proj-body .tl-event{display:flex;margin-bottom:22px;position:relative}' +
      '#tl-proj-body .tl-left{justify-content:flex-end;padding-right:calc(50% + 30px)}' +
      '#tl-proj-body .tl-right{flex-direction:row-reverse;justify-content:flex-end;padding-left:calc(50% + 30px)}' +
      '#tl-proj-body .tl-connector{position:absolute;left:50%;top:14px;transform:translateX(-50%)}' +
      '#tl-proj-body .tl-dot{width:16px;height:16px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px #cbd5e1}' +
      '#tl-proj-body .dossier-card{background:#fff;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;max-width:380px;width:100%}' +
      '#tl-proj-body .dossier-card-header{padding:10px 14px;display:flex;justify-content:space-between;gap:8px}' +
      '#tl-proj-body .tl-date-label{font-size:18px;font-weight:900;color:#fff}' +
      '#tl-proj-body .dossier-title{font-size:14px;font-weight:700;color:#fff;margin:2px 0 0}' +
      '#tl-proj-body .dossier-level-tag{font-size:9px;color:rgba(255,255,255,.8);text-transform:uppercase}' +
      '#tl-proj-body .tl-event-num,#tl-proj-body .no-print{display:none}' +
      '#tl-proj-body::before{content:"";position:absolute;left:50%;top:0;bottom:0;width:2px;background:#cbd5e1}';
    var d = w.document;
    d.open();
    d.write('<!doctype html><html lang="it"><head><meta charset="utf-8"><title>' + esc((info.name || 'Timeline') + ' · LIM') + '</title><style>' + css + '</style></head><body>' +
      '<div id="tl-proj-qr">' +
        (qr ? '<img src="' + qr + '" alt="QR" style="width:150px;height:150px;image-rendering:pixelated">' : '') +
        _codiceProiettato(info.codiceAnno) +
        '<div style="font-size:11px;color:#4f46e5;font-weight:700;margin-top:4px">' + esc(_t('tl_scan', 'Inquadra per proporre')) + '</div></div>' +
      '<div style="text-align:center;margin-bottom:8px"><div style="font-size:24px;font-weight:900">' + esc(info.name || '') + '</div>' +
        '<div style="font-size:12px;color:#64748b" id="tl-proj-count"></div></div>' +
      '<div id="tl-proj-body" style="max-width:960px;margin:0 auto"></div>' +
      '</body></html>');
    d.close();
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape') w.close(); });

    function rerender() {
      if (w.closed) return;
      var MT = window.MappAITimeline, html;
      if (vuota) {
        var manuali = MT._normalizeManual;
        MT._lastBase = _poolToBase(approvate);
        MT._normalizeManual = function () { return []; };
        try { html = MT.mergedEventsHtml({ showContext: false, exercise: false }); } finally { MT._normalizeManual = manuali; }
      } else html = MT.mergedEventsHtml({ showContext: false, exercise: false });
      var b = w.document.getElementById('tl-proj-body'); if (b) b.innerHTML = html;
      var cnt = w.document.getElementById('tl-proj-count');
      if (cnt) cnt.textContent = window.MappAITimeline._lastMergedCount + ' ' + _t('tl_events', 'eventi');
    }
    rerender();

    var seen = TL._reviewed || (TL._reviewed = {});
    var poll = null;
    function tick() {
      if (w.closed) { clearInterval(poll); return; }
      adminApi(info, '/api/status?admin=' + info.adminToken).then(function (r) {
        if (!r.body || !Array.isArray(r.body.proposals)) return;
        var changed = false;
        var ora = r.body.proposals.filter(function (p) { return p.status === 'approved'; });
        if (ora.length !== approvate.length) { approvate = ora; changed = true; }
        r.body.proposals.forEach(function (p) {
          if (p.status === 'approved' && !seen[p.id]) {
            seen[p.id] = true;
            if (window.MappAITimeline) window.MappAITimeline.add({ anno: p.anno, evento: p.evento, contesto: p.contesto || '', origin: 'student', author: p.author });
            changed = true;
          }
        });
        if (changed) rerender();
      }).catch(function () {});
    }
    tick();   // 0134: le date già approvate subito, non dopo 3 s (con la timeline vuota sono tutto ciò che c'è)
    poll = setInterval(tick, 3000);
  };

  console.log('[MappAITimelineLive] modulo Timeline Live caricato ✓');
})();
