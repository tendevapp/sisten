-- Briefing de Segurança: a lista de turmas só precisa saber SE cada
-- participante assinou ("x de y assinados"), não da imagem. A assinatura é um
-- PNG em base64 (~55 KB cada, 1,9 MB dos 2,3 MB da tabela) e a lista trazia
-- todas a cada abertura. Com esta coluna a lista lê o booleano e a imagem só
-- vem na turma aberta e nos PDFs.
alter table public.port_briefing_participantes
  add column if not exists assinado boolean
  generated always as (assinatura_digital is not null and assinatura_digital <> '') stored;
