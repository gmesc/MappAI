# Banco grammatica · packet 0150

Otto frasi, tre analisi, quattro confronti. Dossier JSON canonico, viste HTML e PDF derivate
dalla stessa revisione. Tre aree annidate in ogni valenziale; parole in tondo e ruoli in corsivo.
Il banco è offline e non è montato in MappAI. Non certifica l'editabilità futura in ELABORA.

## Responsabilità approvate il 12/11/2026

Codex ha implementato i primi quattro giri; dal quinto il codice lo scrive Claude, per scelta di
Giacomo del 14/11 («Tutto in Claude»). Chi implementa esegue solo Node. **Giacomo lancia il banco
quando il comando include `--verifica` o `--pdf`: questi flag avviano Electron isolato.**
Nessun commit, merge o push.
La resa reale, il PDF e il giudizio manuale restano in attesa fino a quel lancio.

Requisiti: Node 24, Git, risorse locali già presenti. Per il PDF: `pdfinfo` e `pdftotext`
di Poppler già disponibili in /opt/homebrew/bin; devono essere nel PATH. Nessuna installazione nuova.
Nel worktree non c'è node_modules: il lanciatore risolve l'Electron già installato nel checkout
principale, individuato dal common-dir Git, senza copiarlo o avviare main.js. Un'installazione
locale del worktree ha precedenza. MAPPAI_GRAMMATICA_ELECTRON_BIN è un override esplicito del
binario: nelle prove Node di fallimento è /usr/bin/false o un sostituto scritto in Node,
che non avvia Electron. La ricevuta registra percorso richiesto e risolto, uso dell'override,
percorso effettivo del processo e versioni Electron/Chromium/Node dichiarate dal processo figlio.
Un percorso effettivo diverso da quello lanciato invalida la resa.
L'ingresso riconosce il processo principale Electron anche quando default_app lo carica con
import dinamico. Require/import da Node non avviano Electron. Il padre attende un segnale
contenente l'impronta del dossier: senza segnale entro 5 secondi interrompe soltanto il figlio
del giro e registra electron_non_avviato. Dopo il segnale resta il limite complessivo di 5 minuti.

## Comandi

Le righe seguenti partono dalla radice del worktree assegnato. Il comando funziona anche
da un'altra cartella usando i percorsi assoluti di script e input: il common-dir Git viene
risolto rispetto al checkout. Le destinazioni devono essere nuove.
Per evitare qualsiasi accesso alla configurazione dei vault, sono accettate soltanto
sottocartelle della directory temporanea di sistema, esterne ai checkout. Si risolvono i
link dei genitori e si rifiutano destinazioni già presenti, anche link simbolici finali.
Non cancellare un giro precedente per riutilizzarne il nome: passare al numero successivo.

Prova con Node dalla radice del progetto

```sh
node --test tests/grammatica-core.test.js tests/grammatica-view.test.js
npm test
node tools/grammatica/campione.mjs --input tests/fixtures/grammatica/otto-frasi.json --out /private/tmp/mappai-grammatica-lotto1-node01
```

Il comando senza flag produce JSON, HTML e ricevuta; non avvia processi Electron.
La ricevuta registra come non eseguiti attesi indipendenti, resa, stampa e gate manuale.
La suite `node --test` si può riferire a un JSON diverso con MAPPAI_GRAMMATICA_INPUT.

Per verificare la resa e la stampa, lancia i seguenti comandi dalla radice del progetto.
I due giri usano cartelle temporanee distinte. Il secondo rilegge il dossier del primo.

```sh
prove=$(mktemp -d)
node tools/grammatica/campione.mjs --input tests/fixtures/grammatica/otto-frasi.json --out "$prove/giro11" --verifica --pdf
node tools/grammatica/campione.mjs --input "$prove/giro11/dossier.json" --out "$prove/giro12" --verifica --pdf
```

Atteso dai due giri: le 48 immagini uguali byte per byte a quelle del giro08 e del giro09 (la
resa a schermo non cambia); il PDF di 35 pagine uguale a quello del giro09 tranne la colonna
delle linee nelle otto pagine dei valenziali. Lì, misurato a mano sul PDF: tratteggio alla stessa
distanza dai due contorni entro mezzo px, linee continue a 10 px dalle schede.

`--verifica` esegue prima gli attesi Node sul JSON appena scritto e poi le misure reali nel
renderer. `--pdf` aggiunge il PDF; usato da solo non certifica gli attesi o la matrice di viewport.
Il NODE_PATH indicato è l'ambiente della suite consegnata: risolve le dipendenze già presenti,
fra cui cheerio e js-yaml, senza node_modules nel worktree. Anche i test interni ricevono NODE_PATH.
Il processo Electron ha un ingresso proprio, profilo temporaneo nuovo, rete bloccata, nessuna
integrazione Node nel documento, nessun popup o permesso. Il profilo resta nella directory
temporanea per diagnosi; il suo percorso è in electron.log. Non riutilizzarlo per altri giri.
Non termina altre istanze dell'app. Il documento viene aperto con loadFile dal giro, senza
convertire l'HTML in un URL data. Il filtro ammette soltanto l'indirizzo file esatto;
font e icone sono incorporati, senza richieste esterne.

## Artefatti e lettura delle prove

- dossier.json: dato completo con revisioni, segmenti, tre analisi, note, riferimenti e confronti.
- campione.html: documento autosufficiente con moduli, font Atkinson e icone Lucide incorporati.
  Aprirlo localmente; scegliere frase, analisi e tema. Le citazioni sono testo, non richieste di rete.
- campione.pdf: soltanto con --pdf; usa lo stesso builder dell'interattivo e font incorporati.
- verifica.json: giro UUID, HEAD, ambiente, impronte dei byte di input, moduli, test, asset e
  output; conteggi; risultati distinti. Non include il proprio hash e non firma un giudizio docente.
- resa.json, electron.log, test-node.log e screenshot: prove del giro quando richieste.

Le misure Electron controllano tutte le otto frasi a 320, 736 e 1024 CSS px, nei due temi.
Per ciascuna delle 48 combinazioni: larghezza e tema reali, ID e testo della frase disegnata,
tre schede osservate, 1 diagramma, 3 aree, nodi attesi dal dossier, una linea per legame con
estremi e tratto pieno/tratteggiato verificati, fontPronti strettamente true. Per ciascun tratteggio
il banco legge dal percorso SVG il tratto verticale e dal DOM i due contorni: registra le coordinate
e le due distanze nello spazio bianco. Il lato interno del bordo dei circostanti esclude lo
spessore del bordo. Le distanze devono essere positive, coerenti con le coordinate e uguali
entro 1 px, anche in stampa. Il numero di tratteggi osservati deve coincidere con i legami del
dossier: nel campione uno in F01, quindi sei osservazioni a schermo e una in stampa.
Le ricevute dei giri05/06, prive di queste osservazioni, non certificano il nuovo candidato.
Le tre legende
sono confrontate voce per voce; colori calcolati e forme SVG sono verificati anche sui nodi
e sulle parole, compreso F08. Restano i controlli di annidamento, appartenenza alla fascia,
contenimento dei testi, collisioni e corsivo calcolato.
Il padre ricontrolla le osservazioni rispetto al dossier e verifica i PNG su disco
(file regolare, firma, dimensioni, chiusura e hash). Ogni cattura registra devicePixelRatio,
larghezza e altezza effettive del viewport, altezza della pagina e altezza intera richiesta.
Le dimensioni del PNG devono coincidere con viewport × scala, in entrambe le direzioni;
il viewport deve avere l'altezza richiesta e contenere tutta la pagina. Retina a scala 2
è accettata; un'immagine tagliata o una scala mancante non lo sono.
I nomi dei PNG usano l'indice della frase,
mai il suo ID. Zero elementi osservati non equivale a un controllo passato.
La stampa viene misurata in CSS print prima dell'esportazione, per la strada di un browser: il
banco sceglie «Scuro» dal menu della pagina in una finestra di 320 px, conta le linee che la parte
di stampa ha già, lancia beforeprint come al ⌘P, passa ai media di stampa e misura. Non mette il
tema chiaro e non ridisegna le linee: lo fa la pagina. Nella misura di stampa: linee totali uguali
ai legami del dossier (20 nel campione), anche prima di ⌘P; estremi e corridoio del tratteggio come
a schermo; colori di nodi, legende e parole del tema chiaro; fondo pagina bianco, testo
rgb(32, 36, 43), schede bianche, linee rgb(101, 109, 119), mentre il tema della pagina resta
«scuro». Le ricevute dei giri 05–08 non hanno queste osservazioni e sono rifiutate.
Queste misure non sostituiscono
l'ispezione del PDF effettivo: la ricevuta mantiene lettura_pdf e gate_giacomo non eseguiti.
Un PDF richiesto ma assente o invalido lascia sia resa sia stampa a fallito. Oltre alla firma,
il PDF deve essere leggibile da Poppler, contenere esattamente 35 pagine per il campione e
i testi delle otto frasi; non basta un file di 100 byte che inizia con %PDF-.
Il numero esatto è derivato dal dossier: copertina + quattro pagine per frase (tre analisi e note)
più confronti e bibliografia. La ricevuta riporta pagine osservate e attese. Senza --pdf,
stampa resta non_eseguito e il dettaglio dichiara che il PDF non è stato analizzato.
Un'uscita 0 attesta soltanto i passi richiesti di quel giro. Concluso non significa approvato.

## Resa approvata al gate del 12–13/11

Nell'analisi grammaticale i tratti sono un elenco di coppie etichetta/valore: etichette in
corsivo e valori in tondo. Il verbo apre l'elenco con «Verbo:» in grassetto e l'infinito alla
stessa dimensione degli altri valori. «Forma base:» compare nelle altre parole solo quando
il lemma differisce dalla parola, ignorando la maiuscola. Il lemma rimane sempre nel dossier.
La parola è in grassetto a 24 px, con il chip sotto. In stampa scende a 15 px (1,25 × 12)
e i tratti occupano due coppie per riga: ogni scheda deve stare in un foglio.

Rientri dei tre contorni: 16 px sopra/sotto e 40 ai lati, nucleo 64 a sinistra; fino a
440 px, 10/16 e nucleo 32; in stampa 12/32 e nucleo 54. Colori, icone, ruoli in corsivo,
contenuti dell'analisi logica restano invariati. Dal quarto giro cambia solo il tratto verticale
delle linee dei circostanti: a metà dello spazio bianco fra i contorni, ricavato dal DOM,
non da una costante. Distanze per lato: 20 px a schermo, 8 fino a 440 px, 16 in stampa.
Restano uguali estremi, linee continue, colori e tratteggio 5/4.

Le legende sono details/summary, chiuse all'apertura di ogni scheda e apribili da tastiera.
Le 24 legende della stampa nascono aperte. Il banco registra prima contenitori, titolo,
stato chiuso e le sette voci non visibili, poi apre e misura tutte le voci. Rettangoli
positivi dentro un details chiuso non contano come visibilità: viene verificato open.
Le 48 combinazioni frase/tema/larghezza osservano così 144 legende iniziali e poi aperte.
In stampa ne devono risultare 24 aperte; zero, omissioni e duplicati sono rifiutati.

Per ogni parola il banco legge i tratti dal DOM e confronta chiavi, etichette, valori,
quantità, prima riga condizionale, stili calcolati e dimensioni col dossier. Osserva anche
parola/chip su due righe, due colonne di tratti a schermo e quattro in stampa, rientri
calcolati e altezza delle 35 sezioni stampabili entro lo spazio A4 utile. Il PDF finale
deve avere esattamente il numero previsto: anche 36 pagine è un errore.
Le prove Node con DOM simulato non sono una misura visiva; i nuovi numeri li darà Electron.

Nota lasciata invariata su richiesta ADMIN: in legenda grammaticale «Nome», «Articolo»,
«Aggettivo» hanno la maiuscola, mentre «verbo» resta minuscolo.

## Stampa di campione.html da un browser (quinto giro, 14/11)

A schermo la parte di stampa (`.g-print`) è nascosta e non si può misurare: `beforeprint` arriva
prima dei media di stampa. Per questo la pagina, appena i font sono pronti e di nuovo a ogni ⌘P,
chiama `preparaStampa(document)` della view: per un istante la parte di stampa diventa misurabile,
invisibile, larga quanto il foglio di `@page` (A4 meno due margini di 14 mm = 182 mm) e con la
stessa geometria della stampa, che il CSS scrive una volta sola; le linee si disegnano e la parte
torna nascosta. Le linee ci sono quindi anche dove il browser non lancia beforeprint.
Il disegno delle linee non ha più viewBox: un'unità SVG è un pixel dall'angolo del diagramma.
Il tema «Scuro» vale solo a schermo: in stampa una regola rimette le variabili ai valori chiari,
con fondo bianco e testo scuro.

Che cosa copre: foglio A4 con i margini della pagina, qualunque larghezza e tema della finestra
(la geometria di misura vince anche sulle regole degli schermi stretti); Chromium per il banco.
Che cosa non copre, e nessuna prova automatica lo vede: se nel dialogo di stampa si cambiano carta,
margini o scala, le linee restano giuste in orizzontale, in verticale solo se il testo delle schede
non va a capo in modo diverso; Safari e Firefox non sono provati dal banco. Le prove Node usano un
DOM simulato e una cascata CSS minima: dicono quale regola vince, non dove cadono i pixel.

**Contorni in px interi (sesto giro, 14/11).** La pagina misura la parte di stampa alla scala dello
schermo (2 su Retina), il PDF si disegna a scala 1, e Chromium arrotonda per difetto i contorni a
px interi della scala in uso. Con i contorni degli insiemi da 1,5 px il PDF li disegnava da 1 px
mentre la pagina calcolava le linee con 1,5: tratteggio a 17,5/15,5 px dai contorni invece che a
metà, linee continue a 9 px dalle schede invece che a 10 (misure del supervisore sul PDF del
giro09). Ora, nella sola geometria di stampa, i contorni degli insiemi sono da 1 px; a schermo
restano da 1,5 px, perché lì misura e disegno avvengono alla stessa scala. Il banco legge in stampa
la larghezza dei tre contorni che entrano nel calcolo e rifiuta ogni valore che non sia un numero
intero di px. Le altre lunghezze di stampa che entrano nelle posizioni (contorni delle schede 1 e 2
px, rientri, altezze di riga da 1,45, foglio di 182 mm) non dipendono dalla scala.
**Limite:** il banco misura la pagina con le regole di stampa, non il PDF; dove cadono davvero le
linee nel PDF lo misura il supervisore a mano. «Px interi» vale uguale a scala 1 e 2; con una scala
frazionaria dello schermo (per esempio 1,25) anche 1 px può arrotondarsi diversamente: non provato.

## Scaletta manuale di Giacomo

0. Nuova resa: controllare elenco tratti, «Verbo:»/«Forma base:», parola e chip su due righe,
   legende inizialmente chiuse e apribili, rientri dei contorni. Nel PDF le legende sono aperte;
   F01 grammaticale (nove parole) e valenziale stanno ciascuna su un foglio.
1. F01: soggetto logico «la giovane maestra», soggetto valenziale «la maestra», giovane nella
   fascia circostanti con tratteggio verso la maestra; Oggi nella fascia espansioni. Il tratto
   verticale deve stare a metà fra i contorni di circostanti e nucleo, anche in stampa.
2. F02: [io] tratteggiato, ruolo in corsivo; nessuna parola io nella grammaticale.
3. F03/F04: a Lugano nel nucleo di abitare e nelle espansioni di leggere; stessa funzione logica.
4. F05/F06: presenta tre posti nel primo senso, due nel secondo; nessun destinatario aggiunto.
5. F07/F08: la articolo verde / pronome grigio; oggetto valenziale verde in entrambi i casi.
6. Aprire **tutte le pagine del PDF**: nessun taglio, testi selezionabili, 31 ruoli valenziali
   in corsivo anche quando vanno a capo, 24 aree nominate, fasce vuote esplicite. Verificare
   leggibilità anche in scala di grigi con etichette, icone e linee.
7. Aprire l'HTML copiato fuori dal repository senza rete. Secondo giro: confrontare dossier.json
   integralmente con il primo, comprese note e revisioni; non richiedere hash PDF identici.
7b. Stampa dal browser: aprire `campione.html` del giro in Chrome (e, se possibile, in Safari).
   Con tema «Chiaro», ⌘P e guardare nell'anteprima F01 valenziale: linee continue verso tutti gli
   argomenti e il tratteggio di «giovane» a metà fra i contorni. Poi scegliere «Scuro» e ripetere
   ⌘P: fondo bianco, testo scuro, riquadri e linee chiari, le stesse linee.
8. Riferire esiti e difetti indicando directory del giro, frase/vista, revisione e pagina PDF.
   La conferma manuale resta una dichiarazione di Giacomo, separata dagli esiti automatici.

## Stato della consegna

La prima consegna (49 mirati, 6211 suite) è stata ricontrollata da ADMIN e corretta su sua
richiesta del 12/11/2026. La casella generale «mutanti rifiutati» è stata sostituita da prove
precise: testimoni con codice/percorso, copertura di tutti i punti di errore del validatore,
attesi indipendenti anche per posti/legami/teste degli attributi.
La vecchia semina in memoria di correzioni-admin-1 è **invalidata**: il modulo precaricato
non era marcato loaded e l'export congelato faceva fallire il file prima dei test. Non provava
39 difetti intercettati. In correzioni-admin-2 il caricatore corretto supera prima il controllo
con core intatto (108/108); ciascuno dei 39 semi esegue poi 108 test e produce fallimenti
nominativi delle asserzioni, tutti registrati. La semina non viene ripetuta nel quarto giro:
core e suoi test hanno gli stessi byte. Ora cambiano solo layout(), osservazioni del tratteggio,
verifiche e test della view; il CSS approvato rimane identico.
Le liste di riferimenti possono essere vuote come nell'ADR; i rinvii presenti devono risolversi.
Conteggi finali, ambiente, log e impronte sono nel packet e nella consegna persistente.
Le ricevute e gli stub usati dai test Node sono sintetici: provano i controlli del banco,
non geometria, font o PDF di Chromium. I due test del lanciatore che richiamano --verifica
sono esplicitamente saltati nella suite interna per evitare ricorsione; la suite esterna li
esegue e la ricevuta interna confronta nomi e quantità dei salti dichiarati: 142 test,
140 pass, 2 skip, zero fail/cancelled/todo. Conteggi diversi, anche un solo pass con il resto
saltato, fanno fallire il giro. Gli esiti effettivi sono nel packet e nei log della consegna.
Nessuna prova linguistica viene esclusa.
Electron non è stato avviato da Codex né da un suo processo. Giacomo ha chiarito ad ADMIN
il 12/11 alle 18:20: «il giro delle 13:21 l'ho lanciato io con i tuoi comandi dal mio terminale».
Il rilievo sull'autore del giro è chiuso; questa precisazione sostituisce l'attribuzione precedente.
La seconda consegna ha passato ADMIN e i due giri veri 03/04 (49 misure, 48 PNG, 35 pagine,
54 impronte per giro). Al gate manuale Giacomo ha richiesto le modifiche di resa ora implementate.
La terza consegna ha passato il ricontrollo ADMIN e i giri05/06: 35 pagine esatte, 51 file su 55
uguali fra i giri. Giacomo, il 13/11, ha chiesto il solo tratteggio a metà e ha confermato:
«Per il resto va tutto molto bene». Il quarto candidato ha passato ricontrollo ADMIN, giri07/08
e il gate di Giacomo; i gate di chiusura hanno trovato la stampa dal browser senza linee e scura
col tema «Scuro». Giacomo, 14/11: «Correggere prima». Il quinto candidato (consegna
correzioni-admin-5) ha passato il sesto ricontrollo ADMIN e il giro09; nel PDF le linee erano a
1 px dal posto giusto e Giacomo, il 14/11: «Sì, correggere». Il sesto candidato (consegna
correzioni-admin-6, contorni di stampa in px interi) ha passato il settimo ricontrollo ADMIN e i
giri11/12, uguali fra loro; sul PDF del giro11 il tratteggio è a metà fra i contorni entro 0,03 px
(16,53 e 16,51 px). Giacomo ha provato la stampa della pagina del giro12 in Google Chrome, il 14/11:
«in stampa tutto rimane visibile» e, col tema «Scuro», «Sì, fondo bianco».
La suite mirata conta ora 142 test; la ricevuta interna 140 pass e i due skip dichiarati.
Le vecchie ricevute restano immutate, rifiutate dai controlli nuovi.
