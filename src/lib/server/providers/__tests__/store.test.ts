import {
  readFile,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

const { providerProblems } = await import("#lib/common/providers/validation.ts");
const { forgetProviders, readProviders } = await import("#lib/server/providers/store.ts");
const { defaultProviderId, providerSummaries, resolveProvider } = await import("#lib/server/providers/resolve.ts");
const { listModelsFor } = await import("#lib/server/providers/models.ts");
const { temporaryProviders } = await import("#lib/testing/providers.ts");

const save = temporaryProviders();

describe("provider settings", () => {
  it("reads the file again when another process of the app changed it", async () => {
    const entry = (id: string) => ({ id, kind: "bedrock" as const, region: "us-east-1" });

    await save([entry("first")]);
    expect((await readProviders()).providers.map(({ id }) => id)).toEqual(["first"]);

    // Within the same moment, so the file's time is the same.
    const file = process.env.PROVIDERS_CONFIG!;
    const { atime, mtime } = await stat(file);

    await utimes(file, atime, mtime);
    await readProviders();
    await writeFile(file, JSON.stringify({ providers: [entry("first"), entry("second")] }));
    await utimes(file, atime, mtime);
    expect((await readProviders()).providers.map(({ id }) => id)).toEqual(["first", "second"]);
  });

  it("says what each kind needs", () => {
    expect(
      providerProblems({
        id: "Bad Name",
        kind: "bedrock",
        label: "",
      }),
    ).toEqual([
      "The name may only contain lowercase letters, digits and dashes.",
      "Enter the AWS region, such as us-east-1.",
    ]);
    expect(
      providerProblems({
        id: "anthropic",
        kind: "openai",
        label: "",
        baseUrl: "localhost:11434",
      }),
    ).toEqual([
      '"anthropic" is a built-in provider.',
      "Enter the API's address, such as https://api.openai.com/v1.",
      "Enter the model nodes use when they don't choose one.",
    ]);
    expect(
      providerProblems({
        id: "aws",
        kind: "bedrock",
        label: "",
        region: "us-east-1",
        awsAccessKeySecret: "AWS_KEY",
      }),
    ).toEqual(["Give both AWS key secrets, or neither to use the usual AWS credentials."]);
    expect(
      providerProblems({
        id: "f",
        kind: "foundry",
        label: "",
        apiKeySecret: "my key",
      }),
    ).toEqual([
      "The API key secret name may only contain letters, digits and _.",
      "Enter the Foundry resource's name, or the deployment's address.",
    ]);
    expect(
      providerProblems({
        id: "v",
        kind: "vertex",
        label: "",
        projectId: "p",
        region: "global",
      }),
    ).toEqual([]);
    expect(
      providerProblems({
        id: "v",
        kind: "vertex",
        label: "",
        projectId: "p",
        region: "global",
        refusalFallback: "opus 4",
      }),
    ).toEqual(['The fallback model "opus 4" isn\'t a model id.']);
  });

  it("keeps providers in a file only its owner can read, with names of secrets only", async () => {
    await save(
      [
        { id: "ollama", kind: "openai", baseUrl: "http://localhost:11434/v1", defaultModel: "llama3.3" },
        {
          id: "aws",
          kind: "bedrock",
          region: "us-east-1",
          refusalFallback: "off",
          extraModels: ["us.anthropic.claude-opus-5-5", " "],
        },
      ],
      "ollama",
    );

    const file = process.env.PROVIDERS_CONFIG!;

    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      default: "ollama",
      providers: [
        { id: "ollama", kind: "openai", label: "", baseUrl: "http://localhost:11434/v1", defaultModel: "llama3.3" },
        {
          id: "aws",
          kind: "bedrock",
          label: "",
          region: "us-east-1",
          refusalFallback: "off",
          extraModels: ["us.anthropic.claude-opus-5-5"],
        },
      ],
    });

    expect(await defaultProviderId()).toBe("ollama");
    expect((await resolveProvider("aws")).region).toBe("us-east-1");
    expect((await resolveProvider("")).id).toBe("ollama");
  });

  it("refuses a duplicate name, a default that isn't set up, and a broken file", async () => {
    await expect(save([{ id: "a", kind: "gemini", apiKeySecret: "K", defaultModel: "m" }], "nope")).rejects.toThrow(
      'The default provider "nope" isn\'t set up.',
    );
    await expect(
      save([
        { id: "a", kind: "gemini", apiKeySecret: "K", defaultModel: "m" },
        { id: "a", kind: "gemini", apiKeySecret: "K", defaultModel: "m" },
      ]),
    ).rejects.toThrow('There\'s already a provider named "a".');
    await writeFile(process.env.PROVIDERS_CONFIG!, "{nope");
    forgetProviders();
    await expect(readProviders()).rejects.toThrow("isn't valid JSON");
  });

  it("uses the Claude API by default, and says when a node's provider is gone", async () => {
    expect(await defaultProviderId()).toBe("anthropic");
    await expect(resolveProvider("removed")).rejects.toThrow('The provider "removed" isn\'t set up.');

    const { providers } = await providerSummaries();

    expect(providers.map((provider) => [provider.id, provider.claude, provider.features.webFetch])).toEqual([
      ["anthropic", true, true],
      ["claude-code", true, true],
    ]);
  });

  it("offers the clouds the built-in Claude models with the web tools each has, plus added ones", async () => {
    await save([
      { id: "aws", kind: "bedrock", region: "us-east-1" },
      { id: "az", kind: "foundry", resource: "acme", apiKeySecret: "K", extraModels: ["my-opus-deployment"] },
    ]);

    const bedrock = await listModelsFor(await resolveProvider("aws"));

    expect(bedrock.models.find((model) => model.id === "claude-opus-5-5")?.webTools).toBe(false);

    const foundry = await listModelsFor(await resolveProvider("az"));

    expect(foundry.models.find((model) => model.id === "claude-opus-5-5")?.webTools).toBe(true);
    expect(foundry.models.at(-1)).toEqual({
      id: "my-opus-deployment",
      label: "my-opus-deployment",
    });
  });
});
