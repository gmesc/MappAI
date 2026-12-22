/* Badge, colori personalizzati e preferenza locale condivisa con lo scanner isolato. */
(function () {
    'use strict';
    const lettere = 'ABCD', chiave = 'mappai_cartoncini_colori';
    const { electronAPI: app, scannerQuiz: scanner } = window;
    const t = (k, testo) => window.t ? window.t(k, testo) : testo;
    const filtra = dati => Object.fromEntries([...lettere].filter(l =>
        typeof dati?.[l] === 'string' && /^#[0-9a-f]{6}$/i.test(dati[l])).map(l => [l, dati[l].toLowerCase()]));
    let colori = {};
    if (!scanner) {
        try { colori = filtra(JSON.parse(localStorage.getItem(chiave))); } catch { /* Colori del tema. */ }
    }
    const viste = new Set();

    function applica(doc) {
        for (const l of lettere) {
            const token = '--teach-personale-' + l.toLowerCase();
            if (colori[l]) doc.documentElement.style.setProperty(token, colori[l]);
            else doc.documentElement.style.removeProperty(token);
        }
    }
    function segui(doc) {
        applica(doc);
        viste.add(doc);
        doc.defaultView.addEventListener('pagehide', () => viste.delete(doc), { once: true });
    }
    function aggiorna(dati) {
        colori = filtra(dati);
        viste.forEach(applica);
    }
    function memorizza(dati) {
        aggiorna(dati);
        try { localStorage.setItem(chiave, JSON.stringify(colori)); return true; }
        catch { return false; }
    }
    segui(document);
    scanner?.paletteCambia(aggiorna);
    app?.paletteCartonciniRileggi?.(() => app.paletteCartonciniPubblica(colori));
    app?.paletteCartonciniSalvata?.(memorizza);
    app?.paletteCartonciniPubblica?.(colori);

    function pallino(doc, lettera) {
        const badge = doc.createElement('b');
        badge.className = 'qc-lettera';
        badge.dataset.risposta = lettera;
        badge.textContent = lettera;
        return badge;
    }
    function apri() {
        if (document.querySelector('.qc-palette')) return;
        const dialogo = document.createElement('dialog');
        dialogo.className = 'qc-palette';
        dialogo.setAttribute('aria-labelledby', 'qc-palette-titolo');
        dialogo.innerHTML = '<h2 id="qc-palette-titolo"></h2><div class="qc-palette-campi"></div><p role="status"></p><div class="qc-palette-azioni"></div>';
        dialogo.querySelector('h2').textContent = t('qc_colori_risposte', 'Colori delle risposte');
        const stato = dialogo.querySelector('[role="status"]');
        const bozza = { ...colori };
        const tema = getComputedStyle(document.documentElement);
        function bottone(testo, azione) {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ui-btn'; b.textContent = testo; b.onclick = azione;
            return b;
        }
        const campi = [...lettere].map(l => {
            const riga = document.createElement('div');
            const campo = document.createElement('input');
            const campione = pallino(document, l);
            campo.type = 'color'; campo.setAttribute('aria-label', t('qc_colore', 'Colore') + ' ' + l);
            const imposta = valore => { bozza[l] = valore; mostraBozza(); };
            campo.oninput = () => imposta(campo.value);
            const preleva = bottone(t('qc_pipetta', 'Pipetta') + ' ' + l, async () => {
                if (!window.EyeDropper) { campo.click(); return; }
                try {
                    const { sRGBHex } = await new window.EyeDropper().open();
                    if (dialogo.open) imposta(sRGBHex.toLowerCase());
                } catch { /* L’annullamento lascia la bozza corrente. */ }
            });
            riga.append(campione, campo, preleva);
            dialogo.querySelector('.qc-palette-campi').append(riga);
            return { l, campo, campione, preleva };
        });
        let salvataggio = false;
        function chiudi() { dialogo.close(); dialogo.remove(); }
        const ripristina = bottone('↻', () => {
            for (const l of lettere) delete bozza[l];
            mostraBozza();
        });
        ripristina.title = t('qc_ripristina_colori', 'Ripristina i colori del tema');
        ripristina.setAttribute('aria-label', ripristina.title);
        const annulla = bottone(t('qc_annulla_colori', 'Annulla'), chiudi);
        const applicaBozza = bottone(t('qc_applica_colori', 'Applica colori'), async () => {
            salvataggio = true;
            mostraBozza();
            let salvato = false;
            try {
                if (scanner) salvato = await scanner.paletteSalva(bozza);
                else {
                    salvato = memorizza(bozza);
                    app?.paletteCartonciniPubblica?.(colori);
                }
            } catch { /* Mantiene la bozza e permette di riprovare. */ }
            if (salvato) { chiudi(); return; }
            salvataggio = false;
            mostraBozza();
            stato.textContent = t('qc_colori_ko', 'Salvataggio locale non disponibile.');
        });
        function mostraBozza() {
            for (const { l, campo, campione, preleva } of campi) {
                campo.value = bozza[l] || tema.getPropertyValue('--teach-serie-' + l.toLowerCase()).trim();
                campione.style.setProperty('--qc-colore', campo.value);
                campo.disabled = preleva.disabled = salvataggio;
            }
            ripristina.disabled = salvataggio || !Object.keys(bozza).length;
            annulla.disabled = salvataggio;
            applicaBozza.disabled = salvataggio || [...lettere].every(l => bozza[l] === colori[l]);
        }
        dialogo.querySelector('.qc-palette-azioni').append(ripristina, annulla, applicaBozza);
        dialogo.addEventListener('cancel', ev => { ev.preventDefault(); if (!salvataggio) chiudi(); });
        document.body.append(dialogo);
        mostraBozza();
        dialogo.showModal();
    }
    window.MappAIPaletteCartoncini = { apri, pallino, segui };
}());
