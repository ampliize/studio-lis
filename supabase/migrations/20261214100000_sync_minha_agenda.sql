-- Espelha os horários ocupados do app Minha Agenda (onde a Lis marca) como bloqueios.
-- O n8n lê a API do app e chama lis_sync_minha_agenda; a Laura já desconta bloqueios (lis_slot_livre).
alter table public.bloqueios add column if not exists origem text not null default 'manual';
alter table public.bloqueios add column if not exists externo_id text;
create unique index if not exists bloqueios_externo_idx on public.bloqueios(externo_id);

-- p_itens = appointments[] do weeklyAgenda (id, date, startTime, endTime, duration, slotBlocker).
-- Substitui os bloqueios vindos do app no período p_de..p_ate: o que sumiu de lá (cancelado) sai daqui.
create or replace function public.lis_sync_minha_agenda(p_de date, p_ate date, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ins int; v_del int;
begin
  perform public.lis_exigir_n8n();
  if jsonb_typeof(p_itens) is distinct from 'array' or p_ate < p_de or p_ate - p_de > 62 then
    raise exception 'parametros invalidos';
  end if;

  with itens as (
    select 'minha_agenda:' || (x->>'id') eid,
           ((x->>'date')::date + (x->>'startTime')::time) at time zone 'America/Bahia' ini,
           coalesce((x->>'slotBlocker')::boolean, false) blk, x
      from jsonb_array_elements(p_itens) x
     where x->>'id' is not null and (x->>'date')::date between p_de and p_ate
  ), calc as (
    select eid, ini, blk,
           case when (x->>'duration') ~ '^[0-9]+$' and (x->>'duration')::int > 0 then ini + make_interval(mins => (x->>'duration')::int)
                else ((x->>'date')::date + (x->>'endTime')::time) at time zone 'America/Bahia' end fim
      from itens
  )
  insert into public.bloqueios (inicio, fim, motivo, origem, externo_id)
  select ini, fim, case when blk then 'Minha Agenda: bloqueio' else 'Minha Agenda: atendimento' end, 'minha_agenda', eid
    from calc where fim > ini
  on conflict (externo_id) do update set inicio = excluded.inicio, fim = excluded.fim, motivo = excluded.motivo;
  get diagnostics v_ins = row_count;

  delete from public.bloqueios b
   where b.origem = 'minha_agenda'
     and b.inicio >= p_de::timestamp at time zone 'America/Bahia'
     and b.inicio < (p_ate + 1)::timestamp at time zone 'America/Bahia'
     and b.externo_id not in (select 'minha_agenda:' || (x->>'id') from jsonb_array_elements(p_itens) x where x->>'id' is not null);
  get diagnostics v_del = row_count;

  insert into public.config_bot (chave, valor) values ('minha_agenda_sync_em', now()::text)
  on conflict (chave) do update set valor = excluded.valor;
  return jsonb_build_object('ok', true, 'gravados', v_ins, 'removidos', v_del);
end $$;

revoke all on function public.lis_sync_minha_agenda(date, date, jsonb) from public;
grant execute on function public.lis_sync_minha_agenda(date, date, jsonb) to anon, service_role;
