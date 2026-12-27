#!/usr/bin/env bash
# The database updates run with `npm run db:migrate` (database/migrate.mjs). Kept for old habits.
exec node "$(dirname "${BASH_SOURCE[0]}")/migrate.mjs" "$@"
