/* Riepilogo stampabile della raccolta selezionata dal docente. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./sondaggio.js'), require('../js/mappai-html-sicuro.js'));
    } else root.MappAIReportPunteggiCartoncini = factory(root.Cartoncini, root.MappAIHtmlSicuro);
}(typeof window !== 'undefined' ? window : globalThis, function (Cartoncini, HtmlSicuro) {
    'use strict';
    const { esc } = HtmlSicuro;

    function calcola(raccolta) {
        const { quiz } = raccolta;
        const valutazioni = quiz.domande.flatMap((d, i) =>
            d.modalita === 'quiz' ? [Cartoncini.riepilogo(raccolta, i).righe] : []);
        const righe = quiz.allievi.map((nome, i) => {
            const punti = valutazioni.map(domanda => domanda[i].punti);
            return { nome, scheda: raccolta.stato.schede[i],
                punteggio: punti.reduce((totale, valore) => totale + (valore ?? 0), 0),
                mancanti: punti.filter(valore => valore == null).length };
        });
        return { valutate: valutazioni.length, righe };
    }

    function prepara(raccolta, { lingua = 'it', classe = raccolta.quiz.classe,
        cssCarattere = '', t = (_chiave, italiano) => italiano } = {}) {
        const { valutate, righe } = calcola(raccolta);
        if (!valutate) throw Error(t('qc_pdf_senza_punti', 'La raccolta non contiene domande con punteggio.'));
        const { titolo, materia } = raccolta.quiz;
        const data = new Date(raccolta.data);
        const ora = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
            minute: '2-digit', second: '2-digit', hourCycle: 'h23' };
        const dataOra = new Intl.DateTimeFormat(lingua, ora).format(data);
        const dataFile = new Intl.DateTimeFormat('sv-SE', ora).format(data).replaceAll(':', '.');
        const etichetta = t('qc_pdf_punteggi', 'Riepilogo dei punteggi');
        const colonne = [t('qc_allievo', 'Allievo'), t('qc_scheda', 'Scheda'), t('qc_punti', 'Punti'),
            t('qc_pdf_mancanti', 'Senza risposta'), t('qc_percentuali', 'Percentuali')];
        const intestazione = colonne.map(colonna => '<th scope="col">' + esc(colonna) + '</th>').join('');
        const risultati = righe.map(({ nome, scheda, punteggio, mancanti }) => {
            const numero = scheda == null ? '—' : String(scheda).padStart(2, '0');
            const punti = punteggio + ' / ' + valutate;
            const percentuale = Math.round(100 * punteggio / valutate) + '%';
            return `<tr><th scope="row">${esc(nome)}</th><td>${numero}</td>
                <td class="punteggio">${punti}</td><td>${mancanti}</td><td>${percentuale}</td></tr>`;
        }).join('');
        const html = `<!doctype html><html lang="${esc(lingua)}"><head><meta charset="utf-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'">
            <title>${esc(titolo)} - ${esc(etichetta)}</title>
            <style>
                ${cssCarattere}
                @page { size: A4; margin: 19mm 19mm 21mm; }
                * { box-sizing: border-box; }
                body { margin: 0; color: #172637; font: 12pt/1.45 var(--doc-font, system-ui, sans-serif); }
                .tipo { margin: 0 0 8pt; color: #176659; font-size: 11pt; font-weight: 700; }
                h1 { margin: 0 0 10pt; font-size: 27pt; line-height: 1.12; overflow-wrap: anywhere; }
                .contesto, .nota { color: #48586a; overflow-wrap: anywhere; }
                .contesto { margin: 0 0 18pt; }
                table { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
                thead { display: table-header-group; background: #e8f1ef; color: #193d35; }
                tr { break-inside: avoid; }
                th, td { padding: 8pt 10pt; text-align: right; border-bottom: 1px solid #dce6eb; }
                th:first-child { text-align: left; overflow-wrap: anywhere; }
                tbody th { font-weight: 400; }
                tbody tr:nth-child(even) { background: #f6f8fa; }
                .punteggio { font-weight: 700; white-space: nowrap; }
                .nota { margin: 14pt 0 0; font-size: 10.5pt; }
            </style></head><body><main>
                <p class="tipo">${esc(etichetta)}</p>
                <h1>${esc(titolo)}</h1>
                <p class="contesto">${esc([classe, materia, dataOra].join(' · '))}</p>
                <table><thead><tr>${intestazione}</tr></thead><tbody>${risultati}</tbody></table>
                <p class="nota">${esc(t('qc_pdf_regola', 'Un punto per risposta corretta. I sondaggi sono esclusi dal punteggio.'))}</p>
            </main></body></html>`;
        return { nome: [titolo, t('qc_punti', 'Punti'), dataFile].join(' - '), html };
    }

    return { calcola, prepara };
}));
