-- A Laura não voltava a responder:
-- 1) mensagens automáticas do WhatsApp Business (saudação) e os lembretes da Minha Agenda saem do número da Lis
--    e eram tratadas como "a Lis respondeu", pausando a Laura;
-- 2) ao devolver a conversa (pelo CRM ou automático), tudo que a cliente tinha mandado era marcado como lido,
--    então a pergunta que ficou sem resposta nunca era respondida.

insert into public.config_bot(chave, valor, descricao) values
 ('mensagens_automaticas',
  E'Seja muito bem vindo(a)! Eu sou assistente da Lis Cazais\nEste é um lembrete para o seu atendimento',
  'Trechos de mensagens automáticas que saem do número (saudação do WhatsApp Business, lembretes da Minha Agenda). Uma por linha. Elas aparecem na conversa, mas não pausam a Laura.')
on conflict (chave) do nothing;

create or replace function public.lis_msg_automatica(p_content text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from unnest(string_to_array(coalesce(public.cfg('mensagens_automaticas'), ''), E'\n')) t
     where btrim(t) <> '' and coalesce(p_content, '') ilike '%' || btrim(t) || '%');
$$;

-- até onde a Laura considera "já tratado" ao receber a conversa de volta:
-- só o que veio antes da última mensagem humana da Lis; o que a cliente mandou depois fica pendente
create or replace function public.lis_processado_ao_devolver(p_lead public.leads) returns timestamptz
language sql stable set search_path = '' as $$
  select greatest(coalesce(p_lead.ia_processado_ate, '-infinity'::timestamptz),
                  least(p_lead.last_inbound_at, coalesce(p_lead.last_team_at, p_lead.last_inbound_at)));
$$;

create or replace function public.sdr_team_message(p_phone text, p_content text, p_type text, p_wa_message_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_lead uuid; v_auto boolean;
begin
  perform public.lis_exigir_n8n();
  if exists (select 1 from public.messages where wa_message_id = p_wa_message_id) then
    return jsonb_build_object('ignored', true, 'why', 'ja_registrada');
  end if;
  select id into v_lead from public.leads where phone = p_phone;
  if v_lead is null then return jsonb_build_object('ignored', true, 'why', 'sem_cliente'); end if;
  if exists (select 1 from public.messages where lead_id = v_lead and sender in ('ia','sistema')
              and created_at > now() - interval '3 minutes'
              and (content = p_content or (p_type <> 'text' and type <> 'text'))) then
    return jsonb_build_object('ignored', true, 'why', 'enviada_pela_ia');
  end if;
  v_auto := public.lis_msg_automatica(p_content);
  insert into public.messages(lead_id, direction, sender, type, content, wa_message_id)
  values (v_lead, 'out', case when v_auto then 'sistema' else 'equipe' end, p_type, p_content, p_wa_message_id);
  if not v_auto and not (select ai_paused from public.leads where id = v_lead) then
    perform public.lis_handoff_interno(v_lead, 'equipe_respondeu', 'A Lis respondeu pelo celular e assumiu a conversa.');
  end if;
  return jsonb_build_object('ignored', false, 'lead_id', v_lead, 'automatica', v_auto);
end $$;

create or replace function public.sdr_return_to_ai(p_lead_id uuid, p_by text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_equipe() then raise exception 'nao_autorizado'; end if;
  update public.handoffs set status = 'devolvido', returned_at = now(), returned_by = p_by where lead_id = p_lead_id and status = 'aberto';
  update public.leads l set ai_paused = false, ai_paused_reason = null, ai_paused_at = null,
         ia_processado_ate = public.lis_processado_ao_devolver(l)
   where l.id = p_lead_id;
end $$;

create or replace function public.lis_pendentes() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_min int := coalesce(nullif(public.cfg('devolver_ia_apos_min'), '')::int, 0); r record;
begin
  perform public.lis_exigir_n8n();
  if v_min > 0 then
    for r in select h.lead_id from public.handoffs h join public.leads l on l.id = h.lead_id
              where h.status = 'aberto' and h.reason = 'equipe_respondeu'
                and coalesce(l.last_team_at, h.opened_at) < now() - make_interval(mins => v_min) loop
      update public.handoffs set status = 'devolvido', returned_at = now(), returned_by = 'automatico' where lead_id = r.lead_id and status = 'aberto';
      update public.leads l set ai_paused = false, ai_paused_reason = null, ai_paused_at = null,
             ia_processado_ate = public.lis_processado_ao_devolver(l)
       where l.id = r.lead_id;
    end loop;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lead_id', l.id,
            'message_id', (select m.id from public.messages m where m.lead_id = l.id and m.direction = 'in' order by m.created_at desc limit 1)))
     from public.leads l
    where not l.ai_paused and l.last_inbound_at is not null
      and l.last_inbound_at > coalesce(l.ia_processado_ate, '-infinity')
      and l.last_inbound_at < now() - interval '2 minutes'
      and l.last_inbound_at > now() - interval '3 days'), '[]');
end $$;

-- limpeza: mensagens automáticas já gravadas viram "sistema"
update public.messages set sender = 'sistema'
 where sender = 'equipe' and public.lis_msg_automatica(content);

update public.leads l set last_team_at = (select max(m.created_at) from public.messages m where m.lead_id = l.id and m.sender = 'equipe')
 where exists (select 1 from public.messages m where m.lead_id = l.id and m.sender = 'sistema');

-- conversas pausadas só por mensagem automática voltam para a Laura
with soltar as (
  select h.lead_id from public.handoffs h
   where h.status = 'aberto' and h.reason = 'equipe_respondeu'
     and h.summary = 'A Lis respondeu pelo celular e assumiu a conversa.'
     and not exists (select 1 from public.messages m where m.lead_id = h.lead_id and m.sender = 'equipe'
                      and m.created_at >= h.opened_at - interval '1 minute'))
, dev as (
  update public.handoffs h set status = 'devolvido', returned_at = now(), returned_by = 'automatico'
    from soltar s where h.lead_id = s.lead_id and h.status = 'aberto' returning h.lead_id)
update public.leads l set ai_paused = false, ai_paused_reason = null, ai_paused_at = null,
       ia_processado_ate = public.lis_processado_ao_devolver(l)
  from dev where l.id = dev.lead_id;
