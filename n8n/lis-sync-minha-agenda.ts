import { workflow, node, trigger, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Lê os horários ocupados do app Minha Agenda (onde a Lis marca) e grava como bloqueios no Supabase.
// API interna do app (não oficial): login em /oauth/token (token ~30 dias, guardado no staticData) e GET /appointments/weeklyAgenda.
// Credencial "LIS Minha Agenda login" (Custom Auth), preenchida no n8n:
//   {"headers":{"Authorization":"Basic <do app>"},"qs":{"username":"<e-mail da Lis>","password":"<senha>"}}
const supa = { httpHeaderAuth: { id: '0nRnK7SaYW8EmcuZ', name: 'LIS Supabase' } };
const login = { httpCustomAuth: newCredential('LIS Minha Agenda login') };
const API = 'https://api.minhaagendaapp.com.br';
const LIS_ID = '879400'; // employeeId da Lis no app

const cada10 = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2,
  config: { name: 'A cada 10 minutos', parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 10 }] } } } });

const verToken = node({ type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Ver token', parameters: { mode: 'runOnceForAllItems', jsCode: "const s = $getWorkflowStaticData('global');\n// renova 1 dia antes de vencer\nreturn [{ json: { precisa: !s.token || !s.expira || s.expira < Date.now() + 86400000 } }];" } } });

const temToken = ifElse({ version: 2.2, config: { name: 'Precisa entrar?', parameters: { conditions: {
  options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' },
  conditions: [{ leftValue: expr('{{ $json.precisa }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }],
  combinator: 'and' } } } });

const entrar = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Entrar no Minha Agenda', credentials: login,
    parameters: { method: 'POST', url: API + '/oauth/token', authentication: 'genericCredentialType', genericAuthType: 'httpCustomAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'Accept', value: 'application/json' }, { name: 'APP_IS_WEB', value: 'true' }] },
      // tudo na URL: o Custom Auth do n8n descarta o corpo form-urlencoded ("Missing grant type")
      sendQuery: true, queryParameters: { parameters: [{ name: 'isWeb', value: 'true' }, { name: 'grant_type', value: 'password' }] },
      options: { timeout: 20000 } } } });

const semanas = node({ type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Token e semanas', parameters: { mode: 'runOnceForAllItems', jsCode: "const s = $getWorkflowStaticData('global');\nconst r = $input.first().json;\nif (r.access_token) { s.token = r.access_token; s.expira = Date.now() + (Number(r.expires_in) || 86400) * 1000; }\nif (!s.token) throw new Error('Minha Agenda: login sem access_token');\n// semanas de domingo a sábado, como o app usa\nconst hoje = DateTime.now().setZone('America/Bahia').startOf('day');\nconst dom = hoje.minus({ days: hoje.weekday % 7 });\nreturn Array.from({ length: 5 }, (_, i) => ({ json: {\n  startOfWeek: dom.plus({ weeks: i }).toISODate(), endOfWeek: dom.plus({ weeks: i, days: 6 }).toISODate(), token: s.token } }));" } } });

const agenda = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Agenda da semana',
    parameters: { method: 'GET', url: API + '/appointments/weeklyAgenda',
      sendQuery: true, queryParameters: { parameters: [
        { name: 'startOfWeek', value: expr('{{ $json.startOfWeek }}') }, { name: 'endOfWeek', value: expr('{{ $json.endOfWeek }}') },
        { name: 'employeeId', value: LIS_ID }, { name: 'fetchComandas', value: 'true' }] },
      sendHeaders: true, headerParameters: { parameters: [
        { name: 'Authorization', value: expr('Bearer {{ $json.token }}') }, { name: 'APP_IS_WEB', value: 'true' }, { name: 'Accept', value: 'application/json' }] },
      options: { timeout: 30000, response: { response: { fullResponse: true, neverError: true } } } } } });

const juntar = node({ type: 'n8n-nodes-base.code', version: 2,
  config: { name: 'Juntar horários', parameters: { mode: 'runOnceForAllItems', jsCode: "const sem = $('Token e semanas').all().map(i => i.json);\nconst resp = $input.all().map(i => i.json);\nif (resp.some(r => r.statusCode === 401 || r.statusCode === 403)) {\n  // token recusado (senha trocada ou sessão revogada): entra de novo na próxima rodada\n  const s = $getWorkflowStaticData('global'); delete s.token; delete s.expira;\n  return [];\n}\nconst ruim = resp.find(r => r.statusCode !== 200 || !Array.isArray(r.body && r.body.appointments));\n// sem lista válida não sincroniza: apagar bloqueios por causa de uma resposta vazia liberaria horários ocupados\nif (ruim) throw new Error('Minha Agenda respondeu ' + ruim.statusCode + ': ' + JSON.stringify(ruim.body).slice(0, 300));\nconst itens = resp.flatMap(r => r.body.appointments).map(a => ({\n  id: a.id, date: a.date, startTime: a.startTime, endTime: a.endTime, duration: a.duration, slotBlocker: a.slotBlocker,\n  cliente: a.customerName || (a.customer && a.customer.name) || null,\n  servico: a.slotBlocker ? (a.comments || null) : (a.serviceName || (a.service && a.service.name) || null) }));\nreturn [{ json: { p_de: sem[0].startOfWeek, p_ate: sem[sem.length - 1].endOfWeek, p_itens: itens } }];" } } });

const gravar = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: { name: 'Gravar bloqueios', credentials: supa,
    parameters: { method: 'POST', url: 'https://neeffqfzbvxqxfwoftbl.supabase.co/rest/v1/rpc/lis_sync_minha_agenda', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [{ name: 'apikey', value: 'sb_publishable_iS93zT12uBq55epPufA5vQ_gphipgIR' }] },
      sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json) }}'), options: { timeout: 20000 } } } });

export default workflow('lis-sync-minha-agenda', 'LIS · Sincronizar Minha Agenda')
  .add(cada10).to(verToken).to(temToken
    .onTrue(entrar.to(semanas.to(agenda).to(juntar).to(gravar)))
    .onFalse(semanas));
