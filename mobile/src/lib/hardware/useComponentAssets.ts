import { useEffect, useState } from "react";
import type { PartDef } from "@/lib/hardware/catalog";
import { useMarketClient } from "@/lib/market/session";
import { assetOf, bytesToBase64 } from "../../../../shared/lab/componentAsset";

/**
 * Ready-made component models referenced by the generated definitions, fetched from the
 * LabAssist API with the student's session and passed to the WebView viewer as base64.
 * The viewer verifies each SHA-256 before use; any failure keeps the procedural model.
 */
export function useComponentAssets(generated: PartDef[]) {
  const client = useMarketClient();
  const [assets, setAssets] = useState<Record<string, string>>({});
  const wanted = generated
    .map((def) => assetOf((def as { engineering?: unknown }).engineering))
    .filter((asset): asset is NonNullable<typeof asset> => !!asset);
  const key = [...new Set(wanted.map((asset) => asset.sha256))].sort().join(",");
  useEffect(() => {
    const missing = [...new Map(wanted.map((asset) => [asset.sha256, asset.uri])).entries()].filter(([sha]) => !assets[sha]);
    if (!missing.length) return;
    let active = true;
    void Promise.all(
      missing.map(async ([sha, uri]) => {
        try {
          return [sha, bytesToBase64(new Uint8Array(await client.componentAsset(uri)))] as const;
        } catch {
          return null;
        }
      }),
    ).then((loaded) => {
      const found = loaded.filter((item): item is readonly [string, string] => !!item);
      if (active && found.length) setAssets((old) => ({ ...old, ...Object.fromEntries(found) }));
    });
    return () => {
      active = false;
    };
    // `key` captures the set of wanted assets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, key]);
  return assets;
}
