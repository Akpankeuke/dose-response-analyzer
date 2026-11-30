'use strict';
const assert = require('node:assert');
const B = require('../src/engine.js');
const I = B._internals;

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

// Regression case: a real larvicide bioassay with published probit results
// (24 h mortality, 30 larvae per group). Used only to check the engine.
const MORINGA = [
    { dose: 2, n: 30, dead: 5 },
    { dose: 4, n: 30, dead: 14 },
    { dose: 6, n: 30, dead: 20 },
    { dose: 8, n: 30, dead: 30 },
];
const lc = (r, p) => r.lc.find((x) => Math.abs(x.p - p) < 1e-9);

console.log('Special functions');
test('normal CDF known values', () => {
    near(I.normCdf(0), 0.5, 1e-14);
    near(I.normCdf(1.959963984540054), 0.975, 1e-12);
    near(I.normCdf(-3), 0.0013498980316301, 1e-13);
});
test('normal quantile inverts the CDF', () => {
    [0.001, 0.05, 0.5, 0.9, 0.975, 0.999].forEach((p) =>
        near(I.normCdf(I.normQuantile(p)), p, 1e-13, 'p=' + p)
    );
    near(I.normQuantile(0.975), 1.959963984540054, 1e-10);
});
test('chi-square survival function', () => {
    near(I.chi2Sf(5, 2), Math.exp(-2.5), 1e-13); // exact for df = 2
    near(I.chi2Sf(3.841458820694124, 1), 0.05, 1e-10);
    near(I.chi2Sf(76.33, 4), 0, 1e-14);
});
test('t distribution', () => {
    near(I.tQuantile(0.975, 10), 2.2281388519649385, 1e-8);
    near(I.tQuantile(0.975, 2), 4.302652729911275, 1e-7);
    near(I.tCdf(0, 5), 0.5, 1e-14);
});

console.log('Abbott correction');
test('textbook example', () => {
    // treated 60%, control 10% -> (0.6 - 0.1) / 0.9
    near(B.abbott(0.6, 0.1), 0.5 / 0.9, 1e-12);
});
test('clamps at 0 when treated is below control', () => {
    assert.strictEqual(B.abbott(0.05, 0.1), 0);
});
test('100% control mortality throws', () => {
    assert.throws(() => B.abbott(0.5, 1));
});
test('auto mode: control 0% -> not applied, no warning', () => {
    const r = B.fit(MORINGA, { control: { n: 30, dead: 0 } });
    assert.strictEqual(r.abbott.applied, false);
    assert.strictEqual(r.warnings.length, 0);
});
test('auto mode: control 3.3% (below 5%) -> not applied, warned', () => {
    const r = B.fit(MORINGA, { control: { n: 30, dead: 1 } });
    assert.strictEqual(r.abbott.applied, false);
    assert.ok(r.warnings.some((w) => /no Abbott correction/.test(w)));
});
test('auto mode: control 10% -> applied, LC50 moves up', () => {
    const base = B.fit(MORINGA);
    const r = B.fit(MORINGA, { control: { n: 30, dead: 3 } });
    assert.strictEqual(r.abbott.applied, true);
    assert.ok(lc(r, 0.5).estimate > lc(base, 0.5).estimate);
});

console.log('Moringa project: thesis Table 4.3');
test('probit, linear (primary model; thesis used the delta method)', () => {
    const r = B.fit(MORINGA, { control: { n: 30, dead: 0 }, ciMethod: 'delta' });
    near(r.intercept, -1.941, 0.001, 'intercept');
    near(r.slope, 0.448, 0.0005, 'slope');
    near(r.se.slope, 0.071, 0.0005, 'slope SE');
    near(r.deviance, 5.0, 0.005, 'deviance');
    near(r.devianceP, 0.082, 0.0005, 'deviance p');
    near(r.pearson, 3.67, 0.005, 'pearson');
    near(r.pearsonP, 0.159, 0.0005, 'pearson p');
    near(lc(r, 0.5).estimate, 4.33, 0.005, 'LC50');
    near(lc(r, 0.5).lower, 3.73, 0.005, 'LC50 lower');
    near(lc(r, 0.5).upper, 4.93, 0.005, 'LC50 upper');
    near(lc(r, 0.9).estimate, 7.19, 0.005, 'LC90');
    near(lc(r, 0.9).lower, 6.19, 0.005, 'LC90 lower');
    near(lc(r, 0.9).upper, 8.18, 0.005, 'LC90 upper');
    near(lc(r, 0.95).estimate, 8.0, 0.005, 'LC95');
    assert.strictEqual(r.heterogeneity.applied, false);
});
test('fitted mortality matches thesis Table A1', () => {
    const r = B.fit(MORINGA);
    [14.8, 44.1, 77.3, 95.0].forEach((v, i) => near(r.fitted[i].fittedPct, v, 0.05, 'fitted ' + i));
});
test('logit, linear', () => {
    const r = B.fit(MORINGA, { link: 'logit', ciMethod: 'delta' });
    near(r.slope, 0.742, 0.0005, 'slope');
    near(r.se.slope, 0.13, 0.0005, 'slope SE');
    near(r.deviance, 5.82, 0.005, 'deviance');
    near(r.devianceP, 0.055, 0.0005, 'deviance p');
    near(lc(r, 0.5).estimate, 4.34, 0.005, 'LC50');
    near(lc(r, 0.5).lower, 3.71, 0.005, 'LC50 lower');
    near(lc(r, 0.5).upper, 4.96, 0.005, 'LC50 upper');
    near(lc(r, 0.9).estimate, 7.3, 0.005, 'LC90');
    near(lc(r, 0.9).lower, 6.17, 0.005, 'LC90 lower');
    near(lc(r, 0.9).upper, 8.44, 0.005, 'LC90 upper');
    near(lc(r, 0.95).estimate, 8.31, 0.005, 'LC95');
});
test('probit, log10 (thesis ignored heterogeneity, so disable it to compare; thesis used the delta method)', () => {
    const r = B.fit(MORINGA, { scale: 'log10', heterogeneityAlpha: 0, ciMethod: 'delta' });
    near(r.slope, 4.05, 0.0005, 'slope');
    near(r.se.slope, 0.652, 0.0005, 'slope SE');
    near(r.deviance, 9.26, 0.005, 'deviance');
    near(r.devianceP, 0.01, 0.0005, 'deviance p');
    near(lc(r, 0.5).estimate, 3.88, 0.005, 'LC50');
    near(lc(r, 0.5).lower, 3.32, 0.005, 'LC50 lower');
    near(lc(r, 0.5).upper, 4.52, 0.005, 'LC50 upper');
    near(lc(r, 0.9).estimate, 8.03, 0.005, 'LC90');
    near(lc(r, 0.9).lower, 6.32, 0.005, 'LC90 lower');
    near(lc(r, 0.9).upper, 10.22, 0.005, 'LC90 upper');
    near(lc(r, 0.95).estimate, 9.88, 0.005, 'LC95');
});
test('log10 fit with default settings applies heterogeneity and widens the CI', () => {
    const plain = B.fit(MORINGA, { scale: 'log10', heterogeneityAlpha: 0, ciMethod: 'delta' });
    const r = B.fit(MORINGA, { scale: 'log10', ciMethod: 'delta' });
    assert.strictEqual(r.heterogeneity.applied, true);
    const w = (x) => lc(x, 0.5).upper - lc(x, 0.5).lower;
    assert.ok(w(r) > w(plain));
    near(lc(r, 0.5).estimate, lc(plain, 0.5).estimate, 1e-9, 'estimate unchanged');
});

console.log("Finney's g and the two interval methods");
const SHALLOW = [
    { dose: 1, n: 20, dead: 8 },
    { dose: 2, n: 20, dead: 9 },
    { dose: 3, n: 20, dead: 11 },
    { dose: 4, n: 20, dead: 12 },
];
const MODERATE = [
    { dose: 1, n: 20, dead: 3 },
    { dose: 2, n: 20, dead: 7 },
    { dose: 3, n: 20, dead: 8 },
    { dose: 4, n: 20, dead: 14 },
];
test('well-determined slope (thesis case) gives g below 0.1 and no g warning', () => {
    [{}, { ciMethod: 'delta' }].forEach((o) => {
        const r = B.fit(MORINGA, o);
        assert.ok(r.g > 0.05 && r.g < 0.1, 'g = ' + r.g);
        assert.ok(!r.warnings.some((w) => /slope/.test(w)));
    });
});
test('g equals t^2 * var(slope) / slope^2', () => {
    const r = B.fit(MORINGA);
    near(
        r.g,
        (Math.pow(1.959963984540054, 2) * r.se.slope * r.se.slope) / (r.slope * r.slope),
        1e-9
    );
});
test('Fieller is the default method', () => {
    assert.strictEqual(B.fit(MORINGA).ciMethod, 'fieller');
    assert.strictEqual(B.fit(MORINGA, { ciMethod: 'delta' }).ciMethod, 'delta');
});
test('both sets of limits are always reported; lower/upper follow the chosen method', () => {
    const f = B.fit(MORINGA).lc[0];
    const d = B.fit(MORINGA, { ciMethod: 'delta' }).lc[0];
    assert.strictEqual(f.lower, f.fieller.lower);
    assert.strictEqual(d.lower, d.delta.lower);
    near(f.delta.lower, d.lower, 1e-12);
    near(d.fieller.upper, f.upper, 1e-12);
});
test('Fieller limits bracket the estimate and are wider on the long side', () => {
    const x = B.fit(MORINGA, { lc: [0.9] }).lc[0];
    assert.ok(x.lower < x.estimate && x.estimate < x.upper);
    assert.ok(x.upper - x.estimate > x.estimate - x.lower, 'asymmetric toward high doses for LC90');
});
test('Fieller and delta agree closely when g is tiny', () => {
    const big = [
        { dose: 1, n: 2000, dead: 400 },
        { dose: 2, n: 2000, dead: 800 },
        { dose: 3, n: 2000, dead: 1250 },
        { dose: 4, n: 2000, dead: 1600 },
    ];
    const f = B.fit(big).lc[0];
    const d = B.fit(big, { ciMethod: 'delta' }).lc[0];
    near(f.lower, d.lower, 1e-3 * d.lower);
    near(f.upper, d.upper, 1e-3 * d.upper);
});
test('Fieller: slope not significant (g >= 1) leaves the limits unbounded, with a warning', () => {
    const r = B.fit(SHALLOW);
    assert.ok(r.g >= 1, 'g = ' + r.g);
    assert.strictEqual(r.lc[0].bounded, false);
    assert.ok(Number.isNaN(r.lc[0].lower) && Number.isNaN(r.lc[0].upper));
    assert.ok(r.warnings.some((w) => /not significantly different from zero/.test(w)));
    assert.ok(Number.isFinite(r.lc[0].estimate), 'the estimate itself is still reported');
});
test('Fieller: moderate g is fine and bounded, no warning', () => {
    const r = B.fit(MODERATE);
    assert.ok(r.g >= 0.1 && r.g < 0.5, 'g = ' + r.g);
    assert.strictEqual(r.lc[0].bounded, true);
    assert.ok(!r.warnings.some((w) => /slope/.test(w)));
});
test('delta: shallow data triggers the strong g warning, moderate g the mild one', () => {
    assert.ok(
        B.fit(SHALLOW, { ciMethod: 'delta' }).warnings.some((w) => /very poorly determined/.test(w))
    );
    assert.ok(
        B.fit(MODERATE, { ciMethod: 'delta' }).warnings.some((w) => /imprecisely estimated/.test(w))
    );
});
test('Fieller with heterogeneity (thesis log10 model): slope not significant under t, limits unbounded', () => {
    const r = B.fit(MORINGA, { scale: 'log10' });
    assert.strictEqual(r.heterogeneity.applied, true);
    assert.ok(r.g >= 1);
    assert.strictEqual(r.lc[0].bounded, false);
});
test('unknown interval method is rejected', () => {
    assert.throws(() => B.fit(MORINGA, { ciMethod: 'bootstrap' }), /Unknown interval method/);
});

console.log('Validation and edge cases');
test('all groups 0% or 100% -> clear error', () => {
    assert.throws(
        () =>
            B.fit([
                { dose: 1, n: 20, dead: 0 },
                { dose: 2, n: 20, dead: 20 },
            ]),
        /partial mortality/
    );
});
test('dead > n -> clear error', () => {
    assert.throws(
        () =>
            B.fit([
                { dose: 1, n: 10, dead: 11 },
                { dose: 2, n: 10, dead: 5 },
            ]),
        /exceeds/
    );
});
test('single dose -> error', () => {
    assert.throws(
        () =>
            B.fit([
                { dose: 1, n: 10, dead: 5 },
                { dose: 1, n: 10, dead: 6 },
            ]),
        /different doses/
    );
});
test('two groups: fits exactly and warns, no GOF', () => {
    const r = B.fit([
        { dose: 1, n: 20, dead: 4 },
        { dose: 2, n: 20, dead: 15 },
    ]);
    assert.strictEqual(r.df, 0);
    assert.strictEqual(r.devianceP, null);
    assert.ok(r.warnings.some((w) => /Only two dose groups/.test(w)));
});
test('dose-0 group is excluded with a warning', () => {
    const r = B.fit([{ dose: 0, n: 30, dead: 0 }].concat(MORINGA));
    assert.ok(r.warnings.some((w) => /dose 0/.test(w)));
    near(lc(r, 0.5).estimate, 4.33, 0.005);
});
test('unsorted input gives the same answer', () => {
    const r = B.fit(MORINGA.slice().reverse());
    near(lc(r, 0.5).estimate, 4.33, 0.005);
});
test('LC outside tested range is flagged', () => {
    const r = B.fit(MORINGA, { lc: [0.99] });
    assert.ok(r.warnings.some((w) => /extrapolation/.test(w)));
});
test('predict() agrees with fitted values', () => {
    const r = B.fit(MORINGA);
    near(B.predict(r, 4) * 100, 44.1, 0.05);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
