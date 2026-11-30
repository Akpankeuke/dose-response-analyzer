/* Saved analyses: a small store on top of any localStorage-like object.
   Pure logic, no DOM, so it runs in the browser and in Node tests. Nothing here leaves the device. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BioassayHistory = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const APP = 'dose-response-analyzer';
    const VERSION = 1;
    const MAX_ENTRIES = 100;
    const MAX_ROWS = 200;
    const MAX_NAME = 80;
    const MAX_IMPORT_CHARS = 2000000;

    function str(v, max) {
        return typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '';
    }
    function oneOf(v, list, fallback) {
        return list.indexOf(v) >= 0 ? v : fallback;
    }
    function num(v) {
        return typeof v === 'number' && isFinite(v) ? v : null;
    }

    // Accepts anything and returns a clean snapshot, or null when there is no usable data.
    function sanitizeSnapshot(s) {
        if (!s || typeof s !== 'object' || !Array.isArray(s.rows)) {
            return null;
        }
        const rows = s.rows
            .slice(0, MAX_ROWS)
            .filter(Array.isArray)
            .map(function (r) {
                return [str(r[0], 24), str(r[1], 24), str(r[2], 24)];
            })
            .filter(function (r) {
                return r[0] !== '' || r[1] !== '' || r[2] !== '';
            });
        if (!rows.length) {
            return null;
        }
        const ctl = Array.isArray(s.ctl) ? s.ctl : [];
        return {
            rows: rows,
            ctl: [str(ctl[0], 24), str(ctl[1], 24)],
            unit: str(s.unit, 40),
            prefix: oneOf(s.prefix, ['LC', 'LD', 'EC', 'ED'], 'LC'),
            resp: str(s.resp, 40) || 'dead',
            link: oneOf(s.link, ['probit', 'logit'], 'probit'),
            scale: oneOf(s.scale, ['linear', 'log10'], 'linear'),
            levels: str(s.levels, 60) || '50, 90, 95',
            abbott: oneOf(s.abbott, ['auto', 'always', 'never'], 'auto'),
            ci: oneOf(s.ci, ['fieller', 'delta'], 'fieller'),
            hetero: s.hetero !== false,
            pool: !!s.pool,
        };
    }

    function sanitizeSummary(m) {
        if (!m || typeof m !== 'object') {
            return null;
        }
        return {
            label: str(m.label, 12),
            estimate: num(m.estimate),
            lower: num(m.lower),
            upper: num(m.upper),
            bounded: !!m.bounded,
            unit: str(m.unit, 40),
            link: oneOf(m.link, ['probit', 'logit'], 'probit'),
            scale: oneOf(m.scale, ['linear', 'log10'], 'linear'),
            groups: num(m.groups) || 0,
        };
    }

    function cleanName(name, fallback) {
        const n = str(name, 400).replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
        return n || fallback || 'Untitled analysis';
    }
    function validDate(d) {
        const t = typeof d === 'string' ? Date.parse(d) : NaN;
        return isNaN(t) ? null : new Date(t).toISOString();
    }
    function newId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    function cleanEntry(e) {
        if (!e || typeof e !== 'object') {
            return null;
        }
        const snap = sanitizeSnapshot(e.snapshot);
        if (!snap) {
            return null;
        }
        return {
            id: str(e.id, 40) || newId(),
            name: cleanName(e.name),
            savedAt: validDate(e.savedAt) || new Date().toISOString(),
            snapshot: snap,
            summary: sanitizeSummary(e.summary),
        };
    }

    function sameContent(a, b) {
        return (
            a.name === b.name &&
            a.savedAt === b.savedAt &&
            JSON.stringify(a.snapshot) === JSON.stringify(b.snapshot)
        );
    }

    function create(storage, key) {
        key = key || 'doseResponseAnalyzer.saved.v1';

        function read() {
            try {
                const raw = storage.getItem(key);
                if (!raw) {
                    return [];
                }
                const data = JSON.parse(raw);
                if (!Array.isArray(data)) {
                    return [];
                }
                const seen = {};
                return data.map(cleanEntry).filter(function (e) {
                    if (!e || seen[e.id]) {
                        return false;
                    }
                    seen[e.id] = true;
                    return true;
                });
            } catch (err) {
                return [];
            }
        }
        function write(list) {
            try {
                storage.setItem(key, JSON.stringify(list));
                return true;
            } catch (err) {
                return false;
            }
        }

        return {
            MAX_ENTRIES: MAX_ENTRIES,

            // Newest first.
            list: function () {
                return read().sort(function (a, b) {
                    return a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0;
                });
            },
            get: function (id) {
                return (
                    read().filter(function (e) {
                        return e.id === id;
                    })[0] || null
                );
            },

            add: function (name, snapshot, summary) {
                const snap = sanitizeSnapshot(snapshot);
                if (!snap) {
                    return { ok: false, error: 'There is no data to save.' };
                }
                const all = read();
                if (all.length >= MAX_ENTRIES) {
                    return {
                        ok: false,
                        error:
                            'You have reached the limit of ' +
                            MAX_ENTRIES +
                            ' saved analyses. Delete some first.',
                    };
                }
                const entry = {
                    id: newId(),
                    name: cleanName(name),
                    savedAt: new Date().toISOString(),
                    snapshot: snap,
                    summary: sanitizeSummary(summary),
                };
                all.push(entry);
                return write(all)
                    ? { ok: true, entry: entry }
                    : { ok: false, error: 'Your browser would not let the analysis be stored.' };
            },

            // Replace the data of an existing entry; the name is kept unless a new one is given.
            update: function (id, snapshot, summary, name) {
                const snap = sanitizeSnapshot(snapshot);
                if (!snap) {
                    return { ok: false, error: 'There is no data to save.' };
                }
                const all = read();
                let hit = null;
                all.forEach(function (e) {
                    if (e.id === id) {
                        hit = e;
                    }
                });
                if (!hit) {
                    return { ok: false, error: 'That saved analysis no longer exists.' };
                }
                hit.snapshot = snap;
                hit.summary = sanitizeSummary(summary);
                hit.savedAt = new Date().toISOString();
                if (name !== undefined) {
                    hit.name = cleanName(name, hit.name);
                }
                return write(all)
                    ? { ok: true, entry: hit }
                    : { ok: false, error: 'Your browser would not let the analysis be stored.' };
            },

            rename: function (id, name) {
                const all = read();
                let hit = null;
                all.forEach(function (e) {
                    if (e.id === id) {
                        hit = e;
                    }
                });
                if (!hit) {
                    return { ok: false, error: 'That saved analysis no longer exists.' };
                }
                hit.name = cleanName(name, hit.name);
                return write(all)
                    ? { ok: true, entry: hit }
                    : { ok: false, error: 'Your browser would not let the change be stored.' };
            },

            remove: function (id) {
                const all = read();
                let gone = null;
                const rest = all.filter(function (e) {
                    if (e.id === id) {
                        gone = e;
                    }
                    return e.id !== id;
                });
                if (!gone) {
                    return { ok: false, error: 'That saved analysis no longer exists.' };
                }
                return write(rest)
                    ? { ok: true, entry: gone }
                    : { ok: false, error: 'Your browser would not let the change be stored.' };
            },

            // Put a removed entry back (used by Undo). Keeps its id and date.
            restoreEntry: function (entry) {
                const e = cleanEntry(entry);
                if (!e) {
                    return { ok: false, error: 'Nothing to restore.' };
                }
                const all = read();
                if (
                    all.some(function (x) {
                        return x.id === e.id;
                    })
                ) {
                    return { ok: true, entry: e };
                }
                all.push(e);
                return write(all)
                    ? { ok: true, entry: e }
                    : { ok: false, error: 'Your browser would not let the change be stored.' };
            },

            exportJSON: function () {
                return JSON.stringify(
                    {
                        app: APP,
                        version: VERSION,
                        exportedAt: new Date().toISOString(),
                        analyses: this.list().map(function (e) {
                            return {
                                name: e.name,
                                savedAt: e.savedAt,
                                snapshot: e.snapshot,
                                summary: e.summary,
                            };
                        }),
                    },
                    null,
                    2
                );
            },

            // Never throws. Invalid entries are skipped and counted; files from other apps are refused.
            importJSON: function (text) {
                if (typeof text !== 'string' || !text.trim()) {
                    return { ok: false, error: 'The file is empty.' };
                }
                if (text.length > MAX_IMPORT_CHARS) {
                    return {
                        ok: false,
                        error: 'The file is too large to be a saved-analyses export.',
                    };
                }
                let data;
                try {
                    data = JSON.parse(text);
                } catch (err) {
                    return { ok: false, error: 'That file is not valid JSON.' };
                }
                const incoming = Array.isArray(data)
                    ? data
                    : data && data.app === APP && Array.isArray(data.analyses)
                      ? data.analyses
                      : null;
                if (!incoming) {
                    return { ok: false, error: 'That file is not an export from this tool.' };
                }
                const all = read();
                let added = 0;
                let duplicates = 0;
                let invalid = 0;
                let full = 0;
                incoming.forEach(function (raw) {
                    const e = cleanEntry(Object.assign({}, raw, { id: undefined })); // fresh ids so imports never overwrite
                    if (!e) {
                        invalid++;
                        return;
                    }
                    if (
                        all.some(function (x) {
                            return sameContent(x, e);
                        })
                    ) {
                        duplicates++;
                        return;
                    }
                    if (all.length >= MAX_ENTRIES) {
                        full++;
                        return;
                    }
                    all.push(e);
                    added++;
                });
                if (added && !write(all)) {
                    return {
                        ok: false,
                        error: 'Your browser would not let the analyses be stored.',
                    };
                }
                return {
                    ok: true,
                    added: added,
                    duplicates: duplicates,
                    invalid: invalid,
                    full: full,
                };
            },
        };
    }

    return {
        create: create,
        sanitizeSnapshot: sanitizeSnapshot,
        sanitizeSummary: sanitizeSummary,
        cleanName: cleanName,
        MAX_ENTRIES: MAX_ENTRIES,
    };
});
