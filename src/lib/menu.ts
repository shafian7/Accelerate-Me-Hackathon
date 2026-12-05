import type { Insights } from "./analytics";
import type { RecordsByEntity, SaleRecord } from "./canonical";

/**
 * Menu engineering (popularity × profit per dish), the classic Kasavana–Smith matrix:
 *  Star      – popular and profitable: keep, feature, protect the recipe.
 *  Plowhorse – popular, thin margin: re-cost the recipe or nudge the price.
 *  Puzzle    – profitable, rarely ordered: move it up the menu, rename, staff to suggest it.
 *  Dog       – neither: drop it or rework it.
 * Costs come from the recipe/costing sheet, or from item costs on the till export.
 */

export type Quadrant = "star" | "plowhorse" | "puzzle" | "dog";

export interface MenuDish {
  item: string;
  category: string | null;
  soldMonthly: number;
  /** Average selling price per portion, ex VAT, from the till. */
  price: number | null;
  cost: number | null;
  costSource: "recipe" | "till" | null;
  gp: number | null;
  gpPct: number | null;
  /** Gross profit this dish earns a month. */
  gpMonthly: number | null;
  mixShare: number;
  quadrant: Quadrant | null;
  action: string | null;
  /** Menu price (inc VAT) that reaches the target margin, capped at +10% so guests don't balk. */
  suggestedPrice: number | null;
  /** Extra gross profit a month at the suggested price, if sales held. */
  upliftMonthly: number | null;
}

export interface MenuEngineering {
  dishes: MenuDish[];
  hasCosts: boolean;
  targetGpPct: number;
  thresholds: { mixShare: number; gp: number } | null;
  /** Food cost the recipes say the dishes sold should have used (for the window), and the share of sales it covers. */
  theoretical: { cost: number; coverage: number } | null;
  /** Recipes we couldn't find on the till (name differs, or not sold). */
  unmatchedRecipes: string[];
}

const MONTH = 365 / 12;
const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|a|with|w)\b/g, " ").replace(/\s+/g, " ").trim();
const DRINK_RE = /drink|beverage|coffee|tea|beer|wine|spirit|cocktail|soft|juice|lager|ale|cider|bar\b|latte|cappuccino|flat white|americano|espresso|mocha|cola|lemonade|water/i;

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Up to the next .45 or .95 — the way UK menus are priced. */
function menuPrice(p: number) {
  const up = Math.ceil((p + 0.05) * 2) / 2 - 0.05;
  return round2(up);
}

export function menuEngineering(data: RecordsByEntity, sales: SaleRecord[], ins: Insights, vatRate = 0.2): MenuEngineering {
  const days = Math.max(1, ins.period.days);
  // Recipe cost per dish: ingredient lines add up; a dish row is the portion cost.
  const recipes = new Map<string, { item: string; category: string | null; cost: number; price: number | null; lines: number }>();
  for (const r of data.recipe) {
    const k = norm(r.item);
    const cur = recipes.get(k) ?? { item: r.item, category: r.category, cost: 0, price: r.price, lines: 0 };
    if (r.ingredient) cur.cost += r.cost;
    else cur.cost = Math.max(cur.cost, r.cost);
    cur.price = cur.price ?? r.price;
    cur.lines++;
    recipes.set(k, cur);
  }
  const findRecipe = (item: string) => {
    const k = norm(item);
    if (recipes.has(k)) return recipes.get(k)!;
    if (k.length < 4) return null;
    for (const [rk, r] of recipes) if (rk.length >= 4 && (k.includes(rk) || rk.includes(k))) return r;
    return null;
  };

  const byItem = new Map<string, { item: string; category: string | null; qty: number; net: number; tillCost: number; tillCosted: boolean }>();
  for (const s of sales) {
    if (!s.item) continue;
    const k = norm(s.item);
    const cur = byItem.get(k) ?? { item: s.item, category: s.category, qty: 0, net: 0, tillCost: 0, tillCosted: true };
    cur.qty += s.quantity ?? 1;
    cur.net += s.net;
    if (s.cost === null) cur.tillCosted = false;
    else cur.tillCost += s.cost;
    byItem.set(k, cur);
  }

  const matched = new Set<string>();
  const totalQty = [...byItem.values()].reduce((a, x) => a + x.qty, 0) || 1;
  let theoCost = 0;
  let theoSales = 0;
  const totalSales = [...byItem.values()].reduce((a, x) => a + x.net, 0);
  const dishes: MenuDish[] = [...byItem.values()].map((x) => {
    const rec = findRecipe(x.item);
    if (rec) matched.add(norm(rec.item));
    const price = x.qty ? x.net / x.qty : null;
    let cost: number | null = null;
    let costSource: MenuDish["costSource"] = null;
    if (rec) {
      cost = rec.cost;
      costSource = "recipe";
      theoCost += rec.cost * x.qty;
      theoSales += x.net;
    } else if (x.tillCosted && x.qty) {
      cost = x.tillCost / x.qty;
      costSource = "till";
    }
    const gp = price !== null && cost !== null ? price - cost : null;
    const soldMonthly = (x.qty / days) * MONTH;
    return {
      item: x.item,
      category: x.category ?? rec?.category ?? null,
      soldMonthly: round2(soldMonthly),
      price: price === null ? null : round2(price),
      cost: cost === null ? null : round2(cost),
      costSource,
      gp: gp === null ? null : round2(gp),
      gpPct: gp !== null && price ? gp / price : null,
      gpMonthly: gp === null ? null : round2(gp * soldMonthly),
      mixShare: x.qty / totalQty,
      quadrant: null,
      action: null,
      suggestedPrice: null,
      upliftMonthly: null,
    };
  });

  // Classify each section separately (a side isn't competing with a main), food and drink apart.
  const costed = dishes.filter((d) => d.gp !== null && d.soldMonthly > 0);
  const sections = new Map<string, MenuDish[]>();
  for (const d of costed) {
    const sec = d.category ?? (DRINK_RE.test(d.item) ? "Drinks" : "Food");
    sections.set(sec, [...(sections.get(sec) ?? []), d]);
  }
  let thresholds: MenuEngineering["thresholds"] = null;
  const target = (d: MenuDish) => (DRINK_RE.test(`${d.category ?? ""} ${d.item}`) ? 0.7 : 0.68);
  for (const list of sections.values()) {
    if (list.length < 2) continue;
    const qty = list.reduce((a, d) => a + d.soldMonthly, 0);
    const mixT = (1 / list.length) * 0.7;
    const gpT = list.reduce((a, d) => a + d.gp! * d.soldMonthly, 0) / Math.max(1e-9, qty);
    thresholds ??= { mixShare: mixT, gp: round2(gpT) };
    for (const d of list) {
      const popular = d.soldMonthly / qty >= mixT;
      const profitable = d.gp! >= gpT;
      d.quadrant = popular ? (profitable ? "star" : "plowhorse") : profitable ? "puzzle" : "dog";
    }
  }
  for (const d of costed) {
    if (d.price && d.cost !== null && d.gpPct !== null && d.gpPct < target(d)) {
      const needEx = d.cost / (1 - target(d));
      const nowInc = d.price * (1 + vatRate);
      const proposed = menuPrice(Math.min(needEx * (1 + vatRate), nowInc * 1.1));
      if (proposed > nowInc + 0.2) {
        d.suggestedPrice = proposed;
        d.upliftMonthly = round2((proposed / (1 + vatRate) - d.price) * d.soldMonthly);
      }
    }
    const gpTxt = d.gpPct !== null ? `${Math.round(d.gpPct * 100)}% GP` : "";
    d.action =
      d.quadrant === "star"
        ? `Keep it exactly as it is and give it the best spot on the menu (${gpTxt}).`
        : d.quadrant === "plowhorse"
          ? d.suggestedPrice
            ? `Popular but thin (${gpTxt}): raise to £${d.suggestedPrice.toFixed(2)} or trim the portion cost.`
            : `Popular but below average profit (${gpTxt}): check the portion and the priciest ingredient.`
          : d.quadrant === "puzzle"
            ? `Good margin (${gpTxt}) but rarely ordered: move it up the menu, rename it, have staff recommend it.`
            : d.quadrant === "dog"
              ? `Rarely ordered and low margin (${gpTxt}): drop it or rework it — it ties up stock and prep time.`
              : null;
  }

  return {
    dishes: dishes.sort((a, b) => (b.gpMonthly ?? 0) - (a.gpMonthly ?? 0) || b.soldMonthly - a.soldMonthly),
    hasCosts: costed.length > 0,
    targetGpPct: 0.68,
    thresholds,
    theoretical: theoSales > 0 && totalSales > 0 ? { cost: theoCost, coverage: theoSales / totalSales } : null,
    unmatchedRecipes: [...recipes.values()].filter((r) => !matched.has(norm(r.item))).map((r) => r.item),
  };
}
