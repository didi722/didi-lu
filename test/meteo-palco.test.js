'use strict';
// La grandine nel simulatore (docs/meteo-palco.js): lo schermo di Showdown non la anima, il sito sì. Le particelle (con un finto contesto di canvas) e il controllo del meteo
// (compare con la grandine, si dissolve quando finisce) con un finto documento e un orologio a mano.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../docs/meteo-palco.js');

const leggi = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function contestoFinto() {
    const chiamate = { nonIntere: 0, lampi: 0, dimensioni: new Set() };
    const conta = nome => (...a) => { chiamate[nome] = (chiamate[nome] || 0) + 1; if (a.some(x => typeof x === 'number' && !Number.isFinite(x))) chiamate.NaN = (chiamate.NaN || 0) + 1; };
    const gradiente = () => ({ addColorStop() {} });
    // fillRect è il solo disegno della grandine (pixel art: quadratini interi): si guarda che le coordinate siano intere e che larghezze e altezze siano quelle attese
    const fillRect = (x, y, w, h) => {
        chiamate.fillRect = (chiamate.fillRect || 0) + 1;
        if ([x, y, w, h].some(v => !Number.isFinite(v))) chiamate.NaN = (chiamate.NaN || 0) + 1;
        if ([x, y, w, h].some(v => !Number.isInteger(v))) chiamate.nonIntere++;
        if (w === h) chiamate.dimensioni.add(w);
        if (h === 1 && w >= 4) chiamate.lampi++;           // la linea bianca che lampeggia dove un chicco tocca terra
    };
    return new Proxy({ chiamate, createLinearGradient: gradiente, createRadialGradient: gradiente, fillRect }, {
        get: (t, k) => (k in t ? t[k] : conta(k)),
        set: () => true
    });
}

test('grandine: pixel art — quadratini interi (mai sfumature) in tre grandezze, lampi e schizzi a terra, mai un numero non valido', () => {
    const ctx = contestoFinto();
    const e = M.grandine({ w: 147, h: 120 });
    let t = 0;
    for (let i = 0; i < 400; i++) { t += 0.016; e.frame(ctx, 0.016, t); }
    assert.equal(ctx.chiamate.NaN || 0, 0, 'tutte le misure sono numeri');
    assert.equal(ctx.chiamate.nonIntere, 0, 'ogni quadratino è su un pixel intero: niente mezzi pixel, niente sfumature');
    assert.ok(ctx.chiamate.fillRect > 400 * 120, 'molti chicchi a ogni fotogramma, con scia e ombra');
    assert.deepEqual([...ctx.chiamate.dimensioni].filter(d => d <= 3).sort(), [1, 2, 3], 'lontani da 1 pixel, medi da 2, vicini da 3');
    assert.ok(ctx.chiamate.lampi > 20, 'con il tempo i chicchi arrivano a terra e fanno il lampo');
    for (const vietato of ['arc', 'ellipse', 'stroke', 'beginPath']) assert.equal(ctx.chiamate[vietato] || 0, 0, `niente ${vietato}: non si disegnano cerchi né linee morbide`);
});

test('grandine: funziona a ogni misura (anche una tela piccola) e con salti di tempo grandi; più grande è la tela più chicchi ci sono', () => {
    const conta = (w, h) => {
        const ctx = contestoFinto();
        const e = M.grandine({ w, h });
        for (let i = 0; i < 50; i++) e.frame(ctx, i % 5 === 0 ? 0.05 : 0.01, i);
        assert.equal(ctx.chiamate.NaN || 0, 0, `${w}x${h}`);
        assert.equal(ctx.chiamate.nonIntere, 0, `${w}x${h}: pixel interi`);
        return ctx.chiamate.fillRect;
    };
    const piccola = conta(40, 30), media = conta(147, 120), grande = conta(300, 240);
    assert.ok(piccola > 0);
    assert.ok(media > piccola && grande >= media, 'il numero dei chicchi segue la grandezza della tela (fino a un tetto)');
});

// ---- il controllo del meteo, con un documento finto ----
function ambiente() {
    const orologio = { cb: new Map(), prossimo: 1, ora: 0 };
    const raf = [];
    const elemento = () => {
        const classi = new Set();
        return { classList: { add: c => classi.add(c), remove: c => classi.delete(c), contains: c => classi.has(c) }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.tolto = true; this.genitore = null; }, getContext: () => contestoFinto(), width: 0, height: 0, className: '' };
    };
    const contenitore = { clientWidth: 440, clientHeight: 360, figli: [], getBoundingClientRect: () => ({ width: 440 }), appendChild(c) { c.genitore = this; this.figli.push(c); } };
    const win = {
        matchMedia: () => ({ matches: false }), devicePixelRatio: 1, performance: { now: () => orologio.ora },
        setInterval: (f, ms) => { const id = orologio.prossimo++; orologio.cb.set(id, { f, ms, tipo: 'i' }); return id; },
        clearInterval: id => orologio.cb.delete(id),
        setTimeout: (f, ms) => { const id = orologio.prossimo++; orologio.cb.set(id, { f, ms, tipo: 't' }); return id; },
        requestAnimationFrame: f => { raf.push(f); return raf.length; },
        cancelAnimationFrame: () => {}
    };
    const doc = { hidden: false, createElement: () => elemento() };
    const passa = () => { for (const [id, v] of [...orologio.cb]) { if (v.tipo === 't') orologio.cb.delete(id); v.f(); } };      // scatta tutti i timer (gli intervalli restano)
    const fotogrammi = n => { for (let i = 0; i < n; i++) { orologio.ora += 16; const lista = raf.splice(0); lista.forEach(f => f(orologio.ora)); } };
    return { doc, win, contenitore, passa, fotogrammi };
}

test('collega: con la grandine compare un canvas nel palco (si accende con la dissolvenza), quando finisce si dissolve e si toglie', () => {
    const a = ambiente();
    let meteo = '';
    const m = M.collega({ doc: a.doc, win: a.win, contenitore: a.contenitore, meteo: () => meteo });
    assert.equal(a.contenitore.figli.length, 0, 'senza grandine niente');
    meteo = 'raindance';
    a.passa();
    assert.equal(a.contenitore.figli.length, 0, 'un altro meteo non lo accende');
    meteo = 'hail';
    a.passa();
    assert.equal(a.contenitore.figli.length, 1);
    const canvas = a.contenitore.figli[0];
    assert.equal(canvas.className, 'mp-canvas');
    assert.equal(canvas.attrs['aria-hidden'], 'true');
    a.fotogrammi(3);
    assert.ok(canvas.classList.contains('acceso'), 'dissolvenza in entrata');
    assert.equal(canvas.width, Math.round(440 / 3), 'la tela è piccola, un terzo del palco: il browser la ingrandisce a pixel grossi');
    assert.equal(canvas.height, 120);
    a.passa();
    assert.equal(a.contenitore.figli.length, 1, 'un solo canvas anche se il controllo ripassa');
    meteo = '';
    a.passa();      // la grandine è finita: si spegne (classe) e poi, al timer, si toglie
    assert.equal(canvas.classList.contains('acceso'), false);
    a.passa();
    assert.equal(canvas.tolto, true);
    // di nuovo grandine: un canvas nuovo
    meteo = 'hail';
    a.passa();
    assert.equal(a.contenitore.figli.length, 2);
    m.ferma();
    assert.equal(a.contenitore.figli[1].tolto, true, 'ferma() toglie tutto');
});

test('collega: non lancia mai (senza contenitore, con un meteo che dà errore, con "riduci movimento")', () => {
    const a = ambiente();
    assert.doesNotThrow(() => M.collega({ doc: a.doc, win: a.win, contenitore: null, meteo: () => 'hail' }).ferma());
    assert.doesNotThrow(() => M.collega({ doc: a.doc, win: a.win, contenitore: a.contenitore, meteo: () => { throw new Error('x'); } }));
    const b = ambiente();
    b.win.matchMedia = () => ({ matches: true });
    M.collega({ doc: b.doc, win: b.win, contenitore: b.contenitore, meteo: () => 'hail' });
    assert.equal(b.contenitore.figli.length, 1, 'anche con "riduci movimento" c\'è, ma fermo');
});

test('battle.html e battle-ui collegano la grandine al meteo vero della partita; il canvas sta dietro a lobby e cartelli e non prende i clic', () => {
    assert.match(leggi('docs/battle.html'), /<script src="meteo-palco\.js"><\/script>/);
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /self\.MeteoPalco\.collega\(\{ doc: document, win: window, contenitore: \$\('palco'\), meteo: \(\) => \(scena && scena\.battle && scena\.battle\.weather\) \|\| '' \}\)/);
    const css = leggi('docs/style-battle.css');
    assert.match(css, /\.mp-canvas \{[^}]*z-index: 12[^}]*pointer-events: none[^}]*\}/);
    assert.match(css, /\.mp-canvas \{[^}]*image-rendering: pixelated[^}]*\}/, 'ingrandita senza sfumature');
    assert.match(css, /\.velo \{\s*position: absolute; inset: 0; z-index: 20;/, 'la lobby sta sopra');
});
