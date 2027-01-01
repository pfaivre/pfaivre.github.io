#!/usr/bin/env python3
"""Generate Sudoku app PNG icons using PIL.

The PNG icons reproduce the sudoku.svg design: same board graphic (shadow,
gradient background, separators, digits at the same positions with a bold
sans font), transformed by the same rotate/zoom/anchor. Keep both files in
sync — the SVG is the design source (header logo, favicon, home page)."""

from PIL import Image, ImageDraw, ImageFont, ImageFilter
import math

SIZES = [180, 192, 512]

# --- Board transform (keep in sync with the <g transform> in sudoku.svg) ---
# The board graphic is rotated 90 degrees clockwise, zoomed ZOOM times, and
# positioned so the rotated grid's top-left corner sits at (CORNER_X,
# CORNER_Y) of the 512x512 reference canvas — 50% from the left, 25% from
# the top. The original bottom-left board corner lands on that point and
# the grid extends right and down off-canvas. Forward map in reference
# units (SVG: transform="translate(TX, TY) scale(ZOOM) rotate(90)", applied
# right-to-left, i.e. rotate about the origin, then scale, then translate):
#   x' = TX - ZOOM * y
#   y' = ZOOM * x + TY
ZOOM = 3.5
CORNER_X = 256.0        # 50% of 512
CORNER_Y = 128.0        # 25% of 512
BOARD_CORNER_X = 81.0   # original board left edge
BOARD_CORNER_Y = 431.0  # original board bottom edge
TX = CORNER_X + ZOOM * BOARD_CORNER_Y   # 1764.5
TY = CORNER_Y - ZOOM * BOARD_CORNER_X   # -155.5

# The zoom magnifies the board, so it is rendered supersampled on its own
# transparent layer and affine-mapped onto the icon.
BOARD_SS = 4

# Board geometry in 512-reference units (matches sudoku.svg).
BOARD_X = 81.0
BOARD_Y = 81.0
BOARD_SIZE = 350.0
BOARD_RADIUS = 26.0


def board_affine(size):
    """PIL AFFINE coefficients mapping output pixels of a size x size icon
    back to board-layer pixels (the layer is 512*BOARD_SS square)."""
    k = BOARD_SS * 512.0 / (ZOOM * size)
    # output (X, Y) -> reference (x', y') = (X, Y) * 512 / size, then the
    # inverse transform x = (y' - TY) / ZOOM, y = (TX - x') / ZOOM, then
    # layer coords = reference * BOARD_SS:
    #   layer_x = k * Y - BOARD_SS * TY / ZOOM
    #   layer_y = -k * X + BOARD_SS * TX / ZOOM
    return (0, k, -BOARD_SS * TY / ZOOM, -k, 0, BOARD_SS * TX / ZOOM)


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

    # Drop shadow: rounded rect offset (0, +4) under the board, #1c2029 at
    # 0.18 opacity, blurred (SVG: feGaussianBlur stdDeviation="6").
    shadow = Image.new('RGBA', layer.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle(
        [board_x, board_y + 4 * s, board_right, board_bottom + 4 * s],
        radius=corner_radius,
        fill=(28, 32, 41, 46)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(6 * s))
    layer = Image.alpha_composite(layer, shadow)
    draw = ImageDraw.Draw(layer)

    # Board background: vertical gradient #ffffff -> #f0f2f6 (SVG boardBg),
    # clipped to the rounded board rect.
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

    # Board border stroke (#2c313c, 6 units wide).
    draw.rounded_rectangle(
        [board_x, board_y, board_right, board_bottom],
        radius=corner_radius,
        outline=(44, 49, 60, 255),
        width=max(1, int(6 * s))
    )

    # Cell size
    cell = board_size / 9.0

    # Thin cell separators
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

    # Thick 3x3 box separators
    thick_color = (44, 49, 60, 255)  # #2c313c
    thick_width = max(1, int(5 * s))
    for i in [3, 6]:
        # Vertical
        x = board_x + i * cell
        draw.line([(x, board_y), (x, board_bottom)], fill=thick_color, width=thick_width)
        # Horizontal
        y = board_y + i * cell
        draw.line([(board_x, y), (board_right, y)], fill=thick_color, width=thick_width)

    # Digits at the exact positions of the SVG design (centered on grid
    # intersections, text-anchor="middle" dominant-baseline="central").
    # (x, y, digit, color) in 512-reference units — keep in sync with
    # sudoku.svg.
    dark = (26, 29, 36, 255)    # #1a1d24 - given digits
    blue = (46, 109, 164, 255)   # #2e6da4 - player digits
    digits = [
        (158.89, 120.11, '5', dark),
        (275.22, 120.11, '3', dark),
        (391.67, 158.89, '7', dark),
        (120.11, 197.67, '6', dark),
        (236.44, 236.44, '9', dark),
        (352.89, 275.22, '1', dark),
        (158.89, 314.33, '8', dark),
        (275.22, 352.89, '4', dark),
        (391.67, 391.67, '2', dark),
        (236.44, 120.11, '4', blue),
        (158.89, 236.44, '2', blue),
        (352.89, 197.67, '8', blue),
        (120.11, 352.89, '3', blue),
        (275.22, 275.22, '6', blue),
        (391.67, 236.44, '5', blue),
    ]

    font = load_bold_font(int(52 * s))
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


def background_gradient(size, res=64):
    """Diagonal background gradient of the SVG #bg linearGradient
    (x1=0 y1=0 x2=1 y2=1): #f7fafd -> #eaeff7 at 55% -> #dbe4f1. Rendered
    small and upscaled — the gradient is smooth, so this is near-exact."""
    stops = [(0.0, (247, 250, 253)), (0.55, (234, 239, 247)), (1.0, (219, 228, 241))]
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
    """Icon background: diagonal gradient plus the two soft radial blobs
    (blue top-left, gold bottom-right), as in sudoku.svg."""
    img = background_gradient(size)
    img = Image.alpha_composite(img, radial_blob(size, 44, 48, 160, (46, 109, 164), 0.14))
    img = Image.alpha_composite(img, radial_blob(size, 468, 464, 160, (214, 137, 16), 0.12))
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
    """Create a maskable icon: full-bleed background with the board graphic
    scaled to the 80% safe zone, centered (the board corner lands at 50%
    left, 30% top of the full canvas, inside the safe circle)."""
    inner_size = int(size * 0.8)
    img = create_background(size)
    board = BOARD_LAYER.transform(
        (inner_size, inner_size), Image.AFFINE, board_affine(inner_size),
        resample=Image.BICUBIC, fillcolor=(0, 0, 0, 0))
    offset = (size - inner_size) // 2
    img.paste(board, (offset, offset), board)
    return img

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
