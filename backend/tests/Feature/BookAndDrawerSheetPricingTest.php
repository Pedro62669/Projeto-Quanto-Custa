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
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** Caixa livro e caixa gaveta cobradas por folha: do material à ficha técnica. */
class BookAndDrawerSheetPricingTest extends TestCase
{
    use RefreshDatabase;

    private User $usuario;

    private Material $cinza;

    private Material $papel;

    protected function setUp(): void
    {
        parent::setUp();

        $empresa = Tenant::factory()->completo()->create();
        $this->usuario = User::factory()->create(['tenant_id' => $empresa->id, 'role' => UserRole::Admin]);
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
    private function spec(string $modelo, array $params = [], array $o = []): array
    {
        return [
            'material_id' => $this->cinza->id, 'box_model' => $modelo,
            'width_mm' => 200, 'height_mm' => 60, 'depth_mm' => 150,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30, 'pricing_mode' => 'markup',
            'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            'sheet_params' => $params,
            ...$o,
        ];
    }

    #[Test]
    public function o_livro_paga_as_duas_tampas(): void
    {
        $r = $this->actingAs($this->usuario)->postJson('/api/quotes/simulate', $this->spec('rigid_book'))->assertOk();

        // Na folha de 80 × 100: base 320 × 270 rende 6; tampa 215 × 160 rende 20
        // (4 × 5) e entra duas vezes; lombada 215 × 60 rende 52.
        $this->assertEqualsWithDelta(8.22 * (1 / 6 + 2 / 20 + 1 / 52), $r->json('data.material_cost'), 0.0001);

        $this->postJson('/api/quotes/simulate', $this->spec('rigid_book', ['book_parts' => 4]))
            ->assertUnprocessable()->assertJsonValidationErrors('sheet_params.book_parts');
        $this->postJson('/api/quotes/simulate', $this->spec('rigid_book', ['cover_spine_mm' => 70]))
            ->assertUnprocessable();
    }

    #[Test]
    public function a_ficha_do_livro_diz_a_coifa_e_nao_fala_de_ima(): void
    {
        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec('rigid_book', ['cover_gap_mm' => 7], ['client_name' => 'Ana']))
            ->assertCreated()->json('data.id');

        $gabarito = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk()->json('data.cut_template');
        $notas = implode(' ', $gabarito['notes']);

        $this->assertContains('Tampa — superior e inferior', array_column($gabarito['structure'], 'name'));
        $this->assertStringContainsString('Coifa entre os painéis da tampa: 7 mm', $notas);
        $this->assertStringNotContainsString('POLARIDADE', $notas);
    }

    #[Test]
    public function a_gaveta_paga_as_duas_pecas_e_a_ficha_as_lista(): void
    {
        $r = $this->actingAs($this->usuario)->postJson('/api/quotes/simulate', $this->spec('drawer'))->assertOk();

        // Gaveta 320 × 270 rende 6; gaveteiro 337 × 377 rende 4.
        $this->assertEqualsWithDelta(8.22 * (1 / 6 + 1 / 4), $r->json('data.material_cost'), 0.0001);
        $this->assertGreaterThan(0, $r->json('data.wrap_cost'));

        $this->postJson('/api/quotes/simulate', $this->spec('drawer', ['shell_cut' => 4]))
            ->assertUnprocessable()->assertJsonValidationErrors('sheet_params.shell_cut');

        $id = $this->postJson('/api/quotes', $this->spec('drawer', [], ['client_name' => 'Ana']))
            ->assertCreated()->json('data.id');
        $nomes = array_column(
            $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk()->json('data.cut_template.structure'), 'name',
        );

        $this->assertSame(['Gaveta — papelão', 'Gaveteiro — papelão'], $nomes);
    }

    #[Test]
    public function a_ficha_desenha_o_papelao_com_a_espessura_sem_mudar_o_preco(): void
    {
        $grosso = Material::factory()->create([
            'tenant_id' => $this->usuario->tenant_id, 'grain_direction' => 'none', 'name' => 'Cinza grosso',
            'cost_per_unit' => 10.275, 'thickness_mm' => 3.0, 'sheet_width_mm' => 800, 'sheet_length_mm' => 1000,
        ]);
        $this->actingAs($this->usuario);

        $ficha = function (array $params): array {
            $o = $this->postJson('/api/quotes', $this->spec('drawer', $params, ['client_name' => 'Ana']))->assertCreated();

            return [
                $o->json('data.unit_price'),
                $this->getJson('/api/quotes/'.$o->json('data.id').'/technical-sheet')->assertOk()->json('data.cut_template'),
            ];
        };

        // Gaveteiro no corte 2, com K15 zero: a tira passa da chapa pela espessura
        // do papelão DELE (3,0), e não da do papelão da caixa (1,9).
        $params = ['shell_cut' => 2, 'die_cut_margin_mm' => 0, 'materials' => ['lid_board' => $grosso->id]];
        [$preco, $com] = $ficha($params);
        $this->assertSame(['Gaveta', 'Gaveteiro'], array_column($com['drawings'], 'name'));
        $this->assertEquals([1.9, 3.0], array_column($com['drawings'], 'thickness_mm'));
        $this->assertStringContainsString('Gaveteiro: com a espessura somada', implode(' ', $com['notes']));

        [$precoSem, $sem] = $ficha([...$params, 'thickness_compensation' => 0]);
        $this->assertSame($preco, $precoSem);
        $this->assertEquals([0, 0], array_column($sem['drawings'], 'thickness_mm'));
        $this->assertStringNotContainsString('espessura somada', implode(' ', $sem['notes']));
    }
}
