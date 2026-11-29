import type { Tileset } from '../core/tileset';
import { decodeHeaderBytes } from '../format-stb/header';
import { atlasLayout } from '../format-stb/layout';

export function AtlasSummary({ tileset, fileName }: { tileset: Tileset; fileName: string }) {
  const { config, sourceAtlas } = tileset;
  const layout = atlasLayout(config);
  const headerHex = decodeHeaderBytes(sourceAtlas).map((byte) => byte.toString(16).padStart(2, '0').toUpperCase());
  const rows: [string, string][] = [
    ['File', fileName],
    ['Image', `${sourceAtlas.width}×${sourceAtlas.height} (layout needs ${layout.minimumWidth}×${layout.minimumHeight})`],
    ['Mode', `${config.mode}, ${config.labelCounts.length} families`],
    ['Labels per family', config.labelCounts.map((count, family) => `${family}: ${count}`).join(', ')],
    ['Variations', `x ${config.variantsX}, y ${config.variantsY}`],
    ['Short side', `${config.shortSide} px`],
    ['Horizontal', `${layout.blocks.H.columns}×${layout.blocks.H.rows} = ${layout.blocks.H.columns * layout.blocks.H.rows} tiles`],
    ['Vertical', `${layout.blocks.V.columns}×${layout.blocks.V.rows} = ${layout.blocks.V.columns * layout.blocks.V.rows} tiles`],
    ['Header bytes', headerHex.join(' ')],
  ];
  return (
    <section>
      <h2>Artwork atlas</h2>
      <dl className="summary">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
