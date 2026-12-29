"use client";

import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { mensagemDeErro } from "@/hooks/useApi";
import { api } from "@/lib/api";
import { habitsOf, matchesDefault } from "@/lib/pricing/sheet-defaults";
import type { SheetParams } from "@/lib/pricing/types";
import { selectIsAdmin, useAccount } from "@/store/useAccount";
import { useQuoteStore } from "@/store/useQuoteStore";

/**
 * Guardar os cortes, revestimentos e margens como o padrão deste modelo.
 *
 * Todos usam o padrão; só o administrador grava, porque ele muda o preço das
 * próximas caixas da empresa inteira.
 */
export function PadraoDaEmpresa() {
  const { modelo, nome, params, padrao, updateSpec, setSheetDefault } = useQuoteStore(
    useShallow((s) => ({
      modelo: s.spec.box_model,
      nome: s.boxModels.find((m) => m.value === s.spec.box_model)?.label ?? "este modelo",
      params: s.spec.sheet_params,
      padrao: s.sheetDefaults[s.spec.box_model],
      updateSpec: s.updateSpec,
      setSheetDefault: s.setSheetDefault,
    })),
  );
  const admin = useAccount(selectIsAdmin);
  const [gravando, setGravando] = useState(false);

  if (!padrao && !admin) return null;

  const igual = padrao !== undefined && matchesDefault(modelo, params, padrao);

  const gravar = async (novo: SheetParams | undefined, aviso: string, desfazer?: () => void) => {
    setGravando(true);
    try {
      await (novo
        ? api.costs.saveSheetDefault(modelo, novo)
        : api.costs.removeSheetDefault(modelo));
      setSheetDefault(modelo, novo);
      toast.success(aviso, desfazer && { duration: 10_000, action: { label: "Desfazer", onClick: desfazer } });
    } catch (erro) {
      toast.error(mensagemDeErro(erro));
    } finally {
      setGravando(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-dashed p-3">
      <h3 className="text-xs font-semibold">Padrão da empresa</h3>
      <p className="text-xs text-muted-foreground" role="status">
        {!padrao
          ? "Guarde os cortes, revestimentos e margens acima para as próximas caixas deste modelo já abrirem assim."
          : igual
            ? "Esta caixa usa o padrão da empresa para este modelo."
            : "Esta caixa está diferente do padrão da empresa."}
      </p>

      <div className="flex flex-wrap gap-2 empty:hidden">
        {padrao && !igual && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => updateSpec({ sheet_params: { ...params, ...padrao } })}
          >
            Usar o padrão
          </Button>
        )}
        {admin && !igual && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={gravando}
            onClick={() =>
              void gravar(habitsOf(modelo, params), `Padrão salvo: ${nome}. Orçamentos já feitos não mudam.`)
            }
          >
            {padrao ? "Trocar o padrão por estas escolhas" : "Salvar como padrão"}
          </Button>
        )}
        {admin && padrao && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={gravando}
            onClick={() =>
              void gravar(undefined, `Padrão removido: ${nome}`, () => void gravar(padrao, `Padrão de volta: ${nome}`))
            }
          >
            Remover o padrão
          </Button>
        )}
      </div>
    </div>
  );
}
