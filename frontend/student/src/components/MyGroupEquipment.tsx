import { useCallback, useEffect, useState } from "react";
import { webClient } from "../../../../shared/auth/web-session";
import { equipmentIllustrations } from "../../../../shared/equipment/illustrations";
import {
  equipmentNames,
  equipmentStatuses,
  type EquipmentGroup,
} from "../../../../shared/equipment/types";

export function MyGroupEquipment() {
  const [rows, setRows] = useState<EquipmentGroup[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false);
  const ar =
    typeof document !== "undefined" &&
    (document.documentElement.lang.startsWith("ar") || document.documentElement.dir === "rtl");
  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setRows(
        await webClient(import.meta.env).authorizedRequest<EquipmentGroup[]>("/workshop-equipment"),
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section
      className="insight-paper insight-inventory"
      dir={ar ? "rtl" : "ltr"}
      aria-label={ar ? "معدات مجموعتي" : "My group's equipment"}
    >
      <h2 className="text-[17px] font-bold">{ar ? "معدات مجموعتي" : "My group's equipment"}</h2>
      {loading && <p>{ar ? "جارٍ التحميل…" : "Loading…"}</p>}
      {error && (
        <p role="alert">
          {ar ? "تعذر تحميل المعدات." : "Could not load equipment."}{" "}
          <button onClick={() => void load()}>{ar ? "إعادة المحاولة" : "Retry"}</button>
        </p>
      )}
      {!loading && !error && !rows.length && <p>{ar ? "لا توجد مجموعة." : "No group found."}</p>}
      {rows.map((group) => (
        <article className="glass-inset rounded-2xl p-3.5" key={group.id}>
          <strong>{group.name}</strong>
          <p>
            {group.termName} · {equipmentStatuses[group.status]?.[ar ? 1 : 0] ?? group.status} ·{" "}
            {group.items.filter((i) => i.status === "RETURNED").length}/3
          </p>
          {group.issuedAt && (
            <p>
              {ar ? "التسليم" : "Handed over"}: {new Date(group.issuedAt).toLocaleDateString()}
            </p>
          )}
          {group.items.map((item) => (
            <div className="flex items-center gap-3" key={item.name}>
              <img
                src={`data:image/svg+xml,${encodeURIComponent(equipmentIllustrations[item.name] ?? "")}`}
                alt=""
                width="40"
                height="40"
              />
              <span>
                {ar ? equipmentNames[item.name] : item.name} ·{" "}
                <span
                  style={{
                    color:
                      item.status === "RETURNED"
                        ? "#287347"
                        : item.status === "NOT_RETURNED"
                          ? "#b42318"
                          : "#667085",
                  }}
                >
                  {equipmentStatuses[item.status]?.[ar ? 1 : 0] ?? item.status}
                </span>
                {item.returnedAt && ` · ${new Date(item.returnedAt).toLocaleDateString()}`}
              </span>
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}
