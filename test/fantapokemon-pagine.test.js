'use strict';
// Il fantapokémon nelle pagine e nelle Function: che sia collegato dappertutto, e che i punti che trattano a parte i formati senza team
// da iscrivere (Random) trattino allo stesso modo anche il fantapokémon.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { caricaTeamSito } = require('./ayuda-sim.js');
const F = require('../docs/fantapokemon.js');
const FR = require('../docs/formato-random.js');
const Palestra = require('../docs/palestra.js');

const leggi = rel => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

const REG = { categoria: 'Fanta Gen 9', strutturaSito: 'fanta', genRuleType: 'within', genRuleValue: '9', battleStyle: 'singles', generationalMechanics: false, fanta: F.campiRegolamento({}).fanta };

test('Function fantaPartita: esposta, con la stessa gestione degli errori delle altre della partita', () => {
    const src = leggi('functions/index.js');
    assert.match(src, /exports\.fantaPartita = richiamabile\('fantaPartita'\)/);
    assert.match(leggi('functions/partita.js'), /return \{ apriPartita, pronto, inviaScelta, annullaScelta, salvaPartita, fantaPartita,/);
    // il server porta con sé i dati che servono a filtrare il pool con le regole del formato
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'functions', 'pkm-gens', 'pokedex_base.json')));
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'functions', 'formato-pool.js')));
});

test('il formato di Showdown di un fantapokémon è lo stesso sul server e nel sito (custom game, 4 su 6, clausole dei custom)', async () => {
    const server = leggi('functions/partita.js');
    const fn = new Function('FormatoRandom', server.slice(server.indexOf('function generazioneFormato'), server.indexOf('function trovaRegolamento')) + '\nreturn { formatoSimulatore };')(FR);
    const sito = await caricaTeamSito();
    for (const reg of [REG, { ...REG, generationalMechanics: true }, { ...REG, battleStyle: 'doubles', genRuleValue: '9' }, { ...REG, genRuleValue: '4' }, { ...REG, genRuleValue: '2', battleStyle: 'doubles' }]) {
        assert.equal(fn.formatoSimulatore(reg), sito.formatoSimulatore(reg), JSON.stringify(reg));
    }
    // le meccaniche seguono il Random Battle (Teracristal e Dynamax ammessi), qualunque cosa dica il regolamento
    assert.equal(fn.formatoSimulatore(REG), 'gen9customgame@@@Picked Team Size = 4,HP Percentage Mod,Sleep Clause Mod,Endless Battle Clause');
    assert.equal(fn.formatoSimulatore({ ...REG, genRuleValue: '8' }), 'gen8customgame@@@Picked Team Size = 4,HP Percentage Mod,Sleep Clause Mod,Endless Battle Clause');
    assert.equal(fn.formatoSimulatore({ ...REG, strutturaSito: 'anything_goes' }).includes('Sleep Clause Mod'), false, 'Anything Goose resta senza clausole');
});

test('la pagina di battaglia carica il fantapokémon e usa la Function; le amichevoli e le stagioni hanno la stessa lobby', () => {
    const src = leggi('docs/battle-ui.js');
    assert.match(src, /import '\.\/fantapokemon\.js'/);
    assert.match(src, /import '\.\/fanta-lobby\.js'/);
    assert.match(src, /httpsCallable\('fantaPartita'\)/);
    assert.match(src, /function disegnaLobby\(\) \{\n    if \(online\.info\.fanta\) return disegnaLobbyFanta\(\);/);
    assert.match(src, /function disegnaLobbyAmichevole\(\) \{\n    if \(online\.info\.fanta\) return disegnaLobbyFanta\(\);/);
    // come nei Random, il proprio team si legge dalla richiesta del simulatore; ma l'anteprima squadre c'è (non si nasconde l'avversario)
    assert.match(src, /\(online\.info\.random \|\| online\.info\.fanta\) && mioLato && lato === mioLato/);
    assert.match(src, /senzaAnteprima: !!online\.info\.random,/);
    assert.match(src, /senzaAnteprima: !!\(online\.info && online\.info\.random\)/);
    // il fantateam vale per tutto il match: niente "team cambiabili" nella rivincita
    assert.match(src, /f\.serie > 1 && !online\.info\.random && !online\.info\.fanta/);
    assert.match(leggi('docs/style-battle.css'), /\.fanta-gif \{/);
});

test('la lobby del fantapokémon: GIF con il tooltip di Showdown, il fantateam nella fascia dei comandi con indietro/Clear/Ready (anche nell\'app)', () => {
    const ui = leggi('docs/battle-ui.js');
    const extra = leggi('docs/battle-extra.js');
    const css = leggi('docs/style-battle.css');
    // i tooltip sono quelli delle colonne dei player (htmlPokemon), per un set che non è ancora in battaglia
    assert.match(ui, /import \{[^}]*mostraTooltipSet, nascondiTooltipSet, lasciaBattaglia \} from '\.\/battle-extra\.js'/);
    assert.match(extra, /export function mostraTooltipSet\(elem, set, \{ gen = 9, lato = 'p1' \} = \{\}\)/);
    assert.match(extra, /htmlPokemon\(tt, null, serverDaSet\(tt\.battle, set, null\), \{ attivo: false, daSheet: true, lato, etichettaStat: 'Stats' \}\)/);
    assert.match(ui, /collegaTooltipFanta\(\);/, 'si collega all\'avvio della pagina');
    assert.match(ui, /'\.fanta-gif, \.fanta-casella\.piena'/, 'sulle GIF del pool e sulle caselle del fantateam');
    assert.match(ui, /pointerType === 'mouse'/, 'sui telefoni il tooltip viene col tocco lungo');
    // lo schermo e la fascia sotto: stesse opzioni, rifatte a ogni disegno (la fascia si ridisegna anche da sola)
    assert.match(ui, /self\.FantaLobby\.pannello\(document, \{ \.\.\.opzioni\(\), conTestata: inApp\(\) \}\)/);
    assert.match(ui, /mostraBarraLobby\(mioLato, \(\) => self\.FantaLobby\.barra\(document, opzioni\(\)\), \(\) => self\.FantaLobby\.testata\(document, opzioni\(\)\)\)/);
    assert.match(ui, /mostraBarraLobby\('p1', \(\) => self\.FantaLobby\.barra\(document, opzioni\(\)\), \(\) => self\.FantaLobby\.testata\(document, opzioni\(\)\)\)/);
    assert.match(ui, /indietro: \(\) => modifica\(\(online\.fantaSel \|\| \[\]\)\.slice\(0, -1\)\),\s*svuota: \(\) => modifica\(\[\]\)/);
    assert.match(ui, /function disegnaPannello\(lato\) \{\n    if \(barraLobby && lato === barraLobby\.lato\) return disegnaBarraLobby\(\);/);
    assert.match(ui, /\$\(`corpo-\$\{barraLobby\.lato\}`\)\.replaceChildren\(barraLobby\.disegna\(\)\)/, 'nella fascia bianca sotto lo schermo');
    assert.match(ui, /if \(inApp\(\)\) \{[^}]*fanta-barra-dentro/, 'nell\'app la lobby copre tutto: la barra sta in fondo alla lobby');
    assert.match(css, /html\.app body\.lobby-fanta \.cab-insegna \{ display: none; \}/);
    assert.match(css, /\.fanta-casella \{/);
    assert.match(css, /\.fanta-azioni \{/);
});

test('Practice vs CPU: l\'intro e lo sfondo "sfida" vengono prima della scelta dei fantateam, e la battaglia dopo "Ready" parte senza una seconda intro', () => {
    const ui = leggi('docs/battle-ui.js');
    const fanta = ui.slice(ui.indexOf('async function preparaCpuFanta'), ui.indexOf('// Colonne dei player: il proprio team si vede'));
    // l'intro parte subito (anticipaIntroCpu) e si apre sulla lobby (introPronta); l'avversario e lo sfondo "sfida" sono già dietro
    assert.match(fanta, /anticipaIntroCpu\(profilo\.then\(p => p\.nome\)\)/);
    assert.match(fanta, /await assegnaPersonaCpu\(\);[\s\S]*disegnaLobbyFantaCpu\(\);\s*introPronta\(\);/);
    // dalla seconda volta ("New fantateams") l'intro riparte da qui, con un avversario nuovo, prima della lobby
    assert.match(fanta, /if \(!introSet && !personaAnticipata\) copriSubito\(\);/);
    assert.match(fanta, /if \(!introSet\) introVersus\(undefined, \{ attendi: true \}\);/);
    assert.match(fanta, /lasciaBattaglia\(\);/, 'le colonne non mostrano i Pokémon della battaglia di prima');
    // dopo "Ready": niente intro, la partita parte
    const inizia = fanta.slice(fanta.indexOf('async function iniziaFantaCpu'), fanta.indexOf('// Rivincita'));
    assert.doesNotMatch(inizia, /copriSubito|introVersus|assegnaPersonaCpu/);
    assert.match(ui, /if \(cpu && cpu\.fanta && cpu\.fanta\.introFatta\) \{\n\s*cpu\.fanta\.introFatta = false;/);
    // la rivincita con gli stessi fantateam ha la sua intro (è una battaglia nuova)
    const rivincita = fanta.slice(fanta.indexOf('async function rivincitaFantaCpu'), fanta.indexOf('function avviaFantaCpu'));
    assert.match(rivincita, /copriSubito\(\);\s*await assegnaPersonaCpu\(\);/);
    assert.match(rivincita, /f\.introFatta = false;/);
    assert.match(ui, /onclick: rivincitaFantaCpu \}, 'Rematch · same fantateams'/);
    assert.match(ui, /onclick: nuovoFantateamCpu \}, 'New fantateams'/);
});

test('team del Box e partite amichevoli: il fantapokémon non ne carica', () => {
    assert.match(leggi('docs/team-sito.js'), /info\.random \|\| info\.fanta \? \[\] : await caricaTeamAmichevoli/);
    assert.match(leggi('docs/team-sito.js'), /struttura === 'custom' \|\| struttura === 'fanta'/);
    const box = leggi('docs/box.html');
    assert.equal((box.match(/=== 'fanta'/g) || []).length >= 2, true, 'né nell\'elenco dei formati del filtro, né in quello del Team Builder');
});

test('Formats: il tipo Fantapokémon, i crediti e le fasce, e le regole del custom restano', () => {
    const html = leggi('docs/formats.html');
    assert.match(html, /<script src="fantapokemon\.js"><\/script>/);
    assert.ok(html.indexOf('formato-random.js') < html.indexOf('fantapokemon.js'), 'fantapokemon.js ha bisogno di formato-random.js');
    assert.doesNotMatch(html, /<option value="fanta">/, 'non è un tipo a parte: è un figlio del Random Battle');
    assert.match(html, /<input type="checkbox" id="random-fanta" onchange="gestisciCambioTipoFormato\('random'\)">/);
    assert.match(html, /const tipoFormato = tipoEffettivo\(\);/);
    assert.match(html, /payload\.generationalMechanics = true;/, 'le meccaniche seguono il Random Battle: niente spunta');
    for (const id of ['section-fanta', 'random-fanta', 'fanta-crediti', 'fanta-squadra', 'fanta-fasce', 'fanta-aggiungi-fascia', 'fanta-problemi']) assert.match(html, new RegExp(`id="${id}"`), id);
    // salvare: la configurazione si controlla e finisce nel regolamento, insieme alle regole del custom
    assert.match(html, /Object\.assign\(payload, FantaPokemon\.campiRegolamento\(configFanta\)\)/);
    assert.match(html, /FantaPokemon\.problemiConfig\(configFanta\)/);
    assert.match(html, /if \(tipoFormato === 'custom' \|\| tipoFormato === 'fanta'\) \{\n            const campi/);
    // modificare: la configurazione torna nell'editor e le restrizioni si ripopolano
    assert.match(html, /if \(formato\.strutturaSito === 'fanta'\) impostaConfigFanta\(FantaPokemon\.configDi\(formato\)\)/);
    // lo stile, la generazione e la tier li decide il Random Battle scelto
    assert.match(html, /scatolaObbligatori\.style\.display = tipo === 'fanta' \? 'none' : ''/);
    assert.match(leggi('docs/style-formats.css'), /\.fanta-fascia-riga \{/);
});

test('Hub, Profilo, Match, Admin e amichevoli: nessun team da iscrivere nei fantapokémon, come nei Random', () => {
    assert.match(leggi('docs/hub.html'), /counterHTML = eRandom \? 'RANDOM' : eFanta \? 'FANTA'/);
    assert.match(leggi('docs/hub.html'), /const isFull = senzaTeam \|\|/);
    assert.match(leggi('docs/profile.html'), /\['random', 'fanta'\]\.includes\(String\(r\.strutturaSito/);
    const matches = leggi('docs/matches.html');
    assert.match(matches, /eFanta \? 'Fantateams' : 'Random teams'/);
    assert.match(matches, /etichettaSenzaTeam\(info\.categoria\)/);
    assert.match(leggi('docs/admin.html'), /\(Fantapokémon\)/);
    const amichevoli = leggi('docs/amichevoli.js');
    assert.match(amichevoli, /const eFanta = reg =>/);
    assert.match(amichevoli, /giocabile: f\.random \|\| f\.fanta \|\| nostri > 0/);
    assert.match(amichevoli, /cambioTeam: serie > 1 && !scelta\.random && !scelta\.fanta && cambioTeam/);
});

test('la palestra non ammette un fantapokémon (i suoi team sono quelli del Box)', () => {
    assert.equal(Palestra.eDoppio({ ...REG, battleStyle: 'doubles' }), false);
    assert.equal(Palestra.eDoppio({ categoria: 'Custom doppio', strutturaSito: 'custom', battleStyle: 'doubles', genRuleValue: '9' }), true);
});

test('il riepilogo del formato (tooltip) dice il pool (non crediti e fasce); il campo fisso resta come nei custom', () => {
    const T = require('../docs/formato-tooltip.js');
    const html = T.generaRiepilogoFormatoHtml('Fanta Gen 9', { ...REG, descrizioneBreve: 'Fantacalcio con i Pokémon', campoFisso: ['rain'] });
    assert.match(html, /Fantapok.mon/);
    assert.match(html, /gen9randombattle/);
    assert.doesNotMatch(html, /for 6 Pok.mon|Price bands|Credits/, 'crediti e fasce non stanno nel riepilogo');
    assert.doesNotMatch(html, /Built before each match/);
    assert.match(html, /Pokémon Origin/);
});

test('REGOLE-DATABASE.md spiega il formato e il nodo chiuso fantaSquadre', () => {
    const doc = leggi('REGOLE-DATABASE.md');
    assert.match(doc, /Formato \*\*Fantapokémon\*\*/);
    assert.match(doc, /`fantaSquadre\/<uid>\/<formato>` e `fantaSquadre\/<uid>\/<formato>__amichevole` \(\*\*chiusi al sito\*\*/);
    assert.match(doc, /\(`partiteServer`, `fantaSquadre`,/);
    assert.equal(/"fantaSquadre"\s*:\s*\{[^}]*"\.read"\s*:\s*true/.test(doc), false, 'il nodo non si apre mai al sito');
});

test('Practice vs CPU: ogni formato Random Battle (anche il fantapokémon) ha il suo tasto nella scheda del formato', () => {
    const html = leggi('docs/formats.html');
    assert.match(html, /href="battle\.html\?cpu=1&random=\$\{encodeURIComponent\(random\.id\)\}/, 'il Random di sempre');
    assert.match(html, /if \(FantaPokemon\.eFanta\(formatoDati\)\) \{\s*blocksHtml \+= riquadro\('Practice'[\s\S]*battle\.html\?cpu=1&fanta=\$\{encodeURIComponent\(formatName\)\}/);
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /else if \(parametri\.get\('fanta'\)\) preparaCpuFanta\(parametri\.get\('fanta'\)\)/);
    assert.match(ui, /import '\.\/fanta-server\.js'/);
    assert.match(ui, /FantaPokemon\.squadraCasuale\(sue\.voci, c, /, 'la CPU sceglie a caso dal suo pool');
    assert.match(ui, /if \(cpu\.fanta\) \{[\s\S]*Rematch · same fantateams[\s\S]*New fantateams/);
    assert.match(ui, /f\.server\.vista\(f\.pool\.voci\)/, 'il pool della prova ha i dati per il tooltip (natura, EV, IV)');
});

test('fanta-server.js funziona anche nel browser (self.FantaServer): il pool si crea con { Teams, Dex } del sito e la scheda dei Pokémon già letta', async () => {
    const vm = require('node:vm');
    const { caricaRandoms } = require('./ayuda-sim.js');
    const { sim } = await caricaRandoms();
    const FormatoPool = require('../docs/formato-pool.js');
    const finestra = { FantaPokemon: F, FormatoPool };
    finestra.self = finestra;
    vm.runInNewContext(leggi('docs/fanta-server.js'), finestra);
    assert.equal(typeof finestra.FantaServer.creaFanta, 'function');
    const base = JSON.parse(leggi('docs/pkm-gens/pokedex_base.json'));
    const server = finestra.FantaServer.creaFanta({ Teams: sim.Teams, Dex: sim.Dex }, { pokedexBase: base });
    const pool = server.creaPool({ reg: { ...REG }, nome: 'Didi', seme: 'browser' });
    assert.equal(pool.voci.length, 20);
    const scelti = F.squadraCasuale(pool.voci, F.configDi(REG), 'x');
    assert.equal(F.validaScelta(pool.voci, scelti, F.configDi(REG)).ok, true);
    assert.equal(server.impacchetta(pool.voci, scelti).split(']').length, 6);
});

test('il timer del fantateam: spunta nell\'editor, specchietto con countdown in lobby, a zero il fantateam si completa a caso (online dal server, contro la CPU dal browser)', () => {
    const html = leggi('docs/formats.html');
    assert.match(html, /<input type="checkbox" id="fanta-timer" onchange="aggiornaTimerFanta\(\)">/);
    assert.match(html, /id="fanta-timer-minuti"[^>]*value="5"/, 'standard 5 minuti');
    assert.match(html, /timer: \{ attivo: !!\(document\.getElementById\('fanta-timer'\)/);
    assert.match(html, /config\.timer && config\.timer\.attivo/, 'in modifica la spunta torna com\'era');
    assert.doesNotMatch(html, /to build the team/, 'la scheda del formato non ha più la voce Timer');

    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /function avviaTimerFanta\(fine, onScade\)/);
    assert.match(ui, /chiediFanta\(\{ azione: 'scadenza', scelti: online\.fantaSel \|\| \[\] \}\)/, 'online: lo fa il server');
    assert.match(ui, /online\.fantaFine = r\.timer \? Date\.now\(\) \+ r\.timer\.restano : 0/, 'il server dice quanto resta');
    assert.match(ui, /FantaPokemon\.squadraCasuale\(f\.pool\.voci, self\.FantaPokemon\.configDi\(f\.reg\), Math\.random\(\)\.toString\(36\)\.slice\(2\), f\.scelti\)/, 'contro la CPU: dal browser, partendo dalle scelte fatte');
    assert.match(ui, /nascondiLobby\(\) \{[^}]*fermaTimerFanta\(\);[^}]*modoLobbyFanta\(false\)/);

    const server = leggi('functions/partita.js');
    assert.match(server, /azione === 'scadenza'/);
    assert.match(server, /FantaPokemon\.squadraCasuale\(stato\.voci, stato\.config, crypto\.randomBytes\(8\)\.toString\('hex'\), parziali\)/);
    assert.match(server, /The time is not over yet/);
    assert.match(server, /const \{ timer, \.\.\.config \} = FantaPokemon\.configDi\(reg\)/, 'il timer non entra nella firma del pool');
});

test('la lobby non è la pagina di una battaglia: niente scocca del simulatore né cronaca, rettangolo centrale più grande (html[data-lobby-fanta])', () => {
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /function modoLobbyFanta\(attivo\) \{\s*if \(inApp\(\)\) return;/);
    assert.match(ui, /window\.dispatchEvent\(new Event\('tavolo-rimisura'\)\)/, 'le colonne e gli avatar si risistemano come quando si nasconde la cronaca');
    assert.match(ui, /function disegnaLobbyFanta\(\) \{\s*nascondiMessaggio\(\);\s*modoLobbyFanta\(true\);/);
    assert.match(ui, /nascondiEsito\(\);\s*nascondiMessaggio\(\);\s*modoLobbyFanta\(true\);/);
    const css = leggi('docs/style-battle.css');
    assert.match(css, /html\[data-lobby-fanta\] \.colonna-log \{ display: none; \}/);
    assert.match(css, /html\[data-lobby-fanta\] \.cab-insegna, html\[data-lobby-fanta\] \.cab-campo \{ display: none; \}/);
    assert.match(css, /html\[data-lobby-fanta\] \{ --w-console: 880px; \}/);
    assert.match(css, /html\[data-modo="fit"\]\[data-lobby-fanta\] \.tavolo \{[^}]*grid-template-areas: "hub cons servizi" "p1 cons p2"/, 'le stesse regole della cronaca nascosta');
});

test('i crediti e il timer stanno fuori dal rettangolo di scelta (#fanta-cima sopra la console), la console si sdoppia in tre pezzi', () => {
    const html = leggi('docs/battle.html');
    assert.match(html, /<div class="fanta-cima" id="fanta-cima" hidden><\/div>\s*<div class="cab-insegna">/);
    assert.match(html, /<script src="medaglione-pkm\.js"><\/script>/, 'i colori dei tipi per i dischi');
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /cima\.replaceChildren\(barraLobby\.testata\(\)\)/);
    assert.match(ui, /self\.FantaLobby\.testata\(document, opzioni\(\)\)/);
    const css = leggi('docs/style-battle.css');
    assert.match(css, /html\[data-lobby-fanta\] \.console \{[^}]*background: transparent; border: 0; box-shadow: none/);
    assert.match(css, /html\[data-lobby-fanta\] \.cab-schermo \{[^}]*border: var\(--bordo-forte\)/);
    assert.match(css, /html\[data-lobby-fanta\] \.velo\.lobby \{[^}]*repeating-conic-gradient/, 'il rettangolo ha uno sfondo');
    assert.match(css, /\.lobby \.fanta-sopra \{ position: sticky/, 'sticky solo quando sta dentro la lobby');
});

test('gli elementi della lobby seguono il tema scelto: angoli (--raggio), bordi e ombre dalle variabili del tema, anche nella parata', () => {
    const css = leggi('docs/style-battle.css');
    for (const sel of [/\.fanta-conto \{[^}]*border-radius: var\(--raggio\)/, /\.fanta-timer \{[^}]*border-radius: var\(--raggio\)/, /\.fanta-barra \{[^}]*border-radius: var\(--raggio\)/,
        /\.fanta-fascia-prezzo \{[^}]*border-radius: var\(--raggio\)/, /\.fanta-casella-prezzo \{[^}]*border-radius: var\(--raggio\)/,
        /html\[data-lobby-fanta\] \.cab-schermo \{[^}]*border-radius: var\(--raggio\)/, /html\[data-lobby-fanta\] \.comandi \{[^}]*border-radius: var\(--raggio\)/,
        /html\[data-lobby-fanta\] \.fanta-fascia \{[^}]*border: var\(--bordo\)[^}]*border-radius: var\(--raggio\)/]) assert.match(css, sel, String(sel));
    const parata = leggi('docs/fanta-parata.css');
    assert.match(parata, /\.fp-fondo \{[^}]*backdrop-filter: blur/, 'lo schermo dietro si sfoca');
    assert.doesNotMatch(parata, /fp-nome|fp-titolo|fp-raggi/, 'niente nomi, titolo né raggi: solo i Pokémon');
});

test('il tag "Ready" compare sotto i badge dell\'allenatore di chi è pronto nella lobby, e sparisce fuori dalla lobby', () => {
    const extra = fs.readFileSync(path.join(__dirname, '..', 'docs', 'battle-extra.js'), 'utf8');
    assert.match(extra, /export function segnaPronti\(pronti = \{\}\)/);
    assert.match(extra, /tag\.className = 'tag-pronto';[\s\S]*?tag\.hidden = !S\.pronti\[lato\];[\s\S]*?dopoScheda\.after\(tag\)/, 'sotto la scheda (titolo, ELO, badge)');
    assert.match(extra, /document\.querySelector\(`#lato-\$\{lato\} \.tag-pronto`\)/);
    const ui = fs.readFileSync(path.join(__dirname, '..', 'docs', 'battle-ui.js'), 'utf8');
    assert.match(ui, /segnaPronti\(online\.stato === 'lobby' \|\| online\.stato === 'tra_set' \? online\.pronti : \{\}\);/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-battle.css'), 'utf8'), /\.tag-pronto \{[^}]*border: 2px solid var\(--inchiostro\)/);
});

test('lobby del fantateam: suona la canzone preferita di chi è loggato (se non è in palestra), segue il volume del sito e sfuma quando la lobby sparisce', () => {
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /function nascondiLobby\(\) \{\s*\$\('lobby'\)\.hidden = true;\s*fermaMusicaLobby\(\);/);
    assert.match(ui, /function disegnaLobbyFantaCpu\(\) \{\s*const f = cpu\.fanta;\s*avviaMusicaLobby\(config\.p1\.id\);/);
    assert.match(ui, /if \(mioLato\) avviaMusicaLobby\(online\.info\[mioLato\] && online\.info\[mioLato\]\.id\);/);
    assert.match(ui, /ref\(`players\/\$\{idGiocatore\}\/info`\)[\s\S]*?self\.Palestra\.urlMusica\(info\.musicaPreferita\)/, 'la canzone è quella del profilo, solo se l\'indirizzo è sicuro');
    assert.match(ui, /if \(musicaLobby \|\| musicaCapo \|\| !idGiocatore/, 'non in palestra, non due volte');
    assert.match(ui, /suonaMusicaCapo\(\);\s*suonaMusicaLobby\(\);/, 'il bottone del volume vale anche per lei');
    assert.match(ui, /if \(audioSpento\(\)\) \{ voce\.audio\.pause\(\); return; \}/);
    assert.match(leggi('docs/style-battle.css'), /\.tt-testa, #tooltipwrapper \.tooltip h2:first-child \{ border-radius: max\(0px, calc\(var\(--raggio\) - 3px\)\)/, 'tooltip nel tema Soft: la testata segue la curva');
});

test('musicaLobby è dichiarata prima che la pagina parta (preparaAudio la legge subito: niente "before initialization")', () => {
    const ui = leggi('docs/battle-ui.js');
    const dichiarata = ui.indexOf('let musicaLobby = null;');
    assert.ok(dichiarata > 0 && ui.split('let musicaLobby').length === 2, 'una sola dichiarazione');
    assert.ok(dichiarata < ui.indexOf('\npreparaAudio();'), 'prima della chiamata a preparaAudio()');
});

test('la campanella: le amichevoli in corso hanno il tasto Close (con conferma); annullare il Ready del fantateam rilegge lo stato e il timer non riparte durante', () => {
    const sfide = leggi('docs/sfide.js');
    assert.match(sfide, /azioni: \[collegamento\('Play', 'si', linkAmichevole\(id\)\), chiudiAmichevole\(id\)\]/);
    assert.match(sfide, /await rispondiAmichevole\(id, 'chiudi'\);/);
    assert.match(sfide, /'Sure\? Tap again'/, 'secondo tocco per confermare');
    const ui = leggi('docs/battle-ui.js');
    assert.match(ui, /annulla: annullaProntoFanta,/);
    assert.match(ui, /async function annullaProntoFanta\(\) \{[\s\S]*?prontoPartita'\)\(\{ id: online\.id, pronto: false \}\)[\s\S]*?httpsCallable\('fantaPartita'\)\(\{ id: online\.id \}\)[\s\S]*?online\.fantaFine = /);
    assert.match(ui, /const timerAttivo = !!online\.fanta\.timer && !online\.pronti\[mioLato\] && !online\.invioLobby;/);
});

test('app: niente parata dei Pokémon prima della partita (come l\'intro VS, che nell\'app non c\'è); la lobby del fantateam ha il suo foglio compatto', () => {
    const fs = require('node:fs'), path = require('node:path');
    const ui = fs.readFileSync(path.join(__dirname, '..', 'docs', 'battle-ui.js'), 'utf8');
    assert.match(ui, /if \(inApp\(\) \|\| !self\.FantaParata \|\| !squadra\.length\) return avvia\(\);/);
    assert.match(ui, /if \(!self\.BattleIntro \|\| \(!config && !contesto\) \|\| inApp\(\)\) \{ togliCopertura\(\); return; \}/, 'l\'intro VS non parte nell\'app');
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app-battaglia.css'), 'utf8');
    assert.match(css, /html\.app body\.lobby-fanta \.lobby-sotto \{ display: none; \}/, 'via la frase sotto al titolo');
    assert.match(css, /html\.app body\.lobby-fanta \.fanta-fascia \{\s*display: grid; grid-template-columns: 112px minmax\(0, 1fr\);/, 'una fascia per riga: etichetta a sinistra, GIF di seguito');
    assert.match(css, /html\.app body\.lobby-fanta \.fanta-gif \{ width: 46px; height: 46px;/);
});
