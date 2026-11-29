"""Regenerate the synthetic atlas fixtures and their expected reports.

Requires Pillow and the local reference extractor (see docs/testing.md). Slot positions
come from the extractor's layout code, and each expected report is the
extractor's output for the written PNG, so neither depends on the editor's
reader. The extractor itself is not redistributed.

  python tests/fixtures/atlas/generate.py /path/to/wangtiles.py
"""
import importlib.util
import json
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
GUTTER = (1, 2, 3, 255)

# Multiple labels and unequal variation counts expose loop-order and axis errors.
VALID = {
    "corner-full.png": {"config": {"mode": "corner", "colors": [2, 2, 2, 2], "variants_x": 2, "variants_y": 3, "short_side": 2},
                        "padding": (5, 3), "transparent": False},
    "edge-full.png": {"config": {"mode": "edge", "colors": [2, 2, 2, 2, 2, 2], "variants_x": 3, "variants_y": 2, "short_side": 2},
                      "padding": (0, 0), "transparent": False},
    "corner-transparent.png": {"config": {"mode": "corner", "colors": [1, 2, 1, 2], "variants_x": 1, "variants_y": 2, "short_side": 5},
                               "padding": (0, 0), "transparent": True},
}

# name: (header bytes, expected editor diagnostic code, image size)
INVALID = {
    "header-short-side-0.png": ([1, 2, 1, 2, 1, 1, 0, 0xC0, 0xFF], "config.short-side", (40, 40)),
    "header-variants-65.png": ([1, 2, 1, 2, 65, 1, 4, 0xC0, 0xFF], "config.variant-count", (40, 40)),
    "header-edge-c4-33.png": ([1, 1, 1, 1, 33, 1, 1, 1, 4], "config.label-count", (40, 40)),
    # This corner header needs at least 22x33.
    "header-too-small.png": ([1, 1, 1, 2, 1, 1, 4, 0xC0, 0xFF], "layout.image-too-small", (40, 32)),
}


def load_extractor(path):
    spec = importlib.util.spec_from_file_location("wangtiles", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def header_bytes(config):
    c = config["colors"]
    if config["mode"] == "corner":
        return [*c, config["variants_x"], config["variants_y"], config["short_side"], 0xC0, 0xFF]
    return [*c, config["variants_x"], config["variants_y"], config["short_side"]]


def write_header(image, header, alpha):
    width = image.width
    for i, value in enumerate(header):
        offset = 3 * width - 1 - i
        x = offset // 3
        pixel = list(image.getpixel((x, 0)))
        pixel[offset % 3] = value ^ ((55 * i) & 255)
        pixel[3] = alpha
        image.putpixel((x, 0), tuple(pixel))


def paint_tiles(image, extractor, config, transparent):
    for serial, tile in enumerate(extractor.tile_rects(config)):
        x0, y0, width, height = tile["bounds"]
        blue = 200 if tile["orientation"] == "H" else 100
        for py in range(height):
            for px in range(width):
                alpha = 0 if transparent and (px + py) % 3 == 0 else 255
                image.putpixel((x0 + px, y0 + py), ((serial * 37) % 256, (px * 29 + py * 11) % 256, blue, alpha))


def expected_report(extractor, path):
    report = extractor.inspect(path, include_tiles=True, palette=True)
    report["file"] = path.name
    # Game-specific fields of the extractor; the editor does not compare them.
    for key in ("warnings", "maximum_noita_map_size"):
        report.pop(key)
    return report


def main():
    extractor = load_extractor(sys.argv[1])
    for name, spec in VALID.items():
        config = spec["config"]
        width, height = extractor.layout(config)["minimum_size"]
        pad_x, pad_y = spec["padding"]
        image = Image.new("RGBA", (width + pad_x, height + pad_y), GUTTER)
        paint_tiles(image, extractor, config, spec["transparent"])
        write_header(image, header_bytes(config), 0 if spec["transparent"] else 255)
        path = HERE / name
        (image if spec["transparent"] else image.convert("RGB")).save(path)
        report = expected_report(extractor, path)
        assert report["colors"] == config["colors"], report
        (HERE / name.replace(".png", ".json")).write_text(json.dumps(report, separators=(",", ":")) + "\n")
        print(f"{name}: {report['H_count']} H + {report['V_count']} V tiles, {report['image_size']}")

    for name, (header, code, size) in INVALID.items():
        image = Image.new("RGBA", size, GUTTER)
        write_header(image, header, 255)
        path = HERE / name
        image.convert("RGB").save(path)
        try:
            extractor.inspect(path)
            raise AssertionError(f"reference extractor accepted {name}")
        except ValueError as error:
            rejection = str(error)
        (HERE / name.replace(".png", ".json")).write_text(
            json.dumps({"file": name, "rejected": rejection, "expectedCode": code}, indent=1) + "\n")
        print(f"{name}: rejected ({rejection})")


if __name__ == "__main__":
    main()
