// =============================================================================
// Consulta de veículo pela placa (usada no cadastro do estoque do CRM)
//
// O CRM manda a placa e esta função consulta um provedor pago de dados
// veiculares. O token fica guardado aqui, como segredo, e nunca chega ao
// navegador. A resposta sai num formato único, seja qual for o provedor:
//
//   { placa, marca, modelo, ano_fabricacao, ano_modelo, cor, combustivel,
//     tipo: 'carros' | 'motos' | 'caminhoes', municipio, uf,
//     versoes: [{ codigo_fipe, nome, marca, codigo_marca, codigo_modelo,
//                 ano_modelo, combustivel, valor_centavos, referencia }] }
//
// Uma placa pode ter mais de uma versão FIPE possível. O CRM mostra todas
// e o usuário escolhe a certa.
//
// Cada consulta custa dinheiro, por isso o resultado fica guardado por 30
// dias na tabela `consultas_placa`. Uma placa repetida não é cobrada de novo.
//
// Segredos (Supabase > Edge Functions > Secrets):
//   PLACA_API_TOKEN     token do provedor (obrigatório)
//   PLACA_API_PROVEDOR  "apiplacas" (padrão, wdapi2.com.br)
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem em toda Edge Function.
//
// Publicar: supabase functions deploy consulta-placa
// (com verificação de JWT: só quem está logado no CRM pode consultar).
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const CACHE_DIAS = 30;

const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

type Versao = {
  codigo_fipe: string | null;
  nome: string;
  marca: string | null;
  codigo_marca: string | null;
  codigo_modelo: string | null;
  ano_modelo: string | null;
  combustivel: string | null;
  valor_centavos: number | null;
  referencia: string | null;
};

const texto = (v: unknown) => {
  const s = v == null ? '' : String(v).trim();
  return s && s !== '0' ? s : null;
};

/** "R$ 85.608,00" → 8560800 */
const centavos = (v: unknown) => Number(String(v ?? '').replace(/\D/g, '')) || null;

/** Primeiro campo preenchido entre vários nomes possíveis (os provedores mudam de grafia). */
const pegar = (obj: Record<string, unknown> | undefined, ...chaves: string[]) => {
  if (!obj) return null;
  for (const chave of chaves) {
    const valor = texto(obj[chave]);
    if (valor) return valor;
  }
  return null;
};

const TIPOS: Record<string, string> = { '1': 'carros', '2': 'motos', '3': 'caminhoes' };

function tipoVeiculo(bruto: Record<string, unknown>, extra: Record<string, unknown>, versoes: Record<string, unknown>[]) {
  const porVersao = versoes.map((v) => TIPOS[String(v.tipo_modelo ?? '')]).find(Boolean);
  if (porVersao) return porVersao;
  const descricao = `${pegar(extra, 'tipo_veiculo', 'especie') || ''} ${pegar(bruto, 'tipo') || ''}`.toLowerCase();
  if (/motoc|motoneta|ciclomotor|moto/.test(descricao)) return 'motos';
  if (/caminh/.test(descricao)) return 'caminhoes';
  return 'carros';
}

// ---- Provedor: API Placas (wdapi2.com.br) ------------------------------------

async function consultarApiPlacas(placa: string, token: string) {
  const resposta = await fetch(`https://wdapi2.com.br/consulta/${placa}/${token}`);
  const bruto = await resposta.json().catch(() => null);

  if (resposta.status === 401 || resposta.status === 403) throw new Erro('O token da consulta de placa é inválido.', 502);
  if (resposta.status === 402) throw new Erro('Os créditos da consulta de placa acabaram.', 502);
  if (resposta.status === 429) throw new Erro('Muitas consultas seguidas. Espere um pouco e tente de novo.', 429);
  if (resposta.status === 404 || bruto?.mensagemRetorno?.toLowerCase?.().includes('não encontrad')) {
    throw new Erro('Nenhum veículo encontrado com essa placa.', 404);
  }
  if (!resposta.ok || !bruto) throw new Erro(`O provedor da placa respondeu com erro (${resposta.status}).`, 502);

  const extra = (bruto.extra || {}) as Record<string, unknown>;
  const dadosFipe = (Array.isArray(bruto.fipe?.dados) ? bruto.fipe.dados : []) as Record<string, unknown>[];

  // Maior pontuação primeiro: o provedor dá nota de semelhança para cada versão.
  const ordenadas = [...dadosFipe].sort((a, b) => Number(b.score || 0) - Number(a.score || 0));

  const versoes: Versao[] = ordenadas
    .map((v) => ({
      codigo_fipe: pegar(v, 'codigo_fipe'),
      nome: pegar(v, 'texto_modelo') || '',
      marca: pegar(v, 'texto_marca'),
      codigo_marca: pegar(v, 'codigo_marca'),
      codigo_modelo: pegar(v, 'codigo_modelo'),
      ano_modelo: pegar(v, 'ano_modelo'),
      combustivel: pegar(v, 'combustivel'),
      valor_centavos: centavos(v.texto_valor),
      referencia: pegar(v, 'mes_referencia'),
    }))
    .filter((v) => v.nome);

  return {
    marca: pegar(bruto, 'MARCA', 'marca'),
    modelo: pegar(bruto, 'MODELO', 'modelo', 'SUBMODELO'),
    ano_fabricacao: pegar(bruto, 'ano', 'anoFabricacao'),
    ano_modelo: pegar(bruto, 'anoModelo', 'ano_modelo'),
    cor: pegar(bruto, 'cor'),
    combustivel: pegar(extra, 'combustivel') || pegar(bruto, 'combustivel'),
    tipo: tipoVeiculo(bruto, extra, dadosFipe),
    municipio: pegar(bruto, 'municipio'),
    uf: pegar(bruto, 'uf'),
    versoes,
  };
}

const PROVEDORES: Record<string, (placa: string, token: string) => Promise<Record<string, unknown>>> = {
  apiplacas: consultarApiPlacas,
};

class Erro extends Error {
  constructor(mensagem: string, public status = 400) {
    super(mensagem);
  }
}

// ---- Entrada ------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ error: 'Use POST.' }, 405);

  try {
    const { placa: entrada, atualizar } = await req.json().catch(() => ({}));
    const placa = String(entrada || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    // Padrão antigo (ABC1234) ou Mercosul (ABC1D23).
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(placa)) throw new Erro('Placa inválida. Use o formato ABC1234 ou ABC1D23.');

    if (!atualizar) {
      const limite = new Date(Date.now() - CACHE_DIAS * 86_400_000).toISOString();
      const { data: guardada } = await supabase
        .from('consultas_placa')
        .select('dados, consultado_em')
        .eq('placa', placa)
        .gte('consultado_em', limite)
        .maybeSingle();
      if (guardada) return responder({ ...guardada.dados, placa, do_cache: true, consultado_em: guardada.consultado_em });
    }

    const token = Deno.env.get('PLACA_API_TOKEN');
    if (!token) {
      throw new Erro('A consulta por placa ainda não foi configurada. Falta o segredo PLACA_API_TOKEN no Supabase.', 503);
    }
    const provedor = PROVEDORES[Deno.env.get('PLACA_API_PROVEDOR') || 'apiplacas'];
    if (!provedor) throw new Erro('Provedor de placa desconhecido em PLACA_API_PROVEDOR.', 500);

    const dados = await provedor(placa, token);
    const consultado_em = new Date().toISOString();
    await supabase.from('consultas_placa').upsert({ placa, dados, consultado_em });

    return responder({ ...dados, placa, do_cache: false, consultado_em });
  } catch (erro) {
    const status = erro instanceof Erro ? erro.status : 500;
    const mensagem = erro instanceof Erro ? erro.message : 'Falha inesperada na consulta da placa.';
    if (!(erro instanceof Erro)) console.error(erro);
    return responder({ error: mensagem }, status);
  }
});
