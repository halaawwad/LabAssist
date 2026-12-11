import { Linking, View } from "react-native";
import { AppText, Button } from "@/components";
import { useCopy } from "@/components/MobileKit";
import { useMarketClient } from "@/lib/market/session";
import { useMarketResource, usePagedResource } from "@/lib/market/useMarketData";
import { MarketState, More } from "./MarketState";
import { ExactShopPrices } from "./ShopPrices";
import { useState } from "react";
import { authClient } from "@/features/auth/client";
import { hasStoredLocalPrice } from "../../../../shared/project-work/localPriceAvailability";
import {
  dimensionsQualifier,
  formatDimensionsMm,
  generatedIdentityText,
  generatedVerificationLabel,
  isVerifiedGenerated,
  normalizeGeneratedDefinition,
} from "../../../../shared/lab/generatedComponent";
import { LabView } from "@/components/LabView";
export function ApiPartDetails({ partKey }: { partKey: string }) {
  const t = useCopy(),
    client = useMarketClient();
  const [estimate, setEstimate] = useState("");
  const [estimating, setEstimating] = useState(false);
  async function estimateGlobal() {
    setEstimating(true);
    setEstimate("");
    try {
      if (await hasStoredLocalPrice(client, partKey)) {
        setEstimate(t("A local reference price is available above.", "يوجد سعر مرجعي محلي أعلاه."));
        return;
      }
      const response = await authClient.authorizedRequest<{
        estimates: { low: number; high: number; estimatedAt: string }[];
      }>("/project-analysis/price-estimates", "POST", { catalogKeys: [partKey], missingNames: [] });
      const value = response.estimates[0];
      setEstimate(
        value
          ? `${t("Estimated Global Price (component level; not variant-specific)", "السعر العالمي التقديري للمكون وليس لإصدار محدد")}: ${value.low.toFixed(2)}–${value.high.toFixed(2)} ILS · ${new Date(value.estimatedAt).toLocaleDateString()}`
          : t("Estimated Global Price unavailable.", "السعر العالمي التقديري غير متوفر."),
      );
    } catch {
      setEstimate(
        t(
          "Estimated Global Price unavailable. Try again.",
          "السعر العالمي التقديري غير متوفر. حاول مجدداً.",
        ),
      );
    } finally {
      setEstimating(false);
    }
  }
  const detail = useMarketResource(
    `part:${partKey}`,
    (signal) => client.part(partKey, signal),
    client,
  );
  const pins = usePagedResource(
    `pins:${partKey}`,
    (cursor, signal) => client.pins(partKey, { limit: 30, cursor }, signal),
    client,
  );
  const docs = usePagedResource(
    `docs:${partKey}`,
    (cursor, signal) => client.documents(partKey, { limit: 20, cursor }, signal),
    client,
  );
  return (
    <View style={{ gap: 12 }}>
      <MarketState status={detail.status} message={detail.message} retry={detail.retry} />
      {detail.data && (
        <>
          <AppText weight="semibold">
            {detail.data.nameEn} · {detail.data.nameAr}
          </AppText>
          <AppText>{detail.data.description}</AppText>
          {detail.data.guides.map(guide => <View key={`${guide.language}-${guide.version}`}>
            {typeof guide.content["intro"] === "string" && <AppText>{guide.content["intro"]}</AppText>}
            {Array.isArray(guide.content["steps"]) && guide.content["steps"].filter((step): step is string => typeof step === "string").map((step, index) => <AppText key={index}>• {step}</AppText>)}
          </View>)}
          <AppText>
            {t("Typical supply", "جهد التغذية")}:{" "}
            {detail.data.typicalSupplyVoltage == null || Number(detail.data.typicalSupplyVoltage) <= 0
              ? t("Unknown", "غير معروف")
              : `${detail.data.typicalSupplyVoltage} V`}
          </AppText>
        </>
      )}
      <ExactShopPrices key={partKey} partKey={partKey} />
      {!!detail.data?.generated && (
        <>
          {/* The stored model, exactly as the 3D Lab loads it; nothing is generated here. */}
          {detail.data.generated.id === detail.data.key && (
            <LabView
              key={detail.data.key}
              nodes={[{ model: detail.data.key, x: 0, z: 0 }]}
              generated={[normalizeGeneratedDefinition(detail.data.generated)]}
              height={260}
              preview
            />
          )}
          <AppText>
            {isVerifiedGenerated((detail.data.generated as { verification?: unknown }).verification)
              ? t(
                  "AI-generated model. Check pin functions before wiring.",
                  "نموذج مولد بالذكاء الاصطناعي. تحقق من وظائف الأطراف قبل التوصيل.",
                )
              : t(
                  "AI-generated information and pinout are unverified.",
                  "معلومات وأطراف مولدة بالذكاء الاصطناعي وغير متحققة.",
                )}
          </AppText>
          <AppText>Verification: {generatedVerificationLabel((detail.data.generated as { verification?: unknown }).verification)}</AppText>
          <AppText>Description: {detail.data.generated.information.whatItIs || "Unknown"}</AppText>
          <AppText>Physical form: {detail.data.generated.spec?.physical?.modelType || "Unknown"}{isVerifiedGenerated((detail.data.generated as { verification?: unknown }).verification) ? "" : " (unverified)"}</AppText>
          <AppText>Dimensions (W × D × H): {formatDimensionsMm(detail.data.generated.spec?.physical?.dimensionsMm) ? `${formatDimensionsMm(detail.data.generated.spec?.physical?.dimensionsMm)} (${dimensionsQualifier(detail.data.generated)})` : "Unknown"}</AppText>
          <AppText>Connectors: {detail.data.generated.spec?.physical?.connectors.map(c => `${c.type}: ${c.location}`).join(", ") || "Unknown"}</AppText>
          {!!generatedIdentityText(detail.data.generated.exactIdentity) && <AppText>Identity{isVerifiedGenerated((detail.data.generated as { verification?: unknown }).verification) ? "" : " (unverified)"}: {generatedIdentityText(detail.data.generated.exactIdentity)}</AppText>}
          {detail.data.generated.technicalDetails?.length ? detail.data.generated.technicalDetails.map((item,index) => <View key={index}><AppText>{item.label}: {item.value} (unverified)</AppText><Button title="View source" size="sm" variant="ghost" onPress={() => void Linking.openURL(item.sourceUrl)} /></View>) : <AppText>Current, power, protocols and wiring instructions: Unknown</AppText>}
          {!!detail.data.generated.sources?.image && <Button title="Reference image (unverified)" size="sm" variant="ghost" onPress={() => void Linking.openURL(detail.data!.generated!.sources!.image)} />}
          <AppText>{detail.data.generated.information.typicalUse}</AppText>
          <AppText>{detail.data.generated.information.voltage}</AppText>
          <AppText>{detail.data.generated.information.safetyNotes.join(" ")}</AppText>
        </>
      )}
      <Button
        title={
          estimating
            ? t("Checking…", "جارٍ التحقق…")
            : t("Check Estimated Global Price", "تحقق من السعر العالمي التقديري")
        }
        disabled={estimating}
        variant="ghost"
        onPress={() => void estimateGlobal()}
      />
      {!!estimate && <AppText>{estimate}</AppText>}
      <AppText variant="heading">{t("Catalog pins", "أطراف الكتالوج")}</AppText>
      <AppText variant="caption">
        {t(
          "Pin data is unknown or unverified; wiring safety has not been evaluated. Check the original pinout and datasheet.",
          "بيانات الأطراف غير معروفة أو غير متحقق منها؛ لم تُقيّم سلامة التوصيل. راجع مخطط الأطراف ونشرة البيانات الأصلية.",
        )}
      </AppText>
      <MarketState status={pins.status} message={pins.message} retry={pins.retry} />
      {pins.status === "ready" && !pins.items.length && (
        <AppText>{t("No pins", "لا توجد أطراف")}</AppText>
      )}
      {pins.items.map((p) => (
        <AppText key={p.id}>
          {p.name} ·{" "}
          {p.voltage.value == null
            ? t("voltage unknown", "الجهد غير معروف")
            : `${p.voltage.value} V (${t("unverified", "غير متحقق")})`}
          {p.functions.value ? ` · ${p.functions.value} (${t("unverified", "غير متحقق")})` : ""}
        </AppText>
      ))}
      <More
        next={pins.nextCursor}
        loading={pins.loadingMore}
        error={pins.moreError}
        load={pins.loadMore}
      />
      <AppText variant="heading">{t("Catalog documents", "وثائق الكتالوج")}</AppText>
      <MarketState status={docs.status} message={docs.message} retry={docs.retry} />
      {docs.status === "ready" && !docs.items.length && (
        <AppText>{t("No documents", "لا توجد وثائق")}</AppText>
      )}
      {docs.items.map((d) => (
        <View key={d.url} style={{ gap: 4 }}>
          <AppText>
            {d.title} · {d.publisher} ·{" "}
            {d.sourceVerifiedAt ? d.sourceVerifiedAt : t("unverified", "غير متحقق")}
          </AppText>
          <AppText>{d.note}</AppText>
          <Button
            title={t("Open document", "فتح الوثيقة")}
            variant="ghost"
            onPress={() => {
              void Linking.openURL(d.url).catch(() => {});
            }}
          />
        </View>
      ))}
      <More
        next={docs.nextCursor}
        loading={docs.loadingMore}
        error={docs.moreError}
        load={docs.loadMore}
      />
    </View>
  );
}
