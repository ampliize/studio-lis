-- Cliente duplicada: o disparo cria a ficha com o número com 9 (55 71 9XXXX-XXXX) e o WhatsApp
-- responde sem o 9 (55 71 XXXX-XXXX), gerando duas fichas. Agora o mesmo número com ou sem o 9
-- é reconhecido como a mesma cliente, e as fichas duplicadas existentes foram juntadas.

create or replace function public.lis_telefone_variantes(p text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when p ~ '^55\d{2}9\d{8}$' then array[p, substr(p, 1, 4) || substr(p, 6)]
    when p ~ '^55\d{2}[6-9]\d{7}$' then array[p, substr(p, 1, 4) || '9' || substr(p, 5)]
    else array[p] end
$$;

create or replace function public.lis_lead_por_telefone(p text) returns uuid
language sql stable set search_path = '' as $$
  select id from public.leads where phone = any(public.lis_telefone_variantes(p))
   order by (phone = p) desc, last_inbound_at desc nulls last, created_at limit 1
$$;

create or replace function public.sdr_inbound(p_phone text, p_whatsapp_name text, p_content text, p_type text default 'text', p_wa_message_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_lead uuid; v_msg uuid; v_dup boolean := false;
begin
  perform public.lis_exigir_n8n();
  v_lead := public.lis_lead_por_telefone(p_phone);
  if v_lead is null then
    insert into public.leads(phone, whatsapp_name) values (p_phone, p_whatsapp_name)
    on conflict (phone) do update set whatsapp_name = coalesce(excluded.whatsapp_name, public.leads.whatsapp_name)
    returning id into v_lead;
  else
    update public.leads set whatsapp_name = coalesce(p_whatsapp_name, whatsapp_name) where id = v_lead;
  end if;
  begin
    insert into public.messages(lead_id, direction, sender, type, content, wa_message_id)
    values (v_lead, 'in', 'lead', coalesce(p_type, 'text'), p_content, nullif(p_wa_message_id, ''))
    returning id into v_msg;
  exception when unique_violation then v_dup := true;
  end;
  return jsonb_build_object('duplicate', v_dup, 'lead_id', v_lead, 'message_id', v_msg,
                            'janela_segundos', coalesce(nullif(public.cfg('janela_agrupamento_seg'), '')::int, 15));
end $$;

create or replace function public.sdr_team_message(p_phone text, p_content text, p_type text, p_wa_message_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_lead uuid; v_auto boolean;
begin
  perform public.lis_exigir_n8n();
  if exists (select 1 from public.messages where wa_message_id = p_wa_message_id) then
    return jsonb_build_object('ignored', true, 'why', 'ja_registrada');
  end if;
  v_lead := public.lis_lead_por_telefone(p_phone);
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

create or replace function public.lis_disparo_resultado(p_envio_id uuid, p_ok boolean, p_wa_message_id text default null, p_erro text default null, p_sem_whatsapp boolean default false, p_mensagem text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.campanha_envios; c public.campanhas; v_lead uuid; v_enviados int; v_prox timestamptz;
begin
  perform public.lis_exigir_n8n();
  select * into e from public.campanha_envios where id = p_envio_id for update;
  if not found or e.status <> 'enviando' then return jsonb_build_object('ok', false, 'motivo', 'envio_invalido'); end if;
  select * into c from public.campanhas where id = e.campanha_id for update;

  if p_sem_whatsapp then
    update public.campanha_envios set status = 'ignorado', motivo = 'Número sem WhatsApp' where id = e.id;
    update public.campanhas set proximo_envio_em = now() + interval '20 seconds' where id = c.id;
  elsif p_ok then
    -- texto reescrito pela IA no n8n: é o que a cliente recebeu
    if nullif(trim(p_mensagem), '') is not null then e.mensagem := trim(p_mensagem); end if;
    -- mesma cliente com ou sem o 9 no número
    v_lead := public.lis_lead_por_telefone(e.telefone);
    if v_lead is null then
      insert into public.leads(phone, name, source) values (e.telefone, nullif(trim(e.nome), ''), 'disparo')
      on conflict (phone) do update set name = coalesce(public.leads.name, excluded.name)
      returning id into v_lead;
    else
      update public.leads set name = coalesce(name, nullif(trim(e.nome), '')) where id = v_lead;
    end if;
    insert into public.messages(lead_id, direction, sender, type, content, wa_message_id)
    values (v_lead, 'out', 'equipe', case when c.midia_url is not null then coalesce(c.midia_tipo, 'image') else 'text' end,
            '[Disparo: ' || c.nome || '] ' || e.mensagem, nullif(p_wa_message_id, ''));
    update public.campanha_envios set status = 'enviado', enviado_em = now(), mensagem = e.mensagem, wa_message_id = nullif(p_wa_message_id, ''), lead_id = v_lead
     where id = e.id;
    select count(*) into v_enviados from public.campanha_envios where campanha_id = c.id and status = 'enviado';
    v_prox := now() + make_interval(secs => c.delay_min_seg + floor(random() * (c.delay_max_seg - c.delay_min_seg + 1)));
    if v_enviados % c.lote = 0 then v_prox := v_prox + make_interval(mins => c.pausa_lote_min); end if;
    update public.campanhas set erros_seguidos = 0, proximo_envio_em = v_prox where id = c.id;
  else
    update public.campanha_envios set status = 'erro', motivo = left(coalesce(p_erro, 'Falha no envio'), 300) where id = e.id;
    update public.campanhas set erros_seguidos = erros_seguidos + 1,
           proximo_envio_em = now() + make_interval(secs => c.delay_max_seg),
           status = case when erros_seguidos + 1 >= max_erros_seguidos then 'pausada' else status end,
           pausa_motivo = case when erros_seguidos + 1 >= max_erros_seguidos
                               then 'Pausado sozinho: ' || (erros_seguidos + 1) || ' erros seguidos. Confira a conexão do WhatsApp em Configurações antes de retomar.'
                               else pausa_motivo end
     where id = c.id;
  end if;

  if not exists (select 1 from public.campanha_envios where campanha_id = c.id and status in ('pendente','enviando')) then
    update public.campanhas set status = 'concluida', proximo_envio_em = null where id = c.id and status in ('agendada','enviando');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Junta as fichas duplicadas existentes: fica a ficha do número que o WhatsApp usa
-- (a que recebeu mensagens); a do disparo passa o nome, as mensagens e o histórico.
do $$
declare r record;
begin
  for r in
    select k.id manter, d.id remover
      from public.leads d
      join public.leads k on k.id <> d.id and k.phone = any(public.lis_telefone_variantes(d.phone))
     where d.last_inbound_at is null and k.last_inbound_at is not null
  loop
    update public.messages set lead_id = r.manter where lead_id = r.remover;
    update public.lead_events set lead_id = r.manter where lead_id = r.remover;
    update public.handoffs set lead_id = r.manter where lead_id = r.remover;
    update public.agendamentos set lead_id = r.manter where lead_id = r.remover;
    update public.campanha_envios set lead_id = r.manter where lead_id = r.remover;
    update public.leads k set name = coalesce(k.name, d.name),
           source = case when d.source = 'disparo' then 'disparo' else k.source end,
           first_message_at = least(k.first_message_at, d.first_message_at),
           last_outbound_at = greatest(k.last_outbound_at, d.last_outbound_at),
           last_team_at = greatest(k.last_team_at, d.last_team_at),
           nao_perturbe = k.nao_perturbe or d.nao_perturbe
      from public.leads d where k.id = r.manter and d.id = r.remover;
    delete from public.leads where id = r.remover;
  end loop;
end $$;
