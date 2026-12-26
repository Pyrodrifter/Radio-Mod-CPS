"""Make radio.woff, the web font of the site's headings, from radio.raw: the 6x10 font of the radio firmware.

  pip install fonttools
  python site/make_font.py

radio.raw is a picture of 96 by 60 pixels, one bit each, with the 96 characters from the space on. Only run this
again when that font changes.
"""
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

HERE = Path(__file__).resolve().parent
RAW = (HERE / "radio.raw").read_bytes()
PIXEL, WIDE, HIGH, BASELINE = 100, 6, 10, 8
ALSO = {0x2019: "'", 0x2018: "'", 0x201C: '"', 0x201D: '"', 0x2013: "-", 0xA0: " "}


def lit(code, x, y):
    at = ((code - 32) // 16 * HIGH + y) * 96 + (code - 32) % 16 * WIDE + x
    return RAW[at // 8] >> (7 - at % 8) & 1


def glyph(code):
    """Each run of pixels in a row is a box, a little wider than on the radio so that the lines carry as headings."""
    pen = TTGlyphPen(None)
    for y in range(HIGH):
        x = 0
        while x < WIDE:
            start = x
            while x < WIDE and lit(code, x, y):
                x += 1
            if x > start:
                left, right = start * PIXEL, x * PIXEL + 35
                top = (BASELINE - y) * PIXEL
                pen.moveTo((left, top - PIXEL))
                pen.lineTo((left, top))
                pen.lineTo((right, top))
                pen.lineTo((right, top - PIXEL))
                pen.closePath()
            x += 1
    return pen.glyph()


names = {code: f"c{code}" for code in range(32, 127)}
glyphs = {".notdef": TTGlyphPen(None).glyph()} | {name: glyph(code) for code, name in names.items()}
font = FontBuilder(HIGH * PIXEL, isTTF=True)
font.setupGlyphOrder(list(glyphs))
font.setupCharacterMap(names | {code: names[ord(same)] for code, same in ALSO.items()})
font.setupGlyf(glyphs)
font.setupHorizontalMetrics({name: (WIDE * PIXEL, getattr(font.font["glyf"][name], "xMin", 0)) for name in glyphs})
font.setupHorizontalHeader(ascent=800, descent=-200)
font.setupNameTable({"familyName": "BaoForge Radio", "styleName": "Regular"})
font.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
font.setupPost()
font.font.flavor = "woff"
font.save(HERE / "radio.woff")
print("radio.woff:", (HERE / "radio.woff").stat().st_size, "bytes")
