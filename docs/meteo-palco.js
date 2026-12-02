// =====================================================
// METEO DEL PALCO — la grandine (battle.html)
//
// Lo schermo di Showdown disegna da sé la pioggia, il sole, la tempesta di sabbia e la neve, ma la grandine (Hail) non ha nessuna animazione: nel nostro simulatore ce
// l'ha. Quando il meteo del campo è la grandine un canvas trasparente, davanti al campo e dietro a tutto il resto (lobby, cartelli), fa cadere chicchi di ghiaccio in pixel art
// (come gli sprite dello schermo): tre profondità, in diagonale, a raffiche; a terra fanno un lampo e schizzano pixel. Il meteo è quello vero della partita (battle.weather):
// compare quando parte la grandine (anche quella fissa di un formato) e si dissolve quando finisce. Non cambia niente della partita.
//
//   MeteoPalco.grandine(S)        i chicchi: { frame(ctx, dt, t) }; S = { w, h } (la tela piccola, in pixel: il palco diviso PIXEL)
//   MeteoPalco.collega(opzioni)   { doc, win, contenitore, meteo: () => 'hail' | ... }  -> { ferma() }: controlla il meteo e, con la grandine, anima un canvas nel contenitore
//
// Funziona nel browser (self.MeteoPalco) e in Node (le particelle con un finto contesto: test/meteo-palco.test.js).
// =====================================================
(function (radice, fabbrica) {
    const M = fabbrica();
    if (typeof module === 'object' && module.exports) module.exports = M;
    else radice.MeteoPalco = M;
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const rnd = (a, b) => a + Math.random() * (b - a);
    const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
    const TAU = Math.PI * 2;

    // =================================================
    // GRANDINE in pixel art (come lo schermo di Showdown, che ha sprite e fondali a pixel): si disegna su una tela piccola (S.w × S.h pixel, ingrandita dal browser senza
    // sfumature) con quadratini interi. Tre strati: chicchi lontani (1 pixel, lenti, a mezz'aria), medi (2 pixel) e vicini (3 pixel con la faccia in ombra e la scia),
    // tutti in diagonale sbattuti dal vento a raffiche. Arrivati a terra (più in basso i vicini, più in alto i lontani: la prospettiva) fanno un lampo bianco e
    // schizzano pixel; i vicini più grossi rimbalzano una volta. In cima un velo azzurro freddo, e un po' di gelo ai bordi.
    // =================================================
    function grandine(S) {
        const { w, h } = S;
        const scala = clamp((w * h) / (160 * 120), 0.5, 4);          // il numero dei chicchi segue la grandezza della tela
        const STRATI = [
            { dim: 1, vy: 62, n: 80, suolo: [0.58, 0.68], alfa: 0.6, colore: '#d6ebfb' },
            { dim: 2, vy: 104, n: 52, suolo: [0.68, 0.84], alfa: 0.85, colore: '#ffffff' },
            { dim: 3, vy: 158, n: 24, suolo: [0.84, 0.98], alfa: 1, colore: '#ffffff' }
        ];
        const nuovo = (st, inizio) => ({
            st, x: rnd(-0.15 * w, 1.3 * w), y: inizio ? rnd(-0.2 * h, 0.95 * h) : rnd(-0.18 * h, -2),
            vy: st.vy * rnd(0.9, 1.12), suolo: h * rnd(st.suolo[0], st.suolo[1]), rimbalzo: st.dim === 3 && Math.random() < 0.4, rimbalzato: false
        });
        const chicchi = [];
        for (const st of STRATI) for (let i = 0, n = Math.round(st.n * scala); i < n; i++) chicchi.push(nuovo(st, true));
        const schizzi = [];            // i pixel che saltano a terra
        const lampi = [];              // i lampi bianchi dell'impatto

        const pixel = (ctx, x, y, dim, colore, alfa) => {
            ctx.globalAlpha = alfa;
            ctx.fillStyle = colore;
            ctx.fillRect(Math.round(x), Math.round(y), dim, dim);
        };
        function impatto(c) {
            const n = c.st.dim;
            for (let i = 0; i < n + 1; i++) schizzi.push({ x: c.x, y: c.suolo, vx: rnd(-14, 8) * (0.5 + n * 0.3), vy: -rnd(14, 34) * (0.5 + n * 0.3), vita: rnd(0.22, 0.42), eta: 0 });
            lampi.push({ x: c.x, y: c.suolo, larg: 2 + n * 2, vita: 0.13, eta: 0, alfa: 0.35 + n * 0.2 });
        }

        return {
            frame(ctx, dt, t) {
                const raffica = 1 + 0.2 * Math.sin(t * 0.8) + 0.2 * Math.max(0, Math.sin(t * 0.21 + 1));
                ctx.globalAlpha = 1;

                // il velo freddo: azzurro in alto che sfuma, e il gelo ai bordi
                const alto = ctx.createLinearGradient(0, 0, 0, h * 0.7);
                alto.addColorStop(0, 'rgba(140,185,235,0.30)');
                alto.addColorStop(1, 'rgba(140,185,235,0)');
                ctx.fillStyle = alto;
                ctx.fillRect(0, 0, w, h);
                const bordi = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
                bordi.addColorStop(0, 'rgba(225,240,255,0)');
                bordi.addColorStop(1, 'rgba(225,240,255,0.32)');
                ctx.fillStyle = bordi;
                ctx.fillRect(0, 0, w, h);

                // i lampi a terra
                for (let i = lampi.length - 1; i >= 0; i--) {
                    const l = lampi[i];
                    l.eta += dt;
                    if (l.eta >= l.vita) { lampi.splice(i, 1); continue; }
                    ctx.globalAlpha = l.alfa * (1 - l.eta / l.vita);
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(Math.round(l.x - l.larg / 2), Math.round(l.y), l.larg, 1);
                }

                // i chicchi, dai lontani ai vicini
                for (const c of chicchi) {
                    const st = c.st;
                    c.y += c.vy * dt;
                    c.x -= c.vy * 0.4 * raffica * dt;                   // in diagonale, verso sinistra
                    if (c.x < -0.2 * w) c.x += w * 1.45;
                    if (c.y >= c.suolo) {
                        impatto(c);
                        if (c.rimbalzo && !c.rimbalzato) { c.rimbalzato = true; c.y = c.suolo - 1; c.vy = -c.vy * 0.26; }
                        else Object.assign(c, nuovo(st, false));
                        continue;
                    }
                    if (c.rimbalzato && c.vy < 0) c.vy += 260 * dt;      // il rimbalzo sale e ricade
                    if (st.dim === 3) {
                        // la scia, a quadratini sempre più chiari
                        const dx = 0.4 * raffica, dy = -1;
                        for (let k = 1; k <= 5 && c.vy > 0; k++) pixel(ctx, c.x + dx * k * 1.6, c.y + dy * k * 1.6, 1, '#cfe6f8', 0.5 - k * 0.08);
                        pixel(ctx, c.x, c.y, 3, '#ffffff', 1);
                        pixel(ctx, c.x + 2, c.y + 1, 1, '#9fc8ec', 1); pixel(ctx, c.x + 2, c.y + 2, 1, '#9fc8ec', 1); pixel(ctx, c.x + 1, c.y + 2, 1, '#9fc8ec', 1);
                    } else if (st.dim === 2) {
                        pixel(ctx, c.x + 1.6, c.y - 3.2, 1, '#cfe6f8', 0.3);
                        pixel(ctx, c.x + 0.8, c.y - 1.6, 1, '#cfe6f8', 0.45);
                        pixel(ctx, c.x, c.y, 2, st.colore, st.alfa);
                        pixel(ctx, c.x + 1, c.y + 1, 1, '#a9d0f0', st.alfa);
                    } else {
                        pixel(ctx, c.x, c.y, 1, st.colore, st.alfa);
                    }
                }

                // i pixel schizzati
                for (let i = schizzi.length - 1; i >= 0; i--) {
                    const z = schizzi[i];
                    z.eta += dt;
                    if (z.eta >= z.vita) { schizzi.splice(i, 1); continue; }
                    z.vy += 150 * dt;
                    z.x += z.vx * dt;
                    z.y += z.vy * dt;
                    pixel(ctx, z.x, z.y, 1, '#f4faff', 0.9 * (1 - z.eta / z.vita));
                }
                ctx.globalAlpha = 1;
            }
        };
    }

    // =================================================
    // Il browser: un canvas nel contenitore finché il meteo è la grandine
    // =================================================
    function collega({ doc, win, contenitore, meteo }) {
        if (!doc || !win || !contenitore || typeof meteo !== 'function') return { ferma() {} };
        let canvas = null, ctx = null, eff = null, t = 0, ciclo = 0, ultimo = 0, acceso = false, w = 0, h = 0, pix = 3;
        const riduci = () => !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

        // la tela è piccola (un terzo del palco, circa 120 righe) e il browser la ingrandisce senza sfumarla: pixel grossi, come quelli degli sprite
        function misura() {
            const cw = contenitore.clientWidth, ch = contenitore.clientHeight;
            if (!cw || !ch || !canvas) return false;
            const p = clamp(Math.round(ch / 120), 2, 6);
            const tw = Math.max(40, Math.round(cw / p)), th = Math.max(30, Math.round(ch / p));
            if (tw === w && th === h && eff) return true;
            w = tw; h = th; pix = p;
            canvas.width = w; canvas.height = h;
            eff = grandine({ w, h });
            return true;
        }
        function disegna(dt) {
            if (!misura()) return;
            ctx.clearRect(0, 0, w, h);
            eff.frame(ctx, dt, t);
        }
        function gira(ora) {
            ciclo = 0;
            if (!acceso && !canvas) return;
            const dt = Math.min(0.05, Math.max(0.001, (ora - ultimo) / 1000 || 0.016));
            ultimo = ora;
            t += dt;
            if (!doc.hidden) { try { disegna(dt); } catch (e) { spegni(true); return; } }
            ciclo = win.requestAnimationFrame(gira);
        }
        function accendi() {
            if (acceso) return;
            acceso = true;
            if (!canvas) {
                canvas = doc.createElement('canvas');
                canvas.className = 'mp-canvas';
                canvas.setAttribute('aria-hidden', 'true');
                ctx = canvas.getContext('2d');
                if (!ctx) { canvas = null; acceso = false; return; }
                contenitore.appendChild(canvas);
                w = h = 0; eff = null;
            }
            if (riduci()) {              // con "riduci movimento" un fotogramma solo, a metà della tempesta
                if (misura()) { for (let i = 0; i < 40; i++) { t += 0.05; ctx.clearRect(0, 0, w, h); eff.frame(ctx, 0.05, t); } }
                win.requestAnimationFrame(() => canvas && canvas.classList.add('acceso'));
                return;
            }
            ultimo = win.performance ? win.performance.now() : 0;
            if (!ciclo) ciclo = win.requestAnimationFrame(gira);
            win.requestAnimationFrame(() => canvas && canvas.classList.add('acceso'));      // dissolvenza in entrata
        }
        function spegni(subito) {
            if (!acceso && !subito) return;
            acceso = false;
            if (!canvas) return;
            const c = canvas;
            const via = () => { if (!acceso && canvas === c) { if (ciclo) win.cancelAnimationFrame(ciclo); ciclo = 0; c.remove(); canvas = ctx = eff = null; } };
            c.classList.remove('acceso');
            if (subito) via(); else win.setTimeout(via, 700);       // si dissolve, poi si toglie
        }
        function controlla() {
            let attuale = '';
            try { attuale = String(meteo() || ''); } catch (e) { attuale = ''; }
            if (attuale === 'hail') accendi(); else spegni(false);
        }
        const timer = win.setInterval(controlla, 250);
        controlla();
        return { ferma() { win.clearInterval(timer); spegni(true); } };
    }

    return { grandine, collega };
});
