"""Writes the Chess cart's art: palettes/game.gpl, palettes/mono.gpl,
sheet.png (the six pieces, 12x12, at x = 16 * (type - 1), y = 0) and
logo.png. Run from anywhere: python make_art.py"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CART = os.path.join(HERE, "..", "chess")

# Palette numbers. Pieces are drawn in outline, fill and shade; main.js
# recolours fill and shade with pal() for black.
PALETTE = [
    ("transparent", (0, 0, 0)),
    ("outline", (24, 20, 28)),
    ("white piece", (226, 212, 184)),
    ("light square", (236, 214, 176)),
    ("dark square", (176, 132, 96)),
    ("panel", (28, 32, 44)),
    ("grey text", (120, 124, 140)),
    ("text", (236, 236, 240)),
    ("last move, light", (214, 214, 110)),
    ("last move, dark", (170, 162, 70)),
    ("cursor", (70, 160, 240)),
    ("selected", (250, 190, 60)),
    ("check", (220, 60, 50)),
    ("panel line", (60, 72, 92)),
    ("progress", (110, 200, 120)),
    ("black piece outline", (150, 146, 156)),
    ("white piece shade", (178, 158, 126)),
    ("black piece fill", (82, 76, 90)),
    ("black piece shade", (52, 48, 58)),
    ("white piece highlight", (255, 252, 244)),
    ("white piece deep", (124, 106, 82)),
    ("black piece highlight", (132, 126, 142)),
    ("black piece deep", (34, 30, 38)),
    ("piece shadow, light square", (206, 182, 144)),
    ("piece shadow, dark square", (146, 106, 74)),
    ("piece shadow, last move light", (184, 184, 86)),
    ("piece shadow, last move dark", (142, 134, 52)),
    ("piece shadow, selected", (214, 156, 40)),
    ("piece shadow, check", (180, 40, 36)),
]

# The same numbers in the 4G's four greys, dark on light.
MONO = [0, 0, 255, 255, 170, 255, 85, 0, 85, 85, 0, 85, 0, 170, 85, 170,
        170, 85, 0, 255, 85, 170, 0, 170, 85, 0, 0, 0, 0]

O, F, S, H, D = 1, 2, 16, 19, 20

# Each piece is 12x12 with its base on the bottom row, so every piece
# stands at the same height in its square. "o" outline, "." clear, and
# "#" or "s" inside: shade() turns the inside into four tones.
PIECES = {
    1: """
............
............
............
.....oo.....
....o#so....
...o###so...
...o##sso...
....oooo....
....o#so....
...o###so...
..o#####so..
..oooooooo..""",
    2: """
............
.....o.o....
....o#o#o...
...o#####o..
..o#o####so.
.o#######so.
.o##oo###so.
..oo.o###so.
....o####so.
...o#####so.
.o#######so.
.oooooooooo.""",
    3: """
............
.....oo.....
....o#so....
...o##oso...
...o#o#so...
...o###so...
....o#so....
....oooo....
....o#so....
...o###so...
.o#######so.
.oooooooooo.""",
    4: """
............
.ooo.oo.ooo.
.o#oo##oo#o.
.o#######so.
.oooooooooo.
..o#####so..
..o#####so..
..o#####so..
..o#####so..
..oooooooo..
.o#######so.
.oooooooooo.""",
    5: """
.o...oo...o.
.oo..oo..oo.
.o#oo##oo#o.
.o#######so.
..o#####so..
...o###so...
...oooooo...
....o#so....
....o#so....
...o###so...
.o#######so.
.oooooooooo.""",
    6: """
.....oo.....
....oooo....
.....oo.....
..oo.oo.oo..
.o##o##o#so.
.o#######so.
..o#####so..
...oooooo...
....o#so....
...o###so...
.o#######so.
.oooooooooo.""",
}


def shade(run):
    """The tones across one row of a piece's inside, n pixels wide: each
    row is a cylinder lit from the upper left -- a highlight left of
    centre, then fill, shade, and the deep side on the right."""
    n = len(run)
    if n == 1:
        return [F]
    if n == 2:
        return [H, S]
    if n == 3:
        return [H, F, S]
    out = []
    for i in range(n):
        r = (i + 0.5) / n
        out.append(F if r < 0.2 else H if r < 0.42 else F if r < 0.66
                   else S if r < 0.86 else D)
    return out


def tones(line):
    """A row of the art as palette numbers."""
    out = [0 if ch == "." else O for ch in line]
    x = 0
    while x < len(line):
        if line[x] in "#s":
            e = x
            while e < len(line) and line[e] in "#s":
                e += 1
            out[x:e] = shade(range(x, e))
            x = e
        else:
            x += 1
    return out


def rows(art):
    r = [line for line in art.strip("\n").split("\n")]
    assert len(r) == 12 and all(len(x) == 12 for x in r), art
    return r


def gpl(name, colours, note):
    out = ["GIMP Palette", "Name: " + name, "Columns: 16", "#"] + note
    for i, (r, g, b) in enumerate(colours):
        out.append("%d %d %d\tc%d" % (r, g, b, i))
    return "\n".join(out) + "\n"


def indexed(w, h):
    img = Image.new("P", (w, h), 0)
    flat = []
    for _, rgb in PALETTE:
        flat += list(rgb)
    img.putpalette(flat + [0] * (768 - len(flat)))
    return img


def main():
    os.makedirs(os.path.join(CART, "palettes"), exist_ok=True)
    with open(os.path.join(CART, "palettes", "game.gpl"), "w", newline="\n") as f:
        f.write(gpl("Chess", [c for _, c in PALETTE],
                    ["# " + "; ".join("%d %s" % (i, n) for i, (n, _) in enumerate(PALETTE))]))
    with open(os.path.join(CART, "palettes", "mono.gpl"), "w", newline="\n") as f:
        f.write(gpl("Chess, on a screen of greys", [(g, g, g) for g in MONO],
                    ["# game.gpl in the 4G's four greys: white pieces white,",
                     "# black ones black, the dark squares light grey."]))

    sheet = indexed(128, 128)
    px = sheet.load()
    for t, art in PIECES.items():
        for y, line in enumerate(rows(art)):
            for x, c in enumerate(tones(line)):
                if c:
                    px[16 * (t - 1) + x, y] = c
    sheet.save(os.path.join(CART, "sheet.png"))

    # The logo: a white knight on two board squares, three times size.
    logo = indexed(44, 44)
    lp = logo.load()
    for y in range(44):
        for x in range(44):
            lp[x, y] = 3 if (x // 22 + y // 22) % 2 == 0 else 4
    for y, line in enumerate(rows(PIECES[2])):
        for x, c in enumerate(tones(line)):
            if not c:
                continue
            for dy in range(3):
                for dx in range(3):
                    lp[4 + 3 * x + dx, 4 + 3 * y + dy] = c
    logo.save(os.path.join(CART, "logo.png"))


main()
