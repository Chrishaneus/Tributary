import { BUILTIN_MODELS, type ModelList } from "#lib/shared/models.ts";

/** Models offered in Claude node settings. Starts with the built-in list until the server answers. */
export const modelList: ModelList = $state({ models: BUILTIN_MODELS, source: "builtin" });

let loading: Promise<void> | undefined;

/** Fetches the model list once per page load. */
export function loadModels(): Promise<void> {
  loading ??= fetch("/api/models")
    .then((res) => (res.ok ? (res.json() as Promise<ModelList>) : undefined))
    .then((list) => {
      if (list?.models.length) Object.assign(modelList, list);
    })
    .catch(() => {});
  return loading;
}
