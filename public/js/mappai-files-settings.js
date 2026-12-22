/*
 * mappai-files-settings.js — UI "Cartella documenti" (010)
 * -----------------------------------------------------------------------
 * Chiede al docente DOVE creare la cartella madre unica "MappAI - file" e,
 * su conferma, migra i dati storici (~/Documents/MappAI - *) nella nuova
 * struttura. Tutto passa dagli IPC di main.js (filesRootGet/Choose/
 * MigratePreview/Setup/OpenRoot). Su browser (no electronAPI) degrada a nota.
 *
 * API: window.MappAIFiles.openSettings() · maybePromptFirstRun() (a ogni avvio finché la cartella non è organizzata o non si spunta «Non chiederlo più»).
 * Solo I/O + DOM: la logica pura è in mappai-files-core.js (lato main).
 */
(function () {
  'use strict';

  var LS_PROMPTED = 'mappai_files_prompted';
  function _t(k, f) { return window.t ? window.t(k, f) : f; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function api() { return (window.electronAPI && window.electronAPI.filesRootGet) ? window.electronAPI : null; }
  function toast(m, l) { if (window.showToast) window.showToast(m, l || 'info'); }

  /* Sopra le console del motore (Cabina, ELABORA, INSEGNA stanno a 12100 e oltre): a 9994 fisso, aperto
     DALLA Cabina («Gestione cartelle» › «Cambia posizione») il velo restava dietro e la finestra non si
     vedeva. Il piano si CHIEDE al motore, come fa la finestra delle classi; senza motore resta 9994
     (0088, D4). */
  function zSopra() {
    try {
      var MM = window.MappAIModal;
      if (MM && MM.aperti > 0 && typeof MM.prossimoZ === 'function') return MM.prossimoZ();
    } catch (e) { /* motore assente */ }
    return 9994;
  }

  // Overlay minimale (pattern .pm-* compatibile col resto dell'app).
  function overlay(titleIcon, title, innerHtml, maxW) {
    var ov = document.createElement('div');
    ov.className = 'mappai-files-overlay';
    ov.style.cssText = 'z-index:' + zSopra() + ';--fx-width:' + (maxW || '540px');
    ov.innerHTML = '<div role="dialog" aria-modal="true" aria-labelledby="fx-title" class="fx-dialog">' +
      '<header class="fx-heading"><h2 id="fx-title"><i data-lucide="' + titleIcon + '" aria-hidden="true"></i>' + esc(title) + '</h2>' +
      '<button type="button" class="fx-close" aria-label="Chiudi"><i data-lucide="x" aria-hidden="true"></i></button></header>' +
      '<div class="fx-body">' + innerHtml + '</div></div>';
    function chiudi() {
      var conferma = ov.querySelector('.fx-confirm');
      if (conferma && conferma.disabled) return; // il setup deve finire prima della rilettura
      ov.remove();
    }
    ov.addEventListener('click', function (e) { if (e.target === ov) chiudi(); });
    ov.querySelector('.fx-close').onclick = chiudi;
    document.body.appendChild(ov);
    if (window.MappAIVelo) window.MappAIVelo.monta(ov, chiudi);   /* 0122 lotto 4b2: velo, piano, sfondo bloccato ed Esc li fa MappAIVelo (mappai-velo.js) */
    if (window.safeCreateIcons) window.safeCreateIcons();
    return ov;
  }

  // Passo 2: anteprima migrazione + conferma.
  function notaAnnuale() {
    return _t('fx_annuale', 'I nuovi progetti saranno suddivisi per anno scolastico in Progetti. Per recuperare un progetto precedente usa CREA → Importa vault. Gli originali restano al loro posto.');
  }
  function showSetupConfirm(filesRoot, parentOv, annuale) {
    (annuale ? Promise.resolve(null) : window.electronAPI.filesMigratePreview()).then(function (pv) {
      if (parentOv && parentOv.isConnected === false) return; // chiusa durante l'anteprima
      var lines = (pv && pv.success && pv.byType && pv.byType.length)
        ? pv.byType.map(function (x) { return '<li style="margin:2px 0">' + esc(x.from) + ' → <b>' + esc(x.to) + '</b> <span style="color:#94a3b8">(' + x.count + ')</span></li>'; }).join('')
        : '<li style="color:#94a3b8;list-style:none">' + esc(_t('fx_nothing_move', 'Nessun dato storico da spostare.')) + '</li>';
      var hasData = pv && pv.success && pv.total > 0;
      var inner =
        '<p class="fx-copy">' +
        esc(_t('fx_will_create', 'Creerò la cartella')) + ' <b>MappAI - file</b> ' + esc(_t('fx_in', 'in')) +
        ':<br><code class="fx-path">' + esc(filesRoot) + '</code></p>' +
        (annuale ? '<p class="fx-copy">' + esc(notaAnnuale()) + '</p>' : hasData
          ? '<div class="fx-migration">' +
            '<div style="font-size:12px;font-weight:700;color:#4338ca;margin-bottom:6px">' + esc(_t('fx_move_title', 'Sposto i dati esistenti')) + '</div>' +
            '<ul style="font-size:12.5px;color:#334155;padding-left:18px;margin:0">' + lines + '</ul>' +
            '<label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12.5px;color:#334155;cursor:pointer">' +
            '<input type="checkbox" class="fx-migrate" checked style="width:16px;height:16px">' + esc(_t('fx_do_move', 'Sposta ora i dati esistenti nella nuova cartella')) + '</label>' +
            '<p style="font-size:11.5px;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px;margin:10px 0 0">' +
            esc(_t('fx_obsidian_warn', 'Se apri il Vault in Obsidian, dopo lo spostamento riaprilo da «MappAI - file › Classi».')) + '</p></div>'
          : '') +
        '<div class="fx-actions">' +
        '<button type="button" class="fx-cancel">' + esc(_t('fx_cancel', 'Annulla')) + '</button>' +
        '<button type="button" class="fx-confirm">' + esc(_t('fx_confirm', 'Crea e organizza')) + '</button></div>';
      var ov = overlay('folder-cog', _t('fx_setup_title', 'Organizza i file di MappAI'), inner, '560px');
      // La Cabina osserva la chiusura dell'intero percorso, non l'attesa dell'anteprima.
      if (parentOv) parentOv.remove();
      ov.querySelector('.fx-cancel').onclick = ov.querySelector('.fx-close').onclick;
      ov.querySelector('.fx-confirm').onclick = function () {
        var mig = ov.querySelector('.fx-migrate');
        var doMove = !annuale && mig ? mig.checked : false;
        var btn = ov.querySelector('.fx-confirm'); btn.disabled = true; btn.textContent = _t('fx_working', 'Sto organizzando…');
        window.electronAPI.filesSetup({ filesRoot: filesRoot, migrate: doMove }).then(function (r) {
          if (!r || !r.success) { toast((r && r.error) || _t('fx_err', 'Errore durante l\'organizzazione'), 'error'); btn.disabled = false; btn.textContent = _t('fx_confirm', 'Crea e organizza'); return; }
          // best-effort: aggiorna il path del vault attualmente caricato se è stato spostato.
          // ⚠️ `appState` è un `let` di app.js e NON sta su `window` (invariante 3):
          // con `window.appState` questo ramo non scattava mai, e la mappa aperta
          // restava legata alla cartella che la migrazione aveva appena spostato.
          try {
            var st = (typeof appState !== 'undefined') ? appState : null;
            if (r.vaultMap && st && st.activeVaultPath && r.vaultMap[st.activeVaultPath]) {
              st.activeVaultPath = r.vaultMap[st.activeVaultPath];
            }
          } catch (e) { }
          ov.remove();
          /* organizzata davvero: da qui la domanda non serve più (0088, D4) */
          try { localStorage.setItem(LS_PROMPTED, '1'); } catch (e) { }
          toast(_t('fx_done', 'Fatto! I documenti di MappAI ora vivono in una cartella sola.') + (r.moved ? ' (' + r.moved + ' ' + _t('fx_moved', 'spostati') + ')' : ''), 'success');
          if (annuale && typeof StorageManager !== 'undefined') StorageManager.syncValidVaults();
          if (window.MappAITeach && window.MappAITeach.refresh) window.MappAITeach.refresh();
        });
      };
    });
  }

  // Modale principale (stato + azioni).
  function openSettings() {
    if (!api()) { toast(_t('fx_desktop', 'Disponibile solo nell\'app desktop.'), 'warning'); return; }
    window.electronAPI.filesRootGet().then(function (st) {
      var inner;
      if (st && st.organized) {
        inner = '<p class="fx-copy">' +
          esc(_t('fx_current', 'Tutti i documenti di MappAI sono organizzati in una cartella sola:')) +
          '<br><code class="fx-path">' + esc(st.rootDir || '') + '</code></p>' +
          '<div class="fx-actions fx-actions--start">' +
          '<button type="button" class="fx-open"><i data-lucide="folder-open" style="width:15px;height:15px;flex:0 0 auto"></i>' + esc(window.tApriCartella ? window.tApriCartella() : _t('fx_open', 'Apri la cartella')) + '</button>' +   /* 0122 lotto 4b2: icona ed etichetta su una riga (l'svg è un blocco per il Tailwind), «Apri nel Finder» */
          '<button type="button" class="fx-change">' + esc(_t('fx_change', 'Cambia posizione')) + '</button></div>' +
          '<p class="fx-annualita">' + esc(st.projectsBaseDir ? notaAnnuale() : _t('fx_structure', 'Dentro: Allievi · Classi · Sistema.')) + '</p>';
      } else {
        inner = '<p class="fx-copy">' +
          esc(_t('fx_intro', 'Scegli dove MappAI deve raccogliere TUTTI i documenti che produce (mappe, report delle attività, file condivisi, classi) in una sola cartella "MappAI - file".')) + '</p>' +
          '<p class="fx-copy">' +
          esc(st?.projectsBaseDir ? notaAnnuale() : _t('fx_intro2', 'Oggi sono sparsi in più cartelle dentro Documenti. Finché non scegli, nulla cambia.')) + '</p>' +
          '<div class="fx-actions"><button type="button" class="fx-choose"><i data-lucide="folder-plus" style="width:15px;height:15px;vertical-align:-2px;margin-right:5px"></i>' + esc(_t('fx_choose', 'Scegli la posizione')) + '</button></div>';
      }
      var ov = overlay('folder-cog', _t('fx_title', 'Cartella progetti'), inner, '540px');   /* 0122 lotto 4b2 (Giacomo, 23/10): era «Cartella documenti» */
      var open = ov.querySelector('.fx-open'); if (open) open.onclick = function () { window.electronAPI.filesOpenRoot(); };
      var choose = ov.querySelector('.fx-choose'); if (choose) choose.onclick = function () { doChoose(ov, st?.projectsBaseDir); };
      var change = ov.querySelector('.fx-change'); if (change) change.onclick = function () { doChoose(ov, st?.projectsBaseDir); };
    });
  }

  function doChoose(parentOv, annuale) {
    window.electronAPI.filesRootChoose().then(function (r) {
      if (!r || r.canceled || !r.filesRoot) return;
      showSetupConfirm(r.filesRoot, parentOv, annuale);
    });
  }

  // Prompt gentile all'avvio, finché la cartella non è organizzata o non si spunta «Non chiederlo più».
  function maybePromptFirstRun() {
    if (!api()) return;
    try { if (localStorage.getItem(LS_PROMPTED) === '1') return; } catch (e) { return; }
    window.electronAPI.filesRootGet().then(function (st) {
      if (st && st.organized) { try { localStorage.setItem(LS_PROMPTED, '1'); } catch (e) { } return; }
      /* ⚠️ Il segno NON si scrive più qui, all'apertura: chiusa con «Più tardi», con la × o con ESC la
         domanda andava persa per sempre (0088, D4). Si scrive solo a cartella organizzata, oppure se
         chi legge spunta «Non chiederlo più» — e allora vale con qualunque modo di chiudere. */
      var inner = '<p class="fx-copy">' +
        esc(st?.projectsBaseDir ? notaAnnuale() : _t('fx_fr_body', 'Vuoi che MappAI raccolga tutti i suoi documenti (mappe, report, file condivisi, classi) in una sola cartella a tua scelta? Potrai spostare anche quelli già esistenti.')) + '</p>' +
        '<label class="fx-preference">' +
        '<input type="checkbox" class="fx-never" style="width:16px;height:16px">' + esc(_t('fx_never', 'Non chiederlo più')) + '</label>' +
        '<div class="fx-actions">' +
        '<button type="button" class="fx-later">' + esc(_t('fx_later', 'Più tardi')) + '</button>' +
        '<button type="button" class="fx-now">' + esc(_t('fx_setup_now', 'Scegli la posizione')) + '</button></div>';
      var ov = overlay('folder-cog', _t('fx_fr_title', 'Organizza i documenti di MappAI'), inner, '500px');
      ov.querySelector('.fx-later').onclick = function () { ov.remove(); };
      ov.querySelector('.fx-now').onclick = function () { doChoose(ov, st?.projectsBaseDir); };
      var mai = ov.querySelector('.fx-never');
      if (mai) mai.onchange = function () {
        try {
          if (mai.checked) localStorage.setItem(LS_PROMPTED, '1'); else localStorage.removeItem(LS_PROMPTED);
        } catch (e) { }
      };
    });
  }

  window.MappAIFiles = { openSettings: openSettings, maybePromptFirstRun: maybePromptFirstRun };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(maybePromptFirstRun, 1500); });
  else setTimeout(maybePromptFirstRun, 1500);

  console.log('[MappAIFiles] impostazioni cartella documenti caricate');
})();
