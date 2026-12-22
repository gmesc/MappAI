'use strict';
const SegnaleHotspot = (() => {
    const firma = 'MC1.';
    function indirizzo(ip) {
        if (typeof ip !== 'string' || !/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return null;
        const parti = ip.split('.').map(Number);
        if (parti.some(n => n > 255)) return null;
        const [a,b] = parti;
        if (!(a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254))) return null;
        return parti.reduce((valore, n) => valore * 256 + n, 0);
    }
    function verificaRete({ip, prefisso}) {
        if (indirizzo(ip) === null || !Number.isInteger(prefisso) || prefisso < 1 || prefisso > 32)
            throw Error('Scegli la rete Wi-Fi del portatile.');
    }
    function stessaRete(ip, rete) {
        const a = indirizzo(ip), b = indirizzo(rete.ip);
        return a !== null && b !== null && (a >>> (32 - rete.prefisso)) === (b >>> (32 - rete.prefisso));
    }
    // La sola interfaccia annunciata dal portatile è quella scelta dal docente.
    // Sul telefono i nomi mascherati dal browser possono risolversi via mDNS locale.
    function sdpLocale(sdp, rete, portatile) {
        verificaRete(rete);
        if (typeof sdp !== 'string' || sdp.length > 32000 || !sdp.startsWith('v=0\r\n') ||
            !/^m=video /m.test(sdp) || !/^m=application /m.test(sdp) || /^m=(?!video |application )/m.test(sdp))
            throw Error('Descrizione della sessione non valida.');
        let candidati = 0;
        const righe = sdp.trimEnd().split('\r\n').flatMap(r => {
            if (r.startsWith('c=IN ')) return ['c=IN IP4 0.0.0.0'];
            if (r.startsWith('a=rtcp:')) return ['a=rtcp:9 IN IP4 0.0.0.0'];
            if (r.startsWith('a=remote-candidates:')) return [];
            if (!r.startsWith('a=candidate:')) return [r];
            const parti = r.split(/\s+/);
            if (parti[2]?.toLowerCase() !== 'udp' || parti[6] !== 'typ' || parti[7] !== 'host') return [];
            if (/^[a-z\d-]+\.local\.?$/i.test(parti[4])) {
                if (portatile) parti[4] = rete.ip;
            } else if (portatile ? parti[4] !== rete.ip : !stessaRete(parti[4], rete)) return [];
            candidati++;
            return [parti.slice(0,8).join(' ')];
        });
        // Il telefono può iniziare i controlli ICE verso l'indirizzo del portatile
        // anche se il browser non pubblica un candidato locale nella risposta.
        if (portatile && !candidati) throw Error('Indirizzo Wi-Fi del portatile non disponibile. Collegalo all’hotspot e genera un nuovo invito.');
        return righe.join('\r\n') + '\r\n';
    }
    async function scrivi(messaggio) {
        const dati = new Blob([JSON.stringify(messaggio)]).stream().pipeThrough(new CompressionStream('gzip'));
        const bytes = new Uint8Array(await new Response(dati).arrayBuffer());
        if (bytes.length > 1950) throw Error('Il QR è troppo grande. Disattiva le reti aggiuntive e riprova.');
        return firma + btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    }
    async function leggi(testo, tipo) {
        if (typeof testo !== 'string' || testo.length > 2700 || !/^MC1\.[A-Za-z0-9_-]+$/.test(testo)) throw Error('QR non riconosciuto.');
        const dati = Uint8Array.from(atob(testo.slice(firma.length).replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
        const lettore = new Blob([dati]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
        const pezzi = [];
        let dimensione = 0;
        for (;;) {
            const {done, value} = await lettore.read();
            if (done) break;
            dimensione += value.length;
            if (dimensione > 32768) { await lettore.cancel(); throw Error('QR troppo grande.'); }
            pezzi.push(value);
        }
        const m = JSON.parse(await new Blob(pezzi).text());
        if (m?.tipo !== tipo || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(m.id) ||
            !Number.isSafeInteger(m.fine) || typeof m.sdp !== 'string') throw Error('QR non valido per questo passaggio.');
        if (m.fine < Date.now() || m.fine > Date.now() + 11 * 60000) throw Error('Invito scaduto. Controlla gli orologi e genera un nuovo QR.');
        return m;
    }
    function disegna(canvas, testo) {
        const qr = qrcode(0, 'M'); qr.addData(testo); qr.make();
        const n = qr.getModuleCount(), scala = 5;
        canvas.width = canvas.height = (n + 8) * scala;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.fillStyle = 'black';
        for (let y=0; y<n; y++) for (let x=0; x<n; x++) if (qr.isDark(y,x)) ctx.fillRect((x+4)*scala,(y+4)*scala,scala,scala);
    }
    return {scrivi, leggi, sdpLocale, disegna};
})();
if (typeof module === 'object' && module.exports) module.exports = SegnaleHotspot;
