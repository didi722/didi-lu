// =====================================================
// REGOLAMENTO — le modifiche degli admin al testo di rules.html
//
// Il regolamento resta scritto nell'HTML della pagina (è il testo "di fabbrica"). Quando un admin modifica una sezione dall'editor
// (regolamento-editor.js) il testo nuovo si salva in  settings/regolamento/<id sezione>  = { titolo, html, aggiornato, da }
// e la pagina lo mette al posto di quello di fabbrica. Togliendo il nodo si torna al testo originale.
// Nessuna regola del database in più: `settings` si legge liberamente e lo scrivono solo gli admin.
//
// L'ordine e le sezioni eliminate stanno in settings/regolamento/ordine: l'elenco delle sezioni che si vedono, nell'ordine in cui si vedono. Una sezione di fabbrica che
// non c'è nell'elenco è nascosta (si può rimettere); una nuova (cap-12, cap-13…) esiste solo se ha il suo nodo e sta nell'elenco. Senza `ordine` la pagina è quella di fabbrica.
//
// L'HTML salvato lo mostriamo a tutti, quindi passa SEMPRE da pulisci() (sia quando si salva, sia quando si legge): solo i tag e le classi
// che il regolamento usa già, link sicuri, niente stile in linea, niente script.
//
//   Regolamento.pulisci(html)             l'HTML ripulito (stringa)
//   Regolamento.titoloPulito(testo)       il titolo come testo semplice, al massimo 120 caratteri
//   Regolamento.sezioneValida(id)         'cap-3' sì, qualsiasi altra cosa no
//   Regolamento.daDatabase(valore)        { 'cap-3': { titolo, html, icona } } dal nodo settings/regolamento, scartando le voci rotte
//   Regolamento.ordineDaDatabase(valore)  ['cap-1', 'cap-12', …] le sezioni visibili e il loro ordine (settings/regolamento/ordine, "cap-1,cap-12,…"), o null se non è mai stato cambiato
//   Regolamento.idNuovo(ids)              il prossimo 'cap-N' libero
//   Regolamento.ICONE                     [[classe Font Awesome, nome]] tra cui scegliere l'icona di una sezione
//   Regolamento.percorso(id)              'settings/regolamento/cap-3'
//   Regolamento.NODO                      'settings/regolamento'
// =====================================================
(function (radice, fabbrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabbrica();
    else radice.Regolamento = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const NODO = 'settings/regolamento';
    const MAX_TITOLO = 120;
    const MAX_HTML = 60000;
    const MAX_SEZIONI = 60;
    const ICONE = [['fa-book-open', 'Book'], ['fa-scroll', 'Scroll'], ['fa-shield-alt', 'Shield'], ['fa-sitemap', 'Structure'], ['fa-calculator', 'Calculator'], ['fa-trophy', 'Trophy'], ['fa-gamepad', 'Gamepad'],
        ['fa-tools', 'Tools'], ['fa-balance-scale', 'Scales'], ['fa-edit', 'Edit'], ['fa-crown', 'Crown'], ['fa-award', 'Award'], ['fa-star', 'Star'], ['fa-flag', 'Flag'], ['fa-users', 'People'],
        ['fa-gavel', 'Gavel'], ['fa-list-ul', 'List'], ['fa-info-circle', 'Info'], ['fa-exclamation-triangle', 'Warning'], ['fa-lightbulb', 'Idea'], ['fa-heart', 'Heart'], ['fa-fire', 'Fire'],
        ['fa-bolt', 'Bolt'], ['fa-handshake', 'Handshake'], ['fa-calendar-alt', 'Calendar'], ['fa-clipboard-list', 'Checklist'], ['fa-question-circle', 'Question'], ['fa-bullhorn', 'Announcement'],
        ['fa-medal', 'Medal'], ['fa-comments', 'Chat']];

    // tag ammessi (dopo gli alias); le classi ammesse per ognuno sono quelle che il foglio di stile del regolamento conosce
    const TAG = new Set(['p', 'br', 'hr', 'h3', 'h4', 'ul', 'ol', 'li', 'a', 'strong', 'em', 'u', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'code', 'sup', 'sub']);
    const VUOTI = new Set(['br', 'hr']);
    const ALIAS = { b: 'strong', i: 'em', h1: 'h3', h2: 'h3', h5: 'h4', h6: 'h4' };
    const CLASSI = { p: ['spaced-paragraph'], a: ['inline-link'], blockquote: ['custom-quote'], table: ['neubrutal-table'], div: ['table-container', 'tables-grid'] };
    // da scartare con tutto il loro contenuto
    const DA_BUTTARE = /<(script|style|iframe|object|embed|template|noscript|textarea|select|svg|math|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

    const esc = t => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    function decodifica(t) {
        return String(t)
            .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff) || 32))
            .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff) || 32))
            .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
    }

    // un indirizzo si accetta solo se è di una forma nota: web, ancora della pagina, mail, pagina del sito
    function hrefSicuro(grezzo) {
        const v = decodifica(grezzo).replace(/[\u0000-\u0020\u007f-\u009f]+/g, '');
        if (!v || v.length > 2000) return '';
        if (/^https?:\/\/[^\s"'<>]+$/i.test(v)) return v;
        if (/^#[A-Za-z0-9_-]*$/.test(v)) return v;
        if (/^mailto:[^\s"'<>]+$/i.test(v)) return v;
        if (/^[A-Za-z0-9_\-/.]+\.html(\?[A-Za-z0-9_=&.-]*)?(#[A-Za-z0-9_-]*)?$/.test(v)) return v;
        return '';
    }

    function attributi(grezzo) {
        const r = {};
        const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
        let m;
        while ((m = re.exec(grezzo || ''))) {
            const nome = m[1].toLowerCase();
            if (!(nome in r)) r[nome] = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : '';
        }
        return r;
    }

    const classiAmmesse = (tag, attr) => String(attr.class || '').split(/\s+/).filter(c => (CLASSI[tag] || []).includes(c));

    function pulisci(html) {
        let s = String(html == null ? '' : html);
        s = s.replace(/<!--[\s\S]*?-->/g, '').replace(DA_BUTTARE, '');
        const out = [];
        const pila = [];     // { orig, dest } dei tag aperti: dest null = tag tolto (resta il contenuto)
        const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)|</g;
        let m;
        while ((m = re.exec(s))) {
            if (m[4] != null) { out.push(m[4].replace(/&nbsp;/gi, ' ').replace(/>/g, '&gt;')); continue; }
            if (!m[2]) { out.push('&lt;'); continue; }
            const chiude = m[1] === '/';
            const orig = m[2].toLowerCase();
            if (chiude) {
                let i = pila.length - 1;
                while (i >= 0 && pila[i].orig !== orig) i--;
                if (i < 0) continue;
                while (pila.length > i) { const t = pila.pop(); if (t.dest) out.push(`</${t.dest}>`); }
                continue;
            }
            const attr = attributi(m[3]);
            let dest = ALIAS[orig] || orig;
            if (orig === 'div') {
                const c = classiAmmesse('div', attr);
                // un div "da tabella" resta tale; gli altri (li crea l'invio di alcuni browser) diventano paragrafi, o spariscono dentro un blocco di testo
                dest = c.length ? 'div' : (pila.some(t => ['p', 'h3', 'h4'].includes(t.dest)) ? null : 'p');
            }
            if (dest && !TAG.has(dest)) dest = null;
            if (VUOTI.has(dest)) { out.push(`<${dest}>`); continue; }
            let apertura = '';
            if (dest) {
                const c = classiAmmesse(dest, attr);
                if (dest === 'a') {
                    const href = hrefSicuro(attr.href);
                    if (!href) dest = null;
                    else {
                        const esterno = /^https?:/i.test(href);
                        apertura = `<a href="${esc(href)}"${esterno ? ' class="inline-link" target="_blank" rel="noopener noreferrer"' : ''}>`;
                    }
                } else if (dest === 'blockquote') apertura = '<blockquote class="custom-quote">';
                else if (dest === 'table') apertura = '<table class="neubrutal-table">';
                else if (dest === 'td' || dest === 'th') {
                    const n = k => { const v = parseInt(attr[k], 10); return v > 1 && v <= 12 ? ` ${k}="${v}"` : ''; };
                    apertura = `<${dest}${n('colspan')}${n('rowspan')}>`;
                } else apertura = `<${dest}${c.length ? ` class="${c.join(' ')}"` : ''}>`;
            }
            if (dest) out.push(apertura);
            pila.push({ orig, dest });
        }
        while (pila.length) { const t = pila.pop(); if (t.dest) out.push(`</${t.dest}>`); }
        return out.join('')
            .replace(/<p(?:\s[^>]*)?>(?:\s|<br>)*<\/p>/g, '')       // paragrafi vuoti (l'invio a vuoto li crea)
            .replace(/[ \t]+\n/g, '\n').trim();
    }

    function titoloPulito(testo) {
        return decodifica(String(testo == null ? '' : testo).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, MAX_TITOLO);
    }

    const sezioneValida = id => /^cap-\d{1,3}$/.test(String(id));
    const iconaValida = c => /^fa-[a-z0-9-]{1,30}$/.test(String(c));
    const percorso = id => `${NODO}/${id}`;

    function daDatabase(valore) {
        const r = {};
        if (!valore || typeof valore !== 'object') return r;
        for (const [id, v] of Object.entries(valore)) {
            if (!sezioneValida(id) || !v || typeof v !== 'object' || typeof v.html !== 'string') continue;
            const html = pulisci(v.html.slice(0, MAX_HTML));
            if (!html) continue;
            r[id] = { titolo: titoloPulito(v.titolo), html, icona: iconaValida(v.icona) ? String(v.icona) : '', aggiornato: String(v.aggiornato || ''), da: String(v.da || '').slice(0, 60) };
        }
        return r;
    }

    // null = l'ordine non è mai stato toccato; altrimenti gli id delle sezioni visibili, senza doppioni, nell'ordine salvato
    function ordineDaDatabase(valore) {
        const grezzo = valore && typeof valore === 'object' ? valore.ordine : null;
        if (typeof grezzo !== 'string') return null;
        const ids = [];
        grezzo.split(',').map(x => x.trim()).forEach(id => { if (sezioneValida(id) && !ids.includes(id) && ids.length < MAX_SEZIONI) ids.push(id); });
        return ids.length ? ids : null;
    }

    function idNuovo(ids) {
        const max = (ids || []).reduce((m, id) => { const n = sezioneValida(id) ? parseInt(String(id).slice(4), 10) : 0; return n > m ? n : m; }, 0);
        return `cap-${max + 1}`;
    }

    return { NODO, MAX_TITOLO, MAX_HTML, MAX_SEZIONI, ICONE, pulisci, titoloPulito, sezioneValida, iconaValida, percorso, daDatabase, ordineDaDatabase, idNuovo, hrefSicuro };
});
