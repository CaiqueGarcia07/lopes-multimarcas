-- =============================================================================
-- Lopes Multimarcas — CRM (fase 7): paridade com o CRM da Pererekar
--   1. Tarefas e agenda (próximo contato, tarefas automáticas)
--   2. Rodízio de leads entre vendedores, SLA e repasse automático
--   3. Pós-venda automático (7, 30 e 180 dias) e aniversário do cliente
--   4. Alerta de carro parado no estoque (45/60/90 dias) com sugestão de preço
--   5. Vitrine com "publicado"/"destaque" e ficha completa do carro
--   6. Cadastro de veículo pela placa (cache da Edge Function consulta-placa)
--   7. Automações agendadas (pg_cron a cada 15 min)
--
-- Como usar: no painel do Supabase, abra "SQL Editor" > "New query",
-- cole este arquivo inteiro e clique em "Run". Pode rodar mais de uma vez.
-- Pré-requisito: fases anteriores (schema.sql até schema-crm-v6.sql).
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. COLUNAS NOVAS
-- -----------------------------------------------------------------------------
-- Data de entrada no pátio: base do alerta de carro parado. Nos carros que já
-- existiam, a entrada é a data em que foram cadastrados.
do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'veiculos' and column_name = 'entrou_em') then
    alter table public.veiculos add column entrou_em date not null default current_date;
    alter table public.veiculos disable trigger user;
    update public.veiculos set entrou_em = criado_em::date;
    alter table public.veiculos enable trigger user;
  end if;
end $$;

alter table public.veiculos
  add column if not exists vendido_em timestamptz,
  add column if not exists slug text unique check (slug is null or slug ~ '^[a-z0-9-]+$'),
  add column if not exists marca text,
  add column if not exists modelo text,
  add column if not exists versao text,
  add column if not exists motor text,
  add column if not exists opcionais text[] not null default '{}',
  add column if not exists descricao text,
  add column if not exists observacoes_site text,
  add column if not exists alerta text,
  add column if not exists destaque boolean not null default false,
  add column if not exists publicado boolean not null default true;

alter table public.propostas
  add column if not exists atribuido_em timestamptz,
  add column if not exists primeiro_contato_em timestamptz,
  add column if not exists repasses smallint not null default 0,
  add column if not exists vendido_em timestamptz;
create index if not exists propostas_celular_idx on public.propostas (celular);
create index if not exists propostas_resp_idx    on public.propostas (responsavel);

-- Fichas antigas: quem já passou de "novo" conta como contatado, e as vendas
-- ganham data, para o dashboard e o pós-venda terem base.
-- Gatilhos desligados só aqui, para não mexer em atualizado_em nem disparar automações.
alter table public.propostas disable trigger user;
update public.propostas
   set primeiro_contato_em = coalesce(primeiro_contato_em, case when status <> 'novo' then atualizado_em end),
       vendido_em = coalesce(vendido_em, case when status = 'convertido' then atualizado_em end),
       atribuido_em = coalesce(atribuido_em, case when responsavel is not null then criado_em end)
 where (status <> 'novo' and primeiro_contato_em is null)
    or (status = 'convertido' and vendido_em is null)
    or (responsavel is not null and atribuido_em is null);
alter table public.propostas enable trigger user;

-- Nome do vendedor e participação no rodízio de leads novos.
alter table public.perfis
  add column if not exists nome text,
  add column if not exists recebe_leads boolean not null default true;

-- Regras das automações (editáveis em Administração > Automações).
insert into public.crm_config (chave, dados) values
  ('automacoes', '{
     "sla_horas": 2,
     "repasse_automatico": true,
     "repasses_max": 1,
     "expediente_inicio": 8,
     "expediente_fim": 18,
     "posvenda_dias": [7, 30, 180],
     "aniversario": true,
     "estoque_parado_dias": [45, 60, 90]
   }'::jsonb),
  ('rodizio', '{"ultimo": null}'::jsonb)
on conflict (chave) do nothing;

-- -----------------------------------------------------------------------------
-- 2. TAREFAS E AGENDA
-- -----------------------------------------------------------------------------
create table if not exists public.tarefas (
  id uuid primary key default gen_random_uuid(),
  proposta_id uuid references public.propostas (id) on delete cascade,
  veiculo_id uuid references public.veiculos (id) on delete cascade,
  tipo text not null default 'contato'
    check (tipo in ('contato','primeiro_contato','visita','documentos','pos_venda','aniversario','estoque','outro')),
  titulo text not null,
  detalhe text,
  vence_em timestamptz not null,
  situacao text not null default 'aberta' check (situacao in ('aberta','concluida','cancelada')),
  concluida_em timestamptz,
  concluida_por text,
  responsavel text,                   -- e-mail; nulo = qualquer pessoa da equipe
  -- Modelo de WhatsApp sugerido ao abrir a tarefa.
  modelo_whatsapp text,
  -- Tarefas automáticas: chave única evita duplicar quando a automação roda de novo.
  chave_auto text unique,
  criado_por text,
  criado_em timestamptz not null default now()
);
create index if not exists tarefas_abertas_idx on public.tarefas (vence_em) where situacao = 'aberta';
create index if not exists tarefas_proposta_idx on public.tarefas (proposta_id);
create index if not exists tarefas_veiculo_idx on public.tarefas (veiculo_id);

-- Cache da consulta por placa (Edge Function consulta-placa). Cada consulta ao
-- provedor é paga; a mesma placa é reaproveitada por 30 dias. Só a função lê
-- e grava (service role): RLS ligada e nenhuma política para a equipe.
create table if not exists public.consultas_placa (
  placa text primary key check (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  dados jsonb not null,
  consultado_em timestamptz not null default now()
);


-- Cache da consulta por placa (Edge Function consulta-placa). Cada consulta ao
-- provedor é paga; a mesma placa é reaproveitada por 30 dias. Só a função lê
-- e grava (service role): RLS ligada e nenhuma política para a equipe.
create table if not exists public.consultas_placa (
  placa text primary key check (placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'),
  dados jsonb not null,
  consultado_em timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. FUNÇÕES AUXILIARES
-- -----------------------------------------------------------------------------
-- Regras das automações, com padrão para chave ausente.
create or replace function public.cfg_automacoes() returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"sla_horas":2,"repasse_automatico":true,"repasses_max":1,
           "expediente_inicio":8,"expediente_fim":18,"posvenda_dias":[7,30,180],
           "aniversario":true,"estoque_parado_dias":[45,60,90]}'::jsonb
         || coalesce((select dados from public.crm_config where chave = 'automacoes'), '{}'::jsonb);
$$;

create or replace function public.agora_sp() returns timestamp
language sql stable as $$ select now() at time zone 'America/Sao_Paulo'; $$;

-- Próximo vendedor do rodízio. O lock serializa chegadas simultâneas, senão
-- dois leads no mesmo segundo cairiam para a mesma pessoa.
create or replace function public.proximo_vendedor(p_excluir text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_ultimo text;
  v_proximo text;
begin
  perform pg_advisory_xact_lock(hashtext('lopes-rodizio'));
  select dados ->> 'ultimo' into v_ultimo from public.crm_config where chave = 'rodizio';

  select email into v_proximo from public.perfis
   where recebe_leads and email is distinct from p_excluir and email > coalesce(v_ultimo, '')
   order by email limit 1;
  if v_proximo is null then
    select email into v_proximo from public.perfis
     where recebe_leads and email is distinct from p_excluir
     order by email limit 1;
  end if;

  if v_proximo is not null then
    insert into public.crm_config (chave, dados) values ('rodizio', jsonb_build_object('ultimo', v_proximo))
    on conflict (chave) do update set dados = excluded.dados, atualizado_em = now();
  end if;
  return v_proximo;
end; $$;

create or replace function public.gerar_protocolo() returns text
language sql volatile as $$
  select 'LM-' || to_char(public.agora_sp(), 'YYYYMMDD') || '-' ||
         upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
$$;

-- Cria tarefa automática sem duplicar.
create or replace function public.criar_tarefa_auto(
  p_chave text, p_tipo text, p_titulo text, p_vence timestamptz,
  p_proposta uuid default null, p_veiculo uuid default null,
  p_responsavel text default null, p_modelo text default null, p_detalhe text default null
) returns void
language sql security definer set search_path = public as $$
  insert into public.tarefas (chave_auto, tipo, titulo, vence_em, proposta_id, veiculo_id,
                              responsavel, modelo_whatsapp, detalhe, criado_por)
  values (p_chave, p_tipo, p_titulo, p_vence, p_proposta, p_veiculo,
          p_responsavel, p_modelo, p_detalhe, 'automação')
  on conflict (chave_auto) do nothing;
$$;

create or replace function public.slugify(p text) returns text
language sql immutable as $$
  select trim(both '-' from regexp_replace(lower(translate(coalesce(p, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9]+', '-', 'g'));
$$;


-- -----------------------------------------------------------------------------
-- 4. GATILHOS
-- -----------------------------------------------------------------------------
-- A venda que marca o carro como vendido passa a ser feita em
-- propostas_depois_atualizar (abaixo), junto com o pós-venda.
drop trigger if exists propostas_venda_marca_veiculo on public.propostas;
drop function if exists public.marcar_veiculo_vendido();

drop trigger if exists veiculos_atualizado_em on public.veiculos;
create trigger veiculos_atualizado_em before update on public.veiculos
  for each row execute function public.set_atualizado_em();

-- Veículo: slug automático (vitrine) e data de venda.
create or replace function public.veiculos_antes_salvar() returns trigger
language plpgsql set search_path = public as $$
declare v_base text; v_n int := 1;
begin
  if new.slug is null or new.slug = '' then
    v_base := public.slugify(concat_ws(' ',
      coalesce(nullif(concat_ws(' ', new.marca, new.modelo, new.versao), ''), replace(new.nome, '/', ' ')),
      split_part(coalesce(new.ano_modelo, ''), '/', -1)));
    new.slug := v_base;
    while exists (select 1 from public.veiculos where slug = new.slug and id <> new.id) loop
      v_n := v_n + 1; new.slug := v_base || '-' || v_n;
    end loop;
  end if;
  if new.status = 'vendido' and (tg_op = 'INSERT' or old.status <> 'vendido') then
    new.vendido_em := coalesce(new.vendido_em, now());
  elsif new.status <> 'vendido' then
    new.vendido_em := null;
  end if;
  return new;
end; $$;
drop trigger if exists veiculos_antes_salvar on public.veiculos;
create trigger veiculos_antes_salvar before insert or update on public.veiculos
  for each row execute function public.veiculos_antes_salvar();

-- Ficha chegando: o site não escolhe situação nem negociação; o rodízio
-- escolhe o vendedor.
create or replace function public.propostas_antes_inserir() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'anon' then
    new.status := 'novo';
    new.responsavel := null;
    new.valor_venda_centavos := null;
    new.instituicao_financeira := null;
    new.observacoes := null;
    new.repasses := 0;
    new.primeiro_contato_em := null;
    new.vendido_em := null;
    new.criado_em := now();
  end if;
  if new.responsavel is null then
    new.responsavel := public.proximo_vendedor();
  end if;
  new.atribuido_em := coalesce(new.atribuido_em, now());
  return new;
end; $$;
drop trigger if exists propostas_antes_inserir on public.propostas;
create trigger propostas_antes_inserir before insert on public.propostas
  for each row execute function public.propostas_antes_inserir();

-- Lead novo já nasce com a tarefa de primeiro contato, vencendo no SLA.
create or replace function public.propostas_depois_inserir() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_cfg jsonb := public.cfg_automacoes();
begin
  if new.status = 'novo' then
    perform public.criar_tarefa_auto(
      'primeiro:' || new.id, 'primeiro_contato',
      'Primeiro contato com ' || coalesce(split_part(new.nome, ' ', 1), 'cliente'),
      now() + make_interval(hours => (v_cfg ->> 'sla_horas')::int),
      new.id, null, new.responsavel,
      case when new.origem = 'site-contato' then 'contato_site' else 'primeiro_contato' end);
  end if;
  return new;
end; $$;
drop trigger if exists propostas_depois_inserir on public.propostas;
create trigger propostas_depois_inserir after insert on public.propostas
  for each row execute function public.propostas_depois_inserir();

create or replace function public.propostas_antes_atualizar() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'novo' and new.status <> 'novo' then
    new.primeiro_contato_em := coalesce(new.primeiro_contato_em, now());
  end if;
  if new.status = 'convertido' and old.status is distinct from 'convertido' then
    new.vendido_em := coalesce(new.vendido_em, now());
  elsif new.status <> 'convertido' then
    new.vendido_em := null;
  end if;
  if new.responsavel is distinct from old.responsavel then
    new.atribuido_em := now();
  end if;
  return new;
end; $$;
drop trigger if exists propostas_antes_atualizar on public.propostas;
create trigger propostas_antes_atualizar before update on public.propostas
  for each row execute function public.propostas_antes_atualizar();

create or replace function public.propostas_depois_atualizar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb := public.cfg_automacoes();
  v_dia int;
  v_primeiro text := coalesce(split_part(new.nome, ' ', 1), 'cliente');
begin
  -- Saiu de "novo": primeiro contato feito.
  if old.status = 'novo' and new.status <> 'novo' then
    update public.tarefas set situacao = 'concluida', concluida_em = now(), concluida_por = 'automação'
     where chave_auto = 'primeiro:' || new.id and situacao = 'aberta';
  end if;

  -- Troca de vendedor leva junto as tarefas em aberto da ficha.
  if new.responsavel is distinct from old.responsavel then
    update public.tarefas set responsavel = new.responsavel
     where proposta_id = new.id and situacao = 'aberta';
  end if;

  -- Venda concluída: carro sai da vitrine e o pós-venda é agendado.
  if new.status = 'convertido' and old.status is distinct from 'convertido' then
    if new.veiculo_id is not null then
      update public.veiculos set status = 'vendido' where id = new.veiculo_id and status <> 'vendido';
    end if;
    for v_dia in select jsonb_array_elements_text(v_cfg -> 'posvenda_dias')::int loop
      perform public.criar_tarefa_auto(
        'posvenda' || v_dia || ':' || new.id, 'pos_venda',
        'Pós-venda de ' || v_dia || ' dias — ' || v_primeiro,
        date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
          + make_interval(days => v_dia, hours => 10),
        new.id, null, new.responsavel, 'pos_venda_' || v_dia);
    end loop;
  elsif new.status = 'convertido' and new.veiculo_id is distinct from old.veiculo_id
        and new.veiculo_id is not null then
    update public.veiculos set status = 'vendido' where id = new.veiculo_id and status <> 'vendido';
  end if;

  -- Ficha encerrada sem venda: tarefas de contato em aberto perdem o sentido.
  if new.status in ('reprovado','arquivado') and old.status is distinct from new.status then
    update public.tarefas set situacao = 'cancelada', concluida_em = now(), concluida_por = 'automação'
     where proposta_id = new.id and situacao = 'aberta' and tipo in ('contato','primeiro_contato','visita','documentos');
  end if;
  return new;
end; $$;
drop trigger if exists propostas_depois_atualizar on public.propostas;
create trigger propostas_depois_atualizar after update on public.propostas
  for each row execute function public.propostas_depois_atualizar();

-- Anotação da equipe no follow-up conta como primeiro contato. Mensagem do
-- site e notas automáticas (repasse) não: o cliente ainda não foi atendido.
create or replace function public.followups_depois_inserir() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.autor, '') not in ('automação', 'site') then
    update public.propostas set primeiro_contato_em = now()
     where id = new.proposta_id and primeiro_contato_em is null;
    update public.tarefas set situacao = 'concluida', concluida_em = now(), concluida_por = new.autor
     where chave_auto = 'primeiro:' || new.proposta_id and situacao = 'aberta';
  end if;
  return new;
end; $$;
drop trigger if exists followups_depois_inserir on public.followups;
create trigger followups_depois_inserir after insert on public.followups
  for each row execute function public.followups_depois_inserir();


-- -----------------------------------------------------------------------------
-- 5. AUTOMAÇÕES AGENDADAS
-- -----------------------------------------------------------------------------
create or replace function public.repassar_lead(p_id uuid, p_motivo text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_atual text; v_novo text; v_quem text := coalesce(auth.jwt() ->> 'email', 'automação');
begin
  select responsavel into v_atual from public.propostas where id = p_id for update;
  if not found then raise exception 'Ficha não encontrada'; end if;
  v_novo := public.proximo_vendedor(v_atual);
  if v_novo is null or v_novo = v_atual then return v_atual; end if;
  update public.propostas set responsavel = v_novo, repasses = repasses + 1 where id = p_id;
  -- Quem recebe o lead ganha o prazo inteiro do SLA para o primeiro contato.
  update public.tarefas
     set vence_em = now() + make_interval(hours => (public.cfg_automacoes() ->> 'sla_horas')::int)
   where chave_auto = 'primeiro:' || p_id and situacao = 'aberta';
  insert into public.followups (proposta_id, autor, nota)
  values (p_id, 'automação', 'Lead repassado por ' || v_quem || ' de ' || coalesce(v_atual, 'ninguém')
          || ' para ' || v_novo || coalesce('. ' || p_motivo, '.'));
  return v_novo;
end; $$;

create or replace function public.executar_automacoes() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg jsonb := public.cfg_automacoes();
  v_agora timestamp := public.agora_sp();
  v_hoje date := v_agora::date;
  v_hora int := extract(hour from v_agora);
  v_no_expediente boolean;
  v_repassados int := 0;
  v_aniv int := 0;
  v_parados int := 0;
  r record;
  v_limite int;
begin
  v_no_expediente := v_hora >= (v_cfg ->> 'expediente_inicio')::int
                 and v_hora <  (v_cfg ->> 'expediente_fim')::int
                 and extract(dow from v_agora) <> 0;

  -- a) SLA: lead novo sem contato além do prazo passa para o próximo do rodízio.
  if (v_cfg ->> 'repasse_automatico')::boolean and v_no_expediente then
    for r in
      select id from public.propostas
       where status = 'novo' and primeiro_contato_em is null
         and repasses < (v_cfg ->> 'repasses_max')::int
         and atribuido_em < now() - make_interval(hours => (v_cfg ->> 'sla_horas')::int)
       for update skip locked
    loop
      perform public.repassar_lead(r.id, 'Sem contato dentro do prazo de ' || (v_cfg ->> 'sla_horas') || 'h');
      v_repassados := v_repassados + 1;
    end loop;
  end if;

  -- b) Aniversário de quem comprou na loja.
  if (v_cfg ->> 'aniversario')::boolean then
    for r in
      select id, nome, responsavel from public.propostas
       where status = 'convertido'
         and (dados -> 'cliente' ->> 'dataNascimento') ~ '^\d{4}-\d{2}-\d{2}$'
         and to_char((dados -> 'cliente' ->> 'dataNascimento')::date, 'MM-DD') = to_char(v_hoje, 'MM-DD')
    loop
      perform public.criar_tarefa_auto(
        'aniv:' || r.id || ':' || extract(year from v_hoje), 'aniversario',
        'Aniversário de ' || coalesce(split_part(r.nome, ' ', 1), 'cliente'),
        (v_hoje + time '09:00') at time zone 'America/Sao_Paulo',
        r.id, null, r.responsavel, 'aniversario');
      v_aniv := v_aniv + 1;
    end loop;
  end if;

  -- c) Carro parado: uma tarefa por faixa atingida (45, 60, 90 dias...),
  --    só a maior faixa, para um carro antigo não gerar três de uma vez.
  for r in select id, nome, entrou_em, preco_centavos from public.veiculos where status = 'disponivel' loop
    select max(d) into v_limite
      from (select jsonb_array_elements_text(v_cfg -> 'estoque_parado_dias')::int d) faixas
     where r.entrou_em + d <= v_hoje;
    if v_limite is not null then
      perform public.criar_tarefa_auto(
        'parado:' || r.id || ':' || v_limite, 'estoque',
        'Carro parado há ' || v_limite || '+ dias: revisar preço',
        (v_hoje + time '09:00') at time zone 'America/Sao_Paulo',
        null, r.id, null, null, r.nome);
      v_parados := v_parados + 1;
    end if;
  end loop;

  return jsonb_build_object('repassados', v_repassados, 'aniversarios', v_aniv, 'estoque_parado', v_parados);
end; $$;


-- -----------------------------------------------------------------------------
-- 6. CONTATO DE SITE → lead no CRM
-- Pronto para quando o site da loja enviar o formulário de contato direto
-- para o CRM. Fica fechado ao público até lá: para liberar, rode
--   grant execute on function public.registrar_contato_site(text, text, text, text, text) to anon;
-- -----------------------------------------------------------------------------
create or replace function public.registrar_contato_site(
  p_nome text, p_celular text, p_mensagem text,
  p_veiculo text default null, p_veiculo_slug text default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_nome text := left(btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')), 80);
  v_cel text := regexp_replace(coalesce(p_celular, ''), '\D', '', 'g');
  v_msg text := left(btrim(coalesce(p_mensagem, '')), 1000);
  v_veic_txt text := nullif(left(btrim(coalesce(p_veiculo, '')), 120), '');
  v_veic public.veiculos%rowtype;
  v_existente public.propostas%rowtype;
  v_protocolo text;
begin
  if v_cel ~ '^55\d{10,11}$' then v_cel := substr(v_cel, 3); end if;
  if length(v_nome) < 2 then raise exception 'nome_invalido'; end if;
  if v_cel !~ '^\d{10,11}$' then raise exception 'celular_invalido'; end if;
  if length(v_msg) < 5 then raise exception 'mensagem_invalida'; end if;

  -- Freio contra robôs: no máximo 30 contatos do site por 10 minutos.
  if (select count(*) from public.propostas
       where origem = 'site-contato' and criado_em > now() - interval '10 minutes') >= 30 then
    raise exception 'limite_excedido';
  end if;

  if p_veiculo_slug is not null then
    select * into v_veic from public.veiculos where slug = p_veiculo_slug;
  end if;

  -- Mesmo celular com ficha em aberto: vira anotação na ficha existente, não lead duplicado.
  select * into v_existente from public.propostas
   where celular = v_cel and status not in ('convertido','arquivado','reprovado')
   order by criado_em desc limit 1;
  if found then
    insert into public.followups (proposta_id, autor, nota)
    values (v_existente.id, 'site',
            'Nova mensagem pelo site' || coalesce(' sobre ' || coalesce(v_veic.nome, v_veic_txt), '') || ': ' || v_msg);
    update public.propostas set atualizado_em = now(),
           veiculo_id = coalesce(veiculo_id, v_veic.id)
     where id = v_existente.id;
    perform public.criar_tarefa_auto(
      'retorno-site:' || v_existente.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 'contato',
      'Responder nova mensagem do site — ' || coalesce(split_part(v_existente.nome, ' ', 1), 'cliente'),
      now() + make_interval(hours => (public.cfg_automacoes() ->> 'sla_horas')::int),
      v_existente.id, null, v_existente.responsavel, 'contato_site');
    return v_existente.protocolo;
  end if;

  v_protocolo := public.gerar_protocolo();
  insert into public.propostas (protocolo, nome, celular, dados, consentimento_autorizado,
                                consentimento_texto_versao, origem, veiculo_id)
  values (v_protocolo, v_nome, v_cel,
          jsonb_build_object(
            'cliente', jsonb_build_object('nome', v_nome),
            'mensagemSite', v_msg,
            'veiculoInteresse', case when v_veic.id is not null
              then jsonb_build_object('id', v_veic.id, 'nome', v_veic.nome, 'precoCentavos', v_veic.preco_centavos)
              when v_veic_txt is not null then jsonb_build_object('nome', v_veic_txt) end),
          -- O aceite do site cobre o contato, não a análise de crédito.
          false, 'contato-site-1.0', 'site-contato', v_veic.id);
  return v_protocolo;
end; $$;


-- -----------------------------------------------------------------------------
-- 7. SEGURANÇA (RLS)
-- -----------------------------------------------------------------------------
alter table public.tarefas         enable row level security;
alter table public.consultas_placa enable row level security;

drop policy if exists "equipe_tarefas" on public.tarefas;
create policy "equipe_tarefas" on public.tarefas for all to authenticated using (true) with check (true);
revoke all on public.tarefas, public.consultas_placa from anon;

-- Vitrine da ficha de financiamento: só carros disponíveis e publicados.
drop policy if exists "anon_le_vitrine" on public.veiculos;
create policy "anon_le_vitrine" on public.veiculos for select to anon
  using (status = 'disponivel' and publicado);
grant select (slug, marca, modelo, versao, motor, opcionais, descricao, observacoes_site, alerta, destaque)
  on public.veiculos to anon;

-- Funções: por padrão ninguém de fora executa. Libera só o necessário.
revoke execute on all functions in schema public from public, anon;
grant execute on function public.repassar_lead(uuid, text) to authenticated;
grant execute on function public.executar_automacoes() to authenticated;
grant execute on function public.registrar_contato_site(text, text, text, text, text) to authenticated;
grant execute on function public.eh_admin() to authenticated;
-- Usadas por gatilhos que rodam com o papel de quem salva (inclusive a ficha pública).
grant execute on function public.slugify(text), public.agora_sp(), public.set_atualizado_em() to anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
revoke execute on function
  public.cfg_automacoes(),
  public.criar_tarefa_auto(text, text, text, timestamptz, uuid, uuid, text, text, text),
  public.proximo_vendedor(text),
  public.gerar_protocolo(),
  public.followups_depois_inserir(),
  public.propostas_antes_inserir(),
  public.propostas_depois_inserir(),
  public.propostas_antes_atualizar(),
  public.propostas_depois_atualizar(),
  public.veiculos_antes_salvar()
from public, anon, authenticated;
alter function public.agora_sp() set search_path = public;
alter function public.gerar_protocolo() set search_path = public;
alter function public.slugify(text) set search_path = public;

-- -----------------------------------------------------------------------------
-- 8. TEMPO REAL + AGENDADOR
-- -----------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname='supabase_realtime' and schemaname='public' and tablename='tarefas')
  then alter publication supabase_realtime add table public.tarefas; end if;
end $$;

create extension if not exists pg_cron;
select cron.unschedule('lopes-automacoes')
 where exists (select 1 from cron.job where jobname = 'lopes-automacoes');
select cron.schedule('lopes-automacoes', '*/15 * * * *', 'select public.executar_automacoes()');

-- Nomes da equipe (aparecem no rodízio, na esteira e na agenda). Ajuste os
-- e-mails e rode, ou edite em Administração > Equipe:
-- update public.perfis set nome = 'Fulano' where email = 'fulano@lopesmultimarcas.com.br';
