import { useEffect, useState } from 'react';
import { CheckCircle2, LoaderCircle, Play, ShieldCheck, Trash2, UserPlus, Workflow } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert.jsx';
import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.jsx';
import { Input } from '@/components/ui/input.jsx';
import { Label } from '@/components/ui/label.jsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select.jsx';
import { Switch } from '@/components/ui/switch.jsx';

import { CFG_PADRAO, mesclarCfg } from '../lib/automacoes.js';

/** Equipe: papel, nome exibido no CRM e se entra no rodízio de leads. */
export function GestaoEquipe({ api, onPerfisMudaram }) {
  const [perfis, setPerfis] = useState([]);
  const [form, setForm] = useState({ email: '', nome: '', papel: 'equipe' });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const recarregar = async () => {
    const lista = await api.listPerfis().catch(() => []);
    setPerfis(lista);
    onPerfisMudaram?.();
  };

  useEffect(() => {
    api.listPerfis().then(setPerfis).catch(() => setPerfis([]));
  }, [api]);

  const salvar = async (perfil, extras) => {
    setErro('');
    try {
      await api.salvarPerfil(perfil.email, perfil.papel, extras);
      await recarregar();
    } catch (error) {
      setErro(`Não foi possível salvar: ${error.message}`);
    }
  };

  const adicionar = async (event) => {
    event.preventDefault();
    if (!form.email.trim()) return;
    setSalvando(true);
    await salvar({ email: form.email, papel: form.papel }, { nome: form.nome.trim() || null });
    setForm({ email: '', nome: '', papel: 'equipe' });
    setSalvando(false);
  };

  const remover = async (perfil) => {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Remover o acesso de ${perfil.email}?`)) return;
    try {
      await api.removerPerfil(perfil.email);
      await recarregar();
    } catch (error) {
      setErro(`Não foi possível remover: ${error.message}`);
    }
  };

  const noRodizio = perfis.filter((p) => p.recebe_leads).length;

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-brand-strong dark:text-brand" /> Equipe e rodízio de leads
        </CardTitle>
        <p className="text-[0.82rem] text-muted-foreground">
          Cada lead novo vai para a próxima pessoa do rodízio, em ordem.{' '}
          <strong className="text-foreground">{noRodizio}</strong> {noRodizio === 1 ? 'pessoa recebe' : 'pessoas recebem'}{' '}
          leads hoje. <strong className="text-foreground">Admin</strong> também configura o formulário, a equipe e as
          automações.
        </p>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        <Alert variant="info">
          <AlertDescription>
            O e-mail precisa existir em <strong>Authentication → Users</strong> no Supabase. Cadastrar aqui define nome,
            papel e rodízio — não cria a conta nem a senha.
          </AlertDescription>
        </Alert>

        <form onSubmit={adicionar} className="flex min-w-0 flex-wrap items-end gap-3">
          <div className="flex min-w-[13rem] flex-1 flex-col gap-2">
            <Label htmlFor="perfil-email">E-mail</Label>
            <Input
              id="perfil-email"
              type="email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              placeholder="pessoa@email.com"
            />
          </div>
          <div className="flex min-w-[9rem] flex-col gap-2">
            <Label htmlFor="perfil-nome">Nome</Label>
            <Input
              id="perfil-nome"
              value={form.nome}
              onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))}
              placeholder="Como aparece no CRM"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="perfil-papel">Papel</Label>
            <Select value={form.papel} onValueChange={(papel) => setForm((f) => ({ ...f, papel }))}>
              <SelectTrigger id="perfil-papel" className="w-[9rem]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="equipe">Equipe</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button variant="brand" type="submit" disabled={salvando || !form.email.trim()}>
            <UserPlus /> {salvando ? 'Salvando...' : 'Adicionar'}
          </Button>
        </form>

        {erro && (
          <Alert variant="destructive">
            <AlertDescription>{erro}</AlertDescription>
          </Alert>
        )}

        <ul className="flex flex-col gap-2">
          {perfis.map((perfil) => (
            <li
              key={perfil.email}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border px-3 py-2.5"
            >
              <span className="min-w-[10rem] flex-1">
                <strong className="block truncate text-[0.88rem]">{perfil.nome || perfil.email.split('@')[0]}</strong>
                <small className="block truncate text-[0.76rem] text-muted-foreground">{perfil.email}</small>
              </span>
              <label className="flex items-center gap-2 text-[0.8rem] font-semibold text-muted-foreground">
                <Switch
                  checked={Boolean(perfil.recebe_leads)}
                  onCheckedChange={(recebe) => salvar(perfil, { recebe_leads: recebe })}
                  aria-label={`${perfil.email} recebe leads novos`}
                />
                Recebe leads
              </label>
              <Badge variant={perfil.papel === 'admin' ? 'brand' : 'outline'}>
                {perfil.papel === 'admin' ? 'Admin' : 'Equipe'}
              </Badge>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => remover(perfil)}
                aria-label={`Remover ${perfil.email}`}
                className="shrink-0 text-destructive hover:bg-destructive/10"
              >
                <Trash2 />
              </Button>
            </li>
          ))}
          {perfis.length === 0 && (
            <li className="rounded-md border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
              Ninguém cadastrado ainda. Sem ninguém no rodízio, os leads chegam sem responsável.
            </li>
          )}
        </ul>
      </CardContent>
    </Card>
  );
}

const lista = (texto) =>
  [...new Set(String(texto).split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort(
    (a, b) => a - b,
  );

function Regra({ titulo, descricao, children }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-border py-4 last:border-b-0">
      <div className="min-w-[14rem] flex-1">
        <strong className="block text-[0.9rem]">{titulo}</strong>
        <span className="text-[0.8rem] text-muted-foreground">{descricao}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** Regras das automações: SLA, repasse, expediente, pós-venda e estoque parado. */
export function ConfigAutomacoes({ api, cfg, onSalvo, onExecutado }) {
  const [form, setForm] = useState(() => paraForm(cfg));
  const [salvando, setSalvando] = useState(false);
  const [executando, setExecutando] = useState(false);
  const [aviso, setAviso] = useState('');

  useEffect(() => setForm(paraForm(cfg)), [cfg]);

  const set = (campo) => (valor) => setForm((f) => ({ ...f, [campo]: valor }));

  const salvar = async () => {
    setSalvando(true);
    setAviso('');
    try {
      const novo = mesclarCfg({
        sla_horas: Math.max(1, Number(form.sla_horas) || CFG_PADRAO.sla_horas),
        repasse_automatico: form.repasse_automatico,
        repasses_max: Math.max(0, Number(form.repasses_max) || 0),
        expediente_inicio: Math.min(23, Math.max(0, Number(form.expediente_inicio) || 0)),
        expediente_fim: Math.min(24, Math.max(1, Number(form.expediente_fim) || 18)),
        posvenda_dias: lista(form.posvenda_dias),
        aniversario: form.aniversario,
        estoque_parado_dias: lista(form.estoque_parado_dias),
      });
      await api.salvarAutomacoes(novo);
      onSalvo?.(novo);
      setAviso('Regras salvas. Valem a partir da próxima rodada (a cada 15 minutos).');
    } catch (error) {
      setAviso(`Erro ao salvar: ${error.message}`);
    } finally {
      setSalvando(false);
    }
  };

  const executar = async () => {
    setExecutando(true);
    setAviso('');
    try {
      const r = await api.executarAutomacoes();
      setAviso(
        `Automações executadas: ${r?.repassados ?? 0} lead(s) repassado(s), ${r?.aniversarios ?? 0} aniversário(s), ${
          r?.estoque_parado ?? 0
        } carro(s) parado(s) verificados.`,
      );
      onExecutado?.();
    } catch (error) {
      setAviso(`Erro ao executar: ${error.message}`);
    } finally {
      setExecutando(false);
    }
  };

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Workflow className="size-4 text-brand-strong dark:text-brand" /> Automações
        </CardTitle>
        <p className="text-[0.82rem] text-muted-foreground">
          Rodam sozinhas no banco a cada 15 minutos, mesmo com o CRM fechado. Lead novo, venda concluída e mensagem do
          site disparam na hora.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col">
        <Regra
          titulo="Prazo do primeiro contato (SLA)"
          descricao="Lead novo nasce com uma tarefa de primeiro contato vencendo neste prazo."
        >
          <Input
            type="number"
            min={1}
            max={72}
            className="w-20"
            value={form.sla_horas}
            onChange={(e) => set('sla_horas')(e.target.value)}
            aria-label="Horas do SLA"
          />
          <span className="text-sm text-muted-foreground">horas</span>
        </Regra>

        <Regra
          titulo="Repasse automático"
          descricao="Lead sem nenhum contato depois do prazo passa para o próximo do rodízio (só no expediente)."
        >
          <Switch checked={form.repasse_automatico} onCheckedChange={set('repasse_automatico')} aria-label="Repasse automático" />
          <span className="text-sm text-muted-foreground">até</span>
          <Input
            type="number"
            min={0}
            max={5}
            className="w-16"
            value={form.repasses_max}
            onChange={(e) => set('repasses_max')(e.target.value)}
            disabled={!form.repasse_automatico}
            aria-label="Número máximo de repasses"
          />
          <span className="text-sm text-muted-foreground">vez(es) por lead</span>
        </Regra>

        <Regra titulo="Expediente" descricao="Horário (de Brasília) em que o repasse automático pode acontecer. Domingo não conta.">
          <Input
            type="number"
            min={0}
            max={23}
            className="w-16"
            value={form.expediente_inicio}
            onChange={(e) => set('expediente_inicio')(e.target.value)}
            aria-label="Início do expediente"
          />
          <span className="text-sm text-muted-foreground">h às</span>
          <Input
            type="number"
            min={1}
            max={24}
            className="w-16"
            value={form.expediente_fim}
            onChange={(e) => set('expediente_fim')(e.target.value)}
            aria-label="Fim do expediente"
          />
          <span className="text-sm text-muted-foreground">h</span>
        </Regra>

        <Regra
          titulo="Pós-venda"
          descricao="Dias depois da venda concluída em que o vendedor recebe a tarefa de contato (com a mensagem pronta)."
        >
          <Input
            className="w-40"
            value={form.posvenda_dias}
            onChange={(e) => set('posvenda_dias')(e.target.value)}
            placeholder="7, 30, 180"
            aria-label="Dias de pós-venda"
          />
          <span className="text-sm text-muted-foreground">dias</span>
        </Regra>

        <Regra
          titulo="Aniversário do cliente"
          descricao="No dia do aniversário de quem comprou, cria uma tarefa com a mensagem de parabéns."
        >
          <Switch checked={form.aniversario} onCheckedChange={set('aniversario')} aria-label="Lembrete de aniversário" />
        </Regra>

        <Regra
          titulo="Estoque parado"
          descricao="Ao atingir cada faixa de dias no pátio, cria uma tarefa para revisar o preço, com sugestão."
        >
          <Input
            className="w-40"
            value={form.estoque_parado_dias}
            onChange={(e) => set('estoque_parado_dias')(e.target.value)}
            placeholder="45, 60, 90"
            aria-label="Faixas de estoque parado"
          />
          <span className="text-sm text-muted-foreground">dias</span>
        </Regra>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-4">
          {aviso && (
            <span className="mr-auto flex items-center gap-1.5 text-[0.82rem] font-semibold text-muted-foreground">
              <CheckCircle2 className="size-4 text-success" /> {aviso}
            </span>
          )}
          <Button variant="secondary" onClick={executar} disabled={executando}>
            {executando ? <LoaderCircle className="animate-spin" /> : <Play />} Rodar agora
          </Button>
          <Button variant="brand" onClick={salvar} disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar regras'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function paraForm(cfg) {
  const c = mesclarCfg(cfg);
  return {
    ...c,
    posvenda_dias: c.posvenda_dias.join(', '),
    estoque_parado_dias: c.estoque_parado_dias.join(', '),
  };
}
