import type { Preset } from "../../shared/types";

export function PresetList({ presets, onOpen }: { presets: Preset[]; onOpen: (preset: Preset) => void }) {
  if (presets.length === 0) return null;
  const categories = [...new Set(presets.map((p) => p.category))];

  return (
    <>
      <div className="section-title">Presets</div>
      <div className="presets">
        {categories.map((category) => (
          <div key={category}>
            <div className="preset-category">{category}</div>
            {presets
              .filter((p) => p.category === category)
              .map((preset) => (
                <button key={preset.id} className="preset" onClick={() => onOpen(preset)} title={preset.description}>
                  <strong>{preset.name}</strong>
                  <small>{preset.description}</small>
                </button>
              ))}
          </div>
        ))}
      </div>
    </>
  );
}
