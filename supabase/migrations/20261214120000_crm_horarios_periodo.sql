-- Todos os horários livres por dia (passo de 30 min) para a equipe marcar pelo CRM.
-- Diferente de lis_horarios (feita para a Laura oferecer 2–3 opções), aqui a Lis vê a grade completa.
create or replace function public.crm_horarios_periodo(p_servicos text, p_de date, p_dias int default 14)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_dur interval; v_laser boolean; v_min timestamptz; d date; j record; t timestamptz;
        v_horas jsonb; v_dias jsonb := '[]'; v_cheio boolean;
begin
  if not public.is_equipe() then raise exception 'nao_autorizado'; end if;
  v := public.lis_validar_servicos(p_servicos);
  if not (v->>'ok')::boolean then return jsonb_build_object('ok', false, 'erro', v->>'orientacao'); end if;
  v_dur := make_interval(mins => (v->>'duracao_min')::int);
  v_laser := (v->>'laser')::boolean;
  v_min := now();
  for d in select generate_series(greatest(p_de, (now() at time zone 'America/Bahia')::date),
                                  greatest(p_de, (now() at time zone 'America/Bahia')::date) + least(greatest(p_dias, 1), 62) - 1, interval '1 day')::date loop
    v_horas := '[]';
    for j in select * from public.lis_janela_dia(d, v_laser) order by abre loop
      v_cheio := j.vagas is not null and (select count(*) from public.agendamentos a
                  where a.status in ('aguardando_sinal','confirmado') and (a.inicio at time zone 'America/Bahia')::date = d) >= j.vagas;
      continue when v_cheio;
      t := j.abre;
      while t + v_dur <= j.fecha loop
        if t >= v_min and public.lis_slot_livre(t, t + v_dur) then
          v_horas := v_horas || to_jsonb(to_char(t at time zone 'America/Bahia', 'HH24:MI'));
        end if;
        t := t + interval '30 minutes';
      end loop;
    end loop;
    v_dias := v_dias || jsonb_build_object('data', d, 'horas', v_horas,
      'aberto', exists (select 1 from public.lis_janela_dia(d, v_laser)));
  end loop;
  return jsonb_build_object('ok', true, 'duracao_min', (v->>'duracao_min')::int, 'valor', (v->>'valor')::numeric,
                            'laser', v_laser, 'descricao', v->>'descricao', 'dias', v_dias);
end $$;

revoke execute on function public.crm_horarios_periodo(text, date, int) from public, anon;
grant execute on function public.crm_horarios_periodo(text, date, int) to authenticated;
