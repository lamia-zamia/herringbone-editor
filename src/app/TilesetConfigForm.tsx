import { Button, Checkbox, NumericField } from './controls';
import { useState, type FormEvent } from 'react';
import {
  CONNECTOR_FAMILY_COUNTS, isTilesetConfig, MAX_LABEL_COUNT, MAX_SHORT_SIDE, MAX_VARIANTS,
  type ConnectorMode, type TilesetConfig,
} from '../core/tileset';

const NEW_CONFIG: TilesetConfig = { mode: 'corner', shortSide: 16, labelCounts: [1, 1, 1, 1], variantsX: 1, variantsY: 1 };

interface TilesetConfigFormProps {
  readonly config?: TilesetConfig;
  readonly onSubmit: (config: TilesetConfig, guides: boolean) => void;
  readonly onCancel?: () => void;
}

export function TilesetConfigForm({ config, onSubmit, onCancel }: TilesetConfigFormProps) {
  const initial = config ?? NEW_CONFIG;
  const [mode, setMode] = useState<ConnectorMode>(initial.mode);
  const familyCount = CONNECTOR_FAMILY_COUNTS[mode];
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const next = {
      mode,
      shortSide: config?.shortSide ?? Number(fields.get('shortSide')),
      labelCounts: Array.from({ length: familyCount }, (_, family) => Number(fields.get('family-' + family))),
      variantsX: Number(fields.get('variantsX')),
      variantsY: Number(fields.get('variantsY')),
    };
    if (isTilesetConfig(next)) onSubmit(next, fields.has('guides'));
  };

  return (
    <form className="tileset-config" onSubmit={submit}>
      {!config && (
        <div className="config-fields">
          <label>Matching mode
            <select value={mode} onChange={(event) => setMode(event.target.value === 'edge' ? 'edge' : 'corner')}>
              <option value="corner">Corner</option>
              <option value="edge">Edge</option>
            </select>
          </label>
          <NumericField label="Short side (px)" name="shortSide" required min={1} max={MAX_SHORT_SIDE} defaultValue={initial.shortSide} />
        </div>
      )}
      <fieldset>
        <legend>Labels per connector family</legend>
        <div className="config-fields">
          {Array.from({ length: familyCount }, (_, family) => (
            <label key={family}>Family {family}
              <NumericField name={'family-' + family} required min={1} max={MAX_LABEL_COUNT} defaultValue={initial.labelCounts[family] ?? 1} />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="config-fields">
        <NumericField label="Variations X" name="variantsX" required min={1} max={MAX_VARIANTS} defaultValue={initial.variantsX} />
        <NumericField label="Variations Y" name="variantsY" required min={1} max={MAX_VARIANTS} defaultValue={initial.variantsY} />
      </div>
      {!config && <Checkbox label="Include gutter guides" name="guides" defaultChecked />}
      <div className="config-fields">
        <Button type="submit">{config ? 'Update target layout' : 'Create blank template'}</Button>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
