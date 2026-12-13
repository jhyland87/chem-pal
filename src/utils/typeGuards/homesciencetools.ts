import * as v from 'valibot';

const itemSchema = v.object({
  uid: v.string(),
  sku: v.string(),
  name: v.string(),
  price: v.string(),
  url: v.string(),
  category: v.optional(v.string()),
  ss_in_stock: v.optional(v.string()),
  custom_short_description: v.optional(v.string()),
  thumbnailImageUrl: v.optional(v.string()),
  rating: v.optional(v.string()),
  ratingCount: v.optional(v.string()),
});

const searchResponseSchema = v.object({
  results: v.array(itemSchema),
});

/**
 * Type guard for a Home Science Tools search response: an object whose `results` are products
 * with a string id, SKU, name, price and URL.
 * @category Typeguards
 * @param response - The parsed search response to test
 * @returns True when `response` is a usable search response
 * @example
 * ```typescript
 * isHomeScienceToolsSearchResponse({
 *   results: [{ uid: '14843', sku: 'CH-NACL', name: 'Sodium Chloride, 30 g', price: '4.5', url: '/product/sodium-chloride/' }],
 * }); // true
 * isHomeScienceToolsSearchResponse({ results: [{ name: 'Sodium Chloride, 30 g' }] }); // false
 * ```
 * @source
 */
export function isHomeScienceToolsSearchResponse(
  response: unknown,
): response is HomeScienceToolsSearchResponse {
  return v.safeParse(searchResponseSchema, response).success;
}
