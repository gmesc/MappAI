/* Riceve solo i progetti visibili per la classe e la materia scelte in INSEGNA. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.MappAICatalogoCartoncini = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    async function leggi(progetti, { api, files, editor, cartoncini, setLocali }) {
        const quiz = [];
        let errori = 0;
        for (const p of progetti) {
            const sets = [...setLocali(p)];
            if (p.v?.fullPath) {
                const vaultPath = p.v.fullPath;
                try {
                    const elenco = await api.vaultMaterialsList({ vaultPath });
                    if (!elenco.ok) throw Error();
                    for (const f of elenco.files.filter(f => /\.json$/i.test(f.name))) {
                        try {
                            const dato = await api.readVaultFile({ vaultPath, relPath: f.relPath });
                            if (!dato.ok) throw Error();
                            const bytes = Uint8Array.from(atob(dato.base64), c => c.charCodeAt(0));
                            sets.push(JSON.parse(new TextDecoder().decode(bytes)));
                        } catch { errori++; }
                    }
                } catch { errori++; }
            }
            for (const set of files.setsDelVault(sets, p.v?.rootNodeLabel || p.nome)) {
                const domande = cartoncini.domandeDelSet(set, editor);
                if (domande.length) quiz.push({ progetto: p.nome, titolo: set.title || domande[0].testo, domande });
            }
        }
        return { quiz, errori };
    }
    return { leggi };
}));
