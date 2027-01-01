#!/usr/bin/env python3
"""Generate Sudoku app PNG icons using PIL.

The PNG icons reproduce the sudoku.svg design: same board graphic (shadow,
gradient background, separators, digits centered in their cells with a bold
sans font), transformed by the same rotate/zoom/anchor. Keep both files in
sync — the SVG is the design source (header logo, favicon, home page).

The maskable PNG is a generator-only variant: same full-size board
composition, but the white grid surface and thin lines extend beyond the
board frame to cover the whole canvas (no background around the board)."""

from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math

SIZES = [180, 192, 512]

# --- Board transform (keep in sync with the <g transform> in sudoku.svg) ---
# The board graphic is rotated ROT_DEG degrees clockwise, zoomed ZOOM times,
# and anchored so the board point (ANCHOR_X, ANCHOR_Y) — the grid's top-left
# corner, which is the topmost point after a 45-degree clockwise rotation —
# sits at (CORNER_X, CORNER_Y) of the 512x512 reference canvas (50% from the
# left, 20% from the top). The board fills the canvas below the two 45-degree
# edges that meet at that point. Forward map in reference units (SVG:
# transform="translate(TX, TY) scale(ZOOM) rotate(ROT_DEG)", applied
# right-to-left, i.e. rotate about the origin, then scale, then translate):
#   p' = ZOOM * R(p) + T,  R = clockwise rotation by ROT_DEG
#   T = (CORNER_X, CORNER_Y) - ZOOM * R(ANCHOR_X, ANCHOR_Y)
ROT_DEG = 45.0
ZOOM = 3.0
CORNER_X = 256.0        # 50% of 512
CORNER_Y = 102.4        # 20% of 512
ANCHOR_X = 81.0         # grid's top-left corner (board left edge)
ANCHOR_Y = 81.0         # grid's top-left corner (board top edge)

_ROT = math.radians(ROT_DEG)
_COS = math.cos(_ROT)
_SIN = math.sin(_ROT)


def _rot(x, y):
    """Clockwise rotation by ROT_DEG (screen coords, y down)."""
    return (x * _COS - y * _SIN, x * _SIN + y * _COS)


_ra = _rot(ANCHOR_X, ANCHOR_Y)
TX = CORNER_X - ZOOM * _ra[0]   # 256.0
TY = CORNER_Y - ZOOM * _ra[1]   # -241.2539

# The zoom magnifies the board, so it is rendered supersampled on its own
# transparent layer and affine-mapped onto the icon.
BOARD_SS = 4

# Board geometry in 512-reference units (matches sudoku.svg).
BOARD_X = 81.0
BOARD_Y = 81.0
BOARD_SIZE = 350.0
BOARD_RADIUS = 26.0
# Digit font size in reference units: small enough that a digit sits
# comfortably inside its cell even once rotated 45 degrees (rotated bbox
# (w+h)/sqrt(2) well under the cell size).
DIGIT_FONT_SIZE = 32.0


def board_affine(size, origin=(0.0, 0.0)):
    """PIL AFFINE coefficients mapping output pixels of a size x size icon
    back to board-layer pixels. `origin` is the reference-space coordinate
    of the layer's top-left pixel (the standard layer has origin (0, 0) and
    spans 512 units; the extended maskable layer has origin
    (-GRID_EXT, -GRID_EXT))."""
    k = BOARD_SS * 512.0 / (ZOOM * size)
    # output (X, Y) -> reference p' = (X, Y) * 512 / size, then the inverse
    # transform p = R^-1((p' - T) / ZOOM) with R^-1(x, y) = (x*cos + y*sin,
    # -x*sin + y*cos), then layer coords = (p - origin) * BOARD_SS:
    #   layer_x = k*(X*cos + Y*sin) - BOARD_SS*(TX*cos + TY*sin)/ZOOM - SS*origin_x
    #   layer_y = k*(-X*sin + Y*cos) + BOARD_SS*(TX*sin - TY*cos)/ZOOM - SS*origin_y
    return (
        k * _COS, k * _SIN,
        -BOARD_SS * (TX * _COS + TY * _SIN) / ZOOM - BOARD_SS * origin[0],
        -k * _SIN, k * _COS,
        BOARD_SS * (TX * _SIN - TY * _COS) / ZOOM - BOARD_SS * origin[1],
    )


def load_bold_font(size):
    """Bold sans font matching the SVG's 'Arial, Helvetica, sans-serif'
    bold: Liberation Sans (Arial metrics) or FreeSans (Helvetica metrics)."""
    for path in (
        "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf",
        "/usr/share/fonts/gnu-free/FreeSansBold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    ):
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default()


def create_board_layer():
    """Render the board graphic (shadow, gradient background, separators,
    digits) on a transparent 512*BOARD_SS square layer, in reference units
    x BOARD_SS, reproducing the sudoku.svg design."""
    s = float(BOARD_SS)
    layer = Image.new('RGBA', (512 * BOARD_SS, 512 * BOARD_SS), (0, 0, 0, 0))

    board_x = BOARD_X * s
    board_y = BOARD_Y * s
    board_size = BOARD_SIZE * s
    board_right = board_x + board_size
    board_bottom = board_y + board_size
    corner_radius = int(BOARD_RADIUS * s)

    # Drop shadow: rounded rect offset (0, +6) under the board, #1c2029 at
    # 0.26 opacity, blurred (SVG: feGaussianBlur stdDeviation="8").
    shadow = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle(
        [board_x, board_y + 6 * s, board_right, board_bottom + 6 * s],
        radius=corner_radius,
        fill=(28, 32, 41, 66)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(8 * s))
    layer = Image.alpha_composite(layer, shadow)
    draw = ImageDraw.Draw(layer)

    # Board background: vertical gradient #ffffff -> #f0f2f6 (SVG boardBg),
    # clipped to the rounded board rect. Fill only — the border stroke is
    # drawn last, on top of the grid lines.
    bw = int(round(board_size))
    top = (255, 255, 255)
    bottom = (240, 242, 246)
    grad = Image.new('RGBA', (1, bw))
    for i in range(bw):
        t = i / max(1, bw - 1)
        grad.putpixel((0, i), tuple(
            int(round(top[c] + (bottom[c] - top[c]) * t)) for c in range(3)
        ) + (255,))
    grad = grad.resize((bw, bw))
    mask = Image.new('L', (bw, bw), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle([0, 0, bw - 1, bw - 1], radius=corner_radius, fill=255)
    layer.paste(grad, (int(round(board_x)), int(round(board_y))), mask)

    # Cell size
    cell = board_size / 9.0

    # Thin cell separators (gray, drawn first so the dark lines and the
    # border cover them).
    thin_color = (192, 196, 204, 255)  # #c0c4cc
    thin_width = max(1, int(1.5 * s))
    for i in range(1, 9):
        if i % 3 == 0:
            continue  # Skip thick lines, drawn separately
        # Vertical
        x = board_x + i * cell
        draw.line([(x, board_y), (x, board_bottom)], fill=thin_color, width=thin_width)
        # Horizontal
        y = board_y + i * cell
        draw.line([(board_x, y), (board_right, y)], fill=thin_color, width=thin_width)

    # Thick 3x3 box separators (dark, on top of the thin gray ones).
    thick_color = (44, 49, 60, 255)  # #2c313c
    thick_width = max(1, int(5 * s))
    for i in [3, 6]:
        # Vertical
        x = board_x + i * cell
        draw.line([(x, board_y), (x, board_bottom)], fill=thick_color, width=thick_width)
        # Horizontal
        y = board_y + i * cell
        draw.line([(board_x, y), (board_right, y)], fill=thick_color, width=thick_width)

    # Board border stroke (#2c313c, 6 units, centered on the board path as
    # in the SVG), drawn on top of the grid lines. Built as a ring mask
    # (outer rounded rect minus inner rounded rect) so the stroke stays
    # continuous around the corners — PIL's rounded_rectangle outline
    # leaves a seam at the arc/edge junctions at this width.
    w = 6.0 * s
    ring = Image.new('L', layer.size, 0)
    rd = ImageDraw.Draw(ring)
    rd.rounded_rectangle(
        [board_x - w / 2, board_y - w / 2, board_right + w / 2, board_bottom + w / 2],
        radius=corner_radius + w / 2, fill=255)
    rd.rounded_rectangle(
        [board_x + w / 2, board_y + w / 2, board_right - w / 2, board_bottom - w / 2],
        radius=max(0.0, corner_radius - w / 2), fill=0)
    layer.paste((44, 49, 60, 255), (0, 0), ring)

    # Digits centered inside their cells (cell centers in reference units) —
    # keep in sync with sudoku.svg. Six digits sit in the cells visible in
    # the icon crop, the rest fully outside it (no half-cut numbers).
    # (x, y, digit, color)
    dark = (26, 29, 36, 255)    # #1a1d24 - given digits
    blue = (46, 109, 164, 255)   # #2e6da4 - player digits
    digits = [
        (100.44, 100.44, '5', dark),   # cell (0,0) — visible
        (139.33, 100.44, '4', blue),   # cell (1,0) — visible
        (100.44, 139.33, '9', dark),   # cell (0,1) — visible
        (139.33, 139.33, '6', blue),   # cell (1,1) — visible
        (178.22, 139.33, '7', dark),   # cell (2,1) — visible
        (139.33, 178.22, '2', blue),   # cell (1,2) — visible
        (294.89, 100.44, '3', dark),   # cell (5,0)
        (372.67, 139.33, '6', dark),   # cell (7,1)
        (333.78, 178.22, '8', blue),   # cell (6,2)
        (256.00, 256.00, '1', dark),   # cell (4,4)
        (178.22, 294.89, '8', dark),   # cell (2,5)
        (100.44, 333.78, '3', blue),   # cell (0,6)
        (294.89, 333.78, '4', dark),   # cell (5,6)
        (411.56, 217.11, '5', blue),   # cell (8,3)
        (372.67, 372.67, '2', dark),   # cell (7,7)
    ]

    font = load_bold_font(int(DIGIT_FONT_SIZE * s))
    for x, y, digit, color in digits:
        cx = x * s
        cy = y * s
        # Center the glyph's ink box on (cx, cy), like the SVG's
        # text-anchor="middle" dominant-baseline="central".
        bbox = draw.textbbox((0, 0), digit, font=font)
        text_width = bbox[2] - bbox[0]
        text_height = bbox[3] - bbox[1]
        tx = cx - text_width / 2 - bbox[0]
        ty = cy - text_height / 2 - bbox[1]
        draw.text((tx, ty), digit, fill=color, font=font)

    return layer


# Rendered once: the layer is in reference units, the affine maps it to
# every output size.
BOARD_LAYER = create_board_layer()

# Maskable variant: the white board surface and the thin grid lines continue
# past the board's edges to cover the whole canvas, so no background shows
# around the board. The layer's origin is (-GRID_EXT, -GRID_EXT) in reference
# units; the standard board layer is composited on top at (GRID_EXT, GRID_EXT).
GRID_EXT = 32


def create_extended_grid_layer():
    """White surface + thin grid lines covering reference range
    [-GRID_EXT, 512+GRID_EXT] (layer origin at (-GRID_EXT, -GRID_EXT)).
    The board's vertical gradient is clamped outside its y range, and the
    thin line pattern continues past the board edges with the same spacing."""
    ss = BOARD_SS
    units = 512 + 2 * GRID_EXT
    layer = Image.new('RGBA', (units * ss, units * ss), (0, 0, 0, 0))

    # Vertical gradient white -> #f0f2f6 over the board's y range, clamped.
    top = (255, 255, 255)
    bottom = (240, 242, 246)
    grad = Image.new('RGBA', (1, units * ss))
    for j in range(units * ss):
        y = j / ss - GRID_EXT
        t = min(1.0, max(0.0, (y - BOARD_Y) / BOARD_SIZE))
        grad.putpixel((0, j), tuple(
            int(round(top[c] + (bottom[c] - top[c]) * t)) for c in range(3)
        ) + (255,))
    layer.paste(grad.resize((units * ss, units * ss)), (0, 0))

    # Thin grid lines continuing the board's pattern in both directions.
    draw = ImageDraw.Draw(layer)
    cell = BOARD_SIZE / 9.0
    thin_color = (192, 196, 204, 255)  # #c0c4cc
    thin_width = max(1, int(1.5 * ss))

    def P(x, y):
        return ((x + GRID_EXT) * ss, (y + GRID_EXT) * ss)

    lo, hi = -GRID_EXT, 512 + GRID_EXT
    i = math.floor((lo - BOARD_X) / cell)
    while BOARD_X + i * cell <= hi:
        x = BOARD_X + i * cell
        draw.line([P(x, lo), P(x, hi)], fill=thin_color, width=thin_width)
        i += 1
    i = math.floor((lo - BOARD_Y) / cell)
    while BOARD_Y + i * cell <= hi:
        y = BOARD_Y + i * cell
        draw.line([P(lo, y), P(hi, y)], fill=thin_color, width=thin_width)
        i += 1
    return layer


EXTENDED_LAYER = create_extended_grid_layer()
MASKABLE_LAYER = EXTENDED_LAYER.copy()
MASKABLE_LAYER.paste(BOARD_LAYER, (GRID_EXT * BOARD_SS, GRID_EXT * BOARD_SS), BOARD_LAYER)


def background_gradient(size, res=64):
    """Diagonal background gradient of the SVG #bg linearGradient
    (x1=0 y1=0 x2=1 y2=1), in the app's main blue (#2e6da4, the light-theme
    entered-number color) and its kamaieu tints/shades:
    #82a7c8 -> #588ab6 at 45% -> #2e6da4. Rendered small and upscaled — the
    gradient is smooth, so this is near-exact."""
    stops = [(0.0, (130, 167, 200)), (0.45, (88, 138, 182)), (1.0, (46, 109, 164))]
    small = Image.new('RGBA', (res, res))
    px = small.load()
    for j in range(res):
        for i in range(res):
            # gradient parameter t = (x + y) / (2 * 512) in reference units
            t = ((i + 0.5) + (j + 0.5)) / (2.0 * res)
            for k in range(len(stops) - 1):
                t0, c0 = stops[k]
                t1, c1 = stops[k + 1]
                if t <= t1 or k == len(stops) - 2:
                    f = min(1.0, max(0.0, (t - t0) / (t1 - t0)))
                    px[i, j] = tuple(
                        int(round(c0[c] + (c1[c] - c0[c]) * f)) for c in range(3)
                    ) + (255,)
                    break
    return small.resize((size, size), Image.BICUBIC)


def radial_blob(size, cx, cy, r, color, max_alpha, res=64):
    """Soft radial blob like the SVG radialGradients: constant color, alpha
    falling linearly from max_alpha at the center to 0 at radius r.
    (cx, cy, r in 512-reference units.)"""
    small = Image.new('RGBA', (res, res), (0, 0, 0, 0))
    px = small.load()
    for j in range(res):
        for i in range(res):
            x = (i + 0.5) * 512.0 / res
            y = (j + 0.5) * 512.0 / res
            d = math.hypot(x - cx, y - cy)
            a = max_alpha * max(0.0, 1.0 - d / r)
            if a > 0:
                px[i, j] = color + (int(round(a * 255)),)
    return small.resize((size, size), Image.BICUBIC)


def create_background(size):
    """Icon background: diagonal gradient in the app's main blue plus a
    kamaieu of soft radial blobs (tints and shades of #2e6da4), as in
    sudoku.svg."""
    img = background_gradient(size)
    img = Image.alpha_composite(img, radial_blob(size, 130, 90, 230, (213, 226, 237), 0.45))
    img = Image.alpha_composite(img, radial_blob(size, 400, 40, 180, (171, 197, 219), 0.5))
    img = Image.alpha_composite(img, radial_blob(size, 480, 220, 200, (37, 87, 131), 0.25))
    img = Image.alpha_composite(img, radial_blob(size, 40, 260, 180, (88, 138, 182), 0.45))
    return img


def create_sudoku_icon(size):
    """Create a Sudoku-themed icon at the given size."""
    img = create_background(size)

    # Board graphic, rotated/zoomed/anchored per the board transform
    board = BOARD_LAYER.transform(
        (size, size), Image.AFFINE, board_affine(size),
        resample=Image.BICUBIC, fillcolor=(0, 0, 0, 0))
    img = Image.alpha_composite(img, board)

    return img

def create_maskable_icon(size):
    """Maskable variant: the same full-size board composition as the regular
    icon (same board size, corner apex at 50% left / 20% top, frame, shadow
    and digits), with the white grid surface and thin lines extended beyond
    the board frame to cover the whole canvas — no background shows around
    the board, so launcher masks only ever crop continuous grid. All six
    digits and the corner apex lie inside the maskable safe circle (farthest
    digit center at r~194 px at 512, safe radius 204.8)."""
    return MASKABLE_LAYER.transform(
        (size, size), Image.AFFINE,
        board_affine(size, origin=(-GRID_EXT, -GRID_EXT)),
        resample=Image.BICUBIC, fillcolor=(255, 255, 255, 255))

# Generate all icons
for size in SIZES:
    icon = create_sudoku_icon(size)
    icon.save(f'icon-{size}.png', 'PNG')
    print(f'Generated icon-{size}.png')

# Maskable icon
maskable = create_maskable_icon(512)
maskable.save('icon-maskable-512.png', 'PNG')
print('Generated icon-maskable-512.png')

print('All icons generated successfully!')
