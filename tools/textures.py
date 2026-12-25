"""Draws every texture in the game. Run once; the results live in public/tex."""
import math, sys, numpy as np, cv2, cairocffi as cairo
OUT = 'public/tex/'
rng = np.random.default_rng(7)

def noise(h, w, cy, cx, seed=None):
    """smooth noise with cy by cx cells, tiling at the edges, range 0..1"""
    r = np.random.default_rng(seed) if seed is not None else rng
    g = r.random((cy, cx)).astype(np.float32)
    g = np.pad(g, 2, mode='wrap')
    sy, sx = h / cy, w / cx
    m = np.float32([[sx, 0, sx * .5 - .5 - 2 * sx], [0, sy, sy * .5 - .5 - 2 * sy]])
    big = cv2.warpAffine(g, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)
    return big

def fbm(h, w, cy, cx, octaves=4, gain=.5):
    out, amp, tot = np.zeros((h, w), np.float32), 1., 0.
    for i in range(octaves):
        out += amp * noise(h, w, min(h, cy * 2 ** i), min(w, cx * 2 ** i)); tot += amp; amp *= gain
    return out / tot

def norm(a, lo=1, hi=99):
    p, q = np.percentile(a[::7, ::7], [lo, hi]); return np.clip((a - p) / (q - p), 0, 1)

def streak(h, w, across, along):
    n = rng.random((h, w)).astype(np.float32)
    n = cv2.GaussianBlur(np.pad(n, ((along * 3, along * 3), (0, 0)), mode='wrap'), (0, 0), sigmaX=across, sigmaY=along)
    return norm(n[along * 3:-along * 3])

def save(name, img, q=88):
    cv2.imwrite(OUT + name, np.clip(img, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, q])

def ramp(v, stops):
    v = np.clip(v, 0, 1); xs = [s[0] for s in stops]
    return np.dstack([np.interp(v, xs, [s[1][2 - c] for s in stops]) for c in range(3)]).astype(np.float32)

def veneer(n=2048):
    """rotary-cut birch face: broad flame figure, fine fibre, short pores. Grain runs top to bottom."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    bend = noise(n, n, 1, 3) * .75 + noise(n, n, 2, 5) * .25
    height = 3.4 * bend + 4.6 * x + .10 * fbm(n, n, 5, 60, 2) + .05 * streak(n, n, 3, 60)
    f = np.mod(height * 2.3, 1.)
    ring = np.where(f < .86, (f / .86) ** 2.4, 1 - (f - .86) / .14)
    ring = cv2.GaussianBlur(ring.astype(np.float32), (0, 0), 2.2)
    strength = .30 + .70 * fbm(n, n, 3, 4, 2)
    fibre = .55 * streak(n, n, .7, 70) + .45 * streak(n, n, 1.8, 180)
    pore = np.clip((streak(n, n, .55, 9) - .80) / .2, 0, 1)
    blotch = fbm(n, n, 3, 5, 3)
    return norm(.60 - .26 * (ring - .3) * strength + .24 * (fibre - .5) + .24 * (blotch - .5) - .20 * pore, .3, 99.7)

def rosewood(h=512, w=2048):
    """dark striped timber, grain runs left to right"""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32) / h
    height = 7 * y + 2.2 * fbm(h, w, 3, 3, 3) + .5 * fbm(h, w, 14, 6, 2)
    f = np.mod(height * 1.7, 1.); ring = np.where(f < .7, f / .7, 1 - (f - .7) / .3).astype(np.float32)
    ring = cv2.GaussianBlur(ring, (0, 0), 1.2)
    fib = cv2.rotate(streak(w, h, .8, 90), cv2.ROTATE_90_CLOCKWISE); pore = np.clip((cv2.rotate(streak(w, h, .6, 14), cv2.ROTATE_90_CLOCKWISE) - .78) / .22, 0, 1)
    dark = np.clip((fbm(h, w, 9, 3, 3) - .52) * 5, 0, 1)
    v = norm(.55 - .42 * ring * (.5 + .5 * fbm(h, w, 3, 3, 2)) + .22 * (fib - .5) - .3 * dark - .28 * pore, .5, 99.5)
    return ramp(v, [(0, (22, 9, 8)), (.35, (62, 25, 19)), (.7, (112, 50, 33)), (1, (158, 82, 52))])

INK, RED, GOLD = 0, 1, 2
def board_print(n=2048):
    S = n / 74.
    surf = [cairo.ImageSurface(cairo.FORMAT_A8, n, n) for _ in range(3)]
    ctx = [cairo.Context(s) for s in surf]
    for c in ctx: c.scale(S, -S); c.translate(37, -37); c.set_source_rgba(0, 0, 0, 1); c.set_line_cap(cairo.LINE_CAP_ROUND)
    def disc(k, x, y, r): ctx[k].new_path(); ctx[k].arc(x, y, r, 0, 7); ctx[k].fill()
    def ring(k, x, y, r, w): ctx[k].new_path(); ctx[k].set_line_width(w); ctx[k].arc(x, y, r, 0, 7); ctx[k].stroke()
    def line(k, x0, y0, x1, y1, w): ctx[k].new_path(); ctx[k].set_line_width(w); ctx[k].move_to(x0, y0); ctx[k].line_to(x1, y1); ctx[k].stroke()
    def petal(k, a, r0, r1, w, fill=True, lw=.16, x=0, y=0):
        c = ctx[k]; c.save(); c.translate(x, y); c.rotate(a); c.new_path(); c.move_to(r0, 0)
        m = (r0 + r1) / 2; c.curve_to(r0 + (m - r0) * .35, w, m + (r1 - m) * .15, w * 1.12, r1, 0); c.curve_to(m + (r1 - m) * .15, -w * 1.12, r0 + (m - r0) * .35, -w, r0, 0)
        if fill: c.fill()
        else: c.set_line_width(lw); c.stroke()
        c.restore()
    # base lines on all four sides
    for q in range(4):
        for c in ctx: c.save(); c.rotate(q * math.pi / 2)
        b, X = -25.2, 20.4
        line(INK, -X, b - 2.25, X, b - 2.25, .42); line(INK, -X, b + 2.25, X, b + 2.25, .2)
        for sx in (-1, 1):
            ring(INK, sx * X, b, 2.25, .3); disc(RED, sx * X, b, 1.72)
        for c in ctx: c.restore()
    # arrows to the pockets
    for q in range(4):
        for c in ctx: c.save(); c.rotate(q * math.pi / 2 + math.pi / 4)
        line(INK, 17.5, 0, 38.2, 0, .24)
        c = ctx[INK]; c.new_path(); c.move_to(40.2, 0); c.line_to(37.4, .85); c.line_to(38.0, 0); c.line_to(37.4, -.85); c.close_path(); c.fill()
        c.set_line_width(.24); c.new_path(); c.arc(17.5, 0, 3.1, math.radians(38), math.radians(322)); c.stroke()
        for s in (-1, 1):
            a = math.radians(38) * s; px, py = 17.5 + 3.1 * math.cos(a), 3.1 * math.sin(a); disc(INK, px, py, .42)
        petal(RED, math.pi, .5, 2.2, .55, x=17.5); petal(RED, math.pi * .5, .5, 1.9, .5, x=17.5); petal(RED, -math.pi * .5, .5, 1.9, .5, x=17.5); disc(INK, 17.5, 0, .38)
        for c in ctx: c.restore()
    # the lotus in the middle, drawn the way alpona is painted on a floor
    ring(INK, 0, 0, 9.4, .42); ring(INK, 0, 0, 8.75, .16); ring(INK, 0, 0, 2.15, .28); disc(RED, 0, 0, 1.6)
    for i in range(8):
        a = i * math.pi / 4
        petal(RED, a + math.pi / 8, 3.2, 8.2, 1.28); petal(GOLD, a + math.pi / 8, 3.9, 7.0, .46)
        petal(INK, a, 2.6, 6.9, 1.02, False, .26); petal(GOLD, a, 3.3, 6.1, .5)
        disc(INK, 7.72 * math.cos(a), 7.72 * math.sin(a), .34)
    for i in range(48):
        a = i * math.pi / 24; disc(INK, 10.15 * math.cos(a), 10.15 * math.sin(a), .17 if i % 2 else .27)
    arr = [np.frombuffer(s.get_data(), np.uint8).reshape(n, s.get_stride())[:, :n].astype(np.float32) / 255 for s in surf]
    wear = 1 - .55 * np.clip((fbm(n, n, 40, 40, 4) - .56) * 5, 0, 1) - .25 * np.clip((streak(n, n, .8, 30) - .75) * 4, 0, 1)
    arr[INK] *= wear; arr[RED] *= wear * .97; arr[GOLD] *= wear
    return np.dstack([arr[GOLD], arr[RED], arr[INK]]) * 255   # BGR on disk = ink, red, gold as r, g, b

def cracks(n, cells, width):
    pts = rng.random((cells, 2)) * n; ys, xs = np.mgrid[0:n:2, 0:n:2]; d1 = np.full(xs.shape, 1e9, np.float32); d2 = d1.copy()
    for px, py in pts:
        dx = np.abs(xs - px); dx = np.minimum(dx, n - dx); dy = np.abs(ys - py); dy = np.minimum(dy, n - dy); d = np.sqrt(dx * dx + dy * dy).astype(np.float32)
        d2 = np.where(d < d1, d1, np.minimum(d2, d)); d1 = np.minimum(d1, d)
    e = np.clip(1 - (d2 - d1) / width, 0, 1); return cv2.resize(e, (n, n), interpolation=cv2.INTER_LINEAR)

def floors(n=1024):
    g = lambda: norm(cv2.GaussianBlur(rng.random((n, n)).astype(np.float32), (0, 0), .8))
    # tea stall: old bench planks
    v = np.zeros((n, n), np.float32); w = n // 4
    for i in range(4):
        r = cv2.cvtColor(np.clip(rosewood(w, n), 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
        v[i * w:(i + 1) * w] = norm(r) * .7 + .12 * rng.random(); v[i * w:i * w + 5] *= .15; v[i * w + 5:i * w + 9] *= .6
    save('floor_stall.webp', ramp(v, [(0, (20, 13, 9)), (.5, (86, 56, 35)), (1, (150, 108, 70))]), 80)
    # club: polished red oxide with a black border grid
    v = .55 + .35 * (fbm(n, n, 5, 5, 5) - .5) + .08 * (g() - .5); col = ramp(v, [(0, (58, 8, 6)), (.5, (126, 24, 17)), (1, (170, 48, 32))])
    b = np.zeros((n, n), np.float32); m = n // 2
    for a in (0, m): cv2.rectangle(b, (a - 26, 0), (a + 26, n), 1., -1); cv2.rectangle(b, (0, a - 26), (n, a + 26), 1., -1)
    cv2.rectangle(b, (n - 26, 0), (n, n), 1., -1); cv2.rectangle(b, (0, n - 26), (n, n), 1., -1)
    b = cv2.GaussianBlur(b, (0, 0), 1.3)[..., None]; col = col * (1 - b) + np.float32([16, 17, 20]) * b * (.8 + .6 * v[..., None]); cr = cracks(n, 20, 1.4)[..., None] * .22
    save('floor_club.webp', col * (1 - cr), 82)
    # roof: weathered cement, moss in the joints
    v = .5 + .5 * (fbm(n, n, 4, 4, 6) - .5) + .12 * (g() - .5); col = ramp(v, [(0, (30, 36, 46)), (.5, (86, 94, 106)), (1, (140, 146, 154))])
    j = np.zeros((n, n), np.float32)
    for a in range(0, n + 1, n // 2): cv2.line(j, (a, 0), (a, n), 1., 9); cv2.line(j, (0, a), (n, a), 1., 9)
    j = cv2.GaussianBlur(j, (0, 0), 2.); moss = np.clip(cv2.GaussianBlur(j, (0, 0), 22) * 3 * fbm(n, n, 24, 24, 3) - .12, 0, 1)[..., None]
    col = col * (1 - .75 * j[..., None]); col = col * (1 - moss * .8) + np.float32([38, 74, 44]) * moss * .8; cr = cracks(n, 14, 2.)[..., None] * .4
    save('floor_roof.webp', col * (1 - cr), 80)
    # hall: black and white marble with thin gold joints
    warp = 3 * fbm(n, n, 3, 3, 5); vein = np.abs(np.sin((np.mgrid[0:n, 0:n][1] / n * 4 + warp * 3.2) * math.pi)); vein = np.clip(1 - vein * 9, 0, 1) * fbm(n, n, 6, 6, 3)
    vein = cv2.GaussianBlur(vein.astype(np.float32), (0, 0), 1.); base = fbm(n, n, 4, 4, 4)
    white = ramp(.6 + .4 * base - .9 * vein, [(0, (96, 92, 96)), (.6, (196, 190, 184)), (1, (232, 226, 216))]); black = ramp(.25 * base + .9 * vein, [(0, (10, 10, 13)), (.4, (30, 29, 34)), (1, (150, 138, 120))])
    yy, xx = np.mgrid[0:n, 0:n]; chk = (((xx // (n // 2)) + (yy // (n // 2))) % 2)[..., None]; col = np.where(chk == 0, white, black)
    j = np.zeros((n, n), np.float32)
    for a in range(0, n + 1, n // 2): cv2.line(j, (a, 0), (a, n), 1., 5); cv2.line(j, (0, a), (n, a), 1., 5)
    j = cv2.GaussianBlur(j, (0, 0), .8)[..., None]; save('floor_hall.webp', col * (1 - j) + np.float32([72, 138, 184]) * j, 84)

if __name__ == '__main__':
    save('wood.webp', veneer() * 255, 86); save('frame.webp', rosewood(), 86)
    cv2.imwrite(OUT + 'print.webp', np.clip(board_print(), 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 101])
    floors()
    p = norm(.6 * fbm(512, 512, 5, 5, 5) + .4 * fbm(512, 512, 40, 40, 2)); save('powder.webp', p * 255, 80)
