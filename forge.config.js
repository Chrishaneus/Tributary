// Packages the desktop app with Electron Forge: `npm run desktop:package` (a folder in out/) or
// `npm run desktop:make` (zip, plus a .deb on Linux and an installer on Windows, in out/make).

import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { FuseV1Options, FuseVersion } from "@electron/fuses";

/** Paths (from the app root) that go into the package: the built app and the server's dependencies. */
const keep = ["/package.json", "/electron", "/scripts/read-sqlite.js", "/build", "/node_modules"];

/** @type {import('@electron-forge/shared-types').ForgeConfig} */
const config = {
  packagerConfig: {
    name: "Tributary",
    executableName: "tributary",
    asar: {
      // The Claude Code binary (for the Claude login) has to run from a real file, not from the archive.
      unpack: "**/node_modules/@anthropic-ai/claude-agent-sdk-*/**",
    },
    // Forge leaves out devDependencies itself; this leaves out everything else that isn't needed.
    ignore: (file) =>
      !!file &&
      !keep.some(
        (kept) =>
          file === kept ||
          file.startsWith(`${kept}/`) ||
          // Parent folders of kept paths.
          kept.startsWith(`${file}/`),
      ),
  },
  plugins: [
    // Switches built into the packaged program, so another program can't start it as plain Node, or attach a
    // debugger, to act with the app's rights or read its secrets.
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      // Only the app's own archive runs, unchanged (checked on macOS and Windows).
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    }),
  ],
  makers: [
    { name: "@electron-forge/maker-squirrel", platforms: ["win32"], config: {} },
    { name: "@electron-forge/maker-zip", platforms: ["darwin", "linux", "win32"], config: {} },
    {
      name: "@electron-forge/maker-deb",
      platforms: ["linux"],
      config: { options: { bin: "tributary", categories: ["Development"] } },
    },
  ],
};

export default config;
