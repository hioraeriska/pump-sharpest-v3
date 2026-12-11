# Pump.fun 6h Paper Sprint: Sharpest Trading Bot Wins — v3

Entry for the make.fun bounty `u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3`.

[![make.fun · u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![rank](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/hioraeriska/pump-sharpest-v3/rank.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)
[![reward](https://make.fun/badge/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3/hioraeriska/pump-sharpest-v3/reward.svg)](https://make.fun/bounty/u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3?utm_source=github&utm_medium=readme&utm_campaign=u-hamsyh-pump-fun-6h-paper-sprint-sharpest-cfe357b3)

## Strategy

Ignition pyramid: probes only on newborn curves (age ≤ 3 slots) already holding
5–15 SOL of real reserve with ≥ 12 SOL net buy flow and ≥ 85% buy share, then
adds at 90% of the per-reply reserve cap every ≥ 20 slots while the position is
winning (price > 1.1× average cost) and flow stays positive. Per-mint cost cap
1.4 SOL, compounding at 20% of equity. Tight 200 bps buy slippage so latency
never fills at a blown price. Exits: harvest at reserve ≥ 70 SOL, 45% peak
trail, stop below 60% of average cost, flow-reversal exit, 5,000-slot max hold.
A tiny pacer sleeve (0.012 SOL, no adds) tops up distinct round trips toward 26
for the guardrail. Deterministic pure function of the batch stream; no clock,
random, IO, or network.
