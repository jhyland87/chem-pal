declare global {
  /**
   * One product in a Home Science Tools search response. The search service returns every value
   * as a string, numbers included.
   */
  interface HomeScienceToolsItem {
    /** The store's product id, e.g. "14843". */
    uid: string;
    /** The stock-keeping unit, e.g. "CH-NACL". */
    sku: string;
    /** Product name, ending in the pack size, e.g. "Sodium Chloride, 30 g". */
    name: string;
    /** Price in USD, e.g. "4.5". */
    price: string;
    /** Product page path, e.g. "/product/sodium-chloride/". */
    url: string;
    /** Top-level category, e.g. "Chemistry". */
    category?: string;
    /** "1" when the product is in stock. */
    ss_in_stock?: string;
    /** One-paragraph product summary, entity-encoded. */
    custom_short_description?: string;
    /** Small product image URL. */
    thumbnailImageUrl?: string;
    /** Average review score, e.g. "4.96". */
    rating?: string;
    /** Number of reviews, e.g. "49". */
    ratingCount?: string;
  }

  /** A Home Science Tools search response. */
  interface HomeScienceToolsSearchResponse {
    /** The products on this page of results. */
    results: HomeScienceToolsItem[];
  }
}

// This export is needed to make the file a module
export {};
