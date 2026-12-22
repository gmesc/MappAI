/* Le destinazioni usate dalla guida sono anche quelle ammesse dalla finestra Electron. */
(() => {
    'use strict';
    const link = Object.freeze({
        mac: 'https://releases.reincubate.com/camo-macos-latest.zip',
        windows: 'https://apps.microsoft.com/detail/9pgm3qb3pdrd',
        iphone: 'https://apps.apple.com/app/apple-store/id1514199064?ct=ri-site&mt=8&pt=2183414',
        android: 'https://play.google.com/store/apps/details?id=com.reincubate.camo',
        wifi: 'x-apple.systempreferences:com.apple.wifi-settings-extension',
        apple: 'https://support.apple.com/it-it/102546',
        microsoft: 'https://support.microsoft.com/it-it/windows/apps/phonelink/use-your-mobile-device-s-camera',
        pixel: 'https://support.google.com/pixelcamera/answer/14274129?hl=it',
        camo: 'https://camo.com/support/camo/camo-getting-started'
    });
    if (typeof module === 'object' && module.exports) {
        module.exports = link;
        return;
    }

    const $ = id => document.getElementById(id);
    const dialogo = $('guida-smartphone'), computer = $('guida-computer'), telefono = $('guida-telefono');
    const piattaforma = navigator.userAgentData?.platform || navigator.platform;
    const mac = /mac/i.test(piattaforma);
    computer.value = mac ? 'mac' : /win/i.test(piattaforma) ? 'windows' : 'altro';
    for (const a of dialogo.querySelectorAll('a[data-link]')) {
        a.href = link[a.dataset.link];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
    }

    const titoli = {
        rete: 'Collega il computer', offline: 'Prepara il telefono per l’uso offline',
        invito: 'Inquadra l’invito', conferma: 'Mostra il QR del telefono', video: 'Connessione alla fotocamera'
    };
    let manuale = false;
    function scelta() { return { computer: computer.value, telefono: telefono.value }; }
    function istruzioni() {
        const apple = computer.value === 'mac' && telefono.value === 'iphone';
        const instant = apple && !manuale;
        $('guida-instant').hidden = !instant;
        $('guida-manuale').hidden = instant;
        $('guida-cambia').hidden = !apple;
        $('guida-cambia').textContent = instant ? 'Usa la procedura manuale' : 'Usa Instant Hotspot';
        $('guida-wifi').hidden = !mac || computer.value !== 'mac';
        $('guida-attiva-telefono').textContent = telefono.value === 'iphone'
            ? 'Sull’iPhone apri Impostazioni → Hotspot personale e attiva «Consenti agli altri di accedere».'
            : 'Su Android apri le impostazioni rapide, tieni premuto «Hotspot» e attiva l’hotspot Wi-Fi.';
        $('guida-continuity').hidden = !apple;
        $('guida-lan').hidden = $('strumenti-web').hidden;
        $('guida-windows').hidden = computer.value !== 'windows' || telefono.value !== 'android';
        $('guida-usb').hidden = telefono.value !== 'android';
        $('guida-camo').open = $('guida-usb').open = $('guida-alternative').open = false;
        for (const a of dialogo.querySelectorAll('.guida-download a')) {
            a.hidden = a.dataset.link !== computer.value && a.dataset.link !== telefono.value;
        }
        $('guida-passaggi').hidden = !telefono.value;
        $('guida-quando').hidden = $('abbina-hotspot').hidden = !telefono.value;
        $('abbina-hotspot').textContent = 'Abbina via hotspot';
        $('titolo-guida').textContent = telefono.value ? titoli.rete : 'Quali dispositivi usi?';
        $('guida-alternative').querySelector('summary').textContent = apple
            ? 'Fotocamera Continuity e altre alternative' : 'Altri modi per usare il telefono';
        $('connessione-hotspot').hidden = true;
        $('stato-hotspot').textContent = '';
    }
    async function ricorda() {
        manuale = false;
        istruzioni();
        if (!telefono.value) {
            $('guida-memoria').textContent = 'Scegli il telefono per aggiornare la preferenza.';
            return;
        }
        const dati = scelta();
        let ok = false;
        try { ok = await window.scannerQuiz.salvaDispositivi(dati); } catch { /* Il quiz resta utilizzabile. */ }
        if (computer.value === dati.computer && telefono.value === dati.telefono)
            $('guida-memoria').textContent = ok ? 'Scelta salvata su questo computer.' : 'Scelta valida solo per questa finestra.';
    }
    computer.onchange = telefono.onchange = ricorda;
    $('guida-cambia').onclick = () => { manuale = !manuale; istruzioni(); };

    function mostra(fase) {
        const numero = {rete:1, offline:1, invito:2, conferma:3, video:4}[fase];
        $('guida-numero').textContent = fase === 'offline' ? 'Prima della lezione · Facoltativo' : 'Passo ' + numero + ' di 4';
        $('titolo-guida').textContent = titoli[fase];
        $('guida-progressi').hidden = fase === 'offline';
        [...$('guida-progressi').children].forEach((li,i) => {
            if (i === numero - 1) li.setAttribute('aria-current','step');
            else li.removeAttribute('aria-current');
            li.classList.toggle('fatto', i < numero - 1);
        });
        $('guida-rete').hidden = fase !== 'rete';
        $('guida-codice').hidden = fase !== 'offline' && fase !== 'invito';
        $('guida-offline').hidden = $('guida-pronto').hidden = fase !== 'offline';
        $('guida-invito').hidden = $('guida-ho-qr').hidden = fase !== 'invito';
        $('guida-conferma').hidden = $('leggi-hotspot').hidden = fase !== 'conferma';
        $('opzioni-webcam').hidden = $('guida-lettura').hidden = false;
        $('leggi-hotspot').disabled = false;
        $('torna-hotspot').hidden = fase === 'rete' || fase === 'video';
        $('guida-quando').hidden = $('abbina-hotspot').hidden = true;
        $('stato-hotspot').textContent = '';
        if (fase === 'rete') istruzioni();
        dialogo.scrollTop = 0;
        $('guida-corpo').scrollTop = 0;
        if (dialogo.open) $('titolo-guida').focus();
    }

    function sistema() {
        dialogo.close();
        $('sorgente').value = 'camera';
        $('sorgente').dispatchEvent(new Event('change'));
        $('camere').focus();
    }
    $('guida-sistema').onclick = sistema;
    $('guida-mostra-qr').onclick = () => { sistema(); $('abbina-web').click(); };

    window.guidaTelefono = {
        mostra, scelta,
        configura(dati, provaBrowser) {
            if (dati) {
                computer.value = dati.computer;
                telefono.value = dati.telefono;
                $('guida-memoria').textContent = 'Scelta salvata su questo computer.';
            }
            $('guida-alternative').hidden = provaBrowser;
        },
        apri() {
            manuale = false;
            mostra('rete');
            dialogo.showModal();
            if (telefono.value) $('titolo-guida').focus();
        }
    };
})();
