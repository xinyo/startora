// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://startora.example/"}

import { checkAppReachability } from "@/lib/app-reachability";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const privateUrl = "http://10.155.129.107:4533/";
const publicUrl = "https://login.tailscale.com/admin/machines";
const query = vi.fn();
const fetchResponse = vi.fn();

describe("app reachability checks", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal("navigator", { permissions: { query } });
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("fetch", fetchResponse);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("waits for a user action before prompting for private network access", async () => {
    query.mockResolvedValue({ state: "prompt" });
    fetchResponse.mockResolvedValue(new Response(null, { status: 405 }));
    const { signal } = new AbortController();

    await expect(checkAppReachability(privateUrl, signal)).resolves.toBe("permissionRequired");
    expect(query).toHaveBeenCalledWith({ name: "local-network" });
    expect(fetchResponse).not.toHaveBeenCalled();

    const interactiveCheck = checkAppReachability(privateUrl, signal, true);
    expect(fetchResponse).toHaveBeenCalledWith(privateUrl, expect.objectContaining({
      targetAddressSpace: "local",
    }));
    await expect(interactiveCheck).resolves.toBe("reachable");
  });

  it("uses existing permission to check the private app automatically", async () => {
    query.mockResolvedValue({ state: "granted" });
    fetchResponse.mockResolvedValue(new Response());
    await expect(checkAppReachability(privateUrl, new AbortController().signal)).resolves.toBe("reachable");
    expect(fetchResponse).toHaveBeenCalledTimes(1);
  });

  it("lets the browser check private apps from an HTTP dashboard", async () => {
    vi.stubGlobal("isSecureContext", false);
    fetchResponse.mockResolvedValue(new Response());

    await expect(checkAppReachability(privateUrl, new AbortController().signal)).resolves.toBe("reachable");
    expect(query).not.toHaveBeenCalled();
  });

  it("reports denied loopback permission without sending a request", async () => {
    query.mockResolvedValue({ state: "denied" });
    await expect(checkAppReachability("http://localhost:4533/", new AbortController().signal)).resolves.toBe("permissionDenied");
    expect(query).toHaveBeenCalledWith({ name: "loopback-network" });
    expect(fetchResponse).not.toHaveBeenCalled();
  });

  it("checks public URLs without local access and aborts on cleanup", async () => {
    fetchResponse.mockImplementation((_url, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    );
    const controller = new AbortController();
    const check = checkAppReachability(publicUrl, controller.signal);

    expect(query).not.toHaveBeenCalled();
    expect(fetchResponse).toHaveBeenCalledWith(publicUrl, expect.objectContaining({
      method: "HEAD",
      mode: "no-cors",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    }));
    controller.abort();
    await expect(check).resolves.toBe("unverified");
  });

  it("times out an unresponsive service", async () => {
    vi.useFakeTimers();
    fetchResponse.mockImplementation((_url, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    );
    const check = checkAppReachability(publicUrl, new AbortController().signal);

    await vi.advanceTimersByTimeAsync(5_000);
    await expect(check).resolves.toBe("unverified");
  });
});
