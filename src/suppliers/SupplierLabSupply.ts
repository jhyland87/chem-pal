import { decodeHTMLEntities } from '@/helpers/utils';
import {
  SupplierBaseWoocommerce,
  type WooCommerceSearchResponseItem,
} from './SupplierBaseWoocommerce';

/** The label Lab Supply puts in front of a variation's pack size (`Size & Grade: ACETN 2.5L AR`). */
const SIZE_LABEL_PATTERN = /^size\s*&\s*grade:\s*/i;

/**
 * Supplier class for Lab Supply, an Australian laboratory supplier using the WooCommerce
 * platform.
 *
 * @remarks
 * Lab Supply sells reagents, glassware and labware to the public. Prices are in AUD. Product
 * names carry no pack size: each chemical is one product whose sizes are variations under a
 * `Size & Grade` attribute, with values such as `ACETN 2.5L AR` (product code, size, grade). The
 * attribute terms are offered as quantity sources and used as the variant titles. Uses the
 * WooCommerce Store API.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierLabSupply('acetone', 10, new AbortController());
 * await supplier.execute((product) => {
 *   console.log(product.title, product.price, product.currencyCode, product.quantity, product.uom);
 *   // "Acetone" 87 "AUD" 500 "ml"
 * });
 * ```
 *
 * @see https://labsupply.com.au/
 * @see https://labsupply.com.au/wp-json/wc/store/v1/products
 * @source
 */
export class SupplierLabSupply extends SupplierBaseWoocommerce implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'Lab Supply';

  // The base URL for the supplier's website.
  public static readonly baseURL: string = 'https://labsupply.com.au';

  // Shipping scope for Lab Supply
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'AU';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa', 'ach', 'cash'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  /**
   * Offers the attribute terms as quantity sources, since product names state no pack size.
   * @param item - The raw WooCommerce search response item
   * @returns The term names of every product attribute
   * @example
   * ```typescript
   * this.getAdditionalQuantityStrings({ attributes: [{ terms: [{ name: 'ACETN 2.5L AR' }] }] });
   * // ["ACETN 2.5L AR"]
   * ```
   * @source
   */
  protected override getAdditionalQuantityStrings(item: WooCommerceSearchResponseItem): string[] {
    if (!Array.isArray(item.attributes)) return [];
    return item.attributes.flatMap((attribute) => attribute.terms?.map((term) => term.name) ?? []);
  }

  /**
   * Treats `Size & Grade` (sent entity-encoded, in either letter case) as the pack-size attribute.
   * @param name - The attribute name as the Store API returns it
   * @returns True for any attribute whose name starts with "size"
   * @example
   * ```typescript
   * this.isSizeAttribute('Size &amp; grade'); // true
   * ```
   * @source
   */
  protected override isSizeAttribute(name: string): boolean {
    return name.toLowerCase().startsWith('size');
  }

  /**
   * Titles a variant with its size and grade, since every variation shares the product's name.
   * @param data - The raw variant detail data
   * @returns The variation's value without its label, or the product name when it has none
   * @example
   * ```typescript
   * this.getVariantTitle({ name: 'Acetone', variation: 'Size &amp; grade: ACETN 2.5L AR' });
   * // "ACETN 2.5L AR"
   * ```
   * @source
   */
  protected override getVariantTitle(data: WooCommerceSearchResponseItem): string {
    const variation = decodeHTMLEntities(data.variation ?? '').replace(SIZE_LABEL_PATTERN, '');
    return variation || super.getVariantTitle(data);
  }
}
