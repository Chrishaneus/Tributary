import type { Workflow } from "#lib/common/types.ts";

/** Text fields of a node that may contain placeholders. */
export function templatedText(node: Workflow["nodes"][number]): string[] {
  const { data } = node;
  switch (data.kind) {
    case "call":
      return [data.config.input];
    case "embeddings":
      return [data.config.query, data.config.items];
    case "classify":
      return [data.config.text, data.config.instructions, data.config.model];
    case "agent":
      return [data.config.task, data.config.system, data.config.model];
    case "database":
      return [data.config.params];
    case "file":
      return [data.config.path, data.config.content];
    case "aws":
      return [data.config.key, data.config.content];
    case "gcp":
      return [data.config.object, data.config.content, data.config.url];
    case "facebook":
      return [data.config.message, data.config.link, data.config.postId];
    case "instagram":
      return [data.config.mediaUrl, data.config.caption, data.config.mediaId];
    case "reddit":
      return [data.config.title, data.config.text, data.config.url, data.config.thingId];
    case "linkedin":
      return [data.config.text];
    case "tiktok":
      return [data.config.videoUrl, data.config.title];
    case "x":
      return [data.config.text, data.config.replyTo];
    case "whatsapp":
      return [data.config.to, data.config.text, data.config.params];
    case "messenger":
      return [data.config.recipient, data.config.text];
    case "viber":
      return [data.config.receivers, data.config.text];
    case "telegram":
      return [data.config.chatId, data.config.text, data.config.replyTo];
    case "azure":
      return [data.config.blob, data.config.content, data.config.url];
    case "claude": {
      const c = data.config;
      return [c.prompt, c.system, c.model];
    }
    case "http": {
      const c = data.config;
      return [c.url, c.headers, c.body];
    }
    case "git": {
      const c = data.config;
      return [c.baseUrl, c.repo, c.path, c.ref, c.number, c.title, c.body];
    }
    case "browser":
      return [data.config.url, data.config.selector, data.config.waitFor];
    case "template":
      return [data.config.template];
    case "condition":
    case "split":
    case "json":
    case "wait":
    case "merge":
    case "filter":
      return [];
    case "output":
      return [data.config.label];
    case "slack":
    case "discord":
      return [data.config.text];
    case "teams": {
      const c = data.config;
      return c.via === "webhook" ? [c.text] : [c.text, c.channel, c.chat, c.message];
    }
    case "rss":
      return [data.config.url];
    case "mcp":
      return [data.config.arguments, data.config.uri];
    case "approval":
      return [data.config.message];
    case "email":
      return [data.config.to, data.config.subject, data.config.body, data.config.from];
    case "switch":
    case "code":
    case "extract":
    case "sort":
    case "limit":
    case "aggregate":
    case "csv":
    case "datetime":
    case "trigger":
      return [];
  }
}
