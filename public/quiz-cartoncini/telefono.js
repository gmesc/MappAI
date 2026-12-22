'use strict';
(() => {
    const $ = id => document.getElementById(id);
    const token = location.hash.slice(1);
    history.replaceState(null, '', location.pathname);
    let pc, stream, canale, stato, consumato = false, scadenza;
    const messaggio = (testo, fase = 'attesa') => { $('stato').className = fase; $('stato').textContent = testo; };
    function fine(testo, fase = 'recupero') {
        clearTimeout(scadenza);
        const prima = pc; pc = null;
        prima?.close();
        stream?.getTracks().forEach(t => t.stop()); stream = null;
        $('video').srcObject = null; $('video').hidden = true;
        $('vota').hidden = $('fine').hidden = true; $('giro').textContent = '';
        $('avvia').hidden = consumato; $('avvia').disabled = false;
        stato = null;
        messaggio(testo, fase);
    }
    $('avvia').onclick = async () => {
        $('avvia').disabled = true; messaggio('Consenti l’uso della fotocamera posteriore.');
        let peer;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio:false,
                video:{ facingMode:{ideal:'environment'}, width:{ideal:1280}, height:{ideal:720} } });
            $('video').srcObject = stream; $('video').hidden = false; await $('video').play();
            messaggio('Collegamento al portatile…');
            peer = pc = new RTCPeerConnection({iceServers:[]});
            const track = stream.getVideoTracks()[0]; peer.addTrack(track, stream);
            track.onended = () => fine('Fotocamera interrotta. Apri un nuovo QR sul portatile.');
            canale = peer.createDataChannel('giri');
            canale.onopen = () => {
                clearTimeout(scadenza); $('avvia').hidden = true;
                $('vota').hidden = $('fine').hidden = false; messaggio('Fotocamera collegata. Apri il giro per iniziare.', 'collegato');
            };
            canale.onmessage = e => {
                if (pc !== peer) return;
                stato = JSON.parse(e.data);
                $('giro').textContent = stato.domanda + ' · ' + stato.giro + ' · ' + stato.lette;
                $('giro').className = stato.aperto ? 'collegato' : '';
                const azione = stato.aperto ? 'Inquadra i cartoncini.' :
                    stato.pronto ? 'Apri il giro per iniziare la raccolta.' : 'Attendi il prossimo giro sul computer.';
                if ($('stato').textContent !== azione) messaggio(azione, 'collegato');
                $('vota').textContent = stato.aperto ? 'Chiudi giro' : 'Apri giro';
                $('vota').disabled = !stato.pronto;
            };
            canale.onclose = () => { if (pc === peer) fine('Collegamento chiuso. Apri un nuovo QR sul portatile.'); };
            peer.onconnectionstatechange = () => {
                if (pc === peer && ['failed','disconnected'].includes(peer.connectionState)) fine('Wi-Fi interrotto. Apri un nuovo QR sul portatile.');
            };
            const sdp = await descrizioneLocale(peer, await peer.createOffer());
            consumato = true;
            const r = await fetch('/abbina', {method:'POST', headers:{'Content-Type':'application/sdp', Authorization:'Bearer ' + token},
                body:sdp, signal:AbortSignal.timeout(25000)});
            if (r.status === 410 || r.status === 403) throw Error('QR scaduto o già usato. Apri un nuovo QR sul portatile.');
            if (!r.ok) throw Error('Collegamento locale non riuscito. Verifica il Wi-Fi dell’aula e riapri il QR.');
            await peer.setRemoteDescription({type:'answer', sdp:await r.text()});
            if (canale.readyState !== 'open') scadenza = setTimeout(() => fine('I dispositivi non comunicano. Verifica il Wi-Fi e apri un nuovo QR.'), 18000);
        } catch (e) {
            if (peer && pc !== peer) return;
            fine(e.name === 'NotAllowedError' ? 'Consenti l’accesso alla fotocamera nelle impostazioni del browser e riprova.' :
                e.name === 'NotFoundError' ? 'Nessuna fotocamera disponibile.' : e.message);
        }
    };
    $('vota').onclick = () => {
        if (canale?.readyState !== 'open' || !stato) return;
        $('vota').disabled = true;
        canale.send(JSON.stringify({apri:!stato.aperto, versione:stato.versione}));
    };
    $('fine').onclick = () => fine('Fotocamera scollegata. Per riprendere apri un nuovo QR.');
    window.addEventListener('pagehide', () => fine('Fotocamera scollegata.'));
    if (!/^[\w-]{43}$/.test(token) || !navigator.mediaDevices?.getUserMedia) {
        $('avvia').disabled = true; messaggio('Apri il QR aggiornato del portatile da un indirizzo HTTPS attendibile.', 'recupero');
    }
})();
