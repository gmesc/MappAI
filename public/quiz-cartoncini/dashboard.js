/* Risultati riservati al docente nella console INSEGNA. Le tabelle usano il motore dei modali. */
(function () {
    'use strict';
    const t = (k, it) => window.t ? window.t(k, it) : it;
    const op = (valore, etichetta) => ({ valore, etichetta });
    const campo = (id, etichetta, valore, opzioni) => ({ id, tipo: 'scelta', etichetta, valore, opzioni });
    const dataOra = d => new Intl.DateTimeFormat(document.documentElement.lang || 'it',
        { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(d);
    async function apri(classeAttiva, materiaAttiva) {
        const api = window.electronAPI;
        if (!api?.raccolteCartoncini) {
            window.showToast?.(t('qc_solo_mac', 'Apri i risultati in MappAI desktop.'), 'warning'); return;
        }
        const classi = window.MappAIClasses;
        let classeId = classeAttiva?.id || '', materia = materiaAttiva || '', id = '', indice = 0;
        let elenco = [], raccolta = null, messaggio = '', carica = true, revisione = 0;
        let richiestaElenco, fermaDiretta, dettaglioAperto = false, domandaManuale = false, combinazione = '';
        let esportazioneInCorso = false;
        function contesti() {
            const nomi = new Map(elenco.map(r => [r.classeId, { id: r.classeId, name: r.classe }]));
            for (const c of classi.list()) nomi.set(c.id, c);
            const disponibili = classi.disciplineChoices(classi.get(classeId) || {});
            const materie = new Set([...disponibili, ...elenco.filter(r => r.classeId === classeId).map(r => r.materia)]);
            return { classi: [...nomi.values()], materie: classeId ? [...materie].sort() : [] };
        }
        function sessioni() { return elenco.filter(r => r.classeId === classeId && r.materia === materia); }
        const nessuna = () => t('qc_nessuna_risposta', 'Nessuna risposta acquisita');
        const senzaNome = () => t('qc_non_assegnata', 'Scheda non assegnata');
        const numero = n => n ? String(n).padStart(2, '0') : '—';
        const punti = () => t('qc_punti', 'Punti');
        const mostraPunti = n => n == null ? '—' : String(n);
        function dettaglio(riga) {
            const { quiz, stato } = raccolta;
            const conPunti = quiz.domande.some(d => d.modalita === 'quiz');
            const colonne = [t('qc_domanda', 'Domanda'), t('qc_scelte', 'Scelte')];
            if (conPunti) colonne.push(punti());
            return window.MappAIModal.open({ titolo: riga.nome || senzaNome(),
                sottotitolo: [window.MappAIAccesso?.nomeClasse?.(quiz.classe) ?? quiz.classe, quiz.materia, quiz.titolo].join(' · '), taglia: 'l', invio: false,
                tabella: { colonne, righe: quiz.domande.map((d, i) => {
                    const letture = new Cartoncini.Sondaggio(stato.giri[i], d).risultati().scelte.get(riga.scheda);
                    const r = Cartoncini.rispostaIndividuale(d, letture);
                    const risposte = r.risposte.map(l => l + ' · ' + d.opzioni[Cartoncini.lettere.indexOf(l)]);
                    const celle = [d.testo, risposte.join(' / ') || nessuna()];
                    if (conPunti) celle.push(d.modalita === 'quiz' ? mostraPunti(r.punti) : '');
                    return celle;
                }) } });
        }
        function schema() {
            const ctx = contesti(), sessioniVisibili = sessioni();
            const campi = [
                campo('classe', t('rp_class','Classe'), classeId, [op('',t('lt_pick_class','Scegli la classe')),
                    ...ctx.classi.map(c => op(c.id, window.MappAIAccesso?.etichettaClasse?.(c, ctx.classi) ?? c.name))]),
                campo('materia', t('lt_cons_materia_vuota','Materia'), materia, [op('',t('lt_cons_pick_materia','Scegli la materia')), ...ctx.materie.map(m => op(m,m))])
            ];
            if (sessioniVisibili.length) campi.push(campo('raccolta', t('qc_raccolta','Raccolta'), id, sessioniVisibili.map(r =>
                op(r.id, [dataOra(r.data), r.progetto, r.titolo].join(' · ')))));
            const s = { titolo: t('qc_risultati','Risultati cartoncini'), icona: 'chart-column', taglia: 'xl', invio: false,
                sezioni: [{ campi, colonne: 2 }], azioni: [{ id: 'aggiorna', etichetta: t('qc_aggiorna','Aggiorna risultati'), icona: 'refresh-cw', chiude: false }] };
            if (!raccolta) {
                const vuoto = classeId && materia ? t('qc_vuoto','Nessuna raccolta salvata per questa classe e materia.')
                    : t('qc_scegli_contesto','Scegli classe e materia per consultare le raccolte.');
                s.sezioni.push({ testo: messaggio || (carica ? t('qc_attesa','Lettura dei risultati…') : vuoto) });
                return s;
            }
            if (messaggio) s.sezioni.push({ testo: messaggio });
            const { quiz } = raccolta;
            const { totali, righe } = Cartoncini.riepilogo(raccolta, indice);
            const d = quiz.domande[indice], singola = d.modalita === 'quiz';
            if (singola) s.sottotitolo = t('qc_corretta', 'Risposta corretta') + ' · ' + d.soluzione + ' · ' + d.opzioni[Cartoncini.lettere.indexOf(d.soluzione)];
            const modalita = singola ? t('qc_quiz','Quiz a risposta singola') : t('qc_sondaggio','Sondaggio a scelta multipla');
            campi.push(campo('domanda', t('qc_domanda','Domanda') + ' · ' + modalita, String(indice), quiz.domande.map((d,i) => op(String(i), (i+1) + ' · ' + d.testo))));
            const colonne = [t('qc_allievo','Allievo'), t('qc_scheda','Scheda'), singola ? t('qc_risposta','Risposta') : t('qc_scelte','Scelte')];
            if (singola) colonne.push(punti());
            const combinazioni = new Map();
            if (!singola) {
                for (const r of righe) if (r.risposte) combinazioni.set(r.risposte, (combinazioni.get(r.risposte) || 0) + 1);
                const esatte = [...combinazioni.keys()].sort();
                if (!combinazioni.has(combinazione)) combinazione = '';
                if (esatte.length) campi.push(campo('combinazione', t('qc_combinazioni','Combinazioni di risposte'), combinazione,
                    [op('', t('qc_tutte_combinazioni','Tutte le combinazioni')), ...esatte.map(l => op(l, l + ' (' + combinazioni.get(l) + ')'))]));
            }
            s.tabelle = [
                { id: 'qc-totali', titolo: t('qc_totali','Totali per opzione'), ordinabile: false, collassabile: false,
                    colonne: d.opzioni.map((testo,i) => Cartoncini.lettere[i] + ' · ' + testo),
                    righe: [d.opzioni.map((_,i) => String(totali[Cartoncini.lettere[i]]))] },
                { id: 'qc-allievi', titolo: t('qc_risposte_allievi','Risposte degli allievi'), colonne,
                    righe: righe.flatMap((r,i) => !singola && combinazione && r.risposte !== combinazione ? [] : [{ id: 'allievo:' + i, chiude: false,
                        celle: [r.nome || senzaNome(), numero(r.scheda), r.risposte || nessuna(), ...(singola ? [mostraPunti(r.punti)] : [])] }]) }
            ];
            if (window.MappAIPaletteCartoncini) s.azioni.push({ id: 'colori', etichetta: t('qc_colori_risposte','Colori delle risposte'), icona: 'palette', soloIcona: true, chiude: false });
            if (quiz.domande.some(d => d.modalita === 'quiz')) {
                s.azioni.push({ id: 'esporta-pdf', etichetta: t('qc_esporta_pdf', 'Esporta PDF'),
                    icona: 'download', chiude: false, spento: esportazioneInCorso });
            }
            s.azioni.push({ id: 'riprendi', etichetta: t('qc_riprendi','Riprendi raccolta'), icona: 'scan-line' });
            s.azioni.push({ id: 'proietta', etichetta: t('qc_proietta','Apri finestra della classe'), icona: 'projector', ruolo: 'primario', chiude: false });
            return s;
        }
        function disegna(ridisegna) {
            const box = ridisegna(schema());
            box?.classList?.add('qc-risultati');
            // Il testo chiuso può essere molto lungo. Lascia spazio alla freccia e
            // conserva le opzioni integrali quando il menu è aperto.
            if (window.HTMLSelectedContentElement && box?.querySelectorAll) {
                for (const sel of box.querySelectorAll('select.mm-campo:not(:has(selectedcontent))')) {
                    const valore = document.createElement('button');
                    valore.type = 'button';
                    valore.append(document.createElement('selectedcontent'));
                    sel.prepend(valore);
                }
            }
            const palette = window.MappAIPaletteCartoncini;
            if (!palette || !box?.querySelectorAll || !raccolta) return;
            box.querySelectorAll('[data-sez="qc-totali"] th').forEach((th, i) => {
                th.replaceChildren(palette.pallino(th.ownerDocument, Cartoncini.lettere[i]), ' ' + raccolta.quiz.domande[indice].opzioni[i]);
            });
        }
        async function esportaPdf(ridisegna) {
            if (!raccolta || esportazioneInCorso) return;
            const selezione = raccolta;
            esportazioneInCorso = true;
            disegna(ridisegna);
            try {
                const font = window.MappAIFont;
                await font?.precaricaIncorporabile();
                const classe = window.MappAIAccesso?.nomeClasse?.(selezione.quiz.classe) ?? selezione.quiz.classe;
                const documento = window.MappAIReportPunteggiCartoncini.prepara(selezione, {
                    lingua: document.documentElement.lang || 'it', classe, t,
                    cssCarattere: font?.styleDocumento() || ''
                });
                const pdf = await api.htmlToPdf({ html: documento.html });
                if (!pdf?.ok) throw Error(pdf?.error);
                const file = await window.MappAINomePdf.scarica(documento.nome, pdf.base64);
                window.showToast?.(t('qc_pdf_scaricato', 'PDF scaricato') + ' · ' + file.nome, 'success');
            } catch {
                window.showToast?.(t('qc_pdf_errore', 'Impossibile esportare il PDF dei punteggi.'), 'warning');
            } finally {
                esportazioneInCorso = false;
                disegna(ridisegna);
            }
        }
        async function leggi(ridisegna, aggiornaElenco) {
            const v = ++revisione;
            fermaDiretta?.();
            raccolta = null; carica = true; messaggio = ''; disegna(ridisegna);
            try {
                if (aggiornaElenco || !richiestaElenco) richiestaElenco = api.raccolteCartoncini();
                const righe = await richiestaElenco;
                if (v !== revisione) return;
                elenco = righe;
                const candidati = sessioni();
                if (!candidati.some(r => r.id === id)) { id = candidati[0]?.id || ''; domandaManuale = false; }
                const dati = id ? await api.risultatiCartoncini(id) : null;
                if (v !== revisione) return;
                raccolta = dati;
                if (dati) {
                    if (!domandaManuale) indice = dati.stato.indice ?? 0;
                    fermaDiretta = window.MappAIStatisticheCartoncini.segui(dati, nuovi => {
                        raccolta = nuovi;
                        if (!domandaManuale && indice !== nuovi.stato.indice) { indice = nuovi.stato.indice; combinazione = ''; }
                        if (!dettaglioAperto) disegna(ridisegna);
                    }, errore => {
                        const avviso = errore ? t('qc_diretta_errore', 'Aggiornamento in pausa. Nuovo tentativo in corso.') : '';
                        if (avviso === messaggio) return;
                        messaggio = avviso;
                        if (!dettaglioAperto) disegna(ridisegna);
                    });
                }
            } catch { if (v === revisione) messaggio = t('qc_errore','Impossibile leggere i risultati. Riprova con Aggiorna risultati.'); }
            if (v === revisione) { carica = false; disegna(ridisegna); }
        }
        const s = schema();
        s.suApertura = (_box, ridisegna) => leggi(ridisegna, true);
        s.suAzione = (ev, _box, ridisegna) => {
            if (ev.azione === 'aggiorna') return leggi(ridisegna, true);
            if (ev.azione === 'esporta-pdf') return esportaPdf(ridisegna);
            if (ev.azione === 'proietta' && raccolta) return window.MappAIStatisticheCartoncini.proietta(raccolta);
            if (ev.azione === 'colori') return window.MappAIPaletteCartoncini.apri();
            if (ev.azione.startsWith('allievo:') && raccolta) {
                dettaglioAperto = true;
                return Promise.resolve(dettaglio(Cartoncini.riepilogo(raccolta, indice).righe[Number(ev.azione.slice(8))]))
                    .finally(() => { dettaglioAperto = false; disegna(ridisegna); });
            }
            if (ev.azione !== '__campo') return;
            const v = ev.valori[ev.campo];
            if (ev.campo === 'combinazione') { combinazione = v; disegna(ridisegna); return; }
            combinazione = '';
            if (ev.campo === 'domanda') { indice = Number(v); domandaManuale = true; disegna(ridisegna); return; }
            if (ev.campo === 'classe') { classeId = v; materia = ''; }
            if (ev.campo === 'materia') materia = v;
            id = ev.campo === 'raccolta' ? v : ''; indice = 0; domandaManuale = false;
            return leggi(ridisegna, false);
        };
        const fine = await window.MappAIModal.open(s);
        revisione++;
        fermaDiretta?.();
        if (fine?.azione === 'riprendi' && id) {
            try { await api.riprendiCartoncini(id, window.MappAIFont?.attivo()); }
            catch { window.showToast?.(t('qc_apertura_ko','Impossibile riaprire la raccolta.'), 'warning'); }
        }
    }
    window.MappAIRisultatiCartoncini = { apri };
}());
