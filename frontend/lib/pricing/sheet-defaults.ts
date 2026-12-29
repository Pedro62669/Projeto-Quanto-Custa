import { isCollar, isCylindrical, usesSheetPieces } from "./engine";
import { resolveSheetParams, SHEET_PARAM_DEFAULTS } from "./lift-off-lid";
import type { BoxModel, SheetParams } from "./types";

/**
 * Os padrões de fabricação da empresa, por modelo de caixa.
 *
 * Só preenchem a caixa nova: o orçamento grava as próprias escolhas. O motor
 * não os conhece.
 */
export type SheetDefaults = Partial<Record<BoxModel, SheetParams>>;

type Escolha = keyof typeof SHEET_PARAM_DEFAULTS;

const TODAS = Object.keys(SHEET_PARAM_DEFAULTS) as Escolha[];
const comecaCom = (inicio: string) => TODAS.filter((c) => c.startsWith(inicio));

const BASE: Escolha[] = [...comecaCom("base_"), "die_cut_margin_mm", "thickness_compensation"];
const TAMPA = comecaCom("lid_").filter((c) => c !== "lid_extra_mm");

/** A tampa passa da base (K7) só na tampa solta e na redonda sem colarinho. */
export const hasLidExtra = (model: BoxModel) => model === "rigid_telescopic" || model === "tube";

/**
 * O que a empresa pode deixar como padrão neste modelo: cortes, revestimentos,
 * viradas e folgas. As medidas da caixa e os materiais ficam de fora.
 */
export function sheetHabits(model: BoxModel): Escolha[] {
  if (!usesSheetPieces(model)) return [];
  if (model === "rigid_foldable") return comecaCom("fold_");
  if (model === "rigid_basket") return BASE;
  if (model === "drawer") {
    return [...BASE, ...TAMPA.filter((c) => c !== "lid_cut"), ...comecaCom("shell_")];
  }
  if (model === "rigid_book") {
    return [
      ...BASE,
      ...comecaCom("book_"),
      "cover_extra_length_mm",
      "cover_wrap_margin_mm",
      "cover_gap_mm",
      "cover_guard_reduction_mm",
    ];
  }
  if (model === "rigid_magnet") return [...BASE, ...comecaCom("cover_")];

  const folga: Escolha[] = hasLidExtra(model) ? ["lid_extra_mm"] : [];

  if (isCylindrical(model)) {
    // O formato, redondo ou oval, é da caixa, e não da casa.
    const redonda = comecaCom("round_").filter((c) => c !== "round_shape");

    return isCollar(model)
      ? [...redonda, "collar_type"]
      : [...redonda.filter((c) => c !== "round_collar_thickness_mm"), ...folga];
  }

  return [...BASE, ...TAMPA, ...folga, ...(isCollar(model) ? comecaCom("collar_") : [])];
}

/** As escolhas da caixa na tela, prontas para virar padrão. */
export function habitsOf(model: BoxModel, params: SheetParams | null | undefined): SheetParams {
  const p = resolveSheetParams(params);

  return Object.fromEntries(sheetHabits(model).map((c) => [c, p[c]]));
}

export function matchesDefault(
  model: BoxModel,
  params: SheetParams | null | undefined,
  padrao: SheetParams,
): boolean {
  const a = resolveSheetParams(params);
  const b = resolveSheetParams(padrao);

  return sheetHabits(model).every((c) => a[c] === b[c]);
}

/**
 * Os parâmetros ao trocar de modelo: sai o padrão do modelo anterior, entra o
 * do novo. O que a pessoa mudou à mão continua valendo.
 */
export function switchDefaults(
  params: SheetParams | null | undefined,
  anterior: SheetParams | undefined,
  novo: SheetParams | undefined,
): SheetParams | null {
  const daPessoa = Object.fromEntries(
    Object.entries(params ?? {}).filter(([c, v]) => anterior?.[c as Escolha] !== v),
  );
  const saida = { ...novo, ...daPessoa };

  return Object.keys(saida).length > 0 ? saida : null;
}
