import { getErrorMessage } from '@/helpers/exceptions';
import { assertResponseFormat, SearchAbortedError } from '@/helpers/supplierErrors';
import { AVAILABILITY, UOM } from '@/constants/common';
import { findCAS } from '@/helpers/cas';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { createDOM } from '@/helpers/request';
import { htmlToAscii, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/** One product in a Fichema (PrestaShop) search response. */
export interface FichemaProduct {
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
export interface FichemaSearchResponse {
  /** The products on this page, twelve at most. */
  products: FichemaProduct[];
  pagination: {
    /** The number of products matching the search; null when there are none. */
    total_items?: string | number | null;
  };
}

/** The PrestaShop product `refresh` response for one product. */
export interface FichemaProductRefresh {
  /** HTML fragment holding the product's price as schema.org microdata. */
  product_prices: string;
  /** The product's current URL, whose slug follows the product name. */
  product_url?: string;
}

const productSchema = v.object({
  id_product: v.union([v.string(), v.number()]),
  name: v.string(),
  price_amount: v.number(),
  url: v.string(),
  reference: v.nullish(v.string()),
  description_short: v.nullish(v.string()),
  cover: v.nullish(
    v.object({
      bySize: v.optional(v.record(v.string(), v.object({ url: v.optional(v.string()) }))),
    }),
  ),
});

const searchResponseSchema = v.object({
  products: v.array(productSchema),
  pagination: v.object({
    total_items: v.nullish(v.union([v.string(), v.number()])),
  }),
});

const productRefreshSchema = v.object({
  product_prices: v.string(),
  product_url: v.optional(v.string()),
});

/**
 * Type guard for a Fichema search response page: a product list plus its pagination block.
 * @category Typeguards
 * @param response - The parsed search response to test
 * @returns True when `response` is a usable search response
 * @example
 * ```typescript
 * isFichemaSearchResponse({
 *   products: [{ id_product: '721', name: 'Kyselina vinná 0,1 kg', price_amount: 59, url: 'https://fichema.cz/…' }],
 *   pagination: { total_items: '76' },
 * }); // true
 * isFichemaSearchResponse({ products: [] }); // false
 * ```
 * @source
 */
export function isFichemaSearchResponse(response: unknown): response is FichemaSearchResponse {
  return v.safeParse(searchResponseSchema, response).success;
}

/**
 * Type guard for the PrestaShop product `refresh` response: an object carrying the
 * `product_prices` HTML fragment.
 * @category Typeguards
 * @param response - The parsed refresh response to test
 * @returns True when `response` carries a `product_prices` HTML string
 * @example
 * ```typescript
 * isFichemaProductRefresh({ product_prices: '<span itemprop="price" content="59">' }); // true
 * isFichemaProductRefresh({ product_url: 'https://fichema.cz/…' }); // false
 * ```
 * @source
 */
export function isFichemaProductRefresh(response: unknown): response is FichemaProductRefresh {
  return v.safeParse(productRefreshSchema, response).success;
}

/** A pack size below one kilogram or litre, written with a decimal comma or point (`0,1 kg`). */
const FRACTIONAL_PACK_PATTERN = /\b0[.,](\d+)\s*(kg|l)\b/i;

/** The marker Fichema puts in the name of products it only hands over in person. */
const PICKUP_ONLY_PATTERN = /nezasíláme/i;

/** The same marker as it appears in a product URL, which drops the accents. */
const PICKUP_ONLY_URL_PATTERN = /nezasilame/i;

/**
 * Fichema, a Czech seller of technical and food grade chemicals to private buyers. The store
 * runs PrestaShop, whose search answers in JSON when asked for it. Product names are Czech
 * only, so searches need the Czech name (`kyselina citronová`, not `citric acid`).
 *
 * Each pack size is its own product with the size in its name, and a search result already
 * carries its price, so no product page is fetched during a search. Prices are in CZK and
 * include VAT. Products the store only hands over in person are left out. The store's stock
 * counts and availability microdata are unreliable and are not read.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierFichema('kyselina vinná', 5, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.currencyCode, product.quantity, product.uom);
 *   // "Kyselina vinná 0,1 kg (hroznová, E334)" "CZK" 100 "g"
 * });
 * ```
 * @source
 */
export class SupplierFichema extends SupplierBase<FichemaProduct, Product> implements ISupplier {
  // Display name of the supplier used for UI and logging
  public static readonly supplierName: string = 'Fichema';

  // Base URL for all web requests to Fichema
  public static readonly baseURL: string = 'https://fichema.cz';

  // Delivers through Czech carriers only
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'CZ';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // A product's price can be refetched by its id
  public static readonly supportsPriceAlerts: boolean = true;

  // Path of the search page, which answers in JSON to a JSON request
  private static readonly SEARCH_PATH: string = '/vyhledavani';

  // The image size used as the thumbnail
  private static readonly THUMBNAIL_SIZE: string = 'small_default';

  /**
   * Reads the product name from a search result.
   * @param data - A search result
   * @returns The product name
   * @example
   * ```typescript
   * this.titleSelector(product); // "Kyselina vinná 0,1 kg (hroznová, E334)"
   * ```
   * @source
   */
  protected titleSelector(data: FichemaProduct): string {
    return data.name;
  }

  /**
   * Derives the product key: the store's product id.
   * @param data - A search result
   * @returns The product id as a string
   * @example
   * ```typescript
   * this.getUniqueProductKey(product); // "721"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: FichemaProduct): string {
    return String(data.id_product);
  }

  /**
   * Searches the store, reading further pages (twelve products each) until enough results
   * match or the store has no more.
   * @param query - The search term
   * @param limit - The maximum number of results to return
   * @returns Builders for the matching products, or void when the first request yields nothing
   * @example
   * ```typescript
   * const builders = await this.queryProducts('kyselina vinná', 5);
   * builders?.[0].get('title'); // "Kyselina vinná 0,1 kg (hroznová, E334)"
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const products: FichemaProduct[] = [];
    for (let page = 1; page <= this.httpRequestHardLimit; page++) {
      let response: unknown;
      try {
        response = await this.httpGetJson({
          path: SupplierFichema.SEARCH_PATH,
          params: { controller: 'search', s: this.effectiveQuery, page },
        });
      } catch (error) {
        if (page === 1 || error instanceof SearchAbortedError) {
          throw error;
        }
        this.logger.warn(`Failed to fetch page ${page}: ${getErrorMessage(error)}`, {
          error,
          page,
        });
        break;
      }
      if (!isFichemaSearchResponse(response)) {
        this.logger.warn('Invalid search response', { query, page, response });
        if (page === 1) return;
        break;
      }

      products.push(...response.products);
      const total = Number(response.pagination.total_items ?? 0);
      if (response.products.length === 0 || products.length >= total) break;
      if (this.fuzzyFilterAst(this.shippable(products)).length >= limit) break;
    }

    return this.initProductBuilders(this.fuzzyFilterAst(this.shippable(products))).slice(0, limit);
  }

  /**
   * Builds a product from each search result. Results with no price are skipped.
   * @param items - Search results
   * @returns Builders with title, URL, price, pack size and description
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(products);
   * builder.get('price'); // 59
   * ```
   * @source
   */
  protected initProductBuilders(items: FichemaProduct[]): ProductBuilder<Product>[] {
    return mapDefined(items, (item) => {
      if (!(item.price_amount > 0)) return;

      const key = this.getUniqueProductKey(item);
      const description = htmlToAscii(item.description_short ?? '');
      const builder = new ProductBuilder<Product>(this.baseURL)
        .setBasicInfo(item.name, item.url, this.supplierName)
        .setMatchPercentage(this.matchScoreOf(item))
        .setID(key)
        .setSku(item.reference)
        .setCacheKey(key)
        .setPricing(item.price_amount, 'CZK', 'Kč')
        .setDescription(description)
        .setCAS(findCAS(description))
        .setThumbnail(item.cover?.bySize?.[SupplierFichema.THUMBNAIL_SIZE]?.url)
        .setAvailability(AVAILABILITY.IN_STOCK);
      return this.applyPackSize(builder, item.name);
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
   * Refetches specific products, one `refresh` request each. Products the store now only hands
   * over in person are reported as unavailable, as search leaves them out.
   * @param refs - The products to refetch
   * @returns The builders found, and the refs whose request failed
   * @example
   * ```typescript
   * const { builders } = await this.queryProductsById(refs);
   * ```
   * @source
   */
  protected override async queryProductsById(
    refs: readonly ProductRef[],
  ): Promise<ProductLookup<Product>> {
    const lookup = await this.refreshViaDetail(refs, (builder, ref) =>
      this.refetchProduct(builder, ref),
    );
    const inStock = lookup.builders.filter(
      (builder) => builder.get('availability') === AVAILABILITY.IN_STOCK,
    );
    return { ...lookup, builders: inStock };
  }

  /**
   * Fills a seeded builder with the product's current price from PrestaShop's `refresh`
   * endpoint. A product the store has removed answers 404.
   * @param builder - A builder seeded from the ref
   * @param ref - The product to refetch
   * @returns The builder, with current price and the pack size from its title
   * @throws SupplierHttpError when the request fails
   * @throws SupplierResponseFormatError when the response carries no price
   * @example
   * ```typescript
   * const refreshed = await this.refetchProduct(builder, ref);
   * ```
   * @source
   */
  private async refetchProduct(
    builder: ProductBuilder<Product>,
    ref: ProductRef,
  ): Promise<ProductBuilder<Product>> {
    const response = await this.httpGet({
      path: '/index.php',
      params: {
        controller: 'product',
        id_product: ref.cacheKey,
        action: 'refresh',
        ajax: 1,
        qty: 1,
      },
      headers: { accept: 'application/json' },
    });
    const body: unknown = await response?.json();
    const price = isFichemaProductRefresh(body)
      ? Number(
          createDOM(body.product_prices)
            .querySelector('[itemprop="price"]')
            ?.getAttribute('content'),
        )
      : Number.NaN;
    assertResponseFormat(price > 0, `Fichema returned no price for product ${ref.cacheKey}`);

    // The refresh response has no product name, so the pickup-only marker is read from its URL.
    const pickupOnly =
      isFichemaProductRefresh(body) && PICKUP_ONLY_URL_PATTERN.test(body.product_url ?? '');
    builder
      .setPricing(price, 'CZK', 'Kč')
      .setAvailability(pickupOnly ? AVAILABILITY.OUT_OF_STOCK : AVAILABILITY.IN_STOCK);
    return this.applyPackSize(builder, ref.title);
  }

  /**
   * Drops the products the store only hands over in person.
   * @param products - Search results
   * @returns The products that can be delivered
   * @example
   * ```typescript
   * this.shippable([{ name: 'Kyselina chlorovodíková 33%, 10 l - nezasíláme', … }]); // []
   * ```
   * @source
   */
  private shippable(products: FichemaProduct[]): FichemaProduct[] {
    return products.filter((product) => !PICKUP_ONLY_PATTERN.test(product.name));
  }

  /**
   * Sets a builder's pack size from a product name. A size below one kilogram or litre
   * (`0,1 kg`) is rewritten in the smaller unit first, since the quantity parser does not read
   * a leading zero.
   * @param builder - The builder to update
   * @param name - The product name
   * @returns The builder, with the size read or one "each" when the name states none
   * @example
   * ```typescript
   * this.applyPackSize(builder, 'Kyselina vinná 0,1 kg (hroznová, E334)');
   * // builder.get('quantity') === 100, builder.get('uom') === 'g'
   * ```
   * @source
   */
  private applyPackSize(builder: ProductBuilder<Product>, name: string): ProductBuilder<Product> {
    const text = name.replace(FRACTIONAL_PACK_PATTERN, (_match, decimals: string, unit: string) => {
      const amount = Math.round(Number(`0.${decimals}`) * 1000);
      return `${amount} ${unit.toLowerCase() === 'kg' ? 'g' : 'ml'}`;
    });
    const parsed = parseQuantity(text);
    return parsed
      ? builder.setQuantity(parsed.quantity, parsed.uom)
      : builder.setQuantity(1, UOM.EA);
  }
}
