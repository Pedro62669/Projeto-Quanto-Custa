<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\MaterialUnit;
use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** As linhas digitadas: entram no preço, são gravadas e chegam à ficha técnica. */
class ExtraLinesPricingTest extends TestCase
{
    use RefreshDatabase;

    private Material $papel;

    private Material $fita;

    protected function setUp(): void
    {
        parent::setUp();

        $empresa = Tenant::factory()->completo()->create();
        $this->actingAs(User::factory()->create(['tenant_id' => $empresa->id, 'role' => UserRole::Admin]));
        CostSetting::factory()->create(['tenant_id' => $empresa->id]);

        $this->papel = Material::factory()->create([
            'tenant_id' => $empresa->id, 'name' => 'Couchê', 'cost_per_unit' => 10.0,
            'sheet_width_mm' => 660, 'sheet_length_mm' => 960,
        ]);
        $this->fita = Material::factory()->hardware(0.85)->create(['tenant_id' => $empresa->id, 'name' => 'Fita de cetim']);
    }

    /** @return array<string, mixed> */
    private function linha(string $id, array $o = []): array
    {
        return [
            'id' => $id, 'group' => 'message', 'kind' => 'paper', 'name' => null,
            'material_id' => $this->papel->id, 'length_mm' => 290, 'width_mm' => 210, 'quantity' => 1, ...$o,
        ];
    }

    /** @return array<string, mixed> */
    private function spec(array $linhas, array $o = []): array
    {
        return [
            'material_id' => $this->papel->id, 'box_model' => 'rsc',
            'width_mm' => 200, 'height_mm' => 100, 'depth_mm' => 150, 'quantity' => 100, 'waste_percent' => 10,
            'extra_lines' => $linhas, ...$o,
        ];
    }

    /** @return list<array<string, mixed>> */
    private function duas(): array
    {
        return [
            $this->linha('a'),
            $this->linha('b', ['group' => 'other', 'kind' => 'other', 'name' => 'Laço', 'material_id' => $this->fita->id, 'length_mm' => null, 'width_mm' => null, 'quantity' => 2]),
        ];
    }

    #[Test]
    public function entram_no_custo_em_qualquer_modelo(): void
    {
        foreach (['rsc', 'rigid_telescopic', 'rigid_basket', 'tube'] as $modelo) {
            $sem = $this->postJson('/api/quotes/simulate', $this->spec([], ['box_model' => $modelo]))->assertOk()->json('data');
            $com = $this->postJson('/api/quotes/simulate', $this->spec($this->duas(), ['box_model' => $modelo]))->assertOk()->json('data');

            // Couchê 6,336 a folha, rende 9; mais dois laços de 0,85.
            $this->assertEqualsWithDelta(6.336 / 9 + 1.70, $com['extra_cost'], 0.0001, $modelo);
            $this->assertEquals(0, $sem['extra_cost'], $modelo);
            $this->assertSame($sem['material_cost'], $com['material_cost'], $modelo);
            $this->assertGreaterThan($sem['unit_cost'] + 2.40, $com['unit_cost'], $modelo);
        }
    }

    #[Test]
    public function o_item_por_peca_com_medida_no_cadastro_e_dividido_como_folha(): void
    {
        $this->fita->update(['sheet_width_mm' => 600, 'sheet_length_mm' => 1000]);
        $l = $this->postJson('/api/quotes/simulate', $this->spec([$this->linha('a', ['material_id' => $this->fita->id, 'length_mm' => 500, 'width_mm' => 300])]))
            ->assertOk()->json('data.extra_lines.0');

        $this->assertSame(4, $l['per_sheet']);
        $this->assertEqualsWithDelta(0.85 / 4, $l['cost_per_box'], 0.0001);
    }

    #[Test]
    public function gravam_reabrem_e_chegam_na_ficha_tecnica(): void
    {
        foreach (['rsc', 'rigid_telescopic'] as $modelo) {
            $linhas = [...$this->duas(), $this->linha('c', ['material_id' => null]), $this->linha('d', ['kind' => 'print'])];
            $r = $this->postJson('/api/quotes', $this->spec($linhas, ['client_name' => 'Ana', 'box_model' => $modelo]))->assertCreated();

            $this->assertEqualsWithDelta(2 * 6.336 / 9 + 1.70, $r->json('data.costs.extra'), 0.0002);
            $this->assertCount(4, $r->json('data.specification.extra_lines'));

            $ficha = $this->getJson('/api/quotes/'.$r->json('data.id').'/technical-sheet')->assertOk();
            $lista = collect($ficha->json('data.picking_list'));
            $laco = $lista->firstWhere('piece', 'Laço (Fita de cetim)');
            $this->assertEquals([2, 200, 'unidade', 'Outros'], [$laco['per_unit'], $laco['total'], $laco['size'], $laco['material_label']]);

            // O papel vai para o corte; a impressão é serviço, e o laço é contado.
            $corte = json_encode($ficha->json('data.cutting_plan.by_material'), JSON_UNESCAPED_UNICODE);
            $this->assertStringContainsString('"Papel"', $corte, $modelo);
            $this->assertStringNotContainsString('Impressão', $corte, $modelo);
            $this->assertStringNotContainsString('Laço', $corte, $modelo);
            $this->assertStringContainsString('está sem material', implode(' ', $ficha->json('data.cutting_plan.warnings')));
        }
    }

    #[Test]
    public function sem_linhas_nada_e_gravado(): void
    {
        $this->postJson('/api/quotes', $this->spec([], ['client_name' => 'Ana']))
            ->assertCreated()->assertJsonPath('data.specification.extra_lines', null);
    }

    #[Test]
    public function recusa_o_que_nao_faz_sentido(): void
    {
        $espuma = Material::factory()->create([
            'tenant_id' => $this->papel->tenant_id, 'cost_unit' => MaterialUnit::CubicMeter, 'cost_per_unit' => 850,
        ]);
        $this->postJson('/api/quotes/simulate', $this->spec([$this->linha('a', ['material_id' => $espuma->id])]))->assertUnprocessable();

        foreach ([['group' => 'xx'], ['kind' => 'xx'], ['quantity' => 0], ['model' => ['type' => 'xx']], ['model' => ['length_mm' => 5]], ['preco' => 3]] as $errado) {
            $this->postJson('/api/quotes/simulate', $this->spec([$this->linha('a', $errado)]))->assertUnprocessable();
        }

        // Duas linhas com o mesmo id trocariam de material entre si.
        $this->postJson('/api/quotes/simulate', $this->spec([$this->linha('a'), $this->linha('a')]))->assertUnprocessable();
    }

    #[Test]
    public function material_de_outra_empresa_nao_entra(): void
    {
        $alheio = Material::factory()->create();
        Material::whereKey($alheio->id)->update(['tenant_id' => Tenant::factory()->create()->id]);

        $this->postJson('/api/quotes/simulate', $this->spec([$this->linha('a', ['material_id' => $alheio->id])]))->assertNotFound();
    }
}
