-- Avisos da Laura iam para o próprio número do studio (não notificava). O número de aviso
-- passa a ser o pessoal da Lis (config_bot.numeros_notificacao, valor só no banco).
-- Esse número é interno: mensagens dele ou para ele não viram conversa de cliente.

create or replace function public.lis_numero_interno(p text) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from unnest(string_to_array(regexp_replace(coalesce(public.cfg('numeros_notificacao'), ''), '[^0-9,]', '', 'g'), ',')) n
     where n <> '' and n = any(public.lis_telefone_variantes(p)))
$$;

create or replace function public.sdr_inbound(p_phone text, p_whatsapp_name text, p_content text, p_type text default 'text', p_wa_message_id text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_lead uuid; v_msg uuid; v_dup boolean := false;
begin
  perform public.lis_exigir_n8n();
  -- número que recebe os avisos (Lis): não é cliente, a Laura não responde
  if public.lis_numero_interno(p_phone) then return jsonb_build_object('duplicate', true, 'interno', true); end if;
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
  if public.lis_numero_interno(p_phone) then return jsonb_build_object('ignored', true, 'why', 'numero_interno'); end if;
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
