import { workflow, node, trigger, ifElse, languageModel, expr, newCredential } from '@n8n/workflow-sdk';

// Disparos do CRM: a cada minuto pega UM envio da fila (o banco decide se é hora: janela, dias,
// intervalo aleatório, pausa por lote, limite do dia), confere se o número tem WhatsApp, envia com
// "digitando..." e devolve o resultado. Ritmo e proteções ficam em lis_disparo_proximo/resultado.
const supa = { httpHeaderAuth: newCredential('LIS Supabase') };
const evo = { httpHeaderAuth: newCredential('LIS Evolution') };
const SUPA = 'https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/';
const KEY = { parameters: [{ name: 'apikey', value: 'sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR' }] };

const cada = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2,
  config: { name: 'A cada minuto', parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 1 }] } } } });

const proximo = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Próximo da fila', credentials: supa,
    parameters: { method: 'POST', url: SUPA + 'lis_disparo_proximo', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: KEY, sendBody: true, specifyBody: 'json', jsonBody: '{}', options: { timeout: 20000 } } } });

const temEnvio = ifElse({ version: 2.2, config: { name: 'Tem envio agora?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr('{{ $json.ok === true }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });

const cfg = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Config Evolution', credentials: supa,
    parameters: { method: 'POST', url: SUPA + 'sdr_evo_config', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: KEY, sendBody: true, specifyBody: 'json', jsonBody: '{}', options: { timeout: 20000 } } } });

const conferir = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Conferir número', credentials: evo,
    parameters: { method: 'POST', url: expr('{{ $json.base_url }}/chat/whatsappNumbers/{{ $json.instancia }}'), authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json', jsonBody: expr("{{ JSON.stringify({ numbers: [$('Próximo da fila').first().json.telefone] }) }}"),
      options: { timeout: 30000, response: { response: { fullResponse: true, neverError: true } } } } } });

const preparar = node({ type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Preparar envio', parameters: { mode: 'runOnceForAllItems', jsCode: "const p = $('Próximo da fila').first().json;\nconst cfg = $('Config Evolution').first().json;\nconst r = $input.first().json;\nconst lista = Array.isArray(r.body) ? r.body : [];\nconst achado = lista.find(x => x && (x.number === p.telefone || String(x.jid || '').startsWith(p.telefone))) || lista[0];\n// só pula quando a Evolution respondeu e disse que não existe; se a checagem falhar, tenta enviar\nconst semWhatsapp = r.statusCode === 200 && achado && achado.exists === false;\nconst numero = achado && achado.exists && achado.jid ? String(achado.jid).split('@')[0] : p.telefone;\nconst midia = !!p.midia_url;\nconst url = cfg.base_url + (midia ? '/message/sendMedia/' : '/message/sendText/') + cfg.instancia;\nconst body = midia\n  ? { number: numero, mediatype: p.midia_tipo || 'image', media: p.midia_url, caption: p.mensagem, delay: p.digitando_ms }\n  : { number: numero, text: p.mensagem, delay: p.digitando_ms, linkPreview: false };\nreturn [{ json: { envio_id: p.envio_id, sem_whatsapp: !!semWhatsapp, url, body } }];" } } });

const semZap = ifElse({ version: 2.2, config: { name: 'Número sem WhatsApp?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr('{{ $json.sem_whatsapp === true }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });

const pular = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Marcar sem WhatsApp', credentials: supa,
    parameters: { method: 'POST', url: SUPA + 'lis_disparo_resultado', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: KEY, sendBody: true, specifyBody: 'json',
      jsonBody: expr('{{ JSON.stringify({ p_envio_id: $json.envio_id, p_ok: false, p_sem_whatsapp: true }) }}'), options: { timeout: 20000 } } } });

// cada cliente recebe um texto escrito de outro jeito (mesmo conteúdo), para o WhatsApp não ver mensagens iguais em massa
const modelo = languageModel({ type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', version: 1.3,
  config: { name: 'OpenAI', credentials: { openAiApi: newCredential('LIS OpenAI') },
    parameters: { model: { __rl: true, mode: 'list', value: 'gpt-5.4-mini' }, options: { reasoningEffort: 'low', timeout: 60000, maxRetries: 2 } } } });
const reescrever = node({ type: '@n8n/n8n-nodes-langchain.agent', version: 3.1,
  config: { name: 'Reescrever mensagem', onError: 'continueRegularOutput',
    parameters: { promptType: 'define',
      text: expr("{{ $('Próximo da fila').first().json.mensagem }}"),
      options: { systemMessage: "Você reescreve mensagens de WhatsApp do Studio Lis Cazais (Salvador) para clientes antigas. A mesma mensagem vai para muitas clientes, então cada versão precisa sair escrita de um jeito diferente: troque a saudação, a ordem das frases, as palavras e os emojis. Mantenha exatamente o mesmo conteúdo: o nome da cliente, serviços, preços, datas, horários, links e qualquer oferta, sem inventar nem tirar nada. Mantenha o tom carinhoso e natural de conversa, o mesmo tamanho aproximado e as quebras de linha. Se houver uma frase final dizendo para responder SAIR, copie essa frase sem mudar nada. Responda SOMENTE com o texto da mensagem.", maxIterations: 1 } },
    subnodes: { model: modelo } } });

const ajustar = node({ type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Ajustar texto', parameters: { mode: 'runOnceForAllItems', jsCode: "const prep = $('Preparar envio').first().json;\nconst original = String($('Próximo da fila').first().json.mensagem || '');\nlet texto = String($input.first().json.output || '').trim();\nif (texto) {\n// a linha do SAIR nunca pode sumir\nconst partes = original.split('\\n\\n');\nconst sair = partes[partes.length - 1];\nif (/SAIR/.test(sair) && !/SAIR/.test(texto)) texto = texto + '\\n\\n' + sair;\n}\n// IA falhou ou fugiu do tamanho: manda o texto original\nif (texto.length < original.length * 0.5 || texto.length > original.length * 1.8) texto = original;\nconst body = Object.assign({}, prep.body);\nif ('caption' in body) body.caption = texto; else body.text = texto;\nreturn [{ json: { envio_id: prep.envio_id, url: prep.url, body, texto } }];" } } });

const enviar = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Enviar no WhatsApp', credentials: evo,
    parameters: { method: 'POST', url: expr('{{ $json.url }}'), authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'),
      options: { timeout: 60000, response: { response: { fullResponse: true, neverError: true } } } } } });

const ler = node({ type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Ler resposta', parameters: { mode: 'runOnceForAllItems', jsCode: "const r = $input.first().json;\nconst id = r.body && r.body.key && r.body.key.id;\nconst ok = r.statusCode >= 200 && r.statusCode < 300 && !!id;\nconst msg = r.body && (r.body.response && r.body.response.message || r.body.message || r.body.error);\nreturn [{ json: { p_envio_id: $('Preparar envio').first().json.envio_id, p_ok: ok, p_wa_message_id: id || null,\n  p_mensagem: $('Ajustar texto').first().json.texto,\n  p_erro: ok ? null : ('HTTP ' + r.statusCode + ': ' + (typeof msg === 'string' ? msg : JSON.stringify(msg || r.body || '')).slice(0, 250)) } }];" } } });

const gravar = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Gravar resultado', credentials: supa,
    parameters: { method: 'POST', url: SUPA + 'lis_disparo_resultado', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: KEY, sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json) }}'), options: { timeout: 20000 } } } });

export default workflow('lis-disparos', 'LIS · Disparos')
  .add(cada).to(proximo).to(temEnvio.onTrue(cfg.to(conferir).to(preparar).to(semZap
    .onTrue(pular)
    .onFalse(reescrever.to(ajustar).to(enviar).to(ler).to(gravar)))));
