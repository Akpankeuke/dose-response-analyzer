'use strict';
const assert = require('node:assert');
const Hist = require('../src/history.js');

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
function memory() {
    const m = {};
    return {
        getItem: (k) => (k in m ? m[k] : null),
        setItem: (k, v) => {
            m[k] = String(v);
        },
        _m: m,
    };
}
const snap = (extra) =>
    Object.assign(
        {
            rows: [
                ['1', '25', '3'],
                ['2', '25', '6'],
                ['4', '25', '11'],
                ['8', '25', '19'],
            ],
            ctl: ['25', '2'],
            unit: 'mg/L',
            prefix: 'LC',
            resp: 'dead',
            link: 'probit',
            scale: 'log10',
            levels: '50, 90, 95',
            abbott: 'auto',
            ci: 'fieller',
            hetero: true,
            pool: false,
        },
        extra || {}
    );
const summ = {
    label: 'LC50',
    estimate: 4.38,
    lower: 3.5,
    upper: 5.49,
    bounded: true,
    unit: 'mg/L',
    link: 'probit',
    scale: 'log10',
    groups: 4,
};

console.log('add, list, get');
test('add stores an entry that can be listed and fetched', () => {
    const s = Hist.create(memory());
    const r = s.add('Extract A, 24 h', snap(), summ);
    assert.ok(r.ok);
    assert.strictEqual(s.list().length, 1);
    assert.strictEqual(s.get(r.entry.id).name, 'Extract A, 24 h');
    assert.deepStrictEqual(s.get(r.entry.id).snapshot.rows[0], ['1', '25', '3']);
    assert.strictEqual(s.get(r.entry.id).summary.estimate, 4.38);
});
test('list is newest first', () => {
    const store = memory();
    const s = Hist.create(store);
    const a = s.add('old', snap()).entry;
    const raw = JSON.parse(store._m['doseResponseAnalyzer.saved.v1']);
    raw[0].savedAt = '2020-01-01T00:00:00.000Z';
    store.setItem('doseResponseAnalyzer.saved.v1', JSON.stringify(raw));
    s.add('new', snap());
    assert.deepStrictEqual(
        s.list().map((e) => e.name),
        ['new', 'old']
    );
    assert.strictEqual(a.name, 'old');
});
test('empty or whitespace names fall back; long names are trimmed', () => {
    const s = Hist.create(memory());
    assert.strictEqual(s.add('   ', snap()).entry.name, 'Untitled analysis');
    assert.strictEqual(s.add('x'.repeat(500), snap()).entry.name.length, 80);
    assert.strictEqual(s.add('a \n  b', snap()).entry.name, 'a b');
});
test('no data is refused', () => {
    const s = Hist.create(memory());
    assert.strictEqual(s.add('x', { rows: [] }).ok, false);
    assert.strictEqual(s.add('x', { rows: [['', '', '']] }).ok, false);
    assert.strictEqual(s.add('x', null).ok, false);
});
test('storage that throws is reported, not raised', () => {
    const s = Hist.create({
        getItem: () => null,
        setItem: () => {
            throw new Error('quota');
        },
    });
    const r = s.add('x', snap());
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /browser/);
});
test('limit of 100 entries', () => {
    const s = Hist.create(memory());
    for (let i = 0; i < 100; i++) {
        assert.ok(s.add('n' + i, snap()).ok);
    }
    const r = s.add('one more', snap());
    assert.strictEqual(r.ok, false);
    assert.match(r.error, /limit/);
});

console.log('rename, update, remove, undo');
test('rename and update change the right entry only', () => {
    const s = Hist.create(memory());
    const a = s.add('A', snap()).entry;
    const b = s.add('B', snap()).entry;
    assert.ok(s.rename(a.id, 'A2').ok);
    assert.strictEqual(s.get(a.id).name, 'A2');
    assert.strictEqual(s.get(b.id).name, 'B');
    const upd = s.update(b.id, snap({ link: 'logit' }), summ);
    assert.ok(upd.ok);
    assert.strictEqual(s.get(b.id).snapshot.link, 'logit');
    assert.strictEqual(s.get(b.id).name, 'B', 'update keeps the name');
    assert.strictEqual(s.get(a.id).snapshot.link, 'probit');
});
test('blank rename keeps the old name', () => {
    const s = Hist.create(memory());
    const a = s.add('Keep me', snap()).entry;
    s.rename(a.id, '   ');
    assert.strictEqual(s.get(a.id).name, 'Keep me');
});
test('unknown ids are reported', () => {
    const s = Hist.create(memory());
    assert.strictEqual(s.rename('nope', 'x').ok, false);
    assert.strictEqual(s.remove('nope').ok, false);
    assert.strictEqual(s.update('nope', snap()).ok, false);
});
test('remove then restoreEntry brings it back with the same id', () => {
    const s = Hist.create(memory());
    const a = s.add('A', snap(), summ).entry;
    const gone = s.remove(a.id);
    assert.ok(gone.ok);
    assert.strictEqual(s.list().length, 0);
    assert.ok(s.restoreEntry(gone.entry).ok);
    assert.strictEqual(s.list().length, 1);
    assert.strictEqual(s.list()[0].id, a.id);
    assert.ok(s.restoreEntry(gone.entry).ok);
    assert.strictEqual(s.list().length, 1, 'restoring twice does not duplicate');
});

console.log('sanitising');
test('unknown option values fall back to safe defaults', () => {
    const c = Hist.sanitizeSnapshot(
        snap({ link: 'weibull', scale: 'sqrt', prefix: 'XX', abbott: 'maybe', ci: 'x' })
    );
    assert.strictEqual(c.link, 'probit');
    assert.strictEqual(c.scale, 'linear');
    assert.strictEqual(c.prefix, 'LC');
    assert.strictEqual(c.abbott, 'auto');
    assert.strictEqual(c.ci, 'fieller');
});
test('numbers become strings, objects and over-long text are cut', () => {
    const c = Hist.sanitizeSnapshot({
        rows: [
            [1, 20, 3],
            [{}, 'x'.repeat(100), null],
        ],
        unit: 'u'.repeat(200),
    });
    assert.deepStrictEqual(c.rows[0], ['1', '20', '3']);
    assert.strictEqual(c.rows[1][1].length, 24);
    assert.strictEqual(c.unit.length, 40);
});
test('row count is capped and blank rows dropped', () => {
    const rows = Array.from({ length: 500 }, (_, i) => [String(i + 1), '10', '5']);
    assert.strictEqual(Hist.sanitizeSnapshot({ rows }).rows.length, 200);
    assert.strictEqual(
        Hist.sanitizeSnapshot({ rows: [['1', '10', '5'], ['', '', ''], 'junk'] }).rows.length,
        1
    );
});
test('markup in names stays as plain text data (rendering uses textContent)', () => {
    const s = Hist.create(memory());
    const e = s.add('<img src=x onerror=alert(1)>', snap()).entry;
    assert.strictEqual(s.get(e.id).name, '<img src=x onerror=alert(1)>');
});
test('corrupt storage reads as empty instead of throwing', () => {
    for (const bad of ['{not json', '{"a":1}', '[1,2,3]', 'null', '[{"id":"x"}]']) {
        const store = memory();
        store.setItem('doseResponseAnalyzer.saved.v1', bad);
        assert.deepStrictEqual(Hist.create(store).list(), []);
    }
});
test('summary numbers must be finite', () => {
    const m = Hist.sanitizeSummary({
        label: 'LC50',
        estimate: NaN,
        lower: Infinity,
        upper: '5',
        groups: 3,
    });
    assert.strictEqual(m.estimate, null);
    assert.strictEqual(m.lower, null);
    assert.strictEqual(m.upper, null);
});

console.log('export and import');
test('export then import into an empty store round-trips', () => {
    const a = Hist.create(memory());
    a.add('One', snap(), summ);
    a.add('Two', snap({ link: 'logit', scale: 'linear' }), summ);
    const text = a.exportJSON();
    assert.strictEqual(JSON.parse(text).app, 'dose-response-analyzer');
    const b = Hist.create(memory());
    const r = b.importJSON(text);
    assert.deepStrictEqual([r.ok, r.added, r.duplicates, r.invalid], [true, 2, 0, 0]);
    assert.deepStrictEqual(
        b
            .list()
            .map((e) => e.name)
            .sort(),
        ['One', 'Two']
    );
    assert.strictEqual(b.list().find((e) => e.name === 'Two').snapshot.link, 'logit');
});
test('importing the same file twice does not duplicate', () => {
    const a = Hist.create(memory());
    a.add('One', snap(), summ);
    const text = a.exportJSON();
    const b = Hist.create(memory());
    b.importJSON(text);
    const again = b.importJSON(text);
    assert.strictEqual(again.added, 0);
    assert.strictEqual(again.duplicates, 1);
    assert.strictEqual(b.list().length, 1);
});
test('import keeps existing entries and gives new ids', () => {
    const a = Hist.create(memory());
    const e = a.add('One', snap()).entry;
    const b = Hist.create(memory());
    const mine = b.add('Mine', snap()).entry;
    b.importJSON(a.exportJSON());
    assert.strictEqual(b.list().length, 2);
    assert.ok(b.get(mine.id));
    assert.strictEqual(b.get(e.id), null, 'imported entries get new ids');
    assert.strictEqual(new Set(b.list().map((x) => x.id)).size, 2);
});
test('bad files are refused with a clear message and change nothing', () => {
    const s = Hist.create(memory());
    s.add('Keep', snap());
    for (const [text, re] of [
        ['', /empty/],
        ['not json', /valid JSON/],
        ['{"app":"other","analyses":[]}', /not an export/],
        ['42', /not an export/],
    ]) {
        const r = s.importJSON(text);
        assert.strictEqual(r.ok, false);
        assert.match(r.error, re);
    }
    assert.strictEqual(s.importJSON('x'.repeat(2000001)).ok, false);
    assert.strictEqual(s.list().length, 1);
});
test('invalid entries inside a good file are skipped and counted', () => {
    const s = Hist.create(memory());
    const file = JSON.stringify({
        app: 'dose-response-analyzer',
        version: 1,
        analyses: [
            { name: 'ok', savedAt: '2026-01-01T00:00:00Z', snapshot: snap() },
            { name: 'no data', snapshot: { rows: [] } },
            'junk',
            null,
            { name: 'x' },
        ],
    });
    const r = s.importJSON(file);
    assert.deepStrictEqual([r.ok, r.added, r.invalid], [true, 1, 4]);
});
test('import stops at the 100-entry limit', () => {
    const s = Hist.create(memory());
    const analyses = Array.from({ length: 120 }, (_, i) => ({
        name: 'n' + i,
        savedAt: '2026-01-01T00:00:00Z',
        snapshot: snap({ unit: 'u' + i }),
    }));
    const r = s.importJSON(JSON.stringify({ app: 'dose-response-analyzer', version: 1, analyses }));
    assert.strictEqual(r.added, 100);
    assert.strictEqual(r.full, 20);
    assert.strictEqual(s.list().length, 100);
});
test('a bare array of entries is accepted too', () => {
    const s = Hist.create(memory());
    const r = s.importJSON(JSON.stringify([{ name: 'bare', snapshot: snap() }]));
    assert.strictEqual(r.added, 1);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
