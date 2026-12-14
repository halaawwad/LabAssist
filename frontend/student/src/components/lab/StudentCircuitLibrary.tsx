import { useEffect, useRef, useState } from "react";
import { CircuitBoard, Copy, ArrowUpRight } from "lucide-react";
import type { useProject } from "@/lib/lab/useProject";
import type { CircuitPublication } from "../../../../../shared/contracts/circuits";
import { circuitDataForViewer } from "../../../../../shared/circuits/contracts";
import { CATALOG_MAP } from "@/lib/lab/catalog";
import { useCircuitPictures } from "@/lib/lab/useCircuitPictures";

export function StudentCircuitLibrary({ project: P }: { project: ReturnType<typeof useProject> }) {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<CircuitPublication[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const epoch = useRef(0);
  const lock = useRef(false);
  const find = P.findPublications;
  useEffect(() => {
    const run = ++epoch.current;
    setLoading(true);
    setError("");
    setItems([]);
    setCursor(null);
    const timer = setTimeout(() => {
      void find(search)
        .then((result) => {
          if (run !== epoch.current) return;
          setItems(result.items.filter((p) => p.active));
          setCursor(result.nextCursor);
        })
        .catch(() => {
          if (run === epoch.current) setError("تعذر تحميل دارات الطلاب. أعد المحاولة.");
        })
        .finally(() => {
          if (run === epoch.current) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      epoch.current++;
    };
  }, [search, find]);
  const entries = items.flatMap((p) => {
    try {
      return [{ id: p.id, data: circuitDataForViewer(p.data, P.models, CATALOG_MAP) }];
    } catch {
      return [];
    }
  });
  const pictures = useCircuitPictures(entries);
  async function more() {
    if (!cursor || lock.current) return;
    const run = epoch.current;
    lock.current = true;
    setLoading(true);
    try {
      const result = await find(search, cursor);
      if (run !== epoch.current) return;
      setItems((old) => [
        ...old,
        ...result.items.filter((p) => p.active && !old.some((x) => x.id === p.id)),
      ]);
      setCursor(result.nextCursor);
    } catch {
      if (run === epoch.current) setError("تعذر تحميل المزيد.");
    } finally {
      lock.current = false;
      if (run === epoch.current) setLoading(false);
    }
  }
  async function copy(p: CircuitPublication, allowed: boolean) {
    setError("");
    setNotice("");
    if (P.dirty) {
      setError("احفظ تعديلات الدارة الحالية أولًا. النسخ لا يغيّر الدارة الأصلية.");
      return;
    }
    const ok = await P.command(
      allowed
        ? { action: "fork", id: p.id, requestKey: crypto.randomUUID() }
        : { action: "request-copy", id: p.id },
    );
    if (ok === false) {
      setError("تعذر تنفيذ الطلب. تحقق من الاتصال والصلاحيات ثم أعد المحاولة.");
      return;
    }
    setNotice(
      allowed
        ? "أُضيفت نسخة خاصة بك. تجدها في «نسخي · Copies»؛ لن تظهر للطلاب إلا إذا نشرتها."
        : "أُرسل طلب النسخ لصاحب الدارة.",
    );
  }
  return (
    <section aria-label="Student circuit library" className="student-circuit-library">
      <p>دارات نشرها الطلاب · افتح الأصل للعرض، أو خذ نسخة مستقلة حسب صلاحية النسخ.</p>
      <input
        className="student-circuit-search"
        aria-label="Search student circuits"
        placeholder="ابحث باسم الدارة أو الطالب أو المشروع…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="circuit-folder-grid">
        {items.map((p) => {
          const request = P.workspace?.requests.find(
            (r) => r.publicationId === p.id && r.studentId === P.workspace?.actorId,
          );
          const allowed = p.copyMode === "COPY" || p.archived || request?.status === "APPROVED";
          return (
            <article key={p.id} className="circuit-folder-item student-published-folder">
              <div className="circuit-folder-art">
                <span className="circuit-folder-back" />
                <a
                  className="circuit-folder-paper"
                  href={`/lab?publication=${encodeURIComponent(p.id)}`}
                  data-circuit-picture={p.id}
                  style={{ "--paper": 0, "--papers": 1 } as React.CSSProperties}
                  aria-label={`View ${p.title} by ${p.ownerName}`}
                >
                  <span className="circuit-paper-label">{p.title}</span>
                  {pictures[p.id] ? (
                    <img src={pictures[p.id]} alt="" />
                  ) : (
                    <CircuitBoard size={48} />
                  )}
                  <span className="circuit-card-open">
                    <ArrowUpRight size={14} /> عرض الأصل
                  </span>
                </a>
                <a
                  className="circuit-folder-front"
                  href={`/lab?publication=${encodeURIComponent(p.id)}`}
                >
                  <CircuitBoard />
                  <span>{p.title}</span>
                </a>
              </div>
              <div className="circuit-folder-caption">
                <h2>{p.title}</h2>
              </div>
              <p className="student-circuit-author">
                {p.ownerName} · {p.projectName ?? "Personal"}
              </p>
              <button
                className="tool-btn"
                disabled={P.busy || (!allowed && !!request)}
                onClick={() => void copy(p, allowed)}
              >
                <Copy size={14} />{" "}
                {allowed
                  ? "إضافة نسخة خاصة · Copy"
                  : request
                    ? request.status === "DENIED"
                      ? "طلب النسخ مرفوض"
                      : "طلب النسخ بانتظار الموافقة"
                    : "طلب نسخة من صاحبها"}
              </button>
            </article>
          );
        })}
      </div>
      {loading && <p role="status">جارٍ تحميل دارات الطلاب…</p>}
      {!loading && !items.length && !error && <p>لا توجد دارات منشورة تطابق البحث.</p>}
      {cursor && (
        <button className="tool-btn" disabled={loading} onClick={() => void more()}>
          تحميل المزيد
        </button>
      )}
    </section>
  );
}
