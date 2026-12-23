import { BUILTIN_MODELS, type ModelList } from "#lib/common/models.ts";
import { DEFAULT_MODEL } from "#lib/common/node-catalog.ts";

/** Models offered in Claude node settings. Starts with the built-in list until the server answers. */
export const modelList: ModelList = $state({ models: BUILTIN_MODELS, source: "builtin" });

/**
 * The defaults a node's empty model falls back to: the open workflow's default model, then the
 * server's (DEFAULT_CLAUDE_MODEL). The editor keeps these up to date.
 */
export const modelDefaults = $state({ workflow: "", server: DEFAULT_MODEL });

/** The model a node with `model` runs with. */
export const effectiveModel = (model: string) => model.trim() || modelDefaults.workflow.trim() || modelDefaults.server;

/** What the list says about a model, if it's on it. */
export const modelInfo = (id: string) => modelList.models.find((m) => m.id === id);

/** A model's name from the list, or its id. */
export const modelLabel = (id: string) => modelList.models.find((m) => m.id === id)?.label ?? id;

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
