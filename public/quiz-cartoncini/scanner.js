'use strict';
(() => {
    const $ = id => document.getElementById(id);
    const video = $('video');
    const media = navigator.mediaDevices;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const detector = new AR.Detector({ dictionaryName: 'APRILTAG_16h5', maxHammingDistance: 1 });
    let raccolta, domande, domanda, voti, voto = new Cartoncini.Sondaggio();
    let fineTimer = 0;
    let risultatiFinali = false;
    // Nella sequenza automatica i giri sono numerati di seguito. Le risposte
    // restano raggruppate per domanda, compresi gli eventuali giri di recupero.
    let giriPrecedenti = 0;
    let cambioRaccolta = false;
    let stream = null, richiesta = 0, inAvvio = false, frame = 0, ultimo = -Infinity;
    const inVista = new Map();
    const assenzaMinimaMs = 750;
    let timerLetturaTelefono = 0;
    let abbinamentoWeb = null, peerWeb = null, canaleWeb = null, versioneGiro = 0, attesaWeb;
    function statoAlTelefono() {
        if (canaleWeb?.readyState === 'open') canaleWeb.send(JSON.stringify({
            versione: versioneGiro, domanda: domanda.testo, aperto: voto.aperto, pronto: !$('comando').disabled,
            giro: $('giro').textContent, lette: $('lette').textContent
        }));
    }
    const totali = new Map();
    const caratteri = window.MappAIFontCore;
    const facce = new CSSStyleSheet();
    facce.replaceSync(caratteri.tutteLeFacce(new URL('../fonts/', document.baseURI).href));
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, facce];
    function usaCarattere(id) {
        document.documentElement.style.setProperty('--app-font', caratteri.stackDi(id));
    }
    usaCarattere(caratteri.DEFAULT);

    function valoreCompatto(sel) {
        if (!window.HTMLSelectedContentElement || sel.querySelector('selectedcontent')) return;
        const valore = document.createElement('button');
        valore.type = 'button';
        valore.append(document.createElement('selectedcontent'));
        sel.prepend(valore);
    }
    document.querySelectorAll('select.ui-btn:has(option)').forEach(valoreCompatto);

    function testoCamera(testo, errore = false) {
        $('stato-camera').textContent = testo;
        $('stato-camera').classList.toggle('errore', errore);
    }
    function impostazioniCamera(aperte) {
        $('scelta-sorgente').open = aperte;
        $('sorgente-sistema').open = aperte;
    }
    function statoGiro() {
        const completo = voto.giri.length > 0 && !voto.aperto && voto.assegnateLette(raccolta.stato.schede);
        return { completo, rispostaUnicaCompleta: completo && domanda.modalita === 'quiz' };
    }
    function puoSvelareRisultati() {
        return raccolta && !raccolta.banco && raccolta.stato.indice === domande.length - 1 &&
            voto.giri.length > 0 && !voto.aperto && !cambioRaccolta && $('riprova-salva').hidden;
    }
    function aggiornaSvelaRisultati() {
        const bottone = $('qc-svela-risultati');
        bottone.hidden = !puoSvelareRisultati();
        bottone.textContent = risultatiFinali ? 'Torna alla domanda' : 'Svela risultati';
    }
    function comandi() {
        const raccoglieDalTelefono = peerWeb && stream && voto.aperto;
        if (raccoglieDalTelefono && !timerLetturaTelefono) {
            let precedente = video.getVideoPlaybackQuality().totalVideoFrames;
            // Il docente può aprire il giro dal telefono con l’anteprima del Mac fuori vista.
            timerLetturaTelefono = setInterval(() => {
                const fotogrammi = video.getVideoPlaybackQuality().totalVideoFrames;
                if (fotogrammi === precedente || video.readyState < 2) return;
                precedente = fotogrammi;
                analizzaVideo(performance.now());
            }, 100);
        } else if (!raccoglieDalTelefono && timerLetturaTelefono) {
            clearInterval(timerLetturaTelefono); timerLetturaTelefono = 0;
        }
        const n = giriPrecedenti + voto.giri.length;
        const camera = $('camera'), accendi = !stream && !inAvvio;
        camera.classList.toggle('qc-attiva-camera', accendi);
        camera.querySelector('span').textContent = accendi ? 'ON' : 'OFF';
        camera.title = accendi ? 'Accendi fotocamera' : 'Spegni fotocamera';
        camera.setAttribute('aria-label', camera.title + (accendi ? ' (ON)' : ' (OFF)'));
        const { completo, rispostaUnicaCompleta } = statoGiro();
        $('comando').disabled = !raccolta || !stream || inAvvio || cambioRaccolta || rispostaUnicaCompleta;
        $('comando').querySelector('span').textContent = rispostaUnicaCompleta ? 'Domanda completata'
            : voto.aperto ? 'Chiudi giro ' + n : 'Apri giro ' + (n + 1);
        $('giro').textContent = voto.aperto ? 'Giro ' + n + ' aperto'
            : completo ? 'Giro ' + n + ' completato · tutti i cartoncini assegnati letti'
            : voto.giri.length ? 'In pausa dopo il giro ' + n
            : n ? 'Pronto per il giro ' + (n + 1) : 'Pronto per il primo giro';
        $('giro').classList.toggle('aperto', voto.aperto);
        $('nuovo').disabled = !voti?.some(v => v.giri.length) || voto.aperto || cambioRaccolta;
        $('domande').disabled = $('carica').disabled = $('altre').disabled = voto.aperto || cambioRaccolta;
        $('qc-timer').disabled = voto.aperto;
        aggiornaSvelaRisultati();
        statoAlTelefono();
    }
    function mostraRisposte() {
        const { scelte, totali: conteggio } = voto.risultati();
        for (const [lettera, nodo] of totali) nodo.value = conteggio[lettera];
        const giro = voto.giri.at(-1) || new Map();
        $('lette').textContent = giro.size + (giro.size === 1 ? ' scheda letta' : ' schede lette');
        $('partecipanti').textContent = scelte.size + (scelte.size === 1 ? ' partecipante' : ' partecipanti');
        const corpo = $('risposte').tBodies[0];
        corpo.replaceChildren();
        for (const numero of [...scelte.keys()].sort((a, b) => a - b)) {
            const riga = corpo.insertRow();
            const nome = raccolta.quiz.allievi[raccolta.stato.schede.indexOf(numero)];
            const scheda = String(numero).padStart(2, '0') + (nome ? ' · ' + nome : '');
            for (const valore of [scheda, giro.get(numero) || '—', [...scelte.get(numero)].sort().join(' · ')]) {
                riga.insertCell().textContent = valore;
            }
        }
        $('vuoto').hidden = scelte.size > 0;
        $('risposte').hidden = scelte.size === 0;
        comandi();
    }
    function mostraDomanda() {
        $('titolo-domanda').textContent = domanda.testo;
        const singola = domanda.modalita === 'quiz';
        $('origine').textContent = singola ? 'Quiz a risposta singola' : 'Sondaggio a scelta multipla';
        $('istruzioni-giro').textContent = singola
            ? 'Dai il segnale. Ogni allievo alza la lettera scelta. Un altro giro permette di leggere i cartoncini ancora mancanti.'
            : 'Dai il segnale per ogni giro. Chi vuole aggiungere una scelta alza il cartoncino con la lettera scelta in alto.';
        if (voto.aperto) {
            $('istruzioni-giro').textContent = 'Per rispondere alla nuova domanda, abbassa il cartoncino per un secondo e poi rialzalo con la lettera scelta in alto.';
        }
        $('opzioni').replaceChildren();
        totali.clear();
        domanda.opzioni.forEach((voce, i) => {
            const lettera = Cartoncini.lettere[i];
            const box = document.createElement('div');
            box.className = 'ui-chip';
            const valore = document.createElement('b');
            const numero = document.createElement('output');
            numero.setAttribute('aria-label', 'Voti per ' + lettera + ' · ' + voce);
            valore.append(numero);
            const etichetta = document.createElement('small');
            etichetta.textContent = voce;
            box.append(window.MappAIPaletteCartoncini.pallino(document, lettera), etichetta, valore);
            $('opzioni').append(box); totali.set(lettera, numero);
        });
        mostraRisposte();
    }
    function passo(ora) {
        if (!stream) return;
        frame = video.requestVideoFrameCallback(passo);
        analizzaVideo(ora);
    }
    // La presenza dipende dal codice, anche durante una rotazione in diagonale.
    // Servono più fotogrammi senza il codice per distinguere il gesto da un ritardo video.
    function marcatoriDelGiro(markers, ora) {
        if (!inVista.size && !$('qc-apri-giro').checked) return markers;
        const presenti = new Set(markers.map(m => m.id));
        for (const id of presenti) {
            const scheda = inVista.get(id) ?? { bloccata: false };
            scheda.assenteDa = null;
            scheda.fotogrammiAssenti = 0;
            inVista.set(id, scheda);
        }
        for (const [id, scheda] of inVista) {
            if (presenti.has(id)) continue;
            scheda.assenteDa ??= ora;
            scheda.fotogrammiAssenti++;
            if (scheda.fotogrammiAssenti >= 4 && ora - scheda.assenteDa >= assenzaMinimaMs) inVista.delete(id);
        }
        return markers.filter(m => !inVista.get(m.id).bloccata);
    }
    function analizzaVideo(ora) {
        if (!voto.aperto || ora - ultimo < 85 || !video.videoWidth) return;
        ultimo = ora;
        const scala = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.round(video.videoWidth * scala), h = Math.round(video.videoHeight * scala);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        try {
            ctx.drawImage(video, 0, 0, w, h);
            const markers = detector.detect(ctx.getImageData(0, 0, w, h));
            if (voto.osserva(marcatoriDelGiro(markers, ora), ora)) aggiornaLetture();
        } catch {
            fermaVideo();
            testoCamera('Lettura interrotta. Riattiva la fotocamera per continuare con un nuovo giro.', true);
        }
    }
    function fermaVideo() {
        bancoHotspot.ferma();
        richiesta++;
        clearTimeout(attesaWeb);
        if (abbinamentoWeb) window.scannerQuiz.fermaTelefono();
        abbinamentoWeb = null; canaleWeb = null;
        const peer = peerWeb; peerWeb = null; peer?.close();
        $('invito-web').hidden = $('fine-web').hidden = true;
        inAvvio = false;
        if (frame) video.cancelVideoFrameCallback(frame);
        frame = 0; ultimo = -Infinity;
        inVista.clear();
        if (stream) stream.getTracks().forEach(t => t.stop());
        stream = null; video.srcObject = null;
        voto.chiudi();
        if (fineTimer) { fineTimer = 0; inviaRegia(); }
        $('segnaposto').hidden = false;
        impostazioniCamera(true);
        comandi();
    }
    $('abbina-web').onclick = async () => {
        fermaVideo();
        abbinamentoWeb = {}; // anche una richiesta IPC in corso si può annullare
        const rev = richiesta;
        try {
            const invito = await window.scannerQuiz.apriTelefono();
            if (rev !== richiesta) return;
            if (invito.errore) { fermaVideo(); testoCamera(invito.errore, true); return; }
            abbinamentoWeb = invito;
            const qr = qrcode(0, 'M'); qr.addData(invito.url); qr.make();
            const n = qr.getModuleCount(), lato = (n + 8) * 5, c = $('qr-web');
            c.width = c.height = lato;
            const penna = c.getContext('2d');
            penna.fillStyle = 'white'; penna.fillRect(0,0,lato,lato); penna.fillStyle = 'black';
            for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
                if (qr.isDark(y,x)) penna.fillRect((x+4)*5,(y+4)*5,5,5);
            }
            $('invito-web').hidden = $('fine-web').hidden = false;
            testoCamera('QR valido per un collegamento, per 15 minuti.');
            attesaWeb = setTimeout(() => {
                fermaVideo(); testoCamera('QR scaduto. Premi «Collega via rete configurata» per riprovare.');
            }, 15 * 60_000);
        } catch { if (rev === richiesta) { fermaVideo(); testoCamera('Abbinamento non disponibile. Verifica il nome di rete e il certificato HTTPS del banco.', true); } }
    };
    $('fine-web').onclick = () => { fermaVideo(); testoCamera('Telefono scollegato.'); };
    function creaPeer(offerente) {
        clearTimeout(attesaWeb);
        const peer = peerWeb = new RTCPeerConnection({iceServers:[]});
        const interrompi = () => {
            if (peer !== peerWeb) return;
            if (offerente && $('guida-smartphone').open) {
                bancoHotspot.riprova('Collegamento interrotto. Controlla il Wi-Fi e crea un nuovo invito.');
                return;
            }
            fermaVideo(); testoCamera('Telefono scollegato. Le risposte acquisite sono salvate. Per riprendere genera un nuovo QR.');
        };
        if (!offerente) attesaWeb = setTimeout(interrompi, 30000);
        peer.onconnectionstatechange = () => {
            if (['disconnected','failed','closed'].includes(peer.connectionState)) interrompi();
        };
        function collegaCanale(c) {
            if (peer !== peerWeb || c.label !== 'giri') { c.close(); return; }
            const canale = canaleWeb = c;
            canale.onopen = statoAlTelefono;
            canale.onclose = interrompi;
            canale.onmessage = e => {
                if (peer !== peerWeb || typeof e.data !== 'string' || e.data.length > 256) return;
                let cmd; try { cmd = JSON.parse(e.data); } catch { return; }
                if (cmd?.versione === versioneGiro && cmd.apri === !voto.aperto && !$('comando').disabled) $('comando').click();
                else statoAlTelefono();
            };
        }
        if (offerente) collegaCanale(peer.createDataChannel('giri'));
        else peer.ondatachannel = e => collegaCanale(e.channel);
        peer.ontrack = async e => {
            if (peer !== peerWeb || e.track.kind !== 'video' || stream) return;
            stream = new MediaStream([e.track]); video.srcObject = stream; e.track.onended = interrompi;
            try { await video.play(); } catch { interrompi(); return; }
            if (peer !== peerWeb) return;
            clearTimeout(attesaWeb);
            if (offerente) bancoHotspot.collegato();
            $('invito-web').hidden = $('segnaposto').hidden = true;
            impostazioniCamera(false);
            testoCamera('Fotocamera del telefono · Wi-Fi'); comandi();
        };
        return {peer, interrompi};
    }
    const bancoHotspot = preparaBancoHotspot({fermaVideo, creaPeer: () => creaPeer(true).peer, aggiornaCamere});
    function mostraSorgente() {
        if (raccolta.provaBrowser) $('sorgente').value = 'hotspot';
        const hotspot = $('sorgente').value === 'hotspot';
        $('camera').hidden = $('sorgente-sistema').hidden = hotspot;
        $('apri-guida').hidden = !hotspot;
        $('guida-smartphone').close();
    }
    $('sorgente').onchange = () => {
        fermaVideo();
        testoCamera('');
        mostraSorgente();
        if ($('sorgente').value === 'hotspot') $('apri-guida').click();
    };
    window.scannerQuiz.offertaTelefono(async ({id, sdp}) => {
        if (id !== abbinamentoWeb?.id) return;
        const {peer, interrompi} = creaPeer(false);
        try {
            await peer.setRemoteDescription({type:'offer', sdp});
            const risposta = await descrizioneLocale(peer, await peer.createAnswer());
            if (peer === peerWeb) window.scannerQuiz.rispostaTelefono(id, risposta);
        } catch { window.scannerQuiz.rispostaTelefono(id, null); interrompi(); }
    });
    let revisioneElenco = 0;
    async function aggiornaCamere() {
        const rev = ++revisioneElenco;
        try {
            const devices = (await media.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId);
            if (rev !== revisioneElenco) return;
            bancoHotspot.elencaWebcam(devices);
            const sel = $('camere'), precedente = sel.value;
            sel.options.length = 0;
            sel.add(new Option('Fotocamera predefinita', ''));
            devices.forEach((d, i) => sel.add(new Option(d.label || 'Fotocamera ' + (i + 1), d.deviceId)));
            if (devices.some(d => d.deviceId === precedente)) sel.value = precedente;
        } catch { testoCamera('Elenco non disponibile. Prova ad attivare la fotocamera predefinita.', true); }
    }
    async function avviaVideo() {
        fermaVideo();
        const versione = richiesta;
        inAvvio = true; comandi();
        testoCamera('Connessione alla fotocamera…');
        const id = $('camere').value;
        try {
            const s = await media.getUserMedia({ audio: false, video: {
                ...(id ? { deviceId: { exact: id } } : {}),
                width: { ideal: 1920 }, height: { ideal: 1080 }
            } });
            if (versione !== richiesta) { s.getTracks().forEach(t => t.stop()); return; }
            stream = s; video.srcObject = s;
            const track = s.getVideoTracks()[0];
            track.onended = () => {
                if (versione !== richiesta) return;
                fermaVideo(); testoCamera('Fotocamera scollegata. Scegli una sorgente e riattivala.', true); aggiornaCamere();
            };
            await video.play();
            if (versione !== richiesta) return;
            inAvvio = false; $('segnaposto').hidden = true;
            impostazioniCamera(false);
            testoCamera(track.label || 'Fotocamera attiva');
            comandi(); aggiornaCamere();
            frame = video.requestVideoFrameCallback(passo);
        } catch (e) {
            if (versione !== richiesta) return;
            fermaVideo();
            const messaggi = {
                NotAllowedError: 'Consenti a MappAI di usare la fotocamera nelle impostazioni di privacy del computer, poi riprova.',
                NotFoundError: 'Collega una fotocamera e aggiorna l’elenco. Per usare il telefono scegli «Telefono via hotspot».',
                NotReadableError: 'Fotocamera occupata o scollegata. Chiudi le altre app che la usano e riprova.',
                OverconstrainedError: 'Questa fotocamera non è più disponibile. Aggiorna l’elenco e scegli una sorgente.'
            };
            testoCamera(messaggi[e.name] || 'Impossibile avviare la fotocamera. Seleziona una sorgente e riprova.', true);
        }
    }
    $('camera').onclick = () => {
        if (!stream && !inAvvio) return avviaVideo();
        fermaVideo(); testoCamera('Fotocamera spenta.');
    };
    $('camere').onchange = () => { if (!peerWeb && $('hotspot').hidden && (stream || inAvvio)) avviaVideo(); };
    $('aggiorna').onclick = aggiornaCamere;
    function aggiornaLetture() {
        if (voto.aperto && voto.assegnateLette(raccolta.stato.schede)) {
            cambiaGiro(false);
            return;
        }
        salva();
        mostraRisposte();
    }
    $('comando').onclick = () => cambiaGiro(!voto.aperto);
    $('qc-automatica').onchange = () => {
        const apertura = $('qc-apri-giro');
        apertura.disabled = !$('qc-automatica').checked;
        if (apertura.disabled) apertura.checked = false;
    };
    function apriGiro(automatico = false) {
        if (automatico) {
            for (const scheda of inVista.values()) scheda.bloccata = true;
        } else inVista.clear();
        voto.apri();
        impostazioniCamera(false);
        const secondi = Number($('qc-timer').value);
        fineTimer = secondi > 0 ? Date.now() + secondi * 1000 : 0;
    }
    function cambiaGiro(apri) {
        if (!stream || inAvvio) return;
        if (apri) {
            risultatiFinali = false;
            apriGiro();
        } else {
            voto.chiudi();
            fineTimer = 0;
            const prossima = raccolta.stato.indice + 1;
            if (!raccolta.banco && $('qc-automatica').checked && domande[prossima]) {
                passaADomanda(prossima, giriPrecedenti + voto.giri.length, $('qc-apri-giro').checked);
                return;
            }
            mostraDomandaPrecedente();
        }
        versioneGiro++;
        if (salva()) inviaRegia();
        mostraRisposte();
    }
    function salva() {
        raccolta.stato.giri = voti.map(v => v.salvaGiri());
        let esito;
        try { esito = window.scannerQuiz.salva(raccolta.stato); }
        catch (err) { esito = { ok: false, errore: err.message }; }
        $('salvataggio').textContent = esito.ok ? 'Raccolta salvata sul computer' : 'Salvataggio non riuscito. ' + (esito.errore || '');
        $('salvataggio').classList.toggle('errore', !esito.ok);
        $('riprova-salva').hidden = esito.ok;
        aggiornaSvelaRisultati();
        return esito.ok;
    }
    $('riprova-salva').onclick = () => { if (salva()) inviaRegia(); };
    function mostraAssegnazioni() {
        const { schede } = raccolta.stato;
        $('abbinamenti').hidden = !schede.length;
        $('assegnazioni').replaceChildren(...raccolta.quiz.allievi.map((nome, i) => {
            const label = document.createElement('label'), sel = document.createElement('select');
            sel.className = 'ui-btn';
            sel.add(new Option('Da assegnare', ''));
            for (let n = 1; n <= 30; n++) {
                const op = new Option('Scheda ' + String(n).padStart(2, '0'), n);
                op.disabled = n !== schede[i] && schede.includes(n); sel.add(op);
            }
            sel.value = schede[i] || '';
            sel.onchange = () => {
                const prima = schede[i];
                if (prima && voti.some(v => v.giri.some(g => g.has(prima))) &&
                    !window.confirm('Cambiare il cartoncino di ' + nome + '? L’abbinamento cambierà anche per le risposte già salvate in questa raccolta.')) {
                    sel.value = prima; return;
                }
                schede[i] = Number(sel.value) || null;
                aggiornaLetture();
                mostraAssegnazioni();
                $('assegnazioni').querySelectorAll('select')[i].focus();
            };
            valoreCompatto(sel);
            label.append(nome, sel); return label;
        }));
    }
    window.scannerQuiz.alQuiz(r => {
        risultatiFinali = false;
        if (raccolta) fermaVideo();
        raccolta = r;
        document.documentElement.dataset.theme = r.banco ? 'dark' : 'light';
        fineTimer = 0;
        $('qc-precedente').hidden = true;
        $('qc-classe').disabled = r.banco;
        $('qc-proiezione').hidden = $('qc-colori').hidden = r.banco;
        $('nota-continuity').hidden = !r.continuity || r.provaBrowser;
        $('strumenti-web').hidden = !r.telefonoWeb;
        $('scelta-sorgente').hidden = r.provaBrowser;
        $('etichetta-pagina-hotspot').hidden = $('pagina-hotspot').hidden = !r.banco;
        if (r.provaBrowser) {
            document.title = 'MappAI · Prova browser con cartoncini · v3 · Lettura QR';
            $('stato-camera').hidden = true;
            $('strumenti-web').hidden = true;
        }
        mostraSorgente();
        window.guidaTelefono.configura(r.dispositiviGuida, r.provaBrowser);
        $('guida-mostra-qr').hidden = !r.telefonoWeb;
        $('guida-configura-lan').hidden = r.telefonoWeb;
        $('guida-file-lan').textContent = r.fileRete;
        if (r.erroreRete) $('guida-stato-lan').textContent = r.erroreRete;
        versioneGiro++;
        domande = r.quiz.domande;
        voti = r.stato.giri.map((g, i) => new Cartoncini.Sondaggio(g, domande[i]));
        const indice = r.stato.indice;
        giriPrecedenti = r.banco ? 0 : r.stato.giri.slice(0, indice).reduce((n, giri) => n + giri.length, 0);
        domanda = domande[indice]; voto = voti[indice];
        usaCarattere(r.font);
        const classe = window.MappAIAccesso?.nomeClasse?.(r.quiz.classe) ?? r.quiz.classe;
        $('contesto').textContent = ['INSEGNA', classe, r.quiz.materia].join(' · ');
        $('progetto').textContent = [r.quiz.progetto, r.quiz.titolo].join(' · ');
        $('carica').hidden = !r.banco;
        $('altre-label').hidden = !r.banco || r.alternative.length < 2;
        // Conserva il nodo selectedcontent anche quando si cambia raccolta.
        $('altre').options.length = 0;
        for (const a of r.alternative) $('altre').add(new Option(a.titolo + ' · ' + new Date(a.data).toLocaleString('it-CH'), a.id));
        $('altre').value = r.id;
        $('domande').options.length = 0;
        domande.forEach((q, i) => $('domande').add(new Option(q.testo, i)));
        $('domande').selectedIndex = indice;
        $('scelta-label').hidden = domande.length === 1;
        valoreCompatto($('altre'));
        valoreCompatto($('domande'));
        $('salvataggio').textContent = 'Raccolta salvata sul computer';
        $('salvataggio').classList.remove('errore'); $('riprova-salva').hidden = true;
        if (r.daSalvare) salva();
        mostraAssegnazioni(); mostraDomanda();
        if (!r.banco) inviaRegia();
    });
    async function cambiaRaccolta(apri) {
        if (cambioRaccolta || voto.aperto || (!$('riprova-salva').hidden && !salva())) return;
        cambioRaccolta = true; comandi();
        try { await apri(); }
        catch { $('esito-file').textContent = 'La raccolta non si è aperta. Riprova.'; }
        finally { cambioRaccolta = false; comandi(); }
    }
    $('nuovo').onclick = () => cambiaRaccolta(() => window.scannerQuiz.nuova());
    $('qc-colori').onclick = () => window.MappAIPaletteCartoncini.apri();
    async function apriFinestraClasse() {
        $('qc-esito-vista').textContent = '';
        try { if (await window.scannerQuiz.apriClasse()) return true; }
        catch { /* Lo scanner è utilizzabile anche senza la console. */ }
        $('qc-esito-vista').textContent = 'Impossibile aprire la finestra della classe.';
        return false;
    }
    $('qc-classe').onclick = apriFinestraClasse;
    $('qc-svela-risultati').onclick = async () => {
        if (!puoSvelareRisultati()) return;
        risultatiFinali = !risultatiFinali;
        aggiornaSvelaRisultati();
        inviaRegia();
        if (risultatiFinali && !(await apriFinestraClasse())) {
            risultatiFinali = false;
            aggiornaSvelaRisultati();
            inviaRegia();
        }
    };
    function inviaRegia() {
        window.scannerQuiz.aggiornaVista({
            grafico: $('qc-grafico').value, fine: fineTimer, domanda: raccolta.stato.indice,
            alternative: $('qc-alternative').checked, partecipazione: $('qc-partecipazione').checked,
            conteggi: $('qc-conteggi').checked, percentuali: $('qc-percentuali').checked,
            risultatiFinali
        });
    }
    for (const id of ['qc-grafico', 'qc-alternative', 'qc-partecipazione', 'qc-conteggi', 'qc-percentuali']) {
        $(id).onchange = inviaRegia;
    }
    $('altre').onchange = () => cambiaRaccolta(() => window.scannerQuiz.riapri($('altre').value));
    function mostraDomandaPrecedente() {
        const precedente = $('qc-precedente'), { totali: conti, scelte } = voto.risultati();
        precedente.hidden = !scelte.size;
        if (scelte.size) {
            precedente.replaceChildren('Giro precedente · ' + domanda.testo + ' ');
            for (const l of voto.lettere) precedente.append(window.MappAIPaletteCartoncini.pallino(document, l), String(conti[l]));
        }
    }
    function passaADomanda(i, precedenti = 0, apri = false) {
        risultatiFinali = false;
        versioneGiro++;
        mostraDomandaPrecedente();
        giriPrecedenti = precedenti;
        $('domande').selectedIndex = i;
        raccolta.stato.indice = i; domanda = domande[i]; voto = voti[i];
        if (apri && !statoGiro().rispostaUnicaCompleta) apriGiro(true);
        if (salva()) inviaRegia();
        mostraDomanda();
    }
    $('domande').onchange = () => passaADomanda($('domande').selectedIndex);
    $('carica').onclick = () => {
        $('esito-file').textContent = 'Scegli il file .json del quiz nella cartella Materiale Studio del progetto.';
        $('materiale').click();
    };
    $('materiale').onchange = async e => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        try {
            const set = JSON.parse(await file.text());
            const valide = Cartoncini.domandeDelSet(set, window.MappAIDocEdit);
            if (!valide.length) {
                $('esito-file').textContent = 'Nessuna domanda utilizzabile. Scegli un quiz con cartoncini attivi e da una a quattro opzioni compilate per domanda.';
                return;
            }
            if (voto.aperto) return;
            await cambiaRaccolta(() => window.scannerQuiz.importa({ domande: valide, titolo: set.title || file.name }));
            $('esito-file').textContent = 'Domande utilizzabili: ' + valide.length + ' su ' + set.items.length + '.';
        } catch {
            $('esito-file').textContent = 'File illeggibile. Scegli un quiz JSON salvato da ELABORA.';
        }
    };
    window.addEventListener('pagehide', fermaVideo);
    comandi();
    if (media) {
        media.addEventListener('devicechange', aggiornaCamere);
        aggiornaCamere();
    } else {
        $('camera').disabled = true; $('aggiorna').disabled = true;
        testoCamera('La fotocamera non è disponibile in questa finestra.', true);
    }
})();
