export interface ShopInfo {
  name: string;
  tagline: string;
  zaloPhone: string;
  zaloDisplay: string;
  hours: string;
  location: string;
  greeting: string;
}

export interface CategoryItem {
  id: string;
  label: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  unit: string;
  badge?: string;
  shortDesc: string;
  description: string;
  details: string[];
  tags: string[];
  image: string;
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
