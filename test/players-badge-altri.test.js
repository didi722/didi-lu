'use strict';
// Trainers (players.html): sulla card i badge sono al massimo BADGE_SULLA_CARD; gli altri stanno dietro un contatore "+N" che al passaggio (o al tocco) mostra una finestrella.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const docs = f => fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf8');
const html = docs('players.html');

function carica() {
    const i = html.indexOf('const BADGE_SULLA_CARD');
    const j = html.indexOf('// La finestrella con gli altri badge');
    return new Function(`${html.slice(i, j)}\nreturn { BADGE_SULLA_CARD, badgeConAltri };`)();
}
const medaglie = n => Array.from({ length: n }, (_, i) => `<span class="bt-mini" data-n="${i}"></span>`);
const quante = (h, re) => (h.match(re) || []).length;

test('players: fino a BADGE_SULLA_CARD badge si vedono tutti, senza contatore', () => {
    const { BADGE_SULLA_CARD, badgeConAltri } = carica();
    assert.ok(BADGE_SULLA_CARD >= 4 && BADGE_SULLA_CARD <= 8);
    for (const n of [0, 1, BADGE_SULLA_CARD]) {
        const h = badgeConAltri(medaglie(n));
        assert.equal(quante(h, /data-n=/g), n);
        assert.ok(!h.includes('bt-altri'), `${n} badge: nessun contatore`);
    }
});

test('players: oltre il limite restano BADGE_SULLA_CARD - 1 badge e il contatore "+N" (che ne occupa uno) con gli altri dentro', () => {
    const { BADGE_SULLA_CARD, badgeConAltri } = carica();
    for (const n of [BADGE_SULLA_CARD + 1, BADGE_SULLA_CARD + 5, 20]) {
        const h = badgeConAltri(medaglie(n));
        const altri = n - (BADGE_SULLA_CARD - 1);
        const [fuori, dentro] = h.split('<span class="bt-mini bt-altri');
        assert.equal(quante(fuori, /data-n=/g), BADGE_SULLA_CARD - 1, 'sulla card');
        assert.ok(dentro.includes(`>+${altri}<span class="bt-altri-lista" hidden>`), `+${altri}`);
        assert.equal(quante(dentro, /data-n=/g), altri, 'dietro il contatore');
        assert.match(dentro, new RegExp(`aria-label="${altri} more badges"`));
        // l'ordine non cambia: prima i badge in vista, poi quelli nascosti
        assert.deepEqual([...h.matchAll(/data-n="(\d+)"/g)].map(m => +m[1]), Array.from({ length: n }, (_, i) => i));
    }
    assert.match(badgeConAltri(medaglie(BADGE_SULLA_CARD + 1)), /aria-label="2 more badges"/);
});

test('players: la lista dell\'allenatore è un elenco (serie e fondatore, poi quelli del catalogo) e la card usa badgeConAltri', () => {
    assert.match(html, /function generaHTMLBadge\(statsBadges = \{\}, playerKey = ""\) \{\s*return Titoli\.badgeSbloccati\(statsBadges, playerKey\)\.map\([\s\S]*?\}\);\s*\}/, 'restituisce un elenco, non una stringa');
    assert.match(html, /badgesHTML: badgeConAltri\(generaHTMLBadge\(serieBadges, key\)\.concat\(badgeAllenatoreHTML\)\)/);
    assert.match(html, /BadgeAllenatore\.guadagnati\(r\.lista\)\.map\(m => BadgeAllenatore\.htmlMedaglietta\(m\)\)/, 'tutti i badge guadagnati, senza limite nascosto');
    assert.ok(!/htmlMini\(r\.lista/.test(html));
});

test('players: la finestrella si apre su passaggio, fuoco e tocco, senza cambiare pagina, e si chiude uscendo, con Esc, scorrendo o ridimensionando', () => {
    for (const re of [/document\.addEventListener\('mouseover'/, /document\.addEventListener\('focusin'/, /e\.preventDefault\(\); e\.stopPropagation\(\); if \(origine !== el\) apri\(el\)/, /e\.key === 'Escape'\) chiudi\(\)/, /addEventListener\('scroll', chiudi/, /addEventListener\('resize', chiudi/]) {
        assert.match(html, re, String(re));
    }
});

test('foglio: la finestrella e il contatore', () => {
    const c = docs('style-players.css');
    assert.match(c, /\.bt-altri-trainer \.bt-altri-lista\[hidden\] \{ display: none; \}/);
    assert.match(c, /\.trainer-altri-pop \{[^}]*position: absolute;[^}]*padding-top: 8px;/);
    assert.match(c, /\.trainer-altri-dentro \{[^}]*border: 3px solid var\(--nb-ink, #000\);/);
    assert.equal(typeof require('../docs/badge-allenatore.js').htmlMedaglietta, 'function');
});
