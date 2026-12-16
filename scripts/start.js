// Starts the production build with local-only defaults.
// Values from the real environment win, then .env, then these defaults.
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

process.env.HOST ||= "127.0.0.1"; // HTTP nodes can reach anything this machine can: stay local.
process.env.PORT ||= "3000";
// adapter-node assumes https unless told otherwise, which breaks same-origin checks on plain http.
process.env.ORIGIN ||= `http://localhost:${process.env.PORT}`;

await import("../build/index.js");
