"use client";

import { useState } from "react";
import { BookmarkPlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { mensagemDeErro, useApi } from "@/hooks/useApi";
import { api, type CradlePreset, type CradlePresetPayload } from "@/lib/api";

export type BercoSalvo = Extract<CradlePreset, { kind: "cradle" }>;
export type ProdutoSalvo = Extract<CradlePreset, { kind: "product" }>;

interface Aviso {
  texto: string;
  desfazer: () => void;
}

/** Acima disto a lista ganha um campo de busca. */
const MUITOS = 6;

const mm = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
const chave = (nome: string) => nome.trim().toLocaleLowerCase("pt-BR");

/**
 * A biblioteca lida do servidor, e como gravar nela.
 *
 * Salvar com um nome que já existe substitui o item: quem ajustou a medida da
 * garrafa quer a garrafa corrigida, e não duas.
 */
export function useBiblioteca() {
  /*
   * O "Desfazer" mora na tela do editor, e não no aviso do canto: com um
   * diálogo aberto, o que está fora dele não recebe clique.
   */
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const lista = useApi("biblioteca-do-berco", () => api.cradlePresets.list());
  const itens = lista.data ?? [];

  const igual = (kind: CradlePreset["kind"], nome: string) =>
    itens.find((i) => i.kind === kind && chave(i.name) === chave(nome));

  const salvar = async (item: CradlePresetPayload): Promise<boolean> => {
    const existente = igual(item.kind, item.name);

    try {
      await (existente
        ? api.cradlePresets.update(existente.id, item)
        : api.cradlePresets.create(item));
      toast.success(
        existente ? `"${item.name}" atualizado na biblioteca` : `"${item.name}" salvo na biblioteca`,
      );
      return true;
    } catch (erro) {
      toast.error(mensagemDeErro(erro));
      return false;
    } finally {
      lista.refetch();
    }
  };

  /** Sem passar por `salvar`: a lista de antes da remoção ainda tem o item. */
  const recriar = async (item: CradlePresetPayload) => {
    try {
      await api.cradlePresets.create(item);
    } catch (erro) {
      toast.error(mensagemDeErro(erro));
    } finally {
      lista.refetch();
    }
  };

  const remover = async ({ id, ...item }: CradlePreset) => {
    // O "Desfazer" anterior não pode ficar à mão enquanto este é enviado.
    setAviso(null);
    try {
      await api.cradlePresets.remove(id);
      setAviso({
        texto: `"${item.name}" saiu da biblioteca.`,
        desfazer: () => void recriar(item),
      });
    } catch (erro) {
      toast.error(mensagemDeErro(erro));
    } finally {
      lista.refetch();
    }
  };

  return {
    produtos: itens.filter((i): i is ProdutoSalvo => i.kind === "product"),
    bercos: itens.filter((i): i is BercoSalvo => i.kind === "cradle"),
    carregando: lista.loading && lista.data === null,
    erro: lista.error,
    recarregar: lista.refetch,
    aviso,
    setAviso,
    igual,
    salvar,
    remover,
  };
}

export function BibliotecaDoBerco({
  biblioteca: b,
  cheio,
  podeSalvar,
  onProduto,
  onBerco,
  onSalvarBerco,
}: {
  biblioteca: ReturnType<typeof useBiblioteca>;
  /** Não cabe mais recorte no desenho. */
  cheio: boolean;
  podeSalvar: boolean;
  onProduto: (p: ProdutoSalvo) => void;
  onBerco: (p: BercoSalvo) => void;
  onSalvarBerco: (nome: string) => Promise<boolean>;
}) {
  const [nome, setNome] = useState("");
  const [salvando, setSalvando] = useState(false);

  return (
    <section className="space-y-2 rounded-lg border p-3">
      <h3 className="text-xs font-semibold">Biblioteca</h3>

      <div role="status">
        {b.aviso && (
          <div className="flex items-center gap-2 rounded-md bg-muted px-2 py-1.5 text-xs">
            <span className="min-w-0 flex-1 break-words">{b.aviso.texto}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => {
                b.aviso?.desfazer();
                b.setAviso(null);
              }}
            >
              Desfazer
            </Button>
          </div>
        )}
      </div>

      {b.erro ? (
        <div className="space-y-2">
          <p className="text-xs text-destructive">{b.erro}</p>
          <Button type="button" variant="outline" size="sm" onClick={b.recarregar}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        <Tabs defaultValue="produtos">
          <TabsList className="w-full">
            <TabsTrigger value="produtos" className="text-xs">
              Produtos
            </TabsTrigger>
            <TabsTrigger value="bercos" className="text-xs">
              Berços
            </TabsTrigger>
          </TabsList>

          <TabsContent value="produtos">
            <Lista
              itens={b.produtos}
              carregando={b.carregando}
              vazio="Nenhum produto salvo. Use o marcador ao lado de um recorte para guardar a medida dele."
              descreve={medidasDoProduto}
              acao="Adicionar"
              disabled={cheio}
              onUsar={onProduto}
              onRemover={b.remover}
            />
          </TabsContent>

          <TabsContent value="bercos" className="space-y-2">
            <Lista
              itens={b.bercos}
              carregando={b.carregando}
              vazio="Nenhum berço salvo ainda."
              descreve={(p) => {
                const n = p.data.cradle_layout.niches.length;
                return `${n} ${n === 1 ? "recorte" : "recortes"}`;
              }}
              acao="Usar"
              onUsar={onBerco}
              onRemover={b.remover}
            />

            <form
              className="flex gap-2 border-t pt-2"
              onSubmit={async (e) => {
                e.preventDefault();
                // O diálogo é filho do formulário da página na árvore do React.
                e.stopPropagation();
                if (nome.trim() === "" || salvando) return;
                setSalvando(true);
                if (await onSalvarBerco(nome.trim())) setNome("");
                setSalvando(false);
              }}
            >
              <Input
                className="h-8 text-xs"
                placeholder="Nome deste berço"
                aria-label="Nome para salvar este berço"
                maxLength={80}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={!podeSalvar || salvando || nome.trim() === ""}
              >
                <BookmarkPlus className="size-3.5" />
                {b.igual("cradle", nome) ? "Substituir" : "Salvar"}
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      )}
    </section>
  );
}

function medidasDoProduto({ data: d }: ProdutoSalvo): string {
  return d.shape === "circle"
    ? `⌀ ${mm(d.width_mm)} mm`
    : `${mm(d.width_mm)} × ${mm(d.depth_mm)} mm`;
}

function Lista<T extends CradlePreset>({
  itens,
  carregando,
  vazio,
  descreve,
  acao,
  disabled,
  onUsar,
  onRemover,
}: {
  itens: T[];
  carregando: boolean;
  vazio: string;
  descreve: (item: T) => string;
  acao: string;
  disabled?: boolean;
  onUsar: (item: T) => void;
  onRemover: (item: T) => void;
}) {
  const [busca, setBusca] = useState("");

  if (carregando) return <p className="py-2 text-xs text-muted-foreground">Carregando…</p>;
  if (itens.length === 0) return <p className="py-2 text-xs text-muted-foreground">{vazio}</p>;

  const comBusca = itens.length > MUITOS;
  const visiveis = comBusca ? itens.filter((i) => chave(i.name).includes(chave(busca))) : itens;

  return (
    <div className="space-y-2">
      {comBusca && (
        <Input
          className="h-8 text-xs"
          placeholder="Procurar"
          aria-label="Procurar na biblioteca"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      )}
      {visiveis.length === 0 && (
        <p className="py-2 text-xs text-muted-foreground">Nada com esse nome.</p>
      )}
      <ul className="max-h-44 divide-y overflow-y-auto">
        {visiveis.map((item) => (
          <li key={item.id} className="flex items-center gap-1 py-1.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium" title={item.name}>
                {item.name}
              </p>
              <p className="font-mono text-xs tabular-nums text-muted-foreground">
                {descreve(item)}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              disabled={disabled}
              onClick={() => onUsar(item)}
              aria-label={`${acao} ${item.name}`}
            >
              <Plus className="size-3.5" />
              {acao}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground hover:text-destructive"
              onClick={() => onRemover(item)}
              aria-label={`Tirar ${item.name} da biblioteca`}
              title="Tirar da biblioteca"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
