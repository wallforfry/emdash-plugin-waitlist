const CLOUDFLARE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

const isSuccess = (body: unknown): boolean =>
  typeof body === "object" && body !== null && "success" in body && body.success === true;

const isLoopbackUrl = (value: string): boolean => {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname } = new URL(value);
  return (protocol === "http:" || protocol === "https:") && LOOPBACK_HOSTS.has(hostname);
};

/** Cloudflare's endpoint, unless a test override points at a loopback host. */
export const turnstileVerifyUrl = (env: Readonly<Record<string, string | undefined>>): string => {
  const override = env["WAITLIST_TURNSTILE_VERIFY_URL"];
  return override !== undefined && isLoopbackUrl(override) ? override : CLOUDFLARE_VERIFY_URL;
};

/** Fails closed: any network error, timeout, non-2xx status or malformed body is a refusal. */
export const verifyTurnstile = async (
  input: Readonly<{
    fetch: typeof fetch;
    secret: string;
    token: string;
    ip: string | null;
    url: string;
    timeoutMs: number;
  }>,
): Promise<boolean> => {
  const body = new URLSearchParams({
    secret: input.secret,
    response: input.token,
    ...(input.ip === null ? {} : { remoteip: input.ip }),
  });
  try {
    const response = await input.fetch(input.url, {
      method: "POST",
      body: body.toString(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(input.timeoutMs),
    });
    return response.ok && isSuccess(await response.json());
  } catch {
    return false;
  }
};
