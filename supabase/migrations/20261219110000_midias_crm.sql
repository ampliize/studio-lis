-- Mídias no CRM: o Evolution não guarda o conteúdo das mensagens de conversa
-- (message = null), então não consegue baixar a mídia depois. Guardamos aqui,
-- quando a mensagem chega, só os dados para baixar de novo (url, mediaKey...),
-- sem o arquivo nem a miniatura.

create table if not exists public.lis_midias (
  wa_message_id text primary key,
  tipo text not null,
  chave jsonb not null,
  midia jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.lis_midias enable row level security;

create or replace function public.lis_salvar_midia(p_wa_message_id text, p_tipo text, p_chave jsonb, p_midia jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lis_exigir_n8n();
  insert into public.lis_midias(wa_message_id, tipo, chave, midia)
  values (p_wa_message_id, p_tipo, p_chave, p_midia)
  on conflict (wa_message_id) do nothing;
end $$;

create or replace function public.lis_midia(p_wa_message_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.lis_exigir_n8n();
  return (select jsonb_build_object('tipo', tipo, 'chave', chave, 'midia', midia)
            from public.lis_midias where wa_message_id = p_wa_message_id);
end $$;

revoke all on function public.lis_salvar_midia(text, text, jsonb, jsonb) from public;
revoke all on function public.lis_midia(text) from public;
grant execute on function public.lis_salvar_midia(text, text, jsonb, jsonb) to anon, service_role;
grant execute on function public.lis_midia(text) to anon, service_role;

insert into public.config_bot(chave, valor)
values ('n8n_webhook_crm_midia_url', 'https://n8n-n8n.dgwpoe.easypanel.host/webhook/lis-crm-midia-q7v4m1')
on conflict (chave) do update set valor = excluded.valor;
