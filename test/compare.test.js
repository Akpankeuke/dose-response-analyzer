'use strict';
const assert = require('node:assert');
const B = require('../src/engine.js');
const C = require('../src/compare.js');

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

console.log('Model comparison');
test('fits all four variants and marks exactly one as best', () => {
    const c = C.run(B, DATA, {});
    assert.strictEqual(c.rows.length, 4);
    assert.strictEqual(c.comparable, true);
    assert.strictEqual(c.rows.filter((r) => r.best).length, 1);
    assert.ok(c.rows.every((r) => r.dAic >= 0));
});
test('delta AIC is the deviance difference to the best model', () => {
    const c = C.run(B, DATA, {});
    const best = c.rows.find((r) => r.best);
    c.rows.forEach((r) =>
        assert.ok(Math.abs(r.dAic - (r.result.deviance - best.result.deviance)) < 1e-9)
    );
});
test('on the real larvicide data the linear probit fits better than the log10 variants (as the project found)', () => {
    const c = C.run(B, DATA, {});
    const get = (l, s) => c.rows.find((r) => r.link === l && r.scale === s);
    assert.ok(get('probit', 'linear').dAic < get('probit', 'log10').dAic);
    assert.ok(Math.abs(get('probit', 'log10').result.deviance - 9.26) < 0.005);
});
test('options (control, interval method) pass through to every variant', () => {
    const c = C.run(B, DATA, { ciMethod: 'delta', control: { n: 30, dead: 3 } });
    assert.ok(c.rows.every((r) => r.result.ciMethod === 'delta' && r.result.abbott.applied));
});
test('two-concentration data is not comparable (exact fit), and dAic stays null', () => {
    const c = C.run(
        B,
        [
            { dose: 1, n: 20, dead: 4 },
            { dose: 2, n: 20, dead: 15 },
        ],
        {}
    );
    assert.strictEqual(c.comparable, false);
    assert.ok(c.rows.every((r) => r.dAic === null && !r.best));
});
test('data that cannot be fitted returns no rows instead of throwing', () => {
    const c = C.run(
        B,
        [
            { dose: 1, n: 20, dead: 0 },
            { dose: 2, n: 20, dead: 20 },
        ],
        {}
    );
    assert.strictEqual(c.rows.length, 0);
    assert.strictEqual(c.comparable, false);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
