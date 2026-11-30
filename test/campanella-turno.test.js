const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const sorgente = fs.readFileSync(path.join(__dirname, '..', 'docs', 'sfide.js'), 'utf8');

test('la campanella conta anche "tocca a te" e lo mette nel titolo della scheda', () => {
    assert.match(sorgente, /const n = nonLette\.length \+ postaNuova\.length \+ tocca\.length;/);
    assert.match(sorgente, /\['Your turn', voceTurno\]/);
    assert.match(sorgente, /\(\$\{S\.nTitolo\}\) \$\{base\}/);
});

test('il turno si legge da partite/{id}/haScelto con gli stessi id del server (stagione e amichevole)', () => {
    assert.match(sorgente, /`\$\{b\.stagione\}__\$\{b\.id\}__m\$\{b\.n\}`/);
    assert.match(sorgente, /`amichevole__\$\{id\}`/);
    assert.match(sorgente, /base\.child\('haScelto'\)/);
});

test('il numero nel titolo resiste a chi cambia il titolo dopo (MutationObserver)', () => {
    assert.match(sorgente, /new MutationObserver\(mettiTitolo\)/);
});
