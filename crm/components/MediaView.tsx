"use client";
import { FileDown, ImageOff, Loader2, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchMedia } from "@/lib/api";

export const MEDIA_TYPES = ["image", "sticker", "audio", "video", "document"];

// Tira o marcador "[imagem]", "[áudio]" etc. e devolve só a legenda/transcrição.
export function mediaCaption(type: string, content: string | null) {
  const c = (content ?? "").replace(/^\[(imagem|vídeo|figurinha|áudio|documento|foto[^\]]*)\]\s*/i, "").trim();
  return c;
}

export function MediaView({ waId, type, docName }: { waId: string; type: string; docName?: string }) {
  const auto = type === "image" || type === "sticker";
  const [state, setState] = useState<{ status: "idle" | "loading" | "ok" | "erro"; url?: string; error?: string }>({ status: "idle" });
  const box = useRef<HTMLDivElement>(null);

  async function load() {
    if (state.status === "loading" || state.status === "ok") return;
    setState({ status: "loading" });
    const r = await fetchMedia(waId, type);
    setState(r.url ? { status: "ok", url: r.url } : { status: "erro", error: r.error });
  }

  // Imagens carregam sozinhas quando aparecem na tela.
  useEffect(() => {
    if (!auto || !box.current) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) { io.disconnect(); load(); } }, { rootMargin: "200px" });
    io.observe(box.current);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waId]);

  if (state.status === "ok" && state.url) {
    if (type === "image" || type === "sticker")
      return <a href={state.url} target="_blank" rel="noreferrer"><img className={`media-img ${type}`} src={state.url} alt="" /></a>;
    if (type === "audio") return <audio className="media-audio" controls autoPlay src={state.url} />;
    if (type === "video") return <video className="media-img" controls autoPlay playsInline src={state.url} />;
    return <a className="btn sm" href={state.url} download={docName || "documento"}><FileDown size={14} />Salvar {docName || "documento"}</a>;
  }
  if (state.status === "erro")
    return <div className="media-ph muted"><ImageOff size={14} />{state.error || "Mídia não disponível."}</div>;
  if (state.status === "loading" || auto)
    return <div ref={box} className="media-ph muted"><Loader2 size={14} className="spin" />Carregando…</div>;
  const txt = type === "audio" ? "Ouvir áudio" : type === "video" ? "Ver vídeo" : "Abrir documento";
  return <button className="btn sm media-btn" onClick={load}>{type === "document" ? <FileDown size={14} /> : <Play size={14} />}{txt}</button>;
}
