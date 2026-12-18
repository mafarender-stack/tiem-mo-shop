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

export interface ProductStockDisplay {
  isOutOfStock: boolean;
  isLowStock: boolean;
  label: string;
  shortLabel: string;
  cls: 'is-in-stock' | 'is-low-stock' | 'is-pick' | 'is-out';
  maxOrderQty: number;
}

export function getProductStockDisplay(product: Product): ProductStockDisplay {
  const qty =
    product.stockQty === null || product.stockQty === undefined
      ? null
      : Math.max(0, Math.round(Number(product.stockQty)));

  if (product.stockStatus === 'out_of_stock' || qty === 0) {
    return {
      isOutOfStock: true,
      isLowStock: false,
      label: 'Hết hàng',
      shortLabel: 'Hết hàng',
      cls: 'is-out',
      maxOrderQty: 1,
    };
  }

  if (product.stockStatus === 'in_stock') {
    if (qty !== null && qty <= 3) {
      return {
        isOutOfStock: false,
        isLowStock: true,
        label: `Sắp hết · Còn ${qty}`,
        shortLabel: `Còn hàng (SL: ${qty})`,
        cls: 'is-low-stock',
        maxOrderQty: qty,
      };
    }
    if (qty !== null) {
      return {
        isOutOfStock: false,
        isLowStock: false,
        label: `Còn hàng · SL: ${qty}`,
        shortLabel: `Còn hàng (SL: ${qty})`,
        cls: 'is-in-stock',
        maxOrderQty: Math.min(20, qty),
      };
    }
    return {
      isOutOfStock: false,
      isLowStock: false,
      label: 'Còn hàng · Giao ngay',
      shortLabel: 'Còn hàng',
      cls: 'is-in-stock',
      maxOrderQty: 20,
    };
  }

  // 'pick'
  if (qty !== null && qty > 0) {
    return {
      isOutOfStock: false,
      isLowStock: qty <= 3,
      label: `Nhận pick · Còn ${qty} suất`,
      shortLabel: `Nhận pick (SL: ${qty})`,
      cls: qty <= 3 ? 'is-low-stock' : 'is-pick',
      maxOrderQty: Math.min(20, qty),
    };
  }
  return {
    isOutOfStock: false,
    isLowStock: false,
    label: 'Còn nhận pick · 7–14 ngày',
    shortLabel: 'Nhận pick',
    cls: 'is-pick',
    maxOrderQty: 20,
  };
}
