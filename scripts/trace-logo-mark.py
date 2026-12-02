"""Trace a logo's mark into the colored pieces the 'assemble' hero animates.

    pip install opencv-python-headless numpy pillow
    python3 -I scripts/trace-logo-mark.py LOGO_IMAGE MARK_BOX COLORS [--out logo.json]

LOGO_IMAGE  the organization's full logo (PNG/WebP with transparency, or on white)
MARK_BOX    x0,y0,x1,y1 of the mark (the symbol, not the wordmark), in image pixels
COLORS      how many brand colors the mark is made of (e.g. 4)

Prints a `brand.logo` object (lib/brand/types.ts): url placeholder, size and
`pieces` in image coordinates. Each piece is classified as 'piece' (large,
assembles), 'flag' (a small shape at the top of the mark: rises last) or
'detail' (tiny: ®, ™ — fades in). Check the kinds and the order before use;
pieces assemble in left-to-right order of their centroids.
"""
import argparse, json
import numpy as np, cv2
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('image'); ap.add_argument('box'); ap.add_argument('colors', type=int)
ap.add_argument('--out'); ap.add_argument('--url', default='/brands/CHANGE-ME/logo.webp')
a = ap.parse_args()

S = 8  # supersample before tracing, for smooth edges
x0, y0, x1, y1 = [int(v) for v in a.box.split(',')]
im = Image.open(a.image).convert('RGBA')
W, H = im.size
flat = Image.new('RGBA', im.size, (255, 255, 255, 255)); flat.alpha_composite(im)
src = np.asarray(im).astype(np.int32)
big = np.asarray(im.resize((W * S, H * S), Image.LANCZOS)).astype(np.float32)
rgb, alpha = big[..., :3], big[..., 3]

reg = src[y0:y1, x0:x1].reshape(-1, 4)
reg = reg[reg[:, 3] > 220]
sat = reg[(reg[:, :3].max(1) - reg[:, :3].min(1)) > 60][:, :3].astype(np.float32)
_, _, centers = cv2.kmeans(sat, a.colors, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 0.5), 6, cv2.KMEANS_PP_CENTERS)
centers = centers.astype(int)
dist = np.stack([np.linalg.norm(rgb - c, axis=-1) for c in centers], axis=-1)
nearest, near_d = dist.argmin(-1), dist.min(-1)
ok = (alpha > 128) & (near_d < 110)

found = []
for k, c in enumerate(centers):
    m = ((nearest == k) & ok).astype(np.uint8) * 255
    mask = np.zeros_like(m)
    mask[y0 * S:y1 * S, x0 * S:x1 * S] = m[y0 * S:y1 * S, x0 * S:x1 * S]
    mask = cv2.threshold(cv2.GaussianBlur(mask, (5, 5), 0), 127, 255, cv2.THRESH_BINARY)[1]
    cnts, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if hier is None:
        continue
    hier = hier[0]
    for i, cnt in enumerate(cnts):
        if hier[i][3] != -1:
            continue
        area = cv2.contourArea(cnt) / (S * S)
        if area < 25:
            continue
        parts, j = [cnt], hier[i][2]
        while j != -1:
            if cv2.contourArea(cnts[j]) / (S * S) > 4:
                parts.append(cnts[j])
            j = hier[j][0]
        d = ''.join('M' + 'L'.join(f'{px:.2f} {py:.2f}' for px, py in cv2.approxPolyDP(p, 1.6, True).reshape(-1, 2) / S) + 'Z' for p in parts)
        M = cv2.moments(cnt)
        bx, by, bw, bh = cv2.boundingRect(cnt)
        found.append({'d': d, 'color': '#%02X%02X%02X' % tuple(c), 'cx': round(M['m10'] / M['m00'] / S, 2), 'cy': round(M['m01'] / M['m00'] / S, 2),
                      'area': area, 'top': by / S})

biggest = max(f['area'] for f in found)
for f in found:
    f['kind'] = 'detail' if f['area'] < 0.12 * biggest and f['top'] > y0 + 0.05 * (y1 - y0) else 'flag' if f['area'] < 0.2 * biggest else 'piece'
pieces = sorted((f for f in found if f['kind'] == 'piece'), key=lambda f: f['cx']) + [f for f in found if f['kind'] != 'piece']
out = {'url': a.url, 'width': W, 'height': H, 'wordmarkFromX': x1,
       'pieces': [{k: f[k] for k in ('d', 'color', 'cx', 'cy', 'kind')} for f in pieces]}
text = json.dumps(out, indent=1)
if a.out:
    open(a.out, 'w').write(text)
print(text if not a.out else f"wrote {a.out}: {[(p['kind'], p['color']) for p in out['pieces']]}")
