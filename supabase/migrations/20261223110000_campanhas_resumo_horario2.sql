-- A tela de disparos lê campanhas_resumo; a view não tinha as colunas do 2º horário
-- (o * de uma view é fixado na criação), então o formulário aparecia sem o meio-dia.
create or replace view public.campanhas_resumo with (security_invoker = true) as
 SELECT c.id, c.nome, c.mensagem, c.midia_url, c.midia_tipo, c.status, c.inicio_em, c.janela_inicio, c.janela_fim,
    c.dias_semana, c.delay_min_seg, c.delay_max_seg, c.lote, c.pausa_lote_min, c.limite_dia, c.max_erros_seguidos,
    c.erros_seguidos, c.proximo_envio_em, c.pausa_motivo, c.criado_por, c.created_at, c.updated_at,
    count(e.id)::integer AS total,
    count(*) FILTER (WHERE e.status = 'enviado'::text)::integer AS enviados,
    count(*) FILTER (WHERE e.status = 'pendente'::text OR e.status = 'enviando'::text)::integer AS pendentes,
    count(*) FILTER (WHERE e.status = 'ignorado'::text)::integer AS ignorados,
    count(*) FILTER (WHERE e.status = 'erro'::text)::integer AS erros,
    count(*) FILTER (WHERE e.respondeu_em IS NOT NULL)::integer AS respostas,
    count(*) FILTER (WHERE e.status = 'enviado'::text AND (e.enviado_em AT TIME ZONE 'America/Bahia'::text)::date = (now() AT TIME ZONE 'America/Bahia'::text)::date)::integer AS enviados_hoje,
    c.janela2_inicio, c.janela2_fim
   FROM public.campanhas c
     LEFT JOIN public.campanha_envios e ON e.campanha_id = c.id
  GROUP BY c.id;
