import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

// CRM pede a mídia (imagem, áudio, vídeo, documento) de uma mensagem do WhatsApp para mostrar na conversa.
const supa = { httpHeaderAuth: { id: '0nRnK7SaYW8EmcuZ', name: 'LIS Supabase' } };
const evo = { httpHeaderAuth: { id: 'AkF2dDowD9bxSxFa', name: 'LIS Evolution' } };
const KEY = { parameters: [{ name: 'apikey', value: 'sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR' }] };

const webhook = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'CRM pede mídia', parameters: { httpMethod: 'POST', path: 'lis-crm-midia-q7v4m1', responseMode: 'responseNode', options: { allowedOrigins: '*' } } } });

const login = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Validar login do CRM',
    parameters: { method: 'POST', url: 'https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/is_equipe',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: 'sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR' }, { name: 'Authorization', value: expr("{{ $('CRM pede mídia').item.json.headers.authorization || '' }}") }] },
      sendBody: true, specifyBody: 'json', jsonBody: '{}',
      options: { timeout: 15000, response: { response: { neverError: true, responseFormat: 'text', outputPropertyName: 'data' } } } } } });

const ok = ifElse({ version: 2.2, config: { name: 'Login válido e id preenchido?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr("{{ String($json.data).trim() === 'true' && String($('CRM pede mídia').item.json.body?.wa_id || '').trim().length > 0 }}"), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });

// Dados de download guardados quando a mensagem chegou (o Evolution não guarda o conteúdo das conversas).
const dados = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Dados da mídia', credentials: supa,
    parameters: { method: 'POST', url: 'https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/lis_midia', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: KEY, sendBody: true, specifyBody: 'json',
      jsonBody: expr("{{ JSON.stringify({ p_wa_message_id: String($('CRM pede mídia').item.json.body.wa_id) }) }}"),
      options: { timeout: 20000, response: { response: { neverError: true, responseFormat: 'text', outputPropertyName: 'midia_txt' } } } } } });

const cfg = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Config Evolution', credentials: supa,
    parameters: { method: 'POST', url: 'https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/sdr_evo_config', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: KEY, sendBody: true, specifyBody: 'json', jsonBody: '{}', options: { timeout: 20000 } } } });

const baixar = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Baixar mídia', credentials: evo,
    parameters: { method: 'POST', url: expr('{{ $json.base_url }}/chat/getBase64FromMediaMessage/{{ $json.instancia }}'), authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json',
      jsonBody: expr("{{ (() => { const b = $('CRM pede mídia').item.json.body; let d = null; try { d = JSON.parse($('Dados da mídia').item.json.midia_txt); } catch (e) {} const message = d && d.chave ? { key: d.chave, message: d.midia } : { key: { id: String(b.wa_id) } }; return JSON.stringify({ message, convertToMp4: b.tipo === 'audio' }); })() }}"),
      options: { timeout: 60000, response: { response: { fullResponse: true, neverError: true } } } } } });

const resp = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.1, config: { name: 'Responder ao CRM',
  parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify($json.statusCode < 300 && $json.body?.base64 ? { ok: true, mimetype: $json.body.mimetype || '', base64: $json.body.base64 } : { ok: false, error: 'Mídia não disponível.' }) }}"), options: {} } } });

const negado = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.1, config: { name: 'Responder: não autorizado',
  parameters: { respondWith: 'json', responseBody: '{"ok":false,"error":"Sessão inválida."}', options: { responseCode: 401 } } } });

export default workflow('lis-crm-midia', 'LIS · CRM Mídia')
  .add(webhook).to(login).to(ok.onTrue(dados.to(cfg).to(baixar).to(resp)).onFalse(negado));
