-- 02-03/12: regras da Laura no banco, agenda "a partir de" e janela de horários com data.
-- O texto das regras é o trecho de agente/prompt-laura.md a partir de "ORDEM DE PRIORIDADE".
-- Para atualizar: update public.config_bot set valor = <texto> where chave = 'prompt_regras';
insert into public.config_bot (chave, valor) values ('prompt_regras', '') on conflict (chave) do nothing;

do $$
declare d text; o text;
begin
  -- sdr_batch devolve as regras para o agente
  select pg_get_functiondef('public.sdr_batch(uuid,uuid)'::regprocedure) into d;
  if position('prompt_regras' in d) = 0 then
    o := d;
    d := replace(d, $q$'fotos_disponiveis', (select$q$, $q$'regras', coalesce(public.cfg('prompt_regras'), ''), 'fotos_disponiveis', (select$q$);
    if d = o then raise exception 'sdr_batch: substituição falhou'; end if;
    execute d;
  end if;

  -- lis_horarios: ">AAAA-MM-DD" busca a partir da data; com dia escolhido, opções a cada 1h
  select pg_get_functiondef('public.lis_horarios(uuid,text,text,text)'::regprocedure) into d;
  if position('v_desde' in d) = 0 then
    o := d;
    d := replace(d, $q$v_prox_laser date; v_lim int; v_gap interval;$q$, $q$v_prox_laser date; v_lim int; v_gap interval; v_desde date;$q$);
    d := replace(d, $q$  perform public.lis_exigir_n8n();
  v := public.lis_validar_servicos(p_servicos);$q$, $q$  perform public.lis_exigir_n8n();
  -- ">AAAA-MM-DD" = busca a partir dessa data (ex.: semana que vem)
  if left(coalesce(p_data, ''), 1) = '>' then
    begin v_desde := substr(p_data, 2)::date; exception when others then v_desde := null; end;
    p_data := null;
  end if;
  v := public.lis_validar_servicos(p_servicos);$q$);
    d := replace(d, $q$    v_ini := (now() at time zone 'America/Bahia')::date;$q$, $q$    v_ini := greatest(coalesce(v_desde, (now() at time zone 'America/Bahia')::date), (now() at time zone 'America/Bahia')::date);$q$);
    d := replace(d, $q$then interval '90 minutes' else interval '3 hours' end;$q$, $q$then interval '60 minutes' else interval '3 hours' end;$q$);
    if d = o then raise exception 'lis_horarios: substituição falhou'; end if;
    execute d;
  end if;
end $$;
