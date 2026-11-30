'use strict';
/*
 * Validation against published datasets with published results, from outside sources.
 * Every number below was read from the cited source, not computed here.
 *
 *  1. Bliss (1935) beetles, as analysed in Dobson, "An Introduction to Generalized
 *     Linear Models", Tables 7.2 and 7.4: logit and probit fits and deviances.
 *  2. Budworm (Venables & Ripley, Modern Applied Statistics with S) as printed in
 *     CMU 36-402 week-10 notes: per-sex logit fits and the interaction-model deviance.
 *  3. SAS/STAT PROC PROBIT documentation, "Example: Dosage Levels": probit and
 *     logistic fits, goodness of fit, LD50 and 95% fiducial limits.
 */
const assert = require('node:assert');
const B = require('../src/engine.js');

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        passed++;
        console.log('  ok   ' + name);
    } catch (e) {
        failed++;
        console.log('  FAIL ' + name + '\n       ' + e.message);
    }
}
function near(actual, expected, tol, label) {
    assert.ok(
        Math.abs(actual - expected) <= tol,
        (label || 'value') + ': expected ' + expected + ' +/- ' + tol + ', got ' + actual
    );
}
const NO_HET = { heterogeneityAlpha: 0 };
const LN10 = Math.log(10);

/* ---------------------------------------------------------------------- *
 * 1. Bliss (1935) beetles / Dobson Tables 7.2 and 7.4
 * ---------------------------------------------------------------------- */
console.log('Bliss (1935) beetles, as in Dobson Table 7.4');
const LOGDOSE = [1.6907, 1.7242, 1.7552, 1.7842, 1.8113, 1.8369, 1.861, 1.8839];
const BEETLES_N = [59, 60, 62, 56, 63, 59, 62, 60];
const BEETLES_Y = [6, 13, 18, 28, 52, 53, 61, 60];
// Dose column is log10 CS2 (mg/L). Enter it directly, and as raw concentration on a log10 scale.
const beetlesLog = LOGDOSE.map((x, i) => ({ dose: x, n: BEETLES_N[i], dead: BEETLES_Y[i] }));
const beetlesRaw = LOGDOSE.map((x, i) => ({
    dose: Math.pow(10, x),
    n: BEETLES_N[i],
    dead: BEETLES_Y[i],
}));
// Published values are printed to 2 decimals, so allow half a unit in the last place.
const DOBSON = {
    logit: { b1: -60.72, se1: 5.18, b2: 34.27, se2: 2.91, dev: 11.23 },
    probit: { b1: -34.94, se1: 2.64, b2: 19.73, se2: 1.48, dev: 10.12 },
};
['logit', 'probit'].forEach((link) => {
    const P = DOBSON[link];
    test(
        link + ': intercept, slope, standard errors and deviance (log dose entered directly)',
        () => {
            const r = B.fit(beetlesLog, Object.assign({ link }, NO_HET));
            near(r.intercept, P.b1, 0.0051, 'intercept');
            near(r.slope, P.b2, 0.0051, 'slope');
            near(r.deviance, P.dev, 0.0051, 'deviance');
            // Logit standard errors match to the printed digits. The printed probit standard errors
            // were hand-iterated and come from weights one IRLS step before convergence, so they
            // differ from the fully converged values in the third significant figure (2.648 vs 2.64).
            const seTol = link === 'logit' ? 0.0051 : 0.01;
            near(r.se.intercept, P.se1, seTol, 'SE intercept');
            near(r.se.slope, P.se2, seTol, 'SE slope');
        }
    );
    test(link + ': identical results from raw concentration on the log10 scale', () => {
        const a = B.fit(beetlesLog, Object.assign({ link }, NO_HET));
        const b = B.fit(beetlesRaw, Object.assign({ link, scale: 'log10' }, NO_HET));
        near(b.intercept, a.intercept, 1e-7, 'intercept');
        near(b.slope, a.slope, 1e-7, 'slope');
        near(b.deviance, a.deviance, 1e-8, 'deviance');
    });
});
test('model ranking matches the source: probit fits slightly better than logit (deviance 10.12 vs 11.23)', () => {
    const l = B.fit(beetlesLog, Object.assign({ link: 'logit' }, NO_HET));
    const p = B.fit(beetlesLog, Object.assign({ link: 'probit' }, NO_HET));
    assert.ok(p.deviance < l.deviance);
});
test('logit standard errors match the text: sqrt(26.840) and sqrt(8.481)', () => {
    // Dobson prints the variances 26.840 and 8.481 for the logit fit.
    const r = B.fit(beetlesLog, Object.assign({ link: 'logit' }, NO_HET));
    near(r.se.intercept, Math.sqrt(26.84), 0.0005, 'SE intercept');
    near(r.se.slope, Math.sqrt(8.481), 0.0005, 'SE slope');
});

/* ---------------------------------------------------------------------- *
 * 2. Budworm (Venables & Ripley), per-sex logit fits
 * ---------------------------------------------------------------------- */
console.log('Budworm moths (Venables & Ripley), per-sex logit fits');
// Source model: SF ~ Gender * ldose, ldose = natural log of dose, 20 moths per group.
// The interaction model is two separate lines, so each sex alone must reproduce it.
// Females are the reference level (coefficients are the intercept and ldose rows);
// males are intercept + Gender and ldose + Gender:ldose.
const DOSES = [1, 2, 4, 8, 16, 32];
const MALE = [1, 4, 9, 13, 18, 20];
const FEMALE = [0, 2, 6, 10, 12, 16];
const mk = (arr) => DOSES.map((d, i) => ({ dose: d, n: 20, dead: arr[i] }));
const BW = {
    female: { b0: -2.9935414, b1: 1.3071341, se0: 0.5525295, se1: 0.2410133 },
    male: { b0: -2.9935414 + 0.1749865, b1: 1.3071341 + 0.5091459 },
    totalDeviance: 4.993727,
};
// The engine reports the slope per log10 unit; the source's is per natural-log unit.
test('female: intercept, slope and standard errors (natural-log slope = log10 slope / ln 10)', () => {
    const r = B.fit(mk(FEMALE), Object.assign({ link: 'logit', scale: 'log10' }, NO_HET));
    near(r.intercept, BW.female.b0, 2e-6, 'intercept');
    near(r.slope / LN10, BW.female.b1, 2e-6, 'slope');
    // The published coefficients equal IRLS iteration 3 of this fit, but the published standard
    // errors come from the weights of the step before it (0.5525038 at iteration 3 vs 0.5525295
    // printed), so they are very slightly un-converged. The fully converged values are 0.5526998
    // and 0.2410767. Allow 0.05% for that stopping-rule effect; estimates stay at 2e-6.
    near(r.se.intercept / BW.female.se0, 1, 5e-4, 'SE intercept ratio');
    near(r.se.slope / LN10 / BW.female.se1, 1, 5e-4, 'SE slope ratio');
});
test('male: intercept and slope from the interaction model', () => {
    const r = B.fit(mk(MALE), Object.assign({ link: 'logit', scale: 'log10' }, NO_HET));
    near(r.intercept, BW.male.b0, 2e-6, 'intercept');
    near(r.slope / LN10, BW.male.b1, 2e-6, 'slope');
});
test('the two separate fits add up to the interaction model deviance 4.993727 on 8 df', () => {
    const f = B.fit(mk(FEMALE), Object.assign({ link: 'logit', scale: 'log10' }, NO_HET));
    const m = B.fit(mk(MALE), Object.assign({ link: 'logit', scale: 'log10' }, NO_HET));
    near(f.deviance + m.deviance, BW.totalDeviance, 2e-6, 'total deviance');
    assert.strictEqual(f.df + m.df, 8);
});

/* ---------------------------------------------------------------------- *
 * 3. SAS PROC PROBIT documentation, Dosage Levels example
 * ---------------------------------------------------------------------- */
console.log('SAS PROC PROBIT documentation example (7 dose levels, log10 dose)');
const SAS_DATA = [
    [1, 10, 1],
    [2, 12, 2],
    [3, 10, 4],
    [4, 10, 5],
    [5, 12, 8],
    [6, 10, 8],
    [7, 10, 10],
].map(([dose, n, dead]) => ({ dose, n, dead }));
const SAS = {
    probit: {
        b0: -1.8127,
        se0: 0.44934,
        b1: 3.41812,
        se1: 0.74555,
        ld50: 3.39096,
        lo: 2.61173,
        hi: 4.27141,
    },
    logit: {
        b0: -3.22464,
        se0: 0.88606,
        b1: 5.97018,
        se1: 1.44917,
        ld50: 3.46837,
        lo: 2.62766,
        hi: 4.3458,
    },
    pearson: 3.6497,
    pearsonP: 0.6009,
    lr: 4.6381,
    lrP: 0.4616, // printed for the normal (probit) model
};
const sasFit = (link, extra) =>
    B.fit(SAS_DATA, Object.assign({ link, scale: 'log10', lc: [0.5] }, extra || {}));

test('probit: coefficients, LD50, Pearson and likelihood-ratio chi-square, p-values', () => {
    const r = sasFit('probit');
    near(r.intercept, SAS.probit.b0, 6e-5, 'intercept');
    near(r.slope, SAS.probit.b1, 6e-5, 'slope');
    near(r.lc[0].estimate, SAS.probit.ld50, 6e-5, 'LD50');
    near(r.pearson, SAS.pearson, 6e-5, 'Pearson chi-square');
    near(r.pearsonP, SAS.pearsonP, 6e-5, 'Pearson p');
    near(r.deviance, SAS.lr, 6e-5, 'LR chi-square (deviance)');
    near(r.devianceP, SAS.lrP, 6e-5, 'LR p');
    assert.strictEqual(r.df, 5);
});
test('logit: coefficients, standard errors and LD50 match SAS to the printed digits', () => {
    const r = sasFit('logit');
    near(r.intercept, SAS.logit.b0, 6e-5, 'intercept');
    near(r.slope, SAS.logit.b1, 6e-5, 'slope');
    near(r.se.intercept, SAS.logit.se0, 6e-5, 'SE intercept');
    near(r.se.slope, SAS.logit.se1, 6e-5, 'SE slope');
    near(r.lc[0].estimate, SAS.logit.ld50, 6e-5, 'LD50');
});
test("logit: Fieller 95% limits match SAS's fiducial limits (2.62766, 4.34580)", () => {
    const r = sasFit('logit');
    near(r.lc[0].lower, SAS.logit.lo, 5e-5, 'lower');
    near(r.lc[0].upper, SAS.logit.hi, 5e-5, 'upper');
    assert.strictEqual(r.ciMethod, 'fieller');
});
test('delta-method limits are narrower on the low side than Fieller here (the reason Fieller is the default)', () => {
    const r = sasFit('logit');
    assert.ok(r.lc[0].delta.lower > r.lc[0].fieller.lower);
    assert.ok(r.lc[0].delta.upper < r.lc[0].fieller.upper);
});

// SAS fits probit by Newton-Raphson and takes standard errors from the OBSERVED information
// matrix. Finney, R and most GLM software use the EXPECTED information (Fisher scoring).
// For logit the two coincide, which is why the logit results above match exactly. For probit
// the engine therefore differs from SAS by about 4% in the standard errors. Rather than
// assume that explanation, reproduce SAS from the engine's own estimates using the observed
// information, and check the engine stays within a documented distance of SAS.
function observedCov(result, link) {
    const x = SAS_DATA.map((g) => Math.log10(g.dose));
    const inv = link === 'probit' ? (e) => B._internals.normCdf(e) : (e) => 1 / (1 + Math.exp(-e));
    const nll = (b0, b1) =>
        -SAS_DATA.reduce((s, g, i) => {
            const p = Math.min(1 - 1e-12, Math.max(1e-12, inv(b0 + b1 * x[i])));
            return s + g.dead * Math.log(p) + (g.n - g.dead) * Math.log(1 - p);
        }, 0);
    const b0 = result.intercept;
    const b1 = result.slope;
    const h = 1e-3;
    const d2 = (f) => (f(h, h) - f(h, -h) - f(-h, h) + f(-h, -h)) / (4 * h * h);
    const H = [
        [
            (nll(b0 + h, b1) - 2 * nll(b0, b1) + nll(b0 - h, b1)) / (h * h),
            d2((a, b) => nll(b0 + a, b1 + b)),
        ],
        [0, (nll(b0, b1 + h) - 2 * nll(b0, b1) + nll(b0, b1 - h)) / (h * h)],
    ];
    H[1][0] = H[0][1];
    const det = H[0][0] * H[1][1] - H[0][1] * H[1][0];
    return [
        [H[1][1] / det, -H[0][1] / det],
        [-H[1][0] / det, H[0][0] / det],
    ];
}
function fieller(b0, b1, cov, z0, t) {
    const a = b0 - z0;
    const t2 = t * t;
    const qa = b1 * b1 - t2 * cov[1][1];
    const qb = a * b1 - t2 * cov[0][1];
    const qc = a * a - t2 * cov[0][0];
    const d = Math.sqrt(qb * qb - qa * qc);
    return [(-qb - d) / qa, (-qb + d) / qa].sort((p, q) => p - q);
}
test('probit: SAS standard errors are reproduced exactly by observed information', () => {
    const r = sasFit('probit');
    const cov = observedCov(r, 'probit');
    near(Math.sqrt(cov[0][0]), SAS.probit.se0, 6e-5, 'SE intercept');
    near(Math.sqrt(cov[1][1]), SAS.probit.se1, 6e-5, 'SE slope');
});
test("probit: SAS's fiducial limits (2.61173, 4.27141) are reproduced from observed information", () => {
    const r = sasFit('probit');
    const [lo, hi] = fieller(r.intercept, r.slope, observedCov(r, 'probit'), 0, 1.959963984540054);
    near(Math.pow(10, lo), SAS.probit.lo, 1e-4, 'lower');
    near(Math.pow(10, hi), SAS.probit.hi, 1e-4, 'upper');
});
test('probit: with expected information (the engine) the limits stay within 1.5% of SAS', () => {
    const r = sasFit('probit');
    near(r.lc[0].lower / SAS.probit.lo, 1, 0.015, 'lower ratio');
    near(r.lc[0].upper / SAS.probit.hi, 1, 0.015, 'upper ratio');
    near(r.se.slope / SAS.probit.se1, 1, 0.05, 'SE slope ratio');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
