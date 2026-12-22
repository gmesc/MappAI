'use strict';
/*
 * allargamento-0134.test.js — i quindici lavori dell'allargamento del packet 0134 (1/11/2026, dal gate di Giacomo).
 * A = finestre del docente, B = pagine degli allievi dopo «Entra», C = Chiedi e Rispondi. Dove si può, il server vero
 * con una sessione finta; altrove la pagina o il modulo letti come testo (le pagine girano nel browser).
 */
const { test, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const leggi = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const CC = require(path.join(ROOT, 'public', 'js', 'mappai-collab-core.js'));
const LC = require(path.join(ROOT, 'public', 'js', 'mappai-live-core.js'));

const _cartelleTmp = [];
function tmpDir(p) { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); _cartelleTmp.push(d); return d; }
after(() => { _cartelleTmp.forEach(d => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} }); });

/* il corpo di una funzione dichiarata `function nome(` in un sorgente, fino alla graffa che la chiude */
function corpo(src, nome) {
  const i = src.indexOf('function ' + nome + '(');
  assert.ok(i >= 0, 'manca la funzione ' + nome);
  let j = src.indexOf('{', i), prof = 0;
  for (; j < src.length; j++) {
    if (src[j] === '{') prof++;
    else if (src[j] === '}' && --prof === 0) break;
  }
  return src.slice(i, j + 1);
}

const { createCollabServer } = require(path.join(ROOT, 'collab-server.js'));
const { createLiveServer } = require(path.join(ROOT, 'live-server.js'));
const { createTutorServer } = require(path.join(ROOT, 'tutor-server.js'));
async function conServer(srv, fn) {
  const port = await srv.listen(0, '127.0.0.1');
  const st = srv.state().session;
  const api = (p, body) => fetch('http://127.0.0.1:' + port + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
    .then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
  try { await fn(api, st.token, st.adminToken, port); } finally { await srv.stop(); }
}
const ROSTER = [{ emojiKey: 'panda', num: '08', name: '' }, { emojiKey: 'volpe', num: '01', name: '' }];

// ── A: le finestre del docente ──────────────────────────────────────────────

test('A1: Mappa LIVE parte in vista MAPPA con lo slider su L0, e alla fine il livello torna com\'era', () => {
  const src = leggi('public/js/mappai-collab-teacher.js');
  const v = corpo(src, 'vistaDiLancio');
  assert.ok(/tornaAllaMappa\(\)/.test(v) && /layoutMode\s*!==\s*'default'/.test(v), 'vista MAPPA solo se serve');
  assert.ok(/onLevelSliderInput\(0\)/.test(v) && /CT\._lancio/.test(v), 'slider su L0, stato salvato a parte');
  assert.ok(!/CT\._prevDepth\s*=/.test(v), 'non usa lo stato del «SOLO»');
  const d = corpo(src, 'doStart');
  assert.ok(d.indexOf('vistaDiLancio()') > 0 && d.indexOf('vistaDiLancio()') < d.indexOf('showDashboard()'), 'doStart → vistaDiLancio');
  assert.ok(/rimettiLivelloDiLancio\(\)/.test(corpo(src, 'stopSession')), 'stopSession rimette il livello');
});

test('A2: Mappa LIVE individuale — /api/status manda gli allievi; chi entra è «🐼 08»', async () => {
  await conServer(createCollabServer({ repoRoot: ROOT, dir: tmpDir('a2-'), session: { name: 'P', rootLabel: 'R', className: '4R', loginMode: 'individual' }, roster: ROSTER }),
    async (api, tok, admin) => {
      let s = (await api('/api/status?admin=' + admin)).body;
      assert.strictEqual(s.loginMode, 'individual');
      assert.deepStrictEqual(s.roster.map(r => [r.emoji, r.num, r.joined]), [['🐼', '08', false], ['🦊', '01', false]]);
      assert.strictEqual((await api('/api/join', { token: tok, deviceId: 'd1', emojiKey: 'panda', num: '08' })).status, 200);
      s = (await api('/api/status?admin=' + admin)).body;
      assert.deepStrictEqual(s.roster.map(r => r.joined), [true, false]);
      assert.strictEqual(s.groups[0].emojiLabel, '🐼 08');
    });
  const src = leggi('public/js/mappai-collab-teacher.js');
  assert.ok(/'cl_students', 'Allievi'/.test(src), 'il titolo «Allievi»');
  assert.ok(/allieviHtml\(\)/.test(corpo(src, 'groupsHtml')) && /ML\.rigaAllievo\(/.test(corpo(src, 'allieviHtml')), 'le righe degli allievi sono quelle del quiz');
});

test('A3: «Costruisci la timeline» — la colonna degli allievi della «Sessione live», una fonte', async () => {
  const lt = leggi('public/js/mappai-live-teacher.js');
  assert.ok(/rigaAllievo:\s*rigaAllievo|MappAILive\.rigaAllievo\s*=/.test(lt), 'rigaAllievo esportata');
  assert.ok(/rigaAllievo\(/.test(corpo(lt, 'renderRoster')), 'il quiz usa la stessa riga');
  const tt = leggi('public/js/mappai-timeline-teacher.js');
  const db = corpo(tt, '_buildDashboard');
  assert.ok(/tl-rosterlist/.test(db) && /tl_students/.test(db), 'la colonna «Allievi»');
  assert.ok(/MappAILive\.rigaAllievo/.test(tt), 'le righe dal modulo del quiz');
  // i dati: a singoli le proposte per allievo, a gruppi i gruppi entrati
  await conServer(createLiveServer({ repoRoot: ROOT, dir: tmpDir('a3-'), session: { name: 'P', activity: 'timeline', className: '4R', mode: 'build', materiale: 'Timeline' }, roster: ROSTER, questions: [] }),
    async (api, tok, admin) => {
      assert.strictEqual((await api('/api/join', { token: tok, deviceId: 'd1', emojiKey: 'panda', num: '08' })).status, 200);
      const s = (await api('/api/status?admin=' + admin)).body;
      assert.strictEqual(s.roster[0].joined, true);
      assert.strictEqual(s.roster[0].answered, 0, 'in Costruisci «risposte» = proposte');
    });
});

test('A4: «Chiudi e apri report» chiede conferma come il quiz', () => {
  const c = corpo(leggi('public/js/mappai-timeline-teacher.js'), '_closeBuild');
  assert.ok(/MappAIModal/.test(c) && /\.conferma\(/.test(c), 'MappAIModal.conferma');
  assert.ok(/lv_close_confirm/.test(c) && /Chiudere la sessione e generare i report\?/.test(c), 'le parole del quiz');
});

test('A5: sotto il QR niente 169.254.x.x (lanUrls in main.js, una fonte per tutti i server)', () => {
  const f = corpo(leggi('main.js'), 'lanUrls');
  // l'elenco nasce in un altro contesto: si confronta per valore (un Array di vm non è l'Array di qui)
  const giro = (ifaces) => Array.from(vm.runInNewContext('(' + f + ')(8766)', { os: { networkInterfaces: () => ifaces } }));
  assert.deepStrictEqual(giro({ en0: [{ family: 'IPv4', internal: false, address: '172.20.10.2' }], bridge0: [{ family: 'IPv4', internal: false, address: '169.254.3.140' }] }),
    ['http://172.20.10.2:8766']);
  assert.deepStrictEqual(giro({ bridge0: [{ family: 'IPv4', internal: false, address: '169.254.3.140' }] }), ['http://localhost:8766'], 'resta il ripiego');
});

test('A6: un set con una domanda incompleta dice quale domanda e che cosa le manca', () => {
  const src = leggi('public/js/mappai-live-teacher.js');
  const f = corpo(src, 'motivoScarto');
  const DE = require(path.join(ROOT, 'public', 'js', 'mappai-docedit-core.js'));
  const motivo = vm.runInNewContext('(' + f + ')', { window: { MappAIDocEdit: DE }, LC, t: (k, x) => x });
  assert.strictEqual(motivo({ q: 'Quando?', options: ['1939', '1945'], correct: '1939' }, 'mc'), '');
  assert.match(motivo({ q: 'Quando?', options: ['1939', '1945'], correct: '' }, 'mc'), /manca la risposta giusta/);
  assert.match(motivo({ q: 'Quando?', options: ['1939', ''], correct: '1939' }, 'mc'), /almeno due opzioni/);
  assert.match(motivo({ q: '', options: ['a', 'b'], correct: 'a' }, 'mc'), /manca il testo/);
  assert.strictEqual(motivo({ q: 'Quando?', a1: '1939', a2: '1945', correct: '1939' }, 'mc'), '', 'la forma a1..aN si accetta');
  assert.ok(/Domanda \{n\}/.test(src) && /lv_set_scarto/.test(src), 'il messaggio nomina la domanda');
});

// ── B: le pagine degli allievi dopo «Entra» ─────────────────────────────────

test('B1: la barra resta sopra la tastiera (visualViewport) nel quiz/timeline e nelle Domande aperte', () => {
  ['public/live/student.html', 'public/live/scelta.html'].forEach(p => {
    const h = leggi(p);
    assert.ok(/window\.visualViewport/.test(h) && /addEventListener\('resize'/.test(h), p);
  });
});

test('B2: una barra sola — ‹ n/N › come le Domande aperte; via «Salta» e la barra colorata', () => {
  const h = leggi('public/live/student.html');
  assert.ok(!/id="skip"/.test(h) && !/id="pprogress"/.test(h), 'via Salta e la barra colorata');
  assert.ok(/<button id="back"[^>]*>‹<\/button>/.test(h) && /<button id="next"[^>]*>›<\/button>/.test(h) && /id="pnum"/.test(h), '‹ n/N ›');
  assert.ok(/id="ptimer"/.test(h) && /id="sync"/.test(h), 'timer e salvataggio restano in alto');
  assert.ok(/skipped = true/.test(corpo(h, 'avanti')), '«›» senza risposta vale come Salta');
});

test('B3: nelle Domande aperte il campo della risposta prende il carattere della pagina', () => {
  assert.match(leggi('public/live/scelta.html'), /textarea,\s*button\s*\{[^}]*font:\s*inherit/);
});

test('B4: le Domande aperte aspettano «Avvia domande» del docente', () => {
  const h = leggi('public/live/scelta.html');
  assert.ok(/id="attesa"/.test(h), 'la sala d\'attesa');
  const e = corpo(h, 'entra');
  assert.ok(/phase/.test(e) && /'running'/.test(e), 'entra guarda la fase');
  assert.ok(/\/api\/session\?s=/.test(corpo(h, 'aspettaAvvio')) && /2500/.test(corpo(h, 'aspettaAvvio')), 'chiede la fase ogni 2,5 s');
});

test('B5: «Costruisci la timeline» a gruppi con le tre emoji; il nome libero resta per le sessioni di prima', async () => {
  await conServer(createLiveServer({ repoRoot: ROOT, dir: tmpDir('b5-'), session: { name: 'P', activity: 'timeline', className: '4R', mode: 'build', loginMode: 'group', materiale: 'Timeline' }, roster: ROSTER, questions: [] }),
    async (api, tok) => {
      const s = (await api('/api/session?s=' + tok)).body;
      assert.deepStrictEqual(s.groupEmoji.map(f => f.items.length), [4, 4, 4]);
      const j = await api('/api/join', { token: tok, deviceId: 'd1', combo: ['volpe', 'fragola', 'razzo'] });
      assert.strictEqual(j.status, 200);
      assert.strictEqual(j.body.nick, 'volpe-fragola-razzo');
      assert.strictEqual((await api('/api/join', { token: tok, deviceId: 'd2', combo: ['volpe', 'drago', 'razzo'] })).status, 400);
      assert.strictEqual((await api('/api/join', { token: tok, deviceId: 'd3', nick: 'I Galli' })).status, 200, 'il nome libero di prima');
      const p = await api('/api/propose', { token: tok, deviceId: 'd1', nick: 'volpe-fragola-razzo', anno: 1939, evento: 'Mobilitazione generale' });
      assert.ok(p.status === 200 || p.status === 201, 'la proposta del gruppo a emoji passa: ' + p.status);
    });
  assert.match(leggi('public/live/timeline-build.html'), /'gruppo-emoji'/);
  assert.match(leggi('public/js/mappai-timeline-teacher.js'), /'A gruppi \(tre emoji\)'/);
});

// ── C: Chiedi e Rispondi ────────────────────────────────────────────────────

const TUTOR = 'public/tutor/student.html';

test('C1: Chiedi e Rispondi apre su «Scrivi», senza aprire la tastiera da sola', () => {
  const h = leggi(TUTOR);
  assert.ok(/switchTab\('write', true\)/.test(corpo(h, 'enterApp')));
  assert.ok(/!senzaFuoco/.test(corpo(h, 'switchTab')));
});

test('C2: tutto più grande — corpo 16, messaggi, consegna e campi 18, bottone d\'invio ≥ 56', () => {
  const h = leggi(TUTOR);
  assert.match(h, /body \{[^}]*font-size: 16px/);
  ['\\.turn', '#msg-input', '#draft', '#brief'].forEach(s => assert.match(h, new RegExp(s + ' \\{[^}]*font-size: 18px'), s));
  assert.match(h, /#send-btn \{[^}]*min-width: 56px[^}]*min-height: 56px/);
});

test('C3: i bottoni 🔊 sulle risposte del tutor e sulla consegna, con la voce del quiz', async () => {
  const h = leggi(TUTOR);
  assert.ok(h.includes('<script src="/public/js/mappai-quiz-mc-view.js?v=0112"></script>'), 'la voce del quiz');
  assert.ok(/MappAIQuizMcView\.parla/.test(h), 'parla');
  assert.ok(/class="tts"/.test(corpo(h, 'addTurn')) || /'tts'/.test(corpo(h, 'addTurn')), '🔊 sulle risposte');
  assert.ok(/id="brief-tts"/.test(h), '🔊 sulla consegna');
  await conServer(createTutorServer({ repoRoot: ROOT, dir: tmpDir('c3-'), session: { name: 'P', className: '4R', topic: { kind: 'map', id: '', label: '' }, mode: 'socratic', cap: 3, provider: 'google', model: 'x', maxTokens: 400 },
    secrets: { apiKey: 'K', systemInstruction: 'S' }, roster: ROSTER, callModel: async () => ({ text: '' }) }), async (api, tok, admin, port) => {
    const r = await fetch('http://127.0.0.1:' + port + '/public/js/mappai-quiz-mc-view.js?v=0112');
    assert.strictEqual(r.status, 200);
    assert.notStrictEqual((await fetch('http://127.0.0.1:' + port + '/public/js/mappai-quiz-mc-view.js.bak')).status, 200);
  });
});

test('C4: il bottone d\'invio mostra le domande rimaste, «➤ N», e scende', () => {
  const u = corpo(leggi(TUTOR), 'updateCounter');
  assert.ok(/S\.cap - S\.used/.test(u), 'N = cap - usate');
  assert.ok(/'➤ ' \+/.test(u) && /aria-label/.test(u), '«➤ N» con l\'etichetta per la sintesi vocale');
});

/* ── D19 (Giacomo, 1/11: «questo tipo di finestra va applicato a tutte le attività live») ─────────────────────────── */
const LIVE_T = 'public/js/mappai-live-teacher.js', TL_T = 'public/js/mappai-timeline-teacher.js', TQ_T = 'public/js/mappai-tutor-teacher.js';

test('D19: una finestra mobile sola, quella di Mappa LIVE — larga, senza velo, «–» la stringe alla barra; i modali di prima con l\'interruttore', () => {
  const s = leggi(LIVE_T);
  const f = corpo(s, 'finestraMobile');
  assert.ok(f.includes('min(760px,94vw)'), 'larga come Mappa LIVE (D18)');
  assert.ok(/right:18px;bottom:24px/.test(f), 'in basso a destra; il fondo alla riga della barra del canvas (bottom-6, 2/11)');
  assert.ok(/\.fm-head'\)\.ondblclick/.test(f) && /closest\('button'\)/.test(f), 'doppio clic sulla barra: collassa o riapre (2/11)');
  assert.ok(!f.includes('mm-velo') && !f.includes('MappAIVelo') && !f.includes('inset:0'), 'niente velo: la mappa resta usabile');
  assert.ok(/'auto'/.test(f) && /display = /.test(f), '«–» nasconde il corpo e stringe la finestra');
  assert.ok(f.includes("'mappai_live_legacy_modal'") && /=== '1'\) return null/.test(f), 'l\'interruttore dei modali di prima');
  assert.ok(/MappAILive\.finestraMobile = finestraMobile/.test(s), 'esportata: una fonte per quiz, timeline e Chiedi e Rispondi');
  // Mappa LIVE è il modello: le sue misure restano quelle
  const fp = leggi('public/js/mappai-collab-teacher.js');
  assert.ok(fp.includes("bottom:24px;z-index:9985;width:min(760px,94vw);max-height:calc(100vh - 42px)"), 'Mappa LIVE: stessa riga di fondo');
  assert.ok(/\.cl-fp-head'\)\.ondblclick/.test(fp), 'Mappa LIVE: doppio clic sulla barra');
});

test('D19: Quiz, Domande aperte e Completa la timeline — la sessione in corso nella finestra mobile; via «Stacca»', () => {
  const s = leggi(LIVE_T);
  const d = corpo(s, 'openDashboard');
  assert.ok(/finestraMobile\(\{\s*id: 'live-hub-modal'/.test(d), 'lo stesso id: closeModal, polling e × restano quelli');
  assert.ok(/onX: chiudiOChiedi/.test(d), 'la × chiede come oggi');
  assert.ok(/\|\|\s*modal\(/.test(d), 'con l\'interruttore, il modale di prima');
  const r = corpo(s, 'renderActions');
  assert.ok(/lv-detach/.test(r) && /mm-velo/.test(r), '«Stacca» solo nel modale di prima');
});

test('D19: Costruisci la timeline — la sessione nella finestra mobile, lo stesso id del pannello', () => {
  const d = corpo(leggi(TL_T), '_buildDashboard');
  assert.ok(/finestraMobile\(\{\s*id: 'tl-live-modal'/.test(d), 'finestra mobile, id di sempre');
  assert.ok(/_xBuild\(info, chiusa\)/.test(d), 'la × di sempre');
  assert.ok(/\|\|\s*modal\(/.test(d), 'con l\'interruttore, il modale di prima');
});

test('D19: Chiedi e Rispondi — la sessione nella finestra mobile; «Chiudi e genera report» chiede conferma (A4)', () => {
  const s = leggi(TQ_T);
  const i = s.indexOf('TT.openDashboard = function'), d = s.slice(i, s.indexOf('};', s.indexOf('startPolling();', i)) + 2);
  assert.ok(/finestraMobile\(\{\s*id: 'tutorq-modal'/.test(d), 'finestra mobile, id di sempre');
  assert.ok(/onX: chiediUscita/.test(d), 'la × chiede che cosa lasciare acceso, come oggi');
  assert.ok(/\|\|\s*modal\(/.test(d), 'con l\'interruttore, il modale di prima');
  const c = corpo(s, 'confermaTermina');
  assert.ok(/\.conferma\(/.test(c) && /Chiudere la sessione e generare i report\?/.test(c), 'la conferma del quiz');
  assert.ok(/#tq-end'\)\.onclick = confermaTermina/.test(d), 'il bottone rosso passa dalla conferma');
});

test('gate col telefono: «Indietro» di «Avvia quiz live» torna a «Avvia un\'attività live»', () => {
  const s = leggi(LIVE_T);
  assert.ok(/openLiveFromSet\(set, openLiveSetup\)/.test(s), 'dalla scelta, con la strada del ritorno');
  assert.ok(/function openLiveFromSet\(set, indietro\)/.test(s));
  assert.ok(/#lvs-back'\)\.onclick = function \(\) \{ closeModal\(\); if \(typeof indietro === 'function'\) indietro\(\); \}/.test(s), 'Indietro chiude e torna');
});

test('gate col telefono: «1 gruppo», «1 proposta» nella colonna degli allievi di «Costruisci»', () => {
  const c = corpo(leggi(TL_T), '_renderAllievi');
  const prop = new Function('_t', c.slice(c.indexOf('function prop('), c.indexOf('}', c.indexOf('function prop(')) + 1) + '; return prop;')((k, f) => f);
  assert.strictEqual(prop(1), '1 proposta');
  assert.strictEqual(prop(0), '0 proposte');
  assert.strictEqual(prop(3), '3 proposte');
  assert.ok(/=== 1 \? _t\('tl_group_1', 'gruppo'\)/.test(c), '«1 gruppo»');
  const en = leggi('public/traduzioni/en_translations.js');
  assert.ok(/tl_group_1: "group"/.test(en) && /tl_prop_1: "proposal"/.test(en), 'le chiavi inglesi');
});

test('gate col telefono: il saluto del tutor chiede dubbi e ricordi, non curiosità', () => {
  const s = leggi(TUTOR);
  assert.ok(!/incuriosisc/.test(s), 'via «cosa ti incuriosisce»');
  assert.ok(s.includes("Hai un dubbio, o c\\'è qualcosa che non ricordi bene? Scrivimelo e ti aiuto."), 'il saluto nuovo');
});

test('D19: Timeline e Quiz condividono accesso QR e cornice della sessione', () => {
  const d = corpo(leggi(TL_T), '_buildDashboard');
  const q = corpo(leggi(LIVE_T), 'dashBodyHtml');
  for (const pezzo of ['grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px', 'text-transform:uppercase;letter-spacing:.06em',
    'border-radius:999px;background:#eef2ff;color:#4f46e5', 'background:#fffbeb;border:1px solid #fde68a']) {
    assert.ok(q.includes(pezzo) && d.includes(pezzo), 'come il quiz: ' + pezzo);
  }
  assert.match(q, /accessoQr\(qrSrc, LT\.info\.codiceAnno/);
  assert.match(d, /ML\.accessoQr\(qr, info\.codiceAnno/);
  assert.match(d, /urlQrAnno\(url, info\.codiceAnno, info\.token\)/);
  const accesso = corpo(leggi(LIVE_T), 'accessoQr');
  assert.match(accesso, /<button[^>]+aria-label=/);
  assert.match(accesso, /mm-live-access/);
  assert.ok(/'tl-close', _t\('lv_close', 'Chiudi sessione'\), '#7f1d1d', '#fecaca'/.test(d), '«Chiudi sessione» rosso scuro, come il quiz');
  assert.ok(!/Chiudi e apri report/.test(d), 'via «Chiudi e apri report»');
  const b = corpo(leggi(TL_T), '_bottone'), a = corpo(leggi(LIVE_T), 'actBtn');
  assert.strictEqual(b.slice(b.indexOf('return')), a.slice(a.indexOf('return')), 'i bottoni con le misure del quiz');
});

test('gate col telefono: «Proietta sulla LIM» apre una finestra sua, una sola, che si chiude con Esc', () => {
  const s = leggi(TL_T);
  const i = s.indexOf('TL.openProjection = function'), p = s.slice(i, s.indexOf('\n  };\n', i));
  assert.ok(/window\.open\('', 'mappai-timeline-lim'/.test(p), 'una finestra indipendente, da portare sulla LIM');
  assert.ok(!/inset:0/.test(p) && !/document\.body\.appendChild/.test(p), 'non più una schermata dentro la finestra di MappAI');
  assert.ok(/TL\._lim && !TL\._lim\.closed\) \{ try \{ TL\._lim\.focus\(\)/.test(p), 'un secondo clic la riporta davanti');
  assert.ok(/if \(w\.closed\) \{ clearInterval\(poll\)/.test(p) && /poll = setInterval\(tick, 3000\)/.test(p), 'chiusa la finestra, il controllo delle proposte si ferma');
  assert.ok(/'Escape'\) w\.close\(\)/.test(p), 'Esc la chiude');
  assert.ok(/tl_lim_no: "The whiteboard window did not open\."/.test(leggi('public/traduzioni/en_translations.js')));
});

test('gate col telefono: «Timeline» torna fra le card di «Attività live» (sidebar e menu di MappAI Live)', () => {
  const c = leggi('public/js/mappai-collab-teacher.js');
  assert.ok(c.includes("limCard('timeline', 'calendar-clock', t('lim_card_tl', 'Timeline'), t('lim_card_tl_d', 'Completa o costruisci la timeline'))"), 'la card nella sidebar');
  assert.ok(/'timeline': function \(\) \{ if \(window\.MappAILive && window\.MappAILive\.apriTimeline\) window\.MappAILive\.apriTimeline\(\)/.test(c), 'il suo clic');
  const l = leggi(LIVE_T);
  assert.ok(l.includes("card('calendar-clock', t('lim_card_tl', 'Timeline'), t('lim_card_tl_d', 'Completa o costruisci la timeline'), '', 'timeline')"), 'la stessa card nel menu');
  const a = corpo(l, 'apriTimeline');
  assert.ok(/liveSessionInfo/.test(a) && /_riaggancia\(att\)/.test(a), 'con una sessione accesa si torna a gestirla');
  assert.ok(/MappAITimelineLive\.openSetup\(\)/.test(a), 'altrimenti «Timeline live»');
  const en = leggi('public/traduzioni/en_translations.js');
  assert.ok(/lim_card_tl: "Timeline"/.test(en) && /lim_card_tl_d: "Complete or build the timeline"/.test(en));
});

test('gate col telefono: «Sulla LIM: una timeline vuota» — la proiezione mostra solo le date approvate in questa sessione', () => {
  const s = leggi(TL_T);
  assert.ok(s.includes(`<select id="tl-lim" class="tl-in"><option value="vuota" selected>' + esc(_t('tl_lim_vuota', 'Una timeline vuota'))`), 'la scelta all\'avvio di «Costruisci», di serie vuota');
  assert.ok(/lim: ov\.querySelector\('#tl-lim'\)\.value/.test(s) && /_limVuota\(info, opts\.lim === 'vuota'\)/.test(s), 'arriva alla sessione');
  // la scelta vive per sessione: si scrive e si rilegge
  const f = corpo(s, '_limVuota');
  const mem = {};
  const lv = new Function('localStorage', f + '; return _limVuota;')({ setItem: (k, v) => { mem[k] = v; }, removeItem: k => { delete mem[k]; }, getItem: k => (k in mem ? mem[k] : null) });
  assert.strictEqual(lv({ token: 'T1' }, true), true);
  assert.strictEqual(lv({ token: 'T1' }), true, 'ritrovata');
  assert.strictEqual(lv({ token: 'T2' }), false, 'un\'altra sessione parte con le date della mappa');
  const i = s.indexOf('TL.openProjection = function'), p = s.slice(i, s.indexOf('\n  };\n', i));
  assert.ok(/_lastBase = vuota \? \[\] : _poolToBase\(\)/.test(p), 'vuota: niente pool della mappa');
  assert.ok(/MT\._normalizeManual = function \(\) \{ return \[\]; \}/.test(p) && /finally \{ MT\._normalizeManual = manuali; \}/.test(p), 'vuota: niente date manuali del vault, e la funzione torna com\'era');
  assert.ok(/tick\(\);/.test(p), 'le date già approvate subito');
  const en = leggi('public/traduzioni/en_translations.js');
  assert.ok(/tl_lim_vuota: "An empty timeline"/.test(en) && /tl_lim: "On the whiteboard"/.test(en));
});

test('gate col telefono: la finestra «Timeline live» non ha più il timer', () => {
  const w = corpo(leggi(TL_T), '_wizard');
  assert.ok(!/tl-timer/.test(w) && !/'tl_timer'/.test(w), 'via il campo');
  assert.ok(/var timer = 0;/.test(w), 'le sessioni partono senza timer');
});
