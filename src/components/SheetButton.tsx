import { useState } from 'react';
import type { Game } from '../stats/types.ts';
import { fromSheetRecord } from '../live/game.ts';
import { scoresheetPdf, sheetFileName } from '../export/sheetPdf.ts';

/** Download the filled-in scoresheets for a game that was kept with live scoring (jersey numbers only). */
export function SheetButton({ game, teamName }: { game: Game; teamName?: string }) {
  const [busy, setBusy] = useState(false);
  if (!game.sheet) return null;
  return (
    <button type="button" disabled={busy} title={game.sheet.past ? 'Download our filled-in scoresheet (PDF)' : "Download both teams' filled-in scoresheets (PDF)"}
      onClick={async () => {
        setBusy(true);
        try {
          const live = fromSheetRecord(game.sheet!, { id: game.id, date: game.date, site: game.site, oppScore: game.oppScore });
          (await scoresheetPdf(live, { includeNames: false, teamName })).save(sheetFileName(live));
        } finally { setBusy(false); }
      }}
      className="whitespace-nowrap text-sm font-semibold text-accent underline disabled:opacity-50">
      {busy ? '…' : 'Scoresheets'}
    </button>
  );
}
