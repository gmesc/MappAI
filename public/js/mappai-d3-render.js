// ==========================================
// D3 RENDER — estratto da app.js
// ==========================================
// Rendering D3: initD3Visualization, renderGraph, tick, drag, layout forces,
// lenti, filtri + stato condiviso (let simulation/svg/g/link/node/zoom,
// colorScale, linkingState, ...) letto a runtime da UI, moduli e contextual-ai.
// Il monkey-patch di renderGraph (updateStudyStats + StorageManager.saveCurrentProject)
// DEVE stare qui in coda: al load-time legge il binding renderGraph appena definito.
/* ==========================================
   D3MAP.JS - Rendering D3.js
   ========================================== */

let simulation, svg, g, link, node, zoom;
/* DUE scale, non una (16/8). Fino a ieri le linking words erano il testo dei
   nodi × 0.765: chi voleva le parole sugli archi più grandi si portava dietro
   anche i nomi dei nodi. Sono due leve perché sono due letture — il nome si
   riconosce, la parola-legame si legge. Si ricordano fra una sessione e
   l'altra: una taratura del testo che si azzera a ogni apertura non serve a
   chi l'ha alzata perché ne ha bisogno. */
let globalFontScale = 1.0;
let relFontScale = 1.0;
try {
    const _fn = parseFloat(localStorage.getItem('mappai_map_fs_node'));
    const _fr = parseFloat(localStorage.getItem('mappai_map_fs_rel'));
    if (_fn >= 0.5 && _fn <= 2.5) globalFontScale = _fn;
    if (_fr >= 0.5 && _fr <= 2.5) relFontScale = _fr;
} catch (e) { /* default 1.0 */ }
let attractionEnabled = true;
let isPinned = true;

const colorScale = {
    0: "#0f172a",
    1: "#ef4444",
    2: "#f59e0b",
    3: "#10b981",
    4: "#0ea5e9",
    5: "#6366f1",
    6: "#d946ef",
    7: "#8b5cf6"
};

const radiusScale = { 0: 45, 1: 30, 2: 20, 3: 15, 4: 10, 5: 7 };

function getNodeRadius(d) {
    const maxDeg = Math.max(...appState.db.nodes.map(n => n.degree || 0), 1);
    const degRatio = (d.degree || 0) / maxDeg;

    if (appState.extractionMode !== 'mindmap') {
        // KG: L0 fisso, L1 e L2+ scalano con il degree
        if (d.level === 0) return 45;
        if (d.level === 1) return 28 + degRatio * 22;   // 28–50 px
        return 12 + degRatio * 18;                       // 12–30 px
    }
    // MM: base dal livello + bonus proporzionale al degree (max +50% del base)
    const base = radiusScale[Number.isFinite(d.level) ? Math.min(d.level, 5) : 1] || 15;
    return base + degRatio * (base * 0.5);
}

let forceDistMult = 1, forceChargeMult = 1;
/* Le linking words sul canvas hanno TRE stati come nelle viste di studio
   (16/8): niente · brevi · intere. Prima era un interruttore e il bottone
   TESTO poteva solo spegnerle, mentre nella vista studio le stesse parole si
   potevano accorciare: un ciclo solo per la stessa cosa, ovunque. */
let relLabelMode = 'full';
try {
    const _m = localStorage.getItem('mappai_map_rel_labels');
    if (_m === 'off' || _m === 'short' || _m === 'full') relLabelMode = _m;
} catch (e) { /* default: intere */ }
let linkingState = { active: false, sourceNode: null };

/* La stessa scheda si apre sulla mappa libera e in Studio, anche in
   lettura sola. Le coordinate di disegno non determinano il verso. */
window.MappAISpiegazioni = (function () {
    function testo(l) {
        if (!l || l.isBridge || typeof l.explanation !== 'string' || !l.explanation.trim()) return '';
        try { if (localStorage.getItem('mappai_spiegazioni_legami') === '0') return ''; } catch (_) { /* default */ }
        return l.explanation;
    }
    function titolo() {
        return window.t ? window.t('de_expl','Spiegazione del legame') : 'Spiegazione del legame';
    }
    function scheda(l, nodi) {
        const perche = testo(l);
        if (!perche) return null;
        const ref = l.ref || l;
        function nome(v) {
            if (v && typeof v === 'object') return v.label || nome(v.id);
            const n = nodi?.get ? nodi.get(v) : nodi?.find(n => n.id === v);
            return n?.label || String(v ?? '');
        }
        const frase = [nome(ref.source),ref.rel,nome(ref.target)].filter(Boolean).join(' → ');
        return {
            titolo: titolo(), icona:'message-square-text', taglia:'m', invio:false,
            sezioni: [{id:'frase',testo:frase,accento:true},{id:'spiegazione',testo:perche}],
            azioni:[],
            suApertura(box) {
                box.setAttribute('data-spiegazione-legame','');
                for (const p of box.querySelectorAll('.mm-testo')) {
                    p.style.whiteSpace='pre-wrap';
                    p.style.overflowWrap='anywhere';
                }
            }
        };
    }
    function apri(ev,l,nodi) {
        const s = scheda(l,nodi);
        if (!s || !window.MappAIModal) return;
        ev.preventDefault();
        ev.stopPropagation();
        return window.MappAIModal.open(s);
    }
    function pulsante(gruppo,l,nodi) {
        const s = scheda(l,nodi);
        if (!s || !window.MappAIModal) return null;
        const mostra = ev => apri(ev,l,nodi);
        const etichetta = s.titolo + ' · ' + s.sezioni[0].testo;
        const b = gruppo.append('g').attr('class','spiegazione-legame')
            .attr('role','button').attr('tabindex',0).attr('aria-label',etichetta)
            .attr('aria-haspopup','dialog').style('cursor','pointer')
            .on('click',mostra).on('keydown',ev=>{
                if (ev.key==='Enter' || ev.key===' ') return mostra(ev);
            }).on('touchstart',ev=>ev.stopPropagation());
        b.append('title').text(etichetta);
        b.append('circle').attr('r',22).attr('fill','transparent').attr('pointer-events','all');
        const fondo = b.append('circle').attr('r',9).attr('fill','#4338ca').attr('stroke','#fff').attr('stroke-width',1.5);
        b.on('focus',()=>fondo.attr('stroke','#0f172a').attr('stroke-width',2.5))
            .on('blur',()=>fondo.attr('stroke','#fff').attr('stroke-width',1.5));
        const icone = window.lucide;
        if (icone?.MessageSquareText && icone.createElement) {
            b.node().appendChild(icone.createElement(icone.MessageSquareText,
                {x:-6,y:-6,width:12,height:12,stroke:'#ffffff','stroke-width':2.25,'aria-hidden':'true'}));
        } else b.append('text').attr('text-anchor','middle').attr('fill','#fff').attr('y',3).attr('font-size',12).text('i');
        return b;
    }
    // Studio e Focus si sovrappongono alla mappa. Solo i comandi della
    // superficie attiva entrano nell'ordine di Tab e nella lettura vocale.
    function primoPiano() {
        const attiva = document.getElementById('sv-focus-svg') || document.getElementById('studio-svg') ||
            document.getElementById('map-svg');
        for (const b of document.querySelectorAll('.spiegazione-legame')) {
            const visibile = b.ownerSVGElement === attiva;
            b.setAttribute('tabindex',visibile ? '0' : '-1');
            if (visibile) b.removeAttribute('aria-hidden');
            else b.setAttribute('aria-hidden','true');
        }
    }
    // Scarto al centro della curva, in coordinate del foglio. Solo i legami
    // spiegati devono lasciare spazio anche al bersaglio del tocco. Geometria
    // di disegno temporanea, senza spostare i nodi o cambiare il grafo.
    function curvatura(l,nodi,raggio) {
        if (!testo(l)) return 0;
        const a=l.source,b=l.target;
        const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
        if (!len || !Number.isFinite(len)) return 0;
        const ux=dx/len,uy=dy/len,inizio=raggio(a),tratto=len-inizio-raggio(b);
        if (tratto<=0) return 0;
        const ostacoli=[];
        for (const n of nodi) {
            if (n===a || n===b) continue;
            const x=n.x-a.x,y=n.y-a.y;
            const t=(x*ux+y*uy-inizio)/tratto, lato=y*ux-x*uy;
            if (!(t>0 && t<1) || Math.abs(lato)>280) continue;
            // 4t(1-t) vale uno al centro e zero alle estremità della Bézier.
            const peso=4*t*(1-t);
            const spazio=raggio(n)+(Math.abs(t-0.5)*tratto<52 ? 34 : 10);
            ostacoli.push({lato,peso,spazio});
        }
        if (!ostacoli.length) return 0;
        const libero=h=>ostacoli.every(o=>Math.abs(o.lato-h*o.peso)>=o.spazio);
        if (libero(l.bidirectional ? 20 : 0)) return 0;
        // A parità di spazio preferire il lato sotto l'etichetta.
        const verso=dx<0 ? -1 : 1;
        for (const h of [68,96,128,164]) {
            if (libero(h*verso)) return h*verso;
            if (libero(-h*verso)) return -h*verso;
        }
        return 0;
    }
    return {testo,titolo,scheda,apri,pulsante,primoPiano,curvatura};
})();

function initD3Visualization() {
    // Normalizza le label dei nodi in-place: rimuove decorazioni markdown
    // (+, **, virgolette, troncamenti) iniettate da alcuni modelli. Idempotente:
    // sistema sia la visualizzazione sia l'export vault (che legge appState.db.nodes).
    if (appState.db && Array.isArray(appState.db.nodes)) {
        appState.db.nodes.forEach(n => {
            if (n.label) {
                const cleaned = cleanLabel(n.label);
                if (cleaned) n.label = cleaned;
            }
        });
    }

    const container = document.getElementById("d3-container");
    container.innerHTML = "";

    let width = container.clientWidth || window.innerWidth * 0.75;
    let height = container.clientHeight || window.innerHeight;

    svg = d3.select("#d3-container")
        .append("svg")
        .attr("id", "map-svg")
        .attr("width", "100%")
        .attr("height", "100%")
        .attr("viewBox", [-width / 2, -height / 2, width, height])
        .on("click", handleBackgroundClick)
        .on("contextmenu", (e) => window.showContextMenu(e, 'bg', null))
        .on("touchstart", (e) => handleTouchStart(e, 'bg', null))
        .on("touchend", handleTouchEnd)
        .on("touchmove", handleTouchMove);

    const defs = svg.append("defs");
    // Marker arrowhead default (grigio)
    defs.append("marker")
        .attr("id", "arrowhead").attr("viewBox", "0 -5 10 10").attr("refX", 10).attr("refY", 0)
        .attr("markerWidth", 6).attr("markerHeight", 6).attr("orient", "auto")
        .append("path").attr("d", "M0,-5L10,0L0,5").attr("fill", "#94a3b8");
    // Marker arrowhead invertito default (per link bidirezionali — marker-start)
    defs.append("marker")
        .attr("id", "arrowhead-rev").attr("viewBox", "0 -5 10 10").attr("refX", 10).attr("refY", 0)
        .attr("markerWidth", 6).attr("markerHeight", 6).attr("orient", "auto-start-reverse")
        .append("path").attr("d", "M0,-5L10,0L0,5").attr("fill", "#94a3b8");
    // Un marker per ogni famiglia di relazione (usato dalla lente)
    if (typeof EDGE_FAMILIES === 'object') {
        Object.entries(EDGE_FAMILIES).forEach(([key, fam]) => {
            defs.append("marker")
                .attr("id", `arrowhead-${key}`).attr("viewBox", "0 -5 10 10")
                .attr("refX", 10).attr("refY", 0).attr("markerWidth", 6).attr("markerHeight", 6).attr("orient", "auto")
                .append("path").attr("d", "M0,-5L10,0L0,5").attr("fill", fam.color);
            // Versione invertita per marker-start (link bidirezionali colorati)
            defs.append("marker")
                .attr("id", `arrowhead-rev-${key}`).attr("viewBox", "0 -5 10 10")
                .attr("refX", 10).attr("refY", 0).attr("markerWidth", 6).attr("markerHeight", 6)
                .attr("orient", "auto-start-reverse")
                .append("path").attr("d", "M0,-5L10,0L0,5").attr("fill", fam.color);
        });
    }

    g = svg.append("g");

    zoom = d3.zoom()
        .scaleExtent([0.1, 5])
        .on("zoom", (event) => {
            g.attr("transform", event.transform);
            // Raddoppiato lo spessore dell'outline bianca dei testi (richiesta utente)
            const k = event.transform.k;
            const strokeW = Math.max(1.2, (2.4 / k));
            g.selectAll(".node-text").style("stroke-width", strokeW + "px");
            if (window.applyDeepNodeDim) window.applyDeepNodeDim(k);
        });
    svg.call(zoom);

    /* Riparazione del TRONCO (16/8), prima di disegnare. Le mappe generate
       finora hanno gli archi ROOT→L1 marcati come cross-link (difetto di
       `markMmCrossLinks`, corretto lo stesso giorno) e quel flag è un DATO già
       scritto nei `links.json`: col filtro «solo gerarchia» il root restava
       isolato. Qui, che è l'unico istante attraversato da tutte le strade di
       caricamento, si rimette a posto — poi l'autosave lo scrive. */
    if (window.repairRootHierarchy && appState.extractionMode !== 'kg') {
        const n = window.repairRootHierarchy(appState.db.nodes, appState.db.links);
        if (n) console.log('[Tronco] ' + n + ' archi ROOT→L1 erano marcati cross-link: corretti.');
    }

    window.updateDegreeStats();
    renderGraph();
    /* Rientro nella vista studio (12/8). QUI e non nei cinque punti che
       caricano una mappa: quelli normalizzano `layoutMode` a 'default' apposta
       — al momento del load l'overlay non esiste e il ciclo ripartirebbe
       desincronizzato — e il ricordo vive altrove (localStorage). Questo è
       l'unico istante in cui il canvas è pronto, e ci passano tutte le strade:
       progetto salvato, vault, JSON, mappa appena generata. No-op se la vista
       era stata lasciata col bottone LAYOUT. */
    if (window.MappAIStudioView && window.MappAIStudioView.riprendi) {
        try { window.MappAIStudioView.riprendi(); } catch (e) { console.warn('[StudioView] rientro:', e); }
    }
    // il bottone TESTO parte dallo stato vero (il modo si ricorda fra sessioni)
    window.aggiornaBottoneTesto();
    // 006: collassa i rami di default al primo render della mappa (no-op se
    // kill-switch mappai_tree_expanded_default o già collassato per questa mappa)
    if (window.collapseAllTree) window.collapseAllTree();
    window.renderTreeView();

    if (isPinned && simulation && !simulation.alpha()) {
        setTimeout(() => window.applyPinning(true), 1500);
    }
}

function renderGraph() {
    if (!g) return; // SVG non ancora inizializzato (es. Phase4 che gira prima di initD3Visualization)
    if (window.renderStudySets) window.renderStudySets();
    const nodes = appState.db.nodes;
    // Guard: scarta i link orfani (endpoint senza nodo corrispondente). Un solo link
    // rotto fa lanciare d3-force ("node not found: <id>") e svuota TUTTO il canvas.
    // Mutiamo in-place così la corruzione non viene salvata nel vault.
    if (Array.isArray(appState.db.links)) {
        const _nodeIds = new Set(nodes.map(n => n.id));
        const _eid = x => (x && typeof x === 'object') ? x.id : x;
        const _before = appState.db.links.length;
        appState.db.links = appState.db.links.filter(l => _nodeIds.has(_eid(l.source)) && _nodeIds.has(_eid(l.target)));
        const _dropped = _before - appState.db.links.length;
        if (_dropped > 0) console.warn(`[MappAI] Scartati ${_dropped} link orfani (endpoint mancante) prima del render D3.`);
    }
    const links = appState.db.links;

    // 1. Identify existing group IDs to avoid collisions
    const usedGroups = new Set();
    nodes.forEach(n => {
        if (n.group !== undefined && n.group !== null) usedGroups.add(n.group);
    });

    // 2. Assign unique, persistent group IDs to Level 1 nodes (Macroareas)
    let nextGroup = 1;
    nodes.filter(n => n.level === 1).forEach(n => {
        if (n.group === undefined || n.group === null) {
            while (usedGroups.has(nextGroup)) nextGroup++;
            n.group = nextGroup;
            usedGroups.add(nextGroup);
        }
    });

    function getParentGroup(nodeId) {
        const isKG = appState.extractionMode === 'kg';

        if (isKG) {
            // KG: cerca qualsiasi Hub L1 collegato (in qualsiasi direzione, BFS)
            const visited = new Set();
            const queue = [nodeId];
            visited.add(nodeId);
            while (queue.length > 0) {
                const cur = queue.shift();
                const curNode = nodes.find(x => x.id === cur);
                if (curNode && curNode.level === 1) return curNode.group;

                links.forEach(l => {
                    const sId = typeof l.source === 'object' ? l.source.id : l.source;
                    const tId = typeof l.target === 'object' ? l.target.id : l.target;
                    if (sId === cur && !visited.has(tId)) { visited.add(tId); queue.push(tId); }
                    if (tId === cur && !visited.has(sId)) { visited.add(sId); queue.push(sId); }
                });
                if (visited.size > 50) break; // Sicurezza anti-loop
            }
            return 1; // Default se nessun Hub trovato
        }

        // Mind Map: risali la catena gerarchica (comportamento originale)
        let currentId = nodeId;
        let safeCounter = 0;
        while (safeCounter < 100) {
            safeCounter++;
            let n = nodes.find(x => x.id === currentId);
            if (!n) return 1;
            if (n.level === 1) return n.group;
            if (n.level === 0) return 1;

            let l = links.find(link => {
                let targetId = typeof link.target === 'object' ? link.target.id : link.target;
                return targetId === currentId && !link.isCross;
            });
            if (!l) return 1;
            currentId = typeof l.source === 'object' ? l.source.id : l.source;
        }
        return 1;
    }

    nodes.filter(n => n.level >= 2).forEach(n => {
        n.group = getParentGroup(n.id);
    });

    // Calcolo del peso dei nodi (Strategia 3)
    nodes.forEach(n => {
        n.weight = links.filter(l => {
            let sId = typeof l.source === 'object' ? l.source.id : l.source;
            let tId = typeof l.target === 'object' ? l.target.id : l.target;
            return sId === n.id || tId === n.id;
        }).length;
    });

    const isKG = appState.extractionMode === 'kg';

    // ── Approccio 1: Pre-posizionamento nodi prima della simulazione ──────────
    // Solo al primo render (nodi senza x/y). Dà alla simulazione un punto di
    // partenza strutturato invece di posizioni casuali.
    if (nodes.every(n => n.x === undefined)) {
        if (isKG) {
            // KG: hub in cerchio, nodi L2 distribuiti attorno al loro hub primario
            const hubs = nodes.filter(n => n.level === 1);
            const hubRadius = Math.max(220, hubs.length * 65);
            hubs.forEach((hub, i) => {
                const angle = (i / hubs.length) * 2 * Math.PI - Math.PI / 2;
                hub.x = Math.cos(angle) * hubRadius;
                hub.y = Math.sin(angle) * hubRadius;
            });
            const hubByGroup = {};
            hubs.forEach(h => { hubByGroup[h.group] = h; });
            nodes.filter(n => n.level >= 2).forEach(n => {
                const hub = hubByGroup[n.group];
                const angle = Math.random() * 2 * Math.PI;
                const r = 130 + Math.random() * 90;
                n.x = hub ? hub.x + Math.cos(angle) * r : (Math.random() - 0.5) * 400;
                n.y = hub ? hub.y + Math.sin(angle) * r : (Math.random() - 0.5) * 400;
            });
        } else {
            // MM: layout gerarchico radiale — root al centro, ogni livello su
            // cerchi concentrici, ogni ramo occupa un settore angolare proporzionale.
            const root = nodes.find(n => n.level === 0);
            if (root) { root.x = 0; root.y = 0; }
            const l1Nodes = nodes.filter(n => n.level === 1);
            const numL1 = l1Nodes.length || 1;
            const mmRadii = [0, 280, 460, 630, 780, 920];
            const sectors = {};

            // Mappa parent: target → source (solo link non-cross)
            const mmParentMap = {};
            links.forEach(l => {
                if (l.isCross) return;
                const src = typeof l.source === 'object' ? l.source.id : l.source;
                const tgt = typeof l.target === 'object' ? l.target.id : l.target;
                if (!mmParentMap[tgt]) mmParentMap[tgt] = src;
            });

            // Posiziona L1 sul primo cerchio e assegna loro un settore angolare
            l1Nodes.forEach((n, i) => {
                const minA = (i / numL1) * 2 * Math.PI;
                const maxA = ((i + 1) / numL1) * 2 * Math.PI;
                const mid = (minA + maxA) / 2 - Math.PI / 2;
                n.x = Math.cos(mid) * mmRadii[1];
                n.y = Math.sin(mid) * mmRadii[1];
                sectors[n.id] = { min: minA, max: maxA };
            });

            // Ricorsione: piazza i figli nel settore del genitore al livello successivo
            function placeMMChildren(parentId, level) {
                if (level > 5) return;
                const children = nodes.filter(n => mmParentMap[n.id] === parentId);
                if (!children.length) return;
                const pSec = sectors[parentId] || { min: 0, max: 2 * Math.PI };
                const span = pSec.max - pSec.min;
                const r = mmRadii[level] || (280 + level * 150);
                children.forEach((child, ci) => {
                    const cMin = pSec.min + (ci / children.length) * span;
                    const cMax = pSec.min + ((ci + 1) / children.length) * span;
                    child.x = Math.cos((cMin + cMax) / 2 - Math.PI / 2) * r;
                    child.y = Math.sin((cMin + cMax) / 2 - Math.PI / 2) * r;
                    sectors[child.id] = { min: cMin, max: cMax };
                    placeMMChildren(child.id, level + 1);
                });
            }
            l1Nodes.forEach(n => placeMMChildren(n.id, 2));
            if (root) placeMMChildren(root.id, 1);
        }
    }

    if (!simulation) {
        simulation = d3.forceSimulation(nodes)
            .force("link", d3.forceLink(links).id(d => d.id).distance(d => {
                let baseDist = (d.source.level === 0) ? 200 : 140;
                if (isKG) baseDist = 200;
                return baseDist * forceDistMult;
            }))
            .force("collide", d3.forceCollide().radius(d => {
                let extraPadding = 50 + (d.weight * 5);
                if (extraPadding > 150) extraPadding = 150;
                return getNodeRadius(d) + extraPadding;
            }).iterations(3))
            .force("charge", d3.forceManyBody().strength(d => {
                let baseCharge = (d.level === 0 ? -1500 : -500);
                if (isKG && d.level === 1) baseCharge = -1000;
                return (baseCharge - (d.weight * 50)) * forceChargeMult;
            }))
            .force("center", d3.forceCenter(0, 0))
            .force("radial", d3.forceRadial(d => {
                if (isKG) {
                    return d.level === 1 ? 250 : 550;
                } else {
                    if (d.level === 0) return 0;
                    if (d.level === 1) return 300;
                    if (d.level === 2) return 500;
                    return 700;
                }
            }, 0, 0).strength(isKG ? 0.3 : 0.15)); // MM: forza radiale ridotta, il layout è già strutturato

        // ── Approccio 2 (KG): force cluster — attrae L2 verso il loro hub primario
        if (isKG) {
            simulation.force("cluster", alpha => {
                const hubByGroup = {};
                appState.db.nodes.filter(n => n.level === 1).forEach(h => { hubByGroup[h.group] = h; });
                appState.db.nodes.forEach(n => {
                    if (n.level < 2 || (n.fx !== undefined && n.fx !== null)) return;
                    const hub = hubByGroup[n.group];
                    if (!hub) return;
                    n.vx += (hub.x - n.x) * alpha * 0.12;
                    n.vy += (hub.y - n.y) * alpha * 0.12;
                });
            });
        }

        // Raffreddamento statico invisibile
        simulation.stop();
        simulation.tick(300);

        simulation.on("tick", tick);
        if (appState.layoutMode !== 'default') window.applyLayoutForces();
    } else {
        simulation.nodes(nodes);
        simulation.force("link").links(links).distance(d => {
            let baseDist = (d.source.level === 0) ? 200 : 140;
            if (isKG) baseDist = 200;
            return baseDist * forceDistMult;
        });
        simulation.force("collide").radius(d => {
            let extraPadding = 50 + (d.weight * 5);
            if (extraPadding > 150) extraPadding = 150;
            return getNodeRadius(d) + extraPadding;
        });
        simulation.force("charge").strength(d => {
            let baseCharge = (d.level === 0 ? -1500 : -500);
            if (isKG && d.level === 1) baseCharge = -1000;
            return (baseCharge - (d.weight * 50)) * forceChargeMult;
        });

        // Aggiorna/rimuovi cluster force in base alla modalità corrente
        if (isKG) {
            simulation.force("cluster", alpha => {
                const hubByGroup = {};
                appState.db.nodes.filter(n => n.level === 1).forEach(h => { hubByGroup[h.group] = h; });
                appState.db.nodes.forEach(n => {
                    if (n.level < 2 || n.fx !== undefined && n.fx !== null) return;
                    const hub = hubByGroup[n.group];
                    if (!hub) return;
                    n.vx += (hub.x - n.x) * alpha * 0.12;
                    n.vy += (hub.y - n.y) * alpha * 0.12;
                });
            });
        } else {
            simulation.force("cluster", null);
        }

        // Raffreddamento statico invisibile
        simulation.stop();
        simulation.tick(300);

        if (appState.layoutMode !== 'default') window.applyLayoutForces();
        simulation.alpha(0.3).restart();
    }

    const linkSelection = g.selectAll(".link-group").data(links, d => `${d.source.id || d.source}-${d.target.id || d.target}-${d.rel}`);
    const linkEnter = linkSelection.enter().append("g").attr("class", "link-group")
        .style("opacity", 0) // Cascading animation start

        .on("contextmenu", (e, d) => window.showContextMenu(e, 'link', d))
        .on("touchstart", (e, d) => handleTouchStart(e, 'link', d))
        .on("touchend", handleTouchEnd)
        .on("touchmove", handleTouchMove);

    linkEnter.append("path").attr("class", "link").attr("fill", "none").attr("stroke", "#94a3b8").attr("stroke-width", 1.5).attr("marker-end", "url(#arrowhead)");
    linkEnter.append("text").attr("class", "link-label").attr("text-anchor", "middle").attr("dy", -4).text(d => _testoRel(d.rel, relLabelMode));

    const linkMerge = linkEnter.merge(linkSelection);
    linkMerge.select("text.link-label")
        .text(d => _testoRel(d.rel, relLabelMode))
        .style("font-size", (8 * relFontScale * 0.765) + "px");
    linkMerge.classed("ai-suggested", d => d.aiSuggested === true);
    const note = window.MappAISpiegazioni;
    linkMerge.each(function (l) {
        // Non intervenire sulle vecchie mappe. Ripulire solo un eventuale
        // pulsante del disegno precedente quando l'elemento viene riusato.
        if (!l.explanation && !this.querySelector('.spiegazione-legame')) return;
        const gruppo = d3.select(this);
        gruppo.selectAll('.spiegazione-legame').remove();
        const segno = note.pulsante(gruppo,l,nodes);
        gruppo.select('.link-label')
            .style('cursor',segno ? 'pointer' : null)
            .style('pointer-events',segno ? 'visiblePainted' : null)
            .on('click.spiegazione',segno ? ev=>note.apri(ev,l,nodes) : null);
    });
    // Marker-start per link bidirezionali
    linkMerge.select('.link')
        .attr('marker-start', d => d.bidirectional ? 'url(#arrowhead-rev)' : null);
    linkSelection.exit().remove();
    note.primoPiano();

    // ── Stile KG per ruolo strutturale + bridge marking (1-hop) ─────────────
    // Vedi public/js/mappai-node-styling.js. Annota _role, _bridgeInfo,
    // _opacity, _strokeW su ogni nodo per ridurre la dispersione visiva.
    if (appState.extractionMode === 'kg') {
        const groupColors = {};
        nodes.filter(n => n.level === 1).forEach(h => {
            groupColors[h.group] = (appState.db.customColors && appState.db.customColors[h.group])
                ? appState.db.customColors[h.group]
                : (colorScale[h.group] || colorScale[1] || "#ef4444");
        });
        if (appState.db.customColors && appState.db.customColors[0] !== undefined) {
            groupColors[0] = appState.db.customColors[0];
        } else if (colorScale[0]) {
            groupColors[0] = colorScale[0];
        }

        if (window.MappAINodeStyling) {
            window.MappAINodeStyling.annotate(nodes, links, groupColors);
        }

        // Compat: alcuni punti del codice leggono hubColors/hubWeights.
        // Manteniamo le chiavi vuote per i nodi che non avranno segmenti hub-based.
        nodes.forEach(n => {
            if (n._bridgeInfo && n._bridgeInfo.segments) {
                n.hubColors = n._bridgeInfo.segments.map(s => s.color);
                n.hubWeights = {};
                n._bridgeInfo.segments.forEach(s => { n.hubWeights[s.color] = s.fraction; });
            } else {
                n.hubColors = [];
                n.hubWeights = {};
            }
        });
    }

    const nodeSelection = g.selectAll(".node-group").data(nodes, d => d.id);
    const nodeEnter = nodeSelection.enter().append("g").attr("class", "node-group")
        .style("opacity", 0) // Cascading animation start
        .call(drag(simulation))
        .on("click", window.handleNodeClick)
        .on("dblclick", (e, d) => { e.stopPropagation(); window.openEditModal(d); })
        .on("contextmenu", (e, d) => { e.preventDefault(); e.stopPropagation(); window.showContextMenu(e, 'node', d); });

    // Hitbox invisibile: aumenta la zona cliccabile attorno al nodo
    // (utile per nodi piccoli, es. PATH su KG L2+)
    nodeEnter.append("circle")
        .attr("class", "node-hitbox")
        .attr("fill", "transparent")
        .attr("stroke", "none");

    nodeEnter.append("circle").attr("class", "node-circle");

    // Contenitore per gli archi segmentati (solo KG)
    nodeEnter.append("g").attr("class", "node-segments");

    nodeEnter.append("text").attr("class", "node-text")
        .attr("text-anchor", "middle")
        .attr("fill", "#0f172a")
        .style("font-size", d => {
            let baseSize = 8;
            if (d.level === 0) baseSize = 14;
            else if (d.level === 1) baseSize = 12;
            else if (d.level === 2) baseSize = 10;
            else if (d.level === 3) baseSize = 9;
            else if (d.level >= 5) baseSize = 8 * Math.pow(0.93, d.level - 5);
            return (baseSize * globalFontScale) + "px";
        });

    // Placeholder per compatibilità con il select("g.node-date-badge") nel merge — sempre nascosto.
    nodeEnter.append("g").attr("class", "node-date-badge").style("display", "none");

    nodeEnter.append("foreignObject")
        .attr("class", "node-icons-fo pointer-events-none")
        .attr("pointer-events", "none") // attributo SVG: bulletproof, non dipende da Tailwind CDN
        .attr("width", 100)
        .attr("height", 20)
        .attr("x", -50)
        .attr("y", 0);

    const nodeMerge = nodeEnter.merge(nodeSelection);

    // Hitbox: raggio +10px rispetto al cerchio visibile (più tolleranza al click)
    nodeMerge.select("circle.node-hitbox")
        .attr("r", d => getNodeRadius(d) + 10);

    nodeMerge.select("circle.node-circle")
        .attr("r", d => getNodeRadius(d))
        .attr("fill", d => {
            if (appState.extractionMode === 'kg' && d.level > 1) return "#e2e8f0"; // Grigio Slate-200 per KG (migliore visibilità)
            let baseColor;
            if (d.level === 0) {
                baseColor = (appState.db.customColors && appState.db.customColors[0])
                    ? appState.db.customColors[0]
                    : colorScale[0];
                return baseColor;
            }
            baseColor = (appState.db.customColors && appState.db.customColors[d.group])
                ? appState.db.customColors[d.group]
                : (colorScale[d.group] || colorScale[1]);
            let hsl = d3.hsl(baseColor);
            if (Number.isFinite(d.level)) hsl.l = Math.min(0.95, hsl.l + (d.level - 1) * 0.08);
            return hsl.toString();
        })
        .attr("stroke", d => {
            if (appState.extractionMode === 'kg') {
                if (d.level === 1) return "none"; // Super Hub senza outline
                if (d.level > 1) return "none"; // Gestito dai segmenti
            }
            if (d.studyStatus === 'done') return '#22c55e';
            if (d.studyStatus === 'review') return '#f59e0b';
            if (d.studyStatus === 'todo') return '#ef4444';

            let baseColor;
            if (d.level === 0) {
                return (appState.db.customColors && appState.db.customColors[0])
                    ? appState.db.customColors[0]
                    : colorScale[0];
            }
            return (appState.db.customColors && appState.db.customColors[d.group])
                ? appState.db.customColors[d.group]
                : (colorScale[d.group] || colorScale[d.level !== undefined ? d.level : 1] || "#333");
        })
        .attr("stroke-width", d => {
            if (appState.extractionMode === 'kg') return 0; // Tutto gestito via fill o segmenti
            if (d.studyStatus && d.studyStatus !== 'none') return d.level === 0 ? 6 : 4;
            return 2; // Outline base visibile
        });

    // Gestione anello colorato KG (bridge marking + role-based thickness)
    nodeMerge.select(".node-segments").each(function (d) {
        const container = d3.select(this);
        container.selectAll("*").remove();

        if (appState.extractionMode === 'kg' && d.level > 1) {
            const r = getNodeRadius(d);
            const strokeW = (d._strokeW !== undefined) ? d._strokeW : 3;
            const segs = window.MappAINodeStyling
                ? window.MappAINodeStyling.getRingSegments(d)
                : null;

            if (segs && segs.length) {
                let cumAngle = 0;
                segs.forEach(s => {
                    const arc = d3.arc()
                        .innerRadius(r)
                        .outerRadius(r + strokeW)
                        .startAngle(cumAngle)
                        .endAngle(cumAngle + s.fraction * 2 * Math.PI);
                    container.append("path").attr("d", arc).attr("fill", s.color);
                    cumAngle += s.fraction * 2 * Math.PI;
                });
            } else {
                container.append("circle")
                    .attr("r", r + 1.5)
                    .attr("fill", "none")
                    .attr("stroke", "#cbd5e1")
                    .attr("stroke-width", 2);
            }
        }
    });

    // Helper word-wrap condiviso tra text e badge
    const wrapLabel = (s, maxPerLine, maxLines) => {
        if (!s || s.length <= maxPerLine) return [s || ''];
        const words = s.split(/\s+/);
        const out = [];
        let cur = '';
        words.forEach(w => {
            if (!cur) { cur = w; }
            else if ((cur + ' ' + w).length <= maxPerLine) { cur += ' ' + w; }
            else { out.push(cur); cur = w; }
        });
        if (cur) out.push(cur);
        if (out.length > maxLines) {
            const head = out.slice(0, maxLines - 1);
            head.push(out.slice(maxLines - 1).join(' '));
            return head;
        }
        return out;
    };

    // Wrap per-parola: 2 parole significative → 2 righe, 3 → 3 righe.
    // Le parole-funzione (articoli, preposizioni semplici e articolate,
    // congiunzioni) non contano e restano attaccate alla parola significativa
    // successiva: "La Guerra Fredda" → ["La Guerra", "Fredda"], "Ciclo di
    // Calvin" → ["Ciclo", "di Calvin"], "ATP e NADPH" → ["ATP", "e NADPH"].
    // I token elisi ("L'Esercito") sono un'unica parola e contano come 1.
    const LABEL_FUNCTION_WORDS = new Set([
        // articoli
        'il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'uno', 'una',
        // preposizioni semplici
        'di', 'a', 'da', 'in', 'con', 'su', 'per', 'tra', 'fra',
        // preposizioni articolate
        'del', 'dello', 'della', 'dei', 'degli', 'delle',
        'al', 'allo', 'alla', 'ai', 'agli', 'alle',
        'dal', 'dallo', 'dalla', 'dai', 'dagli', 'dalle',
        'nel', 'nello', 'nella', 'nei', 'negli', 'nelle',
        'sul', 'sullo', 'sulla', 'sui', 'sugli', 'sulle',
        // congiunzioni
        'e', 'ed', 'o', 'od',
        // inglese (label EN)
        'the', 'an', 'of', 'to', 'and', 'or', 'for', 'with', 'in', 'on'
    ]);
    const splitLabelWords = (s) => {
        const tokens = String(s || '').trim().split(/\s+/).filter(Boolean);
        const groups = [];
        let pending = [];
        tokens.forEach(t => {
            const bare = t.toLowerCase().replace(/[^\p{L}']/gu, '');
            if (LABEL_FUNCTION_WORDS.has(bare)) { pending.push(t); return; }
            groups.push(pending.concat(t).join(' '));
            pending = [];
        });
        // parola-funzione in coda senza parola dopo: resta sull'ultima riga
        if (pending.length) {
            if (groups.length) groups[groups.length - 1] += ' ' + pending.join(' ');
            else groups.push(pending.join(' '));
        }
        return groups;
    };

    nodeMerge.select("text.node-text")
        .style("font-size", d => {
            let baseSize = 8;
            if (d.level === 0) baseSize = 14;
            else if (d.level === 1) baseSize = 12;
            else if (d.level === 2) baseSize = 10;
            else if (d.level === 3) baseSize = 9;
            else if (d.level >= 5) baseSize = 8 * Math.pow(0.93, d.level - 5);
            return (baseSize * globalFontScale) + "px";
        });

    nodeMerge.select("text.node-text")
        .each(function (d) {
            const textEl = d3.select(this);
            const labelStr = cleanLabel(d.label);
            const dateParsed = extractDateFromLabel(labelStr);
            const nameStr = dateParsed ? dateParsed.name : labelStr;

            let lines;
            const wordGroups = splitLabelWords(nameStr);
            if (nameStr.indexOf('\n') !== -1) {
                lines = getLabelLines(nameStr);
            } else if (wordGroups.length === 2 || wordGroups.length === 3) {
                // 2 parole significative → 2 righe, 3 → 3 righe (una per riga)
                lines = wordGroups;
            } else if (d.level >= 4) {
                lines = wrapLabel(nameStr, 16, 3);
            } else if (d.level === 3) {
                lines = wrapLabel(nameStr, 20, 3);
            } else {
                lines = wrapLabel(nameStr, 24, 3);
            }

            const vis = d.iconVisibility || { text: true, image: true, link: true };
            const hasIcons = (d.hasCustomText && vis.text) || (vis.image && d.images?.length > 0) || (vis.link && (d.urls?.length > 0 || d.url));

            const DATE_GAP = 1.5;  // interlinea data→nome, leggermente maggiore del wrap
            const LINE_GAP = 1.1;  // interlinea tra righe del nome (word-wrap)

            textEl.text('');

            if (dateParsed) {
                // Centra il blocco [DATA + righe nome] nel cerchio
                const totalSpan = DATE_GAP + (lines.length - 1) * LINE_GAP;
                let firstDy = 0.35 - totalSpan / 2;
                if (hasIcons) firstDy -= 0.6;

                textEl.append('tspan').attr('x', 0).attr('dy', `${firstDy}em`).text(dateParsed.date);
                lines.forEach((line, i) => {
                    textEl.append('tspan')
                        .attr('x', 0)
                        .attr('dy', i === 0 ? `${DATE_GAP}em` : `${LINE_GAP}em`)
                        .text(line);
                });
            } else {
                let firstDy = 0.35 - ((lines.length - 1) * 0.55);
                if (hasIcons) firstDy -= 0.6;
                lines.forEach((line, i) => {
                    textEl.append('tspan')
                        .attr('x', 0)
                        .attr('dy', i === 0 ? `${firstDy}em` : `${LINE_GAP}em`)
                        .text(line);
                });
            }
        });

    // Il date-badge separato non è più usato: la data è nel tspan sopra.
    nodeMerge.select("g.node-date-badge").style("display", "none");

    nodeMerge.select("foreignObject.node-icons-fo")
        .attr("pointer-events", "none") // applica su tutti i nodi (enter + merge)
        // Dimensione conditional: se non ha icone, riduco a 1×1 per non bloccare i click
        .attr("width", d => {
            const vis = d.iconVisibility || { text: true, image: true, link: true };
            const hasIcons = (d.hasCustomText && vis.text) || (vis.image && d.images?.length > 0) || (vis.link && (d.urls?.length > 0 || d.url));
            return hasIcons ? 100 : 1;
        })
        .attr("height", d => {
            const vis = d.iconVisibility || { text: true, image: true, link: true };
            const hasIcons = (d.hasCustomText && vis.text) || (vis.image && d.images?.length > 0) || (vis.link && (d.urls?.length > 0 || d.url));
            return hasIcons ? 20 : 1;
        })
        .attr("x", d => {
            const vis = d.iconVisibility || { text: true, image: true, link: true };
            const hasIcons = (d.hasCustomText && vis.text) || (vis.image && d.images?.length > 0) || (vis.link && (d.urls?.length > 0 || d.url));
            return hasIcons ? -50 : 0;
        })
        .attr("y", d => {
            const labelStr = cleanLabel(d.label);
            const lines = getLabelLines(labelStr);
            const vis = d.iconVisibility || { text: true, image: true, link: true };
            const hasIcons = (d.hasCustomText && vis.text) || (vis.image && d.images?.length > 0) || (vis.link && (d.urls?.length > 0 || d.url));
            if (!hasIcons) return 0;

            // Place below the text lines
            const baseSize = (d.level === 0 ? 14 : (d.level === 1 ? 12 : (d.level === 2 ? 10 : 9)));
            const fontSize = baseSize * globalFontScale;
            return (lines.length * (fontSize * 0.6)) + 4;
        })
        .html(d => {
            let icons = [];
            const outlineClass = "node-icon-outline";
            const vis = d.iconVisibility || { text: true, image: true, link: true };

            // JIGSAW: lucchetto sui capi-ramo bloccati (ramo altrui / zona docente). Solo L0-L1 per non intasare.
            if (window.MappAIJigsaw && window.MappAIJigsaw.isEnabled() && d.level <= 1 && !window.MappAIJigsaw.canEdit(d)) {
                icons.push(`<i data-lucide="lock" class="w-3 h-3 text-rose-500 ${outlineClass}"></i>`);
            }

            if (d.hasCustomText && vis.text) icons.push(`<i data-lucide="pencil" class="w-3 h-3 text-slate-800 ${outlineClass}"></i>`);

            // Multiple images
            if (vis.image) {
                const imgs = d.images || (d.image ? [d.image] : []);
                if (imgs.length > 0) icons.push(`<i data-lucide="image" class="w-3 h-3 text-slate-800 ${outlineClass}"></i>`);
            }

            // Multiple links
            const urls = d.urls || (d.url ? [d.url] : []);
            urls.forEach(u => {
                if (u.startsWith('file://')) {
                    if (vis.file !== false) icons.push(`<i data-lucide="database" class="w-3 h-3 text-slate-800 ${outlineClass}"></i>`);
                } else {
                    if (vis.link !== false) icons.push(`<i data-lucide="link" class="w-3 h-3 text-slate-800 ${outlineClass}"></i>`);
                }
            });

            // Tutor Icon (if chat history exists)
            if (tutorState.nodes[d.id] && tutorState.nodes[d.id].history.length > 0) {
                icons.push(`<i data-lucide="brain" class="w-3 h-3 text-indigo-600 ${outlineClass}"></i>`);
            }

            if (d.hasFile && vis.file !== false) icons.push(`<i data-lucide="database" class="w-3 h-3 text-slate-800 ${outlineClass}"></i>`);

            if (icons.length === 0) return "";
            // Limit to 4 icons for visual clarity
            const limitedIcons = icons.slice(0, 4);
            return `<div style="display:flex; align-items:center; justify-content:center; gap:1px; width:100%; height:100%; opacity:0.9; pointer-events:none;">${limitedIcons.join('')}</div>`;
        })
        .each(function () {
            if (window.lucide && window.lucide.createIcons) {
                window.lucide.createIcons({ root: this });
            }
        });

    nodeSelection.exit().remove();
    d3.select("#d3-container").classed("labels-hidden", relLabelMode === 'off');

    // Adatta il max dello slider di profondità alla profondità reale della mappa.
    // Necessario quando operazioni come relink o merge creano nodi oltre L5.
    const ls = document.getElementById('level-slider');
    if (ls) {
        const actualMax = nodes.reduce((m, n) => Math.max(m, n.level || 0), 5);
        const sliderMax = parseInt(ls.max);
        if (actualMax !== sliderMax) {
            const wasAtMax = parseInt(ls.value) === sliderMax;
            ls.max = actualMax;
            if (wasAtMax) ls.value = actualMax;
        }
        // il massimo è cambiato: «tutti» vale ora per un numero diverso
        if (window.aggiornaScrittaLivelli) window.aggiornaScrittaLivelli();
    }

    window.applyVisualFilters();

    // Applica subito le posizioni pre-calcolate (tick manuale)
    tick();

    // Animazione a cascata per svelamento progressivo (Strategia 4)
    // Link appaiono tutti insieme con delay
    linkEnter.transition().duration(800).delay(500).style("opacity", 1);

    // I nodi vecchi (merge senza enter) mantengono opacità modulata per ruolo
    // (foglie attenuate a 0.65 in KG, vedi mappai-node-styling.js)
    nodeSelection.style("opacity", d => (d._opacity !== undefined) ? d._opacity : 1);
    linkSelection.style("opacity", 1);

    // I nodi nuovi appaiono a scaglioni in base al livello, target = _opacity
    nodeEnter.transition().duration(600).delay(d => {
        if (d.level === 0) return 0;
        if (d.level === 1) return 400;
        if (d.level === 2) return 800;
        return 1200;
    }).style("opacity", d => (d._opacity !== undefined) ? d._opacity : 1);

    window.applyDeepNodeDim();
}

// Effetto dim sui nodi L5+: più profondi = più trasparenti quando si è in panoramica;
// a zoom = 1 i nodi sono completamente opachi.
window.applyDeepNodeDim = function (k) {
    if (k === undefined) {
        const svgNode = document.getElementById('map-svg');
        k = svgNode ? d3.zoomTransform(svgNode).k : 1;
    }
    if (!g) return;
    g.selectAll(".node-group").each(function (d) {
        if (!d || d.level < 5) return;
        const depth = d.level - 5;              // 0 per L5, 1 per L6, 2 per L7 …
        const minOp = Math.max(0.12, 0.88 - depth * 0.18); // L5:0.88 L6:0.70 L7:0.52 L8:0.34
        const opacity = minOp + (1 - minOp) * Math.min(1, k);
        d3.select(this).style("opacity", opacity);
    });
};

function tick() {
    if (!g) return;
    const deviazioni = new Map(), raggi = new Map();
    function raggio(n) {
        if (!raggi.has(n)) raggi.set(n,getNodeRadius(n));
        return raggi.get(n);
    }
    g.selectAll(".link").each(function (d) {
        const sx = d.source.x, sy = d.source.y, tx = d.target.x, ty = d.target.y;
        const len = Math.sqrt((tx - sx) ** 2 + (ty - sy) ** 2) || 1;
        const ux = (tx - sx) / len, uy = (ty - sy) / len;
        const rs = raggio(d.source);
        const rt = raggio(d.target);
        const x1 = sx + ux * rs, y1 = sy + uy * rs;
        const x2 = tx - ux * rt, y2 = ty - uy * rt;
        let pathD;
        const devia = d.explanation ? window.MappAISpiegazioni.curvatura(d,appState.db.nodes,raggio) : 0;
        if (devia) deviazioni.set(d,devia);
        if (d.bidirectional || devia) {
            // Il punto di controllo dista il doppio dello scarto al centro.
            const scarto = devia ? 2*devia : 40;
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
            const cx = mx - uy * scarto, cy = my + ux * scarto;
            pathD = `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`;
        } else {
            pathD = `M${x1},${y1} L${x2},${y2}`;
        }
        d3.select(this).attr("d", pathD);
    });
    g.selectAll(".link-label").each(function (d) {
        const sx = d.source.x, sy = d.source.y, tx = d.target.x, ty = d.target.y;
        const dx = tx - sx, dy = ty - sy;
        const len = Math.hypot(dx, dy) || 1;         // nodi sovrapposti → 1 (evita NaN)
        const ux = dx / len, uy = dy / len;
        // Rotazione PARALLELA al tratto, mai capovolta (flip di 180° a sinistra).
        let angle = Math.atan2(dy, dx) * 180 / Math.PI;
        if (angle > 90 || angle < -90) angle += 180;
        let cx, cy;
        const devia = deviazioni.get(d) || 0;
        if (d.bidirectional && !devia) {
            // Etichetta sul midpoint visivo della curva Bezier (offset perpendicolare).
            const mx = (sx + tx) / 2, my = (sy + ty) / 2;
            cx = mx - uy * 20;
            cy = my + ux * 20;
        } else {
            // CENTRO OTTICO: punto medio del tratto VISIBILE, fra i BORDI dei due
            // cerchi (non fra i centri) → resta centrato anche con raggi diversi.
            const rs = raggio(d.source), rt = raggio(d.target);
            cx = (sx + ux * rs + tx - ux * rt) / 2 - uy * devia;
            cy = (sy + uy * rs + ty - uy * rt) / 2 + ux * devia;
        }
        // transform sostituisce x/y: azzera x/y per non sommare gli offset.
        d3.select(this).attr("x", 0).attr("y", 0)
            .attr("transform", `translate(${cx}, ${cy}) rotate(${angle})`);
        if (d.explanation) {
            const segno = this.parentNode.querySelector('.spiegazione-legame');
            if (segno) {
                const a = angle * Math.PI / 180;
                segno.setAttribute('transform', 'translate('+(cx-12*Math.sin(a))+' '+(cy+12*Math.cos(a))+')');
            }
        }
    });
    g.selectAll(".node-group").attr("transform", d => `translate(${d.x},${d.y})`);
}

function drag(simulation) {
    let dragStartPos = null;
    let longPressTimer = null;
    let longPressTriggered = false;
    let hasMovedSignificant = false;

    function dragstarted(event) {
        longPressTriggered = false;
        hasMovedSignificant = false;
        const sourceEvt = event.sourceEvent;

        if (sourceEvt) {
            const touch = sourceEvt.touches ? sourceEvt.touches[0] : sourceEvt;
            dragStartPos = { x: touch.clientX, y: touch.clientY };
        } else {
            dragStartPos = { x: event.x, y: event.y };
        }

        if (longPressTimer) clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
            longPressTriggered = true;
            window.ignoreNextNodeClick = true;
            const clientX = dragStartPos.x, clientY = dragStartPos.y;
            window.showContextMenu({
                preventDefault: () => { if (sourceEvt?.preventDefault) sourceEvt.preventDefault(); },
                stopPropagation: () => { if (sourceEvt?.stopPropagation) sourceEvt.stopPropagation(); },
                clientX, clientY
            }, 'node', event.subject);
            longPressTimer = null;
        }, 500);

        // Garantisce sempre tick visivi durante il drag, a qualsiasi livello di energia
        if (!event.active) {
            const targetAlpha = (isPinned || !attractionEnabled) ? 0.05 : 0.3;
            simulation.alphaTarget(targetAlpha).restart();
        }
        event.subject.fx = event.subject.x;
        event.subject.fy = event.subject.y;
    }

    function dragged(event) {
        if (dragStartPos) {
            const sourceEvt = event.sourceEvent;
            const touch = sourceEvt?.touches?.[0] ?? sourceEvt;
            const curX = touch ? touch.clientX : event.x;
            const curY = touch ? touch.clientY : event.y;
            const dist = Math.hypot(curX - dragStartPos.x, curY - dragStartPos.y);
            if (dist > 10) {
                hasMovedSignificant = true;
                if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
            }
        }
        if (longPressTriggered) return;
        event.subject.fx = event.x;
        event.subject.fy = event.y;
    }

    function dragended(event) {
        if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }

        // Riporta la simulazione allo stato corretto dopo il drag
        if (!event.active) {
            simulation.alphaTarget(attractionEnabled && !isPinned ? 0 : 0);
        }

        if (longPressTriggered) {
            longPressTriggered = false;
            setTimeout(() => { window.ignoreNextNodeClick = false; }, 100);
            return;
        }

        // ── Logica posizione finale ──────────────────────────────────────────
        // Regola unica: se fisica attiva e pin spento → rilascia (la fisica decide).
        //               altrimenti → fissa il nodo nella posizione corrente.
        // L0 (root) è sempre al centro quando la fisica è attiva.

        const releaseToPhysics = attractionEnabled && !isPinned;

        if (!hasMovedSignificant) {
            // Tap/click: ripristina esattamente la posizione precedente
            if (releaseToPhysics && event.subject.level === 0) {
                event.subject.fx = 0; event.subject.fy = 0;
            } else if (releaseToPhysics) {
                event.subject.fx = null; event.subject.fy = null;
            } else {
                event.subject.fx = event.subject.x;
                event.subject.fy = event.subject.y;
            }
            window.handleNodeClick(event.sourceEvent, event.subject);
            window.ignoreNextNodeClick = true;
            setTimeout(() => { window.ignoreNextNodeClick = false; }, 300);
            return;
        }

        // Drag significativo
        if (releaseToPhysics) {
            if (event.subject.level === 0) { event.subject.fx = 0; event.subject.fy = 0; }
            else { event.subject.fx = null; event.subject.fy = null; }
        } else {
            // Pin ON o attrazione OFF: re-pinna nella nuova posizione
            if (event.subject.level === 0) { event.subject.fx = 0; event.subject.fy = 0; }
            else { event.subject.fx = event.x; event.subject.fy = event.y; }
        }
    }

    return d3.drag().on("start", dragstarted).on("drag", dragged).on("end", dragended);
}

window.applyPinning = function (pinned) {
    isPinned = pinned;
    const btn = document.getElementById('card-btn-physics');
    appState.db.nodes.forEach(n => { n.fx = pinned ? n.x : null; n.fy = pinned ? n.y : null; });
    if (pinned) {
        // Azzera tutte le forze: i nodi non si muovono da soli
        simulation.force("charge", d3.forceManyBody().strength(0));
        simulation.force("link").strength(0);
        simulation.force("collide", null);
        simulation.velocityDecay(0.8);
        // NON fermare la simulazione: servono i tick per il feedback visivo del drag
        simulation.alphaTarget(0).alpha(0.05);
        if (btn) { btn.classList.replace('bg-slate-100', 'bg-blue-50'); btn.classList.replace('text-slate-600', 'text-blue-600'); }
    } else {
        simulation.force("charge", d3.forceManyBody().strength(d => (d.level === 0 ? -800 : -200) * forceChargeMult));
        simulation.force("link").strength(1);
        simulation.force("collide", d3.forceCollide().radius(d => getNodeRadius(d) + 4).strength(0.7));
        simulation.velocityDecay(0.4);
        simulation.alpha(0.3).alphaTarget(0).restart();
        if (btn) { btn.classList.replace('bg-blue-50', 'bg-slate-100'); btn.classList.replace('text-blue-600', 'text-slate-600'); }
    }
};

window.togglePhysics = function () { window.applyPinning(!isPinned); };

window.toggleAttraction = function () {
    if (!simulation) return;
    attractionEnabled = !attractionEnabled;
    const btn = document.getElementById('toggle-attraction-btn');

    if (attractionEnabled) {
        simulation.force("charge").strength(d => (d.level === 0 ? -800 : -200) * forceChargeMult);
        simulation.force("link").strength(1);
        simulation.alpha(0.3).alphaTarget(0).restart();
        if (btn) btn.className = "flex flex-col items-center justify-center w-12 h-12 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 transition";
    } else {
        simulation.force("charge").strength(0);
        simulation.force("link").strength(0);
        // Non fermare la simulazione: serve per il drag visivo
        simulation.alphaTarget(0);
        if (btn) btn.className = "flex flex-col items-center justify-center w-12 h-12 rounded-xl bg-red-50 text-red-500 hover:bg-red-100 transition";
    }
    if (btn) {
        btn.innerHTML = '<i data-lucide="magnet" class="w-5 h-5"></i><span class="text-[9px] font-bold mt-1">ATTR</span>';
        window.safeCreateIcons();
    }
};

/* Riapplica le due scale al disegno vivo. Una funzione sola: i tre chiamanti
   (i due slider e il vecchio passo +/-) devono per forza fare la stessa cosa. */
function _applyFontScales() {
    if (!g) return;
    g.selectAll("text.node-text").style("font-size", d => {
        let baseSize = 8;
        if (d.level === 0) baseSize = 14;
        else if (d.level === 1) baseSize = 12;
        else if (d.level === 2) baseSize = 10;
        else if (d.level === 3) baseSize = 9;
        return (baseSize * globalFontScale) + "px";
    });
    g.selectAll("text.link-label").style("font-size", (8 * relFontScale * 0.765) + "px");
}
const _clampScala = v => Math.max(0.5, Math.min(2.5, Number(v) || 1));

window.setNodeFontScale = function (v) {
    globalFontScale = _clampScala(v);
    try { localStorage.setItem('mappai_map_fs_node', String(globalFontScale)); } catch (e) { }
    _applyFontScales();
};
window.setRelFontScale = function (v) {
    relFontScale = _clampScala(v);
    try { localStorage.setItem('mappai_map_fs_rel', String(relFontScale)); } catch (e) { }
    _applyFontScales();
};
/* Quanto valgono adesso: serve al pannello per aprirsi sul valore vero invece
   che su un default che a schermo non c'è. */
window.getFontScales = function () { return { node: globalFontScale, rel: relFontScale }; };
window.areLabelsHidden = function () { return relLabelMode === 'off'; };
window.getRelLabelMode = function () { return relLabelMode; };
/* Lo stato del canvas che il pannello della vista Mappa mostra: si legge dal
   vivo, così quel pannello non tiene una seconda copia di niente. */
window.getCanvasFlags = function () {
    return { pinned: isPinned, attrazione: attractionEnabled, labels: relLabelMode };
};


window.exportSnapshot = async function () {
    try {
        if (!window.electronAPI || !window.electronAPI.capturePage) {
            throw new Error(window.t('err_png_ipad', "La cattura PNG non è supportata su iPadOS. Usa l'esportazione SVG (Vettoriale)!"));
        }

        window.showToast(window.t('tst_png_capturing', "Cattura immagine pulita in corso..."), "info");

        // Attiva modalità snapshot (nasconde UI)
        document.body.classList.add('is-snapshotting');

        // Attendi un frame per il reflow del layout
        await new Promise(resolve => setTimeout(resolve, 150));

        const dataUrl = await window.electronAPI.capturePage();

        // Ripristina UI
        document.body.classList.remove('is-snapshotting');

        if (!dataUrl) throw new Error(window.t('err_screen_capture', "Errore durante la cattura dello schermo"));

        const isCapacitor = typeof window !== 'undefined' && window.Capacitor !== undefined;
        if (isCapacitor) {
            const res = await fetch(dataUrl);
            const blob = await res.blob();
            const file = new File([blob], _studyMapPdfName().name + '.png', { type: 'image/png' });
            if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({
                    files: [file],
                    title: "Esporta Snapshot",
                    text: "Snapshot della mappa mentale creato con MappAI"
                });
                window.showToast(window.t('tst_png_shared', "Snapshot condiviso con successo!"), "success");
            } else {
                throw new Error(window.t('err_share_unsupported', "Condivisione file non supportata da questo dispositivo"));
            }
        } else {
            const a = document.createElement("a");
            a.download = _studyMapPdfName().name + '.png';
            a.href = dataUrl;
            a.click();
            window.showToast(window.t('tst_png_done', "Snapshot PNG (Clean) creato con successo!"), "success");
        }
    } catch (err) {
        document.body.classList.remove('is-snapshotting');
        console.error("Errore Snapshot:", err);
        window.showToast(err.message, "error");
    }
};

// Clona #map-svg incorporando gli stili CSS rilevanti (nodi/link/testi) in un
// <style> inline: base comune per l'export SVG e per il PDF vettoriale.
function _svgCloneWithStyles() {
    const svgElement = document.getElementById("map-svg");
    if (!svgElement) throw new Error("Mappa SVG non trovata nel documento");
    const clonedSvg = svgElement.cloneNode(true);
    clonedSvg.removeAttribute("class");
    let cssStyles = "";
    /* ⚠️ Fino al 18/8 qui finiva OGNI regola il cui `cssText` contenesse la
       parola «text» o «svg» — cioè mezza app, `text-align` compreso. Due danni:
       un <style> enorme, e soprattutto il PDF vettoriale che moriva SEMPRE.
       svg2pdf ricostruisce il foglio con `insertRule`, e per farlo spezza i
       selettori alle virgole con uno splitter che NON conta le parentesi: una
       regola della veste manifesto come `:is(div, p, ul)` si spezzava in
       `:is(div` + `p` + `ul)` → SyntaxError → ripiego raster (lo «screenshot»).
       Ora si tiene solo ciò che la mappa usa DAVVERO: regole di stile il cui
       selettore combacia con un elemento del clone. Le regole con una virgola
       dentro le parentesi si saltano comunque: sono la mina dello splitter. */
    const _matchesClone = (sel) => {
        const pulito = sel.replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, '').trim();
        if (!pulito) return false;
        try {
            return clonedSvg.matches(pulito) || !!clonedSvg.querySelector(pulito);
        } catch (e) { return false; }
    };
    const _spezzaFuoriParentesi = (sel) => {
        const out = []; let liv = 0, buf = '';
        for (const ch of sel) {
            if (ch === '(') liv++;
            else if (ch === ')') liv--;
            if (ch === ',' && liv === 0) { out.push(buf); buf = ''; }
            else buf += ch;
        }
        out.push(buf);
        return out.map(s => s.trim()).filter(Boolean);
    };
    try {
        for (const sheet of document.styleSheets) {
            try {
                const rules = sheet.cssRules || sheet.rules;
                for (const rule of rules) {
                    if (!(rule instanceof CSSStyleRule) || !rule.selectorText) continue;
                    if (/\([^)]*,[^)]*\)/.test(rule.selectorText)) continue; // mina dello splitter di svg2pdf
                    const parti = _spezzaFuoriParentesi(rule.selectorText).filter(_matchesClone);
                    if (!parti.length) continue;
                    const corpo = rule.cssText.substring(rule.selectorText.length).trim();
                    cssStyles += parti.join(', ') + ' ' + corpo + "\n";
                }
            } catch (e) {
                // Ignora errori di fogli di stile cross-origin (es. Google Fonts)
            }
        }
    } catch (e) {
        console.warn("Impossibile leggere alcuni fogli di stile:", e);
    }
    const styleElem = document.createElementNS("http://www.w3.org/2000/svg", "style");
    styleElem.textContent = cssStyles;
    clonedSvg.insertBefore(styleElem, clonedSvg.firstChild);
    return clonedSvg;
}

/*
 * Registra il CARATTERE DELL'APP in un'istanza jsPDF, così svg2pdf rende il
 * testo con quello della mappa invece del serif di default. I file sono
 * vendorizzati in base64 → nessun fetch, funziona OFFLINE.
 *
 * ⚠️ Ritorna il NOME da mettere sui <text> del clone, e chi chiama DEVE usare
 * quello: svg2pdf cerca la chiave ESATTA che gli è stata registrata, e con un
 * nome che non trova ripiega su un serif senza dire niente (è il guasto del
 * 18/8, dove il ripiego scattava sempre e nessuno leggeva il warning).
 * Se non si è potuto registrare niente torna null, e allora il clone tiene
 * quello che c'è: fingere un nome sarebbe peggio.
 */
async function _ensureFontInPdf(pdf) {
    if (window.MappAIFont && window.MappAIFont.registraIn) {
        const nome = await window.MappAIFont.registraIn(pdf);
        if (nome) return nome;
    }
    // Ripiego: il modulo dei caratteri non c'è (pagina di prova, banco)
    if (window.MappAISpaceMono && window.MappAISpaceMono.registerInto(pdf)) return 'Space Mono';
    return null;
}

// Nome del PDF esportato: "[MM|KG]-[progetto]-[grade]-[NN]".
//  - MM/KG dalla modalità di estrazione
//  - progetto = rootNodeLabel
//  - grade = grado del progetto corrente (tutor_ai_projects) o classe attiva
//  - NN = numerazione progressiva (quante mappe già archiviate per il progetto)
// Ritorna { name, proj } (proj serve come mapName nell'archivio documenti).
/* Il nome della mappa esportata. Vale per TUTTI e quattro i formati (PDF
   vettoriale, PDF raster di ripiego, SVG, PNG): fino al 17/8 lo usava solo il
   vettoriale, e gli altri tre scrivevano `MappAI_Mappa_<timestamp>` — un
   marchio, una parola generica e un numero, cioè un nome che non dice né quale
   mappa né di che genere. Giacomo se n'è accorto proprio perché il vettoriale
   era caduto sul ripiego, e il file uscito aveva l'altro nome. */
function _studyMapPdfName() {
    const st = appState;
    const proj = (st && st.db && st.db.rootNodeLabel) || (st && st.rootNodeLabel) || 'Mappa';
    let grade = '';
    try {
        /* ⚠️ `window.StorageManager` è la CLASSE DOM nativa — una funzione,
           sempre truthy — e `currentProjectId` lì sopra non esiste: il grado
           non arrivava mai da questa strada (invariante 3). Il nome lessicale
           nudo, con la guardia `typeof`, è l'unico modo di leggere il nostro. */
        const SM = (typeof StorageManager !== 'undefined') ? StorageManager : null;
        const pid = SM && SM.currentProjectId;
        if (pid) {
            const arr = JSON.parse(localStorage.getItem('tutor_ai_projects') || '[]');
            const p = arr.find(x => x.id === pid);
            if (p && p.grade) grade = p.grade;
        }
        if (!grade && window.MappAIClasses && window.MappAIClasses.getActive) {
            const c = window.MappAIClasses.getActive();
            if (c && c.grade) grade = c.grade;
        }
    } catch (e) { /* grade opzionale */ }
    let n = 0;
    try {
        if (window.MappAIStudyDocs) {
            n = window.MappAIStudyDocs.list().filter(d => d.kind === 'map' && d.mapName === proj).length;
        }
    } catch (e) { /* archivio opzionale */ }
    const slug = s => String(s || '').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    const nn = String(n).padStart(2, '0');
    /* Il prefisso (MM/KG) e il nome della mappa li compone la CONVENZIONE, in
       `mappai-pipeline-core.js`, come per ogni altro materiale: qui si aggiunge
       solo ciò che è di questo export — il grado e il progressivo. Comporlo a
       mano anche qui vorrebbe dire due compositori dello stesso nome, che è
       esattamente come l'11/8 il PDF di una copia finì sopra l'originale
       (invariante 6). */
    const PC = window.MappAIPipelineCore;
    let base;
    if (PC && PC.buildMapExportName) {
        base = PC.buildMapExportName(st && st.extractionMode, proj, '')
            .replace(/\.[A-Za-z0-9]+$/, '');
    } else {
        base = [((st && st.extractionMode === 'kg') ? 'KG' : 'MM'), slug(proj)].join('-');
    }
    return { name: [base, slug(grade), nn].filter(Boolean).join('-'), proj: proj };
}

// Export PDF VETTORIALE (svg2pdf su jsPDF): l'intera mappa come vettori — testo
// nitido a ogni zoom, niente overlay UI (per costruzione: si esporta solo l'SVG).
// Su qualunque errore ripiega sull'export raster storico (_exportPDFRaster).
window.exportPDF = async function (modo) {
    const meta = _studyMapPdfName();
    let fileName = meta.name + '.pdf';
    if (modo === 'salva' || (!modo && !window.MappAISalvaPdf && !window.Capacitor)) {
        fileName = await window.MappAINomePdf.scegli(fileName);
        if (!fileName) return;
    }
    let pdf;
    try {
        const { jsPDF } = window.jspdf || {};
        if (!jsPDF || !jsPDF.API || typeof jsPDF.API.svg !== 'function') {
            throw new Error('svg2pdf non caricato');
        }
        const svgElement = document.getElementById("map-svg");
        if (!svgElement) throw new Error("Mappa SVG non trovata nel documento");
        const gEl = svgElement.querySelector('g');
        if (!gEl) throw new Error('Gruppo mappa non trovato');
        // bbox del CONTENUTO in coordinate locali del g: getBBox ignora la
        // transform di zoom → inquadra sempre l'intera mappa, non la viewport.
        const bbox = gEl.getBBox();
        if (!bbox || !isFinite(bbox.width) || bbox.width <= 0 || bbox.height <= 0) {
            throw new Error('Mappa vuota o non misurabile');
        }

        window.showToast(window.t('tst_pdf_working', "Generazione PDF in corso..."), "info");

        const MARGIN = 40;
        const w = Math.ceil(bbox.width + MARGIN * 2);
        const h = Math.ceil(bbox.height + MARGIN * 2);

        const clone = _svgCloneWithStyles();
        const cloneG = clone.querySelector('g');
        if (cloneG) cloneG.removeAttribute('transform'); // niente zoom: il viewBox fa l'inquadratura
        clone.setAttribute('viewBox', (bbox.x - MARGIN) + ' ' + (bbox.y - MARGIN) + ' ' + w + ' ' + h);
        clone.setAttribute('width', w);
        clone.setAttribute('height', h);
        /* (Il nome del carattere sul clone si scrive PIÙ SOTTO, dopo aver
           registrato il font nell'istanza jsPDF: prima non si sa ancora quale
           chiave sia stata presa davvero, e scriverne una a caso è il modo in
           cui svg2pdf ripiega su un serif senza dirlo.) */

        // svg2pdf NON onora `paint-order: stroke fill`: disegna la stroke DOPO il
        // fill → l'alone bianco copre il testo (label illeggibili). Emuliamo il
        // layering a mano: per ogni label creiamo una copia-alone bianca DIETRO
        // (solo stroke+fill bianchi) e lasciamo davanti il testo col suo fill,
        // stroke tolta. Così l'alone sta sotto (z=900) e il testo sopra (z=1000).
        clone.querySelectorAll('text.node-text').forEach(txt => {
            const sw = (txt.style && txt.style.strokeWidth) || txt.getAttribute('stroke-width') || '2px';
            const halo = txt.cloneNode(true);
            halo.removeAttribute('class');
            halo.removeAttribute('stroke');
            halo.style.fill = '#ffffff';
            halo.style.stroke = '#ffffff';
            halo.style.strokeWidth = sw;
            halo.style.strokeLinejoin = 'round';
            halo.style.paintOrder = '';
            halo.setAttribute('font-weight', 'bold');
            // testo in primo piano: fill originale (attributo #0f172a), niente stroke
            txt.removeAttribute('class');
            txt.removeAttribute('stroke');
            txt.style.stroke = 'none';
            txt.style.paintOrder = '';
            txt.setAttribute('font-weight', 'bold');
            txt.parentNode.insertBefore(halo, txt);
        });

        pdf = new jsPDF({
            orientation: w > h ? 'landscape' : 'portrait',
            unit: 'px',
            format: [w, h],
            compress: true
        });
        // Il carattere si registra PRIMA di marcare il clone: il nome da
        // scrivere sui <text> è quello che la registrazione ha davvero preso.
        let fontPdf = null;
        try { fontPdf = await _ensureFontInPdf(pdf); }
        catch (e) { console.warn('[PDF] carattere non caricato, uso il ripiego:', e); }

        // Il nome NUDO su OGNI testo (comprese le copie che fanno l'alone):
        // svg2pdf confronta con la chiave esatta di getFontList, e quella del
        // CSS — con gli apici e i ripieghi accanto — non combacia.
        if (fontPdf) {
            clone.querySelectorAll('text, tspan').forEach(el => el.setAttribute('font-family', fontPdf));
            const cs = clone.querySelector('style');
            if (cs) cs.textContent = cs.textContent.replace(/font-family\s*:[^;}]*/gi, 'font-family:' + fontPdf);
        }
        await pdf.svg(clone, { x: 0, y: 0, width: w, height: h });

    } catch (err) {
        if (err.name === 'AbortError') return;
        console.warn('[PDF] Percorso vettoriale fallito, fallback raster:', err);
        window.showToast(window.t('tst_pdf_vector_fallback', "PDF vettoriale non disponibile — uso la cattura schermo"), "warning");
        try { pdf = await _exportPDFRaster(); }
        catch (errore) { window.showToast(errore.message, 'error'); return; }
    }
    try {
        if (typeof window.MappAISalvaPdf === 'function') return await window.MappAISalvaPdf(pdf, fileName);
        if (window.Capacitor) {
            const file = new File([pdf.output('blob')], fileName, {type: 'application/pdf'});
            if (!navigator.canShare?.({ files: [file] })) throw new Error('Condivisione PDF non supportata da questo dispositivo');
            await navigator.share({ files: [file], title: 'Esporta PDF', text: 'Mappa mentale creata con MappAI' });
        } else {
            return await window.MappAINomePdf.consegnaDocumento(modo || 'salva', fileName, pdf, {kind: 'map', mapName: meta.proj});
        }
        window.showToast(window.t('tst_pdf_done', 'Esportazione PDF completata!'), 'success');
    } catch (errore) {
        if (errore.name !== 'AbortError') window.showToast(errore.message, 'error');
    }
};

// Export PDF RASTER storico (screenshot della finestra) — fallback del vettoriale.
async function _exportPDFRaster() {
    try {
        if (!window.electronAPI || !window.electronAPI.capturePage) {
            throw new Error(window.t('err_pdf_ipad', "La cattura PDF non è supportata su iPadOS. Usa l'esportazione SVG (Vettoriale)!"));
        }

        window.showToast(window.t('tst_pdf_working', "Generazione PDF in corso..."), "info");

        // Attiva modalità snapshot (nasconde l'UI)
        document.body.classList.add('is-snapshotting');

        // Attendi un frame per il reflow del layout
        await new Promise(resolve => setTimeout(resolve, 150));

        const dataUrl = await window.electronAPI.capturePage();

        // Ripristina UI
        document.body.classList.remove('is-snapshotting');

        if (!dataUrl) throw new Error(window.t('err_screen_capture', "Errore durante la cattura dello schermo"));

        // Utilizziamo jsPDF (già incluso nell'app)
        const { jsPDF } = window.jspdf;
        const width = window.innerWidth;
        const height = window.innerHeight;

        // Crea il documento PDF con orientamento dinamico e dimensioni della finestra
        const pdf = new jsPDF({
            orientation: width > height ? 'landscape' : 'portrait',
            unit: 'px',
            format: [width, height]
        });

        // Inserisce l'immagine catturata nel PDF
        pdf.addImage(dataUrl, 'PNG', 0, 0, width, height);

        return pdf;
    } finally {
        document.body.classList.remove('is-snapshotting');
    }
}

window.exportSVG = async function () {
    try {
        window.showToast(window.t('tst_svg_working', "Generazione SVG in corso..."), "info");

        // Clona l'SVG con gli stili CSS inline (helper condiviso col PDF vettoriale)
        const clonedSvg = _svgCloneWithStyles();

        // Serializza l'SVG in formato stringa XML
        const serializer = new XMLSerializer();
        const svgString = serializer.serializeToString(clonedSvg);
        const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });

        const isCapacitor = typeof window !== 'undefined' && window.Capacitor !== undefined;
        if (isCapacitor) {
            // Su iPadOS, usa navigator.share per condividere o salvare nei File
            const file = new File([blob], _studyMapPdfName().name + '.svg', { type: 'image/svg+xml' });
            if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({
                    files: [file],
                    title: "Esporta SVG",
                    text: "Esporta mappa mentale in vettoriale"
                });
                window.showToast(window.t('tst_svg_shared', "SVG condiviso con successo!"), "success");
            } else {
                throw new Error("Condivisione non supportata su questo dispositivo. Prova a salvare.");
            }
        } else {
            // Su Desktop/Browser scarica il file
            const a = document.createElement("a");
            a.download = _studyMapPdfName().name + '.svg';
            a.href = URL.createObjectURL(blob);
            a.click();
            window.showToast(window.t('tst_svg_done', "Esportazione SVG completata con successo!"), "success");
        }
    } catch (err) {
        console.error("Errore esportazione SVG:", err);
        window.showToast(window.t('tst_export_error', "Errore esportazione: ") + err.message, "error");
    }
};

window.changeDistance = function (dir) {
    forceDistMult = Math.max(0.5, Math.min(3, forceDistMult + (dir * 0.2)));
    forceChargeMult = Math.max(0.5, Math.min(3, forceChargeMult + (dir * 0.2)));
    if (!isPinned) {
        simulation.force("link").distance(d => ((d.source.level === 0) ? 120 : 80) * forceDistMult);
        simulation.force("charge").strength(d => (d.level === 0 ? -800 : -200) * forceChargeMult);
        simulation.alpha(0.3).restart();
    }
}

/* L'ULTIMO LAYOUT FISSATO (16/8). Le posizioni che «Fissa Layout» (tasto destro
   sul canvas → `salvaLayout`) ha congelato in `savedX/savedY`. Vive qui e non
   nel pannello della Vista studio perché serve `simulation`, che è una const
   lessicale di questo file e da fuori non si raggiunge — la stessa ragione per
   cui il pannello chiede a `window` invece di rifarsi il lavoro.
   Torna `false` quando non c'è niente da ripristinare: chi chiama lo dice, così
   un bottone premuto a vuoto non resta muto. */
window.applyPinnedLayout = function (silenzioso) {
    const ns = (appState && appState.db && appState.db.nodes) || [];
    const conSnapshot = ns.filter(n => n.savedX !== undefined && n.savedY !== undefined);
    if (!conSnapshot.length) return false;
    conSnapshot.forEach(n => {
        n.x = n.savedX; n.y = n.savedY;
        n.fx = n.savedX; n.fy = n.savedY;
        n.pinned = true;
    });
    if (typeof simulation !== 'undefined' && simulation) simulation.alpha(0.3).restart();
    if (!silenzioso && window.showToast) {
        window.showToast(window.t('tst_layout_restored', "Layout Personale Ripristinato"), "success");
    }
    return true;
};

window.toggleLayout = function () {
    if (!simulation) return;
    const isMindmap = appState.extractionMode === 'mindmap';
    const hasSnapshot = appState.db.nodes.some(n => n.savedX !== undefined);

    // Vista studio (1/8): step STUDIO fra radiale/separato e personale.
    // Kill-switch: mappai_studio_view='0' → lo step non esiste e il ciclo
    // resta quello storico. Uscendo da STUDIO l'overlay si smonta da solo.
    const studioOn = localStorage.getItem('mappai_studio_view') !== '0' && window.MappAIStudioView;
    const wasStudio = appState.layoutMode === 'studio';

    /* ── CICLO CORTO (16/8): Default → Albero → Fasci → DAG ──────────────────
       Il ciclo storico aveva sei passi e i primi tre erano varianti dello
       stesso force layout (orbita, radiale, separato): si premeva LAYOUT tre
       volte per arrivare alla vista che si voleva davvero. Ora i tre passi
       sono i tre MOTORI della vista studio, che è dove si legge una mappa.
       ⚠️ Orbita, radiale, separato, personale e i layout salvati NON sono
       più nel ciclo. I layout salvati restano raggiungibili dal gestore dei
       layout (il bottone FISSA); orbita/radiale/separato/personale perdono
       il loro ingresso — kill-switch `mappai_layout_ciclo_storico='1'` per
       rimettere il ciclo di prima finché non si decide dove vivono. */
    const cicloCorto = studioOn && window.MappAIStudioLayouts
        && localStorage.getItem('mappai_layout_ciclo_storico') !== '1';
    if (cicloCorto) {
        // la decisione è pura e sta in mappai-studio-layouts.js: qui solo l'effetto
        const passo = window.MappAIStudioLayouts.cicloStudio(
            appState.layoutMode, wasStudio ? window.MappAIStudioView.profile().mode : null);
        appState.layoutMode = passo.passo;
        if (passo.passo === 'studio') window.MappAIStudioView.setMotore(passo.motore);
        if (wasStudio && passo.passo !== 'studio') window.MappAIStudioView.exit(true);
        window.updateLayoutButtonLabel();
        if (passo.passo === 'studio') {
            // già dentro: `setMotore` ha già ridisegnato, non si rimonta l'overlay
            if (!wasStudio) window.MappAIStudioView.enter();
        } else {
            window.applyLayoutForces();
        }
        return;
    }

    /* Ciclo storico (kill-switch): Default -> Orbit -> Radiale/Separato ->
       Studio -> Personale. I «layout salvati» sono usciti dal giro il 16/8
       insieme a FISSA, che li creava: senza di lei non se ne fanno di nuovi, e
       un passo che esiste solo per chi ne aveva già è un passo che quasi
       nessuno incontra. Un progetto vecchio che porta ancora `custom_…` cade
       nell'ultimo ramo e torna al layout libero. */
    if (appState.layoutMode === 'default') {
        appState.layoutMode = 'orbit';
    } else if (appState.layoutMode === 'orbit') {
        appState.layoutMode = isMindmap ? 'radial' : 'separated';
    } else if (appState.layoutMode === 'radial' || appState.layoutMode === 'separated') {
        if (studioOn) appState.layoutMode = 'studio';
        else if (hasSnapshot) appState.layoutMode = 'personal';
        else appState.layoutMode = 'default';
    } else if (appState.layoutMode === 'studio') {
        appState.layoutMode = hasSnapshot ? 'personal' : 'default';
    } else {
        appState.layoutMode = 'default';
    }

    // Transizioni della vista studio: smonta uscendo, monta entrando.
    if (wasStudio && appState.layoutMode !== 'studio' && window.MappAIStudioView) {
        // `true` = uscita VOLONTARIA: qui il docente ha premuto LAYOUT e ha
        // lasciato la vista studio, quindi riaprendo l'app non deve ritrovarla.
        window.MappAIStudioView.exit(true);
    }

    // Applica logic layout
    if (appState.layoutMode === 'personal') window.applyPinnedLayout();

    window.updateLayoutButtonLabel();

    if (appState.layoutMode === 'studio') {
        // l'overlay disegna da sé; il force sotto resta congelato
        window.MappAIStudioView.enter();
    } else if (appState.layoutMode !== 'personal') {
        window.applyLayoutForces();
    } else {
        simulation.alpha(0.3).restart();
    }
};

/* L'etichetta del bottone LAYOUT, estratta da `toggleLayout` (12/8): la deve
   scrivere anche chi RIENTRA nella vista studio da solo all'apertura di una
   mappa, e un secondo posto che la calcola sarebbe un secondo posto da tenere
   allineato al ciclo. */
window.updateLayoutButtonLabel = function () {
    const btn = document.getElementById('card-btn-layout');
    const span = document.getElementById('layout-label-text');
    if (!btn || !span) return;
    if (appState.layoutMode !== 'default') {
        btn.classList.add('bg-indigo-100', 'text-indigo-600');
        btn.classList.remove('bg-slate-100', 'text-slate-600');
        if (appState.layoutMode === 'separated') span.innerText = 'SEPARATO';
        if (appState.layoutMode === 'radial') span.innerText = 'RADIALE';
        if (appState.layoutMode === 'orbit') span.innerText = 'ORBITA';
        if (appState.layoutMode === 'personal') span.innerText = 'PERSONAL';
        /* Col ciclo corto i passi sono i motori: il bottone dice ALBERO,
           FASCI o DAG — «STUDIO» per tutti e tre non direbbe dove si è, e il
           passo successivo resterebbe da indovinare. */
        if (appState.layoutMode === 'studio') {
            let nome = 'STUDIO';
            try {
                const SV = window.MappAIStudioView;
                if (SV && SV.nomeMotore) nome = String(SV.nomeMotore(SV.profile().mode)).toUpperCase();
            } catch (e) { /* il nome generico basta */ }
            span.innerText = nome;
        }
    } else {
        btn.classList.remove('bg-indigo-100', 'text-indigo-600');
        btn.classList.add('bg-slate-100', 'text-slate-600');
        /* Il passo libero si chiama MAPPA, non «LAYOUT» (16/8): col ciclo corto
           i quattro passi sono quattro viste, e tre dicono il loro nome. Un
           passo che dice il nome del BOTTONE invece del nome della vista
           lasciava indovinare che cosa si stia guardando — ed è lo stesso nome
           che porta il bottone nel pannello della Vista studio. */
        span.innerText = 'MAPPA';
    }
};

window.applyLayoutForces = function () {
    if (!simulation) return;

    // reset forces first
    simulation.force("radial", null);
    simulation.force("x", null);
    simulation.force("y", null);

    if (appState.layoutMode === 'radial') {
        simulation.force("radial", d3.forceRadial(d => d.level * 180, 0, 0).strength(0.8));
        simulation.force("charge", d3.forceManyBody().strength(-400 * forceChargeMult));
    } else if (appState.layoutMode === 'separated') {
        simulation.force("charge", d3.forceManyBody().strength(d => (d.level === 0 || d.degree > 3) ? -2500 * forceChargeMult : -300 * forceChargeMult));
    } else if (appState.layoutMode === 'orbit') {
        simulation.force("radial", d3.forceRadial(d => (d.group || 1) * 150, 0, 0).strength(0.8));
        simulation.force("charge", d3.forceManyBody().strength(-400 * forceChargeMult));
    } else {
        simulation.force("charge", d3.forceManyBody().strength(d => (d.level === 0 ? -800 : -200) * forceChargeMult));
    }

    simulation.alpha(1).restart();
}

/* TESTO: mostra o nasconde le parole sugli archi. Una cosa sola (16/8) —
   prima consultava anche la lente delle famiglie di relazione, che è uscita
   con lei: un bottone che a volte spegne le etichette e a volte azzera un
   filtro non dice mai che cosa sta per fare. */
/* Il testo di una parola-legame secondo il modo. La regola del troncamento è
   quella della vista studio (`MappAIStudioDraw.CAP_REL`), letta a runtime: due
   tabelle darebbero due lunghezze diverse per la stessa parola. */
function _testoRel(rel, modo) {
    if (!rel || modo === 'off') return '';
    const D = window.MappAIStudioDraw;
    const cap = (D && D.CAP_REL && D.CAP_REL[modo]) || (modo === 'short' ? 14 : 40);
    return rel.length > cap ? rel.slice(0, cap - 1) + '…' : rel;
}

window.setRelLabelMode = function (modo) {
    if (modo !== 'off' && modo !== 'short' && modo !== 'full') return;
    relLabelMode = modo;
    try { localStorage.setItem('mappai_map_rel_labels', modo); } catch (e) { }
    d3.select("#d3-container").classed("labels-hidden", modo === 'off');
    if (g) g.selectAll("text.link-label").text(d => _testoRel(d.rel, modo));
    window.aggiornaBottoneTesto();
    const seg = document.querySelector('[data-sv-map-seg="labels"]');
    if (seg && window.MappAIStudioView && window.MappAIStudioView.buildControls) {
        window.MappAIStudioView.buildControls();
    }
};

/* Il bottone TESTO dice lo STATO, come fa LAYOUT: «NO», «BREVI», «INTERE».
   Un bottone che si chiama sempre allo stesso modo su tre stati lascia
   indovinare che cosa succederà al clic. */
window.aggiornaBottoneTesto = function () {
    const btn = document.getElementById('card-btn-labels');
    const span = document.getElementById('labels-label-text');
    if (!btn) return;
    /* Dentro una vista di studio comanda il profilo di quella vista: il bottone
       deve dire che cosa si vede ADESSO, non che cosa farebbe il canvas sotto. */
    const SV = window.MappAIStudioView;
    const modo = (SV && SV.labelsCorrenti && SV.labelsCorrenti()) || relLabelMode;
    const spento = modo === 'off';
    if (spento) { btn.classList.remove('bg-slate-100', 'text-slate-600'); btn.classList.add('bg-red-50', 'text-red-500'); }
    else { btn.classList.remove('bg-red-50', 'text-red-500'); btn.classList.add('bg-slate-100', 'text-slate-600'); }
    if (span) {
        const t = (k, f) => (window.t ? window.t(k, f) : f);
        span.innerText = (spento ? t('sv_no', 'no')
            : modo === 'short' ? t('sv_brevi', 'brevi') : t('sv_intere', 'intere')).toUpperCase();
    }
};

/* Il ciclo del bottone TESTO: no → brevi → intere. Agisce su QUELLO CHE SI
   STA GUARDANDO — nella vista studio sul profilo di quella vista, sulla mappa
   libera sul canvas. Un bottone che tocca sempre il canvas mentre a schermo
   c'è l'overlay a card sembrerebbe non fare niente. */
window.toggleLabels = function () {
    const giro = { off: 'short', short: 'full', full: 'off' };
    const SV = window.MappAIStudioView;
    if (SV && SV._state && SV._state.active && SV.cicloLabels) { SV.cicloLabels(giro); return; }
    window.setRelLabelMode(giro[relLabelMode] || 'off');
}

window.updateDegreeStats = function () {
    let deg = {};
    appState.db.nodes.forEach(n => deg[n.id] = 0);
    appState.db.links.forEach(l => {
        let sid = typeof l.source === 'object' ? l.source.id : l.source;
        let tid = typeof l.target === 'object' ? l.target.id : l.target;
        if (deg[sid] !== undefined) deg[sid]++;
        if (deg[tid] !== undefined) deg[tid]++;
    });
    appState.db.nodes.forEach(n => n.degree = deg[n.id]);
    let maxDeg = Math.max(...Object.values(deg), 0);

    const slider = document.getElementById('node-filter-slider');
    if (slider) {
        slider.max = maxDeg;
        slider.value = 0;
    }
    const display = document.getElementById('filter-val-display');
    if (display) display.innerText = `0`;
}

window.applyVisualFilters = function () {
    const minLinkSlider = document.getElementById('node-filter-slider');
    const minDegree = minLinkSlider && !minLinkSlider.closest('.hidden') ? (parseInt(minLinkSlider.value) || 0) : 0;

    const levelSlider = document.getElementById('level-slider');
    const maxLvl = (levelSlider && !levelSlider.closest('.hidden')) ? parseInt(levelSlider.value) : 5;

    /* ⚠️ Lo `.classed("dimmed", …)` di queste due catene NON è un residuo del
       pathfinder da cancellare con lui (16/8): l'espressione cominciava con
       `pathfinderActive &&`, quindi a pathfinder spento — cioè sempre, tranne
       nei due clic di quella modalità — valeva `false` e SPEGNEVA lo
       sbiadimento. È da lì che l'evidenziazione da clic su un nodo (ui-canvas)
       e quella dell'albero (ui-modals) si azzeravano muovendo lo slider dei
       livelli. Tolta l'espressione, il reset resta scritto a chiare lettere:
       togliere il pathfinder non deve cambiare che cosa fanno i filtri. */
    g.selectAll(".node-group")
        .classed("hidden", d => {
            if (d.level > maxLvl) return true;
            if (d.degree < minDegree) return true;
            return false;
        })
        .classed("dimmed", false);

    g.selectAll(".link-group")
        .classed("hidden", d => {
            let s = typeof d.source === 'object' ? d.source : appState.db.nodes.find(n => n.id === d.source);
            let t = typeof d.target === 'object' ? d.target : appState.db.nodes.find(n => n.id === d.target);
            if (!s || !t) return true;

            if (Math.max(s.level, t.level) > maxLvl) return true;

            let sDeg = s.degree || 0;
            let tDeg = t.degree || 0;
            if (sDeg < minDegree || tDeg < minDegree) return true;

            return false;
        })
        .classed("dimmed", false);
}

/* La scritta a destra dello slider dei livelli. «tutti» quando la manopola è
   in fondo, «0–N» altrimenti: la stessa lingua del pannello della Vista studio
   — e la stessa funzione la scrive in tutti e due i posti, così non possono
   dire due cose diverse dello stesso stato. */
window.aggiornaScrittaLivelli = function () {
    const sl = document.getElementById('level-slider');
    if (!sl) return;
    const max = parseInt(sl.max) || 5, val = parseInt(sl.value);
    const testo = (val >= max) ? (window.t ? window.t('sv_tutti', 'tutti') : 'tutti') : ('0–' + val);
    const out = document.getElementById('level-slider-val');
    if (out) out.textContent = testo;
    /* I gemelli nella sidebar: quello della vista Mappa (stessa scala, si copia
       il numero) e quello delle viste di studio (scala DIVERSA — profondità
       topologica — quindi si copia solo la scritta, il valore lo tiene il
       profilo di quella vista). */
    const g2 = document.querySelector('[data-sv-map="depth"]');
    if (g2) { g2.max = max; g2.value = val; }
    const o2 = document.getElementById('sv-map-depth-out');
    if (o2) o2.textContent = testo;
};

window.onLevelSliderInput = function (val) {
    window.aggiornaScrittaLivelli();
    window.applyVisualFilters();
    /* Lo stesso slider governa anche le viste di studio (16/8): là non nasconde
       i nodi, RICALCOLA il layout sul sottografo — due effetti diversi, ma una
       domanda sola («fino a che livello guardo»), quindi una leva sola. */
    const SV = window.MappAIStudioView;
    if (SV && SV.adottaLivello) { try { SV.adottaLivello(); } catch (e) { } }
}

window.updateFilter = function (val) {
    document.getElementById('filter-val-display').innerText = val;
    window.applyVisualFilters();
}

// ── Visibilità Link (cycle 3 stati) ────────────────────────────────────────

const LINK_VIS_STATES = {
    all:       { icon: 'network',  label: 'LINK',  tooltip: 'Tutti i link visibili (click per nascondere cross-link)',  bg: '',           color: '' },
    hierarchy: { icon: 'git-fork', label: 'TREE',  tooltip: 'Solo gerarchia (click per vedere solo cross-link)',         bg: '#dbeafe',    color: '#2563eb' },
    cross:     { icon: 'shuffle',  label: 'CROSS', tooltip: 'Solo cross-link (click per tornare a tutti)',               bg: '#fef3c7',    color: '#d97706' }
};
const LINK_VIS_CYCLE = ['all', 'hierarchy', 'cross'];

/* Il PATHFINDER è stato pensionato il 17/8, dopo che il 16/8 il bottone PATH era
   uscito dalla barra della mappa. Con lui se ne vanno `pathfinderActive`,
   `pathfinderState`, `calculatePath` (una BFS fra due nodi), il ramo di
   `handleBackgroundClick` che gli riservava il clic sullo sfondo, il ramo di
   `handleNodeClick` in `mappai-ui-canvas.js` che raccoglieva i due estremi e le
   due regole `.pathfinder-active` in `style.css`. Restava codice raggiungibile
   solo dalla console: un secondo modo di selezionare nodi che nessuna superficie
   sapeva più accendere. La storia sta in git. */

function handleBackgroundClick() {
    if (window.mergeState && window.mergeState.active) window.cancelMergeMode();
    if (window.relinkState && window.relinkState.active) window.cancelRelinkMode();
    if (linkingState.active) { linkingState.active = false; document.getElementById('mode-hint').classList.add('hidden'); }

    currentNode = null;
    g.selectAll(".node-group, .link-group").classed("dimmed", false).classed("highlighted", false);
    document.getElementById('node-details').innerHTML = `<div class="text-center text-slate-400 mt-12"><i data-lucide="scan-search" class="mx-auto h-12 w-12 mb-4"></i><h2 class="text-md font-bold">Nessun nodo selezionato</h2></div>`;
    window.safeCreateIcons();
    hideContextMenu();
}

// Override renderGraph per chiamare updateStudyStats automaticamente
const originalRenderGraph = renderGraph;
renderGraph = function () {
    if (typeof originalRenderGraph === 'function') originalRenderGraph();
    window.updateStudyStats();
    StorageManager.saveCurrentProject();
};
