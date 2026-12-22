/* Mazzo fisico per i sondaggi in classe. Dimensioni in mm su un A4 verticale. */
(function (root) {
    'use strict';
    const cella = 20.5;
    const puntiInMm = 25.4 / 72;

    function fronte(pdf, codice, cx, cy) {
        for (let r = 0; r < 6; r++) {
            for (let c = 0; c < 6; c++) {
                const bordo = r === 0 || r === 5 || c === 0 || c === 5;
                // Nel dizionario AprilTag un bit a uno è una cella bianca.
                if (bordo || !(codice & (1 << (15 - ((r - 1) * 4 + c - 1))))) {
                    pdf.rect(cx + (c - 3) * cella, cy + (r - 3) * cella, cella, cella, 'F');
                }
            }
        }
    }

    // I due vettori di ogni lato indicano l'esterno del foglio e la direzione di scrittura.
    const lati = [[0,-1,1,0], [1,0,0,1], [0,1,-1,0], [-1,0,0,-1]];
    function lettere(pdf, testo, retro, cx, cy, altezzaMaiuscola) {
        pdf.setFontSize(31);
        lati.forEach(([nx, ny, dx, dy], lato) => {
            const lettera = testo[lato];
            const raggio = retro ? (nx ? cx : cy) - 8 - altezzaMaiuscola * 31 : 83.3;
            const meta = pdf.getTextWidth(lettera) / 2;
            pdf.text(lettera, cx + raggio * nx - meta * dx, cy + raggio * ny - meta * dy, {angle: -90 * lato});
        });
    }

    function conta() { return root.AR.DICTIONARIES.APRILTAG_16h5.codeList.length; }

    async function genera(lato, {numero, prova = false} = {}) {
        if (!['lungo','corto'].includes(lato)) throw Error('Lato di stampa sconosciuto');
        if (numero !== undefined && (!Number.isInteger(numero) || numero < 1 || numero > conta())) throw Error('Numero di cartoncino non valido');
        const pdf = new root.jspdf.jsPDF({format:'a4', unit:'mm', compress:true, putOnlyUsedFonts:true});
        const nomeFont = await root.MappAIFont.registraIn(pdf, 'atkinson');
        if (!nomeFont) throw Error('Atkinson Hyperlegible Next non disponibile');
        pdf.setFont(nomeFont, 'bold');
        const altezzaMaiuscola = pdf.getFont().metadata.capHeight / 1000 * puntiInMm;
        const cx = pdf.internal.pageSize.getWidth() / 2, cy = pdf.internal.pageSize.getHeight() / 2;
        const corto = lato === 'corto';
        pdf.__private__.setPdfVersion('1.7');
        pdf.viewerPreferences({PrintScaling:'None', Duplex:corto ? 'DuplexFlipShortEdge' : 'DuplexFlipLongEdge'});
        pdf.setProperties({title:'MappAI · Cartoncini A–D · lato ' + lato, author:'MappAI', creator:'MappAI'});

        const codici = root.AR.DICTIONARIES.APRILTAG_16h5.codeList;
        const primo = numero === undefined ? 0 : numero - 1;
        const ultimo = numero === undefined ? codici.length : numero;
        for (let indice = primo; indice < ultimo; indice++) {
            if (indice > primo) pdf.addPage();
            pdf.setFillColor(0);
            pdf.setTextColor(0);
            fronte(pdf, codici[indice], cx, cy);
            lettere(pdf, 'ABCD', false, cx, cy, altezzaMaiuscola);

            pdf.addPage();
            lettere(pdf, corto ? 'CBAD' : 'ADCB', true, cx, cy, altezzaMaiuscola);
            // Con il ribaltamento sul lato corto anche il disco ruota di mezzo giro.
            const x = corto ? 2 * cx - 20 : 20;
            const y = corto ? 2 * cy - 20 : 20;
            pdf.circle(x, y, 10, 'F');
            pdf.setTextColor(255);
            pdf.setFontSize(24);
            const numero = String(indice + 1).padStart(2, '0');
            const verso = corto ? -1 : 1;
            pdf.text(numero, x - verso * pdf.getTextWidth(numero) / 2, y + verso * altezzaMaiuscola * 12, {angle:corto ? 180 : 0});
        }
        if (prova && numero !== undefined) {
            for (const pagina of [1, 2]) {
                pdf.setPage(pagina);
                pdf.setTextColor(0);
                pdf.setFontSize(12);
                const x = pagina === 2 && !corto ? 180 : 30;
                const y = pagina === 2 && corto ? 262 : 35;
                pdf.text('Prova fronte/retro · lato ' + lato + ' · scala 100%', cx, 55, {align:'center'});
                pdf.line(x - 5, y, x + 5, y);
                pdf.line(x, y - 5, x, y + 5);
            }
        }
        return pdf;
    }

    root.MappAIStampaCartoncini = {genera, conta};
})(window);
