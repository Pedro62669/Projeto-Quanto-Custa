<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\MaterialType;
use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Quote;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** Caixa ímã cobrada por folha: do material cadastrado à ficha técnica. */
class MagnetBoxSheetPricingTest extends TestCase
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
    private function spec(array $params = [], array $o = []): array
    {
        return [
            'material_id' => $this->cinza->id, 'box_model' => 'rigid_magnet',
            'width_mm' => 200, 'height_mm' => 60, 'depth_mm' => 150,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30, 'pricing_mode' => 'markup',
            'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            'sheet_params' => $params,
            ...$o,
        ];
    }

    #[Test]
    public function cada_painel_paga_a_parte_da_folha_que_usa(): void
    {
        $r = $this->actingAs($this->usuario)->postJson('/api/quotes/simulate', $this->spec())->assertOk();
        $linhas = collect($r->json('data.sheet_lines'))->keyBy('key');

        // Na folha de 80 × 100: base 320 × 270 rende 6 (deitada); fecho 215 × 30
        // rende 104 (4 × 26); tampas 215 × 156 rendem 20 (4 × 5); lombada 52.
        $this->assertSame(
            [6, 104, 20, 52, 20],
            $linhas->only(['base_board', 'cover_closure_board', 'cover_top_board', 'cover_spine_board', 'cover_bottom_board'])
                ->pluck('per_sheet')->all(),
        );
        $this->assertEqualsWithDelta(
            8.22 * (1 / 6 + 1 / 104 + 1 / 20 + 1 / 52 + 1 / 20), $r->json('data.material_cost'), 0.0001,
        );
        $this->assertSame(0, $r->json('data.hardware_cost'));
    }

    #[Test]
    public function mais_partes_na_tampa_custam_mais(): void
    {
        $custo = fn (int $n) => $this->actingAs($this->usuario)
            ->postJson('/api/quotes/simulate', $this->spec(['cover_parts' => $n]))
            ->assertOk()->json('data.material_cost');

        $this->assertGreaterThan($custo(3), $custo(4));
        $this->assertGreaterThan($custo(4), $custo(5));
    }

    #[Test]
    public function partes_fora_do_documento_e_lombada_alta_sao_recusadas(): void
    {
        $this->actingAs($this->usuario)
            ->postJson('/api/quotes/simulate', $this->spec(['cover_parts' => 6]))
            ->assertUnprocessable()->assertJsonValidationErrors('sheet_params.cover_parts');

        $this->postJson('/api/quotes/simulate', $this->spec(['cover_spine_mm' => 70]))
            ->assertUnprocessable()
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'A lombada (70 mm)'));
    }

    #[Test]
    public function a_ficha_corta_os_paineis_vendidos_e_lembra_do_ima(): void
    {
        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec(['cover_parts' => 5, 'cover_gap_mm' => 7], ['client_name' => 'Ana']))
            ->assertCreated()->json('data.id');

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();
        $nomes = collect($ficha->json('data.cut_template.structure'))->pluck('name');

        $this->assertContains('Tampa — fecho inferior', $nomes);
        $this->assertContains('Tampa — guarda', collect($ficha->json('data.cut_template.wrap'))->pluck('name'));

        $notas = implode(' ', $ficha->json('data.cut_template.notes'));
        $this->assertStringContainsString('Coifa entre os painéis da tampa: 7 mm', $notas);
        $this->assertStringContainsString('CONFERIR A POLARIDADE', $notas);
    }

    #[Test]
    public function a_ficha_do_que_foi_vendido_antes_nao_muda(): void
    {
        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([], ['client_name' => 'Ana']))->json('data.id');

        $quote = Quote::query()->findOrFail($id);
        $snapshot = $quote->pricing_snapshot;
        unset($snapshot['breakdown']['sheet_lines'], $snapshot['sheet_materials']);
        $quote->forceFill(['pricing_snapshot' => $snapshot])->save();

        $nomes = collect($this->getJson("/api/quotes/{$id}/technical-sheet")->json('data.cut_template.structure'))->pluck('name');

        $this->assertContains('Contracapa', $nomes);
        $this->assertContains('Aba do fecho magnético', $nomes);
    }
}
