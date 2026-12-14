# Prompt para o Claude in Chrome: análise do app Minha Agenda

Antes de colar: abra portal.minhaagendaapp.com.br no Chrome e faça o login com o acesso da Lis você mesmo. Não cole a senha no chat do Claude.

---

Você vai analisar o portal do app de agendamento "Minha Agenda" (portal.minhaagendaapp.com.br), que já está aberto e logado nesta aba. É o sistema onde a Lis Cazais (Studio Lis Cazais) marca as clientes.

OBJETIVO: descobrir a melhor forma de um robô (n8n) ler, a cada 10 minutos, os horários OCUPADOS da agenda da Lis, para a nossa assistente de WhatsApp não oferecer horário que já está tomado. Só precisamos de início e fim de cada atendimento/bloqueio. Nome, telefone e dados das clientes NÃO são necessários.

REGRAS (obrigatórias):
- Somente leitura. Não crie, edite, cancele, apague, confirme nem mova nenhum agendamento, cliente, serviço ou configuração. Não ative integrações, não gere tokens, não aceite termos, não assine planos. Se algo exigir clicar em "salvar", "ativar", "gerar" ou "conectar", pare e apenas descreva o que apareceria.
- Não copie para a resposta: senhas, tokens, chaves de API, cookies, cabeçalhos Authorization, nem nome/telefone/e-mail de clientes. Onde aparecerem, escreva [OCULTO].
- Não envie mensagens a ninguém e não abra o WhatsApp.

O QUE ANALISAR:

1. Integrações e exportação. Percorra todos os menus (Configurações, Conta, Integrações, Perfil, Plano, Ajuda, Relatórios, Agenda) e procure qualquer um destes recursos. Para cada um diga: existe? onde fica (caminho de menu)? está disponível no plano atual ou bloqueado? o texto exato da tela.
   a) Sincronização com Google Agenda / Google Calendar / Outlook / Apple
   b) API, chave de API, token, "desenvolvedores", documentação
   c) Webhook / notificações para URL
   d) Link de calendário iCal / ICS / "assinar calendário" / "feed"
   e) Exportar agenda ou relatórios (CSV, Excel, PDF)
   f) Link público de agendamento online da Lis (página onde a cliente vê horários livres). Se existir, abra-o e diga se mostra os horários livres por dia e serviço.
   g) Qualquer integração com WhatsApp, Zapier, Make ou n8n.

2. Como o portal busca os dados (aba Rede do DevTools). Abra o DevTools (F12) > aba Network/Rede, filtre por Fetch/XHR, recarregue a tela da agenda e navegue para o próximo dia e a próxima semana. Informe:
   - o domínio da API (host) e o caminho de cada chamada que traz os agendamentos (ex.: GET https://api.exemplo.com/v1/agenda?data=...);
   - o método, os parâmetros de data/período e de profissional que aparecem na URL ou no corpo;
   - o TIPO de autenticação (Bearer token, cookie de sessão, header customizado como x-api-key...), SEM copiar o valor;
   - um exemplo da resposta JSON de UM agendamento, com os campos de cliente trocados por [OCULTO]. Queremos ver os nomes dos campos de início, fim/duração, status (confirmado, cancelado, bloqueio, folga) e profissional;
   - como aparecem bloqueios de horário, folgas e horário de almoço;
   - a chamada de login (só a URL e os nomes dos campos enviados, sem valores) e quanto tempo a sessão parece durar.

3. Estrutura da agenda.
   - Há mais de uma profissional/agenda na conta? Quais nomes de agenda aparecem (pode citar o da Lis)?
   - Qual o horário de funcionamento configurado por dia da semana?
   - A agenda trabalha com intervalos de quantos minutos?
   - Quantos agendamentos existem nas próximas 4 semanas (só a contagem por semana, sem nomes)?

4. Plano e limites. Qual o plano contratado e o que ele inclui. Se algum recurso do item 1 exigir plano superior, diga qual e o preço mostrado.

FORMATO DA RESPOSTA (em português):
- Resumo de 3 linhas: qual o melhor caminho para ler os horários ocupados (em ordem: Google Agenda > API/webhook > iCal > API interna vista na aba Rede > exportação manual).
- Seções 1 a 4 com o que encontrou, citando o caminho de menu e o texto exato.
- Lista do que NÃO encontrou.
- Prints das telas de integrações/exportação, se possível.
