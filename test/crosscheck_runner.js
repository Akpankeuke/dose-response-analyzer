'use strict';
// Reads a JSON array of cases from argv[2], runs the engine, writes JSON results to argv[3].
const fs = require('node:fs');
const B = require('../src/engine.js');

const cases = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = cases.map((c) => {
    try {
        const r = B.fit(c.groups, c.opts);
        return {
            ok: true,
            r: {
                intercept: r.intercept,
                slope: r.slope,
                se: r.se,
                deviance: r.deviance,
                pearson: r.pearson,
                devianceP: r.devianceP,
                pearsonP: r.pearsonP,
                df: r.df,
                het: r.heterogeneity,
                crit: r.critValue,
                lc: r.lc,
                fitted: r.fitted,
                abbott: r.abbott,
                converged: r.converged,
            },
        };
    } catch (e) {
        return { ok: false, error: e.message };
    }
});
fs.writeFileSync(process.argv[3], JSON.stringify(out));
