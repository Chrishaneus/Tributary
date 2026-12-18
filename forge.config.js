// Packages the desktop app with Electron Forge: `npm run desktop:package` (a folder in out/) or
// `npm run desktop:make` (zip, plus a .deb on Linux and an installer on Windows, in out/make).

/** Paths (from the app root) that go into the package: the built app and the server's dependencies. */
const keep = ["/package.json", "/electron", "/build", "/node_modules"];

/** @type {import('@electron-forge/shared-types').ForgeConfig} */
const config = {
  packagerConfig: {
    name: "AI Workflow Automation",
    executableName: "ai-workflow-automation",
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
  makers: [
    { name: "@electron-forge/maker-squirrel", platforms: ["win32"], config: {} },
    { name: "@electron-forge/maker-zip", platforms: ["darwin", "linux", "win32"], config: {} },
    {
      name: "@electron-forge/maker-deb",
      platforms: ["linux"],
      config: { options: { bin: "ai-workflow-automation", categories: ["Development"] } },
    },
  ],
};

export default config;
