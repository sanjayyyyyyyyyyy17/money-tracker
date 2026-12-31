"""Write the app icons: a white coin on an opaque blue square."""

import struct
import zlib
from pathlib import Path

ICON_DIR = Path(__file__).resolve().parent.parent / "docs" / "icons"
SIZES = {"icon-192.png": 192, "icon-512.png": 512,
         "apple-touch-icon.png": 180}
BLUE = (0x24, 0x57, 0xD6)
WHITE = (0xFF, 0xFF, 0xFF)
SAMPLES = 2  # per axis, for smooth edges
OUTER_RADIUS = 0.34
INNER_RADIUS = 0.24
BAR_HALF_WIDTH = 0.28 / 2
BAR_HALF_HEIGHT = 0.06 / 2


def _is_white(dx: float, dy: float) -> bool:
    """Say whether an offset from the centre (in icon widths) is white."""
    ring = INNER_RADIUS ** 2 < dx * dx + dy * dy <= OUTER_RADIUS ** 2
    bar = abs(dx) <= BAR_HALF_WIDTH and abs(dy) <= BAR_HALF_HEIGHT
    return ring or bar


def _pixel(x: int, y: int, size: int) -> bytes:
    steps = [(i + 0.5) / SAMPLES for i in range(SAMPLES)]
    hits = sum(_is_white((x + i) / size - 0.5, (y + j) / size - 0.5)
               for i in steps for j in steps)
    share = hits / SAMPLES ** 2
    return bytes(round(b + (w - b) * share) for b, w in zip(BLUE, WHITE))


def _chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data)
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def png_bytes(size: int) -> bytes:
    """Return a square 8-bit RGB PNG of the icon.

    Args:
        size: Width and height in pixels.

    Returns:
        The complete PNG file.
    """
    rows = b"".join(
        b"\x00" + b"".join(_pixel(x, y, size) for x in range(size))
        for y in range(size))
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", header)
            + _chunk(b"IDAT", zlib.compress(rows, 9)) + _chunk(b"IEND", b""))


def main() -> None:
    """Write every icon into docs/icons."""
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    for name, size in SIZES.items():
        (ICON_DIR / name).write_bytes(png_bytes(size))


if __name__ == "__main__":
    main()
