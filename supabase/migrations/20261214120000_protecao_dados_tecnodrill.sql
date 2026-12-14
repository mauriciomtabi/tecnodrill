-- =====================================================================
-- Proteção de dados da Tecnodrill (RLS) — versão ajustada aos perfis atuais
-- Perfis: ADMIN, GESTOR (veem valores) | GESTOR_OPERACAO (gestão sem valores)
--         PROJETOS (só obras liberadas, só leitura) | NAVEGADOR, OPERADOR (técnicos)
-- Só mexe em tabelas tecnodrill_*; o app da JLE no mesmo banco não é afetado.
-- Para desfazer: 20261214120000_protecao_dados_tecnodrill_DESFAZER.sql
-- =====================================================================

create schema if not exists tecnodrill_private;
grant usage on schema tecnodrill_private to authenticated;

-- ---------- Funções de perfil ----------
create or replace function tecnodrill_private.is_admin_gestor() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.tecnodrill_usuarios where id = auth.uid() and ativo and perfil in ('ADMIN','GESTOR')
  );
$$;

create or replace function tecnodrill_private.is_projetos() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.tecnodrill_usuarios where id = auth.uid() and ativo and perfil = 'PROJETOS'
  );
$$;

-- Acesso à obra: gestão vê todas; técnicos pela equipe/furo/registros; Projetos pela lista "projetos" da obra.
create or replace function tecnodrill_private.can_access_service(service_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select tecnodrill_private.active_user() and (
    tecnodrill_private.is_manager()
    or exists (select 1 from public.tecnodrill_furos f where f.servico_id = service_id and (f.navegador_id = auth.uid() or f.operador_id = auth.uid()))
    or exists (select 1 from public.tecnodrill_barras b join public.tecnodrill_furos f on f.id = b.furo_id where f.servico_id = service_id and b.registrado_por = auth.uid())
    or exists (
      select 1 from public.tecnodrill_servicos s,
      lateral jsonb_array_elements(
        coalesce(tecnodrill_private.metadata(s.descricao,'TD_META')->'navegadores','[]'::jsonb) ||
        coalesce(tecnodrill_private.metadata(s.descricao,'TD_META')->'operadores','[]'::jsonb) ||
        coalesce(tecnodrill_private.metadata(s.descricao,'TD_META')->'projetos','[]'::jsonb)
      ) member
      where s.id = service_id and member->>'id' = auth.uid()::text
    )
  );
$$;

create or replace function tecnodrill_private.can_access_furo(p_furo_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tecnodrill_furos f where f.id = p_furo_id and tecnodrill_private.can_access_service(f.servico_id));
$$;

revoke all on function tecnodrill_private.is_admin_gestor(), tecnodrill_private.is_projetos(),
  tecnodrill_private.can_access_service(text), tecnodrill_private.can_access_furo(uuid) from public;
grant execute on function tecnodrill_private.active_user(), tecnodrill_private.is_manager(), tecnodrill_private.is_admin_gestor(),
  tecnodrill_private.is_projetos(), tecnodrill_private.can_access_service(text), tecnodrill_private.can_access_furo(uuid) to authenticated;

-- ---------- Login sem expor a tabela de usuários ----------
-- Antes do login o app só precisa saber o id e se está ativo. O e-mail só volta se foi o próprio e-mail digitado.
create or replace function public.tecnodrill_login_lookup(p_identifier text)
returns table (id uuid, ativo boolean, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.ativo, case when lower(u.email) = lower(trim(p_identifier)) then u.email else null end
  from public.tecnodrill_usuarios u
  where lower(u.username) = lower(trim(p_identifier)) or lower(u.email) = lower(trim(p_identifier))
  order by (lower(u.username) = lower(trim(p_identifier))) desc
  limit 1;
$$;
revoke all on function public.tecnodrill_login_lookup(text) from public;
grant execute on function public.tecnodrill_login_lookup(text) to anon, authenticated;

-- ---------- Numeração e metragem acumulada calculadas no banco ----------
-- Com a proteção, o técnico só enxerga os próprios registros; o banco numera olhando o furo inteiro.
create or replace function tecnodrill_private.number_barra() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.tecnodrill_furos where id = new.furo_id for update;
  select coalesce(max(numero_barra), 0) + 1,
         coalesce(sum(case when tipo_registro in ('CAIXA','VISTORIA') then 0 else coalesce(metros, 0) end), 0)
    into new.numero_barra, new.metros_acumulados
    from public.tecnodrill_barras where furo_id = new.furo_id;
  new.metros_acumulados := new.metros_acumulados + case when new.tipo_registro in ('CAIXA','VISTORIA') then 0 else coalesce(new.metros, 0) end;
  return new;
end;
$$;
revoke all on function tecnodrill_private.number_barra() from public;
drop trigger if exists td_number_barra on public.tecnodrill_barras;
create trigger td_number_barra before insert on public.tecnodrill_barras
  for each row execute function tecnodrill_private.number_barra();

-- ---------- Ligar a proteção ----------
alter table public.tecnodrill_usuarios enable row level security;
alter table public.tecnodrill_servicos enable row level security;
alter table public.tecnodrill_furos enable row level security;
alter table public.tecnodrill_barras enable row level security;
alter table public.tecnodrill_logs enable row level security;

revoke all on public.tecnodrill_usuarios, public.tecnodrill_servicos, public.tecnodrill_furos,
  public.tecnodrill_barras, public.tecnodrill_logs from anon;

-- Usuários: cada um vê a si mesmo; gestão vê todos. Só Admin/Gestor alteram direto (o resto passa pelo servidor).
revoke all on public.tecnodrill_usuarios from authenticated;
grant select (id, nome, perfil, email, username, ativo, criado_em, trocar_senha_primeiro_acesso) on public.tecnodrill_usuarios to authenticated;
grant insert, update on public.tecnodrill_usuarios to authenticated;
drop policy if exists td_users_read on public.tecnodrill_usuarios;
create policy td_users_read on public.tecnodrill_usuarios for select to authenticated
  using (tecnodrill_private.active_user() and (id = (select auth.uid()) or tecnodrill_private.is_manager()));
drop policy if exists td_users_write on public.tecnodrill_usuarios;
create policy td_users_write on public.tecnodrill_usuarios for insert to authenticated
  with check (tecnodrill_private.is_admin_gestor());
drop policy if exists td_users_update on public.tecnodrill_usuarios;
create policy td_users_update on public.tecnodrill_usuarios for update to authenticated
  using (tecnodrill_private.is_admin_gestor()) with check (tecnodrill_private.is_admin_gestor());

grant select, insert, update, delete on public.tecnodrill_servicos, public.tecnodrill_furos,
  public.tecnodrill_barras, public.tecnodrill_logs to authenticated;

-- Serviços: lê quem tem acesso à obra; só gestão cria/edita/exclui.
drop policy if exists td_services_read on public.tecnodrill_servicos;
create policy td_services_read on public.tecnodrill_servicos for select to authenticated
  using (tecnodrill_private.can_access_service(id));
drop policy if exists td_services_manage on public.tecnodrill_servicos;
create policy td_services_manage on public.tecnodrill_servicos for all to authenticated
  using (tecnodrill_private.is_manager()) with check (tecnodrill_private.is_manager());

-- Furos: lê quem tem acesso; técnico com acesso pode criar/atualizar (Projetos não); só gestão exclui.
drop policy if exists td_furos_read on public.tecnodrill_furos;
create policy td_furos_read on public.tecnodrill_furos for select to authenticated
  using (tecnodrill_private.can_access_service(servico_id));
drop policy if exists td_furos_insert on public.tecnodrill_furos;
create policy td_furos_insert on public.tecnodrill_furos for insert to authenticated
  with check (tecnodrill_private.can_access_service(servico_id) and not tecnodrill_private.is_projetos());
drop policy if exists td_furos_update on public.tecnodrill_furos;
create policy td_furos_update on public.tecnodrill_furos for update to authenticated
  using (tecnodrill_private.can_access_service(servico_id) and not tecnodrill_private.is_projetos())
  with check (tecnodrill_private.can_access_service(servico_id) and not tecnodrill_private.is_projetos());
drop policy if exists td_furos_delete on public.tecnodrill_furos;
create policy td_furos_delete on public.tecnodrill_furos for delete to authenticated
  using (tecnodrill_private.is_manager());

-- Registros: técnico vê e mexe só nos próprios; gestão em todos; Projetos só lê os das obras liberadas.
drop policy if exists td_barras_read on public.tecnodrill_barras;
create policy td_barras_read on public.tecnodrill_barras for select to authenticated
  using (tecnodrill_private.active_user() and (
    registrado_por = (select auth.uid())
    or tecnodrill_private.is_manager()
    or (tecnodrill_private.is_projetos() and tecnodrill_private.can_access_furo(furo_id))
  ));
drop policy if exists td_barras_insert on public.tecnodrill_barras;
create policy td_barras_insert on public.tecnodrill_barras for insert to authenticated
  with check (tecnodrill_private.active_user() and not tecnodrill_private.is_projetos()
    and tecnodrill_private.can_access_furo(furo_id)
    and (registrado_por = (select auth.uid()) or tecnodrill_private.is_manager()));
drop policy if exists td_barras_update on public.tecnodrill_barras;
create policy td_barras_update on public.tecnodrill_barras for update to authenticated
  using (tecnodrill_private.active_user() and (registrado_por = (select auth.uid()) or tecnodrill_private.is_manager()))
  with check (tecnodrill_private.active_user() and (registrado_por = (select auth.uid()) or tecnodrill_private.is_manager()));
drop policy if exists td_barras_delete on public.tecnodrill_barras;
create policy td_barras_delete on public.tecnodrill_barras for delete to authenticated
  using (tecnodrill_private.active_user() and (registrado_por = (select auth.uid()) or tecnodrill_private.is_manager()));

-- Logs (lançamentos de terceiros etc.): gestão lê e mexe; qualquer usuário ativo pode gravar o próprio log.
drop policy if exists td_logs_manage on public.tecnodrill_logs;
create policy td_logs_manage on public.tecnodrill_logs for all to authenticated
  using (tecnodrill_private.is_manager()) with check (tecnodrill_private.is_manager());
drop policy if exists td_logs_insert_own on public.tecnodrill_logs;
create policy td_logs_insert_own on public.tecnodrill_logs for insert to authenticated
  with check (tecnodrill_private.active_user() and (usuario_id is null or usuario_id = (select auth.uid())));

create index if not exists td_barras_author_furo on public.tecnodrill_barras(registrado_por, furo_id);
create index if not exists td_furos_servico on public.tecnodrill_furos(servico_id);
