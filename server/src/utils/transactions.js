const mongoose = require('mongoose');

/**
 * Deployment-aware transaction helper.
 *
 * Multi-document transactions require a replica set (or Atlas / sharded
 * cluster). On a standalone mongod they are not supported and MongoDB
 * rejects transaction commands. This helper:
 *
 *   - Detects support once per process by issuing `hello` and checking for
 *     a replica-set name (`setName`) or msg `isdbgrid` (sharded). Cached in
 *     `cachedSupportsTransactions`; resettable for tests.
 *   - When supported: starts a Mongoose session, runs `fn(session)` inside
 *     `withTransaction`, commits on success, aborts (rolls back BOTH writes)
 *     on any error, and always ends the session.
 *   - When NOT supported (standalone): runs `fn(null)` sequentially with NO
 *     session. Callers MUST order writes so the primary document (issue) is
 *     written before its dependent activity record. Documented limitation:
 *     if the second write fails, the first remains committed (brief
 *     inconsistency window) — atomicity is NOT claimed on standalone.
 *     A one-time warning is logged so operators know they are on the
 *     fallback path.
 *
 * Usage:
 *   await withTransaction(async (session) => {
 *     const issue = await Issue.create([{...}], { session });
 *     await recordActivity({ session, ... });
 *     return issue[0];
 *   });
 *
 * `options.forceStandalone` / `options.supportsTransactions` exist for tests
 * (rollback proof on a replica set; fallback proof without one).
 */

let cachedSupportsTransactions = null;
let warnedStandalone = false;

async function detectSupportsTransactions(conn = mongoose.connection) {
  if (cachedSupportsTransactions !== null) return cachedSupportsTransactions;
  try {
    const hello = await conn.db.admin().command({ hello: 1 });
    cachedSupportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    cachedSupportsTransactions = false;
  }
  return cachedSupportsTransactions;
}

function resetTransactionCache() {
  cachedSupportsTransactions = null;
  warnedStandalone = false;
}

async function withTransaction(fn, options = {}) {
  const supports = options.supportsTransactions !== undefined
    ? options.supportsTransactions
    : await detectSupportsTransactions();

  if (!supports || options.forceStandalone) {
    if (!warnedStandalone) {
      warnedStandalone = true;
      console.warn('[transactions] MongoDB deployment does not support multi-document transactions (standalone?). '
        + 'Issue+activity writes run sequentially WITHOUT atomicity — see server/docs/issue-management.md.');
    }
    return fn(null);
  }

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  withTransaction,
  detectSupportsTransactions,
  resetTransactionCache,
  // Test/inspection accessors
  _getCached: () => cachedSupportsTransactions,
};
