"""Write the small image fixtures in this folder.

Run from packages/tui-image: python3 test/fixtures/make.py
Pillow is needed for the JPEG, GIF and BMP fixtures; the PNG fixtures use
only the standard library's zlib and struct.
"""
import binascii
import os
import struct
import zlib

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", binascii.crc32(kind + data) & 0xffffffff)


def write_rgba_png(path, width, height, rows):
    raw = b""
    for row in rows:
        raw += b"\x00" + b"".join(bytes(pixel) for pixel in row)
    data = b"\x89PNG\r\n\x1a\n"
    data += png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
    data += png_chunk(b"IDAT", zlib.compress(raw, 9))
    data += png_chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


write_rgba_png(
    os.path.join(HERE, "paint.png"),
    2,
    4,
    [
        [(255, 0, 0, 255), (255, 255, 255, 255)],
        [(0, 0, 255, 255), (0, 0, 0, 255)],
        [(0, 255, 0, 255), (0, 255, 255, 255)],
        [(255, 255, 0, 255), (255, 0, 255, 255)],
    ],
)

write_rgba_png(
    os.path.join(HERE, "scale.png"),
    4,
    4,
    [
        [(255, 0, 0, 255), (255, 0, 0, 255), (0, 255, 0, 255), (0, 255, 0, 255)],
        [(255, 0, 0, 255), (255, 0, 0, 255), (0, 255, 0, 255), (0, 255, 0, 255)],
        [(0, 0, 255, 255), (0, 0, 255, 255), (255, 255, 255, 255), (255, 255, 255, 255)],
        [(0, 0, 255, 255), (0, 0, 255, 255), (255, 255, 255, 255), (255, 255, 255, 255)],
    ],
)

write_rgba_png(
    os.path.join(HERE, "alpha.png"),
    2,
    2,
    [
        [(255, 0, 0, 255), (0, 0, 255, 128)],
        [(0, 255, 0, 0), (255, 255, 255, 64)],
    ],
)

with open(os.path.join(HERE, "paint.png"), "rb") as f:
    png_bytes = f.read()
with open(os.path.join(HERE, "truncated.png"), "wb") as f:
    f.write(png_bytes[: len(png_bytes) // 2])

huge = b"\x89PNG\r\n\x1a\n"
huge += png_chunk(b"IHDR", struct.pack(">IIBBBBB", 100000, 100000, 8, 2, 0, 0, 0))
huge += png_chunk(b"IDAT", b"")
huge += png_chunk(b"IEND", b"")
with open(os.path.join(HERE, "huge.png"), "wb") as f:
    f.write(huge)

with open(os.path.join(HERE, "notimage.png"), "w") as f:
    f.write("this is not an image\n")

photo = Image.new("RGB", (4, 4), (200, 100, 50))
photo.save(os.path.join(HERE, "photo.jpg"), quality=95)

frame0 = Image.new("RGB", (2, 2))
frame0.putpixel((0, 0), (255, 0, 0))
frame0.putpixel((1, 0), (0, 0, 255))
frame0.putpixel((0, 1), (0, 255, 0))
frame0.putpixel((1, 1), (255, 255, 255))
frame1 = Image.new("RGB", (2, 2), (255, 255, 0))
frame1.putpixel((0, 0), (255, 0, 255))
frame0.save(os.path.join(HERE, "anim.gif"), save_all=True, append_images=[frame1], duration=100, loop=0)

bmp = Image.new("RGB", (2, 2))
bmp.putpixel((0, 0), (255, 0, 0))
bmp.putpixel((1, 0), (0, 255, 0))
bmp.putpixel((0, 1), (0, 0, 255))
bmp.putpixel((1, 1), (255, 255, 255))
bmp.save(os.path.join(HERE, "basic.bmp"))
