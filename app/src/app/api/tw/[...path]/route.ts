// Server-side proxy to the Trustless Work REST API.
// The API key stays on the server (TRUSTLESS_WORK_API_KEY); the browser only ever
// receives unsigned transactions, which the user signs in their own wallet.

const BASE = process.env.TRUSTLESS_WORK_API_URL ?? "https://dev.api.trustlesswork.com";

// Only the endpoints Trato uses are forwarded.
const ALLOWED_POST = new Set([
  "deployer/multi-release",
  "escrow/multi-release/fund-escrow",
  "escrow/multi-release/change-milestone-status",
  "escrow/multi-release/approve-milestone",
  "escrow/multi-release/release-milestone-funds",
  "escrow/multi-release/dispute-milestone",
  "escrow/multi-release/resolve-milestone-dispute",
  "helper/send-transaction",
]);
const ALLOWED_GET = new Set(["helper/get-escrow-by-contract-ids"]);

type Ctx = { params: Promise<{ path: string[] }> };

function apiKey(): string | null {
  return process.env.TRUSTLESS_WORK_API_KEY?.trim() || null;
}

function notConfigured() {
  return Response.json(
    {
      status: "FAILED",
      message:
        "Escrow is not configured: TRUSTLESS_WORK_API_KEY is missing on the server. Add it to app/.env.local and restart the dev server.",
    },
    { status: 503 },
  );
}

async function forward(url: string, init: RequestInit): Promise<Response> {
  const key = apiKey();
  if (!key) return notConfigured();
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", "x-api-key": key },
      cache: "no-store",
    });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  } catch (e) {
    return Response.json(
      { status: "FAILED", message: `Trustless Work API unreachable: ${e instanceof Error ? e.message : e}` },
      { status: 502 },
    );
  }
}

export async function POST(request: Request, { params }: Ctx) {
  const path = (await params).path.join("/");
  if (!ALLOWED_POST.has(path)) return Response.json({ message: "Not found" }, { status: 404 });
  return forward(`${BASE}/${path}`, { method: "POST", body: await request.text() });
}

export async function GET(request: Request, { params }: Ctx) {
  const path = (await params).path.join("/");
  if (path === "status") return Response.json({ configured: apiKey() !== null });
  if (!ALLOWED_GET.has(path)) return Response.json({ message: "Not found" }, { status: 404 });
  const search = new URL(request.url).search;
  return forward(`${BASE}/${path}${search}`, { method: "GET" });
}
