/**
 * As peças da caixa redonda e da oval (documento 3.8.1.4, grupos 1 e 2).
 *
 * ⚠️ Espelha RoundBoxPieces.php — ver lá os códigos e o ponto em que o
 * documento é seguido AO PÉ DA LETRA (B20, B6 e B23). Não "consertar" sem combinar com o
 * dono do produto.
 */

import { resolveSheetParams, SHEET_PARAM_DEFAULTS } from "./lift-off-lid";
import type { BoxModel, SheetParams, SheetPiece, SheetPieceKey } from "./types";

/** As redondas, que também podem ser ovais. */
export function isRoundSheet(model: BoxModel): boolean {
  return model === "tube" || model === "rigid_round_collar" || model === "rigid_round_neck";
}

/** A redonda em formato oval: a profundidade passa a ser o diâmetro menor. */
export function isOval(model: BoxModel, params?: SheetParams | null): boolean {
  return isRoundSheet(model) && params?.round_shape === "oval";
}

/** O contorno da elipse, pela fórmula do documento. */
export function elipse(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

export function roundBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  lid: { widthMm: number; depthMm: number; heightMm: number },
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);
  const oval = p.round_shape === "oval";
  const k14 = p.round_base_disc_margin_mm;
  const k15 = p.round_disc_cut_margin_mm;
  const k16 = p.round_board_overlap_mm;
  const k17 = p.round_wrap_overlap_mm;

  /** Disco e lateral de uma das duas partes. */
  const copo = (
    group: "base" | "lid",
    rotulo: string,
    disco: string,
    maior: number,
    menor: number,
    altura: number,
    alturaExterna: number,
    margemMaior: number,
    margemMenor: number,
  ): SheetPiece[] => {
    const volta = oval ? elipse(maior / 2, menor / 2) : maior * Math.PI;

    const peca = (
      key: string,
      role: SheetPiece["role"],
      nome: string,
      length_mm: number,
      width_mm: number,
    ): SheetPiece => ({
      key: `${group}_${key}` as SheetPieceKey,
      group,
      role,
      name: `${rotulo} — ${nome}`,
      length_mm,
      width_mm,
      quantity: 1,
    });

    return [
      peca("disc_board", "structure", `disco do ${disco}, papelão`, maior + k15, menor + k15),
      peca("disc_lining", "lining", `revestimento interno do ${disco}`, maior + k15, menor + k15),
      peca("wall_board", "structure", "lateral, papelão", volta + k16, altura),
      peca("wall_lining", "lining", "revestimento interno da lateral", volta + k16 + k17, altura),
      peca("wall_wrap", "wrap", "revestimento externo da lateral", volta + k16 + k17, alturaExterna),
      peca("disc_wrap", "wrap", `revestimento externo do ${disco}`, maior + margemMaior, menor + margemMenor),
    ];
  };

  return [
    ...copo(
      "base",
      "Base",
      "fundo",
      k1,
      oval ? k2 : k1,
      k3,
      k3 + p.round_base_fold_mm * p.round_base_fold_count,
      k14,
      k14,
    ),
    // B20: o segundo lado do disco usa a margem da BASE (K14), e não a da
    // tampa (K11).
    ...copo(
      "lid",
      "Tampa",
      "topo",
      lid.widthMm,
      oval ? lid.depthMm : lid.widthMm,
      lid.heightMm,
      lid.heightMm + p.round_lid_fold_mm * p.round_lid_fold_count,
      p.round_lid_disc_margin_mm,
      k14,
    ),
  ];
}

/** K20. Com acetato o campo fica desabilitado, e vale o padrão. */
function espessuraDoColarinho(params?: SheetParams | null): number {
  return params?.collar_type === "acetate"
    ? SHEET_PARAM_DEFAULTS.round_collar_thickness_mm
    : resolveSheetParams(params).round_collar_thickness_mm;
}

function diametroDoColarinho(diametro: number, params?: SheetParams | null): number {
  return Math.max(diametro - espessuraDoColarinho(params), 1);
}

/**
 * Base, tampa e colarinho (K18 = altura dele). K21 é o `collar_type`: acetato,
 * ou papelão em qualquer outro valor.
 */
export function roundCollarBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  lidHeight: number,
  k18: number,
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);
  const oval = p.round_shape === "oval";
  const k16 = p.round_board_overlap_mm;
  const k17 = p.round_wrap_overlap_mm;

  const pecas = roundBoxPieces(k1, k3, k2, { widthMm: k1, depthMm: k2, heightMm: lidHeight }, params);

  const c1 = diametroDoColarinho(k1, params);
  const c2 = diametroDoColarinho(oval ? k2 : k1, params);
  const volta = oval ? elipse(c1 / 2, c2 / 2) : c1 * Math.PI;

  const peca = (
    key: SheetPieceKey,
    role: SheetPiece["role"],
    nome: string,
    length_mm: number,
  ): SheetPiece => ({
    key,
    group: "collar",
    role,
    name: `Colarinho — ${nome}`,
    length_mm,
    width_mm: k18,
    quantity: 1,
  });

  if (p.collar_type === "acetate") {
    return [
      // B6: o revestimento interno da lateral da base só vale com papelão.
      ...pecas.filter((x) => x.key !== "base_wall_lining"),
      // B23: na oval, a elipse da CAIXA, sem descontar K20.
      peca("collar_acetate", "wrap", "acetato", (oval ? elipse(k1 / 2, k2 / 2) : volta) + k17),
    ];
  }

  return [
    ...pecas,
    peca("collar_board", "structure", "papelão", volta + k16),
    peca("collar_strip", "wrap", "revestimento", volta + k16 + k17),
  ];
}

/** O vão que sobra para o produto e para o berço, em mm. */
export function roundCollarInterior(
  k1: number,
  k3: number,
  k2: number,
  lidHeight: number,
  t: number,
  params?: SheetParams | null,
): { width: number; height: number; depth: number } {
  const parede = params?.collar_type === "acetate" ? 0 : 2 * espessuraDoColarinho(params);
  const oval = params?.round_shape === "oval";

  return {
    width: Math.max(diametroDoColarinho(k1, params) - parede, 1),
    height: Math.max(k3 + lidHeight - 2 * t, 1),
    depth: Math.max(diametroDoColarinho(oval ? k2 : k1, params) - parede, 1),
  };
}
