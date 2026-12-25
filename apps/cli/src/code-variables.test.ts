import { describe, expect, it } from "vitest";
import { runsCode } from "./code-variables.ts";

describe("variables whose value is run as code", () => {
  it.each([
    "PATH",
    "LD_PRELOAD",
    "LD_LIBRARY_PATH",
    "DYLD_INSERT_LIBRARIES",
    "NODE_OPTIONS",
    "BUN_OPTIONS",
    "BASH_ENV",
    "ENV",
    "BASH_FUNC_ls%%",
    "PYTHONPATH",
    "PERL5OPT",
    "RUBYOPT",
    "JAVA_TOOL_OPTIONS",
    "GIT_SSH_COMMAND",
    "GIT_CONFIG_KEY_0",
    "EDITOR",
    "MANPAGER",
    "npm_config_script_shell",
    "NPM_CONFIG_USERCONFIG",
    "GNUMAKEFLAGS",
    "MAKEFILES",
    "PSQL_PAGER",
    "PSQL_EDITOR",
    "PSQLRC",
    "SUDO_ASKPASS",
    "RSYNC_RSH",
    "TAR_OPTIONS",
    "MAVEN_OPTS",
    "GRADLE_OPTS",
    "KUBECONFIG",
    "AWS_CONFIG_FILE",
    "PYTHONUSERBASE",
    "VIMINIT",
    "XDG_CONFIG_DIRS",
    "TF_CLI_ARGS_plan",
  ])("include %s", (name) => {
    expect(runsCode(name)).toBe(true);
  });

  it.each([
    "DATABASE_PASSWORD",
    "PGPASSWORD",
    "NODE_AUTH_TOKEN",
    "GIT_CONFIG_VALUE_0",
    "LDAP_PASSWORD",
    "ENVIRONMENT",
    "npm_config__auth",
    "AWS_SECRET_ACCESS_KEY",
    "KUBE_TOKEN",
    "PIP_INDEX_URL",
  ])("do not include %s", (name) => {
    expect(runsCode(name)).toBe(false);
  });
});
