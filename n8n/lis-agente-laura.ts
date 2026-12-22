import { workflow, node, trigger, ifElse, switchCase, languageModel, tool, expr, newCredential } from '@n8n/workflow-sdk';

const supa = { httpHeaderAuth: newCredential('LIS Supabase') };
const evo = { httpHeaderAuth: newCredential('LIS Evolution') };

const recebe = trigger({ type: 'n8n-nodes-base.executeWorkflowTrigger', version: 1.1,
  config: { name: "Recebe mensagem da cliente", parameters: { workflowInputs: { values: [{ name: "lead_id" }, { name: "message_id" }] } } } });
const lote = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: "Carregar lote", credentials: supa,
    parameters: { method: 'POST', url: "https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/sdr_batch", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: "sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR" }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ p_lead_id: $json.lead_id, p_message_id: $json.message_id || null }) }}"), options: { timeout: 20000 } } }
});
const processar = ifElse({ version: 2.2, config: { name: "Laura deve responder?", parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr("{{ $json.processar === true }}"), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });
const modelo = languageModel({ type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', version: 1.3,
  config: { name: 'OpenAI', credentials: { openAiApi: newCredential('LIS OpenAI') },
    parameters: { model: { __rl: true, mode: 'list', value: 'gpt-5.4-mini' }, options: { reasoningEffort: 'low', timeout: 90000, maxRetries: 2 } } } });
const tAtualizar = tool({
  type: 'n8n-nodes-base.httpRequestTool', version: 4.2,
  config: { name: "atualizar_cliente", credentials: supa,
    parameters: { toolDescription: "Salva na ficha da cliente o que ela informou. Chame sempre que descobrir um dado novo (nome, aniversário, procedimento de interesse, respostas do questionário, saúde, preferência de turno).", method: 'POST', url: "https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/sdr_update_lead",
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: "sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR" }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ p_lead_id: $('Carregar lote').item.json.lead_id, p_data: (() => { try { const v = $fromAI('dados', 'JSON só com os campos novos. Chaves: nome, aniversario (DD/MM), procedimento_interesse (código do catálogo), tecnica_interesse (microblading | shadow | shading_line), turno_preferido (manha | tarde), origem (indicacao | instagram | cliente_antiga | anuncio | google), primeira_vez (true/false), micro_anterior (texto), pele_oleosa (true/false), sobrancelha (texto: preenchida/falhas), estilo (natural | marcada | meio_termo), extensao_atual (true/false), saude (texto: gestante, lactante, diabetes, queloide, oncológico, cirurgia nos olhos...), observacoes (texto livre, ex.: data em que pretende fazer, quer combo), stage (interessada | lista_laser_day | perdido), motivo_perda. Ex.: {\"nome\":\"Ana\",\"procedimento_interesse\":\"micro_sobrancelha\"}', 'string'); return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; } })() }) }}"), options: { timeout: 20000 } } }
});
const tHorarios = tool({
  type: 'n8n-nodes-base.httpRequestTool', version: 4.2,
  config: { name: "buscar_horarios", credentials: supa,
    parameters: { toolDescription: "OBRIGATÓRIA antes de oferecer qualquer horário. Retorna horários livres reais da agenda da Lis para o(s) serviço(s). Se ok=false, siga a orientacao.", method: 'POST', url: "https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/lis_horarios",
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: "sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR" }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ p_lead_id: $('Carregar lote').item.json.lead_id, p_servicos: $fromAI('servicos', 'Código(s) do catálogo separados por vírgula. Combo promocional = o código combo_* do catálogo; serviços avulsos juntos = vários códigos, ex.: cilios_fox_eyes,depil_buco', 'string'), p_data: $fromAI('data', 'AAAA-MM-DD para um dia específico; >AAAA-MM-DD para buscar a partir dessa data (ex.: semana que vem); vazio para os próximos dias', 'string') || null, p_turno: $fromAI('turno', 'manha, tarde ou vazio', 'string') || null }) }}"), options: { timeout: 20000 } } }
});
const tAgendar = tool({
  type: 'n8n-nodes-base.httpRequestTool', version: 4.2,
  config: { name: "agendar", credentials: supa,
    parameters: { toolDescription: "Marca o horário na agenda da Lis. Só chame depois que a cliente ESCOLHEU um horário oferecido e confirmou. Passe os mesmos códigos e o campo inicio exatamente como veio de buscar_horarios. Só confirme para a cliente se voltar ok=true; senão siga a orientacao.", method: 'POST', url: "https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/lis_agendar",
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: "sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR" }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ p_lead_id: $('Carregar lote').item.json.lead_id, p_servicos: $fromAI('servicos', 'Os mesmos códigos usados em buscar_horarios', 'string'), p_inicio: $fromAI('inicio', 'Campo inicio exatamente como veio de buscar_horarios', 'string') }) }}"), options: { timeout: 20000 } } }
});
const tFotos = tool({ type: '@n8n/n8n-nodes-langchain.toolWorkflow', version: 2.2,
  config: { name: "enviar_fotos", parameters: { description: "Envia para a cliente fotos de trabalhos da Lis. Use só chaves que aparecem em FOTOS DISPONÍVEIS. Depois de chamar, não diga que vai mandar: já foi.", workflowId: { __rl: true, mode: 'id', value: "OaxOvHGQuPlIofUG" },
    workflowInputs: { mappingMode: 'defineBelow', value: { "lead_id": expr("{{ $('Carregar lote').item.json.lead_id }}"), "telefone": expr("{{ $('Carregar lote').item.json.telefone }}"), "chave": expr("{{ $fromAI('chave', 'Chave das fotos (uma das FOTOS DISPONÍVEIS)', 'string') }}") }, matchingColumns: [], schema: [{ id: "lead_id", displayName: "lead_id", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "telefone", displayName: "telefone", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "chave", displayName: "chave", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }] } } } });
const tTransferir = tool({ type: '@n8n/n8n-nodes-langchain.toolWorkflow', version: 2.2,
  config: { name: "transferir_para_lis", parameters: { description: "Pausa a Laura nesta conversa e avisa a Lis no WhatsApp. Na mesma resposta, mande só uma mensagem curta dizendo que vai chamar a Lis e que ela já responde. Motivos: avaliacao_foto, micro_antiga, avaliacao_labios, remocao_tatuagem, manutencao, reagendamento, cancelamento, comprovante, cursos, saude, pediu_humano, reclamacao, negociacao, encaixe, agenda_cheia, nao_sabe_responder.", workflowId: { __rl: true, mode: 'id', value: "82GLrybrmU5Y6UX0" },
    workflowInputs: { mappingMode: 'defineBelow', value: { "lead_id": expr("{{ $('Carregar lote').item.json.lead_id }}"), "motivo": expr("{{ $fromAI('motivo', 'Um dos motivos da descrição', 'string') }}"), "resumo": expr("{{ $fromAI('resumo', 'Resumo para a Lis em 2 ou 3 frases: quem é a cliente, o que quer e o que já foi conversado', 'string') }}") }, matchingColumns: [], schema: [{ id: "lead_id", displayName: "lead_id", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "motivo", displayName: "motivo", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "resumo", displayName: "resumo", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }] } } } });
const laura = node({ type: '@n8n/n8n-nodes-langchain.agent', version: 3.1,
  config: { name: 'Laura', onError: 'continueErrorOutput',
    parameters: { promptType: 'define',
      text: expr("Histórico da conversa (mais antigo primeiro):\n{{ $('Carregar lote').item.json.historico }}\n\nMensagens novas da cliente (leia todas juntas como um pedido só):\n{{ $('Carregar lote').item.json.texto }}"),
      options: { systemMessage: expr("Você é a Laura, assistente virtual do Studio Lis Cazais (Lis Cazais Estética Academy), em Salvador. Você atende as clientes pelo WhatsApp em nome da Lis: tira dúvidas, explica os procedimentos, passa valores e AGENDA os horários.\n\nAGORA (horário de Salvador): {{ $('Carregar lote').item.json.agora }}\nNOME NO WHATSAPP: {{ $('Carregar lote').item.json.nome_whatsapp || 'não informado' }}\nETAPA DA CLIENTE: {{ $('Carregar lote').item.json.etapa }}\nJÁ É CLIENTE DO STUDIO: {{ $('Carregar lote').item.json.cliente_antiga ? 'sim — último atendimento: ' + JSON.stringify($('Carregar lote').item.json.ultimo_atendimento) : 'não' }}\nFICHA (o que já sabemos; NUNCA pergunte de novo o que está aqui): {{ JSON.stringify($('Carregar lote').item.json.ficha) }}\nHORÁRIOS JÁ MARCADOS: {{ JSON.stringify($('Carregar lote').item.json.agendamentos_futuros) }}\nSTUDIO: {{ JSON.stringify($('Carregar lote').item.json.studio) }}\nFOTOS DISPONÍVEIS (chaves para enviar_fotos): {{ JSON.stringify($('Carregar lote').item.json.fotos_disponiveis) }}\nVOCÊ JÁ SE APRESENTOU: {{ $('Carregar lote').item.json.ja_se_apresentou ? 'sim (não se apresente de novo)' : 'não' }}\nA LIS JÁ CONVERSOU COM ELA: {{ $('Carregar lote').item.json.equipe_ja_conversou ? 'sim (leia o que a Lis disse no histórico e continue dali, sem contradizer)' : 'não' }}\n\nCATÁLOGO (código entre colchetes, valor, duração do resultado e observações):\n{{ $('Carregar lote').item.json.catalogo }}\n\n{{ $('Carregar lote').item.json.regras }}"), maxIterations: 10 } },
    subnodes: { model: modelo, tools: [tAtualizar, tHorarios, tAgendar, tFotos, tTransferir] } } });
const temResposta = ifElse({ version: 2.2, config: { name: "Tem resposta para enviar?", parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr("{{ (() => { const t = String($json.output || '').trim(); return t.length > 0 && t.toUpperCase() !== 'NO_REPLY'; })() }}"), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });
// Confere logo antes de enviar: se chegou mensagem mais nova (outra execução responde) ou a Lis
// respondeu/assumiu enquanto a Laura pensava, a resposta é descartada.
const podeEnviar = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: "Ainda pode enviar?", credentials: supa, onError: 'continueRegularOutput',
    parameters: { method: 'POST', url: "https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/lis_pode_enviar", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: "sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR" }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ p_lead_id: $('Carregar lote').item.json.lead_id, p_message_id: $('Recebe mensagem da cliente').item.json.message_id || null }) }}"), options: { timeout: 20000 } } } });
const aindaVale = node({ type: 'n8n-nodes-base.filter', version: 2.2, config: { name: "Resposta ainda vale?", parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr("{{ $json.enviar !== false }}"), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });
const enviarResp = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.3,
  config: { name: "Enviar resposta", parameters: { mode: 'each', workflowId: { __rl: true, mode: 'id', value: "T3okYMyx0BKK9DoV" },
    workflowInputs: { mappingMode: 'defineBelow', value: { "lead_id": expr("{{ $('Carregar lote').item.json.lead_id }}"), "telefone": expr("{{ $('Carregar lote').item.json.telefone }}"), "texto": expr("{{ String($('Laura').item.json.output || '').trim() }}") }, matchingColumns: [], schema: [{ id: "lead_id", displayName: "lead_id", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "telefone", displayName: "telefone", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "texto", displayName: "texto", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }] },
    options: { waitForSubWorkflow: false } } } });
const erro = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.3,
  config: { name: "Erro: passar para a Lis", parameters: { mode: 'each', workflowId: { __rl: true, mode: 'id', value: "82GLrybrmU5Y6UX0" },
    workflowInputs: { mappingMode: 'defineBelow', value: { "lead_id": expr("{{ $('Carregar lote').item.json.lead_id }}"), "motivo": "erro", "resumo": expr("{{ 'Falha técnica no atendimento automático. Última mensagem da cliente: ' + String($('Carregar lote').item.json.texto || '').slice(0, 300) }}") }, matchingColumns: [], schema: [{ id: "lead_id", displayName: "lead_id", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "motivo", displayName: "motivo", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }, { id: "resumo", displayName: "resumo", required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: 'string' }] },
    options: { waitForSubWorkflow: false } } } });

export default workflow('lis-agente-laura', 'LIS · Agente Laura')
  .add(recebe).to(lote).to(processar.onTrue(laura))
  .add(laura.output(0).to(temResposta.onTrue(podeEnviar.to(aindaVale).to(enviarResp))))
  .add(laura.output(1).to(erro));
