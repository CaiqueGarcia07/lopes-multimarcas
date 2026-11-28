// Regras das automações da Lopes Multimarcas, espelhando o que o banco faz em
// supabase/schema.sql (executar_automacoes e gatilhos). O banco é quem age;
// aqui o CRM só mostra o estado — prazo de SLA, agenda, carro parado.

import { CalendarClock, Cake, CarFront, FileText, HandHeart, MapPin, PhoneCall, Zap } from 'lucide-react';

export const CFG_PADRAO = {
  sla_horas: 2,
  repasse_automatico: true,
  repasses_max: 1,
  expediente_inicio: 8,
  expediente_fim: 18,
  posvenda_dias: [7, 30, 180],
  aniversario: true,
  estoque_parado_dias: [45, 60, 90],
};

export const mesclarCfg = (salvo) => ({ ...CFG_PADRAO, ...(salvo || {}) });

// ---------------------------------------------------------------------------
// Vendedores
// ---------------------------------------------------------------------------

/** "ana@loja.com" → "Ana" (nome do perfil ou a parte antes do @). */
export const nomeVendedor = (email, perfis = []) => {
  if (!email) return null;
  const perfil = perfis.find((p) => p.email === email);
  if (perfil?.nome) return perfil.nome;
  const local = email.split('@')[0];
  return local.charAt(0).toUpperCase() + local.slice(1);
};

// ---------------------------------------------------------------------------
// SLA do primeiro contato
// ---------------------------------------------------------------------------

const HORA = 3_600_000;

/**
 * Situação do prazo de primeiro contato. Só vale para lead novo que ninguém
 * atendeu; depois do primeiro contato o SLA deixa de existir.
 */
export const slaInfo = (ficha, cfg = CFG_PADRAO) => {
  if (ficha.status !== 'novo' || ficha.primeiro_contato_em) return null;
  const inicio = new Date(ficha.atribuido_em || ficha.criado_em).getTime();
  const restanteMs = inicio + cfg.sla_horas * HORA - Date.now();
  const estourado = restanteMs <= 0;
  const minutos = Math.round(Math.abs(restanteMs) / 60_000);
  const tempo = minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)}h${String(minutos % 60).padStart(2, '0')}`;
  return {
    estourado,
    restanteMs,
    label: estourado ? `SLA estourado há ${tempo}` : `Responder em ${tempo}`,
    curto: estourado ? `+${tempo}` : tempo,
  };
};

// ---------------------------------------------------------------------------
// Tarefas
// ---------------------------------------------------------------------------

export const TIPOS_TAREFA = {
  primeiro_contato: { label: 'Primeiro contato', icon: Zap },
  contato: { label: 'Contato', icon: PhoneCall },
  visita: { label: 'Visita / test drive', icon: MapPin },
  documentos: { label: 'Documentos', icon: FileText },
  pos_venda: { label: 'Pós-venda', icon: HandHeart },
  aniversario: { label: 'Aniversário', icon: Cake },
  estoque: { label: 'Estoque', icon: CarFront },
  outro: { label: 'Outro', icon: CalendarClock },
};

/** Tipos que a equipe cria à mão (os demais nascem das automações). */
export const TIPOS_MANUAIS = ['contato', 'visita', 'documentos', 'outro'];

const inicioDoDia = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

export const GRUPOS_TAREFA = [
  { id: 'atrasada', label: 'Atrasadas' },
  { id: 'hoje', label: 'Hoje' },
  { id: 'amanha', label: 'Amanhã' },
  { id: 'semana', label: 'Próximos 7 dias' },
  { id: 'depois', label: 'Mais adiante' },
];

export const grupoDaTarefa = (tarefa, agora = new Date()) => {
  const vence = new Date(tarefa.vence_em);
  if (vence < agora) return 'atrasada';
  const hoje = inicioDoDia(agora);
  const dia = Math.floor((inicioDoDia(vence) - hoje) / 86_400_000);
  if (dia === 0) return 'hoje';
  if (dia === 1) return 'amanha';
  if (dia <= 7) return 'semana';
  return 'depois';
};

export const tarefasAbertas = (tarefas) =>
  tarefas.filter((t) => t.situacao === 'aberta').sort((a, b) => (a.vence_em < b.vence_em ? -1 : 1));

/** Tarefas de uma pessoa: as dela e as sem dono (da equipe toda). */
export const tarefasDe = (tarefas, email) => tarefas.filter((t) => !t.responsavel || t.responsavel === email);

/** Atrasadas + de hoje: o que conta no selo do menu e no card do dashboard. */
// Cliente esperando vem antes de carro parado.
const PESO_TIPO = { primeiro_contato: 0, contato: 1, visita: 1, documentos: 1, pos_venda: 2, aniversario: 2, outro: 3, estoque: 4 };

export const tarefasPendentesHoje = (tarefas) =>
  tarefasAbertas(tarefas)
    .filter((t) => ['atrasada', 'hoje'].includes(grupoDaTarefa(t)))
    .sort((a, b) => (PESO_TIPO[a.tipo] ?? 3) - (PESO_TIPO[b.tipo] ?? 3) || (a.vence_em < b.vence_em ? -1 : 1));

/** Datas rápidas para agendar: amanhã às 10h, em 3 dias, na próxima semana. */
export const atalhosDeData = (agora = new Date()) => {
  const em = (dias, hora = 10) => {
    const d = inicioDoDia(agora);
    d.setDate(d.getDate() + dias);
    d.setHours(hora, 0, 0, 0);
    return d;
  };
  const daqui2h = new Date(agora.getTime() + 2 * HORA);
  daqui2h.setMinutes(0, 0, 0);
  return [
    { label: 'Em 2 horas', data: daqui2h },
    { label: 'Amanhã 10h', data: em(1) },
    { label: 'Em 3 dias', data: em(3) },
    { label: 'Em 1 semana', data: em(7) },
  ];
};

/** Date → valor de <input type="datetime-local"> no fuso do navegador. */
export const paraInputDataHora = (data) => {
  const d = new Date(data);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const fmtVencimento = (iso, agora = new Date()) => {
  const d = new Date(iso);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const grupo = grupoDaTarefa({ vence_em: iso }, agora);
  if (grupo === 'hoje') return `Hoje, ${hora}`;
  if (grupo === 'amanha') return `Amanhã, ${hora}`;
  if (grupo === 'atrasada') {
    const dias = Math.floor((inicioDoDia(agora) - inicioDoDia(d)) / 86_400_000);
    if (dias === 0) return `Hoje, ${hora}`;
    return dias === 1 ? `Ontem, ${hora}` : `${d.toLocaleDateString('pt-BR')} (${dias} dias)`;
  }
  return `${d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}, ${hora}`;
};

// ---------------------------------------------------------------------------
// Estoque parado e sugestão de preço
// ---------------------------------------------------------------------------

export const diasNoEstoque = (veiculo, agora = new Date()) => {
  const entrada = veiculo?.entrou_em || veiculo?.criado_em;
  if (!entrada) return null;
  const d = new Date(`${String(entrada).slice(0, 10)}T00:00:00`);
  return Math.max(0, Math.floor((inicioDoDia(agora) - d) / 86_400_000));
};

/** Maior faixa de "parado" atingida (45, 60, 90...), ou null. */
export const faixaParado = (veiculo, cfg = CFG_PADRAO) => {
  if (veiculo?.status !== 'disponivel') return null;
  const dias = diasNoEstoque(veiculo);
  if (dias == null) return null;
  const faixas = [...(cfg.estoque_parado_dias || [])].sort((a, b) => a - b);
  const atingidas = faixas.filter((f) => dias >= f);
  return atingidas.length ? atingidas[atingidas.length - 1] : null;
};

// Desconto sugerido por faixa: 1ª faixa 3%, 2ª 5%, 3ª em diante 8%.
const DESCONTOS = [0.03, 0.05, 0.08];

/**
 * Sugestão de preço para carro parado. Parte do preço atual com um desconto
 * que cresce com o tempo parado, arredondado para baixo em R$ 100. Com FIPE
 * vinculada, nunca sugere ficar acima dela: carro parado e acima da tabela é
 * o caso mais comum de preço fora do mercado.
 */
export const sugestaoPreco = (veiculo, cfg = CFG_PADRAO) => {
  const faixa = faixaParado(veiculo, cfg);
  const preco = veiculo?.preco_centavos;
  if (!faixa || !preco) return null;
  const faixas = [...(cfg.estoque_parado_dias || [])].sort((a, b) => a - b);
  const desconto = DESCONTOS[Math.min(faixas.indexOf(faixa), DESCONTOS.length - 1)];
  let sugerido = Math.floor((preco * (1 - desconto)) / 10000) * 10000;
  const fipe = veiculo.fipe?.valor_centavos;
  let motivo = `${Math.round(desconto * 100)}% abaixo do preço atual (parado há ${diasNoEstoque(veiculo)} dias)`;
  if (fipe && sugerido > fipe) {
    sugerido = Math.floor(fipe / 10000) * 10000;
    motivo = `alinhado à FIPE (parado há ${diasNoEstoque(veiculo)} dias)`;
  }
  if (sugerido >= preco) return null;
  return { faixa, sugerido, desconto, motivo, diferenca: preco - sugerido, fipe: fipe || null };
};
