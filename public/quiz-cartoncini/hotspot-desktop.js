'use strict';
async function preparaLettoreConferma(leggiJS, Rilevatore = globalThis.BarcodeDetector) {
    let nativo;
    try {
        if (Rilevatore && (await Rilevatore.getSupportedFormats()).includes('qr_code')) {
            nativo = new Rilevatore({formats:['qr_code']});
        }
    } catch { /* jsQR è disponibile anche senza il servizio di sistema. */ }
    return async dati => {
        if (nativo) {
            try {
                const codici = await nativo.detect(dati);
                const conferma = codici.find(c => c.rawValue.startsWith('MC1.'));
                if (conferma) return conferma.rawValue;
            } catch { /* Prova lo stesso fotogramma con jsQR. */ }
        }
        return leggiJS(dati.data, dati.width, dati.height, {inversionAttempts:'dontInvert'})?.data;
    };
}

// L'elenco fornito dal sistema contiene interfacce locali, non nomi di hotspot.
// Un indirizzo autoassegnato non identifica una connessione al telefono.
function connessioniHotspot(reti, telefono) {
    const valide = reti.filter(r => !/^(169\.254|127)\./.test(r.ip));
    return valide.map(r => {
        const iphone = telefono === 'iphone' && /^172\.20\.10\./.test(r.ip) && r.prefisso === 28;
        const wifi = /wi[ -]?fi|wireless|^wl/i.test(r.nome);
        const cavo = /ethernet/i.test(r.nome);
        const virtuale = /^(utun|tun|tap|vbox|vmnet|vEthernet|docker|bridge|awdl|llw)/i.test(r.nome);
        const tipo = iphone ? 'Probabile hotspot iPhone' : wifi ? 'Wi-Fi' : virtuale ? 'Rete virtuale'
            : cavo ? 'Cavo di rete' : 'Connessione locale';
        return { rete:r, tipo, ordine:iphone ? 0 : wifi ? 1 : virtuale ? 4 : cavo ? 3 : 2 };
    }).sort((a,b) => a.ordine - b.ordine);
}

function webcamIntegrata(dispositivi) {
    return dispositivi.find(d => !/iphone|continuity|desk view|scrivania|virtual|camo/i.test(d.label) &&
        /macbook|imac|facetime|integrat|built[ -]?in|intern[ao]|internal|eingebaut|intégrée/i.test(d.label));
}

function preparaBancoHotspot({fermaVideo, creaPeer, aggiornaCamere}) {
    const $ = id => document.getElementById(id);
    const guida = window.guidaTelefono, dialogo = $('guida-smartphone');
    const lettore = $('lettore-hotspot'), qr = $('qr-hotspot'), abbina = $('abbina-hotspot');
    const reteMenu = $('rete-hotspot'), webcam = $('webcam-hotspot');
    let corrente, revisione = 0, tentativo = 0, timer, attesaWebcam, camera, frame, decoder;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', {willReadFrequently:true});

    function stato(testo, errore = false) {
        $('stato-hotspot').textContent = testo;
        $('stato-hotspot').classList.toggle('errore', errore);
        if (testo) $('stato-hotspot').scrollIntoView({block:'nearest'});
    }
    function fermaLettore() {
        tentativo++;
        clearTimeout(attesaWebcam);
        clearTimeout(frame);
        camera?.getTracks().forEach(t => t.stop()); camera = null;
        lettore.srcObject = null; lettore.hidden = true;
    }
    function inAttesa(attesa) {
        $('guida-rete').inert = abbina.disabled = attesa;
    }
    function ferma() {
        revisione++; corrente = null; clearTimeout(timer); fermaLettore();
        qr.width = 0;
        inAttesa(false);
        $('hotspot').hidden = true;
        $('apri-guida').hidden = $('sorgente').value !== 'hotspot';
    }
    function collegato() {
        if (!corrente) return;
        corrente.collegato = true;
        clearTimeout(timer); fermaLettore();
        qr.width = 0;
        $('apri-guida').hidden = true;
        $('hotspot').hidden = false;
        dialogo.close();
        $('esito-hotspot').focus({preventScroll:true});
        $('hotspot').scrollIntoView({block:'nearest'});
    }
    function riprova(testo) {
        fermaVideo();
        if (!dialogo.open) return;
        guida.mostra('rete');
        abbina.textContent = 'Riprova il collegamento';
        stato(testo, true);
    }
    function pagina() {
        let u;
        try { u = new URL($('pagina-hotspot').value.trim()); } catch { /* messaggio sotto */ }
        if (!u || u.protocol !== 'https:' || u.username || u.password || u.hash || u.search)
            throw Error('Inserisci l’indirizzo HTTPS completo della cartella caricata sul sito.');
        if (!u.pathname.endsWith('/index.html') && !u.pathname.endsWith('/')) u.pathname += '/';
        $('pagina-hotspot').value = u.href; return u;
    }

    function scegliRete(reti) {
        const disponibili = connessioniHotspot(reti, guida.scelta().telefono);
        if (!disponibili.length) throw Error('Nessuna connessione utilizzabile. Scegli il telefono nel menu Wi-Fi e riprova.');
        if (disponibili.length === 1) return disponibili[0].rete;
        const precedente = !$('connessione-hotspot').hidden && reteMenu.value;
        const selezionata = disponibili.find(d => d.rete.ip === precedente);
        if (selezionata) return selezionata.rete;

        reteMenu.replaceChildren(...disponibili.map(({tipo,rete},i) => new Option((i+1) + ' · ' + tipo, rete.ip)));
        $('indirizzo-hotspot').textContent = disponibili.map(({rete},i) => (i+1) + ' · ' + rete.nome + ' · ' + rete.ip).join('\n');
        $('connessione-hotspot').querySelector('details').open = false;
        $('connessione-hotspot').hidden = false;
        return null;
    }

    function annulla() {
        dialogo.close();
        fermaVideo();
        $('apri-guida').focus();
    }
    $('apri-guida').onclick = () => guida.apri();
    $('guida-annulla').onclick = annulla;
    dialogo.oncancel = e => { e.preventDefault(); annulla(); };
    $('chiudi-hotspot').onclick = () => {
        fermaVideo();
        $('stato-camera').textContent = 'Telefono scollegato.';
        $('apri-guida').focus();
    };
    $('prepara-hotspot').onclick = () => {
        try {
            SegnaleHotspot.disegna(qr, pagina().href);
            guida.mostra('offline');
        } catch (e) { stato(e.message, true); }
    };
    $('guida-pronto').onclick = () => { ferma(); guida.mostra('rete'); };
    $('torna-hotspot').onclick = () => {
        if (corrente && !$('guida-conferma').hidden && !corrente.consumato) {
            fermaLettore();
            guida.mostra('invito');
        } else {
            fermaVideo();
            guida.mostra('rete');
        }
    };

    abbina.onclick = async () => {
        if (abbina.disabled || !dialogo.open || !guida.scelta().telefono) return;
        const rev = ++revisione;
        inAttesa(true);
        stato('Verifico la connessione del computer…');
        try {
            const u = pagina();
            const reti = await window.scannerQuiz.retiHotspot().catch(() => { throw Error('Non riesco a verificare la rete. Controlla il Wi-Fi e riprova.'); });
            if (rev !== revisione) return;
            const rete = scegliRete(reti);
            if (!rete) {
                inAttesa(false);
                stato('');
                reteMenu.focus();
                abbina.textContent = 'Mostra il QR';
                $('guida-quando').hidden = true;
                return;
            }
            stato('Creo l’invito per questa lezione…');
            const peer = creaPeer(), trans = peer.addTransceiver('video',{direction:'recvonly'});
            const vp8 = RTCRtpReceiver.getCapabilities('video')?.codecs.filter(c => c.mimeType.toLowerCase() === 'video/vp8');
            if (vp8?.length) trans.setCodecPreferences(vp8);
            const id = crypto.randomUUID(), fine = Date.now()+10*60000;
            corrente = {id,fine,rete,peer};
            const sdp = SegnaleHotspot.sdpLocale(await descrizioneLocale(peer, await peer.createOffer()), rete, true);
            // Entrambi i percorsi sono già nella cache della prima versione.
            // Cambiare documento allontana l’invito dalla scheda di preparazione anche con il vecchio script.
            u.pathname = u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname.slice(0,-'index.html'.length);
            u.hash = await SegnaleHotspot.scrivi({tipo:'invito',id,fine,rete:{ip:rete.ip,prefisso:rete.prefisso},sdp});
            if (rev !== revisione) return;
            SegnaleHotspot.disegna(qr,u.href);
            inAttesa(false);
            guida.mostra('invito');
            timer = setTimeout(() => riprova('Invito scaduto. Crea un nuovo QR e inquadralo con il telefono.'), fine-Date.now());
        } catch (e) {
            if (rev === revisione) riprova(e instanceof DOMException
                ? 'Invito non disponibile. Verifica il collegamento all’hotspot e riprova.' : e.message);
        }
    };
    function caricaDecoder() {
        if (!decoder) decoder = new Promise((ok,no) => {
            const script = document.createElement('script'); script.src = '../js/vendor/jsqr/jsQR.js';
            script.onload = ok;
            script.onerror = () => { decoder = null; no(Error('Lettore QR non disponibile.')); };
            document.head.append(script);
        }).then(() => preparaLettoreConferma(jsQR));
        return decoder;
    }
    function elencaWebcam(dispositivi) {
        const selezione = webcam.value;
        webcam.options.length = 0;
        webcam.add(new Option('Webcam di sistema',''));
        dispositivi.forEach((d,i) => webcam.add(new Option(d.label.replace(/ *\([0-9a-f]+:[0-9a-f]+\)$/i,'') || 'Webcam ' + (i+1), d.deviceId)));
        webcam.value = dispositivi.some(d => d.deviceId === selezione) ? selezione : webcamIntegrata(dispositivi)?.deviceId || '';
    }
    $('guida-ho-qr').onclick = () => {
        if (!corrente || corrente.consumato) return;
        guida.mostra('conferma');
        aggiornaCamere();
    };
    function erroreWebcam(testo) {
        fermaLettore();
        guida.mostra('conferma');
        stato(testo, true);
        aggiornaCamere();
    }
    $('leggi-hotspot').onclick = async () => {
        const sessione = corrente;
        if (!sessione || sessione.consumato || $('leggi-hotspot').disabled) return;
        const lettura = ++tentativo;
        const attuale = () => corrente === sessione && lettura === tentativo;
        attesaWebcam = setTimeout(() => {
            if (attuale()) erroreWebcam('La webcam non si è avviata. Controlla il permesso oppure scegli un’altra webcam e riprova.');
        }, 15000);
        $('leggi-hotspot').disabled = true;
        $('opzioni-webcam').hidden = $('guida-lettura').hidden = true;
        stato('Attendo la webcam del computer. Se richiesto, consenti l’accesso.');
        try {
            const decodifica = await caricaDecoder();
            if (!attuale()) return;
            const id = webcam.value;
            const s = await navigator.mediaDevices.getUserMedia({audio:false,video:{
                ...(id ? {deviceId:{exact:id}} : {}),width:{ideal:1920},height:{ideal:1080}
            }});
            if (!attuale()) { s.getTracks().forEach(t => t.stop()); return; }
            camera = s;
            s.getVideoTracks()[0].onended = () => {
                if (attuale()) erroreWebcam('Webcam scollegata. Scegli una webcam e riprova.');
            };
            lettore.srcObject = s; lettore.hidden = false; await lettore.play();
            if (!attuale()) return;
            clearTimeout(attesaWebcam);
            $('leggi-hotspot').hidden = true;
            stato('Mostra il QR alla webcam. Tieni fermo il telefono con i quattro angoli del QR visibili.');
            let ultimoCodice;
            const leggiFrame = async () => {
                if (corrente !== sessione || camera !== s || sessione.consumato) return;
                if (lettore.videoWidth && lettore.videoHeight) {
                    if (canvas.width !== lettore.videoWidth || canvas.height !== lettore.videoHeight) {
                        canvas.width = lettore.videoWidth; canvas.height = lettore.videoHeight;
                    }
                    ctx.drawImage(lettore,0,0);
                    const dati = ctx.getImageData(0,0,canvas.width,canvas.height);
                    const codice = await decodifica(dati);
                    if (corrente !== sessione || camera !== s) return;
                    if (codice?.startsWith('MC1.') && codice !== ultimoCodice) {
                        ultimoCodice = codice;
                        try {
                            const m = await SegnaleHotspot.leggi(codice,'conferma');
                            if (corrente !== sessione || camera !== s) return;
                            if (m.id !== sessione.id || m.fine !== sessione.fine) throw Error('La conferma appartiene a un altro invito.');
                            const sdp = SegnaleHotspot.sdpLocale(m.sdp,sessione.rete,false);
                            $('torna-hotspot').hidden = true;
                            await sessione.peer.setRemoteDescription({type:'answer',sdp});
                            if (!attuale() || sessione.collegato) return;
                            sessione.consumato = true; fermaLettore();
                            guida.mostra('video');
                            stato('Conferma letta. Attendo il video del telefono…');
                            clearTimeout(timer);
                            timer = setTimeout(() => riprova('Il video non è arrivato. Verifica che il computer sia collegato al telefono e ripeti l’abbinamento.'), 25000);
                            return;
                        } catch (e) { if (corrente === sessione && camera === s) { $('torna-hotspot').hidden = false; stato(e.message, true); } }
                    }
                }
                if (corrente === sessione && camera === s) frame = setTimeout(leggiFrame,160);
            };
            await leggiFrame();
        } catch (e) {
            if (!attuale()) return;
            erroreWebcam(e.name === 'NotAllowedError'
                ? 'Consenti a MappAI l’accesso alla webcam nelle impostazioni di privacy e riprova.'
                : 'Webcam non disponibile. Chiudi le altre app che la usano o scegli un’altra webcam.');
        }
    };
    return {ferma, collegato, elencaWebcam, riprova};
}

if (typeof module === 'object' && module.exports) module.exports = {preparaLettoreConferma, connessioniHotspot, webcamIntegrata};
