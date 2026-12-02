'use strict';
// Gli effetti di campo come regola di un formato (regolamenti/<id>.campoFisso): validazione della lista e applicazione nel simulatore vero (doppio con anteprima e singolo senza).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const P = require('../docs/palestra.js');

const leggi = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

test('campiDelRegolamento: solo effetti che valgono per tutti, al massimo un meteo, un terreno e il Trick Room', () => {
    assert.deepEqual(P.campiDelRegolamento({ campoFisso: ['trickroom', 'grassy', 'sun'] }), ['sun', 'grassy', 'trickroom']);
    assert.deepEqual(P.campiDelRegolamento({ campoFisso: ['sun', 'rain', 'electric', 'psychic'] }), ['sun', 'electric']);
    assert.deepEqual(P.campiDelRegolamento({ campoFisso: ['tailwind', 'boost-att', 'boh'] }), [], 'Tailwind e boost sono solo delle palestre');
    assert.deepEqual(P.campiDelRegolamento({ campoFisso: { 0: 'rain', 1: 'misty' } }), ['rain', 'misty'], 'anche come oggetto (Firebase)');
    assert.deepEqual(P.campiDelRegolamento({}), []);
    assert.deepEqual(P.campiDelRegolamento(null), []);
    assert.deepEqual(P.campiDelRegolamento({ campoFisso: ['hail'] }), ['hail']);
    assert.deepEqual(P.campiDelRegolamento({ campoFisso: ['snow', 'hail'] }), ['snow'], 'un solo meteo');
    assert.deepEqual(P.CAMPI_FORMATO.map(c => c.id).sort(), ['electric', 'grassy', 'hail', 'misty', 'psychic', 'rain', 'sand', 'snow', 'sun', 'trickroom']);
    assert.equal(P.campoFormatoPerId('snow').cond, 'snowscape');
    assert.equal(P.campoFormatoPerId('hail').cond, 'hail');
});

test('nel simulatore vero i campi fissi partono prima del turno 1, per tutti, con la scritta FORMAT RULE, e non finiscono né si sostituiscono', async () => {
    const copia = path.join(os.tmpdir(), `pkmn-sim-campofisso-${process.pid}.mjs`);
    fs.copyFileSync(path.join(__dirname, '..', 'docs', 'pkmn-sim.js'), copia);
    let sim;
    try { sim = await import(pathToFileURL(copia).href); } finally { fs.unlinkSync(copia); }
    const { BattleStreams, Teams } = sim;
    const team = Teams.pack(Teams.import('Garchomp @ Rocky Helmet\nAbility: Rough Skin\nLevel: 50\n- Protect\n- Earthquake\n\nIncineroar\nAbility: Intimidate\nLevel: 50\n- Fake Out\n- Flare Blitz\n\nPelipper\nAbility: Drizzle\n- Scald\n\nAmoonguss\n- Spore\n\nTornadus\n- Tailwind\n\nUrshifu\n- Close Combat'));
    async function gioca(ids, formatid, anteprima, turni = 0) {
        const flusso = new BattleStreams.BattleStream();
        const s = BattleStreams.getPlayerStreams(flusso);
        const log = []; (async () => { for await (const c of s.spectator) log.push(...c.split('\n')); })();
        for (const l of ['p1', 'p2']) (async () => { for await (const c of s[l]) void c; })();
        s.omniscient.write(`>start ${JSON.stringify({ formatid })}`);
        P.agganciaCampoFormato(flusso.battle, ids);            // dopo ">start", prima dei giocatori (come fa il motore e come fa il server)
        s.omniscient.write(`>player p1 ${JSON.stringify({ name: 'A', team })}\n>player p2 ${JSON.stringify({ name: 'B', team })}`);
        if (anteprima) { s.p1.write('team 1234'); s.p2.write('team 1234'); }
        await new Promise(r => setTimeout(r, 150));
        for (let t = 0; t < turni; t++) { s.p1.write('default'); s.p2.write('default'); await new Promise(r => setTimeout(r, 100)); }
        return { log, battle: flusso.battle };
    }
    const prima = r => r.log.slice(0, r.log.findIndex(l => l.startsWith('|turn|1')));
    const DOPPIO = 'gen9doublescustomgame@@@Picked Team Size = 4';

    const a = await gioca(['sand', 'grassy', 'trickroom'], DOPPIO, true);
    const testo = prima(a).join('\n');
    assert.match(testo, /\|-weather\|Sandstorm/);
    assert.match(testo, /\|-fieldstart\|move: Grassy Terrain/);
    assert.match(testo, /\|-fieldstart\|move: Trick Room/);
    assert.match(testo, /FORMAT RULE: Sandstorm/);
    assert.doesNotMatch(testo, /GYM ADVANTAGE/);

    // senza anteprima dei team (singolo): lo stesso
    const b = await gioca(['rain'], 'gen9customgame@@@!Team Preview', false);
    assert.match(prima(b).join('\n'), /\|-weather\|RainDance/);

    // dura tutta la partita e Drizzle (nell'anteprima c'è Pelipper) non lo sostituisce: la pioggia resta quella
    const c = await gioca(['sun'], DOPPIO, true, 8);
    assert.ok(!c.log.some(l => /\|-weather\|none/.test(l)), 'il sole non finisce');
    assert.equal(c.battle.field.weather, 'sunnyday');

    // Neve e Grandine si scelgono a prescindere dalla generazione: la Grandine in Gen 9 e la Neve in Gen 5
    const g = await gioca(['hail'], DOPPIO, true);
    assert.match(prima(g).join('\n'), /\|-weather\|Hail/);
    const n = await gioca(['snow'], 'gen5doublescustomgame@@@Picked Team Size = 4', true);
    assert.match(prima(n).join('\n'), /\|-weather\|Snowscape/);
    const t = await gioca(['electric'], 'gen5doublescustomgame@@@Picked Team Size = 4', true);
    assert.match(prima(t).join('\n'), /\|-fieldstart\|move: Electric Terrain/);

    // senza campi fissi la partita è quella di sempre
    const d = await gioca([], DOPPIO, true);
    assert.doesNotMatch(prima(d).join('\n'), /FORMAT RULE/);
});

test('il server e il browser usano gli stessi campi fissi: lo stato del set li porta, la partita li aggancia prima dei giocatori, le due copie di palestra.js sono uguali', () => {
    const server = leggi('functions', 'partita.js');
    assert.match(server, /agganciaCampoFormato\(b, stato\.campoFisso\)/);
    assert.match(server, /stato\.campoFisso = info\.campoFisso/);
    assert.match(server, /nuovo\.campoFisso = campi/);
    assert.match(server, /campoFisso: Palestra\.campiDelRegolamento\(reg\)/);
    assert.equal(leggi('functions', 'palestra.js'), leggi('docs', 'palestra.js'));
    const motore = leggi('docs', 'motore-battaglia.js');
    assert.match(motore, /campoFisso/);
});

test('Formats: "Field effect" sta tra le restrizioni specifiche, solo nei formati custom (e fantapokémon), e al salvataggio diventa campoFisso (non una restrizione sui team)', () => {
    const formats = leggi('docs', 'formats.html');
    assert.match(formats, /campo: \{\s*label: "Field effect",\s*soloCustom: true/);
    assert.match(formats, /MAPPA_DEFINIZIONE_REGOLE\[cat\]\.soloCustom && !eCustom/);
    assert.match(formats, /if \(tipoFormato === 'custom' \|\| tipoFormato === 'fanta'\) \{[\s\S]*payload\.campoFisso = campi/);
    assert.match(formats, /tutteLeRegole\.filter\(r => r\.category !== 'campo'\)/);
    assert.match(formats, /\["snow", "Snow"\], \["hail", "Hail"\]/);
    assert.doesNotMatch(formats, /format-meteo-fisso/);
});

test('Formats: un effetto di campo che non esiste nella generazione del formato (Grandine in Gen 9, Psychic Terrain in Gen 4) dà un avviso, ma non blocca il salvataggio', () => {
    const formats = leggi('docs', 'formats.html');
    assert.match(formats, /id="avviso-campo"/);
    assert.match(formats, /hail: \[2, 8\], snow: \[9\]/);
    assert.match(formats, /psychic: \[6\]/);
    assert.match(formats, /doesn't exist in Gen \$\{gen\}/);
    const salva = formats.slice(formats.indexOf('async function salvaNuovoFormato'), formats.indexOf('async function salvaNuovoFormato') + 12000);
    assert.doesNotMatch(salva, /avviso-campo|GEN_CAMPI/, 'il salvataggio non guarda l\'avviso');
    assert.match(formats, /FORMAT RULE|Palestra\.campiDelRegolamento/);
});
