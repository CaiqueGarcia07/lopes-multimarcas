// Dados fictícios para o modo demonstração: permitem conhecer o CRM sem
// banco. Os carros são os do estoque da Lopes Multimarcas; clientes, equipe
// e negociações são todos fictícios.

const diasAtras = (dias, hora = 10, minuto = 15) => {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  d.setHours(hora, minuto, 0, 0);
  return d.toISOString();
};

const horasAtras = (horas) => new Date(Date.now() - horas * 3_600_000).toISOString();

const daquiA = (dias, hora = 10) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  d.setHours(hora, 0, 0, 0);
  return d.toISOString();
};

const dataDias = (dias) => diasAtras(dias).slice(0, 10);

export const demoPerfis = [
  { email: 'gerencia@lopesmultimarcas.demo', nome: 'Gerência', papel: 'admin', recebe_leads: false },
  { email: 'rafael@lopesmultimarcas.demo', nome: 'Rafael', papel: 'equipe', recebe_leads: true },
  { email: 'juliana@lopesmultimarcas.demo', nome: 'Juliana', papel: 'equipe', recebe_leads: true },
];

const [, RAFAEL, JULIANA] = demoPerfis.map((p) => p.email);

const gasto = (id, tipo, descricao, reais, diasAtrasDe) => ({
  id,
  tipo,
  descricao,
  valor_centavos: reais * 100,
  data: dataDias(diasAtrasDe),
});

// [nome FIPE, placa, preço R$, cor, fab, modelo, carroceria, combustível, câmbio, dias no estoque, gastos]
const ESTOQUE = [
  ['FIAT / ARGO DRIVE 1.0 6V FLEX', 'TCM8D92', 73900, 'Branco', '2024', '2025', 'Hatch', 'Flex', 'Manual', 12,
    [gasto('g-1', 'Revisão', 'Revisão completa de entrega', 780, 10), gasto('g-2', 'Pneus', 'Jogo de 4 pneus', 2400, 9)]],
  ['FIAT / ARGO DRIVE 1.0 6V FLEX', 'TCL2A96', 73900, 'Cinza', '2024', '2025', 'Hatch', 'Flex', 'Manual', 63,
    [gasto('g-3', 'Mecânica', 'Troca de embreagem', 1850, 55)]],
  ['FIAT / CRONOS DRIVE 1.0 6V FLEX', 'SYF8J37', 77900, 'Prata', '2024', '2024', 'Sedan', 'Flex', 'Manual', 20, []],
  ['FORD / FIESTA 1.6 8V FLEX/CLASS 1.6 8V FLEX 5P', 'EUL3G15', 31900, 'Preto', '2010', '2011', 'Hatch', 'Flex', 'Manual', 33,
    [gasto('g-4', 'Peças', 'Kit de correia dentada', 640, 30)]],
  ['FORD / FIESTA 1.6 16V FLEX MEC. 5P', 'FSD0J26', 38900, 'Preto', '2014', '2014', 'Hatch', 'Flex', 'Manual', 8, []],
  ['GM - CHEVROLET / CELTA SPIRIT/ LT 1.0 MPFI 8V FLEXP. 5P', 'FWT7804', 37900, 'Branco', '2015', '2015', 'Hatch', 'Flex', 'Manual', 96,
    [gasto('g-5', 'Estética / Funilaria', 'Polimento e retoque de para-choque', 950, 90), gasto('g-6', 'Elétrica', 'Bateria e alternador', 1290, 70)]],
  ['GM - CHEVROLET / CORSA HAT. PREMIUM 1.4 8V ECONOFLEX 5P', 'EFP3689', 30900, 'Cinza', '2008', '2009', 'Hatch', 'Flex', 'Manual', 47, []],
  ['GM - CHEVROLET / PRISMA SED. LT 1.4 8V FLEXPOWER 4P', 'PXW6452', 53900, 'Branco', '2016', '2016', 'Sedan', 'Flex', 'Manual', 28,
    [gasto('g-7', 'Mecânica', 'Suspensão dianteira', 1600, 20), gasto('g-8', 'Documentação', 'Transferência e licenciamento', 430, 18)]],
  ['HONDA / CITY SEDAN EXL 1.5 FLEX 16V 4P AUT.', 'EST4263', 86900, 'Prata', '2018', '2019', 'Sedan', 'Flex', 'Automático', 40, []],
  ['HONDA / HR-V EX 1.8 FLEXONE 16V 5P AUT.', 'DFJ1D78', 107900, 'Branco', '2019', '2020', 'SUV', 'Flex', 'Automático', 15,
    [gasto('g-9', 'Lavagem / Detalhe', 'Higienização interna', 380, 12)]],
  ['HYUNDAI / HB20 SENSE 1.0 FLEX 12V MEC.', 'RVZ5F40', 65900, 'Branco', '2022', '2023', 'Hatch', 'Flex', 'Manual', 52, []],
  ['HYUNDAI / HB20 SENSE PLUS 1.0 FLEX 12V MEC.', 'SYH6D72', 68900, 'Prata', '2023', '2024', 'Hatch', 'Flex', 'Manual', 25,
    [gasto('g-10', 'Revisão', 'Troca de óleo e filtros', 520, 22)]],
  ['HYUNDAI / HB20S VISION 1.0 FLEX 12V MEC.', 'QXX3B65', 62900, 'Preto', '2019', '2020', 'Sedan', 'Flex', 'Manual', 35, []],
  ['HYUNDAI / I30 2.0 16V 145CV 5P AUT.', 'ETO9G00', 49900, 'Preto', '2010', '2011', 'Hatch', 'Gasolina', 'Automático', 18, []],
  ['HYUNDAI / IX35 2.0 16V 2WD FLEX MEC.', 'FHB6153', 66900, 'Preto', '2012', '2013', 'SUV', 'Flex', 'Manual', 30, []],
  ['RENAULT / SANDERO STEPWAY HI-POWER 1.6 8V 5P', 'FJK5J64', 41900, 'Branco', '2013', '2013', 'Hatch', 'Flex', 'Manual', 5, []],
];

export const demoVeiculos = ESTOQUE.map(
  ([nome, placa, reais, cor, fab, modelo, carroceria, combustivel, cambio, dias, gastos], i) => ({
    id: `veh-${i + 1}`,
    nome,
    placa,
    km: null,
    preco_centavos: reais * 100,
    cor,
    ano_fabricacao: fab,
    ano_modelo: modelo,
    carroceria,
    combustivel,
    cambio,
    status: 'disponivel',
    observacoes: null,
    gastos,
    fotos: [],
    entrou_em: dataDias(dias),
    publicado: true,
    destaque: i === 0 || i === 7,
    opcionais: [],
    criado_em: diasAtras(dias),
    atualizado_em: diasAtras(dias),
  }),
);

// Um carro vendido e um reservado, para o funil e os gráficos terem história.
demoVeiculos[9].status = 'vendido';
demoVeiculos[12].status = 'reservado';

// [nome, nascimento, região, indicação, veículo, situação, dias, entrada, banco, venda, origem, responsável, horas desde a atribuição]
const clientes = [
  ['Ana Paula Ribeiro', '1988-03-12', 'Centro', 'Instagram', 'veh-1', 'novo', 0, null, null, null, 'site-lopes-multimarcas', RAFAEL, 3.2],
  ['Bruno César Almeida', '1995-11-02', 'Jardim Silveira', 'Site', 'veh-8', 'novo', 0, null, null, null, 'site-contato', JULIANA, 0.6],
  ['Camila Rocha', '1999-06-18', 'Vila Porto', 'Meta Ads', 'veh-3', 'novo', 0, null, null, null, 'meta-ads', RAFAEL, 1.1],
  ['Carla Fernandes', '1979-07-25', 'Alphaville', 'Passou na loja', 'veh-3', 'em_analise', 2, 900000, null, null, 'site-lopes-multimarcas', JULIANA],
  ['Diego Souza Lima', '1990-01-30', 'Vila Porto', 'OLX', 'veh-7', 'em_analise', 6, 400000, null, null, 'site-lopes-multimarcas', RAFAEL],
  ['Fábio Henrique Torres', '1998-05-08', 'Jardim Belval', 'Instagram', 'veh-2', 'contatado', 7, 500000, null, null, 'site-contato', JULIANA],
  ['Gabriela Martins', '1992-09-14', 'Centro', 'Indicação de amigo', 'veh-11', 'contatado', 1, 600000, null, null, 'meta-ads', RAFAEL],
  ['Isabela Nunes Costa', '2000-02-14', 'Jardim Silveira', 'Instagram', 'veh-8', 'aprovado', 1, 1500000, 'Santander', 5390000, 'site-lopes-multimarcas', JULIANA],
  ['João Pedro Cardoso', '1986-08-29', 'Alphaville', 'Indicação de amigo', 'veh-10', 'convertido', 12, 300000, 'Bradesco', 10790000, 'site-lopes-multimarcas', RAFAEL],
  ['Luciano Ferreira', '1969-10-11', 'Vila Porto', 'Passou na loja', 'veh-13', 'aprovado', 3, 300000, 'Pan', 6290000, 'site-contato', JULIANA],
  ['Marcos Vinícius Silva', '1997-01-19', 'Jardim Belval', 'Webmotors', 'veh-6', 'reprovado', 8, 200000, null, null, 'site-lopes-multimarcas', RAFAEL],
  ['Natália Gomes Prado', '1982-05-27', 'Centro', 'Instagram', 'veh-2', 'arquivado', 20, null, null, null, 'meta-ads', JULIANA],
];

export const demoFichas = clientes.map(
  ([nome, nascimento, regiao, indicacao, veiculoId, status, dias, entrada, banco, venda, origem, responsavel, horasAtribuido], i) => {
    const cpfBase = origem === 'site-lopes-multimarcas' ? String(10000000000 + i * 987654321).slice(0, 11) : null;
    const criado = horasAtribuido != null ? horasAtras(horasAtribuido) : diasAtras(dias + 1);
    const veiculo = demoVeiculos.find((v) => v.id === veiculoId);
    return {
      id: `demo-${i + 1}`,
      protocolo: `LM-DEMO-${String(i + 1).padStart(4, '0')}`,
      status,
      nome,
      cpf: cpfBase,
      celular: `119${String(80000000 + i * 111111).slice(0, 8)}`,
      email: origem === 'site-contato' ? null : `${nome.split(' ')[0].toLowerCase()}@exemplo.com`,
      renda_mensal_centavos: origem === 'site-lopes-multimarcas' ? 220000 + i * 35000 : null,
      dados:
        origem === 'site-contato'
          ? {
              cliente: { nome },
              mensagemSite: `Olá! Vi o ${veiculo?.nome.split('/ ')[1] || 'carro'} no site. Ainda está disponível? Aceita troca?`,
              veiculoInteresse: veiculo ? { id: veiculo.id, nome: veiculo.nome, precoCentavos: veiculo.preco_centavos } : null,
            }
          : {
              cliente: { nome, dataNascimento: nascimento, estadoCivil: i % 2 ? 'Casado(a)' : 'Solteiro(a)', possuiCnh: true },
              residencia: { bairro: regiao, logradouro: 'Rua Exemplo', numero: String(100 + i), celular: '11980000000' },
              trabalho: { empresa: 'Empresa Exemplo Ltda', cargo: 'Auxiliar', rendaMensalCentavos: 220000 + i * 35000 },
              referencias: [],
            },
      veiculo_id: veiculoId,
      valor_venda_centavos: venda,
      valor_entrada_centavos: entrada,
      instituicao_financeira: banco,
      indicacao,
      regiao,
      consentimento_autorizado: origem === 'site-lopes-multimarcas',
      consentimento_texto_versao: origem === 'site-lopes-multimarcas' ? '2.0' : origem === 'meta-ads' ? 'meta-lead-ads' : 'contato-site-1.0',
      origem,
      observacoes: null,
      responsavel,
      atribuido_em: criado,
      primeiro_contato_em: status === 'novo' ? null : diasAtras(dias, 11),
      repasses: 0,
      vendido_em: status === 'convertido' ? diasAtras(dias, 15) : null,
      criado_em: criado,
      atualizado_em: horasAtribuido != null ? criado : diasAtras(dias, 14),
    };
  },
);

export const demoFollowups = [
  { id: 'fu-1', proposta_id: 'demo-4', autor: JULIANA, nota: 'Cliente pediu simulação com entrada maior.', status_anterior: 'novo', status_novo: 'em_analise', criado_em: diasAtras(2, 11) },
  { id: 'fu-2', proposta_id: 'demo-8', autor: JULIANA, nota: 'Ficha aprovada pelo Santander. Combinar retirada.', status_anterior: 'em_analise', status_novo: 'aprovado', criado_em: diasAtras(1, 16) },
  { id: 'fu-3', proposta_id: 'demo-9', autor: RAFAEL, nota: 'Venda concluída, documentação entregue.', status_anterior: 'aprovado', status_novo: 'convertido', criado_em: diasAtras(12, 17) },
  { id: 'fu-4', proposta_id: 'demo-6', autor: 'site', nota: 'Nova mensagem pelo site: consigo pagar a entrada em duas vezes?', criado_em: diasAtras(1, 20) },
];

const tarefa = (id, campos) => ({
  id,
  situacao: 'aberta',
  criado_por: 'automação',
  criado_em: diasAtras(1),
  ...campos,
});

// Uma tarefa de cada automação, para a agenda mostrar o sistema inteiro.
export const demoTarefas = [
  tarefa('t-1', { chave_auto: 'primeiro:demo-1', tipo: 'primeiro_contato', titulo: 'Primeiro contato com Ana', vence_em: horasAtras(1.2), proposta_id: 'demo-1', responsavel: RAFAEL, modelo_whatsapp: 'primeiro_contato' }),
  tarefa('t-2', { chave_auto: 'primeiro:demo-2', tipo: 'primeiro_contato', titulo: 'Primeiro contato com Bruno', vence_em: new Date(Date.now() + 1.4 * 3_600_000).toISOString(), proposta_id: 'demo-2', responsavel: JULIANA, modelo_whatsapp: 'contato_site' }),
  tarefa('t-3', { chave_auto: 'primeiro:demo-3', tipo: 'primeiro_contato', titulo: 'Primeiro contato com Camila', vence_em: new Date(Date.now() + 0.9 * 3_600_000).toISOString(), proposta_id: 'demo-3', responsavel: RAFAEL, modelo_whatsapp: 'primeiro_contato' }),
  tarefa('t-4', { tipo: 'documentos', titulo: 'Cobrar comprovante de renda', vence_em: diasAtras(1, 15), proposta_id: 'demo-5', responsavel: RAFAEL, modelo_whatsapp: 'documentos', criado_por: RAFAEL }),
  tarefa('t-5', { tipo: 'visita', titulo: 'Test drive do HB20', vence_em: daquiA(0, 17), proposta_id: 'demo-7', responsavel: RAFAEL, modelo_whatsapp: 'visita', criado_por: RAFAEL }),
  tarefa('t-6', { tipo: 'contato', titulo: 'Combinar retirada do City', vence_em: daquiA(1, 10), proposta_id: 'demo-8', responsavel: JULIANA, modelo_whatsapp: 'financiamento_aprovado', criado_por: JULIANA }),
  tarefa('t-7', { chave_auto: 'retorno-site:demo-6', tipo: 'contato', titulo: 'Responder nova mensagem do site — Fábio', vence_em: diasAtras(0, 8), proposta_id: 'demo-6', responsavel: JULIANA, modelo_whatsapp: 'contato_site' }),
  tarefa('t-8', { chave_auto: 'posvenda7:demo-9', tipo: 'pos_venda', titulo: 'Pós-venda de 7 dias — João', vence_em: diasAtras(5, 10), proposta_id: 'demo-9', responsavel: RAFAEL, modelo_whatsapp: 'pos_venda_7', situacao: 'concluida', concluida_em: diasAtras(5, 11), concluida_por: RAFAEL }),
  tarefa('t-9', { chave_auto: 'posvenda30:demo-9', tipo: 'pos_venda', titulo: 'Pós-venda de 30 dias — João', vence_em: daquiA(18), proposta_id: 'demo-9', responsavel: RAFAEL, modelo_whatsapp: 'pos_venda_30' }),
  tarefa('t-10', { chave_auto: 'posvenda180:demo-9', tipo: 'pos_venda', titulo: 'Pós-venda de 180 dias — João', vence_em: daquiA(168), proposta_id: 'demo-9', responsavel: RAFAEL, modelo_whatsapp: 'pos_venda_180' }),
  tarefa('t-11', { chave_auto: 'parado:veh-6:90', tipo: 'estoque', titulo: 'Carro parado há 90+ dias: revisar preço', vence_em: diasAtras(6, 9), veiculo_id: 'veh-6', detalhe: demoVeiculos[5].nome }),
  tarefa('t-12', { chave_auto: 'parado:veh-2:60', tipo: 'estoque', titulo: 'Carro parado há 60+ dias: revisar preço', vence_em: diasAtras(3, 9), veiculo_id: 'veh-2', detalhe: demoVeiculos[1].nome }),
  tarefa('t-13', { chave_auto: 'parado:veh-11:45', tipo: 'estoque', titulo: 'Carro parado há 45+ dias: revisar preço', vence_em: diasAtras(7, 9), veiculo_id: 'veh-11', detalhe: demoVeiculos[10].nome }),
  tarefa('t-14', { chave_auto: 'parado:veh-7:45', tipo: 'estoque', titulo: 'Carro parado há 45+ dias: revisar preço', vence_em: diasAtras(2, 9), veiculo_id: 'veh-7', detalhe: demoVeiculos[6].nome }),
];

// Mercado de usados (Fenauto). Mesmo conteúdo da carga em supabase/schema.sql.
export const demoMercado = [
  {
    mes: '2026-10-01',
    total_autos_comerciais: 1185372,
    total_geral: 1606314,
    variacao_mes_pct: -3.6,
    variacao_ano_pct: -9.4,
    ranking: [
      { posicao: 1, modelo: 'Volkswagen Gol', unidades: 62635 },
      { posicao: 2, modelo: 'Chevrolet Onix', unidades: 39719 },
      { posicao: 3, modelo: 'Fiat Strada', unidades: 39023 },
      { posicao: 4, modelo: 'Hyundai HB20', unidades: 38432 },
      { posicao: 5, modelo: 'Fiat Palio', unidades: 32582 },
      { posicao: 6, modelo: 'Fiat Uno', unidades: 31514 },
      { posicao: 7, modelo: 'Toyota Corolla', unidades: 25963 },
      { posicao: 8, modelo: 'Ford Ka', unidades: 24023 },
      { posicao: 9, modelo: 'Volkswagen Saveiro', unidades: 23252 },
      { posicao: 10, modelo: 'Ford Fiesta', unidades: 22871 },
    ],
    fonte: 'Fenauto',
    fonte_url:
      'https://www.bnewssaopaulo.com.br/noticias/negocios/volkswagen-gol-dispara-veja-os-10-carros-usados-mais-vendidos-do-brasil-em-outubro.html',
  },
];
