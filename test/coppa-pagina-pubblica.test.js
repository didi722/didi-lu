'use strict';
// Pagina pubblica, riquadro Trophies: il colore dell'allenatore sta sotto il contorno della coppa e deve combaciare (un nastro non deve sembrare spostato),
// e la coppa al passaggio fa come le medaglie.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const docs = f => path.join(__dirname, '..', 'docs', f);
const leggi = f => fs.readFileSync(docs(f), 'utf8');
const css = leggi('style-public-card.css');
const regola = sel => { const m = new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css); assert.ok(m, sel); return m[1]; };

function dimensioniPng(file) {
    const b = fs.readFileSync(file);
    assert.equal(b.toString('latin1', 1, 4), 'PNG');
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

test('la sagoma del colore (season-winner-fill.png) è quadrata come il contorno, così si sovrappongono senza spostamenti', () => {
    const contorno = dimensioniPng(docs('immagini/season-winner.png'));
    const sagoma = dimensioniPng(docs('immagini/season-winner-fill.png'));
    assert.deepEqual(sagoma, contorno);
    assert.equal(sagoma[0], sagoma[1]);
});

test('il colore usa quella sagoma, senza il padding che rimpiccioliva (e spostava) i nastri', () => {
    const js = leggi('public-card.js');
    assert.match(js, /colore\(segnaposto, 'immagini\/season-winner-fill\.png'\)/);
    assert.match(js, /\$\{ha \? 'season-winner-fill' : 'season-no-winner-color'\}/);
    assert.ok(!/season-winner-color/.test(js.replace(/\/\/.*$/gm, '')), 'la maschera vecchia non si usa più qui');
    const colore = regola('.pp-coppa-colore');
    assert.doesNotMatch(colore, /padding|mask-origin|mask-clip/);
    assert.match(colore, /mask-size: contain/);
    assert.match(colore, /mask-position: center/);
    assert.match(leggi('public.html'), /"immagini\/season-winner-fill\.png"/, 'si precarica come le altre');
});

test('la coppa al passaggio si ingrandisce e sale sopra le altre, come le medaglie (e non la coppa senza fumetto)', () => {
    assert.match(css, /\.pp-coppa \{ transition: transform 0\.12s; \}/);
    assert.match(css, /\.pp-coppa:not\(\.pp-senza-tip\):hover, \.pp-coppa:not\(\.pp-senza-tip\):focus-visible \{ transform: scale\(1\.18\); z-index: 3; \}/);
    // le medaglie, come riferimento
    assert.match(css, /\.pp-medaglia:hover \{ transform: scale\(1\.18\) rotate\(0deg\); z-index: 3; \}/);
});
