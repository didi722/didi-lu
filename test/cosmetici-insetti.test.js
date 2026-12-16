'use strict';
// I sei cosmetici a tema insetti: sfondo Favo, nome Guscio, palchi Lucciole e Farfalle, cornice Ragnatela, entrata Sciame.
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../docs/cosmetici.js');
const P = require('../docs/pagina-pubblica.js');
const EP = require('../docs/effetti-palco.js');

const docs = nome => fs.readFileSync(path.join(__dirname, '..', 'docs', nome), 'utf8');

const NUOVI = [
    ['sfondo-favo', 'sfondo', 250], ['nome-guscio', 'nome', 400], ['palco-lucciole', 'palco', 500],
    ['palco-farfalle', 'palco', 700], ['card-ragnatela', 'card', 500], ['entrata-sciame', 'entrata', 600]
];

test('i sei cosmetici a tema insetti sono in catalogo (sito e server identici) con tipo e prezzo', () => {
    for (const [id, tipo, prezzo] of NUOVI) {
        const c = C.perId(id);
        assert.ok(c, id);
        assert.equal(c.tipo, tipo, id);
        assert.equal(c.prezzo, prezzo, id);
        assert.ok(c.descr && c.nome, id);
    }
    assert.equal(docs('cosmetici.js'), fs.readFileSync(path.join(__dirname, '..', 'functions', 'cosmetici.js'), 'utf8'), 'functions/cosmetici.js è la copia di docs/cosmetici.js');
});

test('sfondo Favo: il motivo esiste nella pagina pubblica e disegna esagoni che si ripetono senza giunture', () => {
    assert.equal(P.MOTIVI.favo, 'Honeycomb');
    assert.equal(C.perId('sfondo-favo').motivo, 'favo');
    const sf = P.sfondoCss({ motivo: 'favo', colore: '#a7c957', forza: 2 }, '#31c489');
    assert.match(decodeURIComponent(sf.immagine), /<svg[^>]*viewBox='0 0 28 48\.5'/);
    assert.equal(sf.dimensione, '56px 97px');
    assert.equal(sf.periodo, 56);
});

test('nome Guscio: ha il suo sfumato iridescente nel foglio dei nomi', () => {
    const css = docs('effetti-pagina.css');
    assert.match(css, /\[data-effetto-nome="nome-guscio"\]\[data-testo\]::after \{ animation: ef-scorri/);
    assert.match(css, /\[data-effetto-nome="nome-guscio"\]\[data-testo\] \{\s*--ef-sfumato: linear-gradient\(90deg, #0a7a3f/);
});

test('palchi Lucciole e Farfalle: i granelli restano limitati e il lavoro per fotogramma non cresce', () => {
    for (const id of ['palco-lucciole', 'palco-farfalle']) {
        const chiamate = { n: 0 };
        const ctx = new Proxy({}, { get: (_, nome) => (nome === 'createRadialGradient' || nome === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => { chiamate.n++; }), set: () => true });
        const eff = EP.EFFETTI[id]({ w: 600, h: 400, u: 4, tela: () => ({}) });
        const giro = n => { chiamate.n = 0; for (let i = 0; i < n; i++) eff.frame(ctx, 0.016, i * 0.016); return chiamate.n / n; };
        const prima = giro(300);
        const dopo = giro(3000);
        assert.ok(prima > 0 && dopo < prima * 2, `${id}: ${dopo} chiamate per fotogramma contro ${prima}`);
    }
});

test('cornici Legno, Bambù e Ragnatela: quattro lati con la fibra nel verso giusto, angoli lavorati e posizione di ogni livello', () => {
    const css = docs('stile-card.css');
    const blocco = id => { const i = css.indexOf(`[data-stile-card="${id}"] {`); return css.slice(i, css.indexOf('\n}\n', i)); };
    // i livelli dell'anello hanno dimensione e posizione una per una (quattro angoli, quattro lati)
    assert.match(css, /background-position: var\(--sc-ring-pos, 0 0\);/);
    for (const id of ['card-legno', 'card-bambu']) {
        const b = blocco(id);
        assert.match(b, /--sc-ring-w: 6px;\n    --sc-ring-fuori: 4px;/, id);
        const dim = b.match(/--sc-ring-dim: ([^;]+);/)[1].split(/,(?![^(]*\))/).length;
        const pos = b.match(/--sc-ring-pos: ([^;]+);/)[1].split(/,(?![^(]*\))/).length;
        const livelli = b.match(/--sc-ring:\n([\s\S]*?);\n    --sc-ring-dim/)[1].split(/,\n/).length;
        assert.equal(dim, livelli, `${id}: una dimensione per livello`);
        assert.equal(pos, livelli, `${id}: una posizione per livello`);
    }
    // legno: venature (repeating) nel verso del lato, nodi; bambù: nodi lungo ogni canna
    assert.match(blocco('card-legno'), /repeating-linear-gradient\(180deg, rgba\(48, 22, 4/);
    assert.match(blocco('card-legno'), /repeating-linear-gradient\(90deg, rgba\(48, 22, 4/);
    assert.match(blocco('card-legno'), /radial-gradient\(ellipse 11px 2\.6px/);
    assert.match(blocco('card-bambu'), /repeating-linear-gradient\(90deg, transparent 0 52px/);
    assert.match(blocco('card-bambu'), /repeating-linear-gradient\(180deg, transparent 0 63px/);
    // ragnatela: due tele in SVG, livelli dello sfondo (ci sono anche sulle card che non hanno una decorazione), sfumate verso il centro; niente ragno
    const web = blocco('card-ragnatela');
    assert.equal((web.match(/data:image\/svg\+xml/g) || []).length, 2, 'due tele');
    assert.match(web, /--sc-dim: 100px 100px, 100px 100px, 100% 100%, var\(--sc-pallini-dim\);/);
    assert.match(web, /--sc-pos: 0 0, 100% 100%, 0 0, 0 0;/);
    assert.doesNotMatch(web, /--sc-deco/);
    assert.match(decodeURIComponent(web.match(/data:image\/svg\+xml,([^"]+)"/)[1]), /<radialGradient id='g'[^>]*r='100'[\s\S]*stop-opacity='0'/, 'la maschera sfuma verso il centro');
    assert.match(css, /background-position: var\(--sc-pos, 0 0\);/);
});

test('cornici Legno e Bambù con gli angoli stondati (tema Soft): sotto ai lati c\'è un fondo che riempie gli angoli', () => {
    const css = docs('stile-card.css');
    for (const id of ['card-legno', 'card-bambu']) {
        const i = css.indexOf(`[data-stile-card="${id}"] {`);
        const b = css.slice(i, css.indexOf('\n}\n', i));
        const ultimo = b.match(/--sc-ring:\n([\s\S]*?);\n    --sc-ring-dim/)[1].trim().split(/,\n/).pop().trim();
        assert.match(ultimo, /^linear-gradient\(135deg, #[0-9a-f]{6} 0%/, `${id}: l'ultimo livello è il fondo`);
        assert.match(b, /--sc-ring-dim: [^;]*, 100% 100%;/, id);
        assert.match(b, /--sc-ring-pos: [^;]*, 0 0;/, id);
    }
});

test('palco Lucciole: nessuna penombra, dissolvenza in entrata e in uscita, lampo che sale in fretta; il lavoro per fotogramma resta limitato', () => {
    const js = docs('effetti-palco.js');
    assert.match(js, /function lucciole\(S\)/);
    const f = js.slice(js.indexOf('function lucciole(S)'), js.indexOf('function farfalle(S)'));
    assert.doesNotMatch(f, /createLinearGradient|createRadialGradient/, 'la scena non si scurisce');
    assert.match(f, /const presenza = liscio\(0, 1\.6, l\.eta\) \* liscio\(0, 2, l\.vita - l\.eta\);/);
    for (const [w, h, u] of [[320, 256, 2.56], [1300, 700, 7], [52, 52, 1.56]]) {
        const eff = EP.EFFETTI['palco-lucciole']({ w, h, u, tela: () => ({}) });
        const n = { c: 0 };
        const ctx = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => { n.c++; }), set: () => true });
        for (let i = 0; i < 2000; i++) eff.frame(ctx, 0.016, i * 0.016);
        n.c = 0;
        for (let i = 2000; i < 2300; i++) eff.frame(ctx, 0.016, i * 0.016);
        const a = n.c / 300;
        n.c = 0;
        for (let i = 2300; i < 6000; i++) eff.frame(ctx, 0.016, i * 0.016);
        assert.ok(n.c / 3700 < a * 1.5 + 5, `${w}x${h}: ${n.c / 3700} chiamate per fotogramma contro ${a}`);
    }
});
