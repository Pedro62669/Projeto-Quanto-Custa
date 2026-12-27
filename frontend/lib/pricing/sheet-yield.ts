import { round } from "./round";

/**
 * Custo de material por FOLHA: quantas peças cabem, e quanto de folha cada uma
 * gasta. Cobra só a parte usada; as folhas inteiras são para a lista de compras.
 *
 * ⚠️ Espelha SheetYieldCalculator.php, inclusive a ordem das contas — ver lá o
 * porquê de cada regra.
 */

/** Folga contra o erro do ponto flutuante. ⚠️ A mesma do PHP. */
const EPSILON = 1e-9;

export interface SheetYield {
  /** Peças por folha; no mínimo 1, mesmo quando a peça não cabe. */
  per_sheet: number;
  /** A posição que rendeu mais foi a girada em 90°? */
  rotated: boolean;
  /** Falso = a peça é maior que a folha, e a tela precisa sinalizar. */
  fits: boolean;
}

export interface SheetLine extends SheetYield {
  /** Peças do pedido inteiro. */
  pieces: number;
  /** Folhas inteiras a comprar. Informação de compra: não entra no custo. */
  sheets: number;
  total_cost: number;
  cost_per_box: number;
}

export interface SheetLineInput {
  piece_width_mm: number;
  piece_length_mm: number;
  quantity_per_box: number;
  order_quantity: number;
  sheet_width_mm: number;
  sheet_length_mm: number;
  sheet_cost: number;
  allow_rotation: boolean;
}

const fit = (folha: number, peca: number): number => Math.floor(folha / peca + EPSILON);

export function sheetYield(
  pieceWidthMm: number,
  pieceLengthMm: number,
  sheetWidthMm: number,
  sheetLengthMm: number,
  allowRotation = true,
): SheetYield {
  if (pieceWidthMm <= 0 || pieceLengthMm <= 0) {
    throw new Error("A peça precisa ter comprimento e largura.");
  }

  if (sheetWidthMm <= 0 || sheetLengthMm <= 0) {
    throw new Error("Cadastre a medida da folha do material para calcular o rendimento.");
  }

  const original = fit(sheetWidthMm, pieceWidthMm) * fit(sheetLengthMm, pieceLengthMm);
  const girada = allowRotation
    ? fit(sheetWidthMm, pieceLengthMm) * fit(sheetLengthMm, pieceWidthMm)
    : 0;
  const melhor = Math.max(original, girada);

  return { per_sheet: Math.max(melhor, 1), rotated: girada > original, fits: melhor > 0 };
}

export function sheetLine(input: SheetLineInput): SheetLine {
  if (input.quantity_per_box < 1 || input.order_quantity < 1) {
    throw new Error("Informe ao menos uma peça por caixa e uma caixa no pedido.");
  }

  const rende = sheetYield(
    input.piece_width_mm,
    input.piece_length_mm,
    input.sheet_width_mm,
    input.sheet_length_mm,
    input.allow_rotation,
  );

  const pieces = input.quantity_per_box * input.order_quantity;
  const sheets = Math.ceil(pieces / rende.per_sheet);

  // Pelas PEÇAS, e não pelas folhas: a sobra da última não é cobrada.
  const total = (pieces * input.sheet_cost) / rende.per_sheet;

  return {
    ...rende,
    pieces,
    sheets,
    total_cost: round(total, 2),
    cost_per_box: round(total / input.order_quantity, 4),
  };
}
