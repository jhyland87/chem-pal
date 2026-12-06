import { parseQuantity, toMetricQuantity } from '@/helpers/quantity';
import type { ProductBuilder } from '@/utils/ProductBuilder';
import { SupplierBaseShopify } from './SupplierBaseShopify';

/** Matches the `Purity Grade: Food Grade` line ChemicalShop puts in its product descriptions. */
const PURITY_GRADE_PATTERN = /Purity Grade:\s*([^<\n]+)/i;

/**
 * SupplierChemicalShop class that extends SupplierBaseShopify.
 *
 * @remarks
 * ChemicalShop is an Australian store selling food, technical and analytical grade chemicals in
 * pack sizes from 100 g to 100 kg. Uses the Shopify GraphQL Storefront API via their
 * myshopify.com domain. Prices are in AUD.
 *
 * @category Suppliers
 * @example
 * ```typescript
 * const supplier = new SupplierChemicalShop('sodium citrate', 10, new AbortController());
 * for await (const product of supplier) {
 *   console.log(product.title, product.price, product.currencyCode);
 *   // "Sodium Citrate" 10 "AUD"
 * }
 * ```
 * @source
 */
export class SupplierChemicalShop extends SupplierBaseShopify implements ISupplier {
  // Name of supplier (for display purposes)
  public static readonly supplierName: string = 'ChemicalShop';

  // Base URL for HTTP(s) requests
  public static readonly baseURL: string = 'https://www.chemicalshop.com.au';

  // Shipping scope
  public static readonly shipping: ShippingRange = 'domestic';

  // The country code of the supplier.
  public static readonly country: CountryCode = 'AU';

  // The payment methods accepted by the supplier.
  public static readonly paymentMethods: PaymentMethod[] = ['mastercard', 'visa'];

  // Specific products can be refetched by id, so they can be watched for price drops.
  public static readonly supportsPriceAlerts: boolean = true;

  // Pure-search supplier: the initial search returns every field and
  // getProductData is a passthrough, so there's no per-product detail to cache.
  protected readonly skipProductDetailCache: boolean = true;

  // Shopify API URL for GraphQL queries
  protected static readonly apiURL: string = 'australianchemicalshop.myshopify.com';

  /**
   * Sets the product's quantity from its first pack-size variant and its grade from the
   * description. Product titles carry no size, and the description's particle-size line
   * (`Size: 100 micrometre`) is not a pack size, so the variant title is the only reliable source.
   * @param builder - The product builder to enrich
   * @param product - The raw Shopify product node
   * @returns Nothing; the builder's quantity and grade are set when they can be read
   * @example
   * ```typescript
   * this.enrichBuilder(builder, product);
   * // builder.get("quantity") === 100, builder.get("uom") === "g", builder.get("grade") === "Food Grade"
   * ```
   * @source
   */
  protected override enrichBuilder(
    builder: ProductBuilder<Product>,
    product: ShopifyProductNode,
  ): void {
    builder.setGrade(PURITY_GRADE_PATTERN.exec(product.descriptionHtml)?.[1]?.trim());

    const packSize = parseQuantity(product.variants.edges[0]?.node.title ?? '');
    if (!packSize) return;
    const metric = toMetricQuantity(packSize);
    builder.setQuantity(metric.quantity, metric.uom);
  }
}
