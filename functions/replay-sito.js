// =====================================================
// REPLAY DEL SITO — Poké-Tournament
//
// creaReplayHtml() restituisce l'HTML di un replay con l'estetica del
// nostro simulatore (lo schermo di battle.html: barre HP, adesivo del
// turno, nomi, scanline) al posto della pagina replay di Showdown.
//
// Il file è autosufficiente: lo si carica su Storage come prima e
// matches.html lo apre nell'iframe dentro la scocca dell'Advance.
// Il motore grafico resta quello di Showdown (stessi script di battle.html).
//
// Nel riquadro piccolo (iframe dell'Advance, telefono) lo schermo si scala
// sulla larghezza ed è posizionato esattamente come lo schermo dei replay di
// Showdown: così il ritaglio di #replayFrame in matches.html inquadra il
// campo come prima, senza toccare la scocca.
//
// Niente hover sui Pokémon: nei replay non compaiono le schede di Showdown.
//
// adattaReplayShowdown() fa la stessa cosa (e porta le stesse barre della salute) ai
// replay scaricati da Showdown e caricati a mano da matches.html.
//
// Funziona sia nelle Cloud Functions (require) sia nel browser (window.ReplaySito).
// ATTENZIONE: questo file esiste in due copie identiche, functions/replay-sito.js (replay
// del simulatore) e docs/replay-sito.js (caricamento a mano). Modificane una e copiala sull'altra.
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica();
    else radice.ReplaySito = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SHOWDOWN = 'https://play.pokemonshowdown.com';

    // Gli stessi file che carica battle.html
    const STILI = [
        '/style/font-awesome.css',
        '/style/battle.css',
        '/style/utilichart.css',
    ];
    const SCRIPT = [
        '/js/lib/ps-polyfill.js',
        '/config/config.js',
        '/js/lib/jquery-1.11.0.min.js',
        '/js/lib/html-sanitizer-minified.js',
        '/js/battle-sound.js',
        '/js/battledata.js',
        '/data/pokedex-mini.js',
        '/data/pokedex-mini-bw.js',
        '/data/graphics.js',
        '/data/pokedex.js',
        '/data/moves.js',
        '/data/abilities.js',
        '/data/items.js',
        '/data/teambuilder-tables.js',
        '/js/battle-tooltips.js',
        '/js/battle.js',
    ];

    // -------------------------------------------------
    // Barre della salute, nomi e stati: le regole di style-battle.css (.palco .statbar ...)
    // con il prefisso scelto. Il replay usa '.palco', i replay di Showdown caricati a mano
    // (adattaReplayShowdown) usano '.battle', che è la classe che Showdown dà al suo campo.
    // -------------------------------------------------
    const barreSalute = radice => `
${radice} .statbar strong {
    font: 700 10px/11px var(--nb-font-titoli, 'Josefin Sans', sans-serif); text-transform: uppercase; letter-spacing: .02em;
    color: var(--inchiostro);
    margin-bottom: 1px;
}
${radice} .statbar .hpbar {
    box-sizing: content-box;
    width: 148px; height: 6px; padding: 0;
    background: var(--carta);
    border: 2px solid var(--inchiostro); border-radius: 0;
    box-shadow: var(--sh-2, 2px 2px 0 var(--inchiostro));
}
${radice} .statbar .hpbar .hp,
${radice} .statbar .hpbar .prevhp { height: 6px; border: 0; border-radius: 0; }
${radice} .statbar .hpbar .hp { background: var(--conferma); }
${radice} .statbar .hpbar .hp-yellow { background: var(--ambra); }
${radice} .statbar .hpbar .hp-red { background: var(--pericolo); }
${radice} .statbar .hpbar .prevhp { background: #b9efc9; }
${radice} .statbar .hpbar .prevhp-yellow { background: #ffe4b0; }
${radice} .statbar .hpbar .prevhp-red { background: #ffc4c4; }
${radice} .statbar .hpbar .hptext {
    top: -2px; height: 10px; width: 30px;
    background: var(--inchiostro); color: var(--carta);
    border-radius: 0; text-shadow: none;
    font: 700 8px/11px var(--nb-font-titoli, 'Josefin Sans', sans-serif);
}
${radice} .rstatbar .hpbar .hptext { right: -32px; border-radius: 0; }
${radice} .lstatbar .hpbar .hptext { left: -32px; border-radius: 0; }
${radice} .statbar .hpbar .hptextborder { display: none; }
${radice} .rstatbar.rightstatbar { margin-top: 6px; }
${radice} .statbar .status { margin-top: 2px; }
${radice} .statbar span {
    display: inline-block; margin: 0 2px 2px 0; padding: 0 3px;
    border: 1px solid var(--inchiostro); border-radius: 0;
    font: 700 8px/11px var(--nb-font-testo, 'Montserrat', sans-serif);
}
${radice} .statbar span.brn { background: #ff4422; color: var(--carta); border: 1px solid var(--inchiostro); border-radius: 0; }
${radice} .statbar span.psn,
${radice} .statbar span.tox { background: #aa5599; color: var(--carta); border: 1px solid var(--inchiostro); border-radius: 0; }
${radice} .statbar span.par { background: #ffcc33; color: var(--inchiostro); border: 1px solid var(--inchiostro); border-radius: 0; }
${radice} .statbar span.slp { background: #c8c8a8; color: var(--inchiostro); border: 1px solid var(--inchiostro); border-radius: 0; }
${radice} .statbar span.frz { background: #66ccff; color: var(--inchiostro); border: 1px solid var(--inchiostro); border-radius: 0; }
${radice} .statbar span.good { background: #d4f7df; color: var(--conferma-scuro); border-color: var(--inchiostro); }
${radice} .statbar span.bad { background: #ffd9d9; color: #a10d0d; border-color: var(--inchiostro); }
${radice} .statbar span.neutral { background: var(--crema); color: var(--inchiostro); border-color: var(--inchiostro); }

`;

    // -------------------------------------------------
    // Stile: le regole dello schermo vengono da style-battle.css
    // (.palco); il resto è solo del replay.
    // -------------------------------------------------
    const CSS = String.raw`
:root {
    --inchiostro: #000;
    --carta: #fff;
    --crema: #fffdf6;
    --sfondo-a: #f4f4f4;
    --sfondo-b: #d3d3d3;
    --ambra: #ffbd44;
    --conferma: #09ca49;
    --conferma-scuro: #056425;
    --pericolo: #ea1818;
    --colore-p1: #6fa8ff;
    --colore-p2: #ff7b6b;
    --bordo: 3px solid var(--inchiostro);
    --bordo-forte: 4px solid var(--inchiostro);
    --alza: translate(-3px, -3px) rotate(0deg);
    --atterra: translate(3px, 3px) rotate(0deg);
    --tempo: .12s ease;
}
[hidden] { display: none !important; }
html, body { margin: 0; padding: 0; }
body {
    min-height: 100vh;
    font-family: 'Montserrat', sans-serif;
    color: var(--inchiostro);
    background: linear-gradient(135deg, var(--sfondo-a) -50%, var(--sfondo-b) 100%);
}

/* ---------- Pagina intera (replay aperto da solo) ---------- */
.replay {
    box-sizing: border-box;
    max-width: 760px;
    margin: 0 auto;
    padding: 22px 20px 40px;
    display: flex; flex-direction: column; gap: 22px;
}
.replay-testa { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; }
.replay-titolo { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px; margin: 0; font-size: inherit; }
.replay-nome {
    display: inline-block;
    padding: 9px 12px 5px;
    border: var(--bordo-forte);
    box-shadow: 6px 6px 0 var(--inchiostro);
    font: 700 1.6rem 'Josefin Sans', sans-serif; line-height: 1; text-transform: uppercase;
    transform: rotate(-3deg);
}
.replay-nome.p1 { background: var(--colore-p1); }
.replay-nome.p2 { background: var(--colore-p2); transform: rotate(3deg); }
.replay-vs { font: 700 1rem 'Josefin Sans', sans-serif; text-transform: uppercase; }
.replay-info { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.replay-info span {
    padding: 5px 9px 3px;
    background: var(--crema); border: 2px solid var(--inchiostro);
    font: 700 .75rem 'Josefin Sans', sans-serif; text-transform: uppercase;
}
.replay-info span:first-child { background: var(--inchiostro); color: var(--carta); border-color: var(--inchiostro); }

/* Cornice nera dello schermo, come .cab-schermo */
.replay-cornice {
    position: relative;
    align-self: center;
    padding: 14px;
    background: var(--inchiostro);
    border: var(--bordo);
    box-shadow: 12px 12px 0 var(--inchiostro);
}
.replay-cornice::before {
    content: ''; position: absolute; inset: 9px;
    border: 2px solid #3a3a3a;
    pointer-events: none;
}

.cronaca.battle-log {
    position: relative; top: auto; left: auto; right: auto; bottom: auto;
    box-sizing: border-box;
    height: 280px;
    background: var(--carta);
    border: var(--bordo);
    box-shadow: 8px 8px 0 var(--inchiostro);
    font-family: 'Montserrat', sans-serif;
    font-size: .78rem;
    scrollbar-color: var(--inchiostro) #eee;
}
.cronaca h2.battle-history {
    display: inline-block;
    margin: 14px 0 6px;
    padding: 4px 10px 2px;
    background: var(--inchiostro); color: var(--carta);
    border: 0;
    font: 700 .85rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    transform: rotate(-1.5deg);
    box-shadow: 3px 3px 0 rgba(0, 0, 0, .25);
}

/* ---------- Riquadro piccolo: iframe dell'Advance, telefono ----------
   Solo lo schermo, su fondo nero. Lo schermo sta a 22px dall'alto come il
   campo dei replay di Showdown (12px di margine + 9px + 1px di bordo):
   il ritaglio di #replayFrame in matches.html è tarato su quella posizione. */
@media (max-width: 719px) {
    body { min-height: 0; background: #000; overflow: hidden; }
    .replay { display: block; max-width: none; padding: 0; }
    .replay-testa, .cronaca { display: none; }
    .replay-cornice { position: static; padding: 0; border: 0; box-shadow: none; background: none; }
    .replay-cornice::before { display: none; }
    .palco { position: absolute; top: 22px; left: 0; transform-origin: 0 0; }
    /* lo schermo è piccolo: il grande "Play" e il cartello di fine set si riducono, la scritta sotto il Play (c'è già la testata della pagina) sparisce */
    .velo-avvio { gap: 0; }
    .velo-avvio .btn-avvio { padding: 11px 22px 8px; font-size: 1.2rem; box-shadow: 6px 6px 0 var(--inchiostro); }
    .velo-avvio .btn-avvio svg { width: 17px; height: 17px; }
    .velo-avvio p { display: none; }
    .esito-card { padding: 12px 14px 12px; }
    .esito-card h2 { font-size: 1.05rem; }
    .esito-card .btn { margin-top: 10px; padding: 7px 12px 5px; font-size: .75rem; }
}


/* =====================================================
   LO SCHERMO — come .palco in style-battle.css
   ===================================================== */
.palco {
    position: relative;
    width: 640px; height: 360px;
    background: #cfd5da;
    overflow: hidden;
}
.palco .battle { position: absolute; top: 0; left: 0; border: 0; }

/* righe di scansione leggerissime sopra la partita */
.palco::after {
    content: ''; position: absolute; inset: 0; z-index: 12;
    background: repeating-linear-gradient(to bottom, rgba(0, 0, 0, .05) 0 1px, transparent 1px 3px);
    pointer-events: none;
}

.palco .trainer div.teamicons { display: none; }
.palco .trainer-near, .palco .trainer-far2 { bottom: 135px; }
.palco .trainer-far, .palco .trainer-near2 { bottom: 292px; }
.palco .trainer strong {
    display: table;
    margin: 0 auto 6px;
    padding: 4px 7px 2px;
    background: var(--inchiostro); color: var(--carta);
    border: 2px solid var(--carta);
    font: 700 .68rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    transform: rotate(-3deg);
    box-shadow: 3px 3px 0 rgba(0, 0, 0, .35);
}
.palco .rightbar .trainer strong { transform: rotate(3deg); }
.palco .trainer div.trainersprite { opacity: 1; }

/* Il testo di meteo e terreni diventa i cartellini in alto a destra */
.palco .weather em { display: none; }

/* Contatore del turno: adesivo nero (2px più in basso che in battle.html,
   per restare tutto dentro l'inquadratura dell'Advance) */
.palco .turn {
    top: 10px; left: 112px;
    padding: 4px 9px 2px;
    background: var(--inchiostro); color: var(--carta);
    border: 2px solid var(--carta); border-radius: 0;
    font: 700 .95rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    transform: rotate(-3deg);
    box-shadow: 3px 3px 0 rgba(0, 0, 0, .35);
}

/* Barra dei messaggi ("Go! Togekiss!", "It's super effective!"): una fascia piatta e scura, senza bordi né angoli, nel carattere del sito.
   Resta bassa e stretta come quella di Showdown: copre poco campo. Carattere fine (400, il corsivo e il grassetto sono 700: Google Fonts ne dà solo due) e un po' più grande;
   il rientro sotto è minore di quello sopra perché Josefin Sans lascia aria sotto la riga (le discendenti): così il testo risulta al centro. */
.palco .messagebar {
    left: 110px; right: 110px; bottom: 10px;
    padding: 5px 12px 2px;
    background: rgba(0, 0, 0, .88); color: var(--carta);
    border: 0; border-radius: 0; box-shadow: none; text-shadow: none;
    font: 400 12.5px/1.4 'Josefin Sans', sans-serif; letter-spacing: .01em;
}
.palco .messagebar strong { color: var(--carta); font: 700 13px 'Josefin Sans', sans-serif; letter-spacing: .02em; }
.palco .messagebar small { font: 400 11.5px 'Josefin Sans', sans-serif; letter-spacing: .01em; opacity: .9; }

${barreSalute('.palco')}

/* "seeking..." di Showdown: velo crema con l'adesivo nero */
.palco .seeking { z-index: 11; background: rgba(255, 253, 246, .96); }
.palco .seeking strong {
    display: table; margin: 160px auto 0; padding: 6px 13px 4px;
    background: var(--inchiostro); color: var(--carta);
    font: 700 1rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    transform: rotate(-2deg);
}


/* ---------- Effetti di campo: cartellini in alto a destra ---------- */
.effetti {
    position: absolute; top: 12px; right: 114px; z-index: 14;
    max-width: 270px;
    display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px;
    pointer-events: none;
}
.campo-voce {
    display: inline-flex; align-items: baseline; gap: 4px;
    padding: 3px 6px 1px;
    background: var(--crema);
    border: 2px solid var(--inchiostro); box-shadow: 2px 2px 0 var(--inchiostro);
    font: 700 10px/1.2 'Josefin Sans', sans-serif; text-transform: uppercase;
    transform: rotate(1.5deg);
}
.campo-voce:nth-child(even) { transform: rotate(-1.2deg); }
.campo-voce small { font: 600 9px 'Montserrat', sans-serif; text-transform: none; }
.campo-voce.meteo { background: var(--ambra); }
.campo-voce.meteo.annullato { text-decoration: line-through 2px; }
.campo-voce.terreno { background: #d4f7df; }
.campo-voce.campo { background: var(--inchiostro); color: var(--carta); }
.campo-voce.lato-cond.p1 { background: var(--colore-p1); }
.campo-voce.lato-cond.p2 { background: var(--colore-p2); }


/* ---------- Bottoni (come .btn di battle.html) ---------- */
.btn {
    --tilt: -1.5deg;
    position: relative;
    box-sizing: border-box;
    display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    padding: 10px 16px 8px;
    background: var(--carta); color: var(--inchiostro);
    border: var(--bordo); box-shadow: 4px 4px 0 var(--inchiostro);
    font: 700 .85rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    cursor: pointer;
    transform: rotate(var(--tilt));
    transition: transform var(--tempo), box-shadow var(--tempo), background-color var(--tempo), color var(--tempo);
}
.btn:hover { z-index: 2; transform: var(--alza); box-shadow: 7px 7px 0 var(--inchiostro); }
.btn:active { transform: var(--atterra); box-shadow: 0 0 0 var(--inchiostro); }
.btn:focus-visible { outline: 3px dashed var(--inchiostro); outline-offset: 4px; }
.btn.primario { background: var(--conferma); }
.btn.primario:hover { background: var(--conferma-scuro); color: var(--carta); }
.btn svg { display: block; width: 14px; height: 14px; fill: currentColor; }


/* ---------- Avvio: velo con il grande "Play" ---------- */
.velo-avvio {
    position: absolute; inset: 0; z-index: 40;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;
    background: rgba(0, 0, 0, .28);
    cursor: pointer;
}
.velo-avvio .btn-avvio {
    --tilt: -3deg;
    padding: 16px 30px 12px;
    font-size: 1.6rem;
    border: var(--bordo-forte);
    box-shadow: 8px 8px 0 var(--inchiostro);
    background: var(--ambra);
}
.velo-avvio .btn-avvio:hover { box-shadow: 11px 11px 0 var(--inchiostro); }
.velo-avvio .btn-avvio svg { width: 22px; height: 22px; }
/* il "Play" e il "Play (sound off)" del motore di Showdown (.playbutton, dentro la scena) non servono: il replay parte dal nostro velo e dai nostri comandi, e sbucavano da sotto */
.playbutton { display: none !important; }
.velo-avvio p {
    margin: 0; max-width: 380px;
    padding: 5px 11px 3px;
    background: var(--inchiostro); color: var(--carta);
    font: 700 .8rem 'Josefin Sans', sans-serif; text-transform: uppercase; text-align: center;
    transform: rotate(2deg);
}


/* ---------- Fine del set: cartello come .esito-card ---------- */
.esito {
    position: absolute; inset: 0; z-index: 35;
    display: flex; align-items: center; justify-content: center;
    background: rgba(0, 0, 0, .25);
    -webkit-backdrop-filter: blur(3px);
    backdrop-filter: blur(3px);
}
.esito-card {
    box-sizing: border-box; max-width: 370px;
    padding: 20px 22px 18px;
    background: var(--ambra);
    border: var(--bordo-forte); box-shadow: 9px 9px 0 var(--inchiostro);
    text-align: center;
    transform: rotate(-2deg);
    animation: esitoEntra .2s cubic-bezier(.175, .885, .32, 1.275);
}
@keyframes esitoEntra {
    from { opacity: 0; transform: rotate(-2deg) scale(.9) translateY(12px); }
    to   { opacity: 1; transform: rotate(-2deg) scale(1) translateY(0); }
}
.esito-card h2 {
    display: inline-block; margin: 0;
    padding: 6px 14px 4px;
    background: var(--inchiostro); color: var(--carta);
    font: 700 1.35rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    transform: rotate(-2deg);
    box-shadow: 5px 5px 0 rgba(0, 0, 0, .3);
}
.esito-card .btn { margin-top: 16px; }


/* ---------- Comandi: compaiono in pausa o muovendo il mouse ---------- */
.comandi-replay {
    position: absolute; left: 50%; bottom: 10px; z-index: 30;
    box-sizing: border-box;
    width: 396px;
    padding: 8px 10px 9px;
    background: var(--carta);
    border: var(--bordo); box-shadow: 5px 5px 0 var(--inchiostro);
    transform: translateX(-50%) rotate(-1deg);
    opacity: 0; visibility: hidden;
    transition: opacity .18s ease, visibility .18s;
}
.palco.comandi-visibili .comandi-replay { opacity: 1; visibility: visible; }

.barra-turni {
    position: relative;
    height: 10px; margin-bottom: 8px;
    background: var(--carta);
    border: 2px solid var(--inchiostro);
    cursor: pointer;
}
.barra-turni > span { display: block; height: 100%; width: 0; background: var(--ambra); border-right: 2px solid var(--inchiostro); box-sizing: border-box; }
.barra-turni:focus-visible { outline: 3px dashed var(--inchiostro); outline-offset: 3px; }
/* dentro la scocca di matches.html i comandi stanno fuori dallo schermo, sotto la console (la pagina li disegna e li comanda): quelli interni spariscono */
.comandi-fuori .comandi-replay { display: none; }
.campo-fuori .effetti { display: none; }

.riga-comandi { display: flex; align-items: center; gap: 7px; }
.tasto {
    --tilt: -2deg;
    flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center;
    width: 36px; height: 34px; padding: 0;
    background: var(--carta); color: var(--inchiostro);
    border: 2px solid var(--inchiostro); box-shadow: 3px 3px 0 var(--inchiostro);
    font: 700 .8rem 'Josefin Sans', sans-serif; text-transform: uppercase;
    cursor: pointer;
    transform: rotate(var(--tilt));
    transition: transform var(--tempo), box-shadow var(--tempo), background-color var(--tempo);
}
.tasto:nth-child(even) { --tilt: 1.5deg; }
.tasto:hover { transform: var(--alza); box-shadow: 5px 5px 0 var(--inchiostro); }
.tasto:active { transform: var(--atterra); box-shadow: 0 0 0 var(--inchiostro); }
.tasto:focus-visible { outline: 3px dashed var(--inchiostro); outline-offset: 3px; }
.tasto svg { display: block; width: 14px; height: 14px; fill: currentColor; }
.tasto.play { width: 46px; background: var(--ambra); }
.tasto.velocita { width: 40px; padding-top: 3px; }
.contatore-turni {
    flex: 1; text-align: center;
    font: 700 .78rem 'Josefin Sans', sans-serif; text-transform: uppercase; white-space: nowrap;
    padding-top: 2px;
}


/* ---------- Niente hover sui Pokémon ----------
   Showdown mostra una scheda quando si passa col mouse su un Pokémon, sul contatore del turno
   o sulle icone: nei replay non serve e copre il campo. Si staccano anche gli ascoltatori
   (giocaReplay), qui si spegne tutto ciò che potrebbe riceverli. */
.palco .has-tooltip, .palco .tooltips { pointer-events: none; cursor: default; }
#tooltipwrapper { display: none !important; }

/* ---------- Il tema scelto da chi guarda (matches.html lo manda: messaggio "replay-tema") ----------
   Senza messaggio (replay aperto da solo) resta l'aspetto Neubrutal di sopra. Con il messaggio <html> prende data-tema-sito e le variabili --nb-* del sito: angoli, ombre,
   inclinazioni, colori e (con il foglio dei caratteri del tema) i caratteri seguono quelli scelti dal giocatore. */
html[data-tema-sito] {
    --inchiostro: var(--nb-ink); --carta: var(--nb-carta); --crema: var(--nb-carta); --ambra: var(--nb-giallo);
    --conferma: var(--nb-verde); --pericolo: var(--nb-rosso);
}
html[data-tema-sito] :is(.btn, .btn-avvio, .esito-card, .esito-card h2, .comandi-replay, .tasto, .barra-turni, .replay-nome, .replay-info span, .campo-voce,
    .replay-cornice, .cronaca.battle-log, .velo-avvio p, .cronaca h2.battle-history, .palco .seeking strong) { border-radius: var(--nb-raggio, 0px); }
html[data-tema-sito] .barra-turni { overflow: hidden; }
html[data-tema-sito] .replay-cornice { box-shadow: var(--nb-sh-l); }
html[data-tema-sito] .replay-nome { box-shadow: var(--nb-sh-m); transform: rotate(calc(-3deg * var(--nb-rot, 1))); }
html[data-tema-sito] .replay-nome.p2 { transform: rotate(calc(3deg * var(--nb-rot, 1))); }
html[data-tema-sito] .cronaca.battle-log { box-shadow: var(--nb-sh-8); }
html[data-tema-sito] .cronaca h2.battle-history { box-shadow: var(--nb-sh-s); transform: rotate(calc(-1.5deg * var(--nb-rot, 1))); }
html[data-tema-sito] .btn { --tilt: calc(-1.5deg * var(--nb-rot, 1)); box-shadow: var(--nb-sh-4); }
html[data-tema-sito] .btn:hover { box-shadow: var(--nb-sh-8); }
html[data-tema-sito] .btn:active { box-shadow: none; }
html[data-tema-sito] .velo-avvio .btn-avvio { --tilt: calc(-3deg * var(--nb-rot, 1)); box-shadow: var(--nb-sh-8); }
html[data-tema-sito] .velo-avvio .btn-avvio:hover { box-shadow: var(--nb-sh-l); }
html[data-tema-sito] .velo-avvio p { transform: rotate(calc(2deg * var(--nb-rot, 1))); }
html[data-tema-sito] .esito-card { box-shadow: var(--nb-sh-l); transform: rotate(calc(-2deg * var(--nb-rot, 1))); animation-name: esitoEntraTema; }
html[data-tema-sito] .esito-card h2 { box-shadow: var(--nb-sh-titolo); transform: rotate(calc(-2deg * var(--nb-rot, 1))); }
@keyframes esitoEntraTema {
    from { opacity: 0; transform: rotate(calc(-2deg * var(--nb-rot, 1))) scale(.9) translateY(12px); }
    to   { opacity: 1; transform: rotate(calc(-2deg * var(--nb-rot, 1))) scale(1) translateY(0); }
}
html[data-tema-sito] .comandi-replay { box-shadow: var(--nb-sh-m); transform: translateX(-50%) rotate(calc(-1deg * var(--nb-rot, 1))); }
html[data-tema-sito] .tasto { --tilt: calc(-2deg * var(--nb-rot, 1)); box-shadow: var(--nb-sh-s); }
html[data-tema-sito] .tasto:nth-child(even) { --tilt: calc(1.5deg * var(--nb-rot, 1)); }
html[data-tema-sito] .tasto:hover { box-shadow: var(--nb-sh-4); }
html[data-tema-sito] .tasto:active { box-shadow: none; }
html[data-tema-sito] .campo-voce { box-shadow: var(--nb-sh-s); transform: rotate(calc(1.5deg * var(--nb-rot, 1))); }
html[data-tema-sito] .campo-voce:nth-child(even) { transform: rotate(calc(-1.2deg * var(--nb-rot, 1))); }

@media (prefers-reduced-motion: reduce) {
    .btn, .tasto, .comandi-replay { transition: none; }
    .esito-card { animation: none; }
}
`;

    // -------------------------------------------------
    // Icone dei comandi (SVG 16×16)
    // -------------------------------------------------
    const ICONE = {
        play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13l11-6.5z"/></svg>',
        pausa: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 1.5h4v13h-4zM9.5 1.5h4v13h-4z"/></svg>',
        inizio: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2a6 6 0 1 1-5.66 8h2.2A4 4 0 1 0 8 4v2.5L4 3.25 8 0z"/></svg>',
        indietro: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2h2.5v12H2zM14 2v12L5.5 8z"/></svg>',
        avanti: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 2H14v12h-2.5zM2 2v12l8.5-6z"/></svg>',
        audio: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 5.5h3L8 2v12l-4-3.5H1zM10.5 4.6a4.6 4.6 0 0 1 0 6.8l-1-1.1a3.1 3.1 0 0 0 0-4.6zM12.6 2.4a7.6 7.6 0 0 1 0 11.2l-1-1.1a6.1 6.1 0 0 0 0-9z"/></svg>',
        muto: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 5.5h3L8 2v12l-4-3.5H1zM10 5.6l1-1 2 2 2-2 1 1-2 2 2 2-1 1-2-2-2 2-1-1 2-2z"/></svg>',
    };


    // -------------------------------------------------
    // Le immagini dei Pokémon del replay.
    // Viene copiata nel file così com'è (toString): niente variabili esterne. È una funzione a parte per poterla provare senza browser.
    //   - Se la pagina che apre il replay (matches.html) ha le immagini dei Pokémon nel sito (dati.sprites: l'indirizzo della cartella e l'elenco di
    //     quelle che ci sono, scritto dal workflow "Sprites"), il motore le chiede al sito invece che a Showdown: stesso indirizzo della pagina, molto
    //     più veloci e non si impuntano. Quelle che non ci sono restano di Showdown, come prima.
    //   - All'apertura si scaricano tutte quelle che servono (davanti e di schiena, lette dal log), così non compaiono a spizzichi durante la partita.
    //   - Un'immagine che non arriva si riprova: prima passando dal sito a Showdown, poi due volte la stessa (dopo 0,6 s e dopo 1,8 s).
    // -------------------------------------------------
    function immaginiReplay(win, dati) {
        const Dex = win.Dex;
        const doc = win.document;
        const SHOWDOWN_IMMAGINI = 'https://play.pokemonshowdown.com/sprites/';
        const locali = dati.sprites && dati.sprites.base ? dati.sprites : null;
        const percorso = /\/sprites\/(ani|ani-back)\/([a-z0-9-]+)\.gif$/;
        const haGetSpriteData = !!(Dex && typeof Dex.getSpriteData === 'function');

        if (locali && haGetSpriteData && !Dex.getSpriteData.sito) {
            const insiemi = { 'ani': new Set(locali.ani || []), 'ani-back': new Set(locali.back || []) };
            const originale = Dex.getSpriteData;
            Dex.getSpriteData = function () {
                const d = originale.apply(this, arguments);
                try {
                    const m = d && typeof d.url === 'string' ? percorso.exec(d.url) : null;
                    if (m && insiemi[m[1]].has(m[2])) d.url = locali.base + 'sprites/' + m[1] + '/' + m[2] + '.gif';
                } catch (e) { /* resta l'indirizzo di Showdown */ }
                return d;
            };
            Dex.getSpriteData.sito = true;
        }

        // un'immagine che non arriva: il motore non lo sa (e la lascia vuota), qui si riprova. L'evento "error" non risale: si ascolta in cattura
        doc.addEventListener('error', evento => {
            const img = evento.target;
            if (!img || img.tagName !== 'IMG' || !img.src || img.src.indexOf('/sprites/') === -1) return;
            const url = img.src;
            // la copia nel sito non c'è o non arriva: subito Showdown (non conta come tentativo)
            if (locali && url.indexOf(locali.base + 'sprites/') === 0) { img.src = SHOWDOWN_IMMAGINI + url.slice((locali.base + 'sprites/').length); return; }
            const tentativo = Number(img.getAttribute('data-riprova') || 0);
            if (tentativo >= 2) return;
            img.setAttribute('data-riprova', String(tentativo + 1));
            win.setTimeout(() => { img.src = url; }, tentativo === 0 ? 600 : 1800);
        }, true);

        if (!haGetSpriteData) return;
        const nomi = [];
        let gen = 0;
        for (const riga of dati.log) {
            const p = riga.split('|');
            if (p[1] === 'gen') gen = parseInt(p[2], 10) || gen;
            if (['poke', 'switch', 'drag', 'replace', 'detailschange', '-formechange'].indexOf(p[1]) === -1 || !p[3]) continue;
            const nome = p[3].split(',')[0].trim();
            if (nome && nomi.indexOf(nome) === -1) nomi.push(nome);
        }
        const viste = {};
        for (const nome of nomi.slice(0, 40)) {
            for (const davanti of [true, false]) {
                try {
                    const url = Dex.getSpriteData(nome, davanti, { gen: gen || 9 }).url;
                    if (url && !viste[url]) { viste[url] = true; new win.Image().src = url; }
                } catch (e) { /* un nome che il motore non conosce: si salta */ }
            }
        }
    }

    // -------------------------------------------------
    // Codice che gira nella pagina del replay.
    // Viene copiato nel file così com'è (toString): niente variabili esterne.
    // -------------------------------------------------
    function giocaReplay() {
        'use strict';
        const $ = id => document.getElementById(id);
        const dati = JSON.parse($('dati-replay').textContent);
        const radice = document.documentElement;
        const palco = $('palco');
        const ICONE = dati.icone;

        for (const lato of ['p1', 'p2']) {
            if (dati[lato].colore) radice.style.setProperty('--colore-' + lato, dati[lato].colore);
        }

        // --- Scala: nel riquadro piccolo lo schermo prende tutta la larghezza ---
        const piccolo = window.matchMedia('(max-width: 719px)');
        function adatta() {
            if (piccolo.matches) {
                const w = radice.clientWidth || window.innerWidth;
                const s = Math.min(1, w / 640);
                palco.style.transform = 'scale(' + s + ')';
                palco.style.left = Math.max(0, (w - 640 * s) / 2) + 'px';
            } else {
                palco.style.transform = '';
                palco.style.left = '';
            }
        }
        adatta();
        window.addEventListener('resize', adatta);

        function errore(testo) {
            $('btn-avvio').hidden = true;
            $('testo-avvio').textContent = testo;
            $('velo-avvio').hidden = false;
        }

        if (!window.Battle || !window.jQuery) {
            return errore("Showdown's battle engine didn't load. Check your connection and reload.");
        }

        // Immagini dei Pokémon: dal sito se ci sono, scaricate prima di partire, riprovate se non arrivano
        try { immaginiReplay(window, dati); } catch (e) { console.warn(e); }

        // Avatar del sito: un indirizzo d'immagine passa così com'è (come in battle-extra.js)
        const Dex = window.Dex;
        if (Dex && Dex.resolveAvatar && !Dex.resolveAvatar.sito) {
            const risolvi = Dex.resolveAvatar.bind(Dex);
            Dex.resolveAvatar = a => String(a).startsWith('sito:') ? String(a).slice(5) : risolvi(a);
            Dex.resolveAvatar.sito = true;
        }

        let battle;
        try {
            battle = new window.Battle({
                id: dati.id,
                $frame: window.jQuery('#campo'),
                $logFrame: window.jQuery('#log'),
                log: dati.log,
                isReplay: true,
                paused: true,
            });
            battle.isReplay = true;
        } catch (e) {
            console.error(e);
            return errore("This replay couldn't be read.");
        }

        // Illusione svelata durante il Dynamax: il Dynamax resta, ma il client rimette Zoroark in campo di grandezza normale (la grandezza si decide
        // solo quando il Dynamax inizia). Si ridisegna lo sprite come allora (stessa correzione di docs/illusione-client.js nel simulatore).
        try {
            const Lato = battle.p1 && battle.p1.constructor;
            if (Lato && typeof Lato.prototype.replace === 'function' && !Lato.prototype.replace.dynamax) {
                const sostituisci = Lato.prototype.replace;
                Lato.prototype.replace = function (pokemon) {
                    const esito = sostituisci.apply(this, arguments);
                    try {
                        const scena = this.battle && this.battle.scene;
                        if (pokemon && pokemon.volatiles && pokemon.volatiles.dynamax && scena && typeof scena.animTransform === 'function') scena.animTransform(pokemon, true, true);
                    } catch (e) { /* solo grafica */ }
                    return esito;
                };
                Lato.prototype.replace.dynamax = true;
            }
        } catch (e) { /* al peggio resta com'era */ }

        // Niente tooltip al passaggio del mouse sui Pokémon: il motore li aggancia al campo, qui si staccano
        try { battle.scene.tooltips.unlisten(window.jQuery('#campo')); } catch (e) { /* al peggio resta il CSS */ }

        // --- Preferenze del replay (audio, velocità) ---
        const leggi = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
        const scrivi = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* niente */ } };
        const VELOCITA = [
            { etichetta: '1×', fade: 300, mostrato: 1 },
            { etichetta: '2×', fade: 50, mostrato: 1 },
            { etichetta: '3×', fade: 40, mostrato: 1 },
        ];
        let velocita = Math.min(VELOCITA.length - 1, Math.max(0, parseInt(leggi('replaySitoVelocita'), 10) || 0));
        let muto = leggi('replaySitoMuto') === '1';

        function applicaVelocita() {
            const v = VELOCITA[velocita];
            battle.messageFadeTime = v.fade;
            battle.messageShownTime = v.mostrato;
            if (battle.scene && battle.scene.updateAcceleration) battle.scene.updateAcceleration();
            $('btn-velocita').textContent = v.etichetta;
            $('btn-velocita').setAttribute('aria-label', 'Speed ' + v.etichetta);
        }
        function applicaAudio() {
            battle.setMute(muto);
            const b = $('btn-audio');
            b.innerHTML = muto ? ICONE.muto : ICONE.audio;
            b.setAttribute('aria-pressed', muto ? 'false' : 'true');
            b.setAttribute('aria-label', muto ? 'Sound off' : 'Sound on');
        }
        function prossimaVelocita() {
            velocita = (velocita + 1) % VELOCITA.length;
            scrivi('replaySitoVelocita', String(velocita));
            applicaVelocita();
            avvisaGenitore();
        }
        function commutaAudio() {
            muto = !muto;
            scrivi('replaySitoMuto', muto ? '1' : '0');
            applicaAudio();
            avvisaGenitore();
        }
        applicaVelocita();
        applicaAudio();

        // --- Avatar e nomi del sito al posto di quelli di Showdown ---
        function impostaAvatar() {
            for (const lato of ['p1', 'p2']) {
                const side = battle[lato];
                if (!side) continue;
                const scelto = dati[lato].avatar;
                const voluto = !scelto ? 'unknown' : /[/.]/.test(scelto) ? 'sito:' + scelto : scelto;
                if (side.avatar !== voluto) {
                    side.setAvatar(voluto);
                    if (battle.scene && battle.scene.updateSidebar) battle.scene.updateSidebar(side);
                }
            }
        }

        // --- Meteo, terreni, Trick Room e condizioni dei lati (come #cab-campo) ---
        const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        function turniRimasti(min, max) {
            if (min && max && min !== max) return min + ' or ' + max + ' turns';
            const n = min || max;
            return n ? n + (n === 1 ? ' turn' : ' turns') : '';
        }
        function nomeMossa(nome) {
            try { return battle.dex.moves.get(nome).name || nome; } catch (e) { return nome; }
        }
        // Dentro la scocca del Game Boy (matches.html) i cartellini del campo stanno fuori dallo schermo, sopra la console, per non coprire le
        // barre della salute: il replay manda alla pagina le voci (con i colori dei due lati) e, appena la pagina risponde "campo-fuori", toglie i suoi.
        let ultimeVoci = [];
        function inviaCampo(voci) {
            ultimeVoci = voci;
            if (window.parent === window) return;
            const stile = getComputedStyle(document.documentElement);
            const colori = { p1: stile.getPropertyValue('--colore-p1').trim(), p2: stile.getPropertyValue('--colore-p2').trim() };
            try { window.parent.postMessage({ tipo: 'replay-campo', voci, colori }, '*'); } catch (e) { /* la pagina non ascolta */ }
        }
        function aggiornaCampo() {
            const box = $('effetti');
            const voci = [];
            if (battle.weather) {
                let nome = battle.weather;
                try { nome = window.BattleTextParser.weatherName(battle.weather) || nome; } catch (e) { /* nome grezzo */ }
                let annullato = false;
                try { annullato = !!battle.abilityActive(['Air Lock', 'Cloud Nine']); } catch (e) { /* no */ }
                voci.push({ classe: 'meteo' + (annullato ? ' annullato' : ''), nome, turni: turniRimasti(battle.weatherMinTimeLeft, battle.weatherTimeLeft) });
            }
            for (const [nome, min, max] of battle.pseudoWeather || []) {
                voci.push({ classe: /terrain/i.test(nome) ? 'terreno' : 'campo', nome: nomeMossa(nome), turni: turniRimasti(min, max) });
            }
            for (const lato of ['p1', 'p2']) {
                const condizioni = (battle[lato] && battle[lato].sideConditions) || {};
                for (const [nome, livelli, min, max] of Object.values(condizioni)) {
                    voci.push({
                        classe: 'lato-cond ' + lato,
                        nome: nomeMossa(nome) + (livelli > 1 ? ' ×' + livelli : ''),
                        turni: turniRimasti(min, max),
                        di: dati[lato].nome,
                    });
                }
            }
            const firma = JSON.stringify(voci);
            if (box.dataset.firma === firma) return;
            box.dataset.firma = firma;
            inviaCampo(voci);
            box.innerHTML = voci.map(v =>
                '<span class="campo-voce ' + v.classe + '"' + (v.di ? ' title="' + esc(v.di) + '\'s side"' : '') + '>' +
                esc(v.nome) + (v.turni ? '<small>' + esc(v.turni) + '</small>' : '') + '</span>').join('');
        }

        // --- Le squadre: chi è sceso in campo e chi è andato KO, fino al punto in cui è il replay (si ricava dalle righe del log già eseguite) ---
        // Alla pagina che contiene il replay (matches.html) si manda, per ogni lato, l'elenco dei Pokémon: { s: specie, st: 0 non ancora sceso | 1 sceso in campo | 2 KO }.
        const baseSpecie = t => String(t || '').split(',')[0].trim();
        const chiaveSpecie = t => baseSpecie(t).split('-')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
        const idSquadra = t => baseSpecie(t).toLowerCase().replace(/[^a-z0-9]/g, '');      // con la forma: "Rotom-Wash" → rotomwash
        let ultimeSquadre = '';
        function calcolaSquadre() {
            const coda = battle.stepQueue || [];
            const fine = Math.min(Math.max(0, battle.currentStep || 0), coda.length);
            const lati = { p1: { rosa: [], per: {} }, p2: { rosa: [], per: {} } };
            for (let i = 0; i < fine; i++) {
                const riga = coda[i];
                if (typeof riga !== 'string' || riga[0] !== '|') continue;
                const parti = riga.split('|');
                const cmd = parti[1];
                if (cmd === 'poke') {
                    const l = lati[parti[2]];
                    if (l) l.rosa.push({ s: baseSpecie(parti[3]).replace(/-\*$/, ''), st: 0 });
                } else if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace' || cmd === 'faint') {
                    const m = /^(p[12])[a-d]?: (.*)$/.exec(parti[2] || '');
                    const l = m && lati[m[1]];
                    if (!l) continue;
                    let voce = l.per[m[2]];
                    if (!voce && cmd !== 'faint') {
                        const specie = baseSpecie(parti[3]);
                        // prima per nome esatto (con quattro Rotom di forme diverse non si scambiano), poi per specie (Urshifu-* della presentazione → Urshifu-Rapid-Strike)
                        voce = l.rosa.find(r => r.st === 0 && idSquadra(r.s) === idSquadra(specie))
                            || l.rosa.find(r => r.st === 0 && chiaveSpecie(r.s) === chiaveSpecie(specie));
                        if (!voce) { voce = { s: specie, st: 0 }; l.rosa.push(voce); }
                        l.per[m[2]] = voce;
                    }
                    if (!voce) continue;
                    if (cmd === 'faint') voce.st = 2;
                    else { voce.s = baseSpecie(parti[3]) || voce.s; voce.st = Math.max(voce.st, 1); }
                }
            }
            return Object.assign({ p1: lati.p1.rosa, p2: lati.p2.rosa }, portatiDelSet());
        }
        // Chi è sceso in campo in un momento qualsiasi del set (anche dopo il punto in cui è il replay) e quanti ne portava ognuno (|teamsize|): servono alla pagina per tenere
        // nell'intestazione solo i Pokémon portati. Si ricalcola solo se la coda è cambiata.
        let cachePortati = null;
        function portatiDelSet() {
            const coda = battle.stepQueue || [];
            if (cachePortati && cachePortati.n === coda.length) return cachePortati.v;
            const scesi = { p1: [], p2: [] }, dim = { p1: 0, p2: 0 };
            for (const riga of coda) {
                if (typeof riga !== 'string' || riga[0] !== '|') continue;
                const parti = riga.split('|');
                const cmd = parti[1];
                if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
                    const m = /^(p[12])[a-d]?: /.exec(parti[2] || '');
                    const nome = m && baseSpecie(parti[3]);
                    if (nome && scesi[m[1]].indexOf(nome) < 0) scesi[m[1]].push(nome);
                } else if (cmd === 'teamsize' && dim[parti[2]] !== undefined) dim[parti[2]] = parseInt(parti[3], 10) || 0;
            }
            cachePortati = { n: coda.length, v: { scesi, dim } };
            return cachePortati.v;
        }
        // ogni replay (ogni set) ha il suo identificativo: la pagina capisce da lì che è cambiato il set e azzera le file dell'intestazione costruite dal replay (Random)
        const ID_DOC = Math.random().toString(36).slice(2) + Date.now().toString(36);
        function inviaSquadre() {
            if (window.parent === window) return;
            const squadre = calcolaSquadre();
            const firma = JSON.stringify(squadre);
            if (firma === ultimeSquadre) return;
            ultimeSquadre = firma;
            try { window.parent.postMessage({ tipo: 'replay-squadre', doc: ID_DOC, p1: squadre.p1, p2: squadre.p2, scesi: squadre.scesi, dim: squadre.dim }, '*'); } catch (e) { /* la pagina non ascolta */ }
        }

        // --- Comandi ---
        const totaleTurni = dati.turni;
        const inPausa = () => battle.paused || !!(battle.ended && battle.atQueueEnd);
        function aggiornaComandi() {
            const ferma = inPausa();
            const play = $('btn-play');
            play.innerHTML = ferma ? ICONE.play : ICONE.pausa;
            play.setAttribute('aria-label', ferma ? 'Play' : 'Pause');

            // La barra conta i turni conclusi: all'inizio del turno N ne sono finiti N - 1
            const turno = Math.max(0, battle.turn);
            const finito = battle.ended && battle.atQueueEnd;
            const fatto = finito ? 1 : totaleTurni ? Math.min(1, Math.max(0, turno - 1) / totaleTurni) : 0;
            $('avanzamento').style.width = (fatto * 100) + '%';
            const barra = $('barra-turni');
            barra.setAttribute('aria-valuenow', String(turno));
            barra.setAttribute('aria-valuetext', 'Turn ' + turno + ' of ' + totaleTurni);
            $('contatore-turni').textContent = turno ? 'Turn ' + turno + ' / ' + totaleTurni : dati.etichettaInizio;

            palco.classList.toggle('in-pausa', !!ferma);
            mostraComandi();
            avvisaGenitore();
        }

        // Dentro la scocca del Game Boy (matches.html) i comandi stanno fuori dallo schermo, sotto la console: il replay dice alla pagina in che
        // stato è (in pausa o no, la velocità, il suono) e la pagina gli manda i comandi (play, indietro, avanti, da capo, velocità, suono).
        // La pagina, appena sente il replay, risponde "comandi-fuori": solo allora i comandi interni spariscono (con una pagina che non sa
        // nulla di tutto questo, per esempio un replay aperto da solo, restano quelli interni).
        let ultimoAvviso = '';
        function avvisaGenitore() {
            if (window.parent === window) return;
            const messaggio = { tipo: 'replay-stato', inPausa: inPausa(), velocita: VELOCITA[velocita].etichetta, muto, turno: Math.max(0, battle.turn), turni: totaleTurni };
            const chiave = JSON.stringify(messaggio);
            if (chiave === ultimoAvviso) return;
            ultimoAvviso = chiave;
            try { window.parent.postMessage(messaggio, '*'); } catch (e) { /* la pagina non ascolta */ }
        }

        let timerComandi = null;
        function mostraComandi() {
            if (!$('velo-avvio').hidden) { palco.classList.remove('comandi-visibili'); return; }
            palco.classList.add('comandi-visibili');
            clearTimeout(timerComandi);
            timerComandi = setTimeout(() => {
                const fermo = palco.classList.contains('in-pausa');
                const sopra = $('comandi-replay').matches(':hover, :focus-within');
                if (!fermo && !sopra) palco.classList.remove('comandi-visibili');
            }, 2200);
        }

        let timerEsito = null;
        function aggiornaEsito() {
            clearTimeout(timerEsito);
            if (!(battle.ended && battle.atQueueEnd)) { $('esito').hidden = true; return; }
            if (!$('esito').hidden) return;
            // un attimo per vedere l'ultimo KO prima del cartello
            timerEsito = setTimeout(() => {
                if (battle.ended && battle.atQueueEnd) $('esito').hidden = false;
            }, 900);
        }

        function aggiorna() {
            impostaAvatar();
            aggiornaCampo();
            inviaSquadre();
            aggiornaComandi();
            aggiornaEsito();
        }

        function avvia() {
            $('velo-avvio').hidden = true;
            if (battle.ended && battle.atQueueEnd) battle.reset();
            battle.play();
            aggiorna();
        }
        function playPausa() {
            if (!$('velo-avvio').hidden) return avvia();
            if (battle.ended && battle.atQueueEnd) { battle.reset(); battle.play(); return; }
            if (battle.paused) battle.play(); else battle.pause();
        }
        function daCapo() {
            $('velo-avvio').hidden = true;
            $('esito').hidden = true;
            battle.reset();
            battle.play();
        }
        function spostaTurno(delta) {
            $('velo-avvio').hidden = true;
            battle.seekBy(delta);
        }

        $('velo-avvio').addEventListener('click', avvia);
        $('btn-play').addEventListener('click', playPausa);
        $('btn-inizio').addEventListener('click', daCapo);
        $('btn-indietro').addEventListener('click', () => spostaTurno(-1));
        $('btn-avanti').addEventListener('click', () => spostaTurno(1));
        $('btn-ancora').addEventListener('click', daCapo);
        $('btn-velocita').addEventListener('click', prossimaVelocita);
        $('btn-audio').addEventListener('click', commutaAudio);

        // Un turno preciso (un link "guarda il turno 12", un momento chiave): all'inizio di quel turno, oltre l'ultimo in fondo al set; è la stessa via della barra
        function vaiATurno(n) {
            if (!Number.isFinite(n) || n < 0) return;
            $('velo-avvio').hidden = true;
            battle.seekTurn(totaleTurni && n > totaleTurni ? Infinity : Math.floor(n));
        }

        // Barra dei turni: un clic porta lì (in fondo = fine del set)
        const barra = $('barra-turni');
        function vaiAFrazione(frazione) {
            if (!totaleTurni) return;
            const conclusi = Math.round(Math.min(1, Math.max(0, frazione)) * totaleTurni);
            $('velo-avvio').hidden = true;
            battle.seekTurn(conclusi >= totaleTurni ? Infinity : conclusi === 0 ? 0 : conclusi + 1);
        }
        barra.addEventListener('click', e => {
            const r = barra.getBoundingClientRect();
            vaiAFrazione((e.clientX - r.left) / r.width);
        });

        // I comandi che arrivano dalla pagina che contiene il replay (matches.html), quando li disegna lei fuori dalla scocca
        const COMANDI = {
            play: playPausa, indietro: () => spostaTurno(-1), avanti: () => spostaTurno(1),
            inizio: daCapo, velocita: prossimaVelocita, audio: commutaAudio,
        };
        window.addEventListener('message', e => {
            if (e.source !== window.parent || !e.data || typeof e.data !== 'object') return;
            if (e.data.tipo === 'replay-tema') applicaTemaSito(e.data);
            else if (e.data.tipo === 'replay-comandi-fuori') document.documentElement.classList.add('comandi-fuori');
            else if (e.data.tipo === 'replay-campo-fuori') { document.documentElement.classList.add('campo-fuori'); inviaCampo(ultimeVoci); }
            else if (e.data.tipo === 'replay-comando' && e.data.comando === 'turno') vaiATurno(Number(e.data.valore));
            else if (e.data.tipo === 'replay-comando' && Object.prototype.hasOwnProperty.call(COMANDI, e.data.comando)) COMANDI[e.data.comando]();
        });
        // il tema del giocatore: si chiede alla pagina che contiene il replay (se non risponde resta l'aspetto di sempre)
        function applicaTemaSito(dati) {
            const radice = document.documentElement;
            const variabili = dati.variabili && typeof dati.variabili === 'object' ? dati.variabili : {};
            for (const nome of Object.keys(variabili)) {
                if (/^--nb-[a-z0-9-]+$/.test(nome) && typeof variabili[nome] === 'string' && variabili[nome].length < 300) radice.style.setProperty(nome, variabili[nome]);
            }
            if (typeof dati.caratteri === 'string' && /^https?:\/\/[^\s"'<>]+\.css$/.test(dati.caratteri) && !document.getElementById('tema-caratteri')) {
                const l = document.createElement('link');
                l.id = 'tema-caratteri'; l.rel = 'stylesheet'; l.href = dati.caratteri;
                document.head.appendChild(l);
            }
            radice.setAttribute('data-tema-sito', String(dati.tema || '1').replace(/[^a-z0-9-]/gi, '').slice(0, 20) || '1');
        }
        if (window.parent && window.parent !== window) { try { window.parent.postMessage({ tipo: 'replay-tema-chiedi' }, '*'); } catch (e) { /* la pagina non ascolta */ } }
        ultimoAvviso = '';
        aggiornaComandi();
        barra.addEventListener('keydown', e => {
            if (e.key === 'ArrowLeft') { e.preventDefault(); spostaTurno(-1); }
            if (e.key === 'ArrowRight') { e.preventDefault(); spostaTurno(1); }
        });

        // Tastiera: spazio = play/pausa, frecce = turno prima/dopo.
        // Su un bottone lo spazio lo preme già il browser; la barra ha le sue frecce.
        document.addEventListener('keydown', e => {
            const su = sel => !!(e.target && e.target.closest && e.target.closest(sel));
            if (e.key === ' ' || e.key === 'k') {
                if (su('button, input, textarea')) return;
                e.preventDefault();
                playPausa();
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                if (su('[role="slider"], input, textarea')) return;
                spostaTurno(e.key === 'ArrowLeft' ? -1 : 1);
            }
            mostraComandi();
        });

        palco.addEventListener('mousemove', mostraComandi);
        palco.addEventListener('touchstart', mostraComandi, { passive: true });
        $('comandi-replay').addEventListener('focusin', mostraComandi);

        battle.subscribe(aggiorna);
        setInterval(() => { impostaAvatar(); aggiornaCampo(); inviaSquadre(); }, 400);
        aggiorna();
    }


    // -------------------------------------------------
    // Utilità per costruire il file
    // -------------------------------------------------
    const escHtml = t => String(t == null ? '' : t).replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // JSON sicuro dentro <script>: niente "</script>" né separatori di riga JS
    const jsonInScript = v => JSON.stringify(v)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');

    function righeDi(log) {
        const testo = Array.isArray(log) ? log.join('\n') : String(log || '');
        return testo.split('\n').map(r => r.replace(/\r$/, '')).filter(r => r.startsWith('|') && !r.startsWith('|debug|'));
    }

    // Avatar: nome di un allenatore di Showdown (es. "cynthia") oppure immagine.
    // Un percorso relativo (es. "immagini/avatar/didi.png") si risolve sul sito,
    // perché il file del replay vive su Storage e non accanto alle pagine.
    function risolviAvatar(avatar, sito) {
        const a = String(avatar || '').trim();
        if (!a) return '';
        if (!/[/.]/.test(a)) return a;
        if (/^(https?:)?\/\//i.test(a) || a.startsWith('data:')) return a;
        if (!sito) return '';
        try { return new URL(a, sito.endsWith('/') ? sito : sito + '/').href; } catch (e) { return ''; }
    }

    // Numero stabile per il replay: Showdown ne ricava lo sfondo del campo
    function numeroDi(testo) {
        let h = 0;
        for (let i = 0; i < testo.length; i++) h = (h * 31 + testo.charCodeAt(i)) >>> 0;
        return (h % 999999) + 1;
    }

    function giocatore(dato, righe, lato) {
        const g = typeof dato === 'string' ? { nome: dato } : (dato || {});
        const riga = righe.find(r => r.startsWith(`|player|${lato}|`));
        const daLog = riga ? riga.split('|')[3] : '';
        return { nome: g.nome || daLog || lato.toUpperCase(), colore: g.colore || '', avatar: g.avatar || '' };
    }


    /**
     * HTML del replay di UN set.
     *
     *  log        righe pubbliche del set (array o stringa con "\n"): le stesse che
     *             finivano in <script class="battle-log-data"> del replay di Showdown,
     *             ma NON passate per la sostituzione "/" → "\/" di Showdown
     *  p1, p2     nome del giocatore, oppure { nome, colore, avatar }
     *             (colore = players/{id}/info/color; avatar come in battle.html)
     *  etichetta  categoria del match (es. "VGC"), per la testata
     *  match, set numeri del match e del set
     *  sito       indirizzo del sito (es. "https://pokemonsuite-didi-lu.web.app"):
     *             serve solo per gli avatar con un percorso relativo
     *  motore     (solo da matches.html, dove il replay si apre nella pagina stessa) { stili: {indirizzo: testo del CSS}, script: {indirizzo: blob:...} }:
     *             il motore di Showdown già scaricato e tenuto dal browser. Quello che c'è si mette nel file al posto del <link>/<script> verso
     *             play.pokemonshowdown.com, quello che manca si chiede a Showdown come sempre
     *  sprites    (idem) { base, ani, back }: l'indirizzo della cartella del sito e le immagini dei Pokémon che ci sono (vedi immaginiReplay)
     */
    /**
     * I momenti chiave di un set, dal log: solo fatti sui Pokémon rimasti in campo dopo ogni KO (i Pokémon portati sono quelli di |teamsize|, o tutta la squadra).
     *   - 'primo': il primo KO;  - 'sorpasso': chi era dietro (o pari) passa avanti;  - 'rimonta': il punto più basso di chi poi ha vinto, se era sotto di 2 o più;
     *   - 'ultimo': chi ha vinto è rimasto con l'ultimo Pokémon;  - 'fine': l'ultimo KO.
     * Restituisce [{ turno, tipo, testo }] in ordine di turno, uno per turno (se più momenti cadono nello stesso turno vale il più importante e i testi si uniscono).
     * `nomi` ({ p1, p2 }) serve solo se il log non ha le righe |player|.
     */
    function momentiChiave(righe, nomi = {}) {
        const nome = { p1: String(nomi.p1 || 'P1'), p2: String(nomi.p2 || 'P2') };
        const taglia = { p1: 0, p2: 0 }, conTeamsize = { p1: false, p2: false }, ko = { p1: 0, p2: 0 };
        const eventi = [];     // { turno, lato, vivi: { p1, p2 } } dopo ogni KO
        let turno = 0, vincitore = '';
        for (const riga of Array.isArray(righe) ? righe : []) {
            const p = String(riga).split('|');
            const lato = /^p[12]/.test(p[2] || '') ? p[2].slice(0, 2) : '';
            if (p[1] === 'player' && lato && p[3]) nome[lato] = p[3];
            else if (p[1] === 'poke' && lato && !conTeamsize[lato]) taglia[lato]++;
            else if (p[1] === 'teamsize' && lato) { taglia[lato] = parseInt(p[3], 10) || taglia[lato]; conTeamsize[lato] = true; }
            else if (p[1] === 'turn') turno = parseInt(p[2], 10) || turno;
            else if (p[1] === 'win') vincitore = p.slice(2).join('|');
            else if (p[1] === 'faint' && lato && turno) {
                ko[lato]++;
                eventi.push({ turno, lato, vivi: { p1: taglia.p1 - ko.p1, p2: taglia.p2 - ko.p2 } });
            }
        }
        if (!eventi.length || !taglia.p1 || !taglia.p2) return [];

        const vince = vincitore === nome.p1 ? 'p1' : vincitore === nome.p2 ? 'p2' : '';
        const perTurno = new Map();     // turno -> [{ tipo, testo }]
        const segna = (t, tipo, testo) => { if (!perTurno.has(t)) perTurno.set(t, []); perTurno.get(t).push({ tipo, testo }); };
        const dopo = e => Math.sign(e.vivi.p1 - e.vivi.p2);

        segna(eventi[0].turno, 'primo', 'First KO');
        let ultimoVantaggio = 0;       // chi era avanti l'ultima volta che qualcuno lo era: 1 = p1, -1 = p2
        eventi.forEach((e, i) => {
            const v = dopo(e);
            if (v === 0) return;
            // l'ultimo KO di un set deciso lo racconta già "Final KO": non è anche un sorpasso
            if (ultimoVantaggio !== 0 && v !== ultimoVantaggio && !(vince && i === eventi.length - 1)) segna(e.turno, 'sorpasso', `${nome[v > 0 ? 'p1' : 'p2']} takes the lead`);
            ultimoVantaggio = v;
        });
        if (vince) {
            const altro = vince === 'p1' ? 'p2' : 'p1';
            let peggiore = null, ultimoRimasto = null;
            for (const e of eventi) {
                const sotto = e.vivi[altro] - e.vivi[vince];
                if (sotto >= 2 && (!peggiore || sotto > peggiore.sotto)) peggiore = { turno: e.turno, sotto };
                if (!ultimoRimasto && e.vivi[vince] === 1 && e.vivi[altro] >= 1) ultimoRimasto = e.turno;
            }
            if (peggiore) segna(peggiore.turno, 'rimonta', `${nome[vince]} down ${peggiore.sotto}`);
            if (ultimoRimasto) segna(ultimoRimasto, 'ultimo', `${nome[vince]}'s last Pokémon`);
            segna(eventi[eventi.length - 1].turno, 'fine', 'Final KO');
        }
        const PESO = { fine: 5, rimonta: 4, sorpasso: 3, ultimo: 2, primo: 1 };
        return [...perTurno.entries()].sort((a, b) => a[0] - b[0]).map(([t, tutte]) => {
            // se nel turno finisce il set, "primo KO" non aggiunge nulla (un set di un solo KO)
            const voci = tutte.some(v => v.tipo === 'fine') ? tutte.filter(v => v.tipo !== 'primo') : tutte;
            voci.sort((a, b) => PESO[b.tipo] - PESO[a.tipo]);
            return { turno: t, tipo: voci[0].tipo, testo: voci.map(v => v.testo).join(' · ') };
        });
    }

    function creaReplayHtml({ log, p1, p2, etichetta = '', match = '', set = '', sito = '', motore = null, sprites = null } = {}) {
        const righe = righeDi(log);
        if (!righe.length) throw new Error('creaReplayHtml: il log del set è vuoto');

        const g1 = giocatore(p1, righe, 'p1');
        const g2 = giocatore(p2, righe, 'p2');
        g1.avatar = risolviAvatar(g1.avatar, sito);
        g2.avatar = risolviAvatar(g2.avatar, sito);

        const vittoria = righe.find(r => r.startsWith('|win|'));
        const pareggio = righe.includes('|tie');
        const vincitore = vittoria ? vittoria.slice(5) : '';
        const setTesto = set ? `set ${set}` : 'the set';
        const titoloEsito = vincitore ? `${vincitore} wins ${setTesto}` : pareggio ? `${setTesto} is a tie` : 'Replay over';

        const info = [etichetta, match ? `Match ${match}` : '', set ? `Set ${set}` : ''].filter(Boolean);
        const titolo = `${g1.nome} vs ${g2.nome}${set ? ` · Set ${set}` : ''} | Poké-Tournament replay`;

        const dati = {
            id: `replay-sito-${numeroDi(righe.join('\n'))}`,
            log: righe,
            turni: righe.filter(r => r.startsWith('|turn|')).length,
            etichettaInizio: righe.some(r => r.startsWith('|teampreview')) ? 'Team preview' : 'Start',
            p1: g1,
            p2: g2,
            icone: { play: ICONE.play, pausa: ICONE.pausa, audio: ICONE.audio, muto: ICONE.muto },
        };
        if (sprites && typeof sprites.base === 'string' && sprites.base) {
            dati.sprites = { base: sprites.base, ani: Array.isArray(sprites.ani) ? sprites.ani : [], back: Array.isArray(sprites.back) ? sprites.back : [] };
        }

        const proprio = motore || {};
        const stili = STILI.map(s => {
            const url = SHOWDOWN + s;
            const css = proprio.stili && proprio.stili[url];
            return typeof css === 'string' && css ? `<style data-origine="${url}">${css.replace(/<\/style/gi, '<\\/style')}</style>` : `<link rel="stylesheet" href="${url}">`;
        }).join('\n');
        const script = SCRIPT.map(s => {
            const url = SHOWDOWN + s;
            const locale = proprio.script && proprio.script[url];
            return `<script src="${typeof locale === 'string' && locale.startsWith('blob:') ? locale : url}"></script>`;
        }).join('\n');
        const codice = `${immaginiReplay.toString()}\n(${giocaReplay.toString()})();`;

        return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Poke-Tournament replay 1">
<title>${escHtml(titolo)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<!-- i caratteri non bloccano la pagina: un foglio di stile in testa ferma anche gli script che lo seguono -->
<link href="https://fonts.googleapis.com/css2?family=Josefin+Sans:wght@400;700&family=Montserrat:wght@400;600;700;800&display=swap" rel="stylesheet" media="print" onload="this.media='all'">
<!-- Motore grafico di Pokémon Showdown (la parte battle-* del client è sotto licenza MIT) -->
${stili}
<style>${CSS}</style>
<script>window.exports = window;</script>
${script}
</head>
<body>
<main class="replay">
    <header class="replay-testa">
        <h1 class="replay-titolo">
            <span class="replay-nome p1">${escHtml(g1.nome)}</span>
            <span class="replay-vs">vs</span>
            <span class="replay-nome p2">${escHtml(g2.nome)}</span>
        </h1>
        ${info.length ? `<div class="replay-info">${info.map(t => `<span>${escHtml(t)}</span>`).join('')}</div>` : ''}
    </header>

    <div class="replay-cornice">
        <section class="palco" id="palco" aria-label="Battle replay">
            <div id="campo"></div>
            <div class="effetti" id="effetti" aria-label="Field effects"></div>

            <div class="comandi-replay" id="comandi-replay" aria-label="Replay controls">
                <div class="barra-turni" id="barra-turni" role="slider" tabindex="0" aria-label="Turn"
                     aria-valuemin="0" aria-valuemax="${dati.turni}" aria-valuenow="0"><span id="avanzamento"></span></div>
                <div class="riga-comandi">
                    <button type="button" class="tasto" id="btn-inizio" aria-label="Watch from the start" title="From the start">${ICONE.inizio}</button>
                    <button type="button" class="tasto" id="btn-indietro" aria-label="Previous turn" title="Previous turn">${ICONE.indietro}</button>
                    <button type="button" class="tasto play" id="btn-play" aria-label="Play">${ICONE.play}</button>
                    <button type="button" class="tasto" id="btn-avanti" aria-label="Next turn" title="Next turn">${ICONE.avanti}</button>
                    <span class="contatore-turni" id="contatore-turni" aria-live="polite">${dati.etichettaInizio}</span>
                    <button type="button" class="tasto velocita" id="btn-velocita" title="Speed">1×</button>
                    <button type="button" class="tasto" id="btn-audio" title="Sound">${ICONE.audio}</button>
                </div>
            </div>

            <div class="esito" id="esito" aria-live="polite" hidden>
                <div class="esito-card">
                    <h2>${escHtml(titoloEsito)}</h2>
                    <div><button type="button" class="btn primario" id="btn-ancora">${ICONE.inizio} Watch again</button></div>
                </div>
            </div>

            <div class="velo-avvio" id="velo-avvio">
                <button type="button" class="btn btn-avvio" id="btn-avvio">${ICONE.play} Play</button>
                <p id="testo-avvio">${escHtml(info.length ? info.join(' / ') : `${g1.nome} vs ${g2.nome}`)}</p>
            </div>
        </section>
    </div>

    <aside class="cronaca battle-log" id="log" aria-label="Battle log"></aside>
</main>
<script type="application/json" id="dati-replay">${jsonInScript(dati)}</script>
<script>${codice}</script>
</body>
</html>
`;
    }

    // -------------------------------------------------
    // Replay di Showdown caricati a mano (matches.html)
    // -------------------------------------------------
    const MARCA_ADATTATO = 'sito-replay-adattato';

    /**
     * Prende l'HTML di un replay scaricato da Showdown (quello che si carica a mano nell'admin)
     * e ci aggiunge due cose, così si vede come i replay del simulatore del sito:
     *   - le barre della salute del sito (le stesse di battle.html);
     *   - niente scheda al passaggio del mouse sui Pokémon.
     * Il resto del file non si tocca. Si può chiamare più volte: la seconda non fa nulla.
     * Se il testo non è un replay (o è vuoto) lo restituisce com'è.
     */
    function adattaReplayShowdown(html) {
        const testo = String(html == null ? '' : html);
        if (!testo.trim() || testo.indexOf(MARCA_ADATTATO) !== -1) return testo;
        if (!/battle-log-data|replay-embed|class="battle"/i.test(testo)) return testo;   // non sembra un replay

        const aggiunta = `
<!-- ${MARCA_ADATTATO}: barre della salute del sito, niente scheda al passaggio del mouse -->
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Josefin+Sans:wght@400;700&family=Montserrat:wght@400;600;700&display=swap" rel="stylesheet">
<style id="${MARCA_ADATTATO}">
:root {
    --inchiostro: #000; --carta: #fff; --crema: #fffdf6; --ambra: #ffbd44;
    --conferma: #09ca49; --conferma-scuro: #056425; --pericolo: #ea1818;
}
${barreSalute('.battle')}
/* Niente hover sui Pokémon */
.battle .has-tooltip, .battle .tooltips { pointer-events: none !important; cursor: default !important; }
#tooltipwrapper { display: none !important; }
</style>
`;
        // in fondo alla pagina: dopo il CSS di Showdown, che a parità di peso perde
        if (/<\/body\s*>/i.test(testo)) return testo.replace(/<\/body\s*>/i, () => aggiunta + '</body>');
        if (/<\/html\s*>/i.test(testo)) return testo.replace(/<\/html\s*>/i, () => aggiunta + '</html>');
        return testo + aggiunta;
    }

    // -------------------------------------------------
    // Riaprire un replay già salvato (matches.html)
    // -------------------------------------------------
    const decodifica = t => String(t).replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': '\'' }[e]));
    const SOLO_TESTO = v => (typeof v === 'string' ? v : '');
    // l'avatar è una parola di Showdown ("cynthia") o l'indirizzo di un'immagine: altro (virgolette, javascript:...) non entra nel file
    const avatarSicuro = v => { const a = SOLO_TESTO(v).trim(); return /^[a-z0-9-]*$/i.test(a) || /^https?:\/\/[^\s"'()<>\\]+$/i.test(a) ? a : ''; };
    const coloreSicuro = v => (/^#[0-9a-f]{3,8}$/i.test(SOLO_TESTO(v)) ? v : '');
    const MASSIMO_RIGHE = 20000;

    /**
     * I dati di un replay creato da creaReplayHtml (il file salvato su Storage): il log, i due giocatori e la testata (categoria, match, set), oppure null se
     * il testo non è uno di quei replay (per esempio un replay scaricato da Showdown). Serve a matches.html per riaprirlo nella pagina del sito, con il
     * motore e le immagini già in cache, invece che nel file: dal file si prende solo il contenuto, mai codice, che resta quello di questo modulo.
     */
    function leggiReplay(html) {
        const testo = String(html == null ? '' : html);
        const m = /<script type="application\/json" id="dati-replay">([\s\S]*?)<\/script>/.exec(testo);
        if (!m) return null;
        let dati;
        try { dati = JSON.parse(m[1]); } catch (e) { return null; }
        if (!dati || !Array.isArray(dati.log) || !dati.log.length || dati.log.length > MASSIMO_RIGHE || !dati.log.every(r => typeof r === 'string')) return null;
        const giocatoreDa = g => ({ nome: SOLO_TESTO(g && g.nome).slice(0, 60), colore: coloreSicuro(g && g.colore), avatar: avatarSicuro(g && g.avatar) });

        // la testata: <span>Little Cup</span><span>Match 1</span><span>Set 2</span>
        const info = /<div class="replay-info">([\s\S]*?)<\/div>/.exec(testo);
        let etichetta = '', match = '', set = '';
        for (const v of info ? [...info[1].matchAll(/<span>([\s\S]*?)<\/span>/g)].map(x => decodifica(x[1])) : []) {
            const nm = /^Match (\S+)$/.exec(v);
            const ns = /^Set (\S+)$/.exec(v);
            if (nm) match = nm[1]; else if (ns) set = ns[1]; else if (!etichetta) etichetta = v;
        }
        return { log: dati.log, p1: giocatoreDa(dati.p1), p2: giocatoreDa(dati.p2), etichetta, match, set };
    }

    // gli indirizzi del motore di Showdown che un replay del sito carica: matches.html li scarica una volta e li tiene (replay-carica.js)
    const MOTORE = { stili: STILI.map(s => SHOWDOWN + s), script: SCRIPT.map(s => SHOWDOWN + s) };

    return { creaReplayHtml, adattaReplayShowdown, leggiReplay, immaginiReplay, momentiChiave, MOTORE };
});
