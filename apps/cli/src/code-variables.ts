/**
 * Variables whose value a program or the dynamic linker runs as code, or takes as the place to load
 * code or settings that run code from (docs/sicherheitsdesign.md, P-03, kennwort run). Whoever may
 * edit an entry would decide what runs on this computer, so `kennwort run` takes no reference in
 * them. The list covers the linker, shells, common runtimes, build tools, Git and helper programs;
 * it cannot be complete, as any program may treat a variable of its own this way.
 */
const NAMES = new Set(
  [
    // Shells, what they start, and where programs look for their settings
    "PATH SHELL ENV BASH_ENV SHELLOPTS BASHOPTS PS4 PROMPT_COMMAND IFS ZDOTDIR HOME INPUTRC",
    "XDG_CONFIG_HOME XDG_CONFIG_DIRS XDG_DATA_HOME XDG_DATA_DIRS GCONV_PATH",
    "EDITOR VISUAL PAGER MANPAGER BROWSER LESSOPEN LESSCLOSE VIMINIT EXINIT VIMRUNTIME EMACSLOADPATH",
    // Runtimes
    "NODE_OPTIONS NODE_PATH BUN_OPTIONS NPM_CONFIG_SCRIPT_SHELL NPM_CONFIG_NODE_OPTIONS",
    "NPM_CONFIG_USERCONFIG NPM_CONFIG_GLOBALCONFIG NPM_CONFIG_PREFIX",
    "PYTHONPATH PYTHONHOME PYTHONSTARTUP PYTHONWARNINGS PYTHONBREAKPOINT PYTHONUSERBASE",
    "PIP_CONFIG_FILE PERL5OPT PERL5LIB PERLLIB PERL5DB RUBYOPT RUBYLIB GEM_HOME GEM_PATH",
    "BUNDLE_GEMFILE PHPRC PHP_INI_SCAN_DIR LUA_INIT LUA_PATH LUA_CPATH R_PROFILE R_ENVIRON",
    "JAVA_TOOL_OPTIONS _JAVA_OPTIONS JDK_JAVA_OPTIONS JAVA_OPTS JAVA_HOME CLASSPATH",
    "DOTNET_STARTUP_HOOKS CORECLR_PROFILER_PATH ERL_FLAGS ERL_AFLAGS ERL_ZFLAGS",
    "OPENSSL_CONF OPENSSL_MODULES OPENSSL_ENGINES",
    // Build tools
    "MAKEFLAGS GNUMAKEFLAGS MAKEFILES CC CXX RUSTC RUSTFLAGS RUSTC_WRAPPER CARGO_HOME GOFLAGS",
    "MAVEN_OPTS MAVEN_ARGS GRADLE_OPTS GRADLE_USER_HOME ANT_OPTS SBT_OPTS",
    // Git, copying and administration
    "GIT_SSH GIT_SSH_COMMAND GIT_EXTERNAL_DIFF GIT_PROXY_COMMAND GIT_EXEC_PATH GIT_TEMPLATE_DIR",
    "GIT_DIR GIT_CONFIG GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM GIT_CONFIG_PARAMETERS SVN_SSH HGRCPATH",
    "TAR_OPTIONS WGETRC CURL_HOME PSQLRC KUBECONFIG KUBECTL_EXTERNAL_DIFF DOCKER_CONFIG",
    "AWS_CONFIG_FILE AWS_SHARED_CREDENTIALS_FILE ANSIBLE_CONFIG TF_CLI_CONFIG_FILE",
  ].flatMap((line) => line.split(" ")),
);

/** The dynamic linkers of Linux and macOS, functions bash imports, and settings Git and others run */
const PREFIXES = ["LD_", "DYLD_", "BASH_FUNC_", "GIT_CONFIG_KEY_", "TF_CLI_ARGS"];
/** Programs others start: PSQL_PAGER, GIT_SEQUENCE_EDITOR, SUDO_ASKPASS, RSYNC_RSH */
const SUFFIXES = ["_PAGER", "_EDITOR", "_ASKPASS", "_RSH", "_BROWSER"];

/** Compared in capitals: npm reads its variables in either case */
export const runsCode = (name: string) => {
  const upper = name.toUpperCase();
  return (
    NAMES.has(upper) ||
    PREFIXES.some((prefix) => upper.startsWith(prefix)) ||
    SUFFIXES.some((suffix) => upper.endsWith(suffix))
  );
};
