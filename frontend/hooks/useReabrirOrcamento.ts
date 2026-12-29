"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { api, type QuoteListItem } from "@/lib/api";
import { mensagemDeErro } from "@/hooks/useApi";
import type {
  BoxModel,
  ComponentInput,
  CradleType,
  CustomPartInput,
  Material,
  PricingBreakdown,
  PricingMode,
  QuoteSpecification,
  SheetParams,
} from "@/lib/pricing/types";
import { collarCeiling } from "@/lib/pricing/collar-box";
import { bookLayout, collarLayout, isNeck, measuresBase } from "@/lib/pricing/engine";
import { isRoundSheet } from "@/lib/pricing/round-box";
import { useQuoteStore } from "@/store/useQuoteStore";

/** O orçamento sendo reaberto, e em que modo. */
export interface Reabertura {
  id: number;
  referencia: string;
  /** `editar` grava por cima; `duplicar` cria um orçamento novo. */
  modo: "duplicar" | "editar";
}

/**
 * Devolve as peças do modelo livre com custo e perda resolvidos.
 *
 * Os dois números descem do MATERIAL, como no servidor — o orçamento guarda a
 * medida da peça, não quanto custa o metro quadrado dela.
 *
 * Peça cujo material saiu do cadastro é DESCARTADA, e não recriada com custo
 * zero: zero é um custo, e um custo de zero precifica a peça como se o papelão
 * fosse de graça. Um orçamento com uma peça a menos é visível; um com uma peça
 * grátis não é.
 */
function reconstruirPecas(
  gravadas: NonNullable<QuoteListItem["custom_parts"]>,
  materiais: Material[],
): CustomPartInput[] {
  return gravadas.flatMap((p) => {
    const material = materiais.find((m) => m.id === p.material_id);

    if (!material || material.cost_per_m2 === null) return [];

    return [{
      // Identidade só do cliente: sem chave estável, remover a peça #2 de uma
      // lista de quatro faria o cursor pular de linha no meio da digitação.
      id: crypto.randomUUID(),
      material_id: p.material_id,
      name: p.name,
      role: p.role as CustomPartInput["role"],
      cost_per_m2: material.cost_per_m2,
      waste_percent: material.default_waste_percent,
      width_mm: p.width_mm,
      length_mm: p.length_mm,
      quantity: p.quantity,
    }];
  });
}

/**
 * As escolhas da ficha por folha, sem os materiais que saíram do cadastro.
 *
 * A peça volta ao material padrão da caixa: mandar o id morto faria o servidor
 * recusar o orçamento inteiro. O null, peça tirada de propósito, é preservado.
 */
function reconstruirFicha(
  gravada: SheetParams | null | undefined,
  materiais: Material[],
): SheetParams | null {
  if (!gravada) return null;

  const vivos = Object.entries(gravada.materials ?? {}).filter(
    ([, id]) => id === null || materiais.some((m) => m.id === id),
  );

  return { ...gravada, materials: Object.fromEntries(vivos) };
}

/**
 * Um orçamento de colarinho ou de pescoço anterior à cobrança por folha guardava o vão dentro
 * do colarinho; a calculadora hoje mede a base. Traduz para a MESMA caixa, pela
 * geometria com que ela foi vendida. Null quando não há o que traduzir.
 */
function converterColarinhoAntigo(q: QuoteListItem): Partial<QuoteSpecification> | null {
  const s = q.specification;
  const foto = q.snapshot as
    | { breakdown?: Partial<PricingBreakdown>; material?: { thickness_mm?: number | null } }
    | null
    | undefined;
  const b = foto?.breakdown;

  const modelo = s.box_model as BoxModel;

  if (!measuresBase(modelo) || !b || (b.sheet_lines ?? []).length > 0) return null;
  if (b.lid_width_mm == null || b.lid_depth_mm == null || b.lid_height_mm == null) return null;

  const l = collarLayout(
    modelo,
    s.width_mm,
    s.height_mm,
    s.depth_mm,
    Number(foto?.material?.thickness_mm ?? 0),
    { widthMm: b.lid_width_mm, depthMm: b.lid_depth_mm, heightMm: b.lid_height_mm },
    { collar_height_mm: s.collar_height_mm, neck_height_mm: s.neck_height_mm },
  );

  // Duas casas, que é o que o banco guarda. As três medidas da caixa são
  // inteiras lá; arredondá-las aqui deixa o preço da tela igual ao gravado.
  const mm = (v: number) => Math.round(v * 100) / 100;
  const altura = Math.round(l.baseH);
  const teto = collarCeiling(altura, b.lid_height_mm, Number(foto?.material?.thickness_mm ?? 0));

  return {
    width_mm: Math.round(l.baseW),
    depth_mm: Math.round(l.baseD),
    height_mm: altura,
    lid_width_mm: null,
    lid_depth_mm: null,
    lid_height_mm: mm(b.lid_height_mm),
    // O automático continua automático: os dois vão até o teto da tampa.
    collar_height_mm: s.collar_height_mm == null ? null : mm(Math.min(l.collarH, teto)),
    // O pescoço sugerido mudou de conta: fica o que foi vendido.
    neck_height_mm: isNeck(modelo) ? mm(l.neckH) : null,
    // Na redonda o diâmetro do colarinho sai da espessura dele, e não se digita.
    sheet_params: isRoundSheet(modelo)
      ? null
      : { collar_length_mm: mm(l.collarW), collar_width_mm: mm(l.collarD) },
  };
}

/**
 * O fecho da caixa ímã anterior à cobrança por folha cobria a frente inteira;
 * hoje ele é digitado, e o automático é menor. Mantém a caixa que foi vendida.
 * Null quando não há o que traduzir.
 */
function converterImaAntigo(q: QuoteListItem): Partial<QuoteSpecification> | null {
  const s = q.specification;
  const foto = q.snapshot as
    | { breakdown?: Partial<PricingBreakdown>; material?: { thickness_mm?: number | null } }
    | null
    | undefined;

  if (s.box_model !== "rigid_magnet" || !foto?.breakdown) return null;
  if ((foto.breakdown.sheet_lines ?? []).length > 0) return null;

  const l = bookLayout(
    "rigid_magnet",
    s.width_mm,
    s.height_mm,
    s.depth_mm,
    Number(foto.material?.thickness_mm ?? 0),
  );

  return { sheet_params: { cover_parts: 4, cover_closure_mm: Math.round(l.magnetFlap * 100) / 100 } };
}

/**
 * Carrega um orçamento gravado na calculadora.
 *
 * A calculadora aceita `?duplicar=12` e `?editar=12`. A URL é o transporte
 * porque o destino é outra página: passar por store global obrigaria a
 * calculadora a saber que existe uma tela de orçamento, e um recarregamento
 * perderia o estado sem deixar rastro de por quê.
 *
 * Duplicar vale para qualquer estado; editar, só rascunho — quem garante isso é
 * o servidor, que recusa com 422. A tela do orçamento só oferece o botão onde
 * ele funciona, mas a URL é digitável e a guarda de verdade tem que estar lá.
 */
export function useReabrirOrcamento(pronto: boolean): Reabertura | null {
  const parametros = useSearchParams();
  const carregarDe = useQuoteStore((s) => s.carregarDe);
  const materiais = useQuoteStore((s) => s.materials);

  const [reabertura, setReabertura] = useState<Reabertura | null>(null);

  const duplicar = parametros.get("duplicar");
  const editar = parametros.get("editar");
  const id = Number(editar ?? duplicar);

  /*
   * Carregado uma vez por id.
   *
   * Sem a trava, o efeito reagiria a `carregarDe` e a qualquer nova renderização
   * e sobrescreveria o que a pessoa acabou de digitar — o orçamento reabriria
   * sozinho no meio da edição.
   */
  const carregado = useRef<number | null>(null);

  useEffect(() => {
    // Espera o bootstrap: sem materiais e parâmetros carregados, o preview sai
    // vazio e o formulário abre sem o material selecionado.
    if (!pronto || !Number.isFinite(id) || id <= 0) return;
    if (carregado.current === id) return;

    carregado.current = id;

    void (async () => {
      try {
        const q = await api.quotes.get(id);

        const convertido = converterColarinhoAntigo(q);

        carregarDe({
          material_id: q.specification.material_id,
          box_model: q.specification.box_model as BoxModel,
          width_mm: q.specification.width_mm,
          height_mm: q.specification.height_mm,
          depth_mm: q.specification.depth_mm,
          quantity: q.specification.quantity,

          lid_width_mm: q.specification.lid_width_mm,
          lid_depth_mm: q.specification.lid_depth_mm,
          lid_height_mm: q.specification.lid_height_mm,
          collar_height_mm: q.specification.collar_height_mm ?? null,
          neck_height_mm: q.specification.neck_height_mm ?? null,
          sheet_params: reconstruirFicha(q.specification.sheet_params, materiais),

          // Perda, minutos, margem e modo vivem em `parameters` porque não
          // descrevem a peça — a mesma caixa com outra margem continua a mesma
          // caixa. Reabrir junta os dois blocos.
          waste_percent: q.parameters.waste_percent,
          production_minutes_per_unit: q.parameters.production_minutes_per_unit,
          profit_margin_percent: q.parameters.profit_margin_percent,
          pricing_mode: q.parameters.pricing_mode as PricingMode,

          cradle_type: q.specification.cradle_type as CradleType | null,
          cradle_rows: q.specification.cradle_rows,
          cradle_columns: q.specification.cradle_columns,
          cradle_height_ratio: q.specification.cradle_height_ratio,
          cradle_layout: q.specification.cradle_layout
            ? {
                ...q.specification.cradle_layout,
                // A API troca texto vazio por null.
                niches: (q.specification.cradle_layout.niches ?? []).map((n) => ({
                  ...n,
                  name: n.name ?? "",
                })),
              }
            : null,

          // Material que saiu do cadastro volta vazio: a linha fica à vista,
          // pedindo outro, e o servidor não recusa o orçamento inteiro.
          extra_lines: (q.specification.extra_lines ?? []).map((l) => ({
            ...l,
            name: l.name ?? "",
            material_id: materiais.some((m) => m.id === l.material_id) ? l.material_id : null,
          })),

          /*
           * A lista volta como IDENTIDADE. Os custos que o motor consome são
           * derivados por `updateSpec` a partir do cadastro atual — reabrir uma
           * simulação usa o preço de hoje, e é isso que se espera de uma
           * simulação. O preço congelado do que foi vendido continua intacto no
           * `pricing_snapshot` do orçamento original.
           */
          components: (q.components ?? []).map((c) => ({
            id: crypto.randomUUID(),
            material_id: c.material_id,
            role: c.role as ComponentInput["role"],
            quantity: c.quantity,
          })),

          custom_parts: reconstruirPecas(q.custom_parts ?? [], materiais),

          ...convertido,
          ...converterImaAntigo(q),
        });

        if (convertido) {
          toast.info(
            "Este orçamento media o espaço dentro do colarinho. As medidas foram convertidas " +
              "para as da base: a caixa é a mesma, e o preço usa o cálculo por folha.",
          );
        }

        setReabertura({
          id,
          referencia: q.reference,
          modo: editar ? "editar" : "duplicar",
        });
      } catch (erro) {
        // A trava fica levantada de propósito: repetir uma busca que falhou a
        // cada render viraria um laço de requisições contra um id que não
        // existe.
        toast.error(mensagemDeErro(erro));
      }
    })();
  }, [pronto, id, editar, carregarDe, materiais]);

  return reabertura;
}
