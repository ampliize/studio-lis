-- Cuidados pós-procedimento (textos da Lis, 01/12): enviados pela Laura assim que o atendimento termina.
create table if not exists public.cuidados_pos (
  chave text primary key,
  titulo text not null,
  texto text not null,
  ativo boolean not null default true
);
alter table public.cuidados_pos enable row level security;
drop policy if exists equipe_all on public.cuidados_pos;
create policy equipe_all on public.cuidados_pos for all to authenticated using (public.is_equipe()) with check (public.is_equipe());
grant select, insert, update, delete on public.cuidados_pos to authenticated;

alter table public.servicos add column if not exists cuidados text[] not null default '{}';
alter table public.agendamentos add column if not exists cuidados_enviados_at timestamptz;

insert into public.cuidados_pos (chave, titulo, texto) values
('micro_sobrancelha', 'Micropigmentação de sobrancelhas', $t$CUIDADOS COM SUA MICROPIGMENTAÇÃO DE SOBRANCELHAS

♥ Evitar o contato com água e vapor nos próximos 5 dias;
♥ Sempre que for trocar a pomada, higienizar com algodão e água somente;
♥ Utilize pomadas cicatrizantes indicadas pelo profissional, 3x ao dia por 5 dias;
♥ Não se exponha ao sol, tome cuidado ao usar secador de cabelo e o forno de cozinha, e evite praia, piscina e sauna por 7 dias;
♥ Evite o consumo de alimentos gordurosos e remosos como: carne suína, frutos do mar (principalmente) por 7 dias;
♥ Não coce ou remova as casquinhas que irão se formar.$t$),
('cilios', 'Extensão de cílios', $t$CUIDADOS APÓS O ALONGAMENTO DE CÍLIOS

🚨 A cliente deverá seguir as recomendações e responsabilizar-se por qualquer negligência de sua parte, isentando o profissional de qualquer responsabilidade.

🚩 Não molhar os cílios no período de 24h após a aplicação;
🚩 Não utilizar vapor, sauna, chuveiro quente prolongado;
🚩 Não esfregar os cílios nem os olhos;
🚩 Cuidado ao usar toalha no rosto;
🚩 Evitar dormir com o rosto no travesseiro;
🚩 Evitar molhar em abundância os cílios artificiais;
🚩 Lavar os cabelos com o pescoço inclinado para trás, assim você evitará que caia shampoo e condicionador;
🚩 Pentear os cílios artificiais todos os dias com cuidado, sempre do meio para a ponta, para não arrancá-los; secar com papel toalha com delicadeza;
🚩 Não utilizar curvex, pois ele pode forçar os cílios colocados e arrancá-los;
🚩 Não utilizar rímel, nem mesmo incolor;
🚩 Não usar demaquilantes oleosos ou que contenham agentes lubrificantes nos cílios;
🚩 Realizar limpeza dos cílios com shampoo de bebê neutro;
🚩 Não tentar puxar (arrancar) os cílios artificiais para não retirar os naturais, ou até mesmo machucá-los (temos um removedor próprio pra isso);
🚩 Realizar manutenção de 15 em 15 dias, ou no máximo 20 dias, para manter a saúde dos fios e os olhos bem arrumados.$t$),
('micro_labios', 'Micropigmentação labial', $t$CUIDADOS PÓS MICROPIGMENTAÇÃO LABIAL

♥️ Manter a região sempre limpa; sempre higienizar os lábios após as refeições com sabonete neutro;
♥️ Evitar farelo de comida na boca;
♥️ Nas primeiras horas somente algodão e água mineral a cada 30 minutos;
♥️ Após o primeiro dia iniciar a hidratação com a pomada e após três dias hidratante labial;
♥️ Não pode pegar sol (mínimo de 20 dias);
♥️ Evitar bebidas alcoólicas por 5 dias;
♥️ Não fumar durante o período de cicatrização (caso seja fumante);
♥️ Evitar maquiagem ao redor dos lábios;
♥️ Evitar academia (por causa do suor) nos primeiros 2 dias;
♥️ Não pode beijar nos próximos 5 dias (nem selinho), para prevenir herpes;
♥️ Não pode tomar antibióticos, nem anti-inflamatório;
♥️ Evite comidas ácidas e cítricas e comidas muito pigmentadas (ex: açaí);
♥️ Evitar bebidas quentes;
♥️ Evitar alimentos apimentados;
♥️ Evitar passar a língua nos lábios, pois a saliva é muito ácida, aumenta o ressecamento e leva muita bactéria;
♥️ Evitar esticar muito a região.$t$),
('brow_lamination', 'Brow lamination', $t$CUIDADOS APÓS BROW LAMINATION

♥️ Não molhar as sobrancelhas por 24h;
♥️ Evitar maquiagem ou cremes na região no primeiro dia;
♥️ Pentear os fios diariamente na direção desejada;
♥️ Evitar sauna, piscina e sol em excesso por 48h;
♥️ Utilize produtos hidratantes específicos para manter a hidratação, saúde e o alinhamento dos fios, como os que contêm queratina, d-pantenol e óleos naturais.$t$),
('depilacao', 'Depilação com cera', $t$CUIDADOS APÓS A DEPILAÇÃO COM CERA

♥️ Evitar exposição ao sol, piscina e sauna por 48h;
♥️ Não usar roupas muito apertadas na região depilada no mesmo dia;
♥️ Evitar banho muito quente e uso de buchas nas primeiras 24h;
♥️ Não aplicar perfumes, desodorantes ou produtos com álcool na área depilada no mesmo dia;
♥️ Usar loções calmantes ou hidratantes indicadas pela profissional;
♥️ Evitar exercícios físicos intensos nas primeiras 24h (para não causar atrito e irritação).$t$)
on conflict (chave) do update set titulo = excluded.titulo, texto = excluded.texto;

-- quais cuidados cada serviço recebe
update public.servicos set cuidados = '{micro_sobrancelha}' where codigo in ('micro_sobrancelha','retoque_sobrancelha','manutencao_sobrancelha_12m','manutencao_sobrancelha_24m','manutencao_sobrancelha_24m_mais','combo_micro_duas_pessoas');
update public.servicos set cuidados = '{cilios}' where categoria = 'cilios' and codigo <> 'remocao_cilios';
update public.servicos set cuidados = '{micro_labios}' where categoria = 'labios' or codigo = 'combo_labios_duas_pessoas';
update public.servicos set cuidados = '{brow_lamination}' where codigo like 'brow_lamination%';
update public.servicos set cuidados = '{depilacao}' where categoria = 'depilacao';
update public.servicos set cuidados = '{cilios}' where codigo in ('combo_henna_cilios','combo_henna_mega');
update public.servicos set cuidados = '{brow_lamination,cilios}' where codigo in ('combo_brow_cilios','combo_brow_mega');
update public.servicos set cuidados = '{micro_sobrancelha,cilios}' where codigo in ('combo_micro_cilios','combo_micro_mega');
update public.servicos set cuidados = '{micro_sobrancelha,micro_labios}' where codigo = 'combo_micro_labios';
update public.servicos set cuidados = '{micro_sobrancelha,micro_labios,cilios}' where codigo in ('combo_micro_labios_cilios','combo_micro_labios_mega');

-- lembretes: acrescenta o envio dos cuidados logo depois do atendimento
do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.sdr_reminders_payload()'::regprocedure) into d;
  if position('cuidados_enviados_at' in d) > 0 then return; end if;
  o := d;
  d := replace(d, $q$  if coalesce(regexp_replace(coalesce(public.cfg('numeros_teste'), ''), '[^0-9,]', '', 'g'), '') <> ''$q$,
$q$  -- cuidados pós-procedimento, assim que o atendimento termina (uma mensagem por tipo de cuidado)
  select v_out || coalesce(jsonb_agg(jsonb_build_object('tipo', 'cuidados', 'ref', x.id, 'lead_id', x.lead_id, 'telefone', x.phone,
           'texto', 'Oi' || coalesce(' ' || split_part(x.nome, ' ', 1), '') || ', obrigada pela confiança! Seguem os cuidados para o resultado ficar lindo:'
                    || E'\n\n' || x.textos)), '[]')
    into v_out
    from (select a.id, a.lead_id, l.phone, coalesce(l.name, l.whatsapp_name) nome,
                 string_agg(c.texto, E'\n---\n' order by c.chave) textos
            from public.agendamentos a join public.leads l on l.id = a.lead_id
            join lateral (select distinct unnest(s.cuidados) k from public.servicos s where s.codigo = any(a.servicos)) k on true
            join public.cuidados_pos c on c.chave = k.k and c.ativo
           where a.status in ('confirmado','atendido') and a.cuidados_enviados_at is null
             and a.fim between now() - interval '18 hours' and now() - interval '10 minutes'
           group by a.id, a.lead_id, l.phone, l.name, l.whatsapp_name) x;

  if coalesce(regexp_replace(coalesce(public.cfg('numeros_teste'), ''), '[^0-9,]', '', 'g'), '') <> ''$q$);
  if d = o then raise exception 'sdr_reminders_payload: substituição falhou'; end if;
  execute d;

  select pg_get_functiondef('public.sdr_mark_reminder(uuid,text)'::regprocedure) into d;
  o := d;
  d := replace(d, $q$  elsif p_tipo = 'aniversario' then$q$,
$q$  elsif p_tipo = 'cuidados' then
    update public.agendamentos set cuidados_enviados_at = now() where id = p_ref;
    insert into public.lead_events(lead_id, type, actor) select lead_id, 'cuidados_enviados', 'ia' from public.agendamentos where id = p_ref;
  elsif p_tipo = 'aniversario' then$q$);
  if d = o then raise exception 'sdr_mark_reminder: substituição falhou'; end if;
  execute d;
end $$;

-- novas artes
insert into public.midias (chave, url, tipo, legenda, ordem, ativo)
select v.* from (values
  ('politica_agendamento','https://crm-studio-lis.vercel.app/midias/politica-agendamento.jpg','image','Política de agendamento do Studio Lis Cazais',1,true),
  ('resultados','https://crm-studio-lis.vercel.app/midias/nossos-procedimentos.jpg','image','Nossos procedimentos',1,true)
) v(chave, url, tipo, legenda, ordem, ativo)
where not exists (select 1 from public.midias m where m.url = v.url);

-- retomada: categoria sem fotos usa a arte "Nossos procedimentos"
do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.sdr_followups_payload()'::regprocedure) into d;
  o := d;
  d := replace(d, $q$and m.chave = coalesce((select case s.categoria when 'sobrancelhas' then 'tecnicas_sobrancelha' when 'combo' then 'tabela' else s.categoria end
                                            from public.servicos s where s.codigo = l.procedimento_interesse), 'tabela')$q$,
                  $q$and m.chave = coalesce((select k from (select case s.categoria when 'sobrancelhas' then 'tecnicas_sobrancelha' else s.categoria end k
                                                    from public.servicos s where s.codigo = l.procedimento_interesse) c
                                             where exists (select 1 from public.midias m3 where m3.ativo and m3.tipo = 'image' and m3.chave = c.k)), 'resultados')$q$);
  if d = o then raise exception 'sdr_followups_payload: substituição falhou'; end if;
  execute d;
end $$;

-- reparo tecidual e pacote remoção + reparo (Lis, 01/12)
update public.servicos set preco = 100, preco_texto = null, agendavel = true, so_laser_day = false, duracao_min = 30,
       nome = 'Reparo tecidual (sessão avulsa, mínimo 15 dias antes ou depois do laser)',
       descricao = 'Na remoção de micro, se a cliente quiser fechar junto com o laser, use o pacote [laser_remocao_reparo] (R$ 250,00). Em tatuagem o valor do reparo depende do tamanho: a Lis passa. Valor negociável: se a cliente pedir condição, passe para a Lis.'
 where codigo = 'reparo_tecidual';
insert into public.servicos (codigo, categoria, nome, preco, duracao_min, agendavel, so_laser_day, requer_avaliacao, descricao, ordem, ativo, cuidados)
values ('laser_remocao_reparo', 'laser', 'Pacote remoção de micropigmentação a laser + reparo tecidual', 250, 30, true, true, false,
        'Agende aqui a sessão de laser (no Laser Day). O reparo tecidual já está incluso e é feito 15 dias depois: a Lis combina a data no dia do laser. Indicado para sobrancelha com muita carga de pigmento.',
        60, true, '{}')
on conflict (codigo) do update set preco = excluded.preco, descricao = excluded.descricao, nome = excluded.nome, ativo = true;
update public.servicos set descricao = 'Não dá para determinar a quantidade de sessões antes de iniciar o tratamento. Reparo tecidual avulso: R$ 100,00, 15 dias depois. Fechando junto com o laser: pacote [laser_remocao_reparo] por R$ 250,00.'
 where codigo = 'laser_remocao_micro';
update public.servicos set preco_texto = 'depende do tamanho — a Lis avalia por foto (sessão a partir de R$ 167,00; reparo conforme o tamanho)' where codigo = 'laser_remocao_tatuagem';

-- ao pré-reservar, a Laura também envia a arte da política de agendamento
do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.lis_agendar(uuid,text,text)'::regprocedure) into d;
  if position('politica_agendamento' in d) > 0 then return; end if;
  o := d;
  d := replace(d, $q$e peça o comprovante aqui. '$q$, $q$e peça o comprovante aqui. Envie também a arte da política (enviar_fotos com a chave politica_agendamento). '$q$);
  if d = o then raise exception 'lis_agendar: substituição falhou'; end if;
  execute d;
end $$;
