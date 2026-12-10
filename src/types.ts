export interface ShopInfo {
  name: string;
  handle?: string;
  instagramHandle?: string;
  instagramUrl?: string;
  instagramQrImage?: string;
  tagline: string;
  zaloPhone: string;
  zaloDisplay: string;
  hours: string;
  hoursWeekday?: string;
  hoursWeekend?: string;
  location: string;
  greeting: string;
  sheetsWebhookUrl?: string;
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

export type StoreId =
  | 'daiso'
  | 'oliveyoung'
  | 'artbox'
  | 'lottemart'
  | 'emart'
  | 'clue'
  | 'ost'
  | 'butter'
  | 'musinsa'
  | 'spao';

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
  isActive?: boolean;
  isCustomPick?: boolean;
  customStoreName?: string;
}

export interface ShopData {
  shop: ShopInfo;
  categories: CategoryItem[];
  products: Product[];
}

export interface InquiryItem {
  product: Product;
  quantity: number;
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
