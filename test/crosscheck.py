"""
Independent cross-check of the JavaScript engine.

Generates random bioassays and fits each one with scipy's general optimiser
(BFGS on the binomial log-likelihood), which is a different algorithm from the
engine's IRLS. Intervals use the expected information, as Finney and standard
GLM software do, plus a numerical-Hessian check for logit (where observed and
expected information coincide).

Usage: python3 test/crosscheck.py <scratch_dir> [n_cases]
"""
import json
import subprocess
import warnings
import sys
from pathlib import Path

import numpy as np
from scipy import optimize, stats

warnings.filterwarnings("ignore")  # solver chatter from the reference only
root = Path(__file__).resolve().parent.parent
scratch = Path(sys.argv[1])
scratch.mkdir(parents=True, exist_ok=True)
N_CASES = int(sys.argv[2]) if len(sys.argv) > 2 else 400
rng = np.random.default_rng(20261126)


def link_funcs(name):
    if name == "probit":
        return stats.norm.cdf, stats.norm.pdf, stats.norm.ppf
    return (lambda e: 1 / (1 + np.exp(-e)),
            lambda e: (lambda p: p * (1 - p))(1 / (1 + np.exp(-e))),
            lambda p: np.log(p / (1 - p)))


def reference(groups, opts):
    """Return the reference fit for one case, or None if the case is degenerate."""
    link, scale = opts["link"], opts["scale"]
    inv, dens, quant = link_funcs(link)
    ctl = opts.get("control")
    cm = ctl["dead"] / ctl["n"] if ctl else 0.0
    mode = opts.get("abbott", "auto")
    use_abbott = ctl is not None and cm > 0 and (cm > 0.05 if mode == "auto" else bool(mode))

    d = np.array([g["dose"] for g in groups], float)
    n = np.array([g["n"] for g in groups], float)
    y = np.array([g["dead"] for g in groups], float)
    order = np.argsort(d)
    d, n, y = d[order], n[order], y[order]
    if use_abbott:
        y = n * np.clip((y / n - cm) / (1 - cm), 0, 1)
    x = np.log10(d) if scale == "log10" else d
    X = np.column_stack([np.ones_like(x), x])

    def nll(b):
        eta = X @ b
        p = np.clip(inv(eta), 1e-12, 1 - 1e-12)
        return -np.sum(y * np.log(p) + (n - y) * np.log(1 - p))

    z0 = quant(np.clip((y + 0.5) / (n + 1), 1e-6, 1 - 1e-6))
    b0 = np.linalg.lstsq(X, z0, rcond=None)[0]
    res = optimize.minimize(nll, b0, method="BFGS", options={"gtol": 1e-10, "maxiter": 1000})
    # polish with Nelder-Mead then BFGS again for tight agreement
    res = optimize.minimize(nll, res.x, method="Nelder-Mead", options={"xatol": 1e-12, "fatol": 1e-14, "maxiter": 5000})
    res = optimize.minimize(nll, res.x, method="BFGS", options={"gtol": 1e-11})

    # Final polish: solve the score equations (the exact MLE conditions) to machine precision.
    def score(bb):
        e = X @ bb
        pp = np.clip(inv(e), 1e-15, 1 - 1e-15)
        return X.T @ ((y - n * pp) * dens(e) / (pp * (1 - pp)))
    # Several solvers can each stall from some starting points, so keep whichever
    # candidate satisfies the likelihood equations best.
    candidates = [res.x]
    for method, kw in (("hybr", {"tol": 1e-14}), ("lm", {"tol": 1e-14}), ("broyden1", {"tol": 1e-14})):
        try:
            s = optimize.root(score, res.x, method=method, **kw)
            candidates.append(s.x)
            candidates.append(optimize.root(score, s.x, method="hybr", tol=1e-14).x)
        except Exception:
            pass
    b = min(candidates, key=lambda bb: np.abs(score(bb)).max())
    eta = X @ b
    p = np.clip(inv(eta), 1e-12, 1 - 1e-12)
    w = n * dens(eta) ** 2 / (p * (1 - p))
    cov = np.linalg.inv(X.T @ (w[:, None] * X))

    with np.errstate(divide="ignore", invalid="ignore"):
        dev = 2 * np.sum(np.where(y > 0, y * np.log(y / (n * p)), 0) + np.where(n - y > 0, (n - y) * np.log((n - y) / (n * (1 - p))), 0))
    pear = np.sum((y - n * p) ** 2 / (n * p * (1 - p)))
    df = len(d) - 2

    het = df > 0 and opts.get("heterogeneityAlpha", 0.05) > 0 and stats.chi2.sf(pear, df) < opts.get("heterogeneityAlpha", 0.05)
    h = pear / df if het else 1.0
    crit = stats.t.ppf(0.975, df) if het else stats.norm.ppf(0.975)
    cv = cov * h

    lcs = []
    for pr in opts["lc"]:
        zq = quant(pr)
        m = (zq - b[0]) / b[1]
        g = np.array([-1 / b[1], -m / b[1]])
        se = float(np.sqrt(g @ cv @ g))
        back = (lambda u: 10 ** u) if scale == "log10" else (lambda u: u)
        # Fieller limits, solved with numpy's polynomial root finder (a different route from the
        # engine's closed-form quadratic): (a + theta*b1)^2 = t^2 * Var(a + theta*b1), a = b0 - z
        a = b[0] - zq
        qa = b[1] ** 2 - crit ** 2 * cv[1, 1]
        qb = a * b[1] - crit ** 2 * cv[0, 1]
        qc = a ** 2 - crit ** 2 * cv[0, 0]
        f_lo = f_hi = float("nan")
        if qa > 0:
            roots = np.roots([qa, 2 * qb, qc])
            if np.all(np.isreal(roots)):
                f_lo, f_hi = sorted(np.real(roots))
        d_lo, d_hi = m - crit * se, m + crit * se
        method = opts.get("ciMethod", "fieller")
        lo, hi = (f_lo, f_hi) if method == "fieller" else (d_lo, d_hi)
        lcs.append({"p": pr, "estimate": back(m), "lower": back(lo), "upper": back(hi),
                    "delta": {"lower": back(d_lo), "upper": back(d_hi)},
                    "fieller": {"lower": back(f_lo), "upper": back(f_hi)}})

    # numerical-Hessian covariance (valid comparison for logit only)
    num_cov = None
    if link == "logit":
        def grad(bb):
            pp = 1 / (1 + np.exp(-(X @ bb)))
            return X.T @ (n * pp - y)
        H = np.zeros((2, 2))
        eps = 1e-5
        for j in range(2):
            e = np.zeros(2); e[j] = eps
            H[:, j] = (grad(b + e) - grad(b - e)) / (2 * eps)
        num_cov = np.linalg.inv((H + H.T) / 2)

    return dict(b=b, cov=cov, num_cov=num_cov, dev=dev, pear=pear, df=df, het=het, h=h,
                crit=crit, lcs=lcs, fitted=100 * p, partial=int(np.sum((y > 0) & (y < n))))


def random_case():
    k = int(rng.integers(3, 8))
    geometric = bool(rng.integers(0, 2))
    lo = rng.uniform(0.1, 5)
    if geometric:
        doses = lo * (rng.uniform(1.4, 2.5) ** np.arange(k))
    else:
        doses = lo + np.arange(k) * rng.uniform(0.5, 4)
    doses = np.round(doses, 4)
    scale = "log10" if geometric and rng.integers(0, 2) else "linear"
    link = "probit" if rng.integers(0, 2) else "logit"
    # choose true LC50 inside the range and a slope giving a gradual response
    mid = rng.uniform(np.quantile(doses, 0.25), np.quantile(doses, 0.75))
    xs = np.log10(doses) if scale == "log10" else doses
    mid_x = np.log10(mid) if scale == "log10" else mid
    spread = (xs.max() - xs.min()) / rng.uniform(1.5, 5)
    slope = 1.0 / spread * (1 if link == "probit" else 1.7)
    p_true = link_funcs(link)[0](slope * (xs - mid_x))
    n = rng.integers(10, 51, size=k)
    y = rng.binomial(n, p_true)
    groups = [{"dose": float(d), "n": int(a), "dead": int(b)} for d, a, b in zip(doses, n, y)]
    opts = {"link": link, "scale": scale, "lc": [0.5, 0.9, 0.95, 0.1],
            "heterogeneityAlpha": 0 if rng.integers(0, 2) else 0.05,
            "ciMethod": "fieller" if rng.integers(0, 3) else "delta"}
    if rng.integers(0, 2):
        cn = int(rng.integers(20, 60))
        opts["control"] = {"n": cn, "dead": int(rng.binomial(cn, rng.choice([0.0, 0.03, 0.08, 0.15])))}
        opts["abbott"] = str(rng.choice(["auto", "auto", "always", "never"]))
        opts["abbott"] = {"auto": "auto", "always": True, "never": False}[opts["abbott"]]
    return groups, opts


cases, refs = [], []
tries = 0
while len(cases) < N_CASES:
    tries += 1
    groups, opts = random_case()
    try:
        ref = reference(groups, opts)
    except Exception:
        continue
    # skip near-separated data, where the MLE is not well defined
    if ref["partial"] < 3 or abs(ref["b"][1]) > 50 or not np.isfinite(ref["b"]).all():
        continue
    cases.append({"groups": groups, "opts": opts})
    refs.append(ref)

(scratch / "cases.json").write_text(json.dumps(cases))
subprocess.run(["node", str(root / "test" / "crosscheck_runner.js"), str(scratch / "cases.json"), str(scratch / "engine.json")], check=True)
eng = json.loads((scratch / "engine.json").read_text())


nonfinite = {"both": 0, "mismatch": 0}


def rel(a, b):
    """Relative difference. Non-finite values must match exactly, otherwise they count as a failure."""
    a = float("nan") if a is None else a   # JSON turns NaN into null
    b = float("nan") if b is None else b
    a_ok, b_ok = np.isfinite(a), np.isfinite(b)
    if a_ok and b_ok:
        return abs(a - b) / max(1e-12, abs(b))
    if not a_ok and not b_ok and (a == b or (np.isnan(a) and np.isnan(b))):
        nonfinite["both"] += 1
        return 0.0
    nonfinite["mismatch"] += 1
    return float("inf")


worst = {}
def note(key, val):
    worst[key] = max(worst.get(key, 0.0), val)

failures = []
het_cases = 0
for i, (c, ref, e) in enumerate(zip(cases, refs, eng)):
    if not e["ok"]:
        failures.append((i, "engine threw: " + e["error"]))
        continue
    r = e["r"]
    if not r["converged"]:
        failures.append((i, "engine did not converge"))
    note("intercept", abs(r["intercept"] - ref["b"][0]) / (1 + abs(ref["b"][0])))
    note("slope", rel(r["slope"], ref["b"][1]))
    note("deviance", abs(r["deviance"] - ref["dev"]))
    note("pearson", abs(r["pearson"] - ref["pear"]))
    note("p-values", max(abs(r["devianceP"] - stats.chi2.sf(ref["dev"], ref["df"])), abs(r["pearsonP"] - stats.chi2.sf(ref["pear"], ref["df"]))))
    note("se slope", rel(r["se"]["slope"], np.sqrt(ref["cov"][1, 1] * ref["h"])))
    note("se intercept", rel(r["se"]["intercept"], np.sqrt(ref["cov"][0, 0] * ref["h"])))
    if r["het"]["applied"] != bool(ref["het"]):
        failures.append((i, "heterogeneity decision differs"))
    if ref["het"]:
        het_cases += 1
        note("het factor", rel(r["het"]["factor"], ref["h"]))
    for a, b in zip(r["lc"], ref["lcs"]):
        note("LC estimate", rel(a["estimate"], b["estimate"]))
        note("LC lower", rel(a["lower"], b["lower"]))
        note("LC upper", rel(a["upper"], b["upper"]))
        for meth in ("delta", "fieller"):   # both methods are always reported, so check both
            note("LC lower (" + meth + ")", rel(a[meth]["lower"], b[meth]["lower"]))
            note("LC upper (" + meth + ")", rel(a[meth]["upper"], b[meth]["upper"]))
    for a, b in zip(r["fitted"], np.sort(ref["fitted"]) if False else ref["fitted"]):
        note("fitted %", abs(a["fittedPct"] - b))
    if ref["num_cov"] is not None and ref["h"] == 1.0:
        note("logit SE vs numerical Hessian", rel(r["se"]["slope"], np.sqrt(ref["num_cov"][1, 1])))

TOL = {"intercept": 1e-9, "slope": 1e-9, "deviance": 1e-9, "pearson": 1e-9, "p-values": 1e-9,
       "se slope": 1e-9, "se intercept": 1e-9, "het factor": 1e-9, "LC estimate": 1e-8,
       "LC lower": 1e-8, "LC upper": 1e-8, "LC lower (delta)": 1e-8, "LC upper (delta)": 1e-8,
       "LC lower (fieller)": 1e-8, "LC upper (fieller)": 1e-8, "fitted %": 1e-8, "logit SE vs numerical Hessian": 1e-4}

print(f"{len(cases)} random datasets checked ({het_cases} with heterogeneity correction)")
print(f"{'quantity':34s} {'worst difference':>18s} {'limit':>10s}")
bad = False
for k, v in worst.items():
    flag = "" if v <= TOL[k] else "   <-- EXCEEDS"
    bad |= v > TOL[k]
    print(f"{k:34s} {v:18.2e} {TOL[k]:10.0e}{flag}")
print(f"non-finite LC values: {nonfinite['both']} matched between engine and reference, {nonfinite['mismatch']} mismatched")
for i, msg in failures[:10]:
    print("case", i, msg)
sys.exit(1 if (bad or failures or nonfinite["mismatch"]) else 0)
