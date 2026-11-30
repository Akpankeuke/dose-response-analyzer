'use strict';
const assert = require('node:assert');
const B = require('../src/engine.js');
const H = require('../src/helpers.js');
const X = require('../src/export.js');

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

const DATA = [
    { dose: 2, n: 30, dead: 5 },
    { dose: 4, n: 30, dead: 14 },
    { dose: 6, n: 30, dead: 20 },
    { dose: 8, n: 30, dead: 30 },
];
const o = {
    prefix: 'LC',
    unit: 'mL/100 mL',
    respLabel: 'dead',
    fmt: (x) => H.fmtNum(x, 3),
    fmtP: H.fmtP,
};

console.log('Tables');
test('three tables with the expected content', () => {
    const t = X.tables(B.fit(DATA, { ciMethod: 'delta' }), o);
    assert.deepStrictEqual(
        t.map((x) => x.title),
        ['Lethal/effective levels', 'Model', 'Observed and fitted']
    );
    assert.deepStrictEqual(t[0].rows[0], ['LC50', '4.33', '3.73', '4.93']);
    assert.match(t[0].head[1], /mL\/100 mL/);
    assert.strictEqual(t[2].rows.length, 4);
});
test('model table includes fit statistics', () => {
    const m = X.tables(B.fit(DATA), o)[1].rows;
    const chi = m.find((r) => /Pearson/.test(r[0]));
    assert.strictEqual(chi[1], '3.67');
    assert.strictEqual(chi[2], 'p = 0.159');
});
test('extrapolated levels are starred with a footnote', () => {
    const t = X.tables(B.fit(DATA, { lc: [0.5, 0.99] }), o)[0];
    assert.strictEqual(t.rows[0][0], 'LC50');
    assert.strictEqual(t.rows[1][0], 'LC99*');
    assert.match(t.note, /extrapolated/);
});
test('no footnote when everything is inside the tested range', () => {
    assert.strictEqual(X.tables(B.fit(DATA, { lc: [0.5] }), o)[0].note, undefined);
});
test('Abbott and heterogeneity rows appear only when applied', () => {
    const rows = (r) =>
        X.tables(r, o)[1]
            .rows.map((x) => x[0])
            .join('|');
    assert.ok(!/Abbott|Heterogeneity/.test(rows(B.fit(DATA))));
    assert.match(rows(B.fit(DATA, { control: { n: 30, dead: 3 } })), /Abbott/);
    assert.match(rows(B.fit(DATA, { scale: 'log10' })), /Heterogeneity/);
});
test('two-group fit has no chi-square rows', () => {
    const r = B.fit([
        { dose: 1, n: 20, dead: 4 },
        { dose: 2, n: 20, dead: 15 },
    ]);
    assert.ok(!X.tables(r, o)[1].rows.some((x) => /Pearson/.test(x[0])));
});

console.log('Formats');
test('TSV has tab separators and no stray tabs inside cells', () => {
    const s = X.toTSV(X.tables(B.fit(DATA), o));
    assert.ok(s.split('\n').some((l) => l.split('\t').length === 4));
});
test('CSV quotes cells with commas and escapes quotes', () => {
    const s = X.toCSV([{ title: 'T', head: ['a', 'b'], rows: [['x, y', 'say "hi"']] }]);
    assert.match(s, /"x, y","say ""hi"""/);
});
test('CSV parses back to the same numbers', () => {
    const csv = X.toCSV(X.tables(B.fit(DATA, { ciMethod: 'delta' }), o));
    assert.match(csv, /LC50,4\.33,3\.73,4\.93/);
});
test('HTML escapes text and keeps inline styles for Word', () => {
    const h = X.toHTML([{ title: 'A & B', head: ['<x>'], rows: [['1']] }]);
    assert.match(h, /A &amp; B/);
    assert.match(h, /&lt;x&gt;/);
    assert.match(h, /style="[^"]*border-top/);
    assert.ok(!/<x>/.test(h));
});

console.log('Interval method in the exports');
test('Fieller is named in the methods text and its limits are in the table', () => {
    const r = B.fit(DATA);
    assert.match(X.methods(r, o), /by Fieller's theorem \(fiducial limits; Finney, 1971\)/);
    const row = X.tables(r, o)[0].rows[0];
    assert.strictEqual(row[0], 'LC50');
    assert.strictEqual(row[2], o.fmt(r.lc[0].fieller.lower));
    assert.strictEqual(row[3], o.fmt(r.lc[0].fieller.upper));
});
test('unbounded limits are shown as a dash with a footnote, and the methods text says why', () => {
    const r = B.fit([
        { dose: 1, n: 20, dead: 8 },
        { dose: 2, n: 20, dead: 9 },
        { dose: 3, n: 20, dead: 11 },
        { dose: 4, n: 20, dead: 12 },
    ]);
    const t = X.tables(r, o)[0];
    assert.deepStrictEqual(t.rows[0].slice(2), ['\u2014', '\u2014']);
    assert.match(t.note, /could not be bounded/);
    assert.match(
        X.methods(r, o),
        /confidence limits could not be bounded because the slope was not significantly different from zero/
    );
    assert.ok(!/NaN/.test(X.toCSV(X.tables(r, o))));
});

console.log('Methods text');
test('describes the analysis and quotes the real numbers', () => {
    const t = X.methods(B.fit(DATA, { ciMethod: 'delta' }), o);
    assert.match(t, /probit regression on concentration/);
    assert.match(t, /by the delta method/);
    assert.match(t, /Finney, 1971/);
    assert.match(t, /LC50 was 4\.33 mL\/100 mL \(95% CI: 3\.73–4\.93 mL\/100 mL\)/);
    assert.match(t, /χ² = 3\.67, df = 2, p = 0\.159/);
    assert.ok(!/lack of fit/.test(t));
    assert.ok(!/Abbott/.test(t), 'no Abbott sentence when no control was given');
});
test('mentions Abbott only when applied or when skipped with a nonzero control', () => {
    assert.match(
        X.methods(B.fit(DATA, { control: { n: 30, dead: 3 } }), o),
        /corrected for control response \(10%\) using Abbott's formula/
    );
    assert.match(
        X.methods(B.fit(DATA, { control: { n: 30, dead: 1 } }), o),
        /Control response was 3\.33% and Abbott's correction was not applied/
    );
});
test('heterogeneity is described when it was applied', () => {
    const t = X.methods(B.fit(DATA, { scale: 'log10' }), o);
    assert.match(t, /heterogeneity factor \(3\.25\)/);
    assert.match(t, /log10-transformed concentration/);
});
test('poor fit without correction is stated plainly', () => {
    const t = X.methods(B.fit(DATA, { scale: 'log10', heterogeneityAlpha: 0 }), o);
    assert.match(t, /significant lack of fit/);
});
test('extrapolation is flagged', () => {
    assert.match(X.methods(B.fit(DATA, { lc: [0.5, 0.99] }), o), /LC99 lies outside the range/);
});
test('two groups: says goodness of fit could not be tested', () => {
    const r = B.fit([
        { dose: 1, n: 20, dead: 4 },
        { dose: 2, n: 20, dead: 15 },
    ]);
    assert.match(X.methods(r, o), /could not be tested/);
});
test('custom prefix is used', () => {
    assert.match(X.methods(B.fit(DATA), Object.assign({}, o, { prefix: 'EC' })), /The EC50 was/);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
