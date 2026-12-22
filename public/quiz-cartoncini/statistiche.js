/* Vista classe. La finestra docente legge il registro locale dello scanner. */
(function () {
    'use strict';
    const t = (k, it) => window.t ? window.t(k, it) : it;
    let proiezione;
    const regieAttive = new Map();

    // Una lettura alla volta. Fermare l'osservazione invalida anche la lettura in corso.
    function segui(raccolta, aggiorna, segnala, orologio = window) {
        const id = raccolta.id;
        let versione = raccolta.versione, attivo = true, timer;
        async function leggi() {
            let dati;
            try { dati = await window.electronAPI.risultatiCartoncini(id); }
            catch { /* Il tentativo successivo rilegge la stessa raccolta. */ }
            if (!attivo) return;
            segnala(!dati);
            if (dati && versione !== dati.versione) {
                versione = dati.versione;
                aggiorna(dati);
            }
            timer = orologio.setTimeout(leggi, 700);
        }
        timer = orologio.setTimeout(leggi, 700);
        return () => { attivo = false; orologio.clearTimeout(timer); };
    }

    function partecipazioneSu(schede, scelte) {
        const assegnate = schede.filter(Number.isInteger);
        if (!assegnate.length) {
            return { massimo: 0, lette: scelte.size, testo: t('qc_partecipanti', 'Partecipanti') + ' · ' + scelte.size };
        }
        // La barra misura le schede assegnate, mentre i grafici includono anche le schede libere.
        const lette = assegnate.filter(n => scelte.has(n)).length;
        return { massimo: assegnate.length, lette,
            testo: t('qc_partecipazione', 'Partecipazione') + ' · ' + lette + ' ' + t('qc_su', 'su') + ' ' + assegnate.length };
    }

    function mostraPartecipazione(d, schede, scelte) {
        const partecipazione = partecipazioneSu(schede, scelte);
        const barra = d.querySelector('progress');
        barra.hidden = !partecipazione.massimo;
        if (!barra.hidden) {
            barra.max = partecipazione.massimo;
            barra.value = partecipazione.lette;
        }
        d.getElementById('qc-partecipanti').textContent = partecipazione.testo;
    }

    function preparaDistribuzione(d, elenco) {
        const righe = Array.from(Cartoncini.lettere, lettera => {
            const li = d.createElement('li');
            li.dataset.risposta = lettera;
            li.innerHTML = '<span class="qc-binario" aria-hidden="true"><i></i></span>' +
                '<span class="qc-punti" aria-hidden="true"></span>' +
                '<span class="qc-valori"><strong class="qc-voti"></strong><span class="qc-percentuale"></span></span>';
            li.prepend(window.MappAIPaletteCartoncini.pallino(d, lettera));
            return li;
        });
        return (domanda, { scelte, totali }, vista) => {
            const presenti = righe.slice(0, domanda.opzioni.length);
            if (elenco.childElementCount !== presenti.length) elenco.replaceChildren(...presenti);
            presenti.forEach(li => {
                const voti = totali[li.dataset.risposta];
                // Ogni votante può scegliere più lettere, una sola volta per lettera.
                const quota = scelte.size ? voti / scelte.size : 0;
                li.style.setProperty('--qc-quota', quota);
                li.querySelector('.qc-voti').textContent = vista.conteggi ? String(voti) : '';
                const percentuale = scelte.size ? Math.round(quota * 100) + '%' : '—';
                li.querySelector('.qc-percentuale').textContent = vista.percentuali ? percentuale : '';
                const punti = li.querySelector('.qc-punti');
                const numero = vista.grafico === 'punti' ? voti : 0;
                if (punti.childElementCount !== numero) {
                    punti.replaceChildren(...Array.from({ length: numero }, () => d.createElement('i')));
                }
            });
        };
    }

    function preparaClasse(d) {
        const alternative = d.querySelector('.qc-alternative');
        const esiti = d.getElementById('qc-esiti');
        const partecipazione = d.getElementById('qc-partecipazione');
        const pannello = d.getElementById('qc-titolo-conteggi').parentElement;
        const elenco = pannello.querySelector('ol');
        const titolo = d.getElementById('qc-titolo-conteggi');
        const distribuzione = preparaDistribuzione(d, elenco);
        d.querySelector('progress').setAttribute('aria-label', t('qc_partecipazione', 'Partecipazione'));
        let indiceVisibile;
        return (indice, domanda, stato, vista) => {
            const cambio = indiceVisibile !== indice;
            indiceVisibile = indice;
            const nascoste = vista.alternative === false;
            d.body.classList.toggle('qc-senza-alternative', nascoste);
            if (cambio || alternative.hidden !== nascoste) {
                alternative.hidden = nascoste;
                alternative.replaceChildren();
                if (!nascoste) domanda.opzioni.forEach((testo, i) => {
                    const riga = d.createElement('li');
                    const opzione = d.createElement('span');
                    opzione.className = 'qc-opzione';
                    opzione.textContent = testo;
                    riga.append(window.MappAIPaletteCartoncini.pallino(d, Cartoncini.lettere[i]), opzione);
                    alternative.append(riga);
                });
            }

            partecipazione.hidden = !vista.partecipazione;
            pannello.hidden = !vista.conteggi && !vista.percentuali;
            esiti.hidden = partecipazione.hidden && pannello.hidden;
            if (pannello.hidden) elenco.replaceChildren();
            if (esiti.hidden) return;
            const risultati = new Cartoncini.Sondaggio(stato.giri[indice], domanda).risultati();
            if (vista.partecipazione) mostraPartecipazione(d, stato.schede, risultati.scelte);
            if (pannello.hidden) return;
            titolo.textContent = vista.conteggi && vista.percentuali ? t('qc_conteggi_percentuali', 'Conteggi e percentuali')
                : vista.conteggi ? t('qc_conteggi', 'Conteggi') : t('qc_percentuali', 'Percentuali');
            distribuzione(domanda, risultati, vista);
        };
    }

    function mostraRisultatiFinali(d, { quiz, stato }, vista) {
        const domande = d.createDocumentFragment();
        const vistaFinale = { grafico: vista.grafico, conteggi: true, percentuali: true };
        quiz.domande.forEach((domanda, indice) => {
            const risultato = new Cartoncini.Sondaggio(stato.giri[indice], domanda).risultati();
            const sezione = d.createElement('section');
            sezione.className = 'qc-domanda-finale qc-conteggi';
            const titolo = d.createElement('h2');
            titolo.textContent = (indice + 1) + '. ' + domanda.testo;
            const partecipazione = d.createElement('p');
            partecipazione.textContent = partecipazioneSu(stato.schede, risultato.scelte).testo;
            const elenco = d.createElement('ol');
            preparaDistribuzione(d, elenco)(domanda, risultato, vistaFinale);
            if (vista.alternative) {
                Array.from(elenco.children).forEach((riga, i) => {
                    const opzione = d.createElement('span');
                    opzione.className = 'qc-finale-opzione';
                    opzione.textContent = domanda.opzioni[i];
                    riga.append(opzione);
                });
            }
            sezione.append(titolo, partecipazione, elenco);
            domande.append(sezione);
        });
        d.getElementById('qc-finale-domande').replaceChildren(domande);
    }

    function proietta(raccolta, vista = regieAttive.get(raccolta.id)) {
        if (proiezione && !proiezione.finestra.closed) {
            if (proiezione.id === raccolta.id) {
                if (vista) proiezione.regia(vista);
                proiezione.finestra.focus();
                return;
            }
            proiezione.ferma();
        }
        const w = window.open('', 'mappai-cartoncini-lim', 'width=1180,height=780');
        if (!w) { window.showToast?.(t('qc_lim_ko', 'Impossibile aprire la finestra di proiezione.'), 'warning'); return; }
        const d = w.document;
        d.open();
        d.write(`<!doctype html><html class="ui"><head>
            <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
            </head><body class="qc-lim"><main>
            <header><span id="qc-modo"></span><span id="qc-numero"></span><button id="qc-tema" type="button"></button></header>
            <section id="qc-domanda-attiva">
                <span id="qc-tempo" role="timer" hidden></span><h1></h1><ol class="qc-alternative"></ol>
            </section>
            <footer id="qc-esiti" hidden>
                <div id="qc-partecipazione" hidden>
                    <span id="qc-partecipanti"></span><progress hidden></progress>
                </div>
                <section class="qc-conteggi" aria-labelledby="qc-titolo-conteggi" hidden>
                    <h2 id="qc-titolo-conteggi"></h2><ol></ol>
                </section>
            </footer>
            <section id="qc-finale" aria-labelledby="qc-finale-titolo" hidden>
                <h1 id="qc-finale-titolo"></h1><div id="qc-finale-domande"></div>
            </section>
            <p id="qc-avviso" role="status" hidden></p>
            </main></body></html>`);
        d.close();
        d.documentElement.lang = document.documentElement.lang || 'it';
        d.title = t('qc_lim_titolo', 'Cartoncini in classe');
        const chiaveTema = 'mappai_cartoncini_tema';
        const tema = d.getElementById('qc-tema');
        function applicaTema(chiaro) {
            d.documentElement.dataset.theme = chiaro ? 'light' : 'dark';
            tema.textContent = chiaro ? t('qc_tema_scuro', 'Tema scuro') : t('qc_tema_chiaro', 'Tema chiaro');
        }
        let temaIniziale = document.documentElement.dataset.theme;
        try { temaIniziale = window.localStorage.getItem(chiaveTema) || temaIniziale; } catch { /* Preferenza solo per questa finestra. */ }
        applicaTema(temaIniziale === 'light');
        tema.onclick = () => {
            applicaTema(d.documentElement.dataset.theme !== 'light');
            try { window.localStorage.setItem(chiaveTema, d.documentElement.dataset.theme); } catch { /* Il tema è già applicato. */ }
        };
        for (const file of ['css/mappai-ui.css', 'css/mappai-console-manifesto.css']) {
            const link = d.createElement('link');
            link.rel = 'stylesheet'; link.href = new URL(file, document.baseURI).href;
            d.head.append(link);
        }
        const font = d.createElement('style');
        font.textContent = window.MappAIFont?.styleDocumento() || '';
        d.head.append(font);
        window.MappAIPaletteCartoncini?.segui(d);
        const aggiornaClasse = preparaClasse(d);
        const finale = d.getElementById('qc-finale');
        d.getElementById('qc-finale-titolo').textContent = t('qc_risultati_finali', 'Risultati finali');
        const domandaAttiva = d.getElementById('qc-domanda-attiva');
        const esiti = d.getElementById('qc-esiti');
        const modo = d.getElementById('qc-modo');
        const numero = d.getElementById('qc-numero');
        const avviso = d.getElementById('qc-avviso');
        let ultimo = raccolta;
        const tempo = d.getElementById('qc-tempo');
        tempo.setAttribute('aria-label', t('qc_tempo_rimanente','Tempo rimanente'));
        let timer, opzioniVista = vista;
        function regia(nuova) {
            opzioniVista = nuova;
            const { grafico: tipo, fine } = nuova;
            d.body.dataset.grafico = tipo;
            w.clearTimeout(timer);
            tempo.hidden = !fine;
            disegna(ultimo);
            if (!fine) return;
            function aggiorna() {
                const s = Math.max(0, Math.ceil((fine - Date.now()) / 1000));
                tempo.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
                if (s) timer = w.setTimeout(aggiorna, 250);
            }
            aggiorna();
        }
        function disegna(dati) {
            ultimo = dati;
            const { quiz, stato } = dati;
            const mostraFinale = opzioniVista?.risultatiFinali === true;
            const cambiaVista = mostraFinale === finale.hidden;
            finale.hidden = !mostraFinale;
            domandaAttiva.hidden = numero.hidden = mostraFinale;
            if (mostraFinale) {
                d.body.classList.remove('qc-senza-alternative');
                esiti.hidden = true;
                modo.textContent = quiz.titolo;
                mostraRisultatiFinali(d, dati, opzioniVista);
                if (cambiaVista) w.scrollTo(0, 0);
                return;
            }
            if (cambiaVista) d.getElementById('qc-finale-domande').replaceChildren();
            const indice = opzioniVista?.domanda ?? stato.indice;
            const domanda = quiz.domande[indice];
            modo.textContent = domanda.modalita === 'quiz'
                ? t('qc_quiz', 'Quiz a risposta singola') : t('qc_sondaggio', 'Sondaggio a scelta multipla');
            numero.textContent = t('qc_domanda', 'Domanda') + ' ' + (indice + 1) + ' / ' + quiz.domande.length;
            domandaAttiva.querySelector('h1').textContent = domanda.testo;
            aggiornaClasse(indice, domanda, stato, opzioniVista ?? {});
            if (cambiaVista) w.scrollTo(0, 0);
        }
        if (vista) regia(vista); else disegna(raccolta);
        avviso.textContent = t('qc_diretta_errore', 'Aggiornamento in pausa. Nuovo tentativo in corso.');
        const fermaSegui = segui(raccolta, disegna, errore => { avviso.hidden = !errore; }, w);
        const ferma = () => {
            fermaSegui();
            w.clearTimeout(timer);
            if (proiezione?.ferma === ferma) proiezione = null;
        };
        w.addEventListener('pagehide', ferma, { once: true });
        proiezione = { finestra: w, id: raccolta.id, ferma, regia };
        w.focus();
    }
    window.electronAPI?.proiettaCartoncini?.(async (id, vista) => {
        try {
            const raccolta = await window.electronAPI.risultatiCartoncini(id);
            if (raccolta) proietta(raccolta, regieAttive.get(id) ?? vista);
        } catch { window.showToast?.(t('qc_lim_ko', 'Impossibile aprire la finestra di proiezione.'), 'warning'); }
    });
    window.electronAPI?.regiaCartoncini?.((id, vista) => {
        // Anche «Proietta» dai risultati rispetta le spunte dello scanner aperto.
        // Quando il docente chiude o cambia raccolta lo scanner libera la domanda.
        if (vista.domanda == null) regieAttive.delete(id);
        else regieAttive.set(id, vista);
        if (proiezione?.id === id && !proiezione.finestra.closed) proiezione.regia(vista);
    });
    window.MappAIStatisticheCartoncini = { proietta, segui };
}());
