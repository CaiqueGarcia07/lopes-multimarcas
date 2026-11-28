-- =============================================================================
-- Lopes Multimarcas: reforço de segurança (schema v8) (auditoria de 2026-11-28)
--
-- 1. "Logado" deixa de bastar: só quem está em public.perfis (a equipe)
--    lê ou altera dados do CRM, anexos e fotos. Uma conta criada por fora,
--    pelo cadastro público do Supabase, não enxerga nada.
-- 2. Regras das automações e do rodízio (crm_config): só admin altera. A
--    equipe continua editando os modelos de WhatsApp.
-- 3. Repasse manual e execução das automações exigem ser da equipe.
-- 4. Formulário público: no máximo 20 fichas por 10 minutos e dados até 64 KB.
-- 5. Contato do site não devolve mais o protocolo da ficha já existente.
-- 6. Buckets aceitam só os tipos de arquivo usados pelo CRM, com limite de tamanho.
-- 7. A placa deixa de aparecer na vitrine pública.
--
-- Como usar: SQL Editor > New query > colar tudo > Run. Pode rodar de novo.
-- ANTES: confira que todo usuário da equipe tem linha em public.perfis, senão
-- ele perde o acesso:
--   select u.email from auth.users u
--   left join public.perfis p on lower(p.email) = lower(u.email)
--   where p.email is null;
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Quem é da equipe
-- -----------------------------------------------------------------------------
create or replace function public.eh_equipe() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis
                 where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

create or replace function public.eh_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis
                 where lower(email) = lower(auth.jwt() ->> 'email') and papel = 'admin');
$$;

revoke execute on function public.eh_equipe() from public, anon;
grant execute on function public.eh_equipe(), public.eh_admin() to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Tabelas do CRM: troca "using (true)" por "é da equipe"
-- Apaga todas as policies de "authenticated" dessas tabelas, qualquer que
-- seja o nome que tinham, e recria.
-- -----------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select policyname, tablename from pg_policies
     where schemaname = 'public'
       and tablename in ('propostas','veiculos','followups','crm_config','mercado_mensal','tarefas','perfis')
       and 'authenticated' = any (roles)
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "equipe_propostas" on public.propostas for all to authenticated
  using (public.eh_equipe()) with check (public.eh_equipe());
create policy "equipe_veiculos" on public.veiculos for all to authenticated
  using (public.eh_equipe()) with check (public.eh_equipe());
create policy "equipe_followups" on public.followups for all to authenticated
  using (public.eh_equipe()) with check (public.eh_equipe());
create policy "equipe_tarefas" on public.tarefas for all to authenticated
  using (public.eh_equipe()) with check (public.eh_equipe());
create policy "equipe_mercado" on public.mercado_mensal for all to authenticated
  using (public.eh_equipe()) with check (public.eh_equipe());

-- Perfis: a equipe lê; só admin cria, altera ou remove.
create policy "equipe_le_perfis" on public.perfis for select to authenticated
  using (public.eh_equipe());
create policy "admin_perfis" on public.perfis for all to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

-- Configurações: a equipe lê tudo e edita só os modelos de WhatsApp;
-- automações e rodízio, só admin.
create policy "equipe_le_crm_config" on public.crm_config for select to authenticated
  using (public.eh_equipe());
create policy "edita_crm_config" on public.crm_config for all to authenticated
  using (public.eh_admin() or (public.eh_equipe() and chave = 'modelos_whatsapp'))
  with check (public.eh_admin() or (public.eh_equipe() and chave = 'modelos_whatsapp'));

-- -----------------------------------------------------------------------------
-- 3. Funções que a equipe chama direto
-- -----------------------------------------------------------------------------
create or replace function public.repassar_lead(p_id uuid, p_motivo text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_atual text; v_novo text; v_quem text := coalesce(auth.jwt() ->> 'email', 'automação');
begin
  -- Chamada pela API precisa ser da equipe; o agendador (sem JWT) passa.
  if auth.role() in ('anon', 'authenticated') and not public.eh_equipe() then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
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

-- executar_automacoes: a função original fica só para o agendador (pg_cron,
-- que roda como postgres). O CRM passa a chamar esta, que confere a equipe.
create or replace function public.executar_automacoes_api() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_equipe() then raise exception 'sem_permissao' using errcode = '42501'; end if;
  return public.executar_automacoes();
end; $$;
revoke execute on function public.executar_automacoes() from public, anon, authenticated;
revoke execute on function public.executar_automacoes_api() from public, anon;
grant execute on function public.executar_automacoes_api() to authenticated;
grant execute on function public.repassar_lead(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Formulário público: freio e tamanho
-- -----------------------------------------------------------------------------
create or replace function public.propostas_freio_anon() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.role() = 'anon' then
    if (select count(*) from public.propostas
         where origem = new.origem and criado_em > now() - interval '10 minutes') >= 20 then
      raise exception 'limite_excedido' using errcode = '54000';
    end if;
  end if;
  return new;
end; $$;
revoke execute on function public.propostas_freio_anon() from public, anon, authenticated;
drop trigger if exists propostas_freio_anon on public.propostas;
create trigger propostas_freio_anon before insert on public.propostas
  for each row execute function public.propostas_freio_anon();

drop policy if exists "anon_insere_ficha" on public.propostas;
drop policy if exists "anon_insert_only" on public.propostas;
create policy "anon_insere_ficha" on public.propostas for insert to anon
  with check (consentimento_autorizado = true and cpf is not null
              and origem = 'site-lopes-multimarcas'
              and octet_length(dados::text) <= 65536);

-- -----------------------------------------------------------------------------
-- 5. Contato do site: não revela a ficha de outra pessoa pelo celular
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
            'Nova mensagem pelo site (nome informado: ' || v_nome || ')'
            || coalesce(' sobre ' || coalesce(v_veic.nome, v_veic_txt), '') || ': ' || v_msg);
    update public.propostas set atualizado_em = now(),
           veiculo_id = coalesce(veiculo_id, v_veic.id)
     where id = v_existente.id;
    perform public.criar_tarefa_auto(
      'retorno-site:' || v_existente.id || ':' || to_char(now(), 'YYYYMMDDHH24MI'), 'contato',
      'Responder nova mensagem do site — ' || coalesce(split_part(v_existente.nome, ' ', 1), 'cliente'),
      now() + make_interval(hours => (public.cfg_automacoes() ->> 'sla_horas')::int),
      v_existente.id, null, v_existente.responsavel, 'contato_site');
    -- Não devolve o protocolo: quem chama só sabe o celular, não é dono da ficha.
    return 'recebido';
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
  return 'recebido';
end; $$;

-- -----------------------------------------------------------------------------
-- 6. Storage: só a equipe, só os tipos certos
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values ('anexos', 'anexos', false,
        array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf'], 15728640)
on conflict (id) do update set public = false,
  allowed_mime_types = excluded.allowed_mime_types, file_size_limit = excluded.file_size_limit;

insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values ('veiculos', 'veiculos', true,
        array['image/jpeg','image/png','image/webp','image/avif'], 10485760)
on conflict (id) do update set public = true,
  allowed_mime_types = excluded.allowed_mime_types, file_size_limit = excluded.file_size_limit;

do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
     where schemaname = 'storage' and tablename = 'objects'
       and 'authenticated' = any (roles)
       and coalesce(qual, '') || coalesce(with_check, '') ~ 'bucket_id = ''(anexos|veiculos)''::text'
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

create policy "equipe_le_anexos" on storage.objects for select to authenticated
  using (bucket_id = 'anexos' and public.eh_equipe());
create policy "equipe_sobe_anexos" on storage.objects for insert to authenticated
  with check (bucket_id = 'anexos' and public.eh_equipe());
create policy "equipe_apaga_anexos" on storage.objects for delete to authenticated
  using (bucket_id = 'anexos' and public.eh_equipe());
create policy "fotos_equipe_le" on storage.objects for select to authenticated
  using (bucket_id = 'veiculos' and public.eh_equipe());
create policy "fotos_equipe_envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'veiculos' and public.eh_equipe());
create policy "fotos_equipe_atualiza" on storage.objects for update to authenticated
  using (bucket_id = 'veiculos' and public.eh_equipe()) with check (bucket_id = 'veiculos' and public.eh_equipe());
create policy "fotos_equipe_apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'veiculos' and public.eh_equipe());

-- -----------------------------------------------------------------------------
-- 7. Vitrine pública: a placa não sai para o site (só a equipe vê)
-- -----------------------------------------------------------------------------
revoke select (placa) on public.veiculos from anon;
