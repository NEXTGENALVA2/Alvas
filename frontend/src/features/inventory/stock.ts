import { useApi } from "@/lib/query";
import type { Outlet, Product, StockLevels, Variant } from "@/lib/types";

/** Cached data that shows stock. */
export const STOCK_DATA = ["products", "stock", "locations"];
export const STOCK_REASONS = ["Goods received", "Damaged", "Counted, correcting", "Returned by customer", "Gift or sample", "Lost"];

export const useProducts = () => useApi<Product[]>("/products");
export const useOutlets = () => useApi<Outlet[]>("/locations", { staleTime: 60_000 });

/** Units at each outlet. Stock that was never split belongs to the main outlet. */
export function levelsOf(product: Product, variant: Variant | undefined, outlets: Outlet[]): StockLevels {
  const split = Object.keys(product.levels).length > 0 || product.variants.some((v) => Object.keys(v.levels).length > 0);
  if (split) return (variant ?? product).levels;
  const main = outlets.find((o) => o.isDefault) ?? outlets[0];
  return main ? { [main.id]: (variant ?? product).stock } : {};
}
