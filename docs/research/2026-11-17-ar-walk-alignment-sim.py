"""Monte Carlo: how well does walking line the AR frame up with the room frame?

Model (matches receivers/service as of fix/receiver-hardening + faster-map + ar-track):
- Four boards in the home room corners (3.89 x 6.43 m), heights ~2.3 m, phone at 1.3 m.
- Each board reports RSSI each second; each board's value at a tick is the median of its last
  WindowMs (4 s) of readings; the fit is a least-squares position from the four medians.
- RSSI noise: per-reading Gaussian (sigma_fast) + slowly varying per-board bias (body/heading
  shadowing, sigma_slow, correlation ~3 s) to mimic a directional phone.
- The app pairs each fit with the mean AR position over the same window (lag model) and solves a
  weighted 2D rigid fit (rotation + translation, scale 1).
Reports yaw error and the error of a point 4 m away after N seconds of walking.
"""
import numpy as np

rng = np.random.default_rng(7)
W, D = 3.89, 6.43
BOARDS = np.array([[0, 0], [W, 0], [W, 6.0], [0, 6.0]])
RISE = 1.0  # board height minus phone height
P1, N_EXP = -57.0, 3.5
WINDOW = 4  # seconds, one reading per second per board


def rssi_at(p):
    d = np.sqrt(((BOARDS - p) ** 2).sum(1) + RISE ** 2)
    return P1 - 10 * N_EXP * np.log10(np.maximum(d, 0.05))


def locate(rssi):
    """Grid search least squares in dB, like a robust version of locate.ts."""
    xs = np.linspace(0, W, 40)
    zs = np.linspace(0, D, 66)
    gx, gz = np.meshgrid(xs, zs)
    pts = np.stack([gx.ravel(), gz.ravel()], 1)
    d = np.sqrt(((pts[:, None, :] - BOARDS[None]) ** 2).sum(2) + RISE ** 2)
    pred = P1 - 10 * N_EXP * np.log10(d)
    err = ((pred - rssi[None]) ** 2).sum(1)
    return pts[err.argmin()]


def walk(seconds, speed=0.8, kind="L"):
    """True path in the room, 10 Hz. Starts near the door, walks into the room."""
    t = np.arange(0, seconds, 0.1)
    pts = []
    p = np.array([1.0, 0.8])
    heading = np.pi / 2  # +z
    for ti in t:
        if kind == "L" and ti > seconds * 0.55:
            heading = 0.0  # turn towards +x
        if kind == "stopgo" and 3 < ti % 8 < 5:
            pts.append(p.copy())
            continue
        step = speed * 0.1 * np.array([np.cos(heading), np.sin(heading)])
        q = p + step
        # stay in the room: bounce
        if not (0.3 < q[0] < W - 0.3):
            heading = np.pi - heading
            q = p
        if not (0.3 < q[1] < D - 0.3):
            heading = -heading
            q = p
        p = q
        pts.append(p.copy())
    return t, np.array(pts)


def rigid_fit(a, p, w):
    """Weighted 2D rigid fit p ~ R a + T. Returns theta, T."""
    w = w / w.sum()
    ca, cp = (w[:, None] * a).sum(0), (w[:, None] * p).sum(0)
    a0, p0 = a - ca, p - cp
    s = (w * (a0[:, 0] * p0[:, 1] - a0[:, 1] * p0[:, 0])).sum()
    c = (w * (a0[:, 0] * p0[:, 0] + a0[:, 1] * p0[:, 1])).sum()
    th = np.arctan2(s, c)
    R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]])
    return th, cp - R @ ca


def trial(seconds, sigma_fast=4.0, sigma_slow=5.0, kind="L", model_lag=True):
    t, path = walk(seconds, kind=kind)
    # AR frame: rotate/translate the true path by a random unknown transform (AR is accurate).
    th0 = rng.uniform(-np.pi, np.pi)
    R0 = np.array([[np.cos(th0), -np.sin(th0)], [np.sin(th0), np.cos(th0)]])
    T0 = rng.uniform(-3, 3, 2)
    ar = (path - T0) @ R0  # ar = R0^T (room - T0)
    # per-second readings with slow bias per board
    secs = int(seconds)
    slow = np.zeros((secs, 4))
    b = rng.normal(0, sigma_slow, 4)
    for s in range(secs):
        b = 0.7 * b + np.sqrt(1 - 0.49) * rng.normal(0, sigma_slow, 4)
        slow[s] = b
    reads = np.array([rssi_at(path[min(len(path) - 1, s * 10)]) for s in range(secs)]) + slow + rng.normal(0, sigma_fast, (secs, 4))
    fits, ar_pred, = [], []
    for s in range(WINDOW - 1, secs):
        med = np.median(reads[s - WINDOW + 1:s + 1], axis=0)
        fits.append(locate(med))
        lo, hi = (s - WINDOW + 1) * 10, s * 10 + 1
        ar_pred.append(ar[lo:hi].mean(0) if model_lag else ar[min(len(ar) - 1, s * 10)])
    fits, ar_pred = np.array(fits), np.array(ar_pred)
    if len(fits) < 3:
        return None
    w = np.ones(len(fits))
    th, T = rigid_fit(ar_pred, fits, w)
    # Huber-ish reweighting, 3 rounds
    for _ in range(3):
        R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]])
        res = np.linalg.norm(ar_pred @ R.T + T - fits, axis=1)
        w = 1 / np.maximum(res, 0.8)
        th, T = rigid_fit(ar_pred, fits, w)
    R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]])
    yaw_err = np.degrees(np.abs((th - th0 + np.pi) % (2 * np.pi) - np.pi))
    # a target 4 m from the walker's final position, along +z in room (clamped inside)
    target_room = np.array([W / 2, D - 1.0])
    target_ar_true = R0.T @ (target_room - T0)
    target_ar_est = R.T @ (target_room - T)
    spread = np.sqrt(((ar_pred - ar_pred.mean(0)) ** 2).sum(1).mean())
    fit_err = np.linalg.norm(fits - np.array([path[min(len(path) - 1, s * 10)] for s in range(WINDOW - 1, secs)]), axis=1).mean()
    return yaw_err, np.linalg.norm(target_ar_est - target_ar_true), spread, fit_err


def run(label, **kw):
    out = [trial(**kw) for _ in range(400)]
    out = np.array([o for o in out if o is not None])
    yaw, err, spread, fe = out.T
    print(f"{label:46s} yaw med {np.median(yaw):5.1f} p90 {np.percentile(yaw, 90):5.1f} deg | pin err med {np.median(err):4.2f} p90 {np.percentile(err, 90):4.2f} m | spread {np.median(spread):4.2f} m | raw fit err {np.median(fe):4.2f} m")


if __name__ == "__main__":
    for secs in (8, 12, 20, 30, 45):
        run(f"L walk {secs:2d}s, noise 4+5 dB, lag modelled", seconds=secs)
    for secs in (12, 30):
        run(f"L walk {secs:2d}s, noise 4+5 dB, lag ignored", seconds=secs, model_lag=False)
    for secs in (12, 30):
        run(f"L walk {secs:2d}s, quiet 3+2 dB", seconds=secs, sigma_fast=3, sigma_slow=2)
    for secs in (12, 30):
        run(f"L walk {secs:2d}s, harsh 5+8 dB", seconds=secs, sigma_fast=5, sigma_slow=8)
    for secs in (12, 30):
        run(f"stop-go {secs:2d}s, noise 4+5 dB", seconds=secs, kind="stopgo")
