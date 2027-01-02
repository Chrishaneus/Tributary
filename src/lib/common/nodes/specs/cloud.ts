// AWS, Google Cloud and Azure.
import {
  FILE_ENCODINGS,
  AWS_REGION,
  S3_BUCKET,
  SQS_QUEUE_URL,
  CLOUD_ENDPOINT,
  GCS_BUCKET,
  PUBSUB_TOPIC,
  AZURE_CONTAINER,
  SERVICE_BUS_QUEUE,
} from "#lib/common/constants";
import type {
  AwsConfig,
  AzureConfig,
  GcpConfig,
  Report,
} from "#lib/common/types";
import type { SpecsOf } from "#lib/common/nodes/specs/types.ts";
import { required, secretName } from "#lib/common/validation/setting-checks.ts";

function checkAws(
  config: AwsConfig,
  at: Report,
): void {
  if (!AWS_REGION.test(config.region.trim())) {
    at("error", "Enter the region, such as us-east-1.");
  }

  const keySecrets = [
    ["access key", config.accessKeySecret],
    ["secret key", config.secretKeySecret],
  ];
  for (const [label, name] of keySecrets) {
    secretName(label, name, at);
  }

  if (config.sessionTokenSecret) {
    secretName("session token", config.sessionTokenSecret, at);
  }

  if (config.endpoint.trim() && !CLOUD_ENDPOINT.test(config.endpoint.trim())) {
    at("error", "The endpoint must be an http:// or https:// address.");
  }

  if (config.action.startsWith("s3-")) {
    if (!S3_BUCKET.test(config.bucket.trim())) {
      at("error", "Enter the bucket's name: 3 to 63 lowercase letters, digits, dots and dashes.");
    }

    if (config.action !== "s3-list" && !config.key.trim()) {
      at("error", "Enter the object's key, such as reports/today.csv.");
    }

    if (config.key.startsWith("/")) {
      at("warning", "S3 keys don't usually start with /; this one makes a folder with no name.");
    }
  }

  if (config.action === "lambda-invoke" && !config.functionName.trim()) {
    at("error", "Enter the function's name or ARN.");
  }

  if (config.action === "sqs-send") {
    if (!SQS_QUEUE_URL.test(config.queueUrl.trim())) {
      at("error", "Enter the queue's URL, such as https://sqs.us-east-1.amazonaws.com/123456789012/orders.");
    }

    required(config.content, "Enter the message.", at);
  }
}

function checkGcp(
  config: GcpConfig,
  at: Report,
): void {
  secretName("key", config.keySecret, at);

  if (config.endpoint.trim() && !CLOUD_ENDPOINT.test(config.endpoint.trim())) {
    at("error", "The endpoint must be an http:// or https:// address.");
  }

  if (config.action.startsWith("gcs-")) {
    if (!GCS_BUCKET.test(config.bucket.trim())) {
      at("error", "Enter the bucket's name: lowercase letters, digits, dots, dashes and _.");
    }

    if (config.action !== "gcs-list" && !config.object.trim()) {
      at("error", "Enter the object's name, such as reports/today.csv.");
    }
  }

  if (config.action === "run-call" && !/^(https:\/\/|\{\{)/.test(config.url.trim())) {
    at("error", "Enter the service's https:// URL, such as https://report-abc123-uc.a.run.app/.");
  }

  if (config.action === "pubsub-publish") {
    if (!PUBSUB_TOPIC.test(config.topic.trim())) {
      at("error", "Enter the topic's name, or projects/<project>/topics/<name>.");
    }

    required(config.content, "Enter the message.", at);
  }
}

function checkAzure(
  config: AzureConfig,
  at: Report,
): void {
  if (config.action.startsWith("blob-")) {
    secretName("storage", config.storageSecret, at);

    if (!AZURE_CONTAINER.test(config.container.trim())) {
      at("error", "Enter the container's name: 3 to 63 lowercase letters, digits and dashes.");
    }

    if (config.action !== "blob-list" && !config.blob.trim()) {
      at("error", "Enter the blob's name, such as reports/today.csv.");
    }
  }

  if (config.action === "function-call") {
    // http:// only on this machine, for trying a function locally.
    if (!/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/]|\{\{)/.test(config.url.trim())) {
      at("error", "Enter the function's https:// URL, such as https://my-app.azurewebsites.net/api/report.");
    }

    if (config.functionKeySecret) {
      secretName("function key", config.functionKeySecret, at);
    }
  }

  if (config.action === "servicebus-send") {
    secretName("Service Bus", config.serviceBusSecret, at);
    if (!SERVICE_BUS_QUEUE.test(config.queue.trim())) {
      at("error", "Enter the queue's name.");
    }

    required(config.content, "Enter the message.", at);
  }
}

export const cloudSpecs: SpecsOf<"aws" | "gcp" | "azure"> = {
  aws: {
    templated: ["key", "content"],
    choices: { action: ["s3-get", "s3-put", "s3-list", "lambda-invoke", "sqs-send"], encoding: FILE_ENCODINGS },
    check: checkAws,
  },
  gcp: {
    templated: ["object", "content", "url"],
    choices: {
      action: ["gcs-get", "gcs-put", "gcs-list", "run-call", "pubsub-publish"],
      method: ["POST", "GET"],
      encoding: FILE_ENCODINGS,
    },
    check: checkGcp,
  },
  azure: {
    templated: ["blob", "content", "url"],
    choices: {
      action: ["blob-get", "blob-put", "blob-list", "function-call", "servicebus-send"],
      method: ["POST", "GET"],
      encoding: FILE_ENCODINGS,
    },
    check: checkAzure,
  },
};
