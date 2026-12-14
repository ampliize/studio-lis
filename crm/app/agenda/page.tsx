"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, Lock, Trash2, X, Zap } from "lucide-react";
import Shell from "@/components/Shell";
import { supabase, type Agendamento, type AgStatus, type Lead, type Servico } from "@/lib/supabase";
import { AG_STATUS, brl, displayName, fmtWhen } from "@/lib/labels";

type Row = Agendamento & { leads: Pick<Lead, "id" | "name" | "whatsapp_name" | "phone"> };
type Bloqueio = { id: string; inicio: string; fim: string; motivo: string | null; origem: string; cliente: string | null; servico: string | null };
type LaserDay = { id: string; data: string; inicio: string; fim: string; vagas: number; obs: string | null };
type Opcao = { inicio: string; legivel: string };
type Vista = "dia" | "semana" | "mes";
type Kind = "laura" | "equipe" | "app" | "bloqueio";
type Ev = { id: string; ini: string; fim: string; titulo: string; sub: string; kind: Kind; row?: Row; b?: Bloqueio };

export default function AgendaPage() {
  return <Shell><Inner /></Shell>;
}

// Tudo no horário de Salvador (UTC-3, sem horário de verão): datas viram "YYYY-MM-DD" e minutos do dia.
const OFF = 3 * 3600e3;
const wall = (iso: string) => new Date(new Date(iso).getTime() - OFF);
const keyOf = (d: Date) => d.toISOString().slice(0, 10);
const dayKey = (iso: string) => keyOf(wall(iso));
const minOf = (iso: string) => { const d = wall(iso); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const isoAt = (key: string) => new Date(`${key}T00:00:00-03:00`).toISOString();
const k2d = (key: string) => new Date(key + "T12:00:00Z");
const addDays = (key: string, n: number) => { const d = k2d(key); d.setUTCDate(d.getUTCDate() + n); return keyOf(d); };
const addMonths = (key: string, n: number) => { const d = k2d(key.slice(0, 8) + "01"); d.setUTCMonth(d.getUTCMonth() + n); return keyOf(d); };
const monday = (key: string) => addDays(key, -((k2d(key).getUTCDay() + 6) % 7));
const fmt = (key: string, o: Intl.DateTimeFormatOptions) => k2d(key).toLocaleDateString("pt-BR", { timeZone: "UTC", ...o });
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
// "2026-11-21T09:00" digitado no input (horário de Salvador) → ISO
const localToIso = (v: string) => (v ? new Date(v + ":00-03:00").toISOString() : "");
const hojeKey = () => dayKey(new Date().toISOString());
const SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const KIND: Record<Kind, string> = { laura: "Marcado pela Laura", equipe: "Marcado no CRM", app: "Minha Agenda", bloqueio: "Bloqueado" };

function range(vista: Vista, ref: string) {
  if (vista === "dia") return { de: ref, dias: [ref] };
  if (vista === "semana") { const m = monday(ref); return { de: m, dias: Array.from({ length: 7 }, (_, i) => addDays(m, i)) }; }
  const m = monday(ref.slice(0, 8) + "01");
  return { de: m, dias: Array.from({ length: 42 }, (_, i) => addDays(m, i)) };
}

function Inner() {
  const [vista, setVista] = useState<Vista>("semana");
  const [ref, setRef] = useState(hojeKey);
  const [rows, setRows] = useState<Row[]>([]);
  const [bloqueios, setBloqueios] = useState<Bloqueio[]>([]);
  const [lasers, setLasers] = useState<LaserDay[]>([]);
  const [novo, setNovo] = useState(false);
  const [sel, setSel] = useState<Ev | null>(null);
  const { dias } = useMemo(() => range(vista, ref), [vista, ref]);
  const de = dias[0], ate = addDays(dias[dias.length - 1], 1);

  const load = useCallback(async () => {
    const now = new Date().toISOString();
    const [a, b, l, m] = await Promise.all([
      supabase.from("agendamentos").select("*, leads(id,name,whatsapp_name,phone)").lt("inicio", isoAt(ate)).gt("fim", isoAt(de)).order("inicio").limit(1000),
      supabase.from("bloqueios").select("*").lt("inicio", isoAt(ate)).gt("fim", isoAt(de)).order("inicio").limit(1000),
      supabase.from("laser_days").select("*").gte("data", now.slice(0, 10)).order("data"),
      supabase.from("bloqueios").select("*").eq("origem", "manual").gte("fim", now).order("inicio"),
    ]);
    setRows((a.data as Row[]) ?? []);
    const manuais = (m.data as Bloqueio[]) ?? [];
    setBloqueios([...((b.data as Bloqueio[]) ?? []), ...manuais.filter((x) => !(b.data ?? []).some((y: Bloqueio) => y.id === x.id))]);
    setLasers((l.data as LaserDay[]) ?? []);
  }, [de, ate]);

  useEffect(() => {
    load();
    const ch = supabase.channel("agenda")
      .on("postgres_changes", { event: "*", schema: "public", table: "agendamentos" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "bloqueios" }, load).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const eventos = useMemo<Ev[]>(() => [
    ...rows.map((r) => ({ id: r.id, ini: r.inicio, fim: r.fim, titulo: displayName(r.leads), sub: r.descricao ?? "", kind: (r.origem === "ia" ? "laura" : "equipe") as Kind, row: r })),
    ...bloqueios.filter((b) => b.inicio < isoAt(ate) && b.fim > isoAt(de)).map((b) => {
      const atend = b.origem === "minha_agenda" && !b.motivo?.endsWith("bloqueio");
      return { id: b.id, ini: b.inicio, fim: b.fim, kind: (atend ? "app" : "bloqueio") as Kind, b,
        titulo: atend ? b.cliente ?? "Cliente" : "Bloqueado",
        sub: (atend ? b.servico : b.origem === "minha_agenda" ? b.servico : b.motivo) ?? "" };
    }),
  ].sort((x, y) => x.ini.localeCompare(y.ini)), [rows, bloqueios, de, ate]);

  const porDia = useMemo(() => {
    const g: Record<string, Ev[]> = {};
    for (const e of eventos) {
      // evento que atravessa dias aparece em cada um deles
      for (let k = dayKey(e.ini); k <= dayKey(new Date(new Date(e.fim).getTime() - 1).toISOString()); k = addDays(k, 1)) (g[k] ??= []).push(e);
    }
    return g;
  }, [eventos]);
  const laserDe = useMemo(() => new Set(lasers.map((l) => l.data)), [lasers]);

  async function setStatus(a: Row, status: AgStatus) {
    if (status === "cancelado" && !confirm("Cancelar este horário? Ele volta a ficar livre para a Laura oferecer.")) return;
    const patch: Partial<Agendamento> = { status };
    if (status === "confirmado" && a.status === "aguardando_sinal") patch.sinal_pago = true;
    await supabase.from("agendamentos").update(patch).eq("id", a.id);
    const stage = status === "atendido" ? "atendida" : status === "no_show" ? "no_show" : status === "confirmado" ? "agendado" : null;
    if (stage) await supabase.from("leads").update({ stage }).eq("id", a.lead_id);
    await supabase.from("lead_events").insert({ lead_id: a.lead_id, type: "agendamento_" + status, actor: "equipe" });
    setSel(null); load();
  }

  const passo = (n: number) => setRef((r) => vista === "mes" ? addMonths(r, n) : addDays(r, n * (vista === "semana" ? 7 : 1)));
  const titulo = cap(vista === "dia" ? fmt(ref, { weekday: "long", day: "numeric", month: "long" })
    : vista === "semana" ? `${fmt(dias[0], { day: "numeric", month: "short" })} – ${fmt(dias[6], { day: "numeric", month: "short", year: "numeric" })}`
    : fmt(ref, { month: "long", year: "numeric" }));
  const abrirDia = (k: string) => { setRef(k); setVista("dia"); };

  return (
    <>
      <div className="page-head">
        <div><h1>Agenda</h1><p>Horários da Laura, do CRM e do app Minha Agenda (atualiza a cada 10 minutos).</p></div>
        <button className="btn primary" onClick={() => setNovo((v) => !v)}><CalendarPlus size={15} />Novo horário</button>
      </div>

      {novo && <NovoHorario onDone={() => { setNovo(false); load(); }} />}

      <div className="card p0 cal">
        <div className="cal-bar">
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => setRef(hojeKey())}>Hoje</button>
            <button className="btn ghost sm" aria-label="Anterior" onClick={() => passo(-1)}><ChevronLeft size={16} /></button>
            <button className="btn ghost sm" aria-label="Próximo" onClick={() => passo(1)}><ChevronRight size={16} /></button>
            <h2 className="cal-title">{titulo}</h2>
          </div>
          <div className="seg">
            {(["dia", "semana", "mes"] as Vista[]).map((v) => (
              <button key={v} className={vista === v ? "on" : ""} onClick={() => setVista(v)}>{v === "dia" ? "Dia" : v === "semana" ? "Semana" : "Mês"}</button>
            ))}
          </div>
        </div>
        <div className="cal-legend">
          {(Object.keys(KIND) as Kind[]).map((k) => <span key={k}><i className={`dot k-${k}`} />{KIND[k]}</span>)}
          <span><Zap size={12} color="var(--gold)" />Laser Day</span>
        </div>

        {vista === "mes"
          ? <Mes dias={dias} ref_={ref} porDia={porDia} laser={laserDe} onDia={abrirDia} onEv={setSel} />
          : <Grade dias={dias} porDia={porDia} laser={laserDe} onDia={abrirDia} onEv={setSel} />}
      </div>

      <div className="grid two" style={{ marginTop: 16 }}>
        <Bloqueios items={bloqueios.filter((b) => b.origem === "manual" && b.fim > new Date().toISOString())} onChange={load} />
        <LaserDays items={lasers} onChange={load} />
      </div>

      {sel && <Detalhe ev={sel} onClose={() => setSel(null)} onStatus={setStatus} onChange={() => { setSel(null); load(); }} />}
    </>
  );
}

// grade de horários (dia ou semana); sobreposições dividem a largura da coluna
function Grade({ dias, porDia, laser, onDia, onEv }: { dias: string[]; porDia: Record<string, Ev[]>; laser: Set<string>; onDia: (k: string) => void; onEv: (e: Ev) => void }) {
  const hoje = hojeKey();
  const [agora, setAgora] = useState(() => minOf(new Date().toISOString()));
  useEffect(() => { const t = setInterval(() => setAgora(minOf(new Date().toISOString())), 60000); return () => clearInterval(t); }, []);
  const todos = dias.flatMap((d) => porDia[d] ?? []);
  const h0 = Math.min(8, ...todos.map((e) => Math.floor(minOf(e.ini) / 60)));
  const h1 = Math.max(20, ...todos.map((e) => Math.ceil((minOf(e.fim) || 1440) / 60)));
  const H = 52, top = (m: number) => ((m - h0 * 60) / 60) * H;
  const horas = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);

  return (
    <div className={`cal-scroll ${dias.length > 1 ? "semana" : "dia"}`}>
      <div className="cal-grid" style={{ gridTemplateColumns: `56px repeat(${dias.length}, minmax(0, 1fr))` }}>
        <div className="cal-head corner" />
        {dias.map((d) => (
          <button key={d} className={`cal-head ${d === hoje ? "hoje" : ""}`} onClick={() => onDia(d)}>
            <span>{SEMANA[(k2d(d).getUTCDay() + 6) % 7]}</span><b>{fmt(d, { day: "numeric" })}</b>
            {laser.has(d) && <Zap size={12} color="var(--gold)" aria-label="Laser Day" />}
          </button>
        ))}
        <div className="cal-hours">{horas.map((h) => <div key={h} style={{ height: H }}>{hhmm(h * 60)}</div>)}</div>
        {dias.map((d) => {
          const lista = lanes((porDia[d] ?? []).map((e) => ({ e, s: Math.max(dayKey(e.ini) < d ? 0 : minOf(e.ini), h0 * 60), f: Math.min(dayKey(e.fim) > d ? 1440 : minOf(e.fim) || 1440, h1 * 60) })));
          return (
            <div key={d} className={`cal-col ${d === hoje ? "hoje" : ""}`} style={{ height: horas.length * H }}>
              {horas.map((h) => <div key={h} className="cal-line" style={{ top: (h - h0) * H }} />)}
              {lista.map(({ e, s, f, col, cols }) => (
                <button key={e.id + d} className={`cal-ev k-${e.kind} ${e.row?.status === "cancelado" ? "cancelado" : ""} ${e.row?.status === "aguardando_sinal" ? "sinal" : ""}`}
                  style={{ top: top(s) + 1, height: Math.max(top(f) - top(s) - 2, 20), left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }}
                  onClick={() => onEv(e)} title={`${hhmm(minOf(e.ini))}–${hhmm(minOf(e.fim))} ${e.titulo}${e.sub ? " · " + e.sub : ""}`}>
                  <b>{e.titulo}</b>
                  <span>{hhmm(minOf(e.ini))}–{hhmm(minOf(e.fim))}{e.sub ? ` · ${e.sub}` : ""}</span>
                </button>
              ))}
              {d === hoje && agora >= h0 * 60 && agora <= h1 * 60 && <div className="cal-now" style={{ top: top(agora) }} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function lanes<T extends { s: number; f: number }>(items: T[]) {
  const out: (T & { col: number; cols: number })[] = [];
  let grupo: (T & { col: number })[] = [], fimGrupo = -1;
  const fecha = () => {
    const cols = grupo.reduce((n, x) => Math.max(n, x.col + 1), 0);
    grupo.forEach((x) => out.push({ ...x, cols }));
    grupo = [];
  };
  for (const it of [...items].sort((a, b) => a.s - b.s)) {
    if (grupo.length && it.s >= fimGrupo) fecha();
    const ocupadas = grupo.filter((x) => x.f > it.s).map((x) => x.col);
    let col = 0; while (ocupadas.includes(col)) col++;
    grupo.push({ ...it, col }); fimGrupo = Math.max(fimGrupo, it.f);
  }
  fecha();
  return out;
}

function Mes({ dias, ref_, porDia, laser, onDia, onEv }: { dias: string[]; ref_: string; porDia: Record<string, Ev[]>; laser: Set<string>; onDia: (k: string) => void; onEv: (e: Ev) => void }) {
  const hoje = hojeKey(), mes = ref_.slice(0, 7);
  return (
    <div className="cal-month">
      {SEMANA.map((s) => <div key={s} className="cal-wd">{s}</div>)}
      {dias.map((d) => {
        const evs = porDia[d] ?? [];
        return (
          <div key={d} className={`cal-cell ${d.slice(0, 7) !== mes ? "fora" : ""} ${d === hoje ? "hoje" : ""}`} onClick={() => onDia(d)}>
            <div className="cal-cell-head"><b>{fmt(d, { day: "numeric" })}</b>{laser.has(d) && <Zap size={12} color="var(--gold)" aria-label="Laser Day" />}</div>
            <div className="cal-chips">
              {evs.slice(0, 3).map((e) => (
                <button key={e.id} className={`cal-chip k-${e.kind} ${e.row?.status === "cancelado" ? "cancelado" : ""}`} onClick={(ev) => { ev.stopPropagation(); onEv(e); }}>
                  <i className={`dot k-${e.kind}`} /><span>{hhmm(minOf(e.ini))}</span> {e.titulo}
                </button>
              ))}
              {evs.length > 3 && <span className="cal-more">+{evs.length - 3} mais</span>}
            </div>
            {evs.length > 0 && <div className="cal-dots">{evs.slice(0, 4).map((e) => <i key={e.id} className={`dot k-${e.kind}`} />)}</div>}
          </div>
        );
      })}
    </div>
  );
}

function Detalhe({ ev, onClose, onStatus, onChange }: { ev: Ev; onClose: () => void; onStatus: (a: Row, s: AgStatus) => void; onChange: () => void }) {
  const a = ev.row, passado = ev.fim < new Date().toISOString();
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [onClose]);
  return (
    <div className="cal-overlay" onClick={onClose}>
      <div className="card cal-detail" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <span className="badge"><i className={`dot k-${ev.kind}`} />{KIND[ev.kind]}</span>
          <button className="btn ghost sm" aria-label="Fechar" onClick={onClose}><X size={16} /></button>
        </div>
        <h3 style={{ margin: "12px 0 2px", fontSize: 20 }}>{a ? <Link href={`/leads/${a.lead_id}`}>{ev.titulo}</Link> : ev.titulo}</h3>
        <p className="muted" style={{ margin: 0 }}>
          {cap(fmt(dayKey(ev.ini), { weekday: "long", day: "numeric", month: "long" }))} · {hhmm(minOf(ev.ini))}–{hhmm(minOf(ev.fim))}
        </p>
        {ev.sub && <p style={{ margin: "10px 0 0" }}>{ev.sub}</p>}
        {a && <>
          <p className="muted" style={{ margin: "6px 0 0", fontSize: 13 }}>{brl(a.valor)}{a.sinal_valor ? ` · sinal ${brl(a.sinal_valor)}${a.sinal_pago ? " pago" : ""}` : ""}</p>
          <div style={{ marginTop: 10 }}><span className={`badge ${AG_STATUS[a.status].cls}`}>{AG_STATUS[a.status].label}</span></div>
          {(a.status === "confirmado" || a.status === "aguardando_sinal") && (
            <div className="row wrap" style={{ gap: 6, marginTop: 16 }}>
              {a.status === "aguardando_sinal" && <button className="btn sm primary" onClick={() => onStatus(a, "confirmado")}>Sinal recebido</button>}
              {passado && <button className="btn sm" onClick={() => onStatus(a, "atendido")}>Atendida</button>}
              {passado && <button className="btn sm danger" onClick={() => onStatus(a, "no_show")}>Faltou</button>}
              <button className="btn sm danger" onClick={() => onStatus(a, "cancelado")}>Cancelar</button>
            </div>
          )}
        </>}
        {ev.b?.origem === "minha_agenda" && <p className="muted" style={{ fontSize: 13, marginTop: 16 }}>Para mudar ou cancelar, use o app Minha Agenda. O CRM acompanha em até 10 minutos.</p>}
        {ev.b && ev.b.origem !== "minha_agenda" && (
          <button className="btn sm danger" style={{ marginTop: 16 }} onClick={async () => { await supabase.from("bloqueios").delete().eq("id", ev.b!.id); onChange(); }}>
            <Trash2 size={14} />Remover bloqueio
          </button>
        )}
      </div>
    </div>
  );
}

function NovoHorario({ onDone }: { onDone: () => void }) {
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [fone, setFone] = useState("");
  const [nome, setNome] = useState("");
  const [data, setData] = useState("");
  const [opcoes, setOpcoes] = useState<Opcao[]>([]);
  const [msg, setMsg] = useState("");

  useEffect(() => { supabase.from("servicos").select("*").eq("ativo", true).eq("agendavel", true).order("ordem").then(({ data }) => setServicos((data as Servico[]) ?? [])); }, []);

  async function buscar() {
    setMsg(""); setOpcoes([]);
    if (!sel.length) { setMsg("Escolha ao menos um serviço."); return; }
    const { data: r, error } = await supabase.rpc("crm_horarios", { p_servicos: sel.join(","), p_data: data || null });
    if (error) { setMsg(error.message); return; }
    const res = r as { ok: boolean; opcoes?: Opcao[]; orientacao?: string };
    if (!res.ok) setMsg(res.orientacao ?? "Sem horários.");
    setOpcoes(res.opcoes ?? []);
  }

  async function marcar(o: Opcao) {
    const phone = fone.replace(/\D/g, "");
    if (phone.length < 10) { setMsg("Informe o WhatsApp da cliente com DDD."); return; }
    const full = phone.startsWith("55") ? phone : "55" + phone;
    let { data: lead } = await supabase.from("leads").select("id").eq("phone", full).maybeSingle();
    if (!lead) {
      const ins = await supabase.from("leads").insert({ phone: full, name: nome || null, source: "cliente_antiga", stage: "agendado" }).select("id").single();
      lead = ins.data;
    } else if (nome) await supabase.from("leads").update({ name: nome }).eq("id", lead.id);
    if (!lead) { setMsg("Não foi possível cadastrar a cliente."); return; }
    const sv = servicos.filter((s) => sel.includes(s.codigo));
    const dur = sv.reduce((t, s) => t + s.duracao_min, 0);
    const ini = new Date(o.inicio);
    const { error } = await supabase.from("agendamentos").insert({
      lead_id: lead.id, servicos: sel, descricao: sv.map((s) => s.nome).join(" + "), inicio: ini.toISOString(),
      fim: new Date(ini.getTime() + dur * 60000).toISOString(), status: "confirmado", valor: sv.reduce((t, s) => t + Number(s.preco ?? 0), 0), origem: "equipe",
    });
    if (error) { setMsg(error.message); return; }
    await supabase.from("leads").update({ stage: "agendado" }).eq("id", lead.id);
    onDone();
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h3>Novo horário</h3>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <input placeholder="WhatsApp (71 99999-9999)" value={fone} onChange={(e) => setFone(e.target.value)} />
        <input placeholder="Nome da cliente" value={nome} onChange={(e) => setNome(e.target.value)} />
        <input type="date" value={data} onChange={(e) => setData(e.target.value)} title="Dia (vazio = próximos dias)" />
      </div>
      <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
        {servicos.map((s) => (
          <button key={s.codigo} className={`btn sm ${sel.includes(s.codigo) ? "primary" : ""}`}
            onClick={() => setSel((x) => x.includes(s.codigo) ? x.filter((c) => c !== s.codigo) : [...x, s.codigo])}>{s.nome}</button>
        ))}
      </div>
      <button className="btn" onClick={buscar}>Ver horários livres</button>
      {opcoes.length > 0 && <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
        {opcoes.map((o) => <button key={o.inicio} className="btn sm primary" onClick={() => marcar(o)}>Marcar {o.legivel}</button>)}
      </div>}
      {msg && <p className="muted">{msg}</p>}
    </div>
  );
}

function Bloqueios({ items, onChange }: { items: Bloqueio[]; onChange: () => void }) {
  const [ini, setIni] = useState(""); const [fim, setFim] = useState(""); const [motivo, setMotivo] = useState(""); const [err, setErr] = useState("");
  async function add() {
    setErr("");
    if (!ini || !fim) { setErr("Preencha início e fim."); return; }
    const { error } = await supabase.from("bloqueios").insert({ inicio: localToIso(ini), fim: localToIso(fim), motivo: motivo || null });
    if (error) { setErr(error.message); return; }
    setIni(""); setFim(""); setMotivo(""); onChange();
  }
  return (
    <div className="card">
      <h3><span className="row"><Lock size={15} />Bloquear horários</span></h3>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>A Laura não oferece horários bloqueados (folga, compromisso, horário já ocupado no Minha Agenda).</p>
      <div className="grid" style={{ gap: 6 }}>
        <input type="datetime-local" value={ini} onChange={(e) => setIni(e.target.value)} />
        <input type="datetime-local" value={fim} onChange={(e) => setFim(e.target.value)} />
        <input placeholder="Motivo (opcional)" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        <button className="btn" onClick={add}>Bloquear</button>
        {err && <div style={{ color: "var(--danger)" }}>{err}</div>}
      </div>
      {items.map((b) => (
        <div key={b.id} className="row" style={{ marginTop: 8, justifyContent: "space-between" }}>
          <span style={{ fontSize: 13 }}><b>{fmtWhen(b.inicio)}</b> até {fmtWhen(b.fim)}{b.motivo ? ` · ${b.motivo}` : ""}</span>
          <button className="btn ghost sm" title="Remover" onClick={async () => { await supabase.from("bloqueios").delete().eq("id", b.id); onChange(); }}><Trash2 size={14} /></button>
        </div>
      ))}
    </div>
  );
}

function LaserDays({ items, onChange }: { items: LaserDay[]; onChange: () => void }) {
  const [data, setData] = useState(""); const [ini, setIni] = useState("08:00"); const [fim, setFim] = useState("18:00"); const [vagas, setVagas] = useState(8); const [err, setErr] = useState("");
  async function add() {
    setErr("");
    if (!data) { setErr("Escolha a data."); return; }
    const { error } = await supabase.from("laser_days").insert({ data, inicio: ini, fim, vagas });
    if (error) { setErr(error.message); return; }
    setData(""); onChange();
  }
  return (
    <div className="card">
      <h3><span className="row"><Zap size={15} />Laser Day</span></h3>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Serviços de laser só são agendados nestas datas. Nesses dias a agenda normal fica fechada. Clientes da lista de espera aparecem no Funil (Lista Laser Day).</p>
      <div className="grid" style={{ gap: 6 }}>
        <input type="date" value={data} onChange={(e) => setData(e.target.value)} />
        <div className="row"><input type="time" value={ini} onChange={(e) => setIni(e.target.value)} /><input type="time" value={fim} onChange={(e) => setFim(e.target.value)} /></div>
        <label className="row" style={{ fontSize: 13 }}>Vagas <input type="number" min={1} value={vagas} onChange={(e) => setVagas(Number(e.target.value))} style={{ width: 80 }} /></label>
        <button className="btn" onClick={add}>Adicionar Laser Day</button>
        {err && <div style={{ color: "var(--danger)" }}>{err}</div>}
      </div>
      {items.map((l) => (
        <div key={l.id} className="row" style={{ marginTop: 8, justifyContent: "space-between" }}>
          <span style={{ fontSize: 13 }}><b>{new Date(l.data + "T12:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })}</b> · {l.inicio.slice(0, 5)}–{l.fim.slice(0, 5)} · {l.vagas} vagas</span>
          <button className="btn ghost sm" title="Remover" onClick={async () => { if (confirm("Remover este Laser Day?")) { await supabase.from("laser_days").delete().eq("id", l.id); onChange(); } }}><Trash2 size={14} /></button>
        </div>
      ))}
    </div>
  );
}
