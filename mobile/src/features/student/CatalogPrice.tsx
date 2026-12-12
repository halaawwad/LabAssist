import { useState } from "react";
import { Linking, View } from "react-native";
import { AppText, Button } from "@/components";
import { Chips, useCopy } from "@/components/MobileKit";
import { useMarketClient } from "@/lib/market/session";
import { useMarketResource, usePagedResource } from "@/lib/market/useMarketData";
import { authClient } from "@/features/auth/client";

type Estimate = { id: string; low: number; high: number; estimatedAt: string };
export function CatalogPrice({ partKey }: { partKey: string }) {
  const client = useMarketClient(), t = useCopy();
  const [chosen, setChosen] = useState(""), [created, setCreated] = useState<Estimate | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(false);
  const variants = usePagedResource(`spotlight:${partKey}`, (cursor, signal) => client.variants(partKey, {limit:50,cursor}, signal), client);
  const exact = variants.items.filter(v => v.exact);
  const variantId = chosen || (!variants.nextCursor && exact.length === 1 ? exact[0]!.id : "");
  const prices = useMarketResource(`spotlight-price:${variantId}`, variantId ? signal => client.shopPrices({variantId,quantity:1},signal) : null, client);
  const localRows = (prices.data?.variantId === variantId ? prices.data.localShops : []).filter(p => p.priceStatus === "PRICE_FOUND" && p.price !== null && !!p.currency && Number.isFinite(Number(p.price)) && Number(p.price) >= 0);
  const currencies = new Set(localRows.map(p => p.currency));
  const local = currencies.size === 1 ? [...localRows].sort((a,b) => Number(a.price) - Number(b.price))[0] : undefined;
  const hasLocal = localRows.length > 0;
  const identity = variantId ? `variant:${variantId}` : !exact.length && !variants.nextCursor ? `catalog:${partKey}` : "";
  const stored = useMarketResource(`stored-estimate:${identity}:${variants.status}:${prices.status}:${hasLocal}`, identity && variants.status === "ready" && (!variantId || prices.status === "ready") && !hasLocal ? () => authClient.authorizedRequest<{estimate:Estimate | null}>(`/project-analysis/price-estimates/stored?identity=${encodeURIComponent(identity)}`) : null, client);
  const estimate = created?.id === identity ? created : stored.data?.estimate?.id === identity ? stored.data.estimate : null;
  return <View style={{gap:8}}>
    {exact.length > 1 && <><AppText>{t("Exact identity", "الهوية الدقيقة")}</AppText><Chips value={chosen} onChange={id=>{setChosen(id);setCreated(null)}} options={exact.map(v=>({id:v.id,label:[v.manufacturer,v.modelNumber,v.packageOrRevision].filter(Boolean).join(" · ")}))}/></>}
    {!!variants.nextCursor && <Button title={t("Load more variants", "تحميل المزيد")} variant="ghost" onPress={variants.loadMore}/>}
    {currencies.size > 1 && <AppText>{t("Local prices use different currencies; see comparison.", "Local prices use different currencies; see comparison.")}</AppText>}
    {local && <Button title={`${Number(local.price).toFixed(2)} ${local.currency} · ${local.shop === "TECHNOLAB" ? "Technolab" : "PIC Industrial"}`} variant="ghost" onPress={()=>void Linking.openURL(local.sourceUrl || (local.shop === "TECHNOLAB" ? "https://technolab.ps/" : "https://picindustrial.com.ps/"))}/>}
    {!hasLocal && estimate && <AppText tone="primary">{t("Estimated Global Price", "السعر العالمي التقديري")}: {estimate.low.toFixed(2)}–{estimate.high.toFixed(2)} ILS</AppText>}
    {!hasLocal && identity && stored.status === "ready" && !estimate && <Button title={t("Check Estimated Global Price", "تحقق من السعر العالمي التقديري")} variant="ghost" disabled={busy} onPress={()=>{setBusy(true);setError(false);void authClient.authorizedRequest<{estimates:Estimate[]}>("/project-analysis/price-estimates","POST",{catalogKeys:variantId?[]:[partKey],missingNames:[],variantIds:variantId?[variantId]:[]}).then(r=>setCreated(r.estimates[0] ?? null)).catch(()=>setError(true)).finally(()=>setBusy(false));}}/>}
    {(error || variants.status === "error" || prices.status === "error" || stored.status === "error") && <AppText>{t("Price unavailable.", "السعر غير متاح.")}</AppText>}
  </View>;
}
