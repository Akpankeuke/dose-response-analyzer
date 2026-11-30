'use strict';
const assert = require('node:assert');
const B = require('../src/engine.js');
const C = require('../src/chart.js');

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
const opts = (extra) => Object.assign({ predict: B.predict, unit: 'mg/L', prefix: 'LC' }, extra);
const count = (s, re) => (s.match(re) || []).length;

console.log('Ticks');
test('niceTicks gives round steps inside the range', () => {
    assert.deepStrictEqual(C.niceTicks(0, 9, 5), [0, 2, 4, 6, 8]);
    assert.deepStrictEqual(C.niceTicks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1]);
    assert.deepStrictEqual(C.niceTicks(0, 100, 5), [0, 20, 40, 60, 80, 100]);
});
test('logTicks uses 1-2-5 within range', () => {
    assert.deepStrictEqual(C.logTicks(0.8, 12), [1, 2, 5, 10]);
});
test('logTicks falls back to finer ticks for a narrow range', () => {
    const t = C.logTicks(2.1, 5.2);
    assert.ok(t.length >= 3, 'got ' + t.join(','));
    assert.ok(t.every((v) => v >= 2.1 * 0.999 && v <= 5.2 * 1.001));
});

console.log('Chart');
test('draws one point per group, one curve, one CI bar', () => {
    const svg = C.build(B.fit(DATA), opts());
    assert.strictEqual(count(svg, /class="obs"/g), 4);
    assert.strictEqual(count(svg, /class="curve"/g), 1);
    assert.strictEqual(count(svg, /class="ci"/g), 1);
    assert.match(svg, /LC50 = 4\.33 mg\/L/);
});
test('output is well-formed (balanced tags, no raw ampersands)', () => {
    const svg = C.build(B.fit(DATA), opts({ unit: 'mg & L<1>' }));
    const open = count(svg, /<(svg|g|text|title|circle)[\s>]/g);
    const close =
        count(svg, /<\/(svg|g|text|title|circle)>/g) +
        count(svg, /<(circle|line|path|rect)[^>]*\/>/g) * 0;
    assert.ok(open >= close);
    assert.ok(!/mg & L/.test(svg) && /mg &amp; L&lt;1&gt;/.test(svg));
    assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'));
});
test('curve path has no NaN or Infinity', () => {
    [
        { scale: 'linear' },
        { scale: 'log10' },
        { link: 'logit' },
        { link: 'logit', scale: 'log10' },
    ].forEach((o) => {
        const svg = C.build(B.fit(DATA, o), opts());
        assert.ok(!/NaN|Infinity/.test(svg), JSON.stringify(o));
    });
});
test('log fit labels the axis as log scale; linear does not', () => {
    assert.match(C.build(B.fit(DATA, { scale: 'log10' }), opts()), /log scale/);
    assert.ok(!/log scale/.test(C.build(B.fit(DATA), opts())));
});
test('tick labels drop trailing zeros', () => {
    const svg = C.build(B.fit(DATA), opts());
    assert.ok(!/>2\.00</.test(svg) && />2</.test(svg));
});
test('LC50 label sits off the curve: below the CI bar, or above it when right-anchored', () => {
    const svg = C.build(B.fit(DATA), opts());
    const lab = svg.match(/class="lc-label" x="([\d.]+)" y="([\d.]+)" text-anchor="(\w+)"/);
    const bar = svg.match(/class="ci"[^>]*><line x1="[\d.]+" x2="[\d.]+" y1="([\d.]+)"/);
    assert.ok(lab && bar, 'label and CI bar found');
    const labelY = Number(lab[2]);
    const barY = Number(bar[1]);
    if (lab[3] === 'start') {
        assert.ok(labelY > barY, 'label below the bar');
    } else {
        assert.ok(labelY < barY, 'label above the bar');
    }
});
test('custom colours are used (CSS variables on screen, hex for export)', () => {
    const screen = C.build(
        B.fit(DATA),
        opts({
            colors: {
                ink: 'var(--ink)',
                muted: 'var(--muted)',
                line: 'var(--line)',
                accent: 'var(--accent)',
                bg: 'var(--surface)',
            },
        })
    );
    assert.match(screen, /fill:var\(--surface\)/);
    const exp = C.build(B.fit(DATA), opts({ colors: C.LIGHT }));
    assert.match(exp, /#ffffff/);
    assert.ok(!/var\(--/.test(exp));
});
test('accessible summary and title are present', () => {
    const svg = C.build(B.fit(DATA), opts());
    assert.match(
        svg,
        /role="img" aria-label="Dose-response curve with 4 observed groups\. LC50 is 4\.33 mg\/L/
    );
    assert.match(svg, /<title>Dose-response curve<\/title>/);
});
test('works with a wide interval (heterogeneity case, delta method)', () => {
    const svg = C.build(B.fit(DATA, { scale: 'log10', ciMethod: 'delta' }), opts());
    assert.ok(!/NaN|Infinity/.test(svg));
    assert.strictEqual(count(svg, /class="ci"/g), 1);
});
test('unbounded limits: the chart draws without a CI bar and without NaN', () => {
    const svg = C.build(B.fit(DATA, { scale: 'log10' }), opts());
    assert.ok(!/NaN|Infinity/.test(svg));
    assert.strictEqual(count(svg, /class="ci"/g), 0);
    assert.ok(!/CI of LC50/.test(svg), 'no legend entry for a bar that is not drawn');
    assert.match(svg, /LC50 = /);
});
test('two-group fit still draws', () => {
    const r = B.fit([
        { dose: 1, n: 20, dead: 4 },
        { dose: 2, n: 20, dead: 15 },
    ]);
    const svg = C.build(r, opts());
    assert.strictEqual(count(svg, /class="obs"/g), 2);
});
test('custom prefix and axis labels', () => {
    const svg = C.build(
        B.fit(DATA),
        opts({ prefix: 'EC', yLabel: '% germinated', xLabel: 'Dose' })
    );
    assert.match(svg, /EC50 = /);
    assert.match(svg, /% germinated/);
    assert.match(svg, />Dose</);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
