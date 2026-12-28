# Image fixtures

The small image files in this folder are committed for the decoder and store tests. They were generated from `packages/tui-image` with:

```sh
python3 test/fixtures/make.py
```

The script writes the PNG files with Python's `struct` and `zlib`, and uses Pillow for the JPEG, GIF and BMP files.

| File | What it is |
|---|---|
| `paint.png` | A 2x4 RGBA PNG with eight known opaque colors, two per row. |
| `scale.png` | A 4x4 PNG with four 2x2 color quadrants for area-averaging tests. |
| `alpha.png` | A 2x2 PNG with opaque, half-transparent, transparent and faint pixels. |
| `anim.gif` | A two-frame 2x2 GIF whose first frame has red, blue, green and white pixels. |
| `basic.bmp` | A 2x2 24-bit BMP. |
| `photo.jpg` | A 4x4 JPEG of one orange color. |
| `truncated.png` | The first half of `paint.png`. |
| `huge.png` | A PNG header claiming 100000 by 100000 pixels. |
| `notimage.png` | A text file named `.png`. |
