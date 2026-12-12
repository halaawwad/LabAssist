import { useState } from "react";
import { Linking, View } from "react-native";
import { AppText, Button } from "@/components";
import { Field, useCopy } from "@/components/MobileKit";
import { useMarketClient } from "@/lib/market/session";
import { useDebouncedValue, useMarketResource, usePagedResource } from "@/lib/market/useMarketData";
import type { FinanceBom } from "../../../shared/contracts/project-finance";
export function BomPlanningControls({
  part,
  disabled,
  onReplace,
  onShop,
}: {
  part: FinanceBom;
  disabled: boolean;
  onReplace: (key: string) => Promise<boolean>;
  onShop: (variant: string, shop: "TECHNOLAB" | "PIC_INDUSTRIAL") => Promise<boolean>;
}) {
  const t = useCopy();
  const client = useMarketClient();
  const [mode, setMode] = useState<"" | "replace" | "shop">("");
  const [search, setSearch] = useState("");
  const [variant, setVariant] = useState("");
  const settled = useDebouncedValue(search.trim());
  const parts = usePagedResource(
    `replacement|${mode}|${settled}`,
    mode === "replace" && settled.length >= 2
      ? (cursor, signal) => client.parts({ search: settled, cursor, limit: 20 }, signal)
      : null,
    client,
  );
  const variants = usePagedResource(
    `bom-variants|${mode}|${part.catalogKey}`,
    mode === "shop" && part.catalogKey
      ? (cursor, signal) => client.variants(part.catalogKey!, { cursor, limit: 50 }, signal)
      : null,
    client,
  );
  const prices = useMarketResource(
    `bom-prices|${mode}|${variant}`,
    mode === "shop" && variant
      ? (signal) => client.shopPrices({ variantId: variant, quantity: 1 }, signal)
      : null,
    client,
  );
  return (
    <View style={{ gap: 8 }}>
      {!!part.preferredShop && (
        <>
          <AppText>
            {t("Selected reference", "السعر المرجعي المختار")}: {part.preferredShop}{" "}
            {part.referencePriceObservedAt
              ? `· ${new Date(part.referencePriceObservedAt).toLocaleDateString()}`
              : ""}
          </AppText>
          {!!part.referencePriceUrl && (
            <Button
              title={t("Open shop", "فتح المتجر")}
              variant="ghost"
              onPress={() => void Linking.openURL(part.referencePriceUrl!)}
            />
          )}
        </>
      )}
      <Button
        title={t("Replace remaining", "استبدال الكمية المتبقية")}
        variant="ghost"
        disabled={disabled || part.missingQuantity === 0}
        onPress={() => setMode(mode === "replace" ? "" : "replace")}
      />
      <Button
        title={t("Choose shop", "اختيار المتجر")}
        variant="ghost"
        disabled={disabled || !part.catalogKey}
        onPress={() => setMode(mode === "shop" ? "" : "shop")}
      />
      {mode === "replace" && (
        <>
          <Field
            label={t("Find replacement", "ابحث عن بديل")}
            value={search}
            onChangeText={setSearch}
          />
          {parts.items.map((p) => (
            <Button
              key={p.key}
              title={`${p.nameEn} · ${p.key}`}
              disabled={disabled}
              onPress={() =>
                void onReplace(p.key).then((ok) => {
                  if (ok) setMode("");
                })
              }
            />
          ))}
          {!!parts.nextCursor && (
            <Button title={t("More results", "المزيد")} onPress={parts.loadMore} />
          )}
          <AppText>
            {t(
              "Only the remaining quantity is replaced; purchase history is preserved.",
              "تستبدل الكمية المتبقية فقط ويحفظ سجل المشتريات.",
            )}
          </AppText>
        </>
      )}
      {mode === "shop" && (
        <>
          {variants.items
            .filter((v) => v.exact)
            .map((v) => (
              <Button
                key={v.id}
                variant={variant === v.id ? "primary" : "ghost"}
                title={[v.manufacturer, v.modelNumber, v.packageOrRevision]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() => setVariant(v.id)}
              />
            ))}
          {!!variants.nextCursor && (
            <Button title={t("More variants", "المزيد")} onPress={variants.loadMore} />
          )}
          {prices.data?.localShops.map((offer) => (
            <View key={offer.shop}>
              <AppText>
                {offer.shop}: {offer.price ?? "—"} {offer.currency ?? ""}{" "}
                {offer.observedAt ? `· ${new Date(offer.observedAt).toLocaleDateString()}` : ""}
              </AppText>
              <Button
                title={t("Select shop", "اختيار المتجر")}
                disabled={disabled || !offer.price}
                onPress={() =>
                  void onShop(variant, offer.shop).then((ok) => {
                    if (ok) setMode("");
                  })
                }
              />
            </View>
          ))}
          <AppText>
            {t(
              "Only stored single-unit prices in the project currency can be selected.",
              "يمكن اختيار سعر الوحدة المحفوظ بعملة المشروع فقط.",
            )}
          </AppText>
        </>
      )}
    </View>
  );
}
