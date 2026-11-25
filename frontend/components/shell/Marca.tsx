import { cn } from "@/lib/utils";

/** O nome por extenso — o que a sigla quer dizer. */
export const NOME_POR_EXTENSO = "Plataforma de Layout Inteligente para Processos";

/**
 * O nome do sistema, escrito como logotipo: PLIP.
 *
 * Futura extra negrito, oblíqua e em caixa alta — o desenho clássico de marca
 * esportiva. A sigla já é maiúscula; a classe `uppercase` fica para que o
 * logotipo não dependa de alguém digitar o nome certo em cada lugar.
 *
 * O `title` entrega o nome por extenso a quem para o ponteiro sobre a sigla:
 * quatro letras não explicam o que o sistema é.
 */
export function Marca({ className }: { className?: string }) {
  return (
    <span
      title={NOME_POR_EXTENSO}
      className={cn("font-marca font-extrabold uppercase italic tracking-[0.01em]", className)}
    >
      PLIP
    </span>
  );
}
