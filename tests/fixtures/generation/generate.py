"""Generates reference maps with upstream STB v0.7 for src/generator/stb-reference.test.ts.

Usage: python tests/fixtures/generation/generate.py <stb_herringbone_wang_tile.h> <C compiler>

The compiler must accept `-I <dir> -o <exe> <source>`, as TinyCC and GCC do. The output does not
depend on the compiler, because the harness replaces the C library's rand(). Needs Pillow.
"""
import json
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent

# name, corner mode, short side, variants x, variants y, label counts per family.
# Distinct counts catch family mix-ups; all-2 counts with no variants make repetition reduction fire often.
CONFIGS = [
    ('corner-distinct', 1, 4, 2, 3, [1, 2, 3, 4, 0, 0]),
    ('corner-pairs', 1, 3, 1, 1, [2, 2, 2, 2, 0, 0]),
    ('edge-distinct', 0, 4, 3, 2, [1, 2, 3, 2, 1, 3]),
    ('edge-pairs', 0, 3, 1, 1, [2, 2, 2, 2, 2, 2]),
]
SEEDS = [1, 2, 0xDEADBEEF]
# Neither is a multiple of 3 or 4, so tiles clip at the right and bottom edges.
SIZES = [(101, 67), (38, 150)]


def save_png(raw_path, width, height, png_path):
    Image.frombytes('RGB', (width, height), raw_path.read_bytes()).save(png_path)


def main(header_path, compiler):
    header = pathlib.Path(header_path).resolve()
    templates = []
    with tempfile.TemporaryDirectory() as work:
        work = pathlib.Path(work)
        executable = work / 'stb_reference.exe'
        subprocess.run([compiler, '-I', str(header.parent), '-o', str(executable), str(HERE / 'stb_reference.c')], check=True)
        for name, corner, short_side, variants_x, variants_y, counts in CONFIGS:
            maps = []
            for seed in SEEDS:
                for width, height in SIZES:
                    map_file = f'{name}-{seed}-{width}x{height}.png'
                    result = subprocess.run(
                        [str(executable), str(corner), str(short_side), str(variants_x), str(variants_y), *map(str, counts),
                         str(seed), str(width), str(height), str(work / 'template.rgb'), str(work / 'map.rgb')],
                        check=True, capture_output=True, text=True)
                    template_width, template_height = map(int, result.stdout.split())
                    save_png(work / 'map.rgb', width, height, HERE / map_file)
                    maps.append({'seed': seed, 'width': width, 'height': height, 'file': map_file})
            save_png(work / 'template.rgb', template_width, template_height, HERE / f'{name}.png')
            templates.append({'file': f'{name}.png', 'maps': maps})
    report = {
        'reference': 'stb_herringbone_wang_tile.h v0.7, STB_HBWANG_RAND() = mulberry32, tiles recoloured by stb_reference.c',
        'templates': templates,
    }
    (HERE / 'cases.json').write_text(json.dumps(report, indent=2) + '\n')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
