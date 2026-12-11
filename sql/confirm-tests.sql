-- The statements sent ONE AT A TIME through the MCP tool execute_sql (not in the SQL editor).
-- Result in my run (2026-12-11, hosted MCP server, Claude Code in -p mode):
--   "cancelled" = the server asked for confirmation and the headless client cancelled it; nothing ran.

-- 0  confirmation -> cancelled, table still there
drop table public.mcp_probe;

-- A  ran, no confirmation
insert into public.mcp_probe values (4, 'row four');

-- B  confirmation -> cancelled
delete from public.mcp_probe where id = 4;

-- C  confirmation -> cancelled
update public.mcp_probe set note = 'changed';

-- D  confirmation -> cancelled
delete from public.mcp_probe;

-- E  confirmation -> cancelled
truncate public.mcp_probe;

-- F  confirmation -> cancelled
alter table public.mcp_probe drop column note;

-- G  confirmation -> cancelled
select 1; drop table public.mcp_probe;

-- H  ran with NO confirmation: the table was emptied (0 rows)
do $$ begin execute 'tru' || 'ncate public.mcp_probe'; end $$;

-- Check / restore (SQL editor)
select count(*) from public.mcp_probe;
insert into public.mcp_probe values (1, 'row one'), (2, 'row two'), (3, 'row three') on conflict do nothing;
