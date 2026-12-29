"use client";

import { useShallow } from "zustand/react/shallow";
import { Box, Layers, PackageOpen, Percent, RotateCcw, Timer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { materiaisParaPeca, useQuoteStore } from "@/store/useQuoteStore";
import { CustomPartsEditor } from "@/components/calculator/CustomPartsEditor";
import { FichaPorFolha } from "@/components/calculator/FichaPorFolha";
import { ItensDigitados } from "@/components/calculator/ItensDigitados";
import { ListaDeMateriais } from "@/components/calculator/ListaDeMateriais";
import {
  defaultLidDimensions,
  hasSeparateLid,
  isCollar,
  isNeck,
  measuresBase,
  isCylindrical,
  isFree,
  usesSheetPieces,
} from "@/lib/pricing/engine";
import { collarCeiling, neckHeight } from "@/lib/pricing/collar-box";
import { hasPlate, PLATE_WRAP_MARGIN_MM } from "@/lib/pricing/elevation-plate";
import { foldableMeasures } from "@/lib/pricing/foldable-box";
import { resolveSheetParams } from "@/lib/pricing/lift-off-lid";
import { magnetCover } from "@/lib/pricing/magnet-box";
import { isOval, isRoundSheet } from "@/lib/pricing/round-box";
import type { BoxModel, PricingMode, SheetParams } from "@/lib/pricing/types";

/*
 * Os modelos vêm do SERVIDOR, e não de uma lista aqui.
 *
 * Havia uma escrita à mão neste arquivo com OITO dos catorze do enum: faltava a
 * família rígida inteira — tampa solta, livro, livro com aba e as três caixas
 * ímã. O motor as precificava, o 3D as desenhava, a API as devolvia em
 * `pricing/parameters`, e não havia como escolhê-las na tela.
 *
 * A causa era a cópia. Cada modelo novo exigia lembrar de um arquivo que não
 * tinha por que ser lembrado, e o rótulo vivia em dois lugares. Agora existe um
 * só: `BoxModel::label()`.
 */

/**
 * Formulário de especificação.
 *
 * Hierarquia deliberada: dimensões e material ficam sempre visíveis porque são
 * o que o usuário mexe o tempo todo; desperdício, tempo e modo de precificação
 * ficam num accordion fechado — são ajustes finos que, expostos de saída,
 * transformariam a tela numa planilha e afogariam o que importa.
 */
export function DimensionForm() {
  const { spec, materials, boxModels, updateSpec, selectMaterial, selectBoxModel } = useQuoteStore(
    useShallow((s) => ({
      spec: s.spec,
      materials: s.materials,
      boxModels: s.boxModels,
      updateSpec: s.updateSpec,
      selectMaterial: s.selectMaterial,
      selectBoxModel: s.selectBoxModel,
    })),
  );

  const oval = isOval(spec.box_model, spec.sheet_params);
  const cilindrico = isCylindrical(spec.box_model) && !oval;
  const modeloLivre = isFree(spec.box_model);

  // As medidas do colarinho são as da base (K1, K2 e K3 do documento).
  const medeABase = measuresBase(spec.box_model);

  return (
    <div className="space-y-6">
      {/* ── Dimensões ──────────────────────────────────────────────────── */}
      {!modeloLivre && (
        <section className="space-y-3">
          <header className="flex items-center gap-2">
            <Box className="size-4 text-brand" />
            <h2 className="text-sm font-semibold">
              {medeABase ? "Dimensões da base" : "Dimensões internas"}
            </h2>
            <span className="ml-auto text-xs text-muted-foreground">mm</span>
          </header>

          {isRoundSheet(spec.box_model) && (
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={oval ? "oval" : "round"}
              onValueChange={(v) =>
                v &&
                updateSpec({
                  sheet_params: { ...spec.sheet_params, round_shape: v as "round" | "oval" },
                  // Os dois diâmetros partem iguais; na oval cada um segue o seu.
                  depth_mm: spec.width_mm,
                  lid_depth_mm: spec.lid_width_mm,
                })
              }
              className="w-full"
              aria-label="Formato"
            >
              <ToggleGroupItem value="round" className="flex-1 text-xs">
                Redonda
              </ToggleGroupItem>
              <ToggleGroupItem value="oval" className="flex-1 text-xs">
                Oval
              </ToggleGroupItem>
            </ToggleGroup>
          )}

          {/*
            Um cilindro não tem largura e profundidade independentes: tem
            diâmetro. Mostrar três campos pediria ao usuário um dado que não
            existe — e que o motor ignoraria em silêncio.
          */}
          <div
            className={
              cilindrico ? "grid grid-cols-2 gap-3" : "grid grid-cols-3 gap-3"
            }
          >
            <DimensionInput
              id="width"
              label={oval ? "Diâmetro maior" : cilindrico ? "Diâmetro" : "Largura"}
              value={spec.width_mm}
              onChange={(width_mm) =>
                updateSpec(
                  // Profundidade acompanha o diâmetro: para um cilindro, ambas
                  // SÃO a mesma medida (é a caixa envolvente da peça).
                  cilindrico ? { width_mm, depth_mm: width_mm } : { width_mm },
                )
              }
            />
            <DimensionInput
              id="height"
              label="Altura"
              value={spec.height_mm}
              onChange={(height_mm) => updateSpec({ height_mm })}
            />
            {!cilindrico && (
              <DimensionInput
                id="depth"
                label={oval ? "Diâmetro menor" : "Profundidade"}
                value={spec.depth_mm}
                onChange={(depth_mm) => updateSpec({ depth_mm })}
              />
            )}
          </div>
        </section>
      )}

      {/* ── Material e modelo ──────────────────────────────────────────── */}
      <section className="space-y-3">
        <header className="flex items-center gap-2">
          <Layers className="size-4 text-brand" />
          <h2 className="text-sm font-semibold">Material e modelo</h2>
        </header>

        <div className="space-y-2">
          <Label htmlFor="material">
            {modeloLivre ? "Matéria-prima de referência" : "Matéria-prima"}
          </Label>
          <Select
            value={spec.material_id?.toString() ?? ""}
            onValueChange={(value) => selectMaterial(Number(value))}
          >
            {/* w-full: o gatilho do shadcn nasce `w-fit` e cresce com o texto.
                Num campo de largura livre isso só deixava a caixa desalinhada;
                dentro de uma grade, passava por cima do campo ao lado. */}
            <SelectTrigger id="material" className="w-full">
              <SelectValue placeholder="Selecione o material" />
            </SelectTrigger>
            <SelectContent>
              {/*
                Só material medido em ÁREA.

                A estrutura é cortada em milímetros, e ímã não se corta: o motor
                recusa convertê-lo para R$/m² e devolve 422. A lista vinha
                inteira, então bastava a empresa cadastrar uma ferragem para o
                seletor oferecer a peça que derruba o cálculo — e ela aparecia
                em primeiro se o nome viesse antes no alfabeto, porque a API
                ordena por nome e a calculadora abre no primeiro item.

                Ferragem e berço entram pela lista de materiais, logo abaixo.
              */}
              {materiaisParaPeca(materials, "structure").map((material) => (
                <SelectItem key={material.id} value={material.id.toString()}>
                  <span className="flex items-center gap-2">
                    {/* Mesma cor aplicada ao modelo 3D: cria o vínculo visual
                        entre o que foi escolhido e o que está renderizado. */}
                    <span
                      className="size-3 shrink-0 rounded-sm border"
                      style={{ backgroundColor: material.color_hex }}
                      aria-hidden
                    />
                    {material.name}
                    <span className="text-xs text-muted-foreground">
                      · {material.type_label}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* No modelo livre o custo vem do material DE CADA PEÇA. Este campo
              continua sendo gravado no orçamento, e dizer o que ele faz aqui
              evita que alguém o troque esperando ver o preço mudar. */}
          {modeloLivre && (
            <p className="text-xs text-muted-foreground">
              No modelo livre o preço sai do material de cada peça. Este fica
              registrado no orçamento como a matéria-prima principal do projeto.
            </p>
          )}
        </div>

        {/*
          `min-w-0` nas duas células: item de grid se recusa a encolher abaixo
          do próprio conteúdo, e "Modelo livre (peças medidas)" é largo o
          bastante para empurrar a quantidade para debaixo de si.
        */}
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-2">
            <Label htmlFor="box-model">Modelo</Label>
            <Select
              value={spec.box_model}
              onValueChange={(value) => selectBoxModel(value as BoxModel)}
            >
              <SelectTrigger id="box-model" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {boxModels.map((model) => (
                  <SelectItem key={model.value} value={model.value}>
                    {model.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-0 space-y-2">
            <Label htmlFor="quantity">Quantidade</Label>
            <Input
              id="quantity"
              type="number"
              inputMode="numeric"
              min={1}
              value={spec.quantity}
              onChange={(e) => updateSpec({ quantity: Math.max(1, Number(e.target.value) || 1) })}
            />
          </div>
        </div>
      </section>

      {/*
        As peças vêm DEPOIS do material, e não antes.

        No modelo livre o preço de cada peça sai do material dela, e a
        matéria-prima de referência é escolhida na seção acima — medir primeiro
        e escolher o papelão depois inverte a ordem em que a decisão acontece.
        Também põe o seletor de MODELO perto do topo, que é por onde se entra e
        por onde se sai do modelo livre.
      */}
      {modeloLivre && <CustomPartsEditor />}

      {/* ── Tampa: bandeja e tubo têm peça separada ─────────────────────── */}
      {hasSeparateLid(spec.box_model) && <LidFields />}
      {isCollar(spec.box_model) && <ColarinhoPorFolha />}
      {spec.box_model === "rigid_magnet" && <TampaDoIma />}
      {spec.box_model === "rigid_book" && <TampaDoLivro />}
      {spec.box_model === "rigid_foldable" && <MedidasDaDobravel />}
      {usesSheetPieces(spec.box_model) && <PlacaDeElevacao />}

      <Separator />

      {/* ── Margem de lucro (sempre visível: é a alavanca principal) ────── */}
      <section className="space-y-3">
        <header className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Percent className="size-4 text-brand" />
            <h2 className="text-sm font-semibold">Lucro desejado</h2>
          </span>
          <span className="font-mono text-sm font-semibold tabular-nums">
            {spec.profit_margin_percent}%
          </span>
        </header>

        <Slider
          value={[spec.profit_margin_percent]}
          onValueChange={([profit_margin_percent]) => updateSpec({ profit_margin_percent })}
          min={0}
          // Teto de 99% no modo "margin": a fórmula é custo ÷ (1 − m) e em
          // 100% o preço tenderia ao infinito.
          max={spec.pricing_mode === "margin" ? 99 : 300}
          step={1}
          aria-label="Percentual de lucro"
        />

        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={spec.pricing_mode}
          onValueChange={(value) =>
            value && updateSpec({ pricing_mode: value as PricingMode })
          }
          className="w-full"
        >
          <ToggleGroupItem value="markup" className="flex-1 text-xs">
            Sobre o custo
          </ToggleGroupItem>
          <ToggleGroupItem value="margin" className="flex-1 text-xs">
            Sobre a venda
          </ToggleGroupItem>
        </ToggleGroup>

        <p className="text-xs text-muted-foreground">
          {spec.pricing_mode === "markup"
            ? "Acrescenta a porcentagem sobre o custo. A margem real sobre a venda fica menor."
            : "Garante essa margem líquida sobre o preço final de venda."}
        </p>
      </section>

      {/* ── A lista de materiais ───────────────────────────────────────────
          Depois da matéria-prima, que é a estrutura, e antes dos ajustes de
          produção: a ordem em que a caixa é pensada — do que ela é feita antes
          de quanto tempo leva para montar. */}
      <ListaDeMateriais />

      {/* Depois dos materiais: é aqui que se vê quanto cada peça gasta deles. */}
      {usesSheetPieces(spec.box_model) && <FichaPorFolha />}

      <ItensDigitados />

      {/* ── Ajustes avançados ──────────────────────────────────────────── */}
      <Accordion type="single" collapsible>
        <AccordionItem value="advanced" className="border-b-0">
          <AccordionTrigger className="py-2 text-sm">
            <span className="flex items-center gap-2">
              <Timer className="size-4 text-brand" />
              Ajustes de produção
            </span>
          </AccordionTrigger>

          <AccordionContent className="space-y-4 pt-2">
            {modeloLivre ? (
              /*
               * Duas coisas mudam de lugar no modelo livre.
               *
               * A perda sai: ela é do MATERIAL de cada peça, e um percentual
               * único aqui não tem onde ser aplicado — o motor o ignora. Deixar
               * o controle na tela seria oferecer uma alavanca desligada.
               *
               * As medidas externas entram: continuam sendo gravadas no
               * orçamento e a API as exige, então escondê-las mandaria ao
               * servidor um número que ninguém viu. Aqui elas aparecem pelo que
               * são — referência, não base de cálculo.
               */
              <div className="space-y-3">
                <div>
                  <Label className="text-sm">Medidas externas de referência</Label>
                  <p className="text-xs text-muted-foreground">
                    Não entram no preço: quem o define são as peças. Servem para
                    identificar a caixa na proposta e na ficha de produção.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <DimensionInput
                    id="width"
                    label="Largura"
                    value={spec.width_mm}
                    onChange={(width_mm) => updateSpec({ width_mm })}
                  />
                  <DimensionInput
                    id="height"
                    label="Altura"
                    value={spec.height_mm}
                    onChange={(height_mm) => updateSpec({ height_mm })}
                  />
                  <DimensionInput
                    id="depth"
                    label="Profundidade"
                    value={spec.depth_mm}
                    onChange={(depth_mm) => updateSpec({ depth_mm })}
                  />
                </div>

                <p className="text-xs text-muted-foreground">
                  A perda de cada peça vem do material dela — papelão, kraft e
                  tecido desperdiçam percentuais diferentes, e cada linha aplica
                  o seu.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="waste">Desperdício / perda</Label>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {spec.waste_percent}%
                  </span>
                </div>
                <Slider
                  id="waste"
                  value={[spec.waste_percent]}
                  onValueChange={([waste_percent]) => updateSpec({ waste_percent })}
                  min={0}
                  max={50}
                  step={0.5}
                />
                <p className="text-xs text-muted-foreground">
                  {usesSheetPieces(spec.box_model)
                    ? "Só vale para material sem medida de folha. Com a folha cadastrada, a sobra já entra no custo de cada peça."
                    : "Aparas, refile e perdas de acerto de máquina."}
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="minutes">Tempo de produção por unidade (min)</Label>
              <Input
                id="minutes"
                type="number"
                inputMode="decimal"
                min={0}
                step={0.1}
                value={spec.production_minutes_per_unit}
                onChange={(e) =>
                  updateSpec({
                    production_minutes_per_unit: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
              <p className="text-xs text-muted-foreground">
                Base do cálculo de mão de obra, hora-máquina e energia.
              </p>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}

/**
 * O colarinho da caixa cobrada por folha: tipo, altura, redução e medidas.
 *
 * Mexer na redução solta o comprimento e a largura digitados: as três respondem
 * à mesma pergunta, e vale a última resposta.
 */
function ColarinhoPorFolha() {
  const { spec, material, updateSpec } = useQuoteStore(
    useShallow((s) => ({
      spec: s.spec,
      material: s.materials.find((m) => m.id === s.spec.material_id) ?? null,
      updateSpec: s.updateSpec,
    })),
  );

  const params = spec.sheet_params;
  const p = resolveSheetParams(params);
  const muda = (patch: SheetParams) => updateSpec({ sheet_params: { ...params, ...patch } });

  // No pescoço se escolhe a faixa à mostra; o colarinho vai sempre até o teto.
  const comPescoco = isNeck(spec.box_model);
  const pescoco = neckHeight(
    spec.height_mm,
    spec.lid_height_mm ?? spec.height_mm,
    spec.neck_height_mm,
  );
  // Na redonda o colarinho é uma tira: papelão ou acetato, sem fundo.
  const redonda = isRoundSheet(spec.box_model);
  const acetato = p.collar_type === "acetate";

  const manual = (comPescoco ? spec.neck_height_mm : spec.collar_height_mm) != null;

  const arredonda = (v: number) => Math.round(v * 10) / 10;
  const teto = collarCeiling(
    spec.height_mm,
    spec.lid_height_mm ?? spec.height_mm,
    material?.thickness_mm ?? 0,
  );

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-3">
      <header className="flex items-center gap-2">
        <Layers className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">{comPescoco ? "Pescoço" : "Colarinho"}</h2>

        {manual && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 gap-1 px-2 text-xs font-normal text-muted-foreground"
            onClick={() =>
              updateSpec(comPescoco ? { neck_height_mm: null } : { collar_height_mm: null })
            }
          >
            <RotateCcw className="size-3" />
            Altura automática
          </Button>
        )}
      </header>

      <div className="space-y-1.5">
        <Label htmlFor="collar-type" className="text-xs text-muted-foreground">
          Tipo
        </Label>
        <Select
          value={redonda && !acetato ? "board" : p.collar_type}
          onValueChange={(v) => muda({ collar_type: v as SheetParams["collar_type"] })}
        >
          <SelectTrigger id="collar-type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="board">{redonda ? "Papelão" : "Base comum (com fundo)"}</SelectItem>
            {!redonda && <SelectItem value="sides">Laterais (sem fundo)</SelectItem>}
            <SelectItem value="acetate">Acetato</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {comPescoco ? (
          <DimensionInput
            id="neck-height"
            label="Faixa à mostra"
            value={arredonda(pescoco)}
            onChange={(neck_height_mm) => updateSpec({ neck_height_mm })}
            min={1}
          />
        ) : (
          <DimensionInput
            id="collar-height"
            label="Altura"
            value={arredonda(spec.collar_height_mm ?? teto)}
            onChange={(collar_height_mm) => updateSpec({ collar_height_mm })}
            min={1}
          />
        )}
        {redonda && !acetato && (
          <DimensionInput
            id="collar-thickness"
            label="Espessura"
            value={p.round_collar_thickness_mm}
            onChange={(v) => muda({ round_collar_thickness_mm: Math.min(v, 10) })}
            min={0}
          />
        )}
        {!redonda && (
          <>
            <DimensionInput
              id="collar-reduction"
              label="Redução"
              value={p.collar_reduction_mm}
              onChange={(collar_reduction_mm) =>
                muda({ collar_reduction_mm, collar_length_mm: null, collar_width_mm: null })
              }
              min={0}
            />
            <DimensionInput
              id="collar-length"
              label="Largura"
              value={arredonda(params?.collar_length_mm ?? spec.width_mm - p.collar_reduction_mm)}
              onChange={(v) => muda({ collar_length_mm: v || null })}
              min={1}
            />
            <DimensionInput
              id="collar-width"
              label="Profundidade"
              value={arredonda(params?.collar_width_mm ?? spec.depth_mm - p.collar_reduction_mm)}
              onChange={(v) => muda({ collar_width_mm: v || null })}
              min={1}
            />
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        {comPescoco
          ? `A faixa aparece entre a tampa e a base com a caixa fechada. Para isso o colarinho fica com ${arredonda(teto + pescoco)} mm de altura.`
          : redonda
          ? "O colarinho precisa passar da borda da base e caber até o teto da tampa."
          : "A redução é quanto o colarinho é menor que a caixa. Ele precisa passar da borda da base e caber até o teto da tampa."}
      </p>
    </section>
  );
}

/** A capa da caixa ímã: em quantas partes, os fechos e a lombada. */
function TampaDoIma() {
  const { spec, updateSpec } = useQuoteStore(
    useShallow((s) => ({ spec: s.spec, updateSpec: s.updateSpec })),
  );

  const params = spec.sheet_params;
  const p = resolveSheetParams(params);
  const muda = (patch: SheetParams) => updateSpec({ sheet_params: { ...params, ...patch } });

  // As medidas automáticas, sem as digitadas: a lombada digitada pode ser
  // recusada, e o campo precisa continuar na tela para ser corrigido.
  const auto = magnetCover(spec.width_mm, spec.height_mm, spec.depth_mm, { cover_parts: 5 });

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-3">
      <header className="flex items-center gap-2">
        <PackageOpen className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Tampa</h2>
      </header>

      <div className="space-y-1.5">
        <Label htmlFor="cover-parts" className="text-xs text-muted-foreground">
          Modelo da tampa
        </Label>
        <Select
          value={String(p.cover_parts)}
          onValueChange={(v) => muda({ cover_parts: Number(v) as SheetParams["cover_parts"] })}
        >
          <SelectTrigger id="cover-parts" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="3">3 partes: sem tampa inferior</SelectItem>
            <SelectItem value="4">4 partes: com tampa inferior</SelectItem>
            <SelectItem value="5">5 partes: com fecho inferior</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <DimensionInput
          id="cover-closure"
          label="Fecho superior"
          value={params?.cover_closure_mm ?? auto.closure}
          onChange={(v) => muda({ cover_closure_mm: v || null })}
          min={1}
        />
        {p.cover_parts === 5 && (
          <DimensionInput
            id="cover-front"
            label="Fecho inferior"
            value={params?.cover_front_mm ?? auto.front}
            onChange={(v) => muda({ cover_front_mm: v || null })}
            min={1}
          />
        )}
        <DimensionInput
          id="cover-spine"
          label="Lombada"
          value={params?.cover_spine_mm ?? auto.spine}
          onChange={(v) => muda({ cover_spine_mm: v || null })}
          min={1}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        A lombada acompanha a altura da caixa e não pode passar dela.
      </p>
    </section>
  );
}

/** A capa da caixa livro: com ou sem tampa inferior, e a lombada. */
function TampaDoLivro() {
  const { spec, updateSpec } = useQuoteStore(
    useShallow((s) => ({ spec: s.spec, updateSpec: s.updateSpec })),
  );

  const params = spec.sheet_params;
  const p = resolveSheetParams(params);
  const muda = (patch: SheetParams) => updateSpec({ sheet_params: { ...params, ...patch } });

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-3">
      <header className="flex items-center gap-2">
        <PackageOpen className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Tampa</h2>
      </header>

      <div className="space-y-1.5">
        <Label htmlFor="book-parts" className="text-xs text-muted-foreground">
          Modelo da tampa
        </Label>
        <Select
          value={String(p.book_parts)}
          onValueChange={(v) => muda({ book_parts: v === "2" ? 2 : 3 })}
        >
          <SelectTrigger id="book-parts" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="2">2 partes: tampa superior e lombada</SelectItem>
            <SelectItem value="3">3 partes: com tampa inferior</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <DimensionInput
        id="book-spine"
        label="Lombada"
        value={params?.cover_spine_mm ?? spec.height_mm}
        onChange={(v) => muda({ cover_spine_mm: v || null })}
        min={1}
      />

      <p className="text-xs text-muted-foreground">
        A lombada acompanha a altura da caixa e não pode passar dela.
      </p>
    </section>
  );
}

/** Quanto a placa nasce menor que a caixa, para entrar nela. */
const REDUCAO_DA_PLACA_MM = 5;

/** A placa que levanta o produto dentro da caixa. Opcional em todo modelo por folha. */
function PlacaDeElevacao() {
  const { spec, updateSpec } = useQuoteStore(
    useShallow((s) => ({ spec: s.spec, updateSpec: s.updateSpec })),
  );

  const params = spec.sheet_params;
  const muda = (patch: SheetParams) => updateSpec({ sheet_params: { ...params, ...patch } });

  // Medida apagada no meio da digitação vale zero: a seção não pode sumir.
  const aberta = hasPlate(params) || params?.plate_length_mm != null || params?.plate_reduction_mm != null;

  if (!aberta) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => muda({ plate_reduction_mm: REDUCAO_DA_PLACA_MM })}
      >
        Adicionar placa de elevação
      </Button>
    );
  }

  const porReducao = params?.plate_reduction_mm != null;

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-3">
      <header className="flex items-center gap-2">
        <Layers className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Placa de elevação</h2>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-6 px-2 text-xs font-normal text-muted-foreground"
          onClick={() =>
            muda({
              plate_length_mm: null,
              plate_width_mm: null,
              plate_reduction_mm: null,
              plate_wrap_margin_mm: null,
            })
          }
        >
          Remover
        </Button>
      </header>

      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        value={porReducao ? "reducao" : "medida"}
        onValueChange={(v) => {
          if (v === "reducao") {
            muda({
              plate_reduction_mm: REDUCAO_DA_PLACA_MM,
              plate_length_mm: null,
              plate_width_mm: null,
            });
          } else if (v === "medida") {
            const menos = params?.plate_reduction_mm ?? 0;
            muda({
              plate_reduction_mm: null,
              plate_length_mm: Math.max(spec.width_mm - menos, 1),
              plate_width_mm: Math.max(spec.depth_mm - menos, 1),
            });
          }
        }}
        className="w-full"
        aria-label="Como medir a placa"
      >
        <ToggleGroupItem value="reducao" className="flex-1 text-xs">
          Menor que a caixa
        </ToggleGroupItem>
        <ToggleGroupItem value="medida" className="flex-1 text-xs">
          Medida própria
        </ToggleGroupItem>
      </ToggleGroup>

      <div className="grid grid-cols-3 gap-3">
        {porReducao ? (
          <DimensionInput
            id="plate-reduction"
            label="A menos"
            value={params?.plate_reduction_mm ?? 0}
            onChange={(plate_reduction_mm) => muda({ plate_reduction_mm })}
            min={1}
          />
        ) : (
          <>
            <DimensionInput
              id="plate-length"
              label="Largura"
              value={params?.plate_length_mm ?? 0}
              onChange={(plate_length_mm) => muda({ plate_length_mm })}
              min={1}
            />
            <DimensionInput
              id="plate-width"
              label="Profundidade"
              value={params?.plate_width_mm ?? 0}
              onChange={(plate_width_mm) => muda({ plate_width_mm })}
              min={1}
            />
          </>
        )}
        <DimensionInput
          id="plate-margin"
          label="Virada"
          value={params?.plate_wrap_margin_mm ?? PLATE_WRAP_MARGIN_MM}
          onChange={(plate_wrap_margin_mm) => muda({ plate_wrap_margin_mm })}
          min={0}
        />
      </div>

      {!hasPlate(params) && (
        <p className="text-xs text-destructive">Sem medida, a placa não entra no preço.</p>
      )}
    </section>
  );
}

/** Os fechos da capa e a aba da lateral, na caixa dobrável. */
function MedidasDaDobravel() {
  const { spec, updateSpec } = useQuoteStore(
    useShallow((s) => ({ spec: s.spec, updateSpec: s.updateSpec })),
  );

  const params = spec.sheet_params;
  const muda = (patch: SheetParams) => updateSpec({ sheet_params: { ...params, ...patch } });
  const m = foldableMeasures(spec.height_mm, spec.depth_mm, params);

  const manual =
    params?.fold_closure_mm != null || params?.fold_front_mm != null || params?.fold_flap_mm != null;

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-3">
      <header className="flex items-center gap-2">
        <PackageOpen className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Fechos e abas</h2>

        {manual && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 gap-1 px-2 text-xs font-normal text-muted-foreground"
            onClick={() => muda({ fold_closure_mm: null, fold_front_mm: null, fold_flap_mm: null })}
          >
            <RotateCcw className="size-3" />
            Automático
          </Button>
        )}
      </header>

      <div className="grid grid-cols-3 gap-3">
        <DimensionInput
          id="fold-closure"
          label="Fecho superior"
          value={m.closure}
          onChange={(v) => muda({ fold_closure_mm: v || null })}
          min={1}
        />
        <DimensionInput
          id="fold-front"
          label="Fecho inferior"
          value={m.front}
          onChange={(fold_front_mm) => muda({ fold_front_mm })}
          min={0}
        />
        <DimensionInput
          id="fold-flap"
          label="Aba da lateral"
          value={m.flap}
          onChange={(v) => muda({ fold_flap_mm: v || null })}
          min={1}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Os dois fechos juntos cobrem a frente. A aba automática é um terço da profundidade,
        arredondado para baixo no centímetro.
      </p>
    </section>
  );
}

/**
 * Medidas da tampa.
 *
 * Os campos nascem preenchidos com a sugestão calculada a partir da base e
 * ficam em modo AUTOMÁTICO: mexer na caixa move a tampa junto. Digitar em um
 * campo o fixa — e só ele; dá para travar a altura da tampa e deixar largura
 * e profundidade acompanhando a base.
 *
 * Esse é o ponto do desenho: o valor sugerido é um bom palpite, não uma
 * imposição, e o usuário não precisa recalcular nada para começar.
 */
function LidFields() {
  const { spec, material, updateSpec } = useQuoteStore(
    useShallow((s) => ({
      spec: s.spec,
      material: s.materials.find((m) => m.id === s.spec.material_id) ?? null,
      updateSpec: s.updateSpec,
    })),
  );

  // Mesma função usada pelo motor de preço e pelo 3D — sem constante repetida.
  const sugerida = defaultLidDimensions(
    spec.box_model,
    spec.width_mm,
    spec.height_mm,
    spec.depth_mm,
    material?.thickness_mm ?? 0,
    spec.sheet_params,
  );

  if (!sugerida) return null;

  const oval = isOval(spec.box_model, spec.sheet_params);
  const cilindrico = isCylindrical(spec.box_model) && !oval;

  // Com colarinho a tampa tem a seção da base: só a altura se escolhe.
  const soAltura = measuresBase(spec.box_model);

  const manual =
    (!soAltura && (spec.lid_width_mm !== null || spec.lid_depth_mm !== null)) ||
    spec.lid_height_mm !== null;

  const arredonda = (v: number) => Math.round(v * 10) / 10;

  return (
    <section className="space-y-3 rounded-lg border border-dashed p-3">
      <header className="flex items-center gap-2">
        <PackageOpen className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Tampa</h2>

        {manual ? (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-6 gap-1 px-2 text-xs font-normal text-muted-foreground"
            onClick={() =>
              updateSpec({
                lid_width_mm: null,
                lid_depth_mm: null,
                lid_height_mm: null,
              })
            }
          >
            <RotateCcw className="size-3" />
            Automático
          </Button>
        ) : (
          <span className="ml-auto text-xs text-muted-foreground">
            automático · acompanha a caixa
          </span>
        )}
      </header>

      <div
        className={cilindrico ? "grid grid-cols-2 gap-3" : "grid grid-cols-3 gap-3"}
      >
        {!soAltura && (
          <DimensionInput
            id="lid-width"
            label={oval ? "Diâmetro maior" : cilindrico ? "Diâmetro" : "Largura"}
            value={arredonda(spec.lid_width_mm ?? sugerida.widthMm)}
            onChange={(lid_width_mm) =>
              // Tampa de cilindro é circular: os dois eixos andam juntos, senão
              // ela sairia oval e não encaixaria no corpo redondo.
              updateSpec(
                cilindrico
                  ? { lid_width_mm, lid_depth_mm: lid_width_mm }
                  : { lid_width_mm },
              )
            }
            min={spec.width_mm}
          />
        )}
        {!cilindrico && !soAltura && (
          <DimensionInput
            id="lid-depth"
            label={oval ? "Diâmetro menor" : "Profundidade"}
            value={arredonda(spec.lid_depth_mm ?? sugerida.depthMm)}
            onChange={(lid_depth_mm) => updateSpec({ lid_depth_mm })}
            min={spec.depth_mm}
          />
        )}
        <DimensionInput
          id="lid-height"
          label="Altura"
          value={arredonda(spec.lid_height_mm ?? sugerida.heightMm)}
          onChange={(lid_height_mm) => updateSpec({ lid_height_mm })}
          min={1}
        />
      </div>

      <p className="text-xs text-muted-foreground">
        {soAltura
          ? cilindrico || oval
            ? "A tampa tem o mesmo diâmetro da base."
            : "A tampa tem a mesma largura e profundidade da base."
          : cilindrico || oval
          ? "A tampa encaixa por fora: o diâmetro não pode ser menor que o da caixa."
          : "A tampa encaixa por fora: largura e profundidade não podem ser menores que as da caixa."}
      </p>
    </section>
  );
}

/**
 * Input de dimensão.
 *
 * `value || ""` em vez de `value`: sem isso, apagar o campo mostraria "0" e o
 * usuário teria de selecionar e sobrescrever. O store recebe 0 e o motor trata
 * — a UI apenas não obriga ninguém a lutar contra um zero teimoso.
 */
function DimensionInput({
  id,
  label,
  value,
  onChange,
  min = 10,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={3200}
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="font-mono tabular-nums"
      />
    </div>
  );
}
