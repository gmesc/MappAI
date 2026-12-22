'use strict';
/*
 * classi-cabina.test.js — packet 0088 (beta.6), difetti D10 e D11 delle classi.
 *
 *  D10  Aperte DALLA Cabina (le quattro `MappAIClasses.open*`), le schermate «Nuovo profilo classe», «Profilo classe»,
 *       «Nuovo profilo allievo» e «Profilo allievo» tornavano con «Annulla»/«Indietro» alla vecchia finestra «Account
 *       classi e studenti», che si apriva sopra la Cabina. Ora tornano alla Cabina (la finestra si chiude); dalla lista
 *       storica (LIM › «Account classi», il chip) tornano alla lista, come prima.
 *  D11  Eliminare la classe ATTIVA la lasciava attiva (la chiave puntava a una classe che non c'è più). Ora la toglie anche
 *       dal contesto. Una parola diversa da quella da scrivere dà un avviso, «Annulla» non fa niente, e la parola è una
 *       sola nel dizionario («elimina» / «delete»), la stessa nell'etichetta e nel confronto.
 *
 * Il modulo VERO `mappai-live-classes.js` (col suo `mappai-live-core.js`) in una vm, davanti a un DOM di cartone: il
 * modulo scrive l'HTML delle sue finestre e poi ne cerca i bottoni per attributo o per classe, quindi basta rispondere
 * a quelle domande. ⚠️ Negli assert solo booleani, testi, numeri e attributi, mai l'elemento.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RADICE = path.join(__dirname, '..');
const JS = f => fs.readFileSync(path.join(RADICE, 'public', 'js', f), 'utf8');
const EN = vm.runInNewContext(fs.readFileSync(path.join(RADICE, 'public', 'traduzioni', 'en_translations.js'), 'utf8') + ';en_translations');
const giro = async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); };

test('lo storico apre riuso e continuità, applicando soltanto il riepilogo confermato',async () => {
  for (const [azione, nuovoNome] of [['riusa','3B'],['continua','3B'],['continua','2B']]) {
    let schema, applicato;
    const richieste=[];
    const window={
      MappAIFilesCore:require('../public/js/mappai-files-core.js'),
      MappAIAccesso:require('../public/js/mappai-accesso-allievi.js'),
      MappAIClasses:{list:()=>[],data:{archivedClasses:[{id:'old',name:'2ª B',sede:'Nord',year:'2025/26'}]},
        applicaFineAnno:registro=>{applicato=registro;}},
      electronAPI:{studySessionsList:async()=>({success:true,rows:[]}),fineAnno:async r=>{
        richieste.push(r);
        if(r.azione==='consulta') return {ok:true,anno:window.MappAIClasses.data.archivedClasses[0],progetti:[{projectId:'p1',folderName:'Acqua'}]};
        if(r.azione==='anteprima-riuso') return {ok:true,destinazione:'2026-2027 · '+r.nome+' · Nord',firma:'f',pronti:[{rel:r.nome+'/Acqua'}],esclusi:[]};
        return {ok:true,registro:{classes:[]},ids:['nuovo']};
      }},
      MappAIModal:{async open(s){
        if(s.nav){schema=s;return null;}
        if(s.titolo==='Archivio delle classi') {
          assert.equal(s.sezioni[0].titolo,'Anno scolastico 2025-2026');
          assert.equal(s.sezioni[0].azioni[0].etichetta,'2B · Nord');
          return {azione:s.sezioni[0].azioni[0].id};
        }
        if(s.azioni.some(a=>a.id==='continua')) {
          assert.equal(s.taglia,'l');
          assert.equal(s.titolo,'2025-2026 · 2B · Nord');
          assert.equal(s.azioni.find(a=>a.id==='continua').etichetta,'Continua con la 2B');
          return {azione};
        }
        const campi=s.sezioni[0].campi;
        if(campi.some(c=>c.id==='p0')) return {azione:'ok',valori:{p0:true,dest:''}};
        assert.equal(campi.find(c=>c.id==='year').valore,'2026-2027');
        assert.equal(campi.find(c=>c.id==='nome').valore,azione==='continua'?'2B':'');
        return {azione:'ok',valori:{nome:nuovoNome,sede:'Nord',year:'2026-2027'}};
      },async conferma(s){
        assert.equal(s.titolo,'2026-2027 · '+nuovoNome+' · Nord');
        assert.ok(s.testo.includes((nuovoNome==='2B'?'2ª B':'3B')+'/Acqua'));
        return true;
      }}
    };
    vm.runInNewContext(JS('mappai-cabina.js'),{window});
    window.MappAICabina.apri('classi');
    schema.suAzione({azione:'anno-archivio'});
    await giro();
    assert.deepEqual(richieste.map(r=>r.azione),['consulta','anteprima-riuso','riusa']);
    assert.equal(richieste[2].continua,azione==='continua');
    assert.equal(richieste[2].nome,nuovoNome==='2B'?'2ª B':'3B');
    assert.equal(richieste[2].nome,richieste[1].nome);
    assert.equal(richieste[2].firma,'f');
    assert.ok(applicato);
  }
});

test('fine anno in CABINA mostra lo storico a opzione spenta e archivia solo dopo conferma', async () => {
  const classe = { id: 'n', name: '2B', sede: 'Nord' };
  let pagina, abilitato = false, confermato = false;
  const chiamate = [];
  const window = {
    MappAIFilesCore:require('../public/js/mappai-files-core.js'),
    localStorage: { getItem: () => abilitato ? null : '0' },
    MappAIClasses: { list: () => [classe], disciplinesOf: () => [], data: { archivedClasses: [{ ...classe, id: 'precedente', year: '2024/25' }] },
      applicaFineAnno: () => chiamate.push('aggiorna') },
    MappAIModal: {
      async open(schema) {
        if (schema.nav) { pagina = schema; return null; }
        return { azione: 'ok', valori: { classe: 'n', anno: '2025/26' } };
      },
      async conferma(schema) { assert.match(schema.testo, /Acqua/); return confermato; }
    },
    electronAPI: { async fineAnno(input) {
      chiamate.push(input.azione);
      if (input.azione === 'anteprima') return { ok: true, piano: { ...classe, year: input.year },
        progetti: [{ projectId: 'p1', fullPath: '/fittizio/Acqua', folderName: 'Acqua' }], firma: 'prova' };
      assert.equal(input.firma, 'prova');
      return { ok: true, registro: {} };
    } }
  };
  vm.runInNewContext(JS('mappai-cabina.js'), { window });
  window.MappAICabina.apri('classi');
  assert.ok(pagina.azioni.some(a => a.id === 'anno-archivio'));
  assert.equal(pagina.tabelle.length, 1);
  assert.equal(pagina.tabelle[0].colonne.length, 5);
  assert.ok(!pagina.azioni.some(a => a.id === 'anno-archivia'));
  abilitato = true;
  window.MappAICabina.apri('classi');
  assert.ok(pagina.azioni.some(a => a.id === 'anno-archivia'));
  pagina.suAzione({ azione: 'anno-archivia' });
  await giro();
  assert.deepEqual(chiamate, ['anteprima']);
  confermato = true;
  pagina.suAzione({ azione: 'anno-archivia' });
  await giro();
  assert.deepEqual(chiamate, ['anteprima', 'anteprima', 'archivia', 'aggiorna']);
});

const CLASSI = () => ({ schema: 'mappai-classes@1', classes: [
  { id: 'c2a', name: '2A', gradeNum: 2, section: 'A', system: 'Ticino', year: '2026/2027', students: [{ n: 1 }], disciplines: [], register: '', notes: '' },
  { id: 'c3b', name: '3B', gradeNum: 3, section: 'B', system: 'Ticino', year: '2026/2027', students: [{ n: 1 }], disciplines: [], register: '', notes: '' }
] });
const SCHEDE = () => [{ nickname: 'Giulia', grade: '2ª', age: '13', classId: 'c2a', notes: '' }];

function carica(o = {}) {
  const memoria = new Map(Object.entries(o.local || {}));
  const aperte = [];                 // le finestre «#class-accounts-modal» in vita
  const tutte = [];                  // tutte quelle create
  const toast = [];
  const chiedi = [];                 // le domande fatte al motore dei modali
  const scritti = [];

  /* il «DOM»: ogni elemento tiene l'HTML che gli si scrive e risponde alle ricerche per id, classe o attributo */
  function el() {
    const e = { style: {}, html: '', cache: {}, tutti: {}, id: '', className: '', rimosso: false,
      classList: { add() { }, remove() { }, toggle() { }, contains: () => false },
      addEventListener() { }, removeEventListener() { }, setAttribute() { }, getAttribute: () => '', focus() { }, appendChild() { }, contains: () => false,
      remove() { e.rimosso = true; const i = aperte.indexOf(e); if (i >= 0) aperte.splice(i, 1); } };
    Object.defineProperty(e, 'innerHTML', { get: () => e.html, set: v => { e.html = v; } });
    Object.defineProperty(e, 'textContent', { get: () => e.html, set: v => { e.html = String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); } });
    const presente = sel => {
      if (sel.startsWith('#')) return e.html.includes('id="' + sel.slice(1) + '"');
      if (sel.startsWith('.')) return new RegExp('class="[^"]*\\b' + sel.slice(1) + '\\b').test(e.html);
      const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
      if (m) return e.html.includes(m[1] + (m[2] !== undefined ? '="' + m[2] + '"' : ''));
      return true;
    };
    const figlio = (chiave, attr, valore) => {
      const k = chiave + '=' + valore;
      return e.cache[k] || (e.cache[k] = { onclick: null, onchange: null, oninput: null, onkeydown: null, value: '', checked: false, disabled: false,
        style: {}, dataset: {}, classList: { add() { }, remove() { }, toggle() { } }, addEventListener() { }, focus() { }, select() { },
        getAttribute: a => (a === attr ? valore : ''), setAttribute() { }, appendChild() { }, textContent: '', innerHTML: '', parentNode: { style: {} } });
    };
    e.querySelector = sel => {
      if (!presente(sel)) return null;
      const m = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel);
      const nuovo = !e.cache[sel + '='];
      const campo = figlio(sel, m ? m[1] : '', m ? m[2] : '');
      // Simula il valore iniziale del DOM prima degli eventi input.
      if (nuovo && sel === '#cls-grade-num') campo.value = e.html.match(/id="cls-grade-num"[^>]*>([\s\S]*?)<\/select>/)?.[1].match(/value="([^"]*)" selected/)?.[1] || '';
      if (nuovo && sel === '#cls-section') campo.value = e.html.match(/id="cls-section"[^>]*value="([^"]*)"/)?.[1] || '';
      return campo;
    };
    e.querySelectorAll = sel => {
      const m = /^\[([\w-]+)\]$/.exec(sel);
      if (m) {
        const out = [], re = new RegExp(m[1] + '="([^"]*)"', 'g'); let r;
        while ((r = re.exec(e.html))) out.push(figlio(sel + '#' + out.length, m[1], r[1]));
        if (!out.length && e.html.includes(m[1])) out.push(figlio(sel, m[1], ''));
        return out;
      }
      return presente(sel) ? [figlio(sel, '', '')] : [];
    };
    tutte.push(e);
    return e;
  }
  const document = {
    readyState: 'complete', activeElement: null, head: { appendChild() { } },
    createElement: el, addEventListener() { }, removeEventListener() { }, dispatchEvent() { },
    body: { appendChild: e => { if (e.id === 'class-accounts-modal') aperte.push(e); } },
    getElementById: id => (id === 'class-accounts-modal' ? aperte[aperte.length - 1] || null : null)
  };
  const lingua = o.lingua === 'en' ? EN : null;
  const window = {
    crypto: { randomUUID: require('node:crypto').randomUUID },
    MappAIFilesCore:require('../public/js/mappai-files-core.js'),
    t: (k, f) => (lingua && lingua[k] !== undefined ? lingua[k] : f),
    showToast: (m, k) => toast.push({ m: String(m), k }),
    electronAPI: {
      liveClassesLoad: async () => ({ success: true, data: o.classi || CLASSI() }),
      liveClassesSave: async d => { scritti.push(JSON.parse(JSON.stringify(d))); return { success: true }; }
    }
  };
  if (o.motore !== false) {
    window.MappAIModal = { chiedi: async arg => { chiedi.push(arg); return o.risposta === undefined ? null : o.risposta; }, conferma: async () => true, aperti: 0, prossimoZ: () => 12300 };
  }
  const ctx = vm.createContext({
    window, document, console: { log() { }, warn() { }, error() { } }, setTimeout, CustomEvent: function (n) { this.type = n; },
    localStorage: { getItem: k => (memoria.has(k) ? memoria.get(k) : null), setItem: (k, v) => {
      if (o.quota?.(k)) throw new Error('QuotaExceededError');
      memoria.set(k, String(v));
    }, removeItem: k => memoria.delete(k) }
  });
  vm.runInContext('let appState = ' + JSON.stringify({ allProfiles: o.schede || SCHEDE(), userProfile: o.attivo || {} }) + ';', ctx);
  vm.runInContext(JS('mappai-live-core.js'), ctx);
  window.MappAILiveReports = { buildCredentialCardsHtml: () => '' };
  vm.runInContext(JS('mappai-live-classes.js'), ctx);
  const S = window.MappAIClasses;
  return {
    window, S, memoria, toast, chiedi, scritti, aperte, tutte, stato: vm.runInContext('appState', ctx),
    carica: async () => { await S.load(); },
    /* di che cosa è fatta la finestra aperta adesso */
    cosa: () => {
      const f = aperte[aperte.length - 1];
      if (!f) return 'nessuna';
      if (f.html.includes('data-activate') || f.html.includes('Nuova classe')) return 'lista-classi';
      if (f.html.includes('data-spick') || f.html.includes('data-snew')) return 'lista-studenti';
      if (f.html.includes('Nuovo profilo classe')) return 'nuova-classe';
      if (f.html.includes('Profilo classe') || f.html.includes('Dettagli della classe')) return 'classe';
      if (f.html.includes('Nuovo profilo allievo')) return 'nuovo-allievo';
      if (f.html.includes('Profilo allievo')) return 'allievo';
      return 'altro';
    },
    finestra: () => aperte[aperte.length - 1]
  };
}

// ADR 0040 · Identità del profilo e prima adozione dei progetti annuali.
async function salvaNome(t, indice, nome, classe = '') {
  if (indice == null) t.S.openStudentCreate();
  else t.S.openStudentEdit(indice);
  const f = t.finestra();
  assert.equal(f.querySelector('#stu-rename-hint'), null);
  f.querySelector('#stu-nick').value = nome;
  f.querySelector('#stu-class').value = classe;
  await f.querySelector('[data-ssave]').onclick();
}

test('il profilo precedente mantiene ID e nome iniziale dopo rinomina, riuso del nome e riavvio', async () => {
  const p = { nickname: 'Anna "Pina"', datoLocale: 42 };
  const t = carica({ schede: [p], attivo: p });
  const id = t.S.activeStudentId();
  assert.equal(t.window.MappAIFilesCore.idProfiloValido(id), true);
  assert.equal(JSON.parse(t.memoria.get('mappai_user_profile')).profiloId, id);
  const prima = { tipo: 'allievo', destinatario: p.nickname };
  const dopo = { ...prima, profiloId: id };
  assert.equal(t.S.profiloProgetto(prima), t.S.students()[0]);
  assert.equal(t.S.profiloProgetto({ ...prima, profiloIncerto:true }), null);
  assert.equal(t.S.profiloProgetto({ ...prima, destinatario: 'anna "Pina"' }), null);
  await salvaNome(t, 0, 'Elena');
  await salvaNome(t, null, p.nickname);
  const schede = JSON.parse(t.memoria.get('mappai_all_profiles'));
  const attivo = JSON.parse(t.memoria.get('mappai_user_profile'));
  assert.deepEqual(attivo, schede[0]);
  assert.equal(attivo.datoLocale, 42);
  assert.equal(attivo.nomeProgettiPreId, p.nickname);
  assert.notEqual(schede[1].profiloId, id);
  assert.equal(Object.hasOwn(schede[1], 'nomeProgettiPreId'), false);
  const { S } = carica({ schede, attivo });
  assert.equal(S.activeStudentId(), id);
  assert.equal(S.activeStudentName(), 'Elena');
  assert.equal(S.profiloPerNome(p.nickname), S.students()[1]);
  for (const progetto of [prima, dopo, { ...dopo, destinatario: 'nome obsoleto' }]) {
    assert.equal(S.profiloProgetto(progetto), S.profiloPerId(id));
  }
  S.setActiveStudent({ nickname: 'nome obsoleto', profiloId: id });
  assert.equal(S.activeStudentName(), 'Elena');
  S.setActiveStudent(schede[1]);
  S.attivaProfiloProgetto(dopo);
  assert.equal(S.activeStudentId(), id);
  S.attivaProfiloProgetto({ tipo: 'classe' });
  assert.equal(S.activeStudentId(), id);
  S.attivaProfiloProgetto({ ...dopo, profiloId: require('node:crypto').randomUUID() });
  assert.equal(S.activeStudentId(), '');
  assert.equal(S.activeStudentName(), '');
});

test('nuovo profilo inattivo, rinomina, eliminazione e ricreazione non trasferiscono i progetti', async () => {
  const t = carica({ schede: [{ nickname: 'Eva' }], attivo: { nickname: 'Eva' } });
  const altro = t.S.activeStudentId();
  await salvaNome(t, null, 'Anna');
  const id = t.S.students()[1].profiloId;
  assert.equal(t.S.profiloProgetto({ tipo: 'allievo', destinatario: 'Anna' }), null);
  await salvaNome(t, 1, 'Ada');
  assert.equal(t.S.profiloPerId(id).nickname, 'Ada');
  assert.equal(t.S.activeStudentId(), altro);
  t.S.openStudentEdit(1);
  t.finestra().querySelector('[data-sdel]').onclick();
  await giro();
  await salvaNome(t, null, 'Ada');
  assert.notEqual(t.S.profiloPerNome('Ada').profiloId, id);
  assert.equal(t.S.profiloPerId(id), null);
  assert.equal(t.S.profiloProgetto({ tipo: 'allievo', destinatario: 'Ada', profiloId: id }), null);
  assert.equal(t.S.activeStudentId(), altro);
});

test('profili caricati tardi, nomi ambigui, identità duplicate o malformate non autorizzano ripieghi', () => {
  const t = carica({ schede: [] });
  t.stato.allProfiles = [{ nickname: 'Ada' }, { nickname: 'Ada' }, { nickname: 'Eva' }, { nickname: 'Lia' }, { nickname: 'lia' }];
  t.stato.userProfile = { nickname: 'Eva' };
  const [a, b, eva] = t.S.students();
  assert.notEqual(a.profiloId, b.profiloId);
  assert.ok(!a.nomeProgettiPreId && !b.nomeProgettiPreId);
  assert.equal(t.S.profiloPerNome('Ada'), null);
  assert.equal(t.S.profiloProgetto({ tipo: 'allievo', destinatario: 'Ada' }), null);
  assert.equal(t.S.profiloProgetto({ tipo: 'allievo', destinatario: 'Lia' }), null);
  assert.equal(t.S.activeStudentId(), eva.profiloId);
  const valido = { tipo: 'allievo', destinatario: 'Eva' };
  assert.equal(t.S.profiloProgetto(valido), eva);
  for (const profiloId of ['', undefined, null, 'Eva', require('node:crypto').randomUUID()]) {
    assert.equal(t.S.profiloProgetto({ ...valido, profiloId }), null);
  }
  assert.equal(t.S.profiloProgetto({ tipo: 'classe', profiloId: eva.profiloId }), null);
  t.stato.allProfiles.push({ ...eva, nickname: 'Altra' });
  assert.equal(t.S.profiloProgetto(valido), null);
  assert.equal(t.S.profiloPerId(eva.profiloId), null);
  assert.equal(t.S.activeStudentId(), '');
});

test('una quota esaurita non pubblica ID provvisori e non rinomina o aggiorna il registro LIVE', async () => {
  const p = { nickname: 'Ada' };
  const pieno = carica({ schede: [p], attivo: p, quota: () => true });
  assert.equal(pieno.S.students()[0].profiloId, undefined);
  assert.equal(pieno.S.activeStudentId(), '');
  assert.equal(pieno.S.profiloPerNome('Ada'), null);
  assert.equal(pieno.toast.length, 1);
  let errore;
  const t = carica({ schede: [p], attivo: p, quota: k => k === errore });
  await t.carica();
  const prima = t.memoria.get('mappai_all_profiles');
  const id = t.S.activeStudentId();
  errore = 'mappai_user_profile';
  await salvaNome(t, 0, 'Eva', 'c2a');
  assert.equal(t.toast.at(-1).k, 'error');
  assert.equal(t.memoria.get('mappai_all_profiles'), prima);
  assert.equal(t.S.activeStudentId(), id);
  assert.equal(t.S.profiloPerId(id).nickname, 'Ada');
  assert.equal(t.scritti.length, 0);
  errore = 'mappai_all_profiles';
  await salvaNome(t, null, 'Nuova', 'c3b');
  assert.equal(t.S.students().length, 1);
  assert.equal(t.scritti.length, 0);
});

// ── D10 · Annulla e Indietro ─────────────────────────────────────────────────────────────────────
test('il profilo manuale usa una tessera della classe scelta e può cambiare classe', async () => {
  const classi = CLASSI();
  classi.classes.forEach(c => { c.students = []; });
  const t = carica({ classi, schede: [] });
  await t.carica();
  t.S.openStudentCreate();
  async function salva(id) {
    const f = t.finestra();
    f.querySelector('#stu-nick').value = 'Ada';
    f.querySelector('#stu-class').value = id;
    await f.querySelector('[data-ssave]').onclick();
  }
  await salva('c2a');
  const id = t.S.students()[0].profiloId;
  assert.equal(t.S.get('c2a').students[0].name, 'Ada');
  assert.equal(t.S.get('c3b').students.length, 0);
  t.S.openStudentEdit(0);
  await salva('c3b');
  assert.equal(t.S.students()[0].profiloId, id);
  assert.equal(t.S.get('c2a').students.length, 0);
  assert.equal(t.S.get('c3b').students[0].name, 'Ada');
  assert.equal(JSON.parse(t.memoria.get('mappai_all_profiles'))[0].classId, 'c3b');
});

test('una classe manuale richiede un nome, si ritrova in modifica e non crea un registro LIVE', async () => {
  const t = carica({ classi: { classes: [] }, schede: [] });
  await t.carica();
  t.S.openStudentCreate();
  const f = t.finestra();
  const scelta = f.querySelector('#stu-class');
  const campo = f.querySelector('#stu-class-manual');
  const gruppo = f.querySelector('#stu-class-manual-field');
  assert.match(f.html, /<option value="__manuale__">Inserisci manualmente/);
  assert.equal(gruppo.hidden, true);
  const nickname = 'Anna "Pina"';
  f.querySelector('#stu-nick').value = nickname;
  scelta.value = '__manuale__';
  scelta.onchange();
  assert.equal(gruppo.hidden, false);
  assert.equal(campo.disabled, false);
  campo.value = '   ';
  await f.querySelector('[data-ssave]').onclick();
  assert.equal(t.toast.at(-1).k, 'error');
  assert.equal(t.S.students().length, 0);
  assert.equal(t.finestra(), f);
  const nome = 'Gruppo "Rosa" <A>';
  campo.value = '  ' + nome + '  ';
  await f.querySelector('[data-ssave]').onclick();
  const [profilo] = JSON.parse(t.memoria.get('mappai_all_profiles'));
  assert.equal(profilo.classeManuale, nome);
  assert.equal(profilo.classId, null);
  assert.equal(profilo.tesseraLive, null);
  assert.equal(t.S.list().length, 0);
  assert.equal(t.scritti.length, 0);
  const riaperta = carica({ schede: [profilo] });
  await riaperta.carica();
  riaperta.window.openClassAccountsModal();
  await giro();
  riaperta.finestra().querySelectorAll('[data-tab]').find(b => b.getAttribute('data-tab') === 'studenti').onclick();
  assert.match(riaperta.finestra().html, /Gruppo "Rosa" &lt;A&gt;/);
  riaperta.S.openStudentEdit(0);
  const modifica = riaperta.finestra();
  assert.equal(modifica.querySelector('#stu-nick').value, nickname);
  assert.equal(modifica.querySelector('#stu-class').value, '__manuale__');
  assert.equal(modifica.querySelector('#stu-class-manual-field').hidden, false);
  assert.equal(modifica.querySelector('#stu-class-manual').value, nome);
  assert.ok(!modifica.html.includes('<A>'));
});

test('un nome manuale anche omonimo non associa tessere, il cambio di modalità aggiorna il profilo attivo e il registro', async () => {
  const classi = CLASSI();
  classi.classes[0].students = [];
  const t = carica({ classi, schede: [] });
  await t.carica();
  const salva = async (id, nome) => {
    if (t.S.students().length) t.S.openStudentEdit(0);
    else t.S.openStudentCreate();
    const f = t.finestra(), scelta = f.querySelector('#stu-class');
    f.querySelector('#stu-nick').value = 'Ada';
    scelta.value = id;
    scelta.onchange();
    const manuale = f.querySelector('#stu-class-manual');
    assert.equal(manuale.disabled, id !== '__manuale__');
    if (nome) manuale.value = nome;
    await f.querySelector('[data-ssave]').onclick();
    return JSON.parse(t.memoria.get('mappai_all_profiles'))[0];
  };
  const libera = await salva('__manuale__', '2A');
  assert.equal(libera.classId, null);
  assert.equal(t.scritti.length, 0);
  t.S.setActiveStudent(libera);
  const iscritta = await salva('c2a');
  assert.equal(iscritta.classId, 'c2a');
  assert.ok(iscritta.tesseraLive);
  assert.ok(!iscritta.classeManuale);
  assert.equal(t.S.get('c2a').students[0].name, 'Ada');
  const trasferita = await salva('__manuale__', '3B');
  assert.equal(trasferita.classeManuale, '3B');
  assert.equal(trasferita.classId, null);
  assert.equal(trasferita.tesseraLive, null);
  assert.equal(t.S.get('c2a').students.length, 0);
  assert.equal(t.S.get('c3b').students.length, 1);
  assert.deepEqual(JSON.parse(t.memoria.get('mappai_user_profile')), trasferita);
  const senzaClasse = await salva('');
  assert.ok(!senzaClasse.classeManuale);
  assert.equal(senzaClasse.classId, null);
  assert.equal(t.scritti.length, 2);
});

async function preparaPassaggioManuale() {
  const classi = CLASSI();
  classi.classes[0].students = [{ emojiKey: 'leone', num: '00', name: 'Giulia' }];
  const t = carica({ classi, schede: [{ ...SCHEDE()[0], tesseraLive: 'leone-00', system: 'Ticino' }] });
  await t.carica();
  t.S.openStudentEdit(0);
  const f = t.finestra(), scelta = f.querySelector('#stu-class');
  scelta.value = '__manuale__';
  scelta.onchange();
  f.querySelector('#stu-class-manual').value = 'Gruppo';
  return t;
}

test('classe manuale conserva il grado storico se non rappresentabile e rispetta un nuovo grado esplicito', async () => {
  for (const cambia of [false, true]) {
    const t = await preparaPassaggioManuale();
    const grado = t.finestra().querySelector('#stu-grade-num');
    if (cambia) { grado.value = 'media:3'; grado.onchange(); }
    await t.finestra().querySelector('[data-ssave]').onclick();
    const [p] = t.S.students();
    assert.equal(p.classeManuale, 'Gruppo');
    assert.equal(p.grade, cambia ? '3ª' : '2ª');
    assert.equal(p.system, cambia ? 'Scuola Media' : 'Ticino');
  }
});

test('un passaggio fallito conserva profilo e tessera, anche nella copia locale', async () => {
  for (const motivo of ['illeggibile', 'IPC assente', 'rilettura fallita', 'tessera riassegnata']) {
    const t = await preparaPassaggioManuale();
    if (motivo === 'illeggibile') t.S.illeggibile = 'file corrotto';
    if (motivo === 'IPC assente') t.window.electronAPI.liveClassesSave = async () => { throw Error('IPC'); };
    if (motivo === 'rilettura fallita') {
      t.window.electronAPI.liveClassesSave = async () => ({ success: false });
      t.window.electronAPI.liveClassesLoad = async () => ({ success: false });
    }
    if (motivo === 'tessera riassegnata') t.S.get('c2a').students[0].name = 'Lea';
    const prima = JSON.stringify(t.S.data);
    t.memoria.set('mappai_classes', prima);
    await t.finestra().querySelector('[data-ssave]').onclick();
    assert.equal(t.toast.at(-1).k, 'error', motivo);
    assert.equal(t.scritti.length, 0, motivo);
    assert.equal(t.S.students()[0].classId, 'c2a', motivo);
    assert.equal(t.S.students()[0].tesseraLive, 'leone-00', motivo);
    assert.equal(JSON.stringify(t.S.data), prima, motivo);
    assert.equal(t.memoria.get('mappai_classes'), prima, motivo);
  }
});

test('un cambio respinto rispetta sia il registro ricaricato sia le modifiche concorrenti', async () => {
  for (const ricarica of [true, false]) {
    const t = await preparaPassaggioManuale();
    const nuovo = CLASSI();
    nuovo.classes[0].students = [{ name: 'Lea' }];
    t.window.electronAPI.liveClassesLoad = async () => ({ success: true, data: nuovo });
    t.window.electronAPI.liveClassesSave = async () => {
      if (ricarica) return { success: false };
      t.S.get('c2a').students.push({ name: 'Lea' });
      throw Error('IPC');
    };
    await t.finestra().querySelector('[data-ssave]').onclick();
    assert.equal(t.toast.at(-1).k, 'error');
    assert.equal(t.S.get('c2a').students[0].name, 'Lea');
    assert.equal(t.memoria.get('mappai_classes'), JSON.stringify(t.S.data));
  }
});

test('attiva ed elimina nello stesso modale lascia il contesto generico', async () => {
  const t = await preparaPassaggioManuale();
  t.finestra().querySelector('[data-sactivate]').onclick();
  assert.equal(t.S.activeStudentName(), 'Giulia');
  t.finestra().querySelector('[data-sdel]').onclick();
  await giro();
  assert.equal(t.S.students().length, 0);
  assert.equal(t.S.activeStudentName(), '');
});

test('la stampante del profilo classe avvia la stampa delle sole credenziali della classe aperta', async () => {
  const t = carica();
  await t.carica();
  t.S.openClassEdit('c2a');
  t.window.MappAILiveReports.buildCredentialCardsHtml = c => '<h1>' + c.name + '</h1>';
  let richiesta;
  t.window.MappAIStudyExport = { openPrintable: (html, opts) => { richiesta = { html, opts }; } };
  t.finestra().querySelector('[data-print]').onclick();
  assert.equal(richiesta.opts.autoPrint, true);
  assert.equal(richiesta.html, '<h1>2A</h1>');
  assert.equal(t.scritti.length, 0);
});

test('Modificare le note conserva il nome registrato da CABINA e da Account classi', async () => {
  for (const cabina of [true, false]) {
    const classi = CLASSI();
    Object.assign(classi.classes[0], { name: '2ª A', section: 'a', system: 'Scuola Media' });
    const t = carica({ classi });
    await t.carica();
    if (cabina) t.S.openClassEdit('c2a');
    else {
      t.window.openClassAccountsModal();
      await giro();
      t.finestra().querySelectorAll('[data-edit]')[0].onclick({ stopPropagation() {} });
    }
    const f = t.finestra();
    assert.equal(f.querySelector('#cls-grade-num').value, 'media:2');
    assert.equal(f.querySelector('#cls-section').value, 'A');
    if (cabina) f.querySelector('#cls-count').value = '1';
    f.querySelector('#cls-notes').value = 'Nuova nota';
    await f.querySelector('[data-savenames]').onclick();
    const c = t.scritti[0].classes[0];
    assert.deepEqual([c.name, c.section, c.notes], ['2ª A', 'a', 'Nuova nota']);
  }
});

test('Dettagli classe: il totale aggiunge solo le tessere mancanti e conserva quelle assegnate', async () => {
  const classi = CLASSI();
  const t = carica({ classi });
  const core = t.window.MappAILiveCore;
  const presenti = core.buildCredentials(3);
  presenti[0].name = 'Ada';
  classi.classes[0].students = presenti;
  const prima = JSON.stringify(presenti);
  await t.carica();
  t.S.openClassEdit('c2a');
  const f = t.finestra();
  assert.match(f.html, /for="cls-section"><span>Sezione<\/span>/);
  assert.match(f.html, /for="cls-count"><span>Allievi<\/span>.*id="cls-count"[^>]*value="3"/);
  f.querySelector('#cls-grade-num').value = 'media:2';
  f.querySelector('#cls-section').value = 'ab';
  f.querySelectorAll('[data-name]')[0].value = 'Ada';
  f.querySelector('#cls-count').value = String(core.MAX_IDENTITIES);
  await f.querySelector('[data-savenames]').onclick();
  const salvata = t.scritti[0].classes[0];
  assert.equal(salvata.section, 'AB');
  assert.equal(JSON.stringify(salvata.students.slice(0, 3)), prima);
  assert.equal(salvata.students.length, core.MAX_IDENTITIES);
  assert.equal(new Set(salvata.students.map(s => core.identityKey(s.emojiKey, s.num))).size, core.MAX_IDENTITIES);
  assert.equal(t.finestra().querySelectorAll('[data-name]').length, core.MAX_IDENTITIES);
});

test('Dettagli classe: totale non valido o ridotto lascia intatti nomi, tessere e classe', async () => {
  const classi = CLASSI();
  const t = carica({ classi });
  classi.classes[0].students = t.window.MappAILiveCore.buildCredentials(3);
  await t.carica();
  t.S.openClassEdit('c2a');
  const f = t.finestra(), prima = JSON.stringify(classi);
  f.querySelector('#cls-grade-num').value = 'media:2';
  f.querySelector('#cls-section').value = 'B';
  for (const totale of ['', '2', '3.5', '133']) {
    f.querySelector('#cls-count').value = totale;
    assert.equal(await f.querySelector('[data-savenames]').onclick(), false);
    assert.equal(JSON.stringify(classi), prima);
    assert.equal(t.scritti.length, 0);
  }
});

test('CABINA apre i dettagli con account ed elenco chiusi e le rispettive stampe dentro', async () => {
  const classi = CLASSI();
  classi.classes[0].students = [{name:'Ada', emoji:'🐢', num:'81'}];
  const t = carica({classi});
  await t.carica();
  t.S.openClassEdit('c2a');
  const html = t.finestra().html;
  const sezione = html.match(/<details\b([^>]*data-credenziali-qr[^>]*)>([\s\S]*?)<\/details>/);
  assert.ok(sezione);
  assert.doesNotMatch(sezione[1], /\bopen\b/);
  assert.match(sezione[2], /<summary[^>]*>Account emoji</);
  for (const dato of ['Ada','🐢','81','data-print="1"']) assert.ok(sezione[2].includes(dato));
  const elenco = html.match(/<details\b([^>]*data-elenco-allievi[^>]*)>([\s\S]*?)<\/details>/);
  assert.ok(elenco);
  assert.doesNotMatch(elenco[1], /\bopen\b/);
  assert.match(elenco[2], /<summary[^>]*>Elenco allievi</);
  assert.match(elenco[2], /data-name="0"[^>]*value="Ada"/);
  assert.match(elenco[2], /data-print-roster/);
  assert.doesNotMatch(html.replace(sezione[0], '').replace(elenco[0], ''), /🐢|data-print="1"|data-print-roster|data-name="0"|>81</);
});

test('0088 D10: dalla Cabina «Indietro» del profilo classe CHIUDE la finestra (si torna alla Cabina)', async () => {
  const t = carica(); await t.carica();
  t.S.openClassEdit('c2a');
  assert.equal(t.cosa(), 'classe');
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'nessuna', 'niente vecchia lista sopra la Cabina');
});

test('0088 D10: dalla Cabina «Annulla» del nuovo profilo classe e del nuovo profilo allievo CHIUDE la finestra', async () => {
  const t = carica(); await t.carica();
  t.S.openClassCreate();
  assert.equal(t.cosa(), 'nuova-classe');
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'nessuna');
  t.S.openStudentCreate();
  assert.equal(t.cosa(), 'nuovo-allievo');
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'nessuna');
});

test('0088 D10: dalla Cabina, eliminare un allievo dal suo profilo CHIUDE la finestra (prima: la vecchia lista sopra la Cabina)', async () => {
  const t = carica(); await t.carica();
  t.S.openStudentEdit(0);
  assert.equal(t.cosa(), 'allievo');
  assert.equal(t.finestra().querySelector('[data-back]'), null, 'il profilo allievo non ha «Indietro»: esce da qui');
  t.finestra().querySelector('[data-sdel]').onclick();       // «Elimina» → conferma (il motore finto risponde sì)
  await giro();
  assert.equal(t.cosa(), 'nessuna');
  assert.equal(t.S.students().length, 0, 'e la scheda è stata tolta');
});

test('0088 D10: dalla lista storica (LIM › «Account classi») «Indietro» e «Annulla» tornano alla LISTA, come prima', async () => {
  const t = carica(); await t.carica();
  t.window.openClassAccountsModal();
  await giro();
  assert.equal(t.cosa(), 'lista-classi');
  t.finestra().querySelectorAll('[data-edit]')[0].onclick({ stopPropagation() { } });
  assert.equal(t.cosa(), 'classe');
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'lista-classi', '«Indietro» dal profilo classe');
  t.finestra().querySelector('[data-new]').onclick();
  assert.equal(t.cosa(), 'nuova-classe');
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'lista-classi', '«Annulla» dal nuovo profilo classe');
});

test('0088 D10: dalla lista storica degli STUDENTI «Annulla» e «Indietro» tornano alla lista degli studenti', async () => {
  const t = carica(); await t.carica();
  t.S.openStudentCreate();                       // (come se fosse stata aperta dalla Cabina…)
  t.finestra().querySelector('[data-back]').onclick();
  t.window.openClassAccountsModal();             // …e poi la lista storica la riporta a «classi»
  await giro();
  t.finestra().querySelectorAll('[data-tab]').forEach(b => { if (b.getAttribute('data-tab') === 'studenti') b.onclick(); });
  assert.equal(t.cosa(), 'lista-studenti');
  t.finestra().querySelector('[data-snew]').onclick();
  assert.equal(t.cosa(), 'nuovo-allievo');
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'lista-studenti', '«Annulla» dal nuovo allievo, nella lista storica');
  t.finestra().querySelectorAll('[data-sedit]')[0].onclick({ stopPropagation() { } });
  assert.equal(t.cosa(), 'allievo');
  t.finestra().querySelector('[data-sdel]').onclick();
  await giro();
  assert.equal(t.cosa(), 'lista-studenti', 'eliminato un allievo dalla lista storica, si torna alla lista');
});

test('0088 D10: aprire la lista storica DOPO una schermata della Cabina azzera il ricordo: «Indietro» torna alla lista', async () => {
  const t = carica(); await t.carica();
  t.S.openClassEdit('c2a');
  t.finestra().querySelector('.cls-close').onclick();      // chiusa con la ×: il segno «dalla Cabina» resterebbe vero
  assert.equal(t.cosa(), 'nessuna');
  t.window.openClassAccountsModal();
  await giro();
  t.finestra().querySelectorAll('[data-edit]')[0].onclick({ stopPropagation() { } });
  t.finestra().querySelector('[data-back]').onclick();
  assert.equal(t.cosa(), 'lista-classi');
});

// ── D11 · eliminare la classe ────────────────────────────────────────────────────────────────────
async function elimina(t, id, scritto) {
  t.S.openClassEdit(id);
  t.finestra().querySelector('[data-del]').onclick();
  await giro();
  return t.chiedi[t.chiedi.length - 1];
}

test('0088 D11: eliminare la classe ATTIVA la toglie anche dal contesto (la chiave non punta più a un fantasma)', async () => {
  const t = carica({ risposta: 'elimina', local: { mappai_active_class: 'c2a' } });
  await t.carica();
  assert.equal(t.S.activeId(), 'c2a');
  await elimina(t, 'c2a');
  assert.equal(t.S.list().some(c => c.id === 'c2a'), false, 'la classe non c\'è più');
  assert.equal(t.S.activeId(), '', 'e non è più attiva');
  assert.equal(t.memoria.has('mappai_active_class'), false);
  assert.equal(t.S.getActive(), null);
});

test('0088 D11: eliminare una classe NON attiva lascia com\'è la classe attiva', async () => {
  const t = carica({ risposta: 'elimina', local: { mappai_active_class: 'c3b' } });
  await t.carica();
  await elimina(t, 'c2a');
  assert.equal(t.S.list().map(c => c.id).join(), 'c3b');
  assert.equal(t.S.activeId(), 'c3b');
});

test('0088 D11: una parola sbagliata dà l\'avviso e NON elimina; «Annulla» non fa niente', async () => {
  const t = carica({ risposta: 'boh', local: { mappai_active_class: 'c2a' } });
  await t.carica();
  await elimina(t, 'c2a');
  assert.equal(t.S.list().length, 2);
  assert.equal(t.S.activeId(), 'c2a');
  assert.deepEqual(t.toast.map(x => x.m), ['Classe non eliminata: per cancellarla scrivi «elimina».']);
  /* Annulla: il motore risponde null */
  const u = carica({ risposta: null, local: { mappai_active_class: 'c2a' } });
  await u.carica();
  await elimina(u, 'c2a');
  assert.equal(u.S.list().length, 2);
  assert.equal(u.S.activeId(), 'c2a');
  assert.deepEqual(u.toast, [], 'nessun avviso, nessuna eliminazione');
});

test('0088 D11: la parola vale senza badare a maiuscole e spazi attorno; una stringa vuota è una parola sbagliata', async () => {
  const t = carica({ risposta: '  Elimina ' });
  await t.carica();
  await elimina(t, 'c3b');
  assert.equal(t.S.list().map(c => c.id).join(), 'c2a');
  const v = carica({ risposta: '' });
  await v.carica();
  await elimina(v, 'c3b');
  assert.equal(v.S.list().length, 2);
  assert.equal(v.toast.length, 1);
});

test('0088 D11: dalla Cabina, dopo l\'eliminazione la finestra si chiude; dalla lista storica si torna alla lista', async () => {
  const dallaCabina = carica({ risposta: 'elimina' });
  await dallaCabina.carica();
  await elimina(dallaCabina, 'c2a');
  assert.equal(dallaCabina.cosa(), 'nessuna');
  const dallaLista = carica({ risposta: 'elimina' });
  await dallaLista.carica();
  dallaLista.window.openClassAccountsModal();
  await giro();
  dallaLista.finestra().querySelectorAll('[data-edit]')[0].onclick({ stopPropagation() { } });
  dallaLista.finestra().querySelector('[data-del]').onclick();
  await giro();
  assert.equal(dallaLista.cosa(), 'lista-classi');
});

test('0088 D11 (inglese): la parola è «delete» nell\'etichetta e nel confronto; «elimina» NON basta più', async () => {
  const t = carica({ lingua: 'en', risposta: 'delete' });
  await t.carica();
  const domanda = await elimina(t, 'c2a');
  assert.equal(domanda.etichetta.includes('"delete"'), true, domanda.etichetta);
  assert.equal(domanda.etichetta.includes('{parola}'), false);
  assert.equal(t.S.list().length, 1, 'scrivere «delete» elimina davvero');
  const u = carica({ lingua: 'en', risposta: 'elimina' });
  await u.carica();
  await elimina(u, 'c2a');
  assert.equal(u.S.list().length, 2);
  assert.deepEqual(u.toast.map(x => x.m), ['Class not deleted: to delete it, type «delete».']);
});

test('0088 D11 (italiano): l\'etichetta chiede «elimina» e nomina la classe', async () => {
  const t = carica({ risposta: null });
  await t.carica();
  const domanda = await elimina(t, 'c2a');
  assert.equal(domanda.etichetta, 'Scrivi "elimina" per cancellare la classe 2A');
});

test('0088 D11: in inglese l\'etichetta e il messaggio hanno la stessa parola (una chiave sola nel dizionario)', () => {
  assert.equal(EN.cls_del_parola_chiave, 'delete');
  assert.equal(EN.cls_del_confirm.includes('{parola}'), true);
  assert.equal(EN.cls_del_parola.includes('{parola}'), true);
});

test('Allievi conserva i dettagli ordinabili e il comando di modifica nella vista compatta ed estesa', () => {
  let schema;
  const window = {
    MappAIClasses: { students: () => [{nickname:'Esempio', grade:'Secondaria', age:12, notes:'Testo breve'}] },
    MappAIModal: { open: s => { schema = s; return Promise.resolve(null); } }
  };
  vm.runInNewContext(JS('mappai-cabina.js'), { window });
  window.MappAICabina.apri('allievi');
  const azione = schema.suAzione;
  for (const numero of [5,8,5]) {
    const tab = schema.tabelle[0];
    assert.equal(tab.colonne.length, numero);
    assert.equal(tab.righe[0].length, numero);
    assert.equal(tab.righe[0].at(-1).azioni[0].id, 'stu-edit:0');
    assert.equal(tab.righe[0].at(-1).azioni[0].icona, 'pencil');
    assert.equal(tab.collassabile, false);
    assert.deepEqual(Array.from(tab.colonne.slice(0,4), c => c.etichetta), ['Allievo','Classe','Adattamento','Sede']);
    if (numero === 8) assert.deepEqual(Array.from(tab.righe[0].slice(4,7)), ['Secondaria','12','Testo breve']);
    azione({azione:'colonne-allievi'}, null, s => { schema = s; });
  }
});

test('Cartoncini si apre senza classe e offre la stessa scelta di stampa di Classi', () => {
  let schema;
  const window = { MappAIModal: { open: s => { schema = s; return Promise.resolve(null); } } };
  vm.runInNewContext(JS('mappai-cabina.js'), { window });
  const cabina = window.MappAICabina;
  cabina.apri('cartoncini');
  const nav = schema.nav.filter(v => v.id);
  const voce = nav[nav.findIndex(v => v.id === 'classi') + 1];
  assert.deepEqual([voce.id, voce.icona, voce.attiva], ['cartoncini', 'cartoncino', true]);
  const campioni = schema.sezioni.filter(s => s.figura);
  assert.equal(campioni.length, 2);
  for (const [i, faccia] of ['fronte', 'retro'].entries()) {
    const {src, alt, larga} = campioni[i].figura;
    assert.equal(src, 'quiz-cartoncini/esempio-12-' + faccia + '.png');
    assert.match(alt, /12/);
    assert.equal(larga, true);
    assert.ok(fs.existsSync(path.join(RADICE, 'public', src)));
  }
  for (const vista of ['cartoncini', 'classi']) {
    cabina.apri(vista);
    const azioni = [...schema.azioni, ...schema.sezioni.flatMap(s => s.azioni || [])];
    const stampa = azioni.find(a => a.id === 'stampa-cartoncini');
    assert.equal(stampa.chiude, false);
    schema.suAzione({azione: stampa.id});
    const lati = schema.sezioni[0].campi[0];
    assert.equal(lati.valore, 'lungo');
    assert.deepEqual(Array.from(lati.opzioni, o => o.valore), ['lungo', 'corto']);
  }
});

test('Cartoncini distingue stampa, versione personale e download con nome automatico', async () => {
  const proposto = 'MappAI-cartoncini-A4-lato-corto.pdf';
  async function aziona(azione, destinazionePdf, nomePersonale) {
    const chiamate = [];
    let pagina;
    const blob = new Blob(['%PDF-Cartoncini']);
    const pdf = { output: formato => { assert.equal(formato, 'blob'); return blob; } };
    const window = {
      MappAIModal: { async open(schema) {
        if (schema.nav) { pagina = schema; return null; }
        const stampa = schema.azioni.find(a => a.id === 'stampa');
        const salva = schema.azioni.find(a => a.id === 'pdf');
        assert.deepEqual([stampa.icona, stampa.soloIcona], ['printer', true]);
        assert.deepEqual([salva.menuPdf, salva.etichetta], [true, 'PDF']);
        return { azione, destinazionePdf, valori: { lato: 'corto' } };
      } },
      MappAIStampaCartoncini: { async genera(lato) { chiamate.push(['genera', lato]); return pdf; } },
      MappAINomePdf: { async scegli(nome) { chiamate.push(['nome', nome]); return nomePersonale; },
        async scarica(nome, fogli) { assert.equal(fogli, blob); chiamate.push(['download', nome]); } },
      MappAIDocBar: { async stampaPdf(fogli, nome) { assert.equal(fogli, pdf); chiamate.push(['stampa', nome]); } }
    };
    vm.runInNewContext(JS('mappai-cabina.js'), { window });
    window.MappAICabina.apri('cartoncini');
    pagina.suAzione({ azione: 'stampa-cartoncini' });
    await giro();
    return chiamate;
  }
  assert.deepEqual(await aziona('stampa'), [['genera', 'corto'], ['stampa', proposto]]);
  assert.deepEqual(await aziona('pdf', 'salva', 'Carte B.pdf'), [['nome', proposto], ['genera', 'corto'], ['download', 'Carte B.pdf']]);
  assert.deepEqual(await aziona('pdf', 'scarica'), [['genera', 'corto'], ['download', proposto]]);
  assert.deepEqual(await aziona('annulla'), []);
  assert.deepEqual(await aziona('pdf', 'salva', null), [['nome', proposto]]);
});
