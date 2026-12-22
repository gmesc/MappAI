/* Il nome e la copia del PDF appartengono al dispositivo dell’allievo. La
   scheda individuale arriva dal server con i consueti controlli d’accesso. */
(function () {
    'use strict';
    const nomi = window.MappAINomePdf;
    const scriptCaricati = new Map();
    function carica(file) {
        if (!scriptCaricati.has(file)) scriptCaricati.set(file, new Promise((ok, ko) => {
            const s = document.createElement('script');
            s.src = '/public/js/' + file;
            s.onload = ok;
            s.onerror = () => { scriptCaricati.delete(file); ko(new Error('Il motore PDF non è raggiungibile sulla rete della classe.')); };
            document.head.append(s);
        }));
        return scriptCaricati.get(file);
    }
    function nomeCopia(modo, proposto) {
        return modo === 'scarica' ? nomi.componi(proposto) : nomi.scegli(proposto);
    }
    function collega(link, nome, etichetta = link) {
        const url = new URL(link.href);
        url.searchParams.set('inline', '1');
        const bottone = document.createElement('button');
        bottone.type = 'button'; bottone.id = link.id; bottone.className = link.className;
        bottone.append(...link.childNodes);
        link.replaceWith(bottone);
        nomi.collega(bottone, async modo => {
            const scelto = await nomeCopia(modo, nome);
            if (!scelto) return;
            // Lo stream rimane nel gestore download del browser, anche per
            // materiali grandi. Inline lascia il nome alla copia locale.
            const copia = document.createElement('a');
            copia.href = url.href; copia.download = scelto;
            document.body.append(copia); copia.click(); copia.remove();
        }, etichetta === link ? bottone : etichetta);
        return bottone;
    }
    async function scheda(modo, {token, identita, deviceId, font, ripiego}) {
        const q = new URLSearchParams({s:token, deviceId});
        if (identita.nick) q.set('nick', identita.nick);
        else { q.set('emojiKey', identita.emojiKey); q.set('num', identita.num); }
        try {
            let r, html;
            try { r = await fetch('/api/my-sheet?' + q, {cache:'no-store'}); }
            catch (err) { if (!ripiego) throw err; html = await ripiego(); }
            if (r) html = await r.text();
            const doc = new DOMParser().parseFromString(html, 'text/html');
            if (r && !r.ok) throw new Error(doc.querySelector('p')?.textContent || 'Scheda non disponibile.');
            const nome = await nomeCopia(modo, doc.title + '.pdf');
            if (!nome) return;
            const f = window.MappAIFontCore.font(font || 'space-mono');
            await Promise.all([carica('jspdf.umd.min.js'), carica('mappai-html-pdf.js'), carica(f.modulo)]);
            const bytes = await window.MappAIHtmlPdf.genera(html, {nome:doc.title, font:f.id,
                registraFont(pdf) {
                    const m = window[f.globale];
                    return m?.registerInto(pdf) ? m.fontName : null;
                }});
            await nomi.scarica(nome, bytes);
        } catch (errore) {
            let avviso = document.getElementById('live-pdf-errore');
            if (!avviso) {
                avviso = document.createElement('p'); avviso.id = 'live-pdf-errore'; avviso.setAttribute('role','alert');
                (document.querySelector('#done, .sc-fine') || document.body).append(avviso);
            }
            avviso.textContent = errore.message;
        }
    }
    window.MappAILivePdf = {collega, scheda};
})();
