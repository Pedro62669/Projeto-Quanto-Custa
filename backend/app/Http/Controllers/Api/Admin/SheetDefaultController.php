<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\Admin;

use App\Enums\BoxModel;
use App\Http\Controllers\Controller;
use App\Http\Requests\SimulateQuoteRequest;
use App\Models\SheetDefault;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Os padrões de fabricação da empresa, por modelo de caixa.
 *
 * Só o administrador grava: o padrão muda o preço das próximas caixas de todo
 * mundo. A leitura vai em /pricing/parameters, com o resto da calculadora.
 */
class SheetDefaultController extends Controller
{
    public function update(Request $request, BoxModel $boxModel): JsonResponse
    {
        abort_unless($boxModel->usesSheetPieces(), JsonResponse::HTTP_NOT_FOUND);

        $regras = SimulateQuoteRequest::sheetHabitRules('params');
        $chaves = array_map(fn (string $c): string => substr($c, strlen('params.')), array_keys($regras));

        $params = $request->validate([
            'params' => ['required', 'array:'.implode(',', $chaves)],
            ...$regras,
        ])['params'];

        $padrao = SheetDefault::updateOrCreate(
            ['box_model' => $boxModel],
            // Nulo é "sem escolha": não há o que guardar.
            ['params' => array_filter($params, fn (mixed $v): bool => $v !== null)],
        );

        return response()->json(['data' => $padrao->only(['box_model', 'params'])]);
    }

    public function destroy(BoxModel $boxModel): JsonResponse
    {
        SheetDefault::query()->where('box_model', $boxModel)->get()->each->delete();

        return response()->json(['message' => 'Padrão removido.']);
    }
}
