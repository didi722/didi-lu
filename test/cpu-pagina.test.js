'use strict';
// La prova contro la CPU nelle pagine del sito:
//   - caricaPerProva (team-sito.js): dal Box del giocatore prende team, formato e iniziali, e dice cosa impedirebbe di giocare;
//   - squadreCpu (cpu-partita.js): i team della CPU si fanno una volta, si ricordano, e si rifanno da soli se il formato cambia
//     (un formato nuovo o modificato funziona senza toccare nulla);
//   - battle-ui.js, box.html e i fogli di stile: cablaggio, pulsanti, mobile.
// Non guarda come viene la pagina: per quello serve un browser (vedi le prove con Playwright).
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { caricaSim, caricaTeamSito } = require('./ayuda-sim.js');
const T = require('../docs/team-cpu.js');

const DOCS = path.join(__dirname, '..', 'docs');
const leggi = nome => fs.readFileSync(path.join(DOCS, nome), 'utf8');
const leggiJson = p => JSON.parse(leggi(p));

// ---------- un Firebase finto: percorso -> valore ----------
function dbFinto(dati) {
    const prendi = percorso => percorso.split('/').reduce((o, k) => (o == null ? undefined : o[k]), dati);
    return { ref: percorso => ({ once: async () => ({ val: () => { const v = prendi(percorso); return v === undefined ? null : JSON.parse(JSON.stringify(v)); } }) }) };
}
const utente = { uid: 'u1' };
const regOU = { categoria: 'OU', strutturaSito: 'custom', battleStyle: 'singles', genRuleValue: 9, genRuleType: 'up_to', baseTier: 'OU', restrizioni: {} };
const testoValido = `Garchomp @ Leftovers
Ability: Rough Skin
Level: 100
EVs: 252 Atk / 252 Spe
Jolly Nature
- Earthquake
- Dragon Claw
- Swords Dance
- Protect`;
const datiBase = () => ({
    users: { u1: { name: 'Didi', real_name: 'Davide', last_name: 'Rossi' } },
    players: { didi: { info: { color: '#31c489', avatar: 'immagini/profile/3.png' }, teams: { t1: { nome: 'Il mio OU', categoria: 'OU', testoShowdown: testoValido } } } },
    regolamenti: { r2: regOU }
});

// ===================================================
// caricaPerProva
// ===================================================
test('caricaPerProva: team, formato, colore e iniziali del giocatore', async () => {
    const S = await caricaTeamSito();
    const d = await S.caricaPerProva(dbFinto(datiBase()), utente, 't1');
    assert.equal(d.nome, 'Didi');
    assert.equal(d.team.nome, 'Il mio OU');
    assert.equal(d.team.testo, testoValido);
    assert.equal(d.categoria, 'OU');
    assert.equal(d.formato, 'gen9customgame@@@Picked Team Size = 4,HP Percentage Mod,Sleep Clause Mod,Endless Battle Clause,Terastal Clause');
    assert.equal(d.livello, 100);
    assert.equal(d.colore, '#31c489');
    assert.deepEqual(d.iniziali, ['d', 'r']);
    assert.deepEqual(d.problemi, []);
});

test('caricaPerProva: il formato si trova anche per id del regolamento, e le iniziali anche in players/info', async () => {
    const S = await caricaTeamSito();
    const dati = datiBase();
    dati.players.didi.teams.t1.categoria = 'r2';
    dati.users.u1 = { name: 'Didi' };
    dati.players.didi.info.real_name = 'Luca';
    const d = await S.caricaPerProva(dbFinto(dati), utente, 't1');
    assert.equal(d.categoria, 'OU');
    assert.deepEqual(d.iniziali, ['l']);
});

test('caricaPerProva: errori chiari se manca il team, il formato o il nome', async () => {
    const S = await caricaTeamSito();
    await assert.rejects(S.caricaPerProva(dbFinto(datiBase()), utente, 'nonesiste'), /not in your Box/);
    const senzaFormato = datiBase();
    senzaFormato.regolamenti = {};
    await assert.rejects(S.caricaPerProva(dbFinto(senzaFormato), utente, 't1'), /format was not found/);
    const senzaNome = datiBase();
    senzaNome.users.u1 = {};
    await assert.rejects(S.caricaPerProva(dbFinto(senzaNome), utente, 't1'), /no name/);
});

test('caricaPerProva: un team che nel formato non si può giocare lo dice (livello sbagliato, Mega senza meccaniche)', async () => {
    const S = await caricaTeamSito();
    const dati = datiBase();
    dati.players.didi.teams.t1.testoShowdown = testoValido.replace('Level: 100', 'Level: 50');
    let d = await S.caricaPerProva(dbFinto(dati), utente, 't1');
    assert.ok(d.problemi.some(p => /level 50 instead of 100/.test(p)), d.problemi.join(' | '));

    dati.players.didi.teams.t1.testoShowdown = testoValido.replace('Garchomp @ Leftovers', 'Garchomp @ Garchompite');
    d = await S.caricaPerProva(dbFinto(dati), utente, 't1');
    assert.ok(d.problemi.some(p => /no generational mechanics/.test(p)), d.problemi.join(' | '));
});

test('caricaPerProva: un team salvato senza testo originale si ricostruisce dai campi', async () => {
    const S = await caricaTeamSito();
    const dati = datiBase();
    dati.players.didi.teams.t1 = {
        nome: 'Vecchio team', categoria: 'OU',
        pokemon: [{ nome: 'Garchomp', strumento: 'Leftovers', abilita: 'Rough Skin', natura: 'Jolly', evs: '252 Atk / 252 Spe', mosse: ['Earthquake', 'Dragon Claw', 'Swords Dance', 'Protect'] }]
    };
    const d = await S.caricaPerProva(dbFinto(dati), utente, 't1');
    assert.match(d.team.testo, /^Garchomp @ Leftovers\nAbility: Rough Skin\nLevel: 100/);
    assert.match(d.team.testo, /- Earthquake/);
    assert.deepEqual(d.problemi, []);
});

// ===================================================
// nuovoTeamCpu (cpu-partita.js): un team a caso a ogni sfida, la parte lenta una volta sola per pagina
// ===================================================
// cpu-partita.js è un modulo ES che importa i file del sito: lo si esegue qui con gli stessi file e un browser finto
async function creaCpuPartita({ fetchFallisce = 0, personalita = false } = {}) {
    const { sim } = await caricaSim();
    const src = leggi('cpu-partita.js').replace(/^import .*$/gm, '').replace(/^export (async )?function/gm, '$1function').replace(/^export const/gm, 'const');
    // il localStorage di un browser: i metodi non si elencano, le voci sì (Object.keys(localStorage) le dà)
    const memoriaBrowser = {};
    const localStorage = {};
    for (const [nome, f] of Object.entries({
        getItem: k => (k in memoriaBrowser ? memoriaBrowser[k] : null), setItem: (k, v) => { memoriaBrowser[k] = String(v); localStorage[k] = String(v); },
        removeItem: k => { delete memoriaBrowser[k]; delete localStorage[k]; }
    })) Object.defineProperty(localStorage, nome, { value: f, enumerable: false });
    const scaricati = [];
    let fallimenti = fetchFallisce;
    const ambiente = {
        self: { TeamCpu: T, CpuIa: require('../docs/cpu-ia.js'), CpuAvversario: require('../docs/cpu-avversario.js'), MetaLega: require('../docs/meta-lega.js'), ...(personalita ? { CpuPersonalita: require('../docs/cpu-personalita.js') } : {}) },
        Dex: sim.Dex, TeamValidator: sim.TeamValidator, localStorage,
        fetch: async p => {
            scaricati.push(p);
            if (fallimenti-- > 0) throw new Error('rete assente');
            return { ok: true, json: async () => leggiJson(p) };
        }
    };
    const modulo = new Function(...Object.keys(ambiente), src + '\nreturn { nuovoTeamCpu, nuovoCervello, meccanicheDelFormato, nomeNeutro, caricaStile, caricaMetaLega, pescaPersonalita };')(...Object.values(ambiente));
    return { modulo, memoriaBrowser, localStorage, scaricati };
}
const regPiccolo = (extra = {}) => ({ ...regOU, restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'allowed' } } }, ...extra });
const specieDi = t => t.specie.map(x => x.toLowerCase());
const insieme = (a, b) => a.filter(x => b.includes(x)).length;

test('meccanicheDelFormato: spente se il formato non le ammette, altrimenti le decide il simulatore; il cervello lo sa', async () => {
    const { modulo } = await creaCpuPartita();
    assert.equal(modulo.meccanicheDelFormato({ generationalMechanics: true }), undefined);
    assert.equal(modulo.meccanicheDelFormato({ generationalMechanics: false }), false);
    assert.equal(modulo.meccanicheDelFormato({}), false);
    assert.equal(modulo.meccanicheDelFormato(null), false);
    const spento = modulo.nuovoCervello('p2', { meccaniche: modulo.meccanicheDelFormato({ generationalMechanics: false }) });
    for (const m of ['mega', 'z', 'dynamax', 'tera']) assert.equal(spento.ammette(m), false, m);
    const acceso = modulo.nuovoCervello('p2', { meccaniche: modulo.meccanicheDelFormato({ generationalMechanics: true }) });
    for (const m of ['mega', 'z', 'dynamax', 'tera']) assert.equal(acceso.ammette(m), true, m);
});

test('lo stile di gioco: si pesca a sorte (o si dà), il team della CPU nasce per quello stile e il cervello lo gioca', { timeout: 300000 }, async () => {
    const P = require('../docs/cpu-personalita.js');
    const { modulo } = await creaCpuPartita({ personalita: true });
    const visti = new Set();
    for (let i = 0; i < 12; i++) {
        const { team } = await modulo.nuovoTeamCpu(regPiccolo(), { seme: `stile-${i}` });
        assert.ok(P.ELENCO.includes(team.personalita), `il team dice per quale stile è nato (${team.personalita})`);
        visti.add(team.personalita);
    }
    assert.ok(visti.size >= 3, `a sorte tra gli stili (${[...visti].join(', ')})`);
    // con lo stesso seme, lo stesso stile; uno dato vale; uno che non esiste si pesca a sorte
    assert.equal((await modulo.nuovoTeamCpu(regPiccolo(), { seme: 'stile-3' })).team.personalita, (await modulo.nuovoTeamCpu(regPiccolo(), { seme: 'stile-3' })).team.personalita);
    assert.equal((await modulo.nuovoTeamCpu(regPiccolo(), { seme: 'x', personalita: 'pivot' })).team.personalita, 'pivot');
    assert.ok(P.ELENCO.includes((await modulo.nuovoTeamCpu(regPiccolo(), { seme: 'y', personalita: 'inventata' })).team.personalita));
    // il nome del team non dice niente: "Team N", mai lo stile o il piano
    const { team } = await modulo.nuovoTeamCpu(regPiccolo(), { seme: 'z', personalita: 'campo' });
    assert.match(modulo.nomeNeutro(team), /^Team \d+$/);
    // pescaPersonalita: quello dato, a sorte con i pesi; il cervello lo riceve
    assert.equal(modulo.pescaPersonalita('aggressiva'), 'aggressiva');
    assert.ok(P.ELENCO.includes(modulo.pescaPersonalita(null)));
    assert.equal(modulo.pescaPersonalita(null, undefined, { equilibrata: 0, aggressiva: 0, pivot: 0, campo: 0, velocita: 100, stato: 0 }), 'velocita');
    assert.equal(modulo.nuovoCervello('p2', { personalita: 'velocita' }).personalita, 'velocita');
    assert.equal(modulo.nuovoCervello('p2').personalita, null, 'senza stile è la CPU di sempre');
    // senza il modulo degli stili (pagina vecchia in cache) tutto funziona come prima
    const senza = await creaCpuPartita();
    const t = (await senza.modulo.nuovoTeamCpu(regPiccolo(), { seme: 'q' })).team;
    assert.equal(t.personalita, undefined);
    assert.equal(senza.modulo.pescaPersonalita(null), null);
});

test('nuovoCervello: con le abitudini dell\'avversario la CPU le conosce, senza è quella di sempre', async () => {
    const { modulo } = await creaCpuPartita();
    assert.equal(modulo.nuovoCervello('p2').modelloAvversario(), null);
    assert.equal(modulo.nuovoCervello('p2', { avversario: null }).modelloAvversario(), null);
    assert.ok(modulo.nuovoCervello('p2', { avversario: true }).modelloAvversario(), 'la media della lega');
    const profilo = require('../docs/cpu-avversario.js').daStile({ set: 50, azioni: { mosse: 480, cambi: 20, attacco: 300, protezione: 120, recupero: 20, potenziamento: 20, campo: 10, supporto: 10, disturbo: 0, altro: 0 } });
    const cervello = modulo.nuovoCervello('p2', { avversario: profilo });
    assert.ok(cervello.modelloAvversario().partenza.protezione > 0.15, 'si para più della media');
});

test('caricaStile: legge players/<id>/stile (id in minuscolo) e lo dà nella forma che il cervello legge; senza dati o con la rete giù è la media della lega, senza errori', async () => {
    const { modulo } = await creaCpuPartita();
    const letti = [];
    const db = valore => ({ ref: percorso => ({ once: async () => { letti.push(percorso); if (valore instanceof Error) throw valore; return { val: () => valore }; } }) });
    const nodo = { v: 1, set: 40, azioni: { mosse: 190, cambi: 10, attacco: 130, protezione: 40, recupero: 5, potenziamento: 5, campo: 5, supporto: 3, disturbo: 2, altro: 0 }, lega: { set: 200, azioni: { mosse: 960, cambi: 40, attacco: 740, protezione: 100, recupero: 30, potenziamento: 30, campo: 30, supporto: 15, disturbo: 10, altro: 5 } } };
    const p = await modulo.caricaStile(db(nodo), ' Didi ');
    assert.deepEqual(letti, ['players/didi/stile']);
    assert.equal(p.giocatore.n, 200);
    assert.equal(p.lega.n, 1000);
    assert.equal(p.set, 40);
    // nessun dato: un profilo vuoto (la CPU parte dalla media della lega)
    const vuoto = await modulo.caricaStile(db(null), 'nuovo');
    assert.equal(vuoto.giocatore, null);
    assert.ok(modulo.nuovoCervello('p2', { avversario: vuoto }).modelloAvversario());
    // la rete giù non ferma niente
    const rotto = await modulo.caricaStile(db(new Error('rete')), 'didi');
    assert.equal(rotto.giocatore, null);
    // senza id o senza database non si legge nulla
    const prima = letti.length;
    assert.equal((await modulo.caricaStile(db(nodo), '')).giocatore, null);
    assert.equal((await modulo.caricaStile(null, 'didi')).giocatore, null);
    assert.equal(letti.length, prima);
});

test('battle-ui.js: la CPU studia chi gioca — legge il suo stile una volta, lo dà al cervello e, se arriva tardi, glielo passa a partita iniziata', () => {
    const ui = leggi('battle-ui.js');
    assert.match(ui, /import \{[^}]*caricaStile[^}]*\} from '\.\/cpu-partita\.js';/);
    assert.match(ui, /function studiaGiocatore\(id\) \{\s*if \(!id \|\| stileCpu\.id === id\) return;/, 'una volta per giocatore, e non per chi non ha il login');
    assert.match(ui, /caricaStile\(firebase\.database\(\), id\)/);
    assert.match(ui, /if \(cpu && cpu\.cerebro\) cpu\.cerebro\.impostaAvversario\(profilo\);/);
    assert.match(ui, /studiaGiocatore\(config\.p1 && config\.p1\.id\);[^\n]*\n\s*ricordaLaPartita\(\);[^\n]*\n\s*cpu\.cerebro = nuovoCervello\('p2', \{[^}]*avversario: stileCpu\.profilo \|\| true[^}]*\}\);/, 'il cervello parte con le abitudini, o con la media della lega');
});

test('nuovoTeamCpu: un team legale, nuovo a ogni chiamata, numerato "Team 1", "Team 2"...', async () => {
    const { modulo } = await creaCpuPartita();
    const viste = [];
    for (let i = 1; i <= 6; i++) {
        const r = await modulo.nuovoTeamCpu(regPiccolo());
        assert.ok(r.team, `team ${i}`);
        assert.equal(r.team.numero, i, 'numero progressivo della pagina');
        assert.equal(modulo.nomeNeutro(r.team), `Team ${i}`);
        assert.equal(r.team.specie.length, 6);
        assert.match(r.team.testo, /^[^\n]+(\n[^\n]*)*$/);
        assert.ok(['bilanciato', 'offensivo', 'bulky', 'pioggia', 'sole', 'sabbia', 'neve'].includes(r.team.piano), r.team.piano);
        assert.ok(r.team.strategia && r.team.strategia.coerente === true);
        viste.push(r.team);
    }
    assert.equal(new Set(viste.map(t => t.testo)).size, 6, 'mai lo stesso team due volte');
    // team consecutivi: mai quattro Pokémon uguali (i "recenti" della sessione)
    for (let i = 1; i < viste.length; i++) assert.ok(insieme(specieDi(viste[i - 1]), specieDi(viste[i])) < 4, `team ${i} e ${i + 1} troppo simili`);
});

test('nuovoTeamCpu: la parte lenta si fa una volta sola per formato, poi niente scaricamenti né memoria nel browser', async () => {
    const { modulo, memoriaBrowser, scaricati } = await creaCpuPartita();
    await modulo.nuovoTeamCpu(regPiccolo());
    assert.ok(scaricati.length > 0);
    const prima = scaricati.length;
    for (let i = 0; i < 3; i++) await modulo.nuovoTeamCpu(regPiccolo());
    assert.equal(scaricati.length, prima, 'le volte dopo non scarica nulla');
    assert.deepEqual(Object.keys(memoriaBrowser), [], 'nessun team salvato nel browser');
    // due richieste insieme condividono la stessa preparazione
    const { modulo: altro, scaricati: scaricatiAltro } = await creaCpuPartita();
    const [a, b] = await Promise.all([altro.nuovoTeamCpu(regPiccolo()), altro.nuovoTeamCpu(regPiccolo())]);
    assert.ok(a.team && b.team);
    assert.equal(scaricatiAltro.filter(p => p.includes('pokedex_base')).length, 1, 'il pokédex si scarica una volta');
});

test('nuovoTeamCpu: con lo stesso seme, nella stessa pagina appena aperta, esce lo stesso team (serve alle prove)', async () => {
    const { modulo: uno } = await creaCpuPartita();
    const { modulo: due } = await creaCpuPartita();
    const a = await uno.nuovoTeamCpu(regPiccolo(), { seme: 'prova' });
    const b = await due.nuovoTeamCpu(regPiccolo(), { seme: 'prova' });
    assert.equal(a.team.testo, b.team.testo);
    const c = await due.nuovoTeamCpu(regPiccolo(), { seme: 'altro' });
    assert.notEqual(c.team.testo, a.team.testo);
});

test('nuovoTeamCpu: se il formato cambia (regole nuove) si prepara quello nuovo da solo', async () => {
    const { modulo, scaricati } = await creaCpuPartita();
    const a = await modulo.nuovoTeamCpu(regPiccolo(), { seme: 's' });
    const prima = scaricati.length;
    const b = await modulo.nuovoTeamCpu(regPiccolo({ battleStyle: 'doubles' }), { seme: 's' });
    assert.ok(scaricati.length > prima, 'un formato diverso ha la sua preparazione');
    assert.notEqual(a.team.testo, b.team.testo);
    const dopo = scaricati.length;
    await modulo.nuovoTeamCpu(regPiccolo(), { seme: 't' });
    assert.equal(scaricati.length, dopo, 'quello di prima è ancora in memoria');
    // un formato mai visto, con un altro nome, ha i suoi team e i suoi numeri continuano
    const d = await modulo.nuovoTeamCpu(regPiccolo({ categoria: 'Formato nuovo' }));
    assert.ok(d.team);
    assert.equal(d.team.numero, 4);
});

test('nuovoTeamCpu: i team vecchi salvati nel browser (di quando si facevano in anticipo) si ripuliscono', async () => {
    const { modulo, localStorage } = await creaCpuPartita();
    localStorage.setItem('squadreCpu|ou', JSON.stringify({ firma: 'x', team: [] }));
    localStorage.setItem('squadreCpu|vgc', 'altro');
    localStorage.setItem('temaSito', 'arcade');
    await modulo.nuovoTeamCpu(regPiccolo());
    assert.deepEqual(Object.keys(localStorage), ['temaSito'], 'le altre voci restano');
});

test('nuovoTeamCpu: un formato senza abbastanza Pokémon dà nessun team e un avviso', async () => {
    const { modulo } = await creaCpuPartita();
    const r = await modulo.nuovoTeamCpu(regPiccolo({ categoria: 'Piccolo', restrizioni: { pokemon: { is_legendary: { mode: 'SPECIFIC', value: 'allowed' }, name_starts: { mode: 'VALUE', operator: 'STARTS_WITH', value: 'x' } } } }));
    assert.equal(r.team, null);
    assert.ok(r.avvisi.length);
});

test('nuovoTeamCpu: se il caricamento fallisce (rete) l\'errore arriva a chi chiama e la volta dopo si riprova', async () => {
    const { modulo } = await creaCpuPartita({ fetchFallisce: 1 });
    await assert.rejects(modulo.nuovoTeamCpu(regPiccolo()), /rete assente/);
    const r = await modulo.nuovoTeamCpu(regPiccolo());
    assert.ok(r.team, 'al secondo tentativo funziona');
});

test('nomeNeutro: la CPU si presenta come "Team N", mai col piano di gioco né col Pokémon asso', async () => {
    const { modulo } = await creaCpuPartita();
    assert.equal(modulo.nomeNeutro({ numero: 7, nome: 'CPU Tailwind · Calyrex-Shadow' }), 'Team 7');
    assert.equal(modulo.nomeNeutro({ nome: 'CPU Trick Room · Hatterene' }), 'Team 1');
    assert.equal(modulo.nomeNeutro(undefined), 'Team 1');
    // sui team veri: nessun nome mostrato contiene il piano o la specie
    for (let i = 0; i < 5; i++) {
        const { team } = await modulo.nuovoTeamCpu(regPiccolo());
        const nome = modulo.nomeNeutro(team);
        assert.match(nome, /^Team \d+$/);
        assert.ok(!/cpu|tailwind|trick|rain|sun|sand|snow|balanced|offense|stall/i.test(nome), nome);
    }
});

// ===================================================
// CABLAGGIO NELLE PAGINE
// ===================================================
test('battle-ui.js: la modalità CPU è collegata (avvio, log, richieste, errori, fine partita)', () => {
    const ui = leggi('battle-ui.js');
    assert.match(ui, /import \{ nuovoTeamCpu, nuovoCervello, meccanicheDelFormato, nomeNeutro, caricaStile, pescaPersonalita \} from '\.\/cpu-partita\.js'/);
    assert.match(ui, /import \{ caricaMatch, caricaPerProva, caricaAmichevole, caricaTappaPalestra, caricaAspetto, formatoSimulatore \} from '\.\/team-sito\.js'/);
    assert.match(ui, /parametri\.get\('cpu'\)[\s\S]{0,700}preparaCpu\(parametri\.get\('team'\)\)/);
    assert.match(ui, /return !online && lato === 'p2' && \(!!cpu \|\| \$\('bot-p2'\)\.checked\)/, 'con la CPU il lato 2 è sempre automatico');
    assert.match(ui, /if \(cpu && cpu\.cerebro\) cpu\.cerebro\.osserva\(righe\)/, 'la CPU legge il log');
    assert.match(ui, /cpu\.cerebro\.scegli\(p\.grezza, \{ errori: cpu\.errori \}\)/, 'e sceglie con il numero di rifiuti');
    assert.match(ui, /if \(cpu && lato === 'p2'\) cpu\.errori\+\+/, 'dopo un rifiuto prova la scelta successiva');
    assert.match(ui, /richiesta\.rqid !== cpu\.rqid/, 'ogni richiesta nuova riparte dalla scelta migliore');
    assert.match(ui, /else if \(cpu\) \{\s*mostraFineCpu\(vincitore\);/);
    assert.match(ui, /cpu\.cerebro = nuovoCervello\('p2', \{ piano: cpu\.team && cpu\.team\.piano, meccaniche: meccanicheDelFormato\(cpu\.giocatore && cpu\.giocatore\.regolamento\), avversario: stileCpu\.profilo \|\| true, memoria: cpu\.conMemoria \? cpu\.memoria : null, copione: cpu\.palestra \? cpu\.palestra\.copione : null, personalita: personalitaDellaPartita\(\) \}\)/,
        'un cervello nuovo a ogni partita, che conosce il piano del team, le meccaniche di generazione del formato, le abitudini di chi gioca e, in palestra, come il capo l\'ha allenata, con lo stile (la personalità) della partita');
    // il giocatore non vede il team della CPU (solo le specie, come in una partita vera)
    assert.match(ui, /openSheet: false,\s*latiNoti: \['p1'\]/);
    // se la CPU va in errore si gioca una mossa valida a caso: la partita non si blocca
    assert.match(ui, /catch \(errore\) \{\s*console\.error\('CPU:', errore\);\s*scelta = sceltaCasuale/);
});

test('battle-ui.js: il team della CPU compare ovunque col nome neutro, mai col suo nome vero', () => {
    const ui = leggi('battle-ui.js');
    assert.match(ui, /config\.p2\.nomeTeam = nomeNeutro\(team\)/);
    assert.match(ui, /return `\$\{config\.p1\.nomeTeam\} vs \$\{config\.p2\.nomeTeam\}\$\{note \? ` · \$\{note\}` : ''\}`/, 'anche nel cartello di fine partita');
    assert.match(ui, /mostraEsito\(titolo, \{ sotto: riepilogoFineCpu\(\), azioni: azioniCpu\(\) \}\)/);
    assert.ok(!/cpu\.team\.nome/.test(ui), 'nessun punto legge il nome vero del team della CPU');
    assert.ok(!/config\.p2\.nomeTeam = t\.nome/.test(ui));
});

test('battle-ui.js: la CPU compone un team a caso quando inizia la sfida; a fine partita rivincita (stesso team), un team nuovo, ritorno al Box', () => {
    const ui = leggi('battle-ui.js');
    // all'inizio della prova: un team, composto adesso (non più uno scelto da un elenco già pronto)
    assert.match(ui, /primo = await nuovoTeamCpu\(dati\.regolamento, \{ iniziali: dati\.iniziali, db: dbPerLaMeta\(\) \}\);/);
    assert.match(ui, /async function iniziaContro\(team\) \{\s*await assegnaPersonaCpu\(\);\s*cpu\.team = team;/);
    // rivincita: lo stesso team; altro team: se ne compone uno nuovo (il pulsante si disabilita mentre lavora)
    assert.ok(!/same CPU team/.test(ui), 'niente rivincita con lo stesso team della CPU');
    assert.match(ui, /Session: \$\{q\.v\} won/);
    assert.match(ui, /ev\.currentTarget\.disabled = true; altroTeamCpu\(\); \} \}, 'Another random CPU team'/);
    assert.match(ui, /async function altroTeamCpu\(\) \{[\s\S]*nuovoTeamCpu\(cpu\.giocatore\.regolamento, \{ iniziali: cpu\.giocatore\.iniziali, db: dbPerLaMeta\(\) \}\)[\s\S]*iniziaContro\(r\.team\)/);
    // se non si riesce, resta il cartello con un avviso (e i pulsanti tornano attivi)
    assert.match(ui, /cpu\.avviso = `Couldn't build another CPU team: \$\{errore\.message\}`;\s*togliCopertura\(\);\s*aggiornaFineCpu\(\);/);
    assert.ok(!/sceglieTeam|squadreCpu/.test(ui), 'i team in anticipo non ci sono più');
    assert.match(ui, /href: inApp\(\) \? 'practice\.html' : 'box\.html' \}, inApp\(\) \? 'Back to Play' : 'Back to Box'/, 'nell\'app si torna a Practice, sul sito al Box');
    assert.match(ui, /'You win!'/);
    assert.match(ui, /'The CPU wins!'/);
    // i pulsanti stanno anche nel pannello sotto lo schermo (telefoni)
    assert.match(ui, /class: 'riga-azioni centrata azioni-cpu'/);
    assert.match(ui, /document\.body\.classList\.add\('prova-cpu'\)/);
});

test('style-battle.css: sui telefoni i pulsanti di fine partita passano nel pannello e il cartello resta piccolo', () => {
    const css = leggi('style-battle.css');
    assert.match(css, /\.riga-azioni\.azioni-cpu \{ display: none;/, 'di base il pannello non li mostra (c\'è il cartello)');
    const telefono = css.slice(css.indexOf('@media (max-width: 699px)'));
    assert.match(telefono, /\.riga-azioni\.azioni-cpu \{ display: flex; \}/);
    assert.match(telefono, /body\.prova-cpu #azioni-vittoria \{ display: none; \}/);
    assert.match(telefono, /\.esito-card \{ max-width: calc\(100% - 16px\)/);
});

test('box.html: il pulsante per provare un team contro la CPU è sulla card (anche se il team è bloccato) e nel dettaglio', () => {
    const box = leggi('box.html');
    // prima di partire il Box si mette da parte (tornando dal simulatore è com'era: test/box-dopo-update.test.js), poi si cambia pagina
    assert.match(box, /function provaControCpu\(id\) \{\s*mettiDaParteIlBox\(id, 'simulatore'\);[^\n]*\n\s*window\.location\.href = 'battle\.html\?cpu=1&team=' \+ encodeURIComponent\(id\);/);
    assert.match(box, /provaControCpu\('\$\{team\.id\}'\)/, 'sulla card');
    assert.match(box, /title="Practice this team against the CPU">🎮<\/button>/);
    assert.match(box, /class="tb-prova-cpu"/, 'nel dettaglio');
    assert.match(box, /\$\{tbHtmlTagDettaglio\(team\.id\)\}/);
    // le azioni di modifica e cancellazione restano solo per i team non bloccati
    assert.match(box, /\$\{!isBloccato \? `\s*<button type="button" class="card-azione azione-modifica" onclick="event\.stopPropagation\(\); caricaTeamPerModifica/);
    // la striscia della card (box-team.css) tiene in una riga sola categoria, le tre azioni e il bilancio, anche sui telefoni stretti:
    // niente più riga a capo (le regole di prima sono tolte da style-box.css) e sotto i 360px i pallini lasciano il posto alla categoria
    assert.ok(!/\.card-actions \{ order: 3/.test(leggi('style-box.css')), 'la regola vecchia (azioni a capo) non c\'è più');
    const striscia = leggi('box-team.css');
    assert.match(striscia, /\.azione-cpu:hover/);
    assert.match(striscia, /@media \(max-width: 360px\) \{[^}]*\.card-header \{ padding-left: 10px;/);
    const css = leggi('dettagli.css');
    assert.match(css, /#teamModal \.tb-prova-cpu \{/);
    assert.match(css, /#teamModal \.tb-prova-cpu:focus-visible/);
});

test('battle.html ha i pezzi che la modalità CPU usa e nessun file nuovo da caricare a mano', () => {
    const html = leggi('battle.html');
    for (const id of ['opzione-bot', 'link-hub', 'azioni-vittoria', 'sotto-vittoria', 'testo-vittoria']) assert.match(html, new RegExp(`id="${id}"`));
    // i moduli della CPU si caricano da soli dagli import di battle-ui.js
    const partita = leggi('cpu-partita.js');
    for (const f of ['cpu-conoscenza.js', 'cpu-calcolo.js', 'azioni-mosse.js', 'cpu-avversario.js', 'cpu-ia.js', 'formato-pool.js', 'consigli.js', 'team-cpu.js', 'pkmn-sim.js']) assert.match(partita, new RegExp(`import '?[^;]*\\./${f.replace('.', '\\.')}`), f);
});

// ===================================================
// caricaMetaLega e nuovoTeamCpu con la meta della lega (settings/cpuMeta)
// ===================================================
const dbMeta = (formati, { fallisce = false } = {}) => ({
    ref: percorso => ({
        once: async () => {
            if (fallisce) throw new Error('rete assente');
            const nodo = percorso.replace(/^settings\/cpuMeta\/formati\//, '');
            return { val: () => (percorso.startsWith('settings/cpuMeta/formati/') ? (formati[nodo] || null) : null) };
        }
    })
});

test('caricaMetaLega: la meta del formato dalla chiave della categoria; senza dati, di un\'altra versione, senza database o con la rete che cade: null', async () => {
    const { modulo } = await creaCpuPartita();
    const meta = { v: 1, team: 20, set: 120, specie: { incineroar: 0.5 }, mosse: {}, classi: {}, squadra: {} };
    assert.deepEqual(await modulo.caricaMetaLega(dbMeta({ ou: meta }), { categoria: 'OU' }), meta);
    assert.deepEqual(await modulo.caricaMetaLega(dbMeta({ vgcgen9: meta }), { categoria: 'VGC Gen 9' }), meta);
    assert.equal(await modulo.caricaMetaLega(dbMeta({}), { categoria: 'OU' }), null);
    assert.equal(await modulo.caricaMetaLega(dbMeta({ ou: { ...meta, v: 2 } }), { categoria: 'OU' }), null);
    assert.equal(await modulo.caricaMetaLega(null, { categoria: 'OU' }), null);
    assert.equal(await modulo.caricaMetaLega(dbMeta({ ou: meta }), {}), null);
    assert.equal(await modulo.caricaMetaLega(dbMeta({ ou: meta }, { fallisce: true }), { categoria: 'OU' }), null);
});

test('nuovoTeamCpu con il database: la meta si legge una volta sola per formato e il team esce lo stesso; se il database non risponde, la CPU compone come prima', async () => {
    const { modulo } = await creaCpuPartita();
    let letture = 0;
    const db = { ref: () => ({ once: async () => { letture++; return { val: () => null }; } }) };
    const a = await modulo.nuovoTeamCpu(regPiccolo(), { db, seme: 'meta-1' });
    const b = await modulo.nuovoTeamCpu(regPiccolo(), { db, seme: 'meta-2' });
    assert.ok(a.team && b.team);
    assert.equal(letture, 1, 'una lettura per formato, non una per team');
    const { modulo: altro } = await creaCpuPartita();
    const c = await altro.nuovoTeamCpu(regPiccolo(), { db: dbMeta({}, { fallisce: true }), seme: 'meta-3' });
    assert.ok(c.team && c.team.testo, 'con la rete che cade il team esce comunque');
});
