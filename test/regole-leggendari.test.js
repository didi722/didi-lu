'use strict';
// Leggendari, mitici e Mega (docs/formato-pool.js): in ogni formato ci sono di base, si specifica il contrario (Legendary / Mythical = "Not allowed",
// Mega Evolutions = NO). I formati salvati prima (senza `versioneRegole`) funzionavano al contrario e restano uguali: aggiornaRegolamento() scrive
// le righe che ne mantengono il comportamento.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../docs/formato-pool.js');

const DOCS = path.join(__dirname, '..', 'docs');
const leggi = p => JSON.parse(fs.readFileSync(path.join(DOCS, p), 'utf8'));
const g9 = leggi('pkm-gens/gen9.json'), g7 = leggi('pkm-gens/gen7.json');
const natdex = leggi('pkm-gens/natdex-tiers.json');
const base = P.minuscole(leggi('pkm-gens/pokedex_base.json'));
const dati = gen => ({ gens: { [gen]: gen === 9 ? g9 : g7 }, natdex, pokedexBase: base });
const reg = (extra = {}) => ({ genRuleType: 'within', genRuleValue: '9', battleStyle: 'singles', strutturaSito: 'custom', baseTier: 'AG', versioneRegole: 2, ...extra });
const ids = r => new Set(r.pokemon.map(p => p.id));
const pool = (r, gen = 9) => ids(P.calcolaPool(r, dati(gen)));
const scheda = id => base[id] || base[id.split('-')[0]] || {};       // le forme senza scheda propria usano quella della specie
const eLeggendario = id => scheda(id).is_legendary === true;
const eMitico = id => scheda(id).is_mythical === true;
const vieta = { mode: 'SPECIFIC', operator: 'equals', value: 'Not allowed' };

test('di base leggendari e mitici ci sono, in ogni tipo di formato', () => {
    for (const strutturaSito of ['custom', 'anything_goes', 'vgc', 'fanta']) {
        const p = pool(reg({ strutturaSito }));
        assert.ok([...p].some(eLeggendario), `${strutturaSito}: leggendari`);
        assert.ok([...p].some(eMitico), `${strutturaSito}: mitici`);
        assert.ok(p.has('mewtwo') && p.has('mew'), strutturaSito);
    }
});

test('"Not allowed" vieta i leggendari, o i mitici, o tutti e due; "Only" li vuole soli', () => {
    const senzaLeggendari = pool(reg({ restrizioni: { pokemon: { is_legendary: { ...vieta } } } }));
    assert.ok(![...senzaLeggendari].some(eLeggendario));
    assert.ok([...senzaLeggendari].some(eMitico), 'i mitici restano');
    const senzaMitici = pool(reg({ restrizioni: { pokemon: { is_mythical: { ...vieta } } } }));
    assert.ok(![...senzaMitici].some(eMitico));
    assert.ok([...senzaMitici].some(eLeggendario), 'i leggendari restano');
    const nessuno = pool(reg({ restrizioni: { pokemon: { is_legendary: { ...vieta }, is_mythical: { ...vieta } } } }));
    assert.ok(![...nessuno].some(id => eLeggendario(id) || eMitico(id)));
    assert.ok(nessuno.has('garchomp') && nessuno.has('pikachu'));
    const soli = pool(reg({ restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Only Legendary' } } } }));
    assert.ok(soli.size > 10 && [...soli].every(eLeggendario));
    // "Allowed" (come si scriveva) ammette i leggendari, cioè il normale
    const conAllowed = pool(reg({ restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Allowed' } } } }));
    assert.ok([...conAllowed].some(eLeggendario) && [...pool(reg())].filter(eLeggendario).length === [...conAllowed].filter(eLeggendario).length);
});

test('le Mega ci sono di base e si vietano con Mega Evolutions = NO', () => {
    const mega = id => /-mega/.test(id) && id !== 'meganium' && id !== 'yanmega';
    assert.ok([...pool(reg({ genRuleValue: '7' }), 7)].some(mega));
    const senza = pool(reg({ genRuleValue: '7', restrizioni: { pokemon: { is_mega: { mode: 'SPECIFIC', operator: 'equals', value: 'false' } } } }), 7);
    assert.ok(![...senza].some(mega));
    assert.equal(P.megaAmmesse(reg()), true);
    assert.equal(P.megaAmmesse(reg({ restrizioni: { pokemon: { is_mega: { value: 'false' } } } })), false);
    assert.equal(P.megaAmmesse(reg({ restrizioni: { pokemon: { is_mega: { value: false } } } })), false);
    assert.equal(P.megaAmmesse(reg({ restrizioni: { pokemon: { is_mega: { value: 'true' } } } })), true);
});

test('aggiornaRegolamento: un custom di prima (leggendari e mitici vietati, Mega vietate) ottiene le righe che lo tengono uguale', () => {
    const vecchio = { strutturaSito: 'custom', genRuleType: 'within', genRuleValue: '9', baseTier: 'OU' };
    const nuovo = P.aggiornaRegolamento(vecchio);
    assert.equal(nuovo.versioneRegole, P.VERSIONE_REGOLE);
    assert.deepEqual(nuovo.restrizioni.pokemon.is_legendary, vieta);
    assert.deepEqual(nuovo.restrizioni.pokemon.is_mythical, vieta);
    assert.deepEqual(nuovo.restrizioni.pokemon.is_mega, { mode: 'SPECIFIC', operator: 'equals', value: 'false' });
    assert.equal(vecchio.versioneRegole, undefined, 'l\'originale non cambia');
    assert.equal(vecchio.restrizioni, undefined);
    assert.equal(P.aggiornaRegolamento(nuovo), nuovo, 'già aggiornato: lo stesso oggetto');
    assert.deepEqual(P.aggiornaRegolamento(JSON.parse(JSON.stringify(nuovo))).restrizioni, nuovo.restrizioni, 'ripetuto non cambia niente');
});

test('aggiornaRegolamento: "Allowed" e "Only" restano com\'erano, e le altre restrizioni anche', () => {
    const vecchio = { strutturaSito: 'custom', restrizioni: {
        pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Allowed' }, is_mythical: { mode: 'SPECIFIC', value: 'Only Mythical' }, is_mega: { mode: 'SPECIFIC', value: 'true' }, bst: { mode: 'SPECIFIC', operator: 'lt', value: '500' } },
        mosse: { banned_list: { mode: 'BANLIST', value: { protect: 'Protect' } } }
    } };
    const nuovo = P.aggiornaRegolamento(vecchio);
    assert.equal(nuovo.restrizioni.pokemon.is_legendary.value, 'Allowed');
    assert.equal(nuovo.restrizioni.pokemon.is_mythical.value, 'Only Mythical');
    assert.equal(nuovo.restrizioni.pokemon.is_mega, undefined, 'Mega ammesse = il normale');
    assert.deepEqual(nuovo.restrizioni.pokemon.bst, vecchio.restrizioni.pokemon.bst);
    assert.deepEqual(nuovo.restrizioni.mosse, vecchio.restrizioni.mosse);
});

test('aggiornaRegolamento: Anything Goose, VGC e Random non avevano il divieto di leggendari e mitici (solo le Mega erano vietate ovunque); i fantapokémon di prima erano come i custom', () => {
    for (const strutturaSito of ['anything_goes', 'vgc']) {
        const n = P.aggiornaRegolamento({ strutturaSito });
        assert.equal(n.restrizioni.pokemon.is_legendary, undefined, strutturaSito);
        assert.equal(n.restrizioni.pokemon.is_mythical, undefined, strutturaSito);
        assert.equal(n.restrizioni.pokemon.is_mega.value, 'false', strutturaSito);
    }
    const random = P.aggiornaRegolamento({ strutturaSito: 'random', formatoSimulatore: 'gen9randombattle' });
    assert.equal(random.restrizioni, undefined);
    assert.equal(random.versioneRegole, P.VERSIONE_REGOLE);
    const fanta = P.aggiornaRegolamento({ strutturaSito: 'fanta' });
    assert.deepEqual(fanta.restrizioni.pokemon.is_legendary, vieta);
    assert.equal(P.aggiornaRegolamento({ categoria: 'x' }).restrizioni.pokemon.is_legendary.value, 'Not allowed', 'senza struttura vale custom, come si è sempre fatto');
    assert.equal(P.aggiornaRegolamento(null), null);
});

test('un formato di prima e lo stesso formato aggiornato hanno lo stesso pool (anche in Gen 7, con le Mega)', () => {
    const casi = [
        { strutturaSito: 'custom', genRuleType: 'within', genRuleValue: '9', baseTier: 'OU' },
        { strutturaSito: 'custom', genRuleType: 'within', genRuleValue: '9', baseTier: 'STANDARD', restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'Allowed' } } } },
        { strutturaSito: 'custom', genRuleType: 'within', genRuleValue: '9', baseTier: 'AG', restrizioni: { pokemon: { is_mythical: { mode: 'SPECIFIC', value: 'Only Mythical' } } } },
        { strutturaSito: 'anything_goes', genRuleType: 'within', genRuleValue: '9' },
        { strutturaSito: 'custom', genRuleType: 'within', genRuleValue: '7', baseTier: 'AG', restrizioni: { pokemon: { is_mega: { mode: 'SPECIFIC', value: 'true' } } } },
        { strutturaSito: 'vgc', genRuleType: 'within', genRuleValue: '9', baseTier: 'OU', battleStyle: 'doubles' }
    ];
    for (const vecchio of casi) {
        const gen = Number(vecchio.genRuleValue);
        const prima = pool(vecchio, gen);                          // calcolaPool legge da sé un formato vecchio con le regole nuove
        const dopo = pool(P.aggiornaRegolamento(vecchio), gen);
        assert.deepEqual([...dopo].sort(), [...prima].sort(), JSON.stringify(vecchio));
    }
    // e la conversione ha davvero tenuto fuori i leggendari di un custom di prima
    const custom = pool({ strutturaSito: 'custom', genRuleType: 'within', genRuleValue: '9', baseTier: 'AG' });
    assert.ok(![...custom].some(id => eLeggendario(id) || eMitico(id)));
});

test('pagine: l\'editor offre "Not allowed" (non più "Allowed"), scrive la versione, e il Box legge i formati di prima con le regole nuove', () => {
    const formats = fs.readFileSync(path.join(DOCS, 'formats.html'), 'utf8');
    assert.match(formats, /options: \["Only Legendary", "Not allowed"\]/);
    assert.match(formats, /options: \["Only Mythical", "Not allowed"\]/);
    assert.match(formats, /versioneRegole: FormatoPool\.VERSIONE_REGOLE/);
    assert.match(formats, /async function aggiornaRegoleFormati\(formati\)/);
    assert.match(formats, /formatsData = await aggiornaRegoleFormati\(formatsData\)/);
    assert.match(formats, /<script src="formato-pool\.js"><\/script>/);
    assert.ok(!/No legendary \/ mythical/.test(formats), 'il testo dei badge non dice più che sono vietati di base');
    const box = fs.readFileSync(path.join(DOCS, 'box.html'), 'utf8');
    assert.equal((box.match(/FormatoPool\.aggiornaRegolamento\(regolamento\)/g) || []).length, 3);
    assert.match(box, /FormatoPool\.megaAmmesse\(tbStato\.regolamento\)/);
    assert.match(box, /FormatoPool\.eVietato\(regola\.value\) && p\.is_legendary/);
    assert.equal(fs.readFileSync(path.join(DOCS, 'formato-pool.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '..', 'functions', 'formato-pool.js'), 'utf8'));
});
