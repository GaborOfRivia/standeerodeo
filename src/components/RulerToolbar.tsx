import { RULER_SHAPES, type RulerShape } from "@/lib/ruler-geometry";

const LABELS: Record<RulerShape, string> = {
  cone: "Cone",
  line: "Line",
  cube: "Cube",
  cylinder: "Cylinder",
  emanation: "Emanation",
  sphere: "Sphere",
};

const HEIGHTS_FT = [5, 10, 15, 20, 30, 40, 60];

export default function RulerToolbar({
  activeShape,
  hasMeasurement,
  cylinderHeightFt,
  includeOrigin,
  onIncludeOriginChange,
  onSelect,
  onClear,
  onDone,
  onCylinderHeightChange,
}: {
  activeShape: RulerShape | null;
  hasMeasurement: boolean;
  cylinderHeightFt: number;
  includeOrigin: boolean;
  onIncludeOriginChange: (include: boolean) => void;
  onSelect: (shape: RulerShape) => void;
  onClear: () => void;
  onDone: () => void;
  onCylinderHeightChange: (heightFt: number) => void;
}) {
  const buttonClass = "h-8 rounded px-2 text-xs font-medium whitespace-nowrap";

  return (
    <div
      role="toolbar"
      aria-label="Area rulers"
      className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-10 flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-1.5 rounded-lg bg-card/90 p-2 shadow-md backdrop-blur"
    >
      {RULER_SHAPES.map((shape) => (
        <button
          key={shape}
          type="button"
          aria-pressed={activeShape === shape}
          onClick={() => onSelect(shape)}
          className={`${buttonClass} ${activeShape === shape ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
        >
          {LABELS[shape]}
        </button>
      ))}
      {activeShape === "cylinder" && (
        <label className="flex items-center gap-1 text-xs">
          Height
          <select
            aria-label="Cylinder height"
            className="h-8 rounded border border-input bg-background px-1.5"
            value={cylinderHeightFt}
            onChange={(event) => onCylinderHeightChange(Number(event.target.value))}
          >
            {HEIGHTS_FT.map((height) => (
              <option key={height} value={height}>
                {height} ft
              </option>
            ))}
          </select>
        </label>
      )}
      {activeShape === "emanation" && (
        <label className="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            checked={includeOrigin}
            onChange={(event) => onIncludeOriginChange(event.target.checked)}
          />
          Include origin
        </label>
      )}
      {hasMeasurement && (
        <button
          type="button"
          onClick={onClear}
          className={`${buttonClass} border border-input bg-background`}
        >
          Clear
        </button>
      )}
      {activeShape && (
        <button
          type="button"
          onClick={onDone}
          className={`${buttonClass} bg-secondary text-secondary-foreground`}
        >
          Done
        </button>
      )}
    </div>
  );
}
