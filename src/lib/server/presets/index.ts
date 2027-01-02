import type { Preset } from "#lib/common/types";
import { blogPipeline } from "#lib/server/presets/blog-pipeline.ts";
import { codeReview } from "#lib/server/presets/code-review.ts";
import { codeSecurityReview } from "#lib/server/presets/code-security-review.ts";
import { fixFailingCi } from "#lib/server/presets/fix-failing-ci.ts";
import {
  dependencyUpdates,
  docsCheck,
  missingTests,
} from "#lib/server/presets/improvements.ts";
import { issueTriage } from "#lib/server/presets/issue-triage.ts";
import { meetingTickets } from "#lib/server/presets/meeting-tickets.ts";
import { penetrationTest } from "#lib/server/presets/penetration-test.ts";
import { productDescriptions } from "#lib/server/presets/product-descriptions.ts";
import { pullRequestReview } from "#lib/server/presets/pull-request-review.ts";
import { releaseNotes } from "#lib/server/presets/release-notes.ts";
import { securityAdvisories } from "#lib/server/presets/security-advisories.ts";
import { summarize } from "#lib/server/presets/summarize.ts";
import { supportTriage } from "#lib/server/presets/support-triage.ts";
import { ticketToPrs } from "#lib/server/presets/ticket-to-prs.ts";
import { translate } from "#lib/server/presets/translate.ts";
import { webDigest } from "#lib/server/presets/web-digest.ts";
import { weeklyDataReport } from "#lib/server/presets/weekly-data-report.ts";

/** Ready-made workflows, in the order the sidebar lists them by category. */
export const PRESETS: Preset[] = [
  summarize,
  blogPipeline,
  productDescriptions,
  supportTriage,
  webDigest,
  codeReview,
  pullRequestReview,
  issueTriage,
  ticketToPrs,
  fixFailingCi,
  dependencyUpdates,
  docsCheck,
  missingTests,
  codeSecurityReview,
  penetrationTest,
  securityAdvisories,
  releaseNotes,
  meetingTickets,
  weeklyDataReport,
  translate,
];
