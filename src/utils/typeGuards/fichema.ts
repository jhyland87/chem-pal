import * as v from 'valibot';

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
