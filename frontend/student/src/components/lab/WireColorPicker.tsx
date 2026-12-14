import { WIRE_COLORS } from "@/lib/lab/types";
export function WireColorPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (color: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="lab-wire-color-picker" role="group" aria-label="Wire colors">
      {WIRE_COLORS.map((color) => (
        <button
          type="button"
          key={color}
          disabled={disabled}
          aria-label={`Wire color ${color}`}
          aria-pressed={value === color}
          title={`Wire color ${color}`}
          onClick={() => onChange(color)}
          style={{ backgroundColor: color }}
        >
          {value === color && (
            <span
              aria-hidden="true"
              style={{ color: color === "#ffffff" || color === "#f5a524" ? "#233729" : "#fff" }}
            >
              ✓
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
