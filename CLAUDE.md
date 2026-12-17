# FoodGrid project notes

## Keep the Petpooja comparison current
`docs/petpooja-comparison.md` is the living side-by-side matrix of FoodGrid vs Petpooja POS.
Whenever you add, change, fix or remove a feature (frontend or backend), in the same piece of work:
1. Update the affected matrix rows (status, "FoodGrid today") and the implementation notes.
2. Adjust the backlog if an item is done or new gaps appear.
3. Add a line to the change log with the date and rows touched, and update "Last updated".

## Running locally
The backend runs against the real cloud database. Start it with `QUARKUS_LIQUIBASE_MIGRATE_AT_START=false`,
`QUARKUS_HIBERNATE_ORM_DATABASE_GENERATION=none` and `QUARKUS_MAILER_MOCK=true`; apply new Liquibase
changesets deliberately, and only with the user's go-ahead.
