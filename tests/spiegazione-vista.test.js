const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Layout = require('../public/js/mappai-studio-layouts');
const Modale = require('../public/js/mappai-modal-core');

function avvia(spento=false) {
    const schede=[];
    const window = { MappAIModal:{open(s){schede.push(s);return Promise.resolve();}} };
    const localStorage = {getItem:k=>k==='mappai_spiegazioni_legami' && spento ? '0' : null};
    const nodi = [{id:'r0',label:'Il vento'}, {id:'p2',label:'i semi'}];
    const legame = {id:'a',source:'r0',target:'p2',rel:'trasporta',explanation:'<svg onload="test()">\nIl seme è leggero.'};
    const appState = {db:{nodes:nodi,links:[legame]}};
    vm.runInNewContext(fs.readFileSync(require.resolve('../public/js/mappai-d3-render.js'),'utf8'),{window,localStorage,appState});
    return {ui:window.MappAISpiegazioni,nodi,legame,schede};
}

test('Il legame si legge dal verso originale anche se Studio lo ha invertito per il disegno',()=>{
    const {ui,legame,nodi}=avvia();
    const archi=Layout.edgeList([legame,{...legame,id:'b',rel:'',relNone:true,isCross:true}]);
    assert.equal(archi[0].explanation,legame.explanation);
    assert.equal(archi[1].ref.relNone,true);
    const invertito={...archi[0],s:'p2',t:'r0',reversed:true};
    const schema=ui.scheda(invertito,nodi);
    assert.equal(Modale.validaSchema(schema).ok,true);
    assert.equal(schema.sezioni[0].testo,'Il vento → trasporta → i semi');
    assert.equal(schema.sezioni[1].testo,legame.explanation);
    assert.equal(ui.scheda(archi[1],nodi).sezioni[0].testo,'Il vento → i semi');
    const d3={...legame,source:nodi[0],target:nodi[1]};
    assert.equal(ui.scheda(d3,nodi).sezioni[0].testo,schema.sezioni[0].testo);
    assert.ok(!('explanation' in archi[0].ref),'il testo non entra nella chiave di modifica del legame');
});

test('Nessun segno per mappe vecchie, valori non testuali, ponti Jigsaw o interruttore spento',()=>{
    const {ui,nodi,legame} = avvia();
    for (const explanation of [undefined,null,0,false,' ',{},['testo']]) {
        const l={...legame,explanation,justification:'giustificazione'};
        assert.equal(ui.scheda(l,nodi),null);
        assert.equal(Object.hasOwn(Layout.edgeList([l])[0],'explanation'),false);
    }
    assert.equal(ui.scheda({...legame,isBridge:true},nodi),null);
    assert.equal(avvia(true).ui.scheda(legame,nodi),null);
});

test('Il comando di lettura è un pulsante. Invio e Spazio aprono la spiegazione senza editare il legame',async()=>{
    const {ui,nodi,legame,schede} = avvia();
    class Elemento {
        attr(k,v){this[k]=v;return this;}
        style(){return this;}
        on(k,v){this[k.split('.')[0]]=v;return this;}
        append(){return new Elemento();}
        text(){return this;}
        node(){return this;}
    }
    const segno=ui.pulsante(new Elemento(),legame,nodi);
    assert.equal(segno.role,'button');
    assert.equal(+segno.tabindex,0);
    assert.match(segno['aria-label'],/Il vento.*trasporta.*i semi/);
    for (const key of ['Tab','Enter',' ']) {
        await segno.keydown({key,preventDefault(){},stopPropagation(){}});
    }
    await segno.click({preventDefault(){},stopPropagation(){}});
    assert.equal(schede.length,3);
    assert.ok(schede.every(s=>s.sezioni[1].testo===legame.explanation));
    assert.equal(legame.rel,'trasporta');
});

test('Una parola fra due concetti non copre la spiegazione. La linea resta dritta se è libera',()=>{
    const {ui}=avvia();
    const a={id:'a',x:114,y:195},b={id:'b',x:-342,y:195};
    const legame={source:a,target:b,isCross:true,explanation:'Il consiglio decide le imposte.'};
    const nodi=[a,b,{id:'c',x:-114,y:195}];
    const raggio=()=>30;
    assert.equal(ui.curvatura(legame,[a,b],raggio),0);
    assert.equal(ui.curvatura({...legame,explanation:undefined},nodi,raggio),0);
    const spostamento=ui.curvatura(legame,nodi,raggio);
    assert.ok(Math.abs(spostamento)>=30+22);
    assert.ok(Number.isFinite(spostamento));
    assert.deepEqual(nodi.map(n=>n.y),[195,195,195]);
    assert.equal(ui.curvatura({...legame,source:b,target:b},nodi,raggio),0);
    assert.equal(avvia(true).ui.curvatura(legame,nodi,raggio),0);
});
