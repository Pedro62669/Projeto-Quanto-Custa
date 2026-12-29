<?php

declare(strict_types=1);

namespace App\Http\Requests;

use App\Enums\BoxModel;
use App\Enums\ComponentRole;
use App\Enums\CradleType;
use App\Services\Pricing\BookBoxPieces;
use App\Services\Pricing\CollarBoxPieces;
use App\Services\Pricing\DrawerBoxPieces;
use App\Services\Pricing\ElevationPlatePieces;
use App\Services\Pricing\ExtraLines;
use App\Services\Pricing\FoldableBoxPieces;
use App\Services\Pricing\LiftOffLidPieces;
use App\Services\Pricing\MagnetBoxPieces;
use App\Services\Pricing\RoundBoxPieces;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Validação da simulação (cálculo sem persistir).
 *
 * Repare no que NÃO está aqui: nenhum campo de custo ou preço. O cliente envia
 * apenas a especificação; todo valor monetário é derivado no servidor. Aceitar
 * um preço vindo do frontend seria confiar no navegador para definir quanto a
 * empresa cobra.
 */
class SimulateQuoteRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user() !== null;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'material_id' => ['required', 'integer', Rule::exists('materials', 'id')->where('is_active', true)],

            // Limites físicos: abaixo de 10mm não há caixa; acima de 3m não há
            // chapa. Faixas explícitas evitam áreas absurdas e overflow no 3D.
            'width_mm' => ['required', 'numeric', 'min:10', 'max:3000'],
            'height_mm' => ['required', 'numeric', 'min:10', 'max:3000'],
            'depth_mm' => ['required', 'numeric', 'min:10', 'max:3000'],

            'box_model' => ['nullable', Rule::enum(BoxModel::class)],
            'quantity' => ['nullable', 'integer', 'min:1', 'max:1000000'],

            'waste_percent' => ['nullable', 'numeric', 'min:0', 'max:90'],
            'production_minutes_per_unit' => ['nullable', 'numeric', 'min:0', 'max:600'],
            'profit_margin_percent' => ['nullable', 'numeric', 'min:0', 'max:1000'],
            'pricing_mode' => ['nullable', Rule::in(['markup', 'margin'])],

            /*
             * Medidas da tampa. Omitir (ou enviar null) mantém o cálculo
             * automático a partir da base.
             *
             * gte na largura e na profundidade porque a tampa encaixa POR
             * FORA: uma tampa menor que a base é fisicamente impossível de
             * fechar, e aceitar isso produziria um orçamento de uma peça que
             * não existe. A altura é livre — tampa rasa ou funda é escolha
             * legítima de projeto.
             */
            'lid_width_mm' => ['nullable', 'numeric', 'min:10', 'max:3200', 'gte:width_mm'],
            'lid_depth_mm' => ['nullable', 'numeric', 'min:10', 'max:3200', 'gte:depth_mm'],
            'lid_height_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],

            // Família do colarinho. Se a combinação fecha a caixa é o motor
            // quem diz (collarLayout), com a explicação do que mudar.
            'collar_height_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'neck_height_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],

            /*
             * Modelos cobrados por folha: tipo de corte, de revestimento, as
             * margens do documento e o material de cada peça. As chaves são
             * fechadas (`array:...`) para que um nome errado seja recusado, em
             * vez de ignorado com o preço saindo no padrão.
             */
            'sheet_params' => ['nullable', 'array:materials,base_side_parts,lid_side_parts,'.implode(',', [
                ...array_keys(LiftOffLidPieces::DEFAULTS), ...array_keys(CollarBoxPieces::DEFAULTS), ...CollarBoxPieces::OPTIONAL,
                ...array_keys(MagnetBoxPieces::DEFAULTS), ...MagnetBoxPieces::OPTIONAL,
                ...array_keys(BookBoxPieces::DEFAULTS), ...array_keys(DrawerBoxPieces::DEFAULTS),
                ...array_keys(RoundBoxPieces::DEFAULTS),
                ...array_keys(FoldableBoxPieces::DEFAULTS), ...FoldableBoxPieces::OPTIONAL,
                ...ElevationPlatePieces::PARAMS,
            ])],
            ...self::sheetHabitRules('sheet_params'),

            // As medidas DESTA caixa: colarinho (C4 e C5), fechos (KF1 e KF2) e
            // lombada (KL1) do ímã, formato da redonda (K0), e os fechos (K4 e K5)
            // e a aba (K13) da dobrável, em que fecho inferior zero = não tem.
            'sheet_params.collar_length_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'sheet_params.collar_width_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'sheet_params.cover_closure_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'sheet_params.cover_front_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'sheet_params.cover_spine_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'sheet_params.round_shape' => ['nullable', 'in:round,oval'],
            'sheet_params.fold_closure_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],
            'sheet_params.fold_front_mm' => ['nullable', 'numeric', 'min:0', 'max:3000'],
            'sheet_params.fold_flap_mm' => ['nullable', 'numeric', 'min:1', 'max:3000'],

            // Placa de elevação: medidas (K4 e K5), ou redução (K6), e virada.
            'sheet_params.plate_length_mm' => ['nullable', 'numeric', 'min:0', 'max:3000'],
            'sheet_params.plate_width_mm' => ['nullable', 'numeric', 'min:0', 'max:3000'],
            'sheet_params.plate_reduction_mm' => ['nullable', 'numeric', 'min:0', 'max:3000'],
            'sheet_params.plate_wrap_margin_mm' => ['nullable', 'numeric', 'min:0', 'max:200'],

            // A tira lateral em até 3 partes; em cada uma, quantas vezes entram o
            // comprimento, a largura e a virada (0 a 2, como no documento).
            ...collect(['base_side_parts', 'lid_side_parts'])->flatMap(fn (string $campo): array => [
                "sheet_params.{$campo}" => ['nullable', 'list', 'max:'.LiftOffLidPieces::MAX_SIDE_PARTS],
                "sheet_params.{$campo}.*" => ['array:length,width,margin'],
                "sheet_params.{$campo}.*.length" => ['required', 'integer', 'between:0,2'],
                "sheet_params.{$campo}.*.width" => ['required', 'integer', 'between:0,2'],
                "sheet_params.{$campo}.*.margin" => ['required', 'integer', 'between:0,2'],
            ])->all(),
            'sheet_params.materials' => ['nullable', 'array:'.implode(',', [...LiftOffLidPieces::KEYS, ...CollarBoxPieces::KEYS, ...MagnetBoxPieces::KEYS, ...RoundBoxPieces::KEYS, ...FoldableBoxPieces::KEYS, ...ElevationPlatePieces::KEYS])],
            // Null = a pessoa tirou a peça da caixa.
            'sheet_params.materials.*' => [
                'nullable', 'integer',
                Rule::exists('materials', 'id')->where('is_active', true),
            ],

            /*
             * Lista de materiais — cartonagem rígida e ferragem.
             *
             * `material_id` acima continua sendo a ESTRUTURA (o papelão cinza),
             * e não virou uma linha da lista: manter o campo onde estava é o
             * que permite que todo orçamento, formulário e teste anterior
             * continuem válidos sem uma linha de mudança.
             *
             * A quantidade só faz sentido em ferragem — revestimento é área, e
             * pedir "quantos revestimentos" seria uma pergunta sem resposta.
             */
            'components' => ['nullable', 'array', 'max:20'],
            'components.*.material_id' => [
                'required', 'integer',
                Rule::exists('materials', 'id')->where('is_active', true),
            ],
            'components.*.role' => ['required', Rule::enum(ComponentRole::class)],
            'components.*.quantity' => ['nullable', 'numeric', 'min:0', 'max:10000'],

            /*
             * Parâmetros do berço, quando houver um componente com papel
             * `cradle`. Vivem fora da lista porque descrevem a CONSTRUÇÃO, não
             * o material: a mesma espuma serve a berços de alturas diferentes,
             * e a grade não é propriedade do papelão.
             */
            'cradle_type' => ['nullable', Rule::enum(CradleType::class)],
            'cradle_rows' => ['nullable', 'integer', 'min:1', 'max:20'],
            'cradle_columns' => ['nullable', 'integer', 'min:1', 'max:20'],

            // Fração da altura interna. Abaixo de 10% o berço não segura nada;
            // acima de 100% ele não cabe na caixa.
            'cradle_height_ratio' => ['nullable', 'numeric', 'min:0.1', 'max:1'],

            /*
             * O desenho do berço. Aqui só se confere que são medidas possíveis:
             * recorte fora da base ou sobreposto é aviso na tela, e não recusa,
             * para um desenho pela metade não travar o orçamento.
             */
            ...self::cradleLayoutRules(
                'cradle_layout',
                ['nullable', 'integer', Rule::exists('materials', 'id')->where('is_active', true)],
            ),

            /*
             * As linhas digitadas da ficha. Material e medida podem faltar: a
             * linha fica sem cobrança e a tela diz o que falta, em vez de o
             * orçamento travar no meio da digitação.
             */
            'extra_lines' => ['nullable', 'list', 'max:60'],
            'extra_lines.*' => ['array:id,group,kind,name,material_id,length_mm,width_mm,quantity,model'],
            'extra_lines.*.id' => ['required', 'string', 'max:40', 'distinct'],
            'extra_lines.*.group' => ['required', Rule::in(ExtraLines::GROUPS)],
            'extra_lines.*.kind' => ['required', Rule::in(ExtraLines::KINDS)],
            'extra_lines.*.name' => ['nullable', 'string', 'max:120'],
            'extra_lines.*.material_id' => [
                'nullable', 'integer',
                Rule::exists('materials', 'id')->where('is_active', true),
            ],
            'extra_lines.*.length_mm' => ['nullable', 'numeric', 'min:0', 'max:5000'],
            'extra_lines.*.width_mm' => ['nullable', 'numeric', 'min:0', 'max:5000'],
            // Por caixa. Fração porque uma caixa de envio leva várias.
            'extra_lines.*.quantity' => ['required', 'numeric', 'min:0.01', 'max:10000'],
            'extra_lines.*.model' => ['nullable', 'array:type,length_mm,width_mm,height_mm,margin_mm,top_mm,bottom_mm,times_length,times_width'],
            'extra_lines.*.model.type' => ['required_with:extra_lines.*.model', Rule::in(ExtraLines::MODELS)],
            ...array_fill_keys([
                'extra_lines.*.model.length_mm', 'extra_lines.*.model.width_mm', 'extra_lines.*.model.height_mm',
            ], ['nullable', 'numeric', 'min:0', 'max:3000']),
            ...array_fill_keys([
                'extra_lines.*.model.margin_mm', 'extra_lines.*.model.top_mm', 'extra_lines.*.model.bottom_mm',
            ], ['nullable', 'numeric', 'min:0', 'max:200']),
            ...array_fill_keys([
                'extra_lines.*.model.times_length', 'extra_lines.*.model.times_width',
            ], ['nullable', 'integer', 'in:0,1,2']),

            /*
             * Peças medidas à mão — modelo livre.
             *
             * `required` quando o modelo é `free`: sem peça não há caixa, e um
             * modelo livre vazio produziria um orçamento só de mão de obra —
             * um preço que parece calculado e não descreve nada. O motor também
             * recusa (DomainException), mas errar aqui devolve o campo exato ao
             * formulário em vez de uma mensagem geral.
             *
             * Nos outros modelos as peças são simplesmente descartadas: ver
             * PricingInput::fromValidated().
             */
            'custom_parts' => [
                Rule::requiredIf(fn () => $this->input('box_model') === BoxModel::Free->value),
                'array', 'max:60',
            ],
            'custom_parts.*.material_id' => [
                'required', 'integer',
                Rule::exists('materials', 'id')->where('is_active', true),
            ],
            'custom_parts.*.name' => ['required', 'string', 'max:120'],

            /*
             * Só estrutura e revestimento. Ferragem e berço continuam em
             * `components`, onde já funcionam para qualquer modelo — ímã é
             * contado, não medido, e berço tem parâmetros de construção
             * próprios. Aceitá-los aqui criaria um segundo caminho para o mesmo
             * custo, e os dois divergiriam.
             */
            'custom_parts.*.role' => ['nullable', Rule::in([
                ComponentRole::Structure->value,
                ComponentRole::Wrap->value,
            ])],

            // Mesmos limites físicos das dimensões da caixa: abaixo de 1mm não
            // se corta, acima de 3m não há chapa.
            'custom_parts.*.width_mm' => ['required', 'integer', 'min:1', 'max:3000'],
            'custom_parts.*.length_mm' => ['required', 'integer', 'min:1', 'max:3000'],

            // Por CAIXA, não pelo lote — ver a migration.
            'custom_parts.*.quantity' => ['required', 'integer', 'min:1', 'max:500'],
        ];
    }

    /**
     * As regras do desenho do berço, que a biblioteca também usa.
     *
     * @param  list<mixed>  $material  Como conferir o material próprio de cada peça.
     * @return array<string, mixed>
     */
    public static function cradleLayoutRules(string $campo, array $material): array
    {
        return [
            $campo => ['nullable', 'array:width_mm,depth_mm,margin_mm,spacing_mm,auto,niches,cut_margin_mm,lining_margin_mm,base_board_material_id,base_lining_material_id'],
            "{$campo}.width_mm" => ['nullable', 'numeric', 'min:1', 'max:3000'],
            "{$campo}.depth_mm" => ['nullable', 'numeric', 'min:1', 'max:3000'],
            "{$campo}.margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.spacing_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            // Espaçamento do corte e vinco (ou a aba, no de papel) e virada do forro.
            "{$campo}.cut_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.lining_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            // Material próprio da peça. Ausente = o padrão; null = sem a peça.
            ...array_fill_keys([
                "{$campo}.base_board_material_id", "{$campo}.base_lining_material_id",
                "{$campo}.niches.*.board_material_id", "{$campo}.niches.*.lining_material_id",
            ], $material),
            "{$campo}.auto" => ['nullable', 'boolean'],
            "{$campo}.niches" => ['nullable', 'list', 'max:30'],
            "{$campo}.niches.*" => ['array:id,name,shape,width_mm,depth_mm,clearance_mm,x_mm,y_mm,board_material_id,lining_material_id'],
            "{$campo}.niches.*.id" => ['required', 'string', 'max:40'],
            "{$campo}.niches.*.name" => ['nullable', 'string', 'max:80'],
            "{$campo}.niches.*.shape" => ['required', 'in:rect,circle'],
            "{$campo}.niches.*.width_mm" => ['required', 'numeric', 'min:1', 'max:3000'],
            "{$campo}.niches.*.depth_mm" => ['required', 'numeric', 'min:1', 'max:3000'],
            "{$campo}.niches.*.clearance_mm" => ['required', 'numeric', 'min:0', 'max:200'],
            "{$campo}.niches.*.x_mm" => ['required', 'numeric', 'between:-3000,3000'],
            "{$campo}.niches.*.y_mm" => ['required', 'numeric', 'between:-3000,3000'],
        ];
    }

    /**
     * As escolhas de fabricação: cortes, revestimentos, viradas e folgas.
     *
     * Separadas das medidas da caixa porque a empresa pode guardá-las como padrão
     * de cada modelo. Ver SheetDefaultController.
     *
     * @return array<string, mixed>
     */
    public static function sheetHabitRules(string $campo): array
    {
        return [
            "{$campo}.base_cut" => ['nullable', 'integer', 'in:1,2,3'],
            "{$campo}.thickness_compensation" => ['nullable', 'integer', 'in:0,1'],
            "{$campo}.lid_cut" => ['nullable', 'integer', 'in:1,2,3'],
            "{$campo}.base_wrap" => ['nullable', 'in:split,single'],
            "{$campo}.lid_wrap" => ['nullable', 'in:split,single'],
            "{$campo}.base_lining_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.lid_lining_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.base_wrap_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.lid_wrap_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.lid_extra_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.die_cut_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            // Colarinho: tipo, corte, revestimento, redução (C3) e margem (C6).
            "{$campo}.collar_type" => ['nullable', 'in:board,sides,acetate'],
            "{$campo}.collar_cut" => ['nullable', 'integer', 'in:1,2'],
            "{$campo}.collar_wrap" => ['nullable', 'in:single,split'],
            "{$campo}.collar_reduction_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.collar_wrap_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],

            // Capa da caixa ímã: partes, acréscimos (K7 e K8), virada (K9), coifa (K10) e guarda (K11).
            "{$campo}.cover_parts" => ['nullable', 'integer', 'in:3,4,5'],
            "{$campo}.cover_extra_length_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.cover_extra_top_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.cover_extra_bottom_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.cover_wrap_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.cover_gap_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.cover_guard_reduction_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],

            // Caixa livro: partes da capa (K0) e acréscimo na largura (K8).
            "{$campo}.book_parts" => ['nullable', 'integer', 'in:2,3'],
            "{$campo}.book_extra_width_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],

            // Gaveteiro: corte e quanto ele passa da gaveta (K7C, K7L e K7A).
            "{$campo}.shell_cut" => ['nullable', 'integer', 'in:1,2,3'],
            "{$campo}.shell_extra_length_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.shell_extra_width_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.shell_extra_height_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],

            // Redonda ou oval: virada em dobro (K10 e K13) e margens.
            "{$campo}.round_lid_fold_count" => ['nullable', 'integer', 'in:1,2'],
            "{$campo}.round_base_fold_count" => ['nullable', 'integer', 'in:1,2'],
            "{$campo}.round_lid_fold_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.round_base_fold_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.round_lid_disc_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.round_base_disc_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.round_disc_cut_margin_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.round_board_overlap_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            "{$campo}.round_wrap_overlap_mm" => ['nullable', 'numeric', 'min:0', 'max:200'],
            // K20: o documento não aceita mais de 1 cm.
            "{$campo}.round_collar_thickness_mm" => ['nullable', 'numeric', 'min:0', 'max:10'],

            // Dobrável: estrutura das laterais (K0) e as medidas K7 a K12, K14 e K15.
            "{$campo}.fold_side" => ['nullable', 'in:board,paper'],
            ...collect(array_keys(FoldableBoxPieces::DEFAULTS))->reject(fn (string $c): bool => $c === 'fold_side')
                ->mapWithKeys(fn (string $c): array => ["{$campo}.{$c}" => ['nullable', 'numeric', 'min:0', 'max:200']])->all(),
        ];
    }

    /** @return array<string, string> */
    public function messages(): array
    {
        return [
            'material_id.exists' => 'A matéria-prima selecionada não existe ou está inativa.',
            'components.*.material_id.exists' => 'Um dos materiais da lista não existe ou está inativo.',
            'components.*.role.enum' => 'O papel do material deve ser estrutura, revestimento, revestimento do colarinho, ferragem ou berço.',
            'extra_lines.*.material_id.exists' => 'Um dos itens digitados aponta para um material que não existe ou está inativo.',
            'custom_parts.required' => 'O modelo livre precisa de ao menos uma peça. '
                .'Informe as chapas e folhas que serão cortadas, com medida e quantidade.',
            'custom_parts.*.material_id.exists' => 'Uma das peças aponta para um material que não existe ou está inativo.',
            'custom_parts.*.role.in' => 'A peça só pode ser estrutura ou revestimento. '
                .'Ferragem e berço entram na lista de materiais, não nas peças.',
            'custom_parts.*.name.required' => 'Dê um nome a cada peça — é por ele que a produção vai identificá-la.',
            'lid_width_mm.gte' => 'A tampa encaixa por fora: sua largura não pode ser menor que a da caixa.',
            'lid_depth_mm.gte' => 'A tampa encaixa por fora: sua profundidade não pode ser menor que a da caixa.',
            '*.min' => 'O campo :attribute está abaixo do mínimo permitido.',
            '*.max' => 'O campo :attribute excede o máximo permitido.',
        ];
    }

    /** @return array<string, string> */
    public function attributes(): array
    {
        return [
            'width_mm' => 'largura',
            'height_mm' => 'altura',
            'depth_mm' => 'profundidade',
        ];
    }

    protected function prepareForValidation(): void
    {
        // O modo 'margin' com 100% quebra a fórmula (divisão por zero). O motor
        // também protege, mas rejeitar na borda dá erro 422 legível em vez de 500.
        if ($this->input('pricing_mode') === 'margin') {
            $this->merge(['profit_margin_percent' => min((float) $this->input('profit_margin_percent', 0), 99.0)]);
        }
    }
}
