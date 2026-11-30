export type AppReachability =
  | "checking"
  | "reachable"
  | "unverified"
  | "permissionRequired"
  | "permissionDenied";

type LocalAddressSpace = "local" | "loopback";

function localAddressSpace(hostname: string): LocalAddressSpace | undefined {
  const host = hostname.replace(/\.$/, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "[::1]" ||
    host === "[::]"
  ) {
    return "loopback";
  }
  if (host.endsWith(".local") || /^\[(?:f[cd]|fe[89ab])/i.test(host)) {
    return "local";
  }
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return undefined;
  }

  const [first, second] = host.split(".").map(Number);
  if (first === 127 || host === "0.0.0.0") {
    return "loopback";
  }
  if (
    first === 10 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  ) {
    return "local";
  }
  return undefined;
}

async function getNetworkPermission(
  space: LocalAddressSpace,
): Promise<PermissionState> {
  try {
    const name = space === "local" ? "local-network" : "loopback-network";
    return (await navigator.permissions.query({ name: name as PermissionName })).state;
  } catch {
    // Browsers without this permission descriptor can still try on user action.
    return "prompt";
  }
}

export async function checkAppReachability(
  address: string,
  signal: AbortSignal,
  interactive = false,
): Promise<Exclude<AppReachability, "checking">> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "unverified";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return "unverified";
  }

  const targetSpace = localAddressSpace(url.hostname);
  const sourceSpace = localAddressSpace(window.location.hostname);
  const permissionSpace =
    window.isSecureContext && sourceSpace !== "loopback" && sourceSpace !== targetSpace
      ? targetSpace
      : undefined;

  if (permissionSpace && !interactive) {
    const permission = await getNetworkPermission(permissionSpace);
    if (permission === "prompt") return "permissionRequired";
    if (permission === "denied") return "permissionDenied";
  }
  if (signal.aborted) return "unverified";

  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  signal.addEventListener("abort", abortRequest, { once: true });
  const timeout = window.setTimeout(abortRequest, interactive ? 30_000 : 5_000);
  const options: RequestInit & { targetAddressSpace?: LocalAddressSpace } = {
    method: "HEAD",
    mode: "no-cors",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: controller.signal,
  };
  if (url.protocol === "http:" && targetSpace) {
    options.targetAddressSpace = targetSpace;
  }

  try {
    url.username = "";
    url.password = "";
    const response = await fetch(url.href, options);
    // An opaque response or an HTTP error such as 405 still proves connectivity.
    return response.type === "error" ? "unverified" : "reachable";
  } catch {
    if (interactive && permissionSpace && !signal.aborted) {
      const permission = await getNetworkPermission(permissionSpace);
      if (permission === "denied") return "permissionDenied";
      if (permission === "prompt") return "permissionRequired";
    }
    return "unverified";
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", abortRequest);
  }
}
