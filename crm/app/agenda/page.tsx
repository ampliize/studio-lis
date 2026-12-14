"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarPlus, Check, ChevronLeft, ChevronRight, Lock, Search, Trash2, X, Zap } from "lucide-react";
import Shell from "@/components/Shell";
import { supabase, type Agendamento, type AgStatus, type Lead, type Servico } from "@/lib/supabase";
import { AG_STATUS, brl, displayName, fmtWhen } from "@/lib/labels";

type Row = Agendamento & { leads: Pick<Lead, "id" | "name" | "whatsapp_name" | "phone"> };
type Bloqueio = { id: string; inicio: string; fim: string; motivo: string | null; origem: string; cliente: string | null; servico: string | null };
type LaserDay = { id: string; data: string; inicio: string; fim: string; vagas: number; obs: string | null };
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
        <button className="btn primary" onClick={() => setNovo(true)}><CalendarPlus size={15} />Novo horário</button>
      </div>

      {novo && <NovoHorario onClose={() => setNovo(false)} onDone={() => { setNovo(false); load(); }} />}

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

const CATS: Record<string, string> = { sobrancelhas: "Sobrancelhas", cilios: "Cílios", labios: "Lábios", depilacao: "Depilação", laser: "Laser", combo: "Combos" };
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, "0") : ""}` : `${m} min`);
const foneFmt = (p: string) => { const d = p.replace(/^55/, ""); return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : p; };
const preco = (s: Servico) => (s.preco != null ? brl(s.preco) : s.preco_texto ?? "");
type Dia = { data: string; horas: string[]; aberto: boolean };
type Achado = Pick<Lead, "id" | "name" | "whatsapp_name" | "phone">;

function NovoHorario({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [cat, setCat] = useState("todos");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [de, setDe] = useState(hojeKey);
  const [dias, setDias] = useState<Dia[] | null>(null);
  const [dia, setDia] = useState<string | null>(null);
  const [hora, setHora] = useState<string | null>(null);
  const [cliente, setCliente] = useState<Achado | null>(null);
  const [q, setQ] = useState("");
  const [achados, setAchados] = useState<Achado[]>([]);
  const [fone, setFone] = useState("");
  const [nome, setNome] = useState("");
  const [msg, setMsg] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => { supabase.from("servicos").select("*").eq("ativo", true).eq("agendavel", true).order("ordem").then(({ data }) => setServicos((data as Servico[]) ?? [])); }, []);
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === "Escape" && onClose(); addEventListener("keydown", f); return () => removeEventListener("keydown", f); }, [onClose]);

  const escolhidos = sel.map((c) => servicos.find((s) => s.codigo === c)).filter(Boolean) as Servico[];
  const total = { min: escolhidos.reduce((t, s) => t + s.duracao_min, 0), valor: escolhidos.reduce((t, s) => t + Number(s.preco ?? 0), 0) };
  const laser = escolhidos.length ? escolhidos[0].so_laser_day : null;
  const cats = useMemo(() => [...new Set(servicos.map((s) => s.categoria))], [servicos]);
  const lista = useMemo(() => {
    const t = busca.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    return servicos.filter((s) => (cat === "todos" || s.categoria === cat)
      && (!t || s.nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().includes(t)));
  }, [servicos, cat, busca]);

  // horários livres: recarrega quando muda o serviço ou a quinzena
  useEffect(() => {
    setHora(null);
    if (!sel.length) { setDias(null); return; }
    let vivo = true;
    supabase.rpc("crm_horarios_periodo", { p_servicos: sel.join(","), p_de: de, p_dias: 14 }).then(({ data, error }) => {
      if (!vivo) return;
      const r = data as { ok: boolean; erro?: string; dias?: Dia[] } | null;
      if (error || !r?.ok) { setMsg(error?.message ?? r?.erro ?? "Não foi possível buscar horários."); setDias([]); return; }
      setMsg(""); setDias(r.dias ?? []);
      setDia((d) => (d && r.dias?.some((x) => x.data === d && x.horas.length) ? d : r.dias?.find((x) => x.horas.length)?.data ?? null));
    });
    return () => { vivo = false; };
  }, [sel, de]);

  // busca de cliente já cadastrada (nome ou WhatsApp)
  useEffect(() => {
    const t = q.replace(/[,()%*]/g, " ").trim(), dig = q.replace(/\D/g, "");
    if (t.length < 2) { setAchados([]); return; }
    const h = setTimeout(async () => {
      const filtro = [`name.ilike.%${t}%`, `whatsapp_name.ilike.%${t}%`, ...(dig.length >= 4 ? [`phone.ilike.%${dig}%`] : [])].join(",");
      const { data } = await supabase.from("leads").select("id,name,whatsapp_name,phone").or(filtro).order("last_inbound_at", { ascending: false, nullsFirst: false }).limit(6);
      setAchados((data as Achado[]) ?? []);
    }, 250);
    return () => clearTimeout(h);
  }, [q]);

  const toggle = (s: Servico) => setSel((x) => (x.includes(s.codigo) ? x.filter((c) => c !== s.codigo) : [...x, s.codigo]));
  const diaSel = dias?.find((d) => d.data === dia);
  const pronto = sel.length > 0 && dia && hora && (cliente || fone.replace(/\D/g, "").length >= 10);

  async function salvar() {
    if (!pronto || !dia || !hora) return;
    setSalvando(true); setMsg("");
    let leadId = cliente?.id;
    if (!leadId) {
      const phone = fone.replace(/\D/g, ""), full = phone.startsWith("55") ? phone : "55" + phone;
      const { data: ex } = await supabase.from("leads").select("id").eq("phone", full).maybeSingle();
      if (ex) { leadId = ex.id; if (nome) await supabase.from("leads").update({ name: nome }).eq("id", ex.id); }
      else {
        const ins = await supabase.from("leads").insert({ phone: full, name: nome || null, source: "cliente_antiga", stage: "agendado" }).select("id").single();
        leadId = ins.data?.id;
      }
    }
    if (!leadId) { setMsg("Não foi possível cadastrar a cliente."); setSalvando(false); return; }
    const ini = new Date(`${dia}T${hora}:00-03:00`);
    const { error } = await supabase.from("agendamentos").insert({
      lead_id: leadId, servicos: sel, descricao: escolhidos.map((s) => s.nome).join(" + "), inicio: ini.toISOString(),
      fim: new Date(ini.getTime() + total.min * 60000).toISOString(), status: "confirmado", valor: total.valor, origem: "equipe",
    });
    if (error) { setMsg(error.message); setSalvando(false); return; }
    await supabase.from("leads").update({ stage: "agendado" }).eq("id", leadId);
    onDone();
  }

  return (
    <div className="cal-overlay" onClick={onClose}>
      <div className="card nh" role="dialog" aria-modal="true" aria-label="Novo horário" onClick={(e) => e.stopPropagation()}>
        <div className="nh-head">
          <h2>Novo horário</h2>
          <button className="btn ghost sm" aria-label="Fechar" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="nh-body">
          <section className="nh-cat">
            <div className="nh-step"><span>1</span>Serviços</div>
            <div className="nh-search"><Search size={15} /><input placeholder="Buscar serviço" value={busca} onChange={(e) => setBusca(e.target.value)} /></div>
            <div className="nh-tabs">
              {["todos", ...cats].map((c) => <button key={c} className={cat === c ? "on" : ""} onClick={() => setCat(c)}>{c === "todos" ? "Todos" : CATS[c] ?? cap(c)}</button>)}
            </div>
            <div className="nh-list">
              {lista.map((s) => {
                const on = sel.includes(s.codigo), bloqueado = !on && laser !== null && s.so_laser_day !== laser;
                return (
                  <button key={s.codigo} className={`nh-item ${on ? "on" : ""}`} disabled={bloqueado} onClick={() => toggle(s)}
                    title={bloqueado ? "Laser só no Laser Day: marque separado dos outros serviços" : undefined}>
                    <span className="nh-check">{on && <Check size={13} />}</span>
                    <span className="nh-name">{s.nome}{s.so_laser_day && <small><Zap size={11} />Laser Day</small>}</span>
                    <span className="nh-meta"><b>{preco(s)}</b><span>{dur(s.duracao_min)}</span></span>
                  </button>
                );
              })}
              {lista.length === 0 && <p className="muted" style={{ padding: 12 }}>Nenhum serviço encontrado.</p>}
            </div>
          </section>

          <section className="nh-side">
            {escolhidos.length > 0 ? (
              <div className="nh-resumo">
                {escolhidos.map((s) => (
                  <div key={s.codigo} className="nh-chip"><span>{s.nome}</span><button aria-label={`Tirar ${s.nome}`} onClick={() => toggle(s)}><X size={13} /></button></div>
                ))}
                <div className="nh-total"><span>{dur(total.min)}</span><b>{brl(total.valor)}</b></div>
              </div>
            ) : <p className="muted nh-dica">Escolha um ou mais serviços para ver os horários livres.</p>}

            <div className="nh-step"><span>2</span>Dia e horário</div>
            {!sel.length ? <div className="nh-vazio">—</div> : !dias ? <div className="nh-vazio">Buscando horários…</div> : <>
              <div className="nh-days-bar">
                <button className="btn ghost sm" aria-label="Dias anteriores" disabled={de <= hojeKey()} onClick={() => setDe((d) => { const n = addDays(d, -14); return n < hojeKey() ? hojeKey() : n; })}><ChevronLeft size={16} /></button>
                <div className="nh-days">
                  {dias.map((d) => (
                    <button key={d.data} className={`nh-day ${d.data === dia ? "on" : ""}`} disabled={!d.horas.length} onClick={() => { setDia(d.data); setHora(null); }}>
                      <span>{SEMANA[(k2d(d.data).getUTCDay() + 6) % 7]}</span><b>{fmt(d.data, { day: "numeric" })}</b>
                      <small>{!d.aberto ? "fechado" : d.horas.length ? `${d.horas.length} livres` : "cheio"}</small>
                    </button>
                  ))}
                </div>
                <button className="btn ghost sm" aria-label="Próximos dias" onClick={() => setDe((d) => addDays(d, 14))}><ChevronRight size={16} /></button>
              </div>
              {diaSel ? (
                <>
                  <p className="nh-dia">{cap(fmt(diaSel.data, { weekday: "long", day: "numeric", month: "long" }))}</p>
                  <div className="nh-hours">
                    {diaSel.horas.map((h) => <button key={h} className={hora === h ? "on" : ""} onClick={() => setHora(h)}>{h}</button>)}
                  </div>
                </>
              ) : <div className="nh-vazio">{laser ? "Nenhum Laser Day com vaga nesses dias." : "Sem horários livres nesses dias. Veja os próximos."}</div>}
            </>}

            <div className="nh-step"><span>3</span>Cliente</div>
            {cliente ? (
              <div className="nh-cliente">
                <div><b>{displayName(cliente)}</b><span className="muted">{foneFmt(cliente.phone)}</span></div>
                <button className="btn ghost sm" onClick={() => setCliente(null)}>Trocar</button>
              </div>
            ) : (
              <div className="grid" style={{ gap: 8 }}>
                <div className="nh-search"><Search size={15} /><input placeholder="Buscar cliente por nome ou WhatsApp" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                {achados.length > 0 && (
                  <div className="nh-achados">
                    {achados.map((c) => <button key={c.id} onClick={() => { setCliente(c); setQ(""); setAchados([]); }}><b>{displayName(c)}</b><span>{foneFmt(c.phone)}</span></button>)}
                  </div>
                )}
                <p className="muted" style={{ margin: "4px 0 0", fontSize: 12 }}>Cliente nova:</p>
                <div className="row" style={{ gap: 8 }}>
                  <input placeholder="WhatsApp com DDD" inputMode="tel" value={fone} onChange={(e) => setFone(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                  <input placeholder="Nome" value={nome} onChange={(e) => setNome(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                </div>
              </div>
            )}
            {msg && <p style={{ color: "var(--danger)", fontSize: 13 }}>{msg}</p>}
          </section>
        </div>
        <div className="nh-foot">
          <span className="muted">{dia && hora ? `${cap(fmt(dia, { weekday: "short", day: "numeric", month: "short" }))} às ${hora} · ${dur(total.min)}` : "Escolha serviço, dia e horário"}</span>
          <button className="btn primary" disabled={!pronto || salvando} onClick={salvar}><CalendarPlus size={15} />{salvando ? "Agendando…" : "Agendar"}</button>
        </div>
      </div>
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
