"use client";

import { useId, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  BookmarkPlus,
  Circle,
  PencilRuler,
  Plus,
  RotateCw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";

import { BaixarDesenho } from "@/components/calculator/BaixarDesenho";
import {
  BibliotecaDoBerco,
  useBiblioteca,
  type BercoSalvo,
} from "@/components/calculator/BibliotecaDoBerco";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { canDraw } from "@/lib/cradle-drawing";
import {
  cradleBase,
  cutSize,
  EMPTY_LAYOUT,
  freeSpot,
  layoutProblems,
  MAX_NICHES,
  type CradleBase,
  type NicheProblem,
} from "@/lib/cradle-layout";
import type { CradleLayout, CradleNiche, Material } from "@/lib/pricing/types";
import { cn } from "@/lib/utils";
import { novoId, useQuoteStore } from "@/store/useQuoteStore";

const AVISO: Record<NicheProblem, string> = {
  outside: "Sai da base",
  overlap: "Em cima de outro recorte",
  tight: "Perto demais da borda ou de outro recorte",
};

/**
 * O editor do berço: a pessoa lista os produtos e vê os recortes na base.
 *
 * Mora num diálogo porque a coluna do formulário é estreita demais para um
 * desenho. O estado é o da calculadora: fechar não descarta nada, e o desenho é
 * salvo junto com o orçamento.
 */
export function EditorDoBerco() {
  const [aberto, setAberto] = useState(false);

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <BotaoDoEditor />
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Desenho do berço</DialogTitle>
          <DialogDescription>
            Coloque os produtos que vão dentro da caixa. Os recortes se arrumam no centro, e você
            pode arrastar cada um.
          </DialogDescription>
        </DialogHeader>
        {/* Só existe com o diálogo aberto, e é aí que a biblioteca é buscada. */}
        <Editor />
      </DialogContent>
    </Dialog>
  );
}

/** O desenho da calculadora e o que há de errado com ele. */
function useDesenho() {
  const { spec, materiais, updateSpec } = useQuoteStore(
    useShallow((s) => ({
      spec: s.spec,
      materiais: s.materials,
      updateSpec: s.updateSpec,
    })),
  );

  const espessura = materiais.find((m) => m.id === spec.material_id)?.thickness_mm ?? 0;
  const layout = spec.cradle_layout ?? EMPTY_LAYOUT;
  const base = cradleBase(spec, espessura);

  return {
    spec,
    materiais,
    updateSpec,
    espessura,
    layout,
    base,
    problemas: layoutProblems(layout, base),
    naoCabe: base.width > base.room.width + 0.05 || base.depth > base.room.depth + 0.05,
  };
}

function BotaoDoEditor() {
  const { layout, problemas, naoCabe } = useDesenho();
  const total = layout.niches.length;
  const comErro = Object.values(problemas).some((p) => p !== "tight");

  return (
    <div className="space-y-1.5">
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="w-full gap-1.5">
          <PencilRuler className="size-3.5 text-brand" />
          {total === 0
            ? "Desenhar o berço"
            : `Editar o berço (${total} ${total === 1 ? "recorte" : "recortes"})`}
        </Button>
      </DialogTrigger>
      {(comErro || (total > 0 && naoCabe)) && (
        <p className="text-xs text-destructive">O desenho do berço tem algo que não cabe.</p>
      )}
    </div>
  );
}

/**
 * O desenho salvo, pronto para outro orçamento: recorte sem nome volta como
 * texto vazio, e material que saiu do cadastro dá lugar ao padrão. Null fica,
 * porque quer dizer que a peça foi tirada.
 */
function desenhoSalvo(layout: CradleLayout, materiais: Material[]): CradleLayout {
  const limpa = <T extends object>(dono: T): T =>
    Object.fromEntries(
      Object.entries(dono).filter(
        ([campo, valor]) =>
          !campo.endsWith("_material_id") ||
          valor === null ||
          materiais.some((m) => m.id === valor),
      ),
    ) as T;

  return {
    ...EMPTY_LAYOUT,
    ...limpa(layout),
    niches: layout.niches.map((n) => ({ ...limpa(n), name: n.name ?? "" })),
  };
}

function Editor() {
  const { spec, materiais, updateSpec, espessura, layout, base, problemas, naoCabe } =
    useDesenho();
  const biblioteca = useBiblioteca();
  const [selecionado, setSelecionado] = useState<string | null>(null);

  const muda = (patch: Partial<CradleLayout>) => {
    // Desfazer depois de uma edição nova levaria a edição junto.
    biblioteca.setAviso(null);
    updateSpec({ cradle_layout: { ...layout, ...patch } });
  };

  const mudaRecorte = (id: string, patch: Partial<CradleNiche>, extra?: Partial<CradleLayout>) =>
    muda({ ...extra, niches: layout.niches.map((n) => (n.id === id ? { ...n, ...patch } : n)) });

  const total = layout.niches.length;

  const adiciona = (n: CradleNiche) => {
    muda({ niches: [...layout.niches, { ...n, ...freeSpot(layout, base, n) }] });
    setSelecionado(n.id);
  };

  /** Troca o desenho inteiro pelo salvo; o que estava volta pelo "Desfazer". */
  const usaBerco = ({ name, data }: BercoSalvo) => {
    const antes = {
      cradle_layout: spec.cradle_layout,
      cradle_type: spec.cradle_type,
      cradle_height_ratio: spec.cradle_height_ratio,
    };

    /*
     * Espuma é comprada em bloco e o resto em chapa. Se o material escolhido
     * não serve ao tipo salvo, o tipo fica como está: trocá-lo zeraria o preço
     * do berço sem avisar.
     */
    const linha = spec.components?.find((c) => c.role === "cradle");
    const material = materiais.find((m) => m.id === linha?.material_id);
    const serve =
      (data.cradle_type === "foam" ? material?.cost_per_m3 : material?.cost_per_m2) != null;

    updateSpec({
      cradle_layout: desenhoSalvo(data.cradle_layout, materiais),
      cradle_height_ratio: data.cradle_height_ratio ?? 1,
      ...(serve && { cradle_type: data.cradle_type }),
    });
    setSelecionado(null);

    biblioteca.setAviso({
      texto: serve
        ? `Berço "${name}" aplicado.`
        : `Berço "${name}" aplicado. O tipo não mudou, porque o material escolhido não serve ao tipo salvo.`,
      desfazer: () => updateSpec(antes),
    });
  };

  return (
    <>
      <div className="grid gap-4 md:grid-cols-[19rem_1fr]">
        <div className="order-2 space-y-4 md:order-1">
          <NovoRecorte cheio={total >= MAX_NICHES} onAdicionar={adiciona} />

          <BibliotecaDoBerco
            biblioteca={biblioteca}
            cheio={total >= MAX_NICHES}
            podeSalvar={total > 0}
            onProduto={({ name, data }) =>
              adiciona({ ...data, name, id: novoId(), x_mm: 0, y_mm: 0 })
            }
            onBerco={usaBerco}
            onSalvarBerco={(name) =>
              biblioteca.salvar({
                kind: "cradle",
                name,
                data: {
                  // O botão deste editor só aparece com o tipo escolhido.
                  cradle_type: spec.cradle_type ?? "board_niche",
                  cradle_height_ratio: spec.cradle_height_ratio ?? 1,
                  cradle_layout: layout,
                },
              })
            }
          />

          {total > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold">Recortes</h3>
              <ul className="space-y-2">
                {layout.niches.map((n) => (
                  <LinhaDoRecorte
                    key={n.id}
                    recorte={n}
                    base={base}
                    problema={problemas[n.id]}
                    aberto={n.id === selecionado}
                    onAbrir={() => setSelecionado(n.id === selecionado ? null : n.id)}
                    onMudar={(patch) => mudaRecorte(n.id, patch)}
                    onMover={(patch) => mudaRecorte(n.id, patch, { auto: false })}
                    onSalvar={() =>
                      void biblioteca.salvar({
                        kind: "product",
                        name: n.name.trim(),
                        data: {
                          shape: n.shape,
                          width_mm: n.width_mm,
                          depth_mm: n.depth_mm,
                          clearance_mm: n.clearance_mm,
                        },
                      })
                    }
                    onRemover={() =>
                      muda({ niches: layout.niches.filter((o) => o.id !== n.id) })
                    }
                  />
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold">Base do berço (mm)</h3>
              {(layout.width_mm !== null || layout.depth_mm !== null) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-xs font-normal text-muted-foreground"
                  onClick={() => muda({ width_mm: null, depth_mm: null })}
                >
                  Usar a da caixa
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Campo
                rotulo="Largura"
                valor={base.width}
                onChange={(width_mm) => muda({ width_mm })}
              />
              <Campo
                rotulo="Profundidade"
                valor={base.depth}
                onChange={(depth_mm) => muda({ depth_mm })}
              />
              <Campo
                rotulo="Margem da borda"
                valor={layout.margin_mm}
                min={0}
                max={200}
                onChange={(margin_mm) => muda({ margin_mm })}
              />
              <Campo
                rotulo="Entre recortes"
                valor={layout.spacing_mm}
                min={0}
                max={200}
                onChange={(spacing_mm) => muda({ spacing_mm })}
              />
            </div>
            {naoCabe && (
              <p className="text-xs text-destructive">
                A base é maior que o espaço dentro da caixa ({mm(base.room.width)} ×{" "}
                {mm(base.room.depth)} mm).
              </p>
            )}
          </section>
        </div>

        <div className="order-1 space-y-2 md:sticky md:top-0 md:order-2 md:self-start">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={layout.auto ? "secondary" : "outline"}
              size="sm"
              className="gap-1.5"
              disabled={total === 0}
              aria-pressed={layout.auto}
              onClick={() => muda({ auto: true })}
            >
              <Sparkles className="size-3.5 text-brand" />
              Organizar no centro
            </Button>
            <span className="text-xs text-muted-foreground">
              {layout.auto
                ? "Arrumando sozinho. Arraste um recorte para posicionar à mão."
                : "Posição livre. As setas do teclado movem 1 mm."}
            </span>
          </div>

          <Desenho
            layout={layout}
            base={base}
            // Espuma é bloco; os outros são uma peça vincada, com abas.
            comAbas={spec.cradle_type != null && spec.cradle_type !== "foam" && !base.round}
            problemas={problemas}
            selecionado={selecionado}
            onSelecionar={setSelecionado}
            onMover={(id, x_mm, y_mm) => mudaRecorte(id, { x_mm, y_mm }, { auto: false })}
          />
        </div>
      </div>

      <div className="flex items-center justify-end gap-2">
        <BaixarDesenho
          busca={() => spec}
          espessura={espessura}
          nome="berco"
          disabled={naoCabe || !canDraw(spec, espessura)}
        />
        <DialogClose asChild>
          <Button type="button">Pronto</Button>
        </DialogClose>
      </div>
    </>
  );
}

/** Uma casa decimal, só quando ela existe. */
const mm = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");

/**
 * Campo de medida que aceita ficar vazio enquanto se digita: só repassa número
 * dentro da faixa, porque uma medida zerada seria recusada pelo servidor.
 */
function Campo({
  rotulo,
  valor,
  onChange,
  min = 1,
  max = 3000,
}: {
  rotulo: string;
  valor: number;
  onChange: (valor: number) => void;
  min?: number;
  max?: number;
}) {
  const id = useId();
  const [rascunho, setRascunho] = useState<string | null>(null);

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {rotulo}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={0.5}
        className="h-8 font-mono text-xs tabular-nums"
        value={rascunho ?? Math.round(valor * 10) / 10}
        onChange={(e) => {
          setRascunho(e.target.value);
          const n = e.target.valueAsNumber;
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => setRascunho(null)}
      />
    </div>
  );
}

function Formato({
  valor,
  onChange,
}: {
  valor: CradleNiche["shape"];
  onChange: (valor: CradleNiche["shape"]) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      value={valor}
      onValueChange={(v) => v && onChange(v as CradleNiche["shape"])}
      className="w-full"
      aria-label="Formato do recorte"
    >
      <ToggleGroupItem value="rect" className="flex-1 gap-1.5 text-xs">
        <Square className="size-3" />
        Retângulo
      </ToggleGroupItem>
      <ToggleGroupItem value="circle" className="flex-1 gap-1.5 text-xs">
        <Circle className="size-3" />
        Círculo
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

const PRODUTO_NOVO = {
  name: "",
  shape: "rect" as CradleNiche["shape"],
  width_mm: 60,
  depth_mm: 100,
  clearance_mm: 5,
};

function NovoRecorte({
  cheio,
  onAdicionar,
}: {
  cheio: boolean;
  onAdicionar: (n: CradleNiche) => void;
}) {
  const [novo, setNovo] = useState(PRODUTO_NOVO);
  const muda = (patch: Partial<typeof PRODUTO_NOVO>) => setNovo({ ...novo, ...patch });

  return (
    <form
      className="space-y-2 rounded-lg border border-dashed p-3"
      onSubmit={(e) => {
        e.preventDefault();
        // O diálogo é filho do formulário da página na árvore do React.
        e.stopPropagation();
        if (cheio) return;

        onAdicionar({
          ...novo,
          name: novo.name.trim(),
          depth_mm: novo.shape === "circle" ? novo.width_mm : novo.depth_mm,
          id: novoId(),
          x_mm: 0,
          y_mm: 0,
        });
        setNovo({ ...novo, name: "" });
      }}
    >
      <h3 className="text-xs font-semibold">Adicionar produto</h3>
      <Input
        className="h-8 text-xs"
        placeholder="Nome (ex.: Mini vinho)"
        aria-label="Nome do produto"
        maxLength={80}
        value={novo.name}
        onChange={(e) => muda({ name: e.target.value })}
      />
      <Formato valor={novo.shape} onChange={(shape) => muda({ shape })} />
      <div className="grid grid-cols-3 gap-2">
        <Campo
          rotulo={novo.shape === "circle" ? "Diâmetro" : "Largura"}
          valor={novo.width_mm}
          onChange={(width_mm) => muda({ width_mm })}
        />
        {novo.shape === "rect" && (
          <Campo
            rotulo="Comprimento"
            valor={novo.depth_mm}
            onChange={(depth_mm) => muda({ depth_mm })}
          />
        )}
        <Campo
          rotulo="Folga total"
          valor={novo.clearance_mm}
          min={0}
          max={200}
          onChange={(clearance_mm) => muda({ clearance_mm })}
        />
      </div>
      <Button type="submit" size="sm" className="w-full gap-1.5" disabled={cheio}>
        <Plus className="size-3.5" />
        {cheio ? `No máximo ${MAX_NICHES} recortes` : "Adicionar ao berço"}
      </Button>
    </form>
  );
}

function LinhaDoRecorte({
  recorte: n,
  base,
  problema,
  aberto,
  onAbrir,
  onMudar,
  onMover,
  onSalvar,
  onRemover,
}: {
  recorte: CradleNiche;
  base: CradleBase;
  problema?: NicheProblem;
  aberto: boolean;
  onAbrir: () => void;
  onMudar: (patch: Partial<CradleNiche>) => void;
  onMover: (patch: Partial<CradleNiche>) => void;
  onSalvar: () => void;
  onRemover: () => void;
}) {
  const { w, d } = cutSize(n);
  const nome = n.name || "Sem nome";

  return (
    <li className={cn("rounded-lg border p-2", aberto && "border-brand/60")}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onAbrir}
          aria-expanded={aberto}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block truncate text-xs font-medium">{nome}</span>
          <span className="block font-mono text-xs tabular-nums text-muted-foreground">
            {n.shape === "circle"
              ? `⌀ ${mm(n.width_mm)} mm`
              : `${mm(n.width_mm)} × ${mm(n.depth_mm)} mm`}
          </span>
        </button>
        {n.shape === "rect" && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground"
            onClick={() => onMudar({ width_mm: n.depth_mm, depth_mm: n.width_mm })}
            aria-label={`Girar ${nome}`}
            title="Girar"
          >
            <RotateCw className="size-3.5" />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground"
          onClick={onSalvar}
          disabled={n.name.trim() === ""}
          aria-label={`Salvar ${nome} na biblioteca`}
          title={n.name.trim() === "" ? "Dê um nome para salvar" : "Salvar na biblioteca"}
        >
          <BookmarkPlus className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-destructive"
          onClick={onRemover}
          aria-label={`Remover ${nome}`}
          title="Remover"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      {problema && (
        <p
          className={cn(
            "mt-1 text-xs",
            problema === "tight" ? "text-amber-600 dark:text-amber-500" : "text-destructive",
          )}
        >
          {AVISO[problema]}
        </p>
      )}

      {aberto && (
        <div className="mt-2 space-y-2 border-t pt-2">
          <Input
            className="h-8 text-xs"
            aria-label="Nome do recorte"
            maxLength={80}
            value={n.name}
            onChange={(e) => onMudar({ name: e.target.value })}
          />
          <Formato
            valor={n.shape}
            onChange={(shape) =>
              onMudar(shape === "circle" ? { shape, depth_mm: n.width_mm } : { shape })
            }
          />
          <div className="grid grid-cols-3 gap-2">
            <Campo
              rotulo={n.shape === "circle" ? "Diâmetro" : "Largura"}
              valor={n.width_mm}
              onChange={(v) =>
                onMudar(n.shape === "circle" ? { width_mm: v, depth_mm: v } : { width_mm: v })
              }
            />
            {n.shape === "rect" && (
              <Campo
                rotulo="Comprimento"
                valor={n.depth_mm}
                onChange={(depth_mm) => onMudar({ depth_mm })}
              />
            )}
            <Campo
              rotulo="Folga total"
              valor={n.clearance_mm}
              min={0}
              max={200}
              onChange={(clearance_mm) => onMudar({ clearance_mm })}
            />
          </div>
          {/* Da borda até o recorte, que é como se mede na bancada. */}
          <div className="grid grid-cols-2 gap-2">
            <Campo
              rotulo="Da esquerda"
              valor={n.x_mm - w / 2 + base.width / 2}
              min={0}
              onChange={(v) => onMover({ x_mm: v + w / 2 - base.width / 2 })}
            />
            <Campo
              rotulo="De trás"
              valor={n.y_mm - d / 2 + base.depth / 2}
              min={0}
              onChange={(v) => onMover({ y_mm: v + d / 2 - base.depth / 2 })}
            />
          </div>
        </div>
      )}
    </li>
  );
}

const SETAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** O berço visto de cima, em milímetros: a frente da caixa é embaixo. */
function Desenho({
  layout,
  base,
  comAbas,
  problemas,
  selecionado,
  onSelecionar,
  onMover,
}: {
  layout: CradleLayout;
  base: CradleBase;
  comAbas: boolean;
  problemas: Record<string, NicheProblem>;
  selecionado: string | null;
  onSelecionar: (id: string) => void;
  onMover: (id: string, x: number, y: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  /*
   * A posição do arrasto fica aqui até soltar. Gravar a cada movimento
   * recalcularia o preço dezenas de vezes por segundo.
   */
  const [arrasto, setArrasto] = useState<{
    id: string;
    dx: number;
    dy: number;
    x: number;
    y: number;
    moveu: boolean;
  } | null>(null);

  const aba = comAbas ? base.height : 0;
  const maior = Math.max(base.width + 2 * aba, base.depth + 2 * aba);
  const letra = maior / 42;
  const w = base.width + 2 * aba + 5 * letra;
  const h = base.depth + 2 * aba + 5 * letra;

  /** Do ponteiro para milímetros a partir do centro da base. */
  const ponto = (e: React.PointerEvent) => {
    const matriz = svg.current?.getScreenCTM()?.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matriz);
    return { x: p.x, y: p.y };
  };

  const traco = "fill-none stroke-muted-foreground/50";

  return (
    <div className="rounded-lg border bg-muted/30 p-2">
      <svg
        ref={svg}
        viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`}
        className="max-h-[58vh] min-h-64 w-full touch-none select-none"
        role="group"
        aria-label="Desenho do berço visto de cima"
      >
        {comAbas &&
          [
            [-base.width / 2, -base.depth / 2 - aba, base.width, aba],
            [-base.width / 2, base.depth / 2, base.width, aba],
            [-base.width / 2 - aba, -base.depth / 2, aba, base.depth],
            [base.width / 2, -base.depth / 2, aba, base.depth],
          ].map(([x, y, largura, altura], i) => (
            <rect
              key={i}
              x={x}
              y={y}
              width={largura}
              height={altura}
              vectorEffect="non-scaling-stroke"
              strokeDasharray="4 3"
              className={traco}
            />
          ))}

        {base.round ? (
          <ellipse
            rx={base.width / 2}
            ry={base.depth / 2}
            vectorEffect="non-scaling-stroke"
            className="fill-background stroke-foreground/60"
          />
        ) : (
          <rect
            x={-base.width / 2}
            y={-base.depth / 2}
            width={base.width}
            height={base.depth}
            vectorEffect="non-scaling-stroke"
            className="fill-background stroke-foreground/60"
          />
        )}

        <text
          y={-base.depth / 2 - aba - letra * 0.8}
          textAnchor="middle"
          fontSize={letra}
          className="fill-muted-foreground"
        >
          {mm(base.width)} mm
        </text>
        <text
          transform={`translate(${-base.width / 2 - aba - letra * 0.8} 0) rotate(-90)`}
          textAnchor="middle"
          fontSize={letra}
          className="fill-muted-foreground"
        >
          {mm(base.depth)} mm
        </text>
        <text
          y={base.depth / 2 + aba + letra * 1.6}
          textAnchor="middle"
          fontSize={letra}
          className="fill-muted-foreground"
        >
          frente da caixa
        </text>

        {layout.niches.length === 0 && (
          <text textAnchor="middle" fontSize={letra * 1.2} className="fill-muted-foreground">
            Adicione o primeiro produto
          </text>
        )}

        {layout.niches.map((n) => {
          const { w: largura, d: altura } = cutSize(n);
          const emMovimento = arrasto?.id === n.id ? arrasto : null;
          const problema = problemas[n.id];

          const forma = cn(
            "cursor-move",
            problema === "outside" || problema === "overlap"
              ? "fill-destructive/20 stroke-destructive"
              : problema === "tight"
                ? "fill-amber-500/20 stroke-amber-600"
                : "fill-brand/15 stroke-brand",
          );
          const pincel = {
            vectorEffect: "non-scaling-stroke" as const,
            strokeWidth: selecionado === n.id ? 2.5 : 1.2,
          };

          return (
            <g
              key={n.id}
              transform={`translate(${emMovimento?.x ?? n.x_mm} ${emMovimento?.y ?? n.y_mm})`}
              tabIndex={0}
              role="button"
              aria-label={`${n.name || "Recorte sem nome"}${problema ? `: ${AVISO[problema]}` : ""}`}
              aria-pressed={selecionado === n.id}
              className="outline-none focus-visible:[&>rect]:stroke-[3] focus-visible:[&>circle]:stroke-[3]"
              onKeyDown={(e) => {
                const seta = SETAS[e.key];
                if (seta) {
                  e.preventDefault();
                  onSelecionar(n.id);
                  onMover(n.id, n.x_mm + seta[0], n.y_mm + seta[1]);
                } else if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelecionar(n.id);
                }
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const p = ponto(e);
                onSelecionar(n.id);
                setArrasto({
                  id: n.id,
                  dx: p.x - n.x_mm,
                  dy: p.y - n.y_mm,
                  x: n.x_mm,
                  y: n.y_mm,
                  moveu: false,
                });
              }}
              onPointerMove={(e) => {
                if (!emMovimento) return;
                const p = ponto(e);
                // Meio milímetro: mais fino que isso ninguém corta.
                const x = Math.round((p.x - emMovimento.dx) * 2) / 2;
                const y = Math.round((p.y - emMovimento.dy) * 2) / 2;
                // Um clique tremido não pode desligar a organização automática.
                const moveu =
                  emMovimento.moveu || Math.hypot(x - n.x_mm, y - n.y_mm) > maior / 200;
                if (moveu) setArrasto({ ...emMovimento, x, y, moveu });
              }}
              onPointerUp={() => {
                if (emMovimento?.moveu) onMover(n.id, emMovimento.x, emMovimento.y);
                setArrasto(null);
              }}
              onPointerCancel={() => setArrasto(null)}
            >
              {n.shape === "circle" ? (
                <circle r={largura / 2} className={forma} {...pincel} />
              ) : (
                <rect
                  x={-largura / 2}
                  y={-altura / 2}
                  width={largura}
                  height={altura}
                  className={forma}
                  {...pincel}
                />
              )}
              <text
                textAnchor="middle"
                fontSize={letra * 0.9}
                className="pointer-events-none fill-foreground"
              >
                {n.name}
              </text>
              <text
                y={letra * 1.1}
                textAnchor="middle"
                fontSize={letra * 0.8}
                className="pointer-events-none fill-muted-foreground"
              >
                {n.shape === "circle" ? `⌀ ${mm(largura)}` : `${mm(largura)} × ${mm(altura)}`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
