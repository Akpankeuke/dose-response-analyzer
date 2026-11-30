'use strict';
const assert = require('node:assert');
const H = require('../src/helpers.js');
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

console.log('parsePasted');
test('tab-separated block from a spreadsheet', () => {
    const r = H.parsePasted('1\t20\t2\n2\t20\t5\n4\t20\t10\n');
    assert.deepStrictEqual(r.rows, [
        { dose: 1, n: 20, dead: 2 },
        { dose: 2, n: 20, dead: 5 },
        { dose: 4, n: 20, dead: 10 },
    ]);
    assert.strictEqual(r.errors.length, 0);
});
test('comma and space separators, Windows line endings', () => {
    const r = H.parsePasted('1, 20, 2\r\n2 20 5\r\n');
    assert.strictEqual(r.rows.length, 2);
});
test('header row is skipped', () => {
    const r = H.parsePasted('Conc\tTotal\tDead\n1\t20\t2\n2\t20\t5');
    assert.strictEqual(r.rows.length, 2);
    assert.strictEqual(r.errors.length, 0);
});
test('bad line is reported with its line number', () => {
    const r = H.parsePasted('1\t20\t2\n2\t20\tx\n');
    assert.strictEqual(r.rows.length, 1);
    assert.match(r.errors[0], /Line 2/);
});
test('extra columns are ignored', () => {
    const r = H.parsePasted('1\t20\t2\tnotes');
    assert.strictEqual(r.rows.length, 1);
});

console.log('buildAnalysis');
const goodRows = [
    ['1', '20', '2'],
    ['2', '20', '5'],
    ['4', '20', '10'],
    ['8', '20', '16'],
].map(([dose, n, dead]) => ({ dose, n, dead }));
test('valid state builds engine input', () => {
    const a = H.buildAnalysis({ rows: goodRows, control: { n: '', dead: '' } });
    assert.strictEqual(a.ok, true);
    assert.strictEqual(a.groups.length, 4);
    assert.strictEqual(a.control, null);
    assert.deepStrictEqual(a.opts.lc, [0.5, 0.9, 0.95]);
    assert.strictEqual(a.opts.heterogeneityAlpha, 0.05);
});
test('blank rows are ignored', () => {
    const rows = goodRows.concat([{ dose: '', n: '', dead: '' }]);
    assert.strictEqual(H.buildAnalysis({ rows, control: {} }).ok, true);
});
test('partly filled row is an error', () => {
    const rows = goodRows.concat([{ dose: '16', n: '20', dead: '' }]);
    const a = H.buildAnalysis({ rows, control: {} });
    assert.strictEqual(a.ok, false);
    assert.match(a.errors[0], /Row 5/);
});
test('responding larger than exposed is an error', () => {
    const a = H.buildAnalysis({
        rows: [
            { dose: '1', n: '10', dead: '12' },
            { dose: '2', n: '10', dead: '5' },
        ],
        control: {},
    });
    assert.strictEqual(a.ok, false);
    assert.match(a.errors[0], /larger than/);
});
test('zero concentration points the user to the control box', () => {
    const a = H.buildAnalysis({
        rows: [
            { dose: '0', n: '10', dead: '0' },
            { dose: '2', n: '10', dead: '5' },
        ],
        control: {},
    });
    assert.match(a.errors[0], /control/i);
});
test('non-integer counts are rejected', () => {
    const a = H.buildAnalysis({
        rows: [
            { dose: '1', n: '10.5', dead: '2' },
            { dose: '2', n: '10', dead: '5' },
        ],
        control: {},
    });
    assert.strictEqual(a.ok, false);
});
test('one group is not enough', () => {
    const a = H.buildAnalysis({ rows: [goodRows[0]], control: {} });
    assert.strictEqual(a.ok, false);
    assert.match(a.errors[0], /at least two/i);
});
test('control with one blank field is an error', () => {
    const a = H.buildAnalysis({ rows: goodRows, control: { n: '20', dead: '' } });
    assert.strictEqual(a.ok, false);
});
test('control passes through; abbott and heterogeneity options map correctly', () => {
    const a = H.buildAnalysis({
        rows: goodRows,
        control: { n: '20', dead: '2' },
        abbott: 'always',
        heterogeneity: false,
    });
    assert.deepStrictEqual(a.opts.control, { n: 20, dead: 2 });
    assert.strictEqual(a.opts.abbott, true);
    assert.strictEqual(a.opts.heterogeneityAlpha, 0);
});
test('levels text is parsed and validated', () => {
    assert.deepStrictEqual(H.parseLevels('50, 90 99.9').levels, [0.5, 0.9, 0.999]);
    assert.ok(H.parseLevels('50, 120').errors.length > 0);
    assert.ok(H.parseLevels('').errors.length > 0);
});
test('pooling sums rows at the same concentration', () => {
    const p = H.poolRows([
        { dose: 2, n: 10, dead: 3 },
        { dose: 2, n: 10, dead: 5 },
        { dose: 4, n: 10, dead: 8 },
    ]);
    assert.deepStrictEqual(p, [
        { dose: 2, n: 20, dead: 8 },
        { dose: 4, n: 10, dead: 8 },
    ]);
});
test('built input runs through the engine end to end', () => {
    const a = H.buildAnalysis({ rows: goodRows, control: { n: '20', dead: '0' } });
    const r = B.fit(a.groups, a.opts);
    assert.ok(r.lc[0].estimate > 2 && r.lc[0].estimate < 8);
});

console.log('suggestScale and describeFit');
test('constant-ratio doses suggest log10', () => {
    const g = (...d) => d.map((dose) => ({ dose, n: 10, dead: 5 }));
    assert.strictEqual(H.suggestScale(g(1, 2, 4, 8, 16)), 'log10');
    assert.strictEqual(H.suggestScale(g(0.5, 1, 2, 4, 8)), 'log10');
    assert.strictEqual(H.suggestScale(g(1, 3, 9, 27)), 'log10');
    assert.strictEqual(H.suggestScale(g(10, 20, 40, 80, 160, 320)), 'log10');
});
test('evenly spaced or irregular doses do not', () => {
    const g = (...d) => d.map((dose) => ({ dose, n: 10, dead: 5 }));
    assert.strictEqual(H.suggestScale(g(2, 4, 6, 8)), null);
    assert.strictEqual(H.suggestScale(g(1, 2, 3, 4, 5)), null);
    assert.strictEqual(H.suggestScale(g(1, 2, 5, 10, 20)), null);
    assert.strictEqual(H.suggestScale(g(1, 2)), null, 'needs at least three concentrations');
});
test('replicate rows at the same concentration are counted once', () => {
    const g = [1, 1, 2, 2, 4, 4, 8].map((dose) => ({ dose, n: 10, dead: 5 }));
    assert.strictEqual(H.suggestScale(g), 'log10');
});
test('describeFit reads the Pearson p', () => {
    const base = { df: 3, pearsonP: 0.4, heterogeneity: { applied: false } };
    assert.strictEqual(H.describeFit(base).tone, 'good');
    assert.match(H.describeFit(base).detail, /0\.400/);
    assert.strictEqual(
        H.describeFit(Object.assign({}, base, { pearsonP: 0.01 })).label,
        'Poor fit'
    );
    assert.match(
        H.describeFit(Object.assign({}, base, { pearsonP: 0.01, heterogeneity: { applied: true } }))
            .label,
        /widened/
    );
    assert.strictEqual(H.describeFit({ df: 0 }).tone, 'info');
});
test('buildAnalysis passes the interval method through (Fieller by default)', () => {
    const rows = [
        ['1', '20', '2'],
        ['2', '20', '5'],
        ['4', '20', '10'],
        ['8', '20', '16'],
    ].map(([dose, n, dead]) => ({ dose, n, dead }));
    assert.strictEqual(H.buildAnalysis({ rows, control: {} }).opts.ciMethod, 'fieller');
    assert.strictEqual(
        H.buildAnalysis({ rows, control: {}, ciMethod: 'delta' }).opts.ciMethod,
        'delta'
    );
});

console.log('formatting');
test('fmtNum', () => {
    assert.strictEqual(H.fmtNum(4.3291), '4.33');
    assert.strictEqual(H.fmtNum(4.3), '4.30');
    assert.strictEqual(H.fmtNum(12345.6), '12346');
    assert.strictEqual(H.fmtNum(0.01234), '0.0123');
    assert.strictEqual(H.fmtNum(0), '0');
    assert.strictEqual(H.fmtNum(NaN), '—');
    assert.strictEqual(H.fmtNum(-1.941, 4), '-1.941');
});
test('fmtP', () => {
    assert.strictEqual(H.fmtP(0.0004), '< 0.001');
    assert.strictEqual(H.fmtP(0.0823), '0.082');
    assert.strictEqual(H.fmtP(null), '—');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
