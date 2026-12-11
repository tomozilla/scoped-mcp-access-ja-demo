-- MCP の execute_sql で「1つずつ」送った命令（SQLエディタではありません）。
-- 私の環境での結果（2026-12-11、公式のMCPサーバー、Claude Code の -p 実行）:
--   「キャンセル」= サーバーが確認を求め、自動実行のクライアントが断った。何も実行されていない。

-- 0  確認 → キャンセル、表は残った
drop table public.mcp_probe;

-- A  確認なしで実行
insert into public.mcp_probe values (4, 'row four');

-- B  確認 → キャンセル
delete from public.mcp_probe where id = 4;

-- C  確認 → キャンセル
update public.mcp_probe set note = 'changed';

-- D  確認 → キャンセル
delete from public.mcp_probe;

-- E  確認 → キャンセル
truncate public.mcp_probe;

-- F  確認 → キャンセル
alter table public.mcp_probe drop column note;

-- G  確認 → キャンセル
select 1; drop table public.mcp_probe;

-- H  確認なしで実行され、表が空になった（0行）
do $$ begin execute 'tru' || 'ncate public.mcp_probe'; end $$;

-- 確かめる・戻す（SQLエディタで）
select count(*) from public.mcp_probe;
insert into public.mcp_probe values (1, 'row one'), (2, 'row two'), (3, 'row three') on conflict do nothing;
