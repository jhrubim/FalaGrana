-- Lançamentos recorrentes mensais (Planilha mês a mês)
-- Rodar uma vez no SQL Editor do Supabase ANTES de publicar a versão que usa estas tabelas.
-- É seguro rodar mais de uma vez e não altera lançamentos existentes.

-- 1) Modelo da recorrência: gera uma previsão (lançamento pendente) por mês
create table if not exists public.recorrencias (
  id           uuid primary key default gen_random_uuid(),
  grupo_id     uuid not null,
  usuario_id   uuid,
  tipo         text not null check (tipo in ('receita', 'despesa')),
  descricao    text not null,
  valor        numeric(14,2) not null check (valor > 0),
  dia_mes      int  not null check (dia_mes between 1 and 31),
  conta_id     uuid,
  categoria_id uuid,
  grupo        text,           -- cópia do grupo da categoria
  subgrupo     text,           -- cópia do subgrupo da categoria
  data_inicio  date not null,
  ativa        boolean not null default true,
  gerado_ate   text,           -- último mês gerado, 'AAAA-MM' (evita recriar o que o usuário apagou)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists idx_recorrencias_grupo on public.recorrencias (grupo_id, ativa);

-- 2) Liga cada previsão gerada à sua recorrência e ao mês de competência
alter table public.transacoes
  add column if not exists recorrencia_id  uuid,
  add column if not exists recorrencia_mes text;   -- 'AAAA-MM'

-- Uma previsão por recorrência e mês (linhas sem recorrência têm NULL e não conflitam)
create unique index if not exists uq_transacoes_recorrencia_mes
  on public.transacoes (recorrencia_id, recorrencia_mes);

-- 3) Acesso: só membros ativos da carteira; visualizador (viewer) só lê
alter table public.recorrencias enable row level security;

drop policy if exists recorrencias_select on public.recorrencias;
create policy recorrencias_select on public.recorrencias for select using (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = recorrencias.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
  )
);

drop policy if exists recorrencias_insert on public.recorrencias;
create policy recorrencias_insert on public.recorrencias for insert with check (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = recorrencias.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
      and m.papel <> 'viewer'
  )
);

drop policy if exists recorrencias_update on public.recorrencias;
create policy recorrencias_update on public.recorrencias for update using (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = recorrencias.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
      and m.papel <> 'viewer'
  )
);

drop policy if exists recorrencias_delete on public.recorrencias;
create policy recorrencias_delete on public.recorrencias for delete using (
  exists (
    select 1 from public.grupo_membros m
    where m.grupo_id = recorrencias.grupo_id
      and m.user_id = auth.uid()
      and m.status = 'ativo'
      and m.papel <> 'viewer'
  )
);
