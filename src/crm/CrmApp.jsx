import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CarFront,
  KanbanSquare,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  TrendingUp,
  X,
} from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Input } from '@/components/ui/input.jsx';
import { cn } from '@/lib/utils.js';

import { createDemoApi, createSupabaseApi, supabase, supabaseConfigurado } from './lib/api.js';
import { CFG_PADRAO, tarefasDe, tarefasPendentesHoje } from './lib/automacoes.js';
import Admin from './pages/Admin.jsx';
import Agenda from './pages/Agenda.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Esteira from './pages/Esteira.jsx';
import Estoque from './pages/Estoque.jsx';
import FichaDetail from './pages/FichaDetail.jsx';
import Fichas from './pages/Fichas.jsx';
import Login from './pages/Login.jsx';
import Mercado from './pages/Mercado.jsx';

const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'agenda', label: 'Agenda', icon: CalendarClock },
  { id: 'fichas', label: 'Fichas', icon: ListChecks },
  { id: 'esteira', label: 'Esteira', icon: KanbanSquare },
  { id: 'estoque', label: 'Estoque', icon: CarFront },
  { id: 'mercado', label: 'Mercado', icon: TrendingUp },
];

const PAGINA_ADMIN = { id: 'admin', label: 'Administração', icon: ShieldCheck };

export default function CrmApp() {
  const [theme, setTheme] = useState(() => localStorage.getItem('crm-theme') || 'dark');
  const [session, setSession] = useState(null);
  const [demoMode, setDemoMode] = useState(false);
  const [page, setPage] = useState('dashboard');
  const [busca, setBusca] = useState('');
  const [fichas, setFichas] = useState([]);
  const [veiculos, setVeiculos] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [detalheId, setDetalheId] = useState(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const [papel, setPapel] = useState('equipe');
  const [fichaChegou, setFichaChegou] = useState(null);
  const [tarefas, setTarefas] = useState([]);
  const [perfis, setPerfis] = useState([]);
  const [cfg, setCfg] = useState(CFG_PADRAO);
  const [veiculoAberto, setVeiculoAberto] = useState(null);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('crm-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!supabase) return undefined;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, novaSessao) => {
      setSession(novaSessao);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const api = useMemo(() => {
    if (demoMode) return createDemoApi();
    if (session && supabase) return createSupabaseApi(supabase, session.user?.email);
    return null;
  }, [demoMode, session]);

  const recarregar = useCallback(async () => {
    if (!api) return;
    setCarregando(true);
    setErro('');
    try {
      const [f, v, t, p, c] = await Promise.all([
        api.listFichas(),
        api.listVeiculos(),
        api.listTarefas().catch(() => []),
        api.listPerfis().catch(() => []),
        api.lerAutomacoes().catch(() => CFG_PADRAO),
      ]);
      setFichas(f);
      setVeiculos(v);
      setTarefas(t);
      setPerfis(p);
      setCfg(c);
    } catch (error) {
      setErro(
        /relation .* does not exist|schema cache/i.test(error.message)
          ? 'Tabelas do CRM não encontradas. Execute supabase/schema-crm.sql no SQL Editor do Supabase.'
          : `Erro ao carregar dados: ${error.message}`,
      );
    } finally {
      setCarregando(false);
    }
  }, [api]);

  useEffect(() => {
    recarregar();
  }, [recarregar]);

  // Ficha nova (site ou Meta Ads): recarrega a lista e avisa na hora.
  useEffect(() => {
    if (!api?.onNovaFicha) return undefined;
    return api.onNovaFicha((nova) => {
      recarregar();
      setFichaChegou(nova);
      const origem = nova.origem === 'meta-ads' ? 'Meta Ads' : 'site';
      if ('Notification' in window && Notification.permission === 'granted') {
        // eslint-disable-next-line no-new
        new Notification('Novo lead na Lopes', { body: `${nova.nome || 'Cliente'} pelo ${origem}` });
      }
    });
  }, [api, recarregar]);

  useEffect(() => {
    if (!api) return;
    api.meuPapel().then(setPapel).catch(() => setPapel('equipe'));
  }, [api]);

  const recarregarTarefas = useCallback(async () => {
    if (!api) return;
    try {
      setTarefas(await api.listTarefas());
    } catch {
      // Falha momentânea: a lista atual continua valendo até a próxima carga.
    }
  }, [api]);

  // Tarefas nascem de gatilhos e do agendador do banco: escuta e recarrega.
  useEffect(() => {
    if (!api?.onTarefasMudaram) return undefined;
    return api.onTarefasMudaram(() => recarregarTarefas());
  }, [api, recarregarTarefas]);

  // O SLA e os vencimentos mudam com o relógio: reavalia a tela a cada minuto.
  const [, setRelogio] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setRelogio((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const atualizarTarefa = useCallback(
    async (id, patch) => {
      const atualizada = await api.atualizarTarefa(id, patch);
      setTarefas((atuais) => atuais.map((t) => (t.id === id ? atualizada : t)));
      return atualizada;
    },
    [api],
  );

  const tarefaCriada = useCallback((nova) => {
    setTarefas((atuais) => [...atuais.filter((t) => t.id !== nova.id), nova]);
  }, []);

  const repassarLead = useCallback(
    async (id) => {
      const novo = await api.repassarLead(id);
      await recarregar();
      return novo;
    },
    [api, recarregar],
  );

  const atualizarFicha = useCallback(
    async (id, patch) => {
      const atualizada = await api.updateFicha(id, patch);
      setFichas((atuais) => atuais.map((f) => (f.id === id ? atualizada : f)));
      // Situação e responsável mexem em tarefas (gatilhos do banco).
      if ('status' in patch || 'responsavel' in patch) recarregarTarefas();
      if (patch.status === 'convertido') api.listVeiculos().then(setVeiculos).catch(() => {});
      return atualizada;
    },
    [api, recarregarTarefas],
  );

  const sair = async () => {
    if (demoMode) {
      setDemoMode(false);
      setFichas([]);
      setVeiculos([]);
      setPage('dashboard');
      return;
    }
    await supabase?.auth.signOut();
  };

  const aoBuscar = (valor) => {
    setBusca(valor);
    if (valor && page !== 'fichas') setPage('fichas');
  };

  const irPara = (destino) => {
    setPage(destino);
    setMenuAberto(false);
  };

  const abrirVeiculo = (id) => {
    setVeiculoAberto(id);
    setPage('estoque');
  };

  const detalhe = detalheId ? fichas.find((f) => f.id === detalheId) : null;
  const alternarTema = () => setTheme(theme === 'dark' ? 'light' : 'dark');
  const ehAdmin = papel === 'admin';
  const paginas = ehAdmin ? [...PAGES, PAGINA_ADMIN] : PAGES;
  // Se o papel mudar enquanto a aba admin está aberta, volta para o dashboard.
  const paginaAtual = page === 'admin' && !ehAdmin ? 'dashboard' : page;
  const pendentesMeus = api ? tarefasPendentesHoje(tarefasDe(tarefas, api.usuario)).length : 0;
  const propsTarefas = {
    tarefas,
    perfis,
    cfg,
    api,
    onAtualizarTarefa: atualizarTarefa,
    onTarefaCriada: tarefaCriada,
    onAbrirVeiculo: abrirVeiculo,
  };

  if (!api) {
    return (
      <Login
        supabaseConfigurado={supabaseConfigurado}
        onDemo={() => setDemoMode(true)}
        theme={theme}
        onToggleTheme={alternarTema}
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-background">
      {menuAberto && (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-[#0b0f14]/60 lg:hidden"
          onClick={() => setMenuAberto(false)}
          aria-label="Fechar menu"
        />
      )}

      <aside
        className={cn(
          'bg-sidebar text-sidebar-foreground fixed inset-y-0 left-0 z-50 flex w-[254px] flex-col gap-6 border-r border-sidebar-border px-4 py-6 transition-transform duration-300 lg:translate-x-0',
          menuAberto ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between px-2">
          <img
            className="h-9 w-auto"
            src={`${import.meta.env.BASE_URL}lopes-multimarcas-logo.png`}
            alt="Lopes Multimarcas"
          />
          <button
            type="button"
            className="grid size-9 place-items-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent lg:hidden"
            onClick={() => setMenuAberto(false)}
            aria-label="Fechar menu"
          >
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1">
          <span className="px-3 pb-2 text-[0.68rem] font-bold tracking-[0.16em] text-sidebar-foreground/40 uppercase">
            Operação
          </span>
          {paginas.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => irPara(id)}
              className={cn(
                'relative flex items-center gap-3 rounded-md px-3 py-2.5 text-[0.92rem] font-semibold transition-colors outline-none',
                'hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-brand/40',
                paginaAtual === id
                  ? 'bg-sidebar-accent text-white before:absolute before:top-1/2 before:left-0 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-brand'
                  : 'text-sidebar-foreground/70',
              )}
            >
              <Icon className="size-[1.15rem]" /> {label}
              {id === 'agenda' && pendentesMeus > 0 && (
                <span
                  className="ml-auto grid min-w-6 place-items-center rounded-full bg-brand px-1.5 text-[0.72rem] font-bold text-white tabular-nums"
                  title={`${pendentesMeus} tarefa(s) sua(s) atrasada(s) ou para hoje`}
                >
                  {pendentesMeus}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="flex flex-col gap-2 border-t border-sidebar-border pt-4">
          <span
            className="truncate px-3 text-[0.78rem] text-sidebar-foreground/50"
            title={demoMode ? 'Modo demonstração' : session?.user?.email}
          >
            {demoMode ? `Demonstração (${perfis.find((p) => p.email === api.usuario)?.nome || 'equipe'})` : session?.user?.email}
          </span>
          <button
            type="button"
            onClick={sair}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-[0.92rem] font-semibold text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-white"
          >
            <LogOut className="size-[1.1rem]" /> Sair
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-[254px]">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-border bg-background px-4 py-3 sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMenuAberto(true)}
            aria-label="Abrir menu"
          >
            <Menu />
          </Button>

          <div className="relative min-w-0 flex-1 sm:max-w-lg">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              className="h-10 pr-10 pl-10 [&::-webkit-search-cancel-button]:hidden"
              placeholder="Buscar por protocolo, CPF, celular, carro ou nome..."
              value={busca}
              onChange={(event) => aoBuscar(event.target.value)}
              aria-label="Buscar ficha cadastral"
            />
            {busca && (
              <button
                type="button"
                className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-secondary"
                onClick={() => setBusca('')}
                aria-label="Limpar busca"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <Button variant="secondary" size="sm" onClick={alternarTema} className="ml-auto shrink-0">
            {theme === 'dark' ? <Sun /> : <Moon />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Tema claro' : 'Tema escuro'}</span>
          </Button>
        </header>

        <div className="flex flex-col gap-4 px-4 pt-4 sm:px-6">
          {demoMode && (
            <Alert variant="info">
              <AlertDescription>
                Modo demonstração — dados fictícios. Entre com sua conta para usar os dados reais.
              </AlertDescription>
            </Alert>
          )}
          {fichaChegou && (
            <Alert variant="info">
              <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="flex-1">
                  Ficha nova de <strong>{fichaChegou.nome || 'cliente sem nome'}</strong>
                  {fichaChegou.origem === 'meta-ads' ? ' pelo Meta Ads' : ' pelo site'}.
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setDetalheId(fichaChegou.id);
                    setFichaChegou(null);
                  }}
                >
                  Abrir ficha
                </Button>
                {'Notification' in window && Notification.permission === 'default' && (
                  <Button size="sm" variant="ghost" onClick={() => Notification.requestPermission()}>
                    Avisar também fora do CRM
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => setFichaChegou(null)}>
                  Fechar aviso
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {erro && (
            <Alert variant="destructive">
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}
        </div>

        <main className="flex-1 px-4 py-6 sm:px-6">
          {paginaAtual === 'dashboard' && (
            <Dashboard
              fichas={fichas}
              veiculos={veiculos}
              carregando={carregando}
              onAbrirFicha={setDetalheId}
              onIrPara={setPage}
              onAtualizar={atualizarFicha}
              onRepassar={repassarLead}
              {...propsTarefas}
            />
          )}
          {paginaAtual === 'agenda' && (
            <Agenda
              fichas={fichas}
              carregando={carregando}
              onAbrirFicha={setDetalheId}
              onAtualizarFicha={atualizarFicha}
              {...propsTarefas}
            />
          )}
          {paginaAtual === 'fichas' && (
            <Fichas
              fichas={fichas}
              veiculos={veiculos}
              busca={busca}
              carregando={carregando}
              onAbrirFicha={setDetalheId}
              perfis={perfis}
              cfg={cfg}
              usuario={api.usuario}
            />
          )}
          {paginaAtual === 'esteira' && (
            <Esteira
              cfg={cfg}
              perfis={perfis}
              fichas={fichas}
              api={api}
              onAtualizar={atualizarFicha}
              onRecarregar={recarregar}
              onAbrirFicha={setDetalheId}
            />
          )}
          {paginaAtual === 'estoque' && (
            <Estoque
              veiculos={veiculos}
              fichas={fichas}
              api={api}
              onRecarregar={recarregar}
              cfg={cfg}
              tarefas={tarefas}
              onAtualizarTarefa={atualizarTarefa}
              abrirVeiculoId={veiculoAberto}
              onVeiculoAberto={() => setVeiculoAberto(null)}
            />
          )}
          {paginaAtual === 'mercado' && <Mercado veiculos={veiculos} api={api} onRecarregar={recarregar} />}
          {paginaAtual === 'admin' && (
            <Admin
              api={api}
              cfg={cfg}
              onCfgSalva={setCfg}
              onPerfisMudaram={() => api.listPerfis().then(setPerfis).catch(() => {})}
              onAutomacoesExecutadas={recarregar}
            />
          )}
        </main>
      </div>

      {detalhe && (
        <FichaDetail
          ficha={detalhe}
          veiculos={veiculos}
          api={api}
          onAtualizar={atualizarFicha}
          onFechar={() => setDetalheId(null)}
          perfis={perfis}
          cfg={cfg}
          tarefas={tarefas.filter((t) => t.proposta_id === detalhe.id)}
          onAtualizarTarefa={atualizarTarefa}
          onTarefaCriada={tarefaCriada}
          onRepassar={repassarLead}
        />
      )}
    </div>
  );
}
