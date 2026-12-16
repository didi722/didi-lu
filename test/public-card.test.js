'use strict';
// La pagina pubblica (public.html + public-card.js + public-editor.js + i due fogli di stile): che i pezzi
// siano collegati tra loro. Non apre un browser: controlla il codice e il markup come testo.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../docs/pagina-pubblica.js');

const docs = nome => fs.readFileSync(path.join(__dirname, '..', 'docs', nome), 'utf8');
const html = docs('public.html');
const card = docs('public-card.js');
const editor = docs('public-editor.js');
const cssCard = docs('style-public-card.css');
const cssEditor = docs('style-public-editor.css');
const cssVecchio = docs('style-public.css');

const tutti = (testo, regex) => [...testo.matchAll(regex)].map(m => m[1]);

test('gli script della pagina sono validi e si caricano nell\'ordine giusto', () => {
    for (const [nome, src] of [['public-card.js', card], ['public-editor.js', editor], ['pagina-pubblica.js', docs('pagina-pubblica.js')]]) {
        assert.doesNotThrow(() => new vm.Script(src, { filename: nome }), nome);
    }
    // lo script in linea di public.html
    const inline = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
    assert.doesNotThrow(() => new vm.Script(inline, { filename: 'public.html' }));
    // pagina-pubblica.js deve essere letto prima di public-card.js, che lo usa subito; titoli.js prima di tutti e due
    const ordine = ['titoli.js', 'pagina-pubblica.js', 'public-card.js'].map(s => html.indexOf(`<script src="${s}"></script>`));
    assert.ok(ordine.every(i => i > 0), 'script mancanti');
    assert.deepEqual([...ordine].sort((a, b) => a - b), ordine);
    assert.match(html, /<link rel="stylesheet" href="style-public-card\.css">/);
    assert.ok(html.indexOf('style-public.css') < html.indexOf('style-public-card.css'), 'la carta deve venire dopo lo stile di base');
});

test('public.html ha un solo <head> e le tre zone dove public-card.js mette i blocchi', () => {
    assert.equal((html.match(/<head>/g) || []).length, 1);
    assert.equal((html.match(/<!DOCTYPE html>/gi) || []).length, 1);
    for (const z of P.ZONE) assert.match(html, new RegExp(`class="pp-zona" data-zona="${z}"`));
    for (const id of ['pp-pagina', 'pp-carta', 'pp-tela', 'pp-sfondo', 'pp-scritta', 'pp-adesivi', 'pp-numero', 'pp-id', 'pp-firma', 'pp-barre', 'pp-messaggio']) {
        assert.match(html, new RegExp(`id="${id}"`), id);
    }
});

test('ogni id che public-card.js e public-editor.js cercano esiste nel markup o lo creano loro', () => {
    const cercati = new Set([
        ...tutti(card, /getElementById\('([^']+)'\)/g),
        ...tutti(editor, /getElementById\('([^']+)'\)/g)
    ]);
    const creati = new Set([
        ...tutti(html, /\bid="([^"]+)"/g),
        ...tutti(card + editor, /\bid: '([^']+)'/g)
    ]);
    for (const id of cercati) assert.ok(creati.has(id), `id mancante: ${id}`);
});

test('la pagina chiama solo funzioni che esistono ancora (le vecchie della card sono sparite)', () => {
    for (const vecchia of ['renderPalmares', 'caricaBadge', 'renderPlayerStats', 'caricaPokemonPreferito', 'renderizzaBestTeam', 'caricaBioAllenatore', 'caricaBestTeamDallAlto']) {
        assert.doesNotMatch(html, new RegExp(`\\b${vecchia}\\b`), vecchia);
    }
    // le funzioni globali che la carta richiama ci sono ancora
    for (const fn of ['mostraGraficoElo', 'apriDettagli', 'apriPkmDettaglio', 'toggleMusic']) {
        assert.match(html, new RegExp(`function ${fn}\\s*\\(|window\\.${fn}\\s*=`), fn);
        assert.match(card, new RegExp(`window\\.${fn}\\b`), `${fn} usata da public-card.js`);
    }
});

test('niente testo del database passa da innerHTML: la carta e l\'editor costruiscono solo nodi di testo', () => {
    assert.doesNotMatch(card, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
    assert.doesNotMatch(editor, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
});

test('ogni layout e ogni blocco della configurazione ha il suo stile', () => {
    for (const id of Object.keys(P.LAYOUT)) assert.match(cssCard, new RegExp(`\\[data-layout="${id}"\\]`), `layout ${id}`);
    for (const id of Object.keys(P.BLOCCHI)) {
        assert.match(cssCard, new RegExp(`\\.pp-${id}\\b`), `stile del blocco ${id}`);
        assert.match(card, new RegExp(`blocco\\('${id}'`), `public-card.js costruisce il blocco ${id}`);
    }
    // l'editor ha il disegnino di ogni layout e un componente per ogni scheda
    for (const id of Object.keys(P.LAYOUT)) assert.match(editor, new RegExp(`\\b${id}: \\[\\[`), `disegno del layout ${id}`);
    for (const scheda of ['layout', 'sfondo', 'carta', 'adesivi', 'contenuto']) {
        assert.match(editor, new RegExp(`${scheda}: scheda[A-Z]\\w*`), scheda);
    }
});

test('ogni variabile --pp-* usata dagli stili è definita (in :root, da variabiliCss o nel foglio stesso)', () => {
    const usate = new Set([...cssCard.matchAll(/var\((--pp-[\w-]+)/g), ...cssEditor.matchAll(/var\((--pp-[\w-]+)/g)].map(m => m[1]));
    const dalModulo = Object.keys(P.variabiliCss(P.predefinita(), '#31c489'));
    const nelFoglio = new Set([...cssCard.matchAll(/(--pp-[\w-]+)\s*:/g)].map(m => m[1]));
    // quelle che public-card.js imposta a mano su un elemento
    const daJs = new Set([...card.matchAll(/'(--pp-[\w-]+)'/g), ...editor.matchAll(/'(--pp-[\w-]+)'/g)].map(m => m[1]));
    for (const v of usate) {
        assert.ok(dalModulo.includes(v) || nelFoglio.has(v) || daJs.has(v), `variabile non definita: ${v}`);
    }
    // e viceversa: variabiliCss non produce niente che gli stili ignorino
    for (const v of dalModulo) assert.ok(usate.has(v), `variabile mai usata: ${v}`);
});

test('il foglio di stile vecchio non ha più le regole della card di prima e lascia scorrere la pagina', () => {
    assert.doesNotMatch(cssVecchio, /^html, body\s*\{/m);
    for (const sel of ['.top-bar', '.pkm-box', '#stats-container', '.stat-bar {', '#trophy-shelf-container', '.profile-layout-container', '.pokemon-column']) {
        assert.ok(!cssVecchio.includes(sel), `regola ancora presente: ${sel}`);
    }
    // quello che serve ai modali c'è ancora
    for (const sel of ['.modal-grid', '.modal-pkm-card', '.hub-title-badge', '.type-badge', '.pkm-modal-grid', '.stat-bar-fill', '.move-tooltip']) {
        assert.ok(cssVecchio.includes(sel), `regola sparita: ${sel}`);
    }
    // senza un body che scorre la pagina su telefono non si vede
    assert.match(cssCard, /overflow-y:\s*auto/);
});

test('profile.html porta all\'editor della pagina pubblica e public-card.js lo apre con ?edit=1', () => {
    const profilo = docs('profile.html');
    assert.match(profilo, /id="customize-public-link"/);
    assert.match(profilo, /public\.html\?player=\$\{encodeURIComponent\(playerID\)\}&edit=1/);
    assert.match(card, /get\('edit'\) === '1'/);
});

test('l\'editor salva in players/{id}/info (campo pagina compreso) e non scrive la configurazione di partenza', () => {
    assert.match(editor, /players\/\$\{chiave\}\/info`\)\.update\(aggiornamenti\)/);
    assert.match(editor, /pagina: P\.uguali\(daSalvare, P\.predefinita\(\)\) \? null : daSalvare/);
    // la pagina legge la stessa configurazione, passando da normalizza
    assert.match(card, /P\.normalizza\(d\.info && d\.info\.pagina\)/);
});


// ---- Schermo intero, musica, scheda Trainer ---------------------------------------------------

const trainer = docs('public-editor-trainer.js');

test('schermo intero su PC: ogni layout ha le sue regole a tela, e i numeri della tela sono gli stessi nel JS e nel CSS', () => {
    for (const id of Object.keys(P.LAYOUT)) {
        assert.match(cssCard, new RegExp(`body\\.pp-fisso[^{]*\\[data-layout="${id}"\\]|body\\.pp-fisso :is\\([^)]*"${id}"`), `layout ${id}`);
    }
    assert.match(cssCard, /body\.pp-fisso \.pp-pagina \{[^}]*position: fixed[^}]*transform: scale\(var\(--pp-k\)\)/);
    // la finestra "da PC" e la larghezza del pannello: JS, stile della carta e dell'editor devono dire lo stesso
    assert.match(card, /PC_MIN_W = 1100/);
    assert.match(cssEditor, /@media \(max-width: 1099px\)/);
    assert.match(card, /PANNELLO_PX = 400/);
    assert.match(cssEditor, /\.pe-pannello \{[^}]*width: 400px/);
    // senza min-height: 0 sui blocchi non ci si accorge che qualcosa non ci sta (solo il palco può)
    assert.doesNotMatch(cssCard.slice(cssCard.indexOf('Schermo intero su PC')), /\.pp-(identita|statistiche|party|trofei|medaglie|musica)[^{]*\{[^}]*min-height: 0/);
});

test('le sagome di ogni layout dell\'editor ci sono per tutti i layout e la scena usa pixel di progetto, non misure fisse', () => {
    const palco = cssCard.slice(cssCard.indexOf('/* ---------- Palco'), cssCard.indexOf('/* ---------- Nome, titolo, motto'));
    assert.doesNotMatch(palco.replace(/--d: min\([^)]*\);/, ''), /\d(cqw)\b/, 'misure in cqw dentro il palco: devono essere in pixel di progetto (--d)');
    assert.match(palco, /--d: min\(0\.25cqw, 0\.3125cqh\)/);
    assert.match(card, /P\.scalaScena\(/);
    assert.doesNotMatch(card, /Math\.min\(Math\.max\(px, 90\), 255\)/, 'il vecchio tetto che sfora la proporzione');
});

test('musica: il tasto del volume in alto non c\'è più; la musica va dal widget e rispetta la preferenza di tutto il sito', () => {
    assert.doesNotMatch(html, /music-control|class="music-btn"|caricaMusicaSottoBio/);
    assert.doesNotMatch(cssVecchio, /\.music-btn|\.music-tooltip|#music-control/);
    assert.match(html, /userMusicPref/);
    // parte da sola solo se la preferenza è 'on' e il widget è in vista
    assert.match(html, /preferenzaMusica\(\) === 'on'/);
    assert.match(html, /info\.musicaPreferita && PublicCard\.musicaAttiva\(\)/);
    // toggleMusic non dipende più da un pulsante (prima usciva subito se non c'era)
    const toggle = /function toggleMusic\(\) \{([\s\S]*?)\n\}/.exec(html)[1];
    assert.doesNotMatch(toggle, /getElementById\('music-(control|toggle)'\)/);
    assert.match(toggle, /localStorage\.setItem\('userMusicPref', 'on'\)/);
    assert.match(toggle, /localStorage\.setItem\('userMusicPref', 'off'\)/);
    // senza il widget in vista la musica si ferma
    assert.match(card, /if \(audio && !musicaAttiva\(\)\) audio\.pause\(\)/);
    // il widget della carta chiama toggleMusic
    assert.match(card, /window\.toggleMusic\(\)/);
});

test('scheda Trainer: si carica con l\'editor, copre i sette campi del profilo (avatar, colore e canzone: solo quelli che hai, il resto è nello Shop) e segna in grigio (non selezionabili) le scelte degli altri', () => {
    assert.match(card, /public-editor\.js'\)\.then\(\(\) => caricaScript\('public-editor-trainer\.js'\)/);
    assert.match(trainer, /PublicEditor\.estendi\(\{ id: 'trainer'/);
    assert.doesNotMatch(trainer, /innerHTML|insertAdjacentHTML|outerHTML/);
    for (const campo of P.CAMPI_PROFILO) assert.match(trainer + card + editor, new RegExp(`\\b${campo}\\b`), campo);
    // le liste partono da quello che hanno già gli altri
    assert.match(trainer, /P\.scelteDegliAltri\(/);
    assert.ok(trainer.includes('presi.pokemon'), 'presi.pokemon');
    // avatar, colore e canzone si prendono nello Shop (shop.js), che parte da quello che hanno già gli altri e toglie dall'elenco quello che hai già
    const shop = fs.readFileSync(path.join(__dirname, '..', 'docs', 'shop.js'), 'utf8');
    assert.match(shop, /P\.scelteDegliAltri\(/);
    for (const insieme of ['presi.avatar', 'presi.colori', 'presi.canzoniUrl', 'presi.canzoniNomi']) assert.ok(shop.includes(insieme), insieme);
    assert.match(shop, /if \(!id \|\| mie\.has\(id\)\) return '';/, 'i colori che hai non sono più in vendita');
    // le scelte degli altri restano in lista ma disabilitate e grigie (nell'editor: i Pokémon, passano da comePresa(); nello Shop: avatar, colori e canzoni, is-preso)
    assert.match(trainer, /function comePresa\(bottone, titolo, motivo\) \{[^}]*bottone\.disabled = true;[^}]*classList\.add\('is-preso'\)/);
    assert.equal((trainer.match(/comePresa\(/g) || []).length, 3, 'definizione + Pokémon, Pokémon del Box');
    assert.ok((shop.match(/is-preso/g) || []).length >= 3, 'avatar, colori e canzoni presi sono grigi');
    assert.doesNotMatch(trainer, /\.filter\(p => \(p\.name === mio \|\| !presi\.pokemon/, 'i Pokémon presi non si tolgono dalla lista');
    assert.doesNotMatch(trainer, /P\.PALETTE_FIRMA\.filter\(/, 'i colori presi non si tolgono dalla palette');
    assert.match(cssEditor, /\.is-preso, \.is-preso:hover \{[^}]*cursor: not-allowed/);
    assert.match(cssEditor, /\.pe-campione\.is-preso \{[^}]*grayscale/);
    // e la palette del colore firma è quella senza neutri
    assert.match(shop, /P\.PALETTE_FIRMA/);
});

test('salvataggio: un\'unica scrittura su info, e le scelte uniche si ricontrollano sui dati di adesso', () => {
    assert.match(editor, /database\.ref\(`players\/\$\{chiave\}\/info`\)\.update\(aggiornamenti\)/);
    assert.match(editor, /database\.ref\('players'\)\.once\('value'\)/);
    assert.match(editor, /P\.conflitti\(chiave, unici, tutti\)/);
    // ogni campo unico è controllato, e ogni nome di conflitto ha il suo messaggio
    assert.match(editor, /CAMPI_UNICI = \['pkmPreferito'\]/);
    for (const nome of ['color', 'avatar', 'pkmPreferito', 'musica']) assert.match(editor, new RegExp(`NOMI_CONFLITTO = \\{[^}]*\\b${nome}:`), nome);
    // "No Title" si salva come stringa vuota, come faceva profile.html
    assert.match(editor, /k === 'title' && profilo\.title === 'No Title' \? ''/);
});

test('trascinare un blocco: pointer events con posti di aggancio, non più il trascinamento nativo del browser', () => {
    assert.match(editor, /function postiPossibili\(/);
    assert.match(editor, /class: 'pp-ancora'/);
    assert.doesNotMatch(editor, /setDragImage/);
    assert.match(cssEditor, /\.pp-ancora\.is-vicina/);
    assert.match(cssCard, /body\.pp-modifica \.pp-blocco \{ cursor: grab; touch-action: none; \}/);
});

test('reset: un tasto nel pannello e uno nella scheda Layout riportano alla Trainer Card standard', () => {
    assert.match(editor, /function tornaAllaTrainerCard\(\)/);
    assert.equal((editor.match(/onclick: tornaAllaTrainerCard/g) || []).length, 2);
    assert.match(editor, /cambia\(\(\) => P\.predefinita\(\)\)/);
});

test('tooltip: il fumetto scritto nel blocco fa da modello, se ne mostra una copia fissa sul body sempre dentro lo schermo; a riposo non occupano spazio nella pagina', () => {
    // la copia sta sul body (fuori dalla tela scalata e dai suoi bordi), nelle coordinate dello schermo, e porta da sola il suo aspetto
    assert.match(card, /copia\.classList\.add\('pp-tip-fisso'\)/);
    assert.match(card, /document\.body\.appendChild\(copia\)/);
    assert.match(card, /P\.posizionaFumetto\(host\.getBoundingClientRect\(\), \{ w: copia\.offsetWidth, h: copia\.offsetHeight \}/);
    assert.match(cssCard, /\.neubrutal-tooltip\.pp-tip-fisso \{/);
    // si chiude con Esc, scorrendo, ridimensionando e quando il mouse o il fuoco se ne vanno
    for (const evento of ["'pointerout'", "'focusout'", "'keydown'", "'scroll'", "'resize'"]) assert.ok(card.includes(evento), evento);
    assert.doesNotMatch(card, /pp-tip-su|tieniTooltipInSchermo|suggerimentoFisso/, 'via le vecchie correzioni in pixel dentro la pagina scalata');
    // display: none a riposo: un tooltip nascosto con visibility continuerebbe a contare nell'overflow della tela
    const regola = /\.pp-pagina \.neubrutal-tooltip \{([^}]*)\}/.exec(cssCard)[1];
    assert.match(regola, /display: none/);
    assert.doesNotMatch(regola, /visibility: hidden/);
});

test('le card dei Pokémon del party non scrivono il nome (resta nel suggerimento e per chi legge lo schermo)', () => {
    assert.doesNotMatch(card, /pp-slot-nome/);
    assert.doesNotMatch(cssCard, /pp-slot-nome/);
    assert.match(card, /title: nomePkm, 'aria-label': nomePkm/);
});

test('l\'editor non rimanda più alla pagina del profilo: tutte le scelte sono nella scheda Trainer', () => {
    assert.doesNotMatch(editor, /href: 'profile\.html'/);
    assert.doesNotMatch(editor + trainer, /are in |PROFILE/);
});


// ---- Ridimensionare i blocchi, layout nuovi, nitidezza, nome del Pokémon -----------------------

test('ridimensionamento: public-card.js scrive la griglia nel CSS e l\'editor prova ogni passo sul serio', () => {
    // la carta passa da P.griglia e mette aree, colonne, righe e il peso di ogni blocco
    assert.match(card, /P\.griglia\(c, visibiliDi\(c\), \{ garantisciPalco: garantisci, zoneVuote: stato\.modifica \}\)/);
    for (const v of ['--pp-aree', '--pp-colonne', '--pp-righe', '--pp-peso']) assert.match(card, new RegExp(`'${v}'`), v);
    assert.match(card, /zona\.dataset\.dir = /);
    // lo schermo intero usa quelle variabili e le zone sono flex con data-dir
    assert.match(cssCard, /grid-template-areas: var\(--pp-aree/);
    assert.match(cssCard, /grid-template-columns: var\(--pp-colonne/);
    assert.match(cssCard, /grid-template-rows: var\(--pp-righe/);
    assert.match(cssCard, /body\.pp-fisso \.pp-zona > \.pp-blocco,\s*body\.pp-fisso \.pp-linea > \.pp-blocco \{[^}]*flex: var\(--pp-peso, 1\) 1 0 !important/);
    // senza min-height: 0 sul corpo la griglia pretenderebbe righe proporzionali e la tela si ridurrebbe all'infinito
    assert.match(cssCard, /body\.pp-fisso \.pp-corpo \{[^}]*min-height: 0;[^}]*display: grid/);
    // l'editor: maniglie con ruolo separator, prova di ogni passo (misure minime, la carta non sfora, palco il più grande)
    assert.match(editor, /role: 'separator'/);
    assert.match(editor, /C\.provaMisure\(candidata\)/);
    assert.match(editor, /!C\.sfora\(\)/);
    assert.match(editor, /C\.rapportoPalco\(\) >= Math\.min\(C\.RAPPORTO_PALCO_MIN, rapportoBase - 0\.02\)/);
    assert.match(editor, /P\.muoviConfine\(coppia, delta\)/);
    // un solo passo di undo per trascinamento, Esc annulla, frecce e doppio clic
    assert.match(editor, /cambia\(\(\) => buono\.candidata\)/);
    assert.match(editor, /el\.addEventListener\('dblclick'/);
    for (const tasto of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) assert.match(editor, new RegExp(tasto));
    // le maniglie si riposizionano dopo ogni applicazione e quando la tela cambia scala, e spariscono alla chiusura
    assert.match(editor, /C\.stato\.dopoApplica = \(\) => \{ installaBarre\(\); aggiornaManiglie\(\); aggiornaNotaPalco\(\); \}/);
    assert.match(editor, /C\.stato\.dopoAdatta = \(\) => \{ aggiornaManiglie\(\); aggiornaNotaPalco\(\); \}/);
    assert.match(editor, /togliManiglie\(\);/);
    assert.match(card, /dopoAdatta\(\)/);
    // sul telefono non ci sono (la pagina scorre e i blocchi si adattano)
    assert.match(cssEditor, /@media \(max-width: 1099px\), \(max-height: 559px\) \{ \.pp-maniglie \{ display: none; \} \}/);
    assert.match(card, /PC_MIN_W = 1100/);
    // cambiare layout azzera le misure; c'è un tasto per azzerarle
    assert.match(editor, /cambia\(c => P\.impostaLayout\(c, id\)\)/);
    assert.match(editor, /P\.azzeraMisure\(c\)/);
    // il palco viene tenuto il più grande anche con la misura vera sullo schermo
    assert.match(card, /rapportoPalco\(\) < RAPPORTO_PALCO_MIN/);
    assert.match(card, /RAPPORTO_PALCO_MIN = 1\.25/);
    assert.ok(P.MARGINE_PALCO > 1.25, 'il modello deve chiedere più della misura sullo schermo');
});

test('layout nuovi (Cinema, Podium): hanno regole per tutti gli schermi e il disegnino nell\'editor', () => {
    for (const id of ['cinema', 'podio']) {
        assert.ok(P.LAYOUT[id], id);
        assert.match(cssCard, new RegExp(`\\[data-layout="${id}"\\]`));
        assert.match(editor, new RegExp(`\\b${id}: \\[\\[`));
    }
    // a schermo stretto sono righe a tutta larghezza come il poster
    assert.match(cssCard, /:is\(\[data-layout="poster"\], \[data-layout="collage"\], \[data-layout="cinema"\], \[data-layout="podio"\]\) \.pp-zona \{/);
    // il pannello Layout dice che il palco resta il più grande e ci sono le istruzioni per ridimensionare
    assert.match(editor, /Stage stays the biggest block/);
    assert.match(editor, /drag the handles between blocks/);
});

test('nitidezza: a riposo la carta è dritta e piatta (niente 3D né will-change), solo in hover si inclina', () => {
    const riposo = /\[data-layout="carta"\] \.pp-carta \{[^}]*transform: rotate\(var\(--pp-inclina\)\);/.exec(cssCard);
    assert.ok(riposo, 'a riposo solo rotate(var(--pp-inclina)): con "Straight" è 0 e il testo resta nitido');
    const bloccoCarta = /\[data-layout="carta"\] \.pp-carta \{[^}]*\}/.exec(cssCard)[0].replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(bloccoCarta, /perspective|will-change|translateZ/);
    assert.match(cssCard, /--pp-inclina: 0deg;/);
    assert.match(cssCard, /\.pp-carta\.is-sopra \{[^}]*transform: perspective\(1400px\) rotateX\([^)]*\)[^}]*rotateY\([^)]*\)[^}]*rotate\(var\(--pp-inclina\)\)/);
    // le tessere del collage: rotazione semplice, senza strato composto a parte
    assert.match(cssCard, /\[data-layout="collage"\] \.pp-blocco \{ transform: rotate\(var\(--rot, 0deg\)\)/);
    assert.match(editor, /Tilted text is drawn a little less sharp/);
});

test('effetto laminato: ogni layout ce l\'ha; nella carta singola lo strato unico, negli altri una patina per ogni piastrella (blocco, testata, piede) accesa solo sotto il mouse', () => {
    // la carta (un solo pezzo)
    assert.match(cssCard, /\[data-layout="carta"\]\.pp-holo-on \.pp-carta\.is-sopra \.pp-holo \{ opacity: 0\.42; \}/);
    // gli altri cinque layout: la patina sta su ogni piastrella, non su un unico strato (che sarebbe nascosto)
    const altri = ['poster', 'dossier', 'collage', 'cinema', 'podio'];
    for (const id of altri) assert.ok(Object.keys(P.LAYOUT).includes(id), `layout ${id}`);
    assert.deepEqual(Object.keys(P.LAYOUT).filter(id => id !== 'carta').sort(), altri.slice().sort(), 'nessun layout resta senza patina');
    const elenco = altri.map(id => `\\[data-layout="${id}"\\]`).join(', ');
    assert.match(cssCard, new RegExp(`:is\\(${elenco}\\) :is\\(\\.pp-blocco, \\.pp-testata, \\.pp-piede\\)::after \\{`));
    assert.match(cssCard, new RegExp(`:is\\(${elenco}\\) \\.pp-holo \\{ display: none; \\}`), 'lo strato unico non serve dove le carte sono più d\'una');
    assert.match(cssCard, /\.pp-holo-on :is\(\.pp-blocco, \.pp-testata, \.pp-piede\)\.is-sopra::after \{ opacity: 0\.42; \}/, 'si accende solo la piastrella sotto il mouse');
    assert.match(cssCard, /body\.pp-modifica :is\(\.pp-blocco, \.pp-testata, \.pp-piede\)::after \{ display: none; \}/, 'in modifica non brilla');
    // il codice: una piastrella alla volta, con la posizione del puntatore dentro di lei
    assert.match(card, /const PIASTRELLE = '\.pp-blocco, \.pp-testata, \.pp-piede';/);
    assert.match(card, /e\.target\.closest\(PIASTRELLE\)/);
    assert.match(card, /if \(piastrella && piastrella !== sotto\) lascia\(piastrella\);/, 'quella che il mouse lascia si spegne');
    assert.match(card, /el\.style\.setProperty\('--mx'/);
    assert.match(card, /el\.classList\.add\('is-sopra'\)/);
    // l'interruttore lo spiega nell'editor
    assert.match(editor, /interruttore\('Holographic shine'/);
});

test('il Pokémon preferito non ha il nome scritto sul palco (si riconosce a vista), solo nell\'alt', () => {
    assert.doesNotMatch(card, /pp-pkm-nome/);
    assert.doesNotMatch(cssCard, /pp-pkm-nome/);
    assert.match(card, /h\('img', \{ src: gif, alt: nomeGrezzo, class: 'pp-pkm-img' \}\)/);
});

test('il nome dell\'allenatore non cresce con la tela: se la tela si ingrandisce per far stare tutto non si innesca una rincorsa', () => {
    assert.match(cssCard, /min\(80px, calc\(var\(--pp-h\) \* 0\.1\)\)/);
});


// ---- Blocchi affiancati ------------------------------------------------------------------------

test('blocchi affiancati: la carta li raggruppa in una .pp-linea solo a schermo intero, e li rimette in fila sugli schermi stretti', () => {
    assert.match(card, /P\.lineeDiZona\(c\)/);
    assert.match(card, /h\('div', \{ class: 'pp-linea' \}, elementi\)/);
    assert.match(card, /intero && elementi\.length > 1/);
    // la zona si ricostruisce solo se cambia la sua struttura (le GIF non ripartono per niente)
    assert.match(card, /zona\.dataset\.firma !== firma/);
    // passando da schermo intero a schermo stretto si ricostruisce
    assert.match(card, /stato\.lineeIntero !== pc\) \{ applica\(\); return; \}/);
    // il peso di una riga di blocchi affiancati e la riga senza blocchi in vista
    assert.match(card, /--pp-peso-linea/);
    assert.match(cssCard, /body\.pp-fisso \.pp-linea \{[^}]*flex: var\(--pp-peso-linea, 1\) 1 0/);
    assert.match(cssCard, /body\.pp-fisso \.pp-zona\[data-dir="riga"\] > \.pp-linea \{ flex-direction: column; \}/);
    assert.match(cssCard, /body\.pp-fisso \.pp-linea\[hidden\] \{ display: none; \}/);
    // l'entrata dura poco: dopo non si rifà quando un blocco cambia riga
    assert.match(card, /classList\.remove\('pp-entra'\)/);
});

test('blocchi affiancati: l\'editor li propone (ancore di fianco), ha il tasto ⇄ e le maniglie tra le righe e dentro la riga', () => {
    // gli slot hanno indice e modo, e il rilascio li passa a sposta
    assert.match(editor, /posti\.push\(\{ zona, indice: inizio, modo: false/);
    assert.match(editor, /taglio\(riga \? q\.top : q\.left, 'testa', r\.inizio\)/);
    assert.match(editor, /taglio\(pos, true, r\.inizio \+ r\.ids\.indexOf\(id\) \+ 1\)/);
    assert.match(editor, /P\.sposta\(cfg\(\), id, scelto\.zona, scelto\.indice, scelto\.modo\)/);
    assert.match(editor, /P\.senzaBlocco\(cfg\(\), idEscluso\)/);
    // di fianco solo a schermo intero
    assert.match(editor, /const affiancabile = !!C\.stato\.lineeIntero/);
    // la scheda Blocks non c'è più: si trascina e si nasconde direttamente sulla carta (barra di ogni blocco, blocchi spenti come fantasmi)
    assert.doesNotMatch(editor, /rigaBlocco|schedaBlocchi|\['blocchi', 'Blocks'\]/);
    assert.match(editor, /sezione\('Blocks',/, 'il suggerimento sta nella scheda Layout');
    // le maniglie: tra due righe di blocchi ('linee') e tra due blocchi della stessa riga ('blocchi')
    assert.match(editor, /tipo: 'linee', quale: \[z, i\]/);
    assert.match(editor, /tipo: 'blocchi', quale: \[linea\[j\], linea\[j \+ 1\]\]/);
    // il palco: si chiede quanto serve ma non meno di com'era (disposizioni già strette)
    assert.match(editor, /rapportoBase = C\.rapportoPalco\(\)/);
    assert.match(card, /provaMisure\(config\) \{ return scriviGriglia\(P\.normalizza\(config\), true\); \}/);
});

test('i modali hanno il loro carattere e non quello scelto per la card (gli EV del team andavano a capo)', () => {
    for (const id of ['teamModal', 'pkmDetailModal', 'elo-modal', 'login-modal']) {
        assert.match(html, new RegExp(`id="${id}"`), `${id} non è più in public.html`);
        assert.match(cssCard, new RegExp(`#${id}[,\\s{]`), `${id} senza il suo carattere`);
    }
    assert.match(cssCard, /#teamModal, #pkmDetailModal, #elo-modal, #login-modal \{ font-family: 'Josefin Sans'/);
    // l'unica cosa che usa --pp-font è il corpo della pagina e i blocchi, mai un modale
    assert.doesNotMatch(cssVecchio, /#teamModal[^{]*\{[^}]*--pp-font/);
});

test('il controllo "i blocchi non ci stanno" guarda anche dentro il corpo: se no sporgono sul codice a barre e sulla firma', () => {
    const sfora = /function sfora\(carta\) \{([\s\S]*?)\n    \}\n/.exec(card)[1];
    // le misure vere di righe e colonne della griglia, non scrollHeight (conterebbe l'animazione d'entrata e le tessere storte)
    assert.match(sfora, /carta\.querySelector\('\.pp-corpo'\)/);
    assert.match(sfora, /stile\.gridTemplateRows, stile\.rowGap/);
    assert.match(sfora, /stile\.gridTemplateColumns, stile\.columnGap/);
    assert.doesNotMatch(sfora.slice(sfora.indexOf('querySelector')), /corpo\.scrollHeight/);
    // e i blocchi che escono da una zona che occupa più righe o colonne (la griglia non le allarga per loro)
    assert.match(sfora, /f\.offsetTop \+ f\.offsetHeight > fondo \+ 4/);
    // il collage ha le tessere storte: più aria sopra il piede
    assert.match(cssCard, /body\.pp-fisso \[data-layout="collage"\] \.pp-piede \{ margin-top: 30px; \}/);
});

test('personalità: public.html la calcola dai numeri di tutta la lega e la passa alla carta; il blocco e le targhette si costruiscono da lì', () => {
    // i due moduli si caricano (personalita-grafico.js ha bisogno di personalita.js) prima della carta
    const ordineScript = ['personalita.js', 'personalita-grafico.js', 'public-card.js'].map(s => html.indexOf(`<script src="${s}"></script>`));
    assert.ok(ordineScript.every(i => i > 0), 'script mancanti');
    assert.deepEqual([...ordineScript].sort((a, b) => a - b), ordineScript);
    assert.match(html, /Personalita\.calcola\(risultato\.players, playerKey\)/);
    assert.match(html, /await Fiocchi\.carica\(db\)/);
    assert.match(html, /badgeAllenatore,\s*personalita,/);
    // senza dati la pagina parte lo stesso (la personalità resta null e il blocco è vuoto)
    assert.match(html, /let personalita = null;\s*try \{/);

    // la carta: un costruttore per il blocco, e il blocco è "vuoto" (nascosto ai visitatori) finché la personalità non è pronta
    assert.match(card, /personalita: d => costruisciPersonalita\(d\)/);
    const blocco = card.slice(card.indexOf('function costruisciPersonalita'), card.indexOf('// ---- Musica'));
    assert.match(blocco, /p\.stato === 'pronta'/);
    assert.match(blocco, /stato\.vuoti\.personalita = !pronta;/);
    assert.match(blocco, /radar\(window\.Personalita\.ASSI, p\.assi\.map\(a => a\.valore\), \{ piccolo: true \}\)/);
    for (const vietato of ['innerHTML', 'outerHTML', 'insertAdjacentHTML']) assert.ok(!blocco.includes(vietato), vietato);
    // in modifica un blocco vuoto dice perché (BLOCCHI.personalita.vuoto) e la carta lo scrive nel fantasma del blocco
    assert.match(card, /NOMI_BLOCCHI\[b\.id\]\.vuoto \|\| 'nothing to show yet'/);
});

test('targhette: il titolo e il nome della personalità stanno nel blocco del nome o sul palco, e si rifanno solo quando cambia qualcosa', () => {
    // i due contenitori ci sono sempre (nascosti se vuoti): la riga del blocco del nome e un angolo della scena
    assert.match(card, /h\('div', \{ class: 'pp-titolo-riga', hidden: true \}\)/);
    assert.match(card, /h\('div', \{ class: 'pp-targhette', hidden: true \}\)\)\);/);
    const targhette = card.slice(card.indexOf('function costruisciTargaPersonalita'), card.indexOf('// ---- Statistiche ---'));
    assert.match(targhette, /famiglia-\$\{p\.tipo\.id\}/);
    assert.match(targhette, /posti\[k\] === posto/);
    assert.match(targhette, /contenitore\.dataset\.firma === firma\) continue;/);
    assert.match(targhette, /stato\.versioneTarghe/);
    // la carta le riempie a ogni applica(), e cambiare il titolo nell'editor le rifà anche sul palco
    assert.match(card, /riempiParty\(\);\s*riempiTarghe\(\);/);
    assert.match(card, /if \(k === 'title'\) stato\.versioneTarghe \+= 1;/);
    // il testo del database entra solo come testo
    for (const vietato of ['innerHTML', 'outerHTML', 'insertAdjacentHTML']) assert.ok(!targhette.includes(vietato), vietato);
    // lo stile: una targhetta per ogni famiglia di personalità, e le targhette del palco in scala con la scena
    const { FAMIGLIE } = require('../docs/personalita.js');
    for (const id of Object.keys(FAMIGLIE)) assert.match(cssCard, new RegExp(`\\.hub-title-badge\\.famiglia-${id} \\{`), id);
    assert.match(cssCard, /\.pp-targhette \{[^}]*position: absolute;[^}]*top: calc\(10 \* var\(--d\)\);/s);
    assert.match(cssCard, /\.pp-targhette\[hidden\] \{ display: none; \}/);
    assert.match(cssCard, /\.pp-titolo-riga\[hidden\] \{ display: none; \}/);
});

test('editor: la scheda Content ha le targhette (nome, palco, nascoste) e il blocco Personality si accende dalla carta (fantasma "hidden — click to show")', () => {
    const contenuto = editor.slice(editor.indexOf('function schedaContenuto'), editor.indexOf('// ---- Il pannello'));
    assert.match(contenuto, /sezione\('Tags'/);
    assert.match(contenuto, /Object\.entries\(P\.TARGHETTE\)/);
    assert.match(contenuto, /segmentato\(Object\.entries\(P\.POSTI_TARGHETTA\), cfg\(\)\.targhette\[id\]/);
    assert.match(contenuto, /c\.targhette\[id\] = posto;/);
    assert.match(cssEditor, /\.pe-targhetta \{/);
    // in modifica la carta mostra tutti i blocchi dello schema, anche quelli spenti (fantasma): Personality si accende con un clic
    assert.match(card, /hidden — click to show/);
    assert.match(card, /window\.PublicEditor\.accendi\(id\)/);
    assert.ok(Object.keys(P.BLOCCHI).includes('personalita'));
    // le targhette stanno nel campo pagina: l'editor salva la configurazione intera (e non la scrive se è quella di partenza)
    assert.match(editor, /const daSalvare = P\.copia\(cfg\(\)\);/);
    assert.match(editor, /pagina: P\.uguali\(daSalvare, P\.predefinita\(\)\) \? null : daSalvare/);
});

test('blocco Personality: solo il diagramma (niente nome né descrizione: il nome sta già sul palco); forma stretta e a schermo intero', () => {
    assert.match(cssCard, /\.pp-personalita \{ container-type: inline-size;/);
    assert.match(cssCard, /body\.pp-fisso \.pp-pers-grafico \{ flex: 1 1 0; aspect-ratio: auto; min-height: 100px;/);
    assert.match(cssCard, /\[data-layout="carta"\] \.pp-zona\[data-zona="c"\] > \.pp-personalita \{ flex: 1 1 260px; \}/);
    // il disegno ha sempre lo stesso carattere (certi font della carta sono larghissimi)
    assert.match(cssCard, /\.pers-radar-et \{[^}]*'Josefin Sans'/);
    const js = fs.readFileSync(path.join(__dirname, '..', 'docs', 'public-card.js'), 'utf8');
    const blocco = js.slice(js.indexOf('function costruisciPersonalita'), js.indexOf('// ---- Musica'));
    assert.doesNotMatch(blocco, /pp-pers-tipo|pp-pers-desc|pp-pers-testo/, 'nel blocco non compaiono più il nome e la descrizione');
    assert.match(blocco, /pp-pers-grafico/);
    assert.doesNotMatch(cssCard, /pp-pers-tipo|pp-pers-desc|pp-pers-testo/);
});

test('statistiche con un solo riquadro: il blocco si stringe quanto lui (190) invece che quanto due (260), e il riquadro prende tutta la larghezza', () => {
    // il modello: la larghezza minima dipende da quanti riquadri ci sono
    const con = n => ({ statistiche: Object.keys(P.STAT).slice(0, n) });
    assert.equal(P.LARGHEZZA_MIN_STATISTICA_SOLA, 190);
    assert.equal(P.larghezzaMinima('statistiche', con(1)), 190);
    for (const n of [2, 3, 4, 5, 6]) assert.equal(P.larghezzaMinima('statistiche', con(n)), P.MINIMI.statistiche[0], `${n} riquadri`);
    assert.equal(P.larghezzaMinima('statistiche', null), P.MINIMI.statistiche[0], 'senza configurazione vale il minimo di sempre');
    assert.equal(P.larghezzaMinima('statistiche', { statistiche: 'x' }), P.MINIMI.statistiche[0]);
    for (const id of Object.keys(P.MINIMI).filter(i => i !== 'statistiche')) assert.equal(P.larghezzaMinima(id, con(1)), P.MINIMI[id][0], id);
    assert.equal(P.larghezzaMinima('nonesiste', con(1)), 0);
    assert.ok(P.LARGHEZZA_MIN_STATISTICA_SOLA < P.MINIMI.statistiche[0]);
    // la carta dice a CSS quanti sono, e lo stile ha lo stesso numero del modello
    assert.match(card, /griglia\.dataset\.quante = String\(quante\);/);
    assert.match(card, /stato\.blocchi\.statistiche\.dataset\.quante = String\(quante\);/);
    assert.match(card, /griglia\.style\.setProperty\('--quante', String\(quante\)\);/);
    assert.match(cssCard, new RegExp(`body\\.pp-fisso :is\\(\\.pp-zona, \\.pp-linea\\) > \\.pp-statistiche\\[data-quante="1"\\] \\{ min-width: ${P.LARGHEZZA_MIN_STATISTICA_SOLA}px; \\}`));
    assert.match(cssCard, /\.pp-stat-griglia\[data-quante="1"\], body\.pp-fisso \.pp-stat-griglia\[data-quante="1"\] \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    // in una carta larga le colonne sono tante quanti i riquadri (prima: sempre sei, con i riquadri in meno lasciava vuoto)
    assert.match(cssCard, /@container \(min-width: 720px\) \{ body\.pp-fisso \.pp-stat-griglia \{ grid-template-columns: repeat\(var\(--quante, 6\), minmax\(0, 1fr\)\); \} \}/);
    // l'editor non legge più MINIMI a mano per le larghezze: passa da larghezzaMinima (che conosce le statistiche)
    assert.doesNotMatch(editor, /P\.MINIMI\[[^\]]+\]\[0\]/);
    assert.equal((editor.match(/P\.larghezzaMinima\(/g) || []).length, 4);
});

test('in modifica un blocco spento o vuoto è un segnaposto che non collassa: niente container-type e, in una riga, una larghezza ragionevole', () => {
    // il bug: .pp-personalita (container-type: inline-size) spenta, in una riga, si riduceva al solo riempimento (40px) e il suo
    // testo sporgeva dalla carta: la tela, che "non ci stava", si rimpiccioliva a un terzo (scala 0,29 invece di 0,75)
    assert.match(cssCard, /body\.pp-modifica \.pp-blocco:is\(\.pp-spento, \.pp-vuoto\) \{ container-type: normal !important; \}/);
    assert.match(cssCard, /body\.pp-modifica :is\(\.pp-zona\[data-dir="riga"\], \.pp-linea\) > \.pp-blocco:is\(\.pp-spento, \.pp-vuoto\) \{ max-width: 210px; \}/);
    // ogni blocco che misura il proprio spazio è coperto da quella regola (vale per ogni blocco che ne avrà bisogno in futuro)
    const conContenimento = [...cssCard.matchAll(/([^{}]+)\{[^{}]*container-type:\s*(?:inline-size|size)/g)].map(m => m[1].trim().split('\n').pop().trim());
    assert.ok(conContenimento.length >= 3, conContenimento.join(' | '));
    // il segnaposto non deve restare in .pp-fisso a larghezza zero: il suo min-width resta 0 (non toglie spazio agli altri) ma con testo
    assert.match(cssCard, /body\.pp-fisso :is\(\.pp-zona, \.pp-linea\) > \.pp-blocco:is\(\.pp-spento, \.pp-vuoto\) \{ flex: 0 0 auto !important; min-width: 0 !important; min-height: 0 !important; \}/);
});

test('compagno dal Box: si sceglie un Pokémon dei propri team (campo pkmBox), sul palco compaiono i suoi badge', () => {
    assert.ok(P.CAMPI_PROFILO.includes('pkmBox'));
    // l'editor: una lista dal Box accanto a quella generica; scegliere dal Box salva specie + posizione, dalla lista generica azzera pkmBox
    assert.match(trainer, /function boxMio\(ctx, presi, scegli\)/);
    assert.match(trainer, /scegli\(\{ pkmPreferito: specie, pkmBox: valore \}\)/);
    assert.match(trainer, /scegli\(\{ pkmPreferito: p\.name, pkmBox: '' \}\)/);
    assert.match(trainer, /scegli\(\{ pkmPreferito: '', pkmBox: '' \}\)/);
    // la card: i fiocchi di quel Pokémon (del suo team) sul palco, solo se è ancora lui
    assert.match(card, /function compagnoDalBox\(d\)/);
    assert.match(card, /pulisci\(nome\) !== pulisci\(d\.info\.pkmPreferito\)/);
    assert.match(card, /Fiocchi\.riempiMini\(dbPagina, set,/);
    assert.match(card, /pkmBox: \['palco'\]/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-public-card.css'), 'utf8'), /\.pp-set \.pp-pkm-badge/);
});

test('compagno dal Box: elenco a fisarmonica (un team aperto alla volta) e fiocchi con il suggerimento al passaggio', () => {
    assert.match(trainer, /teamAperto = teamAperto === g\.id \? null : g\.id;/);
    assert.match(trainer, /gruppi\.forEach\(x => imposta\(x\.testa, x\.corpo, x\.id === teamAperto\)\)/);
    assert.match(trainer, /id: 'pe-box-testa'/);
    const cssCard = fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-public-card.css'), 'utf8');
    const regola = cssCard.match(/\.pp-set \.pp-pkm-badge \{[^}]*\}/)[0];
    assert.doesNotMatch(regola, /pointer-events:\s*none/, 'senza eventi del mouse il title delle medagliette non compare');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-public-editor.css'), 'utf8'), /\.pe-acc \[hidden\] \{ display: none !important; \}/);
});

test('compagno alto (Dhelmise): la GIF ingrandita più del doppio ha i pixel netti (classe pp-ingrandita, image-rendering: pixelated), senza cambiare immagine', () => {
    const base = path.join(__dirname, '..', 'docs');
    const js = fs.readFileSync(path.join(base, 'public-card.js'), 'utf8');
    assert.match(js, /const RAPPORTO_GIF_INGRANDITA = 2;/);
    assert.match(js, /img\.clientHeight \/ img\.naturalHeight > RAPPORTO_GIF_INGRANDITA\) img\.classList\.add\('pp-ingrandita'\)/);
    assert.doesNotMatch(js, /grande = |img\.src = grande/, 'la GIF resta la GIF (animata)');
    assert.match(fs.readFileSync(path.join(base, 'style-public-card.css'), 'utf8'), /\.pp-pkm-img\.pp-ingrandita \{ image-rendering: pixelated; \}/);
});

test('palco: un Pokémon alto o che vola sta subito dietro all\'allenatore (non appoggiato al bordo destro con un vuoto in mezzo); i giganti hanno il loro posto', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-public-card.css'), 'utf8');
    assert.match(css, /\.pp-pkm:not\(\.pp-enorme\) \{ right: auto; left: calc\(\(36 \+ var\(--sposta, 0\) \+ var\(--ht, 170\) \* 1\) \* var\(--d\)\); \}/, 'davanti (basso): subito a fianco');
    assert.match(css, /\.pp-pkm\.pp-dietro:not\(\.pp-enorme\) \{ left: calc\(\(36 \+ var\(--sposta, 0\) \+ var\(--ht, 170\) \* 0\.85\) \* var\(--d\)\); \}/, 'dietro (alto o in volo): con un piccolo contatto');
    assert.match(css, /\.pp-pkm:not\(\.pp-enorme\) \.pp-pkm-img \{ max-width: calc\(\(372 - 36 - var\(--sposta, 0\) - var\(--ht, 170\) \* 0\.85\) \* var\(--d\)\); \}/);
    assert.match(css, /\.pp-pkm\.pp-enorme \{ right: calc\(-270 \* var\(--d\)\); \}/);
});

test('palco: la coppia allenatore + Pokémon sta al centro (--sposta: metà dello spazio che resta, mai negativo); i giganti non si spostano', () => {
    const base = path.join(__dirname, '..', 'docs');
    const js = fs.readFileSync(path.join(base, 'public-card.js'), 'utf8');
    const css = fs.readFileSync(path.join(base, 'style-public-card.css'), 'utf8');
    assert.match(js, /function centraScena\(set, posto, img\)/);
    assert.match(js, /posto\.classList\.contains\('pp-enorme'\)\) \{ set\.style\.removeProperty\('--sposta'\); return; \}/);
    assert.match(js, /Math\.max\(0, Math\.round\(\(400 - gruppo - 36\) \/ 2 \* 10\) \/ 10\)/);
    assert.match(css, /\.pp-allenatore \{\s*position: absolute;\s*left: calc\(\(36 \+ var\(--sposta, 0\)\) \* var\(--d\)\);/);
});

test('party: il Pokémon più alto del team riempie lo slot, gli altri in proporzione alla sua altezza', () => {
    const js = docs('public-card.js'), css = docs('style-public-card.css');
    const corpo = /const MINIMO_SLOT = [\d.]+, PENDENZA_SLOT = [\d.]+;[^\n]*\n\s*function quotaSlot\(altezzaM, massimaM, quota\) \{[^]*?\n    \}/.exec(js)[0];
    const quotaSlot = new Function(`${corpo}; return quotaSlot;`)();
    assert.equal(quotaSlot(1.0, 1.0, 1), 1, 'il più alto: tutto lo slot');
    assert.equal(quotaSlot(1.7, 1.7, 1), 1);
    const meta = quotaSlot(0.5, 1.0, 1), quarto = quotaSlot(0.25, 1.0, 1);
    assert.ok(meta > 0.8 && meta < 1, 'metà altezza: poco meno del più alto (scala logaritmica)');
    assert.ok(quarto < meta && quarto > 0.6, 'più basso, più piccolo, ma ben visibile');
    assert.equal(quotaSlot(0.1, 5.2, 1), 0.45, 'un Joltik accanto a un Lugia: mai sotto il minimo');
    assert.ok(quotaSlot(0.4, 5.2, 1) > 0.5 && quotaSlot(0.4, 5.2, 1) < 0.7, 'un Pokémon da 40 cm accanto a un Lugia: più piccolo ma visibile');
    assert.equal(quotaSlot(0, 0, 1), 1, 'senza misure: nessuna riduzione');
    assert.ok(quotaSlot(0.7, 1.4, 0.58) > quotaSlot(0.7, 1.4, 1), 'la GIF con molto vuoto intorno (Spoink) è più alta: il Pokémon che si vede resta della taglia giusta');
    assert.ok(quotaSlot(5, 5, 0.3) <= 1, 'mai più grande dello slot');
    assert.match(js, /const massima = Math\.max\(0, \.\.\.dati\.map\(d => d\.altezzaM\)\);/, 'il riferimento è il più alto del team');
    assert.match(js, /slot\.style\.setProperty\('--q'/);
    assert.match(js, /slot\.dataset\.q = '1'/);
    assert.match(css, /\.pp-slot-img \{[^}]*height: calc\(\(100% - 22px\) \* var\(--q, 1\)\);[^}]*object-position: center bottom;/);
    assert.match(css, /\.pp-slot:not\(\[data-q\]\) \.pp-slot-img \{ opacity: 0; \}/, 'finché non si sa la taglia l\'immagine non si vede: niente salto');
});

test('lista dei compagni: le forme Mega si aggiungono dopo il loro Pokémon di base (la card tiene la GIF di PokeAPI; senza, per una Mega, quella di Showdown e mai la figura ferma)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'public-editor-trainer.js'), 'utf8');
    const m = /function conMega\(specie, forme\) \{[\s\S]*?\n    \}\n/.exec(src);
    assert.ok(m, 'conMega esiste');
    const conMega = new Function(`${m[0]}; return conMega;`)();
    const specie = [{ name: 'venusaur', id: 3 }, { name: 'charizard', id: 6 }, { name: 'blastoise', id: 9 }];
    const forme = [{ name: 'charizard-mega-y', id: 10035 }, { name: 'venusaur-mega', id: 10033 }, { name: 'charizard-mega-x', id: 10034 }, { name: 'pikachu-cosplay', id: 10080 }, { name: 'floette-mega', id: 10300 }];
    assert.deepEqual(conMega(specie, forme).map(p => p.name), ['venusaur', 'venusaur-mega', 'charizard', 'charizard-mega-x', 'charizard-mega-y', 'blastoise', 'floette-mega']);
    assert.deepEqual(conMega(specie, []), specie);
    assert.match(src, /offset=1025/);
    assert.match(card, /if \(!gif \|\| \(\/-mega\(-\[xyz\]\)\?\$\/\.test\(nome\) && \/\\\/official-artwork\\\/\/\.test\(gif\)\)\) gif = gifShowdown\(nomeGrezzo, brillante\);/);
});

test('targhette del titolo e della personalità: bordo, ombra e angoli seguono lo stile della carta; la personalità ha il colore dell\'allenatore', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'style-public-card.css'), 'utf8');
    assert.match(css, /body \.pp-titolo\.hub-title-badge \{\s*border: max\(2px, calc\(var\(--pp-bordo\) \* 0\.75\)\) solid #000 !important;\s*border-radius: calc\(var\(--pp-raggio\) \* 0\.4\);\s*box-shadow: calc\(var\(--pp-ombra\) \* 0\.4\) calc\(var\(--pp-ombra\) \* 0\.4\) 0 #000 !important;/);
    assert.match(css, /body \.pp-targa-personalita\.hub-title-badge \{\s*background-color: var\(--pp-giocatore\) !important;\s*color: var\(--pp-giocatore-ink\);/);
    assert.match(css, /\.hub-title-badge\.famiglia-sabotatore \{ --pp-fam: #c0449f; \}/);
    // nessun valore di --d dentro un calc con un'altra misura (px × lunghezza non vale e butta via la regola)
    assert.doesNotMatch(css.slice(css.indexOf('body .pp-titolo.hub-title-badge'), css.indexOf('/* le targhette sul palco:')), /var\(--d/);
});
