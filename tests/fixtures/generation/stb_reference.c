/* Upstream STB v0.7 as the reference for src/generator (see generate.py, docs/testing.md).
   Builds STB's own template for one configuration, gives every tile a flat colour that names it
   (R = 1 for H, 2 for V; G, B = index within its orientation), and generates one map with
   STB_HBWANG_RAND() replaced by mulberry32. Writes the template and the map as raw RGB. */
#include <stdio.h>
#include <stdlib.h>

static unsigned int random_state;

/* mulberry32, as src/generator/random.ts. Unsigned, so upstream's `RAND() % count` matches the TypeScript. */
static unsigned int mulberry32(void)
{
   unsigned int z = (random_state += 0x6D2B79F5u);
   z = (z ^ (z >> 15)) * (z | 1u);
   z ^= z + (z ^ (z >> 7)) * (z | 61u);
   return z ^ (z >> 14);
}

#define STB_HBWANG_RAND() mulberry32()
#define STB_HERRINGBONE_WANG_TILE_IMPLEMENTATION
#include "stb_herringbone_wang_tile.h"

static void write_rgb(const char *path, const unsigned char *data, int width, int height)
{
   size_t pixel_count = (size_t) width * height;
   FILE *file = fopen(path, "wb");
   if (!file || fwrite(data, 3, pixel_count, file) != pixel_count) {
      fprintf(stderr, "cannot write %s\n", path);
      exit(1);
   }
   fclose(file);
}

static void name_tiles(stbhw_tile **tiles, int count, int orientation, int pixel_count)
{
   int index, pixel;
   for (index = 0; index < count; ++index) {
      for (pixel = 0; pixel < pixel_count; ++pixel) {
         tiles[index]->pixels[pixel * 3 + 0] = (unsigned char) orientation;
         tiles[index]->pixels[pixel * 3 + 1] = (unsigned char) (index >> 8);
         tiles[index]->pixels[pixel * 3 + 2] = (unsigned char) (index & 255);
      }
   }
}

int main(int argc, char **argv)
{
   stbhw_config config;
   stbhw_tileset tileset;
   int family, template_width, template_height, map_width, map_height, short_side;
   unsigned char *template_pixels, *map_pixels;

   if (argc != 16) {
      fprintf(stderr, "usage: stb_reference corner n variants_x variants_y c0 c1 c2 c3 c4 c5 seed width height template.rgb map.rgb\n");
      return 2;
   }
   memset(&config, 0, sizeof config);
   config.is_corner = atoi(argv[1]);
   config.short_side_len = short_side = atoi(argv[2]);
   config.num_vary_x = atoi(argv[3]);
   config.num_vary_y = atoi(argv[4]);
   for (family = 0; family < 6; ++family)
      config.num_color[family] = atoi(argv[5 + family]);
   random_state = (unsigned int) strtoul(argv[11], NULL, 10);
   map_width = atoi(argv[12]);
   map_height = atoi(argv[13]);

   stbhw_get_template_size(&config, &template_width, &template_height);
   template_pixels = malloc((size_t) template_width * template_height * 3);
   map_pixels = calloc((size_t) map_width * map_height, 3);
   if (!stbhw_make_template(&config, template_pixels, template_width, template_height, template_width * 3)
       || !stbhw_build_tileset_from_image(&tileset, template_pixels, template_width * 3, template_width, template_height)) {
      fprintf(stderr, "%s\n", stbhw_get_last_error());
      return 1;
   }
   write_rgb(argv[14], template_pixels, template_width, template_height);
   name_tiles(tileset.h_tiles, tileset.num_h_tiles, 1, 2 * short_side * short_side);
   name_tiles(tileset.v_tiles, tileset.num_v_tiles, 2, 2 * short_side * short_side);
   if (!stbhw_generate_image(&tileset, NULL, map_pixels, map_width * 3, map_width, map_height)) {
      fprintf(stderr, "%s\n", stbhw_get_last_error());
      return 1;
   }
   write_rgb(argv[15], map_pixels, map_width, map_height);
   printf("%d %d\n", template_width, template_height);
   return 0;
}
