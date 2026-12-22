'use strict';
const { BlockList, isIP, SocketAddress } = require('node:net');
const { networkInterfaces } = require('node:os');

const retiPrivate = new BlockList();
for (const [ip, prefisso] of [['10.0.0.0',8], ['172.16.0.0',12], ['192.168.0.0',16], ['169.254.0.0',16],
    ['127.0.0.0',8], ['fc00::',7], ['::1',128]]) {
    retiPrivate.addSubnet(ip, prefisso, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

function interfacciaLocale(config, interfacce = networkInterfaces()) {
    const locali = Object.values(interfacce).flat().filter(n => n?.cidr && retiPrivate.check(n.address, n.family.toLowerCase()));
    const indirizzo = config.bind || (isIP(config.host) ? config.host : null);
    let rete;
    if (indirizzo) rete = locali.find(n => n.address === indirizzo);
    else {
        const esterne = locali.filter(n => !n.internal);
        const ipv4 = esterne.filter(n => n.family === 'IPv4');
        const scelte = ipv4.length ? ipv4 : esterne;
        if (scelte.length === 1) rete = scelte[0];
    }
    if (!rete) throw Error('Indica in «bind» l’indirizzo IP privato del portatile sul Wi-Fi dell’aula.');
    const famiglia = rete.family.toLowerCase();
    const sottorete = new BlockList();
    sottorete.addSubnet(rete.address, Number(rete.cidr.split('/')[1]), famiglia);
    return { indirizzo: rete.address, accetta: ip => sottorete.check(ip, famiglia) && retiPrivate.check(ip, famiglia) };
}

// Ogni peer conosce già l’IP dell’altro dalla connessione HTTPS. Usa soltanto
// le porte ICE del dispositivo su quell’indirizzo, anche se il browser offre
// altre interfacce (VPN, cellulare) o maschera l’indirizzo con mDNS.
function descrizioneSulCollegamento(sdp, ip) {
    let candidati = 0;
    const righe = sdp.split(/\r?\n/).filter(r => r.length > 0).flatMap(r => {
        if (!r.startsWith('a=candidate:')) return [r];
        const parti = r.split(/\s+/);
        if (parti[6] !== 'typ' || parti[7] !== 'host') return [];
        const host = parti[4];
        if (!/^[\w-]+\.local\.?$/i.test(host)) {
            if (!isIP(host) || isIP(host) !== isIP(ip)) return [];
            const canonico = new SocketAddress({family: isIP(host) === 4 ? 'ipv4' : 'ipv6', address: host}).address;
            if (canonico !== ip) return [];
        }
        parti[4] = ip;
        candidati++;
        return [parti.join(' ')];
    });
    return candidati ? righe.join('\r\n') + '\r\n' : null;
}

function retiHotspot() {
    return Object.entries(networkInterfaces()).flatMap(([nome, reti]) =>
        (reti || []).filter(n => !n.internal && n.family === 'IPv4' && n.cidr && retiPrivate.check(n.address))
            .map(n => ({nome, ip:n.address, prefisso:Number(n.cidr.split('/')[1])})));
}
module.exports = { interfacciaLocale, descrizioneSulCollegamento, retiHotspot };
