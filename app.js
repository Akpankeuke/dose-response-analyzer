(function () {
    'use strict';
    const H = window.BioassayHelpers;
    const E = window.Bioassay;
    const X = window.BioassayExport;
    const M = window.BioassayCompare;
    const $ = function (id) {
        return document.getElementById(id);
    };

    const STORE_KEY = 'doseResponseAnalyzer.v1';
    const START_ROWS = 5;

    // Synthetic example, not from any real study. Doses double each step, so log10 suits it.
    const EXAMPLE = {
        rows: [
            [1, 25, 3],
            [2, 25, 6],
            [4, 25, 11],
            [8, 25, 19],
            [16, 25, 25],
        ],
        control: [25, 2],
        unit: 'mg/L',
    };

    /* ---------- small helpers ---------- */
    function el(tag, attrs, children) {
        const node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (k === 'class') {
                node.className = attrs[k];
            } else if (k === 'text') {
                node.textContent = attrs[k];
            } else {
                node.setAttribute(k, attrs[k]);
            }
        });
        (children || []).forEach(function (c) {
            if (c === null || c === undefined) {
                return;
            }
            node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
        return node;
    }
    function radio(name) {
        const r = document.querySelector('input[name="' + name + '"]:checked');
        return r ? r.value : null;
    }
    function setRadio(name, value) {
        const r = document.querySelector('input[name="' + name + '"][value="' + value + '"]');
        if (r) {
            r.checked = true;
        }
    }
    function setSelect(id, value) {
        const s = $(id);
        for (let i = 0; i < s.options.length; i++) {
            if (s.options[i].value === value) {
                s.value = value;
                return;
            }
        }
    }
    function levelName(prefix, p) {
        return prefix + String(Math.round(p * 1e6) / 1e4);
    }

    /* ---------- data table ---------- */
    const rowsBody = $('rows');

    function numInput(value, step) {
        const i = el('input', { type: 'number', step: step, inputmode: 'decimal' });
        if (value !== undefined && value !== null) {
            i.value = value;
        }
        return i;
    }

    function renumber() {
        Array.prototype.forEach.call(rowsBody.rows, function (tr, idx) {
            const n = idx + 1;
            tr.cells[0].firstChild.setAttribute('aria-label', 'Concentration, row ' + n);
            tr.cells[1].firstChild.setAttribute('aria-label', 'Number exposed, row ' + n);
            tr.cells[2].firstChild.setAttribute('aria-label', 'Number responding, row ' + n);
            tr.cells[3].firstChild.setAttribute('aria-label', 'Remove row ' + n);
        });
    }

    function addRow(vals) {
        vals = vals || [];
        const rm = el('button', {
            type: 'button',
            class: 'icon-btn',
            title: 'Remove row',
            text: '×',
        });
        const tr = el('tr', {}, [
            el('td', {}, [numInput(vals[0], 'any')]),
            el('td', {}, [numInput(vals[1], '1')]),
            el('td', {}, [numInput(vals[2], '1')]),
            el('td', {}, [rm]),
        ]);
        rm.addEventListener('click', function () {
            tr.remove();
            if (!rowsBody.rows.length) {
                addRow();
            }
            renumber();
            schedule();
        });
        rowsBody.appendChild(tr);
        renumber();
        return tr;
    }

    function setRows(list) {
        rowsBody.innerHTML = '';
        list.forEach(function (r) {
            addRow(r);
        });
        while (rowsBody.rows.length < START_ROWS) {
            addRow();
        }
    }

    function readRows() {
        return Array.prototype.map.call(rowsBody.rows, function (tr) {
            return {
                dose: tr.cells[0].firstChild.value,
                n: tr.cells[1].firstChild.value,
                dead: tr.cells[2].firstChild.value,
            };
        });
    }
    function blankRow(r) {
        return r.dose === '' && r.n === '' && r.dead === '';
    }

    // Pasting several lines (for example from Excel) fills the table from the current row down.
    rowsBody.addEventListener('paste', function (e) {
        const t = e.target;
        if (!t || t.tagName !== 'INPUT') {
            return;
        }
        const text = (e.clipboardData || window.clipboardData).getData('text');
        if (!/[\n\t]/.test(String(text).trim())) {
            return;
        } // a single value: paste normally
        const res = H.parsePasted(text);
        if (!res.rows.length) {
            return;
        }
        e.preventDefault();
        const start = Array.prototype.indexOf.call(rowsBody.rows, t.closest('tr'));
        res.rows.forEach(function (r, i) {
            while (rowsBody.rows.length <= start + i) {
                addRow();
            }
            const cells = rowsBody.rows[start + i].cells;
            cells[0].firstChild.value = r.dose;
            cells[1].firstChild.value = r.n;
            cells[2].firstChild.value = r.dead;
        });
        renumber();
        const msg = $('paste-msg');
        msg.className = res.errors.length ? 'hint bad' : 'hint';
        msg.textContent =
            'Pasted ' +
            res.rows.length +
            (res.rows.length === 1 ? ' row.' : ' rows.') +
            (res.errors.length ? ' Skipped: ' + res.errors.slice(0, 2).join(' ') : '');
        schedule(0);
    });

    // Enter moves down the column, adding a row at the bottom.
    rowsBody.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') {
            return;
        }
        e.preventDefault();
        const td = e.target.closest('td');
        const tr = td.parentNode;
        const col = Array.prototype.indexOf.call(tr.cells, td);
        const next = tr.nextElementSibling || addRow();
        next.cells[col].firstChild.focus();
    });

    /* ---------- labels ---------- */
    function respLabel() {
        return ($('resp-label').value || 'responding').trim() || 'responding';
    }
    function updateLabels() {
        const r = respLabel();
        $('th-resp').textContent = 'Number ' + r;
        $('ctl-resp-label').textContent = 'Number ' + r;
        const u = $('unit').value.trim();
        $('unit-hint').textContent = u ? ' (' + u + ')' : '';
    }
    $('resp-label').addEventListener('input', updateLabels);
    $('unit').addEventListener('input', updateLabels);

    /* ---------- state, saving and restoring ---------- */
    function readState() {
        return {
            rows: readRows(),
            control: { n: $('ctl-n').value, dead: $('ctl-dead').value },
            link: radio('link'),
            scale: radio('scale'),
            level: 0.95,
            levelsText: $('levels').value,
            abbott: $('abbott').value,
            ciMethod: $('ci-method').value,
            heterogeneity: $('hetero').checked,
            pool: $('pool').checked,
        };
    }

    // Everything needed to bring the current analysis back, as plain data.
    function snapshot() {
        const rows = readRows().filter(function (r) {
            return !blankRow(r);
        });
        return {
            rows: rows.map(function (r) {
                return [r.dose, r.n, r.dead];
            }),
            ctl: [$('ctl-n').value, $('ctl-dead').value],
            unit: $('unit').value,
            prefix: $('prefix').value,
            resp: $('resp-label').value,
            link: radio('link'),
            scale: radio('scale'),
            levels: $('levels').value,
            abbott: $('abbott').value,
            ci: $('ci-method').value,
            hetero: $('hetero').checked,
            pool: $('pool').checked,
        };
    }

    function save() {
        try {
            const s = snapshot();
            if (!s.rows.length) {
                localStorage.removeItem(STORE_KEY);
                return;
            }
            localStorage.setItem(STORE_KEY, JSON.stringify(s));
        } catch (e) {
            /* storage can be unavailable (private windows); the app works without it */
        }
    }

    function applySnapshot(s) {
        setRows(
            s.rows.slice(0, 200).map(function (r) {
                return [r[0], r[1], r[2]];
            })
        );
        $('ctl-n').value = s.ctl && s.ctl[0] != null ? s.ctl[0] : '';
        $('ctl-dead').value = s.ctl && s.ctl[1] != null ? s.ctl[1] : '';
        $('unit').value = s.unit || '';
        setSelect('prefix', s.prefix);
        $('resp-label').value = s.resp || 'dead';
        if (s.link) {
            setRadio('link', s.link);
        }
        if (s.scale) {
            setRadio('scale', s.scale);
        }
        if (s.levels) {
            $('levels').value = s.levels;
        }
        setSelect('abbott', s.abbott);
        setSelect('ci-method', s.ci);
        $('hetero').checked = s.hetero !== false;
        $('pool').checked = !!s.pool;
        updateLabels();
    }

    function restore() {
        try {
            const raw = localStorage.getItem(STORE_KEY);
            if (!raw) {
                return false;
            }
            const s = JSON.parse(raw);
            if (!s || !Array.isArray(s.rows) || !s.rows.length) {
                return false;
            }
            applySnapshot(s);
            return true;
        } catch (e) {
            return false;
        }
    }

    /* ---------- live updating ---------- */
    let timer = null;
    function schedule(delay) {
        clearTimeout(timer);
        timer = setTimeout(run, delay === undefined ? 350 : delay);
    }
    $('input-panel').addEventListener('input', schedule.bind(null, undefined));
    $('input-panel').addEventListener('change', schedule.bind(null, undefined));

    let showing = false; // is a result (not the empty state) on screen?
    let lastResult = null;
    let currentId = null; // id of the saved analysis that is on screen, if any

    function showIssues(list) {
        const ul = $('errors');
        ul.innerHTML = '';
        list.forEach(function (m) {
            ul.appendChild(el('li', { text: m }));
        });
        ul.hidden = !list.length;
    }

    function updateScaleHint(groups) {
        const s = groups ? H.suggestScale(groups) : null;
        $('scale-hint').hidden = !(s === 'log10' && radio('scale') === 'linear');
    }
    $('use-log').addEventListener('click', function () {
        setRadio('scale', 'log10');
        schedule(0);
    });

    function run() {
        const state = readState();
        const hasData = state.rows.some(function (r) {
            return !blankRow(r);
        });
        if (!hasData) {
            showIssues([]);
            updateScaleHint(null);
            if (currentId) {
                currentId = null;
                renderSaved();
            }
            showEmpty();
            save();
            return;
        }
        const a = H.buildAnalysis(state);
        if (!a.ok) {
            showIssues(a.errors);
            if (showing) {
                $('results').classList.add('stale');
            }
            return;
        }
        let result;
        try {
            result = E.fit(a.groups, a.opts);
        } catch (e) {
            showIssues([e.message]);
            if (showing) {
                $('results').classList.add('stale');
            }
            return;
        }
        showIssues([]);
        lastResult = result;
        render(result, a, M.run(E, a.groups, a.opts));
        updateScaleHint(a.groups);
        save();
    }

    /* ---------- buttons ---------- */
    $('add-row').addEventListener('click', function () {
        addRow().cells[0].firstChild.focus();
    });

    function loadExample() {
        setRows(EXAMPLE.rows);
        $('ctl-n').value = EXAMPLE.control[0];
        $('ctl-dead').value = EXAMPLE.control[1];
        $('unit').value = EXAMPLE.unit;
        setRadio('scale', 'log10');
        setRadio('link', 'probit');
        updateLabels();
        currentId = null;
        renderSaved();
        schedule(0);
    }
    $('example').addEventListener('click', loadExample);
    function scrollToResults() {
        // On a phone the results sit below the inputs, so bring them into view.
        if (window.innerWidth < 940) {
            setTimeout(function () {
                $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 450);
        }
    }
    $('example').addEventListener('click', scrollToResults);

    $('clear').addEventListener('click', function () {
        setRows([]);
        $('ctl-n').value = '';
        $('ctl-dead').value = '';
        const msg = $('paste-msg');
        msg.className = 'hint';
        msg.textContent =
            'Tip: copy three columns from Excel and paste them straight into the table.';
        schedule(0);
    });

    /* ---------- empty state ---------- */
    function showEmpty() {
        showing = false;
        lastResult = null;
        const out = $('results');
        out.className = '';
        out.innerHTML = '';
        const art = el('div');
        art.innerHTML =
            '<svg viewBox="0 0 150 80" fill="none" aria-hidden="true"><path d="M6 70 C 55 70, 50 12, 144 12" pathLength="1" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>' +
            '<circle cx="24" cy="68" r="4" fill="currentColor"/><circle cx="52" cy="58" r="4" fill="currentColor"/><circle cx="82" cy="30" r="4" fill="currentColor"/><circle cx="118" cy="14" r="4" fill="currentColor"/></svg>';
        const btn = el('button', {
            type: 'button',
            class: 'btn soft',
            id: 'example-empty',
            text: 'Load an example',
        });
        btn.addEventListener('click', loadExample);
        out.appendChild(
            el('div', { class: 'empty' }, [
                art.firstChild,
                el('p', {
                    text: 'Enter each concentration with how many subjects were exposed and how many responded. Results appear here as you type.',
                }),
                btn,
            ])
        );
        $('sr-status').textContent = '';
    }

    /* ---------- chart ---------- */
    const SCREEN_COLORS = {
        ink: 'var(--ink)',
        muted: 'var(--muted)',
        line: 'var(--line)',
        accent: 'var(--accent)',
        bg: 'var(--surface)',
    };
    const EXPORT_COLORS = window.BioassayChart.LIGHT;
    let drawnWidth = 0;

    // Drawn at the container's own width so text stays readable on a phone.
    function chartSvg(colors, width) {
        const w = width || 640;
        return window.BioassayChart.build(lastResult, {
            predict: E.predict,
            colors: colors,
            width: w,
            height: w < 520 ? Math.max(320, Math.round(w * 0.85)) : 400,
            unit: $('unit').value.trim(),
            prefix: $('prefix').value,
            yLabel:
                '% ' + respLabel() + (lastResult.abbott.applied ? ' (corrected for control)' : ''),
            fmt: function (x) {
                return H.fmtNum(x, 3);
            },
        });
    }
    function drawChart() {
        const wrap = $('chart-wrap');
        if (!wrap || !lastResult) {
            return;
        }
        const w = Math.min(640, Math.max(280, Math.round(wrap.clientWidth || 640)));
        drawnWidth = w;
        wrap.innerHTML = chartSvg(SCREEN_COLORS, w);
        const curve = wrap.querySelector('.curve');
        if (curve) {
            curve.setAttribute('pathLength', '1'); // lets the CSS draw the line in
        }
    }
    let resizeTimer = null;
    window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            const wrap = $('chart-wrap');
            if (wrap && Math.abs(wrap.clientWidth - drawnWidth) > 24) {
                drawChart();
            }
        }, 150);
    });

    function saveBlob(blob, name) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 1000);
    }
    function downloadPng() {
        const svg = chartSvg(EXPORT_COLORS);
        const img = new Image();
        img.onload = function () {
            const scale = 3; // about 1900 px wide: enough for print
            const canvas = document.createElement('canvas');
            canvas.width = img.width * scale;
            canvas.height = img.height * scale;
            const ctx = canvas.getContext('2d');
            ctx.scale(scale, scale);
            ctx.drawImage(img, 0, 0);
            canvas.toBlob(function (b) {
                if (b) {
                    saveBlob(b, 'dose-response-curve.png');
                }
            }, 'image/png');
        };
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    /* ---------- clipboard ---------- */
    function copyRich(html, text) {
        if (navigator.clipboard && window.ClipboardItem) {
            return navigator.clipboard
                .write([
                    new ClipboardItem({
                        'text/html': new Blob([html], { type: 'text/html' }),
                        'text/plain': new Blob([text], { type: 'text/plain' }),
                    }),
                ])
                .catch(function () {
                    return legacyCopy(html, null);
                });
        }
        return legacyCopy(html, null);
    }
    function copyPlain(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).catch(function () {
                return legacyCopy(null, text);
            });
        }
        return legacyCopy(null, text);
    }
    function legacyCopy(html, text) {
        return new Promise(function (resolve, reject) {
            const box = document.createElement(html ? 'div' : 'textarea');
            box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
            if (html) {
                box.innerHTML = html;
            } else {
                box.value = text;
            }
            document.body.appendChild(box);
            let ok = false;
            try {
                if (html) {
                    const range = document.createRange();
                    range.selectNodeContents(box);
                    const sel = window.getSelection();
                    sel.removeAllRanges();
                    sel.addRange(range);
                } else {
                    box.select();
                }
                ok = document.execCommand('copy');
            } catch (e) {
                ok = false;
            }
            box.remove();
            if (ok) {
                resolve();
            } else {
                reject(new Error('copy failed'));
            }
        });
    }

    /* ---------- rendering ---------- */
    function table(headers, rows, cls, bestIndex) {
        const thead = el('thead', {}, [
            el(
                'tr',
                {},
                headers.map(function (h) {
                    return el('th', { scope: 'col', text: h });
                })
            ),
        ]);
        const tbody = el(
            'tbody',
            {},
            rows.map(function (r, ri) {
                return el(
                    'tr',
                    ri === bestIndex ? { class: 'best' } : {},
                    r.map(function (c, i) {
                        if (i === 0) {
                            const kids = [c];
                            if (ri === bestIndex) {
                                kids.push(el('span', { class: 'tag-best', text: 'best fit' }));
                            }
                            return el('th', { scope: 'row' }, kids);
                        }
                        return el('td', { text: c });
                    })
                );
            })
        );
        return el('div', { class: 'table-scroll' }, [
            el('table', { class: 'out ' + (cls || '') }, [thead, tbody]),
        ]);
    }

    function section(title, body, open) {
        const d = el('details', { class: 'more' }, [
            el('summary', { text: title }),
            el('div', { class: 'more-body' }, [body]),
        ]);
        if (open) {
            d.setAttribute('open', '');
        }
        return d;
    }

    /* ---------- first-result animation ---------- */
    // The result slides in once; later edits update it quietly so typing never feels jumpy.
    let freshTimer = null;
    function markFresh(node) {
        node.classList.add('fresh');
        clearTimeout(freshTimer);
        freshTimer = setTimeout(function () {
            node.classList.remove('fresh');
        }, 2600);
    }

    function render(r, a, cmp) {
        const out = $('results');
        const first = !showing;
        out.className = '';
        out.innerHTML = '';
        showing = true;
        if (first) {
            markFresh(out);
        }

        const prefix = $('prefix').value;
        const unit = $('unit').value.trim();
        const pct = Math.round(r.level * 100);
        const f = H.fmtNum;
        const uSuffix = unit ? ' (' + unit + ')' : '';
        const fit = H.describeFit(r);
        const main =
            r.lc.filter(function (x) {
                return Math.abs(x.p - 0.5) < 1e-9;
            })[0] || r.lc[0];
        const methodName =
            r.ciMethod === 'delta' ? 'Delta-method limits' : 'Fieller (fiducial) limits';

        // Headline
        const chips = r.lc
            .filter(function (x) {
                return x !== main;
            })
            .map(function (x) {
                return el('span', { class: 'chip' }, [
                    el('b', { text: levelName(prefix, x.p) + ' ' }),
                    f(x.estimate) + (x.bounded ? ' (' + f(x.lower) + '–' + f(x.upper) + ')' : ''),
                ]);
            });
        out.appendChild(
            el('div', { class: 'headline' }, [
                el('div', { class: 'hl-top' }, [
                    el('span', { class: 'hl-label', text: levelName(prefix, main.p) }),
                    el('span', { class: 'badge ' + fit.tone, title: fit.detail, text: fit.label }),
                ]),
                el('div', { class: 'hl-value' }, [
                    el('span', { class: 'num', text: f(main.estimate) }),
                    unit ? el('span', { class: 'unit', text: unit }) : null,
                ]),
                el('div', {
                    class: 'hl-ci',
                    text: main.bounded
                        ? pct + '% confidence interval ' + f(main.lower) + ' to ' + f(main.upper)
                        : pct + '% confidence interval could not be bounded',
                }),
                el('div', { class: 'hl-meta', text: methodName + '. ' + fit.detail + '.' }),
                chips.length ? el('div', { class: 'chips' }, chips) : null,
            ])
        );

        if (r.warnings.length) {
            out.appendChild(
                el(
                    'ul',
                    { class: 'warn' },
                    r.warnings.map(function (w) {
                        return el('li', { text: w });
                    })
                )
            );
        }

        // Chart
        out.appendChild(el('div', { class: 'chart-wrap', id: 'chart-wrap' }));
        drawChart();
        out.appendChild(
            el('div', { class: 'btn-row' }, [
                el('button', {
                    type: 'button',
                    class: 'btn ghost',
                    id: 'dl-svg',
                    text: 'Download SVG',
                }),
                el('button', {
                    type: 'button',
                    class: 'btn ghost',
                    id: 'dl-png',
                    text: 'Download PNG',
                }),
            ])
        );
        $('dl-svg').addEventListener('click', function () {
            saveBlob(
                new Blob([chartSvg(EXPORT_COLORS)], { type: 'image/svg+xml' }),
                'dose-response-curve.svg'
            );
        });
        $('dl-png').addEventListener('click', downloadPng);

        // Estimates
        out.appendChild(el('h3', { text: 'Estimates' }));
        out.appendChild(
            table(
                ['Level', 'Estimate' + uSuffix, pct + '% CI lower', pct + '% CI upper'],
                r.lc.map(function (x) {
                    return [levelName(prefix, x.p), f(x.estimate), f(x.lower), f(x.upper)];
                }),
                'estimates'
            )
        );

        // Export
        const exOpts = {
            prefix: prefix,
            unit: unit,
            respLabel: respLabel(),
            fmt: function (x) {
                return H.fmtNum(x, 3);
            },
            fmtP: H.fmtP,
        };
        const tbls = X.tables(r, exOpts);
        const methodsText = X.methods(r, exOpts);
        out.appendChild(
            el('div', { class: 'btn-row' }, [
                el('button', {
                    type: 'button',
                    class: 'btn',
                    id: 'copy-table',
                    text: 'Copy tables for Word',
                }),
                el('button', {
                    type: 'button',
                    class: 'btn ghost',
                    id: 'dl-csv',
                    text: 'Download CSV',
                }),
                el('button', {
                    type: 'button',
                    class: 'btn ghost',
                    id: 'print',
                    text: 'Print or save as PDF',
                }),
                el('button', {
                    type: 'button',
                    class: 'btn soft',
                    id: 'save-from-results',
                    text: 'Save this analysis',
                }),
            ])
        );
        out.appendChild(el('p', { class: 'hint no-print', id: 'export-msg', role: 'status' }));

        function say(ok, msg) {
            const m = $('export-msg');
            m.className = ok ? 'hint no-print' : 'hint bad no-print';
            m.textContent = msg;
        }
        $('copy-table').addEventListener('click', function () {
            copyRich(X.toHTML(tbls), X.toTSV(tbls)).then(
                function () {
                    say(
                        true,
                        'Copied. Paste into Word or Google Docs for formatted tables, or into Excel for plain cells.'
                    );
                },
                function () {
                    say(false, 'Could not copy automatically. Use Download CSV instead.');
                }
            );
        });
        $('dl-csv').addEventListener('click', function () {
            // The byte-order mark makes Excel read the file as UTF-8, so symbols like χ² and – display correctly.
            saveBlob(
                new Blob(['﻿' + X.toCSV(tbls)], { type: 'text/csv;charset=utf-8' }),
                'dose-response-results.csv'
            );
            say(true, 'CSV downloaded.');
        });
        $('print').addEventListener('click', function () {
            window.print();
        });
        $('save-from-results').addEventListener('click', function () {
            $('saved').scrollIntoView({ behavior: 'smooth', block: 'start' });
            $('save-now').click();
        });

        // Methods paragraph (open by default: it is what most people copy next)
        const mBody = el('div', {}, [
            el('p', { class: 'methods', id: 'methods-text', text: methodsText }),
            el('div', { class: 'btn-row' }, [
                el('button', {
                    type: 'button',
                    class: 'btn ghost',
                    id: 'copy-methods',
                    text: 'Copy methods text',
                }),
            ]),
        ]);
        out.appendChild(section('Methods paragraph', mBody, true));
        $('copy-methods').addEventListener('click', function () {
            copyPlain(methodsText).then(
                function () {
                    say(true, 'Methods text copied.');
                },
                function () {
                    say(
                        false,
                        'Could not copy automatically. Select the paragraph and copy it by hand.'
                    );
                }
            );
        });

        // Model details
        const modelName =
            (r.link === 'probit' ? 'Probit' : 'Logit') +
            ' regression on ' +
            (r.scale === 'log10' ? 'log10 concentration' : 'concentration');
        const detRows = [
            ['Intercept', f(r.intercept, 4), f(r.se.intercept, 3)],
            [
                'Slope' + (r.scale === 'log10' ? ' (per log10 unit)' : ''),
                f(r.slope, 4),
                f(r.se.slope, 3),
            ],
        ];
        const detail = el('div', {}, [
            el('p', { class: 'model-name', text: modelName }),
            table(['Parameter', 'Estimate', 'Std. error'], detRows),
        ]);
        if (r.df > 0) {
            detail.appendChild(el('h3', { text: 'Goodness of fit' }));
            detail.appendChild(
                table(
                    ['Statistic', 'Value', 'df', 'p'],
                    [
                        ['Deviance', f(r.deviance, 3), String(r.df), H.fmtP(r.devianceP)],
                        ['Pearson χ²', f(r.pearson, 3), String(r.df), H.fmtP(r.pearsonP)],
                    ]
                )
            );
            detail.appendChild(
                el('p', {
                    class: 'hint',
                    text: 'A p below 0.05 means the observed responses depart from the fitted curve by more than chance would explain.',
                })
            );
        } else {
            detail.appendChild(
                el('p', {
                    class: 'hint',
                    text: 'Goodness of fit is not available: with two concentrations the model fits exactly.',
                })
            );
        }
        const notes = [
            "Finney's g = " +
                f(r.g, 2) +
                ' (precision of the slope; below 0.1 is very good, 1 or more means the slope is not significant).',
        ];
        if (a.control) {
            notes.push(
                'Control: ' +
                    a.control.dead +
                    ' of ' +
                    a.control.n +
                    ' (' +
                    f((100 * a.control.dead) / a.control.n, 3) +
                    '%). ' +
                    (r.abbott.applied
                        ? "Abbott's correction was applied."
                        : "Abbott's correction was not applied.")
            );
        }
        if (a.opts && $('pool').checked) {
            notes.push('Rows with the same concentration were pooled before fitting.');
        }
        notes.forEach(function (n) {
            detail.appendChild(el('p', { class: 'hint', text: n }));
        });
        out.appendChild(section('Model and fit', detail, false));

        // Observed and fitted
        out.appendChild(
            section(
                'Observed and fitted',
                table(
                    [
                        'Concentration',
                        'Exposed',
                        'Number ' + respLabel(),
                        'Observed %' + (r.abbott.applied ? ' (corrected)' : ''),
                        'Fitted %',
                    ],
                    r.fitted.map(function (g) {
                        return [
                            f(g.dose),
                            String(g.n),
                            String(g.responded),
                            f(g.observedPct, 3),
                            f(g.fittedPct, 3),
                        ];
                    })
                ),
                false
            )
        );

        // Model comparison
        if (cmp && cmp.rows.length > 1) {
            const cBody = el('div', {});
            const bestIdx = cmp.comparable
                ? cmp.rows.findIndex(function (x) {
                      return x.best;
                  })
                : -1;
            cBody.appendChild(
                table(
                    [
                        'Model',
                        levelName(prefix, 0.5),
                        pct + '% CI',
                        'Deviance',
                        'Pearson p',
                        cmp.comparable ? 'ΔAIC' : '',
                    ],
                    cmp.rows.map(function (x) {
                        const l =
                            x.result.lc.filter(function (q) {
                                return Math.abs(q.p - 0.5) < 1e-9;
                            })[0] || x.result.lc[0];
                        return [
                            (x.link === 'probit' ? 'Probit' : 'Logit') +
                                ', ' +
                                (x.scale === 'log10' ? 'log10' : 'linear'),
                            f(l.estimate),
                            l.bounded ? f(l.lower) + '–' + f(l.upper) : '—',
                            f(x.result.deviance, 3),
                            H.fmtP(x.result.pearsonP),
                            cmp.comparable ? f(x.dAic, 3) : '',
                        ];
                    }),
                    'compare',
                    bestIdx
                )
            );
            cBody.appendChild(
                el('p', {
                    class: 'hint',
                    text: cmp.comparable
                        ? 'ΔAIC measures how well each model describes these data: 0 is best, and differences under 2 are practically equivalent. The headline above uses the model you selected.'
                        : 'Models cannot be ranked with only two concentrations.',
                })
            );
            const sel = cmp.rows.filter(function (x) {
                return x.link === r.link && x.scale === r.scale;
            })[0];
            if (cmp.comparable && sel && sel.dAic >= 2 && bestIdx >= 0) {
                const b = cmp.rows[bestIdx];
                cBody.appendChild(
                    el('p', {
                        class: 'hint tip',
                        text:
                            'A different model describes these data noticeably better: ' +
                            (b.link === 'probit' ? 'probit' : 'logit') +
                            ' on a ' +
                            (b.scale === 'log10' ? 'log10' : 'linear') +
                            ' scale.',
                    })
                );
            }
            out.appendChild(section('Compare models', cBody, false));
        }

        $('sr-status').textContent =
            'Results updated. ' +
            levelName(prefix, main.p) +
            ' is ' +
            f(main.estimate) +
            (unit ? ' ' + unit : '') +
            '. ' +
            fit.label +
            '.';
    }

    // Open every section when printing so nothing is hidden on paper.
    let openedForPrint = [];
    window.addEventListener('beforeprint', function () {
        openedForPrint = [];
        Array.prototype.forEach.call(document.querySelectorAll('#results details'), function (d) {
            if (!d.open) {
                d.open = true;
                openedForPrint.push(d);
            }
        });
    });
    window.addEventListener('afterprint', function () {
        openedForPrint.forEach(function (d) {
            d.open = false;
        });
        openedForPrint = [];
    });

    /* ---------- saved analyses ---------- */
    const Hist = window.BioassayHistory;
    const store = Hist.create(
        window.localStorage || {
            getItem: function () {
                return null;
            },
            setItem: function () {
                throw new Error('no storage');
            },
        }
    );
    let undoFn = null;

    function say(text, kind, undoLabel, undo) {
        const m = $('saved-msg');
        m.className = 'hint msg' + (kind ? ' ' + kind : '');
        m.textContent = text;
        undoFn = undo || null;
        if (undo) {
            const b = el('button', { type: 'button', class: 'link', text: undoLabel || 'Undo' });
            b.addEventListener('click', function () {
                const f = undoFn;
                undoFn = null;
                say('');
                if (f) {
                    f();
                }
            });
            m.appendChild(b);
        }
    }

    function fmtWhen(iso) {
        const d = new Date(iso);
        return (
            d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) +
            ', ' +
            d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        );
    }

    function summaryOf(result) {
        const main =
            result.lc.filter(function (x) {
                return Math.abs(x.p - 0.5) < 1e-9;
            })[0] || result.lc[0];
        return {
            label: levelName($('prefix').value, main.p),
            estimate: main.estimate,
            lower: main.lower,
            upper: main.upper,
            bounded: !!main.bounded,
            unit: $('unit').value.trim(),
            link: radio('link'),
            scale: radio('scale'),
            groups: result.fitted ? result.fitted.length : 0,
        };
    }

    function renderSaved() {
        const list = store.list();
        const ul = $('saved-list');
        ul.innerHTML = '';
        $('saved-count').textContent = list.length;
        const nc = $('nav-count');
        nc.textContent = list.length;
        nc.hidden = !list.length;
        $('export-saved').disabled = !list.length;
        if (!list.length) {
            ul.appendChild(
                el('li', {
                    class: 'saved-empty',
                    text: 'Nothing saved yet. Run an analysis, then choose “Save current analysis” to keep it here.',
                })
            );
            return;
        }
        list.forEach(function (e) {
            const m = e.summary;
            const meta = [el('span', { text: fmtWhen(e.savedAt) })];
            if (m && m.estimate !== null) {
                const ci =
                    m.bounded && m.lower !== null && m.upper !== null
                        ? ' (' + H.fmtNum(m.lower) + '–' + H.fmtNum(m.upper) + ')'
                        : '';
                meta.push(
                    el('span', {}, [
                        el('b', { text: m.label + ' ' }),
                        H.fmtNum(m.estimate) + (m.unit ? ' ' + m.unit : '') + ci,
                    ])
                );
                meta.push(
                    el('span', {
                        text:
                            m.link +
                            ', ' +
                            (m.scale === 'log10' ? 'log10' : 'linear') +
                            ', ' +
                            m.groups +
                            ' groups',
                    })
                );
            }
            const nameBox = el('div', {}, [
                el('div', { class: 's-name', text: e.name }),
                el('div', { class: 's-meta' }, meta),
            ]);
            const load = el('button', {
                type: 'button',
                class: 'btn small',
                text: 'Load',
                'aria-label': 'Load ' + e.name,
            });
            const ren = el('button', {
                type: 'button',
                class: 'btn small ghost',
                text: 'Rename',
                'aria-label': 'Rename ' + e.name,
            });
            const del = el('button', {
                type: 'button',
                class: 'btn small ghost danger',
                text: 'Delete',
                'aria-label': 'Delete ' + e.name,
            });
            const li = el(
                'li',
                { class: 'saved-item' + (e.id === currentId ? ' current' : ''), 'data-id': e.id },
                [nameBox, el('div', { class: 's-actions' }, [load, ren, del])]
            );
            load.addEventListener('click', function () {
                loadSaved(e.id);
            });
            del.addEventListener('click', function () {
                const r = store.remove(e.id);
                if (!r.ok) {
                    say(r.error, 'bad');
                    return;
                }
                if (currentId === e.id) {
                    currentId = null;
                }
                renderSaved();
                say('Deleted “' + e.name + '”.', '', 'Undo', function () {
                    store.restoreEntry(r.entry);
                    renderSaved();
                    say('Restored “' + e.name + '”.', 'ok');
                });
            });
            ren.addEventListener('click', function () {
                const input = el('input', {
                    type: 'text',
                    maxlength: '80',
                    value: e.name,
                    'aria-label': 'New name',
                });
                const ok = el('button', { type: 'button', class: 'btn small', text: 'Save name' });
                const box = el('div', { class: 's-rename' }, [input, ok]);
                nameBox.replaceChild(box, nameBox.firstChild);
                input.focus();
                input.select();
                function commit() {
                    const r = store.rename(e.id, input.value);
                    if (!r.ok) {
                        say(r.error, 'bad');
                    }
                    renderSaved();
                }
                ok.addEventListener('click', commit);
                input.addEventListener('keydown', function (ev) {
                    if (ev.key === 'Enter') {
                        ev.preventDefault();
                        commit();
                    }
                    if (ev.key === 'Escape') {
                        renderSaved();
                    }
                });
            });
            ul.appendChild(li);
        });
    }

    function loadSaved(id) {
        const e = store.get(id);
        if (!e) {
            say('That saved analysis no longer exists.', 'bad');
            renderSaved();
            return;
        }
        const before = snapshot();
        const hadData = before.rows.length > 0;
        const prevId = currentId;
        applySnapshot(e.snapshot);
        currentId = id;
        schedule(0);
        renderSaved();
        say(
            'Loaded “' + e.name + '”.',
            'ok',
            hadData ? 'Undo' : '',
            hadData
                ? function () {
                      applySnapshot(before);
                      currentId = prevId;
                      schedule(0);
                      renderSaved();
                      say('Went back to what you had before.', 'ok');
                  }
                : null
        );
        $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // Any edit means the screen no longer matches the saved copy.
    $('input-panel').addEventListener('input', function () {
        if (currentId) {
            currentId = null;
            renderSaved();
        }
    });

    const saveForm = $('save-form');
    function closeSaveForm() {
        saveForm.hidden = true;
    }
    function defaultName() {
        const d = new Date();
        return (
            'Analysis, ' +
            d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) +
            ' ' +
            d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
        );
    }
    $('save-now').addEventListener('click', function () {
        clearTimeout(timer);
        run(); // make sure the saved copy matches what is on screen
        if (!showing || !lastResult || $('results').classList.contains('stale')) {
            say('Enter valid data first. There is nothing to save yet.', 'bad');
            return;
        }
        say('');
        const cur = currentId ? store.get(currentId) : null;
        $('save-name').value = cur ? cur.name : defaultName();
        $('save-update').hidden = !cur;
        if (cur) {
            $('save-update').textContent =
                'Update “' + (cur.name.length > 28 ? cur.name.slice(0, 27) + '…' : cur.name) + '”';
        }
        saveForm.hidden = false;
        $('save-name').focus();
        $('save-name').select();
    });
    saveForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        const r = store.add($('save-name').value, snapshot(), summaryOf(lastResult));
        if (!r.ok) {
            say(r.error, 'bad');
            return;
        }
        currentId = r.entry.id;
        closeSaveForm();
        renderSaved();
        say('Saved as “' + r.entry.name + '”.', 'ok');
    });
    $('save-update').addEventListener('click', function () {
        const r = store.update(currentId, snapshot(), summaryOf(lastResult), $('save-name').value);
        if (!r.ok) {
            say(r.error, 'bad');
            return;
        }
        closeSaveForm();
        renderSaved();
        say('Updated “' + r.entry.name + '”.', 'ok');
    });
    $('save-cancel').addEventListener('click', closeSaveForm);
    saveForm.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') {
            closeSaveForm();
        }
    });

    $('export-saved').addEventListener('click', function () {
        const d = new Date();
        const stamp =
            d.getFullYear() +
            '-' +
            ('0' + (d.getMonth() + 1)).slice(-2) +
            '-' +
            ('0' + d.getDate()).slice(-2);
        saveBlob(
            new Blob([store.exportJSON()], { type: 'application/json' }),
            'dose-response-analyses-' + stamp + '.json'
        );
        say('Exported ' + store.list().length + ' analyses.', 'ok');
    });
    $('import-saved').addEventListener('change', function (ev) {
        const f = ev.target.files && ev.target.files[0];
        if (!f) {
            return;
        }
        const reader = new FileReader();
        reader.onload = function () {
            const r = store.importJSON(String(reader.result));
            ev.target.value = '';
            if (!r.ok) {
                say(r.error, 'bad');
                return;
            }
            renderSaved();
            const parts = [];
            if (r.duplicates) {
                parts.push(r.duplicates + ' already saved');
            }
            if (r.invalid) {
                parts.push(r.invalid + ' unreadable');
            }
            if (r.full) {
                parts.push(r.full + ' over the limit of ' + Hist.MAX_ENTRIES);
            }
            say(
                'Imported ' +
                    r.added +
                    (r.added === 1 ? ' analysis' : ' analyses') +
                    (parts.length ? ' (' + parts.join(', ') + ')' : '') +
                    '.',
                r.added ? 'ok' : ''
            );
        };
        reader.onerror = function () {
            say('That file could not be read.', 'bad');
            ev.target.value = '';
        };
        reader.readAsText(f);
    });
    renderSaved();

    /* ---------- hero button (menu, scroll effects and footer year live in site.js) ---------- */
    $('hero-example').addEventListener('click', function () {
        loadExample();
        $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
        scrollToResults();
    });

    /* ---------- start ---------- */
    setRows([]);
    updateLabels();
    const restored = restore();
    updateLabels();
    if (restored) {
        run();
    } else {
        showEmpty();
    }
})();
