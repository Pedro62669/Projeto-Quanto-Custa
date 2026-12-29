/**
 * As peças da caixa tampa solta, como a ficha técnica de materiais as lista
 * (documento 3.8.1.3, grupos 1 e 2).
 *
 * ⚠️ Espelha LiftOffLidPieces.php. As fórmulas seguem o documento AO PÉ DA
 * LETRA, inclusive onde a tampa usa uma medida da base (T5 e T11 a
 * T13). Não "consertar" sem combinar com o dono do produto.
 */

import type { SheetParams, SheetPiece, SheetPieceKey, SidePart } from "./types";

type Parametros = Required<
  Omit<
    SheetParams,
    | "materials"
    | "base_side_parts"
    | "lid_side_parts"
    | "collar_length_mm"
    | "collar_width_mm"
    | "cover_closure_mm"
    | "cover_front_mm"
    | "cover_spine_mm"
    | "fold_closure_mm"
    | "fold_front_mm"
    | "fold_flap_mm"
    | "plate_length_mm"
    | "plate_width_mm"
    | "plate_reduction_mm"
    | "plate_wrap_margin_mm"
  >
>;

export const SHEET_PARAM_DEFAULTS: Parametros = {
  base_cut: 1,
  lid_cut: 1,
  base_wrap: "split",
  lid_wrap: "split",
  base_lining_margin_mm: 10,
  lid_lining_margin_mm: 10,
  base_wrap_margin_mm: 15,
  lid_wrap_margin_mm: 15,
  die_cut_margin_mm: 0,
  // K7, também na redonda. Só vale para a tampa automática.
  lid_extra_mm: 5,
  // Só nos desenhos da ficha técnica: não entra em conta nenhuma.
  thickness_compensation: 1,
  collar_type: "board",
  collar_cut: 1,
  collar_wrap: "single",
  collar_reduction_mm: 5,
  collar_wrap_margin_mm: 15,
  cover_parts: 4,
  cover_extra_length_mm: 15,
  cover_extra_top_mm: 6,
  cover_extra_bottom_mm: 6,
  cover_wrap_margin_mm: 15,
  cover_gap_mm: 5,
  cover_guard_reduction_mm: 5,
  book_parts: 3,
  book_extra_width_mm: 10,
  shell_cut: 3,
  shell_extra_length_mm: 7,
  shell_extra_width_mm: 6,
  shell_extra_height_mm: 5,
  round_shape: "round",
  round_lid_fold_mm: 15,
  round_lid_fold_count: 1,
  round_base_fold_mm: 15,
  round_base_fold_count: 1,
  round_lid_disc_margin_mm: 15,
  round_base_disc_margin_mm: 10,
  round_disc_cut_margin_mm: 10,
  round_board_overlap_mm: 10,
  round_wrap_overlap_mm: 20,
  round_collar_thickness_mm: 1.2,
  fold_side: "board",
  fold_extra_top_mm: 0,
  fold_extra_bottom_mm: 0,
  fold_wrap_margin_mm: 15,
  fold_gap_mm: 5,
  fold_guard_reduction_mm: 5,
  fold_side_extra_mm: 2,
  fold_flap_gap_mm: 4,
  fold_side_wrap_margin_mm: 15,
};

/** Nem papelão nem revestimento: só são cobradas com material escolhido. ⚠️ Espelha o PHP. */
export const WITHOUT_DEFAULT_MATERIAL: readonly SheetPieceKey[] = ["collar_acetate", "fold_tape"];

/** Em quantas partes a tira lateral pode ser dividida. */
export const MAX_SIDE_PARTS = 3;

/** Todas as linhas possíveis. ⚠️ Espelha as KEYS de LiftOffLidPieces, CollarBoxPieces, MagnetBoxPieces e RoundBoxPieces. */
export const SHEET_PIECE_KEYS: SheetPieceKey[] = [
  "base_board",
  "base_lining",
  "base_side",
  "base_side_1",
  "base_side_2",
  "base_side_3",
  "base_bottom",
  "base_single",
  "lid_board",
  "lid_lining",
  "lid_side",
  "lid_side_1",
  "lid_side_2",
  "lid_side_3",
  "lid_top",
  "lid_single",
  "collar_board",
  "collar_long_board",
  "collar_short_board",
  "collar_lining",
  "collar_side",
  "collar_single",
  "collar_strip",
  "collar_acetate",
  "cover_closure_board",
  "cover_top_board",
  "cover_spine_board",
  "cover_bottom_board",
  "cover_front_board",
  "cover_wrap",
  "cover_guard",
  "fold_side_board",
  "fold_flap_board",
  "fold_side_wrap",
  "fold_side_paper",
  "fold_tape",
  "base_disc_board",
  "base_disc_lining",
  "base_wall_board",
  "base_wall_lining",
  "base_wall_wrap",
  "base_disc_wrap",
  "lid_disc_board",
  "lid_disc_lining",
  "lid_wall_board",
  "lid_wall_lining",
  "lid_wall_wrap",
  "lid_disc_wrap",
  "plate_board",
  "plate_wrap",
];

/** Os parâmetros com os padrões no lugar do que faltou. */
export function resolveSheetParams(params: SheetParams | null | undefined): Parametros {
  const saida = { ...SHEET_PARAM_DEFAULTS };

  for (const chave of Object.keys(saida) as (keyof Parametros)[]) {
    const valor = params?.[chave];
    if (valor != null) Object.assign(saida, { [chave]: valor });
  }

  return saida;
}

/**
 * A placa aberta em cada tipo de corte, com a margem dos dois lados (B1 a B4,
 * T1, T2 e T4). ⚠️ Espelha LiftOffLidPieces::cut().
 */
export function placaAberta(
  corte: 1 | 2 | 3,
  comprimento: number,
  largura: number,
  altura: number,
  margem: number,
): [number, number] {
  if (corte === 2) return [2 * comprimento + 2 * largura + 2 * margem, altura + largura + 2 * margem];
  if (corte === 3) return [comprimento + 2 * largura + 2 * margem, 2 * altura + largura + 2 * margem];

  return [comprimento + 2 * altura + 2 * margem, largura + 2 * altura + 2 * margem];
}

/** A base sem a tampa: a caixa ímã e a cesta ou bandeja. */
export function basePiecesAlone(
  k1: number,
  k3: number,
  k2: number,
  params?: SheetParams | null,
  viradasB5 = 2,
): SheetPiece[] {
  return liftOffLidPieces(k1, k3, k2, { widthMm: k1, depthMm: k2, heightMm: k3 }, params, viradasB5).filter(
    (x) => x.group === "base",
  );
}

export function liftOffLidPieces(
  k1: number,
  k3: number,
  k2: number,
  lid: { widthMm: number; depthMm: number; heightMm: number },
  params?: SheetParams | null,
  /** Vezes que K14 entra na lateral da base: duas, menos nos documentos do colarinho e do gaveteiro. */
  viradasB5 = 2,
): SheetPiece[] {
  const p = resolveSheetParams(params);

  const k14 = p.base_wrap_margin_mm;
  const k15 = p.die_cut_margin_mm;
  const k16 = p.lid_wrap_margin_mm;

  // K13 zero = acabamento antes do corte: vale a folga da placa.
  const k13 = p.base_lining_margin_mm > 0 ? p.base_lining_margin_mm : k15;
  const k13t = p.lid_lining_margin_mm > 0 ? p.lid_lining_margin_mm : k15;

  // K1 + K7 e K2 + K7.
  const t1 = lid.widthMm;
  const t2 = lid.depthMm;
  const k3t = lid.heightMm;

  const peca = (
    key: SheetPieceKey,
    role: SheetPiece["role"],
    name: string,
    length_mm: number,
    width_mm: number,
  ): SheetPiece => ({
    key,
    group: key.startsWith("base") ? "base" : "lid",
    role,
    name,
    length_mm,
    width_mm,
    quantity: 1,
  });

  /** A tira dividida (B11 a B13, T11 a T13); null = inteira. Parte zerada some. */
  const partes = (
    grupo: "base" | "lid",
    rotulo: string,
    lista: SidePart[] | null | undefined,
    comprimentoDaCaixa: number,
    largura: number,
  ): SheetPiece[] | null => {
    if (!lista || lista.length === 0) return null;

    return lista.flatMap((parte, i) => {
      const comprimento = comprimentoDaCaixa * parte.length + k2 * parte.width + k14 * parte.margin;
      if (comprimento <= 0) return [];

      return [
        peca(
          `${grupo}_side_${i + 1}` as SheetPieceKey,
          "wrap",
          `${rotulo} — revestimento externo lateral, parte ${i + 1}`,
          comprimento,
          largura,
        ),
      ];
    });
  };

  return [
    peca("base_board", "structure", "Base — papelão", ...placaAberta(p.base_cut, k1, k2, k3, k15)),
    peca("base_lining", "lining", "Base — revestimento interno", ...placaAberta(p.base_cut, k1, k2, k3, k13)),
    ...(p.base_wrap === "single"
      ? [peca("base_single", "wrap", "Base — revestimento externo único", k1 + 2 * k3 + 2 * k14, k2 + 2 * k3 + 2 * k14)]
      : [
          ...(partes("base", "Base", params?.base_side_parts, k1, k3 + 2 * k14) ?? [
            peca("base_side", "wrap", "Base — revestimento externo lateral", 2 * k1 + 2 * k2 + viradasB5 * k14, k3 + 2 * k14),
          ]),
          peca("base_bottom", "wrap", "Base — revestimento externo do fundo", k1, k2),
        ]),

    peca("lid_board", "structure", "Tampa — papelão", ...placaAberta(p.lid_cut, t1, t2, k3t, k15)),
    peca("lid_lining", "lining", "Tampa — revestimento interno", ...placaAberta(p.lid_cut, t1, t2, k3t, k13t)),
    ...(p.lid_wrap === "single"
      ? [peca("lid_single", "wrap", "Tampa — revestimento externo único", t1 + 2 * k3t + 2 * k16, t2 + 2 * k3t + 2 * k16)]
      : [
          // T5: a emenda da lateral usa a margem da BASE (K14).
          // T11 a T13: só o comprimento tem o acréscimo da tampa.
          ...(partes("lid", "Tampa", params?.lid_side_parts, t1, k3t + 2 * k16) ?? [
            peca("lid_side", "wrap", "Tampa — revestimento externo lateral", 2 * t1 + 2 * t2 + k14, k3t + 2 * k16),
          ]),
          peca("lid_top", "wrap", "Tampa — revestimento externo superior", t1, t2),
        ]),
  ];
}
