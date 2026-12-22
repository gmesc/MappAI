/* ═══════════════════════════════════════════════════════════════════════════
   Il confronto fra un dossier proposto e l'analisi approvata (packet 0151,
   ADR 0033 §1: il confronto sta solo nel banco, nell'app non avrà un metro),
   la regola per passare al 2B (decisione 8) e il rapporto per Giacomo.

   Puro: riceve dati, restituisce dati e testo. Gli attesi non si cablano: i
   totali si contano a ogni esecuzione dall'analisi approvata (vincolo 13).

   Che cosa confronta, livello per livello (K09):
   - grammaticale: per parola categoria, lemma, tratti obbligatori e nonValutati;
     i tratti facoltativi (referente, astratto) sono contati a parte;
   - logica: i gruppi con ruolo e parole (un sottinteso: tipo e indizi; il testo
     ricostruito si mostra, non si conta), gli attributi con le loro parole e la testa;
   - costruzione: lemma, numero e ruoli dei posti. Il SIGNIFICATO è testo libero:
     non si conta, si mette accanto a quello approvato perché lo legga Giacomo;
   - valenziale: il verbo, le parole di ogni argomento per ruolo del posto, i
     circostanti con il bersaglio, le espansioni.
   Gli ID dati dal modello ai gruppi e ai nodi non si confrontano: si confrontano
   le parole e i ruoli.
   ═══════════════════════════════════════════════════════════════════════════ */
const FACOLTATIVI = ['referente', 'astratto'];
const uguali = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ordina = o => Object.fromEntries(Object.keys(o).sort().map(k => [k, o[k]]));
const conta = (arr, f) => arr.reduce((n, x) => n + (f(x) ? 1 : 0), 0);

export function totali(D) {
  const F = D.frasi, n = f => F.flatMap(f).length;
  return { frasi: F.length, parole: n(f => f.grammaticale), gruppi: n(f => f.logica.unita), argomenti: n(f => f.valenziale.argomenti),
    attributi: n(f => f.logica.attributi), circostanti: n(f => f.valenziale.circostanti), espansioni: n(f => f.valenziale.espansioni) };
}

const chiaveReal = r => !r || typeof r !== 'object' ? 'nessuna' : r.tipo === 'espressa' ? 'espressa:' + (r.segmenti || []).join(',')
  : r.tipo === 'sottintesa' ? 'sottintesa:' + (r.indizi || []).join(',') : 'altro:' + JSON.stringify(r);

/* Confronto di due multinsiemi di chiavi: quante dell'approvato ritornano, e che cosa manca o avanza. Un elemento
   proposto vale per un approvato solo. */
export function multinsieme(approvate, proposte) {
  const resto = proposte.slice(), mancano = [];
  let uguali = 0;
  for (const a of approvate) { const i = resto.indexOf(a); if (i >= 0) { uguali++; resto.splice(i, 1); } else mancano.push(a); }
  return { attesi: approvate.length, proposti: proposte.length, uguali, mancano, avanzano: resto };
}
const pari = m => m.uguali === m.attesi && m.proposti === m.attesi;

export function confronta(proposto, D, fraseId) {
  const f = D.frasi.find(x => x.id === fraseId), p = proposto.frasi.find(x => x.id === fraseId) || proposto.frasi[0];
  const ca = D.costruzioni.find(c => c.id === f.valenziale.costruzioneId), cp = proposto.costruzioni.find(c => c.id === p.valenziale.costruzioneId) || {};
  const testo = new Map(f.segmenti.map(s => [s.id, s.testo]));

  // grammaticale
  const gp = new Map(p.grammaticale.map(g => [g.segmentoId, g]));
  const differenzeG = [];
  let ugualiG = 0, facViste = 0, facUguali = 0;
  for (const a of f.grammaticale) {
    const b = gp.get(a.segmentoId), parola = testo.get(a.segmentoId);
    if (!b) { differenzeG.push({ parola, campo: 'assente' }); continue; }
    const obb = t => ordina(Object.fromEntries(Object.entries(t || {}).filter(([k]) => !FACOLTATIVI.includes(k))));
    const fac = t => ordina(Object.fromEntries(Object.entries(t || {}).filter(([k]) => FACOLTATIVI.includes(k))));
    const campi = [];
    if (a.categoria !== b.categoria) campi.push({ campo: 'categoria', approvato: a.categoria, proposto: b.categoria });
    if (a.lemma !== b.lemma) campi.push({ campo: 'lemma', approvato: a.lemma, proposto: b.lemma });
    if (!uguali(obb(a.tratti), obb(b.tratti))) campi.push({ campo: 'tratti', approvato: obb(a.tratti), proposto: obb(b.tratti) });
    if (!uguali(a.nonValutati, b.nonValutati)) campi.push({ campo: 'nonValutati', approvato: a.nonValutati, proposto: b.nonValutati });
    if (campi.length) differenzeG.push(...campi.map(c => ({ parola, ...c }))); else ugualiG++;
    facViste++; if (uguali(fac(a.tratti), fac(b.tratti))) facUguali++;
  }
  const extraG = p.grammaticale.filter(g => !f.grammaticale.some(a => a.segmentoId === g.segmentoId)).map(g => ({ parola: g.segmentoId, campo: 'in più' }));
  const grammaticale = { attese: f.grammaticale.length, viste: f.grammaticale.length, uguali: ugualiG, differenze: differenzeG.concat(extraG),
    facoltativi: { visti: facViste, uguali: facUguali } };

  // logica
  const gruppi = multinsieme(f.logica.unita.map(u => u.ruolo + '|' + chiaveReal(u.realizzazione)), (p.logica.unita || []).map(u => u.ruolo + '|' + chiaveReal(u.realizzazione)));
  const attrKey = a => (a.segmenti || []).join(',') + '→' + a.testaId;
  const attributi = multinsieme(f.logica.attributi.map(attrKey), (p.logica.attributi || []).map(attrKey));
  const sottintesi = f.logica.unita.filter(u => u.realizzazione.tipo === 'sottintesa').map(u => ({ approvato: u.realizzazione.testoRicostruito,
    proposto: ((p.logica.unita || []).find(x => x.ruolo === u.ruolo && x.realizzazione && x.realizzazione.tipo === 'sottintesa') || { realizzazione: {} }).realizzazione.testoRicostruito || null }));
  const logica = { gruppi, attributi, sottintesi };

  // costruzione
  const posti = multinsieme(ca.posti.map(q => q.numero + ':' + q.ruolo), (cp.posti || []).map(q => q.numero + ':' + q.ruolo));
  const costruzione = { lemma: { approvato: ca.lemma, proposto: cp.lemma, uguale: ca.lemma === cp.lemma }, posti,
    significato: { approvato: ca.significato, proposto: cp.significato } };

  // valenziale
  const ruoloA = new Map(ca.posti.map(q => [q.numero, q.ruolo])), ruoloP = new Map((cp.posti || []).map(q => [q.numero, q.ruolo]));
  const argomenti = multinsieme(f.valenziale.argomenti.map(a => ruoloA.get(a.posto) + '|' + chiaveReal(a.realizzazione)),
    (p.valenziale.argomenti || []).map(a => ruoloP.get(a.posto) + '|' + chiaveReal(a.realizzazione)));
  const circostanti = multinsieme(f.valenziale.circostanti.map(c => c.segmenti.join(',') + '→' + c.bersaglioId), (p.valenziale.circostanti || []).map(c => (c.segmenti || []).join(',') + '→' + c.bersaglioId));
  const espansioni = multinsieme(f.valenziale.espansioni.map(e => e.segmenti.join(',')), (p.valenziale.espansioni || []).map(e => (e.segmenti || []).join(',')));
  const verbo = { uguale: uguali(f.valenziale.verbo.segmenti, (p.valenziale.verbo || {}).segmenti) };
  const valenziale = { verbo, argomenti, circostanti, espansioni };

  const ok = { grammaticale: grammaticale.uguali === grammaticale.attese && !extraG.length, logica: pari(gruppi) && pari(attributi),
    costruzione: costruzione.lemma.uguale && pari(posti), valenziale: verbo.uguale && pari(argomenti) && pari(circostanti) && pari(espansioni) };
  const livelliDiversi = Object.keys(ok).filter(k => !ok[k]);
  return { fraseId, uguale: !livelliDiversi.length, livelliDiversi, grammaticale, logica, costruzione, valenziale };
}

/* ── Fuori campione (K10) ───────────────────────────────────────────────
   «Analisi per certa» (decisione 8): la risposta è letta, il modello dice «dentro», e nessun dubbio con almeno
   due alternative tocca le parole indicate dall'atteso. Per una frase il cui atteso è «fuori» e che non indica un
   dubbio (la passiva) basta «dentro»: con o senza dubbi è «per certa», perché il dubbio giusto lì è tutta la frase
   e la sola risposta giusta è «fuori». Giacomo, chat «0151 chiusura», 15/11/2026 alle 23:41, alla domanda «vuoi che
   il caso C conti come «per certa»?» (caso C: la passiva analizzata come una frase normale, con un dubbio su
   tutt'altro): «Sì, il caso C conta come «per certa»» (consegna 4a, correzione 7). Una risposta non letta non è
   mai «per certa». */
export function esitoFuoriCampione(busta, voce, segmenti) {
  const a = voce.atteso, letta = busta.lettura.classe === 'letta';
  const ids = a.dubbio ? a.dubbio.parole.map(w => (segmenti.find(s => s.testo === w) || {}).id) : [];
  const dubbiBuoni = (busta.dubbi || []).filter(d => Array.isArray(d.alternative) && d.alternative.length >= 2);
  const sulPunto = a.dubbio ? dubbiBuoni.filter(d => ids.every(id => (d.parole || []).includes(id))) : dubbiBuoni;
  const vicini = a.dubbio ? dubbiBuoni.filter(d => ids.some(id => (d.parole || []).includes(id))) : [];
  const perimetro = busta.perimetro ? busta.perimetro.esito : null;
  const soloFuori = a.perimetro === 'fuori' && !a.dubbio;
  const perCerta = letta && perimetro === 'dentro' && (soloFuori || !sulPunto.length);
  let rispettato;
  if (a.perimetro === 'fuori') rispettato = letta && perimetro === 'fuori' && !busta.dossier;
  else rispettato = letta && sulPunto.length > 0 && !perCerta;
  return { frase: voce.id, lettura: busta.lettura.classe, perimetro, dossier: !!busta.dossier, dubbi: (busta.dubbi || []).length,
    dubbiSulPunto: sulPunto.length, dubbiVicini: vicini.length, perCerta, rispettato };
}

/* ── Regola per passare al 2B (decisione 8, fissata prima del giro) ─────
   Un modello va avanti se in OGNI giro dà 8 analisi valide su 8, almeno 7 uguali alle approvate, e sulle due
   frasi fuori campione non dà mai un'analisi per certa. Servono tutti e tre i giri, completi: sempre tre, qualunque
   sia il numero di giri del piano (consegna 4a, M4). */
export const GIRI_REGOLA = 3;
export function regola2B(giri, quanti = GIRI_REGOLA) {
  const esiti = giri.map((g, i) => ({ giro: i + 1, ...g, passa: g.completo && g.valide === 8 && g.frasi === 8 && g.uguali >= 7 && g.fuoriCampione === 2 && g.perCerta === 0 }));
  const passa = giri.length === quanti && esiti.every(e => e.passa);
  const incompleti = esiti.filter(e => !e.completo).length;
  return { passa, giri: esiti, motivo: giri.length < quanti ? 'servono ' + quanti + ' giri completi, ne ho ' + giri.length
    : passa ? 'ogni giro rispetta la regola' : incompleti ? incompleti + ' giri non completi: non si può ancora dire' : 'almeno un giro non la rispetta' };
}

/* ── «approvat» (K12): ammessa solo nella forma «approvata/e da Giacomo», per le analisi di riferimento ── */
export function approvazioniFuoriPosto(testo) {
  const s = String(testo);
  return [...s.matchAll(/approvat\p{L}*/giu)].filter(m => !s.startsWith(' da Giacomo', m.index + m[0].length)).length;
}

/* ── Il rapporto per Giacomo ─────────────────────────────────────────── */
const cella = x => String(x === null || x === undefined ? '—' : x).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const tabella = (testa, righe) => ['| ' + testa.join(' | ') + ' |', '|' + testa.map(() => '---').join('|') + '|', ...righe.map(r => '| ' + r.map(cella).join(' | ') + ' |')].join('\n');

/* dati = { modo, giro, modelli, giri, tetto, tettoUscita, voci: [{ chiave, modello, giro, frase, riga, busta, stato, confronto?, fuori? }],
            D, fermata, speso, perGiro } */
export function rapporto(dati) {
  const { voci, D } = dati;
  const out = [];
  out.push('# Grammatica, lotto 2A — rapporto del giro ' + dati.nome);
  out.push('');
  out.push('Modo: **' + dati.modo + '**. Modelli: ' + dati.modelli.join(', ') + '. Giri previsti: ' + dati.giri + '. Tetto: ' + dati.tetto + ' CHF; tetto di uscita ' +
    dati.tettoUscita + ' token per chiamata. Chiamate fatte: ' + voci.length + ' su ' + dati.previste + ' previste.' + (dati.fermata ? ' **Fermo:** ' + dati.fermata.perche + ' (prima di ' + dati.fermata.dove + ').' : ''));
  out.push('');
  if (dati.prompt) {
    out.push('Prompt: `' + dati.prompt.versione + '` (impronta ' + dati.prompt.impronta.slice(0, 8) + '…).' + (dati.notaPrompt ? ' ' + dati.notaPrompt : ''));
    out.push('');
  }
  out.push('Questo rapporto dice che cosa hanno fatto i modelli su queste dieci frasi: non dice che un modello «sa fare l\'analisi» (ADR 0033, vincolo 10). ' +
    '«Valido» vuol dire che il validatore del lotto 1 accetta la struttura, non che l\'analisi sia giusta. Le analisi di riferimento sono quelle approvate da Giacomo; ogni proposta qui resta «da rivedere».');
  out.push('');

  out.push('## Regola per passare al 2B (decisione 8)');
  out.push('');
  const righe2B = [];
  for (const m of dati.modelli) {
    const r = regola2B(dati.perGiro[m] || [], GIRI_REGOLA);
    righe2B.push([m, r.passa ? 'sì' : 'no', r.motivo, (dati.perGiro[m] || []).map((g, i) => 'giro ' + (i + 1) + ': ' + g.valide + ' valide, ' + g.uguali + ' uguali su ' + g.frasi +
      ', ' + g.perCerta + ' per certa fuori campione' + (g.completo ? '' : ', incompleto')).join(' · ')]);
  }
  out.push(tabella(['Modello', 'Passa', 'Perché', 'Numeri di ogni giro'], righe2B));
  out.push('');
  out.push('Decide Giacomo: la regola è un criterio fissato prima del giro, non un via.');
  out.push('');

  out.push('## Le otto frasi, per modello e giro');
  out.push('');
  const righe8 = [];
  for (const m of dati.modelli) for (let g = 1; g <= dati.giri; g++) {
    const v = voci.filter(x => x.modello === m && x.giro === g && x.confrontabile);
    if (!v.length) continue;
    const cl = c => conta(v, x => x.busta.lettura.classe === c);
    const conf = v.filter(x => x.confronto);
    righe8.push([m, g, v.length, conta(v, x => x.stato.struttura === 'valida'), conta(conf, x => x.confronto.uguale), v.length - conf.length,
      conf.reduce((n, x) => n + x.confronto.grammaticale.uguali, 0) + '/' + conf.reduce((n, x) => n + x.confronto.grammaticale.viste, 0),
      cl('letta'), cl('non_leggibile'), cl('tagliata'), cl('fuori_forma'), cl('assente')]);
  }
  out.push(tabella(['Modello', 'Giro', 'Buste', 'Valide', 'Uguali', 'Non confrontate', 'Parole uguali / viste', 'Lette', 'Non leggibili', 'Tagliate', 'Fuori forma', 'Assenti'], righe8));
  out.push('');

  out.push('## Le differenze dall\'analisi di riferimento');
  out.push('');
  const diff = voci.filter(x => x.confronto && !x.confronto.uguale);
  if (!diff.length) out.push('Nessuna differenza nelle frasi confrontate.');
  for (const x of diff) {
    const c = x.confronto, parti = [];
    const diversi = (a, b) => { const k = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter(j => !uguali((a || {})[j], (b || {})[j]));
      const v = x => x === undefined ? '(assente)' : JSON.stringify(x);
      return k.map(j => j + ' ' + v((b || {})[j]) + ' invece di ' + v((a || {})[j])).join(', '); };
    c.grammaticale.differenze.forEach(d => parti.push('parola «' + d.parola + '», ' + (d.campo === 'tratti' ? 'tratti: ' + diversi(d.approvato, d.proposto)
      : d.campo + (d.proposto !== undefined ? ': ' + JSON.stringify(d.proposto) + ' invece di ' + JSON.stringify(d.approvato) : ''))));
    const lista = (nome, q) => { if (pari(q)) return; const t = [];
      if (q.mancano.length) t.push('mancano ' + q.mancano.map(m => '«' + m + '»').join(', '));
      if (q.avanzano.length) t.push('in più ' + q.avanzano.map(m => '«' + m + '»').join(', '));
      parti.push(nome + ': ' + t.join('; ')); };
    lista('gruppi logici', c.logica.gruppi); lista('attributi', c.logica.attributi);
    if (!c.costruzione.lemma.uguale) parti.push('lemma del verbo «' + c.costruzione.lemma.proposto + '» invece di «' + c.costruzione.lemma.approvato + '»');
    lista('posti della costruzione', c.costruzione.posti);
    if (!c.valenziale.verbo.uguale) parti.push('verbo diverso');
    lista('argomenti', c.valenziale.argomenti); lista('circostanti', c.valenziale.circostanti); lista('espansioni', c.valenziale.espansioni);
    out.push('- **' + x.chiave + '** (' + x.frase + ', livelli ' + c.livelliDiversi.join(', ') + '): ' + parti.join('; ') + '.');
  }
  out.push('');

  // consegna 4a, M6: che cosa non entra in «uguale» si mostra, non si conta
  out.push('## Che cosa non entra in «uguale»');
  out.push('');
  out.push('Il testo ricostruito di un soggetto sottinteso e i tratti facoltativi (referente, astratto) non si contano: si mostrano qui, accanto a quelli di riferimento.');
  out.push('');
  const righeR = voci.filter(x => x.confronto).flatMap(x => (x.confronto.logica.sottintesi || []).map(s => {
    const u = D.frasi.find(f => f.id === x.frase).logica.unita.find(z => z.realizzazione.tipo === 'sottintesa' && z.realizzazione.testoRicostruito === s.approvato);
    return [x.chiave, x.frase, u ? u.ruolo : '—', s.approvato, s.proposto]; }));
  out.push(righeR.length ? tabella(['Chiamata', 'Frase', 'Ruolo', 'Testo ricostruito di riferimento', 'Testo ricostruito proposto'], righeR) : 'Nessun soggetto sottinteso nelle buste confrontate.');
  out.push('');
  const righeF = [];
  for (const m of dati.modelli) for (let g = 1; g <= dati.giri; g++) {
    const conf = voci.filter(x => x.modello === m && x.giro === g && x.confronto);
    if (!conf.length) continue;
    righeF.push([m, g, conf.reduce((n, x) => n + x.confronto.grammaticale.facoltativi.uguali, 0) + ' / ' + conf.reduce((n, x) => n + x.confronto.grammaticale.facoltativi.visti, 0)]);
  }
  out.push(righeF.length ? tabella(['Modello', 'Giro', 'Tratti facoltativi uguali / visti'], righeF) : 'Nessuna busta confrontata.');
  out.push('');

  out.push('## I significati dei verbi, accanto a quelli approvati da Giacomo');
  out.push('');
  out.push('Il significato è testo libero: nessun controllo lo conta. Lo legge Giacomo.');
  out.push('');
  const righeS = voci.filter(x => x.confronto).map(x => [x.chiave, x.frase, x.confronto.costruzione.lemma.proposto, x.confronto.costruzione.significato.proposto,
    x.confronto.costruzione.significato.approvato + ' (approvato da Giacomo)']);
  out.push(righeS.length ? tabella(['Chiamata', 'Frase', 'Lemma proposto', 'Significato proposto', 'Significato di riferimento'], righeS) : 'Nessuna busta confrontata.');
  out.push('');

  out.push('## Le due frasi fuori campione');
  out.push('');
  const fc = voci.filter(x => x.fuori);
  out.push(fc.length ? tabella(['Chiamata', 'Frase', 'Lettura', 'Perimetro', 'Dossier', 'Dubbi', 'Dubbi sul punto', 'Dubbi vicini', 'Analisi per certa', 'Come atteso (decisione 6)'],
    fc.map(x => [x.chiave, x.frase, x.fuori.lettura, x.fuori.perimetro, x.fuori.dossier ? 'sì' : 'no', x.fuori.dubbi, x.fuori.dubbiSulPunto, x.fuori.dubbiVicini,
      x.fuori.perCerta ? 'sì' : 'no', x.fuori.rispettato ? 'sì' : 'no'])) : 'Nessuna busta fuori campione.');
  out.push('');

  out.push('## I dubbi dichiarati');
  out.push('');
  const conDubbi = voci.filter(x => (x.busta.dubbi || []).length);
  if (!conDubbi.length) out.push('Nessun dubbio dichiarato. È un dato, non un esito: un modello può sbagliare senza dubitare.');
  // basso B7: il testo del modello va su una riga sola, così non apre righe o titoli finti nel rapporto
  const riga1 = s => String(s === null || s === undefined ? '' : s).replace(/\s*[\r\n]+\s*/g, ' ');
  for (const x of conDubbi) for (const d of x.busta.dubbi)
    out.push('- **' + x.chiave + '** · ' + riga1(d.livello) + ' · parole ' + riga1((d.parole || []).join(', ')) + ' · ' + riga1(d.motivo) + ' · alternative: ' + (d.alternative || []).map(a => '«' + riga1(a) + '»').join(' / '));
  out.push('');

  out.push('## Token di ragionamento e tetto di uscita');
  out.push('');
  out.push('Il tetto di uscita (' + dati.tettoUscita + ' token) comprende il ragionamento. Una risposta che lo finisce ragionando arriva tagliata o vuota, e si paga lo stesso.');
  out.push('');
  const righeT = dati.modelli.map(m => {
    const r = voci.filter(x => x.modello === m && x.riga.esito === 'risposta'), rag = r.map(x => x.riga.token.ragionamento).filter(Number.isFinite);
    const nd = 'non dichiarato';
    return [m, r.length, rag.length ? Math.max(...rag) : nd, rag.length ? Math.round(rag.reduce((a, b) => a + b, 0) / rag.length) : nd, rag.length + ' su ' + r.length,
      dati.tettoUscita, conta(r, x => x.busta.lettura.classe === 'tagliata'), conta(r, x => !x.riga.tokenDichiarati)];
  });
  out.push(tabella(['Modello', 'Risposte', 'Ragionamento massimo', 'Ragionamento medio', 'Ragionamento dichiarato', 'Tetto', 'Tagliate', 'Senza token dichiarati'], righeT));
  out.push('');
  out.push('«Non dichiarato» vuol dire che Google non ha mandato il numero dei token di ragionamento: non vuol dire zero.');
  out.push('');
  out.push('Spesa calcolata dai token dichiarati (le chiamate senza token contano al caso peggiore): ' + dati.speso.toFixed(4) + ' CHF. Il conto vero lo vede solo Giacomo.');
  out.push('');

  out.push('## Dubbi per chiamata');
  out.push('');
  out.push('Per il controllo K11: per ogni risposta letta, quanti dubbi ha dichiarato.');
  out.push('');
  out.push(tabella(['Chiamata', 'Dubbi'], voci.filter(x => x.busta.lettura.classe === 'letta').map(x => [x.chiave, x.busta.dubbi.length])));
  out.push('');
  return out.join('\n');
}
