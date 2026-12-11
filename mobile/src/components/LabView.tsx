import type { PartDef } from "@/lib/hardware/catalog";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { WebView } from "react-native-webview";
import { AppText } from "@/components";
import { colors } from "@/theme";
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
  const ref = useRef<WebView<unknown>>(null);
  const [ready, setReady] = useState(false);
  // A stable key, so a new but equal selection array does not rebuild the scene.
  const selectedKey = JSON.stringify(selected);
  // Verified ready-made models for generated parts (procedural until they arrive).
  const assets = useComponentAssets(generated);
  const [error, setError] = useState("");
  useEffect(() => {
    if (ready)
      ref.current?.postMessage(
        JSON.stringify({ type: "scene", nodes, wires, generated, assets, preview, selected: JSON.parse(selectedKey) }),
      );
  }, [nodes, wires, generated, assets, preview, selectedKey, ready]);
  return (
    <View
      style={{ height, borderRadius: 22, overflow: "hidden", backgroundColor: colors.primaryWash }}
    >
      {error ? (
        <AppText tone="danger">{error}</AppText>
      ) : (
        <WebView<unknown>
          ref={ref}
          source={{ html: labHTML, baseUrl: "https://labassist.invalid/" }}
          originWhitelist={["https://labassist.invalid"]}
          onShouldStartLoadWithRequest={(request) =>
            request.url === "about:blank" || request.url === "https://labassist.invalid/"
          }
          javaScriptEnabled
          scrollEnabled={false}
          onMessage={(event) => {
            try {
              const message = JSON.parse(event.nativeEvent.data);
              if (message.type === "ready") setReady(true);
              if (message.type === "error") setError(message.message);
              if (message.type === "pin" && Number.isInteger(message.node) && Number.isInteger(message.pin))
                onPinPress?.(message.node, message.pin);
            } catch {
              setError("Unable to read the 3D viewer response.");
            }
          }}
          onError={() => setError("Could not load the 3D viewer.")}
          style={{ backgroundColor: "transparent" }}
        />
      )}
    </View>
  );
}
