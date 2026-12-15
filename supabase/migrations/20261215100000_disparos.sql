-- Disparos (campanhas para clientes frias) com proteções para o número não ser bloqueado:
-- intervalo aleatório entre mensagens, pausa a cada lote, limite por dia (somando todas as campanhas),
-- só dentro do horário/dias escolhidos, variações de texto por cliente, pula quem pediu para sair,
-- quem está conversando agora e quem recebeu disparo há pouco, e pausa sozinho se der erro seguido.
-- O envio é feito pelo n8n (LIS · Disparos), que chama lis_disparo_proximo / lis_disparo_resultado.

alter table public.leads add column if not exists nao_perturbe boolean not null default false;
alter table public.leads add column if not exists nao_perturbe_em timestamptz;

create table if not exists public.campanhas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  mensagem text not null,                      -- aceita {nome} e variações {Oi|Olá|Oie}
  midia_url text,
  midia_tipo text check (midia_tipo in ('image','video')),
  status text not null default 'rascunho' check (status in ('rascunho','agendada','enviando','pausada','concluida','cancelada')),
  inicio_em timestamptz not null default now(),
  janela_inicio time not null default '09:00',
  janela_fim time not null default '19:00',
  dias_semana int[] not null default '{1,2,3,4,5,6}',   -- 0 = domingo
  delay_min_seg int not null default 60 check (delay_min_seg >= 20),
  delay_max_seg int not null default 180,
  lote int not null default 10 check (lote >= 1),
  pausa_lote_min int not null default 15 check (pausa_lote_min >= 0),
  limite_dia int not null default 40 check (limite_dia between 1 and 300),
  max_erros_seguidos int not null default 5 check (max_erros_seguidos >= 1),
  erros_seguidos int not null default 0,
  proximo_envio_em timestamptz,
  pausa_motivo text,
  criado_por text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (delay_max_seg >= delay_min_seg),
  check (janela_fim > janela_inicio)
);

create table if not exists public.campanha_envios (
  id uuid primary key default gen_random_uuid(),
  campanha_id uuid not null references public.campanhas(id) on delete cascade,
  telefone text not null,
  nome text,
  ordem int not null,
  lead_id uuid references public.leads(id) on delete set null,
  status text not null default 'pendente' check (status in ('pendente','enviando','enviado','erro','ignorado')),
  motivo text,
  mensagem text,
  wa_message_id text,
  enviado_em timestamptz,
  respondeu_em timestamptz,
  created_at timestamptz not null default now(),
  unique (campanha_id, telefone)
);
create index if not exists campanha_envios_fila_idx on public.campanha_envios(campanha_id, status, ordem);
create index if not exists campanha_envios_lead_idx on public.campanha_envios(lead_id);
create index if not exists campanha_envios_enviado_idx on public.campanha_envios(enviado_em) where status = 'enviado';

drop trigger if exists campanhas_touch on public.campanhas;
create trigger campanhas_touch before update on public.campanhas for each row execute function public.tg_touch_updated_at();

alter table public.campanhas enable row level security;
alter table public.campanha_envios enable row level security;
drop policy if exists equipe_all on public.campanhas;
drop policy if exists equipe_all on public.campanha_envios;
create policy equipe_all on public.campanhas for all to authenticated using (public.is_equipe()) with check (public.is_equipe());
create policy equipe_all on public.campanha_envios for all to authenticated using (public.is_equipe()) with check (public.is_equipe());
grant select, insert, update, delete on public.campanhas, public.campanha_envios to authenticated;
alter publication supabase_realtime add table public.campanhas, public.campanha_envios;

-- {nome} vira o primeiro nome; {a|b|c} vira uma das opções, sorteada para cada cliente
create or replace function public.lis_render_mensagem(p_texto text, p_nome text) returns text
language plpgsql volatile set search_path = '' as $$
declare v text := coalesce(p_texto, ''); m text[]; opts text[]; n text;
begin
  n := initcap(split_part(trim(coalesce(p_nome, '')), ' ', 1));
  v := replace(replace(v, '{nome}', n), '{Nome}', n);
  if n = '' then v := regexp_replace(v, '\s+([,!.?])', '\1', 'g'); end if;  -- "Oi , tudo bem" → "Oi, tudo bem"
  loop
    m := regexp_match(v, '\{([^{}]*\|[^{}]*)\}');
    exit when m is null;
    opts := string_to_array(m[1], '|');
    v := overlay(v placing trim(opts[1 + floor(random() * array_length(opts, 1))::int])
                 from strpos(v, '{' || m[1] || '}') for length(m[1]) + 2);
  end loop;
  return v;
end $$;

-- próximo envio da fila (ou nada, se não for hora); chamado pelo n8n a cada minuto
create or replace function public.lis_disparo_proximo() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.campanhas; e public.campanha_envios; v_local timestamp := now() at time zone 'America/Bahia';
        v_hoje int; v_lead public.leads; v_pular text; v_msg text; v_tent int := 0; v_amanha timestamptz;
begin
  perform public.lis_exigir_n8n();
  if coalesce(public.cfg('disparos_ativos'), 'true') <> 'true' then return jsonb_build_object('ok', false, 'motivo', 'desligado'); end if;

  select * into c from public.campanhas
   where status in ('agendada','enviando') and inicio_em <= now() and coalesce(proximo_envio_em, '-infinity') <= now()
     and extract(dow from v_local)::int = any(dias_semana)
     and v_local::time >= janela_inicio and v_local::time < janela_fim
   order by inicio_em limit 1 for update skip locked;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'fora_do_horario_ou_sem_campanha'); end if;

  -- limite por dia soma todas as campanhas (o que importa para o WhatsApp é o total do número)
  select count(*) into v_hoje from public.campanha_envios
   where status = 'enviado' and (enviado_em at time zone 'America/Bahia')::date = v_local::date;
  if v_hoje >= c.limite_dia then
    v_amanha := ((v_local::date + 1) + c.janela_inicio) at time zone 'America/Bahia';
    update public.campanhas set proximo_envio_em = v_amanha where id = c.id;
    return jsonb_build_object('ok', false, 'motivo', 'limite_do_dia');
  end if;

  loop
    v_tent := v_tent + 1;
    select * into e from public.campanha_envios where campanha_id = c.id and status = 'pendente'
     order by ordem limit 1 for update skip locked;
    if not found then
      if not exists (select 1 from public.campanha_envios where campanha_id = c.id and status = 'enviando') then
        update public.campanhas set status = 'concluida', proximo_envio_em = null where id = c.id;
      end if;
      return jsonb_build_object('ok', false, 'motivo', 'fila_vazia');
    end if;

    select * into v_lead from public.leads where phone = e.telefone;
    v_pular := case
      when v_lead.nao_perturbe then 'Pediu para não receber mensagens'
      when v_lead.last_inbound_at > now() - interval '3 days' then 'Está conversando agora'
      when v_lead.stage in ('aguardando_sinal','agendado') then 'Já tem horário marcado'
      when exists (select 1 from public.campanha_envios x where x.telefone = e.telefone and x.status = 'enviado'
                    and x.enviado_em > now() - interval '7 days') then 'Recebeu outro disparo nos últimos 7 dias'
    end;
    exit when v_pular is null;
    update public.campanha_envios set status = 'ignorado', motivo = v_pular, lead_id = v_lead.id where id = e.id;
    if v_tent >= 25 then return jsonb_build_object('ok', false, 'motivo', 'muitos_ignorados'); end if;
  end loop;

  v_msg := public.lis_render_mensagem(c.mensagem, coalesce(e.nome, v_lead.name, v_lead.whatsapp_name));
  update public.campanha_envios set status = 'enviando', mensagem = v_msg where id = e.id;
  -- trava a campanha até o resultado chegar (se o n8n cair, libera em 10 min)
  update public.campanhas set status = 'enviando', proximo_envio_em = now() + interval '10 minutes' where id = c.id;

  return jsonb_build_object('ok', true, 'envio_id', e.id, 'campanha_id', c.id, 'telefone', e.telefone,
    'mensagem', v_msg, 'midia_url', c.midia_url, 'midia_tipo', c.midia_tipo,
    'digitando_ms', 2500 + floor(random() * 5500)::int);
end $$;

-- resultado do envio: grava na conversa, calcula o próximo horário e pausa se der erro seguido
create or replace function public.lis_disparo_resultado(p_envio_id uuid, p_ok boolean, p_wa_message_id text default null,
                                                       p_erro text default null, p_sem_whatsapp boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.campanha_envios; c public.campanhas; v_lead uuid; v_enviados int; v_prox timestamptz;
begin
  perform public.lis_exigir_n8n();
  select * into e from public.campanha_envios where id = p_envio_id for update;
  if not found or e.status <> 'enviando' then return jsonb_build_object('ok', false, 'motivo', 'envio_invalido'); end if;
  select * into c from public.campanhas where id = e.campanha_id for update;

  if p_sem_whatsapp then
    update public.campanha_envios set status = 'ignorado', motivo = 'Número sem WhatsApp' where id = e.id;
    update public.campanhas set proximo_envio_em = now() + interval '20 seconds' where id = c.id;
  elsif p_ok then
    insert into public.leads(phone, name, source) values (e.telefone, nullif(trim(e.nome), ''), 'disparo')
    on conflict (phone) do update set name = coalesce(public.leads.name, excluded.name)
    returning id into v_lead;
    insert into public.messages(lead_id, direction, sender, type, content, wa_message_id)
    values (v_lead, 'out', 'equipe', case when c.midia_url is not null then coalesce(c.midia_tipo, 'image') else 'text' end,
            '[Disparo: ' || c.nome || '] ' || e.mensagem, nullif(p_wa_message_id, ''));
    update public.campanha_envios set status = 'enviado', enviado_em = now(), wa_message_id = nullif(p_wa_message_id, ''), lead_id = v_lead
     where id = e.id;
    select count(*) into v_enviados from public.campanha_envios where campanha_id = c.id and status = 'enviado';
    v_prox := now() + make_interval(secs => c.delay_min_seg + floor(random() * (c.delay_max_seg - c.delay_min_seg + 1)));
    if v_enviados % c.lote = 0 then v_prox := v_prox + make_interval(mins => c.pausa_lote_min); end if;
    update public.campanhas set erros_seguidos = 0, proximo_envio_em = v_prox where id = c.id;
  else
    update public.campanha_envios set status = 'erro', motivo = left(coalesce(p_erro, 'Falha no envio'), 300) where id = e.id;
    update public.campanhas set erros_seguidos = erros_seguidos + 1,
           proximo_envio_em = now() + make_interval(secs => c.delay_max_seg),
           status = case when erros_seguidos + 1 >= max_erros_seguidos then 'pausada' else status end,
           pausa_motivo = case when erros_seguidos + 1 >= max_erros_seguidos
                               then 'Pausado sozinho: ' || (erros_seguidos + 1) || ' erros seguidos. Confira a conexão do WhatsApp em Configurações antes de retomar.'
                               else pausa_motivo end
     where id = c.id;
  end if;

  if not exists (select 1 from public.campanha_envios where campanha_id = c.id and status in ('pendente','enviando')) then
    update public.campanhas set status = 'concluida', proximo_envio_em = null where id = c.id and status in ('agendada','enviando');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- resposta da cliente: marca na campanha e, se pedir para sair, não recebe mais disparos
create or replace function public.tg_disparo_resposta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.direction = 'in' then
    update public.campanha_envios set respondeu_em = new.created_at
     where lead_id = new.lead_id and status = 'enviado' and respondeu_em is null and enviado_em > now() - interval '30 days';
    if found and lower(trim(regexp_replace(coalesce(new.content, ''), '[[:punct:]]', '', 'g')))
         ~ '^(sair|parar|pare|stop|remover|me remove|me tira|cancelar|descadastrar|nao quero|não quero|nao quero mais|não quero mais|nao quero receber|não quero receber)$' then
      update public.leads set nao_perturbe = true, nao_perturbe_em = now() where id = new.lead_id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists messages_disparo_resposta on public.messages;
create trigger messages_disparo_resposta after insert on public.messages for each row execute function public.tg_disparo_resposta();

revoke all on function public.lis_disparo_proximo(), public.lis_disparo_resultado(uuid, boolean, text, text, boolean) from public;
grant execute on function public.lis_disparo_proximo(), public.lis_disparo_resultado(uuid, boolean, text, text, boolean) to anon, service_role;

insert into public.config_bot (chave, valor) values ('disparos_ativos', 'true') on conflict (chave) do nothing;
