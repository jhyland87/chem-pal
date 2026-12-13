declare global {
  /** One product in a Fichema (PrestaShop) search response. */
  interface FichemaProduct {
    /** The store's product id, e.g. "721". */
    id_product: string | number;
    /** Product name with its pack size, e.g. "Kyselina vinná 0,1 kg (hroznová, E334)". */
    name: string;
    /** Price in CZK including VAT, e.g. 59. */
    price_amount: number;
    /** Product page URL. */
    url: string;
    /** The store's reference code, e.g. "04156". */
    reference?: string | null;
    /** Short product description as HTML. */
    description_short?: string | null;
    /** The product's main image in each of the store's sizes. */
    cover?: {
      bySize?: Record<string, { url?: string }>;
    } | null;
  }

  /** A Fichema search response page. */
  interface FichemaSearchResponse {
    /** The products on this page, twelve at most. */
    products: FichemaProduct[];
    pagination: {
      /** The number of products matching the search; null when there are none. */
      total_items?: string | number | null;
    };
  }

  /** The PrestaShop product `refresh` response for one product. */
  interface FichemaProductRefresh {
    /** HTML fragment holding the product's price as schema.org microdata. */
    product_prices: string;
    /** The product's current URL, whose slug follows the product name. */
    product_url?: string;
  }
}

// This export is needed to make the file a module
export {};
