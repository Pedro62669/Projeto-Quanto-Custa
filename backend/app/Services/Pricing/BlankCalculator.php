<?php

declare(strict_types=1);

namespace App\Services\Pricing;

use App\Enums\BoxModel;

/**
 * Converte as dimensões INTERNAS da embalagem na área de material necessária
 * para produzi-la — o "blank" (plano de corte planificado).
 *
 * Por que não "soma das 6 faces": uma caixa não é um cubo oco recortado em
 * seis pedaços. Ela é uma chapa única, dobrada, com abas de colagem e abas de
 * fechamento que se sobrepõem. Somar faces subestima o consumo em 15–30% num
 * RSC — o suficiente para o orçamento sair no prejuízo. Aqui usamos a
 * planificação real de cada modelo.
 *
 * Todas as medidas de entrada e intermediárias estão em MILÍMETROS; a saída
 * é em METROS QUADRADOS.
 */
final class BlankCalculator
{
    /** Aba de colagem lateral do RSC/luva, em mm. */
    private const GLUE_FLAP_MM = 35.0;

    /** Folga entre base e tampa para que encaixem, em mm. */
    private const LID_CLEARANCE_MM = 2.0;

    /** Altura da tampa como fração da altura da base. */
    private const LID_HEIGHT_RATIO = 0.35;

    /** Margem de selagem de sacos/envelopes, em mm. */
    private const SEAL_MM = 10.0;

    /**
     * Virada do revestimento sobre as bordas, em mm — cartonagem rígida.
     *
     * ⚠️  Espelha TURN_IN_MM em frontend/lib/pricing/engine.ts.
     *
     * O papel não para na quina: dobra por cima dela e cola no lado de dentro.
     * 15mm é a virada de ofício — o suficiente para o papel não descolar e
     * pouco o bastante para não aparecer no vão da tampa. Ela entra DUAS vezes
     * por eixo (uma borda de cada lado), e é a razão de o revestimento sempre
     * consumir mais chapa que o cinza que ele cobre.
     */
    private const TURN_IN_MM = 15.0;

    /**
     * Sobra de esquadrejo do papelão cinza, em mm.
     *
     * O cinza não vinca: cada painel é cortado separado e colado em esquadro.
     * A guilhotina precisa de pega, e o corte final refila as bordas — sem esta
     * folga o cálculo assume aproveitamento perfeito de chapa, que não existe
     * em nenhuma cartonagem.
     */
    private const RIGID_TRIM_MM = 8.0;

    /**
     * Canaleta entre os painéis da capa, em múltiplos da espessura.
     *
     * ⚠️  Espelha HINGE_GAP_RATIO em frontend/lib/pricing/engine.ts.
     *
     * É a fenda que permite a capa dobrar. Vazia de propósito: quem une os
     * painéis é o papel de revestimento, que atravessa o vão e vira a
     * dobradiça. 1,5 espessura é a razão de ofício — menos que isso e o papel
     * rasga na primeira abertura, mais e a capa fica frouxa.
     *
     * Consequência que decide as duas áreas deste modelo: a canaleta NÃO
     * consome papelão (é vazio), mas consome revestimento (que a cobre).
     */
    private const HINGE_GAP_RATIO = 1.5;

    /**
     * Quanto a aba envolvente avança sob o fundo, em fração da profundidade.
     *
     * ⚠️  Espelha MAGNET_WRAP_UNDER_RATIO em frontend/lib/pricing/engine.ts.
     *
     * Um quarto da profundidade: o suficiente para a aba prender sob a caixa e
     * dar a superfície contínua que o modelo vende, sem chegar ao meio do fundo
     * (onde ela se encontraria com a contracapa e criaria uma quarta camada de
     * cinza sob a peça, que balança quando apoiada).
     */
    private const MAGNET_WRAP_UNDER_RATIO = 0.25;

    private const MM2_PER_M2 = 1_000_000.0;

    /**
     * Pescoço sugerido, em fração da altura informada.
     *
     * Uma faixa estreita: o pescoço é detalhe de desenho, e alto demais faz a
     * caixa parecer que não fechou. O usuário ajusta à vontade.
     */
    private const NECK_HEIGHT_RATIO = 0.15;

    /**
     * @param  float  $thicknessMm  Espessura do material. Cada dobra "consome"
     *                              cerca de uma espessura em comprimento; para
     *                              papelão ondulado (3–7mm) ignorar isso gera
     *                              caixas que não fecham.
     */
    public function __construct(
        private readonly float $thicknessMm = 0.0,

        /**
         * Altura total do colarinho, em mm — só na caixa com colarinho.
         * Null é automático: até o teto da tampa. Ver collarLayout().
         */
        private readonly ?float $collarHeightMm = null,

        /**
         * Altura do pescoço à mostra, em mm — só na caixa com pescoço.
         * Null é automático: NECK_HEIGHT_RATIO da altura.
         */
        private readonly ?float $neckHeightMm = null,
    ) {}

    /**
     * Área líquida do plano de corte, em m² (ainda SEM desperdício).
     */
    public function areaInSquareMeters(
        BoxModel $model,
        float $widthMm,
        float $heightMm,
        float $depthMm,
    ): float {
        $blank = $this->blankDimensions($model, $widthMm, $heightMm, $depthMm);

        return ($blank['width'] * $blank['height']) / self::MM2_PER_M2;
    }

    /**
     * Dimensões do retângulo de material a ser cortado.
     *
     * Exposto separadamente porque a UI mostra "sua caixa consome uma chapa de
     * 820 × 540 mm" — informação que o operador usa para escolher o formato
     * da bobina/chapa.
     *
     * O parâmetro $lidMm carrega as medidas efetivas da tampa (ver
     * resolveLidDimensions). Null usa a sugestão — o consumo de material
     * acompanha a tampa REAL, e não a padrão, senão uma tampa mais alta
     * sairia de graça.
     *
     * @param  array{width: float, depth: float, height: float}|null  $lidMm
     * @return array{width: float, height: float}
     */
    public function blankDimensions(
        BoxModel $model,
        float $widthMm,
        float $heightMm,
        float $depthMm,
        ?array $lidMm = null,
    ): array {
        // Compensação de dobra: cada vinco perde ~1 espessura.
        $t = $this->thicknessMm;

        return match ($model) {
            // RSC: chapa única contornando as 4 laterais + abas de topo/fundo.
            //   largura = 2×(frente + lateral) + aba de colagem
            //   altura  = altura + (2 × meia-lateral), pois as abas se
            //             encontram no centro => somam uma profundidade inteira
            BoxModel::Rsc => [
                'width' => 2 * ($widthMm + $depthMm) + self::GLUE_FLAP_MM + 4 * $t,
                'height' => $heightMm + $depthMm + 2 * $t,
            ],

            // Bandeja com tampa: dois blanks somados no mesmo retângulo
            // equivalente (base empilhada sobre a tampa no plano de corte).
            BoxModel::Tray => $this->trayBlank(
                $widthMm,
                $heightMm,
                $depthMm,
                $t,
                $lidMm ?? $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm),
            ),

            // Caixa luva: gaveta + luva aberta nas duas pontas.
            BoxModel::Sleeve => $this->luvaComGavetaBlank($widthMm, $heightMm, $depthMm, $t, fundoFechado: false),

            // Saco/envelope com fole: frente + verso + fundo sanfonado + selagem.
            BoxModel::Pouch => [
                'width' => $widthMm + 2 * self::SEAL_MM,
                'height' => 2 * $heightMm + $depthMm + 2 * self::SEAL_MM,
            ],

            // Caixa gaveta: a mesma peça, com o fundo da luva fechado.
            BoxModel::Drawer => $this->luvaComGavetaBlank($widthMm, $heightMm, $depthMm, $t, fundoFechado: true),

            // Cartonagem rígida: o blank aqui é o do PAPELÃO CINZA. O
            // revestimento tem área própria — ver wrapAreaInSquareMeters().
            BoxModel::RigidTelescopic => $this->rigidTelescopicBlank(
                $widthMm,
                $heightMm,
                $depthMm,
                $t,
                $lidMm ?? $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm),
            ),

            // Colarinho e pescoço: base, tampa e o colarinho entre as duas.
            BoxModel::RigidCollar,
            BoxModel::RigidNeck,
            BoxModel::RigidRoundCollar,
            BoxModel::RigidRoundNeck => $this->rigidCollarBlank(
                $model,
                $widthMm,
                $heightMm,
                $depthMm,
                $t,
                $lidMm ?? $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm),
            ),

            // Família da capa rígida: livro e ímã compartilham a construção.
            BoxModel::RigidBook,
            BoxModel::RigidBookFlap,
            BoxModel::RigidMagnet,
            BoxModel::RigidMagnetSide,
            BoxModel::RigidMagnetWrap => $this->bookBlank($model, $widthMm, $heightMm, $depthMm, $t),

            // Tubo cilíndrico: a largura é o DIÂMETRO; a profundidade é ignorada.
            BoxModel::Tube => $this->tubeBlank(
                $widthMm,
                $heightMm,
                $t,
                $lidMm ?? $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm),
            ),
        };
    }

    /**
     * Dimensões FÍSICAS SUGERIDAS da tampa (não do plano de corte), em mm.
     *
     * Existe separado de blankDimensions() porque atende outra pergunta: o
     * blank responde "quanto material comprar", isto responde "que tamanho
     * tem a peça". A UI mostra estas medidas ao usuário e o renderizador 3D
     * as usa para desenhar a tampa — ambos a partir desta única definição,
     * em vez de repetirem as constantes de folga e altura.
     *
     * É uma SUGESTÃO: o usuário pode informar as próprias medidas, e nesse
     * caso quem manda é resolveLidDimensions().
     *
     * Devolve null para modelos que não têm tampa separada.
     *
     * @return array{width: float, depth: float, height: float}|null
     */
    public function defaultLidDimensions(
        BoxModel $model,
        float $widthMm,
        float $heightMm,
        float $depthMm,
        ?float $extraMm = null,
    ): ?array {
        if (! $model->hasSeparateLid()) {
            return null;
        }

        $t = $this->thicknessMm;

        // A tampa encaixa POR FORA da base: precisa vencer a folga de encaixe
        // e ainda a espessura das paredes dela própria.
        $folga = 2 * self::LID_CLEARANCE_MM + 2 * $t;

        // Num cilindro largura e profundidade são o mesmo diâmetro; devolver
        // valores diferentes produziria uma tampa oval.
        $depthBase = $model->isCylindrical() ? $widthMm : $depthMm;

        /*
         * No colarinho a tampa encaixa por fora do COLARINHO, e não da base —
         * e a folga dá na mesma conta, porque o colarinho tem a medida interna
         * mais as duas paredes dele. A diferença é a altura: base e tampa
         * dividem a caixa fechada ao meio, como nas fotos do modelo — e, com
         * pescoço, dividem o que sobra depois dele.
         *
         * A caixa fechada tem o vão mais TRÊS espessuras: o fundo da base, o
         * fundo do colarinho e o teto da tampa.
         */
        /*
         * Tampa solta: o acréscimo é o K7 do documento 3.8.1.3, 0,5 cm sobre a
         * base quando ninguém escolhe outro, e não a folga da espessura.
         */
        if ($model === BoxModel::RigidTelescopic || $model === BoxModel::Tube) {
            $folga = $extraMm ?? LiftOffLidPieces::DEFAULTS['lid_extra_mm'];
        }

        // A redonda pode ser oval. Na redonda quem iguala os dois eixos é o motor.
        if ($model === BoxModel::Tube) {
            $depthBase = $depthMm;
        }

        // Com colarinho, a tampa tem a seção da base; a altura sugerida também.
        if ($model->measuresBase()) {
            return ['width' => $widthMm, 'depth' => $depthMm, 'height' => $heightMm];
        }

        $altura = match (true) {
            $model->isNeck() => ($heightMm + 3 * $t - self::NECK_HEIGHT_RATIO * $heightMm) / 2,
            $model->isCollar() => ($heightMm + 3 * $t) / 2,
            default => $heightMm * self::LID_HEIGHT_RATIO,
        };

        return [
            'width' => $widthMm + $folga,
            'depth' => $depthBase + $folga,
            'height' => $altura,
        ];
    }

    /**
     * Medidas efetivas da tampa: o que o usuário informou, ou a sugestão.
     *
     * Cada eixo é resolvido de forma independente — dá para fixar só a altura
     * da tampa e deixar largura e profundidade acompanhando a base.
     *
     * @param  array{width: ?float, depth: ?float, height: ?float, extra?: ?float}  $overrides  `extra` é o K7.
     * @return array{width: float, depth: float, height: float}|null
     */
    public function resolveLidDimensions(
        BoxModel $model,
        float $widthMm,
        float $heightMm,
        float $depthMm,
        array $overrides = ['width' => null, 'depth' => null, 'height' => null],
    ): ?array {
        $default = $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm, $overrides['extra'] ?? null);

        if ($default === null) {
            return null;
        }

        // A seção não é escolha: é a mesma da base.
        if ($model->measuresBase()) {
            return [...$default, 'height' => $overrides['height'] ?? $default['height']];
        }

        return [
            'width' => $overrides['width'] ?? $default['width'],
            'depth' => $overrides['depth'] ?? $default['depth'],
            'height' => $overrides['height'] ?? $default['height'],
        ];
    }

    /**
     * Área do REVESTIMENTO, em m² — só nos modelos de cartonagem rígida.
     *
     * Devolve 0.0 nos demais: numa caixa dobrada o material é um só, e o papel
     * impresso (quando existe) já está laminado na chapa que o blank mede.
     *
     * A conta é a mesma planificação do cinza acrescida da virada em todas as
     * bordas — mais a espessura, porque o papel percorre a lateral do painel
     * antes de dobrar. É a área que mais custa na peça: revestimento bom passa
     * de R$ 20/m² onde o cinza fica em R$ 5.
     */
    public function wrapAreaInSquareMeters(
        BoxModel $model,
        float $widthMm,
        float $heightMm,
        float $depthMm,
        ?array $lidMm = null,
    ): float {
        if (! $model->isRigid()) {
            return 0.0;
        }

        $t = $this->thicknessMm;

        if ($model->isBook()) {
            return $this->bookWrapArea($model, $widthMm, $heightMm, $depthMm, $t)
                / self::MM2_PER_M2;
        }

        $lid = $lidMm ?? $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm);

        /*
         * Colarinho: só base e tampa aqui. O revestimento do colarinho tem área
         * própria (collarWrapAreaInSquareMeters) porque pode ser OUTRO material,
         * e somá-lo aqui o cobraria pelo preço do papel da caixa.
         */
        if ($model->isCollar()) {
            $l = $this->collarLayout($model, $widthMm, $heightMm, $depthMm, $t, $lid);

            $area = $model->isCylindrical()
                ? $this->roundWrapPiece($l['baseW'], $l['baseH'], $t)
                    + $this->roundWrapPiece($lid['width'], $lid['height'], $t)
                : $this->rigidWrapPanel($l['baseW'], $l['baseH'], $l['baseD'], $t)
                    + $this->rigidWrapPanel($lid['width'], $lid['height'], $lid['depth'], $t);

            return $area / self::MM2_PER_M2;
        }

        $area = $this->rigidWrapPanel($widthMm, $heightMm, $depthMm, $t)
            + $this->rigidWrapPanel($lid['width'], $lid['height'], $lid['depth'], $t);

        return $area / self::MM2_PER_M2;
    }

    /**
     * Caixa tampa solta rígida = base + tampa, ambas em papelão cinza.
     *
     * Cada peça é uma cruz: o fundo com as quatro paredes ao redor. Diferente
     * da bandeja dobrada, aqui a cruz não é vincada — é o desenho de corte de
     * cinco painéis que serão colados em esquadro. Para o consumo de chapa dá
     * no mesmo: é o retângulo que a guilhotina precisa liberar, e os quatro
     * cantos vazios são apara já coberta pelo desperdício.
     *
     * As paredes entram DUAS vezes por eixo (uma de cada lado), que é o
     * "+ 2 × altura" da fórmula clássica. A espessura entra porque o painel do
     * fundo fica ENTRE as paredes, e não sob elas: cada parede empurra a
     * medida externa em uma espessura.
     *
     * @param  array{width: float, depth: float, height: float}  $lid
     * @return array{width: float, height: float}
     */
    private function rigidTelescopicBlank(float $w, float $h, float $d, float $t, array $lid): array
    {
        $baseW = $w + 2 * $h + 2 * $t + self::RIGID_TRIM_MM;
        $baseH = $d + 2 * $h + 2 * $t + self::RIGID_TRIM_MM;

        $lidW = $lid['width'] + 2 * $lid['height'] + 2 * $t + self::RIGID_TRIM_MM;
        $lidH = $lid['depth'] + 2 * $lid['height'] + 2 * $t + self::RIGID_TRIM_MM;

        // As duas peças saem da mesma chapa: soma das áreas, largura da maior.
        // Mesma convenção da bandeja e da gaveta — o retângulo equivalente.
        $totalArea = ($baseW * $baseH) + ($lidW * $lidH);
        $width = max($baseW, $lidW);

        return [
            'width' => $width,
            'height' => $totalArea / $width,
        ];
    }

    /**
     * Área do revestimento do COLARINHO, em m² — zero fora da família.
     *
     * O colarinho aparece por dentro e por fora quando a tampa sai, então o
     * papel cobre a face de fora, passa por cima da borda e desce pela de
     * dentro (duas alturas e uma espessura, pela volta inteira mais a emenda)
     * — e ainda forra o fundo dele, que é o que se vê ao abrir.
     *
     * Separada de wrapAreaInSquareMeters() porque o colarinho costuma ser de
     * OUTRO material (veludo, camurça), cobrado pelo preço dele.
     *
     * @param  array{width: float, depth: float, height: float}|null  $lidMm
     */
    public function collarWrapAreaInSquareMeters(
        BoxModel $model,
        float $widthMm,
        float $heightMm,
        float $depthMm,
        ?array $lidMm = null,
    ): float {
        if (! $model->isCollar()) {
            return 0.0;
        }

        $t = $this->thicknessMm;
        $lid = $lidMm ?? $this->defaultLidDimensions($model, $widthMm, $heightMm, $depthMm);
        $l = $this->collarLayout($model, $widthMm, $heightMm, $depthMm, $t, $lid);

        /*
         * Na redonda, a volta é a CIRCUNFERÊNCIA de fora do colarinho, e o forro
         * do fundo é um disco — cobrado pelo quadrado de onde é recortado, como
         * todo disco deste motor (ver tubeBlank()).
         */
        $volta = $model->isCylindrical()
            ? M_PI * $l['collarW']
            : 2 * ($l['collarW'] + $l['collarD']);

        $faixa = ($volta + self::TURN_IN_MM) * (2 * $l['collarH'] + $t);
        $fundo = $model->isCylindrical() ? $widthMm ** 2 : $widthMm * $depthMm;

        return ($faixa + $fundo) / self::MM2_PER_M2;
    }

    /**
     * Geometria da família do colarinho, em mm — fonte única do preço, do
     * gabarito de corte e do 3D.
     *
     * ⚠️  Espelha collarLayout() em frontend/lib/pricing/engine.ts.
     *
     * As medidas informadas são as INTERNAS: o vão dentro do colarinho, do
     * fundo dele ao teto da tampa. De dentro para fora:
     *
     *   colarinho — bandeja de fundo e quatro paredes, com a medida interna
     *               mais as duas paredes dele por fora (collarW × collarD).
     *               Assenta no fundo da base;
     *   tampa     — encaixa por fora do colarinho, com folga (ver
     *               defaultLidDimensions);
     *   base      — MESMA seção da tampa: fechadas, as paredes alinham. A base
     *               acompanha a tampa até quando o usuário muda a medida dela.
     *
     * Na altura, a caixa fechada é o vão mais três espessuras (fundo da base,
     * fundo do colarinho, teto da tampa), e ela se divide em base, pescoço e
     * tampa:
     *
     *   colarinho — a tampa desce até a base (pescoço zero). O colarinho vai
     *               até o teto da tampa, ou menos se o usuário pedir — mas
     *               precisa passar da borda da base, que é onde a tampa encaixa;
     *   pescoço   — a tampa pousa no TOPO do colarinho, que por isso sempre vai
     *               até o teto. Entre a tampa e a base fica o pescoço à mostra.
     *
     * Qualquer combinação que não feche — tampa sem base embaixo, colarinho que
     * não alcança a tampa ou que a atravessa — é recusada com a explicação, em
     * vez de virar um preço de peça que não existe.
     *
     * @param  array{width: float, depth: float, height: float}  $lid
     * @return array{collarW: float, collarD: float, collarH: float, baseW: float, baseD: float, baseH: float, neckH: float}
     */
    public function collarLayout(BoxModel $model, float $w, float $h, float $d, float $t, array $lid): array
    {
        // Na redonda a largura é o diâmetro, e a profundidade não existe.
        if ($model->isCylindrical()) {
            $d = $w;
        }

        $fechada = $h + 3 * $t;

        // Até o teto da tampa: o fundo do colarinho mais o vão.
        $ateOTeto = $h + $t;

        if ($model->isNeck()) {
            $pescoco = $this->neckHeightMm ?? self::NECK_HEIGHT_RATIO * $h;
            $colarinho = $ateOTeto;

            if ($pescoco <= 0) {
                throw new \DomainException(
                    'Na caixa com pescoço, o pescoço precisa ter altura. Sem ele, use a caixa com colarinho.'
                );
            }
        } else {
            $pescoco = 0.0;
            $colarinho = $this->collarHeightMm ?? $ateOTeto;

            if ($colarinho > $ateOTeto + 0.001) {
                throw new \DomainException(sprintf(
                    'O colarinho (%s mm) não cabe na caixa fechada: até o teto da tampa são %s mm. '
                    .'Diminua a altura do colarinho.',
                    round($colarinho, 1),
                    round($ateOTeto, 1),
                ));
            }
        }

        $baseH = $fechada - $lid['height'] - $pescoco;

        if ($baseH <= $t) {
            throw new \DomainException(sprintf(
                'A tampa (%s mm)%s não deixa base para segurar o colarinho: a caixa fechada tem %s mm. '
                .'Diminua a altura da tampa%s.',
                round($lid['height'], 1),
                $pescoco > 0 ? ' e o pescoço ('.round($pescoco, 1).' mm)' : '',
                round($fechada, 1),
                $pescoco > 0 ? ' ou a do pescoço' : '',
            ));
        }

        // O colarinho assenta no fundo da base: o topo dele fica a uma
        // espessura mais a altura dele. Precisa passar da borda da base.
        if ($t + $colarinho <= $baseH) {
            throw new \DomainException(sprintf(
                'O colarinho (%s mm) não passa da borda da base (%s mm): a tampa não teria onde '
                .'encaixar. Aumente a altura do colarinho ou diminua a da base, subindo a tampa.',
                round($colarinho, 1),
                round($baseH - $t, 1),
            ));
        }

        return [
            'collarW' => $w + 2 * $t,
            'collarD' => $d + 2 * $t,
            'collarH' => $colarinho,
            'baseW' => $lid['width'],
            'baseD' => $lid['depth'],
            'baseH' => $baseH,
            'neckH' => $pescoco,
        ];
    }

    /**
     * Família do colarinho = base + tampa + colarinho, tudo em papelão cinza.
     *
     * As três peças são a mesma cruz da tampa solta — fundo com as quatro
     * paredes ao redor —, cada uma com a sua medida. Base e tampa têm a mesma
     * seção; o colarinho tem a medida interna e a altura dele.
     *
     * @param  array{width: float, depth: float, height: float}  $lid
     * @return array{width: float, height: float}
     */
    private function rigidCollarBlank(BoxModel $model, float $w, float $h, float $d, float $t, array $lid): array
    {
        $l = $this->collarLayout($model, $w, $h, $d, $t, $lid);

        /*
         * Redonda: as três peças são COPOS — corpo de cinza enrolado e disco.
         * A soma das áreas no retângulo equivalente, com a largura do corpo
         * mais comprido, como nas outras peças de várias partes.
         */
        if ($model->isCylindrical()) {
            $pecas = [
                $this->roundCup($l['baseW'], $l['baseH'], $t),
                $this->roundCup($lid['width'], $lid['height'], $t),
                $this->roundCup($w, $l['collarH'], $t),
            ];

            $totalArea = array_sum(array_column($pecas, 'area'));
            $width = max(array_column($pecas, 'corpo'));

            return [
                'width' => $width,
                'height' => $totalArea / $width,
            ];
        }

        $baseW = $l['baseW'] + 2 * $l['baseH'] + 2 * $t + self::RIGID_TRIM_MM;
        $baseH = $l['baseD'] + 2 * $l['baseH'] + 2 * $t + self::RIGID_TRIM_MM;

        $lidW = $lid['width'] + 2 * $lid['height'] + 2 * $t + self::RIGID_TRIM_MM;
        $lidH = $lid['depth'] + 2 * $lid['height'] + 2 * $t + self::RIGID_TRIM_MM;

        $colarW = $w + 2 * $l['collarH'] + 2 * $t + self::RIGID_TRIM_MM;
        $colarH = $d + 2 * $l['collarH'] + 2 * $t + self::RIGID_TRIM_MM;

        $totalArea = ($baseW * $baseH) + ($lidW * $lidH) + ($colarW * $colarH);
        $width = max($baseW, $lidW, $colarW);

        return [
            'width' => $width,
            'height' => $totalArea / $width,
        ];
    }

    /**
     * Um copo de cinza: corpo enrolado e disco, com o diâmetro interno dado.
     *
     * O corpo é planificado pela circunferência da linha média da parede, mais
     * o refile de quem acerta a emenda — a mesma decisão do tubo. O disco fica
     * DENTRO do corpo (tem o diâmetro interno) e é cobrado pelo quadrado de
     * onde é recortado.
     *
     * @return array{corpo: float, area: float}
     */
    public function roundCup(float $diametroInterno, float $altura, float $t): array
    {
        $corpo = M_PI * ($diametroInterno + $t) + self::RIGID_TRIM_MM;

        return [
            'corpo' => $corpo,
            'area' => $corpo * $altura + $diametroInterno ** 2,
        ];
    }

    /**
     * Revestimento de um copo redondo, em mm².
     *
     * A tira cobre a parede por fora e vira nas duas bordas (para dentro em
     * cima, por baixo do fundo), com uma virada de emenda na volta; o disco
     * cobre o fundo por fora. É a versão redonda de rigidWrapPanel().
     */
    public function roundWrapPiece(float $diametroInterno, float $altura, float $t): float
    {
        $tira = (M_PI * ($diametroInterno + 2 * $t) + self::TURN_IN_MM)
            * ($altura + 2 * self::TURN_IN_MM);

        return $tira + ($diametroInterno + 2 * $t) ** 2;
    }

    /**
     * Geometria da caixa livro, em mm — a fonte única dos dois blanks e do 3D.
     *
     * ⚠️  Espelha bookLayout() em frontend/lib/pricing/engine.ts, de onde o
     * renderizador lê os MESMOS números para desenhar a peça.
     *
     * As medidas informadas são as INTERNAS do berço (o espaço útil). Tudo o
     * mais é derivado: o berço veste as paredes, a capa veste o berço, e a
     * lombada precisa vencer a altura do berço MAIS as duas capas que ela une —
     * é o erro clássico do modelo, uma lombada curta deixa a caixa arqueada e
     * sem fechar.
     *
     * @return array<string, float>
     */
    public function bookLayout(BoxModel $model, float $w, float $h, float $d, float $t): array
    {
        // Berço montado: as paredes empurram a medida externa em uma espessura
        // de cada lado; o fundo empurra a altura em uma.
        $bercoW = $w + 2 * $t;
        $bercoD = $d + 2 * $t;
        $bercoH = $h + $t;

        // A capa veste o berço com folga, senão ele não entra e a tampa não
        // encosta. Mesma folga de encaixe da tampa telescópica.
        $capaW = $bercoW + 2 * self::LID_CLEARANCE_MM;
        $capaD = $bercoD + 2 * self::LID_CLEARANCE_MM;

        // Lombada = altura do berço + as duas capas que ela articula.
        $lombada = $bercoH + 2 * $t;

        $canaleta = self::HINGE_GAP_RATIO * $t;

        /*
         * Aba de fechamento: desce sobre a lateral aberta, então precisa vencer
         * a altura do berço e a espessura da própria contracapa. Zero na
         * variação sem aba — e o `null` de canaleta junto, senão a variação
         * simples pagaria uma dobradiça que não tem.
         */
        $aba = $model->hasClosingFlap() ? $bercoH + $t : 0.0;

        /*
         * Aba do fecho magnético — a assinatura da família ímã.
         *
         * Ela desce da tampa e cobre a FRENTE INTEIRA da caixa fechada: a mesma
         * altura da lombada, que faz o mesmo na traseira. Para rente ao fundo —
         * os ímãs dela encontram os da parede pela face frontal, e não precisam
         * de aba sobrando para isso.
         *
         * Já houve aqui um acréscimo de 12mm "de assentamento do ímã". Ele fazia
         * a aba passar do fundo e pender abaixo da caixa fechada — no 3D e na
         * peça cortada —, e cobrava papelão e papel de uma sobra que ninguém
         * quer ver na caixa.
         *
         * A variação envolvente vai além: contorna a quina da contracapa (uma
         * espessura) e dobra sob o fundo. O quanto ela avança ali é o que a
         * separa das outras duas.
         */
        $magnetFlap = match (true) {
            $model === BoxModel::RigidMagnetWrap => $lombada + $t
                + self::MAGNET_WRAP_UNDER_RATIO * $capaD,
            $model->isMagnet() => $lombada,
            default => 0.0,
        };

        /*
         * Abas laterais: descem pelas laterais e se recolhem para dentro.
         *
         * Correm ao longo da PROFUNDIDADE da capa (não da largura), e por isso
         * entram na área como painéis à parte em vez de esticar a capa corrida.
         */
        $sideFlap = $model === BoxModel::RigidMagnetSide ? $bercoH + $t : 0.0;
        $sideFlapCount = $model === BoxModel::RigidMagnetSide ? 2 : 0;

        /*
         * Dobradiças no REVESTIMENTO: contracapa↔lombada, lombada↔tampa, e uma
         * por aba articulada. Cada uma é uma canaleta que o papel atravessa —
         * e que o papelão não paga.
         */
        $dobradicas = 2
            + ($model->hasClosingFlap() ? 1 : 0)
            + ($magnetFlap > 0 ? 1 : 0)
            + $sideFlapCount;

        return [
            'bercoW' => $bercoW,
            'bercoD' => $bercoD,
            'bercoH' => $bercoH,
            'capaW' => $capaW,
            'capaD' => $capaD,
            'lombada' => $lombada,
            'aba' => $aba,
            'magnetFlap' => $magnetFlap,
            'sideFlap' => $sideFlap,
            'sideFlapCount' => (float) $sideFlapCount,
            'canaleta' => $canaleta,
            'dobradicas' => (float) $dobradicas,
        ];
    }

    /**
     * Caixa livro = capa de painéis + berço de quatro paredes, em papelão cinza.
     *
     * A CANALETA NÃO ENTRA AQUI, e é o ponto que separa este modelo dos
     * demais: os painéis da capa são cortados separados, e o vão entre eles é
     * ar — papelão que ninguém compra. Somá-lo cobraria do cliente o espaço
     * vazio da dobradiça. Ele reaparece em bookWrapArea(), onde é real: o papel
     * atravessa a fenda inteira.
     *
     * @return array{width: float, height: float}
     */
    private function bookBlank(BoxModel $model, float $w, float $h, float $d, float $t): array
    {
        $l = $this->bookLayout($model, $w, $h, $d, $t);

        // Capa: contracapa + lombada + tampa (+ abas), lado a lado, sem os vãos.
        $capaCorrida = 2 * $l['capaW'] + $l['lombada'] + $l['aba'] + $l['magnetFlap']
            + self::RIGID_TRIM_MM;
        $capaAltura = $l['capaD'] + self::RIGID_TRIM_MM;

        // Abas laterais correm ao longo da profundidade: painéis à parte, e não
        // um prolongamento da capa corrida.
        $areaLaterais = $l['sideFlapCount'] * ($l['sideFlap'] * $l['capaD']);

        // Berço: a mesma cruz da tampa solta — fundo com as quatro paredes.
        $bercoCruzW = $w + 2 * $h + 2 * $t + self::RIGID_TRIM_MM;
        $bercoCruzH = $d + 2 * $h + 2 * $t + self::RIGID_TRIM_MM;

        $totalArea = ($capaCorrida * $capaAltura) + $areaLaterais
            + ($bercoCruzW * $bercoCruzH);

        $width = max($capaCorrida, $bercoCruzW);

        return [
            'width' => $width,
            'height' => $totalArea / $width,
        ];
    }

    /**
     * Revestimento da caixa livro, em mm² — capa aberta + berço.
     *
     * AQUI a canaleta conta. O papel é uma folha só que cobre os três painéis E
     * os vãos entre eles: é ele que vira a dobradiça. Descontar a canaleta
     * daria uma folha curta demais para colar, e a caixa sairia da produção sem
     * a articulação que a define.
     */
    private function bookWrapArea(BoxModel $model, float $w, float $h, float $d, float $t): float
    {
        $l = $this->bookLayout($model, $w, $h, $d, $t);

        $capaAberta = 2 * $l['capaW'] + $l['lombada'] + $l['aba'] + $l['magnetFlap']
            + $l['dobradicas'] * $l['canaleta'];

        $capa = ($capaAberta + 2 * self::TURN_IN_MM) * ($l['capaD'] + 2 * self::TURN_IN_MM);

        // Cada aba lateral é revestida como painel próprio, com virada nas
        // quatro bordas: ela fica exposta pelos dois lados ao abrir a caixa.
        $laterais = $l['sideFlapCount']
            * (($l['sideFlap'] + 2 * self::TURN_IN_MM) * ($l['capaD'] + 2 * self::TURN_IN_MM));

        // O berço é revestido por dentro pela mesma cruz da tampa solta.
        $berco = $this->rigidWrapPanel($w, $h, $d, $t);

        return $capa + $laterais + $berco;
    }

    /**
     * Retângulo de revestimento de UMA peça rígida, em mm².
     *
     * A cruz do cinza mais a virada nas quatro bordas. A espessura entra duas
     * vezes por eixo pelo mesmo motivo do cinza (o papel sobe a lateral do
     * painel), e a virada entra outras duas — uma por borda.
     *
     * Não se desconta o vazio dos cantos: o revestimento é cortado em retângulo
     * inteiro e os cantos são recortados DEPOIS, já colado. A apara existe de
     * qualquer jeito.
     */
    private function rigidWrapPanel(float $w, float $h, float $d, float $t): float
    {
        $largura = $w + 2 * $h + 2 * $t + 2 * self::TURN_IN_MM;
        $altura = $d + 2 * $h + 2 * $t + 2 * self::TURN_IN_MM;

        return $largura * $altura;
    }

    /**
     * Caixa luva e caixa gaveta = gaveta interna + luva externa.
     *
     * As dimensões informadas são as INTERNAS da gaveta (o espaço útil). A
     * luva não é dimensionada pela caixa "por fora" de forma aproximada: ela
     * precisa envolver a gaveta JÁ MONTADA, ou seja, vencer as paredes dela
     * (duas espessuras em cada eixo) mais a folga de deslize. Sem isso a
     * gaveta não entra — e o orçamento sairia de uma peça que não encaixa.
     *
     * A gaveta é uma bandeja: fundo com as quatro paredes rebatidas. A luva é
     * uma cinta fechada cujo comprimento é a profundidade da caixa (o eixo do
     * deslize) — aberta nas duas pontas na caixa luva.
     *
     * Na caixa gaveta a luva tem FUNDO: um painel do tamanho da seção interna,
     * a boca por onde a gaveta passa. É a única diferença de material entre os
     * dois modelos, e entra na mesma chapa da luva (não alarga o blank: o
     * painel é mais estreito que a cinta aberta).
     *
     * @return array{width: float, height: float}
     */
    private function luvaComGavetaBlank(float $w, float $h, float $d, float $t, bool $fundoFechado): array
    {
        // Gaveta: fundo + 4 paredes rebatidas.
        $gavetaW = $w + 2 * $h + 2 * $t;
        $gavetaH = $d + 2 * $h + 2 * $t;

        // Luva: seção interna = gaveta montada + folga de deslize.
        $secaoLargura = $w + 2 * $t + self::LID_CLEARANCE_MM;
        $secaoAltura = $h + 2 * $t + self::LID_CLEARANCE_MM;

        $luvaW = 2 * ($secaoLargura + $secaoAltura) + self::GLUE_FLAP_MM;
        $luvaH = $d;

        $totalArea = $gavetaW * $gavetaH + $luvaW * $luvaH;

        if ($fundoFechado) {
            $totalArea += $secaoLargura * $secaoAltura;
        }

        $width = max($gavetaW, $luvaW);

        return [
            'width' => $width,
            'height' => $totalArea / $width,
        ];
    }

    /**
     * Tubo cilíndrico = corpo enrolado + disco de fundo + tampa com saia.
     *
     * Duas decisões de engenharia importantes aqui:
     *
     * 1. O corpo é planificado pela circunferência da LINHA MÉDIA da parede
     *    (π × (D + espessura)), e não pelo diâmetro interno. Enrolar uma chapa
     *    faz a face externa percorrer um caminho maior que a interna; usar o
     *    diâmetro interno subestima o comprimento e o tubo não fecha. Em
     *    papelão de 7mm num tubo de 100mm, a diferença passa de 20mm.
     *
     * 2. Os discos são orçados pelo QUADRADO que os circunscreve, não pela
     *    área do círculo. Recortar um disco de uma chapa descarta os cantos —
     *    e esse descarte é consumo real de matéria-prima, não desperdício de
     *    processo. Cobrar só π·r² faria o fundo e a tampa saírem 21% baratos
     *    demais. Quem aninha os discos para aproveitar melhor pode compensar
     *    reduzindo o percentual de desperdício.
     *
     * @param  array{width: float, depth: float, height: float}|null  $lid
     * @return array{width: float, height: float}
     */
    private function tubeBlank(float $diameterMm, float $h, float $t, ?array $lid): array
    {
        // Corpo: retângulo cujo comprimento é a circunferência média.
        $bodyW = M_PI * ($diameterMm + $t) + self::GLUE_FLAP_MM;
        $bodyH = $h;

        // Fundo: disco recortado de um quadrado de lado igual ao diâmetro.
        $bottomArea = $diameterMm ** 2;

        $totalArea = $bodyW * $bodyH + $bottomArea;
        $widest = max($bodyW, $diameterMm);

        if ($lid !== null) {
            // Tampa: saia enrolada (mesma lógica de circunferência) + disco.
            $lidSkirtW = M_PI * ($lid['width'] + $t) + self::GLUE_FLAP_MM;

            $totalArea += $lidSkirtW * $lid['height'] + $lid['width'] ** 2;
            $widest = max($widest, $lidSkirtW, $lid['width']);
        }

        return [
            'width' => $widest,
            'height' => $totalArea / $widest,
        ];
    }

    /**
     * Bandeja = base (com paredes dobradas para cima) + tampa telescópica.
     *
     * Como são duas peças, devolvemos um retângulo equivalente cuja ÁREA
     * corresponde à soma das duas — mantendo a largura da peça maior para que
     * o número exibido ainda faça sentido como largura de chapa.
     *
     * O blank da tampa é obtido rebatendo as saias a partir das medidas
     * FÍSICAS dela: cada lado cresce duas alturas de tampa.
     *
     * @param  array{width: float, depth: float, height: float}  $lid
     * @return array{width: float, height: float}
     */
    private function trayBlank(float $w, float $h, float $d, float $t, array $lid): array
    {
        // Base: fundo + 4 paredes rebatidas.
        $baseW = $w + 2 * $h + 2 * $t;
        $baseH = $d + 2 * $h + 2 * $t;

        // Tampa: planificação das medidas físicas informadas (ou sugeridas).
        $lidW = $lid['width'] + 2 * $lid['height'];
        $lidH = $lid['depth'] + 2 * $lid['height'];

        $totalArea = ($baseW * $baseH) + ($lidW * $lidH);
        $width = max($baseW, $lidW);

        return [
            'width' => $width,
            'height' => $totalArea / $width,
        ];
    }
}
