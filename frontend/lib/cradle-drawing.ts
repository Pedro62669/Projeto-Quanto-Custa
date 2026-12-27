/**
 * O desenho do berço para corte: as peças planificadas em DXF e SVG.
 *
 * Tudo em milímetros e em tamanho real, com o corte e o vinco em camadas
 * separadas. As margens de folha (espaçamento do corte e vinco) não entram: são
 * sobra em volta da peça, e não a peça. A aba do papel e a virada do forro
 * entram, porque fazem parte dela.
 */

import { cradleBase, cutSize, layoutProblems } from "@/lib/cradle-layout";
import { CRADLE_MARGIN_MM } from "@/lib/pricing/cradle-pieces";
import { resolveSheetParams } from "@/lib/pricing/lift-off-lid";
import { elipse } from "@/lib/pricing/round-box";
import type { CradleNiche, QuoteSpecification } from "@/lib/pricing/types";

type Camada = "CORTE" | "VINCO";
type Ponto = [number, number];

type Traco =
  | { tipo: "linha"; camada: Camada; pontos: Ponto[]; fechada: boolean }
  | { tipo: "circulo"; camada: Camada; x: number; y: number; r: number };

/** Uma peça planificada, com a origem no centro e Y para a frente da caixa. */
export interface DrawingPiece {
  name: string;
  width: number;
  height: number;
  shapes: Traco[];
}

const linha = (camada: Camada, pontos: Ponto[], fechada = false): Traco => ({
  tipo: "linha",
  camada,
  pontos,
  fechada,
});

const retangulo = (x: number, y: number, w: number, d: number): Ponto[] => [
  [x - w / 2, y - d / 2],
  [x + w / 2, y - d / 2],
  [x + w / 2, y + d / 2],
  [x - w / 2, y + d / 2],
];

/** Círculo de verdade quando dá; o oval vira uma linha de 180 pontos. */
function redondo(x: number, y: number, w: number, d: number): Traco {
  if (Math.abs(w - d) < 0.01) return { tipo: "circulo", camada: "CORTE", x, y, r: w / 2 };

  return linha(
    "CORTE",
    Array.from({ length: 180 }, (_, i): Ponto => {
      const a = (i / 180) * 2 * Math.PI;
      return [x + (Math.cos(a) * w) / 2, y + (Math.sin(a) * d) / 2];
    }),
    true,
  );
}

/** A bandeja aberta: o fundo, quatro paredes e, se houver, a aba no fim delas. */
function bandeja(name: string, w: number, d: number, h: number, aba: number): DrawingPiece {
  const [x, y, total] = [w / 2, d / 2, h + aba];

  const vincos = (r: number): Traco[] => [
    linha("VINCO", [[-x, -y - r], [x, -y - r]]),
    linha("VINCO", [[x + r, -y], [x + r, y]]),
    linha("VINCO", [[-x, y + r], [x, y + r]]),
    linha("VINCO", [[-x - r, -y], [-x - r, y]]),
  ];

  return {
    name,
    width: w + 2 * total,
    height: d + 2 * total,
    shapes: [
      linha(
        "CORTE",
        [
          [-x, -y - total], [x, -y - total], [x, -y], [x + total, -y],
          [x + total, y], [x, y], [x, y + total], [-x, y + total],
          [-x, y], [-x - total, y], [-x - total, -y], [-x, -y],
        ],
        true,
      ),
      ...vincos(0),
      ...(aba > 0 ? vincos(h) : []),
    ],
  };
}

const tira = (name: string, w: number, h: number): DrawingPiece => ({
  name,
  width: w,
  height: h,
  shapes: [linha("CORTE", retangulo(0, 0, w, h), true)],
});

const disco = (name: string, w: number, d: number): DrawingPiece => ({
  name,
  width: w,
  height: d,
  shapes: [redondo(0, 0, w, d)],
});

/** O desenho pode ir para o corte? Recorte fora da base ou sobreposto não pode. */
export function canDraw(spec: QuoteSpecification, thicknessMm: number): boolean {
  const layout = spec.cradle_layout;
  if (!layout || layout.niches.length === 0) return false;
  if (!spec.cradle_type || spec.cradle_type === "divider_grid") return false;

  return Object.values(layoutProblems(layout, cradleBase(spec, thicknessMm))).every(
    (p) => p === "tight",
  );
}

/** As peças do berço, na ordem da lista de preço. Peça tirada não aparece. */
export function cradleDrawing(spec: QuoteSpecification, thicknessMm: number): DrawingPiece[] {
  const layout = spec.cradle_layout;
  if (!layout || !canDraw(spec, thicknessMm)) return [];

  const base = cradleBase(spec, thicknessMm);
  const furos = layout.niches.map((n): Traco => {
    const { w, d } = cutSize(n);
    return n.shape === "circle"
      ? redondo(n.x_mm, n.y_mm, w, d)
      : linha("CORTE", retangulo(n.x_mm, n.y_mm, w, d), true);
  });
  const vazada = (p: DrawingPiece): DrawingPiece => ({ ...p, shapes: [...p.shapes, ...furos] });

  if (spec.cradle_type === "foam") {
    const nome = `Espuma, ${medida(base.height)} mm de altura`;
    return [
      vazada(
        base.round ? disco(nome, base.width, base.depth) : tira(nome, base.width, base.depth),
      ),
    ];
  }

  const papelao = spec.cradle_type === "board_niche";
  const material = papelao ? "papelão" : "papel";
  const aba = papelao ? 0 : (layout.cut_margin_mm ?? CRADLE_MARGIN_MM);
  const virada = layout.lining_margin_mm ?? CRADLE_MARGIN_MM;
  const margens = resolveSheetParams(null);

  // Sem escolha, o forro é o revestimento da caixa; caixa sem revestimento não tem forro.
  const temRevestimento = (spec.components ?? []).some((c) => c.role === "wrap");
  const temForro = (id: number | null | undefined) =>
    papelao && (id === undefined ? temRevestimento : id !== null);

  const pecas = (
    rotulo: string,
    redonda: boolean,
    w: number,
    d: number,
    comPlaca: boolean,
    comForro: boolean,
  ): DrawingPiece[] => {
    const placa = `${rotulo} - ${material}`;
    const forro = `${rotulo} - revestimento`;

    if (!redonda) {
      return [
        ...(comPlaca ? [bandeja(placa, w, d, base.height, aba)] : []),
        ...(comForro ? [bandeja(forro, w, d, base.height, virada)] : []),
      ];
    }

    const volta = elipse(w / 2, d / 2) + margens.round_board_overlap_mm;
    return [
      ...(comPlaca
        ? [disco(`${placa}, disco`, w, d), tira(`${placa}, lateral`, volta, base.height)]
        : []),
      ...(comForro
        ? [
            disco(`${forro}, disco`, w, d),
            tira(`${forro}, lateral`, volta + margens.round_wrap_overlap_mm, base.height),
          ]
        : []),
    ];
  };

  const doNicho = (n: CradleNiche, i: number) => {
    const { w, d } = cutSize(n);
    const nome = (n.name ?? "").trim();
    return pecas(
      nome === "" ? `Nicho ${i + 1}` : `Nicho ${i + 1} (${nome})`,
      n.shape === "circle",
      w,
      d,
      n.board_material_id !== null,
      temForro(n.lining_material_id),
    );
  };

  return [
    ...pecas(
      "Base do berço",
      base.round,
      base.width,
      base.depth,
      layout.base_board_material_id !== null,
      temForro(layout.base_lining_material_id),
      // Os recortes são do fundo da base; a lateral da redonda não os tem.
    ).map((p) => (p.name.endsWith("lateral") ? p : vazada(p))),
    ...layout.niches.flatMap(doNicho),
  ];
}

const medida = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");

const RESPIRO = 20;
const LETRA = 6;

interface Posta extends DrawingPiece {
  x: number;
  y: number;
}

/** Espalha as peças em fileiras, com o nome embaixo. Y cresce para baixo. */
function espalha(pecas: DrawingPiece[]): { postas: Posta[]; w: number; h: number } {
  const limite = Math.max(1000, ...pecas.map((p) => p.width));
  const postas: Posta[] = [];
  let x = 0;
  let y = 0;
  let fileira = 0;
  let total = 0;

  for (const p of pecas) {
    // O nome pode ser mais largo que a peça, e não pode invadir a vizinha.
    const largura = Math.max(p.width, legenda(p).length * LETRA * 0.75);

    if (x > 0 && x + largura > limite) {
      x = 0;
      y += fileira + RESPIRO;
      fileira = 0;
    }

    postas.push({ ...p, x: x + p.width / 2, y: y + p.height / 2 });
    x += largura + RESPIRO;
    fileira = Math.max(fileira, p.height + 2 * LETRA);
    total = Math.max(total, x - RESPIRO);
  }

  return { postas, w: total, h: y + fileira };
}

const legenda = (p: DrawingPiece) => `${p.name} - ${medida(p.width)} x ${medida(p.height)} mm`;

const n3 = (v: number) => String(Math.round(v * 1000) / 1000);

/** SVG em tamanho real: corte em vermelho, vinco em azul. */
export function toSvg(pecas: DrawingPiece[]): string {
  const { postas, w, h } = espalha(pecas);
  const [largura, altura] = [w + 2 * RESPIRO, h + 2 * RESPIRO];
  const xml = (t: string) =>
    t.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

  const camada = (nome: Camada, cor: string) => {
    const itens = postas.flatMap((p) =>
      p.shapes
        .filter((s) => s.camada === nome)
        .map((s) => {
          if (s.tipo === "circulo") {
            return `<circle cx="${n3(p.x + s.x)}" cy="${n3(p.y + s.y)}" r="${n3(s.r)}"/>`;
          }
          const pontos = s.pontos.map(([x, y]) => `${n3(p.x + x)},${n3(p.y + y)}`).join(" ");
          return `<${s.fechada ? "polygon" : "polyline"} points="${pontos}"/>`;
        }),
    );
    return `<g id="${nome}" fill="none" stroke="${cor}" stroke-width="0.25">\n${itens.join("\n")}\n</g>`;
  };

  const textos = postas.map(
    (p) =>
      `<text x="${n3(p.x - p.width / 2)}" y="${n3(p.y + p.height / 2 + LETRA * 1.4)}">${xml(legenda(p))}</text>`,
  );

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n3(largura)}mm" height="${n3(altura)}mm" viewBox="${-RESPIRO} ${-RESPIRO} ${n3(largura)} ${n3(altura)}">`,
    camada("CORTE", "#ff0000"),
    camada("VINCO", "#0000ff"),
    `<g id="TEXTO" fill="#000000" font-family="Arial, sans-serif" font-size="${LETRA}">\n${textos.join("\n")}\n</g>`,
    "</svg>",
    "",
  ].join("\n");
}

/** DXF R12, que todo programa de corte abre. No DXF o Y cresce para cima. */
export function toDxf(pecas: DrawingPiece[]): string {
  const { postas, w, h } = espalha(pecas);
  const saida: (string | number)[] = [];
  const par = (...valores: (string | number)[]) => saida.push(...valores);
  // O R12 não tem acento: a letra sai sem ele em vez de sair trocada.
  const texto = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\x20-\x7e]/g, "?");

  par(0, "SECTION", 2, "HEADER");
  par(9, "$ACADVER", 1, "AC1009");
  par(9, "$INSUNITS", 70, 4);
  par(9, "$EXTMIN", 10, 0, 20, n3(-h), 30, 0);
  par(9, "$EXTMAX", 10, n3(w), 20, 0, 30, 0);
  par(0, "ENDSEC");

  par(0, "SECTION", 2, "TABLES");
  par(0, "TABLE", 2, "LTYPE", 70, 1);
  par(0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid line", 72, 65, 73, 0, 40, 0);
  par(0, "ENDTAB");
  par(0, "TABLE", 2, "LAYER", 70, 3);
  for (const [nome, cor] of [["CORTE", 1], ["VINCO", 5], ["TEXTO", 7]] as const) {
    par(0, "LAYER", 2, nome, 70, 0, 62, cor, 6, "CONTINUOUS");
  }
  par(0, "ENDTAB", 0, "ENDSEC");

  par(0, "SECTION", 2, "ENTITIES");
  for (const p of postas) {
    for (const s of p.shapes) {
      if (s.tipo === "circulo") {
        par(0, "CIRCLE", 8, s.camada, 10, n3(p.x + s.x), 20, n3(-p.y - s.y), 30, 0, 40, n3(s.r));
        continue;
      }
      par(0, "POLYLINE", 8, s.camada, 66, 1, 10, 0, 20, 0, 30, 0, 70, s.fechada ? 1 : 0);
      for (const [x, y] of s.pontos) {
        par(0, "VERTEX", 8, s.camada, 10, n3(p.x + x), 20, n3(-p.y - y), 30, 0);
      }
      par(0, "SEQEND", 8, s.camada);
    }
    par(0, "TEXT", 8, "TEXTO", 10, n3(p.x - p.width / 2), 20, n3(-p.y - p.height / 2 - LETRA * 1.4));
    par(30, 0, 40, LETRA, 1, texto(legenda(p)));
  }
  par(0, "ENDSEC", 0, "EOF");

  return `${saida.join("\r\n")}\r\n`;
}
