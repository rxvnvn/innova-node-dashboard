const API = '/api/v1/status', INTERVAL = 5000;
const $ = id => document.getElementById(id);

function text(id, v, f = '—') {
  $(id).textContent = v === null || v === undefined || v === '' ? f : String(v);
}
function integer(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (isNaN(n)) return '—';
  return new Intl.NumberFormat('ru-RU', { useGrouping: true, maximumFractionDigits: 0 }).format(n).replace(/\u00a0|\u202f/g, ' ');
}
function decimal(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (isNaN(n)) return '—';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
}
function date(v) {
  if (!v) return 'unknown';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? 'unknown' : d.toLocaleString();
}
function duration(v) {
  if (v === null || v === undefined) return 'unknown';
  let s = Math.max(0, Number(v)), d = Math.floor(s / 86400);
  s %= 86400; let h = Math.floor(s / 3600); s %= 3600;
  let m = Math.floor(s / 60), r = Math.floor(s % 60), p = [];
  if (d) p.push(`${d}d`); if (h || d) p.push(`${h}h`);
  if (m || h || d) p.push(`${m}m`); p.push(`${r}s`);
  return p.join(' ');
}
function bytesHuman(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (isNaN(n)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, s = n;
  while (s >= 1024 && i < units.length - 1) { s /= 1024; i++; }
  return `${i === 0 ? s : s.toFixed(1)} ${units[i]}`;
}
function speedHuman(v) {
  if (v === null || v === undefined) return '—';
  const n = Number(v);
  if (isNaN(n) || n < 0) return '—';
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let i = 0, s = n;
  while (s >= 1024 && i < units.length - 1) { s /= 1024; i++; }
  return `${i === 0 ? s.toFixed(0) : s.toFixed(1)} ${units[i]}`;
}
function pingClass(ms) {
  if (ms == null) return '';
  if (ms < 100) return 'ping-good';
  if (ms < 300) return 'ping-warn';
  return 'ping-bad';
}
function relativeAgo(iso) {
  if (!iso) return 'Updating…';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'Updating…';
  return `Updated ${ageLabel(Math.max(0, Math.round((Date.now() - t) / 1000)))}`;
}
function badge(online) {
  $('badge').className = 'badge ' + (online === true ? 'online' : online === false ? 'offline' : 'unknown');
  text('status', online === true ? 'Online' : online === false ? 'Offline' : 'Checking');
}
function releaseVersionUrl(version) {
  if (version === null || version === undefined) return null;
  const v = String(version).trim();
  if (!/^\d+\.\d+\.\d+$/.test(v)) return null;
  return `https://github.com/rxvnvn/innova-node-dashboard/releases/tag/v${v}`;
}
function renderReleaseVersion(el, version) {
  while (el.firstChild) el.removeChild(el.firstChild);
  const v = version === null || version === undefined || version === '' ? '—' : String(version);
  const url = releaseVersionUrl(version);
  if (url === null) { el.textContent = v; return; }
  const a = document.createElement('a');
  a.textContent = v;
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  el.appendChild(a);
}
function sourceLabel(source) {
  return source === 'debug_log' ? 'Live · Debug log' : source === 'rpc' ? 'Live · RPC' : 'Source unknown';
}
function ageLabel(v) { return v == null ? 'never' : v < 5 ? 'just now' : `${duration(v)} ago`; }

function formatBpm(v) {
  if (v === null || v === undefined) return '—';
  return decimal(v);
}
function formatEta(seconds) {
  if (seconds === null || seconds === undefined) return ['Calculating…', ''];
  if (seconds < 60) return [`${Math.round(seconds)}s`, ''];
  if (seconds < 3600) return [`${Math.round(seconds / 60)}m`, ''];
  if (seconds < 86400) return [`${(seconds / 3600).toFixed(1)}h`, ''];
  return [`${(seconds / 86400).toFixed(1)}d`, ''];
}

const STATE_CLASS = { healthy: 'synced', slow: 'slow', stalled: 'stalled', syncing: 'slow', synced: 'synced', degraded: 'stalled', rpc_unavailable: 'stalled', unknown: 'unknown' };
const STATE_LABEL = { healthy: 'Healthy', slow: 'Slow', stalled: 'Stalled', syncing: 'Syncing', synced: 'Synced', degraded: 'Degraded — stale chain data', rpc_unavailable: 'RPC unavailable', unknown: 'Unknown' };

/* The authoritative four-state sync verdict (0.4.1).
   `chain.initial_block_download` alone is never enough: a cached false is only
   trustworthy while `chain.state_fresh` is true. Older payloads without
   `sync_phase` fall back to the legacy single-value logic so the API stays
   backward compatible. */
function syncPhase(c, ibd) {
  const phase = ibd && ibd.sync_phase;
  if (phase && STATE_LABEL[phase]) return phase;
  if (c.state_fresh === false) return 'degraded';
  if (c.initial_block_download === true) return 'syncing';
  if (c.initial_block_download === false) return 'synced';
  return c.height != null ? 'unknown' : 'unknown';
}

function syncHeadline(c, ibd) {
  const phase = syncPhase(c, ibd);
  const behind = c.behind_confirmed_blocks;
  if (phase === 'synced') return 'Synchronization complete';
  if (phase === 'syncing') {
    return behind > 0
      ? `Syncing — ${integer(behind)} block${behind === 1 ? '' : 's'} behind the confirmed peer tip`
      : 'IBD — synchronization in progress';
  }
  if (phase === 'degraded') {
    return c.state_age_seconds != null
      ? `Degraded — chain data ${ageLabel(c.state_age_seconds)} (RPC busy)`
      : 'Degraded — chain data too old to confirm sync';
  }
  if (phase === 'rpc_unavailable') return 'RPC unavailable — sync status unknown';
  return c.height != null ? 'Node active · sync status unknown' : 'Sync status unknown';
}

function drawHeightGraph(canvas, history) {
  if (!canvas || !history || history.length < 2) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width = canvas.offsetWidth * (window.devicePixelRatio || 1);
  const H = canvas.height = (canvas.offsetHeight || 90) * (window.devicePixelRatio || 1);
  ctx.clearRect(0, 0, W, H);
  const heights = history.map(h => h.height);
  const minH = Math.min(...heights), maxH = Math.max(...heights);
  const range = maxH - minH || 1;
  const pad = 8, gw = W - pad * 2, gh = H - pad * 2;
  ctx.strokeStyle = 'rgba(66,134,255,0.3)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const y = pad + gh * i / 3;
    ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();
  }
  ctx.strokeStyle = '#4286ff';
  ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < history.length; i++) {
    const x = pad + (i / (history.length - 1)) * gw;
    const y = pad + gh - ((history[i].height - minH) / range) * gh;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(66,134,255,0.08)';
  ctx.lineTo(pad + gw, pad + gh);
  ctx.lineTo(pad, pad + gh);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#8f9bae';
  ctx.font = `${10 * (window.devicePixelRatio || 1)}px system-ui`;
  ctx.fillText(integer(maxH), pad + 4, pad + 12 * (window.devicePixelRatio || 1));
  ctx.fillText(integer(minH), pad + 4, pad + gh - 2);
}

function drawResourceGraph(canvas, history) {
  if (!canvas || !history || history.length < 2) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width = canvas.offsetWidth * (window.devicePixelRatio || 1);
  const H = canvas.height = (canvas.offsetHeight || 90) * (window.devicePixelRatio || 1);
  ctx.clearRect(0, 0, W, H);
  const pad = 8, gw = W - pad * 2, gh = H - pad * 2;
  ctx.strokeStyle = 'rgba(66,134,255,0.3)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const y = pad + gh * i / 3;
    ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();
  }
  const series = [
    { key: 'memory_current', color: '#4286ff' },
    { key: 'memory_peak', color: '#39d98a' },
    { key: 'cpu_percent', color: '#f5a623' },
  ];
  series.forEach(s => {
    const vals = history.map(h => h[s.key]).filter(v => v != null && !isNaN(Number(v))).map(Number);
    if (vals.length < 2) return;
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const range = maxV - minV || 1;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < history.length; i++) {
      const v = history[i][s.key];
      if (v == null || isNaN(Number(v))) { started = false; continue; }
      const x = pad + (i / (history.length - 1)) * gw;
      const y = pad + gh - ((Number(v) - minV) / range) * gh;
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });
  ctx.fillStyle = '#8f9bae';
  ctx.font = `${10 * (window.devicePixelRatio || 1)}px system-ui`;
  const last = history[history.length - 1];
  ctx.fillText(`mem ${bytesHuman(last.memory_current)} / peak ${bytesHuman(last.memory_peak)} · cpu ${last.cpu_percent != null ? last.cpu_percent + '%' : '—'}`, pad + 4, pad + 12 * (window.devicePixelRatio || 1));
}

function renderPeerTable(peers, meta) {
  const tbody = $('peerTableBody');
  const stateEl = $('peerState');
  const ageEl = $('peerAge');
  const available = meta && meta.available === true;
  if (!available) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#8f9bae">Peer data temporarily unavailable</td></tr>';
    stateEl.textContent = '';
    ageEl.hidden = true;
    return;
  }
  if (meta.fresh === true) {
    stateEl.textContent = '';
    ageEl.hidden = true;
  } else {
    stateEl.textContent = ' · cached';
    ageEl.hidden = false;
    ageEl.textContent = meta.age_seconds != null ? `Peer data: ${duration(meta.age_seconds)} old` : 'Peer data: stale';
  }
  if (!peers || !peers.length) { tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#8f9bae">No peers</td></tr>'; return; }
  const sorted = [...peers].sort((a, b) => (b.blocks_inflight || 0) - (a.blocks_inflight || 0));
  tbody.innerHTML = sorted.map(p => {
    // Current height of THIS peer's canonical chain. Take the live peer-reported tip
    // (best_known_height); never fall back to the static start/launch height. When the
    // peer height is unknown show N/A (staleness is surfaced by the table 'cached' marker).
    const curH = p.best_known_height != null ? integer(p.best_known_height) : 'N/A';
    const ver = p.version ? esc(String(p.version).replace(/^\/+|\/+$/g, '')) : (p.protocol_version != null ? `v${p.protocol_version}` : '—');
    const pingMs = p.pingtime != null ? p.pingtime * 1000 : null;
    return `<tr>
    <td>${esc(p.addr || '—')}</td>
    <td>${ver}</td>
    <td>${curH}</td>
    <td>${p.blocks_inflight || 0}</td>
    <td>${p.ask_queue || 0}</td>
    <td>${bytesHuman(p.bytes_received)}</td>
    <td>${bytesHuman(p.bytes_sent)}</td>
    <td class="${pingClass(pingMs)}">${pingMs != null ? pingMs.toFixed(1) + ' ms' : '—'}</td>
  </tr>`;
  }).join('');
}
function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

function render(s) {
  const n = s.node || {}, c = s.chain || {}, w = s.network || {}, f = s.freshness || {};
  const ibd = s.ibd || {}, h = s.host || {}, hist = s.history || [];
  const peerMeta = s.peers || {};
  const peerAvailable = peerMeta.available === true;
  const peers = peerAvailable ? (peerMeta.items || []) : [];

  badge(n.online);
  text('height', integer(c.height));
  text('heightSource', sourceLabel(c.height_source));
  const lastKnown = $('lastKnownHeight');
  if (n.online === true || c.last_known_height == null) {
    lastKnown.hidden = true;
    lastKnown.textContent = '';
  } else {
    lastKnown.hidden = false;
    lastKnown.textContent = 'Last known height: ' + integer(c.last_known_height);
  }
  text('started', date(n.started_at));
  text('uptime', duration(n.uptime_seconds));
  text('connections', integer(w.connections));
  text('inbound', integer(w.inbound));
  text('outbound', integer(w.outbound));
  const avgPing = w.average_ping_ms;
  const pingEl = $('ping');
  pingEl.textContent = avgPing == null ? '—' : `${decimal(avgPing)} ms`;
  pingEl.classList.remove('ping-good', 'ping-warn', 'ping-bad');
  if (avgPing != null) pingEl.classList.add(pingClass(avgPing));
  text('received', bytesHuman(w.bytes_received));
  text('sent', bytesHuman(w.bytes_sent));
  text('version', n.version);
  text('build', n.build_commit);
  text('api', s.api?.version);
  renderReleaseVersion($('dashVersion'), s.dashboard?.version);
  text('dashCommit', s.dashboard?.commit || '—');
  text('buildDirty', n.build_dirty == null ? '—' : String(n.build_dirty));
  text('serviceState', n.service_state || '—');

  text('ibd', syncHeadline(c, ibd));
  text('updated', relativeAgo(s.generated_at));
  const chainAge = c.state_age_seconds != null ? c.state_age_seconds : f.getblockchaininfo_age_seconds;
  const trustedAt = c.state_updated_at ? date(c.state_updated_at) : null;
  text('rpcFreshness', `Node info: ${ageLabel(f.getinfo_age_seconds)} · Peers: ${ageLabel(f.getpeerinfo_age_seconds)} · Chain: ${ageLabel(chainAge)}${trustedAt ? ` (last trusted update ${trustedAt})` : ''}`);

  // IBD section
  const phase = syncPhase(c, ibd);
  const ibdVisible = (ibd.session_type != null && ibd.session_type !== 'synced') || phase !== 'synced';
  $('ibdSection').hidden = !ibdVisible;
  if (ibdVisible) {
    const ss = ibd.sync_phase || ibd.sync_state || 'unknown';
    $('syncState').className = 'sync-state ' + (STATE_CLASS[ss] || 'unknown');
    text('syncState', STATE_LABEL[ss] || 'Unknown');
    if (c.height != null && ibd.estimated_tip != null) {
      const pct = ibd.estimated_tip > 0 ? Math.min(100, (c.height / ibd.estimated_tip) * 100) : 0;
      text('ibdProgress', `${integer(c.height)} / ${integer(ibd.estimated_tip)}`);
      text('ibdPercent', `${pct.toFixed(1)}%`);
      $('ibdBarFill').style.width = pct + '%';
    } else {
      text('ibdProgress', `${integer(c.height)} / —`);
      text('ibdPercent', '—');
      $('ibdBarFill').style.width = '0%';
    }
    const stype = ibd.session_type;
    text('sessionType', stype === 'cold_ibd' ? 'Cold IBD' : stype === 'resume_ibd' ? `Resume IBD — start height: ${integer(ibd.session_start_height)}` : stype);
    text('estTip', integer(ibd.estimated_tip));
    text('ibdUptime', duration(n.uptime_seconds));
    text('lastAdvance', ibd.last_height_advance_ago_seconds != null ? ageLabel(ibd.last_height_advance_ago_seconds) : '—');
    text('syncActivity', ibd.sync_activity || '—');
    text('ibdStarted', ibd.session_started_at ? date(ibd.session_started_at) : '—');
    text('ibdElapsed', duration(ibd.elapsed_seconds));
    text('campaignRate', formatBpm(ibd.campaign_rate_bpm));
  }

  // Rate section
  const rateVisible = ibdVisible;
  $('rateSection').hidden = !rateVisible;
  if (rateVisible) {
    text('rateCurrent', formatBpm(ibd.current_rate_bpm));
    text('rate5min', formatBpm(ibd.rate_5min_bpm));
    text('rate15min', formatBpm(ibd.rate_15min_bpm));
    text('rate60min', formatBpm(ibd.rate_60min_bpm));
    text('rateSession', formatBpm(ibd.session_rate_bpm));
    const [etaStr, etaUnit] = formatEta(ibd.eta_seconds);
    text('etaVal', etaStr);
    text('etaUnit', etaUnit);
  }

  // Network section
  const agg = ibd.peer_aggregation || {};
  const tr = w.traffic || {};
  const netVisible = w.connections != null || peerAvailable || agg.peer_count != null;
  $('networkSection').hidden = !netVisible;
  if (netVisible) {
    text('netConnections', integer(w.connections));
    text('netActive', integer(agg.active_download_peers));
    text('netInflight', integer(agg.total_blocks_inflight));
    text('netAskqueue', integer(agg.total_ask_queue));
    text('netRxRate', speedHuman(tr.rx_rate_bps));
    text('netTxRate', speedHuman(tr.tx_rate_bps));
    text('netReceived', bytesHuman(tr.received ?? w.bytes_received));
    text('netSent', bytesHuman(tr.sent ?? w.bytes_sent));
    text('peerCount', integer(peerMeta.count));
    renderPeerTable(peers, peerMeta);
  }

  // Height graph
  const graphVisible = hist.length >= 2;
  $('heightGraphSection').hidden = !graphVisible;
  if (graphVisible) drawHeightGraph($('heightGraph'), hist);

  // Host section
  const hostVisible = h.cpu_count != null || h.total_ram_bytes != null;
  $('hostSection').hidden = !hostVisible;
  if (hostVisible) {
    text('cpuCount', h.cpu_count != null ? `${h.cpu_count} cores` : '—');
    text('totalRam', bytesHuman(h.total_ram_bytes));
  }

  // Resource metrics
  const cg = n.cgroup || {};
  const cgEv = cg.memory_events || {};
  const dk = s.disk || {};
  const psiIo = (dk.psi_io || {}).some || {};
  const psiMem = (dk.psi_memory || {}).some || {};
  const resVisible = n.rss_bytes != null || cg.memory_current != null || h.cpu_percent != null;
  $('resourceSection').hidden = !resVisible;
  if (resVisible) {
    text('nodeRss', bytesHuman(n.rss_bytes));
    text('nodeRssPeak', bytesHuman(n.rss_peak_bytes));
    text('nodeCpu', n.process_cpu_percent != null ? `${n.process_cpu_percent}%` : '—');
    text('hostCpu', h.cpu_percent != null ? `${h.cpu_percent}%` : '—');
    text('hostLoad', Array.isArray(h.load_avg) ? h.load_avg.map(x => decimal(x)).join(' / ') : '—');
    text('cgCurrent', bytesHuman(cg.memory_current));
    text('cgPeak', bytesHuman(cg.memory_peak));
    text('cgMax', cg.memory_max === 'max' ? 'max' : bytesHuman(cg.memory_max));
    text('cgSwap', bytesHuman(cg.memory_swap_current));
    text('cgOom', cg.memory_events ? `${cgEv.oom ?? 0} / ${cgEv.oom_kill ?? 0}` : '—');
    text('diskRead', speedHuman(dk.read_bytes_per_s));
    text('diskWrite', speedHuman(dk.write_bytes_per_s));
    text('diskOps', dk.read_ops_per_s != null || dk.write_ops_per_s != null ? `${decimal(dk.read_ops_per_s)} / ${decimal(dk.write_ops_per_s)}` : '—');
    text('psiIo', psiIo.avg10 != null ? `${decimal(psiIo.avg10)}% / ${decimal(psiIo.avg60)}%` : '—');
    text('psiMem', psiMem.avg10 != null ? `${decimal(psiMem.avg10)}%` : '—');
    const ms = cg.memory_stat || {};
    const cgP = ((cg.memory_pressure || {}).some) || {};
    text('cgAnon', bytesHuman(ms.anon));
    text('cgFile', bytesHuman(ms.file));
    text('cgActiveFile', bytesHuman(ms.active_file));
    text('cgInactiveFile', bytesHuman(ms.inactive_file));
    text('cgSlabReclaim', bytesHuman(ms.slab_reclaimable));
    text('cgSlabUnreclaim', bytesHuman(ms.slab_unreclaimable));
    text('cgKernel', bytesHuman(ms.kernel));
    text('cgRefault', ms.workingset_refault_file != null || ms.pgmajfault != null ? `${integer(ms.workingset_refault_file)} / ${integer(ms.pgmajfault)}` : '—');
    text('cgHighMax', cg.memory_events ? `${cgEv.high ?? 0} / ${cgEv.max ?? 0}` : '—');
    text('cgPsiMem', cgP.avg10 != null ? `${decimal(cgP.avg10)}% / ${decimal(cgP.avg60)}%` : '—');
    const pm = n.process_memory || {};
    text('procMemSplit', pm.pss_bytes != null || pm.rss_anon_bytes != null ? `${bytesHuman(pm.pss_bytes)} / ${bytesHuman(pm.rss_anon_bytes)} / ${bytesHuman(pm.rss_file_bytes)}` : '—');
  }

  // Storage / supply / restarts
  const st = s.storage || {};
  const bd = st.breakdown || {};
  const storVisible = st.datadir_total_bytes != null || c.money_supply != null || n.n_restarts != null;
  $('storageSection').hidden = !storVisible;
  if (storVisible) {
    text('datadirTotal', bytesHuman(st.datadir_total_bytes));
    text('sizeBlocks', bytesHuman(bd.blocks));
    text('sizeBlockindex', bytesHuman(bd.blockindex));
    text('sizeChainstate', bytesHuman(bd.chainstate));
    text('sizeWallet', bytesHuman(bd.wallet));
    text('sizeDebugLog', bytesHuman(bd.debug_log));
    text('sizeUndo', bytesHuman(bd.undo));
    text('sizeTemp', bytesHuman(bd.temp));
    text('sizeIndexes', bytesHuman(bd.indexes));
    text('sizeMetadata', bytesHuman(bd.metadata));
    text('sizeOther', bytesHuman(bd.other));
    text('fsFree', bytesHuman(st.filesystem_free_bytes));
    text('fsUsed', st.filesystem_used_percent != null ? `${st.filesystem_used_percent}%` : '—');
    text('supply', c.money_supply != null ? decimal(c.money_supply) + ' INN' : '—');
    text('supplyStatus', c.money_supply_status || (c.money_supply_verified === true ? 'VERIFIED' : '—'));
    text('nRestarts', integer(n.n_restarts));
    text('restartsObserved', integer(n.pid_changes_observed));
  }

  // Diagnostics: errors, reorgs, stalls
  const dg = s.diagnostics || {};
  const diagVisible = dg.log_errors != null || dg.log_reorgs != null || ibd.stalled === true;
  $('diagSection').hidden = !diagVisible;
  if (diagVisible) {
    text('logErrors', integer(dg.log_errors));
    text('logErrorsBreak', dg.log_errors != null ? `${integer(dg.log_errors_unique)} / ${integer(dg.log_errors_primary)} / ${integer(dg.log_errors_cascade)} / ${integer(dg.log_errors_benign)}` : '—');
    const es = Array.isArray(dg.errors_summary) ? dg.errors_summary : [];
    text('errorsSummary', es.length ? es.slice(0, 8).map(e => `${e.pattern}×${e.count} (${e.kind}/${e.severity})`).join(' · ') : '—');
    text('logReorgs', integer(dg.log_reorgs));
    text('stallState', ibd.stalled ? `stalled ${duration(ibd.stall_seconds)}` : 'not stalled');
    text('lastError', dg.last_log_error ? `${date(dg.last_log_error.at)} — ${dg.last_log_error.text}` : '—');
    text('lastReorg', dg.last_reorg ? `${date(dg.last_reorg.at)} — ${dg.last_reorg.text}` : '—');
  }

  // Wallet / mining state
  const wal = s.wallet || {};
  const mng = s.mining || {};
  const wmVisible = wal.enabled != null || wal.status != null || mng.enabled != null || mng.external_payout != null;
  $('walletSection').hidden = !wmVisible;
  if (wmVisible) {
    text('walletEnabled', wal.enabled == null ? '—' : (wal.enabled ? 'yes' : 'no (disabled)'));
    text('walletStatus', wal.status || '—');
    text('walletIntegrity', wal.integrity || (wal.enabled === false ? 'not applicable (disabled)' : '—'));
    text('miningEnabled', mng.enabled == null ? '—' : (mng.enabled ? 'yes' : 'no'));
    text('miningThreads', mng.threads != null ? `${integer(mng.threads)} (requested ${integer(mng.requested_threads)})` : '—');
    text('externalPayout', mng.external_payout == null ? '—' : (mng.external_payout ? 'external payout address (-miningaddress)' : 'no'));
    text('stakingEnabled', mng.staking_enabled == null ? '—' : (mng.staking_enabled ? 'yes' : 'no'));
  }

  // Resource graph
  const histR = s.history_resources || [];
  const resGraphVisible = histR.length >= 2;
  $('resourceGraphSection').hidden = !resGraphVisible;
  if (resGraphVisible) drawResourceGraph($('resourceGraph'), histR);

  const notices = Array.isArray(s.notices) ? s.notices.filter(Boolean) : [];
  $('notices').hidden = !notices.length;
  if (notices.length) text('noticeText', notices.join('\n'));
  const errors = Array.isArray(s.errors) ? s.errors.filter(Boolean) : [];
  $('errors').hidden = !errors.length;
  if (errors.length) text('errorText', errors.join('\n'));
}

async function load() {
  try {
    const r = await fetch(API, { cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    render(await r.json());
  } catch (e) {
    badge(false);
    $('errors').hidden = false;
    text('errorText', `Unable to retrieve dashboard status: ${e}`);
  }
}
load();
setInterval(load, INTERVAL);
