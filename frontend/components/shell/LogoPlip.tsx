import Image from "next/image";

import { cn } from "@/lib/utils";

/**
 * O símbolo do PLIP: a caixa aberta com a ideia saindo de dentro.
 *
 * É a própria arte de referência, recortada — e não um redesenho. Duas
 * tentativas em SVG chegaram perto da silhueta e perderam o que faz a imagem:
 * a luz azul vazando pelo P, o vidro da lâmpada, o material da caixa. Recortar
 * a arte guarda tudo isso.
 *
 * O recorte (`public/marca/plip.png`) tem fundo transparente: o concreto foi
 * removido e a sombra virou preto translúcido, então a caixa assenta tanto no
 * fundo claro quanto no escuro. O `next/image` serve cada uso no tamanho dele —
 * o cabeçalho não baixa o arquivo de 512px para desenhar 40.
 *
 * É decoração: quem lê o nome é o texto ao lado (`<Marca />`), ou o
 * `aria-label` do link que envolve a logo.
 */
export function LogoPlip({
  className,
  destaque = false,
}: {
  className?: string;
  /**
   * A logo é a maior imagem da primeira tela (no login, é a ÚNICA). Ali ela
   * não pode esperar a carga preguiçosa: é o que o navegador mede como a
   * pintura principal da página.
   */
  destaque?: boolean;
}) {
  return (
    <Image
      src="/marca/plip.png"
      alt=""
      width={512}
      height={512}
      className={cn("shrink-0 select-none", className)}
      draggable={false}
      loading={destaque ? "eager" : "lazy"}
      fetchPriority={destaque ? "high" : undefined}
    />
  );
}
