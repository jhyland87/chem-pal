import { UOM } from '@/constants/common';
// Importing SupplierCache just so tsdoc comments work.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import type { SupplierCache } from '@/utils/SupplierCache';
import type { ColumnMeta } from '@tanstack/react-table';
import { Column, Row, RowData } from '@tanstack/react-table';

declare global {
  /**
   * A JSON scalar: the leaf value of any parsed JSON / JSON-LD tree.
   * @example
   * ```ts
   * const values: JsonPrimitive[] = ["CHEM027", 5.8, true, null];
   * ```
   */
  type JsonPrimitive = string | number | boolean | null;

  /**
   * Any value that can appear in parsed JSON: a {@link JsonPrimitive}, an array
   * of values, or a nested {@link JsonObject}. Mirrors the recursive shape of
   * `JSON.parse` output.
   * @example
   * ```ts
   * const v: JsonValue = { name: "Potassium hydroxide", images: ["a.jpg", "b.jpg"] };
   * ```
   */
  type JsonValue = JsonPrimitive | JsonValue[] | JsonObject;

  /**
   * A JSON object with string keys and {@link JsonValue} members. The structural
   * base for every schema.org node.
   * @example
   * ```ts
   * const offer: JsonObject = { "@type": "Offer", price: "5.8", priceCurrency: "EUR" };
   * ```
   */
  interface JsonObject {
    [key: string]: JsonValue;
  }

  // Custom types for unit of measurements
  type WeightUnit = 'kg' | 'g' | 'mg' | 'lb' | 'oz';
  type VolumeUnit = 'L' | 'mL' | 'gal' | 'qt' | 'pt' | 'fl oz';
  type LengthUnit = 'm' | 'cm' | 'mm' | 'in' | 'ft' | 'yd';
  type TemperatureUnit = 'C' | 'F' | 'K';
  type PressureUnit = 'atm' | 'bar' | 'psi' | 'mmHg' | 'inHg';
  type TimeUnit = 's' | 'min' | 'h' | 'd';
  type AmountUnit = 'mol' | 'mmol' | 'mol/L' | 'mmol/L';

  type WeightString = `${number}${WeightUnit}`;
  type VolumeString = `${number}${VolumeUnit}`;
  type LengthString = `${number}${LengthUnit}`;
  type TemperatureString = `${number}${TemperatureUnit}`;
  type PressureString = `${number}${PressureUnit}`;
  type TimeUnitString = `${number}${TimeUnit}`;
  type AmountString = `${number}${AmountUnit}`;

  // One custom UOM type to rule them all.
  type QuantityString =
    | `${number}${WeightUnit}`
    | `${number}${VolumeUnit}`
    | `${number}${LengthUnit}`
    | `${number}${AmountUnit}`;

  /**
   * Type that allows either a value or a Promise of that value.
   * Used for functions that may return either synchronously or asynchronously.
   *
   * @param T - The type of the value
   *
   * @example
   * ```typescript
   * // Example function returning either sync or async value
   * async function getData(): Awaitable<string> {
   *   return Math.random() > 0.5
   *     ? "immediate value"
   *     : Promise.resolve("async value");
   * }
   * ```
   */
  type Awaitable<T> = T | Promise<T>;

  /**
   * Extended Response type specifically for HTML responses.
   * Used for handling HTTP responses containing HTML content.
   *
   * @example
   * ```typescript
   * async function fetchHTML(): Promise<HTMLResponse> {
   *   const response = await fetch("https://example.com");
   *   return response as HTMLResponse;
   * }
   * ```
   */
  type HTMLResponse = Response & {
    /** Returns the response body as a string */
    text: () => Promise<string>;
  };

  /**
   * Response type specifically for JSON responses.
   * Used for handling HTTP responses containing JSON content.
   *
   * @example
   * ```typescript
   * async function fetchJSON(): Promise<JSONResponse> {
   *   const response = await fetch("https://api.example.com/data");
   *   return response as JSONResponse;
   * }
   * ```
   */
  type JSONResponse = Response;

  /**
   * Type that represents either a non-null value of T or undefined.
   * Used for optional values that cannot be null when present.
   *
   * @param T - The type of the value
   *
   * @example
   * ```typescript
   * // Example function handling Maybe type
   * function processValue(value: Maybe<string>) {
   *   return value ? value.toUpperCase() : "no value";
   * }
   * ```
   */
  type Maybe<T> = NonNullable<T> | undefined | void;

  /**
   * Type that allows either a single value or an array of values of type T.
   * Used for functions that may return either a single value or an array of values.
   *
   * @param T - The type of the value
   *
   * @example
   * ```typescript
   * // Example function returning either a single value or an array of values
   * function getValues(): MaybeArray<string> {
   *   return Math.random() > 0.5 ? "single value" : ["value1", "value2"];
   * }
   * ```
   */
  type MaybeArray<T> = T | T[];

  /**
   * Represents a country code in ISO 3166-1 alpha-2 format.
   * This is a two-letter code that uniquely identifies a country.
   * Examples: "US", "GB", "DE", "FR"
   */
  type CountryCode = valueof<typeof COUNTRIES>;

  /**
   * Creates an opaque type with a type name
   * @param T - The base type
   * @param K - The type name string
   */
  type Brand<T, Brand extends string> = T & { [brand]: Brand };

  /**
   * Represents a shipping range type.
   * Used to define the shipping scope of a supplier or product.
   *
   * @example
   * ```typescript
   * const shipping: ShippingRange = "worldwide";
   * ```
   */
  type ShippingRange = 'worldwide' | 'domestic' | 'international' | 'local';

  /**
   * Represents a payment method.
   * Used to define the payment method of a supplier or product.
   *
   * @example
   * ```typescript
   * const paymentMethods: PaymentMethod[]   = ["mastercard", "visa", "paypal"];
   * ```
   */
  type PaymentMethod =
    | 'mastercard'
    | 'visa'
    | 'paypal'
    | 'ach'
    | 'cash'
    | 'check'
    | 'crypto'
    | 'moneyorder'
    | 'other'
    | 'ebay'
    | 'amazon'
    | 'ebayonly'
    | 'amazononly';

  /**
   * Represents a base64 encoded string.
   * Used to represent binary data as a string.
   *
   * @example
   * ```typescript
   * const encoded: Base64String = "SGVsbG8gV29ybGQ=";
   * ```
   */
  type Base64String = Brand<string, 'base64'>;

  /**
   * Interface defining the required properties for a history entry.
   * Used to store the history of results that were clicked on.
   *
   * @example
   * ```typescript
   * const historyEntry: HistoryEntry = {
   *   timestamp: Date.now(),
   *   type: "search",
   *   data: {
   *     suppliers: ["supplier1", "supplier2"],
   *     query: "sodium chloride",
   *     resultCount: 10
   *   }
   * };
   * ```
   */
  interface SearchHistoryEntry {
    /** Epoch ms timestamp of when the search was executed */
    timestamp: number;
    /** The type of history entry */
    type: 'search';
    /** The search query string */
    query: string;
    /** Number of results returned (updated live as results stream in) */
    resultCount: number;
    /** Pre-search filters that were active when this search was executed */
    filters?: SearchFilters;
    /** Supplier keys that were selected when this search was executed */
    selectedSuppliers?: SupplierClassName[];
    /** Whether `selectedSuppliers` was an exclusion list when this search was executed */
    excludeSelectedSuppliers?: boolean;
    data?: {
      suppliers: string[];
      query: string;
      resultCount: number;
    };
  }

  /**
   * Interface defining the required properties for a product history entry.
   * Used to store the history of products that were clicked on.
   *
   * @example
   * ```typescript
   * const productHistoryEntry: ProductHistoryEntry = {
   *   timestamp: Date.now(),
   *   type: "product",
   *   data: {
   *     title: "Sodium Chloride",
   *     url: "https://example.com/sodium-chloride"
   *     price: 100,
   *     currencyCode: "USD",
   *     currencySymbol: "$",
   *     quantity: 1,
   *     uom: "g"
   *   }
   * };
   * ```
   */
  interface ProductHistoryEntry {
    timestamp?: number;
    type: 'product';
    data: Omit<Product, 'variants'>;
  }

  type HistoryEntry = SearchHistoryEntry | ProductHistoryEntry;

  /**
   * Statistics for a single supplier on a single day.
   * Tracks HTTP call outcomes and product counts.
   * Cached responses do not increment HTTP counts.
   */
  interface SupplierDayStats {
    /** Number of product search queries made to this supplier */
    searchQueryCount: number;
    /** Number of successful HTTP connections (2xx responses, non-cached) */
    successCount: number;
    /** Number of failed HTTP connections (4xx, 5xx, network errors, non-cached) */
    failureCount: number;
    /** Number of unique products returned that required a non-cached HTTP call */
    uniqueProductCount: number;
    /** Number of exceptions thrown while parsing/processing results */
    parseErrorCount: number;
    /**
     * How many times each kind of supplier error was thrown, keyed by its code. Absent on days
     * recorded before errors were counted, and on days with none.
     */
    exceptionCounts?: Partial<Record<import('@/constants/common').SupplierErrorCode, number>>;
  }

  /**
   * Full stats data structure, grouped by date then supplier.
   * @example
   * ```typescript
   * const stats: SupplierStatsData = {
   *   "2026-03-25": {
   *     "SupplierCarolina": { queryCount: 3, successCount: 45, failureCount: 2, uniqueProductCount: 12 }
   *   }
   * };
   * ```
   */
  interface SupplierStatsData {
    [dateKey: string]: { [supplierName: string]: SupplierDayStats };
  }

  /**
   * The stats of one search run, kept for a short while so the stats panel can show the last
   * search and the last hour, which the day buckets of {@link SupplierStatsData} can't.
   */
  interface SupplierStatsRun {
    /** Epoch ms the run started; also what identifies it. */
    startedAt: number;
    /** What each supplier did during the run. */
    suppliers: { [supplierName: string]: SupplierDayStats };
  }

  /**
   * A single observed price for a product/variant at a point in time. Values
   * are stored in standardized USD so they stay comparable across time and can
   * be converted to the user's currency at display time.
   */
  interface PricePoint {
    /** Epoch ms timestamp of when this price was observed. */
    t: number;
    /** The observed price in USD, rounded to 2 decimals. */
    usd: number;
  }

  /**
   * One price-history series for a product or one of its variants. Each row in
   * the `priceHistory` IndexedDB store holds the full time-series for a single
   * identity; a new {@link PricePoint} is appended only when the USD price
   * differs from the last recorded value (see `recordProductPrices`).
   *
   * @example
   * ```typescript
   * const entry: PriceHistoryEntry = {
   *   id: "3f9c2a…",
   *   productKey: "3f9c2a…",
   *   supplier: "Loudwolf",
   *   title: "Acetone 500ml",
   *   permalink: "https://loudwolf.com/…",
   *   points: [{ t: 1713301200000, usd: 19.99 }, { t: 1713387600000, usd: 21.5 }],
   *   updatedAt: 1713387600000,
   * };
   * ```
   */
  interface PriceHistoryEntry {
    /** Series id: `${productKey}` for the base product, `${productKey}::${variantKey}` for a variant. */
    id: string;
    /** The product's stable identity key (shared by the base row and every variant row). */
    productKey: string;
    /** Variant discriminator used in the series id (the variant's own id when it
     * has one, else title/size); absent on the base product row. */
    variantKey?: string;
    /** The variant's own supplier id, when it is genuinely per-variant (distinct
     * from the parent identity). Lets a variant be looked up by its exact id. */
    variantId?: string;
    /** Supplier display name, kept for showing history without a live product. */
    supplier: string;
    /** Product/variant title for display. */
    title: string;
    /** Human-facing link back to the product, when known. */
    permalink?: string;
    /** Observed prices, ascending by time; appended on each USD-price change. */
    points: PricePoint[];
    /** Epoch ms timestamp of the last write to this series. */
    updatedAt: number;
  }

  /**
   * Represents a faceted search option with text values.
   * Used for filtering and categorizing search results.
   *
   * @example
   * ```typescript
   * const facet: TextOptionFacet = {
   *   name: "grade",
   *   value: "ACS"
   * };
   * ```
   */
  interface TextOptionFacet {
    /**
     * Name of the facet category
     * @example "grade"
     */
    name: string;

    /**
     * Selected or available facet value
     * @example "ACS"
     */
    value: string;
  }

  /**
   * A cached product data entry stored in chrome.storage.local.
   * Wraps the raw product data with a timestamp for LRU eviction.
   * Used by {@link SupplierCache} for the product data cache.
   */
  interface CachedProductEntry {
    /** The cached product data */
    data: Record<string, unknown>;
    /** Epoch ms timestamp of when the entry was last accessed or created */
    timestamp: number;
  }

  /**
   * Extended column interface with additional metadata support.
   * Used to enhance TanStack Table columns with custom metadata.
   *
   * @param TData - The type of data in the table rows
   * @param TValue - The type of value in the column cells
   *
   * @example
   * ```typescript
   * // Example column with range filter metadata
   * const column: CustomColumn<Product, number> = {
   *   id: "price",
   *   header: "Price",
   *   accessorKey: "price",
   *   columnDef: {
   *     meta: {
   *       filterVariant: "range",
   *       rangeValues: [0, 1000]
   *     }
   *   }
   * };
   * ```
   */
  interface CustomColumn<TData extends RowData, TValue = unknown> extends Column<TData, TValue> {
    /**
     * Extended column definition including metadata
     */
    columnDef: {
      /**
       * Additional column configuration metadata
       */
      meta?: ColumnMeta;
    };
  }

  /**
   * Represents a row in the product table.
   * Used for type-safe row operations in TanStack Table.
   *
   * @example
   * ```typescript
   * const productRow: ProductRow = {
   *   row: {
   *     original: {
   *       title: "Sodium Chloride",
   *       price: 19.99,
   *       quantity: 500
   *     }
   *   }
   * };
   * ```
   */
  interface ProductRow {
    /**
     * Table row containing product data
     */
    row: Row<Product>;
  }

  /**
   * Mapping of standard units of measurement to their various string representations.
   * Used for normalizing unit of measurement strings from different suppliers.
   *
   * @example
   * ```typescript
   * const uomAliases: UOMAliases = {
   *   [UOM.G]: ["g", "gram", "grams"],
   *   [UOM.KG]: ["kg", "kilo", "kilogram"],
   *   [UOM.ML]: ["ml", "milliliter", "milliliters"]
   * };
   * ```
   */
  interface UOMAliases {
    /** Alternative strings representing pieces/units */
    [UOM.PCS]: string[];
    /** Alternative strings representing each */
    [UOM.EA]: string[];
    /** Alternative strings representing kilograms */
    [UOM.KG]: string[];
    /** Alternative strings representing pounds */
    [UOM.LB]: string[];
    /** Alternative strings representing milliliters */
    [UOM.ML]: string[];
    /** Alternative strings representing grams */
    [UOM.G]: string[];
    /** Alternative strings representing liters */
    [UOM.L]: string[];
    /** Alternative strings representing quarts */
    [UOM.QT]: string[];
    /** Alternative strings representing gallons */
    [UOM.GAL]: string[];
    /** Alternative strings representing millimeters */
    [UOM.MM]: string[];
    /** Alternative strings representing centimeters */
    [UOM.CM]: string[];
    /** Alternative strings representing meters */
    [UOM.M]: string[];
    /** Alternative strings representing ounces */
    [UOM.OZ]: string[];
    /** Alternative strings representing fluid ounces */
    [UOM.FLOZ]: string[];
    /** Alternative strings representing milligrams */
    [UOM.MG]: string[];
    /** Alternative strings representing kilometers */
    [UOM.KM]: string[];
  }
}

// This export is needed to make the file a module
export {};
