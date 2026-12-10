-- 05/12: Laser Day de dezembro com mensagem editável, treinamento da Laura pelo CRM.

-- Laser Day 11 e 12/12 (no Laser Day a agenda normal fica fechada: só laser)
insert into public.laser_days (data, inicio, fim, vagas, obs)
select d::date, '08:30', '18:00', 12, 'Último Laser Day do ano'
  from (values ('2026-12-11'), ('2026-12-12')) v(d)
 where not exists (select 1 from public.laser_days l where l.data = v.d::date);

insert into public.config_bot (chave, valor, descricao) values
  ('laser_day_mensagem', 'Nosso último Laser Day desse ano será 11 e 12 de Dezembro🥰 Preparamos ofertas especiais para esse dia!',
   'Mensagem que a Laura usa ao falar do próximo Laser Day (as datas e vagas ficam em Agenda → Laser Days)')
on conflict (chave) do update set descricao = excluded.descricao;
update public.config_bot set descricao = 'Regras base da Laura (editadas pela equipe técnica)' where chave = 'prompt_regras';
update public.config_bot set descricao = 'Taxa de agendamento para combos (R$)' where chave = 'sinal_valor_combo' and descricao is null;

-- Treinamento: a Lis ensina a Laura pelo CRM (regras e exemplos de resposta)
create table if not exists public.treinamento_laura (
  id uuid primary key default gen_random_uuid(),
  quando text not null,          -- situação: "Cliente pergunta se faz depilação a laser"
  resposta text not null,        -- o que fazer/dizer
  ativo boolean not null default true,
  criado_por text,
  created_at timestamptz not null default now()
);
alter table public.treinamento_laura enable row level security;
drop policy if exists equipe_all on public.treinamento_laura;
create policy equipe_all on public.treinamento_laura for all to authenticated using (public.is_equipe()) with check (public.is_equipe());
grant select, insert, update, delete on public.treinamento_laura to authenticated;

insert into public.treinamento_laura (quando, resposta, criado_por)
select v.q, v.r, 'Lis (testes 05/12)' from (values
  ('Cliente pergunta se faz depilação a laser',
   'Diga que a Lis não trabalha com depilação a laser, mas faz depilação com cera, e pergunte qual área ela quer fazer.'),
  ('Cliente pergunta se a micropigmentação de sobrancelha muda de preço conforme a técnica',
   'Não muda: a micro de sobrancelhas tem o mesmo valor em qualquer técnica (R$ 370,00 no Pix ou dinheiro, R$ 410,00 no cartão em até 6x).'),
  ('Cliente fala em retoque ou manutenção de micropigmentação',
   'Retoque é só para quem fez com a Lis há menos de 90 dias; depois disso é manutenção. Peça o nome completo e mais ou menos quando fez, para a Lis conferir o prazo, e passe para a Lis (motivo manutencao).'),
  ('Cliente quer fazer outro serviço no mesmo dia do Laser Day',
   'No Laser Day a Lis faz somente laser, nenhum outro serviço. Ofereça agendar o outro serviço em outro dia.')
) v(q, r)
where not exists (select 1 from public.treinamento_laura t where t.quando = v.q);

-- regras completas que o agente recebe: base + treinamento da Lis (prioridade máxima)
create or replace function public.lis_regras() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(public.cfg('prompt_regras'), '')
    || coalesce(E'\n\nTREINAMENTO DA LIS (vale acima de qualquer regra anterior; siga exatamente)\n'
       || (select string_agg('- Quando: ' || t.quando || E'\n  Faça: ' || t.resposta, E'\n' order by t.created_at)
             from public.treinamento_laura t where t.ativo), '')
$$;

do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.sdr_batch(uuid,uuid)'::regprocedure) into d;
  o := d;
  d := replace(d, $q$'regras', coalesce(public.cfg('prompt_regras'), '')$q$, $q$'regras', public.lis_regras()$q$);
  if position('laser_day_mensagem' in d) = 0 then
    d := replace(d, $q$'tolerancia_atraso_min', public.cfg('tolerancia_atraso_min'),$q$,
                    $q$'tolerancia_atraso_min', public.cfg('tolerancia_atraso_min'), 'laser_day_mensagem', nullif(public.cfg('laser_day_mensagem'), ''),$q$);
  end if;
  if d = o or position('lis_regras()' in d) = 0 or position('laser_day_mensagem' in d) = 0 then
    raise exception 'sdr_batch: substituição falhou';
  end if;
  execute d;
end $$;

-- 10/12: fotos do laser por região (a Lis recategoriza no CRM); tatuagem e reparo com os textos da Lis
update public.midias set chave = 'laser_virilha', legenda = 'Clareamento de virilha, 30 dias após a 1ª sessão' where id = '7d6adf39-c2a9-4070-83ce-5d856b77ffb2';
update public.midias set chave = 'laser_revisar', ativo = false where id in ('4fbac6bb-2df7-4ee3-bfdc-8b88dafa45f7','8e4c8a0b-7c11-4dba-8cc3-6b4762b54bdb');
update public.servicos set preco_texto = 'o valor depende do tamanho da tatuagem, a Lis avalia pela foto' where codigo = 'laser_remocao_tatuagem';
