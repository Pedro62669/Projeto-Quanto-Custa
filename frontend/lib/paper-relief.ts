import type { Material } from "@/lib/pricing/types";

/** Os relevos de papel que o 3D sabe desenhar. */
export type PaperRelief =
  | "telado"
  | "microcotele"
  | "ondas"
  | "linhas"
  | "diamantes"
  | "gofrado"
  | "gofrado_profundo"
  | "dapple"
  | "metalizado";

/** Na ordem de busca: "gofrado profundo" antes de "gofrado". */
const PALAVRAS: Array<[RegExp, PaperRelief]> = [
  [/telado/, "telado"],
  [/microcotele/, "microcotele"],
  [/\bondas\b/, "ondas"],
  // Vergê é o papel de linhas finas marcadas na massa.
  [/linhas finas|\bverge\b/, "linhas"],
  [/diamante/, "diamantes"],
  [/gofrado profundo/, "gofrado_profundo"],
  [/gofrado/, "gofrado"],
  [/dapple/, "dapple"],
  [/metalizad/, "metalizado"],
];

/**
 * O relevo do papel, lido da descrição do cadastro ou, sem ela dizer, do nome.
 *
 * O catálogo Blendpaper grava a textura na descrição, e quem cadastra à mão
 * costuma escrevê-la no nome ("Markatto telado branco").
 */
export function paperRelief(
  material: Pick<Material, "name" | "type"> & { description?: string | null },
): PaperRelief | null {
  if (material.type === "cardboard") return null;

  const acha = (bruto: string) => {
    const texto = bruto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    return PALAVRAS.find(([palavra]) => palavra.test(texto))?.[1] ?? null;
  };

  return acha(material.description ?? "") ?? acha(material.name);
}
