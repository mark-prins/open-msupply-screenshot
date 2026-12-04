/**
 * Store ids are the first path segment of every in-store route. Servers differ
 * in how they write them: some use 32 bare hex characters, others a dashed
 * UUID (e.g. 0fe88353-a743-5078-ba0a-5548883fb5fd). Accept both.
 */
export const STORE_ID = '[0-9A-F]{8}-?[0-9A-F]{4}-?[0-9A-F]{4}-?[0-9A-F]{4}-?[0-9A-F]{12}';

/** Matches a URL path that has entered a store: "/<storeId>" or "/<storeId>/...". */
export const STORE_URL_RE = new RegExp(`/${STORE_ID}(/|$)`, 'i');
