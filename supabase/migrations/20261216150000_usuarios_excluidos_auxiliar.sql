-- Usuários excluídos sem perder histórico + perfil AUXILIAR (sem acesso ao app)
-- "Excluir" passa a marcar excluido_em: o usuário some da lista e perde o acesso,
-- mas registros, fotos e histórico de obras continuam ligados a ele.
alter table public.tecnodrill_usuarios add column if not exists excluido_em timestamptz;
grant select (excluido_em), update (excluido_em) on public.tecnodrill_usuarios to authenticated;
