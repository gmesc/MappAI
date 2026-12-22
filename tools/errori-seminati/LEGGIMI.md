# La prova a errori messi apposta

Misura **quanti errori messi apposta prende il giudice G2 di oggi**, quante attività controlla davvero e quanti falsi
allarmi dà su frasi giuste che sembrano sbagliate (packet 0140). È una prova antincendio con un fumogeno: si sa dove
sta il fumo, e si conta se il rilevatore suona.

Due famiglie di errori (A: una scelta multipla con due risposte giuste; B: chi fa che cosa a chi, con scambio,
sostituzione e causa-effetto rovesciati), una di trappole giuste (T), e le attività pulite come fondo. Due progetti: «La
Volpe e l'Orso» (percorso di lettura) e «Svizzera e la 2a GM» (Differenziazione), tre versioni per progetto, tre giri per
versione, per ogni braccio.

## Il giudice è quello dell'app

`giudice.mjs` carica dai file veri il modulo del giudice (`mappai-material-review.js`) e il ponte verso Infomaniak
(`infomaniak_bridge.js`). Le funzioni che vivono in file vietati o dentro una chiusura (il contesto del percorso, i
criteri G2 del percorso, il tetto dei 60.000 caratteri, il tetto di uscita, la vista della quarantena) si **prendono
dal testo del file vero** a ogni avvio: nessuna copia. `tests/errori-seminati.test.js` verifica, su un caso dei test
del percorso, che la richiesta sia quella che manda l'app, carattere per carattere.

**I bracci** (Giacomo, 01/11: «Sì, tutte»), in `BRACCI` di `giudice.mjs`: quattro modelli nella fase «giudice» del
profilo salvato nel progetto, `google/gemma-4-31B-it`, `mistralai/Mistral-Small-4-119B-2603` e
`Qwen/Qwen3.5-397B-A17B-FP8` su Infomaniak, `gemini-4-argon` su Google (`gemini-chat.mjs`, la strada di `callGemini`);
poi i tre di Infomaniak con la temperatura del giudice rispettata (0,1 invece dello 0,3 del ponte, con `_respectTemp`).
I quattro girano in parallelo, poi i tre a 0,1; ogni braccio fa un giro alla volta e salva in `giri/<braccio>/`.

Nella Volpe l'app divide già i lotti da 12 in lotti da 6 (il suo limite di 60.000 caratteri per richiesta): un giro fa
5 chiamate. Nella Svizzera i lotti sono da 12, e un giro con un lotto perso si rifà da 6, contato a parte.

## I passi

Tutto dalla radice del repository. I dati stanno in `local-ai-data/errori-seminati/`, fuori da git: contengono il
testo dei progetti, e il repo è pubblico.

1. **Le copie** (il «MappAI - file» vero si legge soltanto):

   ```bash
   cp -c "<progetto>/pipeline.json" local-ai-data/errori-seminati/progetti/<volpe|svizzera>/
   ```

   Per la Volpe anche il file del percorso in `Materiale Studio/Sorgenti/`.

2. **I casi**: `node tools/errori-seminati/prepara.mjs` (con `--volpe-44`, le 44 attività del 10/10 invece delle 27
   approvate). Stampa quante chiamate fa un giro, provato a secco.

3. **I semi** li scrive la chat del packet in `semi.json`; `node tools/errori-seminati/semina.mjs --controlla` verifica
   che la frase della fonte ci sia alla lettera e che ogni seme cambi un solo campo (più i suoi gemelli: `q`, la traccia
   che ripete i criteri, `correct`).

4. **Gate 1**: `node tools/errori-seminati/semina.mjs --pagina`, poi `http://127.0.0.1:8148/`. Un seme alla volta;
   ogni risposta va subito in `conferme.json`. La regola per decidere, fissata con Giacomo, va in `regola.json`:
   `{ "testo": "…", "giri": 2, "presi": 0.9, "falsi": 0.1 }`.

5. **Le versioni**: `node tools/errori-seminati/semina.mjs`. Portano l'impronta di semi e conferme: dopo il gate i semi
   non si toccano più, e il conteggio si ferma se cambiano.

6. **I giri**, con la VPN spenta e le due chiavi nel terminale (lo stesso comando dello strumento dei disaccordi
   dell'àncora; la chiave non si vede mentre si scrive e non va mai scritta in un file):

   ```bash
   unset INFOMANIAK_API_KEY; while [ -z "$INFOMANIAK_API_KEY" ]; do printf 'Token Infomaniak (non si vede mentre scrivi): '; read -rs INFOMANIAK_API_KEY || break; echo; done; export INFOMANIAK_API_KEY; echo "Token ricevuto: ${#INFOMANIAK_API_KEY} caratteri"
   ```

   ```bash
   unset GEMINI_API_KEY; while [ -z "$GEMINI_API_KEY" ]; do printf 'Chiave Google (non si vede mentre scrivi): '; read -rs GEMINI_API_KEY || break; echo; done; export GEMINI_API_KEY; echo "Chiave ricevuta: ${#GEMINI_API_KEY} caratteri"
   ```

   ```bash
   node tools/errori-seminati/giudice.mjs --giri
   ```

   Il product ID non serve: lo strumento lo chiede a Infomaniak col token, prima del «sì». Se il token vede più prodotti,
   si ferma e li elenca: allora `export INFOMANIAK_PRODUCT_ID=<numero>` e si rilancia. Se la VPN è accesa si ferma subito.

   Prima legge il listino dal vivo (Argon: il prezzo scritto nell'app), stampa la stima in franchi, braccio per
   braccio, e aspetta «sì». Il tetto è 24 CHF (Giacomo, 01/11: 20; 02/11, a metà prova: «Sì, a 24 CHF»): parte se la
   stima con ogni risposta al tetto di uscita ci sta, e poi ogni giro parte solo se il triplo del suo caso peggiore ci sta
   ancora (l'app rifà un lotto perso a pezzi più piccoli, e la stima non li vede); altrimenti si ferma. Riprende da dove si era fermato. A fine lavoro: `unset INFOMANIAK_API_KEY INFOMANIAK_PRODUCT_ID GEMINI_API_KEY`.

7. **Il conteggio, a imbuto** (Giacomo, 02/11: le note sono centinaia):
   - `node tools/errori-seminati/conta.mjs --proponi` scrive `candidati.json`: le note sui semi, con la proposta
     automatica «parla del seme?», le note sulle attività pulite e i gruppi;
   - `node tools/errori-seminati/conta.mjs --gruppi [filtro]` mostra i gruppi ancora senza verdetto, testo per testo.
     La chat scrive `verdetti-gruppi.json` (o più `verdetti-gruppi-<parte>.json`, se divide il lavoro: un gruppo in due
     file ferma tutto): `{ "gruppi": { "<gruppo>": { "parla"|"fondata": true|false, "perche": "…", "dubbio": true,
     "eccezioni": { "<verdetto della nota>" oppure "h:<impronta del testo>": { … } } } } }`. Un gruppo che mescola cose
     diverse si divide con le eccezioni: ogni carta deve parlare di una cosa sola;
   - `node tools/errori-seminati/conta.mjs --prepara-carte` prepara le carte senza avviare un server;
   - `node tools/errori-seminati/conta.mjs --carte`, poi `http://127.0.0.1:8149/`: le carte per Giacomo, solo quelle
     che possono cambiare la decisione di un braccio e le note sulle attività pulite che la chat giudica errori veri o
     dubbie. Una carta alla volta, ogni risposta subito in `revisione-giacomo.json`;
   - `node tools/errori-seminati/conta.mjs --applica` scrive `verdetti.json`, una riga per nota: la chat per gruppo, poi
     le risposte di Giacomo, che vincono («Non so» conta a sfavore del modello). Se Giacomo non è d'accordo con più di
     una carta di un braccio, la chat rifà i verdetti di quel braccio e si rifanno le carte;
   - `node tools/errori-seminati/conta.mjs` scrive `RAPPORTO.md`, con una tabella per modello, il confronto delle
     temperature e, lotto per lotto, le risposte troncate, impazzite (coda di spazi o pezzo ripetuto), vuote e gli id
     storpiati.

## Prova senza rete

`node --test tests/errori-seminati.test.js`: fa anche un giro intero dei sette bracci contro server finti su
127.0.0.1 (`INFOMANIAK_BASE_URL_TEST`, `GEMINI_BASE_URL_TEST`), senza chiavi vere, e prova che sopra il tetto lo
strumento non parte.


## Chiusura offline del 3 novembre 2026

Incarico di Giacomo a Codex: chiudere il conteggio e preparare il corpus senza nuove chiamate a pagamento. ADMIN aspetta la consegna; commit e merge richiedono le conferme separate di Giacomo. I giri e i semi già raccolti restano invariati.

Il conteggio distingue 126 giri base e 63 rifacimenti svizzeri da 6. Le 4.011 chiamate storiche comprendono 3.690 controlli e 321 recuperi di proposte: il tipo viene ricavato dalla richiesta salvata, perché il marcatore storico `tipo` li confondeva. I recuperi restano inclusi nei costi. I costi distinguono token dichiarati e stime senza usage; Google conserva la convenzione contabile USD=CHF 1:1, quindi il totale non è una fattura.

I 300 gruppi sono stati letti e valutati dalla chat prima delle somme. Le carte selezionate sono 56: 8 per la decisione su Argon e 48 per le segnalazioni sulle attività non seminate. Le parafrasi della medesima questione sono riunite soltanto quando i verdetti coincidono; tutte le varianti restano visibili. Fonte completa, attività e regole didattiche storiche sono consultabili nella pagina.

`node tools/errori-seminati/conta.mjs --bozza` scrive `RAPPORTO-BOZZA.md` e `conteggio-chat.json` usando i soli verdetti della chat. Questi file non attestano revisione umana e non autorizzano a promuovere un modello. Per il rapporto definitivo occorrono tutte le risposte reali alle carte, poi `--applica`, poi il comando senza opzioni. Più di un disaccordo per braccio blocca la chiusura e richiede la riadjudicazione prevista dal packet.

Carte e risposte sono legate tramite impronte a semi, conferme, regola, fonti, attività, versioni, giri e verdetti. Se le carte cambiano, le vecchie risposte vanno conservate in archivio e la nuova revisione deve essere esplicita: non si trasferiscono automaticamente. «Non so» conserva l’incertezza e conta a sfavore del modello, anche sulle trappole corrette. Nessuna risposta umana viene precompilata.

I dati, compresi rapporto e risposte, restano nella directory locale ignorata da git. Il corpus sintetico della DIFFERENZIAZIONE è separato, su `studio/controllore`, in `docs/studi/corpus-qualita/`.


### Rapporto definitivo del 4 novembre

Le 56 carte sono state completate da Giacomo e applicate: 45 Sì, 11 No; otto decisive concordi, dieci differenze sul fondo. Il riferimento corrente è `local-ai-data/errori-seminati/RAPPORTO.md`, con lettura guidata in `SINTESI-FINALE.md`. La bozza rimane storica. Il superamento della soglia riguarda solo Argon e questo campione; restano un errore grave mancato e copertura incompleta. Le differenze interpretative fra voti sono esplicitate nella sintesi senza modificare le risposte. Nessuna nuova chiamata, commit o merge; la scelta successiva resta a Giacomo.
