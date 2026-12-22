/* Esportazione autonoma nei browser senza il motore di stampa di Electron.
   Il documento impaginato dal generatore resta la fonte di CSS, immagini e testo. */
(function () {
    'use strict';
    const MM = 96 / 25.4;
    const PT = 72 / 96;

    function dati(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }

    // I fogli del mockup hanno già le risorse incorporate. La scheda LIVE può
    // riferirsi ai caratteri/emoji serviti dal medesimo host della classe.
    async function prepara(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('script,link,base,iframe,object,embed,.no-print,[hidden],meta[http-equiv]').forEach(el => el.remove());
        const risorse = new Map();
        function incorpora(src) {
            if (/^data:(?:image|font)\//i.test(src) || /^data:application\/(?:font-|x-font-|octet-stream)/i.test(src)) return Promise.resolve(src);
            let url;
            try { url = new URL(src, location.href); } catch (_) { return Promise.resolve(''); }
            if (url.origin !== location.origin || !/^https?:$/.test(url.protocol) || !url.pathname.startsWith('/public/fonts/')) return Promise.resolve('');
            if (!risorse.has(url.href)) risorse.set(url.href, fetch(url.href).then(res => {
                if (!res.ok) throw new Error('Risorsa del foglio non disponibile.');
                return res.blob();
            }).then(dati));
            return risorse.get(url.href);
        }
        const lavori = [];
        for (const el of doc.querySelectorAll('*')) {
            for (const a of Array.from(el.attributes)) {
                if (/^on/i.test(a.name) || /^(?:srcset|autofocus|href|xlink:href|action|formaction)$/i.test(a.name)) el.removeAttribute(a.name);
            }
        }
        for (const img of doc.images) {
            const src = img.getAttribute('src') || '';
            lavori.push(incorpora(src).then(url => { if (url) img.src = url; else img.removeAttribute('src'); }));
        }
        for (const style of doc.querySelectorAll('style')) {
            const css = style.textContent;
            // Solo URL esterni: le data URI dei font possono essere molto grandi.
            const urls = Array.from(css.matchAll(/url\(\s*(['"]?)(?!data:)([^\s'")]+)\1\s*\)/gi));
            lavori.push(Promise.all(urls.map(async m => [m[0], 'url("' + await incorpora(m[2]) + '")'])).then(cambi => {
                let testo = css;
                for (const [prima, dopo] of cambi) testo = testo.replaceAll(prima, dopo);
                style.textContent = testo;
            }));
        }
        await Promise.all(lavori);
        const csp = doc.createElement('meta');
        csp.httpEquiv = 'Content-Security-Policy';
        csp.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'";
        doc.head.prepend(csp);
        return '<!doctype html>' + doc.documentElement.outerHTML;
    }

    // Nel browser l’API di stampa apre la finestra di sistema. Per il download
    // attiviamo qui le stesse regole di stampa e frammentiamo in colonne A4.
    function formato(doc) {
        const w = doc.defaultView;
        let larghezza = 210 * MM, altezza = 297 * MM;
        const margini = {top: 15 * MM, right: 15 * MM, bottom: 20 * MM, left: 15 * MM};
        const piedi = new Map();
        function misura(css) {
            const unit = css.match(/^([\d.]+)(mm|cm|in|pt|px)?$/i);
            if (!unit) return null;
            return Number(unit[1]) * ({mm: MM, cm: MM * 10, in: 96, pt: 1 / PT, px: 1}[unit[2]] || 1);
        }
        function regole(lista) {
            return Array.from(lista, r => {
                if (r.type === w.CSSRule.MEDIA_RULE) {
                    return /(?:^|[,\s])print\b/.test(r.conditionText) ? regole(r.cssRules) : '';
                }
                if (r.type !== w.CSSRule.PAGE_RULE) return r.cssText;
                if (r.style.size) {
                    const orizzontale = /landscape/i.test(r.style.size);
                    larghezza = (orizzontale ? 297 : 210) * MM;
                    altezza = (orizzontale ? 210 : 297) * MM;
                }
                for (const lato of Object.keys(margini)) {
                    const valore = misura(r.style.getPropertyValue('margin-' + lato));
                    if (valore !== null) margini[lato] = valore;
                }
                for (const m of r.cssRules || []) piedi.set(m.name, m.style.content);
                return '';
            }).join('\n');
        }
        for (const style of doc.querySelectorAll('style')) {
            if (style.media && !/print|all/.test(style.media)) { style.remove(); continue; }
            style.textContent = regole(style.sheet.cssRules);
            style.media = 'all';
        }
        const W = larghezza - margini.left - margini.right, H = altezza - margini.top - margini.bottom;
        // Un contenitore separato permette al body di conservare padding,
        // margini e selettori del generatore (p.es. body:has, .lr-root).
        const radice = doc.documentElement;
        radice.style.cssText += ';width:' + W + 'px!important;height:' + H + 'px!important;min-width:0!important;min-height:0!important;margin:0!important;padding:0!important;overflow:visible!important;column-width:' + W + 'px;column-gap:0;column-fill:auto;';
        for (const el of doc.body.querySelectorAll('*')) {
            const s = w.getComputedStyle(el);
            if (/^(page|always)$/.test(s.breakBefore)) el.style.setProperty('break-before', 'column', 'important');
            if (/^(page|always)$/.test(s.breakAfter)) el.style.setProperty('break-after', 'column', 'important');
        }
        return {larghezza, altezza, margini, piedi, W, H};
    }

    function testoPiede(css, pagina, totale) {
        return (css || '').replace(/url\([^)]*\)/g, '').match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|counter\(pages?\)/g)?.map(t =>
            t === 'counter(page)' ? pagina : t === 'counter(pages)' ? totale : t.slice(1, -1).replace(/\\(["'\\])/g, '$1')
        ).join('') || '';
    }

    // Il livello di testo segue le righe effettive del browser. Rende il PDF
    // selezionabile e ricercabile anche quando contiene immagini, liste o emoji.
    function righeTesto(doc, larghezza) {
        const righe = new Map(), range = doc.createRange();
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const t = walker.currentNode;
            if (!t.data.trim()) continue;
            const stile = doc.defaultView.getComputedStyle(t.parentElement);
            if (stile.visibility !== 'visible') continue;
            for (const match of t.data.matchAll(/\S+/gu)) {
                range.setStart(t, match.index);
                range.setEnd(t, match.index + match[0].length);
                const box = range.getClientRects()[0];
                if (!box || !box.width || !box.height) continue;
                const pagina = Math.max(0, Math.floor((box.left + .5) / larghezza));
                if (!righe.has(pagina)) righe.set(pagina, []);
                righe.get(pagina).push({testo: match[0], x: box.left - pagina * larghezza, y: box.top, corpo: parseFloat(stile.fontSize)});
            }
        }
        return righe;
    }

    async function genera(html, {nome, font, jsPDF = window.jspdf?.jsPDF, registraFont} = {}) {
        if (!jsPDF) throw new Error('Il motore PDF non è disponibile.');
        const frame = document.createElement('iframe');
        frame.title = 'Impaginazione PDF';
        frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
        frame.setAttribute('sandbox', 'allow-same-origin');
        frame.style.cssText = 'position:fixed;top:0;left:-12000px;width:210mm;height:297mm;opacity:0;pointer-events:none;border:0';
        const pronto = new Promise(ok => { frame.onload = ok; });
        frame.srcdoc = await prepara(html);
        document.body.append(frame);
        try {
            await pronto;
            const doc = frame.contentDocument;
            const {larghezza, altezza, margini:m, piedi, W, H} = formato(doc);
            frame.style.width = W + 'px';
            // Avvia anche i caratteri che entrano in uso soltanto in stampa.
            void doc.body.offsetHeight;
            await doc.fonts.ready;
            await Promise.all(Array.from(doc.images, im => im.decode().catch(() => {})));
            const testo = righeTesto(doc, W);
            const totale = Math.max(1, ...Array.from(testo.keys(), n => n + 1), Math.ceil((doc.documentElement.scrollWidth - 1) / W));
            const foglio = doc.documentElement.cloneNode(true);
            foglio.querySelectorAll('meta, title').forEach(e => e.remove());
            const markup = new XMLSerializer().serializeToString(foglio);
            const pdf = new jsPDF({unit: 'pt', orientation: larghezza > altezza ? 'landscape' : 'portrait', format:[larghezza * PT, altezza * PT], compress:true, putOnlyUsedFonts:true});
            pdf.setProperties({title: nome || doc.title, creator:'MappAI'});
            const fontPdf = await registraFont?.(pdf, font);
            if (fontPdf) pdf.setFont(fontPdf, 'normal');
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(W * 2); canvas.height = Math.ceil(H * 2);
            const ctx = canvas.getContext('2d');
            for (let n = 0; n < totale; n++) {
                if (n) pdf.addPage();
                const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="' + n*W + ' 0 ' + W + ' ' + H + '"><foreignObject width="' + (totale*W) + '" height="' + H + '">' + markup + '</foreignObject></svg>';
                const immagine = new Image();
                immagine.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
                await immagine.decode();
                ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
                ctx.drawImage(immagine,0,0,canvas.width,canvas.height);
                pdf.addImage(canvas, 'PNG', m.left*PT, m.top*PT, W*PT, H*PT, undefined, 'FAST');
                for (const r of testo.get(n) || []) {
                    pdf.setFontSize(r.corpo*PT);
                    pdf.text(r.testo, (m.left + r.x)*PT, (m.top + r.y + r.corpo*.83)*PT, {renderingMode:'invisible'});
                }
                pdf.setFontSize(9); pdf.setTextColor(100,116,139);
                for (const [pos, align, x] of [['bottom-left','left',m.left],['bottom-right','right',larghezza-m.right]]) {
                    const testo = testoPiede(piedi.get(pos), n+1, totale);
                    if (testo) pdf.text(testo, x*PT, (altezza-m.bottom/2)*PT, {align, renderingMode:'fill'});
                }
            }
            canvas.width = canvas.height = 0;
            return new Uint8Array(pdf.output('arraybuffer'));
        } finally { frame.remove(); }
    }
    window.MappAIHtmlPdf = {prepara, genera};
})();
