/*
 * costruzione-core.mjs — la verifica «per costruzione» (piano §2.2 punti 3-5), pura.
 * ------------------------------------------------------------------------------
 * Il modello cita la frase per numero, copia la chiave, propone i distrattori da ALTRE frasi;
 * il programma verifica per INCLUSIONE di stringa normalizzata (mai somiglianza): la chiave
 * dentro la frase citata, ogni distrattore dentro la sua frase e mai dentro quella della chiave.
 * La punteggiatura non conta (la normalizzazione la toglie tutta: `chiudiOpzioni` appende un
 * punto a ogni opzione). Un item che non passa NON entra: si conta col motivo, non si ripara.
 * Ciò che entra nell'item è RITAGLIATO dalla frase vera (`ritaglia`), mai il testo del modello.
 *
 * Quattro tipi di riga, a campi separati da « | » (il « | » è vietato nel testo; una riga
 * senza prefisso si ignora e si conta; numerazione, grassetto e puntini in testa si tolgono):
 *   D s3 | chiave copiata | s5:distrattore ; s7:distrattore | domanda        (scelta multipla per costruzione)
 *   T s3 | domanda | s5;s7;s9                                                («trova la frase che dimostra…»)
 *   C s3 | d1;d2;d3                                                          (completamento: il buco lo fa il programma)
 *   N s3 | 2 | s5:1;s7:3 | domanda                                           (scelta per numero: zero copie)
 * Questo file diventerà `public/js/mappai-costruzione-core.js` (UMD) nel packet della via B.
 */
import { A, PC, perNumero } from './unita.mjs';

export const MOTIVI = Object.freeze([
    'frase-sconosciuta', 'domanda-vuota', 'domanda-doppia', 'chiave-vuota', 'chiave-troppo-corta', 'chiave-non-nella-frase',
    'distrattore-mancante', 'distrattore-non-nella-sua-frase', 'distrattore-nella-frase-della-chiave', 'distrattore-uguale-alla-chiave',
    'distrattore-quasi-chiave', 'distrattore-doppio', 'distrattore-fuori-tema', 'distrattore-nel-testo', 'distrattore-troppo-lungo',
    'candidato-sconosciuto', 'riga-malformata'
]);
export const AVVISI = Object.freeze(['chiave-piu-lunga', 'chiave-con-le-parole-della-domanda', 'tema-non-misurabile']);

export const MIN_PAROLE_CHIAVE = 2, MAX_PAROLE_CHIAVE = 12, MIN_DISTRATTORI = 2, MAX_DISTRATTORI = 3, TEMA_TOP = 8, MIN_TEMA = 3;

/* Normalizzazione: minuscole, legature e forme di compatibilità sciolte (NFKC: «ﬁ» → «fi»),
   trattini morbidi via, tutto ciò che non è lettera o cifra diventa uno spazio. È il «_piatto»
   del G1 (mappai-judge-core.js:74) allargato alle lettere di ogni alfabeto. */
export function normalizza(t) {
    return String(t == null ? '' : t).toLowerCase().normalize('NFKC').replace(/­/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
export const parole = t => normalizza(t).split(' ').filter(Boolean);
/* Le parole «come si leggono»: separate da spazi, l'apostrofo non spezza (è questo il conto di
   «2-12 parole» della chiave, lo stesso che fa `candidati`). */
export const contaParole = t => String(t == null ? '' : t).trim().split(/\s+/).filter(Boolean).length;
export const include = (frase, pezzo) => {
    const p = normalizza(pezzo);
    return !!p && (' ' + normalizza(frase) + ' ').includes(' ' + p + ' ');
};
export const uguali = (a, b) => normalizza(a) === normalizza(b);
const senzaAccenti = t => normalizza(t).normalize('NFD').replace(/\p{M}/gu, '');
function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i].concat(new Array(n).fill(0)));
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
}
export const quasiUguali = (a, b) => { const x = senzaAccenti(a), y = senzaAccenti(b); return x === y || levenshtein(x, y) <= 1; };

/* Il pezzo come sta NELLA FRASE: mappa i token normalizzati agli offset dell'originale e ritaglia.
   Se non lo trova (non dovrebbe: si chiama dopo `include`) restituisce null. */
export function ritaglia(frase, pezzo) {
    const f = String(frase == null ? '' : frase), cerca = parole(pezzo);
    if (!cerca.length) return null;
    const token = [];
    for (const m of f.matchAll(/[\p{L}\p{N}]+(?:['’­][\p{L}\p{N}]+)*/gu)) {
        parole(m[0]).forEach(p => token.push({ p, a: m.index, b: m.index + m[0].length }));
    }
    for (let i = 0; i + cerca.length <= token.length; i++) {
        let ok = true;
        for (let k = 0; k < cerca.length; k++) if (token[i + k].p !== cerca[k]) { ok = false; break; }
        if (ok) return f.slice(token[i].a, token[i + cerca.length - 1].b);
    }
    return null;
}

/* ── le righe ────────────────────────────────────────────────────────────── */
const numeroFrase = s => { const m = /^[sS]?(\d+)\.?$/.exec(String(s || '').trim()); return m ? Number(m[1]) : null; };
const intero = s => { const n = Number(String(s || '').trim()); return Number.isInteger(n) ? n : null; };
const campi = riga => riga.slice(1).split('|').map(c => c.trim());
const PULIZIA_TESTA = /^(?:\d+[.)]\s*|[-*•]\s+|\*\*)/;

export function parseRighe(testo) {
    const righe = [];
    let ignorate = 0, ripulite = 0;
    String(testo || '').split(/\r?\n/).forEach(grezza => {
        let r = grezza.trim();
        if (!r) return;
        const pulita = r.replace(PULIZIA_TESTA, '').replace(/\*\*$/, '').trim();
        if (pulita !== r) { ripulite++; r = pulita; }
        const m = /^([DTCN])\s/.exec(r);
        if (!m) { ignorate++; return; }
        righe.push({ tipo: m[1], campi: campi(r), grezza });
    });
    return { righe, ignorate, ripulite };
}

/* I lettori di riga: da campi a proposta. Un campo mancante → riga-malformata (motivo), non eccezione.
   I distrattori si spezzano SOLO sui «;» seguiti da un numero di frase: un «;» copiato resta nel testo. */
const spezzaDistrattori = s => s.split(/;(?=\s*[sS]?\d+\s*:)/).map(x => x.trim()).filter(Boolean);
export function leggiD(c) {
    if (c.length < 4) return { motivi: ['riga-malformata'] };
    const distrattori = spezzaDistrattori(c[2]).map(x => {
        const i = x.indexOf(':');
        return i < 0 ? { frase: null, testo: x } : { frase: numeroFrase(x.slice(0, i)), testo: x.slice(i + 1).trim() };
    });
    return { frase: numeroFrase(c[0]), chiave: c[1], distrattori, domanda: c.slice(3).join(' | ').trim() };
}
export function leggiT(c) {
    if (c.length < 3) return { motivi: ['riga-malformata'] };
    return { frase: numeroFrase(c[0]), domanda: c[1], altre: c[2].split(';').map(x => numeroFrase(x)).filter(n => n != null) };
}
export function leggiC(c) {
    if (c.length < 2) return { motivi: ['riga-malformata'] };
    return { frase: numeroFrase(c[0]), distrattori: c[1].split(';').map(x => x.trim()).filter(Boolean) };
}
export function leggiN(c) {
    if (c.length < 4) return { motivi: ['riga-malformata'] };
    const distrattori = spezzaDistrattori(c[2]).map(x => {
        const i = x.indexOf(':');
        return i < 0 ? { frase: null, k: null } : { frase: numeroFrase(x.slice(0, i)), k: intero(x.slice(i + 1)) };
    });
    return { frase: numeroFrase(c[0]), k: intero(c[1]), distrattori, domanda: c.slice(3).join(' | ').trim() };
}

/* ── le parole vuote (articoli, preposizioni, pronomi, parole della domanda) ─────────────────── */
const STOP = new Set(('il lo la i gli le l un uno una di del dello della dei degli delle a al allo alla ai agli alle da dal dallo dalla dai dagli dalle ' +
    'in nel nello nella nei negli nelle su sul sullo sulla sui sugli sulle con per tra fra e ed o od ma che chi cui non si se ' +
    'questo questa questi queste quello quella quelli quelle essere avere stato stata stati state erano hanno anche perché quando mentre ' +
    'dove oppure ancora sempre molto tutto tutti tutte prima dopo durante contro verso senza sopra sotto ogni altro altri altre altra ' +
    'loro nostro nostra vostro vostra proprio propria quale quali come però quindi infatti inoltre cioè circa fino presso tramite grazie ' +
    'cosa quanto quanti sono era fu furono viene vengono venne vennero più meno già solo anche ne ci vi lui lei noi voi suo sua suoi sue').split(' '));
const BORDO = STOP;

/* ── «stesso tema»: le frasi che il BM25 ritorna per le parole PIENE della domanda (+ chiave) ──
   Con meno di MIN_TEMA frasi in tema il BM25 non dice niente: allora si giudica direttamente,
   una parola piena in comune fra la frase del distrattore e quella della chiave, con l'avviso
   `tema-non-misurabile`. */
export function paroleDiTema(testo) { return parole(testo).filter(w => !STOP.has(w) && (w.length >= 4 || /\d/.test(w))); }
export function frasiDelTema(unita, query, max) {
    const q = paroleDiTema(query).join(' ');
    if (!q) return { misurabile: false, frasi: new Set() };
    const hits = A.cercaBM25((unita || []).map(u => ({ text: u.text, page: u.n })), q, { max: Math.max(max || TEMA_TOP, Math.ceil((unita || []).length / 3)) });
    return hits.length >= MIN_TEMA ? { misurabile: true, frasi: new Set(hits.map(h => h.page)) } : { misurabile: false, frasi: new Set() };
}
/* col tema misurabile: fuori dalle frasi del BM25 → motivo; non misurabile: nessuna parola piena in
   comune con la frase della chiave → avviso `tema-non-misurabile` (si segnala, non si scarta) */
const inTema = (tema, frase, sua) => tema.misurabile ? tema.frasi.has(sua.n)
    : paroleDiTema(sua.text).some(w => paroleDiTema(frase.text).includes(w));

/* ── la verifica della scelta multipla per costruzione ───────────────────────────────────────── */
export function verificaMC(prop, unita) {
    const motivi = [], avvisi = [];
    if (prop.motivi) return { ok: false, motivi: prop.motivi.slice(), avvisi };
    const frase = perNumero(unita, prop.frase);
    if (!frase) motivi.push('frase-sconosciuta');
    if (!String(prop.domanda || '').trim()) motivi.push('domanda-vuota');
    const np = contaParole(prop.chiave), pc = parole(prop.chiave);
    if (!pc.length) motivi.push('chiave-vuota');
    else if (np < MIN_PAROLE_CHIAVE || np > MAX_PAROLE_CHIAVE) motivi.push('chiave-troppo-corta');
    if (frase && pc.length && !include(frase.text, prop.chiave)) motivi.push('chiave-non-nella-frase');
    const ds = Array.isArray(prop.distrattori) ? prop.distrattori : [];
    if (ds.length < MIN_DISTRATTORI || ds.length > MAX_DISTRATTORI) motivi.push('distrattore-mancante');
    const tema = frase ? frasiDelTema(unita, prop.domanda + ' ' + prop.chiave) : { misurabile: false, frasi: new Set() };
    let fuoriTemaNonMisurato = false;
    ds.forEach((d, i) => {
        const sua = perNumero(unita, d.frase);
        if (!sua || !include(sua.text, d.testo)) motivi.push('distrattore-non-nella-sua-frase');
        if (frase && include(frase.text, d.testo)) motivi.push('distrattore-nella-frase-della-chiave');
        if (uguali(d.testo, prop.chiave)) motivi.push('distrattore-uguale-alla-chiave');
        if (ds.slice(0, i).some(x => uguali(x.testo, d.testo))) motivi.push('distrattore-doppio');
        if (sua && frase && !inTema(tema, frase, sua)) { if (tema.misurabile) motivi.push('distrattore-fuori-tema'); else fuoriTemaNonMisurato = true; }
    });
    if (!motivi.length) {
        if (fuoriTemaNonMisurato) avvisi.push('tema-non-misurabile');
        if (ds.every(d => contaParole(d.testo) < np)) avvisi.push('chiave-piu-lunga');
        const pd = new Set(parole(prop.domanda));
        if (pc.some(w => !STOP.has(w) && (w.length >= 4 || /\d/.test(w)) && pd.has(w))) avvisi.push('chiave-con-le-parole-della-domanda');
    }
    return { ok: !motivi.length, motivi: Array.from(new Set(motivi)), avvisi };
}

/* L'item nella forma di oggi più la prova (piano §2.2 punto 4): i testi sono ritagliati dalle frasi
   vere. Le opzioni partono con la chiave in testa: chi genera le mescola con `PC.mescolaOpzioni`,
   che abbina per testo, mai per indice. */
export function itemMC(prop, unita, tipo) {
    const frase = perNumero(unita, prop.frase);
    const intera = tipo === 'trova';   // «trova la frase»: le opzioni sono frasi intere, con la loro punteggiatura
    const chiave = intera ? frase.text : (ritaglia(frase.text, prop.chiave) || prop.chiave);
    const distrattori = prop.distrattori.map(d => { const u = perNumero(unita, d.frase); return { id: u.id, n: u.n, text: intera ? u.text : (ritaglia(u.text, d.testo) || d.testo) }; });
    return {
        q: prop.domanda, options: [chiave].concat(distrattori.map(d => d.text)), correct: chiave, correctIndex: 0,
        explanation: frase.text, kind: 'mc', evidenzaId: frase.id,
        costruzione: { tipo: tipo || 'mc', frase: { id: frase.id, n: frase.n, page: frase.page, text: frase.text }, chiave, distrattori }
    };
}

/* ── «trova la frase che dimostra…»: la chiave è la frase intera, le opzioni sono frasi ───── */
export function verificaT(prop, unita) {
    const motivi = [], avvisi = [];
    if (prop.motivi) return { ok: false, motivi: prop.motivi.slice(), avvisi };
    const frase = perNumero(unita, prop.frase);
    if (!frase) motivi.push('frase-sconosciuta');
    if (!String(prop.domanda || '').trim()) motivi.push('domanda-vuota');
    const altre = Array.isArray(prop.altre) ? prop.altre : [];
    if (altre.length < MIN_DISTRATTORI || altre.length > MAX_DISTRATTORI) motivi.push('distrattore-mancante');
    if (new Set(altre).size !== altre.length) motivi.push('distrattore-doppio');
    const tema = frase ? frasiDelTema(unita, prop.domanda) : { misurabile: false, frasi: new Set() };
    let fuoriTemaNonMisurato = false;
    altre.forEach(n => {
        const u = perNumero(unita, n);
        if (!u) motivi.push('frase-sconosciuta');
        else {
            if (frase && (u.n === frase.n || uguali(u.text, frase.text))) motivi.push('distrattore-uguale-alla-chiave');
            if (frase && !inTema(tema, frase, u)) { if (tema.misurabile) motivi.push('distrattore-fuori-tema'); else fuoriTemaNonMisurato = true; }
        }
    });
    if (!motivi.length && fuoriTemaNonMisurato) avvisi.push('tema-non-misurabile');
    return { ok: !motivi.length, motivi: Array.from(new Set(motivi)), avvisi };
}
export function itemT(prop, unita) {
    return itemMC({ frase: prop.frase, chiave: perNumero(unita, prop.frase).text, domanda: prop.domanda,
        distrattori: prop.altre.map(n => ({ frase: n, testo: perNumero(unita, n).text })) }, unita, 'trova');
}

/* ── completamento: il buco lo fa il programma, i distrattori li propone il modello ────────── */
export function parolePiene(testo) {
    const viste = new Set();
    return String(testo || '').split(/[\s'’‘]+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(w => {
        const n = normalizza(w);
        if (n.length < 5 || STOP.has(n) || /^[\d\s]+$/.test(n) || viste.has(n)) return false;
        viste.add(n); return true;
    });
}
export function seme(s) { let h = 2166136261; for (const ch of String(s || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; }
const occorrenze = (testo, w) => (' ' + normalizza(testo) + ' ').split(' ' + normalizza(w) + ' ').length - 1;

/* Sceglie le frasi da bucare (almeno 8 parole), distribuite lungo la fonte, e la parola piena:
   una sola occorrenza nella frase (altrimenti la seconda la rivela), prima le minuscole e le
   meno diffuse fra le unità (un nome proprio o la parola del titolo non è un buon buco). */
export function preparaBuchi(unita, quante, semeTesto) {
    const candidate = u => {
        const piene = parolePiene(u.text).filter(w => occorrenze(u.text, w) === 1);
        const df = w => (unita || []).filter(x => include(x.text, w)).length;
        return piene.map(w => ({ w, k: (/^\p{Lu}/u.test(w) ? 1000 : 0) + df(w) })).sort((a, b) => a.k - b.k).slice(0, 3).map(x => x.w);
    };
    const buone = (unita || []).map(u => ({ u, piene: candidate(u) })).filter(x => parole(x.u.text).length >= 8 && x.piene.length);
    const n = Math.max(0, Math.min(Number(quante) || 0, buone.length));
    const passo = n ? buone.length / n : 1;
    const out = [];
    for (let i = 0; i < n; i++) {
        const { u, piene } = buone[Math.floor(i * passo)];
        const chiave = piene[seme(semeTesto + '|' + u.n) % piene.length];
        const re = new RegExp('(^|[^\\p{L}\\p{N}])' + chiave.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}\\p{N}])', 'u');
        out.push({ frase: u.n, chiave, testoConBuco: u.text.replace(re, '$1______') });
    }
    return out;
}
export function verificaC(prop, unita, buchi) {
    const motivi = [], scartati = [];
    if (prop.motivi) return { ok: false, motivi: prop.motivi.slice(), avvisi: [], scartati };
    const buco = (buchi || []).find(b => b.frase === prop.frase);
    const frase = perNumero(unita, prop.frase);
    if (!buco || !frase) motivi.push('frase-sconosciuta');
    const tenuti = [];
    (prop.distrattori || []).forEach(d => {
        if (buco && uguali(d, buco.chiave)) { scartati.push({ testo: d, motivo: 'distrattore-uguale-alla-chiave' }); return; }
        if (buco && quasiUguali(d, buco.chiave)) { scartati.push({ testo: d, motivo: 'distrattore-quasi-chiave' }); return; }
        if (parole(d).length < 1 || contaParole(d) > 3) { scartati.push({ testo: d, motivo: 'distrattore-troppo-lungo' }); return; }
        if ((unita || []).some(u => include(u.text, d))) { scartati.push({ testo: d, motivo: 'distrattore-nel-testo' }); return; }
        if (tenuti.some(t => uguali(t, d))) { scartati.push({ testo: d, motivo: 'distrattore-doppio' }); return; }
        tenuti.push(d);
    });
    if (buco && tenuti.length < MIN_DISTRATTORI) motivi.push('distrattore-mancante');
    return { ok: !motivi.length, motivi, avvisi: [], tenuti: tenuti.slice(0, MAX_DISTRATTORI), scartati };
}
export function itemC(prop, unita, buchi, tenuti) {
    const buco = buchi.find(b => b.frase === prop.frase), frase = perNumero(unita, prop.frase);
    return {
        q: buco.testoConBuco, options: [buco.chiave].concat(tenuti), correct: buco.chiave, correctIndex: 0,
        explanation: frase.text, kind: 'mc', evidenzaId: frase.id,
        costruzione: { tipo: 'completamento', frase: { id: frase.id, n: frase.n, page: frase.page, text: frase.text }, chiave: buco.chiave,
            distrattori: tenuti.map(t => ({ id: null, n: null, text: t })) }
    };
}

/* ── scelta per numero: i candidati (sintagmi di 2-12 parole) li fa il programma ──────────── */
const TAGLI = /[,;:()–—]|\s+(?:e|ed|ma|che|perché|mentre|quando|dove|oppure|cioè|poiché|però|quindi)\s+/u;
/* un pezzo non comincia né finisce con una parola vuota: si pota ai bordi */
function pota(ws) {
    let a = 0, b = ws.length;
    while (a < b && BORDO.has(normalizza(ws[a]))) a++;
    while (b > a && BORDO.has(normalizza(ws[b - 1]))) b--;
    return ws.slice(a, b);
}
export function candidati(testo) {
    const out = [], visti = new Set();
    const aggiungi = ws => {
        const p = pota(ws);
        if (p.length < MIN_PAROLE_CHIAVE || p.length > MAX_PAROLE_CHIAVE) return;
        const s = p.join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''), k = normalizza(s);
        if (!visti.has(k)) { visti.add(k); out.push(s); }
    };
    String(testo || '').split(TAGLI).map(s => s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim()).filter(Boolean).forEach(seg => {
        const w = seg.split(/\s+/);
        if (w.length <= MAX_PAROLE_CHIAVE) aggiungi(w);
        /* un segmento lungo dà anche i suoi pezzi: finestre di 5 parole a passo 3 (da 7 in su), di 8 a passo 4 oltre le 12 */
        if (w.length >= 7) { const L = w.length > MAX_PAROLE_CHIAVE ? 8 : 5, P = w.length > MAX_PAROLE_CHIAVE ? 4 : 3; for (let i = 0; i + 2 <= w.length; i += P) aggiungi(w.slice(i, i + L)); }
    });
    return out;
}
/* Da una riga N a una proposta D: i numeri diventano testi, poi vale la verifica delle MC. */
export function propostaDaN(prop, unita) {
    if (prop.motivi) return prop;
    const frase = perNumero(unita, prop.frase);
    if (!frase) return { motivi: ['frase-sconosciuta'] };
    const cand = candidati(frase.text);
    if (!Number.isInteger(prop.k) || prop.k < 1 || prop.k > cand.length) return { motivi: ['candidato-sconosciuto'] };
    const distrattori = [];
    for (const d of prop.distrattori || []) {
        const u = perNumero(unita, d.frase);
        if (!u) return { motivi: ['frase-sconosciuta'] };
        const c = candidati(u.text);
        if (!Number.isInteger(d.k) || d.k < 1 || d.k > c.length) return { motivi: ['candidato-sconosciuto'] };
        distrattori.push({ frase: d.frase, testo: c[d.k - 1] });
    }
    return { frase: prop.frase, chiave: cand[prop.k - 1], distrattori, domanda: prop.domanda };
}

/* ── il conto degli esiti, per il rapporto (anche per tipo di riga: le attese del piano sono per tipo) ── */
export function riassunto(esiti) {
    const perMotivo = {}, perAvviso = {}, perFrase = {}, perTipo = {};
    let valide = 0, chieste = 0;
    (esiti || []).forEach(e => {
        chieste++;
        const t = e.tipo || '?';
        perTipo[t] = perTipo[t] || { valide: 0, righe: 0 };
        perTipo[t].righe++;
        if (e.ok) { valide++; perTipo[t].valide++; perFrase[e.frase] = (perFrase[e.frase] || 0) + 1; }
        (e.motivi || []).forEach(m => { perMotivo[m] = (perMotivo[m] || 0) + 1; });
        (e.avvisi || []).forEach(a => { perAvviso[a] = (perAvviso[a] || 0) + 1; });
    });
    const conc = Object.values(perFrase);
    return { valide, chieste, perMotivo, perAvviso, perTipo, domandePerFrase: { max: conc.length ? Math.max(...conc) : 0, frasi: conc.length } };
}

export { PC, STOP };
