'use strict';
// Lo shiny si compra ed è un cosmetico: nell'anteprima dei team (|poke|) Showdown toglie ", shiny" per non rivelarlo all'avversario,
// il server (functions/partita.js, righePubbliche) lo rimette, come lo mostra già la battaglia vera (|switch|).
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { caricaSim } = require('./ayuda-sim.js');

test('righePubbliche: nei |poke| dell\'anteprima i Pokémon shiny hanno ", shiny" (e gli altri no)', async () => {
    const { sim } = await caricaSim();
    const originale = Module._load;
    Module._load = function (richiesta, ...resto) { return richiesta === 'pokemon-showdown' ? sim : originale.call(this, richiesta, ...resto); };
    let server;
    try { server = require('../functions/partita.js'); } finally { Module._load = originale; }
    const set = (nome, shiny) => ({ name: nome, species: nome, item: '', ability: 'Pressure', moves: ['tackle'], nature: 'Hardy', gender: '', evs: {}, level: 50, shiny });
    const team1 = [set('Vikavolt', true), set('Volcarona', false), set('Hatterene', true)];
    const team2 = [set('Pikachu', false), set('Gengar', true), set('Dragonite', false)];
    const b = new sim.Battle({ formatid: 'gen9ou', seed: [1, 2, 3, 4] });
    b.setPlayer('p1', { name: 'A', team: team1 });
    b.setPlayer('p2', { name: 'B', team: team2 });
    // il pacchetto del server (pokemon-showdown) toglie ", shiny" dai |poke|: il simulatore del sito, già corretto, no. Qui si riporta com'è in produzione
    const log = b.log.map(r => (r.startsWith('|poke|') ? r.replace(', shiny', '') : r));
    const poke = server.righePubbliche(log, b).filter(r => r.startsWith('|poke|'));
    assert.equal(poke.length, 6);
    const di = lato => poke.filter(r => r.startsWith(`|poke|${lato}|`)).map(r => /, shiny\b/.test(r));
    assert.deepEqual(di('p1'), [true, false, true]);
    assert.deepEqual(di('p2'), [false, true, false]);
    // senza la battaglia (log salvati prima) le righe restano com'erano
    assert.ok(!server.righePubbliche(log).some(r => r.startsWith('|poke|') && /shiny/.test(r)));
});

test('il simulatore del sito non toglie ", shiny" dall\'anteprima dei team (anche nelle battaglie locali)', () => {
    const fs = require('node:fs'), path = require('node:path');
    const sim = fs.readFileSync(path.join(__dirname, '..', 'docs', 'pkmn-sim.js'), 'utf8');
    assert.ok(!/\.details\.replace\(", shiny",""\)\.replace\(/.test(sim));
    assert.ok(fs.readFileSync(path.join(__dirname, '..', 'tools', 'costruisci-simulatore.cjs'), 'utf8').includes('details\\.replace'));
});
