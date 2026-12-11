'use strict';
// matches.html: i quadrati dei showdown, la finestra delle squadre iscritte e il replay nello stile dei temi (colori, angoli, ombre e
// caratteri dal tema attivo), il replay senza la scritta "SET N" e con i badge dei due team.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DOCS = path.join(__dirname, '..', 'docs');
const leggi = f => fs.readFileSync(path.join(DOCS, f), 'utf8');
const matches = leggi('matches.html');
const showdownCss = leggi('showdown.css');
const finestreCss = leggi('finestre.css');

test('i quadrati dei showdown: una finestrina a tabellone con striscia, una riga per allenatore sul suo colore pieno, set vinti, data', () => {
    const markup = matches.slice(matches.indexOf("sdCard.className = 'showdown-summary-card'"), matches.indexOf('container.appendChild(sdCard)'));
    for (const parte of ['sd-card-barra', 'sd-category-tag', 'sd-lato sd-lato-1', 'sd-lato sd-lato-2', 'sd-punti', 'sd-card-footer', 'sd-date-text']) {
        assert.ok(markup.includes(parte), parte);
    }
    // i colori dei due allenatori e chi vince (adesivo WIN, numero giallo) arrivano come variabili e classi
    assert.match(markup, /setProperty\('--lato1', colorePlayer\(p1Name\)\)/);
    assert.match(markup, /setProperty\('--lato2', colorePlayer\(p2Name\)\)/);
    assert.match(markup, /classList\.add\(`vince-\$\{chiVince\}`\)/);
    assert.match(markup, /<i class="sd-win">WIN<\/i>/);
    // i nomi si escono dal markup con escape (un nome non può rompere la pagina), e il nome intero sta nel title
    assert.match(markup, /title="\$\{esc\(p1Name\)\}"/);
    assert.match(markup, /\$\{esc\(info\.categoria \|\| "OU"\)\}/);
    // niente più nomi a scorrimento con la larghezza fissa a 5 caratteri
    assert.doesNotMatch(markup, /sd-name-container|scrollBounce/);
});

test('showdown.css: i quadrati e la finestra delle squadre usano solo le variabili del tema (niente colori o angoli fissi)', () => {
    const quadrati = showdownCss.slice(showdownCss.indexOf('I QUADRATI DEI SHOWDOWN NELL\'ELENCO'), showdownCss.indexOf('LA FINESTRA DELLE SQUADRE ISCRITTE'));
    const finestra = showdownCss.slice(showdownCss.indexOf('LA FINESTRA DELLE SQUADRE ISCRITTE'));
    for (const [nome, css] of [['quadrati', quadrati], ['finestra', finestra]]) {
        assert.ok(css.length > 1500, nome);
        for (const v of ['--nb-ink', '--nb-raggio', '--nb-sh-s', '--nb-rot', '--nb-font-titoli', '--nb-giallo']) assert.ok(css.includes(v), `${nome}: ${v}`);
        // i temi cambiano colori, ombre e angoli, mai spessori dei bordi: i bordi sono 2, 3 o 4 px in tutti
        for (const m of css.matchAll(/border(?:-top)?:\s*(\d+)px/g)) assert.ok([0, 2, 3, 4].includes(+m[1]), `${nome}: bordo di ${m[1]}px`);
        assert.doesNotMatch(css, /data-tema/, `${nome}: nessun tema scritto a mano, solo variabili`);
    }
    // il vincitore spicca (sopra l'altro, ombra più grande), il suo numero è giallo su nero; la striscia ha i tre pallini
    assert.match(quadrati, /\.vince-1 \.sd-lato-1,[\s\S]*?\.vince-2 \.sd-lato-2 \{[^}]*z-index: 1;[^}]*var\(--nb-sh-4/);
    assert.match(quadrati, /\.vince-1 \.sd-lato-1 \.sd-punti,\s*\.showdown-summary-card\.vince-2 \.sd-lato-2 \.sd-punti \{[^}]*color: var\(--nb-giallo/);
    // niente puntini (mezzatinta) né sulle righe degli allenatori né sulla carta dei quadrati
    const rigaLato = /\.showdown-summary-card \.sd-lato \{[^}]*\}/.exec(quadrati)[0];
    assert.doesNotMatch(rigaLato, /--nb-motivo|radial-gradient/, 'la riga dell\'allenatore è un colore pieno');
    const carta = /\.showdown-summary-card \{[^}]*\}/.exec(quadrati)[0];
    assert.doesNotMatch(carta, /--nb-motivo|radial-gradient/, 'la carta è liscia');
    assert.match(quadrati, /#ff5f57[\s\S]*#febc2e[\s\S]*#28c840/);
    // movimento ridotto
    assert.match(quadrati, /prefers-reduced-motion: reduce/);
    assert.match(finestra, /prefers-reduced-motion: reduce/);
});

test('squadre iscritte: i tasti degli allenatori prendono il colore dalla variabile --tab (niente più stili in linea a forza)', () => {
    const tab = matches.slice(matches.indexOf("const btnTab = document.createElement('button')"), matches.indexOf('tabsContainer.appendChild(btnTab)'));
    assert.match(tab, /btnTab\.style\.setProperty\('--tab', player\.color\)/);
    assert.doesNotMatch(tab, /'important'/, 'niente !important in linea');
    assert.match(tab, /class="player-tab-avatar"/);
    assert.match(matches, /Pick a trainer to see their registered teams\./);
    assert.match(showdownCss, /#modal-registered-teams \.player-tab-btn \{[\s\S]*?background: var\(--tab\) !important/);
    // la finestra ha la striscia, la X gialla e il titolo nero come le altre
    assert.match(showdownCss, /#modal-registered-teams \.pokemon-theme-modal::before \{\s*content: "TEAMS · SANT'ALVISE PKMN LEAGUE"/);
    assert.match(showdownCss, /#modal-registered-teams \.close-modal-btn \{[\s\S]*?background: var\(--nb-giallo/);
});

test('replay: niente "SET N" accanto ai tasti dei set (il numero sta nel tasto), e i badge dei due team nella testata', () => {
    const replay = matches.slice(matches.indexOf('async function apriMatch('), matches.indexOf('window.gestisciClickReplay'));
    assert.doesNotMatch(replay, /set-etichetta|set-riga|SET \$\{numSet\}/);
    assert.match(replay, /<span class="set-num" aria-hidden="true">\$\{numSet\}<\/span>\$\{winInitial\}/);
    assert.match(replay, /aria-label="Set \$\{numSet\}, won by \$\{winInitial\}"/);
    // la testata: nome e badge di ogni team, e i badge si montano per i due giocatori con il loro team
    assert.match(replay, /data-replay-badge="1"[\s\S]*data-replay-badge="2"/);
    assert.match(replay, /BadgeTeam\.montaMini\(db, miniHeader\.querySelector\(`\[data-replay-badge="\$\{lato\}"\]`\)/);
    assert.match(replay, /\[sdData\.info\.player1, teamDidi, '1'\], \[sdData\.info\.player2, teamLu, '2'\]/);
    assert.ok(!finestreCss.includes('.set-etichetta') && !finestreCss.includes('.set-riga'), 'finestre.css non stila più la scritta');
    assert.match(finestreCss, /#replayModal \.btn-set \.set-num \{/);
    const badge = leggi('badge-team.js');
    // nella testata ci sono solo le medagliette vinte (niente progresso: quello è nel Box del giocatore), ognuna con la sua descrizione al passaggio
    assert.match(badge, /function montaMini\(db, casella, \{ giocatore, team, valido, max = 4 \} = \{\}\) \{\s*return montaBarra\(db, casella, \{ giocatore, team, valido, max \}\);/);
    assert.match(badge, /montaBarra, montaMini, riempiCard/);
    assert.match(leggi('badge-team.css'), /\.bt-mini \{/);
    // matches.html carica quello che serve ai badge
    for (const f of ['statistiche.js', 'fiocchi.js', 'badge-team.js']) assert.match(matches, new RegExp(`<script src="${f}"></script>`));
});

test('"Registered teams" e la finestra della sfida seguono il tema scelto (colori, angoli, caratteri, ombre)', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'matches.html'), 'utf8');
    const tasto = html.slice(html.indexOf('class="btn-registered-teams blur-target"'), html.indexOf('REGISTERED TEAMS\n    </button>'));
    assert.match(tasto, /background: var\(--nb-giallo, #ffbd44\)/);
    assert.match(tasto, /font-family: var\(--nb-font-titoli/);
    assert.match(tasto, /letter-spacing: var\(--nb-spaziatura/);
    assert.doesNotMatch(tasto, /onmouseenter|onmouseleave/, 'il passaggio del mouse lo fa il CSS, con l\'ombra del tema');
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'finestre.css'), 'utf8');
    assert.match(css, /\.btn-registered-teams:hover \{[^}]*var\(--nb-sh-m/);
    assert.match(css, /\.sfida-card \{ background: var\(--nb-carta, #fff\); color: var\(--nb-testo, #000\)/);
    assert.match(css, /\.sfida-card \.sfida-azioni :is\(\.btn-save, \.btn-cancel\) \{[^}]*border-radius: var\(--nb-raggio, 0px\)[^}]*var\(--nb-font-titoli/);
    assert.match(css, /\.sfida-card \.sfida-azioni \.btn-save \{ background: var\(--nb-verde/);
    assert.match(css, /\.sfida-card \.sfida-formato\.scelto \{ background: var\(--nb-giallo/);
});

test('home: senza un leader niente "---" sotto il punto di domanda; la tab dello stato non copre i titoli lunghi', () => {
    const idx = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
    assert.match(idx, /\$\{targetName === "---" \? "" : `<div id="display-box-/);
    const nb = fs.readFileSync(path.join(__dirname, '..', 'docs', 'nb-pagine.css'), 'utf8');
    assert.match(nb, /body\.pg-index \.season-card::before \{[^}]*position: relative;[^}]*align-self: flex-start;[^}]*margin: -17px 0 8px 14px;/, 'la tab è in flusso: il titolo viene dopo di lei');
    assert.doesNotMatch(nb, /body\.pg-index \.season-card::before \{[^}]*position: absolute/);
});

test('classifica della stagione: ci sono anche gli iscritti che non hanno ancora giocato (a zero), sia nei RANKINGS sia nella tabella completa', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'matches.html'), 'utf8');
    const a = html.indexOf('function unisciIscrittiInClassifica'), b = html.indexOf('async function renderRankings');
    assert.ok(a > 0 && b > a);
    const confrontaClassifica = (x, y) => { const n = v => Number(v) || 0; return n(y.points) - n(x.points) || n(y.won) - n(x.won) || n(y.setW) - n(x.setW) || String(x.name || '').localeCompare(String(y.name || '')); };
    const unisci = new Function('confrontaClassifica', `${html.slice(a, b)}; return unisciIscrittiInClassifica;`)(confrontaClassifica);
    const r = unisci({ Didi: { points: 15, won: 6, setW: 12, sdWon: 2, sdLost: 1 }, Lukiani: { points: 14, won: 5, setW: 10 } }, { didi: 'didi', Zeno: true, ilaria: 'ilaria', ' Lukiani ': true });
    assert.deepEqual(r.map(p => p.name), ['Didi', 'Lukiani', 'ilaria', 'Zeno'], 'chi ha giocato in classifica, gli altri sotto in ordine alfabetico, nessun doppione');
    assert.deepEqual(r.find(p => p.name === 'Zeno'), { name: 'Zeno', points: 0, won: 0, lost: 0, setW: 0, setL: 0, sdWon: 0, sdLost: 0 });
    assert.deepEqual(unisci(null, null), []);
    assert.match(html, /sortedPlayers = unisciIscrittiInClassifica\(leaderboardData, iscritti\)/);
    assert.match(html, /sorted = unisciIscrittiInClassifica\(leaderboardData, iscrittiData\)\.map/);
});

test('home: il contenuto della card parte dall\'alto se è più alto della card (un titolo su tre righe non esce sopra, sotto la tab)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'nb-pagine.css'), 'utf8');
    assert.match(css, /body\.pg-index \.season-card \{ justify-content: safe center; \}/);
});

test('home: le card di una stagione in corso o finita non hanno la tab LIVE NOW / FINISHED', () => {
    const nb = fs.readFileSync(path.join(__dirname, '..', 'docs', 'nb-pagine.css'), 'utf8');
    assert.match(nb, /\.season-card\.status-playing::before,\s*body\.pg-index \.season-card\.status-closed::before,\s*body\.pg-index \.season-card\.status-terminata::before \{ display: none; \}/);
    assert.doesNotMatch(nb, /content: "● LIVE NOW"|content: "FINISHED"/);
});

test('home: nelle card con l\'avatar titolo, avatar e nome sono distanziati in modo uguale (avatar a metà), con aria dal bordo in alto', () => {
    const nb = fs.readFileSync(path.join(__dirname, '..', 'docs', 'nb-pagine.css'), 'utf8');
    assert.match(nb, /\.season-card:has\(\.winner-avatar-home\) \{ justify-content: space-evenly !important; align-items: center; padding-top: 16px !important; padding-bottom: 16px !important; \}/);
    // anche .rules-preview (riga flex inline) e il wrapper diventano trasparenti: avatar e nome sono elementi della card in colonna, non uno di fianco all'altro
    assert.match(nb, /\.rules-preview:has\(\.winner-avatar-home\),\s*body\.pg-index \.season-card \.winner-content-wrapper:has\(\.winner-avatar-home\) \{ display: contents !important; \}/);
    assert.match(nb, /\.season-card:has\(\.winner-avatar-home\) \{ flex-direction: column !important; \}/);
});

test('app: con la lobby aperta l\'insegna del formato non copre il tasto Ready', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app-battaglia.css'), 'utf8');
    assert.match(css, /html\.app body:has\(#lobby:not\(\[hidden\]\)\) \.cab-insegna \{ display: none; \}/);
});

test('showdown: nel punteggio di ogni match i pallini dicono chi ha vinto ogni set (sopra chi sta a sinistra, sotto chi sta a destra, vuoto tratteggiato per il set perso)', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'matches.html'), 'utf8');
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'showdown.css'), 'utf8');
    assert.match(html, /const pallini = \(m, colore1, colore2, fila\) =>/);
    assert.match(html, /\$\{pallini\(m, p1\.base, p2\.base, 'sopra'\)\}[\s\S]*sd-pp-num[\s\S]*\$\{pallini\(m, p1\.base, p2\.base, 'sotto'\)\}/);
    assert.match(html, /x\.v === lato \? `<span class="sd-pp sd-pp-pieno" style="--c: \$\{esc\(colore\)\};"><\/span>` : '<span class="sd-pp sd-pp-vuoto"><\/span>'/);
    assert.match(css, /\.sd-pp-pieno \{ background: var\(--c, #fff\);/);
    assert.match(css, /\.sd-pp-vuoto \{ visibility: hidden; \}/);
    assert.match(css, /\.sd-pp-num \{[^}]*position: relative; top: \.1em;/);      // le cifre di Josefin Sans stanno alte nella riga: misurate, così sono a metà tra le due file
});

test('matches: il nome lungo della stagione sta tra la colonna delle pubblicità e i tasti in alto a destra (si rimpicciolisce e va a capo)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'docs', 'temi.css'), 'utf8');
    const blocco = css.slice(css.indexOf('@media (min-width: 901px) and (max-width: 1500px) {\n    body.pg-matches .top-bar-inner'));
    assert.match(blocco, /body\.pg-matches \.top-bar-inner \{ padding-left: calc\(var\(--nb-ads, 220px\) \+ 20px\); padding-right: 320px;/);
    assert.match(blocco, /body\.pg-matches #hub-title-display \{[^}]*white-space: normal;[^}]*font-size: clamp\(1\.5rem, 2\.8vw, 2\.5rem\);/);
});

test('replay da PC: lo spazio riservato alla console comprende padding e gap della finestra (niente scroll su un niente)', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'matches.html'), 'utf8');
    assert.match(html, /const spaziature = \(parseFloat\(stileModal\.paddingTop\) \|\| 0\) \+ \(parseFloat\(stileModal\.paddingBottom\) \|\| 0\) \+ 5 \* \(parseFloat\(stileModal\.rowGap\) \|\| 0\) \+ 8;/);
    assert.match(html, /const riservatoBase = alto\('\.replay-mini-header'\) \+ alto\('\.replay-comandi'\) \+ alto\('#replayMomenti'\) \+ sotto \+ spaziature;/);
});
