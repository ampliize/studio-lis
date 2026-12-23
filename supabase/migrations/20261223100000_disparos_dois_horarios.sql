-- Pedido da Lis (22/12): disparos em dois horários por dia (meio-dia e fim da tarde),
-- com a mesma mensagem. Segundo horário opcional por campanha; o limite por dia é
-- dividido igualmente entre os horários (ex.: 40/dia = 20 ao meio-dia + 20 à tarde).
alter table public.campanhas add column if not exists janela2_inicio time, add column if not exists janela2_fim time;

CREATE OR REPLACE FUNCTION public.lis_disparo_proximo()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.campanhas; e public.campanha_envios; v_local timestamp := now() at time zone 'America/Bahia';
        v_hoje int; v_lead public.leads; v_pular text; v_msg text; v_tent int := 0; v_prox timestamptz;
        v_ini time; v_fim time; v_dois boolean; v_periodo int; v_cap int;
begin
  perform public.lis_exigir_n8n();
  if coalesce(public.cfg('disparos_ativos'), 'true') <> 'true' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;

  select * into c from public.campanhas
   where status in ('agendada','enviando') and inicio_em <= now() and coalesce(proximo_envio_em, '-infinity') <= now()
     and extract(dow from v_local)::int = any(dias_semana)
     and ((v_local::time >= janela_inicio and v_local::time < janela_fim)
          or (janela2_inicio is not null and janela2_fim is not null and v_local::time >= janela2_inicio and v_local::time < janela2_fim))
   order by inicio_em limit 1 for update skip locked;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'fora_do_horario_ou_sem_campanha'); end if;

  v_dois := c.janela2_inicio is not null and c.janela2_fim is not null;
  if v_local::time >= c.janela_inicio and v_local::time < c.janela_fim then
    v_ini := c.janela_inicio; v_fim := c.janela_fim;
  else
    v_ini := c.janela2_inicio; v_fim := c.janela2_fim;
  end if;

  -- limite por dia soma todas as campanhas (o que importa para o WhatsApp é o total do número)
  select count(*) into v_hoje from public.campanha_envios
   where status = 'enviado' and (enviado_em at time zone 'America/Bahia')::date = v_local::date;
  -- com dois horários, cada um usa metade do limite do dia
  select count(*) into v_periodo from public.campanha_envios
   where status = 'enviado' and (enviado_em at time zone 'America/Bahia')::date = v_local::date
     and (enviado_em at time zone 'America/Bahia')::time >= v_ini and (enviado_em at time zone 'America/Bahia')::time < v_fim;
  v_cap := case when v_dois then ceil(c.limite_dia / 2.0)::int else c.limite_dia end;

  if v_hoje >= c.limite_dia or v_periodo >= v_cap then
    -- próximo horário: o outro horário de hoje (se ainda vem), senão o primeiro de amanhã
    if v_hoje < c.limite_dia and v_dois and greatest(c.janela_inicio, c.janela2_inicio) > v_local::time then
      v_prox := (v_local::date + greatest(c.janela_inicio, c.janela2_inicio)) at time zone 'America/Bahia';
    else
      v_prox := ((v_local::date + 1) + case when v_dois then least(c.janela_inicio, c.janela2_inicio) else c.janela_inicio end) at time zone 'America/Bahia';
    end if;
    update public.campanhas set proximo_envio_em = v_prox where id = c.id;
    return jsonb_build_object('ok', false, 'motivo', case when v_hoje >= c.limite_dia then 'limite_do_dia' else 'limite_do_horario' end);
  end if;

  loop
    v_tent := v_tent + 1;
    select * into e from public.campanha_envios where campanha_id = c.id and status = 'pendente'
     order by ordem limit 1 for update skip locked;
    if not found then
      if not exists (select 1 from public.campanha_envios where campanha_id = c.id and status = 'enviando') then
        update public.campanhas set status = 'concluida', proximo_envio_em = null where id = c.id;
      end if;
      return jsonb_build_object('ok', false, 'motivo', 'fila_vazia');
    end if;

    select * into v_lead from public.leads where phone = e.telefone;
    v_pular := case
      when v_lead.nao_perturbe then 'Pediu para não receber mensagens'
      when v_lead.last_inbound_at > now() - interval '3 days' then 'Está conversando agora'
      when v_lead.stage in ('aguardando_sinal','agendado') then 'Já tem horário marcado'
      when exists (select 1 from public.campanha_envios x where x.telefone = e.telefone and x.status = 'enviado'
                    and x.enviado_em > now() - interval '7 days') then 'Recebeu outro disparo nos últimos 7 dias'
    end;
    exit when v_pular is null;
    update public.campanha_envios set status = 'ignorado', motivo = v_pular, lead_id = v_lead.id where id = e.id;
    if v_tent >= 25 then return jsonb_build_object('ok', false, 'motivo', 'muitos_ignorados'); end if;
  end loop;

  v_msg := public.lis_render_mensagem(c.mensagem, coalesce(e.nome, v_lead.name, v_lead.whatsapp_name));
  update public.campanha_envios set status = 'enviando', mensagem = v_msg where id = e.id;
  -- trava a campanha até o resultado chegar (se o n8n cair, libera em 10 min)
  update public.campanhas set status = 'enviando', proximo_envio_em = now() + interval '10 minutes' where id = c.id;

  return jsonb_build_object('ok', true, 'envio_id', e.id, 'campanha_id', c.id, 'telefone', e.telefone,
    'mensagem', v_msg, 'midia_url', c.midia_url, 'midia_tipo', c.midia_tipo,
    'digitando_ms', 2500 + floor(random() * 5500)::int);
end $function$;

-- Campanha DEZEMBRO: meio-dia (12:00–14:30) + fim da tarde (17:00–21:00), 20 em cada.
update public.campanhas set janela2_inicio = '12:00', janela2_fim = '14:30', limite_dia = 40, updated_at = now()
 where nome = 'DEZEMBRO' and status in ('agendada','enviando') and janela2_inicio is null;
