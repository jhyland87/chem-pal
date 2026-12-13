import * as v from 'valibot';

const documentSchema = v.object({
  data: v.object({
    item: v.object({ id: v.number() }),
    variation: v.object({ id: v.number() }),
    texts: v.object({ name1: v.string(), urlPath: v.string() }),
    prices: v.object({
      default: v.object({
        price: v.object({ value: v.number() }),
        currency: v.string(),
      }),
    }),
    filter: v.optional(v.object({ isSalable: v.optional(v.boolean()) })),
    images: v.optional(
      v.object({ all: v.optional(v.array(v.object({ urlMiddle: v.optional(v.string()) }))) }),
    ),
  }),
});

const searchResponseSchema = v.object({
  data: v.object({
    itemList: v.object({ documents: v.array(documentSchema) }),
  }),
});

const variationsResponseSchema = v.object({
  data: v.object({ documents: v.array(documentSchema) }),
});

/**
 * Type guard for a Fischar search response: documents nested under `data.itemList`.
 * @category Typeguards
 * @param response - The parsed search response to test
 * @returns True when `response` is a usable search response
 * @example
 * ```typescript
 * isFischarSearchResponse({ data: { itemList: { documents: [] } } }); // true
 * isFischarSearchResponse({ data: { documents: [] } }); // false
 * ```
 * @source
 */
export function isFischarSearchResponse(response: unknown): response is FischarSearchResponse {
  return v.safeParse(searchResponseSchema, response).success;
}

/**
 * Type guard for a Fischar variations-by-id response: documents directly under `data`.
 * @category Typeguards
 * @param response - The parsed response to test
 * @returns True when `response` is a usable variations response
 * @example
 * ```typescript
 * isFischarVariationsResponse({ data: { documents: [] } }); // true
 * isFischarVariationsResponse({ data: { itemList: { documents: [] } } }); // false
 * ```
 * @source
 */
export function isFischarVariationsResponse(
  response: unknown,
): response is FischarVariationsResponse {
  return v.safeParse(variationsResponseSchema, response).success;
}
