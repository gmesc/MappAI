'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { lettereDisponibili, opzioniValide } = require('./sondaggio.js');

function verificaQuiz(q) {
    const testo = s => typeof s === 'string' && s.trim().length > 0;
    if (![q?.classeId, q?.classe, q?.materia, q?.progetto, q?.titolo].every(testo) ||
        !Array.isArray(q.allievi) || !q.allievi.every(testo) ||
        !Array.isArray(q.domande) || !q.domande.length ||
        !q.domande.every(d => testo(d?.testo) && opzioniValide(d.opzioni) &&
            (d.modalita === 'quiz' ? lettereDisponibili(d).includes(d.soluzione) :
                (d.modalita === undefined || d.modalita === 'sondaggio') && d.soluzione === undefined))) {
        throw Error('Classe, materia o domande del quiz non valide.');
    }
}
function verificaStato(s, quiz) {
    const numero = n => Number.isInteger(n) && n >= 1 && n <= 30;
    if (!s || !Number.isInteger(s.indice) || !quiz.domande[s.indice] ||
        !Array.isArray(s.schede) || s.schede.length !== quiz.allievi.length ||
        !s.schede.every(n => n === null || numero(n)) ||
        new Set(s.schede.filter(numero)).size !== s.schede.filter(numero).length ||
        !Array.isArray(s.giri) || s.giri.length !== quiz.domande.length) throw Error('Stato della raccolta non valido.');
    for (const [i, domanda] of s.giri.entries()) {
        if (!Array.isArray(domanda)) throw Error('Giri non validi.');
        const disponibili = lettereDisponibili(quiz.domande[i]);
        for (const giro of domanda) {
            if (!Array.isArray(giro) || giro.length > 30 || !giro.every(c =>
                Array.isArray(c) && c.length === 2 && numero(c[0]) && disponibili.includes(c[1])) ||
                new Set(giro.map(c => c[0])).size !== giro.length) throw Error('Letture del cartoncino non valide.');
        }
        if (quiz.domande[i].modalita === 'quiz') {
            const schede = domanda.flat().map(([n]) => n);
            if (new Set(schede).size !== schede.length) throw Error('Il quiz accetta una sola risposta per cartoncino.');
        }
    }
}

// Una riga per somministrazione. Le domande, i testi delle opzioni e i nomi
// sono quelli del giorno del quiz, anche dopo una modifica in Cabina o ELABORA.
class Registro {
    constructor(cartella) { this.cartella = cartella; }
    conDatabase(fn) {
        fs.mkdirSync(this.cartella, { recursive: true });
        const db = new DatabaseSync(path.join(this.cartella, 'cartoncini.sqlite'));
        try {
            db.exec(`PRAGMA busy_timeout=1500;
                CREATE TABLE IF NOT EXISTS raccolte (
                    id TEXT PRIMARY KEY, data INTEGER NOT NULL, classeId TEXT NOT NULL, classe TEXT NOT NULL,
                    materia TEXT NOT NULL, progetto TEXT NOT NULL, titolo TEXT NOT NULL,
                    quiz TEXT NOT NULL, stato TEXT NOT NULL, versione INTEGER NOT NULL DEFAULT 0
                );`);
            return fn(db);
        } finally { db.close(); }
    }
    crea(q, schede = q.allievi?.map(() => null)) {
        verificaQuiz(q);
        const { classeId, classe, materia, progetto, titolo, domande, allievi } = q;
        const quiz = { classeId, classe, materia, progetto, titolo, domande, allievi };
        const stato = { indice: 0, giri: domande.map(() => []), schede };
        verificaStato(stato, quiz);
        const id = randomUUID(), data = Date.now();
        this.conDatabase(db => db.prepare('INSERT INTO raccolte (id,data,classeId,classe,materia,progetto,titolo,quiz,stato) VALUES (?,?,?,?,?,?,?,?,?)')
            .run(id,data,classeId,classe,materia,progetto,titolo,JSON.stringify(quiz),JSON.stringify(stato)));
        return { id, data, quiz, stato, versione: 0 };
    }
    elenco() {
        return this.conDatabase(db => db.prepare('SELECT id,data,classeId,classe,materia,progetto,titolo FROM raccolte ORDER BY data DESC, rowid DESC').all());
    }
    leggi(id) {
        const r = this.conDatabase(db => db.prepare('SELECT id,data,quiz,stato,versione FROM raccolte WHERE id=?').get(id));
        if (!r) throw Error('Raccolta non trovata.');
        return { ...r, quiz: JSON.parse(r.quiz), stato: JSON.parse(r.stato) };
    }
    salva(r, stato) {
        verificaStato(stato, r.quiz);
        const esito = this.conDatabase(db => db.prepare('UPDATE raccolte SET stato=?,versione=versione+1 WHERE id=? AND versione=?')
            .run(JSON.stringify(stato), r.id, r.versione));
        if (!esito.changes) throw Error('Un’altra finestra ha aggiornato questa raccolta. Riaprila dalla dashboard.');
        r.stato = stato;
        r.versione++;
    }
}
module.exports = { Registro };
