'use strict';

/**
 * Chooses the storage backend once, at require time.
 *
 *   DATABASE_URL set  → Postgres (Neon, RDS, local)
 *   DATABASE_URL unset → JSON files in ./data  (zero setup, good for demos)
 *
 * `npm start` prints which one is in use. Nothing else in the app branches on it.
 */

const USE_POSTGRES = Boolean(process.env.DATABASE_URL);

const backend = USE_POSTGRES ? require('./pg') : require('./json');

module.exports = {
  backend,
  USE_POSTGRES,
  kind: backend.kind,
  describe: () =>
    USE_POSTGRES
      ? 'Postgres (DATABASE_URL)'
      : `JSON files (${backend.DATA_DIR}) — set DATABASE_URL to use Neon/Postgres`
};
