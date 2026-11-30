-- Respostas do questionário de atendimento da Lis (30/11): horários com almoço, datas de fim de ano,
-- durações reais, combos promocionais, cursos, taxa de agendamento, retornos, follow-up semanal e aniversário.

-- ================================================================ horários com pausa de almoço
alter table public.horarios_atendimento add column if not exists pausa_inicio time;
alter table public.horarios_atendimento add column if not exists pausa_fim time;

-- 0 dom, 1 seg ... 6 sáb
insert into public.horarios_atendimento (dia_semana, aberto, inicio, fim, pausa_inicio, pausa_fim) values
  (0, true,  '09:00', '13:00', null,    null),
  (1, false, '08:30', '18:30', null,    null),
  (2, true,  '08:30', '18:30', '11:30', '14:00'),
  (3, true,  '08:30', '18:30', '11:30', '14:00'),
  (4, true,  '08:30', '18:30', '11:30', '14:00'),
  (5, true,  '08:30', '20:00', '11:30', '14:00'),
  (6, true,  '08:30', '20:00', '12:00', '13:00')
on conflict (dia_semana) do update set aberto = excluded.aberto, inicio = excluded.inicio, fim = excluded.fim,
  pausa_inicio = excluded.pausa_inicio, pausa_fim = excluded.pausa_fim;

create or replace function public.lis_janela_dia(p_dia date, p_laser boolean)
returns table (abre timestamptz, fecha timestamptz, vagas int)
language sql stable security definer set search_path = '' as $$
  select (p_dia + ld.inicio) at time zone 'America/Bahia', (p_dia + ld.fim) at time zone 'America/Bahia', ld.vagas
    from public.laser_days ld where p_laser and ld.data = p_dia
  union all
  -- manhã (ou o dia todo, se não tem almoço)
  select (p_dia + h.inicio) at time zone 'America/Bahia', (p_dia + coalesce(h.pausa_inicio, h.fim)) at time zone 'America/Bahia', null::int
    from public.horarios_atendimento h
   where not p_laser and h.aberto and h.dia_semana = extract(dow from p_dia)::int
     and not exists (select 1 from public.laser_days ld where ld.data = p_dia)
  union all
  -- depois do almoço
  select (p_dia + h.pausa_fim) at time zone 'America/Bahia', (p_dia + h.fim) at time zone 'America/Bahia', null::int
    from public.horarios_atendimento h
   where not p_laser and h.aberto and h.dia_semana = extract(dow from p_dia)::int
     and h.pausa_inicio is not null and h.pausa_fim is not null
     and not exists (select 1 from public.laser_days ld where ld.data = p_dia)
$$;

-- ================================================================ fim de ano e Laser Day
insert into public.bloqueios (inicio, fim, motivo)
select v.i::timestamp at time zone 'America/Bahia', v.f::timestamp at time zone 'America/Bahia', v.m
  from (values ('2026-12-24 13:00', '2026-12-25 00:00', 'Véspera de Natal: atendimento até 13h'),
               ('2026-12-25 00:00', '2026-12-26 00:00', 'Natal: fechado'),
               ('2026-12-31 16:00', '2027-01-01 00:00', 'Réveillon: atendimento até 16h'),
               ('2027-01-01 00:00', '2027-01-08 00:00', 'Recesso: volta dia 08/01')) v(i, f, m)
 where not exists (select 1 from public.bloqueios b where b.motivo = v.m);

insert into public.laser_days (data, inicio, fim, vagas, obs)
select '2027-01-16', '08:30', '18:00', 12, 'Laser Day de janeiro'
 where not exists (select 1 from public.laser_days where data = '2027-01-16');

-- ================================================================ catálogo: durações, textos de preço e retornos
update public.servicos set duracao_min = v.d from (values
  ('micro_sobrancelha', 180), ('retoque_sobrancelha', 75), ('manutencao_sobrancelha_12m', 75), ('manutencao_sobrancelha_24m', 75),
  ('manutencao_sobrancelha_24m_mais', 75), ('design_personalizado', 30), ('design_henna', 45), ('brow_lamination', 75),
  ('brow_lamination_tintura', 90), ('cilios_volume_brasileiro', 120), ('cilios_volume_egipcio', 120), ('cilios_fox_eyes', 120),
  ('cilios_mega_volume', 150), ('cilios_mega_fox', 150), ('manutencao_cilios', 90), ('remocao_cilios', 30),
  ('micro_labios', 120), ('retoque_labios', 75), ('manutencao_labios_1a', 75), ('manutencao_labios_3a', 75), ('manutencao_labios_3a_mais', 75),
  ('depil_buco', 15), ('depil_axilas', 15), ('depil_meia_perna', 30), ('depil_perna_total', 30), ('depil_decote_simples', 30), ('depil_decote_total', 30),
  ('laser_remocao_micro', 30), ('laser_clareamento_1', 60), ('laser_clareamento_2', 90), ('laser_clareamento_3', 120), ('laser_clareamento_4', 120)
) v(c, d) where codigo = v.c;

update public.servicos set preco_texto = 'R$ 370,00 no Pix ou dinheiro, ou R$ 410,00 no cartão em até 6x sem juros. Retoque não incluso e não obrigatório: só depois de 30 dias se define se precisa (R$ 197,00 até 60 dias)',
       durabilidade = '8 meses a 1 ano' where codigo = 'micro_sobrancelha';
update public.servicos set durabilidade = '1 a 2 anos' where codigo = 'micro_labios';
update public.servicos set durabilidade = '3 a 7 dias na pele' where codigo = 'design_henna';
update public.servicos set durabilidade = '15 a 20 dias' where codigo like 'brow_lamination%';
update public.servicos set durabilidade = '25 a 30 dias (manutenção até 20 dias)' where codigo like 'cilios_%';
update public.servicos set nome = 'Remoção de cílios (R$ 20,00 se for fazer a extensão com a Lis; cliente da Lis não paga)' where codigo = 'remocao_cilios';

-- lembretes de retorno combinados com a Lis
update public.servicos set retorno_dias = 12, retorno_servico = 'manutencao_cilios' where categoria = 'cilios' and codigo <> 'remocao_cilios';
update public.servicos set retorno_dias = 28, retorno_servico = 'retoque_sobrancelha' where codigo = 'micro_sobrancelha';
update public.servicos set retorno_dias = 28, retorno_servico = 'retoque_labios' where codigo = 'micro_labios';
update public.servicos set retorno_dias = 300, retorno_servico = 'manutencao_sobrancelha_12m' where codigo in ('retoque_sobrancelha','manutencao_sobrancelha_12m','manutencao_sobrancelha_24m','manutencao_sobrancelha_24m_mais');
update public.servicos set retorno_dias = 300, retorno_servico = 'manutencao_labios_1a' where codigo in ('retoque_labios','manutencao_labios_1a','manutencao_labios_3a','manutencao_labios_3a_mais');
update public.servicos set retorno_dias = 25, retorno_servico = codigo where codigo in ('design_personalizado','design_henna') or categoria = 'depilacao';
update public.servicos set retorno_dias = 25, retorno_servico = codigo where codigo like 'brow_lamination%';

-- combos promocionais (valores Pix/dinheiro, tudo no mesmo dia)
insert into public.servicos (codigo, categoria, nome, preco, preco_texto, duracao_min, agendavel, so_laser_day, requer_avaliacao, descricao, retorno_dias, retorno_servico, ordem, ativo) values
  ('combo_henna_cilios',        'combo', 'Combo Design com Henna + Extensão de Cílios (Brasileiro ou Egípcio)', 220, null, 180, true, false, false, 'Taxa de agendamento de combo: R$ 50,00', 12, 'manutencao_cilios', 70, true),
  ('combo_henna_mega',          'combo', 'Combo Design com Henna + Mega Volume ou Fox Eyes', 260, null, 210, true, false, false, 'Taxa de agendamento de combo: R$ 50,00', 12, 'manutencao_cilios', 71, true),
  ('combo_brow_cilios',         'combo', 'Combo Brow Lamination + Extensão de Cílios (Brasileiro ou Egípcio)', 270, null, 210, true, false, false, 'Taxa de agendamento de combo: R$ 50,00', 12, 'manutencao_cilios', 72, true),
  ('combo_brow_mega',           'combo', 'Combo Brow Lamination + Mega Volume ou Fox Eyes', 310, null, 240, true, false, false, 'Taxa de agendamento de combo: R$ 50,00', 12, 'manutencao_cilios', 73, true),
  ('combo_micro_cilios',        'combo', 'Combo Micropigmentação de Sobrancelhas + Extensão de Cílios (Brasileiro ou Egípcio)', 490, null, 300, true, false, false, 'Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_sobrancelha', 74, true),
  ('combo_micro_mega',          'combo', 'Combo Micropigmentação de Sobrancelhas + Mega Volume ou Fox Eyes', 530, null, 330, true, false, false, 'Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_sobrancelha', 75, true),
  ('combo_micro_labios',        'combo', 'Combo Micropigmentação de Sobrancelhas + Lábios', 720, null, 300, true, false, true, 'Lábios: a Lis avalia a foto antes. Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_sobrancelha', 76, true),
  ('combo_micro_labios_cilios', 'combo', 'Combo Sobrancelhas + Lábios + Extensão de Cílios', 850, null, 420, true, false, true, 'Lábios: a Lis avalia a foto antes. Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_sobrancelha', 77, true),
  ('combo_micro_labios_mega',   'combo', 'Combo Sobrancelhas + Lábios + Mega Volume ou Fox Eyes', 890, null, 450, true, false, true, 'Lábios: a Lis avalia a foto antes. Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_sobrancelha', 78, true),
  ('combo_micro_duas_pessoas',  'combo', 'Condição especial: Micropigmentação de Sobrancelhas para duas pessoas', 700, 'R$ 350,00 cada pessoa (R$ 700,00 as duas)', 360, true, false, false, 'As duas no mesmo dia, uma depois da outra. Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_sobrancelha', 79, true),
  ('combo_labios_duas_pessoas', 'combo', 'Condição especial: Micropigmentação de Lábios para duas pessoas', 700, 'R$ 350,00 cada pessoa (R$ 700,00 as duas)', 240, true, false, true, 'Lábios: a Lis avalia a foto de cada uma antes. Taxa de agendamento de combo: R$ 50,00', 28, 'retoque_labios', 80, true)
on conflict (codigo) do update set nome = excluded.nome, preco = excluded.preco, preco_texto = excluded.preco_texto, duracao_min = excluded.duracao_min,
  agendavel = excluded.agendavel, requer_avaliacao = excluded.requer_avaliacao, descricao = excluded.descricao,
  retorno_dias = excluded.retorno_dias, retorno_servico = excluded.retorno_servico, ordem = excluded.ordem, ativo = true;

-- cursos (a Lis fecha turma e data)
update public.servicos set ativo = false where codigo = 'cursos';
insert into public.servicos (codigo, categoria, nome, preco, preco_texto, duracao_min, agendavel, so_laser_day, requer_avaliacao, descricao, ordem, ativo) values
  ('curso_micro_1_tecnica', 'cursos', 'Curso de Micropigmentação de Sobrancelhas — 1 técnica (Shadow ou Microblading)', 1470, null, 60, false, false, false, 'Material didático, certificado, máximo 2 alunas por turma, suporte pós-curso. Até 12x no cartão com acréscimo', 90, true),
  ('curso_micro_3x1',       'cursos', 'Curso de Micropigmentação de Sobrancelhas — Combo 3x1 (Shadow, Shading Line e Microblading)', 2500, null, 60, false, false, false, 'Material didático, certificado, máximo 2 alunas por turma, suporte pós-curso. Até 12x no cartão com acréscimo', 91, true),
  ('curso_design',          'cursos', 'Curso de Design de Sobrancelhas 2x1 (henna + Brow Lamination)', 897, null, 60, false, false, false, 'Material didático, certificado, máximo 2 alunas por turma, suporte pós-curso. Até 12x no cartão com acréscimo', 92, true),
  ('curso_cilios',          'cursos', 'Curso de Extensão de Cílios (do clássico ao volume)', 897, null, 60, false, false, false, 'Material didático, certificado, máximo 2 alunas por turma, suporte pós-curso. Até 12x no cartão com acréscimo', 93, true)
on conflict (codigo) do update set nome = excluded.nome, preco = excluded.preco, descricao = excluded.descricao, ordem = excluded.ordem, ativo = true, agendavel = false;

-- ================================================================ configurações
insert into public.config_bot (chave, valor) values
  ('endereco', 'Avenida Afrânio Peixoto, nº 3512, Jardim Lobato, Salvador-BA, CEP 40490-000. Fica atrás do ponto de ônibus sentido Calçada, no 1º andar, no mesmo prédio do Salão KatyHair'),
  ('instagram', 'https://instagram.com/studioliscazais'),
  ('pix_chave', '71996230454'),
  ('exigir_sinal', 'true'),
  ('sinal_valor', '30'),
  ('sinal_valor_combo', '50'),
  ('tolerancia_atraso_min', '15')
on conflict (chave) do update set valor = excluded.valor;

-- ================================================================ agendar: taxa R$ 30 (individual) ou R$ 50 (combo/mais de um serviço)
do $$
declare d text;
begin
  select pg_get_functiondef('public.lis_agendar(uuid,text,text)'::regprocedure) into d;
  d := replace(d, $q$v_sinal numeric := nullif(public.cfg('sinal_valor'), '')::numeric;$q$,
                  $q$v_sinal numeric;$q$);
  d := replace(d, $q$  v_fim := v_ini + make_interval(mins => (v->>'duracao_min')::int);$q$,
                  $q$  v_fim := v_ini + make_interval(mins => (v->>'duracao_min')::int);
  v_sinal := case when jsonb_array_length(v->'codigos') > 1 or exists (select 1 from public.servicos s where s.codigo = any(array(select jsonb_array_elements_text(v->'codigos'))) and s.categoria = 'combo')
                  then coalesce(nullif(public.cfg('sinal_valor_combo'), '')::numeric, 50)
                  else coalesce(nullif(public.cfg('sinal_valor'), '')::numeric, 30) end;$q$);
  d := replace(d, $q$'Pré-reserva feita. Explique que neste período o horário só fica garantido com o sinal de ' || coalesce(public.lis_brl(v_sinal), '(valor do sinal)')
        || ' via Pix (chave: ' || coalesce(nullif(public.cfg('pix_chave'), ''), 'a Lis envia a chave') || '), que o restante é pago no dia, '
        || 'e peça para enviar o comprovante aqui. Política: desistência ou remarcação em até 7 dias após o agendamento tem reembolso; '
        || 'aviso na véspera ou falta não tem reembolso.'$q$,
                  $q$'Pré-reserva feita (o horário ainda NÃO está garantido). Explique que o agendamento só é confirmado com a taxa de agendamento de ' || public.lis_brl(v_sinal)
        || ' no Pix (chave ' || coalesce(nullif(public.cfg('pix_chave'), ''), 'a Lis envia a chave') || '), que é descontada do valor do procedimento, e peça o comprovante aqui. '
        || 'Política: cancelamento em até 7 dias depois do dia em que agendou tem reembolso da taxa; depois disso não há devolução. '
        || 'Tolerância de atraso de ' || coalesce(public.cfg('tolerancia_atraso_min'), '15') || ' minutos; passou disso não garantimos o atendimento e um novo agendamento exige nova taxa.'$q$);
  execute d;
end $$;

-- ================================================================ follow-up: dia seguinte e depois 1x por semana, sempre com foto
create or replace function public.sdr_followups_payload() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_local timestamp := now() at time zone 'America/Bahia';
begin
  perform public.lis_exigir_n8n();
  if extract(dow from v_local) in (0, 1) or extract(hour from v_local) < 9 or extract(hour from v_local) >= 19
     or coalesce(public.cfg('ia_ativa'), 'true') <> 'true' then return '[]'; end if;
  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object(
      'lead_id', l.id, 'telefone', l.phone, 'nome', coalesce(l.name, l.whatsapp_name), 'tentativa', l.followup_count + 1,
      'procedimento', (select nome from public.servicos where codigo = l.procedimento_interesse),
      'foto', (select jsonb_build_object('url', m.url, 'tipo', m.tipo) from public.midias m
                where m.ativo and m.tipo = 'image'
                  and m.chave = coalesce((select case s.categoria when 'sobrancelhas' then 'tecnicas_sobrancelha' when 'combo' then 'tabela' else s.categoria end
                                            from public.servicos s where s.codigo = l.procedimento_interesse), 'tabela')
                order by m.ordem
                offset (l.followup_count % greatest(1, (select count(*) from public.midias m2 where m2.ativo and m2.tipo = 'image' and m2.chave = m.chave)::int))
                limit 1),
      'historico', (select string_agg(case h.sender when 'lead' then 'Cliente' when 'ia' then 'Laura' else 'Lis' end || ': ' || coalesce(h.content, ''), E'\n' order by h.created_at)
                      from (select * from public.messages where lead_id = l.id order by created_at desc limit 12) h)) x
      from public.leads l
     where not l.ai_paused and l.stage in ('em_atendimento','interessada')
       and l.last_outbound_at is not null and l.last_outbound_at > coalesce(l.last_inbound_at, '-infinity')
       and l.followup_count < 26  -- 1x por semana por até ~6 meses
       and (select sender from public.messages where lead_id = l.id order by created_at desc limit 1) = 'ia'
       and now() >= l.last_outbound_at + case l.followup_count when 0 then interval '20 hours' else interval '7 days' end
       and (coalesce(nullif(regexp_replace(coalesce(public.cfg('numeros_teste'), ''), '[^0-9,]', '', 'g'), ''), '') = ''
            or l.phone = any(string_to_array(regexp_replace(public.cfg('numeros_teste'), '[^0-9,]', '', 'g'), ',')))
     limit 20) s), '[]');
end $$;

create or replace function public.sdr_mark_followup(p_lead_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lis_exigir_n8n();
  update public.leads set followup_count = followup_count + 1 where id = p_lead_id;
  insert into public.lead_events(lead_id, type, actor, data)
  select id, 'followup', 'ia', jsonb_build_object('n', followup_count) from public.leads where id = p_lead_id;
  update public.leads set stage = 'perdido', lost_reason = coalesce(lost_reason, 'sem_resposta') where id = p_lead_id and followup_count >= 26;
end $$;

-- ================================================================ textos dos lembretes no tom da Lis
do $$
declare d text;
begin
  select pg_get_functiondef('public.sdr_reminders_payload()'::regprocedure) into d;
  d := replace(d, $q$'Oi' || coalesce(', ' || split_part(coalesce(l.name, l.whatsapp_name), ' ', 1), '') || '! Passando para lembrar do seu horário '$q$,
                  $q$'Oi amore' || coalesce(', ' || split_part(coalesce(l.name, l.whatsapp_name), ' ', 1), '') || '! Passando para lembrar do seu horário '$q$);
  d := replace(d, $q$'Oi' || coalesce(', ' || split_part(x.nome, ' ', 1), '') || ', tudo bem? Aqui é a Laura, do Studio Lis Cazais 😊 '$q$,
                  $q$'Oi amore' || coalesce(', ' || split_part(x.nome, ' ', 1), '') || ', tudo bem? Aqui é a Laura, assistente da Lis. '$q$);
  d := replace(d, $q$'Feliz aniversário' || coalesce(', ' || split_part(l.name, ' ', 1), '') || '! 🎉 Toda a equipe do Studio Lis Cazais deseja um ano lindo, cheio de saúde e motivos para sorrir. Um beijo da Lis!'$q$,
                  $q$'Feliz aniversário' || coalesce(', ' || split_part(l.name, ' ', 1), '') || '! 🎉 A Lis e toda a equipe do Studio Lis Cazais desejam um ano lindo, cheio de saúde e motivos para sorrir. E no mês do seu aniversário você tem 10% de desconto no Pix ou dinheiro (ou 5% no cartão) em qualquer procedimento. É só me chamar para agendar!'$q$);
  execute d;
end $$;

-- ================================================================ catálogo mostra o texto de preço (cartão etc.) junto do valor
create or replace function public.lis_catalogo_texto() returns text
language sql stable security definer set search_path = '' as $$
  select string_agg(
    '- [' || s.codigo || '] ' || s.nome || ': '
    || case when s.preco is not null and s.preco_texto is not null then public.lis_brl(s.preco) || ' (' || s.preco_texto || ')'
            else coalesce(public.lis_brl(s.preco), s.preco_texto, 'consultar') end
    || ' | ' || s.duracao_min || ' min'
    || case when s.durabilidade is not null then ' | dura ' || s.durabilidade else '' end
    || case when s.so_laser_day then ' | só no Laser Day' else '' end
    || case when not s.agendavel then ' | NÃO agende: transfira' else '' end
    || case when s.descricao is not null then E'\n    ' || s.descricao else '' end,
    E'\n' order by s.ordem)
  from public.servicos s where s.ativo
$$;

-- ================================================================ mídias (arquivos em crm/public/midias, servidos pela Vercel)
update public.servicos set preco_texto = 'R$ 350,00 cada pessoa' where codigo in ('combo_micro_duas_pessoas','combo_labios_duas_pessoas');
insert into public.midias (chave, url, tipo, legenda, ordem, ativo)
select v.* from (values
  ('tecnicas_sobrancelha','https://crm-studio-lis.vercel.app/midias/tecnica-microblading.jpg','image','Microblading (fio a fio)',1,true),
  ('tecnicas_sobrancelha','https://crm-studio-lis.vercel.app/midias/tecnica-shading-line.jpg','image','Shading Line',2,true),
  ('tecnicas_sobrancelha','https://crm-studio-lis.vercel.app/midias/tecnica-shadow.jpg','image','Shadow',3,true),
  ('tabela','https://crm-studio-lis.vercel.app/midias/tabela-servicos-combos.jpg','image','Tabela de serviços e combos promocionais do Studio Lis Cazais',1,true),
  ('manutencao_micro','https://crm-studio-lis.vercel.app/midias/manutencao-micro.jpg','image','Manutenção de micropigmentação',1,true),
  ('cursos','https://crm-studio-lis.vercel.app/midias/cursos.jpg','image','Cursos e especialização Lis Cazais Estetic & Academy',1,true),
  ('como_chegar','https://crm-studio-lis.vercel.app/midias/como-chegar.mp4','video','Como chegar no Studio Lis Cazais',1,true)
) v(chave, url, tipo, legenda, ordem, ativo)
where not exists (select 1 from public.midias m where m.url = v.url);

-- ================================================================ depois do almoço a Lis prefere voltar às 15h
do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.lis_horarios(uuid,text,text,text)'::regprocedure) into d;
  if position('prefere voltar às 15h' in d) > 0 then return; end if;
  o := d;
  d := replace(d, $q$      t := greatest(j.abre, v_min);$q$,
                  $q$      t := greatest(j.abre, v_min);
      -- depois do almoço a Lis prefere voltar às 15h: na busca geral começa às 15h; com data escolhida, 14h também aparece
      if nullif(p_data, '') is null and extract(hour from j.abre at time zone 'America/Bahia') = 14 then
        t := greatest(j.abre + interval '1 hour', v_min);
      end if;$q$);
  if d = o then raise exception 'lis_horarios: substituição falhou'; end if;
  execute d;
end $$;
