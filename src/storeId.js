/**
 * Store ids are the first path segment of every in-store route. Servers differ
 * in how they write them: some use 32 bare hex characters, others a dashed
 * UUID (e.g. 0fe88353-a743-5078-ba0a-5548883fb5fd), and the e2e reference data
 * uses readable ids (e.g. e2e_feature_store). Accept any segment except the
 * app's routes that sit outside a store.
 */
const OUTSIDE_A_STORE = ['login', 'resolve-store', 'initialise', 'discovery'];
export const STORE_ID = `(?!(?:${OUTSIDE_A_STORE.join('|')})(?:/|$))[A-Za-z0-9_-]+`;

/** Matches a URL path that has entered a store: "/<storeId>" or "/<storeId>/...". */
export const STORE_URL_RE = new RegExp(`/${STORE_ID}(/|$)`, 'i');
