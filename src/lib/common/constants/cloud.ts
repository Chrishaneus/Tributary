// The names cloud services and networks accept.

/** An AWS region, such as us-east-1 or us-gov-west-1. */
export const AWS_REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

export const S3_BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

/** An SQS queue's URL: any host, then the account's number and the queue's name. */
export const SQS_QUEUE_URL = /^https?:\/\/\S+\/\d+\/[\w.-]+$/;

/** An address to use instead of the cloud's own, such as a local test server's. */
export const CLOUD_ENDPOINT = /^https?:\/\/[^\s/]+(\/\S*)?$/;

export const GCS_BUCKET = /^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/;

/** A Pub/Sub topic's name, alone or as projects/<project>/topics/<name>. */
export const PUBSUB_TOPIC = /^(projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/topics\/)?[A-Za-z][\w.~+%-]{2,254}$/;

/** A blob container's name (no double dashes), or $root. */
export const AZURE_CONTAINER = /^(\$root|[a-z0-9](?!.*--)[a-z0-9-]{1,61}[a-z0-9])$/;

export const SERVICE_BUS_QUEUE = /^[A-Za-z0-9][\w./-]{0,259}$/;
