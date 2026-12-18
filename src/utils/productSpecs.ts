import type { Product, ProductVariant } from '../types';

const EXPLICIT_SIZE_TOKEN_RE =
  /(?:^|\b)(?:size|sz|cỡ|freesize|free\s*size)\b|\b\d+(?:[.,]\d+)?\s*(?:g|gr|gram|kg|ml|l|lít|cm|mm|miếng|gói|hộp|túi|chai|cái|set)\b|^(?:xs|s|m|l|xl|xxl|2xl|3xl)$/i;

/**
 * Returns true only when a product variant explicitly defines or names a size / weight / dimension.
 * Pure color or flavor variants (e.g., "#06 Figfig", "Vị Đào") return false so they are not shown as size-based pricing.
 */
export function variantHasExplicitSize(variant: ProductVariant): boolean {
  if (variant.size && variant.size.trim().length > 0) return true;
  const label = (variant.label || '').trim();
  if (!label) return false;
  return EXPLICIT_SIZE_TOKEN_RE.test(label);
}

export function productHasSizePricing(product: Product): boolean {
  return Array.isArray(product.variants) && product.variants.some((v) => variantHasExplicitSize(v));
}
