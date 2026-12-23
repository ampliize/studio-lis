"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, FileSpreadsheet, ImagePlus, OctagonX, Pause, Pencil, Play, Plus, Send, ShieldCheck, Trash2, X } from "lucide-react";
import Shell from "@/components/Shell";
import { supabase } from "@/lib/supabase";

export default function DisparosPage() {
  return <Shell><Inner /></Shell>;
}

type Status = "rascunho" | "agendada" | "enviando" | "pausada" | "concluida" | "cancelada";
type Campanha = {
  id: string; nome: string; mensagem: string; midia_url: string | null; midia_tipo: string | null; status: Status;
  inicio_em: string; janela_inicio: string; janela_fim: string; janela2_inicio: string | null; janela2_fim: string | null; dias_semana: number[];
  delay_min_seg: number; delay_max_seg: number; lote: number; pausa_lote_min: number; limite_dia: number;
  proximo_envio_em: string | null; pausa_motivo: string | null; created_at: string;
  total: number; enviados: number; pendentes: number; ignorados: number; erros: number; respostas: number; enviados_hoje: number;
};
type Envio = { id: string; telefone: string; nome: string | null; status: string; motivo: string | null; enviado_em: string | null; respondeu_em: string | null; lead_id: string | null; mensagem: string | null };
type Contato = { telefone: string; nome: string };

const STATUS: Record<Status, { label: string; cls: string }> = {
  rascunho: { label: "Rascunho", cls: "" }, agendada: { label: "Agendada", cls: "amber" }, enviando: { label: "Enviando", cls: "brand" },
  pausada: { label: "Pausada", cls: "warn" }, concluida: { label: "Concluída", cls: "ok" }, cancelada: { label: "Cancelada", cls: "" },
};
const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const PRESETS = {
  seguro: { nome: "Seguro", dica: "Recomendado para número novo ou lista antiga", delay_min_seg: 60, delay_max_seg: 180, lote: 10, pausa_lote_min: 15, limite_dia: 40 },
  moderado: { nome: "Moderado", dica: "Para número que já conversa bastante todo dia", delay_min_seg: 45, delay_max_seg: 120, lote: 15, pausa_lote_min: 10, limite_dia: 80 },
} as const;
type Ritmo = { delay_min_seg: number; delay_max_seg: number; lote: number; pausa_lote_min: number; limite_dia: number };
const SAIR = "\n\nSe não quiser mais receber nossas mensagens, é só responder SAIR.";
const hm = (t: string) => t.slice(0, 5);
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Bahia", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

// 71 99999-8888 / (71) 3333-4444 / 5571999998888 → 5571999998888; inválido → null
function normFone(v: unknown): string | null {
  let d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 || d.length === 11) d = "55" + d;
  if (!d.startsWith("55") || (d.length !== 12 && d.length !== 13)) return null;
  const ddd = Number(d.slice(2, 4));
  if (ddd < 11 || ddd > 99 || (d.length === 13 && d[4] !== "9")) return null;
  return d;
}
const foneFmt = (p: string) => { const d = p.replace(/^55/, ""); return `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}`; };

// mesma regra do banco (lis_render_mensagem): {nome} e {Oi|Olá|Oie}
function render(t: string, nome: string) {
  const n = (nome.trim().split(/\s+/)[0] ?? "").toLowerCase().replace(/^./, (c) => c.toUpperCase());
  let v = t.replaceAll("{nome}", n).replaceAll("{Nome}", n);
  if (!n) v = v.replace(/\s+([,!.?])/g, "$1");
  for (let m = v.match(/\{([^{}]*\|[^{}]*)\}/); m; m = v.match(/\{([^{}]*\|[^{}]*)\}/)) {
    const ops = m[1].split("|");
    v = v.replace(m[0], ops[Math.floor(Math.random() * ops.length)].trim());
  }
  return v;
}

function parseCsv(txt: string): string[][] {
  const linhas = txt.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const amostra = linhas.slice(0, 5).join("\n");
  const sep = [";", "\t", ","].sort((a, b) => amostra.split(b).length - amostra.split(a).length)[0];
  return linhas.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, "")));
}

function Inner() {
  const [lista, setLista] = useState<Campanha[]>([]);
  const [nova, setNova] = useState(false);
  const [editar, setEditar] = useState<Campanha | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [ativos, setAtivos] = useState(true);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const [c, cfg] = await Promise.all([
      supabase.from("campanhas_resumo").select("*").order("created_at", { ascending: false }),
      supabase.from("config_bot").select("valor").eq("chave", "disparos_ativos").maybeSingle(),
    ]);
    setLista((c.data as Campanha[]) ?? []);
    setAtivos((cfg.data?.valor ?? "true") === "true");
  }, []);
  useEffect(() => {
    load();
    const later = () => { if (t.current) clearTimeout(t.current); t.current = setTimeout(load, 1500); };
    const ch = supabase.channel("disparos")
      .on("postgres_changes", { event: "*", schema: "public", table: "campanhas" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "campanha_envios" }, later).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  async function alternarTodos() {
    const novo = !ativos;
    if (!novo && !confirm("Parar TODOS os disparos agora? Nada mais sai até você ligar de novo.")) return;
    await supabase.from("config_bot").upsert({ chave: "disparos_ativos", valor: String(novo) });
    setAtivos(novo);
  }

  const fechar = () => { setNova(false); setEditar(null); };
  if (nova || editar) return <NovaCampanha editar={editar} onClose={fechar} onSaved={() => { fechar(); load(); }} />;

  return (
    <>
      <div className="page-head">
        <div><h1>Disparos</h1><p>Mensagens para clientes antigas, enviadas aos poucos para proteger o número da Lis. Quem responder cai na conversa com a Laura.</p></div>
        <div className="toolbar">
          <button className={`btn ${ativos ? "danger" : "primary"}`} onClick={alternarTodos}>{ativos ? <><OctagonX size={15} />Parar todos</> : <><Play size={15} />Ligar disparos</>}</button>
          <button className="btn primary" onClick={() => setNova(true)}><Plus size={15} />Nova campanha</button>
        </div>
      </div>

      {!ativos && <div className="dp-alert"><AlertTriangle size={16} />Disparos desligados: nenhuma campanha envia até você clicar em “Ligar disparos”.</div>}

      {lista.length === 0 ? (
        <div className="card vazio">
          <span className="arco"><Send size={20} /></span>
          <b>Nenhuma campanha ainda</b>
          <span>Suba a planilha das clientes, escreva a mensagem e escolha o ritmo. O CRM cuida do resto.</span>
          <button className="btn primary" onClick={() => setNova(true)}><Plus size={15} />Criar a primeira</button>
        </div>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          {lista.map((c) => <CardCampanha key={c.id} c={c} aberta={aberta === c.id} onToggle={() => setAberta((a) => (a === c.id ? null : c.id))} onChange={load} onEdit={() => setEditar(c)} />)}
        </div>
      )}
      <Protecoes />
    </>
  );
}

function Protecoes() {
  return (
    <div className="card dp-protecoes">
      <h3><span className="row"><ShieldCheck size={16} />Como o número fica protegido</span></h3>
      <ul>
        <li><b>Uma mensagem por vez</b>, com intervalo sorteado (ex.: 1 a 3 min) e “digitando…” antes de cada envio.</li>
        <li><b>Pausa a cada lote</b> e <b>limite por dia</b> somando todas as campanhas.</li>
        <li><b>Só no horário escolhido</b> (padrão 9h–19h, seg a sáb).</li>
        <li><b>Texto diferente para cada cliente</b>: a IA reescreve a mensagem para cada uma, mantendo o conteúdo.</li>
        <li><b>Pula automaticamente</b> número sem WhatsApp, quem pediu para sair, quem está conversando agora, quem tem horário marcado e quem recebeu disparo nos últimos 7 dias.</li>
        <li><b>Para sozinho</b> se der 5 erros seguidos (ex.: WhatsApp desconectado).</li>
        <li>Quem responder <b>SAIR</b> nunca mais recebe disparo.</li>
      </ul>
    </div>
  );
}

function CardCampanha({ c, aberta, onToggle, onChange, onEdit }: { c: Campanha; aberta: boolean; onToggle: () => void; onChange: () => void; onEdit: () => void }) {
  const feitos = c.enviados + c.ignorados + c.erros;
  const pct = c.total ? Math.round((feitos / c.total) * 100) : 0;
  const ativa = c.status === "agendada" || c.status === "enviando";

  async function set(patch: Record<string, unknown>, aviso?: string) {
    if (aviso && !confirm(aviso)) return;
    await supabase.from("campanhas").update(patch).eq("id", c.id);
    onChange();
  }
  async function excluir() {
    if (!confirm(`Excluir a campanha “${c.nome}”?`)) return;
    await supabase.from("campanhas").delete().eq("id", c.id);
    onChange();
  }

  return (
    <div className="card dp-card">
      <div className="dp-card-top">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <b className="dp-nome">{c.nome}</b>
            <span className={`badge ${STATUS[c.status].cls}`}>{STATUS[c.status].label}</span>
          </div>
          <p className="muted dp-sub">
            {c.status === "rascunho" ? "Ainda não foi agendada" : `Início ${quando(c.inicio_em)}`} · {c.janela2_inicio && c.janela2_fim ? [[c.janela2_inicio, c.janela2_fim], [c.janela_inicio, c.janela_fim]].sort((a, b) => a[0].localeCompare(b[0])).map(([a, b]) => `${hm(a)}–${hm(b)}`).join(" e ") : `${hm(c.janela_inicio)}–${hm(c.janela_fim)}`} · {c.dias_semana.map((d) => DIAS[d]).join(", ")} · até {c.limite_dia}/dia
          </p>
        </div>
        <div className="toolbar">
          {c.status !== "concluida" && c.status !== "cancelada" && <button className="btn sm" onClick={onEdit}><Pencil size={14} />Editar</button>}
          {c.status === "rascunho" && <button className="btn sm primary" onClick={() => set({ status: "agendada" }, `Agendar o disparo para ${c.total} contatos?`)}><Play size={14} />Agendar</button>}
          {ativa && <button className="btn sm" onClick={() => set({ status: "pausada", pausa_motivo: "Pausada pela equipe." })}><Pause size={14} />Pausar</button>}
          {c.status === "pausada" && <button className="btn sm primary" onClick={() => set({ status: "agendada", pausa_motivo: null, erros_seguidos: 0, proximo_envio_em: null })}><Play size={14} />Retomar</button>}
          {(ativa || c.status === "pausada") && <button className="btn sm danger" onClick={() => set({ status: "cancelada" }, "Cancelar a campanha? Quem ainda não recebeu não vai receber.")}>Cancelar</button>}
          {(c.status === "rascunho" || c.status === "cancelada" || c.status === "concluida") && <button className="btn ghost sm" aria-label="Excluir" onClick={excluir}><Trash2 size={14} /></button>}
        </div>
      </div>

      {c.pausa_motivo && c.status === "pausada" && <div className="dp-alert" style={{ margin: "10px 0 0" }}><AlertTriangle size={15} />{c.pausa_motivo}</div>}

      <div className="dp-bar" aria-label={`${pct}% concluído`}><i style={{ width: `${pct}%` }} /></div>
      <div className="dp-nums">
        <span><b>{c.enviados}</b>enviadas</span>
        <span><b>{c.respostas}</b>responderam{c.enviados ? ` (${Math.round((c.respostas / c.enviados) * 100)}%)` : ""}</span>
        <span><b>{c.pendentes}</b>na fila</span>
        <span><b>{c.ignorados}</b>puladas</span>
        <span className={c.erros ? "erro" : ""}><b>{c.erros}</b>erros</span>
        <span><b>{c.total}</b>total</span>
      </div>
      <div className="row" style={{ justifyContent: "space-between", marginTop: 10, flexWrap: "wrap", gap: 8 }}>
        <span className="muted" style={{ fontSize: 13 }}>
          {ativa && c.proximo_envio_em ? `Próximo envio por volta de ${quando(c.proximo_envio_em)} · hoje: ${c.enviados_hoje}` : ativa ? "Aguardando o horário de envio" : ""}
        </span>
        <button className="btn ghost sm" onClick={onToggle}>{aberta ? "Esconder detalhes" : "Ver contatos e mensagem"}</button>
      </div>
      {aberta && <Detalhes c={c} />}
    </div>
  );
}

function Detalhes({ c }: { c: Campanha }) {
  const [envios, setEnvios] = useState<Envio[]>([]);
  const [filtro, setFiltro] = useState("todos");
  useEffect(() => {
    supabase.from("campanha_envios").select("id,telefone,nome,status,motivo,enviado_em,respondeu_em,lead_id,mensagem").eq("campanha_id", c.id).order("ordem").limit(2000)
      .then(({ data }) => setEnvios((data as Envio[]) ?? []));
  }, [c.id, c.enviados, c.erros, c.ignorados, c.respostas]);
  const filtrados = envios.filter((e) => filtro === "todos" || (filtro === "respostas" ? e.respondeu_em : filtro === "pendente" ? e.status === "pendente" || e.status === "enviando" : e.status === filtro));
  const ST: Record<string, string> = { pendente: "Na fila", enviando: "Enviando", enviado: "Enviada", erro: "Erro", ignorado: "Pulada" };
  return (
    <div className="dp-det">
      <div className="dp-det-msg">
        <span className="muted" style={{ fontSize: 12 }}>Mensagem</span>
        <Bolha texto={render(c.mensagem, "Maria")} midia={c.midia_url} />
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="nh-tabs" style={{ marginBottom: 8 }}>
          {[["todos", "Todos"], ["enviado", "Enviadas"], ["respostas", "Responderam"], ["pendente", "Na fila"], ["ignorado", "Puladas"], ["erro", "Erros"]].map(([k, l]) => (
            <button key={k} className={filtro === k ? "on" : ""} onClick={() => setFiltro(k)}>{l}</button>
          ))}
        </div>
        <div className="dp-tabela">
          <table className="stack">
            <tbody>
              {filtrados.slice(0, 300).map((e) => (
                <tr key={e.id}>
                  <td data-label="Cliente">{e.lead_id ? <Link href={`/leads/${e.lead_id}`}><b>{e.nome || foneFmt(e.telefone)}</b></Link> : <b>{e.nome || foneFmt(e.telefone)}</b>}<div className="muted" style={{ fontSize: 12 }}>{foneFmt(e.telefone)}</div></td>
                  <td data-label="Situação">{ST[e.status] ?? e.status}{e.respondeu_em && <span className="badge ok" style={{ marginLeft: 6 }}>Respondeu</span>}{e.motivo && <div className="muted" style={{ fontSize: 12 }}>{e.motivo}</div>}</td>
                  <td data-label="Quando" className="muted" style={{ fontSize: 13 }}>{e.enviado_em ? quando(e.enviado_em) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtrados.length === 0 && <p className="muted" style={{ padding: 12 }}>Nada aqui.</p>}
          {filtrados.length > 300 && <p className="muted" style={{ padding: 12, fontSize: 13 }}>Mostrando 300 de {filtrados.length}.</p>}
        </div>
      </div>
    </div>
  );
}

function Bolha({ texto, midia }: { texto: string; midia: string | null }) {
  return (
    <div className="dp-bolha">
      {midia && (/\.(mp4|mov)$/i.test(midia) ? <video src={midia} muted /> : <img src={midia} alt="" />)}
      <span>{texto}</span>
    </div>
  );
}

// datetime-local em horário da Bahia (UTC-3, sem horário de verão)
const wallBahia = (ms: number) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 16);

function NovaCampanha({ editar, onClose, onSaved }: { editar: Campanha | null; onClose: () => void; onSaved: () => void }) {
  const ed = editar;
  const [nome, setNome] = useState(ed?.nome ?? "");
  const [arquivo, setArquivo] = useState("");
  const [linhas, setLinhas] = useState<string[][]>([]);
  const [colFone, setColFone] = useState(0);
  const [colNome, setColNome] = useState(-1);
  const [temCab, setTemCab] = useState(false);
  const [colar, setColar] = useState("");
  const [checagem, setChecagem] = useState<{ nao_perturbe: string[]; conversando: string[]; agendadas: string[] } | null>(null);
  const [msg, setMsg] = useState(ed ? (ed.mensagem.endsWith(SAIR) ? ed.mensagem.slice(0, -SAIR.length) : ed.mensagem) : "{Oi|Olá|Oie} {nome}, tudo bem? 💕\n\n");
  const [comSair, setComSair] = useState(ed ? ed.mensagem.endsWith(SAIR) : true);
  const [midia, setMidia] = useState<{ url: string; tipo: "image" | "video" } | null>(ed?.midia_url ? { url: ed.midia_url, tipo: ed.midia_tipo === "video" ? "video" : "image" } : null);
  const [subindo, setSubindo] = useState(false);
  const ritmo0: Ritmo = ed ? { delay_min_seg: ed.delay_min_seg, delay_max_seg: ed.delay_max_seg, lote: ed.lote, pausa_lote_min: ed.pausa_lote_min, limite_dia: ed.limite_dia } : { ...PRESETS.seguro };
  const [preset, setPreset] = useState<keyof typeof PRESETS | "personalizado">(() =>
    (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).find((k) => (Object.keys(ritmo0) as (keyof Ritmo)[]).every((f) => PRESETS[k][f] === ritmo0[f])) ?? "personalizado");
  const [ritmo, setRitmo] = useState<Ritmo>(ritmo0);
  const [inicio, setInicio] = useState(() => wallBahia(ed ? new Date(ed.inicio_em).getTime() : Date.now() + 10 * 60e3));
  const [janela, setJanela] = useState({ ini: ed ? hm(ed.janela_inicio) : "09:00", fim: ed ? hm(ed.janela_fim) : "19:00" });
  // segundo horário opcional (ex.: meio-dia e fim da tarde); o limite do dia é dividido entre os dois
  const [janela2, setJanela2] = useState<{ ini: string; fim: string } | null>(ed?.janela2_inicio && ed?.janela2_fim ? { ini: hm(ed.janela2_inicio), fim: hm(ed.janela2_fim) } : null);
  const [dias, setDias] = useState(ed?.dias_semana ?? [1, 2, 3, 4, 5, 6]);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [semente, setSemente] = useState(0);
  const txt = useRef<HTMLTextAreaElement>(null);

  async function lerArquivo(f: File | undefined) {
    if (!f) return;
    setErro(""); setArquivo(f.name);
    try {
      let rows: string[][];
      if (/\.xlsx$/i.test(f.name)) {
        const { readSheet } = await import("read-excel-file/browser");
        rows = ((await readSheet(f)) as unknown[][]).map((r) => r.map((c) => (c == null ? "" : String(c))));
      } else if (/\.(csv|txt)$/i.test(f.name)) rows = parseCsv(await f.text());
      else { setErro("Use uma planilha .xlsx ou .csv. Se estiver em .xls, abra no Excel e salve como .xlsx."); return; }
      definir(rows);
    } catch { setErro("Não consegui ler o arquivo. Confira se é uma planilha .xlsx ou .csv."); }
  }
  function definir(rows: string[][]) {
    rows = rows.filter((r) => r.some((c) => String(c).trim()));
    const ncol = Math.max(0, ...rows.map((r) => r.length));
    const validos = (i: number) => rows.slice(0, 200).filter((r) => normFone(r[i])).length;
    const fc = Array.from({ length: ncol }, (_, i) => i).sort((a, b) => validos(b) - validos(a))[0] ?? 0;
    const cab = rows.length > 1 && !rows[0].some((c) => normFone(c));
    const titulos = cab ? rows[0].map((c) => String(c).toLowerCase()) : [];
    let nc = titulos.findIndex((t, i) => i !== fc && /nome|name|cliente/.test(t));
    if (nc < 0) nc = Array.from({ length: ncol }, (_, i) => i).find((i) => i !== fc && rows.slice(cab ? 1 : 0, 30).some((r) => /[a-zà-ú]{2}/i.test(String(r[i] ?? "")))) ?? -1;
    setLinhas(rows); setColFone(fc); setColNome(nc); setTemCab(cab); setChecagem(null);
  }

  const contatos = useMemo(() => {
    const vistos = new Set<string>(); const ok: Contato[] = []; const invalidos: string[] = []; let dup = 0;
    for (const r of linhas.slice(temCab ? 1 : 0)) {
      const t = normFone(r[colFone]);
      if (!t) { if (String(r[colFone] ?? "").trim()) invalidos.push(String(r[colFone])); continue; }
      if (vistos.has(t)) { dup++; continue; }
      vistos.add(t); ok.push({ telefone: t, nome: colNome >= 0 ? String(r[colNome] ?? "").trim() : "" });
    }
    return { ok, invalidos, dup };
  }, [linhas, colFone, colNome, temCab]);

  // confere no banco quem será pulado
  useEffect(() => {
    if (!contatos.ok.length) { setChecagem(null); return; }
    let vivo = true;
    supabase.rpc("crm_disparo_checar", { p_telefones: contatos.ok.map((c) => c.telefone) }).then(({ data }) => { if (vivo && data) setChecagem(data as typeof checagem); });
    return () => { vivo = false; };
  }, [contatos.ok]);
  const pulados = new Set([...(checagem?.nao_perturbe ?? []), ...(checagem?.conversando ?? []), ...(checagem?.agendadas ?? [])]);
  // editando sem lista nova: vale a fila que já existe
  const enviaveis = !contatos.ok.length && ed ? ed.pendentes : contatos.ok.filter((c) => !pulados.has(c.telefone)).length;

  async function subir(f: File | undefined) {
    if (!f) return;
    if (!/^(image|video)\//.test(f.type)) { setErro("Escolha uma imagem ou vídeo."); return; }
    if (f.size > 15 * 1024 * 1024) { setErro("Arquivo muito grande (máx. 15 MB)."); return; }
    setSubindo(true); setErro("");
    const path = `disparos/${Date.now()}-${f.name.normalize("NFD").replace(/[^\w.-]/g, "_")}`;
    const up = await supabase.storage.from("midias").upload(path, f, { contentType: f.type });
    setSubindo(false);
    if (up.error) { setErro(up.error.message); return; }
    setMidia({ url: supabase.storage.from("midias").getPublicUrl(path).data.publicUrl, tipo: f.type.startsWith("video") ? "video" : "image" });
  }
  function inserir(s: string) {
    const el = txt.current; if (!el) { setMsg((m) => m + s); return; }
    const a = el.selectionStart, b = el.selectionEnd;
    setMsg((m) => m.slice(0, a) + s + m.slice(b));
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = a + s.length; });
  }

  const final = msg.trim() + (comSair ? SAIR : "");
  const exemplos = useMemo(() => {
    const nomes = contatos.ok.slice(0, 3).map((c) => c.nome);
    return [0, 1, 2].map((i) => render(final, nomes[i] ?? ["Maria", "", "Ana Paula"][i]));
  }, [final, contatos.ok, semente]); // eslint-disable-line react-hooks/exhaustive-deps

  // estimativa: o envio roda no máximo 1 por minuto
  const est = useMemo(() => {
    const media = Math.max(60, (ritmo.delay_min_seg + ritmo.delay_max_seg) / 2 + 5);
    const porMsg = media + (ritmo.pausa_lote_min * 60) / ritmo.lote;
    const seg = (j: { ini: string; fim: string }) => {
      const [h1, m1] = j.ini.split(":").map(Number), [h2, m2] = j.fim.split(":").map(Number);
      return Math.max(0, (h2 * 60 + m2 - h1 * 60 - m1) * 60);
    };
    const porDia = janela2
      ? [janela, janela2].reduce((t, j) => t + Math.min(Math.ceil(ritmo.limite_dia / 2), Math.floor(seg(j) / porMsg)), 0)
      : Math.min(ritmo.limite_dia, Math.floor(seg(janela) / porMsg));
    const pd = Math.max(1, Math.min(ritmo.limite_dia, porDia));
    return { porDia: pd, dias: Math.ceil(enviaveis / pd), horas: (pd * porMsg) / 3600 };
  }, [ritmo, janela, janela2, enviaveis]);
  const horarioTxt = janela2 ? [janela2, janela].sort((a, b) => a.ini.localeCompare(b.ini)).map((j) => `${j.ini}–${j.fim}`).join(" e ") : `${janela.ini}–${janela.fim}`;
  const sobrepoe = !!janela2 && janela2.ini < janela.fim && janela.ini < janela2.fim;

  const faltando = !nome.trim() ? "Dê um nome para a campanha." : !contatos.ok.length && !ed ? "Suba a lista de contatos." : msg.trim().length < 10 ? "Escreva a mensagem." : !dias.length ? "Escolha ao menos um dia." : janela.fim <= janela.ini || (janela2 && janela2.fim <= janela2.ini) ? "O horário final precisa ser depois do inicial." : sobrepoe ? "Os dois horários não podem se encontrar." : ritmo.delay_max_seg < ritmo.delay_min_seg ? "O intervalo máximo precisa ser maior que o mínimo." : "";

  async function salvar(agendar: boolean) {
    if (faltando) { setErro(faltando); return; }
    if (agendar && !confirm(`Agendar o disparo para ${enviaveis} contatos, até ${ritmo.limite_dia} por dia?`)) return;
    if (ed && contatos.ok.length && !confirm("A lista nova substitui quem ainda está na fila. Quem já recebeu não recebe de novo. Continuar?")) return;
    setSalvando(true); setErro("");
    const { data: sess } = await supabase.auth.getSession();
    const dados = {
      nome: nome.trim(), mensagem: final, midia_url: midia?.url ?? null, midia_tipo: midia?.tipo ?? null,
      status: agendar ? "agendada" : ed?.status ?? "rascunho", inicio_em: new Date(inicio + ":00-03:00").toISOString(),
      janela_inicio: janela.ini, janela_fim: janela.fim, janela2_inicio: janela2?.ini ?? null, janela2_fim: janela2?.fim ?? null, dias_semana: [...dias].sort(),
      delay_min_seg: ritmo.delay_min_seg, delay_max_seg: ritmo.delay_max_seg, lote: ritmo.lote, pausa_lote_min: ritmo.pausa_lote_min, limite_dia: ritmo.limite_dia,
    };
    const { data: c, error } = ed
      ? await supabase.from("campanhas").update(dados).eq("id", ed.id).select("id").single()
      : await supabase.from("campanhas").insert({ ...dados, criado_por: sess.session?.user.email ?? null }).select("id").single();
    if (error || !c) { setErro(error?.message ?? "Erro ao salvar."); setSalvando(false); return; }
    if (ed && contatos.ok.length) {
      const d = await supabase.from("campanha_envios").delete().eq("campanha_id", c.id).eq("status", "pendente");
      if (d.error) { setErro("Erro ao trocar a lista: " + d.error.message); setSalvando(false); return; }
    }
    const base = ed ? ed.total : 0;
    for (let i = 0; i < contatos.ok.length; i += 500) {
      const parte = contatos.ok.slice(i, i + 500).map((x, j) => ({ campanha_id: c.id, telefone: x.telefone, nome: x.nome || null, ordem: base + i + j + 1 }));
      // editando: quem já está na campanha (já recebeu) fica de fora
      const r = await supabase.from("campanha_envios").upsert(parte, { onConflict: "campanha_id,telefone", ignoreDuplicates: true });
      if (r.error) {
        if (!ed) await supabase.from("campanhas").delete().eq("id", c.id);
        setErro("Erro ao salvar a lista: " + r.error.message); setSalvando(false); return;
      }
    }
    onSaved();
  }

  const cols = Math.max(0, ...linhas.slice(0, 5).map((r) => r.length));
  const titulo = (i: number) => (temCab ? String(linhas[0]?.[i] ?? "") || `Coluna ${i + 1}` : `Coluna ${i + 1} (ex.: ${String(linhas[0]?.[i] ?? "").slice(0, 18)})`);

  return (
    <>
      <div className="page-head">
        <div>
          <button className="btn ghost sm" onClick={onClose} style={{ marginBottom: 6 }}><ArrowLeft size={14} />Disparos</button>
          <h1>{ed ? "Editar campanha" : "Nova campanha"}</h1>
        </div>
      </div>

      <div className="dp-form">
        <div className="grid" style={{ gap: 16, alignContent: "start" }}>
          <section className="card">
            <div className="nh-step"><span>1</span>Contatos</div>
            <input placeholder="Nome da campanha (ex.: Clientes frias – dezembro)" value={nome} onChange={(e) => setNome(e.target.value)} style={{ width: "100%", marginTop: 12 }} />
            <label className="dp-drop">
              <FileSpreadsheet size={22} />
              <span><b>{arquivo || (ed ? `Trocar a lista (${ed.pendentes} na fila hoje)` : "Escolher planilha")}</b><small>.xlsx ou .csv com uma coluna de WhatsApp (e, se tiver, o nome)</small></span>
              <input type="file" accept=".xlsx,.csv,.txt" hidden onChange={(e) => { lerArquivo(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <details className="dp-colar">
              <summary>Ou colar os números</summary>
              <textarea rows={4} placeholder={"Maria; 71 99999-0000\nAna; 71 98888-0000"} value={colar} onChange={(e) => setColar(e.target.value)} />
              <button className="btn sm" onClick={() => { setArquivo("Lista colada"); definir(parseCsv(colar)); }} disabled={!colar.trim()}>Usar esta lista</button>
            </details>

            {linhas.length > 0 && <>
              <div className="dp-cols">
                <label>Coluna do WhatsApp<select value={colFone} onChange={(e) => setColFone(Number(e.target.value))}>{Array.from({ length: cols }, (_, i) => <option key={i} value={i}>{titulo(i)}</option>)}</select></label>
                <label>Coluna do nome<select value={colNome} onChange={(e) => setColNome(Number(e.target.value))}><option value={-1}>Sem nome</option>{Array.from({ length: cols }, (_, i) => <option key={i} value={i}>{titulo(i)}</option>)}</select></label>
                <label className="dp-check"><input type="checkbox" checked={temCab} onChange={(e) => setTemCab(e.target.checked)} />Primeira linha é título</label>
              </div>
              <div className="dp-resumo">
                <div><b>{contatos.ok.length}</b><span>números válidos</span></div>
                <div><b>{enviaveis}</b><span>vão receber</span></div>
                <div className={contatos.invalidos.length ? "aviso" : ""}><b>{contatos.invalidos.length}</b><span>inválidos</span></div>
                <div><b>{contatos.dup}</b><span>repetidos</span></div>
              </div>
              {checagem && pulados.size > 0 && (
                <p className="muted" style={{ fontSize: 13, margin: "8px 0 0" }}>
                  Serão puladas: {checagem.nao_perturbe.length > 0 && `${checagem.nao_perturbe.length} pediram para não receber; `}
                  {checagem.conversando.length > 0 && `${checagem.conversando.length} estão conversando agora; `}
                  {checagem.agendadas.length > 0 && `${checagem.agendadas.length} já têm horário marcado.`}
                </p>
              )}
              {contatos.invalidos.length > 0 && <p className="muted" style={{ fontSize: 12, margin: "6px 0 0" }}>Ex. de inválidos: {contatos.invalidos.slice(0, 4).join(", ")}</p>}
            </>}
          </section>

          <section className="card">
            <div className="nh-step"><span>2</span>Mensagem</div>
            <div className="row wrap" style={{ gap: 6, margin: "12px 0 8px" }}>
              <button className="btn sm" onClick={() => inserir("{nome}")}>+ Nome da cliente</button>
              <button className="btn sm" onClick={() => inserir("{Oi|Olá|Oie}")}>+ Variação de saudação</button>
              <button className="btn sm" onClick={() => inserir("{saudade de você|faz tempo que não te vejo}")}>+ Variação de frase</button>
            </div>
            <textarea ref={txt} rows={7} value={msg} onChange={(e) => setMsg(e.target.value)} style={{ width: "100%", resize: "vertical" }} />
            <p className="muted" style={{ fontSize: 12, margin: "6px 0 0" }}>
              Escreva uma vez: na hora do envio a IA reescreve para cada cliente com outras palavras (mesmo conteúdo, preços e datas), assim nenhuma mensagem sai igual. {"{nome}"} vira o primeiro nome. Termine com uma pergunta para ela responder.
            </p>
            <label className="row" style={{ gap: 6, fontSize: 13, marginTop: 10 }}><input type="checkbox" checked={comSair} onChange={(e) => setComSair(e.target.checked)} />Incluir “responda SAIR para não receber” (recomendado)</label>
            <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
              <label className="btn sm"><ImagePlus size={14} />{subindo ? "Enviando…" : midia ? "Trocar imagem" : "Adicionar imagem ou vídeo"}<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" hidden onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {midia && <button className="btn ghost sm" onClick={() => setMidia(null)}><X size={14} />Tirar mídia</button>}
            </div>
          </section>

          <section className="card">
            <div className="nh-step"><span>3</span>Ritmo e horário</div>
            <div className="dp-presets">
              {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
                <button key={k} className={preset === k ? "on" : ""} onClick={() => { setPreset(k); setRitmo({ ...PRESETS[k] }); }}>
                  {preset === k && <Check size={14} />}<b>{PRESETS[k].nome}</b><small>{PRESETS[k].dica}</small>
                  <small>{PRESETS[k].limite_dia}/dia · {PRESETS[k].delay_min_seg}s–{PRESETS[k].delay_max_seg}s entre mensagens</small>
                </button>
              ))}
              <button className={preset === "personalizado" ? "on" : ""} onClick={() => setPreset("personalizado")}>{preset === "personalizado" && <Check size={14} />}<b>Personalizado</b><small>Ajuste cada número</small></button>
            </div>
            {preset === "personalizado" && (
              <div className="dp-campos">
                <label>Intervalo mínimo (seg)<input type="number" min={20} value={ritmo.delay_min_seg} onChange={(e) => setRitmo({ ...ritmo, delay_min_seg: Math.max(20, Number(e.target.value)) })} /></label>
                <label>Intervalo máximo (seg)<input type="number" min={20} value={ritmo.delay_max_seg} onChange={(e) => setRitmo({ ...ritmo, delay_max_seg: Number(e.target.value) })} /></label>
                <label>Pausa a cada (mensagens)<input type="number" min={1} value={ritmo.lote} onChange={(e) => setRitmo({ ...ritmo, lote: Math.max(1, Number(e.target.value)) })} /></label>
                <label>Duração da pausa (min)<input type="number" min={0} value={ritmo.pausa_lote_min} onChange={(e) => setRitmo({ ...ritmo, pausa_lote_min: Math.max(0, Number(e.target.value)) })} /></label>
                <label>Limite por dia<input type="number" min={1} max={300} value={ritmo.limite_dia} onChange={(e) => setRitmo({ ...ritmo, limite_dia: Math.min(300, Math.max(1, Number(e.target.value))) })} /></label>
                {ritmo.limite_dia > 100 && <p className="dp-alert" style={{ gridColumn: "1 / -1", margin: 0 }}><AlertTriangle size={15} />Mais de 100 por dia aumenta muito o risco de bloqueio.</p>}
              </div>
            )}
            <div className="dp-campos">
              <label>Começar em<input type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
              <label>Enviar das<input type="time" value={janela.ini} onChange={(e) => setJanela({ ...janela, ini: e.target.value })} /></label>
              <label>até<input type="time" value={janela.fim} onChange={(e) => setJanela({ ...janela, fim: e.target.value })} /></label>
            </div>
            {janela2 ? (
              <div className="dp-campos" style={{ marginTop: 10 }}>
                <label>2º horário, das<input type="time" value={janela2.ini} onChange={(e) => setJanela2({ ...janela2, ini: e.target.value })} /></label>
                <label>até<input type="time" value={janela2.fim} onChange={(e) => setJanela2({ ...janela2, fim: e.target.value })} /></label>
                <label>&nbsp;<button type="button" className="btn ghost sm" onClick={() => setJanela2(null)}>Tirar 2º horário</button></label>
              </div>
            ) : (
              <button type="button" className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setJanela2({ ini: "12:00", fim: "14:30" })}>+ Enviar também em outro horário do dia</button>
            )}
            {janela2 && <p style={{ fontSize: 13, margin: "8px 0 0", opacity: 0.8 }}>O limite do dia é dividido entre os dois horários ({Math.ceil(ritmo.limite_dia / 2)} em cada).</p>}
            <div className="nh-tabs" style={{ marginTop: 10 }}>
              {DIAS.map((d, i) => <button key={d} className={dias.includes(i) ? "on" : ""} onClick={() => setDias((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>{d}</button>)}
            </div>
          </section>
        </div>

        <aside className="dp-side">
          <div className="card">
            <h3>Exemplo (a IA varia o texto de cada uma) <button className="btn ghost sm" onClick={() => setSemente((s) => s + 1)}>Sortear de novo</button></h3>
            <div className="dp-preview">
              {exemplos.map((e, i) => <Bolha key={i} texto={e} midia={midia?.url ?? null} />)}
            </div>
          </div>
          <div className="card">
            <h3>Resumo</h3>
            <ul className="dp-lista">
              <li><span>Contatos que vão receber</span><b>{enviaveis}</b></li>
              <li><span>Por dia (no máximo)</span><b>{est.porDia}</b></li>
              <li><span>Tempo para terminar</span><b>{enviaveis ? `${est.dias} ${est.dias === 1 ? "dia" : "dias"} de envio` : "—"}</b></li>
              <li><span>Horário</span><b>{horarioTxt} · {[...dias].sort().map((d) => DIAS[d]).join(", ")}</b></li>
            </ul>
            {erro && <p style={{ color: "var(--danger)", fontSize: 13 }}>{erro}</p>}
            <div className="grid" style={{ gap: 8, marginTop: 12 }}>
              {(!ed || ed.status === "rascunho") && <button className="btn primary" disabled={salvando} onClick={() => salvar(true)}><Send size={15} />{salvando ? "Salvando…" : ed ? "Salvar e agendar" : "Agendar disparo"}</button>}
              <button className={`btn ${ed && ed.status !== "rascunho" ? "primary" : ""}`} disabled={salvando} onClick={() => salvar(false)}>{ed ? "Salvar alterações" : "Salvar como rascunho"}</button>
            </div>
            {faltando && <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>{faltando}</p>}
            <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>Dica: faça antes uma campanha só com o seu número para ver como chega.</p>
          </div>
        </aside>
      </div>
    </>
  );
}
