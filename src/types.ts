export interface ShopInfo {
  name: string;
  handle?: string;
  instagramHandle?: string;
  instagramUrl?: string;
  instagramQrImage?: string;
  logoImage?: string;
  avatarImage?: string;
  heroImage?: string;
  heroImagePosition?: string;
  tagline: string;
  zaloPhone: string;
  zaloDisplay: string;
  hours: string;
  hoursWeekday?: string;
  hoursWeekend?: string;
  location: string;
  contactNote?: string;
  greeting: string;
  externalOrderUrl?: string;
  krwRate?: number;
  pickFeePercent?: number;
  pickFixedFee?: number;
  promoBannerEnabled?: boolean;
  promoBannerText?: string;
  cutoffEnabled?: boolean;
  cutoffWeekday?: number;
  cutoffHour?: number;
  cutoffLabel?: string;
  quickReplies?: string[];
  vacationEnabled?: boolean;
  vacationMessage?: string;
  krwMargin?: number;
  perkEnabled?: boolean;
  perkThreshold?: number;
  perkLabel?: string;
  proofGallery?: ProofGalleryItem[];
}

export type ProductStockStatus = 'pick' | 'in_stock' | 'out_of_stock';

export interface ProductVariant {
  id: string;
  label: string;
  size?: string;
  price?: number;
}

export interface ProofGalleryItem {
  id: string;
  imageUrl: string;
  caption: string;
  storeName: string;
  dateLabel: string;
}

export interface ComboProductSummary {
  id: string;
  name: string;
  category: string;
  price: number;
  priceMin?: number;
  priceMax?: number;
  image: string;
  unit?: string;
}

export interface GiftCombo {
  id: string;
  name: string;
  tagline: string;
  description: string;
  productIds: string[];
  products: ComboProductSummary[];
  originalPrice: number;
  comboPriceMin: number;
  comboPriceMax: number;
  badge: string;
  imageUrl: string;
  isActive: boolean;
  sortOrder?: number;
}

export interface CustomerOrder {
  id: number;
  orderCode: string;
  customerName: string;
  address: string;
  phone: string;
  customerIg: string;
  productName: string;
  note?: string;
  status: string;
  sheetSynced: boolean;
  sheetError?: string;
  createdAt: string;
}

export type SeasonId = 'christmas' | 'new_year' | 'spring' | 'summer' | 'autumn';
export type SeasonMode = 'auto' | SeasonId;

export type StoreId = string;

export interface CategoryItem {
  id: string;
  label: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  priceMin?: number;
  priceMax?: number;
  stores?: StoreId[];
  unit: string;
  badge?: string;
  shortDesc: string;
  description: string;
  details: string[];
  tags: string[];
  image: string;
  images?: string[];
  stockStatus?: ProductStockStatus;
  stockQty?: number | null;
  isRealPhoto?: number;
  variants?: ProductVariant[];
  shelfLife?: string;
  dimensions?: string;
  viewCount?: number;
  isActive?: boolean;
  isCustomPick?: boolean;
  customStoreName?: string;
}

export interface ShopData {
  shop: ShopInfo;
  categories: CategoryItem[];
  products: Product[];
  combos?: GiftCombo[];
}

export interface InquiryItem {
  product: Product;
  quantity: number;
}

export interface AiVisualImage {
  url: string;
  caption: string;
  source?: string;
}

export interface AiImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  visualMeta: string;
}

export interface AiDocumentAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  textContent?: string;
  base64Data?: string;
}

export interface AiAfterPreview {
  url: string;
  caption: string;
  isAiEdited: boolean;
}

export interface AiStatusResponse {
  ok: boolean;
  allow_paid_overage: boolean;
  active_provider: string;
  active_provider_name: string;
  active_model: string;
  providers: Array<{
    id: string;
    display_name: string;
    model: string;
    callable: boolean;
    reason: string;
  }>;
}

export type StoreZone = 'shop' | 'combos' | 'calculator' | 'ai' | 'order';
