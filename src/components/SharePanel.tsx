import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** A link with a Copy button and a QR code a coach can scan with a phone. */
export function SharePanel({ url, title, note }: { url: string; title: string; note?: string }) {
  const [svg, setSvg] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#18181b', light: '#ffffff' } })
      .then(s => { if (live) setSvg(s); }).catch(() => undefined);
    return () => { live = false; };
  }, [url]);

  return (
    <div className="flex flex-wrap items-center gap-4 rounded-xl border-2 border-accent bg-white p-4">
      {svg && <div className="h-36 w-36 shrink-0 [&>svg]:h-full [&>svg]:w-full" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />}
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-bold">{title}</h2>
        {note && <p className="mt-1 text-sm text-zinc-600">{note}</p>}
        <p className="mt-2 break-all rounded bg-zinc-100 px-2 py-1 font-mono text-xs">{url}</p>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          <button type="button" className="font-semibold text-accent underline" onClick={async () => {
            try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the link is shown above */ }
          }}>{copied ? 'Copied' : 'Copy link'}</button>
          <a href={url} className="font-semibold text-accent underline">Open the game page</a>
        </div>
      </div>
    </div>
  );
}
