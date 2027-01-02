import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  loadModels,
  loadProviders,
  modelListFor,
  providers,
} from "#lib/client/state/model-list.svelte.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

const reply = (
  data: unknown,
  status = 200,
) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("provider and model lists", () => {
  it("try again after a failed load, and say why it failed", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    fetch.mockResolvedValueOnce(reply({ message: "The providers file isn't valid JSON." }, 500));
    await loadProviders();
    expect(providers.loaded).toBe(false);
    expect(providers.error).toBe("Couldn't load the providers: The providers file isn't valid JSON.");

    const list = [
      { id: "anthropic", kind: "anthropic", label: "Claude API", builtin: true, claude: true, features: {} },
    ];

    fetch.mockResolvedValueOnce(
      reply({
        default: "",
        resolvedDefault: "anthropic",
        providers: list,
      }),
    );
    await loadProviders();
    expect(providers).toMatchObject({
      loaded: true,
      error: "",
      resolvedDefault: "anthropic",
    });

    fetch.mockResolvedValueOnce(reply({ message: "busy" }, 503));
    await loadModels("ollama");
    fetch.mockResolvedValueOnce(
      reply({
        models: [{ id: "llama3.3", label: "llama3.3" }],
        source: "api",
      }),
    );
    await loadModels("ollama");
    expect(modelListFor("ollama").models.map((model) => model.id)).toEqual(["llama3.3"]);
  });
});
