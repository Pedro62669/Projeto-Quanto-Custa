"use client";

import { Download } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { mensagemDeErro } from "@/hooks/useApi";
import { salvarArquivo } from "@/lib/api";
import { cradleDrawing, toDxf, toSvg } from "@/lib/cradle-drawing";
import type { QuoteSpecification } from "@/lib/pricing/types";

/**
 * Baixa o berço planificado para a máquina de corte.
 *
 * `busca` é chamada só no clique: a ficha técnica não carrega o orçamento
 * inteiro por causa de um botão que pouca gente vai usar.
 */
export function BaixarDesenho({
  busca,
  espessura,
  nome,
  disabled,
}: {
  busca: () => QuoteSpecification | Promise<QuoteSpecification>;
  espessura: number;
  nome: string;
  disabled?: boolean;
}) {
  const baixa = async (formato: "dxf" | "svg") => {
    try {
      const pecas = cradleDrawing(await busca(), espessura);

      if (pecas.length === 0) {
        toast.error("O desenho do berço tem algo que não cabe. Corrija antes de baixar.");
        return;
      }

      salvarArquivo(
        formato === "dxf"
          ? new Blob([toDxf(pecas)], { type: "application/dxf" })
          : new Blob([toSvg(pecas)], { type: "image/svg+xml" }),
        `${nome}.${formato}`,
      );
    } catch (erro) {
      toast.error(mensagemDeErro(erro));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={disabled}>
          <Download className="size-3.5" />
          Baixar para corte
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void baixa("dxf")}>
          DXF (laser, plotter, CAD)
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void baixa("svg")}>
          SVG (Illustrator, Corel, Inkscape)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
