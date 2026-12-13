declare global {
  /** One sellable variation in a Fischar (plentymarkets) response. */
  interface FischarItem {
    item: {
      /** The item id, part of the product page URL. */
      id: number;
    };
    variation: {
      /** The variation id, which the store can look a product up by. */
      id: number;
    };
    texts: {
      /** Product name with its pack size, e.g. "Natriumhydroxid techn. 1 Kg". */
      name1: string;
      /** Product page path without the id suffix. */
      urlPath: string;
    };
    prices: {
      default: {
        /** Price including VAT, unrounded, e.g. 10.1626. */
        price: { value: number };
        /** ISO currency code, e.g. "EUR". */
        currency: string;
      };
    };
    filter?: {
      /** False when the variation cannot be ordered. */
      isSalable?: boolean;
    };
    images?: {
      all?: Array<{ urlMiddle?: string }>;
    };
  }

  /** A document wrapper around a {@link FischarItem}. */
  interface FischarDocument {
    data: FischarItem;
  }

  /** A Fischar search response. */
  interface FischarSearchResponse {
    data: {
      itemList: {
        documents: FischarDocument[];
      };
    };
  }

  /** A Fischar variations-by-id response. */
  interface FischarVariationsResponse {
    data: {
      documents: FischarDocument[];
    };
  }
}

// This export is needed to make the file a module
export {};
