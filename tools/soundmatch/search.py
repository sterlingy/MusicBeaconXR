"""Finds SynthKit settings whose sound, over time, comes closest to a target.

Several searches run side by side from different starting points (the nearest
presets and random patches). Each moves the number settings with an evolution
strategy (CMA-ES); between rounds every choice setting (waves, filter types,
effect types) is tried at each other option, and promising ones become new
searches that get a round to settle before they compete.
"""
import multiprocessing as mp
import os

import numpy as np

from .engine import Engine
from .features import Target
from .space import play_notes

_W = {}


def _init(target_args, spaces):
    _W["engine"] = Engine()
    _W["target"] = Target(*target_args)
    _W["spaces"] = spaces


def _render(engine, space, target, c, x):
    params, play = space.decode(c, x)
    return engine.render(space.instrument, params, play_notes(target.notes, play, target.seconds), target.seconds,
                         cents=target.tune + play["_cents"], tempo=space.tempo)


def _eval(job):
    key, c, x = job
    space, target = _W["spaces"][key], _W["target"]
    return target.distance(_render(_W["engine"], space, target, c, x))[:2]


class Pool:
    """Worker processes that render and compare. spaces: {key: Space}."""

    def __init__(self, target_args, spaces, workers=None):
        self.n = workers or max(2, min(16, (os.cpu_count() or 4) // 2))
        self.pool = mp.get_context("spawn").Pool(self.n, _init, (target_args, spaces))
        self.count = 0

    def __call__(self, jobs):
        self.count += len(jobs)
        return self.pool.map(_eval, jobs, chunksize=max(1, min(8, len(jobs) // (self.n * 3))))

    def close(self):
        self.pool.terminate()
        self.pool.join()


class CMA:
    """Covariance matrix adaptation evolution strategy, in the unit box."""

    def __init__(self, x, sigma, rng, pop=None):
        n = len(x)
        self.n, self.m, self.s, self.rng = n, np.array(x, float), sigma, rng
        self.lam = pop or 4 + int(3 * np.log(n))
        mu = self.lam // 2
        w = np.log(mu + 0.5) - np.log(np.arange(1, mu + 1))
        self.w = w / w.sum()
        me = self.mueff = 1 / (self.w ** 2).sum()
        self.cc = (4 + me / n) / (n + 4 + 2 * me / n)
        self.cs = (me + 2) / (n + me + 5)
        self.c1 = 2 / ((n + 1.3) ** 2 + me)
        self.cmu = min(1 - self.c1, 2 * (me - 2 + 1 / me) / ((n + 2) ** 2 + me))
        self.damp = 1 + 2 * max(0, np.sqrt((me - 1) / (n + 1)) - 1) + self.cs
        self.pc, self.ps, self.C = np.zeros(n), np.zeros(n), np.eye(n)
        self.B, self.D = np.eye(n), np.ones(n)
        self.chi = np.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n))
        self.g = 0

    def ask(self):
        z = self.rng.standard_normal((self.lam, self.n))
        x = self.m + self.s * (z * self.D) @ self.B.T
        # Reflect at the walls, so settings at the end of their range are still found.
        x = np.abs(x)
        return np.clip(1 - np.abs(1 - x), 0, 1)

    def tell(self, xs, costs):
        o = np.argsort(costs)[: len(self.w)]
        old = self.m
        self.m = self.w @ xs[o]
        y = (self.m - old) / self.s
        self.ps = (1 - self.cs) * self.ps + np.sqrt(self.cs * (2 - self.cs) * self.mueff) * self.B @ ((self.B.T @ y) / self.D)
        self.g += 1
        h = np.linalg.norm(self.ps) / np.sqrt(1 - (1 - self.cs) ** (2 * self.g)) < (1.4 + 2 / (self.n + 1)) * self.chi
        self.pc = (1 - self.cc) * self.pc + h * np.sqrt(self.cc * (2 - self.cc) * self.mueff) * y
        Y = (xs[o] - old) / self.s
        self.C = (1 - self.c1 - self.cmu) * self.C + self.c1 * np.outer(self.pc, self.pc) + self.cmu * (Y.T * self.w) @ Y
        self.s = float(np.clip(self.s * np.exp(self.cs / self.damp * (np.linalg.norm(self.ps) / self.chi - 1)), 1e-3, 0.4))
        if self.g % 3 == 0:
            d, self.B = np.linalg.eigh((self.C + self.C.T) / 2)
            self.D = np.sqrt(np.maximum(d, 1e-12))


class Island:
    def __init__(self, key, c, x, cost, origin, rng, sigma=0.15):
        self.key, self.c, self.x, self.cost, self.origin = key, c, np.array(x), cost, origin
        self.cma = CMA(x, sigma, rng)
        self.age = 0

    @property
    def sig(self):
        return self.key, tuple(sorted(self.c.items()))


def search(pool, spaces, seed=1, islands=12, rounds=10, gens=10, randoms=900, polish=60, starts=None, log=print):
    """Returns (best first list of {key, c, x, cost, origin}, every good point tried,
    the nearest preset, how close each synth came)."""
    rng = np.random.default_rng(seed)
    first = []
    for key, sp in spaces.items():
        for name, params in sp.presets():
            c, x = sp.encode(params)
            first += [(key, {**c, "_oct": o}, x, name) for o in sp.choices["_oct"]]
        first += [(key, *sp.random(rng), "random") for _ in range(randoms)]
    for key, c, x in starts or []:
        first.append((key, c, x, "given"))
    res = pool([(k, c, x) for k, c, x, _ in first])
    order = np.argsort([r[0] for r in res])
    nearest = next(((first[i][3], first[i][0], res[i][0]) for i in order if first[i][3] not in ("random", "given")), None)
    archive, by_synth = [], {}
    for (key, *_), (cost, _) in zip(first, res):
        by_synth[key] = min(cost, by_synth.get(key, 99.0))
    pop, seen = [], set()
    per = {}
    for i in order:
        key, c, x, name = first[i]
        sig = key, tuple(sorted(c.items()))
        if sig in seen or per.get(key, 0) >= max(2, islands * 2 // (len(spaces) + 1)):
            continue
        seen.add(sig)
        per[key] = per.get(key, 0) + 1
        pop.append(Island(key, c, x, res[i][0], name, rng))
        if len(pop) >= islands:
            break
    log(f"  starts: {len(first)} sounds tried; nearest preset {nearest[0] if nearest else '-'} at {nearest[2] if nearest else 0:.3f}; best {res[order[0]][0]:.3f}")
    for rd in range(rounds):
        last = rd == rounds - 1
        if last:
            pop = pop[:3]  # the leaders settle fully
        for _ in range(polish if last else gens):
            asks = [(isl, isl.cma.ask()) for isl in pop if isl.cma.s > 0.004]
            if not asks:
                break
            out = pool([(isl.key, isl.c, x) for isl, xs in asks for x in xs])
            at = 0
            for isl, xs in asks:
                costs = np.array([o[0] for o in out[at: at + len(xs)]])
                at += len(xs)
                isl.cma.tell(xs, costs)
                b = int(costs.argmin())
                if costs[b] < isl.cost:
                    isl.cost, isl.x = float(costs[b]), xs[b]
                    by_synth[isl.key] = min(isl.cost, by_synth[isl.key])
                archive += [(float(k), isl.key, isl.c, x) for k, x in zip(costs, xs)]
        for isl in pop:
            isl.age += 1
        pop.sort(key=lambda i: i.cost)
        archive.sort(key=lambda a: a[0])
        del archive[3000:]
        log(f"  round {rd + 1}/{rounds}: best {pop[0].cost:.3f} ({pop[0].key}), {pool.count} sounds tried")
        if last:
            break
        # Fewer searches as it goes, each keeping its place on merit; newcomers are safe for one round.
        keep = max(3, int(round(islands * (1 - 0.7 * (rd + 1) / rounds))))
        # Every synth keeps its best search until halfway: some need longer to come near.
        lead_of = {}
        for i in pop:
            lead_of.setdefault(i.key, i)
        pop = [i for n, i in enumerate(pop) if n < keep or i.age < 2 or (rd < rounds // 2 and lead_of[i.key] is i)]
        if rd >= rounds - 2:
            continue
        # Try every other option of every choice setting on the leaders.
        lead = pop[:2] + ([i for i in lead_of.values() if i not in pop[:2]] if rd < rounds // 2 else [])
        flips = [(isl, {**isl.c, k: v}) for isl in lead for k, o in spaces[isl.key].choices.items() for v in o if v != isl.c[k]]
        have = {i.sig for i in pop}
        flips = [(isl, c) for isl, c in flips if (isl.key, tuple(sorted(c.items()))) not in have]
        out = pool([(isl.key, c, isl.x) for isl, c in flips])
        born = 0
        for j in np.argsort([o[0] for o in out]):
            isl, c = flips[j]
            if born >= (6 if rd < rounds // 2 else 4):
                break
            sig = isl.key, tuple(sorted(c.items()))
            if sig in have or out[j][0] > isl.cost * 1.6 + 0.02:
                continue
            have.add(sig)
            pop.append(Island(isl.key, c, isl.x, out[j][0], isl.origin, rng, sigma=max(0.08, min(0.2, isl.cma.s * 2))))
            born += 1
    return [{"key": i.key, "c": i.c, "x": i.x, "cost": i.cost, "origin": i.origin} for i in pop], archive, nearest, by_synth


def certainty(pool, spaces, best, archive):
    """For each setting: how much the match suffers when only it moves, and how
    widely it varies among the near-ties. [{id, value, effect, spread, verdict}]"""
    sp, key = spaces[best["key"]], best["key"]
    jobs, tags = [], []
    for i, k in enumerate(sp.floats):
        for d in (-0.15, 0.15):
            x = best["x"].copy()
            x[i] = x[i] + d if 0 <= x[i] + d <= 1 else x[i] - d * 0.5
            jobs.append((key, best["c"], x))
            tags.append(k)
    for k, o in sp.choices.items():
        for v in o:
            if v != best["c"][k]:
                jobs.append((key, {**best["c"], k: v}, best["x"]))
                tags.append(k)
    out = pool(jobs)
    rise = {}
    for k, (cost, _) in zip(tags, out):
        rise.setdefault(k, []).append(cost - best["cost"])
    near = [a for a in archive if a[1] == key and a[0] < best["cost"] + 0.03]
    params, play = sp.decode(best["c"], best["x"])
    rows = []
    for k in [*sp.choices, *sp.floats]:
        v = {**params, **play}[k]
        # A choice is only sure if even its best rival is worse; a number if moving it either way hurts.
        eff = min(rise[k]) if k in sp.choices else float(np.mean(rise[k]))
        if k in sp.choices:
            others = sum(a[2][k] != best["c"][k] for a in near) / max(1, len(near))
            spread = round(others, 2)
        else:
            i = sp.floats.index(k)
            u = np.array([a[3][i] for a in near]) if near else np.array([best["x"][i]])
            spread = round(float(np.percentile(u, 95) - np.percentile(u, 5)), 2)
        most = max(rise[k])
        verdict = "no audible effect here" if most < 0.004 else "sure" if eff > 0.05 and spread < 0.2 else "fair" if eff > 0.015 and spread < 0.4 else "unsure"
        rows.append({"id": k, "value": v, "effect": round(float(eff), 3), "spread": spread, "verdict": verdict})
    return rows
