import type { PartDef } from "@/lib/hardware/catalog";
import { useEffect, useMemo, useRef, useState } from "react";
import { labHTML } from "@/lib/labViewer.generated";
import { useComponentAssets } from "@/lib/hardware/useComponentAssets";
import type { Circuit } from "@/domain/workspace";
type Nodes = Circuit["versions"][number]["nodes"];
type Wires = Circuit["versions"][number]["wires"];
export function LabView({
  nodes,
  wires = [],
  height = 320,
  generated = [],
  preview = false,
  selected = [],
  onPinPress,
}: {
  nodes: Nodes;
  wires?: Wires;
  height?: number;
  generated?: PartDef[];
  preview?: boolean;
  /** Terminals highlighted in the scene (touch selection). */
  selected?: { node: number; pin: number }[];
  /** Called when the student taps a terminal in the 3D view. */
  onPinPress?: (node: number, pin: number) => void;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  // A stable key, so a new but equal selection array does not rebuild the scene.
  const selectedKey = JSON.stringify(selected);
  // Verified ready-made models for generated parts (procedural until they arrive).
  const assets = useComponentAssets(generated);
  const pressRef = useRef(onPinPress);
  useEffect(() => {
    pressRef.current = onPinPress;
  }, [onPinPress]);
  const html = useMemo(
    () =>
      labHTML.replace(
        "<body>",
        '<body><script>window.ReactNativeWebView={postMessage:function(data){parent.postMessage({channel:"labassist-model",data:data},"*")}};<\/script>',
      ),
    [],
  );
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== ref.current?.contentWindow || event.data?.channel !== "labassist-model")
        return;
      try {
        const message = JSON.parse(event.data.data);
        if (message.type === "ready") setReady(true);
        if (message.type === "pin" && Number.isInteger(message.node) && Number.isInteger(message.pin))
          pressRef.current?.(message.node, message.pin);
      } catch {
        /* Ignore non-viewer messages. */
      }
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  useEffect(() => {
    if (ready)
      ref.current?.contentWindow?.postMessage(
        JSON.stringify({ type: "scene", nodes, wires, generated, assets, preview, selected: JSON.parse(selectedKey) }),
        "*",
      );
  }, [ready, nodes, wires, generated, assets, preview, selectedKey]);
  return (
    <iframe
      ref={ref}
      title="Interactive component model"
      srcDoc={html}
      sandbox="allow-scripts"
      style={{
        width: "100%",
        height,
        border: 0,
        borderRadius: 22,
        background: "#eef1e9",
        display: "block",
      }}
    />
  );
}
