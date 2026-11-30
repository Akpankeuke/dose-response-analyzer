/*
 * Pure helpers for the interface: parsing pasted data, turning form state into
 * engine input, and number formatting. No DOM access, so it can be tested in Node.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BioassayHelpers = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Accepts lines of "concentration  exposed  responded" separated by tabs,
    // commas, semicolons or spaces (so a block copied from Excel works).
    function parsePasted(text) {
        const rows = [];
        const errors = [];
        let seenData = false;
        String(text || '')
            .split(/\r?\n/)
            .forEach(function (line, i) {
                const t = line.trim();
                if (!t) {
                    return;
                }
                const parts = t.split(/[\t,;]+|\s+/).filter(Boolean);
                const nums = parts.map(Number);
                const bad =
                    nums.length < 3 ||
                    nums.slice(0, 3).some(function (v) {
                        return !isFinite(v);
                    });
                if (bad) {
                    // A header is the first line and contains no numbers at all.
                    if (!seenData && nums.slice(0, 3).every(isNaN) && i === firstLineIndex(text)) {
                        return;
                    }
                    errors.push(
                        'Line ' +
                            (i + 1) +
                            ': expected three numbers (concentration, number exposed, number responding).'
                    );
                    return;
                }
                seenData = true;
                rows.push({ dose: nums[0], n: nums[1], dead: nums[2] });
            });
        return { rows: rows, errors: errors };
    }

    function firstLineIndex(text) {
        const lines = String(text).split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].trim()) {
                return i;
            }
        }
        return 0;
    }

    function isBlank(v) {
        return v === '' || v === null || v === undefined;
    }

    // Sum rows that share the same concentration.
    function poolRows(groups) {
        const map = {};
        const order = [];
        groups.forEach(function (g) {
            const key = String(g.dose);
            if (!map[key]) {
                map[key] = { dose: g.dose, n: 0, dead: 0 };
                order.push(key);
            }
            map[key].n += g.n;
            map[key].dead += g.dead;
        });
        return order.map(function (k) {
            return map[k];
        });
    }

    function parseLevels(text) {
        const out = [];
        const errors = [];
        String(text || '')
            .split(/[\s,;]+/)
            .filter(Boolean)
            .forEach(function (s) {
                const v = Number(s);
                if (!isFinite(v) || v <= 0 || v >= 100) {
                    errors.push('"' + s + '" is not a valid percentage between 0 and 100.');
                } else {
                    out.push(Number((v / 100).toPrecision(12)));
                }
            });
        if (!out.length && !errors.length) {
            errors.push('Enter at least one level to report, such as 50, 90.');
        }
        return { levels: out, errors: errors };
    }

    /**
     * state = {
     *   rows: [{dose, n, dead}]   (strings or numbers; blank rows ignored)
     *   control: {n, dead}        (strings or numbers; both blank = no control)
     *   link, scale, level, pool, heterogeneity, abbott ('auto'|'always'|'never'),
     *   levelsText
     * }
     * Returns { ok, groups, control, opts, errors }.
     */
    function buildAnalysis(state) {
        let errors = [];
        let groups = [];

        (state.rows || []).forEach(function (r, i) {
            const blank = isBlank(r.dose) && isBlank(r.n) && isBlank(r.dead);
            if (blank) {
                return;
            }
            const tag = 'Row ' + (i + 1) + ': ';
            if (isBlank(r.dose) || isBlank(r.n) || isBlank(r.dead)) {
                errors.push(tag + 'fill in all three values or clear the row.');
                return;
            }
            const dose = Number(r.dose);
            const n = Number(r.n);
            const dead = Number(r.dead);
            if (![dose, n, dead].every(isFinite)) {
                errors.push(tag + 'values must be numbers.');
                return;
            }
            if (dose <= 0) {
                errors.push(
                    tag +
                        'concentration must be greater than 0. Enter the untreated control in the control box.'
                );
                return;
            }
            if (n <= 0 || n !== Math.floor(n)) {
                errors.push(tag + 'number exposed must be a whole number above 0.');
                return;
            }
            if (dead < 0 || dead !== Math.floor(dead)) {
                errors.push(tag + 'number responding must be a whole number, 0 or more.');
                return;
            }
            if (dead > n) {
                errors.push(
                    tag +
                        'number responding (' +
                        dead +
                        ') is larger than number exposed (' +
                        n +
                        ').'
                );
                return;
            }
            groups.push({ dose: dose, n: n, dead: dead });
        });

        let control = null;
        const c = state.control || {};
        if (!(isBlank(c.n) && isBlank(c.dead))) {
            if (isBlank(c.n) || isBlank(c.dead)) {
                errors.push('Control: fill in both values or clear them.');
            } else {
                const cn = Number(c.n);
                const cd = Number(c.dead);
                if (
                    !isFinite(cn) ||
                    !isFinite(cd) ||
                    cn <= 0 ||
                    cn !== Math.floor(cn) ||
                    cd < 0 ||
                    cd !== Math.floor(cd)
                ) {
                    errors.push('Control: use whole numbers.');
                } else if (cd > cn) {
                    errors.push('Control: number responding is larger than number exposed.');
                } else {
                    control = { n: cn, dead: cd };
                }
            }
        }

        if (groups.length < 2 && !errors.length) {
            errors.push('Enter at least two concentration groups.');
        }

        const lv = parseLevels(state.levelsText === undefined ? '50, 90, 95' : state.levelsText);
        errors = errors.concat(lv.errors);

        if (state.pool && groups.length) {
            groups = poolRows(groups);
        }

        const abbottMap = { auto: 'auto', always: true, never: false };
        const opts = {
            link: state.link || 'probit',
            scale: state.scale || 'linear',
            level: state.level || 0.95,
            lc: lv.levels,
            heterogeneityAlpha: state.heterogeneity === false ? 0 : 0.05,
            ciMethod: state.ciMethod === 'delta' ? 'delta' : 'fieller',
            abbott: abbottMap[state.abbott || 'auto'],
        };
        if (control) {
            opts.control = control;
        }

        return {
            ok: errors.length === 0,
            groups: groups,
            control: control,
            opts: opts,
            errors: errors,
        };
    }

    function fmtNum(x, sig) {
        sig = sig || 3;
        if (x === null || x === undefined || !isFinite(x)) {
            return '—';
        }
        if (x === 0) {
            return '0';
        }
        const a = Math.abs(x);
        if (a >= 1e6 || a < 1e-4) {
            return x.toExponential(sig - 1);
        }
        if (a >= Math.pow(10, sig)) {
            return String(Math.round(x));
        }
        return x.toPrecision(sig);
    }

    function fmtP(p) {
        if (p === null || p === undefined || !isFinite(p)) {
            return '—';
        }
        return p < 0.001 ? '< 0.001' : p.toFixed(3);
    }

    // Suggest a log10 scale when the concentrations step up by a roughly constant ratio
    // (1, 2, 4, 8 ... or 0.5, 1, 2, 5, 10 is not constant; 1, 3, 9, 27 is).
    function suggestScale(groups) {
        const seen = {};
        const d = [];
        groups.forEach(function (g) {
            if (g.dose > 0 && !seen[g.dose]) {
                seen[g.dose] = true;
                d.push(g.dose);
            }
        });
        d.sort(function (a, b) {
            return a - b;
        });
        if (d.length < 3) {
            return null;
        }
        const ratios = [];
        for (let i = 0; i < d.length - 1; i++) {
            ratios.push(d[i + 1] / d[i]);
        }
        const sorted = ratios.slice().sort(function (a, b) {
            return a - b;
        });
        const mid = Math.floor(sorted.length / 2);
        const med = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        if (med < 1.4) {
            return null;
        }
        return ratios.every(function (r) {
            return Math.abs(r / med - 1) < 0.2;
        })
            ? 'log10'
            : null;
    }

    // One-line plain-language reading of how well the model fits.
    function describeFit(result) {
        if (!(result.df > 0)) {
            return {
                tone: 'info',
                label: 'Fit not testable',
                detail: 'With two concentrations the line fits exactly.',
            };
        }
        const detail = 'Pearson p = ' + fmtP(result.pearsonP);
        if (result.pearsonP >= 0.05) {
            return { tone: 'good', label: 'Good fit', detail: detail };
        }
        if (result.heterogeneity && result.heterogeneity.applied) {
            return { tone: 'warn', label: 'Poor fit, intervals widened', detail: detail };
        }
        return { tone: 'warn', label: 'Poor fit', detail: detail };
    }

    return {
        parsePasted: parsePasted,
        poolRows: poolRows,
        parseLevels: parseLevels,
        buildAnalysis: buildAnalysis,
        fmtNum: fmtNum,
        fmtP: fmtP,
        suggestScale: suggestScale,
        describeFit: describeFit,
    };
});
