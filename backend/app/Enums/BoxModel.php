<?php

declare(strict_types=1);

namespace App\Enums;

use App\Services\Pricing\BookBoxPieces;
use App\Services\Pricing\CollarBoxPieces;
use App\Services\Pricing\ElevationPlatePieces;
use App\Services\Pricing\FoldableBoxPieces;
use App\Services\Pricing\LiftOffLidPieces;
use App\Services\Pricing\MagnetBoxPieces;
use App\Services\Pricing\RoundBoxPieces;

/**
 * Modelos de embalagem suportados.
 *
 * Cada modelo tem uma planificação (blank) diferente, ou seja, uma fórmula
 * distinta para converter altura/largura/profundidade em área de material.
 * A fórmula vive em App\Services\Pricing\BlankCalculator — este enum apenas
 * nomeia o modelo e descreve seu comportamento para a UI.
 */
enum BoxModel: string
{
    /** Caixa maleta / americana (Regular Slotted Container) — 4 abas em cima e embaixo. */
    case Rsc = 'rsc';

    /** Bandeja / caixa com tampa solta (base + tampa telescópica). */
    case Tray = 'tray';

    /**
     * Caixa luva: uma gaveta que desliza dentro de uma luva ABERTA NAS DUAS
     * PONTAS — empurra-se por um lado e ela sai pelo outro.
     *
     * Mesmas duas peças da caixa gaveta, e é exatamente essa a diferença
     * entre elas: a luva daqui é um tubo, a da gaveta tem fundo. As medidas
     * informadas são as INTERNAS da gaveta, e a luva é dimensionada em volta
     * dela, vencendo a espessura das paredes e a folga de deslize.
     */
    case Sleeve = 'sleeve';

    /** Saco / envelope: duas faces planas seladas nas bordas. */
    case Pouch = 'pouch';

    /**
     * Caixa redonda ou oval: corpo enrolado, fundo em disco e tampa, revestida.
     *
     * Na oval (`round_shape`) a profundidade é o diâmetro menor; na redonda,
     * vale o que segue. Peças do documento 3.8.1.4, em RoundBoxPieces.
     *
     * Um cilindro não tem largura e profundidade independentes — tem
     * diâmetro. O modelo reaproveita `width_mm` como diâmetro, e a
     * profundidade é ignorada: para um cilindro, ambas SÃO o diâmetro
     * (é literalmente a caixa envolvente da peça), então não há distorção
     * semântica em gravar as duas iguais.
     */
    case Tube = 'tube';

    /**
     * Caixa gaveta: uma gaveta de papelão revestido e a caixa em volta dela,
     * fechada atrás.
     *
     * É o "gaveteiro" do documento 3.8.1.8, cobrado por folha (DrawerBoxPieces).
     * As dimensões informadas são as da gaveta. Até o motor 1.18.0 era a caixa
     * luva com o fundo fechado, por área: o BlankCalculator ainda a conhece por
     * causa da ficha do que foi vendido assim.
     */
    case Drawer = 'drawer';

    /**
     * Caixa tampa solta (telescópica clássica) — CARTONAGEM RÍGIDA.
     *
     * Não confundir com `Tray`, que é a mesma silhueta em cartonagem DOBRADA:
     * uma chapa vincada que o próprio material sustenta. Aqui a construção é
     * outra, e é ela que define o custo.
     *
     * Duas peças (base e tampa), cada uma montada em papelão cinza cortado e
     * colado — o cinza não vinca, ele é esquadrejado e unido — e depois
     * revestida com papel que cobre o lado de fora e VIRA para dentro sobre
     * todas as bordas. Daí as duas áreas diferentes: o revestimento sempre
     * precisa de mais chapa que a estrutura que ele cobre.
     *
     * A tampa é telescópica: encaixa por fora da base, e por isso nasce maior
     * em largura e profundidade — a folga vence a espessura das paredes dela
     * própria mais o vão de encaixe.
     */
    case RigidTelescopic = 'rigid_telescopic';

    /**
     * Caixa tampa solta COM COLARINHO — cartonagem rígida, três peças.
     *
     * Base, tampa e, entre as duas, o colarinho: uma bandeja de cinza (fundo e
     * quatro paredes) assentada DENTRO da base e mais alta que ela. A tampa
     * desce por fora do colarinho até pousar na borda da base, e a caixa fecha
     * com as paredes das duas alinhadas — nada sobra para fora, diferente da
     * tampa solta comum, em que a tampa é maior que a base.
     *
     * O colarinho é revestido à parte, e pode ser de outro material: é o
     * forro que aparece ao abrir (veludo, camurça). Sem material próprio ele
     * usa o revestimento da caixa. A altura dele é ajustável: por padrão vai
     * até o teto da tampa, mas pode ser mais baixo, desde que ainda passe da
     * borda da base — é ali que a tampa encaixa.
     *
     * As medidas informadas são as da BASE (K1, K2 e K3 do documento 3.8.1.3);
     * ver CollarBoxPieces. Até o motor 1.6.0 eram o vão dentro do colarinho, do
     * fundo dele ao teto da tampa. Ver BlankCalculator::collarLayout().
     */
    case RigidCollar = 'rigid_collar';

    /**
     * Caixa com PESCOÇO — o colarinho que não fecha até o fim.
     *
     * A mesma construção da caixa com colarinho, com uma diferença no fecho: a
     * tampa não desce até a base. Ela pousa no TOPO do colarinho, e entre a
     * borda da tampa e a da base fica uma faixa do colarinho à mostra — o
     * pescoço, que é parte do desenho da caixa (costuma ser de outra cor).
     *
     * Por isso aqui quem se ajusta é a altura do pescoço, e não a do colarinho:
     * o colarinho sempre vai até o teto da tampa, porque é nele que ela apoia.
     *
     * O documento 3.8.1.3 trata os dois como a mesma peça ("colarinho /
     * pescoço"): medidas da BASE e peças de CollarBoxPieces, como no colarinho.
     */
    case RigidNeck = 'rigid_neck';

    /**
     * Caixa REDONDA com colarinho — a caixa com colarinho em cilindro.
     *
     * Mesma construção e mesmas regras: base, colarinho com fundo e tampa, com
     * as paredes da base e da tampa alinhadas. Cada peça é um copo: corpo de
     * cinza enrolado e um disco de fundo (ou de teto, na tampa). A largura é o
     * DIÂMETRO interno; a profundidade é ignorada, como no tubo.
     */
    case RigidRoundCollar = 'rigid_round_collar';

    /** Caixa REDONDA com pescoço — a caixa com pescoço em cilindro. */
    case RigidRoundNeck = 'rigid_round_neck';

    /**
     * Caixa livro — CARTONAGEM RÍGIDA, capa inteiriça.
     *
     * Duas partes que se comportam como uma: uma CAPA de três painéis de
     * papelão cinza (contracapa, lombada, tampa) e um BERÇO de quatro paredes
     * colado sobre a contracapa.
     *
     * O que faz dela "livro" é que os três painéis da capa NÃO se tocam: entre
     * eles há uma canaleta, e quem une os painéis é o próprio papel de
     * revestimento, que atravessa a fenda e vira a dobradiça. Por isso a
     * canaleta não consome papelão — ela é vazio — mas consome revestimento,
     * que precisa cobrir o vão inteiro. É a distinção que separa a área de
     * cinza da área de papel neste modelo.
     */
    case RigidBook = 'rigid_book';

    /**
     * Caixa livro com aba de fechamento.
     *
     * Um quarto painel, articulado na borda da tampa, que desce sobre a lateral
     * aberta e prende a caixa fechada por atrito. Custa uma canaleta a mais no
     * revestimento e um painel a mais de cinza — e é o que a torna transportável
     * sem fita.
     */
    case RigidBookFlap = 'rigid_book_flap';

    /**
     * Caixa ímã — capa de livro com aba frontal e fecho magnético.
     *
     * A aba desce da tampa sobre a parede frontal e prende por ímãs embutidos
     * entre o cinza e o revestimento: dois na aba, dois no berço, atraindo-se
     * através do papel. É por isso que a aba é um painel INTEIRO de cinza e não
     * uma dobra de papel — ela precisa de corpo para alojar o ímã sem
     * estufar a superfície.
     *
     * A QUANTIDADE de ímãs não define a variação: ela vem da lista de
     * materiais, onde o ímã é ferragem cobrada por peça. Três modelos que
     * diferissem só no número de ímãs seriam o mesmo modelo três vezes.
     */
    case RigidMagnet = 'rigid_magnet';

    /**
     * Caixa ímã com abas laterais.
     *
     * Além da frontal, duas abas descem pelas laterais e se recolhem para
     * dentro ao fechar. Fecham o vão que a aba frontal sozinha deixa nos
     * cantos — é o modelo de quem embala perfume e joia, onde poeira importa.
     */
    case RigidMagnetSide = 'rigid_magnet_side';

    /**
     * Caixa ímã de aba envolvente.
     *
     * A aba não para na parede frontal: desce por ela e ainda dobra sob o
     * fundo, envolvendo a peça. Consome muito mais capa — e é o acabamento de
     * caixa de convite e edição limitada, onde a superfície contínua é o
     * produto.
     */
    case RigidMagnetWrap = 'rigid_magnet_wrap';

    /**
     * Caixa dobrável: a capa da caixa ímã sem base montada.
     *
     * As laterais têm abas vincadas na diagonal, coladas com dupla face por
     * dentro da capa: a caixa viaja plana e se arma na hora. Só existe na
     * cobrança por folha (documento 3.8.1.5), em FoldableBoxPieces.
     */
    case RigidFoldable = 'rigid_foldable';

    /**
     * Cesta ou bandeja rígida (documento 3.8.1.10): só a base revestida, aberta
     * em cima. A alça e os rebites são ferragem, e a bandeja não os tem.
     */
    case RigidBasket = 'rigid_basket';

    /**
     * Modelo livre: o usuário descreve as peças, o sistema soma.
     *
     * É o único caso do enum que NÃO tem geometria. Todos os outros derivam a
     * planificação de largura, altura e profundidade por uma equação no
     * BlankCalculator; aqui não há equação a aplicar, porque não há construção
     * conhecida — é a caixa que o cliente desenhou, o expositor, o estojo com
     * recorte, a peça que só existe uma vez.
     *
     * O que ele resolve: hoje, uma peça fora do catálogo obriga a escolher o
     * modelo "mais parecido" e aceitar uma área que não corresponde ao que vai
     * ser cortado. O preço sai, parece certo, e está errado — sem nada na tela
     * que denuncie.
     *
     * O custo é a contrapartida honesta: quem escolhe o modelo livre assume
     * medir as peças. Ver PricingEngine::customPartsConsumption() e
     * QuoteCustomPart.
     */
    case Free = 'free';

    /**
     * Não há planificação a calcular: as peças vêm da mão do usuário.
     *
     * Quem consome: o motor (desvia do BlankCalculator), o gabarito de corte
     * (lista as peças em vez de derivá-las) e a UI (mostra o editor de peças no
     * lugar da cena 3D).
     */
    public function isFree(): bool
    {
        return $this === self::Free;
    }

    public function label(): string
    {
        return match ($this) {
            self::Rsc => 'Caixa americana (RSC)',
            self::Tray => 'Caixa com tampa',
            self::Sleeve => 'Caixa luva',
            self::Pouch => 'Saco / envelope',
            self::Tube => 'Caixa redonda ou oval',
            self::Drawer => 'Caixa gaveta',
            self::RigidTelescopic => 'Caixa tampa solta (rígida)',
            self::RigidCollar => 'Caixa tampa solta com colarinho',
            self::RigidNeck => 'Caixa com pescoço',
            self::RigidRoundCollar => 'Caixa redonda com colarinho',
            self::RigidRoundNeck => 'Caixa redonda com pescoço',
            self::RigidBook => 'Caixa livro (rígida)',
            self::RigidBookFlap => 'Caixa livro com aba (rígida)',
            self::RigidMagnet => 'Caixa ímã (rígida)',
            self::RigidMagnetSide => 'Caixa ímã com abas laterais',
            self::RigidMagnetWrap => 'Caixa ímã de aba envolvente',
            self::RigidFoldable => 'Caixa dobrável (rígida)',
            self::RigidBasket => 'Cesta ou bandeja (rígida)',
            self::Free => 'Modelo livre (peças medidas)',
        };
    }

    /**
     * Família da capa rígida: painéis articulados + berço colado.
     *
     * Livro e ímã compartilham a construção inteira — a diferença está nas abas
     * e no fecho. Por isso dividem o mesmo layout, o mesmo blank e o mesmo
     * componente 3D.
     */
    public function isBook(): bool
    {
        return in_array($this, [
            self::RigidBook, self::RigidBookFlap,
            self::RigidMagnet, self::RigidMagnetSide, self::RigidMagnetWrap,
            self::RigidFoldable,
        ], true);
    }

    /** Família ímã: a aba frontal aloja o fecho magnético. */
    public function isMagnet(): bool
    {
        return in_array($this, [
            self::RigidMagnet, self::RigidMagnetSide, self::RigidMagnetWrap,
        ], true);
    }

    /** A capa tem um quarto painel que fecha a lateral aberta (só o livro). */
    public function hasClosingFlap(): bool
    {
        return $this === self::RigidBookFlap;
    }

    /**
     * Ímãs sugeridos para o formulário.
     *
     * SUGESTÃO e não regra: quem cobra é a lista de materiais, onde o usuário
     * informa a quantidade. O número aqui só evita que ele comece do zero e
     * esqueça de lançar a ferragem — o esquecimento mais caro do modelo,
     * porque o ímã não aparece na foto da caixa.
     */
    public function suggestedMagnets(): int
    {
        return match ($this) {
            self::RigidMagnet, self::RigidMagnetWrap => 2,
            // As laterais pedem um par extra para prender os cantos.
            self::RigidMagnetSide => 4,
            default => 0,
        };
    }

    /**
     * Cartonagem RÍGIDA: papelão cinza revestido com papel, em vez de uma
     * chapa vincada que se sustenta sozinha.
     *
     * Quem consome: o BlankCalculator (que devolve duas áreas em vez de uma) e
     * a UI, que só oferece o campo de material de revestimento nestes modelos.
     */
    public function isRigid(): bool
    {
        return $this === self::RigidTelescopic || $this === self::Tube || $this === self::RigidBasket || $this === self::Drawer || $this->isCollar() || $this->isBook();
    }

    /**
     * O material deste modelo é cobrado por FOLHA, peça a peça?
     *
     * É o cálculo dos documentos 3.8.1.x, que entra modelo a modelo. Os demais
     * continuam na conta por área mais perda.
     */
    public function usesSheetPieces(): bool
    {
        return in_array($this, [self::RigidTelescopic, self::RigidCollar, self::RigidNeck, self::RigidMagnet, self::RigidBook, self::Tube, self::RigidRoundCollar, self::RigidRoundNeck, self::RigidFoldable, self::RigidBasket, self::Drawer], true);
    }

    /**
     * As peças que este modelo pode ter, nos cobrados por folha.
     *
     * @return list<string>
     */
    public function sheetPieceKeys(): array
    {
        $daCaixa = match ($this) {
            self::RigidTelescopic, self::Drawer => LiftOffLidPieces::KEYS,
            self::RigidCollar, self::RigidNeck => [...LiftOffLidPieces::KEYS, ...CollarBoxPieces::KEYS],
            self::Tube => RoundBoxPieces::KEYS,
            self::RigidRoundCollar, self::RigidRoundNeck => [...RoundBoxPieces::KEYS, ...RoundBoxPieces::COLLAR_KEYS],
            self::RigidFoldable => FoldableBoxPieces::KEYS,
            self::RigidBasket => LiftOffLidPieces::BASE_KEYS,
            self::RigidBook => [...LiftOffLidPieces::BASE_KEYS, ...BookBoxPieces::KEYS],
            self::RigidMagnet => [...LiftOffLidPieces::BASE_KEYS, ...MagnetBoxPieces::KEYS],
            default => [],
        };

        return $daCaixa === [] ? [] : [...$daCaixa, ...ElevationPlatePieces::KEYS];
    }

    /**
     * As medidas informadas são as da BASE, e a tampa tem a mesma seção dela?
     *
     * É a família do colarinho inteira, quadrada e redonda.
     */
    public function measuresBase(): bool
    {
        return $this->isCollar();
    }

    /**
     * Modelos cuja seção é circular.
     *
     * Quem consome: a UI (renomeia "Largura" para "Diâmetro" e esconde a
     * profundidade) e o motor (usa a largura como diâmetro).
     */
    public function isCylindrical(): bool
    {
        return in_array($this, [self::Tube, self::RigidRoundCollar, self::RigidRoundNeck], true);
    }

    /** Modelos que têm uma tampa como peça separada. */
    public function hasSeparateLid(): bool
    {
        return in_array($this, [self::Tray, self::Tube, self::RigidTelescopic], true) || $this->isCollar();
    }

    /**
     * Família do colarinho: base, tampa e o colarinho entre as duas.
     *
     * Quem consome: o BlankCalculator (a geometria é uma só, ver
     * collarLayout()), o gabarito de corte e a UI, que oferece o revestimento
     * próprio do colarinho.
     */
    public function isCollar(): bool
    {
        return in_array(
            $this,
            [self::RigidCollar, self::RigidNeck, self::RigidRoundCollar, self::RigidRoundNeck],
            true,
        );
    }

    /**
     * A tampa pousa no topo do colarinho e deixa o pescoço à mostra?
     *
     * Decide qual altura o modelo deixa ajustar: o pescoço aqui, o colarinho
     * nos demais da família. Ver BlankCalculator::collarLayout().
     */
    public function isNeck(): bool
    {
        return $this === self::RigidNeck || $this === self::RigidRoundNeck;
    }

    /**
     * Minutos de produção sugeridos por unidade — serve apenas como valor
     * inicial do formulário; o usuário pode sobrescrever.
     */
    public function defaultProductionMinutes(): float
    {
        return match ($this) {
            self::Rsc => 2.5,
            self::Tray => 4.0,
            // Duas peças montadas separadamente: leva mais tempo que um RSC.
            self::Sleeve => 4.5,
            self::Pouch => 1.0,
            self::Tube => 3.0,
            // A caixa luva mais o fundo da luva, colado e revestido à parte.
            self::Drawer => 5.0,
            /*
             * O modelo mais lento da lista, e por larga margem: são duas peças
             * de cinza esquadrejadas e coladas, e depois duas operações de
             * revestimento com virada em todas as bordas. Revestir é trabalho
             * manual que não tem como acelerar com faca melhor.
             */
            self::RigidTelescopic => 12.0,

            // A tampa solta mais uma peça inteira: o colarinho é cortado,
            // revestido dos dois lados e colado em esquadro dentro da base.
            self::RigidCollar => 16.0,

            // O pescoço fica À MOSTRA: o revestimento dele não tem onde
            // esconder emenda, e a altura precisa sair igual nos quatro lados.
            self::RigidNeck => 17.0,

            // Redondas: enrolar o cinza e revestir uma parede curva sem rugas é
            // mais lento que colar painéis planos em esquadro.
            self::RigidRoundCollar => 18.0,
            self::RigidRoundNeck => 19.0,

            /*
             * Mais lenta que a tampa solta: além das duas operações de
             * revestimento, a capa exige posicionar três painéis com a canaleta
             * exata antes de baixar o papel. Errar a canaleta em um milímetro
             * faz a caixa não fechar, e não há como corrigir depois de colada.
             */
            self::RigidBook => 15.0,
            self::RigidBookFlap => 17.0,

            /*
             * O ímã acrescenta uma operação que não existe nos outros modelos:
             * embutir a peça ENTRE o cinza e o revestimento, com polaridade
             * certa. Inverter um ímã faz a caixa repelir em vez de fechar, e o
             * erro só aparece depois de colado — daí o tempo extra ser de
             * conferência, não de montagem.
             */
            self::RigidMagnet => 19.0,
            self::RigidMagnetSide => 22.0,
            self::RigidMagnetWrap => 21.0,

            // Sem base para esquadrejar, mas com oito triângulos de cinza a
            // posicionar nas abas e quatro colagens de dupla face.
            self::RigidFoldable => 20.0,

            // A tampa solta sem a tampa, mais prender a alça.
            self::RigidBasket => 8.0,

            /*
             * Sem construção conhecida, não há tempo conhecido. 5 minutos é um
             * ponto de partida deliberadamente medíocre: quem usa o modelo
             * livre já está medindo as peças à mão, e vai medir o tempo também.
             * Um número otimista aqui produziria margem que não existe.
             */
            self::Free => 5.0,
        };
    }
}
