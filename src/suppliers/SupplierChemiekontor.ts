import { SupplierResponseFormatError } from '@/helpers/supplierErrors';
import { AVAILABILITY, UOM } from '@/constants/common';
import { parsePrice } from '@/helpers/currency';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { createDOM } from '@/helpers/request';
import { firstMap, mapDefined } from '@/helpers/utils';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { isPopulatedObject } from '@/utils/typeGuards/common';
import { SupplierBase } from './SupplierBase';

/** A multipack size such as `20x1 litre`: the pack count, the size of one pack, and its unit. */
const MULTIPACK_PATTERN = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*([a-z]+)/i;

/**
 * Chemiekontor, a German seller of solvents, acids and other chemicals in containers from one
 * litre to bulk. The store runs Shopware 6 with no public API, so its English search page is
 * scraped as HTML.
 *
 * Each container size is its own product. Search results show net prices, so each product page
 * is fetched for the price including VAT, which is the one reported, in EUR. Some products are
 * sold to registered customers only.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierChemiekontor('ethanol', 5, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Ethanol 96.6 % - high purity (fully denatured) (200 litres)" 550.91 "EUR" 200 "l"
 * });
 * ```
 * @source
 */
export class SupplierChemiekontor extends SupplierBase<Element, Product> implements ISupplier {
  // Display name of the supplier used for UI and logging
  public static readonly supplierName: string = 'Chemiekontor';

  // Base URL for all web requests to Chemiekontor
  public static readonly baseURL: string = 'https://www.chemiekontor.de';

  // Shipping scope for Chemiekontor
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'DE';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // A product page can be refetched by its product id
  public static readonly supportsPriceAlerts: boolean = true;

  // Path of the English search page
  private static readonly SEARCH_PATH: string = '/en/search';

  // Path prefix of a product page addressed by product id
  private static readonly DETAIL_PATH: string = '/en/detail';

  // A product card on the search page
  private static readonly CARD_SELECTOR: string = 'div.product-box';

  /**
   * Reads the product name from a search card.
   * @param data - A product card
   * @returns The product name, or an empty string when the card has none
   * @example
   * ```typescript
   * this.titleSelector(card); // "Ethanol 96.6 % - high purity (fully denatured) (200 litres)"
   * ```
   * @source
   */
  protected titleSelector(data: Element): string {
    const name = SupplierChemiekontor.cardInformation(data).name;
    return typeof name === 'string' ? name.trim() : '';
  }

  /**
   * Derives the product key: the store's product id, which its detail route accepts.
   * @param data - A product card
   * @returns The product id, or an empty string when the card has none
   * @example
   * ```typescript
   * this.getUniqueProductKey(card); // "019cd854b19473649170f2671ba55d62"
   * ```
   * @source
   */
  protected getUniqueProductKey(data: Element): string {
    const id = SupplierChemiekontor.cardInformation(data).id;
    return typeof id === 'string' ? id : '';
  }

  /**
   * Searches the store's English storefront.
   * @param query - The search term
   * @param limit - The maximum number of results to return
   * @returns Builders for the matching products, or void when the request yields nothing
   * @example
   * ```typescript
   * const builders = await this.queryProducts('ethanol', 5);
   * builders?.[0].get('quantity'); // 200
   * ```
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const html = await this.httpGetHtml({
      path: SupplierChemiekontor.SEARCH_PATH,
      params: { search: this.effectiveQuery },
    });
    if (!html) {
      this.logger.warn('No search response', { query, limit });
      return;
    }

    const cards = Array.from(createDOM(html).querySelectorAll(SupplierChemiekontor.CARD_SELECTOR));
    return this.initProductBuilders(this.fuzzyFilterAst(cards)).slice(0, limit);
  }

  /**
   * Builds a product from each search card, with the card's net price as a placeholder until
   * {@link getProductData} replaces it with the price including VAT.
   * @param cards - Product cards from a search page
   * @returns Builders with title, URL, container size and thumbnail
   * @example
   * ```typescript
   * const [builder] = this.initProductBuilders(cards);
   * builder.get('uom'); // "l"
   * ```
   * @source
   */
  protected initProductBuilders(cards: Element[]): ProductBuilder<Product>[] {
    return mapDefined(cards, (card) => {
      const key = this.getUniqueProductKey(card);
      const title = this.titleSelector(card);
      const url = card.querySelector('a.product-name')?.getAttribute('href');
      const netPrice = parsePrice(card.querySelector('.product-price')?.textContent?.trim() ?? '');
      if (!key || !title || !url || !netPrice) {
        this.logger.warn('Skipping a product card with no id, name, link or price', { card });
        return;
      }

      const container = card
        .querySelector('.product-variant-characteristics-option')
        ?.textContent?.trim();
      const size = firstMap((text: string) => this.packSize(text), [container ?? '', title]);
      return new ProductBuilder<Product>(this.baseURL)
        .setBasicInfo(title, url, this.supplierName)
        .setMatchPercentage(this.matchScoreOf(card))
        .setID(key)
        .setCacheKey(key)
        .setPricing(netPrice.price, netPrice.currencyCode, netPrice.currencySymbol)
        .setQuantity(size?.quantity ?? 1, size?.uom ?? UOM.EA)
        .setDescription(card.querySelector('.product-description')?.textContent?.trim())
        .setThumbnail(card.querySelector('img.product-image')?.getAttribute('src'));
    });
  }

  /**
   * Fetches the product page for the price including VAT, the SKU and the stock state.
   * @param product - A builder from {@link initProductBuilders}
   * @returns The completed builder, or void when the page has no price
   * @example
   * ```typescript
   * const detailed = await this.getProductData(builder);
   * detailed?.get('price'); // 550.91
   * ```
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => {
      const html = await this.httpGetHtml({ path: this.detailPath(builder.get('cacheKey')) });
      if (!html) {
        this.logger.warn('No product response', { builder });
        return;
      }
      return this.applyProductPage(builder, html);
    });
  }

  /**
   * Refetches specific products, one product page each. Products that can no longer be ordered
   * are reported as unavailable.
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
   * Fills a seeded builder from the product page addressed by id, which keeps working when the
   * store renames a product or moves it to another category.
   * @param builder - A builder seeded from the ref
   * @param ref - The product to refetch
   * @returns The builder, with current price, stock state and container size
   * @throws SupplierHttpError when the request fails
   * @throws SupplierResponseFormatError when the response has no price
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
      path: this.detailPath(ref.cacheKey),
    });
    const html = (await response?.text()) ?? '';
    const refreshed = this.applyProductPage(builder, html);
    if (!refreshed) {
      throw new SupplierResponseFormatError(
        `Chemiekontor returned no price for product ${ref.cacheKey}`,
      );
    }
    const size = this.packSize(ref.title);
    return refreshed.setQuantity(size?.quantity ?? 1, size?.uom ?? UOM.EA);
  }

  /**
   * Applies a product page to a builder: the price including VAT, the SKU and whether the
   * product can be ordered.
   * @param builder - The builder to fill
   * @param html - The product page
   * @returns The builder, or undefined when the page states no price
   * @example
   * ```typescript
   * this.applyProductPage(builder, html)?.get('price'); // 550.91
   * ```
   * @source
   */
  protected applyProductPage(
    builder: ProductBuilder<Product>,
    html: string,
  ): ProductBuilder<Product> | undefined {
    const page = createDOM(html);
    const offer = page.querySelector('[itemprop="offers"]');
    const price = Number(offer?.querySelector('meta[itemprop="price"]')?.getAttribute('content'));
    if (!offer || !(price > 0)) return undefined;

    const currency =
      offer.querySelector('meta[itemprop="priceCurrency"]')?.getAttribute('content') ?? 'EUR';
    return builder
      .setPricing(price, currency, currency === 'EUR' ? '€' : currency)
      .setSku(offer.querySelector('[itemprop="sku"]')?.textContent?.trim())
      .setAvailability(
        page.querySelector('button.btn-buy') ? AVAILABILITY.IN_STOCK : AVAILABILITY.OUT_OF_STOCK,
      );
  }

  /**
   * Reads the id and name Shopware embeds in a product card.
   * Static because the base class calls `titleSelector` without its `this`.
   * @param card - A product card
   * @returns The card's `data-product-information`, or an empty object when it has none
   * @example
   * ```typescript
   * SupplierChemiekontor.cardInformation(card); // { id: "019cd854…", name: "Ethanol 96.6 % - high purity …" }
   * ```
   * @source
   */
  private static cardInformation(card: Element): Record<string, unknown> {
    try {
      const parsed: unknown = JSON.parse(card.getAttribute('data-product-information') ?? '');
      return isPopulatedObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  /**
   * Builds the path of a product page addressed by product id.
   * @param id - The product id
   * @returns The detail route for that product
   * @example
   * ```typescript
   * this.detailPath('019cd854b19473649170f2671ba55d62');
   * // "/en/detail/019cd854b19473649170f2671ba55d62"
   * ```
   * @source
   */
  private detailPath(id: unknown): string {
    return `${SupplierChemiekontor.DETAIL_PATH}/${String(id)}`;
  }

  /**
   * Reads a container size, totalling a multipack (`20x1 litre` is 20 litres).
   * @param text - A container label or product name
   * @returns The size, or undefined when the text states none
   * @example
   * ```typescript
   * this.packSize('20x1 litre'); // { quantity: 20, uom: 'l' }
   * this.packSize('1,000 litres'); // { quantity: 1000, uom: 'l' }
   * ```
   * @source
   */
  private packSize(text: string): ReturnType<typeof parseQuantity> {
    const total = text.replace(
      MULTIPACK_PATTERN,
      (_match, count: string, size: string, unit: string) =>
        `${Number(count) * Number(size)} ${unit}`,
    );
    return parseQuantity(total);
  }
}
