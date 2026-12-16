import { SupplierResponseFormatError } from '@/helpers/supplierErrors';
import { AVAILABILITY, UOM } from '@/constants/common';
import { parsePrice } from '@/helpers/currency';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity, toMetricQuantity } from '@/helpers/quantity';
import { firstMap, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBase } from './SupplierBase';

/**
 * Duda Diesel (Duda Energy), a US seller of bulk and small-pack chemicals alongside biodiesel
 * and plumbing supplies. The store is custom PHP with no API, so the search page is scraped as
 * HTML. Every search carries the store's own `+chemicals` keyword, which keeps heat
 * exchangers, valves and the like out of the results.
 *
 * Each pack size is its own item, and a search result already shows its price, stock state
 * and size, so no product page is fetched during a search.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierDudaDiesel('sodium nitrate', 5, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.quantity, product.uom);
 *   // "Sodium Nitrate, 1 lb Bag" 5.25 453.59 "g"
 * });
 * ```
 * @source
 */
export class SupplierDudaDiesel extends SupplierBase<Element, Product> implements ISupplier {
  // Display name of the supplier used for UI and logging
  public static readonly supplierName: string = 'Duda Diesel';

  // Base URL for all web requests to Duda Diesel
  public static readonly baseURL: string = 'https://www.dudadiesel.com';

  // Ships within the US and, for non-hazardous items, to Canada
  public static readonly shipping: ShippingRange = 'international';

  // Countries the store ships to
  public static readonly shipsTo: CountryCode[] = ['US', 'CA'];

  // The country code of the supplier.
  public static readonly country: CountryCode = 'US';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // An item page can be refetched by its part number
  public static readonly supportsPriceAlerts: boolean = true;

  // The store's search keyword that limits results to chemicals
  private static readonly CHEMICALS_KEYWORD: string = '+chemicals';

  // An item's block, on both the search page and the item page
  private static readonly ITEM_SELECTOR: string = 'form[action="check-item.php"]';

  /**
   * Reads the item title from an item block.
   * @param data - An item block
   * @returns The item title, or an empty string when there is none
   * @example
   * ```typescript
   * this.titleSelector(item); // "Sodium Nitrate, 1 lb Bag"
   * ```
   * @source
   */
  protected titleSelector(data: Element): string {
    return data.querySelector('.item_name')?.textContent?.trim() ?? '';
  }

  /**
   * Derives the product key: the store's part number, from the cart field or else the item
   * link (`choose_item.php?id=1sn`).
   * @param data - An item block
   * @returns The part number, or an empty string when the block has none
   * @example
   * ```typescript
   * this.getUniqueProductKey(item); // "1sn"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: Element): string {
    const partNumber = data.querySelector('input[name="partnum"]')?.getAttribute('value');
    if (partNumber) return partNumber;
    const href = data.querySelector('a[href*="choose_item.php"]')?.getAttribute('href') ?? '';
    return new URL(href, this.baseURL).searchParams.get('id') ?? '';
  }

  /**
   * Searches the store's chemicals. Every word of the query must match, as the store's search
   * works that way.
   * @param query - The search term
   * @param limit - The maximum number of results to return
   * @returns Builders for the items that can be ordered, or void when the request yields nothing
   * @example
   * ```typescript
   * const builders = await this.queryProducts('sodium nitrate', 5);
   * builders?.[0].get('title'); // "Sodium Nitrate, 1 lb Bag"
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const html = await this.httpGetHtml({
      path: '/search.php',
      params: { query: `${SupplierDudaDiesel.CHEMICALS_KEYWORD} ${this.effectiveQuery}` },
    });
    if (!html) {
      this.logger.warn('No search response', { query, limit });
      return;
    }

    const page = new DOMParser().parseFromString(html, 'text/html');
    const items = Array.from(page.querySelectorAll(SupplierDudaDiesel.ITEM_SELECTOR));
    return this.initProductBuilders(this.fuzzyFilterAst(items)).slice(0, limit);
  }

  /**
   * Builds a product from each item block. Items that are out of stock, or sold only by freight
   * quote, are skipped.
   * @param items - Item blocks from a search page
   * @returns Builders with title, URL, price, pack size and specs
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(items);
   * builder.get('price'); // 5.25
   * ```
   * @source
   */
  protected initProductBuilders(items: Element[]): ProductBuilder<Product>[] {
    return mapDefined(items, (item) => {
      const key = this.getUniqueProductKey(item);
      if (!key) {
        this.logger.warn('Skipping an item with no part number', { item });
        return;
      }

      const builder = new ProductBuilder<Product>(this.baseURL)
        .setBasicInfo(
          this.titleSelector(item),
          this.href('/choose_item.php', { id: key }),
          this.supplierName,
        )
        .setMatchPercentage(this.matchScoreOf(item))
        .setID(key)
        .setSku(key)
        .setCacheKey(key);
      const applied = this.applyItem(builder, item);
      return applied?.get('availability') === AVAILABILITY.IN_STOCK ? applied : undefined;
    });
  }

  /**
   * Returns the builder as is: a search result already carries everything the item page does.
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
   * Refetches specific items, one item page each. Out-of-stock items are reported as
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
      this.refetchItem(builder, ref),
    );
    const inStock = lookup.builders.filter(
      (builder) => builder.get('availability') === AVAILABILITY.IN_STOCK,
    );
    return { ...lookup, builders: inStock };
  }

  /**
   * Fills a seeded builder from the item page for its part number.
   * @param builder - A builder seeded from the ref
   * @param ref - The product to refetch
   * @returns The builder, with current price and stock state
   * @throws SupplierHttpError when the request fails
   * @throws SupplierResponseFormatError when the response has no orderable item
   * @example
   * ```typescript
   * const refreshed = await this.refetchItem(builder, ref);
   * ```
   * @source
   */
  private async refetchItem(
    builder: ProductBuilder<Product>,
    ref: ProductRef,
  ): Promise<ProductBuilder<Product>> {
    const response = await this.httpGet({
      path: '/choose_item.php',
      params: { id: ref.cacheKey },
    });
    const html = (await response?.text()) ?? '';
    const item = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector(SupplierDudaDiesel.ITEM_SELECTOR);
    const refreshed = item ? this.applyItem(builder, item) : undefined;
    if (!refreshed) {
      throw new SupplierResponseFormatError(
        `Duda Diesel returned no orderable item for ${ref.cacheKey}`,
      );
    }
    return refreshed;
  }

  /**
   * Applies an item block to a builder: the single-unit price, stock state, pack size,
   * thumbnail, and the spec bullets as description, grade and purity.
   * @param builder - The builder to fill
   * @param item - An item block, from a search page or an item page
   * @returns The builder, or undefined when the item has no single-unit price (freight-only
   * bulk items start at a quantity of five)
   * @example
   * ```typescript
   * this.applyItem(builder, item)?.get('quantity'); // 453.59
   * ```
   * @source
   */
  protected applyItem(
    builder: ProductBuilder<Product>,
    item: Element,
  ): ProductBuilder<Product> | undefined {
    const price = this.unitPrice(item);
    if (!price) return undefined;

    const title = this.titleSelector(item);
    const specs = Array.from(item.querySelectorAll('td.item_spec'))
      .map((spec) => spec.textContent?.trim() ?? '')
      .filter((spec) => spec.startsWith('•'))
      .map((spec) => spec.replace(/^•\s*/, ''));
    const specText = specs.join(', ');
    const parsed = firstMap(parseQuantity, [title, ...specs]);
    const quantity = parsed ? toMetricQuantity(parsed) : { quantity: 1, uom: UOM.EA };

    return builder
      .setPricing(price.price, price.currencyCode, price.currencySymbol)
      .setQuantity(quantity.quantity, quantity.uom)
      .setDescription(specText)
      .setThumbnail(item.querySelector('img[src*="/img/items/"]')?.getAttribute('src'))
      .setGrade(specText.match(/(?:\b[A-Z]\w*\s*\/\s*)?\b[A-Z]\w* Grade\b/)?.[0])
      .setPurity(specText)
      .setAvailability(
        item.querySelector('td.instock') ? AVAILABILITY.IN_STOCK : AVAILABILITY.OUT_OF_STOCK,
      );
  }

  /**
   * Reads the price for a quantity of one from an item's volume-discount table.
   * @param item - An item block
   * @returns The single-unit price in USD, or undefined when the table starts above one
   * @example
   * ```typescript
   * this.unitPrice(item); // { price: 5.25, currencyCode: 'USD', currencySymbol: '$' }
   * ```
   * @source
   */
  protected unitPrice(item: Element): ParsedPrice | undefined {
    const tier = Array.from(item.querySelectorAll('.discounts')).find(
      (cell) => cell.querySelector('b')?.textContent?.trim() === '1+',
    );
    const amount = tier?.lastChild?.textContent?.trim();
    return (amount && parsePrice(`$${amount}`)) || undefined;
  }
}
