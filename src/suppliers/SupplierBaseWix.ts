import { assertResponseFormat } from '@/helpers/supplierErrors';
import { UOM } from '@/constants/common';
import { parsePrice } from '@/helpers/currency';
import type { ProductLookup, ProductRef } from '@/helpers/productRef';
import { parseQuantity } from '@/helpers/quantity';
import { parseChemicalSpecs } from '@/helpers/science';
import { findPdfHref, htmlToAscii, mapDefined } from '@/helpers/utils';
import getFilteredProductsWithHasDiscount from '@/queries/wix-product-query.gql';
import { ProductBuilder } from '@/utils/ProductBuilder';
import { translateAstToWixFilter } from '@/utils/search-query/translators/translateAstToWixFilter';
import { isParsedPrice } from '@/utils/typeGuards/common';
import { isValidVariant } from '@/utils/typeGuards/productbuilder';
import { print } from 'graphql';
import { SupplierBase } from './SupplierBase';
import * as v from 'valibot';

/**
 * Response type for Wix access token requests. Contains authentication and app instance information.
 */
export interface AccessTokenResponse {
  /**
   * Object containing app-specific information keyed by app ID
   */
  apps: {
    [key: string]: {
      /** Instance token for the app */
      instance: string;
      /** Internal ID number for the app */
      intId: number;
    };
  };
  /**
   * Additional dynamic properties that may be present in the response
   */
  [key: string]: unknown;
}

/**
 * Width/height/length measurements for a product or package, with their unit.
 */
export interface WixDimensions {
  /** Length measurement */
  length: number;
  /** Width measurement */
  width: number;
  /** Height measurement */
  height: number;
  /** Unit the measurements are expressed in (e.g. "CM", "IN") */
  unit: string;
}

/**
 * Inventory snapshot attached to an individual product item (variant).
 */
export interface WixItemInventory {
  /** Inventory status (e.g. "IN_STOCK", "OUT_OF_STOCK") */
  status: string;
  /** Quantity on hand, when tracked */
  quantity: number | null;
}

/**
 * Pre-order availability details surfaced on the product-level inventory.
 */
export interface WixPreOrderInfoView {
  /** Whether the product can currently be pre-ordered */
  preOrder: boolean;
  /** Optional message shown alongside the pre-order option */
  message: string | null;
  /** Maximum pre-order quantity, when limited */
  limit: number | null;
}

/**
 * Product-level inventory information, including pre-order availability.
 */
export interface WixProductInventory {
  /** Inventory status (e.g. "IN_STOCK", "OUT_OF_STOCK") */
  status: string;
  /** Quantity on hand, when tracked */
  quantity: number | null;
  /** Whether the product is available for pre-order */
  availableForPreOrder: boolean;
  /** Detailed pre-order availability view */
  preOrderInfoView: WixPreOrderInfoView | null;
}

/**
 * A single entry in a product's additional-info accordion (e.g. "Synonyms", "Tags").
 */
export interface WixAdditionalInfo {
  /** Unique identifier for the info section */
  id: string;
  /** Section heading */
  title: string;
  /** Section body, which may contain HTML markup */
  description: string;
  /** Display order of the section */
  index: number;
}

/**
 * A custom text field configured on the product (e.g. an engraving or note field).
 */
export interface WixCustomTextField {
  /** Machine-readable key for the field */
  key: string;
  /** Human-readable label for the field */
  title: string;
  /** Current value of the field */
  value: string;
  /** Whether the field must be filled in */
  isMandatory: boolean;
  /** Maximum allowed character length */
  inputLimit: number;
}

/**
 * Public and private tag identifiers associated with a product.
 */
export interface WixTags {
  /** Tag IDs visible to shoppers */
  publicTagIds: string[];
  /** Tag IDs visible only to the store owner */
  privateTagIds: string[];
}

/**
 * A downloadable digital file attached to a product.
 */
export interface WixDigitalProductFileItem {
  /** Unique identifier for the file */
  fileId: string;
  /** MIME or file type descriptor */
  fileType: string;
  /** Display file name */
  fileName: string;
}

/**
 * A single encoded video file belonging to a media item.
 */
export interface WixVideoFile {
  /** Direct URL to the video file */
  url: string;
  /** Quality label (e.g. "480p", "720p") */
  quality: string;
  /** Pixel width of the video */
  width: number;
  /** Pixel height of the video */
  height: number;
  /** Container/codec format (e.g. "mp4") */
  format: string;
}

/**
 * A product media item — an image or video shown in the product gallery.
 */
export interface WixMediaItem {
  /** Unique identifier for the media item */
  id: string;
  /** Relative or partial media URL */
  url: string;
  /** Fully-qualified media URL */
  fullUrl: string;
  /** Display order of the media item */
  index: number;
  /** Media type (e.g. "image", "video") */
  mediaType: string;
  /** Pixel width of the media */
  width: number;
  /** Pixel height of the media */
  height: number;
  /** Optional media title */
  title: string | null;
  /** Optional alternative text for accessibility */
  altText: string | null;
  /** Video type, when the media item is a video */
  videoType: string | null;
  /** Encoded video files, when the media item is a video */
  videoFiles: WixVideoFile[];
}

/**
 * Aggregated price-range information for a product with multiple variants.
 */
export interface WixPriceRange {
  /** Lowest price in the range */
  fromPrice: number;
  /** Formatted lowest price */
  fromPriceFormatted: string;
  /** Highest price in the range */
  toPrice: number;
  /** Formatted highest price */
  toPriceFormatted: string;
  /** Whether subscription prices are included in the range */
  includesSubscriptionPrices: boolean;
}

/**
 * A discount applied to a product, expressed as a mode and value.
 */
export interface WixDiscount {
  /** Discount mode (e.g. "PERCENT", "AMOUNT") */
  mode: string;
  /** Discount magnitude in the units implied by the mode */
  value: number;
}

/**
 * Per-unit pricing metadata used to display unit prices (e.g. price per 100g).
 */
export interface WixPricePerUnitData {
  /** Total quantity contained in the product */
  totalQuantity: number;
  /** Measurement unit for the total quantity */
  totalMeasurementUnit: string;
  /** Base quantity used for the per-unit price */
  baseQuantity: number;
  /** Measurement unit for the base quantity */
  baseMeasurementUnit: string;
}

/**
 * Owner-only cost and profit figures for a product.
 */
export interface WixCostAndProfitData {
  /** Raw item cost */
  itemCost: number;
  /** Formatted item cost */
  formattedItemCost: string;
  /** Raw profit amount */
  profit: number;
  /** Formatted profit amount */
  formattedProfit: string;
  /** Profit margin as a fraction */
  profitMargin: number;
}

/**
 * Details of an automatic item-level discount rule applied to a product.
 */
export interface WixItemDiscount {
  /** Identifier of the discount rule */
  discountRuleId: string;
  /** Name of the discount rule */
  discountRuleName: string;
  /** Price after the discount is applied */
  priceAfterDiscount: number;
  /** Numeric amount of the price after discount */
  priceAfterDiscountAmount: number;
  /** Formatted discount amount */
  discountAmount: string;
  /** Numeric discount amount */
  discountAmountValue: number;
  /** Automatic discount price per unit */
  automaticDiscountPricePerUnit: number;
  /** Formatted automatic discount price per unit */
  formattedAutomaticDiscountPricePerUnit: string;
  /** Names of the automatic discount rules applied */
  automaticDiscountRuleNames: string[];
}

/**
 * A ribbon (badge) with an identifier and the number of products carrying it.
 */
export interface WixRibbonWithId {
  /** Unique identifier for the ribbon */
  id: string;
  /** Display name of the ribbon */
  name: string;
  /** Number of products that carry this ribbon */
  productAmount: number;
}

/**
 * A breadcrumb entry describing the product's position in the category tree.
 */
export interface WixBreadcrumb {
  /** Unique identifier for the breadcrumb node */
  id: string;
  /** Display name of the breadcrumb node */
  name: string;
  /** URL slug of the breadcrumb node */
  slug: string;
}

/**
 * A member product within a product group, with its selected choice.
 */
export interface WixGroupMember {
  /** Identifier of the member product */
  productId: string;
  /** URL slug of the member product */
  slug: string;
  /** Inventory availability status of the member */
  inventoryAvailabilityStatus: string;
  /** The option choice that this member represents */
  choice: ProductSelection;
}

/**
 * Grouping information that ties variant products together under a single group.
 */
export interface WixGroupInfo {
  /** Identifier of the product group */
  productGroupId: string;
  /** Identifier of the grouping customization */
  groupingCustomizationId: string;
  /** Member products belonging to the group */
  members: WixGroupMember[];
}

/**
 * The cheapest variant of a product, used to display "from" pricing.
 */
export interface WixMinPriceVariant {
  /** Identifier of the variant */
  id: string;
  /** SKU of the variant */
  sku: string | null;
  /** Actual (selling) price of the variant */
  actualPrice: number;
  /** Formatted actual price */
  formattedActualPrice: string;
  /** Compare-at (original) price of the variant */
  compareAtPrice: number;
  /** Formatted compare-at price */
  formattedCompareAtPrice: string;
}

/**
 * Summary counts describing a product's variant inventory.
 */
export interface WixProductItemsSummary {
  /** Total number of product items (variants) */
  productItemsCount: number;
  /** Number of product items currently in stock */
  inStockProductItemsCount: number;
  /** Aggregate inventory quantity across all items */
  inventoryQuantity: number;
}

/**
 * Represents a specific product item with its price and options. Used for product variations.
 */
export interface ProductItem {
  /** Unique identifier for the product item */
  id: string;
  /** Array of selected option IDs that define this specific product variation */
  optionsSelections: number[];
  /** Whether this item is visible in the storefront */
  isVisible?: boolean;
  /** Whether this item is available for pre-order */
  availableForPreOrder?: boolean;
  /** SKU of the item, when set */
  sku?: string | null;
  /** Price surcharge applied on top of the base price for this item */
  surcharge?: number;
  /** Weight of the item */
  weight?: number;
  /** Numeric price value of the product item */
  price: number;
  /** Compare-at (original) price of the item */
  comparePrice?: number;
  /** Discounted price of the item */
  discountedPrice?: number;
  /** Per-unit price of the item, when applicable */
  pricePerUnit?: number | null;
  /** Human-readable formatted price string (e.g. "$19.99") */
  formattedPrice: string;
  /** Formatted compare-at price */
  formattedComparePrice?: string;
  /** Formatted discounted price */
  formattedDiscountedPrice?: string;
  /** Formatted per-unit price */
  formattedPricePerUnit?: string | null;
  /** Whether inventory is tracked for this item */
  isTrackingInventory?: boolean | null;
  /** Whether this item currently has a discount applied */
  hasDiscount?: boolean;
  /** Inventory snapshot for this item */
  inventory?: WixItemInventory | null;
  /** Physical dimensions of the product item */
  productDimensions?: WixDimensions | null;
  /** Physical dimensions of the item's package */
  packageDimensions?: WixDimensions | null;
}

/**
 * Represents a product option (e.g. size, color) that can be selected for a product.
 */
export interface ProductOption {
  /** Unique identifier for the option */
  id: string;
  /** Machine-readable key identifier for the option */
  key: string;
  /** Human-readable display title of the option */
  title: string;
  /** Type of option UI control (e.g. "dropdown", "radio") */
  optionType: string;
  /** Array of available selections for this option */
  selections: ProductSelection[];
}

/**
 * Represents a specific selection choice within a product option.
 */
export interface ProductSelection {
  /** Unique numeric identifier for the selection */
  id: number;
  /** Display value of the selection */
  value: string;
  /** Additional descriptive text for the selection */
  description: string;
  /** Machine-readable key identifier for the selection */
  key: string;
  /** Indicates whether this selection is currently in stock */
  inStock: boolean | null;
}

/**
 * Represents a complete product with all its details, options, and variations.
 */
export interface ProductObject {
  /** Unique identifier for the product */
  id: string;
  /** Internal handle identifier */
  handleId: string;
  /** Display name of the product */
  name: string;
  /** Detailed product description, which may contain HTML markup */
  description: string;
  /** Base price of the product before options */
  price: number;
  /** Compare-at (original) price */
  comparePrice: number;
  /** Discounted price */
  discountedPrice: number;
  /** Per-unit price, when applicable */
  pricePerUnit: number | null;
  /** Human-readable formatted price string (e.g. "$19.99") */
  formattedPrice: string;
  /** Formatted compare-at price */
  formattedComparePrice: string;
  /** Formatted discounted price */
  formattedDiscountedPrice: string;
  /** Formatted per-unit price */
  formattedPricePerUnit: string | null;
  /** Ribbon (badge) text shown on the product */
  ribbon: string;
  /** Discount percentage rate applied to the product */
  discountPercentRate: number;
  /** Currency code for the product's prices (e.g. "USD") */
  currency: string;
  /** Stock keeping unit identifier */
  sku: string;
  /** Whether product items are individually managed */
  isManageProductItems: boolean;
  /** Whether the product is visible in the storefront */
  isVisible: boolean;
  /** Indicates whether the product is currently available for purchase */
  isInStock: boolean;
  /** Whether the product is sellable */
  isSellable: boolean;
  /** Whether the product has selectable options */
  hasOptions: boolean;
  /** Pre-order availability across the product's items */
  productItemsPreOrderAvailability: string;
  /** Whether inventory is tracked for the product */
  isTrackingInventory: boolean;
  /** Weight of the product */
  weight: number;
  /** Canonical page URL of the product */
  pageUrl: string | null;
  /** Classification or category of the product */
  productType: string;
  /** SEO title */
  seoTitle: string | null;
  /** SEO description */
  seoDescription: string | null;
  /** Serialized SEO metadata as a JSON string */
  seoJson: string;
  /** URL-friendly identifier used in product page links */
  urlPart: string;
  /** Creation timestamp (epoch milliseconds) */
  creationDate: number;
  /** Last-updated timestamp (epoch milliseconds) */
  lastUpdated: number;
  /** Manufacturer or brand name of the product */
  brand: string | null;
  /** Identifier of the product's main category */
  mainCategoryId: string | null;
  /** Whether the product uses the V3 catalog schema */
  isV3: boolean;
  /** Identifiers of all categories the product belongs to */
  categoryIds: string[];
  /** Formatted minimum price when purchased with a subscription */
  formattedMinPriceWithSubscription: string | null;
  /** Formatted minimum compare-at price when purchased with a subscription */
  formattedMinComparePriceWithSubscription: string | null;
  /** Additional-info accordion sections (e.g. synonyms, hazards) */
  additionalInfo: WixAdditionalInfo[];
  /** Custom text fields configured on the product */
  customTextFields: WixCustomTextField[];
  /** Public and private tag identifiers */
  tags: WixTags | null;
  /** Downloadable digital files attached to the product */
  digitalProductFileItems: WixDigitalProductFileItem[];
  /** Array of available customization options for the product */
  options: ProductOption[];
  /** Array of specific product variations with their unique combinations */
  productItems: ProductItem[];
  /** Summary counts describing the product's variant inventory */
  productItemsSummary: WixProductItemsSummary | null;
  /** Media gallery (images and videos) for the product */
  media: WixMediaItem[];
  /** Aggregated price range across the product's variants */
  priceRange: WixPriceRange | null;
  /** Discount applied to the product */
  discount: WixDiscount | null;
  /** Per-unit pricing metadata */
  pricePerUnitData: WixPricePerUnitData | null;
  /** Owner-only cost and profit figures */
  costAndProfitData: WixCostAndProfitData | null;
  /** Automatic item-level discount details */
  itemDiscount: WixItemDiscount | null;
  /** Product-level inventory information */
  inventory: WixProductInventory | null;
  /** Physical dimensions of the product */
  productDimensions: WixDimensions | null;
  /** Physical dimensions of the product's package */
  packageDimensions: WixDimensions | null;
  /** Ribbon with identifier and product count */
  ribbonWithId: WixRibbonWithId | null;
  /** Breadcrumb trail describing the product's category path */
  breadcrumbs: WixBreadcrumb[] | null;
  /** Grouping information tying variant products together */
  groupInfo: WixGroupInfo | null;
  /** The cheapest variant, used for "from" pricing */
  minPriceVariant: WixMinPriceVariant | null;
  /** Array of variant products */
  variants?: ProductObject[];
}

/**
 * Represents the request parameters for querying the Wix product catalog.
 */
export interface QueryRequestParameters {
  /** Operation identifier */
  o: string;
  /** Source identifier */
  s: string;
  /** GraphQL query string */
  q: string;
  /** JSON stringified variables for the query */
  v: string;
}

/** A single field-match condition in a Wix filter tree. */
export interface WixTermFilter {
  term: {
    /** Field to filter on */
    field: string;
    /** Operation to perform (e.g. equals, contains) */
    op: string;
    /** Values to filter by */
    values: string[];
  };
}

/**
 * A node in a Wix filter tree. Either a leaf {@link WixTermFilter} or a
 * boolean combinator (`and`/`or`/`not`) used to express advanced searches.
 */
export type WixFilterNode =
  | WixTermFilter
  | { and: WixFilterNode[] }
  | { or: WixFilterNode[] }
  | { not: WixFilterNode };

/**
 * Variables used in GraphQL queries for the Wix product catalog.
 */
export interface GraphQLQueryVariables {
  /** ID of the main collection to query */
  mainCollectionId: string;
  /** Number of items to skip in pagination */
  offset: number;
  /** Maximum number of items to return */
  limit: number;
  /** Sort criteria for the results */
  sort: string | null;
  /** Filter criteria for the query */
  filters: WixFilterNode;
}

/**
 * Response type for Wix product catalog queries, containing paginated product data.
 */
export interface QueryResponse {
  /** Root response data object */
  data: {
    /** Catalog information */
    catalog: {
      /** Category information */
      category: {
        /** Total number of products in the category */
        numOfProducts: number;
        /** Paginated product data with metadata */
        productsWithMetaData: {
          /** Total count of all available products matching the query */
          totalCount: number;
          /** Array of products in the current page */
          list: ProductObject[];
        };
      };
    };
  };
}

/**
 * Minimal shape every Wix product must satisfy for the supplier to consume it.
 * Only the fields actually read while building a product are required — the
 * Wix response carries many more, but they are optional from our perspective.
 * `media` and `additionalInfo` (read for image/SDS/chemical properties) are
 * validated only as arrays — like `productItems`/`options`, their per-item
 * shape is guarded at the point of use so a stray entry can't reject the whole
 * response — and stay optional since a product may legitimately carry none.
 */
const wixProductSchema = v.object({
  id: v.string(),
  name: v.string(),
  description: v.string(),
  sku: v.string(),
  urlPart: v.string(),
  price: v.number(),
  formattedPrice: v.string(),
  productItems: v.array(v.unknown()),
  options: v.array(v.unknown()),
  media: v.optional(v.array(v.unknown())),
  additionalInfo: v.optional(v.array(v.unknown())),
});

const validSearchResponseSchema = v.object({
  data: v.object({
    catalog: v.object({
      category: v.object({
        productsWithMetaData: v.object({
          totalCount: v.number(),
          list: v.array(wixProductSchema),
        }),
      }),
    }),
  }),
});

/**
 * Type guard to validate if a response matches the Wix QueryResponse structure.
 * Performs deep validation of the response object including the nested catalog structure,
 * products metadata, and ensures all products in the list are valid Wix products.
 *
 * @category Typeguards
 * @param response - Response object to validate
 * @returns Type predicate indicating if response is a valid QueryResponse
 * @example
 * ```typescript
 * // Valid search response
 * const validResponse = {
 *   data: {
 *     catalog: {
 *       category: {
 *         productsWithMetaData: {
 *           totalCount: 1,
 *           list: [
 *             {
 *               price: 29.99,
 *               formattedPrice: "$29.99",
 *               name: "Sodium Chloride",
 *               urlPart: "sodium-chloride",
 *               productItems: [],
 *               options: []
 *             }
 *           ]
 *         }
 *       }
 *     }
 *   }
 * };
 *
 * if (isValidSearchResponse(validResponse)) {
 *   console.log("Valid search response");
 *   const firstProduct = validResponse.data.catalog.category.productsWithMetaData.list[0];
 *   console.log("First product:", firstProduct.name);
 * }
 * ```
 * @source
 */
export function isValidSearchResponse(response: unknown): response is QueryResponse {
  return v.safeParse(validSearchResponseSchema, response).success;
}

/**
 * Type guard to validate if an object is a valid Wix ProductObject.
 * Checks for the presence and correct types of all required product properties
 * including price, name, URL, and validates all product items and options.
 *
 * @category Typeguards
 * @param product - Object to validate as ProductObject
 * @returns Type predicate indicating if product is a valid ProductObject
 * @example
 * ```typescript
 * // Valid product object
 * const validProduct = {
 *   id: "prod_123",
 *   name: "Sodium Chloride",
 *   description: "ACS reagent grade",
 *   sku: "NACL-500",
 *   urlPart: "sodium-chloride",
 *   price: 29.99,
 *   formattedPrice: "$29.99",
 *   productItems: [
 *     {
 *       id: "item_123",
 *       formattedPrice: "$29.99",
 *       price: 29.99,
 *       optionsSelections: [1]
 *     }
 *   ],
 *   options: [
 *     {
 *       selections: [
 *         { id: "opt_1", value: "500g", description: "500g Bottle", key: "size", inStock: true }
 *       ]
 *     }
 *   ]
 * };
 *
 * if (isWixProduct(validProduct)) {
 *   console.log("Valid product:", validProduct.name);
 *   console.log("Price:", validProduct.formattedPrice);
 * }
 * ```
 * @source
 */
export function isWixProduct(product: unknown): product is ProductObject {
  const parsed = v.safeParse(wixProductSchema, product);
  if (!parsed.success) {
    return false;
  }

  const p = parsed.output;

  if (!p.productItems.every((item) => isProductItem(item))) {
    return false;
  }

  if (p.options.length > 0) {
    const firstOption = p.options[0] as { selections?: unknown[] };
    if (!firstOption?.selections?.every((s) => isProductSelection(s))) {
      return false;
    }
  }

  return true;
}

const productItemSchema = v.object({
  id: v.string(),
  formattedPrice: v.string(),
  price: v.number(),
  optionsSelections: v.pipe(v.array(v.number()), v.minLength(1)),
});

/**
 * Type guard to validate if an object is a valid Wix ProductItem.
 * Checks for the presence and correct types of all required item properties
 * including ID, price, and ensures optionsSelections is a non-empty array.
 *
 * @category Typeguards
 * @param item - Object to validate as ProductItem
 * @returns Type predicate indicating if item is a valid ProductItem
 * @example
 * ```typescript
 * // Valid product item
 * const validItem = {
 *   id: "item_123",
 *   formattedPrice: "$29.99",
 *   price: 29.99,
 *   optionsSelections: [1]
 * };
 *
 * if (isProductItem(validItem)) {
 *   console.log("Valid product item:", validItem.id);
 *   console.log("Price:", validItem.formattedPrice);
 * }
 * ```
 * @source
 */
export function isProductItem(item: unknown): item is ProductItem {
  return v.safeParse(productItemSchema, item).success;
}

const productSelectionSchema = v.object({
  id: v.union([v.string(), v.number()]),
  value: v.string(),
  description: v.string(),
  key: v.string(),
  inStock: v.union([v.boolean(), v.null_()]),
});

/**
 * Type guard to validate if an object is a valid Wix ProductSelection.
 * Checks for the presence and correct types of all required selection properties
 * including ID (which can be string or number), value, description, key, and inStock.
 *
 * @category Typeguards
 * @param selection - Object to validate as ProductSelection
 * @returns Type predicate indicating if selection is a valid ProductSelection
 * @example
 * ```typescript
 * // Valid product selection (string ID)
 * const validSelection = {
 *   id: "opt_1",
 *   value: "500g",
 *   description: "500g Bottle",
 *   key: "size",
 *   inStock: true
 * };
 *
 * if (isProductSelection(validSelection)) {
 *   console.log("Valid selection:", validSelection.value);
 *   console.log("In stock:", validSelection.inStock);
 * }
 * ```
 * @source
 */
export function isProductSelection(selection: unknown): selection is ProductSelection {
  return v.safeParse(productSelectionSchema, selection).success;
}

/**
 * SupplierBaseWix class that extends SupplierBase and implements AsyncIterable<Product>.
 * @abstract
 * @category Suppliers
 * @source
 */
export abstract class SupplierBaseWix
  extends SupplierBase<ProductObject, Product>
  implements ISupplier
{
  /** Access token for Wix API authentication */
  protected accessToken: string = '';

  /** Ecom app ID for Wix API authentication */
  protected readonly ecomAppId: string = '1380b703-ce81-ff05-f115-39571d94dfcd';

  /** Categories for Wix API */
  protected readonly categories: Record<string, string> = {
    all: '00000000-000000-000000-000000000001',
  };

  /** Default values for products */
  protected productDefaults = {
    uom: UOM.EA,
    quantity: 1,
    currencyCode: 'USD',
    currencySymbol: '$',
  };

  protected readonly minMatchPercentage: number = 45;

  // Wix's catalog filter supports and/or/not, so advanced queries are translated
  // server-side instead of using the keyword-only fallback.
  protected readonly supportsNativeAdvancedSearch: boolean = true;

  // One request fetches the whole batch.
  protected refreshBatchSize: number = 100;

  /**
   * Derives the unique product key from a Wix product object: its stable
   * catalog product id (the same value passed to `.setID`).
   * @param data - The raw Wix product object
   * @returns The product's id
   * @example
   * ```typescript
   * this.getUniqueProductKey(product); // "d1e2f3a4-..."
   * ```
   * @source
   */
  protected getUniqueProductKey(data: ProductObject): string {
    return String(data.id);
  }

  /**
   * Sets up the Wix API access by retrieving and setting the access token.
   * This method must be called before making any API requests.
   * @returns Promise that resolves when the access token is set
   * @example
   * ```typescript
   * await this.setup();
   * // Now the access token is set and API requests can be made
   * ```
   * @source
   */
  protected async setup(): Promise<void> {
    const accessTokenResponse = await fetch(`${this.baseURL}/_api/v1/access-tokens`, {
      credentials: 'include',
      headers: {
        accept: '*/*',
        'accept-language': 'en-US,en;q=0.5',
        'cache-control': 'no-cache',
        pragma: 'no-cache',
        priority: 'u=1, i',
        referer: this.baseURL,
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
      },
    });

    const data = await accessTokenResponse.json();
    this.accessToken = data.apps[this.ecomAppId].accessToken;
    this.headers = {
      ...this.headers,
      Authorization: this.accessToken,
    };
  }

  /**
   * Get the GraphQL variables for the Wix API
   *
   * @param query - The query to search for
   * @returns The GraphQL variables
   * @source
   */
  protected getGraphQLVariables(query: string): GraphQLQueryVariables {
    const parsed = this.getAst();
    const filters: WixFilterNode = parsed.isAdvanced
      ? translateAstToWixFilter(parsed.ast)
      : { term: { field: 'name', op: 'CONTAINS', values: [`*${query}*`] } };
    return {
      mainCollectionId: this.categories.all,
      offset: 0,
      limit: 150,
      sort: null,
      filters,
    } satisfies GraphQLQueryVariables;
  }

  /**
   * Query products from the Wix API
   *
   * @param query - The query to search for
   * @param limit - The limit of products to return
   * @returns A promise that resolves when the products are queried
   * @source
   */
  protected async queryProducts(
    query: string,
    limit: number = this.limit,
  ): Promise<ProductBuilder<Product>[] | void> {
    const productResults = await this.fetchProducts(this.getGraphQLVariables(query));
    const fuzzResults = this.fuzzyFilterAst<ProductObject>(productResults);

    this.logger.debug('Applied fuzzy filter to product results', {
      query,
      productResults,
      fuzzResults,
    });

    return this.initProductBuilders(fuzzResults.slice(0, limit));
  }

  /**
   * Runs the catalog query.
   *
   * @param graphQLVariables - The query's variables, including its filter
   * @returns The matching products
   * @throws SupplierResponseFormatError when the response is invalid
   * @example
   * ```typescript
   * await this.fetchProducts(this.getGraphQLVariables('acetone')); // [{ id: 'd1e2…', … }]
   * ```
   * @source
   */
  private async fetchProducts(graphQLVariables: GraphQLQueryVariables): Promise<ProductObject[]> {
    // The .gql import is a parsed DocumentNode (vite-plugin-graphql-loader);
    // the Wix endpoint wants the raw query text in the `q` param, so print it.
    const graphQLQuery = print(getFilteredProductsWithHasDiscount);

    const response = await this.httpGetJson({
      path: '_api/wix-ecommerce-storefront-web/api',
      params: {
        o: 'getFilteredProducts',
        s: 'WixStoresWebClient',
        q: graphQLQuery,
        v: JSON.stringify(graphQLVariables),
      },
    });

    assertResponseFormat(isValidSearchResponse(response), 'Invalid or empty Wix query response', {
      cause: { response, graphQLQuery, graphQLVariables, supplier: this.supplierName },
    });
    return response.data.catalog.category.productsWithMetaData.list;
  }

  /**
   * Fetches specific products in one request by their catalog ids.
   *
   * @param refs - The products to fetch
   * @returns Builders for the products found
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
    const products = await this.fetchProducts({
      mainCollectionId: this.categories.all,
      offset: 0,
      limit: refs.length,
      sort: null,
      filters: { term: { field: 'id', op: 'IN', values: refs.map((ref) => ref.cacheKey) } },
    });
    return { builders: this.initProductBuilders(products) };
  }

  /**
   * Initialize product builders from Wix search response data.
   * Transforms Wix product objects into ProductBuilder instances, handling:
   * - Basic product information (name, URL, supplier)
   * - Pricing information with currency details
   * - Product descriptions
   * - Product IDs and SKUs
   * - CAS number extraction from product text
   * - Complex variant handling:
   *   - Merges product items with their price and quantity information
   *   - Processes product selections for variant options
   *   - Handles multiple variant attributes and their values
   *
   * @param results - Array of Wix product objects from search results
   * @returns Array of ProductBuilder instances initialized with Wix product data
   * @example
   * ```typescript
   * const results = await this.queryProducts("sodium chloride");
   * if (results) {
   *   const builders = this.initProductBuilders(results);
   *   // Each builder contains parsed product data from Wix
   *   for (const builder of builders) {
   *     const product = await builder.build();
   *     console.log(product.title, product.price, product.variants);
   *   }
   * }
   * ```
   * @source
   */
  protected initProductBuilders(results: ProductObject[]): ProductBuilder<Product>[] {
    return mapDefined(results, (product) => {
      if (!product.price) {
        this.logger.warn('Dropping product: no price', {
          product,
        });
        return;
      }

      // Build selectionId -> parsed quantity map across ALL options.
      const selectionIndex = new Map<number, ReturnType<typeof parseQuantity>>();
      for (const option of product.options ?? []) {
        for (const selection of option.selections ?? []) {
          if (!isProductSelection(selection)) {
            this.logger.warn('Invalid product selection', { selection });
            continue;
          }
          const parsed = parseQuantity(selection.value);
          if (parsed) {
            selectionIndex.set(selection.id, parsed);
          }
        }
      }

      // Track which selection IDs are covered by explicit productItems.
      const coveredSelectionIds = new Set<number>();

      // Resolve explicit productItems first.
      const productVariants = mapDefined(product.productItems, (item: ProductItem) => {
        if (!isProductItem(item)) {
          this.logger.warn('Invalid product item', { item });
          return;
        }

        // The discounted price equals the regular one when nothing is on sale.
        const parsedPrice = parsePrice(
          item.formattedDiscountedPrice ??
            item.formattedPrice ??
            product.formattedDiscountedPrice ??
            product.formattedPrice,
        );
        if (!isParsedPrice(parsedPrice)) {
          this.logger.warn('Dropping product item: unparseable formattedPrice', {
            item,
            product,
          });
          return;
        }

        const resolvedQuantities = mapDefined(item.optionsSelections ?? [], (selectionId) => {
          coveredSelectionIds.add(selectionId);
          return selectionIndex.get(selectionId);
        });

        const quantityInfo = resolvedQuantities.find((q) => q && 'uom' in q);
        if (!quantityInfo) {
          this.logger.warn('Dropping product item: no quantityInfo', {
            item,
            product,
          });
          return;
        }

        return {
          ...parsedPrice,
          ...quantityInfo,
          id: item.id,
        };
      });

      // Synthesize the implicit default variant from the parent price.
      // Wix omits the default variant from productItems, so any selection
      // that wasn't covered above represents the parent's price point.
      const parentParsedPrice = parsePrice(
        product.formattedDiscountedPrice ?? product.formattedPrice,
      );
      if (isParsedPrice(parentParsedPrice)) {
        for (const option of product.options ?? []) {
          for (const selection of option.selections ?? []) {
            if (coveredSelectionIds.has(selection.id)) continue;
            const quantityInfo = selectionIndex.get(selection.id);
            if (!quantityInfo || !('uom' in quantityInfo)) continue;

            productVariants.push({
              ...parentParsedPrice,
              ...quantityInfo,
              id: `${product.id}:${selection.id}`, // synthetic — no real Wix variant ID
            });
            coveredSelectionIds.add(selection.id);
          }
        }
      }

      // Sort variants by quantity within the same UOM, falling back to price.
      productVariants.sort((a, b) => {
        if (a.uom === b.uom) return a.quantity - b.quantity;
        return a.price - b.price;
      });

      if (!isParsedPrice(parentParsedPrice)) {
        this.logger.warn('Dropping product: unparseable formattedPrice', {
          id: product.id,
          name: product.name,
          formattedPrice: product.formattedPrice,
          product,
        });
        return;
      }

      // The parent's own quantity/uom should come from the variant whose
      // price matches the parent price, not just the first variant.
      let parentVariant =
        productVariants.find((v) => v.price === parentParsedPrice.price) ?? productVariants[0];

      // Wix omits options entirely for single-size products, leaving no variant to read the
      // quantity off. Give the supplier a chance to recover it from elsewhere on the product
      // (see getFallbackQuantity) before the listing is dropped.
      if (!parentVariant) {
        const fallbackQuantity = this.getFallbackQuantity(product);
        if (fallbackQuantity && 'uom' in fallbackQuantity) {
          parentVariant = {
            ...parentParsedPrice,
            ...fallbackQuantity,
            id: String(product.id),
          };
          productVariants.push(parentVariant);
        }
      }

      if (!parentVariant || !('quantity' in parentVariant) || !('uom' in parentVariant)) {
        // No quantity/uom could be derived from Wix options or productItems. Suppliers
        // that store the size only in the product name (e.g. "Adrafinil 100 grams") land
        // here and are dropped, since this method never parses the name for quantity.
        this.logger.warn('Dropping product: no quantity/uom from Wix options or productItems', {
          id: product.id,
          name: product.name,
          optionCount: product.options?.length ?? 0,
          productItemCount: product.productItems?.length ?? 0,
          variantCount: productVariants.length,
          product,
          productVariants,
        });
        return;
      }

      const builder = new ProductBuilder<Product>(this.baseURL);

      builder
        .setBasicInfo(
          product.name,
          `${this.baseURL}/product-page/${product.urlPart}`,
          this.supplierName,
        )
        .setMatchPercentage(this.matchScoreOf(product))
        .setPricing(
          parentParsedPrice.price,
          parentParsedPrice.currencyCode,
          parentParsedPrice.currencySymbol,
        )
        .setAvailability(product.isInStock)
        .setQuantity(parentVariant.quantity, parentVariant.uom)
        .setID(product.id)
        .setSku(product.sku)
        .setDescription(htmlToAscii(product.description))
        .setVariants(productVariants.filter(isValidVariant))
        .setCacheKey(this.getUniqueProductKey(product));

      this.applyChemicalProperties(builder, product);

      return builder;
    });
  }

  /**
   * Last-resort quantity lookup for a Wix product that carries no options and no productItems,
   * called by {@link initProductBuilders} just before such a product would be dropped. The base
   * implementation gives up; suppliers that encode the size somewhere else on the product (a SKU
   * segment, the name, a spec line) override this to recover it.
   * @param product - The raw Wix product object from the search response
   * @returns The parsed quantity/uom, or nothing when none can be derived
   * @example
   * ```typescript
   * this.getFallbackQuantity(product); // { quantity: 500, uom: "g" } | undefined
   * ```
   * @source
   */
  protected getFallbackQuantity(product: ProductObject): ReturnType<typeof parseQuantity> {
    this.logger.debug('No fallback quantity strategy for supplier', {
      supplier: this.supplierName,
      id: product.id,
    });
    return;
  }

  /**
   * Populates a product builder with the chemical and media properties that live in a Wix
   * product's free-form copy. Both Wix suppliers (FTF, BioFuran) scatter these across the
   * `description` and `additionalInfo` accordions in loosely-structured HTML, so the values are
   * parsed tolerantly via {@link parseChemicalSpecs} / {@link findPdfHref} and only applied when
   * found. Image comes from the first photo in the media gallery; CAS is extracted from the
   * product name and copy by {@link ProductBuilder.setCAS}.
   *
   * @param builder - The product builder to populate (mutated in place)
   * @param product - The raw Wix product object from the search response
   * @returns Nothing; the builder is mutated in place
   * @example
   * ```typescript
   * const builder = new ProductBuilder<Product>(this.baseURL);
   * this.applyChemicalProperties(builder, product);
   * // builder now carries images, sdsUrl, purity, formula, moleweight, smiles and cas
   * ```
   * @source
   */
  protected applyChemicalProperties(
    builder: ProductBuilder<Product>,
    product: ProductObject,
  ): void {
    // Specs and SDS links live in the description and/or the additional-info accordions;
    // parse both together so a supplier's layout (FTF vs BioFuran) doesn't matter.
    const additionalInfoHtml = (product.additionalInfo ?? [])
      .map((info) => info.description)
      .join('\n');
    const copy = `${product.description ?? ''}\n${additionalInfoHtml}`;

    // The setters ignore undefined/invalid input, so the parser output can be passed straight in.
    const photo = (product.media ?? []).find((item) => item.mediaType === 'PHOTO' && item.fullUrl);
    const specs = parseChemicalSpecs(copy);

    builder
      .setImage(photo?.fullUrl, photo?.title ?? product.name)
      .setSDSUrl(findPdfHref(copy))
      .setPurity(specs.purity)
      .setGrade(specs.grade)
      .setFormula(specs.formula)
      .setMoleweight(specs.molecularWeight)
      .setSmiles(specs.smiles)
      // CAS appears in the product name (BioFuran) and/or the copy (both); setCAS extracts it.
      .setCAS(`${product.name}\n${copy}`);
  }

  /**
   * Get the product data from the Wix API
   *
   * @param product - The product to get the data for
   * @returns A promise that resolves to the product data or void if the product has no price
   * @source
   */
  protected async getProductData(
    product: ProductBuilder<Product>,
  ): Promise<ProductBuilder<Product> | void> {
    return this.getProductDataWithCache(product, async (builder) => builder);
  }

  /**
   * Selects the title of a product from the search response
   * @param data - Product object from search response
   * @returns - The title of the product
   * @source
   */
  protected titleSelector(data: ProductObject): string {
    return data.name;
  }
}
