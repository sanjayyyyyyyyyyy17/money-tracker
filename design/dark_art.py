"""Writes the dark copy of each drawing in docs/art by swapping colours."""

import re
from pathlib import Path

ART = Path(__file__).resolve().parent.parent / "docs" / "art"
SUFFIX = "-dark"
DARK = {
    "#20241C": "#ECEEE6",
    "#FFFFFF": "#22251E",
    "#F6F7F4": "#171914",
    "#E3D6BC": "#7A6A48",
    "#E8ECDD": "#2A2F22",
    "#4F5D2F": "#B5C588",
}
COLOUR = re.compile(r"#[0-9A-Fa-f]{3,8}\b")


def swap(match: re.Match) -> str:
    """Returns the dark colour, and fails on one that has none."""
    colour = match.group().upper()
    if colour not in DARK:
        raise ValueError(f"no dark colour for {match.group()}")
    return DARK[colour]


def main() -> None:
    """Writes name-dark.svg beside every name.svg."""
    for source in sorted(ART.glob("*.svg")):
        if source.stem.endswith(SUFFIX):
            continue
        target = source.with_name(f"{source.stem}{SUFFIX}.svg")
        target.write_text(COLOUR.sub(swap, source.read_text()))


if __name__ == "__main__":
    main()
