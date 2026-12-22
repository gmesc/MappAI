/*
 * mappai-docedit-core.js — modello dei DOCUMENTI EDITABILI (quiz, flashcard, sintesi)
 * -------------------------------------------------------------------------------
 * Core PURO (zero DOM, zero AI) dietro l'hub di elaborazione documenti di ELABORA.
 *
 * Principio non negoziabile: si edita la SORGENTE (items del set di studio, blocchi
 * della sintesi), mai l'HTML già stampato. I builder di stampa restano l'unica resa
 * → schermo, stampa, PDF, QR e vault non possono divergere.
 *
 * Contiene:
 *  - normalizzazione item quiz/flashcard (le forme storiche q/correct e front/back
 *    convivono nello stesso archivio: qui diventano una forma sola) e ritorno alla
 *    forma di storage senza perdere i campi non gestiti — né quelli del SET
 *    (angle, quantity, _pipeline…, in `applyToSet`) né i campi di SERVIZIO
 *    dell'item (`SERVICE_FIELDS`: la prova, il ramo, le chiavi della bozza);
 *  - operazioni di lista (aggiungi/elimina/sposta) immutabili;
 *  - modello a BLOCCHI della sintesi (h3/h4/p/li/blockquote): stessi tag del foglio
 *    stampato → il lettore TTS continua a trovare i suoi blocchi;
 *  - sanitizzazione dello stile inline (whitelist b/i/u/span[color]/sup/br): sono
 *    tag INLINE, non alterano il numero di blocchi (e quindi i cue dell'audio);
 *  - cronologia per l'annulla (stack con cap), slot colore del picker.
 *
 * UMD: window.MappAIDocEdit (browser) / module.exports (Node/test).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.MappAIDocEdit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // ── util ────────────────────────────────────────────────────────────────
    function _s(v) { return String(v == null ? '' : v); }
    function _trim(v) { return _s(v).trim(); }
    function _clone(o) { return JSON.parse(JSON.stringify(o)); }

    function escHtml(s) {
        return _s(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // ── 1. ITEM: forma unica ────────────────────────────────────────────────
    // In archivio convivono tre forme: generateDynamicQuiz produce {q, options,
    // correct(stringa o indice 1-based), explanation}; le flashcard {front, back};
    // i builder di stampa leggono {question, options, correctIndex}. Qui: una sola.

    /** Indice dell'opzione corretta a partire da `correct` (testo, numero 1-based o lettera). */
    function correctIndexOf(options, correct) {
        var opts = Array.isArray(options) ? options : [];
        var corr = _trim(correct).toLowerCase();
        for (var i = 0; i < opts.length; i++) {
            if (_trim(opts[i]).toLowerCase() === corr) return i;
        }
        var nn = /^\d+$/.test(corr) ? Number(corr) : -1;
        if (nn >= 1 && nn <= opts.length) return nn - 1;
        if (/^[a-f]$/.test(corr)) {
            var indice = corr.charCodeAt(0) - 97;
            if (indice < opts.length) return indice;
        }
        return -1;
    }

    /** Opzioni scritte come campi separati a1/a2/a3… (quiz per nodo, dungeon). */
    function _optsFromAn(it) {
        var out = [];
        for (var i = 1; i <= 6; i++) {
            var v = it['a' + i];
            if (v == null || _trim(v) === '') break;
            out.push(_s(v));
        }
        return out;
    }

    /** 'aN' se il set scrive le opzioni come a1/a2/a3, 'options' se usa un array. */
    function shapeOfItems(items) {
        var arr = Array.isArray(items) ? items : [];
        for (var i = 0; i < arr.length; i++) {
            var it = arr[i] || {};
            if (Array.isArray(it.options) && it.options.length) return 'options';
            if (it.a1 != null) return 'aN';
        }
        return 'options';
    }

    /* I campi di SERVIZIO di un item: non sono la domanda, ma dicono DA DOVE
       viene e A CHE COSA appartiene. `normItem` ricostruisce l'item invece di
       conservarlo, quindi senza questa lista un giro nell'editor li cancellava
       tutti — e con loro la prova (invariante 22: l'identificatore è un dato del
       prodotto, non uno scarto di generazione).

       ⚠️ La whitelist è ESPLICITA, e va tenuta tale. L'alternativa comoda
       («copia tutto ciò che non conosco») porterebbe dentro `q`, `front`, `a1`…
       cioè proprio le forme storiche che `normItem` esiste per unificare: la
       stessa domanda avrebbe due verità nello stesso oggetto, e la prossima
       correzione ne aggiornerebbe una sola.

       È una costante SOLA, letta da `normItem` e da `denormItem` (invariante 6):
       un campo aggiunto di qua e dimenticato di là sopravvive all'apertura del
       documento e muore al salvataggio, che è il modo peggiore di perderlo. */
    var SERVICE_FIELDS = [
        'modalitaCartoncini', // scelta del docente per la singola domanda, usata dallo scanner
        'evidenzaId',   // la PROVA: l'id dell'evidenza che rende vera la risposta (si verifica per uguaglianza)
        'prove',        // la prova delle domande APERTE: fino a due id (nascono dal materiale di due rami)
        'evidenza',     // la prova nella forma di ieri (frase copiata, o {page…}): i set nati prima del 21/9 portano questa
        'ramo',         // la macro-area da cui la domanda viene: le attività di studio raggruppano per ramo
        'id',           // identità dell'item nell'archivio
        'chatItemId',   // identità indipendente dalla posizione nel Banco della chat
        'kind',         // genere dell'item (quiz, nodesheet, causal…)
        'draftKey',     // chiave della bozza in manifest.review.drafts
        'step'          // passo della pipeline (B/C/D/E) da cui l'item viene
        /* `id` + `kind` + `draftKey` + `step` sono le chiavi con cui la revisione
           (mappai-review-context.js) risale dalla domanda alla bozza che l'ha
           prodotta: ne basta una mancante e il legame si spezza. */
    ];

    /**
     * Ricopia sull'oggetto di destinazione i soli campi di servizio PRESENTI.
     * Un campo assente non compare: questi oggetti finiscono in JSON sul disco,
     * e una chiave a `undefined` non è un dato — è rumore che il prossimo
     * lettore deve imparare a ignorare.
     * Il valore non si normalizza (niente `_s()`): `evidenza` può essere una
     * frase, ma anche un oggetto `{page}` o un elenco di passaggi. Se è una
     * struttura se ne copia una PROPRIA — il documento editabile non deve
     * condividere memoria con il set d'origine, che qui è immutabile.
     */
    function _copyFields(src, dst, lista) {
        for (var i = 0; i < lista.length; i++) {
            var k = lista[i];
            if (!src || !Object.prototype.hasOwnProperty.call(src, k)) continue;
            var v = src[k];
            if (v === undefined) continue;
            dst[k] = (v !== null && typeof v === 'object') ? _clone(v) : v;
        }
        return dst;
    }
    function _copyService(src, dst) {
        _copyFields(src, dst, SERVICE_FIELDS);
        if (dst.chatItemId && src.angle) dst.angle = src.angle;
        return dst;
    }

    /* I campi delle sole domande APERTE che la pipeline scrive e che l'editor
       deve lasciar passare (0050, 22/10/26): li legge solo `normOpenItem`.
       `criteri` e `criteria` sono lo stesso dato con due nomi — il disco li
       porta tutti e due (le bozze scrivono `criteri`, la revisione `criteria`)
       e i lettori non sono d'accordo su quale guardare: si ricopia ciò che c'è,
       unificarli sarebbe un cambio di modello con lettori copiati nel reader. */
    var OPEN_FIELDS = ['criteri', 'criteria', 'angle'];

    /** Un item qualsiasi (quiz o flashcard, forma storica o già stampabile) → forma unica. */
    function normItem(it) {
        it = it || {};
        var opts = Array.isArray(it.options) ? it.options.map(_s) : _optsFromAn(it);
        var ci = (Number.isInteger(it.correctIndex) && it.correctIndex >= 0 && it.correctIndex < opts.length)
            ? it.correctIndex
            : correctIndexOf(opts, it.correct);
        var answer = (ci >= 0 && opts[ci] != null)
            ? _s(opts[ci])
            : _s(it.answer != null ? it.answer : (it.back != null ? it.back : it.correct));
        /* I cinque campi della forma unica restano quelli, con questi valori e in
           quest'ordine: è il contratto che i builder di stampa e l'editor già
           usano. I campi di servizio si AGGIUNGONO in coda — un item che non ne
           porta nessuno esce identico a prima. */
        return _copyService(it, {
            question: _s(it.question || it.q || it.stem || it.front || ''),
            options: opts,
            correctIndex: ci,
            answer: answer,
            explanation: _s(it.explanation || '')
        });
    }

    function normItems(items) { return (Array.isArray(items) ? items : []).map(normItem); }

    function modalitaCartoncini(item) {
        if (item.modalitaCartoncini === 'quiz' || item.modalitaCartoncini === 'sondaggio') return item.modalitaCartoncini;
        return Number.isInteger(item.correctIndex) && item.correctIndex >= 0 && item.correctIndex < item.options.length ? 'quiz' : 'sondaggio';
    }

    function opzioniCartoncini(item) {
        return item.options.length >= 1 && item.options.length <= 4;
    }

    function isPoll(items) {
        return items.length > 0 && items.every(it => opzioniCartoncini(it) && modalitaCartoncini(it) === 'sondaggio');
    }

    /** 'flashcards' se il set è una serie di carte, altrimenti 'quiz'. */
    function kindOfSet(set) {
        set = set || {};
        var t = _trim(set.type).toLowerCase();
        if (set.mode === 'flashcard' || set.mode === 'flashcards' || /flashcard/.test(t)) return 'flashcards';
        return 'quiz';
    }

    /** Vero se tutte le domande sono Vero/Falso (2 opzioni, vero+falso/true+false). */
    function isTrueFalse(items) {
        var its = normItems(items);
        if (!its.length) return false;
        return its.every(function (it) {
            if (it.options.length !== 2) return false;
            var a = _trim(it.options[0]).toLowerCase(), b = _trim(it.options[1]).toLowerCase();
            var set = [a, b].sort().join('|');
            return set === 'falso|vero' || set === 'false|true';
        });
    }

    /** Set di studio (archivio) → documento editabile. */
    function docFromSet(set) {
        set = set || {};
        var kind = kindOfSet(set);
        var items = normItems(set.items);
        return {
            id: _s(set.id),
            kind: kind,
            title: _s(set.title || ''),
            type: _s(set.type || (kind === 'flashcards' ? 'Flashcard' : 'Quiz')),
            quizType: isTrueFalse(items) ? 'tf' : (kind === 'flashcards' ? 'flash' : 'mc'),
            // Forma di storage da rispettare al ritorno: i quiz per nodo/ramo usano
            // a1/a2/a3 + correct numerico e il player in-app legge QUELLI.
            shape: shapeOfItems(set.items),
            /* Il CARATTERE di questo documento (18/8/26). Sta nella SORGENTE,
               non nella resa: si sceglie una volta e lo ritrovi riaprendo, e
               finisce nel foglio stampato e nel PDF. '' = comanda la Cabina. */
            font: _s(set.font || ''),
            ...(typeof set.cartonciniAttivi === 'boolean' ? {cartonciniAttivi:set.cartonciniAttivi} : {}),
            ...(kind === 'quiz' ? {
                stampaNascondiRisposte: set.stampaNascondiRisposte !== false,
                stampaNascondiSoluzioni: set.stampaNascondiSoluzioni !== false
            } : {}),
            items: items,
            rev: 0
        };
    }

    /**
     * Item in forma unica → forma di STORAGE (kind + shape del set d'origine).
     *
     * ⚠️ I campi di servizio si rimettono in TUTTI E TRE i rami, e si prendono
     * da `n` — cioè dall'unico cancello, `normItem` — non dall'item grezzo: due
     * letture della stessa whitelist divergono al primo campo aggiunto.
     * Il ramo dimenticato non dà errore: dà un documento che si apre con la sua
     * prova e la perde salvando, ed è il difetto del 21/9.
     */
    function denormItem(it, kind, shape) {
        var n = normItem(it);
        if (kind === 'flashcards') {
            return _copyService(n, { front: n.question, back: n.answer, explanation: n.explanation });
        }
        if (shape === 'aN') {
            var senzaSoluzione = opzioniCartoncini(n) ? '' : 1;
            var out2 = { q: n.question, correct: n.correctIndex >= 0 ? n.correctIndex + 1 : senzaSoluzione };
            n.options.slice(0, 6).forEach(function (o, i) { out2['a' + (i + 1)] = o; });
            if (n.explanation) out2.explanation = n.explanation;
            return _copyService(n, out2);
        }
        var out = { q: n.question, options: n.options.slice(), explanation: n.explanation };
        out.correct = (n.correctIndex >= 0 && n.options[n.correctIndex] != null) ? n.options[n.correctIndex] : n.answer;
        return _copyService(n, out);
    }

    /**
     * Riporta il documento editato nel set di studio, PRESERVANDO i campi non
     * gestiti (angle, quantity, date, _pipeline…) e soprattutto lo stesso `id`:
     * l'archivio si aggiorna, non si duplica.
     */
    function applyToSet(set, doc) {
        var out = _clone(set || {});
        var kind = (doc && doc.kind) || kindOfSet(out);
        var shape = (doc && doc.shape) || shapeOfItems(out.items);
        out.items = ((doc && doc.items) || []).map(function (it) { return denormItem(it, kind, shape); });
        if (doc && doc.title) out.title = doc.title;
        /* Anche quando è '': se il docente TOGLIE il carattere del documento
           per tornare a quello dell'app, la scelta va scritta — altrimenti
           resterebbe quella di prima e sembrerebbe che il comando non funzioni. */
        if (doc && 'font' in doc) out.font = _s(doc.font);
        if (doc && 'cartonciniAttivi' in doc) {
            if (typeof doc.cartonciniAttivi === 'boolean') out.cartonciniAttivi = doc.cartonciniAttivi;
            else delete out.cartonciniAttivi;
        }
        if (kind === 'quiz') {
            if (typeof doc?.stampaNascondiRisposte === 'boolean') out.stampaNascondiRisposte = doc.stampaNascondiRisposte;
            if (typeof doc?.stampaNascondiSoluzioni === 'boolean') out.stampaNascondiSoluzioni = doc.stampaNascondiSoluzioni;
        }
        out.editedAt = (doc && doc.editedAt) || null;
        return out;
    }

    /**
     * Toglie i richiami di citazione — `<sup>[1]</sup>` — dal corpo di una
     * sintesi. Serve quando il docente spegne il blocco delle Note: senza,
     * resterebbero nel testo i numerini puntati a niente, ed è il difetto che
     * quella spunta introdurrebbe se nessuno lo guardasse.
     *
     * ⚠️ Si applica alla RESA, mai alla sorgente: riaccendendo le Note i
     * richiami devono tornare esattamente dov'erano.
     *
     * ⚠️ Il modello chiede le PARENTESI QUADRE apposta: un `<sup>` senza è
     * un'altra cosa — un esponente (m<sup>2</sup>, x<sup>3</sup>), che in una
     * sintesi di scienze c'è eccome e non va toccato.
     */
    function togliRichiamiCitazione(html) {
        return _s(html).replace(/<sup[^>]*>\s*\[\d+\]\s*<\/sup>/gi, '');
    }

    // ── 2. operazioni di lista (immutabili) ─────────────────────────────────
    function blankItem(kind, nOptions) {
        if (kind === 'flashcards') return { question: '', options: [], correctIndex: -1, answer: '', explanation: '' };
        var n = (typeof nOptions === 'number' && nOptions > 0) ? nOptions : 3;
        var opts = []; for (var i = 0; i < n; i++) opts.push('');
        return { question: '', options: opts, correctIndex: 0, answer: '', explanation: '' };
    }

    /* 0050: una domanda aperta scritta dal docente nasce con un id SUO,
       `<id del foglio>-a<k>` (k il più piccolo libero, da 1): mai la forma
       `<id>-<numero>` della generazione o del ripiego posizionale, così non
       coincide con quella di un'altra domanda; deterministico, senza orologio;
       il prefisso dice che l'ha scritta il docente e il rapporto del controllo
       non la conosce. Senza id del foglio l'item resta senza id, come oggi. */
    function _idAggiunto(doc, item) {
        var base = doc && doc.id ? _s(doc.id) : '';
        if (!base) return item;
        var presi = {};
        ((doc && doc.items) || []).forEach(function (x) { if (x && x.id != null) presi[_s(x.id)] = 1; });
        var k = 1;
        while (presi[base + '-a' + k]) k++;
        item.id = base + '-a' + k;
        return item;
    }
    /** Nuovo item coerente col documento (V/F → opzioni Vero/Falso, MC → tante opzioni quanto le altre). */
    function blankItemFor(doc) {
        var kind = (doc && doc.kind) || 'quiz';
        /* una domanda aperta nuova NON è un quiz vuoto: ha traccia, righe e
           aree, e senza questa riga «aggiungi domanda» ne creerebbe una con
           tre opzioni da riempire */
        if (kind === 'openq') return _idAggiunto(doc, blankOpenItem());
        if (kind === 'flashcards') return blankItem('flashcards');
        if (doc && doc.quizType === 'tf') {
            return { question: '', options: ['Vero', 'Falso'], correctIndex: 0, answer: 'Vero', explanation: '' };
        }
        var items = (doc && doc.items) || [];
        var n = items.length ? (items[items.length - 1].options || []).length : 3;
        return blankItem('quiz', n || 3);
    }

    var chatIdPattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
    function validChatItemId(id) { return typeof id === 'string' && chatIdPattern.test(id); }
    function newChatItemId() { return 'item-' + globalThis.crypto.randomUUID(); }

    // Una copia senza storia nasce con un ID nuovo. Se arriva una lista già
    // ambigua, nessuna delle due copie eredita la decisione dell'originale.
    function withChatItemIds(items) {
        var counts = new Map();
        items.forEach(function (it) { counts.set(it.chatItemId, (counts.get(it.chatItemId) || 0) + 1); });
        return items.map(function (it) {
            if (validChatItemId(it.chatItemId) && counts.get(it.chatItemId) === 1) return it;
            return Object.assign({}, it, { chatItemId: newChatItemId() });
        });
    }

    function insertAt(items, index, item) {
        var arr = (items || []).slice();
        var i = Math.max(0, Math.min(arr.length, index == null ? arr.length : index));
        if (item && arr.some(function (it) { return it && validChatItemId(it.chatItemId); }) &&
            (!validChatItemId(item.chatItemId) || arr.some(function (it) { return it && it.chatItemId === item.chatItemId; }))) {
            item = Object.assign({}, item, { chatItemId: newChatItemId() });
        }
        arr.splice(i, 0, item);
        return arr;
    }
    function removeAt(items, index) {
        var arr = (items || []).slice();
        if (index < 0 || index >= arr.length) return arr;
        arr.splice(index, 1);
        return arr;
    }
    function moveItem(items, from, to) {
        var arr = (items || []).slice();
        if (from < 0 || from >= arr.length) return arr;
        var t = Math.max(0, Math.min(arr.length - 1, to));
        var it = arr.splice(from, 1)[0];
        arr.splice(t, 0, it);
        return arr;
    }

    /**
     * Aggiorna un campo dell'item i-esimo mantenendo la coerenza:
     * cambiare il testo dell'opzione corretta aggiorna anche `answer`.
     * path: 'question' | 'explanation' | 'answer' | 'correctIndex' | 'option:<n>'
     */
    function setField(items, index, path, value) {
        var arr = (items || []).map(function (x) { return normItem(x); });
        if (index < 0 || index >= arr.length) return arr;
        var it = arr[index];
        var m = /^option:(\d+)$/.exec(_s(path));
        if (m) {
            var oi = parseInt(m[1], 10);
            if (oi >= 0 && oi < it.options.length) it.options[oi] = _s(value);
        } else if (path === 'modalitaCartoncini' && (value === 'quiz' || value === 'sondaggio')) {
            it.modalitaCartoncini = value;
        } else if (path === 'correctIndex') {
            var ci = parseInt(value, 10);
            it.correctIndex = (isNaN(ci) || ci < 0 || ci >= it.options.length) ? -1 : ci;
        } else if (path === 'question' || path === 'explanation' || path === 'answer') {
            it[path] = _s(value);
        }
        if (it.correctIndex >= 0 && it.options[it.correctIndex] != null) it.answer = it.options[it.correctIndex];
        arr[index] = it;
        return arr;
    }

    function addOption(items, index) {
        var arr = (items || []).map(normItem);
        if (index < 0 || index >= arr.length) return arr;
        if (arr[index].options.length >= 6) return arr;   // 6 = A…F, oltre il foglio non regge
        arr[index].options = arr[index].options.concat(['']);
        return arr;
    }
    function removeOption(items, index, oi) {
        var arr = (items || []).map(normItem);
        if (index < 0 || index >= arr.length) return arr;
        var it = arr[index];
        if (it.options.length <= 2 || oi < 0 || oi >= it.options.length) return arr;
        it.options = it.options.slice(0, oi).concat(it.options.slice(oi + 1));
        if (it.correctIndex === oi) it.correctIndex = 0;
        else if (it.correctIndex > oi) it.correctIndex -= 1;
        if (it.options[it.correctIndex] != null) it.answer = it.options[it.correctIndex];
        return arr;
    }

    /** Problemi che rendono il foglio inutilizzabile (mostrati, mai bloccanti). */
    function validateDoc(doc) {
        var out = [];
        var items = (doc && doc.items) || [];
        if (!items.length) out.push({ index: -1, code: 'empty', msg: 'Nessuna domanda nel documento.' });
        items.forEach(function (it, i) {
            var n = normItem(it);
            if (!_trim(n.question)) out.push({ index: i, code: 'no-question', msg: 'Domanda ' + (i + 1) + ': testo vuoto.' });
            if ((doc.kind || 'quiz') === 'flashcards') {
                if (!_trim(n.answer)) out.push({ index: i, code: 'no-answer', msg: 'Carta ' + (i + 1) + ': retro vuoto.' });
                return;
            }
            var perCartoncini = doc.cartonciniAttivi !== false && opzioniCartoncini(n);
            if (n.options.length < 2 && !perCartoncini) out.push({ index: i, code: 'few-options', msg: 'Domanda ' + (i + 1) + ': meno di 2 opzioni.' });
            if (n.options.some(function (o) { return !_trim(o); })) out.push({ index: i, code: 'blank-option', msg: 'Domanda ' + (i + 1) + ': un\'opzione è vuota.' });
            if (n.correctIndex < 0 && !(opzioniCartoncini(n) && n.modalitaCartoncini === 'sondaggio')) out.push({ index: i, code: 'no-correct', msg: 'Domanda ' + (i + 1) + ': nessuna risposta corretta segnata.' });
        });
        return out;
    }

    // ── 3. STILE INLINE: whitelist ──────────────────────────────────────────
    // Ammessi SOLO tag inline: non cambiano il numero di blocchi → i cue dell'audio
    // e la struttura del foglio restano validi. Nessun controllo di dimensione: la
    // taglia del testo dipende dal tag di blocco (h3/h4/p/li), non dall'inline.
    // 'font' non è ammesso in uscita: è quello che document.execCommand produce per
    // il colore quando styleWithCSS è spento → lo convertiamo in <span style="color:…">.
    var INLINE_OK = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', sup: 'sup', br: 'br', span: 'span', font: 'span' };

    function normColor(v) {
        var c = _trim(v).toLowerCase();
        var m = /^#([0-9a-f]{3})$/.exec(c);
        if (m) return '#' + m[1][0] + m[1][0] + m[1][1] + m[1][1] + m[1][2] + m[1][2];
        m = /^#([0-9a-f]{6})$/.exec(c);
        if (m) return '#' + m[1];
        m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(c);
        if (m) {
            var hex = [1, 2, 3].map(function (i) {
                var n = Math.max(0, Math.min(255, parseInt(m[i], 10)));
                return (n < 16 ? '0' : '') + n.toString(16);
            }).join('');
            return '#' + hex;
        }
        return null;
    }

    /**
     * Ripulisce l'HTML prodotto da un campo contenteditable: tiene grassetto,
     * corsivo, sottolineato, colore del font, citazioni <sup> e <br>; butta tutto
     * il resto conservandone il testo. I nodi di testo arrivano già escapati dal
     * browser: NON si ri-escapano (sarebbe doppia escape), si neutralizzano solo
     * i '<' orfani.
     */
    function sanitizeInline(html) {
        // Edit the original TeX, not the concatenated MathML presentation and
        // annotation. The synthesis renderer typesets it again on export.
        var src = _s(html).replace(/<math\b[^>]*>[\s\S]*?<\/math>/gi, function (math) {
            var annotation = /<annotation\b[^>]*encoding=["']application\/x-tex["'][^>]*>([\s\S]*?)<\/annotation>/i.exec(math);
            if (!annotation) return math;
            var delimiter = /^<math\b[^>]*display=["']block["']/i.test(math) ? '$$' : '$';
            return delimiter + annotation[1] + delimiter;
        });
        var out = '';
        var open = [];                    // stack dei tag realmente emessi
        // Tag SCARTATI ma ancora aperti nell'input: la loro chiusura va ingoiata,
        // altrimenti chiuderebbe per sbaglio il tag emesso più esterno (es. uno
        // <span> senza colore dentro uno <span> colorato tronca il colore).
        var dropped = 0;
        var re = /<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g;
        var last = 0, m;
        function text(chunk) { out += chunk.replace(/</g, '&lt;'); }
        while ((m = re.exec(src)) !== null) {
            text(src.slice(last, m.index));
            last = re.lastIndex;
            var raw = m[0], tag = m[1].toLowerCase(), attrs = m[2] || '';
            var closing = raw.charAt(1) === '/';
            var keep = INLINE_OK[tag];
            if (!keep) continue;                              // tag non ammesso → via, testo salvo
            if (keep === 'br') { if (!closing) out += '<br>'; continue; }
            if (closing) {
                // Chiusura di uno span/font che avevamo scartato (senza colore
                // valido): va ingoiata, non deve chiudere lo span colorato esterno.
                if (keep === 'span' && dropped > 0) { dropped--; continue; }
                var k = open.lastIndexOf(keep);
                if (k < 0) continue;                          // chiusura orfana
                for (var j = open.length - 1; j >= k; j--) out += '</' + open[j] + '>';
                open.length = k;
                continue;
            }
            if (keep === 'span') {
                var col = null;
                var sm = /style\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs);
                if (sm) {
                    var style = sm[2] != null ? sm[2] : (sm[3] || '');
                    var cm = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(style);
                    if (cm) col = normColor(cm[1]);
                }
                if (!col && tag === 'font') {
                    var fm = /color\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
                    if (fm) col = normColor(fm[2] != null ? fm[2] : (fm[3] != null ? fm[3] : fm[4]));
                }
                if (!col) { dropped++; continue; }            // span senza colore valido → inutile
                out += '<span style="color:' + col + '">';
                open.push('span');
                continue;
            }
            out += '<' + keep + '>';
            open.push(keep);
        }
        text(src.slice(last));
        for (var z = open.length - 1; z >= 0; z--) out += '</' + open[z] + '>';
        return out
            .replace(/<(b|i|u|sup|span)([^>]*)><\/\1>/g, '')          // coppie vuote
            // Il browser lascia un <br> "fantasma" in coda al blocco (e ne mette due
            // per un solo Invio): nel foglio stampato diventerebbero righe vuote.
            .replace(/(?:<br>\s*){2,}/g, '<br>')
            .replace(/(?:<br>\s*)+$/, '');
    }

    /** Testo semplice di un frammento inline (per TTS, ricerca, conteggi). */
    function plainText(html) {
        return _s(html)
            .replace(/<annotation\b[^>]*>[\s\S]*?<\/annotation>/gi, '')
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/&(nbsp|amp|lt|gt|quot);/g, function (_, entity) {
                return { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"' }[entity];
            })
            .replace(/\s+/g, ' ')
            .trim();
    }

    // ── 4. SINTESI: modello a blocchi ───────────────────────────────────────
    // Stessi tag del foglio stampato (h3/h4/p/li/blockquote) → il lettore TTS
    // continua a trovare i suoi blocchi e le citazioni <sup> restano al loro posto.
    var BLOCK_OK = { h3: 1, h4: 1, p: 1, li: 1, blockquote: 1 };

    // Trova la chiusura di un <div> tenendo conto dei div annidati.
    function _divEnd(src, from) {
        var re = /<\/?div\b[^>]*>/gi;
        re.lastIndex = from;
        var depth = 0, m;
        while ((m = re.exec(src)) !== null) {
            if (m[0].charAt(1) === '/') { depth--; if (depth === 0) return re.lastIndex; }
            else depth++;
        }
        return -1;
    }

    /**
     * HTML del corpo sintesi → [{tag, html}] in ORDINE DI DOCUMENTO.
     * I <div> di primo livello (citazioni numerate, box «catena dei perché»)
     * diventano blocchi `raw`: non si editano, ma restano dove sono. Senza questo
     * la sintesi «tutta la mappa» — che ha le citazioni DENTRO il corpo, sezione
     * per sezione — le perderebbe al primo salvataggio.
     */
    function blocksFromHtml(html) {
        var src = _s(html), out = [], i = 0;
        var reBlock = /^<(h3|h4|p|li|blockquote)\b[^>]*>/i;
        while (i < src.length) {
            var lt = src.indexOf('<', i);
            if (lt < 0) break;
            var rest = src.slice(lt, lt + 200);
            var mb = reBlock.exec(rest);
            if (mb) {
                var tag = mb[1].toLowerCase();
                var openEnd = lt + mb[0].length;
                var close = src.toLowerCase().indexOf('</' + tag + '>', openEnd);
                if (close < 0) { i = openEnd; continue; }
                var inner = sanitizeInline(src.slice(openEnd, close));
                if (plainText(inner)) {
                    var block = { tag: tag, html: inner };
                    var id = /\sdata-chat-item-id="([^"]+)"/.exec(mb[0]);
                    if (id && validChatItemId(id[1])) block.chatItemId = id[1];
                    out.push(block);
                }
                i = close + tag.length + 3;
                continue;
            }
            if (/^<div\b/i.test(rest)) {
                var end = _divEnd(src, lt);
                if (end < 0) { i = lt + 4; continue; }
                var rawHtml = src.slice(lt, end);
                if (plainText(rawHtml)) out.push({ tag: 'raw', html: rawHtml });
                i = end;
                continue;
            }
            i = lt + 1;
        }
        return out;
    }

    /** [{tag, html}] → HTML del corpo (li consecutivi raggruppati in un solo <ul>). */
    function blocksToHtml(blocks) {
        var arr = (blocks || []).filter(function (b) { return b && (BLOCK_OK[b.tag] || b.tag === 'raw'); });
        var out = '', inList = false;
        arr.forEach(function (b) {
            if (b.tag === 'raw') {                            // generato: verbatim, mai sanitizzato
                if (inList) { out += '</ul>'; inList = false; }
                // `data-ap-skip`: il materiale generato (citazioni, box) non va
                // letto ad alta voce. È il marcatore che i lettori — quello
                // in-app e quello dentro l'HTML esportato — saltano, così quel
                // che si sente è esattamente quel che si edita.
                // (idempotente: se il blocco è già marcato non lo si ri-avvolge,
                // altrimenti ogni round-trip HTML → blocchi → HTML anniderebbe
                // un div in più)
                var rawHtml = String(b.html || '');
                out += /^\s*<div[^>]*\bdata-ap-skip\b/i.test(rawHtml) ? rawHtml : '<div data-ap-skip>' + rawHtml + '</div>';
                return;
            }
            var inner = sanitizeInline(b.html);
            var idAttr = validChatItemId(b.chatItemId) ? ' data-chat-item-id="' + b.chatItemId + '"' : '';
            if (b.tag === 'li') {
                if (!inList) { out += '<ul>'; inList = true; }
                out += '<li' + idAttr + '>' + inner + '</li>';
                return;
            }
            if (inList) { out += '</ul>'; inList = false; }
            out += '<' + b.tag + idAttr + '>' + inner + '</' + b.tag + '>';
        });
        if (inList) out += '</ul>';
        return out;
    }

    function moveBlock(blocks, from, to) { return moveItem(blocks, from, to); }
    function removeBlock(blocks, i) { return removeAt(blocks, i); }
    function insertBlock(blocks, i, tag) { return insertAt(blocks, i, { tag: BLOCK_OK[tag] ? tag : 'p', html: '' }); }
    /**
     * Cambia il TIPO di un blocco tenendone il testo (titolo ↔ testo ↔ nota…).
     * Il materiale generato (`raw`) non si converte: il suo contenuto non è
     * prosa scritta dal docente e cambiargli tag lo darebbe in pasto al lettore
     * ad alta voce, che invece deve saltarlo.
     */
    function setBlockTag(blocks, i, tag) {
        var arr = (blocks || []).slice();
        if (i < 0 || i >= arr.length) return arr;
        var b = arr[i];
        if (!b || b.tag === 'raw' || !BLOCK_OK[tag] || b.tag === tag) return arr;
        arr[i] = Object.assign({}, b, { tag: tag });
        return arr;
    }

    /**
     * BLOCCHI LEGGIBILI — una definizione sola, valida ovunque.
     *
     * Prima ce n'erano quattro che non coincidevano (l'avviso dell'editor, il
     * generatore audio, il lettore in-app, il lettore dell'HTML esportato): il
     * risultato era che l'indice dei blocchi e quello dei cue potevano sfasarsi
     * e l'evidenziazione finiva sul paragrafo sbagliato. Qui la regola è: si
     * legge ad alta voce solo un blocco di testo VERO (h3/h4/p/li/blockquote)
     * scritto dall'utente; i blocchi `raw` (citazioni numerate, catena dei
     * perché) sono materiale generato e restano muti — nel documento HTML
     * portano `data-ap-skip`, che i lettori saltano.
     */
    function isReadableBlock(b) {
        return !!(b && b.tag !== 'raw' && BLOCK_OK[b.tag] && plainText(b.html).trim());
    }
    function readableBlocks(blocks) {
        return (blocks || []).filter(isReadableBlock);
    }
    /** Solo i testi, nell'ordine in cui verranno letti (base di confronto e di TTS). */
    function readableTexts(blocks) {
        return readableBlocks(blocks).map(function (b) { return plainText(b.html).trim(); });
    }
    /** Firma del parlato: due documenti con la stessa firma si leggono uguale. */
    function speechSignature(blocks) {
        return readableBlocks(blocks).map(function (b) {
            return b.tag + '' + plainText(b.html).trim();
        }).join('');
    }

    /**
     * L'audio della voce naturale è allineato ai BLOCCHI: se cambia il loro numero
     * (o il testo), i cue non corrispondono più. `true` = l'audio va rigenerato.
     * (La lettura a voce di sistema NON ha questo problema: legge il testo di
     * adesso, basta invalidarne la cache — vedi MappAITTS.invalidate.)
     */
    function audioStale(before, after) {
        return speechSignature(before) !== speechSignature(after);
    }

    // ── 5. cronologia (annulla) ─────────────────────────────────────────────
    /* 12/10/2026 (0087, lotto 10-editor, Giacomo: «un bottone doppio con le due icone
       UNDO/REDO»): la cronologia impara il «rifai». `undo(corrente)` mette da parte lo
       stato di adesso nella pila del rifai e restituisce il precedente; `redo(corrente)`
       fa il contrario; una modifica nuova (`push`) svuota il rifai, come ovunque.
       Senza argomento `undo()` fa quel che faceva (la barra del percorso di lettura lo
       chiama così): retrocompatibile. */
    function createHistory(cap) {
        var max = (typeof cap === 'number' && cap > 0) ? cap : 20;
        var stack = [], redoStack = [];
        return {
            push: function (state, label) {
                stack.push({ state: _clone(state), label: _s(label) });
                if (stack.length > max) stack.shift();
                redoStack.length = 0;
                return stack.length;
            },
            undo: function (current) {
                if (!stack.length) return null;
                var e = stack.pop();
                if (current !== undefined) { redoStack.push({ state: _clone(current), label: e.label }); if (redoStack.length > max) redoStack.shift(); }
                return e;
            },
            redo: function (current) {
                if (!redoStack.length) return null;
                var e = redoStack.pop();
                if (current !== undefined) { stack.push({ state: _clone(current), label: e.label }); if (stack.length > max) stack.shift(); }
                return e;
            },
            peekLabel: function () { return stack.length ? stack[stack.length - 1].label : ''; },
            canUndo: function () { return stack.length > 0; },
            canRedo: function () { return redoStack.length > 0; },
            size: function () { return stack.length; },
            clear: function () { stack.length = 0; redoStack.length = 0; }
        };
    }

    // ── 6. slot colore del picker ───────────────────────────────────────────
    var COLOR_SLOTS = 5;
    var DEFAULT_SLOTS = ['#1e293b', '#4f46e5', '#dc2626', '#059669', '#d97706'];

    /* ── DIMENSIONE DELL'ANTEPRIMA ────────────────────────────────────────
       Quanto è grande il foglio a schermo. Moltiplica l'ingrandimento
       automatico (quello che dipende dalla larghezza del pannello), non lo
       sostituisce: chi non tocca niente vede quel che vedeva prima (1).
       Sotto 1 si sta più larghi (si vedono più card per volta), sopra si legge
       meglio. NON tocca la stampa: la carta esce dai builder del PDF. */
    var ZOOM_STEPS = Array.from({ length: 15 }, function (_, i) { return (50 + i * 5) / 100; });
    /** Il gradino successivo/precedente, senza uscire dalla scala. */
    function stepZoom(cur, dir) {
        var i = ZOOM_STEPS.indexOf(nearestZoom(cur));
        var j = Math.min(ZOOM_STEPS.length - 1, Math.max(0, i + (dir < 0 ? -1 : 1)));
        return ZOOM_STEPS[j];
    }
    function zoomActivation(event, dir) {
        return dir === 0 ? event.type === 'dblclick' || (event.type === 'click' && !event.detail) : event.type === 'click';
    }

    /** Il gradino più vicino a un valore salvato anche da una versione precedente. */
    function nearestZoom(v) {
        var n = parseFloat(v);
        if (!isFinite(n)) return 1;
        return ZOOM_STEPS.reduce(function (best, s) {
            return Math.abs(s - n) < Math.abs(best - n) ? s : best;
        }, ZOOM_STEPS[0]);
    }

    /** Aggiunge un colore in testa agli slot (dedup, cap 5). Ritorna un nuovo array. */
    function pushColorSlot(slots, hex) {
        var c = normColor(hex);
        if (!c) return (slots || []).slice(0, COLOR_SLOTS);
        var arr = (slots || []).map(normColor).filter(Boolean).filter(function (x) { return x !== c; });
        return [c].concat(arr).slice(0, COLOR_SLOTS);
    }

    // ── 7. formati foglio flashcard ─────────────────────────────────────────
    // Stessa geometria dei fogli nodi (A4 landscape, tratteggio arancio di taglio).
    var FLASH_FMT = {
        '2x1': { cols: 2, rows: 1, perPage: 2 },
        '2x2': { cols: 2, rows: 2, perPage: 4 },
        '4x3': { cols: 4, rows: 3, perPage: 12 }
    };
    function flashFmt(v) { return FLASH_FMT[v] ? v : '2x2'; }
    /** Numero di pagine (fronte, o fronte+retro se `backside`). */
    function flashPages(nItems, fmt, backside) {
        var f = FLASH_FMT[flashFmt(fmt)];
        var sheets = Math.ceil((nItems || 0) / f.perPage);
        return backside ? sheets * 2 : sheets;
    }
    /**
     * Ordine delle carte sul RETRO: la stampa fronte/retro ribalta sul lato lungo,
     * quindi ogni riga va specchiata in orizzontale, altrimenti il retro finisce
     * sulla carta sbagliata. Ritorna gli indici (null = casella vuota).
     */
    function backsideOrder(pageItems, fmt) {
        var f = FLASH_FMT[flashFmt(fmt)];
        var out = [];
        for (var r = 0; r < f.rows; r++) {
            for (var c = f.cols - 1; c >= 0; c--) {
                var idx = r * f.cols + c;
                out.push(idx < pageItems ? idx : null);
            }
        }
        return out;
    }

    /* ══ DOMANDE APERTE — un modello a sé (11/8/26) ═══════════════════════════
       Non sono un quiz senza opzioni: sono un'altra cosa. Un item aperto ha la
       DOMANDA, la TRACCIA di correzione (che cosa deve contenere una risposta
       giusta — vive solo nel foglio del docente), le RIGHE su cui lo studente
       scrive, e le AREE della mappa che la domanda richiede: una, o due quando
       le collega.
       ⚠️ Perché funzioni PROPRIE e non `normItem`/`setField`: quelle normalizzano
       verso la forma del quiz (options, correctIndex, answer) e SCARTEREBBERO
       traccia, righe e aree in silenzio — un salvataggio e il documento tornerebbe
       un quiz vuoto. Il primo che riusa quelle qui perde tre campi senza un
       errore. */
    var OPEN_LINES_MIN = 3, OPEN_LINES_MAX = 12, OPEN_AREAS_MAX = 2;
    function _lines(v) {
        var n = parseInt(v, 10);
        if (isNaN(n)) return null;                 /* null = «decidi tu»: il foglio userà il suo default */
        return Math.max(OPEN_LINES_MIN, Math.min(OPEN_LINES_MAX, n));
    }
    function normOpenItem(x) {
        x = x || {};
        var aree = Array.isArray(x.areas) ? x.areas : (x.l1 ? [x.l1] : []);
        aree = aree.map(_s).filter(function (a) { return !!a; });
        /* doppioni via: «Clima + Clima» non è una domanda che collega due aree */
        var viste = {}, pulite = [];
        aree.forEach(function (a) {
            var k = a.toLowerCase();
            if (viste[k]) return;
            viste[k] = 1; pulite.push(a);
        });
        /* Il LIVELLO sopravvive alla correzione (13/8): lo dichiara chi genera
           ed è ciò che distingue una domanda d'avvio da una di ponte nel foglio
           soluzioni. Senza questa riga si perdeva al primo salvataggio
           dell'editor, e il foglio ristampato non lo diceva più.
           Due valori soli: tutto ciò che non è «base» è «ponte» — il caso
           prudente, che non promette un avvio che non c'è. */
        var liv = _s(x.livello || x.level).trim().toLowerCase();
        var out = {
            question: _s(x.question || x.domanda),
            guide: _s(x.guide || x.traccia || x.answer),
            lines: _lines(x.lines != null ? x.lines : x.righe),
            areas: pulite.slice(0, OPEN_AREAS_MAX),
            livello: liv === 'base' ? 'base' : 'ponte'
        };
        /* 0050 (22/10/26): fino a qui uscivano SOLO i cinque campi, e un giro
           nell'editor toglieva alle domande aperte id, prove, ramo, criteri e
           angolo — nelle attività di studio la traccia (cioè la soluzione)
           compariva prima della risposta, e sull'iPad il punteggio passava
           all'autovalutazione. I campi di servizio e quelli delle aperte
           passano SOLO se ci sono: un foglio di ieri esce identico a prima.
           `q` e `l1` restano fuori, sono forme storiche di question e ramo. */
        _copyService(x, out);
        return _copyFields(x, out, OPEN_FIELDS);
    }
    function normOpenItems(items) { return (items || []).map(normOpenItem); }
    /* Una domanda scritta a mano nasce di PONTE: è il livello prudente, e chi
       la scrive sa che cosa sta chiedendo meglio di qualunque default. */
    function blankOpenItem() { return { question: '', guide: '', lines: null, areas: [], livello: 'ponte' }; }
    /* path: question | guide | lines | area:<nome> (aggiunge o toglie l'area)
       opts.criteriDa (0050): la regola che divide la traccia in criteri —
       `criteriDaItem` di mappai-pipeline-core.js, passata come funzione (questo
       file si carica prima, e la regola resta una sola). Quando la TRACCIA cambia
       davvero, i criteri presenti si rifanno da lei: senza, il docente corregge la
       traccia e il foglio soluzioni continua a stampare i criteri vecchi (simulato
       il 27/9). Senza la funzione, o con un elenco vuoto, i criteri si tolgono e il
       foglio li ricava da solo. */
    function setOpenField(items, index, path, value, opts) {
        var arr = normOpenItems(items);
        if (index < 0 || index >= arr.length) return arr;
        var it = arr[index];
        var m = /^area:([\s\S]+)$/.exec(_s(path));
        if (m) {
            var nome = _s(m[1]);
            var k = nome.toLowerCase();
            var i = -1;
            it.areas.forEach(function (a, ai) { if (a.toLowerCase() === k) i = ai; });
            if (i >= 0) it.areas.splice(i, 1);
            else if (it.areas.length < OPEN_AREAS_MAX) it.areas.push(nome);
            /* oltre il tetto NON si sostituisce a sorpresa: chi ne vuole una
               terza deve togliere prima, e vedere che cosa sta togliendo */
        } else if (path === 'lines') {
            it.lines = _lines(value);
        } else if (path === 'livello') {
            /* due valori soli, come ovunque: quello che non è «base» è «ponte».
               Chi corregge una domanda ne cambia la natura — un avvio a cui si
               aggiunge un collegamento non è più un avvio — e il foglio delle
               tracce lo deve dire. */
            it.livello = _s(value).trim().toLowerCase() === 'base' ? 'base' : 'ponte';
        } else if (path === 'guide') {
            var nuova = _s(value);
            if (nuova !== it.guide) {
                var presenti = ['criteri', 'criteria'].filter(function (k) { return Object.prototype.hasOwnProperty.call(it, k); });
                if (presenti.length) {
                    var rifatti = (opts && typeof opts.criteriDa === 'function') ? opts.criteriDa({ guide: nuova }) : null;
                    presenti.forEach(function (k) {
                        if (Array.isArray(rifatti) && rifatti.length) it[k] = rifatti.slice();
                        else delete it[k];
                    });
                }
            }
            it.guide = nuova;
        } else if (path === 'question') {
            it[path] = _s(value);
        }
        arr[index] = it;
        return arr;
    }
    function validateOpenDoc(doc, opts) {
        var out = [];
        var items = normOpenItems(doc && doc.items);
        if (!items.length) out.push({ i: -1, msg: 'Il documento non ha domande.' });
        items.forEach(function (it, i) {
            if (!it.question) out.push({ i: i, msg: 'Domanda ' + (i + 1) + ': manca il testo della domanda.' });
            if (!it.guide) out.push({ i: i, msg: 'Domanda ' + (i + 1) + ': manca la traccia di correzione.' });
            if (!it.areas.length && !(opts && opts.senzaMappa)) out.push({ i: i, msg: 'Domanda ' + (i + 1) + ': nessuna macro-area indicata.' });
        });
        return out;
    }

    return {
        // domande aperte
        normOpenItem: normOpenItem, normOpenItems: normOpenItems, blankOpenItem: blankOpenItem,
        setOpenField: setOpenField, validateOpenDoc: validateOpenDoc,
        OPEN_LINES_MIN: OPEN_LINES_MIN, OPEN_LINES_MAX: OPEN_LINES_MAX, OPEN_AREAS_MAX: OPEN_AREAS_MAX,
        // item
        normItem: normItem, normItems: normItems, correctIndexOf: correctIndexOf, shapeOfItems: shapeOfItems,
        kindOfSet: kindOfSet, isTrueFalse: isTrueFalse, isPoll: isPoll, docFromSet: docFromSet, modalitaCartoncini: modalitaCartoncini,
        opzioniCartoncini: opzioniCartoncini,
        denormItem: denormItem, applyToSet: applyToSet, validateDoc: validateDoc,
        // liste
        blankItem: blankItem, blankItemFor: blankItemFor, insertAt: insertAt, removeAt: removeAt,
        moveItem: moveItem, withChatItemIds: withChatItemIds, setField: setField, addOption: addOption, removeOption: removeOption,
        // inline / blocchi
        sanitizeInline: sanitizeInline, plainText: plainText, togliRichiamiCitazione: togliRichiamiCitazione, normColor: normColor, escHtml: escHtml,
        blocksFromHtml: blocksFromHtml, blocksToHtml: blocksToHtml, moveBlock: moveBlock,
        removeBlock: removeBlock, insertBlock: insertBlock, setBlockTag: setBlockTag, audioStale: audioStale,
        isReadableBlock: isReadableBlock, readableBlocks: readableBlocks,
        readableTexts: readableTexts, speechSignature: speechSignature,
        // cronologia / colori / formati
        createHistory: createHistory, pushColorSlot: pushColorSlot,
        COLOR_SLOTS: COLOR_SLOTS, DEFAULT_SLOTS: DEFAULT_SLOTS,
        ZOOM_STEPS: ZOOM_STEPS, stepZoom: stepZoom, nearestZoom: nearestZoom, zoomActivation: zoomActivation,
        FLASH_FMT: FLASH_FMT, flashFmt: flashFmt, flashPages: flashPages, backsideOrder: backsideOrder
    };
});
