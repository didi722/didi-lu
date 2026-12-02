'use strict';
// La grandine nel simulatore (docs/meteo-palco.js): la base è il fondale di Showdown (lo stesso della neve), il sito ci aggiunge solo qualche granello che cade ogni tanto.
// I granelli (con un finto contesto di canvas) e il controllo del meteo (compare con la grandine, si dissolve quando finisce) con un finto documento e un orologio a mano.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../docs/meteo-palco.js');

const leggi = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function contestoFinto() {
    const chiamate = { nonIntere: 0, tinte: new Set(), rettangoli: 0 };
    const conta = nome => (...a) => { chiamate[nome] = (chiamate[nome] || 0) + 1; if (a.some(x => typeof x === 'number' && !Number.isFinite(x))) chiamate.NaN = (chiamate.NaN || 0) + 1; };
    // fillRect è il solo disegno dei granelli (pixel art: quadratini interi)
    const fillRect = (x, y, w, h) => {
        chiamate.rettangoli++;
        if ([x, y, w, h].some(v => !Number.isFinite(v))) chiamate.NaN = (chiamate.NaN || 0) + 1;
        if ([x, y, w, h].some(v => !Number.isInteger(v))) chiamate.nonIntere++;
    };
    return new Proxy({ chiamate, fillRect }, {
        get: (t, k) => (k in t ? t[k] : conta(k)),
        set: (t, k, v) => { if (k === 'fillStyle' && typeof v === 'string') chiamate.tinte.add(v); return true; }
    });
}

// Math.random con un seme (per prove ripetibili)
function conSeme(seme, prova) {
    const vero = Math.random;
    let n = seme;
    Math.random = () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };
    try { return prova(); } finally { Math.random = vero; }
}

// fa girare i granelli per `secondi` e dice quanti ne sono partiti, quanti ce n'erano al massimo e in media, e quanti pixel si sono disegnati al massimo in un fotogramma
function simula(w, h, secondi, dt = 0.016) {
    return conSeme(12345, () => {
        const e = M.grandine({ w, h });
        const ctx = contestoFinto();
        let partiti = 0, massimo = 0, somma = 0, fotogrammi = 0, prima = 0, piuRettangoli = 0, t = 0;
        for (let s = 0; s < secondi / dt; s++) {
            t += dt;
            const r0 = ctx.chiamate.rettangoli;
            e.frame(ctx, dt, t);
            piuRettangoli = Math.max(piuRettangoli, ctx.chiamate.rettangoli - r0);
            if (e.granelli.length > prima) partiti += e.granelli.length - prima;      // (se ne è nato uno e uno è caduto nello stesso fotogramma si perde: capita di rado)
            prima = e.granelli.length;
            massimo = Math.max(massimo, e.granelli.length);
            somma += e.granelli.length; fotogrammi++;
        }
        return { e, ctx, partiti, massimo, media: somma / fotogrammi, piuRettangoli };
    });
}

test('grandine: solo qualche granello alla volta, e uno ogni tanto (niente tempeste)', () => {
    const r = simula(142, 116, 60);
    assert.ok(r.partiti >= 25 && r.partiti <= 130, `circa uno-due al secondo, non decine: ${r.partiti} in un minuto`);
    assert.ok(r.massimo <= 6, `al più 6 insieme (${r.massimo})`);
    assert.ok(r.media < 3, `in media pochi (${r.media.toFixed(2)})`);
    assert.ok(r.piuRettangoli < 60, `pochi quadratini a fotogramma (${r.piuRettangoli}): niente velo, niente fondale`);
    // non si accumula niente
    assert.ok(r.e.granelli.length <= 6 && r.e.schizzi.length < 40);
});

test('grandine: ogni granello cade sulla diagonale dei giochi (un pixel di lato ogni due di altezza: da sinistra in alto a destra in basso), a terra fa un saltello e sparisce', () => {
    assert.equal(M.PENDENZA, 0.5);
    conSeme(7, () => {
        const e = M.grandine({ w: 142, h: 116 });
        const ctx = contestoFinto();
        let t = 0;
        // si aspetta il primo granello
        while (!e.granelli.length && t < 5) { t += 0.016; e.frame(ctx, 0.016, t); }
        assert.ok(e.granelli.length >= 1, 'il primo granello parte entro pochi secondi');
        const g = e.granelli[0];
        let controllati = 0;
        while (e.granelli[0] === g && e.schizzi.length === 0) {
            const x = g.x, y = g.y;
            t += 0.016; e.frame(ctx, 0.016, t);
            if (e.granelli[0] !== g) break;
            assert.ok(Math.abs((g.x - x) / (g.y - y) - 0.5) < 1e-9, 'un pixel di lato ogni due di altezza');
            assert.ok(g.x > x && g.y > y, 'verso destra e verso il basso');
            controllati++;
        }
        assert.ok(controllati > 20, 'cade per un po\'');
        assert.ok(e.schizzi.length >= 3, 'a terra: un saltello di pixel');
        assert.ok(e.schizzi.every(z => z.vy < 0), 'che salgono');
        for (let i = 0; i < 80; i++) { t += 0.016; e.frame(ctx, 0.016, t); }
        assert.ok(e.schizzi.length < 15, 'poi sparisce');
    });
});

test('grandine: pixel art — quadratini interi (mai sfumature) nelle tinte del ghiaccio, niente archi, niente gradienti, mai un numero non valido', () => {
    const r = simula(142, 116, 30);
    const c = r.ctx.chiamate;
    assert.equal(c.NaN || 0, 0, 'tutte le misure sono numeri');
    assert.equal(c.nonIntere, 0, 'ogni quadratino è su un pixel intero: niente mezzi pixel');
    assert.ok(c.rettangoli > 100);
    for (const tinta of c.tinte) assert.ok(['#ffffff', '#cde6ff', '#9ccdff', '#6ab4ff'].includes(tinta), `tinta ${tinta}`);
    assert.ok(c.tinte.has('#ffffff') && c.tinte.has('#9ccdff'), 'bianco e azzurro');
    for (const vietato of ['arc', 'ellipse', 'stroke', 'beginPath', 'createLinearGradient', 'createRadialGradient']) assert.equal(c[vietato] || 0, 0, `niente ${vietato}`);
});

test('grandine: funziona a ogni misura di tela (anche piccola) e con salti di tempo grandi; su un palco più grande ce ne possono essere di più, con un tetto', () => {
    for (const [w, h, tetto] of [[40, 30, 3], [142, 116, 6], [300, 240, 12], [900, 700, 12]]) {
        const r = simula(w, h, 40, 0.05);
        assert.equal(r.ctx.chiamate.NaN || 0, 0, `${w}x${h}`);
        assert.equal(r.ctx.chiamate.nonIntere, 0, `${w}x${h}: pixel interi`);
        assert.ok(r.massimo <= tetto, `${w}x${h}: al più ${tetto} (${r.massimo})`);
        assert.ok(r.partiti > 0, `${w}x${h}: ne parte qualcuno`);
    }
});

// ---- il controllo del meteo, con un documento finto ----
function ambiente() {
    const orologio = { cb: new Map(), prossimo: 1, ora: 0 };
    const raf = [];
    const classiDi = classi => ({ add: c => classi.add(c), remove: c => classi.delete(c), contains: c => classi.has(c) });
    const elemento = () => {
        const classi = new Set();
        return { classList: classiDi(classi), attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.tolto = true; this.genitore = null; }, getContext: () => contestoFinto(), width: 0, height: 0, className: '' };
    };
    // i fondali del meteo che lo schermo di Showdown mette nel palco (<div class="weather hailweather">): qui finti
    const fondali = [];
    // (un selettore di due classi, ".a.b", come quello che il sito usa)
    const trova = sel => { const m = /^\.([\w-]+)\.([\w-]+)$/.exec(sel); return m ? fondali.filter(e => e.classi.has(m[1]) && e.classi.has(m[2])) : []; };
    const contenitore = { clientWidth: 440, clientHeight: 360, figli: [], querySelectorAll: trova, getBoundingClientRect: () => ({ width: 440 }), appendChild(c) { c.genitore = this; this.figli.push(c); } };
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
    const fondale = nomi => { const classi = new Set(nomi); const e = { classList: classiDi(classi), classi }; fondali.push(e); return e; };
    return { doc, win, contenitore, passa, fotogrammi, fondale };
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

test('collega: il fondale di Showdown della grandine prende la classe della neve (anche se lo schermo lo rifà), con un altro meteo no', () => {
    const a = ambiente();
    let meteo = 'raindance';
    const pioggia = a.fondale(['weather', 'raindanceweather']);
    const grandine = a.fondale(['weather', 'hailweather']);
    M.collega({ doc: a.doc, win: a.win, contenitore: a.contenitore, meteo: () => meteo });
    assert.equal(grandine.classi.has('snowscapeweather'), false, 'senza grandine niente');
    meteo = 'hail';
    a.passa();
    assert.equal(grandine.classi.has('snowscapeweather'), true, 'la grandine ha il fondale della neve');
    assert.equal(pioggia.classi.has('snowscapeweather'), false, 'gli altri fondali non si toccano');
    // lo schermo di Showdown rifà il fondale (cambia la classe): la classe della neve si rimette
    grandine.classi.delete('snowscapeweather');
    a.passa();
    assert.equal(grandine.classi.has('snowscapeweather'), true);
});

test('collega: non lancia mai (senza contenitore, con un meteo che dà errore, con "riduci movimento": niente granelli, resta il fondale di Showdown)', () => {
    const a = ambiente();
    assert.doesNotThrow(() => M.collega({ doc: a.doc, win: a.win, contenitore: null, meteo: () => 'hail' }).ferma());
    assert.doesNotThrow(() => M.collega({ doc: a.doc, win: a.win, contenitore: a.contenitore, meteo: () => { throw new Error('x'); } }));
    const b = ambiente();
    b.win.matchMedia = () => ({ matches: true });
    const fondale = b.fondale(['weather', 'hailweather']);
    M.collega({ doc: b.doc, win: b.win, contenitore: b.contenitore, meteo: () => 'hail' });
    assert.equal(b.contenitore.figli.length, 0, 'con "riduci movimento" nessun granello che cade');
    assert.equal(fondale.classi.has('snowscapeweather'), true, 'ma il fondale di Showdown c\'è');
    // un contenitore senza querySelectorAll (o un fondale che dà errore) non rompe niente
    const c = ambiente();
    delete c.contenitore.querySelectorAll;
    assert.doesNotThrow(() => M.collega({ doc: c.doc, win: c.win, contenitore: c.contenitore, meteo: () => 'hail' }));
    assert.equal(c.contenitore.figli.length, 1, 'i granelli ci sono lo stesso');
    const d = ambiente();
    d.contenitore.querySelectorAll = () => { throw new Error('boom'); };
    assert.doesNotThrow(() => M.collega({ doc: d.doc, win: d.win, contenitore: d.contenitore, meteo: () => 'hail' }));
    assert.equal(d.contenitore.figli.length, 1);
});

test('battle.html e battle-ui collegano la grandine al meteo vero della partita; il canvas sta dietro a lobby e cartelli e non prende i clic', () => {
    assert.match(leggi('docs/battle.html'), /<script src="meteo-palco\.js"><\/script>/);
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /self\.MeteoPalco\.collega\(\{ doc: document, win: window, contenitore: \$\('palco'\), meteo: \(\) => \(scena && scena\.battle && scena\.battle\.weather\) \|\| '' \}\)/);
    const css = leggi('docs/style-battle.css');
    assert.match(css, /\.mp-canvas \{[^}]*z-index: 12[^}]*pointer-events: none[^}]*\}/);
    assert.match(css, /\.mp-canvas \{[^}]*image-rendering: pixelated[^}]*\}/, 'ingrandita senza sfumature');
    assert.match(css, /\.velo \{\s*position: absolute; inset: 0; z-index: 20;/, 'la lobby sta sopra');
    // il fondale del meteo di Showdown (la neve per la grandine) non lo nasconde il sito: solo la scritta
    assert.match(css, /\.palco \.weather em \{ display: none; \}/);
    assert.doesNotMatch(css, /\.palco \.weather \{[^}]*display: none/);
});
