\echo 'Initializing Factory Flow database schema...'
\i database/schema.sql
\echo 'Seeding Factory Flow database...'
\i database/seed.sql
\echo 'Factory Flow database is ready.'

