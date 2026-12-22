-- Retorno da Lis (22/12): a cliente das 10h desmarcou e outra cliente pediu horário
-- de manhã. A agenda do sistema não sabe de desistências (a Lis usa a Minha Agenda) e
-- exige 2h de antecedência, então a Laura disse que estava ocupado e a venda se perdeu.
-- Agora: pedido para hoje sem horário livre no sistema -> a Laura passa para a Lis
-- (motivo encaixe) em vez de dizer que não tem.
CREATE OR REPLACE FUNCTION public.lis_horarios(p_lead_id uuid, p_servicos text, p_data text DEFAULT NULL::text, p_turno text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v jsonb; v_dur interval; v_laser boolean; v_ini date; v_fim date; v_dia date; j record; t timestamptz;
  v_min timestamptz; v_max int := coalesce(nullif(public.cfg('max_opcoes_horario'), '')::int, 3);
  v_opcoes jsonb := '[]'; v_qtd int := 0; v_no_dia int; v_ult timestamptz; v_turno text := lower(coalesce(p_turno, ''));
  v_prox_laser date; v_lim int; v_gap interval; v_desde date;
  v_hoje date := (now() at time zone 'America/Bahia')::date;
begin
  perform public.lis_exigir_n8n();
  -- ">AAAA-MM-DD" = busca a partir dessa data (ex.: semana que vem)
  if left(coalesce(p_data, ''), 1) = '>' then
    begin v_desde := substr(p_data, 2)::date; exception when others then v_desde := null; end;
    p_data := null;
  end if;
  v := public.lis_validar_servicos(p_servicos);
  if not (v->>'ok')::boolean then return v; end if;
  v_dur := make_interval(mins => (v->>'duracao_min')::int);
  v_laser := (v->>'laser')::boolean;
  v_min := now() + make_interval(hours => coalesce(nullif(public.cfg('antecedencia_min_horas'), '')::int, 2));
  v_min := date_trunc('hour', v_min) + make_interval(mins => case when extract(minute from v_min) = 0 then 0 when extract(minute from v_min) <= 30 then 30 else 60 end);

  if nullif(p_data, '') is not null then
    begin v_ini := p_data::date; exception when others then
      return jsonb_build_object('ok', false, 'orientacao', 'Data inválida. Use AAAA-MM-DD.'); end;
    v_fim := v_ini;
  else
    v_ini := greatest(coalesce(v_desde, v_hoje), v_hoje);
    v_fim := v_ini + coalesce(nullif(public.cfg('janela_agenda_dias'), '')::int, 21);
    if v_laser then v_fim := v_ini + 60; end if;
  end if;

  v_lim := case when nullif(p_data, '') is not null then v_max + 1 else v_max end;
  v_gap := case when nullif(p_data, '') is not null then interval '60 minutes' else interval '3 hours' end;
  v_dia := v_ini;
  while v_dia <= v_fim and v_qtd < v_lim loop
    for j in select * from public.lis_janela_dia(v_dia, v_laser) loop
      if j.vagas is not null and (select count(*) from public.agendamentos a
            where a.status in ('aguardando_sinal','confirmado') and (a.inicio at time zone 'America/Bahia')::date = v_dia) >= j.vagas then
        continue;
      end if;
      v_no_dia := 0; v_ult := null;
      t := greatest(j.abre, v_min);
      -- depois do almoço a Lis prefere voltar às 15h: na busca geral começa às 15h; com data escolhida, 14h também aparece
      if nullif(p_data, '') is null and extract(hour from j.abre at time zone 'America/Bahia') = 14 then
        t := greatest(j.abre + interval '1 hour', v_min);
      end if;
      while t + v_dur <= j.fecha and v_qtd < v_lim loop
        if (v_turno in ('manha','manhã') and extract(hour from t at time zone 'America/Bahia') >= 12)
           or (v_turno = 'tarde' and extract(hour from t at time zone 'America/Bahia') < 12) then
          t := t + interval '30 minutes'; continue;
        end if;
        if public.lis_slot_livre(t, t + v_dur)
           and (v_ult is null or t >= v_ult + v_gap) then
          v_opcoes := v_opcoes || jsonb_build_object('inicio', to_char(t at time zone 'America/Bahia', 'YYYY-MM-DD"T"HH24:MI:00-03:00'),
                                                     'legivel', public.lis_legivel(t));
          v_qtd := v_qtd + 1; v_no_dia := v_no_dia + 1; v_ult := t;
          exit when (p_data is null or p_data = '') and v_no_dia >= 2;
        end if;
        t := t + interval '30 minutes';
      end loop;
    end loop;
    v_dia := v_dia + 1;
  end loop;

  if v_qtd = 0 then
    if v_laser then
      select min(data) into v_prox_laser from public.laser_days where data >= v_hoje;
      return jsonb_build_object('ok', false, 'opcoes', '[]'::jsonb, 'orientacao',
        case when v_prox_laser is null then
          'Ainda não há data definida para o próximo Laser Day. Diga que a Lis faz o Laser Day uma vez por mês, que você vai deixar o nome dela na lista e avisar assim que a data abrir. Chame atualizar_cliente com stage lista_laser_day.'
        else 'O Laser Day de ' || to_char(v_prox_laser, 'DD/MM') || ' está sem vagas. Ofereça deixar o nome na lista para o próximo (atualizar_cliente com stage lista_laser_day).' end);
    end if;
    if v_ini = v_hoje and nullif(p_data, '') is not null then
      return jsonb_build_object('ok', false, 'opcoes', '[]'::jsonb, 'orientacao',
        'A agenda do sistema não mostra horário livre hoje, mas a Lis pode ter desistência ou conseguir encaixar. NÃO diga que não tem horário e não ofereça outro dia. Diga que vai ver com a Lis se ela consegue te encaixar hoje e chame transferir_para_lis (motivo encaixe), com o serviço e o horário que a cliente consegue no resumo.');
    end if;
    return jsonb_build_object('ok', false, 'opcoes', '[]'::jsonb, 'orientacao',
      case when p_data is not null and p_data <> '' then 'Não há horário livre nesse dia' || case when v_turno <> '' then ' nesse turno' else '' end || '. Ofereça buscar outro dia (chame buscar_horarios sem data).'
      else 'Não há horários livres nas próximas semanas. Chame transferir_para_lis (motivo agenda_cheia).' end);
  end if;
  return jsonb_build_object('ok', true, 'servicos', v->>'descricao', 'duracao_min', (v->>'duracao_min')::int,
                            'valor_total', public.lis_brl((v->>'valor')::numeric), 'opcoes', v_opcoes,
                            'orientacao', 'Ofereça estas opções usando o campo legivel. Para agendar, passe o campo inicio exatamente como está.'
                              || case when v_ini = v_hoje and nullif(p_data, '') is not null then
                                   ' Se a cliente quiser hoje um horário que não está nesta lista (mais cedo, ou um horário que ela acha que vagou), não diga que está ocupado: diga que vai ver com a Lis e chame transferir_para_lis (motivo encaixe).' else '' end);
end $function$;

-- Prompt: horário específico que não apareceu livre e a cliente não aceita as opções -> encaixe.
update public.config_bot set valor = replace(valor, 'Só ofereça outro dia se a cliente pedir.', 'Só ofereça outro dia se a cliente pedir. Em qualquer dia, se a cliente quiser um horário específico que não apareceu como livre e não aceitar as opções que você ofereceu, não insista: diga que vai ver com a Lis se ela consegue encaixar e passe para a Lis (motivo encaixe). A agenda do sistema pode não saber de uma desistência.'), updated_at = now()
 where chave = 'prompt_regras' and position('pode não saber de uma desistência' in valor) = 0;
