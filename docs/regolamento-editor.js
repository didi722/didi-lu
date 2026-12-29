// =====================================================
// EDITOR DEL REGOLAMENTO (rules.html) — solo per gli admin
//
// Per tutti: legge settings/regolamento e mette le sezioni modificate al posto di quelle scritte nella pagina (e ne aggiorna il titolo nell'indice).
// Per gli admin (users/<uid>/role === 'admin'): ogni sezione ha una piccola matita che apre l'editor. L'editor è dentro la pagina (nessuna libreria):
// titolo + testo scritto sopra un riquadro "come verrà", con la barra degli strumenti per tutto quello che il regolamento usa già: paragrafo,
// sottotitolo (h3), sottotitolo piccolo (h4), grassetto/corsivo/sottolineato, elenco puntato (anche annidato) e numerato, link (a una sezione o al web),
// citazione/formula, tabella (con righe e colonne da aggiungere o togliere) e la vista HTML per chi vuole scriverlo a mano.
// Il testo passa da Regolamento.pulisci() (regolamento.js) quando si salva e quando si legge. "Restore original" toglie la modifica e rimette il testo della pagina.
//
// "Manage sections" (in cima al regolamento, solo admin): aggiungere sezioni nuove, riordinarle con le frecce, eliminarle (le sezioni di fabbrica eliminate si possono rimettere).
// L'ordine sta in settings/regolamento/ordine (vedi regolamento.js).
//
//   RegolamentoEditor.carica(db)         legge e applica le modifiche salvate (una volta sola); risolve quando ha finito, mai in errore
//   RegolamentoEditor.utente(db, user)   mostra o toglie le matite secondo il ruolo di chi è dentro
// =====================================================
(function () {
    'use strict';
    const R = window.Regolamento;
    if (!R) return;

    let db = null;
    let dati = {};              // le modifiche salvate: { 'cap-3': { titolo, html, ... } }
    const originali = {};       // il testo scritto nella pagina, per "Restore original"
    let caricato = null;
    let admin = false;
    let nomeAdmin = '';
    let ed = null;              // l'editor aperto
    let gest = null;            // la finestra "Manage sections" aperta
    let ordineSalvato = null;   // gli id visibili, nell'ordine salvato (null = come nella pagina)
    const statiche = new Set(); // le sezioni scritte nella pagina (le altre le hanno aggiunte gli admin)
    const indice = {};          // le voci dell'indice a destra, per id di sezione
    const PROVA = '<p>This section is empty. Click the pencil to write it.</p>';

    const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const sezioni = () => Array.from(document.querySelectorAll('.rules-content .rule-card[id]')).filter(s => R.sezioneValida(s.id));
    const titoloDi = sez => { const h = sez.querySelector(':scope > h2'); return h ? R.titoloPulito(h.textContent) : sez.id; };

    // ---------- la pagina ----------
    const iconaDi = sez => { const i = sez.querySelector(':scope > h2 i'); const c = i && Array.from(i.classList).find(x => /^fa-/.test(x) && !['fa-solid', 'fa-regular', 'fa-fw'].includes(x)); return c || ''; };

    function leggiSezione(sez) {
        const h2 = sez.querySelector(':scope > h2');
        let html = '';
        for (let n = h2 ? h2.nextSibling : sez.firstChild; n; n = n.nextSibling) {
            if (n.nodeType === 1) html += n.outerHTML;
            else if (n.nodeType === 3 && n.textContent.trim()) html += esc(n.textContent);
        }
        return { titolo: titoloDi(sez), html, icona: iconaDi(sez) };
    }

    function applica(sez, titolo, html, iconaNuova) {
        const h2 = sez.querySelector(':scope > h2');
        if (h2 && (titolo || iconaNuova)) {
            let icona = h2.querySelector('i');
            const testo = titolo || titoloDi(sez);
            if (!icona && iconaNuova) { icona = document.createElement('i'); icona.className = 'fas'; }
            if (icona && iconaNuova && R.iconaValida(iconaNuova)) icona.className = `fas ${iconaNuova}`;
            h2.textContent = '';
            if (icona) h2.appendChild(icona);
            h2.appendChild(document.createTextNode((icona ? ' ' : '') + testo));
        }
        while (h2 ? h2.nextSibling : null) h2.parentNode.removeChild(h2.nextSibling);
        const prov = document.createElement('div');
        prov.innerHTML = html;
        while (prov.firstChild) sez.appendChild(prov.firstChild);
        if (indice[sez.id] && titolo) indice[sez.id].textContent = titolo;
    }

    // una sezione aggiunta da un admin: non è nella pagina, la si costruisce con le sue stesse regole
    function creaSezione(id) {
        const d = dati[id];
        const cont = document.querySelector('.rules-content');
        if (!d || !cont || document.getElementById(id)) return null;
        const sez = document.createElement('section');
        sez.id = id;
        sez.className = 'rule-card';
        sez.innerHTML = '<h2></h2>';
        cont.appendChild(sez);
        applica(sez, d.titolo || 'New section', d.html, d.icona || 'fa-scroll');
        return sez;
    }

    function voceIndice(id) {
        if (indice[id]) return indice[id];
        const a = document.createElement('a');
        a.className = 'toc-link';
        a.href = `#${id}`;
        a.textContent = titoloDi(document.getElementById(id));
        indice[id] = a;
        return a;
    }

    // ordine, sezioni nascoste e indice: dal salvataggio (ordineSalvato) o, senza, come nella pagina
    function applicaOrdine() {
        if (!ordineSalvato) return;
        const cont = document.querySelector('.rules-content');
        const nav = document.querySelector('.toc-nav');
        if (!cont) return;
        const tutte = sezioni();
        const visibili = ordineSalvato.filter(id => tutte.some(s => s.id === id));
        visibili.forEach(id => { const s = document.getElementById(id); cont.appendChild(s); s.hidden = false; s.classList.remove('rg-nascosta'); });
        tutte.filter(s => !visibili.includes(s.id)).forEach(s => { cont.appendChild(s); s.hidden = true; s.classList.add('rg-nascosta'); });
        if (nav) { nav.textContent = ''; visibili.forEach(id => nav.appendChild(voceIndice(id))); }
        if (typeof window.aggiornaIndiceRules === 'function') window.aggiornaIndiceRules();
    }

    function carica(database) {
        if (caricato) return caricato;
        db = database;
        sezioni().forEach(s => { originali[s.id] = leggiSezione(s); statiche.add(s.id); });
        document.querySelectorAll('.toc-link').forEach(a => { const id = (a.getAttribute('href') || '').slice(1); if (id) indice[id] = a; });
        const lettura = db.ref(R.NODO).once('value').then(s => ({ dati: R.daDatabase(s.val()), ordine: R.ordineDaDatabase(s.val()) }));
        const scadenza = new Promise(ok => setTimeout(() => ok(null), 6000));
        caricato = Promise.race([lettura, scadenza]).then(r => {
            if (!r) return;
            dati = r.dati;
            ordineSalvato = r.ordine;
            Object.keys(dati).forEach(id => { if (!statiche.has(id) && ordineSalvato && ordineSalvato.includes(id)) creaSezione(id); });
            sezioni().forEach(s => { if (dati[s.id] && statiche.has(s.id)) applica(s, dati[s.id].titolo, dati[s.id].html, dati[s.id].icona); });
            applicaOrdine();
            const ancora = location.hash && document.getElementById(location.hash.slice(1));
            if (ancora && (Object.keys(dati).length || ordineSalvato)) ancora.scrollIntoView();
        }).catch(e => console.warn('Regolamento: modifiche non lette', e));
        return caricato;
    }

    async function utente(database, user) {
        db = database || db;
        admin = false;
        nomeAdmin = '';
        if (user) {
            try {
                const v = (await db.ref(`users/${user.uid}`).once('value')).val() || {};
                admin = v.role === 'admin';
                nomeAdmin = String(v.name || '');
            } catch (e) { /* senza ruolo non c'è l'editor */ }
        }
        aggiornaMatite();
    }

    function aggiornaMatite() {
        document.querySelectorAll('.rg-matita, .rg-gestione-barra').forEach(b => b.remove());
        document.body.classList.toggle('rg-admin', admin);
        if (!admin) return;
        sezioni().forEach(sez => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'rg-matita';
            b.title = 'Edit this section';
            b.setAttribute('aria-label', `Edit section: ${titoloDi(sez)}`);
            b.innerHTML = '<i class="fas fa-pencil-alt" aria-hidden="true"></i>';
            b.addEventListener('click', () => apri(sez.id));
            sez.insertBefore(b, sez.firstChild);
        });
        const cont = document.querySelector('.rules-content');
        if (cont) {
            const barra = document.createElement('div');
            barra.className = 'rg-gestione-barra';
            barra.innerHTML = '<button type="button" class="rg-btn rg-btn-testo"><i class="fas fa-sort" aria-hidden="true"></i> Manage sections</button>';
            barra.firstChild.addEventListener('click', apriGestione);
            cont.insertBefore(barra, cont.firstChild);
        }
    }

    // ---------- l'editor ----------
    const BARRA = [
        [['p', 'Text', null, 'Normal paragraph'], ['h3', 'Subtitle', null, 'Subtitle (like "What is the League?")'], ['h4', 'Small title', null, 'Small title inside a subtitle'], ['spazio', null, 'fa-arrows-alt-v', 'More space above this paragraph']],
        [['b', null, 'fa-bold', 'Bold (Ctrl+B)'], ['i', null, 'fa-italic', 'Italic (Ctrl+I)'], ['u', null, 'fa-underline', 'Underline (Ctrl+U)']],
        [['ul', null, 'fa-list-ul', 'Bullet list'], ['ol', null, 'fa-list-ol', 'Numbered list'], ['dentro', null, 'fa-indent', 'Make it a sub-point (inside a list)'], ['fuori', null, 'fa-outdent', 'Back to the previous level (inside a list)']],
        [['link', null, 'fa-link', 'Link to a section or a web page'], ['citazione', null, 'fa-quote-right', 'Quote / formula box'], ['tabella', null, 'fa-table', 'Insert a table']],
        [['pulisci', null, 'fa-eraser', 'Clear formatting'], ['annulla', null, 'fa-undo', 'Undo (Ctrl+Z)'], ['ripeti', null, 'fa-redo', 'Redo']],
        [['sorgente', null, 'fa-code', 'Edit the HTML']]
    ];
    const BARRA_TABELLA = [['riga+', '+ Row', 'Add a row below'], ['riga-', '− Row', 'Remove this row'], ['col+', '+ Column', 'Add a column on the right'], ['col-', '− Column', 'Remove this column'], ['tab-', 'Delete table', 'Delete the whole table']];

    const bottone = ([az, testo, icona, tip]) => `<button type="button" class="rg-btn" data-az="${az}" title="${esc(tip)}" aria-label="${esc(tip)}">${icona ? `<i class="fas ${icona}" aria-hidden="true"></i>` : esc(testo)}</button>`;

    function opzioniIcone(attuale) {
        const lista = R.ICONE.some(([c]) => c === attuale) || !attuale ? R.ICONE : [[attuale, 'Current'], ...R.ICONE];
        return lista.map(([c, n]) => `<option value="${c}"${c === attuale ? ' selected' : ''}>${esc(n)}</option>`).join('');
    }

    function apri(id) {
        if (ed) return;
        const sez = document.getElementById(id);
        if (!sez) return;
        const att = leggiSezione(sez);
        const sovrascritta = !!dati[id] && !!originali[id];
        const opzioniSez = sezioni().filter(x => !x.hidden).map(x => `<option value="${x.id}">${esc(titoloDi(x))}</option>`).join('');
        const ov = document.createElement('div');
        ov.className = 'rg-overlay';
        ov.innerHTML = `
            <div class="rg-finestra" role="dialog" aria-modal="true" aria-label="Edit rulebook section">
                <div class="rg-testa"><span>Edit section</span><button type="button" class="rg-chiudi" data-az="chiudi" aria-label="Close">&times;</button></div>
                <div class="rg-corpo">
                    <div class="rg-intestazione">
                        <label class="rg-campo rg-campo-titolo">Section title<input type="text" class="rg-titolo" maxlength="${R.MAX_TITOLO}" value="${esc(att.titolo)}"></label>
                        <label class="rg-campo">Icon<select class="rg-icona">${opzioniIcone(att.icona)}</select></label>
                    </div>
                    <div class="rg-barra" role="toolbar" aria-label="Formatting">
                        ${BARRA.map(g => `<span class="rg-gruppo">${g.map(bottone).join('')}</span>`).join('')}
                        <span class="rg-gruppo rg-tab">${BARRA_TABELLA.map(([az, t, tip]) => `<button type="button" class="rg-btn rg-btn-tab" data-az="${az}" title="${esc(tip)}">${esc(t)}</button>`).join('')}</span>
                    </div>
                    <div class="rg-link" hidden>
                        <select class="rg-link-tipo" aria-label="Link type"><option value="sez">A section of the rulebook</option><option value="web">A web address</option></select>
                        <select class="rg-link-sez" aria-label="Section">${opzioniSez}</select>
                        <input type="text" class="rg-link-url" placeholder="https://…" aria-label="Web address" hidden>
                        <button type="button" class="rg-btn rg-btn-testo" data-az="link-ok">Apply</button>
                        <button type="button" class="rg-btn rg-btn-testo" data-az="link-via">Remove link</button>
                        <button type="button" class="rg-btn rg-btn-testo" data-az="link-no">Cancel</button>
                    </div>
                    <div class="rg-area">
                        <div class="rg-testo rule-card" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="Section text"></div>
                        <textarea class="rg-sorgente" spellcheck="false" hidden aria-label="Section HTML"></textarea>
                    </div>
                </div>
                <div class="rg-piede">
                    <span class="rg-stato" role="status"></span>
                    ${sovrascritta ? '<button type="button" class="rg-btn rg-btn-testo rg-ripristina" data-az="ripristina">Restore original</button>' : ''}
                    <button type="button" class="rg-btn rg-btn-testo" data-az="chiudi">Cancel</button>
                    <button type="button" class="rg-btn rg-btn-testo rg-salva" data-az="salva">Save</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
        document.body.classList.add('rg-aperto');
        const q = s => ov.querySelector(s);
        ed = {
            id, sez, ov, sporco: false, avvisato: false, ripristinoChiesto: false, selezione: null, sorgente: false, occupato: false,
            titolo: q('.rg-titolo'), icona: q('.rg-icona'), testo: q('.rg-testo'), sorg: q('.rg-sorgente'), stato: q('.rg-stato'), link: q('.rg-link'),
            linkTipo: q('.rg-link-tipo'), linkSez: q('.rg-link-sez'), linkUrl: q('.rg-link-url'), barra: q('.rg-barra')
        };
        ed.testo.innerHTML = normalizza(att.html);
        if (!ed.testo.querySelector('*')) ed.testo.innerHTML = '<p><br></p>';
        try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* ripiego: i div diventano paragrafi in pulisci() */ }
        ov.addEventListener('mousedown', e => { if (e.target.closest('.rg-btn')) e.preventDefault(); });      // il pulsante non ruba la selezione al testo
        ov.addEventListener('click', clic);
        ov.addEventListener('keydown', tasto, true);
        ed.testo.addEventListener('input', segnaSporco);
        ed.sorg.addEventListener('input', segnaSporco);
        ed.titolo.addEventListener('input', segnaSporco);
        ed.icona.addEventListener('change', segnaSporco);
        ed.testo.addEventListener('paste', incolla);
        ed.linkTipo.addEventListener('change', () => { ed.linkSez.hidden = ed.linkTipo.value !== 'sez'; ed.linkUrl.hidden = ed.linkTipo.value !== 'web'; });
        document.addEventListener('selectionchange', aggiornaStato);
        ed.testo.focus();
        aggiornaStato();
    }

    function chiudi(forza) {
        if (!ed) return;
        if (!forza && ed.sporco && !ed.avvisato) {
            ed.avvisato = true;
            messaggio('You have unsaved changes. Click Cancel again to discard them.', true);
            return;
        }
        document.removeEventListener('selectionchange', aggiornaStato);
        ed.ov.remove();
        document.body.classList.remove('rg-aperto');
        ed = null;
    }

    function messaggio(t, errore) {
        if (!ed) return;
        ed.stato.textContent = t || '';
        ed.stato.classList.toggle('rg-errore', !!errore);
    }

    function segnaSporco() { if (ed) { ed.sporco = true; ed.avvisato = false; ed.ripristinoChiesto = false; if (ed.stato.classList.contains('rg-errore')) messaggio(''); } }

    function tasto(e) {
        if (e.key === 'Escape') {
            if (document.querySelector('.ts-lista')) return;                 // un menu a tendina aperto (controlli.js) si chiude da solo con Esc
            e.preventDefault(); e.stopPropagation(); if (!ed.link.hidden) ed.link.hidden = true; else chiudi(false);
        }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); salva(); }
        else if (e.key === 'Enter' && !e.shiftKey && !ed.sorgente && e.target === ed.testo) {
            // invio in una riga vuota della citazione: se ne esce (come negli elenchi)
            const bq = nelTesto(dentro('blockquote'));
            if (bq && !bq.textContent.trim()) { e.preventDefault(); citazione(); }
        }
    }

    function clic(e) {
        if (e.target === ed.ov) { chiudi(false); return; }
        const b = e.target.closest('[data-az]');
        if (!b || b.disabled) return;
        const az = b.dataset.az;
        if (az === 'chiudi') chiudi(false);
        else if (az === 'salva') salva();
        else if (az === 'ripristina') ripristina();
        else if (az === 'sorgente') alternaSorgente();
        else if (!ed.sorgente) comando(az);
    }

    // ---------- selezione e comandi ----------
    const cmd = (nome, val) => { ed.testo.focus(); try { document.execCommand(nome, false, val); } catch (e) { /* comando non supportato */ } segnaSporco(); aggiornaStato(); };

    function nodoSelezione() {
        const s = getSelection();
        if (!s || !s.rangeCount) return null;
        const n = s.anchorNode;
        const el = n && (n.nodeType === 1 ? n : n.parentElement);
        return el && ed.testo.contains(el) ? el : null;
    }
    const dentro = sel => { const n = nodoSelezione(); return n ? n.closest(sel) : null; };
    const nelTesto = x => x && ed.testo.contains(x) && x !== ed.testo ? x : null;

    function comando(az) {
        switch (az) {
            case 'p': case 'h3': case 'h4': blocco(az); break;
            case 'spazio': { const p = nelTesto(dentro('p')); if (p) { p.classList.toggle('spaced-paragraph'); if (!p.getAttribute('class')) p.removeAttribute('class'); segnaSporco(); aggiornaStato(); } break; }
            case 'b': if (!dentro('h3, h4')) cmd('bold'); break;       // i titoli sono già in grassetto: lì il comando lo toglierebbe soltanto nell'anteprima
            case 'i': cmd('italic'); break;
            case 'u': cmd('underline'); break;
            case 'ul': case 'ol': lista(az); break;
            case 'dentro': if (dentro('li')) cmd('indent'); break;
            case 'fuori': if (dentro('li')) cmd('outdent'); break;
            case 'citazione': citazione(); break;
            case 'link': apriLink(); break;
            case 'link-ok': applicaLink(); break;
            case 'link-via': togliLink(); break;
            case 'link-no': ed.link.hidden = true; ed.testo.focus(); break;
            case 'tabella': inserisciTabella(); break;
            case 'riga+': case 'riga-': case 'col+': case 'col-': case 'tab-': modificaTabella(az); break;
            case 'pulisci': cmd('removeFormat'); cmd('unlink'); break;
            case 'annulla': cmd('undo'); break;
            case 'ripeti': cmd('redo'); break;
            default: break;
        }
    }

    // Paragrafo, sottotitolo e sottotitolo piccolo sono UNO solo per volta: un blocco è o l'uno o l'altro (mai uno dentro l'altro).
    // Cliccare lo stile che il blocco ha già lo toglie (torna paragrafo); cliccarne un altro lo sostituisce.
    function blocco(tag) {
        ed.testo.focus();
        const s = getSelection();
        if (!s.rangeCount) return;
        const range = s.getRangeAt(0);
        const blocchi = Array.from(ed.testo.querySelectorAll('p, h3, h4')).filter(b => range.intersectsNode(b) && !b.parentElement.closest('p, h3, h4, li, td, th, blockquote') && !b.closest('li, td, th, blockquote'));
        if (!blocchi.length) {
            if (dentro('li, td, th, blockquote')) { if (tag !== 'p') messaggio('A subtitle can only go on a normal paragraph, not inside a list, a table or a quote.', true); return; }
            cmd('formatBlock', `<${tag}>`);
            return;
        }
        const dest = blocchi.every(b => b.tagName.toLowerCase() === tag) ? 'p' : tag;
        const punti = puntiSelezione();
        const cambiati = new Map();
        blocchi.forEach(b => {
            if (b.tagName.toLowerCase() === dest) return;
            const n = document.createElement(dest);
            while (b.firstChild) n.appendChild(b.firstChild);
            if (!n.firstChild) n.innerHTML = '<br>';
            b.replaceWith(n);
            cambiati.set(b, n);
        });
        if (punti) rimettiSelezione([cambiati.get(punti[0]) || punti[0], punti[1], cambiati.get(punti[2]) || punti[2], punti[3]], blocchi[blocchi.length - 1]);
        segnaSporco();
        aggiornaStato();
    }

    // Gli elenchi si fanno a mano: insertUnorderedList del browser li annida dentro i paragrafi (<p><ul>) e porta il cursore a inizio riga.
    function puntiSelezione() { const s = getSelection(); return s.rangeCount ? [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset] : null; }
    function rimettiSelezione(punti, ripiego) {
        const s = getSelection();
        const ok = punti && punti[0] && punti[2] && ed.testo.contains(punti[0]) && ed.testo.contains(punti[2]);
        if (ok) { try { s.setBaseAndExtent(punti[0], punti[1], punti[2], punti[3]); return; } catch (e) { /* si ripiega */ } }
        if (ripiego) { const r = document.createRange(); r.selectNodeContents(ripiego); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
    }

    function lista(az) {
        const tag = az;                                  // 'ul' | 'ol'
        ed.testo.focus();
        const s = getSelection();
        if (!s.rangeCount) return;
        const range = s.getRangeAt(0);
        const punti = puntiSelezione();
        const li = nelTesto(dentro('li'));
        if (li) {
            const elenco = li.parentElement;
            if (elenco.tagName.toLowerCase() !== tag) {                      // da puntato a numerato (e viceversa)
                const nuovo = document.createElement(tag);
                while (elenco.firstChild) nuovo.appendChild(elenco.firstChild);
                elenco.replaceWith(nuovo);
            } else if (/^(UL|OL|LI)$/.test(elenco.parentElement.tagName)) {   // un sotto-punto: si torna al livello sopra
                cmd('outdent');
                return;
            } else {                                                          // si toglie l'elenco: i punti selezionati tornano paragrafi
                const scelti = Array.from(elenco.children).filter(c => c.tagName === 'LI' && range.intersectsNode(c));
                const dopo = Array.from(elenco.children).slice(Array.from(elenco.children).indexOf(scelti[scelti.length - 1]) + 1);
                let ancora = elenco;
                const nodi = [];
                scelti.forEach(l => {
                    const par = document.createElement('p');
                    const sotto = [];
                    Array.from(l.childNodes).forEach(n => { if (/^(UL|OL)$/.test(n.nodeName)) sotto.push(n); else par.appendChild(n); });
                    if (!par.firstChild) par.innerHTML = '<br>';
                    nodi.push(par, ...sotto);
                    l.remove();
                });
                if (dopo.length) { const resto = document.createElement(tag); dopo.forEach(l => resto.appendChild(l)); nodi.push(resto); }
                nodi.forEach(n => { ancora.after(n); ancora = n; });
                if (!elenco.children.length) elenco.remove();
            }
        } else {
            const blocchi = Array.from(ed.testo.children).filter(c => /^(P|H3|H4)$/.test(c.tagName) && range.intersectsNode(c));
            if (!blocchi.length) { cmd(tag === 'ul' ? 'insertUnorderedList' : 'insertOrderedList'); return; }
            const nuovo = document.createElement(tag);
            blocchi.forEach(b => { const l = document.createElement('li'); while (b.firstChild) l.appendChild(b.firstChild); if (!l.firstChild) l.innerHTML = '<br>'; nuovo.appendChild(l); });
            blocchi[0].before(nuovo);
            blocchi.forEach(b => b.remove());
        }
        rimettiSelezione(punti, ed.testo.querySelector('li:last-child') || ed.testo);
        segnaSporco();
        aggiornaStato();
    }

    function citazione() {
        const bq = nelTesto(dentro('blockquote'));
        ed.testo.focus();
        if (bq) {
            const p = document.createElement('p');
            while (bq.firstChild) {
                const f = bq.firstChild;
                if (f.nodeType === 3 || /^(A|STRONG|EM|B|I|U|BR|CODE|SUP|SUB|SPAN)$/.test(f.nodeName)) p.appendChild(f);      // testo sciolto: va in un paragrafo
                else { if (p.firstChild) { bq.parentNode.insertBefore(p.cloneNode(true), bq); p.textContent = ''; } bq.parentNode.insertBefore(f, bq); }
            }
            if (p.firstChild) bq.parentNode.insertBefore(p, bq);
            bq.remove();
            segnaSporco();
        } else cmd('formatBlock', '<blockquote>');
        aggiornaStato();
    }

    // ---------- link ----------
    function apriLink() {
        const s = getSelection();
        ed.selezione = s && s.rangeCount && ed.testo.contains(s.getRangeAt(0).commonAncestorContainer) ? s.getRangeAt(0).cloneRange() : null;
        const a = nelTesto(dentro('a'));
        const href = a ? a.getAttribute('href') || '' : '';
        if (href.startsWith('#') && Array.from(ed.linkSez.options).some(o => `#${o.value}` === href)) { ed.linkTipo.value = 'sez'; ed.linkSez.value = href.slice(1); ed.linkUrl.value = ''; }
        else if (href) { ed.linkTipo.value = 'web'; ed.linkUrl.value = href; }
        else { ed.linkTipo.value = ed.linkTipo.value || 'sez'; ed.linkUrl.value = ''; }
        ed.linkSez.hidden = ed.linkTipo.value !== 'sez';
        ed.linkUrl.hidden = ed.linkTipo.value !== 'web';
        ed.link.hidden = false;
        (ed.linkTipo.value === 'web' ? ed.linkUrl : ed.linkSez).focus();
    }

    function ripristinaSelezione() {
        ed.testo.focus();
        if (ed.selezione) { const s = getSelection(); s.removeAllRanges(); s.addRange(ed.selezione); }
    }

    function applicaLink() {
        let href;
        if (ed.linkTipo.value === 'sez') href = `#${ed.linkSez.value}`;
        else {
            let v = ed.linkUrl.value.trim();
            if (v && !/^([a-z][a-z0-9+.-]*:|#)/i.test(v)) v = `https://${v}`;
            href = R.hrefSicuro(v);
            if (!href) { messaggio('That address does not look right. Use a web address like https://example.com', true); return; }
        }
        ripristinaSelezione();
        const esistente = nelTesto(dentro('a'));
        if (esistente) esistente.setAttribute('href', href);
        else {
            const s = getSelection();
            if (!s.rangeCount || s.isCollapsed) {
                const etichetta = ed.linkTipo.value === 'sez' ? ed.linkSez.selectedOptions[0].textContent : href;
                document.execCommand('insertHTML', false, `<a href="${esc(href)}">${esc(etichetta)}</a>&nbsp;`);
            } else document.execCommand('createLink', false, href);
        }
        ed.link.hidden = true;
        messaggio('');
        segnaSporco();
        aggiornaStato();
    }

    function togliLink() {
        ripristinaSelezione();
        const a = nelTesto(dentro('a'));
        if (a) { while (a.firstChild) a.parentNode.insertBefore(a.firstChild, a); a.remove(); } else document.execCommand('unlink');
        ed.link.hidden = true;
        segnaSporco();
        aggiornaStato();
    }

    // ---------- tabelle ----------
    function inserisciTabella() {
        const cella = (t, testo) => `<${t}>${testo}</${t}>`;
        const riga = (t, testi) => `<tr>${testi.map(x => cella(t, x)).join('')}</tr>`;
        const html = '<div class="table-container"><table class="neubrutal-table"><thead>' + riga('th', ['Title', 'Title']) + '</thead><tbody>' + riga('td', ['Text', 'Text']) + riga('td', ['Text', 'Text']) + '</tbody></table></div><p><br></p>';
        cmd('insertHTML', html);
    }

    function modificaTabella(az) {
        const cella = nelTesto(dentro('td, th'));
        const tabella = cella && cella.closest('table');
        if (!tabella) return;
        const riga = cella.parentElement;
        const colonna = Array.from(riga.children).indexOf(cella);
        const vuota = tag => { const c = document.createElement(tag); c.innerHTML = '<br>'; return c; };
        if (az === 'riga+') {
            const nuova = document.createElement('tr');
            Array.from(riga.children).forEach(() => nuova.appendChild(vuota('td')));
            const corpo = riga.parentElement.tagName === 'THEAD' ? (tabella.tBodies[0] || tabella.appendChild(document.createElement('tbody'))) : riga.parentElement;
            if (riga.parentElement.tagName === 'THEAD') corpo.insertBefore(nuova, corpo.firstChild); else riga.after(nuova);
        } else if (az === 'riga-') {
            if (tabella.rows.length <= 1) { messaggio('A table needs at least one row. Use Delete table to remove it.', true); return; }
            const sezione = riga.parentElement;
            riga.remove();
            if (!sezione.rows.length && sezione.tagName !== 'TBODY') sezione.remove();
        } else if (az === 'col+') {
            Array.from(tabella.rows).forEach(r => { const rif = r.children[colonna]; const c = vuota(r.parentElement.tagName === 'THEAD' ? 'th' : 'td'); if (rif) rif.after(c); else r.appendChild(c); });
        } else if (az === 'col-') {
            if (riga.children.length <= 1) { messaggio('A table needs at least one column. Use Delete table to remove it.', true); return; }
            Array.from(tabella.rows).forEach(r => { if (r.children[colonna]) r.children[colonna].remove(); });
        } else if (az === 'tab-') {
            const contenitore = tabella.closest('.table-container');
            (contenitore && ed.testo.contains(contenitore) ? contenitore : tabella).remove();
        }
        segnaSporco();
        aggiornaStato();
    }

    // ---------- incolla, stato della barra, vista HTML ----------
    function incolla(e) {
        e.preventDefault();
        const cd = e.clipboardData || window.clipboardData;
        if (!cd) return;
        const html = cd.getData('text/html');
        const testo = cd.getData('text/plain');
        const pronto = html ? R.pulisci(html) : esc(testo).replace(/\r?\n/g, '<br>');
        document.execCommand('insertHTML', false, pronto);
        segnaSporco();
    }

    function aggiornaStato() {
        if (!ed) return;
        const li = dentro('li');
        const attivo = {
            // lo stato viene dal testo vero: dentro un sottotitolo il grassetto "c'è già" per il browser, ma non per chi scrive
            b: !!dentro('strong, b'), i: !!dentro('em, i'), u: !!dentro('u'),
            ul: !!li && li.parentElement.tagName === 'UL', ol: !!li && li.parentElement.tagName === 'OL',
            p: !!nelTesto(dentro('p')), h3: !!dentro('h3'), h4: !!dentro('h4'),
            citazione: !!dentro('blockquote'), link: !!dentro('a'), spazio: !!dentro('p.spaced-paragraph')
        };
        ed.barra.querySelectorAll('.rg-btn[data-az]').forEach(b => { const az = b.dataset.az; if (az in attivo) b.classList.toggle('attivo', !!attivo[az]); });
        ed.barra.classList.toggle('in-tabella', !!dentro('td, th'));
    }

    // l'editor del browser a volte lascia blocchi dentro i paragrafi (<p><ul>…): si fa rileggere il testo al parser e si ripulisce di nuovo
    function normalizza(html) {
        const prov = document.createElement('div');
        prov.innerHTML = R.pulisci(html);
        return R.pulisci(prov.innerHTML);
    }

    const impagina = h => h.replace(/(<\/(?:p|h3|h4|li|ul|ol|blockquote|table|thead|tbody|tr|div)>)(?!\n)/g, '$1\n');

    function alternaSorgente() {
        ed.link.hidden = true;
        if (!ed.sorgente) {
            ed.sorg.value = impagina(normalizza(ed.testo.innerHTML));
            ed.testo.hidden = true;
            ed.sorg.hidden = false;
            ed.sorg.focus();
        } else {
            ed.testo.innerHTML = normalizza(ed.sorg.value) || '<p><br></p>';
            ed.sorg.hidden = true;
            ed.testo.hidden = false;
            ed.testo.focus();
        }
        ed.sorgente = !ed.sorgente;
        ed.ov.classList.toggle('rg-vista-html', ed.sorgente);
        const b = ed.ov.querySelector('[data-az="sorgente"]');
        if (b) b.classList.toggle('attivo', ed.sorgente);
        aggiornaStato();
    }

    // ---------- salva e ripristina ----------
    function raccogli() {
        const html = normalizza(ed.sorgente ? ed.sorg.value : ed.testo.innerHTML);
        const titolo = R.titoloPulito(ed.titolo.value) || titoloDi(ed.sez);
        if (!html) { messaggio('The section is empty. Write something, or use Restore original.', true); return null; }
        if (html.length > R.MAX_HTML) { messaggio('The text is too long for one section. Split it in two.', true); return null; }
        return { titolo, html, icona: ed.icona.value };
    }

    function occupato(si) {
        ed.occupato = si;
        ed.ov.querySelectorAll('.rg-piede button').forEach(b => { b.disabled = si; });
    }

    async function salva() {
        if (!ed || ed.occupato) return;
        const v = raccogli();
        if (!v) return;
        const { id, sez } = ed;
        occupato(true);
        messaggio('Saving…');
        const record = { titolo: v.titolo, html: v.html, icona: v.icona, aggiornato: new Date().toISOString(), da: nomeAdmin };
        try {
            await db.ref(R.percorso(id)).set(record);
            dati[id] = record;
            applica(sez, v.titolo, v.html, v.icona);
            chiudi(true);
            avviso('Section saved');
        } catch (e) {
            console.error('Regolamento: salvataggio', e);
            if (ed) { occupato(false); messaggio(/permission/i.test(String(e && e.message)) ? 'Only admins can save the rulebook (permission denied).' : 'Could not save. Check your connection and try again.', true); }
        }
    }

    async function ripristina() {
        if (!ed || ed.occupato) return;
        if (!ed.ripristinoChiesto) { ed.ripristinoChiesto = true; messaggio('This removes your edits and brings back the original text. Click Restore original again to confirm.', true); return; }
        const { id, sez } = ed;
        const orig = originali[id];
        occupato(true);
        messaggio('Restoring…');
        try {
            await db.ref(R.percorso(id)).remove();
            delete dati[id];
            if (orig) applica(sez, orig.titolo, orig.html, orig.icona);
            chiudi(true);
            avviso(orig ? 'Original text restored' : 'Edits removed: reload the page to see the original text');
        } catch (e) {
            console.error('Regolamento: ripristino', e);
            if (ed) { occupato(false); messaggio('Could not restore. Try again.', true); }
        }
    }

    function avviso(t) {
        const el = document.createElement('div');
        el.className = 'rg-avviso';
        el.textContent = t;
        el.setAttribute('role', 'status');
        document.body.appendChild(el);
        setTimeout(() => el.classList.add('rg-avviso-via'), 2200);
        setTimeout(() => el.remove(), 2800);
    }

    // ---------- aggiungere, riordinare ed eliminare le sezioni ----------
    function apriGestione() {
        if (ed || gest) return;
        const righe = sezioni().map(sez => ({ id: sez.id, titolo: titoloDi(sez), icona: iconaDi(sez), nuova: !statiche.has(sez.id), creata: true, eliminata: sez.hidden }));
        const ov = document.createElement('div');
        ov.className = 'rg-overlay';
        ov.innerHTML = `
            <div class="rg-finestra rg-finestra-stretta" role="dialog" aria-modal="true" aria-label="Manage rulebook sections">
                <div class="rg-testa"><span>Manage sections</span><button type="button" class="rg-chiudi" data-g="chiudi" aria-label="Close">&times;</button></div>
                <div class="rg-corpo">
                    <p class="rg-aiuto">Use the arrows to change the order. A deleted section disappears from the page and from the index; the original ones can be restored from here.</p>
                    <ol class="rg-righe"></ol>
                    <div><button type="button" class="rg-btn rg-btn-testo" data-g="aggiungi"><i class="fas fa-plus" aria-hidden="true"></i> Add section</button></div>
                </div>
                <div class="rg-piede">
                    <span class="rg-stato" role="status"></span>
                    <button type="button" class="rg-btn rg-btn-testo" data-g="chiudi">Cancel</button>
                    <button type="button" class="rg-btn rg-btn-testo rg-salva" data-g="salva">Save</button>
                </div>
            </div>`;
        document.body.appendChild(ov);
        document.body.classList.add('rg-aperto');
        gest = { ov, righe, sporco: false, avvisato: false, occupato: false, lista: ov.querySelector('.rg-righe'), stato: ov.querySelector('.rg-stato') };
        ov.addEventListener('click', clicGestione);
        ov.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('.ts-lista')) { e.preventDefault(); e.stopPropagation(); chiudiGestione(false); } }, true);
        ov.addEventListener('input', e => {
            const li = e.target.closest('.rg-riga');
            if (!li) return;
            const r = gest.righe[+li.dataset.i];
            if (e.target.classList.contains('rg-riga-titolo')) r.titolo = e.target.value;
            segnaGestione();
        });
        ov.addEventListener('change', e => {
            const li = e.target.closest('.rg-riga');
            if (li && e.target.classList.contains('rg-riga-icona')) { gest.righe[+li.dataset.i].icona = e.target.value; disegnaRighe(); segnaGestione(); }
        });
        disegnaRighe();
        ov.querySelector('[data-g="aggiungi"]').focus();
    }

    function messaggioGestione(t, errore) { if (gest) { gest.stato.textContent = t || ''; gest.stato.classList.toggle('rg-errore', !!errore); } }
    function segnaGestione() { if (gest) { gest.sporco = true; gest.avvisato = false; messaggioGestione(''); } }

    function disegnaRighe() {
        let n = 0;
        gest.lista.innerHTML = gest.righe.map((r, i) => {
            const nuovaDaScrivere = !r.creata;
            if (!r.eliminata) n++;
            const nome = nuovaDaScrivere
                ? `<input type="text" class="rg-riga-titolo" maxlength="${R.MAX_TITOLO}" value="${esc(r.titolo)}" placeholder="Title of the new section" aria-label="Title of the new section"><select class="rg-riga-icona" aria-label="Icon">${opzioniIcone(r.icona || 'fa-scroll')}</select>`
                : `<span class="rg-nome">${esc(r.titolo)}</span>${r.eliminata ? '<span class="rg-etichetta">Deleted</span>' : ''}${r.nuova ? '<span class="rg-etichetta rg-etichetta-nuova">Added</span>' : ''}`;
            return `<li class="rg-riga${r.eliminata ? ' rg-eliminata' : ''}" data-i="${i}">
                <span class="rg-num">${r.eliminata ? '–' : n}</span>
                <i class="fas ${esc(r.icona || 'fa-scroll')} rg-ic" aria-hidden="true"></i>
                ${nome}
                <span class="rg-azioni">
                    <button type="button" class="rg-btn" data-g="su" title="Move up" aria-label="Move up"${i === 0 ? ' disabled' : ''}><i class="fas fa-arrow-up" aria-hidden="true"></i></button>
                    <button type="button" class="rg-btn" data-g="giu" title="Move down" aria-label="Move down"${i === gest.righe.length - 1 ? ' disabled' : ''}><i class="fas fa-arrow-down" aria-hidden="true"></i></button>
                    <button type="button" class="rg-btn rg-btn-testo" data-g="canc">${r.eliminata ? 'Restore' : 'Delete'}</button>
                </span>
            </li>`;
        }).join('');
    }

    function collegamentiA(id, escluse) {
        return sezioni().filter(s => !s.hidden && s.id !== id && !escluse.has(s.id) && s.querySelector(`a[href="#${id}"]`)).map(titoloDi);
    }

    function clicGestione(e) {
        if (e.target === gest.ov) { chiudiGestione(false); return; }
        const b = e.target.closest('[data-g]');
        if (!b || b.disabled || gest.occupato) return;
        const az = b.dataset.g;
        const li = b.closest('.rg-riga');
        const i = li ? +li.dataset.i : -1;
        const righe = gest.righe;
        if (az === 'chiudi') chiudiGestione(false);
        else if (az === 'salva') salvaGestione();
        else if (az === 'aggiungi') {
            if (righe.length >= R.MAX_SEZIONI) { messaggioGestione(`At most ${R.MAX_SEZIONI} sections.`, true); return; }
            righe.push({ id: R.idNuovo([...righe.map(r => r.id), ...Object.keys(dati)]), titolo: '', icona: 'fa-scroll', nuova: true, creata: false, eliminata: false });
            disegnaRighe();
            segnaGestione();
            const campi = gest.lista.querySelectorAll('.rg-riga-titolo');
            campi[campi.length - 1].focus();
        } else if (az === 'su' && i > 0) { [righe[i - 1], righe[i]] = [righe[i], righe[i - 1]]; disegnaRighe(); segnaGestione(); }
        else if (az === 'giu' && i >= 0 && i < righe.length - 1) { [righe[i + 1], righe[i]] = [righe[i], righe[i + 1]]; disegnaRighe(); segnaGestione(); }
        else if (az === 'canc' && i >= 0) {
            const r = righe[i];
            if (!r.creata) righe.splice(i, 1);                                   // una riga appena aggiunta e mai salvata: sparisce e basta
            else if (r.eliminata) r.eliminata = false;
            else {
                if (righe.filter(x => !x.eliminata).length <= 1) { messaggioGestione('At least one section must stay.', true); return; }
                r.eliminata = true;
                const eliminate = new Set(righe.filter(x => x.eliminata).map(x => x.id));
                const da = collegamentiA(r.id, eliminate);
                disegnaRighe();
                segnaGestione();
                if (da.length) messaggioGestione(`Heads up: ${da.slice(0, 3).join(', ')}${da.length > 3 ? '…' : ''} links to this section. Those links will lead nowhere.`, true);
                return;
            }
            disegnaRighe();
            segnaGestione();
        }
    }

    function chiudiGestione(forza) {
        if (!gest) return;
        if (!forza && gest.sporco && !gest.avvisato) {
            gest.avvisato = true;
            messaggioGestione('You have unsaved changes. Click Cancel again to discard them.', true);
            return;
        }
        gest.ov.remove();
        document.body.classList.remove('rg-aperto');
        gest = null;
    }

    async function salvaGestione() {
        if (!gest || gest.occupato) return;
        const righe = gest.righe;
        const vuota = righe.find(r => !r.creata && !R.titoloPulito(r.titolo));
        if (vuota) { messaggioGestione('Give every new section a title.', true); gest.lista.querySelector(`.rg-riga[data-i="${righe.indexOf(vuota)}"] .rg-riga-titolo`).focus(); return; }
        const ordine = righe.filter(r => !r.eliminata).map(r => r.id);
        if (!ordine.length) { messaggioGestione('At least one section must stay.', true); return; }
        const agg = { ordine: ordine.join(',') };
        const adesso = new Date().toISOString();
        const create = righe.filter(r => !r.creata && !r.eliminata);
        create.forEach(r => { agg[r.id] = { titolo: R.titoloPulito(r.titolo), html: PROVA, icona: R.iconaValida(r.icona) ? r.icona : 'fa-scroll', aggiornato: adesso, da: nomeAdmin }; });
        const tolte = righe.filter(r => r.creata && r.nuova && r.eliminata);      // una sezione aggiunta e poi eliminata sparisce per davvero
        tolte.forEach(r => { agg[r.id] = null; });
        gest.occupato = true;
        gest.ov.querySelectorAll('button').forEach(b => { b.disabled = true; });
        messaggioGestione('Saving…');
        try {
            await db.ref(R.NODO).update(agg);
        } catch (e) {
            console.error('Regolamento: salvataggio dell\'ordine', e);
            if (gest) {
                gest.occupato = false;
                gest.ov.querySelectorAll('button').forEach(b => { b.disabled = false; });
                disegnaRighe();
                messaggioGestione(/permission/i.test(String(e && e.message)) ? 'Only admins can save the rulebook (permission denied).' : 'Could not save. Check your connection and try again.', true);
            }
            return;
        }
        tolte.forEach(r => { const el = document.getElementById(r.id); if (el) el.remove(); delete dati[r.id]; delete indice[r.id]; });
        create.forEach(r => { dati[r.id] = R.daDatabase({ [r.id]: agg[r.id] })[r.id]; creaSezione(r.id); });
        ordineSalvato = ordine;
        applicaOrdine();
        aggiornaMatite();
        chiudiGestione(true);
        avviso('Sections saved');
        if (create.length) apri(create[0].id);          // si apre subito l'editor per scrivere la prima sezione nuova
    }

    window.RegolamentoEditor = { carica, utente };
})();
