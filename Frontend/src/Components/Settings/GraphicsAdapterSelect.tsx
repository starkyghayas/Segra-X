import type { GraphicsAdapter } from '../../Models/types';
import DropdownSelect from '../DropdownSelect';

interface GraphicsAdapterSelectProps {
  adapters?: GraphicsAdapter[];
  id?: string | null;
  onChange: (id: string | null) => void;
  hint?: string;
}

export default function GraphicsAdapterSelect({
  adapters,
  id,
  onChange,
  hint,
}: GraphicsAdapterSelectProps) {
  if (!adapters?.length && !id) return null;

  return (
    <div className="form-control mt-3">
      <label className="label">
        <span className="label-text text-base-content">GPU device</span>
      </label>
      <DropdownSelect
        items={[
          { value: '', label: 'Automatic' },
          ...(adapters ?? []).map((adapter) => ({ value: adapter.id, label: adapter.name })),
        ]}
        value={id ?? ''}
        placeholder="Selected GPU unavailable"
        onChange={(value) => onChange(value || null)}
      />
      {hint && <p className="mt-1 text-xs opacity-70">{hint}</p>}
    </div>
  );
}
