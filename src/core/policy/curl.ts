// Fork modification: identify small curl probes and keep option values out of the flag scan.
// Unknown options, config files and --next are not evidence that a transfer is quiet.
const VALUE_SHORT = "ACDEFHPQTUXYbcdemortuwxyz";
const PLAIN_SHORT = "BGJLNRSafijklnpq012346";
const VALUE_LONG = [
  "--url", "--output", "--dump-header", "--write-out", "--header", "--request", "--user-agent",
  "--user", "--cookie", "--cookie-jar", "--referer", "--data", "--data-ascii", "--data-binary",
  "--data-raw", "--data-urlencode", "--json", "--form", "--form-string", "--url-query", "--range",
  "--proxy", "--proxy-user", "--proxy-header", "--noproxy", "--resolve", "--connect-to", "--interface",
  "--connect-timeout", "--max-time", "--max-redirs", "--retry", "--retry-delay", "--retry-max-time",
  "--cacert", "--cert", "--key", "--upload-file", "--max-filesize", "--limit-rate", "--oauth2-bearer",
  "--proxy-cacert", "--socks5", "--socks5-hostname", "--proto", "--proto-redir", "--tls-max",
  "--unix-socket", "--abstract-unix-socket",
];
const PLAIN_LONG = [
  "--fail", "--fail-with-body", "--show-error", "--location", "--location-trusted", "--compressed",
  "--insecure", "--get", "--include", "--show-headers", "--disable", "--no-buffer",
  "--ipv4", "--ipv6", "--http1.0", "--http1.1", "--http2", "--http3", "--retry-all-errors",
  "--retry-connrefused", "--basic", "--digest", "--netrc", "--netrc-optional", "--path-as-is",
  "--tlsv1", "--tlsv1.0", "--tlsv1.1", "--tlsv1.2", "--tlsv1.3", "--proxy-insecure", "--tcp-fastopen",
];

interface CurlOutput { head: boolean; silent: boolean; file: boolean; }

// curl expands URL lists and ranges even inside shell quotes. IPv6 literals are not ranges.
function hasGlob(url: string): boolean {
  let open = "";
  for (const c of url) {
    if (c === "[" || c === "{") open = c;
    else if (c === "]" || c === "}") open = "";
    else if ((open === "[" && c === "-") || (open === "{" && c === ",")) return true;
  }
  return false;
}

/** Only one URL can be accounted for by one -o / --out-null. Never infer HEAD from -X. */
export function curlOutput(args: readonly string[]): CurlOutput | null {
  let head = false;
  let silent = false;
  // curl assigns destinations in URL order; a later -o does not override an earlier -o -.
  let file: boolean | undefined;
  let url: string | undefined;
  let globoff = false;
  let options = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!options || !arg.startsWith("-")) {
      if (url !== undefined) return null;
      url = arg;
      continue;
    }
    if (arg === "--") { options = false; continue; }
    let flag = arg;
    let value: string | undefined;
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq >= 0) { flag = arg.slice(0, eq); value = arg.slice(eq + 1); }
      if (VALUE_LONG.includes(flag)) value ??= args[++i];
      else if (eq >= 0) return null;
      else if (flag === "--head") { head = true; continue; }
      else if (flag === "--globoff") { globoff = true; continue; }
      else if (flag === "--silent" || flag === "--no-progress-meter") { silent = true; continue; }
      else if (flag === "--out-null" || flag === "--remote-name") { file ??= true; continue; }
      else if (PLAIN_LONG.includes(flag)) continue;
      else return null;
    } else {
      // A short option with a value consumes the rest of its cluster, e.g. -sHInfo or -sLoout.
      let j = 1;
      for (; j < arg.length; j++) {
        const ch = arg[j];
        if (VALUE_SHORT.includes(ch)) break;
        if (ch === "I") head = true;
        else if (ch === "g") globoff = true;
        else if (ch === "s") silent = true;
        else if (ch === "O") file ??= true;
        else if (!PLAIN_SHORT.includes(ch)) return null;
      }
      if (j === arg.length) continue;
      flag = "-" + arg[j];
      value = arg.slice(j + 1) || args[++i];
    }
    if (value === undefined) return null;
    if (flag === "--url") {
      if (url !== undefined || value.startsWith("@")) return null;
      url = value;
    }
    const body = flag === "-o" || flag === "--output";
    if (body || flag === "-D" || flag === "--dump-header" || flag === "-c" || flag === "--cookie-jar") {
      if (["/dev/stderr", "/dev/fd/2"].includes(value)) return null;
      const stdout = ["-", "/dev/stdout", "/dev/fd/1"].includes(value);
      if (body) file ??= !stdout;
      else if (stdout) return null;
    }
    if ((flag === "-w" || flag === "--write-out") && value.startsWith("@")) return null;
  }
  if (!globoff && url !== undefined && hasGlob(url)) return null;
  return { head, silent, file: file === true };
}
