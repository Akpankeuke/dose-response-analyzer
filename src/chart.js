/*
 * Dose-response chart, drawn as an SVG string. No DOM access, so it can be
 * tested in Node. All colours go through inline style attributes, which means
 * the on-screen chart can use CSS variables (light and dark mode) while exports
 * pass fixed hex colours.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BioassayChart = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const LIGHT = {
        ink: '#1b2420',
        muted: '#5c6a63',
        line: '#dde3df',
        accent: '#1f6b4f',
        bg: '#ffffff',
    };

    function esc(s) {
        return String(s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    function clean(x) {
        return Number(x.toPrecision(12));
    }

    function defaultFmt(x) {
        if (!isFinite(x)) {
            return '';
        }
        if (x === 0) {
            return '0';
        }
        const a = Math.abs(x);
        if (a >= 1e5 || a < 1e-3) {
            return x.toExponential(1).replace('e+', 'e');
        }
        return String(Number(x.toPrecision(3)));
    }

    // Round-number ticks for a linear axis.
    function niceTicks(min, max, target) {
        target = target || 5;
        if (!(max > min)) {
            return [min];
        }
        const rough = (max - min) / target;
        const mag = Math.pow(10, Math.floor(Math.log10(rough)));
        const norm = rough / mag;
        const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
        const ticks = [];
        for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + step * 1e-9; t += step) {
            ticks.push(clean(t));
        }
        return ticks;
    }

    // 1-2-5 ticks for a log axis.
    function logTicks(min, max) {
        const lo = Math.floor(Math.log10(min));
        const hi = Math.ceil(Math.log10(max));
        function collect(mults) {
            const out = [];
            for (let e = lo; e <= hi; e++) {
                mults.forEach(function (m) {
                    const v = clean(m * Math.pow(10, e));
                    if (v >= min * 0.9999 && v <= max * 1.0001) {
                        out.push(v);
                    }
                });
            }
            return out;
        }
        let t = collect([1, 2, 5]);
        if (t.length < 3) {
            t = collect([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        }
        return t;
    }

    /**
     * @param {Object} result  output of Bioassay.fit()
     * @param {Object} o
     * @param {Function} o.predict  (result, dose) -> proportion
     * @param {string} [o.unit] [o.xLabel] [o.yLabel] [o.prefix] [o.title]
     * @param {Object} [o.colors]  {ink, muted, line, accent, bg}
     * @param {number} [o.width=640] [o.height=400]
     */
    function build(result, o) {
        o = o || {};
        const c = o.colors || LIGHT;
        const W = o.width || 640;
        const H = o.height || 400;
        const m = { l: 58, r: 22, t: 18, b: 56 };
        const pw = W - m.l - m.r;
        const ph = H - m.t - m.b;
        const logx = result.scale === 'log10';
        const fmt = o.fmt || defaultFmt;
        const prefix = o.prefix || 'LC';

        const doses = result.fitted.map(function (g) {
            return g.dose;
        });
        const dmin = Math.min.apply(null, doses);
        const dmax = Math.max.apply(null, doses);
        const xmin = logx ? dmin / 1.6 : 0;
        const xmax = logx ? dmax * 1.6 : dmax * 1.08;
        const lx0 = Math.log10(xmin);
        const lx1 = Math.log10(xmax);

        function xp(x) {
            const f = logx ? (Math.log10(x) - lx0) / (lx1 - lx0) : (x - xmin) / (xmax - xmin);
            return m.l + pw * f;
        }
        function yp(pct) {
            return m.t + ph * (1 - pct / 100);
        }
        function n1(v) {
            return v.toFixed(1);
        }

        const s = [];
        const tickFmt = o.tickFmt || defaultFmt;
        const xTicks = logx
            ? logTicks(xmin, xmax)
            : niceTicks(xmin, xmax, Math.max(3, Math.round(pw / 90)));
        const yTicks = [0, 25, 50, 75, 100];
        const font = 'font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';

        // Summary for screen readers
        let lc50 = null;
        (result.lc || []).forEach(function (x) {
            if (Math.abs(x.p - 0.5) < 1e-9) {
                lc50 = x;
            }
        });
        const summary =
            'Dose-response curve with ' +
            result.fitted.length +
            ' observed groups' +
            (lc50
                ? '. ' +
                  prefix +
                  '50 is ' +
                  fmt(lc50.estimate) +
                  (o.unit ? ' ' + o.unit : '') +
                  ', ' +
                  Math.round(result.level * 100) +
                  '% interval ' +
                  fmt(lc50.lower) +
                  ' to ' +
                  fmt(lc50.upper) +
                  '.'
                : '.');

        s.push(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
                W +
                ' ' +
                H +
                '" width="' +
                W +
                '" height="' +
                H +
                '" role="img" aria-label="' +
                esc(summary) +
                '">'
        );
        s.push('<title>' + esc(o.title || 'Dose-response curve') + '</title>');
        s.push(
            '<rect x="0" y="0" width="' + W + '" height="' + H + '" style="fill:' + c.bg + '"/>'
        );

        // Grid and y axis
        yTicks.forEach(function (t) {
            s.push(
                '<line x1="' +
                    m.l +
                    '" x2="' +
                    (m.l + pw) +
                    '" y1="' +
                    n1(yp(t)) +
                    '" y2="' +
                    n1(yp(t)) +
                    '" style="stroke:' +
                    c.line +
                    ';stroke-width:1"/>'
            );
            s.push(
                '<text x="' +
                    (m.l - 8) +
                    '" y="' +
                    n1(yp(t) + 4) +
                    '" text-anchor="end" style="' +
                    font +
                    'font-size:12px;fill:' +
                    c.muted +
                    '">' +
                    t +
                    '</text>'
            );
        });

        // X ticks
        xTicks.forEach(function (t) {
            const x = xp(t);
            s.push(
                '<line x1="' +
                    n1(x) +
                    '" x2="' +
                    n1(x) +
                    '" y1="' +
                    (m.t + ph) +
                    '" y2="' +
                    (m.t + ph + 5) +
                    '" style="stroke:' +
                    c.muted +
                    ';stroke-width:1"/>'
            );
            s.push(
                '<text x="' +
                    n1(x) +
                    '" y="' +
                    (m.t + ph + 20) +
                    '" text-anchor="middle" style="' +
                    font +
                    'font-size:12px;fill:' +
                    c.muted +
                    '">' +
                    esc(tickFmt(t)) +
                    '</text>'
            );
        });

        // Axes
        s.push(
            '<line x1="' +
                m.l +
                '" x2="' +
                (m.l + pw) +
                '" y1="' +
                (m.t + ph) +
                '" y2="' +
                (m.t + ph) +
                '" style="stroke:' +
                c.muted +
                ';stroke-width:1"/>'
        );
        s.push(
            '<line x1="' +
                m.l +
                '" x2="' +
                m.l +
                '" y1="' +
                m.t +
                '" y2="' +
                (m.t + ph) +
                '" style="stroke:' +
                c.muted +
                ';stroke-width:1"/>'
        );

        // Axis labels
        let xLabel = o.xLabel || 'Concentration' + (o.unit ? ' (' + o.unit + ')' : '');
        if (logx) {
            xLabel += ', log scale';
        }
        s.push(
            '<text x="' +
                n1(m.l + pw / 2) +
                '" y="' +
                (H - 12) +
                '" text-anchor="middle" style="' +
                font +
                'font-size:13px;fill:' +
                c.ink +
                '">' +
                esc(xLabel) +
                '</text>'
        );
        s.push(
            '<text transform="translate(16 ' +
                n1(m.t + ph / 2) +
                ') rotate(-90)" text-anchor="middle" style="' +
                font +
                'font-size:13px;fill:' +
                c.ink +
                '">' +
                esc(o.yLabel || 'Response (%)') +
                '</text>'
        );

        // LC50 guides (drawn under the curve)
        if (lc50 && isFinite(lc50.estimate) && lc50.estimate > xmin && lc50.estimate < xmax) {
            const lx = xp(lc50.estimate);
            s.push(
                '<line x1="' +
                    n1(lx) +
                    '" x2="' +
                    n1(lx) +
                    '" y1="' +
                    n1(yp(50)) +
                    '" y2="' +
                    (m.t + ph) +
                    '" style="stroke:' +
                    c.accent +
                    ';stroke-width:1;stroke-dasharray:4 4"/>'
            );
            s.push(
                '<line x1="' +
                    m.l +
                    '" x2="' +
                    n1(lx) +
                    '" y1="' +
                    n1(yp(50)) +
                    '" y2="' +
                    n1(yp(50)) +
                    '" style="stroke:' +
                    c.accent +
                    ';stroke-width:1;stroke-dasharray:4 4"/>'
            );
        }

        // Fitted curve
        const N = 140;
        const pts = [];
        for (let i = 0; i <= N; i++) {
            const f = i / N;
            const x = logx ? Math.pow(10, lx0 + f * (lx1 - lx0)) : xmin + f * (xmax - xmin);
            const p = o.predict(result, x);
            pts.push((i ? 'L' : 'M') + n1(xp(x)) + ' ' + n1(yp(100 * p)));
        }
        s.push(
            '<path class="curve" d="' +
                pts.join(' ') +
                '" style="fill:none;stroke:' +
                c.accent +
                ';stroke-width:2.5"/>'
        );

        // LC50 confidence interval bar
        let ciDrawn = false;
        if (
            lc50 &&
            isFinite(lc50.lower) &&
            isFinite(lc50.upper) &&
            lc50.upper > xmin &&
            lc50.lower < xmax
        ) {
            const a = xp(Math.max(lc50.lower, xmin));
            const b = xp(Math.min(lc50.upper, xmax));
            const y50 = yp(50);
            ciDrawn = true;
            s.push(
                '<g class="ci" style="stroke:' +
                    c.ink +
                    ';stroke-width:2">' +
                    '<line x1="' +
                    n1(a) +
                    '" x2="' +
                    n1(b) +
                    '" y1="' +
                    n1(y50) +
                    '" y2="' +
                    n1(y50) +
                    '"/>' +
                    '<line x1="' +
                    n1(a) +
                    '" x2="' +
                    n1(a) +
                    '" y1="' +
                    n1(y50 - 6) +
                    '" y2="' +
                    n1(y50 + 6) +
                    '"/>' +
                    '<line x1="' +
                    n1(b) +
                    '" x2="' +
                    n1(b) +
                    '" y1="' +
                    n1(y50 - 6) +
                    '" y2="' +
                    n1(y50 + 6) +
                    '"/></g>'
            );
        }

        // Observed points
        result.fitted.forEach(function (g) {
            s.push(
                '<circle class="obs" cx="' +
                    n1(xp(g.dose)) +
                    '" cy="' +
                    n1(yp(g.observedPct)) +
                    '" r="5" style="fill:' +
                    c.bg +
                    ';stroke:' +
                    c.ink +
                    ';stroke-width:2"><title>' +
                    esc(
                        fmt(g.dose) +
                            (o.unit ? ' ' + o.unit : '') +
                            ': ' +
                            fmt(g.observedPct) +
                            '% observed, ' +
                            fmt(g.fittedPct) +
                            '% fitted (n = ' +
                            g.n +
                            ')'
                    ) +
                    '</title></circle>'
            );
        });

        // LC50 label
        if (lc50 && isFinite(lc50.estimate) && lc50.estimate > xmin && lc50.estimate < xmax) {
            // The curve rises left to right, so the empty space is below-right of the
            // crossing, or above-left when the label would run off the right edge.
            const tx = xp(lc50.estimate);
            const anchor = tx > m.l + pw * 0.6 ? 'end' : 'start';
            const dx = anchor === 'end' ? -10 : 10;
            const ly = anchor === 'end' ? yp(50) - 14 : yp(50) + 24;
            s.push(
                '<text class="lc-label" x="' +
                    n1(tx + dx) +
                    '" y="' +
                    n1(ly) +
                    '" text-anchor="' +
                    anchor +
                    '" style="' +
                    font +
                    'font-size:13px;font-weight:600;fill:' +
                    c.ink +
                    '">' +
                    esc(prefix + '50 = ' + fmt(lc50.estimate) + (o.unit ? ' ' + o.unit : '')) +
                    '</text>'
            );
        }

        // Legend, bottom right (the empty corner of a rising curve)
        let lgx = m.l + pw - 158;
        let lgy = m.t + ph - 64;
        // On a narrow chart with the LC50 mid-way across, the bottom-right legend would
        // collide with the dashed LC50 line, so use the (equally empty) top-left instead.
        if (
            pw < 400 &&
            lc50 &&
            isFinite(lc50.estimate) &&
            lc50.estimate > xmin &&
            xp(lc50.estimate) > m.l + pw * 0.45
        ) {
            lgx = m.l + 14;
            lgy = m.t + 8;
        }
        s.push('<g style="' + font + 'font-size:12px;fill:' + c.muted + '">');
        s.push(
            '<circle cx="' +
                (lgx + 6) +
                '" cy="' +
                (lgy + 6) +
                '" r="4.5" style="fill:' +
                c.bg +
                ';stroke:' +
                c.ink +
                ';stroke-width:2"/>' +
                '<text x="' +
                (lgx + 22) +
                '" y="' +
                (lgy + 10) +
                '">Observed</text>'
        );
        s.push(
            '<line x1="' +
                lgx +
                '" x2="' +
                (lgx + 12) +
                '" y1="' +
                (lgy + 24) +
                '" y2="' +
                (lgy + 24) +
                '" style="stroke:' +
                c.accent +
                ';stroke-width:2.5"/><text x="' +
                (lgx + 22) +
                '" y="' +
                (lgy + 28) +
                '">Fitted curve</text>'
        );
        if (ciDrawn) {
            s.push(
                '<line x1="' +
                    lgx +
                    '" x2="' +
                    (lgx + 12) +
                    '" y1="' +
                    (lgy + 42) +
                    '" y2="' +
                    (lgy + 42) +
                    '" style="stroke:' +
                    c.ink +
                    ';stroke-width:2"/><text x="' +
                    (lgx + 22) +
                    '" y="' +
                    (lgy + 46) +
                    '">' +
                    esc(Math.round(result.level * 100) + '% CI of ' + prefix + '50') +
                    '</text>'
            );
        }
        s.push('</g>');

        s.push('</svg>');
        return s.join('');
    }

    return { build: build, niceTicks: niceTicks, logTicks: logTicks, LIGHT: LIGHT };
});
