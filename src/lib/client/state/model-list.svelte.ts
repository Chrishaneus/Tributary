import { BUILTIN_MODELS, DEFAULT_MODEL } from "#lib/common/constants";
import type { ModelList, ModelOption } from "#lib/common/types";
import { featuresOf, type ProviderSummary } from "#lib/common/providers";

const builtin = (
  id: string,
  kind: ProviderSummary["kind"],
): ProviderSummary => ({
  id,
  kind,
  label: id === "anthropic" ? "Claude API" : "Claude Code login",
  builtin: true,
  claude: true,
  features: featuresOf({ kind }),
});

/** The providers set up (Settings › Providers), and the one nodes use when they don't choose one. */
export const providers = $state({
  loaded: false,
  /** Why the providers couldn't be loaded, if they couldn't. */
  error: "",
  /** The default chosen in Settings; empty for automatic. */
  default: "",
  /** The provider an empty choice means right now. */
  resolvedDefault: "anthropic",
  list: [builtin("anthropic", "anthropic"), builtin("claude-code", "claude-code")] as ProviderSummary[],
});

/** A node's provider: its own, or the default. */
export const providerOf = (id = "") =>
  providers.list.find((provider) => provider.id === (id.trim() || providers.resolvedDefault));

/** The default provider's models, offered in Claude node settings. Starts with the built-in list. */
export const modelList: ModelList = $state({
  models: BUILTIN_MODELS,
  source: "builtin",
});

/** Other providers' models, by provider id, once fetched. */
const otherLists: Record<string, ModelList> = $state({});

/** A provider's models: the default's are `modelList`. */
export function modelListFor(providerId = ""): ModelList {
  const id = providerId.trim() || providers.resolvedDefault;
  if (id === providers.resolvedDefault) {
    return modelList;
  }

  const provider = providerOf(id);

  return otherLists[id] ?? { models: provider?.claude ? BUILTIN_MODELS : [], source: "builtin" };
}

/** A provider's models when they've been fetched, for the checks. */
export const fetchedModelList = (providerId: string): ModelList | undefined =>
  providerId === providers.resolvedDefault ? modelList : otherLists[providerId];

/**
 * The defaults a node's empty model falls back to: the open workflow's default model, then the
 * server's (DEFAULT_CLAUDE_MODEL). The editor keeps these up to date.
 */
export const modelDefaults = $state({
  workflow: "",
  server: DEFAULT_MODEL,
});

/**
 * The model a node with `model` runs with. On another model maker's provider, its own default stands in
 * for the workflow's and server's Claude models.
 */
export function effectiveModel(
  model: string,
  providerId = "",
): string {
  const provider = providerOf(providerId);
  if (provider && !provider.claude) {
    return model.trim() || provider.defaultModel || "";
  }

  return model.trim() || modelDefaults.workflow.trim() || modelDefaults.server;
}

/** What a provider's list says about a model, if it's on it. */
export const modelInfo = (
  id: string,
  providerId = "",
): ModelOption | undefined => modelListFor(providerId).models.find((model) => model.id === id);

/** A model's name from the list, or its id. */
export const modelLabel = (
  id: string,
  providerId = "",
) => modelInfo(id, providerId)?.label ?? id;

/** The label of a node's empty model choice. */
export const defaultModelLabel = () => `Workflow default (${modelLabel(effectiveModel(""))})`;

let loadingProviders: Promise<void> | undefined;
/** Requests under way or done, by provider: a cache, not state the page shows. */
let loading: Record<string, Promise<void>> = {};

/** A reply's JSON, or an error with the server's message. */
async function jsonOf<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? `${response.status} ${response.statusText}`);
  }

  return response.json() as Promise<T>;
}

/**
 * Fetches the providers once per page load (again after `force`, when Settings changed them). A failed
 * request is forgotten, so the next call tries again; its message is in `providers.error`.
 */
export function loadProviders(force = false): Promise<void> {
  if (force) {
    loadingProviders = undefined;
  }

  loadingProviders ??= fetch("/api/providers")
    .then((response) =>
      jsonOf<{
        default: string;
        resolvedDefault: string;
        providers: ProviderSummary[];
      }>(response),
    )
    .then((data) => {
      const changedDefault = data.resolvedDefault !== providers.resolvedDefault;

      Object.assign(providers, {
        loaded: true,
        error: "",
        default: data.default,
        resolvedDefault: data.resolvedDefault,
        list: data.providers,
      });

      if (changedDefault || force) {
        loading = {};
        for (const key of Object.keys(otherLists)) {
          delete otherLists[key];
        }

        void loadModels();
      }
    })
    .catch((error: Error) => {
      providers.error = `Couldn't load the providers: ${error.message}`;
      loadingProviders = undefined;
    });

  return loadingProviders;
}

/**
 * Fetches a provider's models (the default's when empty) once per page load. A failed request is
 * forgotten, so the next call tries again.
 */
export function loadModels(providerId = ""): Promise<void> {
  void loadProviders();
  const id = providerId.trim();
  const key = id || "__default";
  let pending = loading[key];
  if (!pending) {
    pending = fetch(`/api/models${id ? `?provider=${encodeURIComponent(id)}` : ""}`)
      .then((response) => jsonOf<ModelList>(response))
      .then((list) => {
        if (!id || id === providers.resolvedDefault) {
          if (list.models.length || !providerOf(id)?.claude) {
            Object.assign(modelList, list);
          }
        } else {
          otherLists[id] = list;
        }
      })
      .catch(() => {
        // The built-in list stays in use meanwhile.
        if (loading[key] === pending) {
          delete loading[key];
        }
      });
    loading[key] = pending;
  }

  return pending;
}
