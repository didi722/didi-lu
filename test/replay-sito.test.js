'use strict';
// Il replay segue il tema scelto dal giocatore (angoli, ombre, colori e caratteri, come le pagine del sito).
const test = require('node:test');
const assert = require('node:assert/strict');
test('il replay segue il tema del giocatore: strato data-tema-sito con le variabili del sito, richiesta alla pagina e risposta di matches.html', () => {
    const fs = require('node:fs'), path = require('node:path');
    const html = require('../docs/replay-sito.js').creaReplayHtml({ log: '|player|p1|A|1|\n|player|p2|B|2|\n|turn|1\n|win|A', p1: 'A', p2: 'B' });
    assert.match(html, /html\[data-tema-sito\] :is\(\.btn, \.btn-avvio, \.esito-card/);
    assert.match(html, /var\(--nb-raggio, 0px\)/);
    assert.match(html, /replay-tema-chiedi/);
    assert.match(html, /applicaTemaSito/);
    const matches = fs.readFileSync(path.join(__dirname, '..', 'docs', 'matches.html'), 'utf8');
    assert.match(matches, /e\.data\.tipo !== 'replay-tema-chiedi'/);
    assert.match(matches, /tipo: 'replay-tema'/);
    // senza risposta della pagina niente cambia: l'attributo si mette solo alla ricezione
    assert.doesNotMatch(html, /<html[^>]*data-tema-sito/);
});
