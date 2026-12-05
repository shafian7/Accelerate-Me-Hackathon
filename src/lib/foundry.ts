import { computeInsights } from "./analytics";
import { buildActions } from "./actions";
import { inflation } from "./context";
import { runForecast } from "./forecast/run";
import { buildPnl } from "./pnl";
import { todayUk } from "./status";
import { loadAllRecords, overridesFor, readWorkspace } from "./store";

/** Everything the P&L and Menu pages need: records → insights → full P&L (incl. menu engineering). */
export async function loadPnl() {
  const ws = await readWorkspace();
  const data = await loadAllRecords(ws.datasets);
  const ins = computeInsights(data, ws.settings.businessType, overridesFor(ws));
  const pnl = buildPnl(data, ins, ws.settings.venue);
  return { ws, data, ins, pnl };
}

/** The P&L plus the forecast and public data, turned into the ranked action list. */
export async function loadActions() {
  const base = await loadPnl();
  const [fc, infl] = await Promise.all([
    base.data.sale.length ? runForecast(undefined, { check: false }).catch(() => null) : Promise.resolve(null),
    inflation(),
  ]);
  const today = todayUk();
  const actions = buildActions({ data: base.data, ins: base.ins, pnl: base.pnl, forecast: fc?.forecast ?? null, staffing: fc?.staffing ?? null, inflation: infl, today });
  return { ...base, actions, inflation: infl, forecast: fc?.forecast ?? null, state: base.ws.actions ?? {}, today };
}
