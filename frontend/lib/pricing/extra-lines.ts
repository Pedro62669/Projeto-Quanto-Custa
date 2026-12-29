/**
 * As linhas digitadas da ficha: mensagem, embalagens e "Outros campos".
 *
 * ⚠️ Espelha ExtraLines.php, inclusive a ordem das contas — ver lá as regras.
 */

import { round } from "./round";
import { sheetYield } from "./sheet-yield";
import type { ExtraCost, ExtraLine, ExtraLineKind, ExtraLineResult, ExtraModel } from "./types";

const NOMES_FIXOS: Partial<Record<ExtraLineKind, string>> = {
  paper: "Papel",
  print: "Impressão",
  lamination: "Laminação para impressão",
};

/** Folga contra o erro do ponto flutuante na conta das folhas. ⚠️ A mesma do PHP. */
const EPSILON = 1e-9;

/** Comprimento e largura de um modelo pronto. Null = falta medida. */
export function extraModelSize(m: ExtraModel): { length: number; width: number } | null {
  const c = m.length_mm ?? 0;
  const l = m.width_mm ?? 0;
  const a = m.height_mm ?? 0;
  const margem = 2 * (m.margin_mm ?? 0);

  if (c <= 0 || l <= 0 || a <= 0) return null;

  switch (m.type) {
    case "paper_base":
    case "board_cut_1":
    case "lining_cut_1":
      return { length: c + 2 * a + margem, width: l + 2 * a + margem };
    case "board_cut_2":
    case "lining_cut_2":
      // Como está no documento: 2 × comprimento + 2 × altura.
      return { length: 2 * c + 2 * a + margem, width: l + a + margem };
    case "outer_wrap":
      return {
        length: c * (m.times_length ?? 0) + l * (m.times_width ?? 0) + margem,
        width: a + (m.top_mm ?? 0) + (m.bottom_mm ?? 0),
      };
  }
}

export function extraConsumption(
  lines: ExtraLine[],
  costs: Record<string, ExtraCost | null>,
  orderQuantity: number,
  wastePercent: number,
): { lines: ExtraLineResult[]; cost: number } {
  let cost = 0;

  const saida = lines.map((linha): ExtraLineResult => {
    let medida = linha.model
      ? extraModelSize(linha.model)
      : { length: linha.length_mm ?? 0, width: linha.width_mm ?? 0 };

    if (medida && (medida.length <= 0 || medida.width <= 0)) medida = null;

    const nome = (linha.name ?? "").trim();
    const custo = costs[linha.id] ?? null;

    const r: ExtraLineResult = {
      id: linha.id,
      group: linha.group,
      kind: linha.kind,
      name: NOMES_FIXOS[linha.kind] ?? (nome === "" ? "Item sem descrição" : nome),
      length_mm: medida ? round(medida.length, 2) : null,
      width_mm: medida ? round(medida.width, 2) : null,
      quantity: linha.quantity,
      priced: true,
      missing: null,
      by_area: false,
      per_sheet: null,
      rotated: false,
      fits: true,
      sheets: null,
      cost_per_box: 0,
    };
    let valor = 0;

    if (!custo) {
      r.priced = false;
      r.missing = "material";
    } else if (medida && custo.sheet_cost !== null && custo.sheet_width_mm && custo.sheet_length_mm) {
      const rende = sheetYield(
        medida.width,
        medida.length,
        custo.sheet_width_mm,
        custo.sheet_length_mm,
        custo.allow_rotation,
      );

      Object.assign(r, rende);
      r.sheets = Math.ceil((linha.quantity * orderQuantity) / rende.per_sheet - EPSILON);
      valor = (linha.quantity * custo.sheet_cost) / rende.per_sheet;
    } else if (custo.cost_per_piece !== null) {
      valor = linha.quantity * custo.cost_per_piece;
    } else if (medida && custo.cost_per_m2 !== null) {
      r.by_area = true;
      valor =
        ((medida.length * medida.width) / 1_000_000) *
        linha.quantity *
        (1 + wastePercent / 100) *
        custo.cost_per_m2;
    } else {
      r.priced = false;
      r.missing = "size";
    }

    r.cost_per_box = round(valor, 4);
    cost += valor;

    return r;
  });

  return { lines: saida, cost };
}
