-- Resumo por campanha para a tela de Disparos do CRM
create or replace view public.campanhas_resumo with (security_invoker = true) as
select c.*,
  count(e.id)::int as total,
  count(*) filter (where e.status = 'enviado')::int as enviados,
  count(*) filter (where e.status = 'pendente' or e.status = 'enviando')::int as pendentes,
  count(*) filter (where e.status = 'ignorado')::int as ignorados,
  count(*) filter (where e.status = 'erro')::int as erros,
  count(*) filter (where e.respondeu_em is not null)::int as respostas,
  count(*) filter (where e.status = 'enviado' and (e.enviado_em at time zone 'America/Bahia')::date = (now() at time zone 'America/Bahia')::date)::int as enviados_hoje
from public.campanhas c left join public.campanha_envios e on e.campanha_id = c.id
group by c.id;
grant select on public.campanhas_resumo to authenticated;

-- Antes de criar a campanha: quem da lista será pulado e por quê
create or replace function public.crm_disparo_checar(p_telefones text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_equipe() then raise exception 'nao_autorizado'; end if;
  return jsonb_build_object(
    'nao_perturbe', coalesce((select jsonb_agg(phone) from public.leads where phone = any(p_telefones) and nao_perturbe), '[]'),
    'conversando', coalesce((select jsonb_agg(phone) from public.leads where phone = any(p_telefones) and not nao_perturbe
                              and last_inbound_at > now() - interval '3 days'), '[]'),
    'agendadas', coalesce((select jsonb_agg(phone) from public.leads where phone = any(p_telefones) and not nao_perturbe
                            and stage in ('aguardando_sinal','agendado')), '[]'),
    'ja_clientes', (select count(*) from public.leads where phone = any(p_telefones)));
end $$;
revoke execute on function public.crm_disparo_checar(text[]) from public, anon;
grant execute on function public.crm_disparo_checar(text[]) to authenticated;
