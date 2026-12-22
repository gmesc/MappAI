'use strict';
(() => {
    const $ = id => document.getElementById(id);
    // Durante l'aggiornamento il browser può ancora mostrare il documento precedente.
    const passiOffline = $('passi-offline');
    const messaggio = (testo, fase = 'attesa') => { $('stato').className = fase; $('stato').textContent = testo; };
    let invito, peer, stream, canale, stato, timer, versione = 0;

    async function prepara() {
        const reg = await navigator.serviceWorker.register('./sw.js', {scope:'./'});
        const pronto = new Promise((ok,no) => {
            const limite = setTimeout(() => no(Error('Preparazione incompleta. Verifica la connessione e riapri questa pagina.')), 30000);
            navigator.serviceWorker.ready.then(r => { clearTimeout(limite); ok(r); });
        });
        if ((await pronto).scope !== reg.scope) throw Error('Apri la pagina dello scanner nella sua cartella dedicata.');
    }
    function ferma(testo, fase = 'recupero') {
        versione++;
        clearTimeout(timer);
        const attivo = peer; peer = null; attivo?.close();
        canale = null; stato = null;
        stream?.getTracks().forEach(t => t.stop()); stream = null;
        $('video').srcObject = null;
        $('video').controls = false;
        $('avvia').hidden = $('fine').hidden = $('video').hidden = $('conferma').hidden = $('vota').hidden = true;
        if (passiOffline) passiOffline.hidden = true;
        $('vota').disabled = true;
        $('vota').textContent = 'Apri giro';
        $('titolo').textContent = fase === 'recupero' ? 'Fotocamera scollegata' : 'Fotocamera del docente';
        $('giro').textContent = ''; messaggio(testo, fase);
    }
    async function apri() {
        const rev = ++versione;
        $('avvia').hidden = true;
        $('titolo').textContent = 'Fotocamera del docente';
        messaggio('Consenti l’accesso alla fotocamera quando il browser lo chiede.');
        try {
            if (Date.now() >= invito.fine) throw Error('Invito scaduto. Genera un nuovo QR sul portatile.');
            const video = await navigator.mediaDevices.getUserMedia({audio:false,video:{
                facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}
            }});
            if (rev !== versione) { video.getTracks().forEach(t => t.stop()); return; }
            stream = video;
            const anteprima = $('video');
            anteprima.hidden = $('fine').hidden = false;
            anteprima.srcObject = video;
            anteprima.play().catch(() => { if (rev === versione) anteprima.controls = true; });
            messaggio('Fotocamera attiva. Preparo il QR di conferma…');
            const pc = peer = new RTCPeerConnection({iceServers:[]});
            timer = setTimeout(() => ferma('Invito scaduto. Genera un nuovo QR sul portatile.'), Math.max(0,invito.fine-Date.now()));
            video.getVideoTracks()[0].onended = () => { if (peer === pc) ferma('Fotocamera interrotta. Apri un nuovo QR.'); };
            pc.onconnectionstatechange = () => {
                if (peer === pc && ['failed','disconnected'].includes(pc.connectionState)) ferma('Collegamento interrotto. Apri un nuovo QR sul portatile.');
            };
            pc.ondatachannel = e => {
                if (peer !== pc || e.channel.label !== 'giri') { e.channel.close(); return; }
                canale = e.channel;
                const collegato = () => {
                    if (peer !== pc) return;
                    clearTimeout(timer);
                    $('conferma').hidden = true; $('vota').hidden = $('video').hidden = false;
                    $('titolo').textContent = 'Fotocamera collegata';
                    messaggio('Apri il giro per iniziare la raccolta.', 'collegato');
                };
                canale.onopen = collegato;
                if (canale.readyState === 'open') collegato();
                canale.onclose = () => { if (peer === pc) ferma('Collegamento chiuso. Per riprendere apri un nuovo QR.'); };
                canale.onmessage = evento => {
                    if (peer !== pc) return;
                    try { stato = JSON.parse(evento.data); } catch { return; }
                    $('giro').textContent = [stato.domanda,stato.giro,stato.lette].join(' · ');
                    $('giro').className = stato.aperto ? 'collegato' : '';
                    const azione = stato.aperto ? 'Inquadra i cartoncini.' :
                        stato.pronto ? 'Apri il giro per iniziare la raccolta.' : 'Attendi il prossimo giro sul computer.';
                    if ($('stato').textContent !== azione) messaggio(azione, 'collegato');
                    $('vota').textContent = stato.aperto ? 'Chiudi giro' : 'Apri giro';
                    $('vota').disabled = !stato.pronto;
                };
            };
            const offerta = SegnaleHotspot.sdpLocale(invito.sdp, invito.rete, true);
            await pc.setRemoteDescription({type:'offer',sdp:offerta});
            pc.addTrack(video.getVideoTracks()[0], video);
            const risposta = await descrizioneLocale(pc, await pc.createAnswer(), true);
            const codice = await SegnaleHotspot.scrivi({tipo:'conferma', id:invito.id, fine:invito.fine,
                sdp:SegnaleHotspot.sdpLocale(risposta, invito.rete, false)});
            if (rev !== versione) return;
            SegnaleHotspot.disegna($('conferma'),codice);
            $('conferma').hidden = $('fine').hidden = false;
            $('titolo').textContent = 'QR di conferma';
            messaggio('Premi «Vedo il QR sul telefono» e «Leggi la conferma» sul computer. Mostra il QR alla webcam.');
        } catch (e) {
            if (rev === versione) {
                ferma(e.name === 'NotAllowedError' ? 'Consenti l’accesso alla fotocamera nelle impostazioni del sito, poi riprova.' :
                    e.name === 'NotFoundError' ? 'Nessuna fotocamera disponibile. Chiudi le altre app che la usano e riprova.' : e.message);
                $('titolo').textContent = 'Fotocamera non attiva';
                if (Date.now() < invito.fine) $('avvia').hidden = false;
            }
        }
    }
    $('avvia').onclick = apri;
    $('fine').onclick = () => ferma('Per riprendere, inquadra un nuovo QR di abbinamento sul computer.');
    $('vota').onclick = () => {
        if (canale?.readyState === 'open' && stato?.pronto) {
            $('vota').disabled = true;
            canale.send(JSON.stringify({apri:!stato.aperto,versione:stato.versione}));
        }
    };
    window.addEventListener('pagehide', () => ferma('Pagina chiusa.'));
    async function apriPagina() {
        const frammento = location.hash.slice(1);
        if (frammento) history.replaceState(null,'',location.pathname + location.search);
        ferma(frammento ? 'Lettura del QR…' : 'Preparazione della pagina per l’uso offline…', 'attesa');
        invito = null;
        const rev = versione;
        try {
            if (!navigator.serviceWorker || !navigator.mediaDevices?.getUserMedia || !window.CompressionStream || !window.DecompressionStream)
                throw Error('Apri questa pagina HTTPS in una versione aggiornata di Safari o Chrome.');
            if (!frammento) {
                $('titolo').textContent = 'Prepara questo telefono';
                await prepara();
                if (rev !== versione) return;
                $('titolo').textContent = 'Pronto per l’uso offline';
                if (passiOffline) {
                    messaggio('Il primo QR ha preparato il telefono. Per la lezione usa il QR di abbinamento.');
                    passiOffline.hidden = false;
                } else {
                    messaggio('Sul computer premi «Telefono pronto». Collegalo all’hotspot, premi «Abbina via hotspot» e inquadra il nuovo QR con l’app Fotocamera.');
                }
                return;
            }
            const nuovoInvito = await SegnaleHotspot.leggi(frammento, 'invito');
            if (rev !== versione) return;
            invito = nuovoInvito;
            $('titolo').textContent = 'Fotocamera del docente'; $('avvia').hidden = false;
            messaggio('Attiva la fotocamera e consenti l’accesso. Qui comparirà il QR di conferma.');
        } catch (e) {
            if (rev === versione) { $('titolo').textContent = 'Scanner non pronto'; messaggio(e.message, 'recupero'); }
        }
    }
    window.addEventListener('hashchange', apriPagina);
    window.addEventListener('pageshow', e => { if (e.persisted) apriPagina(); });
    apriPagina();
})();
