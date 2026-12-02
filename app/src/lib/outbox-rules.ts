// Rules for the officer outbox, kept apart so they can be tested without a phone or a server.

/** The request never reached Pesara (no signal, timed out): keep it and try again later. */
export const isNetworkError = (e: { message?: string } | null | undefined) =>
  !!e && /fetch failed|Failed to fetch|Network request failed|NetworkError|Load failed|network|timed? ?out/i.test(e.message ?? '');

/** A retry refused because the first try did go through (its answer was lost on the way back). */
export const alreadyDone = (rpc: string, attempts: number, msg: string) =>
  attempts > 0 && (rpc === 'submit_collection' ? /has already been used/i.test(msg) : rpc === 'officer_new_client' ? /already has an order/i.test(msg) : false);
