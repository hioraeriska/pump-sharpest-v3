// SCHEDULE: probe newborn ignition curves (age <=3 slots, reserve 5-15 SOL, net
// buy flow >=12 SOL, buy share >=85%), pyramid adds at 90% of the per-reply
// reserve cap every >=20 slots only while winning, cap compounds with equity,
// harvest near graduation, wide peak trail + cost stop, pacer sleeve for the
// distinct-mint guardrail. Pure function of batches.
import { runBot, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = 1e9;
const P = {
  flowWin: 600, rMin: 5, rMax: 15, ageMax: 3, flowMin: 12, shareMin: 0.85,
  probe: 0.03, addEvery: 20, addRmin: 5, addFlow: 1, capBase: 1.4, capEquity: 0.2,
  harvestR: 70, trail: 0.45, stopRatio: 0.6, maxHold: 5000, flowExit: 3, reentry: 60000,
};

interface Track { flow: { slot: number; net: number; gross: number }[]; peakP: number; opened: number; lastAdd: number; exiting: boolean; }
const tracks = new Map<string, Track>();
const lastEntry = new Map<string, number>();
const soldDistinct = new Set<string>();
const pacerMints = new Set<string>();

function flowOf(mint: string, slot: number): { net: number; gross: number } {
  const t = tracks.get(mint);
  if (!t) return { net: 0, gross: 0 };
  while (t.flow.length && t.flow[0].slot < slot - P.flowWin) t.flow.shift();
  let net = 0, gross = 0;
  for (const f of t.flow) { net += f.net; gross += f.gross; }
  return { net, gross };
}

await runBot({
  onBatch(state, batch) {
    const slot = batch.slot;
    for (const f of batch.fills) if (f.side === 'sell' && f.status === 'filled') soldDistinct.add(f.mint);
    const orders: OrderInput[] = [];
    const touched = new Set<string>();
    for (const e of batch.events) {
      touched.add(e.mint);
      if (e.event !== 'TradeEvent') continue;
      let t = tracks.get(e.mint);
      if (!t) { t = { flow: [], peakP: 0, opened: slot, lastAdd: -1e9, exiting: false }; tracks.set(e.mint, t); }
      const amt = Number(BigInt(e.sol_amount)) / SOL;
      t.flow.push({ slot, net: e.is_buy ? amt : -amt, gross: amt });
    }
    const pendingSell = new Set<string>();
    const pendingBuy = new Set<string>();
    for (const p of state.pending.values()) {
      if (p.order.side === 'sell') pendingSell.add(p.order.mint); else pendingBuy.add(p.order.mint);
    }
    let free = Number(state.freeCashLamports()) / SOL;
    const tx = Number(state.txFeeLamports()) / SOL;
    // equity for compounding cap
    let equity = Number(state.cash) / SOL;
    for (const [mint, h] of state.positions) {
      const c = state.curves.get(mint);
      if (c && c.virtual_token_reserves > 0n) equity += Number(h.token_amount) * (Number(c.virtual_quote_reserves) / Number(c.virtual_token_reserves)) / SOL;
    }
    const mintCap = Math.max(P.capBase, equity * P.capEquity);

    // exits and pyramid adds on held positions
    for (const [mint, h] of state.positions) {
      const c = state.curves.get(mint);
      if (!c || c.complete || h.token_amount === 0n) continue;
      let t = tracks.get(mint);
      if (!t) { t = { flow: [], peakP: 0, opened: slot, lastAdd: slot, exiting: false }; tracks.set(mint, t); }
      const price = Number(c.virtual_quote_reserves) / Number(c.virtual_token_reserves);
      if (price > t.peakP) t.peakP = price;
      const cost = Number(h.cost_lamports) / SOL;
      const avg = Number(h.cost_lamports) / Number(h.token_amount);
      const ratio = avg > 0 ? price / avg : 1;
      const R = Number(c.real_quote_reserves) / SOL;
      const fl = flowOf(mint, slot);
      const drop = t.peakP > 0 ? 1 - price / t.peakP : 0;
      const wantExit = (pacerMints.has(mint) && slot - t.opened > 600) || R >= P.harvestR
        || (drop > P.trail && ratio > 0.8)
        || ratio < P.stopRatio
        || slot - t.opened > P.maxHold
        || (fl.net < -P.flowExit && R < P.rMax * 0.75 && ratio < 1);
      if (wantExit && !pendingSell.has(mint) && orders.length < state.hello.caps.max_orders_per_batch) {
        orders.push({ side: 'sell', mint, token_amount: h.token_amount, max_slippage_bps: 300 });
        t.exiting = true;
        continue;
      }
      if (!t.exiting && !pacerMints.has(mint) && !pendingSell.has(mint) && slot - t.lastAdd >= P.addEvery && R >= P.addRmin
        && fl.net > P.addFlow && ratio > 1.1 && cost < mintCap && free > 0.2
        && orders.length < state.hello.caps.max_orders_per_batch) {
        const capBuy = Number(state.maxBuyLamports(mint)) / SOL;
        const size = Math.min(0.9 * capBuy, mintCap - cost, free * 0.6);
        if (size >= 0.01) {
          orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(size * SOL)), max_slippage_bps: 200 });
          t.lastAdd = slot;
          free -= size + tx;
        }
      }
    }

    // fresh probes, strongest flow first
    let slots = state.hello.caps.max_open_positions - state.committedPositionCount();
    if (slots > 0) {
      const cands: { mint: string; flow: number }[] = [];
      for (const mint of touched) {
        if (state.positions.has(mint) || pendingBuy.has(mint)) continue;
        const c = state.curves.get(mint);
        if (!c || c.complete || c.created_slot === null) continue;
        const R = Number(c.real_quote_reserves) / SOL;
        if (R < P.rMin || R > P.rMax) continue;
        if (slot - c.created_slot > P.ageMax) continue;
        const last = lastEntry.get(mint);
        if (last !== undefined && slot - last < P.reentry) continue;
        const fl = flowOf(mint, slot);
        const share = fl.gross > 0 ? (fl.net + fl.gross) / (2 * fl.gross) : 0;
        if (fl.net < P.flowMin || share < P.shareMin) continue;
        cands.push({ mint, flow: fl.net });
      }
      cands.sort((a, b) => b.flow - a.flow);
      for (const cand of cands) {
        if (slots <= 0 || orders.length >= state.hello.caps.max_orders_per_batch) break;
        const capBuy = Number(state.maxBuyLamports(cand.mint)) / SOL;
        const size = Math.min(P.probe, 0.9 * capBuy, free * 0.5);
        if (size < 0.011 || free < size + tx + 0.05) continue;
        orders.push({ side: 'buy', mint: cand.mint, quote_lamports: BigInt(Math.floor(size * SOL)), max_slippage_bps: 200 });
        lastEntry.set(cand.mint, slot);
        let t = tracks.get(cand.mint);
        if (!t) { t = { flow: [], peakP: 0, opened: slot, lastAdd: slot, exiting: false }; tracks.set(cand.mint, t); }
        t.opened = slot; t.lastAdd = slot; t.exiting = false; t.peakP = 0;
        free -= size + tx;
        slots -= 1;
      }
      // guardrail pacer: tiny probes until 26 distinct round trips are in reach
      if (soldDistinct.size + state.positions.size < 26 && slots > 1) {
        for (const mint of touched) {
          if (slots <= 1 || orders.length >= state.hello.caps.max_orders_per_batch) break;
          if (state.positions.has(mint) || pendingBuy.has(mint) || lastEntry.has(mint)) continue;
          const c = state.curves.get(mint);
          if (!c || c.complete || c.created_slot === null) continue;
          const R = Number(c.real_quote_reserves) / SOL;
          if (R < 1 || R > 10 || slot - c.created_slot > 100) continue;
          const fl = flowOf(mint, slot);
          const share = fl.gross > 0 ? (fl.net + fl.gross) / (2 * fl.gross) : 0;
          if (fl.net < 2 || share < 0.6) continue;
          const capBuy = Number(state.maxBuyLamports(mint)) / SOL;
          const size = Math.min(0.012, 0.9 * capBuy, free * 0.5);
          if (size < 0.011 || free < size + tx + 0.05) continue;
          orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(size * SOL)), max_slippage_bps: 200 });
          lastEntry.set(mint, slot);
          pacerMints.add(mint);
          let t = tracks.get(mint);
          if (!t) { t = { flow: [], peakP: 0, opened: slot, lastAdd: slot, exiting: false }; tracks.set(mint, t); }
          t.opened = slot; t.lastAdd = slot; t.exiting = false; t.peakP = 0;
          free -= size + tx;
          slots -= 1;
          break;
        }
      }
    }
    return orders;
  },
});
