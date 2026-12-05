export async function hasStoredLocalPrice(client: { variants: (key: string, q: any) => Promise<any>; shopPrices: (q: any) => Promise<any> }, key: string) {
  let cursor: string | null = null;
  do {
    const page = await client.variants(key, { limit: 100, cursor });
    for (const variant of page.items.filter((item: any) => item.exact)) {
      const comparison = await client.shopPrices({ variantId: variant.id, quantity: 1 });
      if (comparison.localShops.some((row: any) => row.priceStatus === "PRICE_FOUND" && row.price != null)) return true;
    }
    cursor = page.nextCursor;
  } while (cursor);
  return false;
}
