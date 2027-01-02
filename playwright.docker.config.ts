// Browser tests against the Docker image; scripts/docker-smoke.js (npm run test:docker) builds and
// starts the container, then runs these.
import { defineConfig } from "@playwright/test";
import {
  chromium,
  PORTS,
  suite,
} from "./tests/suite";

const base = suite("docker");

export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: `http://127.0.0.1:${process.env.DOCKER_SMOKE_PORT || PORTS.docker}` },
  projects: [chromium],
});
