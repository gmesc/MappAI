/* 0139 — Timeline «Completa» e Mappa LIVE con la classe del progetto.
   Giacomo, 29/10: «allinea il comportamento del bottone Mappa LIVE al comportamento degli altri bottoni […] con la lettura automatica
   della classe e della materia in base al progetto […] in modo che tutti aprano lo stesso modale». Le sue scelte: classe in riga fissa,
   senza ripiego sulla classe attiva; materia solo mostrata; via «Mappa LIVE QR» sotto l'Indice; «A gruppi» nascosta con «Completa».
   I moduli girano nel loro contesto, con un DOM finto che conosce solo quello che serve: gli elementi messi nel body, e dentro il loro
   HTML gli `id` (un elemento finto per ciascuno). Gli assert guardano booleani, testi e numeri, mai gli elementi finti. */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const leggi = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const attendi = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); };

function domFinto() {
    const figli = [];
    function el(tag) {
        const e = {
            tag, id: '', className: '', style: {}, onclick: null, onchange: null, value: undefined, disabled: false, _html: '', _sub: {},
            classList: { add() { }, remove() { }, toggle() { }, contains() { return false; } },
            dataset: {},
            addEventListener() { }, removeEventListener() { },
            remove() { const i = figli.indexOf(e); if (i >= 0) figli.splice(i, 1); },
            appendChild() { }, setAttribute() { }, getAttribute() { return null; },
            querySelectorAll() { return []; },
            querySelector(sel) {
                const m = /^#([\w-]+)$/.exec(sel) || /^\.([\w-]+)$/.exec(sel);
                if (!m) return null;
                const re = sel[0] === '#' ? new RegExp('id="' + m[1] + '"') : new RegExp('class="[^"]*\\b' + m[1] + '\\b');
                if (!re.test(e._html)) return null;
                return e._sub[sel] || (e._sub[sel] = el('x'));
            }
        };
        Object.defineProperty(e, 'innerHTML', { get() { return e._html; }, set(v) { e._html = String(v); e._sub = {}; } });
        Object.defineProperty(e, 'textContent', {
            get() { return e._html; },
            set(v) { e._html = String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
        });
        return e;
    }
    const document = {
        createElement: el,
        getElementById(id) {
            for (const f of figli) { if (f.id === id) return f; const s = f.querySelector('#' + id); if (s) return s; }
            return null;
        },
        body: { appendChild(c) { figli.push(c); } },
        addEventListener() { }, removeEventListener() { }
    };
    return { document, figli };
}

const CLASSI = [
    { id: 'c1', name: '1A', students: [{ emojiKey: 'gatto', num: 1, name: 'Ada' }] },
    { id: 'c2', name: '2B', students: [{ emojiKey: 'cane', num: 1, name: 'Bea' }, { emojiKey: 'riccio', num: 2, name: 'Ciro' }] }
];

function contesto(o) {
    o = o || {};
    const { document, figli } = domFinto();
    const r = { avvii: [], live: [], toast: [], avvisi: [] };
    const w = {
        console: { log() { }, warn() { } },
        document,
        appState: Object.assign({ rootNodeLabel: 'Il Medioevo', db: { nodes: [{ id: 'r', level: 0, label: 'Il Medioevo' }], timelineAI: [], timelineEvents: [] } }, o.stato || {}),
        MappAIClasses: {
            list: () => CLASSI,
            activeId: () => o.attiva || '',
            getActive: () => CLASSI.find(c => c.id === o.attiva) || null
        },
        MappAIModal: { avviso(x) { r.avvisi.push(x); } },
        MappAITimelineCore: {
            buildPool: (a, b) => a.concat(b),
            buildQuestions: () => ({ questions: [{ q: 'Quando?' }], degraded: false })
        },
        electronAPI: {
            collabSessionInfo: () => Promise.resolve({ success: false }),
            collabSessionsList: () => Promise.resolve({ success: true, sessions: [] }),
            collabStartSession(p) { r.avvii.push(p); return Promise.resolve({ success: false, error: 'prova' }); }
        },
        showToast(m) { r.toast.push(m); },
        setTimeout, clearTimeout, setInterval: () => 1, clearInterval() { }
    };
    w.window = w;
    vm.runInNewContext(leggi('public/js/mappai-live-teacher.js'), w);
    /* la Timeline lancia col motore del quiz: qui un finto che risponde con la sessione */
    w.MappAILive.launchExternal = function (cls, act, q, timer, extra) {
        r.live.push({ cls: cls.name, extra });
        return Promise.resolve(o.liveKo ? null : { success: true, port: 8767 });
    };
    vm.runInNewContext(leggi('public/js/mappai-timeline-teacher.js'), w);
    vm.runInNewContext(leggi('public/js/mappai-collab-teacher.js'), w);
    return { w, r, document, figli };
}

/* ── Timeline ─────────────────────────────────────────────────────────────── */
function apriTimeline(T) {
    T.w.appState.db.timelineAI = [{ anno: 1291, evento: 'Patto federale' }, { anno: 1315, evento: 'Morgarten' }];
    T.w.MappAITimelineLive.openSetup();
    const ov = T.document.getElementById('tl-live-modal');
    assert.ok(!!ov, 'la finestra «Timeline live» è aperta');
    return ov;
}
function valori(ov, v) { Object.keys(v).forEach(k => { ov.querySelector('#' + k).value = v[k]; }); }
// 0134 (gate del 1/11): via 'tl-timer', il campo non c'è più
const OPZ = { 'tl-class': 'c2', 'tl-login': 'individual', 'tl-dir': 'mixed', 'tl-format': 'open', 'tl-hint': 'never', 'tl-tol': '2', 'tl-order': 'chrono', 'tl-qty': '8' };

test('0139: «Completa la timeline» › «Avvia sessione» chiude la finestra «Timeline live» quando la sessione parte', async () => {
    const T = contesto({ stato: { vaultClasse: '2B' } });
    const ov = apriTimeline(T);
    valori(ov, OPZ);
    ov.querySelector('#tl-go').onclick();
    await attendi();
    assert.equal(T.r.live.length, 1, 'una sessione avviata');
    assert.equal(T.document.getElementById('tl-live-modal') === null, true, 'la finestra non c\'è più');
});

test('0139: se l\'avvio di «Completa» non riesce, la finestra resta', async () => {
    const T = contesto({ stato: { vaultClasse: '2B' }, liveKo: true });
    const ov = apriTimeline(T);
    valori(ov, OPZ);
    ov.querySelector('#tl-go').onclick();
    await attendi();
    assert.equal(T.document.getElementById('tl-live-modal') !== null, true, 'la finestra resta aperta');
});

test('0139: con «Completa» (la modalità di partenza) l\'accesso «A gruppi» è nascosto, e un «group» arrivato lo stesso diventa «individual»', async () => {
    const T = contesto({ stato: { vaultClasse: '2B' } });
    const ov = apriTimeline(T);
    const gruppo = /<option value="group"[^>]*>/.exec(ov.innerHTML);
    assert.equal(!!gruppo, true, 'l\'opzione «A gruppi» resta nell\'HTML (serve a «Costruisci»)');
    assert.equal(/\shidden\b/.test(gruppo[0]), true, 'ma parte nascosta: ' + gruppo[0]);
    valori(ov, Object.assign({}, OPZ, { 'tl-login': 'group' }));
    ov.querySelector('#tl-go').onclick();
    await attendi();
    assert.equal(T.r.live[0].extra.loginMode, 'individual');
});

test('0139: la tendina «Classe» della Timeline parte sulla classe del progetto, non sulla classe attiva', () => {
    const T = contesto({ stato: { vaultClasse: '2B' }, attiva: 'c1' });
    const ov = apriTimeline(T);
    const sel = /<option value="(c\d)" selected>/.exec(ov.innerHTML);
    assert.equal(sel && sel[1], 'c2');
});

/* ── Mappa LIVE ───────────────────────────────────────────────────────────── */
async function apriMappaLive(T) {
    await T.w.openCollabHub();
    await attendi();
    const ov = T.document.getElementById('collab-hub-modal');
    assert.ok(!!ov, 'la finestra di Mappa LIVE è aperta');
    return ov;
}

test('0139: le funzioni dello 0116 sono visibili su MappAILive', () => {
    const T = contesto({ stato: { vaultClasse: '2B' } });
    assert.equal(typeof T.w.MappAILive.nomeClasseDelProgetto, 'function');
    assert.equal(typeof T.w.MappAILive.classeDelProgetto, 'function');
    assert.equal(typeof T.w.MappAILive.avvisoClasse, 'function');
    assert.equal(T.w.MappAILive.classeDelProgetto().name, '2B');
});

test('0139: Mappa LIVE mostra classe e materia del progetto e parte con la classe del progetto, anche se la classe attiva è un\'altra', async () => {
    const T = contesto({ stato: { vaultClasse: '2B', vaultMateria: 'Storia' }, attiva: 'c1' });
    const ov = await apriMappaLive(T);
    assert.equal(/id="cl-classe"[^>]*>[^<]*<b>[^<]*<\/b>\s*2B</.test(ov.innerHTML), true, 'la riga «Classe: 2B»');
    assert.equal(/id="cl-materia"[^>]*>[^<]*<b>[^<]*<\/b>\s*Storia</.test(ov.innerHTML), true, 'la riga «Materia: Storia»');
    assert.equal(/id="cl-start"[^>]*\sdisabled/.test(ov.innerHTML), false, '«Avvia sessione» acceso');
    ov.querySelector('#cl-login').value = 'individual';
    await ov.querySelector('#cl-start').onclick();
    assert.equal(T.r.avvii.length, 1, 'una richiesta di avvio');
    assert.equal(T.r.avvii[0].className, '2B');
    assert.deepEqual(T.r.avvii[0].roster.map(s => s.name), ['Bea', 'Ciro'], 'gli allievi della classe del progetto');
});

test('0139: la materia viene dalla cartella del progetto se index.yaml non la dice', async () => {
    const T = contesto({ stato: { activeVaultClassDir: '2B', activeVaultDiscDir: 'Geografia' } });
    const ov = await apriMappaLive(T);
    assert.equal(/id="cl-materia"[^>]*>[^<]*<b>[^<]*<\/b>\s*Geografia</.test(ov.innerHTML), true);
});

test('0139: Mappa LIVE da un progetto senza classe parte solo a gruppi (Giacomo, 29/10), senza ripiegare sulla classe attiva', async () => {
    const T = contesto({ stato: {}, attiva: 'c1' });
    const ov = await apriMappaLive(T);
    assert.equal(ov.innerHTML.includes('Classe non assegnata, accesso solo a gruppi.'), true, 'la riga dice come si entra, col punto');
    assert.equal(ov.innerHTML.includes('Il Medioevo'), false, 'niente riga «Mappa:» col nome del progetto (Giacomo, 29/10)');
    assert.equal(/<label[^>]*>Accesso<\/label>/.test(ov.innerHTML), true, 'il titoletto è «Accesso»');
    assert.equal(/id="cl-noclasse"/.test(ov.innerHTML), false, 'nessun riquadro giallo');
    assert.equal(ov.innerHTML.includes('Questo progetto non ha una classe'), false);
    assert.equal(ov.innerHTML.includes('value="individual"'), false, 'niente «Individuale»: non c\'è una classe col roster');
    assert.equal(/id="cl-start"[^>]*\sdisabled/.test(ov.innerHTML), false, '«Avvia sessione» acceso');
    ov.querySelector('#cl-login').value = 'individual';   // anche se arrivasse, si parte a gruppi
    await ov.querySelector('#cl-start').onclick();
    assert.equal(T.r.avvii.length, 1, 'una richiesta di avvio');
    assert.equal(T.r.avvii[0].loginMode, 'group');
    assert.equal(T.r.avvii[0].className, '', 'nessuna classe: la sessione va in «Senza classe», non nella classe attiva');
    assert.deepEqual(T.r.avvii[0].roster, []);
});

test('0139: Mappa LIVE da un progetto di una classe che MappAI non ha parte solo a gruppi, col nome della classe del progetto', async () => {
    const T = contesto({ stato: { vaultClasse: '3C' }, attiva: 'c1' });
    const ov = await apriMappaLive(T);
    assert.equal(ov.innerHTML.includes('3C'), true, 'il riquadro nomina la classe del progetto');
    assert.equal(ov.innerHTML.includes('value="individual"'), false);
    await ov.querySelector('#cl-start').onclick();
    assert.equal(T.r.avvii.length, 1);
    assert.equal(T.r.avvii[0].loginMode, 'group');
    assert.equal(T.r.avvii[0].className, '3C');
});

test('0139: via il bottone «Mappa LIVE QR» sotto l\'Indice e la sua funzione', () => {
    const html = leggi('public/index.html');
    assert.equal(html.includes('openCollabQrProjection'), false, 'index.html non lo chiama più');
    assert.equal(html.includes('data-i18n="ui_collab_start_qr"'), false, 'il bottone non c\'è più');
    const T = contesto({ stato: { vaultClasse: '2B' } });
    assert.equal(typeof T.w.openCollabQrProjection, 'undefined');
    assert.equal(typeof T.w.openCollabHub, 'function', 'gli altri bottoni aprono ancora la finestra');
});

test('0139: via la voce «MappAI Live» dal menu del bottone giallo (Azioni Rapide); la finestra resta raggiungibile dalla sidebar', () => {
    const html = leggi('public/index.html');
    const i = html.indexOf('id="floating-actions-menu"');
    const menu = html.slice(i, html.indexOf('</div>', i));
    assert.equal(menu.includes('openLiveHub'), false, 'il menu non apre più l\'hub');
    assert.equal(menu.includes('data-i18n="ui_live_hub"'), false, 'la voce non c\'è più');
    assert.equal(menu.includes('openStudyMaterialsModal'), true, 'le altre voci restano');
    const T = contesto({ stato: { vaultClasse: '2B' } });
    assert.equal(typeof T.w.openLiveHub, 'function', 'la funzione resta');
});
