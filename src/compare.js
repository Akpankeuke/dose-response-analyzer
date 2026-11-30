/*
 * Fits the same data with all four model variants (probit or logit, on a linear or
 * log10 scale) so the user can see which describes it best. Pure; takes the engine
 * as an argument so it can be tested in Node.
 *
 * Models are ranked by AIC. The saturated log-likelihood is the same for every variant
 * fitted to the same data, so AIC differences reduce to differences in deviance + 2k,
 * and every variant has k = 2 parameters.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.BioassayCompare = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const COMBOS = [
        { link: 'probit', scale: 'linear' },
        { link: 'probit', scale: 'log10' },
        { link: 'logit', scale: 'linear' },
        { link: 'logit', scale: 'log10' },
    ];

    /**
     * @returns {{rows: Array<{link,scale,result,aic,dAic,best}>, comparable: boolean}}
     *   comparable is false when fewer than two variants could be fitted, or any has no
     *   residual degrees of freedom (a two-concentration fit is exact, so AIC says nothing).
     */
    function run(engine, groups, opts) {
        const rows = [];
        COMBOS.forEach(function (c) {
            try {
                const r = engine.fit(groups, Object.assign({}, opts, c));
                rows.push({
                    link: c.link,
                    scale: c.scale,
                    result: r,
                    aic: r.deviance + 4,
                    dAic: null,
                    best: false,
                });
            } catch (e) {
                /* a variant that cannot be fitted is simply left out */
            }
        });
        const comparable =
            rows.length > 1 &&
            rows.every(function (x) {
                return x.result.df > 0;
            });
        if (comparable) {
            const min = Math.min.apply(
                null,
                rows.map(function (x) {
                    return x.aic;
                })
            );
            rows.forEach(function (x) {
                x.dAic = x.aic - min;
                x.best = x.dAic < 1e-9;
            });
        }
        return { rows: rows, comparable: comparable };
    }

    return { run: run, COMBOS: COMBOS };
});
