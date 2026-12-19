import { supabase } from "./supabase";

async function cfg(chave: string): Promise<string> {
  const { data } = await supabase.from("config_bot").select("valor").eq("chave", chave).maybeSingle();
  return (data?.valor as string) || "";
}

/** Chama um webhook do n8n com o token do usuário logado (o n8n valida o login). */
export async function callN8n<T = Record<string, unknown>>(chave: string, body: object): Promise<T & { error?: string }> {
  const [{ data: sess }, url] = await Promise.all([supabase.auth.getSession(), cfg(chave)]);
  if (!url) return { error: `Webhook do n8n não configurado (${chave}).` } as T & { error?: string };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.session?.access_token ?? ""}` },
      body: JSON.stringify(body),
    });
    if (res.status === 401) return { error: "Sessão inválida. Saia e entre de novo." } as T & { error?: string };
    return (await res.json()) as T & { error?: string };
  } catch {
    return { error: "Não foi possível falar com o n8n. Verifique se o workflow está ativo." } as T & { error?: string };
  }
}

export function sendTeamMessage(leadId: string, texto: string) {
  return callN8n<{ ok?: boolean }>("n8n_webhook_crm_enviar_url", { lead_id: leadId, texto });
}

// Busca a mídia de uma mensagem (via n8n → Evolution). Guarda em memória para não baixar de novo.
const midias = new Map<string, Promise<{ url?: string; mimetype?: string; error?: string }>>();
export function fetchMedia(waId: string, tipo: string) {
  let p = midias.get(waId);
  if (!p) {
    p = callN8n<{ ok?: boolean; mimetype?: string; base64?: string }>("n8n_webhook_crm_midia_url", { wa_id: waId, tipo }).then((r) => {
      if (!r.ok || !r.base64) { midias.delete(waId); return { error: r.error || "Mídia não disponível." }; }
      const mimetype = (r.mimetype || "application/octet-stream").split(";")[0];
      const bin = atob(r.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { url: URL.createObjectURL(new Blob([bytes], { type: mimetype })), mimetype };
    });
    midias.set(waId, p);
  }
  return p;
}

export async function markSeen(leadId: string) {
  await supabase.from("leads").update({ team_seen_at: new Date().toISOString() }).eq("id", leadId);
}

export async function myEmail() {
  const { data } = await supabase.auth.getUser();
  return data.user?.email ?? "equipe";
}

export async function returnToAi(leadId: string) {
  await supabase.rpc("sdr_return_to_ai", { p_lead_id: leadId, p_by: await myEmail() });
}

export async function takeOver(leadId: string) {
  await supabase.rpc("crm_assumir", { p_lead_id: leadId });
}
