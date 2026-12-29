#!/usr/bin/env python3
"""Generate Sudoku app PNG icons using PIL."""

from PIL import Image, ImageDraw, ImageFont
import math

SIZES = [180, 192, 512]

def create_sudoku_icon(size):
    """Create a Sudoku-themed icon at the given size."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Scale factor based on 512x512 reference
    s = size / 512.0

    # Background gradient (approximated with solid + overlay)
    # Light blue-ish background
    bg_color = (234, 239, 247, 255)  # #eaeff7
    draw.rectangle([0, 0, size, size], fill=bg_color)

    # Subtle radial blobs (approximated with ellipses)
    # Blue blob top-left
    blob = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    blob_draw = ImageDraw.Draw(blob)
    blob_draw.ellipse(
        [-100*s, -100*s, 200*s, 200*s],
        fill=(46, 109, 164, 30)  # #2e6da4 with low alpha
    )
    img = Image.alpha_composite(img, blob)
    draw = ImageDraw.Draw(img)

    # Gold blob bottom-right
    blob2 = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    blob2_draw = ImageDraw.Draw(blob2)
    blob2_draw.ellipse(
        [312*s, 312*s, 612*s, 612*s],
        fill=(214, 137, 16, 25)  # #d68910 with low alpha
    )
    img = Image.alpha_composite(img, blob2)
    draw = ImageDraw.Draw(img)

    # Board dimensions
    board_x = 81 * s
    board_y = 81 * s
    board_size = 350 * s
    board_right = board_x + board_size
    board_bottom = board_y + board_size
    corner_radius = int(26 * s)

    # Drop shadow (simplified - offset dark rectangle)
    shadow_offset = 4 * s
    draw.rounded_rectangle(
        [board_x + shadow_offset, board_y + shadow_offset,
         board_right + shadow_offset, board_bottom + shadow_offset],
        radius=corner_radius,
        fill=(28, 32, 41, 40)
    )

    # Board background (white)
    draw.rounded_rectangle(
        [board_x, board_y, board_right, board_bottom],
        radius=corner_radius,
        fill=(255, 255, 255, 255),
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

    # Digits
    # Try to load a font, fall back to default
    font_size = int(52 * s)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", font_size)
    except:
        try:
            font = ImageFont.truetype("/usr/share/fonts/TTF/DejaVuSans-Bold.ttf", font_size)
        except:
            font = ImageFont.load_default()

    dark = (26, 29, 36, 255)    # #1a1d24 - given digits
    blue = (46, 109, 164, 255)   # #2e6da4 - player digits

    # Digit placements: (col, row, digit, color)
    # Using 0-indexed col/row within the 9x9 grid
    digits = [
        # Given digits (dark)
        (2, 0, '5', dark),
        (4, 0, '3', dark),
        (7, 1, '7', dark),
        (1, 2, '6', dark),
        (4, 3, '9', dark),
        (7, 4, '1', dark),
        (2, 5, '8', dark),
        (4, 6, '4', dark),
        (7, 7, '2', dark),
        # Player digits (blue)
        (4, 0, '4', blue),
        (2, 3, '2', blue),
        (7, 2, '8', blue),
        (1, 6, '3', blue),
        (4, 4, '6', blue),
        (7, 3, '5', blue),
    ]

    for col, row, digit, color in digits:
        # Center of the cell
        cx = board_x + (col + 0.5) * cell
        cy = board_y + (row + 0.5) * cell
        # Draw text centered
        bbox = draw.textbbox((0, 0), digit, font=font)
        text_width = bbox[2] - bbox[0]
        text_height = bbox[3] - bbox[1]
        tx = cx - text_width / 2 - bbox[0]
        ty = cy - text_height / 2 - bbox[1]
        draw.text((tx, ty), digit, fill=color, font=font)

    return img

def create_maskable_icon(size):
    """Create a maskable icon with safe zone padding (80% scale, centered)."""
    # Create the icon at 80% size
    inner_size = int(size * 0.8)
    inner = create_sudoku_icon(inner_size)

    # Paste onto a full-size transparent canvas, centered
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    offset = (size - inner_size) // 2
    img.paste(inner, (offset, offset), inner)

    # Fill background with the same bg color for maskable
    bg = Image.new('RGBA', (size, size), (234, 239, 247, 255))
    bg = Image.alpha_composite(bg, img)
    return bg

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
