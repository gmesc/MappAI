// MAPPAI_PROVA_LEGAMI=1 node --test tests/spiegazione-electron.test.js
// Renderer di Docente con un profilo vuoto e la rete disattivata.
// Il giro a disco con gli IPC reali è in spiegazione-relazioni.test.js.
const path = require('node:path');
const assert = require('node:assert/strict');

async function percorso() {
    const attendi = async trova=>{
        for (let i=0; i<100; i++) {
            const v=trova();
            if (v) return v;
            await new Promise(r=>setTimeout(r,60));
        }
        throw Error('Passaggio mancante '+trova);
    };
    const spiegazione='Il vento sposta i semi.\n<img src=x onerror="window.allarme=true"> & "sole"';
    const mappa={nodes:[
        {id:'r0',label:'I semi',level:0,group:0,x:0,y:-180},
        {id:'a1',label:'Trasporto',level:1,group:1,x:0,y:0,parent:'r0'},
        {id:'p2',label:'vento',level:2,group:1,x:-100,y:180,parent:'a1'},
        {id:'p3',label:'semi',level:null,group:1,x:300,y:180},
        {id:'p4',label:'albero',level:null,group:1,x:100,y:180}
    ],links:[
        {id:'l1',source:'r0',target:'a1',rel:'',relNone:true,isCross:false},
        {id:'l2',source:'a1',target:'p2',rel:'avviene con il',explanation:spiegazione,isCross:false},
        {id:'l3',source:'p2',target:'p3',rel:'',relNone:true,explanation:'Sono leggeri.',isCross:true}
    ],extractionMode:'mindmap',rootNodeLabel:'I semi',sourcesDict:{}};
    // Come nella cartella esportata da Studente, le posizioni sono fissate.
    for (const n of mappa.nodes) {
        n.fx=n.savedX=n.x;
        n.fy=n.savedY=n.y;
    }
    let copia;
    window.electronAPI = {
        loadVault: async()=>({success:true,data:structuredClone(mappa)}),
        saveVault: async o=>{copia=structuredClone(o.mapData);return {success:true};},
        getAllVaults:async()=>[],readVaultFile:async()=>({ok:false}),
        saveVaultFile:async()=>({ok:true}),saveMapJSON:async()=>({success:true})
    };
    await window.directLoadVault('Mappe/Generico/Prova');
    const q = s=>document.querySelector(s);
    await attendi(()=>q('#map-svg .spiegazione-legame'));
    const studio=window.MappAIStudioView;
    if (!studio._state.active) studio.enter(true);
    Object.assign(studio.profile(),{mode:'dag',set:'all',labels:'off'});
    studio.render();
    const esiti=[];
    const visteRaggiungibili = () => [...new Set([...document.querySelectorAll('.spiegazione-legame[tabindex="0"]')]
        .map(n=>n.ownerSVGElement.id))];
    const viste=[visteRaggiungibili()];
    studio.openFocus('p2','vicini');
    viste.push(visteRaggiungibili());
    studio.closeFocus();
    viste.push(visteRaggiungibili());
    for (const [vista,tasto,parola] of [['studio-svg','Enter','Trasporto'],['map-svg',' ','semi']]) {
        if (vista==='map-svg') {
            studio.exit();
            await new Promise(r=>setTimeout(r,480));
        }
        const trova=()=>[...document.querySelectorAll('#'+vista+' .spiegazione-legame')];
        const b=await attendi(()=>trova().find(e=>e.getAttribute('aria-label').includes(parola)));
        if (vista==='map-svg') {
            const r=b.getBoundingClientRect();
            const bersaglio=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
            if (!b.contains(bersaglio)) throw Error('La spiegazione è coperta.');
        }
        b.focus();
        b.dispatchEvent(new KeyboardEvent('keydown',{key:tasto,bubbles:true,cancelable:true}));
        const scheda=await attendi(()=>q('[data-spiegazione-legame]'));
        const testo=scheda.querySelector('[data-sez="spiegazione"] .mm-testo');
        esiti.push([trova().length,testo.textContent,testo.childElementCount]);
        scheda.querySelector('.mm-close').click();
        await attendi(()=>!q('[data-spiegazione-legame]'));
    }
    void MappAILinkEditor.open(appState.db.links[1]);
    const box=await attendi(()=>q('[data-link-editor]'));
    const letto=box.querySelector('[data-sez="spiegazione"] .mm-testo').textContent;
    const campo=box.querySelector('[data-campo="relation"]');
    campo.value='si deve al';
    campo.dispatchEvent(new Event('input',{bubbles:true}));
    box.querySelector('[data-azione="save"]').click();
    await attendi(()=>copia && !q('[data-link-editor]'));
    viste.push(visteRaggiungibili());
    return {esiti,viste,letto,spiegazione,copia:copia.links[1].explanation,rel:copia.links[1].rel,
        errore:!!window.allarme,libero:copia.nodes.find(n=>n.id==='p3').level};
}

async function electron() {
    const {app,BrowserWindow,session}=require('electron');
    app.disableHardwareAcceleration();
    app.setPath('userData',process.env.MAPPAI_PROFILO_PROVA);
    app.setPath('sessionData',process.env.MAPPAI_PROFILO_PROVA);
    await app.whenReady();
    session.defaultSession.webRequest.onBeforeRequest((r,f)=>f({cancel:! /^(file:|data:|blob:|about:)/.test(r.url)}));
    session.defaultSession.setPermissionRequestHandler((a,b,rispondi)=>rispondi(false));
    const finestra=new BrowserWindow({show:false,width:1320,height:920,
        webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});
    finestra.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    await finestra.loadFile(path.join(__dirname,'../public/index.html'));
    await new Promise(r=>setTimeout(r,800));
    const r=await finestra.webContents.executeJavaScript('('+percorso.toString()+')()');
    assert.deepEqual(r.esiti,[[2,r.spiegazione,0],[2,'Sono leggeri.',0]]);
    assert.deepEqual(r.viste,[['studio-svg'],['sv-focus-svg'],['studio-svg'],['map-svg']]);
    assert.equal(r.letto,r.spiegazione);
    assert.equal(r.copia,r.spiegazione);
    assert.equal(r.rel,'si deve al');
    assert.equal(r.errore,false);
    assert.equal(r.libero,null);
    app.exit(0);
}

if (process.versions.electron && process.env.MAPPAI_PROFILO_PROVA) {
    electron().catch(e=>{console.error(e);require('electron').app.exit(1);});
} else {
    const {test} = require('node:test');
    test('Electron · Studio e mappa libera mostrano solo spiegazioni in testo semplice anche senza etichette',
        {skip:process.env.MAPPAI_PROVA_LEGAMI!=='1'},t=>{
            const fs=require('node:fs'), os=require('node:os');
            const profilo=fs.mkdtempSync(path.join(os.tmpdir(),'mappai-prova-legami-'));
            t.after(()=>fs.rmSync(profilo,{recursive:true,force:true}));
            require('node:child_process').execFileSync(require('electron'),
                ['--disable-background-networking','--user-data-dir='+profilo,__filename],
                {timeout:35000,env:{...process.env,MAPPAI_PROFILO_PROVA:profilo},stdio:'pipe'});
        });
}
