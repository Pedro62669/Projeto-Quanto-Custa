<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\MaterialType;
use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Collection;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** O berço desenhado, do preço por peça à ficha técnica. */
class CradlePiecesPricingTest extends TestCase
{
    use RefreshDatabase;

    private Material $cinza;

    private Material $papel;

    protected function setUp(): void
    {
        parent::setUp();

        $empresa = Tenant::factory()->completo()->create();
        $this->actingAs(User::factory()->create(['tenant_id' => $empresa->id, 'role' => UserRole::Admin]));
        CostSetting::factory()->create(['tenant_id' => $empresa->id]);

        $comum = ['tenant_id' => $empresa->id, 'grain_direction' => 'none'];

        // R$ 8,22 a folha de 80 × 100 e R$ 6,336 a de 66 × 96.
        $this->cinza = Material::factory()->create([
            ...$comum, 'name' => 'Cinza', 'cost_per_unit' => 10.275, 'thickness_mm' => 1.9,
            'sheet_width_mm' => 800, 'sheet_length_mm' => 1000,
        ]);
        $this->papel = Material::factory()->create([
            ...$comum, 'name' => 'Papel', 'type' => MaterialType::Paper, 'cost_per_unit' => 10.0,
            'sheet_width_mm' => 660, 'sheet_length_mm' => 960,
        ]);
    }

    /** @return array<string, mixed> */
    private function spec(array $layout = [], array $o = []): array
    {
        return [
            'material_id' => $this->cinza->id, 'box_model' => 'rigid_telescopic',
            'width_mm' => 202, 'height_mm' => 30, 'depth_mm' => 152,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30, 'pricing_mode' => 'markup',
            'components' => [
                ['material_id' => $this->papel->id, 'role' => 'wrap'],
                ['material_id' => $this->cinza->id, 'role' => 'cradle'],
            ],
            'cradle_type' => 'board_niche',
            'cradle_layout' => [
                'niches' => [[
                    'id' => 'a', 'name' => 'Vela', 'shape' => 'rect',
                    'width_mm' => 55, 'depth_mm' => 115, 'clearance_mm' => 5, 'x_mm' => 0, 'y_mm' => 0,
                ]],
                ...$layout,
            ],
            ...$o,
        ];
    }

    private function linhas(array $spec): Collection
    {
        return collect($this->postJson('/api/quotes/simulate', $spec)->assertOk()->json('data.cradle_lines'))->keyBy('key');
    }

    #[Test]
    public function cada_peca_paga_a_parte_da_folha_que_usa(): void
    {
        $r = $this->postJson('/api/quotes/simulate', $this->spec())->assertOk();

        // Base 290 × 240: 12 no cinza (4 × 3 girada) e 8 no papel (2 × 4 girada: 9 não cabem).
        // Nicho 150 × 210: 30 no cinza (5 × 6, sem girar 5 × 4) e 18 no papel.
        $linhas = collect($r->json('data.cradle_lines'));
        foreach ($linhas as $l) {
            $folha = $l['role'] === 'structure' ? 8.22 : 6.336;
            $this->assertEqualsWithDelta($folha / $l['per_sheet'], $l['cost_per_box'], 0.0001, $l['key']);
        }

        $this->assertCount(4, $linhas);
        $this->assertEqualsWithDelta($linhas->sum('cost_per_box'), $r->json('data.cradle_cost'), 0.0003);
    }

    #[Test]
    public function o_percentual_de_perda_nao_entra_e_o_custo_da_caixa_nao_muda(): void
    {
        $sem = $this->postJson('/api/quotes/simulate', $this->spec([], ['cradle_layout' => null, 'waste_percent' => 0]))->assertOk();
        $a = $this->postJson('/api/quotes/simulate', $this->spec([], ['waste_percent' => 0]))->assertOk();
        $b = $this->postJson('/api/quotes/simulate', $this->spec([], ['waste_percent' => 40]))->assertOk();

        $this->assertSame($a->json('data.cradle_cost'), $b->json('data.cradle_cost'));
        $this->assertSame($sem->json('data.material_cost'), $a->json('data.material_cost'));
        $this->assertSame($sem->json('data.wrap_cost'), $a->json('data.wrap_cost'));
        $this->assertSame([], $sem->json('data.cradle_lines'));
    }

    #[Test]
    public function a_peca_pode_sair_ou_ter_outro_material(): void
    {
        $spec = $this->spec(['base_lining_material_id' => null, 'base_board_material_id' => $this->papel->id]);
        $spec['cradle_layout']['niches'][0]['lining_material_id'] = null;
        $linhas = $this->linhas($spec);

        $this->assertFalse($linhas['cradle_base_lining']['priced']);
        $this->assertFalse($linhas['cradle_niche_1_lining']['priced']);
        $this->assertEqualsWithDelta(
            6.336 / $linhas['cradle_base_board']['per_sheet'], $linhas['cradle_base_board']['cost_per_box'], 0.0001,
        );
    }

    #[Test]
    public function material_de_outra_empresa_nao_entra(): void
    {
        // Criado com alguém logado, o material seria carimbado com a empresa dele.
        $alheio = Material::factory()->create();
        Material::whereKey($alheio->id)->update(['tenant_id' => Tenant::factory()->create()->id]);

        $this->postJson('/api/quotes/simulate', $this->spec(['base_board_material_id' => $alheio->id]))->assertNotFound();
    }

    #[Test]
    public function vale_tambem_na_caixa_que_nao_sai_por_folha(): void
    {
        $linhas = $this->linhas($this->spec([], ['box_model' => 'rsc']));

        $this->assertTrue($linhas['cradle_base_board']['priced']);
        // Caixa de envio não tem revestimento: o forro só entra escolhido.
        $this->assertFalse($linhas['cradle_base_lining']['priced']);
    }

    #[Test]
    public function a_ficha_tecnica_manda_cortar_as_pecas_do_berco(): void
    {
        foreach (['rigid_telescopic', 'rsc'] as $modelo) {
            $id = $this->postJson('/api/quotes', $this->spec([], ['client_name' => 'Ana', 'box_model' => $modelo]))
                ->assertCreated()->json('data.id');
            $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk()
                ->assertJsonPath('data.specification.has_cradle_drawing', true);

            $this->assertContains('Nicho 1 (Vela) — papelão', collect($ficha->json('data.cut_template.cradle'))->pluck('name'), $modelo);
            $this->assertContains('Nicho 1 (Vela) — papelão', collect($ficha->json('data.picking_list'))->pluck('piece'), $modelo);
            $this->assertStringContainsString('Nicho 1 (Vela)', json_encode($ficha->json('data.cutting_plan.by_material'), JSON_UNESCAPED_UNICODE), $modelo);
        }
    }
}
