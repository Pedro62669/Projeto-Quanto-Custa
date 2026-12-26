import Image from "next/image";

import { cn } from "@/lib/utils";

/** O nome por extenso — o que a sigla quer dizer. */
export const NOME_POR_EXTENSO = "Plataforma de Layout Inteligente para Processos";

/**
 * A logo do PLIP, do kit de marca (`public/marca/`): a caixa com a tampa do
 * "P" e o nome ao lado.
 *
 * Duas versões, e o tema escolhe: a de letras escuras no tema claro e a de
 * letras brancas no escuro. As duas vão para a página e o CSS esconde uma —
 * trocar por JavaScript faria a logo piscar na versão errada até o tema ser
 * lido.
 *
 * O tamanho vem de quem usa, pela ALTURA (`h-8`, `h-16`…); a largura segue a
 * proporção do desenho. SVG, então fica nítida em qualquer tamanho e tela.
 *
 * O `alt` diz o nome, e o `title` o nome por extenso: quatro letras não
 * explicam o que o sistema é.
 */
export function Marca({
  className,
  destaque = false,
}: {
  className?: string;
  /**
   * A logo é a maior imagem da primeira tela (no login, é a única). Ali ela
   * não pode esperar a carga preguiçosa: é o que o navegador mede como a
   * pintura principal.
   */
  destaque?: boolean;
}) {
  const comum = {
    width: 335,
    height: 118,
    title: NOME_POR_EXTENSO,
    draggable: false,
    priority: destaque,
  };

  return (
    <>
      <Image
        {...comum}
        src="/marca/plip-logo.svg"
        alt="PLIP"
        className={cn("w-auto select-none dark:hidden", className)}
      />
      <Image
        {...comum}
        src="/marca/plip-logo-branco.svg"
        alt="PLIP"
        className={cn("hidden w-auto select-none dark:block", className)}
      />
    </>
  );
}
