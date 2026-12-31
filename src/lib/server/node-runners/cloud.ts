// Runs AWS, Google Cloud and Azure nodes.
import type { AwsConfig, AzureConfig, GcpConfig } from "#lib/common/types.ts";
import type { NodeResult } from "#lib/server/engine/types.ts";
import type { NodeRun, RunnersOf } from "#lib/server/node-runners/types.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import { runAws } from "#lib/server/nodes/cloud/aws.ts";
import { runAzure } from "#lib/server/nodes/cloud/azure.ts";
import { runGcp } from "#lib/server/nodes/cloud/gcp.ts";

async function runAwsNode(
  config: AwsConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const result = await runAws({
    config,
    key: fill(config.key),
    content: fill(config.content),
    input,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runGcpNode(
  config: GcpConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const filled = { object: fill(config.object), content: fill(config.content), url: fill(config.url) };
  const result = await runGcp({
    config,
    filled,
    input,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

async function runAzureNode(
  config: AzureConfig,
  run: NodeRun,
): Promise<NodeResult> {
  const { input, signal, fill } = run;
  const filled = { blob: fill(config.blob), content: fill(config.content), url: fill(config.url) };
  const result = await runAzure({
    config,
    filled,
    input,
    signal,
    policy: networkPolicy(),
  });

  return { output: result.text, meta: result.meta };
}

export const cloudRunners: RunnersOf<"aws" | "gcp" | "azure"> = {
  aws: runAwsNode,
  gcp: runGcpNode,
  azure: runAzureNode,
};
