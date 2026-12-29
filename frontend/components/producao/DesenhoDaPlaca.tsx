import type { BoardDrawing } from "@/lib/api";

type Ponto = [number, number];

const pontos = (lista: Ponto[]) => lista.map(([x, y]) => `${x},${y}`).join(" ");
const numero = (mm: number) => mm.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

/**
 * O papelão aberto, com a medida de cada parte em milímetros.
 *
 * Só desenha: a geometria e as medidas vêm prontas do servidor. As cores saem do
 * texto da página para a impressão em preto e branco não perder nenhuma linha.
 */
export function DesenhoDaPlaca({ desenho: d }: { desenho: BoardDrawing }) {
  // Letra e folga acompanham o tamanho da peça: o desenho ocupa sempre o mesmo espaço.
  const maior = Math.max(d.width_mm, d.height_mm);
  const letra = maior * 0.034;
  const folga = letra * 4.2;

  return (
    <figure className="break-inside-avoid space-y-2 rounded-lg border p-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
        <span className="font-semibold">
          {d.name}, corte {d.cut}
        </span>
        <span className="font-mono text-muted-foreground">
          {numero(d.width_mm)} × {numero(d.height_mm)} mm
        </span>
      </figcaption>

      <svg
        viewBox={`${-folga} ${-letra * 2} ${d.width_mm + 2 * folga} ${d.height_mm + letra * 4}`}
        className="mx-auto block max-h-96 w-full"
        role="img"
        aria-label={`Desenho de corte: ${d.name}, corte ${d.cut}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={maior * 0.003}
      >
        <polygon points={pontos(d.outline)} />
        {d.cuts.map((c, i) => (
          <polyline key={i} points={pontos(c)} />
        ))}
        {d.folds.map((v, i) => (
          <polyline key={i} points={pontos(v)} strokeDasharray={`${letra * 0.5} ${letra * 0.4}`} />
        ))}

        {/* O contorno na cor do fundo mantém o número legível sobre o vinco de uma parede baixa. */}
        <g
          fontSize={letra}
          stroke="var(--background)"
          strokeWidth={letra * 0.25}
          paintOrder="stroke"
          fill="currentColor"
          className="font-mono"
        >
          {d.measures.map((m, i) => (
            <text
              key={i}
              x={m.x + (m.side === "left" ? -letra * 0.4 : m.side === "right" ? letra * 0.4 : 0)}
              y={m.y + (m.side === "top" ? -letra * 0.45 : m.side === "bottom" ? letra * 1.15 : letra * 0.35)}
              textAnchor={m.side === "left" ? "end" : m.side === "right" ? "start" : "middle"}
              fontWeight={m.compensated ? 700 : 400}
            >
              {numero(m.mm)}
            </text>
          ))}
        </g>
      </svg>
    </figure>
  );
}
