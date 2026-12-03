# Studio Lis Cazais — Assistente "Laura" no WhatsApp + CRM

A Laura atende as clientes do Studio Lis Cazais (Lis Cazais Estética Academy) pelo WhatsApp **71 99161-6280**, das 8h às 20h:
apresenta-se como assistente da Lis, segue o roteiro de cada procedimento do questionário, passa valores, envia fotos de trabalhos,
**agenda na agenda própria do CRM** e passa para a Lis quando precisa de avaliação humana.

Mesmo padrão dos outros clientes (Reginaldo / Cabelos by Karol): **Supabase + n8n + Evolution API + CRM Next.js na Vercel**.

| Peça | Onde |
|---|---|
| Banco | Supabase `neeffqfzbvxqxfwoftbl` (migrations em [`supabase/migrations`](supabase/migrations)) |
| Agente e automações | n8n `n8n-n8n.dgwpoe.easypanel.host`, workflows `LIS · …` (código em [`n8n/`](n8n), IDs em [`n8n/ids.json`](n8n/ids.json)) |
| Prompt da Laura | [`agente/prompt-laura.md`](agente/prompt-laura.md) — o cabeçalho fica no n8n; as regras (de ORDEM DE PRIORIDADE em diante) ficam em `config_bot.prompt_regras` e são lidas a cada mensagem |
| CRM | [`crm/`](crm) → Vercel, projeto `crm-studio-lis` |
| WhatsApp | Evolution `n8n-evolution-api.dgwpoe.easypanel.host`, instância `studiolis` |

## O que a Laura faz

- **Roteiros do questionário**: micro de sobrancelhas (4 perguntas → fotos das 3 técnicas → técnica → dúvidas → valor → agendar),
  micro labial (pede foto → passa para a Lis avaliar neutralização), cílios, design/henna, brow lamination, depilação, laser (Laser Day), cursos.
- **Agenda própria**: horários livres reais por duração do serviço, combos (vários serviços seguidos), Laser Day com vagas,
  bloqueios manuais, antecedência mínima, 1 horário futuro por cliente, trava contra dois agendamentos no mesmo horário.
- **Sinal (período de festas)**: com `exigir_sinal = true` o horário fica "aguardando sinal", a Laura manda Pix + política; comprovante → Lis confirma no CRM.
- **Contraindicações**: gestante/lactante, problemas nos olhos, oncológica (passa para a Lis), diabetes, queloide.
- **Passa para a Lis** (pausa a Laura e avisa no WhatsApp): foto de micro antiga, lábios, tatuagem, remarcar/cancelar, comprovante, cursos, desconto, saúde, reclamação.
- **Se a Lis responder pelo celular**, a Laura pausa naquela conversa e volta sozinha após 3 h sem mensagem dela (ou pelo botão no CRM).
- **Rotinas a cada 10 min**: responde quem escreveu fora do horário (às 8h), retomada de quem sumiu como a Lis faz (dia seguinte e depois
  1x por semana, sempre uma foto do procedimento com legenda curta, por até ~6 meses), lembrete na véspera, **lembrete de manutenção/retoque**
  (cílios 12 dias, design/henna/brow/depilação 25, micro 1ª vez 28, manutenção anual da micro ~10 meses) e aniversário (10% Pix/dinheiro, 5% cartão).
- Transcreve áudios. Responde só por texto (voz fica para a fase 2).

## Instalação — o que falta (precisa de você)

1. **Criar 2 credenciais no n8n** (Credentials → New → *Header Auth*) e selecionar nos nós dos workflows `LIS · …` (os nós estão marcados com credencial pendente):
   - **LIS Supabase** — Name: `x-lis-token` · Value: resultado de `select valor from private.segredos where chave = 'n8n_token';` no SQL Editor do Supabase da Lis.
   - **LIS Evolution** — Name: `apikey` · Value: API key global da Evolution (a mesma usada na credencial "Evolution Reginaldo").
   - OpenAI: os nós já estão com "OpenAI account"; troque por uma chave própria da Lis se for cobrar separado.
2. **Publicar (ativar)** os 8 workflows `LIS · …`.
3. **CRM** → Configurações → *Gerar QR Code* e ler com o celular 71 99161-6280 (WhatsApp → Aparelhos conectados).
4. **Modo teste**: em Configurações, `numeros_teste` = seu número (ex.: `5571999999999`) → a Laura só responde esse número. Esvazie para liberar.
5. **Preencher no CRM** (Configurações / Serviços): endereço, link do Maps, chave Pix, fotos das técnicas/cílios/laser, vídeo "como chegar",
   **horário de funcionamento** e **duração de cada serviço** (estão estimados — o questionário não trouxe).

## Login do CRM

Usuária criada: `lis@studioliscazais.com` (senha entregue no chat). Para adicionar outra pessoa: crie o usuário em Supabase → Authentication
e rode `insert into public.equipe (email, nome) values ('email@...', 'Nome');` — só quem está em `equipe` vê dados.

## Respostas da Lis aplicadas (30/11)

- Horários: dom 9h–13h; seg folga; ter–qui 8h30–18h30 (almoço 11h30–14h); sex 8h30–20h (almoço 11h30–14h); sáb 8h30–20h (almoço 12h–13h).
  Na busca geral a tarde começa às 15h (preferência da Lis); com data escolhida aparece 14h.
- Fim de ano bloqueado na agenda: 24/12 após 13h, 25/12, 31/12 após 16h, 01 a 07/01. Laser Day 16/01/2027 (12 vagas, 8h30–18h).
- Durações reais, combos promocionais (`combo_*`), cursos com valores, micro R$ 370 Pix / R$ 410 cartão 6x.
- Taxa de agendamento ligada: R$ 30 individual, R$ 50 combo, Pix 71996230454, tolerância 15 min, política de reembolso de 7 dias.
- Mídias em `crm/public/midias` (técnicas de micro, tabela + combos, manutenção da micro, cursos, vídeo como chegar).
- Prompt v2 com as falas, regras de técnica e objeções da Lis.

## Pendências para validar com a Lis

- Fotos de resultado por serviço (cílios, lábios, laser, design, depilação): subir em CRM → Configurações → Fotos. Sem elas a Laura descreve em texto
  e a retomada usa a arte "Nossos procedimentos".
- Valor do desconto de depilação com várias áreas (hoje passa para a Lis) e data do Laser Day de fevereiro.
- Calendário de dezembro (arte) diz seg–sáb 9h–19h e domingo 9h–15h; a agenda segue o questionário (segunda folga, almoço). Confirmar com a Lis.

## Teste ponta a ponta (02/12)

Micro, lábios, cílios, design (objeção de preço), cartão (passa para a Lis) e agendamento com taxa de R$ 30 testados com números fictícios.
Corrigido no teste: rotina respondia só 1 cliente por vez (as outras ficavam marcadas como respondidas), partes da mensagem fora de ordem,
"semana que vem" (busca `>AAAA-MM-DD`), valor antes da agenda, saudação única, mensagens picotadas (`---` ou parágrafos, até 3).

## Cuidados pós-procedimento (01/12)

Textos da Lis na tabela `cuidados_pos` (micro de sobrancelhas, cílios, lábios, brow lamination, depilação), ligados a cada serviço em `servicos.cuidados`.
A Laura envia de 10 min a 18 h depois do fim do atendimento (8h–20h). Reparo tecidual R$ 100 avulso; pacote laser + reparo R$ 250.
- Combo micro + cílios: duração usada 5h (micro 3h + cílios 2h); ajustar no CRM se ela fizer em menos tempo.
- O app Minha Agenda continua sendo usado pela Lis: horários que ela ocupar lá precisam ser **bloqueados no CRM** (Agenda → Bloquear horários).

## Segurança

Nenhum segredo no repositório (é público). As funções do agente no Supabase só respondem com o header `x-lis-token` (credencial do n8n);
o CRM usa login + RLS restrito à tabela `equipe`; a chave da Evolution fica só no n8n.
