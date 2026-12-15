import { SupplierHttpError, SupplierResponseFormatError } from '@/helpers/supplierErrors';
import { AVAILABILITY, UOM } from '@/constants/common';
import { parsePrice } from '@/helpers/currency';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity, toMetricQuantity } from '@/helpers/quantity';
import { firstMap, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';

/**
 * United Nuclear, a US seller of small packs of chemicals and metals for hobby science. The
 * store runs on Zen Cart with no API, so search results and product pages are scraped as HTML.
 * Every search is limited to the Chemicals & Metals category; the rest of the catalog
 * (magnets, glassware, radiation gear) is never returned.
 *
 * A listing row only carries the lowest price. Pack sizes and their prices are radio options
 * on the product page (`2 ounces ( $5.50 )`), which {@link getProductData} reads.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierUnitedNuclear('sodium acetate', 5, new AbortController());
 * for await (const product of supplier) {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Acetate" 5.5 56.7 "g"
 * }
 * ```
 * @source
 */
export class SupplierUnitedNuclear extends SupplierBase<Element, Product> implements ISupplier {
  // Display name of the supplier used for UI and logging
  public static readonly supplierName: string = 'United Nuclear';

  // Base URL for all web requests to United Nuclear
  public static readonly baseURL: string = 'https://unitednuclear.com';

  // Most chemicals are flagged "USA Only"
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // A product page can be refetched by its Zen Cart product id
  public static readonly supportsPriceAlerts: boolean = true;

  // Zen Cart id of the Chemicals & Metals category that every search is limited to
  private static readonly CHEMICALS_CATEGORY_ID: number = 69;

  // Marks a sold-out product, in a listing row and on a product page respectively
  private static readonly SOLD_OUT_SELECTOR: string = '.tt-label-our-stock, .button_sold_out';

  /**
   * Reads the product title from a listing row, or from a product page when a search with one
   * hit landed there.
   * @param data - A listing row, or a product page's root element
   * @returns The product title, or an empty string when there is none
   * @example
   * ```typescript
   * this.titleSelector(row); // "Sodium Acetate"
   * ```
   * @source
   */
  protected titleSelector(data: Element): string {
    return data.querySelector('h2.tt-title a, h1#productName')?.textContent?.trim() ?? '';
  }

  /**
   * Derives the product key: the Zen Cart product id at the end of the product URL
   * (`…/sodium-acetate-p-191.html`). Falls back to the URL itself.
   * @param data - A listing row, or a product page's root element
   * @returns The product id, or the product URL when it carries no id
   * @example
   * ```typescript
   * this.getUniqueProductKey(row); // "191"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: Element): string {
    const url = this.productUrlOf(data);
    return url.match(/-p-(\d+)\.html/)?.[1] ?? url;
  }

  /**
   * Searches the Chemicals & Metals category by product title. Sold-out products are left out.
   * @param query - The search term
   * @param limit - The maximum number of results to return
   * @returns Builders holding each hit's title, URL and lowest price, or void when the request
   * yields nothing
   * @example
   * ```typescript
   * const builders = await this.queryProducts('sodium', 5);
   * builders?.[0].get('title'); // "Sodium Acetate"
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const html = await this.fetchPage('/index.php', {
      main_page: 'search_result',
      keyword: this.effectiveQuery,
      // Titles only; descriptions mention too many other chemicals.
      search_in_description: 0,
      categories_id: SupplierUnitedNuclear.CHEMICALS_CATEGORY_ID,
      inc_subcat: 1,
    });
    if (!html) {
      this.logger.warn('No search response', { query, limit });
      return;
    }

    const rows = this.listedProducts(new DOMParser().parseFromString(html, 'text/html'));
    return this.initProductBuilders(this.fuzzyFilterAst(rows).slice(0, limit));
  }

  /**
   * Collects the in-stock products on a search response. A search with exactly one hit is
   * redirected to that product's page, so the page itself then stands in for the single row.
   * @param page - The parsed search response
   * @returns One element per in-stock product; empty when nothing matched
   * @example
   * ```typescript
   * this.listedProducts(page).map((row) => this.titleSelector(row));
   * // ["Sodium Acetate", "Sodium Chloride"]
   * ```
   * @source
   */
  protected listedProducts(page: Document): Element[] {
    const rows = Array.from(page.querySelectorAll('#productListing .tt-col-item'));
    const found =
      rows.length === 0 && page.querySelector('h1#productName') ? [page.documentElement] : rows;
    return found.filter((row) => !row.querySelector(SupplierUnitedNuclear.SOLD_OUT_SELECTOR));
  }

  /**
   * Builds a product from each listing row. Rows without a URL or price are skipped.
   * @param rows - Listing rows, or a product page's root element
   * @returns Builders with title, URL, id, thumbnail and the lowest price
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(rows);
   * builder.get('price'); // 5.5
   * ```
   * @source
   */
  protected initProductBuilders(rows: Element[]): ProductBuilder<Product>[] {
    return mapDefined(rows, (row) => {
      const url = this.productUrlOf(row);
      const price = parsePrice(row.querySelector('.productBasePrice')?.textContent?.trim() ?? '');
      if (!url || !price) {
        this.logger.warn('Skipping a product with no URL or price', { row });
        return;
      }

      const key = this.getUniqueProductKey(row);
      return new ProductBuilder<Product>(this.baseURL)
        .setBasicInfo(this.titleSelector(row), url, this.supplierName)
        .setMatchPercentage(this.matchScoreOf(row))
        .setID(key)
        .setCacheKey(key)
        .setThumbnail(row.querySelector('.tt-img img')?.getAttribute('src'))
        .setPricing(price.price, price.currencyCode, price.currencySymbol);
    });
  }

  /**
   * Fetches the product page for its pack sizes, their prices and the description.
   * @param product - A builder from {@link initProductBuilders}
   * @returns The completed builder, or void when the page isn't a product page
   * @example
   * ```typescript
   * const detailed = await this.getProductData(builder);
   * detailed?.get('variants')?.length; // 3
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => {
      const html = await this.fetchPage(builder.get('url'));
      if (!html) {
        this.logger.warn('No product response', { builder });
        return;
      }
      return this.applyProductPage(builder, html);
    });
  }

  /**
   * Refetches specific products, one product page each. Sold-out products are reported as
   * unavailable.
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
      (builder) => builder.get('availability') !== AVAILABILITY.SOLD_OUT,
    );
    return { ...lookup, builders: inStock };
  }

  /**
   * Fills a seeded builder from the product page addressed by id, which keeps working when the
   * store renames a product or moves it to another category.
   * @param builder - A builder seeded from the ref
   * @param ref - The product to refetch
   * @returns The builder, with current price and pack sizes
   * @throws HttpError when the request fails
   * @throws Error when the response isn't a product page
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
    const html = await this.fetchPage('/index.php', {
      main_page: 'product_info',
      products_id: ref.cacheKey,
    });
    const refreshed = html ? this.applyProductPage(builder, html) : undefined;
    if (!refreshed) {
      throw new SupplierResponseFormatError(
        `United Nuclear returned no product page for ${ref.cacheKey}`,
      );
    }
    return refreshed;
  }

  /**
   * Fetches a storefront page with a plain request from the background service worker. The
   * store's Cloudflare check answers the request {@link SupplierBase.fetch} builds with a
   * challenge (403).
   * @param path - A path on the store, or an absolute product URL
   * @param params - Query parameters to append
   * @returns The page's HTML
   * @throws SupplierHttpError when the store answers with an error status
   * @example
   * ```typescript
   * const html = await this.fetchPage('/index.php', { main_page: 'product_info', products_id: 191 });
   * ```
   * @source
   */
  private async fetchPage(path: string, params?: RequestParams): Promise<string> {
    const url = this.href(path, params);
    const response = await this.backgroundFetch(url);
    if (!response.ok) {
      throw new SupplierHttpError(`HTTP Error: ${response.status} ${response.statusText}`, {
        url,
        method: 'GET',
        status: response.status,
        statusText: response.statusText,
      });
    }
    return response.text();
  }

  /**
   * Applies a product page to a builder: description, formula, stock state, the pack sizes as
   * variants, and the first pack size as the headline price and quantity.
   * @param builder - The builder to fill
   * @param html - The product page
   * @returns The builder, or undefined when the page has no product or price
   * @example
   * ```typescript
   * this.applyProductPage(builder, html)?.get('quantity'); // 56.7
   * ```
   * @source
   */
  protected applyProductPage(
    builder: ProductBuilder<Product>,
    html: string,
  ): ProductBuilder<Product> | undefined {
    const page = new DOMParser().parseFromString(html, 'text/html');
    const info = page.querySelector('div.tt-product-single-info');
    const shown = parsePrice(info?.querySelector('.productBasePrice')?.textContent?.trim() ?? '');
    if (!info || !shown) {
      this.logger.warn('Response is not a product page', { url: builder.get('url') });
      return undefined;
    }

    const title = this.titleSelector(info);
    const description = (info.querySelector('.full-description')?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const soldOut = info.querySelector(SupplierUnitedNuclear.SOLD_OUT_SELECTOR) !== null;
    const packs = this.packOptions(info, shown.price);
    const headline = packs[0];

    builder
      .setImage(page.querySelector('#productMainImage img')?.getAttribute('src'), title)
      .setDescription(description)
      .setFormula(description.match(/chemical formula:\s*(\S+)/i)?.[1])
      .setAvailability(soldOut ? AVAILABILITY.SOLD_OUT : AVAILABILITY.IN_STOCK)
      .setPricing(headline?.price ?? shown.price, shown.currencyCode, shown.currencySymbol)
      .setVariants(packs);

    // An option that isn't a pack size (wire gauge) leaves the size to the title or description.
    const quantity =
      headline && headline.uom !== UOM.EA ? headline : this.unlistedPackSize(title, description);
    return builder.setQuantity(quantity.quantity, quantity.uom);
  }

  /**
   * Reads the pack sizes from a product page's radio options. A label reads
   * `2 ounces ( $5.50 )`, or `8 ( +$7.00 )` under an option named for the unit. The shown price
   * is the cheapest option, so each option costs the shown price plus what it adds over the
   * cheapest one.
   * @param info - The product page's info block
   * @param shownPrice - The price the page shows for the product
   * @returns One variant per option, in page order; empty when the product has no options
   * @example
   * ```typescript
   * this.packOptions(info, 5.5);
   * // [{ id: '5', title: '2 ounces', price: 5.5, quantity: 56.7, uom: 'g' }, …]
   * ```
   * @source
   */
  protected packOptions(info: Element, shownPrice: number): Partial<Variant>[] {
    const group = info.querySelector('#productAttributes .wrapperAttribsOptions');
    if (!group) return [];

    const optionName = group.querySelector('.optionName')?.textContent?.trim() ?? '';
    const options = mapDefined(
      Array.from(group.querySelectorAll('input[type="radio"]')),
      (input) => {
        const label = group.querySelector(`label[for="${input.id}"]`)?.textContent?.trim();
        if (!label) return;
        // "( $5.50 )", "( +$7.00 )", or nothing when the option adds nothing.
        const [, sign, money] = label.match(/\(\s*([+-]?)\s*(\$\s?[\d,.]+)\s*\)/) ?? [];
        const amount = (money && parsePrice(money)?.price) || 0;
        return {
          id: input.getAttribute('value') ?? input.id,
          size: label.split('(')[0].trim(),
          amount: sign === '-' ? -amount : amount,
        };
      },
    );
    if (options.length === 0) return [];
    const cheapest = Math.min(...options.map((option) => option.amount));

    return options.map(({ id, size, amount }) => {
      const packSize = this.optionPackSize(size, optionName);
      return {
        id,
        title: parseQuantity(size) ? size : `${size} ${optionName}`.trim(),
        price: Number((shownPrice - cheapest + amount).toFixed(2)),
        ...(packSize ?? { quantity: 1, uom: UOM.EA }),
      };
    });
  }

  /**
   * Parses an option's pack size. A bare number takes its unit from the option name
   * (`8` under "Fluid Ounces").
   * @param size - The option label without its price
   * @param optionName - The option group's heading
   * @returns The metric pack size, or undefined when the option isn't a pack size
   * @example
   * ```typescript
   * this.optionPackSize('2 ounces', 'Weight'); // { quantity: 56.7, uom: 'g' }
   * this.optionPackSize('8', 'Fluid Ounces'); // { quantity: 236.59, uom: 'ml' }
   * this.optionPackSize('28', 'Gauge'); // undefined
   * ```
   * @source
   */
  protected optionPackSize(size: string, optionName: string): QuantityObject | undefined {
    const unit = optionName.replace(/fluid\s+ounces?/i, 'fl oz');
    const parsed = firstMap(parseQuantity, [size, `${size} ${unit}`]);
    return parsed ? toMetricQuantity(parsed) : undefined;
  }

  /**
   * Finds the pack size of a product sold in one size, which has no options: from the title
   * (`DMSO 16oz`), else from the price line in the description
   * (`Sodium Metal Ingot (1 ounce): $39.00`), else one piece.
   * @param title - The product title
   * @param description - The product description as plain text
   * @returns The metric pack size
   * @example
   * ```typescript
   * this.unlistedPackSize('Sodium Metal', '… Sodium Metal Ingot (1 ounce): $39.00');
   * // { quantity: 28.35, uom: 'g' }
   * this.unlistedPackSize('Carbon Rod', 'Pure carbon rod.'); // { quantity: 1, uom: 'ea' }
   * ```
   * @source
   */
  protected unlistedPackSize(title: string, description: string): QuantityObject {
    const priceLine = description.match(/([^:$]{1,60}):\s*\$\s?[\d,.]+/)?.[1] ?? '';
    const parsed = firstMap(parseQuantity, [title, priceLine]);
    return parsed ? toMetricQuantity(parsed) : { quantity: 1, uom: UOM.EA };
  }

  /**
   * Reads the product URL from a listing row's title link, or from the canonical link of a
   * product page.
   * @param data - A listing row, or a product page's root element
   * @returns The absolute product URL, or an empty string when there is none
   * @example
   * ```typescript
   * this.productUrlOf(row);
   * // "https://unitednuclear.com/chemicals-metals-c-69/sodium-acetate-p-191.html"
   * ```
   * @source
   */
  private productUrlOf(data: Element): string {
    const href = data
      .querySelector('h2.tt-title a, link[rel="canonical"]')
      ?.getAttribute('href')
      ?.trim();
    return href ? this.href(href) : '';
  }
}
