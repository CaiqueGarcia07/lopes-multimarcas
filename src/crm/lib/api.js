import { createClient } from '@supabase/supabase-js';

import { CFG_PADRAO } from './automacoes.js';
import { demoFichas, demoFollowups, demoMercado, demoPerfis, demoTarefas, demoVeiculos } from './demoData.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const supabaseConfigurado = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = supabaseConfigurado
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

const FICHA_SELECT = '*, veiculo:veiculos(id, nome, placa, cor, ano_modelo, preco_centavos, status)';

const TAREFA_SELECT =
  '*, ficha:propostas(id, nome, celular, status, protocolo, origem, valor_entrada_centavos, instituicao_financeira, dados, veiculo:veiculos(id, nome, preco_centavos)), veiculo:veiculos(id, nome, placa, preco_centavos, fipe, entrou_em, status)';

/** Foto do carro: caminho no bucket ou URL completa (fotos herdadas do site). */
const ehUrl = (path) => /^https?:\/\//.test(path || '');

// Tarefas abertas + concluídas nas últimas 2 semanas (histórico recente).
const desdeConcluidas = () => new Date(Date.now() - 14 * 86_400_000).toISOString();

export function createSupabaseApi(client, userEmail) {
  const unwrap = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };

  return {
    demo: false,
    usuario: userEmail,

    async listFichas() {
      return unwrap(
        await client.from('propostas').select(FICHA_SELECT).order('criado_em', { ascending: false }),
      );
    },

    async updateFicha(id, patch) {
      return unwrap(
        await client.from('propostas').update(patch).eq('id', id).select(FICHA_SELECT).single(),
      );
    },

    async bulkStatus(ids, status) {
      return unwrap(
        await client.from('propostas').update({ status }).in('id', ids).select('id'),
      );
    },

    async listVeiculos() {
      return unwrap(await client.from('veiculos').select('*').order('nome'));
    },

    async saveVeiculo(veiculo) {
      const { id, ...campos } = veiculo;
      if (id) {
        return unwrap(await client.from('veiculos').update(campos).eq('id', id).select().single());
      }
      return unwrap(await client.from('veiculos').insert(campos).select().single());
    },

    async deleteVeiculo(id) {
      unwrap(await client.from('veiculos').delete().eq('id', id).select('id'));
    },

    // Fotos ficam no bucket público "veiculos", um diretório por carro.
    async uploadFotoVeiculo(veiculoId, arquivo) {
      const nomeSeguro = arquivo.name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^\w.-]+/g, '_');
      const path = `${veiculoId || 'novo'}/${Date.now()}-${nomeSeguro}`;
      unwrap(await client.storage.from('veiculos').upload(path, arquivo, { contentType: arquivo.type }));
      return { path };
    },

    async deleteFotoVeiculo(path) {
      unwrap(await client.storage.from('veiculos').remove([path]));
    },

    fotoUrl(path) {
      if (ehUrl(path)) return path;
      return client.storage.from('veiculos').getPublicUrl(path).data.publicUrl;
    },

    // Papel do usuário logado: 'admin' libera a aba de administração.
    async meuPapel() {
      const { data, error } = await client
        .from('perfis')
        .select('papel')
        .eq('email', userEmail)
        .maybeSingle();
      if (error) return 'equipe';
      return data?.papel || 'equipe';
    },

    async listPerfis() {
      return unwrap(await client.from('perfis').select('*').order('email'));
    },

    async salvarPerfil(email, papel, extras = {}) {
      return unwrap(
        await client
          .from('perfis')
          .upsert({ email: email.trim().toLowerCase(), papel, ...extras })
          .select()
          .single(),
      );
    },

    // ---- Tarefas e agenda ----
    async listTarefas() {
      return unwrap(
        await client
          .from('tarefas')
          .select(TAREFA_SELECT)
          .or(`situacao.eq.aberta,concluida_em.gte.${desdeConcluidas()}`)
          .order('vence_em')
          .limit(1000),
      );
    },

    async criarTarefa(tarefa) {
      return unwrap(
        await client
          .from('tarefas')
          .insert({ ...tarefa, criado_por: userEmail })
          .select(TAREFA_SELECT)
          .single(),
      );
    },

    async atualizarTarefa(id, patch) {
      const extra =
        patch.situacao && patch.situacao !== 'aberta'
          ? { concluida_em: new Date().toISOString(), concluida_por: userEmail }
          : patch.situacao === 'aberta'
            ? { concluida_em: null, concluida_por: null }
            : {};
      return unwrap(
        await client
          .from('tarefas')
          .update({ ...patch, ...extra })
          .eq('id', id)
          .select(TAREFA_SELECT)
          .single(),
      );
    },

    // ---- Rodízio, SLA e automações ----
    async repassarLead(id) {
      return unwrap(await client.rpc('repassar_lead', { p_id: id, p_motivo: 'Repasse manual' }));
    },

    async lerAutomacoes() {
      const { data, error } = await client.from('crm_config').select('dados').eq('chave', 'automacoes').maybeSingle();
      if (error) return { ...CFG_PADRAO };
      return { ...CFG_PADRAO, ...(data?.dados || {}) };
    },

    async salvarAutomacoes(cfg) {
      unwrap(
        await client
          .from('crm_config')
          .upsert({ chave: 'automacoes', dados: cfg, atualizado_em: new Date().toISOString(), atualizado_por: userEmail })
          .select('chave'),
      );
    },

    async executarAutomacoes() {
      return unwrap(await client.rpc('executar_automacoes_api'));
    },

    // Tarefa criada por gatilho (lead novo, venda, cron) aparece sem recarregar.
    onTarefasMudaram(callback) {
      const canal = client
        .channel('tarefas-mudancas')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'tarefas' }, () => callback())
        .subscribe();
      return () => {
        client.removeChannel(canal);
      };
    },

    async removerPerfil(email) {
      unwrap(await client.from('perfis').delete().eq('email', email).select('email'));
    },

    async lerConfigFormulario() {
      const { data, error } = await client.from('form_config').select('dados').eq('id', 1).maybeSingle();
      if (error) return null;
      return data?.dados || null;
    },

    async salvarConfigFormulario(dados) {
      unwrap(
        await client
          .from('form_config')
          .update({ dados, atualizado_em: new Date().toISOString(), atualizado_por: userEmail })
          .eq('id', 1)
          .select('id'),
      );
    },

    // Modelos de mensagem do WhatsApp editados no CRM.
    async lerModelosMensagem() {
      const { data, error } = await client
        .from('crm_config')
        .select('dados')
        .eq('chave', 'modelos_whatsapp')
        .maybeSingle();
      if (error) return null;
      return data?.dados || null;
    },

    async salvarModelosMensagem(modelos) {
      unwrap(
        await client
          .from('crm_config')
          .upsert({
            chave: 'modelos_whatsapp',
            dados: modelos,
            atualizado_em: new Date().toISOString(),
            atualizado_por: userEmail,
          })
          .select('chave'),
      );
    },

    async salvarFipeVeiculo(id, fipe) {
      return unwrap(await client.from('veiculos').update({ fipe }).eq('id', id).select().single());
    },

    // Placa → dados do veículo (Edge Function consulta-placa, token fica no servidor).
    async consultarPlaca(placa, { atualizar = false } = {}) {
      const { data, error } = await client.functions.invoke('consulta-placa', { body: { placa, atualizar } });
      if (error) {
        const corpo = await error.context?.json?.().catch(() => null);
        throw new Error(corpo?.error || 'Não foi possível consultar a placa agora.');
      }
      return data;
    },

    // Mercado de usados (Fenauto), um registro por mês.
    async listMercado() {
      const { data, error } = await client
        .from('mercado_mensal')
        .select('*')
        .order('mes', { ascending: false })
        .limit(12);
      if (error) return [];
      return data;
    },

    // Avisa quando chega uma ficha nova (site ou Meta Ads) sem recarregar a página.
    onNovaFicha(callback) {
      const canal = client
        .channel('propostas-novas')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'propostas' }, (evento) =>
          callback(evento.new),
        )
        .subscribe();
      return () => {
        client.removeChannel(canal);
      };
    },

    async listFollowups(propostaId) {
      return unwrap(
        await client
          .from('followups')
          .select('*')
          .eq('proposta_id', propostaId)
          .order('criado_em', { ascending: false }),
      );
    },

    async addFollowup(followup) {
      return unwrap(
        await client
          .from('followups')
          .insert({ ...followup, autor: followup.autor || userEmail })
          .select()
          .single(),
      );
    },

    // Anexos ficam no bucket privado "anexos", um diretório por ficha.
    async listAnexos(propostaId) {
      const arquivos = unwrap(
        await client.storage.from('anexos').list(propostaId, { sortBy: { column: 'created_at', order: 'desc' } }),
      );
      return (arquivos || [])
        .filter((a) => a.name)
        .map((a) => ({
          path: `${propostaId}/${a.name}`,
          nome: a.name.replace(/^\d+-/, ''),
          tamanho: a.metadata?.size ?? null,
          tipo: /\.pdf$/i.test(a.name) ? 'pdf' : 'imagem',
        }));
    },

    async uploadAnexo(propostaId, arquivo) {
      const nomeSeguro = arquivo.name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^\w.-]+/g, '_');
      unwrap(
        await client.storage
          .from('anexos')
          .upload(`${propostaId}/${Date.now()}-${nomeSeguro}`, arquivo, { contentType: arquivo.type }),
      );
    },

    async getAnexoUrl(path) {
      const data = unwrap(await client.storage.from('anexos').createSignedUrl(path, 3600));
      return data.signedUrl;
    },

    async deleteAnexo(path) {
      unwrap(await client.storage.from('anexos').remove([path]));
    },
  };
}

// Modo demonstração: mesma interface, dados em memória.
export function createDemoApi() {
  let fichas = demoFichas.map((f) => ({ ...f }));
  let veiculos = demoVeiculos.map((v) => ({ ...v }));
  let followups = demoFollowups.map((f) => ({ ...f }));
  let anexosDemo = [];
  const fotosDemo = new Map();
  let perfisDemo = demoPerfis.map((p) => ({ ...p }));
  let tarefas = demoTarefas.map((t) => ({ ...t }));
  let cfgDemo = { ...CFG_PADRAO };
  let rodizio = null;
  const eu = demoPerfis[1].email;
  let configDemo = null;
  let modelosDemo = null;
  let seq = 100;

  const comVeiculo = (ficha) => ({
    ...ficha,
    veiculo: veiculos.find((v) => v.id === ficha.veiculo_id) || null,
  });
  const comRelacoes = (tarefa) => {
    const ficha = fichas.find((f) => f.id === tarefa.proposta_id);
    return {
      ...tarefa,
      ficha: ficha ? comVeiculo(ficha) : null,
      veiculo: veiculos.find((v) => v.id === tarefa.veiculo_id) || null,
    };
  };
  const agoraIso = () => new Date().toISOString();

  // Os gatilhos do banco, reproduzidos em memória para a demonstração.
  const criarTarefaAuto = (chave, campos) => {
    if (tarefas.some((t) => t.chave_auto === chave)) return;
    tarefas = [
      ...tarefas,
      { id: `t-demo-${seq++}`, situacao: 'aberta', criado_por: 'automação', criado_em: agoraIso(), chave_auto: chave, ...campos },
    ];
  };
  const concluirPrimeiroContato = (fichaId, quem) => {
    tarefas = tarefas.map((t) =>
      t.chave_auto === `primeiro:${fichaId}` && t.situacao === 'aberta'
        ? { ...t, situacao: 'concluida', concluida_em: agoraIso(), concluida_por: quem }
        : t,
    );
  };
  const proximoVendedor = (excluir) => {
    const fila = perfisDemo.filter((p) => p.recebe_leads && p.email !== excluir).map((p) => p.email).sort();
    if (!fila.length) return null;
    const proximo = fila.find((e) => e > (rodizio || '')) || fila[0];
    rodizio = proximo;
    return proximo;
  };
  const aplicarGatilhos = (antes, depois) => {
    if (antes.status === 'novo' && depois.status !== 'novo') {
      depois.primeiro_contato_em = depois.primeiro_contato_em || agoraIso();
      concluirPrimeiroContato(depois.id, 'automação');
    }
    if (depois.responsavel !== antes.responsavel) {
      depois.atribuido_em = agoraIso();
      tarefas = tarefas.map((t) =>
        t.proposta_id === depois.id && t.situacao === 'aberta' ? { ...t, responsavel: depois.responsavel } : t,
      );
    }
    if (depois.status === 'convertido' && antes.status !== 'convertido') {
      depois.vendido_em = agoraIso();
      if (depois.veiculo_id) {
        veiculos = veiculos.map((v) => (v.id === depois.veiculo_id ? { ...v, status: 'vendido' } : v));
      }
      for (const dias of cfgDemo.posvenda_dias) {
        const vence = new Date();
        vence.setDate(vence.getDate() + dias);
        vence.setHours(10, 0, 0, 0);
        criarTarefaAuto(`posvenda${dias}:${depois.id}`, {
          tipo: 'pos_venda',
          titulo: `Pós-venda de ${dias} dias — ${(depois.nome || 'cliente').split(' ')[0]}`,
          vence_em: vence.toISOString(),
          proposta_id: depois.id,
          responsavel: depois.responsavel,
          modelo_whatsapp: `pos_venda_${dias}`,
        });
      }
    } else if (depois.status !== 'convertido') {
      depois.vendido_em = null;
    }
    if (['reprovado', 'arquivado'].includes(depois.status) && antes.status !== depois.status) {
      tarefas = tarefas.map((t) =>
        t.proposta_id === depois.id &&
        t.situacao === 'aberta' &&
        ['contato', 'primeiro_contato', 'visita', 'documentos'].includes(t.tipo)
          ? { ...t, situacao: 'cancelada', concluida_em: agoraIso(), concluida_por: 'automação' }
          : t,
      );
    }
    return depois;
  };
  const latency = () => new Promise((resolve) => setTimeout(resolve, 120));

  return {
    demo: true,
    usuario: eu,

    async listFichas() {
      await latency();
      return fichas
        .map(comVeiculo)
        .sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
    },

    async updateFicha(id, patch) {
      await latency();
      fichas = fichas.map((f) =>
        f.id === id ? aplicarGatilhos(f, { ...f, ...patch, atualizado_em: agoraIso() }) : f,
      );
      return comVeiculo(fichas.find((f) => f.id === id));
    },

    async bulkStatus(ids, status) {
      await latency();
      const agora = new Date().toISOString();
      fichas = fichas.map((f) =>
        ids.includes(f.id) ? aplicarGatilhos(f, { ...f, status, atualizado_em: agora }) : f,
      );
      return ids.map((id) => ({ id }));
    },

    async listVeiculos() {
      await latency();
      return [...veiculos].sort((a, b) => a.nome.localeCompare(b.nome));
    },

    async saveVeiculo(veiculo) {
      await latency();
      if (veiculo.id) {
        veiculos = veiculos.map((v) =>
          v.id === veiculo.id ? { ...v, ...veiculo, atualizado_em: new Date().toISOString() } : v,
        );
        return veiculos.find((v) => v.id === veiculo.id);
      }
      const novo = {
        status: 'disponivel',
        ...veiculo,
        id: `veh-demo-${seq++}`,
        criado_em: new Date().toISOString(),
        atualizado_em: new Date().toISOString(),
      };
      veiculos = [...veiculos, novo];
      return novo;
    },

    async deleteVeiculo(id) {
      await latency();
      veiculos = veiculos.filter((v) => v.id !== id);
      fichas = fichas.map((f) => (f.veiculo_id === id ? { ...f, veiculo_id: null } : f));
    },

    // No modo demonstração a foto vive só na memória do navegador.
    async uploadFotoVeiculo(veiculoId, arquivo) {
      await latency();
      const path = `demo/${Date.now()}-${arquivo.name}`;
      fotosDemo.set(path, URL.createObjectURL(arquivo));
      return { path };
    },

    async deleteFotoVeiculo(path) {
      await latency();
      fotosDemo.delete(path);
    },

    fotoUrl(path) {
      if (ehUrl(path)) return path;
      return fotosDemo.get(path) || '';
    },

    // No modo demonstração todo mundo é admin, para conhecer a tela.
    async meuPapel() {
      return 'admin';
    },

    async listPerfis() {
      await latency();
      return perfisDemo;
    },

    async salvarPerfil(email, papel, extras = {}) {
      await latency();
      const normalizado = email.trim().toLowerCase();
      const anterior = perfisDemo.find((p) => p.email === normalizado) || { recebe_leads: true };
      const perfil = { ...anterior, email: normalizado, papel, ...extras };
      perfisDemo = [...perfisDemo.filter((p) => p.email !== normalizado), perfil].sort((a, b) =>
        a.email.localeCompare(b.email),
      );
      return perfil;
    },

    async listTarefas() {
      await latency();
      const limite = Date.now() - 14 * 86_400_000;
      return tarefas
        .filter((t) => t.situacao === 'aberta' || new Date(t.concluida_em).getTime() >= limite)
        .map(comRelacoes)
        .sort((a, b) => (a.vence_em < b.vence_em ? -1 : 1));
    },

    async criarTarefa(tarefa) {
      await latency();
      const nova = { id: `t-demo-${seq++}`, situacao: 'aberta', criado_por: eu, criado_em: agoraIso(), ...tarefa };
      tarefas = [...tarefas, nova];
      return comRelacoes(nova);
    },

    async atualizarTarefa(id, patch) {
      await latency();
      const extra =
        patch.situacao && patch.situacao !== 'aberta'
          ? { concluida_em: agoraIso(), concluida_por: eu }
          : patch.situacao === 'aberta'
            ? { concluida_em: null, concluida_por: null }
            : {};
      tarefas = tarefas.map((t) => (t.id === id ? { ...t, ...patch, ...extra } : t));
      return comRelacoes(tarefas.find((t) => t.id === id));
    },

    async repassarLead(id) {
      await latency();
      const ficha = fichas.find((f) => f.id === id);
      const novo = proximoVendedor(ficha?.responsavel);
      if (!ficha || !novo || novo === ficha.responsavel) return ficha?.responsavel;
      fichas = fichas.map((f) =>
        f.id === id ? aplicarGatilhos(f, { ...f, responsavel: novo, repasses: (f.repasses || 0) + 1 }) : f,
      );
      const prazo = new Date(Date.now() + cfgDemo.sla_horas * 3_600_000).toISOString();
      tarefas = tarefas.map((t) =>
        t.chave_auto === `primeiro:${id}` && t.situacao === 'aberta' ? { ...t, vence_em: prazo } : t,
      );
      followups = [
        {
          id: `fu-demo-${seq++}`,
          proposta_id: id,
          autor: 'automação',
          nota: `Lead repassado por ${eu} de ${ficha.responsavel || 'ninguém'} para ${novo}. Repasse manual.`,
          criado_em: agoraIso(),
        },
        ...followups,
      ];
      return novo;
    },

    async lerAutomacoes() {
      return { ...cfgDemo };
    },

    async salvarAutomacoes(cfg) {
      await latency();
      cfgDemo = { ...CFG_PADRAO, ...cfg };
    },

    async executarAutomacoes() {
      await latency();
      return { repassados: 0, aniversarios: 0, estoque_parado: 0 };
    },

    onTarefasMudaram() {
      return () => {};
    },

    async removerPerfil(email) {
      await latency();
      perfisDemo = perfisDemo.filter((p) => p.email !== email);
    },

    async lerConfigFormulario() {
      await latency();
      return configDemo;
    },

    async salvarConfigFormulario(dados) {
      await latency();
      configDemo = dados;
    },

    async lerModelosMensagem() {
      return modelosDemo;
    },

    async salvarModelosMensagem(modelos) {
      await latency();
      modelosDemo = modelos;
    },

    async salvarFipeVeiculo(id, fipe) {
      await latency();
      veiculos = veiculos.map((v) => (v.id === id ? { ...v, fipe } : v));
      return veiculos.find((v) => v.id === id);
    },

    // Demonstração: qualquer placa válida devolve um HB20 com duas versões possíveis.
    async consultarPlaca(placa) {
      await latency();
      return {
        placa,
        marca: 'HYUNDAI',
        modelo: 'HB20 1.0M COMFORT',
        ano_fabricacao: '2023',
        ano_modelo: '2024',
        cor: 'PRATA',
        combustivel: 'ALCOOL / GASOLINA',
        tipo: 'carros',
        municipio: 'SAO PAULO',
        uf: 'SP',
        do_cache: false,
        versoes: [
          { codigo_fipe: null, nome: 'HB20 Comfort Plus 1.0 Flex 12V Mec.', marca: 'Hyundai', codigo_marca: '26', codigo_modelo: '10861', ano_modelo: '2024', combustivel: 'Flex', valor_centavos: null, referencia: null },
          { codigo_fipe: null, nome: 'HB20 Comfort 1.0 Flex 12V Mec.', marca: 'Hyundai', codigo_marca: '26', codigo_modelo: '9906', ano_modelo: '2024', combustivel: 'Flex', valor_centavos: null, referencia: null },
        ],
      };
    },

    async listMercado() {
      await latency();
      return demoMercado;
    },

    onNovaFicha() {
      return () => {};
    },

    async listFollowups(propostaId) {
      await latency();
      return followups
        .filter((f) => f.proposta_id === propostaId)
        .sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
    },

    async addFollowup(followup) {
      await latency();
      const novo = {
        autor: eu,
        ...followup,
        id: `fu-demo-${seq++}`,
        criado_em: agoraIso(),
      };
      followups = [novo, ...followups];
      if (!['automação', 'site'].includes(novo.autor)) {
        fichas = fichas.map((f) =>
          f.id === novo.proposta_id && !f.primeiro_contato_em ? { ...f, primeiro_contato_em: agoraIso() } : f,
        );
        concluirPrimeiroContato(novo.proposta_id, novo.autor);
      }
      return novo;
    },

    async listAnexos(propostaId) {
      await latency();
      return anexosDemo.filter((a) => a.propostaId === propostaId);
    },

    async uploadAnexo(propostaId, arquivo) {
      await latency();
      anexosDemo = [
        {
          propostaId,
          path: `${propostaId}/${Date.now()}-${arquivo.name}`,
          nome: arquivo.name,
          tamanho: arquivo.size,
          tipo: arquivo.type === 'application/pdf' ? 'pdf' : 'imagem',
          url: URL.createObjectURL(arquivo),
        },
        ...anexosDemo,
      ];
    },

    async getAnexoUrl(path) {
      return anexosDemo.find((a) => a.path === path)?.url;
    },

    async deleteAnexo(path) {
      await latency();
      anexosDemo = anexosDemo.filter((a) => a.path !== path);
    },
  };
}
