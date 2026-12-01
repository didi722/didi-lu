'use strict';
// La campanella delle notifiche (sfide.js + style-sfide.css) sta su ogni pagina del sito con la barra in alto, Box e pagina pubblica comprese.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const leggi = f => fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf8');

for (const pagina of ['box.html', 'public.html', 'hub.html', 'formats.html', 'stats.html', 'index.html', 'matches.html', 'players.html', 'rules.html', 'palmares.html', 'shop.html']) {
    test(`${pagina}: ha la campanella (foglio di stile e script), dopo Firebase`, () => {
        const html = leggi(pagina);
        assert.match(html, /<link rel="stylesheet" href="style-sfide\.css">/);
        assert.match(html, /<script src="sfide\.js"><\/script>/);
        const ultimoFirebase = Math.max(...[...html.matchAll(/firebase-(?:app|auth|database)-compat\.js/g)].map(m => m.index));
        assert.ok(html.indexOf('<script src="sfide.js"></script>') > ultimoFirebase, 'sfide.js viene dopo gli script di Firebase');
    });
}

test('il Box aperto nella finestra del simulatore (incorporato) e l\'anteprima dello Shop non mostrano la campanella', () => {
    assert.match(leggi('box-incorporato.css'), /#pkmDetailModal, \.sfide-btn, \.sfide-dropdown\)/);
    assert.match(leggi('style-public-card.css'), /html\.pp-anteprima \.sfide-btn, html\.pp-anteprima \.sfide-dropdown/);
});
