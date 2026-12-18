"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";
import { fmtPhone } from "@/lib/labels";

type Status = {
  instance?: string; webhook?: string | null; exists?: boolean;
  state?: "open" | "close" | "connecting" | "nao_criada" | "erro"; number?: string | null; profileName?: string | null;
  error?: string;
};

// O CRM não guarda nenhuma chave secreta: ele chama um webhook do n8n (URL salva em config_bot),
// e o n8n fala com a Evolution usando a credencial dele. O n8n valida o login pelo token do Supabase.
async function api(method: "GET" | "POST", body?: object) {
  const [{ data: sess }, { data: cfg }] = await Promise.all([
    supabase.auth.getSession(),
    supabase.from("config_bot").select("valor").eq("chave", "n8n_webhook_whatsapp_url").maybeSingle(),
  ]);
  const url = (cfg?.valor as string) || "";
  if (!url) return { error: "Webhook do n8n ainda não configurado (n8n_webhook_whatsapp_url)." };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.session?.access_token ?? ""}` },
      body: JSON.stringify(method === "GET" ? { action: "status" } : body),
    });
    if (res.status === 401) return { error: "Sessão inválida. Saia e entre de novo." };
    return await res.json();
  } catch {
    return { error: "Não foi possível falar com o n8n. Verifique se o workflow de conexão está ativo." };
  }
}

export default function ConfigPage() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const [st, setSt] = useState<Status | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [pairing, setPairing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const qrTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    const s: Status = await api("GET");
    setSt(s);
    if (s.state === "open") {
      setQr(null); setPairing(null);
      if (qrTimer.current) { clearInterval(qrTimer.current); qrTimer.current = null; }
    }
    return s;
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // enquanto o QR estiver na tela, verifica a conexão a cada 3 s
  useEffect(() => {
    if (!qr) return;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [qr, refresh]);

  useEffect(() => () => { if (qrTimer.current) clearInterval(qrTimer.current); }, []);

  async function genQr() {
    setBusy(true); setMsg("");
    const r = await api("POST", { action: "connect" });
    setBusy(false);
    if (r.error) { setMsg(r.error); return; }
    if (r.connected) { refresh(); return; }
    setQr(r.qr); setPairing(r.pairingCode);
    // o QR do WhatsApp expira em ~40 s: gera outro a cada 30 s
    if (qrTimer.current) clearInterval(qrTimer.current);
    qrTimer.current = setInterval(async () => {
      const n = await api("POST", { action: "connect" });
      if (n.connected) { refresh(); return; }
      if (n.qr) { setQr(n.qr); setPairing(n.pairingCode); }
    }, 30000);
    refresh();
  }

  async function logout() {
    if (!confirm("Desconectar o WhatsApp? A Laura para de atender até conectar de novo.")) return;
    setBusy(true);
    await api("POST", { action: "logout" });
    setBusy(false); setQr(null); refresh();
  }

  async function fixWebhook() {
    setBusy(true);
    const r = await api("POST", { action: "webhook" });
    setBusy(false);
    setMsg(r.ok ? "Webhook do agente configurado." : r.error ?? "Não foi possível configurar o webhook.");
  }

  const connected = st?.state === "open";

  return (
    <>
      <div className="page-head"><h1>Configurações</h1></div>

      <div className="grid two" style={{ marginBottom: 16 }}>
        <div className="card">
          <h3>WhatsApp do atendimento</h3>
          {!st ? <div className="muted">Verificando conexão…</div> : st.error ? (
            <div style={{ color: "var(--danger)" }}>{st.error}</div>
          ) : (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <span className="dot" style={{ background: connected ? "var(--c-green)" : st.state === "connecting" ? "var(--c-amber)" : "var(--c-red)", width: 10, height: 10 }} />
                <b>{connected ? "Conectado" : st.state === "connecting" ? "Aguardando leitura do QR Code" : "Desconectado"}</b>
              </div>

              {connected ? (
                <>
                  <dl className="fields" style={{ marginBottom: 16 }}>
                    <dt>Número</dt><dd>{st.number ? fmtPhone(st.number) : "—"}</dd>
                    <dt>Perfil</dt><dd>{st.profileName ?? "—"}</dd>
                    <dt>Instância</dt><dd>{st.instance}</dd>
                  </dl>
                  <p className="muted">A Laura está recebendo e respondendo as mensagens deste número.</p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button className="btn" disabled={busy} onClick={fixWebhook}>Reconfigurar webhook do agente</button>
                    <button className="btn danger" disabled={busy} onClick={logout}>Desconectar</button>
                  </div>
                </>
              ) : qr ? (
                <div style={{ textAlign: "center" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`} alt="QR Code do WhatsApp"
                       style={{ width: 260, height: 260, background: "#fff", padding: 8, borderRadius: 12 }} />
                  <ol style={{ textAlign: "left", maxWidth: 360, margin: "12px auto" }}>
                    <li>Abra o WhatsApp no celular do número de atendimento.</li>
                    <li>Toque em <b>Configurações → Aparelhos conectados → Conectar aparelho</b>.</li>
                    <li>Aponte a câmera para este QR Code.</li>
                  </ol>
                  {pairing && <p className="muted">Ou use o código de pareamento: <b>{pairing}</b></p>}
                  <p className="muted" style={{ fontSize: 12 }}>O QR Code é renovado automaticamente a cada 30 segundos.</p>
                </div>
              ) : (
                <>
                  <p className="muted">Conecte o WhatsApp do studio (71 99161-6280) para a Laura atender as clientes.</p>
                  <button className="btn primary" disabled={busy} onClick={genQr}>{busy ? "Gerando…" : "Gerar QR Code"}</button>
                </>
              )}
            </>
          )}
          {msg && <p style={{ marginTop: 12 }}>{msg}</p>}
        </div>

        <div className="card">
          <h3>Como funciona</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Depois de conectado, toda mensagem que chegar neste WhatsApp vai para a Laura, que atende no horário definido abaixo (ia_hora_inicio e ia_hora_fim), explica os procedimentos, passa valores e agenda. Fora desse horário ela responde no dia seguinte às 8h.
          </p>
          <p className="muted">
            Se você responder uma cliente pelo celular, a Laura pausa naquela conversa e volta sozinha depois de 3 horas sem mensagem sua (ou na hora, com “Devolver para a Laura”). Para testar antes de liberar para todas, preencha numeros_teste abaixo.
          </p>
          <p className="muted">Mantenha o celular com internet. Se o WhatsApp desconectar, gere um novo QR Code aqui.</p>
        </div>
      </div>
      <Treinamento />
      <Fotos />
      <ConfigEditor />
    </>
  );
}

type Cfg = { chave: string; valor: unknown; descricao: string | null };
// parâmetros técnicos que não aparecem para a equipe
const OCULTOS = ["prompt_regras", "n8n_webhook_atendimento_url", "n8n_webhook_crm_enviar_url", "n8n_webhook_whatsapp_url", "evolution_base_url", "evolution_instancia"];

type Treino = { id: string; quando: string; resposta: string; ativo: boolean; criado_por: string | null; created_at: string };

// A Lis ensina a Laura: cada item vira uma regra com prioridade máxima no atendimento (já vale na próxima mensagem).
function Treinamento() {
  const [itens, setItens] = useState<Treino[]>([]);
  const [quando, setQuando] = useState("");
  const [resposta, setResposta] = useState("");
  const [editando, setEditando] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => {
    supabase.from("treinamento_laura").select("*").order("created_at", { ascending: false }).then(({ data }) => setItens((data as Treino[]) ?? []));
  }, []);
  useEffect(load, [load]);

  async function salvar() {
    if (!quando.trim() || !resposta.trim()) { setMsg("Preencha a situação e o que a Laura deve fazer."); return; }
    const { data: u } = await supabase.auth.getUser();
    const row = { quando: quando.trim(), resposta: resposta.trim() };
    const { error } = editando
      ? await supabase.from("treinamento_laura").update(row).eq("id", editando)
      : await supabase.from("treinamento_laura").insert({ ...row, criado_por: u.user?.email ?? null });
    setMsg(error ? `Erro: ${error.message}` : "Salvo. A Laura já usa isso na próxima mensagem.");
    if (!error) { setQuando(""); setResposta(""); setEditando(null); load(); }
  }
  async function alternar(t: Treino) {
    await supabase.from("treinamento_laura").update({ ativo: !t.ativo }).eq("id", t.id); load();
  }
  async function excluir(t: Treino) {
    if (!confirm("Excluir este ensinamento?")) return;
    await supabase.from("treinamento_laura").delete().eq("id", t.id); load();
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>Treinar a Laura</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Ensine a Laura como você atende. Descreva a situação e o que ela deve fazer ou responder, com as suas palavras.
        Vale na hora, para todas as conversas, e tem prioridade sobre as outras regras.
      </p>
      <div className="grid" style={{ display: "grid", gap: 8 }}>
        <label>Quando acontecer…
          <input style={{ width: "100%" }} placeholder="Ex.: Cliente pergunta se faz depilação a laser" value={quando} onChange={(e) => setQuando(e.target.value)} />
        </label>
        <label>A Laura deve…
          <textarea style={{ width: "100%", minHeight: 90 }} placeholder="Ex.: Dizer que não trabalho com depilação a laser, mas faço depilação com cera, e perguntar qual área ela quer fazer."
            value={resposta} onChange={(e) => setResposta(e.target.value)} />
        </label>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" onClick={salvar}>{editando ? "Salvar alteração" : "Ensinar a Laura"}</button>
          {editando && <button className="btn" onClick={() => { setEditando(null); setQuando(""); setResposta(""); }}>Cancelar</button>}
        </div>
        {msg && <p className="muted">{msg}</p>}
      </div>
      {itens.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="stack plain">
            <thead><tr><th>Quando</th><th>A Laura deve</th><th>Ativo</th><th></th></tr></thead>
            <tbody>
              {itens.map((t) => (
                <tr key={t.id} style={{ opacity: t.ativo ? 1 : 0.5 }}>
                  <td data-label="Quando"><b>{t.quando}</b></td>
                  <td data-label="A Laura deve">{t.resposta}</td>
                  <td data-label="Ativo"><label className="row"><input type="checkbox" checked={t.ativo} onChange={() => alternar(t)} />{t.ativo ? "Sim" : "Não"}</label></td>
                  <td className="actions">
                    <button className="btn" onClick={() => { setEditando(t.id); setQuando(t.quando); setResposta(t.resposta); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Editar</button>
                    <button className="btn" onClick={() => excluir(t)}>Excluir</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ConfigEditor() {
  const [rows, setRows] = useState<Cfg[]>([]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState("");

  const load = useCallback(() => {
    supabase.from("config_bot").select("chave,valor,descricao").order("chave").then(({ data }) => {
      const r = ((data as Cfg[]) ?? []).filter((x) => !OCULTOS.includes(x.chave));
      setRows(r);
      setDraft(Object.fromEntries(r.map((x) => [x.chave, typeof x.valor === "string" ? x.valor : JSON.stringify(x.valor)])));
    });
  }, []);
  useEffect(load, [load]);

  async function save(c: Cfg) {
    const raw = draft[c.chave];
    let valor: unknown = raw;
    if (typeof c.valor !== "string") {
      try { valor = JSON.parse(raw); } catch { setSaved(`Valor inválido em ${c.chave}`); return; }
    }
    const { error } = await supabase.from("config_bot").update({ valor }).eq("chave", c.chave);
    setSaved(error ? `Erro ao salvar ${c.chave}` : `${c.chave} salvo.`);
    load();
  }

  return (
    <div className="card">
      <h3>Parâmetros da Laura e do studio</h3>
      <div className="table-wrap">
        <table className="stack plain">
          <thead><tr><th>Parâmetro</th><th>Valor</th><th></th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.chave}>
                <td style={{ maxWidth: 320 }}><b>{c.chave}</b><div className="muted" style={{ fontSize: 12 }}>{c.descricao}</div></td>
                <td className="full" style={{ minWidth: 260 }}>
                  {String(draft[c.chave] ?? "").length > 60
                    ? <textarea style={{ width: "100%", minHeight: 60 }} value={draft[c.chave] ?? ""} onChange={(e) => setDraft({ ...draft, [c.chave]: e.target.value })} />
                    : <input style={{ width: "100%" }} value={draft[c.chave] ?? ""} onChange={(e) => setDraft({ ...draft, [c.chave]: e.target.value })} />}
                </td>
                <td className="actions"><button className="btn" onClick={() => save(c)}>Salvar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {saved && <p className="muted">{saved}</p>}
    </div>
  );
}

type Midia = { id: string; chave: string; url: string; tipo: string; legenda: string | null; ordem: number; ativo: boolean };
const CHAVES = [
  { k: "tecnicas_sobrancelha", l: "Micro de sobrancelhas · card das técnicas" },
  { k: "brow_lamination", l: "Brow lamination · fotos" }, { k: "design_henna", l: "Design com henna · fotos" },
  { k: "combo_henna_cilios", l: "Combo design com henna + extensão de cílios · fotos" },
  { k: "sobrancelhas", l: "Design de sobrancelhas · fotos" }, { k: "cilios", l: "Extensão de cílios · card das técnicas" },
  { k: "labios", l: "Micro labial · fotos das técnicas" },
  { k: "laser_virilha", l: "Laser · clareamento de virilha" }, { k: "laser_interno_coxas", l: "Laser · clareamento de interno de coxas" },
  { k: "laser_axilas", l: "Laser · clareamento de axilas" }, { k: "laser_outras_regioes", l: "Laser · clareamento de outras regiões" },
  { k: "laser_remocao_micro", l: "Laser · remoção de micro (antes e depois)" }, { k: "laser_remocao_tatuagem", l: "Laser · remoção de tatuagem" },
  { k: "laser_micro_antiga", l: "Laser · card para quem quer remover micro antiga e fazer nova" },
  { k: "laser_manchas", l: "Laser · clareamento de manchas e melasma" }, { k: "laser_peeling", l: "Laser · Peeling de Hollywood" },
  { k: "laser_servicos", l: "Laser · card dos serviços do Laser Day" },
  { k: "laser_animacao_clareamento", l: "Laser · animação do clareamento" }, { k: "laser_animacao_remocao", l: "Laser · animação da remoção de micro" },
  { k: "laser_animacao_tatuagem", l: "Laser · animação da remoção de tatuagem" },
  { k: "laser_tabela", l: "Laser · card de valores" }, { k: "laser_explicacao", l: "Laser · card de como o laser age (clareamento/remoção)" },
  { k: "laser", l: "Laser · geral (sem região)" },
  { k: "depilacao", l: "Depilação" }, { k: "como_chegar", l: "Vídeo de como chegar ao studio" },
  { k: "tabela", l: "Tabela de serviços e combos" }, { k: "manutencao_micro", l: "Manutenção da micro" },
  { k: "cursos", l: "Cursos" }, { k: "politica_agendamento", l: "Política de agendamento" },
  { k: "resultados", l: "Resultados gerais (usado na retomada quando o serviço não tem foto própria)" },
];

function Fotos() {
  const [items, setItems] = useState<Midia[]>([]);
  const [chave, setChave] = useState(CHAVES[0].k);
  const [legenda, setLegenda] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = useCallback(() => { supabase.from("midias").select("*").order("chave").order("ordem").then(({ data }) => setItems((data as Midia[]) ?? [])); }, []);
  useEffect(load, [load]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg("");
    for (const f of Array.from(files)) {
      const path = `${chave}/${Date.now()}-${f.name.replace(/[^a-zA-Z0-9.]/g, "_")}`;
      const up = await supabase.storage.from("midias").upload(path, f, { contentType: f.type });
      if (up.error) { setMsg(up.error.message); continue; }
      const url = supabase.storage.from("midias").getPublicUrl(path).data.publicUrl;
      await supabase.from("midias").insert({ chave, url, tipo: f.type.startsWith("video") ? "video" : "image", legenda: legenda || null, ordem: items.filter((i) => i.chave === chave).length + 1 });
    }
    setBusy(false); setLegenda(""); load();
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>Fotos e vídeos que a Laura envia</h3>
      <p className="muted" style={{ marginTop: 0 }}>A Laura manda até 4 fotos por categoria durante o atendimento e usa as fotos no follow-up de quem parou de responder. No laser, cadastre as fotos por região: ela pergunta a região primeiro e manda só a foto daquela região. Para mudar uma foto de categoria, escolha no seletor embaixo dela.</p>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        <select value={chave} onChange={(e) => setChave(e.target.value)}>{CHAVES.map((c) => <option key={c.k} value={c.k}>{c.l}</option>)}</select>
        <input placeholder="Legenda (opcional)" value={legenda} onChange={(e) => setLegenda(e.target.value)} />
        <label className="btn primary">{busy ? "Enviando…" : "Escolher arquivos"}<input type="file" accept="image/*,video/*" multiple hidden disabled={busy} onChange={(e) => upload(e.target.files)} /></label>
      </div>
      {msg && <p style={{ color: "var(--danger)" }}>{msg}</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 10 }}>
        {items.map((m) => (
          <div key={m.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 6, fontSize: 12, opacity: m.ativo ? 1 : 0.55 }}>
            {m.tipo === "video" ? <video src={m.url} style={{ width: "100%", borderRadius: 6 }} /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src={m.url} alt={m.legenda ?? m.chave} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 6 }} />}
            <select style={{ width: "100%", fontSize: 12, marginTop: 4 }} value={m.chave}
              onChange={async (e) => { await supabase.from("midias").update({ chave: e.target.value, ativo: true }).eq("id", m.id); load(); }}>
              {!CHAVES.some((c) => c.k === m.chave) && <option value={m.chave}>{m.chave} (escolha a categoria)</option>}
              {CHAVES.map((c) => <option key={c.k} value={c.k}>{c.l}</option>)}
            </select>
            <label className="row" style={{ gap: 4, marginTop: 4 }}>
              <input type="checkbox" checked={m.ativo} onChange={async () => { await supabase.from("midias").update({ ativo: !m.ativo }).eq("id", m.id); load(); }} />
              {m.ativo ? "A Laura usa" : "Desativada"}
            </label>
            <button className="btn ghost sm danger" onClick={async () => { if (!confirm("Remover esta foto?")) return; await supabase.from("midias").delete().eq("id", m.id); load(); }}>Remover</button>
          </div>
        ))}
      </div>
    </div>
  );
}
