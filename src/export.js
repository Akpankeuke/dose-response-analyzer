/*
 * Export helpers: results tables (plain text, CSV, HTML for pasting into Word)
 * and an auto-written methods paragraph. Pure functions, no DOM.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BioassayExport = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function esc(s) {
        return String(s).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
        });
    }

    function levelName(prefix, p) {
        return prefix + String(Math.round(p * 1e6) / 1e4);
    }

    function defaultFmt(x) {
        if (x === null || x === undefined || !isFinite(x)) {
            return '—';
        }
        return String(Number(x.toPrecision(3)));
    }
    function defaultFmtP(p) {
        if (p === null || p === undefined || !isFinite(p)) {
            return '—';
        }
        return p < 0.001 ? '< 0.001' : p.toFixed(3);
    }

    // A percentage without trailing zeros: 10, 3.33, 12.5
    function pctText(x) {
        return String(Number(Number(x).toPrecision(3))) + '%';
    }

    function testedRange(result) {
        const d = result.fitted.map(function (g) {
            return g.dose;
        });
        return { min: Math.min.apply(null, d), max: Math.max.apply(null, d) };
    }

    /**
     * @param {Object} result  Bioassay.fit() output
     * @param {Object} o  {prefix, unit, fmt, fmtP, respLabel}
     * @returns {{title:string, head:string[], rows:string[][], note?:string}[]}
     */
    function tables(result, o) {
        o = o || {};
        const prefix = o.prefix || 'LC';
        const fmt = o.fmt || defaultFmt;
        const fmtP = o.fmtP || defaultFmtP;
        const unit = o.unit ? ' (' + o.unit + ')' : '';
        const pct = Math.round(result.level * 100);
        const range = testedRange(result);
        let anyExtrap = false;

        const est = result.lc.map(function (x) {
            const out = x.estimate < range.min || x.estimate > range.max;
            if (out) {
                anyExtrap = true;
            }
            return [
                levelName(prefix, x.p) + (out ? '*' : ''),
                fmt(x.estimate),
                fmt(x.lower),
                fmt(x.upper),
            ];
        });
        const estimates = {
            title: 'Lethal/effective levels',
            head: ['Level', 'Estimate' + unit, pct + '% CI lower', pct + '% CI upper'],
            rows: est,
        };
        const notes = [];
        if (anyExtrap) {
            notes.push('* Outside the range of concentrations tested (extrapolated).');
        }
        if (
            result.lc.some(function (x) {
                return !x.bounded;
            })
        ) {
            notes.push(
                '— Limits could not be bounded: the slope is not significantly different from zero.'
            );
        }
        if (notes.length) {
            estimates.note = notes.join(' ');
        }

        const linkName = result.link === 'probit' ? 'Probit' : 'Logit';
        const model = {
            title: 'Model',
            head: ['Parameter', 'Estimate', 'Std. error'],
            rows: [
                [
                    'Model',
                    linkName +
                        (result.scale === 'log10' ? ', log10 concentration' : ', concentration'),
                    '',
                ],
                ['Intercept', fmt(result.intercept), fmt(result.se.intercept)],
                ['Slope', fmt(result.slope), fmt(result.se.slope)],
            ],
        };
        if (result.df > 0) {
            model.rows.push([
                'Pearson χ² (df = ' + result.df + ')',
                fmt(result.pearson),
                'p = ' + fmtP(result.pearsonP),
            ]);
            model.rows.push([
                'Deviance (df = ' + result.df + ')',
                fmt(result.deviance),
                'p = ' + fmtP(result.devianceP),
            ]);
        }
        if (result.heterogeneity.applied) {
            model.rows.push(['Heterogeneity factor', fmt(result.heterogeneity.factor), '']);
        }
        if (result.abbott.applied) {
            model.rows.push([
                "Control response (Abbott's correction applied)",
                pctText(100 * result.abbott.controlMortality),
                '',
            ]);
        }

        const observed = {
            title: 'Observed and fitted',
            head: [
                'Concentration' + unit,
                'Exposed',
                'Number ' + (o.respLabel || 'responding'),
                'Observed %' + (result.abbott.applied ? ' (corrected)' : ''),
                'Fitted %',
            ],
            rows: result.fitted.map(function (g) {
                return [
                    fmt(g.dose),
                    String(g.n),
                    String(g.responded),
                    fmt(g.observedPct),
                    fmt(g.fittedPct),
                ];
            }),
        };

        return [estimates, model, observed];
    }

    function cell(s, sep) {
        s = String(s);
        if (sep === ',') {
            return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        }
        return s.replace(/[\t\r\n]+/g, ' ');
    }

    function delimited(tbls, sep) {
        return (
            tbls
                .map(function (t) {
                    const lines = [
                        cell(t.title, sep),
                        t.head
                            .map(function (c) {
                                return cell(c, sep);
                            })
                            .join(sep),
                    ];
                    t.rows.forEach(function (r) {
                        lines.push(
                            r
                                .map(function (c) {
                                    return cell(c, sep);
                                })
                                .join(sep)
                        );
                    });
                    if (t.note) {
                        lines.push(cell(t.note, sep));
                    }
                    return lines.join('\n');
                })
                .join('\n\n') + '\n'
        );
    }

    function toTSV(tbls) {
        return delimited(tbls, '\t');
    }
    function toCSV(tbls) {
        return delimited(tbls, ',');
    }

    // Three-line (academic) table style with inline CSS, so Word keeps it when pasted.
    function toHTML(tbls) {
        const base =
            'border-collapse:collapse;font-family:"Times New Roman",serif;font-size:11pt;margin-bottom:14pt;';
        const th =
            'border-top:1.5pt solid #000;border-bottom:1pt solid #000;padding:3pt 8pt;text-align:left;font-weight:bold;';
        const td = 'padding:3pt 8pt;';
        return tbls
            .map(function (t) {
                let out =
                    '<p style="font-family:\'Times New Roman\',serif;font-size:11pt;font-weight:bold;margin:0 0 4pt">' +
                    esc(t.title) +
                    '</p>';
                out +=
                    '<table style="' +
                    base +
                    '"><thead><tr>' +
                    t.head
                        .map(function (h) {
                            return '<th style="' + th + '">' + esc(h) + '</th>';
                        })
                        .join('') +
                    '</tr></thead><tbody>';
                t.rows.forEach(function (r, ri) {
                    const last = ri === t.rows.length - 1;
                    out +=
                        '<tr>' +
                        r
                            .map(function (c) {
                                return (
                                    '<td style="' +
                                    td +
                                    (last ? 'border-bottom:1.5pt solid #000;' : '') +
                                    '">' +
                                    esc(c) +
                                    '</td>'
                                );
                            })
                            .join('') +
                        '</tr>';
                });
                out += '</tbody></table>';
                if (t.note) {
                    out +=
                        '<p style="font-family:\'Times New Roman\',serif;font-size:9pt;margin:-8pt 0 14pt">' +
                        esc(t.note) +
                        '</p>';
                }
                return out;
            })
            .join('');
    }

    /**
     * One paragraph describing the analysis, written only from what was actually done.
     */
    function methods(result, o) {
        o = o || {};
        const prefix = o.prefix || 'LC';
        const fmt = o.fmt || defaultFmt;
        const fmtP = o.fmtP || defaultFmtP;
        const unit = o.unit ? ' ' + o.unit : '';
        const pct = Math.round(result.level * 100);
        const link = result.link === 'probit' ? 'probit' : 'logit';
        const xs = result.scale === 'log10' ? 'log10-transformed concentration' : 'concentration';
        const range = testedRange(result);
        const s = [];

        s.push(
            'The relationship between ' +
                (result.scale === 'log10' ? 'log10 ' : '') +
                'concentration and the proportion of subjects ' +
                (o.respLabel || 'responding') +
                ' was analysed by ' +
                link +
                ' regression on ' +
                xs +
                ', fitted by maximum likelihood (Finney, 1971).'
        );

        if (result.abbott.applied) {
            s.push(
                'Responses in the treated groups were corrected for control response (' +
                    pctText(100 * result.abbott.controlMortality) +
                    ") using Abbott's formula."
            );
        } else if (result.abbott.controlMortality > 0) {
            s.push(
                'Control response was ' +
                    pctText(100 * result.abbott.controlMortality) +
                    " and Abbott's correction was not applied."
            );
        }

        const levels = result.lc.map(function (x) {
            return levelName(prefix, x.p);
        });
        const levelText =
            levels.length > 1
                ? levels.slice(0, -1).join(', ') + ' and ' + levels[levels.length - 1]
                : levels[0];
        const how =
            result.ciMethod === 'delta'
                ? 'by the delta method'
                : "by Fieller's theorem (fiducial limits; Finney, 1971)";
        let ci =
            'The ' +
            levelText +
            ' with ' +
            pct +
            '% confidence limits were estimated from the fitted model ' +
            how;
        if (result.heterogeneity.applied) {
            ci +=
                ', with variances multiplied by the heterogeneity factor (' +
                fmt(result.heterogeneity.factor) +
                ') and t-based limits (Finney, 1971)';
        }
        s.push(ci + '.');

        if (result.df > 0) {
            s.push(
                'Goodness of fit was assessed with the Pearson χ² test (χ² = ' +
                    fmt(result.pearson) +
                    ', df = ' +
                    result.df +
                    ', p = ' +
                    fmtP(result.pearsonP) +
                    ')' +
                    (result.pearsonP < 0.05 && !result.heterogeneity.applied
                        ? ', which indicates a significant lack of fit'
                        : '') +
                    '.'
            );
        } else {
            s.push(
                'Goodness of fit could not be tested because only two concentrations were used.'
            );
        }

        let lc50 = null;
        result.lc.forEach(function (x) {
            if (Math.abs(x.p - 0.5) < 1e-9) {
                lc50 = x;
            }
        });
        if (lc50 && lc50.bounded) {
            s.push(
                'The ' +
                    prefix +
                    '50 was ' +
                    fmt(lc50.estimate) +
                    unit +
                    ' (' +
                    pct +
                    '% CI: ' +
                    fmt(lc50.lower) +
                    '–' +
                    fmt(lc50.upper) +
                    unit +
                    ').'
            );
        } else if (lc50) {
            s.push(
                'The ' +
                    prefix +
                    '50 was ' +
                    fmt(lc50.estimate) +
                    unit +
                    ', but its confidence limits could not be bounded because the slope was not significantly different from zero.'
            );
        }

        const extrap = result.lc
            .filter(function (x) {
                return x.estimate < range.min || x.estimate > range.max;
            })
            .map(function (x) {
                return levelName(prefix, x.p);
            });
        if (extrap.length) {
            s.push(
                'Note that ' +
                    extrap.join(' and ') +
                    (extrap.length > 1 ? ' lie' : ' lies') +
                    ' outside the range of concentrations tested and should be interpreted as extrapolations.'
            );
        }

        return s.join(' ');
    }

    return { tables: tables, toTSV: toTSV, toCSV: toCSV, toHTML: toHTML, methods: methods };
});
