// Server only (Supabase Edge Function). Never import from browser code.
//
// Reads one photographed scoresheet page with OpenAI vision and returns the
// numbers for the scorekeeper to review. Only signed-in scorebook editors may
// call it. The photo is sent to OpenAI with store:false and is not saved here.
import { PAGE_SCAN_SCHEMA, SCAN_INSTRUCTIONS, parsePageScan } from '../_shared/pageScan.ts';
import { OLDER_PAGE_SCAN_SCHEMA, OLDER_SCAN_INSTRUCTIONS, parseOlderPageScan } from '../_shared/olderPageScan.ts';

/** Which paper book the photo comes from: the Norup book (default) or the older 4-quarter book. */
const LAYOUTS = {
  current: { instructions: SCAN_INSTRUCTIONS, schema: PAGE_SCAN_SCHEMA, name: 'scorebook_page_v1', parse: parsePageScan },
  older: { instructions: OLDER_SCAN_INSTRUCTIONS, schema: OLDER_PAGE_SCAN_SCHEMA, name: 'scorebook_older_page_v1', parse: parseOlderPageScan },
} as const;

// deno-lint-ignore no-explicit-any
type Factory = (url: string, key: string, options: any) => any;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MIME = ['image/jpeg', 'image/png', 'image/webp'];

export function scanHandler(env: (name: string) => string | undefined, createClient: Factory, providerFetch: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    const allowed = (env('SCOREBOOK_ALLOWED_ORIGINS') ?? 'https://bball-scorebook.github.io').split(',').map(s => s.trim()).filter(Boolean);
    const origin = request.headers.get('origin');
    const headers: Record<string, string> = {
      'Access-Control-Allow-Origin': origin && allowed.includes(origin) ? origin : allowed[0] ?? 'null',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
    const reply = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), { status, headers: { ...headers, 'Content-Type': 'application/json' } });

    if (origin && !allowed.includes(origin)) return reply({ error: 'Origin not allowed.' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return reply({ error: 'Method not allowed.' }, 405);

    try {
      const authorization = request.headers.get('authorization') ?? '';
      if (!authorization.startsWith('Bearer ')) return reply({ error: 'Sign in first.' }, 401);
      const url = env('SUPABASE_URL');
      const anon = env('SUPABASE_ANON_KEY');
      if (!url || !anon) return reply({ error: 'Scan function is not configured.' }, 500);
      const user = createClient(url, anon, {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const identity = await user.auth.getUser();
      if (identity.error || !identity.data?.user) return reply({ error: 'Sign in first.' }, 401);
      const editor = await user.schema('scorebook').rpc('is_editor');
      if (editor.error || editor.data !== true) return reply({ error: 'Your account is not allowed to edit the scorebook.' }, 403);

      const length = Number(request.headers.get('content-length') ?? '0');
      if (length > MAX_IMAGE_BYTES * 1.4 + 2048) return reply({ error: 'Photo is too large. Try again; the app shrinks photos before sending.' }, 413);
      const body = await request.json().catch(() => null) as { image?: unknown; mime?: unknown; layout?: unknown } | null;
      const layout = body?.layout === 'older' ? 'older' : 'current';
      const book = LAYOUTS[layout];
      const mime = typeof body?.mime === 'string' ? body.mime : '';
      const image = typeof body?.image === 'string' ? body.image : '';
      if (!MIME.includes(mime) || !image || !/^[A-Za-z0-9+/]+=*$/.test(image)) return reply({ error: 'Send one JPEG, PNG or WebP photo.' }, 400);
      if (image.length * 0.75 > MAX_IMAGE_BYTES) return reply({ error: 'Photo is too large.' }, 413);

      const apiKey = env('OPENAI_API_KEY');
      if (!apiKey) return reply({ error: 'OpenAI is not set up for this project (OPENAI_API_KEY secret).' }, 500);
      const model = env('SCOREBOOK_OPENAI_MODEL') ?? 'gpt-4.1-mini';

      const response = await providerFetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          store: false,
          max_output_tokens: 4000,
          input: [{
            role: 'user',
            content: [
              { type: 'input_text', text: book.instructions },
              { type: 'input_image', image_url: `data:${mime};base64,${image}`, detail: 'high' },
            ],
          }],
          text: { format: { type: 'json_schema', name: book.name, strict: true, schema: book.schema } },
        }),
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) {
        // Never pass the provider's error body back.
        const message = response.status === 401 ? 'OpenAI rejected the API key. Check the OPENAI_API_KEY secret.'
          : response.status === 429 ? 'OpenAI limit or billing problem. Check the OpenAI account, then try again.'
          : response.status === 400 ? 'OpenAI could not read this photo. Try a clearer, flatter photo.'
          : `OpenAI could not process this photo right now (HTTP ${response.status}). Try again.`;
        return reply({ error: message }, 502);
      }
      // deno-lint-ignore no-explicit-any
      const json: any = await response.json();
      const text = Array.isArray(json?.output)
        // deno-lint-ignore no-explicit-any
        ? json.output.flatMap((o: any) => (o?.type === 'message' ? o.content ?? [] : [])).filter((c: any) => c?.type === 'output_text').map((c: any) => c.text).join('')
        : '';
      if (json?.status !== 'completed' || !text) return reply({ error: 'OpenAI did not finish reading the photo. Try again.' }, 502);
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { return reply({ error: 'OpenAI returned something unreadable. Try again.' }, 502); }
      return reply({ layout, scan: book.parse(parsed), model });
    } catch {
      return reply({ error: 'Something went wrong reading the photo. Try again.' }, 500);
    }
  };
}
