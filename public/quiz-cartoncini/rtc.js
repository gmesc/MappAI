'use strict';
// Entrambi i dispositivi scambiano una descrizione completa, inclusi gli
// indirizzi per il collegamento locale, prima di chiudere l'abbinamento HTTP.
async function descrizioneLocale(peer, descrizione, consentiRaccoltaParziale = false) {
    await peer.setLocalDescription(descrizione);
    if (peer.iceGatheringState !== 'complete') await new Promise((ok, no) => {
        function pulisci() { clearTimeout(timer); peer.removeEventListener('icegatheringstatechange', verifica); }
        function verifica() { if (peer.iceGatheringState === 'complete') { pulisci(); ok(); } }
        const timer = setTimeout(() => {
            pulisci();
            if (consentiRaccoltaParziale) ok();
            else no(Error('Indirizzi Wi-Fi non disponibili. Riprova.'));
        }, 8000);
        peer.addEventListener('icegatheringstatechange', verifica); verifica();
    });
    return peer.localDescription.sdp;
}
