// =====================================================
// BATTLE UI
// Campo, animazioni, cronaca e tooltip sono quelli di Pokémon Showdown
// (lo stesso motore grafico dei replay: battle.js, caricato in battle.html).
// Questo file aggiunge ciò che è del sito: lobby, comandi, set, salvataggio.
// I testi visibili sono in inglese, come il resto del sito.
//
// Quattro modi di aprire la pagina:
//   battle.html?stagione=S&showdown=ID&match=N           -> match ONLINE (turni sul server)
//   battle.html?stagione=S&showdown=ID&match=N&locale=1  -> stessi team, stesso schermo (prove)
//   battle.html?cpu=1&team=ID                            -> prova del proprio team (dal Box) contro la CPU
//   battle.html?cpu=1&random=gen9randombattle            -> Random Battle di Showdown contro la CPU: team a caso per tutti e due
//   battle.html?cpu=1&palestra=ID&tappa=0&team=ID_TEAM   -> una tappa della palestra di un allenatore (palestra.js): il tuo team contro il suo, con il suo vantaggio
//   battle.html?cpu=1&allenamento=0&team=ID_TEAM         -> l'allenamento della CPU della tua palestra (cpu-copione.js): giochi il team della tappa 1 e la CPU guarda come lo giochi
//   battle.html?amichevole=ID                            -> partita amichevole tra due giocatori (niente punti, niente salvataggi)
//   battle.html                                           -> team di prova (sviluppo)
// =====================================================

import {
    BattagliaLocale, StatoCampo, leggiRichiesta, richiedeBersaglio,
    bersagliScegliibili, candidatiCambio, mossaEffettiva, sceltaCasuale, setDaTeam
} from './motore-battaglia.js';
import { Dex as DexSim, Teams } from './pkmn-sim.js';
import { caricaMatch, caricaPerProva, caricaAmichevole, caricaTappaPalestra, caricaAspetto, formatoSimulatore } from './team-sito.js';
import { nuovoTeamCpu, nuovoCervello, meccanicheDelFormato, nomeNeutro, caricaStile, pescaPersonalita } from './cpu-partita.js';
import { BattagliaOnline } from './motore-online.js';
import { TEAM_PROVA_1, TEAM_PROVA_2 } from './team-prova.js';
import './formato-random.js';   // self.FormatoRandom: i formati Random Battle di Showdown
import './fantapokemon.js';       // self.FantaPokemon: i formati fantapokémon (crediti, fasce di prezzo)
import './fanta-lobby.js';        // self.FantaLobby: il pannello dove si compone il fantateam
import './formato-pool.js';       // self.FormatoPool: le regole del formato (leggendari, tipi...) per il pool del fantateam
import './fanta-server.js';       // self.FantaServer: il pool di un fantateam (lo stesso del server), qui per la prova contro la CPU
import './nomi-unici.js';       // self.NomiUnici
import './nomi-log.js';         // self.NomiLog
import './illusione-client.js'; // self.IllusioneClient: l'Illusione svelata non azzera i potenziamenti
import './team-bloccati.js';
import './db-leggero.js';    // self.TeamBloccati: quali team non si modificano più
import './editor-team.js';      // self.EditorTeam: il Box aperto in una finestra per modificare il team
import './note-team.js';        // self.NoteTeam: il bloc notes del team che si sta provando
   import { installa as installaSchede, impostaPartita, seguiBattaglia, segnaPronti, efficaciaBersaglio, mostraTooltipSet, nascondiTooltipSet, lasciaBattaglia } from './battle-extra.js';
const CONFIG_PROVA = {
    formato: 'gen8vgc2022',
    etichetta: 'Test · VGC Gen 8',
    p1: { nome: 'Didi', team: TEAM_PROVA_1 },
    p2: { nome: 'Luca', team: TEAM_PROVA_2 }
};
const MATCH_PER_SHOWDOWN = 3;

// Pokémon identici nello stesso team (due Calyrex-Shadow): il client di Showdown non li distingue.
// Le righe del log passano di qui prima di arrivargli: i doppioni prendono nomi diversi. Se il server
// manda già nomi unici (functions/nomi-unici.js, dopo il deploy) non cambia nulla. Vedi nomi-log.js.
const riscrittoreLog = self.NomiLog.creaRiscrittore({
    baseDi: specie => DexSim.species.get(specie).baseSpecies,
    nomeForma: self.NomiUnici.nomeForma,
    conNumero: self.NomiUnici.conNumero
});
const PAUSA_TRA_SET = 10;   // secondi di pausa tra un set e il successivo (si può saltare col tasto)

// Classi del client di Showdown, raccolte in battle.html
const PS = window.PSClient || null;
const jq = window.jQuery;

const $ = id => document.getElementById(id);
// nell'app (classe "app" su <html>, la mette app.js) si arriva e si torna da Play (practice.html)
const inApp = () => document.documentElement.classList.contains('app');
let config = null;          // { formato, etichetta, p1: { nome, team }, p2: { nome, team } }
let battaglia, stato, pannelli, finita;

// Solo nella prova contro la CPU: { cerebro, team (quello della CPU che sta giocando), giocatore, errori, rqid,
// chiaveTeam (il team nel Box), modificabile (null mentre si controlla, poi true/false), avviso (testo sul cartello di fine
// partita), problemi (perché il team, dopo una modifica, non si può giocare), ultimoVincitore, generando (si sta
// componendo un altro team della CPU) }
let cpu = null;
// Le abitudini di chi gioca contro la CPU (players/<id>/stile, cpu-avversario.js): si leggono una volta per giocatore. Il cervello le usa per prevedere cosa
// farà (si para, cambia, usa una mossa di stato) e impara da quello che fa in partita; finché non arrivano (o per chi non ha il login) parte dalla media della lega.
let stileCpu = { id: '', profilo: null };
function studiaGiocatore(id) {
    if (!id || stileCpu.id === id) return;
    stileCpu = { id, profilo: null };
    caricaStile(firebase.database(), id).then(profilo => {
        if (stileCpu.id !== id) return;
        stileCpu.profilo = profilo;
        if (cpu && cpu.cerebro) cpu.cerebro.impostaAvversario(profilo);      // arrivate a partita iniziata: da adesso le usa
    }).catch(() => { /* senza le sue abitudini la CPU parte dalla media della lega */ });
}
// Il database per leggere cosa si gioca nella lega (la CPU ne compone i team): se Firebase non c'è, la CPU compone come sempre
function dbPerLaMeta() { try { return typeof firebase !== 'undefined' ? firebase.database() : null; } catch (e) { return null; } }
let editor = null;          // { frame, pronto } mentre la finestra dell'editor del team è aperta
let generatoriRandom = null; // la promessa del caricamento di pkmn-randoms.js (i team dei formati Random), solo quando serve

// Solo online
let mioLato = null;         // 'p1' o 'p2'; null = locale (entrambi i lati) o spettatore
let online = null;          // { id, info, funzioni, stato, pronti, risultati, sceltaAvversario, datiMatch, giaSalvato }

// Scena di Showdown del set in corso
let scena = null;           // { battle, tooltips, righe, turnoVisto }
let versusInCorso = 0, versusPronto = Promise.resolve();     // lo sfondo "sfida" è in costruzione? (vestiVersus: l'intro lo aspetta)
// L'intro "VS" che aspetta che la partita sia pronta (introVersus con attendi): { pronta() }. Resta finché introPronta() non la libera.
let introSet = null, timerProntaCpu = null, introGenerazione = 0;     // (introGenerazione cambia a ogni introAbbandona: una partenza anticipata in ritardo lo vede e non parte)
let personaAnticipata = null;   // contro la CPU: la promessa dell'avversario scelto in anticipo e dello sfondo già costruito (anticipaIntroCpu)
let scenaPalestra = Promise.resolve();      // la palestra: il compagno ha la sua misura (vestiPalestra)
let musicaCapo = null;          // la palestra: l'<audio> con la canzone del capopalestra (avviaMusicaPalestra)
let spettatoriLive = null;      // la lista di chi guarda in diretta (spettatori-live.js)
let musicaLobby = null;         // la lobby del fantateam: la canzone preferita di chi è loggato { id, audio } (avviaMusicaLobby)
let ultimoProgresso = '';       // l'ultimo passo del caricamento scritto sul campo ("Loading your team…"): l'intro lo ripete finché aspetta
let prossimaScena = null;   // righe di un nuovo set arrivato mentre il set precedente si sta ancora animando
const attesaScena = [];     // cose da fare quando le animazioni arrivano in fondo
let setVisti = 0;
let titoloFineSet = '';     // "Didi wins set 1": il titolo del cartello a fine set
let prossimoSet = 0;        // numero del set che aspetta in prossimaScena
let pausaSet = null;        // { secondi, timer } mentre il cartello conta alla rovescia verso il set successivo
let squadraTooltip = null;  // ultima squadra (dalla richiesta) del lato che i tooltip conoscono
let barraLobby = null;      // { lato, disegna }: la parte della lobby del fantapokémon che sta nella fascia dei comandi (mostraBarraLobby)


// -----------------------------------------------------
// Avvio della pagina
// -----------------------------------------------------
preparaAudio();
collegaTooltipFanta();
// La grandine non ha animazione nello schermo di Showdown: la mette il sito (meteo-palco.js) finché il meteo della partita è 'hail'
if (self.MeteoPalco) self.MeteoPalco.collega({ doc: document, win: window, contenitore: $('palco'), meteo: () => (scena && scena.battle && scena.battle.weather) || '' });
$('bot-p2').addEventListener('change', cambioBot);
   if (PS) installaSchede({ BattleTooltips: PS.BattleTooltips, ritardoMosse: 350 });
if (!PS || !PS.Battle || !jq) {
    mostraMessaggioCampo("Showdown's battle engine didn't load. Check your connection and reload the page.");
} else {
    const parametri = new URLSearchParams(location.search);
    if (parametri.get('amichevole')) {
        preparaAmichevole(parametri.get('amichevole'));
    } else if (parametri.get('showdown')) {
        const chiavi = {
            stagione: parametri.get('stagione'),
            showdown: parametri.get('showdown'),
            match: parametri.get('match') || '1'
        };
        if (parametri.get('locale')) preparaDaSito(chiavi);
        else preparaOnline(chiavi);
    } else if (parametri.get('cpu')) {
        if (parametri.get('random')) preparaCpuRandom(parametri.get('random'), parametri.get('nome'));
        else if (parametri.get('fanta')) preparaCpuFanta(parametri.get('fanta'));
        else if (parametri.get('palestra')) preparaPalestra(parametri.get('palestra'), parseInt(parametri.get('tappa'), 10) || 0, parametri.get('team'));
        else if (parametri.get('allenamento') != null) preparaAllenamento(parametri.get('team'), parseInt(parametri.get('allenamento'), 10) || 0);
        else preparaCpu(parametri.get('team'));
    } else {
        config = CONFIG_PROVA;
                   schedeLocali();
        impostaPannelli();
        avviaBattaglia();
    }
}
window.battagliaPronta = true;


// -----------------------------------------------------
// Modalità locale: team scelti da Firebase, stesso schermo
// -----------------------------------------------------
async function preparaDaSito(chiavi) {
    mostraProgresso('Loading the showdown…');

    let dati;
    try {
        if (!window.firebase) throw new Error('Firebase did not load: check the scripts in battle.html.');
        await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
        dati = await caricaMatch(firebase.database(), chiavi);
    } catch (errore) {
        console.error(errore);
        return mostraMessaggioCampo(`Couldn't load the match: ${errore.message}`);
    }
    if (!DexSim.formats.get(dati.formato).exists) {
        return mostraMessaggioCampo(`The simulator format "${dati.formato}" doesn't exist. Fix the formatoSimulatore field of the ${dati.categoria} ruleset.`);
    }

    const scelte = { p1: null, p2: null };
    const pronti = { p1: false, p2: false };
    config = { formato: dati.formato, etichetta: dati.categoria, p1: { nome: dati.giocatori.p1.nome }, p2: { nome: dati.giocatori.p2.nome } };
    impostaPannelli();

    vestiVersus(dati.giocatori.p1.nome, dati.giocatori.p2.nome);
    for (const lato of ['p1', 'p2']) {
        const g = dati.giocatori[lato];
        impostaNomeGiocatore(lato, g.nome);
        if (g.colore) document.documentElement.style.setProperty(`--colore-${lato}`, g.colore);
                   config[lato].avatar = g.avatar;
        const bloccato = dati.bloccati && dati.bloccati[lato];
        scelte[lato] = (bloccato && g.teams.find(t => t.nome === bloccato)) || g.teams[0] || null;
    }
    disegnaInfo();
    nascondiMessaggio();

    const disegna = () => {
        const colonne = ['p1', 'p2'].map(lato => {
            const g = dati.giocatori[lato];
            const bloccato = dati.bloccati && dati.bloccati[lato];
            return sceltaTeam({
                titolo: g.nome,
                teams: g.teams,
                scelto: scelte[lato],
                bloccato,
                pronto: pronti[lato],
                vuoto: `${g.nome} has no teams registered in ${dati.categoria}.`,
                onScegli: t => { scelte[lato] = t; disegna(); },
                onPronto: () => {
                    pronti[lato] = !pronti[lato];
                    if (pronti.p1 && pronti.p2) {
                        config.p1.team = scelte.p1.testo;
                        config.p2.team = scelte.p2.testo;
                                                   config.p1.nomeTeam = scelte.p1.nome;
                           config.p2.nomeTeam = scelte.p2.nome;
                           schedeLocali();
                        $('lobby').hidden = true;
                        return avviaBattaglia();
                    }
                    disegna();
                }
            });
        });
        mostraLobby(el('h2', { class: 'lobby-titolo', testo: 'Pick both teams' }), el('div', { class: 'lobby-colonne' }, colonne));
    };
    disegna();
}


// -----------------------------------------------------
// Prova contro la CPU: il team del Box del giocatore contro uno della CPU, dello stesso formato
// -----------------------------------------------------
// Il team della CPU lo compone cpu-partita.js dal pool del formato quando inizia la sfida, a caso, quindi esiste per ogni
// formato, anche nuovo. La CPU sceglie le mosse con cpu-ia.js. A fine partita: stesso team della CPU, uno nuovo a caso, o ritorno al Box.
/** Il titolo della prova contro la CPU: nell'app, dove sotto lo schermo c'è poco posto, solo "Practice" */
function etichettaPractice(formato) {
    return document.documentElement.classList.contains('app') ? 'Practice' : `Practice vs CPU · ${formato}`;
}

/** Scarica in anticipo le GIF (davanti e di schiena) dei Pokémon di un team (testo da importare, impacchettato o lista di set): il browser le tiene, il service worker le serve dal sito */
function scaldaGif(team) {
    try {
        const sets = typeof team === 'string' ? (team.includes('|') ? Teams.unpack(team) : Teams.import(team)) : team;
        const visti = new Set();
        for (const s of sets || []) {
            const sp = DexSim.species.get(s.species || s.name);
            if (!sp.exists || visti.has(sp.spriteid)) continue;
            visti.add(sp.spriteid);
            for (const cartella of ['ani', 'ani-back']) new Image().src = `https://play.pokemonshowdown.com/sprites/${cartella}/${sp.spriteid}.gif`;
        }
    } catch (e) { /* è solo un anticipo */ }
}

async function preparaCpu(chiaveTeam) {
    $('opzione-bot').hidden = true;
    const ritorno = $('link-hub');
    ritorno.href = inApp() ? 'practice.html' : 'box.html';
    ritorno.textContent = inApp() ? '← Play' : '← Box';
    mostraProgresso('Loading your team…');

    let dati, primo;
    try {
        if (!window.firebase) throw new Error('Firebase did not load: check the scripts in battle.html.');
        await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
        const utente = firebase.auth().currentUser;
        if (!utente) throw new Error('Log in on the site to practice against the CPU.');
        if (!chiaveTeam) throw new Error('No team selected: open this page from your Box.');
        anticipaIntroCpu(leggiNomeUtente(utente));      // l'intro parte subito e copre il resto del caricamento (il team della CPU...)
        dati = await caricaPerProva(firebase.database(), utente, chiaveTeam);
        if (!DexSim.formats.get(dati.formato).exists) {
            throw new Error(`The simulator format "${dati.formato}" doesn't exist. Fix the formatoSimulatore field of the ${dati.categoria} ruleset.`);
        }
        if (dati.problemi.length) throw new Error(`This team can't be used in ${dati.categoria}: ${dati.problemi.join('; ')}`);
        mostraProgresso(`Building a CPU team for ${dati.categoria}…`);
        primo = await nuovoTeamCpu(dati.regolamento, { iniziali: dati.iniziali, db: dbPerLaMeta() });
        if (!primo.team) {
            throw new Error(`The CPU couldn't build a team for ${dati.categoria}${primo.avvisi.length ? ' (' + primo.avvisi[0] + ')' : ''}.`);
        }
    } catch (errore) {
        console.error(errore);
        return mostraMessaggioCampo(`Couldn't start the practice: ${errore.message}`);
    }

    scaldaGif(primo.team); scaldaGif(dati.team && dati.team.testo);     // le GIF dei due team si scaricano subito, mentre si prepara il resto: in campo ci sono già
    document.body.classList.add('prova-cpu');
    cpu = {
        cerebro: null, team: primo.team, giocatore: dati, errori: 0, rqid: null,
        chiaveTeam, modificabile: null, avviso: '', problemi: [], ultimoVincitore: null, generando: false,
        // la memoria della serie: la CPU si ricorda come hai giocato con questo team nelle partite di prima (rivincita, un altro team della CPU) finché resti qui
        conMemoria: true, memoria: null
    };
    config = {
        formato: dati.formato,
        etichetta: etichettaPractice(dati.categoria),
        p1: { nome: dati.nome, id: dati.id, team: dati.team.testo, nomeTeam: dati.team.nome, avatar: dati.avatar },
        p2: { nome: 'CPU', team: '', nomeTeam: '' }
    };
    if (dati.colore) document.documentElement.style.setProperty('--colore-p1', dati.colore);
    impostaPannelli();
    verificaModificabile(dati.team.nome);     // in sottofondo: a fine partita si sa già se il team si può modificare
    preparaNote(dati, chiaveTeam);
    iniziaContro(cpu.team);
}

// -----------------------------------------------------
// Random Battle di Showdown contro la CPU: i team non si costruiscono, li compone Showdown
// -----------------------------------------------------
// Il formato lo decide l'indirizzo (gen9randombattle...): niente team nel Box, niente team della CPU del sito, niente note né
// modifiche. A ogni partita due team nuovi, uno per lato, dal generatore di Showdown (pkmn-randoms.js, caricato solo qui).
function caricaGeneratoriRandom() {
    if (!generatoriRandom) {
        generatoriRandom = import('./pkmn-randoms.js').catch(errore => { generatoriRandom = null; throw errore; });
    }
    return generatoriRandom;
}

// Chi gioca, dal suo profilo se ha fatto il login (nome, colore, avatar): la prova di un Random non lo richiede
async function profiloDiChiGioca() {
    const anonimo = { nome: 'You', id: '', colore: '', avatar: '' };
    try {
        if (!window.firebase || !firebase.auth) return anonimo;
        await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
        const utente = firebase.auth().currentUser;
        if (!utente) return anonimo;
        const db = firebase.database();
        const nome = (await db.ref(`users/${utente.uid}/name`).once('value')).val();
        if (!nome) return anonimo;
        const id = String(nome).toLowerCase().trim();
        const [colore, avatar] = await Promise.all([db.ref(`players/${id}/info/color`).once('value'), db.ref(`players/${id}/info/avatar`).once('value')]);
        return { nome, id, colore: colore.val() || '', avatar: avatar.val() || '' };
    } catch (errore) {
        console.warn("Couldn't load your profile, playing as a guest", errore);
        return anonimo;
    }
}

async function preparaCpuRandom(idFormato) {
    $('opzione-bot').hidden = true;
    const ritorno = $('link-hub');
    ritorno.href = inApp() ? 'practice.html' : 'formats.html';
    ritorno.textContent = inApp() ? '← Play' : '← Formats';
    const formato = self.FormatoRandom.trova(idFormato);
    if (!formato || !DexSim.formats.get(formato.id).exists) {
        return mostraMessaggioCampo(`"${idFormato}" isn't a Random Battle this site can play.`);
    }
    mostraProgresso(`Getting ${formato.nome} ready…`);
    let io;
    const generatori = caricaGeneratoriRandom();
    generatori.catch(() => { /* l'errore lo gestisce l'await qui sotto */ });
    try {
        io = await profiloDiChiGioca();
        anticipaIntroCpu(io.nome);          // l'intro parte subito e copre il caricamento dei generatori dei team
        await generatori;
    } catch (errore) {
        console.error(errore);
        return mostraMessaggioCampo(`Couldn't load the Random Battle team generator: ${errore.message}`);
    }

    document.body.classList.add('prova-cpu');
    cpu = {
        cerebro: null, team: { piano: null }, giocatore: { regolamento: self.FormatoRandom.campiRegolamento(formato.id), iniziali: [] },
        errori: 0, rqid: null, chiaveTeam: null, modificabile: false, avviso: '', problemi: [], ultimoVincitore: null, generando: false,
        random: formato
    };
    config = {
        formato: formato.id,
        etichetta: etichettaPractice(formato.nome),
        p1: { nome: io.nome, id: io.id, team: [], nomeTeam: 'Random team', avatar: io.avatar },
        p2: { nome: 'CPU', team: [], nomeTeam: 'Random team' }
    };
    if (io.colore) document.documentElement.style.setProperty('--colore-p1', io.colore);
    impostaPannelli();
    iniziaRandom();
}

// Due team nuovi e si parte (anche per la rivincita)
async function iniziaRandom() {
    copriSubito();
    await assegnaPersonaCpu();
    cpu.avviso = '';
    cpu.ultimoVincitore = null;
    config.p1.team = Teams.generate(cpu.random.id);
    config.p2.team = Teams.generate(cpu.random.id);
    schedeRandom();
    avviaBattaglia();
}

// -----------------------------------------------------
// Fantapokémon contro la CPU: ognuno compone il suo fantateam dal suo pool
// -----------------------------------------------------
// Il formato lo decide l'indirizzo (?cpu=1&fanta=nome del formato). Il pool è lo stesso che dà il server (fanta-server.js, con le regole del formato): tu lo
// vedi e scegli nella lobby (come in una partita vera), la CPU ha il suo e ne sceglie a caso un team che riempie il budget (al massimo 2 crediti avanzati).
// Con l'anteprima squadre, come un custom. Ogni battaglia comincia con l'intro e lo sfondo "sfida" dei due allenatori, PRIMA della scelta dei fantateam: la lobby
// si apre sotto l'intro e la battaglia parte subito dopo "Ready" (senza una seconda intro). A fine partita: stessi fantateam (intro e si gioca), o fantateam nuovi
// (intro e lobby).
async function preparaCpuFanta(nomeFormato) {
    $('opzione-bot').hidden = true;
    const ritorno = $('link-hub');
    ritorno.href = inApp() ? 'practice.html' : 'formats.html';
    ritorno.textContent = inApp() ? '← Play' : '← Formats';
    mostraProgresso('Getting the fantateams ready…');
    let io, reg, pokedexBase;
    const generatori = caricaGeneratoriRandom();
    generatori.catch(() => { /* l'errore lo gestisce l'await qui sotto */ });
    const profilo = profiloDiChiGioca();        // (non lancia mai)
    anticipaIntroCpu(profilo.then(p => p.nome));      // l'intro parte subito, copre il caricamento e si apre sulla lobby (nuovoFantateamCpu)
    try {
        const snap = await firebase.database().ref('regolamenti').once('value');
        reg = Object.values(snap.val() || {}).find(r => r && String(r.categoria || '').toLowerCase().trim() === String(nomeFormato).toLowerCase().trim());
        if (!reg || !self.FantaPokemon.eFanta(reg)) return mostraMessaggioCampo(`"${nomeFormato}" isn't a fantapokémon format.`);
        reg = self.FormatoPool.aggiornaRegolamento(reg);
        io = await profilo;
        await generatori;
        pokedexBase = await (await fetch('pkm-gens/pokedex_base.json')).json();
    } catch (errore) {
        console.error(errore);
        return mostraMessaggioCampo(`Couldn't get the fantapokémon ready: ${errore.message}`);
    }

    document.body.classList.add('prova-cpu');
    const regolamento = { ...reg, generationalMechanics: true };       // le meccaniche seguono il Random Battle
    cpu = {
        cerebro: null, team: { piano: null }, giocatore: { regolamento, iniziali: [] },
        errori: 0, rqid: null, chiaveTeam: null, modificabile: false, avviso: '', problemi: [], ultimoVincitore: null, generando: false,
        fanta: { reg, server: self.FantaServer.creaFanta({ Teams, Dex: DexSim }, { pokedexBase }), pool: null, dati: null, scelti: [], nuova: false }
    };
    config = {
        formato: formatoSimulatore(regolamento),
        etichetta: etichettaPractice(reg.categoria),
        p1: { nome: io.nome, id: io.id, team: [], nomeTeam: 'Fantateam', avatar: io.avatar },
        p2: { nome: 'CPU', team: [], nomeTeam: 'Fantateam' }
    };
    if (io.colore) document.documentElement.style.setProperty('--colore-p1', io.colore);
    impostaPannelli();
    nuovoFantateamCpu();
}

// Il tuo pool nuovo e la lobby dove scegliere, sotto l'intro (con lo sfondo "sfida" del nuovo avversario)
async function nuovoFantateamCpu() {
    const f = cpu.fanta;
    try {
        f.pool = f.server.creaPool({ reg: f.reg, nome: config.p1.nome, seme: Math.random().toString(36).slice(2) });
    } catch (errore) {
        return mostraMessaggioCampo(`This format can't build a pool right now: ${errore.message}`);
    }
    f.scelti = [];
    f.cpuScelti = null;
    f.chiuso = false;
    f.partendo = false;
    f.fine = 0;
    try {
        // la prima volta l'intro è già partita (anticipaIntroCpu) e con lei l'avversario; dopo una battaglia riparte qui, con un avversario nuovo
        if (!introSet && !personaAnticipata) copriSubito();
        await assegnaPersonaCpu();
        if (!introSet) introVersus(undefined, { attendi: true });
        lasciaBattaglia();          // le colonne non mostrano più i Pokémon della battaglia di prima
        f.introFatta = true;        // la battaglia che segue la lobby non ripete l'intro (avviaBattaglia)
        impostaPartita({
            openSheet: false, senzaAnteprima: true, latiNoti: ['p1'],
            p1: { id: config.p1.id || '', nome: config.p1.nome, avatar: config.p1.avatar || '', candidati: [{ nome: '', set: [] }] },
            p2: { nome: config.p2.nome || 'CPU', avatar: config.p2.avatar || '', candidati: [{ nome: '', set: [] }] }
        });
        const timer = self.FantaPokemon.configDi(f.reg).timer;
        if (timer.attivo) f.fine = Date.now() + timer.minuti * 60000;
        disegnaLobbyFantaCpu();
        introPronta();              // la lobby c'è: l'intro che copriva il caricamento può aprirsi
    } catch (errore) {
        console.error(errore);
        mostraMessaggioCampo(`Couldn't open the lobby: ${errore.message}`);
    }
}

// Il tempo è finito: il fantateam si completa a caso (partendo dalle scelte fatte, e cercando di finire i crediti), si vede un attimo e si parte
function scadutoFantaCpu() {
    const f = cpu.fanta;
    const completo = self.FantaPokemon.squadraCasuale(f.pool.voci, self.FantaPokemon.configDi(f.reg), Math.random().toString(36).slice(2), f.scelti);
    if (!completo.length) return;
    f.scelti = completo;
    f.chiuso = true;
    disegnaLobbyFantaCpu();
    setTimeout(() => { if (cpu && cpu.fanta === f && f.chiuso) iniziaFantaCpu(); }, 1800);
}

function disegnaLobbyFantaCpu() {
    const f = cpu.fanta;
    avviaMusicaLobby(config.p1.id);
    nascondiEsito();
    nascondiMessaggio();
    modoLobbyFanta(true);
    if (f.fine && !f.chiuso) avviaTimerFanta(f.fine, scadutoFantaCpu);
    const c = self.FantaPokemon.configDi(f.reg);
    f.dati = { ok: true, fase: 'costruzione', crediti: c.crediti, squadra: c.squadra, fasce: c.fasce, tema: f.pool.tema, voci: f.server.vista(f.pool.voci), scelti: f.scelti };
    const modifica = nuova => { f.scelti = nuova; disegnaLobbyFantaCpu(); };
    const opzioni = () => ({
        dati: f.dati, selezione: f.scelti, pronto: false, occupato: !!f.chiuso, errore: '', nuovaArmata: false, sprite: specie => spriteFanta(specie),
        timer: f.fine && !f.chiuso ? { restano: restanoFanta() } : null,
        azioni: {
            scegli: id => modifica(f.scelti.includes(id) ? f.scelti.filter(x => x !== id) : [...f.scelti, id]),
            indietro: () => modifica(f.scelti.slice(0, -1)),
            svuota: () => modifica([]),
            conferma: iniziaFantaCpu,
            annulla() {}, tieni() {}, nuova() {}, armaNuova() {}, disarmaNuova() {}
        }
    });
    mostraLobby(
        el('h2', { class: 'lobby-titolo', testo: `${f.reg.categoria}: build your fantateam` }),
        el('p', { class: 'lobby-sotto', testo: 'Practice vs CPU: the CPU builds its own from its pool.' }),
        self.FantaLobby.pannello(document, { ...opzioni(), conTestata: inApp() })
    );
    mostraBarraLobby('p1', () => self.FantaLobby.barra(document, opzioni()), () => self.FantaLobby.testata(document, opzioni()));
}

// "Ready": i due fantateam (il tuo, e uno nuovo per la CPU) e si parte, senza un'altra intro: c'è già stata prima della lobby
async function iniziaFantaCpu() {
    const f = cpu.fanta;
    if (f.partendo) return;         // un secondo "Ready" mentre i Pokémon stanno uscendo dalle caselle
    f.partendo = true;
    fermaTimerFanta();
    const partenze = partenzeParataFanta();
    const squadra = f.scelti.map(id => f.pool.voci.find(v => v.id === id)).filter(Boolean).map(v => ({ specie: v.specie, nome: v.specie }));
    cpu.avviso = '';
    cpu.ultimoVincitore = null;
    const c = self.FantaPokemon.configDi(f.reg);
    const sue = f.server.creaPool({ reg: f.reg, nome: 'CPU', seme: Math.random().toString(36).slice(2) });
    f.cpuPool = sue.voci;
    f.cpuScelti = self.FantaPokemon.squadraCasuale(sue.voci, c, Math.random().toString(36).slice(2));
    f.giocati = { pool: f.pool.voci, scelti: f.scelti.slice() };
    // la lobby resta com'è finché i Pokémon non sono usciti dalle caselle e la pagina non è sfocata: allora sparisce e la partita parte (con la parata ancora in scena)
    avviaParataFanta(squadra, partenze, () => { f.partendo = false; nascondiLobby(); avviaFantaCpu(); });
}

// Rivincita con gli stessi fantateam: l'intro (nuova battaglia, nuovo avversario) e si gioca
async function rivincitaFantaCpu() {
    const f = cpu.fanta;
    copriSubito();
    await assegnaPersonaCpu();
    cpu.avviso = '';
    cpu.ultimoVincitore = null;
    f.introFatta = false;
    avviaFantaCpu();
}

function avviaFantaCpu() {
    const f = cpu.fanta;
    const sets = (voci, ids) => ids.map(id => JSON.parse(voci.find(v => v.id === id).json));
    config.p1.team = sets(f.giocati.pool, f.giocati.scelti);
    config.p2.team = sets(f.cpuPool, f.cpuScelti);
    schedeCpu();
    avviaBattaglia();
}

// Colonne dei player: il proprio team si vede, quello della CPU solo man mano che scende in campo (nel Random non c'è anteprima)
function schedeRandom() {
    impostaPartita({
        openSheet: false,
        senzaAnteprima: true,
        latiNoti: ['p1'],
        p1: { id: config.p1.id || '', nome: config.p1.nome, avatar: config.p1.avatar || '', candidati: [{ nome: config.p1.nomeTeam, set: setDaTeam(config.p1.team) }] },
        p2: { nome: config.p2.nome || 'CPU', avatar: config.p2.avatar || '', candidati: [{ nome: config.p2.nomeTeam, set: [] }] }
    });
}

// -----------------------------------------------------
// Note del team (note-team.js)
// -----------------------------------------------------
// Un pulsantino accanto al volume apre un piccolo bloc notes: le note si salvano per il team che si sta provando (dentro il team,
// in Firebase) e si ritrovano nel Box e nel Team Builder, da cancellare quando sono risolte. Ogni nota ricorda contro quale team
// della CPU e a che turno è stata scritta.
let notePannello = null;

function preparaNote(dati, chiaveTeam) {
    const bottone = $('btn-note'), finestra = $('note-team');
    if (!bottone || !finestra || !self.NoteTeam) return;
    bottone.hidden = false;
    $('note-team-nome').textContent = dati.team.nome;
    notePannello = self.NoteTeam.montaPannello($('note-team-corpo'), {
        db: firebase.database(), giocatore: dati.id, team: chiaveTeam,
        contesto: () => ({
            contro: cpu && cpu.team ? { nome: nomeNeutro(cpu.team), specie: cpu.team.specie } : null,
            turno: stato && stato.turno
        }),
        alCambio: note => {
            const conto = $('btn-note-conto');
            conto.textContent = String(note.length);
            conto.hidden = !note.length;
            bottone.title = note.length ? `Notes on your team (${note.length})` : 'Notes on your team';
        }
    });
    const imposta = aperta => {
        finestra.hidden = !aperta;
        bottone.setAttribute('aria-expanded', String(aperta));
        if (aperta) notePannello.focus();
    };
    bottone.addEventListener('click', () => imposta(finestra.hidden));
    $('note-team-chiudi').addEventListener('click', () => { imposta(false); bottone.focus(); });
    // la tastiera dentro il bloc notes resta lì (la pagina non deve reagire); Esc lo chiude
    finestra.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { imposta(false); bottone.focus(); }
    });
}

// Mette in campo il team della CPU indicato e fa partire la battaglia
// L'avversario CPU come un allenatore: nome, avatar e colore a caso (tra quelli liberi), nuovi a ogni partita; e lo sfondo "sfida" con lui
let presiCache = null;
async function cosmeticiPresiOra() {
    if (presiCache) return presiCache;
    try { presiCache = (await firebase.database().ref('cosmeticiPresi').once('value')).val() || {}; } catch (e) { presiCache = {}; }
    return presiCache;
}
async function scegliPersonaCpu() {
    const presi = await cosmeticiPresiOra();
    const p = self.CpuPersona.scegli({ presi, colori: (self.Cosmetici && self.Cosmetici.COLORI_FIRMA) || [] });
    const motivi = Object.keys((self.PaginaPubblica && self.PaginaPubblica.MOTIVI) || { punti: 1 }).filter(m => m !== 'nessuno');
    p.motivo = motivi[Math.floor(Math.random() * motivi.length)] || 'punti';
    return p;
}
const aspettoPersona = p => ({ nome: p.nome, colore: p.colore, avatar: p.avatar, pagina: { sfondo: { motivo: p.motivo, forza: 2, scritta: true } } });

async function assegnaPersonaCpu() {
    if (!cpu || cpu.palestra || !self.CpuPersona) return;
    // la prima battaglia di una pagina ha già il suo avversario, lo sfondo e l'intro che sta girando (anticipaIntroCpu): si riprendono, senza rifarli
    const anticipata = personaAnticipata ? await personaAnticipata : null;
    personaAnticipata = null;
    const p = anticipata ? anticipata.p : await scegliPersonaCpu();
    cpu.persona = p;
    config.p2.nome = p.nome;
    config.p2.avatar = p.avatar;
    document.documentElement.style.setProperty('--colore-p2', p.colore);
    impostaNomeGiocatore('p2', p.nome);
    if (!anticipata || !anticipata.sfondo) vestiVersus(config.p1.nome, p.nome, aspettoPersona(p));
}

/** Il nome di chi gioca, dal suo profilo ('' se non si legge) */
function leggiNomeUtente(utente) {
    return firebase.database().ref(`users/${utente.uid}/name`).once('value').then(s => s.val() || '').catch(() => '');
}

/**
 * Contro la CPU l'intro non aspetta la fine dei caricamenti: parte appena si sa chi gioca (chi sfida e l'avversario scelto dalla CPU), li copre, e si apre quando
 * il simulatore ha dato la prima richiesta (introPronta). L'avversario e lo sfondo "sfida" si preparano qui e la prima battaglia li riprende (assegnaPersonaCpu).
 * `nomeGiocatore`: il nome o una promessa del nome. Non lancia mai e non si aspetta: il caricamento va avanti da solo.
 */
function anticipaIntroCpu(nomeGiocatore) {
    if (!self.BattleIntro || !self.CpuPersona || inApp() || document.body.classList.contains('palestra')) { togliCopertura(); return; }
    const generazione = introGenerazione;
    personaAnticipata = (async () => {
        try {
            const nome = await nomeGiocatore;
            if (!nome) { togliCopertura(); return null; }
            const p = await scegliPersonaCpu();
            await vestiVersus(nome, p.nome, aspettoPersona(p));
            const sfondo = !!document.querySelector('.vs-sfondo');
            if (generazione !== introGenerazione) return { p, sfondo };       // nel frattempo è comparso un errore: l'intro non deve coprirlo
            introVersus(1, { attendi: true, contesto: { nomi: { sx: nome, dx: p.nome }, dati: { tipo: 'cpu', battaglia: 1, serie: { v: 0, p: 0, n: 0 } } } });
            return { p, sfondo };
        } catch (errore) {
            console.warn('Versus intro not started early', errore);
            togliCopertura();
            return null;
        }
    })();
}

async function iniziaContro(team) {
    await assegnaPersonaCpu();
    cpu.team = team;
    cpu.avviso = '';
    cpu.ultimoVincitore = null;
    config.p2.team = team.testo;
    config.p2.nomeTeam = nomeNeutro(team);     // "Team 7", mai il piano di gioco: si saprebbe già cosa farà
    schedeCpu();
    avviaBattaglia();
}

// "Another random CPU team": se ne compone uno nuovo (la parte lenta è già in memoria dalla prima volta)
async function altroTeamCpu() {
    if (!cpu || cpu.generando) return;
    cpu.generando = true;
    copriSubito();
    try {
        const r = await nuovoTeamCpu(cpu.giocatore.regolamento, { iniziali: cpu.giocatore.iniziali, db: dbPerLaMeta() });
        if (!r.team) throw new Error(r.avvisi[0] || 'no team available');
        cpu.generando = false;
        iniziaContro(r.team);
    } catch (errore) {
        console.error(errore);
        cpu.generando = false;
        cpu.avviso = `Couldn't build another CPU team: ${errore.message}`;
        togliCopertura();
        aggiornaFineCpu();
    }
}

// Gli effetti di campo che il formato della partita contro la CPU tiene fissi per tutta la partita (regolamenti/<id>.campoFisso: meteo, terreno, Trick Room)
function campiFissiDelFormato() {
    const regolamento = cpu && cpu.giocatore && cpu.giocatore.regolamento;
    return self.Palestra && regolamento ? self.Palestra.campiDelRegolamento(regolamento) : [];
}

// Colonne dei player: il team del giocatore si vede, quello della CPU solo come in una partita vera (le specie)
function schedeCpu() {
    impostaPartita({
        openSheet: false,
        latiNoti: ['p1'],
        permanenti: [...(cpu && cpu.palestra ? self.Palestra.condizioniFisse(cpu.palestra.vantaggio) : []), ...campiFissiDelFormato().flatMap(id => self.Palestra.condizioniFisse(self.Palestra.campoFormatoPerId(id)))],
        latoPermanenti: cpu && cpu.palestra ? 'p2' : '',      // il vantaggio di campo non ha un conto alla rovescia: dura tutta la partita
        p1: { id: config.p1.id || '', nome: config.p1.nome, avatar: config.p1.avatar || '', candidati: [{ nome: config.p1.nomeTeam, set: setDaTeam(config.p1.team) }] },
        // in palestra l'avversario è il capopalestra, con il suo nome e la sua faccia anche dentro lo schermo
        p2: { nome: (cpu && config.p2.nome) || 'CPU', avatar: (cpu && config.p2.avatar) || '', candidati: [{ nome: config.p2.nomeTeam, set: setDaTeam(config.p2.team).map(x => ({ species: x.species, name: x.name })) }] }
    });
}

// La memoria della serie: a fine partita (o all'avvio della prossima, se la pagina è stata lasciata a metà) quello che la CPU ha visto del tuo team entra nella sua
// memoria, che dura finché resti su questa pagina (rivincita, "Another random CPU team"). Solo nella prova di un team del Box: mai nei Random, nelle palestre, online.
function ricordaLaPartita() {
    if (!cpu || !cpu.conMemoria || cpu.palestra || cpu.random || !cpu.cerebro || cpu.cerebro.memorizzata || !self.CpuMemoria) return;
    try {
        const vista = cpu.cerebro.memoriaDellaPartita && cpu.cerebro.memoriaDellaPartita();
        if (vista) { cpu.memoria = self.CpuMemoria.fondi(cpu.memoria, vista); cpu.cerebro.memorizzata = true; }
    } catch (errore) {
        console.warn("The CPU couldn't update what it remembers of your team", errore);
    }
}

// I pulsanti di fine partita: rivincita, un altro team della CPU, modifica del proprio team (solo se si può) e ritorno al Box.
// Su schermi larghi stanno nel cartello sullo schermo, sui telefoni (dove il cartello è piccolo) nel pannello sotto lo
// schermo: vedi style-battle.css
function azioniCpu() {
    if (cpu.allenamento) return azioniAllenamento();
    const azioni = [];
    if (cpu.fanta) {        // fantapokémon: stessi fantateam, oppure si ricomincia dalla scelta (anche la CPU ne compone uno nuovo)
        return [
            el('button', { type: 'button', class: 'btn primario', onclick: rivincitaFantaCpu }, 'Rematch · same fantateams'),
            el('button', { type: 'button', class: 'btn secondario', onclick: nuovoFantateamCpu }, 'New fantateams'),
            el('a', { class: 'btn secondario', href: inApp() ? 'practice.html' : 'formats.html' }, inApp() ? 'Back to Play' : 'Back to Formats')
        ];
    }
    if (cpu.random) {       // Random Battle: due team nuovi a ogni partita, niente Box da cui modificare
        return [
            el('button', { type: 'button', class: 'btn primario', onclick: iniziaRandom }, 'Rematch · new random teams'),
            el('a', { class: 'btn secondario', href: 'formats.html' }, 'Back to Formats')
        ];
    }
    // dopo una modifica il team può non essere più giocabile nel simulatore: allora niente rivincita finché non si sistema
    if (!cpu.problemi.length) {
        azioni.push(
            el('button', { type: 'button', class: 'btn primario', onclick: ev => { ev.currentTarget.disabled = true; altroTeamCpu(); } }, 'Another random CPU team'));
    }
    // Come nel Box, il team si modifica solo se non è già iscritto a una stagione iniziata (team-bloccati.js)
    if (cpu.modificabile === true) azioni.push(el('button', { type: 'button', class: 'btn secondario', onclick: apriEditorTeam }, 'Edit my team'));
    azioni.push(el('a', { class: 'btn secondario', href: inApp() ? 'practice.html' : 'box.html' }, inApp() ? 'Back to Play' : 'Back to Box'));
    return azioni;
}

// Quello che sta scritto sul cartello sotto il titolo: i due team, e se serve una nota (team aggiornato, team bloccato, errori)
function riepilogoFineCpu() {
    if (cpu.random) return `${cpu.random.nome} · random teams, new every battle`;
    if (cpu.fanta) return `${cpu.fanta.reg.categoria} · fantateams`;
    const nota = cpu.avviso || (cpu.modificabile === false ? '🔒 Locked team: it can\'t be edited' : '');
    // il conto della sessione di prova di questo team (si perde uscendo dalla pagina)
    const q = cpu.conMemoria && cpu.sessione;
    const conto = q && (q.v + q.p + q.n) ? `Session: ${q.v} won · ${q.p} lost${q.n ? ` · ${q.n} tied` : ''}` : '';
    const note = [nota, conto].filter(Boolean).join(' · ');
    return `${config.p1.nomeTeam} vs ${config.p2.nomeTeam}${note ? ` · ${note}` : ''}`;
}

function mostraFineCpu(vincitore) {
    cpu.ultimoVincitore = vincitore;
    if (cpu.allenamento) return mostraFineAllenamento(vincitore);      // la lezione: cosa ha imparato la CPU e a che punto è l'allenamento
    ricordaLaPartita();
    // la partita entra nel conto della sessione una volta sola (il cartello si può ridisegnare)
    if (!cpu.palestra && cpu.cerebro && !cpu.cerebro.contata) {        // il conto della serie serve anche all'intro (battaglia N, 2 – 1), Random compresi
        cpu.cerebro.contata = true;
        const q = cpu.sessione || (cpu.sessione = { v: 0, p: 0, n: 0 });
        if (!vincitore) q.n++; else if (vincitore === config.p1.nome) q.v++; else q.p++;
    }
    if (cpu.palestra) return mostraFinePalestra(vincitore);
    const vinto = !!vincitore && vincitore === config.p1.nome;
    const titolo = !vincitore ? "It's a tie!" : vinto ? 'You win!' : 'The CPU wins!';
    mostraEsito(titolo, { sotto: riepilogoFineCpu(), azioni: azioniCpu() });
}

// Cambia qualcosa dopo la fine della partita (si è saputo se il team è bloccato, il team è stato modificato...): si ridisegna
function aggiornaFineCpu() {
    // non è finita, o il cartello non c'è ancora (le animazioni stanno finendo): lo mostrerà la fine partita, già aggiornato
    if (!cpu || !finita || $('vittoria').hidden) return;
    mostraFineCpu(cpu.ultimoVincitore);
    ridisegnaComandi();
}

// Il team del Box di chi gioca può essere ancora modificato? La stessa regola del tasto con la matita (team-bloccati.js).
// Nel dubbio (errore di rete, permessi) no: è la regola che protegge i team già iscritti.
async function verificaModificabile(nomeTeam) {
    try {
        // solo stato e team iscritti di ogni stagione (db-leggero.js), non i showdown e le statistiche dei set (~760 KB)
        const stagioni = await self.DbLeggero.stagioniLeggere(firebase.database());
        cpu.modificabile = !self.TeamBloccati.eBloccato(stagioni, nomeTeam);
    } catch (errore) {
        console.warn("Couldn't check whether the team is locked", errore);
        cpu.modificabile = false;
    }
    aggiornaFineCpu();
}


// -----------------------------------------------------
// Modifica del proprio team a fine partita (prova contro la CPU)
// -----------------------------------------------------
// Il Box si apre in una finestra sopra il simulatore (iframe, vedi editor-team.js): è lo stesso editor del Box, con le
// stesse regole e lo stesso salvataggio. Chiusa la finestra il team si rilegge da Firebase e la prossima partita lo usa.
function apriEditorTeam() {
    if (!cpu || cpu.modificabile !== true || editor) return;
    const frame = el('iframe', { title: 'Team editor', allow: 'clipboard-write', src: EditorTeam.urlEditor(cpu.chiaveTeam) });
    $('editor-team-titolo').textContent = `Edit team · ${config.p1.nomeTeam}`;
    $('editor-team-corpo').append(frame);
    $('editor-team').hidden = false;
    document.body.classList.add('con-editor');
    editor = { frame, pronto: false };
    $('editor-team-chiudi').focus();
}

function chiudiEditorTeam() {
    if (!editor) return;
    editor.frame.remove();             // tolto, non portato su about:blank: così il browser non chiede "Leave site?"
    editor = null;
    $('editor-team').hidden = true;
    document.body.classList.remove('con-editor');
}

// "Back" (o Esc, quando la tastiera è sul simulatore e non dentro l'editor): se l'editor è aperto si passa dalle sue chiusure
// (chiedono conferma se ci sono modifiche non salvate)
function chiediChiusuraEditor() {
    if (!editor) return;
    if (editor.pronto) editor.frame.contentWindow.postMessage({ sito: EditorTeam.SITO, comando: 'chiudi' }, location.origin);
    else chiudiEditorTeam();
}
$('editor-team-chiudi').addEventListener('click', chiediChiusuraEditor);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && editor) chiediChiusuraEditor(); });

window.addEventListener('message', e => {
    if (!editor) return;
    const m = EditorTeam.leggiMessaggio(e, { origine: location.origin, sorgente: editor.frame.contentWindow });
    if (!m) return;
    if (m.evento === 'pronto') editor.pronto = true;
    else if (m.evento === 'salvato') { chiudiEditorTeam(); dopoModificaTeam(); }
    else if (m.evento === 'chiuso') chiudiEditorTeam();
    else if (m.evento === 'bloccato') {
        chiudiEditorTeam();
        cpu.modificabile = false;
        aggiornaFineCpu();
    } else if (m.evento === 'errore') {
        chiudiEditorTeam();
        cpu.avviso = m.messaggio || "The editor couldn't open.";
        aggiornaFineCpu();
    }
});

// Il team è stato salvato nel Box: si rilegge e si aggiornano colonne e pulsanti
async function dopoModificaTeam() {
    let dati;
    try {
        dati = await caricaPerProva(firebase.database(), firebase.auth().currentUser, cpu.chiaveTeam);
    } catch (errore) {
        console.error(errore);
        cpu.avviso = `Team saved, but it couldn't be reloaded (${errore.message}). Reload the page to use it.`;
        return aggiornaFineCpu();
    }
    // Se la modifica ha cambiato il formato del team, la CPU e il simulatore non sono più quelli giusti: si riparte da capo
    if (dati.formato !== config.formato) return location.reload();
    cpu.giocatore = dati;
    cpu.problemi = dati.problemi;
    cpu.memoria = null;           // il team è cambiato: ciò che la CPU ricordava non vale più
    config.p1.team = dati.team.testo;
    config.p1.nomeTeam = dati.team.nome;
    cpu.avviso = dati.problemi.length ? `Team updated, but it can't be used here: ${dati.problemi.join('; ')}` : 'Team updated ✓';
    schedeCpu();
    verificaModificabile(dati.team.nome);     // il nome può essere cambiato
    aggiornaFineCpu();
}


// -----------------------------------------------------
// Match ONLINE: ognuno sul proprio dispositivo
// -----------------------------------------------------
async function preparaOnline(chiavi) {
    $('opzione-bot').hidden = true;
    mostraProgresso('Connecting to the match…');

    if (!window.firebase || !firebase.functions) {
        return mostraMessaggioCampo('Firebase did not load: check the scripts in battle.html.');
    }
    await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
    if (!firebase.auth().currentUser) return mostraMessaggioCampo('Log in on the site to play or watch this match.');

    const funzioni = firebase.app().functions('europe-west1');
    let aperta;
    try {
        aperta = (await funzioni.httpsCallable('apriPartita')(chiavi)).data;
    } catch (e) {
        return mostraMessaggioCampo(`Couldn't open the match: ${e.message}`);
    }

    const { id, lato, info, giaSalvato } = aperta;
    mioLato = lato;
    document.body.classList.toggle('spettatore', !mioLato);
    document.body.classList.toggle('vista-p2', mioLato === 'p2');   // chi gioca sta sempre a sinistra
    $('badge-live').hidden = !!mioLato;
    $('link-hub').href = `matches.html?id=${encodeURIComponent(info.stagione)}`;
    online = { id, info, funzioni, giaSalvato, stato: null, pronti: {}, risultati: {}, sceltaAvversario: null, datiMatch: null };
    config = { formato: info.formato, etichetta: info.categoria, p1: { nome: info.p1.nome }, p2: { nome: info.p2.nome } };
    leggiMatchPrecedenti();       // per il punteggio dello showdown nell'intro
    impostaNomeGiocatore('p1', info.p1.nome);
    impostaNomeGiocatore('p2', info.p2.nome);
    vestiVersus(info.p1.nome, info.p2.nome);
    impostaPannelli();
    nuovoSet();
    anticipaIntroOnline();          // l'intro è la prima cosa: prima della lobby e della scelta del team

    // Colori dei giocatori e team per la lobby (letti da Firebase come nel resto del sito)
    try {
        online.datiMatch = await caricaMatch(firebase.database(), chiavi);
        for (const l of ['p1', 'p2']) {
            const colore = online.datiMatch.giocatori[l].colore;
            if (colore) document.documentElement.style.setProperty(`--colore-${l}`, colore);
        }
                   schedeOnline();
    } catch (e) {
        console.warn('Match data not loaded', e);
    }

    battaglia = new BattagliaOnline({ id, lato, db: firebase.database(), funzioni });
    collegaEventi(battaglia);
    battaglia.on('stato', s => { online.stato = s; aggiornaFase(); });
    battaglia.on('pronti', p => { online.pronti = p; ridisegnaLobby(); aggiornaStati(); introSePronti(); });
    battaglia.on('risultati', r => { online.risultati = r; disegnaInfo(); });
    battaglia.on('avversario', passo => {
        online.sceltaAvversario = passo;
        aggiornaStati();
        if (pannelli && pannelli[mioLato] && pannelli[mioLato].inviata) disegnaPannello(mioLato);   // il pulsante "Cancel" sparisce
    });
    battaglia.on('set', n => { nuovoSet(n); disegnaInfo(); ridisegnaComandi(); });
    battaglia.avvia();
    avviaReazioni(id, funzioni);
    avviaSpettatori(id);
}

// -----------------------------------------------------
// Partita AMICHEVOLE: due giocatori, ognuno sul proprio dispositivo, fuori dalle stagioni
// -----------------------------------------------------
// Niente punti, statistiche, replay né storico: il server non salva nulla (vedi functions/partita.js). La macchina è quella di un
// match ufficiale (lobby, set, richieste private, BattagliaOnline), con tre differenze: i team si portano dal Box (quelli del formato,
// oppure tutti in modalità libera, a livello 50) o non ci sono (formato Random: li dà Showdown); la serie è una partita sola o al meglio
// dei 3, 5, 7 set, con team fissi o cambiabili dopo ogni set; alla fine c'è il risultato e l'offerta di una rivincita.
async function preparaAmichevole(idSfida) {
    $('opzione-bot').hidden = true;
    const ritorno = $('link-hub');
    ritorno.href = inApp() ? 'practice.html' : 'players.html';
    ritorno.textContent = inApp() ? '← Play' : '← Trainers';
    mostraProgresso('Connecting to the friendly match…');

    if (!window.firebase || !firebase.functions) {
        return mostraMessaggioCampo('Firebase did not load: check the scripts in battle.html.');
    }
    await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
    if (!firebase.auth().currentUser) return mostraMessaggioCampo('Log in on the site to play or watch this match.');

    const funzioni = firebase.app().functions('europe-west1');
    let aperta;
    try {
        aperta = (await funzioni.httpsCallable('apriPartita')({ amichevole: idSfida })).data;
    } catch (e) {
        return mostraMessaggioCampo(`Couldn't open the friendly match: ${e.message}`);
    }

    const { id, lato, info } = aperta;
    mioLato = lato;
    document.body.classList.toggle('spettatore', !mioLato);
    document.body.classList.toggle('vista-p2', mioLato === 'p2');   // chi gioca sta sempre a sinistra
    $('badge-live').hidden = !!mioLato;
    document.title = 'Friendly match | Poké-Tournament';
    online = { id, info, funzioni, giaSalvato: false, stato: null, pronti: {}, risultati: {}, sceltaAvversario: null, datiMatch: null, amichevole: true, miei: [] };
    config = { formato: info.formato, etichetta: `Friendly · ${info.categoria}`, p1: { nome: info.p1.nome }, p2: { nome: info.p2.nome } };
    impostaNomeGiocatore('p1', info.p1.nome);
    impostaNomeGiocatore('p2', info.p2.nome);
    vestiVersus(info.p1.nome, info.p2.nome);
    impostaPannelli();
    nuovoSet();
    anticipaIntroOnline();          // l'intro è la prima cosa: prima della lobby e della scelta del team

    // Colori, avatar e team del Box (per la lobby e per riconoscere i team dall'anteprima)
    try {
        online.datiMatch = await caricaAmichevole(firebase.database(), info, mioLato);
        for (const l of ['p1', 'p2']) {
            const colore = online.datiMatch.giocatori[l].colore;
            if (colore) document.documentElement.style.setProperty(`--colore-${l}`, colore);
        }
        if (mioLato) online.miei = online.datiMatch.giocatori[mioLato].teams;
        schedeOnline();
    } catch (e) {
        console.warn('Match data not loaded', e);
    }

    battaglia = new BattagliaOnline({ id, lato, db: firebase.database(), funzioni });
    collegaEventi(battaglia);
    battaglia.on('stato', s => { online.stato = s; aggiornaFase(); });
    battaglia.on('pronti', p => { online.pronti = p; ridisegnaLobby(); aggiornaStati(); introSePronti(); });
    battaglia.on('risultati', r => {
        online.risultati = r;
        disegnaInfo();
        // il server scrive risultati e stato quasi insieme: se lo stato è arrivato per primo, il punteggio del cartello finale
        // (o quello della scelta del team tra i set) va aggiornato
        if (online.stato === 'conclusa') quandoScenaFerma(mostraEsitoAmichevole);
        else if (online.stato === 'tra_set') ridisegnaLobby();
    });
    battaglia.on('avversario', passo => {
        online.sceltaAvversario = passo;
        aggiornaStati();
        if (pannelli && pannelli[mioLato] && pannelli[mioLato].inviata) disegnaPannello(mioLato);   // il pulsante "Cancel" sparisce
    });
    battaglia.on('set', n => { nuovoSet(n); disegnaInfo(); ridisegnaComandi(); });
    battaglia.on('rivincita', r => {
        online.rivincita = r;
        online.invioRivincita = false;
        // l'altro ha accettato (o ho accettato io da un altro dispositivo): si passa alla partita nuova
        if (r && r.stato === 'accettata' && r.sfida && mioLato) return vaiAllaPartita(r.sfida);
        if (online.stato === 'conclusa') quandoScenaFerma(mostraEsitoAmichevole);
    });
    battaglia.avvia();
    avviaReazioni(id, funzioni);
    avviaSpettatori(id);
}

// La lista di chi sta guardando (spettatori-live.js): chi guarda si segna presente (col suo id di giocatore) e tutti vedono i cerchi con colore e avatar
async function avviaSpettatori(id) {
    if (!window.SpettatoriLive || !$('spettatori')) return;
    try {
        let io = null;
        if (!mioLato && window.firebase && firebase.auth) {
            const utente = firebase.auth().currentUser;
            const nome = utente ? await leggiNomeUtente(utente) : '';
            if (utente && nome) io = { uid: utente.uid, id: String(nome).toLowerCase().trim() };
        }
        // chi gioca ha i comandi sotto lo schermo e non deve scorrere: per lui la lista sta nell'insegna in alto, dove gli spettatori hanno il badge "Watching live"
        const insegna = document.querySelector('.cab-insegna');
        if (mioLato && insegna && $('spettatori').parentNode !== insegna) { insegna.append($('spettatori')); $('spettatori').classList.add('sp-insegna'); }
        if (spettatoriLive) spettatoriLive.ferma();
        spettatoriLive = window.SpettatoriLive.monta(window, { db: firebase.database(), id, io, contenitore: $('spettatori') });
    } catch (e) { console.warn('Spectator list not available', e); }
}
// Le reazioni di chi guarda (reazioni-live.js): chi guarda ha i tasti, tutti vedono le reazioni salire sul campo
function avviaReazioni(id, funzioni) {
    if (!window.ReazioniLive) return;
    try {
        window.ReazioniLive.monta(window, { db: firebase.database(), funzioni, id, puoReagire: !mioLato, barra: $('reazioni'), volo: $('reazioni-volo') });
    } catch (e) { console.warn('Reazioni non disponibili', e); }
}

// Formato Random: del proprio team non c'è altro che la richiesta del simulatore. Le colonne dei player lo mostrano da lì (specie e
// nome) a ogni set, perché i team cambiano; quello dell'avversario si scopre man mano che scende in campo.
let firmaSquadraRandom = '';
function squadraRandomDaRichiesta(richiesta) {      // (anche nei fantapokémon: il team non è del Box)
    const pokemon = (richiesta.side.pokemon || []).map(p => ({
        species: String(p.details || '').split(', ')[0],
        name: String(p.ident || '').replace(/^p\d: /, '')
    })).filter(x => x.species);
    const firma = pokemon.map(x => x.species).join('|');
    if (!pokemon.length || firma === firmaSquadraRandom) return;
    firmaSquadraRandom = firma;
    impostaPartita({
        senzaAnteprima: !!online.info.random,       // nel fantapokémon c'è l'anteprima squadre, come nei custom
        latiNoti: [mioLato],
        [mioLato]: { candidati: [{ nome: '', set: pokemon }] },
        [avversarioDi(mioLato)]: { candidati: [{ nome: '', set: [] }] }
    });
}

const avversarioDi = lato => (lato === 'p1' ? 'p2' : 'p1');
const nomeDi = lato => (config && config[lato] ? config[lato].nome : lato.toUpperCase());

// Cosa mostrare a seconda della fase del match
function aggiornaFase() {
    const s = online.stato;
    const eraInGioco = ['in_corso', 'da_salvare', 'salvataggio'].includes(online.statoPrima);
    // fantapokémon: il match comincia (i due hanno completato il fantateam): i Pokémon scelti fanno la parata prima dell'anteprima. Le caselle si misurano ora, prima che la lobby sparisca
    const parata = s === 'in_corso' && online.statoPrima === 'lobby' && online.info.fanta && mioLato && online.fanta
        ? { squadra: (online.fanta.scelti || []).map(id => online.fanta.voci.find(v => v.id === id)).filter(Boolean).map(v => ({ specie: v.specie, nome: v.specie })), partenze: partenzeParataFanta() }
        : null;
    online.statoPrima = s;
    disegnaInfo();

    if (s === 'lobby') {
        if (online.giaSalvato) {
            nascondiLobby();
            mostraEsito('Already played', { sotto: 'This match has already been recorded.', azioni: azioniFineMatch(false) });
        } else {
            disegnaLobby();
        }
    } else {
        if (s !== 'tra_set' && !parata) nascondiLobby();      // (con la parata la lobby sparisce da sola, a sfocatura piena)
        nascondiMessaggio();
        // a match finito il conto alla rovescia verso un nuovo set non ha più senso (e non deve coprire l'esito)
        if (s !== 'in_corso') fermaPausaSet();
        if (s === 'da_salvare' || s === 'salvataggio') {
            quandoScenaFerma(() => mostraEsito('Match over', { sotto: 'Saving the result…' }));
        } else if (s === 'salvata') {
            quandoScenaFerma(() => {
                const { s1, s2 } = punteggio();
                const ultimo = Number(online.info.match) >= MATCH_PER_SHOWDOWN;
                mostraEsito(`${nomeDi('p1')} ${s1} – ${s2} ${nomeDi('p2')}`, {
                    sotto: ultimo ? 'Match saved. The showdown is complete.' : 'Match saved.',
                    azioni: azioniFineMatch(eraInGioco)
                });
            });
        } else if (s === 'errore_salvataggio') {
            quandoScenaFerma(() => mostraEsito('Match over', {
                sotto: "The result couldn't be saved. Let an admin know.",
                azioni: [el('a', { class: 'btn secondario', href: $('link-hub').href }, 'Back to hub')]
            }));
        } else if (s === 'conclusa') {
            quandoScenaFerma(mostraEsitoAmichevole);
        } else if (s === 'tra_set') {
            // team cambiabili: il set è finito, ognuno sceglie il team del prossimo (quando l'ultimo turno ha finito di animarsi)
            quandoScenaFerma(ridisegnaLobby);
        }
    }
    aggiornaStati();
    ridisegnaComandi();
    if (parata) avviaParataFanta(parata.squadra, parata.partenze, () => { nascondiLobby(); ridisegnaComandi(); });
    // la pagina ha il suo stato (la lobby, o la partita com'è): l'intro che copriva il caricamento può aprirsi
    if (!online.paginaPronta) { online.paginaPronta = true; introPronta(); }      // (solo la prima volta: i set dopo li apre nuovoSet / avviaProssimaScena)
}

// La lobby giusta per lo stato in cui è la partita: prima del primo set, o tra un set e l'altro (solo amichevoli con team cambiabili)
function ridisegnaLobby() {
    if (online.stato === 'lobby') disegnaLobby();
    else if (online.stato === 'tra_set' && !animazioneInCorso()) disegnaLobby();
}

function punteggio(risultati = online.risultati) {
    let s1 = 0, s2 = 0;
    for (const r of Object.values(risultati || {})) {
        if (r.vincitore === 'p1') s1++;
        if (r.vincitore === 'p2') s2++;
    }
    return { s1, s2 };
}

// Bottoni a fine match: prossimo match (con partenza automatica) e ritorno all'hub
function azioniFineMatch(avantiDaSolo) {
    const { stagione, showdown, match } = online.info;
    const prossimo = Number(match) + 1;
    const hub = `matches.html?id=${encodeURIComponent(stagione)}`;
    const azioni = [];
    if (prossimo <= MATCH_PER_SHOWDOWN) {
        const link = `battle.html?stagione=${encodeURIComponent(stagione)}&showdown=${encodeURIComponent(showdown)}&match=${prossimo}`;
        azioni.push(el('a', { class: 'btn primario', href: link }, `Match ${prossimo} ➜`));
        azioni.push(el('a', { class: 'btn secondario', href: hub }, 'Back to hub'));
        if (avantiDaSolo) contoAllaRovescia(link, prossimo);
    } else {
        azioni.push(el('a', { class: 'btn primario', href: hub }, 'See the showdown'));
    }
    return azioni;
}

function contoAllaRovescia(link, prossimo) {
    let secondi = 6;
    const scrivi = () => { $('sotto-vittoria').textContent = `Match saved. Match ${prossimo} starts in ${secondi} s.`; };
    setTimeout(function tic() {
        scrivi();
        if (secondi-- <= 0) { location.href = link; return; }
        setTimeout(tic, 1000);
    }, 0);
}


// -----------------------------------------------------
// Lobby: scelta del team per tutto il match
// -----------------------------------------------------
function disegnaLobby() {
    if (online.info.fanta) return disegnaLobbyFanta();
    if (online.amichevole) return disegnaLobbyAmichevole();
    nascondiMessaggio();
    if (!mioLato) {
        const riga = lato => el('li', { testo: `${nomeDi(lato)}: ${online.pronti[lato] ? 'ready ✓' : 'picking a team…'}` });
        return mostraLobby(
            el('h2', { class: 'lobby-titolo', testo: `Match ${online.info.match}: players are picking their teams` }),
            el('ul', { class: 'lobby-stati' }, riga('p1'), riga('p2'))
        );
    }

    // un formato Random: nessun team (li dà Showdown, nuovi a ogni set), basta dire "pronto"
    if (online.info.random) {
        const avv = avversarioDi(mioLato);
        return mostraLobby(
            el('h2', { class: 'lobby-titolo', testo: `Match ${online.info.match}: ${online.info.categoria}` }),
            el('p', { class: 'lobby-sotto' },
                'Showdown gives each of you a random team, new in every set. ',
                el('strong', { testo: online.pronti[avv] ? `${nomeDi(avv)} is ready.` : `${nomeDi(avv)} is not ready yet.` })),
            online.erroreLobby ? el('p', { class: 'errore', testo: online.erroreLobby }) : null,
            el('div', { class: 'riga-azioni' }, el('button', {
                type: 'button', class: 'btn ' + (online.pronti[mioLato] ? 'scelto' : 'primario'), disabled: !!online.invioLobby,
                onclick: () => mandaPronto({ pronto: !online.pronti[mioLato] })
            }, online.pronti[mioLato] ? 'Ready ✓ (undo)' : 'Ready'))
        );
    }

    const mio = online.datiMatch && online.datiMatch.giocatori[mioLato];
    const teams = mio ? mio.teams : [];
    online.teamScelto ||= teams[0] && teams[0].nome;
    const scelto = teams.find(t => t.nome === online.teamScelto) || teams[0] || null;
    const pronto = !!online.pronti[mioLato];
    const avv = avversarioDi(mioLato);

    mostraLobby(
        el('h2', { class: 'lobby-titolo', testo: `Match ${online.info.match}: pick your team` }),
        el('p', { class: 'lobby-sotto' },
            'You keep it for every set of this match. ',
            el('strong', { testo: online.pronti[avv] ? `${nomeDi(avv)} is ready.` : `${nomeDi(avv)} is still picking.` })),
        sceltaTeam({
            teams,
            scelto,
            pronto,
            occupato: online.invioLobby,
            errore: online.erroreLobby,
            vuoto: `You have no teams registered in ${online.info.categoria}.`,
            onScegli: t => { online.teamScelto = t.nome; online.erroreLobby = ''; disegnaLobby(); },
            onPronto: async () => {
                online.invioLobby = true;
                online.erroreLobby = '';
                disegnaLobby();
                try {
                    await online.funzioni.httpsCallable('prontoPartita')({ id: online.id, team: pronto ? null : scelto.nome });
                } catch (e) {
                    online.erroreLobby = e.message;
                }
                online.invioLobby = false;
                if (online.stato === 'lobby') disegnaLobby();
            }
        })
    );
}

// Lobby di un fantapokémon (stagione o amichevole): il fantateam non si sceglie dal Box, si compone qui con i crediti del formato, dal pool che
// il server dà a ognuno. Chi ha già giocato un match con un fantateam lo tiene o ne chiede uno nuovo (perdendo il vecchio).
// Il pool e i controlli sono del server (fantaPartita): da qui si chiede lo stato, si manda la scelta e si dice "pronto".
function disegnaLobbyFanta() {
    nascondiMessaggio();
    modoLobbyFanta(true);
    if (mioLato) avviaMusicaLobby(online.info[mioLato] && online.info[mioLato].id);
    const info = online.info;
    const titolo = el('h2', { class: 'lobby-titolo', testo: online.amichevole ? `${info.categoria}: build your fantateam` : `Match ${info.match}: build your fantateam` });
    if (!mioLato) {
        const riga = lato => el('li', { testo: `${nomeDi(lato)}: ${online.pronti[lato] ? 'ready ✓' : 'building a fantateam…'}` });
        togliBarraLobby();
        return mostraLobby(titolo, el('ul', { class: 'lobby-stati' }, riga('p1'), riga('p2')));
    }
    const avv = avversarioDi(mioLato);
    const statoAvv = el('strong', { testo: online.pronti[avv] ? `${nomeDi(avv)} is ready.` : `${nomeDi(avv)} is still building.` });
    const intro = online.amichevole ? el('p', { class: 'lobby-sotto' }, `${info.bestOf > 1 ? `Best of ${info.bestOf}` : 'One battle'} · no points, nothing saved. `, statoAvv)
        : el('p', { class: 'lobby-sotto' }, statoAvv);

    if (!online.fanta) {
        // la prima volta si chiede il pool al server (senza ripetere la richiesta se fallisce: c'è il tasto per riprovare)
        if (!online.invioLobby && !online.erroreLobby) chiediFanta({});
        togliBarraLobby();
        return mostraLobby(titolo, intro,
            online.erroreLobby ? el('p', { class: 'errore', testo: online.erroreLobby }) : el('p', { class: 'lobby-sotto', testo: 'Getting your pool…' }),
            online.erroreLobby ? el('div', { class: 'riga-azioni' }, el('button', { type: 'button', class: 'btn primario', onclick: () => { online.erroreLobby = ''; disegnaLobby(); } }, 'Try again')) : null);
    }

    // lo schermo ha il pool, la fascia bianca sotto il fantateam che si compone (e i tasti): stesse opzioni e stesse azioni
    const modifica = nuova => { online.fantaSel = nuova; online.erroreLobby = ''; disegnaLobby(); };
    // il timer (se il formato ce l'ha): a zero il server completa il fantateam a caso, partendo dalle scelte fatte, e vale come "Ready"
    const timerAttivo = !!online.fanta.timer && !online.pronti[mioLato] && !online.invioLobby;       // (anche nella scelta tieni/cambia: a zero si tiene il fantateam)
    if (timerAttivo) avviaTimerFanta(online.fantaFine, () => chiediFanta({ azione: 'scadenza', scelti: online.fantaSel || [] }));
    else fermaTimerFanta();
    const opzioni = () => ({      // (una funzione: la fascia sotto lo schermo si ridisegna anche da sola e deve vedere lo stato di adesso)
        dati: online.fanta,
        selezione: online.fantaSel || [],
        pronto: !!online.pronti[mioLato],
        occupato: !!online.invioLobby,
        errore: online.erroreLobby,
        nuovaArmata: !!online.fantaNuova,
        timer: timerAttivo ? { restano: restanoFanta() } : null,
        sprite: specie => spriteFanta(specie),
        azioni: {
            scegli: id => { const sel = online.fantaSel || []; modifica(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]); },
            indietro: () => modifica((online.fantaSel || []).slice(0, -1)),
            svuota: () => modifica([]),
            conferma: () => chiediFanta({ azione: 'conferma', scelti: online.fantaSel || [] }),
            tieni: () => chiediFanta({ azione: 'tieni' }),
            nuova: () => chiediFanta({ azione: 'nuova' }),
            annulla: annullaProntoFanta,
            armaNuova: () => { online.fantaNuova = true; disegnaLobby(); },
            disarmaNuova: () => { online.fantaNuova = false; disegnaLobby(); }
        }
    });
    mostraLobby(titolo, intro, self.FantaLobby.pannello(document, { ...opzioni(), conTestata: inApp() }));
    mostraBarraLobby(mioLato, () => self.FantaLobby.barra(document, opzioni()), () => self.FantaLobby.testata(document, opzioni()));
}

// Annulla il "Ready" del fantateam: il server riprende il timer da dove era (non è passato il tempo dell'attesa), quindi si rilegge lo stato prima di far ripartire il conto
async function annullaProntoFanta() {
    online.invioLobby = true;
    online.erroreLobby = '';
    disegnaLobby();
    try {
        await online.funzioni.httpsCallable('prontoPartita')({ id: online.id, pronto: false });
        const r = (await online.funzioni.httpsCallable('fantaPartita')({ id: online.id })).data;
        online.fanta = r;
        online.fantaFine = r.timer ? Date.now() + r.timer.restano : 0;
    } catch (e) {
        online.erroreLobby = e.message;
    }
    online.invioLobby = false;
    ridisegnaLobby();
}

// Chiede al server il pool e il fantateam (azione: niente | 'conferma' + scelti | 'tieni' | 'nuova'); confermare o tenere vale anche come "pronto"
async function chiediFanta(parametri) {
    online.invioLobby = true;
    online.erroreLobby = '';
    disegnaLobby();
    try {
        const r = (await online.funzioni.httpsCallable('fantaPartita')({ id: online.id, ...parametri })).data;
        online.fanta = r;
        online.fantaFine = r.timer ? Date.now() + r.timer.restano : 0;      // il server dice quanto resta; da qui lo conta il browser
        online.fantaSel = (r.scelti || []).slice();
        online.fantaNuova = false;
    } catch (e) {
        online.erroreLobby = e.message;
    }
    online.invioLobby = false;
    ridisegnaLobby();
}

// "Pronto" nella lobby (prima del primo set, o tra un set e l'altro): parametri = { team } oppure { pronto } nei Random
async function mandaPronto(parametri) {
    online.invioLobby = true;
    online.erroreLobby = '';
    disegnaLobby();
    try {
        await online.funzioni.httpsCallable('prontoPartita')({ id: online.id, ...parametri });
    } catch (e) {
        online.erroreLobby = e.message;
    }
    online.invioLobby = false;
    ridisegnaLobby();
}

// Lobby di una partita amichevole: un team del Box (del formato, o qualunque in modalità libera), oppure solo "Ready" nei Random.
// Con i team cambiabili si torna qui tra un set e l'altro ("tra_set"): si può tenere il team di prima o sceglierne un altro.
function disegnaLobbyAmichevole() {
    if (online.info.fanta) return disegnaLobbyFanta();
    nascondiMessaggio();
    const info = online.info;
    const traSet = online.stato === 'tra_set';
    const serie = info.bestOf > 1 ? `Best of ${info.bestOf}` : 'One battle';
    const prossimo = Object.keys(online.risultati || {}).length + 1;
    if (traSet) nascondiEsito();
    if (!mioLato) {
        const riga = lato => el('li', { testo: `${nomeDi(lato)}: ${online.pronti[lato] ? 'ready ✓' : (traSet ? 'picking a team…' : 'getting ready…')}` });
        return mostraLobby(
            el('h2', { class: 'lobby-titolo', testo: traSet ? `Set ${prossimo}: the players are picking their teams` : 'Friendly match: the players are getting ready' }),
            el('ul', { class: 'lobby-stati' }, riga('p1'), riga('p2'))
        );
    }

    const avv = avversarioDi(mioLato);
    const pronto = !!online.pronti[mioLato];
    const stato = el('strong', { testo: online.pronti[avv] ? `${nomeDi(avv)} is ready.` : `${nomeDi(avv)} is still getting ready.` });

    if (info.random) {
        return mostraLobby(
            el('h2', { class: 'lobby-titolo', testo: info.categoria }),
            el('p', { class: 'lobby-sotto' }, `${serie} · no points, nothing saved. Showdown gives each of you a random team, new in every battle. Ready when you are. `, stato),
            online.erroreLobby ? el('p', { class: 'errore', testo: online.erroreLobby }) : null,
            el('div', { class: 'riga-azioni' }, el('button', {
                type: 'button', class: 'btn ' + (pronto ? 'scelto' : 'primario'), disabled: !!online.invioLobby,
                onclick: () => mandaPronto({ pronto: !pronto })
            }, pronto ? 'Ready ✓ (undo)' : 'Ready'))
        );
    }

    const teams = online.miei || [];
    online.teamScelto ||= (teams.find(t => !t.problemi.length) || teams[0] || {}).nome;
    const scelto = teams.find(t => t.nome === online.teamScelto) || null;
    const { s1, s2 } = punteggio();
    const chiVince = s1 === s2 ? '' : ` ${nomeDi(s1 > s2 ? 'p1' : 'p2')} leads ${Math.max(s1, s2)}–${Math.min(s1, s2)}.`;
    mostraLobby(
        el('h2', { class: 'lobby-titolo', testo: traSet ? `Set ${prossimo}: pick your team` : (info.libera ? 'Free battle: pick a team' : `${info.categoria}: pick your team`) }),
        el('p', { class: 'lobby-sotto' },
            traSet ? `${serie}.${chiVince || ' All square.'} Keep your team or switch to another one. ` : `${serie} · no points, nothing saved. `,
            !traSet ? (info.cambioTeam ? 'You can change team after every battle. ' : 'You keep it for the whole match. ') : '',
            info.libera ? 'Any team of your Box, whatever its format: all the Pokémon are set to level 50. ' : (traSet ? `Same format (${info.categoria}). ` : ''),
            stato),
        sceltaTeam({
            teams,
            scelto,
            pronto,
            occupato: online.invioLobby,
            errore: online.erroreLobby,
            conFormato: !!info.libera,
            vuoto: info.libera ? 'You have no teams in your Box.' : `You have no ${info.categoria} teams in your Box.`,
            onScegli: t => { online.teamScelto = t.nome; online.erroreLobby = ''; disegnaLobby(); },
            onPronto: () => mandaPronto({ team: pronto ? null : scelto.nome })
        })
    );
}

// Fine di una partita amichevole (anche di una serie): il risultato, "giochiamo ancora?" e il ritorno ai Trainers
function mostraEsitoAmichevole() {
    const { s1, s2 } = punteggio();
    const serie = online.info.bestOf > 1;
    const vincitore = s1 === s2 ? '' : nomeDi(s1 > s2 ? 'p1' : 'p2');
    const titolo = serie ? `${nomeDi('p1')} ${s1} – ${s2} ${nomeDi('p2')}` : (vincitore ? `${vincitore} wins!` : "It's a tie!");
    mostraEsito(titolo, {
        sotto: 'Friendly match over: no points, nothing saved.',
        azioni: [...rivincitaUi(), el('a', { class: `btn ${mioLato ? 'secondario' : 'primario'}`, href: inApp() ? 'practice.html' : 'players.html' }, inApp() ? 'Back to Play' : 'Back to Trainers')]
    });
    ridisegnaComandi();      // la rivincita sta anche nel pannello sotto lo schermo (sui telefoni è solo lì)
}

// "Giochiamo ancora?": chi ha giocato offre una rivincita (stesso avversario e stesso formato, serie nuova: si scelgono di nuovo la
// lunghezza e se i team sono fissi o cambiabili, e poi i team). L'offerta è una sfida amichevole nuova (sfidaAmichevole con { rivincita });
// l'altro risponde da qui o dalla campanella. Quando accetta, i due passano alla partita nuova.
const SERIE_RIVINCITA = [1, 3, 5, 7];
function descrizioneSerie(bestOf, cambioTeam) {
    if (bestOf <= 1) return 'one battle';
    return `best of ${bestOf}${cambioTeam && !online.info.random && !online.info.fanta ? ', teams can change' : ''}`;
}

function rivincitaUi() {
    if (!mioLato) return [];
    const r = online.rivincita;
    const avv = nomeDi(avversarioDi(mioLato));
    const mioUid = firebase.auth().currentUser && firebase.auth().currentUser.uid;
    const inAttesa = !!r && r.stato === 'in_attesa';
    const miaOfferta = inAttesa && r.daUid === mioUid;
    const blocco = el('div', { class: 'rivincita' });
    const errore = online.erroreRivincita ? el('p', { class: 'errore', role: 'alert', testo: online.erroreRivincita }) : null;
    const occupato = !!online.invioRivincita;

    if (inAttesa && miaOfferta) {
        blocco.append(...[
            el('p', { class: 'rivincita-testo' }, 'You asked for a rematch: ', el('b', { testo: descrizioneSerie(r.bestOf, r.cambioTeam) }), `. Waiting for ${avv}…`),
            errore,
            el('button', { type: 'button', class: 'btn secondario piccolo', disabled: occupato, onclick: () => rispondiRivincita('ritira') }, 'Withdraw')
        ].filter(Boolean));
        return [blocco];
    }
    if (inAttesa) {
        blocco.append(...[
            el('p', { class: 'rivincita-testo' }, el('b', { testo: r.da || avv }), ' wants to play again: ', el('b', { testo: descrizioneSerie(r.bestOf, r.cambioTeam) }), '.'),
            errore,
            el('div', { class: 'rivincita-azioni' },
                el('button', { type: 'button', class: 'btn primario piccolo', disabled: occupato, onclick: () => rispondiRivincita('accetta') }, 'Accept'),
                el('button', { type: 'button', class: 'btn secondario piccolo', disabled: occupato, onclick: () => rispondiRivincita('rifiuta') }, 'No thanks'))
        ].filter(Boolean));
        return [blocco];
    }

    // nessuna offerta (o chiusa): si può offrirne una
    const f = online.formRivincita ||= { serie: online.info.bestOf > 1 ? online.info.bestOf : 1, cambioTeam: !!online.info.cambioTeam };
    const gruppo = (nome, voci, attuale, scegli) => el('div', { class: 'rivincita-gruppo', role: 'radiogroup', 'aria-label': nome },
        el('span', { class: 'rivincita-nome', testo: nome }),
        voci.map(([valore, testo]) => el('button', {
            type: 'button', class: 'rivincita-scelta' + (valore === attuale ? ' scelta' : ''), role: 'radio', 'aria-checked': String(valore === attuale),
            disabled: occupato, onclick: () => { scegli(valore); mostraEsitoAmichevole(); }
        }, testo)));

    const chiusa = r && r.stato === 'rifiutata' && r.daUid === mioUid ? `${avv} didn't accept the rematch.`
        : (r && r.stato === 'annullata' && r.daUid !== mioUid ? `${avv} withdrew the rematch offer.` : '');
    blocco.append(...[
        el('p', { class: 'rivincita-testo' }, el('b', { testo: 'Play again?' }), chiusa ? ` ${chiusa}` : ''),
        gruppo('Length', SERIE_RIVINCITA.map(n => [n, n === 1 ? 'One battle' : `Best of ${n}`]), f.serie, v => { f.serie = v; }),
        f.serie > 1 && !online.info.random && !online.info.fanta
            ? gruppo('Teams', [[false, 'Fixed'], [true, 'Change after each battle']], f.cambioTeam, v => { f.cambioTeam = v; })
            : null,
        online.info.random && f.serie > 1 ? el('p', { class: 'rivincita-nota', testo: 'New random teams in every battle.' }) : null,
        online.info.fanta ? el('p', { class: 'rivincita-nota', testo: 'Each of you keeps the fantateam or builds a new one before the match.' }) : null,
        errore,
        el('div', { class: 'rivincita-azioni' },
            el('button', { type: 'button', class: 'btn primario piccolo', disabled: occupato, onclick: offriRivincita }, occupato ? 'Sending…' : 'Play again'))
    ].filter(Boolean));
    return [blocco];
}

async function offriRivincita() {
    const f = online.formRivincita;
    online.invioRivincita = true;
    online.erroreRivincita = '';
    mostraEsitoAmichevole();
    try {
        const r = (await online.funzioni.httpsCallable('sfidaAmichevole')({
            rivincita: online.info.sfida, bestOf: f.serie, cambioTeam: f.serie > 1 && !online.info.random && !online.info.fanta && f.cambioTeam
        })).data;
        if (r && r.accettata) return vaiAllaPartita(r.id);        // anche l'altro la voleva: si parte
        return attendiRivincita();
    } catch (e) {
        online.erroreRivincita = e.message;
    }
    online.invioRivincita = false;
    mostraEsitoAmichevole();
}

// Com'è andata la offerta o la risposta lo dice la partita (ascolto "rivincita"): finché non arriva si resta su "Sending…", ma non per sempre
function attendiRivincita() {
    setTimeout(() => {
        if (!online.invioRivincita) return;
        online.invioRivincita = false;
        mostraEsitoAmichevole();
    }, 5000);
}

// risposta: 'accetta' | 'rifiuta' | 'ritira'
async function rispondiRivincita(risposta) {
    const r = online.rivincita;
    if (!r) return;
    online.invioRivincita = true;
    online.erroreRivincita = '';
    mostraEsitoAmichevole();
    try {
        await online.funzioni.httpsCallable('rispondiAmichevole')({ id: r.sfida, risposta });
        if (risposta === 'accetta') return vaiAllaPartita(r.sfida);
        return attendiRivincita();
    } catch (e) {
        online.erroreRivincita = e.message;
    }
    online.invioRivincita = false;
    mostraEsitoAmichevole();
}

// La partita nuova (la rivincita accettata) si apre dalla sua sfida
function vaiAllaPartita(idSfida) {
    location.href = `battle.html?amichevole=${encodeURIComponent(idSfida)}`;
}

// Scelta del team: una scheda per team con le icone dei Pokémon, poi "Ready"
function sceltaTeam({ titolo, teams, scelto, bloccato, pronto, occupato, errore, vuoto, conFormato, onScegli, onPronto }) {
    const box = el('div', { class: 'scelta-team' });
    if (titolo) box.append(el('h3', { class: 'scelta-team-titolo', testo: titolo }));

    if (!teams.length) return box.append(el('p', { class: 'errore', testo: vuoto })), box;
    if (bloccato && !teams.some(t => t.nome === bloccato)) {
        return box.append(el('p', { class: 'errore', testo: `The locked team "${bloccato}" is no longer registered.` })), box;
    }

    box.append(el('div', { class: 'schede-team', role: 'radiogroup', 'aria-label': 'Team' }, teams.map(t => {
        const attivo = scelto && t.nome === scelto.nome;
        const specie = (Teams.import(t.testo) || []).map(s => s.species);
        return el('button', {
            type: 'button',
            class: 'scheda-team' + (attivo ? ' scelta' : ''),
            role: 'radio',
            'aria-checked': attivo ? 'true' : 'false',
            disabled: !!pronto || !!(bloccato && t.nome !== bloccato),
            onclick: () => onScegli(t)
        },
        el('span', { class: 'scheda-team-nome', testo: t.nome }),
        conFormato && t.categoria ? el('span', { class: 'scheda-team-formato', testo: t.categoria }) : null,
        el('span', { class: 'scheda-team-icone' }, specie.map(sp => icona(sp))));
    })));

    const problemi = (scelto && scelto.problemi) || [];
    if (problemi.length) {
        box.append(el('div', { class: 'errore' },
            el('strong', { testo: "This team can't be used. Save it again from the Box." }),
            el('ul', {}, problemi.map(t => el('li', { testo: t })))));
    }
    if (scelto && scelto.completo === false) {
        box.append(el('p', { class: 'avviso', testo: 'Saved before the Box update: level, Gigantamax, gender and happiness use default values. Save it again from the Box by pasting the original text.' }));
    }
    if (errore) box.append(el('p', { class: 'errore', testo: errore }));

    box.append(el('div', { class: 'riga-azioni' }, el('button', {
        type: 'button',
        class: 'btn ' + (pronto ? 'scelto' : 'primario'),
        disabled: !scelto || problemi.length > 0 || !!occupato,
        onclick: onPronto
    }, pronto ? 'Ready ✓ (undo)' : 'Ready')));
    return box;
}

function mostraLobby(...figli) {
    const box = $('lobby');
    nascondiTooltipSet();           // la lobby si ridisegna a ogni scelta: il tooltip della GIF toccata non ha più il suo elemento
    box.replaceChildren(el('div', { class: 'lobby-interno' }, figli));
    box.hidden = false;
}
function nascondiLobby() {
    $('lobby').hidden = true;
    fermaMusicaLobby();
    togliBarraLobby();
    fermaTimerFanta();
    modoLobbyFanta(false);
}

// Mentre si compone il fantateam la pagina non è quella di una battaglia: via la scocca del simulatore (insegna, cornice nera, riga dei campi) e via la cronaca, che
// compaiono a partita iniziata; il rettangolo centrale è più grande e le colonne dei player (con gli avatar dello sfondo) si spostano come quando si nasconde la cronaca.
// Nell'app la lobby copre già tutto lo schermo. (html[data-lobby-fanta]: style-battle.css)
function modoLobbyFanta(attivo) {
    if (inApp()) return;
    const radice = document.documentElement;
    if (radice.hasAttribute('data-lobby-fanta') === attivo) return;
    if (attivo) radice.setAttribute('data-lobby-fanta', '');
    else radice.removeAttribute('data-lobby-fanta');
    window.dispatchEvent(new Event('tavolo-rimisura'));
}

// Le GIF della lobby e della parata sono quelle che lo schermo di Showdown userà per questa generazione (PS.Dex.getSpriteData: la stessa logica e lo stesso indirizzo
// del client), non le copie del sito (sprites/), che si scaricano una volta sola e possono essere vecchie. Se non c'è, o se la GIF non arriva, si ripiega sulle copie del sito.
function urlSpriteScena(specie, dietro) {
    try {
        if (PS && PS.Dex && typeof PS.Dex.getSpriteData === 'function') {
            const d = PS.Dex.getSpriteData(specie, !dietro, { gen: generazioneDelFormato() });
            if (d && d.url) return d.url;
        }
    } catch (e) { /* si ripiega sulle copie del sito */ }
    return '';
}
function spriteDelSito(specie, dietro) {
    if (!dietro) return sprite(specie, false);
    const id = DexSim.species.get(specie).spriteid || specie.toLowerCase().replace(/[^a-z0-9-]/g, '');
    const locali = self.SpriteLocali && self.SpriteLocali.back;
    return locali && locali.includes(id) ? el('img', { alt: '', src: `sprites/ani-back/${id}.gif` }) : sprite(specie, true);
}
function spriteFanta(specie, dietro = false) {
    const url = urlSpriteScena(specie, dietro);
    if (!url) return spriteDelSito(specie, dietro);
    const img = el('img', { alt: '', src: url });
    img.addEventListener('error', () => { img.src = spriteDelSito(specie, dietro).src; }, { once: true });
    return img;
}

// La parata: quando la partita comincia, i Pokémon scelti escono dalle caselle della fascia sotto lo schermo e vengono in primo piano mentre la pagina dietro si sfoca e passa
// dalla lobby alla partita; poi si girano di spalle e vanno al posto che l'anteprima squadre dà loro (fanta-parata.js). La lobby resta in vista finché i Pokémon non sono usciti:
// la sparizione della lobby e la partenza della partita sono nella funzione `dopoSfocatura`, che la parata chiama a sfocatura piena (e comunque, anche se non parte o si salta).
// Le caselle (e la loro GIF) vanno misurate PRIMA.
function partenzeParataFanta() {
    return [...document.querySelectorAll('.fanta-casella.piena')].map(e => {
        const img = e.querySelector('.fanta-sprite img');
        const r = (img || e).getBoundingClientRect();
        return r.width ? { left: r.left, top: r.top, width: r.width, height: r.height, img } : null;
    });
}
function avviaParataFanta(squadra, partenze, dopoSfocatura) {
    let fatto = false;
    const avvia = () => {
        if (fatto) return;
        fatto = true;
        try { dopoSfocatura(); } catch (errore) { console.error(errore); }
        // dove la pagina scorre (finestra stretta o in verticale) lo schermo della partita deve essere in vista (la sfocatura lo copre ancora)
        try { if (document.documentElement.getAttribute('data-modo') !== 'fit') $('palco').scrollIntoView({ block: 'nearest' }); } catch (errore) { /* resta dov'è */ }
    };
    try {
        if (inApp() || !self.FantaParata || !squadra.length) return avvia();       // nell'app niente parata: dalla lobby si passa subito alla partita
        const rettangolo = e => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
        const palco = () => rettangolo($('palco'));
        // In primo piano al centro dello schermo della PARTITA, dove sarà quando la lobby sparirà: si misura provando il layout della partita e rimettendo subito quello della lobby
        // (tutto nello stesso istante, senza che il browser disegni niente in mezzo). Se la pagina è scorsa e lo schermo resterebbe fuori vista, si sposta dentro la finestra.
        const scena = () => {
            const inLobby = document.documentElement.hasAttribute('data-lobby-fanta');
            if (inLobby) modoLobbyFanta(false);
            const r = palco();
            if (inLobby) modoLobbyFanta(true);
            const dentro = (v, dim, finestra) => Math.max(0, Math.min(v, finestra - dim));
            return { left: dentro(r.left, r.width, window.innerWidth), top: dentro(r.top, r.height, window.innerHeight), width: r.width, height: r.height };
        };
        nascondiTooltipSet();
        self.FantaParata.riproduci({
            doc: document, win: window, squadra, partenze, scena, palco, campo: $('campo'), dopoSfocatura: avvia,
            creaImmagine: spriteFanta,
            idSprite: specie => DexSim.species.get(specie).spriteid || specie.toLowerCase().replace(/[^a-z0-9-]/g, '')
        }).then(() => avvia(), errore => { console.warn('Fantateam parade skipped', errore); avvia(); });
    } catch (errore) {
        console.warn('Fantateam parade not started', errore);
        avvia();
    }
}

// Il timer della costruzione del fantateam: un countdown negli specchietti .fanta-timer della lobby (si aggiorna da sé, senza ridisegnare la lobby); a zero chiama onScade
let timerFanta = null;      // { fine (ms, Date.now), onScade, scaduto, intervallo }
function avviaTimerFanta(fine, onScade) {
    if (timerFanta && timerFanta.fine === fine) return;         // già in corso (la lobby si ridisegna a ogni scelta)
    fermaTimerFanta();
    timerFanta = { fine, onScade, scaduto: false, intervallo: setInterval(tictacTimerFanta, 250) };
    tictacTimerFanta();
}
function fermaTimerFanta() {
    if (timerFanta) clearInterval(timerFanta.intervallo);
    timerFanta = null;
}
function restanoFanta() { return timerFanta ? Math.max(0, timerFanta.fine - Date.now()) : 0; }
function tictacTimerFanta() {
    const t = timerFanta;
    if (!t) return;
    const restano = restanoFanta();
    const stato = self.FantaLobby.statoTimer(restano);
    for (const valore of document.querySelectorAll('.fanta-timer-valore')) {
        const testo = self.FantaLobby.formattaTempo(restano);
        if (valore.textContent !== testo) valore.textContent = testo;
        const box = valore.closest('.fanta-timer');
        if (box) box.className = 'fanta-timer' + (stato ? ` ${stato}` : '');
    }
    if (restano <= 0 && !t.scaduto) {
        t.scaduto = true;
        clearInterval(t.intervallo);
        setTimeout(t.onScade, 0);
    }
}

// La lobby del fantapokémon ha anche una parte nella fascia bianca sotto lo schermo (quella delle mosse): il fantateam che si compone, con i tasti.
// `disegna` ritorna l'elemento; si ridisegna insieme alla lobby e ogni volta che la fascia dei comandi si ridisegna (disegnaPannello).
function mostraBarraLobby(lato, disegna, testata) {
    barraLobby = { lato, disegna, testata };
    document.body.classList.add('lobby-fanta');         // (nell'app la lobby copre lo schermo e l'insegna del formato non deve stare sopra la barra: style-battle.css)
    disegnaBarraLobby();
}
function disegnaBarraLobby() {
    if (!barraLobby) return;
    nascondiTooltipSet();
    // i crediti e il timer stanno sopra il rettangolo di scelta (nell'app, dove la lobby copre tutto, sono in cima al pannello)
    const cima = $('fanta-cima');
    if (barraLobby.testata && !inApp()) { cima.replaceChildren(barraLobby.testata()); cima.hidden = false; }
    else { cima.replaceChildren(); cima.hidden = true; }
    if (inApp()) {
        // nell'app la lobby copre tutto lo schermo, la fascia dei comandi compresa: la barra sta in fondo alla lobby
        const dentro = $('lobby').querySelector('.lobby-interno');
        $('lobby').querySelector('.fanta-barra-dentro')?.remove();
        if (dentro) dentro.append(el('div', { class: 'fanta-barra-dentro' }, barraLobby.disegna()));
        return;
    }
    $(`corpo-${barraLobby.lato}`).replaceChildren(barraLobby.disegna());
}
function togliBarraLobby() {
    if (!barraLobby) return;
    const lato = barraLobby.lato;
    barraLobby = null;
    $('fanta-cima').replaceChildren();
    $('fanta-cima').hidden = true;
    document.body.classList.remove('lobby-fanta');
    nascondiTooltipSet();
    $(`corpo-${lato}`).replaceChildren();      // la fascia riprende i suoi contenuti alla prossima richiesta del simulatore
}

// I Pokémon del pool (e del fantateam) hanno il tooltip di Showdown: mosse, statistiche, EV... Con il mouse passandoci sopra, sui telefoni tenendo premuto.
// I dati sono quelli della lobby aperta (online: la risposta del server; contro la CPU: il pool che la pagina ha creato).
function datiFantaAperti() {
    if (online && online.info && online.info.fanta) return online.fanta || null;
    return cpu && cpu.fanta ? cpu.fanta.dati || null : null;
}
function generazioneDelFormato() {
    const m = /^gen(\d+)/.exec(String((config && config.formato) || ''));
    return m ? Number(m[1]) : 9;
}
function collegaTooltipFanta() {
    const dellaGif = e => {
        const t = e.target && e.target.closest ? e.target.closest('.fanta-gif, .fanta-casella.piena') : null;
        return t && t.dataset.id ? t : null;
    };
    const mostra = t => {
        const dati = datiFantaAperti();
        const voce = dati && dati.voci.find(v => v.id === t.dataset.id);
        if (voce) mostraTooltipSet(t, self.FantaLobby.setDaVoce(voce, generazioneDelFormato()), { gen: generazioneDelFormato(), lato: mioLato || 'p1' });
    };
    const fuori = (e, t) => !(e.relatedTarget && t.contains(e.relatedTarget));      // da una parte all'altra della stessa GIF non è uscire
    let pressione = null;
    for (const radice of [$('lobby'), $('comandi')]) {
        radice.addEventListener('mouseover', e => { const t = dellaGif(e); if (t && fuori(e, t)) mostra(t); });
        radice.addEventListener('mouseout', e => { const t = dellaGif(e); if (t && fuori(e, t)) nascondiTooltipSet(); });
        radice.addEventListener('focusin', e => { const t = dellaGif(e); if (t) mostra(t); });
        radice.addEventListener('focusout', e => { if (dellaGif(e)) nascondiTooltipSet(); });
        // sui telefoni non c'è il passaggio del mouse: il tocco lungo mostra il tooltip (e non compra il Pokémon)
        radice.addEventListener('pointerdown', e => {
            if (e.pointerType === 'mouse') return;
            const t = dellaGif(e);
            if (!t) return;
            clearTimeout(pressione && pressione.timer);
            pressione = { t, lungo: false, timer: setTimeout(() => { pressione.lungo = true; mostra(t); }, 420) };
        });
        for (const fine of ['pointerup', 'pointercancel']) radice.addEventListener(fine, () => { if (pressione) clearTimeout(pressione.timer); });
        radice.addEventListener('click', e => {
            if (!pressione || !pressione.lungo || !dellaGif(e)) return;
            e.stopPropagation();
            e.preventDefault();
            pressione = null;
        }, true);
        radice.addEventListener('contextmenu', e => { if (dellaGif(e)) e.preventDefault(); });
    }
    document.addEventListener('pointerdown', e => { if (!dellaGif(e)) nascondiTooltipSet(); }, true);
}


// -----------------------------------------------------
// Scena di Showdown (campo + cronaca)
// -----------------------------------------------------
function creaScena({ recupera = false } = {}) {
    distruggiScena();
    jq('#log').empty();
    const battle = new PS.Battle({
        id: `battle-sito-${Math.floor(Math.random() * 1e6)}`,
        $frame: jq('#campo'),
        $logFrame: jq('#log'),
        autoresize: true
    });
    if (self.IllusioneClient && battle.p1) self.IllusioneClient.proteggiSostituzione(battle.p1.constructor);
    battle.setViewpoint(mioLato || 'p1');
    battle.setMute(audioSpento());
    if (squadraTooltip) battle.myPokemon = squadraPerTooltip(battle, squadraTooltip);
    battle.subscribe(evento => {
        if (evento === 'atqueueend') {
            while (attesaScena.length) attesaScena.shift()();
            disegnaInfo();
            ridisegnaComandi();
        }
    });

    const tooltips = battle.scene.tooltips;
    tooltips.listen($('comandi'));
    scena = { battle, tooltips, righe: 0, turnoVisto: false };
    if (inApp()) window.AppTooltips = tooltips;      // nell'app le schede si fanno vedere tenendo premuto (app-battaglia.js)
       seguiBattaglia(battle);
    // Chi arriva a set iniziato non rivede tutte le animazioni: si salta al turno in corso
    if (recupera) {
        const questa = scena;
        setTimeout(() => {
            if (scena === questa && questa.turnoVisto) questa.battle.seekTurn(Infinity);
        }, 800);
    }
}

// I tooltip di Showdown vogliono la squadra della richiesta già "letta"
// (specie, livello, HP): è quello che fa BattleChoiceBuilder.fixRequest nel client ufficiale
function squadraPerTooltip(battle, pokemon) {
    return pokemon.map(p => {
        const sp = { ...p };
        try {
            battle.parseDetails(sp.ident.substr(4), sp.ident, sp.details, sp);
            battle.parseHealth(sp.condition, sp);
        } catch (e) {
            console.warn('Tooltip data not parsed', e);
        }
        return sp;
    });
}

function distruggiScena() {
    if (!scena) return;
    scena.tooltips.unlisten($('comandi'));
    PS.BattleTooltips.hideTooltip();
    scena.battle.destroy();
    scena = null;
    jq('#log').empty();
}

function aggiungiAScena(righe) {
    if (!PS) return;
    righe = righe.filter(r => !r.startsWith('|debug|'));      // mai righe di debug nella cronaca (le manda il formato "Custom Game")
    if (!righe.length) return;
    if (prossimaScena) { prossimaScena.push(...righe); return; }
    if (!scena) creaScena();
    if (righe.some(r => r.startsWith('|turn|'))) scena.turnoVisto = true;
    scena.battle.addBatch(righe);
    scena.righe += righe.length;
}

// Il campo sta ancora animando qualcosa?
function scenaInCorsa() {
    return !!prossimaScena || (!!scena && !scena.battle.atQueueEnd);
}

// Le animazioni di Showdown stanno ancora girando? (a differenza di scenaInCorsa non conta la pausa tra i set)
// Finché girano, nulla di ciò che sta fuori dallo schermo deve dire come è andata a finire: un turno
// che chiude il set o il match deve essere indistinguibile da uno qualsiasi (vedi disegnaPannello e disegnaInfo).
function animazioneInCorso() {
    return !!scena && !scena.battle.atQueueEnd;
}

// Esegue fn quando le animazioni sono arrivate in fondo (mai oltre 30 s)
function quandoScenaFerma(fn) {
    if (!scenaInCorsa()) return fn();
    attesaScena.push(fn);
    setTimeout(() => {
        const i = attesaScena.indexOf(fn);
        if (i >= 0) { attesaScena.splice(i, 1); fn(); }
    }, 30000);
}

function avviaProssimaScena() {
    const conIntro = !!prossimaScena;
    if (conIntro && !introSet) introVersus(prossimoSet);        // il set nuovo entra in scena sotto l'intro: il cambio di scena non si vede
    const righe = prossimaScena || [];
    prossimaScena = null;
    fermaPausaSet();
    titoloFineSet = '';
    nascondiEsito();
    creaScena();
    rinnovaSquadre();
    if (righe.length) aggiungiAScena(righe);
    ridisegnaComandi();
    if (conIntro) introPronta();        // (l'intro partita quando i due si sono detti pronti aspettava proprio questo)
}

// Nei Random i team sono nuovi a ogni set, e nelle amichevoli con team cambiabili ognuno può aver scelto un team diverso: le colonne dei
// player (battle-extra.js) ricominciano da capo quando entra in scena il set nuovo, non prima (il set di prima è ancora in vista)
function rinnovaSquadre() {
    if (!online) return;
    if (online.info.random || online.info.fanta) {
        if (online.richiestaRandom) squadraRandomDaRichiesta(online.richiestaRandom);
        online.richiestaRandom = null;
    } else if (online.info.cambioTeam) {
        schedeOnline();
    }
}


// Tra un set e l'altro: il risultato resta in vista col conto alla rovescia e il tasto per proseguire,
// come a fine match. La logica del set successivo è già partita sul server; qui si decide solo
// quando mostrarlo (chi sceglie il team preview aspetta che questo cartello se ne vada).
function avviaPausaSet() {
    if (!prossimaScena) return;                 // nel frattempo il set è già partito
    fermaPausaSet();
    pausaSet = { secondi: PAUSA_TRA_SET, timer: null };
    mostraFineSet();
    pausaSet.timer = setInterval(() => {
        if (--pausaSet.secondi <= 0) return avviaProssimaScena();
        $('sotto-vittoria').textContent = testoPausaSet();
    }, 1000);
    ridisegnaComandi();
}

function fermaPausaSet() {
    if (pausaSet) clearInterval(pausaSet.timer);
    pausaSet = null;
}

const testoPausaSet = () => `Set ${prossimoSet} starts in ${pausaSet.secondi} s.`;

// Cartello di fine set: col conto alla rovescia se il set successivo è già arrivato
function mostraFineSet() {
    const titolo = titoloFineSet || 'Set over';
    if (!pausaSet) return mostraEsito(titolo);
    mostraEsito(titolo, {
        sotto: testoPausaSet(),
        azioni: [el('button', { type: 'button', class: 'btn primario', onclick: avviaProssimaScena }, `Set ${prossimoSet} ➜`)]
    });
}


// -----------------------------------------------------
// Palestra di un allenatore (palestra.js): una tappa contro la CPU
// -----------------------------------------------------
// Il team dello sfidante (dal suo Box) contro quello della palestra (dal Box di chi la tiene, com'è adesso), sempre in doppio con 6 portati e 4 scelti. Il vantaggio della
// tappa parte prima del turno 1 (motore-battaglia.js). Vinta la tappa si passa alla successiva; persa (o pareggiata) la palestra riparte dalla prima. La CPU sceglie la lead
// guardando i sei Pokémon dello sfidante, come nelle altre prove contro la CPU. I progressi stanno nel browser di chi sfida (Palestra.leggiSfida).
async function preparaPalestra(idGym, numeroTappa, chiaveTeam) {
    $('opzione-bot').hidden = true;
    const ritorno = $('link-hub');
    ritorno.href = `palestra.html?player=${encodeURIComponent(idGym)}`;
    ritorno.textContent = '← Gym';
    mostraProgresso('Loading the gym…');        // un passo del caricamento, non un errore: la copertura scura di prima dell'intro resta (mostraMessaggioCampo la toglieva e si vedeva il simulatore)

    let dati, gym;
    try {
        if (!window.firebase) throw new Error('Firebase did not load: check the scripts in battle.html.');
        await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
        const utente = firebase.auth().currentUser;
        if (!utente) throw new Error('Log in on the site to challenge a gym.');
        if (!chiaveTeam) throw new Error('No team selected: pick your teams from the gym page.');
        const db = firebase.database();
        [dati, gym] = await Promise.all([caricaPerProva(db, utente, chiaveTeam), caricaTappaPalestra(db, idGym, numeroTappa)]);
        if (String(dati.categoria || '').toLowerCase().trim() !== String(gym.categoria || '').toLowerCase().trim()) throw new Error(`That team is not for ${gym.categoria}.`);
        if (dati.id === gym.id) throw new Error("You can't challenge your own gym.");
        if (!DexSim.formats.get(dati.formato).exists) throw new Error(`The simulator format "${dati.formato}" doesn't exist.`);
        if (dati.problemi.length) throw new Error(`Your team can't be used in ${dati.categoria}: ${dati.problemi.join('; ')}`);
    } catch (errore) {
        console.error(errore);
        return mostraMessaggioCampo(`Couldn't start the gym battle: ${errore.message}`);
    }

    const specie = setDaTeam(gym.team.testo).map(x => x.species);
    scaldaGif(gym.team.testo); scaldaGif(dati.team && dati.team.testo);
    document.body.classList.add('prova-cpu');
    cpu = {
        cerebro: null, team: { testo: gym.team.testo, specie, piano: null, numero: 1 }, giocatore: dati, errori: 0, rqid: null,
        chiaveTeam, modificabile: false, avviso: '', problemi: [], ultimoVincitore: null, generando: false,
        palestra: { id: gym.id, nome: gym.nome, tappa: numeroTappa, categoria: gym.categoria, vantaggio: gym.vantaggio, generazione: self.Palestra.generazioneDi(gym.regolamento), tema: null, timerAnnuncio: 0, aspetto: gym.aspetto, copione: gym.copione || null, personalita: gym.personalita || null }
    };
    config = {
        formato: dati.formato,
        etichetta: `Stage ${numeroTappa + 1}/${self.Palestra.TAPPE} · ${gym.categoria}`,
        p1: { nome: dati.nome, id: dati.id, team: dati.team.testo, nomeTeam: dati.team.nome, avatar: dati.avatar },
        p2: { nome: gym.nome, team: gym.team.testo, nomeTeam: `${gym.nome}'s gym team`, avatar: gym.aspetto && gym.aspetto.avatar || '' }
    };
    if (dati.colore) document.documentElement.style.setProperty('--colore-p1', dati.colore);
    cpu.palestra.tema = vestiPalestra(gym);
    avviaMusicaPalestra(gym.musica);        // la canzone scelta dal capopalestra, al posto di quella di Showdown (prima che la scena parta)
    impostaPannelli();
    schedeCpu();
    avviaBattaglia();
}

/** Il carattere del capopalestra (uno della lista di PaginaPubblica.FONT: niente testo libero) si carica da Google Fonts come sulla sua pagina; Josefin Sans e Montserrat ci sono già (battle.html) */
function caricaFontPalestra(nome) {
    if (!nome || nome === 'Josefin Sans' || nome === 'Montserrat' || document.querySelector(`link[data-pal-font="${nome}"]`)) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.dataset.palFont = nome;
    l.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(nome).replace(/%20/g, '+')}&display=swap`;
    document.head.append(l);
}

// La palestra sembra la palestra di chi la tiene: sfondo, colori, font ed effetti della sua pagina pubblica (Palestra.temaPalestra).
// Le variabili finiscono sul <html>; il resto (sfondo del campo, insegna, cartelli) lo fa style-palestra-battaglia.css con body.palestra.
function vestiPalestra(gym) {
    // sfondo come nelle partite tra due allenatori: il suo colore principale con il motivo che ha scelto (il resto della sua pagina, font e carta, resta)
    const pagina = (gym.aspetto && gym.aspetto.pagina && typeof gym.aspetto.pagina === 'object') ? gym.aspetto.pagina : {};
    const aspetto = { ...gym.aspetto, pagina: { ...pagina, sfondo: { ...((typeof pagina.sfondo === 'object' && pagina.sfondo) || {}), colore: 'giocatore' } } };
    const tema = self.Palestra.temaPalestra(aspetto, self.PaginaPubblica, self.Cosmetici);
    caricaFontPalestra(tema.font);
    const radice = document.documentElement;
    for (const [nome, valore] of Object.entries(tema.variabili)) radice.style.setProperty(nome, valore);
    radice.style.setProperty('--colore-p2', tema.colore);
    document.body.classList.add('palestra');
    document.body.classList.toggle('pal-scorre', tema.scorre);
    const effetto = $('pal-effetto');
    effetto.dataset.effettoPalco = tema.effettoPalco || '';
    effetto.hidden = !tema.effettoPalco;
    // a sinistra l'avatar del capopalestra (specchiato: gli avatar guardano verso sinistra), a destra il suo Pokémon compagno; ognuno centrato sotto la sua colonna
    const SP = self.SpritePkm;
    const decor = el('div', { class: 'vs-sfondo pal-decor', 'aria-hidden': 'true' });
    if (tema.avatar) decor.append(el('img', { class: 'vs-avatar pal-avatar', 'data-colonna': 'sx', src: tema.avatar, alt: '', draggable: 'false', 'data-aura': tema.aura ? tema.aura.id : null, style: tema.aura ? `--pal-aura:${tema.aura.colore}` : null, onerror: ev => ev.target.remove() }));
    const comp = gym.aspetto && gym.aspetto.compagno;
    if (comp && SP) decor.append(el('img', { class: 'vs-compagno', 'data-colonna': 'dx', src: SP.gif(comp.nome, comp.shiny), alt: '', draggable: 'false', 'data-pkm': comp.nome, onerror: ev => { if (!SP.ritenta(ev.target)) ev.target.remove(); } }));
    document.body.prepend(decor);
    const posiziona = () => {
        if (window.tavoloScivola) return;         // il tavolo sta scivolando (battle-vista.js): a fine corsa
        const colonne = ['lato-p1', 'lato-p2'].map(id => $(id)).filter(Boolean).map(e => e.getBoundingClientRect()).filter(r => r.width > 0).sort((x, y) => x.left - y.left);
        if (colonne.length < 2) return;
        for (const img of decor.querySelectorAll('[data-colonna]')) {
            const sx = img.dataset.colonna === 'sx';
            img.style.setProperty('--vs-x', `${Math.round(centroAvatar(sx ? colonne[0] : colonne[1], sx ? 'left' : 'right', img))}px`);
        }
    };
    posiziona();
    avatarScivolano();
    window.addEventListener('tavolo-adattato', posiziona);
    window.addEventListener('resize', posiziona);
    setInterval(posiziona, 700);
    // il compagno è in scala con l'avatar del capopalestra (altezza vera del Pokémon, allenatore alto 1,70 m: ScalaPkm.scena); chi vola sta un po' sollevato
    const avatarImg = decor.querySelector('.pal-avatar');
    let compImg = decor.querySelector('.vs-compagno');
    // ingrandito più del doppio della sua GIF resta nitido, come sulla pagina pubblica: pixel netti e, se si può, bordi lisci (SpriteNitido); il canvas prende il posto dell'immagine
    let nitidoInCorso = false, attesaIntro = 0;
    const nitido = () => {
        if (nitidoInCorso || !compImg || compImg.tagName !== 'IMG' || !self.SpriteNitido) return;
        // l'intro ricopia l'immagine del compagno e ne legge la posizione: finché c'è si aspetta (al massimo una ventina di volte)
        if (document.querySelector('.vi') && attesaIntro++ < 20) { setTimeout(nitido, 500); return; }
        nitidoInCorso = true;
        self.SpriteNitido.perIngrandimento(compImg).then(c => { if (c) compImg = c; }).catch(() => {}).then(() => { nitidoInCorso = false; });
    };
    const scala = () => (avatarImg && compImg && self.ScalaPkm) ? self.ScalaPkm.scena({ allenatore: avatarImg, pokemon: compImg, spazioPx: Math.round(window.innerHeight * 0.9) }).then(nitido).catch(() => {}) : Promise.resolve();
    scenaPalestra = scala();        // l'intro aspetta che il compagno abbia la sua misura (introVersus)
    for (const img of [avatarImg, compImg]) if (img) img.addEventListener('load', scala);
    setTimeout(scala, 1500);
    window.addEventListener('resize', scala);
    // il nome gigante dietro a tutto, come sulla sua pagina (solo contorno)
    if (tema.scritta) {
        const nome = String(gym.nome || '').toUpperCase();
        const scritta = el('div', { class: 'pal-scritta', 'aria-hidden': 'true' }, Array.from({ length: 7 }, (_, k) => el('div', { class: 'pal-scritta-riga', style: `--k:${k}`, testo: `${nome} ${nome} ${nome}` })));
        document.body.prepend(scritta);
    }
    return tema;
}

/**
 * x (px) del centro di un avatar dello sfondo: di norma sotto la sua colonna. Con la cronaca nascosta ai lati del tavolo non c'è altro: l'avatar va verso il margine della
 * finestra, a metà tra il margine e la console, ma senza mai tornare dentro la colonna né uscire più del 40% della sua larghezza.
 */
function centroAvatar(colonna, lato, img) {
    const centro = colonna.left + colonna.width / 2;
    const html = document.documentElement;
    const console_ = document.querySelector('.console');
    if (html.getAttribute('data-cronaca') !== 'nascosta' || html.getAttribute('data-modo') !== 'fit' || !console_) return centro;
    const r = console_.getBoundingClientRect(), W = html.clientWidth;
    const w = img ? img.getBoundingClientRect().width : 0;
    if (lato === 'left') return Math.min(centro, Math.max(r.left / 2, w * 0.4));
    return Math.max(centro, Math.min((r.right + W) / 2, W - w * 0.4));
}
/** Gli avatar scivolano (invece di scattare) quando il tavolo si sposta: la transizione parte dopo il primo posizionamento */
function avatarScivolano() { requestAnimationFrame(() => document.body.classList.add('vs-scivola')); }

/** Una metà dello sfondo "sfida": il colore principale dell'allenatore con il motivo della sua pagina, il suo nome gigante in contorno e (se ce l'ha) il suo avatar grande */
function creaLatoVersus(a, nome, classe) {
    // lo sfondo è il colore principale dell'allenatore con il motivo che ha scelto per la sua pagina (non il colore di sfondo della pagina)
    const t = self.Palestra.temaPalestra({ ...a, pagina: { sfondo: { ...((a.pagina && typeof a.pagina.sfondo === 'object' && a.pagina.sfondo) || {}), colore: 'giocatore' } } }, self.PaginaPubblica, self.Cosmetici);
    const box = el('div', { class: `vs-lato ${classe}` });
    for (const [k, v] of Object.entries(t.variabili)) box.style.setProperty(k, v);
    const testo = String(nome || a.nome || '').toUpperCase();
    const righe = Array.from({ length: 6 }, (_, k) => el('div', { class: 'vs-scritta-riga', style: `--k:${k}`, testo: `${testo} ${testo} ${testo}` }));
    box.append(el('div', { class: 'vs-scritta', 'aria-hidden': 'true' }, righe));
    // l'entrata comprata nello Shop (entrate-vs.js): la legge l'intro VS quando l'avatar arriva
    const entrata = self.Cosmetici ? self.Cosmetici.valido(a.effettoEntrata, 'entrata') : '';
    if (t.avatar) box.append(el('img', { class: 'vs-avatar', src: t.avatar, alt: '', draggable: 'false', 'data-aura': t.aura ? t.aura.id : null, style: t.aura ? `--pal-aura:${t.aura.colore}` : null, 'data-entrata': entrata || null, onerror: ev => ev.target.remove() }));
    return box;
}

// Partite tra due allenatori (ufficiali, amichevoli, prove dal sito): lo sfondo è la "carta di sfida" dei due. La pagina è divisa in diagonale: a sinistra lo sfondo della pagina pubblica
// del primo (colore, motivo, nome gigante) con il suo avatar grande, a destra lo stesso per il secondo (stile in style-versus.css).
async function vestiVersus(nomeP1, nomeP2, aspetto2 = null) {
    // l'intro "VS" (introVersus) aspetta che lo sfondo nuovo sia pronto: le sfide contro la CPU lo cambiano a ogni partita
    let costruito;
    versusInCorso++;
    versusPronto = Promise.all([versusPronto, new Promise(ok => { costruito = ok; })]);
    try {
        if (document.body.classList.contains('palestra') || !window.firebase || !self.Palestra) return;
        const db = firebase.database();
        const [a1, a2] = await Promise.all([caricaAspetto(db, nomeP1), aspetto2 ? Promise.resolve(aspetto2) : caricaAspetto(db, nomeP2)]);
        const sinistra = creaLatoVersus(a1, nomeP1, 'vs-sx'), destra = creaLatoVersus(a2, nomeP2, 'vs-dx');
        // chi gioca sta sempre a sinistra (come nelle colonne dei player): se è il secondo, i due lati si scambiano
        const fondo = el('div', { class: 'vs-sfondo', 'aria-hidden': 'true' }, ...(mioLato === 'p2' ? [destra, sinistra] : [sinistra, destra]), el('div', { class: 'vs-taglio' }));
        if (mioLato === 'p2') { sinistra.className = sinistra.className.replace('vs-sx', 'vs-dx'); destra.className = destra.className.replace('vs-dx', 'vs-sx'); }
        document.querySelector('.vs-sfondo')?.remove();
        document.body.prepend(fondo);
        document.body.classList.add('versus');
        // gli avatar stanno centrati sotto le colonne dei player (le griglie dei 6 Pokémon): così si vedono a ogni misura di schermo
        const posiziona = () => {
            if (window.tavoloScivola) return;         // il tavolo sta scivolando (battle-vista.js): a fine corsa
            for (const [classe, colonna] of [['vs-sx', 'left'], ['vs-dx', 'right']]) {
                const avatar = fondo.querySelector(`.${classe} .vs-avatar`);
                if (!avatar) continue;
                const colonne = ['lato-p1', 'lato-p2'].map(id => $(id)).filter(Boolean).map(e => e.getBoundingClientRect()).filter(r => r.width > 0);
                if (colonne.length < 2) continue;
                colonne.sort((x, y) => x.left - y.left);
                const r = colonna === 'left' ? colonne[0] : colonne[1];
                avatar.style.setProperty('--vs-x', `${Math.round(centroAvatar(r, colonna, avatar))}px`);
            }
        };
        posiziona();
        avatarScivolano();
        window.addEventListener('tavolo-adattato', posiziona);
        window.addEventListener('resize', posiziona);
        setInterval(posiziona, 700);       // il tavolo si rimisura da solo (battle-layout.js)
    } catch (e) {
        console.warn('Versus background not drawn', e);
    } finally {
        versusInCorso--;
        costruito();
    }
}

// -----------------------------------------------------
// Intro "VS" prima di ogni set (battle-intro.js)
// -----------------------------------------------------
// La schermata a due colori sale sopra a tutto, entrano gli avatar con i nomi, compare il VS con un tabellone (nelle stagioni match, set e punteggio; contro la
// CPU battaglia e serie; nelle amichevoli al meglio di più set, set e punteggio) e poi si apre sul simulatore.
// Non arriva dopo i caricamenti: li copre. Contro la CPU parte appena si sa chi gioca (anticipaIntroCpu), mentre si costruisce il team della CPU e si carica il resto, e si
// apre alla prima richiesta del simulatore. Nei match online parte quando i due si sono detti pronti (introSePronti), mentre il server prepara il set, e si apre quando il
// set è in scena (nuovoSet; avviaProssimaScena dopo una scelta del team). Nei set seguenti di una serie, dopo la pausa, parte e si apre da sola. Resta aperta al più
// qualche secondo oltre il tempo fisso (T.attesaMax) e si chiude subito se compare un errore sul campo (mostraMessaggioCampo).
// Chi arriva a set già iniziato (pagina ricaricata, spettatore che entra dopo) non la vede. Non c'è nell'app né in palestra.

// Nelle stagioni: i match già giocati dello showdown, per dire il punteggio (si legge una volta, in sottofondo)
function leggiMatchPrecedenti() {
    if (!online || online.amichevole || Number(online.info.match) <= 1 || online.matchPrecedenti !== undefined) return;
    online.matchPrecedenti = null;
    try {
        online.matchPrecedentiPronti = firebase.database().ref(`seasons/${online.info.stagione}/showdowns/${online.info.showdown}/matches`).once('value')
            .then(snap => { if (online) online.matchPrecedenti = snap.val() || {}; })
            .catch(errore => console.warn("Earlier matches' score not read", errore));      // l'intro del match lo aspetta (anticipaIntroOnline)
    } catch (errore) { console.warn("Earlier matches' score not read", errore); }
}

// Chi sta a sinistra, chi a destra e cosa scrive il tabellone; null se non c'è una partita di cui dire qualcosa (locale)
function contestoIntro(numeroSet) {
    if (!config) return null;
    const sx = mioLato === 'p2' ? 'p2' : 'p1', dx = sx === 'p1' ? 'p2' : 'p1';
    const nomi = { sx: nomeDi(sx), dx: nomeDi(dx) };
    if (cpu && cpu.palestra) {
        // niente sfidante: a sinistra il capopalestra, a destra il suo Pokémon compagno (che poi sta sullo sfondo al suo posto)
        const g = cpu.palestra;
        return {
            palestra: true, nomi: { sx: g.nome, dx: '' },       // il compagno non ha il tag del nome
            dati: { tipo: 'palestra', nome: g.nome, tappa: g.tappa + 1, tappe: self.Palestra.TAPPE, vantaggio: g.vantaggio && g.vantaggio.nome, formato: g.categoria }
        };
    }
    if (cpu) {
        const q = cpu.sessione || { v: 0, p: 0, n: 0 };
        return { nomi, dati: { tipo: 'cpu', battaglia: q.v + q.p + q.n + 1, serie: q } };
    }
    if (online) {
        const { s1, s2 } = punteggio(online.risultati);
        const per = { p1: s1, p2: s2 };
        const dati = { formato: online.info.categoria, set: numeroSet || 1, setTotali: online.info.bestOf, punti: { sx: per[sx], dx: per[dx] } };
        if (online.amichevole) return { nomi, dati: { tipo: 'amichevole', ...dati } };
        const sd = self.BattleIntro.punteggioShowdown(online.matchPrecedenti, online.info.match);
        return { nomi, dati: { tipo: 'ufficiale', ...dati, match: Number(online.info.match), matchTotali: MATCH_PER_SHOWDOWN, showdown: { sx: sd[sx], dx: sd[dx] } } };
    }
    return null;
}

/** Una tinta più scura di un colore "#rrggbb" (f = quanto: 0,4 = il 40% più scuro); se non è un colore così, lo stesso */
function scurisci(colore, f) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(colore || '').trim());
    if (!m) return colore;
    const n = parseInt(m[1], 16);
    return '#' + [16, 8, 0].map(sh => Math.round(((n >> sh) & 255) * (1 - f)).toString(16).padStart(2, '0')).join('');
}

/**
 * I lati dell'intro in palestra: a sinistra il capopalestra (specchiato come sullo sfondo vero), a destra il suo compagno, nessuno sfidante. Le due metà sono costruite come
 * quelle dello sfondo "sfida" (la seconda in una tinta più scura della prima) in un contenitore nascosto, che l'intro copia; gli avatar sono quelli veri dello sfondo della
 * palestra, dove poi atterrano. Ritorna { sfondo, lati, pulisci } o null se manca qualcosa.
 */
function latiPalestra() {
    const g = cpu && cpu.palestra, decor = document.querySelector('.vs-sfondo.pal-decor');
    if (!g || !g.aspetto || !decor || !self.Palestra) return null;
    const avatar = decor.querySelector('.pal-avatar'), compagno = decor.querySelector('.vs-compagno');
    const comp = g.aspetto.compagno;
    const base = { ...g.aspetto, nome: g.nome, avatar: '' };
    const sx = creaLatoVersus(base, g.nome, 'vs-sx');
    const dx = creaLatoVersus({ ...base, colore: scurisci(base.colore, 0.4) }, comp && comp.nome ? comp.nome : (config && config.p1 ? config.p1.nome : ''), 'vs-dx');
    const contenitore = el('div', { class: 'vs-sfondo vi-prova', 'aria-hidden': 'true', style: 'visibility: hidden' }, sx, dx);
    document.body.append(contenitore);
    return { sfondo: decor, lati: [{ reale: sx, avatar, specchia: true }, { reale: dx, avatar: compagno, specchia: false }], pulisci: () => contenitore.remove() };
}

/**
 * Fa partire l'intro. Con `attendi` resta aperta finché la partita non è pronta (introPronta): così copre i caricamenti invece di arrivare dopo. `contesto` (nomi e dati
 * del tabellone) serve quando la pagina non ha ancora config e cpu (la partenza anticipata contro la CPU).
 */
function introVersus(numeroSet, { attendi = false, contesto = null } = {}) {
    try {
        if (!self.BattleIntro || (!config && !contesto) || inApp()) { togliCopertura(); return; }
        let pronta = null;
        const attesa = attendi ? new Promise(ok => { pronta = ok; }) : null;
        if (attendi) introSet = { pronta };
        const parti = () => {
            try {
                const c = contesto || contestoIntro(numeroSet);
                if (!c) { togliCopertura(); if (pronta) pronta(); return; }
                const avvia = () => {
                    // palestra: le due metà sono il capopalestra e il suo compagno, e atterrano sullo sfondo della palestra
                    const g = c.palestra ? latiPalestra() : null;
                    if (c.palestra && !g) { togliCopertura(); if (pronta) pronta(); return; }
                    const extra = g ? { sfondo: g.sfondo, lati: g.lati } : {};
                    self.BattleIntro.riproduci({ win: window, nomi: c.nomi, testi: self.BattleIntro.testiIntro(c.dati), attesa, stato: ultimoProgresso, ...extra })
                        .then(partita => { if (!partita) togliCopertura(); })
                        .catch(errore => { togliCopertura(); console.warn('Versus intro failed', errore); })
                        .then(() => { if (g) g.pulisci(); });
                };
                if (c.palestra) Promise.race([scenaPalestra, new Promise(ok => setTimeout(ok, 3500))]).then(avvia);
                else avvia();
            } catch (errore) {
                console.warn('Versus intro skipped', errore);
                togliCopertura();
                if (pronta) pronta();
            }
        };
        if (versusInCorso) Promise.race([versusPronto, new Promise(ok => setTimeout(ok, 2500))]).then(parti);
        else parti();
    } catch (errore) { console.warn('Versus intro skipped', errore); }
}

/** La copertura scura di prima dell'intro (battle.html): si toglie quando l'intro è partita, o se non ci sarà */
// Rivincita o "un altro team": la copertura scura torna subito, prima che la partita nuova si prepari (poi la sostituisce l'intro, o la toglie avviaBattaglia se l'intro non c'è)
function copriSubito() {
    try { if (self.BattleIntro && self.BattleIntro.mettiCopertura && !inApp()) self.BattleIntro.mettiCopertura(window); } catch (e) { /* senza copertura si vede il simulatore, come prima */ }
}

function togliCopertura() {
    try { if (self.BattleIntro) self.BattleIntro.togliCopertura(window); else document.documentElement.classList.remove('vs-copre'); } catch (e) { /* niente copertura */ }
}

/** La partita è pronta: l'intro che aspettava può aprirsi (non prima del suo tempo fisso). Senza intro in attesa non fa niente. */
function introPronta() {
    clearTimeout(timerProntaCpu);
    timerProntaCpu = null;
    const i = introSet;
    introSet = null;
    if (i) i.pronta();
}

/** Un messaggio sul campo (un errore) va letto: l'intro in attesa si chiude subito */
function introAbbandona() {
    togliCopertura();
    introGenerazione++;
    clearTimeout(timerProntaCpu);
    timerProntaCpu = null;
    introSet = null;
    if (self.__introVs) self.__introVs.termina(true);
}

/**
 * Nei match online (stagioni e amichevoli) l'intro è la prima cosa: parte appena si sa chi gioca (dopo apriPartita), prima della lobby e della scelta del team, e copre il
 * caricamento (anticipaIntroOnline); si apre sulla lobby appena la pagina ha il suo stato (aggiornaFase la prima volta). I set dopo il primo la rifanno: quando i due si sono
 * detti pronti tra un set e l'altro (amichevoli con team cambiabili, qui sotto: introSePronti, e si apre quando il set è in scena, in avviaProssimaScena) o dopo la pausa
 * (stagioni e amichevoli a team fissi: avviaProssimaScena). Il server pubblica set, log e richieste insieme, dopo aver segnato lo stato "in corso".
 */
async function anticipaIntroOnline() {
    const mia = online, generazione = introGenerazione;
    try {
        if (!self.BattleIntro || inApp() || !mia || mia.giaSalvato) return togliCopertura();
        const stato = (await firebase.database().ref(`partite/${mia.id}/stato`).once('value')).val();
        if (stato && stato !== 'lobby') return togliCopertura();         // il set è già iniziato (o la partita è finita): niente intro
        // nelle stagioni dice anche il punteggio dei match di prima (si legge in sottofondo): al massimo un attimo
        if (mia.matchPrecedentiPronti) await Promise.race([mia.matchPrecedentiPronti, new Promise(ok => setTimeout(ok, 1500))]);
        if (generazione !== introGenerazione || online !== mia) return;      // nel frattempo è comparso un errore
        introVersus(1, { attendi: true });
        if (mia.paginaPronta) introPronta();                             // la pagina era già pronta: si apre al tempo fisso
    } catch (errore) {
        console.warn('Versus intro not started', errore);
        togliCopertura();
    }
}

/** Tra un set e l'altro (amichevoli con team cambiabili) l'intro parte quando i due si sono detti pronti, mentre il server prepara il set: li copre e si apre al set in scena */
function introSePronti() {
    if (!online || introSet || online.giaSalvato) return;
    const { p1, p2 } = online.pronti || {};
    if (!p1 || !p2) return;
    if (online.stato === 'tra_set' && online.amichevole) introVersus(Object.keys(online.risultati || {}).length + 1, { attendi: true });
}

/** L'insegna in alto nel simulatore, in palestra: chi la tiene (faccia, aura, nome con il suo font e il suo effetto), la tappa e il vantaggio, sempre in vista */
function vociInsegnaPalestra() {
    const g = cpu.palestra, t = g.tema, v = g.vantaggio;
    const nome = String(g.nome || '').toUpperCase();
    const faccia = t && t.avatar ? el('img', {
        class: 'pal-ins-faccia', src: t.avatar, alt: '', draggable: 'false',
        style: t.aura ? `--pal-aura:${t.aura.colore}` : null, 'data-aura': t.aura ? t.aura.id : null,
        onerror: ev => ev.target.remove()
    }) : null;
    const insegna = el('span', { class: 'ins-palestra', title: `${g.nome}'s gym` },
        faccia,
        el('span', { class: 'pal-ins-testi' },
            el('span', { class: 'pal-ins-piccolo', testo: 'GYM LEADER' }),
            el('span', { class: 'pal-ins-nome', testo: nome, 'data-effetto-nome': t && t.effettoNome, 'data-testo': t && t.effettoNome ? nome : null })));
    const tappa = el('span', { class: 'ins-formato', testo: config.etichetta, title: config.etichetta });
    const vantaggio = v ? el('button', {
        type: 'button', class: 'ins-vantaggio', title: self.Palestra.testoAnnuncio(v, g.generazione), 'aria-label': `Gym advantage: ${v.nome}. Tap for details`,
        onclick: () => mostraAnnuncioPalestra(false)
    }, el('span', { class: 'ins-vantaggio-icona', 'aria-hidden': 'true', testo: v.icona }), el('span', { class: 'ins-vantaggio-testi' }, el('small', { testo: 'Gym advantage' }), el('b', { testo: v.nome }))) : null;
    return [insegna, tappa, vantaggio];
}

/**
 * Il cartello sul campo che dice quale vantaggio ha la palestra. Intero (con "Got it!") quando si entra; breve (si spegne da solo) quando la partita parte e l'effetto
 * entra davvero in gioco. Il vantaggio si riprende a ogni momento dal tasto nell'insegna.
 */
function mostraAnnuncioPalestra(breve) {
    const g = cpu && cpu.palestra, v = g && g.vantaggio;
    if (!v) return;
    clearTimeout(g.timerAnnuncio);
    const box = $('pal-annuncio');
    box.className = `pal-annuncio${breve ? ' breve' : ''}`;
    box.replaceChildren(
        el('div', { class: 'pal-annuncio-nastro', testo: breve ? 'Gym advantage in play!' : `${g.nome}'s gym has an edge` }),
        el('div', { class: 'pal-annuncio-icona', 'aria-hidden': 'true', testo: v.icona }),
        el('h3', { class: 'pal-annuncio-nome', testo: v.nome }),
        el('p', { class: 'pal-annuncio-testo', testo: self.Palestra.testoAnnuncio(v, g.generazione) }),
        breve ? null : el('button', { type: 'button', class: 'btn primario', onclick: nascondiAnnuncioPalestra }, 'Got it!'));
    box.hidden = false;
    if (breve) g.timerAnnuncio = setTimeout(nascondiAnnuncioPalestra, 4500);
}
function nascondiAnnuncioPalestra() {
    if (cpu && cpu.palestra) clearTimeout(cpu.palestra.timerAnnuncio);
    $('pal-annuncio').hidden = true;
}

/**
 * Dice al server come va la tappa (Function palestraSfida, functions/palestra-sfide.js): all'inizio ('inizia') e alla fine ('fine', vinta o no). Lui scrive le statistiche della palestra
 * (quanti tentativi, quante volte ha tenuto, quante è stata espugnata) e dà il premio in monete a chi la espugna (una volta a settimana). Non blocca e non rompe mai niente: se la chiamata
 * non riesce la sfida va avanti lo stesso (quella di "fine" si ritenta una volta). Ritorna la risposta del server, o null.
 */
async function riferisciPalestra(azione, vinta) {
    const g = cpu && cpu.palestra;
    if (!g || !window.firebase || !firebase.functions) return null;
    const dati = { azione, gym: g.id, tappa: g.tappa };
    if (azione === 'fine') dati.vinta = !!vinta;
    const chiama = () => firebase.app().functions('europe-west1').httpsCallable('palestraSfida')(dati).then(r => (r && r.data) || null);
    try {
        return await chiama();
    } catch (e) {
        if (azione !== 'fine') return null;
        await new Promise(ok => setTimeout(ok, 2500));
        try { return await chiama(); } catch (e2) { console.warn('Gym result not recorded', e2); return null; }
    }
}

/** La riga del premio nel cartello di fine palestra: le monete prese, o perché stavolta niente */
function mostraPremioPalestra(esito) {
    const riga = $('premio-vittoria');
    if (!riga || !esito || !esito.ok || esito.esito !== 'espugnata') return;
    if (esito.premio > 0) riga.textContent = `🪙 +${esito.premio} coins for conquering the gym! The coins for this gym are up for grabs again on Monday.`;
    else if (esito.motivoPremio === 'already') riga.textContent = '🪙 You already collected the coins for this gym this week: they are back on Monday.';
    else if (esito.motivoPremio === 'unverified') riga.textContent = "🪙 No coins this time: they're paid when you clear all 3 stages in one run, starting from stage 1.";
    else return;
    riga.classList.toggle('esito-premio-preso', esito.premio > 0);
    riga.hidden = false;
}

/** Alla fine di una tappa: si salvano i progressi e si propone cosa fare (la tappa dopo, o ricominciare) */
function mostraFinePalestra(vincitore) {
    const P = self.Palestra, g = cpu.palestra;
    nascondiAnnuncioPalestra();
    const vinto = !!vincitore && vincitore === config.p1.nome;
    riferisciPalestra('fine', vinto).then(mostraPremioPalestra);
    const chiave = P.chiaveSfida(config.p1.id, g.id);
    let sfida = P.leggiSfida(localStorage, chiave) || P.nuovaSfida([cpu.chiaveTeam]);
    const alla = (testo, href, primario) => el('a', { class: `btn ${primario ? 'primario' : 'secondario'}`, href }, testo);
    const paginaPalestra = `palestra.html?player=${encodeURIComponent(g.id)}`;
    const capo = String(g.nome || 'The gym leader');
    if (vinto) {
        sfida = { ...sfida, vinte: Math.max(sfida.vinte, g.tappa + 1) };
        P.salvaSfida(localStorage, chiave, sfida);
        if (P.finita(sfida)) return mostraEsito('🏆 Gym conquered!', { sotto: `${capo} bows to the new champion: all ${P.TAPPE} stages beaten. What a run!`, azioni: [alla('Back to the gym', paginaPalestra, true)] });
        const prossima = g.tappa + 1;
        const squadra = sfida.squadre[prossima];
        const mancano = P.TAPPE - sfida.vinte;
        return mostraEsito(`Stage ${g.tappa + 1} cleared!`, {
            sotto: mancano === 1 ? `One more stage and ${capo}'s gym is yours. Don't blink!` : `${capo} is sweating already: ${mancano} stages to go. Keep the streak alive!`,
            azioni: [squadra ? alla(`On to stage ${prossima + 1} →`, `battle.html?cpu=1&palestra=${encodeURIComponent(g.id)}&tappa=${prossima}&team=${encodeURIComponent(squadra)}`, true) : null, alla('Back to the gym', paginaPalestra, !squadra)].filter(Boolean)
        });
    }
    sfida = P.azzera(sfida);
    P.salvaSfida(localStorage, chiave, sfida);
    const ripartenza = sfida.squadre[0] ? `battle.html?cpu=1&palestra=${encodeURIComponent(g.id)}&tappa=0&team=${encodeURIComponent(sfida.squadre[0])}` : paginaPalestra;
    mostraEsito(vincitore ? `${capo} holds the gym!` : 'A draw? Not good enough!', {
        sotto: vincitore
            ? 'Ouch, that one hurt. The gym gates slam shut: the challenge starts over from stage 1. Shake it off, tweak your plan and come back stronger!'
            : "Nobody wins a draw in this gym: the gates slam shut and the challenge starts over from stage 1. Go again!",
        azioni: [alla('Try again · stage 1', ripartenza, true), alla('Back to the gym', paginaPalestra, false)]
    });
}

// -----------------------------------------------------
// Allenamento della CPU di una palestra (cpu-copione.js)
// -----------------------------------------------------
// Dalla pagina di modifica della palestra (palestra.html?edit=1): una partita contro un team della CPU, come una prova dal Box. La CPU guarda come giochi il team di quella tappa (chi
// porti, chi mandi in campo per primo, le mosse, quando ti pari o cambi) e a fine lezione lo annota nel copione di quel team (players/<tu>/palestraAllenamento/<team>), che userà
// difendendo la palestra. Una lezione dura quanto vuoi: da TURNI_LEZIONE_PIENA turni vale per intera, una più corta in proporzione; si chiude da sola alla fine della partita, con
// "End lesson" o uscendo con "← Gym". Con OBIETTIVO_LEZIONI lezioni piene, e tutti i Pokémon del team visti giocare, la CPU è allenata. La CPU che si affronta è quella normale: niente
// memoria della serie (giocheresti contro chi ti studia, e non sarebbe il tuo modo di giocare) e niente punti.
async function preparaAllenamento(chiaveTeam, numeroTappa) {
    $('opzione-bot').hidden = true;
    const ritorno = $('link-hub');
    ritorno.href = 'palestra.html?edit=1';
    ritorno.textContent = '← Gym';
    mostraProgresso('Loading your team…');

    let dati, primo, riferimento, copione;
    try {
        if (!window.firebase) throw new Error('Firebase did not load: check the scripts in battle.html.');
        await new Promise(ok => { const stop = firebase.auth().onAuthStateChanged(() => { stop(); ok(); }); });
        const utente = firebase.auth().currentUser;
        if (!utente) throw new Error('Log in on the site to train your gym.');
        if (!chiaveTeam) throw new Error('No team selected: open this page from your gym.');
        anticipaIntroCpu(leggiNomeUtente(utente));      // l'intro parte subito e copre il resto del caricamento
        const db = firebase.database();
        dati = await caricaPerProva(db, utente, chiaveTeam);
        // il team deve essere quello di una tappa della palestra salvata: il copione si tiene per team, e serve a quella palestra
        const tappa = self.Palestra.tappeDi((await db.ref(`players/${dati.id}/info/palestra`).once('value')).val())[numeroTappa];
        if (!tappa || tappa.team !== chiaveTeam) throw new Error('That team is not in your gym: save the gym first.');
        riferimento = db.ref(`players/${dati.id}/palestraAllenamento/${chiaveTeam}`);
        copione = self.CpuCopione.normalizza((await riferimento.once('value')).val());
        if (!DexSim.formats.get(dati.formato).exists) {
            throw new Error(`The simulator format "${dati.formato}" doesn't exist. Fix the formatoSimulatore field of the ${dati.categoria} ruleset.`);
        }
        if (dati.problemi.length) throw new Error(`This team can't be used in ${dati.categoria}: ${dati.problemi.join('; ')}`);
        mostraProgresso(`Building a CPU team for ${dati.categoria}…`);
        primo = await nuovoTeamCpu(dati.regolamento, { iniziali: dati.iniziali, db: dbPerLaMeta() });
        if (!primo.team) {
            throw new Error(`The CPU couldn't build a team for ${dati.categoria}${primo.avvisi.length ? ' (' + primo.avvisi[0] + ')' : ''}.`);
        }
    } catch (errore) {
        console.error(errore);
        return mostraMessaggioCampo(`Couldn't start the training: ${errore.message}`);
    }

    scaldaGif(primo.team); scaldaGif(dati.team && dati.team.testo);
    document.body.classList.add('prova-cpu');
    cpu = {
        cerebro: null, team: primo.team, giocatore: dati, errori: 0, rqid: null,
        chiaveTeam, modificabile: false, avviso: '', problemi: [], ultimoVincitore: null, generando: false,
        conMemoria: false, memoria: null,
        allenamento: { tappa: numeroTappa, riferimento, copione, specieTeam: setDaTeam(dati.team.testo).map(x => x.species), portati: null, esito: null, salvando: null }
    };
    config = {
        formato: dati.formato,
        etichetta: `Training · Stage ${numeroTappa + 1} · ${dati.categoria}`,
        p1: { nome: dati.nome, id: dati.id, team: dati.team.testo, nomeTeam: dati.team.nome, avatar: dati.avatar },
        p2: { nome: 'CPU', team: '', nomeTeam: '' }
    };
    if (dati.colore) document.documentElement.style.setProperty('--colore-p1', dati.colore);
    impostaPannelli();
    collegaUscitaAllenamento();
    iniziaContro(cpu.team);
}

const nomeSpecieDex = id => { const s = DexSim.species.get(id); return s && s.exists ? s.name : id; };
const nomeMossaDex = id => { const m = DexSim.moves.get(id); return m && m.exists ? m.name : id; };

/** La lezione di questa battaglia, fin qui (o null se è troppo presto per imparare qualcosa): quello che la CPU ha visto, chi hai portato e contro chi */
function lezioneAllenamento() {
    const a = cpu && cpu.allenamento, c = cpu && cpu.cerebro;
    if (!a || !c || !c.memoriaDellaPartita || !self.CpuCopione) return null;
    try {
        const vista = c.memoriaDellaPartita();
        return vista ? self.CpuCopione.lezione({ vista, avversari: (cpu.team && cpu.team.specie) || [], portati: a.portati || [], turni: c.turno, aperti: c.tipo === 'doubles' ? 2 : 1 }) : null;
    } catch (errore) {
        console.warn("The CPU couldn't read this lesson", errore);
        return null;
    }
}

/** Com'è allenata la CPU con questo team: prima di questa battaglia e adesso (con la lezione in corso, che si vede salire turno dopo turno) */
function progressoAllenamento() {
    const a = cpu.allenamento, P = self.CpuCopione;
    const prima = P.progresso(a.copione, a.specieTeam);
    if (a.esito) return { prima: a.esito.prima, ora: a.esito.dopo, lez: null };
    const lez = lezioneAllenamento();
    return { prima, ora: lez ? P.progresso(P.fondi(a.copione, lez), a.specieTeam) : prima, lez };
}

/** Un nodo con la barra dell'allenamento della CPU (si anima da `prima` a `dopo`): il livello, le lezioni fatte e quante ne servono */
function barraAllenamento(prima, dopo) {
    const livelli = { nuova: 'Not trained yet', impara: 'Learning', quasi: 'Almost there', pronta: 'Ready to defend!' };
    const lezioni = String(Math.round(dopo.lezioni * 10) / 10);
    return el('div', { class: 'all-progresso', 'data-livello': dopo.livello },
        el('div', { class: 'all-barra', role: 'img', 'aria-label': `CPU training ${dopo.percento}%`, style: `--da:${prima.percento}%; --a:${dopo.percento}%` },
            el('span', { class: 'all-riempi' })),
        el('div', { class: 'all-cifre' },
            el('b', { class: 'all-percento', testo: `${dopo.percento}%` }),
            el('span', { class: 'all-livello', testo: livelli[dopo.livello] || '' }),
            el('span', { class: 'all-lezioni', testo: `${lezioni} / ${dopo.obiettivo} lessons` })));
}

/** L'insegna in alto nel simulatore, in allenamento: la tappa, quanto è allenata la CPU (sale mentre giochi) e a che punto è la lezione */
function vociInsegnaAllenamento() {
    const P = self.CpuCopione, { ora, lez } = progressoAllenamento();
    const turno = cpu.cerebro ? Math.max(0, cpu.cerebro.turno || 0) : 0;
    const piena = turno >= P.TURNI_LEZIONE_PIENA;
    const etichetta = el('span', { class: 'ins-formato ins-all-titolo', testo: config.etichetta, title: config.etichetta });
    const barra = el('span', {
        class: 'ins-allenamento', role: 'img', 'data-livello': ora.livello, style: `--p:${ora.percento}%`,
        title: `The CPU is ${ora.percento}% trained on this team (${Math.round(ora.lezioni * 10) / 10} of ${ora.obiettivo} lessons). It learns while you play.`, 'aria-label': `CPU training ${ora.percento}%`
    }, el('span', { class: 'ins-all-barra', 'aria-hidden': 'true' }, el('span', { class: 'ins-all-riempi' })), el('span', { class: 'ins-all-testo' }, 'CPU ', el('b', { testo: `${ora.percento}%` })));
    const lezione = el('span', { class: `ins-match ins-lezione${piena ? ' piena' : ''}`, title: `A lesson counts in full after ${P.TURNI_LEZIONE_PIENA} turns; a shorter one counts in proportion.` },
        'Lesson ', el('b', { testo: piena ? '✔' : `${turno}/${P.TURNI_LEZIONE_PIENA}` }));
    const fine = lez && !finita ? el('button', { type: 'button', class: 'ins-lezione-fine', title: 'Stop here: the CPU keeps what it has seen so far', onclick: finisciLezione }, 'End lesson') : null;
    return [etichetta, barra, lezione, fine];
}

/**
 * Chiude la lezione: quello che la CPU ha visto entra nel copione del team (una volta sola per battaglia). Il copione si fonde dentro una transazione, quindi
 * due schede aperte non si pestano i piedi. Ritorna { stato: 'salvata' | 'corta' | 'errore', lezione, prima, dopo }; non lancia mai.
 */
function salvaLezione() {
    const a = cpu && cpu.allenamento;
    if (!a) return Promise.resolve(null);
    if (a.esito && a.esito.stato !== 'errore') return Promise.resolve(a.esito);
    if (a.salvando) return a.salvando;
    const P = self.CpuCopione;
    const prima = P.progresso(a.copione, a.specieTeam);
    const lezione = a.pendente || lezioneAllenamento();
    if (!lezione) { a.esito = { stato: 'corta', lezione: null, prima, dopo: prima }; return Promise.resolve(a.esito); }
    a.pendente = lezione;
    a.salvando = (async () => {
        try {
            const r = await a.riferimento.transaction(attuale => P.fondi(attuale, lezione));
            const nuovo = P.normalizza(r && r.snapshot && r.snapshot.val());
            if (!r || !r.committed || !nuovo) throw new Error('the lesson was not written');
            a.copione = nuovo;
            a.esito = { stato: 'salvata', lezione, prima, dopo: P.progresso(nuovo, a.specieTeam) };
            a.pendente = null;
        } catch (errore) {
            console.warn("Couldn't save the lesson", errore);
            a.esito = { stato: 'errore', lezione, prima, dopo: prima, messaggio: String((errore && errore.message) || errore) };
        }
        a.salvando = null;
        return a.esito;
    })();
    return a.salvando;
}

/** "End lesson": si smette qui (la CPU tiene quello che ha visto fin qui) e si passa al cartello di fine */
function finisciLezione() {
    if (!cpu || !cpu.allenamento || finita) return;
    cpu.allenamento.anticipata = true;
    finita = true;
    ridisegnaComandi();
    mostraFineCpu(null);
}

/** Uscendo con "← Gym" a lezione in corso si salva prima quello che la CPU ha visto (se c'è abbastanza da imparare) */
function collegaUscitaAllenamento() {
    const link = $('link-hub');
    // nell'app uscire a metà partita chiede conferma (app-battaglia.js): si salva anche lì, e il testo dice che la CPU tiene quello che ha visto
    window.__primaDiUscire = () => (cpu && cpu.allenamento && (!cpu.allenamento.esito || cpu.allenamento.esito.stato === 'errore') && (lezioneAllenamento() || cpu.allenamento.pendente))
        ? Promise.race([salvaLezione(), new Promise(ok => setTimeout(ok, 4000))]) : null;
    window.__notaUscita = 'The CPU keeps what it has seen so far.';
    link.addEventListener('click', async ev => {
        const a = cpu && cpu.allenamento;
        if (!a || ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || a.uscendo) return;
        if (a.esito && a.esito.stato !== 'errore') return;       // già salvata: si esce subito
        if (!lezioneAllenamento() && !a.pendente) return;         // niente da salvare
        ev.preventDefault();
        a.uscendo = true;
        link.textContent = 'Saving the lesson…';
        await Promise.race([salvaLezione(), new Promise(ok => setTimeout(ok, 4000))]);
        location.href = link.href;
    });
}

/** Le righe di "cosa ha notato la CPU" in questa lezione: chi hai mandato in campo per primo e le mosse che usi di più con ogni Pokémon */
function cosaHaImparato(lezione) {
    const r = self.CpuCopione.riassuntoLezione(lezione);
    const righe = [];
    if (r.aperture.length) righe.push(['Leads', r.aperture.map(nomeSpecieDex).join(' + ')]);
    for (const x of r.mosse.slice(0, 3)) righe.push([nomeSpecieDex(x.specie), x.mosse.map(m => nomeMossaDex(m.mossa) + (m.primoTurno ? ' (opens)' : '')).join(', ')]);
    return righe;
}

/** I pulsanti dopo una lezione: un'altra battaglia di allenamento, o ritorno alla palestra */
function azioniAllenamento() {
    const azioni = [];
    if (!cpu.problemi.length) {
        azioni.push(el('button', { type: 'button', class: 'btn primario', onclick: ev => { ev.currentTarget.disabled = true; altroTeamCpu(); } }, 'Another training battle'));
    }
    azioni.push(el('a', { class: 'btn secondario', href: 'palestra.html?edit=1' }, 'Back to my gym'));
    return azioni;
}

/** Il cartello di fine lezione: com'è andata la partita, cosa ha imparato la CPU e a che punto è l'allenamento */
async function mostraFineAllenamento(vincitore) {
    const a = cpu.allenamento;
    if (!a.esito || a.esito.stato === 'errore') mostraEsito('Saving the lesson…', { sotto: 'The CPU is writing down how you played.' });
    const esito = await salvaLezione();
    if (!cpu || cpu.allenamento !== a) return;
    const P = self.CpuCopione;
    const vinto = !!vincitore && vincitore === config.p1.nome;
    const partita = vincitore ? (vinto ? 'You won' : 'The CPU won') : a.anticipata ? 'Lesson ended early' : "It's a tie";
    const nota = cpu.avviso ? ` ${cpu.avviso}` : '';
    const lez = esito && esito.lezione;
    const dopo = (esito && esito.dopo) || P.progresso(a.copione, a.specieTeam);
    const prima = (esito && esito.prima) || dopo;
    let titolo, sotto;
    if (!esito || esito.stato === 'corta') {
        titolo = 'Too short to learn from';
        sotto = `Play at least ${P.MIN_TURNI} turns and make a few choices: that's what the CPU studies.${nota}`;
    } else if (esito.stato === 'errore') {
        titolo = "Couldn't save the lesson";
        sotto = `Check your connection and try again. (${esito.messaggio})${nota}`;
    } else {
        titolo = lez.peso >= 1 ? 'Lesson learned!' : 'Lesson saved';
        sotto = `${partita} · ${lez.turni} turns${lez.peso >= 1 ? '' : `: it counts as ${Math.round(lez.peso * 100)}% of a lesson (a full one is ${P.TURNI_LEZIONE_PIENA} turns)`}.${nota}`;
    }
    const corpo = el('div', { class: 'all-corpo' }, barraAllenamento(prima, dopo));
    if (esito && esito.stato === 'salvata') {
        const righe = cosaHaImparato(lez);
        if (righe.length) corpo.append(el('div', { class: 'all-nota' }, el('h3', { testo: 'What the CPU noticed' }), el('ul', {}, ...righe.map(([chi, cosa]) => el('li', {}, el('b', { testo: chi }), ' ', cosa)))));
    }
    if (dopo.livello === 'pronta') corpo.append(el('p', { class: 'all-pronta', testo: 'The CPU is ready to defend this team. More lessons keep it sharp!' }));
    else if (dopo.mancano.length && dopo.lezioni > 0) corpo.append(el('p', { class: 'all-mancano' }, 'Not seen yet: ', el('b', { testo: dopo.mancano.join(', ') }), '. Bring them next battle so the CPU learns them too.'));
    const azioni = azioniAllenamento();
    if (esito && esito.stato === 'errore') azioni.unshift(el('button', { type: 'button', class: 'btn primario', onclick: () => mostraFineAllenamento(vincitore) }, 'Try again'));
    mostraEsito(titolo, { sotto, corpo, azioni });
    disegnaInfo();
    ridisegnaComandi();      // sui telefoni i pulsanti stanno anche nel pannello sotto lo schermo
}

// -----------------------------------------------------
// Avvio di una battaglia (un set)
// -----------------------------------------------------
function avviaBattaglia() {
    impostaNomeGiocatore('p1', config.p1.nome);
    impostaNomeGiocatore('p2', config.p2.nome);
    nascondiMessaggio();
    nuovoSet();
    disegnaInfo();
    if (cpu && cpu.fanta && cpu.fanta.introFatta) {
        cpu.fanta.introFatta = false;       // fantapokémon: l'intro c'è stata prima della lobby, la battaglia parte subito dopo "Ready"
    } else if (cpu) {
        // ogni battaglia contro la CPU (e ogni tappa di una palestra) comincia con l'intro: numero della battaglia e serie. La prima di una pagina è già partita (anticipaIntroCpu).
        // Si apre alla prima richiesta del simulatore (collegaEventi) o, se tarda, dopo 5 s.
        if (!introSet) introVersus(undefined, { attendi: true });
        clearTimeout(timerProntaCpu);
        timerProntaCpu = setTimeout(introPronta, 5000);
        if (!introSet) togliCopertura();        // l'intro non c'è (app, palestra...): si vede la partita
    }
    // il cervello conosce la strategia del team che sta giocando (non si vede da nessuna parte: il team si chiama "Team N")
    // ...e quali meccaniche di generazione ammette il formato (Dynamax, Mosse Z, Mega, Teracristal): se è spento, la CPU non ci pensa nemmeno
    if (cpu) {
        if (cpu.allenamento) Object.assign(cpu.allenamento, { portati: null, esito: null, salvando: null, pendente: null, anticipata: false });      // l'allenamento riparte da capo a ogni battaglia: una lezione per partita
        studiaGiocatore(config.p1 && config.p1.id);
        ricordaLaPartita();      // la partita di prima (se è stata giocata) entra nella memoria della serie
        cpu.cerebro = nuovoCervello('p2', { piano: cpu.team && cpu.team.piano, meccaniche: meccanicheDelFormato(cpu.giocatore && cpu.giocatore.regolamento), avversario: stileCpu.profilo || true, memoria: cpu.conMemoria ? cpu.memoria : null, copione: cpu.palestra ? cpu.palestra.copione : null, personalita: personalitaDellaPartita() });      // la palestra gioca come il suo capo l'ha allenata (caricaTappaPalestra)
        cpu.errori = 0; cpu.rqid = null;
    }
    battaglia = new BattagliaLocale({ formato: config.formato, p1: config.p1, p2: config.p2, vantaggio: cpu && cpu.palestra && cpu.palestra.vantaggio ? { id: cpu.palestra.vantaggio.id, lato: 'p2', nome: cpu.palestra.nome } : null, campoFisso: campiFissiDelFormato() });
    collegaEventi(battaglia);
    battaglia.avvia();
    if (cpu && cpu.palestra) {
        mostraAnnuncioPalestra(false);      // chi sfida deve accorgersi del vantaggio prima di scegliere i lead
        riferisciPalestra('inizia');        // il server sa che la tappa è partita (statistiche della palestra e premio in monete)
    }
}

/**
 * Lo stile (cpu-personalita.js) con cui la CPU gioca questa partita. Nella palestra è quello scelto dal capopalestra (o quello che la CPU gli suggerisce dal suo allenamento: team-sito.js);
 * altrove è quello per cui è stato composto il team della CPU (pescato a sorte quando il team è nato); nei Random, dove i team li fa Showdown, si pesca a sorte a ogni partita (di più
 * gli stili che si adattano ai Pokémon che ha avuto).
 */
function personalitaDellaPartita() {
    const P = self.CpuPersonalita;
    if (!P || !cpu) return null;
    if (cpu.palestra) return P.esiste(cpu.palestra.personalita) ? cpu.palestra.personalita : null;
    if (cpu.team && P.esiste(cpu.team.personalita)) return cpu.team.personalita;
    if (cpu.random) {
        const sets = (Array.isArray(config.p2.team) ? config.p2.team : []).map(x => ({ mosse: Array.isArray(x.moves) ? x.moves : [] }));
        return pescaPersonalita(null, undefined, P.pesiDaAffinita(P.affinita(sets, { doppio: /double/i.test(cpu.random.id) })));
    }
    return pescaPersonalita(null);
}

// Nuovo set: la logica riparte subito, il campo solo quando il set
// precedente ha finito di animarsi (così si vede come è andato a finire)
function nuovoSet(numero) {
    stato = new StatoCampo();
    pannelli = { p1: nuovoPannello(), p2: nuovoPannello() };
    finita = false;
    if (!PS) return;

    const recupera = !!numero && setVisti++ === 0;
    if (numero && scena && scena.righe) {
        // Il set precedente resta in vista (finché non ha finito di animarsi, poi per PAUSA_TRA_SET secondi
        // o finché non si preme il tasto); intanto le righe del nuovo set si accumulano in prossimaScena
        const animando = !scena.battle.atQueueEnd;
        prossimaScena = [];
        prossimoSet = numero;
        // con i team cambiabili i due hanno appena premuto "pronto" per il set nuovo: parte subito, senza conto alla rovescia
        const parti = online && online.amichevole && online.info.cambioTeam ? avviaProssimaScena : avviaPausaSet;
        if (animando) quandoScenaFerma(parti);
        else parti();
    } else {
        nascondiEsito();
        creaScena({ recupera });
        if (numero) introPronta();      // il primo set di un match online è in scena: l'intro che aspettava (partita quando i due si sono detti pronti) può aprirsi
    }
}

// Eventi comuni a battaglia locale e online
function collegaEventi(b) {
    b.on('log', righe => {
        if (cpu && cpu.cerebro) cpu.cerebro.osserva(righe);     // la CPU legge il log com'è uscito dal simulatore
        righe = riscrittoreLog.riscrivi(righe);
        stato.aggiorna(righe);
        aggiungiAScena(righe);
        disegnaInfo();
        ridisegnaComandi();
    });

    b.on('richiesta', (lato, richiesta) => {
        if (cpu) introPronta();          // il simulatore ha fatto la sua parte: l'intro (che copriva i caricamenti) può aprirsi
        if (cpu && lato === 'p2' && richiesta.rqid !== cpu.rqid) { cpu.rqid = richiesta.rqid; cpu.errori = 0; }   // richiesta nuova: si riparte dalla scelta migliore
        const p = pannelli[lato];
        const errore = p.erroreInSospeso;   // es. "[Unavailable choice]": il simulatore manda subito una richiesta aggiornata
        Object.assign(p, nuovoPannello(), { grezza: richiesta, r: leggiRichiesta(richiesta), errore });
        // I tooltip di Showdown leggono le statistiche esatte dei propri Pokémon da qui
        if (richiesta.side && lato === latoTooltip()) {
            squadraTooltip = richiesta.side.pokemon;
            if (scena) scena.battle.myPokemon = squadraPerTooltip(scena.battle, squadraTooltip);
        }
        if (online && (online.info.random || online.info.fanta) && mioLato && lato === mioLato && richiesta.side) {
            if (prossimaScena) online.richiestaRandom = richiesta;       // set nuovo: le colonne cambiano quando entra in scena
            else squadraRandomDaRichiesta(richiesta);
        }
        if (botAttivo(lato)) return giocaBot(lato);
        avanza(lato);
    });

    b.on('errore', (lato, messaggio) => {
        if (cpu && lato === 'p2') cpu.errori++;                 // la CPU prova la scelta successiva
        const p = pannelli[lato];
        if (messaggio.startsWith('[Unavailable choice]')) { p.erroreInSospeso = messaggio; return; }
        Object.assign(p, nuovoPannello(), { grezza: p.grezza, r: p.r, errore: messaggio });
        if (botAttivo(lato)) return giocaBot(lato);
        avanza(lato);
    });

    b.on('fine', ({ vincitore }) => {
        finita = true;
        ridisegnaComandi();
        const numeroSet = online && battaglia.set;
        if (online) {
            // il set successivo parte da solo, dopo la pausa: basta un cartello
            titoloFineSet = vincitore ? `${vincitore} wins set ${numeroSet}` : `Set ${numeroSet} is a tie`;
            if (pausaSet) mostraFineSet();     // il set dopo era già arrivato: il cartello c'è, si aggiorna il titolo
        }
        quandoScenaFerma(() => {
            if (online) {
                // amichevole finita: il cartello finale batte quello del set (i due eventi possono arrivare in un ordine qualunque);
                // se i team si cambiano tra un set e l'altro, al cartello del set subentra la scelta del team
                if (online.amichevole && online.stato === 'conclusa') mostraEsitoAmichevole();
                else if (online.stato === 'tra_set') ridisegnaLobby();
                else if (!pausaSet) mostraFineSet();
            } else if (cpu) {
                mostraFineCpu(vincitore);
            } else {
                mostraEsito(vincitore ? `${vincitore} wins!` : "It's a tie!", {
                    azioni: [el('button', { type: 'button', class: 'btn primario', onclick: avviaBattaglia }, 'New battle')]
                });
            }
        });
    });
}

function nuovoPannello() {
    return {
        grezza: null,            // richiesta originale del simulatore
        r: null,                 // richiesta "letta" (leggiRichiesta)
        bozza: [],               // scelte già fatte, una per slot
        potenziamento: null,     // 'dynamax', 'terastallize', 'mega', 'zmove'... scelto per lo slot corrente
        usati: [],               // potenziamenti già assegnati in questo turno
        attesaBersaglio: null,
        ordine: [],              // anteprima: ordine dei Pokémon scelti
        inviata: false,
        annullando: false,       // il ritiro della scelta è in corso (si aspetta la risposta)
        erroreAnnulla: '',       // perché non si è potuto ritirare (es. "Too late: your opponent has already chosen.")
        errore: '',
        erroreInSospeso: ''
    };
}


// -----------------------------------------------------
// Bot (solo per P2, solo in prova)
// -----------------------------------------------------
function botAttivo(lato) {
    return !online && lato === 'p2' && (!!cpu || $('bot-p2').checked);
}

function giocaBot(lato) {
    const p = pannelli[lato];
    if (!p.grezza || p.grezza.wait || finita) return ridisegnaComandi();
    setTimeout(() => {
        let scelta;
        if (cpu && cpu.cerebro) {
            // la CPU ragiona; se per qualche motivo non riesce, gioca una mossa valida a caso
            try { scelta = cpu.cerebro.scegli(p.grezza, { errori: cpu.errori }); } catch (errore) {
                console.error('CPU:', errore);
                scelta = sceltaCasuale(p.grezza, stato, lato);
            }
        } else scelta = sceltaCasuale(p.grezza, stato, lato);
        if (scelta) {
            p.inviata = true;
            battaglia.scegli(lato, scelta);
        }
        ridisegnaComandi();
    }, cpu ? 650 : 400);     // la CPU aspetta un attimo: il log del turno deve esserle arrivato, e sembra meno istantanea
}

function cambioBot() {
    impostaPannelli();
    const p = pannelli && pannelli.p2;
    if (botAttivo('p2') && p && p.grezza && !p.inviata) giocaBot('p2');
    else ridisegnaComandi();
}


// -----------------------------------------------------
// Costruzione della scelta
// -----------------------------------------------------
// Riempie da solo gli slot che non richiedono decisioni
// e invia quando tutti gli slot hanno una scelta.
function avanza(lato) {
    const p = pannelli[lato];
    const r = p.r;

    if (!r || r.tipo === 'attesa' || r.tipo === 'anteprima') return disegnaPannello(lato);

    const numSlot = r.tipo === 'cambio' ? r.slotDaCambiare.length : r.attivi.length;

    while (p.bozza.length < numSlot) {
        const i = p.bozza.length;
        if (r.tipo === 'cambio' && (!r.slotDaCambiare[i] || candidati(lato, i).length === 0)) { p.bozza.push('pass'); continue; }
        if (r.tipo === 'mossa' && r.attivi[i].esausto) { p.bozza.push('pass'); continue; }
        break;
    }

    if (p.bozza.length === numSlot) return invia(lato, p.bozza.join(', '));
    disegnaPannello(lato);
}

function scegliSlot(lato, scelta) {
    const p = pannelli[lato];
    if (p.potenziamento) p.usati.push(p.potenziamento);
    p.bozza.push(scelta);
    p.potenziamento = null;
    p.attesaBersaglio = null;
    avanza(lato);
}

function invia(lato, scelta) {
    const p = pannelli[lato];
    // in allenamento la CPU annota chi porti (e in che ordine: i primi aprono) dall'anteprima, che dal log non si vede
    if (cpu && cpu.allenamento && lato === 'p1' && p.grezza && p.grezza.teamPreview) cpu.allenamento.portati = self.CpuCopione.portatiDaScelta(p.grezza, scelta) || cpu.allenamento.portati;
    p.inviata = true;
    p.errore = '';
    battaglia.scegli(lato, scelta);
    disegnaPannello(lato);
}

function ricomincia(lato) {
    const p = pannelli[lato];
    Object.assign(p, { bozza: [], potenziamento: null, usati: [], attesaBersaglio: null, ordine: [] });
    avanza(lato);
}

// Ritirare la scelta già inviata: si può finché l'avversario non ha scelto (poi il turno si gioca da solo).
// Mai contro la CPU (sceglie subito) né contro il bot.
function puoAnnullare(lato) {
    const p = pannelli && pannelli[lato];
    if (!p || !p.inviata || finita || cpu || !battaglia || typeof battaglia.annulla !== 'function') return false;
    if (online) {
        if (lato !== mioLato || online.stato !== 'in_corso') return false;
        return !(online.sceltaAvversario && online.sceltaAvversario === battaglia.passo);
    }
    // locale, due giocatori sullo stesso schermo: finché l'altro non ha scelto
    const altro = avversarioDi(lato);
    return !botAttivo(altro) && !!pannelli[altro] && !pannelli[altro].inviata;
}

function bottoneAnnulla(lato) {
    const p = pannelli[lato];
    return el('span', { class: 'annulla-scelta' },
        el('button', {
            type: 'button',
            class: 'btn secondario piccolo',
            disabled: p.annullando,
            onclick: () => annullaScelta(lato)
        }, p.annullando ? 'Cancelling…' : 'Cancel my choice'),
        p.erroreAnnulla ? el('span', { class: 'annulla-errore', role: 'alert', testo: p.erroreAnnulla }) : null);
}

async function annullaScelta(lato) {
    const p = pannelli[lato];
    if (!puoAnnullare(lato) || p.annullando) return;
    const richiesta = p.grezza;
    p.annullando = true;
    p.erroreAnnulla = '';
    disegnaPannello(lato);
    const esito = await battaglia.annulla(lato);
    // nel frattempo è arrivata un'altra richiesta (il turno è andato avanti): il pannello è già un altro
    if (!pannelli || pannelli[lato] !== p || p.grezza !== richiesta) return;
    p.annullando = false;
    if (!esito.ok) {
        p.erroreAnnulla = esito.messaggio;
        return disegnaPannello(lato);
    }
    // la scelta non c'è più: si torna a sceglierla con la richiesta che c'era già
    p.inviata = false;
    p.errore = '';
    if (p.r && p.r.tipo === 'anteprima') disegnaPannello(lato);   // l'ordine scelto resta: basta ritoccarlo
    else ricomincia(lato);
}

// Chi può entrare nello slot indicato (esclusi quelli già scelti in questo turno)
function candidati(lato, slot) {
    const p = pannelli[lato];
    const giaScelti = p.bozza.filter(s => s.startsWith('switch')).map(s => parseInt(s.split(' ')[1]));
    return candidatiCambio(p.r, slot, giaScelti);
}

function bersagliValidi(lato, tipoTarget, slot) {
    const avversario = avversarioDi(lato);
    const pkmIn = b => stato.campo[b.lato === 'mio' ? lato : avversario][b.slot];
    return bersagliScegliibili(tipoTarget, slot, b => { const x = pkmIn(b); return x && x.hp > 0; })
        .map(b => ({ ...b, pkm: pkmIn(b), se: b.lato === 'mio' && b.slot === slot }));
}

function sceltaMossa(lato, attivo, mossa) {
    const p = pannelli[lato];
    const eff = mossaEffettiva(attivo, mossa, p.potenziamento);
    const base = `move ${mossa.numero}`;
    const suffisso = p.potenziamento ? ` ${p.potenziamento}` : '';

    if (richiedeBersaglio(eff.target, p.r.attivi.length)) {
        const validi = bersagliValidi(lato, eff.target, attivo.slot);
        if (validi.length > 1) {
               p.attesaBersaglio = { base, suffisso, validi, nomeMossa: eff.nome, slot: attivo.slot };            return disegnaPannello(lato);
        }
        return scegliSlot(lato, `${base} ${validi[0].valore}${suffisso}`);
    }
    scegliSlot(lato, base + suffisso);
}


// -----------------------------------------------------
// Pannelli dei comandi
// -----------------------------------------------------
// Lati di cui questa pagina mostra i comandi
function latiConComandi() {
    if (online) return mioLato ? [mioLato] : [];
    return botAttivo('p2') ? ['p1'] : ['p1', 'p2'];
}

// Di quale lato i tooltip di Showdown conoscono le statistiche esatte
function latoTooltip() {
    return mioLato || 'p1';
}

function impostaPannelli() {
    const lati = latiConComandi();
    for (const l of ['p1', 'p2']) $(`comandi-${l}`).hidden = !lati.includes(l);
    $('striscia-spettatore').hidden = !(online && !mioLato);
    $('comandi').classList.toggle('doppio', lati.length === 2);
}

function ridisegnaComandi() {
    if (!pannelli) return;
    for (const l of latiConComandi()) disegnaPannello(l);
    aggiornaStati();
}

// Riga di stato: cosa sta facendo l'avversario (o i due giocatori, per chi guarda)
function aggiornaStati() {
    if (!online) return;
    // il tag "Ready" sotto i badge di chi è pronto, finché si è nella lobby
    segnaPronti(online.stato === 'lobby' || online.stato === 'tra_set' ? online.pronti : {});
    // a campo che anima il testo resta quello di prima: aggiornarlo direbbe come è finito il turno
    if (animazioneInCorso() && online.stato !== 'lobby') return;     // (tra un set e l'altro la lobby compare solo a campo fermo)
    if (!mioLato) {
        const testo = online.stato === 'lobby' || online.stato === 'tra_set'
            ? `${nomeDi('p1')}: ${online.pronti.p1 ? 'ready ✓' : 'picking a team…'} · ${nomeDi('p2')}: ${online.pronti.p2 ? 'ready ✓' : 'picking a team…'}`
            : online.stato === 'in_corso' ? `You're watching live${battaglia && battaglia.set ? `, set ${battaglia.set}` : ''}.` : 'The match is over.';
        $('striscia-spettatore').textContent = testo;
        return;
    }
    const avv = nomeDi(avversarioDi(mioLato));
    let testo = '', scelto = false;
    if (online.stato === 'in_corso' && !finita) {
        const mio = pannelli[mioLato];
        scelto = !!(mio && mio.grezza && !mio.grezza.wait && online.sceltaAvversario && battaglia && online.sceltaAvversario === battaglia.passo);
        testo = scelto ? `${avv} has chosen ✓` : `${avv} is choosing…`;
    }
    const stato = $(`stato-${mioLato}`);
    stato.textContent = testo;
    stato.dataset.stato = testo ? (scelto ? 'scelto' : 'attesa') : '';   // giallo mentre sceglie, verde quando ha scelto
}

function disegnaPannello(lato) {
    if (barraLobby && lato === barraLobby.lato) return disegnaBarraLobby();      // lobby del fantapokémon: la fascia è il fantateam (anche prima del primo set)
    if (!latiConComandi().includes(lato) || !pannelli) return;
    if (PS) PS.BattleTooltips.hideTooltip();
    const corpo = $(`corpo-${lato}`);
    corpo.replaceChildren();
    const p = pannelli[lato];
    const avv = nomeDi(avversarioDi(lato));

    if (online && online.stato === 'lobby') return corpo.append(messaggio(online.info.random ? 'Press Ready above.' : (online.info.fanta ? 'Build your fantateam above.' : 'Pick your team above.')));
    // Finché il campo anima il pannello è sempre lo stesso, col tasto per saltare l'animazione, anche se è
    // l'ultimo turno del set o del match (senza una nuova richiesta, con "Set over" o "The match is over"
    // si capirebbe in anticipo che sta per finire)
    if (animazioneInCorso()) {
        return corpo.append(messaggio('The turn is playing out.',
            el('button', { type: 'button', class: 'btn secondario piccolo', onclick: () => scena && scena.battle.seekTurn(Infinity) }, 'Skip animation')));
    }
    if (online && online.stato === 'tra_set') return corpo.append(messaggio('Pick your team above.'));
    if (online && online.amichevole && online.stato === 'conclusa' && lato === mioLato) return corpo.append(...rivincitaUi());
    if (online && online.stato && online.stato !== 'in_corso') return corpo.append(messaggio('The match is over.'));
    if (pausaSet) return corpo.append(messaggio('Set over. Get ready for the next one.'));
    if (p.errore) corpo.append(el('p', { class: 'errore', testo: p.errore }));
    if (finita) {
        return corpo.append(cpu
            ? messaggio(cpu.avviso ? `Battle over. ${cpu.avviso}` : 'Battle over.', el('div', { class: 'riga-azioni centrata azioni-cpu' }, azioniCpu()))
            : messaggio(online ? 'Set over. The next one starts by itself.' : 'Battle over.'));
    }
    if (!p.r || p.r.tipo === 'attesa') return corpo.append(messaggio(`Waiting for ${avv}…`));
    if (p.inviata) {
        return corpo.append(messaggio(`Choice sent. Waiting for ${avv}…`, puoAnnullare(lato) ? bottoneAnnulla(lato) : null));
    }
    if (scenaInCorsa()) return corpo.append(messaggio('The next set is about to start.'));

    if (p.r.tipo === 'anteprima') return disegnaAnteprima(lato, corpo);
    if (p.attesaBersaglio) return disegnaBersagli(lato, corpo);
    if (p.r.tipo === 'cambio') return disegnaCambio(lato, corpo);
    disegnaMosse(lato, corpo);
}

function messaggio(testo, ...extra) {
    return el('div', { class: 'messaggio' }, el('span', { testo }), ...extra);
}

// Attributi per i tooltip di Showdown (solo per il lato che i tooltip conoscono)
function tooltip(lato, codice) {
    return scena && lato === latoTooltip() ? { 'data-tooltip': codice } : {};
}
// Classe + attributi: "has-tooltip" solo se il tooltip c'è davvero
function conTooltip(lato, codice, classe) {
    const t = tooltip(lato, codice);
    return { class: classe + (t['data-tooltip'] ? ' has-tooltip' : ''), ...t };
}

// Anteprima: si scelgono i Pokémon cliccando le loro GIF, nell'ordine in cui scendono in campo
function disegnaAnteprima(lato, corpo) {
    const p = pannelli[lato];
    const { squadra, daScegliere } = p.r;
    const inCampo = /doubles|vgc/i.test(config.formato) ? 2 : 1;
    const apripista = inCampo === 1 ? 'The first one leads.' : `The first ${inCampo} lead.`;

    corpo.append(el('div', { class: 'testa-scelta' },
        el('p', { class: 'domanda', testo: `Pick ${daScegliere} Pokémon in order. ${apripista}` }),
        el('div', { class: 'riga-azioni' },
            el('button', { type: 'button', class: 'btn secondario', disabled: !p.ordine.length, onclick: () => { p.ordine = []; disegnaPannello(lato); } }, 'Clear'),
            el('button', {
                type: 'button', class: 'btn primario', disabled: p.ordine.length !== daScegliere,
                onclick: () => invia(lato, 'team ' + p.ordine.join(''))
            }, 'Lock in team'))));

    corpo.append(el('div', { class: 'anteprima-griglia' }, squadra.map(pkm => {
        const pos = p.ordine.indexOf(pkm.indice);
        const pieno = pos < 0 && p.ordine.length >= daScegliere;
        return el('button', {
            type: 'button',
            ...conTooltip(lato, `switchpokemon|${pkm.indice - 1}`, 'tessera' + (pos >= 0 ? ' scelta' : '') + (pieno ? ' spenta' : '')),
            'aria-pressed': pos >= 0 ? 'true' : 'false',
            'aria-label': pos >= 0 ? `${pkm.nome}, pick ${pos + 1}` : pkm.nome,
            onclick: () => {
                if (pos >= 0) p.ordine.splice(pos, 1);
                else if (!pieno) p.ordine.push(pkm.indice);
                disegnaPannello(lato);
            }
        },
        pos >= 0 ? el('span', { class: 'tessera-numero', testo: String(pos + 1) }) : null,
        pos >= 0 && pos < inCampo ? el('span', { class: 'tessera-lead', testo: 'Lead' }) : null,
        el('span', { class: 'tessera-sprite' }, sprite(pkm.nome, false)),
        );
    })));
}

// Cosa si è già scelto per i Pokémon che vengono prima (nei doppi), a parole: "Kyogre will use Origin Pulse on Zacian" (come fa Showdown)
const ETICHETTA_POTENZIAMENTO = { terastallize: 'Terastallize', mega: 'Mega Evolve', megax: 'Mega Evolve X', megay: 'Mega Evolve Y', zmove: 'Z-Move', dynamax: 'Dynamax' };
function riepilogoScelte(lato) {
    const p = pannelli[lato];
    const frasi = [];
    p.bozza.forEach((scelta, i) => {
        const attivo = p.r.attivi[i];
        const chi = attivo && attivo.pokemon ? attivo.pokemon.nome : `Pokémon ${i + 1}`;
        const cambio = /^switch (\d+)$/.exec(scelta);
        if (cambio) {
            const entra = p.r.squadra.find(x => x.indice === Number(cambio[1]));
            return frasi.push({ chi, testo: `${chi} will switch to ${entra ? entra.nome : 'another Pokémon'}` });
        }
        const m = /^move (\d+)(?: (-?\d+))?(?: ([a-z]+))?$/.exec(scelta);
        if (!m || !attivo) return;       // "pass" (nessuno da muovere) o scelte che non sono mosse: niente da ricordare
        const mossa = attivo.mosse.find(x => x.numero === Number(m[1]));
        const eff = mossa ? mossaEffettiva(attivo, mossa, m[3] === 'zmove' || m[3] === 'dynamax' ? m[3] : null) : null;
        let testo = `${chi} will use ${eff ? eff.nome : mossa ? mossa.nome : 'a move'}`;
        if (m[2] !== undefined) {
            const valore = Number(m[2]);
            const bersaglio = valore > 0 ? stato.campo[avversarioDi(lato)][valore - 1] : stato.campo[lato][-valore - 1];
            const stesso = valore < 0 && -valore - 1 === i;
            testo += stesso ? ' on itself' : ` on ${bersaglio ? bersaglio.nome : valore > 0 ? `foe ${valore}` : 'its ally'}`;
        }
        if (m[3] && ETICHETTA_POTENZIAMENTO[m[3]]) testo += ` (${ETICHETTA_POTENZIAMENTO[m[3]]})`;
        frasi.push({ chi, testo });
    });
    return frasi.map(f => f.testo);
}

function disegnaMosse(lato, corpo) {
    const p = pannelli[lato];
    const attivo = p.r.attivi[p.bozza.length];
    const doppio = p.r.attivi.length > 1;
    const fatte = doppio ? riepilogoScelte(lato) : [];

    corpo.append(el('div', { class: 'testa-scelta' },
        el('p', { class: 'domanda' },
            `What will ${attivo.pokemon.nome} do?`,
            doppio ? el('small', { testo: ` ${p.bozza.length + 1} of ${p.r.attivi.length}` }) : null),
        // Sempre nel layout, anche quando non c'è nulla da annullare: se comparisse solo dopo
        // la prima mossa di un doppio, la riga si alzerebbe e il testo "What will … do?" scenderebbe un poco
        el('button', {
            type: 'button',
            class: 'btn secondario piccolo' + (p.bozza.some(s => s !== 'pass') ? '' : ' nascosto'),
            onclick: () => ricomincia(lato)
        }, 'Undo this turn')));

    corpo.append(el('div', { class: 'mosse' }, attivo.mosse.map(m => {
        const eff = mossaEffettiva(attivo, m, p.potenziamento);
        const nome = eff ? eff.nome : m.nome;
        const tipo = DexSim.moves.get(nome).type || '???';
        const massima = (p.potenziamento === 'dynamax' || attivo.dinamizzato) && m.max;
        const gmax = massima && /^G-Max/.test(nome) ? `|${nome.toLowerCase().replace(/[^a-z0-9]/g, '')}` : '';
        const codice = !eff ? `move|${m.nome}|${attivo.slot}`
            : p.potenziamento === 'zmove' ? `zmove|${m.nome}|${attivo.slot}`
            : massima ? `maxmove|${m.nome}|${attivo.slot}${gmax}`
            : `move|${m.nome}|${attivo.slot}`;
        // con il Dynamax (da fare adesso o già in corso) si sceglie tra le mosse Max: il blocco dello strumento Scelta non c'è più, valgono solo i limiti
        // delle mosse Max (Gilet Assalto o Provocazione per quelle di stato, PP finiti)
        const spenta = !eff || m.pp === 0 || (massima ? !!m.max.disabilitata : m.disabilitata);
        return el('button', {
            type: 'button',
            ...conTooltip(lato, codice, `mossa t-${tipo.toLowerCase()}` + (spenta ? ' spenta' : '')),
            'aria-disabled': spenta ? 'true' : 'false',
            onclick: () => { if (!spenta) sceltaMossa(lato, attivo, m); }
        },
        el('span', { class: 'mossa-nome', testo: nome }),
        el('span', { class: 'mossa-info' },
            el('span', { testo: tipo }),
            el('span', { testo: m.ppMax ? `${m.pp}/${m.ppMax}` : '—' })));
    })));

    const potenziamenti = attivo.potenziamenti.filter(x => !p.usati.includes(x.tipo));
    const squadra = p.r.squadra.filter(x => !x.attivo);
    const liberi = attivo.bloccato ? [] : candidati(lato, attivo.slot).map(x => x.indice);

    const piede = el('div', { class: 'piede-mosse' });
    if (potenziamenti.length) {
        piede.append(el('div', { class: 'meccaniche' }, potenziamenti.map(x => el('button', {
            type: 'button',
            class: 'btn meccanica' + (p.potenziamento === x.tipo ? ' attivo' : ''),
            'aria-pressed': p.potenziamento === x.tipo ? 'true' : 'false',
            onclick: () => { p.potenziamento = p.potenziamento === x.tipo ? null : x.tipo; disegnaPannello(lato); }
        }, x.etichetta))));
    }
    if (squadra.length) {
        piede.append(el('div', { class: 'cambi' },
            el('span', { class: 'etichetta', testo: attivo.bloccato ? "Trapped: can't switch" : 'Switch' }),
            squadra.map(pkm => bottonePokemon({
                specie: pkm.nome,
                condizione: pkm.condizione,
                spento: !liberi.includes(pkm.indice),
                attrTooltip: tooltip(lato, `switchpokemon|${pkm.indice - 1}`),
                compatto: true,
                onclick: () => scegliSlot(lato, `switch ${pkm.indice}`)
            }))));
    }
    // nei doppi, nel piede a destra (sulla riga dei cambi, che se sono tanti la manda a capo): cosa si è già scelto per il Pokémon di prima (e contro chi)
    if (fatte.length) piede.append(el('p', { class: 'scelta-fatta' }, fatte.map(t => el('span', { testo: t }))));
    if (piede.childNodes.length) corpo.append(piede);
}

function disegnaBersagli(lato, corpo) {
    const p = pannelli[lato];
    const { base, suffisso, validi, nomeMossa, slot } = p.attesaBersaglio;
    const lato2 = avversarioDi(lato);

    // Come sul campo: gli avversari (specchiati) e i tuoi, due gruppi sulla stessa riga.
    // I bersagli veri sono gli avversari, grandi; il compagno (o te stesso) è piccolo e grigio: colpirlo per sbaglio costa caro
    const gruppo = (nome, chi, lista) => el('div', { class: 'bersagli-gruppo' + (chi === 0 ? ' alleati' : '') },
        el('p', { class: 'etichetta', testo: nome }),
        el('div', { class: 'bersagli-riga' }, lista.map(b => bottonePokemon({
            specie: b.pkm ? b.pkm.specie : '',
            nome: b.pkm ? b.pkm.nome : 'Empty spot',
            condizione: b.pkm ? `${b.pkm.hp}/${b.pkm.hpMax}${b.pkm.stato ? ' ' + b.pkm.stato : ''}` : '',
            nota: b.se ? 'you' : null,
            efficacia: chi === 1 ? efficaciaSu(lato, slot, nomeMossa, b) : null,
            attrTooltip: b.pkm ? tooltip(lato, `activepokemon|${chi}|${b.slot}`) : {},
            grande: chi === 1,
            alleato: chi === 0,
            onclick: () => scegliSlot(lato, `${base} ${b.valore}${suffisso}`)
        }))));
    const avversari = validi.filter(b => b.lato === 'avversario').sort((a, b) => b.slot - a.slot);
    const miei = validi.filter(b => b.lato === 'mio').sort((a, b) => a.slot - b.slot);

    corpo.append(el('div', { class: 'testa-scelta' },
        el('p', { class: 'domanda', testo: `${nomeMossa}: pick a target` }),
        el('button', { type: 'button', class: 'btn secondario piccolo', onclick: () => { p.attesaBersaglio = null; disegnaPannello(lato); } }, 'Back')));
    corpo.append(el('div', { class: 'bersagli' },
        avversari.length ? gruppo(nomeDi(lato2), 1, avversari) : null,
        miei.length ? gruppo(nomeDi(lato), 0, miei) : null));
}

function disegnaCambio(lato, corpo) {
    const p = pannelli[lato];
    const slot = p.bozza.length;
    const rianima = p.r.squadra[slot] && p.r.squadra[slot].rianima;
    const uscente = stato.campo[lato][slot];
    const liberi = candidati(lato, slot).map(x => x.indice);

    corpo.append(el('div', { class: 'testa-scelta' },
        el('p', { class: 'domanda', testo: rianima ? 'Pick a Pokémon to revive' : `Who replaces ${uscente ? uscente.nome : 'this Pokémon'}?` })));
    corpo.append(el('div', { class: 'cambi grandi' }, p.r.squadra.filter(x => !x.attivo || rianima).map(pkm => bottonePokemon({
        specie: pkm.nome,
        condizione: pkm.condizione,
        spento: !liberi.includes(pkm.indice),
        attrTooltip: tooltip(lato, `switchpokemon|${pkm.indice - 1}`),
        grande: true,
        onclick: () => scegliSlot(lato, `switch ${pkm.indice}`)
    }))));
}

// Bottone con icona, nome, salute e stato (cambi e bersagli).
// "compatto": solo icona e barra della salute (il nome sta nel tooltip e nell'etichetta per i lettori di schermo)
function bottonePokemon({ specie, nome, condizione, spento, attrTooltip = {}, nota, efficacia, grande, compatto, alleato, onclick }) {
    const c = leggiCondizione(condizione);
    const chiamato = nome || specie;
    const barra = classe => el('span', { class: classe, role: 'img', 'aria-label': `${c.pct}% HP` },
        el('span', { class: 'hp-' + (c.pct > 50 ? 'g' : c.pct > 20 ? 'y' : 'r'), style: `width:${c.pct}%` }));
    return el('button', {
        type: 'button',
        class: 'btn-pkm' + (attrTooltip['data-tooltip'] ? ' has-tooltip' : '') + (spento ? ' spento' : '') + (grande ? ' grande' : '') + (compatto ? ' compatto' : '') + (alleato ? ' alleato' : ''),
        'aria-disabled': spento ? 'true' : 'false',
        title: compatto && !attrTooltip['data-tooltip'] ? chiamato : null,
        'aria-label': compatto ? chiamato : null,
        ...attrTooltip,
        onclick: () => { if (!spento) onclick(); }
    },
    specie ? icona(specie) : null,
    compatto
        ? (c.ko ? el('span', { class: 'btn-pkm-ko', testo: 'KO' }) : condizione ? barra('btn-pkm-hp') : null)
        : el('span', { class: 'btn-pkm-testo' },
            el('span', { class: 'btn-pkm-nome', testo: chiamato }),
            c.ko ? el('span', { class: 'btn-pkm-ko', testo: 'Fainted' }) : condizione ? barra('btn-pkm-hp') : null),
    c.stato ? el('span', { class: `tag-stato ${c.stato}`, testo: c.stato.toUpperCase() }) : null,
    nota ? el('span', { class: 'btn-pkm-nota', testo: nota }) : null,
    efficacia ? el('span', { class: `eff ${efficacia.classe}`, testo: `${efficacia.segno} ${efficacia.testo}` }) : null);
}

// "123/175 par" -> { pct: 70, stato: 'par' }; "0 fnt" -> { ko: true }
function leggiCondizione(condizione) {
    if (!condizione) return { pct: 100, stato: '' };
    if (condizione.endsWith(' fnt') || condizione === '0') return { ko: true, pct: 0, stato: '' };
    const [hp, st = ''] = condizione.split(' ');
    const [a, b] = hp.split('/').map(Number);
    return { pct: b ? Math.max(1, Math.round(a / b * 100)) : 100, stato: st };
}


// -----------------------------------------------------
// Grafica: icone, sprite, intestazione, messaggi sul campo
// -----------------------------------------------------
function icona(specie) {
    return el('span', { class: 'picon', style: PS ? PS.Dex.getPokemonIcon(specie) : '', 'aria-hidden': 'true' });
}

function sprite(specie, retro) {
    const id = DexSim.species.get(specie).spriteid || specie.toLowerCase().replace(/[^a-z0-9-]/g, '');
    const img = el('img', {
        alt: '',
        // quelle della lega stanno anche nel sito (sprites/: workflow "Sprites"): arrivano subito; le altre da Showdown
        src: (!retro && window.SpritePkm && window.SpritePkm.locale(specie)) || `https://play.pokemonshowdown.com/sprites/${retro ? 'ani-back' : 'ani'}/${id}.gif`
    });
    img.addEventListener('error', () => {
        img.src = `https://play.pokemonshowdown.com/sprites/${retro ? 'gen5-back' : 'gen5'}/${id}.png`;
    }, { once: true });
    return img;
}

// Quello che l'insegna sa del match: numero del set e punteggio. Si aggiorna solo a campo fermo, altrimenti
// il tabellone anticiperebbe come è finito il set che si sta ancora guardando.
let vistoInsegna = { set: 0, risultati: {} };
function aggiornaVistoInsegna() {
    if (!online || animazioneInCorso()) return;
    vistoInsegna = { set: battaglia ? battaglia.set : 0, risultati: online.risultati || {} };
}

// Insegna sopra lo schermo: formato, match e tabellone dei set (stile in style-battle.css)
function disegnaInfo() {
    if (!config) return;
    aggiornaVistoInsegna();
    const voci = cpu && cpu.palestra ? vociInsegnaPalestra().filter(Boolean)
        : cpu && cpu.allenamento ? vociInsegnaAllenamento().filter(Boolean)
            : [el('span', { class: 'ins-formato', testo: config.etichetta, title: config.etichetta })];
    if (online) {
        if (!online.amichevole) voci.push(el('span', { class: 'ins-match' }, 'Match ', el('b', { testo: `${online.info.match}/${MATCH_PER_SHOWDOWN}` })));
        if (vistoInsegna.set && !(online.amichevole && online.info.bestOf === 1)) {
            const { s1, s2 } = punteggio(vistoInsegna.risultati);
            const punti = { p1: s1, p2: s2 };
            // chi gioca sta a sinistra, come nelle colonne e nello schermo
            const [sx, dx] = mioLato === 'p2' ? ['p2', 'p1'] : ['p1', 'p2'];
            const cella = lato => el('b', { class: `ins-punti ${lato}`, testo: String(punti[lato]), title: nomeDi(lato) });
            voci.push(el('span', {
                class: 'ins-tabellone', role: 'img',
                'aria-label': `Set ${vistoInsegna.set} of ${online.info.bestOf}. ${nomeDi(sx)} ${punti[sx]}, ${nomeDi(dx)} ${punti[dx]}`
            },
            cella(sx),
            el('span', { class: 'ins-set', testo: `Set ${vistoInsegna.set}/${online.info.bestOf}` }),
            cella(dx)));
        }
    }
    $('info-turno').replaceChildren(...voci);
}

   // -----------------------------------------------------
   // Colonne dei player, tooltip ed efficacia (battle-extra.js)
   // -----------------------------------------------------
   // In locale e in prova i due team sono sullo stesso schermo: si vedono entrambi
   function schedeLocali() {
       const lato = l => ({
           id: config[l].id || '',
           nome: config[l].nome,
                      avatar: config[l].avatar || '',
           candidati: [{ nome: config[l].nomeTeam || 'Test team', set: setDaTeam(config[l].team || '') }]
       });
       impostaPartita({ openSheet: true, latiNoti: ['p1', 'p2'], p1: lato('p1'), p2: lato('p2') });
   }

   // Online: il mio team sempre; quello dell'avversario solo in una stagione open sheet.
   // Senza open sheet passano solo le specie, che il team preview mostra comunque:
   // servono a riconoscere quale team ha scelto, per scriverne il nome.
   function schedeOnline() {
       const d = online.datiMatch;
       if (!d) return;
       const lato = l => {
           const vedo = d.openSheet || l === mioLato;
           return {
               id: d.giocatori[l].id || '',
               nome: d.giocatori[l].nome,
                              avatar: d.giocatori[l].avatar || '',
               candidati: d.giocatori[l].teams.map(t => {
                   // in modalità libera tutti i Pokémon sono a livello 50, qualunque sia quello scritto nel team
                   const sets = setDaTeam(t.testo).map(x => (online.info && online.info.libera ? { ...x, level: 50 } : x));
                   return { nome: t.nome, set: vedo ? sets : sets.map(x => ({ species: x.species, name: x.name })) };
               })
           };
       };
       impostaPartita({ openSheet: !!d.openSheet, senzaAnteprima: !!(online.info && online.info.random), latiNoti: mioLato ? [mioLato] : [], p1: lato('p1'), p2: lato('p2') });
   }

   // Cartellino sul bottone del bersaglio: superefficace, poco efficace, nessun effetto
   function efficaciaSu(lato, slot, nomeMossa, b) {
       if (!scena || !b.pkm) return null;
       const battle = scena.battle;
       return efficaciaBersaglio(battle, nomeMossa, battle[lato].active[slot], battle[avversarioDi(lato)].active[b.slot]);
   }

   function impostaNomeGiocatore(lato, nome) {
       $(`nome-${lato}`).textContent = nome;
       $(`titolo-${lato}`).textContent = nome;
       impostaPartita({ [lato]: { nome } });
   }

function mostraMessaggioCampo(testo) {
    introAbbandona();           // un messaggio sul campo (un errore, di solito) va letto: l'intro che aspettava si chiude
    $('testo-palco').textContent = testo;
    $('messaggio-palco').hidden = false;
}
// Un passo del caricamento ("Loading your team…"): non è un errore, quindi l'intro che copre il caricamento resta e lo ripete in una sua riga
function mostraProgresso(testo) {
    ultimoProgresso = testo;
    $('testo-palco').textContent = testo;
    $('messaggio-palco').hidden = false;
    if (self.__introVs && self.__introVs.stato) self.__introVs.stato(testo);
}
function nascondiMessaggio() {
    ultimoProgresso = '';
    $('messaggio-palco').hidden = true;
    if (self.__introVs && self.__introVs.stato) self.__introVs.stato('');
}

function mostraEsito(titolo, { sotto = '', azioni = [], corpo = null } = {}) {
    $('testo-vittoria').textContent = titolo;
    $('sotto-vittoria').textContent = sotto;
    $('sotto-vittoria').hidden = !sotto;
    const premio = $('premio-vittoria');
    if (premio) premio.hidden = true;
    const extra = $('corpo-vittoria');      // un blocco in più tra il testo e i pulsanti (la barra dell'allenamento)
    if (extra) { extra.replaceChildren(...(corpo ? [corpo] : [])); extra.hidden = !corpo; }
    $('azioni-vittoria').replaceChildren(...azioni);
    $('azioni-vittoria').hidden = !azioni.length;
    $('vittoria').hidden = false;
}
function nascondiEsito() {
    $('vittoria').hidden = true;
}


// -----------------------------------------------------
// Audio: segue la stessa preferenza del bottone volume del sito
// -----------------------------------------------------
function audioSpento() {
    try { return localStorage.getItem('userMusicPref') === 'off'; } catch { return false; }
}

function preparaAudio() {
    const btn = $('btn-audio');
    const aggiorna = () => {
        const spento = audioSpento();
        btn.classList.toggle('muted', spento);
        btn.setAttribute('aria-pressed', spento ? 'false' : 'true');
        btn.title = spento ? 'Sound off' : 'Sound on';
        if (scena) scena.battle.setMute(spento);
        suonaMusicaCapo();
        suonaMusicaLobby();
    };
    btn.addEventListener('click', () => {
        try { localStorage.setItem('userMusicPref', audioSpento() ? 'on' : 'off'); } catch {}
        aggiorna();
    });
    aggiorna();
    // Il browser blocca la musica finché non si interagisce con la pagina: al primo clic la si riavvia
    document.addEventListener('pointerdown', () => {
        if (PS && !audioSpento()) { PS.BattleSound.setMute(true); PS.BattleSound.setMute(false); }
    }, { once: true });
}

// La musica di una palestra è quella scelta dal capopalestra (la sua canzone preferita: la stessa che suona nella scelta dei team): un <audio> a parte, in ripetizione, che prende
// il posto della musica di battaglia di Showdown. Quella si silenzia (bgmVolume a 0: currentBgm() non ne trova più) e i versi e gli effetti restano. Segue il bottone del volume
// (userMusicPref) e, se il browser blocca la partenza automatica, riparte al primo tocco. Senza una canzone scelta (o se non si carica) suona quella di Showdown, come nelle altre prove.
function avviaMusicaPalestra(musica) {
    if (musicaCapo || !musica || !musica.url || !PS) return;
    const audio = new Audio();
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0.5;                     // come la musica di Showdown (BattleSound.bgmVolume, 50)
    audio.src = musica.url;
    // se la canzone non si carica (link morto, rete) torna la musica di Showdown
    audio.addEventListener('error', () => {
        if (musicaCapo !== audio) return;
        musicaCapo = null;
        PS.BattleSound.bgmVolume = 50;
        PS.BattleSound.setMute(true);
        PS.BattleSound.setMute(audioSpento());
    });
    musicaCapo = audio;
    PS.BattleSound.bgmVolume = 0;
    suonaMusicaCapo();
}
// La canzone preferita di chi è loggato (players/<id>/info/musicaPreferita) suona mentre compone il fantateam, e sfuma quando la lobby sparisce (si parte). Segue il bottone del
// volume (userMusicPref); se il browser blocca la partenza automatica riparte al primo tocco. Non parte in palestra (lì c'è la canzone del capopalestra) né senza una canzone scelta.
async function avviaMusicaLobby(idGiocatore) {
    if (musicaLobby || musicaCapo || !idGiocatore || !self.Palestra || !window.firebase) return;
    const voce = musicaLobby = { id: idGiocatore, audio: null };
    try {
        const info = (await firebase.database().ref(`players/${idGiocatore}/info`).once('value')).val() || {};
        const url = self.Palestra.urlMusica(info.musicaPreferita);
        if (musicaLobby !== voce) return;           // nel frattempo la lobby è sparita
        if (!url) { musicaLobby = null; return; }
        const audio = new Audio();
        audio.loop = true;
        audio.preload = 'auto';
        audio.volume = 0.5;
        audio.src = url;
        audio.addEventListener('error', () => { if (musicaLobby === voce) musicaLobby = null; });
        voce.audio = audio;
        suonaMusicaLobby();
    } catch (errore) {
        if (musicaLobby === voce) musicaLobby = null;
    }
}
function suonaMusicaLobby() {
    const voce = musicaLobby;
    if (!voce || !voce.audio) return;
    if (audioSpento()) { voce.audio.pause(); return; }
    const p = voce.audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => document.addEventListener('pointerdown', () => { if (musicaLobby === voce && !audioSpento()) voce.audio.play().catch(() => {}); }, { once: true }));
}
function fermaMusicaLobby() {
    const voce = musicaLobby;
    musicaLobby = null;
    const audio = voce && voce.audio;
    if (!audio) return;
    const passo = setInterval(() => {
        audio.volume = Math.max(0, audio.volume - 0.07);
        if (audio.volume <= 0.001) { clearInterval(passo); audio.pause(); audio.removeAttribute('src'); }
    }, 60);
}

/** Fa suonare (o tace, se il volume del sito è spento) la musica del capopalestra; se il browser la blocca riprova al primo tocco */
function suonaMusicaCapo() {
    const audio = musicaCapo;
    if (!audio) return;
    if (audioSpento()) { audio.pause(); return; }
    const p = audio.play();
    if (p && typeof p.catch === 'function') p.catch(() => document.addEventListener('pointerdown', () => { if (musicaCapo === audio && !audioSpento()) audio.play().catch(() => {}); }, { once: true }));
}


// -----------------------------------------------------
// Utilità DOM
// -----------------------------------------------------
function el(tag, attributi = {}, ...figli) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attributi)) {
        if (v === false || v == null) continue;
        if (k === 'class') e.className = v;
        else if (k === 'testo') e.textContent = v;
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else e.setAttribute(k, v === true ? '' : v);
    }
    figli.flat().forEach(f => { if (f != null) e.append(f); });
    return e;
}
