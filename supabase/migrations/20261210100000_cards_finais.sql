-- Cards e fotos finais enviados pela Lis (grupo, 01/12 a 09/12) + ajustes de catálogo.
-- Arquivos servidos pelo CRM em https://crm-studio-lis.vercel.app/midias/

-- Tabela antiga -> Catálogo de Serviços + Combos novo
update midias set url = 'https://crm-studio-lis.vercel.app/midias/catalogo-servicos-combos.jpg',
  legenda = 'Catálogo de serviços e combos promocionais do Studio Lis Cazais'
where chave = 'tabela';

-- Manutenção: card novo com sobrancelhas e lábios
update midias set url = 'https://crm-studio-lis.vercel.app/midias/manutencao-micro-sobrancelha-labios.jpg',
  legenda = 'Manutenção de micropigmentação (sobrancelhas e lábios)'
where chave = 'manutencao_micro';

-- Cards do Laser Day que estavam em revisão
update midias set chave = 'laser_micro_antiga', ordem = 1, ativo = true
where chave = 'laser_revisar' and url like '%1796166505919%';
update midias set chave = 'laser_tabela', ordem = 1, ativo = true
where chave = 'laser_revisar' and url like '%1796166558944%';

insert into midias (chave, url, tipo, legenda, ordem, ativo)
select v.chave, 'https://crm-studio-lis.vercel.app/midias/' || v.arq, 'image', v.legenda, v.ordem, true
from (values
  ('laser_remocao_micro', 'laser-remocao-micro.jpg', 'Remoção de micropigmentação a laser', 1),
  ('laser_interno_coxas', 'laser-interno-coxa.jpg', 'Clareamento de interno de coxa', 1),
  ('laser_interno_coxas', 'laser-virilha-interno-coxas.jpg', 'Clareamento de virilha e interno de coxas', 2),
  ('laser_virilha', 'laser-virilha-interno-coxas.jpg', 'Clareamento de virilha e interno de coxas', 2),
  ('laser_outras_regioes', 'laser-clareamento-regiao.jpg', 'Clareamento a laser', 1),
  ('laser_peeling', 'laser-peeling-hollywood.jpg', 'Peeling de Hollywood: como o laser age na pele', 1),
  ('laser_servicos', 'laser-day-servicos.jpg', 'Serviços do Laser Day', 1),
  ('brow_lamination', 'brow-lamination-1.jpg', 'Brow lamination', 1),
  ('brow_lamination', 'brow-lamination-2.jpg', 'Brow lamination', 2),
  ('design_henna', 'design-henna-1.jpg', 'Design com henna', 1),
  ('design_henna', 'design-henna-2.jpg', 'Design com henna', 2),
  ('design_henna', 'design-henna-3.jpg', 'Design com henna, antes e depois', 3)
) as v(chave, arq, legenda, ordem)
where not exists (select 1 from midias m where m.chave = v.chave and m.url like '%' || v.arq);

-- Catálogo: laser separado (remoção / peeling / manchas)
update servicos set nome = 'Remoção de micropigmentação a laser' where codigo = 'laser_remocao_micro';

insert into servicos (codigo, categoria, nome, preco, preco_texto, duracao_min, agendavel, so_laser_day, requer_avaliacao,
  durabilidade, descricao, retorno_dias, retorno_servico, ordem, ativo, cuidados)
values
  ('laser_peeling', 'laser', 'Peeling de Hollywood (limpeza de pele profunda a laser)', 167.00, null, 60, true, true, false,
   null, 'Máscara de carbono + laser: limpeza profunda, controle da oleosidade, poros menos aparentes, mais luminosidade e estímulo de colágeno.',
   null, null, 67, true, '{}'),
  ('laser_manchas', 'laser', 'Clareamento de manchas e melasma a laser', null, 'a Lis avalia pela foto da região', 40, false, true, true,
   'feito em sessões', null, null, null, 68, true, '{}')
on conflict (codigo) do nothing;

-- Manutenção de lábios com as faixas do card novo
insert into servicos (codigo, categoria, nome, preco, preco_texto, duracao_min, agendavel, so_laser_day, requer_avaliacao,
  durabilidade, descricao, retorno_dias, retorno_servico, ordem, ativo, cuidados)
values ('manutencao_labios_2a', 'labios', 'Manutenção dos lábios (1 a 2 anos)', 350.00, null, 75, true, false, false,
  null, null, 300, 'manutencao_labios_1a', 43, true, '{micro_labios}')
on conflict (codigo) do nothing;
update servicos set nome = 'Manutenção dos lábios (2 a 3 anos)', ordem = 44 where codigo = 'manutencao_labios_3a';
update servicos set ordem = 45 where codigo = 'manutencao_labios_3a_mais';

-- Retoque: só avisar que não é incluso; o valor a Laura passa depois, se perguntarem
update servicos set preco_texto = 'R$ 370,00 no Pix ou dinheiro, ou R$ 410,00 no cartão em até 6x sem juros. O retoque não está incluso e não é obrigatório: só depois de 30 dias se vê se precisa'
where codigo = 'micro_sobrancelha';
