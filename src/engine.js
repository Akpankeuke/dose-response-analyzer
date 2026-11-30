/*
 * Bioassay stats engine
 * Quantal dose-response analysis: probit / logit regression by maximum
 * likelihood (IRLS), Abbott's correction, LC estimates with confidence
 * intervals, goodness of fit, and Finney-style heterogeneity handling.
 *
 * Plain JavaScript, no dependencies. Works in the browser (window.Bioassay)
 * and in Node (require).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.Bioassay = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /* ------------------------------------------------------------------ *
     * Special functions
     * ------------------------------------------------------------------ */
    const FPMIN = 1e-300;
    const EPS = 1e-15;

    function lgamma(x) {
        const c = [
            0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
            -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
            1.5056327351493116e-7,
        ];
        if (x < 0.5) {
            return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
        }
        x -= 1;
        let a = c[0];
        const t = x + 7.5;
        for (let i = 1; i < 9; i++) {
            a += c[i] / (x + i);
        }
        return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
    }

    // Regularised lower incomplete gamma, series representation (x < a + 1)
    function gammaSeries(a, x) {
        let ap = a;
        let sum = 1 / a;
        let del = sum;
        for (let n = 0; n < 1000; n++) {
            ap += 1;
            del *= x / ap;
            sum += del;
            if (Math.abs(del) < Math.abs(sum) * EPS) {
                break;
            }
        }
        return sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
    }

    // Regularised upper incomplete gamma, continued fraction (x >= a + 1)
    function gammaCF(a, x) {
        let b = x + 1 - a;
        let c = 1 / FPMIN;
        let d = 1 / b;
        let h = d;
        for (let i = 1; i < 1000; i++) {
            const an = -i * (i - a);
            b += 2;
            d = an * d + b;
            if (Math.abs(d) < FPMIN) {
                d = FPMIN;
            }
            c = b + an / c;
            if (Math.abs(c) < FPMIN) {
                c = FPMIN;
            }
            d = 1 / d;
            const del = d * c;
            h *= del;
            if (Math.abs(del - 1) < EPS) {
                break;
            }
        }
        return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
    }

    function gammaP(a, x) {
        if (x <= 0) {
            return 0;
        }
        return x < a + 1 ? gammaSeries(a, x) : 1 - gammaCF(a, x);
    }
    function gammaQ(a, x) {
        if (x <= 0) {
            return 1;
        }
        return x < a + 1 ? 1 - gammaSeries(a, x) : gammaCF(a, x);
    }

    function chi2Sf(x, df) {
        return gammaQ(df / 2, x / 2);
    }

    function erfc(z) {
        return z >= 0 ? gammaQ(0.5, z * z) : 1 + gammaP(0.5, z * z);
    }

    function normPdf(x) {
        return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
    }
    function normCdf(x) {
        return 0.5 * erfc(-x / Math.SQRT2);
    }

    // Acklam's rational approximation plus one Halley refinement step
    function normQuantile(p) {
        if (!(p > 0 && p < 1)) {
            if (p === 0) {
                return -Infinity;
            }
            if (p === 1) {
                return Infinity;
            }
            return NaN;
        }
        const a = [
            -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
            -3.066479806614716e1, 2.506628277459239,
        ];
        const b = [
            -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
            -1.328068155288572e1,
        ];
        const c = [
            -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
            4.374664141464968, 2.938163982698783,
        ];
        const d = [
            7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
        ];
        const plow = 0.02425;
        let q;
        let r;
        let x;
        if (p < plow) {
            q = Math.sqrt(-2 * Math.log(p));
            x =
                (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
                ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
        } else if (p <= 1 - plow) {
            q = p - 0.5;
            r = q * q;
            x =
                ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
                (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
        } else {
            q = Math.sqrt(-2 * Math.log(1 - p));
            x =
                -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
                ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
        }
        const e = normCdf(x) - p;
        const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
        return x - u / (1 + (x * u) / 2);
    }

    // Regularised incomplete beta (continued fraction, Lentz)
    function betaCF(a, b, x) {
        const qab = a + b;
        const qap = a + 1;
        const qam = a - 1;
        let c = 1;
        let d = 1 - (qab * x) / qap;
        if (Math.abs(d) < FPMIN) {
            d = FPMIN;
        }
        d = 1 / d;
        let h = d;
        for (let m = 1; m <= 500; m++) {
            const m2 = 2 * m;
            let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
            d = 1 + aa * d;
            if (Math.abs(d) < FPMIN) {
                d = FPMIN;
            }
            c = 1 + aa / c;
            if (Math.abs(c) < FPMIN) {
                c = FPMIN;
            }
            d = 1 / d;
            h *= d * c;
            aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
            d = 1 + aa * d;
            if (Math.abs(d) < FPMIN) {
                d = FPMIN;
            }
            c = 1 + aa / c;
            if (Math.abs(c) < FPMIN) {
                c = FPMIN;
            }
            d = 1 / d;
            const del = d * c;
            h *= del;
            if (Math.abs(del - 1) < EPS) {
                break;
            }
        }
        return h;
    }
    function betaI(x, a, b) {
        if (x <= 0) {
            return 0;
        }
        if (x >= 1) {
            return 1;
        }
        const bt = Math.exp(
            lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x)
        );
        return x < (a + 1) / (a + b + 2)
            ? (bt * betaCF(a, b, x)) / a
            : 1 - (bt * betaCF(b, a, 1 - x)) / b;
    }

    function tCdf(t, df) {
        const p = 0.5 * betaI(df / (df + t * t), df / 2, 0.5);
        return t > 0 ? 1 - p : p;
    }
    function tQuantile(p, df) {
        let lo = -1e6;
        let hi = 1e6;
        for (let i = 0; i < 300; i++) {
            const mid = (lo + hi) / 2;
            if (tCdf(mid, df) < p) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        return (lo + hi) / 2;
    }

    /* ------------------------------------------------------------------ *
     * Links
     * ------------------------------------------------------------------ */
    const LINKS = {
        probit: {
            inv: normCdf,
            dens: normPdf, // dp/d(eta)
            quant: normQuantile, // eta for a given proportion
        },
        logit: {
            inv: function (eta) {
                return 1 / (1 + Math.exp(-eta));
            },
            dens: function (eta) {
                const p = 1 / (1 + Math.exp(-eta));
                return p * (1 - p);
            },
            quant: function (p) {
                return Math.log(p / (1 - p));
            },
        },
    };

    /* ------------------------------------------------------------------ *
     * Abbott's correction
     * ------------------------------------------------------------------ */
    // Returns the corrected proportion responding.
    function abbott(treatedProp, controlProp) {
        if (controlProp >= 1) {
            throw new Error('Control mortality is 100%; Abbott correction is undefined.');
        }
        const c = (treatedProp - controlProp) / (1 - controlProp);
        return Math.min(1, Math.max(0, c));
    }

    /* ------------------------------------------------------------------ *
     * Fit
     * ------------------------------------------------------------------ */
    function validateGroups(groups) {
        if (!Array.isArray(groups) || groups.length === 0) {
            throw new Error('No dose groups supplied.');
        }
        groups.forEach(function (g, i) {
            const tag = 'Group ' + (i + 1) + ': ';
            if (!isFinite(g.dose)) {
                throw new Error(tag + 'dose must be a number.');
            }
            if (!(g.n > 0)) {
                throw new Error(tag + 'number exposed must be greater than 0.');
            }
            if (!(g.dead >= 0)) {
                throw new Error(tag + 'number responding cannot be negative.');
            }
            if (g.dead > g.n) {
                throw new Error(
                    tag + 'number responding (' + g.dead + ') exceeds number exposed (' + g.n + ').'
                );
            }
        });
    }

    function binomDeviance(y, n, p) {
        let s = 0;
        if (y > 0) {
            s += y * Math.log(y / (n * p));
        }
        if (n - y > 0) {
            s += (n - y) * Math.log((n - y) / (n * (1 - p)));
        }
        return 2 * s;
    }

    /**
     * @param {Array<{dose:number,n:number,dead:number}>} groups  treated groups
     * @param {Object} [opts]
     * @param {'probit'|'logit'} [opts.link='probit']
     * @param {'linear'|'log10'} [opts.scale='linear']
     * @param {{n:number,dead:number}} [opts.control]
     * @param {'auto'|boolean} [opts.abbott='auto']  auto = apply when control > 5% (WHO)
     * @param {number} [opts.heterogeneityAlpha=0.05] apply Finney's heterogeneity
     *        factor (scale variances by chi2/df, use t) when Pearson p < alpha. 0 disables.
     * @param {number} [opts.level=0.95]
     * @param {number[]} [opts.lc=[0.5,0.9,0.95]]
     */
    function fit(groups, opts) {
        opts = opts || {};
        const link = opts.link || 'probit';
        const scale = opts.scale || 'linear';
        const level = opts.level || 0.95;
        const levels = opts.lc || [0.5, 0.9, 0.95];
        const hetAlpha = opts.heterogeneityAlpha === undefined ? 0.05 : opts.heterogeneityAlpha;
        if (!LINKS[link]) {
            throw new Error('Unknown link: ' + link);
        }
        if (scale !== 'linear' && scale !== 'log10') {
            throw new Error('Unknown scale: ' + scale);
        }
        const L = LINKS[link];
        const warnings = [];

        validateGroups(groups);
        if (opts.control) {
            validateGroups([{ dose: 0, n: opts.control.n, dead: opts.control.dead }]);
        }

        // Drop non-positive doses (controls entered as a group) from the fit.
        const treated = groups.filter(function (g) {
            return g.dose > 0;
        });
        if (treated.length < groups.length) {
            warnings.push(
                'Groups with dose 0 were excluded from the fit. Enter the control separately.'
            );
        }
        if (treated.length < 2) {
            throw new Error('At least two treated dose groups are needed.');
        }
        const distinct = {};
        treated.forEach(function (g) {
            distinct[g.dose] = true;
        });
        if (Object.keys(distinct).length < 2) {
            throw new Error('At least two different doses are needed.');
        }

        // Abbott correction
        const abbottInfo = { applied: false, controlMortality: 0 };
        let cm = 0;
        if (opts.control) {
            cm = opts.control.dead / opts.control.n;
            abbottInfo.controlMortality = cm;
            const mode = opts.abbott === undefined ? 'auto' : opts.abbott;
            const apply = mode === 'auto' ? cm > 0.05 : mode === true && cm > 0;
            if (apply) {
                abbottInfo.applied = true;
            } else if (cm > 0) {
                warnings.push(
                    'Control mortality is ' +
                        (cm * 100).toFixed(1) +
                        '% and no Abbott correction was applied' +
                        (mode === 'auto' ? ' (WHO applies it above 5%).' : '.')
                );
            }
            if (cm > 0.2) {
                warnings.push('Control mortality above 20%: WHO guidance says to repeat the test.');
            }
        }

        const pts = treated
            .map(function (g) {
                let y = g.dead;
                if (abbottInfo.applied) {
                    y = g.n * abbott(g.dead / g.n, cm);
                }
                return {
                    dose: g.dose,
                    x: scale === 'log10' ? Math.log10(g.dose) : g.dose,
                    n: g.n,
                    y: y,
                    rawDead: g.dead,
                };
            })
            .sort(function (a, b) {
                return a.x - b.x;
            });

        const k = pts.length;
        const partial = pts.filter(function (q) {
            return q.y > 0 && q.y < q.n;
        }).length;
        if (partial === 0) {
            throw new Error(
                'No group has partial mortality (every group is 0% or 100%). ' +
                    'The slope cannot be estimated; add concentrations between the extremes.'
            );
        }
        if (partial === 1) {
            warnings.push(
                'Only one group has partial mortality. The slope is poorly determined; treat the intervals with caution.'
            );
        }
        if (k < 3) {
            warnings.push(
                'Only two dose groups: the model fits exactly and goodness of fit cannot be tested.'
            );
        }

        // Starting values: LS of link(p_adj) on x
        let sx = 0;
        let sy = 0;
        let sxx = 0;
        let sxy = 0;
        pts.forEach(function (q) {
            const z = L.quant((q.y + 0.5) / (q.n + 1));
            sx += q.x;
            sy += z;
            sxx += q.x * q.x;
            sxy += q.x * z;
        });
        const den = k * sxx - sx * sx;
        let b1 = (k * sxy - sx * sy) / den;
        let b0 = (sy - b1 * sx) / k;

        // IRLS
        let cov = null;
        let converged = false;
        let devOld = Infinity;
        for (let it = 0; it < 200; it++) {
            let s0 = 0;
            let s1 = 0;
            let s2 = 0;
            let t0 = 0;
            let t1 = 0;
            pts.forEach(function (q) {
                const eta = b0 + b1 * q.x;
                const p = Math.min(1 - 1e-12, Math.max(1e-12, L.inv(eta)));
                const dens = Math.max(L.dens(eta), 1e-300);
                const w = (q.n * dens * dens) / (p * (1 - p));
                const z = eta + (q.y / q.n - p) / dens;
                s0 += w;
                s1 += w * q.x;
                s2 += w * q.x * q.x;
                t0 += w * z;
                t1 += w * q.x * z;
            });
            const det = s0 * s2 - s1 * s1;
            const nb0 = (s2 * t0 - s1 * t1) / det;
            const nb1 = (s0 * t1 - s1 * t0) / det;
            cov = [
                [s2 / det, -s1 / det],
                [-s1 / det, s0 / det],
            ];
            const change = Math.max(Math.abs(nb0 - b0), Math.abs(nb1 - b1));
            b0 = nb0;
            b1 = nb1;
            let dev = 0;
            pts.forEach(function (q) {
                const p = Math.min(1 - 1e-12, Math.max(1e-12, L.inv(b0 + b1 * q.x)));
                dev += binomDeviance(q.y, q.n, p);
            });
            if (change < 1e-11 && Math.abs(devOld - dev) < 1e-12) {
                converged = true;
                break;
            }
            devOld = dev;
        }
        if (!converged) {
            warnings.push('The fit did not fully converge; results may be unreliable.');
        }
        if (!(b1 > 0)) {
            warnings.push(
                'Estimated slope is not positive: mortality does not rise with dose in this data.'
            );
        }

        // Fit statistics
        let deviance = 0;
        let pearson = 0;
        const fitted = pts.map(function (q) {
            const p = Math.min(1 - 1e-12, Math.max(1e-12, L.inv(b0 + b1 * q.x)));
            deviance += binomDeviance(q.y, q.n, p);
            pearson += Math.pow(q.y - q.n * p, 2) / (q.n * p * (1 - p));
            return {
                dose: q.dose,
                n: q.n,
                responded: q.rawDead,
                observedPct: (100 * q.y) / q.n,
                fittedPct: 100 * p,
            };
        });
        const df = k - 2;
        const devianceP = df > 0 ? chi2Sf(deviance, df) : null;
        const pearsonP = df > 0 ? chi2Sf(pearson, df) : null;

        // Heterogeneity (Finney): scale variances, use t
        let h = 1;
        let useT = false;
        if (df > 0 && hetAlpha > 0 && pearsonP < hetAlpha) {
            h = pearson / df;
            useT = true;
            warnings.push(
                'Heterogeneity detected (Pearson p = ' +
                    pearsonP.toFixed(3) +
                    '). Variances were scaled by ' +
                    h.toFixed(2) +
                    ' and t-values used, as in Finney (1971).'
            );
        } else if (df > 0 && pearsonP < 0.05) {
            warnings.push(
                'Poor fit (Pearson p = ' +
                    pearsonP.toFixed(3) +
                    '). Intervals ignore this because heterogeneity correction is off.'
            );
        }
        const cv = [
            [cov[0][0] * h, cov[0][1] * h],
            [cov[1][0] * h, cov[1][1] * h],
        ];
        const alpha = 1 - level;
        const crit = useT ? tQuantile(1 - alpha / 2, df) : normQuantile(1 - alpha / 2);

        // Finney's g: how well the slope is determined (g = t^2 Var(slope) / slope^2).
        // g >= 1 means the slope is not significantly different from zero.
        const gStat = (crit * crit * cv[1][1]) / (b1 * b1);
        const ciMethod = opts.ciMethod || 'fieller';
        if (ciMethod !== 'fieller' && ciMethod !== 'delta') {
            throw new Error('Unknown interval method: ' + ciMethod);
        }
        if (ciMethod === 'fieller') {
            if (gStat >= 1) {
                warnings.push(
                    'The slope is not significantly different from zero (g = ' +
                        gStat.toFixed(2) +
                        '). ' +
                        'Confidence limits for the LC values cannot be bounded; more concentrations or more subjects are needed.'
                );
            } else if (gStat >= 0.5) {
                warnings.push(
                    'The slope is poorly determined (g = ' +
                        gStat.toFixed(2) +
                        '). The confidence limits are valid but very wide; ' +
                        'more concentrations or more subjects would narrow them.'
                );
            }
        } else if (gStat >= 0.5) {
            warnings.push(
                'The slope is very poorly determined (g = ' +
                    gStat.toFixed(2) +
                    '). Delta-method limits are unreliable here; ' +
                    'Fieller limits are more appropriate.'
            );
        } else if (gStat >= 0.1) {
            warnings.push(
                'The slope is imprecisely estimated (g = ' +
                    gStat.toFixed(2) +
                    '). Delta-method limits can be too narrow in ' +
                    'this situation; Fieller limits are more reliable.'
            );
        }

        // Lethal concentrations, with delta-method and Fieller (fiducial) limits
        const minX = pts[0].x;
        const maxX = pts[k - 1].x;
        const lc = levels.map(function (pr) {
            const z = L.quant(pr);
            const m = (z - b0) / b1;
            const g0 = -1 / b1;
            const g1 = -m / b1;
            const v = g0 * g0 * cv[0][0] + 2 * g0 * g1 * cv[0][1] + g1 * g1 * cv[1][1];
            const se = Math.sqrt(Math.max(v, 0));
            const back = function (u) {
                return scale === 'log10' ? Math.pow(10, u) : u;
            };

            // Fieller: solve (a + theta*b1)^2 = t^2 Var(a + theta*b1) for theta, where a = b0 - z.
            const a = b0 - z;
            const t2 = crit * crit;
            const qa = b1 * b1 - t2 * cv[1][1];
            const qb = a * b1 - t2 * cv[0][1];
            const qc = a * a - t2 * cv[0][0];
            const disc = qb * qb - qa * qc;
            let fl = NaN;
            let fu = NaN;
            if (qa > 0 && disc >= 0) {
                const r1 = (-qb - Math.sqrt(disc)) / qa;
                const r2 = (-qb + Math.sqrt(disc)) / qa;
                fl = Math.min(r1, r2);
                fu = Math.max(r1, r2);
            }
            const deltaLo = m - crit * se;
            const deltaHi = m + crit * se;
            const lo = ciMethod === 'fieller' ? fl : deltaLo;
            const hi = ciMethod === 'fieller' ? fu : deltaHi;
            if (m < minX || m > maxX) {
                // tolerate tiny float overshoot at the boundary
                const tol = 1e-9 * Math.max(1, Math.abs(maxX));
                if (m < minX - tol || m > maxX + tol) {
                    warnings.push(
                        'LC' +
                            Math.round(pr * 100) +
                            ' lies outside the tested range; it is an extrapolation.'
                    );
                }
            }
            return {
                p: pr,
                estimate: back(m),
                lower: back(lo),
                upper: back(hi),
                bounded: isFinite(lo) && isFinite(hi),
                delta: { lower: back(deltaLo), upper: back(deltaHi) },
                fieller: { lower: back(fl), upper: back(fu) },
                se: se,
            };
        });

        return {
            link: link,
            scale: scale,
            level: level,
            converged: converged,
            intercept: b0,
            slope: b1,
            se: { intercept: Math.sqrt(cv[0][0]), slope: Math.sqrt(cv[1][1]) },
            cov: cv,
            df: df,
            deviance: deviance,
            devianceP: devianceP,
            pearson: pearson,
            pearsonP: pearsonP,
            heterogeneity: { applied: useT, factor: h },
            critValue: crit,
            ciMethod: ciMethod,
            g: gStat,
            lc: lc,
            fitted: fitted,
            abbott: abbottInfo,
            warnings: warnings,
        };
    }

    // Predicted proportion responding at a dose, from a fit() result.
    function predict(result, dose) {
        const L = LINKS[result.link];
        const x = result.scale === 'log10' ? Math.log10(dose) : dose;
        return L.inv(result.intercept + result.slope * x);
    }

    return {
        fit: fit,
        predict: predict,
        abbott: abbott,
        _internals: {
            normCdf: normCdf,
            normPdf: normPdf,
            normQuantile: normQuantile,
            chi2Sf: chi2Sf,
            tCdf: tCdf,
            tQuantile: tQuantile,
            lgamma: lgamma,
            betaI: betaI,
        },
    };
});
