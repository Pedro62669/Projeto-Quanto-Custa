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

/** Tampa solta cobrada por folha: do material cadastrado à ficha técnica. */
class LiftOffLidSheetPricingTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $empresa;

    private User $usuario;

    private Material $cinza;

    private Material $papel;

    protected function setUp(): void
    {
        parent::setUp();

        $this->empresa = Tenant::factory()->completo()->create();
        $this->usuario = User::factory()->create([
            'tenant_id' => $this->empresa->id, 'role' => UserRole::Admin,
        ]);
        CostSetting::factory()->create(['tenant_id' => $this->empresa->id]);

        // R$ 8,22 a folha de 80 × 100, a do documento.
        $this->cinza = $this->material('Cinza', 10.275, 800, 1000);
        // R$ 6,336 a folha de 66 × 96.
        $this->papel = $this->material('Papel', 10.0, 660, 960, MaterialType::Paper);
    }

    private function material(
        string $nome, float $custo, ?int $largura, ?int $comprimento,
        MaterialType $tipo = MaterialType::Cardboard, ?int $empresa = null,
    ): Material {
        return Material::factory()->create([
            'tenant_id' => $empresa ?? $this->empresa->id,
            'name' => $nome, 'type' => $tipo, 'cost_per_unit' => $custo, 'thickness_mm' => 1.9,
            'sheet_width_mm' => $largura, 'sheet_length_mm' => $comprimento,
            'grain_direction' => 'none',
        ]);
    }

    /** @return array<string, mixed> */
    private function spec(array $o = []): array
    {
        return [
            'material_id' => $this->cinza->id,
            'box_model' => 'rigid_telescopic',
            'width_mm' => 100, 'height_mm' => 60, 'depth_mm' => 100, 'lid_height_mm' => 30,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30,
            'pricing_mode' => 'markup',
            'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            ...$o,
        ];
    }

    private function simula(array $o = [])
    {
        return $this->actingAs($this->usuario)->postJson('/api/quotes/simulate', $this->spec($o));
    }

    #[Test]
    public function o_custo_e_a_parte_usada_de_cada_folha(): void
    {
        $r = $this->simula()->assertOk();
        $linhas = collect($r->json('data.sheet_lines'))->keyBy('key');

        // Base 220 × 220: 3 × 4 = 12 por folha. Tampa 165 × 165: 4 × 6 = 24.
        $this->assertSame(12, $linhas['base_board']['per_sheet']);
        $this->assertSame(24, $linhas['lid_board']['per_sheet']);
        $this->assertEqualsWithDelta(8.22 / 12 + 8.22 / 24, $r->json('data.material_cost'), 0.0001);

        // Forro da tampa 185 × 185: 3 × 5 = 15.
        $this->assertSame(15, $linhas['lid_lining']['per_sheet']);
        $this->assertFalse($linhas['lid_lining']['rotated']);
        $this->assertEqualsWithDelta(
            6.336 * (1 / 8 + 1 / 14 + 1 / 54 + 1 / 15 + 1 / 22 + 1 / 54),
            $r->json('data.wrap_cost'), 0.0001,
        );
    }

    #[Test]
    public function a_perda_percentual_nao_entra_quando_ha_folha(): void
    {
        $this->assertSame(
            $this->simula(['waste_percent' => 0])->json('data.unit_cost'),
            $this->simula(['waste_percent' => 50])->json('data.unit_cost'),
        );
    }

    #[Test]
    public function sem_medida_de_folha_cobra_por_area_e_avisa(): void
    {
        $semFolha = $this->material('Sem folha', 10.0, null, null);
        $r = $this->simula(['material_id' => $semFolha->id])->assertOk();

        $this->assertTrue($r->json('data.sheet_lines.0.by_area'));
        $this->assertEqualsWithDelta(
            (0.22 ** 2 + 0.165 ** 2) * 1.10 * 10, $r->json('data.material_cost'), 0.0001,
        );
    }

    #[Test]
    public function cada_peca_pode_ter_o_proprio_material_ou_sair_da_caixa(): void
    {
        $especial = $this->material('Especial', 100.0, 660, 960, MaterialType::Paper);

        $linhas = collect($this->simula(['sheet_params' => ['materials' => [
            'lid_top' => $especial->id, 'base_lining' => null,
        ]]])->assertOk()->json('data.sheet_lines'))->keyBy('key');

        $this->assertEqualsWithDelta(63.36 / 54, $linhas['lid_top']['cost_per_box'], 0.0001);
        $this->assertFalse($linhas['base_lining']['priced']);
        $this->assertEquals(0, $linhas['base_lining']['cost_per_box']);
    }

    #[Test]
    public function peca_maior_que_a_folha_conta_uma_e_fica_sinalizada(): void
    {
        $lateral = collect($this->simula(['width_mm' => 300, 'depth_mm' => 200])->json('data.sheet_lines'))
            ->firstWhere('key', 'lid_side');

        $this->assertFalse($lateral['fits']);
        $this->assertSame(1, $lateral['per_sheet']);
    }

    #[Test]
    public function dividir_a_tira_lateral_faz_ela_caber(): void
    {
        $parte = ['length' => 1, 'width' => 1, 'margin' => 1];

        $linhas = collect($this->simula([
            'width_mm' => 300, 'depth_mm' => 200,
            'sheet_params' => ['lid_side_parts' => [$parte, $parte]],
        ])->assertOk()->json('data.sheet_lines'))->keyBy('key');

        // 515 × 60: em pé 11 × 1; girada 1 × 16.
        $this->assertTrue($linhas['lid_side_1']['fits']);
        $this->assertSame(16, $linhas['lid_side_1']['per_sheet']);
        $this->assertEqualsWithDelta(6.336 / 16, $linhas['lid_side_2']['cost_per_box'], 0.0001);
    }

    #[Test]
    public function a_divisao_respeita_os_limites_do_documento(): void
    {
        $parte = ['length' => 1, 'width' => 1, 'margin' => 1];

        $this->simula(['sheet_params' => ['base_side_parts' => array_fill(0, 4, $parte)]])->assertUnprocessable();
        $this->simula(['sheet_params' => ['base_side_parts' => [[...$parte, 'length' => 3]]]])->assertUnprocessable();
        $this->simula(['sheet_params' => ['base_side_parts' => [['length' => 1]]]])->assertUnprocessable();
    }

    #[Test]
    public function parametro_desconhecido_e_material_de_outra_empresa_sao_recusados(): void
    {
        // Antes do login: logado, o cadastro iria para a empresa do usuário.
        $alheio = $this->material(
            'Alheio', 1.0, 660, 960, MaterialType::Paper, Tenant::factory()->create()->id,
        );
        $this->assertNotSame($this->empresa->id, $alheio->tenant_id);

        $this->simula(['sheet_params' => ['corte' => 2]])->assertUnprocessable();
        $this->simula(['sheet_params' => ['base_cut' => 4]])->assertUnprocessable();
        $this->simula(['sheet_params' => ['base_cut' => 3, 'lid_cut' => 3]])->assertOk();

        $this->simula(['sheet_params' => ['materials' => ['lid_top' => $alheio->id]]])->assertNotFound();
    }

    #[Test]
    public function o_orcamento_guarda_as_escolhas_e_a_ficha_lista_as_pecas(): void
    {
        $params = ['base_wrap' => 'single', 'materials' => ['lid_lining' => null]];

        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec(['client_name' => 'Ana', 'sheet_params' => $params]))
            ->assertCreated()->json('data.id');

        $this->assertEquals($params, Quote::query()->findOrFail($id)->sheet_params);

        // O papel muda de folha depois da venda: a ficha segue a vendida.
        $this->papel->update(['name' => 'Papel novo']);

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();
        $revestimentos = collect($ficha->json('data.cut_template.wrap'));

        $unico = $revestimentos->firstWhere('name', 'Base — revestimento externo único');
        $this->assertEquals(250, $unico['width_mm']);
        $this->assertSame('Papel', $unico['material']);
        $this->assertNull($revestimentos->firstWhere('name', 'Tampa — revestimento interno'));

        // Peça tirada de propósito não é papel esquecido.
        $this->assertSame([], $ficha->json('data.cutting_plan.warnings'));
        $this->assertCount(2, $ficha->json('data.cutting_plan.by_material'));
    }
}
