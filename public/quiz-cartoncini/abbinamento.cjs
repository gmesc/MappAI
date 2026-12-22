'use strict';
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID, X509Certificate } = require('node:crypto');
const { isIP } = require('node:net');
const { interfacciaLocale, descrizioneSulCollegamento } = require('./rete-locale.cjs');

// Il banco automatico usa localhost. Sulla LAN il nome del Mac deve essere
// coperto da un certificato già attendibile sul dispositivo del docente.
function configurazione(env = process.env, file) {
    if (env.MAPPAI_QR_TLS_CERT && env.MAPPAI_QR_TLS_KEY && env.MAPPAI_QR_HOST) {
        return { host: env.MAPPAI_QR_HOST, bind: env.MAPPAI_QR_BIND, port: env.MAPPAI_QR_PORT,
            cert: env.MAPPAI_QR_TLS_CERT, key: env.MAPPAI_QR_TLS_KEY };
    }
    if (env.MAPPAI_QR_LOOPBACK === '1') return { host: '127.0.0.1', bind: '127.0.0.1' };
    if (file) {
        try {
            const {host, bind, port, cert, key} = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (typeof host !== 'string' || !cert || !key) throw Error();
            return {host, bind, port, cert: path.resolve(path.dirname(file), cert), key: path.resolve(path.dirname(file), key)};
        } catch (e) {
            if (e.code !== 'ENOENT') throw Error('Controlla il formato di quiz-cartoncini-lan.json e i campi host, cert e key.');
        }
    }
    return null;
}

async function apriAbbinamento(config, ricevi) {
    if (!config) throw Error('Serve HTTPS locale con un certificato attendibile sul telefono.');
    const id = randomUUID(), token = randomBytes(32).toString('base64url');
    const scadenza = Date.now() + 15 * 60_000;
    const pagine = new Map([
        ['/', ['telefono.html','text/html']], ['/telefono.js',['telefono.js','text/javascript']],
        ['/rtc.js',['rtc.js','text/javascript']], ['/telefono.css',['telefono.css','text/css']],
        ['/ui.css',['../css/mappai-ui.css','text/css']],
        ['/Atkinson-Regular.ttf',['../fonts/Atkinson-Regular.ttf','font/ttf']],
        ['/Atkinson-Bold.ttf',['../fonts/Atkinson-Bold.ttf','font/ttf']]
    ]);
    const rete = interfacciaLocale(config);
    const hostIP = isIP(config.host);
    if (hostIP && config.host !== rete.indirizzo)
        throw Error('Un IP indicato in «host» deve corrispondere all’interfaccia locale di ascolto.');
    if (!hostIP && !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(config.host))
        throw Error('Indica in «host» il nome DNS del portatile.');
    if (!config.cert && (config.host !== '127.0.0.1' || rete.indirizzo !== '127.0.0.1'))
        throw Error('L’abbinamento sulla rete dell’aula richiede HTTPS.');
    const port = config.cert ? Number(config.port ?? 8443) : 0;
    if (config.cert && (!Number.isInteger(port) || port < 1 || port > 65535))
        throw Error('Scegli una porta TCP tra 1 e 65535.');
    let tls;
    if (config.cert) {
        tls = {cert: fs.readFileSync(config.cert), key: fs.readFileSync(config.key)};
        const certificato = new X509Certificate(tls.cert);
        const valido = hostIP ? certificato.checkIP(config.host) : certificato.checkHost(config.host, {subject:'never'});
        if (!valido) throw Error('Il certificato HTTPS deve coprire il nome indicato in «host».');
        if (Date.now() < Date.parse(certificato.validFrom) || Date.now() >= Date.parse(certificato.validTo))
            throw Error('Verifica la data del portatile e la validità del certificato HTTPS.');
    }
    let origine, usato = false, attesa, timer;
    function rispondi(sdp) {
        if (!attesa) return;
        clearTimeout(timer);
        const risposta = sdp && descrizioneSulCollegamento(sdp, rete.indirizzo);
        attesa.writeHead(risposta ? 200 : sdp ? 422 : 410, {'Content-Type':'application/sdp'});
        attesa.end(risposta || '');
        attesa = null;
    }
    function gestisci(req, res) {
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Permissions-Policy','camera=(self), microphone=(), geolocation=()');
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
        const fine = status => { res.writeHead(status); res.end(); };
        if (!origine || !rete.accetta(req.socket.remoteAddress) || req.headers.host !== new URL(origine).host) return fine(403);
        const pagina = pagine.get(req.url);
        if (req.method === 'GET' && pagina) {
            res.setHeader('Content-Type', pagina[1] + '; charset=utf-8');
            const file = fs.createReadStream(path.join(__dirname,pagina[0]));
            file.on('error', () => res.destroy()); file.pipe(res); return;
        }
        if (req.url !== '/abbina' || req.method !== 'POST') return fine(404);
        if (req.headers.origin !== origine || req.headers.authorization !== 'Bearer ' + token) return fine(403);
        if (usato || Date.now() >= scadenza) return fine(410);
        if (req.headers['content-type'] !== 'application/sdp') return fine(415);
        let bytes = 0;
        const pezzi = [];
        req.on('data', b => {
            bytes += b.length;
            if (bytes <= 64 * 1024) pezzi.push(b);
            else if (!res.writableEnded) fine(413);
        });
        req.on('end', () => {
            if (res.writableEnded) return;
            if (usato || Date.now() >= scadenza) return fine(410);
            const sdp = Buffer.concat(pezzi).toString();
            if (!sdp.startsWith('v=0') || !/^m=video /m.test(sdp) || /^m=audio /m.test(sdp)) return fine(400);
            const offerta = descrizioneSulCollegamento(sdp, req.socket.remoteAddress);
            if (!offerta) return fine(422);
            usato = true; attesa = res;
            timer = setTimeout(() => rispondi(null), 20000);
            ricevi({ id, sdp: offerta });
        });
    }
    const server = tls ? https.createServer(tls, gestisci) : http.createServer(gestisci);
    server.requestTimeout = 20000;
    await new Promise((ok, no) => {
        server.once('error', no);
        server.listen(port, rete.indirizzo, () => { server.off('error', no); ok(); });
    });
    const host = config.host.includes(':') ? '[' + config.host + ']' : config.host;
    origine = new URL((tls ? 'https://' : 'http://') + host + ':' + server.address().port).origin;
    return { id, url: origine + '/#' + token, rispondi,
        chiudi() { rispondi(null); server.close(); server.closeAllConnections(); } };
}
module.exports = { configurazione, apriAbbinamento };
