/* Orientamento del mazzo MappAI e raccolta locale di scelte multiple. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.Cartoncini = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';
    const lettere = 'ABCD';

    function opzioniValide(opzioni) {
        return Array.isArray(opzioni) && opzioni.length >= 1 && opzioni.length <= lettere.length &&
            [...opzioni].every(o => typeof o === 'string' && o.trim());
    }

    // Il mazzo ha sempre quattro lati. Solo le lettere presenti nella
    // domanda sono risposte. Il lettore libero resta disponibile su A–D.
    function lettereDisponibili(domanda) {
        return Array.from(lettere.slice(0, domanda?.opzioni?.length ?? lettere.length));
    }

    function leggi(marker) {
        if (!Number.isInteger(marker.id) || marker.id < 0 || marker.id >= 30 ||
            marker.hammingDistance > 1 || marker.corners.length !== 4) return null;
        // js-aruco2 restituisce gli angoli in ordine canonico TL, TR, BR, BL
        // anche dopo la rotazione. A, B, C e D sono i quattro lati in quell'ordine.
        const punti = marker.corners;
        const lati = punti.map((p, i) => ({
            x: (p.x + punti[(i + 1) % 4].x) / 2, y: (p.y + punti[(i + 1) % 4].y) / 2
        }));
        const alto = lati.reduce((m, p, i) => p.y < lati[m].y ? i : m, 0);
        const opposto = lati[(alto + 2) % 4];
        const verticale = opposto.y - lati[alto].y;
        // Intorno alla diagonale i due gesti sono indistinguibili.
        if (!(verticale > 0 && Math.abs(opposto.x - lati[alto].x) < verticale * 0.7)) return null;
        return { scheda: marker.id + 1, lettera: lettere[alto] };
    }

    class Sondaggio {
        constructor(giri = [], domanda) {
            this.lettere = lettereDisponibili(domanda);
            this.giri = giri.map(g => new Map([...g].filter(([, l]) => this.lettere.includes(l))));
            this.schedeConRisposta = domanda?.modalita === 'quiz' ? new Set(this.giri.flatMap(g => [...g.keys()])) : null;
            this.aperto = false;
            this.candidati = new Map();
        }
        apri() {
            if (this.aperto) return;
            this.giri.push(new Map());
            this.candidati.clear();
            this.aperto = true;
        }
        chiudi() {
            this.aperto = false;
            this.candidati.clear();
        }
        assegnateLette(schede) {
            // Nel quiz un giro di recupero può leggere solo le schede ancora mancanti.
            // Nel sondaggio ogni giro raccoglie una nuova scelta.
            const lette = this.schedeConRisposta ?? this.giri.at(-1);
            const assegnate = schede.filter(Number.isInteger);
            return assegnate.length > 0 && assegnate.every(n => lette?.has(n));
        }
        salvaGiri() { return this.giri.map(g => [...g]); }
        osserva(markers, ora) {
            if (!this.aperto) return false;
            const giro = this.giri.at(-1);
            const viste = new Map();
            for (const marker of markers) {
                const lettura = leggi(marker);
                if (!lettura) continue;
                const { scheda, lettera } = lettura;
                viste.set(scheda, viste.has(scheda) ? null : lettera);
            }
            const prossimi = new Map();
            let cambiato = false;
            for (const [scheda, lettera] of viste) {
                if (!this.lettere.includes(lettera) || giro.has(scheda) || this.schedeConRisposta?.has(scheda)) continue;
                let candidato = this.candidati.get(scheda);
                if (!candidato || candidato.lettera !== lettera || ora - candidato.ultimo > 650) {
                    candidato = { lettera, dal: ora, fotogrammi: 0 };
                }
                candidato.fotogrammi++;
                candidato.ultimo = ora;
                if (candidato.fotogrammi >= 3 && ora - candidato.dal >= 160) {
                    giro.set(scheda, lettera);
                    this.schedeConRisposta?.add(scheda);
                    cambiato = true;
                } else prossimi.set(scheda, candidato);
            }
            this.candidati = prossimi;
            return cambiato;
        }
        risultati() {
            const scelte = new Map();
            for (const giro of this.giri) {
                for (const [scheda, lettera] of giro) {
                    if (!scelte.has(scheda)) scelte.set(scheda, new Set());
                    scelte.get(scheda).add(lettera);
                }
            }
            const totali = Object.fromEntries(this.lettere.map(l => [l, 0]));
            for (const scelteScheda of scelte.values()) {
                for (const lettera of scelteScheda) totali[lettera]++;
            }
            return { scelte, totali };
        }
    }
    function domandeDelSet(set, editor) {
        if (!set || set.cartonciniAttivi === false || !Array.isArray(set.items) || editor.kindOfSet(set) !== 'quiz') return [];
        return set.items.flatMap(item => {
            const q = editor.normItem(item);
            if (!q.question.trim() || !opzioniValide(q.options)) return [];
            // Il lettore storico si ferma alla prima casella vuota. I campi
            // finali vuoti vanno bene, un buco non deve cambiare le lettere.
            if (!Array.isArray(item.options)) {
                for (let n = q.options.length + 1; n <= 6; n++) {
                    if (String(item['a' + n] ?? '').trim()) return [];
                }
            }
            const modalita = editor.modalitaCartoncini(q);
            const d = { testo: q.question, opzioni: q.options, modalita };
            if (modalita === 'sondaggio') {
                // Non trasformare una chiave errata in un sondaggio implicito.
                const chiave = String(item.correct ?? '').trim() ||
                    (item.correctIndex != null && item.correctIndex !== -1);
                if (chiave && item.modalitaCartoncini !== 'sondaggio') return [];
                return [d];
            }
            if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex >= q.options.length) return [];
            return [{ ...d, soluzione: lettere[q.correctIndex] }];
        });
    }
    function rispostaIndividuale(domanda, scelte) {
        const disponibili = lettereDisponibili(domanda);
        const risposte = [...(scelte || [])].filter(l => disponibili.includes(l)).sort();
        if (domanda.modalita === 'quiz') {
            return { risposte, punti: risposte.length ? Number(risposte[0] === domanda.soluzione) : null };
        }
        return { risposte };
    }
    function riepilogo(raccolta, indice) {
        const { quiz, stato } = raccolta;
        const { scelte, totali } = new Sondaggio(stato.giri[indice], quiz.domande[indice]).risultati();
        const riga = (nome, scheda) => {
            const r = rispostaIndividuale(quiz.domande[indice], scelte.get(scheda));
            return { nome, scheda, ...r, risposte: r.risposte.join(' · ') };
        };
        const righe = quiz.allievi.map((nome, i) => riga(nome, stato.schede[i]));
        for (const n of [...scelte.keys()].sort((a,b) => a-b)) {
            if (!stato.schede.includes(n)) righe.push(riga(null, n));
        }
        return { righe, totali, partecipanti: scelte.size };
    }
    return { Sondaggio, leggi, lettere, lettereDisponibili, opzioniValide, domandeDelSet, rispostaIndividuale, riepilogo };
}));
