<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Enums\BoxModel;
use App\Enums\ComponentRole;
use App\Enums\CradleType;
use App\Http\Controllers\Controller;
use App\Models\Material;
use App\Models\Quote;
use App\Services\Pricing\BlankCalculator;
use App\Services\Pricing\CollarBoxPieces;
use App\Services\Pricing\ExtraLines;
use App\Services\Pricing\LiftOffLidPieces;
use App\Services\Pricing\MagnetBoxPieces;
use App\Services\Production\BoardDrawing;
use App\Services\Production\CutTemplateCalculator;
use App\Services\Production\NestingCalculator;
use Illuminate\Http\JsonResponse;

/**
 * Ficha técnica de produção — o documento do chão de fábrica.
 *
 * O gabarito é calculado NO SERVIDOR e entregue pronto, e isso é deliberado:
 * duplicá-lo no Next.js criaria uma terceira implementação da geometria (PHP
 * do preço, TS do preview, TS da ficha) — e a paridade só vigia as duas
 * primeiras. A terceira divergiria em silêncio, e o silêncio apareceria como
 * papelão cortado errado.
 */
class TechnicalSheetController extends Controller
{
    public function __invoke(
        Quote $quote,
        CutTemplateCalculator $cutTemplate,
        NestingCalculator $nesting,
    ): JsonResponse {
        // Mesma política do orçamento: quem não pode ver a proposta não pode
        // ver a ficha, que carrega as mesmas medidas e o mesmo cliente.
        $this->authorize('view', $quote);

        // Os dois materiais da cartonagem rígida, numa consulta cada: o plano de
        // corte lê a folha dos dois, e sem isto o revestimento viria por lazy
        // load no meio do laço.
        $quote->loadMissing(['material', 'wrapMaterial', 'components.material']);

        $snapshot = $quote->pricing_snapshot ?? [];

        /*
         * A espessura sai do SNAPSHOT, não do material atual.
         *
         * Se o cadastro do papelão mudar de 1,9 para 3mm amanhã, a ficha de um
         * orçamento aprovado ontem tem que continuar mandando cortar a peça que
         * foi vendida. O snapshot é a fotografia do que foi combinado — usá-lo
         * aqui é o que mantém a produção fiel ao preço.
         */
        $thickness = (float) ($snapshot['material']['thickness_mm'] ?? 0.0);

        // Cobrada por folha: a ficha lista as peças que o motor precificou.
        // Orçamento anterior a esse cálculo não as tem, e só ele passa pelo
        // gabarito geométrico, que lê as medidas de outro jeito e recusaria uma
        // caixa nova perfeitamente válida.
        $linhas = $snapshot['breakdown']['sheet_lines'] ?? [];

        if ($linhas !== []) {
            $gabarito = $this->gabaritoPorFolha($linhas, $snapshot['sheet_materials'] ?? []);
            $gabarito['drawings'] = $this->desenhosDasPlacas($quote, $snapshot, $linhas, $thickness);
            array_push($gabarito['notes'], ...$this->avisosDosDesenhos($gabarito['drawings'], $linhas));

            if ($quote->box_model->isNeck()) {
                $gabarito['notes'][] = sprintf(
                    'Pescoço: a tampa pousa no topo do colarinho e deixa %s mm dele à mostra acima da base. '
                    .'O revestimento dessa faixa aparece com a caixa fechada.',
                    round(CollarBoxPieces::neck(
                        (float) $quote->height_mm,
                        (float) $snapshot['breakdown']['lid_height_mm'],
                        $quote->neck_height_mm !== null ? (float) $quote->neck_height_mm : null,
                    ), 1),
                );
            }

            if (collect($linhas)->contains('key', 'fold_flap_board')) {
                $gabarito['notes'][] = 'Abas das laterais: cada retângulo de papelão é cortado na diagonal e vira 2 '
                    .'triângulos. São 4 retângulos por caixa, 8 triângulos.';
            }

            if ($quote->box_model->isMagnet() || $quote->box_model === BoxModel::RigidBook) {
                $gabarito['notes'][] = sprintf(
                    'Coifa entre os painéis da tampa: %s mm. Ela é montada na colagem, não cortada: o '
                    .'revestimento atravessa o vão e forma a dobradiça.',
                    LiftOffLidPieces::resolve($quote->sheet_params ?? [], MagnetBoxPieces::DEFAULTS)['cover_gap_mm'],
                );
            }

            if ($quote->box_model->isMagnet()) {
                $gabarito['notes'][] = CutTemplateCalculator::notaDoIma($quote->box_model);
            }
        } else {
            $gabarito = $cutTemplate->forQuote(
                model: $quote->box_model,
                widthMm: (float) $quote->width_mm,
                heightMm: (float) $quote->height_mm,
                depthMm: (float) $quote->depth_mm,
                thicknessMm: $thickness,
                /*
                 * A tampa resolvida eixo a eixo, como o motor resolveu ao
                 * precificar. Exigir as três medidas juntas ignorava a tampa de quem
                 * mudou só a altura — e na família do colarinho é justamente a
                 * altura da tampa que decide a altura da base.
                 */
                lidMm: $this->tampaVendida($snapshot) ?? (new BlankCalculator(thicknessMm: $thickness))->resolveLidDimensions(
                    $quote->box_model,
                    (float) $quote->width_mm,
                    (float) $quote->height_mm,
                    (float) $quote->depth_mm,
                    [
                        'width' => $quote->lid_width_mm !== null ? (float) $quote->lid_width_mm : null,
                        'depth' => $quote->lid_depth_mm !== null ? (float) $quote->lid_depth_mm : null,
                        'height' => $quote->lid_height_mm !== null ? (float) $quote->lid_height_mm : null,
                        'extra' => LiftOffLidPieces::resolve($quote->sheet_params ?? [])['lid_extra_mm'],
                    ],
                ),
                collarHeightMm: $quote->collar_height_mm !== null ? (float) $quote->collar_height_mm : null,
                neckHeightMm: $quote->neck_height_mm !== null ? (float) $quote->neck_height_mm : null,

                /*
                 * As peças do modelo livre saem do SNAPSHOT pela mesma razão que a
                 * espessura: as linhas em `quote_custom_parts` continuam editáveis,
                 * e a produção precisa cortar o que foi VENDIDO, não o que alguém
                 * ajustou depois de a proposta ter saído.
                 */
                customParts: $snapshot['custom_parts'] ?? [],
            );
        }

        // O berço desenhado: peças próprias, em qualquer modelo de caixa.
        $doBerco = $snapshot['breakdown']['cradle_lines'] ?? [];

        if ($doBerco !== []) {
            $materiais = collect($doBerco)
                ->mapWithKeys(fn (array $l): array => [$l['key'] => $snapshot['cradle_materials'][$l['material_key']] ?? null])
                ->all();
            $pecas = $this->gabaritoPorFolha($doBerco, $materiais);
            $gabarito['cradle'] = [...$pecas['structure'], ...$pecas['wrap']];
        }

        $gabarito['extras'] = $this->linhasDigitadas($snapshot);

        return response()->json([
            'data' => [
                'quote' => [
                    'id' => $quote->id,
                    'reference' => $quote->reference,
                    'client_name' => $quote->client_name,
                    'status' => $quote->status->value,
                    'created_at' => $quote->created_at?->toIso8601String(),
                    'notes' => $quote->notes,
                ],

                'specification' => [
                    'box_model' => $quote->box_model->value,
                    'box_model_label' => $quote->box_model->label(),
                    'dimensions_label' => $quote->dimensionsLabel(),
                    'width_mm' => (float) $quote->width_mm,
                    'height_mm' => (float) $quote->height_mm,
                    'depth_mm' => (float) $quote->depth_mm,
                    'thickness_mm' => $thickness,
                    'quantity' => $quote->quantity,
                    'material' => $snapshot['material']['name'] ?? $quote->material?->name,
                    'has_cradle_drawing' => $quote->cradle_type !== null
                        && $quote->cradle_type !== CradleType::DividerGrid
                        && ($quote->cradle_layout['niches'] ?? []) !== [],
                ],

                'cut_template' => $gabarito,

                /*
                 * Lista de separação: o que sair do estoque para o LOTE, não
                 * para uma peça. Quem vai ao estoque leva o pedido inteiro, e
                 * multiplicar mentalmente por 250 na frente da prateleira é
                 * como se erra a retirada.
                 */
                'picking_list' => $this->pickingList($quote, $gabarito),

                /*
                 * Plano de corte: a perda REAL, medida no arranjo das peças na
                 * folha, ao lado da perda ORÇADA. É a diferença entre os dois
                 * que interessa — "você orçou 12%, o corte dá 23%".
                 *
                 * Informativo por decisão: o preço continua saindo do percentual
                 * cadastrado. Nesting é heurística, e um preço que depende de
                 * heurística muda sem nenhuma entrada ter mudado.
                 */
                'cutting_plan' => $this->cuttingPlan($quote, $gabarito, $snapshot, $nesting),
            ],
        ]);
    }

    /**
     * A tampa que foi VENDIDA, fotografada no orçamento.
     *
     * A sugestão automática muda quando a regra muda; recalculá-la aqui faria a
     * produção cortar uma tampa diferente da que o cliente aprovou.
     *
     * @param  array<string, mixed>  $snapshot
     * @return array{width: float, depth: float, height: float}|null
     */
    private function tampaVendida(array $snapshot): ?array
    {
        $b = $snapshot['breakdown'] ?? [];

        return isset($b['lid_width_mm'], $b['lid_depth_mm'], $b['lid_height_mm']) ? [
            'width' => (float) $b['lid_width_mm'],
            'depth' => (float) $b['lid_depth_mm'],
            'height' => (float) $b['lid_height_mm'],
        ] : null;
    }

    /**
     * O papelão aberto de cada peça vincada, com a espessura do material dela.
     *
     * @param  array<string, mixed>  $snapshot
     * @param  list<array<string, mixed>>  $linhas
     * @return list<array<string, mixed>>
     */
    private function desenhosDasPlacas(Quote $quote, array $snapshot, array $linhas, float $espessura): array
    {
        $placas = [];
        $alturaDoColarinho = null;

        foreach ($linhas as $l) {
            if (! $l['priced'] || $l['role'] !== 'structure') {
                continue;
            }

            $placas[$l['key']] = (float) ($snapshot['sheet_materials'][$l['key']]['thickness_mm'] ?? $espessura);
        }

        $caixa = ['width' => (float) $quote->width_mm, 'depth' => (float) $quote->depth_mm, 'height' => (float) $quote->height_mm];
        $tampa = $this->tampaVendida($snapshot);

        if (isset($placas['collar_board']) && $tampa !== null) {
            $pescoco = $quote->box_model->isNeck()
                ? CollarBoxPieces::neck($caixa['height'], $tampa['height'], $quote->neck_height_mm !== null ? (float) $quote->neck_height_mm : null)
                : 0.0;
            $alturaDoColarinho = CollarBoxPieces::height(
                $caixa['height'], $tampa['height'] + $pescoco,
                $quote->box_model->isNeck() || $quote->collar_height_mm === null ? null : (float) $quote->collar_height_mm,
                $espessura,
            );
        }

        return BoardDrawing::forBox($quote->box_model, $caixa, $tampa, $alturaDoColarinho, $placas, $quote->sheet_params ?? []);
    }

    /**
     * O que a bancada precisa saber dos desenhos.
     *
     * A espessura não entra na medida da chapa, que é a do preço: na tampa e no
     * gaveteiro do corte 2 a peça desenhada pode passar dela.
     *
     * @param  list<array<string, mixed>>  $desenhos
     * @param  list<array<string, mixed>>  $linhas
     * @return list<string>
     */
    private function avisosDosDesenhos(array $desenhos, array $linhas): array
    {
        $chaves = ['Base' => 'base_board', 'Gaveta' => 'base_board', 'Tampa' => 'lid_board', 'Gaveteiro' => 'lid_board', 'Colarinho' => 'collar_board'];
        $placas = array_column($linhas, null, 'key');
        $avisos = [];

        foreach ($desenhos as $d) {
            $falta = $d['width_mm'] - (float) $placas[$chaves[$d['name']]]['length_mm'];

            if ($falta > 0.01) {
                $avisos[] = sprintf(
                    '%s: com a espessura somada, a peça do desenho tem %s mm de comprimento, %s a mais que a chapa da tabela. Corte a chapa com essa sobra.',
                    $d['name'], number_format($d['width_mm'], 1, ',', '.'), number_format($falta, 1, ',', '.'),
                );
            }
        }

        return $avisos;
    }

    /**
     * As linhas do motor no formato do gabarito de corte.
     *
     * @param  list<array<string, mixed>>  $linhas
     * @param  array<string, array<string, mixed>|null>  $materiais
     * @return array<string, mixed>
     */
    private function gabaritoPorFolha(array $linhas, array $materiais): array
    {
        $gabarito = ['structure' => [], 'wrap' => [], 'notes' => [
            'As medidas são as da ficha de materiais: o retângulo a cortar, já com as margens.',
        ]];

        foreach ($linhas as $l) {
            // Peça que a pessoa tirou não vai para a bancada.
            if (! $l['priced']) {
                continue;
            }

            $grupo = match (true) {
                $l['role'] === 'structure' => 'structure',
                $l['group'] === 'collar' => 'collar_wrap',
                default => 'wrap',
            };

            $gabarito[$grupo][] = [
                'name' => $l['name'],
                'width_mm' => (float) $l['width_mm'],
                'height_mm' => (float) $l['length_mm'],
                'quantity' => (int) $l['quantity'],
                'material' => $materiais[$l['key']]['name'] ?? null,
                'material_id' => $materiais[$l['key']]['id'] ?? null,
                'per_sheet' => $l['per_sheet'],
            ];
        }

        return $gabarito;
    }

    /**
     * As linhas digitadas que foram cobradas, no formato do gabarito.
     *
     * @param  array<string, mixed>  $snapshot
     * @return list<array<string, mixed>>
     */
    private function linhasDigitadas(array $snapshot): array
    {
        return collect($snapshot['breakdown']['extra_lines'] ?? [])
            ->where('priced', true)
            ->map(fn (array $l): array => [
                'name' => $l['name'],
                'group' => ExtraLines::GROUP_LABELS[$l['group']],
                'kind' => $l['kind'],
                'width_mm' => $l['width_mm'] !== null ? (float) $l['width_mm'] : null,
                'height_mm' => $l['length_mm'] !== null ? (float) $l['length_mm'] : null,
                'quantity' => (float) $l['quantity'],
                'material' => $snapshot['extra_materials'][$l['id']]['name'] ?? null,
                'material_id' => $snapshot['extra_materials'][$l['id']]['id'] ?? null,
                'per_sheet' => $l['per_sheet'],
                'by_area' => $l['by_area'],
            ])
            ->values()
            ->all();
    }

    /**
     * A linha digitada entra no plano de corte?
     *
     * Só o que é cortado, e em peças inteiras. Impressão é serviço, item
     * contado não é cortado, e fração de peça o arranjo não sabe colocar.
     *
     * @param  array<string, mixed>  $p
     */
    private function vaiParaOCorte(array $p): bool
    {
        return $p['kind'] !== 'print' && ($p['per_sheet'] !== null || $p['by_area'])
            && fmod($p['quantity'], 1.0) === 0.0;
    }

    /**
     * Agrupa as peças por MATERIAL e roda o nesting em cada grupo.
     *
     * Por material e não por orçamento porque cada um tem folha própria: uma
     * caixa rígida usa papelão cinza e papel de revestimento, comprados em
     * formatos diferentes. Um plano único com uma medida só descreveria uma
     * chapa que não existe no estoque.
     *
     * @param  array<string, mixed>  $gabarito
     * @param  array<string, mixed>  $snapshot
     * @return array<string, mixed>
     */
    private function cuttingPlan(
        Quote $quote,
        array $gabarito,
        array $snapshot,
        NestingCalculator $nesting,
    ): array {
        $grupos = $quote->box_model->isFree()
            ? $this->gruposDoModeloLivre($snapshot)
            : (($snapshot['breakdown']['sheet_lines'] ?? []) !== []
                ? $this->gruposPorFolha($gabarito)
                : $this->gruposComGeometria($quote, $gabarito));

        // Nos outros modelos o berço e as linhas digitadas são cortados à parte da caixa.
        if (($snapshot['breakdown']['sheet_lines'] ?? []) === []) {
            array_push($grupos, ...$this->gruposPorFolha([
                'structure' => $gabarito['cradle'] ?? [], 'wrap' => [], 'extras' => $gabarito['extras'],
            ]));
        }

        $planos = [];
        $avisos = [];

        /*
         * Caixa que PEDE revestimento e foi orçada sem escolher nenhum.
         *
         * O aviso vale mais pelo que diz do PREÇO do que do plano: sem material
         * de revestimento o motor cobra zero por ele (ver PricingEngine), então
         * a proposta saiu com o papel de graça. Quem lê a ficha na bancada é
         * quem descobre — e é melhor descobrir aqui do que no fim do mês.
         *
         * Não vale para orçamentos antigos apenas: `wrap_material_id` nasceu
         * nula em tudo que já existia, e a mensagem serve igualmente bem para
         * eles — o papel realmente não foi cobrado.
         */
        $linhas = $snapshot['breakdown']['sheet_lines'] ?? [];

        // Por folha, a peça tirada de propósito não é furo; a que ficou sem
        // material porque ninguém escolheu revestimento é.
        $semRevestimento = $linhas !== []
            ? collect($linhas)->contains(fn (array $l): bool => ! $l['priced'] && ! in_array($l['key'], LiftOffLidPieces::WITHOUT_DEFAULT_MATERIAL, true)
                && ! array_key_exists($l['key'], $quote->sheet_params['materials'] ?? []))
            : ! $quote->box_model->isFree()
                && ($gabarito['wrap'] ?? []) !== []
                && $quote->wrapMaterial === null;

        if ($semRevestimento) {
            $avisos[] = 'Este orçamento não tem revestimento escolhido: o papel não entra no plano '
                .'de corte e também não foi cobrado no preço. Refaça o orçamento escolhendo o '
                .'material de revestimento.';
        }

        if (collect($linhas)->contains(fn (array $l): bool => ! $l['priced'] && $l['key'] === 'collar_acetate')) {
            $avisos[] = 'O acetato do colarinho não tem material escolhido: não entra no plano de corte e '
                .'não foi cobrado no preço.';
        }

        if (collect($linhas)->contains(fn (array $l): bool => ! $l['priced'] && $l['key'] === 'fold_tape'
            && ! array_key_exists('fold_tape', $quote->sheet_params['materials'] ?? []))) {
            $avisos[] = 'A fita dupla face das abas não tem material escolhido: não entra no plano de corte e '
                .'não foi cobrada no preço.';
        }

        foreach ($snapshot['breakdown']['extra_lines'] ?? [] as $l) {
            if (! $l['priced']) {
                $avisos[] = sprintf(
                    'O item "%s" (%s) está sem %s: não foi cobrado no preço.',
                    $l['name'], ExtraLines::GROUP_LABELS[$l['group']],
                    $l['missing'] === 'material' ? 'material' : 'medida',
                );
            } elseif ($l['kind'] !== 'print' && $l['per_sheet'] !== null && fmod((float) $l['quantity'], 1.0) !== 0.0) {
                $avisos[] = sprintf(
                    'O item "%s" usa uma fração de peça por caixa: está no preço, mas não no plano de corte.', $l['name'],
                );
            }
        }

        foreach ($grupos as $grupo) {
            $material = $grupo['material'];

            /*
             * Sem a medida da folha não há plano de corte — e o aviso é mais
             * útil que a ausência: ele diz exatamente qual cadastro completar
             * para o número aparecer.
             */
            if (! $material?->sheet_width_mm || ! $material->sheet_length_mm) {
                $avisos[] = sprintf(
                    'Cadastre a medida da folha de "%s" para ver o plano de corte deste material.',
                    $material?->name ?? 'material não identificado',
                );

                continue;
            }

            // Peças do LOTE, não de uma caixa: quem vai cortar corta o pedido
            // inteiro, e a pergunta é quantas folhas comprar.
            $pecas = array_map(fn (array $p): array => [
                'name' => $p['name'],
                'width_mm' => $p['width_mm'],
                'length_mm' => $p['length_mm'],
                'quantity' => $p['quantity'] * $quote->quantity,
            ], $grupo['parts']);

            try {
                $plano = $nesting->plan(
                    parts: $pecas,
                    sheetWidthMm: (float) $material->sheet_width_mm,
                    sheetLengthMm: (float) $material->sheet_length_mm,
                    allowRotation: $material->grain_direction->permiteRotacao(),
                );
            } catch (\DomainException $e) {
                // Peça maior que a folha: cadastro incoerente, não erro de
                // programação. Vira aviso na ficha em vez de derrubá-la.
                $avisos[] = $e->getMessage();

                continue;
            }

            // Por folha, a perda cobrada é a que o rendimento já embute.
            $perdaOrcada = $grupo['charged_waste'] ?? (float) $material->default_waste_percent;

            $planos[] = [
                'material' => ['id' => $material->id, 'name' => $material->name],
                'sheet' => [
                    'width_mm' => (float) $material->sheet_width_mm,
                    'length_mm' => (float) $material->sheet_length_mm,
                ],
                'kerf_mm' => NestingCalculator::DEFAULT_KERF_MM,
                'grain_direction' => $material->grain_direction->value,
                'rotation_allowed' => $material->grain_direction->permiteRotacao(),

                'quoted_waste_percent' => $perdaOrcada,
                'real_waste_percent' => $plano['waste_percent'],

                /*
                 * A linha que paga o módulo inteiro. Positiva significa que a
                 * empresa está perdendo mais chapa do que cobra — e o valor sai
                 * do lucro sem aparecer em lugar nenhum.
                 */
                'divergence_percent' => round($plano['waste_percent'] - $perdaOrcada, 2),

                ...$plano,
            ];
        }

        return [
            'by_material' => $planos,
            'warnings' => $avisos,
            'notes' => [
                'A perda real é medida no arranjo das peças na folha, com a lâmina '
                    .'de '.NestingCalculator::DEFAULT_KERF_MM.'mm descontada a cada corte.',
                'Os cortes são guilhotinados: atravessam a folha de ponta a ponta, '
                    .'como na guilhotina da bancada.',

                /*
                 * O limite do método, dito na cara. Um plano de corte que se
                 * apresenta como ótimo e não é faz a produção confiar num número
                 * que a bancada vai desmentir.
                 */
                'O arranjo é uma boa solução, não a melhor possível: quem corta '
                    .'pode conseguir mais peças por folha.',
                'Este plano NÃO altera o preço do orçamento — ele mostra se a perda '
                    .'cadastrada está próxima da real.',
            ],
        ];
    }

    /**
     * Peças cobradas por folha: cada uma já traz o material com que foi vendida.
     *
     * @param  array<string, mixed>  $gabarito
     * @return list<array{material: ?Material, parts: list<array<string, mixed>>, charged_waste: ?float}>
     */
    private function gruposPorFolha(array $gabarito): array
    {
        $porMaterial = collect([...$gabarito['structure'], ...$gabarito['wrap'], ...$gabarito['collar_wrap'] ?? [], ...$gabarito['cradle'] ?? [], ...array_filter($gabarito['extras'] ?? [], $this->vaiParaOCorte(...))])
            ->whereNotNull('material_id')
            ->groupBy('material_id');

        $materiais = Material::query()->findMany($porMaterial->keys())->keyBy('id');

        return $porMaterial
            ->map(fn ($pecas, $id): array => [
                'material' => $materiais->get($id),
                'parts' => $this->comoPecasDeCorte($pecas->all()),
                'charged_waste' => $this->perdaCobrada($pecas->all(), $materiais->get($id)),
            ])
            ->values()
            ->all();
    }

    /**
     * Quanto da folha cobrada não vira peça, em %. Null sem folha no cadastro.
     *
     * @param  list<array<string, mixed>>  $pecas
     */
    private function perdaCobrada(array $pecas, ?Material $material): ?float
    {
        $folha = (float) $material?->sheet_width_mm * (float) $material?->sheet_length_mm;
        $cobrada = $liquida = 0.0;

        foreach ($pecas as $p) {
            if (! $p['per_sheet'] || $folha <= 0) {
                return null;
            }

            $cobrada += $p['quantity'] * $folha / $p['per_sheet'];
            $liquida += $p['quantity'] * $p['width_mm'] * $p['height_mm'];
        }

        return $cobrada > 0 ? round((1 - $liquida / $cobrada) * 100, 2) : null;
    }

    /**
     * Modelo livre: cada peça aponta para o próprio material.
     *
     * @param  array<string, mixed>  $snapshot
     * @return list<array{material: ?Material, parts: list<array<string, mixed>>}>
     */
    private function gruposDoModeloLivre(array $snapshot): array
    {
        $porMaterial = [];

        foreach ($snapshot['custom_parts'] ?? [] as $part) {
            $id = $part['material_id'] ?? null;

            if ($id === null) {
                continue;
            }

            $porMaterial[$id][] = [
                'name' => $part['name'] ?? 'Peça',
                'width_mm' => (float) $part['width_mm'],
                'length_mm' => (float) $part['length_mm'],
                'quantity' => (int) $part['quantity'],
            ];
        }

        // Uma consulta para todos os materiais — o N+1 morava aqui.
        $materiais = Material::query()->findMany(array_keys($porMaterial))->keyBy('id');

        $grupos = [];

        foreach ($porMaterial as $id => $parts) {
            $grupos[] = ['material' => $materiais->get($id), 'parts' => $parts];
        }

        return $grupos;
    }

    /**
     * Modelos com geometria: duas camadas, dois materiais, dois planos.
     *
     * A cartonagem rígida corta em DUAS chapas diferentes — o papelão cinza da
     * estrutura e o papel do revestimento —, e por muito tempo só a primeira
     * aparecia aqui. O motivo era de banco: o orçamento gravava o custo do
     * revestimento e não o id do material, então não havia como descobrir a
     * medida da folha dele. Sem folha, não há plano.
     *
     * A coluna `wrap_material_id` fechou esse buraco, e o que ela destrava é
     * justamente o material mais caro da caixa: revestimento passa de R$ 20/m²
     * onde o cinza fica em R$ 5. É nele que a perda de canto dói.
     *
     * @param  array<string, mixed>  $gabarito
     * @return list<array{material: ?Material, parts: list<array<string, mixed>>}>
     */
    private function gruposComGeometria(Quote $quote, array $gabarito): array
    {
        $grupos = [];

        $estrutura = $this->comoPecasDeCorte($gabarito['structure'] ?? []);

        if ($estrutura !== []) {
            $grupos[] = ['material' => $quote->material, 'parts' => $estrutura];
        }

        $revestimento = $this->comoPecasDeCorte($gabarito['wrap'] ?? []);

        /*
         * O colarinho é cortado da folha DELE quando tem material próprio, e da
         * folha do revestimento quando não tem — que é exatamente como o motor
         * o cobrou. Na mesma folha, as peças entram no mesmo plano: separá-las
         * desperdiçaria a sobra de uma na outra.
         */
        $colarinho = $this->comoPecasDeCorte($gabarito['collar_wrap'] ?? []);
        $materialDoColarinho = $quote->components
            ->first(fn ($c) => $c->component_role === ComponentRole::CollarWrap)
            ?->material;

        if ($colarinho !== [] && $materialDoColarinho === null) {
            $revestimento = [...$revestimento, ...$colarinho];
        }

        if ($revestimento !== [] && $quote->wrapMaterial !== null) {
            $grupos[] = ['material' => $quote->wrapMaterial, 'parts' => $revestimento];
        }

        if ($colarinho !== [] && $materialDoColarinho !== null) {
            $grupos[] = ['material' => $materialDoColarinho, 'parts' => $colarinho];
        }

        return $grupos;
    }

    /**
     * Traduz peças do gabarito para o vocabulário do nesting.
     *
     * O gabarito chama de `height_mm` o que o nesting chama de comprimento: são
     * o mesmo eixo da peça deitada na folha.
     *
     * @param  list<array<string, mixed>>  $pecas
     * @return list<array{name: string, width_mm: float, length_mm: float, quantity: int}>
     */
    private function comoPecasDeCorte(array $pecas): array
    {
        return array_map(fn (array $p): array => [
            'name' => (string) $p['name'],
            'width_mm' => (float) $p['width_mm'],
            'length_mm' => (float) $p['height_mm'],
            'quantity' => (int) $p['quantity'],
        ], $pecas);
    }

    /**
     * Consolida as peças pelo tamanho do lote.
     *
     * @param  array<string, mixed>  $gabarito
     * @return list<array<string, mixed>>
     */
    private function pickingList(Quote $quote, array $gabarito): array
    {
        $linhas = [];

        $papeis = [
            'structure' => 'Papelão cinza',
            'wrap' => 'Revestimento',
            'collar_wrap' => 'Revestimento do colarinho',
            'cradle' => 'Peça do berço',
        ];

        foreach ($papeis as $papel => $rotulo) {
            foreach ($gabarito[$papel] ?? [] as $peca) {
                $linhas[] = [
                    'material_role' => $papel,
                    'material_label' => $rotulo,
                    'piece' => $peca['name'],
                    'size' => sprintf('%.1f × %.1f mm', $peca['width_mm'], $peca['height_mm']),
                    'per_unit' => $peca['quantity'],
                    'total' => $peca['quantity'] * $quote->quantity,
                ];
            }
        }

        foreach ($gabarito['extras'] as $peca) {
            $linhas[] = [
                'material_role' => 'extra',
                'material_label' => $peca['group'],
                'piece' => $peca['material'] !== null ? "{$peca['name']} ({$peca['material']})" : $peca['name'],
                'size' => $peca['width_mm'] !== null
                    ? sprintf('%.1f × %.1f mm', $peca['width_mm'], $peca['height_mm'])
                    : 'unidade',
                'per_unit' => $peca['quantity'],
                'total' => $peca['quantity'] * $quote->quantity,
            ];
        }

        /*
         * Ferragem e berço — o que se compra e não se corta.
         *
         * Estavam FORA desta lista, e a ausência era cara: a produção recebia a
         * folha do papelão e ia comprar ímã de memória. O gabarito não os
         * mostra porque eles não têm planificação; a lista de separação mostra,
         * porque ela responde "o que sai do estoque", e ímã sai.
         */
        foreach ($quote->components as $componente) {
            $papel = $componente->component_role;

            // O revestimento do colarinho é CORTADO: já saiu acima, peça a
            // peça, com a medida da folha. Aqui ele viraria "1 unidade".
            if ($papel === ComponentRole::CollarWrap) {
                continue;
            }

            $linhas[] = [
                'material_role' => $papel->value,
                'material_label' => $papel->label(),
                'piece' => $componente->material?->name ?? 'Material removido',

                // O berço não se conta em peças: o que descreve o tamanho dele
                // é a grade, e é ela que a bancada precisa ler.
                'size' => $papel === ComponentRole::Cradle
                    ? $this->descreveBerco($quote)
                    : 'unidade',

                /*
                 * Um berço por caixa. A quantidade da ferragem vem do cadastro
                 * do orçamento (quatro ímãs), e a fração existe porque fita de
                 * cetim é comprada por peça e consumida em metro e meio.
                 */
                'per_unit' => $componente->quantity ?? 1.0,
                'total' => ($componente->quantity ?? 1.0) * $quote->quantity,
            ];
        }

        return $linhas;
    }

    /** "Espuma · grade 3 × 4 · 65% da altura" — o berço como a bancada o monta. */
    private function descreveBerco(Quote $quote): string
    {
        // O recorte é o produto mais a folga: é a medida que a bancada corta.
        $recortes = array_map(function (array $n): string {
            $medida = fn (string $lado): float => round($n[$lado] + $n['clearance_mm'], 1);

            return trim(($n['name'] ?? '').' ').' '.($n['shape'] === 'circle'
                ? sprintf('⌀ %s mm', $medida('width_mm'))
                : sprintf('%s × %s mm', $medida('width_mm'), $medida('depth_mm')));
        }, $quote->cradle_layout['niches'] ?? []);

        $partes = array_filter([
            $quote->cradle_type?->label(),

            $recortes === [] ? null : 'recortes: '.implode(', ', array_map('trim', $recortes)),

            $recortes === [] && $quote->cradle_rows !== null && $quote->cradle_columns !== null
                ? sprintf('grade %d × %d', $quote->cradle_rows, $quote->cradle_columns)
                : null,

            $quote->cradle_height_ratio !== null
                ? sprintf('%d%% da altura', (int) round($quote->cradle_height_ratio * 100))
                : null,
        ]);

        return $partes === [] ? 'sem parâmetros' : implode(' · ', $partes);
    }
}
