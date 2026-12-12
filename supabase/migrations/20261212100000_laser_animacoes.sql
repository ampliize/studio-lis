-- Cards de animação do laser (roteiros da Lis, 11/12) e ajustes de preço
insert into midias (chave, url, tipo, legenda, ordem, ativo) values
 ('laser_animacao_clareamento','https://crm-studio-lis.vercel.app/midias/laser-animacao-clareamento.jpg','image',null,1,true),
 ('laser_animacao_remocao','https://crm-studio-lis.vercel.app/midias/laser-animacao-remocao-micro.jpg','image',null,1,true),
 ('laser_animacao_tatuagem','https://crm-studio-lis.vercel.app/midias/laser-animacao-tatuagem.jpg','image',null,1,true);

update servicos set preco = 100, preco_texto = 'a partir de R$ 100,00, varia conforme o tamanho', agendavel = true, requer_avaliacao = false
 where codigo = 'laser_remocao_tatuagem';
update servicos set preco = 167, preco_texto = 'R$ 167,00 (mesmo valor do Peeling); a Lis avalia pela foto da região'
 where codigo = 'laser_manchas';

update config_bot set valor = 'Nosso próximo Laser Day será dia 16 de Janeiro 🥰 Preparamos condições especiais para esse dia!' where chave = 'laser_day_mensagem';
