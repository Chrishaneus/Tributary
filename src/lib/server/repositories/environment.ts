// What git and the repositories' commands get of the app's environment. It's a list of what they may have, since
// the app's own has secrets, and so can the shell it was started from.

const ALLOWED = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "TZ",
  "TMPDIR",
  "TEMP",
  "TMP",
  // Where tools keep their versions, caches and settings.
  "NVM_DIR",
  "PNPM_HOME",
  "VOLTA_HOME",
  "JAVA_HOME",
  "GOPATH",
  "GOROOT",
  "CARGO_HOME",
  "RUSTUP_HOME",
  "PYENV_ROOT",
  // Networks that need a proxy or their own certificates.
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  // Windows.
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "COMSPEC",
  "PATHEXT",
  "WINDIR",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
]);

const ALLOWED_PREFIX = /^(?:LC_|XDG_)/;

function allowedEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  const kept = Object.entries(env).filter((entry): entry is [string, string] => {
    const name = entry[0].toUpperCase();
    return entry[1] !== undefined && (ALLOWED.has(name) || ALLOWED_PREFIX.test(name));
  });

  return Object.fromEntries(kept);
}

/** The environment of setup and test commands. CI=1 keeps test runners from watching for changes. */
export const commandEnvironment = (env: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  ...allowedEnvironment(env),
  CI: "1",
});

/** What Docker's own program gets, with where to find Docker. None of it reaches the container. */
export const dockerEnvironment = (env: NodeJS.ProcessEnv = process.env): Record<string, string> => {
  const own = ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"];
  const set = own.flatMap((name) => (env[name] ? [[name, env[name]] as const] : []));

  return { ...allowedEnvironment(env), ...Object.fromEntries(set) };
};

/** Git's environment: also the SSH agent, English messages, and no questions, since no one could answer them. */
export const gitEnvironment = (env: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  ...allowedEnvironment(env),
  ...(env.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: env.SSH_AUTH_SOCK } : {}),
  LC_ALL: "C",
  GIT_TERMINAL_PROMPT: "0",
});
