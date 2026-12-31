-- 245 · The old way of live updates is off: no table is published to Supabase Realtime's change polling any more.
--   Since v380 (migration 244) every open CRM listens to the database's own signals. As long as tables stood in this publication, one
--   forgotten old tab was enough to make the server look through all of them several times a second again. With no table in it that costs
--   nothing. (Back: alter publication supabase_realtime add table …)
do $$ declare t record; begin
  for t in select schemaname, tablename from pg_publication_tables where pubname = 'supabase_realtime' loop
    execute format('alter publication supabase_realtime drop table %I.%I', t.schemaname, t.tablename);
  end loop;
end $$;
