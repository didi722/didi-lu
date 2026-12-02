// =====================================================
// METEO DEL PALCO — la grandine (battle.html)
//
// Lo schermo di Showdown disegna da sé la pioggia, il sole, la tempesta di sabbia e la neve, ma la grandine (Hail) non ha nessuna animazione: nel nostro simulatore ce
// l'ha. Quando il meteo del campo è la grandine un canvas trasparente, davanti al campo e dietro a tutto il resto (lobby, cartelli), fa cadere chicchi di ghiaccio di tre
// profondità, sbattuti dal vento a raffiche; arrivati a terra rimbalzano in schegge e sollevano una nuvoletta gelida. Il meteo è quello vero della partita
// (battle.weather): compare quando parte la grandine (anche quella fissa di un formato) e si dissolve quando finisce. Non cambia niente della partita.
//
//   MeteoPalco.grandine(S)        i chicchi: { frame(ctx, dt, t) }; S = { w, h, u } (u = 1/100 dell'altezza del palco)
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
    // GRANDINE: chicchi che cadono veloci in diagonale (i vicini grandi e rapidi, i lontani piccoli e lenti), a terra rimbalzano in schegge e fanno una nuvoletta
    // =================================================
    function grandine(S) {
        const { w, h, u } = S;
        const GRAVITA = 120 * u;
        const nuovo = inizio => {
            const d = Math.pow(Math.random(), 0.75);                // profondità: 0 lontano, 1 vicino
            return {
                x: rnd(-0.1 * w, 1.25 * w), y: inizio ? rnd(-h * 0.2, h * 0.9) : rnd(-14 * u, -1 * u), d,
                r: (0.45 + d * 0.8) * u, vy: (52 + d * 42) * u, vx: -(15 + d * 12) * u,
                suolo: h * (0.56 + d * 0.4) + rnd(-2 * u, 2 * u),    // dove arriva: i lontani più in alto, i vicini più in basso
                grosso: d > 0.55 && Math.random() < 0.3, rimbalzato: false
            };
        };
        const chicchi = Array.from({ length: clamp(Math.round(w * h / 1500), 60, 190) }, () => nuovo(true));
        chicchi.sort((a, b) => a.d - b.d);
        const schegge = [];       // i pezzetti che saltano a terra
        const nuvole = [];        // le nuvolette dell'impatto

        function impatto(c) {
            const n = c.grosso ? 4 : 2;
            for (let i = 0; i < n; i++) {
                schegge.push({ x: c.x, y: c.suolo, vx: rnd(-16, 10) * u * (0.6 + c.d), vy: -rnd(12, 30) * u * (0.6 + c.d), r: c.r * rnd(0.4, 0.75), vita: rnd(0.28, 0.55), eta: 0 });
            }
            nuvole.push({ x: c.x, y: c.suolo, r: (0.9 + c.d * 1.4) * u, vita: 0.32, eta: 0, a: 0.15 + c.d * 0.22 });
        }

        return {
            frame(ctx, dt, t) {
                // le raffiche: il vento va e viene
                const vento = 1 + 0.22 * Math.sin(t * 0.7) + 0.18 * Math.max(0, Math.sin(t * 0.23 + 1));

                // un velo freddo su tutto e un po' di gelo a terra
                ctx.fillStyle = 'rgba(160,200,240,0.07)';
                ctx.fillRect(0, 0, w, h);
                const g = ctx.createLinearGradient(0, h * 0.7, 0, h);
                g.addColorStop(0, 'rgba(225,240,255,0)');
                g.addColorStop(1, 'rgba(225,240,255,0.2)');
                ctx.fillStyle = g;
                ctx.fillRect(0, h * 0.7, w, h * 0.3);

                // le nuvolette dell'impatto
                for (let i = nuvole.length - 1; i >= 0; i--) {
                    const n = nuvole[i];
                    n.eta += dt;
                    const k = n.eta / n.vita;
                    if (k >= 1) { nuvole.splice(i, 1); continue; }
                    ctx.fillStyle = `rgba(235,246,255,${(n.a * (1 - k)).toFixed(3)})`;
                    ctx.beginPath(); ctx.ellipse(n.x, n.y, n.r * (1 + 2 * k), n.r * 0.4 * (1 + k), 0, 0, TAU); ctx.fill();
                }

                // i chicchi: una striscia nella direzione della caduta e la testa luminosa
                for (const c of chicchi) {
                    c.x += c.vx * vento * dt;
                    c.y += c.vy * dt;
                    if (c.y >= c.suolo) {
                        impatto(c);
                        if (c.grosso && !c.rimbalzato) {          // i chicchi grossi rimbalzano una volta
                            c.rimbalzato = true;
                            c.y = c.suolo;
                            c.vy = -c.vy * 0.3;
                        } else {
                            Object.assign(c, nuovo(false));
                            if (c.x < -0.1 * w) c.x += w * 1.3;
                        }
                    } else if (c.rimbalzato && c.vy < 0) {
                        c.vy += GRAVITA * dt * 3;                // il rimbalzo risale e ricade presto
                    }
                    if (c.x < -0.15 * w) c.x += w * 1.4;
                    const lung = 0.035 * (c.vy > 0 ? 1 : 0.3);
                    ctx.strokeStyle = `rgba(150,196,242,${(0.4 + c.d * 0.4).toFixed(2)})`;
                    ctx.lineWidth = Math.max(0.8, c.r * 1.1);
                    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x - c.vx * vento * lung, c.y - c.vy * lung); ctx.stroke();
                    ctx.fillStyle = `rgba(248,252,255,${(0.8 + c.d * 0.2).toFixed(2)})`;
                    ctx.strokeStyle = `rgba(86,140,206,${(0.45 + c.d * 0.4).toFixed(2)})`;      // un contorno azzurro: il chicco si vede anche su un cielo chiaro
                    ctx.lineWidth = Math.max(0.5, c.r * 0.28);
                    ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, TAU); ctx.fill(); ctx.stroke();
                    if (c.d > 0.6) {                              // il riflesso sui chicchi vicini
                        ctx.fillStyle = 'rgba(150,200,255,0.55)';
                        ctx.beginPath(); ctx.arc(c.x + c.r * 0.25, c.y + c.r * 0.25, c.r * 0.45, 0, TAU); ctx.fill();
                    }
                }

                // le schegge
                for (let i = schegge.length - 1; i >= 0; i--) {
                    const s = schegge[i];
                    s.eta += dt;
                    if (s.eta >= s.vita) { schegge.splice(i, 1); continue; }
                    s.vy += GRAVITA * dt;
                    s.x += s.vx * dt;
                    s.y += s.vy * dt;
                    ctx.fillStyle = `rgba(240,248,255,${(0.9 * (1 - s.eta / s.vita)).toFixed(2)})`;
                    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
                }
            }
        };
    }

    // =================================================
    // Il browser: un canvas nel contenitore finché il meteo è la grandine
    // =================================================
    function collega({ doc, win, contenitore, meteo }) {
        if (!doc || !win || !contenitore || typeof meteo !== 'function') return { ferma() {} };
        let canvas = null, ctx = null, eff = null, t = 0, ciclo = 0, ultimo = 0, acceso = false, w = 0, h = 0, sc = 1;
        const riduci = () => !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

        // la misura vera del contenitore (a vista: la pagina può essere rimpicciolita) e le particelle che ne dipendono
        function misura() {
            const cw = contenitore.clientWidth, ch = contenitore.clientHeight;
            if (!cw || !ch || !canvas) return false;
            const r = contenitore.getBoundingClientRect();
            const zoom = r.width && cw ? r.width / cw : 1;
            const s = clamp((win.devicePixelRatio || 1) * zoom, 1, 2.5);
            if (cw === w && ch === h && s === sc && eff) return true;
            w = cw; h = ch; sc = s;
            canvas.width = Math.round(w * sc); canvas.height = Math.round(h * sc);
            ctx.setTransform(sc, 0, 0, sc, 0, 0);
            eff = grandine({ w, h, u: h / 100 });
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
