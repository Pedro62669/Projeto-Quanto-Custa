import { isCollar, isRigid, usesSheetPieces } from "@/lib/pricing/engine";
import { resolveSheetParams, WITHOUT_DEFAULT_MATERIAL } from "@/lib/pricing/lift-off-lid";
import { isRoundSheet } from "@/lib/pricing/round-box";
import { paperRelief, type PaperRelief } from "@/lib/paper-relief";
import type { Material, QuoteSpecification, SheetPieceKey } from "@/lib/pricing/types";

/** A ferragem da cesta é reconhecida pelo nome que tem no cadastro. */
export const HANDLE_NAME = /al[cç]a/i;
export const RIVET_NAME = /rebite/i;

/** O acetato sem material escolhido: transparente, e não papelão. */
const ACETATO_CRISTAL = "#DCE9F2";

/** A cor de cada parte da caixa, em hexadecimal. */
export interface BoxColors {
  base: string;
  baseInside: string;
  /** Saia da tampa; nas caixas de capa, a capa por fora. */
  lid: string;
  lidTop: string;
  lidInside: string;
  collar: string;
  collarInside: string;
}

/** As alças da cesta: uma passa por cima, duas ficam nas pontas. */
export interface BasketHandles {
  count: number;
  rivets: number;
  colorHex: string;
}

export interface BoxScene {
  colors: BoxColors;
  /** O relevo de cada papel, pela cor dele. Papel liso não entra. */
  reliefs: Record<string, PaperRelief>;
  handles: BasketHandles | null;
  /** O material que se vê por fora: o revestimento, ou o papelão sem ele. */
  label: string | null;
  textureUrl: string | null;
}

/**
 * O material de uma peça: o escolhido na ficha ou o padrão da caixa. Null = a
 * peça está fora da caixa. É a mesma regra do preço.
 */
export function pieceMaterialId(spec: QuoteSpecification, key: SheetPieceKey): number | null {
  const escolhido = spec.sheet_params?.materials?.[key];
  if (escolhido !== undefined) return escolhido;

  const daLista = (role: "wrap" | "collar_wrap") =>
    spec.components?.find((c) => c.role === role)?.material_id ?? null;

  if (key.endsWith("_board")) return spec.material_id;
  if (WITHOUT_DEFAULT_MATERIAL.includes(key)) return null;

  return key.startsWith("collar_") ? (daLista("collar_wrap") ?? daLista("wrap")) : daLista("wrap");
}

/**
 * O que o 3D mostra além das medidas: a cor de cada parte e as alças.
 *
 * Cada parte aparece na cor do papel que a reveste. Sem revestimento, o que se
 * vê é o papelão.
 */
export function boxScene(spec: QuoteSpecification, materials: Material[]): BoxScene {
  const acha = (id: number | null) => materials.find((m) => m.id === id);
  const papelao = acha(spec.material_id);
  const nu = papelao?.color_hex ?? "#C8A06A";

  const reliefs: Record<string, PaperRelief> = {};
  const peca = (key: SheetPieceKey) => {
    const material = acha(pieceMaterialId(spec, key));
    const relevo = material && paperRelief(material);
    if (relevo) reliefs[material.color_hex] = relevo;

    return material;
  };
  const cor = (key: SheetPieceKey) =>
    peca(key)?.color_hex ?? (key === "collar_acetate" ? ACETATO_CRISTAL : nu);

  const modelo = spec.box_model;
  let externo: Material | undefined;
  let colors: BoxColors;

  if (!usesSheetPieces(modelo)) {
    // Cobrados por área: um revestimento só, na peça inteira.
    externo = isRigid(modelo) ? peca("base_side") : undefined;
    const uma = externo?.color_hex ?? nu;
    colors = {
      base: uma, baseInside: uma, lid: uma, lidTop: uma, lidInside: uma, collar: uma, collarInside: uma,
    };
  } else {
    const chaves = pecasVisiveis(spec);
    externo = peca(chaves.base);
    colors = {
      base: cor(chaves.base),
      baseInside: cor(chaves.baseInside),
      lid: cor(chaves.lid),
      lidTop: cor(chaves.lidTop),
      lidInside: cor(chaves.lidInside),
      collar: cor(chaves.collar),
      collarInside: cor(chaves.collarInside),
    };
  }

  const visto = externo ?? papelao;

  return {
    colors,
    reliefs,
    handles: modelo === "rigid_basket" ? alcas(spec, materials) : null,
    label: visto?.name ?? null,
    textureUrl: visto?.texture_url ?? null,
  };
}

/** Qual peça da ficha se vê em cada parte. */
function pecasVisiveis(spec: QuoteSpecification): Record<keyof BoxColors, SheetPieceKey> {
  const modelo = spec.box_model;
  const p = resolveSheetParams(spec.sheet_params);
  const acetato = p.collar_type === "acetate";

  if (modelo === "rigid_foldable") {
    return {
      base: "fold_side_wrap", baseInside: "fold_side_wrap",
      lid: "cover_wrap", lidTop: "cover_wrap", lidInside: "cover_guard",
      collar: "collar_strip", collarInside: "collar_strip",
    };
  }

  if (isRoundSheet(modelo)) {
    const colarinho = acetato ? "collar_acetate" : "collar_strip";

    return {
      base: "base_wall_wrap", baseInside: "base_wall_lining",
      lid: "lid_wall_wrap", lidTop: "lid_disc_wrap", lidInside: "lid_wall_lining",
      collar: colarinho, collarInside: colarinho,
    };
  }

  const base = lateral("base", p.base_wrap === "single", spec.sheet_params?.base_side_parts);

  if (modelo === "rigid_magnet" || modelo === "rigid_book") {
    const semInferior = modelo === "rigid_book" ? p.book_parts === 2 : p.cover_parts === 3;

    return {
      // Com tampa inferior não há revestimento único a escolher.
      base: semInferior ? base : lateral("base", false, spec.sheet_params?.base_side_parts),
      baseInside: "base_lining",
      lid: "cover_wrap", lidTop: "cover_wrap", lidInside: "cover_guard",
      collar: "collar_strip", collarInside: "collar_strip",
    };
  }

  const colarinho: [SheetPieceKey, SheetPieceKey] = !isCollar(modelo)
    ? ["collar_strip", "collar_strip"]
    : acetato
      ? ["collar_acetate", "collar_acetate"]
      : p.collar_type === "sides"
        ? ["collar_strip", "collar_strip"]
        : p.collar_wrap === "single"
          ? ["collar_single", "collar_single"]
          : ["collar_side", "collar_lining"];

  return {
    base,
    baseInside: "base_lining",
    lid: lateral("lid", p.lid_wrap === "single", spec.sheet_params?.lid_side_parts),
    lidTop: p.lid_wrap === "single" ? "lid_single" : "lid_top",
    lidInside: "lid_lining",
    collar: colarinho[0],
    collarInside: colarinho[1],
  };
}

function lateral(
  grupo: "base" | "lid",
  unica: boolean,
  partes: readonly unknown[] | null | undefined,
): SheetPieceKey {
  if (unica) return `${grupo}_single`;

  return partes && partes.length > 0 ? `${grupo}_side_1` : `${grupo}_side`;
}

function alcas(spec: QuoteSpecification, materials: Material[]): BasketHandles | null {
  const ferragem = (nome: RegExp) =>
    (spec.components ?? []).flatMap((c) => {
      const m = c.role === "hardware" ? materials.find((x) => x.id === c.material_id) : undefined;

      return m && nome.test(m.name) ? [{ material: m, quantity: c.quantity ?? 1 }] : [];
    });
  const [alca] = ferragem(HANDLE_NAME);

  if (!alca || alca.quantity < 1) return null;

  return {
    count: Math.min(Math.floor(alca.quantity), 2),
    rivets: ferragem(RIVET_NAME).reduce((soma, r) => soma + r.quantity, 0),
    colorHex: alca.material.color_hex,
  };
}
