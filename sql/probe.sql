-- A tiny throwaway table for the confirmation (elicitation) test. Run it in a project you can throw away.
create table public.mcp_probe (id int primary key, note text);
alter table public.mcp_probe enable row level security;
insert into public.mcp_probe values (1, 'row one'), (2, 'row two'), (3, 'row three');
