import { SupplierResponseFormatError } from '@/helpers/supplierErrors';
import { CAS_REGEX, SPIN_SPEED, UOM, type Uom } from '@/constants/common';
import { CURRENCY_SYMBOL_MAP } from '@/constants/currency';
import { SUPPLIER_CLASS_NAMES } from '@/constants/suppliers';
import { findCountryByIso2 } from '@/helpers/country';
import { looksLikeSmiles } from '@/helpers/smiles';
import { addActualValueToIssues } from '@/helpers/utils';
import { Logger, REMOTE_LOG_LEVELS } from '@/utils/Logger';
//import { currencies } from "price-parser";
import * as v from 'valibot';
import { getErrorMessage } from '@/helpers/exceptions';

const logger = new Logger('typeGuards.common');

/**
 * @categoryDescription Typeguards
 * These functions are available for common typeguards that are used throughout the application.
 * @showCategories
 * @module
 */

const httpResponseSchema = v.object({
  ok: v.boolean(),
  status: v.number(),
  statusText: v.string(),
  json: v.custom<(...args: unknown[]) => unknown>((val) => typeof val === 'function'),
  text: v.custom<(...args: unknown[]) => unknown>((val) => typeof val === 'function'),
});

/**
 * Type guard to validate if a value is a valid HTTP Response object.
 * Checks for the presence of essential Response properties and methods.
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value is a Response object
 * @example
 * ```typescript
 * // Valid Response object
 * const response = new Response('{"data": "test"}', {
 *   headers: { 'Content-Type': 'application/json' }
 * });
 * if (isHttpResponse(response)) {
 *   console.log('Valid HTTP response:', response.status);
 * }
 *
 * // Invalid Response object
 * const invalidResponse = { status: 200 }; // Missing required properties
 * if (!isHttpResponse(invalidResponse)) {
 *   console.log('Not a valid HTTP response');
 * }
 * ```
 * @source
 */
export function isHttpResponse(value: unknown): value is Response {
  return v.safeParse(httpResponseSchema, value).success;
}

/**
 * Type guard to validate if a value is a valid UOM.
 * Checks if the value is a string and if it is in the UOM array.
 *
 * @category Typeguards
 * @param uom - The value to validate
 * @returns Type predicate indicating if the value is a valid UOM
 *
 * @example
 * ```typescript
 * // Valid UOM
 * const validUOM = "g";
 * if (isUOM(validUOM)) {
 *   console.log('Valid UOM:', validUOM);
 * }
 *
 * // Invalid UOM
 * const invalidUOM = 123; // Number instead of string
 * if (!isUOM(invalidUOM)) {
 *   console.log('Invalid UOM:', invalidUOM);
 * }
 * ```
 * @source
 */
export function isUOM(uom: unknown): uom is Uom {
  // Widen the enum-value array to string[] so includes() accepts an arbitrary string.
  return typeof uom === 'string' && (Object.values(UOM) as string[]).includes(uom);
}

/**
 * Type guard to validate if a Response object contains JSON content.
 * Checks both the Content-Type header and ensures it's a valid Response object.
 *
 * @category Typeguards
 * @param response - The Response object to validate
 * @returns Type predicate indicating if the response contains JSON content
 *
 * @example
 * ```typescript
 * // Valid JSON response
 * const jsonResponse = new Response('{"data": "test"}', {
 *   headers: { 'Content-Type': 'application/json' }
 * });
 * if (isJsonResponse(jsonResponse)) {
 *   const data = await jsonResponse.json();
 *   console.log('JSON data:', data);
 * }
 *
 * // Non-JSON response
 * const htmlResponse = new Response('<html>...</html>', {
 *   headers: { 'Content-Type': 'text/html' }
 * });
 * if (!isJsonResponse(htmlResponse)) {
 *   console.log('Not a JSON response');
 * }
 * ```
 * @source
 */
export function isJsonResponse(response: unknown): response is Response {
  if (!isHttpResponse(response)) {
    return false;
  }
  const contentType = response.headers.get('Content-Type');
  return (
    contentType !== null && (contentType.includes('/json') || contentType.includes('/javascript'))
  );
}

/**
 * Type guard to validate if a Response object contains JSON content.
 * Checks both the Content-Type header and ensures it's a valid Response object.
 *
 * @category Typeguards
 * @param response - The Response object to validate
 * @returns Type predicate indicating if the response contains JSON content
 *
 * @example
 * ```typescript
 * // Valid JSON response
 * const jsonResponse = new Response('{"data": "test"}', {
 *   headers: { 'Content-Type': 'application/json' }
 * });
 * assertJsonResponse(jsonResponse);
 * ```
 * @source
 */
export function assertJsonResponse(response: unknown): asserts response is Response {
  if (!isJsonResponse(response)) {
    throw new SupplierResponseFormatError('assertJsonResponse| Invalid JSON response', {
      cause: response,
    });
  }
}

/**
 * Type guard to validate if a Response object contains HTML content.
 * Checks both the Content-Type header and ensures it's a valid Response object.
 *
 * @category Typeguards
 * @param response - The Response object to validate
 * @returns Type predicate indicating if the response contains HTML content
 *
 * @example
 * ```typescript
 * // Valid HTML response
 * const htmlResponse = new Response('<html><body>Hello</body></html>', {
 *   headers: { 'Content-Type': 'text/html' }
 * });
 * if (isHtmlResponse(htmlResponse)) {
 *   const text = await htmlResponse.text();
 *   console.log('HTML content:', text);
 * }
 *
 * // Non-HTML response
 * const jsonResponse = new Response('{"data": "test"}', {
 *   headers: { 'Content-Type': 'application/json' }
 * });
 * if (!isHtmlResponse(jsonResponse)) {
 *   console.log('Not an HTML response');
 * }
 * ```
 * @source
 */
export function isHtmlResponse(response: unknown): response is Response {
  if (!isHttpResponse(response)) return false;
  const contentType = response.headers.get('Content-Type');
  return (
    contentType !== null &&
    (contentType.includes('text/') ||
      contentType.includes('application/xhtml+xml') ||
      contentType.includes('json-amazonui-streaming'))
  );
}

/**
 * Asserts that a Response object contains HTML content.
 * Throws a TypeError if the response is not a valid HTML response.
 *
 * @category Typeguards
 * @param response - The Response object to validate
 * @throws TypeError if the response is not a valid HTML response
 * @example
 * ```typescript
 * const htmlResponse = new Response('<html><body>Hello</body></html>', {
 *   headers: { 'Content-Type': 'text/html' }
 * });
 * assertHtmlResponse(htmlResponse);
 * ```
 * @source
 */
export function assertHtmlResponse(response: unknown): asserts response is Response {
  if (!isHtmlResponse(response)) {
    throw new SupplierResponseFormatError('assertHtmlResponse| Invalid HTML response', {
      cause: response,
    });
  }
}

const validResultSchema = v.object({
  title: v.string(),
  price: v.number(),
  quantity: v.number(),
  uom: v.string(),
  supplier: v.string(),
  url: v.string(),
  currencyCode: v.string(),
  currencySymbol: v.string(),
});

/**
 * Type guard to validate if a value has the minimal required properties of a search result.
 * Checks for the presence and correct types of all required fields for a search result.
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value has required search result properties
 * @example
 * ```typescript
 * // Valid search result
 * const validResult = {
 *   title: "Sodium Chloride",
 *   price: 29.99,
 *   quantity: 500,
 *   uom: "g",
 *   supplier: "ChemSupplier",
 *   url: "/products/nacl",
 *   currencyCode: "USD",
 *   currencySymbol: "$"
 * };
 *
 * if (isValidResult(validResult)) {
 *   console.log('Valid search result:', validResult.title);
 * }
 *
 * // Invalid search result
 * const invalidResult = {
 *   title: "Sodium Chloride",
 *   price: "29.99", // Wrong type (string instead of number)
 *   quantity: 500
 *   // Missing required fields
 * };
 * if (!isValidResult(invalidResult)) {
 *   console.log('Invalid search result');
 * }
 * ```
 * @source
 */
export function isValidResult(value: unknown): value is RequiredProductFields {
  return v.safeParse(validResultSchema, value).success;
}

/**
 * Checks a product object for missing or incorrectly typed minimal required fields.
 * Returns an array of field names that are missing or have the wrong type.
 *
 * @category Typeguards
 * @param product - The product object to validate
 * @returns Array of missing or invalid field names (empty if all fields are valid)
 * @throws TypeError if product is null or not an object
 * @example
 * ```typescript
 * const product = { title: "NaCl", price: 29.99 };
 * const missing = checkMissingMinimalProductFields(product);
 * // ["quantity", "uom", "supplier", "url", "currencyCode", "currencySymbol"]
 * ```
 * @source
 */
export function checkMissingMinimalProductFields(product: unknown): string[] {
  if (!product || typeof product !== 'object') {
    throw new TypeError('checkMissingMinimalProductFields| Invalid product', { cause: product });
  }

  const requiredProps: Record<keyof RequiredProductFields, string> = {
    title: 'string',
    price: 'number',
    quantity: 'number',
    uom: 'string',
    supplier: 'string',
    url: 'string',
    currencyCode: 'string',
    currencySymbol: 'string',
  };

  // Safe: the guard above already verified product is a non-null object.
  const record = product as Record<string, unknown>;
  const result = Object.entries(requiredProps).reduce(
    (acc: string[], [key, expectedType]: [string, string]) => {
      if (key in record === false) {
        logger.debug('checkMissingMinimalProductFields| No value found in product', {
          product,
          key,
        });
        return [...acc, key];
      }

      if (typeof record[key] !== expectedType) {
        logger.debug('checkMissingMinimalProductFields| Property not the correct type', {
          product,
          key,
          expectedType,
          actualType: typeof record[key],
        });
        return [...acc, key];
      }

      return acc;
    },
    [],
  );
  if (result.length > 0) {
    logger.warn('checkMissingMinimalProductFields| Product is missing required fields', {
      product,
      result,
    });
  }
  return result;
}

/**
 * Type guard to validate if a value has the minimal required properties of a Product.
 * This is a less strict validation than isProduct as it only checks for the minimum required fields.
 * Useful for validating partial product data during construction.
 *
 * @category Typeguards
 * @param product - The value to validate
 * @returns Type predicate indicating if the value has minimal required product properties
 *
 * @example
 * ```typescript
 * const minimalProduct = {
 *   title: "Sodium Chloride",
 *   price: 29.99,
 *   quantity: 500,
 *   uom: "g",
 *   supplier: "ChemSupplier",
 *   url: "/products/nacl",
 *   currencyCode: "USD",
 *   currencySymbol: "$"
 * };
 *
 * if (isMinimalProduct(minimalProduct)) {
 *   console.log('Valid minimal product:', minimalProduct.title);
 * } else {
 *   console.log('Invalid minimal product');
 * }
 *
 * // Example with missing required fields
 * const invalidProduct = {
 *   title: "Sodium Chloride",
 *   price: 29.99,
 *   quantity: 500
 *   // Missing other required fields
 * };
 * if (!isMinimalProduct(invalidProduct)) {
 *   console.log('Invalid minimal product - missing required fields');
 * }
 * ```
 * @source
 */
export function isMinimalProduct(product: unknown): product is RequiredProductFields {
  try {
    const missingFields = checkMissingMinimalProductFields(product);
    if (missingFields.length > 0) {
      logger.debug('isMinimalProduct| Product is missing minimal fields', {
        product,
        missingFields,
      });
      return false;
    }
    return true;
  } catch (error) {
    logger.warn(`isMinimalProduct| The product is invalid: ${getErrorMessage(error)}`, {
      product,
      error,
    });
    return false;
  }
}

/**
 * Checks a product object for missing or incorrectly typed complete required fields.
 * Returns an array of field names that are missing or have the wrong type.
 *
 * @category Typeguards
 * @param product - The product object to validate
 * @returns Array of missing or invalid field names (empty if all fields are valid)
 * @throws TypeError if product is null or not an object
 * @example
 * ```typescript
 * const product = { title: "NaCl", price: 29.99, quantity: 500, uom: "g" };
 * const missing = checkCompleteProductFields(product);
 * // ["supplier", "url", "currencyCode", "currencySymbol"]
 * ```
 * @source
 */
export function checkCompleteProductFields(product: unknown): string[] {
  if (!product || typeof product !== 'object') {
    throw new TypeError('checkCompleteProductFields| Invalid product', { cause: product });
  }

  const requiredProps: Record<keyof RequiredProductFields, string> = {
    title: 'string',
    price: 'number',
    quantity: 'number',
    uom: 'string',
    supplier: 'string',
    url: 'string',
    currencyCode: 'string',
    currencySymbol: 'string',
  };

  // Safe: the guard above already verified product is a non-null object.
  const record = product as Record<string, unknown>;
  const result = Object.entries(requiredProps).reduce(
    (acc: string[], [key, expectedType]: [string, string]) => {
      if (key in record === false) {
        logger.debug('checkCompleteProductFields| No value found in product', { product, key });
        return [...acc, key];
      }

      if (typeof record[key] !== expectedType) {
        logger.debug('checkCompleteProductFields| Property not the correct type', {
          product,
          key,
          expectedType,
          actualType: typeof record[key],
        });
        return [...acc, key];
      }

      return acc;
    },
    [],
  );
  if (result.length > 0) {
    logger.warn('checkCompleteProductFields| Product has missing or invalid fields', {
      product,
      result,
    });
  }
  return result;
}

/**
 * Asserts that a product object contains all required fields with correct types.
 * Throws a TypeError listing any missing or invalid fields.
 *
 * @category Typeguards
 * @param product - The product object to assert
 * @throws TypeError if any required fields are missing or have incorrect types
 * @example
 * ```typescript
 * try {
 *   assertCompleteProductFields(product);
 *   // product is now typed as RequiredProductFields
 * } catch (error) {
 *   console.error("Invalid product:", error.message);
 * }
 * ```
 * @source
 */
export function assertCompleteProductFields(
  product: unknown,
): asserts product is RequiredProductFields {
  const missingFields = checkCompleteProductFields(product);
  if (missingFields.length > 0) {
    throw new TypeError(
      `Product does not contain or has invalid data for the following required fields: ${missingFields.join(', ')} `,
    );
  }
}

/**
 * Type guard to validate if a value is a complete Product object.
 * Checks for the presence and correct types of all required product fields.
 * This is a stricter validation than isMinimalProduct as it ensures all required fields are present.
 *
 * @category Typeguards
 * @param product - The value to validate
 * @returns Type predicate indicating if the value is a complete Product object
 *
 * @example
 * ```typescript
 * const completeProduct = {
 *   title: "Sodium Chloride",
 *   price: 29.99,
 *   quantity: 500,
 *   uom: "g",
 *   supplier: "ChemSupplier",
 *   url: "/products/nacl",
 *   currencyCode: "USD",
 *   currencySymbol: "$",
 *   description: "High purity sodium chloride",
 *   cas: "7647-14-5"
 * };
 *
 * if (isProduct(completeProduct)) {
 *   console.log('Valid complete product:', completeProduct.title);
 * } else {
 *   console.log('Invalid product object');
 * }
 *
 * // Example with missing required fields
 * const partialProduct = {
 *   title: "Sodium Chloride",
 *   price: 29.99
 *   // Missing required fields
 * };
 * if (!isProduct(partialProduct)) {
 *   console.log('Invalid product - missing required fields');
 * }
 * ```
 * @source
 */
export function isProduct(product: unknown): product is Product {
  try {
    assertCompleteProductFields(product);
    return true;
  } catch (error) {
    logger.warn(`isProduct| The product is invalid: ${getErrorMessage(error)}`, { product, error });
    return false;
  }
}

/**
 * Type guard to validate if a value is a valid currency symbol.
 * Checks if the value is a string and if it is in the CURRENCY_SYMBOL_MAP.
 *
 * @category Typeguards
 * @param symbol - The value to validate
 * @returns Type predicate indicating if the value is a valid currency symbol
 *
 * @example
 * ```typescript
 * const validSymbol = "$";
 * if (isCurrencySymbol(validSymbol)) {
 *   console.log("Valid currency symbol:", validSymbol);
 * } else {
 *   console.log("Invalid currency symbol:", validSymbol);
 * }
 * ```
 * @source
 */
export function isCurrencySymbol(symbol: unknown): symbol is CurrencySymbol {
  // CURRENCY_SYMBOL_MAP maps code -> symbol, so its values are the valid symbols (e.g. "$").
  return typeof symbol === 'string' && Object.values(CURRENCY_SYMBOL_MAP).includes(symbol);
}

/**
 * Type guard to validate if a value is a valid currency code.
 * Checks if the value is a string and if it is a known currency code in the CURRENCY_CODE_MAP.
 *
 * @category Typeguards
 * @param code - The value to validate
 * @returns Type predicate indicating if the value is a valid currency code
 *
 * @example
 * ```typescript
 * const validCode = "USD";
 * if (isCurrencyCode(validCode)) {
 *   console.log("Valid currency code:", validCode);
 * } else {
 *   console.log("Invalid currency code:", validCode);
 * }
 * ```
 * @source
 */
export function isCurrencyCode(code: unknown): code is CurrencyCode {
  // CURRENCY_SYMBOL_MAP maps code -> symbol, so its keys are the valid codes (e.g. "USD").
  return typeof code === 'string' && code in CURRENCY_SYMBOL_MAP;
}

/**
 * Type guard to validate if a value is a known ISO 3166-1 alpha-2 country code.
 * Checks the value against `country-list-js` so any real country code is accepted.
 *
 * @category Typeguards
 * @param country - The value to validate
 * @returns Type predicate indicating if the value is a valid country code
 * @example
 * ```typescript
 * isCountryCode("US") // true
 * isCountryCode("ZZ") // false
 * isCountryCode(undefined) // false
 * ```
 * @source
 */
export function isCountryCode(country: unknown): country is CountryCode {
  return typeof country === 'string' && findCountryByIso2(country) !== undefined;
}

/** The valid {@link ShippingRange} values, mirrored at runtime for {@link isShippingRange}. */
const SHIPPING_RANGES: readonly string[] = ['worldwide', 'domestic', 'international', 'local'];

/**
 * Type guard to validate if a value is a valid shipping range.
 *
 * @category Typeguards
 * @param shipping - The value to validate
 * @returns Type predicate indicating if the value is a valid ShippingRange
 * @example
 * ```typescript
 * isShippingRange("worldwide") // true
 * isShippingRange("galactic") // false
 * ```
 * @source
 */
export function isShippingRange(shipping: unknown): shipping is ShippingRange {
  return typeof shipping === 'string' && SHIPPING_RANGES.includes(shipping);
}

// The valid PaymentMethod values, mirrored at runtime for isPaymentMethod. The `satisfies`
// makes a value removed from the union a compile error here; an *addition* to the union can
// only be caught by the exhaustiveness test in typeGuards/__tests__/common.test.ts.
const PAYMENT_METHODS: readonly string[] = [
  'mastercard',
  'visa',
  'paypal',
  'ach',
  'cash',
  'check',
  'crypto',
  'moneyorder',
  'ebay',
  'amazon',
  'ebayonly',
  'amazononly',
  'other',
] satisfies readonly PaymentMethod[];

/**
 * Type guard to validate if a value is a valid payment method.
 *
 * @category Typeguards
 * @param method - The value to validate
 * @returns Type predicate indicating if the value is a valid PaymentMethod
 * @example
 * ```typescript
 * isPaymentMethod("visa") // true
 * isPaymentMethod("barter") // false
 * ```
 * @source
 */
export function isPaymentMethod(method: unknown): method is PaymentMethod {
  return typeof method === 'string' && PAYMENT_METHODS.includes(method);
}

/**
 * Checks if an object is empty.
 *
 * @category Typeguards
 * @param obj - The object to check
 * @returns True if the object is empty, false otherwise
 * @example Empty object
 * ```typescript
 * isPopulatedObject({}) // Returns false
 * ```
 * @example Populated object
 * ```typescript
 * isPopulatedObject({ a: 1 }) // Returns true
 * ```
 * @example Null (which is considered an 'object' in JavaScript)
 * ```typescript
 * isPopulatedObject(null) // Returns false
 * ```
 * @source
 */
export function isPopulatedObject(obj: unknown): obj is Record<string, unknown> {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    Array.isArray(obj) === false &&
    Object.entries(obj).length > 0
  );
}

/**
 * Checks if an array is populated.
 *
 * @category Typeguards
 * @param arr - The array to check
 * @returns True if the array is populated, false otherwise
 * @example Populated array
 * ```typescript
 * isPopulatedArray([1, 2, 3]) // Returns true
 * ```
 * @example Empty array
 * ```typescript
 * isPopulatedArray([]) // Returns false
 * ```
 * @source
 */
export function isPopulatedArray(arr: unknown): arr is unknown[] {
  return Array.isArray(arr) === true && arr.length > 0;
}

const parsedPriceSchema = v.object({
  currencyCode: v.string(),
  currencySymbol: v.string(),
  price: v.number(),
});

/**
 * Type guard to validate if a value is a valid ParsedPrice object.
 * Checks for the presence and correct types of currencyCode, currencySymbol, and price.
 *
 * @category Typeguards
 * @param data - The value to validate
 * @returns Type predicate indicating if the value is a valid ParsedPrice
 * @example
 * ```typescript
 * const parsed = parsePrice('$1,234.56');
 * if (isParsedPrice(parsed)) {
 *   console.log(parsed.currencyCode); // 'USD'
 * }
 * ```
 * @source
 */
export function isParsedPrice(data: unknown): data is ParsedPrice {
  return v.safeParse(parsedPriceSchema, data).success;
}

const quantityObjectSchema = v.object({
  quantity: v.number(),
  uom: v.string(),
});

/**
 * Type guard to validate if a value is a valid QuantityObject.
 * Checks for the presence and correct types of quantity (number) and uom (string).
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value is a valid QuantityObject
 * @example
 * ```typescript
 * const qty = parseQuantity('100g');
 * if (isQuantityObject(qty)) {
 *   console.log(`${qty.quantity}${qty.uom}`);
 * }
 * ```
 * @source
 */
export function isQuantityObject(value: unknown): value is QuantityObject {
  return v.safeParse(quantityObjectSchema, value).success;
}

/**
 * Type guard to validate a CAS (Chemical Abstracts Service) number.
 * CAS numbers follow a specific format (XXXXXXX-XX-X) and include a checksum digit.
 *
 * @category Typeguards
 * @param cas - The CAS number to validate
 * @returns Type predicate indicating if the value is a valid CAS number
 * @example
 * ```typescript
 * isCAS('1234-56-6') // Returns true
 * isCAS('50-00-0') // Returns true
 * isCAS('1234-56-999') // Returns false
 * ```
 * @see https://www.cas.org/training/documentation/chemical-substances/checkdig
 * @source
 */
export function isCAS(cas: unknown): cas is CAS<string> {
  if (typeof cas !== 'string') return false;
  const regex = RegExp(`^${CAS_REGEX.source}$`);
  const match = cas.match(regex);
  if (!match || !match.groups?.seg_a || !match.groups?.seg_b || !match.groups?.seg_checksum)
    return false;

  const segA = match.groups.seg_a;
  const segB = match.groups.seg_b;
  const segChecksum = match.groups.seg_checksum;

  if (Number(segA) === 0 && Number(segB) === 0) return false;

  const segABCalc = Array.from(segA + segB)
    .map(Number)
    .reverse()
    .reduce((acc, curr, idx) => acc + (idx + 1) * curr, 0);

  return segABCalc % 10 === Number(segChecksum);
}

/**
 * Type guard to validate if a value is a full URL.
 * Attempts to construct a URL object from the value.
 *
 * @category Typeguards
 * @param val - The value to validate
 * @returns Type predicate indicating if the value is a valid URL
 * @example
 * ```typescript
 * isFullURL("https://www.google.com") // Returns true
 * isFullURL("not a url") // Returns false
 * ```
 * @source
 */
export function isFullURL(val: unknown): val is URL {
  try {
    new URL(String(val));
    return true;
  } catch {
    return false;
  }
}

/**
 * Type guard to validate if a value is a Request instance.
 *
 * @category Typeguards
 * @param req - The value to validate
 * @returns Type predicate indicating if the value is a Request
 * @source
 */
export function isRequest(req: unknown): req is Request {
  return req instanceof Request;
}

/**
 * Type guard to check if a string is a valid SPIN_SPEED key.
 * @category Typeguards
 * @param key - The string to check
 * @returns Type predicate indicating if the key is a valid SPIN_SPEED enum key
 * @source
 */
export function isSpinSpeed(key: string): key is keyof typeof SPIN_SPEED {
  return key in SPIN_SPEED;
}

/**
 * Type guard to check if an EventTarget is an HTMLButtonElement.
 * @category Typeguards
 * @param target - The EventTarget to check
 * @returns Type predicate indicating if the target is an HTMLButtonElement
 * @source
 */
export function isButtonElement(target: EventTarget | null): target is HTMLButtonElement {
  return target instanceof HTMLButtonElement;
}

/**
 * Type guard to check if an EventTarget is an HTMLAnchorElement.
 * @category Typeguards
 * @param target - The EventTarget to check
 * @returns Type predicate indicating if the target is an HTMLAnchorElement
 * @source
 */
export function isAnchorElement(target: EventTarget | null): target is HTMLAnchorElement {
  return target instanceof HTMLAnchorElement;
}

/**
 * Type guard to check if an EventTarget is an HTMLInputElement.
 * @category Typeguards
 * @param target - The EventTarget to check
 * @returns Type predicate indicating if the target is an HTMLInputElement
 * @source
 */
export function isInputElement(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement;
}

// Memoized so the schema is built once on first validation rather than per call.
// This used to be load-bearing: reading the supplier list from `SupplierFactory`
// at module load hit a TDZ, because that pulled the circular path
// `SupplierFactory` → supplier classes → `SupplierBase` → `typeGuards/common`.
// Sourcing the names from a dependency-free constant removes that cycle — and
// keeps every supplier implementation out of the bundles of entry points (like
// the options page) that only need to validate settings.
let cachedUserSettingsSchema: ReturnType<typeof buildUserSettingsSchema> | null = null;
function buildUserSettingsSchema() {
  // `v.coerce.number()` has no valibot equivalent; the numeric settings coerce
  // via `Number` in a pipe (mirroring zod's `z.coerce.number()`), then apply the
  // same int/nonnegative/positive constraints as `v.integer()` / `v.minValue()`.
  const coercedNonnegative = v.pipe(v.unknown(), v.transform(Number), v.number(), v.minValue(0));
  const optionalBoolean = v.optional(v.boolean());
  const coercedNonnegativeInt = v.pipe(
    v.unknown(),
    v.transform(Number),
    v.number(),
    v.integer(),
    v.minValue(0),
  );
  return v.object({
    showHelp: optionalBoolean,
    caching: v.optional(
      v.object({
        enabled: optionalBoolean,
        doNotCacheEmptyResults: optionalBoolean,
        ttlMinutes: v.optional(coercedNonnegative),
      }),
    ),
    priceTracking: v.optional(
      v.object({
        enabled: optionalBoolean,
        maxDataPoints: v.optional(coercedNonnegativeInt),
      }),
    ),
    priceAlerts: v.optional(
      v.object({
        checkIntervalHours: v.optional(coercedNonnegative),
        minDropPercent: v.optional(coercedNonnegative),
      }),
    ),
    noCacheStatusCodes: v.optional(v.array(v.pipe(v.number(), v.integer(), v.minValue(1)))),
    supplierSearchTimeBudgetSec: v.optional(coercedNonnegative),
    currencyRate: v.optional(v.number()),
    currency: v.optional(
      v.pipe(
        v.string(),
        v.check((value) => isCurrencyCode(value), 'Invalid currency code'),
      ),
    ),
    // Allow an empty string for the "None" location option.
    location: v.optional(
      v.pipe(
        v.string(),
        v.check((value) => value === '' || isCountryCode(value), 'Invalid country code'),
      ),
    ),
    display: v.optional(
      v.object({
        theme: v.optional(v.picklist(['light', 'dark'])),
        fontSize: v.optional(v.picklist(['small', 'medium', 'large'])),
        openInTab: optionalBoolean,
      }),
    ),
    suppliers: v.optional(
      v.object({
        disabled: v.optional(v.array(v.picklist(SUPPLIER_CLASS_NAMES))),
        excludeNonShipping: optionalBoolean,
        resultLimit: v.optional(coercedNonnegativeInt),
      }),
    ),
    search: v.optional(
      v.object({
        groupProductVariants: optionalBoolean,
        hideRestrictedProducts: optionalBoolean,
        suggestAdvancedQuery: optionalBoolean,
        invertSuppliersSelection: optionalBoolean,
      }),
    ),
    results: v.optional(
      v.object({
        autoHideEmpty: optionalBoolean,
        hidden: v.optional(v.array(v.string())),
      }),
    ),
    fuzzScorerOverride: v.optional(v.string()),
    remoteLogLevels: v.optional(v.array(v.picklist(REMOTE_LOG_LEVELS))),
  });
}
function getUserSettingsSchema() {
  if (!cachedUserSettingsSchema) {
    cachedUserSettingsSchema = buildUserSettingsSchema();
  }
  return cachedUserSettingsSchema;
}

/**
 * Type guard to validate if a value is a valid UserSettings object.
 * Checks for the presence and correct types of all UserSettings properties.
 *
 * @category Typeguards
 * @param settings - The value to validate
 * @returns Type predicate indicating if the value is a valid UserSettings object
 * @example
 * ```typescript
 * isValidUserSettings({ showHelp: true, caching: { enabled: true }, currencyRate: 1.0, currency: "USD", location: "US" }) // Returns true
 * isValidUserSettings({ showHelp: "test", caching: { enabled: true }, currencyRate: 1.0, currency: "USD", location: "US" }) // Returns false
 * ```
 * @source
 */
export function isValidUserSettings(settings: unknown): settings is UserSettings {
  const check = v.safeParse(getUserSettingsSchema(), settings);
  if (!check.success) {
    logger.warn('isValidUserSettings| The user settings are invalid', {
      settings,
      issues: addActualValueToIssues(check.issues, settings),
    });
  }
  return check.success;
}

/**
 * Check if a value is a plain object or array.
 * @category Typeguards
 * @param v - The value to check.
 * @returns True if the value is a plain object or array, false otherwise.
 * @example
 * ```typescript
 * const obj = { a: 1, b: 2, c: 3 };
 * isPlainContainer(obj) // true
 * isPlainContainer([1, 2, 3]) // true
 * isPlainContainer(1) // false
 * isPlainContainer("hello") // false
 * isPlainContainer(null) // false
 * isPlainContainer(undefined) // false
 * ```
 * @source
 */
export function isPlainContainer(v: unknown): v is object {
  if (v == null || typeof v !== 'object') return false;
  if (Array.isArray(v)) return true;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Type guard to validate if a value is a valid SMILES string.
 * Checks if the value is a string and if it is a valid SMILES string.
 *
 * @category Typeguards
 * @param smiles - The value to validate
 * @returns Type predicate indicating if the value is a valid SMILES string
 * @source
 */
export function isSmiles(smiles: unknown): smiles is Smiles<string> {
  return looksLikeSmiles(String(smiles));
}

/**
 * Type guard to validate if a value is a usable IUPAC name (a non-empty string).
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value is a valid IUPAC name
 * @example
 * ```typescript
 * isIupacName("dipotassium;oxalate") // Returns true
 * isIupacName("") // Returns false
 * ```
 * @source
 */
export function isIupacName(value: unknown): value is IupacName<string> {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Type guard to validate if a value is a PubChem Compound ID (a positive integer).
 * Numeric strings are accepted and coerced before validation.
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value is a valid PubChem CID
 * @example
 * ```typescript
 * isPubChemCID(11413) // Returns true
 * isPubChemCID("11413") // Returns true
 * isPubChemCID(0) // Returns false
 * isPubChemCID("abc") // Returns false
 * ```
 * @source
 */
export function isPubChemCID(value: unknown): value is PubChemCID {
  if (typeof value !== 'number' && typeof value !== 'string') return false;
  const num = typeof value === 'string' ? Number(value) : value;
  return Number.isInteger(num) && num > 0;
}

/**
 * Normalizes a value already validated by {@link isPubChemCID} into the branded
 * {@link PubChemCID} number, coercing a numeric string to its number form. The
 * assertion is unavoidable and lives here as the single sanctioned construction
 * point: a nominal brand can't be minted from `Number()` without one.
 * @category Typeguards
 * @param value - A number or numeric string already confirmed by {@link isPubChemCID}.
 * @returns The CID as a branded number.
 * @example
 * ```typescript
 * if (isPubChemCID(raw)) product.pubchemId = toPubChemCID(raw);
 * toPubChemCID("11413"); // 11413
 * ```
 * @source
 */
export function toPubChemCID(value: number | string): PubChemCID {
  return Number(value) as PubChemCID;
}

/**
 * Type guard to validate if a value is an InChIKey.
 * An InChIKey is three hyphen-separated uppercase-letter blocks of 14, 10, and 1 characters.
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value is a valid InChIKey
 * @example
 * ```typescript
 * isInChIKey("IRXRGVFLQOSHOH-UHFFFAOYSA-L") // Returns true
 * isInChIKey("not-an-inchikey") // Returns false
 * ```
 * @source
 */
export function isInChIKey(value: unknown): value is InChIKey<string> {
  return typeof value === 'string' && /^[A-Z]{14}-[A-Z]{10}-[A-Z]$/.test(value);
}

/**
 * Type guard to validate if a value is an InChI string. Accepts values with or without the
 * leading `InChI=` prefix (the version layer `1S/...` or `1/...` must follow).
 *
 * @category Typeguards
 * @param value - The value to validate
 * @returns Type predicate indicating if the value is a valid InChI string
 * @example
 * ```typescript
 * isInChI("InChI=1S/H2O/h1H2") // Returns true
 * isInChI("1S/C2H2O4.2K/c3-1(4)2(5)6;;/h(H,3,4)(H,5,6);;/q;2*+1/p-2") // Returns true
 * isInChI("not an inchi") // Returns false
 * ```
 * @source
 */
export function isInChI(value: unknown): value is InChI<string> {
  return typeof value === 'string' && /^(InChI=)?1S?\/.+/.test(value);
}
