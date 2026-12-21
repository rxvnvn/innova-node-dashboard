## 0.6.0 — 2026-12-21

### Added — detailed memory, IBD/P2P, error classification, storage split, walletless state

- cgroup memory detail: `memory.stat` (anon, file, kernel, slab, slab_reclaimable,
  slab_unreclaimable, active_file, inactive_file, workingset_refault_file/anon, pgmajfault,
  pgsteal_file, pgactivate) and `memory.pressure`; memory.events high/max already reported.
  Process memory split: PSS (smaps_rollup), RssAnon, RssFile, VmSwap. RSS minus MemoryCurrent
  is never labelled as file cache; overlapping categories are not summed.
- IBD/P2P: session start timestamp, elapsed time, campaign average rate (blocks/min),
  explicit `sync_activity` (advancing/stalled/unknown) so a stale chain RPC does not
  imply stalled sync; `chain_info_fresh`/`chain_info_age_seconds`. getmininginfo added as a
  cheap RPC source (interval >= 120 s) alongside fresh per-source ages for height/mining.
- Error classification of debug.log: patterns normalised and classified
  (benign/duplicate/orphan/network/cascade/error) with count, first/last seen, sample;
  errors_summary, primary/cascade/benign counters; a log line is no longer an independent defect.
- Storage breakdown now separates debug.log, undo, temp files, indexes (txloc etc.),
  metadata and other instead of one Other bucket.
- Walletless state display: wallet enabled/status/integrity, mining enabled/threads,
  external payout mode (-miningaddress), staking enabled; a disabled wallet is shown as
  normal "disabled", never as an empty/broken wallet.
- Identity: dashboard commit (INNOVA_DASHBOARD_COMMIT), node build dirty flag,
  systemd service state (ActiveState), plus existing versions.
- Tests updated (173 tests), frontend render checks green.

## 0.5.0 — 2026-12-21

### Added — full IBD node observability (no wallet-walking RPC added)

- Host/node resource metrics derived locally from `/proc` and cgroupfs (no RPC):
  host CPU %, load average, node process CPU %, RSS / RSS peak (VmHWM), and the node
  cgroup's `memory.current`, `memory.peak`, `memory.max`, `memory.swap.current`,
  `memory.events` (oom / oom_kill / high / max).
- Disk metrics: whole-device read/write bytes/s and ops/s from `/proc/diskstats`,
  PSI pressure (`/proc/pressure/io`, `/proc/pressure/memory`).
- Storage breakdown of the node datadir (`blk*.dat`, `blockindex`, `chainstate`, wallet,
  other) and filesystem free/used (statvfs), cached for 60 s.
- Diagnostics: incremental `debug.log` scanner counting errors and reorg lines with
  last occurrence and recent events (bounded; rotation-safe), stall flag/seconds from
  the sync verdict, and restart counters (systemd `NRestarts` when `--node-unit` is set,
  plus PID changes observed by the dashboard).
- Money supply verification fields from `getblockchaininfo` (`money_supply_verified`,
  `money_supply_status`, `money_supply_error`).
- Sync speed now reports 15-minute and 60-minute window averages as well; history ring
  buffer raised to 1500 samples; new `history_resources` samples (memory current/peak,
  RSS, CPU %, disk read/write) and a memory & CPU history chart.
- API schema 8 → 9 (additive; all old fields unchanged).

### Tests

173 tests (was 166): `tests/test_system_metrics.py` covers CPU/diskstats/PSI parsers,
incremental log scanning and rotation, storage breakdown and resource history.

## 0.4.3 — 2026-10-28

### Fixed — the dashboard no longer triggers a ~0.47 GB read burst every minute

`getinfo` on this chain computes six wallet aggregates (stake weight, balance,
new mint, stake, unconfirmed, immature). Each one walks the whole wallet and
resolves every transaction through the block index, which on the authoritative
V2 path is one `fseek` + `fread` per lookup on `tip-records.dat` /
`tip-derived.dat` plus block reads from `blkNNNN.dat`.

Measured on 31.77.247.41 (kernel 7.0.0-38, 1 GiB cgroup): one `getinfo` call =
**~935 MB read over two calls, ~1.4 s each**, attributed with a bounded
`uprobe`+`vfs_read` probe. Polled every 60 s it evicted the page cache that
`msghand` needed and made P2P receive/handshake wait on block I/O.

- The dashboard now polls only wallet-free sources: `getblockcount` (height),
  `getnetworkinfo` (version/protocol/connections), `getnettotals` (traffic),
  `getblockchaininfo` (blocks/IBD/difficulty/money supply), `getpeerinfo`.
- `getinfo` is **off by default**. It is kept behind `--build-info-interval`
  (env `INNOVA_DASHBOARD_BUILD_INFO_INTERVAL`) purely for `buildcommit` /
  `builddirty`, which no cheap RPC exposes.
- `chain.difficulty` is now the proof-of-stake difficulty from
  `getblockchaininfo` (the dashboard has always shown a single number).
- `freshness` adds `getnetworkinfo_*` / `getnettotals_*` ages and failures plus
  `getinfo_enabled`.
- RPC health is computed from the sources that are actually polled, so a
  disabled `getinfo` can no longer mask a dead RPC.
- API schema 7 → 8 (additive).

### Tests

166 tests (was 155). New `tests/test_rpc_budget.py` pins the contract: the
default RPC method set contains no `getinfo`, fields map from the cheap
sources, and a full `collect()` cycle issues no `getinfo` call.

# Changelog

All notable changes to Innova Node Dashboard. This file records releases from
0.4.1 onwards; earlier release notes are the `## Version …` sections of
`README.md`.

## [0.4.2] - 2026-10-28

### Changed
- **Release structure only** — the deploy/rollback tooling that landed in
  `8015194` (after the `v0.4.1` tag) is now part of a tagged release, so
  `v0.4.2` is a single ref that contains both the sync-state fix and the scripts
  used to ship it. No runtime behaviour change: `backend/server.py` differs from
  0.4.1 only in `APP_VERSION`.

### Notes
- `v0.4.1` is left untouched (no history rewrite, no force push).
- Deploying 0.4.2 is optional: the running 0.4.1 service already serves the
  fixed logic; the only functional artefact this release adds is tooling.

## [0.4.1] - 2026-10-28

### Fixed
- **False "Synchronization complete"**: the dashboard rendered that verdict
  whenever a cached `initialblockdownload=false` was present, even when the RPC
  that produced it was minutes old and failing. The value is now trusted only
  while `chain.state_fresh` is true (limit `max(120, 2 × info_interval)`).
- **Lag claimed from one peer**: the pipeline treated any single peer height as
  the network tip. A lag verdict now requires a quorum (`chain.confirmed_tip`,
  at least two peers within one block); the outlier is reported separately as
  `chain.unconfirmed_peer_tip`.

### Added
- `ibd.sync_phase` — canonical four-state verdict (`synced`, `syncing`,
  `degraded`, `rpc_unavailable`, plus `unknown`).
- `ibd.sync_reason` — machine-readable cause of the verdict.
- `ibd.sync_basis` — the independent freshness axes (chain RPC age/limit/
  failures, peer snapshot age/freshness, height source/age/staleness, confirmed
  lag).
- `chain.state_updated_at`, `chain.state_age_seconds`, `chain.state_fresh`,
  `chain.state_max_age_seconds`, `chain.confirmed_tip`,
  `chain.confirmed_tip_support`, `chain.peer_announcements`,
  `chain.unconfirmed_peer_tip`, `chain.behind_confirmed_blocks`.
- Notices for degraded chain state, unavailable RPC and confirmed lag.
- Frontend: phase-aware headline and chip, chain age and last trusted update in
  the freshness line, sync panel kept visible while degraded.
- Tests: `tests/test_sync_verdict.py` (25 cases, covering the eight acceptance
  scenarios) and frontend cases 11–15.

### Changed
- API schema 6 → 7 (additive only).
- `ibd.session_type` becomes `synced` only when the phase is `synced`.
- `sync_state` emits `degraded` for stale chain data instead of `synced`.

### Compatibility
- No existing field was removed or renamed; consumers that only read
  `chain.initial_block_download` keep working, and the frontend still renders
  payloads that predate `sync_phase`.
