-- 確認（elicitation）の検証用の、小さな使い捨ての表。消してよいプロジェクトで実行してください。
create table public.mcp_probe (id int primary key, note text);
alter table public.mcp_probe enable row level security;
insert into public.mcp_probe values (1, 'row one'), (2, 'row two'), (3, 'row three');
