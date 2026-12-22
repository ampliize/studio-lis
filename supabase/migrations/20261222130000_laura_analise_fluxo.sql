-- Análise das conversas de 15 a 22/12: o que fazia a Laura errar.
-- 1) Depois que a Lis respondia pelo celular, a Laura voltava sozinha em 3h e respondia
--    mensagens antigas (ex.: cliente avisou que chegou às 13h e a Laura respondeu às 16h),
--    e entrava em conversas que a Lis estava levando (contradizendo vagas que a Lis deu).
--    Agora a volta automática só acontece depois de 12h sem a Lis escrever, e as mensagens
--    que chegaram enquanto a Lis cuidava ficam como já tratadas (a Laura só responde as novas).
--    A devolução pelo botão do CRM continua respondendo o que ficou pendente.
-- 2) Respostas duplicadas: quando chegava outra mensagem enquanto a Laura pensava, saíam duas
--    respostas. lis_pode_enviar confere antes de enviar e descarta a resposta antiga.
-- 3) Regras novas no prompt: mensagens automáticas de outras empresas, assuntos fora do studio
--    (semijoias, pessoal) e contatos que já conversam com a Lis.

update public.config_bot set valor = '720', updated_at = now() where chave = 'devolver_ia_apos_min';

CREATE OR REPLACE FUNCTION public.lis_pendentes()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_min int := coalesce(nullif(public.cfg('devolver_ia_apos_min'), '')::int, 0); r record;
begin
  perform public.lis_exigir_n8n();
  if v_min > 0 then
    for r in select h.lead_id from public.handoffs h join public.leads l on l.id = h.lead_id
              where h.status = 'aberto' and h.reason = 'equipe_respondeu'
                and coalesce(l.last_team_at, h.opened_at) < now() - make_interval(mins => v_min) loop
      update public.handoffs set status = 'devolvido', returned_at = now(), returned_by = 'automatico' where lead_id = r.lead_id and status = 'aberto';
      -- volta automática: o que chegou enquanto a Lis cuidava fica como tratado
      update public.leads l set ai_paused = false, ai_paused_reason = null, ai_paused_at = null,
             ia_processado_ate = greatest(coalesce(l.ia_processado_ate, '-infinity'::timestamptz), coalesce(l.last_inbound_at, '-infinity'::timestamptz))
       where l.id = r.lead_id;
    end loop;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('lead_id', l.id,
            'message_id', (select m.id from public.messages m where m.lead_id = l.id and m.direction = 'in' order by m.created_at desc limit 1)))
     from public.leads l
    where not l.ai_paused and l.last_inbound_at is not null
      and l.last_inbound_at > coalesce(l.ia_processado_ate, '-infinity')
      and l.last_inbound_at < now() - interval '2 minutes'
      and l.last_inbound_at > now() - interval '3 days'), '[]');
end $function$;

-- Confere, logo antes de enviar, se a resposta da Laura ainda vale.
CREATE OR REPLACE FUNCTION public.lis_pode_enviar(p_lead_id uuid, p_message_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_lead public.leads; v_msg_at timestamptz; v_ult uuid;
begin
  perform public.lis_exigir_n8n();
  select * into v_lead from public.leads where id = p_lead_id;
  if v_lead.id is null then return jsonb_build_object('enviar', false, 'motivo', 'sem_cliente'); end if;
  -- transferência feita nesta mesma resposta pausa a Laura, mas o aviso curto para a cliente deve sair
  if v_lead.ai_paused and coalesce(v_lead.ai_paused_reason, '') in ('equipe_respondeu', 'equipe_assumiu') then
    return jsonb_build_object('enviar', false, 'motivo', 'lis_assumiu');
  end if;
  if p_message_id is null then return jsonb_build_object('enviar', true); end if;
  select created_at into v_msg_at from public.messages where id = p_message_id;
  select id into v_ult from public.messages where lead_id = p_lead_id and direction = 'in' order by created_at desc limit 1;
  if v_ult is distinct from p_message_id then
    return jsonb_build_object('enviar', false, 'motivo', 'chegou_mensagem_mais_nova');
  end if;
  if exists (select 1 from public.messages where lead_id = p_lead_id and sender = 'equipe' and created_at > v_msg_at) then
    return jsonb_build_object('enviar', false, 'motivo', 'lis_ja_respondeu');
  end if;
  return jsonb_build_object('enviar', true);
end $function$;
revoke all on function public.lis_pode_enviar(uuid, uuid) from public;
grant execute on function public.lis_pode_enviar(uuid, uuid) to anon, service_role;

update public.config_bot set valor = replace(valor, 'CLIENTE QUE JÁ TEM HORÁRIO E FIM DE CONVERSA (vale antes do PROCESSO DE ATENDIMENTO)', 'QUEM ESTÁ FALANDO (leia antes de tudo; vale antes do PROCESSO DE ATENDIMENTO)
Este WhatsApp também é usado pela Lis para falar com clientes antigas e amigas e para vender semijoias. Antes de responder, veja quem é e do que se trata:
- Mensagem automática de outra empresa ou pessoa (agradece seu contato, seja bem-vinda ao Studio tal, em breve entrarei em contato, nossa agenda está completa), propaganda, promoção ou alguém vendendo produto: responda NO_REPLY.
- Assunto que não é serviço do studio: semijoias, compras, encomendas (pode separar, quero esse, quanto é esse colorido), links de pagamento de compras, recados pessoais, conversa de amiga ou de família: responda NO_REPLY. A Lis responde pelo celular.
- Se A LIS JÁ CONVERSOU COM ELA = sim, ou JÁ É CLIENTE DO STUDIO = sim, ou a pessoa fala com a Lis como conhecida (Oi Lis, Oi Liz, amiga, gata): NUNCA se apresente como se fosse o primeiro contato, nunca pergunte o nome nem se é a primeira vez. Leia o histórico e continue de onde parou, sem contradizer o que a Lis disse (horário, valor, vaga). Se a mensagem continua uma conversa que a Lis estava tendo e você não tem certeza do que responder, responda NO_REPLY.
- Se ela avisar que chegou ou que está esperando no local, responda uma vez só: Oba, amore! A Lis já te chama ✨
- Fale do atendimento como sendo da Lis: a Lis te espera, te esperamos. Nunca diga eu te espero, eu te aguardo ou eu te atendo.

CLIENTE QUE JÁ TEM HORÁRIO E FIM DE CONVERSA (vale antes do PROCESSO DE ATENDIMENTO)'), updated_at = now()
 where chave = 'prompt_regras' and position('QUEM ESTÁ FALANDO' in valor) = 0;
