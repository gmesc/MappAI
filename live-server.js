'use strict';
/*
 * MappAI — server LAN di MappAI Live
 * Copyright (C) 2026 Giacomo Meschini <giacomo@insegnai.ch>
 *
 * Questo programma è software libero: puoi ridistribuirlo e/o modificarlo
 * secondo i termini della GNU General Public License come pubblicata dalla
 * Free Software Foundation, nella versione 3 della Licenza o (a tua scelta)
 * in una versione successiva.
 *
 * Questo programma è distribuito nella speranza che sia utile, ma SENZA
 * ALCUNA GARANZIA; senza neppure la garanzia implicita di COMMERCIABILITÀ o
 * IDONEITÀ A UNO SCOPO PARTICOLARE. Vedi la GNU General Public License per
 * maggiori dettagli.
 *
 * Dovresti aver ricevuto una copia della GNU General Public License insieme a
 * questo programma. In caso contrario, vedi <https://www.gnu.org/licenses/>.
 *
 * I componenti di terze parti inclusi (font, librerie) restano sotto le loro
 * licenze: vedi THIRD-PARTY-NOTICES.md.
 */
/*
 * live-server.js — server LAN di MappAI Live (Studio attivo + Materiali)
 * ----------------------------------------------------------------------
 * Fratello di garden-server.js / collab-server.js (stessi pattern): server
 * HTTP Node puro avviato dal main process via IPC. Serve la pagina studente
 * sulla rete di classe, raccoglie le risposte al quiz e le archivia in cartelle
 * locali crash-safe. A chiusura genera i due report (heatmap domande + schede).
 *
 *   <dir>/session.json              — meta sessione + roster + fase
 *   <dir>/questions.json            — set COMPLETO con soluzioni (mai servito)
 *   <dir>/students/<id>.json        — risposte di un allievo (scritte a ogni POST)
 *   <dir>/results.json              — modello dati graduato (a chiusura)
 *   <dir>/report-domande.html       — Report A
 *   <dir>/report-allievi.html       — Report B (fino allo 0127 «report-studenti.html», che si apre ancora)
 *
 * Sicurezza (rete di classe): token di sessione nel QR per gli studenti;
 * adminToken (mai nel QR) per le operazioni docente; static con allowlist
 * rigida e path traversal rifiutato; body cap 1 MB; input sanitizzati dal core.
 *
 * Logica pura condivisa: public/js/mappai-live-core.js + mappai-live-reports.js.
 * Testabile senza Electron: tests/live-server.test.js.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const LC = require(path.join(__dirname, 'public', 'js', 'mappai-live-core.js'));
const LR = require(path.join(__dirname, 'public', 'js', 'mappai-live-reports.js'));
const FONT_CORE = require(path.join(__dirname, 'public', 'js', 'mappai-font-core.js'));   // il catalogo dei caratteri (0112)
const LIVE_FONT = require(path.join(__dirname, 'public', 'js', 'mappai-live-font.js'));   // le @font-face per la scheda dell'allievo (0112)
const TC = require(path.join(__dirname, 'public', 'js', 'mappai-timeline-core.js'));   // Timeline Live (008)
const SC = require(path.join(__dirname, 'public', 'js', 'mappai-scelta-core.js'));      // «Domande a scelta»
const FC = require(path.join(__dirname, 'public', 'js', 'mappai-files-core.js'));       // scambio con MappAI studente (7/9)
const CC = require(path.join(__dirname, 'public', 'js', 'mappai-collab-core.js'));      // 0134 B5: le tre emoji dei gruppi, come Mappa LIVE
// 0127 (Giacomo, 27/10): il file si chiama come il bottone, «Report allievi» (fino ad allora «report-studenti.html»)
const REPORT_ALLIEVI = 'report-allievi.html';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2',
};
const STATIC_ALLOW = [
  /* Il CARATTERE della pagina dello studente (15/9/2026). Prima Space Mono
     arrivava da fonts.googleapis.com: in aula senza rete, o dietro il filtro
     della scuola, il telefono cadeva sul monospace di sistema senza dirlo — e
     il carattere è la cosa che serve di più a chi fa fatica a leggere. Solo
     questa cartella, sola lettura, nessun altro file del repo. */
  '/public/fonts/',
  '/public/live/',
  '/public/js/mappai-live-core.js',
  // Prova del font emoji (0099): decide se `--emoji` tiene 'MappAI Emoji' su questo dispositivo.
  '/public/js/mappai-emoji-prova.js',
  // «Domande a scelta»: la pagina studente carica il core e la view — senza
  // questi due la superficie non esiste al telefono.
  '/public/js/mappai-scelta-core.js',
  // La scelta multipla (0112): la domanda col 🔊, le opzioni e il verdetto della pagina studente e
  // della view «a scelta» stanno in questo modulo — senza, il quiz al telefono perde l'aspetto.
  '/public/js/mappai-quiz-mc-view.js',
  // La scheda che l'allievo salva dal telefono (0112) è la stessa card del report del docente: stessa fonte.
  '/public/js/mappai-live-reports.js',
  // …e dal 0132 la stessa veste di tutti i report: la testata e le misure stanno qui (se la finestra è negata, la scheda si stampa dalla pagina)
  '/public/js/mappai-doc-head.js',
  // Comandi di documento e finestra del nome per i PDF distribuiti in classe.
  '/public/js/mappai-doc-bar.js',
  '/public/js/mappai-files-core.js',
  '/public/js/mappai-nome-pdf.js',
  '/public/js/mappai-html-pdf.js',
  '/public/js/jspdf.umd.min.js',
  '/public/js/mappai-modal.js',
  '/public/js/mappai-modal-core.js',
  '/public/js/lucide.min.js',
  '/public/css/mappai-modal-tokens.css',
  // Il carattere del docente sul telefono (0112): il catalogo e il modulo che lo applica. NON `mappai-font.js` (quello è dell'app).
  '/public/js/mappai-font-core.js',
  '/public/js/mappai-live-font.js',
  '/public/js/mappai-scelta-view.js',   // ⚠️ confronto ESATTO più sotto: un `.bak` accanto non si serve
  // L'accesso degli allievi (0134): le sei righe di tutte le pagine d'ingresso, un modulo solo
  '/public/js/mappai-accesso-allievi.js',
  '/public/js/vendor/'
];
const BODY_CAP = 1024 * 1024;   // 1 MB

function token(n) { return crypto.randomBytes(n).toString('base64url').slice(0, n); }

/* Due salvataggi sono LO STESSO se coincidono campo per campo, tolti quelli
   che il server aggiunge da sé (l'ora, il verdetto). Serve a una cosa sola
   (0116, difetto D): il telefono rispedisce dopo 4 s un salvataggio fallito
   (`scheduleRetry`), e se intanto l'allievo ha consegnato la copia rispedita
   non deve riaprire la consegna. Una risposta cambiata davvero la riapre. */
function stessoSalvataggio(a, b, via) {
  if (!a || !b) return false;
  const pulito = function (x) {
    const o = Object.assign({}, x);
    via.forEach(function (k) { delete o[k]; });
    return o;
  };
  return JSON.stringify(pulito(a)) === JSON.stringify(pulito(b));
}

/* Content-Disposition per un nome qualunque (25/9). Node rifiuta nelle
   intestazioni i caratteri fuori dal Latin-1: un «—» o un apostrofo tipografico
   («l’acqua») facevano lanciare `writeHead` (ERR_INVALID_CHAR) e il download
   dell'allievo restava appeso. RFC 6266: un nome ASCII di ripiego per i client
   vecchi, e il nome vero in `filename*`, UTF-8 codificato per RFC 5987 (che
   vuole codificati anche ' ( ) *, lasciati in chiaro da encodeURIComponent). */
function dispositionAllegato(nome) {
  const ascii = String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '');
  const utf8 = encodeURIComponent(String(nome))
    .replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return 'attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + utf8;
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

/* L'URL della richiesta, o null dopo aver già risposto 400. `GET //[ HTTP/1.1`
   fa lanciare `new URL`: l'eccezione usciva dal gestore, la richiesta restava
   appesa e nel main arrivava un uncaughtException per ogni tentativo. */
function urlDi(req, res) {
  try { return new URL(req.url, 'http://x'); }
  catch (e) { res.writeHead(400); res.end('bad request'); return null; }
}

/* testo UTF-8 valido e senza NUL, oppure null: un binario travestito da testo non passa */
function testoUtf8(buf) {
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return s.indexOf('\u0000') < 0 ? s : null;
  } catch (e) { return null; }
}

/* ── CHE COSA PUÒ CONSEGNARE UN ALLIEVO (25/9) ───────────────────────────────
   Solo ciò che MappAI studente manda davvero (`fileDaInviare` in
   studente/scambio-core.js del reader): il PDF delle risposte, l'HTML della
   prova o del report (`risposte.html`, `report.html`) e i record di studio
   `sessioni.jsonl`. Il nome da solo non basta — chi ha il token del QR scrive
   i byte che vuole — quindi i primi byte devono dire la stessa cosa
   dell'estensione. Prima passava qualunque file: un `.command` o un
   `.terminal` finiva nel vault a un clic da «Apri nel Finder», che è
   `shell.openPath`. ⚠️ Un HTML resta un HTML, script compresi: chi lo mostra
   lo chiude in una sandbox (`_consMostra` in mappai-landing-teach.js). */
const CONSEGNA_FORMATI = {
  '.pdf': buf => buf.slice(0, 5).toString('latin1') === '%PDF-',
  '.html': buf => {
    const s = testoUtf8(buf);
    return s != null && /^﻿?\s*<(?:!doctype\s+html|html)[\s>]/i.test(s.slice(0, 1024));
  },
  '.jsonl': buf => {
    const s = testoUtf8(buf);
    const riga = s == null ? '' : (s.replace(/^﻿/, '').split(/\r?\n/).find(l => l.trim()) || '');
    try { const o = JSON.parse(riga); return !!o && typeof o === 'object'; } catch (e) { return false; }
  }
};
/* una prova sono al massimo tre file (PDF, report, record): 50 per cartella
   sono più prove di quante un allievo ne consegni su una mappa */
const CONSEGNE_PER_ALLIEVO = 50;

function readBody(req, cb, cap) {
  const tetto = cap || BODY_CAP;
  let size = 0; const chunks = [];
  req.on('data', d => { size += d.length; if (size > tetto) { req.destroy(); return; } chunks.push(d); });
  req.on('end', () => { try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { cb(e); } });
  req.on('error', e => cb(e));
}

function makeServeStatic(repoRoot) {
  return function serveStatic(urlPath, res) {
    const clean = path.posix.normalize(urlPath);
    // solo le CARTELLE valgono come prefisso; un file elencato si serve per il
    // suo nome esatto (altrimenti un `…-core.js.bak` lasciato lì uscirebbe)
    if (clean.includes('..') || !STATIC_ALLOW.some(p => p.endsWith('/') ? clean.startsWith(p) : clean === p)) {
      res.writeHead(403); res.end('forbidden'); return;
    }
    const file = path.join(repoRoot, clean.replace(/^\//, '').split('/').join(path.sep));
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); res.end('not found'); return; }
      const ext = path.extname(file).toLowerCase();
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
      if (ext === '.html') headers['Cache-Control'] = 'no-cache';
      res.writeHead(200, headers);
      res.end(data);
    });
  };
}

// ═══════════════════════════ SERVER QUIZ ═══════════════════════════════════
function createLiveServer(opts) {
  const annualita = opts.annualita || {};
  const repoRoot = opts.repoRoot;
  const dir = opts.dir;
  const studentsDir = path.join(dir, 'students');
  fs.mkdirSync(studentsDir, { recursive: true });
  const serveStatic = makeServeStatic(repoRoot);

  const sessionFile = path.join(dir, 'session.json');
  const questionsFile = path.join(dir, 'questions.json');

  let session;
  let roster = [];              // [{emojiKey,emoji,num,name}]
  let questions = [];           // set COMPLETO con soluzioni
  let students = {};            // identityKey → { emojiKey,num,name,deviceId,joinedAt,finishedAt,answers }
  let closeTimer = null;

  // ── Stato: nuovo o RIPRESA da disco (riavvio a metà lezione = zero perdite) ──
  if (fs.existsSync(sessionFile) && !opts.fresh) {
    const s = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
    session = s.session;
    // il carattere è del docente di ADESSO: in una ripresa non vale quello salvato (assente nelle sessioni di prima)
    session.font = (opts.session && typeof opts.session.font === 'string' && FONT_CORE.valido(opts.session.font)) ? opts.session.font : '';
    roster = annualita.roster || s.roster || [];
    try { questions = JSON.parse(fs.readFileSync(questionsFile, 'utf8')); } catch (e) { questions = []; }
    // In «a scelta» il pool È l'attività: riprenderla senza è irrecuperabile, e
    // proseguire consumerebbe le risposte già raccolte. Meglio non partire.
    if (session.mode === 'scelta' && !questions.length) {
      throw new Error('sessione «a scelta» irrecuperabile: questions.json mancante o vuoto in ' + dir);
    }
    for (const f of fs.readdirSync(studentsDir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const st = JSON.parse(fs.readFileSync(path.join(studentsDir, f), 'utf8'));
        if (st && st.emojiKey) students[LC.identityKey(st.emojiKey, st.num)] = st;
      } catch (e) { console.warn('[live-server] studente illeggibile', f); }
    }
    console.log('[live-server] sessione RIPRESA:', session.name, '·', Object.keys(students).length, 'allievi · fase', session.phase);
  } else {
    const cfg = opts.session || {};
    session = {
      annualitaId: annualita.annualitaId,
      schema: 'mappai-live-session@1',
      name: cfg.name || 'Quiz',
      activity: cfg.activity || 'Quiz',
      // 0127: genere e angolo per i titoli dei report («Scelta multipla · Definizione»), decisi dall'app alla nascita
      // della sessione; il nome dell'attività resta quello delle cartelle e del registro
      materiale: LC.sanitizeText(cfg.materiale, 120),
      className: cfg.className || '',
      projectId: cfg.projectId || '',   // 0139: il progetto della sessione, per il registro; mai ai telefoni
      scope: cfg.scope || '',   // 010: ramo L1 coperto ('' = tutta la mappa)
      durationMin: Number(cfg.durationMin) || 0,
      // Timeline Live (008): modalità attività, schema di login, indizi.
      // Default = comportamento storico (quiz / login individuale / indizi su richiesta).
      mode: (cfg.mode === 'build' || cfg.mode === 'scelta') ? cfg.mode : 'quiz',
      // «Domande a scelta»: la config dell'attività, normalizzata dal core
      // (le leve del docente: minimo, aree minime, reveal, perché no…).
      scelta: cfg.mode === 'scelta' ? SC.normalizzaCfg(cfg.scelta) : null,
      loginMode: cfg.loginMode === 'group' ? 'group' : 'individual',
      hintMode: (['always', 'onrequest', 'never'].indexOf(cfg.hintMode) >= 0) ? cfg.hintMode : 'onrequest',
      // Report profilo studente: mostra le soluzioni (giuste/sbagliate + spiegazione) a
      // fine sessione. Default ON. Le soluzioni NON viaggiano durante il gioco.
      revealAnswers: cfg.revealAnswers !== false,
      // «Correggi subito» (20/8): il VERDETTO su ciò che lo studente ha già
      // mandato torna con la risposta, insieme alla spiegazione. Le soluzioni
      // continuano a NON viaggiare: `publicQuestions` le strippa comunque, e chi
      // non ha risposto non riceve niente. Default SPENTO — con la correzione
      // immediata si smette di ragionare e si tira a indovinare finché non
      // diventa verde, e in classe è una scelta del docente, non dell'app.
      feedbackImmediato: cfg.feedbackImmediato === true,
      // il carattere scelto dal docente (0112): solo un id del catalogo, mai testo libero verso il telefono
      font: (typeof cfg.font === 'string' && FONT_CORE.valido(cfg.font)) ? cfg.font : '',
      build: (cfg.mode === 'build' && cfg.build) ? {
        gaps: Array.isArray(cfg.build.gaps) ? cfg.build.gaps : [],
        freeAllowed: cfg.build.freeAllowed !== false,
        maxProposals: Number(cfg.build.maxProposals) > 0 ? Number(cfg.build.maxProposals) : 3,
        sourceYears: Array.isArray(cfg.build.sourceYears) ? cfg.build.sourceYears : [],
        poolKeys: Array.isArray(cfg.build.poolKeys) ? cfg.build.poolKeys : []   // dedup lato server
      } : null,
      token: token(10),
      adminToken: token(16),
      phase: 'lobby',            // lobby → running → closed
      startedAt: new Date().toISOString(),
      runningAt: null, endsAt: null, closedAt: null
    };
    roster = annualita.roster || (Array.isArray(opts.roster) ? opts.roster : []);
    // valida/normalizza le domande in ingresso; assegna idx stabile
    // ⚠️ In modalità «scelta» le `questions` NON sono domande di quiz: sono il
    // POOL del core (`poolDaFogli`), con angolo e soluzione. Passano intatte —
    // `validateQuestion` le sfigurerebbe — e non vengono MAI servite così: al
    // telefono va il sottoinsieme campionato, ripulito da `SC.pubblico`.
    questions = (Array.isArray(opts.questions) ? opts.questions : []).map((q, i) => {
      if (session.mode === 'scelta') return q;
      const v = LC.validateQuestion(q);
      const base = v.ok ? v.clean : q;
      return Object.assign({}, base, { idx: i });
    });
    fs.writeFileSync(questionsFile, JSON.stringify(questions, null, 2));
    persist();
  }

  function persist() {
    fs.writeFileSync(sessionFile, JSON.stringify({
      schema: 'mappai-live-session@1', session, roster,
      questionCount: questions.length,
      students: Object.keys(students)
    }, null, 2));
  }

  function persistStudent(id) {
    fs.writeFileSync(path.join(studentsDir, id + '.json'), JSON.stringify(students[id], null, 2));
  }

  function rosterEntry(emojiKey, num) {
    const key = LC.identityKey(emojiKey, num);
    return roster.find(r => LC.identityKey(r.emojiKey, r.num) === key) || null;
  }

  // Timeline Live (008): identità dello studente secondo lo schema di login.
  // Individuale → emoji+numero (roster); a gruppi → slug del nickname.
  function pid(body) {
    return session.loginMode === 'group'
      ? LC.slugify(String(body.nick || ''))
      : LC.identityKey(body.emojiKey, body.num);
  }
  // ── «Domande a scelta»: il pool di UNO studente ─────────────────────────
  // Il campionamento (una domanda per coppia area × angolo) è del SERVER e per
  // studente: servire 175 domande per mostrarne 14 vorrebbe dire mandare al
  // telefono proprio quello che l'attività ha deciso di non fare, angolo
  // compreso. ⚠️ Si PERSISTE la scelta (gli id): al rientro deve ritrovare le
  // SUE domande, e il seme da solo non basta — un foglio in più nel vault
  // sposterebbe tutto.
  function poolDi(id, st) {
    if (st.poolIds && st.poolIds.length) {
      const per = {};
      questions.forEach(v => { per[v.id] = v; });
      const out = st.poolIds.map(i => per[i]).filter(Boolean);
      if (out.length) return out;
    }
    /* 0116: in modalità semplice ogni allievo riceve TUTTE le domande del
       foglio scelto dal docente, senza campionamento */
    const scelto = (session.scelta && session.scelta.semplice) ? questions.slice() : SC.unaPerAngolo(questions, id);
    // ⚠️ MAI riscrivere a vuoto: se le domande non si sono rilette (file perso,
    // scrittura a metà), un `poolIds` azzerato farebbe scartare a
    // `normalizzaStato` tutte le risposte già su disco al primo salvataggio.
    if (scelto.length) st.poolIds = scelto.map(v => v.id);
    return scelto;
  }
  // ⚠️ `fase` vuota: da dove si parte lo decide la superficie (col percorso a
  // tre passi si atterra sulle AREE), non un ripiego scritto qui.
  /* Il verdetto su UNA risposta appena arrivata. Vive qui perché è l'unico
     posto che ha le soluzioni (inv. 6): al telefono va l'esito di ciò che ha
     già mandato, mai la chiave per indovinare. Con la leva spenta torna null e
     non cambia niente rispetto a prima. */
  function verdettoSu(q, a) {
    if (!session.feedbackImmediato || !q || !a) return null;
    const g = LC.gradeAnswer(q, a);
    // ⚠️ `manual` è «la corregge il docente» (una domanda aperta senza soluzione
    // attesa): dirgli «sbagliato» sarebbe una bugia, e bloccargli la risposta
    // gliela toglierebbe di mano. Niente verdetto, come per una domanda vuota.
    if (!g || g.outcome === 'blank' || g.outcome === 'manual') return null;
    const out = { esito: g.outcome, punteggio: g.score };
    if (g.outcome !== 'right') out.giusta = LC.correctText(q);
    if (q.explanation) out.spiegazione = q.explanation;
    return out;
  }

  function statoDi(st) { return st.stato || { aree: [], fase: '', letture: {}, risposte: {}, bozze: {}, note: '' }; }

  /* 0116, gate del 21/10: la scheda di UN allievo per le domande a scelta, nella
     forma della card del quiz (`studentCardHtml`): tutte le sue domande con la
     risposta o «vuoto», senza correzione (`soloAperte`) e senza traccia. La usano
     il 💾 dell'allievo (/api/my-sheet) e il «Report allievi» del docente. */
  function schedaSceltaDi(id, st) {
    const em = (LC.emojiByKey(st.emojiKey) || {}).emoji || '';
    const R = statoDi(st).risposte || {};
    const items = poolDi(id, st).map((v, i) => {
      const a = R[v.id] || {};
      const tua = v.tipo === 'mc'
        ? ((a.scelta >= 0 && v.opzioni) ? String(v.opzioni[a.scelta] || '') : '')
        : String(a.testo || '').trim();
      return { idx: i, kind: v.tipo, outcome: tua ? 'manual' : 'blank', text: v.testo, yourText: tua };
    });
    const scritte = items.filter(q => q.outcome !== 'blank').length;
    return { emoji: em, emojiLabel: (LC.emojiByKey(st.emojiKey) || {}).label || '', num: st.num || '',
      displayName: st.nick || ((em + ' ' + (st.num || '')).trim()),
      accuracyPct: 0, answered: scritte, blankCount: items.length - scritte, manualCount: 0, soloAperte: true, items };
  }

  // Tutte le proposte (modalità Costruisci), con autore.
  function allProposals() {
    const out = [];
    Object.keys(students).forEach(id => {
      (students[id].proposals || []).forEach(pr => out.push(Object.assign({ author: id }, pr)));
    });
    return out;
  }

  // guardia lazy: se il timer è scaduto (o è stato perso), chiudi ora
  function checkExpiry() {
    if (session.phase === 'running' && session.endsAt && Date.now() >= new Date(session.endsAt).getTime()) {
      closeSession();
    }
  }

  function armTimer() {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    if (session.phase !== 'running' || !session.endsAt) return;
    const ms = new Date(session.endsAt).getTime() - Date.now();
    if (ms <= 0) { closeSession(); return; }
    closeTimer = setTimeout(closeSession, ms);
    if (closeTimer.unref) closeTimer.unref();   // non tiene vivo il processo nei test
  }

  function meta() {
    let dur = '';
    if (session.runningAt && session.closedAt) {
      const mins = Math.round((new Date(session.closedAt) - new Date(session.runningAt)) / 60000);
      dur = 'Durata ' + mins + ' min';
    } else if (session.durationMin) dur = 'Timer ' + session.durationMin + ' min';
    const d = new Date(session.startedAt);
    function p(n) { return String(n).padStart(2, '0'); }
    return {
      mapTitle: session.name, activity: session.activity, materiale: session.materiale || '', className: session.className,
      dateStr: p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear(),
      durationStr: dur
    };
  }

  function closeSession() {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    if (session.phase === 'closed') return;   // idempotente
    session.phase = 'closed';
    session.closedAt = new Date().toISOString();
    if (session.mode === 'build') {
      // Timeline Costruisci: report proposte per allievo + timeline finale.
      const proposals = allProposals();
      const byAuthor = {};
      Object.keys(students).forEach(id => {
        const st = students[id];
        byAuthor[id] = {
          displayName: LC.displayName(st) || id,
          proposals: (st.proposals || []).slice()
        };
      });
      const approved = proposals.filter(p => p.status === 'approved');
      const results = {
        mode: 'build', joined: Object.keys(students).length,
        proposals, byAuthor, approved,
        counts: {
          total: proposals.length,
          approved: approved.length,
          rejected: proposals.filter(p => p.status === 'rejected').length,
          pending: proposals.filter(p => p.status === 'pending').length
        }
      };
      fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(results, null, 2));
      fs.writeFileSync(path.join(dir, 'report-costruzione.html'), LR.buildTimelineWorkshopReportHtml(meta(), results));
    } else if (session.mode === 'scelta') {
      // Un allievo alla volta, ognuno col SUO pool campionato: il profilo di
      // due studenti non è confrontabile domanda per domanda, e va bene così —
      // quello che si confronta sono i tagli e le aree.
      const perAllievo = Object.keys(students).map(id => {
        const st = students[id];
        const mio = poolDi(id, st);
        return {
          id, displayName: LC.displayName(st) || id,
          consegnato: !!st.finishedAt,
          aree: ((st.stato && st.stato.aree) || []).slice(),
          note: (st.stato && st.stato.note) || '',
          // la riga del «perché no?»: si raccoglieva e si perdeva. Nel report
          // va il TESTO della domanda, non il suo id: un id non dice niente a
          // chi legge.
          evitata: (function (e) {
            if (!e) return null;
            const q = mio.find(v => v.id === e.id);
            return { testo: q ? q.testo : '', angle: q ? (q.angle || '') : '', why: e.why || '' };
          }((st.stato && st.stato.evitata) || null)),
          profilo: SC.profilo(mio, statoDi(st)),
          // le risposte col loro angolo e il giudizio di richiamo: è il report
          risposte: mio.filter(v => statoDi(st).risposte[v.id]).map(v => {
            const r = statoDi(st).risposte[v.id] || {};
            const l = (statoDi(st).letture || {})[v.id] || {};
            return {
              testo: v.testo, angle: v.angle || '', ramo: v.ramo || '',
              risposta: (v.tipo === 'mc' && r.scelta != null) ? ((v.opzioni || [])[r.scelta] || '') : (r.testo || ''),
              giusta: (v.tipo === 'mc' && v.giusta >= 0) ? ((v.opzioni || [])[v.giusta] || '') : '',
              corretta: (v.tipo === 'mc' && v.giusta >= 0) ? (r.scelta === v.giusta) : null,
              chip: l.chip || '', nota: l.nota || '', auto: r.auto || 0
            };
          }),
          // i richiami che ha letto e non l'hanno acceso: il dato per cui
          // l'attività esiste, e si perde se si guardano solo le risposte
          spenti: mio.filter(v => {
            const l = (statoDi(st).letture || {})[v.id];
            return l && l.chip && !SC.accende(l.chip);
          }).map(v => ({ testo: v.testo, angle: v.angle || '', chip: (statoDi(st).letture[v.id] || {}).chip }))
        };
      });
      const stati = Object.keys(students).map(id => statoDi(students[id]));
      // il calore si calcola sul pool INTERO: le aree e gli angoli sono gli
      // stessi per tutti, sono le domande a essere campionate
      const results = {
        mode: 'scelta', joined: Object.keys(students).length,
        semplice: !!(session.scelta && session.scelta.semplice),   // 0116: il report tace su tagli e aree
        consegnato: perAllievo.filter(a => a.consegnato).length,
        byStudent: perAllievo,
        angoli: SC.calorClasse(questions, stati),
        aree: SC.calorAree(questions, stati)
      };
      fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(results, null, 2));
      fs.writeFileSync(path.join(dir, 'report-scelta.html'), LR.buildSceltaReportHtml(meta(), results));
      // 0116, gate del 21/10: il «Report allievi», come il quiz — una scheda per allievo
      fs.writeFileSync(path.join(dir, REPORT_ALLIEVI), LR.buildStudentsReportHtml(meta(), {
        joined: Object.keys(students).length,
        perStudent: Object.keys(students).map(id => schedaSceltaDi(id, students[id]))
      }));
    } else {
      const results = LC.computeResults(questions, Object.values(students), roster);
      fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(results, null, 2));
      fs.writeFileSync(path.join(dir, 'report-domande.html'), LR.buildQuestionsReportHtml(meta(), results));
      fs.writeFileSync(path.join(dir, REPORT_ALLIEVI), LR.buildStudentsReportHtml(meta(), results));
    }
    persist();
    console.log('[live-server] sessione CHIUSA:', session.name, '· report generati');
  }

  // riprendi il timer dopo una RIPRESA da disco
  armTimer();

  const server = http.createServer((req, res) => {
    const u = urlDi(req, res); if (!u) return;
    const p = u.pathname;
    checkExpiry();

    if (p === '/') {
      if (u.searchParams.has('sessione') && u.searchParams.get('sessione') !== session.token) return json(res, 410, { error: 'sessione-terminata' });
      // ogni modalità ha la sua pagina: il QR punta alla radice e il server sa
      // dove mandare (una sola cosa da tenere allineata, non due URL)
      const pagina = session.mode === 'scelta' ? 'scelta.html'
        : session.mode === 'build' ? 'timeline-build.html' : 'student.html';
      res.writeHead(302, { Location: '/public/live/' + pagina + '?s=' + session.token });
      res.end(); return;
    }

    if (p.startsWith('/api/')) {
      const isAdmin = (t) => t && t === session.adminToken;
      const okToken = (t) => t === session.token || isAdmin(t);

      if (p === '/api/session' && req.method === 'GET') {
        if (!okToken(u.searchParams.get('s'))) return json(res, 403, { error: 'token' });
        return json(res, 200, {
          richiedeCodiceAnno: !!session.annualitaId,
          schema: 'mappai-live-session@1',
          name: session.name, activity: session.activity, className: session.className,
          materiale: session.materiale || '',   // 0127: la seconda strada della scheda lo mette nel titolo
          // 0134: la riga 3 dell'accesso, la parte di mezzo del titolo dei report (stessa funzione della barra)
          attivita: LR.titoloLive({ materiale: session.materiale, activity: session.activity }),
          // il carattere scelto dal docente: solo se sta nel catalogo (mai testo libero verso il telefono)
          font: session.font || '',
          phase: session.phase, questionCount: questions.length,
          endsAt: session.endsAt, emojiSet: LC.EMOJI_SET,
          // 0134 B5: a gruppi le tre file da 4 di Mappa LIVE, più le nascoste che un gruppo di questa sessione ha già scelto
          groupEmoji: session.loginMode === 'group'
            ? CC.grigliaGruppi(Object.keys(students).filter(k => students[k].group).map(k => k)) : undefined,
          // Timeline Live (008): mode/login/hint per il player; build SENZA sourceYears
          // (mai esposti: servono solo al server per il flag yearNotInSources).
          mode: session.mode, loginMode: session.loginMode, hintMode: session.hintMode,
          scelta: session.scelta || null,
          feedbackImmediato: !!session.feedbackImmediato,
          build: session.build ? {
            gaps: session.build.gaps, freeAllowed: session.build.freeAllowed,
            maxProposals: session.build.maxProposals
          } : null
        });
      }

      if (p === '/api/status' && req.method === 'GET') {
        if (!isAdmin(u.searchParams.get('admin'))) return json(res, 403, { error: 'token' });
        const now = Date.now();
        return json(res, 200, {
          session: {
            name: session.name, activity: session.activity, className: session.className,
            phase: session.phase, startedAt: session.startedAt, endsAt: session.endsAt,
            durationMin: session.durationMin,
            mode: session.mode || 'quiz'   // 0116: i bottoni dei report non dipendono più da chi ha lanciato
          },
          msLeft: session.endsAt ? Math.max(0, new Date(session.endsAt).getTime() - now) : null,
          roster: roster.map(r => {
            const st = students[LC.identityKey(r.emojiKey, r.num)];
            const answered = st
              ? (session.mode === 'scelta'
                  // scritte, non «prese»: una domanda presa e lasciata vuota
                  // non è una risposta, e la colonna dice «risposte»
                  ? SC.conteggio(poolDi(LC.identityKey(r.emojiKey, r.num), st), st.stato).scritte
                  // 0134 A3: in «Costruisci» la colonna degli allievi conta le proposte
                  : session.mode === 'build' ? (st.proposals || []).length
                  : Object.keys(st.answers || {}).length)
              : 0;
            return {
              emojiKey: r.emojiKey, emoji: (LC.emojiByKey(r.emojiKey) || {}).emoji || '?',
              num: r.num, name: r.name || '',
              joined: !!(st && st.deviceId), answered,
              finished: !!(st && st.finishedAt), present: !!st
            };
          }),
          joined: Object.keys(students).length,
          // 0134 A3: a gruppi i gruppi entrati (il roster non li conosce), col nome dei report e le proposte
          gruppi: session.loginMode === 'group' ? Object.keys(students).filter(k => students[k].group).map(k => ({
            nome: LC.displayName(students[k]), proposte: (students[k].proposals || []).length, entrato: !!students[k].deviceId
          })) : undefined,
          // Timeline Costruisci: proposte per la dashboard di revisione + proiezione LIM
          proposals: session.mode === 'build' ? allProposals() : undefined
        });
      }

      // Risultato del SOLO studente richiedente (dashboard a fine sessione / reload).
      // Gated: token sessione + identità + deviceId corrispondente. Soluzioni solo se
      // revealAnswers e lo studente ha consegnato (o la sessione è chiusa).
      if (p === '/api/my-result' && req.method === 'GET') {
        if (u.searchParams.get('s') !== session.token) return json(res, 403, { error: 'token' });
        // in «a scelta» non esistono risposte da graduare: `computeStudentResult`
        // qui produrrebbe 200 con dati finti, che è peggio di un no
        if (session.mode === 'scelta') return json(res, 404, { error: 'not-quiz' });
        const id = pid({ nick: u.searchParams.get('nick'), emojiKey: u.searchParams.get('emojiKey'), num: u.searchParams.get('num') });
        const st = students[id];
        if (!st) return json(res, 404, { error: 'not-joined' });
        if (st.deviceId !== u.searchParams.get('deviceId')) return json(res, 403, { error: 'not-your-identity' });
        const submitted = !!st.finishedAt || session.phase === 'closed';
        const reveal = !!session.revealAnswers && submitted;   // niente soluzioni prima della consegna
        return json(res, 200, { revealAnswers: !!session.revealAnswers, submitted, phase: session.phase,
          result: LC.computeStudentResult(questions, st, { reveal }) });
      }

      /* La SCHEDA che l'allievo salva dal telefono (0112): una pagina vera, col nome del file nel <title> e la
         stampa che parte da sola. Una finestra riempita a mano dal telefono veniva stampata bianca da iOS.
         Stesse guardie di my-result: il suo telefono, e solo dopo la consegna, e solo se il docente mostra le soluzioni. */
      if (p === '/api/my-sheet' && req.method === 'GET') {
        // un errore, qui, lo legge una persona sul telefono: una paginetta, non un JSON (che il browser scarica come file)
        const no = (code, testo) => {
          res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MappAI Live</title></head>' +
            '<body style="font:18px/1.5 system-ui,sans-serif;padding:28px;color:#404040"><p>' + testo + '</p></body></html>');
        };
        if (u.searchParams.get('s') !== session.token) return no(403, 'Il link non è valido. Riscansiona il QR.');
        // 0116, gate del 21/10: le domande aperte SEMPLICI hanno la scheda, come il quiz
        const sceltaSemplice = session.mode === 'scelta' && !!(session.scelta && session.scelta.semplice);
        if (session.mode === 'scelta' && !sceltaSemplice) return no(404, 'Questa attività non ha una scheda del risultato.');
        const id = pid({ nick: u.searchParams.get('nick'), emojiKey: u.searchParams.get('emojiKey'), num: u.searchParams.get('num') });
        const st = students[id];
        if (!st) return no(404, 'Non risulti fra gli allievi di questa attività.');
        if (st.deviceId !== u.searchParams.get('deviceId')) return no(403, 'La scheda si apre solo dal telefono con cui hai risposto.');
        if (!(!!st.finishedAt || session.phase === 'closed')) return no(409, 'La scheda è disponibile dopo la consegna. Torna alla pagina del quiz e tocca «Consegna».');
        if (!sceltaSemplice && !session.revealAnswers) return no(404, 'L\'insegnante ha scelto di non mostrare le soluzioni: non c\'è una scheda da salvare.');
        const em = (LC.emojiByKey(st.emojiKey) || {}).emoji || '';
        const oggi = new Date(), due = (n) => String(n).padStart(2, '0');
        let allievo;
        if (sceltaSemplice) {
          allievo = schedaSceltaDi(id, st);   // tutte le domande, nessuna correzione, nessuna traccia
        } else {
          const r = LC.computeStudentResult(questions, st, { reveal: true });
          const items = Array.isArray(r.perQuestion) ? r.perQuestion : [];
          allievo = { emoji: em, emojiLabel: (LC.emojiByKey(st.emojiKey) || {}).label || '', num: st.num || '',
            displayName: st.nick || ((em + ' ' + (st.num || '')).trim()), accuracyPct: r.accuracyPct || 0,
            answered: items.filter(q => q.outcome !== 'blank').length, blankCount: r.blank || 0, manualCount: r.manual || 0, items };
        }
        const html = LR.buildStudentSheetHtml(
          { mapTitle: session.name, activity: session.activity, materiale: session.materiale || '', className: session.className,
            dateStr: due(oggi.getDate()) + '/' + due(oggi.getMonth() + 1) + '/' + oggi.getFullYear() },
          allievo,
          { date: oggi, autoPrint: true, emojiProva: true,
            // Space Mono (il predefinito) e, se il docente ne ha scelto un altro, il suo: i file li serve questo stesso server
            extraCss: FONT_CORE.facce('space-mono', '/public/fonts/') + '\n' + LIVE_FONT.css(session.font) });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(html); return;
      }

      if (p === '/api/report' && req.method === 'GET') {
        if (!isAdmin(u.searchParams.get('admin'))) { res.writeHead(403); res.end('forbidden'); return; }
        const w = u.searchParams.get('which');
        const which = w === 'students' ? REPORT_ALLIEVI
          : w === 'workshop' ? 'report-costruzione.html'
          : w === 'scelta' ? 'report-scelta.html'
          : 'report-domande.html';
        let f = path.join(dir, which);
        // una sessione chiusa prima dello 0127 ha il nome di prima
        if (w === 'students' && !fs.existsSync(f)) f = path.join(dir, 'report-studenti.html');
        if (!fs.existsSync(f)) { res.writeHead(404); res.end('report non ancora generato'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(fs.readFileSync(f)); return;
      }

      if (req.method === 'POST') {
        return readBody(req, (err, body) => {
          if (err) return json(res, 400, { error: 'bad-json' });

          // ── studente: entra nella sessione ──
          if (p === '/api/join') {
            if (session.annualitaId && (session.phase === 'closed' || annualita.annualitaId !== session.annualitaId ||
                !annualita.codiceAnno || body.codiceAnno !== annualita.codiceAnno ||
                (annualita.iscritta && !annualita.iscritta(body.emojiKey, body.num)))) return json(res, 401, { error: 'accesso-non-valido' });
            if (body.token !== session.token) return json(res, 403, { error: 'token' });
            if (!body.deviceId || typeof body.deviceId !== 'string') return json(res, 400, { error: 'bad-device' });
            let id, st, gruppoNick;
            if (session.loginMode === 'group') {
              // Timeline Live (008): login a gruppi. Dallo 0134 (B5, D17) con le tre emoji di Mappa LIVE: il nick è la
              // chiave ASCII della combinazione («volpe-fragola-razzo»), il nome nei report le emoji. Il nickname libero
              // resta per le sessioni di prima e per i telefoni con la pagina vecchia.
              let nick, nome;
              if (Array.isArray(body.combo)) {
                const v = CC.validateGroupCombo(body.combo);
                if (!v.ok) return json(res, 400, { error: 'bad-combo' });
                nick = v.nick; nome = v.emojiLabel;
              } else {
                nick = LC.sanitizeText(body.nick, LC.LIMITS.nameMax);
                if (!nick) return json(res, 400, { error: 'bad-nick' });
                nome = nick;
              }
              id = LC.slugify(nick);
              gruppoNick = nick;
              st = students[id];
              if (st && st.deviceId && st.deviceId !== body.deviceId) return json(res, 409, { error: 'identity-taken' });
              if (!st) st = students[id] = { group: true, name: nome, deviceId: body.deviceId, joinedAt: new Date().toISOString(), finishedAt: null, answers: {} };
              else st.deviceId = body.deviceId;
            } else {
              const rEntry = rosterEntry(body.emojiKey, body.num);
              if (!rEntry) return json(res, 404, { error: 'not-in-roster' });
              id = LC.identityKey(body.emojiKey, body.num);
              st = students[id];
              if (st && st.deviceId && st.deviceId !== body.deviceId) {
                return json(res, 409, { error: 'identity-taken' });   // stessa identità, ALTRO device
              }
              if (!st) {
                st = students[id] = {
                  emojiKey: rEntry.emojiKey, num: rEntry.num, name: rEntry.name || '',
                  deviceId: body.deviceId, joinedAt: new Date().toISOString(),
                  finishedAt: null, answers: {}
                };
              } else {
                st.deviceId = body.deviceId;   // adozione dopo release, o rientro stesso device
              }
            }
            if (session.mode === 'scelta') {
              const mio = poolDi(id, st);
              persistStudent(id); persist();
              return json(res, 200, {
                ok: true, displayName: LC.displayName(st), phase: session.phase,
                // il pool campionato e SENZA angolo né soluzioni: `pubblico` è
                // l'unica porta, come `publicQuestions` per il quiz
                pool: SC.pubblico(mio), stato: statoDi(st), cfg: session.scelta,
                // ⚠️ i verdetti stanno sul SERVER: al rientro tornano di qui,
                // altrimenti un ricaricamento sbloccherebbe le domande già
                // corrette (e il contatore ripartirebbe da zero)
                verdetti: st.verdetti || {}
              });
            }
            persistStudent(id); persist();
            return json(res, 200, {
              ok: true, displayName: LC.displayName(st), phase: session.phase,
              nick: gruppoNick,   // 0134 B5: il nick con cui il telefono si fa riconoscere dopo (proposte, rientro)
              questions: LC.publicQuestions(questions), answers: st.answers || {},
              proposals: st.proposals || []   // Timeline Costruisci: ripresa proposte
            });
          }

          // ── studente (Costruisci): invia una proposta di data ──
          if (p === '/api/propose') {
            if (session.mode !== 'build') return json(res, 404, { error: 'not-build' });
            if (body.token !== session.token) return json(res, 403, { error: 'token' });
            const id = pid(body);
            const st = students[id];
            if (!st) return json(res, 404, { error: 'not-joined' });
            if (st.deviceId !== body.deviceId) return json(res, 403, { error: 'not-your-identity' });
            if (session.phase === 'closed') return json(res, 409, { error: 'closed' });
            const v = TC.validateProposal(body);
            if (!v.ok) return json(res, 422, { error: 'bad-proposal', details: v.errors });
            st.proposals = st.proposals || [];
            if (TC.countActive(st.proposals, id) >= (session.build ? session.build.maxProposals : 3)) {
              return json(res, 429, { error: 'proposal-cap' });
            }
            const bld = session.build || {};
            const flags = {};
            const key = TC.eventKey(v.clean);
            const dupPool = (bld.poolKeys || []).indexOf(key) >= 0;
            const dupProp = allProposals().some(pr => pr.status !== 'rejected' && TC.eventKey(pr) === key);
            if (dupPool || dupProp) flags.duplicate = true;
            if (Array.isArray(bld.sourceYears) && bld.sourceYears.indexOf(v.clean.anno) < 0) flags.yearNotInSources = true;
            const proposal = {
              id: 'pr_' + token(8), author: id, anno: v.clean.anno, evento: v.clean.evento,
              contesto: v.clean.contesto, gapYear: v.clean.gapYear,
              status: 'pending', flags: flags, ts: Date.now()
            };
            st.proposals.push(proposal);
            persistStudent(id);
            return json(res, 200, { ok: true, proposal: proposal });
          }

          // ── docente (Costruisci): approva/boccia una proposta ──
          if (p === '/api/review') {
            if (session.mode !== 'build') return json(res, 404, { error: 'not-build' });
            if (!isAdmin(body.adminToken)) return json(res, 403, { error: 'token' });
            const action = body.action === 'approve' ? 'approved' : body.action === 'reject' ? 'rejected' : null;
            if (!action) return json(res, 400, { error: 'bad-action' });
            let found = null, ownerId = null;
            Object.keys(students).forEach(sid => {
              (students[sid].proposals || []).forEach(pr => { if (pr.id === body.proposalId) { found = pr; ownerId = sid; } });
            });
            if (!found) return json(res, 404, { error: 'no-proposal' });
            if (found.status !== 'pending' && found.status !== action) return json(res, 409, { error: 'already-reviewed' });
            found.status = action;
            persistStudent(ownerId);
            return json(res, 200, { ok: true, proposal: Object.assign({ author: ownerId }, found) });
          }

          // ── studente («a scelta»): salva lo STATO intero ──
          // Non passa da /api/answer, ed è la ragione: qui non si salva «una
          // risposta» ma un percorso — le aree dichiarate, a che punto è, che
          // cosa gli ha acceso ogni domanda LETTA (anche quelle che non ha
          // preso) e le risposte. La view consegna già lo stato intero a ogni
          // salvataggio; spezzarlo in chiamate per-domanda vorrebbe dire
          // inventare una `answer` senza `qIdx`.
          // ⚠️ Ciò che arriva è del telefono: si tiene solo quello che il core
          // riconosce, e SOLO sul pool campionato di quello studente.
          if (p === '/api/stato') {
            if (session.mode !== 'scelta') return json(res, 404, { error: 'not-scelta' });
            if (body.token !== session.token) return json(res, 403, { error: 'token' });
            const id = pid(body);
            const st = students[id];
            if (!st) return json(res, 404, { error: 'not-joined' });
            if (st.deviceId !== body.deviceId) return json(res, 403, { error: 'not-your-identity' });
            if (session.phase === 'closed') return json(res, 409, { error: 'closed' });
            const poolMio = poolDi(id, st);
            const nuovo = SC.normalizzaStato(poolMio, body.stato);
            /* ⚠️ Le risposte già corrette non si riscrivono: il verdetto le ha
               chiuse. Si rimettono quelle vecchie sopra quelle in arrivo, invece
               di rifiutare tutto lo stato — qui il corpo è il PERCORSO intero, e
               rifiutarlo butterebbe anche le letture e le aree. */
            st.verdetti = st.verdetti || {};
            Object.keys(st.verdetti).forEach(function (k) {
              const prima = (st.stato && st.stato.risposte) ? st.stato.risposte[k] : null;
              if (prima) nuovo.risposte[k] = prima;
            });
            const identico = stessoSalvataggio(st.stato, nuovo, ['updatedAt']);
            st.stato = nuovo;
            st.stato.updatedAt = Date.now();
            // ⚠️ `dopoConsegna` = quello che si scrive NELLA schermata di esito
            // (il «perché no?»). Senza questo distinguo la consegna si annullava
            // a ogni tasto premuto, e la dashboard perdeva la spunta.
            // ⚠️ `identico` (0116): uno stato rispedito uguale a quello salvato
            // non è «ha ripreso a lavorare», è il ritardo della rete.
            if (!body.dopoConsegna && !identico) st.finishedAt = null;   // ha ripreso a lavorare
            persistStudent(id);
            const mioPool = poolDi(id, st);
            const n = SC.conteggio(mioPool, st.stato);
            /* Il verdetto della SOLA domanda che il client dichiara di aver
               appena risposto (`id`), e solo se è a scelta multipla: su una
               domanda aperta non c'è niente da correggere qui. */
            let verdetto = null;
            if (session.feedbackImmediato && body.id) {
              const idQ = String(body.id);
              if (st.verdetti[idQ]) verdetto = st.verdetti[idQ];   // già corretta: si ridà quello
              else {
                const v = mioPool.find(x => x.id === idQ);
                const ok = SC.corretta(v, (st.stato.risposte || {})[idQ]);
                if (ok !== null) {
                  verdetto = { esito: ok ? 'right' : 'wrong', punteggio: ok ? 1 : 0 };
                  if (!ok) verdetto.giusta = (v.opzioni || [])[v.giusta] || '';
                  if (v.spiegazione) verdetto.spiegazione = v.spiegazione;
                  st.verdetti[idQ] = verdetto;
                }
              }
              persistStudent(id);
            }
            return json(res, 200, { ok: true, conteggio: n, verdetto: verdetto });
          }

          // ── studente: salva una risposta (autosave, sovrascrivibile) ──
          if (p === '/api/answer') {
            if (body.token !== session.token) return json(res, 403, { error: 'token' });
            const id = pid(body);
            const st = students[id];
            if (!st) return json(res, 404, { error: 'not-joined' });
            if (st.deviceId !== body.deviceId) return json(res, 403, { error: 'not-your-identity' });
            if (session.phase === 'lobby') return json(res, 409, { error: 'not-running' });
            if (session.phase === 'closed') return json(res, 409, { error: 'closed' });
            const qIdx = Number(body.qIdx);
            const q = questions.find(x => x.idx === qIdx);
            if (!q) return json(res, 400, { error: 'bad-question' });
            const a = LC.cleanAnswer(q, body);
            if (!a) return json(res, 400, { error: 'bad-answer' });
            st.answers = st.answers || {};
            /* ⚠️ Una risposta GIÀ CORRETTA è definitiva, e la regola vive QUI —
               non nel telefono. Col verdetto in mano si poteva tirare a caso,
               leggere la soluzione e riscrivere: il report del docente dava
               100%. Il blocco lato client resta (è l'interfaccia), ma non è lui
               a difendere il dato. Vale anche per «Salta», che cancellava una
               risposta giusta. */
            const vecchia = st.answers[qIdx];
            if (session.feedbackImmediato && vecchia && vecchia.verdetto) {
              return json(res, 409, { error: 'already-graded', verdetto: vecchia.verdetto });
            }
            const identica = stessoSalvataggio(vecchia, a, ['updatedAt', 'verdetto']);
            a.updatedAt = Date.now();
            const v = verdettoSu(q, a);
            if (v) a.verdetto = v;             // viaggia col rientro: il join riconsegna `answers`
            st.answers[qIdx] = a;              // Indietro = sovrascrittura (finché non è corretta)
            // ⚠️ `identica` (0116): la stessa risposta rispedita dal telefono
            // (`scheduleRetry`) dopo la consegna non la riapre.
            if (!identica) st.finishedAt = null;   // ha ripreso a rispondere
            persistStudent(id);
            return json(res, 200, { ok: true, saved: qIdx, answered: Object.keys(st.answers).length,
              verdetto: v });
          }

          // ── studente: consegna (può ancora riaprire fino a chiusura) ──
          if (p === '/api/finish') {
            if (body.token !== session.token) return json(res, 403, { error: 'token' });
            const id = pid(body);
            const st = students[id];
            if (!st) return json(res, 404, { error: 'not-joined' });
            if (st.deviceId !== body.deviceId) return json(res, 403, { error: 'not-your-identity' });
            st.finishedAt = new Date().toISOString();
            if (session.mode === 'scelta') {
              // l'ultimo stato viaggia con la consegna (l'ultimo autosave può
              // non essere partito: 600ms di debounce contro un tocco)
              if (body.stato) st.stato = SC.normalizzaStato(poolDi(id, st), body.stato);
              persistStudent(id);
              const mio = poolDi(id, st);
              const cfg = session.scelta || SC.normalizzaCfg({});
              // il profilo dice gli ANGOLI: esce solo ora, e solo se il docente
              // ha lasciato acceso il reveal — prima della consegna l'angolo
              // resta sul server come le soluzioni del quiz
              const rivela = !!cfg.reveal;
              return json(res, 200, {
                ok: true, reveal: rivela,
                /* ⚠️ 0116, gate del 21/10: col profilo spento (la modalità semplice) il
                   telefono diceva «0 risposte scritte su 0 domande». Il CONTEGGIO non
                   parla di angoli: viaggia sempre, senza le righe dei tagli. */
                profilo: rivela ? SC.profilo(mio, statoDi(st)) : { righe: [], conteggio: SC.conteggio(mio, statoDi(st)) },
                // ⚠️ anche l'evitata esce da `SC.pubblico`: è la domanda che lo
                // studente sta per RIAPRIRE col secondo giro, e mandargliela
                // grezza vorrebbe dire mandargli la soluzione. L'angolo sì: a
                // consegna fatta è il senso del reveal.
                evitata: (rivela && (cfg.perche_no || cfg.secondo_giro)) ? (function (v) {
                  return v ? Object.assign(SC.pubblico([v])[0], { angle: v.angle || '' }) : null;
                }(SC.evitata(mio, statoDi(st), id))) : null
              });
            }
            persistStudent(id);
            // Feedback immediato: il risultato dello studente (solo il SUO), con soluzioni
            // se il docente ha attivato revealAnswers. Le soluzioni non erano mai state
            // inviate durante il gioco (publicQuestions le strippa).
            const result = LC.computeStudentResult(questions, st, { reveal: session.revealAnswers });
            return json(res, 200, { ok: true, revealAnswers: !!session.revealAnswers, result });
          }

          // ── docente: cambia fase (avvia le domande) ──
          if (p === '/api/phase') {
            if (!isAdmin(body.adminToken)) return json(res, 403, { error: 'token' });
            if (body.phase === 'running' && session.phase === 'lobby') {
              session.phase = 'running';
              session.runningAt = new Date().toISOString();
              if (session.durationMin > 0) session.endsAt = new Date(Date.now() + session.durationMin * 60000).toISOString();
              persist(); armTimer();
              return json(res, 200, { ok: true, phase: session.phase, endsAt: session.endsAt });
            }
            return json(res, 400, { error: 'bad-phase' });
          }

          // ── docente: sblocca un'identità (device staccato) ──
          if (p === '/api/release') {
            if (!isAdmin(body.adminToken)) return json(res, 403, { error: 'token' });
            const id = LC.identityKey(body.emojiKey, body.num);
            if (students[id]) { students[id].deviceId = null; persistStudent(id); persist(); }
            return json(res, 200, { ok: true });
          }

          // ── docente: chiudi la sessione (genera i report) ──
          if (p === '/api/close') {
            if (!isAdmin(body.adminToken)) return json(res, 403, { error: 'token' });
            closeSession();
            return json(res, 200, { ok: true, phase: session.phase });
          }

          return json(res, 404, { error: 'no-such-api' });
        });
      }
      return json(res, 404, { error: 'no-such-api' });
    }

    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    serveStatic(p, res);
  });

  return {
    listen(port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host || '0.0.0.0', () => resolve(server.address().port));
      });
    },
    stop() { if (closeTimer) clearTimeout(closeTimer); return new Promise(r => server.close(r)); },
    closeSession,   // esposto per test/uso diretto
    state() {
      return {
        session: {
          name: session.name, activity: session.activity, className: session.className,
          token: session.token, adminToken: session.adminToken,
          phase: session.phase, startedAt: session.startedAt, endsAt: session.endsAt
        },
        questionCount: questions.length,
        joined: Object.keys(students).length,
        roster: roster.length
      };
    }
  };
}

// ═══════════════════════════ SERVER MATERIALI ══════════════════════════════
// Nessun login: il token nel QR è l'unico gate. Serve solo i file in <dir>/materials.
function createMaterialsServer(opts) {
  const repoRoot = opts.repoRoot;
  const dir = opts.dir;
  const filesDir = path.join(dir, 'materials');
  fs.mkdirSync(filesDir, { recursive: true });
  const serveStatic = makeServeStatic(repoRoot);
  const sessionFile = path.join(dir, 'session.json');
  /* ── Lo scambio con MappAI studente (7/9) ─────────────────────────────────
     Un VAULT esposto per sessione (manifest in memoria e in <dir>/vault.json,
     crash-safe come session.json): l'app studente legge `/api/vault` e scarica
     i file uno a uno da `/vault/<rel>` — solo i rel ELENCATI, mai un cammino
     libero. E `POST /api/consegna`: l'allievo manda il PDF delle risposte (o
     l'HTML della prova, i record di studio: `CONSEGNA_FORMATI`), che finisce
     nel vault del docente in Consegne/<studente>/. `opts.scambio:false`
     spegne tutto (kill-switch dal renderer). */
  const scambio = opts.scambio !== false;
  const vaultFile = path.join(dir, 'vault.json');
  const CONSEGNA_CAP = 20 * 1024 * 1024;
  let vault = null;                 // { nome, dir, classe, materia, rootNodeLabel, files:[{rel,size,sha1}] }
  let vaultSet = new Set();
  if (scambio && fs.existsSync(vaultFile) && !opts.fresh) {
    try { vault = JSON.parse(fs.readFileSync(vaultFile, 'utf8')); vaultSet = new Set((vault.files || []).map(f => f.rel)); } catch (e) { vault = null; }
  }
  function esponiVault(v) {
    if (!scambio || !v || !v.dir || !fs.existsSync(v.dir)) return null;
    const files = [];
    (function walk(abs, rel) {
      let ents = []; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return; }
      ents.forEach(ent => {
        const r = rel ? rel + '/' + ent.name : ent.name;
        if (ent.isDirectory()) { if (ent.name.charAt(0) !== '.') walk(path.join(abs, ent.name), r); return; }
        if (!ent.isFile()) return;
        const ok = FC.relVaultStudente(r); if (!ok) return;
        try {
          const buf = fs.readFileSync(path.join(abs, ent.name));
          files.push({ rel: ok, size: buf.length, sha1: crypto.createHash('sha1').update(buf).digest('hex') });
        } catch (e) { /* illeggibile: non si elenca */ }
      });
    })(v.dir, '');
    files.sort((a, b) => a.rel.localeCompare(b.rel));
    vault = {
      schema: 'mappai-vault-manifest@1', nome: String(v.nome || path.basename(v.dir)), dir: v.dir,
      classe: v.classe || null, materia: v.materia || null, rootNodeLabel: v.rootNodeLabel || '',
      totale: files.reduce((n, f) => n + f.size, 0), files
    };
    vaultSet = new Set(files.map(f => f.rel));
    try { fs.writeFileSync(vaultFile, JSON.stringify(vault, null, 2)); } catch (e) { /* solo memoria */ }
    return manifestPubblico();
  }
  function manifestPubblico() {
    if (!vault) return null;
    const { dir: _d, ...pub } = vault;   // la cartella del Mac non viaggia
    return pub;
  }
  /* la consegna: nome sicuro, formato ammesso, mai sovrascrivere */
  function scriviConsegna(b) {
    const ident = FC.identitaStudente(b.numero != null ? b.numero : (b.studente && b.studente.numero), b.classe != null ? b.classe : (b.studente && b.studente.classe));
    if (!ident) return { code: 400, body: { error: 'studente' } };
    const nome = path.basename(String(b.nome || '')).replace(/^\.+/, '');
    if (!nome || !/^[^\/\\]+$/.test(nome) || FC.safeName(nome, '') !== nome) return { code: 400, body: { error: 'nome' } };
    /* i caratteri di DIREZIONE (bidi) rovesciano il nome a schermo: «compito\u202Efdp.html»,
       HTML vero, nel Finder si legge «compitolmth.pdf» (25/9, dalla revisione del ramo) */
    if (/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(nome)) return { code: 400, body: { error: 'nome' } };
    const formato = CONSEGNA_FORMATI[path.extname(nome).toLowerCase()];
    if (!formato) return { code: 415, body: { error: 'formato' } };
    if (typeof b.base64 !== 'string' || !b.base64) return { code: 400, body: { error: 'contenuto' } };
    /* il vault si cerca per NOME, e un nome è un segmento solo: con `../..`
       `findVaultDirByName` usciva da Mappe verso qualunque cartella con un index.yaml */
    const nomeVault = String(b.vault || '');
    if (!nomeVault || /[\/\\\u0000]/.test(nomeVault) || nomeVault === '.' || nomeVault === '..') return { code: 404, body: { error: 'vault' } };
    const vaultDir = opts.vaultDir ? opts.vaultDir(nomeVault) : null;
    if (!vaultDir || !fs.existsSync(vaultDir)) return { code: 404, body: { error: 'vault' } };
    const buf = Buffer.from(b.base64, 'base64');
    if (!buf.length) return { code: 400, body: { error: 'contenuto' } };
    if (!formato(buf)) return { code: 415, body: { error: 'formato' } };
    const cart = path.join(vaultDir, FC.CONSEGNE, ident.id);
    let gia = 0;
    try { gia = fs.readdirSync(cart).filter(f => f.charAt(0) !== '.').length; } catch (e) { gia = 0; }   // cartella nuova
    if (gia >= CONSEGNE_PER_ALLIEVO) return { code: 400, body: { error: 'troppe-consegne' } };
    fs.mkdirSync(cart, { recursive: true });
    const sess = FC.safeName(String(b.sessione || ''), '');
    const base = (sess ? sess + ' - ' : '') + nome;
    const ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
    let fin = base, n = 2;
    while (fs.existsSync(path.join(cart, fin))) { fin = stem + ' (' + n + ')' + ext; n++; }
    fs.writeFileSync(path.join(cart, fin), buf);
    const rel = FC.CONSEGNE + '/' + ident.id + '/' + fin;
    const info = { ok: true, rel, size: buf.length, studente: ident.id, vault: nomeVault, vaultDir };
    if (opts.onConsegna) { try { opts.onConsegna(info); } catch (e) { /* il renderer non c'è */ } }
    return { code: 200, body: { ok: true, rel, size: buf.length, studente: ident.id } };
  }

  let session;
  if (fs.existsSync(sessionFile) && !opts.fresh) {
    session = JSON.parse(fs.readFileSync(sessionFile, 'utf8')).session;
  } else {
    session = {
      schema: 'mappai-live-materials@1',
      name: (opts.session && opts.session.name) || 'Materiali',
      token: token(10), adminToken: token(16),
      startedAt: new Date().toISOString()
    };
    fs.writeFileSync(sessionFile, JSON.stringify({ schema: 'mappai-live-materials@1', session }, null, 2));
  }

  function listFiles() {
    return fs.readdirSync(filesDir).filter(f => !f.startsWith('.')).map(f => {
      const st = fs.statSync(path.join(filesDir, f));
      return { file: f, size: st.size, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
  }

  const server = http.createServer((req, res) => {
    const u = urlDi(req, res); if (!u) return;
    const p = u.pathname;
    /* CORS: l'app studente chiama da `capacitor://localhost`, un'origine che
       non si può prevedere per IP; il gate resta il token. */
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    /* `s` = il token, oppure `<token>-<chiave>`: il QR «Vault su iPad» nomina la
       mappa (0109). Il vault va solo alla chiave della mappa esposta ADESSO: il QR
       di un documento, quello di A dopo B o dopo un riavvio non la portano. */
    const s = u.searchParams.get('s') || '';
    const conChiave = s.indexOf(session.token + '-') === 0 && /^[a-z0-9]{1,7}$/.test(s.slice(session.token.length + 1));
    const tokenOk = s === session.token || s === session.adminToken || conChiave;
    const vaultOk = !!vault && (s === session.adminToken || s === session.token + '-' + FC.chiaveVault(vault.nome));

    if (p === '/') {
      res.writeHead(302, { Location: '/public/live/materials.html?s=' + session.token });
      res.end(); return;
    }

    if (p === '/api/vault' && req.method === 'GET') {
      if (!tokenOk) return json(res, 403, { error: 'token' });
      if (!scambio || !vaultOk) return json(res, 404, { error: 'nessun-vault' });
      return json(res, 200, manifestPubblico());
    }
    if (p.startsWith('/vault/') && req.method === 'GET') {
      if (!tokenOk) { res.writeHead(403); res.end('forbidden'); return; }
      let rel = ''; try { rel = decodeURIComponent(p.slice('/vault/'.length)); } catch (e) { rel = ''; }
      if (!scambio || !vaultOk || !vaultSet.has(rel)) { res.writeHead(404); res.end('not found'); return; }
      const file = path.join(vault.dir, ...rel.split('/'));
      if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(file)); return;
    }
    if (p === '/api/consegna' && req.method === 'POST') {
      if (!tokenOk) return json(res, 403, { error: 'token' });
      if (!scambio) return json(res, 404, { error: 'scambio-spento' });
      let chiuso = false;
      req.on('close', () => { if (!chiuso && req.destroyed && !res.headersSent) { try { json(res, 413, { error: 'troppo-grande' }); } catch (e) { } } });
      return readBody(req, (err, b) => {
        chiuso = true;
        if (err) return json(res, 400, { error: 'json' });
        const r = scriviConsegna(b || {});
        return json(res, r.code, r.body);
      }, CONSEGNA_CAP);
    }

    if (p === '/api/materials' && req.method === 'GET') {
      if (!tokenOk) return json(res, 403, { error: 'token' });
      return json(res, 200, { name: session.name, files: listFiles() });
    }

    // download: solo basename dentro filesDir (traversal impossibile per costruzione)
    if (p.startsWith('/files/') && req.method === 'GET') {
      if (!tokenOk) { res.writeHead(403); res.end('forbidden'); return; }
      let name = '';   // un `%` monco fa lanciare decodeURIComponent: stesso guasto di `new URL`
      try { name = path.basename(decodeURIComponent(p.slice('/files/'.length))); }
      catch (e) { res.writeHead(400); res.end('bad request'); return; }
      const file = path.join(filesDir, name);
      if (!file.startsWith(filesDir) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      const ext = path.extname(file).toLowerCase();
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' };
      // ?inline=1 → anteprima nel browser (pagina file.html); default = download
      const inline = u.searchParams.get('inline') === '1';
      if (ext !== '.html' && !inline) headers['Content-Disposition'] = dispositionAllegato(name);
      res.writeHead(200, headers);
      res.end(fs.readFileSync(file)); return;
    }

    if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
    serveStatic(p, res);
  });

  return {
    listen(port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host || '0.0.0.0', () => resolve(server.address().port));
      });
    },
    stop() { return new Promise(r => server.close(r)); },
    filesDir,
    esponiVault,
    state() {
      return {
        session: { name: session.name, token: session.token, adminToken: session.adminToken, startedAt: session.startedAt },
        files: listFiles(),
        vault: vault ? { nome: vault.nome, rootNodeLabel: vault.rootNodeLabel, n: vault.files.length, totale: vault.totale } : null
      };
    }
  };
}

module.exports = { createLiveServer, createMaterialsServer };
