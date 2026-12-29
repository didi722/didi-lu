'use strict';
// Editor del regolamento (rules.html): il testo scritto dagli admin passa da Regolamento.pulisci() prima di salvarsi e prima di mostrarsi,
// le modifiche stanno in settings/regolamento (già scrivibile solo dagli admin), la matita compare solo agli admin.
//
//   npm test        (dalla cartella principale)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../docs/regolamento.js');

const docs = f => fs.readFileSync(path.join(__dirname, '..', 'docs', f), 'utf8');

// ---------- pulisci ----------
test('pulisci: tiene i tag e le classi del regolamento', () => {
    const h = '<p class="spaced-paragraph">a <strong>b</strong> <em>c</em> <u>d</u></p><h3>S</h3><h4>s</h4><ul><li>x<ul><li>y</li></ul></li></ul><ol><li>n</li></ol>'
        + '<blockquote class="custom-quote">F = a x b</blockquote>'
        + '<div class="tables-grid"><div class="table-container"><table class="neubrutal-table"><thead><tr><th>A</th></tr></thead><tbody><tr><td colspan="2">1</td></tr></tbody></table></div></div>';
    assert.equal(R.pulisci(h), h);
});

test('pulisci: via script, gestori di eventi, stile in linea e tag sconosciuti (resta il testo)', () => {
    assert.equal(R.pulisci('<p onclick="x()" style="color:red">ciao<script>alert(1)</script></p>'), '<p>ciao</p>');
    assert.equal(R.pulisci('<img src=x onerror=alert(1)>testo<iframe src="//e"></iframe><style>p{}</style>'), 'testo');
    assert.equal(R.pulisci('<span style="a">uno</span> <font color=red>due</font> <svg><circle/></svg>'), 'uno due');
    assert.equal(R.pulisci('<p class="evil spaced-paragraph" id="x" data-a="1">t</p>'), '<p class="spaced-paragraph">t</p>');
    assert.ok(!/script|onerror|onclick|style=/i.test(R.pulisci('<b onmouseover="1">x</b><!-- <script>1</script> -->')));
});

test('pulisci: i link accettano solo indirizzi sicuri; quelli web si aprono in una scheda nuova', () => {
    assert.equal(R.pulisci('<a href="https://x.it/a?b=1&c=2">w</a>'), '<a href="https://x.it/a?b=1&amp;c=2" class="inline-link" target="_blank" rel="noopener noreferrer">w</a>');
    assert.equal(R.pulisci('<a href="#cap-5">s</a>'), '<a href="#cap-5">s</a>');
    assert.equal(R.pulisci('<a href="mailto:a@b.it">m</a>'), '<a href="mailto:a@b.it">m</a>');
    assert.equal(R.pulisci('<a href="stats.html#x">p</a>'), '<a href="stats.html#x">p</a>');
    for (const cattivo of ['javascript:alert(1)', ' JaVa&#x73;cript:alert(1)', 'java\nscript:1', 'data:text/html,<b>', 'vbscript:1', '//evil.com', '']) {
        assert.equal(R.pulisci(`<a href="${cattivo}">t</a>`), 't', cattivo);
    }
});

test('pulisci: alias, div da invio, paragrafi vuoti, spazi duri, parentesi storte', () => {
    assert.equal(R.pulisci('<b>b</b><i>i</i><h1>t</h1><h2>u</h2><h5>v</h5>'), '<strong>b</strong><em>i</em><h3>t</h3><h3>u</h3><h4>v</h4>');
    assert.equal(R.pulisci('<div>riga uno</div><div><br></div><div>riga due</div>'), '<p>riga uno</p><p>riga due</p>');
    assert.equal(R.pulisci('<p>a</p><p><br></p><p> </p><p>b</p>'), '<p>a</p><p>b</p>');
    assert.equal(R.pulisci('<p>uno&nbsp;due</p>'), '<p>uno due</p>');
    assert.equal(R.pulisci('1 < 2 e 3 > 2'), '1 &lt; 2 e 3 &gt; 2');
    assert.equal(R.pulisci('<p>aperto <ul><li>x'), '<p>aperto <ul><li>x</li></ul></p>', 'chiude quello che resta aperto');
    assert.equal(R.pulisci('x</div></p>y'), 'xy', 'chiusure senza apertura si ignorano');
    assert.equal(R.pulisci(null), '');
});

test('pulisci: due volte dà lo stesso risultato', () => {
    const h = '<div>a<b>b</b></div><a href="https://x.it">l</a><table><tr><td colspan="3">1</td></tr></table><blockquote>q</blockquote>';
    const una = R.pulisci(h);
    assert.equal(R.pulisci(una), una);
});

// ---------- dati nel database ----------
test('daDatabase: solo sezioni cap-N con un html, ripulito; il titolo è testo semplice', () => {
    const r = R.daDatabase({
        'cap-3': { titolo: '<b>Hi</b> &amp; bye', html: '<p onclick="x">ok</p>', aggiornato: '2026-12-29', da: 'Didi' },
        'cap-x': { html: '<p>no</p>' },
        'altro': { html: '<p>no</p>' },
        'cap-4': { titolo: 'vuota', html: '<script>1</script>' },
        'cap-5': { titolo: 'senza html' },
        'cap-6': 'testo'
    });
    assert.deepEqual(Object.keys(r), ['cap-3']);
    assert.equal(r['cap-3'].html, '<p>ok</p>');
    assert.equal(r['cap-3'].titolo, 'Hi & bye');
    assert.deepEqual(R.daDatabase(null), {});
    assert.deepEqual(R.daDatabase('x'), {});
    assert.equal(R.titoloPulito('x'.repeat(500)).length, R.MAX_TITOLO);
    assert.equal(R.percorso('cap-2'), 'settings/regolamento/cap-2');
});

// ---------- il regolamento di oggi si può aprire e salvare senza perdere testo ----------
const testoDi = h => h.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

test('ogni sezione di rules.html passa da pulisci() con tutto il suo testo, i link, le liste e le tabelle', () => {
    const pagina = docs('rules.html');
    const sezioni = [...pagina.matchAll(/<section id="(cap-\d+)" class="rule-card">([\s\S]*?)<\/section>/g)];
    assert.equal(sezioni.length, 11);
    for (const [, id, corpo] of sezioni) {
        const senzaTitolo = corpo.replace(/<h2>[\s\S]*?<\/h2>/, '');
        const pulito = R.pulisci(senzaTitolo);
        assert.equal(testoDi(pulito), testoDi(senzaTitolo), `${id}: il testo non deve cambiare`);
        for (const tag of ['a', 'ul', 'li', 'table', 'blockquote', 'h3', 'h4']) {
            const conta = h => (h.match(new RegExp(`<${tag}[\\s>]`, 'g')) || []).length;
            assert.equal(conta(pulito), conta(senzaTitolo), `${id}: <${tag}>`);
        }
    }
});

// ---------- la pagina e l'editor ----------
test('rules.html: carica foglio e script (regolamento.js prima dell\'editor) e li avvia con il database e l\'utente', () => {
    const h = docs('rules.html');
    assert.match(h, /<link rel="stylesheet" href="style-regolamento-editor\.css">/);
    assert.match(h, /<script src="regolamento\.js"><\/script>\s*<script src="regolamento-editor\.js"><\/script>/);
    assert.match(h, /await RegolamentoEditor\.carica\(db\);\s*await RegolamentoEditor\.utente\(db, user\);/);
    assert.match(h, /id="cap-1"[\s\S]*id="cap-11"/, 'le sezioni di fabbrica restano nella pagina');
});

test('editor: legge settings/regolamento per tutti, la matita compare solo se users/<uid>/role è admin, ogni lettura e scrittura passa da pulisci', () => {
    const e = docs('regolamento-editor.js');
    assert.match(e, /db\.ref\(R\.NODO\)\.once\('value'\)\.then\(s => \(\{ dati: R\.daDatabase\(s\.val\(\)\), ordine: R\.ordineDaDatabase\(s\.val\(\)\) \}\)\)/, 'le modifiche lette si ripuliscono');
    assert.match(e, /admin = v\.role === 'admin'/);
    assert.match(e, /if \(!admin\) return;\s*sezioni\(\)\.forEach/, 'senza admin nessuna matita');
    assert.match(e, /db\.ref\(R\.percorso\(id\)\)\.set\(record\)/);
    assert.match(e, /const html = normalizza\(ed\.sorgente \? ed\.sorg\.value : ed\.testo\.innerHTML\)/, 'si salva solo testo ripulito');
    assert.match(e, /db\.ref\(R\.percorso\(id\)\)\.remove\(\)/, 'Restore original toglie la modifica');
    assert.ok(!/\bconfirm\s*\(|\bprompt\s*\(|\balert\s*\(/.test(e), 'niente finestre del browser');
});

test('editor: la barra ha tutto quello che il regolamento usa (sottotitoli, elenchi, link, citazione, tabella, HTML)', () => {
    const e = docs('regolamento-editor.js');
    for (const az of ['p', 'h3', 'h4', 'spazio', 'b', 'i', 'u', 'ul', 'ol', 'dentro', 'fuori', 'link', 'citazione', 'tabella', 'pulisci', 'annulla', 'ripeti', 'sorgente', 'riga+', 'riga-', 'col+', 'col-', 'tab-']) {
        assert.ok(e.includes(`['${az}'`), `pulsante ${az}`);
    }
    // i comandi che la barra manda sono tutti gestiti
    const gestiti = [...e.matchAll(/case '([^']+)'/g)].map(m => m[1]);
    for (const az of ['p', 'h3', 'h4', 'spazio', 'b', 'i', 'u', 'ul', 'ol', 'dentro', 'fuori', 'citazione', 'link', 'link-ok', 'link-via', 'link-no', 'tabella', 'riga+', 'riga-', 'col+', 'col-', 'tab-', 'pulisci', 'annulla', 'ripeti']) {
        assert.ok(gestiti.includes(az), `comando ${az}`);
    }
});

test('foglio dell\'editor: matita, finestra e elenco numerato nel regolamento', () => {
    const c = docs('style-regolamento-editor.css');
    for (const sel of ['.rg-matita', '.rg-overlay', '.rg-finestra', '.rg-barra', '.rg-testo.rule-card', '.rg-btn.attivo', '.rg-avviso']) assert.ok(c.includes(sel), sel);
    assert.match(c, /@media \(max-width: 700px\)/);
    assert.match(docs('style-rules.css'), /\.rule-card ol > li::before \{\s*display: none;/, 'le liste numerate non hanno anche il quadratino');
});

test('le regole del database non cambiano: settings si legge liberamente e lo scrivono solo gli admin', () => {
    const regole = fs.readFileSync(path.join(__dirname, '..', 'REGOLE-DATABASE.md'), 'utf8');
    assert.match(regole, /"settings":\s*\{ "\.read": true, "\.write": "auth != null && root\.child\('users'\)\.child\(auth\.uid\)\.child\('role'\)\.val\(\) === 'admin'" \}/);
});

// ---------- sezioni: ordine, nuove, eliminate ----------
test('ordineDaDatabase: l\'elenco delle sezioni visibili, senza doppioni né id strani; senza elenco null', () => {
    assert.deepEqual(R.ordineDaDatabase({ ordine: 'cap-2, cap-1,cap-2,cap-12,x,cap-9999,../a' }), ['cap-2', 'cap-1', 'cap-12']);
    assert.equal(R.ordineDaDatabase({}), null);
    assert.equal(R.ordineDaDatabase(null), null);
    assert.equal(R.ordineDaDatabase({ ordine: 5 }), null);
    assert.equal(R.ordineDaDatabase({ ordine: 'niente,qui' }), null);
    assert.equal(R.ordineDaDatabase({ ordine: Array.from({ length: 200 }, (_, i) => `cap-${i + 1}`).join(',') }).length, R.MAX_SEZIONI);
});

test('idNuovo: il primo cap-N dopo il più alto, anche se una sezione è stata eliminata', () => {
    assert.equal(R.idNuovo([]), 'cap-1');
    assert.equal(R.idNuovo(['cap-1', 'cap-11']), 'cap-12');
    assert.equal(R.idNuovo(['cap-3', 'cap-12', 'strano']), 'cap-13');
});

test('icone: ogni voce è una classe Font Awesome valida e senza doppioni; daDatabase scarta le altre', () => {
    const classi = R.ICONE.map(([c]) => c);
    assert.equal(new Set(classi).size, classi.length);
    classi.forEach(c => assert.ok(R.iconaValida(c), c));
    assert.equal(R.daDatabase({ 'cap-2': { html: '<p>a</p>', icona: 'fa-star' } })['cap-2'].icona, 'fa-star');
    for (const cattiva of ['star" onclick="x', 'fas fa-star', '<b>', 'FA-STAR', '']) {
        assert.equal(R.daDatabase({ 'cap-2': { html: '<p>a</p>', icona: cattiva } })['cap-2'].icona, '', cattiva);
    }
});

test('editor: la finestra "Manage sections" salva ordine e sezioni nuove in un solo aggiornamento, e le sezioni nascoste restano nella pagina', () => {
    const e = docs('regolamento-editor.js');
    assert.match(e, /agg = \{ ordine: ordine\.join\(','\) \}/);
    assert.match(e, /await db\.ref\(R\.NODO\)\.update\(agg\)/);
    assert.match(e, /agg\[r\.id\] = null/, 'una sezione aggiunta e poi eliminata sparisce dal database');
    assert.match(e, /At least one section must stay/);
    assert.match(e, /s\.hidden = true; s\.classList\.add\('rg-nascosta'\)/);
    assert.match(e, /window\.aggiornaIndiceRules/, 'l\'indice si rifà dopo ogni cambio');
    assert.match(e, /if \(create\.length\) apri\(create\[0\]\.id\)/, 'dopo aver aggiunto una sezione si apre l\'editor per scriverla');
    assert.match(docs('style-regolamento-editor.css'), /\.rule-card\.rg-nascosta, \.rule-card\[hidden\] \{ display: none !important; \}/);
    const h = docs('rules.html');
    assert.match(h, /function aggiornaIndiceRules\(\) \{\s*if \(osservatoreIndice\) osservatoreIndice\.disconnect\(\);/);
    assert.match(h, /document\.addEventListener\('DOMContentLoaded', aggiornaIndiceRules\)/);
});

// ---------- correzioni dopo la prova ----------
test('i menu a tendina del tema (controlli.js) si aprono sopra la finestra dell\'editor e Esc li chiude senza chiudere la finestra', () => {
    const c = docs('style-regolamento-editor.css');
    const z = n => Number((new RegExp(`body\\.rg-aperto \\.${n} \\{ z-index: (\\d+); \\}`).exec(c) || [])[1]);
    const finestra = Number((/\.rg-overlay \{[^}]*z-index: (\d+)/.exec(c) || [])[1]);
    assert.ok(z('ts-lista') > finestra, 'l\'elenco del menu sta sopra la finestra');
    assert.ok(z('ts-fumetto') > z('ts-lista'));
    assert.ok(Number((/\.ts-lista \{[^}]*z-index: (\d+)/.exec(docs('controlli.css')) || [])[1]) < finestra, 'senza la correzione l\'elenco resterebbe dietro');
    const e = docs('regolamento-editor.js');
    assert.equal((e.match(/document\.querySelector\('\.ts-lista'\)/g) || []).length, 2, 'editor e gestione sezioni lasciano Esc al menu aperto');
});

test('editor: paragrafo, sottotitolo e sottotitolo piccolo si escludono (on/off), e grassetto e simili si leggono dal testo vero', () => {
    const e = docs('regolamento-editor.js');
    assert.match(e, /case 'p': case 'h3': case 'h4': blocco\(az\); break;/, 'niente formatBlock del browser per i blocchi');
    assert.match(e, /const dest = blocchi\.every\(b => b\.tagName\.toLowerCase\(\) === tag\) \? 'p' : tag;/, 'stesso stile due volte = torna paragrafo');
    assert.match(e, /b: !!dentro\('strong, b'\)/, 'in un sottotitolo il grassetto non risulta acceso');
    assert.ok(!e.includes('queryCommandState'), 'lo stato non viene più dal browser');
    assert.match(e, /case 'b': if \(!dentro\('h3, h4'\)\) cmd\('bold'\)/);
});
