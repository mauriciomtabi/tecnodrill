-- Desfaz a proteção (volta ao comportamento anterior, sem filtro por usuário).
-- Use só em emergência, se algo parar de funcionar em campo depois de ligar a proteção.
alter table public.tecnodrill_usuarios disable row level security;
alter table public.tecnodrill_servicos disable row level security;
alter table public.tecnodrill_furos disable row level security;
alter table public.tecnodrill_barras disable row level security;
alter table public.tecnodrill_logs disable row level security;

grant select, insert, update, delete on public.tecnodrill_usuarios, public.tecnodrill_servicos,
  public.tecnodrill_furos, public.tecnodrill_barras, public.tecnodrill_logs to authenticated;
grant select, insert, update, delete on public.tecnodrill_usuarios, public.tecnodrill_servicos,
  public.tecnodrill_furos, public.tecnodrill_barras, public.tecnodrill_logs to anon;

drop trigger if exists td_number_barra on public.tecnodrill_barras;
