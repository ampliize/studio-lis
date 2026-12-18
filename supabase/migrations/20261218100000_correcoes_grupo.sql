-- Correções apontadas pela Lis no grupo (08 a 12/12)

-- 1. As 2 fotos marcadas como brow lamination são do combo design com henna + extensão de cílios
update public.midias
   set chave = 'combo_henna_cilios', legenda = 'Combo design com henna + extensão de cílios'
 where chave = 'brow_lamination';

update public.config_bot
   set valor = replace(replace(valor,
     'para brow lamination pela primeira vez (chave brow_lamination para brow lamination, ',
     'para brow lamination pela primeira vez (chave brow_lamination para brow lamination, se não tiver foto siga sem foto; '),
     'Passe o valor e ofereça o combo com extensão de cílios.',
     'Passe o valor e ofereça o combo com extensão de cílios; se ela se interessar pelo combo de design com henna + extensão de cílios, mande a foto do combo (chave combo_henna_cilios).'),
       updated_at = now()
 where chave = 'prompt_regras';

-- 2. Fotos do laser: 2 de virilha e 2 de interno de coxas, legendas corrigidas
update public.midias set legenda = 'Clareamento de virilha'
 where chave = 'laser_virilha' and url like '%/midias/laser-interno-coxa.jpg';
update public.midias set legenda = 'Clareamento de interno de coxas'
 where chave = 'laser_interno_coxas';
