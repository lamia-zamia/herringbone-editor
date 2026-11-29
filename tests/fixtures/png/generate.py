"""Regenerate the synthetic PNG codec fixtures and expected.json.

Requires Pillow. Expected samples come from Pillow's own decoder reopening each
written file, so they are independent of the editor's codec. Run from anywhere:

  python tests/fixtures/png/generate.py
"""
import hashlib
import json
import struct
from pathlib import Path

from PIL import Image, PngImagePlugin

HERE = Path(__file__).parent
WIDTH, HEIGHT = 17, 13


def sample(index, multiplier, offset=0):
    return (index * multiplier + offset) % 256


def rgb_pixels():
    return [(sample(i, 37), sample(i, 91, 5), sample(i, 13, 200)) for i in range(WIDTH * HEIGHT)]


def make(mode, pixels):
    image = Image.new(mode, (WIDTH, HEIGHT))
    image.putdata(pixels)
    return image


def palette_image(colors, alphas=None):
    image = make("P", [i % colors for i in range(WIDTH * HEIGHT)])
    image.putpalette([value for i in range(colors) for value in (sample(i, 53), sample(i, 29, 7), sample(i, 71, 99))])
    if alphas is not None:
        image.info["transparency"] = bytes(alphas)
    return image


def gamma_info(gamma_times_100000):
    info = PngImagePlugin.PngInfo()
    info.add(b"gAMA", struct.pack(">I", gamma_times_100000))
    return info


def corrupt_ihdr_crc(data):
    # IHDR CRC sits after the 8-byte signature, 8-byte chunk header and 13 data bytes.
    position = 8 + 8 + 13
    return data[:position] + bytes(b ^ 0xFF for b in data[position:position + 4]) + data[position + 4:]


def write_fixtures():
    rgb = rgb_pixels()
    key_colour = rgb[3]
    fixtures = {
        "rgb8.png": (make("RGB", rgb), {}),
        "rgba8.png": (make("RGBA", [(r, g, b, (0, 1, 128, 254, 255)[i % 5]) for i, (r, g, b) in enumerate(rgb)]), {}),
        "rgb8-trns.png": (make("RGB", rgb), {"transparency": key_colour}),
        "gray8.png": (make("L", [sample(i, 37) for i in range(WIDTH * HEIGHT)]), {}),
        "gray8-trns.png": (make("L", [sample(i, 37) for i in range(WIDTH * HEIGHT)]), {"transparency": sample(3, 37)}),
        "gray-alpha8.png": (make("LA", [(sample(i, 37), sample(i, 11)) for i in range(WIDTH * HEIGHT)]), {}),
        "palette8-trns.png": (palette_image(200, [sample(i, 17) for i in range(150)]), {}),
        "palette4.png": (palette_image(16), {"bits": 4}),
        "palette1.png": (palette_image(2), {"bits": 1}),
        "rgb8-gamma045.png": (make("RGB", rgb), {"pnginfo": gamma_info(45000)}),
        "rgb8-gamma1.png": (make("RGB", rgb), {"pnginfo": gamma_info(100000)}),
        "gray1.png": (make("1", [255 * (i % 3 == 0) for i in range(WIDTH * HEIGHT)]), {}),
        "gray16.png": (make("I;16", [sample(i, 37) * 257 for i in range(WIDTH * HEIGHT)]), {}),
    }
    for name, (image, options) in fixtures.items():
        image.save(HERE / name, **options)

    rgb8 = (HERE / "rgb8.png").read_bytes()
    (HERE / "truncated.png").write_bytes(rgb8[: len(rgb8) // 2])
    (HERE / "bad-crc.png").write_bytes(corrupt_ihdr_crc(rgb8))


def png_layout(path):
    data = path.read_bytes()
    width, height, depth, colour_type, _, _, interlace = struct.unpack(">IIBBBBB", data[16:29])
    return depth, colour_type, interlace


def expected_entry(path, rejected):
    if path.name in rejected:
        return {"rejected": rejected[path.name]}
    with Image.open(path) as image:
        rgba = image.convert("RGBA").tobytes()
        return {"width": image.width, "height": image.height,
                "rgbaSha256": hashlib.sha256(rgba).hexdigest()}


def main():
    write_fixtures()
    rejected = {"gray1.png": "sub-8-bit greyscale", "gray16.png": "16-bit samples",
                "truncated.png": "malformed", "bad-crc.png": "malformed"}
    expected = {}
    for path in sorted(HERE.glob("*.png")):
        expected[path.name] = expected_entry(path, rejected)
        if path.name not in ("truncated.png", "bad-crc.png"):
            depth, colour_type, interlace = png_layout(path)
            print(f"{path.name}: depth={depth} colour_type={colour_type} interlace={interlace}")
    (HERE / "expected.json").write_text(json.dumps(expected, indent=2) + "\n")


if __name__ == "__main__":
    main()
