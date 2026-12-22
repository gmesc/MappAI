/* Packet 0070: configurazione CREA ed editor della fonte, senza AI o storage.
 * Etichette e salvataggi dal chiamante; i Banchi decidono gli stati di revisione.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(
    require('./mappai-percorso-lettura'), require('./mappai-doc-head'), require('./mappai-percorso-lettura-core'), require('./mappai-docedit-core'));
  else root.MappAIPercorsoLetturaEditor = factory(root.MappAIPercorsoLettura, root.MappAIDocHead, root.MappAIPercorsoLetturaCore, root.MappAIDocEdit);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (Generation, Head, Core, DocEdit) {
  'use strict';
  const copy = x => JSON.parse(JSON.stringify(x));
  function inheritTheme(root, host) {
    const theme = host.closest?.('[data-theme]')?.getAttribute('data-theme') || (host.closest?.('.mm-box') ? 'light' : null);
    if (root.classList.contains('ui') && ['light', 'dark'].includes(theme)) root.dataset.theme = theme;
  }
  const row = (activityType, format, difficulty, support) => ({ activityType, count: 1, format, difficulty, support });
  const PRESETS = [
    { id: 'capire-articolo', purpose: 'informativo', genre: 'articolo', rows: [
      row('trovare-informazioni', 'mc', 'base', 'leggero'), row('collegare-indizi', 'open', 'intermedia', 'guidato'),
      row('formulare-domanda', 'open', 'base', 'guidato'), row('spiegare-legami', 'open', 'intermedia', 'leggero'),
      row('scegliere-parole-chiave', 'open', 'base', 'guidato') ] },
    { id: 'controllare-lettura', rows: [
      row('verificare-domanda', 'open', 'base', 'guidato'), row('diagnosticare-lettura', 'mc', 'intermedia', 'guidato'),
      row('rileggere-passaggio', 'open', 'intermedia', 'leggero'), row('verificare-interpretazione', 'open', 'intermedia', 'leggero'),
      row('annotare-dubbio', 'open', 'base', 'leggero') ] },
    { id: 'interpretare-racconto', purpose: 'letterario', genre: 'racconto', rows: [
      row('trovare-informazioni', 'mc', 'base', 'autonomo'), row('riconoscere-funzione', 'mc', 'intermedia', 'leggero'),
      row('collegare-indizi', 'open', 'intermedia', 'leggero'), row('formulare-domanda', 'open', 'intermedia', 'autonomo'),
      row('spiegare-interpretazione', 'open', 'avanzata', 'guidato'), row('verificare-interpretazione', 'open', 'intermedia', 'autonomo') ] }
  ];
  function check(ok, path) {
    if (ok) return;
    const e = new Error('invalid_reading_planner: ' + path); e.code = 'invalid_reading_planner'; e.path = path; throw e;
  }
  function presets() { return copy(PRESETS); }
  function planForPreset(id, context) {
    const p = PRESETS.find(p => p.id === id); check(p, 'preset');
    const plan = { purpose: context.purpose, genre: context.genre, rows: copy(p.rows) };
    Generation.selectionFromPlan(plan, { idPrefix: 'check' });
    // Lo scopo/genere del testo confermato prevale sul contesto suggerito dal preset.
    return plan;
  }
  function emptyPlan(context) {
    return { purpose: context.purpose, genre: context.genre, rows: Generation.catalog().activityTypes.map(t =>
      ({ ...row(t.id, t.formats[0], 'intermedia', 'leggero'), count: 0 })) };
  }
  function validateEditable(plan, prefix) {
    const probe = copy(plan);
    // Un piano vuoto è uno stato lecito dell'editor, non una richiesta generabile.
    if (probe.rows.length && probe.rows.every(r => r.count === 0)) probe.rows[0].count = 1;
    Generation.selectionFromPlan(probe, { idPrefix: prefix });
  }
  function labelsNeeded() {
    const c = Generation.catalog();
    return ['title', 'custom', 'ready', 'apply', 'presetNotice', 'count', 'format', 'difficulty', 'support',
      'variant', 'removeVariant', 'total', 'prepare', 'preparing', 'empty', 'invalid', 'limit', 'failed', 'prepared', 'planChanged', 'purpose', 'genre',
      ...['letterario', 'informativo', 'racconto', 'articolo', 'saggio', 'altro', 'open', 'mc', 'base', 'intermedia', 'avanzata',
        'guidato', 'leggero', 'autonomo'].map(x => 'value.' + x),
      ...c.goals.map(g => 'goal.' + g.id), ...c.activityTypes.flatMap(t => ['type.' + t.id, 'hint.' + t.id]),
      ...PRESETS.flatMap(p => ['preset.' + p.id, 'presetHint.' + p.id])];
  }
  function mountPlanner(host, options) {
    const o = options || {}, labels = o.labels || {}, c = Generation.catalog(), esc = Head.esc;
    check(host && host.ownerDocument, 'host'); check(typeof o.onPrepare === 'function', 'onPrepare');
    labelsNeeded().forEach(k => check(typeof labels[k] === 'string' && labels[k].trim(), 'labels.' + k));
    const types = new Map(c.activityTypes.map(t => [t.id, t]));
    let plan = copy(o.plan || emptyPlan(o)), mode = 'custom', pending = false, destroyed = false;
    let scelto = null;   // 0137 B (gate di Giacomo, 1/11): il percorso pronto scelto resta segnato finché non se ne sceglie un altro
    // 0137 C1 (Giacomo, 1/11: «Sì, va bene»): in CREA si parte da un percorso pronto, quello adatto al tipo di testo (il primo
    // dell'elenco se nessuno lo è), mai da 0 attività. Finché il docente non tocca le quantità il percorso segue il tipo di testo.
    let automatico = false;
    const prontoPer = genre => (PRESETS.find(p => p.genre === genre) || PRESETS[0]).id;
    const vuoto = () => plan.rows.every(r => !r.count);
    if (o.partiDaPronto && !o.readOnlyContext && vuoto()) { scelto = prontoPer(plan.genre); plan = planForPreset(scelto, plan); automatico = true; }
    validateEditable(plan, o.idPrefix);
    // CREA ospita già setup-form: il box non deve annidare form né inviarlo.
    const inConsole = o.layout === 'console';
    const bento = o.layout === 'bento' || inConsole;
    const doc = host.ownerDocument, root = doc.createElement(bento ? 'section' : 'form');
    root.className = (bento || (host.closest && host.closest('.ui')) ? '' : 'ui ') + 'lettura-planner' + (bento ? ' lettura-planner--bento' : '') + (inConsole ? ' lettura-planner--console' : '') +
      (o.partiDaPronto ? ' lettura-planner--pronto' : '');   // 0137 C1: la famiglia aperta su tutta la larghezza (CSS del percorso)
    inheritTheme(root, host);
    const text = k => esc(labels[k]);
    const buttonClass = inConsole ? 'mm-btn mm-btn--secondario' : bento ? 'mn-btn' : 'ui-btn';
    const fieldClass = inConsole ? ' class="mm-campo"' : bento ? ' class="mn-sel"' : '';
    const choices = (values, selected) => values.map(v => '<option value="' + esc(v) + '"' +
      (v === selected ? ' selected' : '') + '>' + text('value.' + v) + '</option>').join('');
    function completeRows() {
      const present = new Set(plan.rows.map(r => r.activityType));
      emptyPlan(plan).rows.forEach(r => { if (!present.has(r.activityType)) plan.rows.push(r); });
    }
    function render() {
      const opened = new Set(Array.from(root.querySelectorAll('details[open][data-goal]'), el => el.dataset.goal));
      completeRows();
      const field = (name, values, selected, attrs) => '<label>' + text(name) + '<select' + fieldClass + ' data-field="' + name + '" ' +
        ((o.readOnlyContext && (name === 'purpose' || name === 'genre')) ? 'disabled' : (attrs || '')) + '>' + choices(values, selected) + '</select></label>';
      root.innerHTML = '<h2>' + text('title') + '</h2><div class="lettura-plan-context">' +
        field('purpose', ['letterario', 'informativo'], plan.purpose) + field('genre', ['racconto', 'articolo', 'saggio', 'altro'], plan.genre) +
        '</div><div class="ui-segmenti lettura-plan-modes"' + (bento ? ' hidden' : '') + '>' + ['custom', 'ready'].map(m => '<button class="' + buttonClass + '" type="button" data-mode="' + m +
          '" aria-pressed="' + (m === mode) + '">' + text(m) + '</button>').join('') + '</div>' +
        '<section class="lettura-plan-presets"' + (!bento && mode !== 'ready' ? ' hidden' : '') + '>' +
        PRESETS.map(p => '<div class="' + (inConsole ? 'mm-sez' : bento ? 'mn-lettura-preset' : 'ui-pannello') + '"><h3>' + text('preset.' + p.id) + '</h3><p>' + text('presetHint.' + p.id) +
          '</p><button class="' + buttonClass + '" type="button" data-preset="' + p.id + '" aria-pressed="' + (p.id === scelto) + '">' + text('apply') + '</button></div>').join('') +
        '<p>' + text('presetNotice') + '</p></section><div class="lettura-plan-groups">' + c.goals.map((goal, gi) =>
          '<details data-goal="' + goal.id + '"' + (opened.has(goal.id) || (!bento && (gi === 0 || plan.rows.some(r => r.count > 0 && types.get(r.activityType).goal === goal.id))) ? ' open' : '') +
          '><summary>' + text('goal.' + goal.id) + ' <span data-goal-count="' + goal.id + '"></span></summary>' +
          plan.rows.map((r, i) => {
            const t = types.get(r.activityType); if (t.goal !== goal.id) return '';
            return '<div class="lettura-plan-row" data-row="' + i + '"><div class="lettura-plan-type"><strong>' +
              text('type.' + t.id) + '</strong><p>' + text('hint.' + t.id) + '</p></div><label>' + text('count') +
              '<input' + (inConsole ? fieldClass : bento ? ' class="mn-num"' : '') + ' data-field="count" type="number" min="0" max="20" step="1" required value="' + r.count + '"></label>' +
              field('format', t.formats, r.format, t.formats.length === 1 ? 'disabled' : '') +
              field('difficulty', ['base', 'intermedia', 'avanzata'], r.difficulty) +
              field('support', ['guidato', 'leggero', 'autonomo'], r.support) +
              '<div class="lettura-plan-row-actions"><button class="' + buttonClass + '" type="button" data-variant="' + i + '">' + text('variant') + '</button>' +
              (plan.rows.findIndex(row => row.activityType === r.activityType) !== i ? '<button class="' + buttonClass + '" type="button" data-remove-variant="' + i + '">' + text('removeVariant') + '</button>' : '') + '</div></div>';
          }).join('') + '</details>').join('') + '</div><footer><p class="lettura-plan-total" aria-live="polite"></p>' +
          '<p class="lettura-plan-limit">' + neretti(text('limit')) + '</p><p role="status" class="lettura-plan-status" data-stato=""></p>' +
          '<button class="' + buttonClass + '" data-prepare' + (o.externalAction ? ' hidden' : '') + ' type="' + (bento ? 'button' : 'submit') + '">' + text('prepare') + '</button></footer>';
      refresh();
    }
    // Il piede (0087, lotto 10-lettura, Giacomo 12/10: «in BOLD solo i numeri, ed eventualmente un alert se le
    // soglie non sono bilanciate»): i numeri stanno in <strong>, il resto a peso normale; lo stato porta
    // data-stato (vuoto · limite · errore · '') e il foglio del bento lo veste da avviso.
    const neretti = s => s.replace(/\d+/g, '<strong>$&</strong>');
    function setStatus(msg, stato) { const p = root.querySelector('.lettura-plan-status'); p.textContent = msg; p.setAttribute('data-stato', stato); }
    function refresh() {
      const total = plan.rows.reduce((sum, r) => sum + (Number.isSafeInteger(r.count) ? r.count : 0), 0);
      root.querySelector('.lettura-plan-total').innerHTML = text('total') + ': <strong>' + total + '</strong>';
      for (const g of c.goals) root.querySelector('[data-goal-count="' + g.id + '"]').textContent = String(plan.rows
        .filter(r => types.get(r.activityType).goal === g.id).reduce((sum, r) => sum + (Number.isSafeInteger(r.count) ? r.count : 0), 0));
      let valid = true;
      try { Generation.selectionFromPlan(plan, { idPrefix: o.idPrefix }); } catch (_) { valid = false; }
      root.querySelector('[data-prepare]').disabled = !valid || pending;
      setStatus(valid ? '' : total === 0 ? labels.empty : labels.invalid, valid ? '' : total === 0 ? 'vuoto' : 'limite');
      o.onChange?.({ total, valid, pending });
    }
    function read(event) {
      const target = event.target, field = target.dataset.field; if (!field || pending) return;
      const container = target.closest('[data-row]');
      if (container) { plan.rows[Number(container.dataset.row)][field] = field === 'count' ? target.valueAsNumber : target.value; automatico = false; }
      else if (!o.readOnlyContext && (field === 'purpose' || field === 'genre')) {
        plan[field] = target.value;
        if (automatico && field === 'genre') { scelto = prontoPer(plan.genre); plan = planForPreset(scelto, plan); render(); return; }
      }
      refresh();
    }
    root.addEventListener('input', read); root.addEventListener('change', read);
    root.addEventListener('click', event => {
      const b = event.target.closest('button'); if (!b || !root.contains(b) || pending) return;
      if (b.dataset.mode) { mode = b.dataset.mode; root.querySelector('.lettura-plan-presets').hidden = mode !== 'ready';
        root.querySelectorAll('[data-mode]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.mode === mode))); }
      if (b.dataset.preset) { plan = planForPreset(b.dataset.preset, plan); scelto = b.dataset.preset; automatico = false; render();
        setStatus(labels.planChanged, ''); }
      if (b.hasAttribute('data-remove-variant')) {
        const index = Number(b.dataset.removeVariant), row = plan.rows[index];
        if (row && plan.rows.findIndex(r => r.activityType === row.activityType) !== index) {
          const previous = plan.rows.findIndex(r => r.activityType === row.activityType);
          plan.rows.splice(index, 1); render();
          root.querySelector('[data-variant="' + previous + '"]')?.focus({ preventScroll: true });
        }
        return;
      }
      if (b.hasAttribute('data-variant')) {
        const previous = plan.rows[Number(b.dataset.variant)];
        const variants = ['base', 'intermedia', 'avanzata'].flatMap(difficulty => ['guidato', 'leggero', 'autonomo']
          .map(support => ({ ...previous, count: 0, difficulty, support })));
        const variant = variants.find(v => !plan.rows.some(r => ['activityType', 'format', 'difficulty', 'support'].every(k => r[k] === v[k])));
        if (variant) { plan.rows.push(variant); render();
          const last = root.querySelector('[data-row="' + (plan.rows.length - 1) + '"]'); last.closest('details').open = true;
          last.querySelector('input').focus({ preventScroll: true }); }
      }
    });
    async function prepare(event) {
      event.preventDefault(); event.stopPropagation(); if (pending || destroyed) return;
      let selected; try { selected = Generation.selectionFromPlan(plan, { idPrefix: o.idPrefix }); }
      catch (_) { refresh(); return; }
      pending = true; refresh(); root.setAttribute('aria-busy', 'true');
      const locked = Array.from(root.querySelectorAll('button,select,input')).map(el => [el, el.disabled]);
      locked.forEach(([el]) => { el.disabled = true; });
      setStatus(labels.preparing, '');
      try { await o.onPrepare(copy(selected), copy(plan));
        if (!destroyed) setStatus(labels.prepared, '');
      } catch (error) { if (!destroyed) setStatus(error.message || labels.failed, 'errore'); }
      finally { pending = false; if (!destroyed) { root.removeAttribute('aria-busy');
        locked.forEach(([el, disabled]) => { el.disabled = disabled; });
        refresh(); } }
    }
    if (bento) {
      root.addEventListener('click', event => {
        if (event.target.closest('[data-prepare]')) prepare(event);
      });
      // Invio nella quantità non avvia il generatore di mappe del form esterno.
      root.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing && event.target.matches('input')) event.preventDefault();
      });
    } else root.addEventListener('submit', prepare);
    render(); host.appendChild(root);
    return { element: root, prepare: () => prepare({ preventDefault() {}, stopPropagation() {} }), getPlan: () => copy(plan), getSelection: () => Generation.selectionFromPlan(plan, { idPrefix: o.idPrefix }),
      setPlan: value => { check(!pending && !destroyed, 'busy'); validateEditable(value, o.idPrefix); plan = copy(value); render(); },
      destroy: () => { destroyed = true; root.remove(); } };
  }
  function plannerLabels() {
    const t = (key, fallback) => typeof window !== 'undefined' && typeof window.t === 'function' ? window.t(key, fallback) : fallback;
    return {
      "title": t("pl_plan_title", "Leggere e lavorare sul testo"),
      "custom": t("pl_plan_custom", "Scelgo le abilità"),
      "ready": t("pl_plan_ready", "Parto da un percorso pronto"),
      "apply": t("pl_plan_apply", "Usa questo percorso"),
      "presetNotice": t("pl_plan_presetNotice", "Ogni percorso compila le opzioni qui sotto. Puoi modificarle. Il testo deve offrire gli indizi necessari; classe e genere non determinano da soli la difficoltà."),
      "count": t("pl_plan_count", "Quantità"),
      "format": t("pl_plan_format", "Risposta"),
      "difficulty": t("pl_plan_difficulty", "Difficoltà"),
      "support": t("pl_plan_support", "Aiuto"),
      "removeVariant": t("pl_plan_remove_variant", "Rimuovi variante"),
      "variant": t("pl_plan_variant", "Differenzia questa attività"),
      "total": t("pl_plan_total", "Attività richieste"),
      "prepare": t("pl_plan_prepare", "Prepara il percorso"),
      "preparing": t("pl_plan_preparing", "Preparazione del percorso…"),
      "empty": t("pl_plan_empty", "Scegli almeno un’attività aumentando la quantità."),
      "invalid": t("pl_plan_invalid", "Controlla quantità e varianti: non ripetere la stessa combinazione e rispetta i limiti indicati."),
      "limit": t("pl_plan_limit", "Fino a 20 attività per riga e 40 in totale."),
      "failed": t("pl_plan_failed", "Non è stato possibile preparare il percorso. Le scelte sono conservate."),
      "prepared": t("pl_plan_prepared", "Percorso preparato. Prosegui con il controllo del testo."),
      "planChanged": t("pl_plan_planChanged", "Percorso applicato. Tutte le opzioni sono modificabili."),
      "purpose": t("pl_plan_purpose", "Scopo di lettura"),
      "genre": t("pl_plan_genre", "Tipo di testo"),
      "value.letterario": t("pl_plan_value_letterario", "Esperienza letteraria"),
      "value.informativo": t("pl_plan_value_informativo", "Acquisire e usare informazioni"),
      "value.racconto": t("pl_plan_value_racconto", "Racconto"),
      "value.articolo": t("pl_plan_value_articolo", "Articolo"),
      "value.saggio": t("pl_plan_value_saggio", "Estratto di saggio"),
      "value.altro": t("pl_plan_value_altro", "Altro testo"),
      "value.open": t("pl_plan_value_open", "Aperta"),
      "value.mc": t("pl_plan_value_mc", "Scelta multipla"),
      "value.base": t("pl_plan_value_base", "Base"),
      "value.intermedia": t("pl_plan_value_intermedia", "Intermedia"),
      "value.avanzata": t("pl_plan_value_avanzata", "Avanzata"),
      "value.guidato": t("pl_plan_value_guidato", "Guidato"),
      "value.leggero": t("pl_plan_value_leggero", "Leggero"),
      "value.autonomo": t("pl_plan_value_autonomo", "Autonomo"),
      "goal.comprendere": t("pl_plan_goal_comprendere", "Comprendere il testo"),
      "goal.controllare-comprensione": t("pl_plan_goal_controllare_comprensione", "Controllare la comprensione"),
      "goal.costruire-domande": t("pl_plan_goal_costruire_domande", "Costruire domande"),
      "goal.spiegare": t("pl_plan_goal_spiegare", "Spiegare con indizi"),
      "goal.tracce-personali": t("pl_plan_goal_tracce_personali", "Tracce personali per ricontrollarsi"),
      "type.trovare-informazioni": t("pl_plan_type_trovare_informazioni", "Ritrovare informazioni"),
      "hint.trovare-informazioni": t("pl_plan_hint_trovare_informazioni", "Cercare un dato pertinente distinguendolo da informazioni vicine."),
      "type.collegare-indizi": t("pl_plan_type_collegare_indizi", "Collegare indizi"),
      "hint.collegare-indizi": t("pl_plan_hint_collegare_indizi", "Ricavare una conclusione e spiegare che cosa la sostiene."),
      "type.riconoscere-funzione": t("pl_plan_type_riconoscere_funzione", "Capire la funzione di un passaggio"),
      "hint.riconoscere-funzione": t("pl_plan_hint_riconoscere_funzione", "Spiegare il contributo di una parte al significato del testo."),
      "type.diagnosticare-lettura": t("pl_plan_type_diagnosticare_lettura", "Controllare gli indizi"),
      "hint.diagnosticare-lettura": t("pl_plan_hint_diagnosticare_lettura", "Verificare un’interpretazione collegando gli indizi del testo."),
      "type.rileggere-passaggio": t("pl_plan_type_rileggere_passaggio", "Rileggere con uno scopo"),
      "hint.rileggere-passaggio": t("pl_plan_hint_rileggere_passaggio", "Individuare dove tornare e come controllare un dubbio."),
      "type.verificare-interpretazione": t("pl_plan_type_verificare_interpretazione", "Verificare un’interpretazione"),
      "hint.verificare-interpretazione": t("pl_plan_hint_verificare_interpretazione", "Confermare, correggere o lasciare aperta una lettura con motivi testuali."),
      "type.formulare-domanda": t("pl_plan_type_formulare_domanda", "Formulare una domanda"),
      "hint.formulare-domanda": t("pl_plan_hint_formulare_domanda", "Scrivere una domanda utile e indicare dove cercare la risposta."),
      "type.verificare-domanda": t("pl_plan_type_verificare_domanda", "Precisare una domanda"),
      "hint.verificare-domanda": t("pl_plan_hint_verificare_domanda", "Controllare se una domanda è risolvibile e migliorarla se serve."),
      "type.spiegare-legami": t("pl_plan_type_spiegare_legami", "Spiegare un legame"),
      "hint.spiegare-legami": t("pl_plan_hint_spiegare_legami", "Rendere comprensibile una relazione conservando condizioni e referenti."),
      "type.spiegare-interpretazione": t("pl_plan_type_spiegare_interpretazione", "Spiegare un’interpretazione"),
      "hint.spiegare-interpretazione": t("pl_plan_hint_spiegare_interpretazione", "Costruire una lettura motivata senza limitarsi a un riassunto."),
      "type.scegliere-parole-chiave": t("pl_plan_type_scegliere_parole_chiave", "Scegliere parole chiave e collegarle"),
      "hint.scegliere-parole-chiave": t("pl_plan_hint_scegliere_parole_chiave", "Creare una traccia personale che aiuti a ricostruire il significato."),
      "type.annotare-dubbio": t("pl_plan_type_annotare_dubbio", "Annotare un dubbio e un controllo"),
      "hint.annotare-dubbio": t("pl_plan_hint_annotare_dubbio", "Tenere traccia di che cosa verificare e del passaggio utile."),
      "preset.capire-articolo": t("pl_plan_preset_capire_articolo", "Capire e spiegare un articolo"),
      "presetHint.capire-articolo": t("pl_plan_presetHint_capire_articolo", "5 attività · Punto di partenza per la prima media. Dalla ricerca di informazioni a domande e spiegazioni personali."),
      "preset.controllare-lettura": t("pl_plan_preset_controllare_lettura", "Controllare la lettura"),
      "presetHint.controllare-lettura": t("pl_plan_presetHint_controllare_lettura", "5 attività · Prima e seconda media. Esaminare domande, verificare indizi e annotare un controllo."),
      "preset.interpretare-racconto": t("pl_plan_preset_interpretare_racconto", "Interpretare un racconto"),
      "presetHint.interpretare-racconto": t("pl_plan_presetHint_interpretare_racconto", "6 attività · Punto di partenza per la seconda media. Funzione dei passaggi, interpretazioni e spiegazioni."),
    };
  }
  function sourceLabels() {
    const t = (key, fallback) => typeof window !== 'undefined' && typeof window.t === 'function' ? window.t(key, fallback) : fallback;
    return {
      "title": t("pl_source_title", "Controlla il testo"),
      "original": t("pl_source_original", "Testo acquisito dalla fonte"),
      "originalFallback": t("pl_source_originalFallback", "Qui è mostrata una copia del testo all’apertura. Confrontala con il documento originale per verificare l’estrazione."),
      "edited": t("pl_source_edited", "Testo ricomposto"),
      "provenance": t("pl_source_provenance", "Fonte"),
      "block": t("pl_source_block", "Blocco"),
      "blockType": t("pl_source_blockType", "Tipo di blocco"),
      "blockText": t("pl_source_blockText", "Testo del blocco"),
      "save": t("pl_source_save", "Salva le correzioni"),
      "review": t("pl_source_review", "Salva e verifica il testo"),
      "saving": t("pl_source_saving", "Salvataggio…"),
      "reviewing": t("pl_source_reviewing", "Apertura del controllo del testo…"),
      "saved": t("pl_source_saved", "Correzioni salvate."),
      "reviewOpened": t("pl_source_reviewOpened", "Consulta lo stato della revisione del testo nel pannello Revisione."),
      "failed": t("pl_source_failed", "Il salvataggio non è riuscito. Le correzioni restano aperte."),
      "invalid": t("pl_source_invalid", "Controlla i blocchi: il testo non può essere vuoto e tutti i rimandi devono restare validi."),
      "readOnly": t("pl_source_readOnly", "Testo consultabile. La modifica del percorso non è attiva."),
      "emphasisNotice": t("pl_source_emphasisNotice", "L’estrazione acquisisce il testo, ma non recupera grassetti e corsivi. Controlla struttura ed enfasi confrontandole con il documento originale."),
      "emphasisPresent": t("pl_source_emphasisPresent", "Enfasi già presenti nel blocco"),
      "removeEmphasis": t("pl_source_removeEmphasis", "Rimuovi enfasi"),
      "boldSelection": t("pl_source_boldSelection", "Grassetto alla selezione"),
      "italicSelection": t("pl_source_italicSelection", "Corsivo alla selezione"),
      "emphasisInvalid": t("pl_source_emphasisInvalid", "Seleziona una parte di testo non vuota, senza dividere un carattere."),
      "emphasisChanged": t("pl_source_emphasisChanged", "Il testo modificato contiene enfasi: ripristina le parole oppure usa «Rimuovi enfasi» prima di salvarlo."),
      "mergeNext": t("pl_source_mergeNext", "Unisci al blocco seguente"),
      "split": t("pl_source_split", "Dividi nel punto del cursore"),
      "splitHint": t("pl_source_splitHint", "Per dividere un blocco, posiziona il cursore nel testo. Per unire un paragrafo spezzato tra pagine, usa «Unisci al blocco seguente»."),
      "splitInvalid": t("pl_source_splitInvalid", "Posiziona il cursore tra due parti di testo non vuote, senza dividere un carattere."),
      "structureLocked": t("pl_source_structureLocked", "Sono già presenti attività: la divisione e l’unione dei blocchi sono disattivate per conservare i rimandi."),
      "idFailed": t("pl_source_idFailed", "Non è stato possibile creare un nuovo blocco. Il testo non è stato diviso."),
      "type.paragraph": t("pl_source_type_paragraph", "Paragrafo"),
      "type.heading": t("pl_source_type_heading", "Titolo"),
      "type.dialogue": t("pl_source_type_dialogue", "Dialogo"),
      "type.list-item": t("pl_source_type_list_item", "Voce di elenco"),
      "type.reference": t("pl_source_type_reference", "Riferimento"),   // 0137 B: autore, raccolta, editore, fonte
      // 0137 (B2): il documento continuo, con gli strumenti sul blocco col cursore
      "docNotice": t("pl_source_docNotice", "L’estrazione non recupera grassetti e corsivi: confrontali con l’originale."),
      "blocksCount": t("pl_source_blocksCount", "blocchi"),
      "blockOne": t("pl_source_blockOne", "blocco"),
      "originalShort": t("pl_source_originalShort", "Originale"),
      "openFile": t("pl_source_openFile", "Apri il file"),
      "originalLoading": t("pl_source_originalLoading", "Apertura dell’originale…"),
      "originalFailed": t("pl_source_originalFailed", "L’originale non si apre qui: usa «Apri il file»."),
      "verify": t("pl_source_verify", "Verifica il testo"),
      "generate": t("pl_source_generate", "Genera le attività"),
      "configure": t("pl_source_configure", "Attività da preparare"),
      "exit": t("pl_source_exit", "Esci"),
      "saveShort": t("pl_source_saveShort", "Salva"),
      "splitHere": t("pl_source_splitHere", "Dividi qui"),
      "mergeShort": t("pl_source_mergeShort", "Unisci al seguente"),
      "blockTools": t("pl_source_blockTools", "Strumenti del blocco"),
      "editBlock": t("pl_source_editBlock", "Modifica il blocco"),
      "zoomOut": t("pl_source_zoomOut", "Testo più piccolo"),
      "zoomIn": t("pl_source_zoomIn", "Testo più grande"),
      "zoomReset": t("pl_source_zoomReset", "Grandezza normale del testo"),
      // gate del 1/11: la maniglia fra l'originale e il testo, e lo zoom delle pagine
      "origZoomOut": t("pl_source_origZoomOut", "Pagine più piccole"),
      "origZoomIn": t("pl_source_origZoomIn", "Pagine più grandi"),
      "origZoomReset": t("pl_source_origZoomReset", "Grandezza normale delle pagine"),
      "origOpen": t("pl_source_origOpen", "Riapri l’originale: trascina o fai clic"),
      "origMove": t("pl_source_origMove", "Sposta il confine fra l’originale e il testo; oltre il bordo sinistro l’originale si chiude"),
    };
  }
  const SOURCE_DOC_LABELS = ['docNotice', 'blocksCount', 'blockOne', 'originalShort', 'openFile', 'originalLoading', 'originalFailed', 'verify', 'generate',
    'configure', 'exit', 'saveShort', 'splitHere', 'mergeShort', 'blockTools', 'editBlock', 'zoomOut', 'zoomIn', 'zoomReset',
    'origZoomOut', 'origZoomIn', 'origZoomReset', 'origOpen', 'origMove'];
  function sourceLabelsNeeded() {
    return ['title', 'original', 'originalFallback', 'edited', 'provenance', 'block', 'blockType', 'blockText',
      'save', 'review', 'saving', 'reviewing', 'saved', 'reviewOpened', 'failed', 'invalid', 'readOnly',
      'emphasisNotice', 'emphasisPresent', 'removeEmphasis', 'boldSelection', 'italicSelection', 'emphasisInvalid', 'emphasisChanged', 'mergeNext', 'split',
      'splitHint', 'splitInvalid', 'structureLocked', 'idFailed',
      ...Core.BLOCK_TYPES.map(x => 'type.' + x), ...SOURCE_DOC_LABELS];
  }
  function barraZoom(editor, attr, labels, classe = '') {
    const opzioni = {classe:'de-zoom' + classe, icona:'zoom-in', etichetta:labels.reset,
      meno:labels.meno, piu:labels.piu, reset:labels.reset, azione:d=>' '+attr+'="'+d+'"'};
    if (editor?.comandoMisura) return editor.comandoMisura(opzioni);
    return '<div class="' + opzioni.classe + '"><button type="button" class="de-zbtn"' + opzioni.azione(-1) + ' aria-label="' + Head.esc(labels.meno) +
      '">−</button><button type="button" class="de-zlbl"' + opzioni.azione(0) + ' title="' + Head.esc(labels.reset) +
      '"></button><button type="button" class="de-zbtn"' + opzioni.azione(1) + ' aria-label="' + Head.esc(labels.piu) + '">+</button></div>';
  }

  function mostraMisuraZoom(editor, label, zoom) {
    if (!label) return;
    if (editor?.aggiornaZoom) editor.aggiornaZoom(label, zoom);
    else label.textContent = Math.round(zoom * 100) + '%';
  }

  let sourceInstance = 0;
  function mountSource(host, options) {
    const o = options || {}, labels = o.labels || {}, esc = Head.esc, readOnly = !!o.readOnly;
    check(host && host.ownerDocument, 'host'); Core.validateDraft(o.draft);
    sourceLabelsNeeded().forEach(k => check(typeof labels[k] === 'string' && labels[k].trim(), 'labels.' + k));
    if (!readOnly) {
      check(typeof o.onSave === 'function', 'onSave'); check(typeof o.onReview === 'function', 'onReview');
    }
    // 0137 (B2): con `documento` la fonte è un documento solo che scorre, nella veste degli editor (.de-*); gli strumenti
    // compaiono sopra il blocco col cursore e la barra porta le azioni della console. Senza, il disegno di sempre.
    const D = !!o.documento;
    if (D) check(typeof o.onExit === 'function', 'onExit');
    const doc = host.ownerDocument, root = doc.createElement('section'), prefix = 'lettura-source-' + (++sourceInstance);
    const inConsole = !!host.closest?.('.mm-box');
    const buttonClass = inConsole ? 'mm-btn mm-btn--secondario' : 'ui-btn';
    root.className = (inConsole ? '' : 'ui ') + 'lettura-source-editor' + (inConsole ? ' lettura-source-editor--console' : '') + (D ? ' lettura-source-doc de-doc' : '');
    inheritTheme(root, host);
    let draft = copy(o.draft), pending = false, destroyed = false;
    let emphasisTexts = new Map(draft.source.paragraphs.map(p => [p.id, p.text]));
    const provenance = draft.source.provenance;
    const original = typeof o.originalText === 'string' ? o.originalText
      : typeof provenance.originalText === 'string' ? provenance.originalText : null;
    const originalText = original === null ? draft.source.paragraphs.map(p => p.text).join('\n\n') : original;
    const sourceName = [provenance.name, provenance.kind, provenance.originalPath || provenance.vaultRel].filter(Boolean).join(' · ');
    const text = k => esc(labels[k]);
    const fail = key => { const e = new Error(labels[key]); e.sourceEditor = true; throw e; };
    const icon = name => '<i data-lucide="' + name + '" aria-hidden="true"></i>', orig = D && o.originale ? o.originale : null;
    const editorDoc = doc.defaultView?.MappAIDocEditor;
    const barraDoc = () => '<div class="de-bar lettura-source-barra">' +
      barraZoom(editorDoc,'data-source-zoom',{meno:labels.zoomOut,piu:labels.zoomIn,reset:labels.zoomReset}) + '<div class="de-spacer"></div>' +
      (orig ? '<button type="button" class="de-btn" data-source-originale aria-pressed="false">' + icon('columns-2') + '<span>' + text('originalShort') + '</span></button>' : '') +
      (!readOnly && typeof o.onConfigure === 'function' ? '<button type="button" class="de-btn" data-source-configura>' + icon('sliders-horizontal') + '<span>' + text('configure') + '</span></button>' : '') +
      (readOnly ? '' : '<button type="button" class="de-btn" data-source-save title="' + text('saveShort') + '" aria-label="' + text('saveShort') + '">' +
        icon('save') + '</button><button type="button" class="de-btn de-primary" data-source-principale></button>') +
      '<button type="button" class="de-btn' + (readOnly ? ' de-primary' : '') + '" data-source-esci>' + text('exit') + '</button></div>';
    const documentoHtml = () => barraDoc() + '<div class="lettura-source-corpo" data-orig="0">' +
      (orig ? '<aside class="lettura-source-orig" hidden aria-label="' + text('originalShort') + '"><div class="lettura-source-orig-testa de-toolbar-controls"><span>' +
        text('originalShort') + ' · ' + esc(orig.nome || provenance.name || draft.title) + '</span>' +
        barraZoom(editorDoc,'data-source-orig-zoom',{meno:labels.origZoomOut,piu:labels.origZoomIn,reset:labels.origZoomReset},
          ' lettura-source-orig-zoom') +
        (typeof orig.apri === 'function' ? '<button type="button" class="de-btn" data-source-apri-file>' + icon('external-link') + '<span>' + text('openFile') + '</span></button>' : '') +
        '</div><div class="lettura-source-orig-pagine" data-source-orig-pagine></div></aside><div class="lettura-source-maniglia" role="separator" aria-orientation="vertical" tabindex="0"></div>' : '') +
      '<div class="lettura-source-scorre"><div class="lettura-source-foglio">' +
      '<p class="lettura-source-testa"><b>' + esc(provenance.name || draft.title) + '</b> <span data-source-conta></span></p>' +
      (o.errore ? '<p class="lettura-source-errore" role="alert">' + esc(o.errore) + '</p>' : '') +
      '<p class="lettura-source-avviso">' + text('docNotice') + '</p>' + (readOnly ? '<p class="lettura-source-avviso">' + text('readOnly') + '</p>' : '') +
      '<div class="lettura-source-blocchi" data-source-blocks></div></div></div></div>' +
      '<p class="lettura-source-status" role="status" aria-live="polite" tabindex="-1"></p>';
    root.innerHTML = D ? documentoHtml() : '<h2>' + text('title') + '</h2><p class="lettura-source-provenance">' + text('provenance') + ': ' + esc(sourceName) + '</p>' +
      '<p class="lettura-source-notice">' + text('emphasisNotice') + '</p>' +
      (readOnly ? '<p class="lettura-source-notice">' + text('readOnly') + '</p>' : '') +
      '<div class="lettura-source-columns"><section class="lettura-source-original" aria-labelledby="' + prefix + '-original"><h3 id="' + prefix + '-original">' +
      text('original') + '</h3>' + (original === null ? '<p>' + text('originalFallback') + '</p>' : '') + '<pre>' + esc(originalText) + '</pre></section>' +
      '<section class="lettura-source-blocks" aria-labelledby="' + prefix + '-edited"><h3 id="' + prefix + '-edited">' + text('edited') + '</h3><div data-source-blocks></div></section></div>' +
      '<footer><p class="lettura-source-status" role="status" aria-live="polite" tabindex="-1"></p>' + (readOnly ? '' :
        '<div class="lettura-source-actions"><button type="button" class="' + buttonClass + '" data-source-save>' + text('save') + '</button>' +
        '<button type="button" class="' + buttonClass + '" data-source-review>' + text('review') + '</button></div>') + '</footer>';
    const blocks = root.querySelector('[data-source-blocks]'), status = root.querySelector('.lettura-source-status');
    function say(message, error) {
      status.setAttribute('role', error ? 'alert' : 'status'); status.textContent = message;
      if (D && message && (error || message === labels.saved) && typeof o.avvisa === 'function') o.avvisa(message, error ? 'error' : 'success');
    }
    function errorMessage(error) {
      say(error && error.sourceEditor ? error.message
        : error && error.code === 'invalid_reading_path' ? labels.invalid : (error && error.message) || labels.failed, true);
    }
    function renderBlocks() { if (D) renderDoc(); else renderTabella(); }
    function renderTabella() {
      blocks.innerHTML = draft.source.paragraphs.map((p, i) => '<fieldset class="lettura-source-block" data-source-block="' + esc(p.id) + '"><legend>' +
        text('block') + ' ' + (i + 1) + '</legend><label>' + text('blockType') + '<select class="' + (inConsole ? 'mm-campo' : '') + '" data-source-type' + (readOnly ? ' disabled' : '') + '>' +
        Core.BLOCK_TYPES.map(type => '<option value="' + type + '"' + (type === p.type ? ' selected' : '') + '>' + text('type.' + type) + '</option>').join('') +
        '</select></label><label>' + text('blockText') + '<textarea class="' + (inConsole ? 'mm-campo mm-campo--cresce' : '') + '" data-source-text rows="3"' + (readOnly ? ' readonly' : '') + '>' + esc(p.text) + '</textarea></label>' +
        (p.emphasis.length ? '<p class="lettura-source-notice">' + text('emphasisPresent') + ' (' + p.emphasis.length + ')</p><ul>' + p.emphasis.map(e => '<li><' + e.kind + '>' + esc(p.text.slice(e.start, e.end)) + '</' + e.kind + '></li>').join('') + '</ul>' +
          (readOnly ? '' : '<div class="lettura-source-actions"><button type="button" class="' + buttonClass + '" data-source-clear-emphasis>' + text('removeEmphasis') + '</button></div>') : '') +
        (readOnly ? '' : '<div class="lettura-source-actions"><button type="button" class="' + buttonClass + '" data-source-emphasis="strong">' + text('boldSelection') + '</button><button type="button" class="' + buttonClass + '" data-source-emphasis="em">' + text('italicSelection') + '</button></div><p class="lettura-source-notice">' + text(draft.activities.length ? 'structureLocked' : 'splitHint') + '</p><div class="lettura-source-actions">' +
          '<button type="button" class="' + buttonClass + '" data-source-split' + (draft.activities.length ? ' disabled' : '') + '>' + text('split') + '</button>' +
          '<button type="button" class="' + buttonClass + '" data-source-merge' + (draft.activities.length || i === draft.source.paragraphs.length - 1 ? ' disabled' : '') + '>' + text('mergeNext') + '</button></div>') + '</fieldset>').join('');
    }
    // ── 0137 (B2): il documento ─────────────────────────────────────────────
    let attivoId = null, disegnato = false, zoom = 1;
    try { zoom = DocEdit.nearestZoom(globalThis.localStorage?.getItem(ZOOM_KEY)); } catch (_) { /* preferenza facoltativa */ }
    const forma = d => JSON.stringify(d.source.paragraphs.map(p => [p.id, p.type, p.text, p.emphasis]));
    let salvato = forma(draft);
    // grassetti e corsivi resi sul testo (le enfasi possono sovrapporsi: si apre e si chiude a ogni cambio)
    function conEnfasi(p) {
      const f = new Array(p.text.length).fill(0);
      p.emphasis.forEach(e => { for (let i = e.start; i < e.end; i++) f[i] |= e.kind === 'strong' ? 1 : 2; });
      let out = '', run = '', cur = f[0] || 0;
      const flush = () => { if (run) out += (cur & 1 ? '<strong>' : '') + (cur & 2 ? '<em>' : '') + esc(run) + (cur & 2 ? '</em>' : '') + (cur & 1 ? '</strong>' : ''); run = ''; };
      for (let i = 0; i < p.text.length; i++) { if (f[i] !== cur) { flush(); cur = f[i]; } run += p.text[i]; }
      flush(); return out;
    }
    function renderDoc() {
      const total = draft.source.paragraphs.length, locked = !!draft.activities.length;
      blocks.innerHTML = draft.source.paragraphs.map((p, i) => {
        const on = !readOnly && p.id === attivoId;
        const strumenti = !on ? '' : '<div class="lettura-source-strumenti de-toolbar-controls" role="toolbar" aria-label="' + text('blockTools') + '">' +
          '<select class="de-ns-sel" data-source-type aria-label="' + text('blockType') + '" title="' + text('blockType') + '">' +
          Core.BLOCK_TYPES.map(type => '<option value="' + type + '"' + (type === p.type ? ' selected' : '') + '>' + text('type.' + type) + '</option>').join('') + '</select>' +
          '<button type="button" class="de-btn lettura-source-ico" data-source-emphasis="strong" title="' + text('boldSelection') + '" aria-label="' + text('boldSelection') + '"><b>B</b></button>' +
          '<button type="button" class="de-btn lettura-source-ico" data-source-emphasis="em" title="' + text('italicSelection') + '" aria-label="' + text('italicSelection') + '"><i>I</i></button>' +
          (p.emphasis.length ? '<button type="button" class="de-btn" data-source-clear-emphasis title="' + text('emphasisPresent') + ' (' + p.emphasis.length + ')">' + text('removeEmphasis') + '</button>' : '') +
          '<button type="button" class="de-btn" data-source-split title="' + text(locked ? 'structureLocked' : 'splitHint') + '"' + (locked ? ' disabled' : '') + '>' + text('splitHere') + '</button>' +
          '<button type="button" class="de-btn" data-source-merge title="' + text(locked ? 'structureLocked' : 'mergeNext') + '"' + (locked || i === total - 1 ? ' disabled' : '') + '>' + text('mergeShort') + '</button></div>';
        const corpo = on ? '<textarea class="lettura-source-campo" data-source-text rows="1" aria-label="' + text('block') + ' ' + (i + 1) + '">' + esc(p.text) + '</textarea>'
          : '<div class="lettura-source-leggi" data-source-leggi>' + conEnfasi(p) + '</div>';
        // il numero del blocco è il bottone per entrarci da tastiera; il testo resta testo, letto per intero dai lettori di schermo
        const numero = numeroHtml(i + 1, p.type);
        return '<div class="lettura-source-blocco' + (on ? ' is-attivo' : '') + '" data-source-block="' + esc(p.id) + '" data-tipo="' + esc(p.type) + '">' + strumenti +
          (on || readOnly ? '<div class="lettura-source-num">' + numero + '</div>'
            : '<button type="button" class="lettura-source-num" data-source-modifica aria-label="' + text('editBlock') + ' ' + (i + 1) + '">' + numero + '</button>') + corpo + '</div>';
      }).join('');
      root.querySelector('[data-source-conta]').textContent = total + ' ' + (total === 1 ? labels.blockOne : labels.blocksCount);
      const campo = blocks.querySelector('[data-source-text]'); if (campo) adatta(campo);
      const tipo = blocks.querySelector('[data-source-type]');
      if (tipo) editorDoc?.menuDaSelect?.(tipo);
      aggiorna(); doc.defaultView?.safeCreateIcons?.({ root });
    }
    // il campo cresce col testo da sé (field-sizing, anche quando la colonna si stringe aprendo l'originale); altrimenti a mano
    // il numero e il chip del tipo sulla stessa riga, il chip su ogni blocco (gate di Giacomo, 1/11)
    function numeroHtml(n, type) { return '<span class="lettura-source-n">' + n + '</span><span class="lettura-source-tipo">' + text('type.' + type) + '</span>'; }
    function adatta(campo) {
      if (!campo.style || globalThis.CSS?.supports?.('field-sizing', 'content')) return;
      campo.style.height = 'auto'; if (campo.scrollHeight) campo.style.height = campo.scrollHeight + 'px';
    }
    // il bottone principale: «Genera le attività» solo col testo approvato (G1) e uguale a quello aperto o salvato
    function aggiorna() {
      const b = root.querySelector('[data-source-principale]'); if (!b) return;
      let genera = false;
      try { genera = typeof o.approvato === 'function' && !!o.approvato() && forma(collect(false)) === salvato; } catch (_) { genera = false; }
      if (b.dataset.modo === (genera ? 'genera' : 'verifica')) return;
      b.setAttribute('data-modo', genera ? 'genera' : 'verifica');
      b.innerHTML = icon(genera ? 'sparkles' : 'shield-check') + '<span>' + text(genera ? 'generate' : 'verify') + '</span>';
      doc.defaultView?.safeCreateIcons?.({ root: b });
    }
    // il punto del clic nel testo letto diventa il cursore nel campo (dove il browser lo sa dire)
    function offsetDalPunto(el, event) {
      const r = typeof doc.caretRangeFromPoint === 'function' && Number.isFinite(event?.clientX) ? doc.caretRangeFromPoint(event.clientX, event.clientY) : null;
      if (!r || typeof doc.createTreeWalker !== 'function' || !el.contains(r.startContainer)) return null;
      let n = 0; const walker = doc.createTreeWalker(el, 4);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) { if (t === r.startContainer) return n + r.startOffset; n += t.nodeValue.length; }
      return null;
    }
    function attiva(id, offset) {
      if (readOnly || pending || destroyed) return;
      draft = collect(false); attivoId = id; renderDoc();
      const campo = blocks.querySelector('[data-source-text]'); if (!campo) return;
      campo.focus(); if (Number.isSafeInteger(offset) && typeof campo.setSelectionRange === 'function') campo.setSelectionRange(offset, offset);
    }
    // L'originale a sinistra (gate del 1/11): la maniglia di ELABORA (MappAIManiglia) lo allarga, lo stringe e lo chiude oltre il
    // bordo sinistro; «Originale» apre e chiude la stessa colonna. La prima volta è chiuso, poi resta come lo si è lasciato.
    // Senza la maniglia (Node, o un modulo che manca) la colonna si apre e si chiude con `hidden`.
    const vista = doc.defaultView || {}, ORIG_KEY = 'mappai_lettura_originale', ORIG_ZOOM_KEY = 'mappai_lettura_orig_zoom';
    let maniglia = null, osservatore = null, origZoom = 1;
    try { origZoom = DocEdit.nearestZoom(globalThis.localStorage?.getItem(ORIG_ZOOM_KEY)); } catch (_) { /* preferenza facoltativa */ }
    function montaManiglia() {
      const M = vista.MappAIManiglia, K = vista.MappAIManigliaCore, corpo = root.querySelector('.lettura-source-corpo');
      const lato = root.querySelector('.lettura-source-orig'), man = root.querySelector('.lettura-source-maniglia');
      if (!M || !K || !lato || !man) return;
      try { if (globalThis.localStorage && globalThis.localStorage.getItem(ORIG_KEY) == null) globalThis.localStorage.setItem(ORIG_KEY, K.scrivi({ frazione: 0.5, chiusa: true })); }
      catch (_) { /* senza preferenza vale la predefinita */ }
      lato.hidden = false;
      maniglia = M.monta({ contenitore: corpo, pannello: lato, maniglia: man, chiave: ORIG_KEY, variabile: '--lettura-orig-w', lato: 'sinistra',
        minPannello: 260, minAltro: 360, predefinita: 0.5, stretta: '(max-width: 900px)', etichette: { apri: labels.origOpen, sposta: labels.origMove } });
      if (maniglia) corpo.classList.add('con-maniglia');   // il CSS della colonna a maniglia (il modulo mette solo le sue classi di stato)
    }
    const aperto = () => maniglia ? !maniglia.stato().chiusa : !root.querySelector('.lettura-source-orig').hidden;
    async function statoOriginale() {
      if (!orig || destroyed) return;
      const apri = aperto();
      root.querySelector('[data-source-originale]').setAttribute('aria-pressed', apri ? 'true' : 'false');
      root.querySelector('.lettura-source-corpo').setAttribute('data-orig', apri ? '1' : '0');
      if (apri && !disegnato) await disegnaOriginale();
    }
    async function disegnaOriginale() {
      const pagine = root.querySelector('[data-source-orig-pagine]');
      pagine.style.setProperty('--lettura-orig-zoom', String(origZoom));
      if (typeof orig.testo === 'string') { disegnato = true; pagine.innerHTML = '<pre>' + esc(orig.testo) + '</pre>'; return; }
      if (typeof orig.disegna !== 'function') return;
      disegnato = true; pagine.textContent = labels.originalLoading;   // lo toglie chi disegna, quando arrivano le pagine
      try { await orig.disegna(pagine, { zoom: origZoom }); }
      catch (_) { disegnato = false; if (!destroyed) pagine.textContent = labels.originalFailed; }
    }
    async function originale() {
      if (maniglia) {
        const st = maniglia.stato(), K = vista.MappAIManigliaCore;
        try { globalThis.localStorage?.setItem(ORIG_KEY, K.scrivi({ frazione: st.frazione, chiusa: !st.chiusa })); } catch (_) { /* resta com'è */ }
        maniglia.smonta(); maniglia = null; montaManiglia();
      } else { const lato = root.querySelector('.lettura-source-orig'); lato.hidden = !lato.hidden; }
      await statoOriginale();
    }
    function mostraZoomOrig() { mostraMisuraZoom(editorDoc, root.querySelector('[data-source-orig-zoom="0"]'), origZoom); }
    async function origZoomA(dir) {
      origZoom = dir === 0 ? 1 : DocEdit.stepZoom(origZoom, dir);
      try { globalThis.localStorage?.setItem(ORIG_ZOOM_KEY, String(origZoom)); } catch (_) { /* preferenza facoltativa */ }
      mostraZoomOrig();
      if (disegnato && aperto()) { disegnato = false; await disegnaOriginale(); }
    }
    function mostraZoom() {
      mostraMisuraZoom(editorDoc, root.querySelector('[data-source-zoom="0"]'), zoom);
      root.querySelector('.lettura-source-foglio').style.setProperty('--lettura-src-zoom', String(zoom));
    }
    function zoomA(dir) {
      zoom = dir === 0 ? 1 : DocEdit.stepZoom(zoom, dir);
      try { globalThis.localStorage?.setItem(ZOOM_KEY, String(zoom)); } catch (_) { /* preferenza facoltativa */ }
      mostraZoom();
    }
    async function azione(lavoro) {
      if (pending || destroyed) return;
      pending = true;
      try { await lavoro(); } catch (error) { if (!destroyed) errorMessage(error); } finally { pending = false; }
    }
    function collect(validate) {
      const candidate = copy(draft);
      blocks.querySelectorAll('[data-source-block]').forEach(el => {
        const p = candidate.source.paragraphs.find(p => p.id === el.dataset.sourceBlock);
        const field = el.querySelector('[data-source-text]'), type = el.querySelector('[data-source-type]');
        if (field) p.text = field.value;
        if (type) p.type = type.value;
      });
      if (validate) {
        if (candidate.source.paragraphs.some(p => p.emphasis.length && p.text !== emphasisTexts.get(p.id))) fail('emphasisChanged');
        Core.validateDraft(candidate);
      }
      return candidate;
    }
    function id() {
      const crypto = (doc.defaultView && doc.defaultView.crypto) || (typeof globalThis !== 'undefined' && globalThis.crypto);
      const value = typeof o.getId === 'function' ? o.getId() : crypto && typeof crypto.randomUUID === 'function' ? 'p-' + crypto.randomUUID() : '';
      if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value) || draft.source.paragraphs.some(p => p.id === value)) fail('idFailed');
      return value;
    }
    function addEmphasis(kind, block) {
      const candidate = collect(true), p = candidate.source.paragraphs.find(p => p.id === block.dataset.sourceBlock);
      const field = block.querySelector('[data-source-text]'), start = field.selectionStart, end = field.selectionEnd;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > p.text.length || !p.text.slice(start, end).trim() ||
        [start, end].some(n => n > 0 && n < p.text.length && /[\uD800-\uDBFF]/.test(p.text[n - 1]) && /[\uDC00-\uDFFF]/.test(p.text[n]))) fail('emphasisInvalid');
      if (!p.emphasis.some(e => e.start === start && e.end === end && e.kind === kind)) p.emphasis.push({ start, end, kind });
      Core.validateDraft(candidate); draft = candidate; emphasisTexts.set(p.id, p.text); renderBlocks(); say('', false);
      const next = Array.from(blocks.querySelectorAll('[data-source-block]')).find(el => el.dataset.sourceBlock === p.id).querySelector('[data-source-text]');
      next.focus(); next.setSelectionRange(start, end);
    }
    function changeStructure(action, block) {
      if (draft.activities.length) fail('structureLocked');
      const candidate = collect(true), at = candidate.source.paragraphs.findIndex(p => p.id === block.dataset.sourceBlock);
      const p = candidate.source.paragraphs[at];
      if (action === 'split') {
        const offset = block.querySelector('[data-source-text]').selectionStart;
        if (!Number.isSafeInteger(offset) || offset <= 0 || offset >= p.text.length || !p.text.slice(0, offset).trim() || !p.text.slice(offset).trim() ||
          (/[\uD800-\uDBFF]/.test(p.text[offset - 1]) && /[\uDC00-\uDFFF]/.test(p.text[offset]))) fail('splitInvalid');
        const nextId = id();
        const left = { ...p, text: p.text.slice(0, offset), emphasis: p.emphasis.filter(e => e.start < offset).map(e => ({ ...e, end: Math.min(e.end, offset) })) };
        const right = { ...p, id: nextId, text: p.text.slice(offset), emphasis: p.emphasis.filter(e => e.end > offset).map(e =>
          ({ ...e, start: Math.max(0, e.start - offset), end: e.end - offset })) };
        candidate.source.paragraphs.splice(at, 1, left, right);
        const seq = candidate.sequence.findIndex(b => b.kind === 'paragraph' && b.paragraphId === p.id);
        candidate.sequence.splice(seq + 1, 0, { kind: 'paragraph', paragraphId: nextId });
      } else {
        const next = candidate.source.paragraphs[at + 1]; if (!next) return;
        const separator = /\s$/.test(p.text) || /^\s/.test(next.text) ? '' : ' ', offset = p.text.length + separator.length;
        candidate.source.paragraphs.splice(at, 2, { ...p, text: p.text + separator + next.text,
          emphasis: p.emphasis.concat(next.emphasis.map(e => ({ ...e, start: e.start + offset, end: e.end + offset }))) });
        candidate.sequence = candidate.sequence.filter(b => b.kind !== 'paragraph' || b.paragraphId !== next.id);
      }
      Core.validateDraft(candidate); draft = candidate;
      emphasisTexts = new Map(draft.source.paragraphs.map(p => [p.id, p.text])); renderBlocks(); say('', false);
    }
    async function persist(review) {
      if (pending || destroyed || readOnly) return;
      let candidate; try { candidate = collect(true); } catch (error) { errorMessage(error); return; }
      pending = true; root.setAttribute('aria-busy', 'true'); say(labels[review ? 'reviewing' : 'saving'], false);
      const controls = Array.from(root.querySelectorAll('button,select,textarea')).map(el => [el, el.disabled]);
      controls.forEach(([el]) => { el.disabled = true; });
      try {
        const saved = await (review ? o.onReview : o.onSave)(copy(candidate));
        if (saved === false || (saved && saved.ok === false)) fail('failed');
        const next = saved && saved.kind === 'percorso-lettura' ? saved : candidate;
        Core.validateDraft(next);
        if (!destroyed) { draft = copy(next); emphasisTexts = new Map(draft.source.paragraphs.map(p => [p.id, p.text])); salvato = forma(draft);
          renderBlocks(); say(labels[review ? 'reviewOpened' : 'saved'], false); }
      } catch (error) { if (!destroyed) errorMessage(error); }
      finally { pending = false; if (!destroyed) { root.removeAttribute('aria-busy'); controls.forEach(([el, disabled]) => { el.disabled = disabled; }); } }
    }
    function onClick(event) {
      if (destroyed) return;
      if (D && !pending) {
        const leggi = event.target.closest('[data-source-leggi], [data-source-modifica]');
        if (leggi && root.contains(leggi)) {
          attiva(leggi.closest('[data-source-block]').dataset.sourceBlock, leggi.hasAttribute('data-source-leggi') ? offsetDalPunto(leggi, event) : null); return;
        }
        const nav = event.target.closest('button');
        if (nav && root.contains(nav) && !nav.disabled) {
          if (nav.hasAttribute('data-source-esci')) { o.onExit(); return; }
          if (nav.hasAttribute('data-source-originale')) { originale(); return; }
          if (nav.hasAttribute('data-source-apri-file')) { azione(() => orig.apri()); return; }
          if (nav.hasAttribute('data-source-zoom')) {
            const dir = Number(nav.dataset.sourceZoom); if (DocEdit.zoomActivation(event, dir)) zoomA(dir); return;
          }
          if (nav.hasAttribute('data-source-orig-zoom')) {
            const dir = Number(nav.dataset.sourceOrigZoom); if (DocEdit.zoomActivation(event, dir)) return origZoomA(dir); return;
          }
          if (!readOnly && nav.hasAttribute('data-source-configura')) { azione(() => o.onConfigure()); return; }
          if (!readOnly && nav.hasAttribute('data-source-principale')) {
            if (nav.dataset.modo === 'genera') azione(() => o.onGenerate()); else persist(true);
            return;
          }
        }
      }
      if (pending || readOnly) return;
      const button = event.target.closest('button'); if (!button || !root.contains(button) || button.disabled) return;
      if (button.hasAttribute('data-source-save')) { persist(false); return; }
      if (button.hasAttribute('data-source-review')) { persist(true); return; }
      const block = button.closest('[data-source-block]'); if (!block) return;
      try {
        if (button.hasAttribute('data-source-clear-emphasis')) {
          draft = collect(false); draft.source.paragraphs.find(p => p.id === block.dataset.sourceBlock).emphasis = [];
          emphasisTexts.delete(block.dataset.sourceBlock); renderBlocks(); say('', false);
        } else if (button.hasAttribute('data-source-emphasis')) addEmphasis(button.dataset.sourceEmphasis, block);
        else if (button.hasAttribute('data-source-split')) changeStructure('split', block);
        else if (button.hasAttribute('data-source-merge')) changeStructure('merge', block);
      } catch (error) { errorMessage(error); }
    }
    function onKeyDown(event) {
      if (event.key === 'Enter' && !event.isComposing && event.target.matches('input,select')) event.preventDefault();
    }
    function onInput(event) { if (D && event.target.matches('[data-source-text]')) { adatta(event.target); aggiorna(); } }
    function onChange(event) {
      if (!D || destroyed || !event.target.matches('[data-source-type]')) return;
      const blocco = event.target.closest('[data-source-block]'), num = blocco.querySelector('.lettura-source-num');
      blocco.setAttribute('data-tipo', event.target.value);
      num.innerHTML = numeroHtml(num.querySelector('.lettura-source-n').textContent, event.target.value); aggiorna();
    }
    const doppioZoom = event => { if (event.target.closest?.('[data-source-zoom="0"],[data-source-orig-zoom="0"]')) onClick(event); };
    root.addEventListener('dblclick', doppioZoom);
    root.addEventListener('click', onClick); root.addEventListener('keydown', onKeyDown);
    root.addEventListener('input', onInput); root.addEventListener('change', onChange);
    renderBlocks(); if (D) mostraZoom(); host.appendChild(root);
    if (D) {
      editorDoc?.montaTipografiaCorrezione?.(root.querySelector('.lettura-source-barra'), root);
      doc.defaultView?.safeCreateIcons?.({root});
    }
    if (D) doc.defaultView?.safeCreateIcons?.({ root });
    if (D && orig) {
      mostraZoomOrig(); montaManiglia();
      // la maniglia apre e chiude anche da sé (trascinando, con la linguetta, da tastiera): il bottone e il disegno la seguono
      if (maniglia && typeof vista.MutationObserver === 'function') {
        osservatore = new vista.MutationObserver(() => { statoOriginale(); });
        osservatore.observe(root.querySelector('.lettura-source-corpo'), { attributes: true, attributeFilter: ['class'] });
      }
      statoOriginale();
    }
    return { element: root, getDraft: () => { check(!destroyed, 'destroyed'); return collect(true); },
      destroy: () => { destroyed = true; osservatore?.disconnect(); maniglia?.smonta(); root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKeyDown);
        root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); root.removeEventListener('dblclick', doppioZoom); root.remove(); } };
  }
  // Invio in contenteditable produce div/p; il sanitizer inline scarta quei
  // contenitori. Traduci prima i confini di riga, conservando enfasi e righe vuote.
  function editableHtml(element) {
    const parts = []; let previousBlock = false;
    for (const node of element.childNodes) {
      const block = node.nodeType === 1 && /^(DIV|P)$/.test(node.tagName);
      if (parts.length && (block || previousBlock)) parts.push('<br>');
      const html = block ? (node.childNodes.length === 1 && node.firstChild.nodeName === 'BR' ? '' : editableHtml(node)) :
        node.nodeType === 3 ? Head.esc(node.textContent).replace(/&#39;/g, "'").replace(/\r?\n/g, '<br>') : node.outerHTML || '';
      parts.push(html); previousBlock = block;
    }
    return parts.join('');
  }
  function editActivity(draft, activityId, options) {
    Core.validateDraft(draft);
    const original = draft.activities.find(a => a.id === activityId); check(original, 'activityId');
    check(typeof window !== 'undefined' && window.MappAIModal?.open, 'modal');
    const o = options || {}; check(o.onSave === undefined || typeof o.onSave === 'function', 'onSave');
    const labels = materialsLabels(), activity = copy(original), snapshot = copy(draft);
    let pending = false;
    let accepted = null, liveBox = null, baseline = '', nextEvidence = 0;
    const inlineValues = copy(activity.inline || {});
    const teachingKeys = ['objective', 'reasoning', 'difficultyReason', 'strategy', 'modeling', 'strategyCheck', 'reflection', 'fadingCriterion', 'acceptedAlternatives'];
    const values = { question: activity.question, help: activity.help || '', includeHelp: activity.includeHelp !== false,
      answer: activity.teacher.answer, criteria: activity.teacher.criteria.join('\n'),
      operation: activity.operation, difficulty: activity.difficulty, scope: activity.reference.scope, lines: activity.lines,
      correct: activity.teacher.correctOptionId };
    teachingKeys.forEach(key => { values['teaching-' + key] = activity.teacher.teaching?.[key] || ''; });
    snapshot.source.paragraphs.forEach((p, i) => { values['passage-' + i] = activity.reference.paragraphIds.includes(p.id); });
    (activity.options || []).forEach((option, i) => {
      values['option-' + i] = option.text;
      values['reason-' + i] = activity.teacher.distractors.find(d => d.optionId === option.id)?.reason || '';
    });
    let evidenceRows = activity.teacher.evidence.map(e => {
      const id = nextEvidence++; values['evidence-p-' + id] = e.paragraphId; values['evidence-q-' + id] = e.quote; return id;
    });
    function currentValues() {
      const out = {};
      liveBox?.querySelectorAll('[data-campo]').forEach(el => {
        const key = el.dataset.campo;
        if (el.hasAttribute('data-rich')) {
          const html = Core.sanitizeInline(editableHtml(el));
          if (/<(?:b|i|u|span|sup|br)[ >]/.test(html)) inlineValues[key] = html; else delete inlineValues[key];
          out[key] = Core.richPlain(html);
        } else out[key] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
      });
      return out;
    }
    const field = (id, tipo, etichetta, extra) => ({ id, tipo, etichetta, valore: values[id], ...(extra || {}) });
    const choices = (items, labelFor) => items.map(id => ({ valore: id, etichetta: labelFor(id) }));
    const paragraphChoices = [{ valore: '', etichetta: labels.choosePassage }].concat(snapshot.source.paragraphs.map((p, i) =>
      ({ valore: p.id, etichetta: labels.paragraph + ' ' + (i + 1) + ': ' + p.text.slice(0, 100) })));
    function decorate(box) {
      liveBox = box; box.classList.add('lettura-activity-modal');
      if (!baseline) baseline = JSON.stringify({ values: currentValues(), evidenceRows, inline: inlineValues });
      const note = box.ownerDocument.createElement('p'); note.className = 'lettura-activity-status'; note.setAttribute('role', 'alert'); note.setAttribute('aria-live', 'polite'); note.tabIndex = -1;
      box.querySelector('.mm-foot,.lettura-inline-status')?.prepend(note);
    }
    function build() {
      const sections = [
        { titolo: labels.edit, testo: labels.editNotice, campi: [field('question', 'area', labels.question, { obbligatorio: true }),
          field('operation', 'scelta', labels.operation, { opzioni: choices(Core.OPERATIONS, op => labels['operation.' + op]) }),
          field('difficulty', 'scelta', labels.difficulty, { opzioni: choices(Core.DIFFICULTIES, v => labels[v]) }),
          ...(activity.format === 'open' ? [field('lines', 'numero', labels.lines, { min: 1, max: 100 })] : [])] },
        ...(activity.format === 'mc' ? [{ titolo: labels.mc, testo: labels.optionsHint, campi: activity.options.map((option, i) =>
          field('option-' + i, 'area', labels.option + ' ' + String.fromCharCode(65 + i), { obbligatorio: true })).concat([
          field('correct', 'scelta', labels.correct, { opzioni: activity.options.map((option, i) => ({ valore: option.id, etichetta: labels.option + ' ' + String.fromCharCode(65 + i) })) })]) }] : []),
        { titolo: labels.help, campi: [field('help', 'area', labels.help, { aiuto: labels.helpNotice }),
          field('includeHelp', 'spunta', labels.includeHelp)] },
        { titolo: labels.details, campi: [field('answer', 'area', labels.answer, { obbligatorio: true }),
          field('criteria', 'area', labels.criteria, { aiuto: labels.criteriaHint, obbligatorio: true }),
          ...teachingKeys.map(key => field('teaching-' + key, 'area', labels[key]))] },
        { titolo: labels.passages, testo: labels.passagesHint, campi: [field('scope', 'scelta', labels.referenceScope, {
          opzioni: [{ valore: 'whole', etichetta: labels.whole }, { valore: 'passages', etichetta: labels.passages }]
        }), ...snapshot.source.paragraphs.map((p, i) => field('passage-' + i, 'spunta', labels.paragraph + ' ' + (i + 1), { aiuto: p.text }))] },
        { titolo: labels.evidence, testo: labels.evidenceHint, azioni: [{ id: 'add-evidence', etichetta: labels.addEvidence, chiude: false }] }
      ];
      evidenceRows.forEach((id, i) => sections.push({ titolo: labels.evidence + ' ' + (i + 1), campi: [
        field('evidence-p-' + id, 'scelta', labels.choosePassage, { opzioni: paragraphChoices }),
        field('evidence-q-' + id, 'area', labels.quote)
      ], azioni: [{ id: 'remove-evidence-' + id, etichetta: labels.removeEvidence, chiude: false }] }));
      if (activity.format === 'mc') sections.push({ titolo: labels.distractors, testo: labels.distractorsHint,
        campi: activity.options.map((option, i) => field('reason-' + i, 'area', labels.option + ' ' + String.fromCharCode(65 + i))) });
      return { titolo: labels.edit, icona: 'pencil', taglia: 'l', sezioni: sections, veloChiude: false,
        sporco: () => !accepted && JSON.stringify({ values: currentValues(), evidenceRows, inline: inlineValues }) !== baseline,
        azioni: [{ id: '__chiudi', etichetta: labels.cancel }, { id: 'save-activity', etichetta: labels.saveActivity, ruolo: 'primario', chiude: false }],
        suApertura: decorate
      };
    }
    function candidate() {
      const changed = copy(activity);
      changed.question = String(values.question || '').trim(); changed.operation = values.operation; changed.difficulty = values.difficulty;
      changed.help = String(values.help || '').trim(); changed.includeHelp = values.includeHelp === true;
      changed.teacher.answer = String(values.answer || '').trim(); changed.teacher.criteria = String(values.criteria || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      if (activity.teacher.teaching || teachingKeys.some(key => String(values['teaching-' + key] || '').trim()))
        changed.teacher.teaching = { ...changed.teacher.teaching, ...Object.fromEntries(teachingKeys.map(key => [key, String(values['teaching-' + key] || '').trim()])) };
      changed.reference = { scope: values.scope, paragraphIds: values.scope === 'whole' ? [] : snapshot.source.paragraphs.filter((p, i) => values['passage-' + i]).map(p => p.id) };
      changed.teacher.evidence = evidenceRows.map(id => ({ paragraphId: values['evidence-p-' + id], quote: String(values['evidence-q-' + id] || '') }));
      if (!changed.teacher.criteria.length) throw new Error(labels.criteriaHint);
      if (!changed.teacher.evidence.length || changed.teacher.evidence.some(e => !e.quote.trim() || !snapshot.source.paragraphs.some(p => p.id === e.paragraphId && p.text.includes(e.quote)))) throw new Error(labels.evidenceMismatch);
      if (changed.format === 'open') changed.lines = values.lines;
      else {
        changed.options = activity.options.map((option, i) => ({ ...option, text: String(values['option-' + i] || '').trim() }));
        changed.teacher.correctOptionId = values.correct;
        changed.teacher.distractors = activity.options.flatMap((option, i) => option.id === values.correct ? [] : [{ optionId: option.id, reason: String(values['reason-' + i] || '').trim() }]);
      }
      const formatted = Object.entries(inlineValues).filter(([k, html]) =>
        typeof values[k] === 'string' && Core.richPlain(html).replace(/\s+/g, ' ').trim() === values[k].replace(/\s+/g, ' ').trim());
      if (formatted.length) changed.inline = Object.fromEntries(formatted); else delete changed.inline;
      const validated = copy(snapshot); validated.activities[validated.activities.findIndex(a => a.id === activityId)] = changed;
      Core.validateDraft(validated); return changed;
    }
    function showError(box, error) {
      const note = box.querySelector('.lettura-activity-status');
      if (note) { note.textContent = error.code === 'invalid_reading_path' ? labels.invalidActivity : labels.invalidActivity + ' ' + error.message; note.focus(); }
    }
    async function apply(box) {
      let changed; try { changed = candidate(); } catch (error) { showError(box, error); return; }
    const controls = Array.from(box.querySelectorAll('input,select,textarea,button')).map(el => [el, el.disabled]);
      pending = true; box.setAttribute('aria-busy', 'true'); controls.forEach(([el]) => { el.disabled = true; });
      const note = box.querySelector('.lettura-activity-status'); if (note) note.textContent = labels.working;
        try {
          const result = o.onSave ? await o.onSave(copy(changed)) : undefined;
          if (result === false || result?.ok === false) throw new Error(labels.failed);
          accepted = copy(result?.draft?.activities?.find(a => a.id === activityId) || changed);
          if (o.host) {
            Object.assign(activity, accepted); snapshot.activities[snapshot.activities.findIndex(a => a.id === activityId)] = copy(accepted);
            baseline = JSON.stringify({ values: currentValues(), evidenceRows, inline: inlineValues });
            if (note) note.textContent = labels.done;
          }
        } catch (error) { showError(box, error); }
        finally { pending = false; box.removeAttribute('aria-busy'); controls.forEach(([el, wasDisabled]) => { el.disabled = wasDisabled; }); }
        if (accepted && !o.host) box.querySelector('[data-azione="__chiudi"]').click();
        return !!accepted;
    }
    const schema = build();
    schema.suAzione = (event, box, redraw) => {
      if (pending) return false;
      liveBox = box; Object.assign(values, event.valori || {});
      if (event.azione === 'add-evidence') {
        const id = nextEvidence++; evidenceRows.push(id); values['evidence-p-' + id] = ''; values['evidence-q-' + id] = ''; const next = redraw(build()); if (!o.host) decorate(next);
      } else if (event.azione.startsWith('remove-evidence-')) {
        evidenceRows = evidenceRows.filter(id => String(id) !== event.azione.slice('remove-evidence-'.length)); const next = redraw(build()); if (!o.host) decorate(next);
      } else if (event.azione === 'save-activity') apply(box);
    };
    if (o.host) {
      const esc = Head.esc, root = o.host.ownerDocument.createElement('div'); root.className = 'lettura-inline-fields' + (o.teacherMode ? ' lettura-teacher-fields' : '');
      let destroyed = false;
      function renderInline(next) {
        const opened = new Set(Array.from(root.querySelectorAll('details[open][data-edit-fold]'), el => el.dataset.editFold));
        const fieldHtml = f => {
          const explanation = ['answer', 'criteria'].includes(f.id);
          const attrs = ' class="mm-campo' + (explanation ? ' de-expl' : '') + '" data-campo="' + esc(f.id) + '"' + (f.obbligatorio ? ' required' : '');
          const rich = o.richText && f.tipo === 'area' && /^(question|help|answer|option-\d+|reason-\d+|teaching-\w+)$/.test(f.id);
          const control = rich ? '<div' + attrs + ' data-rich contenteditable="true" role="textbox" aria-multiline="true" aria-label="' + esc(f.etichetta) + '">' + Core.inlineHtml({ inline: inlineValues }, f.id, f.valore ?? '').replace(/\r?\n/g, '<br>') + '</div>' :
            f.tipo === 'area' ? '<textarea' + attrs + ' rows="1">' + esc(f.valore ?? '') + '</textarea>' :
            f.tipo === 'scelta' ? '<select' + attrs + '>' + f.opzioni.map(p => '<option value="' + esc(p.valore) + '"' + (p.valore === f.valore ? ' selected' : '') + '>' + esc(p.etichetta) + '</option>').join('') + '</select>' :
            f.tipo === 'spunta' ? '<input type="checkbox" data-campo="' + esc(f.id) + '"' + (f.valore ? ' checked' : '') + '>' :
            '<input type="number"' + attrs + ' value="' + esc(f.valore ?? '') + '" min="' + f.min + '" max="' + f.max + '">';
          return '<label class="lettura-inline-field' + (f.tipo === 'spunta' ? ' lettura-inline-check' : '') + (explanation ? ' de-expl-row' : '') + '"><span' + (explanation ? ' class="de-lbl"' : '') + '>' + esc(f.etichetta) + '</span>' + control +
            (f.aiuto ? '<small>' + esc(f.aiuto) + '</small>' : '') + '</label>';
        };
        const sectionHtml = s => '<section class="lettura-inline-section">' + (!s.titolo || s === next.sezioni[0] || s.titolo === labels.help ? '' : '<h4>' + esc(s.titolo) + '</h4>') +
          (s.testo && s !== next.sezioni[0] ? '<details class="lettura-inline-hint"><summary>' + esc(labels.instructions) + '</summary><p>' + esc(s.testo) + '</p></details>' : '') + (s.campi || []).map(fieldHtml).join('') +
          (s.azioni?.length ? '<div class="lettura-materials-actions">' + s.azioni.map(b => '<button type="button" class="mm-btn mm-btn--secondario" data-inline-action="' + esc(b.id) + '">' + esc(b.etichetta) + '</button>').join('') + '</div>' : '') + '</section>';
        const guideIndex = next.sezioni.findIndex(s => s.titolo === labels.details);
        root.innerHTML = next.sezioni.slice(0, guideIndex).map(s => s.titolo === labels.help ?
          '<details class="lettura-inline-help" data-edit-fold="help" data-material-fold="help:' + esc(activityId) + '"' +
          (opened.has('help') || (!liveBox && (o.helpOpen ?? !!values.help)) ? ' open' : '') + '><summary>' + esc(labels.help) + '</summary>' + sectionHtml(s) + '</details>' : sectionHtml(s)).join('') +
          '<details class="lettura-materials-guide" data-edit-fold="guide" data-material-fold="guide:' + esc(activityId) + '"' + (opened.has('guide') || (!liveBox && o.guideOpen) ? ' open' : '') + '><summary>' + esc(labels.details) + '</summary>' +
          sectionHtml({ ...next.sezioni[guideIndex], titolo: '', campi: next.sezioni[guideIndex].campi.slice(0, 2) }) +
          '<details class="lettura-inline-hint" data-edit-fold="teaching"' + (opened.has('teaching') ? ' open' : '') + '><summary>' + esc(labels.teaching) + '</summary>' +
          sectionHtml({ campi: next.sezioni[guideIndex].campi.slice(2) }) + '</details>' +
          '<details class="lettura-inline-hint" data-edit-fold="evidence"' + (opened.has('evidence') ? ' open' : '') + '><summary>' + esc(labels.passages + ' · ' + labels.evidence) + '</summary>' +
          next.sezioni.slice(guideIndex + 1).map(sectionHtml).join('') + '</details></details><div class="lettura-inline-status"></div>';
        root.querySelectorAll('[data-rich]').forEach(el => { Object.defineProperty(el, 'value', { configurable: true,
          get: () => Core.richPlain(editableHtml(el)), set: value => { el.innerHTML = esc(value).replace(/\r?\n/g, '<br>'); } }); });
        decorate(root); return root;
      }
      const click = event => {
        const b = event.target.closest('[data-inline-action]'); if (!b || pending || destroyed) return;
        schema.suAzione({ azione: b.dataset.inlineAction, valori: currentValues() }, root, renderInline);
      };
      o.host.appendChild(root); renderInline(build()); root.addEventListener('click', click);
      return { element: root, hasUnsaved: () => !destroyed && JSON.stringify({ values: currentValues(), evidenceRows, inline: inlineValues }) !== baseline,
        isBusy: () => pending,
        currentActivity() { Object.assign(values, currentValues()); return candidate(); },
        async save() { if (destroyed || pending) return false; accepted = null; Object.assign(values, currentValues()); return apply(root); },
        destroy() { destroyed = true; root.removeEventListener('click', click); root.remove(); } };
    }
    return window.MappAIModal.open(schema).then(() => accepted ? copy(accepted) : null);
  }
  function materialsLabels() {
    const t = (key, fallback) => typeof window !== 'undefined' && typeof window.t === 'function' ? window.t(key, fallback) : fallback;
    return {
      edit: t('pl_activity_edit', 'Modifica attività'),
      instructions: t('pl_editor_instructions', 'Indicazioni di compilazione'),
      help: t('pl_activity_help', 'Aiuto all’allievo'), includeHelp: t('pl_activity_include_help', 'Includi questo aiuto nella scheda'),
      helpNotice: t('pl_activity_help_notice', 'Separa qui gli aiuti dalla consegna. I testi già generati non vengono divisi automaticamente. Non inserire la soluzione.'),
      editNotice: t('pl_activity_editNotice', 'Le modifiche richiedono un nuovo controllo G2 e una nuova conferma del docente. Le indicazioni didattiche già presenti restano conservate.'),
      question: t('pl_activity_question', 'Domanda o consegna'), lines: t('pl_activity_lines', 'Righe per la risposta'),
      option: t('pl_activity_option', 'Opzione'), optionsHint: t('pl_activity_optionsHint', 'Ogni opzione deve terminare con un segno di punteggiatura. La lettera identifica la risposta anche quando cambi le parole.'),
      criteriaHint: t('pl_activity_criteriaHint', 'Scrivi almeno un criterio osservabile, uno per riga.'),
      referenceScope: t('pl_activity_referenceScope', 'Estensione del rimando'), passagesHint: t('pl_activity_passagesHint', 'Le spunte valgono soltanto quando scegli i passaggi di riferimento. Il testo originale resta invariato.'),
      evidenceHint: t('pl_activity_evidenceHint', 'Collega ogni citazione esatta al suo passaggio. Queste prove sono riservate al docente.'),
      choosePassage: t('pl_activity_choosePassage', 'Scegli il passaggio'), quote: t('pl_activity_quote', 'Citazione esatta'),
      addEvidence: t('pl_activity_addEvidence', 'Aggiungi una prova'), removeEvidence: t('pl_activity_removeEvidence', 'Rimuovi questa prova'),
      evidenceMismatch: t('pl_activity_evidenceMismatch', 'Serve almeno una citazione esatta presente nel passaggio indicato. Controlla tutte le prove.'),
      distractorsHint: t('pl_activity_distractorsHint', 'Spiega il problema di ogni opzione errata. La motivazione dell’opzione scelta come corretta non viene usata; se cambi la chiave, completa la motivazione della precedente risposta corretta.'),
      saveActivity: t('pl_activity_save', 'Applica le modifiche'), cancel: t('mm_annulla', 'Annulla'),
      invalidActivity: t('pl_activity_invalid', 'Controlla i campi prima di applicare le modifiche.'),
      operation: t('pl_materials_operation', 'Operazione sul testo'),
      'operation.lessico': t('pl_operation_lessico', 'Lessico'), 'operation.coesione': t('pl_operation_coesione', 'Coesione'),
      'operation.informazioni-esplicite': t('pl_operation_informazioni', 'Informazioni esplicite'), 'operation.sequenze-cause': t('pl_operation_sequenze', 'Sequenze e cause'),
      'operation.inferenze': t('pl_operation_inferenze', 'Inferenze'), 'operation.senso-funzione': t('pl_operation_senso', 'Senso e funzione'),
      'operation.reinserimento': t('pl_operation_reinserimento', 'Reinserimento'), 'operation.presenza-assenza': t('pl_operation_presenza', 'Presenza e assenza di informazioni'),
      shortage: t('pl_materials_shortage', 'Richieste {requested} attività: aggiunte {added}. Mancano {missing} attività confermate corrispondenti ai filtri e non già selezionate.'),
      added: t('pl_materials_added', 'Aggiunte {added} attività alla selezione.'),
      summary: t('pl_materials_summary', 'Composizione della selezione'),
      title: t('pl_materials_title', 'Prepara il percorso e le verifiche'),
      order: t('pl_materials_order', 'Paragrafi e attività si spostano indipendentemente. Il testo di riferimento conserva il suo ordine originale.'),
      paragraph: t('pl_materials_paragraph', 'Testo'), activity: t('pl_materials_activity', 'Attività'),
      up: t('pl_materials_up', 'Sposta sopra'), down: t('pl_materials_down', 'Sposta sotto'),
      details: t('pl_materials_details', 'Guida per il docente'), answer: t('pl_materials_answer', 'Risposta attesa'),
      criteria: t('pl_materials_criteria', 'Criteri osservabili'), evidence: t('pl_materials_evidence', 'Indizi nel testo'),
      distractors: t('pl_materials_distractors', 'Perché le altre risposte non funzionano'), teaching: t('pl_materials_teaching', 'Intenzione didattica'),
      correct: t('pl_materials_correct', 'Risposta corretta'), whole: t('pl_materials_whole', 'Intero testo'), passages: t('pl_materials_passages', 'Passaggi di riferimento'),
      objective: t('pl_guide_objective', 'Obiettivo di lettura'), reasoning: t('pl_guide_reasoning', 'Indizi e ragionamento'),
      difficultyReason: t('pl_guide_difficulty', 'Motivo della difficoltà'), strategy: t('pl_guide_strategy', 'Strategia'),
      modeling: t('pl_guide_modeling', 'Modellamento del docente'), strategyCheck: t('pl_guide_check', 'Controllo della strategia'),
      reflection: t('pl_guide_reflection', 'Riflessione'), fadingCriterion: t('pl_guide_fading', 'Quando ridurre gli aiuti'),
      acceptedAlternatives: t('pl_guide_alternatives', 'Letture ammissibili'),
      confirm: t('pl_materials_confirm', 'Confermo di aver rivisto questa attività'),
      'state.da-rivedere': t('pl_materials_state_pending', 'Da rivedere'), 'state.rivisto': t('pl_materials_state_reviewed', 'Rivisto'),
      'state.approvato': t('pl_materials_state_approved', 'Approvato'), stale: t('pl_materials_stale', 'Conferma da rinnovare'),
      select: t('pl_materials_select', 'Includi nella verifica'), selection: t('pl_materials_selection', 'Componi una verifica'),
      selectionHint: t('pl_materials_selectionHint', 'Scegli tra le attività già riviste; qui non si generano nuove domande. Usa filtri e quantità per bilanciare la verifica.'),
      format: t('pl_materials_format', 'Formato'), difficulty: t('pl_materials_difficulty', 'Difficoltà'), all: t('pl_materials_all', 'Tutti'),
      open: t('pl_materials_open', 'Domanda aperta'), mc: t('pl_materials_mc', 'Scelta multipla'),
      base: t('pl_materials_base', 'Base'), intermedia: t('pl_materials_intermedia', 'Intermedia'), avanzata: t('pl_materials_avanzata', 'Avanzata'),
      quantity: t('pl_materials_quantity', 'Da creare'), add: t('pl_materials_add', 'Aggiungi {count} attività alla verifica'),
      available: t('pl_materials_available', 'Disponibili con questi filtri: {count}'),
      clear: t('pl_materials_clear', 'Svuota la selezione'), selected: t('pl_materials_selected', 'Attività selezionate'),
      testTitle: t('pl_materials_testTitle', 'Nome della verifica'), export: t('pl_materials_export', 'Prepara esportazione'),
      review: t('pl_materials_review', 'Apri la revisione dei materiali'), working: t('pl_materials_working', 'Operazione in corso…'),
      done: t('pl_materials_done', 'Operazione completata.'), failed: t('pl_materials_failed', 'Operazione non riuscita. Le scelte sono conservate.'),
      invalid: t('pl_materials_invalid', 'La risposta non contiene una versione valida del percorso.'),
      titleRequired: t('pl_materials_titleRequired', 'Indica il nome della verifica e seleziona almeno un’attività confermata.'),
      none: t('pl_materials_none', 'Nessuna attività corrisponde ai filtri.'), readOnly: t('pl_materials_readOnly', 'Percorso consultabile. Le modifiche non sono attive.')
    };
  }
  function materialsLabelsNeeded() { return Object.keys(materialsLabels()); }
  function mountMaterials(host, options) {
    const o = options || {}, labels = o.labels || {}, esc = Head.esc, readOnly = !!o.readOnly;
    check(host && host.ownerDocument, 'host'); Core.validateDraft(o.draft);
    materialsLabelsNeeded().forEach(k => check(typeof labels[k] === 'string' && labels[k].trim(), 'labels.' + k));
    if (!readOnly) ['onMove', 'onConfirm', 'onReview', 'onExport', 'onEdit'].forEach(k => check(typeof o[k] === 'function', k));
    const doc = host.ownerDocument, root = doc.createElement('section');
    const inConsole = !!host.closest?.('.mm-box');
    const buttonClass = inConsole ? 'mm-btn mm-btn--secondario' : 'ui-btn';
    const fieldClass = inConsole ? ' class="mm-campo"' : '';
    root.className = (inConsole || host.closest?.('.ui') ? '' : 'ui ') + 'lettura-materials-editor' + (inConsole ? ' lettura-materials-editor--console' : '');
    inheritTheme(root, host);
    let draft = copy(o.draft), states = copy(o.states || {}), pending = false, destroyed = false;
    const compose = o.mode === 'compose', review = o.mode === 'review';
    const inline = !!o.inlineEdit && !readOnly, editors = new Map();
    if (inline) { check(typeof o.onSaveActivity === 'function', 'onSaveActivity'); root.classList.add('lettura-materials-editor--inline'); }
    const chosen = new Set(o.initialSelection || []), folds = new Map(), text = key => esc(labels[key]);
    const icon = name => '<i data-lucide="' + name + '" aria-hidden="true"></i>';
    function validateStates(value) {
      check(value && typeof value === 'object' && !Array.isArray(value), 'states');
      Object.keys(value).forEach(id => { const s = value[id]; check(s && ['da-rivedere', 'rivisto', 'approvato'].includes(s.state) && typeof s.current === 'boolean', 'states.' + id); });
    }
    validateStates(states);
    const stateFor = id => Object.prototype.hasOwnProperty.call(states, id) ? states[id] : { state: 'da-rivedere', current: false };
    const eligible = id => stateFor(id).current === true && ['rivisto', 'approvato'].includes(stateFor(id).state);
    const label = key => Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : key;
    function details(value) {
      if (value === null || value === undefined) return '';
      if (Array.isArray(value)) return '<ul>' + value.map(x => '<li>' + details(x) + '</li>').join('') + '</ul>';
      if (typeof value === 'object') return '<dl>' + Object.entries(value).map(([k, v]) => '<dt>' + esc(label(k)) + '</dt><dd>' + details(v) + '</dd>').join('') + '</dl>';
      return '<span class="lettura-materials-text">' + esc(value) + '</span>';
    }
    root.innerHTML = '<h2>' + text('title') + '</h2>' + (compose ? '' : '<p>' + text(inline ? 'editNotice' : 'order') + '</p>') + (readOnly ? '<p>' + text('readOnly') + '</p>' : review ? '' :
      '<details class="lettura-materials-select"' + (compose ? ' open' : '') + '><summary>' + text('selection') + '</summary><div class="lettura-materials-content"><p>' + text('selectionHint') + '</p><div class="lettura-materials-filters">' +
      '<label>' + text('format') + '<select' + fieldClass + ' data-material-format><option value="">' + text('all') + '</option>' + ['open', 'mc'].map(x => '<option value="' + x + '">' + text(x) + '</option>').join('') + '</select></label>' +
      '<label>' + text('difficulty') + '<select' + fieldClass + ' data-material-difficulty><option value="">' + text('all') + '</option>' + ['base', 'intermedia', 'avanzata'].map(x => '<option value="' + x + '">' + text(x) + '</option>').join('') + '</select></label>' +
      '<label>' + text('operation') + '<select' + fieldClass + ' data-material-operation><option value="">' + text('all') + '</option>' + Core.OPERATIONS.map(x => '<option value="' + x + '">' + text('operation.' + x) + '</option>').join('') + '</select></label>' +
      '<label>' + text('quantity') + '<input' + fieldClass + ' data-material-quantity type="number" min="1" step="1" value="1"></label>' +
      '</div><p data-material-available aria-live="polite"></p><div class="lettura-materials-actions"><button class="' + buttonClass + '" type="button" data-material-add>' + text('add') + '</button><button class="' + buttonClass + '" type="button" data-material-clear>' + text('clear') + '</button></div>' +
      '<label class="lettura-materials-title">' + text('testTitle') + '<input' + fieldClass + ' data-material-title value="' + esc(draft.title) + '"></label><p data-material-count aria-live="polite"></p><div data-material-summary></div></div></details>') +
      '<div data-material-sequence></div><p data-material-empty hidden>' + text('none') + '</p><footer><p class="lettura-materials-status" role="status" aria-live="polite" tabindex="-1"></p>' +
      (readOnly ? '' : '<div class="lettura-materials-actions">' + (compose ? '' : '<button class="' + buttonClass + '" type="button" data-material-review>' + text('review') + '</button>') + (review || (compose && o.externalExport) ? '' : '<button class="' + buttonClass + '" type="button" data-material-export>' + text('export') + '</button>') + '</div>') + '</footer>';
    const sequence = root.querySelector('[data-material-sequence]'), status = root.querySelector('.lettura-materials-status');
    const filter = () => ({ format: root.querySelector('[data-material-format]')?.value || '', difficulty: root.querySelector('[data-material-difficulty]')?.value || '', operation: root.querySelector('[data-material-operation]')?.value || '' });
    const included = a => !o.activityIds || o.activityIds.includes(a.id);
    const matches = a => { const f = filter(); return included(a) && (!f.format || a.format === f.format) && (!f.difficulty || a.difficulty === f.difficulty) && (!f.operation || a.operation === f.operation); };
    function syncSelection() {
      for (const id of chosen) if (!eligible(id) || !draft.activities.some(a => a.id === id)) chosen.delete(id);
      root.querySelectorAll('[data-material-pick]').forEach(el => { el.checked = chosen.has(el.dataset.materialPick); el.disabled = pending || !eligible(el.dataset.materialPick); });
      const count = root.querySelector('[data-material-count]'); if (count) count.textContent = labels.selected + ': ' + chosen.size;
      const summary = root.querySelector('[data-material-summary]');
      if (summary) {
        const selected = draft.activities.filter(a => chosen.has(a.id));
        summary.innerHTML = selected.length ? '<p><b>' + text('summary') + '</b></p><dl>' + [['format', Core.FORMATS], ['difficulty', Core.DIFFICULTIES], ['operation', Core.OPERATIONS]].map(([axis, choices]) =>
          '<div><dt>' + text(axis) + '</dt><dd>' + choices.map(value => ({ value, count: selected.filter(a => a[axis] === value).length })).filter(row => row.count).map(row => text((axis === 'operation' ? 'operation.' : '') + row.value) + ': ' + row.count).join(' · ') + '</dd></div>').join('') + '</dl>' : '';
      }
      const available = draft.activities.filter(a => eligible(a.id) && matches(a) && !chosen.has(a.id)).length;
      const availability = root.querySelector('[data-material-available]');
      if (availability) availability.textContent = labels.available.replace('{count}', available);
      const add = root.querySelector('[data-material-add]'), quantity = Number(root.querySelector('[data-material-quantity]')?.value);
      if (add) { add.textContent = labels.add.replace('{count}', Number.isSafeInteger(quantity) && quantity > 0 ? Math.min(quantity, available) : 0); add.disabled = pending || !available; }
      const button = root.querySelector('[data-material-export]'); if (button) button.disabled = pending || !chosen.size;
    }
    function render() {
      // Lo stato della piegatura segue l'ID, anche quando filtri e riordino
      // sostituiscono i blocchi. Ripristinare lo scroll evita salti durante il render.
      root.querySelectorAll('[data-material-fold]').forEach(el => folds.set(el.dataset.materialFold, el.open));
      const scroll = [];
      for (let el = root; el; el = el.parentElement) scroll.push([el, el.scrollTop, el.scrollLeft]);
      editors.forEach(editor => editor.destroy()); editors.clear();
      const positions = draft.sequence.flatMap((b, i) => b.kind === 'activity' && (!o.activityIds || o.activityIds.includes(b.activityId)) ? [i] : []);
      sequence.innerHTML = draft.sequence.map((block, index) => {
        if ((compose || o.showSource === false) && block.kind === 'paragraph') return '';
        const paragraph = block.kind === 'paragraph', a = paragraph ? draft.source.paragraphs.find(p => p.id === block.paragraphId) : draft.activities.find(a => a.id === block.activityId);
        if (!paragraph && !included(a)) return '';
        const key = a.id, st = stateFor(key);
        const heading = paragraph ? labels.paragraph + ' ' + (draft.source.paragraphs.indexOf(a) + 1) : labels.activity + ' ' + (positions.indexOf(index) + 1);
        const first = o.activityIds ? index === positions[0] : !index, last = o.activityIds ? index === positions.at(-1) : index === draft.sequence.length - 1;
        const moveClass = buttonClass + (inConsole ? ' mm-btn--icona' : '');
        const move = readOnly || compose ? '' : '<span class="lettura-materials-move"><button type="button" class="' + moveClass + '" data-material-move="-1" data-index="' + index + '" title="' + esc(labels.up) + '" aria-label="' + esc(labels.up + ': ' + heading) + '"' + (first ? ' disabled' : '') + '>' + icon('chevron-up') + '</button>' +
          '<button type="button" class="' + moveClass + '" data-material-move="1" data-index="' + index + '" title="' + esc(labels.down) + '" aria-label="' + esc(labels.down + ': ' + heading) + '"' + (last ? ' disabled' : '') + '>' + icon('chevron-down') + '</button></span>';
        const variant = !paragraph && a.teacher?.design?.case;
        const variantIndex = variant?.variantOf ? draft.activities.findIndex(item => item.id === variant.variantOf) : -1;
        const variantNote = variantIndex < 0 ? '' : '<span class="lettura-materials-meta">' + esc(t('pl_variant_alternative', 'Variante alternativa dell’attività {number}: {reason}').replace('{number}', variantIndex + 1).replace('{reason}', variant.variantReason)) + '</span>';
        const meta = paragraph ? '' : '<span class="lettura-materials-meta">' + text(a.format) + ' · ' + text(a.difficulty) + ' · ' + text('operation.' + a.operation) + ' · <span data-material-state>' + text('state.' + st.state) + '</span>' + (st.state !== 'da-rivedere' && !st.current ? ' · ' + text('stale') : '') + '</span>';
        let body;
        if (paragraph) body = '<p class="lettura-materials-text">' + esc(a.text) + '</p>';
        else if (inline) {
          body = '<div data-inline-activity="' + esc(a.id) + '"></div><div class="lettura-materials-actions"><button type="button" class="' + buttonClass + '" data-material-confirm="' + esc(a.id) + '"' + (eligible(a.id) ? ' disabled' : '') + '>' + text('confirm') + '</button></div>';
        } else {
          const pn = id => labels.paragraph + ' ' + (draft.source.paragraphs.findIndex(p => p.id === id) + 1);
          const options = a.options ? '<ol type="A">' + a.options.map(v => '<li>' + esc(v.text) + '</li>').join('') + '</ol>' : '';
          const evidence = a.teacher.evidence.map(e => '<li><b>' + esc(pn(e.paragraphId)) + '</b>: <q>' + esc(e.quote) + '</q></li>').join('');
          const distractors = (a.teacher.distractors || []).map(d => '<li><b>' + esc(a.options.find(v => v.id === d.optionId)?.text || d.optionId) + '</b>: ' + esc(d.reason) + '</li>').join('');
          body = options + '<p>' + (a.reference.scope === 'whole' ? text('whole') : text('passages') + ': ' + a.reference.paragraphIds.map(id => esc(pn(id))).join(', ')) + '</p>' +
            '<details class="lettura-materials-guide" data-material-fold="guide:' + esc(key) + '"' + (folds.get('guide:' + key) ? ' open' : '') + '><summary>' + text('details') + '</summary><h4>' + text('answer') + '</h4>' + details(a.teacher.answer) + (a.format === 'mc' ? '<p><b>' + text('correct') + '</b>: ' + esc(a.options.find(v => v.id === a.teacher.correctOptionId).text) + '</p>' : '') +
            '<h4>' + text('criteria') + '</h4>' + details(a.teacher.criteria) + '<h4>' + text('evidence') + '</h4><ul>' + evidence + '</ul>' +
            (distractors ? '<h4>' + text('distractors') + '</h4><ul>' + distractors + '</ul>' : '') + '<h4>' + text('teaching') + '</h4>' + details(a.teacher.teaching) + '</details>' +
            (readOnly ? '' : '<div class="lettura-materials-actions">' + (compose ? '' : '<button type="button" class="' + buttonClass + '" data-material-edit="' + esc(a.id) + '">' + text('edit') + '</button><button type="button" class="' + buttonClass + '" data-material-confirm="' + esc(a.id) + '"' + (eligible(a.id) ? ' disabled' : '') + '>' + text('confirm') + '</button>') +
              (review ? '' : '<label class="lettura-materials-pick"><input type="checkbox" data-material-pick="' + esc(a.id) + '">' + text('select') + '</label>') + '</div>');
        }
        const opened = folds.has('block:' + key) ? folds.get('block:' + key) : !paragraph;
        return '<details class="lettura-materials-block' + (inline && !paragraph ? ' de-item' : '') + '" data-material-block="' + esc(key) + '" data-material-fold="block:' + esc(key) + '"' + (opened ? ' open' : '') + (!paragraph ? ' data-material-activity' + (!matches(a) ? ' hidden' : '') : '') +
          '><summary class="lettura-materials-heading">' + icon('chevron-right') + '<span class="lettura-materials-summary-copy"><strong>' + esc(heading) + '</strong>' + meta + variantNote +
          (paragraph ? '' : '<span class="lettura-materials-text">' + esc(a.question) + '</span>') + '</span>' + move + '</summary><div class="lettura-materials-content">' + body + '</div></details>';
      }).join('');
      if (inline) sequence.querySelectorAll('[data-inline-activity]').forEach(host => {
        const id = host.dataset.inlineActivity;
        editors.set(id, editActivity(draft, id, { host, richText: o.richText, teacherMode: o.teacherMode, helpOpen: folds.get('help:' + id), guideOpen: folds.get('guide:' + id) ?? o.teacherMode, onSave: async item => {
          const result = await o.onSaveActivity(item);
          if (result === false || result?.ok === false) return result;
          Core.validateDraft(result.draft); validateStates(result.states);
          if (!destroyed) { draft = copy(result.draft); states = copy(result.states); }
          return result;
        } }));
      });
      root.querySelector('[data-material-empty]').hidden = draft.activities.some(matches);
      syncSelection();
      doc.defaultView?.safeCreateIcons?.();
      scroll.forEach(([el, top, left]) => { el.scrollTop = top; el.scrollLeft = left; });
    }
    function say(message, error) { if (!destroyed) { status.textContent = message; status.setAttribute('role', error ? 'alert' : 'status'); } }
    async function save() {
      if (destroyed || pending) return false;
      const controls = Array.from(root.querySelectorAll('button,input,select,textarea')).map(el => [el, el.disabled]);
      pending = true; root.setAttribute('aria-busy', 'true'); say(labels.working, false);
      controls.forEach(([el]) => { el.disabled = true; });
      try {
        for (const editor of editors.values()) if (editor.hasUnsaved() && !await editor.save()) { say(labels.failed, true); return false; }
        if (!destroyed) { render(); say(labels.done, false); }
        return !destroyed;
      } catch (error) { say(labels.failed + ' ' + error.message, true); return false; }
      finally { pending = false; root.removeAttribute('aria-busy'); controls.forEach(([el, disabled]) => { el.disabled = disabled; }); syncSelection(); }
    }
    async function run(work, restoreFocus) {
      pending = true; root.setAttribute('aria-busy', 'true'); root.querySelectorAll('button,input,select').forEach(el => { el.disabled = true; }); say(labels.working, false);
      try { const result = await work(); if (result === false || result?.ok === false) throw new Error(labels.failed); if (!destroyed) { render(); say(labels.done, false); } }
      catch (error) { say(labels.failed + (error?.message ? ' ' + error.message : ''), true); }
      finally { if (!destroyed) { pending = false; root.removeAttribute('aria-busy'); root.querySelectorAll('.lettura-materials-select :is(button,input,select),[data-material-review]').forEach(el => { el.disabled = false; }); render(); if (restoreFocus) restoreFocus(); } }
    }
    async function onClick(event) {
      const button = event.target.closest('button'); if (destroyed || pending || readOnly || !button || !root.contains(button) || button.disabled) return;
      if (inline && button.matches('[data-material-move],[data-material-review],[data-material-confirm]') && Array.from(editors.values()).some(editor => editor.hasUnsaved())) {
        if (!await save()) return;
      }
      if (button.hasAttribute('data-material-move')) {
        const index = Number(button.dataset.index), direction = Number(button.dataset.materialMove), expected = (o.moveDraft || Core.moveBlock)(draft, index, direction), moved = button.closest('[data-material-block]').dataset.materialBlock;
        return run(async () => { const updated = await o.onMove(index, direction); if (updated === false || updated?.ok === false) return updated;
          Core.validateDraft(updated); check(JSON.stringify(updated.source) === JSON.stringify(draft.source) && JSON.stringify(updated.activities) === JSON.stringify(draft.activities) && JSON.stringify(updated.sequence) === JSON.stringify(expected.sequence), 'move.content');
          if (!destroyed) draft = copy(updated); }, () => root.querySelector('[data-material-block="' + moved + '"] [data-material-move="' + direction + '"]:not(:disabled)')?.focus({ preventScroll: true }));
      }
      if (button.hasAttribute('data-material-edit')) return run(async () => {
        const result = await o.onEdit(button.dataset.materialEdit); if (result == null) return;
        if (result === false || result?.ok === false) return result;
        Core.validateDraft(result.draft); validateStates(result.states);
        if (!destroyed) { draft = copy(result.draft); states = copy(result.states); }
      });
      if (button.hasAttribute('data-material-confirm')) return run(async () => {
        const next = await o.onConfirm(button.dataset.materialConfirm); if (next === false || next?.ok === false) return next;
        validateStates(next); if (!destroyed) states = copy(next);
      });
      if (button.hasAttribute('data-material-review')) return run(async () => {
        const result = await o.onReview(); if (result === false || result?.ok === false) return result;
        if (result?.draft) { Core.validateDraft(result.draft); validateStates(result.states || {}); if (!destroyed) { draft = copy(result.draft); states = copy(result.states || {}); } }
      });
      if (button.hasAttribute('data-material-add')) {
        const quantity = Number(root.querySelector('[data-material-quantity]').value);
        if (!Number.isSafeInteger(quantity) || quantity < 1) { say(labels.titleRequired, true); return; }
        const added = draft.sequence.filter(b => b.kind === 'activity').map(b => draft.activities.find(a => a.id === b.activityId)).filter(a => eligible(a.id) && matches(a) && !chosen.has(a.id)).slice(0, quantity);
        added.forEach(a => chosen.add(a.id)); syncSelection();
        say((added.length < quantity ? labels.shortage : labels.added).replace('{requested}', quantity).replace('{added}', added.length).replace('{missing}', quantity - added.length), false); return;
      }
      if (button.hasAttribute('data-material-clear')) { chosen.clear(); syncSelection(); return; }
      if (button.hasAttribute('data-material-export')) return exportSelection();
    }
    function exportSelection() {
      if (destroyed || pending || readOnly || review) return;
      syncSelection(); const title = root.querySelector('[data-material-title]').value.trim();
      if (!title || !chosen.size) { say(labels.titleRequired, true); return; }
      const activityIds = draft.sequence.filter(b => b.kind === 'activity' && chosen.has(b.activityId)).map(b => b.activityId);
      return run(() => o.onExport({ title, activityIds }));
    }
    function onChange(event) {
      if (destroyed || pending || readOnly) return;
      const el = event.target;
      if (el.matches('[data-material-format],[data-material-difficulty],[data-material-operation]')) render();
      if (el.matches('[data-material-quantity]')) syncSelection();
      if (el.matches('[data-material-pick]')) { if (el.checked && eligible(el.dataset.materialPick)) chosen.add(el.dataset.materialPick); else chosen.delete(el.dataset.materialPick); syncSelection(); }
    }
    root.addEventListener('click', onClick); root.addEventListener('change', onChange);
    const onInput = event => { if (event.target.matches('[data-material-quantity]')) onChange(event); };
    root.addEventListener('input', onInput); host.appendChild(root); render();
    return { element: root, isBusy: () => pending || Array.from(editors.values()).some(editor => editor.isBusy()),
      hasUnsaved: () => Array.from(editors.values()).some(editor => editor.hasUnsaved()), save,
      refresh(result) { if (destroyed) return; Core.validateDraft(result.draft); validateStates(result.states); draft = copy(result.draft); states = copy(result.states); render(); },
      exportSelection, getDraft: () => copy(draft),
      workingDraft() {
        const snapshot = copy(draft);
        snapshot.activities = snapshot.activities.map(a => editors.get(a.id)?.hasUnsaved() ? editors.get(a.id).currentActivity() : a);
        return snapshot;
      },
      getSelection: () => draft.sequence.filter(b => b.kind === 'activity' && chosen.has(b.activityId)).map(b => b.activityId),
      destroy() { destroyed = true; editors.forEach(editor => editor.destroy()); editors.clear(); root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); root.removeEventListener('input', onInput); root.remove(); } };
  }
  // 0137 (A2): il pannello unico «Crea e apri PDF». Una riga per attività con «Nella verifica» e «Riletta»
  // in testa; «Riletta» è la stessa conferma di sempre (`onConfirm`, ADR 0012): una per una, mai in blocco.
  function pdfPanelLabels() {
    const t = (key, fallback) => typeof window !== 'undefined' && typeof window.t === 'function' ? window.t(key, fallback) : fallback;
    return { ...materialsLabels(),
      counts: t('pl_pdf_counts', '{n} nella verifica · {k} di {n} rilette · {tot} domande'),
      sub: t('pl_pdf_sub', 'Verifica di lettura'), questions: t('pl_pdf_questions', 'Domande'), questionN: t('de_q_n', 'Domanda'),
      pickAll: t('pl_pdf_pick_all', 'Scegli tutte'), pickNone: t('pl_pdf_pick_none', 'Nessuna'),
      inTest: t('pl_pdf_in_test', 'Nella verifica'), reread: t('pl_pdf_reread', 'Riletta'),
      editInEditor: t('ec_modifica', 'Modifica'), save: t('de_save', 'Salva'),
      print: t('de_print', 'Stampa'), html: 'HTML',
      bold: t('de_bold', 'Grassetto'), italic: t('de_italic', 'Corsivo'), underline: t('de_underline', 'Sottolineato'),
      editing: t('pl_pdf_editing', 'Salva o annulla la domanda {n}.'),
      content: t('pl_pdf_content', 'Contenuto'), show: t('pl_pdf_show', 'Mostra'),
      full: t('pl_print_full', 'Testo e domande'), questionsOnly: t('pl_print_questions', 'Solo domande'),
      printHelp: t('pl_pdf_help', 'Aiuti alle domande'), printGuide: t('pl_pdf_guide', 'Guida del docente'),
      allFormats: t('pl_pdf_all_formats', 'Tutti i formati'), allDifficulties: t('pl_pdf_all_difficulties', 'Tutte le difficoltà'),
      allOperations: t('pl_pdf_all_operations', 'Tutte le operazioni'),
      size: t('de_passo_corpo', 'Dimensione del testo'), line: t('de_interlinea', 'Interlinea'),
      gap: t('pl_print_gap', 'Spazio fra paragrafi (em)'), spacing: t('pl_print_spacing', 'Spazio fra lettere (em)'),
      less: t('de_corpo_meno', 'Più piccolo'), more: t('de_corpo_piu', 'Più grande'), reset: t('de_passo_serie', 'Torna al valore di serie'),
      layout: t('pl_pdf_layout', 'Margini e preset…'),
      info: t('pl_pdf_info', 'La guida del docente esce in un PDF a parte. Dimensione e spazi valgono per il PDF.'),
      where: t('pl_pdf_where', 'Dove'), paragraphN: t('pl_pdf_paragraph', 'Paragrafo'),
      criteriaTitle: t('pl_pdf_criteria', 'Criteri di correzione'), font: t('pl_print_font', 'Carattere'),
      zoomOut: t('de_zoom_out', 'Rimpicciolisci l\'anteprima'), zoomIn: t('de_zoom_in', 'Ingrandisci l\'anteprima'),
      zoomReset: t('de_zoom_reset', 'Torna alla dimensione normale'),
      exit: t('de_exit', 'Esci'), review: t('pl_toolbar_review', 'Controllo G2') };
  }
  /* 0137 (A2, decisione 7): il pannello «Crea e apri PDF» veste come gli editor dei materiali di DIFFERENZIAZIONE — barra
     (carattere, zoom, Esci, Crea e apri PDF), testata, riquadro delle regolazioni, una cornice per domanda — con le classi
     `.de-*` del doc-editor (il chiamante le carica con `MappAIDocEditor.assicuraStili`). Nella barra solo bottoni (Giacomo, gate di A3):
     il motivo del bottone spento è il suo `title`, i conti stanno nella testata, un errore va in un avviso dell'app.
     Le regole sono quelle di A2: «Riletta» = `onConfirm`, una per una; «Nella verifica» è solo una scelta; le impostazioni vanno al PDF con `request().print`. Lo stato del G2 arriva da
     `calcola` a ogni disegno: una correzione salvata lo riapre, e allora la barra offre «Controllo G2» (`onReview`).
     A3 (decisione 8, l'editor unico): la matita mette QUELLA domanda in modifica nella sua cornice, con i campi dell'editor in linea
     di sempre (`editActivity` con `host`) e «Salva» che passa da `onSave` (il `saveActivity` del controller); una domanda alla volta,
     e intanto il resto aspetta. Frecce su/giù (`onMove`); nella barra HTML (`onHtml`) e la stampa, solo icona (`onPrint`). */
  const ZOOM_KEY = 'mappai_doc_zoom_lettura';
  function mountPdfPanel(host, options) {
    const o = options || {}, labels = o.labels || pdfPanelLabels(), esc = Head.esc;
    check(host && host.ownerDocument, 'host'); Core.validateDraft(o.draft);
    ['onConfirm', 'onSave', 'onLayout', 'onCreate', 'calcola', 'passo'].forEach(k => check(typeof o[k] === 'function', k));
    const doc = host.ownerDocument, root = doc.createElement('section');
    root.className = 'lettura-pdf de-doc';
    let draft = copy(o.draft), states = copy(o.states || {}), values = { ...(o.values || {}) }, pending = false, destroyed = false, ultimo = null;
    let editing = null, handle = null, salvato = null, salvando = false;   // la domanda in modifica e il suo editor in linea
    const serie = { ...(o.serie || o.values || {}) }, fonts = o.fonts || [], chosen = new Set(o.initialSelection || []), aperte = new Set();
    let zoom = 1;
    try { zoom = DocEdit.nearestZoom(globalThis.localStorage?.getItem(ZOOM_KEY)); } catch (_) { /* preferenza facoltativa */ }
    const text = key => esc(labels[key]), icon = name => '<i data-lucide="' + name + '" aria-hidden="true"></i>';
    const order = () => draft.sequence.filter(b => b.kind === 'activity').map(b => b.activityId);
    const current = id => states[id]?.current === true;
    const num = v => String(Math.round(Number(v) * 100) / 100).replace('.', ',');
    const PASSI = [['size', 'a-large-small', v => num(v) + ' pt'], ['line', 'list-chevrons-up-down', num],
      ['gap', 'pilcrow', v => num(v) + ' em'], ['spacing', 'move-horizontal', v => num(v) + ' em']];
    const editorDoc = doc.defaultView?.MappAIDocEditor, comandoMisura = editorDoc?.comandoMisura;
    const classePasso = campo => campo === 'size' || campo === 'line' ? 'de-passo de-passo-testo' : 'de-passo';
    const passo = ([campo, ic]) => {
      const classe = classePasso(campo);
      if (comandoMisura) return comandoMisura({classe, icona:ic, attr:' data-pdf-passi="'+campo+'"',
        etichetta:labels[campo], meno:labels.less, piu:labels.more, reset:labels.reset,
        azione:d=>' data-pdf-passo="'+campo+'" data-dir="'+d+'"'});
      return '<span class="' + classe + '" role="group" data-pdf-passi="' + campo + '" aria-label="' + text(campo) + '" title="' + text(campo) + '">' + icon(ic) +
        '<button type="button" class="de-zbtn" data-pdf-passo="' + campo + '" data-dir="-1" aria-label="' + text('less') + '">−</button>' +
        '<button type="button" class="de-zlbl" data-pdf-passo="' + campo + '" data-dir="0" title="' + text('reset') + '"></button>' +
        '<button type="button" class="de-zbtn" data-pdf-passo="' + campo + '" data-dir="1" aria-label="' + text('more') + '">+</button></span>';
    };
    const filtro = (key, all, choices) => '<select class="de-ns-sel" data-pdf-filtro="' + key + '" aria-label="' + text(key) + '"><option value="">' + text(all) + '</option>' +
      choices.map(([v, l]) => '<option value="' + esc(v) + '">' + esc(l) + '</option>').join('') + '</select>';
    const spunta = (attr, id, label, checked, disabled, cls) => '<label class="lettura-pdf-sp' + (cls || '') + '"><input type="checkbox" ' + attr + '="' + esc(id) + '"' +
      (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '><span>' + esc(label) + '</span></label>';
    const modo = (v, l) => '<button type="button" class="de-ns-fmt" data-pdf-mode="' + v + '" aria-pressed="false">' + esc(l) + '</button>';
    const font = fonts.length ? '<select class="de-ns-sel de-font" data-pdf-font aria-label="' + text('font') + '">' +
      fonts.map(f => '<option value="' + esc(f.id) + '">' + esc(f.etichetta) + '</option>').join('') + '</select>' : '';
    const tipografia = comandoMisura ? '<div class="de-bar-tipografia">' + font +
      '<div class="de-bar-passi">' + PASSI.slice(0,2).map(passo).join('') + '</div></div>' : font;
    root.innerHTML = '<div class="de-bar lettura-pdf-barra">' + tipografia +
      barraZoom(editorDoc,'data-pdf-zoom',{meno:labels.zoomOut,piu:labels.zoomIn,reset:labels.zoomReset}) +
      '<div class="de-spacer"></div>' +
      (o.onReview ? '<button type="button" class="de-btn" data-pdf-g2 hidden>' + icon('list-checks') + '<span>' + text('review') + '</span></button>' : '') +
      (o.onHtml ? '<button type="button" class="de-btn" data-pdf-html title="' + text('html') + '" aria-label="' + text('html') + '">' + icon('file-code-2') + '</button>' : '') +
      (o.onPrint ? '<button type="button" class="de-btn" data-pdf-stampa title="' + text('print') + '" aria-label="' + text('print') + '">' + icon('printer') + '</button>' : '') +
      '<button type="button" class="de-btn" data-pdf-crea data-menu-pdf aria-haspopup="menu" aria-expanded="false">' +
        (doc.defaultView?.MappAINomePdf?.contenuto() || 'PDF') + '</button>' +
      '<button type="button" class="de-btn de-primary" data-pdf-esci>' + text('exit') + '</button></div>' +
      '<div class="de-sheet-wrap lettura-pdf-scorre"><div class="de-sheet quiz lettura-pdf-foglio">' +
      '<div class="de-sheet-head"><div class="de-sheet-title">' + esc(o.title || draft.title || '') + '</div>' +
      (o.sub ? '<div class="de-sheet-sub">' + esc(o.sub) + '</div>' : '') + '<div class="de-badge" data-pdf-conti aria-live="polite"></div></div>' +
      '<div class="de-ns-ctrl de-set lettura-pdf-set">' +
      '<div class="de-ns-ctrl-row"><span class="de-ns-lbl">' + text('content') + '</span>' +
      (o.guidaDedicata ? '' : modo('text-and-questions', labels.full) + modo('questions-only', labels.questionsOnly)) +
      spunta('data-pdf-opzione', 'includeHelp', labels.printHelp) +
      (o.guidaDedicata ? '' : spunta('data-pdf-opzione', 'includeGuide', labels.printGuide)) + '</div>' +
      '<div class="de-ns-ctrl-row"><span class="de-ns-lbl">' + text('show') + '</span>' +
      filtro('format', 'allFormats', ['open', 'mc'].map(x => [x, labels[x]])) +
      filtro('difficulty', 'allDifficulties', ['base', 'intermedia', 'avanzata'].map(x => [x, labels[x]])) +
      filtro('operation', 'allOperations', Core.OPERATIONS.map(x => [x, labels['operation.' + x]])) +
      '<span class="de-spacer"></span><button type="button" class="de-ns-fmt" data-pdf-tutte>' + text('pickAll') + '</button>' +
      '<button type="button" class="de-ns-fmt" data-pdf-nessuna>' + text('pickNone') + '</button></div>' +
      '<div class="de-ns-ctrl-row de-set-testo">' + (comandoMisura ? PASSI.slice(2) : PASSI).map(passo).join('') +
      '<button type="button" class="de-ns-fmt" data-pdf-layout>' + text('layout') + '</button></div>' +
      '<div class="de-set-info">' + text('info') + '</div></div>' +
      (comandoMisura ? '' : '<div class="de-sec-title">' + text('questions') + '</div>') + '<div class="de-items" data-pdf-lista></div>' +
      '<p class="lettura-pdf-vuoto" data-pdf-vuoto hidden>' + text('none') + '</p></div></div>';
    const sceltaFont = root.querySelector('[data-pdf-font]');
    const menuFont = doc.defaultView?.MappAIDocEditor?.menuDaSelect?.(sceltaFont, {sede: root});
    const list = root.querySelector('[data-pdf-lista]'), sheet = root.querySelector('.lettura-pdf-foglio');
    const crea = root.querySelector('[data-pdf-crea]');
    const filter = () => Object.fromEntries(['format', 'difficulty', 'operation'].map(k => [k, root.querySelector('[data-pdf-filtro="' + k + '"]')?.value || '']));
    const matches = a => { const f = filter(); return (!f.format || a.format === f.format) && (!f.difficulty || a.difficulty === f.difficulty) && (!f.operation || a.operation === f.operation); };
    const pn = id => labels.paragraphN + ' ' + (draft.source.paragraphs.findIndex(p => p.id === id) + 1);
    const plain = v => Array.isArray(v) ? '<ul>' + v.map(x => '<li>' + esc(typeof x === 'string' ? x : JSON.stringify(x)) + '</li>').join('') + '</ul>' :
      '<p>' + esc(typeof v === 'string' ? v : JSON.stringify(v)) + '</p>';
    // I criteri di correzione: quello che la guida del docente diceva chiusa, ora sempre in vista nella cornice (decisione 7).
    function criteri(a) {
      const prove = (a.teacher.evidence || []).map(e => '<li><b>' + esc(pn(e.paragraphId)) + '</b>: «' + esc(e.quote) + '»</li>').join('');
      return '<div class="de-expl-row"><span class="de-lbl">' + text('criteriaTitle') + '</span><div class="de-expl lettura-pdf-crit">' + plain(a.teacher.criteria) +
        '<p class="lettura-pdf-crit-t">' + text('answer') + '</p>' + plain(a.teacher.answer) +
        (prove ? '<p class="lettura-pdf-crit-t">' + text('evidence') + '</p><ul>' + prove + '</ul>' : '') + '</div></div>';
    }
    // La cornice in modifica: i campi li disegna `editActivity` dentro [data-pdf-campi] (render), qui la testata e il piede.
    function editCard(id, i) {
      const a = draft.activities.find(x => x.id === id);
      return '<div class="de-item lettura-pdf-att lettura-pdf-modifica" data-pdf-att="' + esc(id) + '"><div class="de-item-h"><span class="de-qn">' + text('questionN') + ' ' + (i + 1) +
        '</span><span class="lettura-pdf-tag">' + esc(labels[a.format]) + '</span><span class="lettura-pdf-stile">' +
        [['bold', '<b>B</b>'], ['italic', '<i>I</i>'], ['underline', '<u>U</u>']].map(([c, h]) => '<button type="button" class="de-sbtn" data-pdf-formato="' + c +
          '" title="' + text(c) + '" aria-label="' + text(c) + '">' + h + '</button>').join('') + '</span></div><div class="lettura-pdf-campi" data-pdf-campi></div>' +
        '<div class="lettura-pdf-piede"><p class="lettura-pdf-nota">' + text('editNotice') + '</p><button type="button" class="de-btn" data-pdf-annulla>' + text('cancel') +
        '</button><button type="button" class="de-btn de-primary" data-pdf-salva>' + icon('check') + '<span>' + text('save') + '</span></button></div></div>';
    }
    function item(id, i) {
      if (id === editing) return editCard(id, i);
      const a = draft.activities.find(x => x.id === id), [first, ...rest] = String(a.question || '').split('\n'), dentro = chosen.has(id), ok = current(id);
      const blocca = pending || !!editing, ultima = order().length - 1;
      const righe = Number(a.lines) || 4;
      const corpo = a.format === 'mc'
        ? '<div class="de-opts">' + (a.options || []).map((v, k) => '<div class="de-opt' + (v.id === a.teacher.correctOptionId ? ' correct' : '') + '"><span class="de-letter">' +
          String.fromCharCode(65 + k) + '</span><span class="de-opt-txt">' + esc(v.text) + '</span></div>').join('') + '</div>'
        // le righe per scrivere a mano si aprono a richiesta (Giacomo, gate di A2: «collassabile e di default collassato»)
        : '<details class="lettura-pdf-righe-box" data-pdf-righe="' + esc(id) + '"' + (aperte.has(id) ? ' open' : '') + '><summary class="de-lbl">' + icon('chevron-right') +
          text('lines') + ' · ' + righe + '</summary><div class="lettura-pdf-righe" aria-hidden="true">' + '<div class="lettura-pdf-riga"></div>'.repeat(righe) + '</div></details>';
      const dove = a.reference.scope === 'whole' ? text('whole') : a.reference.paragraphIds.map(p => esc(pn(p))).join(', ');
      return '<div class="de-item lettura-pdf-att' + (dentro ? '' : ' is-fuori') + '" data-pdf-att="' + esc(id) + '"' + (matches(a) ? '' : ' hidden') + '>' +
        '<div class="de-item-h"><span class="de-qn">' + text('questionN') + ' ' + (i + 1) + '</span>' +
        [labels[a.format], labels[a.difficulty], labels['operation.' + a.operation]].map(x => '<span class="lettura-pdf-tag">' + esc(x) + '</span>').join('') +
        '<span class="lettura-pdf-spunte">' + spunta('data-pdf-scelta', id, labels.inTest, dentro, blocca) +
        spunta('data-pdf-riletta', id, labels.reread, ok, blocca || ok || (ultimo?.gate ?? o.gate) === false, ok ? ' is-ok' : '') +
        '<button type="button" class="de-t" data-pdf-modifica="' + esc(id) + '" title="' + text('editInEditor') + '" aria-label="' + text('editInEditor') + ' — ' +
        text('questionN') + ' ' + (i + 1) + '"' + (blocca ? ' disabled' : '') + '>' + icon('pencil') + '</button>' +
        (o.onMove ? '<span class="lettura-pdf-sposta">' + [[-1, 'chevron-up', 'up', i === 0], [1, 'chevron-down', 'down', i === ultima]].map(([d, ic, l, fine]) =>
          '<button type="button" class="de-t" data-pdf-sposta="' + esc(id) + '" data-dir="' + d + '" title="' + text(l) + '" aria-label="' + text(l) + ' — ' + text('questionN') + ' ' + (i + 1) +
          '"' + (blocca || fine ? ' disabled' : '') + '>' + icon(ic) + '</button>').join('') + '</span>' : '') + '</span></div>' +
        '<div class="de-q">' + esc(first) + (rest.length ? '<span class="lettura-pdf-consegna">' + esc(rest.join('\n')) + '</span>' : '') + '</div>' + corpo +
        (a.help ? '<div class="lettura-pdf-aiuto"><span class="de-lbl">' + text('help') + '</span>' + esc(a.help) + '</div>' : '') +
        '<div class="lettura-pdf-meta">' +
        '<span class="de-lbl">' + text('where') + '</span><b>' + dove + '</b></div>' + criteri(a) + '</div>';
    }
    function render() {
      if (handle) { handle.destroy(); handle = null; }
      ultimo = o.calcola(order().filter(id => chosen.has(id)), states);
      list.innerHTML = order().map(item).join('');
      if (editing) handle = editActivity(draft, editing, { host: list.querySelector('[data-pdf-campi]'), richText: true, teacherMode: true, guideOpen: true, helpOpen: true,
        async onSave(changed) { const result = await o.onSave(changed); if (result?.draft) salvato = result; return result; } });
      paint(); doc.defaultView?.safeCreateIcons?.({ root });
    }
    // I valori del riquadro e della barra; l'anteprima segue dimensione, interlinea e carattere come negli altri editor.
    function paint() {
      root.querySelectorAll('[data-pdf-mode]').forEach(el => { const on = (values.mode || 'text-and-questions') === el.dataset.pdfMode;
        el.className = 'de-ns-fmt' + (on ? ' active' : ''); el.setAttribute('aria-pressed', on ? 'true' : 'false'); });
      root.querySelectorAll('[data-pdf-opzione]').forEach(el => { el.checked = values[el.dataset.pdfOpzione] !== false; });
      if (sceltaFont && values.font) sceltaFont.value = values.font;
      PASSI.forEach(([campo, , fmt]) => {
        const lbl = root.querySelector('[data-pdf-passo="' + campo + '"][data-dir="0"]');
        if (lbl) {
          lbl.textContent = fmt(values[campo]);
          if (campo === 'line') lbl.setAttribute('aria-label', lbl.textContent + ' · ' + labels.reset);
        }
        const box = root.querySelector('[data-pdf-passi="' + campo + '"]');
        if (box) box.className = classePasso(campo) + (comandoMisura ? ' de-misura' : '') +
          (Number(values[campo]) !== Number(serie[campo]) ? ' changed' : '');
      });
      mostraMisuraZoom(editorDoc,root.querySelector('[data-pdf-zoom="0"]'),zoom);
      sheet.style.setProperty('--de-user', zoom);
      if (values.size) sheet.style.setProperty('--de-tk', Number(values.size) / 13);
      if (values.line) sheet.style.setProperty('--de-tlk', Number(values.line) / 1.7);
      const stack = fonts.find(x => x.id === values.font)?.stack;
      if (stack) { root.style.setProperty('--doc-font', stack); root.classList.add('de-fontdoc'); }
      const visibili = Array.from(root.querySelectorAll('[data-pdf-att]')).filter(el => !el.hidden).length;
      root.querySelector('[data-pdf-vuoto]').hidden = visibili > 0;
      sync();
    }
    function sync() {
      const stato = ultimo = o.calcola(order().filter(id => chosen.has(id)), states);
      root.querySelector('[data-pdf-conti]').textContent = labels.counts.replace(/\{n\}/g, stato.scelte).replace('{k}', stato.rilette).replace('{tot}', stato.totale);
      const occupato = pending || salvando, blocca = occupato || !!editing;
      root.querySelectorAll('[data-pdf-att]').forEach(el => { const id = el.dataset.pdfAtt;
        el.className = 'de-item lettura-pdf-att' + (id === editing ? ' lettura-pdf-modifica' : chosen.has(id) ? '' : ' is-fuori'); });
      root.querySelectorAll('[data-pdf-tutte],[data-pdf-nessuna],[data-pdf-layout],[data-pdf-mode],[data-pdf-opzione],[data-pdf-filtro],[data-pdf-font],[data-pdf-passo],[data-pdf-stampa]')
        .forEach(el => { el.disabled = blocca; });
      menuFont?.aggiorna();
      root.querySelector('[data-pdf-esci]').disabled = occupato;
      crea.disabled = blocca || !stato.pronto;
      const html = root.querySelector('[data-pdf-html]'); if (html) html.disabled = blocca || !stato.pronto;
      const g2 = root.querySelector('[data-pdf-g2]'); if (g2) { g2.hidden = stato.gate !== false; g2.disabled = blocca; }
      const msg = occupato ? labels.working : editing ? labels.editing.replace('{n}', order().indexOf(editing) + 1) : stato.motivo;
      if (msg) crea.setAttribute('title', msg); else crea.removeAttribute('title');   // il perché del bottone spento, senza frasi nella barra
      o.onStato?.(stato, occupato); return stato;
    }
    async function run(work) {
      if (pending || destroyed) return; pending = true; root.setAttribute('aria-busy', 'true'); render();
      let errore = null;
      try { await work(); } catch (error) { errore = error?.message || labels.failed; }
      finally { if (!destroyed) { pending = false; root.removeAttribute('aria-busy'); render(); if (errore) globalThis.showToast?.(errore, 'error'); } }
    }
    // «Salva» della cornice: è `editActivity` a convalidare e a scrivere l'errore nella cornice; il pannello si ridisegna solo se ha salvato.
    async function salva() {
      if (!handle || salvando) return; salvando = true; salvato = null; root.setAttribute('aria-busy', 'true'); sync();
      const fermi = Array.from(root.querySelectorAll('[data-pdf-salva],[data-pdf-annulla],[data-pdf-formato]')); fermi.forEach(b => { b.disabled = true; });
      let ok = false;
      try { ok = await handle.save(); } finally { salvando = false; root.removeAttribute('aria-busy'); }
      if (destroyed) return;
      if (ok && salvato) { Core.validateDraft(salvato.draft); draft = copy(salvato.draft); states = copy(salvato.states); salvato = null; editing = null; render(); return; }
      fermi.forEach(b => { b.disabled = false; }); sync();
    }
    function onChange(event) {
      const el = event.target; if (destroyed || pending || el.closest?.('[data-pdf-campi]')) return;
      if (el.matches('[data-pdf-filtro]')) { root.querySelectorAll('[data-pdf-att]').forEach(row => { row.hidden = !matches(draft.activities.find(a => a.id === row.dataset.pdfAtt)); }); paint(); return; }
      if (el.matches('[data-pdf-font]')) { values.font = el.value; paint(); return; }
      if (el.matches('[data-pdf-scelta]')) { if (el.checked) chosen.add(el.dataset.pdfScelta); else chosen.delete(el.dataset.pdfScelta); sync(); return; }
      if (el.matches('[data-pdf-opzione]')) { values[el.dataset.pdfOpzione] = el.checked; sync(); return; }
      if (el.matches('[data-pdf-riletta]')) {
        const id = el.dataset.pdfRiletta;
        if (!el.checked || current(id)) { el.checked = current(id); return; }
        return run(async () => { const next = await o.onConfirm(id); if (next === false || next?.ok === false) throw new Error(''); if (!destroyed) states = copy(next); });
      }
    }
    async function onClick(event) {
      const button = event.target.closest?.('button'); if (destroyed || pending || salvando || !button || !root.contains(button) || button.disabled) return;
      if (button.closest('[data-pdf-campi]')) return;   // prove, passaggi: li gestisce l'editor in linea
      if (button.hasAttribute('data-pdf-formato')) { doc.execCommand?.(button.dataset.pdfFormato); return; }
      if (button.hasAttribute('data-pdf-annulla')) { editing = null; render(); return; }
      if (button.hasAttribute('data-pdf-salva')) return salva();
      if (button.hasAttribute('data-pdf-modifica')) { if (editing) return; editing = button.dataset.pdfModifica; render(); return; }
      if (button.hasAttribute('data-pdf-sposta')) return run(async () => {
        const result = await o.onMove(button.dataset.pdfSposta, Number(button.dataset.dir)); if (!result || destroyed) return;
        Core.validateDraft(result.draft); draft = copy(result.draft); states = copy(result.states);
      });
      if (button.hasAttribute('data-pdf-stampa')) return run(() => o.onPrint(request()));
      if (button.hasAttribute('data-pdf-html')) { if (!sync().pronto) return; return run(() => o.onHtml(request())); }
      if (button.hasAttribute('data-pdf-zoom')) {
        const d = Number(button.dataset.pdfZoom);
        if (!DocEdit.zoomActivation(event, d)) return;
        zoom = d === 0 ? 1 : DocEdit.stepZoom(zoom, d);
        try { globalThis.localStorage?.setItem(ZOOM_KEY, String(zoom)); } catch (_) { /* preferenza facoltativa */ }
        paint(); return;
      }
      if (button.hasAttribute('data-pdf-passo')) { values = o.passo(values, button.dataset.pdfPasso, Number(button.dataset.dir), serie); paint(); return; }
      if (button.hasAttribute('data-pdf-mode')) { values.mode = button.dataset.pdfMode; paint(); return; }
      if (button.hasAttribute('data-pdf-tutte')) { order().forEach(id => { if (matches(draft.activities.find(a => a.id === id))) chosen.add(id); }); render(); return; }
      if (button.hasAttribute('data-pdf-nessuna')) { chosen.clear(); render(); return; }
      if (button.hasAttribute('data-pdf-esci')) { o.onExit?.(); return; }
      // Si esce DOPO che il lavoro è finito: a pannello occupato il motore leggerebbe «sporco» e chiederebbe «Uscire senza salvare?»
      if (button.hasAttribute('data-pdf-crea')) {
        if (!sync().pronto) return;
        return (doc.defaultView?.MappAINomePdf || window.MappAINomePdf).apri(button, async modo => {
          if (pending || destroyed || !sync().pronto) return;
          if (modo === 'scarica') return run(() => o.onDownload(request()));
          let fatto = false;
          await run(async () => { fatto = await o.onCreate(request()) !== false; });
          if (fatto && !destroyed) o.onExit?.();
        });
      }
      if (button.hasAttribute('data-pdf-g2')) return run(async () => {
        const result = await o.onReview(); if (!result || destroyed) return;
        Core.validateDraft(result.draft); draft = copy(result.draft); states = copy(result.states);
      });
      if (button.hasAttribute('data-pdf-layout')) return run(async () => {
        const next = await o.onLayout({ ...values }); if (next && !destroyed) values = { ...next };
      });
    }
    const request = () => ({ activityIds: order().filter(id => chosen.has(id)), print: { ...values } });
    const onToggle = event => { const d = event.target; if (d?.matches?.('[data-pdf-righe]')) { if (d.open) aperte.add(d.dataset.pdfRighe); else aperte.delete(d.dataset.pdfRighe); } };
    // B, I, U non devono togliere la selezione al campo che si sta scrivendo
    const onMouseDown = event => { if (event.target.closest?.('[data-pdf-formato]')) event.preventDefault?.(); };
    const doppioZoom = event => { if (event.target.closest?.('[data-pdf-zoom="0"]')) onClick(event); };
    root.addEventListener('dblclick', doppioZoom);
    root.addEventListener('change', onChange); root.addEventListener('click', onClick); root.addEventListener('toggle', onToggle, true); root.addEventListener('mousedown', onMouseDown);
    host.appendChild(root); render();
    return { element: root, isBusy: () => pending || salvando, hasUnsaved: () => !!handle?.hasUnsaved(), stato: () => o.calcola(order().filter(id => chosen.has(id)), states), request,
      destroy() { destroyed = true; handle?.destroy(); handle = null; root.removeEventListener('change', onChange); root.removeEventListener('click', onClick);
        root.removeEventListener('toggle', onToggle, true); root.removeEventListener('dblclick', doppioZoom); root.removeEventListener('mousedown', onMouseDown); root.remove(); } };
  }
  return Object.freeze({ presets, planForPreset, emptyPlan, labelsNeeded, mountPlanner, plannerLabels, sourceLabelsNeeded, sourceLabels, mountSource, materialsLabelsNeeded, materialsLabels, mountMaterials, editActivity, pdfPanelLabels, mountPdfPanel });
}));
