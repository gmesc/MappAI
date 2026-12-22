/*
 * mappai-files-core.js — logica PURA dell'organizzazione file (010)
 * -----------------------------------------------------------------------
 * Nessun accesso a fs/DOM/rete: solo funzioni deterministiche condivise tra
 * main.js (costruzione path, piano migrazione, parsing sessioni) e il
 * renderer (registro attività). Testabile con `node --test`.
 *
 *  - ROOT_FOLDER / SUB            → nome cartella madre unica + sottocartelle
 *  - slug / safeName              → slug filename-safe · nome cartella leggibile FS-safe
 *  - isoDate                      → AAAA-MM-GG (ordina cronologicamente in Finder)
 *  - classFolder / activityLabel  → segmento classe · etichetta attività leggibile
 *  - sessionFolderName            → "2026-07-12 · Quiz · Fotosintesi (— ramo)"
 *  - sessionRelPath               → Attività di studio/<Classe>/<cartella sessione>
 *  - LEGACY / planMigration       → mappa cartelle storiche → nuova struttura + piano move
 *  - REPORT_FILES / sessionRecordFrom → riga del registro attività (Part 3)
 *
 * UMD: module.exports per Node, window.MappAIFilesCore per il browser.
 */
(function () {
  'use strict';

  // Cartella madre unica scelta dall'utente. Le sottocartelle vivono dentro.
  var ROOT_FOLDER = 'MappAI - file';
  var SUB = {
    projects: 'Progetti',
    maps: 'Mappe',                 // ex "MappAI - Vault" (Obsidian)
    activity: 'Attività di studio', // sessioni live/tutor/lavagna + report
    shared: 'File condivisi',      // ex "MappAI - Materiali docente"
    classes: 'Classi',             // ex "MappAI - Classi"
    gardens: 'Giardini',           // ex "MappAI - Knowledge Garden"
    /* Allievi (2/8): una cartella per allievo, dove finisce la sua tessera di
       accesso. Non ha una cartella storica da cui migrare — nasce qui, e chi ha
       già migrato non ce l'ha: si crea alla prima scrittura, non al setup. */
    students: 'Allievi',
    /* Sistema (0104, ADR 0023): tutto ciò che l'app scrive e che NON è una classe
       o un allievo — registri, diagnostica, attività, copie, classi.json. */
    system: 'Sistema'
  };

  /* ── LA STRUTTURA DELLA BETA.8 (0104, ADR 0023) ──────────────────────────────
     «MappAI - file» ha tre cartelle: Allievi, Classi, Sistema. I nomi stanno qui
     e basta (invariante 6): main.js, la Cabina e il piano della riorganizzazione
     (mappai-riordino-core.js) li leggono da qui. */
  var CREDENZIALI = 'Credenziali';            // Classi/Credenziali/credenziali-<classe|allievo>.pdf (bivi 7-8)
  var SENZA_CLASSE = 'Senza classe';          // Classi/Senza classe/[<materia>/]<progetto> (bivio 1, N8)
  var COPIE_MAPPE = 'Copie delle mappe';      // Sistema/Copie delle mappe/mm_<titolo>.json (N1)
  var USAGE = 'Registro consumi AI';
  var DIAGNOSTICA = 'Diagnostica';
  var ARCHIVIO = 'Archivio';
  /* Sistema/Figure/<impronta>.figure.json e indice.json (packet 0114, ADR 0024 rev. 1): le letture delle figure di un PDF,
     per impronta, fuori dai vault. Già dentro Sistema/: la riorganizzazione della beta.8 non la sposta. */
  var FIGURE = 'Figure';
  function depositoFigure(nome) { return SUB.system + '/' + FIGURE + (nome ? '/' + nome : ''); }
  var CLASSI_JSON = 'classi.json';
  var REGISTRO_RIORDINO = 'riorganizzazione-beta8.json';   // in Sistema/Diagnostica/
  /* Le cartelle in testa a «MappAI - file» che vanno dentro Sistema/ (bivi 2-4).
     «Analisi» no (N3): l'app non la scrive e non la legge. */
  var SISTEMA_DA_RADICE = [DIAGNOSTICA, USAGE, SUB.activity, SUB.shared, SUB.gardens, ARCHIVIO];
  /* Le tre cartelle che la struttura nuova crea; le altre nascono alla prima scrittura. */
  var RADICE_V2 = [SUB.students, SUB.classes, SUB.system];

  // Cartelle storiche in ~/Documents → destinazione nella nuova struttura.
  // kind: 'sessions' = ha sottocartelle-sessione da ribucketare per classe;
  //       'flat' = si sposta l'intero contenuto nella sub; 'vault' = idem (Mappe).
  var LEGACY = [
    { old: 'MappAI - Vault', sub: 'maps', kind: 'vault' },
    { old: 'MappAI - Live', sub: 'activity', kind: 'sessions' },
    { old: 'MappAI - Tutor', sub: 'activity', kind: 'sessions' },
    { old: 'MappAI - Lavagna', sub: 'activity', kind: 'sessions' },
    { old: 'MappAI - Knowledge Garden', sub: 'gardens', kind: 'flat' },
    { old: 'MappAI - Materiali docente', sub: 'shared', kind: 'flat' },
    { old: 'MappAI - Classi', sub: 'classes', kind: 'flat' }
  ];

  function slug(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
  }

  // Nome cartella/file LEGGIBILE ma FS-safe: conserva spazi e accenti, rimuove
  // solo i caratteri illegali su macOS/Windows e il punto/spazio finale.
  function safeName(s, fallback) {
    var out = String(s == null ? '' : s)
      .replace(/[\/\\:*?"<>|\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ').trim()
      .replace(/[. ]+$/, '');
    return out || (fallback || '');   // niente 'x' implicito: il chiamante sceglie il fallback
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  // AAAA-MM-GG dalla data (ms, Date o ISO); default = ora.
  function isoDate(d) {
    var x = d ? new Date(d) : new Date();
    if (isNaN(x.getTime())) x = new Date();
    return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate());
  }

  function classFolder(className) {
    return safeName(className, 'Senza classe');
  }

  // ── Naming cartelle di classe / vault mappa (011) ───────────────────────
  // Nome cartella-classe che contiene i vault-mappa: "<sede>-<classe>" se la
  // classe ha una sede, altrimenti solo la classe (fallback 'Senza classe').
  function mapClassFolder(sede, className, classDir) {
    if (classDir) {
      if (safeName(classDir) !== classDir || classDir.startsWith('.')) throw new Error('Cartella di annualità non valida');
      return classDir;
    }
    var s = safeName(sede, '');
    if (s) {
      var hasClass = className != null && String(className).trim() !== '';
      return safeName(hasClass ? (s + '-' + className) : s, 'Senza classe');
    }
    return classFolder(className);
  }

  // Nome cartella del vault-mappa dal titolo del progetto (fallback 'Mappa').
  function vaultFolderName(rootLabel) {
    return safeName(rootLabel, 'Mappa');
  }

  /* ── IL TITOLO DEL PROGETTO (14/8) ────────────────────────────────────────
     Il titolo del progetto E il nome della cartella del vault sono LA STESSA
     COSA (`vaultFolderName` lo prende di lì): quindi il titolo non può contenere
     ciò che una cartella non ammette. Prima la ripulitura viveva sparsa — un
     `replace` nel ramo KG di `startGeneration`, `safeName` al momento di scrivere
     su disco — e chi scriveva il titolo a mano ne restava fuori: da un PDF
     nasceva un progetto «Il Clima.pdf», e la cartella si chiamava così.
     Qui la regola è una sola, pura e provata.

     `titoloDaFile` = dal NOME DI UN FILE: toglie l'estensione e rende i
     separatori dei file (trattino basso, trattino) spazi, perché in un nome di
     file stanno al posto degli spazi. `titoloProgetto` = da un titolo QUALUNQUE
     (scritto a mano o dedotto): toglie una coda che è chiaramente un'estensione
     e sanifica per il filesystem, ma NON tocca i trattini — «Storia 1914-1918»
     è un titolo, non un nome di file. */
  var ESTENSIONI = [
    'pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'csv', 'tsv', 'epub',
    'ppt', 'pptx', 'xls', 'xlsx', 'json', 'html', 'htm', 'xml',
    'mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'mp4', 'mov', 'webm', 'mkv', 'avi',
    'png', 'jpg', 'jpeg', 'webp', 'gif'
  ];
  var RE_EST = new RegExp('\\.(' + ESTENSIONI.join('|') + ')\\s*$', 'i');

  function titoloProgetto(raw, fallback) {
    var s = String(raw == null ? '' : raw).trim();
    /* Due giri: «appunti.pdf.pdf» capita, e una coda sola lascerebbe l'altra. */
    for (var i = 0; i < 2 && RE_EST.test(s); i++) s = s.replace(RE_EST, '').trim();
    return safeName(s, fallback == null ? '' : fallback);
  }

  function titoloDaFile(fileName, fallback) {
    var s = String(fileName == null ? '' : fileName).trim();
    /* qui l'estensione si toglie SEMPRE, anche se non è fra quelle note: è un
       nome di file, l'ultimo punto è l'estensione per definizione */
    s = s.replace(/\.[^/.\s]{1,8}\s*$/, '');
    s = s.replace(/[_-]+/g, ' ');
    return titoloProgetto(s, fallback);
  }

  // Segmento DISCIPLINA dentro il contenitore di classe (29/7). '' = nessun
  // livello disciplina → il vault resta figlio diretto della classe (comportamento
  // storico, mai rotto per le classi senza discipline assegnate).
  function disciplineFolder(discipline) {
    return safeName(discipline, '');
  }

  /* «Generico» (15/8 sera): il contenitore dei vault SENZA classe. Prima
     restavano piatti in Mappe/, mescolati agli export .json; ora stanno in
     Mappe/Generico/<vault>. È un NOME RISERVATO, dichiarato qui e basta:
     chi scrive lo usa (mapVaultParents), chi legge lo RITRADUCE in classDir
     null (classDirDaCartella) — perché get-all-vaults deduce la classe dalla
     POSIZIONE, e senza la ritraduzione «Generico» diventerebbe una classe
     fantasma nei chip e nei filtri, e i progetti generici (classDir null)
     perderebbero la loro mappa. Sotto Generico NON ci sono sottocartelle di
     materia. Non è in VAULT_CONTAINER_EXCLUDE: va scandito come contenitore. */
  var GENERICO = 'Generico';
  /* 0104 (ADR 0023, bivio 1; N5): i progetti senza classe NUOVI nascono in
     «Senza classe», con la struttura nuova (Classi/Senza classe) e con quella di
     prima (Mappe/Senza classe). «Generico» resta un nome che si LEGGE: i progetti
     che ci stanno non spariscono, e la riorganizzazione li porta in Senza classe.
     A differenza di Generico, sotto Senza classe la riorganizzazione mette il
     livello materia quando `index.yaml` la dichiara (N4): chi legge lo accetta. */

  // Il lettore ritraduce il nome del contenitore in classDir: Generico, Senza classe → null.
  function classDirDaCartella(nome) {
    var n = String(nome == null ? '' : nome);
    if (!n || n === GENERICO || n === SENZA_CLASSE) return null;
    return n;
  }

  // Segmenti RELATIVI alla base dei progetti (Classi/ o, prima, Mappe/):
  //   [Senza classe] senza classe · [classe] · [classe, disciplina]
  // Unica fonte del nesting: renderer (auto-vault, backfill, pipeline) e main.js
  // costruiscono il path da qui, non concatenando a mano. I vault piatti già
  // su disco (comportamento storico) restano leggibili: qui si decide solo dove
  // vanno quelli NUOVI.
  function mapVaultParents(classDir, discipline) {
    var c = safeName(classDir, '');
    if (!c) return [SENZA_CLASSE];
    var d = disciplineFolder(discipline);
    return d ? [c, d] : [c];
  }

  /* Radice del vault di una mappa (2/8). Con un profilo ALLIEVO attivo le mappe
     non stanno in «Mappe» insieme a quelle di classe: vivono dentro la cartella
     di quell'allievo, «Allievi/<nome>/Mappe». Il motivo è di sostanza, non di
     ordine — una mappa fatta per un allievo con misure compensative è materiale
     suo, e mescolarla a quelle della classe ne perde la destinazione.
     Classe e allievo si escludono a vicenda (lo impone già il contesto attivo),
     quindi con l'allievo non c'è nesting di classe/disciplina.
     `basi` = { maps, students } da `files-root-get`.
     0104 (N5): la cartella dell'allievo contiene direttamente i suoi progetti,
     «Allievi/<nome>/<progetto>» — non più «Allievi/<nome>/Mappe». Chi legge
     accetta ancora la forma di prima (get-all-vaults). */
  function mapVaultRoot(basi, allievo) {
    var a = safeName(allievo, '');
    if (!a || !basi || !basi.students) return (basi && basi.maps) || '';
    return [basi.students, a].join('/');
  }
  /* I segmenti di classe/disciplina valgono SOLO fuori dalla cartella di un
     allievo: dentro, il percorso è già personale. */
  function mapVaultParentsFor(allievo, classDir, discipline) {
    return safeName(allievo, '') ? [] : mapVaultParents(classDir, discipline);
  }

  // Sanitizzazione del percorso relativo scritto dentro un vault dalla pipeline
  // (constitution V). Ammessi SOLO: un file nel root del vault (es. pipeline.json),
  // un file dentro 'Materiale Studio/' oppure dentro 'Fonti/' (PDF originali
  // delle fonti, 22/7/26 — anteprima ELABORA persistente). Nega `..`, path
  // assoluti, drive Windows, caratteri illegali. Ritorna il path normalizzato
  // (forward slash) o null se illegale — il chiamante (main.js) NON reimplementa
  // le regole.
  var SORGENTI = 'Sorgenti';   // Materiale Studio/Sorgenti/ — i gemelli .html dei fogli (6/9)
  function sanitizeVaultRelPath(relPath) {
    var raw = String(relPath == null ? '' : relPath).replace(/\\/g, '/').trim();
    if (!raw) return null;
    if (raw.charAt(0) === '/' || /^[a-zA-Z]:/.test(raw)) return null;   // assoluto / drive
    var segs = raw.split('/').filter(function (s) { return s !== '' && s !== '.'; });
    if (!segs.length || segs.indexOf('..') >= 0) return null;
    for (var i = 0; i < segs.length; i++) {
      if (safeName(segs[i], '') !== segs[i]) return null;              // illegali / trailing
    }
    if (segs.length === 1) return segs[0];                            // file nel root
    /* 'Allegati' (2/8): il PDF ORIGINALE della fonte, quando la pipeline è
       chiesta di conservarlo accanto ai materiali. È la cartella che il
       contratto del vault già prevede per i media, e resta separata da 'Fonti',
       dove ELABORA mette gli originali che gli servono per l'anteprima. */
    if (segs.length === 2 && (segs[0] === 'Materiale Studio' || segs[0] === 'Fonti' || segs[0] === 'Allegati')) return segs.join('/');
    /* 'Documenti' (0077, ADR 0018): i documenti salvati, un file per documento.
       Due segmenti esatti; non viaggia all'allievo (relVaultStudente non la
       conosce) e gli elenchi dei materiali non la guardano. */
    if (segs.length === 2 && segs[0] === 'Documenti') return segs.join('/');
    /* 'Materiale Studio/Sorgenti' (6/9): i gemelli `.html` dei fogli di domande
       aperte — la sorgente col `qp-set` che prima viveva solo nell'archivio in
       localStorage di UN computer. Sottocartella e non fratello del PDF, di
       proposito: `vault-materials-list` non ricorre, quindi gli elenchi di
       ELABORA e INSEGNA non vedono una riga in più. Solo questa sottocartella,
       solo un livello: il resto del vault resta com'è. */
    if (segs.length === 3 && segs[0] === 'Materiale Studio' && segs[1] === SORGENTI) return segs.join('/');
    /* 'Consegne/<studente>/<file>' (7/9, scambio con MappAI studente): il PDF delle
       risposte che l'allievo manda dall'iPad. Tre segmenti esatti: la cartella
       dello studente e il file, niente di più profondo. `read-vault-file` la
       usa quando INSEGNA apre una consegna nella tela. */
    if (segs.length === 3 && segs[0] === CONSEGNE) return segs.join('/');
    /* 'Sistema/Figure/<file>.json' (packet 0114; Giacomo, 20/10: «apri il percorso»): il deposito delle letture delle
       figure, scritto con `vaultPath` = la radice di «MappAI - file». Tre segmenti esatti e solo JSON. */
    if (segs.length === 3 && segs[0] === SUB.system && segs[1] === FIGURE && /\.json$/i.test(segs[2])) return segs.join('/');
    return null;
  }

  /* ── IL CARATTERE NEL NOME DEL FILE (7/9) ───────────────────────────────────
     Dal 18/8 ogni materiale generato finisce con « - <Carattere>» (buildFileName in
     pipeline-core). Conseguenza voluta allora, pesante oggi (Giacomo, 7/9): cambiando
     carattere la cartella CRESCE — «Quiz-MC-Clima - TM Sans.pdf» accanto a
     «Quiz-MC-Clima.pdf» — e chi rilegge i nomi scambia il suffisso per il nome di una
     copia. Qui la regola che li distingue: le ETICHETTE dei caratteri (quelle di oggi
     e quelle che i file vecchi portano ancora: «TestMe Sans» prima della OFL) e due
     funzioni pure — `senzaCarattere` toglie il suffisso, `variantiDaPotare` dice quali
     file di una cartella sono lo STESSO documento in un altro carattere. */
  var ETICHETTE_CARATTERE = ['Space Mono', 'TM Sans', 'TM Alt', 'Atkinson Hyperlegible Next', 'Atkinson Hyperlegible', 'TestMe Sans', 'TestMe Alt'];
  function _etichette(extra) {
    var out = ETICHETTE_CARATTERE.slice();
    (extra || []).forEach(function (e) { e = String(e || '').trim(); if (e && out.indexOf(e) < 0) out.push(e); });
    return out.sort(function (a, b) { return b.length - a.length; });   /* la più lunga prima: «TM Alt» non ruba «TM Alt Bold» */
  }
  /* «Quiz-MC-Clima - TM Sans.pdf» → { stem: 'Quiz-MC-Clima', carattere: 'TM Sans', est: '.pdf' };
     un nome senza suffisso noto → carattere '' */
  function senzaCarattere(nomeFile, etichette) {
    var nome = String(nomeFile == null ? '' : nomeFile);
    var m = /\.[A-Za-z0-9]+$/.exec(nome);
    var est = m ? m[0] : '', base = est ? nome.slice(0, -est.length) : nome;
    var lst = _etichette(etichette);
    for (var i = 0; i < lst.length; i++) {
      var suf = ' - ' + lst[i];
      if (base.length > suf.length && base.slice(-suf.length) === suf) return { stem: base.slice(0, -suf.length), carattere: lst[i], est: est };
    }
    return { stem: base, carattere: '', est: est };
  }
  /* i nomi (nella stessa cartella) da togliere quando arriva `nuovo`: stesso stem e
     stessa estensione, nome diverso. Una copia con un nome suo («Quiz-MC-Clima-verifica
     ottobre - TM Sans.pdf») ha un altro stem e non si tocca. */
  function variantiDaPotare(esistenti, nuovo, etichette) {
    var n = senzaCarattere(nuovo, etichette);
    if (!n.stem || !n.est) return [];
    return (esistenti || []).filter(function (e) {
      if (e === nuovo) return false;
      var x = senzaCarattere(e, etichette);
      return x.stem === n.stem && x.est.toLowerCase() === n.est.toLowerCase();
    });
  }

  /* ── LO SCAMBIO CON MAPPAI STUDENTE (7/9) ──────────────────────────────────
     Tre regole che valgono su ENTRAMBI i lati (il file è copiato nel reader): */
  var CONSEGNE = 'Consegne';   // <vault>/Consegne/<studente>/ — ciò che gli allievi mandano
  /* ── CHE COSA VIAGGIA ALL'ALLIEVO: UN ELENCO CHIUSO (16/9) ─────────────────
     Era «tutto tranne i PDF di Materiale Studio». Ma MappAI aggiunge un genere
     di output ogni settimana, e ognuno sarebbe partito verso gli allievi senza
     che nessuno l'avesse deciso. Ora passa SOLO ciò che è nominato qui; un
     genere nuovo resta al docente finché qualcuno non lo aggiunge.
     Da `Materiale Studio/` viaggiano:
       · la sintesi `Sintesi*.html` (anche `Sintesi-voce*`) e il suo audio `Sintesi-audio*.mp3`;
       · i set di flashcard e quiz MC `set-*.json` (e i vecchi `*_set_*.json`);
       · da `Sorgenti/`, i gemelli `Domande-aperte*.html` — le SORGENTI delle prove.
     Tutto il resto (i PDF con le soluzioni in coda, gli export SVG/PNG, gli
     HTML degli altri generi) resta al docente: l'app se lo rigenera dalla mappa.
     ⚠️ Il nome basta perché i chiamanti guardano dentro `Materiale Studio`
     (la cartella la decide `relVaultStudente` qui sotto). */
  var MATERIALE_ALLIEVO = [/^Sintesi.*\.html?$/i, /^Sintesi-audio.*\.mp3$/i, /^set-.*\.json$/i, /_set_.*\.json$/i];
  var SORGENTI_ALLIEVO = [/^Domande.?aperte.*\.html?$/i];
  function _inElenco(elenco, nome) {
    return elenco.some(function (re) { return re.test(nome); });
  }
  function materialeSoloDocente(nomeFile) {
    return !_inElenco(MATERIALE_ALLIEVO, String(nomeFile == null ? '' : nomeFile).trim());
  }

  /* Che cosa del vault VA allo studente, elenco chiuso: la mappa (index.yaml,
     links.json, Nodi/**.md), i materiali qui sopra, e `Allegati/*` — la scheda
     didattica originale. NON va nient'altro: vista.json, qualita.json,
     pipeline.json, chat_state.json, fonti_e_link.txt, Studio Attivo/**, Chat/,
     Fonti/, Consegne/, i dotfile.
     Ritorna il rel normalizzato o null; la usa chi ESPONE (live-server) e chi
     RICEVE (l'adapter dello studente): fiducia zero nel manifest. */
  /* La chiave della mappa nel QR «Vault su iPad» (0109): `?s=<token>-<chiave>`.
     Il server dei materiali dà il vault solo al QR che nomina la mappa esposta:
     un QR di documento (solo il token), il QR di A dopo la condivisione di B o
     dopo un riavvio non portano più la mappa sbagliata. Non è un segreto (il
     gate resta il token), è un'etichetta: NFC, FNV-1a a 32 bit, base 36. */
  function chiaveVault(nome) {
    var s = String(nome == null ? '' : nome).trim();
    try { s = s.normalize('NFC'); } catch (e) { }
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }

  function relVaultStudente(relPath) {
    var raw = String(relPath == null ? '' : relPath).replace(/\\/g, '/').trim();
    if (!raw || raw.charAt(0) === '/' || /^[a-zA-Z]:/.test(raw)) return null;
    var segs = raw.split('/').filter(function (s) { return s !== '' && s !== '.'; });
    if (!segs.length || segs.indexOf('..') >= 0) return null;
    for (var i = 0; i < segs.length; i++) {
      if (safeName(segs[i], '') !== segs[i] || segs[i].charAt(0) === '.') return null;
    }
    if (segs.length === 1) return (segs[0] === 'index.yaml' || segs[0] === 'links.json') ? segs[0] : null;
    if (segs[0] === 'Nodi' && segs.length <= 3 && /\.md$/i.test(segs[segs.length - 1])) return segs.join('/');
    if (segs.length === 2 && segs[0] === 'Allegati') return segs.join('/');
    if (segs.length === 2 && segs[0] === 'Materiale Studio') return materialeSoloDocente(segs[1]) ? null : segs.join('/');
    if (segs.length === 3 && segs[0] === 'Materiale Studio' && segs[1] === SORGENTI && _inElenco(SORGENTI_ALLIEVO, segs[2])) return segs.join('/');
    return null;
  }
  /* L'identità dell'allievo: numero personale del registro + classe. La classe
     accetta SOLO una cifra 1-4 e una lettera latina, e si scrive MAIUSCOLA
     («1a» e «1A» devono finire nella stessa cartella); il numero solo cifre.
     Ritorna { numero, classe, id } o null; `id` è il nome della cartella. */
  function identitaStudente(numero, classe) {
    var n = String(numero == null ? '' : numero).replace(/\s+/g, '');
    var c = String(classe == null ? '' : classe).replace(/\s+/g, '').toUpperCase();
    if (!/^[0-9]{1,12}$/.test(n) || !/^[1-4][A-Z]$/.test(c)) return null;
    return { numero: n, classe: c, id: c + '-' + n };
  }

  // Cartelle note NON-vault dentro Mappe/: escluse dalla scansione a 2 livelli
  // (contenitori di sistema, mai vault) — main.js importa questa costante.
  /* I contenitori di ripiego (chat, quiz, studio senza vault): con la struttura
     nuova vivono in Sistema/<nome> (0104, N2). */
  var CONTENITORI_RIPIEGO = ['Chat', 'Quiz e Flashcard', 'Studio Attivo'];
  /* 0104: «Credenziali» sta in Classi/ accanto alle classi, ma non contiene progetti. */
  var VAULT_CONTAINER_EXCLUDE = CONTENITORI_RIPIEGO.concat([CREDENZIALI]);

  // Codici attività → etichetta leggibile. Passa-attraverso in Title Case se ignoto.
  var ACT = {
    quiz: 'Quiz', 'vero-falso': 'Vero-Falso', cloze: 'Cloze',
    domande: 'Domande', 'domande-mie': 'Domande',
    tutor: 'Tutor AI', 'chatta-e-scrivi': 'Tutor AI',
    lavagna: 'Lavagna', timeline: 'Timeline', costruzione: 'Timeline',
    materiali: 'Materiali', live: 'Studio attivo'
  };
  function activityLabel(a) {
    var k = slug(a);
    if (ACT[k]) return ACT[k];
    var raw = safeName(a, '');
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Attività';
  }

  // Nome cartella sessione: "2026-07-12 · Quiz · Fotosintesi" (+ " — <ramo>").
  // Deterministico da (date, activity, map, scope) → resume idempotente nello stesso giorno.
  function sessionFolderName(o) {
    o = o || {};
    var base = [isoDate(o.date), activityLabel(o.activity), safeName(o.map, 'Mappa')].join(' · ');
    if (o.scope) base += ' — ' + safeName(o.scope, '');
    return safeName(base, 'sessione');
  }

  // Path RELATIVO alla cartella madre: Attività di studio/<Classe>/<cartella sessione>.
  function sessionRelPath(o) {
    return [SUB.activity, classFolder(o && o.className), sessionFolderName(o)];
  }

  // Progressivo somministrazioni: più quiz per la stessa classe/mappa lo STESSO giorno
  // non devono ricadere sulla stessa cartella (→ ripresa della sessione precedente,
  // spesso già CHIUSA). Dato l'elenco delle cartelle già presenti nel genitore e il
  // nome base (senza suffisso), ritorna { next, last, maxSeq }:
  //   next  = suffisso NN (≥2 cifre) della PROSSIMA somministrazione ('00' se è la prima)
  //   last  = nome cartella col seq più alto già presente (null se nessuna) → il chiamante
  //           decide se RIPRENDERLA (crash-safe, se ancora aperta) o crearne una nuova
  //   maxSeq= seq massimo trovato (-1 se nessuna)
  // Match solo su "<baseName><sep><cifre>" → cartelle di attività diverse non interferiscono.
  function sessionSeq(existing, baseName, sep) {
    sep = (sep == null) ? ' · ' : sep;
    var esc = function (s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
    var rx = new RegExp('^' + esc(baseName) + esc(sep) + '(\\d{2,})$');
    var max = -1, last = null;
    (existing || []).forEach(function (nm) {
      var m = String(nm).match(rx);
      if (m) { var n = parseInt(m[1], 10); if (n > max) { max = n; last = String(nm); } }
    });
    return { next: String(max + 1).padStart(2, '0'), last: last, maxSeq: max };
  }

  // ── Piano di migrazione ─────────────────────────────────────────────────
  // Input: array descrittivo di ciò che è su disco (main.js lo costruisce con fs):
  //   [{ old:'MappAI - Live', kind:'sessions', sub:'activity',
  //      children:[{ folder:'foo-quiz-1a-...', className:'1ª A' }] }, ...]
  // Output: { moves:[{ from:['MappAI - Live','foo...'], to:['Attività di studio','1ª A','foo...'] }],
  //           dirs:[['Attività di studio','1ª A'], ...] }  — path relativi (array di segmenti).
  function planMigration(legacyOnDisk) {
    var moves = [], dirSet = Object.create(null), dirs = [];
    function ensureDir(segs) {
      var key = segs.join('/');
      if (dirSet[key]) return;
      dirSet[key] = true; dirs.push(segs);
    }
    (legacyOnDisk || []).forEach(function (L) {
      var subName = SUB[L.sub] || L.sub;
      if (L.kind === 'sessions') {
        ensureDir([subName]);
        (L.children || []).forEach(function (c) {
          var cls = classFolder(c.className);
          ensureDir([subName, cls]);
          moves.push({ from: [L.old, c.folder], to: [subName, cls, c.folder] });
        });
      } else {
        // flat/vault: sposta l'INTERO contenuto della cartella dentro la sub.
        ensureDir([subName]);
        (L.children || []).forEach(function (c) {
          moves.push({ from: [L.old, c.folder], to: [subName, c.folder] });
        });
      }
    });
    return { moves: moves, dirs: dirs };
  }

  // ── Registro attività (Part 3) ──────────────────────────────────────────
  var REPORT_FILES = {
    'report-domande.html': { which: 'questions', label: 'Report domande' },
    // 0127 (Giacomo, 27/10): il nome del bottone; le sessioni di prima tengono «report-studenti.html»
    'report-allievi.html': { which: 'students', label: 'Report allievi' },
    'report-studenti.html': { which: 'students', label: 'Report allievi' },
    'report-costruzione.html': { which: 'workshop', label: 'Report costruzione' },
    'report-tutor.html': { which: 'tutor', label: 'Report tutor' },
    'report-scelta.html': { which: 'scelta', label: 'Report domande a scelta' }
  };
  function reportMeta(fileName) {
    if (REPORT_FILES[fileName]) {
      return { which: REPORT_FILES[fileName].which, label: REPORT_FILES[fileName].label, file: fileName };
    }
    // report-<x>.html sconosciuto → etichetta dal nome
    var m = /^report-(.+)\.html$/i.exec(fileName);
    var lab = m ? m[1].replace(/[-_]+/g, ' ') : fileName;
    return { which: slug(lab), label: 'Report ' + lab, file: fileName };
  }

  // Costruisce la riga del registro da (session.json, results.json, file report).
  //   o: { folder, activityType, session (obj json), results (obj|null), reportFiles ([nomi]) }
  // participants/total robusti alle due forme (live: joined/absent; tutor: students/roster).
  function sessionRecordFrom(o) {
    o = o || {};
    var json = o.session || {};
    var s = json.session || json;            // session.json annida in .session
    var res = o.results || null;
    var roster = Array.isArray(json.roster) ? json.roster.length
      : (res && typeof res.joined === 'number' && typeof res.absent === 'number' ? res.joined + res.absent : null);
    var joinedArr = Array.isArray(json.students) ? json.students.length
      : (Array.isArray(res && res.students) ? res.students.length : null);
    var participants = res && typeof res.joined === 'number' ? res.joined
      : (joinedArr != null ? joinedArr : 0);
    var total = roster != null ? roster : (participants || 0);

    var reports = (o.reportFiles || [])
      .filter(function (f) { return /^report-.*\.html$/i.test(f); })
      .map(reportMeta)
      // ordine stabile: domande, studenti, poi il resto
      .sort(function (a, b) {
        var rank = { questions: 0, students: 1, workshop: 2, tutor: 2 };
        return (rank[a.which] == null ? 9 : rank[a.which]) - (rank[b.which] == null ? 9 : rank[b.which]);
      });

    return {
      folder: o.folder || '',
      activityType: o.activityType || '',
      activity: activityLabel(s.activity || o.activityType),
      map: safeName(s.name, '') || '',
      scope: s.scope ? safeName(s.scope, '') : '',   // '' = tutta la mappa
      className: s.className || '',
      projectId: idProgettoValido(s.projectId) ? s.projectId : '',   // 0139: di quale progetto è la sessione
      date: s.closedAt || s.startedAt || s.runningAt || null,
      closed: !!s.closedAt,
      participants: participants,
      total: total,
      reports: reports
    };
  }

  /* ══ I FILE DEI SET DI STUDIO in «Materiale Studio/» ══════════════════════
     🐛 Il guasto, trovato nel vault di «Project E» il 17/8: nella sua cartella
     c'erano NOVE file di set invece di tre — tre di un'altra mappa
     («Elettricità», id identici a quelli del suo vault) e tre in doppia copia.
     Due cause diverse, e vanno separate:
      · gli estranei sono la coda dell'invariante 20 (aprire un vault non
        dichiarava la propria identità, e il salvataggio finiva nella cartella
        della mappa precedente). Il difetto è chiuso dal 15/8, ma i file già
        scritti vengono riletti a ogni apertura e riscritti a ogni salvataggio:
        un cricchetto che si autoalimenta;
      · i doppioni nascono dalla RINOMINA. Il nome del file veniva dal TITOLO
        del set («2.1 Project E — Flashcard» → `2_1_project_e___flashcard…`):
        rinominato il progetto, i set prendono un nome nuovo e i vecchi restano
        lì, con lo stesso `id`.                                                */

  function _s(x) { return String(x == null ? '' : x); }
  /* Confronto fra NOMI di mappa: NFC (le due forme dell'accento convivono sul
     disco — invariante nota) e senza differenze di maiuscole o spazi ai bordi. */
  function _norm(x) {
    var s = _s(x).trim();
    try { s = s.normalize('NFC'); } catch (e) { /* runtime senza normalize */ }
    return s.toLowerCase();
  }

  /* Il nome sta sull'`id`, che non cambia mai — non sul titolo, che cambia con
     la rinomina del progetto e lascia orfani. */
  function nomeFileSet(set) {
    var id = _s(set && set.id).replace(/[^A-Za-z0-9_-]/g, '');
    return 'set-' + (id || 'senza-id') + '.json';
  }

  /* I set che appartengono DAVVERO a questo vault, in ordine di lettura.
     · scarta quelli marcati per un'altra mappa (`_mappa`, scritto dal
       salvataggio): un file estraneo non torna più in memoria, quindi non
       viene nemmeno riscritto — il cricchetto si spezza da sé;
     · deduplica per `id`: due file con lo stesso id SONO lo stesso set, e
       vince il primo letto. È la rete per i doppioni già sul disco.
     ⚠️ Un set SENZA `_mappa` si accetta: i file scritti prima non ce l'hanno,
     e scartarli farebbe sparire il lavoro di chi aggiorna. */
  function setsDelVault(sets, mappa) {
    var m = _norm(mappa), visti = {}, out = [];
    (sets || []).forEach(function (s) {
      if (!s) return;
      var suo = _s(s._mappa);
      if (suo && m && _norm(suo) !== m) return;
      var id = _s(s.id);
      if (id) { if (visti[id]) return; visti[id] = true; }
      out.push(s);
    });
    return out;
  }

  /* Quali file di set togliere dalla cartella dopo un salvataggio: quelli il
     cui `id` non è più fra i set salvati (cancellati o estranei) e quelli che
     portano lo STESSO id con un nome vecchio (i doppioni della rinomina).
     `esistenti` = [{nome, id}] letti dal disco.
     ⚠️ Con `sets` VUOTO non si pota niente: un salvataggio che per qualunque
     ragione arriva senza set non deve svuotare la cartella. */
  function setFileDaPotare(esistenti, sets) {
    var lista = sets || [];
    if (!lista.length) return [];
    var buoni = {};
    lista.forEach(function (s) { if (s && s.id) buoni[_s(s.id)] = nomeFileSet(s); });
    return (esistenti || []).filter(function (f) {
      var atteso = buoni[_s(f && f.id)];
      if (!atteso) return true;                 /* set non più fra i nostri */
      return _s(f.nome) !== atteso;             /* stesso set, nome superato */
    }).map(function (f) { return f.nome; });
  }

  /* ══ MATERIALI CHE NOMINANO UN'ALTRA MAPPA ═══════════════════════════════
     Per i SET la cartella si può allineare: l'app possiede la lista completa.
     Per i MATERIALI no — PDF e HTML si accumulano apposta (i sette «Domande
     aperte», i vari «Studio»), e non esiste una lista di ciò che «dovrebbe»
     esserci. Una potatura lì cancellerebbe lavoro vero. Quindi qui non si pota:
     si RICONOSCE e si dice, e a decidere è il docente.
     ⚠️ La trappola è la sottostringa: nel vault «Il Clima» ogni file nomina
     «Clima», che è ANCHE un'altra mappa — e una ricerca ingenua li segnala
     tutti. Un'etichetta contenuta nella mia non è mai un estraneo, e un nome
     che contiene già la MIA etichetta nemmeno.
     `nodi` (facoltativo) toglie l'altro falso positivo: un `Focus-<nodo>-…`
     porta il nome di un NODO, che può coincidere con quello di un'altra mappa.
     → l'etichetta estranea, o '' se il file è di casa. */
  function materialeEstraneo(nomeFile, mia, altre, nodi) {
    var n = _s(nomeFile);
    if (!n) return '';
    var mio = _s(mia);
    if (mio && _contiene(n, mio)) return '';        /* nomina già la mia mappa */
    var trovata = '';
    (altre || []).forEach(function (lab) {
      if (trovata) return;
      var l = _s(lab);
      if (!l || l.length <= 4) return;              /* nomi corti: troppi falsi */
      if (_norm(l) === _norm(mio)) return;
      if (mio && _contiene(mio, l)) return;         /* «Clima» dentro «Il Clima» */
      if (!_contiene(n, l)) return;
      /* un nodo con quel nome spiega il file meglio di una mappa estranea */
      var eNodo = (nodi || []).some(function (x) { return _norm(x) === _norm(l); });
      if (!eNodo) trovata = l;
    });
    return trovata;
  }
  /* «ago» compare in «pagliaio» come PAROLA, non come pezzo di un'altra parola:
     ai bordi ci vuole un separatore (o il bordo della stringa). */
  function _contiene(testo, ago) {
    var t = _norm(testo), a = _norm(ago);
    if (!a) return false;
    var i = t.indexOf(a);
    while (i >= 0) {
      var prima = i === 0 ? ' ' : t.charAt(i - 1);
      var dopo = (i + a.length >= t.length) ? ' ' : t.charAt(i + a.length);
      if (/[\s\-_.]/.test(prima) && /[\s\-_.]/.test(dopo)) return true;
      i = t.indexOf(a, i + 1);
    }
    return false;
  }

  /* Il nome del file dice a quale mappa appartiene?
     Non basta cercare l'etichetta intera: le etichette cambiano nel tempo (il
     vault «1-2 Orientarsi nel Paesaggio» ha materiali che dicono solo
     «Orientarsi nel Paesaggio») e un confronto secco li darebbe tutti per muti.
     Si guardano le PAROLE che contano — quelle lunghe, che i numeri di capitolo
     e gli articoli non sono: se almeno una compare nel nome, il file si sa
     attribuire. Muto è `Foglio-nodi-card -VERDE.pdf`, che non ne ha nessuna. */
  function nomeDiceLaMappa(nomeFile, mappa) {
    var n = _norm(nomeFile), parole = _paroleChiave(mappa);
    if (!parole.length) return true;        /* mappa senza nome: non si giudica */
    return parole.some(function (p) { return n.indexOf(p) >= 0; });
  }
  function _paroleChiave(mappa) {
    return _norm(mappa).split(/[^a-zà-ÿ0-9]+/i)
      .filter(function (p) { return p.length >= 4; });
  }

  /* ══ LA RETE DI SICUREZZA DEL VAULT (12/9/26) ═══════════════════════════════
     L'11 settembre una cartella con 42 nodi si è ritrovata con 14: non erano i
     resti di quella mappa, era UN'ALTRA mappa che rivendicava la stessa cartella
     (cronaca in docs/INCIDENTE-11-9-nodi-spariti.md). La causa è stata corretta,
     ma nessuno si era accorto di niente finché il docente non ha riaperto il
     progetto — e il lavoro era già sul disco.

     Questa funzione decide se, PRIMA di scrivere, va messa da parte una copia.
     Non blocca e non chiede: bloccare un salvataggio è il modo più sicuro per
     perdere il lavoro in un altro modo. Mette al riparo e lo dice.

     ⚠️ DUE CONDIZIONI INSIEME, e servono entrambe:
       · la quota — la mappa nuova è molto più piccola (sotto il 70%);
       · la differenza — mancano almeno otto nodi.
     Con la sola quota, una mappa di tre nodi che ne perde uno (67%) farebbe
     scattare la copia a ogni ritocco; con la sola differenza, una mappa di
     duecento nodi che ne perde otto verrebbe copiata per un'inezia. Misurate sul
     caso vero: 42 → 14 fa il 33% e −28, e passa da tutte e due le porte.

     ⚠️ Una cartella VUOTA non è un restringimento: è una mappa nuova. */
  function serveIstantanea(esistenti, nuovi, opts) {
    var o = Object.assign({ quota: 0.7, differenza: 8 }, opts || {});
    var e = parseInt(esistenti, 10) || 0;
    var n = parseInt(nuovi, 10) || 0;
    if (e <= 0) return { serve: false, perche: 'cartella nuova' };
    if (n >= e) return { serve: false, perche: 'la mappa non si restringe' };
    if (n >= e * o.quota) return { serve: false, perche: 'restringimento piccolo' };
    if (e - n < o.differenza) return { serve: false, perche: 'pochi nodi in meno' };
    return {
      serve: true, esistenti: e, nuovi: n, persi: e - n,
      perche: 'la mappa passa da ' + e + ' a ' + n + ' nodi'
    };
  }

  /* Quante istantanee si tengono: le ultime tre. Una cartella di versioni che
     cresce senza limite è un altro modo di perdere i dati — per esaurimento. */
  function istantaneeDaPotare(nomi, tieni) {
    var k = (typeof tieni === 'number') ? tieni : 3;
    var validi = (nomi || []).filter(function (x) { return /^\d{8}-\d{6}$/.test(String(x)); });
    validi.sort();                                   // il nome è la data: ordina da sé
    return validi.slice(0, Math.max(0, validi.length - k));
  }

  /* ── LA FORMA DELL'ID DI PROGETTO (0061, 29/09; ADR 0013) ──────────────────
     L'id di progetto viaggia ora dentro la cartella (`index.yaml › projectId`), e
     un `index.yaml` può arrivare da fuori: da un collega, da una copia, da un file
     scritto a mano. Ma l'id è anche la CHIAVE della fotografia in localStorage
     (`saveCurrentProject`): un `projectId: tutor_ai_projects` farebbe scrivere la
     fotografia sopra l'indice dei progetti. Vale solo la forma che l'app conia
     ('proj_' + Date.now()); qualunque altro valore vale come assente. Una fonte
     sola: la usano teach-core, usage-core, INSEGNA e main.js (inv. 6). */
  function idProgettoValido(x) {
    return typeof x === 'string' && /^proj_\d{10,16}$/.test(x);
  }

  // ADR 0039. Il nome leggibile è un risultato, mai una chiave di lettura.
  function annoProgetto(value) {
    const m = /^([1-9]\d{3})\s*(?:\/\s*(\d{2}|\d{4})|-\s*(\d{4}))$/.exec(String(value || '').trim());
    if (m) {
      const fine = String(Number(m[1]) + 1), indicato = m[2] || m[3];
      if (fine.length === 4 && fine.endsWith(indicato)) return m[1] + '-' + fine;
    }
    throw new Error('anno-non-valido');
  }

  // Una voce incompleta del vecchio registro deve poter essere corretta.
  // La validazione in scrittura resta affidata ad annoProgetto.
  function annoVisibile(value) {
    const testo = String(value ?? '').trim();
    if (!testo) return '';
    try { return annoProgetto(testo); }
    catch { return testo; }
  }

  function idProfiloValido(id) {
    return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
  }

  function datiProgetto({ titolo, materia = '', classe, allievo = '', profiloId, anno }) {
    const c = allievo ? null : classe;
    const p = {
      versione: 1, titolo: String(titolo || '').trim(), anno: annoProgetto(c?.year || anno),
      materia: String(materia || '').trim(), tipo: allievo ? 'allievo' : c ? 'classe' : 'generico',
      destinatario: String(allievo || c?.id || '').trim(),
      classe: String(c?.name || '').trim(), sede: String(c?.sede || '').trim(),
      classDir: c ? mapClassFolder(c.sede, c.name, c.classDir) : ''
    };
    // L'assenza è ammessa per leggere gli indici precedenti. Un ID guasto
    // non deve mai ricadere nel recupero per nome.
    if (profiloId !== undefined) {
      if (p.tipo !== 'allievo' || !idProfiloValido(profiloId)) throw new Error('profilo-id-non-valido');
      p.profiloId = profiloId;
    }
    if (!p.titolo || (c && !p.classe) || (p.tipo !== 'generico' && !p.destinatario))
      throw new Error('destinazione-incompleta');
    return p;
  }

  function verificaProgetto(p, anno) {
    if (!p || p.versione !== 1 || p.anno !== anno) throw new Error('indice-annuale-non-valido');
    const atteso = datiProgetto({
      titolo: p.titolo, materia: p.materia, anno,
      classe: p.tipo === 'classe' ? { id: p.destinatario, name: p.classe, sede: p.sede, classDir: p.classDir } : null,
      allievo: p.tipo === 'allievo' ? p.destinatario : '', profiloId: p.profiloId
    });
    if (Object.keys(atteso).some(k => atteso[k] !== p[k])) throw new Error('indice-annuale-non-valido');
    if (p.tipo === 'allievo' && !p.profiloId && p.profiloIncerto === true) atteso.profiloIncerto = true;
    return atteso;
  }

  // Un indice annuale si verifica contro la sua cartella. L'apertura manuale
  // può riguardare anche un formato precedente senza cartella dell'anno.
  // Una scheda discordante esclude l'adozione automatica per nome.
  function progettoDaIndice(doc, anno) {
    const p = anno === undefined ? doc.progetto : verificaProgetto(doc.progetto, anno);
    const scheda = doc.userProfile;
    if (p?.tipo === 'allievo' && !p.profiloId && scheda &&
        (Object.hasOwn(scheda, 'profiloId') || (scheda.nickname && scheda.nickname !== p.destinatario)))
      return { ...p, profiloIncerto: true };
    return p;
  }

  function nomeProgetto(p) {
    verificaProgetto(p, p.anno);
    const parti = [safeName(p.materia, 'Senza materia'),
      p.tipo === 'allievo' ? 'Individuale' : safeName(p.classe, SENZA_CLASSE),
      safeName(p.sede), safeName(p.titolo, 'Progetto')].filter(Boolean);
    // Lascia spazio al suffisso e al titolo anche con etichette molto lunghe.
    function limita(s, max) {
      let out = '', bytes = 0;
      for (const ch of s.normalize('NFC')) {
        const n = ch.codePointAt(0);
        bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
        if (bytes > max) break;
        out += ch;
      }
      return safeName(out);
    }
    const nome = parti.join(' · ').replace(/^\.+\s*/, '');
    return limita(nome, 230) === nome ? nome :
      parti.map((s, i) => limita(s, i === parti.length - 1 ? 98 : 40)).join(' · ').replace(/^\.+\s*/, '');
  }

  function percorsoProgetto(p, inventario, nomeLibero) {
    const fratelli = inventario.filter(v => v.progetto?.anno === p.anno).map(v => v.folderName);
    return [p.anno, nomeLibero(nomeProgetto(p), fratelli).nome];
  }

  var CORE = {
    annoProgetto, annoVisibile, datiProgetto, verificaProgetto, nomeProgetto, percorsoProgetto,
    serveIstantanea: serveIstantanea,
    istantaneeDaPotare: istantaneeDaPotare,
    idProgettoValido: idProgettoValido,
    idProfiloValido, progettoDaIndice,
    materialeEstraneo: materialeEstraneo,
    nomeDiceLaMappa: nomeDiceLaMappa,
    ROOT_FOLDER: ROOT_FOLDER,
    SUB: SUB,
    LEGACY: LEGACY,
    slug: slug,
    safeName: safeName,
    isoDate: isoDate,
    classFolder: classFolder,
    mapClassFolder: mapClassFolder,
    vaultFolderName: vaultFolderName,
    nomeFileSet: nomeFileSet,
    setsDelVault: setsDelVault,
    setFileDaPotare: setFileDaPotare,
    titoloProgetto: titoloProgetto,
    titoloDaFile: titoloDaFile,
    disciplineFolder: disciplineFolder,
    GENERICO: GENERICO,
    SENZA_CLASSE: SENZA_CLASSE,
    CREDENZIALI: CREDENZIALI,
    COPIE_MAPPE: COPIE_MAPPE,
    USAGE: USAGE,
    DIAGNOSTICA: DIAGNOSTICA,
    ARCHIVIO: ARCHIVIO,
    FIGURE: FIGURE,
    depositoFigure: depositoFigure,
    CLASSI_JSON: CLASSI_JSON,
    REGISTRO_RIORDINO: REGISTRO_RIORDINO,
    SISTEMA_DA_RADICE: SISTEMA_DA_RADICE,
    RADICE_V2: RADICE_V2,
    CONTENITORI_RIPIEGO: CONTENITORI_RIPIEGO,
    SORGENTI: SORGENTI,
    classDirDaCartella: classDirDaCartella,
    mapVaultParents: mapVaultParents,
    mapVaultRoot: mapVaultRoot,
    mapVaultParentsFor: mapVaultParentsFor,
    sanitizeVaultRelPath: sanitizeVaultRelPath,
    CONSEGNE: CONSEGNE,
    ETICHETTE_CARATTERE: ETICHETTE_CARATTERE,
    senzaCarattere: senzaCarattere,
    variantiDaPotare: variantiDaPotare,
    relVaultStudente: relVaultStudente,
    chiaveVault: chiaveVault,
    materialeSoloDocente: materialeSoloDocente,
    identitaStudente: identitaStudente,
    VAULT_CONTAINER_EXCLUDE: VAULT_CONTAINER_EXCLUDE,
    activityLabel: activityLabel,
    sessionFolderName: sessionFolderName,
    sessionRelPath: sessionRelPath,
    sessionSeq: sessionSeq,
    planMigration: planMigration,
    REPORT_FILES: REPORT_FILES,
    reportMeta: reportMeta,
    sessionRecordFrom: sessionRecordFrom
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
  if (typeof window === 'undefined') return;
  window.MappAIFilesCore = CORE;
  console.log('[MappAIFilesCore] logica pura organizzazione file caricata');
})();
