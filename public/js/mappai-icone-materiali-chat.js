/* Formati visibili nelle due console per i progetti creati dalla chat. */
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./mappai-files-core'), require('./mappai-docedit-core'));
    } else {
        root.MappAIIconeMaterialiChat = factory(root.MappAIFilesCore, root.MappAIDocEdit);
    }
}(typeof window !== 'undefined' ? window : globalThis, function (files, editor) {
    'use strict';
    const simboli = {
        flashcards: 'gallery-vertical-end',
        mc: 'chat-scelta-multipla',
        tf: 'chat-vero-falso',
        open: 'file-question-mark',
        summary: 'scroll-text'
    };
    const etichette = new Map([
        ['flashcard', 'flashcards'], ['quiz mc', 'mc'], ['scelta multipla', 'mc'], ['multiple choice', 'mc'],
        ['quiz v/f', 'tf'], ['v/f', 'tf'], ['vero o falso', 'tf'], ['vero/falso', 'tf'], ['true/false', 'tf'],
        ['domande aperte', 'open'], ['aperte', 'open'], ['sintesi', 'summary'], ['sintesi con voce', 'summary']
    ]);
    function icona(formato) {
        return Object.hasOwn(simboli, formato) ? simboli[formato] : '';
    }
    function formatoTipo(tipo) {
        const etichetta = String(tipo || '').trim().toLowerCase();
        return icona(etichetta) ? etichetta : etichette.get(etichetta) || '';
    }
    function iconaProgetto(documenti) {
        const formati = new Set(Object.values(documenti || {}).map(doc => doc.formato));
        return formati.size === 1 && icona(formati.values().next().value) || 'folder';
    }

    function formatoFoglio(nome) {
        if (!/\.(?:html?|pdf)$/i.test(nome)) return '';
        if (/^Scheda-chat-[a-z0-9_-]+\.html$/i.test(nome) || /^Domande[- ]aperte\b/i.test(nome)) return 'open';
        if (/^Quiz-MC-/i.test(nome)) return 'mc';
        if (/^Quiz-VF-/i.test(nome)) return 'tf';
        if (/^Flashcard-/i.test(nome)) return 'flashcards';
        if (/^Sintesi\b/i.test(nome)) return 'summary';
        return '';
    }
    function formatoSet(set) {
        const formato = formatoTipo(set.type) || formatoTipo(set.quizType) || formatoTipo(set.mode);
        if (formato) return formato;
        if (set.mode !== 'quiz' || !Array.isArray(set.items) || !set.items.length) return '';
        return editor.isTrueFalse(set.items) ? 'tf' : 'mc';
    }
    async function leggiSet(api, vaultPath, relPath) {
        const contenuto = await api.readVaultFile({ vaultPath, relPath });
        if (!contenuto?.ok || typeof contenuto.base64 !== 'string') return null;
        const bytes = Uint8Array.from(atob(contenuto.base64), c => c.charCodeAt(0));
        const set = JSON.parse(new TextDecoder().decode(bytes));
        if (!set || typeof set !== 'object' || Array.isArray(set)) return null;
        return { id: set.id, _mappa: set._mappa, formato: formatoSet(set),
            titolo: typeof set.title === 'string' ? set.title : '' };
    }

    // La lista viene riletta ogni volta. Dei set immutati si conservano solo
    // identità, titolo e formato; le domande rimangono nella loro cartella.
    const cachePerApi = new WeakMap();
    async function leggiProgetto(api, vault) {
        const documenti = {};
        if (vault?.extractionMode !== 'materiali-chat') return { icona: '', documenti };
        if (!api?.vaultMaterialsList || !vault.fullPath) return { icona: 'folder', documenti };
        let lista;
        try { lista = await api.vaultMaterialsList({ vaultPath: vault.fullPath }); } catch (_) { /* non leggibile */ }
        if (!lista?.ok || !Array.isArray(lista.files)) return { icona: 'folder', documenti };
        if (!cachePerApi.has(api)) cachePerApi.set(api, new Map());
        const cartelle = cachePerApi.get(api);
        const precedente = cartelle.get(vault.fullPath);
        const attuale = new Map();
        const sets = [];
        for (const file of lista.files) {
            const nome = file?.name;
            if (typeof nome !== 'string' || /[/\\]/.test(nome)) continue;
            const relPath = 'Materiale Studio/' + nome;
            const formato = formatoFoglio(nome);
            if (formato) {
                documenti[relPath] = { formato };
                continue;
            }
            if (!/^(?:set-|.*_set_).*\.json$/i.test(nome)) continue;
            const vecchio = precedente?.get(relPath);
            const misurato = Number.isFinite(file.mtime) && Number.isFinite(file.size);
            let meta;
            if (misurato && vecchio?.mtime === file.mtime && vecchio.size === file.size) meta = vecchio.meta;
            else {
                try { meta = await leggiSet(api, vault.fullPath, relPath); } catch (_) { /* ritenta alla prossima lettura */ }
            }
            if (!meta) {
                documenti[relPath] = { formato: '' };
                continue;
            }
            if (misurato) attuale.set(relPath, { mtime: file.mtime, size: file.size, meta });
            sets.push({ ...meta, relPath });
        }
        cartelle.delete(vault.fullPath);
        cartelle.set(vault.fullPath, attuale);
        if (cartelle.size > 100) cartelle.delete(cartelle.keys().next().value);
        for (const set of files.setsDelVault(sets, vault.rootNodeLabel || vault.folderName)) {
            documenti[set.relPath] = { formato: set.formato, titolo: set.titolo };
        }
        return { icona: iconaProgetto(documenti), documenti };
    }
    return { icona, formatoTipo, iconaProgetto, leggiProgetto };
}));
