import { useEffect, useState } from "react";
import type { LabEngine } from "./engine";
import type { CircuitData } from "./types";
type Entry = { id: string; data: CircuitData };
// Content-addressed and bounded: filtering, hover, and revisiting never rebuild identical graphs.
const cache = new Map<string, string>();
function remember(key: string, image: string) {
  cache.delete(key);
  cache.set(key, image);
  if (cache.size > 96) cache.delete(cache.keys().next().value!);
}
const idle = () =>
  new Promise<void>((resolve) => {
    if ("requestIdleCallback" in window)
      window.requestIdleCallback(() => resolve(), { timeout: 700 });
    else setTimeout(resolve, 32);
  });
export function useCircuitPictures(entries: Entry[]) {
  const [images, setImages] = useState<Record<string, string>>({});
  const key = JSON.stringify(entries);
  useEffect(() => {
    let cancelled = false,
      working = false,
      engine: LabEngine | undefined,
      host: HTMLDivElement | undefined;
    const entries = JSON.parse(key) as Entry[],
      byId = new Map(entries.map((e) => [e.id, e])),
      queued = new Set<string>(),
      queue: Entry[] = [];
    const publish = (entry: Entry, image: string) => {
      if (!cancelled)
        setImages((old) => (old[entry.id] === image ? old : { ...old, [entry.id]: image }));
    };
    async function drain() {
      if (working) return;
      working = true;
      try {
        while (queue.length && !cancelled) {
          await idle();
          if (cancelled) break;
          const entry = queue.shift()!,
            fingerprint = JSON.stringify(entry.data),
            cached = cache.get(fingerprint);
          if (cached) {
            publish(entry, cached);
            continue;
          }
          if (!engine) {
            const { LabEngine } = await import("./engine");
            if (cancelled) break;
            host = document.createElement("div");
            host.style.cssText =
              "position:fixed;left:-10000px;top:0;width:420px;height:250px;pointer-events:none";
            document.body.append(host);
            engine = new LabEngine(
              host,
              {
                onSelect: () => {},
                onMovePart: () => {},
                onConnect: () => {},
                onPinInfo: () => {},
                onDropPart: () => {},
                onWireCtrl: () => {},
              },
              { thumbnail: true },
            );
            engine.setGrid(false);
          }
          // Reuse unchanged component geometry between versions; no clear/rebuild of the entire circuit.
          engine.setData(entry.data, null, new Set());
          engine.resetView();
          const image = engine.captureThumbnail();
          remember(fingerprint, image);
          publish(entry, image);
        }
      } catch {
        /* A missing preview must never block opening a saved circuit. */
      } finally {
        engine?.dispose();
        engine = undefined;
        host?.remove();
        host = undefined;
        working = false;
      }
    }
    const enqueue = (id: string) => {
      const entry = byId.get(id);
      if (!entry || queued.has(id)) return;
      queued.add(id);
      queue.push(entry);
      void drain();
    };
    const targets = [...document.querySelectorAll<HTMLElement>("[data-circuit-picture]")];
    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(
            (rows) => {
              for (const row of rows)
                if (row.isIntersecting) {
                  enqueue((row.target as HTMLElement).dataset["circuitPicture"]!);
                  observer?.unobserve(row.target);
                }
            },
            { rootMargin: "180px" },
          )
        : undefined;
    for (const target of targets) {
      if (observer) observer.observe(target);
      else enqueue(target.dataset["circuitPicture"]!);
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
      engine?.dispose();
      engine = undefined;
      host?.remove();
    };
  }, [key]);
  return images;
}
