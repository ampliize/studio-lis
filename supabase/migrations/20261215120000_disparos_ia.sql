-- Disparos: o n8n reescreve cada mensagem com IA; o resultado grava o texto que realmente saiu.
drop function if exists public.lis_disparo_resultado(uuid, boolean, text, text, boolean);

create or replace function public.lis_disparo_resultado(p_envio_id uuid, p_ok boolean, p_wa_message_id text default null,
                                                       p_erro text default null, p_sem_whatsapp boolean default false, p_mensagem text default null)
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
    insert into public.leads(phone, name, source) values (e.telefone, nullif(trim(e.nome), ''), 'disparo')
    on conflict (phone) do update set name = coalesce(public.leads.name, excluded.name)
    returning id into v_lead;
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

revoke all on function public.lis_disparo_resultado(uuid, boolean, text, text, boolean, text) from public;
grant execute on function public.lis_disparo_resultado(uuid, boolean, text, text, boolean, text) to anon, service_role;
