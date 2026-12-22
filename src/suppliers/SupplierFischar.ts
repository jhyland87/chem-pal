import { assertResponseFormat } from '@/helpers/supplierErrors';
import { AVAILABILITY, UOM } from '@/constants/common';
import { round2 } from '@/helpers/priceHistory';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/** One sellable variation in a Fischar (plentymarkets) response. */
export interface FischarItem {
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
export interface FischarDocument {
  data: FischarItem;
}

/** A Fischar search response. */
export interface FischarSearchResponse {
  data: {
    itemList: {
      documents: FischarDocument[];
    };
  };
}

/** A Fischar variations-by-id response. */
export interface FischarVariationsResponse {
  data: {
    documents: FischarDocument[];
  };
}

const documentSchema = v.object({
  data: v.object({
    item: v.object({ id: v.number() }),
    variation: v.object({ id: v.number() }),
    texts: v.object({ name1: v.string(), urlPath: v.string() }),
    prices: v.object({
      default: v.object({
        price: v.object({ value: v.number() }),
        currency: v.string(),
      }),
    }),
    filter: v.optional(v.object({ isSalable: v.optional(v.boolean()) })),
    images: v.optional(
      v.object({ all: v.optional(v.array(v.object({ urlMiddle: v.optional(v.string()) }))) }),
    ),
  }),
});

const searchResponseSchema = v.object({
  data: v.object({
    itemList: v.object({ documents: v.array(documentSchema) }),
  }),
});

const variationsResponseSchema = v.object({
  data: v.object({ documents: v.array(documentSchema) }),
});

/**
 * Type guard for a Fischar search response: documents nested under `data.itemList`.
 * @category Typeguards
 * @param response - The parsed search response to test
 * @returns True when `response` is a usable search response
 * @example
 * ```typescript
 * isFischarSearchResponse({ data: { itemList: { documents: [] } } }); // true
 * isFischarSearchResponse({ data: { documents: [] } }); // false
 * ```
 * @source
 */
export function isFischarSearchResponse(response: unknown): response is FischarSearchResponse {
  return v.safeParse(searchResponseSchema, response).success;
}

/**
 * Type guard for a Fischar variations-by-id response: documents directly under `data`.
 * @category Typeguards
 * @param response - The parsed response to test
 * @returns True when `response` is a usable variations response
 * @example
 * ```typescript
 * isFischarVariationsResponse({ data: { documents: [] } }); // true
 * isFischarVariationsResponse({ data: { itemList: { documents: [] } } }); // false
 * ```
 * @source
 */
export function isFischarVariationsResponse(
  response: unknown,
): response is FischarVariationsResponse {
  return v.safeParse(variationsResponseSchema, response).success;
}

/**
 * Otto Fischar, a German seller of technical and pharmaceutical grade chemicals in small packs.
 * The store runs plentymarkets, whose storefront REST API is queried directly. Product names
 * are German only, so searches need the German name (`natriumhydroxid`, not `sodium hydroxide`).
 *
 * Each pack size is its own product with the size in its name, and a search result already
 * carries its price, so no product page is fetched. Prices are in EUR and include VAT.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierFischar('natriumhydroxid', 5, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Natriumhydroxid techn. 1 Kg" 10.16 "EUR" 1 "kg"
 * });
 * ```
 * @source
 */
export class SupplierFischar extends SupplierBase<FischarItem, Product> implements ISupplier {
  // Display name of the supplier used for UI and logging
  public static readonly supplierName: string = 'Fischar';

  // Base URL for all web requests to Fischar
  public static readonly baseURL: string = 'https://www.fischar.de';

  // Shipping scope for Fischar
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'DE';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Products can be refetched by their variation ids
  public static readonly supportsPriceAlerts: boolean = true;

  // Path of the search endpoint
  private static readonly SEARCH_PATH: string = '/rest/io/item/search';

  // Path of the endpoint that returns variations by id
  private static readonly VARIATIONS_PATH: string = '/rest/io/variations';

  // The most results asked for in one search
  private static readonly RESULTS_PER_PAGE: number = 100;

  // One request fetches the whole batch.
  protected refreshBatchSize: number = SupplierFischar.RESULTS_PER_PAGE;

  /**
   * Reads the product name from a search result.
   * @param data - A search result
   * @returns The product name
   * @example
   * ```typescript
   * this.titleSelector(item); // "Natriumhydroxid techn. 1 Kg"
   * ```
   * @source
   */
  protected titleSelector(data: FischarItem): string {
    return data.texts.name1;
  }

  /**
   * Derives the product key: the variation id, which the store can look a product up by.
   * @param data - A search result
   * @returns The variation id as a string
   * @example
   * ```typescript
   * this.getUniqueProductKey(item); // "1004"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: FischarItem): string {
    return String(data.variation.id);
  }

  /**
   * Searches the store.
   * @param query - The search term
   * @param limit - The maximum number of results to return
   * @returns Builders for the products that can be ordered, or void when the request yields
   * nothing usable
   * @example
   * ```typescript
   * const builders = await this.queryProducts('natriumhydroxid', 5);
   * builders?.[0].get('title'); // "Natriumhydroxid techn. 1 Kg"
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    // The API labels its JSON as text/html, so the body is parsed here rather than by httpGetJson.
    const response = await this.httpGet({
      path: SupplierFischar.SEARCH_PATH,
      params: { query: this.effectiveQuery, itemsPerPage: SupplierFischar.RESULTS_PER_PAGE },
      headers: { accept: 'application/json' },
    });
    const body = await this.readJson(response);
    if (!isFischarSearchResponse(body)) {
      this.logger.warn('Invalid search response', { query, limit, body });
      return;
    }

    const items = body.data.itemList.documents.map((document) => document.data);
    return this.initProductBuilders(this.fuzzyFilterAst(items)).slice(0, limit);
  }

  /**
   * Builds a product from each search result. Variations that cannot be ordered are skipped.
   * @param items - Search results
   * @returns Builders with title, URL, price, pack size and thumbnail
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(items);
   * builder.get('price'); // 10.16
   * ```
   * @source
   */
  protected initProductBuilders(items: FischarItem[]): ProductBuilder<Product>[] {
    return items
      .filter((item) => item.filter?.isSalable !== false && item.prices.default.price.value > 0)
      .map((item) => {
        const key = this.getUniqueProductKey(item);
        const { price, currency } = item.prices.default;
        const parsed = parseQuantity(item.texts.name1);
        return new ProductBuilder<Product>(this.baseURL)
          .setBasicInfo(
            item.texts.name1.replace(/\s+/g, ' '),
            this.href(`/${item.texts.urlPath}_${item.item.id}_${key}`),
            this.supplierName,
          )
          .setMatchPercentage(this.matchScoreOf(item))
          .setID(key)
          .setCacheKey(key)
          .setPricing(round2(price.value), currency, currency === 'EUR' ? '€' : currency)
          .setQuantity(parsed?.quantity ?? 1, parsed?.uom ?? UOM.EA)
          .setThumbnail(item.images?.all?.[0]?.urlMiddle)
          .setAvailability(AVAILABILITY.IN_STOCK);
      });
  }

  /**
   * Returns the builder as is: a search result already carries everything that is read.
   * @param product - A builder from {@link initProductBuilders}
   * @returns The same builder
   * @example
   * ```typescript
   * const detailed = await this.getProductData(builder);
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => builder);
  }

  /**
   * Fetches specific products in one request by their variation ids. A variation the store no
   * longer sells, or that cannot be ordered, is left out and so reported as unavailable.
   * @param refs - The products to fetch
   * @returns Builders for the products found
   * @throws SupplierHttpError when the request fails
   * @throws SupplierResponseFormatError when the response is invalid
   * @example
   * ```typescript
   * const { builders } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    const response = await this.httpGet({
      path: SupplierFischar.VARIATIONS_PATH,
      // The API only reads ids sent as variationIds[0], variationIds[1], …
      params: { variationIds: Object.fromEntries(refs.map((ref, index) => [index, ref.cacheKey])) },
      headers: { accept: 'application/json' },
    });
    const body = await this.readJson(response);
    assertResponseFormat(isFischarVariationsResponse(body), 'Invalid Fischar variations response', {
      cause: { body },
    });
    return { builders: this.initProductBuilders(body.data.documents.map((doc) => doc.data)) };
  }

  /**
   * Parses a response body as JSON whatever its content type says.
   * @param response - The response, if the request produced one
   * @returns The parsed body, or undefined when there is no response or it is not JSON
   * @example
   * ```typescript
   * await this.readJson(new Response('{"data":{}}')); // { data: {} }
   * await this.readJson(new Response('<html>')); // undefined
   * ```
   * @source
   */
  private async readJson(response: Response | void): Promise<unknown> {
    if (!response) return undefined;
    try {
      return await response.json();
    } catch {
      return undefined;
    }
  }
}
