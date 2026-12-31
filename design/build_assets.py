"""Writes the logo, icons, illustration and the step 1 review page."""

import base64
import math
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
INK, MUTED, LINE = "#20241C", "#5A6052", "#D8DCD1"
PAPER, WHITE = "#F6F7F4", "#FFFFFF"
ACCENT, TINT, WOOD, ERROR = "#4F5D2F", "#E8ECDD", "#E3D6BC", "#9A3324"

# The stick on a 64 grid. The upper notch is cut through both halves: money
# that comes back. The lower one, on the handle, has no partner: money spent.
SYMBOL = ("M10 4H30V10L22 18L30 26V36L22 44L30 52V60H10Z"
          "M34 4H54V18L34 38V26L42 18L34 10Z")

ICONS = {
    "food": ("Food", "A bowl with a notched rim, and steam",
             "M3 11.5H9.5L12 14L14.5 11.5H21C21 16.5 18 20.5 14 20.5H10"
             "C6 20.5 3 16.5 3 11.5ZM8.5 8.5V4M12 8.5V3M15.5 8.5V4"),
    "groceries": ("Groceries", "A carrier bag",
                  "M4.5 8.5H10L12 10.5L14 8.5H19.5V20.5H4.5Z"
                  "M8 8.5C8 1.5 16 1.5 16 8.5"),
    "travel": ("Travel", "A ticket with punched edges",
               "M2.5 6.5H21.5V10L19.5 12L21.5 14V17.5H2.5V14L4.5 12L2.5 10Z"
               "M14.5 6.5V9M14.5 10.75V13.25M14.5 15V17.5"),
    "home": ("Home", "A house, the notch as its window",
             "M2.5 12L12 3L21.5 12M5.5 9.5V20.5H18.5V9.5"
             "M12 10.75L15 13.75L12 16.75L9 13.75Z"),
    "bills": ("Bills", "A bill, torn along the bottom",
              "M5 3.5H19V20.5L16.67 18L14.33 20.5L12 18L9.67 20.5L7.33 18"
              "L5 20.5ZM8.5 8H15.5M8.5 12H13"),
    "shopping": ("Shopping", "A price tag",
                 "M3.5 3.5H12.5L21 12L12 21L3.5 12.5Z"
                 "M8 6L10 8L8 10L6 8Z"),
    "health": ("Health", "A cross, notched at the top",
               "M8.5 3.5H9.5L12 6L14.5 3.5H15.5V8.5H20.5V15.5H15.5V20.5"
               "H8.5V15.5H3.5V8.5H8.5Z"),
    "fun": ("Fun", "A kite",
            "M13 2.5L20 9.5L13 16.5L6 9.5ZM13 2.5V16.5M6 9.5H20"
            "M13 16.5L10.5 18.5L13 20.5L10.5 22.5"),
    "other": ("Other", "Three small notches",
              "M5 9.5L7.5 12L5 14.5L2.5 12ZM12 9.5L14.5 12L12 14.5L9.5 12Z"
              "M19 9.5L21.5 12L19 14.5L16.5 12Z"),
    "investment": ("Investment", "The long half, planted and sprouting",
                   "M2.5 20.5H21.5M8.5 20.5V9.5H14.5V12.5L12.5 14.5L14.5 "
                   "16.5V20.5M11.5 9.5V7.5C11.5 4.5 14 3 18.5 3C18.5 6.5 "
                   "16 7.5 11.5 7.5"),
    "money-lent": ("Money lent", "The two halves, apart",
                   "M3.5 3.5H9V8L7 10L9 12V20.5H3.5Z"
                   "M15 3.5H20.5V12.5L15 18V12L17 10L15 8Z"),
    "owed": ("Money you owe", "An arrow leaving its notch",
             "M3.5 3.5H9V9.5L6.5 12L9 14.5V20.5H3.5Z"
             "M17.5 8L21.5 12L17.5 16M21.5 12H11"),
    "record-return": ("Record return", "An arrow coming home to its notch",
                      "M3.5 3.5H9V9.5L6.5 12L9 14.5V20.5H3.5Z"
                      "M15 8L11 12L15 16M11 12H21.5"),
    "settled": ("Settled", "The two halves, joined and matching",
                "M6 3.5H18V14.5L12 20.5H6ZM12 3.5V7.5L9.5 10L12 12.5V20.5"
                "M12 7.5L14.5 10L12 12.5"),
    "lock": ("Lock", "The matched notches as a keyhole",
             "M4 10.5H20V20.5H4ZM8 10.5V7A4 4 0 0 1 16 7V10.5"
             "M12 13.25L14.25 15.5L12 17.75L9.75 15.5Z"),
    "search": ("Search", "The notch as the glint in the lens",
               "M16.5 10A6.5 6.5 0 1 1 3.5 10A6.5 6.5 0 0 1 16.5 10Z"
               "M14.6 14.6L21 21M7.5 10.5V7.5H10.5"),
    "spending": ("Spending", "A stick with its notches",
                 "M7.5 3H16.5V5.5L14 8L16.5 10.5V13.5L14 16L16.5 "
                 "18.5V21H7.5Z"),
    "savings": ("Savings", "A flag with a notch",
                "M5.5 21V3.5H19.5L15.5 8L19.5 12.5H5.5"),
    "settings": ("Settings", "Sliders with notch-shaped knobs",
                 "M2.5 7.5H12.5M18.5 7.5H21.5M15.5 4.5L18.5 "
                 "7.5L15.5 10.5L12.5 7.5ZM2.5 16.5H5.5M11.5 "
                 "16.5H21.5M8.5 13.5L11.5 16.5L8.5 19.5L5.5 "
                 "16.5Z"),
    "previous": ("Previous", "The notch", "M15 5L8 12L15 19"),
    "next": ("Next", "The notch", "M9 5L16 12L9 19"),
    "add": ("Add", "A cross cut", "M12 4V20M4 12H20"),
    "close": ("Close", "A cross cut", "M5.5 5.5L18.5 18.5"
              "M18.5 5.5L5.5 18.5"),
}
ICON_ATTRS = ('fill="none" stroke="currentColor" stroke-width="1.75" '
              'stroke-linecap="butt" stroke-linejoin="miter"')

ILLUSTRATION = f'''<g fill="none" stroke="{INK}" stroke-width="2"
 stroke-linejoin="miter" stroke-linecap="butt">
<path fill="{WHITE}" d="M40 118H270V156H40C31 156 26 148 26 137S31 118 40 118Z"/>
<path fill="{WOOD}" d="M92 118H214L200 132H106Z"/>
<ellipse fill="{WOOD}" cx="270" cy="137" rx="10" ry="19"/>
<ellipse cx="270" cy="137" rx="4.5" ry="9"/>
<path d="M44 130H56M50 144H70M96 146H110M150 144H172M206 146H218M232 129H246M228 141H236"/>
<path d="M64 118V108H74V118"/>
<path fill="{TINT}" d="M69 108C52 104 42 92 42 72C62 74 74 86 69 108Z"/>
<path d="M69 108C64 96 56 86 48 78M61 92L62 82M55 86L47 87"/>
<path stroke="{ACCENT}" stroke-dasharray="4 3" d="M136 118L150 132L164 118"/>
<g transform="translate(150 112) rotate(-45)">
<path fill="{WHITE}" d="M0 0L16 -9H66V9H9Z"/>
<path d="M22 -2H58"/>
<path fill="{ACCENT}" d="M66 -11H134C140 -11 143 -6 143 0S140 11 134 11H66Z"/>
<path fill="{PAPER}" stroke="none" d="M88 -5L93 0L88 5L83 0ZM116 -5L121 0L116 5L111 0Z"/>
</g>
<path d="M18 176H112M128 176H238M254 176H302"/>
<path fill="{WOOD}" d="M178 176L186 168H200L192 176ZM206 176L211 171H219L214 176Z"/>
</g>'''

SPENDING = f'''<g fill="none" stroke="{INK}" stroke-width="2"
 stroke-linejoin="miter" stroke-linecap="butt">
<path fill="{WHITE}" d="M22 118H62L76 132L90 118H130L144 132L158 118H198L212 132L226 118H252V156H22C13 156 8 148 8 137S13 118 22 118Z"/>
<path fill="{WOOD}" stroke="none" d="M63.5 119.5L76 132L88.5 119.5L91 122L76 137L61 122ZM131.5 119.5L144 132L156.5 119.5L159 122L144 137L129 122ZM199.5 119.5L212 132L224.5 119.5L227 122L212 137L197 122Z"/>
<path d="M22 118H62L76 132L90 118H130L144 132L158 118H198L212 132L226 118H252"/>
<ellipse fill="{WOOD}" cx="252" cy="137" rx="10" ry="19"/><ellipse cx="252" cy="137" rx="4.5" ry="9"/>
<path d="M26 131H40M34 145H52M98 147H122M170 146H190M232 130H240"/>
<path fill="{TINT}" d="M50 74H69L76 81L83 74H102C102 92 94 104 82 104H70C58 104 50 92 50 74Z"/>
<path d="M66 64V50M76 64V46M86 64V50"/>
<g transform="rotate(-12 144 82)"><path fill="{WHITE}" d="M112 66H176V76L170 82L176 88V98H112V88L118 82L112 76Z"/>
<path stroke-dasharray="5 4" d="M154 67V98"/><path stroke="{ACCENT}" d="M126 77H144M126 87H138"/></g>
<path fill="{ACCENT}" d="M190 62H205L212 69L219 62H234V104H190Z"/>
<path d="M200 62C200 40 224 40 224 62"/>
<path d="M0 176H96M112 176H214M230 176H284"/></g>'''

STEPS = [
    ("Spent", "A notch for each purchase. The money is gone, so there is no other half.",
     f'<path fill="{WOOD}" d="M2 14H24V36L15 45L24 54V66L15 75L24 84V106H2Z"/>'),
    ("Lent or invested", "Notched, then split. The other half is a promise.",
     f'<path fill="{WOOD}" d="M2 14H24V29L15 38L24 47V106H2Z'
     'M46 14H68V44L46 66V47L55 38L46 29Z"/>'),
    ("Come back", "The halves are joined, and the notches have to match.",
     f'<path fill="{WOOD}" d="M2 14H24V29L15 38L24 47V106H2Z'
     'M24 14H46V44L24 66V47L33 38L24 29Z"/>'),
]


def text_path(font, text, size, x=0, y=0, track=0):
    glyphs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
    k = size / font["head"].unitsPerEm
    pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    for ch in text:
        name = cmap[ord(ch)]
        glyphs[name].draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
        x += hmtx[name][0] * k + track
    return pen.getCommands(), x


def svg(w, h, body, extra=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}"'
            f'{extra}>{body}</svg>')


def luminance(c):
    v = [int(c[i:i+2], 16) / 255 for i in (1, 3, 5)]
    v = [x/12.92 if x <= .03928 else ((x+.055)/1.055)**2.4 for x in v]
    return .2126*v[0] + .7152*v[1] + .0722*v[2]


def contrast(a, b):
    x, y = sorted((luminance(a), luminance(b)), reverse=True)
    return (x + .05) / (y + .05)


def write_app_icons():
    """The app draws its icons from this list; nothing is copied by hand."""
    rows = "".join(f'  "{name}": "{d}",\n' for name, (_, _, d)
                   in ICONS.items())
    (HERE / "icons" / "icons.js").write_text(
        "// Written by design/build_assets.py. 24 px grid, 1.75 px line.\n"
        f"const ICONS = {{\n{rows}}};\n"
        f'const SYMBOL = "{SYMBOL}";\n')


def main(body_font):
    font = TTFont(HERE / "font/dist/HazelNotch.otf")
    word, w = text_path(font, "Money tracker", 64, -4.6, 48)
    word_svg = svg(math.ceil(w), 64, f'<path fill="currentColor" d="{word}"/>')
    lock_word, lw = text_path(font, "Money tracker", 46, 58, 48)
    combined = svg(math.ceil(lw), 64, '<path fill="currentColor" '
                   f'd="{SYMBOL}" transform="translate(-10)"/>'
                   f'<path fill="currentColor" d="{lock_word}"/>')
    symbol = svg(64, 64, f'<path fill="currentColor" d="{SYMBOL}"/>')
    k = 10
    icon = svg(1024, 1024, f'<path fill="{ACCENT}" d="M0 0H1024V1024H0Z"/>'
               f'<path fill="{PAPER}" transform="translate({512-32*k} '
               f'{512-32*k}) scale({k})" d="{SYMBOL}"/>')
    for name, data in (("symbol", symbol), ("wordmark", word_svg),
                       ("combined", combined), ("app-icon", icon)):
        (HERE / "logo" / f"{name}.svg").write_text(data + "\n")
    for name, (_, _, d) in ICONS.items():
        (HERE / "icons" / f"{name}.svg").write_text(
            svg(24, 24, f'<path {ICON_ATTRS} d="{d}"/>') + "\n")
    illo = svg(288, 180, f'<g transform="translate(-18)">{ILLUSTRATION}</g>')
    (HERE / "illustrations" / "no-entries.svg").write_text(illo + "\n")
    write_app_icons()
    spending = svg(288, 180, f'<g transform="translate(2)">{SPENDING}</g>')
    (HERE / "illustrations" / "spending.svg").write_text(spending + "\n")
    spend_icons = list(ICONS)[:9]

    b64 = lambda p: base64.b64encode(Path(p).read_bytes()).decode()

    def ic(name, px):
        return (f'<svg width="{px}" height="{px}" viewBox="0 0 24 24" '
                f'aria-hidden="true"><path {ICON_ATTRS} '
                f'd="{ICONS[name][2]}"/></svg>')

    def sym(px):
        return (f'<svg width="{px*.6875:g}" height="{px*.875:g}" '
                f'viewBox="10 4 44 56"><path fill="currentColor" '
                f'd="{SYMBOL}"/></svg>')
    grid = "".join(f'<path d="M{i} 0V24M0 {i}H24"/>' for i in range(0, 25, 2))
    swatches = [("Paper", PAPER, "Page background", None),
                ("White", WHITE, "Fields and floating elements", None),
                ("Line", LINE, "Dividers and field borders", None),
                ("Ink", INK, "Text and icons", PAPER),
                ("Bark", MUTED, "Secondary text", PAPER),
                ("Hazel leaf", ACCENT, "The accent: actions, active states",
                 WHITE),
                ("Cut wood", WOOD, "Illustrations and progress only", None),
                ("Brick", ERROR, "Errors and erasing only", PAPER)]
    page = (HERE / "review-template.html").read_text()
    fill = {
        "DISPLAY": b64(HERE / "font/dist/HazelNotch.woff2"),
        "BODY": b64(body_font),
        "STEPS": "".join(
            f'<div><svg viewBox="0 0 120 120" width="120" height="120" '
            f'fill="none" stroke="{INK}" stroke-width="2">{d}</svg>'
            f"<h3>{t}</h3><p>{c}</p></div>" for t, c, d in STEPS),
        "SYMBOL_BIG": sym(200), "COMBINED": combined, "WORDMARK": word_svg,
        "APPICON": icon,
        "SIZES": "".join(f"<span>{sym(px)}<small>{px} px</small></span>"
                         for px in (48, 32, 24, 16)),
        **{key: "".join(
            f'<li>{ic(n, 64)}<span class="small">{ic(n, 24)}</span>'
            f"<h3>{t}</h3><p>{c}</p></li>"
            for n, (t, c, _) in ICONS.items() if (n in spend_icons) == spent)
           for key, spent in (("ICONS_SPENT", True), ("ICONS_BACK", False))},
        "GRID": f'<svg viewBox="0 0 24 24" width="240" height="240">'
                f'<g stroke="{LINE}" stroke-width=".06">{grid}</g>'
                f'<path {ICON_ATTRS} d="{ICONS["money-lent"][2]}"/>'
                f'<path fill="none" stroke="{ERROR}" stroke-width=".25" '
                'd="M9 8L7 10L9 12M15 8L17 10L15 12"/></svg>',
        "ILLO": illo, "SPENDING": spending,
        "SWATCHES": "".join(
            f'<li><i style="background:{c}"></i><h3>{n}</h3><p>{c}</p>'
            f"<p>{u}</p>" + (f"<p>Contrast {contrast(c, on):.1f}:1</p>"
                             if on else "") + "</li>"
            for n, c, u, on in swatches),
    }
    for key, value in fill.items():
        page = page.replace("{{" + key + "}}", value)
    assert "{{" not in page
    (HERE / "step-1-review.html").write_text(page)


if __name__ == "__main__":
    main(sys.argv[1])
