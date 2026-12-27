<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Enums\CradleType;
use App\Http\Controllers\Controller;
use App\Http\Requests\SimulateQuoteRequest;
use App\Models\CradlePreset;
use App\Models\Material;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * A biblioteca do berço: desenhos e produtos salvos pela empresa.
 *
 * Apagar é de verdade, sem `is_active`: nada aponta para um item daqui, porque
 * o orçamento guarda a própria cópia do desenho.
 */
class CradlePresetController extends Controller
{
    /** A lista inteira, sem página: ela alimenta um seletor. */
    public function index(): JsonResponse
    {
        return response()->json([
            'data' => CradlePreset::query()->orderBy('name')->get()->map($this->comoItem(...)),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $kind = $request->validate([
            'kind' => ['required', Rule::in([CradlePreset::CRADLE, CradlePreset::PRODUCT])],
        ])['kind'];

        $preset = CradlePreset::create(['kind' => $kind, ...$this->validated($request, $kind)]);

        return response()->json(['data' => $this->comoItem($preset)], JsonResponse::HTTP_CREATED);
    }

    public function update(Request $request, CradlePreset $cradlePreset): JsonResponse
    {
        $cradlePreset->update($this->validated($request, $cradlePreset->kind, $cradlePreset));

        return response()->json(['data' => $this->comoItem($cradlePreset)]);
    }

    public function destroy(CradlePreset $cradlePreset): JsonResponse
    {
        $cradlePreset->delete();

        return response()->json(['message' => 'Item removido da biblioteca.']);
    }

    /** @return array<string, mixed> */
    private function comoItem(CradlePreset $preset): array
    {
        return $preset->only(['id', 'kind', 'name', 'data']);
    }

    /** @return array{name: string, data: array<string, mixed>} */
    private function validated(Request $request, string $kind, ?CradlePreset $preset = null): array
    {
        return $request->validate([
            'name' => [
                'required', 'string', 'max:80',
                Rule::unique('cradle_presets', 'name')
                    ->where('tenant_id', $request->user()->tenant_id)
                    ->where('kind', $kind)
                    ->ignore($preset?->id),
            ],
            ...$kind === CradlePreset::PRODUCT ? $this->regrasDoProduto() : $this->regrasDoBerco(),
        ], [
            'name.required' => 'Dê um nome para salvar na biblioteca.',
            'name.unique' => 'Já existe um item com este nome na biblioteca.',
            'data.cradle_layout.niches.required' => 'Desenhe ao menos um recorte antes de salvar o berço.',
        ]);
    }

    /** @return array<string, mixed> */
    private function regrasDoProduto(): array
    {
        return [
            'data' => ['required', 'array:shape,width_mm,depth_mm,clearance_mm'],
            'data.shape' => ['required', 'in:rect,circle'],
            'data.width_mm' => ['required', 'numeric', 'min:1', 'max:3000'],
            'data.depth_mm' => ['required', 'numeric', 'min:1', 'max:3000'],
            'data.clearance_mm' => ['required', 'numeric', 'min:0', 'max:200'],
        ];
    }

    /** @return array<string, mixed> */
    private function regrasDoBerco(): array
    {
        // `Rule::in`, e não `exists`: a consulta crua aceitaria o material de
        // outra empresa. Ver SupplierController.
        $material = ['nullable', 'integer', Rule::in(Material::query()->pluck('id')->all())];

        return [
            'data' => ['required', 'array:cradle_type,cradle_height_ratio,cradle_layout'],
            'data.cradle_type' => [
                'required', Rule::enum(CradleType::class)->except([CradleType::DividerGrid]),
            ],
            'data.cradle_height_ratio' => ['nullable', 'numeric', 'min:0.1', 'max:1'],
            ...SimulateQuoteRequest::cradleLayoutRules('data.cradle_layout', $material),
            'data.cradle_layout.niches' => ['required', 'list', 'max:30'],
        ];
    }
}
