-- Retorno da Lis (22/12): cliente pediu horário para hoje, a Laura disse que não tinha
-- e a cliente desistiu. A Lis consegue encaixar ou tem desistências: pedido para hoje
-- sem horário livre passa para a Lis (motivo encaixe).
update public.config_bot set valor = replace(valor,
  '3. Se pedir horário para hoje: diga que vai verificar e pergunte a disponibilidade dela; se não houver, ofereça outro dia.',
  '3. Se pedir horário para hoje ou para agora: chame buscar_horarios com a data de hoje e, se tiver horário livre, ofereça. Se não tiver, NUNCA diga que não tem horário hoje nem ofereça outro dia: a Lis às vezes consegue encaixar ou surge uma desistência. Diga que vai ver com a Lis se ela consegue te encaixar hoje e passe para a Lis (motivo encaixe), com o serviço e o horário que a cliente consegue no resumo. Só ofereça outro dia se a cliente pedir.'), updated_at = now()
 where chave = 'prompt_regras' and position('motivo encaixe' in valor) = 0;

update public.config_bot set valor = replace(valor,
  '- Não há horários (agenda_cheia).',
  '- Quer horário para hoje e não tem livre (encaixe). Não há horários (agenda_cheia).'), updated_at = now()
 where chave = 'prompt_regras' and position('(encaixe)' in valor) = 0;
